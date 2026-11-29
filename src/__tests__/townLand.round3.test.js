/**
 * When the ground runs out, round three:
 *   1. the almshouse's dole days: the poor queue at its door, its keeper on the step, who takes
 *      alms (systems/townWorld.js dole, ui/innerMapTownWorld.js);
 *   2. the almshouse stands by the church: a packed town's plan keeps ground for it there
 *      (world/townPlanner.js planAlmsGround), an older plan's two narrow houses bought together
 *      (world/townAlmshouse.js _pairs);
 *   3. the town's count of its dwellings agrees with what its plan draws (TownHousing.notePlan);
 *   4. a capital whose walls leave its map no room lays its faubourg on the next hex's map
 *      (TownGrowth.layFaubourg, systems/townSprawl.js _suburbStreets);
 *   5. a quarter on the next hex trades at its town's market (TownLand.marketOf / marketTile);
 *   6. lean-tos and shacks for the poorest suburb plots, the lean-to propped against a neighbour;
 *   7. townSprawl's hash mixes well;
 *   8. a tall building's shadow falls across a lower neighbour's roof (buildingDepth.js roofShadow).
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import fs from 'fs';

let InnerMap, DataLoader, Utils, TownHousing, TownLand, TownSprawl, TownGrowth, TownEras, ArrivalCamps, SettlementMarket, CustomBuildings, CustomObjects;
let TownWorld, TownMarks, TownAlmshouse, TownRebuilds, Depth, harness;

beforeAll(async () => {
    globalThis.HTMLImageElement = globalThis.HTMLImageElement || class {};
    globalThis.Image = class extends globalThis.HTMLImageElement {
        set src(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); }
        get src() { return this._src; }
    };
    harness = await import('./playtest/harness.js');
    await harness.loadData();
    ({ InnerMap } = await import('../world/innerMap.js'));
    ({ DataLoader } = await import('../core/dataLoader.js'));
    ({ Utils } = await import('../core/utils.js'));
    ({ TownHousing } = await import('../world/townHousing.js'));
    ({ TownLand } = await import('../world/townLand.js'));
    ({ TownSprawl } = await import('../systems/townSprawl.js'));
    ({ TownGrowth } = await import('../world/townGrowth.js'));
    ({ TownEras } = await import('../world/townEras.js'));
    ({ ArrivalCamps } = await import('../systems/arrivalCamps.js'));
    ({ SettlementMarket } = await import('../world/settlementMarket.js'));
    ({ CustomBuildings } = await import('../world/customBuildings.js'));
    ({ CustomObjects } = await import('../world/customObjects.js'));
    ({ TownWorld } = await import('../systems/townWorld.js'));
    ({ TownMarks } = await import('../world/townMarks.js'));
    ({ TownAlmshouse } = await import('../world/townAlmshouse.js'));
    ({ TownRebuilds } = await import('../world/townRebuilds.js'));
    Depth = await import('../ui/innerMapLayers/buildingDepth.js');
    CustomBuildings.reset(); await CustomBuildings.loadAll();
    CustomObjects.reset(); await CustomObjects.loadAll();
}, 120000);

beforeEach(() => {
    Utils.setSeed(11);
    ArrivalCamps.setSurveyor(null);
});

function mkWorld(hexes = {}, opts = {}) {
    const tiles = new Map();
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'grassland', passable: true }, elevation: 0.5, temperature: 0.55, moisture: 0.5, kingdom: null, ...(hexes[k] || {}) });
        return tiles.get(k);
    };
    const world = {
        day: 10, year: 900, baseYear: 853, season: 'Spring', generationParams: { seed: 31, terrainGen: opts.gen || 8 }, activeEvents: [], events: [], kingdoms: [],
        getTile: (q, r) => at(q, r),
        getSettlementViews: () => [...tiles.values()].filter(t => t.settlement).map(t => t.settlement),
        getKingdom: () => null,
        invalidateSettlements() {},
    };
    return { world, at };
}

function placeTown(at, q, r, s) {
    const t = at(q, r);
    t.settlement = { q, r, economy: { gold: 2000, food: 5000, goods: 0 }, ...s };
    SettlementMarket.ensure(t.settlement);
    return t.settlement;
}

function genMap(tile, q, r, world) {
    InnerMap.initialize(DataLoader._gamedata.innerMap || JSON.parse(fs.readFileSync('data/innerMap.json', 'utf8')));
    InnerMap._cache = {};
    InnerMap.season = 'summer';
    InnerMap.width = InnerMap.height = InnerMap.INNER_MAP_SIZE;
    return InnerMap.generate(tile, q, r, { world, player: { ships: [] } });
}

/** A packed town of a culture (a world of today), with what `extra` gives it. */
function town(type, culture, q, r, extra = {}) {
    const settlement = { name: `${culture} ${type} ${q}`, type, population: 9000, q, r, culture, ...extra };
    const worldTile = { q, r, terrain: { id: 'grassland' }, elevation: 0.5, temperature: 0.55, moisture: 0.5, settlement };
    const world = { day: 1, season: 'Spring', generationParams: { seed: 5, terrainGen: 17 }, activeEvents: [], kingdoms: [], getTile: () => worldTile, getKingdom: () => null };
    return { tiles: genMap(worldTile, q, r, world), settlement, worldTile, world };
}

