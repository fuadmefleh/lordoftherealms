// The map's units are real people with real packs (world/unitCrews.js): drawn out
// of a town (a patrol out of its realm's army) and its market when they set out,
// and back into a real town, the army, or the count of the fallen when they leave
// the map. Colonies grow by real newcomers; a tribe's goods reach the paying town.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { WorldUnit } from '../world/units.js';
import { UnitCrews } from '../world/unitCrews.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Colonization } from '../world/colonization.js';
import { World } from '../world/world.js';
import { Utils } from '../core/utils.js';
import { DataLoader } from '../core/dataLoader.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(7));

const PLAINS = { id: 'plains', passable: true };

/** A small plain with towns on it: { world, towns: { name: settlement } }. */
function makeWorld(towns, kingdoms = []) {
    const W = 30, H = 20;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        tiles.push([]);
        for (let q = 0; q < W; q++) tiles[r].push({ terrain: PLAINS, regionId: 1 });
    }
    const byName = {};
    for (const t of towns) {
        const s = { type: 'town', kingdom: null, ...t };
        tiles[s.r][s.q].settlement = s;
        byName[s.name] = s;
    }
    const world = {
        width: W, height: H, day: 10, tiles, units: [], events: [], kingdoms,
        getTile(q, r) {
            if (r < 0 || r >= H) return null;
            return tiles[r][((q % W) + W) % W];
        },
        getKingdom: (id) => kingdoms.find(k => k.id === id) || null,
        getSettlementViews() {
            const out = [];
            for (let r = 0; r < H; r++) for (let q = 0; q < W; q++) if (tiles[r][q].settlement) out.push(tiles[r][q].settlement);
            return out;
        },
        invalidateSettlements() {},
    };
    return { world, towns: byName };
}

const people = (world) => world.getSettlementViews().reduce((a, s) => a + s.population, 0);

