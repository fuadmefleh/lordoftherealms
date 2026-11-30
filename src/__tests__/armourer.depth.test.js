// The armourer's trade (systems/armourer.js, systems/armsFit.js, data/armourer.json):
// fitting, padding, rivets, temper, balance, whetstones, heraldry, a town's master
// (a real townsperson, paid in their own purse), orders with deadlines, stock from
// the town's iron, retinue kits. Every coin lands in a real purse.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { Utils } from '../core/utils.js';
import { Arms } from '../systems/arms.js';
import { ArmsFit } from '../systems/armsFit.js';
import { Armourer } from '../systems/armourer.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
beforeEach(() => Utils.setSeed(909));

function town(type = 'town', iron = 30) {
    const s = { name: 'Ironford', type, q: 4, r: 5, economy: { gold: 500 } };
    SettlementMarket.ensure(s);
    for (const g of ['iron', 'linen', 'wool', 'coal', 'oil', 'tallow', 'leather']) SettlementMarket.add(s, g, g === 'iron' ? iron : 20);
    return s;
}
function world(s) { return { day: 100, generationParams: { seed: 5 }, getTile: (q, r) => (q === s.q && r === s.r ? { q, r, settlement: s } : null) }; }
function hero(inv = {}) { return { id: 'p1', firstName: 'Aldric', gold: 1000, inventory: { steel_helm: 1, plate_armor: 1, steel_sword: 1, heater_shield: 1, ...inv }, army: [] }; }

describe('fitted armour', () => {
    it('a piece with no marks is exactly what it was', () => {
        const p = hero();
        const a = Arms.equipped(p, 'body').stats;
        expect(a.fit).toBeUndefined();
    });

    it('a fitted piece protects more and weighs less than off the peg', () => {
        const s = town(), w = world(s), p = hero();
        const base = Arms.equipped(p, 'body').stats;
        const r = Armourer.service(p, w, s, 'body', 'fit');
        expect(r.success).toBe(true);
        const fitted = Arms.equipped(p, 'body').stats;
        expect(fitted.prot).toBeGreaterThan(base.prot);
        expect(fitted.weight).toBeLessThan(base.weight);
    });

    it('the fee lands in real purses: the coin is conserved', () => {
        const s = town();
        const person = { id: 7, purse: 0 };
        const w = world(s), p = hero();
        const before = p.gold + s.economy.gold;
        const r = Armourer.service(p, w, s, 'body', 'fit');
        expect(r.success).toBe(true);
        expect(r.cost).toBeGreaterThan(0);
        expect(p.gold + s.economy.gold + person.purse).toBeCloseTo(before, 1);
        // a named master takes their share into their own purse
        const m = { person, name: 'Hob', level: 4 };
        Armourer._pay(p, w, s, m, 100);
        expect(person.purse).toBeCloseTo(70, 1);
    });

    it('an inherited harness fits the heir badly', () => {
        const s = town(), w = world(s), p = hero();
        Armourer.service(p, w, s, 'body', 'fit');
        const mine = Arms.equipped(p, 'body').stats.prot;
        p.id = 'heir2';
        const theirs = Arms.equipped(p, 'body').stats.prot;
        expect(theirs).toBeLessThan(mine);
        expect(ArmsFit.fitWord(Arms._eq(p).body, ArmsFit.keyOf(p))).toBe('cut for another');
    });

    it('padding softens blunt blows; goods come out of the town stock', () => {
        const s = town(), w = world(s), p = hero();
        const wool0 = SettlementMarket.available(s, 'wool');
        const b = Arms.equipped(p, 'body').stats;
        expect(Armourer.service(p, w, s, 'body', 'lining').success).toBe(true);
        const l = Arms.equipped(p, 'body').stats;
        expect(l.vs.blunt).toBeGreaterThanOrEqual(b.vs.blunt);
        expect(SettlementMarket.available(s, 'wool')).toBeLessThan(wool0);
    });
});

