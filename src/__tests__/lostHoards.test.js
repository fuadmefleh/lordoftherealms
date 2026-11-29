// Treasure is what someone lost (2026-11-28). A treasure map points to a real
// loss — goods the earth took, a sacked town's hidden stores, the dead's
// forgotten caches and grave goods (world/lostHoards.js) — and only past them
// to the old world's finite hoards; a delve site's finds are a finite stock
// laid once, shared with the rival adventurers; the coin found in the wilds,
// on the sea bottom and on a reef wreck comes out of a finite real pool;
// enchanted blades are a market good (plunderable); a relic lies whole in the
// world once.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { LostHoards } from '../world/lostHoards.js';
import { MoneySupply } from '../world/moneySupply.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Economy } from '../world/economy.js';
import { Burials } from '../world/burials.js';
import { Cartography } from '../systems/cartography.js';
import { TreasureDigs } from '../systems/treasureDigs.js';
import { GroundGoods } from '../systems/groundGoods.js';
import { Delves } from '../systems/delves.js';
import { Scavengers } from '../systems/scavengers.js';
import { Sagas } from '../systems/sagas.js';
import { LegendaryArtifacts } from '../systems/legendaryArtifacts.js';
import { Wilds } from '../player/wilds.js';
import { Diving } from '../player/diving.js';
import { Player } from '../player/player.js';
import { SeaWrecks } from '../systems/seaWrecks.js';
import { Graveyards } from '../systems/graveyards.js';
import { GraveBook } from '../world/graveBook.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(11));

const GRASS = { id: 'grassland', name: 'Grassland', passable: true, moveCost: 1 };

/** A grass world (30×30) with one town at (2, 5) unless `town` is false. */
function setup({ town = true, size = 30 } = {}) {
    const towns = [];
    if (town) {
        const t = { name: 'Ashford', type: 'city', population: 9000, q: 2, r: 5, economy: { gold: 5000 } };
        SettlementMarket.ensure(t);
        towns.push(t);
    }
    const tiles = [];
    for (let r = 0; r < size; r++) {
        const row = [];
        for (let q = 0; q < size; q++) row.push({ q, r, terrain: GRASS, settlement: towns.find(t => t.q === q && t.r === r) || null });
        tiles.push(row);
    }
    const world = {
        width: size, height: size, day: 1000, tiles, kingdoms: [], units: [], events: [], generationParams: { seed: 5 },
        getTile(q, r) { return r >= 0 && r < size && q >= 0 && q < size ? tiles[r][q] : null; },
        getKingdom() { return null; },
        getAllSettlements: () => towns,
        getSettlementViews: () => towns,
    };
    return { world, towns };
}

const leaks = (world) => ({ ...(MoneySupply.state(world).leaks || {}) });
const net = (world) => Object.values(leaks(world)).reduce((a, b) => a + b, 0);
const makePlayer = (over = {}) => ({
    name: 'Ash', q: 10, r: 10, gold: 0, karma: 0, renown: 0, health: 100, strength: 5, charisma: 5, intelligence: 5, luck: 5,
    actionPoints: 10, inventory: {}, maxInventory: 40, reputation: {}, skills: { combat: 3, stealth: 3, diplomacy: 3, cartography: 2 }, army: [],
    ...over,
});

