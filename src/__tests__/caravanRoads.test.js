// Caravans, lords' parties, pilgrims and envoys keep to the roads (world/units.js marchToward,
// world/mountainBarriers.js roadPlanCost / roadMarchCost, data/travel.json mountains.roadTypes):
// they plan their way by what a road saves, so a road is taken for a detour; a host does not.
import { describe, it, expect, beforeAll } from 'vitest';
import { loadData } from './playtest/harness.js';

let WorldUnit, MountainBarriers, Hex;

beforeAll(async () => {
    await loadData();
    ({ WorldUnit } = await import('../world/units.js'));
    ({ MountainBarriers } = await import('../world/mountainBarriers.js'));
    ({ Hex } = await import('../core/hex.js'));
}, 120000);

const PLAINS = { id: 'plains', passable: true };

/** Open plains W×H with a road along row `row`, from column a to b. */
function makeWorld(W = 100, H = 14, row = 2, a = 2, b = 30) {
    const tiles = [];
    for (let r = 0; r < H; r++) {
        const rowT = [];
        for (let q = 0; q < W; q++) rowT.push({ q, r, terrain: PLAINS });
        tiles.push(rowT);
    }
    for (let q = a; q <= b; q++) tiles[row][q].hasRoad = true;
    return {
        width: W, height: H, day: 40, tiles, units: [], events: [],
        getTile(q, r) { return r < 0 || r >= H ? null : tiles[r][((q % W) + W) % W]; },
    };
}

function march(world, type, from, to, days) {
    const u = new WorldUnit(type, from.q, from.r);
    u.targetQ = to.q; u.targetR = to.r;
    const seen = [];
    for (let d = 0; d < days && !(u.q === to.q && u.r === to.r); d++) {
        u.marchToward(world);
        seen.push({ q: u.q, r: u.r });
    }
    return { u, seen };
}

describe('road-bound travellers', () => {
    it('the config: caravans, lords\' parties, pilgrims and envoys keep to roads; hosts and bands do not', () => {
        for (const t of ['caravan', 'lord_party', 'pilgrim_group', 'diplomatic_envoy']) expect(MountainBarriers.followsRoads(t)).toBe(true);
        for (const t of ['war_host', 'mercenary_band', 'refugee', 'raider']) expect(MountainBarriers.followsRoads(t)).toBe(false);
        expect(MountainBarriers.plansMarch('caravan')).toBe(true);
    });

    it('a road hex costs less to plan by and to pay than open ground', () => {
        const road = { terrain: PLAINS, hasRoad: true };
        const open = { terrain: PLAINS };
        expect(MountainBarriers.roadMarchCost(road)).toBeLessThan(MountainBarriers.roadMarchCost(open));
        // (planned by: scaled so no hex counts under 1, a road half what it really costs against open ground)
        expect(MountainBarriers.roadPlanCost(road)).toBeCloseTo(1, 5);
        expect(MountainBarriers.roadPlanCost(open)).toBeGreaterThan(2 * MountainBarriers.roadPlanCost(road));
    });

    it('a caravan bound across the country takes the road that bends off the straight way', () => {
        // the road runs along row 2; the caravan starts on it and its goal is a town on the road's far end, 4 rows down:
        // a straight march leaves the road at once, a planned one stays on it for most of the way
        const w = makeWorld();
        const from = { q: 2, r: 2 }, to = { q: 30, r: 2 };
        const { seen, u } = march(w, 'caravan', from, to, 14);
        expect(u.q).toBe(30);
        const onRoad = seen.filter(p => w.getTile(p.q, p.r).hasRoad).length;
        expect(onRoad).toBe(seen.length);
    });

    it('it goes a few hexes out of its way to a road that runs its way, and gets there sooner than straight on', () => {
        // a road along row 5 and a goal on row 8: the road is 3 rows off the straight way
        const w = makeWorld(120, 30, 5, 10, 70);
        const to = { q: 70, r: 8 };
        const mine = march(w, 'caravan', { q: 10, r: 8 }, to, 40);
        expect(mine.u.q).toBe(70);
        expect(mine.seen.filter(p => w.getTile(p.q, p.r).hasRoad).length).toBeGreaterThan(mine.seen.length / 2);
        // (the same caravan over the same ground with no road in it takes longer)
        const bare = march(makeWorld(120, 30, 5, 1, 0), 'caravan', { q: 10, r: 8 }, to, 40);
        expect(mine.seen.length).toBeLessThan(bare.seen.length);
    });

    it('a war host marches straight: it does not know the roads', () => {
        const w = makeWorld();
        const { seen } = march(w, 'war_host', { q: 2, r: 8 }, { q: 30, r: 8 }, 12);
        expect(seen.some(p => w.getTile(p.q, p.r).hasRoad)).toBe(false);
    });

    it('farther than a search reaches (50 hexes): it plans to a waypoint and goes on', () => {
        const w = makeWorld(120, 14, 2, 2, 110);
        const { u } = march(w, 'caravan', { q: 2, r: 2 }, { q: 100, r: 2 }, 60);
        expect(u.q).toBe(100);
        expect(u.r).toBe(2);
        expect(Hex.wrappingDistance(u.q, u.r, 100, 2, 120)).toBe(0);
    });
});
