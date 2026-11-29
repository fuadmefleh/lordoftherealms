/**
 * Rents are paid by real people out of real purses, never by a hidden hand:
 *  - a town tenant's rent is set on what their household earns (Lots.tenantRent);
 *    short, the rest is arrears — the town's purse makes none of it up — the rent
 *    comes down to what they can pay, and long behind they are put out; a town's
 *    poor relief may pay it, booked as relief (systems/lots.js RENT);
 *  - an old save's lot or house held by a bare name ('npc:<name>') gets a real owner;
 *  - the estates' tenants are households with purses of their own, who come from
 *    and go to real towns (systems/estateTenants.js).
 */
import { describe, it, expect, beforeAll } from 'vitest';

let Lots, LotBook, Townsfolk, TownOwners, EstateTenants, TownLabour, TownJobs;

beforeAll(async () => {
    const { loadData } = await import('./playtest/harness.js');
    await loadData();
    ({ Lots } = await import('../systems/lots.js'));
    ({ LotBook } = await import('../world/lotBook.js'));
    ({ Townsfolk } = await import('../systems/townsfolk.js'));
    ({ TownOwners } = await import('../systems/townOwners.js'));
    ({ EstateTenants } = await import('../systems/estateTenants.js'));
    ({ TownLabour } = await import('../world/townLabour.js'));
    ({ TownJobs } = await import('../systems/townJobs.js'));
}, 120000);

const Y = () => Townsfolk.config().daysPerYear;

function person(id, first, age, day, extra = {}) {
    return {
        id, first, last: 'Reed', gender: id % 2 ? 'male' : 'female', born: day - age * Y() - 1, role: 'commoner',
        traits: [], spouse: null, parents: [], kids: [], away: null, log: [], job: { id: 'labourer', rank: 'journeyman', since: 0 }, ...extra,
    };
}

function makeWorld(day = 400, gold = 5000) {
    const W = 12, H = 10;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        const row = [];
        for (let q = 0; q < W; q++) row.push({ q, r, terrain: { id: 'plains' } });
        tiles.push(row);
    }
    const s = { name: 'Ashby', q: 4, r: 5, type: 'town', population: 1500, kingdom: 'k1', economy: { gold, tradeIncome: 0 } };
    s.folk = {
        q: 4, r: 5, nextId: 7, annals: [], people: [
            person(1, 'Hal', 45, day, { purse: 900, job: { id: 'smith', rank: 'master', since: 0 } }),
            person(2, 'Ida', 30, day, { purse: 8 }),
            person(3, 'Jon', 26, day, { purse: 6, job: null }),
            person(4, 'Kit', 40, day, { purse: 20, spouse: 5 }),
            person(5, 'Lea', 38, day, { purse: 15, spouse: 4 }),
            person(6, 'Max', 9, day, { role: 'child', parents: [4, 5] }),
        ],
    };
    tiles[5][4].settlement = s;
    const world = {
        width: W, height: H, day, tiles, units: [], kingdoms: [], events: [], generationParams: { seed: 'rentMeans' },
        getTile(q, r) { return r < 0 || r >= H ? null : tiles[r][((q % W) + W) % W]; },
        getSettlementViews() { return [s]; },
        getAllSettlements() { return [s]; },
        getKingdom() { return null; },
    };
    return { world, s };
}

function playerHouse(s, player, id = 'lot1') {
    LotBook.of(s).lots[id] = { holder: 'player', holderName: player.name, price: 200, day: 0, built: { type: 'house', kind: 'house', name: 'House', by: 'player', readyDay: 0, cost: 230, let: false, tenant: null } };
    const h = { kind: 'lot', q: s.q, r: s.r, id, town: s.name, price: 200 };
    player.lotHoldings = [h];
    return h;
}
const book = () => ({ since: 0, collected: 0, from: [], paid: 0, paidFor: [], missed: 0 });

