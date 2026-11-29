/**
 * When the ground runs out, round two (world/townLand.js, world/townHousing.js,
 * world/townGrowth.js, systems/townSprawl.js, systems/arrivalCamps.js,
 * world/innerMap/lots.js, world/customBuildings.js / customObjects.js):
 *   1. the soak harness builds a current-generation world on request (EG_GEN=modern);
 *   2. a capital's suburb shows on its street map: where its walls take nearly the
 *      whole map, a lane along the outside of the walls in the strip by the map's edge;
 *   3. the town inside its walls goes on rebuilding denser while the faubourg grows,
 *      and rents inside are dearer;
 *   4. suburb plots stand as poor designs (hovels, crofts, cottages, timber rows);
 *   5. a quarter on the next hex belongs to its town: raided first when a host comes,
 *      one market with it, counted with it in the panels;
 *   6. camps form of the newcomers the town's houses and rooms can't take
 *      (TownHousing.room), and its crowding and hunger weigh on them;
 *   7. a street is surveyed headless and before any street map loaded the designs.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import fs from 'fs';

let InnerMap, DataLoader, Utils, Hex, TownHousing, TownLand, TownSprawl, TownGrowth, TownEras, ArrivalCamps, SettlementMarket, CustomBuildings, CustomObjects, KingdomAI, MarketDynamics, harness;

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
    ({ Hex } = await import('../core/hex.js'));
    ({ TownHousing } = await import('../world/townHousing.js'));
    ({ TownLand } = await import('../world/townLand.js'));
    ({ TownSprawl } = await import('../systems/townSprawl.js'));
    ({ TownGrowth } = await import('../world/townGrowth.js'));
    ({ TownEras } = await import('../world/townEras.js'));
    ({ ArrivalCamps } = await import('../systems/arrivalCamps.js'));
    ({ SettlementMarket } = await import('../world/settlementMarket.js'));
    ({ CustomBuildings } = await import('../world/customBuildings.js'));
    ({ CustomObjects } = await import('../world/customObjects.js'));
    ({ KingdomAI } = await import('../world/kingdomAI.js'));
    ({ MarketDynamics } = await import('../systems/marketDynamics.js'));
    CustomBuildings.reset(); await CustomBuildings.loadAll();
    CustomObjects.reset(); await CustomObjects.loadAll();
}, 120000);

beforeEach(() => {
    Utils.setSeed(11);
    ArrivalCamps.setSurveyor(null);
});

/** A little world of hexes: `hexes` { 'q,r': { terrain, ...tile } }, every other hex grassland. */
function mkWorld(hexes = {}, opts = {}) {
    const tiles = new Map();
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'grassland', passable: true }, elevation: 0.5, temperature: 0.55, moisture: 0.5, kingdom: null, ...(hexes[k] || {}) });
        return tiles.get(k);
    };
    const world = {
        day: 10, year: 900, baseYear: 853, season: 'Spring', generationParams: { seed: 31, terrainGen: opts.gen || 8 }, activeEvents: [], events: [], kingdoms: opts.kingdoms || [],
        getTile: (q, r) => at(q, r),
        getSettlementViews: () => [...tiles.values()].filter(t => t.settlement).map(t => { t.settlement.q = t.q; t.settlement.r = t.r; return t.settlement; }),
        getKingdom: (id) => (opts.kingdoms || []).find(k => k.id === id) || null,
        invalidateSettlements() {},
    };
    return { world, at };
}

function placeTown(world, at, q, r, s) {
    const t = at(q, r);
    t.settlement = { q, r, economy: { gold: 2000, food: 5000, goods: 0 }, ...s };
    SettlementMarket.ensure(t.settlement);
    for (const g of ['wood', 'planks', 'stone']) SettlementMarket.add(t.settlement, g, 2000);
    return t.settlement;
}

function genMap(tile, q, r, world) {
    InnerMap.initialize(DataLoader._gamedata.innerMap || JSON.parse(fs.readFileSync('data/innerMap.json', 'utf8')));
    InnerMap._cache = {};
    InnerMap.season = 'summer';
    InnerMap.width = InnerMap.height = InnerMap.INNER_MAP_SIZE;
    return InnerMap.generate(tile, q, r, { world, player: { ships: [] } });
}

