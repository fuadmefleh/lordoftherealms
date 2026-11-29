/**
 * Real people, round two: army recruits, the Meet People list, a founded
 * village's settlers, an heir's friends of the years away, lieutenants,
 * petitioners, cellmates, informants, price correspondents and the townsfolk
 * who leave for (or come from) another town are named people of real rosters
 * (systems/townsfolk.js), moved for real, paid into their own purses.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Townsfolk } from '../systems/townsfolk.js';
import { Relationships } from '../systems/relationships.js';
import { PlayerMilitary } from '../player/playerMilitary.js';
import { Founding } from '../systems/founding.js';
import { VillageFounding } from '../world/villageFounding.js';
import { HeirPaths } from '../systems/heirPaths.js';
import { Generalship } from '../player/generalship.js';
import { Petitions } from '../systems/petitions.js';
import { Prison } from '../player/prison.js';
import { Tavern } from '../player/tavern/index.js';
import { PriceNews } from '../systems/priceNews.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { loadData, newGame } from './playtest/harness.js';

let G = null;

beforeAll(async () => {
    await loadData();
    G = newGame(23, { terrainGen: 3 });
}, 120000);
beforeEach(() => {
    Relationships._npcs = [];
});

/** Towns of the given kinds, biggest first. */
function towns(world, types = ['capital', 'city', 'town']) {
    const views = world.getSettlementViews().filter(v => v && types.includes(v.type));
    views.sort((a, b) => (b.population || 0) - (a.population || 0) || a.q - b.q);
    return views.map(v => world.getTile(v.q, v.r));
}

function seeded(world, tile) {
    if (!tile.settlement.folk) Townsfolk.seed(tile.settlement, world, { q: tile.q, r: tile.r });
    return tile.settlement.folk;
}

function personOf(world, ref) {
    const t = world.getTile(ref.q, ref.r);
    return Townsfolk.get(t.settlement.folk, ref.id);
}

describe('army recruits come out of the town', () => {
    it('takes heads and young men off the roster, caps per town per period, and sends deserters home', () => {
        const { world, player } = G;
        const [tile, other] = towns(world);
        const s = tile.settlement;
        const folk = seeded(world, tile);
        player.q = tile.q; player.r = tile.r;
        player.gold = 1e6;
        player.army = [];
        delete s.levy;
        const pop0 = s.population;
        const res = PlayerMilitary.recruitUnit(player, 'militia', s, { world, buyArms: false });
        expect(res.success).toBe(true);
        expect(s.population).toBe(pop0 - res.men);
        const unit = player.army[player.army.length - 1];
        expect(unit.levy && unit.levy.men).toBe(res.men);
        expect(s.levy.n).toBe(1);
        // (another town's count is its own)
        expect(PlayerMilitary.levyLeft(other.settlement, world.day)).toBe(PlayerMilitary.levyCap(other.settlement));
        // the roster names its share (men x residents / people, the fraction carried over): nearly due
        folk.levyDebt = 0.99;
        let named = unit.levy.folk.slice();
        for (let i = 0; i < 30 && !named.length; i++) {
            const r = PlayerMilitary.recruitUnit(player, 'militia', s, { world, buyArms: false });
            if (!r.success) break;
            named = r.folk;
        }
        expect(named.length).toBeGreaterThan(0);
        const soldier = Townsfolk.get(folk, named[0]);
        expect(soldier.away && soldier.away.army).toBeTruthy();
        expect(Townsfolk.isHere(soldier)).toBe(false);
        // the cap: one town gives so many a period
        const left = PlayerMilitary.levyLeft(s, world.day);
        expect(left).toBe(Math.max(0, PlayerMilitary.levyCap(s) - s.levy.n));
        // deserting (or let go): the men walk home
        const u = player.army.find(x => x.levy && x.levy.folk.includes(soldier.id));
        const popBefore = s.population;
        PlayerMilitary.releaseLevy(player, world, u, 'home');
        player.army = player.army.filter(x => x !== u);
        expect(s.population).toBe(popBefore + u.levy.men);
        expect(Townsfolk.isHere(soldier)).toBe(true);
    });

    it('counts a company lost by another road among the dead (weekly sweep)', () => {
        const { world, player } = G;
        const tile = towns(world)[1];
        const s = tile.settlement;
        const folk = seeded(world, tile);
        player.gold = 1e6;
        player.army = [];
        delete s.levy;
        folk.levyDebt = 5; // (the next company names people at once)
        const r = PlayerMilitary.recruitUnit(player, 'soldier', s, { world, buyArms: false });
        expect(r.success).toBe(true);
        expect(r.folk.length).toBeGreaterThan(0);
        const pop = s.population;
        player.army = []; // (destroyed in some battle)
        const day0 = world.day;
        world.day = Math.ceil((day0 + 1) / 7) * 7;
        PlayerMilitary.sweepLevies(player, world);
        world.day = day0;
        const p = Townsfolk.get(folk, r.folk[0]);
        expect(p.died).not.toBe(null);
        expect(s.population).toBe(pop);
        expect(s.levy.out.length).toBe(0);
    });
});

