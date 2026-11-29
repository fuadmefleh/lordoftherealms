// Goods are conserved: nothing the player owns or is owed teleports into the
// packs, vanishes, or is paid for with coin from nowhere. Owed goods that do
// not fit are sold into a real market (stock in, purse out) or left on the
// ground (systems/goodsOwed.js); a property's stores move by hand only when
// the player is there (PlayerEconomy.atProperty); retooling keeps the old
// output as itself (property.held); a caravan's unsold load goes home to the
// property, not into packs far away; holding works buy their materials out of
// real market stock; the stable's horses are the market's; a finished
// property is sold to a real buyer (player/propertySale.js); the smiths point
// to the nearest town that has one.

import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { PlayerInventory } from '../core/inventory.js';
import { Player } from '../player/player.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { StandingOrders } from '../player/standingOrders.js';
import { SettlementServices } from '../player/settlementServices.js';
import { PropertySale } from '../player/propertySale.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { LotBook } from '../world/lotBook.js';
import { GoodsOwed } from '../systems/goodsOwed.js';
import { GroundGoods } from '../systems/groundGoods.js';
import { Holdings } from '../systems/holdings.js';
import { Arms } from '../systems/arms.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

const GRASS = { id: 'grassland', name: 'Grassland', passable: true, moveCost: 1 };

/** A grass strip on row 5: Ashford (town, 2), Brook (village, 6), Carrow (city, 12). */
function setup({ purses = [5000, 500, 20000] } = {}) {
    const size = 24;
    const towns = [
        { name: 'Ashford', type: 'town', population: 3000, q: 2, r: 5, economy: { gold: purses[0] } },
        { name: 'Brook', type: 'village', population: 300, q: 6, r: 5, economy: { gold: purses[1] } },
        { name: 'Carrow', type: 'city', population: 9000, q: 12, r: 5, economy: { gold: purses[2] } },
    ];
    for (const t of towns) SettlementMarket.ensure(t);
    const tiles = [];
    for (let r = 0; r < size; r++) {
        const row = [];
        for (let q = 0; q < size; q++) row.push({ q, r, terrain: GRASS, settlement: (r === 5 && towns.find(t => t.q === q)) || null, resource: null });
        tiles.push(row);
    }
    const world = {
        width: size, height: size, day: 10, tiles, kingdoms: [], units: [], events: [],
        getTile(q, r) { return r >= 0 && r < size ? tiles[r][((q % size) + size) % size] : null; },
        getKingdom() { return null; },
        getAllSettlements: () => towns,
        getSettlementViews: () => towns,
    };
    const player = new Player();
    player.gold = 3000;
    player.inventory = {};
    player.q = 2; player.r = 5;
    return { world, player, towns, ashford: towns[0], brook: towns[1], carrow: towns[2] };
}

const coin = (player, towns) => Math.round((player.gold + towns.reduce((a, t) => a + t.economy.gold, 0)) * 100) / 100;
const groundOf = (world, good) => Object.values((GroundGoods.state(world).hexes) || {}).flat().filter(p => p.good === good).reduce((a, p) => a + p.qty, 0);

function fullPacks(player) {
    player.maxInventory = 0; // no free slot for a new kind of good
}

function addProperty(world, player, q, r, prop) {
    const tile = world.getTile(q, r);
    tile.playerProperties = [...(tile.playerProperties || []), prop];
    tile.playerProperty = tile.playerProperties[0];
    player.properties = [...(player.properties || []), { q, r, type: prop.type, name: prop.name }];
    return tile;
}

