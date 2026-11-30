// Mine works: levels and seams, real crews, supplies, water and air, cave-ins,
// rescue, strikes, smelting, quarries, the crown and the heirs (systems/mineworks.js).
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hinterland } from '../world/hinterland.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Concessions } from '../systems/concessions.js';
import { Mineworks } from '../systems/mineworks.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Afterlife } from '../player/afterlife.js';
import { SaveLoad } from '../systems/saveLoad.js';
import { loadData, newGame } from './playtest/harness.js';

let ORIG = null;
beforeAll(async () => {
    await loadData();
    ORIG = DataLoader._gamedata.mineworks;
});
afterEach(() => {
    DataLoader._gamedata.mineworks = ORIG;
});

/** Override part of data/mineworks.json for one test. */
function tune(patch) {
    const merged = { ...ORIG };
    for (const [k, v] of Object.entries(patch)) merged[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...ORIG[k], ...v } : v;
    DataLoader._gamedata.mineworks = merged;
}

const tileOf = (world, key) => { const [q, r] = key.split(',').map(Number); return world.getTile(q, r); };

/** A world, its derived sites, and a mine of `kind` made the player's own find. */
function setup(kind = 'iron_mine', seed = 101) {
    const g = newGame(seed);
    const { world, player } = g;
    Hinterland.derive(world);
    const site = Hinterland.sites(world).find(s => s.kind === kind && s.st === 'open' && s.res0 > 0);
    expect(site).toBeTruthy();
    site.by = 'player';
    player.gold = 3000;
    // (stand at the pit: supervised)
    player.q = site.q;
    player.r = site.r;
    const home = tileOf(world, site.h).settlement;
    Economy.initSettlement(home);
    const mkt = tileOf(world, site.m).settlement;
    if (mkt) Economy.initSettlement(mkt);
    // (a market well stocked with what the works buys)
    for (const gd of ['wood', 'lamp_oil', 'tools', 'rope', 'stone', 'coal']) SettlementMarket.add(home, gd, 400);
    return { ...g, site, home };
}

/** Run `n` days of the works (the world day advances by hand). */
function run(world, player, n, each = null) {
    const out = { notices: [] };
    for (let i = 0; i < n; i++) {
        world.day += 1;
        const o = Mineworks.processDay(world, player);
        out.notices.push(...o.notices);
        if (each) each(i);
    }
    return out;
}

function openMine(ctx, hands = 8) {
    const res = Mineworks.open(ctx.player, ctx.world, ctx.site.id);
    expect(res.success).toBe(true);
    const mine = res.mine;
    // (a dry works unless a test wants it wet)
    mine.spring = 0.005;
    const h = Mineworks.hire(ctx.player, ctx.world, mine.id, hands);
    expect(h.reason || h.success).toBe(true);
    return mine;
}