/** A bare grid of grass, a street along row `road`. */
function grid(W, H, road = null) {
    const tiles = [];
    for (let r = 0; r < H; r++) {
        const row = [];
        for (let q = 0; q < W; q++) row.push({ q, r, baseTerrain: 'grassland', subTerrain: { id: 'grass', passable: true }, visible: true, explored: true });
        tiles.push(row);
    }
    if (road != null) for (let q = 1; q < W - 1; q++) { tiles[road][q].isRoad = true; tiles[road][q].subTerrain.id = 'road'; }
    return tiles;
}

const gapOf = (a, b) => Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1) - 1) + Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1) - 1);

describe('1. the dole at the almshouse door', () => {
    const base = (extra = {}) => ({ name: 'Doleby', q: 4, r: 7, type: 'town', poor: { box: 40, almshouse: { by: 'player' } }, folk: { people: [] }, ...extra });

    it('no almshouse, no dole; payday (the poor fed from the box) or its weekly day with coin in the box brings a line', () => {
        expect(TownWorld.dole({}, { name: 'X', q: 1, r: 1, poor: { box: 50 } }, 3)).toBe(null);
        const s = base();
        // its own day of the week, while the box holds coin
        const days = [];
        for (let d = 1; d <= 21; d++) if (TownWorld.dole({}, s, d)) days.push(d);
        expect(days.length).toBe(3);
        expect(days[1] - days[0]).toBe(TownWorld.config().dole.every);
        // ...an empty box gives nothing out on its day
        const empty = base({ poor: { box: 0, almshouse: { by: 'player' } } });
        for (const d of days) expect(TownWorld.dole({}, empty, d)).toBe(null);
        // payday: some of the named poor fed from the box today, the hungry too: a longer line
        const off = days[0] + 2;
        const paid = base({ poor: { box: 0, almshouse: { by: 'player' } }, folk: { people: [{ id: 1, dole: off }, { id: 2, dole: off, hungry: off }, { id: 3, hungry: off - 3 }, { id: 4, dole: off, died: off - 1 }] } });
        const v = TownWorld.dole({}, paid, off);
        expect(v).toBeTruthy();
        expect(v.payday).toBe(true);
        expect(v.fed).toBe(2);
        expect(v.line).toBeGreaterThan(TownWorld.config().dole.line.town);
        expect(v.line).toBeLessThanOrEqual(8);
        expect(v.hours).toEqual([8, 12]);
    });

    it('the view carries it and its signature changes with it (the streets are planned anew)', () => {
        const s = base();
        let d = 1;
        while (!TownWorld.dole({}, s, d)) d++;
        const w = { day: d, kingdoms: [], units: [], getTile: () => null, getSettlementViews: () => [] };
        const on = TownWorld.view(w, null, s, d);
        const off = TownWorld.view(w, null, s, d + 1);
        expect(on.dole).toBeTruthy();
        expect(off.dole).toBe(null);
        expect(on.key).not.toBe(off.key);
    });

    it('the line forms at the almshouse door, its keeper on the step facing it; the keeper takes alms into the box', async () => {
        const { InnerMapTownWorld } = await import('../ui/innerMapTownWorld.js');
        const tiles = grid(40, 40, 21);
        const alms = { q: 20, r: 20, type: 'almshouse' };
        tiles[20][20].customBuilding = { defId: 'almshouse_stone' };
        const keep = InnerMap._findPassableAdjacentTile;
        InnerMap._findPassableAdjacentTile = (q, r) => ({ q, r: r + 1 });
        try {
            InnerMapTownWorld._outer = tiles;
            const A = { center: { q: 20, r: 30 }, R: 15, square: [], streets: [] };
            const line = InnerMapTownWorld._breadLine(A, [alms], 6, alms);
            expect(line.length).toBe(6);
            expect(line[0]).toMatchObject({ q: 20, r: 21 });
            // (the keeper faces down the line; each in it faces the one before)
            const { InnerMapCharacters } = await import('../ui/innerMapCharacters.js');
            expect(line[0].facing).toBe(InnerMapCharacters.getDirection(0, 1));
            for (let i = 1; i < line.length; i++) expect(Math.abs(line[i].q - line[i - 1].q) + Math.abs(line[i].r - line[i - 1].r)).toBe(1);
        } finally { InnerMap._findPassableAdjacentTile = keep; }
        // The keeper's rows: a few coins into the box now, or the almshouse's card
        const npc = { name: 'Brother Ambrose', _tw: { kind: 'alms_keeper', key: 'alms_keeper:0', i: 0 } };
        const game = { player: { gold: 50, q: 4, r: 7, name: 'Ada' }, world: { day: 5, getTile: () => null }, ui: { showNotification() {}, updateStats() {} } };
        const items = InnerMapTownWorld.personItems(game, [npc]);
        const gift = items.find(x => x.action === 'tw_dole_gift');
        expect(gift).toBeTruthy();
        expect(items.some(x => x.action === 'tw_dole')).toBe(true);
        const s = base({ poor: { box: 5, given: 300, almshouse: { by: 'player' } } });
        InnerMap._currentWorldTileRef = { settlement: s };
        expect(InnerMapTownWorld.handle(game, gift)).toBe(true);
        expect(game.player.gold).toBe(40);
        expect(s.poor.box).toBe(15);
        // (the dole's own queuers take a coin as the beggars do)
        const q = InnerMapTownWorld.personItems(game, [{ _tw: { kind: 'dole', key: 'dole:0', i: 0 } }]);
        expect(q.some(x => x.action === 'tw_alms')).toBe(true);
        InnerMap._currentWorldTileRef = null;
    });
});