/** A walled capital whose stone walls take nearly all its street map, building outside them. */
function walledCapital() {
    const { world, at } = mkWorld();
    const s = placeTown(world, at, 20, 20, { name: 'Highwall', type: 'capital', population: 26000, culture: 'Imperial' });
    TownHousing.ensure(s);
    TownEras.ensure(world, s);
    s.townEra.walls = { kind: 'stone', year: 700 };
    const L = TownLand.refresh(world, s, 10);
    L.sub = { name: 'Highwall Without', day: 10, d: { hovel: 12, cottage: 20, row: 6, house: 4 } };
    for (const [id, n] of Object.entries(L.sub.d)) s.housing.d[id] = (s.housing.d[id] || 0) + n;
    TownHousing._cache(s, s.housing);
    return { world, at, s, L, tile: at(20, 20) };
}

describe('1. the soak on a current-generation world', () => {
    it("EG_GEN=modern: the New Game sheet's generator (terrainGen 17), its towns walled and aging", () => {
        expect(harness.genParams()).toEqual({});
        const P = harness.genParams('modern');
        expect(P.terrainGen).toBeGreaterThanOrEqual(8);
        expect(P.kingdomCount).toBe(harness.GEN.kingdomCount);
        expect(P.seed).toBeUndefined();
        const g = harness.newGame(101, P);
        expect(TownEras.enabled(g.world)).toBe(true);
        const caps = g.world.getSettlementViews().filter(v => v.type === 'capital');
        expect(caps.length).toBeGreaterThan(0);
        const walled = caps.filter(v => { const st = TownEras.ensure(g.world, g.world.getTile(v.q, v.r).settlement); return st && st.walls; });
        expect(walled.length).toBeGreaterThan(0);
    }, 60000);
});

describe("2 & 4. a capital's faubourg on its street map, in poor houses", () => {
    it('lays its lanes in the strip between the walls and the map edge, every lot outside the walls, the same every time', () => {
        const g = walledCapital();
        ArrivalCamps.setSurveyor((world, q, r) => InnerMap.surveyGrowth(world, q, r));
        const st = TownSprawl._suburbStreets(g.world, g.s, 20);
        expect(st).toBeTruthy();
        expect(st.suburb).toBe(1);
        expect(st.unsurveyed).toBeUndefined();
        expect(st.lw).toBe(TownHousing.config().suburb.lot.w);
        expect(st.lots.length).toBeGreaterThanOrEqual(4);
        const tiles = genMap(g.tile, 20, 20, g.world);
        const box = tiles._townWalls && tiles._townWalls.box;
        expect(box).toBeTruthy();
        // (the walls take nearly the whole map: no ordinary street fits outside them)
        expect(box.r0 < 16 || box.r1 > tiles.length - 17).toBe(true);
        const lots = (tiles._lots || []).filter(l => st.lots.includes(l.id));
        expect(lots.length).toBe(st.lots.length);
        for (const l of lots) {
            const outside = l.q1 < box.q0 || l.q0 > box.q1 || l.r1 < box.r0 || l.r0 > box.r1;
            expect(outside, `${l.id} ${JSON.stringify(l)} box ${JSON.stringify(box)}`).toBe(true);
            expect(l.q1 - l.q0 + 1).toBe(st.lw);
        }
        // its lane runs along them, a road
        const lane = lots[0].gate === 'south' ? lots[0].r1 + 1 : lots[0].r0 - 1;
        expect(tiles[lane][lots[0].q0].isRoad).toBe(true);
        // the same again on the next visit
        const again = genMap(g.tile, 20, 20, g.world);
        expect((again._lots || []).filter(l => st.lots.includes(l.id)).map(l => `${l.id}:${l.q0},${l.r0}`))
            .toEqual(lots.map(l => `${l.id}:${l.q0},${l.r0}`));
    }, 120000);

    it('its plots are built as the suburb mix has it and stand as hovels, crofts, cottages and timber rows', () => {
        const g = walledCapital();
        ArrivalCamps.setSurveyor((world, q, r) => InnerMap.surveyGrowth(world, q, r));
        const st = TownSprawl._suburbStreets(g.world, g.s, 20);
        const book = g.s.lotBook.lots;
        const kinds = st.lots.map(id => book[id].built.dwelling);
        for (const k of kinds) expect(Object.keys(TownHousing.config().suburb.mix)).toContain(k);
        // (hash-picked: the same lot, the same house)
        expect(TownSprawl.suburbDwelling(g.s, st.lots[0])).toBe(kinds[0]);
        const tiles = genMap(g.tile, 20, 20, g.world);
        InnerMap.tiles = tiles;
        InnerMap._currentWorldTileRef = g.tile;
        InnerMap._raiseLotBuildings(g.s, 30);
        const poor = new Set(['hovel', 'hut', 'croft', 'cottage', 'row', 'timbered', 'leanto', 'shack']);
        let stood = 0;
        for (const row of tiles) for (const t of row) {
            const cb = t.customBuilding;
            if (!cb || !cb.lotId || !st.lots.includes(cb.lotId)) continue;
            const def = CustomBuildings.getBuilding(cb.defId);
            stood++;
            expect(poor.has(def.style), `${cb.lotId} ${def.id} ${def.style}`).toBe(true);
        }
        expect(stood).toBeGreaterThanOrEqual(Math.ceil(st.lots.length * 0.6));
    }, 120000);
});

