// ============================================
// ARMS FIT — what the armourer's work does to a worn piece (pure)
// ============================================
// A worn piece (player.equipment[slot] = { id, cond, edge, ...}) may also carry
// the armourer's marks (data/armourer.json, systems/armourer.js does the work):
//   fit     0..100  off the peg is the stock fit (50); cut to its wearer it rises
//   fitFor  who it was cut to (ArmsFit.keyOf): for another wearer it counts as ill-fitting
//   lining  0..100  padding quilted under the plates: softens blunt blows, weighs a little
//   rivets  0..100  the harness's rivets wear with every blow; low, the plates gape
//   temper  0..100  a blade's temper: bites a little deeper, holds its edge longer
//   balance 0..100  a blade's balance: handles better, a well-balanced one reaches further
//   device  { label, ... }  a painted heraldic device (shield, helm)
// A piece carrying none of these is exactly what it always was: every function
// here is neutral on the missing marks, so old saves and old tests are untouched.
// No world, no player state, no randomness: tune() reshapes a stats object.

import { DataLoader } from '../core/dataLoader.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;

const MARKS = ['fit', 'fitFor', 'lining', 'rivets', 'temper', 'balance', 'device'];
const FALLBACK = {
    stockFit: 50, illFitCap: 35, fitSpan: { prot: 0.3, weight: 0.5, encumber: 0.12 },
    lining: { weight: 0.0015, blunt: 0.0025 }, rivets: { perHitLoss: 0.9, leakBelow: 40, leakMult: 0.7, burstBelow: 10 },
    temper: { dmg: 0.0015, edgeKeep: 0.4 }, balance: { attack: 0.6, reachAt: 85 },
};

export const ArmsFit = {
    cfg() {
        const d = (DataLoader.get && DataLoader.get('armourer')) || {};
        return {
            ...FALLBACK, ...d,
            fitSpan: { ...FALLBACK.fitSpan, ...(d.fitSpan || {}) }, lining: { ...FALLBACK.lining, ...(d.lining || {}) },
            rivets: { ...FALLBACK.rivets, ...(d.rivets || {}) }, temper: { ...FALLBACK.temper, ...(d.temper || {}) },
            balance: { ...FALLBACK.balance, ...(d.balance || {}) },
        };
    },

    /** Who wears it: the key a fitting is cut for (a new ruler, an heir, is a new wearer). */
    keyOf(player) {
        if (!player) return '';
        return String(player.id != null ? player.id : `${player.firstName || player.name || 'p'}|${player.dynasty || player.dynastyName || ''}`);
    },

    hasMods(e) {
        return !!e && MARKS.some(k => e[k] !== undefined && e[k] !== null);
    },

    /** The marks of a piece, to carry when it is put away and taken up again. */
    extras(e) {
        const out = {};
        if (!e) return out;
        for (const k of MARKS) if (e[k] !== undefined && e[k] !== null) out[k] = _obj(e[k]) ? { ...e[k] } : e[k];
        return out;
    },

    /** The fit it counts at for this wearer, 0..100 (stock when never fitted; capped when cut for another). */
    fitFor(e, key) {
        const C = ArmsFit.cfg();
        const f = e && e.fit != null ? _num(e.fit, C.stockFit) : C.stockFit;
        if (e && e.fitFor != null && key && e.fitFor !== key) return Math.min(f, C.illFitCap);
        return _clamp(f, 0, 100);
    },

    /** The fit in words. */
    fitWord(e, key) {
        const f = ArmsFit.fitFor(e, key);
        if (e && e.fitFor != null && key && e.fitFor !== key) return 'cut for another';
        if (f >= 85) return 'cut to you';
        if (f >= 65) return 'well fitted';
        if (f > 40) return 'off the peg';
        return 'ill-fitting';
    },

    /** The weight of a piece as worn: fitted pieces weigh less on the wearer (stamina), padding adds. */
    encumbrance(e, key, weight) {
        const C = ArmsFit.cfg();
        const f = ArmsFit.fitFor(e, key);
        const fm = 1 + (C.stockFit - f) / 100 * C.fitSpan.weight;
        const lm = 1 + _num(e && e.lining) * C.lining.weight;
        return _r2(_num(weight) * fm * lm);
    },

    /** Rivet factor on protection: 1 while sound, down to leakMult when the plates gape. */
    rivetMult(e) {
        const R = ArmsFit.cfg().rivets;
        if (!e || e.rivets == null) return 1;
        const v = _clamp(_num(e.rivets, 100), 0, 100);
        if (v >= R.leakBelow) return 1;
        return _r2(R.leakMult + (1 - R.leakMult) * v / Math.max(1, R.leakBelow));
    },

    /** Reshape a piece's working stats (Arms.stats) by its marks and the wearer. Returns the same object. */
    tune(st, e, key) {
        if (!st || !e || !ArmsFit.hasMods(e)) return st;
        const C = ArmsFit.cfg();
        if (e.fit != null || e.rivets != null || e.lining != null) {
            const f = ArmsFit.fitFor(e, key);
            const pm = (1 + (f - C.stockFit) / 100 * C.fitSpan.prot) * ArmsFit.rivetMult(e);
            if (st.prot > 0) st.prot = _r2(_clamp(st.prot * pm, 0, 0.6));
            if (st.cover > 0) st.cover = _r2(_clamp(st.cover * (1 + (f - C.stockFit) / 100 * C.fitSpan.prot * 0.5), 0, 0.6));
            st.weight = ArmsFit.encumbrance(e, key, st.weight);
            // (padding under the plates: a blunt blow is softened)
            if (e.lining && st.vs) st.vs = { ...st.vs, blunt: _r2(st.vs.blunt * (1 + _num(e.lining) * C.lining.blunt)) };
            st.fit = f;
        }
        if (st.melee) {
            if (e.temper != null) st.dmg = _r2(st.dmg * (1 + _num(e.temper) * C.temper.dmg));
            if (e.balance != null) {
                const b = _num(e.balance, 50);
                st.attack = _r2(st.attack + (b - 50) / 50 * C.balance.attack);
                if (b >= C.balance.reachAt) st.reach = _r2(st.reach + 0.25);
            }
        }
        if (e.device) st.device = e.device;
        return st;
    },

    /** A soldier's kit fitted to him at a master's hand is worth a little more (unit.kit.fitted). */
    unitMult(unit) {
        return unit && unit.kit && unit.kit.fitted ? _num(ArmsFit.cfg().retinue && ArmsFit.cfg().retinue.fittedMult, 1.06) : 1;
    },

    /** The multiplier on a blade's edge loss a temper earns (1 when untempered). */
    edgeKeep(e) {
        const T = ArmsFit.cfg().temper;
        return e && e.temper != null ? _r2(1 - _clamp(_num(e.temper), 0, 100) / 100 * T.edgeKeep) : 1;
    },

    /** The harness's rivets work loose under blows (cond points taken). True when they have just started. */
    wearRivets(e, condPoints) {
        if (!e || e.rivets == null || !(condPoints > 0)) return false;
        const R = ArmsFit.cfg().rivets;
        const before = _num(e.rivets, 100);
        e.rivets = _r2(Math.max(0, before - condPoints * R.perHitLoss));
        return before >= _num(R.burstBelow, 10) && e.rivets < _num(R.burstBelow, 10);
    },
};