describe('2. the almshouse stands by the church', () => {
    it("a packed town's plan keeps open ground by its church; once endowed the almshouse stands there, a few tiles from it", () => {
        let near = 0, n = 0;
        for (const [culture, type, q, r] of [['Imperial', 'town', 9, 14], ['Nordic', 'city', 12, 5], ['Desert', 'capital', 20, 30], ['Mountain', 'city', 9, 14], ['Arcane', 'town', 20, 30], ['Religious', 'capital', 12, 5]]) {
            const plain = town(type, culture, q, r);
            const ground = plain.tiles._almsGround;
            expect(ground, `${culture} ${type}`).toBeTruthy();
            // (open till then: nothing built on it)
            for (let y = ground.r0; y <= ground.r1; y++) for (let x = ground.q0; x <= ground.q1; x++) {
                expect(plain.tiles[y][x].customBuilding || plain.tiles[y][x].customBuildingPart).toBeFalsy();
                expect(plain.tiles[y][x]._almsGround).toBe(`${ground.q},${ground.r}`);
            }
            expect(plain.tiles[ground.r + 1][ground.q].isRoad).toBe(true);
            const g = town(type, culture, q, r, { poor: { box: 50, given: 300, almshouse: { by: 'player' } } });
            const at = TownAlmshouse.find(g.tiles);
            expect(at).toBeTruthy();
            const B = TownMarks._buildings(g.tiles);
            const ab = B.find(b => b.q === at.q && b.r === at.r);
            const holy = B.filter(b => ['church', 'temple', 'chapel'].includes(b.def.buildingType));
            const gap = Math.min(...holy.map(h => gapOf(ab, h)));
            n++;
            if (gap <= 8) near++;
            expect(g.settlement.poor.almshouse.at).toBe('ground');
        }
        expect(near).toBe(n);
        // (a village keeps none)
        expect(town('village', 'Imperial', 9, 14).tiles._almsGround).toBe(null);
    }, 300000);

    it('an older plan with houses too narrow for it near the church: two of them side by side are bought together', () => {
        const tiles = grid(60, 40, 22);
        // a church at the west end, then a row of narrow houses along the street
        const church = CustomBuildings.getByType('church').find(d => d.meta && d.bounds && d.bounds.maxRow <= 0 && !d.culture);
        const narrow = CustomBuildings.getBuilding('rowhouse_1');
        expect(church && narrow).toBeTruthy();
        const cw = church.bounds.maxCol - church.bounds.minCol + 1, nw = narrow.bounds.maxCol - narrow.bounds.minCol + 1;
        const cq = 4 - church.bounds.minCol;
        TownMarks._stand(tiles, church, cq, 21);
        let x = 4 + cw + 1;
        const anchors = [];
        while (x + nw < 58) { const q = x - narrow.bounds.minCol; TownMarks._stand(tiles, narrow, q, 21); anchors.push(q); x += nw + 1; }
        const s = { name: 'Pairby', q: 1, r: 1, poor: { almshouse: { by: 'player' } } };
        const put = TownAlmshouse.lay(tiles, s);
        expect(put).toBeTruthy();
        expect(s.poor.almshouse.at).toMatch(/^pair:/);
        // (the two houses are gone, the almshouse stands where they stood, its door on the street)
        const def = CustomBuildings.getBuilding(put.defId);
        const door = def.meta.find(m => m.door);
        expect(tiles[put.r + door.r + 1][put.q + door.q].isRoad).toBe(true);
        const left = anchors.filter(q => tiles[21][q].customBuilding && tiles[21][q].customBuilding.defId === narrow.id).length;
        expect(left).toBe(anchors.length - 2);
        // (the same pair the next visit)
        const tiles2 = grid(60, 40, 22);
        TownMarks._stand(tiles2, church, cq, 21);
        for (const q of anchors) TownMarks._stand(tiles2, narrow, q, 21);
        expect(TownAlmshouse.lay(tiles2, s)).toEqual(put);
    });
});

