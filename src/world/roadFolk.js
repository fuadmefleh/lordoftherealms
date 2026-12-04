// ============================================
// ROAD FOLK — the road across an open hex, and who is on it
// ============================================
// Pure planning for the inner map (world/innerMap/wildRoads.js lays and walks
// it; data/roadFolk.json holds the tunables). The world's roads (tile.hasRoad,
// roadLinks: a bit a side, in Hex.neighbors order) used to stop at the hex's
// edge: the open hex's map had no road on it. Here a road is drawn across it
// from each linked side's gate to a hub near the middle, and the wayfarers
// walk it.
//
//   Gates     The point on the edge a road leaves by. Both hexes either side of
//             an edge agree on it (a hash of the pair, mapped through the same
//             edge-to-edge shift the player's crossing uses: ui/game/gameLoop.js
//             edgeEntry), so the road meets itself across the border; at a town
//             the gate is near the middle of its side, where the town's own
//             streets run out.
//   Centre    A smooth wandering line, 4-connected, gate to hub; widened by the
//   line      road's tier (track 1, road 2, highway 3).
//   Traffic   A hash of the world seed, the hex, the day and a slot picks who:
//             their kind, name, gender, ends and pace. How many at once is the
//             road's tier x nearness of a town x the hour x the weather x the
//             season. No RNG is drawn here: the same hex on the same day holds
//             the same people.
// Nothing is saved and nothing is paid: what they carry is flavour.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** A well-mixed hash of the parts, in [0, 1). */
export function frac(...parts) {
    let h = Utils.hashStr(parts.join('|'));
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

const DEFAULTS = {
    enabled: true,
    lay: { width: { track: 1, road: 2, highway: 3 }, hubJitter: 8, wiggle: 6, cycles: [0.7, 1.7], gateMargin: 14, townMargin: 4 },
    density: { tier: { track: 1.6, road: 3.4, highway: 5.6 }, nearTown: 1.45, townGate: 0.9, cap: 9, townCap: 4, hours: [], weather: {}, season: {} },
    spawn: { initialFromPlayer: 18, minFromPlayer: 24, everySecs: [4, 11], townEverySecs: [14, 34], maxCarts: 3, maxAnimals: 10 },
    kinds: {},
    tierOrder: ['track', 'road', 'highway'],
    town: { arrivalKinds: [], visitsLeft: [1, 3] },
    passing: [],
};

export const RoadFolk = {
    config() {
        const d = (DataLoader.get && DataLoader.get('roadFolk')) || {};
        const sec = (k) => ({ ...DEFAULTS[k], ...(d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? d[k] : {}) });
        return {
            enabled: d.enabled !== false, lay: sec('lay'), density: sec('density'), spawn: sec('spawn'), town: sec('town'),
            kinds: d.kinds && typeof d.kinds === 'object' ? d.kinds : {},
            tierOrder: Array.isArray(d.tierOrder) ? d.tierOrder : DEFAULTS.tierOrder,
            passing: Array.isArray(d.passing) ? d.passing : [],
        };
    },

    /** The seed text of the world. */
    seedOf(world) {
        const p = world && world.generationParams;
        return String(p && p.seed != null ? p.seed : 'world');
    },

    // ──────────── GATES ────────────

    /** The neighbour hex at `side` of (q, r): { q, r } wrapped, or null off the world. */
    neighbour(world, q, r, side) {
        const n = Hex.neighbors(q, r)[side];
        if (!n || n.r < 0 || (world && world.height && n.r >= world.height)) return null;
        return { q: world && world.width ? Hex.wrapQ(n.q, world.width) : n.q, r: n.r };
    },

    /** The sides a road leaves this hex by (roadLinks, else any road or town beside). */
    linkedSides(world, tile) {
        const out = [];
        if (!tile || !tile.hasRoad) return out;
        const links = Number.isInteger(tile.roadLinks) ? tile.roadLinks : 0;
        for (let s = 0; s < 6; s++) {
            const n = RoadFolk.neighbour(world, tile.q, tile.r, s);
            if (!n) continue;
            const nt = world.getTile(n.q, n.r);
            if (!nt || !nt.terrain || nt.terrain.passable === false) continue;
            if (links ? (links & (1 << s)) : (nt.hasRoad || nt.settlement)) out.push(s);
        }
        return out;
    },

    /** A cell on the edge of side `side`: u in 0..1 along the span left by the margin. */
    edgeCell(side, u, W, H, margin) {
        const half = Math.floor(W / 2);
        const m = Math.max(1, Math.min(margin, Math.floor(half / 2) - 1));
        const along = (lo, hi) => Math.round(lo + u * (hi - lo));
        switch (side) {
            case 0: return { q: W - 1, r: along(m, H - 1 - m) };
            case 3: return { q: 0, r: along(m, H - 1 - m) };
            case 1: return { q: along(half + m, W - 1 - m), r: 0 };
            case 2: return { q: along(m, half - 1 - m), r: 0 };
            case 4: return { q: along(m, half - 1 - m), r: H - 1 };
            default: return { q: along(half + m, W - 1 - m), r: H - 1 };
        }
    },

    /** Where a crossing out by `side` from (q, r) comes in on the next map (the player's crossing: ui/game/gameLoop.js edgeEntry). */
    edgeEntry(side, q, r, W, H) {
        const half = Math.floor(W / 2);
        const cl = x => Math.max(0, Math.min(W - 1, x));
        switch (side) {
            case 0: return { q: 0, r };
            case 3: return { q: W - 1, r };
            case 1: return { q: cl(q - half), r: H - 1 };
            case 2: return { q: cl(q + half), r: H - 1 };
            case 4: return { q: cl(q + half), r: 0 };
            case 5: return { q: cl(q - half), r: 0 };
            default: return { q, r };
        }
    },

    /**
     * The gates of an open hex's road: [{ side, q, r, to: { q, r }, town: settlement|null }].
     * Both hexes of an edge agree on where it is.
     */
    gates(world, tile, W, H) {
        const C = RoadFolk.config().lay;
        const seed = RoadFolk.seedOf(world);
        const out = [];
        for (const side of RoadFolk.linkedSides(world, tile)) {
            const n = RoadFolk.neighbour(world, tile.q, tile.r, side);
            const nt = world.getTile(n.q, n.r);
            const opp = (side + 3) % 6;
            // Whose edge the gate is laid on: a town's, else the one that sorts first
            const mine = !!tile.settlement, theirs = !!(nt && nt.settlement);
            const keyA = `${tile.q},${tile.r}`, keyB = `${n.q},${n.r}`;
            const ownerIsMe = mine ? true : theirs ? false : keyA < keyB;
            const pair = keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
            // (a town's gate sits near the middle of its side, where its high street and cross road run out)
            const townU = (s) => (s === 0 || s === 3 ? 0.5 : (s === 1 || s === 5) ? 0.02 : 0.98);
            let g;
            if (ownerIsMe) {
                const own = mine;
                g = RoadFolk.edgeCell(side, own ? townU(side) : frac(seed, 'gate', pair), W, H, own ? C.townMargin : C.gateMargin);
            } else {
                const own = theirs;
                const og = RoadFolk.edgeCell(opp, own ? townU(opp) : frac(seed, 'gate', pair), W, H, own ? C.townMargin : C.gateMargin);
                g = RoadFolk.edgeEntry(opp, og.q, og.r, W, H);
            }
            out.push({ side, q: g.q, r: g.r, to: n, town: nt && nt.settlement ? nt.settlement : null });
        }
        return out;
    },

    // ──────────── THE ROAD'S LINE ────────────

    /** The hub: near the middle of the map, off it by a hash of the hex. */
    hub(world, tile, W, H) {
        const j = RoadFolk.config().lay.hubJitter;
        const seed = RoadFolk.seedOf(world);
        return {
            q: Math.floor(W / 2) + Math.round((frac(seed, 'hubq', tile.q, tile.r) * 2 - 1) * j),
            r: Math.floor(H / 2) + Math.round((frac(seed, 'hubr', tile.q, tile.r) * 2 - 1) * j),
        };
    },

    /** A wandering 4-connected line from `a` to `b`: [{ q, r }] including both ends. */
    line(a, b, o = {}) {
        const L = RoadFolk.config().lay;
        const dist = Math.hypot(b.q - a.q, b.r - a.r);
        const n = Math.max(2, Math.ceil(dist / 2));
        const amp = _num(o.wiggle, L.wiggle) * (0.4 + 0.6 * frac(o.key, 'amp'));
        const cyc = _num(L.cycles[0], 0.7) + (_num(L.cycles[1], 1.7) - _num(L.cycles[0], 0.7)) * frac(o.key, 'cyc');
        const ph = frac(o.key, 'ph') * Math.PI * 2;
        // (perpendicular to the way it runs)
        const nx = dist ? -(b.r - a.r) / dist : 0, ny = dist ? (b.q - a.q) / dist : 0;
        const pts = [];
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const taper = Math.min(1, t * 7, (1 - t) * (o.freeEnd ? 1 : 7));
            const off = amp * Math.sin(ph + t * Math.PI * 2 * cyc) * taper;
            pts.push({ q: Math.round(a.q + (b.q - a.q) * t + nx * off), r: Math.round(a.r + (b.r - a.r) * t + ny * off) });
        }
        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
            let { q, r } = out[out.length - 1];
            const tq = pts[i].q, tr = pts[i].r;
            // (alternating steps: no long jog then a long climb)
            while (q !== tq || r !== tr) {
                const dq = Math.abs(tq - q), dr = Math.abs(tr - r);
                if (dq >= dr && dq) q += Math.sign(tq - q); else r += Math.sign(tr - r);
                out.push({ q, r });
            }
        }
        return out;
    },

    /** The road's whole plan on this hex: { tier, hub, arms: [{ gate, cells }] } (cells run gate to hub). */
    plan(world, tile, W, H) {
        const gates = RoadFolk.gates(world, tile, W, H);
        if (!gates.length) return null;
        const hub = RoadFolk.hub(world, tile, W, H);
        const seed = RoadFolk.seedOf(world);
        const arms = gates.map(g => ({ gate: g, cells: RoadFolk.line({ q: g.q, r: g.r }, hub, { key: `${seed}|arm|${tile.q},${tile.r}|${g.side}`, freeEnd: true }) }));
        return { tier: RoadFolk.tierOf(tile), hub, arms };
    },

    /** The tier of a world road tile (track, road, highway). */
    tierOf(tile) {
        const order = RoadFolk.config().tierOrder;
        return order.includes(tile && tile.roadTier) ? tile.roadTier : 'road';
    },

    tierRank(t) { return Math.max(0, RoadFolk.config().tierOrder.indexOf(t)); },

    /** The cells a centreline's road covers, by tier: Set of r * W + q keys. */
    cover(arms, tier, W, H) {
        const width = _num(RoadFolk.config().lay.width[tier], 2);
        const set = new Set();
        const put = (q, r) => { if (q >= 0 && r >= 0 && q < W && r < H) set.add(r * W + q); };
        for (const arm of arms) {
            const c = arm.cells;
            for (let i = 0; i < c.length; i++) {
                const { q, r } = c[i];
                put(q, r);
                if (width < 2) continue;
                const p = c[Math.max(0, i - 1)], n = c[Math.min(c.length - 1, i + 1)];
                const horiz = Math.abs(n.q - p.q) >= Math.abs(n.r - p.r);
                // (a road two wide takes the south or east side; three, both)
                if (horiz) { put(q, r + 1); if (width >= 3) put(q, r - 1); } else { put(q + 1, r); if (width >= 3) put(q - 1, r); }
            }
        }
        return set;
    },

    /** The path from one arm's gate to another's, over the hub: [{ q, r }]. */
    through(from, to) {
        // (a backtrack where two arms share a stretch: the walk takes the shortcut)
        return RoadFolk._trimLoop(from.cells.concat(to.cells.slice().reverse()));
    },

    _trimLoop(path) {
        const seen = new Map();
        const out = [];
        for (const c of path) {
            const k = `${c.q},${c.r}`;
            if (seen.has(k)) { out.length = seen.get(k) + 1; continue; }
            seen.set(k, out.length);
            out.push(c);
        }
        return out;
    },

    // ──────────── HOW MANY, AND WHO ────────────

    /** The hours' share of the day's traffic at `hour`. */
    hourShare(hour) {
        for (const [lo, hi, f] of RoadFolk.config().density.hours || []) if (hour >= lo && hour < hi) return f;
        return 1;
    },

    /**
     * How many wayfarers there should be on the road now (fractions kept: the chance of one more).
     * ctx: { tier, nearTown, townGate, hour, weather, season }
     */
    target(ctx) {
        const D = RoadFolk.config().density;
        let n = ctx.townGate ? _num(D.tier.road, 3.4) * _num(D.townGate, 0.9) : _num(D.tier[ctx.tier], 3);
        if (ctx.nearTown && !ctx.townGate) n *= _num(D.nearTown, 1.4);
        n *= RoadFolk.hourShare(_num(ctx.hour, 12));
        n *= _num(D.weather[String(ctx.weather || 'clear').toLowerCase()], 1);
        n *= _num(D.season[String(ctx.season || '').toLowerCase()], 1);
        return Math.min(n, ctx.townGate ? _num(D.townCap, 4) : _num(D.cap, 9));
    },

    /** The whole number of wayfarers wanted for a block of time: the target, plus one by chance of its fraction (a hash of the day, hex and block). */
    wanted(target, seedKey) {
        const base = Math.floor(target);
        return base + (frac(seedKey, 'extra') < target - base ? 1 : 0);
    },

    /**
     * Who the slot-th wayfarer is: { kind, def, gender, speed, from, to, goods, line, key }.
     * `ends` are the two towns the road runs between (names, or null: "the next town").
     */
    wayfarer(world, tile, day, slot, o = {}) {
        const C = RoadFolk.config();
        const seed = RoadFolk.seedOf(world);
        const key = `${seed}|wf|${tile.q},${tile.r}|${day}|${slot}`;
        const rank = RoadFolk.tierRank(o.tier || 'road');
        const hour = o.hour != null ? o.hour : 12;
        const kinds = Object.entries(C.kinds).filter(([id, k]) => {
            if (k.minTier && rank < RoadFolk.tierRank(k.minTier)) return false;
            if (k.maxTier && rank > RoadFolk.tierRank(k.maxTier)) return false;
            if (k.nearTown && !o.nearTown) return false;
            if (Array.isArray(k.hours) && k.hours.length >= 2 && !(hour >= k.hours[0] && hour < k.hours[1])) return false;
            if (o.only && !o.only.includes(id)) return false;
            return true;
        });
        if (!kinds.length) return null;
        const total = kinds.reduce((s, [, k]) => s + _num(k.weight, 1), 0);
        let roll = frac(key, 'kind') * total;
        let [kind, def] = kinds[kinds.length - 1];
        for (const [id, k] of kinds) { roll -= _num(k.weight, 1); if (roll <= 0) { kind = id; def = k; break; } }
        const pickOf = (arr, salt) => (Array.isArray(arr) && arr.length ? arr[Math.floor(frac(key, salt) * arr.length) % arr.length] : null);
        const speed = _num(def.speed && def.speed[0], 0.5) + (_num(def.speed && def.speed[1], 0.5) - _num(def.speed && def.speed[0], 0.5)) * frac(key, 'speed');
        const goods = pickOf(def.goods, 'goods');
        const from = o.from || 'the last town', to = o.to || 'the next town';
        const fill = (s) => String(s || '').replace(/\{from\}/g, from).replace(/\{to\}/g, to).replace(/\{goods\}/g, goods || 'my wares');
        const line = pickOf(def.lines, 'line');
        const gender = def.type === 'noble' || def.type === 'guard' ? (frac(key, 'g') < 0.7 ? 'male' : 'female') : (frac(key, 'g') < 0.55 ? 'male' : 'female');
        return {
            kind, def, key, gender, speed, goods, from, to,
            title: fill(def.title || kind),
            line: line ? fill(line).replace(/^(.)/, c => c.toUpperCase()) : null,
            partySize: def.party ? Math.round(_num(def.party.count && def.party.count[0], 1) + (_num(def.party.count && def.party.count[1], 1) - _num(def.party.count && def.party.count[0], 1)) * frac(key, 'party')) : 0,
            animalCount: def.animals ? Math.round(_num(def.animals.count[0], 3) + (_num(def.animals.count[1], 5) - _num(def.animals.count[0], 3)) * frac(key, 'herd')) : 0,
            animal: def.animals ? pickOf(def.animals.species, 'beast') : null,
        };
    },
};