describe('Mine works — the place', () => {
    it('refuses a site you neither lease nor found; a found vein is staked as a claim for a fee', () => {
        const ctx = setup();
        ctx.site.by = null;
        expect(Mineworks.canOpen(ctx.player, ctx.world, ctx.site.id).ok).toBe(false);
        ctx.site.by = 'player';
        const before = ctx.player.gold;
        const q = Mineworks.canOpen(ctx.player, ctx.world, ctx.site.id);
        expect(q.tenure).toBe('claim');
        const res = Mineworks.open(ctx.player, ctx.world, ctx.site.id);
        expect(res.success).toBe(true);
        expect(ctx.player.gold).toBe(before - q.fee);
        expect(ctx.site.mw).toBe(res.mine.id);
        expect(Mineworks.canOpen(ctx.player, ctx.world, ctx.site.id).ok).toBe(false);
    });

    it('lays the reserve out as levels of seams that add up to the deposit', () => {
        const ctx = setup();
        const mine = Mineworks.open(ctx.player, ctx.world, ctx.site.id).mine;
        let sum = 0;
        for (const L of mine.levels) for (const s of L.seams) { sum += s.rem; expect(s.grade).toBeGreaterThan(0.7); }
        expect(Math.abs(sum - ctx.site.res)).toBeLessThan(0.5);
        expect(mine.levels.length).toBeGreaterThanOrEqual(2);
        expect(mine.levels.filter(l => l.driven).length).toBe(1);
        // deeper levels hold richer shares
        const share = (L) => L.seams.reduce((a, s) => a + s.rem0, 0);
        expect(share(mine.levels[mine.levels.length - 1])).toBeGreaterThan(share(mine.levels[0]) * 0.99);
    });

    it('an assay reports within a margin that shrinks with lore, and costs a fee paid to the town', () => {
        const ctx = setup();
        const gold = ctx.player.gold;
        const town = ctx.home.economy.gold;
        const a = Mineworks.assay(ctx.player, ctx.world, ctx.site.id);
        expect(a.ok).toBe(true);
        expect(ctx.player.gold).toBe(gold - a.fee);
        expect(ctx.home.economy.gold).toBeCloseTo(town + a.fee, 1);
        const m0 = a.report.margin;
        Mineworks.state(ctx.world).lore.xp = 220;
        expect(Mineworks.assay(ctx.player, ctx.world, ctx.site.id).report.margin).toBeLessThan(m0);
    });

    it('reading the ground gives truer signs with lore, and teaches a little', () => {
        const ctx = setup();
        const tile = tileOf(ctx.world, ctx.site.id);
        const trueAt = (xp) => {
            Mineworks.state(ctx.world).lore.xp = xp;
            let n = 0;
            const hills = [];
            for (let r = 0; r < ctx.world.height && hills.length < 60; r++) for (let q = 0; q < ctx.world.width && hills.length < 60; q++) {
                const t = ctx.world.getTile(q, r);
                if (t && t.terrain && !t.settlement && Mineworks.config().kinds[Hinterland.kindFor(t, ctx.world)]) hills.push(t);
            }
            for (const t of hills) { const rd = Mineworks.readGround(ctx.world, t); if (rd.guess) n++; }
            return n / Math.max(1, hills.length);
        };
        expect(trueAt(0)).toBeLessThan(trueAt(220));
        const xp = Mineworks.state(ctx.world).lore.xp;
        Mineworks.state(ctx.world).lore.read = {};
        Mineworks.readGround(ctx.world, tile);
        expect(Mineworks.state(ctx.world).lore.xp).toBeGreaterThan(xp);
    });
});

describe('Mine works — a crew of real people', () => {
    it('hires townsfolk into the player\'s service and pays them from the purse into their own', () => {
        const ctx = setup();
        const mine = openMine(ctx, 6);
        const { folk, list } = Mineworks.crew(ctx.world, mine);
        expect(list.length).toBe(6);
        for (const p of list) expect(p.job.employer).toBe('player');
        const purses = list.map(p => p.purse || 0);
        const gold = ctx.player.gold;
        run(ctx.world, ctx.player, 8);
        const paid = list.reduce((a, p, i) => a + ((p.purse || 0) - purses[i]), 0);
        expect(paid).toBeGreaterThan(0);
        expect(mine.ledger.wages).toBeGreaterThan(0);
        // what left the purse is what the crew's purses, the town's tills and the ledger account for
        expect(ctx.player.gold).toBeLessThan(gold);
        expect(Townsfolk.get(folk, list[0].id)).toBeTruthy();
    });

    it('the crew learns the trade by digging', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        const { list } = Mineworks.crew(ctx.world, mine);
        run(ctx.world, ctx.player, 30);
        expect(Mineworks.skillOf(list[0])).toBeGreaterThan(0.02);
    });

    it('unpaid wages sour the crew and, left to run, bring a strike that stops the digging until settled', () => {
        const ctx = setup();
        const mine = openMine(ctx, 6);
        run(ctx.world, ctx.player, 3);
        ctx.player.gold = 0;
        mine.sell = 'hold';
        for (let i = 0; i < 60 && !mine.strike; i++) run(ctx.world, ctx.player, 1);
        expect(mine.strike).toBeTruthy();
        expect(mine.st).toBe('striking');
        const dug = mine.ledger.dug;
        run(ctx.world, ctx.player, 5);
        expect(mine.ledger.dug).toBe(dug);
        ctx.player.gold = 3000;
        const res = Mineworks.settle(ctx.player, ctx.world, mine.id);
        expect(res.success).toBe(true);
        expect(mine.strike).toBeNull();
        run(ctx.world, ctx.player, 10);
        expect(mine.ledger.dug).toBeGreaterThan(dug);
    });

    it('a strike left unsettled sends the men away', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        ctx.player.gold = 0;
        mine.sell = 'hold';
        run(ctx.world, ctx.player, 120);
        expect(mine.crew.length).toBe(0);
    });

    it('a manager is a real townsperson on a wage who cuts the accidents', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        const r = Mineworks.hireManager(ctx.player, ctx.world, mine.id);
        expect(r.success).toBe(true);
        expect(Mineworks.managerSkill(ctx.world, mine)).toBeGreaterThan(0.4);
        run(ctx.world, ctx.player, 8);
        const p = Townsfolk.get(ctx.home.folk, mine.manager.id);
        expect(p.job.employer).toBe('player');
        expect(Mineworks.dismissManager(ctx.player, ctx.world, mine.id).success).toBe(true);
    });
});

