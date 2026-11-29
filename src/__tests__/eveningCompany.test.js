// Evening company (player/eveningCompany.js): the day's last hour or two go on
// the people in the character's life, so a Wait keeps ties up and lets them
// grow — within limits that leave the big steps to the player.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { loadData, newGame, endDay } from './playtest/harness.js';
import { EveningCompany } from '../player/eveningCompany.js';
import { StandingOrders } from '../player/standingOrders.js';
import { Relationships } from '../systems/relationships.js';
import { TimeSkip } from '../ui/timeSkip.js';
import { Utils } from '../core/utils.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const fresh = (player) => {
    player.actionPoints = 10;
    Object.assign(player.needs, { hunger: 90, energy: 90, hygiene: 90, comfort: 90, social: 40, fun: 60 });
};

/** A relationship NPC who lives in the town the player stands in. */
function local(world, player, score, extra = {}) {
    const tile = world.getTile(player.q, player.r);
    const npc = Relationships.generateNPC(tile.settlement, world);
    npc.settlementQ = tile.q; npc.settlementR = tile.r;
    npc.lastInteraction = 0;
    Object.assign(npc, extra);
    const rel = Relationships.getRelationship(player, npc.id);
    rel.score = score;
    return { npc, rel, tile };
}

/** Only the people a test makes: none of the start's seeded ties. */
function clean(player) {
    for (const k of Object.keys(player.relationships || {})) delete player.relationships[k];
    player.spouse = null;
    player.children = [];
    if (player.house) player.house.court = [];
}

describe('EveningCompany', () => {
    it('spends the evening with a friend who lives here: regard grows, the drift is stopped', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        clean(player);
        world.day = 200;
        const { npc, rel } = local(world, player, 20);
        fresh(player);
        const social = player.needs.social;
        const res = EveningCompany.run(player, world, { mode: 'kin' });
        expect(res).toBeTruthy();
        expect(res.steps[0].who).toBe(npc.firstName);
        expect(npc.lastInteraction).toBe(200);
        expect(player.actionPoints).toBe(10 - res.apSpent);
        expect(player.needs.social).toBeGreaterThan(social);
        expect(rel.score).not.toBe(20);
    });

    it('never lifts a tie past the cap, and is off when set off', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        clean(player);
        const cap = EveningCompany.config().cap;
        const { rel } = local(world, player, cap);
        for (let d = 0; d < 20; d++) {
            world.day = 300 + d;
            fresh(player);
            EveningCompany.run(player, world, { mode: 'kin' });
        }
        expect(rel.score).toBeLessThanOrEqual(cap);
        EveningCompany.set(player, 'off');
        fresh(player);
        expect(EveningCompany.run(player, world)).toBeNull();
        expect(player.actionPoints).toBe(10);
    });

    it('a month of evenings makes an acquaintance a friend', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        clean(player);
        const { rel } = local(world, player, 12);
        for (let d = 0; d < 30; d++) {
            world.day = 400 + d;
            fresh(player);
            EveningCompany.run(player, world, { mode: 'kin' });
        }
        expect(rel.score).toBeGreaterThanOrEqual(30);
    });

    it('the spouse comes first; a courtship never goes past its cap, and none while married', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        clean(player);
        const capA = EveningCompany.config().courtship.cap;
        const { npc: love, rel: loveRel } = local(world, player, 5);
        loveRel.romantic = true;
        loveRel.affection = capA - 2;
        for (let d = 0; d < 10; d++) {
            world.day = 500 + d;
            fresh(player);
            EveningCompany.run(player, world, { mode: 'all' });
        }
        expect(loveRel.affection).toBe(capA);
        // Married: the spouse first, the old flame left alone
        const { npc: spouse, rel: sRel } = local(world, player, 40);
        player.spouse = spouse.id;
        sRel.affection = 60;
        world.day = 600;
        love.lastInteraction = 0;
        fresh(player);
        const res = EveningCompany.run(player, world, { mode: 'all' });
        expect(res.steps[0].kind).toBe('spouse');
        expect(sRel.affection).toBeGreaterThan(60);
        expect(res.steps.some(s => s.kind === 'courtship')).toBe(false);
    });

    it('draws nothing from the shared stream and is deterministic', () => {
        const once = () => {
            const { world, player } = newGame(4242, { terrainGen: 3 });
            clean(player);
            const { rel } = local(world, player, 15);
            Utils.setSeed(7);
            world.day = 700;
            fresh(player);
            const res = EveningCompany.run(player, world, { mode: 'all' });
            return [res && res.text, rel.score, Utils.random()];
        };
        const a = once();
        Utils.setSeed(7);
        const expected = Utils.random();
        expect(a[2]).toBe(expected);
        expect(once()).toEqual(a);
    });

    it('endOfDay runs it after the standing order, and a skip tallies the evenings', async () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        clean(player);
        const { npc } = local(world, player, 20);
        fresh(player);
        StandingOrders.set(player, 'work');
        const res = StandingOrders.endOfDay(player, world, { upkeepMode: 'upkeep' });
        expect(res.order && res.order.ran).toBe(true);
        expect(res.company && res.company.steps.some(s => s.who === npc.firstName)).toBe(true);
        expect(StandingOrders.endOfDay(player, world, { upkeepMode: 'upkeep', company: false }).company).toBeNull();

        const g = newGame(4242, { terrainGen: 3 });
        clean(g.player);
        local(g.world, g.player, 20);
        g.isProcessingTurn = false;
        g.ui = { showNotification() {}, _logNotification() {} };
        g.eveningCompany = true;
        g.player.needs = { hunger: 100, energy: 100, social: 60, fun: 100, hygiene: 100, comfort: 100 };
        g.player.inventory = { ...(g.player.inventory || {}), bread: 30 };
        g.world.units = [];
        const skip = await TimeSkip.run(g, 3, { runDay: (game) => { game.player.actionPoints = 10; return !(endDay(game) || {}).died; }, yieldFn: () => Promise.resolve() });
        expect(skip.company.evenings).toBeGreaterThan(0);
    });
});