describe('goods owed that do not fit go to a real market or the ground', () => {
    it('sells the overflow into the market there: stock in, purse out, no coin made', () => {
        const { world, player, towns, ashford } = setup();
        fullPacks(player);
        const before = coin(player, towns);
        const s0 = SettlementMarket.stock(ashford, 'iron');
        const res = GoodsOwed.give(world, player, { iron: 6 });
        expect(res.sold.iron).toBe(6);
        expect(res.gold).toBeGreaterThan(0);
        expect(SettlementMarket.stock(ashford, 'iron')).toBeCloseTo(s0 + 6, 5);
        expect(coin(player, towns)).toBeCloseTo(before, 2);
    });

    it('a town that cannot pay buys only what it can; the rest is left on the ground', () => {
        const { world, player, towns, ashford } = setup({ purses: [3, 0, 0] });
        fullPacks(player);
        const before = coin(player, towns);
        const res = GoodsOwed.give(world, player, { iron: 10 });
        const sold = (res.sold.iron || 0), ground = (res.ground.iron || 0);
        expect(sold + ground).toBe(10);
        expect(groundOf(world, 'iron')).toBe(ground);
        expect(ashford.economy.gold).toBeGreaterThanOrEqual(0);
        expect(coin(player, towns)).toBeCloseTo(before, 2);
    });
});

describe('a property\'s stores move by hand only when the player is there', () => {
    it('collect refuses from afar, works on the spot, and takes the held goods too', () => {
        const { world, player } = setup();
        const prop = { type: 'farm', name: 'Farm', level: 1, produces: 'grain', storage: 12, held: { wool: 3 } };
        const tile = addProperty(world, player, 4, 5, prop);
        player.q = 2;
        const away = StandingOrders.collectHere(player, world, tile);
        expect(away.away).toBeTruthy();
        expect(prop.storage).toBe(12);
        expect(player.inventory.grain).toBeUndefined();
        player.q = 4;
        const r = StandingOrders.collectHere(player, world, tile);
        expect(r.away).toBeFalsy();
        expect((player.inventory.grain || 0) + prop.storage).toBe(12);
        expect((player.inventory.wool || 0) + ((prop.held && prop.held.wool) || 0)).toBe(3);
    });

    it('depositing into a workshop needs the player there', () => {
        const { world, player } = setup();
        const prop = { type: 'workshop', name: 'Workshop', level: 1, activeRecipe: 'PLANKS', produces: 'planks', storage: 0, inputStorage: 0 };
        const tile = addProperty(world, player, 2, 5, prop);
        player.inventory.wood = 10;
        player.q = 8;
        expect(PlayerEconomy.depositToWorkshop(player, tile, 'wood', 5).success).toBe(false);
        expect(player.inventory.wood).toBe(10);
        player.q = 2;
        expect(PlayerEconomy.depositToWorkshop(player, tile, 'wood', 5).success).toBe(true);
        expect(prop.inputStorage).toBe(5);
    });

    it('retooling from afar keeps the old inputs and the old output as themselves, in the store', () => {
        const { world, player } = setup();
        const prop = { type: 'workshop', name: 'Workshop', level: 1, activeRecipe: 'PLANKS', produces: 'planks', storage: 8, inputStorage: 6 };
        const tile = addProperty(world, player, 2, 5, prop);
        player.q = 9;
        const res = PlayerEconomy.setWorkshopRecipe(tile, 'FIREWOOD', player, world);
        expect(res.success).toBe(true);
        expect(prop.produces).toBe('firewood');
        expect(prop.storage).toBe(0); // not 8 firewood made of planks
        expect(prop.held.planks).toBe(8);
        expect(prop.held.wood).toBe(6);
        expect(player.inventory.wood).toBeUndefined();
    });
});

