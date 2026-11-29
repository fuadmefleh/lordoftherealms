// ============================================================
// TOWN ALMSHOUSE — the endowed almshouse on the street map
// ============================================================
// Once the player's gifts to a town's poor box endow an almshouse
// (systems/townPoor.js give: settlement.poor.almshouse), it stands on the
// street map: a long, low house with a porch over its door and a bell by it
// (data/buildingKit.json recipes almshouse_*, buildingType 'almshouse'),
// beside the church (or chapel, or temple) where there is open ground on its
// street, else in the place of one of the houses nearest it — the house the
// endowment bought. Where it went is kept on the record (almshouse.at: the
// anchor "q,r" of the house it took, or of the open ground), so it comes back
// to the same place on every visit while that place still takes it.
//
// Laid after the plan, the water and the new streets, before the rebuilt
// houses (world/townRebuilds.js) and the town's history (world/townMarks.js);
// clicking it offers the poor box (world/innerMap/state.js BUILDING_TYPES,
// ui/innerMapUI.js give_alms → the People panel's poor card).
//
// Pure: no randomness (hashes of the town), no globals.

import { CustomBuildings } from './customBuildings.js';
import { TownMarks, markHash } from './townMarks.js';
import { TownRebuilds } from './townRebuilds.js';
import { TownGrowth } from './townGrowth.js';
import { LotBook } from './lotBook.js';

const HOLY = new Set(['church', 'chapel', 'temple']);
// How near the church a house it takes the place of must stand before a free lot is looked for (tiles, |dq| + |dr|)
const NEAR = 24;
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

