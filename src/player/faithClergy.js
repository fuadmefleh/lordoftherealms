// ============================================
// FAITH CLERGY — priests of the player's own religion, drawn from its converts
// ============================================
// A faith the player founds (player/playerReligion.js) spread only through its
// buildings and the player's own sermons. Here it gets clergy of its own:
//
//   ORDAIN      in a town where the faith has a hold (religion.presence), a
//               devout, lettered grown convert (systems/townWorship.js faithOf
//               → 'player'; TownWorship.devotion; Literacy.personLevel) is
//               ordained a priest of it: `p.clergy = { faith, since }` on their
//               townsfolk record (saved with the tile). The first month's
//               stipend is paid now, from the player's purse into theirs.
//   STIPEND     monthly, purse to purse; months unpaid and they renounce.
//   PREACHING   each day each priest preaches in their own town: the faith's
//               share there grows (and its followers), less where the player
//               is banned from preaching (PlayerReligion.preachBan).
//   MISSIONS    a priest sent to another town (systems/farHire.js send/add,
//               purpose 'mission'; player/farCalls.js routes the arrival to
//               onFarArrive): the road paid into their purse, and on arrival
//               they live there (with their household unless mission.alone)
//               and preach there instead, their first sermons seeding the
//               faith in a town that had none.
//   TEMPLES     your clergy are offered first to keep your own religion's
//               temples (player/templeKeeping.js candidates).
//
// player.faithClergy = { priests: [{ key, q, r, pid, name, town, since,
//   stipend, paidTo, missed, carry, mission: { key, to: { q, r, name }, arrives } | null }] }
//
// No dice: who is offered is a sorted list. Tuned in data/faithClergy.json.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';
import { Religion } from '../systems/religion.js';
import { FaithFollowers } from '../systems/faithFollowers.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { TownWorship } from '../systems/townWorship.js';
import { Literacy } from '../systems/literacy.js';
import { FarHire } from '../systems/farHire.js';
import { Ledger } from '../systems/ledger.js';
import { PlayerReligion } from './playerReligion.js';

const DEFAULTS = {
    stipend: 6, payDays: 30, missedToLeave: 2,
    minAge: 18, maxAge: 65, minPresence: 0.03, minDevotion: 0.5, minLiteracy: 40, candidates: 6,
    cap: { base: 1, perDevoted: 1, followersPer: 500, max: 12 },
    preach: { presence: 0.0025, followerShare: 0.0008, bannedMult: 0.4 },
    mission: { seedPresence: 0.02, targets: 6, alone: false, travelPerHex: 0.4, travelMin: 3, hexesPerDay: 4 },
};

let _cfg = null;
let _cfgSrc;

function _num(v, d = 0) { return typeof v === 'number' && Number.isFinite(v) ? v : d; }
function _obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
function _c2(v) { return Math.round(v * 100) / 100; }
function _day(world) { return Math.floor(_num(world && world.day, 1)); }

