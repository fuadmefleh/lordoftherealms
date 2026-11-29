// ============================================
// EVENING COMPANY — the day's last hours spent with people
// ============================================
// After self-care (player/autoUpkeep.js) and the standing order
// (player/standingOrders.js) have had their share of the day's points, the
// character spends an hour or two of what is left with the people in their
// life — so a long Wait (ui/timeSkip.js runs the real End Turn each day) keeps
// the ties that the days would otherwise wear down, and lets them grow:
//
//   spouse     an evening together: affection, their company (at home, on the
//              road with you, or in the town they live in)
//   children   time together through the raising system (systems/raising.js
//              spendTime: its own few-times-a-year limit, the bond, the
//              lessons), at home only, gentle pastimes only — no hard lessons,
//              no spoiling, nothing with a risk
//   kin and    the people you know who live in the town you stand in (parents,
//   friends    siblings, friends, acquaintances), the least lately seen first:
//              their regard grows slowly (personality and charisma count) and
//              the "not seen in a month" drift (Relationships.processDailyEvents)
//              stops for them. An evening can go badly now and then.
//   court      your courtiers, when you are at home (or have no home): their
//              regard feeds their loyalty (Court.loyaltyTarget)
//   courtship  someone you are already courting (rel.romantic) here: affection
//              grows, but only up to `courtship.cap` — the proposal, and
//              anything past flirting, stay yours to make. Never while married.
//   new faces  in a town where you know few people, now and then you get to
//              know one of its townsfolk (Relationships.getNPCsAtSettlement).
//
// Evenings alone can never lift a tie above `cap` (deep friendship takes the
// player's own deeds), nor start a romance. Each visit costs `ap` points and
// eases the social need. Setting: player.eveningCompany = { mode } —
// 'all' (default), 'kin' (only people you already know; no courting, no new
// faces) or 'off'. Set in the Wait panel; saved (systems/saveLoad.js).
//
// Randomness: its own seeded stream (world seed × day × tag) — the shared
// stream is never drawn on. Domain rules: player / world are parameters.
// Tunables: data/eveningCompany.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Relationships } from '../systems/relationships.js';
import { Raising } from '../systems/raising.js';
import { Court } from '../systems/court.js';
import { Parentage } from './parentage.js';
import { AutoUpkeep } from './autoUpkeep.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const _day = world => _num(world && world.day);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const MODES = ['all', 'kin', 'off'];

const DEFAULTS = {
    enabled: true,
    ap: 1,
    maxVisits: 2,
    cap: 70,
    gain: { min: 1, max: 3 },
    badChance: 0.06,
    badLoss: { min: 1, max: 3 },
    needs: { social: 10, fun: 4 },
    spouse: { affection: { min: 1, max: 2 }, score: { min: 0, max: 1 }, needs: { social: 14, fun: 4, comfort: 4 } },
    courtship: { affection: { min: 1, max: 3 }, cap: 45 },
    child: { activities: ['tales', 'riddles', 'maps', 'chapel', 'ledgers', 'petitions', 'spar'], needs: { social: 8, fun: 6 } },
    meet: { knownBelow: 3, chance: 0.3, gain: { min: 2, max: 4 } },
    knownAt: 10,
    priority: { spouse: 3, child: 2.6, courtship: 1.6, court: 1.1, friend: 1, meet: 0.6 },
    staleDays: 30,
    modes: {
        all: { name: 'Keep company', icon: '🕯️', desc: 'Evenings with your family, friends and court; courtships carried on gently; new faces met in towns where you know few.' },
        kin: { name: 'Only those you know', icon: '🏡', desc: 'Evenings with your family, friends and court — no courting, no new acquaintances.' },
        off: { name: 'Keep to yourself', icon: '🚪', desc: 'Your evenings are your own. Ties left untended slowly cool.' },
    },
};

