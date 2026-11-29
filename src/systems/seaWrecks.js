// ============================================
// SEA WRECKS — what the sea keeps, by stretch of water
// ============================================
// Goods that go down with a ship, or wash overboard, are not gone: they lie
// in the sea where she sank, in a stretch of water (a region of regionSize ×
// regionSize hexes). Finds at sea — a derelict, flotsam, a wreck — come out
// of the stretch of water where they are found (and its neighbours); where
// nothing went down, nothing is found.
//
// Men who come off a sinking ship alive are adrift there for some days
// (adriftDays): a passing ship may pick them up (rescue), and the castaways
// who sign on are those men. Past that the sea has them (booked drowned).
// A rescue with no one adrift can take men who were at sea out of the
// nearest port (its pool of sailors: Ships._takeSailors) — never men from
// nowhere.
//
// State: world.seaWrecks = { regions: { 'rq,rr': { goods: { id: n },
// adrift: [{ n, day, from }], coin } }, books: { sunk, found, drowned, rescued, killed,
// coinSunk, coinFound } }
// (saved, systems/saveLoad.js). Tuning: DEFAULTS, over them
// data → gamedata.seaWrecks if present. Explicit params; no globals; no RNG.

import { DataLoader } from '../core/dataLoader.js';
import { Ships } from './ships.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = v => Math.round(v * 100) / 100;
const _add = (o, k, n) => { o[k] = _r2(_num(o[k]) + n); };

const DEFAULTS = {
    regionSize: 8,          // hexes a side of a stretch of water
    adriftDays: 6,          // days survivors last in the water
    survivorShare: 0.3,     // share of a sunk ship's hands who come off her alive
    searchRing: 1,          // neighbouring stretches searched for a find
};

