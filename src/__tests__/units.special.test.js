// World unit types defined in data/units.json beyond the hand-written ones:
// they build from data, behave (travel, hunt pirates, settle refugees),
// spawn, and creatures maul rather than rob an unarmed player.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { WorldUnit } from '../world/units.js';
import { resolveHostileEncounter } from '../ui/game/combat.logic.js';
import { Utils } from '../core/utils.js';
import { DataLoader } from '../core/dataLoader.js';
import { UnitCrews } from '../world/unitCrews.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(21));

describe('Data-defined world units', () => {
    it('build every data unit type with stats from units.json', () => {
        for (const [type, def] of Object.entries(WorldUnit.TYPES)) {
            const u = new WorldUnit(type, 1, 1);
            expect(u.name, type).toBe(def.name);
            expect(u.icon, type).toBe(def.icon);
        }
        const monster = new WorldUnit('monster', 0, 0);
        expect(monster.strength).toBeGreaterThanOrEqual(80);
        expect(monster.inventory.gold).toBeGreaterThan(0);
    });

    it('war fleets sink pirates within a hex', () => {
        const fleet = new WorldUnit('war_fleet', 5, 5);
        const pirate = new WorldUnit('pirate', 6, 5);
        const world = { width: 20, units: [fleet, pirate], events: [] };
        fleet._sinkNearbyPirates(world);
        expect(pirate.destroyed).toBe(true);
        expect(world.events).toHaveLength(1);
    });

    it('refugees swell the settlement they reach — all of them, out of the town they fled', () => {
        const home = { name: 'Burnt Oak', population: 400, q: 1, r: 1 };
        const settlement = { name: 'Ashby', population: 100, q: 3, r: 3 };
        const tiles = { '1,1': { settlement: home }, '3,3': { settlement } };
        const world = {
            width: 20, events: [], units: [],
            getTile: (q, r) => tiles[`${q},${r}`] || null,
            getSettlementViews: () => [home, settlement],
            getKingdom: () => null,
        };
        const refugees = new WorldUnit('refugee', 1, 1);
        const n = UnitCrews.draw(world, refugees, home);
        expect(n).toBeGreaterThan(0);
        expect(home.population).toBe(400 - n);
        refugees.q = 3; refugees.r = 3;
        refugees.arrived = true;
        refugees._onArrive(world);
        UnitCrews.settle(world, refugees);
        expect(settlement.population).toBe(100 + n);
        expect(home.population + settlement.population).toBe(500);
    });

    it('a beast mauls an unarmed player without stealing anything', () => {
        const beast = new WorldUnit('beast', 2, 2);
        const player = { gold: 500, health: 100, army: [], inventory: { bread: 5 } };
        const res = resolveHostileEncounter(player, beast, { events: [] });
        expect(res.goldStolen).toBe(0);
        expect(player.gold).toBe(500);
        expect(player.inventory.bread).toBe(5);
        expect(player.health).toBeLessThan(100);
    });
});
