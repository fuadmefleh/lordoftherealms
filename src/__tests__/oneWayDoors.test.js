// One-way doors closed: states the player could get into but never out of.
//   - a pet kept at a house that is sold comes back (or to another home);
//   - a protégé can be let go (at a cost in regard), freeing the place;
//   - hired work can be called off (part refund) or a finished job sent for;
//   - a trading company can be wound up (posts closed, capital paid out).
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { AnimalCompanions } from '../systems/animalCompanions.js';
import { Bonds } from '../systems/bonds.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { PracticeSkills } from '../systems/practiceSkills.js';
import { Commissions } from '../systems/commissions.js';
import { MerchantHouses } from '../systems/merchantHouses.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Trading } from '../player/playerEconomy.js';
import { Player } from '../player/player.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
    if (!DataLoader._gamedata) { DataLoader.clearCache(); await DataLoader.initializeAll(); }
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function smallWorld() {
    const tiles = new Map();
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'grassland', passable: true }, settlement: null });
        return tiles.get(k);
    };
    at(5, 6).settlement = { name: 'Hornby', type: 'town', population: 3000, q: 5, r: 6, kingdom: 'k1', economy: { gold: 1000 } };
    return { day: 100, season: 'Spring', generationParams: { seed: 77 }, getTile: (q, r) => at(q, r) };
}

describe('a pet kept at a house that is sold', () => {
    it('comes back to you when you have no other home, with a notice', () => {
        const world = smallWorld();
        const p = new Player();
        p.q = 5; p.r = 6; p.gold = 100; p.inventory = {};
        p.houses = [{ q: 5, r: 6, typeId: 'cottage' }];
        const dog = AnimalCompanions.acquire(world, p, 'dog', { ageDays: 400 });
        AnimalCompanions.keepAt(p, dog.id, 'house:5,6');
        expect(AnimalCompanions.keptAtHome(p, 'house:5,6').map(a => a.id)).toEqual([dog.id]);
        // still yours: it stays
        AnimalCompanions.processDay(world, p, {});
        expect(dog.keptAt).toBe('house:5,6');
        // sold
        p.houses = [];
        const out = AnimalCompanions.processDay(world, p, { larder: () => null });
        expect(dog.keptAt).toBeNull();
        expect(out.notices.some(n => n.title === 'Back With You')).toBe(true);
    });

    it('goes to your nearest home still standing', () => {
        const world = smallWorld();
        const p = new Player();
        p.q = 5; p.r = 6; p.gold = 100; p.inventory = {};
        p.houses = [{ q: 5, r: 6 }, { q: 40, r: 40 }, { q: 8, r: 6 }];
        const cat = AnimalCompanions.acquire(world, p, 'cat', { ageDays: 400 });
        AnimalCompanions.keepAt(p, cat.id, 'house:5,6');
        p.houses = p.houses.filter(h => h.q !== 5);
        const out = AnimalCompanions.processDay(world, p, { larder: () => null });
        expect(cat.keptAt).toBe('house:8,6');
        expect(out.notices.some(n => n.title === 'A New Home')).toBe(true);
    });
});

describe('letting a protégé go', () => {
    it('frees the place, leaves a memory with their family and costs a little standing', () => {
        const g = newGame(777);
        const views = g.world.getSettlementViews();
        const sv = views.find(v => v.type === 'town') || views[0];
        const tile = g.world.getTile(sv.q, sv.r);
        g.player.q = tile.q; g.player.r = tile.r; g.player.gold = 500; g.player.bonds = null;
        const s = tile.settlement;
        if (!s.folk) Townsfolk.seed(s, g.world);
        const Y = Townsfolk.config().daysPerYear;
        const p = s.folk.people.find(x => x.died == null && !x.away);
        p.born = g.world.day - 12 * Y;
        PracticeSkills.setLevel(g.player, 'blades', 5);
        const c = Bonds.protegeCandidates(g.player, g.world).find(x => x.p === p);
        expect(c).toBeTruthy();
        expect(Bonds.takeProtege(g.player, g.world, c.uid).success).toBe(true);
        expect(p.protegeOf).toBeTruthy();
        const kid = s.kingdom != null ? s.kingdom : g.player.allegiance;
        if (!g.player.reputation) g.player.reputation = {};
        if (kid != null) g.player.reputation[kid] = 10;
        const res = Bonds.releaseProtege(g.player, g.world, c.uid);
        expect(res.success).toBe(true);
        expect(Bonds.state(g.player).proteges.filter(x => !x.grown)).toHaveLength(0);
        expect(p.protegeOf).toBeUndefined();
        if (kid != null) expect(g.player.reputation[kid]).toBeLessThan(10);
        // nothing to let go twice
        expect(Bonds.releaseProtege(g.player, g.world, c.uid).success).toBe(false);
    }, 120000);
});