describe('the lost hoards ledger', () => {
    it('a loss is booked out of the census, mapped, and dug up as exactly what was lost', () => {
        const { world } = setup();
        const h = LostHoards.lose(world, 12, 12, { gold: 80, items: { tools: 3, pottery: 2 } }, 'sack');
        expect(h).toBeTruthy();
        expect(leaks(world).lostHoards).toBe(-80);
        const map = Cartography.generateTreasureMap(world);
        expect(map.treasureQ).toBe(12);
        expect(map.treasureR).toBe(12);
        expect(LostHoards.state(world).hoards).toHaveLength(0);
        const tile = world.getTile(12, 12);
        expect(tile.buried.laid).toBe(true);
        expect(tile.buried.from).toBe('sack');
        // (no origin table: an old world's goods or measure of coin never join a loss)
        const player = makePlayer({ q: 12, r: 12 });
        const res = TreasureDigs.giveLoot(player, world, tile, 1, { originLoot: true });
        expect(res.gold).toBe(80);
        expect(player.inventory).toEqual({ tools: 3, pottery: 2 });
        expect(leaks(world).lostHoards).toBe(0);
        expect(tile.buried.discovered).toBe(true);
    });

    it("a dead man's forgotten cache turns up on a map; dug from the world map it comes out of the cache record", () => {
        const { world } = setup();
        const hex = '14,8';
        const rec = Burials.cacheRecord(world, hex, true);
        rec['20,20'] = { kind: 'cache', items: { silver_ore: 4 }, gold: 60, day: 100, open: false, seen: [] };
        MoneySupply.leak(world, -60, 'buried');
        // (too fresh: not yet forgotten)
        world.day = 200;
        expect(LostHoards.mapTargets(world).some(t => t.kind === 'cache')).toBe(false);
        world.day = 1000;
        const map = Cartography.generateTreasureMap(world);
        expect(`${map.treasureQ},${map.treasureR}`).toBe(hex);
        const tile = world.getTile(14, 8);
        expect(tile.buried.ref.kind).toBe('cache');
        // Only one map leads to it
        expect(LostHoards.mapTargets(world).some(t => t.kind === 'cache')).toBe(false);
        const player = makePlayer({ q: 14, r: 8 });
        const { state } = TreasureDigs.begin(player, world, 14, 8);
        expect(state).toBeTruthy();
        const res = TreasureDigs.giveLoot(player, world, tile, 1, { originLoot: true });
        expect(res.gold).toBe(60);
        expect(player.inventory.silver_ore).toBe(4);
        expect(Burials.cacheAt(world, hex, 20, 20)).toBeNull();
        expect(leaks(world).buried).toBe(0);
    });

    it('a mapped cache someone else dug up first is an empty hole', () => {
        const { world } = setup();
        const rec = Burials.cacheRecord(world, '16,16', true);
        rec['1,1'] = { kind: 'cache', items: { tools: 1 }, gold: 0, day: 0, open: false, seen: [] };
        Cartography.generateTreasureMap(world);
        rec['1,1'].taken = { by: 'a treasure hunter', day: 900 };
        rec['1,1'].items = {};
        const res = TreasureDigs.begin(makePlayer({ q: 16, r: 16 }), world, 16, 16);
        expect(res.error).toMatch(/before you/);
        expect(world.getTile(16, 16).buried.discovered).toBe(true);
    });

    it('a burial\'s grave goods, long in the ground, can be mapped and dug', () => {
        const { world } = setup();
        const g = Burials.bury(world, '18,4', 3, 3, { name: 'Old Wat' }, 10, null, { items: { candles: 2 }, gold: 15 });
        expect(g.goods.gold).toBe(15);
        const map = Cartography.generateTreasureMap(world);
        expect(`${map.treasureQ},${map.treasureR}`).toBe('18,4');
        const player = makePlayer({ q: 18, r: 4 });
        const res = TreasureDigs.giveLoot(player, world, world.getTile(18, 4), 1, { originLoot: true });
        expect(res.gold).toBe(15);
        expect(player.inventory.candles).toBe(2);
        expect(Burials.at(world, '18,4', 3, 3).open).not.toBeNull();
    });

    it('with no loss to point to, maps lay the old world\'s finite hoards, settled once when dug', () => {
        const { world } = setup();
        const old = LostHoards.oldWorld(world);
        expect(old.max).toBe(Math.max(1, Math.floor((30 * 30 - 1) / 400)));
        const map = Cartography.generateTreasureMap(world);
        const tile = world.getTile(map.treasureQ, map.treasureR);
        expect(tile.buried.from).toBe('old');
        const preview = TreasureDigs.lootOf(world, tile, TreasureDigs.originAt(world, tile.q, tile.r));
        TreasureDigs._settle(world, tile, true);
        expect(tile.buried.laid).toBe(true);
        // settled: what it holds is fixed, and asking again adds nothing
        expect(TreasureDigs.lootOf(world, tile, tile.buried.origin)).toEqual(preview);
        TreasureDigs._settle(world, tile, true);
        expect(TreasureDigs.lootOf(world, tile, tile.buried.origin)).toEqual(preview);
    });

    it("what a trap ruined is not gone: the coin is the land's loose coin, the goods booked broken", () => {
        const { world } = setup();
        LostHoards.lose(world, 6, 20, { gold: 100, items: { tools: 4 } }, 'earth');
        Cartography.generateTreasureMap(world);
        const tile = world.getTile(6, 20);
        const player = makePlayer({ q: 6, r: 20 });
        const before = net(world);
        const res = TreasureDigs.giveLoot(player, world, tile, 0.5, { originLoot: true });
        expect(res.gold).toBe(50);
        expect(LostHoards.state(world).loose).toBe(50);
        // (the census: 50 into the purse, 50 still out of every purse in the loose coin)
        expect(net(world) - before).toBe(50);
        expect(LostHoards.state(world).books.burned['trap:tools']).toBe(2);
    });

    it("rivals with no town to spend in bury their share again: back in the ledger", () => {
        const { world } = setup({ town: false });
        LostHoards.lose(world, 6, 6, { gold: 40, items: { pottery: 2 } }, 'earth');
        Cartography.generateTreasureMap(world);
        const tile = world.getTile(6, 6);
        TreasureDigs._lose(tile, world);
        expect(tile.buried.discovered).toBe(true);
        const sum = LostHoards.summary(world);
        expect(sum.gold + sum.loose).toBe(40);
        expect(sum.goods).toBe(2);
    });
});