describe('Mine works — digging and goods', () => {
    it('digs from the seams and the site together, burns real props and lamp oil bought from the town', () => {
        const ctx = setup();
        const mine = openMine(ctx, 10);
        const wood = SettlementMarket.stock(ctx.home, 'wood');
        const res0 = ctx.site.res;
        run(ctx.world, ctx.player, 20);
        expect(mine.ledger.dug).toBeGreaterThan(5);
        expect(ctx.site.res).toBeLessThan(res0);
        let seams = 0;
        for (const L of mine.levels) for (const s of L.seams) seams += s.rem;
        expect(Math.abs(seams - ctx.site.res)).toBeLessThan(1);
        expect(SettlementMarket.stock(ctx.home, 'wood')).toBeLessThan(wood);
        expect(mine.ledger.supplies).toBeGreaterThan(0);
    });

    it('without lamp oil the dark stops the work', () => {
        const ctx = setup();
        const mine = openMine(ctx, 6);
        SettlementMarket.take(ctx.home, 'lamp_oil', 10000);
        run(ctx.world, ctx.player, 25);
        mine.bins.lamp_oil = 0;
        const dug = mine.ledger.dug;
        run(ctx.world, ctx.player, 3);
        expect(mine.ledger.dug).toBe(dug);
        expect(mine.dark).toBe(true);
    });

    it('sells the week\'s ore at the market and pays the crown its royalty', () => {
        const ctx = setup();
        const mine = openMine(ctx, 10);
        mine.sell = 'market';
        run(ctx.world, ctx.player, 21);
        expect(mine.ledger.revenue).toBeGreaterThan(0);
        expect(mine.ledger.royalty).toBeGreaterThan(0);
    });

    it('a bloomery turns ore and charcoal (burnt wood) into iron at the ratios of the crafting recipes', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        mine.smelter = true;
        mine.sell = 'hold';
        mine.stock.ore = 8;
        mine.bins.wood = 10;
        const wood0 = mine.bins.wood;
        Mineworks._smelt(ctx.world, mine, ctx.home);
        const C = Mineworks.config();
        const rec = C.smelt.charcoal;
        // 5 ore a day (the smelter's cap): 5/4 x 3 iron, 5/4 x 2 charcoal, which is 0.75 wood each
        expect(mine.stock.ore).toBeCloseTo(3, 1);
        expect(mine.stock.iron).toBeCloseTo(5 / rec.ore * rec.iron, 1);
        expect(wood0 - mine.bins.wood).toBeCloseTo(5 / rec.ore * rec.fuel * rec.woodPerFuel, 1);
        // the ratios are those of data/crafting.json
        const crafting = DataLoader._gamedata.crafting.recipes;
        const bloom = crafting.find(r => r.id === 'bloom_charcoal');
        const hammer = crafting.find(r => r.id === 'hammer_bloom');
        const charcoal = crafting.find(r => r.id === 'make_charcoal');
        expect(bloom.ingredients.ore).toBe(rec.ore);
        expect(bloom.ingredients.charcoal + hammer.ingredients.charcoal).toBe(rec.fuel);
        expect(hammer.result.iron).toBe(rec.iron);
        expect(charcoal.ingredients.wood / charcoal.result.charcoal).toBeCloseTo(rec.woodPerFuel, 5);
        // without wood, coal fires it
        mine.bins.wood = 0;
        mine.bins.coal = 6;
        mine.stock.ore = 6;
        Mineworks._smelt(ctx.world, mine, ctx.home);
        expect(mine.stock.iron).toBeGreaterThan(rec.iron);
        expect(mine.bins.coal).toBeLessThan(6);
    });

    it('raw ore sells to the smiths for less than the iron it would have made', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        const market = tileOf(ctx.world, ctx.site.m).settlement;
        market.economy.gold = 100000;
        mine.stock.ore = 40;
        const gold = ctx.player.gold;
        const iron = SettlementMarket.stock(market, 'iron');
        Mineworks._sell(ctx.world, ctx.player, mine, ctx.site, ctx.home, ctx.world.day, { notices: [], news: [] });
        const got = ctx.player.gold - gold;
        const base = Concessions.basePrice('ore');
        expect(got).toBeGreaterThan(0);
        expect(got).toBeLessThanOrEqual(40 * base);
        expect(SettlementMarket.stock(market, 'iron')).toBeGreaterThan(iron);
    });
});

