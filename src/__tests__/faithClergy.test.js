/**
 * Clergy of the player's own religion (player/faithClergy.js): ordaining a
 * devout, lettered convert where the faith has a hold, the monthly stipend
 * purse to purse (and renouncing unpaid), the daily sermons raising the
 * faith's share, the cap on how many, keeping your own temple first, and a
 * missionary sent to another town (systems/farHire.js → player/farCalls.js).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { FaithClergy } from '../player/faithClergy.js';
import { FarCalls } from '../player/farCalls.js';
import { TempleKeeping } from '../player/templeKeeping.js';
import { Religion } from '../systems/religion.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

function person(folk, o) {
    const p = { id: folk.n++, first: o.first || `P${folk.n}`, last: 'Test', gender: 'male', born: 1 - (o.age || 30) * 120, died: null, role: o.role || 'villager', parents: [], kids: [], away: null, log: [], literacy: o.literacy, devout: o.devout };
    folk.people.push(p);
    delete folk._index;
    return p;
}

/** Ashford, where the Way holds most of the town; Farley, 20 hexes off, where it holds none. */
function setup({ presence = 0.95 } = {}) {
    const folk = { v: 1, q: 1, r: 0, n: 0, people: [], annals: [] };
    const saint = person(folk, { role: 'merchant', age: 40, literacy: 80, devout: 0.2, first: 'Saint' });
    const dull = person(folk, { role: 'farmer', age: 35, literacy: 5, devout: 0.2, first: 'Dull' });
    const kid = person(folk, { role: 'child', age: 8, literacy: 50, devout: 0.2, first: 'Kid' });
    const s = { name: 'Ashford', type: 'village', population: 1000, kingdom: 7, folk, economy: { gold: 5000 } };
    const tile = { q: 1, r: 0, terrain: { passable: true }, settlement: s };
    const far = { v: 1, q: 21, r: 0, n: 0, people: [], annals: [] };
    person(far, { role: 'villager', age: 30, literacy: 20, first: 'Local' });
    const fs = { name: 'Farley', type: 'village', population: 600, kingdom: 7, folk: far, economy: { gold: 3000 } };
    const ftile = { q: 21, r: 0, terrain: { passable: true }, settlement: fs };
    const k = { id: 7, name: 'Valdoria', isAlive: true, temples: [], religion: { faithId: 'solaris', piety: 40 } };
    const tiles = { '1,0': tile, '21,0': ftile };
    const world = {
        day: 1, width: 200, events: [], generationParams: { seed: 1 },
        getTile: (q, r) => tiles[`${q},${r}`] || null, getKingdom: id => (id === 7 ? k : null),
        getSettlementViews: () => [tile, ftile].map(t => ({ q: t.q, r: t.r, name: t.settlement.name })),
    };
    const player = {
        name: 'Tester', gold: 500, karma: 20, faith: 5,
        religion: { name: 'The Way', tenets: [], followers: 0, buildings: [], influence: 0, founded: true, presence: { '1,0': presence } },
    };
    return { folk, s, tile, far, fs, ftile, world, player, saint, dull, kid };
}

