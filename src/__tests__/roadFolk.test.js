// Road traffic on the inner map: the road laid across an open hex (world/roadFolk.js,
// world/innerMap/wildRoads.js) and the wayfarers planned for it.
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { RoadFolk } from '../world/roadFolk.js';
import { InnerMap } from '../world/innerMap.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) await DataLoader.initializeAll();
});

const W = 128, H = 128;

/** A small world where every hex has a road linking all its sides, towns where listed. */
function world(towns = [[5, 5]]) {
    const tiles = new Map();
    const w = { width: 40, height: 40, generationParams: { seed: 'abc' }, season: 'Summer', day: 10 };
    w.getTile = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) {
            const t = { q, r, terrain: { id: 'plains', passable: true }, hasRoad: true, roadLinks: 63 };
            if (towns.some(([a, b]) => a === q && b === r)) t.settlement = { name: `Town${q}`, culture: null };
            tiles.set(k, t);
        }
        return tiles.get(k);
    };
    return w;
}

describe('the gates of a road', () => {
    it('are where the next hex expects them: out one side, in the matching one', () => {
        const w = world([]);
        for (const [q, r] of [[10, 10], [11, 10], [10, 11], [20, 21]]) {
            const a = w.getTile(q, r);
            for (const g of RoadFolk.gates(w, a, W, H)) {
                const b = w.getTile(g.to.q, g.to.r);
                const back = RoadFolk.gates(w, b, W, H).find(x => x.side === (g.side + 3) % 6);
                expect(back).toBeTruthy();
                // (what the player's crossing does: gameLoop edgeEntry)
                expect(RoadFolk.edgeEntry(g.side, g.q, g.r, W, H)).toEqual({ q: back.q, r: back.r });
            }
        }
    });

    it('leave from the middle of a towns side, where its streets run out', () => {
        const w = world([[10, 10]]);
        const town = w.getTile(10, 10);
        const e = RoadFolk.gates(w, town, W, H).find(g => g.side === 0);
        expect(e.q).toBe(W - 1);
        expect(Math.abs(e.r - H / 2)).toBeLessThanOrEqual(2);
    });

    it('are none where no road leads', () => {
        const w = world([]);
        const t = w.getTile(10, 10);
        t.roadLinks = 1 | 8;
        expect(RoadFolk.gates(w, t, W, H).map(g => g.side).sort()).toEqual([0, 3]);
        t.hasRoad = false;
        expect(RoadFolk.gates(w, t, W, H)).toEqual([]);
    });
});

describe('the roads line', () => {
    it('is joined cell to cell from gate to hub', () => {
        const w = world([]);
        const t = w.getTile(10, 10);
        t.roadLinks = 1 | 8;
        const plan = RoadFolk.plan(w, t, W, H);
        expect(plan.arms).toHaveLength(2);
        for (const arm of plan.arms) {
            expect(arm.cells[0]).toEqual({ q: arm.gate.q, r: arm.gate.r });
            expect(arm.cells[arm.cells.length - 1]).toEqual(plan.hub);
            for (let i = 1; i < arm.cells.length; i++) {
                expect(Math.abs(arm.cells[i].q - arm.cells[i - 1].q) + Math.abs(arm.cells[i].r - arm.cells[i - 1].r)).toBe(1);
            }
        }
        const path = RoadFolk.through(plan.arms[0], plan.arms[1]);
        expect(path[0]).toEqual({ q: plan.arms[0].gate.q, r: plan.arms[0].gate.r });
        expect(path[path.length - 1]).toEqual({ q: plan.arms[1].gate.q, r: plan.arms[1].gate.r });
    });

    it('is wider on a better road, and the same each time it is asked', () => {
        const w = world([]);
        const t = w.getTile(10, 10);
        t.roadLinks = 1 | 8;
        const p1 = RoadFolk.plan(w, t, W, H), p2 = RoadFolk.plan(w, t, W, H);
        expect(p1.arms[0].cells).toEqual(p2.arms[0].cells);
        const n = (tier) => RoadFolk.cover(p1.arms, tier, W, H).size;
        expect(n('track')).toBeLessThan(n('road'));
        expect(n('road')).toBeLessThan(n('highway'));
    });
});

