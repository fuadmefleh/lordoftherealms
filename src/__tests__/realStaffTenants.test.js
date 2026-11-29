/**
 * The people behind the player's hired help and tenants are real townsfolk:
 * an inn's staff (systems/hospitality.js), a build's crews (systems/construction.js)
 * and the tenants and lodgers of the player's houses (systems/lots.js).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';

let Hospitality, Construction, Lots, LotBook, Townsfolk;

beforeAll(async () => {
    const { loadData } = await import('./playtest/harness.js');
    await loadData();
    ({ Hospitality } = await import('../systems/hospitality.js'));
    ({ Construction } = await import('../systems/construction.js'));
    ({ Lots } = await import('../systems/lots.js'));
    ({ LotBook } = await import('../world/lotBook.js'));
    ({ Townsfolk } = await import('../systems/townsfolk.js'));
}, 120000);

const Y = () => Townsfolk.config().daysPerYear;

/** A townsperson of `age` with a job. */
function person(id, first, age, day, job = 'unemployed', extra = {}) {
    return {
        id, first, last: 'Reed', gender: id % 2 ? 'male' : 'female', born: day - age * Y() - 1, role: 'commoner',
        traits: [], spouse: null, parents: [], kids: [], away: null, log: [], job: job ? { id: job, rank: 'journeyman', since: 0 } : null, ...extra,
    };
}

/** Two towns 4 hexes apart on a small wrapping map; each with a roster. */
function makeWorld(day = 400) {
    const W = 20, H = 12;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        const row = [];
        for (let q = 0; q < W; q++) row.push({ q, r, terrain: { id: 'plains' } });
        tiles.push(row);
    }
    const mk = (name, q, r, people) => {
        const s = { name, q, r, type: 'town', population: 1500, kingdom: 'k1', economy: { gold: 5000, tradeIncome: 0 } };
        s.folk = { q, r, people, nextId: people.length + 1, annals: [] };
        tiles[r][q].settlement = s;
        return s;
    };
    const a = mk('Ashby', 4, 5, [
        person(1, 'Hal', 40, day, 'smith', { job: { id: 'smith', rank: 'master', since: 0 } }),
        person(2, 'Ida', 30, day, 'unemployed'),
        person(3, 'Jon', 25, day, 'labourer'),
        person(4, 'Kit', 8, day, null, { role: 'child' }),
    ]);
    const b = mk('Brill', 8, 5, [
        person(1, 'Lea', 28, day, 'unemployed'),
        person(2, 'Max', 33, day, 'labourer'),
    ]);
    const world = {
        width: W, height: H, day, tiles, units: [], kingdoms: [], events: [], generationParams: { seed: 'realStaff' },
        getTile(q, r) { return r < 0 || r >= H ? null : tiles[r][((q % W) + W) % W]; },
        getSettlementViews() { return [a, b]; },
        getAllSettlements() { return [a, b]; },
        getKingdom() { return null; },
    };
    return { world, a, b };
}

