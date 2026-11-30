// Your Children (ui/actionMenu/children.js): each child's stage, aptitudes, lessons and teachers,
// an apprenticeship offer, a pilgrimage, a mishap with its choices, and the coming-of-age ceremony,
// all reached through the panel and answered through systems/childhood.js.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { Utils } from '../core/utils.js';
import { Childhood } from '../systems/childhood.js';
import { TradeSkills } from '../systems/tradeSkills.js';

let ActionMenu;
beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    ({ ActionMenu } = await import('../ui/actionMenu.js'));
}, 120000);
beforeEach(() => Utils.setSeed(55));

function makeGame(kids) {
    const s = { name: 'Smithwick', type: 'town', q: 3, r: 4, economy: { gold: 400 }, folk: { people: [] } };
    const tile = { q: 3, r: 4, terrain: { id: 'plains', passable: true }, settlement: s };
    const world = { day: 3000, generationParams: { seed: 21 }, getTile: (q, r) => (q === 3 && r === 4 ? tile : null) };
    const player = { id: 'p1', gold: 500, q: 3, r: 4, inventory: { herbs: 2 }, skills: {}, children: kids, house: { history: [] } };
    const panels = [];
    const game = { world, player, ui: { showCustomPanel: (t, h) => panels.push({ t, h }), showNotification() {}, updateStats() {}, hideCustomPanel() {} } };
    return { game, s, panels };
}
const kid = (id, age) => ({ id, firstName: `Kid${id}`, gender: id % 2 ? 'male' : 'female', age, isAlive: true, skills: {}, strength: 5, faith: 5, health: 100 });
const clean = (h) => !/undefined|NaN|\[object/.test(h.replace(/data-am-args="[^"]*"/g, ''));

describe('the children panel', () => {
    it('lists each child with a stage and lessons, and changes the lesson', () => {
        const { game, panels } = makeGame([kid(1, 8), kid(2, 3)]);
        ActionMenu.showChildren(game);
        let p = panels.pop();
        expect(p.t).toMatch(/Children/);
        expect(p.h).toMatch(/Kid1/);
        expect(p.h).toMatch(/Kid2/);
        expect(p.h).toMatch(/Nursing/);
        expect(clean(p.h)).toBe(true);
        ActionMenu.childAct(game, 'lesson', 1, 'reading');
        expect(Childhood.growth(game.player.children[0]).lesson).toBe('reading');
        p = panels.pop();
        expect(p.h).toMatch(/Reading and writing/);
        expect(clean(p.h)).toBe(true);
    });

    it('binds an apprentice to a town master and sends a youth on pilgrimage', () => {
        const { game, panels } = makeGame([kid(1, 12)]);
        const person = { id: 9, purse: 0 };
        vi.spyOn(TradeSkills, 'master').mockReturnValue({ person, name: 'Hob the smith', level: 5 });
        ActionMenu.showChildren(game);
        expect(panels.pop().h).toMatch(/Bind to Hob the smith/);
        ActionMenu.childAct(game, 'apprentice', 1, 'smithing');
        expect(Childhood.growth(game.player.children[0]).indenture).toBeTruthy();
        expect(person.purse).toBeGreaterThan(0);
        expect(clean(panels.pop().h)).toBe(true);
        game.player.children.push(kid(3, 12));
        ActionMenu.childAct(game, 'pilgrimage', 3);
        expect(Childhood.growth(game.player.children[1]).pilgrimage).toBeTruthy();
    });

    it('shows a mishap with its choices and answers it', () => {
        const { game, panels } = makeGame([kid(1, 7)]);
        const c = game.player.children[0];
        const g = Childhood.growth(c);
        g.mishap = { id: 'mischief', day: 3000, expires: 3030 };
        ActionMenu.showChildren(game);
        const p = panels.pop();
        expect(p.h).toMatch(/decide by day 3030/);
        expect(p.h).toMatch(/childAct/);
        expect(clean(p.h)).toBe(true);
        const pm = Childhood.pendingMishap(game.player, c);
        const choice = pm.choices.find(x => !x.cost) || pm.choices[0];
        ActionMenu.childAct(game, 'respond', 1, choice.id);
        expect(g.mishap).toBe(null);
    });

    it('holds the coming-of-age ceremony from the panel', () => {
        const { game, panels } = makeGame([kid(1, 15)]);
        const c = game.player.children[0];
        Childhood.growth(c).ceremony = { offered: 3000, expires: 3060, done: null };
        ActionMenu.showChildren(game);
        const p = panels.pop();
        expect(p.h).toMatch(/Coming of age/);
        expect(clean(p.h)).toBe(true);
        ActionMenu.childAct(game, 'ceremony', 1, 'quiet');
        expect(Childhood.growth(c).ceremony.done).toBe(3000);
    });
});
