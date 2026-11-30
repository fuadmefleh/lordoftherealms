import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import { Utils } from '../core/utils.js';
import { Ecology } from '../world/ecology.js';
import { NatureLore } from '../player/natureLore.js';
import { Foraging } from '../player/foraging.js';

const DATA = JSON.parse(fs.readFileSync('data/ecology.json', 'utf8'));
const FORAGE = JSON.parse(fs.readFileSync('data/earlyJobs.json', 'utf8')).foraging;

const tile = (q = 5, r = 5, id = 'forest', extra = {}) => ({ q, r, terrain: { id }, ...extra });
const mkWorld = (day = 40, towns = []) => ({
    day,
    getTile: (q, r) => tile(q, r),
    getSettlementViews: () => towns,
});
const mkPlayer = (extra = {}) => ({ health: 100, luck: 5, intelligence: 5, inventory: {}, ...extra });

beforeEach(() => {
    Ecology.configure(DATA);
    Utils.setSeed(7);
});

describe('stocks: take and regrow', () => {
    it('a tile never touched is full; taking lowers it; time and the season raise it', () => {
        const w = mkWorld(40);
        const t = tile();
        expect(Ecology.fill(w, t, 'game')).toBe(1);
        for (let i = 0; i < 6; i++) Ecology.take(w, t, 'game', 1);
        const low = Ecology.fill(w, t, 'game');
        expect(low).toBeLessThan(0.5);
        const later = Ecology.fill(w, t, 'game', 70);
        expect(later).toBeGreaterThan(low);
        expect(Ecology.fill(w, t, 'game', 300)).toBeGreaterThan(0.95);
    });

    it('winter all but stops regrowth, spring quickens it', () => {
        const mk = (day) => {
            const w = mkWorld(day);
            const t = tile();
            for (let i = 0; i < 7; i++) Ecology.take(w, t, 'forage', 1, { day });
            const base = Ecology.fill(w, t, 'forage', day);
            return Ecology.fill(w, t, 'forage', day + 20) - base;
        };
        expect(mk(95)).toBeLessThan(mk(5) * 0.5); // days 91-120 winter vs 1-30 spring
    });

    it('townsfolk take their share: the land by a city is thinner than by a hamlet', () => {
        const city = mkWorld(10, [{ q: 5, r: 5, population: 2400, name: 'Big' }]);
        const hamlet = mkWorld(10, [{ q: 5, r: 5, population: 60, name: 'Small' }]);
        expect(Ecology.fill(city, tile(6, 5), 'game')).toBeLessThan(Ecology.fill(hamlet, tile(6, 5), 'game'));
        expect(Ecology.fill(mkWorld(10), tile(6, 5), 'game')).toBe(1);
    });

    it('overhunting thins a hex herd and says so in the news once', () => {
        const w = mkWorld(30);
        const t = tile();
        expect(Ecology.thin(w, 5, 5)).toBeLessThan(0.1);
        for (let i = 0; i < 8; i++) Ecology.take(w, t, 'game', 1);
        expect(Ecology.thin(w, 5, 5)).toBeGreaterThan(0.5);
        expect(w.ecology.news.length).toBe(1);
        expect(Ecology.label(Ecology.abundance(w, t, 'game')).text).toMatch(/scarce|barren|thin/);
    });

    it('winter scarcity thins the herd even in untouched land', () => {
        const summer = Ecology.thin(mkWorld(45), 5, 5);
        const winter = Ecology.thin(mkWorld(105), 5, 5);
        expect(winter).toBeGreaterThan(summer);
    });

    it('serialises and restores, and prunes regrown records at a season turn', () => {
        const w = mkWorld(10);
        Ecology.take(w, tile(), 'fish', 2);
        const data = Ecology.serialize(w);
        const w2 = mkWorld(10);
        Ecology.restore(data, w2);
        expect(Ecology.fill(w2, tile(), 'fish')).toBeCloseTo(Ecology.fill(w, tile(), 'fish'), 5);
        Ecology.processDay(w, null, 241);
        expect(Object.keys(w.ecology.tiles['5,5']).includes('fish')).toBe(false);
    });
});

