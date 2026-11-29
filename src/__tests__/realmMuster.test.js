// Realm armies are their towns' people: recruits come out of the head count,
// demobilised men go back, host victuals come out of the granaries
// (world/realmMuster.js and its callers).
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { RealmMuster } from '../world/realmMuster.js';
import { Kingdom } from '../world/kingdom.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { Petitions } from '../systems/petitions.js';
import { Throne } from '../systems/throne.js';
import { Sieges } from '../systems/sieges.js';
import { PeasantRevolts } from '../systems/peasantRevolts.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

/** A bare world of live towns (the views are the towns themselves). */
function mockWorld(towns) {
    return {
        day: 50, width: 40, height: 30, activeEvents: [], events: [], units: [],
        getSettlementViews: () => towns,
        getAllSettlements: () => towns.map(t => ({ ...t })),
        getTile: (q, r) => { const s = towns.find(t => t.q === q && t.r === r); return s ? { q, r, settlement: s, kingdom: s.kingdom } : null; },
        getKingdom: (id) => null,
    };
}
const heads = (towns) => towns.reduce((n, t) => n + t.population, 0);

describe('RealmMuster', () => {
    it('draws by what each town can spare, never below its floor, and sends men home by size', () => {
        const towns = [
            { q: 0, r: 0, kingdom: 'a', population: 1000 },
            { q: 3, r: 0, kingdom: 'a', population: 200 },
            { q: 6, r: 0, kingdom: 'a', population: 40 },
        ];
        const drawn = RealmMuster.drawFrom(towns, 300);
        expect(drawn.men).toBe(300);
        expect(heads(towns)).toBe(940);
        // (the hamlet keeps its floor; the big town gave the most)
        expect(towns[2].population).toBeGreaterThanOrEqual(30);
        expect(drawn.towns.find(t => t.settlement === towns[0]).men).toBeGreaterThan(drawn.towns.find(t => t.settlement === towns[1]).men);
        // No more than they can spare: half of each, above the floor
        const more = RealmMuster.drawFrom(towns, 10000);
        expect(towns[0].population).toBeGreaterThanOrEqual(30);
        expect(more.men).toBeLessThan(10000);
        expect(RealmMuster.returnTo(towns, more.men + 300)).toBe(more.men + 300);
        expect(heads(towns)).toBe(1240);
    });

    it('takes labourers first from a town with a labour record', () => {
        const t = { q: 0, r: 0, kingdom: 'a', population: 1000, labour: { sh: { peasants: 0.7, artisans: 0.15, merchants: 0.05, clergy: 0.05, nobles: 0.05 } } };
        RealmMuster.takeHeads(t, 100);
        expect(t.population).toBe(900);
        expect(Math.round(900 * t.labour.sh.peasants)).toBe(600);
        expect(Math.round(900 * t.labour.sh.nobles)).toBe(50);
    });

    it('Kingdom.recruitTroops with a world draws the men out of the realm\'s towns; a realm with no towns raises none', () => {
        const towns = [{ q: 0, r: 0, kingdom: 'a', population: 2000 }];
        const world = mockWorld(towns);
        const k = { id: 'a', military: 10, militaryCap: 500 };
        expect(Kingdom.recruitTroops(k, 100, world)).toBe(100);
        expect(k.military).toBe(110);
        expect(towns[0].population).toBe(1900);
        const empty = { id: 'b', military: 0, militaryCap: 500 };
        expect(Kingdom.recruitTroops(empty, 100, world)).toBe(0);
        expect(empty.military).toBe(0);
        // Demobilised men go home
        expect(Kingdom.demobilise(k, world, 60)).toBe(60);
        expect(k.military).toBe(50);
        expect(towns[0].population).toBe(1960);
    });

    it('the daily refill and demobilisation keep army + people constant', () => {
        Utils.setSeed(5);
        const towns = [
            { q: 0, r: 0, kingdom: 'x', population: 30000 },
            { q: 4, r: 2, kingdom: 'x', population: 12000 },
        ];
        const world = mockWorld(towns);
        world.getTile = () => null; // (no resources around: the survey reads tiles)
        const k = { id: 'x', traits: [], population: 42000, _militaryInit: true, military: 0, territory: [] };
        const total = () => heads(towns) + k.military;
        const t0 = total();
        for (let d = 0; d < 30; d++) KingdomAI.updateMilitary(k, world);
        expect(k.military).toBeGreaterThan(0);
        expect(total()).toBe(t0);
        // The realm's land shrinks: the excess goes home
        k.population = 4000;
        const m = k.military;
        for (let d = 0; d < 30; d++) KingdomAI.updateMilitary(k, world);
        expect(k.military).toBeLessThan(m);
        expect(total()).toBe(t0);
    });

    it('victuals a host out of the granaries, each keeping half, and restocks them', () => {
        const towns = [
            { q: 0, r: 0, kingdom: 'a', population: 1000, economy: { food: 400, gold: 0 } },
            { q: 2, r: 0, kingdom: 'a', population: 500, economy: { food: 100, gold: 0 } },
        ];
        expect(RealmMuster.victualFrom(towns, 100)).toBe(100);
        expect(towns[0].economy.food + towns[1].economy.food).toBe(400);
        expect(RealmMuster.victualFrom(towns, 1000)).toBeLessThan(1000);
        expect(towns[0].economy.food).toBeGreaterThanOrEqual(100);
        const left = towns[0].economy.food + towns[1].economy.food;
        RealmMuster.restock(towns, 50);
        expect(towns[0].economy.food + towns[1].economy.food).toBe(left + 50);
    });
});

