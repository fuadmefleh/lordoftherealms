// Coin and goods from real sources, to real places (sweep 2026-11-28): bank interest,
// spy missions, tax fees, office arrears, commission refunds, house sales, ambition and
// relic rewards, harmony migrants, saga goods and plunder.

import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Espionage } from '../systems/espionage.js';
import { Titles } from '../systems/titles.js';
import { Commissions } from '../systems/commissions.js';
import { Housing } from '../systems/housing.js';
import { House } from '../systems/house.js';
import { LegendaryArtifacts } from '../systems/legendaryArtifacts.js';
import { Peoples } from '../systems/peoples.js';
import { Sagas } from '../systems/sagas.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

/** A small world of towns: [{ q, r, name, gold, kingdom, population }]. */
function mkWorld(list, kingdoms = []) {
    const towns = list.map(t => ({ type: 'town', population: 1000, ...t, economy: t.gold == null ? undefined : { gold: t.gold } }));
    const tiles = new Map(towns.map(s => [`${s.q},${s.r}`, { q: s.q, r: s.r, settlement: s }]));
    return {
        day: 50, width: 60, height: 60, kingdoms, towns,
        getTile: (q, r) => tiles.get(`${q},${r}`) || null,
        getSettlementViews: () => towns,
        getAllSettlements: () => towns,
        getKingdom: (id) => kingdoms.find(k => k.id === id) || null,
    };
}

describe('spy missions spend where they run', () => {
    it('pays the target realm\'s towns, else the nearest town, else costs nothing', () => {
        const w = mkWorld([{ q: 4, r: 4, name: 'Foe', gold: 100, kingdom: 'k2' }, { q: 30, r: 30, name: 'Near', gold: 100 }]);
        w.kingdoms.push({ id: 'k2', isAlive: true, territory: [{ q: 4, r: 4 }] });
        const spy = { location: { q: 29, r: 29 } };
        expect(Espionage._spendMissionCost(w, spy, 'k2', 40)).toBe(40);
        expect(w.towns[0].economy.gold).toBe(140);
        expect(Espionage._spendMissionCost(w, spy, 'none', 25)).toBe(25);
        expect(w.towns[1].economy.gold).toBe(125);
        expect(Espionage._spendMissionCost(mkWorld([]), spy, 'k2', 25)).toBe(0);
    });
});

describe('the tax collector and the crown\'s office pay', () => {
    it('no crown to levy for: no collection, no fee', () => {
        const w = mkWorld([{ q: 2, r: 2, name: 'Freeburgh', gold: 500, kingdom: 'gone' }]);
        const player = { name: 'P', gold: 0, currentTitle: 'tax_collector', allegiance: 'gone', titleProgress: {} };
        const res = Titles.collectTaxAtSettlement(player, w.getTile(2, 2), w, 'fair');
        expect(res.success).toBe(false);
        expect(player.gold).toBe(0);
        expect(w.towns[0].economy.gold).toBe(500);
    });

    it('pay the crown cannot cover is owed as arrears, and paid when it can', () => {
        const k = { id: 'k1', isAlive: true, treasury: 5, territory: [] };
        const w = mkWorld([], [k]);
        const player = { gold: 0, allegiance: 'k1' };
        expect(Titles._crownWage(player, w, 20)).toBe(5);
        expect(player.gold).toBe(5);
        expect(player.titlePayOwed.k1).toBe(15);
        Titles._settleOwed(player, w); // still broke
        expect(player.titlePayOwed.k1).toBe(15);
        k.treasury = 100;
        Titles._settleOwed(player, w);
        expect(player.gold).toBe(20);
        expect(k.treasury).toBe(85);
        expect(player.titlePayOwed).toBeUndefined();
    });

    it('the player is told when pay falls short and when the arrears are paid; the office panel shows what is owed', () => {
        const k = { id: 'k1', isAlive: true, treasury: 5, territory: [] };
        const w = mkWorld([], [k]);
        const player = { gold: 0, allegiance: 'k1' };
        Titles._crownWage(player, w, 20);
        expect(Titles.payOwed(player)).toBe(15);
        let n = Titles.takePayNotices(player, w);
        expect(n.map(x => x.title)).toEqual(['Your Pay Falls Short']);
        expect(n[0].text).toMatch(/15/);
        // (told once, not every day it stays owed)
        Titles._settleOwed(player, w);
        expect(Titles.takePayNotices(player, w)).toEqual([]);
        k.treasury = 100;
        Titles._settleOwed(player, w);
        n = Titles.takePayNotices(player, w);
        expect(n.map(x => x.title)).toEqual(['Arrears Paid']);
        expect(n[0].text).toMatch(/15/);
        expect(Titles.payOwed(player)).toBe(0);
        // processDaily still pays and tells arrears after the office is laid down
        k.treasury = 0;
        Titles._crownWage(player, w, 30);
        Titles.takePayNotices(player, w);
        k.treasury = 100;
        const res = Titles.processDaily(player, w);
        expect(res.payNotices.map(x => x.title)).toEqual(['Arrears Paid']);
    });

    it('a fallen crown owes nothing more, and no coin is made for it', () => {
        const k = { id: 'k1', isAlive: false, treasury: 0, territory: [] };
        const player = { gold: 0, titlePayOwed: { k1: 40 } };
        Titles._settleOwed(player, mkWorld([], [k]));
        expect(player.gold).toBe(0);
        expect(player.titlePayOwed).toBeUndefined();
    });
});

