/**
 * Three real-economy gaps closed (2026-11-28):
 *   - a ship's officer signed on ashore has their daily wage (and arrears)
 *     sent home to their own purse — left with their kin or town while at sea
 *     — not to the port (systems/shipOfficers.js _payHome); one promoted from
 *     the hands, with no roll record, still spends it at the port;
 *   - a ship seized for debt (systems/finance.js _seize) has her hold sold into
 *     the port's market (the coin against the debt) and her hands and officers
 *     put ashore, not lost with her;
 *   - auto-sell and distribution plans see what a property keeps by good
 *     (property.held), and a consignment come home to a store that cannot
 *     take it is kept there (held), not left with the town's merchants.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { Ships } from '../systems/ships.js';
import { ShipOfficers } from '../systems/shipOfficers.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Finance } from '../systems/finance.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { Distribution } from '../player/distribution.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
}, 120000);

const r2 = v => Math.round(v * 100) / 100;

function ports(world) {
    return world.getSettlementViews().filter(v => v && Number.isFinite(v.q) && world.getTile(v.q, v.r) && world.getTile(v.q, v.r).settlement && Ships.isPortTile(world, v.q, v.r));
}

function ready(world, v) {
    const tile = world.getTile(v.q, v.r);
    if (!tile.settlement.folk) Townsfolk.seed(tile.settlement, world, { q: v.q, r: v.r });
    if (!tile.settlement.economy) Economy.initSettlement(tile.settlement);
    return tile;
}

/** The coin of a town: its purse and the purses of its people at home. */
function townCoin(tile) {
    const folk = tile.settlement.folk;
    return r2(Economy.townPurse(tile.settlement) + folk.people.reduce((a, x) => a + (x && !x.away && x.died == null && typeof x.purse === 'number' ? x.purse : 0), 0));
}

/** A real world: the ship docked at its first port, a grown townsperson of its second port gone to sea as her navigator. */
function officerSetup(seed = 11) {
    const { world, player } = newGame(seed, { terrainGen: 3 });
    const ps = ports(world);
    expect(ps.length).toBeGreaterThan(1);
    const port = ready(world, ps[0]);
    const home = ready(world, ps[1]);
    const type = Ships._getShipTypes().slice().sort((a, b) => b.crewRequired - a.crewRequired)[0];
    const ship = { id: 'ship_g', typeId: type.id, name: 'Gull', q: port.q, r: port.r, status: 'docked', condition: 100, customizations: [], cargo: {}, crew: 12, morale: 70 };
    player.q = port.q; player.r = port.r;
    player.gold = 50000;
    player.ships = [ship];
    const day = world.day || 0;
    const p = Townsfolk.residents(home.settlement.folk).find(x => x && Townsfolk.isHere(x) && Townsfolk.age(x, day) >= 25);
    expect(p).toBeTruthy();
    p.away = { d: day, to: ship.name, far: 'sea', q: ship.q, r: ship.r, ship: ship.id, post: 'navigator' };
    delete home.settlement.folk._index;
    const slot = ShipOfficers.candidates(ship, 'navigator')[0].slot;
    ship.officers = {
        navigator: { slot, name: Townsfolk.name(p), skill: 50, loyalty: 70, since: day, arrears: 0, owedDays: 0, victories: 0, defeats: 0, folk: { q: home.q, r: home.r, pid: p.id, town: home.settlement.name } },
    };
    return { world, player, ship, port, home, p };
}

describe('ship officers are paid at home', () => {
    it('one signed on ashore has the day\'s wage sent to their own purse at home, not to the port', () => {
        const { world, player, ship, port, home, p } = officerSetup();
        const pay = ShipOfficers.post('navigator').pay;
        expect(pay).toBeGreaterThan(0);
        const home0 = townCoin(home);
        const port0 = townCoin(port);
        const gold0 = player.gold;
        ShipOfficers.processDay(player, world, null);
        expect(ship.officers.navigator).toBeTruthy();
        expect(r2(gold0 - player.gold)).toBeCloseTo(pay, 2);
        // (left with their kin or their town while they are at sea: counted there)
        expect(townCoin(home)).toBeCloseTo(home0 + pay, 2);
        expect(townCoin(port)).toBeCloseTo(port0, 2);
        expect(p.away && p.away.far).toBe('sea');
    });

    it('arrears paid off go home too; a hand promoted from the berths is paid at the port', () => {
        const { world, player, ship, port, home } = officerSetup();
        ship.officers.navigator.arrears = 20;
        const home0 = townCoin(home);
        const res = ShipOfficers.payArrears(player, world, ship);
        expect(res.success).toBe(true);
        expect(townCoin(home)).toBeCloseTo(home0 + 20, 2);
        // the same officer with no roll record: the port's purse
        delete ship.officers.navigator.folk;
        const port0 = townCoin(port);
        const home1 = townCoin(home);
        ShipOfficers.processDay(player, world, null);
        expect(townCoin(port)).toBeCloseTo(port0 + ShipOfficers.post('navigator').pay, 2);
        expect(townCoin(home)).toBeCloseTo(home1, 2);
    });
});

