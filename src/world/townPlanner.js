// ============================================================
// TOWN PLANNER — how a settlement lays itself out
// ============================================================
// A settlement grows along its roads, the way real ones do:
//
//   1. A winding high street crosses the map east–west and a road crosses it
//      north–south; where they meet is the market square. Both run on to the
//      map's edges as the roads in and out.
//   2. Lanes run beside the high street (more and longer the bigger the
//      place), each following the high street's bends with a wobble of its
//      own, and alleys join neighbouring lanes.
//   3. Buildings front the street: each stands on the north side of a lane
//      with its door on the lane (the sprites face south), shoulder to
//      shoulder in a capital, with gaps and front gardens in a village.
//      Landmarks (town hall, church, guildhall, inns…) take the square and the
//      high street nearest the centre; granaries, mills, barns and stables
//      go to the edge. Houses fill the rest: shops and townhouses in the
//      middle, row houses further out, cottages, farmhouses and hovels at
//      the fringe.
//   4. Behind the houses are back gardens (vegetable patches, fruit trees,
//      flower beds); beside the doors sit what the trade leaves about
//      (barrels by the tavern, an anvil and woodpile by the smithy, hay by
//      the stable). The square gets its fountain well, market stalls and,
//      in a city, lamp posts.
//   5. Round the town lie farmsteads and fields — wheat, vegetable patches,
//      plowed land, fenced pastures — and the forest thins to a clearing.
//
// Draws only from the rng it is handed (the map's own seeded stream).

import { CustomBuildings } from './customBuildings.js';
import { CustomObjects } from './customObjects.js';
import { TownProps, FIELD_W, FIELD_H } from './townProps.js';
import { LotBook } from './lotBook.js';
import { planChurchyard } from './churchyard.js';
import { Cultures } from './cultures.js';
import { SettlementWealth } from './settlementWealth.js';
import { TownEras } from './townEras.js';
import { TownWalls } from './townWalls.js';
import { DataLoader } from '../core/dataLoader.js';

/** How each size of settlement is laid out. */
export const PLAN = {
    village: { R: 24, mainW: 2, crossW: 2, laneW: 2, alleyW: 1, laneGap: [12, 15], lanes: 1, laneSpan: 0.7, gap: [2, 5], setback: [0, 1], plaza: [8, 5], stalls: 1, lamps: false, fields: 12, ring: 1.75, maxBuildings: 24 },
    town:    { R: 32, mainW: 3, crossW: 2, laneW: 2, alleyW: 1, laneGap: [10, 13], lanes: 3, laneSpan: 0.9, gap: [1, 3], setback: [0, 0], plaza: [12, 6], stalls: 3, lamps: false, fields: 12, ring: 1.6, maxBuildings: 55 },
    city:    { R: 42, mainW: 3, crossW: 3, laneW: 2, alleyW: 2, laneGap: [10, 12], lanes: 4, laneSpan: 0.95, gap: [0, 2], setback: [0, 0], plaza: [16, 8], stalls: 5, lamps: true, fields: 8, ring: 1.4, maxBuildings: 95 },
    capital: { R: 51, mainW: 4, crossW: 3, laneW: 2, alleyW: 2, laneGap: [10, 12], lanes: 5, laneSpan: 1.0, gap: [0, 1], setback: [0, 0], plaza: [20, 9], stalls: 7, lamps: true, fields: 6, ring: 1.25, maxBuildings: 140 },
};

/** House styles by distance from the centre (fraction of R), per size of place. */
const STYLE_MIX = {
    village: [
        [0.45, { cottage: 0.22, timbered: 0.14, whitewash: 0.14, villagehouse: 0.14, shop: 0.12, croft: 0.08, longhouse: 0.1, row: 0.06 }],
        [9, { cottage: 0.24, croft: 0.18, longhouse: 0.14, farmstead: 0.18, timbered: 0.1, whitewash: 0.06, hovel: 0.1 }],
    ],
    town: [
        [0.3, { shop: 0.35, townhouse: 0.25, row: 0.2, whitewash: 0.1, villagehouse: 0.1 }],
        [0.65, { row: 0.25, whitewash: 0.18, timbered: 0.14, townhouse: 0.14, villagehouse: 0.1, cottage: 0.1, shop: 0.09 }],
        [9, { cottage: 0.22, croft: 0.14, whitewash: 0.12, timbered: 0.14, longhouse: 0.08, farmstead: 0.15, hovel: 0.15 }],
    ],
    city: [
        [0.3, { townhouse: 0.35, shop: 0.35, grand: 0.15, row: 0.15 }],
        [0.65, { row: 0.35, townhouse: 0.3, whitewash: 0.12, shop: 0.1, grand: 0.08, timbered: 0.05 }],
        [9, { row: 0.25, cottage: 0.2, whitewash: 0.15, timbered: 0.15, croft: 0.1, hovel: 0.15 }],
    ],
    capital: [
        [0.3, { grand: 0.25, townhouse: 0.35, shop: 0.3, row: 0.1 }],
        [0.65, { townhouse: 0.35, row: 0.3, shop: 0.15, grand: 0.1, whitewash: 0.1 }],
        [9, { row: 0.3, cottage: 0.2, whitewash: 0.15, timbered: 0.15, hovel: 0.2 }],
    ],
};

/** Landmarks that belong out at the edge of town rather than its heart. */
const EDGE_TYPES = new Set(['granary', 'mill', 'barn', 'stable', 'farm', 'pasture', 'roadhouse']);
/** Landmarks that want the square itself. */
const SQUARE_TYPES = new Set(['town_hall', 'church', 'temple', 'guildhall', 'marketplace', 'bank', 'tavern', 'inn', 'hotel', 'manor', 'mint', 'castle']);

/** What lies about beside a building of each type (TownProps tags). */
const SIDE_TAGS = {
    tavern: 'tavern', inn: 'tavern', roadhouse: 'tavern', guest_house: 'house', hotel: 'grand',
    blacksmith: 'blacksmith', bakery: 'bakery', granary: 'granary', mill: 'granary', warehouse: 'warehouse',
    stable: 'stable', barn: 'farm', marketplace: 'stall', apothecary: 'garden', manor: 'grand', castle: 'grand',
};

function _shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
}

function _ri(rng, [a, b]) {
    return a + Math.floor(rng() * (b - a + 1));
}

function _pickWeighted(rng, mix) {
    const entries = Object.entries(mix);
    let roll = rng() * entries.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of entries) { roll -= w; if (roll <= 0) return k; }
    return entries[entries.length - 1][0];
}

/** A smooth wobble: two sines of random phase. */
function _wave(rng, amp, len) {
    const p1 = rng() * Math.PI * 2, p2 = rng() * Math.PI * 2;
    const a1 = amp * (0.6 + rng() * 0.4), a2 = amp * 0.4 * rng();
    const l1 = len * (0.8 + rng() * 0.4), l2 = len * 0.45;
    return x => a1 * Math.sin(x / l1 + p1) + a2 * Math.sin(x / l2 + p2);
}

/**
 * A size of place's plan as a culture lays it out (data/architecture.json `plan`):
 * its lane spacing, how close its houses stand, how far its lanes reach, the
 * size and shape of its square, how many stalls, and how big the place spreads.
 */
function _archPlan(base, ap, type) {
    const P = { ...base };
    if (Array.isArray(ap.laneGap)) P.laneGap = ap.laneGap;
    // A village always stands a little looser than a town of the same people
    const loose = type === 'village' ? 1 : 0;
    if (Array.isArray(ap.gap)) P.gap = [ap.gap[0] + loose, ap.gap[1] + loose];
    if (Array.isArray(ap.setback)) P.setback = ap.setback;
    if (Number.isFinite(ap.laneSpan)) P.laneSpan = Math.min(base.laneSpan, ap.laneSpan + (type === 'village' ? 0 : 0.1));
    if (Number.isFinite(ap.sizeScale)) P.R = Math.round(base.R * ap.sizeScale);
    const sq = ap.plaza || {};
    const [sw, sh] = Array.isArray(sq.scale) ? sq.scale : [1, 1];
    const kind = sq.kind || 'square';
    P.plaza = [Math.max(6, Math.round(base.plaza[0] * sw)), Math.max(kind === 'long' ? 5 : 4, Math.round(base.plaza[1] * sh))];
    if (Number.isFinite(sq.stalls)) P.stalls = Math.max(kind === 'green' ? 0 : 1, Math.round(base.stalls * sq.stalls));
    return P;
}