describe('inn staff are townsfolk of the inn\'s town', () => {
    it('hires the free, marks them employed, pays their purses, lets them go back to their work', () => {
        const { world, a } = makeWorld();
        const player = { gold: 1000, name: 'Ada', properties: [{ q: 4, r: 5, type: 'inn' }] };
        const prop = { type: 'inn', name: 'The Bell', level: 1 };
        world.getTile(4, 5).playerProperties = [prop];
        const ctx = { world, player, q: 4, r: 5 };
        const res = Hospitality.setStaff(prop, 'maid', 1, ctx);
        expect(res.ok).toBe(true);
        const h = prop.hosp;
        expect(h.staff.maid).toBe(1);
        expect(h.crew.maid).toHaveLength(1);
        const p = Townsfolk.get(a.folk, h.crew.maid[0].pid);
        // a free hand, not the master smith, not the child
        expect([2, 3]).toContain(p.id);
        expect(p.job.employer).toBe('player');
        expect(p.job.inn).toMatchObject({ q: 4, r: 5, role: 'maid' });
        // the second post goes to the other free hand, never the same one twice
        expect(Hospitality.setStaff(prop, 'cook', 1, ctx).ok).toBe(true);
        expect(h.crew.cook[0].pid).not.toBe(p.id);

        // a day: their wages into their own purses, not the town's
        // (the town's own houses opened, and funded from its purse, before we count)
        Hospitality.occupancy(world, player, 4, 5);
        const purse0 = Townsfolk.purse(a.folk, p, world);
        // (a purse first looked at is rolled out of the town's: roll the cook's too before we count)
        Townsfolk.purse(a.folk, Townsfolk.get(a.folk, h.crew.cook[0].pid), world);
        const town0 = a.economy.gold;
        const day = Hospitality.runProperty(world, player, world.getTile(4, 5), prop, 0, 1);
        const maidWage = Hospitality.config().player.staff.maid.wage;
        expect(p.purse).toBeCloseTo(purse0 + maidWage, 5);
        // the town got the supplies (and paid the guests' bills), not the named wages
        const cookWage = Hospitality.config().player.staff.cook.wage;
        expect(day.costs).toBeGreaterThanOrEqual(maidWage + cookWage);
        expect(a.economy.gold - town0).toBeCloseTo(day.costs - maidWage - cookWage - day.takings, 5);

        // let go: back to look for work
        expect(Hospitality.setStaff(prop, 'maid', -1, ctx).ok).toBe(true);
        expect(p.job.employer).toBeUndefined();
        expect(h.staff.maid).toBe(0);
        expect(h.crew.maid).toBeUndefined();
    });

    it('a dead or departed hand empties the post; a town with no one free offers one of a nearby town', () => {
        const { world, a, b } = makeWorld();
        const player = { gold: 1000, name: 'Ada', properties: [{ q: 4, r: 5, type: 'inn' }] };
        const prop = { type: 'inn', name: 'The Bell', level: 1 };
        world.getTile(4, 5).playerProperties = [prop];
        const ctx = { world, player, q: 4, r: 5 };
        Hospitality.setStaff(prop, 'cook', 1, ctx);
        Hospitality.setStaff(prop, 'porter', 1, ctx);
        // none left free in Ashby
        const none = Hospitality.setStaff(prop, 'maid', 1, ctx);
        expect(none.ok).toBe(false);
        expect(none.text).toMatch(/No one in Ashby/);
        expect(none.far.length).toBeGreaterThan(0);
        expect(none.far[0].town).toBe('Brill');
        // send for her: the journey into her purse, she comes and takes the post
        const gold0 = player.gold;
        const sent = Hospitality.setStaff(prop, 'maid', 1, { ...ctx, far: none.far[0].key });
        expect(sent.ok).toBe(true);
        expect(player.gold).toBeLessThan(gold0);
        expect(prop.hosp.coming).toHaveLength(1);
        world.day += 10;
        const out = Hospitality.processDay(world, player);
        expect(out.notices.some(n => /takes up the post/.test(n.text))).toBe(true);
        expect(prop.hosp.staff.maid).toBe(1);
        const e = prop.hosp.crew.maid[0];
        expect(e.q).toBe(4);
        const maid = Townsfolk.get(a.folk, e.pid);
        expect(maid.first).toBe(none.far[0].name.split(' ')[0]);
        expect(Townsfolk.get(b.folk, none.far[0].id).away).toBeTruthy();
        // the cook dies: the post falls empty
        const cook = Townsfolk.get(a.folk, prop.hosp.crew.cook[0].pid);
        cook.died = world.day;
        const out2 = Hospitality.processDay(world, player);
        expect(out2.notices.some(n => /has died/.test(n.text))).toBe(true);
        expect(prop.hosp.staff.cook).toBe(0);
    });

    it('an older save\'s counted staff keep working and are paid into the town\'s purse', () => {
        const { world, a } = makeWorld();
        const player = { gold: 1000, name: 'Ada', properties: [] };
        const prop = { type: 'inn', name: 'The Bell', level: 1 };
        Hospitality.hosp(prop).staff.groom = 2;
        Hospitality.occupancy(world, player, 4, 5);
        const town0 = a.economy.gold;
        const day = Hospitality.runProperty(world, player, world.getTile(4, 5), prop, 0, 1);
        expect(prop.hosp.staff.groom).toBe(2);
        expect(a.economy.gold - town0).toBeCloseTo(day.costs - day.takings, 5);
        // let go without a world: the counted ones go first
        expect(Hospitality.setStaff(prop, 'groom', -1).ok).toBe(true);
        expect(prop.hosp.staff.groom).toBe(1);
    });
});

describe('construction crews draw on the town\'s idle hands', () => {
    it('refuses a town with none to spare, names the nearest that has, and the hands go home', () => {
        const { world, a, b } = makeWorld(10);
        a.labour = { hands: { land: 20 }, jobs: { land: 16 }, wage: { land: 0.5 } };
        b.labour = { hands: { land: 60 }, jobs: { land: 30 }, wage: { land: 0.5 } };
        const player = { gold: 5000 };
        const rec = { underConstruction: true, constructionDaysLeft: 30, constructionDaysTotal: 30, type: 'farm' };
        const no = Construction.hireCrew(player, rec, world, 5, 5);
        expect(no.success).toBe(false);
        expect(no.reason).toMatch(/Ashby has no labourers to spare/);
        expect(no.reason).toMatch(/Brill/);
        expect(no.alt).toMatchObject({ name: 'Brill' });
        const yes = Construction.hireCrew(player, rec, world, 5, 5, { from: { q: no.alt.q, r: no.alt.r } });
        expect(yes.success).toBe(true);
        expect(yes.town).toBe('Brill');
        const hands = Construction.config().crews.hands;
        expect(Construction.handsAt(world, 8, 5)).toBe(hands);
        expect(Construction.spareHands(world, b)).toBe(30 - hands);
        // paid into Brill's purse
        const purse0 = b.economy.gold;
        const pay = Construction.payCrews(player, rec, world, 5, 5);
        expect(b.economy.gold - purse0).toBeCloseTo(pay.paid, 5);
        // the labour turn counts them among its jobs: still none to spare twice over
        b.labour.jobs.land += Construction.handsAt(world, 8, 5, true);
        expect(Construction.spareHands(world, b)).toBe(30 - hands);
        // let go: home again
        Construction.dismissCrew(rec, world, 5, 5);
        expect(Construction.handsAt(world, 8, 5)).toBe(0);
        // a finished build's crews (cleared by its caller) stop drawing a day later
        Construction.hireCrew(player, rec, world, 5, 5, { from: { q: 8, r: 5 } });
        rec.crews = 0;
        world.day += 2;
        expect(Construction.handsAt(world, 8, 5)).toBe(0);
    });

    it('a town with no labour record hires as before', () => {
        const { world } = makeWorld(10);
        const rec = { underConstruction: true, constructionDaysLeft: 30 };
        expect(Construction.hireCrew({ gold: 500 }, rec, world, 5, 5).success).toBe(true);
    });
});