describe('a called-off commission refunds what the town holds', () => {
    it('the rest is owed and paid out of the purse as it fills', () => {
        const w = mkWorld([{ q: 3, r: 3, name: 'Smithy', gold: 10 }]);
        const job = { id: 1, q: 3, r: 3, town: 'Smithy', label: 'blades', who: 'the smith', workFee: 200, startDay: 50, readyDay: 60, out: {} };
        const player = { gold: 0, commissions: [job] };
        const q = Commissions.cancelQuote(player, w, job);
        expect(q.refund).toBe(10);
        expect(q.owed).toBe(140);
        const res = Commissions.cancel(player, w, 1);
        expect(res.success).toBe(true);
        expect(player.gold).toBe(10);
        expect(w.towns[0].economy.gold).toBe(0);
        expect(player.commissionRefundsOwed[0].amount).toBe(140);
        w.towns[0].economy.gold = 400;
        const out = { notices: [] };
        expect(Commissions.refundsOwed(player).total).toBe(140);
        Commissions._payOwedRefunds(player, w, out);
        expect(player.gold).toBe(150);
        expect(w.towns[0].economy.gold).toBe(260);
        expect(player.commissionRefundsOwed).toBeUndefined();
        expect(out.notices.map(x => x.title)).toEqual(['Refund Paid']);
        expect(out.notices[0].text).toMatch(/140/);
    });

    it('a refund paid in part is told weekly; a town gone is told as lost', () => {
        const w = mkWorld([{ q: 3, r: 3, name: 'Smithy', gold: 20 }]);
        const player = { gold: 0, commissionRefundsOwed: [{ q: 3, r: 3, town: 'Smithy', amount: 100 }, { q: 9, r: 9, town: 'Ashes', amount: 30 }] };
        const out = { notices: [] };
        Commissions._payOwedRefunds(player, w, out);
        expect(out.notices.map(x => x.title)).toEqual(['A Refund Lost']);
        expect(player.commissionRefundsOwed.length).toBe(1);
        const told = [];
        for (let d = 0; d < 8; d++) {
            w.day++;
            w.towns[0].economy.gold += 4;
            const o = { notices: [] };
            Commissions._payOwedRefunds(player, w, o);
            told.push(...o.notices);
        }
        expect(told.filter(x => x.title === 'Refund in Part').length).toBe(1);
        expect(told[0].text).toMatch(/still owed/);
    });
});

describe('selling a house out in the country', () => {
    const mk = () => ({ gold: 0, renown: 0, houses: [{ q: 1, r: 1, typeId: 'cottage', upgrades: [], condition: 100 }] });

    it('the nearest town\'s buyers pay what their purse holds', () => {
        const w = mkWorld([{ q: 5, r: 5, name: 'Market', gold: 120 }]);
        w.tiles = null;
        const player = mk();
        const res = Housing.sellHouse(player, 1, 1, w);
        expect(res.success).toBe(true);
        expect(player.gold).toBe(120);
        expect(w.towns[0].economy.gold).toBe(0);
    });

    it('no town that keeps coin: no buyer', () => {
        const player = mk();
        expect(Housing.sellHouse(player, 1, 1, mkWorld([])).success).toBe(false);
        expect(player.gold).toBe(0);
        expect(player.houses.length).toBe(1);
    });
});