describe('the old world\'s loose coin, and what the wilds find', () => {
    it('is finite: the wilds\' coin finds stop when it and the coin lost in play are spent', () => {
        const { world } = setup({ town: false });
        const old = LostHoards.oldWorld(world);
        const cap = old.coin;
        expect(cap).toBeGreaterThan(0);
        LostHoards.dropLoose(world, 30, 'test');
        const player = makePlayer();
        let got = 0;
        for (let i = 0; i < 100; i++) got += Wilds._coin(player, world, 40, 'hidden_cache.lift');
        expect(got).toBe(cap + 30);
        expect(player.gold).toBe(cap + 30);
        expect(Wilds._coin(player, world, 40, 'hidden_cache.lift')).toBe(0);
        // (set once: never refilled)
        expect(LostHoards.oldWorld(world).coin).toBe(0);
    });

    it("a person's coin comes out of the nearest town's purse", () => {
        const { world, towns } = setup();
        const player = makePlayer();
        const t0 = towns[0].economy.gold;
        expect(Wilds._coin(player, world, 20, 'traveler.salve')).toBe(20);
        expect(towns[0].economy.gold).toBe(t0 - 20);
    });

    it("the old world's coin alone (a reef wreck older than the books) is never more than it holds", () => {
        const { world } = setup({ town: false });
        const cap = LostHoards.oldWorld(world).coin;
        expect(LostHoards.takeOld(world, cap + 500)).toBe(cap);
        expect(LostHoards.takeOld(world, 5)).toBe(0);
        expect(leaks(world).oldWorld).toBe(cap);
    });
});

describe('the earth takes what is left in the wilds', () => {
    it('a durable pile lying earthDays in the wilds becomes a lost hoard there; the ground ledger closes', () => {
        const { world } = setup({ town: false });
        GroundGoods.leave(world, 21, 21, 'pottery', 2, { by: 'player', byName: 'you', day: 0 });
        const st = GroundGoods.state(world);
        // (a world with no takers: the take chance is never met)
        const take = GroundGoods.takeChance;
        GroundGoods.takeChance = () => 0;
        try { GroundGoods.processDay(world, null, GroundGoods.config().earthDays + 1, { views: [], lairs: [] }); } finally { GroundGoods.takeChance = take; }
        expect(GroundGoods.at(world, 21, 21)).toHaveLength(0);
        expect(st.books.earthed.pottery).toBe(2);
        expect(GroundGoods.ledger(world).closes).toBe(true);
        const h = LostHoards.state(world).hoards[0];
        expect(h.items.pottery).toBe(2);
        expect(h.from).toBe('earth');
    });
});

