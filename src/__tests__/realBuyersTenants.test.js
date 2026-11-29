/**
 * The buyers of the player's houses and lots, and the tenants of houses owned
 * by others, are real: a townsperson / guild / noble / rival House pays out of
 * their own purse (systems/townOwners.js, systems/lots.js saleQuote), the price
 * falls to the best offer when no one can pay it all (or there is no sale), and
 * the households living in others' houses are the town's own, paying their rent
 * out of their purses to the owner (Lots._ownedDay).
 */
import { describe, it, expect, beforeAll } from 'vitest';

let Lots, LotBook, Townsfolk, TownOwners, PropertySale, HeldProperties;

beforeAll(async () => {
    const { loadData } = await import('./playtest/harness.js');
    await loadData();
    ({ Lots } = await import('../systems/lots.js'));
    ({ LotBook } = await import('../world/lotBook.js'));
    ({ Townsfolk } = await import('../systems/townsfolk.js'));
    ({ TownOwners } = await import('../systems/townOwners.js'));
    ({ PropertySale } = await import('../player/propertySale.js'));
    ({ HeldProperties } = await import('../player/heldProperties.js'));
}, 120000);

const Y = () => Townsfolk.config().daysPerYear;

function person(id, first, age, day, extra = {}) {
    return {
        id, first, last: 'Reed', gender: id % 2 ? 'male' : 'female', born: day - age * Y() - 1, role: 'commoner',
        traits: [], spouse: null, parents: [], kids: [], away: null, log: [], job: { id: 'labourer', rank: 'journeyman', since: 0 }, ...extra,
    };
}

/** One town on a small map, with a roster: a rich master, two poor households. */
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
            person(3, 'Jon', 26, day, { purse: 6 }),
            person(4, 'Kit', 40, day, { purse: 20, spouse: 5 }),
            person(5, 'Lea', 38, day, { purse: 15, spouse: 4 }),
            person(6, 'Max', 9, day, { role: 'child', parents: [4, 5] }),
        ],
    };
    tiles[5][4].settlement = s;
    const world = {
        width: W, height: H, day, tiles, units: [], kingdoms: [], events: [], generationParams: { seed: 'realBuyers' },
        getTile(q, r) { return r < 0 || r >= H ? null : tiles[r][((q % W) + W) % W]; },
        getSettlementViews() { return [s]; },
        getAllSettlements() { return [s]; },
        getKingdom() { return null; },
    };
    return { world, s };
}

/** A house on a lot of the player's, standing, with no one in it. */
function playerHouse(world, s, player, id = 'lot1', cost = 230) {
    LotBook.of(s).lots[id] = { holder: 'player', holderName: player.name, price: 200, day: 0, built: { type: 'house', kind: 'house', name: 'House', by: 'player', readyDay: 0, cost, let: false, tenant: null } };
    const h = { kind: 'lot', q: s.q, r: s.r, id, town: s.name, price: 200 };
    player.lotHoldings = [h];
    return h;
}

const runOwned = (world, n) => { for (let i = 0; i < n; i++) { world.day++; Lots._ownedDay(world, null, world.day, []); } };