describe('tenants are households of the town', () => {
    function letHouse(world, s, key = 'h1') {
        LotBook.of(s).vacancies[key] = { status: 'owned', holder: 'player', holderName: 'Ada', price: 100, day: 0, let: true };
        const h = { kind: 'house', q: s.q, r: s.r, key, town: s.name, price: 100 };
        return h;
    }
    const book = () => ({ since: 0, collected: 0, from: [], paid: 0, paidFor: [], missed: 0 });
    const findTenant = (world, player, h, rec) => {
        for (let i = 0; i < 400 && !rec.tenant; i++) { world.day++; Lots._tenantDay(world, player, h, world.day, book(), []); }
        return rec.tenant;
    };

    it('a camp household takes the house first, is marked living there, pays from its purse', () => {
        const { world, a } = makeWorld();
        const day = world.day;
        // a newcomer couple in the camp, and a settled household
        const m = person(10, 'Ned', 35, day, 'labourer', { camp: 'c1', spouse: 11 });
        const w = person(11, 'Ona', 33, day, 'washer', { camp: 'c1', spouse: 10 });
        a.folk.people.push(m, w);
        a.growth = { camp: { id: 'c1', since: day - 5, n: 2, housed: 0, hh: [{ head: 10, ids: [10, 11], lot: null }], lots: [] } };
        const player = { gold: 0, name: 'Ada', lotHoldings: [] };
        const h = letHouse(world, a);
        const rec = LotBook.vacancy(a, 'h1');
        const t = findTenant(world, player, h, rec);
        expect(t).toBeTruthy();
        expect(t.pid).toBe(10);
        expect(t.ids.sort()).toEqual([10, 11]);
        expect(m.tenancy).toMatchObject({ ref: 'h1', by: 'player' });
        expect(m.lotHome).toBe('h1');
        expect(m.camp).toBeUndefined();
        expect(a.growth.camp.housed).toBe(2);
        // rent out of the head's purse
        m.purse = 100;
        const g0 = player.gold;
        for (let i = 0; i < 5; i++) { world.day++; Lots._tenantDay(world, player, h, world.day, book(), []); }
        expect(player.gold).toBeGreaterThan(g0);
        expect(m.purse).toBeLessThan(100);
        // no one rents two of your houses
        const h2 = letHouse(world, a, 'h2');
        const t2 = findTenant(world, player, h2, LotBook.vacancy(a, 'h2'));
        expect(t2).toBeTruthy();
        expect([10, 11]).not.toContain(t2.pid);
        // the head dies: his wife keeps the house; she dies too: it is to let
        m.died = world.day;
        world.day++;
        const notes = [];
        Lots._tenantDay(world, player, h, world.day, book(), notes);
        expect(rec.tenant.pid).toBe(11);
        expect(notes.some(n => /keeps on/.test(n.text))).toBe(true);
        w.died = world.day;
        world.day++;
        Lots._tenantDay(world, player, h, world.day, book(), notes);
        expect(rec.tenant).toBeNull();
        // evicted: the marks go
        const other = Townsfolk.get(a.folk, t2.pid);
        expect(Lots.evictTenant({ ...player, lotHoldings: [h2] }, world, a.q, a.r, 'h2').success).toBe(true);
        expect(other.tenancy).toBeUndefined();
        expect(other.lotHome).toBeUndefined();
    });

    it('a town with no roster still lets to a name, the rent the town\'s', () => {
        const { world, a } = makeWorld();
        delete a.folk;
        // (a town whose roster can't be reckoned at all: one that can is seeded on demand, a real tenant)
        const stub = vi.spyOn(Townsfolk, 'seed').mockReturnValue(null);
        const player = { gold: 0, name: 'Ada', lotHoldings: [] };
        const h = letHouse(world, a);
        const rec = LotBook.vacancy(a, 'h1');
        const t = findTenant(world, player, h, rec);
        expect(t).toBeTruthy();
        expect(t.pid).toBeUndefined();
        expect(typeof t.name).toBe('string');
        stub.mockRestore();
    });
});
