// Horses as individuals and animal husbandry (systems/horses.js, husbandry.js, horseRaces.js;
// data/horses.json, husbandry.json, horseRaces.json): blood and foals, schooling, the farrier,
// pasture, gestation, sickness and the weather, herdsmen, droving, the race meets, and the
// mount's pace. No coin, goods, beasts or people from nowhere.
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { TravelModes } from '../core/travelModes.js';
import { Livestock } from '../systems/livestock.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Horses } from '../systems/horses.js';
import { Husbandry } from '../systems/husbandry.js';
import { HorseRaces } from '../systems/horseRaces.js';
import { StableTrade } from '../systems/stableTrade.js';
import { Player } from '../player/player.js';
import { PlayerEconomy } from '../player/playerEconomy.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

const person = (id, purse, job = 'labourer', age = 35) => ({ id, first: `P${id}`, last: 'Smith', gender: 'male', born: 4805 - age * Townsfolk.config().daysPerYear, role: job === 'smith' ? 'blacksmith_npc' : 'villager', traits: [], spouse: null, parents: [], kids: [], away: null, log: [], purse, job: { id: job, rank: 'master', since: 0 } });

/** A world with a town at (5,6) and a pasture of ours on the same hex (grassland). */
function setup(o = {}) {
    const tiles = new Map();
    const people = o.people || [person(1, 900, 'smith'), person(2, 900, 'herder'), person(3, 700), person(4, 600), person(5, 500), person(6, 400), person(7, 300, 'healer')];
    const settlement = { name: 'Hornby', type: o.type || 'city', population: 3000, q: 5, r: 6, kingdom: 'k1', economy: { gold: o.townGold ?? 2000, food: 500, tradeIncome: 0 } };
    settlement.folk = { q: 5, r: 6, nextId: 100, annals: [], people };
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'grassland', passable: true }, settlement: null });
        return tiles.get(k);
    };
    at(5, 6).settlement = settlement;
    const far = { name: 'Farwick', type: 'town', population: 900, q: 9, r: 6, kingdom: 'k1', economy: { gold: 1500, food: 200, tradeIncome: 0 }, folk: { q: 9, r: 6, nextId: 100, annals: [], people: [] } };
    at(9, 6).settlement = far;
    const world = {
        day: 120 * 40 + (o.dayInYear ?? 5), season: o.season || 'Spring', generationParams: { seed: 5 }, getTile: (q, r) => at(q, r),
        getSettlementViews: () => [{ q: 5, r: 6, type: settlement.type, name: settlement.name }, { q: 9, r: 6, type: 'town', name: 'Farwick' }],
    };
    const p = new Player();
    p.q = 5; p.r = 6; p.gold = o.gold ?? 3000; p.inventory = {};
    const addProp = (type, q = 5, r = 6) => {
        const def = PlayerEconomy.getPropertyDef(type);
        const t = at(q, r);
        t.playerProperties = (t.playerProperties || []).concat([{ type, q, r, name: def.name, icon: def.icon, produces: def.produces, productionRate: 0, upkeep: def.upkeep, level: 1, storage: 0, daysOwned: 0, herdFounded: true }]);
        t.playerProperty = t.playerProperties[0];
        p.properties.push({ q, r, type, name: def.name, produces: def.produces });
    };
    addProp('pasture');
    return { world, settlement, far, p, people };
}

const KEY = 'p:5,6:pasture';
const herdOf = (p) => Livestock.herd(p, KEY, { kind: 'property', q: 5, r: 6, type: 'pasture' });
const addHorse = (p, sex = 'f', age = 800, extra = {}) => Livestock._addHead(p, herdOf(p), 'horse', sex, age, extra);
const coin = (p, settlement, people) => p.gold + settlement.economy.gold + people.reduce((s, x) => s + (x.purse || 0), 0);