export const SeaWrecks = {
    config() {
        const g = DataLoader._gamedata;
        return { ...DEFAULTS, ...((g && _obj(g.seaWrecks)) || {}) };
    },

    state(world) {
        if (!world) return { regions: {}, books: {} };
        if (!_obj(world.seaWrecks)) world.seaWrecks = { regions: {}, books: {} };
        const s = world.seaWrecks;
        if (!_obj(s.regions)) s.regions = {};
        if (!_obj(s.books)) s.books = {};
        for (const k of ['sunk', 'found']) if (!_obj(s.books[k])) s.books[k] = {};
        for (const k of ['drowned', 'rescued', 'adrift', 'killed']) s.books[k] = _num(s.books[k]);
        return s;
    },

    serialize(world) { return world && world.seaWrecks ? world.seaWrecks : null; },
    restore(saved, world) { if (world) world.seaWrecks = _obj(saved) ? saved : null; },

    regionKey(q, r) {
        const z = Math.max(1, Math.round(SeaWrecks.config().regionSize));
        return `${Math.floor(q / z)},${Math.floor(r / z)}`;
    },

    _region(world, key, create = true) {
        const s = SeaWrecks.state(world);
        if (!s.regions[key] && create) s.regions[key] = { goods: {}, adrift: [] };
        const g = s.regions[key];
        if (g) {
            if (!_obj(g.goods)) g.goods = {};
            if (!Array.isArray(g.adrift)) g.adrift = [];
        }
        return g || null;
    },

    /** The stretches searched from (q, r): its own first, then the ring around it. */
    _keysNear(q, r) {
        const z = Math.max(1, Math.round(SeaWrecks.config().regionSize));
        const rq = Math.floor(q / z), rr = Math.floor(r / z);
        const ring = Math.max(0, Math.round(SeaWrecks.config().searchRing));
        const out = [`${rq},${rr}`];
        for (let dq = -ring; dq <= ring; dq++) for (let dr = -ring; dr <= ring; dr++) if (dq || dr) out.push(`${rq + dq},${rr + dr}`);
        return out;
    },

    /** Goods go to the bottom at (q, r). */
    sink(world, q, r, goods) {
        if (!world || !Number.isFinite(q) || !Number.isFinite(r)) return 0;
        const s = SeaWrecks.state(world);
        const g = SeaWrecks._region(world, SeaWrecks.regionKey(q, r));
        let n = 0;
        for (const [id, k0] of Object.entries(goods || {})) {
            const k = _num(k0);
            if (!(k > 0)) continue;
            _add(g.goods, id, k);
            _add(s.books.sunk, id, k);
            n += k;
        }
        return n;
    },

    /**
     * Coin that goes to the bottom (or overboard) at (q, r): it lies in that
     * stretch of water (region.coin — counted coin, systems/coinCensus.js 'sea')
     * until a find there brings it up. → how much.
     */
    sinkCoin(world, q, r, amount) {
        const a = _r2(Math.max(0, _num(amount)));
        if (!world || !(a > 0) || !Number.isFinite(q) || !Number.isFinite(r)) return 0;
        const g = SeaWrecks._region(world, SeaWrecks.regionKey(q, r));
        g.coin = _r2(_num(g.coin) + a);
        const b = SeaWrecks.state(world).books;
        b.coinSunk = _r2(_num(b.coinSunk) + a);
        return a;
    },

    /** Coin lying in the water near (q, r). */
    coinNear(world, q, r) {
        const s = SeaWrecks.state(world);
        let n = 0;
        for (const key of SeaWrecks._keysNear(q, r)) n += Math.max(0, _num(s.regions[key] && s.regions[key].coin));
        return _r2(n);
    },

    /** Whole coin up to `amount` brought up from the water near (q, r) — a strongbox, a wreck's gold; none went down, none is found. → what was found. */
    takeCoin(world, q, r, amount) {
        if (!world || !Number.isFinite(q) || !Number.isFinite(r) || !(amount > 0)) return 0;
        const s = SeaWrecks.state(world);
        let left = Math.floor(amount + 1e-9);
        let got = 0;
        for (const key of SeaWrecks._keysNear(q, r)) {
            const g = s.regions[key];
            if (!g || !(_num(g.coin) >= 1) || left <= 0) continue;
            const k = Math.min(left, Math.floor(_num(g.coin) + 1e-9));
            g.coin = _r2(_num(g.coin) - k);
            left -= k;
            got += k;
        }
        if (got) s.books.coinFound = _r2(_num(s.books.coinFound) + got);
        return got;
    },

    /** What lies in the water near (q, r): { id: n }. */
    near(world, q, r) {
        const out = {};
        const s = SeaWrecks.state(world);
        for (const key of SeaWrecks._keysNear(q, r)) {
            const g = s.regions[key];
            if (g && g.goods) for (const [id, n] of Object.entries(g.goods)) if (n > 0) _add(out, id, n);
        }
        return out;
    },

    /**
     * Take up to `n` whole units of `id` out of the sea near (q, r) — or,
     * `id` null, of whatever lies there (the most first). → { id: got }.
     */
    take(world, q, r, id, n) {
        const got = {};
        if (!world || !Number.isFinite(q) || !Number.isFinite(r) || !(n > 0)) return got;
        const s = SeaWrecks.state(world);
        let left = Math.floor(n);
        for (const key of SeaWrecks._keysNear(q, r)) {
            const g = s.regions[key];
            if (!g || !g.goods) continue;
            const ids = id != null ? [id] : Object.keys(g.goods).sort((a, b) => _num(g.goods[b]) - _num(g.goods[a]) || a.localeCompare(b));
            for (const gid of ids) {
                if (left <= 0) break;
                const have = Math.floor(_num(g.goods[gid]) + 1e-9);
                const k = Math.min(have, left);
                if (!(k > 0)) continue;
                g.goods[gid] = _r2(_num(g.goods[gid]) - k);
                if (!(g.goods[gid] > 0.001)) delete g.goods[gid];
                _add(got, gid, k);
                _add(s.books.found, gid, k);
                left -= k;
            }
            if (left <= 0) break;
        }
        return got;
    },

    /** `n` men come off a sinking ship alive at (q, r): adrift. */
    castAdrift(world, q, r, n, from = '') {
        const k = Math.max(0, Math.floor(_num(n)));
        if (!world || !k || !Number.isFinite(q) || !Number.isFinite(r)) return 0;
        const g = SeaWrecks._region(world, SeaWrecks.regionKey(q, r));
        g.adrift.push({ n: k, day: _num(world.day), from: String(from || '') });
        SeaWrecks.state(world).books.adrift += k;
        return k;
    },

    /** `n` men killed at sea (in a fight, gone down with their ship): dead, booked. → how many. */
    killed(world, n) {
        const k = Math.max(0, Math.floor(_num(n)));
        if (!world || !k) return 0;
        SeaWrecks.state(world).books.killed += k;
        return k;
    },

    /** The survivors of a sunk ship's `crew` hands: survivorShare of them, adrift. → how many. */
    sinkHands(world, q, r, crew, from = '') {
        const n = Math.floor(Math.max(0, _num(crew)) * SeaWrecks.config().survivorShare);
        return SeaWrecks.castAdrift(world, q, r, n, from);
    },

    /** The sea takes those adrift too long (booked drowned). */
    _drown(world, g) {
        const s = SeaWrecks.state(world);
        const day = _num(world.day);
        const days = _num(SeaWrecks.config().adriftDays, 6);
        g.adrift = g.adrift.filter(a => {
            if (day - _num(a.day) <= days && a.n > 0) return true;
            s.books.drowned += _num(a.n);
            s.books.adrift = Math.max(0, s.books.adrift - _num(a.n));
            return false;
        });
    },

    /** Men adrift near (q, r) now. */
    adriftNear(world, q, r) {
        const s = SeaWrecks.state(world);
        let n = 0;
        for (const key of SeaWrecks._keysNear(q, r)) {
            const g = s.regions[key];
            if (!g || !Array.isArray(g.adrift)) continue;
            SeaWrecks._drown(world, g);
            for (const a of g.adrift) n += _num(a.n);
        }
        return n;
    },

    /**
     * Pick up to `n` castaways near (q, r): men adrift from sunk ships, then
     * (`fromPort`) men who were at sea out of the nearest port. → { n, adrift, port }.
     */
    rescue(world, q, r, n, { fromPort = true } = {}) {
        const out = { n: 0, adrift: 0, port: 0 };
        let left = Math.max(0, Math.floor(_num(n)));
        if (!world || !left || !Number.isFinite(q) || !Number.isFinite(r)) return out;
        const s = SeaWrecks.state(world);
        for (const key of SeaWrecks._keysNear(q, r)) {
            const g = s.regions[key];
            if (!g || !Array.isArray(g.adrift)) continue;
            SeaWrecks._drown(world, g);
            for (const a of g.adrift) {
                if (left <= 0) break;
                const k = Math.min(left, _num(a.n));
                a.n -= k;
                left -= k;
                out.adrift += k;
            }
            g.adrift = g.adrift.filter(a => a.n > 0);
            if (left <= 0) break;
        }
        s.books.rescued += out.adrift;
        s.books.adrift = Math.max(0, s.books.adrift - out.adrift);
        if (left > 0 && fromPort) {
            const port = Ships.portsNear(world, q, r, { limit: 1, here: true })[0];
            if (port) out.port = Ships._takeSailors(world, port.q, port.r, left);
        }
        out.n = out.adrift + out.port;
        return out;
    },
};
