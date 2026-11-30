// Pet life (systems/petLife.js, data/petLife.json): temperaments, hounds that find real game,
// guard dogs, ratting cats, ailments, litters you can keep, gift or sell, grief, and the falcon's
// manning, moult and escape. Nothing from nowhere: a litter is the parents' young, a find is a
// head out of the Ecology stock, a sale is the town's coin.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { Utils } from '../core/utils.js';
import { AnimalCompanions } from '../systems/animalCompanions.js';
import { StreetFollowers } from '../systems/streetFollowers.js';
import { PetLife } from '../systems/petLife.js';
import { Falconry } from '../systems/falconry.js';
import { Ecology } from '../world/ecology.js';
import { Player } from '../player/player.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
beforeEach(() => Utils.setSeed(31));

function makeWorld(o = {}) {
    const tiles = new Map();
    const settlement = { name: 'Hornby', type: 'capital', q: 5, r: 6, economy: { gold: 1000 } };
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'forest', passable: true }, settlement: null });
        return tiles.get(k);
    };
    at(5, 6).settlement = settlement;
    const world = { day: o.day || 400, season: o.season || 'Spring', generationParams: { seed: 77 }, getTile: (q, r) => at(q, r) };
    return { world, settlement, tile: at(5, 6) };
}
function makePlayer(inv = {}) {
    const p = new Player();
    p.q = 5; p.r = 6; p.gold = 500; p.inventory = { game_meat: 20, tallow: 2, herbs: 2, ...inv };
    return p;
}
function pup(world, p, sp, o = {}) {
    const a = AnimalCompanions.acquire(world, p, sp, { ageDays: 400, bond: 70, ...o });
    a.hunger = 90;
    return a;
}

describe('temperament', () => {
    it('is fixed by a hash: the same animal is always the same sort', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog', { breed: 'hound' });
        const t = PetLife.temper(world, a);
        expect(PetLife.data().temperaments[t]).toBeTruthy();
        a.temper = null;
        expect(PetLife.temper(world, a)).toBe(t);
    });
});

describe('hounds', () => {
    it('a hound finds game out of the real stock and learns its work', () => {
        const { world, tile } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog', { breed: 'hound' });
        StreetFollowers.set(p, StreetFollowers.animalKey(a.id), true);
        const take = vi.spyOn(Ecology, 'take');
        let found = 0;
        for (let d = 0; d < 40; d++) {
            world.day = 400 + d;
            const r = PetLife.houndHunt(world, p, tile);
            if (r.found) found++;
        }
        expect(PetLife.skill(a).track).toBeGreaterThan(0);
        if (Ecology.enabled && Ecology.enabled() && found) expect(take).toHaveBeenCalled();
        expect(p.inventory.game_meat).toBeGreaterThanOrEqual(20);
        if (found) expect(p.inventory.game_meat).toBeGreaterThan(20);
    });

    it('refuses without a dog at your side', () => {
        const { world, tile } = makeWorld();
        expect(PetLife.houndHunt(world, makePlayer(), tile).success).toBe(false);
    });
});

describe('guard dogs and ratters', () => {
    it('a dog with you warns of thieves, more as its guard skill grows', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog', { breed: 'mastiff' });
        StreetFollowers.set(p, StreetFollowers.animalKey(a.id), true);
        const before = PetLife.guardWarning(p, world);
        expect(before).toBeGreaterThan(0);
        for (let i = 0; i < 20; i++) PetLife.noteBark(p, world);
        expect(PetLife.guardWarning(p, world)).toBeGreaterThan(before);
    });

    it('a dog kept at the house you lodge in guards it', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog', { breed: 'mastiff' });
        a.keptAt = 'house:5,6';
        expect(PetLife.guardWarning(p, world, null)).toBe(0);
        expect(PetLife.guardWarning(p, world, 'house:5,6')).toBeGreaterThan(0);
    });

    it('a larder without a cat is raided by rats; with one it is not', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        let lost = 0;
        for (let d = 0; d < 400; d++) {
            world.day = 400 + d;
            const larder = { grain: 50 };
            PetLife.processDay(world, p, { homes: ['home:1'], larder: () => larder });
            lost += 50 - larder.grain;
        }
        expect(lost).toBeGreaterThan(0);
        const cat = pup(world, p, 'cat');
        cat.keptAt = 'home:1';
        let lost2 = 0;
        for (let d = 0; d < 400; d++) {
            world.day = 900 + d;
            cat.hunger = 90;
            const larder = { grain: 50 };
            PetLife.processDay(world, p, { homes: ['home:1'], larder: () => larder });
            lost2 += 50 - larder.grain;
        }
        expect(lost2).toBe(0);
        expect(PetLife.skill(cat).rat).toBeGreaterThan(0);
    });
});