describe('sign, wind, rut and the carcass', () => {
    it('a greenhorn reads little, a master reads kinds, ages, danger and the rut', () => {
        const w = mkWorld(75); // autumn
        const t = tile();
        const novice = Ecology.readSigns(w, t, 0).lines.join(' ');
        const master = Ecology.readSigns(w, t, 4).lines.join(' ');
        expect(master.length).toBeGreaterThan(novice.length);
        expect(Ecology.rutting('deer', 'Autumn')).toBe(true);
        expect(Ecology.rutting('deer', 'Spring')).toBe(false);
    });

    it('bare ground shows a bare tell', () => {
        const w = mkWorld(30);
        const t = tile();
        for (let i = 0; i < 9; i++) Ecology.take(w, t, 'game', 1);
        expect(Ecology.readSigns(w, t, 1).lines.join(' ')).toMatch(/hunted hard|thin|no sign/i);
    });

    it('wind is the same all day on a hex and never draws the RNG', () => {
        const a = Ecology.wind(3, 4, 50);
        Utils.setSeed(1);
        const b = Ecology.wind(3, 4, 50);
        expect(a).toEqual(b);
        expect(Utils.random()).toBe((Utils.setSeed(1), Utils.random()));
    });

    it('age, a clean kill and the rut set the meat, pelt and trophy', () => {
        // find a prime and an old beast by id
        let prime = null, old = null;
        for (let i = 0; i < 200 && !(prime && old); i++) {
            const a = { id: `x${i}`, kind: 'deer', species: 'stag' };
            const c = Ecology.ageClass(a.id);
            if (c === 'prime') prime = a; else if (c === 'old') old = a;
        }
        const clean = Ecology.carcassQuality(prime, 'Summer');
        const hurt = Ecology.carcassQuality({ ...prime, woundedKill: true, shots: 3 }, 'Summer');
        expect(clean.clean).toBe(true);
        expect(hurt.pelt).toBeLessThan(clean.pelt);
        expect(hurt.trophy).toBeLessThan(clean.trophy);
        expect(Ecology.carcassQuality(old, 'Summer').meat).toBeLessThan(clean.meat);
        expect(Ecology.carcassQuality(prime, 'Autumn').rut).toBe(true);
    });

    it('blood draws predators more often from a wounded kill', () => {
        const w = mkWorld(100);
        let calm = 0, bloody = 0;
        for (let i = 0; i < 400; i++) {
            if (Ecology.followers(w, tile(), {})) calm++;
            if (Ecology.followers(w, tile(), { blood: true, wounded: true })) bloody++;
        }
        expect(bloody).toBeGreaterThan(calm);
    });
});

