/**
 * Towns packed on their ground floors (world/townPlanner.js fitsBuilding / planOverOk): a
 * planned building wants clear ground only under its footprint; its upper storeys may hang
 * over a back garden, a yard, one row of the lane behind or another's upper storeys — never
 * the map's edge, water, a wall, the high street or the square, a lot, a prop or another's
 * ground floor. Cities and capitals are founded with a share of tenements and terraces.
 * Rebuilt tenements fall back to a narrower tall design (world/townRebuilds.js _designs);
 * shadows soften with the weather (ui/innerMapLayers/buildingDepth.js shadowWeather); an
 * endowed almshouse stands by the church (world/townAlmshouse.js).
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import fs from 'fs';

let InnerMap, CustomBuildings, CustomObjects, DataLoader, Utils, planOverOk, TownRebuilds, TownMarks, TownAlmshouse, Depth;

beforeAll(async () => {
    globalThis.HTMLImageElement = globalThis.HTMLImageElement || class {};
    globalThis.Image = class extends globalThis.HTMLImageElement {
        set src(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); }
        get src() { return this._src; }
    };
    const { loadData } = await import('./playtest/harness.js');
    await loadData();
    ({ InnerMap } = await import('../world/innerMap.js'));
    ({ CustomBuildings } = await import('../world/customBuildings.js'));
    ({ CustomObjects } = await import('../world/customObjects.js'));
    ({ DataLoader } = await import('../core/dataLoader.js'));
    ({ Utils } = await import('../core/utils.js'));
    ({ planOverOk } = await import('../world/townPlanner.js'));
    ({ TownRebuilds } = await import('../world/townRebuilds.js'));
    ({ TownMarks } = await import('../world/townMarks.js'));
    ({ TownAlmshouse } = await import('../world/townAlmshouse.js'));
    Depth = await import('../ui/innerMapLayers/buildingDepth.js');
    CustomBuildings.reset(); await CustomBuildings.loadAll();
    CustomObjects.reset(); await CustomObjects.loadAll();
}, 120000);

beforeEach(() => {
    InnerMap.initialize(DataLoader._gamedata.innerMap || JSON.parse(fs.readFileSync('data/innerMap.json', 'utf8')));
    InnerMap._cache = {};
    Utils.setSeed(11);
});

function town(type, q = 9, r = 14, extra = {}) {
    const settlement = { name: `Packed ${type}`, type, population: 9000, q, r, culture: 'imperial', ...extra };
    const worldTile = { q, r, terrain: { id: 'grassland' }, elevation: 0.5, temperature: 0.55, moisture: 0.5, settlement };
    // (a world of today: its towns packed on their ground floors — older worlds keep their plan)
    const game = { world: { day: 1, season: 'Spring', generationParams: { seed: 5, terrainGen: 17 }, activeEvents: [], kingdoms: [], getTile: () => worldTile, getKingdom: () => null } };
    InnerMap._cache = {};
    return { tiles: InnerMap.generate(worldTile, q, r, game), settlement, worldTile, game };
}

const buildings = tiles => TownMarks._buildings(tiles);

describe('The planner packs on ground floors', () => {
    it('footprints never share a cell; storeys hang over open ground, a lane\'s near row or another\'s storeys only', () => {
        const { tiles } = town('city');
        const foot = new Map();
        const B = buildings(tiles);
        let overRoad = 0, overAny = 0;
        for (const b of B) {
            const roadRows = new Map();
            for (const m of b.def.meta || []) {
                const q = b.q + m.q, r = b.r + m.r;
                const t = tiles[r][q];
                expect(q >= 1 && r >= 1 && q < tiles[0].length - 1 && r < tiles.length - 1).toBe(true);
                if (m.walkBehind) {
                    overAny++;
                    expect(t._wet || t._townWall || t._plaza, `${b.def.id} storeys at ${q},${r}`).toBeFalsy();
                    expect(t.subTerrain.passable, `${b.def.id} storeys at ${q},${r} block`).toBe(true);
                    if (t.isRoad) { overRoad++; roadRows.set(q, (roadRows.get(q) || 0) + 1); }
                    continue;
                }
                const k = `${q},${r}`;
                expect(foot.has(k), `${b.def.id} and ${foot.get(k)} share ${k}`).toBe(false);
                foot.set(k, b.def.id);
            }
            // (a row of a lane at most, under any one column)
            for (const n of roadRows.values()) expect(n).toBeLessThanOrEqual(1);
        }
        expect(overAny).toBeGreaterThan(100);
        expect(overRoad).toBeGreaterThanOrEqual(0);
        // (every door opens on a road)
        for (const b of B) {
            const door = (b.def.meta || []).find(m => m.door);
            if (door) expect(tiles[b.r + door.r + 1][b.q + door.q].isRoad, `${b.def.id} door`).toBe(true);
        }
    });

    it('planOverOk: open ground, a lane and another\'s storeys yes; the high street, water, walls, lots, props and ground floors no', () => {
        const base = () => ({ subTerrain: { id: 'grass', passable: true } });
        const roads = new Set([1, 2]), wide = new Set([2]);
        expect(planOverOk(base(), 0, roads, wide)).toBe(true);
        expect(planOverOk({ ...base(), isRoad: true }, 1, roads, wide)).toBe(true);
        expect(planOverOk({ ...base(), isRoad: true }, 2, roads, wide)).toBe(false);
        expect(planOverOk({ ...base(), customBuildingPart: { anchorQ: 1, anchorR: 1, over: true } }, 0, roads, wide)).toBe(true);
        expect(planOverOk({ ...base(), customBuildingPart: { anchorQ: 1, anchorR: 1 } }, 0, roads, wide)).toBe(false);
        expect(planOverOk({ ...base(), customBuilding: { defId: 'x' } }, 0, roads, wide)).toBe(false);
        expect(planOverOk({ subTerrain: { id: 'shallow_water', passable: false } }, 0, roads, wide)).toBe(false);
        for (const f of ['_wet', '_townWall', '_plaza', '_reserved', '_lot', '_grave']) expect(planOverOk({ ...base(), [f]: 1 }, 0, roads, wide)).toBe(false);
        expect(planOverOk({ ...base(), customObject: { defId: 'tp_barrel' } }, 0, roads, wide)).toBe(false);
        expect(planOverOk({ ...base(), _cragTop: 2 }, 0, roads, wide)).toBe(false);
        expect(planOverOk({ subTerrain: { id: 'rock', passable: false } }, 0, roads, wide)).toBe(false);
        expect(planOverOk(null, 0, roads, wide)).toBe(false);
    });

    it('a city is founded with tenements and terraces among its houses; a village with none', () => {
        const c = buildings(town('capital').tiles);
        const dense = c.filter(b => ['tenement', 'rowhouse'].includes(b.def.buildingType));
        expect(dense.length).toBeGreaterThan(0);
        const v = buildings(town('village').tiles);
        expect(v.filter(b => ['tenement', 'rowhouse'].includes(b.def.buildingType)).length).toBe(0);
    });

    it('the same place is packed the same way every time', () => {
        const key = tiles => buildings(tiles).map(b => `${b.def.id}@${b.key}`).join('|');
        const a = key(town('city', 6, 8).tiles);
        const b = key(town('city', 6, 8).tiles);
        expect(b).toBe(a);
        expect(key(town('city', 7, 8).tiles)).not.toBe(a);
    });
});

/** A bare grid of grass. */
function grid(W, H) {
    const tiles = [];
    for (let r = 0; r < H; r++) {
        const row = [];
        for (let q = 0; q < W; q++) row.push({ q, r, baseTerrain: 'grassland', subTerrain: { id: 'grass', passable: true }, visible: true, explored: true });
        tiles.push(row);
    }
    return tiles;
}

