// Rewards and loot come from somewhere real (2026-11-28): a quest's goods off
// the paying town's stalls (or bought where they are kept, with its coin), else
// their worth in its coin, else nothing; no coin where no town keeps any; a
// flattered farmer's grain and a friend's sack out of the town's stores; an
// auction's crate the auction town's merchants' surplus (back to the stalls
// when it goes to another bidder); a treasure map's caches finite in number.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Quests } from '../systems/quests.js';
import { NpcDisposition } from '../systems/npcDisposition.js';
import { NpcKnowledge } from '../systems/npcKnowledge.js';
import { Cartography } from '../systems/cartography.js';
import { PlayerEconomy } from '../player/playerEconomy.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(9));

const GRASS = { id: 'grassland', name: 'Grassland', passable: true, moveCost: 1 };

/** A grass strip on row 5: Ashford (town, 2) and Carrow (city, 12). */
function setup({ purses = [5000, 5000] } = {}) {
    const size = 24;
    const towns = [
        { name: 'Ashford', type: 'town', population: 3000, q: 2, r: 5, economy: { gold: purses[0] } },
        { name: 'Carrow', type: 'city', population: 9000, q: 12, r: 5, economy: { gold: purses[1] } },
    ];
    for (const t of towns) SettlementMarket.ensure(t);
    const tiles = [];
    for (let r = 0; r < size; r++) {
        const row = [];
        for (let q = 0; q < size; q++) row.push({ q, r, terrain: GRASS, settlement: (r === 5 && towns.find(t => t.q === q)) || null, resource: null });
        tiles.push(row);
    }
    const world = {
        width: size, height: size, day: 10, tiles, kingdoms: [], units: [], events: [],
        getTile(q, r) { return r >= 0 && r < size ? tiles[r][((q % size) + size) % size] : null; },
        getKingdom() { return null; },
        getAllSettlements: () => towns,
        getSettlementViews: () => towns,
    };
    const player = { name: 'Tester', q: 2, r: 5, gold: 0, karma: 0, renown: 0, inventory: {}, maxInventory: 99, skills: { commerce: 0 }, health: 50, maxHealth: 100 };
    return { world, player, ashford: towns[0], carrow: towns[1], towns };
}

const coin = (player, towns) => Math.round((player.gold + towns.reduce((a, t) => a + t.economy.gold, 0)) * 100) / 100;

describe("a quest's goods are real", () => {
    it('come off the paying town\'s stalls', () => {
        const { world, player, ashford, towns } = setup();
        ashford.market.stock.tools = 10;
        const coin0 = coin(player, towns);
        const quest = { type: 'npc_task', rewards: { items: { tools: 2 } }, payer: { q: 2, r: 5 } };
        Quests.grantRewards(player, quest, world);
        expect(player.inventory.tools).toBe(2);
        expect(SettlementMarket.stock(ashford, 'tools')).toBe(8);
        expect(coin(player, towns)).toBeCloseTo(coin0, 2);
    });

    it('are bought where they are kept, with the paying town\'s coin, when its own stalls are bare', () => {
        const { world, player, ashford, carrow, towns } = setup();
        ashford.market.stock.tools = 0;
        carrow.market.stock.tools = 50;
        const coin0 = coin(player, towns);
        const a0 = ashford.economy.gold, c0 = carrow.economy.gold;
        Quests.grantRewards(player, { rewards: { items: { tools: 2 } }, payer: { q: 2, r: 5 } }, world);
        expect(player.inventory.tools).toBe(2);
        expect(SettlementMarket.stock(carrow, 'tools')).toBe(48);
        expect(ashford.economy.gold).toBeLessThan(a0);
        expect(carrow.economy.gold - c0).toBeCloseTo(a0 - ashford.economy.gold, 2);
        expect(coin(player, towns)).toBeCloseTo(coin0, 2);
    });

    it('none anywhere: their worth in the paying town\'s coin; no coin in it, nothing', () => {
        const { world, player, ashford, carrow, towns } = setup();
        ashford.market.stock.tools = 0; carrow.market.stock.tools = 0;
        const coin0 = coin(player, towns);
        const q1 = { rewards: { items: { tools: 2 } }, payer: { q: 2, r: 5 } };
        Quests.grantRewards(player, q1, world);
        expect(player.inventory.tools).toBeUndefined();
        expect(player.gold).toBeGreaterThan(0);
        expect(q1.rewardItemsShort).toEqual({ tools: 2 });
        // (the player is told: the goods were not to be had, their worth given in coin)
        expect(Quests.shortfallText(q1)).toMatch(/no 2 tools to be had \(.+ gold given for them instead\)/);
        expect(coin(player, towns)).toBeCloseTo(coin0, 2);
        // A town with an empty purse pays nothing at all
        ashford.economy.gold = 0;
        const g = player.gold;
        Quests.grantRewards(player, { rewards: { items: { tools: 2 } }, payer: { q: 2, r: 5 } }, world);
        expect(player.gold).toBe(g);
    });

    it('a quest\'s gold where no town keeps coin is not paid from nowhere', () => {
        const { world, player, towns } = setup();
        for (const t of towns) delete t.economy;
        const quest = { rewards: { gold: 100 }, payer: null };
        Quests.grantRewards(player, quest, world);
        expect(player.gold).toBe(0);
        expect(quest.rewardShort).toBe(100);
        expect(Quests.shortfallText(quest)).toMatch(/could not pay in full: 100 gold short/);
        expect(Quests.shortfallText({ rewards: { gold: 5 } })).toBe('');
    });
});

