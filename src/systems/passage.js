// ============================================
// PASSAGE — a seat on a barge down the river, a berth on a merchant ship
// ============================================
// Travel as a passenger on someone else's boat. Nothing here is a ferry
// teleport: the boats are the river towns' and the ports' own, their masters
// and hands are the towns' real people, and the days pass one by one.
//
//   River   In a river town (systems/riverBoats.js canBuyAt) the boats going
//           up and down river to the other river towns on navigable water: a
//           market barge leaving today (systems/barges.js: the river trade on
//           the water), else the town's own boats on a schedule hashed by the
//           two towns and the day (a city's every day, a village's every few).
//           The days are a laden barge's: quick with the current, slow
//           against it, quicker and harder in a flood (RiverBoats.legFactorFor),
//           none while the river is frozen (world/climate.js icebound).
//           Outlaws in a lair by the river (systems/outlawLairs.js) may fall
//           on the barge: the bargemen and your men fight them; beaten, they
//           take a share of your purse into the lair's hoard.
//   Sea     In a sea port (systems/ports.js) the merchant ships sailing to
//           other ports: a trading ship of systems/merchantCaravans.js
//           putting out from here (its own merchant is the shipmaster), else
//           the port's merchantmen on a schedule. The days are the sea
//           route's (systems/seaPassage.js: wind, current, the coast) at a
//           merchant hull's speed, a storm taking off a day's way
//           (Ships._stormAtSea); a sea-rover band near the lane
//           (systems/roverBands.js nearSea) may fall on her: the ship's
//           guards against the band, and beaten, the rovers take a share of
//           your purse into their takings. Deck or cabin; food aboard in the
//           fare (a ration a day, bought out of the port market's own stock)
//           or your own.
//
// Every fare goes into the purse of the town the boat sails from (its
// boatman's or shipmaster's town: Economy.payTown). Your packs ride free up to
// an allowance by weight (core/inventory.js getLoad); over it you pay freight.
// Your soldiers and companions pay a share of a fare each, a horse its stall.
//
// You stay on the quay's hex till you land (the map shows you where you
// boarded; Passage.view gives the boat's place for the panel); the move to a
// new hex while aboard is refused (player/core/movement.js moveTo). The day's
// end (ui/game/endDay.js, after the harbours) runs processDay: a booked
// passage sails, a day of the way, the landing at the destination.
// Passage.suggest plans across water for a target the roads can't reach.
//
// State on the player (saved: SaveLoad EXTRA_PLAYER_FIELDS 'passage',
// 'passageLast'). A death aboard ends the passage (onSuccession). Randomness:
// a hash for the schedules and names; the day's dangers from their own
// seeded stream (world seed + day), never the main one.
// Settings: data/passage.json.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';
import { PlayerInventory } from '../core/inventory.js';
import { Economy } from '../world/economy.js';
import { Climate } from '../world/climate.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { SeaWinds } from '../world/seaWinds.js';
import { RiverBoats } from './riverBoats.js';
import { Barges } from './barges.js';
import { Ships } from './ships.js';
import { SeaPassage } from './seaPassage.js';
import { Ports } from './ports.js';
import { Townsfolk } from './townsfolk.js';
import { Ledger } from './ledger.js';
import { OutlawLairs } from './outlawLairs.js';
import { RoverBands } from './roverBands.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const _arr = (v) => (Array.isArray(v) ? v : []);
const _day = (world) => (world && Number.isFinite(world.day) ? world.day : 0);
const _key = (q, r) => `${q},${r}`;
const _r2 = (v) => Math.round(v * 100) / 100;
const _pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function _hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
}

const _seed = (world) => _num(world && world.generationParams && world.generationParams.seed, _num(world && world.seed, 0));

const DEFAULTS = {
    enabled: true,
    river: {
        hexDays: 0.35, down: 0.5, up: 2.4, maxHexes: 70, maxStops: 8, maxSearch: 2500,
        everyDays: { hamlet: 5, village: 4, town: 2, city: 1, capital: 1 }, lookAhead: 3, hours: [6],
        fare: { base: 2, perDay: 3 }, sizeMult: {}, allowance: 60, freight: 0.3, horse: 1, soldier: 0.6,
        seats: 12, crew: 2, crewJobs: ['fisher', 'carter', 'labourer', 'merchant'],
        vessels: ['the {town} barge'],
        lairs: { radius: 2, chance: 0.02, maxChance: 0.12, guards: 3, share: 0.4 },
    },
    sea: {
        hull: 'cog', maxDistance: 90, maxStops: 8,
        everyDays: { hamlet: 9, village: 6, town: 4, city: 2, capital: 1 }, lookAhead: 4, hours: [6],
        fare: { deck: { base: 5, perDay: 5 }, cabin: { base: 15, perDay: 14 } }, sizeMult: {},
        cabins: 3, allowance: { deck: 60, cabin: 160 }, freight: 0.4, horse: 3, soldier: 0.7,
        seats: 30, crew: 4, crewJobs: ['merchant', 'fisher', 'labourer', 'carter'],
        vessels: ['the {town} cog'],
        board: { foods: ['bread', 'fish', 'grain', 'cheese', 'meat'], minPrice: 2 },
        stormSlow: 0.6,
        pirates: { radius: 30, near: 10, chance: 0.006, nearMult: 3, guards: 10, share: 0.35 },
    },
    plan: { walkDaysPerHex: 0.5, searchRadius: 10, ratio: 0.7, maxPorts: 3 },
};

const SIZES = ['hamlet', 'village', 'town', 'city', 'capital'];

let _cfgSrc;
let _cfg = null;
/** world → Map of sea routes "from>to" → [{q, r}] | null (the planner's work, kept for the day) */
const _seaCache = new WeakMap();