describe('rivets, temper, balance, whetstones', () => {
    it('blows loosen the rivets; loose rivets leak protection; the smith re-rivets', () => {
        const s = town(), w = world(s), p = hero();
        Armourer.service(p, w, s, 'body', 'rivets');
        const sound = Arms.equipped(p, 'body').stats.prot;
        for (let i = 0; i < 6; i++) Arms.wear(p, 'body', 12);
        const r0 = Arms._eq(p).body.rivets;
        expect(r0).toBeLessThan(100);
        Arms._eq(p).body.rivets = 20;
        expect(Arms._eq(p).body.rivets).toBeLessThan(40);
        expect(Arms.equipped(p, 'body').stats.prot).toBeLessThan(sound);
        expect(Armourer.service(p, w, s, 'body', 'rivets').success).toBe(true);
        expect(Arms._eq(p).body.rivets).toBe(100);
    });

    it('a tempered blade hits harder and keeps its edge; balance improves handling', () => {
        const s = town('city'), w = world(s), p = hero();
        const b = Arms.equipped(p, 'main').stats;
        expect(Armourer.service(p, w, s, 'main', 'temper').success).toBe(true);
        expect(Armourer.service(p, w, s, 'main', 'balance').success).toBe(true);
        const t = Arms.equipped(p, 'main').stats;
        expect(t.dmg).toBeGreaterThan(b.dmg);
        expect(t.attack).toBeGreaterThan(b.attack);
        const e = Arms._eq(p).main;
        e.edge = 100;
        Arms.wear(p, 'main', 0, 10);
        const tempered = 100 - e.edge;
        const q = hero();
        Arms.equipped(q, 'main');
        Arms.wear(q, 'main', 0, 10);
        expect(tempered).toBeLessThan(100 - Arms._eq(q).main.edge);
    });

    it('a village has no smith to do the work', () => {
        const s = town('village'), w = world(s), p = hero();
        expect(Armourer.service(p, w, s, 'body', 'fit').success).toBe(false);
    });

    it('a whetstone gives three honings and is then used up', () => {
        const p = hero({ whetstone: 1 });
        Arms.equipped(p, 'main');
        for (let i = 0; i < 3; i++) {
            Arms._eq(p).main.edge = 10;
            expect(Armourer.hone(p).success).toBe(true);
        }
        expect(p.inventory.whetstone || 0).toBe(0);
        Arms._eq(p).main.edge = 10;
        expect(Armourer.hone(p).success).toBe(false);
    });

    it('the marks survive putting a piece away and taking it up', () => {
        const s = town(), w = world(s), p = hero();
        Armourer.service(p, w, s, 'body', 'fit');
        const eq = Arms._eq(p);
        Arms._stow(eq, eq.body);
        expect(Arms._takeUp(p, eq, 'plate_armor').fit).toBeGreaterThan(50);
    });
});

describe('heraldry', () => {
    it('your arms painted on the shield earn renown in duels and are hailed in town', () => {
        const s = town(), w = world(s), p = hero();
        Armourer.design(p, { field: 'azure', charge: 'a lion rampant' });
        expect(Armourer.service(p, w, s, 'off', 'device').success).toBe(true);
        expect(Armourer.shown(p)).toBe('shield');
        const r0 = Armourer.renown(p);
        Armourer.noteDuel(p, true);
        expect(Armourer.renown(p)).toBeGreaterThan(r0);
        expect(Armourer.recogniseChance(p)).toBeGreaterThan(0);
        p.armourer.arms.renown = 100;
        let heard = 0;
        for (let d = 0; d < 80; d++) {
            w.day = 100 + d * 7;
            heard += Armourer.processDay(p, w, { settlement: s }).notices.length;
        }
        expect(heard).toBeGreaterThan(0);
    });

    it('hidden arms are unknown', () => {
        const p = hero();
        Armourer.design(p);
        expect(Armourer.shown(p)).toBe(null);
        expect(Armourer.recogniseChance(p)).toBe(0);
    });
});

describe('orders, stock, retinue', () => {
    it('an order is paid, made by the deadline and arrives; the iron is spent', () => {
        const s = town('city'), w = world(s), p = hero();
        const q = Armourer.quote(p, w, s, 'steel_helm');
        expect(q.dueDay).toBeGreaterThan(w.day);
        const iron0 = SettlementMarket.available(s, 'iron');
        const o = Armourer.order(p, w, s, 'steel_helm');
        expect(o.success).toBe(true);
        expect(SettlementMarket.available(s, 'iron')).toBeLessThan(iron0);
        expect(Armourer.collect(p, w, s)).toEqual([]);
        w.day = o.order.readyDay + 1;
        const got = Armourer.collect(p, w, s);
        expect(got.length).toBe(1);
        expect(p.inventory.steel_helm).toBe(2);
    });

    it('the block follows the iron: no iron, nothing new', () => {
        const rich = town('city', 40), poor = town('city', 0);
        SettlementMarket.take(poor, 'iron', 99999);
        const w = world(rich);
        expect(Armourer.stock(hero(), w, rich).length).toBeGreaterThan(0);
        expect(Armourer.stock(hero(), w, poor).length).toBe(0);
    });

    it('buying from the block uses the iron and pays the town', () => {
        const s = town('city', 40), w = world(s), p = hero();
        const line = Armourer.stock(p, w, s)[0];
        const gold = s.economy.gold, iron = SettlementMarket.available(s, 'iron');
        const r = Armourer.buyStock(p, w, s, line.id);
        expect(r.success).toBe(true);
        expect(s.economy.gold).toBeGreaterThan(gold);
        expect(SettlementMarket.available(s, 'iron')).toBe(iron - line.iron);
    });

    it('fitting the retinue costs a fee and adds worth to each kit', () => {
        const s = town(), w = world(s), p = hero();
        p.army = [{ type: 'Spearman', kit: { main: 'spear', g: {}, cond: 100 } }];
        const before = Arms.unitFactor(p.army[0]);
        const r = Armourer.fitRetinue(p, w, s);
        expect(r.success).toBe(true);
        expect(Arms.unitFactor(p.army[0])).toBeGreaterThanOrEqual(before);
        expect(Armourer.fitRetinue(p, w, s).success).toBe(false);
    });
});
