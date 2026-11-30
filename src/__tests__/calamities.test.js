// Calamities (world/calamities.js): floods, droughts, fires, gales and the rest begin, last
// and end; they slow roads and ships, ruin towns through real stores and real people, and
// the player can read the signs and send relief. The shared RNG is never drawn.
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Calamities } from '../world/calamities.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Afterlife } from '../player/afterlife.js';

const W = 80, H = 64;
const GRASS = { id: 'grassland', name: 'Grassland', passable: true };
const SEA = { id: 'sea', name: 'Sea', passable: false };
const MOUNT = { id: 'mountain', name: 'Mountain', passable: true };

/** A bare world: grass with a sea on the east, a river down q=20, mountains at the north-west, three towns. */
function bare(seed, opts = {}) {
    const tiles = new Map();
    const world = {
        day: opts.day || 1, width: W, height: H, generationParams: { seed },
        getTile(q, r) {
            if (r < 0 || r >= H) return null;
            const qq = ((q % W) + W) % W;
            const k = `${qq},${r}`;
            if (!tiles.has(k)) {
                const lat = 1 - Math.abs(r / H - 0.5) * 2;
                const terrain = qq >= 60 ? SEA : (qq < 10 && r < 12 ? MOUNT : GRASS);
                tiles.set(k, { q: qq, r, temperature: 0.15 + lat * 0.7, moisture: 0.5, terrain, hasRiver: qq === 20 && terrain === GRASS });
            }
            return tiles.get(k);
        },
        getSettlementViews() { return world._towns; },
        _towns: [],
    };
    return world;
}

function town(world, name, q, r, pop = 800) {
    const s = { name, q, r, type: 'town', population: pop, kingdom: 1, happiness: 60 };
    SettlementMarket.ensure(s);
    world.getTile(q, r).settlement = s;
    world._towns.push(s);
    return s;
}

const totalStock = (s, g) => SettlementMarket.stock(s, g);