describe('selling the player\'s house: a real buyer, a real purse', () => {
    it('the richest who can pay buys it out of their own purse; their household moves in', () => {
        const { world, s } = makeWorld();
        const player = { gold: 0, name: 'Ada' };
        const h = playerHouse(world, s, player);
        const value = Lots.saleValue(world, h);
        const hal = Townsfolk.get(s.folk, 1);
        const town0 = s.economy.gold;
        const view = Lots.holdingsView(world, player)[0];
        expect(view.buyer).toBe('Hal Reed');
        expect(view.value).toBe(value);
        const res = Lots.sellLot(player, world, s.q, s.r, 'lot1');
        expect(res.success).toBe(true);
        expect(res.buyer).toBe('Hal Reed');
        expect(player.gold).toBe(value);
        expect(hal.purse).toBe(900 - value);
        expect(s.economy.gold).toBe(town0);
        const rec = LotBook.lot(s, 'lot1');
        expect(rec.owner).toMatchObject({ kind: 'folk', folkId: 1 });
        expect(rec.holderName).toBe('Hal Reed');
        // (no house of their own: they live in it)
        expect(hal.lotHome).toBe('lot1');
        expect(rec.built.home.pid).toBe(1);
        expect(player.lotHoldings).toEqual([]);
    });

    it('no one can pay it all: the price falls to the best offer — or, too low, there is no sale and the panel says why', () => {
        const { world, s } = makeWorld(400, 100);
        const player = { gold: 0, name: 'Ada' };
        const h = playerHouse(world, s, player, 'lot1', 400);
        const value = Lots.saleValue(world, h);
        const hal = Townsfolk.get(s.folk, 1);
        hal.purse = Math.round(value * 0.8 * 1.25);
        const q = Lots.saleQuote(world, player, h);
        expect(q.ok).toBe(true);
        expect(q.fell).toBe(true);
        expect(q.price).toBe(Math.floor(hal.purse / 1.25));
        expect(q.price).toBeLessThan(value);
        expect(q.note).toMatch(/best offer/);
        const res = Lots.sellLot(player, world, s.q, s.r, 'lot1');
        expect(res.success).toBe(true);
        expect(res.text).toMatch(/less than its worth/);
        expect(player.gold).toBe(q.price);
        // Too poor a town: no sale
        const w2 = makeWorld(400, 50);
        const p2 = { gold: 0, name: 'Ada' };
        const h2 = playerHouse(w2.world, w2.s, p2, 'lot1', 400);
        Townsfolk.get(w2.s.folk, 1).purse = 40;
        const no = Lots.sellLot(p2, w2.world, w2.s.q, w2.s.r, 'lot1');
        expect(no.success).toBe(false);
        expect(no.reason).toMatch(/No one in Ashby can pay/);
        expect(Lots.holdingsView(w2.world, p2)[0].saleOk).toBe(false);
        expect(LotBook.isPlayer(LotBook.lot(w2.s, 'lot1'))).toBe(true);
        expect(p2.gold).toBe(0);
        void h2;
    });

    it('a sitting tenant stays on, and pays the new owner out of their purse', () => {
        const { world, s } = makeWorld();
        const player = { gold: 0, name: 'Ada' };
        playerHouse(world, s, player);
        const rec = LotBook.lot(s, 'lot1');
        // (the buyer, Hal, has a house of his own elsewhere in town)
        Townsfolk.get(s.folk, 1).lotHome = 'elsewhere';
        const found = Lots._seekTenant(world, s, () => 0, 'lot1', false);
        rec.built.tenant = { ...Lots._moveIn(s, s.q, s.r, 'lot1', found, false), since: 0, rent: 2, owed: 0, missed: 0 };
        const tenant = Townsfolk.get(s.folk, rec.built.tenant.pid);
        expect(Lots.sellLot(player, world, s.q, s.r, 'lot1').success).toBe(true);
        const after = LotBook.lot(s, 'lot1');
        expect(after.built.tenant.pid).toBe(tenant.id);
        expect(tenant.tenancy.by).toBe('townsman:4,5:1');
        expect(after.built.home).toBeUndefined();
        const hal = Townsfolk.get(s.folk, 1);
        const own0 = hal.purse, ten0 = tenant.purse;
        runOwned(world, 3);
        expect(hal.purse).toBeCloseTo(own0 + 6, 5);
        expect(tenant.purse).toBeLessThan(ten0);
    });

    it('a sitting tenant who buys the house lives in it as its owner, rent-free', () => {
        const { world, s } = makeWorld();
        const player = { gold: 0, name: 'Ada' };
        playerHouse(world, s, player);
        const rec = LotBook.lot(s, 'lot1');
        const hal = Townsfolk.get(s.folk, 1);
        rec.built.tenant = { ...Lots._moveIn(s, s.q, s.r, 'lot1', { head: hal, ids: [1] }, false), since: 0, rent: 2, owed: 0, missed: 0 };
        expect(Lots.sellLot(player, world, s.q, s.r, 'lot1').success).toBe(true);
        const after = LotBook.lot(s, 'lot1');
        expect(after.built.tenant).toBeNull();
        expect(after.built.home.pid).toBe(1);
        expect(hal.tenancy).toBeUndefined();
        expect(hal.lotHome).toBe('lot1');
        const p0 = hal.purse;
        runOwned(world, 3);
        expect(hal.purse).toBe(p0);
    });

    it('a rival House buys out of its own purse when no townsman can', () => {
        const { world, s } = makeWorld(400, 100);
        world.estates = { towns: {}, estates: {}, holders: {} };
        Townsfolk.get(s.folk, 1).purse = 10;
        const rv = { kingdomId: 'k1', name: 'House Varn', gold: 10000 };
        const player = { gold: 0, name: 'Ada', house: { rivals: { k1: rv } } };
        const h = playerHouse(world, s, player);
        const value = Lots.saleValue(world, h);
        const res = Lots.sellLot(player, world, s.q, s.r, 'lot1');
        expect(res.success).toBe(true);
        expect(res.buyer).toBe('House Varn');
        expect(rv.gold).toBe(10000 - value);
        expect(LotBook.lot(s, 'lot1').holder).toBe('rival:k1');
    });

    it('a finished property sells for less when no one can pay its price, and says so', () => {
        const { world, s } = makeWorld(400, 10);
        const tile = world.getTile(4, 5);
        const prop = { type: 'workshop', name: 'Workshop', cost: 1000, level: 1, daysOwned: 0 };
        tile.playerProperties = [prop];
        tile.playerProperty = prop;
        const player = { gold: 0, name: 'Ada', properties: [{ q: 4, r: 5, type: 'workshop' }] };
        const full = PropertySale.quote(player, world, tile, prop);
        const asked = full.asked || full.price;
        const hal = Townsfolk.get(s.folk, 1);
        hal.purse = Math.round(asked * 0.75 * 1.25);
        const q = PropertySale.quote(player, world, tile, prop);
        expect(q.ok).toBe(true);
        expect(q.fell).toBe(true);
        expect(q.buyer.name).toBe('Hal Reed');
        expect(q.price).toBeLessThan(asked);
        hal.purse = 5;
        const no = PropertySale.quote(player, world, tile, prop);
        expect(no.ok).toBe(false);
        expect(no.reason).toMatch(/No one in Ashby can pay/);
    });
});