describe('3. rebuilding inside the walls goes on while the faubourg grows', () => {
    it('a crowded walled town building outside still pulls down old houses inside for denser ones; rents inside are dearer', () => {
        const g = walledCapital();
        const h = g.s.housing;
        // its walls' ground all built over (old cottages among it), the faubourg with ground to spare
        h.d.cottage = (h.d.cottage || 0) + 60;
        TownHousing._cache(g.s, h);
        if (h.foot < g.L.wall) { h.d.cottage += Math.ceil(g.L.wall - h.foot) + 5; TownHousing._cache(g.s, h); }
        h.plots = Math.round(h.foot * 1.3);
        g.s.population = Math.round(TownHousing.capacity(g.s) * 0.98);
        expect(TownHousing.buildsOutside(g.s)).toBe(true);
        expect(TownHousing.landFull(g.s)).toBe(false);
        const res = TownHousing.week(g.s, 30);
        expect(res.razed.length).toBeGreaterThan(0);
        // (inside the walls, not the faubourg's poor)
        const subC = g.L.sub.d.cottage || 0;
        expect(subC).toBe(20);
        // not crowded: no rebuilding
        const g2 = walledCapital();
        g2.s.housing.d.cottage += Math.max(0, Math.ceil(g2.L.wall - g2.s.housing.foot) + 5);
        TownHousing._cache(g2.s, g2.s.housing);
        g2.s.population = Math.round(TownHousing.capacity(g2.s) * 0.7);
        expect(TownHousing.week(g2.s, 30).razed.length).toBe(0);
        // the rents within the walls
        const rentOut = TownHousing.rentMult(g.s);
        const sub = g.L.sub;
        g.L.sub = null;
        const rentIn = TownHousing.rentMult(g.s);
        g.L.sub = sub;
        expect(rentOut).toBeGreaterThan(rentIn);
    });
});