export const TownAlmshouse = {
    /** Has the town an endowed almshouse? */
    endowed(settlement) {
        return !!(settlement && _obj(settlement.poor) && _obj(settlement.poor.almshouse));
    },

    /** The almshouse designs, the long ones first, then the shorter: each group turned by the town's name. */
    designs(key = '') {
        const list = CustomBuildings.getByType('almshouse').filter(d => d && d.meta && d.bounds && d.bounds.maxRow <= 0);
        if (!list.length) return [];
        const w = d => d.bounds.maxCol - d.bounds.minCol + 1;
        const widths = [...new Set(list.map(w))].sort((a, b) => b - a);
        const k = markHash(key, 'almshouse', 'design');
        const out = [];
        for (const wd of widths) {
            const g = list.filter(d => w(d) === wd).sort((a, b) => (a.id < b.id ? -1 : 1));
            const t = Math.floor(k * g.length);
            out.push(...g.map((_, i) => g[(i + t) % g.length]));
        }
        return out;
    },

    /** Where it stands on this map: { q, r, defId } or null (searched for, not laid). */
    find(tiles) {
        if (!tiles) return null;
        for (const row of tiles) for (const t of row) {
            if (!t || !t.customBuilding) continue;
            const def = CustomBuildings.getBuilding(t.customBuilding.defId);
            if (def && def.buildingType === 'almshouse') return { q: t.q, r: t.r, defId: def.id };
        }
        return null;
    },

    /**
     * Places beside a church on its street, nearest first: anchors on the church's front row
     * (its ground floor on open ground, its door on the street below), as empty "old" records
     * for TownRebuilds._fit.
     */
    _besideHoly(tiles, holy, def) {
        const out = [];
        const b = def.bounds;
        const w = b.maxCol - b.minCol + 1;
        const door = (def.meta || []).find(m => m.door) || { q: 0, r: 0 };
        for (let step = 0; step <= 14; step++) {
            for (const side of [-1, 1]) {
                // (its near wall a step or more off the church's: left of it, or right)
                const q = side < 0 ? holy.x0 - 1 - step - b.maxCol : holy.x1 + 1 + step - b.minCol;
                const r = holy.r;
                const below = tiles[r + door.r + 1] && tiles[r + door.r + 1][q + door.q];
                if (!below || !below.isRoad) continue;
                out.push({ q, r, key: `${q},${r}`, x0: q + 1, x1: q, y0: r + 1, y1: r, w, step });
            }
        }
        return out;
    },

    /** Is anything standing on the lot already (its ground floor, not another's storeys over it)? */
    _lotTaken(tiles, lot) {
        for (let r = lot.r0; r <= lot.r1; r++) for (let q = lot.q0; q <= lot.q1; q++) {
            const t = tiles[r] && tiles[r][q];
            if (t && (t.customBuilding || (t.customBuildingPart && !t.customBuildingPart.over))) return true;
        }
        return false;
    },

    /**
     * The ground the plan kept for it beside the church (world/townPlanner.js planAlmsGround:
     * cells marked _almsGround), as an empty "old" record for TownRebuilds._fit, or null.
     */
    _ground(tiles) {
        let at = null, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const row of tiles) for (const t of row) {
            if (!t || !t._almsGround) continue;
            at = at || t._almsGround;
            if (t._almsGround !== at) continue;
            x0 = Math.min(x0, t.q); x1 = Math.max(x1, t.q); y0 = Math.min(y0, t.r); y1 = Math.max(y1, t.r);
        }
        if (!at) return null;
        const [q, r] = at.split(',').map(Number);
        return { q, r, key: 'ground', x0, x1, y0, y1, ground: true };
    },

    /**
     * Two narrow houses side by side on one street near the church, nearest first, the endowment
     * buying both (a packed town of an older plan, with no ground kept for it): empty "old" records
     * spanning the pair, anchored across their fronts, for TownRebuilds._fit with `pair` set.
     */
    _pairs(houses, ref, within) {
        const out = [];
        const d = o => Math.abs(o.q - ref.q) + Math.abs(o.r - ref.r);
        const rows = new Map();
        for (const b of houses) { if (!rows.has(b.r)) rows.set(b.r, []); rows.get(b.r).push(b); }
        for (const list of rows.values()) {
            list.sort((a, z) => a.x0 - z.x0);
            for (let i = 0; i + 1 < list.length; i++) {
                const a = list[i], b = list[i + 1];
                if (b.x0 - a.x1 - 1 > 2) continue;
                const rec = { q: Math.floor((a.x0 + b.x1) / 2), r: a.r, key: `pair:${a.key}+${b.key}`, x0: a.x0, x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), pair: [a, b] };
                if (d(rec) <= within) out.push(rec);
            }
        }
        return out.sort((a, z) => d(a) - d(z) || (a.key < z.key ? -1 : 1));
    },

    /** Stand `def` at the fitted place `at`, in place of `old` (a house record, two of them, or open ground). */
    _stand(tiles, old, def, at) {
        if (old.def) TownMarks._lift(tiles, old.def, old.q, old.r);
        for (const b of old.pair || []) TownMarks._lift(tiles, b.def, b.q, b.r);
        for (let y = at.y0; y <= at.y1; y++) for (let x = at.x0; x <= at.x1; x++) {
            const t = tiles[y] && tiles[y][x];
            if (t && (t.customObject || t.customObjectPart)) TownGrowth._clearAt(tiles, x, y);
            if (t) { delete t._fieldSoil; delete t._fieldGreen; }
        }
        TownMarks._stand(tiles, def, at.q, at.r);
        tiles[at.r][at.q].customBuilding.almshouse = true;
    },

    /**
     * Lay the town's almshouse on its map, if it has one. → { q, r, defId } or null
     * (no almshouse, no design, nowhere it fits). Writes poor.almshouse.at / .def.
     */
    lay(tiles, settlement) {
        if (!TownAlmshouse.endowed(settlement) || !tiles || !tiles.length || !CustomBuildings.isLoaded()) return null;
        const rec = settlement.poor.almshouse;
        const key = settlement.foundingName || settlement.name || `${settlement.q},${settlement.r}`;
        const designs = TownAlmshouse.designs(key);
        if (!designs.length) return null;
        const own = rec.def && designs.find(d => d.id === rec.def);
        const order = own ? [own, ...designs.filter(d => d !== own)] : designs;
        const all = TownMarks._buildings(tiles);
        const H = tiles.length, W = tiles[0].length;
        const holy = all.filter(b => HOLY.has(b.def.buildingType)).sort((a, z) => (a.def.buildingType === 'church' ? 0 : 1) - (z.def.buildingType === 'church' ? 0 : 1) || a.q - z.q || a.r - z.r);
        const near = holy[0] || null;
        const ref = near ? { q: near.q, r: near.r } : { q: Math.floor(W / 2), r: Math.floor(H / 2) };
        const houses = all.filter(b => (b.def.buildingType || 'house') === 'house' && !tiles[b.r][b.q].customBuilding.lotId
            && b.def.style !== 'farmstead' && !/townhouse/.test(b.def.id));
        const byDist = houses.slice().sort((a, z) => (Math.abs(a.q - ref.q) + Math.abs(a.r - ref.r)) - (Math.abs(z.q - ref.q) + Math.abs(z.r - ref.r))
            || markHash(key, 'almshouse', a.key) - markHash(key, 'almshouse', z.key)).slice(0, 12);
        const tryAt = (old, defs) => {
            // (two houses bought together: neither stands in its way)
            const B = old.pair ? all.filter(o => !old.pair.includes(o)) : all;
            for (const def of defs) {
                const at = TownRebuilds._fit(tiles, B, old, def);
                if (!at) continue;
                // (open ground or two houses' plots: its door on the street, never a step off it)
                if (!old.def) {
                    const door = (def.meta || []).find(m => m.door) || { q: 0, r: 0 };
                    const below = tiles[at.r + door.r + 1] && tiles[at.r + door.r + 1][at.q + door.q];
                    if (!below || !below.isRoad) continue;
                }
                TownAlmshouse._stand(tiles, old, def, at);
                rec.at = old.key;
                rec.def = def.id;
                return { q: at.q, r: at.r, defId: def.id };
            }
            return null;
        };
        const ground = TownAlmshouse._ground(tiles);
        const pairs = TownAlmshouse._pairs(houses, ref, NEAR);
        // Where it stood before, if that place still takes it
        if (rec.at === 'ground' && ground) {
            const put = tryAt(ground, order);
            if (put) return put;
        } else if (rec.at && /^pair:/.test(rec.at)) {
            const prev = pairs.find(p => p.key === rec.at);
            if (prev) { const put = tryAt(prev, order); if (put) return put; }
        } else if (rec.at && /^lot:/.test(rec.at)) {
            const l = (tiles._lots || []).find(x => x && `lot:${x.id}` === rec.at);
            if (l && !LotBook.lot(settlement, l.id) && !TownAlmshouse._lotTaken(tiles, l)) {
                const put = tryAt({ q: Math.floor((l.q0 + l.q1) / 2), r: l.r1, key: rec.at, x0: l.q0, x1: l.q1, y0: l.r0, y1: l.r1 }, order);
                if (put) { l.almshouse = true; return put; }
            }
        } else if (rec.at) {
            const prev = houses.find(b => b.key === rec.at);
            if (prev) { const put = tryAt(prev, order); if (put) return put; }
            else if (near) {
                const spot = order.map(d => TownAlmshouse._besideHoly(tiles, near, d).find(s => s.key === rec.at)).find(Boolean);
                if (spot) { const put = tryAt(spot, order); if (put) return put; }
            }
        }
        // On the ground the plan kept for it beside the church (a packed town's plan: world/townPlanner.js)
        if (ground) {
            const put = tryAt(ground, order);
            if (put) return put;
        }
        // Beside the church on its street, on open ground
        // (the nearest first; at the same step, the long design before the short)
        if (near) {
            const cands = [];
            order.forEach((def, di) => { for (const spot of TownAlmshouse._besideHoly(tiles, near, def)) cands.push({ def, spot, k: spot.step * 100 + di }); });
            cands.sort((a, z) => a.k - z.k);
            for (const c of cands) {
                const put = tryAt(c.spot, [c.def]);
                if (put) return put;
            }
        }
        // ...else in the place of a house near it (within NEAR), on a free lot of the town's
        // nearest it (one no one holds: the endowment bought it, and it is sold no more), or in
        // the place of a house further off
        // (in a packed town whose houses near the church are too narrow for it, two of them side by
        // side bought together — the nearest of a house or a pair first)
        const dist = o => Math.abs(o.q - ref.q) + Math.abs(o.r - ref.r);
        const near1 = [...byDist.filter(b => dist(b) <= NEAR), ...pairs].sort((a, z) => dist(a) - dist(z) || (a.pair ? 1 : 0) - (z.pair ? 1 : 0));
        for (const b of near1) {
            const put = tryAt(b, order);
            if (put) return put;
        }
        const lots = (tiles._lots || []).filter(l => l && l.gate === 'south' && !LotBook.lot(settlement, l.id))
            .map(l => ({ l, q: Math.floor((l.q0 + l.q1) / 2), r: l.r1 }))
            .sort((a, z) => dist(a) - dist(z) || (a.l.id < z.l.id ? -1 : 1));
        for (const { l, q, r } of lots) {
            if (TownAlmshouse._lotTaken(tiles, l)) continue;
            const spot = { q, r, key: `lot:${l.id}`, x0: l.q0, x1: l.q1, y0: l.r0, y1: l.r1 };
            const put = tryAt(spot, order);
            if (put) { l.almshouse = true; return put; }
        }
        for (const b of byDist.filter(b => dist(b) > NEAR)) {
            const put = tryAt(b, order);
            if (put) return put;
        }
        return null;
    },
};