describe('a ship seized for debt', () => {
    it('her hold is sold into the port\'s market against the debt; her hands and officers go ashore', () => {
        const { world, player, ship, port, home, p } = officerSetup();
        Finance.loadState(player, world);
        const bank = Finance.openBanks(player)[0];
        player.q = bank.q; player.r = bank.r;
        player.gold = 2000;
        const res = Finance.takeLoan(player, world, bank.id, 'small');
        expect(res.success, res.reason).toBe(true);
        const loan = res.loan;
        player.gold = 0;
        const s = port.settlement;
        SettlementMarket.ensure(s);
        s.economy.gold = Math.max(_n(s.economy.gold), 20000);
        ship.cargo = { iron: 20 };
        const iron0 = SettlementMarket.stock(s, 'iron');
        Ships.sailorsAt(world, port.q, port.r);
        s.sailorPool = { n: 0, day: world.day };
        const owed0 = loan.totalOwed;
        const st = Finance.state(player);
        const out = { notices: [] };
        Finance._seize(world, player, st, loan, out);
        expect(player.ships).toHaveLength(0);
        const n = out.notices.find(x => x.title === 'Ship Seized');
        expect(n && n.text).toMatch(/Her hold/);
        // the iron went to the port's stalls, not into nothing
        expect(SettlementMarket.stock(s, 'iron')).toBeGreaterThanOrEqual(iron0 + 20 - 0.01);
        expect(loan.totalOwed).toBeLessThan(owed0);
        // 12 aboard, one an officer from ashore: 11 hands into the pool, the officer home
        expect(Ships.sailorsAt(world, port.q, port.r).n).toBe(11);
        expect(Townsfolk.isHere(p)).toBe(true);
        expect(home).toBeTruthy();
    });
});

function _n(v) { return typeof v === 'number' && Number.isFinite(v) ? v : 0; }

/** Build `type` near the start town, finished and auto-selling. */
function build(world, player, type) {
    const at = world.getTile(player.q, player.r);
    player.gold = 100000;
    for (let dq = -3; dq <= 3; dq++) {
        for (let dr = -3; dr <= 3; dr++) {
            const t = world.getTile(at.q + dq, at.r + dr);
            if (!t || !t.terrain || !t.terrain.passable || t.settlement || (t.playerProperties && t.playerProperties.length)) continue;
            const r = PlayerEconomy.buildProperty(player, type, t, world, { free: true });
            const pr = t.playerProperties && t.playerProperties[0];
            if (r && r.success !== false && pr) {
                pr.underConstruction = false;
                pr.constructionDaysLeft = 0;
                pr.autoSell = true;
                return { tile: t, prop: pr };
            }
        }
    }
    return null;
}

describe('what a property keeps by good (property.held)', () => {
    it('auto-sell sells it into the market with the output; a distribution plan leaves it be', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const got = build(world, player, 'PASTURE');
        expect(got).toBeTruthy();
        const { tile, prop } = got;
        const town = PlayerEconomy.autoSellTown(world, tile, prop);
        SettlementMarket.ensure(town);
        town.economy.gold = Math.max(_n(town.economy.gold), 20000);
        const iron0 = SettlementMarket.stock(town, 'iron');
        prop.held = { iron: 6 };
        PlayerEconomy.produceGoods(player, world);
        expect(prop.held).toBeUndefined();
        expect(SettlementMarket.stock(town, 'iron')).toBeCloseTo(iron0 + 6, 2);
        expect(player._autoSalesToday.some(x => x.good === 'iron' && x.n === 6)).toBe(true);
        // under a plan (which says where the output goes) it is not auto-sold
        prop.held = { iron: 4 };
        prop.distPlan = 'plan_x';
        PlayerEconomy.produceGoods(player, world);
        expect(prop.held).toEqual({ iron: 4 });
    });
});