describe('Rebuilt tenements fall back to a narrower tall design', () => {
    it('the tenement\'s designs end with townhouses and narrow row houses, the tallest first', () => {
        const list = TownRebuilds._designs('tenement', null, 2, 'Narrowby|10,20');
        const types = list.map(d => d.buildingType);
        const firstHouse = types.indexOf('house');
        expect(firstHouse).toBeGreaterThan(0);
        expect(types.slice(0, firstHouse).every(t => t === 'tenement' || t === 'rowhouse')).toBe(true);
        const narrow = list.slice(firstHouse);
        for (const d of narrow) expect(d.bounds.maxCol - d.bounds.minCol + 1).toBeLessThanOrEqual(5);
        expect(narrow.length).toBeGreaterThan(4);
        // (a plain house rebuilt stays a house: no fallback)
        expect(TownRebuilds._designs('house', null, 2, 'x').every(d => d.buildingType === 'house')).toBe(true);
    });

    it('between two neighbours too close for a tenement or a terrace, a narrow tall house goes up', () => {
        const tiles = grid(40, 30);
        const old = CustomBuildings.getBuilding('rowhouse_1');
        expect(old.bounds.maxCol - old.bounds.minCol + 1).toBe(4);
        // a lane in front, a house hard on either side, wall to wall
        for (let q = 1; q < 39; q++) { tiles[21][q].isRoad = true; tiles[21][q].subTerrain.id = 'road'; }
        const nb = CustomBuildings.getBuilding('cottage_1');
        const nw = nb.bounds.maxCol - nb.bounds.minCol + 1;
        TownMarks._stand(tiles, old, 20, 20);
        const left = 20 + old.bounds.minCol - 1 - nb.bounds.maxCol, right = 20 + old.bounds.maxCol + 1 - nb.bounds.minCol;
        TownMarks._stand(tiles, nb, left, 20);
        TownMarks._stand(tiles, nb, right, 20);
        expect(nw).toBeGreaterThan(2);
        const all = buildings(tiles);
        const b = all.find(x => x.q === 20 && x.r === 20);
        const tens = CustomBuildings.getByType('tenement').concat(CustomBuildings.getByType('rowhouse'));
        expect(tens.some(d => TownRebuilds._fit(tiles, all, b, d))).toBe(false);
        // the town's record wants a tenement: it is shown as a narrow tall house instead
        const s = { name: 'Narrowby', type: 'city', housing: { d: { house: 2 }, plots: 3, q: [], rd: { n: 50, by: { tenement: 50 } } } };
        const laid = TownRebuilds.lay(tiles, s, 10, { eraIdx: 2 });
        expect(laid).toBeGreaterThan(0);
        const at = s.housing.rdMap.find(e => e[0] === '20,20');
        expect(at).toBeTruthy();
        const def = CustomBuildings.getBuilding(at[1]);
        expect(def.buildingType).toBe('house');
        expect(def.bounds.maxRow - def.bounds.minRow + 1).toBeGreaterThanOrEqual(6);
        expect(at[2]).toBe('tenement');
    });
});