export const Passage = {
    config() {
        const g = DataLoader._gamedata;
        const d = g && g.passage;
        if (_cfg && _cfgSrc === d) return _cfg;
        const o = _obj(d);
        const R = _obj(o.river), S = _obj(o.sea);
        _cfgSrc = d;
        _cfg = {
            enabled: o.enabled !== false,
            river: {
                ...DEFAULTS.river, ...R,
                everyDays: { ...DEFAULTS.river.everyDays, ..._obj(R.everyDays) },
                fare: { ...DEFAULTS.river.fare, ..._obj(R.fare) },
                sizeMult: { ..._obj(R.sizeMult) },
                lairs: { ...DEFAULTS.river.lairs, ..._obj(R.lairs) },
            },
            sea: {
                ...DEFAULTS.sea, ...S,
                everyDays: { ...DEFAULTS.sea.everyDays, ..._obj(S.everyDays) },
                fare: { deck: { ...DEFAULTS.sea.fare.deck, ..._obj(_obj(S.fare).deck) }, cabin: { ...DEFAULTS.sea.fare.cabin, ..._obj(_obj(S.fare).cabin) } },
                sizeMult: { ..._obj(S.sizeMult) },
                allowance: { ...DEFAULTS.sea.allowance, ..._obj(S.allowance) },
                board: { ...DEFAULTS.sea.board, ..._obj(S.board) },
                pirates: { ...DEFAULTS.sea.pirates, ..._obj(S.pirates) },
            },
            plan: { ...DEFAULTS.plan, ..._obj(o.plan) },
        };
        return _cfg;
    },

    _tile(world, q, r) {
        return world && typeof world.getTile === 'function' ? world.getTile(q, r) || null : null;
    },

    _size(s) {
        const t = s && s.type;
        return SIZES.includes(t) ? t : 'village';
    },

    _bigger(a, b) {
        return SIZES.indexOf(this._size(a)) >= SIZES.indexOf(this._size(b)) ? this._size(a) : this._size(b);
    },

    _dist(world, a, b) {
        const W = world && world.width > 0 ? world.width : 0;
        return W ? Hex.wrappingOffsetDistance(a.q, a.r, b.q, b.r, W) : Hex.offsetDistance(a.q, a.r, b.q, b.r);
    },

    /** The passage booked or under way, or null. */
    current(player) {
        const P = player && player.passage;
        return P && typeof P === 'object' && P.to ? P : null;
    },

    /** Aboard as a passenger now (the boat under way)? */
    aboard(player) {
        const P = this.current(player);
        return !!(P && P.status === 'aboard');
    },

    // ── The river ─────────────────────────────────────────

    /** The river town at (q, r) (one on navigable water, or a lake landing), or null. */
    riverTown(world, q, r) {
        const t = this._tile(world, q, r);
        if (!t || !t.settlement) return null;
        return RiverBoats.canBuyAt(world, q, r) ? t.settlement : null;
    },

    /**
     * The river towns a boat can reach from (q, r) along navigable water
     * (RiverBoats.link joins each hex to the next): [{ q, r, name, settlement,
     * path: [{q, r}] from here to there, hexes }], nearest first.
     */
    riverStops(world, q, r) {
        if (!world || !this.riverTown(world, q, r)) return [];
        const C = this.config().river;
        const W = world.width > 0 ? world.width : 0;
        const wrap = (x) => (W ? Hex.wrapQ(x, W) : x);
        const start = _key(wrap(q), r);
        const prev = new Map([[start, null]]);
        const depth = new Map([[start, 0]]);
        const queue = [[wrap(q), r]];
        const stops = [];
        const cap = Math.max(100, _num(C.maxSearch, 2500));
        const maxH = Math.max(2, _num(C.maxHexes, 70));
        for (let h = 0; h < queue.length && h < cap; h++) {
            const [cq, cr] = queue[h];
            const ck = _key(cq, cr);
            const d = depth.get(ck);
            if (d >= maxH) continue;
            for (const n of Hex.neighbors(cq, cr)) {
                const nq = wrap(n.q), nr = n.r;
                if (Number.isFinite(world.height) && world.height > 0 && (nr < 0 || nr >= world.height)) continue;
                const nk = _key(nq, nr);
                if (prev.has(nk)) continue;
                if (!RiverBoats.link(world, cq, cr, nq, nr)) continue;
                prev.set(nk, ck);
                depth.set(nk, d + 1);
                const t = this._tile(world, nq, nr);
                if (t && t.settlement && this.riverTown(world, nq, nr)) stops.push({ q: nq, r: nr, settlement: t.settlement });
                queue.push([nq, nr]);
            }
        }
        const out = [];
        for (const s of stops) {
            const path = [];
            for (let at = _key(s.q, s.r); at; at = prev.get(at)) {
                const [pq, pr] = at.split(',').map(Number);
                path.push({ q: pq, r: pr });
            }
            path.reverse();
            if (path.length < 2) continue;
            out.push({ q: s.q, r: s.r, name: s.settlement.name || 'a river town', settlement: s.settlement, path, hexes: path.length - 1 });
        }
        out.sort((a, b) => a.hexes - b.hexes || (a.name < b.name ? -1 : 1));
        return out.slice(0, Math.max(1, _num(C.maxStops, 8)));
    },

    /** Days a passenger barge takes over one leg (the flood as it is today). */
    _riverLeg(world, fq, fr, tq, tr) {
        const C = this.config().river;
        const f = RiverBoats.legFactorFor(world, { down: C.down, up: C.up }, fq, fr, tq, tr);
        return Math.max(0.02, _num(C.hexDays, 0.35)) * (Number.isFinite(f) ? f : 1.5);
    },

    /** The days down (or up) a river path from step `from` (the hex before it is path[from - 1]). → { days, raw, down, up } */
    riverDays(world, path, from = 1) {
        let raw = 0, down = 0, up = 0;
        for (let i = Math.max(1, from); i < path.length; i++) {
            const a = path[i - 1], b = path[i];
            const how = RiverBoats.link(world, a.q, a.r, b.q, b.r);
            if (how === 'down') down++;
            else if (how === 'up') up++;
            raw += this._riverLeg(world, a.q, a.r, b.q, b.r);
        }
        return { days: Math.max(1, Math.ceil(raw - 1e-9)), raw, down, up };
    },

    _riverFrozen(world, q, r, day) {
        try { return !!Climate.icebound(world, q, r, day); } catch (e) { return false; }
    },

    // ── The sea ───────────────────────────────────────────

    /** The sea port at (q, r) (a town on the sea, not a lake), or null. */
    seaPort(world, q, r) {
        const s = Ports.portAt(world, q, r);
        return s && Ports.waterBeside(world, q, r) === 'sea' ? s : null;
    },

    /** The merchant hull passengers sail in: { id, name, speed, rig } */
    hull() {
        const id = this.config().sea.hull;
        const t = Ships.getShipType(id) || {};
        return { id, name: t.name || 'merchantman', speed: Math.max(1, _num(t.speed, 3)), rig: SeaWinds.rigOf({ typeId: id }) };
    },

    /** Sea ports reachable from (q, r): [{ q, r, name, settlement, distance }], nearest first. */
    seaStops(world, q, r) {
        if (!world || !this.seaPort(world, q, r)) return [];
        const C = this.config().sea;
        const out = [];
        for (const p of Ships.seaRoutes(world, q, r)) {
            if (p.distance > _num(C.maxDistance, 90)) continue;
            const s = this.seaPort(world, p.q, p.r);
            if (!s) continue;
            out.push({ q: p.q, r: p.r, name: p.name || s.name || 'a port', settlement: s, distance: p.distance });
        }
        return out;
    },

    /** The sea route from a to b (excluding a): [{q, r}] or null — planned for the merchant hull (one plan from a port serves the day). */
    seaRoute(world, a, b) {
        let m = _seaCache.get(world);
        if (!m || m.day !== _day(world)) { m = new Map(); m.day = _day(world); _seaCache.set(world, m); }
        const k = _key(a.q, a.r);
        let plan = m.get(k);
        if (!plan) {
            try {
                plan = SeaPassage.planFrom(Ships, world, { q: a.q, r: a.r }, { ship: { typeId: this.hull().id }, maxNodes: Ships._getVoyageSettings().maxRouteNodes });
            } catch (e) { plan = { routeTo: () => null }; }
            m.set(k, plan);
        }
        const route = plan.routeTo(b.q, b.r);
        return Array.isArray(route) && route.length ? route.map(h => ({ q: h.q, r: h.r })) : null;
    },

    _seaCtx(world) {
        return { rig: this.hull().rig, day: _day(world) };
    },

    /** Days at sea along `route` from step `from` (the wind and the current as today). */
    seaDays(world, start, route, from = 0) {
        if (!route || !route.length) return 0;
        return SeaPassage.routeDays(world, this._seaCtx(world), start, route.map(h => [h.q, h.r]), from, this.hull().speed);
    },

    // ── The boat's people ─────────────────────────────────

    /**
     * The master and hands of a town's boat: its own grown townsfolk of the
     * crew jobs, picked by a hash of the boat (salt) — else names for the place.
     * → { master: { name, pid }, hands: [names] }
     */
    _crew(world, settlement, salt, jobs, hands) {
        const day = _day(world);
        const folk = settlement && settlement.folk;
        const pool = [];
        if (folk && Array.isArray(folk.people)) {
            for (const p of folk.people) {
                if (!Townsfolk.isHere(p)) continue;
                const age = Townsfolk.age(p, day);
                if (age < 16 || age > 66) continue;
                if (!jobs.includes(p.job && p.job.id)) continue;
                pool.push(p);
            }
        }
        const h = _hash(`${_seed(world)}:crew:${salt}`);
        if (pool.length) {
            const pick = [];
            const n = Math.min(pool.length, 1 + Math.max(0, hands));
            for (let i = 0; i < n; i++) pick.push(pool[(h + i * 7919) % pool.length]);
            const uniq = [...new Set(pick)];
            const m = uniq[0];
            return { master: { name: Townsfolk.name(m), pid: m.id }, hands: uniq.slice(1).map(p => Townsfolk.name(p)) };
        }
        const names = Ports.config().masters || ['Old Tom'];
        return { master: { name: names[h % names.length], pid: null }, hands: [] };
    },

    _vessel(settlement, list, salt) {
        const L = _arr(list).length ? list : ['the {town} boat'];
        return String(L[_hash(`vessel:${salt}`) % L.length]).replace('{town}', (settlement && settlement.name) || 'town');
    },

    /** The next day on or after `today` a town's boat goes from a to b (by the schedule), or null past lookAhead. */
    _nextScheduled(kind, a, b, today) {
        const C = this.config()[kind];
        const every = Math.max(1, Math.round(_num(C.everyDays[this._bigger(a, b)], 3)));
        const off = _hash(`${kind}:${_key(a.q, a.r)}>${_key(b.q, b.r)}`) % every;
        const d = today + (((off - (today % every)) % every) + every) % every;
        return d - today <= Math.max(0, _num(C.lookAhead, 3)) ? d : null;
    },

    _hour(kind, salt) {
        const H = _arr(this.config()[kind].hours);
        return H.length ? H[_hash(`hour:${salt}`) % H.length] : 6;
    },

    _fareBase(kind, from, cls, days) {
        const C = this.config()[kind];
        const F = kind === 'sea' ? C.fare[cls === 'cabin' ? 'cabin' : 'deck'] : C.fare;
        const mult = _num(C.sizeMult[this._size(from)], 1);
        return Math.max(1, Math.round((_num(F.base) + _num(F.perDay) * days) * mult));
    },

    // ── Departures ────────────────────────────────────────

    /**
     * The boats and ships leaving from where the player stands.
     * → { river: { list, reason }, sea: { list, reason } } — list of departures
     * { id, kind, from, to, days, hexes, departDay, hour, vessel, master, hands,
     *   source ('barge' | 'trader' | 'schedule'), good, fare: { deck, cabin? } }.
     */
    departures(world, player, q = player && player.q, r = player && player.r) {
        const out = { river: { list: [], reason: null }, sea: { list: [], reason: null } };
        if (!world || !this.config().enabled) return out;
        const t = this._tile(world, q, r);
        const s = t && t.settlement;
        if (!s) return out;
        if (this.riverTown(world, q, r)) out.river = this._riverDepartures(world, s, q, r);
        if (this.seaPort(world, q, r)) out.sea = this._seaDepartures(world, s, q, r);
        return out;
    },

    _riverDepartures(world, s, q, r) {
        const today = _day(world);
        if (this._riverFrozen(world, q, r, today)) return { list: [], reason: 'The river is frozen: no boat goes till the thaw.' };
        const C = this.config().river;
        const barges = Barges.list(world).filter(b => b && b.from && b.from.q === q && b.from.r === r && b.start === today);
        const list = [];
        for (const stop of this.riverStops(world, q, r)) {
            const barge = barges.find(b => b.to.q === stop.q && b.to.r === stop.r);
            const departDay = barge ? today : this._nextScheduled('river', s, stop.settlement, today);
            if (departDay == null) continue;
            const salt = `${_key(q, r)}>${_key(stop.q, stop.r)}:${departDay}`;
            const legs = this.riverDays(world, stop.path);
            const days = legs.days;
            const crew = this._crew(world, s, salt, C.crewJobs, C.crew);
            list.push({
                id: `river:${salt}`, kind: 'river',
                from: { q, r, name: s.name || 'the town' }, to: { q: stop.q, r: stop.r, name: stop.name },
                hexes: stop.hexes, days, way: legs.down >= legs.up ? 'down' : 'up',
                departDay, hour: this._hour('river', salt),
                vessel: barge ? `the ${String(barge.good || 'trading').replace(/_/g, ' ')} barge` : this._vessel(s, C.vessels, salt),
                master: crew.master, hands: crew.hands,
                source: barge ? 'barge' : 'schedule', good: barge ? barge.good : null,
                fare: { deck: this._fareBase('river', s, 'deck', days) },
                route: stop.path.slice(1).map(h => [h.q, h.r]),
            });
        }
        list.sort((a, b) => a.departDay - b.departDay || a.days - b.days);
        return { list, reason: list.length ? null : 'No boat goes from here in the next few days.' };
    },

    _seaDepartures(world, s, q, r) {
        const today = _day(world);
        if (this._riverFrozen(world, q, r, today)) return { list: [], reason: 'The harbour is frozen in: no ship sails till the thaw.' };
        const C = this.config().sea;
        const stops = this.seaStops(world, q, r);
        // (the trading ships putting out from here today: systems/merchantCaravans.js)
        const traders = _arr(world.units).filter(u => u && !u.destroyed && u.type === 'trade_ship'
            && u.sourceQ === q && u.sourceR === r && (u.departed === today || (u.q === q && u.r === r)));
        const want = new Map();
        for (const u of traders) {
            const tk = _key(u.targetQ, u.targetR);
            if (want.has(tk)) continue;
            const ts = this.seaPort(world, u.targetQ, u.targetR);
            if (ts) want.set(tk, { stop: { q: u.targetQ, r: u.targetR, name: u.toName || ts.name, settlement: ts }, unit: u });
        }
        for (const st of stops) {
            const k = _key(st.q, st.r);
            if (want.has(k) || want.size >= Math.max(1, _num(C.maxStops, 8)) + traders.length) continue;
            want.set(k, { stop: st, unit: null });
        }
        const list = [];
        for (const { stop, unit } of want.values()) {
            const departDay = unit ? today : this._nextScheduled('sea', s, stop.settlement, today);
            if (departDay == null) continue;
            const route = this.seaRoute(world, { q, r }, stop);
            if (!route) continue;
            const salt = `${_key(q, r)}>${_key(stop.q, stop.r)}:${departDay}`;
            const days = this.seaDays(world, { q, r }, route);
            const crew = unit && unit.merchant && unit.merchant.name
                ? { master: { name: unit.merchant.name, pid: unit.merchant.pid != null ? unit.merchant.pid : null }, hands: [] }
                : this._crew(world, s, salt, C.crewJobs, C.crew);
            if (unit && !crew.hands.length) crew.hands = this._crew(world, s, salt, C.crewJobs, C.crew).hands;
            list.push({
                id: `sea:${salt}`, kind: 'sea',
                from: { q, r, name: s.name || 'the port' }, to: { q: stop.q, r: stop.r, name: stop.name },
                hexes: route.length, days, departDay, hour: this._hour('sea', salt),
                vessel: unit ? unit.name : this._vessel(s, C.vessels, salt),
                master: crew.master, hands: crew.hands,
                source: unit ? 'trader' : 'schedule', good: unit ? unit.mainGood || null : null, unitId: unit ? unit.id : null,
                fare: { deck: this._fareBase('sea', s, 'deck', days), cabin: this._fareBase('sea', s, 'cabin', days) },
                route: route.map(h => [h.q, h.r]),
            });
        }
        list.sort((a, b) => a.departDay - b.departDay || a.days - b.days);
        return { list, reason: list.length ? null : 'No ship sails from here in the next few days.' };
    },

    /** A departure by id from where the player stands, or null. */
    find(world, player, id) {
        const kind = String(id || '').split(':')[0];
        const d = this.departures(world, player);
        return ((d[kind] && d[kind].list) || []).find(x => x.id === id) || null;
    },

    // ── The fare ──────────────────────────────────────────

    /** The ration the port's market can sell for the voyage: { good, price } (the chandler's price) or null (its stores bare). */
    _boardFood(world, s, q, r, days) {
        const C = this.config().sea.board;
        const price = Math.max(_num(C.minPrice, 2), _num(Ships.provisionPrice(world, q, r), 2));
        for (const g of _arr(C.foods)) {
            if (!SettlementMarket.tracks(g)) continue;
            if (SettlementMarket.stock(s, g) < days) continue;
            return { good: g, price };
        }
        return null;
    },

    _company(player) {
        return _arr(player && player.army).length + _arr(player && player.travelParty).length;
    },

    /**
     * What the passage costs the player: { fare, men, horse, freight, board,
     * total, load, allowance, excess, passengers, food, ok, reason }.
     * opts: { cls: 'deck' | 'cabin', board: true (food aboard in the fare) }
     */
    quote(world, player, dep, opts = {}) {
        const C = this.config()[dep.kind];
        const cls = dep.kind === 'sea' && opts.cls === 'cabin' ? 'cabin' : 'deck';
        const t = this._tile(world, dep.from.q, dep.from.r);
        const s = t && t.settlement;
        const fare = _num(dep.fare[cls], dep.fare.deck);
        const company = this._company(player);
        const men = Math.round(company * fare * _num(C.soldier, 0.6));
        const horse = player && player.mount ? Math.round(_num(C.horse) * dep.days) : 0;
        const load = PlayerInventory.getLoad(player);
        const allowance = dep.kind === 'sea' ? _num(C.allowance[cls], 60) : _num(C.allowance, 60);
        const excess = Math.max(0, load - allowance);
        const freight = excess > 0 ? Math.ceil(Math.ceil(excess / 10) * _num(C.freight, 0.3) * Math.max(1, dep.days)) : 0;
        let board = 0, food = null;
        if (opts.board && dep.kind === 'sea') {
            food = s ? this._boardFood(world, s, dep.from.q, dep.from.r, dep.days) : null;
            if (food) board = food.price * dep.days;
        }
        const total = fare + men + horse + freight + board;
        let reason = null;
        if (player && player.boardedShip) reason = 'You are aboard your own ship.';
        else if (RiverBoats.aboard(player)) reason = 'You are aboard your own boat: go ashore first.';
        else if (this.current(player)) reason = 'You have a passage booked already.';
        else if (player && (player.jailState || player.indenturedServitude)) reason = 'You are not free to go.';
        else if (1 + company > _num(C.seats, 12)) reason = `The ${dep.kind === 'sea' ? 'ship berths' : 'boat seats'} ${C.seats}: your company is too many.`;
        else if (opts.board && dep.kind === 'sea' && !food) reason = 'The port market has no food to victual you: bring your own.';
        else if (s && s.inKind) reason = 'The boatmen here deal in goods, not coin.';
        else if (_num(player && player.gold) < total) reason = `You need ${total}g.`;
        return { cls, fare, men, horse, freight, board, food, total, load: Math.round(load), allowance, excess: Math.round(excess), passengers: 1 + company, ok: !reason, reason };
    },

    /**
     * Book a seat or berth. The whole fare is paid now, into the purse of the
     * town the boat sails from; the passage sails at the day's end of its
     * departure day. → { ok, reason?, passage?, quote? }
     */
    book(world, player, id, opts = {}) {
        if (!world || !player) return { ok: false, reason: 'Not possible.' };
        if (!this.config().enabled) return { ok: false, reason: 'No boats take passengers here.' };
        const dep = this.find(world, player, id);
        if (!dep) return { ok: false, reason: 'That boat is not leaving from here.' };
        const qt = this.quote(world, player, dep, opts);
        if (!qt.ok) return { ok: false, reason: qt.reason, quote: qt };
        const t = this._tile(world, dep.from.q, dep.from.r);
        const s = t.settlement;
        const paid = Economy.payTown(s, qt.total);
        if (!(paid > 0) && qt.total > 0) return { ok: false, reason: 'The boatman will not take your coin.' };
        player.gold = Utils.cents(_num(player.gold) - paid);
        Ledger.record(player, 'travel', -paid);
        // (the food aboard: the port market's own stock, bought with the fare)
        const stores = {};
        if (qt.food && qt.board > 0) {
            const got = SettlementMarket.take(s, qt.food.good, dep.days);
            if (got > 0) stores[qt.food.good] = Math.floor(got);
        }
        player.passage = {
            v: 1, id: dep.id, kind: dep.kind, status: 'booked', cls: qt.cls, board: qt.board > 0,
            from: { ...dep.from }, to: { ...dep.to }, route: dep.route.map(h => [h[0], h[1]]),
            step: 0, carry: 0, day: 0, estDays: dep.days, departDay: dep.departDay, hour: dep.hour, bookedDay: _day(world),
            vessel: dep.vessel, master: { ...dep.master }, hands: [...dep.hands], source: dep.source, good: dep.good, unitId: dep.unitId || null,
            paid, fare: qt.fare, freight: qt.freight, men: qt.passengers - 1, horse: !!(player && player.mount), stores,
            frozenDays: 0, log: [],
        };
        this._log(player.passage, world, dep.kind === 'sea' ? '🎫' : '🎟️',
            `Booked ${dep.kind === 'sea' ? `a ${qt.cls === 'cabin' ? 'cabin' : 'deck berth'}` : 'a seat'} on ${dep.vessel} (${dep.master.name}, master) from ${dep.from.name} to ${dep.to.name}: ${paid}g to ${dep.from.name}'s purse.`);
        // (the first ration in hand tonight: the rest a day at a time aboard)
        this._ration(player);
        return { ok: true, passage: player.passage, quote: qt };
    },

    /** Give up a booked passage before it sails: the boatman keeps the fare (the food goes back to the market). */
    cancel(world, player) {
        const P = this.current(player);
        if (!P) return { ok: false, reason: 'You have no passage booked.' };
        if (P.status === 'aboard') return { ok: false, reason: 'You are under way: you land where the boat lands.' };
        this._end(world, player, P, 'given up', `Gave up the passage on ${P.vessel}: the boatman keeps the fare.`, P.from);
        return { ok: true };
    },

    // ── The day ───────────────────────────────────────────

    _log(P, world, icon, text) {
        if (!Array.isArray(P.log)) P.log = [];
        P.log.push({ day: _day(world), icon, text });
        if (P.log.length > 30) P.log.splice(0, P.log.length - 30);
    },

    /** A ration from the stores into the packs (food aboard in the fare). */
    _ration(player) {
        const P = this.current(player);
        if (!P || !P.board) return null;
        const g = Object.keys(P.stores || {}).find(k => P.stores[k] > 0);
        if (!g) return null;
        const got = PlayerInventory.addItem(player, g, 1);
        if (!got || got.success === false) return null;
        P.stores[g]--;
        if (P.stores[g] <= 0) delete P.stores[g];
        return g;
    },

    /** Close the passage (landed, missed, given up, a death aboard): leftover stores to the market of `where`. */
    _end(world, player, P, how, text, where = null) {
        this._log(P, world, how === 'landed' ? '⚓' : '•', text);
        const at = where ? this._tile(world, where.q, where.r) : null;
        if (at && at.settlement) {
            for (const [g, n] of Object.entries(P.stores || {})) if (n > 0 && SettlementMarket.tracks(g)) SettlementMarket.add(at.settlement, g, n);
        }
        player.passageLast = { kind: P.kind, how, from: P.from.name, to: P.to.name, vessel: P.vessel, master: P.master && P.master.name, days: P.day, paid: P.paid, endDay: _day(world), log: P.log.slice(-12) };
        player.passage = null;
    },

    _dayRng(world) {
        return Utils.seededRandom((_hash(`${_seed(world)}:passage:${_day(world)}`) % 233279) + 1);
    },

    /**
     * The day's end (ui/game/endDay.js, after the harbours): a booked passage
     * sails (or is missed), a day of the way, the landing. → { notices, day }
     * — day: the report for the passage panel ({ kind, day, daysLeft, arrived,
     * notable, log, to, vessel }) or null with no passage under way.
     */
    processDay(world, player) {
        const out = { notices: [], day: null };
        this.restore(player);
        const P = this.current(player);
        if (!world || !P) return out;
        const today = _day(world);
        if (P.status === 'booked') {
            if (today <= _num(P.departDay)) return out;
            const here = player.q === P.from.q && player.r === P.from.r;
            if (!here || player.jailState || player.indenturedServitude) {
                const text = `${P.vessel} sailed from ${P.from.name} for ${P.to.name} without you. ${P.master.name} keeps the fare.`;
                this._end(world, player, P, 'missed', text, P.from);
                out.notices.push({ icon: '⛵', title: 'Passage Missed', text, type: 'warning' });
                return out;
            }
            P.status = 'aboard';
            P.startDay = today;
            const way = P.kind === 'sea' ? `sets sail` : `casts off`;
            this._log(P, world, P.kind === 'sea' ? '⛵' : '🛶', `${P.vessel} ${way} from ${P.from.name} for ${P.to.name}, about ${_pl(P.estDays, 'day')}${P.hands.length ? `; ${P.hands.join(', ')} crew her` : ''}.`);
            if (typeof player.cancelTravel === 'function') player.cancelTravel();
            player.path = null;
            player.queuedPath = null;
            player.isMoving = false;
        }
        // (moved off the quay some other way — the strait ferry, a teleport of the story)
        if (player.q !== P.from.q || player.r !== P.from.r) {
            this._end(world, player, P, 'left', `You left ${P.vessel} at ${P.from.name}.`, P.from);
            return out;
        }
        P.day = _num(P.day) + 1;
        const rep = { kind: P.kind, day: P.day, estDays: P.estDays, to: P.to.name, from: P.from.name, vessel: P.vessel, arrived: false, notable: false, log: [] };
        const mark = P.log.length;
        Utils.withRng(this._dayRng(world), () => {
            if (P.kind === 'sea') this._seaDay(world, player, P, rep);
            else this._riverDay(world, player, P, rep);
        });
        if (P.step >= P.route.length) {
            this._arrive(world, player, P, rep);
        } else {
            this._ration(player);
            rep.daysLeft = this.daysLeft(world, P);
        }
        rep.log = (rep.arrived ? (player.passageLast && player.passageLast.log) || [] : P.log).slice(rep.arrived ? -6 : mark);
        if (!rep.arrived && !rep.log.length) rep.log = [{ day: today, icon: P.kind === 'sea' ? '🌊' : '🛶', text: P.kind === 'sea' ? 'A day at sea.' : 'A day on the river.' }];
        out.day = rep;
        if (rep.notice) out.notices.push(rep.notice);
        return out;
    },

    /** Where the boat is: { q, r } — the last hex of the route made, or the quay. */
    position(P) {
        if (!P) return null;
        if (P.step > 0 && P.route[P.step - 1]) return { q: P.route[P.step - 1][0], r: P.route[P.step - 1][1] };
        return { q: P.from.q, r: P.from.r };
    },

    /** Days still to go (an estimate from where the boat is, the water as it is today). */
    daysLeft(world, P) {
        if (!P) return 0;
        const left = P.route.length - P.step;
        if (left <= 0) return 0;
        if (P.kind === 'sea') {
            const pos = this.position(P);
            return Math.max(1, SeaPassage.routeDays(world, this._seaCtx(world), pos, P.route, P.step, this.hull().speed));
        }
        const path = [this.position(P), ...P.route.slice(P.step).map(h => ({ q: h[0], r: h[1] }))];
        return this.riverDays(world, path).days;
    },

    _riverDay(world, player, P, rep) {
        const at = this.position(P);
        if (this._riverFrozen(world, at.q, at.r, _day(world))) {
            P.frozenDays = _num(P.frozenDays) + 1;
            this._log(P, world, '❄️', `The river is frozen: ${P.vessel} lies iced in.`);
            rep.notable = true;
            if (P.frozenDays >= 10) this._putAshore(world, player, P, rep, 'The ice holds: the master puts his passengers ashore at the nearest town.');
            return;
        }
        // A day's way: one day of the barge's hours over the legs, the flood as it is today
        let budget = 1 + _num(P.carry);
        while (P.step < P.route.length) {
            const a = this.position(P);
            const b = { q: P.route[P.step][0], r: P.route[P.step][1] };
            const cost = this._riverLeg(world, a.q, a.r, b.q, b.r);
            if (cost > budget) break;
            budget -= cost;
            P.step++;
            const t = this._tile(world, b.q, b.r);
            if (t && t.settlement && P.step < P.route.length) this._log(P, world, '🏘️', `Past ${t.settlement.name || 'a river town'}.`);
        }
        P.carry = P.step < P.route.length ? Math.min(1, budget) : 0;
        this._lairs(world, player, P, rep);
    },

    _seaDay(world, player, P, rep) {
        const C = this.config().sea;
        const at = this.position(P);
        const storm = Ships._stormAtSea({ status: 'at_sea', q: at.q, r: at.r }, world);
        let budget = this.hull().speed + _num(P.carry);
        if (storm && storm.danger > 0) {
            budget *= Math.max(0.1, 1 - _num(C.stormSlow, 0.6) * Math.min(1, storm.danger));
            this._log(P, world, '⛈️', `A ${storm.name || storm.type} — she reefs down and makes little way.`);
            rep.notable = true;
        }
        const ctx = { ...this._seaCtx(world), memo: new Map() };
        while (P.step < P.route.length) {
            const a = this.position(P);
            const b = { q: P.route[P.step][0], r: P.route[P.step][1] };
            const cost = SeaPassage.leg(world, ctx, a.q, a.r, b.q, b.r).cost;
            if (cost > budget) break;
            budget -= cost;
            P.step++;
        }
        P.carry = P.step < P.route.length ? Math.min(this.hull().speed, budget) : 0;
        this._rovers(world, player, P, rep);
    },

    /** Your men aboard who would fight: soldiers (by strength), else a head each. */
    _yourMen(player) {
        let n = 1;
        for (const u of _arr(player && player.army)) n += Math.max(0.5, Math.min(3, _num(u && u.strength, 1) / 5));
        return n;
    },

    _robbed(player, share, to) {
        const take = Math.floor(_num(player.gold) * Math.max(0, Math.min(1, share)));
        if (take > 0) {
            player.gold = Utils.cents(_num(player.gold) - take);
            Ledger.record(player, 'robbery', -take);
            to(take);
        }
        return take;
    },

    /** Outlaws of a lair by the river fall on the barge (systems/outlawLairs.js). */
    _lairs(world, player, P, rep) {
        const L = this.config().river.lairs;
        const at = this.position(P);
        let lair = null, best = Infinity;
        for (const l of OutlawLairs.active(player)) {
            if (!l || !Number.isFinite(l.q)) continue;
            const d = this._dist(world, at, l);
            if (d <= _num(L.radius, 2) && d < best) { best = d; lair = l; }
        }
        if (!lair) return;
        const men = OutlawLairs.garrison(lair);
        if (!(men > 0)) return;
        const p = Math.min(_num(L.maxChance, 0.12), _num(L.chance, 0.02) * men / 10);
        if (Utils.random() >= p) return;
        rep.notable = true;
        const guards = _num(L.guards, 3) + this._yourMen(player);
        const name = lair.name || 'the outlaws';
        if (Utils.random() < guards / (guards + men)) {
            this._log(P, world, '⚔️', `Outlaws of ${name} put out from the reeds for the barge; the bargemen and you beat them off with poles and steel.`);
            return;
        }
        const take = this._robbed(player, L.share, (n) => {
            if (!lair.hoard || typeof lair.hoard !== 'object') lair.hoard = { gold: 0, goods: {} };
            lair.hoard.gold = _r2(_num(lair.hoard.gold) + n);
        });
        const text = `Outlaws of ${name} board ${P.vessel} at a narrows${take > 0 ? ` and take ${take}g of your purse` : ', but find nothing of yours worth the taking'}.`;
        this._log(P, world, '🗡️', text);
        rep.notice = { icon: '🗡️', title: 'Robbed on the River', text, type: 'error' };
    },

    /** Sea rovers near the lane fall on the ship (systems/roverBands.js: the bands in player.seaRoving). */
    _rovers(world, player, P, rep) {
        const R = this.config().sea.pirates;
        const st = player && player.seaRoving;
        if (!st || typeof st !== 'object') return;
        const at = this.position(P);
        const near = RoverBands.nearSea(world, st, at.q, at.r, _num(R.radius, 30));
        if (!near) return;
        const str = RoverBands.strengthOf(st, near.band);
        if (!(str > 0)) return;
        let p = _num(R.chance, 0.006);
        const haven = near.band && near.band.havenId != null ? _arr(st.havens).find(h => h && h.id === near.band.havenId) : null;
        if (haven && this._dist(world, at, haven) <= _num(R.near, 10)) p *= _num(R.nearMult, 3);
        if (Utils.random() >= p) return;
        rep.notable = true;
        const who = near.cap ? `${near.cap.name}${near.cap.epithet ? ` ${near.cap.epithet}` : ''}` : 'sea rovers';
        const guards = _num(R.guards, 10) + this._yourMen(player);
        if (Utils.random() < guards / (guards + str)) {
            this._log(P, world, '🏴‍☠️', `A sail closes — ${who}. ${P.master.name} crowds on canvas and the guards man the rail: the rovers sheer off.`);
            return;
        }
        const take = this._robbed(player, R.share, (n) => { near.band.loot = _r2(_num(near.band.loot) + n); });
        const text = `${who} take ${P.vessel}: they strip the passengers${take > 0 ? ` (${take}g of your purse)` : ''} and let her sail on.`;
        this._log(P, world, '🏴‍☠️', text);
        rep.notice = { icon: '🏴‍☠️', title: 'Taken by Rovers', text, type: 'error' };
    },

    _setDown(player, q, r) {
        player.prevQ = player.q;
        player.prevR = player.r;
        player.q = q;
        player.r = r;
        player.path = null;
        player.queuedPath = null;
        player.isMoving = false;
        player.travelDestination = null;
        player.movementRemaining = 0;
    },

    _arrive(world, player, P, rep) {
        this._setDown(player, P.to.q, P.to.r);
        rep.arrived = true;
        rep.notable = true;
        const text = `${P.vessel} ${P.kind === 'sea' ? 'makes port' : 'ties up'} at ${P.to.name} after ${_pl(P.day, 'day')}. You go ashore${P.men ? ' with your company' : ''}.`;
        this._end(world, player, P, 'landed', text, P.to);
        rep.text = text;
    },

    /** Set ashore short of the destination: the nearest town on the way made, else the quay. */
    _putAshore(world, player, P, rep, why) {
        let at = { q: P.from.q, r: P.from.r, name: P.from.name };
        for (let i = P.step - 1; i >= 0; i--) {
            const t = this._tile(world, P.route[i][0], P.route[i][1]);
            if (t && t.settlement) { at = { q: P.route[i][0], r: P.route[i][1], name: t.settlement.name || 'a town' }; break; }
        }
        this._setDown(player, at.q, at.r);
        rep.arrived = true;
        rep.notable = true;
        rep.ashore = at.name;
        this._end(world, player, P, 'ashore', `${why} You are set down at ${at.name}.`, at);
        rep.text = `${why} You are set down at ${at.name}.`;
    },

    /**
     * The one aboard died (an heir takes up the mantle, or the interregnum):
     * the passage is theirs, not the heir's — it ends. The master lands the
     * body and gear where the boat goes; what stores are left go to the
     * market there.
     */
    onSuccession(player, world) {
        const P = this.current(player);
        if (!P) return false;
        this._end(world, player, P, 'died', `${player.name || 'The passenger'}'s passage ends with a death aboard.`, P.status === 'aboard' ? P.to : P.from);
        return true;
    },

    /** A saved passage made sound (dropped when it cannot go on). */
    restore(player) {
        const P = player && player.passage;
        if (!P) return;
        if (typeof P !== 'object' || !P.to || !P.from || !Array.isArray(P.route) || !P.route.length || !['booked', 'aboard'].includes(P.status)) { player.passage = null; return; }
        P.step = Math.max(0, Math.min(P.route.length, Math.floor(_num(P.step))));
        P.carry = _num(P.carry);
        P.day = Math.max(0, Math.floor(_num(P.day)));
        if (!P.stores || typeof P.stores !== 'object') P.stores = {};
        if (!Array.isArray(P.log)) P.log = [];
        if (!Array.isArray(P.hands)) P.hands = [];
        if (!P.master || typeof P.master !== 'object') P.master = { name: 'the master', pid: null };
    },

    /** For the panel: { P, at, progress, daysLeft, log } or null. */
    view(world, player) {
        const P = this.current(player);
        if (!P) return null;
        return {
            P, at: this.position(P), progress: P.route.length ? P.step / P.route.length : 0,
            daysLeft: P.status === 'aboard' ? this.daysLeft(world, P) : P.estDays,
            log: P.log.slice(-8),
        };
    },

    // ── Planning across water ─────────────────────────────

    _views(world) {
        const v = typeof world.getSettlementViews === 'function' ? world.getSettlementViews()
            : (typeof world.getAllSettlements === 'function' ? world.getAllSettlements() : []);
        return _arr(v).filter(s => s && Number.isFinite(s.q) && Number.isFinite(s.r));
    },

    /**
     * Passage to a target the roads can't reach, or reach only the long way:
     * the best quay near you (a river town or a sea port within plan.searchRadius)
     * to the best one near the target, walking either side counted.
     * opts.landDays: the days by land (player.travelEstimate's days), or
     * null / Infinity when there is no way by land at all.
     * → { kind, from, to, days, fare, walkTo, walkFrom, total, noRoad, text } or null.
     */
    suggest(world, player, target, opts = {}) {
        if (!world || !player || !target || !Number.isFinite(target.q) || !this.config().enabled) return null;
        if (this.current(player) || player.boardedShip) return null;
        const C = this.config().plan;
        const land = opts.landDays;
        const noRoad = land == null || !Number.isFinite(land);
        const here = { q: player.q, r: player.r };
        const walk = (a, b) => this._dist(world, a, b) * _num(C.walkDaysPerHex, 0.5);
        const R = _num(C.searchRadius, 10);
        const views = this._views(world);
        const quays = (pt) => views.filter(s => this._dist(world, s, pt) <= R && (this.riverTown(world, s.q, s.r) || this.seaPort(world, s.q, s.r)))
            .sort((a, b) => this._dist(world, a, pt) - this._dist(world, b, pt));
        const starts = quays(here).slice(0, Math.max(1, _num(C.maxPorts, 3)));
        if (!starts.length) return null;
        const ends = new Map(quays(target).map(s => [_key(s.q, s.r), s]));
        if (!ends.size) return null;
        const speed = this.hull().speed;
        let best = null;
        const consider = (kind, a, b, days) => {
            if (a.q === b.q && a.r === b.r) return;
            const walkTo = walk(here, a), walkFrom = walk(b, target);
            const total = Math.ceil(walkTo + days + walkFrom - 1e-9);
            if (!best || total < best.total) best = { kind, from: { q: a.q, r: a.r, name: a.name }, to: { q: b.q, r: b.r, name: b.name }, days, fare: this._fareBase(kind, a, 'deck', days), walkTo: Math.ceil(walkTo), walkFrom: Math.ceil(walkFrom), total };
        };
        for (const a of starts) {
            if (this.riverTown(world, a.q, a.r)) {
                for (const st of this.riverStops(world, a.q, a.r)) {
                    const b = ends.get(_key(st.q, st.r));
                    if (b) consider('river', a, b, this.riverDays(world, st.path).days);
                }
            }
            if (this.seaPort(world, a.q, a.r)) {
                for (const st of this.seaStops(world, a.q, a.r)) {
                    const b = ends.get(_key(st.q, st.r));
                    // (the planner's quick count: the leagues at the merchant hull's speed, a little over for the wind)
                    if (b) consider('sea', a, b, Math.max(1, Math.ceil(st.distance * 1.15 / speed)));
                }
            }
        }
        if (!best) return null;
        if (!noRoad && best.total > land * _num(C.ratio, 0.7)) return null;
        const by = best.kind === 'sea' ? 'by ship' : 'by barge';
        const leg = `passage from ${best.from.name} to ${best.to.name} (${_pl(best.days, 'day')} ${by}, about ${best.fare}g)`;
        const walkNote = best.walkTo > 0 ? ` — ${_pl(best.walkTo, 'day')} on foot to ${best.from.name} first` : '';
        best.noRoad = noRoad;
        best.text = noRoad
            ? `No road there: take ${leg}${walkNote}.`
            : `Quicker by water: ${leg}${walkNote} — about ${_pl(best.total, 'day')} in all, against ${_pl(Math.ceil(land), 'day')} by road.`;
        return best;
    },
};
