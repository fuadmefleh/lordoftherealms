// Tech and tech-building effects that previously did nothing.

import { describe, it, expect, beforeAll } from 'vitest';
import { Technology } from '../systems/technology.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { DataLoader } from '../core/dataLoader.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

function player(techs = [], extra = {}) {
    const p = { gold: 10000, health: 50, maxHealth: 100, q: 5, r: 5, properties: [], skills: { commerce: 0 }, ...extra };
    Technology.initPlayer(p);
    p.technology.implemented = techs;
    return p;
}

// One-tile world holding the given player properties at (5,5)
function worldWith(props) {
    const tile = { q: 5, r: 5, terrain: { id: 'plains', passable: true }, playerProperties: props, playerProperty: props[0] || null };
    return { tile, getTile: (q, r) => (q === 5 && r === 5 ? tile : null) };
}

describe('Tech effects', () => {
    it('sums effect keys across implemented techs', () => {
        expect(Technology.getEffectTotal(player(['writing', 'printing_press']), 'researchBonus')).toBeCloseTo(0.35);
        expect(Technology.getEffectTotal(player([]), 'researchBonus')).toBe(0);
    });

    it("banking systems pays daily interest on gold, out of the nearest town's purse", () => {
        const p = player(['banking_systems']);
        const w = worldWith([]);
        const town = { name: 'Lendham', population: 2000, economy: { gold: 5000 } };
        w.tile.settlement = town;
        w.getSettlementViews = () => [{ q: 5, r: 5, name: 'Lendham' }];
        const out = Technology.applyDailyEffects(p, w);
        expect(out.interest).toBe(20);
        expect(p.gold).toBe(10020);
        expect(town.economy.gold).toBe(4980);
    });

    it("banking interest is capped by the borrowers' purse, and none without a town", () => {
        const p = player(['banking_systems']);
        const w = worldWith([]);
        const town = { name: 'Poorham', population: 200, economy: { gold: 500 } };
        w.tile.settlement = town;
        w.getSettlementViews = () => [{ q: 5, r: 5 }];
        expect(Technology.applyDailyEffects(p, w).interest).toBe(5);
        expect(town.economy.gold).toBe(495);
        const p2 = player(['banking_systems']);
        expect(Technology.applyDailyEffects(p2, worldWith([])).interest).toBe(0);
        expect(p2.gold).toBe(10000);
    });

    it('banking interest is booked in the Ledger, and told once a week', () => {
        const p = player(['banking_systems']);
        const w = worldWith([]);
        w.day = 10;
        const town = { name: 'Lendham', population: 2000, economy: { gold: 5000 } };
        w.tile.settlement = town;
        w.getSettlementViews = () => [{ q: 5, r: 5, name: 'Lendham' }];
        let told = null;
        let total = 0;
        for (let d = 0; d < 8; d++) {
            const out = Technology.applyDailyEffects(p, w);
            total += out.interest;
            if (out.interestWeek) { expect(told).toBe(null); told = out.interestWeek; }
            w.day++;
        }
        expect(p.financeToday.income.depositInterest).toBeCloseTo(total, 5);
        expect(told).not.toBe(null);
        expect(told.from).toBe('Lendham');
        // (the week's line counts all of the first seven days' interest)
        expect(told.gold).toBeGreaterThan(0);
        expect(told.gold).toBeLessThanOrEqual(total);
    });
});

describe('Tech buildings', () => {
    it('a hospital heals you nearby', () => {
        const hospital = { type: 'hospital_building', underConstruction: false };
        const p = player([], { properties: [{ q: 5, r: 5, type: 'hospital_building' }] });
        const out = Technology.applyDailyEffects(p, worldWith([hospital]));
        expect(out.healed).toBe(15);
        expect(p.health).toBe(65);
    });

    it('a merchant guild hall adds to trade profit; universities speed research', () => {
        const props = [{ q: 5, r: 5, type: 'merchant_guild_building' }, { q: 5, r: 5, type: 'university_building' }];
        const p = player([], { properties: props });
        expect(Technology.getTradeProfitBonus(p)).toBeCloseTo(0.1);
        expect(Technology.getResearchBonus(p)).toBeCloseTo(0.25);
    });

    it('a granary beside a farm boosts its harvest', () => {
        const run = (withGranary) => {
            const farm = { type: 'farm', produces: 'grain', productionRate: 10, upkeep: 0, level: 1, storage: 0, daysOwned: 0 };
            const props = [farm];
            const refs = [{ q: 5, r: 5, type: 'farm' }];
            if (withGranary) {
                props.push({ type: 'granary', produces: null, productionRate: 0, upkeep: 0, level: 1, storage: 0, daysOwned: 0 });
                refs.push({ q: 5, r: 5, type: 'granary' });
            }
            const p = player([], { properties: refs });
            return PlayerEconomy.produceGoods(p, worldWith(props)).grain;
        };
        expect(run(false)).toBe(10);
        expect(run(true)).toBe(12);
    });
});
