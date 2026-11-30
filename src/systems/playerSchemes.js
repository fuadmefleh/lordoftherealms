// ============================================
// PLAYER SCHEMES — the player plots against a rival House
// ============================================
// The rival Houses (systems/rivalHouses.js: heads, heirs, purses, estates,
// retinues) plot against the player through named townsfolk
// (systems/schemes.js, systems/rivalAgents.js). This is the other side of the
// board: the player hires a real townsperson in a rival's seat (or near one
// of its estates) and sets them to work.
//
//   PLOTS (one-off, ripen over days, then strike or fail):
//     slander    their standing at the courts falls, and their renown
//     theft      coin out of the rival's purse into the player's (a real transfer)
//     sabotage   fire at one of their estates: the repairs come out of their purse
//                into the estate's town, the month's rents with them
//     raid       armed men on an estate: a share of the purse carried off to the
//                player, a guard of theirs cut down, repairs on top
//     incite     their seat town stirred against them: its people unhappier
//                (settlement.happiness, read by revolts), their own court
//                cooler, and coin spent calming it
//     assassin   a blade for the head (RivalHouses._succeed: the heir takes the
//                House) or the heir (gone from the family); a miss wounds and
//                they hire guards
//   The chance is the agent's skill against the House's guard and its head's
//   intrigue, helped by a saboteur planted in their household. On a failure
//   — and sometimes on a success — the agent is caught: they are driven out of
//   town, the House's feud with yours flares (and its allies'), the head
//   remembers it, the realm's court thinks less of you, and its law puts the
//   crime on your sheet (systems/wanted.js) — the mirror of what happens to a
//   rival's agent caught in your towns.
//
//   AGENTS (planted, paid weekly into their own purse, may be found out):
//     informant  in the rival's household: their purse, errand and intentions
//                shown in the rival panel, their hidden plots against you
//                brought to light each week, and names named of the agents they
//                keep in your towns (RivalAgents suspicion).
//     saboteur   in the household: your plots against them likelier.
//
// Coin: every fee is paid into the agent's own purse (Townsfolk purse), every
// expense into the town where the work is done; what is taken from a rival is
// taken out of rival.gold. Randomness: hashed rolls only (world seed, ids,
// day) and the day's work runs inside its own seeded stream (Utils.withRng),
// so no other system's dice move. State on player.playerSchemes (saved).
// Content: data/playerSchemes.json (gamedata key `playerSchemes`), laid over
// DEFAULTS. No import-time effects.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { House } from './house.js';
import { Schemes } from './schemes.js';
import { Townsfolk } from './townsfolk.js';
import { FarHire } from './farHire.js';
import { Ledger } from './ledger.js';
import { RivalHouses } from './rivalHouses.js';
import { Wanted } from './wanted.js';
import { Estates } from '../world/estates.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
// (run time only: a head or heir of theirs murdered and the deed known — blood owed)
import { BloodFeuds } from './bloodFeuds.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _day = (world) => _num(world && world.day);
const _r2 = (v) => Math.round(v * 100) / 100;
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function _roll(key) {
    let h = Utils.hashStr(String(key)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return (h % 100000) / 100000;
}

function _seed(world) {
    const p = world && world.generationParams;
    return _num(p && p.seed, 1);
}

function _between(range, roll, d) {
    const [a, b] = Array.isArray(range) && range.length === 2 ? range : d;
    return a + (b - a) * roll;
}

const DEFAULTS = {
    enabled: true,
    maxActive: 3,            // plots in flight at once
    maxPerRival: 1,          // plots in flight against one House
    types: {
        slander: {
            name: 'Slander', icon: '🗣️', where: 'seat', cost: 60, fee: 20, days: [6, 10], base: 0.55,
            roles: ['traveler', 'merchant', 'villager', 'priest'], standing: 8, renown: 4,
            caughtFeud: 6, caughtRep: 2, crime: null, bounty: 0,
            desc: 'Lies about them told where it matters: their standing at the courts falls, and their renown.',
        },
        theft: {
            name: 'Rob their purse', icon: '💰', where: 'seat', cost: 50, fee: 30, days: [8, 14], base: 0.4,
            roles: ['merchant', 'villager'], share: [0.06, 0.12], max: 1500, minPurse: 300,
            caughtFeud: 12, caughtRep: 4, crime: 'theft from a noble House', bounty: 150,
            desc: 'A thief inside their household: coin out of their purse and into yours.',
        },
        sabotage: {
            name: 'Sabotage an estate', icon: '🔥', where: 'estate', cost: 70, fee: 25, days: [8, 12], base: 0.5,
            roles: ['blacksmith_npc', 'farmer', 'villager'], repairs: [80, 200],
            caughtFeud: 12, caughtRep: 4, crime: 'arson', bounty: 120,
            desc: 'Fire in the barns of one of their estates: the repairs and the month\'s rents are lost to them.',
        },
        raid: {
            name: 'Raid an estate', icon: '⚔️', where: 'estate', cost: 160, fee: 60, days: [10, 16], base: 0.4,
            roles: ['guard', 'villager'], loot: 0.06, lootMax: 800, repairs: [150, 350], guardsKilled: 1,
            caughtFeud: 20, caughtRep: 6, crime: 'raiding', bounty: 250,
            desc: 'Armed men on one of their estates: part of the purse carried off to you, a guard of theirs cut down.',
        },
        incite: {
            name: 'Stir their seat town', icon: '📣', where: 'seat', cost: 90, fee: 30, days: [10, 16], base: 0.45,
            roles: ['priest', 'farmer', 'villager'], happiness: 12, standing: 6, calm: [60, 150],
            caughtFeud: 12, caughtRep: 4, crime: 'sedition', bounty: 150,
            desc: 'Agitators in the town of their seat: its people turn on them, their court cools, and calming it costs them.',
        },
        assassin: {
            name: 'Send an assassin', icon: '🗡️', where: 'seat', cost: 300, fee: 150, days: [14, 24], base: 0.25, kill: 0.55,
            roles: ['villager', 'merchant', 'guard'], cooldown: 360,
            caughtFeud: 40, caughtRep: 12, crime: 'murder', grave: true, bounty: 600,
            desc: 'A blade for their head (the heir takes the House) or their heir.',
        },
    },
    chance: { perSkill: 0.04, skillFrom: 5, saboteur: 0.15, spymaster: 0.06, perGuard: 0.025, perIntrigue: 0.02, min: 0.05, max: 0.9 },
    discover: { onFail: 0.65, onWin: 0.12, perSkill: 0.03, perIntrigue: 0.015, min: 0.02 },
    caught: { renown: 2, memory: 1.5 },
    agents: {
        maxPerRival: 2, cadence: 7, offset: 3, foundMax: 0.5,
        kinds: {
            informant: {
                icon: '👂', label: 'Informant', cost: 120, weekly: 8, roles: ['merchant', 'villager', 'priest', 'traveler'],
                found: 0.03, perIntrigue: 0.004, caughtFeud: 8, caughtRep: 2, nameSuspicion: 15,
                desc: 'Sells word from inside their household: their purse, errands and intentions, and the plots they hatch against you.',
            },
            saboteur: {
                icon: '🔥', label: 'Saboteur', cost: 150, weekly: 10, roles: ['blacksmith_npc', 'farmer', 'villager'],
                found: 0.04, perIntrigue: 0.004, caughtFeud: 10, caughtRep: 3,
                desc: 'Ready to open doors and leave fires laid: your plots against them are likelier.',
            },
        },
    },
};

const PLOT_ORDER = ['slander', 'theft', 'sabotage', 'raid', 'incite', 'assassin'];

function _merge(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over || {})) {
        if (k.startsWith('_')) continue;
        out[k] = _obj(v) && _obj(base[k]) ? _merge(base[k], v) : v;
    }
    return out;
}

