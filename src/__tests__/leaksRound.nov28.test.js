// Leaks closed 2026-11-28: nothing comes from nowhere, nothing vanishes.
//   • a realm's opening army comes out of its towns' people (Kingdom.initializeKingdomStats,
//     KingdomAI's first muster), its royal family and court out of its capital's;
//   • an AI pioneer party that founds nothing frees its place, walks home, and gives the
//     crown its outfit back;
//   • CoinCensus.each walks the purses count() counts (never an away one's);
//   • a commission paid in a town with no purse record pays the nearest purse;
//   • men of no known home are the nearest town's people — and, where it keeps a roster,
//     named on it (Townsfolk.welcome; unit crews by folk.walkIns);
//   • the living-only marks of this round are compacted off the long dead.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Kingdom } from '../world/kingdom.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { Characters } from '../world/characters.js';
import { Colonization } from '../world/colonization.js';
import { UnitCrews } from '../world/unitCrews.js';
import { WorldUnit } from '../world/units.js';
import { CoinCensus } from '../systems/coinCensus.js';
import { Commissions } from '../systems/commissions.js';
import { Manpower } from '../systems/manpower.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { RoverBands } from '../systems/roverBands.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(11));

const PLAINS = { id: 'plains', passable: true };

function makeWorld(towns, kingdoms = []) {
    const W = 30, H = 20;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        tiles.push([]);
        for (let q = 0; q < W; q++) tiles[r].push({ q, r, terrain: PLAINS, regionId: 1 });
    }
    const byName = {};
    for (const t of towns) {
        const s = { type: 'town', kingdom: null, ...t };
        tiles[s.r][s.q].settlement = s;
        if (s.kingdom != null) tiles[s.r][s.q].kingdom = s.kingdom;
        byName[s.name] = s;
    }
    const world = {
        width: W, height: H, day: 10, tiles, units: [], events: [], kingdoms,
        generationParams: { seed: 5 },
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

const heads = (world) => world.getSettlementViews().reduce((a, s) => a + s.population, 0);

describe('a realm\'s opening army and court are its own people', () => {
    it('the army raised at its founding comes out of its towns, men already under arms kept', () => {
        const k = { id: 'k1', name: 'Ardent', military: 0, territory: [] };
        const { world } = makeWorld([
            { name: 'Crown', q: 4, r: 4, population: 3000, kingdom: 'k1' },
            { name: 'Ford', q: 9, r: 4, population: 1200, kingdom: 'k1' },
            { name: 'Elsewhere', q: 20, r: 10, population: 900, kingdom: 'k2' },
        ], [k]);
        const before = heads(world);
        Kingdom.initializeKingdomStats(k, world.tiles, world.width, world.height);
        expect(k.military).toBeGreaterThan(0);
        // every soldier is a man less in a town of the realm; the other realm's town untouched
        expect(heads(world) + k.military).toBe(before);
        expect(world.getTile(20, 10).settlement.population).toBe(900);
        expect(k.population).toBe(4200 - k.military);
        // (a host's guard already under arms is kept, and only the rest drawn)
        const k2 = { id: 'k2', name: 'Bray', military: 40, territory: [] };
        const pop2 = world.getTile(20, 10).settlement.population;
        Kingdom.initializeKingdomStats(k2, world.tiles, world.width, world.height);
        expect(k2.military - 40).toBe(pop2 - world.getTile(20, 10).settlement.population);
    });

    it('a realm\'s first muster brings its army to the cap out of its towns, or sends the excess home', () => {
        const k = { id: 'k1', name: 'Ardent', isAlive: true, military: 10, territory: [{ q: 4, r: 4 }], capital: { q: 4, r: 4 }, population: 3000, treasury: 1000 };
        const { world } = makeWorld([{ name: 'Crown', q: 4, r: 4, population: 3000, kingdom: 'k1' }], [k]);
        const before = heads(world) + k.military;
        KingdomAI.updateMilitary(k, world);
        expect(k._militaryInit).toBe(true);
        expect(k.military).toBeGreaterThan(10);
        expect(heads(world) + k.military).toBe(before);
        // (an army over what the realm supports at its first muster: the excess goes home)
        const k2 = { id: 'k2', name: 'Bray', isAlive: true, military: 2000, territory: [{ q: 20, r: 10 }], capital: { q: 20, r: 10 }, population: 1000, treasury: 1000 };
        const w2 = makeWorld([{ name: 'Seat', q: 20, r: 10, population: 1000, kingdom: 'k2' }], [k2]).world;
        const before2 = heads(w2) + k2.military;
        KingdomAI.updateMilitary(k2, w2);
        expect(k2.military).toBeLessThan(2000);
        expect(heads(w2) + k2.military).toBe(before2);
    });

    it('the royal family and the court are counted out of the capital\'s head count', () => {
        const k = { id: 'k1', name: 'Ardent', culture: 'Imperial', military: 0, territory: [], capital: { q: 4, r: 4 }, population: 3000 };
        const { world, towns } = makeWorld([{ name: 'Crown', q: 4, r: 4, population: 3000, kingdom: 'k1' }], [k]);
        const fam = Characters.generateRoyalFamily(k, world);
        const court = 1 + (fam.spouse ? 1 : 0) + fam.children.length + Object.values(fam.advisors).filter(Boolean).length;
        expect(court).toBeGreaterThan(1);
        expect(towns.Crown.population).toBe(3000 - court);
        expect(k.population).toBe(3000 - court);
        // (no capital on the map: no one is taken)
        const lone = { id: 'k9', name: 'Nowhere', culture: 'Imperial', territory: [], capital: null };
        expect(() => Characters.generateRoyalFamily(lone, world)).not.toThrow();
        expect(Characters.seatAtCapital(lone, world, 5)).toBe(0);
    });
});

describe('a pioneer party that founds nothing', () => {
    it('frees its place among the parties out, walks home, and the outfit goes back to the crown', () => {
        const k = { id: 'k1', name: 'Ardent', isAlive: true, treasury: 1000, military: 500, territory: [], capital: { q: 4, r: 4 },
            colonization: { policy: 'coexistence', colonies: [], pioneersActive: 1 } };
        const { world, towns } = makeWorld([
            { name: 'Crown', q: 4, r: 4, population: 900, kingdom: 'k1' },
            { name: 'Blocked', q: 14, r: 4, population: 300, kingdom: null },
        ], [k]);
        const settler = new WorldUnit('settler', 4, 4, 14, 4);
        settler.isPioneer = true;
        settler.kingdomId = 'k1';
        settler.population = 40;
        expect(UnitCrews.draw(world, settler, towns.Crown, { goods: false })).toBe(40);
        settler.inventory.gold = 200;
        k.treasury -= 200;
        world.units.push(settler);
        // (it reaches a hex someone has settled since)
        settler.q = 14; settler.r = 4;
        Colonization.onKingdomPioneerArrival(settler, world);
        settler.destroyed = true;
        expect(k.colonization.pioneersActive).toBe(0);
        expect(k.treasury).toBe(1000);
        expect(settler.inventory.gold).toBe(0);
        const res = UnitCrews.settle(world, settler);
        expect(res.to).toBe(towns.Crown);
        expect(towns.Crown.population).toBe(900);
        expect(towns.Blocked.population).toBe(300);
    });

    it('a party lost on the road never holds its place for good: the parties out are counted off the map', () => {
        const k = { id: 'k1', isAlive: true, colonization: { pioneersActive: 2 } };
        const { world } = makeWorld([], [k]);
        expect(Colonization.pioneersOut(k, world)).toBe(0);
        world.units.push(Object.assign(new WorldUnit('settler', 1, 1), { isPioneer: true, kingdomId: 'k1' }));
        world.units.push(Object.assign(new WorldUnit('settler', 1, 1), { isPioneer: true, kingdomId: 'k1', destroyed: true }));
        expect(Colonization.pioneersOut(k, world)).toBe(1);
    });
});

describe('the coin census walks the purses it counts', () => {
    it('an away person\'s roster purse is neither counted nor walked (their coin went with them)', () => {
        const k = { id: 'k1', isAlive: true };
        const { world, towns } = makeWorld([{ name: 'Crown', q: 4, r: 4, population: 900, kingdom: 'k1', economy: { gold: 100 } }], [k]);
        towns.Crown.folk = { q: 4, r: 4, people: [
            { id: 0, purse: 10, away: null, died: null },
            { id: 1, purse: 25, away: { d: 3, to: 'the court', withPlayer: 'court' }, died: null },
        ] };
        const counted = CoinCensus.count(world, null).get('k1');
        let walked = 0;
        CoinCensus.each(world, null, (h, key, kind) => { if (kind === 'folk') walked += h[key]; }, { once: true });
        expect(counted.folk).toBe(10);
        expect(walked).toBe(10);
        // (and the cents tidy leaves an away purse alone)
        towns.Crown.folk.people[1].purse = 25.005;
        CoinCensus.tidyCents(world, null);
        expect(towns.Crown.folk.people[1].purse).toBe(25.005);
    });

    it("one living away still on their town's roll (a wild temple's keeper, one sent for afar) keeps a counted purse", () => {
        const k = { id: 'k1', isAlive: true };
        const { world, towns } = makeWorld([{ name: 'Crown', q: 4, r: 4, population: 900, kingdom: 'k1', economy: { gold: 100 } }], [k]);
        towns.Crown.folk = { q: 4, r: 4, people: [
            { id: 0, purse: 10, away: { d: 3, to: 'a shrine', temple: 1 }, died: null },
            { id: 1, purse: 7, away: { d: 3, to: 'afar', far: 'school' }, died: null },
        ] };
        expect(CoinCensus.count(world, null).get('k1').folk).toBe(17);
        expect(CoinCensus.total(world, null).byKind.folk).toBe(17);
    });
});

describe('coin that went away with people comes home with them (2026-11-28)', () => {
    it('a lair too few would join leaves its men at home with their savings in their own purses', () => {
        const { world, towns } = makeWorld([{ name: 'Ford', q: 4, r: 4, population: 60, economy: { gold: 50 } }]);
        const people = [];
        for (let i = 0; i < 12; i++) people.push({ id: i, gender: 'male', born: -25 * 120, died: null, role: 'villager', parents: [], kids: [], spouse: null, away: null, log: [], purse: 5 });
        towns.Ford.folk = { q: 4, r: 4, n: 12, people };
        const part = Manpower.draw(world, 4, 4, 30, { radius: 2, share: 0.5, minPop: 10, mode: 'away', tag: 'lairX', day: 10 });
        expect(part.n).toBeGreaterThan(0);
        expect(part.carried).toBeGreaterThan(0);
        const sum = () => people.reduce((a, p) => a + (p.away ? 0 : p.purse), 0);
        Manpower.unDraw(world, part, { near: { q: 4, r: 4 } });
        expect(towns.Ford.population).toBe(60);
        expect(sum()).toBe(60);
        expect(people.every(p => !p.away)).toBe(true);
    });

    it("a pirate captain's takings move with the band: to the haven when they are gone, to the next captain from it", () => {
        const st = { havens: [{ id: 'h1', q: 0, r: 0 }], captains: [] };
        const cap = { id: 'c1', havenId: 'h1', crew: 4, ships: 1, hold: {}, loot: 120 };
        RoverBands.remnant(st, cap);
        expect(cap.loot).toBe(0);
        expect(st.havens[0].band.loot).toBe(120);
        const next = { id: 'c2', havenId: 'h1', crew: 0, ships: 0, hold: {}, loot: 0 };
        RoverBands.inherit(st, next);
        expect(next.loot).toBe(120);
        expect(st.havens[0].band).toBe(null);
    });
});

describe('coin paid in a town that keeps no purse', () => {
    it('goes to the nearest purse; with none on the map the town is given an empty record and takes it', () => {
        const { world, towns } = makeWorld([
            { name: 'Bare', q: 4, r: 4, population: 300 },
            { name: 'Market', q: 7, r: 4, population: 800, economy: { gold: 50 } },
        ]);
        expect(Commissions._payTown(world, towns.Bare, 12)).toBe(towns.Market);
        expect(towns.Market.economy.gold).toBe(62);
        expect(towns.Bare.economy).toBeUndefined();
        const lone = makeWorld([{ name: 'Alone', q: 4, r: 4, population: 300 }]);
        expect(Commissions._payTown(lone.world, lone.towns.Alone, 7)).toBe(lone.towns.Alone);
        expect(lone.towns.Alone.economy.gold).toBe(7);
    });
});

describe('men of no known home', () => {
    it('are the nearest town\'s people, and named on its roster in its share', () => {
        const { world, towns } = makeWorld([{ name: 'Crown', q: 4, r: 4, population: 200 }]);
        const folk = Townsfolk.seed(towns.Crown, world, { q: 4, r: 4 });
        expect(folk && folk.people.length).toBeGreaterThan(0);
        const roster = folk.people.length;
        const sent = Manpower.home(world, Manpower.unknown(60), { near: { q: 5, r: 4 }, from: 'a broken company' });
        expect(sent).toBe(60);
        expect(towns.Crown.population).toBe(260);
        const named = folk.people.length - roster;
        expect(named).toBeGreaterThan(0);
        expect(named).toBeLessThanOrEqual(60);
        const newcomer = folk.people[folk.people.length - 1];
        expect(newcomer.gender).toBe('male');
        expect(newcomer.log[0].k).toBe('arrived');
    });

    it('a crew whose home is gone settles in the nearest town and is named there when it is next walked', () => {
        const { world, towns } = makeWorld([{ name: 'Crown', q: 4, r: 4, population: 200 }]);
        Townsfolk.seed(towns.Crown, world, { q: 4, r: 4 });
        const u = new WorldUnit('caravan', 8, 4);
        u.population = 30; u.crew = 30; u.crewFrom = { q: 25, r: 15 };
        const res = UnitCrews.settle(world, u);
        expect(res.to).toBe(towns.Crown);
        expect(towns.Crown.population).toBe(230);
        expect(towns.Crown.folk.walkIns).toBe(30);
        const roster = towns.Crown.folk.people.length;
        Townsfolk.attach(towns.Crown, world, [], { q: 4, r: 4 });
        expect(towns.Crown.folk.walkIns).toBe(0);
        expect(towns.Crown.folk.people.length).toBeGreaterThan(roster);
        // (they were counted into the head count when they came: not twice)
        expect(towns.Crown.population).toBe(230);
    });
});

describe('the long dead are compacted of this round\'s living marks', () => {
    it('putOut, tenancy, lotHome, farCall and the like are dropped', () => {
        const drop = Townsfolk.config().compact.drop;
        for (const k of ['putOut', 'tenancy', 'lotHome', 'farCall', 'templeCall', 'informant', 'band']) expect(drop).toContain(k);
        const folk = { q: 1, r: 1, people: [{ id: 0, died: 1, putOut: 1, tenancy: { ref: 'x' }, lotHome: 'x', log: [] }] };
        Townsfolk._compact(folk, 10000);
        const p = folk.people[0];
        expect(p.putOut).toBeUndefined();
        expect(p.tenancy).toBeUndefined();
        expect(p.lotHome).toBeUndefined();
        expect(p.cmp).toBe(1);
    });
});