/** Which ring of town a distance from the centre (fraction of R) falls in, for a culture's house mix. */
function _ring(type, d) {
    if (type === 'village') return d <= 0.5 ? 'core' : d <= 0.85 ? 'mid' : 'edge';
    return d <= 0.35 ? 'core' : d <= 0.7 ? 'mid' : 'edge';
}

/** Do palms grow on this hex's land (data/innerMap.json palms.townTerrains)? No terrain known: yes. */
/** A ring one further out for a poor town (its middle built like a richer town's outskirts), one further in for a rich one. */
function _shiftRing(ring, tier) {
    const R = ['core', 'mid', 'edge'];
    const i = R.indexOf(ring);
    if (i < 0) return ring;
    return R[Math.max(0, Math.min(2, i + (tier === 'poor' ? 1 : tier === 'rich' ? -1 : 0)))];
}

function _palmsGrowIn(terrain) {
    if (!terrain) return true;
    const d = (DataLoader._gamedata && DataLoader._gamedata.innerMap && DataLoader._gamedata.innerMap.palms) || {};
    const hot = Array.isArray(d.townTerrains) ? d.townTerrains : ['desert', 'beach', 'island', 'savanna', 'tropical_rainforest'];
    return hot.includes(String(terrain).toLowerCase());
}

// The almshouse's ground: its widest design (data/buildingKit.json almshouse_*: 9 wide, 6 high
// with its porch) and a column of air either side
const ALMS_W = 9, ALMS_H = 6;
// (no further from the church's walls than this, in tiles across and down: else no ground is kept)
const MAX_ALMS_GAP = 10;
const ALMS_HOLY = new Set(['church', 'temple', 'chapel']);

/**
 * Keep the almshouse's ground by the church (world/townAlmshouse.js stands it there once
 * endowed): ALMS_W × ALMS_H (else 7 wide) fronting a street, as near the church's walls as there is
 * open ground — on the church's own row before one round the corner, no further than MAX_ALMS_GAP —
 * ties broken by a hash of the town. Its cells carry _reserved (nothing else stands there) and
 * _almsGround (its anchor "q,r"). Hashes only.
 * → { q, r, q0, q1, r0, r1 } (the anchor: its front row's middle) or null.
 */
export function planAlmsGround(tiles, W, H, placed, isRoad, settlement, lines) {
    const holy = (placed || []).filter(p => p && ['church', 'temple', 'chapel'].includes(p.type))
        .sort((a, b) => (a.type === 'church' ? 0 : 1) - (b.type === 'church' ? 0 : 1))[0];
    if (!holy) return null;
    const key = `${(settlement && (settlement.foundingName || settlement.name)) || ''}|${holy.left}`;
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    const clear = (q0, q1, r0, r1) => {
        for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) {
            if (q < 2 || r < 2 || q >= W - 2 || r >= H - 2) return false;
            const t = tiles[r][q];
            if (!t || t.isRoad || t.customBuilding || t.customBuildingPart || t.customObject || t.customObjectPart || t._reserved || t._lot || t._wet || t._townWall) return false;
            if (t.subTerrain && (t.subTerrain.passable === false || /water/.test(t.subTerrain.id || ''))) return false;
        }
        return true;
    };
    // Every spot along the town's streets near the church (its front on a street, as a house's), the
    // nearest to the church's walls first: on its own street beside it before one round the corner
    const top = holy.top != null ? holy.top : holy.front - 8;
    const gapTo = (q0, q1, r0, r1) => Math.max(0, Math.max(q0 - holy.right, holy.left - q1) - 1) + Math.max(0, Math.max(r0 - holy.front, top - r1) - 1);
    // (the long almshouse's ground, else the short one's: data/buildingKit.json almshouse_*_short, 7 wide)
    for (const w of [ALMS_W, ALMS_W - 2]) {
        const cands = [];
        for (const line of lines || []) {
            if (!line || line.kind === 'plaza') continue;
            for (let x = line.x0; x + w - 1 <= line.x1; x++) {
                let front = Infinity;
                for (let q = x; q <= x + w - 1; q++) front = Math.min(front, line.top(q));
                const r = front - 1, r0 = r - ALMS_H + 1;
                const g = gapTo(x, x + w - 1, r0, r);
                if (g > MAX_ALMS_GAP) continue;
                cands.push({ q0: x, q1: x + w - 1, r0, r, g: g + (r === holy.front ? 0 : 2) + (((h ^ (x * 2654435761)) >>> 0) % 97) / 1000 });
            }
        }
        cands.sort((a, b) => a.g - b.g);
        for (const c of cands) {
            if (!clear(c.q0 - 1, c.q1 + 1, c.r0, c.r)) continue;
            const mid = c.q0 + Math.floor(w / 2);
            if (!isRoad(mid, c.r + 1)) continue;
            const at = `${mid},${c.r}`;
            for (let y = c.r0; y <= c.r; y++) for (let x = c.q0; x <= c.q1; x++) { tiles[y][x]._reserved = true; tiles[y][x]._almsGround = at; }
            return { q: mid, r: c.r, q0: c.q0, q1: c.q1, r0: c.r0, r1: c.r, w };
        }
    }
    return null;
}

/**
 * May a planned building's upper storeys hang over tile t (index k = r * W + q)? Open ground, a
 * lane (not the high street, cross road or square: `wide`), another's upper storeys. Never water,
 * a wall, a crag, a lot or churchyard (_reserved), a prop, another building's ground floor.
 */
export function planOverOk(t, k, roads, wide) {
    if (!t || t._wet || t._sea || t._townWall || t._plaza || t._reserved || t._lot || t._grave || t.building) return false;
    if (t._cragTop !== undefined || (t.subTerrain && /water/.test(t.subTerrain.id || ''))) return false;
    if (t.customBuilding || (t.customBuildingPart && !t.customBuildingPart.over)) return false;
    if (t.customObject || t.customObjectPart) return false;
    if (t.isRoad) return !!(roads && roads.has(k)) && !(wide && wide.has(k));
    return !(t.subTerrain && t.subTerrain.passable === false);
}

