/**
 * Sending for a schoolmaster or a master of an empty trade from another town
 * (systems/townSchool.js farCandidates / sendForMaster / onFarArrive,
 * systems/townJobs.js farCandidates / sendForHand / onFarArrive, through
 * systems/farHire.js and player/farCalls.js), and the lesson's recourse where
 * no one in town can teach (systems/literacy.js lessonTerms).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { TownSchool } from '../systems/townSchool.js';
import { TownJobs } from '../systems/townJobs.js';
import { Literacy } from '../systems/literacy.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { FarHire } from '../systems/farHire.js';
import { FarCalls } from '../player/farCalls.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

function person(folk, o) {
    const p = { id: folk.n++, first: o.first || `P${folk.n}`, last: 'Test', gender: 'male', born: 1 - (o.age || 30) * 120, died: null, role: o.role || 'villager', parents: [], kids: [], away: null, log: [], literacy: o.literacy };
    if (o.job) p.job = o.job;
    folk.people.push(p);
    delete folk._index;
    return p;
}

/**
 * Ashford (a town, q 1) with no lettered soul and no smith; Farley (a village,
 * 20 hexes off) with its schoolmaster, another lettered hand, and a master smith
 * (wed, a child at home).
 */
function twoTowns() {
    const folk = { v: 1, q: 1, r: 0, n: 0, people: [], annals: [] };
    for (let i = 0; i < 4; i++) person(folk, { role: 'villager', age: 30 + i, literacy: 5, first: `Plain${i}`, job: { id: 'labourer', rank: 'master', since: 1 } });
    const s = { name: 'Ashford', type: 'town', population: 2000, kingdom: 7, folk, economy: { gold: 5000 }, q: 1, r: 0 };
    const tile = { q: 1, r: 0, terrain: { passable: true }, settlement: s };

    const far = { v: 1, q: 21, r: 0, n: 0, people: [], annals: [] };
    const master = person(far, { role: 'merchant', age: 40, literacy: 85, first: 'Magister' });
    master.teaches = 'schoolmaster';
    far.school = { v: 1, fund: 0, master: master.id, fees: 0, given: 0 };
    person(far, { role: 'merchant', age: 35, literacy: 70, first: 'Clerk' });
    const smith = person(far, { role: 'blacksmith_npc', age: 42, literacy: 10, first: 'Hammer', job: { id: 'smith', rank: 'master', since: 1 - 15 * 120 } });
    const wife = person(far, { role: 'villager', age: 38, first: 'Wife', job: { id: 'labourer', rank: 'master', since: 1 } });
    const kid = person(far, { role: 'child', age: 8, first: 'Kid' });
    smith.spouse = wife.id; wife.spouse = smith.id;
    smith.kids = [kid.id]; wife.kids = [kid.id]; kid.parents = [smith.id, wife.id];
    master.purse = 10; smith.purse = 10;
    const fs = { name: 'Farley', type: 'village', population: 600, kingdom: 7, folk: far, economy: { gold: 3000 }, q: 21, r: 0 };
    const ftile = { q: 21, r: 0, terrain: { passable: true }, settlement: fs };

    const tiles = { '1,0': tile, '21,0': ftile };
    const world = {
        day: 1, width: 200, events: [], generationParams: { seed: 1 },
        getTile: (q, r) => tiles[`${q},${r}`] || null,
        getSettlementViews: () => [s, fs],
        getKingdom: () => null,
    };
    const player = { name: 'Tester', gold: 500, karma: 0, q: 1, r: 0 };
    return { folk, s, tile, far, fs, ftile, world, player, master, smith, wife, kid };
}

describe('Sending for a schoolmaster from afar', () => {
    it('a town with no lettered hand of its own is offered the schoolmaster of another, flagged when the only one', () => {
        const { player, world, s } = twoTowns();
        expect(TownSchool.ownMaster(world, s.folk, world.day)).toBeNull();
        const far = TownSchool.farCandidates(player, world, s);
        expect(far.length).toBeGreaterThanOrEqual(2);
        expect(far[0]).toMatchObject({ town: 'Farley', dist: 20, isMaster: true, onlyMaster: false });
        expect(far[0].name.startsWith('Magister')).toBe(true);
        expect(far[0].total).toBeCloseTo(far[0].travel + TownSchool.farSettle(), 2);
        // (the unlettered smith is never offered)
        expect(far.some(c => c.name.startsWith('Hammer'))).toBe(false);
    });

    it('the lesson names the nearest town with a teacher where no one here can teach', () => {
        const { player, world, s } = twoTowns();
        player.literacy = { lv: 20 };
        const t = Literacy.lessonTerms(player, world, s);
        expect(t.ok).toBe(false);
        expect(t.elsewhere).toMatchObject({ town: 'Farley', dist: 20 });
        expect(t.reason).toMatch(/Farley/);
    });

    it('sending pays their purse; on the day they arrive they keep the school', () => {
        const { player, world, s, folk, master, far } = twoTowns();
        const c = TownSchool.farCandidates(player, world, s)[0];
        const res = TownSchool.sendForMaster(player, world, s, c.q, c.r, c.id);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(500 - c.total, 2);
        expect(master.purse).toBeCloseTo(10 + c.total, 2);
        expect(TownSchool.farComing(player, s)).toBeTruthy();
        expect(TownSchool.sendForMaster(player, world, s, c.q, c.r, c.id).success).toBe(false);
        // (on the road: nothing yet)
        world.day = 1 + c.days - 1;
        FarCalls.processDay(player, world);
        expect(TownSchool.ownMaster(world, folk, world.day)).toBeNull();
        world.day = 1 + c.days;
        const out = FarCalls.processDay(player, world);
        expect(out.arrived).toHaveLength(1);
        const m = TownSchool.ownMaster(world, folk, world.day);
        expect(m).toBeTruthy();
        expect(m.teaches).toBe('schoolmaster');
        expect(m.from && m.from.town).toBe('Farley');
        expect(m.literacy).toBe(85);
        expect(folk.school.master).toBe(m.id);
        expect(TownSchool.farComing(player, s)).toBeNull();
        // (Farley's school falls to its other lettered hand)
        const fm = TownSchool.ownMaster(world, far, world.day);
        expect(fm && fm.first).toBe('Clerk');
    });

    it('called off, they stay at home and may be asked again', () => {
        const { player, world, s, master } = twoTowns();
        const c = TownSchool.farCandidates(player, world, s)[0];
        TownSchool.sendForMaster(player, world, s, c.q, c.r, c.id);
        expect(TownSchool.callOffMaster(player, world, s).success).toBe(true);
        expect(master.farCall).toBeUndefined();
        expect(player.farCalls).toHaveLength(0);
        world.day = 1 + c.days;
        FarCalls.processDay(player, world);
        expect(master.away).toBeNull();
        expect(TownSchool.farCandidates(player, world, s)[0].id).toBe(master.id);
    });
});

