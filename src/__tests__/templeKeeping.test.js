/**
 * Keeping the player's temples (player/templeKeeping.js): hire a keeper from the
 * town (a priest first), the wage paid monthly and walking out unpaid, the
 * faithful's offerings out of the town's purse into the coffer, taking or giving
 * the coffer, a keeper's conversion, a world faith's standing, and the parish
 * school a priest-keeper keeps in a town with no priest.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { TempleKeeping } from '../player/templeKeeping.js';
import { Devotion } from '../systems/devotion.js';
import { TownSchool } from '../systems/townSchool.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

function person(folk, o) {
    const p = { id: folk.n++, first: o.first || `P${folk.n}`, last: 'Test', gender: 'male', born: 1 - (o.age || 30) * 120, died: null, role: o.role || 'villager', parents: [], kids: [], away: null, log: [], literacy: o.literacy };
    folk.people.push(p);
    delete folk._index;
    return p;
}

/** A town of the realm that keeps solaris, with your temple to it; `priest`: a priest lives there. */
function setup({ priest = true, faith = 'solaris' } = {}) {
    const folk = { v: 1, q: 1, r: 0, n: 0, people: [], annals: [] };
    if (priest) person(folk, { role: 'priest', age: 50, first: 'Father' });
    person(folk, { role: 'merchant', age: 40, literacy: 80, first: 'Mara' });
    person(folk, { role: 'farmer', age: 35, literacy: 5, first: 'Dull' });
    const s = { name: 'Ashford', type: 'village', population: 1000, kingdom: 7, folk, economy: { gold: 5000 } };
    const k = { id: 7, name: 'Valdoria', isAlive: true, temples: [], religion: { faithId: faith, piety: 40 } };
    const tile = { q: 1, r: 0, terrain: { passable: true }, settlement: s };
    tile.religiousBuilding = { type: 'temple', name: 'Temple', icon: '⛪', religion: 'The Solar Covenant', faithId: 'solaris', patron: 'player', underConstruction: false, realmTemple: 7, dedicated: 1, level: 1 };
    const world = { day: 1, events: [], generationParams: { seed: 1 }, getTile: (q, r) => (q === 1 && r === 0 ? tile : null), getKingdom: id => (id === 7 ? k : null) };
    const player = { name: 'Tester', gold: 500, karma: 0, religion: null, devotion: { faithId: 'solaris', faithSince: 1, standing: {}, temples: [{ q: 1, r: 0, type: 'temple', faithId: 'solaris' }] } };
    return { folk, s, k, tile, world, player };
}

