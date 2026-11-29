// The standing orders added 2026-11-28 (player/standingOrders.js): craft,
// study, court, farm and traps — each the game's own action at its own cost
// (Crafting.craft, Books.read / Literacy.takeLesson, Petitions.rule /
// Trials.rule, Crops.harvest / water, FishTraps.haul / RiverNets.haul /
// SeasonalWork.tendTrapLine), and an order that can't run says why.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { StandingOrders } from '../player/standingOrders.js';
import { Crafting } from '../player/crafting.js';
import { Petitions } from '../systems/petitions.js';
import { Crops } from '../systems/crops.js';
import { FishTraps } from '../systems/fishTraps.js';
import { Books } from '../systems/books.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const fresh = (player) => {
    player.actionPoints = 10;
    Object.assign(player.needs, { hunger: 90, energy: 90, hygiene: 90, comfort: 90, social: 90, fun: 90 });
    player.health = player.maxHealth || 100;
};
function moveTo(world, player, pred) {
    const t = world.tiles.flat().find(x => x && x.terrain && x.terrain.passable && pred(x));
    expect(t, 'a tile to stand on').toBeTruthy();
    player.q = t.q; player.r = t.r;
    return t;
}

describe('StandingOrders: the new orders', () => {
    it('lists every new order, data-driven, in the menu', () => {
        const ids = StandingOrders.list().map(o => o.id);
        for (const id of ['craft', 'study', 'court', 'farm', 'traps']) {
            expect(ids).toContain(id);
            const d = StandingOrders.def(id);
            expect(d.name.length).toBeGreaterThan(2);
            expect(d.desc.length).toBeGreaterThan(10);
        }
        const { player } = newGame(4242, { terrainGen: 3 });
        expect(StandingOrders.set(player, 'court').ok).toBe(true);
    });

    it('craft: the best recipe the packs hold, through Crafting.craft; a forge piece wants a town', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        moveTo(world, player, t => !t.settlement);
        fresh(player);
        player.inventory = { grain: 4, dried_meat: 4 };
        StandingOrders.set(player, 'craft');
        const plan = StandingOrders.plan(player, world);
        expect(plan.ok).toBe(true);
        const xp = (player.crafting && player.crafting.xp) || 0;
        const res = StandingOrders.run(player, world);
        expect(res.ran).toBe(true);
        expect(player.actionPoints).toBe(10 - StandingOrders.config().craft.ap);
        // the makings were used (made, or spoiled), and the hand learnt
        expect((player.inventory.grain || 0) + (player.inventory.dried_meat || 0)).toBeLessThan(8);
        expect(player.crafting.xp).toBeGreaterThan(xp);
        // A chosen smithing recipe can't be worked in the wilds
        const smith = Crafting.recipes().find(r => r.smith);
        expect(StandingOrders.setRecipe(player, smith.id).ok).toBe(true);
        for (const [id, n] of Object.entries(smith.ingredients)) player.inventory[id] = n;
        const p2 = StandingOrders.plan(player, world, { ap: 10 });
        expect(p2.ok).toBe(false);
        expect(p2.why).toMatch(/forge|workshop/);
        expect(StandingOrders.setRecipe(player, null).ok).toBe(true);
        // Nothing to make
        player.inventory = {};
        expect(StandingOrders.plan(player, world, { ap: 10 }).why).toMatch(/Nothing/);
    });

    it('study: a sitting with a town\'s books; unlettered, a lesson or why not', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const tile = world.getTile(player.q, player.r);
        expect(tile.settlement).toBeTruthy();
        fresh(player);
        player.literacy = { lv: 80, of: String(player.name || player.firstName || ''), lessonDay: null, schools: [] };
        StandingOrders.set(player, 'study');
        const res = StandingOrders.run(player, world);
        expect(res.ran, res.text).toBe(true);
        expect(res.text).toMatch(/read on in|finished/);
        const st = Books.state(player);
        expect(Object.values(st.progress).some(v => v > 0) || st.finished.length > 0).toBe(true);
        // The day's sittings spent: not again today
        fresh(player);
        expect(StandingOrders.plan(player, world).ok).toBe(false);
        // Unlettered: a lesson (if the town keeps a teacher), else the reason
        player.literacy.lv = 5;
        player.gold = 500;
        const p = StandingOrders.plan(player, world, { ap: 10 });
        if (p.ok) expect(p.label).toMatch(/lesson/);
        else expect(p.why).toMatch(/teach|school|letters/i);
        // The wilds: no books
        moveTo(world, player, t => !t.settlement);
        player.literacy.lv = 80;
        expect(StandingOrders.plan(player, world, { ap: 10 }).why).toMatch(/no books/);
    });

    it('court: petitions answered by the policy at a seat; nowhere else, nothing waiting', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        fresh(player);
        StandingOrders.set(player, 'court');
        expect(StandingOrders.plan(player, world).ok).toBe(false);
        // A House of standing, a house of its own here: a seat of court
        player.house.prestige = 60;
        player.houses = [...(player.houses || []), { q: player.q, r: player.r }];
        player.gold = 400;
        expect(StandingOrders.plan(player, world).why).toMatch(/No petitioners/);
        const pet = Petitions.spawn(player, world, 'cousin_debts', { kind: 'house' });
        expect(pet).toBeTruthy();
        // justice: the cousin set to work (justice +2) over paying his debts or disowning him
        expect(StandingOrders.petitionChoice(player, pet).id).toBe('work');
        const gold = player.gold;
        const res = StandingOrders.run(player, world);
        expect(res.ran, res.text).toBe(true);
        expect(Petitions.pending(player).length).toBe(0);
        expect(Petitions.history(player).slice(-1)[0]).toMatchObject({ outcome: 'ruled', choiceId: 'work' });
        expect(player.gold).toBeLessThan(gold);
        // ...and never out of the last of the purse
        const pet2 = Petitions.spawn(player, world, 'cousin_debts', { kind: 'house' });
        player.gold = 60;
        expect(StandingOrders.petitionChoice(player, pet2).id).toBe('disown');
    });

    it('court: a case judged without blood; one where a right is demanded waits', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const c = { id: 1, severity: 2, proof: 3, crime: 'theft', crimeLabel: 'theft', accused: { name: 'Wat', pid: 1 }, town: 'Testby', kingdomId: null };
        const v = StandingOrders.caseVerdict(player, world, c);
        expect(v).toBeTruthy();
        expect(['fine', 'stocks', 'jail']).toContain(v.id);
        expect(StandingOrders.caseVerdict(player, world, { ...c, proof: 1 }).id).toBe('acquit');
        expect(StandingOrders.caseVerdict(player, world, { ...c, demand: { kind: 'combat' } })).toBeNull();
        expect(StandingOrders.caseVerdict(player, world, { ...c, severity: 4 }).id).not.toMatch(/hang|scaffold|maim/);
    });

    it('court: the policy is the player\'s own choice, kept on the order; the data\'s when none is chosen', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const ids = StandingOrders.courtPolicies().map(p => p.id);
        expect(ids).toEqual(expect.arrayContaining(['justice', 'mercy', 'severity', 'piety', 'generosity', 'thrift']));
        expect(ids.some(id => id.startsWith('_'))).toBe(false);
        // (the data's default)
        expect(StandingOrders.courtPolicy(player)).toBe(StandingOrders.config().court.policy);
        expect(StandingOrders.setCourtPolicy(player, 'no-such').ok).toBe(false);
        StandingOrders.set(player, 'court');
        expect(StandingOrders.setCourtPolicy(player, 'severity')).toEqual({ ok: true, policy: 'severity' });
        expect(player.standingOrder).toMatchObject({ id: 'court', policy: 'severity' });
        // the handler reads it: severity convicts on thin proof, and as harshly as allowed
        const c = { id: 1, severity: 2, proof: 1, crime: 'theft', crimeLabel: 'theft', accused: { name: 'Wat', pid: 1 }, town: 'Testby', kingdomId: null };
        const harsh = StandingOrders.caseVerdict(player, world, c);
        expect(harsh && harsh.id).not.toBe('acquit');
        StandingOrders.setCourtPolicy(player, 'mercy');
        expect(StandingOrders.caseVerdict(player, world, c).id).toBe('acquit');
        const mild = StandingOrders.caseVerdict(player, world, { ...c, proof: 3 });
        StandingOrders.setCourtPolicy(player, 'severity');
        const hard = StandingOrders.caseVerdict(player, world, { ...c, proof: 3 });
        const harshOf = (v) => ['acquit', 'fine', 'stocks', 'jail', 'exile'].indexOf(v.id);
        expect(harshOf(hard)).toBeGreaterThan(harshOf(mild));
        // a petition answered by the policy chosen: thrift takes the cheapest road
        player.house.prestige = 60;
        player.gold = 400;
        const pet = Petitions.spawn(player, world, 'cousin_debts', { kind: 'house' });
        StandingOrders.setCourtPolicy(player, 'justice');
        expect(StandingOrders.petitionChoice(player, pet).id).toBe('work');
        StandingOrders.setCourtPolicy(player, 'thrift');
        const thrifty = StandingOrders.petitionChoice(player, pet);
        const gold = (ch) => Number((ch.effects && ch.effects.gold) || 0);
        const def = Petitions.defOf(pet);
        expect(gold(thrifty)).toBe(Math.max(...def.choices.filter(ch => Petitions.canChoose(player, pet, ch).ok).map(gold)));
        // cleared: back to the data's, and the order and its other choices kept
        expect(StandingOrders.setCourtPolicy(player, null).policy).toBe(StandingOrders.config().court.policy);
        expect(player.standingOrder.policy).toBeUndefined();
        expect(player.standingOrder.id).toBe('court');
    });

    it('farm: the ripe brought in, the dry watered; nothing here, nothing to do', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const tile = world.getTile(player.q, player.r);
        fresh(player);
        StandingOrders.set(player, 'farm');
        expect(StandingOrders.plan(player, world).ok).toBe(false);
        const crop = Crops.crop('wheat');
        const plot = Crops.plot(player, tile.q, tile.r, true);
        const g = Crops.growDays(crop);
        plot.cells['1,1'] = { crop: 'wheat', sownDay: 0, growth: g, wetDays: g, days: g, dry: 0, watered: false, ripeDays: 0, dead: null, lastDay: world.day };
        plot.cells['2,1'] = { crop: 'wheat', sownDay: 0, growth: 1, wetDays: 1, days: 1, dry: 1, watered: false, ripeDays: 0, dead: null, lastDay: world.day };
        const grain = (player.inventory && player.inventory.grain) || 0;
        const res = StandingOrders.run(player, world);
        expect(res.ran, res.text).toBe(true);
        expect(player.inventory.grain).toBeGreaterThan(grain);
        expect(plot.cells['1,1'].crop).toBeNull();
        // (a town's wells water the growing row, unless the rain did)
        if (!Crops.rainedOn(world, tile.q, tile.r)) expect(plot.cells['2,1'].watered).toBe(true);
        expect(player.actionPoints).toBe(10 - StandingOrders.config().farm.ap);
    });

    it('traps: a fish trap here hauled into the packs; no traps, no order', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        fresh(player);
        StandingOrders.set(player, 'traps');
        expect(StandingOrders.plan(player, world).why).toMatch(/no fish traps/);
        const now = world.day * 24 + StandingOrders.config().traps.hour;
        const st = FishTraps.state(world);
        st.traps.push({ id: 991, q: player.q, r: player.r, x: 0, y: 0, water: 'river', current: 0, set: now - 30, lastHour: now, checked: now - 30, bait: null, catch: [{ itemId: 'fish', species: 'trout', qty: 2 }], wear: 0, place: 'here', news: [] });
        const fish = (player.inventory && player.inventory.fish) || 0;
        const res = StandingOrders.run(player, world);
        expect(res.ran, res.text).toBe(true);
        expect(player.inventory.fish).toBe(fish + 2);
        expect(FishTraps.find(world, 991).catch.length).toBe(0);
        expect(res.text).toMatch(/took 2 fish/);
    });
});