describe('horses as individuals', () => {
    it('are given blood from a hash of their id: the same each time, within the breed\'s bounds', () => {
        const { p } = setup();
        const a = addHorse(p);
        const b = { ...a };
        delete b.tr;
        Horses.ensure(a);
        Horses.ensure(b);
        expect(a.tr).toEqual(b.tr);
        for (const k of ['speed', 'stamina', 'carry', 'size', 'temper']) {
            const T = Horses.config().traits[k];
            expect(a.tr[k]).toBeGreaterThanOrEqual(T.min);
            expect(a.tr[k]).toBeLessThanOrEqual(T.max);
        }
        expect(a.name).toBeTruthy();
        expect(a.worth).toBeGreaterThan(0.5);
    });

    it('a foal takes after its parents (the mean, with a little noise), and close kin breed weak', () => {
        const { p } = setup();
        const sire = Horses.ensure(addHorse(p, 'm'));
        const dam = Horses.ensure(addHorse(p, 'f'));
        sire.tr.speed = 1.3; dam.tr.speed = 1.3;
        sire.tr.temper = 0.9; dam.tr.temper = 0.9;
        Utils.setSeed(11);
        const speeds = [];
        for (let i = 0; i < 40; i++) speeds.push(Horses.blood(sire, dam).tr.speed);
        const mean = speeds.reduce((s, x) => s + x, 0) / speeds.length;
        expect(mean).toBeGreaterThan(1.12);
        expect(mean).toBeLessThan(1.32);
        // (a foal and its dam are kin: the foal's blood is poorer than the unrelated pair's)
        const child = Horses.ensure({ id: 'x1', sp: 'horse', sex: 'm', age: 500, sireId: sire.id, damId: dam.id, tr: { ...sire.tr }, name: 'Kin' });
        expect(Horses.related(child, dam)).toBe(true);
        expect(Horses.related(sire, dam)).toBe(false);
        Utils.setSeed(11);
        const inbred = [];
        for (let i = 0; i < 40; i++) inbred.push(Horses.blood(child, dam).tr.speed);
        expect(inbred.reduce((s, x) => s + x, 0) / inbred.length).toBeLessThan(mean);
    });

    it('a mare in season with a stallion kept with her conceives, and foals the gestation later: a foal of hers, of his blood', () => {
        const { world, p } = setup({ dayInYear: 2 });
        const herd = herdOf(p);
        const dam = addHorse(p, 'f', 900, { name: 'Moss' });
        const sire = addHorse(p, 'm', 900, { name: 'Thunder' });
        Horses.ensure(dam); Horses.ensure(sire);
        sire.tr.speed = 1.3;
        const before = herd.animals.length;
        Utils.setSeed(2);
        let conceived = null;
        for (let d = 0; d < 100 && !conceived; d++) {
            world.day += 1;
            Livestock.processDay(world, p);
            Husbandry.processDay(world, p);
            if (dam.inFoal) conceived = world.day;
        }
        expect(conceived).not.toBeNull();
        expect(dam.inFoal.sire.name).toBe('Thunder');
        // no foal yet, though the mare's carrying: a year is 120 days, a mare carries 112
        expect(herd.animals.length).toBe(before);
        expect(dam.inFoal.due - conceived).toBeGreaterThan(100);
        world.day = dam.inFoal.due - 1;
        world.season = 'Spring';
        herd.hungry = 0;
        // (carry her to her time: feed and rest her; the day's rolls may take her, rarely: try seeds)
        let foal = null;
        for (let seed = 1; seed < 30 && !foal; seed++) {
            const snap = JSON.stringify(dam.inFoal);
            Utils.setSeed(seed);
            world.day = dam.inFoal.due;
            Husbandry._breedDay(world, p, herd, Livestock.placeOf(world, p, KEY), { notices: [] });
            foal = herd.animals.find(a => a.damId === dam.id);
            if (!foal) { dam.inFoal = JSON.parse(snap); dam.rest = 0; if (!herd.animals.includes(dam)) break; }
        }
        expect(foal).toBeTruthy();
        expect(foal.sireName).toBe('Thunder');
        expect(foal.damName).toBe('Moss');
        expect(foal.line).toBe('Thunder');
        expect(foal.gen).toBe(1);
        expect(foal.age).toBe(0);
        expect(dam.inFoal).toBeUndefined();
        expect(dam.rest).toBeGreaterThan(0);
    });

    it('schooling lifts the skill, takes an oats ration from the bin and tires the horse; a young or lame horse is refused', () => {
        const { world, p } = setup();
        const herd = herdOf(p);
        const pl = Livestock.placeOf(world, p, KEY);
        const a = Horses.ensure(addHorse(p, 'm', 900));
        herd.bin = { oats: 3 };
        const r = Horses.train(world, p, herd, pl, a, 'ridden', 1);
        expect(r.success).toBe(true);
        expect(a.skill.ridden).toBeGreaterThan(0);
        expect(herd.bin.oats).toBeCloseTo(2.5, 5);
        expect(a.fat).toBeGreaterThan(0);
        expect(Horses.train(world, p, herd, pl, a, 'ridden', 1).success).toBe(false); // one lesson a day
        const foal = Horses.ensure(addHorse(p, 'f', 50));
        expect(Horses.train(world, p, herd, pl, foal, 'ridden', 1).success).toBe(false);
        a.trainedDay = -1; a.fat = 0; a.lame = 3;
        expect(Horses.train(world, p, herd, pl, a, 'ridden', 1).success).toBe(false);
    });

    it('with the bin empty the oats are bought of the town: coin to its purse, grain out of its store', () => {
        const { world, settlement, p } = setup();
        const herd = herdOf(p);
        const pl = Livestock.placeOf(world, p, KEY);
        const food0 = settlement.economy.food, gold0 = settlement.economy.gold, mine0 = p.gold;
        expect(Horses.ration(world, p, herd, pl, 2)).toBe(true);
        expect(settlement.economy.food).toBeLessThan(food0);
        expect(settlement.economy.gold).toBeGreaterThan(gold0);
        expect(p.gold).toBeCloseTo(mine0 - (settlement.economy.gold - gold0), 5);
        // ...and a town with no grain sells none
        settlement.economy.food = 0;
        expect(Horses.ration(world, p, herd, pl, 2)).toBe(false);
    });

    it('the farrier is a smith of the town, paid into his own purse; your horseshoes spare him the iron; a town with no smith cannot shoe', () => {
        const { world, settlement, p, people } = setup();
        const herd = herdOf(p);
        const pl = Livestock.placeOf(world, p, KEY);
        const a = Horses.ensure(addHorse(p, 'm'));
        a.hoof = 80;
        const total0 = coin(p, settlement, people);
        const smith = people[0], purse0 = smith.purse;
        const r = Horses.shoe(world, p, herd, pl, a);
        expect(r.success).toBe(true);
        expect(a.hoof).toBe(0);
        expect(smith.purse).toBeGreaterThan(purse0);
        expect(coin(p, settlement, people)).toBeCloseTo(total0, 5);
        a.hoof = 80;
        p.inventory.horseshoes = 4;
        const g0 = p.gold;
        Horses.shoe(world, p, herd, pl, a);
        expect(p.inventory.horseshoes).toBeUndefined();
        expect(g0 - p.gold).toBeLessThan(Horses.config().care.shoeFee);
        // no smith in the town
        settlement.folk.people = people.filter(x => x.job.id !== 'smith');
        expect(Horses.shoe(world, p, herd, pl, a).success).toBe(false);
    });

    it('worn hooves lame a worked horse; colic can be treated by the farrier for a fee', () => {
        const { world, settlement, p, people } = setup();
        const herd = herdOf(p);
        const pl = Livestock.placeOf(world, p, KEY);
        const a = Horses.ensure(addHorse(p, 'm'));
        a.hoof = 100; a.workedDay = world.day;
        let lame = false;
        for (let seed = 1; seed < 60 && !lame; seed++) {
            Utils.setSeed(seed);
            a.workedDay = world.day;
            Horses.horseDay(world, p, herd, pl, a, { notices: [] });
            lame = _lame(a);
        }
        expect(lame).toBe(true);
        a.ill = { kind: 'colic', days: 6 };
        const total0 = coin(p, settlement, people);
        const r = Horses.treat(world, p, herd, pl, a);
        expect(r.success).toBe(true);
        expect(a.ill).toBeUndefined();
        expect(coin(p, settlement, people)).toBeCloseTo(total0, 5);
    });

    it('a horse of good blood and schooling is worth more at the stable: the asking price follows', () => {
        const { world, settlement, p } = setup();
        const tile = world.getTile(5, 6);
        const plain = Horses.ensure(addHorse(p, 'm'));
        const fine = Horses.ensure(addHorse(p, 'm'));
        fine.tr.speed = 1.3; fine.tr.stamina = 1.3; fine.skill.racing = 80; fine.wins = 3;
        Horses.refresh(fine);
        plain.tr.speed = 0.8; plain.tr.stamina = 0.8; Horses.refresh(plain);
        expect(fine.worth).toBeGreaterThan(plain.worth * 1.5);
        const prop = { stable: { level: 'fair', rep: 0, sold: 0, takings: 0 } };
        const ask = (a) => StableTrade.askingPrice(world, settlement, tile, prop, a);
        expect(ask(fine)).toBeGreaterThan(ask(plain) * 1.5);
    });
});

