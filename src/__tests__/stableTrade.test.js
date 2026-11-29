// The player's Stable (systems/stableTrade.js, data/stables.json): a horse dealer's yard in a town.
// A livestock place for twelve horses; the town's people who can pay buy them at the asking
// price out of their own purses; no coin made, none lost; the asking level moves who comes.
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Livestock } from '../systems/livestock.js';
import { StableTrade } from '../systems/stableTrade.js';
import { Player } from '../player/player.js';
import { PlayerEconomy } from '../player/playerEconomy.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

const person = (id, purse, age = 35) => ({ id, first: `P${id}`, last: 'Smith', gender: 'male', born: 10 - age * 360, role: 'villager', traits: [], spouse: null, parents: [], kids: [], away: null, log: [], purse, job: { id: 'labourer', rank: 'journeyman', since: 0 } });

function setup(o = {}) {
    const tiles = new Map();
    const settlement = { name: 'Hornby', type: o.type || 'city', population: 3000, q: 5, r: 6, kingdom: 'k1', economy: { gold: o.townGold ?? 2000, tradeIncome: 0 } };
    settlement.folk = { q: 5, r: 6, nextId: 100, annals: [], people: o.people || [person(1, 600), person(2, 5), person(3, 900)] };
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'grassland', passable: true }, settlement: null });
        return tiles.get(k);
    };
    at(5, 6).settlement = settlement;
    const world = { day: 360 * 40, season: 'Spring', generationParams: { seed: 5 }, getTile: (q, r) => at(q, r) };
    const p = new Player();
    p.q = 5; p.r = 6; p.gold = 3000; p.inventory = {};
    const def = PlayerEconomy.getPropertyDef('stable');
    const t = at(5, 6);
    t.playerProperties = [{ type: 'stable', q: 5, r: 6, name: def.name, icon: def.icon, produces: def.produces, productionRate: 0, upkeep: def.upkeep, level: 1, storage: 0, daysOwned: 0 }];
    t.playerProperty = t.playerProperties[0];
    p.properties.push({ q: 5, r: 6, type: 'stable', name: def.name, produces: def.produces });
    return { world, settlement, p, tile: t, prop: t.playerProperties[0] };
}

function stock(p, prop, n, age = 1000) {
    const herd = StableTrade.herd(p, { q: 5, r: 6 }, true);
    for (let i = 0; i < n; i++) Livestock._addHead(p, herd, 'horse', i % 2 ? 'f' : 'm', age);
    return herd;
}

describe('the Stable', () => {
    it('is a property of its own, and a livestock place for horses', () => {
        const def = PlayerEconomy.getPropertyDef('stable');
        expect(def).toBeTruthy();
        const { world, p } = setup();
        const place = Livestock.places(world, p).find(x => x.key === 'p:5,6:stable');
        expect(place).toBeTruthy();
        expect(place.species).toEqual(['horse']);
        expect(place.capacity).toBe(96);
    });

    it('sells a horse to a townsperson whose purse reaches it: coin from their purse to yours, the horse leaves the yard', () => {
        const { world, settlement, p, tile, prop } = setup({ townGold: 0 });
        const herd = stock(p, prop, 3);
        const ask = StableTrade.askingPrice(world, settlement, tile, prop, herd.animals[0]);
        expect(ask).toBeGreaterThan(50);
        prop.stable = { level: 'fair', rep: 0, sold: 0, takings: 0, last: null, carry: 0 };
        Utils.setSeed(3);
        const folk = settlement.folk.people;
        const coin0 = p.gold + folk.reduce((a, x) => a + x.purse, 0) + settlement.economy.gold;
        let sold = 0;
        for (let d = 0; d < 40 && sold < 2; d++) sold += StableTrade.runProperty(world, p, tile, prop, 4, 6).sold;
        expect(sold).toBeGreaterThan(0);
        expect(herd.animals.length).toBe(3 - sold);
        expect(p.gold).toBeGreaterThan(3000);
        // (no coin made or lost: the purses and yours sum as before)
        const coin1 = p.gold + folk.reduce((a, x) => a + x.purse, 0) + settlement.economy.gold;
        expect(coin1).toBeCloseTo(coin0, 1);
        // (the poor man, five coin, bought none)
        expect(folk.find(x => x.id === 2).purse).toBe(5);
        expect(prop.stable.sold).toBe(sold);
        expect(prop.stable.rep).toBeGreaterThan(0);
        expect(prop.stable.last.who).toMatch(/P1|P3/);
    });

    it('no one who can pay and an empty town purse: no sale', () => {
        const { world, p, tile, prop } = setup({ townGold: 0, people: [person(1, 5), person(2, 8)] });
        const herd = stock(p, prop, 2);
        let sold = 0;
        for (let d = 0; d < 40; d++) sold += StableTrade.runProperty(world, p, tile, prop, 4, 6).sold;
        expect(sold).toBe(0);
        expect(herd.animals.length).toBe(2);
    });

    it('the asking level: a low price brings more callers, a high price fewer and dearer', () => {
        const { world, settlement, p, tile, prop } = setup();
        const h = stock(p, prop, 1);
        const asks = {};
        const calls = {};
        for (const lv of ['low', 'fair', 'high']) {
            expect(StableTrade.setLevel(prop, lv)).toBe(true);
            asks[lv] = StableTrade.askingPrice(world, settlement, tile, prop, h.animals[0]);
            calls[lv] = StableTrade.footfall(tile, prop, 1, 0);
        }
        expect(asks.low).toBeLessThan(asks.fair);
        expect(asks.fair).toBeLessThan(asks.high);
        expect(calls.low).toBeGreaterThan(calls.fair);
        expect(calls.fair).toBeGreaterThan(calls.high);
        expect(StableTrade.setLevel(prop, 'ruinous')).toBe(false);
    });

    it('a foal, an old horse and a sick one are asked less', () => {
        const { world, settlement, p, tile, prop } = setup();
        const herd = stock(p, prop, 1);
        const prime = StableTrade.askingPrice(world, settlement, tile, prop, herd.animals[0]);
        const foal = Livestock._addHead(p, herd, 'horse', 'f', 10);
        const sick = Livestock._addHead(p, herd, 'horse', 'f', 1000, { sick: true });
        expect(StableTrade.askingPrice(world, settlement, tile, prop, foal)).toBeLessThan(prime);
        expect(StableTrade.askingPrice(world, settlement, tile, prop, sick)).toBeLessThan(prime);
    });

    it('the property pays its upkeep and runs in the day (PlayerEconomy.produceGoods)', () => {
        const { world, p, tile, prop } = setup();
        stock(p, prop, 2);
        prop.daysOwned = 0;
        const gold0 = p.gold;
        PlayerEconomy.produceGoods(p, world);
        expect(prop.daysOwned).toBe(1);
        expect(p.gold).toBeLessThanOrEqual(gold0 + 2000);
        expect(p._upkeepToday.some(r => r.type === 'stable')).toBe(true);
    });
});
