// Depth under the bench: production chains, tools that wear, workshop fittings,
// fuel, learned recipes, the maker's mark, salvage, unmaking, hands, orders
// (player/craftDepth.js, player/craftWorks.js, data/craftDepth.json). Seeded.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Grades } from '../core/grades.js';
import { Crafting } from '../player/crafting.js';
import { CraftDepth } from '../player/craftDepth.js';
import { CraftWorks } from '../player/craftWorks.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(4242));

function crafter(over = {}) {
    return {
        name: 'Aldric Test', gold: 1000, health: 60, maxHealth: 100, strength: 5, intelligence: 5, charisma: 5, faith: 5, luck: 5,
        renown: 0, karma: 0, inventory: {}, maxInventory: 400, reputation: {},
        skills: { commerce: 1, combat: 1, leadership: 1, diplomacy: 1, stealth: 1, cartography: 0 },
        ...over,
    };
}

const OWNED_SMITHY = { type: 'player_blacksmith', isPlayerOwned: true };

describe('production chains: every stage is a real good', () => {
    const GOODS = () => DataLoader._gamedata.playerEconomy.GOODS;

    it('every ingredient and every product of every recipe is a priced good', () => {
        const missing = [];
        for (const r of Crafting.recipes()) {
            for (const g of [...Object.keys(r.ingredients), ...Object.keys(r.result)]) if (!GOODS()[g.toUpperCase()]) missing.push(`${r.id}:${g}`);
        }
        expect(missing).toEqual([]);
    });

    it('the chains are there, stage by stage, and each stage feeds the next', () => {
        const chain = [
            ['make_charcoal', 'bloom_charcoal', 'hammer_bloom', 'forge_iron_blade', 'hilt_iron_sword'],
            ['spin_yarn', 'weave_cloth'],
            ['malt_grain', 'brew_malt_ale'],
            ['tan_hides', 'make_belt'],
        ];
        for (const ids of chain) {
            const rs = ids.map(id => Crafting.recipe(id));
            expect(rs.every(Boolean), ids.join()).toBe(true);
            for (let i = 1; i < rs.length; i++) {
                const made = Object.keys(rs[i - 1].result);
                const next = Object.keys(rs[i].ingredients);
                expect(next.some(g => made.includes(g)) || ids[i] === 'make_belt', `${ids[i - 1]} -> ${ids[i]}`).toBe(true);
            }
        }
        expect(Crafting.recipes().length).toBeGreaterThan(180);
        for (const st of ['brew', 'tan', 'smelt']) expect(Crafting.recipes(st).length).toBeGreaterThan(14 - (st === 'brew' ? 3 : 0));
    });

    it('a made chain runs end to end from the pack, consuming each stage', () => {
        const p = crafter({ inventory: { wood: 4, ore: 3, grip: 1 }, skills: { smithing: 6 } });
        const out = (id, ctx = {}) => Crafting.craft(p, id, { forgeScore: 70, ...ctx });
        for (let i = 0; i < 40 && !(p.inventory.charcoal >= 5); i++) { p.inventory.wood = Math.max(p.inventory.wood || 0, 4); out('make_charcoal'); }
        expect(p.inventory.charcoal).toBeGreaterThanOrEqual(3);
        let r = out('bloom_charcoal');
        for (let i = 0; i < 20 && !r.success; i++) { p.inventory.ore = (p.inventory.ore || 0) + 3; p.inventory.charcoal = (p.inventory.charcoal || 0) + 2; r = out('bloom_charcoal'); }
        expect(r.success).toBe(true);
        expect(p.inventory.iron_bloom).toBeGreaterThanOrEqual(2);
        const before = p.inventory.iron_bloom;
        p.inventory.charcoal = (p.inventory.charcoal || 0) + 2;
        let h = out('hammer_bloom');
        for (let i = 0; i < 20 && !h.success; i++) { p.inventory.iron_bloom = (p.inventory.iron_bloom || 0) + 2; p.inventory.charcoal = (p.inventory.charcoal || 0) + 1; h = out('hammer_bloom'); }
        expect(h.success).toBe(true);
        expect(p.inventory.iron).toBeGreaterThanOrEqual(2);
        expect(before).toBeGreaterThanOrEqual(2);
    });
});

