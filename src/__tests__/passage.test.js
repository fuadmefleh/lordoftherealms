/**
 * Passage as a passenger (systems/passage.js): a seat on a barge between
 * river towns (quick downstream, slow up, none while the river is frozen), a
 * berth on a merchant ship between ports (deck or cabin, food aboard bought
 * out of the port's market); the fare into the purse of the town the boat
 * sails from, freight over the allowance; the days passing one by one and the
 * landing; a missed boat, a death aboard, outlaws who rob the barge (the coin
 * into their hoard); the planner across water; all of it saved.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

let DataLoader, Passage, Player, SaveLoad, SettlementMarket, Utils;

beforeAll(async () => {
    const { loadData } = await import('./playtest/harness.js');
    await loadData();
    ({ DataLoader } = await import('../core/dataLoader.js'));
    ({ Utils } = await import('../core/utils.js'));
    ({ Passage } = await import('../systems/passage.js'));
    ({ Player } = await import('../player/player.js'));
    ({ SaveLoad } = await import('../systems/saveLoad.js'));
    ({ SettlementMarket } = await import('../world/settlementMarket.js'));
    // (the fixture's river is short — a brook by world/rivers.js's bands; here every river carries boats)
    DataLoader._gamedata.rivers = { ...(DataLoader._gamedata.rivers || {}), bands: { river: 1, great: 999 } };
}, 120000);

let basePassage;
beforeEach(() => {
    if (!basePassage) basePassage = DataLoader._gamedata.passage;
    DataLoader._gamedata.passage = JSON.parse(JSON.stringify(basePassage));
});

const PLAINS = { id: 'plains', passable: true, moveCost: 1 };
const OCEAN = { id: 'ocean', passable: false };

function views(tiles) {
    const out = [];
    for (const row of tiles) for (const t of row) if (t.settlement) { t.settlement.q = t.q; t.settlement.r = t.r; out.push(t.settlement); }
    return out;
}

/**
 * A 16 x 6 world of plains; a river along row 2 from q=1 to q=13 flowing east
 * into the sea at q=14; Upton on it at q=2, Downham at q=11.
 */
function riverWorld({ day = 40 } = {}) {
    const W = 16, H = 6;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        tiles.push([]);
        for (let q = 0; q < W; q++) {
            const t = { q, r, terrain: PLAINS, elevation: 0.5, hasRiver: false, explored: true, temperature: 0.6 };
            if (r === 2 && q >= 1 && q <= 13) { t.hasRiver = true; t.riverDir = 0; t.elevation = 0.6 - q * 0.02; }
            if (q >= 14) { t.terrain = OCEAN; t.elevation = 0; }
            tiles[r].push(t);
        }
    }
    tiles[2][2].settlement = { name: 'Upton', type: 'town', population: 800, economy: { gold: 500 } };
    tiles[2][11].settlement = { name: 'Downham', type: 'town', population: 900, economy: { gold: 500 } };
    return {
        width: W, height: H, day, season: 'summer', tiles, units: [],
        generationParams: { seed: 1234, terrainGen: 16 },
        getTile: (q, r) => (r >= 0 && r < H && q >= 0 && q < W ? tiles[r][q] : null),
        getKingdom: () => null,
        getSettlementViews: () => views(tiles),
    };
}

/** A 24 x 10 sea between a west coast (q <= 3) and an east coast (q >= 20); Westport at (3, 4), Eastwick at (20, 5). */
function seaWorld({ day = 40 } = {}) {
    const W = 24, H = 10;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        tiles.push([]);
        for (let q = 0; q < W; q++) {
            const land = q <= 3 || q >= 20;
            tiles[r].push({ q, r, terrain: land ? PLAINS : OCEAN, elevation: land ? 0.5 : 0.2, hasRiver: false, explored: true, temperature: 0.6 });
        }
    }
    tiles[4][3].settlement = { name: 'Westport', type: 'town', population: 1200, economy: { gold: 400 } };
    tiles[5][20].settlement = { name: 'Eastwick', type: 'city', population: 3000, economy: { gold: 400 } };
    return {
        width: W, height: H, day, season: 'summer', tiles, units: [],
        generationParams: { seed: 99, terrainGen: 16 },
        getTile: (q, r) => (r >= 0 && r < H && q >= 0 && q < W ? tiles[r][q] : null),
        getKingdom: () => null,
        getSettlementViews: () => views(tiles),
    };
}

function makePlayer(q, r, gold = 500) {
    const p = new Player();
    p.q = q; p.r = r;
    p.gold = gold;
    p.inventory = {};
    p.army = [];
    p.movementRemaining = 50; p._dayMovement = 50; p._dayPace = 10;
    return p;
}

/** End days (Passage's part of them) until the passage is done or `max` days have gone. */
function sail(world, p, max = 40) {
    const reports = [];
    for (let i = 0; i < max && p.passage; i++) {
        world.day++;
        const out = Passage.processDay(world, p);
        if (out.day) reports.push(out.day);
    }
    return reports;
}

