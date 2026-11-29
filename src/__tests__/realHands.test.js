/**
 * Real hands, nobody from nowhere: household servants sent for from other
 * towns when the home town has too few (player/household.js, through
 * systems/farHire.js and player/farCalls.js); a port's finite pool of sailors
 * (systems/ships.js sailorsAt), taken by hiring, refilled slowly, and given
 * back when hands are paid off; officers signed on from a port's old hands
 * (systems/shipOfficers.js hire) and pilots (systems/seaPassage.js
 * pilotOffer) who are the port's own townsfolk, their fees into their purses.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Household } from '../player/household.js';
import { FarCalls } from '../player/farCalls.js';
import { FarHire } from '../systems/farHire.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Ships } from '../systems/ships.js';
import { ShipOfficers } from '../systems/shipOfficers.js';
import { SeaPassage } from '../systems/seaPassage.js';
import { Relationships } from '../systems/relationships.js';
import { Economy } from '../world/economy.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
}, 120000);
beforeEach(() => {
    Relationships._npcs = [];
});

const r2 = v => Math.round(v * 100) / 100;

function towns(world) {
    return world.getSettlementViews().filter(v => v && Number.isFinite(v.q) && world.getTile(v.q, v.r) && world.getTile(v.q, v.r).settlement);
}

/** A real world; the player with a house in its first town, whose people will none of them serve. */
function householdSetup(seed = 11) {
    const { world, player } = newGame(seed, { terrainGen: 3 });
    const v = towns(world)[0];
    const tile = world.getTile(v.q, v.r);
    if (!tile.settlement.folk) Townsfolk.seed(tile.settlement, world, { q: v.q, r: v.r });
    if (!tile.settlement.economy) Economy.initSettlement(tile.settlement);
    // (every grown townsperson at home has work already: none free to take service)
    for (const p of tile.settlement.folk.people) if (!p.job) p.job = { id: 'labourer', since: 0 };
    player.q = v.q; player.r = v.r;
    player.gold = 5000;
    player.houses = [{ q: v.q, r: v.r, typeId: 'cottage', upgrades: [], condition: 100, settlementName: tile.settlement.name }];
    const key = `house:${v.q},${v.r}`;
    Household.home(player, key, true, { town: tile.settlement.name });
    return { world, player, tile, key };
}

/** A real world's port, its ship docked there, the player aboard at the quay. */
function portSetup(seed = 11) {
    const { world, player } = newGame(seed, { terrainGen: 3 });
    const ports = towns(world).filter(v => Ships.isPortTile(world, v.q, v.r));
    expect(ports.length).toBeGreaterThan(1);
    const v = ports[0];
    const tile = world.getTile(v.q, v.r);
    if (!tile.settlement.folk) Townsfolk.seed(tile.settlement, world, { q: v.q, r: v.r });
    if (!tile.settlement.economy) Economy.initSettlement(tile.settlement);
    const type = Ships._getShipTypes().slice().sort((a, b) => b.crewRequired - a.crewRequired)[0];
    const ship = { id: 'ship_rh', typeId: type.id, name: 'Gull', q: v.q, r: v.r, status: 'docked', condition: 100, customizations: [], cargo: {}, crew: 0, morale: 70 };
    player.q = v.q; player.r = v.r;
    player.gold = 50000;
    player.ships = [ship];
    return { world, player, tile, ship, ports };
}