describe('tools that wear and are mended', () => {
    it('each piece of work wears the tool in use; it helps less as it wears and breaks at 0', () => {
        const p = crafter({ inventory: { tools: 2, iron: 9 }, skills: { smithing: 3 } });
        const r = Crafting.recipe('forge_horseshoes');
        expect(CraftDepth.condition(p, 'tools')).toBe(100);
        expect(Crafting.odds(p, r, {}).parts.tool.factor).toBe(1);
        const res = Crafting.craft(p, r, { forgeScore: 50 });
        expect(res.toolCondition).toBeLessThan(100);
        expect(CraftDepth.condition(p, 'tools')).toBeLessThan(100);
        expect(Crafting.odds(p, r, {}).parts.tool.factor).toBeLessThan(1);
        let broke = false;
        for (let i = 0; i < 200 && !broke; i++) broke = CraftDepth.wearTool(p, Crafting.toolsFor(p, r), r).broke;
        expect(broke).toBe(true);
        // one unit broke, the next is new
        expect(p.inventory.tools).toBe(1);
        expect(CraftDepth.condition(p, 'tools')).toBe(100);
    });

    it('a good smith\'s hammer outweighs plain tools at the forge, but not at the loom', () => {
        const smith = Crafting.recipe('forge_nails');
        const plain = crafter({ inventory: { tools: 1, iron: 1 } });
        const hammer = crafter({ inventory: { smiths_hammer: 1, iron: 1 } });
        expect(Crafting.odds(hammer, smith, {}).score).toBeGreaterThan(Crafting.odds(plain, smith, {}).score);
        const loom = Crafting.recipe('spin_yarn');
        expect(Crafting.toolsFor(crafter({ inventory: { smiths_hammer: 1 } }), loom)).toBeNull();
        expect(Crafting.toolsFor(crafter({ inventory: { weavers_shuttle: 1 } }), loom).item).toBe('weavers_shuttle');
    });

    it('repair takes real goods and puts the condition back', () => {
        const p = crafter({ inventory: { tools: 1, iron: 1 } });
        CraftDepth.state(p).tools.tools = 20;
        const r = CraftDepth.repairTool(p, 'tools');
        expect(r.ok).toBe(true);
        expect(p.inventory.iron).toBeUndefined();
        expect(CraftDepth.condition(p, 'tools')).toBe(75);
        expect(CraftDepth.repairTool(p, 'tools').ok).toBe(false);
        const bare = crafter({ inventory: { tools: 1 } });
        CraftDepth.state(bare).tools.tools = 10;
        expect(CraftDepth.repairTool(bare, 'tools').ok).toBe(false); // no iron to mend it with
        expect(CraftDepth.condition(bare, 'tools')).toBe(10);
    });
});