describe('a tenant\'s rent is what their household can pay, out of their own purse', () => {
    it('set on their means: a master pays more than a labourer, and never over what the house asks', () => {
        const { world, s } = makeWorld();
        const ask = Lots.rentFor(s);
        const rich = Lots.tenantRent(world, s, [1], ask);
        const poor = Lots.tenantRent(world, s, [3], ask);
        expect(rich).toBeLessThanOrEqual(ask);
        expect(poor).toBeLessThan(rich);
        expect(poor).toBeGreaterThanOrEqual(Lots._meansTerms().floor);
        // (a labourer's means: a share of the board, the roof being part of what they spend to live)
        const L = TownJobs.config().living;
        expect(poor).toBeCloseTo(Math.max(Lots._meansTerms().floor, L.perDay * Lots._meansTerms().lodgingShare + Lots._meansTerms().savingsShare * 6), 2);
        // A household's rent is about a working wage's share, far under the asking rent of the town's houses
        expect(Lots.tenantRent(world, s, [4, 5, 6], ask)).toBeLessThan(0.5);
    });

    it('short of the rent: they pay what they have, the rest is arrears — the town\'s purse pays none of it', () => {
        const { world, s } = makeWorld();
        const player = { gold: 0, name: 'Ada' };
        const h = playerHouse(s, player);
        const rec = LotBook.lot(s, 'lot1').built;
        rec.tenant = { ...Lots._moveIn(s, s.q, s.r, 'lot1', { head: Townsfolk.get(s.folk, 3), ids: [3] }, false), since: 0, rent: 2, owed: 0, missed: 0 };
        const jon = Townsfolk.get(s.folk, 3);
        jon.purse = 0.5;
        const town0 = s.economy.gold;
        world.day++;
        const b = book();
        const notices = [];
        Lots._tenantDay(world, player, h, world.day, b, notices);
        expect(player.gold).toBeCloseTo(0.5, 5);
        expect(jon.purse).toBe(0);
        expect(s.economy.gold).toBe(town0);
        expect(rec.tenant.owed).toBeCloseTo(1.5, 5);
        // ...and the rent comes down to what they can pay, rather than an empty house
        expect(rec.tenant.rent).toBeLessThan(2);
        expect(notices.some(n => n.title === 'Rent Lowered')).toBe(true);
        // the roof is part of their board: what they paid comes off their board at payday
        expect(jon.shopped).toBeGreaterThan(0);
    });

    it('long behind, they are put out, and no landlord lets them a whole house for a while', () => {
        const { world, s } = makeWorld();
        const player = { gold: 0, name: 'Ada' };
        const h = playerHouse(s, player);
        const rec = LotBook.lot(s, 'lot1').built;
        const jon = Townsfolk.get(s.folk, 3);
        rec.tenant = { ...Lots._moveIn(s, s.q, s.r, 'lot1', { head: jon, ids: [3] }, false), since: 0, rent: 1, owed: 0, missed: 0 };
        const town0 = s.economy.gold;
        const notices = [];
        for (let i = 0; i < 30 && rec.tenant; i++) {
            jon.purse = 0;
            world.day++;
            Lots._tenantDay(world, player, h, world.day, book(), notices);
        }
        expect(rec.tenant).toBe(null);
        expect(jon.tenancy).toBeUndefined();
        expect(jon.lotHome).toBeUndefined();
        expect(jon.putOut).toBe(world.day);
        expect(s.economy.gold).toBe(town0);
        expect(notices.some(n => n.title === 'A Tenant Put Out')).toBe(true);
        // (Jon's household is passed over for a whole house while the shame is fresh)
        for (const id of [1, 2, 4, 5]) Townsfolk.get(s.folk, id).lotHome = 'elsewhere';
        expect(Lots._seekTenant(world, s, () => 0, 'lot9', false)).toBe(null);
        world.day += Lots._meansTerms().shunDays;
        expect(Lots._seekTenant(world, s, () => 0, 'lot9', false)).toMatchObject({ ids: [3] });
    });

    it('a town that keeps poor relief may make up the rent — booked as relief to the town\'s poor', () => {
        const { world, s } = makeWorld();
        const player = { gold: 0, name: 'Ada' };
        const h = playerHouse(s, player);
        const rec = LotBook.lot(s, 'lot1').built;
        const jon = Townsfolk.get(s.folk, 3);
        rec.tenant = { ...Lots._moveIn(s, s.q, s.r, 'lot1', { head: jon, ids: [3] }, false), since: 0, rent: 1, owed: 0, missed: 0 };
        jon.purse = 0.25;
        s.poor = { v: 1, sav: {}, h: {}, box: 10 };
        world.day++;
        Lots._tenantDay(world, player, h, world.day, book(), []);
        expect(player.gold).toBeCloseTo(1, 5);
        expect(s.poor.box).toBeCloseTo(9.25, 5);
        expect(s.poor.rentAid).toBeCloseTo(0.75, 5);
        expect(rec.tenant.owed).toBe(0);
    });

    it('a new tenant of a house owned by a townsman pays rent on their means, from their purse to his', () => {
        const { world, s } = makeWorld();
        const hal = Townsfolk.get(s.folk, 1);
        hal.lotHome = 'elsewhere';
        const owner = TownOwners.folk(s, hal);
        LotBook.of(s).lots.lot2 = { holder: TownOwners.key(owner), holderName: owner.name, owner, price: 100, day: 0, built: { type: 'house', by: TownOwners.key(owner), readyDay: 0 } };
        const rec = LotBook.lot(s, 'lot2');
        for (let i = 0; i < 400 && !rec.built.tenant; i++) { world.day++; Lots._ownedDay(world, null, world.day, []); }
        const t = rec.built.tenant;
        expect(t).toBeTruthy();
        expect(t.rent).toBe(Lots.tenantRent(world, s, t.ids, Lots.rentFor(s)));
        expect(t.rent).toBeLessThan(Lots.rentFor(s));
        const town0 = s.economy.gold, own0 = hal.purse;
        world.day++;
        Lots._ownedDay(world, null, world.day, []);
        expect(hal.purse).toBeCloseTo(own0 + t.rent, 5);
        expect(s.economy.gold).toBe(town0);
    });
});

