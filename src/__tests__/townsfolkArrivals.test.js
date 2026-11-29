/**
 * Newcomers to a town short of people are real households of another town's
 * roster (systems/townsfolk.js answerCalls): nearer, poorer, more crowded
 * towns send them; with no other roster, the nearest town has its people
 * reckoned and sends one of theirs; with no town able to send anyone, a
 * household of the town's own people not yet on its roster — nobody comes
 * from nowhere. Same seed, same story; the shared RNG is never drawn.
 */
import { describe, it, expect } from 'vitest';
import { Townsfolk } from '../systems/townsfolk.js';
import { Utils } from '../core/utils.js';

const Y = 120;

function makeWorld(seed = 4242, extra = []) {
    const towns = [
        { name: 'Ashford', type: 'town', q: 5, r: 7, population: 400 },
        { name: 'Highmere', type: 'city', q: 9, r: 7, population: 2000 },
        ...extra,
    ];
    return {
        day: 1, baseYear: 853, width: 200, generationParams: { seed }, activeEvents: [], towns,
        getSettlementViews: () => towns, getKingdom: () => null,
        getTile: (q, r) => { const s = towns.find(t => t.q === q && t.r === r); return s ? { q, r, settlement: s } : null; },
    };
}

function seeded(seed, extra) {
    const world = makeWorld(seed, extra);
    for (const t of world.towns) Townsfolk.seed(t, world, { q: t.q, r: t.r });
    return world;
}

function liveUntil(world, to) {
    while (world.day < to) { world.day++; Townsfolk.processDay(world, null); }
}

/** Half the town's grown people gone for good: it is short of people. */
function thin(world, s) {
    const res = Townsfolk.residents(s.folk);
    for (let i = 0; i < res.length; i += 2) { res[i].died = world.day; res[i].cause = 'test'; }
    delete s.folk._index;
}