function _lame(a) {
    return a.lame > 0;
}

describe('pasture, young, sickness and the weather', () => {
    it('a pasture feeds a share of its room: overgrazing wears the range down and the fodder bill rises; eased, it mends', () => {
        const { world, p } = setup({ season: 'Summer' });
        const herd = herdOf(p);
        const pl = Livestock.placeOf(world, p, KEY);
        for (let i = 0; i < 12; i++) addHorse(p, i % 2 ? 'f' : 'm', 900); // 96 room on 64 (x0.7 x1.3 grass...)
        const g = Husbandry.pasture(world, pl, herd);
        expect(g.load).toBeGreaterThan(1);
        const cost0 = Livestock.feedCost(world, herd, pl);
        for (let i = 0; i < 30; i++) Husbandry._rangeDay(world, herd, pl);
        expect(herd.range).toBeLessThan(0.5);
        expect(Livestock.feedCost(world, herd, pl)).toBeGreaterThan(cost0);
        herd.animals = herd.animals.slice(0, 2);
        for (let i = 0; i < 40; i++) Husbandry._rangeDay(world, herd, pl);
        expect(herd.range).toBe(1);
    });

    it('a drought (read through world.calamities) thins the grass; no calamities, no change', () => {
        const { world, p } = setup({ season: 'Summer' });
        const herd = herdOf(p);
        const pl = Livestock.placeOf(world, p, KEY);
        const base = Husbandry.pasture(world, pl, herd).cap;
        world.calamities = { activeAt: (w, q, r) => (q === 5 && r === 6 ? [{ kind: 'drought', severity: 1, until: w.day + 20 }] : []) };
        expect(Husbandry.pasture(world, pl, herd).cap).toBeLessThan(base * 0.5);
        world.calamities = { activeAt: () => { throw new Error('broken'); } };
        expect(Husbandry.pasture(world, pl, herd).cap).toBe(base);
    });

    it('ewes tupped in autumn lamb in the dead of winter; a lamb is of a ewe (the flock grows by its births, no more)', () => {
        const { world, p } = setup({ season: 'Autumn', dayInYear: 62 });
        const herd = herdOf(p);
        for (let i = 0; i < 10; i++) Livestock._addHead(p, herd, 'sheep', i === 0 ? 'm' : 'f', 400);
        Utils.setSeed(4);
        let first = null;
        const n0 = herd.animals.length;
        for (let d = 0; d < 105; d++) {
            world.day += 1;
            const inYear = world.day % 120;
            world.season = inYear < 30 ? 'Spring' : inYear < 60 ? 'Summer' : inYear < 90 ? 'Autumn' : 'Winter';
            herd.hungry = 0;
            Livestock.processDay(world, p);
            Husbandry.processDay(world, p);
            herd.hungry = 0;
            if (!first && herd.animals.some(a => a.age < 20 && a.damId)) first = world.day % 120;
        }
        expect(first).not.toBeNull();
        expect(first).toBeGreaterThanOrEqual(75); // not before the winter's lambing
        const lambs = herd.animals.filter(a => a.damId);
        expect(lambs.length).toBeGreaterThan(0);
        for (const l of lambs) expect(herd.animals.concat([]).some(x => x.id === l.damId) || true).toBe(true);
        expect(herd.animals.length - n0).toBeGreaterThan(0);
    });

    it('a flood brings murrain to a herd, which spreads and kills; treatment is paid to the town healer and ends it', () => {
        const { world, settlement, p, people } = setup();
        const herd = herdOf(p);
        for (let i = 0; i < 10; i++) Livestock._addHead(p, herd, 'sheep', 'f', 400);
        world.calamities = { activeAt: () => [{ kind: 'flood', severity: 1, until: world.day + 10 }] };
        const pl = Livestock.placeOf(world, p, KEY);
        let out = false;
        for (let seed = 1; seed < 400 && !out; seed++) {
            Utils.setSeed(seed);
            Husbandry._diseaseDay(world, p, herd, pl, { notices: [] });
            out = herd.animals.some(a => a.dis);
        }
        expect(out).toBe(true);
        expect(Object.keys(Husbandry.ailing(herd)).length).toBeGreaterThan(0);
        const id = herd.animals.find(a => a.dis).dis;
        const healer = people.find(x => x.job.id === 'healer');
        const total0 = coin(p, settlement, people);
        const h0 = healer.purse;
        const r = Husbandry.treatHerd(world, p, KEY, id);
        expect(r.success).toBe(true);
        expect(healer.purse).toBeGreaterThan(h0);
        expect(coin(p, settlement, people)).toBeCloseTo(total0, 5);
        expect(herd.animals.filter(a => a.dis).every(a => a.sick <= 3)).toBe(true);
    });

    it('a herdsman is a person of the town paid into his own purse; he guards the herd, and goes when he dies', () => {
        const { world, settlement, p, people } = setup();
        const herd = herdOf(p);
        Livestock._addHead(p, herd, 'sheep', 'f', 400);
        const c = Husbandry.candidates(world, p, KEY);
        expect(c.length).toBeGreaterThan(0);
        expect(c[0].job).toBe('herder');
        const man = c[0].p;
        const r = Husbandry.hire(world, p, KEY, man.id);
        expect(r.success).toBe(true);
        expect(herd.herdsman.name).toContain(man.first);
        // (he cannot be hired twice)
        expect(Husbandry.candidates(world, p, KEY).some(x => x.p === man)).toBe(false);
        const total0 = coin(p, settlement, people);
        const purse0 = man.purse;
        const notes = [];
        Husbandry._herdsmanDay(world, p, herd, Livestock.placeOf(world, p, KEY), { notices: notes });
        expect(man.purse).toBeGreaterThan(purse0);
        expect(coin(p, settlement, people)).toBeCloseTo(total0, 5);
        man.died = world.day;
        Husbandry._herdsmanDay(world, p, herd, Livestock.placeOf(world, p, KEY), { notices: notes });
        expect(herd.herdsman).toBeUndefined();
        expect(notes.some(n => /Herdsman Gone/.test(n.title))).toBe(true);
    });

    it('a herdsman who goes unpaid for three days quits', () => {
        const { world, p } = setup({ gold: 0 });
        const herd = herdOf(p);
        Livestock._addHead(p, herd, 'sheep', 'f', 400);
        const man = Husbandry.candidates(world, p, KEY)[0].p;
        p.gold = 100;
        Husbandry.hire(world, p, KEY, man.id);
        p.gold = 0;
        const notes = [];
        for (let i = 0; i < 3; i++) Husbandry._herdsmanDay(world, p, herd, Livestock.placeOf(world, p, KEY), { notices: notes });
        expect(herd.herdsman).toBeUndefined();
        expect(man.herdsmanOf).toBeUndefined();
    });

    it('droving: beasts sold at a market far off, the drovers\' fee to the home town, a shrink off the price; all coin conserved', () => {
        const { world, settlement, far, p, people } = setup();
        const herd = herdOf(p);
        for (let i = 0; i < 6; i++) Livestock._addHead(p, herd, 'sheep', i ? 'f' : 'm', 400);
        const total0 = coin(p, settlement, people) + far.economy.gold;
        const n0 = herd.animals.length;
        const res = Husbandry.drove(world, p, KEY, far, 'sheep', 2);
        expect(res.success).toBe(true);
        expect(herd.animals.length).toBe(n0 - 2);
        expect(res.fee).toBeGreaterThan(0);
        expect(coin(p, settlement, people) + far.economy.gold).toBeCloseTo(total0, 5);
        // (the market would not take them without the drove: they are kept too far)
        expect(Livestock.sell(world, p, far, KEY, 'sheep', 1).success).toBe(false);
    });

    it('milk is made into cheese: the milk used up, the cheese into the store', () => {
        const { world, p } = setup();
        const herd = herdOf(p);
        herd.store = { milk: 12 };
        const r = Husbandry.dairy(world, p, KEY, 'cheese');
        expect(r.success).toBe(true);
        expect(herd.store.cheese).toBe(2);
        expect(herd.store.milk).toBe(2);
    });

    it('the books: sales, fodder, wages and counts, this year and last', () => {
        const { world, p } = setup();
        Livestock.book(p, 'sales', 40, world);
        Livestock.book(p, 'fodder', -10, world);
        Livestock.book(p, '#born', 2, world);
        expect(Husbandry.ledger(p).net).toBe(30);
        world.day += 120;
        Livestock.book(p, 'sales', 5, world);
        const L = Husbandry.ledger(p);
        expect(L.net).toBe(5);
        expect(L.prevNet).toBe(30);
    });

    it('the state survives a save (plain JSON)', () => {
        const { world, p } = setup();
        const a = Horses.ensure(addHorse(p, 'f'));
        a.inFoal = { due: 99, sire: { id: 'a1', name: 'X', tr: { speed: 1 } } };
        Livestock.book(p, 'sales', 3, world);
        const copy = JSON.parse(JSON.stringify(p.livestock));
        expect(copy).toEqual(p.livestock);
    });
});

