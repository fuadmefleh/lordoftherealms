/**
 * The sea's first stock comes from somewhere (round three of nothing-from-
 * nowhere at sea):
 *   - the first pirate captains' men are signed on out of the pools of the
 *     ports nearest their havens (systems/roverBands.js recruit);
 *   - a realm's first fleet is built out of its treasury, paid to the
 *     shipwrights at its capital, and manned out of its ports' pools;
 *   - a port's first hulls are the world's seeding; a town founded since has
 *     none until its yard builds them (systems/ports.js townYards);
 *   - a pirate ambush is a real band near you, or none; its strongbox is the
 *     band's takings;
 *   - a merchantman's crew are her port's sailors: the dead die, the living
 *     are pressed, row for shore or are adrift;
 *   - the shipyard's used ships are the port's own fleet, bought out of it.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { Utils } from '../core/utils.js';
import { Ships } from '../systems/ships.js';
import { SeaWrecks } from '../systems/seaWrecks.js';
import { RoverBands } from '../systems/roverBands.js';
import { Pirates } from '../systems/pirates.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { Economy } from '../world/economy.js';
import { Relationships } from '../systems/relationships.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
}, 120000);
beforeEach(() => {
    Utils.setSeed(11);
    Relationships._npcs = [];
});

function ports(world) {
    return world.getSettlementViews().filter(v => v && Number.isFinite(v.q) && world.getTile(v.q, v.r) && world.getTile(v.q, v.r).settlement && Ships.isPortTile(world, v.q, v.r));
}
function setup(seed = 11) {
    const { world, player } = newGame(seed, { terrainGen: 3 });
    const list = ports(world);
    expect(list.length).toBeGreaterThan(1);
    for (const v of list) { const t = world.getTile(v.q, v.r); if (!t.settlement.economy) Economy.initSettlement(t.settlement); }
    return { world, player, list };
}
const pools = (world, list) => list.reduce((a, v) => a + Ships.sailorsAt(world, v.q, v.r).exact, 0);
const shipAt = (q, r, extra = {}) => ({ id: 'ship_s', typeId: 'caravel', name: 'Wren', q, r, status: 'at_sea', condition: 100, customizations: [], cargo: {}, crew: 30, morale: 70, ...extra });

describe('the first rovers are men of the coast', () => {
    it('the first captains\' men come out of the ports\' pools, every one', () => {
        const { world, player, list } = setup();
        const p0 = pools(world, list);
        const st = Pirates.ensure(player, world);
        const crews = st.captains.reduce((a, c) => a + c.crew, 0)
            + (st.havens || []).reduce((a, h) => a + ((h.band && h.band.crew) || 0), 0)
            + RoverBands.nameless(st).crew;
        expect(crews).toBeGreaterThan(0);
        expect(pools(world, list)).toBeCloseTo(p0 - crews, 1);
    });

    it('with no port men to give, no band is raised', () => {
        const { world, player, list } = setup();
        for (const v of list) world.getTile(v.q, v.r).settlement.sailorPool = { n: 0, day: world.day };
        const st = Pirates.ensure(player, world);
        expect(Pirates.atLarge(player).length).toBe(0);
        expect(st.captains.reduce((a, c) => a + c.crew, 0)).toBe(0);
    });

    it('a band short of men signs on along the shore: the next ports nearest its haven', () => {
        const { world, player } = setup();
        const st = Pirates.ensure(player, world);
        const cap = st.captains[0] || { havenId: st.havens[0].id, crew: 0, ships: 0, hold: {} };
        const h = RoverBands._haven(st, cap.havenId);
        const near = Ships.portsNear(world, h.q, h.r, { limit: 3, here: true });
        expect(near.length).toBeGreaterThan(1);
        world.getTile(near[0].q, near[0].r).settlement.sailorPool = { n: 0, day: world.day };
        const second = Ships.sailorsAt(world, near[1].q, near[1].r).exact;
        const c0 = cap.crew;
        const got = RoverBands.recruit(world, st, cap, 2);
        expect(got).toBe(Math.min(2, Math.floor(second + near.slice(2).reduce((a, p) => a + Ships.sailorsAt(world, p.q, p.r).n, 0))));
        expect(cap.crew).toBe(c0 + got);
    });
});

describe('the first royal fleet is built and manned', () => {
    it('is paid for out of the treasury, as far as it holds', () => {
        const { world } = setup();
        const k = world.kingdoms.find(x => x && x.isAlive !== false);
        k.navy = null;
        KingdomNavy.ensure(k);
        k.treasury = 1000000;
        const t0 = k.treasury;
        KingdomNavy.updateFleet(k, world);
        const C = KingdomNavy.CONFIG;
        if (k.navy.strength > 0) expect(t0 - k.treasury).toBeGreaterThanOrEqual(k.navy.strength * C.buildCost);
        // a poor realm: no more ships than it can pay for
        k.navy = null;
        KingdomNavy.ensure(k);
        k.treasury = C.buildCost * 2 + 1;
        KingdomNavy.updateFleet(k, world);
        expect(k.navy.strength).toBeLessThanOrEqual(2);
        expect(k.treasury).toBeGreaterThanOrEqual(0);
    });
});

describe('the ports\' own hulls', () => {
    it('a town founded since the world began has no fleet until it builds one', () => {
        const { world, list } = setup();
        const s = world.getTile(list[0].q, list[0].r).settlement;
        s.fleet = null;
        s.foundedDay = world.day + 30;
        expect(Ships.portFleet(world, list[0].q, list[0].r).n).toBe(0);
        const s2 = world.getTile(list[1].q, list[1].r).settlement;
        s2.fleet = null;
        delete s2.foundedDay;
        expect(Ships.portFleet(world, list[1].q, list[1].r).n).toBe(Ships.portFleetTarget(s2));
    });

    it('the shipyard sells the port\'s own hulls: one bought leaves its fleet, her price into its purse; a ship you sold can be bought back', () => {
        const { world, player, list } = setup();
        const v = list.find(x => Ships.portFleet(world, x.q, x.r).n >= 1) || list[0];
        const tile = world.getTile(v.q, v.r);
        const f = Ships.portFleet(world, v.q, v.r);
        f.n = 1; f.hulls = [];
        // the last hull: they keep it
        expect(Ships.getUsedShipsForSale(tile, world)).toEqual([]);
        // you sell them yours
        player.q = v.q; player.r = v.r;
        player.ships = [{ id: 'ship_mine', typeId: 'cog', name: 'Old Faithful', q: v.q, r: v.r, status: 'docked', condition: 80, customizations: [], cargo: {}, crew: 0, morale: 70 }];
        if (Economy.townPurse(tile.settlement) != null) tile.settlement.economy.gold = Math.max(tile.settlement.economy.gold || 0, 100000);
        expect(Ships.sellShip(player, 'ship_mine', world).success).toBe(true);
        expect(f.n).toBe(2);
        const offer = Ships.getUsedShipsForSale(tile, world);
        expect(offer.length).toBe(1);
        expect(offer[0].name).toBe('Old Faithful');
        expect(offer[0].condition).toBe(80);
        // the same fleet, the same offer (no RNG)
        expect(Ships.getUsedShipsForSale(tile, world)).toEqual(offer);
        player.gold = 100000;
        const purse0 = Economy.townPurse(tile.settlement);
        const r = Ships.buyUsedShip(player, world, v.q, v.r, 0);
        expect(r.success).toBe(true);
        expect(f.n).toBe(1);
        expect(f.hulls.some(h => h.name === 'Old Faithful')).toBe(false);
        expect(player.ships.some(s => s.name === 'Old Faithful')).toBe(true);
        if (purse0 != null) expect(Economy.townPurse(tile.settlement)).toBeCloseTo(purse0 + offer[0].price, 1);
        expect(Ships.getUsedShipsForSale(tile, world)).toEqual([]);
    });
});

describe('a pirate ambush is a real band', () => {
    const ambush = { id: 'pirate_ambush', name: 'Pirate Ambush!', description: 'Pirates!', chance: 1, danger: { combatStrength: [10, 25] }, reward: { gold: [50, 200], renown: 3 }, icon: '🏴‍☠️' };

    it('no rovers who can put to sea: no ambush', () => {
        const { world, player, list } = setup();
        const st = Pirates.state(player);
        st.havens = []; st.captains = [];
        RoverBands.nameless(st).crew = 0;
        const v = list[0];
        player.ships = [shipAt(v.q, v.r)];
        const spy = vi.spyOn(Ships, '_getExplorationEvents').mockReturnValue([ambush]);
        const out = Ships.exploreOcean(player, 'ship_s', world);
        spy.mockRestore();
        expect(out.type).toBe('info');
        expect(out.title).not.toMatch(/Pirates/);
    });

    it('beaten, their dead come out of the band and their strongbox out of its takings', () => {
        const { world, player, list } = setup();
        const st = Pirates.state(player);
        st.havens = []; st.captains = [];
        const nb = RoverBands.nameless(st);
        nb.crew = 12; nb.ships = 1; nb.loot = 30;
        const v = list[0];
        player.ships = [shipAt(v.q, v.r, { typeId: 'galleon', crew: 200 })];
        player.gold = 0;
        const spy = vi.spyOn(Ships, '_getExplorationEvents').mockReturnValue([ambush]);
        let out = null;
        for (let i = 0; i < 20 && !(out && out.type === 'success'); i++) { out = Ships.exploreOcean(player, 'ship_s', world); player.ships[0].condition = 100; }
        spy.mockRestore();
        expect(out.type).toBe('success');
        expect(nb.crew).toBeLessThan(12);
        expect(player.gold).toBe(30 - nb.loot);
        expect(player.gold).toBeLessThanOrEqual(30);
    });
});

describe('a merchantman\'s hands are her port\'s sailors', () => {
    it('she sails with men her port can give; none to be had, she is not on the lanes', () => {
        const { world, player, list } = setup();
        const v = list[0];
        player.q = v.q; player.r = v.r;
        const e = Pirates._merchantEnemy(player, world);
        if (e) {
            expect(e.crew).toBeGreaterThan(0);
            expect(e.crew).toBeLessThanOrEqual(Ships.sailorsAt(world, e.fromQ, e.fromR).n);
            world.getTile(e.fromQ, e.fromR).settlement.sailorPool = { n: 0, day: world.day };
            Utils.setSeed(11);
            expect(Pirates._merchantEnemy(player, world)).toBe(null);
        }
    });

    it('sunk: the dead out of her port\'s pool, the few who live adrift', () => {
        const { world, player, list } = setup();
        const v = list[0];
        player.q = v.q + 1; player.r = v.r;
        const e = { name: 'Dove', fromQ: v.q, fromR: v.r, crew: 20 };
        const p0 = Ships.sailorsAt(world, v.q, v.r).exact;
        const crew = Math.min(20, Math.floor(p0));
        const k0 = SeaWrecks.state(world).books.killed;
        const h = Pirates._merchantHands(world, player, {}, e, 'sink');
        expect(h.crew).toBe(crew);
        expect(h.dead + h.adrift).toBe(crew);
        expect(h.adrift).toBeGreaterThan(0);
        expect(SeaWrecks.adriftNear(world, player.q, player.r)).toBe(h.adrift);
        expect(SeaWrecks.state(world).books.killed - k0).toBe(h.dead);
        expect(Ships.sailorsAt(world, v.q, v.r).exact).toBeCloseTo(p0 - crew, 1);
    });

    it('taken as a prize: some pressed to sail her, the rest row for shore; struck without a fight, no one dies', () => {
        const { world, player, list } = setup();
        const v = list[0];
        player.q = v.q; player.r = v.r;
        const e = { name: 'Dove', fromQ: v.q, fromR: v.r, crew: 10 };
        const prize = { typeId: 'cog', crew: 2 };
        world.getTile(v.q, v.r).settlement.sailorPool = { n: 40, day: world.day };
        const p0 = Ships.sailorsAt(world, v.q, v.r).exact;
        const h = Pirates._merchantHands(world, player, { bloodless: true }, e, 'prize', prize);
        expect(h.dead).toBe(0);
        expect(h.pressed).toBeGreaterThan(0);
        expect(prize.crew).toBe(2 + h.pressed);
        expect(h.pressed + h.ashore + h.adrift).toBe(h.crew);
        // (ashore here, at her own port: the pool is down only by the pressed)
        expect(Ships.sailorsAt(world, v.q, v.r).exact).toBeCloseTo(p0 - h.pressed - h.adrift, 1);
        // plundered after a fight: her dead out of the pool, the living sail on
        const p1 = Ships.sailorsAt(world, v.q, v.r).exact;
        const h2 = Pirates._merchantHands(world, player, {}, e, 'plunder');
        expect(h2.dead).toBeGreaterThan(0);
        expect(Ships.sailorsAt(world, v.q, v.r).exact).toBeCloseTo(p1 - h2.dead, 1);
    });
});

describe('coin at sea is where it went down', () => {
    it('a sea event\'s gold is coin that went down in these waters; coin lost goes down there, and the census counts it', async () => {
        const { CoinCensus } = await import('../systems/coinCensus.js');
        const { world, player, list } = setup();
        const v = list[0];
        const ship = shipAt(v.q + 1, v.r);
        player.ships = [ship];
        player.gold = 100;
        const c0 = CoinCensus.total(world, player).total;
        // nothing went down here: nothing found
        expect(Pirates._applyOutcome(player, world, ship, { gold: [50, 50] }).join(' ')).toMatch(/No coin/);
        expect(player.gold).toBe(100);
        // coin lost at sea lies here...
        Pirates._applyOutcome(player, world, ship, { gold: [-40, -40] });
        expect(player.gold).toBe(60);
        expect(SeaWrecks.coinNear(world, ship.q, ship.r)).toBe(40);
        expect(CoinCensus.total(world, player).total).toBeCloseTo(c0, 2);
        // ...and a find brings it up, no more than lies there
        Pirates._applyOutcome(player, world, ship, { gold: [500, 500] });
        expect(player.gold).toBe(100);
        expect(SeaWrecks.coinNear(world, ship.q, ship.r)).toBe(0);
        expect(CoinCensus.total(world, player).total).toBeCloseTo(c0, 2);
    });

    it('a band\'s coin left at its haven is counted coin', async () => {
        const { CoinCensus } = await import('../systems/coinCensus.js');
        const { world, player } = setup();
        const st = Pirates.ensure(player, world);
        const c0 = CoinCensus.total(world, player).total;
        st.havens[0].band = { crew: 2, ships: 0, hold: {}, loot: 75 };
        expect(CoinCensus.total(world, player).total).toBeCloseTo(c0 + 75, 2);
    });

    it('a whale\'s catch is the whale\'s, not a wreck\'s', () => {
        const { world, player, list } = setup();
        const ship = shipAt(list[0].q + 1, list[0].r, { cargo: {} });
        Pirates._applyOutcome(player, world, ship, { catch: { oil: [3, 3] } });
        expect(ship.cargo.oil).toBe(3);
    });
});

describe('village yards', () => {
    it('a village short of its hull builds one out of its market', async () => {
        const { Ports } = await import('../systems/ports.js');
        const { SettlementMarket } = await import('../world/settlementMarket.js');
        const { world, list } = setup();
        const v = list[0];
        const s = world.getTile(v.q, v.r).settlement;
        s.type = 'village';
        SettlementMarket.ensure(s);
        const f = Ships.portFleet(world, v.q, v.r);
        f.n = 0; f.slip = null; f.nextLay = 0;
        for (const g of ['wood', 'planks', 'iron', 'resin', 'rope', 'linen']) if (SettlementMarket.tracks(g)) s.market.stock[g] = 500;
        const views = world.getSettlementViews;
        world.getSettlementViews = () => [v];
        let launched = 0;
        for (let d = 0; d < 120 && !launched; d++) { world.day++; launched = Ports.townYards(world); }
        world.getSettlementViews = views;
        expect(launched).toBe(1);
        expect(f.n).toBe(1);
        expect(['rowboat', 'fishing_vessel']).toContain(f.hulls[f.hulls.length - 1].typeId);
    });
});