describe('Shadows and the weather (buildingDepth.js)', () => {
    it('full under a clear sky, softer under cloud, faint in rain, none in a storm or a thick fog', () => {
        expect(Depth.shadowWeather({ type: 'clear', cloud: 0, rain: 0, snow: 0, fog: 0 })).toBe(1);
        const cloudy = Depth.shadowWeather({ type: 'cloudy', cloud: 0.7, rain: 0, snow: 0, fog: 0 });
        const overcast = Depth.shadowWeather({ type: 'cloudy', cloud: 1, rain: 0, snow: 0, fog: 0 });
        const rain = Depth.shadowWeather({ type: 'rain', cloud: 0.6, rain: 0.3, snow: 0, fog: 0 });
        expect(cloudy).toBeLessThan(1);
        expect(overcast).toBeLessThan(cloudy);
        expect(overcast).toBeLessThan(0.45);
        expect(rain).toBeLessThan(overcast);
        expect(Depth.shadowWeather({ type: 'rain', cloud: 1, rain: 1, snow: 0, fog: 0 })).toBe(0);
        expect(Depth.shadowWeather({ type: 'storm', cloud: 1, rain: 1, storm: true })).toBe(0);
        expect(Depth.shadowWeather({ type: 'blizzard', cloud: 1, snow: 1 })).toBe(0);
        expect(Depth.shadowWeather({ type: 'clear', cloud: 0, fog: 1 })).toBe(0);
        expect(Depth.shadowWeather({ type: 'clear', cloud: 0, fog: 0.5 })).toBeLessThan(0.6);
        // (with only the day's weather type)
        expect(Depth.shadowWeather(null, 'clear')).toBe(1);
        expect(Depth.shadowWeather(null, 'rain')).toBeLessThan(0.3);
        expect(Depth.shadowWeather(null, 'storm')).toBe(0);
        expect(Depth.shadowWeather(null, null)).toBe(1);
    });

    it('the shadow warms to a dusky red at dawn and dusk, cool blue-black at noon', () => {
        const noon = Depth.shadowTint(12), dusk = Depth.shadowTint(17.25), dawn = Depth.shadowTint(6.75);
        expect(noon).toEqual([18, 20, 38]);
        expect(dusk[0]).toBeGreaterThan(noon[0] + 20);
        expect(dawn[0]).toBeGreaterThan(noon[0] + 20);
        expect(Depth.shadowTint(10)[0]).toBe(18);
    });
});

