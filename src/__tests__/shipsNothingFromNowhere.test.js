/**
 * Ships, nobody and nothing from nowhere:
 *   - convicts at the oars of a ship sold, seized or taken go to the crown's
 *     gang of the realm that holds the shore (or are let go and walk home
 *     where no law keeps them); sunk at sea, they drown with her; taken by
 *     rovers, they go off with them (systems/penalLabour.js shipGone);
 *   - hands put ashore on open coast, or deserting at sea, make for the
 *     nearest port's pool of sailors (systems/ships.js _returnSailors);
 *   - goods a blockade or a squadron seizes are landed in the realm's port,
 *     their worth paid to its chests out of that port's purse
 *     (Ships._seizedGoodsAshore);
 *   - a merchant's hold, robbed, comes out of the stores of the port she
 *     sailed from (systems/pirates.js).
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { PenalLabour } from '../systems/penalLabour.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Ships } from '../systems/ships.js';
import { Finance } from '../systems/finance.js';
import { BlockadeRunning } from '../systems/blockadeRunning.js';
import { Pirates } from '../systems/pirates.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Relationships } from '../systems/relationships.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
}, 120000);
beforeEach(() => {
    Utils.setSeed(11);
    Relationships._npcs = [];
});

// ── A small hand-made realm (as penalLabour.test.js) ──
const Y = 120;
function person(id, first, last, role = 'villager', extra = {}) {
    return { id, first, last, gender: 'male', born: 1000 - 30 * Y, role, traits: [], parents: [], kids: [], spouse: null, log: [], ...extra };
}
function makeWorld(laws = {}) {
    const folk = { q: 4, r: 4, annals: [], people: [person(2, 'Tom', 'Reed', 'farmer'), person(6, 'Jack', 'Straw', 'laborer')] };
    const ashford = { name: 'Ashford', type: 'town', q: 4, r: 4, population: 1200, kingdom: 'k1', economy: { gold: 500 }, folk, happiness: 60, npcCrimes: [] };
    const k1 = { id: 'k1', name: 'Valdor', ruler: 'Aldric', isAlive: true, capital: { q: 4, r: 4 }, treasury: 1000, territory: [{ q: 4, r: 4 }], laws: { punishment: 'standard', corporal: 'iron', penalLabour: 'oars', ...laws }, lord: { name: 'Aldric', traits: [], memory: [] } };
    return {
        day: 1000, generationParams: { seed: 7 }, units: [], kingdoms: [k1], width: 40, ashford, k1, folk,
        getTile: (q, r) => (q === 4 && r === 4 ? { q, r, kingdom: 'k1', settlement: ashford } : { q, r }),
        getKingdom: id => (id === 'k1' ? k1 : null),
        getSettlementViews: () => [ashford],
    };
}
const makePlayer = (extra = {}) => ({ name: 'Ash', q: 4, r: 4, gold: 500, health: 100, maxHealth: 100, karma: 0, renown: 10, reputation: {}, charisma: 5, strength: 5, skills: {}, inventory: {}, properties: [], ships: [], army: [], ...extra });
const galleyShip = (extra = {}) => ({ id: 'ship_1', typeId: 'war_galley', name: 'Gull', q: 4, r: 4, status: 'docked', condition: 100, customizations: [], cargo: {}, crew: 10, morale: 70, ...extra });
const sentence = (w, p, pid) => PenalLabour.sentenceFolk(p, w, { settlement: w.ashford, folk: w.folk, person: Townsfolk.get(w.folk, pid), sentence: 'galleys', crimeId: 'theft', severity: 2, kingdomId: 'k1', by: 'player', guilty: true });

describe('convicts at the oars of a ship gone from you', () => {
    it('sold or seized where the law keeps convicts: marched off to the crown\'s gang, not dropped', () => {
        const w = makeWorld();
        const ship = galleyShip();
        const p = makePlayer({ ships: [ship] });
        expect(sentence(w, p, 6).ok).toBe(true);
        expect(sentence(w, p, 2).ok).toBe(true);
        expect(ship.convictOars).toBe(2);
        p.ships = [];
        const res = PenalLabour.shipGone(w, p, ship, 'sold');
        expect(res.crown).toBe(2);
        expect(PenalLabour.state(p).convicts).toHaveLength(0);
        const crown = PenalLabour.worldState(w).crown;
        expect(crown).toHaveLength(2);
        expect(crown.every(c => c.site === 'crown:k1:galleys' && c.by === 'player-crown')).toBe(true);
        expect(ship.convictOars).toBeUndefined();
    });

    it('seized for debt (Finance._seizedShipAshore) does the same', () => {
        const w = makeWorld();
        const ship = galleyShip();
        const p = makePlayer({ ships: [ship] });
        expect(sentence(w, p, 6).ok).toBe(true);
        p.ships = [];
        Finance._seizedShipAshore(w, p, ship);
        expect(PenalLabour.state(p).convicts).toHaveLength(0);
        expect(PenalLabour.worldState(w).crown).toHaveLength(1);
    });

    it('where no law keeps convicts: let go, and they walk home free', () => {
        const w = makeWorld();
        const ship = galleyShip();
        const p = makePlayer({ ships: [ship] });
        expect(sentence(w, p, 6).ok).toBe(true);
        const jack = Townsfolk.get(w.folk, 6);
        expect(jack.away).toBeTruthy();
        w.k1.laws.penalLabour = 'none';
        p.ships = [];
        const res = PenalLabour.shipGone(w, p, ship, 'sold');
        expect(res.freed).toBe(1);
        expect(PenalLabour.state(p).convicts).toHaveLength(0);
        expect(PenalLabour.worldState(w).crown).toHaveLength(0);
        expect(jack.away).toBe(null);
        expect(jack.died == null).toBe(true);
        expect(PenalLabour.worldState(w).stats.freed).toBe(1);
    });

    it('sunk at sea, chained to the benches, they drown with her; taken by a realm, they go to its gang', () => {
        const w = makeWorld();
        const a = galleyShip({ id: 'ship_a' });
        const b = galleyShip({ id: 'ship_b', name: 'Tern' });
        const p = makePlayer({ ships: [a, b] });
        expect(sentence(w, p, 6).ok).toBe(true);
        // (the second convict to the second ship)
        PenalLabour.state(p).convicts[0].site = 'ship:ship_a';
        expect(sentence(w, p, 2).ok).toBe(true);
        PenalLabour.state(p).convicts[1].site = 'ship:ship_b';
        Ships.wreckShip(p, 'ship_a', w, { lost: true });
        expect(Townsfolk.get(w.folk, 6).died != null).toBe(true);
        Ships.wreckShip(p, 'ship_b', w, { lost: true, takenBy: 'k1' });
        expect(PenalLabour.worldState(w).crown.map(c => c.pid)).toEqual([2]);
        expect(PenalLabour.state(p).convicts).toHaveLength(0);
    });
});

// ── A real world's coast ──
function towns(world) {
    return world.getSettlementViews().filter(v => v && Number.isFinite(v.q) && world.getTile(v.q, v.r) && world.getTile(v.q, v.r).settlement);
}
function coastSetup(seed = 11) {
    const { world, player } = newGame(seed, { terrainGen: 3 });
    const ports = towns(world).filter(v => Ships.isPortTile(world, v.q, v.r));
    expect(ports.length).toBeGreaterThan(0);
    const v = ports[0];
    const tile = world.getTile(v.q, v.r);
    if (!tile.settlement.economy) Economy.initSettlement(tile.settlement);
    return { world, player, v, tile };
}
/** A hex near (q, r) with no town on it. */
function openCoastNear(world, q, r) {
    for (let d = 1; d < 6; d++) {
        for (const [dq, dr] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, -d], [-d, d]]) {
            const t = world.getTile(q + dq, r + dr);
            if (t && !t.settlement) return { q: q + dq, r: r + dr };
        }
    }
    return null;
}

