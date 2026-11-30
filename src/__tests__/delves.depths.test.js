// Delves, the depths: light, hazards between chambers, tool-gated choices, the party, resuming a
// half-explored site, cleared sites that fill again, bandit dens that raid, seams that open a mine,
// leads to other sites (data/delveDepths.json, systems/delves.js).

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Delves } from '../systems/delves.js';
import { Relationships } from '../systems/relationships.js';
import { Companions } from '../systems/companions.js';
import { Player } from '../player/player.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

const T = (id) => ({ id, passable: true });

function makeWorld(day = 10) {
    const tiles = new Map();
    const world = {
        day, width: 40, height: 40, kingdoms: [], units: [], events: [], tiles: [],
        getTile: (q, r) => tiles.get(`${q},${r}`) || null,
        getKingdom: () => null,
        getAllSettlements: () => [],
        getSettlementViews: () => [],
        _tiles: tiles,
    };
    return world;
}

function addPoi(world, q, r, type, terrain = 'grassland', extra = {}) {
    const tile = { q, r, terrain: T(terrain), improvement: { type, name: `Test ${type} ${q}`, icon: '?', explored: false, founded: 300, ...extra } };
    world._tiles.set(`${q},${r}`, tile);
    (world.tiles[r] = world.tiles[r] || [])[q] = tile;
    return tile;
}

function addTown(world, q, r, gold = 1000) {
    const settlement = { name: 'Testby', economy: { gold }, population: 100 };
    const tile = { q, r, terrain: T('grassland'), settlement };
    world._tiles.set(`${q},${r}`, tile);
    (world.tiles[r] = world.tiles[r] || [])[q] = tile;
    const views = world.getSettlementViews();
    world.getSettlementViews = () => [...views, { q, r, name: 'Testby' }];
    return settlement;
}

function makePlayer() {
    const p = new Player();
    p.maxHealth = 1000;
    p.health = 1000;
    p.movementRemaining = 80;
    p.q = 3; p.r = 3;
    p.inventory = {};
    return p;
}

beforeEach(() => {
    Delves._live = new Map();
    Utils.setSeed(5);
});

describe('delve depths content', () => {
    it('is valid and joined to the kinds', () => {
        expect(Delves.validate()).toEqual([]);
        expect(Delves.KINDS.mine.chambers).toContain('seam_face');
        expect(Delves.CHAMBERS.locked_vault_door).toBeTruthy();
        expect(Object.keys(Delves.HAZARDS).length).toBeGreaterThanOrEqual(5);
        for (const o of Object.values(Delves.DEPTHS.occupants)) expect(Delves.CHAMBERS[o.chamber]).toBeTruthy();
    });
});

describe('light', () => {
    it('lights a supply from the packs on entering, burns it over chambers, and the dark makes checks harder', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.inventory = { torch: 1 };
        const tile = addPoi(w, 3, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        expect(p.inventory.torch).toBeUndefined();
        expect(a.dark).toBe(false);
        expect(a.light).toBe(1); // a torch lasts two chambers
        const choice = { check: { base: 0.5 } };
        const lit = Delves.chance(p, choice, 0, 0);
        Delves._enterChamber(p, a); // second chamber, still burning
        expect(a.dark).toBe(false);
        Delves._enterChamber(p, a); // spent, no more supplies
        expect(a.dark).toBe(true);
        expect(Delves.chance(p, choice, 0, 0)).toBeCloseTo(lit - Delves.depthCfg().light.darkPenalty, 5);
    });

    it('a lantern needs its oil, and oil needs a lantern', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.inventory = { lamp_oil: 2 };
        const a = Delves.start(p, w, addPoi(w, 3, 3, 'ruins')).delve;
        expect(a.dark).toBe(true);
        expect(p.inventory.lamp_oil).toBe(2);
        p.delves.active = null;
        p.inventory = { lamp_oil: 2, lantern: 1 };
        const b = Delves.start(p, w, addPoi(w, 4, 4, 'ruins')).delve;
        expect(b.dark).toBe(false);
        expect(p.inventory.lamp_oil).toBe(1);
    });
});

