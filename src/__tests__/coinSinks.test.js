// Coin sinks closed (2026-11): gold the player spent that went nowhere, and
// gold paid back from nowhere. Courting gifts and outings, a friend's loan
// (lent into their purse, repaid out of it — never more than they have),
// research and labs, maps bought and sold, a fine for map theft and a house's
// upkeep in the wilds now land in a purse the coin census counts. Each case
// measures the census against the books around one action.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { coinGame, measure, coinTowns, standIn } from './playtest/coinCheck.js';
import { Relationships } from '../systems/relationships.js';
import { Technology } from '../systems/technology.js';
import { Cartography } from '../systems/cartography.js';
import { Housing } from '../systems/housing.js';
import { DataLoader } from '../core/dataLoader.js';

let logSpy, warnSpy, g, towns;
beforeAll(async () => {
    await loadData();
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    g = coinGame(404, 1);
    towns = coinTowns(g.world);
    g.player.gold = 20000;
}, 120000);
afterAll(() => { logSpy && logSpy.mockRestore(); warnSpy && warnSpy.mockRestore(); });

const TOL = 0.05;

function friendIn(t, score = 60) {
    const s = t.settlement;
    const npc = Relationships.generateNPC({ name: s.name, q: t.q, r: t.r, kingdom: s.kingdom, type: s.type }, g.world);
    const rel = Relationships.getRelationship(g.player, npc.id);
    rel.score = score;
    return { npc, rel };
}

describe('coin spent on people lands somewhere', () => {
    it('a courting gift is paid to the town where it was bought', () => {
        const t = towns[0];
        standIn(g.player, t);
        const { npc, rel } = friendIn(t);
        rel.affection = 40;
        const gold0 = g.player.gold;
        const town0 = t.settlement.economy.gold;
        const m = measure(g.world, g.player, () => Relationships.performCourtAction(g.player, npc.id, 'gift', { world: g.world }));
        const spent = gold0 - g.player.gold;
        expect(spent).toBeGreaterThan(0);
        expect(t.settlement.economy.gold).toBeCloseTo(town0 + spent, 6);
        expect(Math.abs(m.unbooked)).toBeLessThan(TOL);
        expect(m.booked).toBeCloseTo(0, 6);
    });

    it('a shared meal is paid where you are', () => {
        const t = towns[0];
        standIn(g.player, t);
        const { npc } = friendIn(t, 80);
        const m = measure(g.world, g.player, () => Relationships.performSocialAction(g.player, npc.id, 'share_meal', { world: g.world }));
        expect(m.result.success || m.result.failed).toBe(true);
        expect(Math.abs(m.delta)).toBeLessThan(TOL);
    });

    it('a friend\'s loan sits in their purse and is repaid from it, never more than they have', () => {
        const t = towns[1] || towns[0];
        standIn(g.player, t);
        const { npc, rel } = friendIn(t);
        rel.matter = { kind: 'loan', day: g.world.day, expires: g.world.day + 10, line: 0, amount: 50, reason: 'A sick cow' };
        const gold0 = g.player.gold;
        const lend = measure(g.world, g.player, () => Relationships.resolveMatter(g.player, npc.id, 'lend', g.world));
        expect(lend.result.ok).toBe(true);
        expect(g.player.gold).toBeCloseTo(gold0 - 50, 6);
        expect(npc.purse).toBeCloseTo(50, 6);
        expect(Math.abs(lend.delta)).toBeLessThan(TOL);

        // Repaid with interest: out of their purse and their town's earnings (the census holds)
        const cfg = DataLoader.relationships.matters.config;
        const honesty = cfg.honesty;
        const chance = cfg.chancePerDay;
        cfg.honesty = { [npc.personality]: 1 };
        cfg.chancePerDay = 0;
        const day0 = g.world.day;
        try {
            g.world.day = rel.debt.due;
            const back = measure(g.world, g.player, () => Relationships.processMatters(g.player, g.world));
            expect(back.result.some(e => e.title === 'A Debt Repaid')).toBe(true);
            expect(g.player.gold).toBeGreaterThanOrEqual(gold0);
            expect(npc.purse).toBeCloseTo(0, 6);
            expect(Math.abs(back.delta)).toBeLessThan(TOL);
        } finally {
            cfg.honesty = honesty;
            cfg.chancePerDay = chance;
            g.world.day = day0;
        }
    });

    it('a debtor with nothing pays nothing, and still owes it', () => {
        const t = towns[0];
        standIn(g.player, t);
        const { npc, rel } = friendIn(t);
        npc.purse = 0;
        delete npc.settlementQ; // (no town to earn in)
        delete npc.settlementR;
        rel.debt = { amount: 40, due: g.world.day, lent: 0 };
        const cfg = DataLoader.relationships.matters.config;
        const honesty = cfg.honesty;
        cfg.honesty = { [npc.personality]: 1 };
        try {
            const gold0 = g.player.gold;
            const m = measure(g.world, g.player, () => Relationships.processMatters(g.player, g.world));
            expect(g.player.gold).toBe(gold0);
            expect(rel.debt && rel.debt.amount).toBe(40);
            expect(Math.abs(m.delta)).toBeLessThan(TOL);
        } finally {
            cfg.honesty = honesty;
        }
    });
});

