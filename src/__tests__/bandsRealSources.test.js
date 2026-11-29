// Bands of men come out of real towns and go back to them (systems/manpower.js):
// outlaw lairs, gangs' crews, rival Houses' guards, mercenary companies, rival
// adventurers — and what unclaimed boxes and contract spoils hold.

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { World } from '../world/world.js';
import { Player } from '../player/player.js';
import { Quests } from '../systems/quests.js';
import { House } from '../systems/house.js';
import { Manpower } from '../systems/manpower.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { OutlawLairs } from '../systems/outlawLairs.js';
import { Gangs } from '../systems/gangs.js';
import { RivalHouses } from '../systems/rivalHouses.js';
import { Containers } from '../systems/containers.js';
import { PlayerMilitary } from '../player/playerMilitary.js';
import { MercContracts } from '../player/mercContracts.js';
import { Rivals } from '../systems/rivals.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

/** Three towns on a strip of plains. */
function mockWorld(day = 50) {
    const tiles = {
        '0,0': { q: 0, r: 0, settlement: { name: 'Azur', type: 'city', population: 6000, kingdom: 'k1', economy: { gold: 20000 } } },
        '2,0': { q: 2, r: 0, settlement: { name: 'Tidewatch', type: 'town', population: 2500, kingdom: 'k1', economy: { gold: 8000 } } },
        '5,0': { q: 5, r: 0, settlement: { name: 'Fishhook', type: 'village', population: 200, kingdom: 'k1', economy: { gold: 300 } } },
    };
    for (const t of Object.values(tiles)) {
        t.terrain = { id: 'plains', passable: true };
        t.settlement.q = t.q;
        t.settlement.r = t.r;
    }
    const kingdoms = [{ id: 'k1', name: 'Arvenland', isAlive: true, stability: 50, treasury: 1000 }];
    return {
        day, width: 40, height: 10, generationParams: { seed: 77 }, kingdoms, units: [],
        getTile: (q, r) => tiles[`${q},${r}`] || null,
        getKingdom: id => kingdoms.find(k => k.id === id) || null,
        getSettlementViews: () => Object.values(tiles).map(t => t.settlement),
        getAllSettlements: () => Object.values(tiles).map(t => ({ q: t.q, r: t.r, ...t.settlement })),
        tiles,
    };
}

const pop = w => Object.values(w.tiles).reduce((n, t) => n + t.settlement.population, 0);

describe('Manpower: men out of towns and back', () => {
    it('draws men from the towns\' head counts, nearest first, and sends them home again', () => {
        const w = mockWorld();
        const p0 = pop(w);
        const part = Manpower.draw(w, 1, 0, 30, { radius: 10, share: 0.05 });
        expect(part.n).toBe(30);
        expect(pop(w)).toBe(p0 - 30);
        const ledger = Manpower.add([], part);
        const gone = Manpower.split(ledger, 10);
        expect(Manpower.count(ledger)).toBe(20);
        Manpower.bury(w, gone, 'test');
        expect(pop(w)).toBe(p0 - 30);
        Manpower.home(w, ledger);
        expect(pop(w)).toBe(p0 - 10);
    });

    it('named folk leave their roster with their purses, and come home or die on it', () => {
        const w = mockWorld();
        const s = w.getTile(2, 0).settlement;
        Townsfolk.seed(s, w, { q: 2, r: 0 });
        const part = Manpower.draw(w, 2, 0, 200, { radius: 0, share: 0.5, mode: 'away', tag: 'test', gender: 'male' });
        expect(part.people.length).toBeGreaterThan(0);
        for (const { p } of part.people) {
            expect(p.away && p.away.band).toBe('test');
            expect(_purse(p)).toBe(0);
        }
        const ledger = Manpower.add([], part);
        Manpower.home(w, ledger);
        for (const { p } of part.people) expect(p.away).toBeNull();
        const part2 = Manpower.draw(w, 2, 0, 200, { radius: 0, share: 0.5, mode: 'away', tag: 'test2', gender: 'male' });
        Manpower.bury(w, part2.from, 'killed in a test');
        for (const { p } of part2.people) expect(p.died).toBe(w.day);
    });
});

