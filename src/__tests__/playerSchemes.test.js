// The player's side of the rival-House game (systems/playerSchemes.js): plots
// against a rival House through a hired townsperson (real coin both ways, a
// strike day, chance against their guard, caught agents and what that costs),
// agents planted in their household (an informant's word, a saboteur's help,
// weekly pay into their purse); the Houses' own law, quarrels and pacts
// (RivalHouses._houseLawMonth); and the player's crown in the leagues against
// an overmighty AI realm (Coalitions join / call / leave).

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { PlayerSchemes } from '../systems/playerSchemes.js';
import { RivalHouses } from '../systems/rivalHouses.js';
import { Schemes } from '../systems/schemes.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Wanted } from '../systems/wanted.js';
import { Coalitions } from '../systems/coalitions.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { loadData, newGame } from './playtest/harness.js';

const SEED = 311;

beforeAll(async () => {
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

let saved = {};
/** Lay a config over a gamedata key for one test (restored after). */
function overrideData(key, value) {
    if (!(key in saved)) saved[key] = DataLoader._gamedata[key];
    DataLoader._gamedata[key] = value;
}
afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete DataLoader._gamedata[k];
        else DataLoader._gamedata[k] = v;
    }
    saved = {};
});

/** A game with every rival House given its head, purse and seat; the first one with a seat town, rich. */
function setup() {
    const game = newGame(SEED);
    const { world, player } = game;
    const live = RivalHouses.rivals(player);
    for (const r of live) RivalHouses._ensure(world, r);
    for (const r of live) RivalHouses._ensureTies(r, live);
    const rival = live.find(r => r.seat && world.getTile(r.seat.q, r.seat.r) && world.getTile(r.seat.q, r.seat.r).settlement);
    rival.gold = 5000;
    rival.guard = 0;
    rival.head.intrigue = 2;
    player.gold = 5000;
    return { game, world, player, rival, key: RivalHouses.keyOf(rival) };
}

/** Ripen a plot now and resolve it. */
function ripen(world, player, plot) {
    world.day = Math.max(world.day, plot.dueDay);
    return PlayerSchemes.processDay(player, world);
}

const sure = { types: { theft: { base: 5 }, slander: { base: 5 }, assassin: { base: 5, kill: 1 }, incite: { base: 5 } }, chance: { max: 1 }, discover: { onWin: 0, onFail: 0, min: 0 } };
const doomed = { chance: { min: 0, max: 0 }, discover: { onWin: 1, onFail: 1, min: 1 } };