describe('Meet People draws real residents', () => {
    it('seeds the town and shows its own people, not invented ones', () => {
        const { world, player } = G;
        const tile = towns(world, ['town', 'village']).find(t => !t.settlement.folk) || towns(world, ['town', 'village'])[0];
        // a stale invented face from an old visit, never met
        const stale = Relationships.generateNPC({ ...tile.settlement, q: tile.q, r: tile.r }, world);
        const npcs = Relationships.getNPCsAtSettlement(tile, world, player);
        expect(tile.settlement.folk).toBeTruthy();
        expect(npcs.length).toBeGreaterThan(0);
        expect(npcs.includes(stale)).toBe(false);
        for (const n of npcs) expect(n.folkUid).toMatch(new RegExp(`^${tile.q},${tile.r}#\\d+$`));
    });
});

describe('a founded village is made of its settlers', () => {
    it('moves whole households of the source roster into the new village', () => {
        const { world, player } = G;
        const tile = towns(world)[0];
        const folk = seeded(world, tile);
        const res0 = Townsfolk.residents(folk).length;
        const got = Founding._settlerFolk(world, tile, 30);
        expect(got && got.ids.length).toBeGreaterThan(0);
        const unit = { targetQ: tile.q + 3, targetR: tile.r, name: 'Settlers', expedition: {} };
        Founding._markSettlers(world, tile, got, unit);
        expect(Townsfolk.residents(folk).length).toBe(res0 - got.ids.length);
        // the village (as found() leaves it) reckons its roster from them
        const village = { name: 'Newfield', type: 'village', population: 30, settlers: { ...unit.expedition.folk, d: world.day } };
        const vf = Townsfolk.seed(village, world, { q: tile.q + 3, r: tile.r });
        expect(vf.people.length).toBe(got.ids.length);
        expect(village.settlers).toBeUndefined();
        for (const id of got.ids) {
            const old = Townsfolk.get(folk, id);
            expect(old.away && old.away.mig).toBeTruthy();
        }
        const names = got.ids.map(id => Townsfolk.name(Townsfolk.get(folk, id))).sort();
        expect(vf.people.map(p => Townsfolk.name(p)).sort()).toEqual(names);
    });

    it('offers nearby towns as sources, with word sent ahead', () => {
        const { world, player } = G;
        const tile = towns(world)[0];
        // stand in open country near a town
        player.q = tile.q + 2; player.r = tile.r;
        const list = Founding.sources(player, world);
        expect(list.length).toBeGreaterThan(0);
        const far = list.find(x => x.far);
        if (far && far.ok) expect(far.terms).toMatch(/Word must go/);
        expect(VillageFounding.cfg().farHexes).toBeGreaterThan(0);
    });
});

describe('an heir\'s friends of the years away are townsfolk', () => {
    it('draws contacts from the host town\'s roster', () => {
        const { world, player } = G;
        const tile = towns(world)[0];
        seeded(world, tile);
        const child = { id: 'c1', firstName: 'Ada', gender: 'female', age: 20, charisma: 5 };
        const def = { name: 'Fostered', contacts: [{ role: 'host', label: 'the household', occupation: 'noble', age: [25, 60] }] };
        const v = { kingdomId: tile.settlement.kingdom, q: tile.q, r: tile.r, key: 'abroad' };
        const made = HeirPaths._drawContacts(player, world, child, def, v);
        expect(made.length).toBe(1);
        expect(made[0].folkUid).toMatch(new RegExp(`^${tile.q},${tile.r}#\\d+$`));
        const p = Relationships.folkPerson(world, made[0].folkUid).p;
        expect(made[0].name).toBe(Townsfolk.name(p));
    });
});