describe('workshop fittings, fuel, practice and seasons', () => {
    it('a fitting is built from goods and helps only in a workshop you own', () => {
        const p = crafter({ inventory: { steel: 2, iron_ingot: 2 } });
        const r = Crafting.recipe('forge_iron_blade');
        const base = Crafting.odds(p, r, { building: OWNED_SMITHY });
        expect(CraftDepth.buildUpgrade(p, 'arms', 'anvil').ok).toBe(true);
        expect(p.inventory.steel).toBeUndefined();
        expect(p.inventory.iron_ingot).toBeUndefined();
        const owned = Crafting.odds(p, r, { building: OWNED_SMITHY });
        const hired = Crafting.odds(p, r, { building: { type: 'blacksmith' } });
        expect(owned.score).toBeGreaterThan(base.score);
        expect(owned.fail).toBeLessThan(base.fail);
        expect(hired.depth.parts.upgrades.ids).toEqual([]);
        expect(CraftDepth.buildUpgrade(p, 'arms', 'anvil').ok).toBe(false);
    });

    it('a recipe that needs a fitting is shut without it, and its prerequisite fitting comes first', () => {
        const p = crafter({ inventory: { charcoal: 2, clay: 9, stone: 20 } });
        CraftDepth.learn(p, 'crucible_steel', 'master');
        const r = Crafting.recipe('crucible_steel');
        expect(Crafting.craft(p, r, { building: OWNED_SMITHY }).success).toBe(false);
        expect(CraftDepth.buildUpgrade(p, 'smelt', 'crucible').ok).toBe(false);
        expect(CraftDepth.buildUpgrade(p, 'smelt', 'clay_lining').ok).toBe(true);
        expect(CraftDepth.buildUpgrade(p, 'smelt', 'crucible').ok).toBe(false); // wants an ingot too
        p.inventory.iron_ingot = 4;
        expect(CraftDepth.buildUpgrade(p, 'smelt', 'crucible').ok).toBe(true);
        expect(p.inventory.iron_ingot).toBe(3);
        expect(Crafting.blocked(p, r, { building: OWNED_SMITHY })).toBeNull();
        expect(Crafting.blocked(p, r, { building: { type: 'blacksmith' } })).toMatch(/workshop of yours/);
    });

    it('hot work without fuel goes cold; fuel is burnt, charcoal the hottest', () => {
        const r = Crafting.recipe('forge_nails');
        const cold = crafter({ inventory: { iron: 5 } });
        const warm = crafter({ inventory: { iron: 5, firewood: 3 } });
        const hot = crafter({ inventory: { iron: 5, charcoal: 3, firewood: 3 } });
        const oc = Crafting.odds(cold, r, {});
        expect(oc.depth.parts.fuel.cold).toBe(true);
        expect(Crafting.odds(warm, r, {}).score).toBeGreaterThan(oc.score);
        expect(Crafting.odds(hot, r, {}).depth.parts.fuel.item).toBe('charcoal');
        expect(Crafting.odds(hot, r, {}).speed).toBeLessThan(oc.speed);
        const res = Crafting.craft(hot, r, { forgeScore: 80 });
        expect(res.burned).toEqual({ item: 'charcoal', n: 1 });
        expect(hot.inventory.charcoal).toBe(2);
        // a recipe that already burns coal needs no more
        expect(CraftDepth.fuelNeed(Crafting.recipe('coal_iron_ingot'))).toBe(0);
    });

    it('practice at a recipe improves it, and the season of the stuff counts', () => {
        const p = crafter({ inventory: { hide: 3, wood: 1 } });
        const r = Crafting.recipe('boots_craft');
        const before = Crafting.odds(p, r, {}).score;
        CraftDepth.state(p).practice.boots_craft = 10;
        expect(Crafting.odds(p, r, {}).score).toBeGreaterThan(before);
        CraftDepth.state(p).practice.boots_craft = 1000;
        expect(CraftDepth.familiarity(p, 'boots_craft')).toBe(0.4);
        const wine = Crafting.recipe('vintage_wine');
        expect(CraftDepth.seasonBonus(wine, 30)).not.toBe(CraftDepth.seasonBonus(wine, 30 + 45 * 2));
    });
});

