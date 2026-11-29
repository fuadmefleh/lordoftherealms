/**
 * The sea keeps what it takes and gives back only that (round two of
 * nothing-from-nowhere at sea):
 *   - systems/seaWrecks.js: goods sunk lie in their stretch of water; finds
 *     come out of it (none sunk, none found); survivors adrift are the
 *     castaways who sign on, and drown if no one comes;
 *   - systems/navyHands.js: royal fleets are manned out of their realm's
 *     ports' pools of sailors, pay men off into them, lose men with sunk
 *     strength; a ship taken by a realm: her hull into its fleet, her hands
 *     its prisoners, let go into its port in time;
 *   - systems/roverBands.js: pirate bands with real men (from a port's pool),
 *     hulls (cut out of a port's fleet) and holds (fenced for a market's coin);
 *     pressed men and prizes come out of them;
 *   - a ship sold joins her port's fleet; seized goods take their lots along.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Utils } from '../core/utils.js';
import { Ships } from '../systems/ships.js';
import { SeaWrecks } from '../systems/seaWrecks.js';
import { NavyHands } from '../systems/navyHands.js';
import { RoverBands } from '../systems/roverBands.js';
import { Pirates } from '../systems/pirates.js';
import { SeaFights } from '../systems/seaFights.js';
import { BlockadeRunning } from '../systems/blockadeRunning.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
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
const shipAt = (q, r, extra = {}) => ({ id: 'ship_s', typeId: Ships._getShipTypes()[0].id, name: 'Wren', q, r, status: 'at_sea', condition: 100, customizations: [], cargo: {}, crew: 6, morale: 70, ...extra });
const pool = (world, v) => Ships.sailorsAt(world, v.q, v.r).exact;

describe('what the sea keeps', () => {
    it('goods sunk lie where they went down; a find takes them up, and where nothing sank nothing is found', () => {
        const { world } = setup();
        expect(SeaWrecks.take(world, 30, 30, 'spices', 5)).toEqual({});
        SeaWrecks.sink(world, 30, 30, { spices: 4, wood: 2 });
        expect(SeaWrecks.near(world, 31, 30).spices).toBe(4);
        expect(SeaWrecks.take(world, 31, 31, 'spices', 6)).toEqual({ spices: 4 });
        expect(SeaWrecks.take(world, 30, 30, null, 9)).toEqual({ wood: 2 });
        expect(SeaWrecks.near(world, 30, 30)).toEqual({});
        // (far away: another stretch of water)
        SeaWrecks.sink(world, 2, 2, { wine: 3 });
        expect(SeaWrecks.take(world, 60, 40, 'wine', 3)).toEqual({});
    });

    it('a ship sunk at sea: her hold to the bottom, a share of her hands adrift — picked up as castaways, or drowned', () => {
        const { world, player, list } = setup();
        const v = list[0];
        const ship = shipAt(v.q + 1, v.r, { cargo: { spices: 5 }, crew: 10 });
        player.ships = [ship];
        Ships.wreckShip(player, ship.id, world, { lost: true });
        expect(SeaWrecks.near(world, ship.q, ship.r).spices).toBe(5);
        const adrift = SeaWrecks.adriftNear(world, ship.q, ship.r);
        expect(adrift).toBe(Math.floor(10 * SeaWrecks.config().survivorShare));
        const p0 = pool(world, v);
        const got = SeaWrecks.rescue(world, ship.q, ship.r, 2, { fromPort: false });
        expect(got.adrift).toBe(2);
        expect(SeaWrecks.adriftNear(world, ship.q, ship.r)).toBe(adrift - 2);
        expect(pool(world, v)).toBeCloseTo(p0, 2);
        // the sea has the rest past adriftDays
        world.day += SeaWrecks.config().adriftDays + 1;
        expect(SeaWrecks.adriftNear(world, ship.q, ship.r)).toBe(0);
        expect(SeaWrecks.state(world).books.drowned).toBe(adrift - 2);
    });

    it('a rescue with no one adrift takes men who were at sea out of the nearest port\'s pool, never from nowhere', () => {
        const { world, list } = setup();
        const v = list[0];
        const near = Ships.portsNear(world, v.q, v.r, { limit: 1, here: true })[0];
        const p0 = pool(world, near);
        const got = SeaWrecks.rescue(world, v.q, v.r, 2);
        expect(got.port).toBe(2);
        expect(pool(world, near)).toBeCloseTo(p0 - 2, 2);
    });

    it('a sea event\'s find comes out of the wreck pool: none sunk, no cargo', () => {
        const { world, player, list } = setup();
        const v = list[0];
        const ship = shipAt(v.q + 1, v.r, { cargo: {} });
        player.ships = [ship];
        Pirates._applyOutcome(player, world, ship, { cargo: { spices: [3, 3] } });
        expect(ship.cargo.spices || 0).toBe(0);
        SeaWrecks.sink(world, ship.q, ship.r, { spices: 2 });
        Pirates._applyOutcome(player, world, ship, { cargo: { spices: [3, 3] } });
        expect(ship.cargo.spices).toBe(2);
    });
});

describe('the realms\' fleets are men', () => {
    function realmWithPorts(world) {
        for (const k of world.kingdoms) {
            KingdomNavy.updateFleet(k, world);
            if (k.navy && (k.navy.portSites || []).filter(p => Ships.isPortTile(world, p.q, p.r)).length) return k;
        }
        return null;
    }

    it('a fleet signs on its men out of its ports\' pools; strength without men lies unmanned; men paid off go back', () => {
        const { world } = setup();
        const k = realmWithPorts(world);
        expect(k).toBeTruthy();
        const sites = NavyHands._ports(world, k);
        const total = () => sites.reduce((a, p) => a + Ships.sailorsAt(world, p.q, p.r).exact, 0);
        k.navy.strength = 10;
        k.navy.hands = 0;
        k.navy.convictOars = 0;
        const t0 = total();
        NavyHands.manFleet(world, k);
        const per = NavyHands.config().sailorsPerStrength;
        expect(k.navy.hands).toBe(Math.min(Math.round(10 * per), Math.floor(t0 + 1e-6)));
        expect(total()).toBeCloseTo(t0 - k.navy.hands, 1);
        // a fleet bigger than its ports can man: the rest unmanned, and not counted at sea
        k.navy.strength = 100000;
        NavyHands.manFleet(world, k);
        expect(k.navy.unmanned).toBeGreaterThan(0);
        expect(KingdomNavy.effectiveStrength(k)).toBeLessThan(100000);
        // laid up: the men are paid off into the ports
        const h = k.navy.hands;
        const t1 = total();
        k.navy.strength = 0;
        NavyHands.manFleet(world, k);
        expect(k.navy.hands).toBe(0);
        expect(total()).toBeCloseTo(t1 + h, 1);
    });

    it('strength sunk takes its men: some come home, the rest are dead', () => {
        const { world } = setup();
        const k = realmWithPorts(world);
        const sites = NavyHands._ports(world, k);
        const total = () => sites.reduce((a, p) => a + Ships.sailorsAt(world, p.q, p.r).exact, 0);
        k.navy.strength = 10; k.navy.hands = 10; k.navy.convictOars = 0;
        k.navy.strength = 0; k.navy.sunk = 10;
        const t0 = total();
        NavyHands.manFleet(world, k);
        const home = Math.floor(10 * NavyHands.config().survivorShare);
        expect(total()).toBeCloseTo(t0 + home, 1);
        expect(k.navy.drowned).toBe(10 - home);
        expect(k.navy.hands).toBe(0);
    });

    it('your ship carried by a realm\'s boarders: her hull into its fleet, her hold to its port, her hands its prisoners until let go', () => {
        const { world, player } = setup();
        const k = realmWithPorts(world);
        const site = NavyHands._ports(world, k)[0];
        const ship = shipAt(site.q, site.r, { cargo: {}, crew: 6 });
        player.ships = [ship];
        const s0 = k.navy.strength;
        const f = { ships: [{ side: 'player', shipId: ship.id, taken: true, crew: 4, crewStart: 6 }], applied: false };
        SeaFights.applyToFleet(player, world, f, { kingdomId: k.id });
        expect(player.ships).toHaveLength(0);
        expect(k.navy.strength).toBeGreaterThan(s0);
        expect(NavyHands.prisoners(world, k.id).reduce((a, p) => a + p.n, 0)).toBe(4);
        const t0 = Ships.sailorsAt(world, site.q, site.r).exact;
        world.day += NavyHands.config().prisonerDays;
        NavyHands.processDay(world);
        expect(NavyHands.prisoners(world, k.id)).toHaveLength(0);
        // (let go into the realm's ports — the nearest one first)
        const all = NavyHands._ports(world, k).reduce((a, p) => a + Ships.sailorsAt(world, p.q, p.r).exact, 0);
        expect(all).toBeGreaterThanOrEqual(t0 + 4 - 1e-6);
    });
});

describe('rover bands are real', () => {
    it('a captain signs on men out of the port nearest the haven and cuts a hull out of its fleet', () => {
        const { world, player } = setup();
        const st = Pirates.ensure(player, world);
        const cap = Pirates.atLarge(player)[0];
        expect(cap).toBeTruthy();
        expect(cap.ships).toBeGreaterThanOrEqual(1);
        expect(cap.crew).toBeGreaterThanOrEqual(RoverBands.config().minCrew);
        expect(cap.strength).toBeLessThanOrEqual(cap.crew / RoverBands.config().crewPerStrength + 1e-9);
        const port = RoverBands.homePort(world, st, cap);
        expect(port).toBeTruthy();
        // a hull cut out of the fleet of a port near the haven: one fewer there, none made up
        const h = st.havens.find(x => x.id === cap.havenId);
        const near = Ships.portsNear(world, h.q, h.r, { limit: 3, here: true });
        const sum = () => near.reduce((a, p) => a + Ships.portFleet(world, p.q, p.r).n, 0);
        const f0 = sum();
        cap.ships = 0;
        expect(RoverBands.stealHull(world, st, cap)).toBe(f0 > 0);
        expect(sum()).toBe(Math.max(0, f0 - 1));
        for (const p of near) Ships.portFleet(world, p.q, p.r).n = 0;
        cap.ships = 0;
        expect(RoverBands.stealHull(world, st, cap)).toBe(false);
        expect(cap.ships).toBe(0);
    });

    it('pressed men are the band\'s own, no more than it has; a prize is the band\'s hull, and without one the captain is ashore', () => {
        const { world, player } = setup();
        Pirates.ensure(player, world);
        const cap = Pirates.atLarge(player)[0];
        cap.crew = 3;
        expect(RoverBands.press(cap, 10)).toBe(3);
        expect(cap.crew).toBe(0);
        cap.ships = 1;
        expect(RoverBands.loseShip(cap)).toBe(true);
        expect(cap.status).toBe('ashore');
        expect(RoverBands.loseShip(cap)).toBe(false);
        expect(Pirates._prizeReason(player, null, { type: 'pirate', captainId: cap.id }, world)).toBeTruthy();
    });

    it('the nameless rovers with no hull or men are not met at sea', () => {
        const { world, player } = setup();
        const st = Pirates.ensure(player, world);
        const r = RoverBands.nameless(st);
        r.crew = 0; r.ships = 0;
        expect(Pirates._anonPirates(st)).toBe(null);
        r.crew = 12; r.ships = 1;
        const e = Pirates._anonPirates(st);
        expect(e && e.strength).toBeLessThanOrEqual(RoverBands.namelessStrength(st));
    });

    it('a band\'s hold is fenced into its home port\'s market for coin out of that market\'s purse', () => {
        const { world, player } = setup();
        const st = Pirates.ensure(player, world);
        const cap = Pirates.atLarge(player)[0];
        const port = RoverBands.homePort(world, st, cap);
        const good = Ships._getTradeGoods().map(g => g.id).find(id => SettlementMarket.tracks(id));
        cap.hold = { [good]: 6 };
        const stock = SettlementMarket.stock(port.settlement, good);
        const coin = Economy.townPurse(port.settlement) + cap.loot;
        const paid = RoverBands.fence(world, st, cap);
        expect(cap.hold[good]).toBeUndefined();
        expect(SettlementMarket.stock(port.settlement, good)).toBeCloseTo(stock + 6, 2);
        expect(paid).toBeGreaterThanOrEqual(0);
        expect(Economy.townPurse(port.settlement) + cap.loot).toBeCloseTo(coin, 1);
    });

    it('your ship taken by rovers: hull, hands and hold to the band', () => {
        const { world, player, list } = setup();
        const st = Pirates.ensure(player, world);
        const r = RoverBands.nameless(st);
        const before = { crew: r.crew, ships: r.ships };
        const ship = shipAt(list[0].q + 1, list[0].r, { cargo: { wood: 3 }, crew: 5 });
        player.ships = [ship];
        SeaFights.applyToFleet(player, world, { ships: [{ side: 'player', shipId: ship.id, taken: true, crew: 4, crewStart: 5 }], applied: false }, {});
        expect(r.ships).toBe(before.ships + 1);
        expect(r.crew).toBe(before.crew + 4);
        expect(r.hold.wood).toBe(3);
    });
});

describe('ships and goods leave no gaps', () => {
    it('a hull sold to a port joins its fleet; one taken from it leaves', () => {
        const { world, list } = setup();
        const v = list[0];
        const n0 = Ships.portFleet(world, v.q, v.r).n;
        Ships._hullToPort(world, v.q, v.r, { typeId: 'cog', name: 'Gull' });
        expect(Ships.portFleet(world, v.q, v.r).n).toBe(n0 + 1);
        expect(Ships._hullFromPort(world, v.q, v.r).name).toBe('Gull');
        expect(Ships.portFleet(world, v.q, v.r).n).toBe(n0);
    });

    it('goods seized take their trade lots with them', () => {
        const { world, player, list } = setup();
        const v = list[0];
        const ship = shipAt(v.q, v.r, { cargo: { wood: 10 }, lots: { wood: { a: 10 } } });
        player.ships = [ship];
        BlockadeRunning._seize(player, world, ship, 0.5, 'test', { kingdomId: null, portQ: v.q, portR: v.r });
        expect(ship.cargo.wood).toBe(5);
        expect(ship.lots.wood.a).toBeCloseTo(5, 2);
    });
});
