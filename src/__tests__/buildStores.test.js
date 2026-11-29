// Building in a town from the player's own store-room there (systems/buildStores.js):
// buildings to let, properties, a house on a lot, repairs, commissions — the
// store-room's goods go in first, and only the rest is bought or paid in coin.

import { describe, it, expect, beforeAll } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { BuildStores } from '../systems/buildStores.js';
import { MerchantPrince } from '../systems/merchantPrince.js';
import { Lots } from '../systems/lots.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    await loadData();
});

/** A game with a town, a full purse and a store-room there holding `goods`. */
function setup(goods, type = null) {
    const game = newGame(77);
    const { world, player } = game;
    const s = world.getSettlementViews().map(v => world.getTile(v.q, v.r).settlement)
        .find(x => x && (type ? x.type === type : x.type !== 'village')) || null;
    expect(s).toBeTruthy();
    player.gold = 50000;
    player.q = s.q; player.r = s.r;
    // (sworn to the town's crown: some realms let only their subjects hold land)
    if (s.kingdom != null) player.allegiance = s.kingdom;
    const tile = world.getTile(s.q, s.r);
    const rent = MerchantPrince.rentWarehouse(player, world, tile, 'large');
    expect(rent.success).toBe(true);
    const w = MerchantPrince.warehouseAt(player, s.q, s.r);
    Object.assign(w.goods, goods);
    return { game, world, player, s, tile, w };
}

describe('the store-room in a town', () => {
    it('gives what it holds, no more, and takes it out', () => {
        const { player, s, w } = setup({ planks: 5, stone: 2 });
        const c = BuildStores.cover(player, s, { planks: 8, stone: 1, iron: 3 });
        expect(c).toEqual({ planks: 5, stone: 1 });
        expect(BuildStores.draw(player, s, c)).toEqual({ planks: 5, stone: 1 });
        expect(w.goods).toEqual({ stone: 1 });
        // (another town: no store-room of theirs there)
        expect(BuildStores.storeAt(player, { q: s.q + 1, r: s.r })).toBe(null);
    }, 120000);

    it('a building to let takes its timber and stone from the store-room first, and costs less', () => {
        const kind = 'tenement';
        const bare = setup({});
        const K = Lots.tenementKind(kind);
        expect(K).toBeTruthy();
        const without = Lots.rentalQuote(bare.s, kind, bare.player);
        const { player, s, w, world } = setup({ ...K.materials });
        const q = Lots.rentalQuote(s, kind, player);
        expect(q.fromStore).toEqual(K.materials);
        expect(q.matCost).toBe(0);
        expect(q.total).toBeLessThanOrEqual(without.total);
        if (!Lots.mayBuildTenement(s, kind)) return;
        const stalls = Object.fromEntries(Object.keys(K.materials).map(id => [id, SettlementMarket.available(s, id)]));
        const gold = player.gold;
        const res = Lots.buildToLet(player, world, s, kind);
        expect(res.reason || '').toBe('');
        expect(res.text).toMatch(/store-room/);
        expect(player.gold).toBeCloseTo(gold - q.total - (res.lotPrice || 0), 2);
        for (const id of Object.keys(K.materials)) {
            expect(w.goods[id] || 0).toBe(0);
            expect(SettlementMarket.available(s, id)).toBe(stalls[id]);   // nothing bought off the stalls
        }
    }, 120000);

    it('a property in town: the store-room stands in for part of its coin', () => {
        const { player, s, tile, world, w } = setup({ planks: 400, stone: 400 });
        const def = PlayerEconomy.getPropertyDef('workshop');
        const pay = PlayerEconomy.getBuildPayment(player, def, tile, world);
        expect(pay.saved).toBeGreaterThan(0);
        expect(pay.cost).toBeCloseTo(pay.full - pay.saved, 2);
        const gold = player.gold;
        const res = PlayerEconomy.buildProperty(player, 'workshop', tile, world);
        if (!res.success) return;   // (a town that has no room for one: the payment is still checked above)
        expect(res.fromStore).toEqual(pay.cover);
        expect(gold - player.gold - (res.lotPrice || 0)).toBeCloseTo(pay.cost, 1);
        expect(w.goods.planks).toBe(400 - (pay.cover.planks || 0));
        expect(s).toBeTruthy();
    }, 120000);

    it('repairs take planks from the store-room before coin', () => {
        const { player, s, world, w } = setup({ planks: 50 });
        const res = Lots._payWork(world, player, s, 100, 'testing');
        expect(res.ownPlanks).toBeGreaterThan(0);
        expect(w.goods.planks).toBe(50 - res.ownPlanks);
        expect(res.coin).toBeLessThan(100);
        expect(res.paid).toBeCloseTo(100, 1);
    }, 120000);
});