describe('callers: no men or people out of nowhere', () => {
    it('a petition\'s population effect moves people between towns', () => {
        const towns = [
            { q: 0, r: 0, kingdom: 'a', population: 500 },
            { q: 2, r: 0, kingdom: 'a', population: 800 },
            { q: 9, r: 0, kingdom: 'b', population: 800 },
        ];
        const world = mockWorld(towns);
        const c = { world, settlement: towns[0], kingdom: null };
        const t0 = heads(towns);
        Petitions.EFFECTS.population.apply(c, 60);
        expect(towns[0].population).toBe(560);
        expect(heads(towns)).toBe(t0);
        // (from its own realm's town first)
        expect(towns[1].population).toBe(740);
        Petitions.EFFECTS.population.apply(c, -20);
        expect(towns[0].population).toBe(540);
        expect(heads(towns)).toBe(t0);
        // The crown's army effect: raised from the towns, sent home to them
        const k = { id: 'a', military: 100 };
        const ck = { world, kingdom: k };
        Petitions.EFFECTS.military.apply(ck, 50);
        expect(k.military).toBe(150);
        expect(heads(towns)).toBe(t0 - 50);
        Petitions.EFFECTS.military.apply(ck, -50);
        expect(k.military).toBe(100);
        expect(heads(towns)).toBe(t0);
    });

    it('a relief host disbanding: kept, home and dead add up to its men; its victuals go back', () => {
        const towns = [{ q: 0, r: 0, kingdom: 'a', population: 1000, economy: { food: 0, gold: 0 } }];
        const world = mockWorld(towns);
        const k = { id: 'a', military: 0, isAlive: true };
        world.getKingdom = (id) => (id === 'a' ? k : null);
        const unit = { inventory: { food: 80 } };
        const r = Sieges._reliefDisband(world, { kingdomId: 'a', strength: 200, q: 0, r: 0 }, unit, 0.1);
        expect(r.kept + r.home + r.dead).toBe(200);
        expect(r.dead).toBe(20);
        expect(k.military).toBe(r.kept);
        expect(towns[0].population).toBe(1000 + r.home);
        expect(towns[0].economy.food).toBe(80);
        // (marching home unfought, none die)
        const r2 = Sieges._reliefDisband(world, { kingdomId: 'a', strength: 100, q: 0, r: 0 }, null, 0);
        expect(r2.dead).toBe(0);
        expect(r2.kept + r2.home).toBe(100);
    });

    it('the throne passes to real people: a grown royal child, else a great officer', () => {
        const child = { id: 'c1', age: 20, isAlive: true };
        const baby = { id: 'c2', age: 3, isAlive: true };
        const marshal = { id: 'a1', age: 50, isAlive: true };
        const k = { id: 'a', name: 'Avalon', characterData: { ruler: { id: 'r0', age: 60 }, children: [baby, child], advisors: { marshal }, dynasty: { name: 'X', members: [], bloodline: [] } } };
        expect(Throne._realClaimant(k)).toBe(child);
        k.characterData.children = [baby];
        expect(Throne._realClaimant(k)).toBe(marshal);
        // (crowned, the officer leaves the council)
        Throne._installRuler({}, k, marshal);
        expect(k.characterData.ruler).toBe(marshal);
        expect(k.characterData.advisors.marshal).toBeUndefined();
        expect(Throne._realClaimant(k)).toBe(null);
    });

    it('a levy\'s bounty goes into the purses of the towns that gave the men (crises fund, call to arms)', () => {
        const towns = [{ q: 0, r: 0, kingdom: 'a', population: 1000, economy: { food: 0, gold: 10 } }];
        const drawn = RealmMuster.draw({ id: 'a' }, mockWorld(towns), 25);
        expect(drawn.men).toBe(25);
        expect(RealmMuster.payTowns(drawn, 100)).toBe(100);
        expect(towns[0].economy.gold).toBe(110);
    });

    it('rebels are their towns\' people under arms: drift home, fall, and go home when it ends', () => {
        const towns = [{ q: 0, r: 0, kingdom: 'a', population: 1000 }, { q: 2, r: 0, kingdom: 'a', population: 600 }];
        const world = mockWorld(towns);
        const rv = { towns: ['0,0', '2,0'], under: {}, strength: 0 };
        rv.strength += PeasantRevolts._enlist(world, rv, 200);
        expect(rv.strength).toBe(200);
        expect(heads(towns)).toBe(1400);
        // 20 drift home, 30 are cut down
        expect(PeasantRevolts._discharge(world, rv, 20)).toBe(20);
        rv.strength -= 20;
        PeasantRevolts._fell(rv, 30);
        rv.strength -= 30;
        expect(heads(towns)).toBe(1420);
        // the rest go home: the dead do not
        PeasantRevolts._discharge(world, rv, rv.strength);
        expect(heads(towns)).toBe(1570);
    });
});
