// ============================================
// ROVER BANDS — the men, hulls and plunder behind the black flag
// ============================================
// Every pirate band is real: a named captain's (systems/pirates.js captains)
// and the nameless rovers of the lanes (seaRoving.rovers). A band:
//
//   crew   men aboard: signed on out of the pools of sailors of the ports
//          nearest its haven (Ships._takeSailors: men of those coastal towns
//          who would go to sea and turned rover) — the first captains' men
//          too, so a band where no port has men to give is not raised — and
//          men pressed from ships it takes; men die in its fights and are
//          pressed out of it by the player.
//   ships  hulls: cut out of the fleet of the port nearest its haven
//          (Ships._hullFromPort) and taken at sea; lost as prizes, sold to
//          a broker, scuttled. A captain with no hull is ashore until one
//          is cut out; a band with no hull or men is not met at sea.
//   hold   goods taken: fenced now and then into the market of the port
//          nearest its haven, for coin out of that market's purse into the
//          band's takings (loot: counted coin at sea, systems/coinCensus.js).
//
// Its fighting strength follows its men: no more than crew / crewPerStrength.
// When a captain is hanged or taken, what is left of the band goes back to
// the haven (haven.band) and the captain who comes after takes it up.
// Tuning: DEFAULTS, over them data/pirates.json config.bands. Explicit
// params; no globals; no RNG.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Economy } from '../world/economy.js';
import { Ships } from './ships.js';
import { GroundGoods } from './groundGoods.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = v => Math.round(v * 100) / 100;
const _add = (o, k, n) => { o[k] = _r2(_num(o[k]) + n); };

const DEFAULTS = {
    crewPerStrength: 0.6,   // men a point of strength
    minCrew: 3,             // fewer than this and a band cannot work a ship
    recruitPerDay: 1,       // men a band below its want signs on a day
    recruitPorts: 3,        // ports nearest the haven whose pools it signs men out of
    wantStrength: 40,       // the strength a band recruits toward
    fenceEvery: 7,          // days between trips to the fence
    fenceShare: 0.5,        // of the goods' worth in that market
    battleLoss: 0.3,        // share of a beaten band's men killed
};