describe('tool-gated choices', () => {
    it('a choice that needs tools is shut until you carry them, and keeps them', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.inventory = { torch: 1 };
        const tile = addPoi(w, 3, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        a.plan[0] = 'locked_vault_door';
        const pick = () => Delves.describeChoices(p).find(c => c.id === 'pick');
        expect(pick().can.ok).toBe(false);
        expect(pick().can.reason).toMatch(/tools/);
        p.inventory.tools = 1;
        expect(pick().can.ok).toBe(true);
        Delves.choose(p, w, 'pick');
        expect(p.inventory.tools).toBe(1);
    });
});

describe('hazards', () => {
    it('a hazard stops the way, is dealt with, and then the chamber is still there', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.inventory = { torch: 3 };
        const tile = addPoi(w, 3, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        a.phase = 'hazard';
        a.hazard = 'rival_delvers';
        const idx = a.index;
        expect(Delves.currentChamber(p).hazard).toBe(true);
        const res = Delves.choose(p, w, 'hide');
        expect(res.success).toBe(true);
        expect(res.hazard).toBe(true);
        expect(a.index).toBe(idx);
        expect(a.phase).toBe('chamber');
        expect(Delves.currentChamber(p).hazard).toBeUndefined();
        expect(p.delves.stats.hazards).toBe(1);
    });

    it('rolls a hazard on pressing on, only for kinds it fits', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.inventory = { torch: 5 };
        const tile = addPoi(w, 3, 3, 'ruins', 'desert');
        const a = Delves.start(p, w, tile).delve;
        expect(a.kind).toBe('tomb');
        a.phase = 'between';
        a.index = 1;
        let seen = new Set();
        for (let i = 0; i < 60; i++) {
            a.phase = 'between';
            a.hazard = null;
            const r = Delves.pressOn(p);
            if (r.hazard) seen.add(a.hazard);
        }
        expect(seen.size).toBeGreaterThan(0);
        expect(seen.has('flooding')).toBe(false); // not in a tomb
    });
});

describe('the party', () => {
    it('hiring a hand pays the nearest town, and the hand goes down and can be lost', () => {
        const w = makeWorld();
        const town = addTown(w, 4, 3, 500);
        const p = makePlayer();
        p.gold = 100;
        p.inventory = { torch: 2 };
        const tile = addPoi(w, 3, 3, 'ruins');
        const res = Delves.hireHand(p, w, tile);
        expect(res.success).toBe(true);
        expect(p.gold).toBe(100 - Delves.depthCfg().party.hand.fee);
        expect(town.economy.gold).toBe(500 + Delves.depthCfg().party.hand.fee);
        const a = Delves.start(p, w, tile).delve;
        expect(a.party.length).toBe(1);
        expect(a.party[0].hired).toBe(true);
        const base = Delves.chance({ ...p, delves: { active: null } }, { check: { base: 0.5 } }, 0, 0);
        expect(Delves.chance(p, { check: { base: 0.5 } }, 0, 0)).toBeGreaterThan(base);
        const lines = [];
        Delves._hurtParty(p, w, a, { partyHurt: 1 }, 0, 0, lines);
        expect(a.party[0].hurt).toBe(true);
        Delves._hurtParty(p, w, a, { partyFall: 1 }, 0, 0, lines);
        expect(a.party.length).toBe(0);
        expect(p.delves.stats.fallen).toBe(1);
        expect(a.haul.fallen.length).toBe(1);
    });

    it('cannot hire without gold or without a town near', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.gold = 5;
        const tile = addPoi(w, 3, 3, 'ruins');
        expect(Delves.hireHand(p, w, tile).success).toBe(false);
        p.gold = 500;
        expect(Delves.hireHand(p, w, tile).success).toBe(false);
        expect(p.gold).toBe(500);
    });
});

