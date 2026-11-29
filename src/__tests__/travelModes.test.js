// Ways to travel overland (core/travelModes.js, data/travel.json modes):
// on foot as ever, on horseback (quick on open land and roads, no gain in
// mountains or marsh; the horse tires, rests and can go lame), and by horse
// and cart (the big load, a little quicker on roads, slow off them, no way
// through mountains off the road, fords dearer). The mode picks the carriers,
// the route planner weighs it, Endurance and thirst count a ridden hex at a
// share, and the choice is saved.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Player } from '../player/player.js';
import { Infrastructure } from '../systems/infrastructure.js';
import { PlayerInventory } from '../core/inventory.js';
import { TravelModes } from '../core/travelModes.js';
import { SaveLoad } from '../systems/saveLoad.js';
import { travelChipView } from '../ui/travelModeChip.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(7));

const T = (id) => ({ id, name: id, passable: true, moveCost: 2 });
const PEAK = { id: 'snow_peak', name: 'Snow Peak', passable: false, moveCost: Infinity };
const tile = (terrain, extra = {}) => ({ terrain: T(terrain), hasRiver: false, hasRoad: false, infrastructure: null, ...extra });
const dirt = { id: 'dirt_road', underConstruction: false };

function strip(row) {
    const tiles = row.map((spec, q) => {
        const s = typeof spec === 'string' ? { terrain: spec } : spec;
        return { q, r: 0, hasRiver: false, hasRoad: false, infrastructure: null, ...s, terrain: T(s.terrain) };
    });
    tiles.push({ q: tiles.length, r: 0, terrain: PEAK }, { q: tiles.length + 1, r: 0, terrain: PEAK });
    const W = tiles.length;
    return { width: W, height: 1, day: 1, tiles: [tiles], getTile: (q, r) => (r === 0 ? tiles[((q % W) + W) % W] : null) };
}

function traveller(pace = 6) {
    const p = new Player();
    p.q = 0; p.r = 0;
    p._dayPace = pace; p._dayMovement = pace; p.movementRemaining = pace;
    p._travelSpeed = 1; p._travelSpeedRide = 1;
    p.actionPoints = 10; p.maxActionPoints = 10;
    p.updateVisibility = () => {};
    p.revealArea = () => {};
    p.discoverNearbyHolySites = () => {};
    return p;
}

const horse = () => ({ name: 'Bess', price: 160, acquiredDay: 0, hunger: 80, health: 100 });
const D = (t, p) => Infrastructure.getPlayerHexDays(t, p);

describe('the modes and what they need', () => {
    it('walking stays exactly as it was; unchosen is walking', () => {
        const p = traveller();
        const before = ['grassland', 'woodland', 'hills', 'mountain', 'swamp'].map(id => D(tile(id), p));
        p.travelMode = 'walk';
        expect(['grassland', 'woodland', 'hills', 'mountain', 'swamp'].map(id => D(tile(id), p))).toEqual(before);
        expect(TravelModes.effective(traveller()).key).toBe('walk');
        expect(TravelModes.effective(traveller()).auto).toBe(true);
    });

    it('riding wants a sound horse; the cart a horse cart and a horse, or a handcart; else they walk', () => {
        const p = traveller();
        expect(TravelModes.setMode(p, 'ride').success).toBe(false);
        p.travelMode = 'ride';
        expect(TravelModes.effective(p)).toMatchObject({ key: 'walk', fellBack: true });
        p.mount = horse();
        expect(TravelModes.effective(p).key).toBe('ride');
        p.mount.lame = 3;
        expect(TravelModes.effective(p)).toMatchObject({ key: 'walk', fellBack: true });
        delete p.mount.lame;
        p.travelMode = 'cart';
        expect(TravelModes.effective(p).key).toBe('walk');
        p.inventory.handcart = 1;
        expect(TravelModes.effective(p).key).toBe('handcart');
        p.inventory.horse_cart = 1;
        expect(TravelModes.effective(p).key).toBe('cart');
        p.mount.lame = 2; // a lame horse can't be put to the cart: the handcart, pushed
        expect(TravelModes.effective(p).key).toBe('handcart');
        // An unknown mode is no mode: unchosen, on foot
        p.travelMode = 'flying';
        expect(TravelModes.effective(p)).toMatchObject({ key: 'walk', auto: true });
    });

    it('cycles to the next way that can be done', () => {
        const p = traveller();
        expect(TravelModes.nextMode(p)).toBe(null);
        p.mount = horse();
        expect(TravelModes.nextMode(p)).toBe('ride');
        TravelModes.setMode(p, 'ride');
        expect(TravelModes.nextMode(p)).toBe('walk');
        p.inventory.horse_cart = 1;
        expect(TravelModes.nextMode(p)).toBe('cart');
    });
});