describe('TempleKeeping', () => {
    it('offers the priest first, then the lettered; never the unlettered', () => {
        const { player, world, tile } = setup();
        const c = TempleKeeping.candidates(player, world, tile);
        expect(c[0].kind).toBe('priest');
        expect(c.some(x => x.name.startsWith('Mara') && x.kind === 'lay')).toBe(true);
        expect(c.some(x => x.name.startsWith('Dull'))).toBe(false);
    });

    it('hiring pays the first month into the keeper\'s purse; unpaid, they walk out', () => {
        const { player, world, tile, folk } = setup();
        const c = TempleKeeping.candidates(player, world, tile)[0];
        const res = TempleKeeping.hire(player, world, tile, c.id);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(500 - c.wage, 2);
        const p = folk.people.find(x => x.id === c.id);
        expect(p.servesTemple).toBeTruthy();
        player.gold = 0;
        const C = TempleKeeping.config();
        let left = [];
        for (let d = 2; d <= 1 + C.payDays * (C.missedToLeave + 1); d++) {
            world.day = d;
            left = left.concat(TempleKeeping.processDay(player, world).left);
        }
        expect(left.some(l => l.why === 'unpaid')).toBe(true);
        expect(tile.religiousBuilding.keeper).toBeUndefined();
        expect(p.servesTemple).toBeUndefined();
    });

    it('a kept temple gathers more offerings than an untended box, out of the town\'s purse', () => {
        const a = setup();
        const b = setup();
        TempleKeeping.hire(b.player, b.world, b.tile, TempleKeeping.candidates(b.player, b.world, b.tile)[0].id);
        b.player.gold = 10000;
        for (let d = 2; d <= 11; d++) { a.world.day = d; b.world.day = d; TempleKeeping.processDay(a.player, a.world); TempleKeeping.processDay(b.player, b.world); }
        expect(b.tile.religiousBuilding.coffer).toBeGreaterThan(a.tile.religiousBuilding.coffer);
        expect(a.tile.religiousBuilding.coffer).toBeGreaterThan(0);
        expect(a.s.economy.gold).toBeCloseTo(5000 - a.tile.religiousBuilding.coffer, 2);
    });

    it('the coffer goes to your purse, or to the poor for karma', () => {
        const { player, tile, s } = setup();
        tile.religiousBuilding.coffer = 60;
        const g = TempleKeeping.giveCoffer(player, tile);
        expect(g.success).toBe(true);
        expect(g.karma).toBeGreaterThan(0);
        expect(s.economy.gold).toBeCloseTo(5060, 2);
        tile.religiousBuilding.coffer = 30;
        const before = player.gold;
        expect(TempleKeeping.takeCoffer(player, tile).amount).toBe(30);
        expect(player.gold).toBeCloseTo(before + 30, 2);
    });

    it('a keeper raises your standing with the world faith and keeps the realm\'s piety', () => {
        const { player, world, tile, k } = setup();
        TempleKeeping.hire(player, world, tile, TempleKeeping.candidates(player, world, tile)[0].id);
        for (let d = 2; d <= 20; d++) { world.day = d; TempleKeeping.processDay(player, world); }
        expect(Devotion.standing(player, 'solaris')).toBeGreaterThan(0);
        expect(k.religion.piety).toBeGreaterThan(40);
    });

    it('a priest keeping it is the parish teacher of a town with no priest of its own', () => {
        const { player, world, tile, folk } = setup({ priest: false });
        expect(TownSchool.priest(folk)).toBe(null);
        const c = TempleKeeping.candidates(player, world, tile)[0];
        TempleKeeping.hire(player, world, tile, c.id);
        expect(TownSchool.priest(folk).id).toBe(c.id);
    });

    it('speeds conversion around your own religion\'s temple only while kept', () => {
        const rb = { keeper: null };
        expect(TempleKeeping.conversionMult(rb)).toBe(1);
        rb.keeper = { quality: 1 };
        expect(TempleKeeping.conversionMult(rb)).toBeGreaterThan(1);
    });

    it('someone else\'s temple is not yours to keep', () => {
        const { player, world, tile } = setup();
        player.devotion.temples = [];
        expect(TempleKeeping.isMine(player, tile)).toBe(false);
        expect(TempleKeeping.hire(player, world, tile, 0).success).toBe(false);
    });
});