describe('hands put ashore away from a port', () => {
    it('on open coast they make for the nearest port and join its pool', () => {
        const { world } = coastSetup();
        const v = towns(world).filter(x => Ships.isPortTile(world, x.q, x.r))[0];
        const at = openCoastNear(world, v.q, v.r);
        expect(at).toBeTruthy();
        expect(Ships.isPortTile(world, at.q, at.r)).toBe(false);
        const near = Ships.portsNear(world, at.q, at.r, { limit: 1 })[0];
        Ships._takeSailors(world, near.q, near.r, 2);
        const before = Ships.sailorsAt(world, near.q, near.r).exact;
        const out = {};
        expect(Ships._returnSailors(world, at.q, at.r, 2, out)).toBe(2);
        expect(out.town).toBe(near.name);
        expect(Ships.sailorsAt(world, near.q, near.r).exact).toBeCloseTo(before + 2, 2);
    });

    it('a crew paid off where she lies at anchor off the coast goes to the nearest port', () => {
        const { world, player } = coastSetup();
        const v = towns(world).filter(x => Ships.isPortTile(world, x.q, x.r))[0];
        const at = openCoastNear(world, v.q, v.r);
        const near = Ships.portsNear(world, at.q, at.r, { limit: 1 })[0];
        Ships._takeSailors(world, near.q, near.r, 3);
        const before = Ships.sailorsAt(world, near.q, near.r).exact;
        const ship = { id: 'ship_c', typeId: Ships._getShipTypes()[0].id, name: 'Wren', q: at.q, r: at.r, status: 'docked', condition: 100, customizations: [], cargo: {}, crew: 3, morale: 70 };
        player.ships = [ship];
        expect(Ships.dismissCrew(player, 'ship_c', 3, world).success).toBe(true);
        expect(Ships.sailorsAt(world, near.q, near.r).exact).toBeCloseTo(before + 3, 2);
    });
});