export const FaithClergy = {
    config() {
        const src = DataLoader._gamedata ? DataLoader._gamedata.faithClergy : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            const d = _obj(src) || {};
            _cfg = { ...DEFAULTS, ...d };
            for (const k of ['cap', 'preach', 'mission']) _cfg[k] = { ...DEFAULTS[k], ...(_obj(d[k]) || {}) };
        }
        return _cfg;
    },

    /** The faith's name (what p.clergy.faith holds), or null with no religion of the player's own. */
    faithId(player) {
        const r = player && player.religion;
        return r && r.name ? r.name : null;
    },

    /** Is this townsperson a priest of the player's faith? */
    isClergy(player, p) {
        const f = FaithClergy.faithId(player);
        return !!(f && p && p.clergy && p.clergy.faith === f);
    },

    state(player) {
        if (!_obj(player.faithClergy)) player.faithClergy = { priests: [] };
        if (!Array.isArray(player.faithClergy.priests)) player.faithClergy.priests = [];
        return player.faithClergy;
    },

    /** The priests of the player's faith (the book's entries). */
    priests(player) {
        return player && _obj(player.faithClergy) && Array.isArray(player.faithClergy.priests) ? player.faithClergy.priests : [];
    },

    /** How many priests the faith can hold: base + per devoted town + by followers, capped. */
    maxPriests(player) {
        const C = FaithClergy.config().cap;
        if (!player || !player.religion) return 0;
        const devoted = PlayerReligion.getDevotedSettlements(player).length;
        const n = _num(C.base, 1) + devoted * _num(C.perDevoted, 1)
            + (_num(C.followersPer) > 0 ? Math.floor(_num(player.religion.followers) / C.followersPer) : 0);
        return Math.max(0, Math.min(_num(C.max, 12), Math.floor(n)));
    },

    _folk(tile) {
        const f = tile && tile.settlement && tile.settlement.folk;
        return f && Array.isArray(f.people) ? f : null;
    },

    _tile(world, q, r) {
        return world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
    },

    /** A person's letters, a guess by trade when the book does not know them. */
    _letters(p) {
        const lv = Literacy.personLevel(p);
        if (lv != null) return lv;
        return p.role === 'priest' ? 90 : p.role === 'merchant' || p.role === 'noble' ? 70 : 0;
    },

    /**
     * Converts of this town who would take orders, the most devout first:
     * [{ id, name, age, devotion, lit, role }]. Empty without a hold here.
     */
    candidates(player, world, tile) {
        const C = FaithClergy.config();
        const religion = player && player.religion;
        const folk = FaithClergy._folk(tile);
        if (!religion || !folk) return [];
        if (Religion.getPresence(religion, tile.q, tile.r) < _num(C.minPresence)) return [];
        const day = _day(world);
        // (grown folk the school book never saw get their letters now: kept on them)
        try { Literacy.seedFolk(world, tile.settlement, day); } catch (e) { /* letters by trade */ }
        const piety = TownWorship.piety(world, tile.settlement);
        // (none already in another of the player's posts: a spy, a factor, a servant…)
        const busy = FarHire.serving(world, player, 'clergy');
        const out = [];
        for (const p of Townsfolk.residents(folk)) {
            if (!Townsfolk.isHere(p) || p.clergy || p.farCall || p.templeCall || busy(p, tile)) continue;
            if (p.jailedUntil != null && day < p.jailedUntil) continue;
            if (p.role === 'child' || p.role === 'priest' || (p.job && p.job.id === 'priest')) continue;
            const age = Townsfolk.age(p, day);
            if (age < C.minAge || age > C.maxAge) continue;
            if (TownWorship.faithOf(folk, p, player) !== 'player') continue;
            const devotion = TownWorship.devotion(folk, p, day, piety);
            if (devotion < C.minDevotion) continue;
            const lit = FaithClergy._letters(p);
            if (lit < C.minLiteracy) continue;
            out.push({ id: p.id, name: Townsfolk.name(p), age: Math.floor(age), devotion: Math.round(devotion * 100) / 100, lit: Math.round(lit), role: p.role });
        }
        out.sort((a, b) => b.devotion - a.devotion || b.lit - a.lit || a.id - b.id);
        return out.slice(0, Math.max(1, _num(C.candidates, 6)));
    },

    /** Pay from the player's purse into the priest's own. */
    _pay(player, folk, p, amount, world) {
        FarHire.pay(player, folk, p, amount, world);
        Ledger.record(player, 'faith', -amount);
    },

    /** Ordain a candidate of the town where the player stands. → { success, reason?, priest } */
    ordain(player, world, tile, pid) {
        const C = FaithClergy.config();
        if (!player || !player.religion) return { success: false, reason: 'You have no faith of your own to ordain them into.' };
        const folk = FaithClergy._folk(tile);
        if (!folk) return { success: false, reason: 'There is no one here to ordain.' };
        if (FaithClergy.priests(player).length >= FaithClergy.maxPriests(player)) {
            return { success: false, reason: `Your faith can keep only ${FaithClergy.maxPriests(player)} priest${FaithClergy.maxPriests(player) === 1 ? '' : 's'} for now: more followers and devoted towns will bear more.` };
        }
        const c = FaithClergy.candidates(player, world, tile).find(x => x.id === pid);
        if (!c) return { success: false, reason: 'They will not take orders.' };
        const stipend = _c2(_num(C.stipend, 6));
        if (_num(player.gold) < stipend) return { success: false, reason: `The first month's stipend is ${Utils.formatGold(stipend)}g.` };
        const p = Townsfolk.get(folk, pid);
        const day = _day(world);
        const faith = FaithClergy.faithId(player);
        p.clergy = { faith, since: day };
        Townsfolk.note(p, day, 'ordained', null, faith);
        FaithClergy._pay(player, folk, p, stipend, world);
        const entry = {
            key: `${tile.q},${tile.r}#${p.id}|${day}`, q: tile.q, r: tile.r, pid: p.id, name: c.name,
            town: tile.settlement.name || '', since: day, stipend, paidTo: day + _num(C.payDays, 30), missed: 0, carry: 0, mission: null,
        };
        FaithClergy.state(player).priests.push(entry);
        return { success: true, priest: entry };
    },

    _entry(player, key) {
        return FaithClergy.priests(player).find(e => e.key === key) || null;
    },

    _drop(player, entry) {
        const st = FaithClergy.state(player);
        st.priests = st.priests.filter(e => e !== entry);
    },

    /** The priest's townsfolk record → { folk, p } (either may be null). */
    person(world, entry) {
        const folk = entry ? FaithClergy._folk(FaithClergy._tile(world, entry.q, entry.r)) : null;
        return { folk, p: folk ? Townsfolk.get(folk, entry.pid) : null };
    },

    /** Let a priest go: they keep their own faith, but no longer preach it or take its stipend. */
    dismiss(player, world, key) {
        const e = FaithClergy._entry(player, key);
        if (!e) return { success: false, reason: 'They are not of your clergy.' };
        if (e.mission) FarHire.cancel(player, world, e.mission.key);
        const { p } = FaithClergy.person(world, e);
        if (p && p.clergy) delete p.clergy;
        FaithClergy._drop(player, e);
        return { success: true, name: e.name };
    },

    /**
     * Towns a priest could be sent to, those without the faith first, then
     * nearest: [{ q, r, name, dist, days, travel, presence }].
     */
    missionTargets(player, world, key) {
        const C = FaithClergy.config();
        const e = FaithClergy._entry(player, key);
        if (!e || !world || typeof world.getSettlementViews !== 'function' || !player.religion) return [];
        const W = world.width || 0;
        const out = [];
        for (const v of world.getSettlementViews()) {
            if (!v || !Number.isFinite(v.q) || (v.q === e.q && v.r === e.r)) continue;
            const d = Hex.wrappingDistance(v.q, v.r, e.q, e.r, W);
            const j = FarHire.journey(d, C.mission);
            const t = FaithClergy._tile(world, v.q, v.r);
            const name = v.name || (t && t.settlement && t.settlement.name) || 'a town';
            out.push({ q: v.q, r: v.r, name, dist: d, days: j.days, travel: j.travel, presence: Religion.getPresence(player.religion, v.q, v.r) });
        }
        out.sort((a, b) => (a.presence > 0) - (b.presence > 0) || a.dist - b.dist || a.q - b.q || a.r - b.r);
        return out.slice(0, Math.max(1, _num(C.mission.targets, 6)));
    },

    /** Send a priest as a missionary to the town at q,r: the road paid into their purse now. */
    sendMission(player, world, key, q, r) {
        const e = FaithClergy._entry(player, key);
        if (!e) return { success: false, reason: 'They are not of your clergy.' };
        if (e.mission) return { success: false, reason: `${e.name} is already on the road to ${e.mission.to.name}.` };
        const { folk, p } = FaithClergy.person(world, e);
        if (!p || !Townsfolk.isHere(p)) return { success: false, reason: `${e.name} is not to be found.` };
        if (p.servesTemple) return { success: false, reason: `${e.name} keeps one of your temples: let them go from it first.` };
        if (p.farCall || p.templeCall) return { success: false, reason: `${e.name} has been sent for elsewhere.` };
        const t = FaithClergy.missionTargets(player, world, key).find(x => x.q === q && x.r === r);
        if (!t) return { success: false, reason: 'That town is beyond their reach.' };
        if (_num(player.gold) < t.travel) return { success: false, reason: `The road costs ${Utils.formatGold(t.travel)}g.` };
        FaithClergy._pay(player, folk, p, t.travel, world);
        const cand = { q: e.q, r: e.r, id: e.pid, town: e.town, name: e.name, days: t.days };
        const coming = FarHire.add(player, FarHire.send(world, cand, { q, r, name: t.name }, 'mission', { clergyKey: e.key }));
        e.mission = { key: coming.key, to: { q, r, name: t.name }, arrives: coming.arrives };
        return { success: true, priest: e, target: t, coming };
    },

    /** Call a mission off: they stay at home (the road money is theirs). */
    callOffMission(player, world, key) {
        const e = FaithClergy._entry(player, key);
        if (!e || !e.mission) return { success: false, reason: 'They are not on the road.' };
        FarHire.cancel(player, world, e.mission.key);
        e.mission = null;
        return { success: true, name: e.name };
    },

    // ── The arrival (player/farCalls.js, purpose 'mission') ──

    farArriveOpts() {
        return { alone: !!FaithClergy.config().mission.alone, why: 'mission' };
    },

    onFarArrive(player, world, rec, arrived) {
        const e = FaithClergy._entry(player, rec && rec.clergyKey);
        const to = (rec && rec.to) || {};
        if (!e) return null;
        e.mission = null;
        if (!arrived || arrived.home || !arrived.p) {
            // (they never set out, or found no roll to live on: they are lost to the faith)
            if (arrived && arrived.p && arrived.p.clergy) delete arrived.p.clergy;
            FaithClergy._drop(player, e);
            return { title: '⛪ The Mission Failed', text: `${e.name} never reached ${to.name || 'the town'} to preach.` };
        }
        const day = _day(world);
        const old = FarHire.person(world, rec.from).p;
        const since = old && old.clergy ? old.clergy.since : e.since;
        if (old && old.clergy) delete old.clergy;
        const np = arrived.p;
        np.clergy = { faith: FaithClergy.faithId(player), since, mission: day };
        e.q = to.q; e.r = to.r; e.pid = np.id; e.town = (arrived.s && arrived.s.name) || to.name || e.town;
        e.carry = 0;
        const seeded = player.religion ? Religion.addPresence(player.religion, to.q, to.r, _num(FaithClergy.config().mission.seedPresence)) : 0;
        return {
            title: '⛪ The Missionary Arrives',
            text: `${e.name} has come to ${e.town} to preach ${FaithClergy.faithId(player) || 'your faith'}${seeded > 0 ? `; the first sermons win over ${Math.max(1, Math.round(seeded * 100))}% of the town` : ''}.`,
        };
    },

    // ── The day ──

    /** Stipends, the gone and the dead, the day's sermons. → { notices: [{ icon, title, text, type }], preached } */
    processDay(player, world) {
        const out = { notices: [], preached: 0 };
        const list = FaithClergy.priests(player);
        if (!player || !world || !list.length) return out;
        const C = FaithClergy.config();
        const religion = player.religion;
        const faith = FaithClergy.faithId(player);
        const day = _day(world);
        const mult = religion ? PlayerReligion.conversionMultiplier(player) : 0;
        for (const e of list.slice()) {
            const { folk, p } = FaithClergy.person(world, e);
            // (the faith gone, or they died, moved away, or set it down)
            if (!faith || !p || p.died != null || !p.clergy || p.clergy.faith !== faith
                || (!Townsfolk.isHere(p) && !e.mission)) {
                if (p && p.clergy && p.clergy.faith === faith) delete p.clergy;
                FaithClergy._drop(player, e);
                const why = !faith ? 'sets down the orders: the faith is no more'
                    : p && p.died != null ? 'has died' : p && Townsfolk.isHere(p) ? 'has set down the orders' : 'has moved away';
                out.notices.push({ icon: '⛪', title: 'A Priest Lost', text: `${e.name} of ${e.town} ${why}.`, type: 'warning' });
                continue;
            }
            // A mission the road book no longer knows (called off elsewhere)
            if (e.mission && !FarHire.pending(player, c => c.key === e.mission.key).length) e.mission = null;
            // The stipend
            if (day >= _num(e.paidTo, day)) {
                if (_num(player.gold) >= e.stipend) {
                    FaithClergy._pay(player, folk, p, e.stipend, world);
                    e.missed = 0;
                } else {
                    e.missed = _num(e.missed) + 1;
                    if (e.missed >= C.missedToLeave) {
                        delete p.clergy;
                        if (e.mission) FarHire.cancel(player, world, e.mission.key);
                        FaithClergy._drop(player, e);
                        out.notices.push({ icon: '⛪', title: 'A Priest Renounces', text: `${e.name} of ${e.town}, unpaid ${e.missed} months, sets down the orders of ${faith}.`, type: 'warning' });
                        continue;
                    }
                    out.notices.push({ icon: '⛪', title: 'A Stipend Unpaid', text: `You could not pay ${e.name} of ${e.town} their ${Utils.formatGold(e.stipend)}g.`, type: 'warning' });
                }
                e.paidTo = _num(e.paidTo, day) + C.payDays;
            }
            // The day's sermon (not on the road)
            if (e.mission || !religion || !Townsfolk.isHere(p)) continue;
            const tile = FaithClergy._tile(world, e.q, e.r);
            const s = tile && tile.settlement;
            if (!s) continue;
            const church = PlayerReligion.stateChurchAt(s, world);
            const banned = church ? PlayerReligion.preachBan(player, church.kingdom.id, day) : 0;
            const m = mult * (banned ? _num(C.preach.bannedMult, 0.4) : 1);
            // (the people he wins are real: those of the town who do not follow yet, systems/faithFollowers.js)
            const before = Religion.getPresence(religion, e.q, e.r);
            FaithFollowers.townAt(tile);
            FaithFollowers.convert(world, religion, s, _num(C.preach.presence) * m);
            e.carry = _num(e.carry) + _num(s.population) * _num(C.preach.followerShare) * m * (1 - before);
            const whole = Math.floor(e.carry + 1e-9);
            if (whole > 0) {
                e.carry -= whole;
                FaithFollowers.winHeads(world, religion, s, whole);
            }
            FaithFollowers.sync(world, religion, true);
            out.preached++;
        }
        return out;
    },

    /** The book for the panel: [{ entry, here, letters }]. */
    summary(player, world) {
        return FaithClergy.priests(player).map(e => {
            const { p } = FaithClergy.person(world, e);
            return { entry: e, alive: !!(p && p.died == null), presence: player.religion ? Religion.getPresence(player.religion, e.q, e.r) : 0, servesTemple: !!(p && p.servesTemple) };
        });
    },
};