describe('days per hex by mode', () => {
    it('riding is much quicker on open land and roads, a little in forest and hills, no quicker in mountains or marsh', () => {
        const w = traveller();
        const r = traveller();
        r.mount = horse();
        r.travelMode = 'ride';
        expect(D(tile('grassland'), r) / D(tile('grassland'), w)).toBeCloseTo(0.55);
        expect(D(tile('grassland', { infrastructure: dirt }), r) / D(tile('grassland', { infrastructure: dirt }), w)).toBeCloseTo(0.55);
        const forest = D(tile('woodland'), r) / D(tile('woodland'), w);
        expect(forest).toBeGreaterThan(0.6);
        expect(forest).toBeLessThan(1);
        expect(D(tile('mountain'), r)).toBeCloseTo(D(tile('mountain'), w));
        expect(D(tile('swamp'), r)).toBeCloseTo(D(tile('swamp'), w));
    });

    it('the stable horse\'s +movement is the mode\'s pace when riding, not counted twice', () => {
        const p = new Player();
        p.mount = horse();
        p.endDay(null);
        expect(p._travelSpeed).toBeGreaterThan(p._travelSpeedRide);
        p.travelMode = 'ride';
        expect(D(tile('grassland'), p)).toBeCloseTo(0.75 * 0.55 / p._travelSpeedRide);
    });

    it('a horse cart: a little quicker on a road, slower off it, no way through mountains or marsh, fords dearer', () => {
        const w = traveller();
        const c = traveller();
        c.mount = horse();
        c.inventory.horse_cart = 1;
        c.travelMode = 'cart';
        const road = tile('grassland', { infrastructure: dirt });
        expect(D(road, c)).toBeLessThan(D(road, w));
        expect(D(tile('grassland'), c)).toBeGreaterThan(D(tile('grassland'), w));
        expect(D(tile('hills'), c)).toBeGreaterThan(D(tile('hills'), w) * 1.3);
        expect(D(tile('mountain'), c)).toBe(Infinity);
        expect(D(tile('swamp'), c)).toBe(Infinity);
        // …but a road through them is a way
        expect(Number.isFinite(D(tile('mountain', { infrastructure: dirt }), c))).toBe(true);
        expect(Infrastructure.modeBlocks(tile('mountain'), c)).toBe(true);
        expect(Infrastructure.modeBlocks(tile('mountain'), w)).toBe(false);
    });

    it('a heavily laden cart is slower than an empty one', () => {
        const c = traveller();
        c.mount = horse();
        c.inventory.horse_cart = 1;
        c.travelMode = 'cart';
        const empty = D(tile('grassland', { infrastructure: dirt }), c);
        c.inventory.stone = 35; // 700 lb of a cart's ~880
        c._travelModeMemo = null;
        expect(D(tile('grassland', { infrastructure: dirt }), c)).toBeGreaterThan(empty * 1.05);
    });

    it('the route planner goes by the mode: no cart over the mountain, a road over it will do', () => {
        const world = strip(['grassland', 'mountain', 'grassland']);
        const c = traveller();
        c.mount = horse();
        c.inventory.horse_cart = 1;
        c.travelMode = 'cart';
        expect(c.travelEstimate(world, 2, 0)).toBe(null);
        expect(c.moveTo(2, 0, world)).toBe(false);
        world.tiles[0][1].infrastructure = dirt;
        expect(c.moveTo(2, 0, world)).toBe(true);
        // A cart weighs leaving the road more heavily than a walker does
        const w = traveller();
        const off = tile('grassland');
        expect(c._hexPathCost(off) - c._hexMoveCost(off)).toBeGreaterThan(w._hexPathCost(off) - w._hexMoveCost(off));
    });

    it('the hover estimate names the mode, counts a meal a night and the fees', () => {
        const world = strip(['grassland', 'grassland', 'grassland', 'grassland', 'grassland', 'grassland', 'grassland']);
        const r = traveller();
        r.mount = horse();
        r.travelMode = 'ride';
        const ride = r.travelEstimate(world, 6, 0);
        const walk = traveller().travelEstimate(world, 6, 0);
        expect(ride.mode.key).toBe('ride');
        expect(ride.mode.label).toMatch(/riding/);
        expect(walk.mode.label).toMatch(/walking/);
        expect(ride.travelDays).toBeLessThan(walk.travelDays * 0.6);
        expect(ride.days).toBeLessThan(walk.days);
        expect(walk.foodShort).toBe(walk.food < walk.days);
        expect(ride.costs).toEqual({ fees: 0 });
    });
});

describe('the load by mode', () => {
    it('riding carries back and saddlebags; the cart the cart; on foot the horse led; unchosen all of them', () => {
        const p = traveller();
        p.mount = horse();
        p.inventory.horse_cart = 1;
        const back = PlayerInventory.getBackLoad(p);
        expect(PlayerInventory.getMaxLoad(p)).toBe(back + 120 + 700);
        p.travelMode = 'ride';
        expect(PlayerInventory.getMaxLoad(p)).toBe(back + 120);
        p.travelMode = 'walk';
        expect(PlayerInventory.getMaxLoad(p)).toBe(back + 120);
        p.travelMode = 'cart';
        expect(PlayerInventory.getMaxLoad(p)).toBe(back + 120 + 700);
    });

    it('unchosen, the traveller takes to the cart only when the load needs it; a chosen way that can\'t carry it warns', () => {
        const p = traveller();
        p.mount = horse();
        p.inventory.horse_cart = 1;
        p.inventory.stone = 2;
        expect(TravelModes.effective(p).key).toBe('walk');
        p.inventory.stone = 20; // 400 lb: more than back and horse bear
        expect(TravelModes.effective(p).key).toBe('cart');
        p.travelMode = 'ride';
        expect(TravelModes.loadFits(p).ok).toBe(false);
        expect(PlayerInventory.isOverburdened(p)).toBe(true);
        const v = travelChipView(p);
        expect(v.warn).toBe(true);
        expect(v.title).toMatch(/overburdened/);
    });
});