describe('unit crews', () => {
    it('a caravan is the town\'s people and its pack the town\'s goods; at journey\'s end the drovers go home and the goods stay', () => {
        const { world, towns } = makeWorld([
            { name: 'Oakford', q: 5, r: 5, population: 800 },
            { name: 'Millbrook', q: 9, r: 5, population: 600 },
        ]);
        const from = towns.Oakford, to = towns.Millbrook;
        const cart = new WorldUnit('caravan', 5, 5, 9, 5);
        const good = Object.keys(cart.inventory).find(k => k !== 'gold');
        const market = UnitCrews.goodFor(good);
        const stockBefore = market ? SettlementMarket.stock(from, market) : 0;
        const n = UnitCrews.draw(world, cart, from);
        expect(n).toBeGreaterThan(0);
        expect(from.population).toBe(800 - n);
        expect(cart.crew).toBe(n);
        if (market && cart.inventory[good]) {
            expect(SettlementMarket.stock(from, market)).toBeCloseTo(stockBefore - cart.inventory[good], 5);
        }
        const carried = market ? (cart.inventory[good] || 0) : 0;
        const destBefore = market ? SettlementMarket.stock(to, market) : 0;
        // Arrives
        cart.q = 9; cart.r = 5; cart.arrived = true; cart.destroyed = true;
        UnitCrews.settle(world, cart);
        expect(from.population).toBe(800); // the drovers went home
        expect(to.population).toBe(600);
        if (market) expect(SettlementMarket.stock(to, market)).toBeCloseTo(destBefore + carried, 5);
        // (settling twice changes nothing)
        UnitCrews.settle(world, cart);
        expect(from.population).toBe(800);
    });

    it('a small town sends only what it can spare, and a weaker band for it; one with no one to spare sends no one', () => {
        const { world, towns } = makeWorld([
            { name: 'Hamlet', q: 3, r: 3, population: 40 },
            { name: 'Croft', q: 8, r: 3, population: 20 },
        ]);
        const band = new WorldUnit('raider', 3, 3);
        band.population = 30; band.strength = 12;
        const n = UnitCrews.draw(world, band, towns.Hamlet);
        expect(n).toBe(10); // (40 people, keeping 30)
        expect(band.strength).toBeLessThan(12);
        const none = new WorldUnit('raider', 8, 3);
        expect(UnitCrews.draw(world, none, towns.Croft)).toBe(0);
        expect(towns.Croft.population).toBe(20);
    });

    it('raiders cut down are counted fallen and their spoils carried to the nearest town; those who outlive their band walk into it', () => {
        const { world, towns } = makeWorld([
            { name: 'Poorwick', q: 4, r: 4, population: 500, economy: { gold: 10 } },
            { name: 'Richton', q: 20, r: 4, population: 500, economy: { gold: 5000 } },
        ]);
        const total = people(world);
        const slain = new WorldUnit('raider', 4, 4);
        const n1 = UnitCrews.draw(world, slain, UnitCrews.poorTownNear(world, 6, 4));
        expect(towns.Poorwick.population).toBe(500 - n1); // the poor town's men
        slain.inventory.food = 5;
        const grain = SettlementMarket.stock(towns.Poorwick, 'grain');
        slain.q = 18; slain.r = 4; slain.destroyed = true; slain._slain = true;
        UnitCrews.settle(world, slain);
        expect(world.unitCrews.fallen).toBe(n1);
        expect(people(world)).toBe(total - n1);
        expect(SettlementMarket.stock(towns.Richton, 'grain')).toBeGreaterThanOrEqual(5);
        expect(SettlementMarket.stock(towns.Poorwick, 'grain')).toBe(grain);
        // Aged out: the men scatter to the nearest town
        const old = new WorldUnit('raider', 4, 4);
        const n2 = UnitCrews.draw(world, old, towns.Poorwick);
        old.q = 19; old.r = 5; old.destroyed = true;
        UnitCrews.settle(world, old);
        expect(towns.Richton.population).toBe(500 + n2);
        expect(people(world)).toBe(total - n1);
    });

    it('a patrol is men of the realm\'s army, booked away while out, back in the ranks after', () => {
        const realm = { id: 'k1', name: 'Vale', isAlive: true, military: 100, capital: { q: 5, r: 5 } };
        const { world, towns } = makeWorld([{ name: 'Crownhold', q: 5, r: 5, population: 2000, kingdom: 'k1', type: 'capital' }], [realm]);
        const patrol = new WorldUnit('patrol', 5, 5);
        const n = UnitCrews.draw(world, patrol, towns.Crownhold, { realm });
        world.units.push(patrol);
        expect(n).toBeGreaterThan(0);
        expect(realm.military).toBe(100 - n);
        expect(towns.Crownhold.population).toBe(2000);
        UnitCrews.bookRealmCrews(world, world.day);
        expect(realm.menAway.mapCrews.n).toBe(n);
        patrol.destroyed = true;
        UnitCrews.settle(world, patrol);
        expect(realm.military).toBe(100);
        world.units = [];
        UnitCrews.bookRealmCrews(world, world.day);
        expect(realm.menAway.mapCrews).toBeUndefined();
    });

    it('World._sendOut puts a unit on the map only when its town can man it', () => {
        const { world, towns } = makeWorld([
            { name: 'Big', q: 5, r: 5, population: 900 },
            { name: 'Tiny', q: 9, r: 5, population: 25 },
        ]);
        const sent = World.prototype._sendOut.call(world, new WorldUnit('caravan', 5, 5, 9, 5), towns.Big);
        expect(sent).toBeTruthy();
        expect(world.units).toHaveLength(1);
        expect(World.prototype._sendOut.call(world, new WorldUnit('caravan', 9, 5, 5, 5), towns.Tiny)).toBeNull();
        expect(world.units).toHaveLength(1);
    });

    it('settlers found a village of their own number, holding what they carried', () => {
        const { world, towns } = makeWorld([{ name: 'Mother', q: 5, r: 5, population: 1000 }]);
        const grain0 = SettlementMarket.stock(towns.Mother, 'grain');
        const party = new WorldUnit('settler', 5, 5, 6, 5);
        const n = UnitCrews.draw(world, party, towns.Mother);
        expect(n).toBeGreaterThan(0);
        const food = party.inventory.food || 0;
        expect(SettlementMarket.stock(towns.Mother, 'grain')).toBeCloseTo(grain0 - food, 5);
        party.update(world, null);
        const v = world.getTile(6, 5).settlement;
        expect(v).toBeTruthy();
        expect(v.population).toBe(n);
        expect(v.market.stock.grain).toBe(food);
        expect(party.destroyed).toBe(true);
        UnitCrews.settle(world, party); // (nobody left over to return)
        expect(towns.Mother.population + v.population).toBe(1000);
    });

    it('a colony\'s newcomers are people of its mother realm', () => {
        const realm = { id: 'k1', name: 'Vale', isAlive: true, military: 100 };
        const { world, towns } = makeWorld([
            { name: 'Crownhold', q: 5, r: 5, population: 3000, kingdom: 'k1' },
            { name: 'Farshore', q: 25, r: 15, population: 120, kingdom: 'k1', colony: { motherKingdom: 'k1' } },
        ], [realm]);
        const total = people(world);
        let moved = 0;
        for (let i = 0; i < 200; i++) moved += Colonization._colonyMigrants(towns.Farshore, world, 1);
        expect(moved).toBeGreaterThan(0);
        expect(towns.Farshore.population).toBe(120 + moved);
        expect(people(world)).toBe(total);
    });

    it('the goods of a tribe trade go onto the stalls of the town that paid', () => {
        const { world, towns } = makeWorld([{ name: 'Port', q: 5, r: 5, population: 900, economy: { gold: 1000 } }]);
        const player = { q: 6, r: 5, gold: 500, karma: 0 };
        const ind = { name: 'Forest Folk', tradeability: 0.6, relation: 0 };
        SettlementMarket.ensure(towns.Port);
        const before = { ...towns.Port.market.stock };
        const res = Colonization.tradeWithTribe(player, ind, world, player);
        expect(res.success).toBe(true);
        expect(res.profit).toBeGreaterThan(0);
        const grew = Object.keys(towns.Port.market.stock).filter(id => towns.Port.market.stock[id] > (before[id] || 0));
        expect(grew.length).toBe(1);
    });
});