describe('recipes to learn', () => {
    it('hidden and unworkable until learned, by any route', () => {
        const p = crafter({ inventory: { tin: 3, copper: 1 }, skills: { smithing: 3 } });
        const r = Crafting.recipe('pewter_cast');
        expect(Crafting.knows(p, r)).toBe(false);
        expect(Crafting.canCraft(p, r)).toBe(false);
        expect(Crafting.craft(p, r, {}).success).toBe(false);
        expect(CraftDepth.learn(p, 'pewter_cast', 'ruin').ok).toBe(true);
        expect(Crafting.canCraft(p, r)).toBe(true);
        expect(CraftDepth.learn(p, 'pewter_cast', 'ruin').ok).toBe(false);
        expect(CraftDepth.state(p).known.pewter_cast).toBe('ruin');
    });

    it('lore from ruins gives the easiest unknown method first', () => {
        const p = crafter();
        const got = CraftWorks.loreFromRuin(p);
        expect(got.ok).toBe(true);
        expect(Crafting.knows(p, got.recipe)).toBe(true);
    });

    it('a book you hold teaches, and is kept; each book once', () => {
        const p = crafter({ inventory: { book: 1 } });
        Utils.setSeed(1);
        let learned = null;
        for (let i = 0; i < 1; i++) { const r = CraftWorks.study(p); if (r.recipe) learned = r.recipe; }
        const again = CraftWorks.study(p);
        expect(again.ok).toBe(false);
        expect(p.inventory.book).toBe(1);
        expect(CraftDepth.state(p).booksRead).toBe(1);
        if (learned) expect(Crafting.knows(p, learned)).toBe(true);
        expect(CraftWorks.study(crafter()).ok).toBe(false);
    });

    it('experiments with the right goods find a method; the goods are used either way', () => {
        let found = null;
        for (let seed = 1; seed < 80 && !found; seed++) {
            Utils.setSeed(seed);
            const p = crafter({ inventory: { tin: 1, copper: 1, salt: 1 }, skills: { smithing: 5 }, intelligence: 8 });
            const r = CraftWorks.experiment(p, ['tin', 'copper']);
            expect(p.inventory.tin).toBeUndefined();
            expect(p.inventory.salt).toBe(1);
            if (r.found) found = { p, r };
        }
        expect(found).toBeTruthy();
        expect(Crafting.knows(found.p, Crafting.recipe('pewter_cast'))).toBe(true);
        const none = CraftWorks.experiment(crafter({ inventory: { wood: 1, salt: 1 } }), ['wood', 'salt']);
        expect(none.found).toBeUndefined();
    });

    it('a master of the trade teaches for a fee paid into their own purse', () => {
        const p = crafter({ gold: 500, skills: { smithing: 5 } });
        const person = { id: 7, first: 'Hob', last: 'Smith', job: { id: 'smith', rank: 'master' }, born: -9000, purse: 10 };
        const folk = { q: 3, r: 4, people: [person], names: {} };
        const s = { q: 3, r: 4, name: 'Anvilton', type: 'town', folk };
        const list = CraftWorks.teachers(p, { day: 1 }, s);
        expect(list.length).toBe(1);
        const e = list[0].teaches.find(t => t.recipe.id === 'pewter_cast');
        expect(e.ok).toBe(true);
        const before = person.purse;
        const r = CraftWorks.learnFromMaster(p, { day: 1 }, s, list[0].key, 'pewter_cast');
        expect(r.ok).toBe(true);
        expect(p.gold).toBe(500 - e.fee);
        expect(person.purse).toBeGreaterThanOrEqual(before + e.fee - 0.01);
        // a poor or unskilled student is refused
        const poor = crafter({ gold: 1, skills: { smithing: 5 } });
        expect(CraftWorks.learnFromMaster(poor, { day: 1 }, s, list[0].key, 'pewter_cast').ok).toBe(false);
    });
});

describe('the maker\'s mark, renown and salvage', () => {
    it('masterwork pieces carry your name, sell for more, raise renown, and the mark leaves with the piece', () => {
        const p = crafter({ inventory: { iron_sword: 3 }, skills: { smithing: 6 } });
        const r = Crafting.recipe('forge_iron_sword');
        const plain = Crafting.saleMult(p, 'iron_sword', 3);
        const mark = CraftDepth.recordMade(p, r, Grades.index('masterwork'), { level: 6, day: 12 });
        expect(mark.marked).toBe(true);
        expect(mark.entry.name).toBe("Aldric's Iron Arming Sword");
        expect(p.renown).toBeGreaterThan(0);
        expect(CraftDepth.marked(p, 'iron_sword')).toBe(1);
        expect(Crafting.saleMult(p, 'iron_sword', 3)).toBeGreaterThan(plain);
        const rn = p.renown;
        Crafting.onSold(p, 'iron_sword', 3);
        expect(p.renown).toBeGreaterThan(rn);
        p.inventory.iron_sword = 0;
        expect(CraftDepth.marked(p, 'iron_sword')).toBe(0);
        // Common and Fine work (below a master's hand) carry none
        expect(CraftDepth.recordMade(p, r, Grades.index('fine'), { level: 3 }).marked).toBe(false);
        expect(CraftDepth.recordMade(p, r, Grades.index('fine'), { level: 9 }).marked).toBe(true);
        expect(CraftDepth.fame(p).name).toBeTruthy();
    });

    it('a spoiled batch leaves scrap, a real good, from what was lost', () => {
        let res = null;
        for (let seed = 1; seed < 400 && !(res && res.failed); seed++) {
            Utils.setSeed(seed);
            const p = crafter({ inventory: { steel: 4, iron: 4 } });
            res = Crafting.craft(p, 'forge_steel_blade', { forgeScore: 5 });
            if (res.failed) {
                expect(res.salvaged.scrap_iron).toBeGreaterThanOrEqual(1);
                expect(p.inventory.scrap_iron).toBe(res.salvaged.scrap_iron);
            }
        }
        expect(res.failed).toBe(true);
        expect(CraftDepth.salvage('smithing', { iron: 3 })).toEqual({ scrap_iron: 1 });
        expect(CraftDepth.salvage('smithing', { iron: 1 })).toEqual({});
        expect(CraftDepth.salvage('cooking', { grain: 4 })).toEqual({});
    });
});