describe('FaithClergy — ordaining', () => {
    it('offers devout, lettered grown converts; never the unlettered or a child; none without a hold', () => {
        const { player, world, tile, saint } = setup();
        const c = FaithClergy.candidates(player, world, tile);
        expect(c.map(x => x.id)).toContain(saint.id);
        expect(c.some(x => x.name.startsWith('Dull') || x.name.startsWith('Kid'))).toBe(false);
        const none = setup({ presence: 0.01 });
        expect(FaithClergy.candidates(none.player, none.world, none.tile)).toHaveLength(0);
    });

    it('ordains: marked clergy, first month paid into their purse; the cap holds', () => {
        const { player, world, tile, saint } = setup();
        saint.purse = 5;
        const C = FaithClergy.config();
        const res = FaithClergy.ordain(player, world, tile, saint.id);
        expect(res.success).toBe(true);
        expect(saint.clergy).toMatchObject({ faith: 'The Way', since: 1 });
        expect(player.gold).toBeCloseTo(500 - C.stipend, 2);
        expect(saint.purse).toBeCloseTo(5 + C.stipend, 2);
        expect(FaithClergy.priests(player)).toHaveLength(1);
        expect(FaithClergy.maxPriests(player)).toBeGreaterThanOrEqual(1);
        expect(FaithClergy.candidates(player, world, tile).some(x => x.id === saint.id)).toBe(false);
        // (a second, past the cap: one devoted town, no followers → base + 1)
        const max = FaithClergy.maxPriests(player);
        const extra = [];
        for (let i = 0; i < max + 1; i++) extra.push(person(tile.settlement.folk, { role: 'merchant', age: 30 + i, literacy: 90, devout: 0.3, first: `Monk${i}` }));
        const ok = extra.map(p => FaithClergy.ordain(player, world, tile, p.id));
        expect(ok.filter(r => r.success)).toHaveLength(max - 1);
        expect(ok[ok.length - 1].reason).toMatch(/only/);
    });

    it('preaches daily: the faith\'s share and followers grow; the stipend is paid monthly, and unpaid they renounce', () => {
        const { player, world, tile, saint } = setup();
        expect(FaithClergy.ordain(player, world, tile, saint.id).success).toBe(true);
        player.religion.presence['1,0'] = 0.2; // (the hold slips; the priest keeps the orders)
        const before = Religion.getPresence(player.religion, 1, 0);
        const C = FaithClergy.config();
        let paidAt = null;
        for (let d = 2; d <= 1 + C.payDays; d++) {
            world.day = d;
            const g = player.gold;
            FaithClergy.processDay(player, world);
            if (player.gold < g) paidAt = d;
        }
        expect(Religion.getPresence(player.religion, 1, 0)).toBeGreaterThan(before);
        expect(player.religion.followers).toBeGreaterThan(0);
        expect(paidAt).toBe(1 + C.payDays);
        player.gold = 0;
        let notes = [];
        for (let d = 2 + C.payDays; d <= 1 + C.payDays * (C.missedToLeave + 1); d++) {
            world.day = d;
            notes = notes.concat(FaithClergy.processDay(player, world).notices);
        }
        expect(notes.some(n => n.title === 'A Priest Renounces')).toBe(true);
        expect(saint.clergy).toBeUndefined();
        expect(FaithClergy.priests(player)).toHaveLength(0);
    });

    it('a priest who dies is struck from the book', () => {
        const { player, world, tile, saint } = setup();
        FaithClergy.ordain(player, world, tile, saint.id);
        saint.died = 2;
        world.day = 2;
        const out = FaithClergy.processDay(player, world);
        expect(out.notices[0].text).toMatch(/has died/);
        expect(FaithClergy.priests(player)).toHaveLength(0);
    });

    it('your own temple offers your clergy first, at the reduced wage', () => {
        const { player, world, tile, saint, folk } = setup();
        person(folk, { role: 'priest', age: 50, first: 'Father' });
        tile.religiousBuilding = { type: 'temple', name: 'Temple', icon: '⛪', religion: 'The Way', underConstruction: false, builtBy: 'player' };
        player.religion.buildings = [{ q: 1, r: 0, type: 'temple' }];
        FaithClergy.ordain(player, world, tile, saint.id);
        const c = TempleKeeping.candidates(player, world, tile);
        expect(c[0]).toMatchObject({ id: saint.id, kind: 'priest', clergy: true, quality: 1 });
        const town = c.find(x => x.name.startsWith('Father'));
        expect(c[0].wage).toBeLessThan(town.wage);
    });
});

describe('FaithClergy — missions', () => {
    it('lists towns without the faith first; sends a priest who arrives and preaches there', () => {
        const { player, world, tile, saint, far } = setup();
        saint.purse = 0;
        FaithClergy.ordain(player, world, tile, saint.id);
        const e = FaithClergy.priests(player)[0];
        const targets = FaithClergy.missionTargets(player, world, e.key);
        expect(targets[0]).toMatchObject({ name: 'Farley', presence: 0 });
        const t = targets[0];
        const gold = player.gold;
        const res = FaithClergy.sendMission(player, world, e.key, t.q, t.r);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(gold - t.travel, 2);
        expect(saint.purse).toBeCloseTo(FaithClergy.config().stipend + t.travel, 2);
        expect(player.farCalls).toHaveLength(1);
        expect(player.farCalls[0].purpose).toBe('mission');
        // On the road: no sermons at home
        world.day = 2;
        const p0 = Religion.getPresence(player.religion, 1, 0);
        FaithClergy.processDay(player, world);
        expect(Religion.getPresence(player.religion, 1, 0)).toBe(p0);
        // Arrival
        world.day = 1 + t.days;
        const fc = FarCalls.processDay(player, world);
        expect(fc.arrived).toEqual([expect.objectContaining({ purpose: 'mission', title: '⛪ The Missionary Arrives' })]);
        expect(e).toMatchObject({ q: 21, r: 0, town: 'Farley', mission: null });
        const np = far.people.find(p => p.id === e.pid);
        expect(np.clergy).toMatchObject({ faith: 'The Way' });
        expect(saint.clergy).toBeUndefined();
        const seeded = Religion.getPresence(player.religion, 21, 0);
        expect(seeded).toBeGreaterThan(0);
        world.day += 1;
        FaithClergy.processDay(player, world);
        expect(Religion.getPresence(player.religion, 21, 0)).toBeGreaterThan(seeded);
    });

    it('a mission called off leaves them at home, still preaching', () => {
        const { player, world, tile, saint } = setup();
        FaithClergy.ordain(player, world, tile, saint.id);
        const e = FaithClergy.priests(player)[0];
        const t = FaithClergy.missionTargets(player, world, e.key)[0];
        FaithClergy.sendMission(player, world, e.key, t.q, t.r);
        expect(FaithClergy.callOffMission(player, world, e.key).success).toBe(true);
        expect(player.farCalls).toHaveLength(0);
        expect(saint.farCall).toBeUndefined();
        expect(e.mission).toBeNull();
        expect(FaithClergy.dismiss(player, world, e.key).success).toBe(true);
        expect(saint.clergy).toBeUndefined();
    });
});
