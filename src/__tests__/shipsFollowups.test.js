// Ships follow-ups: a ship held off an icebound port may divert or put back;
// a ship sold loses nothing aboard (hold to packs or the port's stores, hands
// to the port's pool); no dangling player.boardedShip; a house sold warns of
// the pets kept there; a yard that can't build a type names the nearest that can.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { ActionMenu } from '../ui/actionMenu/index.js';
import { Ships } from '../systems/ships.js';
import { Climate } from '../world/climate.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Economy } from '../world/economy.js';
import { Housing } from '../systems/housing.js';
import { AnimalCompanions } from '../systems/animalCompanions.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

let cached = null;
function setup() {
    if (!cached) {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const ports = world.getSettlementViews().filter(v => Ships.isPortTile(world, v.q, v.r) && Ships.hasDock(world, v.q, v.r));
        cached = { world, player, ports };
    }
    const { world, player, ports } = cached;
    const type = Ships._getShipTypes()[0];
    player.ships = [];
    player.boardedShip = null;
    player.gold = 1000;
    player.inventory = {};
    return { world, player, ports, type };
}

function mkShip(type, port, extra = {}) {
    return { id: 'ship_fu1', name: 'Gull', typeId: type.id, q: port.q, r: port.r, status: 'docked', condition: 80,
        crew: type.crewRequired, morale: 70, cargo: {}, customizations: [], dockedAt: port.name, ...extra };
}

