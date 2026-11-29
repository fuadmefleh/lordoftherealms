// Nobles, consorts, advisors, vassals and pretenders come from real people
// (world/characters/gentry.js): a court draws on its own blood, the younger
// royals of other courts and the townsfolk of its towns, and only invents
// someone (logged in Characters.invented) when the world has no one. Those
// who leave a court go somewhere real; the famine dole buys only grain that
// exists and gives back no dead.
import { describe, it, expect, beforeAll } from 'vitest';
import { Utils } from '../core/utils.js';
import { Characters } from '../world/characters.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Economy } from '../world/economy.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Throne } from '../systems/throne.js';
import { Kingship } from '../systems/kingship.js';
import { Betrothals } from '../systems/betrothals.js';
import { CrownSuccession } from '../systems/crownSuccession.js';
import { Upbringing } from '../systems/upbringing.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
});

function capitalOf(world, k) {
    const t = world.getTile(k.capital.q, k.capital.r);
    return t.settlement;
}

/** A realm with a reckoned capital roster. */
function realmWithRoster(seed = 21) {
    const game = newGame(seed);
    const { world } = game;
    const k = world.kingdoms.find(x => x.isAlive && x.characterData && x.capital);
    const s = capitalOf(world, k);
    Townsfolk.seed(s, world, { q: k.capital.q, r: k.capital.r });
    return { ...game, k, s };
}

/** A grown townsperson of `role` on the roster (made so if none). */
function oneOf(world, s, role, extra = {}) {
    const day = world.day;
    let p = s.folk.people.find(x => x.died == null && !x.away && (x.role === role) && Townsfolk.age(x, day) >= 25 && Townsfolk.age(x, day) <= 50);
    if (!p) {
        p = s.folk.people.find(x => x.died == null && !x.away && x.role !== 'child' && Townsfolk.age(x, day) >= 25 && Townsfolk.age(x, day) <= 50);
        p.role = role;
    }
    Object.assign(p, extra);
    return p;
}