describe('servants from afar', () => {
    it('with no one willing at home, offers people of other towns (no one made up), who come and enter service', () => {
        const { world, player, tile, key } = householdSetup();
        const list = Household.candidates(player, world, key, 'maid');
        expect(list.length).toBeGreaterThan(0);
        for (const c of list) {
            expect(c.far).toBe(true);
            expect(c.q === tile.q && c.r === tile.r).toBe(false);
            const { p } = FarHire.person(world, { q: c.q, r: c.r, pid: c.pid });
            expect(p && Townsfolk.name(p)).toBe(c.name);
        }
        const c = list[0];
        const { at, p } = FarHire.person(world, { q: c.q, r: c.r, pid: c.pid });
        Townsfolk.purse(at.folk, p, world);
        const purse0 = p.purse;
        const gold0 = player.gold;
        const res = Household.hire(player, world, key, 'maid', c.id);
        expect(res.success).toBe(true);
        // the journey into their own purse; they are on the way
        expect(player.gold).toBeCloseTo(gold0 - c.travel, 2);
        expect(p.purse).toBeCloseTo(purse0 + c.travel, 2);
        expect(Household.coming(player, key)).toHaveLength(1);
        expect(Household.home(player, key).servants).toHaveLength(0);
        // the day they arrive: moved to the home town, in service, linked to their new record
        world.day = res.coming.arrives;
        const out = FarCalls.processDay(player, world);
        expect(out.arrived).toHaveLength(1);
        const s = Household.home(player, key).servants[0];
        expect(s && s.role).toBe('maid');
        expect(s.folkId).not.toBe(null);
        const np = Townsfolk.get(tile.settlement.folk, s.folkId);
        expect(np && Townsfolk.name(np)).toBe(s.name);
        expect(Townsfolk.isHere(np)).toBe(true);
        expect(Household.coming(player, key)).toHaveLength(0);
        // their wage goes into their own purse on the roll
        const before = np.purse;
        Household.home(player, key).larder = { bread: 10 };
        Household.processDay(player, world);
        expect(np.purse).toBeGreaterThan(before - 0.01);
        expect(s.held).toBeGreaterThan(0);
    });

    it('one sent for can be called off: they stay at home', () => {
        const { world, player, key } = householdSetup();
        const c = Household.candidates(player, world, key, 'cook')[0];
        const res = Household.hire(player, world, key, 'cook', c.id);
        const { p } = FarHire.person(world, { q: c.q, r: c.r, pid: c.pid });
        expect(p.farCall).toBeTruthy();
        expect(Household.callOff(player, world, res.coming.key).success).toBe(true);
        expect(p.farCall).toBeUndefined();
        expect(Household.coming(player, key)).toHaveLength(0);
    });

    it('an old save\'s servant with no record on the roll keeps working, the wage into the town\'s purse', () => {
        const { world, player, tile, key } = householdSetup();
        const home = Household.home(player, key);
        home.servants.push({ id: 's1', role: 'maid', name: 'Joan Wood', gender: 'female', folkId: null, skill: 3, wage: 2, mood: 70, hired: 0, lowDays: 0, unpaid: 0, praised: -999, purse: 0, warned: false });
        home.larder = { bread: 10 };
        const town0 = tile.settlement.economy.gold;
        const gold0 = player.gold;
        Household.processDay(player, world);
        expect(home.servants).toHaveLength(1);
        expect(r2(gold0 - player.gold)).toBeGreaterThanOrEqual(2);
        expect(tile.settlement.economy.gold).toBeGreaterThanOrEqual(r2(town0 + 2) - 0.01);
    });
});

describe('a port\'s hands', () => {
    it('are finite: hiring takes them, the next port with more is named, they come back slowly, and paid-off hands return', () => {
        const { world, player, tile, ship } = portSetup();
        const pool = Ships.sailorsAt(world, tile.q, tile.r);
        expect(pool.n).toBe(pool.cap);
        expect(pool.cap).toBeGreaterThan(0);
        // a ship wanting more than the port has gets what there is
        ship.crew = Math.max(0, Ships.getShipEffectiveStats(ship).crewRequired - pool.n - 5);
        tile.settlement.sailorPool = { n: 3, day: world.day };
        const res = Ships.hireCrew(player, world, ship.id);
        expect(res.success).toBe(true);
        expect(res.hired).toBe(3);
        expect(res.short).toBe(true);
        expect(Ships.sailorsAt(world, tile.q, tile.r).n).toBe(0);
        const none = Ships.hireCrew(player, world, ship.id);
        expect(none.success).toBe(false);
        expect(none.noHands).toBe(true);
        const other = Ships.portWithHands(world, tile.q, tile.r, 5);
        expect(other).toBeTruthy();
        expect(none.message).toContain(other.town);
        // the days bring more in, up to the whole
        world.day += 10;
        const later = Ships.sailorsAt(world, tile.q, tile.r);
        expect(later.n).toBeGreaterThan(0);
        expect(later.n).toBeLessThanOrEqual(later.cap);
        world.day += 1000;
        expect(Ships.sailorsAt(world, tile.q, tile.r).n).toBe(later.cap);
        // paid off, they go back ashore into it
        tile.settlement.sailorPool = { n: 0, day: world.day };
        const crew = ship.crew;
        expect(Ships.dismissCrew(player, ship.id, 2, world).success).toBe(true);
        expect(ship.crew).toBe(crew - 2);
        expect(Ships.sailorsAt(world, tile.q, tile.r).n).toBe(2);
    });
});

