// Your Pets (ui/actionMenu/pets.js): temperament, ailments and their cures, litters, grief,
// the hound's hunt and the hawk's manning, all through systems/petLife.js.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { Utils } from '../core/utils.js';
import { AnimalCompanions } from '../systems/animalCompanions.js';
import { StreetFollowers } from '../systems/streetFollowers.js';
import { PetLife } from '../systems/petLife.js';
import { Player } from '../player/player.js';

let ActionMenu;
beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    ({ ActionMenu } = await import('../ui/actionMenu.js'));
}, 120000);
beforeEach(() => Utils.setSeed(31));

function makeGame() {
    const tiles = new Map();
    const settlement = { name: 'Hornby', type: 'capital', q: 5, r: 6, economy: { gold: 1000 } };
    const at = (q, r) => {
        const k = `${q},${r}`;
        if (!tiles.has(k)) tiles.set(k, { q, r, terrain: { id: 'forest', passable: true }, settlement: null });
        return tiles.get(k);
    };
    at(5, 6).settlement = settlement;
    const world = { day: 400, season: 'Spring', generationParams: { seed: 77 }, getTile: (q, r) => at(q, r) };
    const player = new Player();
    player.q = 5; player.r = 6; player.gold = 500; player.inventory = { game_meat: 20, tallow: 2, herbs: 2 };
    const panels = [];
    const game = { world, player, ui: { showCustomPanel: (t, h) => panels.push({ t, h }), showNotification() {}, updateStats() {}, hideCustomPanel() {} } };
    return { game, world, player, panels };
}
const clean = (h) => !/undefined|NaN|\[object/.test(h.replace(/data-am-args="[^"]*"/g, ''));

describe('the pets panel', () => {
    it('shows each pet with its temper and tends an ailment with your own goods', () => {
        const { game, world, player, panels } = makeGame();
        const a = AnimalCompanions.acquire(world, player, 'dog', { breed: 'hound', ageDays: 400, bond: 70 });
        a.ail = { id: 'mange', since: 395 };
        ActionMenu.showPets(game);
        const p = panels.pop();
        expect(p.t).toMatch(/Pets/);
        expect(p.h).toMatch(new RegExp(a.name));
        expect(p.h).toMatch(/Tend mange/);
        expect(clean(p.h)).toBe(true);
        ActionMenu.petAct(game, 'tend', a.id);
        expect(a.ail).toBe(null);
        expect(player.inventory.tallow).toBe(1);
        expect(clean(panels.pop().h)).toBe(true);
    });

    it('a hound hunts from the wilds and a hawk is hand-fed', () => {
        const { game, world, player, panels } = makeGame();
        player.q = 8; player.r = 8;
        const a = AnimalCompanions.acquire(world, player, 'dog', { breed: 'hound', ageDays: 400, bond: 70 });
        a.hunger = 90;
        StreetFollowers.set(player, StreetFollowers.animalKey(a.id), true);
        ActionMenu.petAct(game, 'hunt');
        expect(a.hunts.n).toBe(1);
        expect(clean(panels.pop().h)).toBe(true);
        const hawk = AnimalCompanions.acquire(world, player, 'hawk', { ageDays: 400, bond: 60 });
        hawk.hunger = 90;
        ActionMenu.petAct(game, 'feedHawk', hawk.id);
        expect(PetLife.manning(hawk)).toBeGreaterThan(0);
        expect(panels.pop().h).toMatch(/Training/);
    });

    it('keeps or sells a weaned pup and buries a lost one', () => {
        const { game, player, panels } = makeGame();
        const st = PetLife.state(player);
        st.litters.push({ id: 'l1', species: 'dog', breed: 'hound', dam: 'Bess', born: 300, n: 2, weaned: true, weanDay: 330 });
        ActionMenu.showPets(game);
        expect(panels.pop().h).toMatch(/Keep one/);
        ActionMenu.petAct(game, 'keep', 'l1');
        expect(AnimalCompanions.state(player).list.length).toBe(1);
        const gold = player.gold;
        ActionMenu.petAct(game, 'sell', 'l1');
        expect(player.gold).toBeGreaterThan(gold);
        st.grief = { name: 'Rex', since: 399, until: 430, depth: 0.5 };
        ActionMenu.showPets(game);
        expect(panels.pop().h).toMatch(/Lay Rex to rest/);
        ActionMenu.petAct(game, 'bury');
        expect(st.grief.buried).toBe(true);
    });
});