describe('plots against a rival House', () => {
    it('sabotage and a raid work against a House holding no estate: its household at the seat, repairs out of its purse into the seat town', () => {
        overrideData('playerSchemes', { types: { sabotage: { base: 5 }, raid: { base: 5 } }, chance: { max: 1 }, discover: { onWin: 0, onFail: 0, min: 0 } });
        const { world, player, rival, key } = setup();
        expect(PlayerSchemes.estatesOf(world, rival)).toHaveLength(0);
        expect(PlayerSchemes.blocked(player, world, key, 'sabotage')).toBeNull();
        expect(PlayerSchemes.blocked(player, world, key, 'raid')).toBeNull();
        const { plot } = PlayerSchemes.hatch(player, world, key, 'sabotage');
        expect(plot.place.estate).toBeNull();
        const seat = world.getTile(rival.seat.q, rival.seat.r).settlement;
        const r0 = rival.gold, t0 = seat.economy ? seat.economy.gold : 0;
        const out = ripen(world, player, plot);
        expect(out.notices.some(n => /Fire takes/.test(n.text))).toBe(true);
        expect(rival.gold).toBeLessThan(r0);
        if (seat.economy) expect(seat.economy.gold).toBeGreaterThan(t0);
    });

    it('a strike against you is remembered, so Rival Houses can offer the answer in kind', () => {
        const { world, player, key } = setup();
        expect(PlayerSchemes.struck(player, world)).toBeNull();
        PlayerSchemes.noteStruck(player, key, 'sabotage', world.day, 'House X: saboteurs wreck your mill.');
        const s = PlayerSchemes.struck(player, world);
        expect(s.answer).toBe('sabotage');
        expect(PlayerSchemes.answerFor('raid_property')).toBe('raid');
        world.day += 200;
        expect(PlayerSchemes.struck(player, world)).toBeNull();
    });

    it('hiring an agent pays a real townsperson in their seat and sets a strike day', () => {
        const { world, player, key } = setup();
        const before = player.gold;
        const res = PlayerSchemes.hatch(player, world, key, 'theft');
        expect(res.success).toBe(true);
        const T = PlayerSchemes.type('theft');
        expect(player.gold).toBe(before - T.cost - T.fee);
        const p = res.plot;
        expect(p.dueDay).toBeGreaterThan(world.day);
        const f = PlayerSchemes._person(world, p.agent);
        expect(f).toBeTruthy();
        expect(f.person.purse).toBeGreaterThanOrEqual(T.fee);
        expect(Townsfolk.name(f.person)).toBe(p.agent.name);
        // One plot against a House at a time
        expect(PlayerSchemes.hatch(player, world, key, 'slander').success).toBe(false);
    });

    it('a theft that strikes moves coin out of their purse into yours, and draws no shared dice', () => {
        overrideData('playerSchemes', sure);
        const { world, player, rival, key } = setup();
        const { plot } = PlayerSchemes.hatch(player, world, key, 'theft');
        const g0 = player.gold;
        const r0 = rival.gold;
        Utils.setSeed(99);
        const want = Utils.random();
        Utils.setSeed(99);
        const out = ripen(world, player, plot);
        expect(Utils.random()).toBe(want);
        const took = r0 - rival.gold;
        expect(took).toBeGreaterThan(0);
        expect(player.gold - g0).toBeCloseTo(took, 2);
        expect(out.notices.some(n => n.title === 'Your Plot Strikes')).toBe(true);
        expect(PlayerSchemes.plots(player).length).toBe(0);
    });

    it('a caught agent is driven out; the feud flares, the head remembers, and the crime is on your sheet', () => {
        overrideData('playerSchemes', doomed);
        const { world, player, rival, key } = setup();
        const { plot } = PlayerSchemes.hatch(player, world, key, 'theft');
        const feud0 = rival.feud || 0;
        const out = ripen(world, player, plot);
        expect(out.notices[0].type).toBe('warning');
        expect(rival.feud).toBeGreaterThan(feud0);
        expect(rival.memory.some(m => m.kind === 'plotUnmasked' && m.w < 0)).toBe(true);
        const tile = world.getTile(plot.agent.q, plot.agent.r);
        const person = Townsfolk.get(tile.settlement.folk, plot.agent.pid);
        expect(Townsfolk.isHere(person)).toBe(false);
        const kid = tile.settlement.kingdom != null ? tile.settlement.kingdom : rival.kingdomId;
        expect(Wanted.realm(player, kid)).toBeTruthy();
        expect(PlayerSchemes.state(player).stats.caught).toBe(1);
    });

    it('slander costs them standing and renown; inciting their seat sours its people and costs their purse', () => {
        overrideData('playerSchemes', { ...sure, maxPerRival: 2 });
        const { world, player, rival, key } = setup();
        rival.standing = { [rival.kingdomId]: 30 };
        rival.renown = 10;
        const s = PlayerSchemes.hatch(player, world, key, 'slander').plot;
        const i = PlayerSchemes.hatch(player, world, key, 'incite').plot;
        const seat = world.getTile(rival.seat.q, rival.seat.r).settlement;
        const happy0 = Number.isFinite(seat.happiness) ? seat.happiness : 50;
        const gold0 = rival.gold;
        world.day = Math.max(s.dueDay, i.dueDay);
        PlayerSchemes.processDay(player, world);
        expect(rival.renown).toBeLessThan(10);
        expect(rival.standing[rival.kingdomId]).toBeLessThan(30 - PlayerSchemes.type('slander').standing + 1);
        expect(seat.happiness).toBeLessThan(happy0);
        expect(rival.gold).toBeLessThan(gold0);
    });

    it('an assassin who kills the head hands the House to the heir', () => {
        overrideData('playerSchemes', sure);
        const { world, player, rival, key } = setup();
        const head = rival.head;
        const heads0 = rival.stats.heads;
        const res = PlayerSchemes.hatch(player, world, key, 'assassin', { target: 'head' });
        expect(res.success).toBe(true);
        const out = ripen(world, player, res.plot);
        expect(rival.head).not.toBe(head);
        expect(rival.stats.heads).toBe(heads0 + 1);
        expect(out.notices.some(n => /dies|dead/.test(n.text))).toBe(true);
        // ...and another so soon is refused
        expect(PlayerSchemes.blocked(player, world, key, 'assassin')).toMatch(/so soon/);
    });

    it('an assassin sent after the heir takes them from the family', () => {
        overrideData('playerSchemes', sure);
        const { world, player, rival, key } = setup();
        if (!RivalHouses.heirOf(rival, { any: true })) rival.head.children.push({ firstName: 'Osric', gender: 'male', age: 12 });
        const heir = RivalHouses.heirOf(rival, { any: true });
        const res = PlayerSchemes.hatch(player, world, key, 'assassin', { target: 'heir' });
        expect(res.plot.target.who).toBe('heir');
        ripen(world, player, res.plot);
        expect(rival.head.children.includes(heir)).toBe(false);
    });

    it('a saboteur in their household and their guards move the odds', () => {
        const { world, player, rival, key } = setup();
        const base = PlayerSchemes.chance(player, rival, 'sabotage', 5);
        expect(PlayerSchemes.plant(player, world, key, 'saboteur').success).toBe(true);
        expect(PlayerSchemes.chance(player, rival, 'sabotage', 5)).toBeGreaterThan(base);
        rival.guard = 6;
        expect(PlayerSchemes.chance(player, rival, 'sabotage', 5)).toBeLessThan(base + PlayerSchemes.config().chance.saboteur);
    });
});