describe('a court draws on real people', () => {
    it('a failed line: a townsperson of the dynasty\'s own name takes the throne, and leaves their roster for the court', () => {
        const { world, k, s } = realmWithRoster();
        const d = k.characterData;
        const dyn = d.dynasty.name;
        // No living children, no consort: the line has failed
        for (const c of d.children || []) c.isAlive = false;
        d.spouse = null;
        for (const o of world.kingdoms) if (o !== k && o.characterData) o.characterData.children = [];
        oneOf(world, s, 'villager', { last: dyn, spouse: null });
        // (a noble of another name stands lower than one of the blood)
        oneOf(world, s, 'noble');
        const before = Characters.invented.length;
        const res = Characters.handleSuccession(k, world);
        expect(res.successionType).toBe('distant_relative');
        expect(res.heir.dynasty).toBe(dyn);
        expect(res.heir.folk).toMatchObject({ q: s.folk.q, r: s.folk.r });
        const cousin = s.folk.people.find(p => p.id === res.heir.folk.pid);
        expect(res.heir.firstName).toBe(cousin.first);
        expect(cousin.last).toBe(dyn);
        expect(cousin.away && cousin.away.court).toBe(k.id);
        expect(Characters.invented.length).toBe(before);
        expect(d.ruler).toBe(res.heir);
    });

    it('an unwed heir\'s consort is a real person — a younger royal abroad moves to this court', () => {
        const { world, k } = realmWithRoster(22);
        const d = k.characterData;
        const other = world.kingdoms.find(o => o !== k && o.isAlive && o.characterData && o.characterData.ruler);
        k.wars = (k.wars || []).filter(id => id !== other.id);
        k.relations[other.id] = 50;
        const heir = d.ruler;
        heir.spouseId = null;
        heir.age = 30;
        heir.gender = 'male';
        // A younger daughter of the other court, not its heir
        const od = other.characterData;
        const eldest = { ...Characters.generateCharacter({ culture: other.culture, gender: 'male', age: 34 }), parentId: od.ruler.id };
        const younger = { ...Characters.generateCharacter({ culture: other.culture, gender: 'female', age: 29 }), parentId: od.ruler.id };
        od.children = [eldest, younger];
        d.spouse = null;
        const before = Characters.invented.length;
        const cand = Characters.gentryCandidates(world, k, { purpose: 'consort', gender: 'female', unwed: true, notKin: true, minAge: 22, maxAge: 38, near: 30, sources: ['abroad', 'folk'] });
        expect(cand[0].kind).toBe('abroad');
        expect(cand[0].char).toBe(younger);
        const got = Characters.gentry(world, k, { purpose: 'consort', gender: 'female', unwed: true, notKin: true, minAge: 22, maxAge: 38, near: 30, sources: ['abroad', 'folk'] });
        expect(got).toBe(younger);
        expect(od.children).not.toContain(younger);
        expect(od.children).toContain(eldest); // (the heir of that court stays)
        expect(younger.cameFrom.kingdomId).toBe(other.id);
        expect(Characters.invented.length).toBe(before);
    });

    it('a deserting advisor goes home to their town; the post goes to a townsperson of the realm', () => {
        const { world, k, s } = realmWithRoster(23);
        const d = k.characterData;
        const noble = oneOf(world, s, 'noble');
        const first = Characters.gentry(world, k, { purpose: 'advisor', minAge: 22, maxAge: 62, sources: ['folk'] });
        expect(first.folk).toBeTruthy();
        const p = Characters.folkOf(world, first).p;
        expect(p.away.court).toBe(k.id);
        d.advisors.chancellor = first;
        const where = Characters.sendAway(world, k, first, 'abandoned their post');
        expect(where).toBe(s.name);
        expect(p.away).toBe(null);
        const next = Characters.gentryAdvisor(world, k, 'chancellor', [first.id]);
        expect(next.folk || next.cameFrom).toBeTruthy();
        expect(next.advisorRole).toBe('chancellor');
        expect(noble).toBeTruthy();
    });

    it('one of no town who leaves the court is put on a roster of the realm, not into the air', () => {
        const { world, k, s } = realmWithRoster(24);
        const stranger = Characters.generateCharacter({ culture: k.culture, age: 40, gender: 'male', name: 'Osric', dynasty: 'Vane' });
        const n = s.folk.people.length;
        const where = Characters.sendAway(world, k, stranger, 'fled after a betrayal');
        expect(where).toBe(s.name);
        expect(s.folk.people.length).toBe(n + 1);
        const p = s.folk.people[s.folk.people.length - 1];
        expect(`${p.first} ${p.last}`).toBe('Osric Vane');
        expect(Townsfolk.age(p, world.day)).toBe(40);
    });

    it('draws nothing on the shared RNG when choosing or bringing someone to court', () => {
        const { world, k } = realmWithRoster(25);
        Utils.setSeed(99);
        const a = Utils.random();
        Utils.setSeed(99);
        Characters.gentry(world, k, { purpose: 'advisor', minAge: 22, maxAge: 62, sources: ['folk', 'abroad'] });
        expect(Utils.random()).toBe(a);
    });

    it('invents (and logs) only when there is no one at all', () => {
        const { world, k } = realmWithRoster(26);
        const before = Characters.invented.length;
        expect(Characters.gentry(world, k, { purpose: 'x', minAge: 200, maxAge: 300 })).toBe(null);
        const ch = Characters.inventGentry(world, k, { age: 30 }, 'test');
        expect(ch.invented).toBe('test');
        expect(Characters.invented.length).toBe(before + 1);
    });
});