export const RoverBands = {
    config() {
        const g = DataLoader._gamedata;
        const c = g && g.pirates && g.pirates.config;
        return { ...DEFAULTS, ...((c && _obj(c.bands)) || {}) };
    },

    /** A band's fields, backfilled. An old save's captain at sea keeps the men and hull it sailed with. */
    band(b) {
        if (!b) return null;
        const per = RoverBands.config().crewPerStrength;
        if (!Number.isFinite(b.crew)) b.crew = Number.isFinite(b.strength) && b.status === 'at_large' ? Math.round(b.strength * per) : 0;
        if (!Number.isFinite(b.ships)) b.ships = b.status === 'at_large' ? 1 : 0;
        if (!_obj(b.hold)) b.hold = {};
        b.loot = _num(b.loot);
        return b;
    },

    /** The nameless rovers of the lanes (seaRoving.rovers), sailing from the first haven. */
    nameless(st) {
        if (!st) return null;
        if (!_obj(st.rovers)) st.rovers = { crew: 0, ships: 0, hold: {}, loot: 0, havenId: (st.havens && st.havens[0] && st.havens[0].id) || null };
        const r = st.rovers;
        if (r.havenId == null && st.havens && st.havens[0]) r.havenId = st.havens[0].id;
        if (!Number.isFinite(r.crew)) r.crew = 0;
        if (!Number.isFinite(r.ships)) r.ships = 0;
        if (!_obj(r.hold)) r.hold = {};
        r.loot = _num(r.loot);
        return r;
    },

    /** The band behind an encounter's enemy: its captain's, else the nameless rovers'. */
    of(st, captainId) {
        const cap = captainId != null ? (st.captains || []).find(c => c.id === captainId) : null;
        return cap ? RoverBands.band(cap) : RoverBands.nameless(st);
    },

    /** The nameless rovers' strength at sea: their men, while they have a hull (0: not met). */
    namelessStrength(st) {
        const r = RoverBands.nameless(st);
        const C = RoverBands.config();
        if (r.ships < 1 || r.crew < C.minCrew) return 0;
        return Math.floor(r.crew / C.crewPerStrength);
    },

    /** Can the band put to sea: a hull and the men to sail her? */
    canSail(b) {
        return !!b && _num(b.ships) >= 1 && _num(b.crew) >= RoverBands.config().minCrew;
    },

    /** A band's strength at sea: a captain's (held to their men), the nameless rovers' by their men. */
    strengthOf(st, b) {
        if (!RoverBands.canSail(b)) return 0;
        const per = RoverBands.config().crewPerStrength;
        const byMen = Math.floor(_num(b.crew) / per);
        return Number.isFinite(b.strength) ? Math.max(1, Math.min(Math.round(b.strength), byMen)) : byMen;
    },

    /**
     * The band at sea near (q, r) that might fall on a ship: the nearest
     * captain at large whose haven (or last sighting) lies within `radius`,
     * else the nameless rovers if they can sail. → { band, cap } or null (no
     * rovers at sea: no ambush).
     */
    nearSea(world, st, q, r, radius = 40) {
        if (!st) return null;
        const W = (world && world.width) || 0;
        const dist = (a, b2, c, d) => (W ? Hex.wrappingDistance(a, b2, c, d, W) : Hex.distance(a, b2, c, d));
        let best = null, bestD = Infinity;
        for (const c of st.captains || []) {
            if (!c || c.status !== 'at_large') continue;
            RoverBands.band(c);
            if (!RoverBands.canSail(c)) continue;
            const h = RoverBands._haven(st, c.havenId);
            const spots = [h, Number.isFinite(c.seenQ) ? { q: c.seenQ, r: c.seenR } : null].filter(Boolean);
            for (const p of spots) {
                const d = dist(p.q, p.r, q, r);
                if (d <= radius && d < bestD) { best = c; bestD = d; }
            }
        }
        if (best) return { band: best, cap: best };
        const nb = RoverBands.nameless(st);
        return RoverBands.canSail(nb) ? { band: nb, cap: null } : null;
    },

    /** Whole coin out of a band's takings (counted coin at sea: moved, never booked). → what it held of it. */
    takeLoot(b, amount) {
        if (!b || !(amount > 0)) return 0;
        const k = Math.max(0, Math.min(Math.floor(_num(b.loot) + 1e-9), Math.floor(amount + 1e-9)));
        b.loot = _r2(_num(b.loot) - k);
        return k;
    },

    _haven(st, id) {
        return (st.havens || []).find(h => h.id === id) || null;
    },

    /** The port nearest the band's haven → { q, r, name, settlement } or null. */
    homePort(world, st, b) {
        const h = RoverBands._haven(st, b && b.havenId);
        if (!world || !h) return null;
        return Ships.portsNear(world, h.q, h.r, { limit: 1, here: true })[0] || null;
    },

    /**
     * Sign on up to `n` men: from the home port's pool, and past it from the
     * pools of the other ports nearest the haven (recruitPorts — the poor
     * coastal towns along that shore). → how many.
     */
    recruit(world, st, b, n) {
        const h = RoverBands._haven(st, b && b.havenId);
        if (!world || !h || !(n > 0)) return 0;
        let left = Math.floor(n);
        let got = 0;
        const limit = Math.max(1, Math.round(_num(RoverBands.config().recruitPorts, 3)));
        for (const port of Ships.portsNear(world, h.q, h.r, { limit, here: true })) {
            if (left <= 0) break;
            const k = Ships._takeSailors(world, port.q, port.r, left);
            got += k;
            left -= k;
        }
        b.crew += got;
        return got;
    },

    /** Cut a hull out of the fleet of one of the three ports nearest the haven. → true if they have one now. */
    stealHull(world, st, b) {
        const h = RoverBands._haven(st, b && b.havenId);
        if (!world || !h) return false;
        let hull = null;
        for (const port of Ships.portsNear(world, h.q, h.r, { limit: 3, here: true })) {
            hull = Ships._hullFromPort(world, port.q, port.r);
            if (hull) break;
        }
        if (!hull) return false;
        b.ships += 1;
        if (hull.typeId && !b.shipType) b.shipType = hull.typeId;
        return true;
    },

    /** Fence the band's hold at the home port: into its market, the coin out of its purse into their takings. → coin. */
    fence(world, st, b) {
        const lots = Object.entries(b.hold || {}).filter(([, n]) => n >= 1);
        if (!lots.length) return 0;
        const port = RoverBands.homePort(world, st, b);
        if (!port) return 0;
        const town = port.settlement;
        const tile = world.getTile(port.q, port.r);
        let worth = 0;
        for (const [id, n0] of lots) {
            const n = Math.floor(n0);
            const unit = Ships._cargoSaleUnit(world, town, tile, id, n);
            GroundGoods._intoTown(town, id, n);
            b.hold[id] = _r2(_num(b.hold[id]) - n);
            if (!(b.hold[id] > 0.001)) delete b.hold[id];
            worth += n * unit;
        }
        const want = Math.floor(worth * RoverBands.config().fenceShare);
        const paid = want > 0 && Economy.townPurse(town) != null ? Math.floor(Economy.drawTown(town, want)) : 0;
        b.loot = _r2(b.loot + paid);
        return paid;
    },

    /**
     * A band's day: a hull cut out if it has none, men signed on toward its
     * want, the hold fenced every fenceEvery days; a named captain's
     * strength held to its men. `growth`: the strength the captain would
     * gain today.
     */
    tick(world, st, b, growth = 0, maxStrength = 60) {
        const C = RoverBands.config();
        RoverBands.band(b);
        if (b.ships < 1 && b.crew >= C.minCrew) RoverBands.stealHull(world, st, b);
        const want = Math.round(Math.min(maxStrength, C.wantStrength) * C.crewPerStrength);
        if (b.crew < want) RoverBands.recruit(world, st, b, Math.min(C.recruitPerDay, want - b.crew));
        const day = _num(world && world.day);
        if (day % Math.max(1, Math.round(C.fenceEvery)) === 0) RoverBands.fence(world, st, b);
        if (Number.isFinite(b.strength)) b.strength = Math.max(0, Math.min(maxStrength, b.strength + growth, b.crew / C.crewPerStrength));
    },

    /** Men killed in a fight the band lost. → how many. */
    casualties(b, share = null) {
        if (!b) return 0;
        RoverBands.band(b);
        const k = Math.floor(b.crew * (share == null ? RoverBands.config().battleLoss : share));
        b.crew -= k;
        return k;
    },

    /** Men pressed out of the band: no more than it has. → how many. */
    press(b, n) {
        if (!b) return 0;
        RoverBands.band(b);
        const k = Math.max(0, Math.min(b.crew, Math.floor(n)));
        b.crew -= k;
        return k;
    },

    /** A hull lost by the band (a prize, sold, scuttled). → false if it had none. */
    loseShip(b) {
        if (!b) return false;
        RoverBands.band(b);
        if (b.ships < 1) return false;
        b.ships -= 1;
        if (b.ships < 1 && b.status === 'at_large') b.status = 'ashore';
        return true;
    },

    /** The band takes a ship: her hull, her hands pressed, her hold. */
    takeShip(b, ship, hands, cargo) {
        if (!b) return;
        RoverBands.band(b);
        b.ships += 1;
        b.crew += Math.max(0, Math.floor(_num(hands)));
        for (const [id, n] of Object.entries(cargo || {})) if (n > 0) _add(b.hold, id, n);
        if (b.status === 'ashore') b.status = 'at_large';
    },

    /** Goods into the band's hold. */
    stow(b, goods) {
        if (!b) return;
        RoverBands.band(b);
        for (const [id, n] of Object.entries(goods || {})) if (n > 0) _add(b.hold, id, n);
    },

    /** A captain gone (hanged, in chains): what is left of the band goes back to the haven (or the nameless rovers). */
    remnant(st, cap) {
        RoverBands.band(cap);
        if (!(cap.crew > 0 || cap.ships > 0 || Object.keys(cap.hold).length || cap.loot > 0)) return;
        const h = RoverBands._haven(st, cap.havenId);
        const to = h ? (h.band = _obj(h.band) || { crew: 0, ships: 0, hold: {}, loot: 0 }) : RoverBands.nameless(st);
        to.crew = _num(to.crew) + cap.crew;
        to.ships = _num(to.ships) + cap.ships;
        if (!_obj(to.hold)) to.hold = {};
        for (const [id, n] of Object.entries(cap.hold)) _add(to.hold, id, n);
        // (and what the captain had put by: their takings are the band's, counted coin moved, not booked)
        to.loot = _r2(_num(to.loot) + _num(cap.loot));
        cap.crew = 0; cap.ships = 0; cap.hold = {}; cap.loot = 0;
    },

    /** A new captain takes up what is left at their haven. */
    inherit(st, cap) {
        RoverBands.band(cap);
        const h = RoverBands._haven(st, cap.havenId);
        const b = h && _obj(h.band);
        if (!b) return;
        cap.crew += _num(b.crew);
        cap.ships += _num(b.ships);
        for (const [id, n] of Object.entries(_obj(b.hold) || {})) _add(cap.hold, id, n);
        // (the takings left at the haven too: counted coin at sea — dropping them lost coin unbooked)
        cap.loot = _r2(_num(cap.loot) + _num(b.loot));
        h.band = null;
    },
};