describe('TempleKeeping — sending for a priest from afar', () => {
    /** Your temple in priestless Ashford; a priest (wed, a child at home) in Farley, 20 hexes off. */
    function twoTowns({ wild = false } = {}) {
        const base = setup({ priest: false });
        const { tile, player } = base;
        const far = { v: 1, q: 21, r: 0, n: 0, people: [], annals: [] };
        const father = person(far, { role: 'priest', age: 45, first: 'Anselm' });
        const wife = person(far, { role: 'villager', age: 40, first: 'Wife' });
        const kid = person(far, { role: 'child', age: 8, first: 'Kid' });
        father.spouse = wife.id; wife.spouse = father.id;
        father.kids = [kid.id]; wife.kids = [kid.id]; kid.parents = [father.id, wife.id];
        father.purse = 10;
        const fs = { name: 'Farley', type: 'village', population: 600, kingdom: 7, folk: far, economy: { gold: 3000 } };
        const ftile = { q: 21, r: 0, terrain: { passable: true }, settlement: fs };
        if (wild) { delete tile.settlement; }
        const tiles = { '1,0': tile, '21,0': ftile };
        const views = () => [ftile, ...(tile.settlement ? [tile] : [])].map(t => ({ q: t.q, r: t.r, name: t.settlement.name }));
        const world = { ...base.world, width: 200, getTile: (q, r) => tiles[`${q},${r}`] || null, getSettlementViews: views };
        return { ...base, world, far, father, wife, kid, ftile, player };
    }

    it('lists priests of other towns with the road, the wage and the cost', () => {
        const { player, world, tile } = twoTowns();
        expect(TempleKeeping.candidates(player, world, tile).some(c => c.kind === 'priest')).toBe(false);
        const far = TempleKeeping.farCandidates(player, world, tile);
        expect(far).toHaveLength(1);
        expect(far[0]).toMatchObject({ town: 'Farley', dist: 20, onlyPriest: true });
        expect(far[0].days).toBeGreaterThan(1);
        expect(far[0].total).toBeCloseTo(far[0].wage + far[0].travel, 2);
    });

    it('pays the road and first month into their purse; they arrive with their family and keep the temple', () => {
        const { player, world, tile, far, father, folk } = twoTowns();
        const c = TempleKeeping.farCandidates(player, world, tile)[0];
        const res = TempleKeeping.sendFor(player, world, tile, c.q, c.r, c.id);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(500 - c.total, 2);
        expect(father.purse).toBeCloseTo(10 + c.total, 2);
        expect(tile.religiousBuilding.keeperComing).toBeTruthy();
        expect(TempleKeeping.farCandidates(player, world, tile)).toHaveLength(0); // (already called)
        // On the road: no keeper yet
        world.day = 1 + c.days - 1;
        TempleKeeping.processDay(player, world);
        expect(tile.religiousBuilding.keeper).toBeFalsy();
        world.day = 1 + c.days;
        const out = TempleKeeping.processDay(player, world);
        expect(out.arrived).toEqual([expect.objectContaining({ name: c.name, from: 'Farley' })]);
        const k = tile.religiousBuilding.keeper;
        expect(k).toMatchObject({ kind: 'priest', quality: 1, wage: c.wage });
        // They live in Ashford now, with wife and child; Farley marks them gone, purse and all
        const np = folk.people.find(p => p.id === k.pid);
        expect(np.role).toBe('priest');
        expect(np.servesTemple).toBeTruthy();
        expect(np.purse).toBeCloseTo(10 + c.total, 2);
        expect(folk.people.filter(p => p.from && p.from.town === 'Farley')).toHaveLength(3);
        expect(far.people.filter(p => p.away)).toHaveLength(3);
        expect(father.purse).toBe(0);
        // ...and Ashford's parish school now has its priest
        expect(TownSchool.priest(folk)).toBeTruthy();
    });

    it('a temple in the wild: the priest leaves home to live at it, and goes home when let go', () => {
        const { player, world, tile, father } = twoTowns({ wild: true });
        const c = TempleKeeping.farCandidates(player, world, tile)[0];
        expect(TempleKeeping.sendFor(player, world, tile, c.q, c.r, c.id).success).toBe(true);
        world.day = 1 + c.days;
        TempleKeeping.processDay(player, world);
        const k = tile.religiousBuilding.keeper;
        expect(k.home).toMatchObject({ q: 21, r: 0, pid: father.id });
        expect(father.away && father.away.temple).toBeTruthy();
        // Paid monthly into their own purse
        world.day = k.paidTo;
        const before = father.purse;
        TempleKeeping.processDay(player, world);
        expect(father.purse).toBeCloseTo(before + k.wage, 2);
        expect(TempleKeeping.dismiss(player, world, tile).success).toBe(true);
        expect(father.away).toBeNull();
        expect(father.servesTemple).toBeUndefined();
    });

    it('called off on the road, they stay home and may be asked again', () => {
        const { player, world, tile, father } = twoTowns();
        const c = TempleKeeping.farCandidates(player, world, tile)[0];
        TempleKeeping.sendFor(player, world, tile, c.q, c.r, c.id);
        expect(TempleKeeping.callOff(player, world, tile).success).toBe(true);
        expect(father.templeCall).toBeUndefined();
        world.day = 1 + c.days;
        TempleKeeping.processDay(player, world);
        expect(tile.religiousBuilding.keeper).toBeFalsy();
        expect(father.away).toBeNull();
        expect(TempleKeeping.farCandidates(player, world, tile)).toHaveLength(1);
    });
});