describe('officers and pilots are the port\'s own people', () => {
    it('an old hand signs on as an officer: fee to their purse, left at home, gone to sea, home again when let go', () => {
        const { world, player, tile, ship } = portSetup();
        ship.crew = 10;
        const post = ShipOfficers.postsFor(ship)[0];
        const cands = ShipOfficers.portCandidates(world, ship, post);
        expect(cands.length).toBeGreaterThan(0);
        const c = cands[0];
        const folk = tile.settlement.folk;
        const p = Townsfolk.get(folk, c.pid);
        expect(Townsfolk.name(p)).toBe(c.name);
        expect(Townsfolk.isHere(p)).toBe(true);
        // every coin stays counted: the player's, the town's and its people's
        const count = () => r2(player.gold + tile.settlement.economy.gold + folk.people.reduce((a, x) => a + (x && !x.away && typeof x.purse === 'number' ? x.purse : 0), 0));
        Townsfolk.purse(folk, p, world);
        const total0 = count();
        const crew0 = ship.crew;
        const res = ShipOfficers.hire(player, world, ship, post, c.pid);
        expect(res.success).toBe(true);
        expect(count()).toBeCloseTo(total0, 1);
        expect(ShipOfficers.of(ship, post).folk).toEqual({ q: tile.q, r: tile.r, pid: c.pid, town: tile.settlement.name });
        expect(p.away && p.away.far).toBe('sea');
        expect(ship.crew).toBe(crew0 + 1);
        // (no longer one to be offered)
        expect(ShipOfficers.portCandidates(world, ship, post).some(x => x.pid === c.pid)).toBe(false);
        expect(ShipOfficers.dismiss(player, world, ship, post).success).toBe(true);
        expect(Townsfolk.isHere(p)).toBe(true);
        expect(ship.crew).toBe(crew0);
    });

    it('the pilot is the port\'s best-seasoned old hand, paid into their purse; out with one ship, another is offered', () => {
        const { world, player, tile, ship } = portSetup();
        ship.crew = Ships.getShipEffectiveStats(ship).crewRequired;
        const offer = SeaPassage.pilotOffer(world, tile.q, tile.r);
        expect(offer).toBeTruthy();
        expect(offer.pid).not.toBe(null);
        const p = Townsfolk.get(tile.settlement.folk, offer.pid);
        expect(Townsfolk.name(p)).toBe(offer.name);
        Townsfolk.purse(tile.settlement.folk, p, world);
        const purse0 = p.purse;
        const res = SeaPassage.hirePilot(Ships, player, world, ship.id);
        expect(res.success).toBe(true);
        expect(p.purse).toBeCloseTo(purse0 + offer.fee, 2);
        expect(ship.pilot.pid).toBe(offer.pid);
        const next = SeaPassage.pilotOffer(world, tile.q, tile.r);
        if (next) expect(next.pid).not.toBe(offer.pid);
        // put ashore, they are free again
        SeaPassage.dismissPilot(ship, world);
        expect(p.piloting).toBeUndefined();
        expect(SeaPassage.pilotOffer(world, tile.q, tile.r).pid).toBe(offer.pid);
    });
});
