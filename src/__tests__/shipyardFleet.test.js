// The shipyard's My Ships tab (ui/actionMenu/houseShips.js): every ship you own —
// docked here, on the slipway here, and elsewhere — each manageable; the yard's
// work only for a ship at this quay, a ship elsewhere called here or sent on.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { ActionMenu } from '../ui/actionMenu/index.js';
import { Ships } from '../systems/ships.js';

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

function fleetGame() {
    const { world, player } = newGame(4242, { terrainGen: 3 });
    const tile = world.getTile(player.q, player.r);
    const other = world.getSettlementViews().find(v => v.q !== tile.q || v.r !== tile.r);
    const type = Ships._getShipTypes()[0];
    const mk = (id, name, extra) => ({ id, name, typeId: type.id, condition: 60, crew: type.crewRequired, morale: 70, cargo: {}, customizations: [], ...extra });
    player.ships = [
        mk('s_here', 'Here Gull', { status: 'docked', q: tile.q, r: tile.r, dockedAt: tile.settlement.name }),
        mk('s_build', 'Slip Swan', { status: 'building', q: tile.q, r: tile.r, dockedAt: tile.settlement.name, buildDaysLeft: 5 }),
        mk('s_far', 'Far Heron', { status: 'docked', q: other.q, r: other.r, dockedAt: other.name }),
    ];
    const shown = [];
    const game = { world, player, ui: { showCustomPanel: (t, h) => shown.push({ t, h }), hideCustomPanel() {}, showNotification() {}, updateStats() {} } };
    return { game, tile, other, shown, player };
}

describe('Shipyard — My Ships', () => {
    it('lists every ship you own: docked here, on the slipway, and elsewhere with a call-here order', () => {
        const { game, tile, other, shown } = fleetGame();
        game.ui._shipyardTab = 'docked';
        ActionMenu.showShipyardMenu(game, tile);
        const html = shown[shown.length - 1].h;
        expect(html).toMatch(/My Ships \(3\)|Your fleet/);
        expect(html).toContain('Here Gull');
        expect(html).toContain('Slip Swan');
        expect(html).toMatch(/On the slipway/);
        expect(html).toContain('Far Heron');
        expect(html).toContain(`at ${other.name}`);
        expect(html).toMatch(/Call Far Heron to/);
        expect(html).toContain("_manageShip('s_far')");
    });

    it('a ship elsewhere: no repairs or sale from here, but she can be called or sent on; calling her sets her sailing', () => {
        const { game, tile, shown, player } = fleetGame();
        ActionMenu._showShipManagePanel(game, tile, 's_far');
        const far = shown[shown.length - 1].h;
        expect(far).toMatch(/Not at this yard/);
        expect(far).not.toMatch(/_repairShip\(/);
        expect(far).not.toMatch(/_sellShipConfirm\(/);
        expect(far).toMatch(/_callShipHere\('s_far'\)/);
        expect(far).toMatch(/_renameShip\('s_far'\)/);
        // ...while the one at this quay keeps the yard's work
        ActionMenu._showShipManagePanel(game, tile, 's_here');
        const here = shown[shown.length - 1].h;
        expect(here).toMatch(/_repairShip\('s_here'\)/);
        expect(here).toMatch(/_sellShipConfirm\('s_here'/);
        // Called here
        ActionMenu._showShipManagePanel(game, tile, 's_far');
        window._callShipHere('s_far');
        const ship = player.ships.find(s => s.id === 's_far');
        expect(ship.status).toBe('moving');
        expect([ship.destQ, ship.destR]).toEqual([tile.q, tile.r]);
    });
});