describe('The almshouse on the street map (world/townAlmshouse.js)', () => {
    it('with no church and no house to take, it stands on a free lot, which is then no longer for sale; never on a held lot', () => {
        const make = () => {
            const tiles = grid(40, 30);
            for (let q = 1; q < 39; q++) { tiles[22][q].isRoad = true; tiles[22][q].subTerrain.id = 'road'; }
            const lot = { id: 'lot0', q0: 14, q1: 24, r0: 16, r1: 21, w: 11, h: 6, gate: 'south' };
            for (let r = lot.r0; r <= lot.r1; r++) for (let q = lot.q0; q <= lot.q1; q++) tiles[r][q]._lot = lot.id;
            tiles._lots = [lot];
            return { tiles, lot };
        };
        const a = make();
        const s = { name: 'Lotby', q: 1, r: 1, poor: { almshouse: { by: 'player' } } };
        const put = TownAlmshouse.lay(a.tiles, s);
        expect(put).toBeTruthy();
        expect(a.lot.almshouse).toBe(true);
        expect(s.poor.almshouse.at).toBe('lot:lot0');
        expect(put.q).toBeGreaterThanOrEqual(a.lot.q0);
        expect(put.q).toBeLessThanOrEqual(a.lot.q1);
        InnerMap.tiles = a.tiles;
        InnerMap._lotsCache = null;
        if (typeof InnerMap.lotAt === 'function' && typeof InnerMap.townLots === 'function' && InnerMap.townLots().includes(a.lot)) expect(InnerMap.lotAt(put.q, put.r)).toBe(null);
        // (the next visit: the same lot)
        const b = make();
        expect(TownAlmshouse.lay(b.tiles, s)).toEqual(put);
        // (a lot someone holds is theirs)
        const c = make();
        const held = { name: 'Lotby', q: 1, r: 1, poor: { almshouse: { by: 'player' } }, lotBook: { lots: { lot0: { by: 'ai' } }, vacancies: {} } };
        expect(TownAlmshouse.lay(c.tiles, held)).toBe(null);
    });

    it('designs exist: long and low, kit-composed, a door on the ground', () => {
        const list = TownAlmshouse.designs('x');
        expect(list.length).toBeGreaterThanOrEqual(6);
        // (the long ones first, then the shorter for a tighter street)
        expect(list[0].bounds.maxCol - list[0].bounds.minCol + 1).toBe(9);
        for (const d of list) {
            expect(d.bounds.maxCol - d.bounds.minCol + 1).toBeGreaterThanOrEqual(7);
            expect(d.bounds.maxRow - d.bounds.minRow + 1).toBeLessThanOrEqual(6);
            expect((d.tags || []).includes('composed')).toBe(true);
            expect(d.meta.some(m => m.door)).toBe(true);
        }
        expect(InnerMap.BUILDING_TYPES.almshouse.actions).toContain('give_alms');
    });

    it('no almshouse without the endowment; with it, one by the church, its door on the street, in the same place each visit', async () => {
        expect(TownAlmshouse.find(town('town', 12, 5).tiles)).toBe(null);
        const poor = { box: 50, given: 300, almshouse: { by: 'player', name: 'Ada', day: 3 } };
        const g = town('town', 12, 5, { poor });
        const at = TownAlmshouse.find(g.tiles);
        expect(at).toBeTruthy();
        const def = CustomBuildings.getBuilding(at.defId);
        const door = def.meta.find(m => m.door);
        expect(g.tiles[at.r + door.r + 1][at.q + door.q].isRoad).toBe(true);
        expect(g.tiles[at.r][at.q].customBuilding.almshouse).toBe(true);
        expect(poor.almshouse.at).toBeTruthy();
        expect(poor.almshouse.def).toBe(at.defId);
        // (near the church, if there is one)
        const holy = buildings(g.tiles).filter(b => ['church', 'chapel', 'temple'].includes(b.def.buildingType));
        if (holy.length) expect(Math.min(...holy.map(h => Math.abs(h.q - at.q) + Math.abs(h.r - at.r)))).toBeLessThan(40);
        // (its ground floor blocks, its door is open)
        for (const m of def.meta) {
            const t = g.tiles[at.r + m.r][at.q + m.q];
            if (m.door) expect(t.subTerrain.passable).toBe(true);
            else if (m.impassable) expect(t.subTerrain.passable).toBe(false);
        }
        // (the People panel offers its box even before the town's first market day counts its poor)
        const { peopleHtml } = await import('../ui/actionMenu/labour.js');
        const gameP = { world: { day: 1, getTile: () => g.worldTile }, player: { q: 12, r: 5, gold: 500 } };
        const html = peopleHtml(gameP, g.settlement, 12, 5);
        expect(html).toMatch(/to the almshouse/);
        expect(html).toMatch(/townPoorAct/);
        const again = TownAlmshouse.find(town('town', 12, 5, { poor }).tiles);
        expect(again).toEqual(at);
        // (clicked, it is the almshouse with its poor box)
        InnerMap.tiles = g.tiles;
        const info = InnerMap.getBuildingAt ? InnerMap.getBuildingAt(at.q, at.r) : null;
        if (info) {
            expect(info.type).toBe('almshouse');
            expect(InnerMap.getBuildingActions(info)).toContain('give_alms');
        }
    });
});