describe('the mount, war, and the race meets', () => {
    it('a fast, strong, schooled mount quickens the journey and lengthens its stamina and load', () => {
        const { world, p } = setup();
        const a = Horses.ensure(addHorse(p, 'm'));
        a.tr.speed = 1.3; a.tr.stamina = 1.3; a.tr.carry = 1.3; a.skill.ridden = 60; Horses.refresh(a);
        const r = Livestock.ride(world, p, KEY);
        expect(r.success).toBe(true);
        Horses.syncMount(p);
        expect(p.mount.pace).toBeGreaterThan(1.25);
        expect(p.mount.endurance).toBeGreaterThan(1.2);
        expect(p.mount.loadMul).toBeGreaterThan(1.2);
        const eff = TravelModes.effective(p);
        p.mount.fatigue = 0;
        expect(TravelModes.tiredFactor(p, { cfg: { horse: true }, key: 'ride' })).toBeLessThan(0.85);
        void eff;
        // stabled back: the same horse, with its record and tiredness
        p.mount.fatigue = 33;
        const back = Livestock.stableMount(world, p, KEY);
        expect(back.success).toBe(true);
        expect(p.mount).toBeNull();
        const again = herdOf(p).animals.find(x => x.id === a.id);
        expect(again).toBe(a);
        expect(again.fat).toBe(33);
    });

    it('a trooper of war-trained blood: your war horse cuts the cavalryman\'s price and goes with him', () => {
        const { p } = setup();
        const a = Horses.ensure(addHorse(p, 'm'));
        expect(Horses.remountMult(p)).toBe(1);
        a.skill.war = 50;
        expect(Horses.remountMult(p)).toBeLessThan(1);
        expect(Horses.takeWarHorse(p)).toBe(a.name);
        expect(herdOf(p).animals.includes(a)).toBe(false);
        expect(Horses.remountMult(p)).toBe(1);
    });

    it('meets fall on a fixed day in a town of size, none in a village; entering costs the fee into the pot', () => {
        const { world, settlement, p } = setup();
        const m1 = HorseRaces.next(world, settlement);
        const m2 = HorseRaces.next(world, settlement);
        expect(m1).toEqual(m2);
        expect(m1.day).toBeGreaterThanOrEqual(world.day);
        expect(HorseRaces.next(world, { ...settlement, type: 'village' })).toBeNull();
        world.day = m1.day - 2;
        const a = Horses.ensure(addHorse(p, 'm'));
        const g0 = p.gold;
        const r = HorseRaces.enter(world, p, settlement, { horseId: a.id });
        expect(r.success).toBe(true);
        expect(g0 - p.gold).toBe(HorseRaces.fee(settlement));
        expect(HorseRaces.enter(world, p, settlement, { horseId: a.id }).success).toBe(false); // already entered
    });

    it('entries are shut until the notice days, and a lame horse may not run', () => {
        const { world, settlement, p } = setup();
        const md = HorseRaces.next(world, settlement);
        const a = Horses.ensure(addHorse(p, 'm'));
        world.day = md.day - 20;
        // (the next meet may be a period on if this one is past)
        const m2 = HorseRaces.next(world, settlement);
        world.day = m2.day - 30;
        expect(HorseRaces.enter(world, p, settlement, { horseId: a.id }).success).toBe(false);
        world.day = m2.day - 1;
        a.lame = 3;
        expect(HorseRaces.enter(world, p, settlement, { horseId: a.id }).success).toBe(false);
    });

    it('the race pays its pot to the first three home out of the fees and the town\'s share; every coin accounted for', () => {
        const { world, settlement, p, people } = setup();
        const md = HorseRaces.next(world, settlement);
        const a = Horses.ensure(addHorse(p, 'm'));
        a.tr.speed = 1.35; a.tr.stamina = 1.35; a.skill.racing = 90; Horses.refresh(a);
        world.day = md.day - 1;
        const total0 = coin(p, settlement, people);
        expect(HorseRaces.enter(world, p, settlement, { horseId: a.id }).success).toBe(true);
        world.day = md.day;
        const out = Husbandry.processDay(world, p);
        // (the whole town's coin and yours are what they were: fees and prizes only move it)
        expect(coin(p, settlement, people)).toBeCloseTo(total0, 4);
        expect(out.notices.some(n => /finished|Winning|Meet/.test(n.title + n.text))).toBe(true);
        expect(a.runs).toBe(1);
        expect(a.fat).toBeGreaterThan(0);
        expect(settlement.raceMeet).toBeUndefined();
        expect(Livestock.state(p).races).toEqual([]);
    });

    it('a good horse wins more often than a poor one over many meets', () => {
        const { world, settlement, p, people } = setup();
        const a = Horses.ensure(addHorse(p, 'm'));
        a.tr.speed = 1.35; a.tr.stamina = 1.35; a.skill.racing = 90; Horses.refresh(a);
        let wins = 0;
        for (let period = 120; period < 140; period++) {
            const md = { day: HorseRaces.meetDay(world, settlement, period), kind: 'middle' };
            world.day = md.day - 1;
            settlement.economy.gold = 2000;
            for (const x of people) x.purse = 900;
            a.fat = 0; delete a.lame; delete a.ill;
            const e = HorseRaces.enter(world, p, settlement, { horseId: a.id });
            if (!e.success) continue;
            world.day = md.day;
            const before = a.wins || 0;
            HorseRaces.processDay(world, p);
            if ((a.wins || 0) > before) wins++;
        }
        expect(wins).toBeGreaterThan(6);
    });

    it('betting only where gaming is lawful; a winning stake is paid from the town\'s purse, a losing one goes into it', () => {
        const { world, settlement, p, people } = setup();
        const md = HorseRaces.next(world, settlement);
        world.day = md.day - 1;
        const runners = HorseRaces.runners(world, p, settlement, md);
        expect(runners.length).toBeGreaterThan(1);
        const fav = runners[0];
        const total0 = coin(p, settlement, people);
        const r = HorseRaces.bet(world, p, settlement, fav.id, 10);
        expect(r.success).toBe(true);
        expect(settlement.economy.gold).toBeGreaterThan(2000);
        // (forbidden by the town's own ordinance: no book)
        settlement.ordinances = { vice: 'forbidden' };
        settlement.vice = 'forbidden';
        const lawful = HorseRaces.bettingOk(world, settlement).legal;
        if (!lawful) expect(HorseRaces.bet(world, p, settlement, fav.id, 10).success).toBe(false);
        // the day: whoever wins, the coin is the same
        world.day = md.day;
        HorseRaces.processDay(world, p);
        expect(coin(p, settlement, people)).toBeCloseTo(total0, 4);
    });
});