describe('Sending for a master of an empty trade', () => {
    it('the empty smithy is offered the master smith of another town, the only one there', () => {
        const { player, world, s } = twoTowns();
        expect(TownJobs.farGap(player, world, s, 'smith')).toBeGreaterThan(0);
        const far = TownJobs.farCandidates(player, world, s, 'smith');
        expect(far).toHaveLength(1);
        expect(far[0]).toMatchObject({ town: 'Farley', rank: 'master', onlyHand: true });
        expect(far[0].total).toBeCloseTo(far[0].travel + TownJobs.farSettle('master'), 2);
    });

    it('sending pays their purse; on arrival they take up the trade at their rank and the vacancy clears', () => {
        const { player, world, s, folk, smith } = twoTowns();
        folk.vacant = { smith: 1 };
        const c = TownJobs.farCandidates(player, world, s, 'smith')[0];
        const res = TownJobs.sendForHand(player, world, s, 'smith', c.q, c.r, c.id);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(500 - c.total, 2);
        expect(smith.purse).toBeCloseTo(10 + c.total, 2);
        expect(res.coming).toMatchObject({ purpose: 'trade', job: 'smith', rank: 'master' });
        // (one on the way fills the gap: no one else is offered)
        expect(TownJobs.farGap(player, world, s, 'smith')).toBe(0);
        expect(TownJobs.farCandidates(player, world, s, 'smith')).toHaveLength(0);
        world.day = 1 + c.days;
        const out = FarCalls.processDay(player, world);
        expect(out.arrived).toHaveLength(1);
        const np = folk.people.find(p => p.from && p.from.town === 'Farley' && p.role === 'blacksmith_npc');
        expect(np).toBeTruthy();
        expect(np.job).toMatchObject({ id: 'smith', rank: 'master' });
        expect(np.job.since).toBeLessThan(world.day);
        expect(folk.vacant.smith).toBeUndefined();
        // (the family came with them)
        expect(folk.people.filter(p => p.from && p.from.town === 'Farley')).toHaveLength(3);
        expect(TownJobs.farComing(player, s)).toHaveLength(0);
    });

    it('called off, the smith stays home', () => {
        const { player, world, s, smith } = twoTowns();
        const c = TownJobs.farCandidates(player, world, s, 'smith')[0];
        const res = TownJobs.sendForHand(player, world, s, 'smith', c.q, c.r, c.id);
        expect(TownJobs.callOffHand(player, world, res.coming.key).success).toBe(true);
        expect(smith.farCall).toBeUndefined();
        world.day = 1 + c.days;
        FarCalls.processDay(player, world);
        expect(smith.away).toBeNull();
        expect(smith.job.id).toBe('smith');
    });
});

describe('Far hire of a schoolmaster in a generated world', () => {
    it('a town stripped of its lettered folk sends for one from another town, who arrives and keeps the school', async () => {
        await loadData();
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const views = world.getSettlementViews().filter(v => v.type === 'town' || v.type === 'city');
        expect(views.length).toBeGreaterThan(1);
        const s = views[0];
        Townsfolk.seed(s, world, { q: s.q, r: s.r });
        const folk = s.folk;
        for (const p of folk.people) { p.literacy = 0; delete p.teaches; if (p.role === 'priest') p.role = 'villager'; }
        folk.school = null;
        expect(TownSchool.ownMaster(world, folk, world.day)).toBeNull();
        const far = TownSchool.farCandidates(player, world, s);
        expect(far.length).toBeGreaterThan(0);
        const c = far[0];
        expect(c.town).not.toBe(s.name);
        player.gold = 1000;
        const { at, p: them } = FarHire.person(world, { q: c.q, r: c.r, pid: c.id });
        Townsfolk.purse(at.folk, them, world);
        const before = them.purse || 0;
        expect(TownSchool.sendForMaster(player, world, s, c.q, c.r, c.id).success).toBe(true);
        expect(them.purse).toBeCloseTo(before + c.total, 2);
        world.day += c.days;
        const out = FarCalls.processDay(player, world);
        expect(out.arrived).toHaveLength(1);
        const m = TownSchool.ownMaster(world, folk, world.day);
        expect(m && m.teaches).toBe('schoolmaster');
        expect(m.from && m.from.town).toBe(c.town);
    }, 120000);
});
