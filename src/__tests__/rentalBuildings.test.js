/**
 * Buildings to let (systems/lots.js, data/townHousing.json player.kinds): row
 * houses, a tenement, a lodging house (beds), an apartment block (a flat to a
 * household) and a townhouse (one well-off household) — gated by the town's size
 * and age, built of the market's timber and stone by the town's own builders
 * (paid into their purses), let to the town's real people (rent out of their
 * purses), kept up by its craftsmen or left to fall into disrepair, sold to a
 * real buyer. No coin from nowhere.
 */
import { describe, it, expect, beforeAll } from 'vitest';

let Lots, LotBook, Townsfolk, TownHousing, TownPoor, SettlementMarket;

beforeAll(async () => {
    const { loadData } = await import('./playtest/harness.js');
    await loadData();
    ({ Lots } = await import('../systems/lots.js'));
    ({ LotBook } = await import('../world/lotBook.js'));
    ({ Townsfolk } = await import('../systems/townsfolk.js'));
    ({ TownHousing } = await import('../world/townHousing.js'));
    ({ TownPoor } = await import('../systems/townPoor.js'));
    ({ SettlementMarket } = await import('../world/settlementMarket.js'));
}, 120000);

const Y = () => Townsfolk.config().daysPerYear;

function person(id, first, age, day, extra = {}) {
    return {
        id, first, last: `Fam${id}`, gender: id % 2 ? 'male' : 'female', born: day - age * Y() - 1, role: 'commoner',
        traits: [], spouse: null, parents: [], kids: [], away: null, log: [], job: { id: 'labourer', rank: 'journeyman', since: 0 }, ...extra,
    };
}

/** A town on a small map with a roster: builders, lone labourers, poor couples, one rich master. */
function makeWorld(type = 'city', day = 400) {
    const W = 12, H = 10;
    const tiles = [];
    for (let r = 0; r < H; r++) {
        const row = [];
        for (let q = 0; q < W; q++) row.push({ q, r, terrain: { id: 'plains' } });
        tiles.push(row);
    }
    const s = { name: 'Ashby', q: 4, r: 5, type, population: 3000, kingdom: 'k1', economy: { gold: 5000, tradeIncome: 0 } };
    const people = [
        person(1, 'Hal', 45, day, { purse: 4000, job: { id: 'smith', rank: 'master', since: 0 } }),
        person(2, 'Cal', 35, day, { purse: 10, job: { id: 'carpenter', rank: 'journeyman', since: 0 } }),
        person(3, 'Mason', 40, day, { purse: 10, job: { id: 'mason', rank: 'journeyman', since: 0 } }),
    ];
    let id = 4;
    // (lone labourers, for the beds and rooms)
    for (let i = 0; i < 8; i++) people.push(person(id++, `Lone${i}`, 22 + i, day, { purse: 30 }));
    // (couples with a child, for the flats)
    for (let i = 0; i < 6; i++) {
        const a = id++, b = id++, c = id++;
        people.push(person(a, `Pa${i}`, 34, day, { purse: 60, spouse: b, kids: [c] }));
        people.push(person(b, `Ma${i}`, 32, day, { purse: 40, spouse: a, kids: [c] }));
        people.push(person(c, `Kid${i}`, 8, day, { role: 'child', parents: [a, b], job: null }));
    }
    s.folk = { q: 4, r: 5, nextId: id, annals: [], people };
    tiles[5][4].settlement = s;
    SettlementMarket.ensure(s);
    s.market.stock.planks = 300;
    s.market.stock.stone = 300;
    const world = {
        width: W, height: H, day, tiles, units: [], kingdoms: [], events: [], generationParams: { seed: 'rentals' },
        getTile(q, r) { return r < 0 || r >= H ? null : tiles[r][((q % W) + W) % W]; },
        getSettlementViews() { return [s]; },
        getAllSettlements() { return [s]; },
        getKingdom() { return null; },
    };
    return { world, s };
}

const coinOf = (s, player) => player.gold + s.economy.gold + s.folk.people.reduce((a, p) => a + (Number(p.purse) || 0), 0);

/** A lot of the player's, bare. */
function playerLot(s, player, id = 'lot1') {
    LotBook.of(s).lots[id] = { holder: 'player', holderName: player.name, price: 200, day: 0, built: null };
    if (!player.lotHoldings) player.lotHoldings = [];
    player.lotHoldings.push({ kind: 'lot', q: s.q, r: s.r, id, town: s.name, price: 200 });
    return id;
}

function standAndRun(world, s, player, lotId, days) {
    const b = LotBook.lot(s, lotId).built;
    world.day = b.readyDay;
    const notices = [];
    for (let i = 0; i < days; i++) { world.day++; notices.push(...Lots.processDay(world, player).notices); }
    return { b, notices };
}

