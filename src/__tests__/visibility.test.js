// Things done to the player's goods and purse are told, not done silently:
// day-end notices past a system's cap reach the Activity Log with a roll-up
// card; the faith's daily doings roll up weekly; unpaid houses, governors and
// properties are told the first day and weekly; the grain loft pays the player
// what it sells their grain for, less the rent; an inn short of coin runs up
// arrears and its staff walk out; the larder's spoilage is told weekly; the
// clergy's warnings and the town's fears are shown.
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { loadData, newGame } from './playtest/harness.js';
import { _tellNotices, _faithNotices, _unpaidNotices, _governorUnpaidNotices } from '../ui/game/endDay.js';
import { townMoodsLine } from '../ui/actionMenu/labour.js';
import { Housing } from '../systems/housing.js';
import { Household } from '../player/household.js';
import { Player } from '../player/player.js';
import { PlayerReligion } from '../player/playerReligion.js';
import { Religion } from '../systems/religion.js';
import { TownCrimes } from '../systems/townCrimes.js';
import { Hospitality } from '../systems/hospitality.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Economy } from '../world/economy.js';
import { Townsfolk } from '../systems/townsfolk.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) await loadData();
}, 120000);

function fakeUi() {
    const ui = { cards: [], notificationLog: [] };
    ui.showNotification = (title, message, type) => { ui.cards.push({ title, message, type }); ui.notificationLog.push({ title, message, type }); };
    ui._logNotification = (title, message, type) => { ui.notificationLog.push({ title, message, type }); };
    return ui;
}

function mockWorld(day = 10) {
    const settlement = { name: 'Oakby', type: 'town', economy: { gold: 500 } };
    const tile = { q: 5, r: 6, settlement };
    return { day, seed: 7, settlement, kingdoms: [], getTile: (q, r) => (q === 5 && r === 6 ? tile : null), getKingdom: () => null };
}

describe('day-end notices past the cap', () => {
    it('shows the first few, logs every one, and rolls the rest into one card', () => {
        const ui = fakeUi();
        const list = Array.from({ length: 7 }, (_, i) => ({ icon: '🍞', title: `Item ${i}`, text: `text ${i}`, type: i === 6 ? 'warning' : 'info' }));
        _tellNotices(ui, list, 3);
        expect(ui.cards).toHaveLength(4);
        const roll = ui.cards[3];
        expect(roll.message).toMatch(/and 4 more/);
        expect(roll.message).toMatch(/Activity Log/);
        expect(roll.type).toBe('warning');
        for (let i = 0; i < 7; i++) expect(ui.notificationLog.some(e => e.message === `text ${i}`)).toBe(true);
    });

    it('under the cap, no roll-up', () => {
        const ui = fakeUi();
        _tellNotices(ui, [{ icon: 'x', title: 'a', text: 'b', type: 'info' }], 3);
        expect(ui.cards).toHaveLength(1);
        _tellNotices(ui, [], 3);
        _tellNotices(ui, null, 3);
        expect(ui.cards).toHaveLength(1);
    });
});

describe('the faith, weekly', () => {
    it('adds up realm regard, the tithe and the temples, and tells it on the week', () => {
        const k = { id: 'k1', name: 'Arden' };
        const world = { day: 5, kingdoms: [k], getKingdom: (id) => (id === 'k1' ? k : null) };
        const player = { reputation: { k1: 10 } };
        expect(_faithNotices(player, world, { reputation: { k1: 1 }, tithe: { gold: 12, realms: 1 } }, { gold: 3, renown: 1, karma: 0, dedicated: [] })).toHaveLength(0);
        world.day = 6;
        expect(_faithNotices(player, world, { reputation: { k1: 1 } }, { gold: 3, renown: 1 })).toHaveLength(0);
        world.day = 7;
        const out = _faithNotices(player, world, { reputation: {} }, { gold: 4 });
        expect(out).toHaveLength(1);
        expect(out[0].text).toMatch(/Arden \+2/);
        expect(out[0].text).toMatch(/12g/);
        expect(out[0].text).toMatch(/10g/);
        expect(player._faithWeek).toBe(null);
    });

    it('a zealous realm sinking your standing to its floor is told at once; a consecration too', () => {
        const k = { id: 'k2', name: 'Vel' };
        const world = { day: 3, kingdoms: [k], getKingdom: () => k };
        const floor = Religion.PLAYER_INFLUENCE.militantFloor;
        const player = { reputation: { k2: floor } };
        const out = _faithNotices(player, world, { reputation: { k2: -1 } }, { dedicated: [{ name: 'Temple', at: 'Oakby', faith: 'the Sun' }] });
        expect(out.some(n => /Zealots/.test(n.title))).toBe(true);
        expect(out.some(n => /Consecrated/.test(n.title))).toBe(true);
    });
});