describe('the horse tires, rests and can go lame', () => {
    it('riding tires it, a night\'s rest restores it, less when it goes hungry', () => {
        const p = traveller();
        p.mount = horse();
        p.travelMode = 'ride';
        TravelModes.work(p, 1, false);
        expect(p.mount.fatigue).toBeCloseTo(40);
        expect(p.mount.hunger).toBeLessThan(80);
        TravelModes.restNight(p);
        expect(p.mount.fatigue).toBeCloseTo(10);
        // Walking, the horse does no work
        p.travelMode = 'walk';
        TravelModes.work(p, 1, true);
        expect(p.mount.fatigue).toBeCloseTo(10);
        // Hungry, it rests less
        p.travelMode = 'ride';
        p.mount.fatigue = 60;
        p.mount.hunger = 10;
        TravelModes.work(p, 0.5, false);
        TravelModes.restNight(p);
        expect(p.mount.fatigue).toBeCloseTo(60 + 20 - 12);
    });

    it('a tired horse is slower; pushed on spent it goes lame, then must be led until it mends', () => {
        const p = traveller();
        p.mount = horse();
        p.travelMode = 'ride';
        const fresh = D(tile('grassland'), p);
        p.mount.fatigue = 100;
        expect(D(tile('grassland'), p)).toBeGreaterThan(fresh * 1.4);
        let note = null;
        for (let i = 0; i < 200 && !note; i++) { p.mount.fatigue = 100; note = TravelModes.work(p, 0.4, true); }
        expect(note).toMatchObject({ title: 'Gone Lame' });
        expect(p.mount.lame).toBeGreaterThan(0);
        expect(TravelModes.effective(p)).toMatchObject({ key: 'walk', fellBack: true });
        let sound = null;
        for (let n = 0; n < 20 && !sound; n++) sound = TravelModes.restNight(p);
        expect(sound).toMatchObject({ title: 'Sound Again' });
        expect(TravelModes.effective(p).key).toBe('ride');
    });

    it('riding across hexes works the horse; walking with it never draws on the RNG', () => {
        const world = strip(['grassland', 'grassland', 'grassland']);
        const w = traveller(12);
        w.mount = horse();
        w.travelMode = 'walk';
        Utils.setSeed(3);
        const before = Utils.random();
        Utils.setSeed(3);
        w.moveTo(2, 0, world);
        let g = 0;
        while (w.isMoving && g++ < 20) w.stepAlongPath(world, 1);
        expect(w.q).toBe(1); // (on foot a day goes a hex and a third; riding, two and more)
        expect(w.mount.fatigue).toBeUndefined();
        expect(Utils.random()).toBe(before);

        const r = traveller();
        r.mount = horse();
        r.travelMode = 'ride';
        r.moveTo(2, 0, world);
        g = 0;
        while (r.isMoving && g++ < 20) r.stepAlongPath(world, 1);
        expect(r.q).toBe(2);
        expect(r.mount.fatigue).toBeGreaterThan(0);
    });
});

describe('endurance, thirst and saving', () => {
    it('a ridden or carted hex counts as mounted; on foot with the horse led it does not', () => {
        const p = traveller();
        p.mount = horse();
        expect(TravelModes.mounted(p)).toBe(true); // (unchosen with a horse: the old reckoning)
        p.travelMode = 'walk';
        expect(TravelModes.mounted(p)).toBe(false);
        p.travelMode = 'ride';
        expect(TravelModes.mounted(p)).toBe(true);
        p.inventory.handcart = 1;
        p.travelMode = 'cart';
        expect(TravelModes.mounted(p)).toBe(false); // pushed on foot
        p.inventory.horse_cart = 1;
        p._travelModeMemo = null;
        expect(TravelModes.mounted(p)).toBe(true);
    });

    it('the mode is saved and loaded; an old save has none', () => {
        const p = new Player();
        p.mount = horse();
        p.travelMode = 'ride';
        p.mount.fatigue = 33;
        const json = JSON.parse(JSON.stringify(SaveLoad.serializePlayer(p)));
        const back = new Player();
        SaveLoad.restorePlayer(json, back);
        expect(back.travelMode).toBe('ride');
        expect(back.mount.fatigue).toBe(33);
        const old = SaveLoad.serializePlayer(new Player());
        delete old.travelMode;
        const b2 = new Player();
        SaveLoad.restorePlayer(old, b2);
        expect(TravelModes.effective(b2).key).toBe('walk');
    });
});
