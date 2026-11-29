/**
 * The player's faith's followers are real people (systems/faithFollowers.js,
 * data/faithFollowers.json): a person on a town's roster follows it or does not;
 * a town's share of the faithful is the roster's share (religion.presence) and
 * its headcount that share of its people; the faith's total is the towns' heads
 * (religion.followers), recounted — nothing adds to it from nowhere. Conversion
 * flips real people (the persuadable first), a death takes a follower, a child
 * follows its parents, a priest of the church is hardest to win.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { FaithFollowers } from '../systems/faithFollowers.js';
import { TownWorship } from '../systems/townWorship.js';
import { PlayerReligion } from '../player/playerReligion.js';
import { Religion } from '../systems/religion.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

function town(name, q, n = 40, pop = 2000) {
    const folk = { v: 1, q, r: 0, n: 0, people: [], annals: [] };
    for (let i = 0; i < n; i++) {
        folk.people.push({ id: folk.n++, first: `P${i}`, last: 'Test', gender: i % 2 ? 'female' : 'male', born: 1 - (i % 5 === 0 ? 8 : 30) * 120, died: null, role: i % 5 === 0 ? 'child' : 'villager', parents: [], kids: [], away: null, log: [], job: i === 1 ? { id: 'priest', rank: 'master', since: 0 } : null });
    }
    return { name, q, r: 0, type: 'town', population: pop, kingdom: 7, folk, economy: { gold: 4000 } };
}

function setup() {
    const a = town('Ashford', 1), b = town('Bexley', 5, 30, 900);
    const tiles = { '1,0': { q: 1, r: 0, terrain: { passable: true }, settlement: a }, '5,0': { q: 5, r: 0, terrain: { passable: true }, settlement: b } };
    const world = { day: 100, width: 200, events: [], generationParams: { seed: 3 }, getTile: (q, r) => tiles[`${q},${r}`] || null, getKingdom: () => null, getSettlementViews: () => [a, b] };
    const player = { name: 'T', gold: 100, karma: 0, faith: 5, religion: { name: 'The Way', id: 'way', tenets: [], followers: 0, buildings: [], influence: 0, founded: true, presence: {} } };
    return { a, b, world, player, rel: player.religion };
}

const follows = (s) => s.folk.people.filter(p => p.follows === true);

describe('followers are the roster\'s people', () => {
    it('conversion flips named people; the share is the roster\'s and the heads that share of the town', () => {
        const { a, world, rel } = setup();
        const won = FaithFollowers.convert(world, rel, a, 0.25);
        expect(won).toBe(10);
        expect(follows(a)).toHaveLength(10);
        expect(rel.presence['1,0']).toBeCloseTo(0.25, 4);
        expect(FaithFollowers.heads(rel, a)).toBe(500);
        // (a priest of the church is the hardest to win: not among the first ten)
        expect(a.folk.people[1].follows).not.toBe(true);
        expect(FaithFollowers.sync(world, rel, true)).toBe(500);
        expect(rel.followers).toBe(500);
    });

    it('asked for heads, it wins no more than are left to win', () => {
        const { a, world, rel } = setup();
        const got = FaithFollowers.winHeads(world, rel, a, 500);
        expect(got).toBeGreaterThan(400);
        expect(got).toBeLessThanOrEqual(500);
        // (everyone left, then some: the town cannot give more than it has)
        const more = FaithFollowers.winHeads(world, rel, a, 100000);
        expect(follows(a).length).toBeLessThanOrEqual(a.folk.people.length);
        expect(FaithFollowers.heads(rel, a)).toBeLessThanOrEqual(a.population);
        expect(got + more).toBeLessThanOrEqual(a.population);
    });

    it('a follower who dies is gone from the count; a leaver takes the faith with them', () => {
        const { a, b, world, rel } = setup();
        FaithFollowers.convert(world, rel, a, 0.5);
        FaithFollowers.sync(world, rel, true);
        const before = rel.followers;
        const dead = follows(a).slice(0, 4);
        for (const p of dead) p.died = 90;
        delete a.folk._index;
        FaithFollowers.sync(world, rel, true);
        expect(rel.followers).toBeLessThan(before);
        const living = a.folk.people.filter(p => p.died == null).length;
        expect(rel.presence['1,0']).toBeCloseTo(follows(a).filter(p => p.died == null).length / living, 4);
        expect(follows(a).filter(p => p.died == null)).toHaveLength(20 - 4);
        // (the faith in Bexley is its own count)
        expect(rel.presence['5,0']).toBeUndefined();
        expect(b.folk.people.some(p => p.follows)).toBe(false);
    });

    it('a child of two followers follows; of none does not; a wedding may bring a spouse', () => {
        const mother = { id: 1, follows: true }, father = { id: 2, follows: true };
        let n = 0;
        for (let i = 0; i < 60; i++) {
            const c = { id: 100 + i, born: i, first: `C${i}` };
            FaithFollowers.inherit(c, mother, father);
            if (c.follows) n++;
        }
        expect(n).toBeGreaterThan(50);
        const none = { id: 500, born: 1, first: 'X' };
        FaithFollowers.inherit(none, { id: 3, follows: false }, { id: 4, follows: false });
        expect(none.follows).toBe(false);
        const kept = { id: 501, born: 1, first: 'Y' };
        FaithFollowers.inherit(kept, { id: 3 }, { id: 4 });
        expect(kept.follows).toBeUndefined();
        let wed = 0;
        for (let i = 0; i < 100; i++) {
            const a = { id: i, follows: true }, b = { id: 1000 + i };
            FaithFollowers.marry(a, b, i);
            if (b.follows) wed++;
        }
        expect(wed).toBeGreaterThan(15);
        expect(wed).toBeLessThan(70);
    });

    it('a town not yet named keeps only the share; naming its people picks that share of them', () => {
        const { world, rel } = setup();
        const bare = { name: 'Cold', q: 9, r: 0, type: 'town', population: 1000, kingdom: 7 };
        FaithFollowers.convert(world, rel, bare, 0.3);
        expect(rel.presence['9,0']).toBeCloseTo(0.3, 3);
        bare.folk = { v: 1, q: 9, r: 0, n: 0, people: [], annals: [] };
        for (let i = 0; i < 100; i++) bare.folk.people.push({ id: bare.folk.n++, first: `Q${i}`, last: 'T', gender: 'male', born: -3000, died: null, role: 'villager', parents: [], kids: [], away: null, log: [] });
        FaithFollowers.seed(bare, rel);
        const n = bare.folk.people.filter(p => p.follows).length;
        expect(n).toBeGreaterThan(15);
        expect(n).toBeLessThan(45);
    });

    it('worship reads the real follower: a follower is of the player\'s faith, others the town\'s', () => {
        const { a, rel, world } = setup();
        const player = { religion: rel };
        FaithFollowers.convert(world, rel, a, 0.5);
        const mine = follows(a)[0];
        const other = a.folk.people.find(p => p.follows !== true && !(p.job && p.job.id === 'priest'));
        expect(TownWorship.faithOf(a.folk, mine, player)).toBe('player');
        expect(TownWorship.faithOf(a.folk, other, player)).not.toBe('player');
    });

    it('the miracle of conversion wins real people in the towns near; a lapse takes them back', () => {
        const { a, b, world, player, rel } = setup();
        rel.buildings = [{ q: 1, r: 0 }];
        a.religiousBuilding = { influenceRadius: 6 };
        const tile = world.getTile(1, 0);
        tile.religiousBuilding = a.religiousBuilding;
        const won = PlayerReligion._winNear(player, world, 600);
        expect(won).toBeGreaterThan(300);
        expect(won).toBeLessThanOrEqual(600);
        expect(rel.followers).toBe(Math.round(rel.presence['1,0'] * a.population) + Math.round((rel.presence['5,0'] || 0) * b.population));
        const lost = FaithFollowers.loseHeads(world, rel, a, 200);
        expect(lost).toBeGreaterThan(100);
        expect(Religion.getPresence(rel, 1, 0)).toBeLessThan(0.5);
    });
});