/** The first departure to `name` whatever the day: wait (move the world's day) till one is listed. */
function departureTo(world, p, kind, name) {
    for (let i = 0; i < 12; i++) {
        const d = Passage.departures(world, p)[kind].list.find(x => x.to.name === name);
        if (d) return d;
        world.day++;
    }
    return null;
}

describe('passage by river', () => {
    it('lists the boats to the other river towns, quick downstream and slow up', () => {
        const world = riverWorld();
        const up = makePlayer(2, 2);
        const down = departureTo(world, up, 'river', 'Downham');
        expect(down).toBeTruthy();
        expect(down.kind).toBe('river');
        expect(down.way).toBe('down');
        expect(down.hexes).toBe(9);
        expect(down.master.name).toBeTruthy();
        expect(down.fare.deck).toBeGreaterThan(0);
        const back = departureTo(world, makePlayer(11, 2), 'river', 'Upton');
        expect(back.way).toBe('up');
        expect(back.days).toBeGreaterThan(down.days);
        expect(back.fare.deck).toBeGreaterThan(down.fare.deck);
        // (the same day, the same boats)
        expect(Passage.departures(world, up).river.list.map(d => d.id)).toEqual(Passage.departures(world, up).river.list.map(d => d.id));
    });

    it('none run on a frozen river', () => {
        const world = riverWorld();
        for (const row of world.tiles) for (const t of row) t.temperature = -2;
        const dep = Passage.departures(world, makePlayer(2, 2)).river;
        expect(dep.list).toEqual([]);
        expect(dep.reason).toMatch(/frozen/);
    });

    it('the fare goes to the boatman\'s town; the days pass; you land at the destination', () => {
        const world = riverWorld();
        const p = makePlayer(2, 2, 300);
        const d = departureTo(world, p, 'river', 'Downham');
        const upton = world.getTile(2, 2).settlement;
        const purse0 = upton.economy.gold, gold0 = p.gold;
        const res = Passage.book(world, p, d.id);
        expect(res.ok).toBe(true);
        expect(gold0 - p.gold).toBeCloseTo(res.quote.total, 2);
        expect(upton.economy.gold - purse0).toBeCloseTo(res.quote.total, 2);
        expect(p.passage.status).toBe('booked');
        // (a second booking is refused)
        expect(Passage.book(world, p, d.id).ok).toBe(false);
        const reports = sail(world, p);
        expect(p.passage).toBeNull();
        expect([p.q, p.r]).toEqual([11, 2]);
        expect(p.passageLast.how).toBe('landed');
        const landed = reports[reports.length - 1];
        expect(landed.arrived).toBe(true);
        expect(reports.length).toBeGreaterThanOrEqual(1);
        expect(reports.length).toBeLessThanOrEqual(d.days + 1);
    });

    it('is refused a move of your own while aboard', () => {
        const world = riverWorld();
        const p = makePlayer(2, 2, 300);
        const d = departureTo(world, p, 'river', 'Downham');
        Passage.book(world, p, d.id);
        world.day = d.departDay + 1;
        Passage.processDay(world, p);
        expect(Passage.aboard(p)).toBe(true);
        expect(p.moveTo(2, 4, world)).toBe(false);
    });

    it('a boat you are not on the quay for sails without you (the boatman keeps the fare)', () => {
        const world = riverWorld();
        const p = makePlayer(2, 2, 300);
        const d = departureTo(world, p, 'river', 'Downham');
        Passage.book(world, p, d.id);
        const gold = p.gold;
        p.q = 4; p.r = 4;
        world.day = d.departDay + 1;
        const out = Passage.processDay(world, p);
        expect(p.passage).toBeNull();
        expect(p.passageLast.how).toBe('missed');
        expect(out.notices[0].title).toMatch(/Missed/);
        expect(p.gold).toBe(gold);
        expect([p.q, p.r]).toEqual([4, 4]);
    });

    it('packs over the allowance pay freight; your company pays its share', () => {
        const world = riverWorld();
        const p = makePlayer(2, 2, 900);
        const d = departureTo(world, p, 'river', 'Downham');
        const light = Passage.quote(world, p, d);
        expect(light.freight).toBe(0);
        p.inventory = { stone: 40 };
        const heavy = Passage.quote(world, p, d);
        expect(heavy.load).toBeGreaterThan(heavy.allowance);
        expect(heavy.freight).toBeGreaterThan(0);
        p.inventory = {};
        p.army = [{ strength: 5 }, { strength: 5 }];
        const men = Passage.quote(world, p, d);
        expect(men.men).toBeGreaterThan(0);
        expect(men.passengers).toBe(3);
        expect(men.total).toBe(men.fare + men.men);
    });

    it('outlaws of a lair by the river may rob the barge: the coin goes into their hoard', () => {
        const world = riverWorld();
        DataLoader._gamedata.passage.river.lairs = { radius: 3, chance: 10, maxChance: 1, guards: 0, share: 0.5 };
        const p = makePlayer(2, 2, 400);
        const lair = { id: 'l1', name: 'the Reed Men', status: 'active', q: 6, r: 3, strength: 1e6, parties: [], hoard: { gold: 0, goods: {} } };
        p.outlawLairs = { lairs: [lair] };
        const d = departureTo(world, p, 'river', 'Downham');
        Passage.book(world, p, d.id);
        const before = p.gold;
        Utils.setSeed(5);
        sail(world, p);
        const lost = before - p.gold;
        expect(lost).toBeGreaterThan(0);
        expect(lair.hoard.gold).toBeCloseTo(lost, 2);
    });
});