describe('5. a quarter on the next hex belongs to its town', () => {
    function quarterTown() {
        const kingdoms = [{ id: 1, name: 'Ardmark', territory: [{ q: 20, r: 20 }], wars: [2], warState: { 2: {} }, isAlive: true }, { id: 2, name: 'Fenmoor', territory: [], wars: [1], warState: { 1: {} }, isAlive: true }];
        const { world, at } = mkWorld({}, { kingdoms });
        const s = placeTown(world, at, 20, 20, { name: 'Highwall', type: 'city', population: 8000, kingdom: 1 });
        at(20, 20).kingdom = 1;
        TownHousing.ensure(s);
        TownLand.refresh(world, s, 10);
        const fx = TownLand.freeHexes(world, s)[0];
        const v = TownSprawl._found(world, null, s, fx, 'Highwall Without', 300, 10, 'suburb');
        TownHousing.ensure(v);
        s.housing.land.subAt = `${v.q},${v.r}`;
        SettlementMarket.ensure(v);
        for (const gd of ['wood', 'planks', 'grain']) if (SettlementMarket.tracks(gd)) SettlementMarket.add(v, gd, 400);
        return { world, at, s, v, kingdoms };
    }

    it('parentOf / quarterOf / whole: counted with its town ("X Without, a quarter of X")', () => {
        const g = quarterTown();
        expect(TownLand.parentOf(g.world, g.v)).toBe(g.s);
        expect(TownLand.quarterOf(g.world, g.s)).toBe(g.v);
        expect(TownLand.parentOf(g.world, g.s)).toBe(null);
        const w = TownLand.whole(g.world, g.v);
        expect(w.people).toBe(Math.round(g.s.population + g.v.population));
        expect(w.line).toContain('Highwall Without, a quarter of Highwall');
        expect(TownLand.whole(g.world, g.s).line).toContain('a quarter of Highwall');
    });

    it('a host coming up to the walls falls on the quarter first; not again within the month', () => {
        const g = quarterTown();
        const pop0 = g.v.population, town0 = g.s.population;
        const stock0 = SettlementMarket.stock(g.v, 'wood');
        const houses0 = Object.values(g.v.housing.d).reduce((a, b) => a + b, 0);
        const [att, def] = g.kingdoms[1] ? [g.kingdoms[1], g.kingdoms[0]] : [];
        att.territory = [];
        def.territory = [{ q: 20, r: 20 }];
        const f = KingdomAI.noteFront(att, def, g.world, 20, 20, true);
        expect(f && f.siege).toBe(true);
        expect(g.v.population).toBeLessThan(pop0);
        expect(g.s.population).toBe(town0);
        expect(SettlementMarket.stock(g.v, 'wood')).toBeLessThan(stock0);
        expect(Object.values(g.v.housing.d).reduce((a, b) => a + b, 0)).toBeLessThan(houses0);
        expect(g.world.events.some(e => /Highwall Without/.test(e.text) && /before the walls/.test(e.text))).toBe(true);
        const after = g.v.population;
        expect(TownLand.raidQuarters(g.world, g.s, 20, 'Fenmoor')).toBe(null);
        expect(g.v.population).toBe(after);
        expect(TownLand.raidQuarters(g.world, g.s, 60, 'Fenmoor')).toBeTruthy();
    });

    it("a faubourg on the town's own hex is raided too: its houses, not the town's inside", () => {
        const g = walledCapital();
        const inside0 = Object.entries(g.s.housing.d).reduce((a, [id, n]) => a + n - (g.L.sub.d[id] || 0), 0);
        const out = TownLand.raidQuarters(g.world, g.s, 40, 'Raiders');
        expect(out.faubourg).toBe('Highwall Without');
        expect(out.houses).toBeGreaterThan(0);
        const inside1 = Object.entries(g.s.housing.d).reduce((a, [id, n]) => a + n - (g.L.sub.d[id] || 0), 0);
        expect(inside1).toBe(inside0);
    });

    it('one market with its town: their trade link costs next to nothing to haul and carries more', () => {
        const g = quarterTown();
        expect(MarketDynamics._quarterPair(g.v, g.s)).toBe(true);
        expect(MarketDynamics._quarterPair(g.s, g.v)).toBe(true);
        const far = placeTown(g.world, g.at, 23, 20, { name: 'Farby', type: 'town', population: 2000, kingdom: 1 });
        expect(MarketDynamics._quarterPair(g.s, far)).toBe(false);
        g.world.width = 200;
        const lives = g.world.getSettlementViews();
        const links = MarketDynamics._links(g.world, {}, lives, 10);
        const L = links.find(l => (l.a === g.s && l.b === g.v) || (l.a === g.v && l.b === g.s));
        expect(L).toBeTruthy();
        const S = TownHousing.config().suburb;
        const T = SettlementMarket.config().trade;
        expect(L.fr0).toBeLessThanOrEqual(T.perHex * Math.max(1, L.dist) * S.marketFriction + 1e-9);
        expect(L.base).toBeGreaterThan(T.capacity);
    });
});