describe('what may be built to let, and where', () => {
    it('an apartment block only in a city of stone; a hearth-age town no tenement', () => {
        const { s } = makeWorld('town');
        const ids = Lots.tenementKinds(s).map(k => k.id);
        expect(ids).toEqual(expect.arrayContaining(['rowhouse', 'tenement', 'lodging', 'townhouse']));
        expect(ids).not.toContain('apartments');
        const { s: c } = makeWorld('city');
        expect(Lots.tenementKinds(c).map(k => k.id)).toContain('apartments');
        s.townEra = { history: [['hearth', 0]] };
        expect(Lots.mayBuildTenement(s, 'tenement')).toBe(false);
        expect(Lots.mayBuildTenement({ type: 'village', name: 'V' }, 'lodging')).toBe(false);
    });

    it('a village or a hearth-age town may still raise a cottage to let; the barred kinds come greyed with why', () => {
        const { world, s } = makeWorld('village');
        expect(Lots.tenementKinds(s).map(k => k.id)).toEqual(expect.arrayContaining(['cottage', 'rowhouse']));
        s.townEra = { history: [['hearth', 0]] };
        expect(Lots.tenementKinds(s).map(k => k.id)).toEqual(['cottage']);
        const all = Lots.tenementKinds(s, null, { all: true });
        expect(all.length).toBeGreaterThan(1);
        expect(all.find(k => k.id === 'cottage').blocked).toBeNull();
        expect(all.find(k => k.id === 'tenement').blocked).toMatch(/too small|not come to that age/);
        // (built for real: a free lot bought with it, a household of the town its tenant)
        LotBook.of(s);
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        const res = Lots.buildToLet(player, world, s, 'cottage', { lotId: lot });
        expect(res.success).toBe(true);
        const b = LotBook.lot(s, lot).built;
        expect(b.letBy).toBe('house');
        expect(b.dwelling).toBe('cottage');
        expect(res.text).toMatch(/to let to a household/);
    });
});

describe('building it: the market\'s timber and stone, the town\'s builders', () => {
    it('materials come off the stalls into the town purse, wages into the builders\' purses; no coin made or lost', () => {
        const { world, s } = makeWorld('city');
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        const q = Lots.rentalQuote(s, 'apartments');
        expect(q.matCost).toBeGreaterThan(0);
        expect(q.wages).toBeGreaterThan(0);
        const planks0 = s.market.stock.planks, stone0 = s.market.stock.stone;
        const town0 = s.economy.gold;
        const cal = Townsfolk.get(s.folk, 2), mason = Townsfolk.get(s.folk, 3);
        const coin0 = coinOf(s, player);
        const res = Lots.buildTenementOnLot(player, world, s, lot, 'apartments');
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(5000 - q.total, 2);
        expect(s.market.stock.planks).toBeLessThan(planks0);
        expect(s.market.stock.stone).toBeLessThan(stone0);
        expect(s.economy.gold).toBeGreaterThanOrEqual(town0 + q.matCost - 0.01);
        expect(cal.purse + mason.purse).toBeGreaterThan(20);
        expect(cal.job.hired && cal.job.hired.until).toBeGreaterThan(world.day);
        expect(coinOf(s, player)).toBeCloseTo(coin0, 2);
        const b = LotBook.lot(s, lot).built;
        expect(b.flats).toBe(6);
        expect(b.type).toBe('tenement');
        expect(b.dwelling).toBe('flats');
        expect(b.builders.length).toBeGreaterThan(0);
    });

    it('a market short of timber: it goes up bare and slower, only what was taken paid for', () => {
        const { world, s } = makeWorld('town');
        s.market.stock.planks = 0;
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        const full = Lots.rentalQuote({ ...s, market: { ...s.market, stock: { ...s.market.stock, planks: 300 } } }, 'tenement');
        const q = Lots.rentalQuote(s, 'tenement');
        expect(q.bare).toBe(true);
        expect(q.days).toBeGreaterThan(full.days);
        expect(Lots.buildTenementOnLot(player, world, s, lot, 'tenement').success).toBe(true);
        expect(LotBook.lot(s, lot).built.bare).toBe(1);
    });

    it('from the build menu: a free lot is bought for it when you hold none bare', () => {
        const { world, s } = makeWorld('town');
        LotBook.of(s).known = { lots: [{ id: 'lotA', w: 6, h: 5 }, { id: 'lotB', w: 8, h: 6 }], vacancies: [] };
        const player = { gold: 5000, name: 'Ada' };
        const coin0 = coinOf(s, player);
        const res = Lots.buildToLet(player, world, s, 'lodging');
        expect(res.success).toBe(true);
        expect(res.lotPrice).toBeGreaterThan(0);
        expect(LotBook.lot(s, res.lotId).holder).toBe('player');
        expect(LotBook.lot(s, res.lotId).built.letKind).toBe('lodging');
        expect(player.lotHoldings.some(h => h.id === res.lotId)).toBe(true);
        expect(coinOf(s, player)).toBeCloseTo(coin0, 2);
    });
});