describe('unmaking', () => {
    it('a piece is broken into a share of its parts, the piece gone', () => {
        const p = crafter({ inventory: { iron_sword: 2 }, skills: { smithing: 4 } });
        const q = CraftWorks.recycleQuote(p, 'iron_sword');
        expect(q.ok).toBe(true);
        expect(q.parts.iron).toBeGreaterThanOrEqual(1);
        expect(q.parts.iron).toBeLessThan(3); // never as much as went in
        const r = CraftWorks.recycle(p, 'iron_sword');
        expect(r.ok).toBe(true);
        expect(p.inventory.iron_sword).toBe(1);
        expect(p.inventory.iron).toBe(q.parts.iron);
        expect(CraftWorks.recycleQuote(p, 'cooked_meal').ok).toBe(false);
        expect(CraftWorks.recycleQuote(p, 'beer').ok).toBe(false);
    });
});

describe('hands at the bench', () => {
    function shopWorld() {
        const person = { id: 3, first: 'Wat', last: 'Tanner', gender: 'm', job: { id: 'labourer', rank: 'master', employer: 'player', pk: 'apprentice', wage: 4, paid: 0, prev: 'smith' }, purse: 5 };
        const folk = { q: 3, r: 4, people: [person] };
        const s = { q: 3, r: 4, name: 'Anvilton', type: 'town', folk };
        const world = { day: 20, generationParams: { seed: 7 }, getSettlementViews: () => [s], getTile: () => ({ settlement: s }) };
        return { person, s, world };
    }

    it('an apprentice works the set recipe from the store-room, in your workshop, and grows', () => {
        const { person, s, world } = shopWorld();
        const p = crafter({ properties: [{ q: 3, r: 4, type: 'blacksmith', name: 'My forge' }], merchantPrince: { warehouses: [{ q: 3, r: 4, goods: { iron: 30 } }] } });
        const hands = CraftWorks.hands(world, p);
        expect(hands.length).toBe(1);
        expect(CraftWorks.setWork(p, world, hands[0].key, 'forge_nails').ok).toBe(true);
        const lvl0 = CraftWorks.handLevel(CraftWorks.hands(world, p)[0], 'smithing');
        let made = 0;
        for (let d = 0; d < 20; d++) CraftWorks.processDay(p, world);
        const store = p.merchantPrince.warehouses[0].goods;
        made = person.craft.made;
        expect(made).toBeGreaterThan(5);
        expect(store.nails).toBeGreaterThanOrEqual(12 * made);
        // the iron they used came out of the store-room (nothing from nowhere)
        expect(30 - store.iron).toBe(made + person.craft.spoiled * 1);
        expect(CraftWorks.handLevel(CraftWorks.hands(world, p)[0], 'smithing')).toBeGreaterThan(lvl0);
    });

    it('without a workshop of yours or a store-room they stand idle, with a reason', () => {
        const { world } = shopWorld();
        const p = crafter({ properties: [{ q: 3, r: 4, type: 'blacksmith' }], merchantPrince: { warehouses: [] } });
        const h = CraftWorks.hands(world, p)[0];
        CraftWorks.setWork(p, world, h.key, 'forge_nails');
        const out = CraftWorks.processDay(p, world);
        expect(out.notices[0].text).toMatch(/store-room/);
        const bare = crafter({ properties: [] });
        expect(CraftWorks.setWork(bare, world, h.key, 'forge_nails').ok).toBe(false);
    });

    it('you can teach a hand what you know better than they', () => {
        const { world } = shopWorld();
        const p = crafter({ skills: { smithing: 6 }, properties: [{ q: 3, r: 4, type: 'blacksmith' }] });
        const h = CraftWorks.hands(world, p)[0];
        CraftWorks.setWork(p, world, h.key, 'forge_nails');
        const t = CraftWorks.teachHand(p, world, h.key);
        expect(t.ok).toBe(true);
        expect(t.hours).toBeGreaterThan(0);
        expect(CraftWorks.handLevel(CraftWorks.hands(world, p)[0], 'smithing')).toBeGreaterThan(0.6);
    });
});

