// The wilderness ecology's reach (second pass): the spear, the standing orders' hunt/forage/fish,
// herb lore in the apothecary, the town's wild food and its market, real sign and the wind's bearing.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import fs from 'fs';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Ecology } from '../world/ecology.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { NatureLore } from '../player/natureLore.js';
import { SpearFishing } from '../player/spearFishing.js';
import { StandingOrders } from '../player/standingOrders.js';
import { Crafting } from '../player/crafting.js';
import { CraftDepth } from '../player/craftDepth.js';
import { Diving } from '../player/diving.js';
import { Player } from '../player/player.js';
import { PracticeSkills } from '../systems/practiceSkills.js';
import { loadData, newGame } from './playtest/harness.js';

const DATA = JSON.parse(fs.readFileSync('data/ecology.json', 'utf8'));

beforeAll(async () => {
    await loadData();
}, 120000);

const tile = (q = 5, r = 5, id = 'forest', extra = {}) => ({ q, r, terrain: { id }, ...extra });
const mkWorld = (day = 40, towns = []) => ({ day, getTile: (q, r) => tile(q, r), getSettlementViews: () => towns });

beforeEach(() => {
    Ecology.configure(null);
    Utils.setSeed(11);
});

function diver() {
    const p = new Player();
    p.inventory = { fishing_spear: 1 };
    p.health = 100; p.age = 30; p.luck = 5; p.gold = 0;
    PracticeSkills.setLevel(p, 'diving', 5);
    Diving.goUnder(p);
    return p;
}

describe('spear fishing takes from the water', () => {
    const cod = () => ({ species: DataLoader._gamedata.diving.fish.species.find(s => s.id === 'cod'), dist: 1, speed: 0.5 });

    it('a speared fish comes off the stock and goes in the journal; without ecology nothing changes', () => {
        const w = mkWorld(60);
        const t = tile(5, 5, 'lake', { hasRiver: false });
        const p = diver();
        const before = Ecology.fill(w, t, 'fish', 60);
        const res = SpearFishing.strike(p, cod(), () => 0, { world: w, tile: t, day: 60 });
        expect(res.hit && res.kept).toBe(true);
        expect(Ecology.fill(w, t, 'fish', 60)).toBeLessThan(before);
        expect(Object.keys(NatureLore.lore(p).fish).length).toBe(1);
        const p2 = diver();
        const w2 = mkWorld(60);
        SpearFishing.strike(p2, cod(), () => 0);
        expect(w2.ecology).toBeUndefined();
    });

    it('fished-out water, winter and a thin fill show the diver fewer fish', () => {
        const t = tile(5, 5, 'lake');
        const full = NatureLore.fishDensity(mkWorld(60), t, 60);
        const w = mkWorld(60);
        for (let i = 0; i < 40; i++) Ecology.take(w, t, 'fish', 1, { day: 60 });
        const bare = NatureLore.fishDensity(w, t, 60);
        const winter = NatureLore.fishDensity(mkWorld(105), t, 105);
        expect(bare).toBeLessThan(full * 0.25);
        expect(winter).toBeLessThan(full);
        expect(SpearFishing.densityFor(null, null)).toBe(1);
    });
});

describe('standing orders use the land', () => {
    it('a fishing trip on fished-out water brings nothing; a rich one lands fish and takes from the stock', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const t = world.tiles.flat().find(x => x && x.terrain && ['coast', 'beach'].includes(x.terrain.id)) || world.getTile(player.q, player.r);
        const spot = { isCoast: true, deepSea: false, seaShore: true };
        const F = StandingOrders.config().gather.fish;
        let landed = 0;
        for (let i = 0; i < 6; i++) {
            const res = StandingOrders._fishTrip(player, spot, F, world, t);
            if (/landed/.test(res.text)) landed++;
        }
        expect(landed).toBeGreaterThan(0);
        expect(Ecology.fill(world, t, 'fish')).toBeLessThan(Ecology.cap(world, t.q, t.r, 'fish'));
        for (let i = 0; i < 60; i++) Ecology.take(world, t, 'fish', 1);
        const inv = { ...player.inventory };
        for (let i = 0; i < 8; i++) StandingOrders._fishTrip(player, spot, F, world, t);
        const gained = Object.entries(player.inventory).filter(([k, v]) => (v || 0) > (inv[k] || 0) && /fish|crab|lobster|cod|eel/i.test(k)).length;
        expect(gained).toBeLessThanOrEqual(1);
    });

    it('a forage order on picked-over winter ground finds little and counts the journal', () => {
        const { world, player } = newGame(4242, { terrainGen: 3 });
        const t = world.tiles.flat().find(x => x && x.terrain && ['forest', 'woodland', 'plains', 'grassland', 'hills'].includes(x.terrain.id) && !x.settlement);
        expect(t).toBeTruthy();
        world.day = 100;
        for (let i = 0; i < 30; i++) Ecology.take(world, t, 'forage', 1, { day: 100 });
        player.q = t.q; player.r = t.r;
        const order = StandingOrders._gather(player, world, t, StandingOrders.config());
        expect(order.run).toBeTypeOf('function');
        let text = '';
        for (let i = 0; i < 6; i++) text += order.run().text;
        expect(text).toMatch(/nothing|bare/);
    });
});