describe('a caravan home with unsold goods unloads at home', () => {
    it('into the home property (over its room held by good), never the packs far away', () => {
        const { world, player } = setup();
        const prop = { type: 'farm', name: 'Farm', level: 1, produces: 'grain', storage: 0 };
        addProperty(world, player, 4, 5, prop);
        player.q = 12;
        const c = { goods: { grain: 30, tools: 2 }, fromPos: { q: 4, r: 5 }, homeProperty: { type: 'farm' }, homeName: 'Farm', from: 'Farm' };
        const done = [];
        PlayerEconomy._caravanHome(player, world, c, done);
        expect(player.inventory.grain).toBeUndefined();
        expect(player.inventory.tools).toBeUndefined();
        expect(prop.storage + ((prop.held && prop.held.grain) || 0)).toBe(30);
        expect(prop.held.tools).toBe(2);
    });

    it('with no property to go to and the player away, sold into the home market (or left there)', () => {
        const { world, player, towns, ashford } = setup();
        player.q = 12;
        const before = coin(player, towns);
        const s0 = SettlementMarket.stock(ashford, 'tools');
        PlayerEconomy._caravanHome(player, world, { goods: { tools: 5 }, fromPos: { q: 2, r: 5 }, from: 'Ashford' }, []);
        expect(player.inventory.tools).toBeUndefined();
        const sold = SettlementMarket.stock(ashford, 'tools') - s0;
        expect(Math.round(sold) + groundOf(world, 'tools')).toBe(5);
        expect(coin(player, towns)).toBeCloseTo(before, 2);
    });
});

describe('holding works buy their materials out of real stock', () => {
    it('packs count only on the spot; what is missing comes out of a market, else it is refused', () => {
        const { world, player, ashford } = setup();
        player.inventory.wood = 20;
        player.q = 10;
        const away = Holdings.quote(player, 'palisade', world, 2, 5);
        expect(away.materials[0].have).toBe(0);
        player.q = 2;
        const here = Holdings.quote(player, 'palisade', world, 2, 5);
        expect(here.materials[0].have).toBe(20);
        // Away, the 20 wood is bought out of Ashford's stock (or the nearest that has it)
        player.q = 10;
        const m = away.materials[0];
        const fromAshford = m.sources.find(x => x.s === ashford);
        if (fromAshford) expect(fromAshford.n).toBeLessThanOrEqual(SettlementMarket.available(ashford, 'wood'));
        expect(m.short + m.sources.reduce((a, x) => a + x.n, 0)).toBe(20);
        // Nowhere holds it: no price from nowhere
        for (const t of world.getSettlementViews()) t.market.stock.stone = 0;
        const none = Holdings.quote(player, 'shrine', world, 2, 5);
        expect(none.materials[0].short).toBe(none.materials[0].need);
    });
});

describe('the stable\'s horses are the market\'s', () => {
    it('a horse bought comes out of stock; with none to sell, the nearest town that has one is named', () => {
        const { world, player, ashford, brook, carrow } = setup();
        ashford.market.stock.horse = 0; ashford.market.stock.horses = 2;
        const before = SettlementMarket.stock(ashford, 'horses');
        const r = SettlementServices.buyMount(player, ashford, 10, world);
        expect(r.success).toBe(true);
        expect(SettlementMarket.stock(ashford, 'horses')).toBeCloseTo(before - 1, 5);
        brook.market.stock.horse = 0; brook.market.stock.horses = 0;
        carrow.market.stock.horse = 3;
        player.mount = null;
        const no = SettlementServices.buyMount(player, brook, 10, world);
        expect(no.success).toBe(false);
        expect(no.reason).toMatch(/Ashford|Carrow/);
    });

    it('tamed horses sold go into the town\'s stock, paid out of its purse', () => {
        const { world, player, towns, ashford } = setup();
        player.inventory.horse = 2;
        const before = coin(player, towns);
        const s0 = SettlementMarket.stock(ashford, 'horse');
        const r = SettlementServices.sellTamedHorses(player, ashford, world);
        expect(r.success).toBe(true);
        expect(SettlementMarket.stock(ashford, 'horse')).toBeCloseTo(s0 + r.count, 5);
        expect(coin(player, towns)).toBeCloseTo(before, 2);
    });
});

