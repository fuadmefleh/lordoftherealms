/**
 * Sending for a child's tutor or a seat's steward from another town
 * (systems/raising.js farTutorCandidates / sendForTutor / onFarArrive,
 * systems/stewards.js farCandidates / sendFor / onFarArrive), through
 * systems/farHire.js and the day's arrivals in player/farCalls.js.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Raising } from '../systems/raising.js';
import { Stewards } from '../systems/stewards.js';
import { Upbringing } from '../systems/upbringing.js';
import { Relationships } from '../systems/relationships.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { FarHire } from '../systems/farHire.js';
import { FarCalls } from '../player/farCalls.js';
import { ActionMenu } from '../ui/actionMenu/index.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
});
beforeEach(() => {
    Relationships._npcs = [];
});

/** A real world, the player standing in its first town with a child of eight at home. */
function setup(seed = 11) {
    const { world, player } = newGame(seed, { terrainGen: 3 });
    const v = world.getSettlementViews().find(x => x && Number.isFinite(x.q) && world.getTile(x.q, x.r) && world.getTile(x.q, x.r).settlement);
    player.q = v.q;
    player.r = v.r;
    const home = world.getTile(v.q, v.r);
    if (!home.settlement.folk) Townsfolk.seed(home.settlement, world, { q: v.q, r: v.r });
    player.gold = 5000;
    const child = { id: 'kid1', firstName: 'Wren', age: 8, gender: 'female', isAlive: true, skills: {}, traits: [] };
    player.children = [child];
    Upbringing.ensure(child);
    return { world, player, home, child };
}

/** The person a far candidate stands for, and their purse. */
function personOf(world, q, r, pid) {
    const { at, p } = FarHire.person(world, { q, r, pid });
    return { folk: at && at.folk, p };
}

describe('A tutor sent for from afar', () => {
    it('offers lettered teachers of other towns, paid into their purse, who come and take up the lessons', () => {
        const { world, player, home, child } = setup();
        const far = Raising.farTutorCandidates(player, world, child.id);
        expect(far.length).toBeGreaterThan(0);
        for (const c of far) {
            expect(c.kind).toBe('far');
            expect(c.q === home.q && c.r === home.r).toBe(false);
            expect(c.total).toBeCloseTo(c.wage + c.travel, 2);
        }
        const c = far[0];
        const { folk, p } = personOf(world, c.q, c.r, c.pid);
        Townsfolk.purse(folk, p, world);
        const purse0 = p.purse || 0;
        const gold0 = player.gold;
        const res = Raising.sendForTutor(player, world, child.id, c.folkUid);
        expect(res.success).toBe(true);
        // every coin of the journey and the first month goes into their own purse
        expect(player.gold).toBeCloseTo(gold0 - c.total, 2);
        expect(p.purse).toBeCloseTo(purse0 + c.total, 2);
        expect(p.farCall).toBeTruthy();
        expect(Raising.tutorComing(player, child.id)).toBe(res.coming);
        // (no second sending while one is on the way; no tutor yet)
        expect(Raising.sendForTutor(player, world, child.id, c.folkUid).success).toBe(false);
        expect(Upbringing.ensure(child).tutor).toBeFalsy();

        world.day = res.coming.arrives;
        const out = FarCalls.processDay(player, world);
        expect(out.arrived.length).toBe(1);
        expect(Raising.tutorComing(player, child.id)).toBeNull();
        const t = Upbringing.ensure(child).tutor;
        expect(t).toBeTruthy();
        expect(t.kind).toBe('person');
        expect(t.wage).toBe(c.wage);
        // the tutor is the person on the home town's roll now (moved with their household)
        const npc = Relationships.getNPC(t.npcId);
        expect(npc.folkUid.startsWith(`${home.q},${home.r}#`)).toBe(true);
        const found = Relationships.folkPerson(world, npc.folkUid);
        expect(found.settlement).toBe(home.settlement);
        // the first month was paid with the journey: none charged again on arrival
        expect(player.gold).toBeCloseTo(gold0 - c.total, 2);
    });

    it('called off, they stay at home and keep what was paid', () => {
        const { world, player, child } = setup();
        const c = Raising.farTutorCandidates(player, world, child.id)[0];
        const { p } = personOf(world, c.q, c.r, c.pid);
        const gold0 = player.gold;
        expect(Raising.sendForTutor(player, world, child.id, c.folkUid).success).toBe(true);
        const kept = p.purse;
        expect(Raising.callOffTutor(player, world, child.id).success).toBe(true);
        expect(p.farCall).toBeUndefined();
        expect(FarHire.pending(player, { purpose: 'tutor' }).length).toBe(0);
        expect(p.purse).toBe(kept);
        expect(player.gold).toBeCloseTo(gold0 - c.total, 2);
    });
});