describe('orders from the town', () => {
    function ordersWorld() {
        const s = { name: 'Orderby', type: 'town', population: 3000, kingdom: null, q: 5, r: 6, guilds: null };
        SettlementMarket.ensure(s);
        Economy.initSettlement(s);
        s.economy.gold = 5000;
        const world = { day: 30, generationParams: { seed: 11 }, getTile: () => ({ settlement: s }) };
        return { s, world };
    }

    it('the board is seeded by the world, the town and the week, and holds only what you can make', () => {
        const { s, world } = ordersWorld();
        const p = crafter({ skills: { smithing: 3, carpentry: 3 } });
        const a = CraftWorks.orders(p, world, s).map(o => `${o.item}:${o.qty}:${o.minGrade}:${o.deadline}:${o.unit}`);
        const p2 = crafter({ skills: { smithing: 3, carpentry: 3 } });
        const b = CraftWorks.orders(p2, world, s).map(o => `${o.item}:${o.qty}:${o.minGrade}:${o.deadline}:${o.unit}`);
        expect(a.length).toBeGreaterThan(0);
        expect(a).toEqual(b);
        for (const o of CraftWorks.orders(p, world, s)) {
            const r = Crafting.recipe(o.recipe);
            expect(Crafting.knows(p, r)).toBe(true);
            expect(o.deadline).toBeGreaterThan(world.day);
            expect(o.unit).toBeGreaterThan(0);
        }
        world.day += 14;
        const later = CraftWorks.orders(p, world, s).map(o => o.id);
        expect(later).not.toEqual(CraftWorks.orders(p2, { ...world, day: 30 }, s).map(o => o.id));
    });

    it('delivery takes the goods at the grade asked, and the town pays out of its own purse', () => {
        const { s, world } = ordersWorld();
        const p = crafter();
        const o = CraftWorks.orders(p, world, s)[0];
        const item = o.item;
        // too few, too poor
        expect(CraftWorks.deliver(p, world, s, o.id).ok).toBe(false);
        const gi = Math.max(Grades.index(o.minGrade), 1);
        p.inventory[item] = o.qty + 1;
        Grades.add(p, item, o.qty + 1, gi);
        const purse0 = s.economy.gold;
        const gold0 = p.gold;
        const res = CraftWorks.deliver(p, world, s, o.id);
        expect(res.ok).toBe(true);
        expect(res.qty).toBe(o.qty);
        expect(p.inventory[item]).toBe(1);
        expect(p.gold).toBeCloseTo(gold0 + res.paid, 1);
        expect(purse0 - s.economy.gold).toBeCloseTo(res.paid, 1);
        expect(res.paid).toBeCloseTo(o.qty * o.unit, 1);
        expect(CraftDepth.state(p).renown).toBeGreaterThan(0);
        expect(CraftWorks.orders(p, world, s).find(x => x.id === o.id)).toBeUndefined();
    });

    it('a short purse pays what it holds, and a late delivery is refused', () => {
        const { s, world } = ordersWorld();
        const p = crafter();
        const o = CraftWorks.orders(p, world, s)[0];
        p.inventory[o.item] = o.qty;
        Grades.add(p, o.item, o.qty, Math.max(Grades.index(o.minGrade), 1));
        s.economy.gold = 1;
        const r = CraftWorks.deliver(p, world, s, o.id);
        expect(r.ok).toBe(true);
        expect(r.paid).toBeLessThanOrEqual(1);
        const p2 = crafter();
        const o2 = CraftWorks.orders(p2, world, s)[0];
        p2.inventory[o2.item] = o2.qty;
        world.day = o2.deadline + 3;
        expect(CraftWorks.deliver(p2, world, s, o2.id).ok).toBe(false);
    });
});