describe('ambition and relic rewards have payers', () => {
    it('an ambition\'s purse is the crown\'s, as far as it can pay; none without a crown', () => {
        const k = { id: 'k1', name: 'Arden', isAlive: true, treasury: 400, territory: [] };
        const w = mkWorld([], [k]);
        const player = { id: 'p', gold: 0, renown: 0, reputation: {}, allegiance: 'k1' };
        House.initialize(player, w);
        const got = House._payReward(player, w, { name: 'Test', reward: { gold: 1000 } });
        expect(player.gold).toBe(400);
        expect(k.treasury).toBe(0);
        expect(got.join(' ')).toMatch(/Arden/);
        const free = { id: 'q', gold: 0, renown: 0, reputation: {} };
        House.initialize(free, w);
        House._payReward(free, w, { name: 'Test', reward: { gold: 1000 } });
        expect(free.gold).toBe(0);
    });

    it('a reforged relic\'s gifts come out of the nearest town\'s purse', () => {
        const w = mkWorld([{ q: 2, r: 2, name: 'Shrine', gold: 1000 }]);
        const a = LegendaryArtifacts.getArtifactById('chalice_dawn');
        const player = { gold: 0, renown: 0, q: 2, r: 2, skills: {} };
        LegendaryArtifacts.initialize(player);
        player.artifacts.fragments[a.id] = a.fragmentsRequired;
        const res = LegendaryArtifacts.reforgeArtifact(player, a.id, w);
        expect(res.success).toBe(true);
        expect(player.gold).toBe(100);
        expect(w.towns[0].economy.gold).toBe(900);
        const p2 = { gold: 0, renown: 0, q: 2, r: 2, skills: {} };
        LegendaryArtifacts.initialize(p2);
        p2.artifacts.fragments[a.id] = a.fragmentsRequired;
        LegendaryArtifacts.reforgeArtifact(p2, a.id, mkWorld([]));
        expect(p2.gold).toBe(0);
    });
});

describe('peoples move between real towns', () => {
    it('the nearest other town that passes the test', () => {
        const w = mkWorld([{ q: 0, r: 0, name: 'A' }, { q: 3, r: 0, name: 'B' }, { q: 9, r: 0, name: 'C' }]);
        const at = w.towns[0];
        expect(Peoples._nearestTown(w, w.towns, at, () => true).name).toBe('B');
        expect(Peoples._nearestTown(w, w.towns, at, o => o.name === 'C').name).toBe('C');
    });
});

describe('saga goods come from somewhere', () => {
    it('a reward\'s found goods are given; other goods come out of the asking town\'s stock', () => {
        const w = mkWorld([{ q: 2, r: 2, name: 'Asker', gold: 0 }]);
        SettlementMarket.ensure(w.towns[0]);
        w.towns[0].market.stock.bread = 3;
        const saga = { id: 'wyrm_wakes', anchor: { settlement: { q: 2, r: 2 } } };
        const items = Sagas._rewardGoods(w, saga, { dragon_scale: 2, bread: 10 });
        expect(items.dragon_scale).toBe(2);
        expect(items.bread).toBe(3);
        expect(SettlementMarket.stock(w.towns[0], 'bread')).toBe(0);
    });

    it('raiders carry off goods into their hold; the hold goes back to market when their captain falls', () => {
        const w = mkWorld([{ q: 2, r: 2, name: 'Raided', gold: 0 }]);
        const town = w.towns[0];
        SettlementMarket.ensure(town);
        town.market.stock.weapons = 100;
        const saga = { id: 'iron_company', anchor: { settlement: { q: 2, r: 2 } } };
        expect(Sagas._plunderGoods(saga)).toContain('weapons');
        Sagas._plunder(saga, town);
        expect(saga.plunder.weapons).toBe(15);
        expect(SettlementMarket.stock(town, 'weapons')).toBe(85);
        Sagas._returnPlunder(w, saga, { q: 2, r: 2 });
        expect(SettlementMarket.stock(town, 'weapons')).toBe(100);
        expect(saga.plunder).toEqual({});
    });
});
