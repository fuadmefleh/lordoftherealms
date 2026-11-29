// A property's Auto-Sell (player/playerEconomy/property.js produceGoods): the
// output goes into the stock of the market that pays for it, the property
// remembers which market that was, and a good no market trades stays in store.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { PlayerEconomy, Trading } from '../player/playerEconomy.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

/** Build `type` on the first tile near the start town that takes it, finished and auto-selling. */
function build(world, player, type) {
    const home = world.getTile(player.q, player.r);
    player.gold = 100000;
    for (let dq = -3; dq <= 3; dq++) {
        for (let dr = -3; dr <= 3; dr++) {
            const t = world.getTile(home.q + dq, home.r + dr);
            if (!t || !t.terrain || !t.terrain.passable || t.settlement || (t.playerProperties && t.playerProperties.length)) continue;
            const r = PlayerEconomy.buildProperty(player, type, t, world, { free: true });
            const p = t.playerProperties && t.playerProperties[0];
            if (r && r.success !== false && p) {
                p.underConstruction = false;
                p.constructionDaysLeft = 0;
                p.autoSell = true;
                return { tile: t, prop: p };
            }
        }
    }
    return null;
}

describe('Auto-Sell', () => {
    it('the goods land in the stock of the market that paid, which the property names', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const got = build(world, player, 'PASTURE');
        expect(got).toBeTruthy();
        const { tile, prop } = got;
        const town = PlayerEconomy.autoSellTown(world, tile, prop);
        expect(town).toBeTruthy();
        SettlementMarket.ensure(town);
        const before = SettlementMarket.stock(town, prop.produces);
        const gold = player.gold;
        PlayerEconomy.produceGoods(player, world);
        expect(player.gold).toBeGreaterThan(gold);
        expect(prop.lastSale).toMatchObject({ good: prop.produces, town: town.name, day: world.day });
        expect(SettlementMarket.stock(town, prop.produces)).toBeCloseTo(before + prop.lastSale.n, 2);
        // ...and on that market's stall
        const stall = Trading.getAvailableGoods(town, world.getTile(town.q, town.r), world).find(g => g.id === prop.produces);
        expect(stall && stall.quantity).toBeGreaterThanOrEqual(Math.floor(before + prop.lastSale.n));
        // ...and told, once, for the day's notice
        expect(player._autoSalesToday).toEqual([expect.objectContaining({ town: town.name, n: prop.lastSale.n })]);
    });

    it('a good no market trades is not sold into nothing: it stays in store', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const got = build(world, player, 'CLAY_PIT');
        expect(got).toBeTruthy();
        const { prop } = got;
        expect(SettlementMarket.tracks(prop.produces)).toBe(false);
        const gold = player.gold;
        const made = PlayerEconomy.produceGoods(player, world);
        expect(player.gold).toBeLessThanOrEqual(gold); // (its upkeep paid, nothing sold)
        expect(prop.storage).toBe(made[prop.produces]);
        expect(prop.autoSellBlocked).toMatch(/stays in store/);
    });
});