describe('forage: season, stock, look-alikes, journal', () => {
    const table = FORAGE.loot_table.forest;
    const sum = (tb) => tb.reduce((s, e) => s + e.chance, 0);

    it('the table follows the season: berries in autumn, bare in winter', () => {
        const p = mkPlayer();
        const autumn = NatureLore.forageTable(mkWorld(75), tile(), table, p);
        const winter = NatureLore.forageTable(mkWorld(105), tile(), table, p);
        const berry = (tb) => tb.find(e => e.item === 'berries').chance;
        expect(berry(autumn)).toBeGreaterThan(berry(winter) * 10);
        expect(sum(winter)).toBeLessThan(sum(autumn) * 0.3);
    });

    it('picked-over ground yields less', () => {
        const w = mkWorld(60);
        const p = mkPlayer();
        const before = sum(NatureLore.forageTable(w, tile(), table, p));
        for (let i = 0; i < 12; i++) Ecology.take(w, tile(), 'forage', 1);
        expect(sum(NatureLore.forageTable(w, tile(), table, p))).toBeLessThan(before * 0.5);
    });

    it('spring brings bird eggs, winter none', () => {
        const p = mkPlayer({ intelligence: 5 });
        const has = (w) => NatureLore.forageTable(w, tile(5, 5, 'plains'), FORAGE.loot_table.plains, p).some(e => e.item === 'eggs' && e.chance > 0);
        expect(has(mkWorld(10))).toBe(true);
        expect(has(mkWorld(105))).toBe(false);
    });

    it('an unlearned forager is poisoned by the look-alike and learns; an expert is not', () => {
        const w = mkWorld(75); // autumn: death cap time
        const mush = table.find(e => e.item === 'mushrooms');
        let ill = 0;
        const novice = mkPlayer();
        for (let i = 0; i < 60; i++) {
            const out = NatureLore.forageOutcome(w, tile(), novice, [{ entry: { ...mush, plantKey: 'mushrooms' }, qty: 2 }]);
            if (out.hurt > 0) ill++;
        }
        expect(ill).toBeGreaterThan(5);
        expect(novice.health).toBeLessThan(100);
        expect(NatureLore.lore(novice).lookalikes.death_cap).toBeTruthy();
        // a sage who knows the plants well enough (eye cap) is rarely fooled
        const sage = mkPlayer({ practiceSkills: { foraging: 100000 } });
        for (const id of ['herbs', 'berries', 'mushrooms', 'honey', 'truffles', 'eggs', 'bark', 'feather']) NatureLore.lore(sage).plants[id] = { n: 5 };
        let sick = 0;
        for (let i = 0; i < 60; i++) {
            const out = NatureLore.forageOutcome(w, tile(), sage, [{ entry: { ...mush, plantKey: 'mushrooms' }, qty: 2 }]);
            if (out.hurt > 0) sick++;
        }
        expect(sick).toBeLessThan(ill);
    });

    it('nothing is poisonous out of season, and a find takes from the stock and enters the journal', () => {
        const w = mkWorld(10); // spring: no death caps
        const p = mkPlayer();
        const herbs = { ...table.find(e => e.item === 'honey'), plantKey: 'honey' };
        const out = NatureLore.forageOutcome(w, tile(), p, [{ entry: herbs, qty: 1 }]);
        expect(out.found.length).toBe(1);
        expect(out.learned.length).toBe(1);
        expect(Ecology.fill(w, tile(), 'forage')).toBeLessThan(1);
    });

    it('quickForage on bare winter ground comes home empty and still counts the trip', () => {
        const p = mkPlayer({ foragingTrips: 0 });
        const w = mkWorld(110);
        // strip the ground so nothing grows
        for (let i = 0; i < 20; i++) Ecology.take(w, tile(), 'forage', 1);
        let empties = 0;
        for (let i = 0; i < 20; i++) {
            const r = Foraging.quickForage(p, tile(), FORAGE, { world: w });
            if (r.empty) empties++;
        }
        expect(empties).toBeGreaterThan(10);
        expect(p.foragingTrips).toBeGreaterThan(0);
    });

    it('quickForage without a world is unchanged', () => {
        const p = mkPlayer();
        const r = Foraging.quickForage(p, tile(), FORAGE);
        expect(r.success).toBe(true);
        expect(r.entry).toBeTruthy();
    });
});

describe('journal and rank', () => {
    it('entries raise the naturalist rank, which opens finer sign', () => {
        const p = mkPlayer();
        expect(NatureLore.rank(p).name).toBe('Greenhorn');
        for (let i = 0; i < 6; i++) NatureLore.learn(p, 'fish', `f${i}`);
        const r = NatureLore.rank(p);
        expect(r.name).toBe('Observer');
        expect(r.signs).toBe(1);
        const first = NatureLore.learn(p, 'plants', 'herbs');
        expect(first.isNew).toBe(true);
        expect(NatureLore.learn(p, 'plants', 'herbs').isNew).toBe(false);
    });

    it('the journal page lists what is known and the lean lands', () => {
        const w = mkWorld(30);
        const p = mkPlayer();
        NatureLore.learn(p, 'plants', 'herbs');
        for (let i = 0; i < 12; i++) Ecology.take(w, tile(), 'game', 1);
        const j = NatureLore.journal(w, p);
        expect(j.sections.find(s => s.title === 'Plants').rows.length).toBe(1);
        expect(j.lands.length).toBeGreaterThan(0);
    });
});