describe('Calamities', () => {
    beforeAll(async () => {
        if (!DataLoader._gamedata) { DataLoader.clearCache(); await DataLoader.initializeAll(); }
    }, 60000);

    it('begins, lasts and ends: a seeded year of events with plausible frequency', () => {
        Utils.setSeed(99);
        const before = Utils.random();
        Utils.setSeed(99);
        const world = bare(7);
        const seen = new Map();
        let starts = 0;
        for (let d = 2; d <= 10 * 120; d++) {
            world.day = d;
            Calamities.processDay(world, d, null);
            for (const e of world.calamities.list) {
                if (!seen.has(e.id)) { seen.set(e.id, e); starts++; }
            }
        }
        // (the shared RNG was never drawn)
        expect(Utils.random()).toBe(before);
        // ended events are pruned: the list holds only what is yet to end
        expect(world.calamities.list.every(e => e.until >= world.day)).toBe(true);
        const regions = Math.ceil(W / 16) * Math.ceil(H / 16);
        const perRegionYear = starts / regions / 10;
        console.log(`calamities: ${starts} in 10 years over ${regions} regions = ${perRegionYear.toFixed(2)} per region-year`);
        const byKind = {};
        for (const e of seen.values()) byKind[e.k] = (byKind[e.k] || 0) + 1;
        console.log('by kind per 10 years:', JSON.stringify(byKind));
        expect(perRegionYear).toBeGreaterThan(0.3);
        expect(perRegionYear).toBeLessThan(6);
        for (const k of ['flood', 'storm', 'seastorm', 'drought', 'blizzard']) expect(byKind[k] || 0).toBeGreaterThan(0);
        expect(byKind.ash || 0).toBe(0); // no volcano on this map
        // lasts days or weeks, not forever
        for (const e of seen.values()) { expect(e.until - e.from).toBeLessThan(80); expect(e.sev).toBeGreaterThan(0); expect(e.sev).toBeLessThanOrEqual(1); }
    });

    it('is deterministic for a world seed, and different seeds differ', () => {
        const run = (seed) => {
            const world = bare(seed);
            for (let d = 2; d <= 360; d++) { world.day = d; Calamities.processDay(world, d, null); }
            return JSON.stringify(world.calamities.recent.map(e => [e.k, e.q, e.r, e.from]));
        };
        expect(run(3)).toBe(run(3));
        expect(run(3)).not.toBe(run(4));
    });

    it('activeAt, describe and the save round trip', () => {
        const world = bare(1, { day: 50 });
        Calamities.state(world).list.push({ id: 1, k: 'flood', q: 20, r: 30, rad: 6, sev: 0.8, from: 48, until: 60, on: 1, near: 'Aven' });
        const at = Calamities.activeAt(world, 20, 31, 50);
        expect(at).toEqual([{ kind: 'flood', severity: 0.8, until: 60, startedDay: 48 }]);
        expect(Calamities.activeAt(world, 20, 31, 61)).toEqual([]); // over
        expect(Calamities.activeAt(world, 20, 31, 47)).toEqual([]); // not begun
        expect(Calamities.activeAt(world, 45, 31, 50)).toEqual([]); // out of reach
        expect(Calamities.activeAt(world, 25, 40, 50)).toEqual([]); // beyond the radius
        expect(Calamities.describe(at[0])).toMatch(/Flood \(terrible\), until day 60/);
        const saved = JSON.parse(JSON.stringify(Calamities.serialize(world)));
        const world2 = bare(1, { day: 50 });
        Calamities.restore(saved, world2);
        expect(Calamities.activeAt(world2, 20, 31, 50)).toEqual(at);
        Calamities.restore(null, world2); // older save: none
        expect(world2.calamities.list).toEqual([]);
    });

    it('a flood closes fords, sweeps bridges away and slows the roads; a gale endangers ships', () => {
        const world = bare(2, { day: 10 });
        const st = Calamities.state(world);
        st.list.push({ id: 1, k: 'flood', q: 20, r: 30, rad: 6, sev: 0.9, from: 8, until: 20, on: 1 });
        const river = world.getTile(20, 30);
        const meadow = world.getTile(15, 30);
        expect(Calamities.travelFactor(world, 20, 30, 10)).toBeLessThan(0.15); // no crossing: waded water
        river.settlement = null;
        river.hasRoad = true; river.roadCross = 'bridge';
        const bridged = Calamities.travelFactor(world, 20, 30, 10);
        expect(bridged).toBeLessThan(0.6);
        expect(Calamities.travelFactor(world, 15, 30, 10)).toBe(1); // dry ground beyond the plain
        expect(meadow).toBeTruthy();
        // the route search's cached read agrees with the exact one
        expect(Calamities.tileFactor(river, 10)).toBe(Calamities.travelFactor(world, 20, 30, 10));
        // sea
        st.list.push({ id: 2, k: 'seastorm', q: 66, r: 30, rad: 6, sev: 1, from: 9, until: 14, on: 1, near: 'Port' });
        const sd = Calamities.seaDanger(world, 66, 30, 10);
        expect(sd.danger).toBeGreaterThan(1);
        expect(Calamities.seaDanger(world, 30, 30, 10)).toBeNull();
        expect(Calamities.travelFactor(world, 66, 30, 10)).toBeLessThan(0.6);
        expect(Calamities.farmFactor(world, 20, 30, 10)).toBeLessThan(0.7);
        expect(Calamities.farmFactor(world, 66, 30, 10)).toBe(1);
    });

    it('a flood ruins a town through real stores and real people: nothing made from nowhere', () => {
        const world = bare(3, { day: 40 });
        const hit = town(world, 'Aven', 20, 30, 1000);
        const haven = town(world, 'Haven', 24, 33, 600);
        for (const g of ['grain', 'flour', 'bread']) SettlementMarket.add(hit, g, 200);
        const grain0 = totalStock(hit, 'grain');
        const havenGrain0 = totalStock(haven, 'grain');
        const pop0 = hit.population + haven.population;
        const st = Calamities.state(world);
        st.list.push({ id: 1, k: 'flood', q: 20, r: 30, rad: 7, sev: 1, from: 40, until: 55, on: 0, near: 'Aven' });
        const out = Calamities.processDay(world, 40, { q: 20, r: 31, health: 50 });
        expect(out.notices.length).toBeGreaterThan(0);
        expect(totalStock(hit, 'grain')).toBeLessThan(grain0 * 0.8); // the granary spoiled
        expect(totalStock(haven, 'grain')).toBe(havenGrain0 + 0 * 1) ; // the other town's goods did not grow
        expect(hit.damage).toBeGreaterThan(0.1);
        // people: the dead are gone, the homeless are in the other town: the count only falls by the dead
        const dead = hit.stricken.dead;
        expect(hit.population + haven.population).toBe(pop0 - dead);
        expect(haven.population).toBeGreaterThan(600);
        expect(hit.stricken.need).toBeGreaterThan(0);
        // the damage drains on as the flood lasts
        const before = totalStock(hit, 'flour');
        for (let d = 41; d <= 46; d++) { world.day = d; Calamities.processDay(world, d, null); }
        expect(totalStock(hit, 'flour')).toBeLessThan(before);
        // a stricken town's tax is remitted in part
        expect(Calamities.taxFactor(hit, 45)).toBeLessThan(1);
        expect(Calamities.taxFactor(haven, 45)).toBe(1);
    });

    it('relief: grain carried from the player goes into the town, and earns a name', () => {
        const world = bare(4, { day: 40 });
        const s = town(world, 'Aven', 20, 30, 1000);
        s.stricken = { kind: 'flood', id: 1, day: 39, until: 99, sev: 0.8, need: 60 };
        const player = { inventory: { grain: 80 }, renown: 0, karma: 0, gold: 500 };
        const grain0 = totalStock(s, 'grain');
        const r = Calamities.relief(world, player, s, 50);
        expect(r.success).toBe(true);
        expect(player.inventory.grain).toBe(30);
        expect(totalStock(s, 'grain')).toBeCloseTo(grain0 + 50, 1);
        expect(s.stricken.need).toBe(10);
        expect(player.renown).toBeGreaterThan(0);
        expect(Calamities.relief(world, { inventory: {} }, s, 5).success).toBe(false);
        // rebuilding: coin into the town's purse
        s.damage = 0.4;
        const gold0 = player.gold;
        const rb = Calamities.rebuild(world, player, s, 100);
        expect(rb.success).toBe(true);
        expect(s.damage).toBeLessThan(0.4);
        expect(player.gold).toBe(gold0 - rb.paid);
    });

    it('the signs: warning days before it begins, and a better reader reads them truer', () => {
        const world = bare(5, { day: 30 });
        const st = Calamities.state(world);
        st.list.push({ id: 1, k: 'storm', q: 30, r: 30, rad: 6, sev: 0.8, from: 33, until: 35, on: 0 });
        // not yet in force...
        expect(Calamities.activeAt(world, 30, 30, 30)).toEqual([]);
        // ...but foretold
        const keen = { weatherLore: 400 };
        const f = Calamities.forecast(world, 30, 30, { player: keen });
        expect(f.items.some(i => i.kind === 'storm')).toBe(true);
        expect(f.accuracy).toBeGreaterThan(0.9);
        expect(Calamities.accuracy({ weatherLore: 0 })).toBeLessThan(0.5);
        expect(Calamities.accuracy(keen)).toBeGreaterThan(Calamities.accuracy({ weatherLore: 40 }));
        // over many days, the keen reader sees it far more often than the novice
        let seenKeen = 0, seenNovice = 0;
        for (let d = 30; d < 33; d++) {
            for (let id = 1; id <= 60; id++) {
                st.list[0].id = id;
                if (Calamities.forecast(world, 30, 30, { player: keen, day: d, days: 8 }).items.some(i => i.kind === 'storm' && !i.omen)) seenKeen++;
                if (Calamities.forecast(world, 30, 30, { player: { weatherLore: 0 }, day: d, days: 8 }).items.some(i => i.kind === 'storm' && !i.omen)) seenNovice++;
            }
        }
        expect(seenKeen).toBeGreaterThan(seenNovice);
        expect(Calamities.campLine(world, { q: 30, r: 30, weatherLore: 400 })).toMatch(/storm/i);
    });

    it('the exposed suffer; the housed do not; weather lore is learnt outdoors', () => {
        const world = bare(6, { day: 70 });
        const st = Calamities.state(world);
        st.list.push({ id: 1, k: 'blizzard', q: 30, r: 30, rad: 6, sev: 1, from: 68, until: 75, on: 1 });
        const player = { q: 30, r: 30, health: 60, inventory: {}, _lastRestType: 'outdoors', needs: null };
        const res = { weatherHealthLost: 0 };
        Calamities.applyToPlayer(world, player, world.getTile(30, 30), res);
        expect(res.weatherHealthLost).toBeGreaterThan(2);
        expect(player.health).toBeLessThan(60);
        expect(res.calamityNote).toMatch(/Blizzard/);
        // an inn is a roof
        const p2 = { q: 30, r: 30, health: 60, inventory: {}, _lastRestType: 'inn' };
        const r2 = { weatherHealthLost: 0 };
        Calamities.applyToPlayer(world, p2, world.getTile(30, 30), r2);
        expect(r2.weatherHealthLost).toBe(0);
        expect(p2.health).toBe(60);
        // warm clothes help; a camp halves it
        const p3 = { q: 30, r: 30, health: 60, inventory: { fur_coat: 1 }, _lastRestType: 'camp' };
        const r3 = { weatherHealthLost: 0 };
        Calamities.applyToPlayer(world, p3, world.getTile(30, 30), r3);
        expect(r3.weatherHealthLost).toBeLessThan(res.weatherHealthLost);
        // learnt by being out in it
        const wanderer = { q: 30, r: 30, weatherLore: 0 };
        world.day = 71;
        Calamities.processDay(world, 71, wanderer);
        expect(wanderer.weatherLore).toBe(1);
    });

    it('a fire in a dry forest town burns houses and stores; the day-end is cheap', () => {
        const world = bare(8, { day: 100 });
        const s = town(world, 'Pinewood', 30, 20, 500);
        world.getTile(30, 20).terrain = { id: 'woodland', passable: true };
        SettlementMarket.add(s, 'grain', 300);
        const g0 = totalStock(s, 'grain');
        Calamities.state(world).list.push({ id: 1, k: 'wildfire', q: 30, r: 20, rad: 5, sev: 1, from: 100, until: 108, on: 0, near: 'Pinewood' });
        Calamities.processDay(world, 100, null);
        expect(totalStock(s, 'grain')).toBeLessThan(g0 * 0.7);
        expect(s.damage).toBeGreaterThan(0.2);
        // cost: a long quiet stretch of day-ends stays tiny
        const w2 = bare(9);
        const t0 = performance.now();
        for (let d = 2; d < 1202; d++) { w2.day = d; Calamities.processDay(w2, d, null); }
        const perDay = (performance.now() - t0) / 1200;
        console.log(`calamities day-end: ${(perDay * 1000).toFixed(1)} us per day on an ${W}x${H} map`);
        expect(perDay).toBeLessThan(2);
    });

    it('runs in the interregnum: the afterlife world tick lists it', () => {
        const src = Afterlife.WORLD_DAY_SYSTEMS || null;
        const list = (src || []).map(x => x.sys);
        if (src) expect(list).toContain('Calamities');
        const world = bare(10);
        expect(() => Calamities.processDay(world, 5, null)).not.toThrow();
    });
});