describe('a finished property can be sold to a real buyer, or pulled down', () => {
    it('the buyer pays out of their purse; the building, its lot and its stores go with it', () => {
        const { world, player, towns, ashford } = setup({ purses: [50000, 500, 20000] });
        const prop = { type: 'farm', name: 'Farm', level: 1, cost: 700, daysOwned: 360, produces: 'grain', storage: 9, lotId: 'L1' };
        const tile = addProperty(world, player, 2, 5, prop);
        LotBook.bindProperty(ashford, 'L1', prop, 0, 'You');
        player.lotHoldings = [{ kind: 'lot', q: 2, r: 5, id: 'L1', town: 'Ashford', price: 0 }];
        player.q = 9; // away: the grain goes with it
        const before = coin(player, towns);
        const q = PropertySale.quote(player, world, tile, prop);
        expect(q.ok).toBe(true);
        const res = PlayerEconomy.sellProperty(player, world, tile, prop);
        expect(res.success).toBe(true);
        expect(coin(player, towns)).toBeCloseTo(before, 2);
        expect(player.properties.length).toBe(0);
        expect(PlayerEconomy.getPropertiesAt(tile)).not.toContain(prop);
        expect(tile.heldProperties).toContain(prop);
        expect(prop.storage).toBe(9);
        expect(LotBook.lot(ashford, 'L1').holder).not.toBe('player');
        expect(player.lotHoldings.length).toBe(0);
        expect(player.inventory.grain).toBeUndefined();
    });

    it('pulled down on the spot: the crew paid into the town, salvage into the packs, the lot left bare', () => {
        const { world, player, towns, ashford } = setup();
        const prop = { type: 'farm', name: 'Farm', level: 1, cost: 700, daysOwned: 0, produces: 'grain', storage: 0, lotId: 'L2' };
        const tile = addProperty(world, player, 2, 5, prop);
        LotBook.bindProperty(ashford, 'L2', prop, 0, 'You');
        const before = coin(player, towns);
        const dq = PropertySale.demolishQuote(prop);
        const res = PlayerEconomy.demolishProperty(player, world, tile, prop);
        expect(res.success).toBe(true);
        expect(coin(player, towns)).toBeCloseTo(before, 2);
        for (const [g, n] of Object.entries(dq.salvage)) expect((player.inventory[g] || 0) + groundOf(world, g)).toBeGreaterThanOrEqual(Math.min(n, 1));
        expect(PlayerEconomy.getPropertiesAt(tile)).not.toContain(prop);
        expect(LotBook.lot(ashford, 'L2').built).toBeNull();
    });
});

describe('the day\'s upkeep is reported', () => {
    it('an unpaid property idles, flagged, with what was owed and paid on the day\'s list', () => {
        const { world, player } = setup();
        const prop = { type: 'farm', name: 'Farm', level: 1, produces: 'grain', productionRate: 6, upkeep: 6, storage: 0, daysOwned: 0 };
        addProperty(world, player, 2, 5, prop);
        player.gold = 0;
        PlayerEconomy.produceGoods(player, world);
        expect(prop.unpaid).toBeTruthy();
        expect(prop.paidUpkeepToday).toBe(0);
        const row = player._upkeepToday.find(x => x.type === 'farm');
        expect(row.idle).toBe('unpaid');
        expect(row.owed).toBeGreaterThan(0);
        expect(Array.isArray(player._wastedToday)).toBe(true);
    });
});

describe('the smiths point the way', () => {
    it('no smith in a village: the nearest town with one is named', () => {
        const { world, player, brook } = setup();
        player.q = 6;
        const r = Arms.mendKits(player, brook, world);
        expect(r.success).toBe(false);
        expect(r.reason).toMatch(/nearest smith is in Ashford/);
    });
});

describe('inventory sink contract', () => {
    it('addOrSell with a sink returns what it sold, left and set down', () => {
        const p = { maxInventory: 0, inventory: {}, gold: 0 };
        const sink = { sell: (id, q) => ({ n: Math.min(q, 2), gold: 10 }), leave: (id, q) => q, where: 'X' };
        const r = PlayerInventory.addOrSell(p, { iron: 5 }, sink);
        expect(r.sold.iron).toBe(2);
        expect(r.left.iron).toBe(3);
        expect(r.ground.iron).toBe(3);
        expect(p.gold).toBe(10);
    });
});