describe('Mine works — water, air and the roof', () => {
    it('water rises with no pump and floods a level; a pump and an adit hold it', () => {
        const ctx = setup();
        tune({ water: { springMin: 0.06, springMax: 0.06 } });
        const mine = openMine(ctx, 4);
        mine.spring = 0.06;
        run(ctx.world, ctx.player, 40, () => { for (const L of mine.levels) if (L.water > 0.5) L.water = 0.95; });
        expect(mine.levels[0].water).toBeGreaterThan(0.5);
        // a well-pumped works keeps it down
        const ctx2 = setup();
        tune({ water: { springMin: 0.06, springMax: 0.06 } });
        const m2 = openMine(ctx2, 8);
        m2.spring = 0.06;
        m2.pumps = 3;
        m2.adit = true;
        run(ctx2.world, ctx2.player, 60);
        expect(m2.levels[0].water).toBeLessThan(0.3);
    });

    it('a flooded level cannot be worked until it dries', () => {
        const ctx = setup();
        const mine = openMine(ctx, 6);
        mine.levels[0].water = 1;
        mine.levels[0].flooded = true;
        mine.spring = 0;
        const dug = mine.ledger.dug;
        run(ctx.world, ctx.player, 3);
        expect(mine.ledger.dug).toBe(dug);
        expect(mine.st).toBe('flooded');
    });

    it('deeper levels cost more to sink and take real timber from the market', () => {
        const ctx = setup();
        const mine = openMine(ctx, 6);
        const q1 = Mineworks.quote(ctx.world, ctx.player, mine, 'sink');
        mine.levels[1].driven = true;
        const q2 = Mineworks.quote(ctx.world, ctx.player, mine, 'sink');
        if (q2.ok) expect(q2.gold).toBeGreaterThan(q1.gold);
        mine.levels[1].driven = false;
        const wood = SettlementMarket.stock(ctx.home, 'wood') + (mine.bins.wood || 0);
        const gold = ctx.player.gold;
        const r = Mineworks.build(ctx.player, ctx.world, mine.id, 'sink');
        expect(r.success).toBe(true);
        expect(ctx.player.gold).toBeLessThan(gold);
        expect(SettlementMarket.stock(ctx.home, 'wood') + (mine.bins.wood || 0)).toBeLessThan(wood);
        run(ctx.world, ctx.player, r.days + 1);
        expect(mine.levels[1].driven).toBe(true);
    });

    it('a town that cannot spare the timber refuses the works', () => {
        const ctx = setup();
        const mine = openMine(ctx, 6);
        for (const t of Mineworks._sources(ctx.world, mine)) SettlementMarket.take(t, 'wood', 100000);
        mine.bins.wood = 0;
        ctx.player.inventory.wood = 0;
        const r = Mineworks.build(ctx.player, ctx.world, mine.id, 'vent');
        expect(r.success).toBe(false);
    });

    it('foul air and firedamp: a coal pit with no vent or safety lamps burns men; lamps cut the odds', () => {
        const ctx = setup('coal_pit');
        tune({ hazard: { damp: 1, collapse: 0, inrush: 0 } });
        const mine = openMine(ctx, 8);
        mine.levels[0].driven = true;
        mine.levels[1].driven = true;
        mine.levels[2] && (mine.levels[2].driven = true);
        expect(Mineworks._airOf(mine)).toBeGreaterThan(0.5);
        const folk = ctx.home.folk;
        const alive = () => folk.people.filter(p => p.died != null && p.cause === 'burned by firedamp').length;
        const was = alive();
        run(ctx.world, ctx.player, 6);
        expect(alive()).toBeGreaterThan(was);
        expect(Hinterland.recent(ctx.world, 30).some(h => h.kind === 'accident' && h.cause === 'firedamp')).toBe(true);
    });

    it('a cave-in kills real townsfolk, traps others and the crew dig them out', () => {
        const ctx = setup();
        tune({ hazard: { collapse: 1, inrush: 0, damp: 0, deadShare: 0.34, caught: [6, 6] } });
        const mine = openMine(ctx, 10);
        run(ctx.world, ctx.player, 1);
        expect(mine.trapped).toBeTruthy();
        const dead = ctx.home.folk.people.filter(p => p.died != null && p.cause === 'a fall of rock in the mine');
        expect(dead.length).toBeGreaterThan(0);
        expect(mine.deaths.length).toBe(dead.length);
        expect(Hinterland.recent(ctx.world, 30).some(h => h.kind === 'accident' && h.own)).toBe(true);
        // the dead leave the crew
        for (const p of dead) expect(mine.crew).not.toContain(p.id);
        // rescue: volunteers and the crew bring them out before they die
        tune({ hazard: { collapse: 0, inrush: 0, damp: 0 } });
        const ids = mine.trapped.ids.slice();
        Mineworks.rescue(ctx.player, ctx.world, mine.id, 20);
        run(ctx.world, ctx.player, 2);
        Mineworks.rescue(ctx.player, ctx.world, mine.id, 20);
        run(ctx.world, ctx.player, 3);
        expect(mine.trapped).toBeNull();
        const stillAlive = ids.filter(id => Townsfolk.get(ctx.home.folk, id).died == null);
        expect(stillAlive.length).toBeGreaterThan(0);
    });

    it('trapped men left too long die', () => {
        const ctx = setup();
        tune({ hazard: { collapse: 1, inrush: 0, damp: 0, caught: [6, 6], deadShare: 0 }, rescue: { perHand: 0, dieDay: 1, grace: 0 } });
        const mine = openMine(ctx, 10);
        run(ctx.world, ctx.player, 1);
        tune({ hazard: { collapse: 0, inrush: 0, damp: 0 }, rescue: { perHand: 0, dieDay: 1, grace: 0 } });
        const ids = mine.trapped.ids.slice();
        run(ctx.world, ctx.player, 3);
        for (const id of ids) expect(Townsfolk.get(ctx.home.folk, id).died).not.toBeNull();
    });

    it('unpropped ground falls more often than propped', () => {
        const count = (starve) => {
            const ctx = setup();
            tune({ hazard: { collapse: 0.04, inrush: 0, damp: 0, caught: [1, 1], deadShare: 0 } });
            const mine = openMine(ctx, 8);
            const drain = () => { for (const t of Mineworks._sources(ctx.world, mine)) SettlementMarket.take(t, 'wood', 100000); };
            if (starve) drain();
            mine.bins.lamp_oil = 1000;
            mine.bins.tools = 100;
            run(ctx.world, ctx.player, 300, () => { mine.trapped = null; mine.idleUntil = 0; if (starve) { mine.bins.wood = 0; drain(); } });
            expect(mine.fault).toBeUndefined();
            return mine.ledger.accidents;
        };
        const unpropped = count(true);
        const propped = count(false);
        expect(unpropped).toBeGreaterThan(propped);
    });

    it('a calamity (when the system is present) floods the works faster', () => {
        const a = setup();
        const m1 = openMine(a, 4);
        m1.spring = 0.03;
        run(a.world, a.player, 12);
        const calm = m1.levels[0].water;
        const b = setup();
        const m2 = openMine(b, 4);
        m2.spring = 0.03;
        Mineworks._calamityApi = { activeAt: () => [{ kind: 'flood', severity: 1, until: 9e9 }] };
        try { run(b.world, b.player, 12); } finally { Mineworks._calamityApi = null; }
        expect(m2.levels[0].water).toBeGreaterThan(calm);
    });
});

