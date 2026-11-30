// The Armourer's panel (ui/actionMenu/armourer.js): tabs draw without holes and its buttons route
// to the system (systems/armourer.js): service, hone, heraldry, orders, stock, retinue; the town
// action is registered; Arms & Armour's hone routes to the whetstone path.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { Utils } from '../core/utils.js';
import { Armourer } from '../systems/armourer.js';
import { Arms } from '../systems/arms.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { addSettlementActions } from '../player/actions/settlementActions.js';

let ActionMenu;
beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    ({ ActionMenu } = await import('../ui/actionMenu.js'));
}, 120000);
beforeEach(() => Utils.setSeed(909));

function makeGame() {
    const s = { name: 'Ironford', type: 'town', q: 4, r: 5, economy: { gold: 500 } };
    SettlementMarket.ensure(s);
    for (const g of ['iron', 'linen', 'wool', 'coal', 'oil', 'tallow', 'leather']) SettlementMarket.add(s, g, 30);
    const tile = { q: 4, r: 5, terrain: { id: 'plains', passable: true }, settlement: s };
    const world = { day: 100, generationParams: { seed: 5 }, getTile: (q, r) => (q === 4 && r === 5 ? tile : null) };
    const player = { id: 'p1', firstName: 'Aldric', gold: 1000, q: 4, r: 5, inventory: { steel_helm: 1, plate_armor: 1, steel_sword: 1, heater_shield: 1, whetstone: 1 }, army: [] };
    const panels = [];
    const game = { world, player, ui: { showCustomPanel: (t, h) => panels.push({ t, h }), showNotification() {}, updateStats() {}, hideCustomPanel() {} } };
    return { game, s, panels, tile };
}
const clean = (h) => !/undefined|NaN|\[object/.test(h.replace(/data-am-args="[^"]*"/g, ''));

describe('the armourer panel', () => {
    it('draws every tab without holes', () => {
        const { game, panels } = makeGame();
        ActionMenu.showArmourer(game);
        let p = panels.pop();
        expect(p.t).toMatch(/Armourer/);
        expect(p.h).toMatch(/Cut to your measure/);
        expect(clean(p.h)).toBe(true);
        for (const tab of ['heraldry', 'orders', 'retinue', 'fit']) {
            ActionMenu.armourerAct(game, 'tab', tab);
            p = panels.pop();
            expect(clean(p.h)).toBe(true);
        }
    });

    it('a fitting is paid for and shows in the piece', () => {
        const { game, panels } = makeGame();
        game.player.gold = 1000;
        ActionMenu.armourerAct(game, 'service', 'body', 'fit');
        expect(game.player.gold).toBeLessThan(1000);
        const d = Armourer.describe(game.player, 'body');
        expect(d.fit).toBeGreaterThan(50);
        expect(panels.pop().h).toMatch(/pk-tone-good/);
    });

    it('designs arms, paints a surcoat, orders a piece and fits the retinue', () => {
        const { game, panels } = makeGame();
        game.player.inventory.dyes = 3; game.player.inventory.linen = 3;
        ActionMenu.armourerAct(game, 'draft', 'field', 'gules');
        ActionMenu.armourerAct(game, 'design');
        expect(Armourer.state(game.player).arms.field).toBe('gules');
        ActionMenu.armourerAct(game, 'surcoat');
        expect(Armourer.state(game.player).surcoat).toBeTruthy();
        const q = Armourer.stock(game.player, game.world, game.s || game.world.getTile(4, 5).settlement);
        if (q.length) { ActionMenu.armourerAct(game, 'buy', q[0].id); expect(game.player.inventory[q[0].id]).toBeGreaterThan(0); }
        const id = Object.keys(Arms.items()).find(i => Arms.basePrice(i) > 0 && Armourer.quote(game.player, game.world, game.world.getTile(4, 5).settlement, i).total);
        ActionMenu.armourerAct(game, 'order', id);
        expect(Armourer.state(game.player).orders.length).toBe(1);
        game.player.army = [{ type: 'spearman', kit: { fitted: false } }];
        ActionMenu.armourerAct(game, 'tab', 'retinue');
        ActionMenu.armourerAct(game, 'retinue');
        expect(game.player.army[0].kit.fitted).toBe(true);
        expect(clean(panels.pop().h)).toBe(true);
    });

    it('the hone button spends the whetstone through the armourer', () => {
        const { game } = makeGame();
        game.player.inventory.whetstone = 1;
        Arms.equipped(game.player, 'main'); Arms._eq(game.player).main.edge = 40;
        ActionMenu.armourerAct(game, 'hone');
        expect(Arms.equipped(game.player, 'main').edge).toBeGreaterThan(90);
        expect(Armourer.state(game.player).stone).toBeGreaterThan(0);
    });

    it('Arms & Armour routes its hone to the same path when a stone is held', () => {
        const { game } = makeGame();
        game.player.inventory.whetstone = 1;
        Arms.equipped(game.player, 'main'); Arms._eq(game.player).main.edge = 40;
        ActionMenu.armsAct(game, 'sharpen');
        expect(Armourer.state(game.player).stone).toBeGreaterThan(0);
    });

    it('the town lists the Armourer action', () => {
        const { game, tile } = makeGame();
        const actions = [];
        try { addSettlementActions(actions, game.player, tile, game.world, { isCity: false, isVillage: false }); } catch { /* the rest of the list wants more world */ }
        expect(actions.some(a => a.type === 'armourer')).toBe(true);
    });
});