describe('3. the count of dwellings agrees with the plan', () => {
    it('the plan\'s tenements and terraces are counted, once a plan; a new plan undoes the last', () => {
        const s = { name: 'Countby', type: 'city', population: 700, housing: { v: 1, d: { house: 90, cottage: 10 }, plots: 110, q: [] } };
        TownHousing._cache(s, s.housing);
        const cap0 = TownHousing.capacity(s);
        const adj = TownHousing.notePlan(s, { house: 16, rowhouse: 2, tenement: 2 });
        expect(s.housing.d.tenement).toBe(10);
        expect(s.housing.d.row).toBe(10);
        expect(s.housing.d.house + s.housing.d.cottage).toBe(80);
        expect(adj.tenement).toBe(10);
        expect(TownHousing.capacity(s)).toBeGreaterThan(cap0);
        // (the same plan on the next visit: nothing more)
        expect(TownHousing.notePlan(s, { house: 16, rowhouse: 2, tenement: 2 })).toEqual({});
        expect(s.housing.d.tenement).toBe(10);
        // (a plan drawing none: back to houses, the first plan's change undone)
        TownHousing.notePlan(s, { house: 20, rowhouse: 0, tenement: 0 });
        expect(s.housing.d.tenement || 0).toBe(0);
        expect(s.housing.d.row || 0).toBe(0);
        expect(s.housing.d.house).toBe(90);
        expect(s.housing.d.cottage).toBe(10);
    });

    it('dwellings rebuilt since (shown as rebuilt houses on the map) and the faubourg\'s are left aside', () => {
        const s = { name: 'Rebuiltby', type: 'city', population: 700, housing: { v: 1, d: { house: 80, tenement: 20 }, plots: 110, q: [], rd: { n: 20, by: { tenement: 20 } } } };
        TownHousing.notePlan(s, { house: 18, rowhouse: 0, tenement: 2 });
        // (the plan's 10% of the 80 planned: 8 tenements more on top of the 20 rebuilt)
        expect(s.housing.d.tenement).toBe(28);
        expect(s.housing.d.house).toBe(72);
    });

    it('laying a city\'s map brings its count to the plan\'s shares', () => {
        const g = town('city', 'Imperial', 9, 14);
        const census = TownRebuilds.planCensus(g.tiles);
        const all = census.house + census.rowhouse + census.tenement;
        expect(census.tenement + census.rowhouse).toBeGreaterThan(0);
        const s = { ...g.settlement, housing: { v: 1, d: { house: 300 }, plots: 330, q: [] } };
        TownRebuilds.notePlan(g.tiles, s);
        const d = s.housing.d;
        const tot = Object.values(d).reduce((a, b) => a + b, 0);
        expect(tot).toBe(300);
        expect(Math.abs((d.tenement || 0) / tot - census.tenement / all)).toBeLessThan(0.01);
        expect(Math.abs((d.row || 0) / tot - census.rowhouse / all)).toBeLessThan(0.01);
    }, 120000);
});

