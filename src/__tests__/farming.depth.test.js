// Farming depth (systems/farming.js, hooked into systems/crops.js): soil and rotation, climate fit,
// manure, calamities, pests, tools, hired hands, the barn, seed saving, tithe, the ledger,
// perennials, the almanac and the estates' hazard factor.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Crops, hazardAt } from '../systems/crops.js';
import { Farming } from '../systems/farming.js';
import { Calamities } from '../world/calamities.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { SaveLoad } from '../systems/saveLoad.js';
import { Player } from '../player/player.js';

beforeAll(async () => {
    if (!DataLoader._gamedata || !DataLoader._gamedata.farming) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

const W = { q: 4, r: 7 };

function makeWorld({ day = 10, season = 'Spring', weather = 'clear', tile = null } = {}) {
    return {
        day, season,
        weather: { getWeather: () => ({ type: weather, intensity: 1 }) },
        getTile: (q, r) => (typeof tile === 'function' ? tile(q, r) : tile),
    };
}
const makePlayer = (inv = {}) => ({ inventory: { ...inv }, skills: {}, maxInventory: 400, gold: 100, properties: [] });
const nextDay = (world, player, weather = null) => {
    world.day += 1;
    if (weather) world.weather = { getWeather: () => ({ type: weather, intensity: 1 }) };
    return Crops.processDay(world, player);
};
/** Till and sow a patch, grow it ripe in rain. */
function ripen(world, player, id, iq, ir, cropId) {
    Crops.markTilled(player, W.q, W.r, iq, ir);
    expect(Crops.plant(player, world, W.q, W.r, iq, ir, cropId).ok).toBe(true);
    const total = Crops.growDays(Crops.crop(cropId));
    for (let i = 0; i < total + 1; i++) nextDay(world, player, 'rain');
    expect(Crops.isRipe(Crops.cell(player, W.q, W.r, iq, ir))).toBe(true);
}

describe('data', () => {
    it('has thirty-odd crops with real seed and product goods, a family and a drain', () => {
        const goods = DataLoader._gamedata.playerEconomy.GOODS;
        const list = Crops.list();
        expect(list.length).toBeGreaterThanOrEqual(35);
        for (const c of list) {
            expect(goods[c.seed.toUpperCase()], c.seed).toBeTruthy();
            expect(goods[c.product.toUpperCase()], c.product).toBeTruthy();
            expect(c.family, c.name).toBeTruthy();
            expect(typeof c.drain).toBe('number');
            expect(c.art.stages.length).toBe(3);
        }
        const fam = new Set(list.map(c => c.family));
        for (const f of ['cereal', 'legume', 'root', 'fibre', 'dye', 'vine', 'fruit']) expect(fam.has(f), f).toBe(true);
        expect(list.filter(c => c.perennial).length).toBeGreaterThanOrEqual(5);
        expect(list.some(c => c.product === 'hops')).toBe(true);
    });

    it('has dressings and tools as goods, stocked in markets', () => {
        const goods = DataLoader._gamedata.playerEconomy.GOODS;
        for (const g of ['manure', 'marl', 'wood_ash', 'plough', 'harrow', 'scythe', 'sickle', 'flail']) {
            expect(goods[g.toUpperCase()], g).toBeTruthy();
            expect(Farming.config().markets[g], g).toBeTruthy();
        }
    });
});

describe('soil and rotation', () => {
    let world, player;
    beforeEach(() => {
        world = makeWorld({ tile: () => ({ terrain: { id: 'plains' }, temperature: 0.5 }) });
        player = makePlayer({ wheat_seed: 20, bean_seed: 20, barley_seed: 5 });
    });

    it('a patch starts at its terrain\'s fertility and a harvest draws it down', () => {
        Crops.markTilled(player, W.q, W.r, 1, 1);
        const start = Farming.fertility(player, world, W.q, W.r, 1, 1);
        expect(start).toBeCloseTo(Farming.config().soil.terrain.plains, 2);
        ripen(world, player, 'x', 1, 1, 'wheat');
        const res = Crops.harvest(player, W.q, W.r, 1, 1, { world });
        expect(res.ok).toBe(true);
        expect(Farming.fertility(player, world, W.q, W.r, 1, 1)).toBeLessThan(start);
        expect(Farming.soilRec(player, W.q, W.r, 1, 1).fam).toBe('cereal');
    });

    it('legumes build the soil back; idle ground rests', () => {
        Crops.markTilled(player, W.q, W.r, 2, 2);
        const rec = Farming.soilRec(player, W.q, W.r, 2, 2, world, true);
        rec.f = 0.5;
        ripen(world, player, 'x', 2, 2, 'beans');
        Crops.harvest(player, W.q, W.r, 2, 2, { world });
        expect(rec.f).toBeGreaterThan(0.5);
        const f = rec.f;
        for (let i = 0; i < 30; i++) nextDay(world, player, 'rain');
        expect(rec.f).toBeGreaterThan(f);
    });

    it('sowing the same family again costs yield; a fresh family earns a little', () => {
        Crops.markTilled(player, W.q, W.r, 3, 3);
        ripen(world, player, 'x', 3, 3, 'wheat');
        Crops.harvest(player, W.q, W.r, 3, 3, { world });
        world.season = 'Spring';
        expect(Crops.plant(player, world, W.q, W.r, 3, 3, 'barley').ok).toBe(true);
        expect(Crops.cell(player, W.q, W.r, 3, 3).rot).toBeCloseTo(Farming.config().soil.sameFamily, 3);
        Crops.clear(player, W.q, W.r, 3, 3);
        expect(Crops.plant(player, world, W.q, W.r, 3, 3, 'beans').ok).toBe(true);
        expect(Crops.cell(player, W.q, W.r, 3, 3).rot).toBeGreaterThan(1);
    });

    it('worn soil yields less than rich soil', () => {
        const mk = (f) => ({ crop: 'wheat', days: 10, wetDays: 10, fm: Farming.yieldMult(f) });
        const sum = (c) => { let s = 0; Utils.setSeed(7); for (let i = 0; i < 300; i++) s += Crops.yieldFor(player, c); return s; };
        expect(sum(mk(1.2))).toBeGreaterThan(sum(mk(0.4)) * 1.3);
    });

    it('manure mends a patch and is used up; marl steadies the next harvests', () => {
        Crops.markTilled(player, W.q, W.r, 4, 4);
        const rec = Farming.soilRec(player, W.q, W.r, 4, 4, world, true);
        rec.f = 0.5;
        player.inventory.manure = 2; player.inventory.marl = 1;
        expect(Crops.amend(player, world, W.q, W.r, 4, 4, 'manure').ok).toBe(true);
        expect(rec.f).toBeCloseTo(0.72, 2);
        expect(player.inventory.manure).toBe(1);
        expect(Crops.amend(player, world, W.q, W.r, 4, 4, 'marl').ok).toBe(true);
        expect(rec.marl).toBe(3);
        expect(Crops.amend(player, world, W.q, W.r, 4, 4, 'marl').ok).toBe(false); // none left
    });
});

describe('climate and terrain', () => {
    it('refuses a crop that cannot grow in this ground or cold', () => {
        const world = makeWorld({ tile: () => ({ terrain: { id: 'tundra' }, temperature: 0.05 }) });
        const player = makePlayer({ rice_seed: 3 });
        Crops.markTilled(player, W.q, W.r, 1, 1);
        const r = Crops.plant(player, world, W.q, W.r, 1, 1, 'rice');
        expect(r.ok).toBe(false);
        expect(r.reason).toMatch(/will not grow here/);
    });

    it('fits a crop to the hex: rice loves a marsh, hates a plain', () => {
        const rice = Crops.crop('rice');
        const marsh = Farming.suit(makeWorld({ tile: () => ({ terrain: { id: 'swamp' }, temperature: 0.7 }) }), 1, 1, rice).mult;
        const plain = Farming.suit(makeWorld({ tile: () => ({ terrain: { id: 'plains' }, temperature: 0.7 }) }), 1, 1, rice).mult;
        expect(marsh).toBeGreaterThan(plain);
    });

    it('the almanac lists what can be sown now, best first', () => {
        const world = makeWorld({ tile: () => ({ terrain: { id: 'plains' }, temperature: 0.5 }) });
        const alm = Crops.almanac(world, makePlayer({ wheat_seed: 2 }), W.q, W.r);
        expect(alm.rows.length).toBe(Crops.list().length);
        expect(alm.rows[0].sowNow).toBe(true);
        expect(alm.rows.find(r => r.crop.id === 'wheat').have).toBe(2);
    });
});

describe('calamities', () => {
    let world, player, spy;
    const hazard = (kind, severity) => {
        world.calamities = {};
        spy.mockReturnValue([{ kind, severity, until: world.day + 5 }]);
    };
    beforeEach(() => {
        world = makeWorld();
        player = makePlayer({ cabbage_seed: 5, wheat_seed: 5 });
        spy = vi.spyOn(Calamities, 'activeAt');
        Crops.markTilled(player, W.q, W.r, 5, 5);
    });

    it('reads hazards only through hazardAt, empty without calamities', () => {
        expect(hazardAt(makeWorld(), 1, 1, 10)).toEqual([]);
        hazard('hail', 0.5);
        expect(hazardAt(world, 1, 1, world.day)).toEqual([{ kind: 'hail', sev: 0.5, until: world.day + 5 }]);
    });

    it('hail damages the crop and the harvest shows it', () => {
        Crops.plant(player, world, W.q, W.r, 5, 5, 'cabbage');
        hazard('hail', 1);
        for (let i = 0; i < 3; i++) nextDay(world, player, 'rain');
        const cell = Crops.cell(player, W.q, W.r, 5, 5);
        expect(cell.dmg).toBeGreaterThan(0.25);
        expect(Crops.yieldFor(player, cell)).toBeLessThanOrEqual(Crops.crop('cabbage').yield[1]);
    });

    it('a hard frost kills a tender crop outside winter, but not a hardy one', () => {
        Crops.plant(player, world, W.q, W.r, 5, 5, 'wheat');
        Crops.markTilled(player, W.q, W.r, 6, 6);
        Crops.plant(player, world, W.q, W.r, 6, 6, 'cabbage');
        hazard('frost', 0.9);
        nextDay(world, player, 'clear');
        expect(Crops.cell(player, W.q, W.r, 5, 5).dead).toBe('frost');
        expect(Crops.cell(player, W.q, W.r, 6, 6).dead).toBeNull();
    });

    it('drought wilts a crop sooner and floods drown the young', () => {
        Crops.plant(player, world, W.q, W.r, 5, 5, 'wheat'); // low water: tolerates 6 dry days
        hazard('drought', 1);
        let days = 0;
        while (!Crops.cell(player, W.q, W.r, 5, 5).dead && days < 12) { nextDay(world, player, 'rain'); days++; }
        expect(Crops.cell(player, W.q, W.r, 5, 5).dead).toBe('wilted');
        expect(days).toBeLessThan(7);
        Crops.clear(player, W.q, W.r, 5, 5);
        Crops.plant(player, world, W.q, W.r, 5, 5, 'cabbage');
        hazard('flood', 0.9);
        nextDay(world, player, 'rain');
        expect(Crops.cell(player, W.q, W.r, 5, 5).dead).toBe('flooded');
    });
});

describe('pests', () => {
    it('birds, mildew and the rest strike a field over a season, and ash and a scarecrow help', () => {
        const run = (ward) => {
            const world = makeWorld();
            const player = makePlayer({ wheat_seed: 40 });
            let hits = 0;
            for (let i = 0; i < 30; i++) {
                Crops.markTilled(player, W.q, W.r, i, 0);
                Crops.plant(player, world, W.q, W.r, i, 0, 'wheat');
                if (ward) Farming.soilRec(player, W.q, W.r, i, 0, world, true).ward = 1;
            }
            for (let d = 0; d < 80; d++) {
                const res = nextDay(world, player, 'rain');
                for (const n of res.notices) if (['Birds', 'Mildew', 'Weevils', 'Voles'].includes(n.title)) hits++;
                for (const c of Object.values(Crops.plot(player, W.q, W.r).cells)) if (c.growth >= 3 && c.growth < 12) c.growth = 3; // keep it young
            }
            return { hits, dmg: Object.values(Crops.plot(player, W.q, W.r).cells).reduce((s, c) => s + (c.dmg || 0), 0) };
        };
        const open = run(false), warded = run(true);
        expect(open.hits).toBeGreaterThan(0);
        expect(open.dmg).toBeGreaterThan(0);
        expect(warded.dmg).toBeLessThan(open.dmg);
        // deterministic: the same field, the same days, the same pests
        expect(run(false)).toEqual(open);
    });

    it('ripe grain left standing sheds', () => {
        const world = makeWorld();
        const player = makePlayer({ wheat_seed: 2 });
        ripen(world, player, 'x', 1, 1, 'wheat');
        for (let i = 0; i < 5; i++) nextDay(world, player, 'rain');
        expect(Crops.cell(player, W.q, W.r, 1, 1).dmg).toBeGreaterThan(0.05);
    });
});

describe('tools', () => {
    it('a plough and a draught beast quicken tilling; a scythe quickens a cereal harvest; tools wear out', () => {
        const player = makePlayer({ plough: 1, scythe: 1 });
        const wheat = Crops.crop('wheat');
        expect(Farming.workMult(makePlayer(), 'till')).toBe(1);
        const by = Farming.workMult(player, 'till', null, W.q, W.r);
        expect(by).toBeLessThan(1);
        player.livestock = { herds: [{ key: 'x', place: { q: W.q, r: W.r }, animals: [{ sp: 'ox', age: 40 }] }] };
        expect(Farming.workMult(player, 'till', null, W.q, W.r)).toBeLessThan(by);
        expect(Farming.workMult(player, 'harvest', wheat)).toBeLessThan(1);
        expect(Farming.toolFor(player, 'harvest', wheat)).toBe('scythe');
        let msg = null;
        const uses = Farming.config().tools.scythe.uses;
        for (let i = 0; i < uses; i++) msg = Farming.wear(player, 'scythe') || msg;
        expect(msg).toMatch(/worn out/);
        expect(player.inventory.scythe).toBeUndefined();
    });

    it('a flail halves threshing', () => {
        const wheat = Crops.crop('wheat');
        const a = Farming.threshMinutes(makePlayer(), wheat, 6);
        const b = Farming.threshMinutes(makePlayer({ flail: 1 }), wheat, 6);
        expect(a).toBeGreaterThan(0);
        expect(b).toBeCloseTo(a / 2, 5);
        expect(Farming.threshMinutes(makePlayer(), Crops.crop('carrot'), 6)).toBe(0);
    });
});

describe('hired hands and the barn', () => {
    let world, player, town;
    beforeEach(() => {
        town = { q: W.q, r: W.r, name: 'Hayford', market: null, economy: { gold: 500 }, folk: { q: W.q, r: W.r, people: [
            { id: 1, first: 'Tam', last: 'Hayward', role: 'villager', born: -3000, died: null, away: null, purse: 0 },
            { id: 2, first: 'Ann', last: 'Cooper', role: 'farmer', born: -3000, died: null, away: null, purse: 0 },
        ] } };
        world = makeWorld({ tile: (q, r) => (q === W.q && r === W.r ? { q, r, settlement: town, terrain: { id: 'plains' } } : null) });
        player = makePlayer({ wheat_seed: 30 });
        player.properties = [{ q: W.q, r: W.r, type: 'house' }]; // (no tithe on ground you hold)
        Crops.markTilled(player, W.q, W.r, 1, 1);
    });

    it('hires a real townsman, pays him out of the purse into his own, and he brings the ripe crop into the barn', () => {
        Crops.plant(player, world, W.q, W.r, 1, 1, 'wheat');
        const hire = Farming.hire(world, player, town, `${W.q},${W.r}`, world.day);
        expect(hire.ok).toBe(true);
        const p = town.folk.people.find(x => x.id === hire.hand.pid);
        expect(p.hiredFarm).toBeTruthy();
        const coin0 = player.gold + town.folk.people.reduce((s, x) => s + x.purse, 0);
        const total = Crops.growDays(Crops.crop('wheat'));
        for (let i = 0; i < total + 2; i++) nextDay(world, player, 'rain');
        const coin1 = player.gold + town.folk.people.reduce((s, x) => s + x.purse, 0);
        expect(coin1).toBeCloseTo(coin0, 2);          // coin moved, none made
        expect(p.purse).toBeGreaterThan(0);
        expect(player.gold).toBeLessThan(100);
        const barn = Farming.store(player, W.q, W.r);
        expect(barn && barn.goods.grain).toBeGreaterThan(0);
        expect(Crops.cell(player, W.q, W.r, 1, 1).crop).toBeNull(); // harvested
        expect(Farming.dismiss(world, player, p.id)).toBe(true);
        expect(p.hiredFarm).toBeUndefined();
    });

    it('a hand who cannot be paid leaves', () => {
        Crops.plant(player, world, W.q, W.r, 1, 1, 'wheat');
        const hire = Farming.hire(world, player, town, `${W.q},${W.r}`, world.day);
        player.gold = 0.5;
        const res = nextDay(world, player, 'rain');
        expect(Farming.hands(player).length).toBe(0);
        expect(res.notices.some(n => n.title === 'Hands Gone')).toBe(true);
        expect(town.folk.people.find(x => x.id === hire.hand.pid).hiredFarm).toBeUndefined();
    });

    it('the barn holds only its capacity and spoils: damp, and rats unless there is a cat', () => {
        const cap = Farming.capacity(player, W.q, W.r);
        expect(Farming.deposit(player, W.q, W.r, 'grain', cap + 20)).toBe(cap);
        expect(Farming.deposit(player, W.q, W.r, 'grain', 5)).toBe(0);
        const lost = (cat) => {
            const pl = makePlayer(); pl.properties = [];
            Farming.deposit(pl, W.q, W.r, 'grain', 30);
            if (cat) pl.animalCompanions = { list: [{ species: 'cat' }] };
            let l = 0;
            for (let d = 0; d < 60; d++) for (const x of Farming.storeDay(world, pl)) l += x.lost;
            return l;
        };
        expect(lost(false)).toBeGreaterThan(0);
        expect(lost(true)).toBeLessThan(lost(false));
    });

    it('grinds grain at the mill, the miller keeping his toll in the town\'s stock', () => {
        Farming.deposit(player, W.q, W.r, 'grain', 20);
        SettlementMarket.ensure(town);
        const before = SettlementMarket.stock(town, 'flour');
        const m = Farming.mill(world, player, town, W.q, W.r);
        expect(m.ok).toBe(true);
        expect(m.flour + m.toll).toBe(20);
        expect(SettlementMarket.stock(town, 'flour')).toBeCloseTo(before + m.toll, 2);
        expect(Farming.store(player, W.q, W.r).goods.flour).toBe(m.flour);
    });
});

describe('seed saving', () => {
    it('part of a harvest is kept as seed; the strain wears and poor seed yields less', () => {
        const world = makeWorld();
        const player = makePlayer({ wheat_seed: 3 });
        Crops.markTilled(player, W.q, W.r, 1, 1);
        let strain = 1;
        let seen = 0;
        for (let gen = 0; gen < 4; gen++) {
            world.season = 'Spring';
            const pl = Crops.plant(player, world, W.q, W.r, 1, 1, 'wheat');
            expect(pl.reason || pl.ok).toBe(true);
            const total = Crops.growDays(Crops.crop('wheat'));
            for (let i = 0; i < total + 1; i++) nextDay(world, player, 'rain');
            Utils.setSeed(100 + gen);
            const res = Crops.harvest(player, W.q, W.r, 1, 1, { world });
            if (res.saved) { seen++; strain = player.seedLots.wheat.q; }
            const sr = Farming.soilRec(player, W.q, W.r, 1, 1); // (keep the soil and the rotation out of it)
            sr.f = 1; sr.fam = null; sr.fam2 = null;
        }
        expect(seen).toBeGreaterThan(0);
        expect(strain).toBeLessThan(1);
        expect(player.inventory.wheat_seed).toBeGreaterThan(0);
        // sown from the saved lot, the cell remembers the strain
        const lotQ = player.seedLots.wheat.q;
        world.season = 'Spring';
        Crops.plant(player, world, W.q, W.r, 1, 1, 'wheat');
        expect(Crops.cell(player, W.q, W.r, 1, 1).sq).toBeCloseTo(lotQ, 2);
        const mk = (sq) => ({ crop: 'wheat', days: 10, wetDays: 10, sq });
        const sum = (c) => { let s = 0; Utils.setSeed(3); for (let i = 0; i < 300; i++) s += Crops.yieldFor(player, c); return s; };
        expect(sum(mk(0.65))).toBeLessThan(sum(mk(1)));
    });
});

describe('tithe and rent', () => {
    it('on town land that is not yours a share goes in goods to the town\'s stock; on your own, none', () => {
        const town = { q: W.q, r: W.r, name: 'Hayford', economy: { gold: 100 } };
        const world = makeWorld({ tile: () => ({ settlement: town, terrain: { id: 'plains' } }) });
        const player = makePlayer({ wheat_seed: 10 });
        let owed = 0, got = 0;
        for (let i = 0; i < 8; i++) {
            Crops.markTilled(player, W.q, W.r, i, 0);
            expect(Crops.plant(player, world, W.q, W.r, i, 0, 'wheat').ok).toBe(true);
        }
        for (let d = 0; d < Crops.growDays(Crops.crop('wheat')) + 1; d++) nextDay(world, player, 'rain');
        SettlementMarket.ensure(town);
        const before = SettlementMarket.stock(town, 'grain');
        for (let i = 0; i < 8; i++) {
            const r = Crops.harvest(player, W.q, W.r, i, 0, { world });
            expect(r.reason || r.ok).toBe(true);
            owed += r.tithe; got += r.qty;
        }
        expect(owed).toBeGreaterThan(0);
        expect(SettlementMarket.stock(town, 'grain')).toBeCloseTo(before + owed, 2);
        expect(Farming.terms(world, player, W.q, W.r).kind).toBe('church');
        player.properties.push({ q: W.q, r: W.r, type: 'farm' });
        expect(Farming.terms(world, player, W.q, W.r).kind).toBeNull();
        expect(got).toBeGreaterThan(owed);
    });
});

describe('ledger', () => {
    it('books the harvests per field and year, and keeps the last few years', () => {
        const world = makeWorld();
        const player = makePlayer({ wheat_seed: 5 });
        Crops.markTilled(player, W.q, W.r, 1, 1);
        ripen(world, player, 'x', 1, 1, 'wheat');
        const r = Crops.harvest(player, W.q, W.r, 1, 1, { world });
        const rows = Farming.ledger(player);
        expect(rows.length).toBe(1);
        expect(rows[0].fields[0].crops[0]).toMatchObject({ id: 'wheat', n: 1, qty: r.qty });
        for (let y = 0; y < 12; y++) Farming.book(player, 200 + y * 120, `${W.q},${W.r}`, 'wheat', { n: 1, qty: 3 });
        expect(Farming.ledger(player).length).toBeLessThanOrEqual(Farming.config().ledgerYears);
    });
});

describe('orchards and vines', () => {
    it('take years to mature, fruit in their season, and bear again each year', () => {
        const world = makeWorld({ day: 300, season: 'Spring' });
        const player = makePlayer({ apple_sapling: 2 });
        Crops.markTilled(player, W.q, W.r, 1, 1);
        expect(Crops.canSow(Crops.crop('apple'), 'Spring')).toBe(true);
        expect(Crops.plant(player, world, W.q, W.r, 1, 1, 'apple').ok).toBe(true);
        const cell = Crops.cell(player, W.q, W.r, 1, 1);
        const years = [];
        for (let d = 0; d < 360 + 120 * 3; d++) {
            world.season = Farming.seasonOfDay(world.day);
            nextDay(world, player, 'rain');
            if (Crops.isRipe(cell) && !years.includes(Farming.yearOf(world.day))) {
                years.push(Farming.yearOf(world.day));
                const r = Crops.harvest(player, W.q, W.r, 1, 1, { world });
                expect(r.ok).toBe(true);
                expect(r.good).toBe('apples');
                expect(Crops.cell(player, W.q, W.r, 1, 1).crop).toBe('apple'); // the trees stand
            }
        }
        expect(years.length).toBeGreaterThanOrEqual(1);
        expect(years[0] - Farming.yearOf(300)).toBeGreaterThanOrEqual(2);
        expect(Crops.describe(cell)).toMatch(/bare until|ripe|to ripen/);
    });
});

describe('estates', () => {
    it('the same hazards cut the tenants\' yield, by season, never below the floor', () => {
        const live = { q: W.q, r: W.r };
        const world = makeWorld();
        const none = Farming.estateFactor(world, live, 70, () => []);
        expect(none.factor).toBe(1);
        const hail = Farming.estateFactor(world, live, 70, () => [{ kind: 'hail', sev: 0.8, until: 99 }]);   // day 70: Summer
        expect(hail.factor).toBeLessThan(1);
        expect(hail.causes.hail).toBeGreaterThan(0);
        const winter = Farming.estateFactor(world, live, 100, () => [{ kind: 'hail', sev: 0.8, until: 199 }]); // day 100: Autumn
        expect(winter.factor).toBeGreaterThan(hail.factor);
        const all = Farming.estateFactor(world, live, 70, () => [{ kind: 'locusts', sev: 1, until: 99 }, { kind: 'blight', sev: 1, until: 99 }, { kind: 'hail', sev: 1, until: 99 }]);
        expect(all.factor).toBe(Farming.config().estate.floor);
    });
});

describe('persistence', () => {
    it('saves soil, hands, barns, seed lots and the ledger with the player', () => {
        const world = makeWorld();
        const p = new Player();
        p.inventory = { wheat_seed: 3 };
        Crops.markTilled(p, W.q, W.r, 3, 4);
        Crops.plant(p, world, W.q, W.r, 3, 4, 'wheat');
        Farming.deposit(p, W.q, W.r, 'grain', 5);
        Farming.book(p, 5, `${W.q},${W.r}`, 'wheat', { n: 1, qty: 4 });
        p.seedLots = { wheat: { qty: 1, q: 0.9 } };
        p.farmHands = [{ pid: 1, name: 'Tam', town: { q: 1, r: 1 }, hex: '4,7', wage: 1.5, since: 1, tended: 0 }];
        const json = JSON.parse(JSON.stringify(SaveLoad.serializePlayer(p)));
        const back = new Player();
        SaveLoad.restorePlayer(json, back);
        expect(back.farmSoil).toEqual(p.farmSoil);
        expect(back.farmStores).toEqual(p.farmStores);
        expect(back.farmLedger).toEqual(p.farmLedger);
        expect(back.seedLots).toEqual(p.seedLots);
        expect(back.farmHands).toEqual(p.farmHands);
    });
});