describe('who is on the road, and how many', () => {
    it('are fewer at night, in a storm and in winter, more on a better road and near a town', () => {
        const base = { tier: 'road', nearTown: false, hour: 11, weather: 'clear', season: 'summer' };
        const T = (o) => RoadFolk.target({ ...base, ...o });
        expect(T({ hour: 2 })).toBeLessThan(T({}) / 5);
        expect(T({ weather: 'storm' })).toBeLessThan(T({}));
        expect(T({ season: 'winter' })).toBeLessThan(T({}));
        expect(T({ tier: 'highway' })).toBeGreaterThan(T({}));
        expect(T({ tier: 'track' })).toBeLessThan(T({}));
        expect(T({ nearTown: true })).toBeGreaterThan(T({}));
        expect(T({ tier: 'highway', nearTown: true })).toBeLessThanOrEqual(RoadFolk.config().density.cap);
    });

    it('the whole number wanted is the target, plus one now and then by its fraction', () => {
        const got = new Set();
        for (let i = 0; i < 40; i++) got.add(RoadFolk.wanted(2.5, `k${i}`));
        expect([...got].sort()).toEqual([2, 3]);
        expect(RoadFolk.wanted(3, 'x')).toBe(3);
    });

    it('is the same wayfarer for the same hex, day and slot, others on another', () => {
        const w = world([]);
        const t = w.getTile(10, 10);
        const o = { tier: 'road', nearTown: true, hour: 10, from: 'Ashford', to: 'Brigg' };
        const a = RoadFolk.wayfarer(w, t, 7, 1, o), b = RoadFolk.wayfarer(w, t, 7, 1, o);
        expect(a.kind).toBe(b.kind);
        expect(a.title).toBe(b.title);
        expect(a.speed).toBe(b.speed);
        const kinds = new Set();
        for (let s = 0; s < 60; s++) kinds.add(RoadFolk.wayfarer(w, t, 7, s, o).kind);
        expect(kinds.size).toBeGreaterThan(4);
    });

    it('name the towns at the roads ends, and keep to the roads tier and the hours', () => {
        const w = world([]);
        const t = w.getTile(10, 10);
        const o = { tier: 'track', nearTown: false, hour: 22, from: 'Ashford', to: 'Brigg' };
        for (let s = 0; s < 80; s++) {
            const x = RoadFolk.wayfarer(w, t, 3, s, o);
            if (!x) continue;
            // (no wagon on a track, no carter or pilgrim by night, no farm hand far from a town)
            expect(['wagon', 'horsecart', 'patrol', 'noble', 'carter', 'pilgrim', 'farmfolk', 'drover']).not.toContain(x.kind);
        }
        const y = RoadFolk.wayfarer(w, t, 3, 1, { tier: 'road', nearTown: true, hour: 10, from: 'Ashford', to: 'Brigg', only: ['pedlar'] });
        expect(y.title).toContain('Ashford');
    });
});

describe('laying the road on an open hexs map', () => {
    function blank() {
        return Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, q) => ({ q, r, subTerrain: { id: 'grass', name: 'Grass', passable: true }, baseTerrain: 'dirt' })));
    }

    it('stamps a passable dirt road gate to gate, and none on a town or a hex with no road', () => {
        const w = world([]);
        const t = w.getTile(10, 10);
        t.roadLinks = 1 | 8;
        const tiles = blank();
        InnerMap._layWildRoad(tiles, t, 10, 10, w);
        const roads = tiles.flat().filter(x => x.isRoad);
        expect(roads.length).toBeGreaterThan(150);
        expect(roads.every(x => x.subTerrain.passable && x.subTerrain.name === 'Road' && x._wildRoad === 'road')).toBe(true);
        // (it runs from the east edge to the west)
        expect(tiles.some(row => row[W - 1].isRoad)).toBe(true);
        expect(tiles.some(row => row[0].isRoad)).toBe(true);
        const none = blank();
        InnerMap._layWildRoad(none, { ...t, hasRoad: false }, 10, 10, w);
        expect(none.flat().some(x => x.isRoad)).toBe(false);
        const town = blank();
        InnerMap._layWildRoad(town, { ...t, settlement: { name: 'X' } }, 10, 10, w);
        expect(town.flat().some(x => x.isRoad)).toBe(false);
    });
});