describe('research and maps pay real people', () => {
    it('research is paid to the town nearest the work; a cancelled study is refunded out of it', () => {
        const t = towns[0];
        standIn(g.player, t);
        Technology.initPlayer(g.player);
        g.player.technology.currentResearch = null;
        const tech = Object.values(Technology.TECHS).find(x => x.category === 'agriculture' && !(x.requires || []).length
            && !g.player.technology.researched.includes(x.id));
        expect(tech).toBeTruthy();
        const tile = g.world.getTile(t.q, t.r);
        const prevProp = tile.playerProperty;
        const prevProps = g.player.properties;
        tile.playerProperty = { type: 'farm', q: t.q, r: t.r, hasLab: true, level: 1 };
        g.player.properties = [...(prevProps || []), { q: t.q, r: t.r }];
        const info = Technology.getResearchInfo(tech.id);
        g.player.inventory = g.player.inventory || {};
        for (const [mat, n] of Object.entries(info.materials || {})) g.player.inventory[mat] = (g.player.inventory[mat] || 0) + n;
        try {
            const town0 = t.settlement.economy.gold;
            const m = measure(g.world, g.player, () => Technology.startResearch(g.player, tech.id, g.world));
            expect(m.result.success).toBe(true);
            expect(t.settlement.economy.gold).toBeCloseTo(town0 + info.gold, 6);
            expect(Math.abs(m.delta)).toBeLessThan(TOL);
            const c = measure(g.world, g.player, () => Technology.cancelResearch(g.player, g.world));
            expect(c.result.refund).toBeGreaterThan(0);
            expect(t.settlement.economy.gold).toBeCloseTo(town0 + info.gold - c.result.refund, 6);
            expect(Math.abs(c.delta)).toBeLessThan(TOL);
        } finally {
            tile.playerProperty = prevProp;
            g.player.properties = prevProps;
            g.player.technology.currentResearch = null;
        }
    });

    it('a map bought is paid to the town; a map sold is paid out of it', () => {
        const t = towns[0];
        standIn(g.player, t);
        const map = { name: 'A test chart', type: 'region', value: 80, accuracy: 0.8, centerQ: t.q, centerR: t.r, deliberateErrors: [] };
        const town0 = t.settlement.economy.gold;
        const buy = measure(g.world, g.player, () => Cartography.buyMap(g.player, map, 60, g.world, t.q, t.r));
        expect(buy.result.success).toBe(true);
        expect(t.settlement.economy.gold).toBeCloseTo(town0 + 60, 6);
        expect(Math.abs(buy.delta)).toBeLessThan(TOL);
        const idx = g.player.maps.indexOf(map);
        const sell = measure(g.world, g.player, () => Cartography.sellMap(g.player, idx, g.world, t.q, t.r));
        expect(sell.result.success).toBe(true);
        expect(t.settlement.economy.gold).toBeCloseTo(town0 + 60 - sell.result.gold, 6);
        expect(Math.abs(sell.delta)).toBeLessThan(TOL);
    });

    it('a house\'s upkeep is all paid to towns', () => {
        const t = towns[0];
        const prev = g.player.houses;
        const type = Housing._getHouseTypes()[0];
        // (a house out in the country: its upkeep goes to the nearest town's people)
        const wild = { q: t.q + 2, r: t.r + 1 };
        g.player.houses = [{ q: wild.q, r: wild.r, typeId: type.id, upgrades: [], purchaseDay: 0, condition: 100 }];
        try {
            const gold0 = g.player.gold;
            const m = measure(g.world, g.player, () => Housing.processDaily(g.player, g.world));
            expect(g.player.gold).toBeLessThan(gold0);
            expect(Math.abs(m.delta)).toBeLessThan(TOL);
            expect(m.booked).toBeCloseTo(0, 6);
        } finally {
            g.player.houses = prev;
        }
    });
});