describe("an NPC's gifts are out of the town's stores", () => {
    it("a flattered farmer's grain comes off the stalls; none there, none given", () => {
        const { world, player, ashford } = setup();
        ashford.market.stock.grain = 10;
        NpcDisposition.flatterReward({ type: 'farmer', name: 'Oswin' }, 0, { player, world });
        expect(player.inventory.grain).toBe(4);
        expect(SettlementMarket.stock(ashford, 'grain')).toBe(6);
        ashford.market.stock.grain = 0;
        const p2 = { ...player, inventory: {} };
        const res = NpcDisposition.flatterReward({ type: 'farmer', name: 'Ada' }, 0, { player: p2, world });
        expect(res.qty).toBe(0);
        expect(p2.inventory.grain).toBeUndefined();
    });

    it("a friend's sack of grain is the town's, as far as it holds", () => {
        const { world, player, ashford } = setup();
        ashford.market.stock.grain = 2;
        const mem = { disposition: 80, timesSpoken: 3 };
        const res = NpcKnowledge.askFavour(world, player, { id: 7, type: 'farmer' }, mem, { settlement: ashford });
        expect(res.kind).toBe('goods');
        expect(player.inventory.grain).toBe(2);
        expect(SettlementMarket.stock(ashford, 'grain')).toBe(0);
    });
});

describe("an auction's crate is real stock", () => {
    it("is the auction town's surplus, back on its stalls when another bidder takes it", () => {
        const { world, player, ashford } = setup();
        PlayerEconomy.ensureEconomyState(player);
        const target = SettlementMarket.target(ashford, 'gems');
        let lot = null;
        for (let i = 0; i < 40 && !lot; i++) {
            ashford.market.stock.gems = target + 20;
            const l = PlayerEconomy._generateAuctionLot(player, world);
            if (l.reward.kind === 'item') lot = l;
            else ashford.market.stock.gems = target + 20;
        }
        expect(lot).toBeTruthy();
        const g = lot.reward.goodId;
        const before = SettlementMarket.stock(ashford, g);
        expect(lot.reward.held).toBe(lot.reward.amount);
        expect(lot.house).toEqual({ q: 2, r: 5 });
        PlayerEconomy._returnAuctionGoods(world, player, lot);
        expect(SettlementMarket.stock(ashford, g)).toBe(before + lot.reward.amount);
        expect(lot.reward.held).toBe(0);
    });

    it('no surplus anywhere: no crate is put up', () => {
        const { world, player, ashford, carrow } = setup();
        PlayerEconomy.ensureEconomyState(player);
        for (const id of ['gems', 'luxuries', 'weapons', 'tools', 'spices', 'liquor']) { ashford.market.stock[id] = 0; carrow.market.stock[id] = 0; }
        for (let i = 0; i < 30; i++) expect(PlayerEconomy._generateAuctionLot(player, world).reward.kind).not.toBe('item');
    });
});

describe("the world's treasure hoards are finite", () => {
    it('once all are laid, maps are copies to the caches not yet dug; all dug, none are drawn', () => {
        const { world } = setup();
        const h0 = Cartography._hoards(world);
        expect(h0.laid).toBe(0);
        const max = h0.max;
        const laid = [];
        for (let i = 0; i < max; i++) {
            const m = Cartography.generateTreasureMap(world);
            expect(m).toBeTruthy();
            laid.push(`${m.treasureQ},${m.treasureR}`);
        }
        expect(Cartography._hoards(world).laid).toBe(max);
        // Another map: to one of those caches, not a new one
        const again = Cartography.generateTreasureMap(world);
        expect(laid).toContain(`${again.treasureQ},${again.treasureR}`);
        expect(Cartography._hoards(world).laid).toBe(max);
        // Every one dug: no more maps
        for (const k of laid) { const [q, r] = k.split(',').map(Number); world.getTile(q, r).buried.discovered = true; }
        expect(Cartography.generateTreasureMap(world)).toBeNull();
    });
});