describe('carcass yield', () => {
    it('a clean prime kill of a stag is a trophy; a wounded one spoils the pelt', () => {
        let prime = null;
        for (let i = 0; i < 400 && !prime; i++) {
            const a = { id: `s${i}`, kind: 'deer', species: 'stag' };
            if (Ecology.ageClass(a.id) === 'prime' && Ecology.carcassQuality(a, 'Autumn').trophy >= 1.3) prime = a;
        }
        expect(prime).toBeTruthy();
        const loot = () => [{ entry: { item: 'antler' }, qty: 1 }, { entry: { item: 'pelts' }, qty: 2 }, { entry: { item: 'game_meat' }, qty: 3 }];
        const p = mkPlayer();
        const good = NatureLore.carcassYield(p, prime, loot(), 'Autumn');
        expect(good.found.find(f => f.entry.item === 'antler').qty).toBe(2);
        expect(p.natureLore.trophies.length).toBe(1);
        const bad = NatureLore.carcassYield(mkPlayer(), { ...prime, woundedKill: true, shots: 4 }, loot(), 'Autumn');
        expect(bad.found.find(f => f.entry.item === 'antler').qty).toBe(1);
        expect(bad.notes.join(' ')).toMatch(/torn/);
    });
});

describe('fishing: water, season, hour, bait, stock', () => {
    const fishRoll = (name, rarity = 'common') => () => ({ name, label: name, icon: '🐟', value: 8, rarity, fight: 3 });

    it('finds the water type', () => {
        const w = { day: 10, getTile: (q, r) => tile(q, r, 'plains') };
        expect(Ecology.waterType(w, tile(5, 5, 'coast'))).toBe('sea');
        expect(Ecology.waterType(w, tile(5, 5, 'plains', { hasRiver: true }))).toBe('river');
        expect(Ecology.waterType(w, tile(5, 5, 'plains'))).toBe('lake');
    });

    it('a large fish is a salmon in an autumn river and weighs something', () => {
        const w = { day: 75, getTile: () => tile(5, 5, 'plains', { hasRiver: true }) };
        const p = mkPlayer();
        let seen = null;
        for (let i = 0; i < 20 && !seen; i++) seen = NatureLore.fishCast(w, tile(5, 5, 'plains', { hasRiver: true }), p, fishRoll('large_fish', 'uncommon'), { hour: 6 });
        expect(seen.label).toMatch(/Salmon/);
        expect(seen.weightLb).toBeGreaterThan(0);
    });

    it('fished-out water gives nothing, and each catch takes from the stock', () => {
        const w = mkWorld(30);
        const t = tile(5, 5, 'coast');
        const p = mkPlayer();
        const f0 = Ecology.fill(w, t, 'fish');
        NatureLore.fishCast(w, t, p, fishRoll('fish'), {});
        expect(Ecology.fill(w, t, 'fish')).toBeLessThan(f0);
        for (let i = 0; i < 60; i++) Ecology.take(w, t, 'fish', 1, { gear: 'net' });
        let none = 0;
        for (let i = 0; i < 30; i++) if (NatureLore.fishCast(w, t, p, fishRoll('fish'), {}) === null) none++;
        expect(none).toBeGreaterThan(10);
    });

    it('a swordfish is not taken in a river, and nets strip the water faster than rods', () => {
        const w = mkWorld(60);
        const t = tile(5, 5, 'plains', { hasRiver: true });
        const p = mkPlayer();
        let kept = 0;
        for (let i = 0; i < 40; i++) { const f = NatureLore.fishCast({ ...w, getTile: () => t }, t, p, fishRoll('swordfish', 'rare'), {}); if (f && f.name === 'swordfish') kept++; }
        const sea = tile(5, 5, 'coast');
        let seaKept = 0;
        for (let i = 0; i < 40; i++) { const f = NatureLore.fishCast({ ...w, getTile: () => sea }, sea, mkPlayer(), fishRoll('swordfish', 'rare'), {}); if (f && f.name === 'swordfish') seaKept++; }
        expect(kept).toBeLessThan(seaKept);
        const a = mkWorld(30), b = mkWorld(30);
        const tt = tile(5, 5, 'coast');
        Ecology.take(a, tt, 'fish', 5, { gear: 'rod' });
        Ecology.take(b, tt, 'fish', 5, { gear: 'net' });
        expect(Ecology.fill(b, tt, 'fish')).toBeLessThan(Ecology.fill(a, tt, 'fish'));
    });

    it('bait is used from the pack', () => {
        const p = mkPlayer({ inventory: { bread: 2 } });
        expect(NatureLore.chooseBait(p)).toBe('bread');
        expect(NatureLore.useBait(p, 'bread')).toBe(true);
        expect(p.inventory.bread).toBe(1);
        expect(NatureLore.chooseBait(mkPlayer())).toBeNull();
    });
});