describe('a sack, and the stray finder of a cache', () => {
    it("a sacked town's people hide a share of the durables outside the walls; the rest is booked burnt", () => {
        const { world, towns } = setup();
        const s = towns[0];
        s.market.stock.pottery = 40;
        s.market.stock.bread = 40;
        const taken = SettlementMarket.loot(s, 0.8);
        expect(taken.pottery).toBeCloseTo(32, 1);
        const h = LostHoards.fromSack(world, s.q, s.r, taken, (id) => !(Number((SettlementMarket.good(id) || {}).spoil) > 0), s.name);
        expect(h).toBeTruthy();
        expect(world.getTile(h.q, h.r).settlement).toBeNull();
        expect(h.items.pottery).toBe(8);
        expect(h.items.bread).toBeUndefined();
        expect(LostHoards.state(world).books.burned['sack:bread']).toBeGreaterThan(0);
    });

    it("a stray finder's goods are sold into the nearest town, not lost", () => {
        const { world, towns } = setup();
        const rec = Burials.cacheRecord(world, '3,5', true);
        rec['2,2'] = { kind: 'cache', items: { tools: 2, odd_trinket: 1 }, gold: 9, day: 0, open: false, seen: [{ id: 'x', name: 'Wat' }] };
        const s = towns[0];
        const t0 = SettlementMarket.stock(s, 'tools');
        const g0 = s.economy.gold;
        let out = [];
        for (let d = 2; d < 400 && !out.length; d++) out = Burials.processDay(world, d, {}).filter(e => e.kind === 'cacheTaken');
        expect(out).toHaveLength(1);
        expect(SettlementMarket.stock(s, 'tools')).toBeCloseTo(t0 + 2, 5);
        expect(s.finds.odd_trinket).toBe(1);
        expect(s.economy.gold).toBe(g0 + 9);
    });

    it('an outlaw grave robber sells what the market will not take to the townsfolk and spends the coin in town', () => {
        const { world, towns } = setup();
        const s = towns[0];
        const g0 = s.economy.gold;
        const took = { items: { grave_goods: 2 }, gold: 12 };
        Scavengers.fence(s, { name: 'an outlaw' }, took, { world, found: true });
        expect(s.finds.grave_goods).toBe(2);
        expect(s.economy.gold).toBe(g0 + 12);
        expect(leaks(world).buried).toBe(12);
    });
});

describe('a delve site holds a finite stock', () => {
    const site = (world, q, r, extra = {}) => {
        const tile = world.getTile(q, r);
        tile.terrain = { id: 'grassland', passable: true };
        tile.improvement = { type: 'ruins', name: 'Old Keep', icon: '?', explored: false, founded: 300, ...extra };
        return tile;
    };

    it('laid once by a hash (the same for whoever asks first), with its history\'s goods', () => {
        const { world } = setup();
        const a = site(world, 15, 15, { history: 'fort' });
        const s1 = JSON.parse(JSON.stringify(Delves.stockOf(world, a)));
        delete a.improvement.stock;
        Utils.setSeed(999);
        expect(Delves.stockOf(world, a)).toEqual(s1);
        expect(s1.gold).toBeGreaterThan(0);
        expect(Object.keys(s1.items).length).toBeGreaterThan(0);
        expect(s1.history.weapons).toBeGreaterThanOrEqual(4);
    });

    it("finds come out of it, and a picked-clean site gives nothing more", () => {
        const { world } = setup();
        const tile = site(world, 15, 16);
        const p = new Player();
        p.q = 15; p.r = 16; p.inventory = {}; p.maxHealth = 1000; p.health = 1000; p.movementRemaining = 50;
        expect(Delves.start(p, world, tile).success).toBe(true);
        const st = tile.improvement.stock;
        st.gold = 5;
        const before = p.gold;
        Delves._applyOutcome(p, world, { gold: [50, 50] }, 0);
        expect(p.gold - before).toBe(5);
        expect(st.gold).toBe(0);
        const res = Delves._applyOutcome(p, world, { gold: [50, 50] }, 0);
        expect(res.lines.join(' ')).toMatch(/no coin/);
        st.items = { rope: 1 };
        Delves._applyOutcome(p, world, { items: { rope: [3, 3], tools: [1, 1] } }, 0);
        expect(p.inventory.rope).toBe(1);
        expect(p.inventory.tools).toBeUndefined();
    });

    it('a rival adventurer takes out of the same stock: coin to their purse, goods to the town', () => {
        const { world, towns } = setup();
        const tile = site(world, 16, 16, { history: 'fort' });
        const st = Delves.stockOf(world, tile);
        const g0 = st.gold;
        const rival = { name: 'Sir Rook', gold: 0 };
        const half = Delves.rivalTake(world, tile, 0.5, rival);
        expect(rival.gold).toBe(Math.floor(g0 * 0.5));
        expect(st.gold).toBe(g0 - rival.gold);
        expect(leaks(world).delveTreasure).toBe(rival.gold);
        expect(Object.keys(half.items).length).toBeGreaterThan(0);
        const all = Delves.rivalTake(world, tile, 1, rival);
        expect(st.gold).toBe(0);
        expect(Object.keys(st.items)).toHaveLength(0);
        expect(Object.keys(st.history)).toHaveLength(0);
        expect(all.items.weapons).toBeGreaterThan(0);
        expect(SettlementMarket.stock(towns[0], 'weapons')).toBeGreaterThan(0);
    });
});