describe('agents planted in a rival household', () => {
    it('an informant is paid weekly into their purse and brings their hidden plots to light', () => {
        overrideData('playerSchemes', { agents: { kinds: { informant: { found: 0, perIntrigue: 0 } } } });
        const { world, player, rival, key } = setup();
        rival.feud = 80;
        const scheme = Schemes.hatch(player, world, rival, 'slander');
        expect(scheme && scheme.revealed).toBe(false);
        const res = PlayerSchemes.plant(player, world, key, 'informant');
        expect(res.success).toBe(true);
        const a = res.agent;
        // planting reports at once
        expect(scheme.revealed).toBe(true);
        expect(a.intel && a.intel.gold).toBe(Math.round(rival.gold));
        const f = PlayerSchemes._person(world, a);
        const purse0 = f.person.purse;
        const gold0 = player.gold;
        const A = PlayerSchemes.config().agents;
        let d = world.day + 1;
        while ((d + A.offset) % A.cadence !== 0) d++;
        world.day = d;
        PlayerSchemes.processDay(player, world);
        const wk = PlayerSchemes.agentKind('informant').weekly;
        expect(player.gold).toBe(gold0 - wk);
        expect(f.person.purse).toBeCloseTo(purse0 + wk, 2);
        expect(a.intel.day).toBe(d);
        const v = PlayerSchemes.view(player, world, rival);
        expect(v.intel).toBeTruthy();
        expect(v.agents.length).toBe(1);
    });

    it('an agent found out is lost, and the House is the angrier', () => {
        overrideData('playerSchemes', { agents: { foundMax: 1, kinds: { saboteur: { found: 1 } } } });
        const { world, player, rival, key } = setup();
        PlayerSchemes.plant(player, world, key, 'saboteur');
        const feud0 = rival.feud || 0;
        const A = PlayerSchemes.config().agents;
        let d = world.day + 1;
        while ((d + A.offset) % A.cadence !== 0) d++;
        world.day = d;
        const out = PlayerSchemes.processDay(player, world);
        expect(PlayerSchemes.agents(player).length).toBe(0);
        expect(rival.feud).toBeGreaterThan(feud0);
        expect(out.notices.some(n => n.title === 'Your Agent Found Out')).toBe(true);
    });

    it('state round-trips through serialize', () => {
        const { world, player, key } = setup();
        PlayerSchemes.plant(player, world, key, 'informant');
        PlayerSchemes.hatch(player, world, key, 'slander');
        const copy = PlayerSchemes.serialize(player);
        const p2 = { playerSchemes: JSON.parse(JSON.stringify(copy)) };
        PlayerSchemes.loadState(p2);
        expect(p2.playerSchemes.agents.length).toBe(1);
        expect(p2.playerSchemes.plots.length).toBe(1);
    });
});