describe('unpaid, told first and weekly', () => {
    it('tells an unpaid thing on its first day and each week after; forgets it once paid', () => {
        const player = {};
        const world = { day: 10 };
        const item = () => [{ key: 'a', icon: '🏚️', title: 'Upkeep Unpaid', text: 'The cottage decays.', type: 'warning' }];
        expect(_unpaidNotices(player, world, '_t', item())).toHaveLength(1);
        for (let d = 11; d < 17; d++) { world.day = d; expect(_unpaidNotices(player, world, '_t', item())).toHaveLength(0); }
        world.day = 17;
        const wk = _unpaidNotices(player, world, '_t', item());
        expect(wk).toHaveLength(1);
        expect(wk[0].text).toMatch(/7 days/);
        expect(wk[0].key).toBeUndefined();
        world.day = 18;
        _unpaidNotices(player, world, '_t', []);
        expect(player._t).toEqual({});
    });

    it('a governor unpaid: the first day, then weekly', () => {
        const ref = (n) => [{ settlement: { name: 'Oakby', holding: { governor: { name: 'Sir Ade', wage: 5, unpaid: n } } } }];
        expect(_governorUnpaidNotices(ref(0))).toHaveLength(0);
        expect(_governorUnpaidNotices(ref(1))).toHaveLength(1);
        expect(_governorUnpaidNotices(ref(3))).toHaveLength(0);
        expect(_governorUnpaidNotices(ref(14))[0].text).toMatch(/14 days/);
    });

    it('Housing.processDaily names the houses whose upkeep went unpaid', () => {
        const w = mockWorld();
        const p = new Player();
        p.gold = 0;
        p.houses = [{ q: 5, r: 6, typeId: 'cottage', upgrades: [], condition: 80, settlementName: 'Oakby' }];
        const res = Housing.processDaily(p, w);
        expect(res.unpaid).toHaveLength(1);
        expect(res.unpaid[0].owed).toBeGreaterThan(0);
        p.gold = 1000;
        expect(Housing.processDaily(p, w).unpaid).toHaveLength(0);
        expect(Housing.processDaily(new Player(), w).unpaid).toEqual([]);
    });
});

describe('the larder', () => {
    it('what spoils is tallied and told once a week', () => {
        const KEY = 'house:5,6';
        const p = new Player();
        p.q = 0; p.r = 0;
        p.gold = 1000;
        p.houses = [{ q: 5, r: 6, typeId: 'cottage', upgrades: [], condition: 100, settlementName: 'Oakby' }];
        Household.home(p, KEY, true);
        Household.home(p, KEY).larder = { cooked_meat: 400 };
        const told = [];
        for (let d = 1; d <= 7; d++) {
            const w = mockWorld(d);
            told.push(...Household.processDay(p, w).notices.filter(n => /Spoiled/.test(n.text)));
        }
        expect(told).toHaveLength(1);
        expect(told[0].text).toMatch(/cooked meat/);
    });
});

describe('preaching warnings', () => {
    it('the clergy\'s denunciation counts the warnings toward a ban', () => {
        const player = { gold: 0, religion: {}, reputation: {} };
        const o = { day: 20, church: { kingdom: { id: 'k1', name: 'Arden' }, faith: { name: 'Old Faith' } } };
        const H = { ...PlayerReligion.preachConfig().hostility, banChancePerStrike: 0 };
        const r = PlayerReligion._clergyReaction(player, { population: 100 }, o, H);
        expect(r.bannedUntil).toBe(0);
        expect(r.message).toMatch(new RegExp(`Warnings: 1 of ${H.banAfter}`));
        expect(PlayerReligion.preachStrikes(player, 'k1', 20)).toEqual({ n: 1, of: PlayerReligion.preachConfig().hostility.banAfter });
        expect(PlayerReligion.preachStrikes(player, 'k1', 20 + 1000).n).toBe(0);
    });

    it('the dead duplicate pilgrimage starter is gone', () => {
        expect(Religion.startPilgrimage).toBeUndefined();
    });
});