describe('lieutenants, petitioners, cellmates', () => {
    it('raises a lieutenant from the realm\'s townsfolk, home again when dismissed', () => {
        const { world } = G;
        const tile = towns(world).find(t => t.settlement.kingdom != null);
        seeded(world, tile);
        const k = world.getKingdom(tile.settlement.kingdom);
        const c = { ltSeq: 0, lieutenants: [] };
        const lt = Generalship._makeLieutenant(c, k, world);
        expect(lt.folk).toBeTruthy();
        const p = personOf(world, lt.folk);
        expect(lt.name).toBe(Townsfolk.name(p));
        expect(p.away && p.away.lt).toBe(lt.id);
        Generalship._ltRelease(world, lt, 'home');
        expect(Townsfolk.isHere(p)).toBe(true);
    });

    it('puts real residents\' names to a petition', () => {
        const { world } = G;
        const tile = towns(world)[0];
        seeded(world, tile);
        const out = Petitions._realNames(world, tile.settlement, { q: tile.q, r: tile.r });
        expect(out.name).toBeTruthy();
        expect(out.pid).toMatch(new RegExp(`^${tile.q},${tile.r}#\\d+$`));
        expect(out.name).toBe(Townsfolk.name(Relationships.folkPerson(world, out.pid).p));
    });

    it('fills the cells with the town\'s own, held for the stay', () => {
        const { world, player } = G;
        const tile = towns(world)[0];
        const folk = seeded(world, tile);
        // someone the watch holds already
        const thief = Townsfolk.residents(folk).find(p => Townsfolk.age(p, world.day) >= 20 && p.role !== 'noble' && p.role !== 'priest');
        thief.jailedUntil = world.day + 5;
        player.q = tile.q; player.r = tile.r;
        player.jailState = { settlement: tile.settlement.name, offense: 'theft', offenseNumber: 1, totalDays: 10, daysRemaining: 10 };
        const pr = Prison.state(player, world);
        const bound = pr.cellmates.filter(m => m.folk);
        expect(bound.length).toBeGreaterThan(0);
        expect(bound[0].folk.id).toBe(thief.id);
        expect(bound[0].name).toBe(Townsfolk.name(thief));
        expect(thief.jailedUntil).toBeGreaterThanOrEqual(world.day + 10);
        player.jailState = null;
    });
});

describe('informants and correspondents are paid in their own purses', () => {
    it('hires a named informant, pays them, lets them go, and stops paying for a lost town', () => {
        const { world, player } = G;
        const tile = towns(world)[0];
        seeded(world, tile);
        player.q = tile.q; player.r = tile.r;
        player.gold = 10000;
        player.intel = { rumors: [], informants: [] };
        Tavern._hireInformant(player, tile, world);
        const inf = player.intel.informants[0];
        expect(inf.folk).toBeTruthy();
        const p = personOf(world, inf.folk);
        expect(inf.name).toBe(Townsfolk.name(p));
        const purse = p.purse;
        const gold = player.gold;
        Tavern.processInformants(player, world);
        expect(player.gold).toBeCloseTo(gold - inf.upkeep, 2);
        expect(p.purse).toBeCloseTo(purse + inf.upkeep, 2);
        expect(Tavern.dismissInformant(player, world, 0).success).toBe(true);
        expect(player.intel.informants.length).toBe(0);
        // an informant whose town is gone costs nothing
        player.intel.informants.push({ q: -50, r: -50, settlementName: 'Nowhere', upkeep: 10, hiredDay: 0 });
        const g2 = player.gold;
        const out = Tavern.processInformants(player, world);
        expect(player.gold).toBe(g2);
        expect(out.lostInformants).toBe(1);
    });

    it('a correspondent is a lettered townsperson, the wage in their purse', () => {
        const { world, player } = G;
        const tile = towns(world)[0];
        seeded(world, tile);
        SettlementMarket.ensure(tile.settlement);
        player.q = tile.q; player.r = tile.r;
        player.gold = 10000;
        player.priceLetters = null;
        const res = PriceNews.hireCorrespondent(player, world, 7);
        expect(res.success).toBe(true);
        const c = PriceNews.correspondents(player)[0];
        expect(c.folk).toBeTruthy();
        const p = personOf(world, c.folk);
        expect(res.text).toContain(Townsfolk.name(p));
        Townsfolk.purse(tile.settlement.folk, p, world);
        const purse = p.purse;
        c.nextDay = world.day;
        PriceNews._correspondents(world, player, { notices: [], letters: [] });
        expect(p.purse).toBeCloseTo(purse + PriceNews.wage(tile.settlement.type), 2);
    });
});

describe('townsfolk who leave go somewhere', () => {
    it('moves a leaver to the destination town (its roster when next walked), the coin ahead into its purse', () => {
        const { world } = G;
        const [a, b] = towns(world);
        const fa = seeded(world, a);
        const fb = seeded(world, b);
        const p = Townsfolk.residents(fa).find(x => Townsfolk.age(x, world.day) >= 18 && x.spouse == null && x.role !== 'noble');
        p.purse = 7;
        const gold = b.settlement.economy.gold;
        const n0 = fb.people.length;
        expect(Townsfolk._queueTo(world, a.settlement, fa, [p], b.settlement, 'left', world.day)).toBe(true);
        expect(p.away && p.away.mig).toBeTruthy();
        expect(p.purse).toBe(0);
        expect(b.settlement.economy.gold).toBeCloseTo(gold + 7, 2);
        expect(fb.people.length).toBe(n0);
        expect(Townsfolk._takeInbox(world, b.settlement, fb, world.day)).toBe(1);
        const np = fb.people[fb.people.length - 1];
        expect(Townsfolk.name(np)).toBe(Townsfolk.name(p));
        expect(p.away.nid).toBe(np.id);
    });
});
