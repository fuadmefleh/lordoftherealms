// Growing up in the House (systems/childhood.js, data/childhood.json): stages, aptitudes that
// emerge from exposure, lessons that transfer to the adult, an indenture to a real town master
// (paid into their purse), mishaps and the answers to them, bonds, pilgrimage, the coming-of-age
// ceremony, and what the heir carries to the seat. Seeded; no coin from nowhere.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { Utils } from '../core/utils.js';
import { Childhood } from '../systems/childhood.js';
import { Upbringing } from '../systems/upbringing.js';
import { TradeSkills } from '../systems/tradeSkills.js';
import { TownSchool } from '../systems/townSchool.js';
import { PracticeSkills } from '../systems/practiceSkills.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
beforeEach(() => {
    Utils.setSeed(55);
    vi.restoreAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

function town(type = 'town') {
    return { name: 'Smithwick', type, q: 3, r: 4, economy: { gold: 400 }, folk: { people: [] } };
}
function world(s, day = 3000) {
    return { day, generationParams: { seed: 21 }, getTile: (q, r) => (q === s.q && r === s.r ? { q, r, settlement: s } : null) };
}
function child(id, age, extra = {}) {
    return { id, firstName: `Kid${id}`, gender: id % 2 ? 'male' : 'female', age, isAlive: true, skills: {}, strength: 5, faith: 5, ...extra };
}
function house(kids) {
    return { id: 'p1', gold: 500, q: 3, r: 4, inventory: { herbs: 2 }, skills: {}, children: kids, house: { history: [] } };
}
function months(p, w, s, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
        w.day += 30 - (w.day % 30 || 30) + (w.day % 30 === 0 ? 30 : 0);
        out.push(...Childhood.processDay(p, w, { settlement: s }).notices);
    }
    return out;
}
function master(person, level = 5) {
    vi.spyOn(TradeSkills, 'master').mockReturnValue({ person, name: 'Hob the smith', level, levelName: 'Master', role: 'Blacksmith' });
}

describe('stages', () => {
    it('a child is in the stage its age puts it in, and a notice marks the change', () => {
        const k = child(1, 5);
        expect(Childhood.stageOf(k).id).toBe('infancy');
        k.age = 6; expect(Childhood.stageOf(k).id).toBe('childhood');
        k.age = 11; expect(Childhood.stageOf(k).id).toBe('youth');
        k.age = 15; expect(Childhood.stageOf(k).id).toBe('coming');
        const s = town(), w = world(s), p = house([child(1, 5)]);
        w.day = 3000;
        Childhood.processDay(p, w, { settlement: s });
        p.children[0].age = 6;
        const n = Childhood.processDay(p, w, { settlement: s }).notices;
        expect(n.some(x => /Growing Up/.test(x.title))).toBe(true);
    });
});

describe('aptitudes', () => {
    it('a child raised where there is a smithy grows a feel for metal', () => {
        const s = town(), w = world(s), p = house([child(1, 8)]);
        const k = p.children[0];
        Childhood.growth(k).bent = 'metalwork';
        months(p, w, s, 40);
        const apt = Childhood.aptitudes(k);
        const metal = apt.find(a => a.id === 'metalwork');
        expect(metal.score).toBeGreaterThan(5);
        expect(['talent', 'gift']).toContain(metal.level);
    });

    it('a village has no smithy to hang around: no metalwork', () => {
        const s = town('village'), w = world(s), p = house([child(1, 8)]);
        const k = p.children[0];
        Childhood.growth(k).bent = 'horses';
        months(p, w, s, 10);
        expect(Childhood.growth(k).apt.metalwork || 0).toBe(0);
    });

    it('the bent is fixed by a hash', () => {
        const w = world(town());
        const k = child(1, 8);
        const b = Childhood.bent(w, k);
        k.upbringing.growth.bent = null;
        expect(Childhood.bent(w, k)).toBe(b);
    });

    it('a talent suggests the path that suits it', () => {
        const k = child(1, 12);
        Upbringing.ensure(k);
        Childhood.growth(k).apt.arms = 15;
        expect(Childhood.suggest(k)).toEqual({ kind: 'squire', aptitude: 'arms' });
    });
});

describe('lessons', () => {
    it('reading, arms and manners land in what the adult keeps', () => {
        const s = town(), w = world(s), p = house([child(1, 9)]);
        const k = p.children[0];
        Childhood.setLesson(p, w, k.id, 'reading', 'parent');
        months(p, w, s, 6);
        expect(k.literacy).toBeGreaterThan(5);
        const lit = k.literacy;
        Childhood.setLesson(p, w, k.id, 'arms', 'parent');
        months(p, w, s, 12);
        expect(k.skills.combat + (k.upbringing.xp['skill:combat'] || 0)).toBeGreaterThan(0);
        expect(k.literacy).toBe(lit);
    });

    it('the school charges a fee into the schoolmaster\'s own purse', () => {
        const s = town(), w = world(s), p = house([child(1, 9)]);
        const person = { id: 9, purse: 0 };
        vi.spyOn(TownSchool, 'master').mockReturnValue(person);
        const gold = p.gold;
        expect(Childhood.setLesson(p, w, 1, 'reading', 'school', s).success).toBe(true);
        months(p, w, s, 3);
        expect(person.purse).toBeGreaterThan(0);
        expect(p.gold).toBeCloseTo(gold - person.purse - (s.economy.gold - 400), 1);
    });

    it('no schoolmaster, no school', () => {
        const s = town(), w = world(s), p = house([child(1, 9)]);
        vi.spyOn(TownSchool, 'master').mockReturnValue(null);
        expect(Childhood.setLesson(p, w, 1, 'reading', 'school', s).success).toBe(false);
    });
});

describe('indenture', () => {
    it('a child is bound to a real master: the fee lands in their purse; the trade goes to the heir', () => {
        const s = town(), w = world(s), p = house([child(1, 11)]);
        const person = { id: 5, purse: 0 };
        master(person);
        const gold = p.gold, town0 = s.economy.gold;
        const r = Childhood.apprentice(p, w, 1, s, 'smithing');
        expect(r.success).toBe(true);
        expect(person.purse).toBeGreaterThan(0);
        expect(person.purse + (s.economy.gold - town0)).toBeCloseTo(gold - p.gold, 1);
        months(p, w, s, 30);
        const k = p.children[0];
        expect(Childhood.growth(k).trades.smithing).toBeGreaterThan(5);
        expect(Childhood.bond(k, 'master')).toBeGreaterThan(20);
        // the heir takes the seat with the trade
        const heirHolder = { skills: {} };
        const lvl0 = PracticeSkills.level(heirHolder, 'smithing');
        const out = Childhood.onSuccession(heirHolder, w, k);
        expect(out.trades).toContain('smithing');
        expect(PracticeSkills.level(heirHolder, 'smithing')).toBeGreaterThanOrEqual(lvl0);
    });

    it('too young, no master, no purse: refused', () => {
        const s = town(), w = world(s), p = house([child(1, 7)]);
        expect(Childhood.apprentice(p, w, 1, s, 'smithing').success).toBe(false);
        p.children[0].age = 12;
        vi.spyOn(TradeSkills, 'master').mockReturnValue(null);
        expect(Childhood.apprentice(p, w, 1, s, 'smithing').success).toBe(false);
        master({ id: 5, purse: 0 });
        p.gold = 1;
        expect(Childhood.apprentice(p, w, 1, s, 'smithing').success).toBe(false);
    });

    it('unpaid board breaks the indenture', () => {
        const s = town(), w = world(s), p = house([child(1, 11)]);
        master({ id: 5, purse: 0 });
        Childhood.apprentice(p, w, 1, s, 'smithing');
        p.gold = 0;
        w.day += 130;
        const n = [];
        for (let i = 0; i < 6; i++) { w.day = Math.ceil((w.day + 1) / 30) * 30; n.push(...Childhood.processDay(p, w, { settlement: s }).notices); }
        expect(Childhood.growth(p.children[0]).indenture).toBe(null);
        expect(n.some(x => /Indenture Broken/.test(x.title))).toBe(true);
    });
});

describe('mishaps', () => {
    function forceMishap(p, w, k, id) {
        const g = Childhood.growth(k);
        g.mishap = { id, day: w.day, expires: w.day + 20, siblingId: null };
    }

    it('a fever treated by a physician is paid to the physician and may be survived', () => {
        const s = town(), w = world(s), p = house([child(1, 7)]);
        const doc = { id: 3, purse: 0 };
        vi.spyOn(TradeSkills, 'master').mockReturnValue({ person: doc, name: 'Dr', level: 5 });
        forceMishap(p, w, p.children[0], 'illness');
        const pm = Childhood.pendingMishap(p, p.children[0]);
        expect(pm.choices.length).toBe(4);
        const r = Childhood.respond(p, w, 1, 'physician', s);
        expect(r.success).toBe(true);
        expect(doc.purse).toBeGreaterThan(0);
        expect(Childhood.growth(p.children[0]).mishap).toBe(null);
    });

    it('an unanswered mishap takes its default after it lapses', () => {
        const s = town(), w = world(s), p = house([child(1, 9)]);
        forceMishap(p, w, p.children[0], 'bullying');
        w.day += 25;
        const n = Childhood.processDay(p, w, { settlement: s }).notices;
        expect(n.some(x => /Left to the household/.test(x.text))).toBe(true);
        expect(Childhood.growth(p.children[0]).mishap).toBe(null);
    });

    it('a response shapes the child\'s character', () => {
        const s = town(), w = world(s), p = house([child(1, 9)]);
        forceMishap(p, w, p.children[0], 'bullying');
        Childhood.respond(p, w, 1, 'fight', s);
        expect(Upbringing.ensure(p.children[0]).seeds.brave).toBeGreaterThan(0);
        expect(Childhood.growth(p.children[0]).apt.arms).toBeGreaterThan(0);
    });

    it('mischief damages are paid to the neighbour\'s own purse', () => {
        const s = town(), w = world(s), p = house([child(1, 9)]);
        s.folk.people = [{ id: 1, role: 'villager', purse: 0 }];
        const spy = vi.spyOn(Childhood, '_person').mockReturnValue(s.folk.people[0]);
        forceMishap(p, w, p.children[0], 'mischief');
        Childhood.respond(p, w, 1, 'pay', s);
        expect(spy).toHaveBeenCalled();
        expect(s.folk.people[0].purse).toBeGreaterThan(0);
    });

    it('mishaps roll from a hash and are reproducible', () => {
        const s = town(), p1 = house([child(1, 9)]), p2 = house([child(1, 9)]);
        const w1 = world(s), w2 = world(s);
        const a = [], b = [];
        for (let i = 0; i < 60; i++) {
            w1.day = 3000 + i * 30; w2.day = 3000 + i * 30;
            const g1 = Childhood.growth(p1.children[0]), g2 = Childhood.growth(p2.children[0]);
            g1.mishap = null; g2.mishap = null;
            a.push(Childhood._rollMishap(p1, w1, p1.children[0])); b.push(Childhood._rollMishap(p2, w2, p2.children[0]));
        }
        expect(a.map(x => x && x.id)).toEqual(b.map(x => x && x.id));
        expect(a.some(Boolean)).toBe(true);
    });
});

describe('bonds and pilgrimage', () => {
    it('siblings of an age grow close, or fall out', () => {
        const s = town(), w = world(s), p = house([child(1, 8), child(2, 9)]);
        months(p, w, s, 50);
        const v = Childhood.bond(p.children[0], 'sibling:2');
        expect(v).not.toBe(0);
        expect(Childhood.bond(p.children[1], 'sibling:1')).toBe(v);
    });

    it('a youth sent on pilgrimage pays alms, is gone a month, and comes home with faith', () => {
        const s = town(), w = world(s), p = house([child(1, 12)]);
        const k = p.children[0];
        const gold = p.gold, f0 = k.faith;
        const r = Childhood.pilgrimage(p, w, 1, s);
        expect(r.success).toBe(true);
        expect(p.gold).toBeLessThan(gold);
        expect(Childhood.isTravelling(k)).toBe(true);
        expect(Childhood.pilgrimage(p, w, 1, s).success).toBe(false);
        w.day = r.until + 30 - ((r.until) % 30);
        Childhood.processDay(p, w, { settlement: s });
        expect(Childhood.isTravelling(k)).toBe(false);
        expect(k.faith + (k.upbringing.xp['stat:faith'] || 0)).toBeGreaterThan(f0);
        expect(Childhood.pilgrimage(p, w, 1, s).success).toBe(true);
    });

    it('a small child is too young to go', () => {
        const s = town(), w = world(s), p = house([child(1, 8)]);
        expect(Childhood.pilgrimage(p, w, 1, s).success).toBe(false);
    });
});

describe('coming of age', () => {
    it('is offered at 15, and a lapsed offer is a quiet supper', () => {
        const s = town(), w = world(s), p = house([child(1, 15)]);
        const n = Childhood.processDay(p, w, { settlement: s }).notices;
        expect(n.some(x => /Coming of Age/.test(x.title))).toBe(true);
        const g = Childhood.growth(p.children[0]);
        w.day = g.ceremony.expires + 1;
        Childhood.processDay(p, w, { settlement: s });
        expect(g.ceremony.done).toBeTruthy();
        expect(g.ceremony.id).toBe('quiet');
    });

    it('a knighting costs coin, marks the child, and gives a blade from your own packs', () => {
        const s = town(), w = world(s), p = house([child(1, 15)]);
        p.inventory.iron_sword = 1;
        p.inventory.steel_sword = 1;
        const k = p.children[0];
        Childhood.growth(k).apt.arms = 20;
        const opts = Childhood.ceremonyOptions(p, k);
        expect(opts.find(o => o.id === 'knighting').suited).toBe(true);
        const gold = p.gold, town0 = s.economy.gold;
        const r = Childhood.holdCeremony(p, w, 1, 'knighting', s);
        expect(r.success).toBe(true);
        expect(gold - p.gold).toBeCloseTo(s.economy.gold - town0, 1);
        expect(r.suggest.kind).toBe('squire');
        expect(Upbringing.ensure(k).seeds.brave).toBeGreaterThan(0);
        expect(Childhood.holdCeremony(p, w, 1, 'quiet', s).success).toBe(false);
        if (r.gift) expect(k.gifts).toContain(r.gift);
    });
});