describe('the town\'s hidden moods', () => {
    it('gallows fear, fear of the mines and the lean season are shown while they last', () => {
        const s = { gallowsFear: { until: 50, m: 0.6 }, penalFear: { until: 30, m: 0.8 }, leanMood: 4 };
        const line = townMoodsLine(s, 20);
        expect(line).toMatch(/gallows fear: theft 40% less/);
        expect(line).toMatch(/fear of the mines: theft 20% less/);
        expect(line).toMatch(/lean season: mood −4/);
        expect(townMoodsLine(s, 60)).not.toMatch(/fear/);
        expect(townMoodsLine({}, 1)).toBe('');
    });
});

describe('in a real world', () => {
    let game, s;
    beforeAll(() => {
        game = newGame(26);
        s = game.world.getSettlementViews().filter(x => x && x.kingdom && x.population >= 400).sort((a, b) => b.population - a.population)[0];
        Economy.initSettlement(s);
        SettlementMarket.ensure(s);
        if (!s.folk) Townsfolk.seed(s, game.world);
    }, 120000);

    it('the loft, its rent unpaid, sells grain at the cross and passes the player the rest', () => {
        const { world, player } = game;
        player.q = s.q; player.r = s.r;
        player.gold = 2000;
        if (typeof player.actionPoints === 'number') player.actionPoints = 50;
        s.market.short = { ...(s.market.short || {}), food: 0.95 };
        SettlementMarket.add(s, 'grain', 200);
        expect(TownCrimes.hoardGrain(player, world, s, 40).success).toBe(true);
        s.economy.gold = 100000;
        player.gold = 0;
        player.financeToday = { income: {}, expenses: {} };
        world.day += 7;
        const out = TownCrimes.processDay(world, player);
        const n = out.notices.find(x => /Loft/.test(x.title) && /could not pay/.test(x.text));
        expect(n).toBeTruthy();
        expect(player.financeToday.income.goodsSold || 0).toBeGreaterThan(0);
        expect(player.financeToday.expenses.warehouseRent || 0).toBeGreaterThan(0);
        expect(player.gold).toBeGreaterThanOrEqual(0);
        // (sold for more than the rent: the rest is the player's)
        expect(player.gold).toBeCloseTo(player.financeToday.income.goodsSold - player.financeToday.expenses.warehouseRent, 2);
    }, 120000);

    it('an inn its keeper cannot pay for never takes the purse below nothing; unpaid, its staff walk out', () => {
        const { world, player } = game;
        world.hospitality = null;
        const t = world.getSettlementViews().find(v => Hospitality.kindsFor(world.getTile(v.q, v.r).settlement).includes('inn'))
            || world.getSettlementViews().find(v => Hospitality.kindsFor(world.getTile(v.q, v.r).settlement).length);
        const tile = world.getTile(t.q, t.r);
        const kind = Hospitality.kindsFor(tile.settlement).includes('inn') ? 'INN' : Hospitality.kindsFor(tile.settlement)[0].toUpperCase();
        player.gold = 50000;
        const res = PlayerEconomy.buildProperty(player, kind, tile, world);
        expect(res.success, res.reason).toBe(true);
        const prop = res.property;
        prop.underConstruction = false;
        prop.constructionDaysLeft = 0;
        Hospitality.setStaff(prop, 'maid', 1);
        Hospitality.setStaff(prop, 'cook', 1);
        // (no guests tonight: nothing taken to pay with)
        tile.settlement.economy = { ...(tile.settlement.economy || {}), gold: 0 };
        player.gold = 0;
        const h = Hospitality.hosp(prop);
        h.notices = [];
        const leave = Hospitality.config().player.unpaidLeaveDays || 3;
        for (let d = 0; d < leave; d++) {
            Hospitality.runProperty(world, player, tile, prop, 5, 1);
            expect(player.gold).toBeGreaterThanOrEqual(0);
        }
        expect(h.notices.some(n => /could not cover/.test(n.text))).toBe(true);
        expect(h.notices.some(n => /walk out/.test(n.text))).toBe(true);
        expect(Object.values(h.staff).reduce((a, b) => a + b, 0)).toBe(0);
    }, 120000);
});