function _purse(p) { return typeof p.purse === 'number' ? p.purse : 0; }

describe('outlaw lairs', () => {
    function genWorld(seed = 4242) {
        Utils.setSeed(seed);
        const w = new World(80, 60);
        w.generate({ kingdomCount: 10, seed });
        w.day = 1;
        return w;
    }

    it('a lair\'s men come out of the towns about it, its hoard is what they carried, and the scattered go home', () => {
        const w = genWorld();
        const live = () => w.getSettlementViews().map(v => w.getTile(v.q, v.r).settlement).filter(Boolean);
        const p0 = live().reduce((n, s) => n + s.population, 0);
        const p = new Player({ firstName: 'Lair', lastName: 'Tester', gender: 'male', age: 25 });
        p.placeInWorld(w);
        Quests.initialize(p);
        House.initialize(p, w);
        const st = OutlawLairs.state(p);
        const made = OutlawLairs._formation(w, st, 2);
        const men = made.filter(l => !OutlawLairs.isBeasts(l));
        expect(men.length).toBeGreaterThan(0);
        let drawn = 0;
        for (const l of men) {
            expect(Manpower.count(l.men)).toBe(l.strength);
            expect(Object.keys(l.hoard.goods)).toEqual([]);
            drawn += l.strength;
        }
        expect(live().reduce((n, s) => n + s.population, 0)).toBe(p0 - drawn);
        // Scattered: every man goes back
        const l = men[0];
        OutlawLairs._end(w, p, st, l, 'dispersed', null, { notices: [] });
        expect(live().reduce((n, s) => n + s.population, 0)).toBe(p0 - drawn + l.strength);
    });

    it('grows only by men who come in, paid out of the hoard into their towns', () => {
        const w = mockWorld();
        const lair = { id: 1, kind: 'bandit_camp', name: 'Test Camp', q: 1, r: 0, kingdomId: 'k1', strength: 10, men: Manpower.unknown(10), hoard: { gold: 0, goods: {} }, leader: { slain: false }, parties: [] };
        const p0 = pop(w);
        expect(OutlawLairs._recruit(w, lair, 5)).toBe(0); // (no coin in the hoard: no one joins)
        lair.hoard.gold = 100;
        const purse0 = Object.values(w.tiles).reduce((n, t) => n + t.settlement.economy.gold, 0);
        const got = OutlawLairs._recruit(w, lair, 5);
        expect(got).toBe(5);
        expect(lair.strength).toBe(15);
        expect(pop(w)).toBe(p0 - 5);
        const fee = OutlawLairs.recruitCfg().fee;
        expect(lair.hoard.gold).toBeCloseTo(100 - 5 * fee, 2);
        expect(Object.values(w.tiles).reduce((n, t) => n + t.settlement.economy.gold, 0)).toBeCloseTo(purse0 + 5 * fee, 2);
        // The fallen are dead (no one comes back); deserters go home
        lair.strength = 12;
        OutlawLairs._shed(w, lair, 'died');
        expect(pop(w)).toBe(p0 - 5);
        lair.strength = 10;
        OutlawLairs._shed(w, lair, 'home');
        expect(pop(w)).toBe(p0 - 3);
    });
});

describe('gangs', () => {
    it('signing takes men off the town; the walked go back, the jailed come home after their term', () => {
        const w = mockWorld();
        const tile = w.getTile(0, 0);
        const s = tile.settlement;
        const st = Gangs.town(w, tile);
        const g = st.gangs[0];
        expect(Manpower.count(g.men)).toBe(g.crew);
        const p0 = s.population;
        g.purse = 5000;
        const k = Gangs._lieutenantsHire(g, s, w, tile);
        expect(k).toBeGreaterThan(0);
        expect(s.population).toBe(p0 - k);
        const crew = g.crew;
        Gangs._loseMen(w, tile, g, 2, 'home');
        expect(s.population).toBe(p0 - k + 2);
        Gangs._loseMen(w, tile, g, 3, 'jail');
        expect(g.crew).toBe(crew - 5);
        expect(s.population).toBe(p0 - k + 2);
        w.day += 60;
        Gangs._releaseMen(w, tile, g);
        expect(s.population).toBe(p0 - k + 5);
        expect(Manpower.count(g.men)).toBe(g.crew);
    });
});