describe('tenants: the town\'s own people, their rent out of their purses', () => {
    it('an apartment block lets its flats to real households; the town houses more', () => {
        const { world, s } = makeWorld('city');
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        Lots.buildTenementOnLot(player, world, s, lot, 'apartments');
        TownHousing.ensure(s);
        s.population = Math.round(TownHousing.capacity(s) * 1.1);
        const cap0 = TownHousing.capacity(s);
        const b = LotBook.lot(s, lot).built;
        expect(TownPoor.countLots(s, b.readyDay)).toBe(1);
        expect(TownHousing.capacity(s)).toBeGreaterThan(cap0);
        const coin0 = coinOf(s, player);
        const gold0 = player.gold;
        const { notices } = standAndRun(world, s, player, lot, 120);
        expect(b.flatTenants.length).toBeGreaterThan(0);
        for (const t of b.flatTenants) {
            expect(t.pid).toBeTruthy();
            const head = Townsfolk.get(s.folk, t.pid);
            expect(head.tenancy && head.tenancy.ref).toBe(lot);
        }
        // (whole households: a family to a flat)
        expect(b.flatTenants.some(t => t.ids.length > 1)).toBe(true);
        expect(notices.some(n => n.title === 'A Flat Let')).toBe(true);
        expect(player.gold).toBeGreaterThan(gold0 - 50);
        expect(coinOf(s, player)).toBeCloseTo(coin0, 1);
        const row = Lots.holdingsView(world, player).find(v => v.ref === lot);
        expect(row.flats).toBe(6);
        expect(row.flatsLet).toBe(b.flatTenants.length);
        expect(row.occupants.length).toBe(b.flatTenants.length);
        expect(row.letKind).toBe('apartments');
        // one put out alone
        const who = row.occupants[0].who;
        const out = Lots.putOutOne(player, world, s.q, s.r, lot, who);
        expect(out.success).toBe(true);
        expect(Townsfolk.get(s.folk, Number(who)).tenancy).toBeFalsy();
    });

    it('a lodging house\'s beds go to lone townsfolk; a townhouse to the best-off household', () => {
        const { world, s } = makeWorld('town');
        const player = { gold: 8000, name: 'Ada' };
        const a = playerLot(s, player, 'lot1');
        const b2 = playerLot(s, player, 'lot2');
        expect(Lots.buildTenementOnLot(player, world, s, a, 'lodging').success).toBe(true);
        expect(Lots.buildTenementOnLot(player, world, s, b2, 'townhouse').success).toBe(true);
        LotBook.lot(s, b2).built.readyDay = LotBook.lot(s, a).built.readyDay;
        standAndRun(world, s, player, a, 90);
        const beds = LotBook.lot(s, a).built;
        expect(beds.lodgers.length).toBeGreaterThan(0);
        for (const t of beds.lodgers) expect((t.ids || [t.pid]).length).toBe(1);
        const th = LotBook.lot(s, b2).built;
        expect(th.tenant && th.tenant.pid).toBe(1);
    });
});