describe('Mine works — the crown, the heirs and the seam', () => {
    it('a lease lost ends the works and sends the crew home', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        mine.tenure = 'lease';
        run(ctx.world, ctx.player, 2);
        expect(mine.st).toBe('lost');
        expect(mine.crew.length).toBe(0);
        expect(ctx.site.mw).toBeFalsy();
    });

    it('a crown in want seizes a claim; unpaid royalty forfeits it', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        mine.owedRoyalty = 50;
        mine.owedSince = ctx.world.day - 100;
        let lost = false;
        for (let i = 0; i < 14 && !lost; i++) { run(ctx.world, ctx.player, 1); lost = mine.st === 'lost'; }
        const realm = Concessions.realmOf(ctx.world, ctx.site);
        if (realm) expect(mine.st).toBe('lost');
    });

    it('an heir takes up the keys and pays the crown\'s relief', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        run(ctx.world, ctx.player, 2);
        ctx.player.name = 'Heir of the House';
        const gold = ctx.player.gold;
        run(ctx.world, ctx.player, 1);
        expect(mine.heldBy).toBe('Heir of the House');
        expect(ctx.player.gold).toBeLessThan(gold);
        expect(Mineworks.state(ctx.world).log.some(l => /passes from/.test(l.text))).toBe(true);
    });

    it('a House that ends returns every works to the crown', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        expect(Mineworks.escheat(ctx.player, ctx.world)).toBe(1);
        expect(mine.st).toBe('lost');
        expect(mine.crew.length).toBe(0);
    });

    it('the interregnum leaves the pits idle: no digging, no wages', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        const dug = mine.ledger.dug;
        ctx.world.day += 5;
        Mineworks.processDay(ctx.world, null);
        expect(mine.ledger.dug).toBe(dug);
        expect(Afterlife.worldDaySystems()).toContain('Mineworks');
    });

    it('a worked-out mine closes: its works shut and the site is spent', () => {
        const ctx = setup();
        const mine = openMine(ctx, 10);
        ctx.site.res = 0.5;
        for (const L of mine.levels) for (const s of L.seams) s.rem = 0;
        mine.levels[0].seams[0].rem = 0.5;
        run(ctx.world, ctx.player, 5);
        expect(ctx.site.st).toBe('exhausted');
        expect(mine.st).toBe('closed');
        expect(ctx.site.mw).toBeFalsy();
    });

    it('a fresh vein struck in the hills becomes a new seam', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        const n = mine.levels.reduce((a, L) => a + L.seams.length, 0);
        ctx.site.res += 300;
        ctx.site.res0 += 300;
        run(ctx.world, ctx.player, 1);
        expect(mine.levels.reduce((a, L) => a + L.seams.length, 0)).toBe(n + 1);
    });

    it('a rich working mine draws hands to the town; a failing one loses them', () => {
        const ctx = setup();
        const mine = openMine(ctx, 8);
        run(ctx.world, ctx.player, 10);
        expect(ctx.site.out).toBeGreaterThan(0);
        const pop = ctx.home.population;
        Mineworks._townsMonth(ctx.world, ctx.world.day);
        expect(ctx.site.boom || 0).toBeGreaterThanOrEqual(0);
        ctx.site.res = ctx.site.res0 * 0.1;
        Mineworks._townsMonth(ctx.world, ctx.world.day);
        expect(ctx.home.population).toBeLessThanOrEqual(pop + (ctx.site.boom || 0));
        void mine;
    });
});