/** A walled capital building outside its walls, its own map with no room left for a lane. */
function walledCapital() {
    const { world, at } = mkWorld();
    const s = placeTown(at, 20, 20, { name: 'Highwall', type: 'capital', population: 26000, culture: 'Imperial' });
    TownHousing.ensure(s);
    TownEras.ensure(world, s);
    s.townEra.walls = { kind: 'stone', year: 700 };
    const L = TownLand.refresh(world, s, 10);
    L.sub = { name: 'Highwall Without', day: 10, d: { shack: 8, hovel: 10, cottage: 16, row: 6, house: 4 } };
    for (const [id, n] of Object.entries(L.sub.d)) s.housing.d[id] = (s.housing.d[id] || 0) + n;
    TownHousing._cache(s, s.housing);
    // (the walls leave the town's own map no room: the survey finds no lot there)
    ArrivalCamps.setSurveyor((w, q, r) => (q === 20 && r === 20 ? [] : InnerMap.surveyGrowth(w, q, r)));
    return { world, at, s, L, tile: at(20, 20) };
}

describe("4. a capital's faubourg on the next hex's street map", () => {
    it('no room on its own map: its lane is laid on the next hex, by the edge towards the town, its plots granted', () => {
        const g = walledCapital();
        const st = TownSprawl._suburbStreets(g.world, g.s, 20);
        expect(st).toBeTruthy();
        expect(st.hex).toBe(g.L.sub.off);
        expect(st.unsurveyed).toBeUndefined();
        expect(st.lots.length).toBeGreaterThanOrEqual(6);
        for (const id of st.lots) expect(g.s.lotBook.lots[id].built.kind).toBe('suburb');
        // (the hex is no longer free for a village of the town's)
        expect(TownLand.freeHexes(g.world, g.s).some(h => `${h.q},${h.r}` === st.hex)).toBe(false);
        const [hq, hr] = st.hex.split(',').map(Number);
        const f = TownGrowth.faubourgFor(g.world, hq, hr);
        expect(f.parent).toBe(g.s);
        expect(f.streets.map(x => x.id)).toEqual([st.id]);
        // On that hex's map: its plots by the edge towards the town, a lane, a way out to the edge
        const tiles = genMap(g.at(hq, hr), hq, hr, g.world);
        expect(tiles._faubourg).toMatchObject({ q: 20, r: 20 });
        const lots = (tiles._lots || []).filter(l => st.lots.includes(l.id));
        expect(lots.length).toBe(st.lots.length);
        const H = tiles.length, W = tiles[0].length;
        const edge = f.side === 'N' ? l => l.r0 : f.side === 'S' ? l => H - 1 - l.r1 : f.side === 'E' ? l => W - 1 - l.q1 : l => l.q0;
        for (const l of lots) expect(edge(l), `${l.id} ${f.side}`).toBeLessThan(40);
        expect(tiles.some(row => row.some(t => t.isRoad))).toBe(true);
        // The plots' houses stand on entering, from the town's lot book; the plots aren't for sale
        InnerMap.tiles = tiles;
        InnerMap._currentWorldTileRef = g.at(hq, hr);
        InnerMap._faubourgOf = g.s;
        InnerMap._raiseLotBuildings(g.s, 30);
        let stood = 0;
        for (const row of tiles) for (const t of row) if (t.customBuilding && st.lots.includes(t.customBuilding.lotId)) stood++;
        expect(stood).toBeGreaterThanOrEqual(Math.ceil(st.lots.length * 0.6));
        const l0 = lots[0];
        const la = InnerMap.lotAt(l0.q0, l0.r0);
        if (la) expect(la.forSale).toBe(false);
        // (the town's own map draws none of it)
        const own = genMap(g.tile, 20, 20, g.world);
        expect((own._lots || []).some(l => st.lots.includes(l.id))).toBe(false);
        // (the next lane goes straight to the next hex, beside the first)
        const st2 = TownSprawl._suburbStreets(g.world, g.s, 200);
        if (st2) {
            expect(st2.hex).toBe(st.hex);
            const t2 = genMap(g.at(hq, hr), hq, hr, g.world);
            const a = (t2._lots || []).filter(l => st.lots.includes(l.id)).map(l => `${l.id}:${l.q0},${l.r0}`);
            expect(a).toEqual(lots.map(l => `${l.id}:${l.q0},${l.r0}`));
        }
        InnerMap._faubourgOf = null;
        InnerMap._currentWorldTileRef = null;
    }, 240000);

    it('the hex map is laid anew when a lane is added (its stamp), and the same each visit', () => {
        const g = walledCapital();
        const st = TownSprawl._suburbStreets(g.world, g.s, 20);
        const [hq, hr] = st.hex.split(',').map(Number);
        const a = TownGrowth.faubourgStamp(g.world, hq, hr);
        expect(a).toMatch(/^\|fb20,20:1$/);
        expect(TownGrowth.faubourgStamp(g.world, hq + 5, hr + 5)).toBe('');
        const t1 = genMap(g.at(hq, hr), hq, hr, g.world), t2 = genMap(g.at(hq, hr), hq, hr, g.world);
        expect(t1._lots.map(l => `${l.id}@${l.q0},${l.r0}`)).toEqual(t2._lots.map(l => `${l.id}@${l.q0},${l.r0}`));
    }, 240000);
});