describe('the crown\'s own people', () => {
    function crowned(seed = 31) {
        const game = newGame(seed);
        const { world, player } = game;
        const all = world.getAllSettlements();
        const k = world.kingdoms.filter(x => x.isAlive)
            .sort((a, b) => all.filter(s => s.kingdom === b.id).length - all.filter(s => s.kingdom === a.id).length)[0];
        Throne._takeThrone(player, world, k);
        k.treasury = 20000;
        return { ...game, k };
    }

    it('a vassal is a real townsperson of the seat he holds', () => {
        const { world, player, k } = crowned();
        Kingship.processDay(world, player);
        const court = Kingship.court(player);
        const seated = court.vassals.filter(v => v.seat);
        expect(seated.length).toBeGreaterThan(0);
        for (const v of seated) {
            expect(v.folk, Kingship.fullName(v)).toBeTruthy();
            const f = Characters.folkOf(world, { folk: v.folk });
            expect(`${f.p.first} ${f.p.last}`).toBe(Kingship.fullName(v));
        }
        // ...mostly of their own seat's people
        const own = seated.filter(v => v.folk.q === v.seat.q && v.folk.r === v.seat.r);
        expect(own.length).toBeGreaterThan(seated.length / 2);
    });

    it('a dead lord\'s heir is his own grown child on his town\'s roster', () => {
        const { world, player, k } = crowned(32);
        Kingship.processDay(world, player);
        const court = Kingship.court(player);
        const v = court.vassals.find(x => x.folk);
        const f = Characters.folkOf(world, { folk: v.folk });
        // Give him a grown son at home
        const son = f.folk.people.find(p => p.died == null && !p.away && p.role !== 'child' && p.gender === 'male' && p !== f.p && Townsfolk.age(p, world.day) >= 18);
        son.parents = [f.p.id];
        f.p.kids = [son.id];
        const heir = Kingship._heirOfVassal(world, k, court, v);
        expect(heir.firstName).toBe(son.first);
        expect(f.p.died).not.toBe(null);
        expect(son.away && son.away.court).toBe(k.id);
    });

    it('the famine dole buys grain only where a market holds it, and gives back no dead', () => {
        const { world, player, k } = crowned(33);
        Kingship.processDay(world, player);
        Kingship.passEdict(player, world, 'famine_dole');
        const towns = Throne._settlementsOf(world, k);
        world.activeEvents = [{ id: 'famine', kingdomId: k.id, effects: { populationGrowth: -0.3, stability: -6 }, daysLeft: 10 }];
        // No grain in any market of the realm
        for (const e of towns) {
            Economy.initSettlement(e.settlement);
            e.settlement.economy.food = 0;
            SettlementMarket.ensure(e.settlement);
            SettlementMarket.take(e.settlement, 'grain', SettlementMarket.stock(e.settlement, 'grain'));
        }
        const pop = towns.map(e => e.settlement.population);
        const t0 = k.treasury;
        const res = Kingship._famineDole(player, world, Kingship.court(player), k, { notices: [] });
        expect(res.grain).toBe(0);
        expect(k.treasury).toBe(t0);
        expect(towns.map(e => e.settlement.population)).toEqual(pop);
        for (const e of towns) expect(e.settlement.economy.food).toBe(0);
    });

    it('the dole\'s grain leaves the markets that sold it', () => {
        const { world, player, k } = crowned(34);
        Kingship.processDay(world, player);
        Kingship.passEdict(player, world, 'famine_dole');
        const towns = Throne._settlementsOf(world, k);
        world.activeEvents = [{ id: 'famine', kingdomId: k.id, effects: { populationGrowth: -0.3 }, daysLeft: 10 }];
        for (const e of towns) { Economy.initSettlement(e.settlement); e.settlement.economy.food = 0; SettlementMarket.ensure(e.settlement); }
        const stockOf = () => towns.reduce((t, e) => t + SettlementMarket.stock(e.settlement, 'grain'), 0);
        const g0 = stockOf();
        const res = Kingship._famineDole(player, world, Kingship.court(player), k, { notices: [] });
        expect(Math.round(g0 - stockOf())).toBe(res.grain);
    });
});

describe('betrothals to real people', () => {
    it('a realm\'s nobility is a named noble of its towns, who is marked promised', () => {
        const game = newGame(41);
        const { world, player } = game;
        world.day = 120 * 10;
        const k = world.kingdoms.find(x => x.isAlive && x.capital);
        const s = capitalOf(world, k);
        Townsfolk.seed(s, world, { q: k.capital.q, r: k.capital.r });
        const noble = oneOf(world, s, 'noble', { gender: 'male', spouse: null });
        noble.born = world.day - 14 * 120;
        const child = { id: 'kid_b1', firstName: 'Edda', gender: 'female', age: 13, isAlive: true, traits: [], skills: {} };
        Upbringing.ensure(child);
        player.children = [child];
        player.reputation = { [k.id]: 50 };
        const sts = Betrothals.suitors(player, world, child.id).filter(x => x.kind === 'noble' && x.kingdomId === k.id);
        expect(sts.length).toBe(1);
        const st = sts[0];
        expect(st.folkUid).toBeTruthy();
        const f = Betrothals._folk(world, st.folkUid);
        expect(f.p.role === 'noble' || f.p.retired === 'noble').toBe(true);
        expect(st.first).toBe(f.p.first);
        expect(st.age).toBe(Townsfolk.age(f.p, world.day));
    });
});

describe('the old line\'s pretender', () => {
    it('is a real kinsman of the old name — no one of the blood, no pretender', () => {
        const game = newGame(51);
        const { world } = game;
        const k = world.kingdoms.find(x => x.isAlive && x.characterData && x.capital);
        const dyn = k.characterData.dynasty.name;
        for (const o of world.kingdoms) if (o.characterData) o.characterData.children = [];
        expect(CrownSuccession._oldBlood(world, k, dyn)).toBe(null);
        const s = capitalOf(world, k);
        Townsfolk.seed(s, world, { q: k.capital.q, r: k.capital.r });
        const p = oneOf(world, s, 'villager', { last: dyn });
        const pr = CrownSuccession._oldBlood(world, k, dyn);
        expect(pr.folk).toMatchObject({ q: s.folk.q, r: s.folk.r });
        expect(pr.firstName).toBeTruthy();
        expect(CrownSuccession._bloodLives(world, pr)).toBe(true);
        const ch = CrownSuccession._takeBlood(world, k, pr);
        expect(ch.dynasty).toBe(dyn);
        expect(ch.folk).toBeTruthy();
        const got = Characters.folkOf(world, ch).p;
        expect(got.away.court).toBe(k.id);
        expect(p).toBeTruthy();
    });
});