describe('persistence of a site', () => {
    it('a site you turned back from can be gone down into again from where you stopped', () => {
        const w = makeWorld();
        const p = makePlayer();
        p.inventory = { torch: 5 };
        const tile = addPoi(w, 3, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        const plan = a.plan.slice();
        const first = Delves.describeChoices(p).find(c => c.can.ok);
        Delves.choose(p, w, first.id);
        if (p.delves.active) {
            Delves.retreat(p, w);
            expect(tile.improvement.explored).toBe(true);
            expect(Delves.canResume(tile)).toBe(true);
            const again = Delves.start(p, w, tile);
            expect(again.success).toBe(true);
            expect(again.resumed).toBe(true);
            expect(again.delve.plan).toEqual(plan);
            expect(again.delve.index).toBe(1);
        }
    });

    it('a cleared site is not resumable and stays cleared', () => {
        const w = makeWorld();
        const p = makePlayer();
        const tile = addPoi(w, 3, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        a.index = a.plan.length;
        Delves.finish(p, w, 'cleared');
        expect(Delves.canResume(tile)).toBe(false);
        expect(tile.improvement.depths.cleared).toBe(true);
        expect(p.delves.cleared.map(c => c.key)).toEqual(['3,3']);
        expect(p.delves.log.length).toBeGreaterThan(0);
        expect(Delves.start(p, w, tile).success).toBe(false);
    });
});

describe('cleared sites fill again', () => {
    function cleared(w, p, tile) {
        const a = Delves.start(p, w, tile).delve;
        a.index = a.plan.length;
        Delves.finish(p, w, 'cleared');
    }

    it('after a while something moves in, and its den is the first hall', () => {
        const w = makeWorld(100);
        const p = makePlayer();
        p.inventory = { torch: 3 };
        const tile = addPoi(w, 3, 3, 'ruins');
        cleared(w, p, tile);
        // too soon: nothing
        w.day = 110;
        Delves.processDay(w, p);
        expect(p.delves.occupied.length).toBe(0);
        w.day = 400;
        for (let i = 0; i < 400 && !p.delves.occupied.length; i++) Delves.processDay(w, p);
        expect(p.delves.occupied.length).toBe(1);
        expect(tile.improvement.explored).toBe(false);
        const occ = p.delves.occupied[0].occupant;
        expect(Delves.isDelveSite(tile)).toBe(true);
        expect(w.events.length).toBeGreaterThan(0);
        const a = Delves.start(p, w, tile).delve;
        expect(a.occupant).toBe(occ);
        expect(a.plan[0]).toBe(Delves.DEPTHS.occupants[occ].chamber);
        // driving them out lifts the penalty and the site is theirs no more
        const clean = Delves.chance(p, { check: { base: 0.5 } }, 0, 0);
        Delves._applyOutcome(p, w, { driveOut: true }, 0);
        expect(Delves.chance(p, { check: { base: 0.5 } }, 0, 0)).toBeGreaterThan(clean);
        Delves.finish(p, w, 'retreat');
        expect(tile.improvement.depths.occupant).toBe(null);
        expect(p.delves.occupied.length).toBe(0);
    });

    it('a bandit den raids the nearest town, and the coin goes into the site, not into thin air', () => {
        const w = makeWorld(100);
        const town = addTown(w, 5, 3, 1000);
        const p = makePlayer();
        const tile = addPoi(w, 3, 3, 'ruins');
        const stock = Delves.stockOf(w, tile);
        p.delves = Delves._blank();
        p.delves.occupied.push({ key: '3,3', q: 3, r: 3, kind: 'ruins', name: 'Test', occupant: 'bandits', day: 90 });
        tile.improvement.depths = { occupant: 'bandits' };
        const before = town.economy.gold + stock.gold;
        for (let i = 0; i < 300; i++) Delves.processDay(w, p);
        expect(town.economy.gold).toBeLessThan(1000);
        expect(town.economy.gold + stock.gold).toBeCloseTo(before, 5);
    });
});

describe('finds that matter', () => {
    it('a marked seam opens a real mine: the old vein is on the tile for the first town to strike', () => {
        const w = makeWorld();
        const p = makePlayer();
        const tile = addPoi(w, 3, 3, 'cave', 'mountain', { ore: 'iron' });
        const a = Delves.start(p, w, tile).delve;
        expect(a.kind).toBe('mine');
        Delves._applyOutcome(p, w, { seam: true }, 0);
        a.index = a.plan.length;
        const sum = Delves.finish(p, w, 'cleared');
        expect(tile._oldVein).toBe('iron_mine');
        expect(tile.improvement.vein).toBe('iron_mine');
        expect(sum.extra.join(' ')).toMatch(/seam/);
        expect(p.delves.stats.seams).toBe(1);
    });

    it('a lead names the nearest other site and hands you a map to it', () => {
        const w = makeWorld();
        const p = makePlayer();
        const tile = addPoi(w, 3, 3, 'ruins');
        addPoi(w, 9, 3, 'ruins');
        addPoi(w, 6, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        const lead = Delves._lead(p, w, a);
        expect(lead && lead.q).toBe(6);
        expect(p.delves.leads.length).toBe(1);
        expect(a.haul.leads.length).toBe(1);
        // never the same lead twice
        expect(Delves._lead(p, w, a).q).toBe(9);
    });
});

describe('the hurt after the delve', () => {
    const mender = () => {
        const w = makeWorld(50);
        const p = makePlayer();
        p.inventory = { torch: 3 };
        const tile = addPoi(w, 3, 3, 'ruins');
        const a = Delves.start(p, w, tile).delve;
        a.index = 1;
        a.party = [
            { id: 'npc-1', name: 'Brann', hurt: true, hired: false },
            { id: 'npc-2', name: 'Wyn', hurt: false, hired: false },
            { id: 'hand-1', name: 'Odo', hurt: true, hired: true },
        ];
        return { w, p, a };
    };

    it('a companion hurt below keeps to camp for days, then goes down again; a hired hand is just paid off', () => {
        const { w, p } = mender();
        const sum = Delves.finish(p, w, 'retreat');
        expect(sum.wounded.map(x => x.name)).toEqual(['Brann']);
        const wound = p.delves.wounded.find(x => x.id === 'npc-1');
        const [lo, hi] = Delves.depthCfg().party.woundDays;
        expect(wound.untilDay - 50).toBeGreaterThanOrEqual(lo);
        expect(wound.untilDay - 50).toBeLessThanOrEqual(hi);
        expect(p.delves.wounded.find(x => x.id === 'hand-1')).toBeUndefined();
        const spy = vi.spyOn(Relationships, 'getTravelPartyMembers').mockReturnValue([{ id: 'npc-1', firstName: 'Brann' }, { id: 'npc-2', firstName: 'Wyn' }]);
        try {
            expect(Delves._muster(p).map(m => m.name)).toEqual(['Wyn']);
            w.day = wound.untilDay;
            Delves.processDay(w, p);
            expect(p.delves.wounded).toEqual([]);
            expect(Delves._muster(p).map(m => m.name)).toEqual(['Brann', 'Wyn']);
        } finally { spy.mockRestore(); }
    });

    it('a wound can leave a limp: the companion helps a little less for good', () => {
        const { w, p } = mender();
        const npc = { id: 'npc-1', firstName: 'Brann', isAlive: true };
        const spy = vi.spyOn(Relationships, 'getNPC').mockReturnValue(npc);
        const P = Delves.depthCfg().party;
        const was = P.limpChance;
        P.limpChance = 1;
        try {
            Companions.ensure(npc);
            const before = Companions.effectiveness(p, npc);
            const sum = Delves.finish(p, w, 'retreat');
            expect(sum.wounded[0].limp).toBe(true);
            expect(npc.companion.limp).toBe(true);
            expect(Companions.effectiveness(p, npc)).toBeCloseTo(before * 0.85, 5);
        } finally { P.limpChance = was; spy.mockRestore(); }
    });
});