describe('rival Houses\' guards', () => {
    it('are men of the seat town; let go, they are townsmen again', () => {
        const w = mockWorld();
        const s = w.getTile(2, 0).settlement;
        const rival = { name: 'House Test', kingdomId: 'k1', seat: { q: 2, r: 0 }, guard: 0, gold: 5000 };
        const p0 = pop(w);
        const n = RivalHouses._hireGuards(w, rival);
        expect(n).toBeGreaterThan(0);
        expect(rival.guard).toBe(n);
        expect(pop(w)).toBe(p0 - n);
        rival.guard--;
        RivalHouses._dropGuards(w, rival, 1, 'home');
        expect(pop(w)).toBe(p0 - n + 1);
        expect(Manpower.count(rival.guardMen)).toBe(rival.guard);
        expect(s.population).toBeGreaterThan(0);
    });
});

describe('mercenary companies', () => {
    it('are filled out of the towns about the hiring town, and go home when paid off', () => {
        const w = mockWorld();
        const tile = w.getTile(0, 0);
        const player = new Player({ firstName: 'Merc', lastName: 'Tester', gender: 'male', age: 30 });
        player.gold = 10000;
        player.army = [];
        const p0 = pop(w);
        const offer = PlayerMilitary.getMercenaryOffers(player, tile, w)[0];
        const res = PlayerMilitary.hireMercenaryCompany(player, tile, offer.offerId, w);
        expect(res.success).toBe(true);
        const men = res.company.roster.reduce((n, r) => n + r.count, 0);
        expect(Manpower.count(res.company.men)).toBe(men);
        expect(pop(w)).toBe(p0 - men);
        // Two fell in the player's service; the rest go home (on the next day's reckoning)
        let cut = 2;
        player.army = player.army.filter(u => !(u.mercenaryCompanyId === res.company.id && cut-- > 0));
        PlayerMilitary.dismissMercenaryCompany(player, res.company.id);
        PlayerMilitary._processMercenaryCompanies(player, w);
        expect(pop(w)).toBe(p0 - 2);
    });

    it('a company short of men refills from its home town, burying its fallen', () => {
        const w = mockWorld();
        const tile = w.getTile(0, 0);
        const player = new Player({ firstName: 'Merc', lastName: 'Tester', gender: 'male', age: 30 });
        player.gold = 10000;
        player.army = [];
        const offer = PlayerMilitary.getMercenaryOffers(player, tile, w)[0];
        const res = PlayerMilitary.hireMercenaryCompany(player, tile, offer.offerId, w);
        const c = res.company;
        const men = c.roster.reduce((n, r) => n + r.count, 0);
        const p0 = pop(w);
        let cut = 3;
        player.army = player.army.filter(u => !(u.mercenaryCompanyId === c.id && cut-- > 0));
        expect(PlayerMilitary._refillCompany(player, w, c)).toBe(3);
        expect(player.army.filter(u => u.mercenaryCompanyId === c.id).length).toBe(men);
        expect(Manpower.count(c.men)).toBe(men);
        expect(pop(w)).toBe(p0 - 3);
        // (no more than once a week)
        player.army.pop();
        expect(PlayerMilitary._refillCompany(player, w, c)).toBe(0);
    });

    it('contract spoils are the real goods of the outlaws\' hoard nearby, or none', () => {
        const w = mockWorld();
        const player = { q: 1, r: 0, outlawLairs: null };
        const c = { type: 'bandit_hunt', at: { q: 1, r: 0 } };
        expect(MercContracts._spoilsFrom(player, w, c, { weapons: 3 })).toBeNull();
        player.outlawLairs = { lairs: [{ status: 'active', q: 3, r: 0, hoard: { gold: 0, goods: { weapons: 2 } } }] };
        expect(MercContracts._spoilsFrom(player, w, c, { weapons: 3 })).toEqual({ weapons: 2 });
        expect(player.outlawLairs.lairs[0].hoard.goods.weapons).toBeUndefined();
    });
});