describe('An ice-held ship diverts or puts back', () => {
    it('stands off the ice, then bears away for an open harbour from where she lies', () => {
        const { world, player, ports, type } = setup();
        expect(ports.length).toBeGreaterThan(2);
        const [home, frozen] = ports;
        const ship = mkShip(type, home);
        player.ships = [ship];
        vi.spyOn(Climate, 'icebound').mockImplementation((w, q, r) => q === frozen.q && r === frozen.r);
        expect(Ships.moveShip(player, ship.id, frozen.q, frozen.r, frozen.name, world).success).toBe(true);
        expect(ship.lastPort).toMatchObject({ q: home.q, r: home.r });
        for (let i = 0; i < 40 && !ship.iceHeld; i++) Ships.processDaily(player, world);
        expect(ship.iceHeld).toBe(true);
        expect(ship.status).toBe('moving');
        // a docked-ship order is refused, as before
        expect(Ships.moveShip(player, ship.id, home.q, home.r, home.name, world).success).toBe(false);

        const opts = Ships.divertOptions(player, world, ship.id);
        expect(opts.from).toMatchObject({ q: frozen.q, r: frozen.r });
        expect(opts.ports.length).toBeGreaterThan(0);
        expect(opts.ports.some(p => p.q === frozen.q && p.r === frozen.r)).toBe(false);
        expect(opts.back).toMatchObject({ q: home.q, r: home.r, frozen: false });
        // not into the ice again
        expect(Ships.divert(player, ship.id, frozen.q, frozen.r, frozen.name, world).success).toBe(false);

        const to = opts.ports[0];
        const res = Ships.divert(player, ship.id, to.q, to.r, to.name, world);
        expect(res.success).toBe(true);
        expect(ship.iceHeld).toBeUndefined();
        expect([ship.q, ship.r]).toEqual([frozen.q, frozen.r]);
        expect([ship.destQ, ship.destR]).toEqual([to.q, to.r]);
        expect(ship.travelDaysLeft).toBe(Math.max(1, Math.ceil(to.dist / Ships.getSailingSpeed(player, ship))));
        for (let i = 0; i < 60 && ship.status === 'moving'; i++) Ships.processDaily(player, world);
        expect(ship.status).toBe('docked');
        expect([ship.q, ship.r]).toEqual([to.q, to.r]);
        expect(ship.lastPort).toBeUndefined();
    });

    it('puts back to her last port; a ship not held by the ice keeps her course', () => {
        const { world, player, ports, type } = setup();
        const [home, frozen] = ports;
        const ship = mkShip(type, home);
        player.ships = [ship];
        let ice = false;
        vi.spyOn(Climate, 'icebound').mockImplementation((w, q, r) => ice && q === frozen.q && r === frozen.r);
        Ships.moveShip(player, ship.id, frozen.q, frozen.r, frozen.name, world);
        expect(Ships.divert(player, ship.id, home.q, home.r, home.name, world).success).toBe(false);
        expect(Ships.divertOptions(player, world, ship.id)).toBeNull();
        ice = true;
        for (let i = 0; i < 40 && !ship.iceHeld; i++) Ships.processDaily(player, world);
        const res = Ships.putBack(player, ship.id, world);
        expect(res.success).toBe(true);
        expect([ship.destQ, ship.destR]).toEqual([home.q, home.r]);
    });

    it('the manage panel offers "Divert to" rows and "Put back" for an ice-held ship', () => {
        const { world, player, ports, type } = setup();
        const [home, frozen] = ports;
        const ship = mkShip(type, home);
        player.ships = [ship];
        vi.spyOn(Climate, 'icebound').mockImplementation((w, q, r) => q === frozen.q && r === frozen.r);
        Ships.moveShip(player, ship.id, frozen.q, frozen.r, frozen.name, world);
        for (let i = 0; i < 40 && !ship.iceHeld; i++) Ships.processDaily(player, world);
        const shown = [];
        const game = { world, player, ui: { showCustomPanel: (t, h) => shown.push(h), hideCustomPanel() {}, showNotification() {}, updateStats() {} } };
        ActionMenu._showShipManagePanel(game, world.getTile(home.q, home.r), ship.id);
        const html = shown[shown.length - 1];
        expect(html).toMatch(/Held by the ice/);
        expect(html).toMatch(/Divert to /);
        expect(html).toMatch(/_divertShip\('ship_fu1'/);
        expect(html).toMatch(/Put back to /);
        const to = Ships.divertOptions(player, world, ship.id).ports[0];
        window._divertShip(ship.id, to.q, to.r);
        expect([ship.destQ, ship.destR]).toEqual([to.q, to.r]);
    });
});

describe('Selling a ship loses nothing aboard', () => {
    it('her hold goes into your packs when you stand at her quay', () => {
        const { world, player, ports, type } = setup();
        const port = ports[0];
        player.q = port.q; player.r = port.r;
        const ship = mkShip(type, port, { cargo: { food: 3 } });
        player.ships = [ship];
        const q = Ships.saleQuote(player, world, ship.id);
        expect(q.packs.food).toBe(3);
        const res = Ships.sellShip(player, ship.id, world);
        expect(res.success).toBe(true);
        expect(player.inventory.food).toBe(3);
        expect(player.ships.length).toBe(0);
        expect(res.message).toMatch(/Into your packs/);
    });

    it('sold with her: the port buys the hold into its stores, out of its purse; her hands go back into its pool', () => {
        const { world, player, ports, type } = setup();
        const port = ports[0];
        const tile = world.getTile(port.q, port.r);
        const town = tile.settlement;
        const good = ['grain', 'fish', 'wood', 'cloth'].find(g => SettlementMarket.tracks(g)) || Object.keys(SettlementMarket.config().goods)[0];
        expect(SettlementMarket.tracks(good)).toBe(true);
        player.q = port.q; player.r = port.r;
        const ship = mkShip(type, port, { cargo: { [good]: 6 } });
        player.ships = [ship];
        // the port's pool short of hands, so the paid-off crew shows
        Ships._takeSailors(world, port.q, port.r, 1e6);
        const poolBefore = Ships.sailorsAt(world, port.q, port.r).n;
        SettlementMarket.ensure(town);
        const stockBefore = SettlementMarket.stock(town, good);
        const purseBefore = Economy.townPurse(town);
        const goldBefore = player.gold;
        const q = Ships.saleQuote(player, world, ship.id, { cargo: 'withShip' });
        expect(q.packs).toEqual({});
        expect(q.market[good].n).toBe(6);
        expect(q.crewAshore).toBe(type.crewRequired);
        const res = Ships.sellShip(player, ship.id, world, { cargo: 'withShip' });
        expect(res.success).toBe(true);
        expect(player.inventory[good] || 0).toBe(0);
        expect(SettlementMarket.stock(town, good)).toBeCloseTo(stockBefore + 6, 5);
        expect(res.cargoGold).toBeGreaterThan(0);
        expect(player.gold - goldBefore).toBeCloseTo(res.salePrice + res.cargoGold, 2);
        if (purseBefore != null) expect(purseBefore - Economy.townPurse(town)).toBeCloseTo(res.salePrice + res.cargoGold, 2);
        expect(Ships.sailorsAt(world, port.q, port.r).n).toBe(Math.min(poolBefore + type.crewRequired, Ships.sailorsAt(world, port.q, port.r).cap));
    });

    it('a port that cannot pay for her hold holds the sale until it is unloaded', () => {
        const { world, player, ports, type } = setup();
        const port = ports[0];
        const town = world.getTile(port.q, port.r).settlement;
        const ship = mkShip(type, port, { cargo: { food: 50 } });
        player.ships = [ship];
        player.q = -99; player.r = -99; // not at her quay: nothing to the packs
        const keep = town.economy;
        town.economy = { ...(keep || {}), gold: Ships.saleQuote(player, world, ship.id).asked + 1 };
        const res = Ships.sellShip(player, ship.id, world);
        town.economy = keep;
        expect(res.success).toBe(false);
        expect(res.stuck.food).toBeGreaterThan(0);
        expect(player.ships.length).toBe(1);
        expect(ship.cargo.food).toBe(50);
    });

    it('the sell confirm says what happens to her hold, hands and officers', () => {
        const { world, player, ports, type } = setup();
        const port = ports[0];
        player.q = port.q; player.r = port.r;
        const ship = mkShip(type, port, { cargo: { food: 2 }, officers: { bosun: { name: 'Ada Reed', slot: 1 } } });
        player.ships = [ship];
        const shown = [];
        const game = { world, player, ui: { showCustomPanel: (t, h) => shown.push(h), hideCustomPanel() {}, showNotification() {}, updateStats() {} } };
        ActionMenu._showShipManagePanel(game, world.getTile(port.q, port.r), ship.id);
        window._sellShipConfirm(ship.id, 10);
        const html = shown[shown.length - 1];
        expect(html).toMatch(/Into your packs: 2 food/);
        expect(html).toMatch(/paid off ashore/);
        expect(html).toMatch(/Ada Reed/);
        expect(html).toMatch(/Sell her hold with her instead/);
        window._sellShipConfirm(ship.id, 10, 'withShip');
        expect(shown[shown.length - 1]).toMatch(/merchants buy 2 food/);
        expect(shown[shown.length - 1]).toMatch(/Take what fits into your packs instead/);
    });
});

describe('No dangling boardedShip', () => {
    it('a ship wrecked under you sets you ashore at the nearest port', () => {
        const { world, player, ports, type } = setup();
        const port = ports[0];
        // a water hex next to the port
        const water = (function find() {
            for (let dq = -2; dq <= 2; dq++) for (let dr = -2; dr <= 2; dr++) {
                const t = world.getTile(port.q + dq, port.r + dr);
                if (Ships.isWaterTile(t)) return t;
            }
            return null;
        })();
        expect(water).toBeTruthy();
        const ship = mkShip(type, port, { status: 'at_sea', q: water.q, r: water.r });
        player.ships = [ship];
        player.boardedShip = ship.id;
        player.q = water.q; player.r = water.r;
        const res = Ships.wreckShip(player, ship.id, world, { lost: true });
        expect(res.success).toBe(true);
        expect(player.boardedShip).toBeNull();
        expect(res.ashoreAt).toBeTruthy();
        expect(Ships.isPortTile(world, player.q, player.r)).toBe(true);
    });

    it('a boardedShip pointing at no ship of yours is cleared by the day', () => {
        const { world, player, ports } = setup();
        player.q = ports[0].q; player.r = ports[0].r;
        player.boardedShip = 'ship_gone';
        Ships.processDaily(player, world);
        expect(player.boardedShip).toBeNull();
    });
});

describe('Selling a house with pets kept there', () => {
    it('the confirm names the pets and says they come back to you', () => {
        const { world, player, ports } = setup();
        const tile = world.getTile(ports[0].q, ports[0].r);
        const ht = Housing._getHouseTypes ? Housing._getHouseTypes()[0] : null;
        const typeId = ht ? ht.id : ((Housing.getAvailableHouses(tile.settlement.type) || [])[0] || {}).id;
        player.houses = [{ q: tile.q, r: tile.r, typeId, condition: 90, upgrades: [], settlementName: tile.settlement.name }];
        const spy = vi.spyOn(AnimalCompanions, 'keptAtHome').mockReturnValue([{ id: 'a1', name: 'Rex', species: 'dog' }]);
        const shown = [];
        const game = { world, player, ui: { showCustomPanel: (t, h) => shown.push(h), hideCustomPanel() {}, showNotification() {}, updateStats() {} } };
        ActionMenu.showManageHouseMenu(game, tile);
        window._sellHouseConfirm();
        expect(spy).toHaveBeenCalledWith(player, `house:${tile.q},${tile.r}`);
        const html = shown[shown.length - 1];
        expect(html).toMatch(/Rex/);
        expect(html).toMatch(/back to you/);
        player.houses = [];
    });
});

describe('A yard that cannot build a type names the nearest that can', () => {
    it('lists ports whose shipwrights know the craft, nearest first, in the build tab and the refusal', () => {
        const { world, player, ports, type } = setup();
        const here = ports[0];
        const yes = new Set(ports.slice(1, 3).map(p => world.getTile(p.q, p.r).settlement));
        vi.spyOn(Ships, 'canBuild').mockImplementation((pl, w, s) => ({ ok: yes.has(s), missing: ['x'], names: 'Shipbuilding' }));
        const yards = Ships.portsThatBuild(player, world, type, here.q, here.r);
        expect(yards.length).toBe(2);
        expect(yards[0].dist).toBeLessThanOrEqual(yards[1].dist);
        const tile = world.getTile(here.q, here.r);
        const res = Ships.commissionShip(player, here.q, here.r, type.id, 'Test', [], world);
        expect(res.success).toBe(false);
        expect(res.message).toContain(yards[0].name);
        const shown = [];
        const game = { world, player, ui: { showCustomPanel: (t, h) => shown.push(h), hideCustomPanel() {}, showNotification() {}, updateStats() {} } };
        ActionMenu.showShipyardMenu(game, tile);
        expect(shown[shown.length - 1]).toContain('the nearest yards that can');
        expect(shown[shown.length - 1]).toContain(yards[0].name);
    });
});