describe('passage by sea', () => {
    it('lists the ships to other ports, deck and cabin, and food aboard from the market', () => {
        const world = seaWorld();
        const west = world.getTile(3, 4).settlement;
        SettlementMarket.ensure(west);
        SettlementMarket.add(west, 'bread', 60);
        const p = makePlayer(3, 4, 800);
        const d = departureTo(world, p, 'sea', 'Eastwick');
        expect(d).toBeTruthy();
        expect(d.days).toBeGreaterThanOrEqual(1);
        expect(d.fare.cabin).toBeGreaterThan(d.fare.deck);
        const deck = Passage.quote(world, p, d, { cls: 'deck' });
        const cabin = Passage.quote(world, p, d, { cls: 'cabin' });
        expect(cabin.total).toBeGreaterThan(deck.total);
        expect(cabin.allowance).toBeGreaterThan(deck.allowance);
        const fed = Passage.quote(world, p, d, { cls: 'deck', board: true });
        expect(fed.board).toBeGreaterThan(0);
        const stock0 = SettlementMarket.stock(west, fed.food.good);
        const purse0 = west.economy.gold;
        const res = Passage.book(world, p, d.id, { cls: 'deck', board: true });
        expect(res.ok).toBe(true);
        expect(west.economy.gold - purse0).toBeCloseTo(fed.total, 2);
        expect(stock0 - SettlementMarket.stock(west, fed.food.good)).toBeCloseTo(d.days, 5);
        // (a ration in hand the night you book, the rest a day at a time)
        expect(p.inventory[fed.food.good]).toBe(1);
        const reports = sail(world, p);
        expect([p.q, p.r]).toEqual([20, 5]);
        expect(p.passageLast.how).toBe('landed');
        expect(reports[reports.length - 1].arrived).toBe(true);
    });

    it('a trading ship putting out from here takes passengers, her merchant the master', () => {
        const world = seaWorld();
        world.units.push({ type: 'trade_ship', id: 'trade_9', name: 'Wool Trader', sourceQ: 3, sourceR: 4, targetQ: 20, targetR: 5, q: 3, r: 4, departed: world.day, toName: 'Eastwick', mainGood: 'wool', merchant: { name: 'Ada Marlow', pid: 4, town: 'Westport' } });
        const list = Passage.departures(world, makePlayer(3, 4)).sea.list;
        const d = list.find(x => x.source === 'trader');
        expect(d).toBeTruthy();
        expect(d.departDay).toBe(world.day);
        expect(d.master.name).toBe('Ada Marlow');
        expect(d.vessel).toBe('Wool Trader');
    });
});

describe('a death aboard, saves, the planner', () => {
    it('a death aboard ends the passage', () => {
        const world = riverWorld();
        const p = makePlayer(2, 2, 300);
        const d = departureTo(world, p, 'river', 'Downham');
        Passage.book(world, p, d.id);
        world.day = d.departDay + 1;
        Passage.processDay(world, p);
        expect(Passage.aboard(p)).toBe(true);
        expect(Passage.onSuccession(p, world)).toBe(true);
        expect(p.passage).toBeNull();
        expect(p.passageLast.how).toBe('died');
    });

    it('is saved with the player and made sound on load', () => {
        expect(SaveLoad.EXTRA_PLAYER_FIELDS).toContain('passage');
        expect(SaveLoad.EXTRA_PLAYER_FIELDS).toContain('passageLast');
        const p = makePlayer(2, 2);
        p.passage = { to: { q: 1, r: 1 }, from: { q: 2, r: 2 }, route: [], status: 'aboard' };
        Passage.restore(p);
        expect(p.passage).toBeNull();
    });

    it('suggests passage where there is no road, and not when the road is quicker', () => {
        const world = riverWorld();
        const p = makePlayer(3, 3);
        const s = Passage.suggest(world, p, { q: 12, r: 3 }, { landDays: null });
        expect(s).toBeTruthy();
        expect(s.kind).toBe('river');
        expect(s.from.name).toBe('Upton');
        expect(s.to.name).toBe('Downham');
        expect(s.text).toMatch(/^No road there: take passage from Upton to Downham/);
        expect(Passage.suggest(world, p, { q: 12, r: 3 }, { landDays: 1 })).toBeNull();
        const quick = Passage.suggest(world, p, { q: 12, r: 3 }, { landDays: 40 });
        expect(quick && quick.text).toMatch(/^Quicker by water/);
    });
});