describe('Townsfolk — arrivals from other towns', () => {
    it('a call is answered by a real household of another town, moved off its roster', () => {
        const world = seeded(11);
        const [a, b] = world.towns;
        thin(world, a);
        const before = Townsfolk.residents(b.folk).length;
        const n0 = a.folk.people.length;
        Townsfolk._callFor(a.folk, world.day);
        const came = Townsfolk.answerCalls(world, null);
        expect(came).toBeGreaterThan(0);
        expect(a.folk.calls).toBeUndefined();
        const arrived = a.folk.people.slice(n0);
        expect(arrived.length).toBe(came);
        for (const p of arrived) {
            expect(p.from.town).toBe('Highmere');
            const old = Townsfolk.get(b.folk, p.from.id);
            expect(old.away && old.away.mig).toBeTruthy();
            expect(old.away.nid).toBe(p.id);
            expect(old.first).toBe(p.first);
        }
        expect(Townsfolk.residents(b.folk).length).toBe(before - came);
    });

    it('a tradesman sent for is one who keeps that trade, and takes it up here', () => {
        const world = seeded(12);
        const [a, b] = world.towns;
        const smith = Townsfolk.residents(b.folk).find(p => Townsfolk.age(p, world.day) >= 20 && !p.spouse && !p.kids.length) || Townsfolk.residents(b.folk)[0];
        smith.job = { id: 'testsmith', rank: 'master', since: 1 };
        a.folk.vacant = { testsmith: 1 };
        Townsfolk._callFor(a.folk, world.day, { job: 'testsmith', role: 'villager' });
        Townsfolk.answerCalls(world, null);
        const here = Townsfolk.residents(a.folk).find(p => p.job && p.job.id === 'testsmith');
        expect(here).toBeTruthy();
        expect(here.from.town).toBe('Highmere');
        expect(here.from.id).toBe(smith.id);
        expect(a.folk.vacant.testsmith).toBeUndefined();
    });

    it('a shrinking town fills with real households over the years', () => {
        const world = seeded(21);
        const [a] = world.towns;
        thin(world, a);
        liveUntil(world, 1 + 6 * Y);
        const real = a.folk.people.filter(p => p.from && p.from.town === 'Highmere' && p.mig);
        expect(real.length).toBeGreaterThan(0);
        // (wanderers only once the other town has no one more to spare: the exception)
        const invented = a.folk.annals.filter(e => e.k === 'arrived' && e.x === 'the countryside');
        const households = new Set(real.map(p => p.mig.d)).size;
        expect(households).toBeGreaterThan(invented.length * 2);
    });

    it('the nearer of two towns sends the more', () => {
        const far = { name: 'Farholt', type: 'city', q: 90, r: 40, population: 2000 };
        let near = 0, away = 0;
        for (let i = 0; i < 40; i++) {
            const world = seeded(100 + i, [far]);
            world.day = 5 + i;
            thin(world, world.towns[0]);
            Townsfolk._callFor(world.towns[0].folk, world.day);
            const n0 = world.towns[0].folk.people.length;
            Townsfolk.answerCalls(world, null);
            const p = world.towns[0].folk.people[n0];
            if (p && p.from && p.from.town === 'Highmere') near++;
            else if (p && p.from && p.from.town === 'Farholt') away++;
        }
        expect(near).toBeGreaterThan(away);
    });

    it('no other town keeps a roster: the nearest has its people reckoned and sends real ones', () => {
        const world = makeWorld(31);
        Townsfolk.seed(world.towns[0], world, { q: 5, r: 7 });
        const [a, b] = world.towns;
        thin(world, a);
        liveUntil(world, 1 + 6 * Y);
        expect(b.folk && Array.isArray(b.folk.people)).toBe(true);
        const came = a.folk.people.filter(p => p.mig && p.from && p.from.town === 'Highmere');
        expect(came.length).toBeGreaterThan(0);
        for (const p of came) expect(Townsfolk.get(b.folk, p.from.id).away.nid).toBe(p.id);
        expect(a.folk.annals.some(e => e.k === 'arrived' && e.x === 'the countryside')).toBe(false);
        expect(a.folk.calls).toBeUndefined();
    });

    it('nobody free to go anywhere: a household of its own people not yet named — no newcomers', () => {
        const world = seeded(41);
        const [a, b] = world.towns;
        thin(world, a);
        for (const p of b.folk.people) p.court = true;
        const n0 = a.folk.people.length;
        Townsfolk._callFor(a.folk, world.day);
        Townsfolk.answerCalls(world, null);
        const came = a.folk.people.slice(n0);
        expect(came.length).toBeGreaterThan(0);
        for (const p of came) {
            expect(p.local).toBe(world.day);
            expect(p.log.some(e => e.k === 'arrived')).toBe(false);
        }
        expect(Townsfolk.residents(a.folk).length).toBeLessThanOrEqual(a.folk.target + 6);
    });

    it('a roster already naming its share of the town names no more of them', () => {
        const world = seeded(42);
        const [a, b] = world.towns;
        for (const p of b.folk.people) p.court = true;
        const n0 = a.folk.people.length;
        a.folk.target = Townsfolk.residents(a.folk).length;
        Townsfolk._callFor(a.folk, world.day);
        Townsfolk.answerCalls(world, null);
        expect(a.folk.people.length).toBe(n0);
    });

    it('same seed, same arrivals; the shared RNG is never drawn', () => {
        Utils.setSeed(77);
        const expected = Utils.random();
        Utils.setSeed(77);
        const w1 = seeded(51);
        thin(w1, w1.towns[0]);
        liveUntil(w1, 1 + 4 * Y);
        expect(Utils.random()).toBe(expected);
        const w2 = seeded(51);
        thin(w2, w2.towns[0]);
        liveUntil(w2, 1 + 4 * Y);
        expect(JSON.stringify(w2.towns[0].folk.people)).toBe(JSON.stringify(w1.towns[0].folk.people));
        expect(JSON.stringify(w2.towns[1].folk.people)).toBe(JSON.stringify(w1.towns[1].folk.people));
    });

    it('a call left while no one walked the town is answered on entry', () => {
        const world = seeded(61);
        const [a] = world.towns;
        thin(world, a);
        Townsfolk._callFor(a.folk, world.day);
        const n0 = a.folk.people.length;
        Townsfolk.attach(a, world, [], { q: a.q, r: a.r, target: a.folk.target });
        expect(a.folk.calls).toBeUndefined();
        expect(a.folk.people.length).toBeGreaterThan(n0);
    });
});