function _rng(world, tag) {
    const seed = (world && world.generationParams && world.generationParams.seed) || (world && world.seed) || 1;
    let s = (Utils.hashStr(`${seed}|evening|${_day(world)}|${tag}`) >>> 0) || 1;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const _roll = (rnd, r) => {
    const lo = Math.round(_num(r && r.min)), hi = Math.round(_num(r && r.max, lo));
    return lo + Math.floor(rnd() * (Math.max(lo, hi) - lo + 1));
};

function _needs(player, needs) {
    if (typeof player.modifyNeed !== 'function') return;
    for (const [k, v] of Object.entries(_obj(needs))) player.modifyNeed(k, _num(v));
}

const _name = npc => (npc && (npc.firstName || npc.name)) || 'someone';

export const EveningCompany = {
    MODES,

    config() {
        const d = _obj(DataLoader._gamedata && DataLoader._gamedata.eveningCompany);
        const merge = (k) => ({ ...DEFAULTS[k], ..._obj(d[k]) });
        const modes = {};
        for (const m of MODES) modes[m] = { ...DEFAULTS.modes[m], ..._obj(_obj(d.modes)[m]) };
        return {
            ...DEFAULTS,
            ...Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith('_'))),
            gain: merge('gain'), badLoss: merge('badLoss'), needs: merge('needs'), spouse: merge('spouse'),
            courtship: merge('courtship'), child: merge('child'), meet: merge('meet'), priority: merge('priority'),
            modes,
        };
    },

    /** The player's setting ('all' unless set otherwise). */
    mode(player) {
        const m = player && player.eveningCompany && player.eveningCompany.mode;
        return MODES.includes(m) ? m : 'all';
    },

    set(player, mode) {
        if (!player || !MODES.includes(mode)) return { ok: false };
        player.eveningCompany = { ..._obj(player.eveningCompany), mode };
        return { ok: true, mode };
    },

    /** Every setting, in menu order: { id, name, icon, desc }. */
    list() {
        const cfg = EveningCompany.config();
        return MODES.map(id => ({ id, ...cfg.modes[id] }));
    },

    /** Under the player's own roof (a house of theirs, or the family home while their parents rule). */
    atHome(player, world) {
        if ((player.houses || []).some(h => h && h.q === player.q && h.r === player.r)) return true;
        try { if (Parentage._atHome(player, world)) return true; } catch { /* no parentage */ }
        return false;
    },

    _hasHome(player) {
        return (player.houses || []).length > 0 || !!(player.parentage && player.parentage.home);
    },

    _livesHere(npc, tile) {
        if (!npc || !tile || !tile.settlement) return false;
        if (Number.isFinite(npc.settlementQ) && Number.isFinite(npc.settlementR)) return npc.settlementQ === tile.q && npc.settlementR === tile.r;
        return !!npc.settlementName && npc.settlementName === tile.settlement.name;
    },

    _seen(npc, day) {
        return day - _num(npc && npc.lastInteraction);
    },

    /** Who could share the evening here → [{ kind, npc?, child?, score }]. */
    candidates(player, world, opts = {}) {
        const cfg = opts.cfg || EveningCompany.config();
        const mode = opts.mode || EveningCompany.mode(player);
        if (mode === 'off') return [];
        const day = _day(world);
        const tile = world && typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
        const home = EveningCompany.atHome(player, world);
        const P = cfg.priority;
        const rels = player.relationships || {};
        const stale = (npc) => Math.min(2, EveningCompany._seen(npc, day) / Math.max(1, cfg.staleDays));
        const out = [];
        const taken = new Set();
        let party = [];
        try { party = Relationships.getTravelPartyMembers(player) || []; } catch { party = []; }
        const partyIds = new Set(party.map(n => n && n.id));

        // The spouse: at home, on the road with you, or in their own town
        const spouse = player.spouse ? Relationships.getNPC(player.spouse) : null;
        if (spouse && spouse.isAlive !== false && (home || partyIds.has(spouse.id) || EveningCompany._livesHere(spouse, tile))) {
            out.push({ kind: 'spouse', npc: spouse, score: P.spouse + stale(spouse) });
            taken.add(spouse.id);
        }
        // Children at home, when the raising system allows time together
        if (home) {
            for (const c of player.children || []) {
                if (!c || c.isAlive === false || c.deathDay != null) continue;
                let st;
                try { st = Raising.timeStatus(player, world, c); } catch { st = null; }
                if (!st || !st.ok) continue;
                const acts = EveningCompany._childActs(player, world, c, cfg);
                if (!acts.length) continue;
                out.push({ kind: 'child', child: c, score: P.child + (100 - Raising.bond(c)) / 100 });
            }
        }
        // The court, at home (or with no home: it goes where you go)
        if (home || !EveningCompany._hasHome(player)) {
            let court = [];
            try { court = Court.members(player) || []; } catch { court = []; }
            for (const npc of court) {
                if (!npc || taken.has(npc.id)) continue;
                taken.add(npc.id);
                out.push({ kind: 'court', npc, score: P.court + stale(npc) });
            }
        }
        // People you know who live here (and courtships under way)
        if (tile && tile.settlement) {
            const reg = Relationships._npcs || [];
            for (const npc of reg) {
                if (!npc || npc.isAlive === false || taken.has(npc.id) || npc.atCourt) continue;
                if (!EveningCompany._livesHere(npc, tile) && !partyIds.has(npc.id)) continue;
                const rel = rels[npc.id];
                if (!rel) continue;
                const courting = rel.romantic && !player.spouse && mode === 'all' && !npc.isMarried;
                if (courting) {
                    out.push({ kind: 'courtship', npc, score: P.courtship + stale(npc) });
                    taken.add(npc.id);
                    continue;
                }
                if (_num(rel.score) < _num(cfg.knownAt, 10)) continue;
                out.push({ kind: 'friend', npc, score: P.friend + stale(npc) + (_num(rel.score) >= 30 ? 0.3 : 0) });
                taken.add(npc.id);
            }
        }
        // New faces: a town where you know few
        if (mode === 'all' && tile && tile.settlement && !opts.noMeet) {
            const known = out.filter(c => c.kind === 'friend' || c.kind === 'courtship').length;
            if (known < _num(cfg.meet.knownBelow, 3)) out.push({ kind: 'meet', score: P.meet });
        }
        return out.sort((a, b) => b.score - a.score);
    },

    /** The gentle pastimes that fit a child now (no risk, no hard lesson, no spoiling). */
    _childActs(player, world, child, cfg) {
        const allow = new Set(cfg.child.activities || []);
        let acts = [];
        try { acts = Raising.activitiesFor(player, world, child) || []; } catch { acts = []; }
        return acts.filter(a => a && a.fits && allow.has(a.id) && !a.risk);
    },

    /** A tie moved by an evening; never above cap by evenings alone. → the change. */
    _grow(player, npc, by, cfg, day) {
        const rel = Relationships.getRelationship(player, npc.id);
        const before = _num(rel.score);
        let after = before;
        if (by > 0) after = before >= cfg.cap ? before : Math.min(cfg.cap, before + by);
        else after = Math.max(-100, before + by);
        rel.score = _clamp(Math.round(after), -100, 100);
        if (!Array.isArray(rel.history)) rel.history = [];
        rel.history.push({ day, action: 'evening', result: by >= 0 ? 'success' : 'failed', gain: rel.score - before });
        if (rel.history.length > 30) rel.history.splice(0, rel.history.length - 30);
        npc.lastInteraction = day;
        return { before, after: rel.score };
    },

    /** The regard an evening earns: the roll, their temper, your charm. */
    _gainFor(player, npc, rnd, cfg) {
        const base = _roll(rnd, cfg.gain);
        let mod = 1;
        try {
            const pers = Relationships._getPersonalities()[npc.personality];
            if (pers && Number.isFinite(pers.friendModifier)) mod *= pers.friendModifier;
        } catch { /* no personalities */ }
        mod *= 1 + (_num(player.charisma, 5) - 5) * 0.05;
        return Math.max(0, Math.round(base * mod));
    },

    /** A level crossed ("now your Friend") → a line, or null. */
    _levelUp(before, after) {
        if (after <= before) return null;
        const a = Relationships.getRelationshipLevel(before), b = Relationships.getRelationshipLevel(after);
        return a && b && a.id !== b.id ? b : null;
    },

    _visit(player, world, c, cfg) {
        const day = _day(world);
        const rnd = _rng(world, `${c.kind}|${c.npc ? c.npc.id : c.child ? c.child.id : 'meet'}`);
        if (c.kind === 'spouse') {
            const rel = Relationships.getRelationship(player, c.npc.id);
            rel.affection = _clamp(_num(rel.affection) + _roll(rnd, cfg.spouse.affection), 0, 100);
            EveningCompany._grow(player, c.npc, _roll(rnd, cfg.spouse.score), cfg, day);
            _needs(player, cfg.spouse.needs);
            const lines = ['spent the evening with {n}', 'shared supper and the day\'s news with {n}', 'sat up late talking with {n}', 'walked out with {n} as the light went'];
            return { icon: '💞', who: _name(c.npc), text: lines[Math.floor(rnd() * lines.length)].replace('{n}', `${_name(c.npc)}, your spouse`) };
        }
        if (c.kind === 'child') {
            const acts = EveningCompany._childActs(player, world, c.child, cfg);
            const act = acts[Math.floor(rnd() * acts.length)];
            if (!act) return null;
            const r = Utils.withRng(rnd, () => Raising.spendTime(player, world, c.child.id, act.id));
            if (!r || !r.success) return null;
            _needs(player, cfg.child.needs);
            const label = String(act.name || act.label || act.id).toLowerCase();
            return { icon: '👪', who: c.child.firstName, text: `gave ${c.child.firstName} an evening (${label}; bond ${Raising.bondLabel(r.bond).toLowerCase()})`, notice: { icon: '👪', title: `Time with ${c.child.firstName}`, text: r.text, type: 'info' } };
        }
        if (c.kind === 'courtship') {
            const rel = Relationships.getRelationship(player, c.npc.id);
            const capA = _num(cfg.courtship.cap, 45);
            const was = _num(rel.affection);
            if (was < capA) rel.affection = Math.min(capA, was + _roll(rnd, cfg.courtship.affection));
            EveningCompany._grow(player, c.npc, Math.max(0, Math.round(EveningCompany._gainFor(player, c.npc, rnd, cfg) / 2)), cfg, day);
            _needs(player, cfg.needs);
            const stage = Relationships.getCourtingStage(_num(rel.affection), false);
            const before = Relationships.getCourtingStage(was, false);
            const lines = ['passed the evening in {n}\'s company', 'walked {n} home', 'shared a cup and a laugh with {n}'];
            const out = { icon: '🌹', who: _name(c.npc), text: lines[Math.floor(rnd() * lines.length)].replace('{n}', _name(c.npc)) };
            if (stage && before && stage.id !== before.id) out.notice = { icon: stage.icon || '🌹', title: `${_name(c.npc)}: ${stage.label}`, text: `Your evenings together have brought you and ${_name(c.npc)} to ${String(stage.label).toLowerCase()}. ${rel.affection >= capA ? 'What comes next is yours to say.' : ''}`.trim(), type: 'success' };
            return out;
        }
        if (c.kind === 'meet') {
            const tile = world.getTile(player.q, player.r);
            if (rnd() >= _num(cfg.meet.chance, 0.3)) return null;
            let people = [];
            try { people = Utils.withRng(rnd, () => Relationships.getNPCsAtSettlement(tile, world, player)) || []; } catch { people = []; }
            const rels = player.relationships || {};
            const fresh = people.filter(n => n && n.isAlive !== false && n.id !== player.spouse && !n.atCourt && _num((rels[n.id] || {}).score) < _num(cfg.knownAt, 10));
            if (!fresh.length) return null;
            const npc = fresh[Math.floor(rnd() * fresh.length)];
            if (!npc.metDay) npc.metDay = day;
            const g = EveningCompany._grow(player, npc, _roll(rnd, cfg.meet.gain), cfg, day);
            _needs(player, cfg.needs);
            const occ = npc.occupation ? `, a ${String(npc.occupation).toLowerCase()}` : '';
            const up = EveningCompany._levelUp(g.before, g.after);
            return { icon: '🤝', who: _name(npc), text: `got to know ${_name(npc)}${occ}`, met: true,
                notice: up ? { icon: up.icon || '🤝', title: `A New ${up.label}`, text: `You fell to talking with ${_name(npc)}${occ} of ${tile.settlement.name}, and now count them an ${String(up.label).toLowerCase()}.`, type: 'info' } : null };
        }
        // friend / court: mostly good evenings, now and then a sour one
        const bad = rnd() < _num(cfg.badChance, 0.06);
        const by = bad ? -_roll(rnd, cfg.badLoss) : EveningCompany._gainFor(player, c.npc, rnd, cfg);
        const g = EveningCompany._grow(player, c.npc, by, cfg, day);
        _needs(player, bad ? { social: Math.round(_num(cfg.needs.social) / 2) } : cfg.needs);
        const who = _name(c.npc);
        const role = c.kind === 'court' ? ' of your court' : '';
        if (bad) {
            const lines = ['fell out with {n} over a cup too many', 'had sharp words with {n}', 'found {n} poor company tonight'];
            return { icon: '😠', who, bad: true, text: lines[Math.floor(rnd() * lines.length)].replace('{n}', `${who}${role}`) };
        }
        const lines = ['spent the evening with {n}', 'shared a meal with {n}', 'swapped stories with {n}', 'played at dice for beans with {n}'];
        const up = EveningCompany._levelUp(g.before, g.after);
        return { icon: c.kind === 'court' ? '🏰' : '🍻', who, text: lines[Math.floor(rnd() * lines.length)].replace('{n}', `${who}${role}`),
            notice: up ? { icon: up.icon || '😊', title: `${who}: ${up.label}`, text: `The evenings you've spent together have made ${who}${role} your ${String(up.label).toLowerCase()}.`, type: 'success' } : null };
    },

    /**
     * Spend up to maxVisits evenings' hours with people, from the day's spare points.
     * opts: { ap (default player.actionPoints), mode }.
     * → { steps: [{ icon, text, who, kind }], notices, apSpent, text } or null.
     */
    run(player, world, opts = {}) {
        const cfg = EveningCompany.config();
        if (!cfg.enabled || !player || !world) return null;
        const mode = opts.mode || EveningCompany.mode(player);
        if (mode === 'off' || AutoUpkeep.blocked(player)) return null;
        const cost = Math.max(0, Math.floor(_num(cfg.ap, 1)));
        let ap = Math.max(0, Math.floor(_num(opts.ap != null ? opts.ap : player.actionPoints)));
        const list = EveningCompany.candidates(player, world, { cfg, mode });
        const steps = [], notices = [];
        let apSpent = 0;
        for (const c of list) {
            if (steps.length >= _num(cfg.maxVisits, 2) || ap < cost) break;
            let step = null;
            try { step = EveningCompany._visit(player, world, c, cfg); } catch (e) { step = null; }
            if (!step) continue;
            ap -= cost;
            apSpent += cost;
            steps.push({ ...step, kind: c.kind });
            if (step.notice) notices.push(step.notice);
        }
        if (!steps.length) return null;
        player.actionPoints = Math.max(0, _num(player.actionPoints) - apSpent);
        const last = { day: _day(world), steps: steps.map(s => ({ kind: s.kind, who: s.who, icon: s.icon, bad: !!s.bad, met: !!s.met })), notices: notices.map(n => n.title) };
        player.eveningCompany = { ..._obj(player.eveningCompany), mode, last };
        return { steps, notices, apSpent, text: EveningCompany.describe(steps) };
    },

    describe(steps) {
        const bits = steps.map(s => s.text);
        const list = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits[0];
        return `In the evening you ${list}.`;
    },
};