let _cfg = null;
let _cfgSrc;

export const PlayerSchemes = {

    DEFAULTS,
    PLOT_ORDER,

    config() {
        const g = DataLoader._gamedata;
        const src = g ? g.playerSchemes : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            _cfg = _merge(DEFAULTS, _obj(src) || {});
        }
        return _cfg;
    },

    type(id) {
        return PlayerSchemes.config().types[id] || null;
    },

    agentKind(id) {
        return PlayerSchemes.config().agents.kinds[id] || null;
    },

    // ──────────── STATE ────────────

    _blank() {
        return { plots: [], agents: [], nextId: 1, log: [], lastAssassin: null, stats: { hatched: 0, struck: 0, failed: 0, caught: 0, fizzled: 0, planted: 0, agentsCaught: 0, stolen: 0, revealed: 0 } };
    },

    state(player) {
        if (!player) return null;
        if (!_obj(player.playerSchemes)) player.playerSchemes = PlayerSchemes._blank();
        const st = player.playerSchemes;
        if (!Array.isArray(st.plots)) st.plots = [];
        if (!Array.isArray(st.agents)) st.agents = [];
        if (!Array.isArray(st.log)) st.log = [];
        if (!Number.isFinite(st.nextId)) st.nextId = 1;
        st.stats = { ...PlayerSchemes._blank().stats, ...(_obj(st.stats) || {}) };
        return st;
    },

    serialize(player) {
        return player && player.playerSchemes ? JSON.parse(JSON.stringify(player.playerSchemes)) : null;
    },

    loadState(player) {
        if (player) PlayerSchemes.state(player);
    },

    _log(st, day, text) {
        st.log.unshift({ day, text });
        if (st.log.length > 20) st.log.length = 20;
    },

    plots(player, key = null) {
        const st = player && _obj(player.playerSchemes);
        const list = st && Array.isArray(st.plots) ? st.plots : [];
        return key == null ? list : list.filter(p => String(p.rivalKey) === String(key));
    },

    agents(player, key = null) {
        const st = player && _obj(player.playerSchemes);
        const list = st && Array.isArray(st.agents) ? st.agents : [];
        return key == null ? list : list.filter(a => String(a.rivalKey) === String(key));
    },

    /** A planted agent of `kind` at work in this House. */
    hasAgent(player, key, kind) {
        return PlayerSchemes.agents(player, key).some(a => a.kind === kind);
    },

    // ──────────── WHERE AND WHO ────────────

    /** The rival House (a head in the flesh, not an estranged cadet branch) by key. */
    _rival(player, key) {
        const r = RivalHouses.rival(player, key);
        return r && !r.cadet ? r : null;
    },

    _settlement(world, q, r) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        return (t && t.settlement) || null;
    },

    /** The town at (q, r) and its roster (seeded on its own stream if no one has walked it): { s, folk, q, r } or null. */
    _townAt(world, q, r) {
        const s = PlayerSchemes._settlement(world, q, r);
        if (!s) return null;
        let folk = _obj(s.folk) && Array.isArray(s.folk.people) ? s.folk : null;
        if (!folk) folk = Townsfolk.seed(s, world, { q, r });
        if (!folk || Townsfolk.residents(folk).length < 3) return null;
        return { s, folk, q, r };
    },

    /** The rival's estates as places: [{ id, name, q, r, town }] (their town's live view). */
    estatesOf(world, rival) {
        const out = [];
        for (const e of RivalHouses.estates(world, rival)) {
            const live = Estates._liveOfKey(world, e.town);
            if (live && Number.isFinite(live.q)) out.push({ id: e.id, name: e.name, q: live.q, r: live.r, town: live.name || 'the town' });
        }
        return out;
    },

    /** Where a plot of `type` is worked: the rival's seat, or the estate named. → { q, r, name, estate? } or null */
    _place(world, rival, type, opts = {}) {
        const T = PlayerSchemes.type(type);
        if (!T) return null;
        if (T.where === 'estate') {
            const list = PlayerSchemes.estatesOf(world, rival);
            const e = opts.estate != null && opts.estate !== '' ? list.find(x => String(x.id) === String(opts.estate)) : list[0];
            if (e) return { q: e.q, r: e.r, name: e.town, estate: e.id, estateName: e.name };
            // (a House holding no estate has its own household at its seat: the barns, the stables and
            // the stores there are what fire and armed men find)
            return rival.seat ? { q: rival.seat.q, r: rival.seat.r, name: rival.seat.name || 'their seat', estate: null, estateName: `the household of ${rival.name}` } : null;
        }
        return rival.seat ? { q: rival.seat.q, r: rival.seat.r, name: rival.seat.name || 'their seat' } : null;
    },

    /** The people already working for someone (the player's agents, a rival's in the player's towns). */
    _taken(player) {
        const out = new Set();
        for (const a of PlayerSchemes.agents(player)) out.add(`${a.q},${a.r}:${a.pid}`);
        for (const p of PlayerSchemes.plots(player)) if (p.agent) out.add(`${p.agent.q},${p.agent.r}:${p.agent.pid}`);
        const ra = player && player.rivalAgents && Array.isArray(player.rivalAgents.agents) ? player.rivalAgents.agents : [];
        for (const a of ra) out.add(`${a.q},${a.r}:${a.pid}`);
        return out;
    },

    /** Hire a townsperson of the town at `place` suited to `roles`: the agent record, or null. */
    _cast(player, world, place, roles, key) {
        const town = PlayerSchemes._townAt(world, place.q, place.r);
        if (!town) return null;
        const taken = PlayerSchemes._taken(player);
        const day = _day(world);
        // (none already in another of the player's posts: a spy, a factor, a servant…)
        const busy = FarHire.serving(world, player, 'agent');
        let p = Schemes._castPerson(town.folk, world, roles, key);
        if (p && (taken.has(`${town.q},${town.r}:${p.id}`) || busy(p, town))) {
            const pool = Townsfolk.residents(town.folk).filter(x => !taken.has(`${town.q},${town.r}:${x.id}`) && !busy(x, town) && !x.rnpc && !x.wedHouse
                && Townsfolk.age(x, day) >= 17 && x.role !== 'child' && x.role !== 'noble');
            p = pool.length ? pool[Math.floor(_roll(`${key}|alt`) * pool.length) % pool.length] : null;
        }
        if (!p) return null;
        // Their knack for the work: by hash (no dice drawn), a little more for one in the trade
        const fit = (roles || []).indexOf(p.role);
        const skill = Math.min(10, 2 + Math.floor(_roll(`${key}|skill|${p.id}`) * 7) + (fit === 0 ? 2 : fit > 0 ? 1 : 0));
        return { town, person: p, rec: { q: town.q, r: town.r, pid: p.id, name: Townsfolk.name(p), role: Townsfolk.roleTitle(p), town: town.s.name || place.name || 'the town', skill } };
    },

    _person(world, rec) {
        if (!rec) return null;
        const s = PlayerSchemes._settlement(world, rec.q, rec.r);
        const folk = s && s.folk;
        const p = folk ? Townsfolk.get(folk, rec.pid) : null;
        return p && Townsfolk.isHere(p) ? { folk, person: p, settlement: s } : null;
    },

    /** Coin into a townsperson's own purse (their fee: a real transfer). */
    _payPerson(world, found, amount) {
        if (!found || !(amount > 0)) return 0;
        Townsfolk.purse(found.folk, found.person, world);
        found.person.purse = _r2(_num(found.person.purse) + amount);
        return amount;
    },

    /** Coin spent in a town (bribes, ale, hired hands); the nearest that keeps coin, else off the books. */
    _spendIn(world, q, r, amount, why = 'playerSchemes') {
        if (!(amount > 0)) return 0;
        const s = PlayerSchemes._settlement(world, q, r);
        if (Economy.payTown(s, amount)) return amount;
        if (!Economy.payNearest(world, q, r, amount)) MoneySupply.leak(world, -amount, why);
        return amount;
    },

    // ──────────── THE ODDS ────────────

    /** The chance a plot of `type` by an agent of `skill` against this House strikes. */
    chance(player, rival, type, skill = 5) {
        const T = PlayerSchemes.type(type);
        const C = PlayerSchemes.config().chance;
        if (!T || !rival) return 0;
        let c = _num(T.base);
        c += (_num(skill, 5) - _num(C.skillFrom, 5)) * _num(C.perSkill);
        const key = RivalHouses.keyOf(rival);
        if (PlayerSchemes.hasAgent(player, key, 'saboteur')) c += _num(C.saboteur);
        if (player && player.house && player.house.roles && player.house.roles.spymaster) c += _num(C.spymaster);
        c -= _num(rival.guard) * _num(C.perGuard);
        c -= _num(rival.head && rival.head.intrigue, 5) * _num(C.perIntrigue);
        return Math.round(_clamp(c, _num(C.min, 0.05), _num(C.max, 0.9)) * 100) / 100;
    },

    /** The chance the agent is caught (after a strike or a failure). */
    discoverChance(rival, skill, struck) {
        const D = PlayerSchemes.config().discover;
        const c = (struck ? _num(D.onWin) : _num(D.onFail)) - _num(skill, 5) * _num(D.perSkill) + _num(rival && rival.head && rival.head.intrigue, 5) * _num(D.perIntrigue);
        return _clamp(c, _num(D.min, 0.02), 0.95);
    },

    // ──────────── WHAT CAN BE DONE ────────────

    /** Why a plot of `type` cannot be hatched now (or null when it can). */
    blocked(player, world, key, type, opts = {}) {
        const C = PlayerSchemes.config();
        const T = PlayerSchemes.type(type);
        if (C.enabled === false) return 'Not in this world.';
        if (!T) return 'No such plot.';
        if (!player || !player.house) return 'You have no House to plot for.';
        if (player.interregnum) return 'There is no one to give the orders.';
        const rival = PlayerSchemes._rival(player, key);
        if (!rival || !rival.head) return 'No such rival House.';
        if (RivalHouses.inTruce(rival, world)) return `You are under a truce with ${rival.name}.`;
        const mine = PlayerSchemes.plots(player);
        if (mine.length >= _num(C.maxActive, 3)) return 'You have as many plots in hand as you can watch.';
        if (mine.filter(p => String(p.rivalKey) === String(key)).length >= _num(C.maxPerRival, 1)) return `A plot against ${rival.name} is already in hand.`;
        if (!PlayerSchemes._place(world, rival, type, opts)) return T.where === 'estate' ? `${rival.name} holds no estate to strike at.` : `${rival.name} has no seat to work in.`;
        if (type === 'theft' && _num(rival.gold) < _num(T.minPurse, 300)) return `${rival.name}'s purse is too thin to be worth the risk.`;
        if (type === 'assassin') {
            const st = PlayerSchemes.state(player);
            if (Number.isFinite(st.lastAssassin) && _day(world) - st.lastAssassin < _num(T.cooldown, 360)) return 'Another assassin so soon would be noticed.';
            if (!PlayerSchemes._assassinTarget(rival, opts.target)) return 'There is no one there to strike at.';
        }
        const cost = _num(T.cost) + _num(T.fee);
        if (_num(player.gold) < cost) return `Needs ${Utils.formatGold(cost)} gold.`;
        return null;
    },

    /** The plot that answers a scheme of theirs in kind (their sabotage, a sabotage of yours), or null. */
    answerFor(schemeType) {
        return { sabotage: 'sabotage', raid_property: 'raid', slander: 'slander', theft: 'theft', incite_unrest: 'incite', assassin: 'assassin' }[schemeType] || null;
    },

    /** A House has struck at you: remembered, so the Rival Houses panel can offer to answer it. */
    noteStruck(player, key, schemeType, day, text) {
        if (!player) return;
        PlayerSchemes.state(player).lastStruck = { key: String(key), type: schemeType, answer: PlayerSchemes.answerFor(schemeType), day: _num(day), text: String(text || '') };
    },

    /** The last strike against you, if it is still fresh (within `days`): { key, type, answer, day, text } or null. */
    struck(player, world, days = 90) {
        const s = player && player.playerSchemes && player.playerSchemes.lastStruck;
        return s && _day(world) - _num(s.day) <= days ? s : null;
    },

    /** The head (not in your keeping) or the heir: { who: 'head'|'heir', person } or null. */
    _assassinTarget(rival, which = null) {
        const h = rival && rival.head;
        if (!h) return null;
        if ((which == null || which === 'head') && !h.captiveOf && !rival.headCaptive) return { who: 'head', person: h };
        if (which == null || which === 'heir') {
            const heir = RivalHouses.heirOf(rival, { any: true });
            if (heir && !heir.captiveOf) return { who: 'heir', person: heir };
        }
        return null;
    },

    /**
     * Hatch a plot against a rival House: hire the agent (fee into their own
     * purse), pay the work's costs into the town, set the strike day.
     * opts: { estate (id, for sabotage/raid), target ('head'|'heir', for an assassin) }.
     * → { success, plot, text } or { success: false, reason }
     */
    hatch(player, world, key, type, opts = {}) {
        const why = PlayerSchemes.blocked(player, world, key, type, opts);
        if (why) return { success: false, reason: why };
        const st = PlayerSchemes.state(player);
        const T = PlayerSchemes.type(type);
        const rival = PlayerSchemes._rival(player, key);
        const day = _day(world);
        const place = PlayerSchemes._place(world, rival, type, opts);
        const id = st.nextId;
        const hk = `${_seed(world)}|pscheme${id}|${day}|${key}|${type}`;
        const hire = PlayerSchemes._cast(player, world, place, T.roles, hk);
        if (!hire) return { success: false, reason: `You find no one in ${place.name} willing to do it.` };
        st.nextId++;
        player.gold = _num(player.gold) - _num(T.cost) - _num(T.fee);
        Ledger.record(player, 'rivalAgents', -(_num(T.cost) + _num(T.fee)));
        PlayerSchemes._payPerson(world, { folk: hire.town.folk, person: hire.person }, _num(T.fee));
        PlayerSchemes._spendIn(world, hire.town.q, hire.town.r, _num(T.cost));
        const [d0, d1] = Array.isArray(T.days) ? T.days : [8, 14];
        const target = type === 'assassin' ? PlayerSchemes._assassinTarget(rival, opts.target) : null;
        const plot = {
            id, type, rivalKey: key, rivalName: rival.name, startDay: day,
            dueDay: day + d0 + Math.floor(_roll(`${hk}|days`) * (d1 - d0 + 1)),
            place: { q: place.q, r: place.r, name: place.name, estate: place.estate || null, estateName: place.estateName || null },
            agent: hire.rec,
            target: target ? { who: target.who, name: target.person.firstName } : null,
        };
        st.plots.push(plot);
        st.stats.hatched++;
        if (type === 'assassin') st.lastAssassin = day;
        Townsfolk.note(hire.person, day, 'plotted', null, player.house.name);
        PlayerSchemes._log(st, day, `${hire.rec.name} of ${hire.rec.town} hired to ${T.name.toLowerCase()} against ${rival.name}.`);
        const chance = Math.round(PlayerSchemes.chance(player, rival, type, hire.rec.skill) * 100);
        return {
            success: true, plot,
            text: `${hire.rec.name}, ${hire.rec.role} of ${hire.rec.town}, takes your coin (${Utils.formatGold(T.fee)}g, and ${Utils.formatGold(T.cost)}g for the work). ${T.name}${plot.target ? ` (${plot.target.who === 'head' ? RivalHouses.headName(rival) : `the heir, ${plot.target.name}`})` : plot.place.estateName ? ` at ${plot.place.estateName}` : ''} against ${rival.name}: about ${plot.dueDay - day} days, ${chance}% by your reckoning.`,
        };
    },

    /** Call off a plot not yet struck (the money spent stays spent). */
    abandon(player, world, plotId) {
        const st = PlayerSchemes.state(player);
        const p = st.plots.find(x => x.id === plotId);
        if (!p) return { success: false, reason: 'No such plot.' };
        st.plots = st.plots.filter(x => x !== p);
        PlayerSchemes._log(st, _day(world), `Called off the plot against ${p.rivalName}.`);
        return { success: true, text: `You call ${p.agent.name} off. What was paid is gone.` };
    },

    // ──────────── PLANTED AGENTS ────────────

    plantBlocked(player, world, key, kind) {
        const C = PlayerSchemes.config();
        const K = PlayerSchemes.agentKind(kind);
        if (C.enabled === false) return 'Not in this world.';
        if (!K) return 'No such agent.';
        if (!player || !player.house) return 'You have no House.';
        const rival = PlayerSchemes._rival(player, key);
        if (!rival || !rival.head) return 'No such rival House.';
        if (!rival.seat) return `${rival.name} has no seat to plant anyone in.`;
        if (PlayerSchemes.hasAgent(player, key, kind)) return `You already keep a ${K.label.toLowerCase()} in ${rival.name}'s household.`;
        if (PlayerSchemes.agents(player, key).length >= _num(C.agents.maxPerRival, 2)) return `You keep as many people in ${rival.name}'s household as you dare.`;
        if (_num(player.gold) < _num(K.cost)) return `Needs ${Utils.formatGold(K.cost)} gold.`;
        return null;
    },

    /** Buy someone in a rival House's seat. → { success, agent, text } */
    plant(player, world, key, kind) {
        const why = PlayerSchemes.plantBlocked(player, world, key, kind);
        if (why) return { success: false, reason: why };
        const st = PlayerSchemes.state(player);
        const K = PlayerSchemes.agentKind(kind);
        const rival = PlayerSchemes._rival(player, key);
        const day = _day(world);
        const id = st.nextId;
        const hire = PlayerSchemes._cast(player, world, { q: rival.seat.q, r: rival.seat.r, name: rival.seat.name }, K.roles, `${_seed(world)}|pagent${id}|${day}|${key}|${kind}`);
        if (!hire) return { success: false, reason: `No one in ${rival.seat.name || 'their seat'} will take your coin.` };
        st.nextId++;
        player.gold = _num(player.gold) - _num(K.cost);
        Ledger.record(player, 'rivalAgents', -_num(K.cost));
        PlayerSchemes._payPerson(world, { folk: hire.town.folk, person: hire.person }, _num(K.cost));
        const a = { id, kind, rivalKey: key, rivalName: rival.name, ...hire.rec, day, paidDay: day, intel: null };
        st.agents.push(a);
        st.stats.planted++;
        Townsfolk.note(hire.person, day, 'informant', null, player.house.name);
        PlayerSchemes._log(st, day, `${a.name} of ${a.town} bought as your ${K.label.toLowerCase()} in ${rival.name}'s household.`);
        if (kind === 'informant') PlayerSchemes._inform(player, world, a, { notices: [] });
        return { success: true, agent: a, text: `${Utils.formatGold(K.cost)} gold, and ${a.name}, ${a.role} of ${a.town}, is yours inside ${rival.name}'s household. ${Utils.formatGold(K.weekly)}g a week keeps them so.` };
    },

    /** Let a planted agent go. */
    dismiss(player, world, agentId) {
        const st = PlayerSchemes.state(player);
        const a = st.agents.find(x => x.id === agentId);
        if (!a) return { success: false, reason: 'No such agent.' };
        st.agents = st.agents.filter(x => x !== a);
        PlayerSchemes._log(st, _day(world), `${a.name} of ${a.town} let go.`);
        return { success: true, text: `You stop paying ${a.name}. They go back to their own life.` };
    },

    /** An informant's week: what the House is about, and its plots against you brought to light. */
    _inform(player, world, a, out) {
        const rival = PlayerSchemes._rival(player, a.rivalKey);
        if (!rival) return;
        const K = PlayerSchemes.agentKind('informant') || {};
        const day = _day(world);
        const p = rival.plan;
        const amb = rival.ambition ? (RivalHouses.config().ambitions[rival.ambition.id] || {}) : null;
        const intent = !p ? null
            : p.kind === 'shadow' ? `means to pay for a plot against you from ${p.to && p.to.name}`
                : p.kind === 'waylay' ? 'is hunting you on the roads'
                    : p.kind === 'law' ? `means to sue you at ${p.to && p.to.name}${p.ground ? ` (${String(p.ground).replace(/_/g, ' ')})` : ''}`
                        : p.kind === 'invest' ? `means to buy ${p.to && p.to.name} for about ${Utils.formatGold(_num(p.price))}g`
                            : null;
        // Their plots against you, still hidden: brought to light
        const plots = [];
        for (const s of Schemes.active(player)) {
            if (String(s.rivalId) !== String(a.rivalKey)) continue;
            plots.push({ type: s.type, dueDay: s.dueDay, target: s.target && s.target.label });
            if (s.revealed) continue;
            s.revealed = true;
            Schemes._suspect(player, world, s, 'plotting');
            PlayerSchemes.state(player).stats.revealed++;
            out.notices.push({ icon: '👂', title: 'Word from Inside', text: `${a.name} sends word: ${Schemes.describe(s)} in ${Math.max(0, s.dueDay - day)} day(s). Respond from Dynasty → House.`, type: 'warning' });
        }
        // ...and names named: the agents they keep in your towns grow easier to find
        const ra = player.rivalAgents && Array.isArray(player.rivalAgents.agents) ? player.rivalAgents.agents : [];
        for (const x of ra) if (x && String(x.rivalId) === String(a.rivalKey) && !x.known && !x.turned) x.suspicion = _num(x.suspicion) + _num(K.nameSuspicion, 15);
        a.intel = {
            day, gold: Math.round(_num(rival.gold)), guards: _num(rival.guard), doing: RivalHouses.doing(world, rival), intent,
            ambition: amb ? { name: amb.name, icon: amb.icon } : null, plots,
            agents: ra.filter(x => x && String(x.rivalId) === String(a.rivalKey) && !x.turned).length,
        };
    },

    // ──────────── THE DAY ────────────

    _rng(world) {
        return Utils.seededRandom((Utils.hashStr(`${_seed(world)}:playerSchemes:${_day(world)}`) >>> 0) % 233279 + 1);
    },

    /** The daily hook: plots ripen and strike; weekly, planted agents are paid, report and may be found out. → { notices } */
    processDay(player, world) {
        const out = { notices: [] };
        const C = PlayerSchemes.config();
        if (!player || !world || C.enabled === false || !player.house || player.interregnum) return out;
        const st = player.playerSchemes;
        if (!_obj(st) || (!(st.plots || []).length && !(st.agents || []).length)) return out;
        PlayerSchemes.state(player);
        Utils.withRng(PlayerSchemes._rng(world), () => {
            const day = _day(world);
            for (const p of st.plots.slice()) if (day >= _num(p.dueDay)) PlayerSchemes._resolve(player, world, p, out);
            const A = C.agents;
            if (day > 0 && (day + _num(A.offset)) % Math.max(1, _num(A.cadence, 7)) === 0) PlayerSchemes._agentsWeek(player, world, out);
        });
        return out;
    },

    _resolve(player, world, plot, out) {
        const st = PlayerSchemes.state(player);
        const day = _day(world);
        st.plots = st.plots.filter(x => x !== plot);
        const T = PlayerSchemes.type(plot.type);
        const rival = PlayerSchemes._rival(player, plot.rivalKey);
        const found = PlayerSchemes._person(world, plot.agent);
        if (!T || !rival || !rival.head || !found) {
            st.stats.fizzled++;
            const why = !rival ? `${plot.rivalName} is no longer your rival` : `${plot.agent.name} is gone from ${plot.agent.town}`;
            PlayerSchemes._log(st, day, `The plot against ${plot.rivalName} came to nothing: ${why}.`);
            out.notices.push({ icon: '🕯️', title: 'A Plot Fizzles', text: `Your plot against ${plot.rivalName} comes to nothing: ${why}.`, type: 'info' });
            return null;
        }
        const chance = PlayerSchemes.chance(player, rival, plot.type, plot.agent.skill);
        const struck = _roll(`ps-strike:${_seed(world)}:${plot.id}:${day}`) < chance;
        let text = null;
        if (struck) text = PlayerSchemes._effect(player, world, plot, rival, T, out);
        const done = struck && !!text;
        const caught = _roll(`ps-caught:${_seed(world)}:${plot.id}:${day}`) < PlayerSchemes.discoverChance(rival, plot.agent.skill, done);
        if (done) {
            st.stats.struck++;
            Townsfolk.record(found.folk, world, day, { k: 'plot', a: found.person.id, x: `${player.house.name}|${T.name.toLowerCase()} against ${rival.name}` });
            House._chronicle(player.house, world, `${player.house.name}'s agent strikes at ${rival.name}: ${text}`, ['rival', 'scheme', 'player']);
        } else {
            st.stats.failed++;
            text = `${plot.agent.name} failed: the ${T.name.toLowerCase()} against ${rival.name} came to nothing.`;
        }
        let caughtText = '';
        if (caught) caughtText = ` ${PlayerSchemes._caught(player, world, rival, plot.agent, found, T, plot)}`;
        PlayerSchemes._log(st, day, `${T.name} against ${rival.name}: ${done ? 'struck' : 'failed'}${caught ? ', and the agent was caught' : ''}.`);
        out.notices.push({ icon: done ? T.icon : '🕯️', title: done ? 'Your Plot Strikes' : 'Your Plot Fails', text: `${text}${caughtText}`, type: caught ? 'warning' : done ? 'success' : 'info' });
        return { plot, struck: done, caught };
    },

    /** What a plot does when it strikes. → text, or null when there was nothing to strike at. */
    _effect(player, world, plot, rival, T, out) {
        const roll = (k) => _roll(`ps-fx:${_seed(world)}:${plot.id}:${k}`);
        if (plot.type === 'slander') {
            const hit = [];
            for (const kid of Object.keys(rival.standing || {})) {
                rival.standing[kid] = Math.max(0, _num(rival.standing[kid]) - _num(T.standing, 8));
                const k = Estates.kingdom(world, kid);
                if (k) hit.push(k.name);
            }
            const lost = Math.min(_num(rival.renown), _num(T.renown, 4));
            rival.renown = _num(rival.renown) - lost;
            RivalHouses._note(rival, world, 'Ugly stories about the House are told at court.', 'shamed');
            return `Ugly stories about ${RivalHouses.headName(rival)} are told${hit.length ? ` at the courts of ${hit.slice(0, 3).join(', ')}` : ' wherever they are known'}: their standing falls${lost ? `, −${lost} renown` : ''}.`;
        }
        if (plot.type === 'theft') {
            const share = _between(T.share, roll('share'), [0.06, 0.12]);
            const take = Math.floor(Math.min(_num(T.max, 1500), Math.max(0, _num(rival.gold)) * share));
            if (!(take > 0)) return null;
            rival.gold = _r2(_num(rival.gold) - take);
            player.gold = _num(player.gold) + take;
            Ledger.record(player, 'schemeLosses', take);
            PlayerSchemes.state(player).stats.stolen += take;
            RivalHouses._note(rival, world, `Robbed of ${Utils.formatGold(take)}g from the household chests.`, 'loss');
            return `${Utils.formatGold(take)} gold is lifted from ${rival.name}'s chests and finds its way to yours.`;
        }
        if (plot.type === 'sabotage' || plot.type === 'raid') {
            const e = plot.place.estate != null ? RivalHouses.estates(world, rival).find(x => String(x.id) === String(plot.place.estate)) : null;
            // (an estate named that is gone fizzles; none named is the household at the seat)
            if (!e && plot.place.estate != null) return null;
            const repairs = Math.round(_between(T.repairs, roll('repairs'), [80, 200]));
            // The estate's gathered rents go to the repairs first, then the purse pays the rest — into the estate's town
            const h = e ? Estates.holder(world, RivalHouses.holderId(rival)) : null;
            const rents = h ? Math.min(repairs, Math.max(0, _num(h.purse))) : 0;
            if (h && rents > 0) h.purse = _r2(_num(h.purse) - rents);
            const fromPurse = Math.min(Math.max(0, _num(rival.gold)), repairs - rents);
            rival.gold = _r2(_num(rival.gold) - fromPurse);
            PlayerSchemes._spendIn(world, plot.place.q, plot.place.r, rents + fromPurse, 'rivalHouses');
            const parts = [`${Utils.formatGold(rents + fromPurse)}g of repairs`];
            if (plot.type === 'raid') {
                const loot = Math.floor(Math.min(_num(T.lootMax, 800), Math.max(0, _num(rival.gold)) * _num(T.loot, 0.06)));
                if (loot > 0) {
                    rival.gold = _r2(_num(rival.gold) - loot);
                    player.gold = _num(player.gold) + loot;
                    Ledger.record(player, 'schemeLosses', loot);
                    PlayerSchemes.state(player).stats.stolen += loot;
                    parts.push(`${Utils.formatGold(loot)}g carried off to you`);
                }
                const slain = Math.min(_num(rival.guard), _num(T.guardsKilled, 1));
                if (slain > 0) { rival.guard -= slain; parts.push(`${slain} of their guards cut down`); }
                RivalHouses._note(rival, world, `${plot.place.estateName || 'An estate'} raided by armed men.`, 'loss');
            } else {
                RivalHouses._note(rival, world, `Fire in the barns of ${plot.place.estateName || 'an estate'}.`, 'loss');
            }
            return `${plot.type === 'raid' ? 'Armed men fall on' : 'Fire takes the barns of'} ${plot.place.estateName || 'their estate'} near ${plot.place.name}: ${parts.join(', ')}.`;
        }
        if (plot.type === 'incite') {
            const s = rival.seat ? PlayerSchemes._settlement(world, rival.seat.q, rival.seat.r) : null;
            if (!s) return null;
            s.happiness = _clamp(_num(s.happiness, 50) - _num(T.happiness, 12), 0, 100);
            const own = rival.kingdomId;
            if (rival.standing && rival.standing[own] != null) rival.standing[own] = Math.max(0, _num(rival.standing[own]) - _num(T.standing, 6));
            const calm = Math.min(Math.max(0, _num(rival.gold)), Math.round(_between(T.calm, roll('calm'), [60, 150])));
            rival.gold = _r2(_num(rival.gold) - calm);
            PlayerSchemes._spendIn(world, rival.seat.q, rival.seat.r, calm, 'rivalHouses');
            RivalHouses._note(rival, world, `${s.name} turned against the House; ${Utils.formatGold(calm)}g spent calming it.`, 'loss');
            return `${s.name} turns on ${rival.name}: its people sour (happiness ${Math.round(s.happiness)}), their own court cools, and ${Utils.formatGold(calm)}g goes to calming it.`;
        }
        if (plot.type === 'assassin') {
            const t = PlayerSchemes._assassinTarget(rival, plot.target && plot.target.who);
            if (!t) return null;
            const name = t.who === 'head' ? RivalHouses.headName(rival) : `${t.person.firstName} ${RivalHouses.surname(rival)}`;
            if (roll('kill') >= _num(T.kill, 0.55)) {
                const hired = RivalHouses._hireGuards(world, rival);
                RivalHouses._note(rival, world, `${name} survives a knife in the dark${hired ? `; ${hired} guards hired` : ''}.`, 'attacked');
                return `The blade finds ${name}, who lives, badly hurt. ${rival.name} hires guards${hired ? ` (${hired})` : ''}.`;
            }
            plot._killed = { who: t.who, name };
            if (t.who === 'head') {
                RivalHouses._succeed(world, rival, out, player);
                return `${name} is dead by an assassin's hand. ${RivalHouses.headName(rival)} heads ${rival.name} now.`;
            }
            const kids = rival.head.children || [];
            const i = kids.indexOf(t.person);
            if (i >= 0) kids.splice(i, 1);
            RivalHouses._note(rival, world, `${t.person.firstName}, the heir, murdered.`, 'bereaved');
            return `${name}, heir of ${rival.name}, is dead by an assassin's hand.`;
        }
        return null;
    },

    /**
     * The agent is caught: driven out of town; the feud flares (its allies' too:
     * House.accrueRivalFeud), the head remembers it, the realm's court thinks
     * less of you and its law charges you. → text
     */
    _caught(player, world, rival, rec, found, T, plot = null) {
        const st = PlayerSchemes.state(player);
        const C = PlayerSchemes.config().caught;
        const day = _day(world);
        const key = RivalHouses.keyOf(rival);
        const feud = _num(T.caughtFeud, 10);
        House.accrueRivalFeud(player, world, key, feud, 'your agent caught');
        RivalHouses.remember(rival, world, 'plotUnmasked', T.name ? T.name.toLowerCase() : null);
        const m = rival.memory && rival.memory[rival.memory.length - 1];
        if (m && m.kind === 'plotUnmasked' && !m.w) m.w = -feud * _num(C.memory, 1.5);
        RivalHouses._note(rival, world, `Caught ${rec.name} of ${rec.town} working for ${player.house.name}.`, 'shamed');
        const s = found && found.settlement;
        const kid = s && s.kingdom != null ? s.kingdom : rival.kingdomId;
        if (!player.reputation) player.reputation = {};
        if (kid != null) player.reputation[kid] = _num(player.reputation[kid]) - _num(T.caughtRep, 3);
        player.renown = Math.max(0, _num(player.renown) - _num(C.renown, 2));
        if (T.crime && kid != null) Wanted.charge(player, world, { kingdomId: kid, label: T.crime, gold: _num(T.bounty), grave: !!T.grave });
        // A known murderer: their blood is owed (systems/bloodFeuds.js)
        if (plot && plot._killed) {
            try { BloodFeuds.onHouseBlood(world, player, rival, plot._killed.name, 'assassinated', plot._killed.who === 'head'); } catch (e) { /* no feud */ }
        }
        if (found) {
            const { folk, person } = found;
            if (!person.mem) person.mem = { timesSpoken: 0, disposition: 50 };
            Townsfolk.exile(folk, person, day, `exile, for serving ${player.house.name} against ${rival.name}`, world);
            Townsfolk.record(folk, world, day, { k: 'exiled', a: person.id, x: `for serving ${player.house.name} against ${rival.name}` });
        }
        st.stats.caught++;
        House._chronicle(player.house, world, `${rec.name} of ${rec.town} is caught working for ${player.house.name} against ${rival.name}.`, ['rival', 'scheme', 'caught']);
        return `${rec.name} was caught and named you: driven out of ${rec.town}; ${rival.name}'s feud with you flares${T.crime ? `, and ${T.crime} is on your sheet in ${(Estates.kingdom(world, kid) || {}).name || 'their realm'}` : ''}.`;
    },

    /** The week of the planted agents: paid, reporting, perhaps found out. */
    _agentsWeek(player, world, out) {
        const st = PlayerSchemes.state(player);
        const A = PlayerSchemes.config().agents;
        const day = _day(world);
        for (const a of st.agents.slice()) {
            const K = PlayerSchemes.agentKind(a.kind);
            const rival = PlayerSchemes._rival(player, a.rivalKey);
            const found = PlayerSchemes._person(world, a);
            if (!K || !rival || !found) {
                st.agents = st.agents.filter(x => x !== a);
                PlayerSchemes._log(st, day, `${a.name} of ${a.town} is lost to you${!rival ? `: ${a.rivalName} is no longer your rival` : ''}.`);
                continue;
            }
            // Their week's pay, into their own purse
            const wage = _num(K.weekly);
            if (_num(player.gold) < wage) {
                st.agents = st.agents.filter(x => x !== a);
                PlayerSchemes._log(st, day, `${a.name} of ${a.town}, unpaid, stops working for you.`);
                out.notices.push({ icon: K.icon, title: 'An Agent Unpaid', text: `You could not pay ${a.name} in ${rival.name}'s household, and they stop working for you.`, type: 'warning' });
                continue;
            }
            if (wage > 0) {
                player.gold = _num(player.gold) - wage;
                Ledger.record(player, 'rivalAgents', -wage);
                PlayerSchemes._payPerson(world, found, wage);
                a.paidDay = day;
            }
            // Found out?
            const c = _clamp(_num(K.found) + _num(rival.head && rival.head.intrigue, 5) * _num(K.perIntrigue) - _num(a.skill, 5) * _num(K.perSkill, 0.003), 0.005, _num(A.foundMax, 0.5));
            if (_roll(`ps-agent:${_seed(world)}:${a.id}:${day}`) < c) {
                st.agents = st.agents.filter(x => x !== a);
                st.stats.agentsCaught++;
                const text = PlayerSchemes._caught(player, world, rival, a, found, { name: K.label, caughtFeud: K.caughtFeud, caughtRep: K.caughtRep, crime: null });
                out.notices.push({ icon: K.icon, title: 'Your Agent Found Out', text: `${rival.name} has found your ${K.label.toLowerCase()} out. ${text}`, type: 'warning' });
                continue;
            }
            if (a.kind === 'informant') PlayerSchemes._inform(player, world, a, out);
        }
    },

    // ──────────── THE VIEW ────────────

    /** What the rival panel shows of your schemes and agents against one House. */
    view(player, world, rival) {
        if (!player || !rival) return null;
        const key = RivalHouses.keyOf(rival);
        const day = _day(world);
        const plots = PlayerSchemes.plots(player, key).map(p => {
            const T = PlayerSchemes.type(p.type) || {};
            return { id: p.id, type: p.type, name: T.name, icon: T.icon, agent: p.agent, days: Math.max(0, _num(p.dueDay) - day), where: p.place.estateName || p.place.name, target: p.target, chance: Math.round(PlayerSchemes.chance(player, rival, p.type, p.agent.skill) * 100) };
        });
        const agents = PlayerSchemes.agents(player, key).map(a => ({ ...a, label: (PlayerSchemes.agentKind(a.kind) || {}).label, icon: (PlayerSchemes.agentKind(a.kind) || {}).icon, weekly: _num((PlayerSchemes.agentKind(a.kind) || {}).weekly) }));
        const informant = agents.find(a => a.kind === 'informant');
        const options = PLOT_ORDER.map(type => {
            const T = PlayerSchemes.type(type);
            if (!T) return null;
            const estates = T.where === 'estate' ? PlayerSchemes.estatesOf(world, rival) : null;
            const targets = type === 'assassin' ? ['head', 'heir'].map(w => PlayerSchemes._assassinTarget(rival, w)).filter(Boolean) : null;
            return {
                type, name: T.name, icon: T.icon, desc: T.desc, cost: _num(T.cost) + _num(T.fee), chance: Math.round(PlayerSchemes.chance(player, rival, type, 5) * 100),
                why: PlayerSchemes.blocked(player, world, key, type), estates: estates ? estates.slice(0, 3) : null,
                targets: targets ? targets.map(t => ({ who: t.who, name: t.who === 'head' ? RivalHouses.headName(rival) : `${t.person.firstName}, the heir` })) : null,
            };
        }).filter(Boolean);
        const plant = Object.keys(PlayerSchemes.config().agents.kinds).map(kind => {
            const K = PlayerSchemes.agentKind(kind);
            return { kind, label: K.label, icon: K.icon, desc: K.desc, cost: _num(K.cost), weekly: _num(K.weekly), why: PlayerSchemes.plantBlocked(player, world, key, kind) };
        });
        return { key, plots, agents, intel: informant ? informant.intel : null, options, plant };
    },
};
