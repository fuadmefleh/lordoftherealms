/**
 * What is sold into a market is on its stalls (world/economy.js marketGoods).
 *
 * (Regression: a property's output carted to a town market — or a ton of
 * anything sold there — never showed on the buy list: a stocked good was
 * listed only once the town held two days of its own need, and a good worth
 * selling into a town is one it is short of.)
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { Trading } from '../player/playerEconomy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { loadData, newGame } from './playtest/harness.js';

let game;
beforeAll(async () => {
    await loadData();
    game = newGame(202);
});

function aTown(world) {
    for (const row of world.tiles) for (const t of row) if (t.settlement && (t.settlement.type === 'city' || t.settlement.type === 'capital')) return t;
    for (const row of world.tiles) for (const t of row) if (t.settlement) return t;
    return null;
}

describe('goods sold into a market are for sale there', () => {
    it('a scarce good delivered in shows on the buy list with its stock', () => {
        const tile = aTown(game.world);
        const s = tile.settlement;
        const m = SettlementMarket.ensure(s);
        // A good the town uses a lot of, emptied out, then a modest load delivered
        const ids = Object.keys(m.stock).filter(id => SettlementMarket.need(s, id) > 1);
        expect(ids.length).toBeGreaterThan(0);
        const id = ids.sort((a, b) => SettlementMarket.need(s, b) - SettlementMarket.need(s, a))[0];
        m.stock[id] = 0;
        const load = Math.max(5, Math.floor(SettlementMarket.need(s, id)));   // under two days' need
        SettlementMarket.add(s, id, load);
        const entry = Trading.getAvailableGoods(s, tile, game.world).find(g => g.id === id);
        expect(entry).toBeTruthy();
        expect(entry.quantity).toBe(load);
    });

    it('a good with nothing in store stays off the list', () => {
        const tile = aTown(game.world);
        const s = tile.settlement;
        const m = SettlementMarket.ensure(s);
        const id = Object.keys(m.stock).find(k => !['grain', 'bread', 'tools', 'wood', 'stone', 'weapons', 'luxuries', 'gems', 'beer', 'liquor', 'horses', 'horse', 'coal', 'oil', 'lamp_oil', 'meat', 'hide'].includes(k) && !/_seed$/.test(k));
        m.stock[id] = 0.5;
        expect(Trading.getAvailableGoods(s, tile, game.world).some(g => g.id === id)).toBe(false);
    });
});