describe('enchanted blades are luxury arms the markets track', () => {
    it('a market good: a city holds a few, a saga band can carry them off', () => {
        expect(SettlementMarket.tracks('enchanted_weapon')).toBe(true);
        const { towns } = setup();
        const s = towns[0];
        expect(SettlementMarket.target(s, 'enchanted_weapon')).toBeGreaterThan(0);
        expect(SettlementMarket.target(s, 'enchanted_weapon')).toBeLessThan(5);
        s.market.stock.enchanted_weapon = 4;
        const saga = { id: 'sea_reavers', plunder: {} };
        expect(Sagas._plunderGoods(saga)).toContain('enchanted_weapon');
        // (15% of four blades is less than one a raid: the part carries over, and in time one goes)
        Sagas._plunder(saga, s);
        expect(saga.plunder.enchanted_weapon || 0).toBe(0);
        for (let i = 0; i < 8; i++) Sagas._plunder(saga, s);
        expect(saga.plunder.enchanted_weapon).toBeGreaterThan(0);
        expect(SettlementMarket.stock(s, 'enchanted_weapon')).toBeCloseTo(4 - saga.plunder.enchanted_weapon, 5);
    });
});

describe('a relic lies whole in the world once', () => {
    it("found by one life, it is not in the ruins for the next", () => {
        const { world } = setup();
        const ids = [];
        for (let k = 0; k < 60; k++) {
            const p = makePlayer({ skills: { combat: 1, diplomacy: 1, cartography: 1 } });
            for (let i = 0; i < 200; i++) {
                const r = LegendaryArtifacts.discoverFromPOI(p, world, null, { type: 'ruins' });
                if (r.found && r.type === 'artifact') { ids.push(r.artifact.id); break; }
            }
        }
        expect(ids.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(LostHoards.relicFound(world, id)).toBe(true);
    });
});

describe('the sea bottom gives only what the sea was given', () => {
    it('a chest off the bottom out of world.money.sea; a blackout puts it back', () => {
        const { world } = setup();
        const ms = MoneySupply.state(world);
        ms.sea = 30;
        const p = makePlayer({ gold: 0 });
        p.dive = { gold: 0, haul: {}, treasures: 0, finds: 0, under: 0, breath: 10, max: 10, past: 0 };
        expect(Diving.take(p, { gold: 50, rare: true }, world).gold).toBe(30);
        expect(p.gold).toBe(30);
        expect(ms.sea).toBe(0);
        expect(Diving.take(p, { gold: 50 }, world).empty).toBe(true);
        Diving.surface(p, { blackout: true, world });
        expect(p.gold).toBe(0);
        expect(ms.sea).toBe(30);
    });
});

describe('what is lost in the water is what went down there', () => {
    it("a diver's find of lost things comes out of the wreck pool there; the water's own (shells) as found; let go, it goes back", () => {
        const { world } = setup();
        const p = makePlayer({ gold: 0, maxInventory: 40 });
        Diving.goUnder(p, world, { q: 20, r: 20 });
        expect(p.dive.at).toEqual({ q: 20, r: 20 });
        // nothing went down here: a boot-shaped thing in the silt is nothing
        expect(Diving.take(p, { item: 'boot', qty: 1 }, world).empty).toBe(true);
        expect(p.inventory.boot).toBeUndefined();
        // shells are the water's own
        expect(Diving.take(p, { item: 'shells', qty: 2 }, world).ok).toBe(true);
        expect(p.inventory.shells).toBe(2);
        // a ship's hold went down here: that is what is found
        SeaWrecks.sink(world, 20, 20, { tools: 3 });
        const r = Diving.take(p, { item: 'boot', qty: 2 }, world);
        expect(r.item).toBe('tools');
        expect(p.inventory.tools).toBe(2);
        expect(SeaWrecks.near(world, 20, 20).tools).toBe(1);
        // coin that went down here first
        SeaWrecks.sinkCoin(world, 20, 20, 15);
        expect(Diving.take(p, { gold: 40, rare: true }, world).gold).toBe(15);
        Diving.surface(p, { blackout: true, world });
        expect(p.inventory.tools).toBeUndefined();
        expect(SeaWrecks.near(world, 20, 20).tools).toBe(3);
        expect(p.gold).toBe(0);
    });

    it("a struck ship's crates and strongbox are what she held, the water's, or her owners'; none there, none floats", () => {
        const { world, towns } = setup();
        const gi = (kind, itemId, quantity, gold = 0) => ({ item: { itemId, quantity, gold, name: itemId, salvage: { kind } } });
        // a harbour ship of the town: her strongbox is its merchants' coin
        const s = towns[0];
        const g0 = s.economy.gold;
        const ms0 = { ...leaks(world) };
        const out = GroundGoods.wreckSalvage(world, 2, 5, [gi('planks', 'wood', 3), gi('chest', 'gold', 1, 50), gi('crate', 'fish', 4)], { town: s });
        // the crate had nothing behind it (no hold, nothing in the water): it does not float
        expect(out.map(p => p.item.salvage.kind)).toEqual(['planks', 'chest']);
        expect(out[1].item.gold).toBe(50);
        expect(s.economy.gold).toBe(g0 - 50);
        expect((leaks(world).salvage || 0) - (ms0.salvage || 0)).toBe(-50);
        // a player's ship: crates of her real hold, the rest down with her
        const out2 = GroundGoods.wreckSalvage(world, 20, 20, [gi('crate', 'cloth', 9), gi('chest', 'gold', 1, 30)], { cargo: { cloth: 5, wine: 2 } });
        expect(out2).toHaveLength(1);
        expect(out2[0].item.quantity).toBe(5);
        expect(SeaWrecks.near(world, 20, 20).wine).toBe(2);
    });

    it('a strongbox the silt takes lies in the water there again, counted sea coin', () => {
        const { world } = setup({ town: false });
        GroundGoods.leave(world, 7, 7, 'gold', 1, { kind: 'salvage', by: 'wreck', gold: 25, day: 0 });
        GroundGoods.processDay(world, null, 200, { views: [], lairs: [] });
        expect(GroundGoods.at(world, 7, 7)).toHaveLength(0);
        expect(SeaWrecks.coinNear(world, 7, 7)).toBe(25);
        expect(leaks(world).salvage).toBe(25);
    });
});

describe('churchyard grave goods are the family\'s', () => {
    it("a seeded churchyard's grave goods are paid out of the town's purse; with no purse, the old world's seeding", () => {
        const { world, towns } = setup();
        const s = towns[0];
        s.population = 2000;
        s.type = 'town';
        const g0 = s.economy.gold;
        Graveyards.ensure(world, s);
        let goods = 0;
        for (const gr of GraveBook.grounds(s)) for (const pl of gr.plots || []) if (pl) goods += pl.goods || 0;
        expect(goods).toBeGreaterThan(0);
        const unit = GraveBook.config().robbery.goodsValue;
        expect(g0 - s.economy.gold).toBe(goods * unit);
        expect(leaks(world).graveGoods || 0).toBe(-goods * unit);
    });
});

describe('saved with the world', () => {
    it('round-trips the ledger, the old world and the relics', () => {
        const { world } = setup();
        LostHoards.lose(world, 9, 9, { gold: 20, items: { tools: 1 } }, 'earth');
        LostHoards.dropLoose(world, 7);
        LostHoards.oldWorld(world);
        LostHoards.markRelic(world, 'some_relic');
        const saved = JSON.parse(JSON.stringify(LostHoards.serialize(world)));
        const w2 = setup().world;
        LostHoards.restore(saved, w2);
        expect(LostHoards.summary(w2)).toEqual(LostHoards.summary(world));
        expect(LostHoards.relicFound(w2, 'some_relic')).toBe(true);
        void Economy;
    });
});
