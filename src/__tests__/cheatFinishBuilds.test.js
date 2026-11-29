// The cheats panel's "Finish all my construction" (ui/ui/cheats.js _finishAllBuilds):
// a property and a road of the player's under construction are finished at once,
// through the same steps the daily build tick uses.
import { describe, it, expect, beforeAll } from 'vitest';
import { UI } from '../ui/ui/core.js';
import '../ui/ui/cheats.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { PlayerWorks } from '../player/playerWorks.js';
import { Infrastructure } from '../systems/infrastructure.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => { await loadData(); });

describe('cheat: finish all my construction', () => {
    it('finishes a property and a road being built', () => {
        const { world, player } = newGame(101);
        player.gold = 1e6;
        // A property under construction on a buildable hex near the player
        const types = ['farm', 'logging_camp', 'hemp_farm', 'pasture', 'sawmill'];
        let built = null;
        for (let r = player.r - 3; r <= player.r + 3 && !built; r++) {
            for (let q = player.q - 3; q <= player.q + 3 && !built; q++) {
                const t = world.getTile(q, r);
                if (!t || t.settlement) continue;
                for (const ty of types) {
                    const res = PlayerEconomy.buildProperty(player, ty.toUpperCase(), t, world);
                    if (res && res.success) { built = { t, ty }; break; }
                }
            }
        }
        expect(built).not.toBeNull();
        // A road under construction on another open hex
        let road = null;
        for (let r = player.r - 4; r <= player.r + 4 && !road; r++) {
            for (let q = player.q - 4; q <= player.q + 4 && !road; q++) {
                const t = world.getTile(q, r);
                if (!t || t.settlement || t.infrastructure || t === built.t) continue;
                const res = Infrastructure.build(player, 'DIRT_ROAD', t, world);
                if (res && res.success && t.infrastructure.underConstruction) {
                    (player.infrastructureUnderConstruction = player.infrastructureUnderConstruction || []).push({ q: t.q, r: t.r });
                    road = t;
                }
            }
        }
        expect(PlayerWorks.list(player, world).length).toBeGreaterThan(0);

        const ui = Object.create(UI.prototype);
        ui.game = { player, world, renderer: null, minimap: null };
        ui.showNotification = () => {};
        ui.updateStats = () => {};
        const n = ui._finishAllBuilds(true);
        expect(n).toBeGreaterThan(0);
        expect(PlayerWorks.list(player, world)).toEqual([]);
        if (road) expect(road.infrastructure.underConstruction).toBe(false);
        // A second call finds nothing left
        expect(ui._finishAllBuilds(true)).toBe(0);
    });
});