describe('A steward sent for from afar', () => {
    it('offers the able of other towns at a higher wage, and appoints them over the seat on arrival', () => {
        const { world, player, home } = setup(13);
        player.settlements = [{ q: home.q, r: home.r }];
        const seat = Stewards.seats(player, world).find(s => s.kind === 'holding');
        expect(seat).toBeTruthy();
        const far = Stewards.farCandidates(player, world, seat.id);
        expect(far.length).toBeGreaterThan(0);
        for (const c of far) {
            expect(c.key.startsWith('far:')).toBe(true);
            expect(c.far.town).not.toBe(home.settlement.name);
        }
        const c = far[0];
        const { folk, p } = personOf(world, c.far.q, c.far.r, c.far.pid);
        Townsfolk.purse(folk, p, world);
        const purse0 = p.purse || 0;
        const gold0 = player.gold;
        const res = Stewards.sendFor(player, world, seat.id, c.key);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(gold0 - c.cost, 2);
        expect(p.purse).toBeCloseTo(purse0 + c.cost, 2);
        // the seat stays as it was until they come, and is not filled over their head
        expect(Stewards.office(player, seat)).toBeFalsy();
        expect(Stewards.coming(player, seat.id)).toBe(res.coming);
        Stewards.fillVacant(player, world);
        expect(Stewards.office(player, seat)).toBeFalsy();

        world.day = res.coming.arrives;
        const out = FarCalls.processDay(player, world);
        expect(out.arrived.length).toBe(1);
        const office = Stewards.office(player, Stewards.seat(player, world, seat.id));
        expect(office).toBeTruthy();
        expect(office.kind).toBe('townsfolk');
        expect(office.wage).toBe(c.wage);
        expect(office.st.honesty).toBe(c.honesty);
        // st.folkUid points at their NEW record, on the seat's own roll
        expect(office.st.folkUid.startsWith(`${home.q},${home.r}#`)).toBe(true);
        const found = Relationships.folkPerson(world, office.st.folkUid);
        expect(found.settlement).toBe(home.settlement);
        expect(Relationships.getNPC(office.id).folkUid).toBe(office.st.folkUid);
    });
});

describe('The panels', () => {
    it('show who would come from afar, and who is on the way with a call-off', () => {
        const { world, player, home, child } = setup(13);
        player.settlements = [{ q: home.q, r: home.r }];
        let html = '';
        const game = { player, world, ui: { showCustomPanel: (t, h) => { html = h; }, showNotification: () => {}, updateStats: () => {} } };
        const seat = Stewards.seats(player, world).find(s => s.kind === 'holding');
        ActionMenu.showStewards(game, 'appoint', seat.id);
        expect(html).toContain('Send for one from afar');
        ActionMenu.stewardsAct(game, 'sendFor', seat.id, Stewards.farCandidates(player, world, seat.id)[0].key);
        expect(html).toContain('is on the way');
        expect(html).toContain('callOff');
        const rows = ActionMenu._raisingTutorRows(game, child);
        expect(rows.some(r => r && typeof r === 'object' && /^Send for /.test(r.name))).toBe(true);
        expect(Raising.sendForTutor(player, world, child.id, Raising.farTutorCandidates(player, world, child.id)[0].folkUid).success).toBe(true);
        const rows2 = ActionMenu._raisingTutorRows(game, child);
        expect(rows2.some(r => r && /on the way/.test(r.name))).toBe(true);
        expect(rows2.some(r => r && /callOffFar/.test(r.attrs || ''))).toBe(true);
    });
});