describe('the Houses among themselves: law, quarrels, pacts', () => {
    it('a suit between Houses at odds moves coin from purse to purse (less the court fee)', () => {
        const { world, player } = setup();
        const live = RivalHouses.rivals(player).filter(r => r.head);
        const [a, b] = live;
        RivalHouses.bond(a, b, -200);
        a.gold = 3000; b.gold = 3000;
        const L = RivalHouses.HOUSE_LAW_DEFAULTS;
        const keep = { ...L };
        Object.assign(L, { suitChance: 1, quarrelChance: 0 });
        try {
            Utils.setSeed(5);
            const want = Utils.random();
            Utils.setSeed(5);
            const out = { notices: [] };
            RivalHouses._houseLawMonth(player, world, [a, b], out);
            expect(Utils.random()).toBe(want);
            expect(a.gold + b.gold).toBeCloseTo(6000 - L.suitFee, 2);
            expect(a.gold).not.toBe(b.gold);
            expect(out.notices[0].title).toBe('Houses at Law');
            expect((a.stats.suits || 0) + (b.stats.suits || 0)).toBe(1);
        } finally { Object.assign(L, keep); }
    });

    it('Houses past allyAt swear a pact, and an ally of a House that hates you is drawn into the feud', () => {
        const { world, player } = setup();
        const [a, b] = RivalHouses.rivals(player).filter(r => r.head);
        RivalHouses.bond(a, b, 200);
        a.feud = 90; b.feud = 10;
        const out = { notices: [] };
        RivalHouses._houseLawMonth(player, world, [a, b], out);
        expect(a.pacts[b.kingdomId]).toBe(world.day);
        expect(b.feud).toBeGreaterThan(10);
        expect(out.notices[0].title).toBe('Rival Houses Allied');
    });
});

describe('your crown in the leagues against an AI realm', () => {
    /** Rule a realm; make every crown easy to frighten. */
    function crown(world) {
        const alive = world.kingdoms.filter(k => k && k.isAlive);
        const pr = alive[0];
        pr.crown = { ...(pr.crown || {}), playerRuled: true };
        const orig = DataLoader._gamedata.coalitions || {};
        overrideData('coalitions', { ...orig, config: { ...(orig.config || {}), formAt: 1, joinAt: 0, minMembers: 2, realms: { ...((orig.config || {}).realms || {}), worldGap: 0 } } });
        const target = alive.filter(k => k !== pr).sort((x, y) => (y.military || 0) - (x.military || 0))[0];
        return { pr, target };
    }

    it('the player can call a league against an overmighty crown, share its obligations, and walk out', () => {
        const { world, player } = setup();
        const { pr, target } = crown(world);
        expect(KingdomAI.playerRealm(world)).toBe(pr);
        const chk = Coalitions.callCheck(world, player, target.id);
        expect(chk.why).toBe(null);
        const gold0 = player.gold;
        const res = Coalitions.callRealmLeague(world, player, target.id);
        expect(res.success).toBe(true);
        expect(player.gold).toBe(gold0 - Coalitions.config().realms.player.callCost);
        const L = res.league;
        expect(L.members[pr.id].player).toBe(true);
        // It marches: the player's crown goes to war like any member that may
        target.truces = {}; pr.truces = {}; pr.restUntil = 0; pr.wars = [];
        Coalitions._realmActivate(world, L, []);
        const m = L.members[pr.id];
        if (m.war) expect(pr.wars.includes(target.id)).toBe(true);
        const view = Coalitions.realmLeaguesView(world, player);
        expect(view.leagues[0].sworn).toBe(true);
        const left = Coalitions.leaveRealmLeague(world, player, L.id);
        expect(left.success).toBe(true);
        expect(m.left).toBe(true);
        expect(pr.wars.includes(target.id) && !m.prior).toBe(false);
    });

    it('a league formed by the AI asks the player\'s crown to swear, and swearing makes it a member', () => {
        const { world, player } = setup();
        const { pr, target } = crown(world);
        const power = Coalitions.realmPower(world, target);
        const points = Coalitions._realmPoints(world, target);
        const hostile = world.kingdoms.filter(k => k && k.isAlive && k !== target && k !== pr)
            .map(k => ({ ...Coalitions.assessRealm(world, k, target, power, points), hostility: 50 }));
        const out = [];
        const L = Coalitions._realmForm(world, target, power, hostile, out);
        expect(L).toBeTruthy();
        expect(L.members[pr.id]).toBeUndefined();
        Coalitions._realmInvite(world, player, L, power, points, out);
        expect(L.invite && L.invite.kingdomId).toBe(pr.id);
        const res = Coalitions.joinRealmLeague(world, player, L.id);
        expect(res.success).toBe(true);
        expect(L.members[pr.id].player).toBe(true);
        expect(L.invite).toBeUndefined();
    });
});