describe('5. a quarter on the next hex trades at its town\'s market', () => {
    it('marketOf / marketTile: the parent\'s for a quarter, its own for any other town', () => {
        const { world, at } = mkWorld();
        const p = placeTown(at, 10, 10, { name: 'Mother', type: 'city', population: 9000 });
        const v = placeTown(at, 11, 10, { name: 'Mother Without', type: 'village', population: 300, suburbOf: { q: 10, r: 10, name: 'Mother' } });
        const lone = placeTown(at, 14, 14, { name: 'Lone', type: 'village', population: 200 });
        expect(TownLand.marketOf(world, v)).toBe(p);
        expect(TownLand.marketOf(world, p)).toBe(p);
        expect(TownLand.marketOf(world, lone)).toBe(lone);
        expect(TownLand.marketTile(world, at(11, 10))).toBe(at(10, 10));
        expect(TownLand.marketTile(world, at(14, 14))).toBe(at(14, 14));
        // (a satellite is its own place)
        const sat = placeTown(at, 9, 10, { name: 'Little Mother', type: 'village', population: 100, satelliteOf: { q: 10, r: 10 } });
        expect(TownLand.marketOf(world, sat)).toBe(sat);
    });

    it("the market window in a quarter is the town's: its goods, its name, a line saying so", async () => {
        const { world, at } = mkWorld();
        const p = placeTown(at, 10, 10, { name: 'Mother', type: 'city', population: 9000 });
        placeTown(at, 11, 10, { name: 'Mother Without', type: 'village', population: 300, suburbOf: { q: 10, r: 10, name: 'Mother' } });
        SettlementMarket.add(p, 'wood', 500);
        const { ActionMenu } = await import('../ui/actionMenu.js');
        let title = null, html = null;
        const game = { world, player: { q: 11, r: 10, gold: 100, inventory: {} }, ui: { showCustomPanel: (t, h) => { title = t; html = h; }, setPanelNav() {}, showNotification() {} } };
        globalThis.window = globalThis.window || globalThis;
        ActionMenu.showTradeMenu(game, at(11, 10), 'buy');
        expect(title).toMatch(/Mother$/);
        expect(html).toMatch(/Mother Without is a quarter of Mother/);
        expect(globalThis.window.currentTile).toBe(at(10, 10));
    }, 60000);
});

