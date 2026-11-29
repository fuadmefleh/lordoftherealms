/**
 * Nobody comes from nowhere: every person who turns up on a town's roster
 * existed somewhere real first.
 *   - a migration flow from a town keeping no roster to one that does: the
 *     sending town's people are reckoned and real households of theirs move
 *     (systems/migration.js _moveFolk), never families made up;
 *   - a match met elsewhere: a real unwed person of another town comes to wed
 *     (systems/townsfolk.js _outsiderMatch → answerCalls → _fetchSpouse), else
 *     one of the town's own;
 *   - those who left for another town settle there once every town has lived
 *     the day, walked or not (answerCalls takes the inboxes);
 *   - a camp of newcomers who came without households is peopled by real
 *     households of the towns they came from (systems/arrivalCamps.js), its
 *     lots held by real owner households (systems/townOwners.js records), as
 *     are a suburb's plots (systems/townSprawl.js);
 *   - a dawn village budded off a village keeping no roster is as many as
 *     left it, named once its roster is reckoned (world/dawn.js).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Migration } from '../systems/migration.js';
import { ArrivalCamps } from '../systems/arrivalCamps.js';
import { TownSprawl } from '../systems/townSprawl.js';
import { TownOwners } from '../systems/townOwners.js';

const Y = 120;

function makeWorld(seed = 4242, towns = null) {
    const list = towns || [
        { name: 'Ashford', type: 'town', q: 5, r: 7, population: 400 },
        { name: 'Highmere', type: 'city', q: 9, r: 7, population: 2000 },
    ];
    return {
        day: 1, baseYear: 853, width: 200, generationParams: { seed }, activeEvents: [], towns: list,
        getSettlementViews: () => list, getKingdom: () => null,
        getTile: (q, r) => { const s = list.find(t => t.q === q && t.r === r); return s ? { q, r, settlement: s } : null; },
    };
}

const unwed = (folk, p, day) => {
    const sp = Townsfolk.get(folk, p.spouse);
    const a = Townsfolk.age(p, day);
    return (!sp || sp.died != null) && a >= 20 && a <= 40 && p.role !== 'priest' && p.role !== 'noble';
};

describe('migration from a town keeping no roster', () => {
    it("reckons the sending town's people and moves real households of theirs", () => {
        const world = makeWorld(11);
        const [to, from] = world.towns;
        Townsfolk.seed(to, world, { q: to.q, r: to.r });
        expect(from.folk).toBeUndefined();
        const n = Math.ceil(from.population / 4);
        const moved = Migration._moveFolk(world, from, to, n, 'better', 'migrants', world.day);
        expect(from.folk && Array.isArray(from.folk.people)).toBe(true);
        expect(moved.length).toBeGreaterThan(0);
        const n0 = to.folk.people.length;
        Migration._place(world, to, moved, from, world.day);
        const came = to.folk.people.slice(n0);
        expect(came.length).toBe(moved.reduce((t, h) => t + h.people.length, 0));
        for (const p of came) {
            expect(p.from.town).toBe('Highmere');
            const old = Townsfolk.get(from.folk, p.from.id);
            expect(old.first).toBe(p.first);
            expect(old.away && old.away.mig).toBeTruthy();
        }
    });

    it("past the week's reckoning, only the head count moves — no one is made up", () => {
        const world = makeWorld(12);
        const [to, from] = world.towns;
        Townsfolk.seed(to, world, { q: to.q, r: to.r });
        const n0 = to.folk.people.length;
        const moved = Migration._moveFolk(world, from, to, 500, 'better', 'migrants', world.day, null, { n: 0 });
        expect(moved).toEqual([]);
        expect(from.folk).toBeUndefined();
        expect(to.folk.people.length).toBe(n0);
    });
});

describe('a match met elsewhere', () => {
    it('is one of the other town\'s real unwed, who comes off their roster to wed', () => {
        const world = makeWorld(21);
        const [a, b] = world.towns;
        for (const t of world.towns) Townsfolk.seed(t, world, { q: t.q, r: t.r });
        const day = world.day;
        const who = Townsfolk.residents(a.folk).find(p => unwed(a.folk, p, day));
        expect(who).toBeTruthy();
        const g = who.gender === 'male' ? 'female' : 'male';
        expect(Townsfolk._outsiderMatch(world, a, a.folk, who, g, b, day, () => {})).toBe(true);
        expect(a.folk.calls.some(c => c.wed === who.id)).toBe(true);
        const n0 = a.folk.people.length;
        Townsfolk.answerCalls(world, null);
        const sp = Townsfolk.get(a.folk, who.spouse);
        expect(sp).toBeTruthy();
        expect(sp.id).toBeGreaterThanOrEqual(n0);
        expect(sp.gender).toBe(g);
        expect(sp.from.town).toBe('Highmere');
        const old = Townsfolk.get(b.folk, sp.from.id);
        expect(old.away.nid).toBe(sp.id);
        expect(old.first).toBe(sp.first);
        expect(a.folk.annals.some(e => e.k === 'wed' && e.a === who.id && e.b === sp.id && e.x === 'Highmere')).toBe(true);
    });

    it('with no other town about: one of their own town\'s, no newcomer', () => {
        const world = makeWorld(22, [{ name: 'Ashford', type: 'city', q: 5, r: 7, population: 2000 }]);
        const [a] = world.towns;
        Townsfolk.seed(a, world, { q: a.q, r: a.r });
        const day = world.day;
        const pool = Townsfolk.residents(a.folk).filter(p => unwed(a.folk, p, day));
        const who = pool.find(p => pool.some(o => o.gender !== p.gender));
        if (!who) return;
        const n0 = a.folk.people.length;
        const done = Townsfolk._outsiderMatch(world, a, a.folk, who, who.gender === 'male' ? 'female' : 'male', null, day, () => {});
        expect(a.folk.people.length).toBe(n0);
        if (done) {
            const sp = Townsfolk.get(a.folk, who.spouse);
            expect(sp.id).toBeLessThan(n0);
            expect(sp.spouse).toBe(who.id);
        }
    });

    it('over the years every spouse on the roster was a real person first; the shared RNG is never drawn', () => {
        Utils.setSeed(5);
        const expected = Utils.random();
        Utils.setSeed(5);
        const world = makeWorld(23);
        for (const t of world.towns) Townsfolk.seed(t, world, { q: t.q, r: t.r });
        const firstIds = new Map(world.towns.map(t => [t.name, t.folk.n]));
        while (world.day < 1 + 6 * Y) { world.day++; Townsfolk.processDay(world, null); }
        expect(Utils.random()).toBe(expected);
        for (const t of world.towns) {
            for (const p of t.folk.people) {
                if (p.id < firstIds.get(t.name)) continue;
                // (everyone added since: born here of parents here, come from a real roster, or one of the town's own named)
                const born = (p.parents || []).length > 0 && p.log.every(e => e.k !== 'arrived');
                const moved = p.from && p.from.id != null && world.towns.some(o => o.name === p.from.town && Townsfolk.get(o.folk, p.from.id));
                expect(born || moved || p.local != null).toBe(true);
            }
        }
    });
});

describe('those who leave for another town', () => {
    it('settle on its roster once every town has lived the day, walked or not', () => {
        const world = makeWorld(31);
        const [a, b] = world.towns;
        for (const t of world.towns) Townsfolk.seed(t, world, { q: t.q, r: t.r });
        const p = Townsfolk.residents(a.folk).find(x => unwed(a.folk, x, world.day) && !(x.kids || []).length);
        expect(Townsfolk._queueTo(world, a, a.folk, [p], b, 'left', world.day)).toBe(true);
        expect(b.folk.inbox.length).toBe(1);
        Townsfolk.answerCalls(world, null);
        expect(b.folk.inbox).toBeUndefined();
        const there = b.folk.people.find(x => x.from && x.from.town === 'Ashford' && x.from.id === p.id);
        expect(there).toBeTruthy();
        expect(p.away.nid).toBe(there.id);
    });
});

describe('camps and suburbs', () => {
    beforeAll(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });

    it("a camp's newcomers without households are real households of the town they came from", () => {
        const world = makeWorld(41);
        const [s, src] = world.towns;
        Townsfolk.seed(s, world, { q: s.q, r: s.r });
        s.growth = { arr: [[1, 60, 'Highmere', 'migrants', 1]] };
        const camp = { id: 'c1', since: world.day, n: 60, housed: 0, from: 'Highmere', hh: [], lots: [], next: world.day + 7 };
        const n0 = s.folk.people.length;
        const got = ArrivalCamps._realCampers(s, s.folk, camp, 12, { world, day: world.day, player: null });
        expect(got).toBeGreaterThan(0);
        expect(src.folk && Array.isArray(src.folk.people)).toBe(true);
        const came = s.folk.people.slice(n0);
        expect(came.length).toBe(got);
        for (const p of came) {
            expect(p.from.town).toBe('Highmere');
            expect(Townsfolk.get(src.folk, p.from.id).away.nid).toBe(p.id);
            expect(p.mig && p.mig.d).toBe(world.day);
        }
    });

    it("a camp's lot is held by a real household: its own, else one of the camp's named in turn", () => {
        const world = makeWorld(42);
        const [s] = world.towns;
        Townsfolk.seed(s, world, { q: s.q, r: s.r });
        const hs = Migration.households(s.folk, world.day).slice(0, 2);
        const camp = { id: 'c1', hh: hs.map(g => ({ head: g[0].id, ids: g.map(p => p.id), lot: null })), lots: [] };
        const own = ArrivalCamps._lotOwner(s, camp, camp.hh[0], s.folk);
        expect(own.kind).toBe('folk');
        expect(own.folkId).toBe(camp.hh[0].head);
        expect(TownOwners.key(own)).toBe(`townsman:${s.q},${s.r}:${camp.hh[0].head}`);
        const spare = ArrivalCamps._lotOwner(s, camp, null, s.folk);
        expect(camp.hh.map(h => h.head)).toContain(spare.folkId);
        expect(ArrivalCamps._lotOwner(s, { hh: [], lots: [] }, null, s.folk)).toBeNull();
    });

    it("a suburb's plots are held by real households of the town's roster", () => {
        const world = makeWorld(43);
        const [s] = world.towns;
        const owners = TownSprawl._suburbOwners(world, s, ['s1a', 's1b', 's1c'], world.day);
        expect(s.folk && Array.isArray(s.folk.people)).toBe(true);
        expect(owners.size).toBe(3);
        for (const o of owners.values()) {
            expect(o.kind).toBe('folk');
            const p = Townsfolk.get(s.folk, o.folkId);
            expect(p && p.died == null).toBe(true);
            expect(o.ids).toContain(p.id);
        }
    });
});

describe('a dawn village budded off a village keeping no roster', () => {
    beforeAll(async () => {
        if (!DataLoader._gamedata) { DataLoader.clearCache(); await DataLoader.initializeAll(); }
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    it('is every one who left it — no more — and its people are named as come from there', async () => {
        const { World } = await import('../world/world.js');
        const { Dawn } = await import('../world/dawn.js');
        const { Hex } = await import('../core/hex.js');
        Utils.setSeed(77);
        const world = new World(80, 60);
        world.generate({ seed: 3131, kingdomCount: 4, startYear: 1, terrainGen: 3 });
        const clans = () => world.units.filter(u => u.type === 'clan' && !u.destroyed);
        const clan = clans()[0];
        const tile = world.getTile(clan.q, clan.r);
        Dawn.foundVillage(world, clan, tile);
        const v = tile.settlement;
        v.population = 600;
        expect(v.folk).toBeUndefined();
        for (const u of clans()) u.destroyed = true;
        const others = world.getAllSettlements().filter(x => x.q !== tile.q || x.r !== tile.r);
        const keep = [];
        for (const x of others) { const t = world.getTile(x.q, x.r); keep.push([t, t.settlement]); t.settlement = null; }
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();
        const spy = vi.spyOn(Utils, 'random').mockReturnValue(0.01);
        try { Dawn._bud(world); } finally { spy.mockRestore(); }
        for (const [t, x] of keep) t.settlement = x;
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();
        const bud = clans().find(u => u.budOf && u.budOf.q === tile.q && u.budOf.r === tile.r);
        expect(bud).toBeTruthy();
        expect(bud.population).toBe(Dawn.budSize({ population: 600 }));
        expect(v.population).toBe(600 - bud.population);
        const site = world.tiles.flat().find(t => t.terrain.passable && !t.settlement && !t.improvement && t.regionId === tile.regionId
            && Hex.wrappingOffsetDistance(t.q, t.r, tile.q, tile.r, world.width) >= 6 && Dawn.canSettle(world, t));
        expect(site).toBeTruthy();
        bud.q = site.q; bud.r = site.r;
        Dawn.foundVillage(world, bud, site);
        const nv = site.settlement;
        expect(nv.population).toBe(bud.population);
        expect(nv.settledFrom.name).toBe(v.name);
        const folk = Townsfolk.seed(nv, world, { q: site.q, r: site.r });
        const founders = folk.people.filter(p => p.born < nv.settledFrom.d);
        expect(founders.length).toBeGreaterThan(0);
        for (const p of founders) {
            expect(p.from.town).toBe(v.name);
            expect(p.log.some(e => e.k === 'arrived' && e.x === v.name)).toBe(true);
        }
    });

    it('a bud takes a share of its village, at least a clan, never more than half', async () => {
        const { Dawn } = await import('../world/dawn.js');
        expect(Dawn.budSize({ population: 400 })).toBe(100);
        expect(Dawn.budSize({ population: 1000 })).toBe(250);
        expect(Dawn.budSize({ population: 100 })).toBe(40);
        expect(Dawn.budSize({ population: 50 })).toBe(25);
    });
});