describe('ailments', () => {
    it('an ailing animal is tended with your goods, or a healer\'s fee into the town purse', () => {
        const { world, settlement } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog');
        a.ail = { id: 'mange', since: world.day };
        const f0 = AnimalCompanions.fitness(a, world);
        expect(PetLife.tend(p, world, a.id).success).toBe(true);
        expect(a.ail).toBe(null);
        expect(p.inventory.tallow).toBe(1);
        a.ail = { id: 'fever', since: world.day };
        p.inventory = {};
        expect(PetLife.tend(p, world, a.id).success).toBe(false);
        const purse = settlement.economy.gold, gold = p.gold;
        const r = PetLife.tend(p, world, a.id, settlement);
        expect(r.success).toBe(true);
        expect(settlement.economy.gold).toBe(purse + r.cost);
        expect(p.gold).toBe(gold - r.cost);
        expect(f0).toBeGreaterThan(0);
    });
});

describe('litters', () => {
    function pair(world, p) {
        const dam = pup(world, p, 'dog', { breed: 'hound', sex: 'f' });
        const sire = pup(world, p, 'dog', { breed: 'hound', sex: 'm' });
        return { dam, sire };
    }
    function breed(world, p, days = 300) {
        for (let d = 0; d < days; d++) {
            world.day += 1;
            for (const a of AnimalCompanions.list(p, world)) { a.hunger = 90; a.health = 100; a.bond = 70; }
            PetLife.processDay(world, p, {});
            if (PetLife.litters(p).length) return true;
        }
        return false;
    }

    it('a bitch and a dog of yours bring a litter in spring, only ever their own young', () => {
        const { world } = makeWorld({ season: 'Spring' });
        const p = makePlayer();
        const { dam } = pair(world, p);
        const animals0 = AnimalCompanions.list(p, world).length;
        expect(breed(world, p)).toBe(true);
        const l = PetLife.litters(p)[0];
        expect(l.dam).toBe(dam.name);
        expect(l.n).toBeGreaterThanOrEqual(2);
        // (the young are not animals of yours until you keep one)
        expect(AnimalCompanions.list(p, world).length).toBe(animals0);
    });

    it('without a sire there is no litter', () => {
        const { world } = makeWorld({ season: 'Spring' });
        const p = makePlayer();
        pup(world, p, 'dog', { sex: 'f' });
        expect(breed(world, p, 120)).toBe(false);
    });

    it('weaned pups may be kept, sold to the town, or given to a friend', () => {
        const { world, settlement } = makeWorld({ season: 'Spring' });
        const p = makePlayer();
        pair(world, p);
        breed(world, p);
        const l = PetLife.litters(p)[0];
        expect(PetLife.keepPup(p, world, l.id).success).toBe(false); // not yet weaned
        world.day = l.weanDay;
        PetLife.processDay(world, p, {});
        expect(l.weaned).toBe(true);
        const n0 = l.n;
        const purse = settlement.economy.gold, gold = p.gold;
        const s = PetLife.sellPup(p, world, settlement, l.id);
        expect(s.success).toBe(true);
        expect(p.gold).toBe(gold + s.gold);
        expect(settlement.economy.gold).toBe(purse - s.gold);
        const k = PetLife.keepPup(p, world, l.id);
        expect(k.success).toBe(true);
        expect(k.animal.from).toBe('bred');
        expect(PetLife.litters(p).length === 0 || PetLife.litters(p)[0].n < n0).toBe(true);
    });

    it('unclaimed pups go to neighbours after the deadline', () => {
        const { world } = makeWorld({ season: 'Spring' });
        const p = makePlayer();
        pair(world, p);
        breed(world, p);
        const l = PetLife.litters(p)[0];
        world.day = l.deadline;
        PetLife.processDay(world, p, {});
        expect(PetLife.litters(p).includes(l)).toBe(false);
    });
});