export function planTown(tiles, settlement, rng, W, H, layoutIn = null, planOpts = {}) {
    // The culture's materials and house styles (world/cultures.js), when the world builds by culture
    const palette = (planOpts && planOpts.palette) || null;
    // How the culture builds its towns (data/architecture.json), for worlds made since terrainGen 4:
    // its own buildings, its house mix, and the shape of its streets, square and dressing
    const arch = (planOpts && planOpts.arch && planOpts.arch.culture) ? planOpts.arch : null;
    const AP = (arch && arch.plan) || {};
    const type = PLAN[settlement.type] ? settlement.type : 'village';
    const P0 = arch ? _archPlan(PLAN[type], AP, type) : PLAN[type];
    // A building stands only on its ground floor (world/customBuildings.js footprintOf), its
    // storeys over the yard behind and a row of the lane at its back (fitsBuilding): a town's
    // blocks between its lanes need be no deeper than its houses, so its lanes run closer and
    // there are more of them — more street to build along. A village keeps its loose crofts.
    // (worlds since terrainGen 4, planOpts.packed: an older world's towns keep the plan they had)
    const packed = !!(planOpts && planOpts.packed);
    // (a city or a capital the closest: a town keeps a yard more behind its houses)
    const closer = type === 'town' ? 1 : 2;
    const P = type === 'village' || !packed ? P0
        : { ...P0, laneGap: [Math.max(10 - closer, P0.laneGap[0] - closer), Math.max(11 - closer, P0.laneGap[1] - closer)], lanes: P0.lanes + 1 };
    const cx = Math.floor(W / 2) + Math.round((rng() - 0.5) * 4);
    const cy = Math.floor(H / 2) + Math.round((rng() - 0.5) * 4);
    const R = Math.min(P.R, Math.floor(Math.min(W, H) / 2) - 6);

    // The settlement's outline: a circle with a ragged edge
    const edgeWave = _wave(rng, 0.12, 0.7);
    const reach = (q, r) => {
        const dx = q - cx, dy = (r - cy) * 1.08;
        const d = Math.sqrt(dx * dx + dy * dy);
        return d / (R * (1 + edgeWave(Math.atan2(dy, dx) * 3)));
    };

    // Streets in a town are paved; a village keeps its dirt tracks. A culture paves with
    // its own stone, or not at all (streets: null). The street sheet holds each surface as
    // a block of BLOCK x BLOCK cells (structure/Floor/streets_modern.png: 2x2, painted at
    // 128px a cell), and a tile takes the cell its position picks, so the pattern runs on
    // across the street instead of repeating every tile.
    const FLOORS = (arch && arch.streetSheet) || 'assets/lpc/Structure/Floor/streets_modern.png';
    const BLOCK = arch && arch.streetSheet ? (arch.streetBlock || 1) : 2;
    // The town's era (world/townEras.js, worlds since terrainGen 8): how far out its masons have
    // paved each kind of street (0..1 of the town, from the square out), and the high street a
    // people without paving of its own lays at last. No era: every street paved, as it always was
    const eraLook = (arch && planOpts && planOpts.era) || null;
    const late = eraLook && !AP.streets && eraLook.lateStreets ? eraLook.lateStreets : null;
    const PAVE = (arch && AP.streets) ? { main: AP.streets.main, lane: AP.streets.lane, plaza: AP.streets.plaza }
        : late ? { main: late.main, lane: null, plaza: late.plaza || late.main } : { main: [0, 0], lane: [0, 4], plaza: [14, 2] };
    const paved = type !== 'village' && !(arch && !AP.streets && !late);
    const paveReach = kind => { const f = eraLook ? (eraLook.pave && eraLook.pave[kind]) || 0 : 1; return f > 0 ? 1.08 * f : -1; };

    const roadTiles = [];
    const roadSet = new Set();
    const wideSet = new Set();
    // `ref` is the cell whose distance decides paving, so a street's cobbles end square across it
    const addRoad = (q, r, kind = 'lane', ref = null) => {
        if (q < 0 || r < 0 || q >= W || r >= H) return;
        const k = r * W + q;
        const t = tiles[r][q];
        if (paved && kind && PAVE[kind] && reach(ref ? ref[0] : q, ref ? ref[1] : r) <= paveReach(kind) && (!t.paving || kind === 'plaza' || (kind === 'main' && t._pave !== 'plaza'))) {
            const [c, rr] = PAVE[kind];
            t.paving = { sheetPath: FLOORS, sx: (c + q % BLOCK) * 32, sy: (rr + r % BLOCK) * 32 };
            t._pave = kind;
        }
        // (the high street, the cross road and the square: no house's upper storeys hang over them)
        if (kind === 'main' || kind === 'plaza') wideSet.add(k);
        if (roadSet.has(k)) return;
        roadSet.add(k);
        roadTiles.push({ q, r });
        t.isRoad = true;
        t.subTerrain.passable = true;
        t.baseTerrain = 'dirt';
        t.subTerrain.id = 'dirt';
        t.subTerrain.name = 'Road';
        t.subTerrain.color = '#8b7355';
    };
    const isRoad = (q, r) => q >= 0 && r >= 0 && q < W && r < H && roadSet.has(r * W + q);

    /**
     * Offsets for a road along an axis of length n: dead straight through the
     * town (where inTown(i) holds), wandering a step at a time beyond it.
     */
    const meander = (n, inTown) => {
        const off = new Array(n).fill(0);
        let first = -1, last = -1;
        for (let i = 0; i < n; i++) if (inTown(i)) { if (first < 0) first = i; last = i; }
        if (first < 0) { first = last = Math.floor(n / 2); }
        for (const [from, step, end] of [[last + 1, 1, n], [first - 1, -1, -1]]) {
            // Straight on for a stretch past the last cobbles before the road starts to wander
            let o = 0, run = _ri(rng, [9, 14]);
            for (let i = from; i !== end; i += step) {
                if (--run <= 0) { o = Math.max(-6, Math.min(6, o + (rng() < 0.5 ? -1 : 1))); run = _ri(rng, [5, 10]); }
                off[i] = o;
            }
        }
        return off;
    };
    // Lay a road through a list of centre cells, filling any step so it never breaks
    const layAlong = (cells, width, kind, horizontal) => {
        let prev = null;
        for (const [a, b] of cells) {
            const from = prev == null ? b : Math.min(prev, b), to = prev == null ? b : Math.max(prev, b);
            for (let v = from; v <= to; v++) {
                for (let k = 0; k < width; k++) {
                    if (horizontal) addRoad(a, v + k, kind, [a, b]); else addRoad(v + k, a, kind, [b, a]);
                }
            }
            prev = b;
        }
    };

    // ── 1. High street (east–west) and the cross road (north–south) ──
    const hsOff = meander(W, x => reach(x, cy) <= 1.1);
    // A culture of winding streets bends its high street through town too (straight by the square)
    const wind = arch ? Math.max(0, AP.wind || 0) : 0;
    const hsWave = wind ? _wave(rng, wind * 0.6, 7) : null;
    const hsBend = x => (hsWave ? Math.round(hsWave(x) * Math.min(1, Math.max(0, Math.abs(x - cx) - P.plaza[0] / 2 - 2) / 8)) : 0);
    const hsAt = x => cy + hsOff[Math.max(0, Math.min(W - 1, x))] + hsBend(x);
    layAlong(Array.from({ length: W }, (_, x) => [x, hsAt(x)]), P.mainW, 'main', true);
    const crOff = meander(H, y => reach(cx, y) <= 1.1);
    const crAt = y => cx + crOff[Math.max(0, Math.min(H - 1, y))];
    layAlong(Array.from({ length: H }, (_, y) => [y, crAt(y)]), P.crossW, 'main', false);

    // ── 2. The market square: north of the high street, about the crossing ──
    // (a culture's may be a village green ringed by a path, or a long market strip along the high street)
    const plazaKind = (arch && AP.plaza && AP.plaza.kind) || 'square';
    const [pw, ph] = P.plaza;
    const pq0 = cx - Math.floor(pw / 2);
    const plazaBottom = cy;
    const plazaTop = plazaBottom - ph;
    for (let r = plazaTop; r < plazaBottom; r++) for (let q = pq0; q < pq0 + pw; q++) {
        const rim = r === plazaTop || q === pq0 || q === pq0 + pw - 1;
        if (plazaKind !== 'green' || rim) addRoad(q, r, 'plaza');
        else { tiles[r][q]._townCleared = true; tiles[r][q]._reserved = true; }
        tiles[r][q]._plaza = true;
    }

    // ── 3. Lanes beside the high street, and alleys between them ──
    // A line is somewhere buildings can front: `top(x)` is its first road row at column x.
    const lines = [];
    lines.push({ kind: 'high', x0: 1, x1: W - 2, top: x => hsAt(x), bottom: x => hsAt(x) + P.mainW - 1 });
    lines.push({ kind: 'plaza', x0: pq0, x1: pq0 + pw - 1, top: () => plazaTop, bottom: () => plazaTop });
    const laneRows = [{ y0: 0, top: () => cy, bottom: () => cy + P.mainW - 1, x0: 0, x1: W - 1 }];
    for (const dir of [-1, 1]) {
        let off = 0;
        for (let i = 0; i < P.lanes; i++) {
            let gap = _ri(rng, P.laneGap);
            // North of the square the first gap must clear the square and the landmarks facing it
            if (dir < 0 && i === 0) gap = Math.max(gap, ph + 10 + P.laneW + (wind ? wind + 1 : 0));
            off = dir < 0 ? off - gap : (i === 0 ? P.mainW - 1 + gap : off + gap);
            const y = cy + off;
            const frac = off / (R * 1.02);
            if (Math.abs(frac) >= 0.92) break;
            const half = R * Math.sqrt(1 - frac * frac) * P.laneSpan * (0.8 + rng() * 0.2);
            if (half < 8) break;
            const x0 = Math.max(2, Math.round(cx - half + (rng() - 0.5) * 6));
            const x1 = Math.min(W - 3, Math.round(cx + half + (rng() - 0.5) * 6));
            // A winding lane bends a step at a time with its own wobble; a straight one runs true
            const lw = wind ? _wave(rng, wind, 5 + rng() * 4) : null;
            const ly = lw ? (x => y + Math.round(lw(x))) : (() => y);
            if (lw) layAlong(Array.from({ length: x1 - x0 + 1 }, (_, i) => [x0 + i, ly(x0 + i)]), P.laneW, 'lane', true);
            else for (let x = x0; x <= x1; x++) for (let k = 0; k < P.laneW; k++) addRoad(x, y + k, 'lane', [x, y]);
            const lane = { kind: 'lane', x0, x1, top: lw ? ly : () => y, bottom: lw ? (x => ly(x) + P.laneW - 1) : () => y + P.laneW - 1 };
            lines.push(lane);
            laneRows.push({ y0: off, top: lane.top, bottom: lane.bottom, x0, x1 });
        }
    }
    // Alleys join each lane to its neighbour nearer the high street (and lane ends to the cross road side)
    laneRows.sort((a, b) => a.y0 - b.y0);
    for (let i = 0; i + 1 < laneRows.length; i++) {
        const a = laneRows[i], b = laneRows[i + 1];
        const lo = Math.max(a.x0, b.x0) + 3, hi = Math.min(a.x1, b.x1) - 3;
        if (hi <= lo) continue;
        const step = (arch && AP.alleyStep) || [14, 24];
        for (let x = lo + _ri(rng, [2, 10]); x < hi; x += _ri(rng, step)) {
            if (Math.abs(x - cx) < 6) continue;
            if (x >= pq0 - 2 && x <= pq0 + pw + 1 && (a.y0 === 0 || b.y0 === 0)) continue;
            for (let y = a.bottom(x) + 1; y < b.top(x); y++) for (let k = 0; k < P.alleyW; k++) addRoad(x + k, y, 'lane');
        }
    }

    // ── 4. Buildings ──
    const placed = [];
    let count = 0;

    /**
     * Can `def` stand with its anchor at (q, r)? Only its ground storey (world/customBuildings.js
     * footprintOf) wants clear ground: its upper storeys and roof (meta `walkBehind`) may hang over
     * a back garden, a yard, the near row of the lane behind, or another's upper storeys — never
     * the map's edge, water, a wall, the square, the high street or cross road, a lot or a churchyard
     * (_reserved), something standing there, or another's ground floor (planOverOk).
     */
    const fitsBuilding = (def, q, r) => {
        let lane = null;
        for (const m of def.meta || []) {
            const fq = q + m.q, fr = r + m.r;
            if (fq < 1 || fr < 1 || fq >= W - 1 || fr >= H - 1) return false;
            const t = tiles[fr][fq];
            if (m.walkBehind && packed) {
                if (!planOverOk(t, fr * W + fq, roadSet, wideSet)) return false;
                // (over a lane, a row of it at most: the lane stays a lane, the doors across it clear)
                if (t.isRoad) {
                    lane = lane || new Map();
                    const n = (lane.get(fq) || 0) + 1;
                    if (n > 1) return false;
                    lane.set(fq, n);
                }
                continue;
            }
            if (t.isRoad || t.customBuilding || t.customBuildingPart || t.customObject || t.customObjectPart || t._reserved) return false;
        }
        return true;
    };
    const putBuilding = (def, q, r) => {
        tiles[r][q].customBuilding = { defId: def.id };
        for (const m of def.meta || []) {
            const t = tiles[r + m.r][q + m.q];
            // (over another's upper storeys, theirs it stays, as on a lot: world/innerMap/lots.js)
            if (m.walkBehind && t.customBuildingPart) continue;
            if (m.q !== 0 || m.r !== 0) t.customBuildingPart = m.walkBehind ? { anchorQ: q, anchorR: r, over: true } : { anchorQ: q, anchorR: r };
            if (m.door) {
                t._doorMarker = { anchorQ: q, anchorR: r, defId: def.id };
                t.subTerrain.passable = true;
            } else if (m.impassable) {
                t.subTerrain.passable = false;
            }
        }
    };
    const doorOf = def => (def.meta || []).find(m => m.door) || { q: 0, r: 0 };

    /**
     * Try to stand `def` on `line` with its left edge at column x.
     * Returns the placement or null.
     */
    const tryOnLine = (def, line, x, setback = 0) => {
        const b = def.bounds;
        const left = x, right = x + (b.maxCol - b.minCol);
        if (left < line.x0 || right > line.x1) return null;
        let front = Infinity;
        for (let c = left; c <= right; c++) front = Math.min(front, line.top(c));
        const q = left - b.minCol;
        const door = doorOf(def);
        const r = front - 1 - setback;
        if (!fitsBuilding(def, q, r)) return null;
        // Built as the town's wealth there allows (the same footprint: it fits where its building fits)
        def = tierDef(def, q + door.q, r);
        // The door must open onto the lane, or onto a short path down to it
        const path = [];
        let y = r + door.r + 1;
        while (y < H && !isRoad(q + door.q, y)) {
            const dt = tiles[y][q + door.q];
            if (dt.customBuilding || dt.customBuildingPart || dt.customObject || dt.customObjectPart) return null;
            path.push(y);
            if (path.length > setback + 2) return null;
            y++;
        }
        if (y >= H) return null;
        putBuilding(def, q, r);
        // (how worn it stands: its era's weather, world/townEras.js; drawn by ui/innerMapLayers/objectsBuildings.js)
        if (eraLook && def.culture) {
            const bs = eraLook.building(q + door.q, r);
            // (a house left empty by those who moved away stands weathered and dark; landmarks keep their era's wear)
            const house = ['house', 'farm'].includes(def.buildingType || 'house');
            const wear = house ? bs.wear : (bs.base != null ? bs.base : bs.wear);
            if (wear) tiles[r][q].customBuilding.wear = wear;
            if (house && bs.vacant) tiles[r][q].customBuilding.vacant = true;
            // (a Guild Age church, temple, guildhall or town hall: a belltower over its roof)
            if (eraLook.spireStyle && eraLook.spires.includes(def.buildingType)) tiles[r][q].customBuilding.spire = TownEras.spireStyle(arch.culture, def.wall) || eraLook.spireStyle;
        }
        for (const py of path) addRoad(q + door.q, py);
        const rec = { def, q, r, left, right, front: r, top: r + b.minRow, type: def.buildingType || 'house', style: def.style || 'row', line };
        placed.push(rec);
        count++;
        return rec;
    };

    // What the town can afford to build with (world/settlementWealth.js): a culture's building
    // stands as its tier (poor, middling, rich) builds it, by the town's wealth, its ring of town
    // (the core richer, the edge poorer), a landmark richer than a house, and a hash of its place.
    // Hashes only: no draw on the plan's dice, so the plan stands where it stood.
    const wealth = arch && planOpts && Number.isFinite(planOpts.wealth) ? planOpts.wealth : null;
    const placeKey = `${settlement.q},${settlement.r}`;
    const tierDef = (def, q, r) => {
        if (wealth == null || !def || !def.culture || typeof CustomBuildings.tierVariant !== 'function') return def;
        const landmark = !['house', 'farm'].includes(def.buildingType || 'house');
        let tier = SettlementWealth.buildingTier(wealth, { ring: _ring(type, reach(q, r)), landmark, key: `${placeKey}:${q},${r}` });
        // (and no grander than the age it was last built in could raise: world/townEras.js)
        if (eraLook) tier = TownEras.capTier(tier, eraLook.building(q, r).tierCap);
        return CustomBuildings.tierVariant(def, tier);
    };

    // A culture's own buildings of a type (data/architecture.json); else the common ones, its materials first
    const ownOfType = t => (arch ? CustomBuildings.getByCulture(arch.culture, t).filter(d => d.meta && d.bounds) : []);
    const byPaletteFit = arr => arr.map((d, i) => [d, i]).sort((a, b) => Cultures.fit(palette, b[0]) - Cultures.fit(palette, a[0]) || a[1] - b[1]).map(x => x[0]);
    const defsOfType = t => {
        const own = ownOfType(t);
        if (own.length) return _shuffle([...own], rng);
        const common = _shuffle(CustomBuildings.getByType(t).filter(d => d.meta && d.bounds), rng);
        return arch && palette ? byPaletteFit(common) : common;
    };
    const ownHouses = ownOfType('house');
    // (never a suburb's lean-to or shack: world/customBuildings.js isShack)
    const houses = ownHouses.length ? ownHouses : CustomBuildings.getByType('house').filter(d => d.meta && d.bounds && !d._procedural && !CustomBuildings.isShack(d));
    const byStyle = {};
    for (const d of houses) (byStyle[d.style || 'row'] = byStyle[d.style || 'row'] || []).push(d);

    // 4a. Landmarks: the square and the high street near the centre; edge trades out at the edge
    const layout = layoutIn || { required: [], optional: [], maxBuildings: P.maxBuildings };
    const required = [...(layout.required || [])];
    const optional = _shuffle([...(layout.optional || [])].filter(t => t !== 'house'), rng);
    const order = t => (t === 'castle' ? -1 : t === 'town_hall' ? 0 : SQUARE_TYPES.has(t) ? 1 : EDGE_TYPES.has(t) ? 3 : 2);
    required.sort((a, b) => order(a) - order(b));
    const landmarkTypes = [...required, ...optional.slice(0, Math.max(0, Math.round(optional.length * 0.6)))];
    const frontLines = lines.filter(l => l.kind !== 'plaza');
    const plazaLine = lines.find(l => l.kind === 'plaza');
    // (a town, city or capital packed on its ground floors keeps ground by its church for an almshouse: 4a⅓)
    const wantAlms = packed && type !== 'village' && !(planOpts && planOpts.almsGround === false);
    tiles._almsGround = null;
    for (const t of landmarkTypes) {
        if (count >= P.maxBuildings) break;
        const defs = defsOfType(t);
        if (!defs.length) continue;
        const wantEdge = EDGE_TYPES.has(t);
        // Candidate spots: (line, x) scored by how well the distance suits the building
        const spots = [];
        const pool = SQUARE_TYPES.has(t) ? [plazaLine, ...frontLines] : frontLines;
        for (const line of pool) {
            for (let x = line.x0; x <= line.x1; x++) {
                const d = Math.abs(x - cx) / R + Math.abs(line.top(x) - cy) / R;
                if (reach(x, line.top(x)) > 1.05 && !wantEdge) continue;
                let score = wantEdge ? Math.abs(d - 0.85) : d;
                if (line.kind === 'plaza') score -= 1;
                else if (line.kind === 'high') score -= 0.15;
                spots.push({ line, x, score: score + rng() * 0.08 });
            }
        }
        spots.sort((a, b) => a.score - b.score);
        let done = false;
        for (const s of spots.slice(0, 400)) {
            for (const def of defs) {
                if (tryOnLine(def, s.line, s.x, 0)) { done = true; break; }
            }
            if (done) break;
        }
        // (the almshouse's ground by the church, kept before the landmarks after it crowd round: 4a⅓)
        if (done && wantAlms && !tiles._almsGround && ALMS_HOLY.has(t)) tiles._almsGround = planAlmsGround(tiles, W, H, placed, isRoad, settlement, frontLines);
    }

    // 4a¼. The churchyard: beside the church or temple, or on a village's edge (world/churchyard.js);
    // its graves are the town's dead, stood on entering (world/innerMap/graves.js). Draws no rng.
    // Worlds made since terrainGen 5 (planOpts.churchyard): an older save's towns keep their plan.
    tiles._graveyard = planOpts && planOpts.churchyard ? planChurchyard({ tiles, W, H, type, settlement, placed, frontLines, reach, isRoad }) : null;

    // 4a⅓. The almshouse's ground: a town, city or capital packed on its ground floors keeps a plot
    // on the church's street, beside it, for the almshouse its poor may one day be given
    // (world/townAlmshouse.js stands it there); open ground till then. Draws no rng.
    // (kept as soon as the church stands, before the other landmarks crowd round it: above)
    if (wantAlms && !tiles._almsGround) tiles._almsGround = planAlmsGround(tiles, W, H, placed, isRoad, settlement, frontLines);

    // 4a½. Building lots: empty ground set aside along the streets, for sale to anyone (world/lotBook.js).
    // Many in a village, few in a city. Each fronts its street; tiles carry _lot = its id.
    const lots = [];
    {
        const want = LotBook.lotIds(type).length;
        const wR = LotBook.byType('width', type) || [6, 8];
        const dR = LotBook.byType('depth', type) || [5, 6];
        const clear = (q0, q1, r0, r1) => {
            for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) {
                if (q < 2 || r < 2 || q >= W - 2 || r >= H - 2) return false;
                const t = tiles[r][q];
                if (t.isRoad || t.customBuilding || t.customBuildingPart || t.customObject || t.customObjectPart || t._reserved || t._lot) return false;
            }
            return true;
        };
        // A lot fronts a street from either side (its gate on the street); a village's reach its outskirts too
        const outer = type === 'village' ? 1.15 : 0.98;
        const cands = [];
        for (const line of frontLines) {
            for (let x = line.x0; x <= line.x1; x++) {
                const d = reach(x, line.top(x));
                if (d > outer || d < 0.15) continue;
                cands.push({ line, x, side: -1, score: rng() });
                cands.push({ line, x, side: 1, score: rng() });
            }
        }
        cands.sort((a, b) => a.score - b.score);
        for (const c of cands) {
            if (lots.length >= want) break;
            const w = _ri(rng, wR), dpt = _ri(rng, dR);
            const q0 = c.x, q1 = c.x + w - 1;
            if (q1 > c.line.x1) continue;
            let r0, r1, gateR;
            if (c.side < 0) {
                // North of the street, its front row on the street
                let front = Infinity;
                for (let q = q0; q <= q1; q++) front = Math.min(front, c.line.top(q));
                r1 = front - 1; r0 = r1 - dpt + 1; gateR = r1 + 1;
            } else {
                // South of the street, its back to the fields
                let back = -Infinity;
                for (let q = q0; q <= q1; q++) back = Math.max(back, c.line.bottom(q));
                r0 = back + 1; r1 = r0 + dpt - 1; gateR = r0 - 1;
            }
            // A tile's breathing room either side, so a lot never butts on a wall
            if (!clear(q0 - 1, q1 + 1, r0, r1)) continue;
            // Its gate (the middle of its front) on the street
            const mid = Math.floor((q0 + q1) / 2);
            if (!isRoad(mid, gateR)) continue;
            const id = `lot${lots.length}`;
            for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) {
                const t = tiles[r][q];
                t._lot = id;
                t._reserved = true;
                t._townCleared = true;
            }
            lots.push({ id, q0, q1, r0, r1, w, h: dpt, gate: c.side < 0 ? 'south' : 'north' });
        }
    }

    // 4b. Houses fill the frontages
    const styleFor = (x, y) => {
        const d = reach(x, y);
        // A culture's own mix of its own house styles, by ring of town
        if (arch && arch.mix && ownHouses.length) {
            // (in worlds since terrainGen 7 a poor town builds as a richer one's outskirts, a rich one as its core)
            let ring = planOpts && planOpts.wealthMix && wealth != null ? _shiftRing(_ring(type, d), SettlementWealth.tierOf(wealth)) : _ring(type, d);
            // (in the Hearth Age every house is a hut, croft or longhouse: its era's ring)
            if (eraLook && eraLook.mixRing && arch.mix[eraLook.mixRing]) ring = eraLook.mixRing;
            const mix = arch.mix[ring] || arch.mix.mid || {};
            if (Object.keys(mix).length) return _pickWeighted(rng, mix);
        }
        for (const [lim, mix] of STYLE_MIX[type]) {
            if (d > lim) continue;
            if (!palette || !palette.styles) return _pickWeighted(rng, mix);
            const biased = {};
            for (const [k, w] of Object.entries(mix)) biased[k] = w * (palette.styles[k] == null ? 1 : palette.styles[k]);
            return _pickWeighted(rng, biased);
        }
        return 'cottage';
    };
    // The style wanted first, then anything low enough to fit under the lane behind
    const lowHouses = houses.filter(d => d.bounds.maxRow - d.bounds.minRow <= 7 && d.style !== 'farmstead');
    const houseFor = (style) => {
        const list = byStyle[style] && byStyle[style].length ? byStyle[style] : (byStyle.row || (ownHouses.length ? ownHouses.filter(d => d.style !== 'farmstead') : houses));
        // (the culture's own materials first: a stable sort keeps the shuffle's order among equals)
        const byFit = (arr) => (palette && !ownHouses.length ? byPaletteFit(arr) : arr);
        return [...byFit(_shuffle([...list], rng)).slice(0, 8), ...byFit(_shuffle([...lowHouses], rng)).slice(0, 6)];
    };
    // A town's, city's or capital's share of tenements and row-house terraces (data/townHousing.json
    // mix for its size: what it is founded with — never its later rebuilding, world/townRebuilds.js,
    // so the plan stays as it was laid), off its edge, from the Age of Timber on: tall, standing only on
    // their ground floor, their storeys over the yards behind (fitsBuilding). Low timbered tenements
    // before the Age of Stone, the tall stone ones in it and after.
    const denseMix = (() => {
        if (type === 'village' || !packed || planOpts.dense === false) return null;
        const eraIdx = eraLook && Number.isFinite(eraLook.eraIdx) ? eraLook.eraIdx : (type === 'town' ? 1 : 2);
        if (eraIdx < 1) return null;
        const th = DataLoader._gamedata && DataLoader._gamedata.townHousing;
        const mix = th && th.mix && th.mix[type];
        if (!mix) return null;
        const ten = Math.max(0, (+mix.tenement || 0) + (+mix.lodging || 0));
        const row = Math.max(0, (+mix.row || 0) * 0.6);
        const ok = d => d && d.meta && d.bounds && d.bounds.maxRow <= 0;
        const tens = CustomBuildings.getByType('tenement').filter(ok);
        const low = tens.filter(d => /_low_/.test(d.id)), tall = tens.filter(d => !/_low_/.test(d.id));
        const tallPool = eraIdx >= 2 ? tall : [];
        const rows = CustomBuildings.getByType('rowhouse').filter(ok);
        if ((!ten || !(tallPool.length + low.length)) && (!row || !rows.length)) return null;
        return { ten: tallPool.length + low.length ? ten : 0, row: rows.length ? row : 0, tall: tallPool, low, rows };
    })();
    // (each tried tallest first, then lower, where the lane behind leaves less room: a tall
    // tenement, a low one, a terrace)
    const denseFor = d => {
        if (!denseMix || d > 0.85) return [];
        const u = rng();
        const some = (arr, n) => _shuffle([...arr], rng).slice(0, n);
        if (u < denseMix.ten) return [...some(denseMix.tall, 2), ...some(denseMix.low, 2), ...some(denseMix.rows, 2)];
        if (u < denseMix.ten + denseMix.row) return some(denseMix.rows, 4);
        return [];
    };
    for (const line of [plazaLine, ..._shuffle([...frontLines], rng)]) {
        let x = line.x0;
        // One building line per street: every front stands the same distance back
        const setback = line.kind === 'lane' ? _ri(rng, P.setback) : 0;
        // No two of the same design on one street, if there's any choice
        const usedHere = new Set();
        while (x <= line.x1 && count < P.maxBuildings) {
            const y = line.top(x);
            const d = reach(x, y);
            if (d > 1.0) { x++; continue; }
            let rec = null;
            const choices = [...denseFor(d), ...houseFor(styleFor(x, y))];
            for (const def of [...choices.filter(d => !usedHere.has(d.id)), ...choices.filter(d => usedHere.has(d.id))]) {
                rec = tryOnLine(def, line, x, setback);
                if (rec) { usedHere.add(def.id); break; }
            }
            // (shoulder to shoulder in the heart of a town, as tall houses on their own ground stand:
            // a step closer than at its edge; the alleys and the yards behind are left as they were)
            const gap = packed && type !== 'village' && d < 0.65 ? [Math.max(0, P.gap[0] - 1), Math.max(0, P.gap[1] - 1)] : P.gap;
            x = rec ? rec.right + 1 + _ri(rng, gap) : x + 1;
        }
    }

    // ── 5. Dressing: what stands by the doors, back gardens, the square ──
    const propDef = id => CustomObjects.getDef(id);
    // Palms only where palms grow: a desert culture's town in a forest keeps its oaks and pines
    // (data/innerMap.json palms.townTerrains). An out-of-climate palm is passed over in place,
    // drawing the same dice, so the rest of the plan doesn't move for it.
    const palmsGrow = _palmsGrowIn(planOpts && planOpts.terrain);
    const outOfClimate = id => { const d = propDef(id); return !palmsGrow && !!(d && (d.palm || (Array.isArray(d.tags) && d.tags.includes('palm')))); };
    const pickTag = tag => { const ids = TownProps.idsWithTag(tag); return ids.length ? ids[Math.floor(rng() * ids.length)] : null; };
    const putProp = (id, q, r, opts) => { const d = propDef(id); return !!d && TownProps.place(tiles, d, q, r, opts); };
    // Nothing set down on a doorstep: no cell of it in the two rows below a door, nor a tile to either side
    const blocksDoor = (id, q, r) => {
        const d = propDef(id);
        if (!d) return false;
        for (const m of [...(d.meta || []), ...(d.tiles || [])]) {
            const fq = q + m.localCol, fr = r + m.localRow;
            for (let dr = 1; dr <= 2; dr++) for (let dq = -1; dq <= 1; dq++) {
                const t = tiles[fr - dr] && tiles[fr - dr][fq + dq];
                if (t && t._doorMarker) return true;
            }
        }
        return false;
    };
    // a fruit tree in the back garden (the drawn trees, world/townProps.js)
    const fruitTrees = ['tp_tree_apple', 'tp_tree_pear', 'tp_tree_cherry'].map(propDef).filter(Boolean);

    // One-tile props that stand flush against a wall (a barrel, a woodpile, crates, a flower box)
    const wallProps = tag => TownProps.idsWithTag(tag).filter(id => {
        const d = propDef(id);
        return d && d.bounds.maxCol === d.bounds.minCol && !(d.tags || []).includes('garden');
    });
    for (const b of placed) {
        const tag = b.style === 'shop' ? 'shop' : b.style === 'grand' ? 'grand' : b.style === 'farmstead' ? 'farm' : (SIDE_TAGS[b.type] || 'house');
        const landmark = b.type !== 'house';
        const pool = wallProps(tag).length ? wallProps(tag) : wallProps('house');
        // Against the wall beside the front, on one flank or both
        for (const side of [-1, 1]) {
            if (!pool.length || rng() > (landmark ? 0.7 : b.style === 'shop' ? 0.4 : 0.15)) continue;
            putProp(pool[Math.floor(rng() * pool.length)], side < 0 ? b.left - 1 : b.right + 1, b.front);
        }
        // A cottage set back from the lane has a flower bed either side of its path
        const door = doorOf(b.def);
        const pathCell = tiles[b.front + 1] && tiles[b.front + 1][b.q + door.q];
        if (pathCell && pathCell.isRoad && b.line.kind === 'lane' && b.front + 1 < b.line.top(b.q + door.q)) {
            const beds = TownProps.idsWithTag('garden').filter(id => /bush/.test(id));
            for (const dq of [-1, 1]) if (beds.length) putProp(beds[Math.floor(rng() * beds.length)], b.q + door.q + dq, b.front + 1);
        }
        // Back garden: one thing, a row clear of the house — a fruit tree or a vegetable patch
        let depth = 0;
        while (depth < 7 && b.top - 1 - depth > 0 && !isRoad(b.left + 1, b.top - 1 - depth) && !tiles[b.top - 1 - depth][b.left + 1].customBuildingPart) depth++;
        const w = b.right - b.left + 1;
        if (depth >= 3 && rng() < 0.85) {
            const fh = Math.min(depth - 2, 3);
            const fw = Math.min(w - 1, FIELD_W[FIELD_W.length - 1]);
            if (depth >= 5 && rng() < 0.4 && fruitTrees.length && w >= 3) {
                TownProps.place(tiles, fruitTrees[(b.left + b.top) % fruitTrees.length],b.left + Math.floor(w / 2), b.top - 2);
            } else if (fh >= 2 && FIELD_W.includes(fw)) {
                const def = propDef(TownProps.fieldId(rng() < 0.75 ? 'veg' : 'greens', fw, fh));
                if (def) TownProps.place(tiles, def, b.left, b.top - 2);
            } else {
                // Too shallow for a patch: a hedge of flowering bushes along the back
                const beds = TownProps.idsWithTag('garden').filter(id => /bush/.test(id));
                const bush = beds[Math.floor(rng() * beds.length)];
                for (let q = b.left; q <= b.right; q++) putProp(bush, q, b.top - 2);
            }
        }
    }

    // The square: a fountain well in the middle (a culture's own centre piece), stalls round it, lamps at the corners
    // (since terrainGen 7 a poor place's square has a well for its fountain or pool, and no columns
    // or planters at its corners; a green's oak or a rune-stone stays)
    const fine = id => /fountain|pool|column|obelisk|statue|planter/.test(String(id || ''));
    const poorSquare = !!(arch && planOpts && planOpts.wealthMix && wealth != null && SettlementWealth.tierOf(wealth) === 'poor' && propDef('tp_well'));
    const SQ0 = (arch && AP.plaza) || {};
    const SQ = poorSquare ? { ...SQ0, centre: fine(SQ0.centre || 'tp_fountain') ? 'tp_well' : SQ0.centre, corners: (SQ0.corners || []).filter(id => !fine(id)) } : SQ0;
    const centreDef = propDef(SQ.centre || 'tp_fountain');
    const cw = centreDef ? centreDef.bounds.maxCol - centreDef.bounds.minCol + 1 : 2;
    const pcx = arch ? pq0 + Math.floor((pw - cw) / 2) : pq0 + Math.floor(pw / 2) - 1;
    const pcy = arch && plazaKind === 'long' ? plazaBottom - 2 : plazaTop + Math.floor(ph / 2) + 1;
    // (the green's turf is held back from the houses: what stands on it may go there)
    const opts = arch ? { onRoad: true, ignoreReserved: true } : { onRoad: true };
    putProp(arch ? (SQ.centre || 'tp_fountain') : 'tp_fountain', pcx, pcy, opts);
    // Its corner pieces (columns, rune-stones, planters, a tent), a tile in from each corner
    if (arch && Array.isArray(SQ.corners) && SQ.corners.length) {
        const corners = [[pq0, plazaTop + 2], [pq0 + pw - 1, plazaTop + 2], [pq0, plazaBottom - 1], [pq0 + pw - 1, plazaBottom - 1]];
        corners.forEach(([q, r], i) => {
            const id = SQ.corners[i % SQ.corners.length];
            if (outOfClimate(id)) return;
            const d = propDef(id);
            const w = d ? d.bounds.maxCol - d.bounds.minCol + 1 : 1;
            const at = i % 2 ? q - w + 1 : q;
            if (!blocksDoor(id, at, r)) putProp(id, at, r, opts);
        });
    }
    // Stalls in rows across the square, leaving the fountain and the doors on its north side clear
    const stallSpots = [];
    const stallRows = ph >= 9 ? [plazaBottom - 1, plazaTop + 6] : [plazaBottom - 1];
    // (clear of the corner pieces a culture stands in its square)
    const cornerW = arch && Array.isArray(SQ.corners) ? Math.max(0, ...SQ.corners.map(id => { const d = propDef(id); return d ? d.bounds.maxCol - d.bounds.minCol : 0; })) : 0;
    for (const row of stallRows) {
        for (let q = pq0 + 1 + cornerW; q + 2 <= pq0 + pw - 2 - cornerW; q += 4) {
            // A stall is 3 wide; keep a tile clear either side of the 2-wide fountain
            if (q <= pcx + cw && q + 2 >= pcx - 1 && Math.abs(row - pcy) < 5) continue;
            stallSpots.push([q, row]);
        }
    }
    _shuffle(stallSpots, rng);
    let stalls = 0;
    for (const [q, row] of stallSpots) {
        if (stalls >= P.stalls) break;
        // (a culture's square keeps its doorsteps clear: no stall walling in a door)
        if (arch && blocksDoor('tp_stall', q, row)) continue;
        if (putProp('tp_stall', q, row, plazaKind === 'green' ? { ignoreReserved: true } : opts)) {
            stalls++;
            if (rng() < 0.7) {
                const side = pickTag('stall');
                if (!(arch && blocksDoor(side, q + 3, row))) putProp(side, q + 3, row, opts);
            }
        }
    }
    // A culture lights its town its own way: not at all, the square, the high street, or every lane
    // (a poor place lights no lamps in its streets: terrainGen 7, poorSquare)
    // (and no more than its era lights: none before the Age of Stone, the square in it)
    const lamps = poorSquare ? 'none' : arch ? (eraLook ? TownEras.lamps(AP.lamps || 'none', eraLook.lamps) : (AP.lamps || 'none')) : (P.lamps ? 'street' : 'none');
    const lampsOut = lamps === 'all' && type === 'village' ? 'street' : lamps;
    if (lampsOut !== 'none') {
        putProp('tp_lamp_a', pq0, plazaTop + 2, opts);
        putProp('tp_lamp_a', pq0 + pw - 1, plazaTop + 2, opts);
        putProp('tp_lamp_b', pq0, plazaBottom - 1, opts);
        putProp('tp_lamp_b', pq0 + pw - 1, plazaBottom - 1, opts);
        // Lamp posts along the high street's south verge (and every lane's, in a town lit throughout)
        if (lampsOut !== 'square') {
            for (let x = 3; x < W - 3; x += 9) {
                if (reach(x, hsAt(x)) > 0.9) continue;
                putProp('tp_lamp_a', x, hsAt(x) + P.mainW);
            }
        }
        if (lampsOut === 'all') {
            for (const line of frontLines) {
                if (line.kind !== 'lane') continue;
                for (let x = line.x0 + 2; x < line.x1 - 1; x += 8) {
                    if (reach(x, line.top(x)) <= 0.95) putProp('tp_lamp_b', x, line.bottom(x) + 1);
                }
            }
        }
    }

    // A culture's things along its streets (planters, columns, woodpiles, barrels) on the south verges
    for (const sp of (arch && AP.streetProps) || []) {
        const ids = (sp.ids || []).filter(id => propDef(id));
        if (!ids.length) continue;
        for (const line of frontLines) {
            if ((sp.on === 'high' && line.kind !== 'high') || (sp.on === 'lanes' && line.kind !== 'lane')) continue;
            for (let x = line.x0 + 2 + _ri(rng, [0, 4]); x < line.x1 - 1; x += _ri(rng, sp.step || [8, 12])) {
                const y = line.bottom(x) + 1;
                if (!tiles[y] || reach(x, y) > 0.95 || tiles[y][x]._plaza) continue;
                const id = ids[Math.floor(rng() * ids.length)];
                if (!outOfClimate(id) && !blocksDoor(id, x, y)) putProp(id, x, y);
            }
        }
    }

    // A culture's things standing about town: oaks and pines left among the houses, a herder's tents
    for (const sc of (arch && AP.scatter) || []) {
        const ids = (sc.ids || []).filter(id => propDef(id));
        if (!ids.length) continue;
        const want = _ri(rng, sc.count || [3, 6]) + (type === 'city' || type === 'capital' ? 2 : 0);
        let put = 0;
        for (let tries = 0; tries < want * 40 && put < want; tries++) {
            const q = 2 + Math.floor(rng() * (W - 4)), r = 2 + Math.floor(rng() * (H - 4));
            if (reach(q, r) > 0.95) continue;
            const d = propDef(ids[Math.floor(rng() * ids.length)]);
            if (outOfClimate(d.id)) { put++; continue; }
            // A tile of room all round, so nothing stands hard against a wall or out in a street
            let room = true;
            for (let rr = r + d.bounds.minRow - 1; rr <= r + 1 && room; rr++) {
                for (let qq = q + d.bounds.minCol - 1; qq <= q + d.bounds.maxCol + 1; qq++) {
                    const t = tiles[rr] && tiles[rr][qq];
                    if (!t || t.isRoad || t.customBuilding || t.customBuildingPart || t._lot) { room = false; break; }
                }
            }
            if (room && TownProps.place(tiles, d, q, r)) put++;
        }
    }

    // ── 5½. Its walls, round all it has built, a gate on each road out (world/townWalls.js; draws no dice) ──
    tiles._townWalls = null;
    if (eraLook && eraLook.walls && eraLook.wallMaterial) {
        TownWalls.lay(tiles, { kind: eraLook.walls, material: eraLook.wallMaterial, reach, margin: TownEras.config().walls.margin });
    }

    // ── 6. Farmland round the town: farmsteads by the roads, fields and pastures ──
    const inRing = (q, r) => { const d = reach(q, r); return d > 1.0 && d < P.ring; };
    // Farmsteads front the high street and lanes beyond the houses
    const farmDefs = _shuffle([...(byStyle.farmstead || [])], rng);
    const barns = defsOfType('barn');
    for (const line of frontLines) {
        if (!farmDefs.length) break;
        for (let x = line.x0; x <= line.x1; x++) {
            if (!inRing(x, line.top(x)) || rng() > 0.12) continue;
            const fh = farmDefs[Math.floor(rng() * farmDefs.length)];
            const rec = tryOnLine(fh, line, x, 1);
            if (!rec) continue;
            if (barns.length && rng() < 0.6) tryOnLine(barns[Math.floor(rng() * barns.length)], line, rec.right + 2, 0);
            x = rec.right + 6;
        }
    }
    // Fields: fenced or open, wheat, vegetables, plowed land, pasture with hay
    const kinds = ['wheat', 'wheat', 'veg', 'plowed', 'greens', 'pasture'];
    let fields = 0;
    for (let tries = 0; tries < P.fields * 30 && fields < P.fields; tries++) {
        const fw = FIELD_W[Math.floor(rng() * FIELD_W.length)];
        const fh = FIELD_H[1 + Math.floor(rng() * (FIELD_H.length - 1))];
        const q0 = 2 + Math.floor(rng() * (W - fw - 6));
        const r0 = 2 + Math.floor(rng() * (H - fh - 6));
        // The fence ring sits one tile out from the field; keep a tile clear beyond that
        if (!inRing(q0 + fw / 2, r0 + fh / 2)) continue;
        let clear = true;
        for (let r = r0 - 2; r <= r0 + fh + 1 && clear; r++) {
            for (let q = q0 - 2; q <= q0 + fw + 1 && clear; q++) {
                if (r < 1 || q < 1 || r >= H - 1 || q >= W - 1) { clear = false; break; }
                const t = tiles[r][q];
                if (t.isRoad || t.customBuilding || t.customBuildingPart || t.customObject || t.customObjectPart || t._reserved) clear = false;
                if (t.subTerrain && /water/.test(t.subTerrain.id || '')) clear = false;
            }
        }
        if (!clear) continue;
        const kind = kinds[Math.floor(rng() * kinds.length)];
        const fenced = kind === 'pasture' || rng() < 0.55;
        if (kind !== 'pasture') {
            const def = propDef(TownProps.fieldId(kind, fw, fh));
            if (!def || !TownProps.place(tiles, def, q0, r0 + fh - 1)) continue;
        } else {
            for (let r = r0; r < r0 + fh; r++) for (let q = q0; q < q0 + fw; q++) tiles[r][q]._reserved = true;
            const bales = 1 + Math.floor(rng() * 2);
            // (never across the way in from the gate: it would bar the pasture)
            const gateQ = q0 + Math.floor(fw / 2);
            for (let i = 0; i < bales; i++) {
                const id = rng() < 0.5 ? 'tp_hay_green' : 'tp_hay_gold';
                const def = propDef(id);
                let bq = q0 + 1 + Math.floor(rng() * Math.max(1, fw - 3));
                const bw = def ? def.bounds.maxCol - def.bounds.minCol + 1 : 1;
                if (gateQ >= bq && gateQ < bq + bw) bq = gateQ + 1 + bw <= q0 + fw ? gateQ + 1 : gateQ - bw;
                if (bq >= q0) TownProps.place(tiles, def, bq, r0 + fh - 1, { ignoreReserved: true });
            }
        }
        if (fenced) {
            // Laid as plain runs; joinFences (below) turns each into its corner, end or gatepost piece
            const gateQ = q0 + Math.floor(fw / 2);
            for (let q = q0 - 1; q <= q0 + fw; q++) {
                putProp('tp_fence_ew', q, r0 - 1);
                putProp(q === gateQ ? 'tp_fence_gate' : 'tp_fence_ew', q, r0 + fh);
            }
            for (let r = r0; r < r0 + fh; r++) {
                putProp('tp_fence_ns', q0 - 1, r);
                putProp('tp_fence_ns', q0 + fw, r);
            }
        }
        // Farmland is cleared land: keep the woods back from the fence
        for (let r = r0 - 4; r <= r0 + fh + 3; r++) for (let q = q0 - 4; q <= q0 + fw + 3; q++) {
            if (r >= 0 && q >= 0 && r < H && q < W) tiles[r][q]._townCleared = true;
        }
        fields++;
    }
    // Every fence joined to its neighbours: corners, ends and the gateposts either side of a gate
    TownProps.joinFences(tiles);
    for (const row of tiles) for (const t of row) if (t._reserved) delete t._reserved;
    tiles._lots = lots;

    // ── 7. Tell the scatter where the town is: no wild trees inside it, fewer near it ──
    for (let r = 0; r < H; r++) {
        for (let q = 0; q < W; q++) {
            const d = reach(q, r);
            if (d <= 1.02) tiles[r][q]._townCore = true;
            else if (d < P.ring + 0.35) tiles[r][q]._townFade = Math.min(1, (d - 1.02) / (P.ring + 0.35 - 1.02));
        }
    }

    return { roadTiles, buildings: placed.length, center: { q: cx, r: cy }, plaza: { q: pq0, r: plazaTop, w: pw, h: ph }, lots };
}