describe('6. lean-tos and shacks for the poorest of the faubourg', () => {
    it('kit-composed designs, small and low, never picked as a town\'s house', () => {
        const all = CustomBuildings.getByType('house');
        const lean = all.filter(d => d.style === 'leanto'), shack = all.filter(d => d.style === 'shack');
        expect(lean.length).toBeGreaterThanOrEqual(3);
        expect(shack.length).toBeGreaterThanOrEqual(2);
        for (const d of [...lean, ...shack]) {
            expect(d.tags).toContain('composed');
            expect(CustomBuildings.isShack(d)).toBe(true);
            expect(d.bounds.maxCol - d.bounds.minCol + 1).toBe(3);
            expect(d.bounds.maxRow - d.bounds.minRow + 1).toBeLessThanOrEqual(d.style === 'leanto' ? 3 : 4);
            expect(d.meta.some(m => m.door)).toBe(true);
        }
        expect(CustomBuildings.getAllForSettlement('village', () => 0.5).some(d => CustomBuildings.isShack(d))).toBe(false);
        const B = TownMarks._buildings(town('town', 'Imperial', 9, 14).tiles);
        expect(B.some(b => CustomBuildings.isShack(b.def))).toBe(false);
        const B2 = TownMarks._buildings(town('town', null, 9, 14).tiles);
        expect(B2.some(b => CustomBuildings.isShack(b.def))).toBe(false);
        // (a shack is built only outside the walls: the suburb's mix)
        expect(TownHousing.allowedOutside({ type: 'capital' }, 'shack')).toBe(true);
        expect(TownHousing.allowed({ type: 'capital', townEra: { history: [['stone', 1]] } }, 'shack')).toBe(false);
        expect(Object.keys(TownHousing.config().suburb.mix)).toContain('shack');
    }, 120000);

    it("a shack plot's lean-to is propped against its neighbour's wall", () => {
        const tiles = grid(50, 30, 21);
        const lots = [
            { id: 'g1a', q0: 10, q1: 14, r0: 16, r1: 20, w: 5, h: 5, gate: 'south' },
            { id: 'g1b', q0: 16, q1: 20, r0: 16, r1: 20, w: 5, h: 5, gate: 'south' },
        ];
        for (const l of lots) for (let r = l.r0; r <= l.r1; r++) for (let q = l.q0; q <= l.q1; q++) tiles[r][q]._lot = l.id;
        tiles._lots = lots;
        const s = { name: 'Leanby', lotBook: { lots: {
            g1a: { granted: true, built: { type: 'house', dwelling: 'hovel', kind: 'suburb' } },
            g1b: { granted: true, built: { type: 'house', dwelling: 'shack', kind: 'suburb' } },
        }, vacancies: {} } };
        InnerMap.tiles = tiles;
        InnerMap._currentWorldTileRef = { settlement: s };
        InnerMap._raiseLotBuildings(s, 10);
        const stood = TownMarks._buildings(tiles).map(b => ({ ...b, lot: tiles[b.r][b.q].customBuilding.lotId }));
        const house = stood.find(b => b.lot === 'g1a'), lean = stood.find(b => b.lot === 'g1b');
        expect(house && lean).toBeTruthy();
        expect(lean.def.style).toBe('leanto');
        expect(tiles[lean.r][lean.q].customBuilding.leanTo).toBe('west');
        // wall to wall: no column between them
        expect(lean.x0 - house.x1).toBe(1);
        // a foot on its own plot, its door on the street
        expect(lean.x1).toBeGreaterThanOrEqual(16);
        const door = lean.def.meta.find(m => m.door);
        expect(tiles[lean.r + door.r + 1][lean.q + door.q].isRoad).toBe(true);
        InnerMap._currentWorldTileRef = null;
    });
});