// ── Distribution on a bare world (as distribution.test.js) ──

const GRASS = { id: 'grassland', name: 'Grassland', passable: true, moveCost: 1 };

function mkTown(name) {
    const s = { name, type: 'town', population: 2000, happiness: 50 };
    SettlementMarket.ensure(s);
    s.economy = { gold: 20000 };
    return s;
}

function makeWorld(towns, { W = 40, H = 20 } = {}) {
    const tiles = new Map();
    return {
        width: W, height: H, day: 10, units: [], events: [], kingdoms: [],
        getTile(q, r) {
            if (r < 0 || r >= H) return null;
            q = ((q % W) + W) % W;
            const key = `${q},${r}`;
            if (!tiles.has(key)) tiles.set(key, { q, r, terrain: GRASS, settlement: towns[key] || null, kingdom: null, regionId: 1 });
            return tiles.get(key);
        },
        getSettlementViews() {
            return Object.entries(towns).map(([k, s]) => { const [q, r] = k.split(',').map(Number); return { q, r, name: s.name }; });
        },
        getKingdom() { return null; },
    };
}

const mkPlayer = () => ({ name: 'Tester', q: 5, r: 5, gold: 5000, inventory: {}, maxInventory: 99, skills: { commerce: 0 }, properties: [] });

function own(player, world, q, r, type, extra = {}) {
    const def = PlayerEconomy.getPropertyDef(type);
    const tile = world.getTile(q, r);
    const pr = { type, name: def.name, produces: def.produces, productionRate: def.productionRate, upkeep: 0, level: 1, daysOwned: 1, storage: 0, inputStorage: 0, activeRecipe: null, ...extra };
    tile.playerProperties = [...(tile.playerProperties || []), pr];
    tile.playerProperty = tile.playerProperties[0];
    player.properties.push({ q, r, type, name: def.name, produces: def.produces });
    return pr;
}

describe('distribution and what a property keeps', () => {
    it('a plan sends the kept units of its own good with the day\'s output', () => {
        const world = makeWorld({ '5,5': mkTown('Hempton') });
        const player = mkPlayer();
        const farm = own(player, world, 5, 5, 'hemp_farm', { held: { hemp: 6 } });
        const walk = own(player, world, 5, 5, 'rope_walk', { activeRecipe: 'ROPE' });
        const plan = Distribution.ensurePlan(player, world, 5, 5, 'hemp_farm').plan;
        Distribution.addShare(player, world, plan.id, { kind: 'property', q: 5, r: 5, type: 'rope_walk' }, 50);
        world.day++;
        farm.storage += 10;
        farm.lastOutput = 10;
        farm.lastGood = 'hemp';
        farm.outputDay = world.day;
        Distribution.processDay(world, player);
        // 10 made + 6 kept: half of 16 to the rope walk, the rest in the store
        expect(walk.inputStorage).toBe(8);
        expect(farm.storage).toBe(8);
        expect(farm.held).toBeUndefined();
    });

    it('a consignment back home to a store that no longer takes it is kept there by good, not left with the merchants', () => {
        const s = mkTown('Hempton');
        const world = makeWorld({ '5,5': s });
        const player = mkPlayer();
        const farm = own(player, world, 5, 5, 'hemp_farm');
        const plan = Distribution.ensurePlan(player, world, 5, 5, 'hemp_farm').plan;
        const st = Distribution.state(player);
        // the store is full: the load cannot go back into it
        farm.storage = PlayerEconomy.getStorageCapacity(player, farm);
        const hemp0 = SettlementMarket.stock(s, 'hemp');
        const c = { id: 'c1', planId: plan.id, legId: plan.rest.id, from: { q: 5, r: 5 }, good: 'hemp', qty: 7, lots: null };
        const out = { notices: [] };
        Distribution._home(world, player, st, c, out);
        expect(farm.held).toEqual({ hemp: 7 });
        expect(SettlementMarket.stock(s, 'hemp')).toBeCloseTo(hemp0, 2);
        expect(out.notices.some(n => n.title === 'Goods Left Behind')).toBe(false);
    });
});