describe('rival adventurers\' retainers', () => {
    it('are swords of the town hired in, and go home when their term runs out', () => {
        const w = mockWorld();
        const player = new Player({ firstName: 'Riv', lastName: 'Tester', gender: 'male', age: 30 });
        const rival = { id: 'rival_1', name: 'Kael Grey', q: 0, r: 0, home: { q: 0, r: 0, name: 'Azur' }, gold: 5000, retainers: 0, retainersUntil: 0,
            stats: { prowess: 10, cunning: 5, faith: 5, charm: 5 }, deeds: {}, gear: 0 };
        const p0 = pop(w);
        expect(Rivals._spend(player, w, rival)).toBe('retainer');
        expect(rival.retainers).toBe(1);
        expect(pop(w)).toBe(p0 - 1);
        expect(Manpower.count(rival.retainerMen)).toBe(1);
        w.day = rival.retainersUntil + 1;
        rival.gold = 0;
        Rivals._spend(player, w, rival);
        expect(rival.retainers).toBe(0);
        expect(pop(w)).toBe(p0);
    });
});

describe('unclaimed boxes', () => {
    const world = (day = 3) => ({ day, generationParams: { seed: 4242 }, kingdoms: [], getKingdom: () => null, getTile: () => null });
    it('a ruin\'s box is stocked once and never restocks from nothing', () => {
        const p = { gold: 0, inventory: {}, skills: {} };
        let ctx = null;
        for (let i = 0; i < 60 && !ctx; i++) {
            const c = { worldQ: 9, worldR: 9, q: i, r: 1, furnitureType: 'chest', building: { type: 'ruin', q: 1, r: 1 }, inSettlement: false };
            if (Object.keys(Containers.contents(p, world(3), c)).length) ctx = c;
        }
        expect(ctx).toBeTruthy();
        for (const [id, n] of Object.entries(Containers.contents(p, world(3), ctx))) Containers.take(p, world(3), ctx, id, n);
        expect(Containers.contents(p, world(3), ctx)).toEqual({});
        expect(Containers.contents(p, world(3 + 14 * 5), ctx)).toEqual({});
    });

    it('a box in the player\'s own building holds what came with it, and never restocks', () => {
        const p = { gold: 0, inventory: {}, skills: {} };
        let ctx = null;
        for (let i = 0; i < 60 && !ctx; i++) {
            const c = { worldQ: 9, worldR: 9, q: i, r: 1, furnitureType: 'chest', building: { type: 'player_house', q: 1, r: 1 }, inSettlement: true };
            if (Object.keys(Containers.contents(p, world(3), c)).length) ctx = c;
        }
        expect(ctx).toBeTruthy();
        expect(Containers.access(ctx)).toBe('own');
        for (const [id, n] of Object.entries(Containers.contents(p, world(3), ctx))) Containers.take(p, world(3), ctx, id, n);
        expect(Containers.contents(p, world(3 + 14 * 5), ctx)).toEqual({});
    });

    it('an outlaw lair\'s chests hold the lair\'s hoard', () => {
        const lair = { status: 'active', q: 4, r: 4, hoard: { gold: 50, goods: { stolen_goods: 3 } } };
        const p = { gold: 0, inventory: {}, skills: {}, outlawLairs: { lairs: [lair] } };
        const ctx = { worldQ: 4, worldR: 4, q: 1, r: 1, furnitureType: 'chest', building: null, inSettlement: false };
        expect(Containers.contents(p, world(), ctx)).toEqual({ stolen_goods: 3 });
        expect(Containers.take(p, world(), ctx, 'stolen_goods', 2).ok).toBe(true);
        expect(lair.hoard.goods.stolen_goods).toBe(1);
        expect(p.inventory.stolen_goods).toBe(2);
    });
});