describe('houses owned by others are lived in by the town\'s households', () => {
    it('a townsman\'s house to let takes a real household; its rent goes from their purse to him', () => {
        const { world, s } = makeWorld();
        const hal = Townsfolk.get(s.folk, 1);
        const owner = TownOwners.folk(s, hal);
        LotBook.of(s).lots.lot2 = { holder: TownOwners.key(owner), holderName: owner.name, owner, price: 100, day: 0, built: { type: 'house', by: TownOwners.key(owner), readyDay: 0 } };
        hal.lotHome = 'elsewhere';
        const rec = LotBook.lot(s, 'lot2');
        for (let i = 0; i < 400 && !rec.built.tenant; i++) runOwned(world, 1);
        const t = rec.built.tenant;
        expect(t).toBeTruthy();
        expect(t.pid).not.toBe(1);
        const head = Townsfolk.get(s.folk, t.pid);
        expect(head.tenancy).toMatchObject({ ref: 'lot2', by: 'townsman:4,5:1' });
        const own0 = hal.purse;
        runOwned(world, 2);
        expect(hal.purse).toBeCloseTo(own0 + 2 * t.rent, 5);
    });

    it('the owner dead, the house passes to their heir; none left, to the town', () => {
        const { world, s } = makeWorld();
        const kit = Townsfolk.get(s.folk, 4);
        const owner = TownOwners.folk(s, kit, [4, 5, 6]);
        LotBook.of(s).lots.lot3 = { holder: TownOwners.key(owner), holderName: owner.name, owner, price: 100, day: 0, built: { type: 'house', by: TownOwners.key(owner), readyDay: 0, let: false } };
        kit.died = world.day;
        runOwned(world, 1);
        const rec = LotBook.lot(s, 'lot3');
        expect(rec.owner).toMatchObject({ kind: 'folk', folkId: 5 });
        expect(rec.holderName).toBe('Lea Reed');
        Townsfolk.get(s.folk, 5).died = world.day;
        runOwned(world, 1);
        // (the child is too young to hold it: the town)
        expect(rec.owner.kind).toBe('town');
    });

    it('a vacant house of the town\'s is taken by a real household, paying the town', () => {
        const { world, s } = makeWorld();
        const book = LotBook.of(s);
        book.known = { lots: [], vacancies: ['30,30'] };
        const A = LotBook.config().ai;
        let v = null;
        for (let i = 0; i < 2000 && !v; i++) { world.day++; Lots._aiDay(world, null, world.day, []); v = LotBook.vacancy(s, '30,30'); }
        expect(v).toBeTruthy();
        expect(v.status).toBe('rented');
        expect(v.owner.kind).toBe('town');
        const head = Townsfolk.get(s.folk, v.tenant.pid);
        expect(head.tenancy).toMatchObject({ ref: '30,30' });
        expect(v.holderName).toBe(Townsfolk.name(head));
        const p0 = head.purse, town0 = s.economy.gold;
        world.day++;
        Lots._ownedDay(world, null, world.day, []);
        const paid = p0 - head.purse;
        expect(paid).toBeGreaterThan(0);
        expect(s.economy.gold).toBeCloseTo(town0 + paid, 5);
        void A;
    });

    it('a free lot is bought, and its building raised, only out of a real purse', () => {
        const { world, s } = makeWorld(400, 1000);
        LotBook.of(s).known = { lots: [{ id: 'lot5', w: 6, h: 6 }], vacancies: [] };
        const hal = Townsfolk.get(s.folk, 1);
        hal.purse = 3000;
        const town0 = s.economy.gold;
        for (let i = 0; i < 3000 && !LotBook.lot(s, 'lot5'); i++) { world.day++; Lots._aiDay(world, null, world.day, []); }
        const rec = LotBook.lot(s, 'lot5');
        expect(rec).toBeTruthy();
        expect(rec.owner).toMatchObject({ kind: 'folk', folkId: 1 });
        const spent = rec.price + rec.built.cost;
        expect(hal.purse).toBe(3000 - spent);
        expect(s.economy.gold).toBe(town0 + spent);
        // No one with the coin: the lot stays free
        const w2 = makeWorld(400, 1000);
        LotBook.of(w2.s).known = { lots: [{ id: 'lot5', w: 6, h: 6 }], vacancies: [] };
        Townsfolk.get(w2.s.folk, 1).purse = 50;
        for (let i = 0; i < 3000; i++) { w2.world.day++; Lots._aiDay(w2.world, null, w2.world.day, []); }
        expect(LotBook.lot(w2.s, 'lot5')).toBeNull();
    });

    it('a held lot\'s tenant (passed from an ended House) pays its holder from their purse', () => {
        const { world, s } = makeWorld();
        const hal = Townsfolk.get(s.folk, 1);
        const holder = HeldProperties.folk(s, hal);
        hal.lotHome = 'elsewhere';
        LotBook.of(s).lots.lot7 = { holder: HeldProperties.key(holder), holderName: holder.name, heldBy: holder, heldFrom: 'House Ada', heldPrice: 100, price: 100, day: 0, built: { type: 'house', kind: 'house', name: 'House', by: 'x', readyDay: 0, let: true } };
        const rec = LotBook.lot(s, 'lot7');
        for (let i = 0; i < 400 && !rec.built.tenant; i++) runOwned(world, 1);
        expect(rec.built.tenant).toBeTruthy();
        const own0 = hal.purse;
        runOwned(world, 1);
        expect(hal.purse).toBeCloseTo(own0 + rec.built.tenant.rent, 5);
    });
});