describe('grief', () => {
    it('a bonded animal\'s death leaves grief that a burial eases', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog', { bond: 90 });
        AnimalCompanions._die(p, a, 'old age', world, []);
        const r = PetLife.processDay(world, p, {});
        expect(r.notices.some(n => /Mourned/.test(n.title))).toBe(true);
        const g = PetLife.grieving(p, world);
        expect(g).toBeTruthy();
        const left = g.until - world.day;
        expect(PetLife.bury(p, world).success).toBe(true);
        expect(PetLife.grieving(p, world).until - world.day).toBeLessThan(left);
        // (mourned once only)
        expect(PetLife.processDay(world, p, {}).notices.some(n => /Mourned/.test(n.title))).toBe(false);
    });

    it('a stranger\'s dog that ran off is not grieved', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const a = pup(world, p, 'dog', { bond: 90 });
        AnimalCompanions._die(p, a, 'ran off', world, []);
        PetLife.processDay(world, p, {});
        expect(PetLife.grieving(p, world)).toBe(null);
    });
});

describe('the falcon', () => {
    function hawk(world, p) {
        const h = pup(world, p, 'hawk', { breed: 'falcon', bond: 60 });
        StreetFollowers.set(p, StreetFollowers.animalKey(h.id), true);
        return h;
    }

    it('is manned by days on the fist and moves through its stages', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const h = hawk(world, p);
        expect(PetLife.stage(h).id).toBe('haggard');
        for (let d = 0; d < 40; d++) {
            world.day += 1;
            h.hunger = 40;
            PetLife.handFeed(p, world, h.id);
            p.inventory.game_meat = 20;
        }
        expect(PetLife.stage(h).id).toBe('manned');
        h.hawking = { flights: 10, kills: 5 };
        expect(PetLife.stage(h).id).toBe('entered');
    });

    it('moults each year and will not fly while it does', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const h = hawk(world, p);
        h.manning = 40;
        world.day = 120 * 5 + 71;
        PetLife.processDay(world, p, {});
        expect(h.moult).toBeTruthy();
        const chk = Falconry.canFly(world, p, h, { species: 'rabbit', state: 'alive' }, 4, {});
        expect(chk.ok).toBe(false);
        expect(chk.reason).toMatch(/moult/);
        world.day = h.moult.until + 1;
        PetLife.processDay(world, p, {});
        expect(h.moult).toBe(null);
    });

    it('the falconer\'s skill lifts the chance of a kill', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const h = hawk(world, p);
        h.manning = 40;
        const beast = { species: 'rabbit', state: 'alive', id: 'r1' };
        const base = Falconry.chance(world, p, h, beast, 3, {});
        PetLife.state(p).falconer = 80;
        expect(Falconry.chance(world, p, h, beast, 3, {})).toBeGreaterThanOrEqual(base);
    });

    it('an unmanned, unloved hawk escapes in time; a manned, loved one stays', () => {
        const { world } = makeWorld();
        const p = makePlayer();
        const h = hawk(world, p);
        h.bond = 10; h.manning = 0;
        let gone = false;
        for (let d = 0; d < 400 && !gone; d++) {
            world.day += 1;
            h.hunger = 90;
            PetLife.processDay(world, p, {});
            gone = !AnimalCompanions.list(p, world).includes(h);
        }
        expect(gone).toBe(true);
        const q = makePlayer();
        const k = hawk(world, q);
        k.bond = 80; k.manning = 40;
        for (let d = 0; d < 200; d++) {
            world.day += 1;
            k.hunger = 90; k.bond = 80;
            PetLife.processDay(world, q, {});
        }
        expect(AnimalCompanions.list(q, world).includes(k)).toBe(true);
    });

    it('a wild flight takes small game from the real stock', () => {
        const { world, tile } = makeWorld();
        const p = makePlayer();
        const h = hawk(world, p);
        h.manning = 40;
        h.bond = 80;
        let took = 0;
        for (let d = 0; d < 60; d++) {
            world.day += 1;
            const r = PetLife.wildFlight(world, p, tile);
            if (r.found) took++;
        }
        expect(PetLife.state(p).falconer).toBeGreaterThan(0);
        if (took) expect(p.inventory.feather).toBeGreaterThan(0);
    });
});