describe('carting building goods to a site', () => {
    /** A passable hex a few hexes out of town with no settlement, where a farm may go. */
    function siteNear(world, s) {
        for (let d = 3; d <= 6; d++) {
            for (const [dq, dr] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, -d], [-d, d]]) {
                const t = world.getTile(s.q + dq, s.r + dr);
                if (t && !t.settlement && world.isPassable(t.q, t.r)) return t;
            }
        }
        return null;
    }

    it('carters take goods from a store-room to a build yard on a far hex, in days, for carriage', async () => {
        const { vi } = await import('vitest');
        const { BuildCarts } = await import('../player/buildCarts.js');
        const { Distribution } = await import('../player/distribution.js');
        const rob = vi.spyOn(Distribution, 'robChance').mockReturnValue(0);
        const { player, s, world, w } = setup({ planks: 120, stone: 80 });
        const site = siteNear(world, s);
        expect(site).toBeTruthy();
        const to = { kind: 'yard', q: site.q, r: site.r };
        const q = BuildCarts.quote(player, world, w.id, to, 'planks', 100);
        expect(q.ok).toBe(true);
        expect(q.days).toBeGreaterThan(0);
        expect(q.fee).toBeGreaterThan(0);
        const purse = s.economy ? s.economy.gold : null;
        const gold = player.gold;
        const res = BuildCarts.send(player, world, w.id, to, 'planks', 100);
        expect(res.success).toBe(true);
        expect(w.goods.planks).toBe(20);
        expect(player.gold).toBeCloseTo(gold - q.fee, 2);
        if (purse != null) expect(s.economy.gold).toBeCloseTo(purse + q.fee, 2);   // the carters are the town's
        expect(BuildStores.has(player, site, 'planks')).toBe(0);                   // not there yet
        const arrive = world.day + q.days;
        while (world.day < arrive) { world.day++; BuildCarts.processDay(world, player); }
        expect(BuildCarts.inTransit(player)).toEqual([]);
        expect(BuildStores.has(player, site, 'planks')).toBe(100);
        // ...and a build there draws on the yard
        const pb = BuildStores.pricedBuild(player, site, 1000);
        expect(pb.cover.planks).toBeGreaterThan(0);
        expect(pb.saved).toBeGreaterThan(0);
        const took = BuildStores.draw(player, site, pb.cover);
        expect(BuildStores.has(player, site, 'planks')).toBe(100 - took.planks);
        rob.mockRestore();
    }, 120000);

    it('a load robbed on the road is lost to the robbers, not delivered', async () => {
        const { vi } = await import('vitest');
        const { BuildCarts } = await import('../player/buildCarts.js');
        const { Distribution } = await import('../player/distribution.js');
        const rob = vi.spyOn(Distribution, 'robChance').mockReturnValue(1);
        const { player, s, world, w } = setup({ stone: 50 });
        const site = siteNear(world, s);
        const res = BuildCarts.send(player, world, w.id, { kind: 'yard', q: site.q, r: site.r }, 'stone', 50);
        expect(res.success).toBe(true);
        const c = res.consignment;
        while (world.day < c.arriveDay) { world.day++; BuildCarts.processDay(world, player); }
        expect(BuildStores.has(player, site, 'stone')).toBe(0);
        expect(w.goods.stone || 0).toBe(0);
        rob.mockRestore();
    }, 120000);
});
