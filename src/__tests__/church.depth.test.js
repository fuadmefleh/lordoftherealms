// The Church beyond your own faith (systems/churchDepth.js): what a long ban does
// (towns defect to a faithful neighbour, the player's vassals renounce their
// oaths, an AI realm raises an antipope, a personal ban shuts rites, weddings and
// the churchyard), the AI's heresy law, holy orders, relics with provenance,
// pilgrim roads, saints' days, the hearing on the square and a ruler's review.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { loadData } from './playtest/harness.js';
import { DataLoader } from '../core/dataLoader.js';
import { ChurchDepth } from '../systems/churchDepth.js';
import { Inquisition } from '../systems/inquisition.js';
import { HolyWars } from '../systems/holyWars.js';
import { LawCouncil } from '../systems/lawCouncil.js';
import { Laws } from '../systems/laws.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Devotion } from '../systems/devotion.js';
import { Kingship } from '../systems/kingship.js';
import { ProfaneCrimes } from '../systems/profaneCrimes.js';
import { Graveyards } from '../systems/graveyards.js';
import { TownWorld } from '../systems/townWorld.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Utils } from '../core/utils.js';

let base = null;

beforeAll(async () => {
    await loadData();
    base = JSON.parse(JSON.stringify(DataLoader._gamedata.churchDepth));
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

beforeEach(() => {
    DataLoader._gamedata.churchDepth = JSON.parse(JSON.stringify(base));
});

function realm(id, name, faithId, q, r, extra = {}) {
    return {
        id, name, isAlive: true, treasury: 5000, military: 400, population: 20000, capital: { q, r }, territory: [{ q, r }],
        wars: [], allies: [], relations: {}, laws: { heresy: 'church_courts' }, religion: { faithId, piety: 50, unity: 60, heresies: [], holySites: [] }, ...extra,
    };
}

function makeWorld(day = 1000) {
    const ks = [realm('k1', 'Valdor', 'solaris', 2, 2), realm('k2', 'Kharn', 'solaris', 8, 2)];
    const towns = [
        { name: 'Solhaven', type: 'city', q: 2, r: 2, kingdom: 'k1', population: 5000, economy: { gold: 6000 } },
        { name: 'Brookmere', type: 'town', q: 5, r: 2, kingdom: 'k1', population: 2000, economy: { gold: 2000 } },
        { name: 'Elmwick', type: 'town', q: 4, r: 4, kingdom: 'k1', population: 1800, economy: { gold: 1800 } },
        { name: 'Kharnhold', type: 'city', q: 8, r: 2, kingdom: 'k2', population: 3000, economy: { gold: 3000 } },
        { name: 'Ashby', type: 'town', q: 9, r: 4, kingdom: 'k2', population: 1500, economy: { gold: 1500 } },
    ];
    const tiles = new Map();
    for (const s of towns) { tiles.set(`${s.q},${s.r}`, { q: s.q, r: s.r, kingdom: s.kingdom, settlement: s }); }
    const world = {
        day, baseYear: 853, width: 40, height: 30, generationParams: { seed: 5150 }, events: [], kingdoms: ks, units: [],
        getKingdom: (id) => ks.find(k => k.id === id) || null,
        getTile: (q, r) => tiles.get(`${q},${r}`) || null,
        getSettlementViews: () => towns,
    };
    for (const s of towns) { Townsfolk.seed(s, world, { q: s.q, r: s.r }); SettlementMarket.ensure(s); }
    world.day = day + ((3 - (day % 7) + 7) % 7 || 7);
    HolyWars.processDay(world, null);
    world.day = day;
    return { world, ks, towns };
}

function makePlayer(extra = {}) {
    return { name: 'Aldo Harness', gold: 3000, q: 2, r: 2, health: 100, maxHealth: 100, karma: 0, reputation: {}, skills: {}, house: { name: 'House Harness', generation: 1, prestige: 0, rivals: {}, history: [] }, ...extra };
}

function ban(world, kid, since) {
    const see = HolyWars.see(world, 'solaris|orthodox');
    see.bans[kid] = { since, reason: 'defying the Church', head: 'Pontiff', penanceAt: since + 9999 };
    return see;
}

describe('the ban\'s weight', () => {
    it('a ruler long under the ban loses a town to a faithful neighbour (a real change of allegiance)', () => {
        const { world, ks, towns } = makeWorld();
        // the pontiff's own realm is k2; k1 is cast out for a year
        HolyWars.see(world, 'solaris|orthodox').kingdomId = 'k2';
        ban(world, 'k1', world.day - 400);
        DataLoader._gamedata.churchDepth.ban.defect.chance = 1;
        const out = { notices: [] };
        ChurchDepth._banWeek(world, null, world.day, out);
        const lost = towns.filter(s => s.name !== 'Solhaven' && s.kingdom === 'k2' && ['Brookmere', 'Elmwick'].includes(s.name));
        expect(lost.length).toBe(1);
        expect(towns.find(s => s.name === 'Solhaven').kingdom).toBe('k1');
        expect(ChurchDepth.state(world).log[0].text).toMatch(/throws in its lot with Kharn/);
    });

    it('does not defect before the ban is old, nor the capital, nor a realm left with too few towns', () => {
        const { world, towns } = makeWorld();
        ban(world, 'k1', world.day - 30);
        DataLoader._gamedata.churchDepth.ban.defect.chance = 1;
        ChurchDepth._banWeek(world, null, world.day, { notices: [] });
        expect(towns.filter(s => s.kingdom === 'k1').length).toBe(3);
        ban(world, 'k1', world.day - 900);
        towns.find(s => s.name === 'Elmwick').kingdom = 'k2';
        ChurchDepth._banWeek(world, null, world.day, { notices: [] });
        expect(towns.filter(s => s.kingdom === 'k1').length).toBe(2);
    });

    it('the player\'s own vassals renounce their oaths under the ban, and come back when it is lifted', () => {
        const { world, ks } = makeWorld();
        ks[0].crown = { playerRuled: true };
        const player = makePlayer({ throne: { ruling: { kingdomId: 'k1' } } });
        const court = Kingship.court(player);
        court.vassals.push({ id: 'v1', name: 'Odo', title: 'Baron', opinion: 0, favour: 0, grudge: 0, refusingUntil: 0, rebel: false }, { id: 'v2', name: 'Piers', title: 'Baron', opinion: 80, favour: 0, grudge: 0, refusingUntil: 0, rebel: false });
        const see = ban(world, 'k1', world.day - 200);
        DataLoader._gamedata.churchDepth.ban.vassals.chance = 1;
        DataLoader._gamedata.churchDepth.ban.defect.chance = 0;
        const out = { notices: [] };
        ChurchDepth._banWeek(world, player, world.day, out);
        const v1 = court.vassals.find(v => v.id === 'v1');
        const v2 = court.vassals.find(v => v.id === 'v2');
        expect(v1.renouncedDay).toBe(world.day);
        expect(v1.refusingUntil).toBeGreaterThan(world.day);
        expect(v1.grudge).toBeGreaterThan(0);
        expect(v2.renouncedDay == null).toBe(true);
        expect(out.notices.some(n => n.title === 'An Oath Renounced')).toBe(true);
        delete see.bans.k1;
        ChurchDepth._banWeek(world, player, world.day + 7, { notices: [] });
        expect(v1.renouncedDay).toBe(null);
        expect(v1.refusingUntil).toBeLessThanOrEqual(world.day + 7);
    });

    it('an AI realm under a long ban that cannot buy its way out raises an antipope: a new rite, a see of its own', () => {
        const { world, ks } = makeWorld();
        const see = ban(world, 'k1', world.day - 900);
        ks[0].treasury = 10;
        DataLoader._gamedata.churchDepth.ban.antipope.chance = 1;
        DataLoader._gamedata.churchDepth.ban.defect.chance = 0;
        ChurchDepth._banWeek(world, null, world.day, { notices: [] });
        expect(ks[0].religion.rite).toBe('antipapal');
        expect(see.bans.k1).toBeUndefined();
        expect(ChurchDepth.state(world).antipopes.length).toBe(1);
        while (world.day % 7 !== 3) world.day++;
        HolyWars.processDay(world, null);
        expect(HolyWars.state(world).sees['solaris|antipapal']).toBeTruthy();
    });

    it('a realm that can pay the price does not raise an antipope', () => {
        const { world, ks } = makeWorld();
        ban(world, 'k1', world.day - 900);
        ks[0].treasury = 90000;
        DataLoader._gamedata.churchDepth.ban.antipope.chance = 1;
        DataLoader._gamedata.churchDepth.ban.defect.chance = 0;
        ChurchDepth._banWeek(world, null, world.day, { notices: [] });
        expect(ks[0].religion.rite).toBeUndefined();
    });

    it('a personal ban shuts the temple\'s rites, the churchyard and the wedding to the player', () => {
        const { world, towns } = makeWorld();
        const player = makePlayer();
        const see = HolyWars.see(world, 'solaris|orthodox');
        see.bans.player = { since: world.day, reason: 'x', head: 'Pontiff', penanceAt: world.day + 999 };
        expect(ChurchDepth.syncShut(world, player)).toEqual(['solaris']);
        // rites: a prayer at the temple of that faith brings nothing
        const c = Devotion._compute(player, world, { kind: 'pray', place: 'temple', faithId: 'solaris', tile: null }, false);
        expect(c.mult).toBe(0);
        expect(c.notes.join(' ')).toMatch(/ban of this faith/);
        const field = Devotion._compute(player, world, { kind: 'pray', place: 'field', faithId: 'solaris', tile: null }, false);
        expect(field.mult).toBeGreaterThan(0);
        // the churchyard
        const s = towns[0];
        Graveyards.ensure(world, s);
        const q = Graveyards.kinQuote(player, world, s, 'town', 'wooden_cross');
        expect(q.ok).toBe(false);
        expect(q.reason).toMatch(/under the ban/);
        // lifted: the flag goes
        delete see.bans.player;
        expect(ChurchDepth.syncShut(world, player)).toEqual([]);
        expect(player.churchShut).toBeUndefined();
    });
});

describe('the AI\'s heresy law', () => {
    function setup(piety, strength, law) {
        const { world, ks } = makeWorld(2000);
        world.day = 2002;
        ks[1].laws.heresy = law;
        ks[1].religion.piety = piety;
        ks[1].religion.heresies = strength ? [{ id: 'h', name: 'Dualism', strength }] : [];
        return { world, k: ks[1] };
    }

    it('a surging heresy brings the Holy Office once it has stood', () => {
        const { world, k } = setup(60, 45, 'church_courts');
        let changed = null;
        for (let i = 0; i < 40 && !changed; i++) {
            world.day += 7;
            changed = LawCouncil.processDay(world, null).changes.find(c => c.law === 'heresy');
        }
        expect(changed).toBeTruthy();
        expect(changed.to).toBe('holy_office');
        expect(Laws.value(world, k.id, 'heresy')).toBe('holy_office');
        expect(LawCouncil.news(world).some(n => n.kind === 'law_heresy_holy_office')).toBe(true);
    });

    it('a faithless court with no heresy to speak of turns to tolerance', () => {
        const { world, k } = setup(10, 0, 'church_courts');
        let changed = null;
        for (let i = 0; i < 40 && !changed; i++) {
            world.day += 7;
            changed = LawCouncil.processDay(world, null).changes.find(c => c.law === 'heresy');
        }
        expect(changed && changed.to).toBe('tolerance');
        expect(Laws.value(world, k.id, 'heresy')).toBe('tolerance');
    });

    it('the Holy Office relents once the heresy is long gone; a devout, quiet realm keeps its law', () => {
        const a = setup(60, 0, 'holy_office');
        let ch = null;
        for (let i = 0; i < 40 && !ch; i++) { a.world.day += 7; ch = LawCouncil.processDay(a.world, null).changes.find(c => c.law === 'heresy'); }
        expect(ch && ch.to).toBe('church_courts');
        const b = setup(60, 0, 'church_courts');
        for (let i = 0; i < 40; i++) { b.world.day += 7; LawCouncil.processDay(b.world, null); }
        expect(Laws.value(b.world, 'k2', 'heresy')).toBe('church_courts');
    });
});

describe('holy orders', () => {
    it('a realm with enough towns founds houses that tithe the town, keep the brothers in its market and pay the see', () => {
        const { world, ks, towns } = makeWorld();
        DataLoader._gamedata.churchDepth.orders.foundChance = 1;
        world.day = 1005; // a founding week
        const out = { notices: [] };
        ChurchDepth._ordersWeek(world, null, world.day, out);
        const orders = ChurchDepth.state(world).orders;
        expect(orders.length).toBeGreaterThan(0);
        const o = orders[0];
        expect(o.name).toMatch(/of St /);
        expect(o.brothers).toBeGreaterThan(0);
        expect(ChurchDepth.orderAt(world, o.q, o.r)).toBe(o);
        // a tithe: coin drawn from the town and shared out, the sum never minted
        const see = HolyWars.see(world, 'solaris|orthodox');
        const total = () => towns.reduce((a, s) => a + s.economy.gold, 0) + see.coffers;
        const before = total();
        for (let i = 0; i < 6; i++) ChurchDepth._ordersWeek(world, null, world.day += 7, out);
        expect(total()).toBeLessThanOrEqual(before + 1e-6);
        expect(total()).toBeGreaterThan(before - 5000);
        expect(o.tithed).toBeGreaterThan(0);
        void ks;
    });

    it('its scriptorium copies a book; the town\'s shelves rise a tier; a copy can be bought; travellers are sheltered', () => {
        const { world, towns } = makeWorld();
        DataLoader._gamedata.churchDepth.orders.foundChance = 1;
        DataLoader._gamedata.churchDepth.orders.copyWeeks = 2;
        ChurchDepth._ordersWeek(world, null, world.day, { notices: [] });
        const o = ChurchDepth.state(world).orders[0];
        for (let i = 0; i < 40 && !o.lastCopy; i++) ChurchDepth._ordersWeek(world, null, world.day += 7, { notices: [] });
        expect(o.copies).toBeGreaterThan(0);
        const player = makePlayer({ q: o.q, r: o.r, reading: { current: null, progress: {}, finished: [], today: { day: -1, n: 0 } } });
        const bought = ChurchDepth.buyCopy(player, world, o.id);
        expect(bought.ok).toBe(true);
        expect(player.reading.current).toBeTruthy();
        // shelter: a bed for a night, at most three a month
        const first = ChurchDepth.shelter(player, world, o.id);
        expect(first.ok).toBe(true);
        expect(player.lodging.kind).toBe('monastery');
        player.lodging = null;
        for (let i = 0; i < 2; i++) { expect(ChurchDepth.shelter(player, world, o.id).ok).toBe(true); player.lodging = null; }
        expect(ChurchDepth.shelter(player, world, o.id).ok).toBe(false);
        void towns;
    });

    it('a ban on you closes the porter\'s door', () => {
        const { world } = makeWorld();
        DataLoader._gamedata.churchDepth.orders.foundChance = 1;
        ChurchDepth._ordersWeek(world, null, world.day, { notices: [] });
        const o = ChurchDepth.state(world).orders[0];
        const player = makePlayer({ q: o.q, r: o.r, churchShut: ['solaris'] });
        expect(ChurchDepth.shelter(player, world, o.id).ok).toBe(false);
    });
});

describe('relics', () => {
    function withShrine() {
        const { world, towns } = makeWorld();
        const st = ChurchDepth.state(world);
        st.sites = [{ q: 2, r: 2, name: 'The Sunstone', faithId: 'solaris' }, { q: 5, r: 2, name: 'The Well', faithId: 'solaris' }, { q: 8, r: 2, name: 'The Oak', faithId: 'solaris' }];
        ChurchDepth._relicsInit(world);
        return { world, towns, st };
    }

    it('each shrine keeps a relic with a provenance trail', () => {
        const { st } = withShrine();
        expect(st.relics.length).toBe(3);
        expect(st.relics[0].provenance.length).toBeGreaterThan(0);
        expect(st.relics[0].name).toMatch(/St /);
    });

    it('kneeling before a relic gives standing and karma, once a month; a ban shuts the reliquary', () => {
        const { world } = withShrine();
        const rel = ChurchDepth.relicsAt(world, 2, 2)[0];
        const player = makePlayer({ devotion: { standing: {}, vows: [], pilgrimages: {}, statGains: {}, stats: {} } });
        player.devotion = undefined;
        const r = ChurchDepth.venerate(player, world, rel.id);
        expect(r.ok).toBe(true);
        expect(r.karma).toBeGreaterThanOrEqual(0);
        expect(ChurchDepth.venerate(player, world, rel.id).ok).toBe(false);
        const banned = makePlayer({ churchShut: ['solaris'] });
        expect(ChurchDepth.venerate(banned, world, rel.id).ok).toBe(false);
    });

    it('stealing a relic puts it in your packs, hot, with a provenance and the see\'s grievance; getting caught fines you', () => {
        const { world } = withShrine();
        const rel = ChurchDepth.relicsAt(world, 2, 2)[0];
        const player = makePlayer();
        const seeBefore = JSON.stringify(HolyWars.state(world).sees['solaris|orthodox'].grievance);
        // (a clean getaway: the lock-up odds forced low)
        vi.spyOn(Utils, 'random').mockReturnValue(0.999);
        const res = ChurchDepth.steal(player, world, rel.id);
        Utils.random.mockRestore();
        expect(res.ok).toBe(true);
        const carried = ProfaneCrimes.relics(player)[0];
        expect(carried.hot).toBe(true);
        expect(carried.provenance.some(p => /Stolen/.test(p.text))).toBe(true);
        expect(rel.holder.t).toBe('lost');
        expect(ChurchDepth.relicsAt(world, 2, 2).length).toBe(0);
        expect(JSON.stringify(HolyWars.state(world).sees['solaris|orthodox'].grievance)).not.toBe(seeBefore);
        // a stolen relic of that faith may not be shown in its temple
        expect(ChurchDepth.venerateCarried(player, world, carried.id).ok).toBe(false);
    });

    it('caught lifting a relic: fined, the relic stays', () => {
        const { world } = withShrine();
        const rel = ChurchDepth.relicsAt(world, 2, 2)[0];
        const player = makePlayer();
        vi.spyOn(Utils, 'random').mockReturnValue(0);
        const res = ChurchDepth.steal(player, world, rel.id);
        Utils.random.mockRestore();
        expect(res.caught).toBe(true);
        expect(player.gold).toBeLessThan(3000);
        expect(rel.holder.t).toBe('shrine');
    });

    it('a house sells a lesser relic: coin to the town, the relic carried with its trail', () => {
        const { world, towns } = makeWorld();
        DataLoader._gamedata.churchDepth.orders.foundChance = 1;
        ChurchDepth._ordersWeek(world, null, world.day, { notices: [] });
        const o = ChurchDepth.state(world).orders[0];
        const rel = ChurchDepth.state(world).relics.find(r => r.holder.t === 'order');
        rel.worth = 3;
        ChurchDepth._forSaleWeek(world, 0);
        rel.forSale = true;
        const player = makePlayer({ q: o.q, r: o.r });
        const town = towns.find(s => s.q === o.q && s.r === o.r);
        const gold0 = town.economy.gold;
        const res = ChurchDepth.buy(player, world, rel.id);
        expect(res.ok).toBe(true);
        expect(town.economy.gold).toBeCloseTo(gold0 + res.price, 5);
        expect(player.gold).toBe(3000 - res.price);
        expect(ProfaneCrimes.relics(player)[0].provenance.length).toBeGreaterThan(0);
        expect(ChurchDepth.venerateCarried(player, world, ProfaneCrimes.relics(player)[0].id).ok).toBe(true);
    });
});

describe('pilgrim roads and saints\' days', () => {
    it('shrines chain into routes; every stop walked pays out the road', () => {
        const { world } = makeWorld();
        const st = ChurchDepth.state(world);
        st.sites = [{ q: 2, r: 2, name: 'A', faithId: 'solaris' }, { q: 5, r: 2, name: 'B', faithId: 'solaris' }, { q: 8, r: 2, name: 'C', faithId: 'solaris' }];
        const routes = ChurchDepth.routes(world);
        expect(routes.length).toBe(1);
        expect(routes[0].stops.length).toBe(3);
        const player = makePlayer();
        expect(ChurchDepth.onVisit(player, world, 2, 2)).toEqual([]);
        expect(ChurchDepth.onVisit(player, world, 5, 2)).toEqual([]);
        const k0 = player.karma;
        const done = ChurchDepth.onVisit(player, world, 8, 2);
        expect(done.length).toBe(1);
        expect(player.karma).toBeGreaterThan(k0);
        expect(ChurchDepth.routeProgress(player, world)[0].done).not.toBe(null);
        // not again
        expect(ChurchDepth.onVisit(player, world, 8, 2)).toEqual([]);
    });

    it('a faith keeps its feast days; the town of that faith keeps the feast, with a procession and alms from its purse', () => {
        const { world, towns } = makeWorld();
        const feasts = ChurchDepth.feastsOf(world, 'solaris');
        expect(feasts.length).toBe(4);
        DataLoader._gamedata.churchDepth.orders.foundChance = 1;
        ChurchDepth._ordersWeek(world, null, world.day, { notices: [] });
        const o = ChurchDepth.state(world).orders[0];
        const f = feasts[0];
        const day = Math.floor(world.day / 120) * 120 + 120 + f.day;
        const feast = ChurchDepth.feastAt(world, o.q, o.r, day);
        expect(feast).toBeTruthy();
        expect(feast.saint).toBe(f.saint);
        const off = [1, 2, 3, 4, 5, 6, 7].map(n => day + n).find(d => !feasts.some(x => x.day === d % 120));
        expect(ChurchDepth.feastAt(world, o.q, o.r, off)).toBe(null);
        world.day = day;
        const town = towns.find(s => s.q === o.q && s.r === o.r);
        const gold0 = town.economy.gold;
        ChurchDepth._feastDay(world, day);
        expect(town.economy.gold).toBeLessThanOrEqual(gold0);
        // the town world shows it
        const v = TownWorld.view(world, makePlayer(), town, day);
        expect(v.feast && v.feast.saint).toBe(f.saint);
        expect(ChurchDepth.nextFeast(world, 'solaris', day + 1).in).toBeGreaterThan(0);
    });

    it('folk say a fearful line under an inquisitor, and a feast one on the saint\'s day', () => {
        const { world, towns } = makeWorld();
        const s = towns[0];
        s.inquisition = { fear: 60, hearings: 1, informers: 2 };
        const d = ChurchDepth.dreadLine(world, s, 'seed1', makePlayer());
        expect(d).toBeTruthy();
        expect(d.text.length).toBeGreaterThan(10);
        s.inquisition = null;
        expect(ChurchDepth.dreadLine(world, s, 'seed1', makePlayer())).toBe(null);
        const banned = makePlayer({ churchShut: ['solaris'] });
        let got = null;
        for (let i = 0; i < 20 && !got; i++) got = ChurchDepth.dreadLine(world, s, `x${i}`, banned);
        expect(got && got.text).toMatch(/ban|priest/i);
    });
});

describe('the hearing on the square', () => {
    function hearing() {
        const { world, ks, towns } = makeWorld();
        DataLoader._gamedata.inquisition.hearing.tryChance = 1;
        DataLoader._gamedata.inquisition.hearing.base = 0.9;
        const see = HolyWars.see(world, 'solaris|orthodox');
        see.coffers = 500;
        ks[0].laws.heresy = 'church_courts';
        const inq = Inquisition.commission(world, see, ks[0]);
        inq.phase = 'hearing';
        inq.q = 2; inq.r = 2; inq.town = 'Solhaven'; inq.hearingEnd = world.day + 10;
        return { world, ks, towns, inq, see };
    }

    it('each trial leaves a docket the street map shows: the accused, the verdict', () => {
        const { world, inq, towns } = hearing();
        for (let i = 0; i < 6 && !inq.docket; i++) { world.day++; Inquisition.processDay(world, null); }
        expect(inq.docket).toBeTruthy();
        expect(inq.docket.who.length).toBeGreaterThan(2);
        const h = TownWorld.hearing(world, towns[0]);
        expect(h.docket.who).toBe(inq.docket.who);
        const v = TownWorld.view(world, makePlayer(), towns[0], world.day);
        expect(v.inquisition.docket).toBeTruthy();
    });

    it('the ruler of the town may overrule a verdict: the coin comes back out of the see\'s chest and the cell is lifted', () => {
        const { world, ks, inq, see, towns } = hearing();
        ks[0].crown = { playerRuled: true };
        const player = makePlayer({ throne: { ruling: { kingdomId: 'k1' } } });
        // a seizure on record
        const s = towns[0];
        const p = Townsfolk.residents(s.folk).find(x => Townsfolk.age(x, world.day) >= 16);
        p.purse = 0;
        p.jailedUntil = world.day + 60;
        see.coffers = 300;
        inq.docket = { n: 1, day: world.day, who: Townsfolk.name(p), pid: p.id, verdict: 'seized', coin: 120, exec: null, charge: 'Dualism' };
        const choices = Inquisition.reviewChoices(player, world, inq);
        expect(choices.map(c => c.id)).toEqual(['acquit', 'penance', 'fine']);
        const res = Inquisition.review(player, world, inq.id, 'acquit');
        expect(res.ok).toBe(true);
        expect(p.purse).toBe(120);
        expect(see.coffers).toBe(180);
        expect(p.jailedUntil).toBe(null);
        expect(inq.docket.verdict).toBe('acquitted');
        // not twice
        expect(Inquisition.review(player, world, inq.id, 'acquit').ok).toBe(false);
    });

    it('anyone else has no say; a fine goes to the crown\'s chest, not the see\'s', () => {
        const { world, ks, inq, see, towns } = hearing();
        const stranger = makePlayer();
        const s = towns[0];
        const p = Townsfolk.residents(s.folk).find(x => Townsfolk.age(x, world.day) >= 16);
        p.purse = 400;
        inq.docket = { n: 2, day: world.day, who: Townsfolk.name(p), pid: p.id, verdict: 'seized', coin: 100, exec: null };
        expect(Inquisition.reviewChoices(stranger, world, inq)).toEqual([]);
        ks[0].crown = { playerRuled: true };
        const ruler = makePlayer({ throne: { ruling: { kingdomId: 'k1' } } });
        see.coffers = 300;
        const t0 = ks[0].treasury;
        const res = Inquisition.review(ruler, world, inq.id, 'fine');
        expect(res.ok).toBe(true);
        expect(ks[0].treasury).toBeGreaterThan(t0);
    });
});