describe('6. camps reckon with the town\'s housing', () => {
    function campTown(popOverCap) {
        const { world, at } = mkWorld();
        const s = placeTown(world, at, 5, 5, { name: 'Campby', type: 'town', population: 2000 });
        TownHousing.ensure(s);
        s.population = Math.round(TownHousing.capacity(s) + TownHousing.rooms(s) + popOverCap);
        return { world, at, s };
    }

    it('room is TownHousing.room (negative: sleeping rough); only the newcomers past it camp', () => {
        const a = campTown(-200);
        expect(ArrivalCamps.room(a.s)).toBe(TownHousing.room(a.s));
        expect(ArrivalCamps.roofless(a.s, 80)).toBe(0);
        const b = campTown(50);
        expect(ArrivalCamps.room(b.s)).toBeLessThan(0);
        expect(ArrivalCamps.roofless(b.s, 80)).toBe(50);
        expect(ArrivalCamps.roofless(b.s, 30)).toBe(30);
        // a town keeping no housing record: its empty houses' room (migr.vac)
        const c = { name: 'Bare', type: 'village', population: 100, migr: { vac: 0.1 } };
        expect(ArrivalCamps.room(c)).toBe(10);
        expect(ArrivalCamps.roofless(c, 25)).toBe(15);
    });

    it('a big arrival in a town with room makes no camp; in a full one, a camp of those it cannot house', () => {
        const a = campTown(-400);
        TownGrowth.noteArrival(a.s, 120, 10, 'Elsewhere', 'migrants');
        ArrivalCamps.processDay(a.world, null);
        expect(TownGrowth.camp(a.s)).toBe(null);
        const b = campTown(100);
        TownGrowth.noteArrival(b.s, 120, 10, 'Elsewhere', 'migrants');
        ArrivalCamps.processDay(b.world, null);
        const camp = TownGrowth.camp(b.s);
        expect(camp).toBeTruthy();
        expect(camp.n).toBe(100);
    });

    it("the town's hunger weighs on the camp: more thieving", () => {
        const b = campTown(100);
        TownGrowth.noteArrival(b.s, 160, 10, 'Elsewhere', 'migrants');
        ArrivalCamps.processDay(b.world, null);
        const camp = TownGrowth.camp(b.s);
        expect(camp).toBeTruthy();
        const crime0 = TownGrowth.campCrime(b.s);
        const theft0 = TownGrowth.campTheftMult(b.s);
        b.s.poor = { hunger: 0.3 };
        b.world.day = 11;
        ArrivalCamps.processDay(b.world, null);
        expect(camp.townHunger).toBeCloseTo(0.3, 3);
        expect(TownGrowth.campCrime(b.s)).toBeGreaterThan(crime0);
        expect(TownGrowth.campTheftMult(b.s)).toBeGreaterThanOrEqual(theft0);
    });

    it('a big camp sours a crowded, hungry town deeper than a roomy, fed one', () => {
        const M = TownGrowth.config().effects.mood;
        const run = (hunger) => {
            const b = campTown(400);
            TownGrowth.noteArrival(b.s, 400, 10, 'Elsewhere', 'migrants');
            ArrivalCamps.processDay(b.world, null);
            const camp = TownGrowth.camp(b.s);
            camp.since = -100;
            camp.townHunger = hunger;
            b.s.happiness = 50;
            for (let d = 12; d < 200; d++) ArrivalCamps._mood(b.s, camp, d);
            return 50 - b.s.happiness;
        };
        const hungry = run(0.3);
        expect(hungry).toBeGreaterThan(M.max);
        expect(hungry).toBeLessThanOrEqual(M.max * M.strainMax + 1e-6);
        expect(hungry).toBeGreaterThan(run(0));
    });
});

describe('7. a street surveyed headless, before any street map', () => {
    it('the designs load from the game data without their images; the survey works; loadAll adds nothing twice', async () => {
        CustomBuildings.reset();
        CustomObjects.reset();
        expect(CustomBuildings.defsReady()).toBe(false);
        const { world, at } = mkWorld();
        const s = placeTown(world, at, 9, 9, { name: 'Surveyby', type: 'town', population: 1800 });
        TownGrowth.addStreet(s, 5);
        const laid = InnerMap.surveyGrowth(world, 9, 9);
        expect(Array.isArray(laid)).toBe(true);
        expect(laid.length).toBeGreaterThan(0);
        expect(CustomBuildings.defsReady()).toBe(true);
        expect(CustomObjects.defsReady()).toBe(true);
        expect(CustomBuildings.isLoaded()).toBe(false);
        const houses = CustomBuildings.getByType('house').length;
        await CustomBuildings.loadAll();
        await CustomObjects.loadAll();
        expect(CustomBuildings.isLoaded()).toBe(true);
        expect(CustomBuildings.getByType('house').length).toBe(houses);
    }, 120000);

    it("so the harness's camp streets are surveyed: none is kept unsurveyed", () => {
        CustomBuildings.reset();
        CustomObjects.reset();
        const { world, at } = mkWorld();
        const s = placeTown(world, at, 9, 9, { name: 'Campford', type: 'town', population: 1800 });
        ArrivalCamps.setSurveyor((w, q, r) => InnerMap.surveyGrowth(w, q, r));
        TownHousing.ensure(s);
        s.population = Math.round(TownHousing.capacity(s) + TownHousing.rooms(s) + 90);
        for (const id of Object.keys(LotsOf(s))) delete LotsOf(s)[id];
        TownGrowth.noteArrival(s, 120, 10, 'Elsewhere', 'migrants');
        for (let d = 10; d < 40; d++) { world.day = d; ArrivalCamps.processDay(world, null); }
        const streets = TownGrowth.streets(s);
        expect(streets.length).toBeGreaterThan(0);
        expect(streets.every(st => !st.unsurveyed)).toBe(true);
    }, 120000);
});

function LotsOf(s) {
    if (!s.lotBook) s.lotBook = { lots: {} };
    return s.lotBook.lots;
}