describe("7. townSprawl's hash", () => {
    it('names spread over the patterns and households\' order turns with the town', () => {
        const world = { getSettlementViews: () => [], getTile: () => null };
        const seen = new Set();
        for (let i = 0; i < 40; i++) seen.add(TownSprawl._name(world, { name: `Town${i}` }, ['A {p}', 'B {p}', 'C {p}', 'D {p}', 'E {p}'], 'sat0').split(' ')[0]);
        expect(seen.size).toBeGreaterThanOrEqual(4);
        // (the same town, the same name)
        expect(TownSprawl._name(world, { name: 'Town3' }, ['A {p}', 'B {p}', 'C {p}'], 'sub')).toBe(TownSprawl._name(world, { name: 'Town3' }, ['A {p}', 'B {p}', 'C {p}'], 'sub'));
        // (and no longer the old low-digit hash: it is the towns' markHash)
        const src = fs.readFileSync('src/systems/townSprawl.js', 'utf8');
        expect(src).toMatch(/const _h = markHash;/);
        expect(src).not.toMatch(/Utils\.hashStr\(/);
    });
});

describe('8. shadows across lower roofs', () => {
    const tall = () => CustomBuildings.getByType('tenement').find(d => d.meta && d.bounds && !/_low_/.test(d.id));
    const low = () => CustomBuildings.getBuilding('hovel_1');

    it('a tall building throws its shadow on a lower neighbour on the sun\'s far side, not on one the sun is behind', () => {
        const T = tall(), L = low();
        const fT = CustomBuildings.footprint(T), fL = CustomBuildings.footprint(L);
        expect(T.bounds.minRow).toBeLessThan(L.bounds.minRow - 1);
        const w = T.bounds.maxCol - T.bounds.minCol + 1;
        // the tall one just east of the low one (dq > 0): its morning shadow (west) falls on it
        const dq = Math.ceil(w / 2) + 2;
        const morning = Depth.roofShadow(T, fT, L, fL, dq, 0, 8);
        expect(morning).toBeTruthy();
        expect(morning.outer.length).toBe(12);
        // ...its evening shadow goes east, away from it
        expect(Depth.roofShadow(T, fT, L, fL, dq, 0, 16.5)).toBe(null);
        // the low one never shades the tall; none by night; none from one as low
        expect(Depth.roofShadow(L, fL, T, fT, -dq, 0, 16.5)).toBe(null);
        expect(Depth.roofShadow(T, fT, L, fL, dq, 0, 22)).toBe(null);
        expect(Depth.roofShadow(L, fL, L, fL, 3, 0, 8)).toBe(null);
        // far off: nothing
        expect(Depth.roofShadow(T, fT, L, fL, 40, 0, 8)).toBe(null);
    });

    it('the receiver is clipped to its own cells: a rect per column, its top cell to its ground', () => {
        const L = low();
        const spans = Depth.columnSpans(L);
        expect(spans.length).toBe(L.bounds.maxCol - L.bounds.minCol + 1);
        for (const [x0, y0, x1, y1] of spans) {
            expect(x1 - x0).toBe(1);
            expect(y1).toBe(1);
            expect(y0).toBeGreaterThanOrEqual(L.bounds.minRow);
        }
        expect(Depth.columnSpans(L)).toBe(spans);
        // (sweepRect: the hull of a rect and the rect moved)
        expect(Depth.sweepRect(0, 0, 1, 1, -2, -1).length).toBe(12);
    });
});