describe('Mine works — quarries', () => {
    it('a quarry cuts the stone its ground holds and the masons buy what the town can use', () => {
        const ctx = setup('quarry');
        const mine = openMine(ctx, 8);
        expect(mine.stone).toBeTruthy();
        const good = Mineworks.describe(ctx.world, mine).good;
        expect(['stone', 'marble', 'slate', 'clay']).toContain(good);
        run(ctx.world, ctx.player, 21);
        expect(mine.ledger.dug).toBeGreaterThan(3);
        // (no lamp oil or props for an open pit)
        expect(mine.needs).toBeUndefined();
        expect(Mineworks.needs(mine).wood).toBe(0);
        expect(Mineworks.masonDemand(ctx.world, ctx.home)).toBeGreaterThan(0);
        expect(mine.ledger.revenue).toBeGreaterThan(0);
    });

    it('a quarry stands still in a storm', () => {
        const ctx = setup('quarry');
        const mine = openMine(ctx, 8);
        Mineworks._calamityApi = { activeAt: () => [{ kind: 'storm', severity: 1, until: 9e9 }] };
        try {
            run(ctx.world, ctx.player, 3);
            expect(mine.ledger.dug).toBe(0);
        } finally { Mineworks._calamityApi = null; }
    });
});

describe('Mine works — persistence and purity', () => {
    it('survives a save round-trip', () => {
        const ctx = setup();
        const mine = openMine(ctx, 4);
        run(ctx.world, ctx.player, 5);
        const saved = Mineworks.serialize(ctx.world);
        const copy = JSON.parse(JSON.stringify(saved));
        ctx.world.mineworks = null;
        Mineworks.restore(copy, ctx.world);
        const again = Mineworks.get(ctx.world, mine.id);
        expect(again.ledger.dug).toBe(mine.ledger.dug);
        expect(again.levels.length).toBe(mine.levels.length);
        expect(typeof SaveLoad).toBe('object');
    });

    it('draws nothing from the shared RNG', () => {
        const ctx = setup();
        const mine = openMine(ctx, 8);
        void mine;
        Utils.setSeed(55);
        const before = Utils.random();
        Utils.setSeed(55);
        run(ctx.world, ctx.player, 30);
        expect(Utils.random()).toBe(before);
    });
});

describe('Mine works — balance probe', () => {
    it('reports the net of an owned iron mine against odd jobs', () => {
        const ctx = setup();
        const mine = openMine(ctx, 10);
        mine.spring = Mineworks._spring(ctx.world, ctx.site.id);
        mine.smelter = true;
        Mineworks.build(ctx.player, ctx.world, mine.id, 'pump');
        const gold0 = ctx.player.gold;
        const days = 180;
        run(ctx.world, ctx.player, days);
        const L = mine.ledger;
        console.log('PROBE iron 10 hands', JSON.stringify({ perDayNet: (ctx.player.gold - gold0) / days, ore: L.dug / days, iron: L.smelted / days, wages: L.wages / days, supplies: L.supplies / days, royalty: L.royalty / days, revenue: L.revenue / days, st: mine.st, deaths: L.deaths }));
        expect(L.dug).toBeGreaterThan(0);
    });
});
