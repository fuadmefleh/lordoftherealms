// A wait stops for the law's days (ui/timeSkip.js _courtCheck): a rival's
// summons, a hearing or the player's trial a few days off, petitioners and
// cases come to the player's court and their last day — and not for those the
// 'court' standing order will answer where the player stands.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { TimeSkip } from '../ui/timeSkip.js';
import { Petitions } from '../systems/petitions.js';
import { StandingOrders } from '../player/standingOrders.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

const game = () => {
    const g = newGame(4242, { terrainGen: 3 });
    g.ui = { showNotification() {} };
    return g;
};

describe('TimeSkip: the law stops a wait', () => {
    it('a summons, then the hearing three days off', () => {
        const g = game();
        const { world, player } = g;
        player.trials = player.trials || {};
        player.trials.suits = [];
        const before = TimeSkip.snapshot(g);
        player.trials.suits.push({ id: 7, status: 'open', plaintiff: 4, rivalName: 'House Vell', town: 'Aldmere', filed: world.day, hearing: world.day + 9 });
        expect(TimeSkip._courtCheck(g, before).reason).toMatch(/summons: House Vell sues you before the court of Aldmere; the hearing is in 9 days/);
        const mid = TimeSkip.snapshot(g);
        expect(TimeSkip._courtCheck(g, mid)).toBeNull();
        world.day += 6;
        expect(TimeSkip._courtCheck(g, mid).reason).toMatch(/hearing of House Vell's suit against you at|hearing of House Vell's suit against you before the court of Aldmere is in 3 days/);
    });

    it("the player's own trial a few days off", () => {
        const g = game();
        const { world, player } = g;
        player.trials = player.trials || {};
        player.trials.trial = { id: 1, town: 'Aldmere', day: world.day + 10 };
        const before = TimeSkip.snapshot(g);
        expect(TimeSkip._courtCheck(g, before)).toBeNull();
        world.day += 8;
        expect(TimeSkip._courtCheck(g, before).reason).toMatch(/Your trial at Aldmere is in 2 days/);
    });

    it('petitioners arrive and leave unheard; the court order at a seat answers them instead', () => {
        const g = game();
        const { world, player } = g;
        player.house.prestige = 60;
        player.houses = [...(player.houses || []), { q: player.q, r: player.r }];
        player.gold = 400;
        const before = TimeSkip.snapshot(g);
        const pet = Petitions.spawn(player, world, 'cousin_debts', { kind: 'house' });
        expect(TimeSkip._courtCheck(g, before).reason).toMatch(/Petitioners have come to your court/);
        const mid = TimeSkip.snapshot(g);
        world.day = pet.expiresDay - 1;
        expect(TimeSkip._courtCheck(g, mid).reason).toMatch(/leave unheard tomorrow/);
        // With the court order set here, the order will hear them: no stop
        StandingOrders.set(player, 'court');
        expect(TimeSkip._courtCheck(g, before)).toBeNull();
        expect(TimeSkip._courtCheck(g, mid)).toBeNull();
    });

    it('serious notices: a plot uncovered, a realm coveting a holding', () => {
        expect(TimeSkip.isSerious('🕵️ Plot Uncovered', 'warning')).toBe(true);
        expect(TimeSkip.isSerious('⚔️ Mordane Covets Aldmere', 'warning')).toBe(true);
        expect(TimeSkip.isSerious('🍞 Stores Running Low', 'warning')).toBe(true);
    });
});

describe('TimeSkip: letters and court business stop a wait only when asked', () => {
    it('off by default: petitioners and a summons let the wait go on; the own trial still stops it; turned on, they stop it', () => {
        const g = game();
        const { world, player } = g;
        expect(TimeSkip.stopsFor(player)).toEqual({ letters: false, court: false });
        player.house.prestige = 60;
        player.houses = [...(player.houses || []), { q: player.q, r: player.r }];
        player.trials = player.trials || {};
        player.trials.suits = [];
        const before = TimeSkip.snapshot(g);
        Petitions.spawn(player, world, 'cousin_debts', { kind: 'house' });
        player.trials.suits.push({ id: 9, status: 'open', plaintiff: 4, rivalName: 'House Vell', town: 'Aldmere', filed: world.day, hearing: world.day + 9 });
        expect(TimeSkip.check(g, before)).toBeNull();
        expect(TimeSkip.waiting(g).petitions).toBeGreaterThan(0);
        // (your own trial always)
        player.trials.trial = { id: 1, town: 'Aldmere', day: world.day + 2 };
        expect(TimeSkip.check(g, before).reason).toMatch(/Your trial at Aldmere/);
        player.trials.trial = null;
        TimeSkip.setStop(player, 'court', true);
        expect(TimeSkip.check(g, before).reason).toMatch(/summons|Petitioners/);
    });

    it('with the letter stop off, an unanswered letter notice is not raised as serious', () => {
        const g = game();
        const skip = { digest: [] };
        const restore = TimeSkip._capture(g, skip);
        g.ui.showNotification('✉️ A Letter Unanswered', 'The duke is offended.', 'error');
        expect(g.world._interrupts || []).toHaveLength(0);
        TimeSkip.setStop(g.player, 'letters', true);
        g.ui.showNotification('✉️ A Letter Unanswered', 'The duke is offended.', 'error');
        expect(g.world._interrupts.length).toBe(1);
        restore();
    });
});