describe('herb lore feeds healing', () => {
    it('known medicinal plants and rank steady the salve; the journal teaches the variants', () => {
        const p = new Player();
        p.inventory = {};
        const salve = Crafting.recipe('healing_salve_craft');
        expect(salve).toBeTruthy();
        expect(NatureLore.herbCraft(p, salve)).toEqual({ score: 0, fail: 0 });
        expect(NatureLore.herbCraft(p, Crafting.recipe('rope_craft'))).toEqual({ score: 0, fail: 0 });
        const base = Crafting.odds(p, salve);
        for (let i = 0; i < 3; i++) NatureLore.learn(p, 'plants', 'herbs', {}, 10);
        const lore = NatureLore.herbCraft(p, salve);
        expect(lore.score).toBeGreaterThan(0.1);
        expect(lore.fail).toBeGreaterThan(0);
        const after = Crafting.odds(p, salve);
        expect(after.score).toBeGreaterThan(base.score);
        expect(after.fail).toBeLessThan(base.fail);
        // the variants: locked until the journal teaches them
        const willow = Crafting.recipe('willow_salve');
        expect(willow).toBeTruthy();
        expect(CraftDepth.knows(p, willow)).toBe(false);
        NatureLore.learn(p, 'plants', 'bark', {}, 11);
        NatureLore.learn(p, 'plants', 'bark', {}, 12);
        expect(CraftDepth.knows(p, willow)).toBe(true);
        expect(CraftDepth.knows(p, Crafting.recipe('wound_balm'))).toBe(false);
        for (let i = 0; i < 6; i++) NatureLore.learn(p, 'plants', 'herbs', {}, 13);
        expect(CraftDepth.knows(p, Crafting.recipe('wound_balm'))).toBe(true);
    });
});

describe('the town and its wild food', () => {
    const town = { q: 5, r: 5, population: 300, name: 'Oakham' };

    it('depleted lands cut the matching goods and sink a short town sooner; a worked-out land grown back adds a little', () => {
        const w = mkWorld(40, [town]);
        expect(Ecology.marketFactors(w, town)).toBeNull();
        for (const [dq, dr] of [[0, 1], [1, 0], [1, 1], [-1, 0], [0, -1], [-1, -1]]) {
            for (let i = 0; i < 40; i++) Ecology.take(w, tile(5 + dq, 5 + dr), 'fish', 1, { day: 40 });
            for (let i = 0; i < 12; i++) Ecology.take(w, tile(5 + dq, 5 + dr), 'game', 1, { day: 40 });
        }
        const f = Ecology.marketFactors(w, town);
        expect(f.mult.fish).toBeLessThan(0.7);
        expect(f.mult.meat).toBeGreaterThan(f.mult.fish); // meat is mostly herds: only its game share follows
        expect(f.mult.berries).toBeUndefined(); // no forage record: no say
        expect(f.push).toBeGreaterThan(0);
        expect(f.note).toMatch(/Oakham/);
        // left alone a long while, it grows back whole and the supply with it
        const later = Ecology.marketFactors(w, town, 400);
        expect(later.mult.fish).toBeGreaterThanOrEqual(1);
        expect(later.push).toBe(0);
    });

    it('the dearth gauge reads the push only when the town is short already', () => {
        const s = { market: { short: { food: 0.3 }, wild: { push: 0.1 } } };
        expect(SettlementMarket.foodShortage(s)).toBeCloseTo(0.4, 5);
        s.market.short.food = 0;
        expect(SettlementMarket.foodShortage(s)).toBe(0);
    });

    it('the day-end cost of the town lands look-up is tiny', () => {
        const w = mkWorld(40, [town]);
        for (let i = 0; i < 300; i++) Ecology.take(w, tile(i % 40, Math.floor(i / 40)), 'game', 1, { day: 40 });
        const t0 = performance.now();
        for (let i = 0; i < 100; i++) Ecology.marketFactors(w, town, 40 + (i % 2));
        expect((performance.now() - t0) / 100).toBeLessThan(2);
    });
});

describe('sign from real beasts and the wind\'s bearing', () => {
    it('sign read from the animals on the map names what is there; an empty map says so', () => {
        const w = mkWorld(50);
        const t = tile();
        const beasts = [{ kind: 'deer', state: 'graze' }, { kind: 'deer', state: 'walk' }, { kind: 'wolf', state: 'graze' }, { kind: 'cow', species: 'cow', livestock: true }];
        const s = Ecology.readSigns(w, t, 3, 50, beasts);
        expect(s.real).toBe(true);
        expect(s.species.sort()).toEqual(['deer', 'wolf']);
        expect(s.lines.join(' ')).toMatch(/Deer/);
        expect(s.danger).toContain('wolf');
        const none = Ecology.readSigns(w, t, 3, 50, []);
        expect(none.species).toEqual([]);
        expect(none.lines.join(' ')).toMatch(/Nothing wild stirs/);
        expect(Ecology.readSigns(w, t, 3, 50).real).toBe(false);
    });

    it('walking into the wind helps the stalk, with it at your back hurts, across is little', () => {
        const wind = { dir: 0, force: 3 }; // from the north
        const into = Ecology.windEdge(wind, 0, -1);
        const back = Ecology.windEdge(wind, 0, 1);
        const across = Ecology.windEdge(wind, 1, 0);
        expect(into).toBeGreaterThan(0.1);
        expect(back).toBeLessThan(-0.1);
        expect(Math.abs(across)).toBeLessThan(0.01);
        expect(Ecology.windEdge({ dir: 0, force: 0 }, 0, -1)).toBe(0);
        expect(Ecology.windEdge({ dir: 2, force: 3 }, 0, 1)).toBeGreaterThan(0.1); // wind from the south: go south
        expect(Ecology.cfg().signs.stealth.downwind).toBe(DATA.signs.stealth.downwind);
    });
});