describe('goods seized at sea are landed, not lost', () => {
    it('a blockade\'s seizure goes into the realm\'s port stores, its worth to the chests out of the port\'s purse', () => {
        const { world, player } = coastSetup();
        const v = towns(world).find(x => Ships.isPortTile(world, x.q, x.r) && world.getTile(x.q, x.r).kingdom != null);
        expect(v).toBeTruthy();
        const tile = world.getTile(v.q, v.r);
        if (!tile.settlement.economy) Economy.initSettlement(tile.settlement);
        const kid = tile.kingdom;
        const k = world.getKingdom(kid);
        expect(k).toBeTruthy();
        const good = (Ships._getTradeGoods() || []).map(g => g.id).find(id => SettlementMarket.tracks(id));
        expect(good).toBeTruthy();
        const ship = { id: 'ship_d', typeId: Ships._getShipTypes()[0].id, name: 'Dove', q: v.q, r: v.r, status: 'at_sea', condition: 100, customizations: [], cargo: { [good]: 10 }, crew: 4, morale: 70 };
        player.ships = [ship];
        const stock = SettlementMarket.stock(tile.settlement, good);
        const coin = (Number(k.treasury) || 0) + (Economy.townPurse(tile.settlement) || 0);
        const t0 = Number(k.treasury) || 0;
        const seized = BlockadeRunning._seize(player, world, ship, 0.5, 'test', { kingdomId: kid, portQ: v.q, portR: v.r });
        expect(seized[good]).toBe(5);
        expect(ship.cargo[good]).toBe(5);
        expect(SettlementMarket.stock(tile.settlement, good)).toBeCloseTo(stock + 5, 2);
        expect(Number(k.treasury)).toBeGreaterThanOrEqual(t0);
        // (coin only moved: the port's purse to the crown's chests)
        expect((Number(k.treasury) || 0) + (Economy.townPurse(tile.settlement) || 0)).toBeCloseTo(coin, 1);
    });
});

describe('a merchant\'s hold is the goods of the port she sailed from', () => {
    it('she carries no more than its stores hold', () => {
        const { world, player, v, tile } = coastSetup();
        player.q = v.q; player.r = v.r;
        const m = SettlementMarket.ensure(tile.settlement);
        if (m) for (const k of Object.keys(m.stock)) m.stock[k] = 0;
        for (let i = 0; i < 6; i++) {
            const e = Pirates._merchantEnemy(player, world);
            expect(Object.keys(e.cargo)).toHaveLength(0);
            expect(e.fromQ).toBe(v.q);
        }
    });
});