describe('persistence', () => {
    it('the craft state is part of the saved player', () => {
        const src = fs.readFileSync(new URL('../systems/saveLoad.js', import.meta.url), 'utf8');
        expect(src).toContain("'craftState'");
        const p = crafter();
        CraftDepth.learn(p, 'pewter_cast', 'master');
        const copy = JSON.parse(JSON.stringify(p));
        expect(Crafting.knows(copy, Crafting.recipe('pewter_cast'))).toBe(true);
        expect(CraftDepth.state(copy).known.pewter_cast).toBe('master');
    });
});

describe('the Craft & Trade panel', () => {
    it('renders every tab and routes its buttons', async () => {
        const { ActionMenu } = await import('../ui/actionMenu/_ref.js');
        await import('../ui/actionMenu/craftWorks.js');
        const s = { name: 'Panelton', type: 'town', population: 2000, q: 2, r: 2, kingdom: null };
        SettlementMarket.ensure(s);
        Economy.initSettlement(s);
        const p = crafter({ inventory: { tools: 1, iron_sword: 1, book: 1, tin: 2 }, properties: [{ q: 2, r: 2, type: 'blacksmith' }] });
        const shown = [];
        const notes = [];
        const game = {
            player: p, world: { day: 12, generationParams: { seed: 3 }, getTile: () => ({ settlement: s }) },
            ui: { showCustomPanel: (t, html) => shown.push(html), showNotification: (a, b) => notes.push(b), updateStats: () => {} },
        };
        for (const tab of ['bench', 'learn', 'hands', 'orders', 'unmake']) {
            ActionMenu.showCraftWorks(game, tab);
            expect(shown[shown.length - 1].length).toBeGreaterThan(200);
        }
        expect(shown[shown.length - 1]).toContain('iron sword');
        ActionMenu.craftWorksAct(game, 'unmake', 'iron_sword');
        expect(p.inventory.iron_sword).toBeUndefined();
        expect(notes.pop()).toMatch(/unmake/);
        ActionMenu.craftWorksAct(game, 'pick', 'tin');
        ActionMenu.craftWorksAct(game, 'tab', 'learn');
        expect(shown[shown.length - 1]).toContain('☑️');
        ActionMenu.craftWorksAct(game, 'upgrade', 'arms', 'quench');
        expect(notes.pop()).toBeTruthy();
    });
});

describe('handed down to an heir', () => {
    const recipes = () => Crafting.recipes();

    it('written and secret recipes pass whole, the rest by halves, the same way every time; fittings follow the workshop; tools rust a little', () => {
        const learnable = recipes().filter(r => r.learn);
        const mk = () => {
            const p = crafter();
            const st = CraftDepth.state(p);
            learnable.forEach((r, i) => { st.known[r.id] = i % 2 ? 'master' : 'book'; });
            st.upgrades.arms = { quench: true };
            st.upgrades.brew = { cellar: true };
            st.tools.tools = 90;
            st.tools.smiths_hammer = 20;
            return p;
        };
        const heir = { id: 'c-1', firstName: 'Edda' };
        const a = mk();
        const res = CraftDepth.inherit(a, recipes(), heir, station => station === 'arms');
        const kept = Object.keys(a.craftState.known);
        for (const r of learnable) {
            const how = a.craftState.known[r.id] ? 'kept' : 'lost';
            if (r.learn.fee >= CraftDepth.config().inheritance.secretFee || learnable.indexOf(r) % 2 === 0) expect(how, r.id).toBe('kept');
        }
        expect(res.kept).toBe(kept.length);
        expect(res.lost).toBe(learnable.length - kept.length);
        expect(res.lost).toBeGreaterThan(0);
        expect(a.craftState.upgrades.arms).toEqual({ quench: true });
        expect(a.craftState.upgrades.brew).toBeUndefined();
        expect(a.craftState.tools.tools).toBe(78);
        expect(a.craftState.tools.smiths_hammer).toBe(20);
        const b = mk();
        CraftDepth.inherit(b, recipes(), heir, () => true);
        expect(Object.keys(b.craftState.known)).toEqual(kept);
        expect(b.craftState.upgrades.brew).toEqual({ cellar: true });
    });
});