describe('hired work', () => {
    function atTown() {
        const game = newGame(4242, { terrainGen: 3 });
        const { world, player } = game;
        const sv = world.getSettlementViews().find(x => x.type === 'town') || world.getSettlementViews()[0];
        player.q = sv.q; player.r = sv.r;
        const live = world.getTile(sv.q, sv.r).settlement;
        SettlementMarket.ensure(live);
        return { ...game, s: live };
    }

    it('called off half way: part of the fee back from the town purse, the made part and the unworked goods wait', () => {
        const { world, player, s } = atTown();
        const offer = Commissions.offer(world, s, 'trade:bakery');
        const runs = offer.perDay * 5;
        player.inventory.flour = runs;
        player.gold = 10000;
        const res = Commissions.commission(player, world, 'trade:bakery', runs, 'fee');
        expect(res.success).toBe(true);
        const job = res.job;
        const span = job.readyDay - world.day;
        expect(span).toBeGreaterThan(1);
        world.day += Math.floor(span / 2);
        const q = Commissions.cancelQuote(player, world, job);
        expect(q.progress).toBeGreaterThan(0);
        expect(q.progress).toBeLessThan(1);
        expect(q.refund).toBeGreaterThan(0);
        expect(q.refund).toBeLessThan(job.fee);
        const gold0 = player.gold, town0 = s.economy ? s.economy.gold : 0;
        const c = Commissions.cancel(player, world, job.id);
        expect(c.success).toBe(true);
        expect(player.gold).toBe(gold0 + q.refund);
        if (s.economy) expect(s.economy.gold).toBeCloseTo(town0 - q.refund, 5);
        // it waits, ready, in that town
        expect(Commissions.isReady(job, world)).toBe(true);
        player.inventory.flour = 0;
        const got = Commissions.collect(player, world);
        expect(got.success).toBe(true);
        expect(player.inventory.flour || 0).toBeGreaterThan(0);
        expect(player.inventory.bread || 0).toBeGreaterThan(0);
        // (what the pack could not hold still waits)
        if (!got.full) expect(Commissions.pending(player)).toHaveLength(0);
    });

    it('a finished job can be sent after you: carriage paid to the town, it arrives in your packs', () => {
        const { world, player, s } = atTown();
        player.inventory.grain = 10;
        player.gold = 500;
        const res = Commissions.commission(player, world, 'trade:mill', 10, 'fee');
        expect(res.success).toBe(true);
        expect(Commissions.send(player, world, res.job.id).success).toBe(false); // (you are here: collect it)
        // walk away some distance
        player.q = (player.q + 12) % world.width;
        const sq = Commissions.sendQuote(player, world, res.job);
        expect(sq.cost).toBeGreaterThan(0);
        expect(sq.days).toBeGreaterThanOrEqual(1);
        const gold0 = player.gold, town0 = s.economy ? s.economy.gold : 0;
        const sent = Commissions.send(player, world, res.job.id);
        expect(sent.success).toBe(true);
        expect(player.gold).toBe(gold0 - sq.cost);
        if (s.economy) expect(s.economy.gold).toBeCloseTo(town0 + sq.cost, 5);
        expect(Commissions.send(player, world, res.job.id).success).toBe(false);
        world.day += sq.days;
        const out = Commissions.processDay(player, world);
        expect(out.notices.some(n => n.title === 'Goods Delivered')).toBe(true);
        expect(player.inventory.flour).toBe(10);
        expect(Commissions.pending(player)).toHaveLength(0);
    });
});

describe('winding up a trading company', () => {
    it('closes the posts, sells the stock and pays the capital to the owner; a new one may be founded', () => {
        const g = newGame(4242);
        const { world, player } = g;
        const town = world.getAllSettlements()
            .filter(s => s.kingdom && s.type !== 'village')
            .map(s => world.getTile(s.q, s.r))
            .find(t => Trading.getAvailableGoods(t.settlement, t, world).filter(x => x.quantity > 10).length >= 3);
        player.q = town.q; player.r = town.r; player.gold = 50000;
        player.reputation = Object.fromEntries(world.kingdoms.map(k => [k.id, 20]));
        expect(MerchantHouses.buyCharter(player, world, town).success).toBe(true);
        expect(MerchantHouses.found(player, world, { capital: 20000 }).success).toBe(true);
        const post = MerchantHouses.openPost(player, world, town, 0).post;
        expect(post).toBeTruthy();
        const good = Trading.getAvailableGoods(town.settlement, town, world).find(x => x.quantity > 10);
        post.stock[good.id] = 5;
        const c = MerchantHouses.company(player);
        const capital = c.capital;
        expect(MerchantHouses.canDissolve(player, world).ok).toBe(true);
        const gold0 = player.gold;
        const res = MerchantHouses.dissolve(player, world);
        expect(res.success).toBe(true);
        expect(MerchantHouses.company(player)).toBeNull();
        expect(player.gold).toBeGreaterThanOrEqual(gold0 + capital);
        expect(res.paidOut).toBe(player.gold - gold0);
        expect(player.merchant.wound[0].name).toBe(c.name);
        expect(player.merchant.charters.length).toBeGreaterThan(0);
        expect(MerchantHouses.dissolve(player, world).success).toBe(false);
        expect(MerchantHouses.found(player, world, { capital: 1000 }).success).toBe(true);
    }, 120000);

    it('waits while a convoy is on the road', () => {
        const p = { merchant: { company: { name: 'X', capital: 100, convoys: [{ arriveDay: 50 }] } } };
        const r = MerchantHouses.canDissolve(p, { day: 10 });
        expect(r.ok).toBe(false);
        expect(r.reason).toContain('day 50');
    });
});