describe('an old save\'s houses held by a bare name get a real owner', () => {
    it('the townsperson of that name, when they are on the roll; their household moves in', () => {
        const { world, s } = makeWorld();
        LotBook.of(s).lots.lot3 = { holder: 'npc:Kit Reed', holderName: 'Kit Reed', price: 120, day: 0, built: { type: 'house', by: 'npc:Kit Reed', readyDay: 0 } };
        world.day++;
        Lots._ownedDay(world, null, world.day, []);
        const rec = LotBook.lot(s, 'lot3');
        expect(rec.owner).toMatchObject({ kind: 'folk', folkId: 4 });
        expect(rec.holder).toBe('townsman:4,5:4');
        expect(rec.built.home).toMatchObject({ pid: 4 });
        expect(Townsfolk.get(s.folk, 5).lotHome).toBe('lot3');
    });

    it('no such townsperson: a real buyer pays the town its worth; none can, the town holds it', () => {
        const { world, s } = makeWorld();
        const hal = Townsfolk.get(s.folk, 1);
        LotBook.of(s).lots.lot4 = { holder: 'npc:Master Wendel', holderName: 'Master Wendel', price: 120, day: 0, built: { type: 'house', by: 'npc:Master Wendel', readyDay: 0 } };
        const worth = 120 + LotBook.houseCost(s.type);
        const town0 = s.economy.gold, hal0 = hal.purse;
        world.day++;
        Lots._ownedDay(world, null, world.day, []);
        const rec = LotBook.lot(s, 'lot4');
        expect(rec.owner).toMatchObject({ kind: 'folk', folkId: 1 });
        expect(hal.purse).toBe(hal0 - worth);
        expect(s.economy.gold).toBe(town0 + worth);
        // nobody with the coin
        const w2 = makeWorld();
        Townsfolk.get(w2.s.folk, 1).purse = 5;
        LotBook.of(w2.s).lots.lot4 = { holder: 'npc:Master Wendel', holderName: 'Master Wendel', price: 120, day: 0, built: { type: 'bakery', by: 'npc:Master Wendel', readyDay: 0 } };
        w2.world.day++;
        Lots._ownedDay(w2.world, null, w2.world.day, []);
        expect(LotBook.lot(w2.s, 'lot4').owner.kind).toBe('town');
    });

    it('a town house rented by a bare name: that townsperson rents it from the town, or it stands empty', () => {
        const { world, s } = makeWorld();
        LotBook.of(s).vacancies['20,20'] = { status: 'rented', holder: 'npc:Ida Reed', holderName: 'Ida Reed', rent: 2, day: 0 };
        LotBook.of(s).vacancies['21,20'] = { status: 'rented', holder: 'npc:Old Bram', holderName: 'Old Bram', rent: 2, day: 0 };
        world.day++;
        Lots._ownedDay(world, null, world.day, []);
        const v = LotBook.vacancy(s, '20,20');
        expect(v.owner.kind).toBe('town');
        expect(v.tenant.pid).toBe(2);
        expect(Townsfolk.get(s.folk, 2).tenancy).toMatchObject({ ref: '20,20' });
        expect(LotBook.vacancy(s, '21,20')).toBeNull();
        // ...and pays the town out of her own purse
        const p0 = Townsfolk.get(s.folk, 2).purse, town0 = s.economy.gold;
        world.day++;
        Lots._ownedDay(world, null, world.day, []);
        const paid = p0 - Townsfolk.get(s.folk, 2).purse;
        expect(paid).toBeGreaterThan(0);
        expect(s.economy.gold).toBeCloseTo(town0 + paid, 5);
    });
});