describe('managing it: rent level, upkeep, repair, sale', () => {
    it('a high rent asks more and lets slower; sitting tenants come down to a lowered asking', () => {
        const { world, s } = makeWorld('city');
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        Lots.buildTenementOnLot(player, world, s, lot, 'tenement');
        const b = LotBook.lot(s, lot).built;
        const fair = Lots.unitRent(s, b);
        expect(Lots.setRentLevel(player, world, s.q, s.r, lot, 'high').success).toBe(true);
        expect(Lots.unitRent(s, b)).toBeGreaterThan(fair);
        expect(Lots._takeMult(b)).toBeLessThan(1);
        b.lodgers = [{ name: 'Someone', rent: 50, owed: 0, since: 0 }];
        Lots.setRentLevel(player, world, s.q, s.r, lot, 'low');
        expect(b.lodgers[0].rent).toBeLessThanOrEqual(Lots.unitRent(s, b));
        expect(Lots.unitRent(s, b)).toBeLessThan(fair);
    });

    it('kept up, its upkeep goes to the town\'s craftsmen; neglected, it falls into disrepair and asks less', () => {
        const { world, s } = makeWorld('town');
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        Lots.buildTenementOnLot(player, world, s, lot, 'rowhouse');
        const b = LotBook.lot(s, lot).built;
        const coin0 = coinOf(s, player);
        standAndRun(world, s, player, lot, 65);
        expect(b.upkeepPaid).toBeGreaterThan(0);
        expect(b.cond).toBeGreaterThan(95);
        expect(coinOf(s, player)).toBeCloseTo(coin0, 1);
        const fair = Lots.unitRent(s, b);
        expect(Lots.setUpkeep(player, world, s.q, s.r, lot, false).success).toBe(true);
        b.cond = 41;
        const notices = [];
        for (let i = 0; i < 40; i++) { world.day++; notices.push(...Lots.processDay(world, player).notices); }
        expect(b.cond).toBeLessThan(41);
        expect(notices.some(n => n.title === 'Disrepair')).toBe(true);
        expect(Lots.unitRent(s, b)).toBeLessThan(fair);
        const v0 = Lots.saleValue(world, player.lotHoldings[0]);
        const cost = Lots.repairCost(b);
        expect(cost).toBeGreaterThan(0);
        const coin1 = coinOf(s, player);
        const rep = Lots.repairLet(player, world, s.q, s.r, lot);
        expect(rep.success).toBe(true);
        expect(b.cond).toBe(100);
        expect(coinOf(s, player)).toBeCloseTo(coin1, 2);
        expect(Lots.saleValue(world, player.lotHoldings[0])).toBeGreaterThan(v0);
    });

    it('sold to a real buyer, the flats\' households stay on and pay the new owner', () => {
        const { world, s } = makeWorld('city');
        const player = { gold: 5000, name: 'Ada' };
        const lot = playerLot(s, player);
        Lots.buildTenementOnLot(player, world, s, lot, 'apartments');
        standAndRun(world, s, player, lot, 120);
        const b = LotBook.lot(s, lot).built;
        const n = b.flatTenants.length;
        expect(n).toBeGreaterThan(0);
        const sold = Lots.sellLot(player, world, s.q, s.r, lot);
        expect(sold.success).toBe(true);
        const rec = LotBook.lot(s, lot);
        expect(rec.holder).not.toBe('player');
        expect(rec.built.flatTenants.length).toBe(n);
        const head = Townsfolk.get(s.folk, rec.built.flatTenants[0].pid);
        expect(head.tenancy.by).not.toBe('player');
        const coin0 = coinOf(s, player) + (rec.owner && rec.owner.kind === 'folk' ? 0 : 0);
        for (let i = 0; i < 10; i++) { world.day++; Lots._ownedDay(world, player, world.day, []); }
        expect(rec.built.flatTenants.some(t => t.paidDay != null && t.paidDay > b.readyDay + 120)).toBe(true);
        expect(coinOf(s, player)).toBeCloseTo(coin0, 1);
    });
});

describe('the panels: the build menu\'s To Let tab, the Lots panel', () => {
    it('build to let from the property build menu in a real town, then manage it on the Lots panel', async () => {
        const { newGame } = await import('./playtest/harness.js');
        const { ActionMenu } = await import('../ui/actionMenu.js');
        const { Ledger } = await import('../systems/ledger.js');
        const game = newGame(5150);
        const { world, player } = game;
        player.gold = 50000;
        const view = world.getSettlementViews().find(v => ['town', 'city', 'capital'].includes(v.type) && Lots.mayBuildTenement(world.getTile(v.q, v.r).settlement, 'lodging'));
        expect(view, 'a town').toBeTruthy();
        const tile = world.getTile(view.q, view.r);
        player.q = tile.q; player.r = tile.r;
        const rec = { panels: [], notices: [] };
        game.ui = new Proxy({
            showCustomPanel: (title, html) => rec.panels.push({ title: String(title), html: String(html) }),
            showNotification: (title, msg, type) => rec.notices.push({ title: String(title), msg: String(msg), type }),
        }, { get(t, prop) { if (prop in t) return t[prop]; if (typeof prop === 'symbol') return undefined; return () => {}; } });
        ActionMenu.showBuildPropertyMenu(game, tile);
        const menu = rec.panels[rec.panels.length - 1].html;
        expect(menu).toContain('data-cat="letting"');
        expect(menu).toContain("buildToLet('lodging')");
        globalThis.window.buildToLet('lodging');
        const h = (player.lotHoldings || []).find(x => x.kind === 'lot');
        expect(h, JSON.stringify(rec.notices.slice(-2))).toBeTruthy();
        const b = LotBook.lot(tile.settlement, h.id).built;
        expect(b.letKind).toBe('lodging');
        const today = Ledger.today(player);
        expect(today.income.townLand || 0).toBeLessThan(0); // a capital outlay, netted
        // the Lots panel: rent level, upkeep, the lodgers
        const lots = rec.panels[rec.panels.length - 1];
        expect(lots.html).toContain('level:high');
        expect(lots.html).toContain('upkeep:off');
        ActionMenu.townLotsAct(game, 'level:high', h.q, h.r, h.id);
        expect(b.rentLevel).toBe('high');
        ActionMenu.townLotsAct(game, 'upkeep:off', h.q, h.r, h.id);
        expect(b.upkeep).toBe(false);
    });
});