describe('the estates\' tenants are real households with purses', () => {
    const town = (name, q, gold = 1000) => ({ name, q, r: 5, type: 'town', population: 1500, kingdom: 'k1', economy: { gold } });
    const world = () => ({ width: 40, height: 10, getTile: () => null, getSettlementViews: () => [], kingdoms: [] });

    it('they come from the town, are paid for their crop out of its purse, and pay the rent out of theirs', () => {
        const w = world();
        const live = town('Ashby', 4);
        const e = { id: 'E1', town: '4,5', hh: 30 };
        EstateTenants.sync(w, e, live, 10);
        expect(e.ten.length).toBe(EstateTenants.config().maxHoldings);
        expect(EstateTenants.households(e)).toBe(30);
        expect(e.ten.every(h => h.from === 'Ashby' && h.purse === 0 && typeof h.name === 'string')).toBe(true);
        const coin0 = live.economy.gold;
        const paid = EstateTenants.earn(w, e, live, 300);
        expect(paid).toBe(300);
        expect(live.economy.gold).toBe(coin0 - 300);
        expect(EstateTenants.coin(e)).toBeCloseTo(300, 5);
        const got = EstateTenants.collect(w, e, 120);
        expect(got.taken).toBeCloseTo(120, 1);
        expect(EstateTenants.coin(e)).toBeCloseTo(180, 1);
        // what's over a month's rent put by is spent in the town
        const spent = EstateTenants.spend(w, e, live);
        expect(EstateTenants.coin(e) + spent).toBeCloseTo(180, 1);
        expect(EstateTenants.coin(e)).toBeLessThanOrEqual(120 + 0.5);
        expect(live.economy.gold).toBeCloseTo(coin0 - 300 + spent, 5);
    });

    it('a broke town buys no crop: the rent falls into each holding\'s arrears; long behind, they are put out to a real town', () => {
        const w = world();
        const live = town('Ashby', 4, 0);
        const dest = town('Brill', 9, 50);
        TownLabour.ensure(live); TownLabour.ensure(dest);
        const pop0 = live.population + dest.population;
        const e = { id: 'E2', town: '4,5', hh: 6 };
        EstateTenants.sync(w, e, live, 10);
        for (let m = 0; m < 4; m++) {
            EstateTenants.earn(w, e, live, 100);
            EstateTenants.collect(w, e, 60);
        }
        expect(e.ten.every(h => h.owed > 0)).toBe(true);
        EstateTenants.collect(w, e, 60);
        const before = e.ten.map(h => h.id);
        const gone = EstateTenants.evict(w, e, live, () => dest, 200, 5);
        expect(gone.length).toBe(6);
        expect(gone.every(g => g.to === 'Brill')).toBe(true);
        expect(live.population + dest.population).toBe(pop0);
        expect(dest.population).toBeGreaterThan(1500);
        // others of the town take up the land
        expect(EstateTenants.households(e)).toBe(6);
        expect(e.ten.every(h => h.owed === 0 && h.purse === 0 && !before.includes(h.id))).toBe(true);
        expect(e.tenGone.length).toBeGreaterThan(0);
    });

    it('fewer hands wanted: the last holdings go back into the town, their purses spent there', () => {
        const w = world();
        const live = town('Ashby', 4, 500);
        const e = { id: 'E3', town: '4,5', hh: 20 };
        EstateTenants.sync(w, e, live, 1);
        EstateTenants.earn(w, e, live, 120);
        const total0 = live.economy.gold + EstateTenants.coin(e);
        e.hh = 3;
        EstateTenants.sync(w, e, live, 31);
        expect(e.ten.length).toBe(3);
        expect(EstateTenants.households(e)).toBe(3);
        expect(live.economy.gold + EstateTenants.coin(e)).toBeCloseTo(total0, 5);
    });
});
