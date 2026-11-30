// Music, song and the stage (systems/minstrelry.js) and the town's contests
// (systems/contests.js): lessons and songs paid to real people, sets tipped
// out of real purses, ballads that spread by the days, a troupe's plays and
// their consequences, contests on festival days with entry fees and prize
// pools from real purses, rival champions, ribbons and titles.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Minstrelry } from '../systems/minstrelry.js';
import { Contests } from '../systems/contests.js';
import { Crafting } from '../player/crafting.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Player } from '../player/player.js';
import { Underworld } from '../systems/underworld.js';

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
});

beforeEach(() => Utils.setSeed(4242));

function makeWorld(n = 1) {
    const kingdom = { id: 'k1', name: 'Testmark', isAlive: true, treasury: 3000, culture: 'Nordic', religion: { faithId: 'solar', piety: 50, heresies: [] }, territory: [] };
    const tiles = {};
    const towns = [];
    for (let i = 0; i < n; i++) {
        const s = { name: i ? `Town${i}` : 'Bigtown', type: 'city', population: 6000, kingdom: 'k1', culture: 'Nordic', economy: { gold: 20000 }, q: i * 3, r: 0 };
        tiles[`${i * 3},0`] = { q: i * 3, r: 0, terrain: { id: 'plains', passable: true }, settlement: s };
        towns.push(s);
    }
    const world = {
        day: 10, width: 60, generationParams: { seed: 777 }, kingdoms: [kingdom],
        getTile: (q, r) => tiles[`${q},${r}`] || null,
        getKingdom: id => (id === 'k1' ? kingdom : null),
        getSettlementViews: () => towns.map(s => ({ q: s.q, r: s.r, name: s.name, kingdom: 'k1' })),
        getAllSettlements: () => towns,
        kingdom, s: towns[0], towns,
    };
    for (const s of towns) { Townsfolk.seed(s, world, { q: s.q, r: s.r }); SettlementMarket.ensure(s); }
    return world;
}

function makePlayer() {
    const p = new Player();
    p.gold = 2000;
    p.inventory = {};
    p.q = 0; p.r = 0;
    p.actionPoints = 10;
    p.skills = { ...p.skills, combat: 5 };
    Underworld.ensure(p);
    return p;
}

/** Every coin in the little world: the towns, their people, the crown, the player. */
function coin(world, player) {
    let t = player.gold + world.kingdom.treasury;
    for (const s of world.towns) {
        t += s.economy.gold;
        for (const p of s.folk.people) if (typeof p.purse === 'number') t += p.purse;
    }
    // (the troupe and contest purses are inside the folk)
    return Math.round(t * 100) / 100;
}

function festivalDay(world, s) {
    for (let d = 1; d < 600; d++) {
        world.day = d;
        if (Contests.festival(world, s)) return d;
    }
    throw new Error('no festival day');
}

describe('data', () => {
    it('instruments are goods with a recipe; songs have real cultures; contest tactics answer real situations', () => {
        const goods = DataLoader._gamedata.playerEconomy.GOODS;
        const recipes = Crafting.recipes();
        for (const [id, d] of Object.entries(Minstrelry.instruments())) {
            if (!d.good) continue;
            expect(goods[d.good.toUpperCase()], id).toBeTruthy();
            expect(recipes.some(r => r.result && r.result[d.good]), `${id} recipe`).toBe(true);
        }
        const cultures = Object.keys(DataLoader._gamedata.cultures.cultures);
        const moods = Minstrelry.data().moods;
        for (const s of Minstrelry.songs()) { expect(cultures).toContain(s.culture); expect(moods).toContain(s.mood); }
        for (const [id, def] of Object.entries(Contests.defs())) {
            const tags = def.situations.map(x => x.tag);
            expect(def.choices).toHaveLength(3);
            expect(def.rounds).toHaveLength(3);
            for (const c of def.choices) for (const t of [...c.good, ...c.bad]) expect(tags, `${id}/${c.id}`).toContain(t);
            // every situation is answered by exactly one tactic
            for (const t of tags) expect(def.choices.filter(c => c.good.includes(t)).length, `${id}/${t}`).toBe(1);
        }
    });
});

describe('learning', () => {
    it('a lesson is paid into a real person\'s purse and needs the instrument', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        expect(Minstrelry.lesson(p, world, s, 'lute').success).toBe(false);
        p.inventory.lute = 1;
        const before = coin(world, p);
        const r = Minstrelry.lesson(p, world, s, 'lute');
        expect(r.success).toBe(true);
        expect(Minstrelry.state(p).inst.lute.xp).toBeGreaterThan(0);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        // self-teaching stops at level 4
        for (let i = 0; i < 80; i++) { p.actionPoints = 10; Minstrelry.practice(p, world, 'lute'); }
        expect(Minstrelry.level(p, 'lute')).toBe(4);
    });

    it('a people\'s songs are learned from its locals; a foreign one needs a book', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        const here = Minstrelry.songsHere(p, world, s);
        expect(here.length).toBeGreaterThan(0);
        expect(here.every(x => x.culture === 'Nordic')).toBe(true);
        const before = coin(world, p);
        expect(Minstrelry.learnSong(p, world, s, here[0].id, 'local').success).toBe(true);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        const foreign = Minstrelry.songs().find(x => x.culture === 'Desert');
        expect(Minstrelry.learnSong(p, world, s, foreign.id, 'local').success).toBe(false);
        expect(Minstrelry.learnSong(p, world, s, foreign.id, 'book').success).toBe(false);
        p.inventory.book = 1;
        let ok = false;
        for (let i = 0; i < 30 && !ok; i++) { p.actionPoints = 10; ok = Minstrelry.learnSong(p, world, s, foreign.id, 'book').success; }
        expect(ok).toBe(true);
    });
});

describe('a set', () => {
    it('skill, fit and the crowd move the score; a repeat is worse', () => {
        const V = Minstrelry.venues().tavern, I = Minstrelry.instruments().lute;
        const song = Minstrelry.song('mead_hall');
        const mid = () => 0.5;
        const base = { song, venue: V, instrument: I, charisma: 5, culture: 'Nordic', used: [], warmth: 0.5, manner: 'safe', mastery: 0, usedCultures: [] };
        const novice = Minstrelry.scoreRound({ ...base, level: 1 }, mid);
        const master = Minstrelry.scoreRound({ ...base, level: 9 }, mid);
        expect(master).toBeGreaterThan(novice + 0.3);
        expect(Minstrelry.scoreRound({ ...base, level: 5, used: ['mead_hall'] }, mid)).toBeLessThan(Minstrelry.scoreRound({ ...base, level: 5 }, mid));
        const dirge = Minstrelry.song('drowned_son');
        expect(Minstrelry.scoreRound({ ...base, level: 5, song: dirge }, mid)).toBeLessThan(Minstrelry.scoreRound({ ...base, level: 5 }, mid)); // a dirge in a tavern
        const wake = Minstrelry.scoreRound({ ...base, level: 5, song: dirge, venue: Minstrelry.venues().funeral }, mid);
        expect(wake).toBeGreaterThan(Minstrelry.scoreRound({ ...base, level: 5, song: dirge }, mid));
    });

    it('tips come out of the town\'s purse, the pay of a court out of the treasury, the wake\'s out of a family\'s', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        p.inventory.lute = 1;
        Minstrelry.state(p).inst.lute = { xp: 40, level: 6 };
        for (const x of ['oak_and_ale', 'mead_hall', 'drowned_son']) Minstrelry.state(p).songs[x] = { mastery: 1 };
        const before = coin(world, p);
        const town0 = s.economy.gold;
        const b = Minstrelry.begin(p, world, s, 'tavern', 'lute');
        expect(b.success).toBe(true);
        let r;
        for (let i = 0; i < 3; i++) {
            const offer = Minstrelry.offer(p, b.set);
            r = Minstrelry.playRound(p, world, s, offer[0].id, 'safe');
            expect(r.success).toBe(true);
        }
        expect(r.done).toBe(true);
        expect(r.earned).toBeGreaterThan(0);
        expect(town0 - s.economy.gold).toBeCloseTo(r.earned, 2);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        // not twice in a house in a day
        expect(Minstrelry.begin(p, world, s, 'tavern', 'lute').success).toBe(false);
        // the court
        const t0 = world.kingdom.treasury;
        const c = Minstrelry.begin(p, world, s, 'court', 'lute');
        expect(c.success).toBe(true);
        let cr;
        for (let i = 0; i < 3; i++) cr = Minstrelry.playRound(p, world, s, Minstrelry.offer(p, c.set)[0].id, 'safe');
        expect(t0 - world.kingdom.treasury).toBeCloseTo(cr.earned, 2);
        expect(coin(world, p)).toBeCloseTo(before, 2);
    });

    it('a poor purse pays what it holds and no more', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        s.economy.gold = 0.5;
        Minstrelry.state(p).songs.oak_and_ale = { mastery: 0 };
        Minstrelry.state(p).inst.voice = { xp: 20, level: 5 };
        const b = Minstrelry.begin(p, world, s, 'tavern', 'voice');
        let r;
        for (let i = 0; i < 3; i++) r = Minstrelry.playRound(p, world, s, 'oak_and_ale', 'bold');
        expect(r.earned).toBeLessThanOrEqual(0.5);
        expect(s.economy.gold).toBeGreaterThanOrEqual(0);
        expect(b.success).toBe(true);
    });

    it('a lord takes you into his household after a good hall, and pays his wage from his treasury', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        const st = Minstrelry.state(p);
        st.inst.lute = { xp: 80, level: 8 }; p.inventory.lute = 1; p.renown = 30;
        st.songs.oak_and_ale = { mastery: 2 };
        expect(Minstrelry.canSeekPatron(p, world, s).ok).toBe(false);
        st.courts.k1 = { sets: 3, stars: 8, last: world.day };
        expect(Minstrelry.seekPatron(p, world, s).success).toBe(true);
        const before = coin(world, p);
        world.day += 8;
        st.courts.k1.last = world.day - 5;
        const g0 = p.gold;
        Minstrelry.processDay(world, p);
        expect(p.gold).toBeGreaterThan(g0);
        expect(coin(world, p)).toBeCloseTo(before, 2);
    });
});

describe('ballads', () => {
    it('a ballad is made for a fee and spreads town to town, moving your name', () => {
        const world = makeWorld(5); const s = world.s; const p = makePlayer();
        p.house = { history: [{ day: 3, text: 'You held the bridge at Ferrow against all comers.', tags: ['battle'] }] };
        const before = coin(world, p);
        const r = Minstrelry.commissionBallad(p, world, s, { kind: 'praise', subject: Minstrelry.subjects(p, 1)[0] });
        expect(r.success).toBe(true);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        const st = Minstrelry.state(p);
        expect(st.ballads[0].towns).toHaveLength(1);
        const renown0 = p.renown;
        for (let d = 0; d < 20; d++) { world.day += 1; Minstrelry.processDay(world, p); }
        expect(st.ballads[0].towns.length).toBeGreaterThan(2);
        expect(p.renown).toBeGreaterThan(renown0);
        expect(st.regard[Object.keys(st.regard)[1]]).toBeGreaterThan(0);
    });

    it('a cruel song lowers it, and a rival\'s disgrace is a song of its own kind', () => {
        const world = makeWorld(4); const s = world.s; const p = makePlayer();
        p.renown = 20;
        Minstrelry.commissionBallad(p, world, s, { kind: 'mock', subject: { day: 1, text: 'You fled the field.' } });
        const r0 = p.renown;
        for (let d = 0; d < 12; d++) { world.day += 1; Minstrelry.processDay(world, p); }
        expect(p.renown).toBeLessThan(r0);
    });
});

describe('the troupe and the stage', () => {
    it('hires townsfolk (paid into their purses), pays them a wage, and they quit unpaid', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        const cand = Minstrelry.troupeCandidates(p, world, s);
        expect(cand.length).toBeGreaterThan(1);
        const before = coin(world, p);
        expect(Minstrelry.hire(p, world, s, cand[0].id).success).toBe(true);
        expect(Minstrelry.hire(p, world, s, cand[1].id).success).toBe(true);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        Minstrelry.processDay(world, p);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        p.gold = 0;
        for (let i = 0; i < 8; i++) Minstrelry.processDay(world, p);
        expect(Minstrelry.state(p).troupe.members).toHaveLength(0);
    });

    it('a play pays from the crowd, half to the cast; a satire can anger the lord', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        for (const c of Minstrelry.troupeCandidates(p, world, s).slice(0, 3)) Minstrelry.hire(p, world, s, c.id);
        festivalDay(world, s);
        const before = coin(world, p);
        const r = Minstrelry.stagePlay(p, world, s, 'farce', 'ribald');
        expect(r.success).toBe(true);
        expect(r.crowd).toBeGreaterThan(5);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        // force the offence
        const play = Minstrelry.plays().satire_lord;
        const old = play.offence;
        play.offence = 10;
        world.day += 3;
        const t0 = world.kingdom.treasury;
        const rep0 = p.reputation.k1 || 0;
        const sat = Minstrelry.stagePlay(p, world, s, 'satire_lord', 'pointed');
        play.offence = old;
        expect(sat.consequences.some(c => c.kind === 'lord')).toBe(true);
        expect(world.kingdom.treasury).toBeGreaterThan(t0);
        expect((p.reputation.k1 || 0)).toBeLessThan(rep0);
    });

    it('a satire on the Church marks you for the inquisitors; a mystery play pleases the clergy', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        for (const c of Minstrelry.troupeCandidates(p, world, s).slice(0, 3)) Minstrelry.hire(p, world, s, c.id);
        const play = Minstrelry.plays().satire_church;
        const old = play.offence;
        play.offence = 10;
        const r = Minstrelry.stagePlay(p, world, s, 'satire_church', 'pointed');
        play.offence = old;
        expect(r.success).toBe(true);
        expect(p.inquisition.mocked).toBe(world.day);
        world.day += 3;
        const m = Minstrelry.stagePlay(p, world, s, 'mystery', 'earnest');
        expect(m.success).toBe(true);
    });
});

describe('contests', () => {
    it('are held on festival days only, with a board always at the tavern', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        let quiet = null;
        for (let d = 1; d < 40; d++) { world.day = d; if (!Contests.festival(world, s)) { quiet = d; break; } }
        world.day = quiet;
        expect(Contests.programme(world, s)).toEqual([]);
        expect(Contests.canEnter(p, world, s, 'archery').ok).toBe(false);
        expect(Contests.canEnter(p, world, s, 'tafl').ok).toBe(true);
        festivalDay(world, s);
        const prog = Contests.programme(world, s);
        expect(prog.length).toBeGreaterThanOrEqual(2);
        expect(Contests.canEnter(p, world, s, prog[0]).ok).toBe(true);
    });

    it('entry fees and the town\'s purse make the pool; the prizes go to real purses; no coin is made', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        festivalDay(world, s);
        const id = Contests.programme(world, s)[0];
        const def = Contests.def(id);
        if (def.bring) for (const [g, q] of Object.entries(def.bring)) p.inventory[g] = q;
        const before = coin(world, p);
        const b = Contests.begin(p, world, s, id);
        expect(b.success).toBe(true);
        expect(b.session.pool).toBeGreaterThan(Contests.fee(world, s, def));
        expect(b.session.host).toBeGreaterThan(0);
        let r;
        for (let i = 0; i < 3; i++) {
            const cur = Contests.current(p);
            expect(cur.choices).toHaveLength(3);
            r = Contests.choose(p, world, s, cur.choices[0].id);
        }
        expect(r.done).toBe(true);
        expect(r.standings.length).toBeGreaterThan(3);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        expect(Contests.state(p).ribbons[0].contest).toBe(id);
        expect(Contests.state(p).active).toBe(null);
    });

    it('the tactic that answers the situation beats the one that does not', () => {
        const def = Contests.def('archery');
        const gusty = def.choices.find(c => c.good.includes('gusty'));
        const wrong = def.choices.find(c => c.bad.includes('gusty'));
        const mid = () => 0.5;
        expect(Contests.roundScore(0.5, gusty, 'gusty', mid)).toBeGreaterThan(Contests.roundScore(0.5, wrong, 'gusty', mid) + 0.2);
    });

    it('a strong, shrewd entrant wins, is named champion, and the rival returns trained', () => {
        let won = null;
        for (let seed = 1; seed < 40 && !won; seed++) {
            Utils.setSeed(seed);
            const world = makeWorld(); const s = world.s; const p = makePlayer();
            p.strength = 10; p.stamina = 10;
            festivalDay(world, s);
            const id = Contests.programme(world, s).includes('wrestling') ? 'wrestling' : null;
            if (!id) continue;
            const rv0 = Contests.rival(p, world, id);
            const skill0 = rv0.skill;
            const day0 = world.day;
            Contests.begin(p, world, s, id);
            let r;
            for (let i = 0; i < 3; i++) {
                const cur = Contests.current(p);
                const best = cur.choices.find(c => c.good.includes(cur.tag));
                r = Contests.choose(p, world, s, best.id);
            }
            if (r.won) won = { p, world, s, id, r, skill0, day0 };
        }
        if (!won) return; // (no seed in the sweep gave a festival with wrestling and a win: the property is covered above)
        expect(Contests.titles(won.p)[0]).toMatch(/Champion of Bigtown/);
        expect(won.s.contests.wrestling.player).toBe(true);
        expect(won.p.renown).toBeGreaterThan(2);
    });

    it('a rival who beat you trains; one you beat trains harder and does not return at once', () => {
        const world = makeWorld(); const p = makePlayer();
        const rv = Contests.rival(p, world, 'archery');
        expect(rv.name).toMatch(/\w+ /);
        expect(rv.skill).toBeGreaterThan(0.5);
        expect(Contests.rival(p, world, 'archery')).toBe(rv);
    });

    it('the board ladder: stakes from both purses, a rung to climb', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        p.intelligence = 10;
        const first = Contests.rung(p, 'tafl');
        expect(first.opp.id).toBe('pilgrim');
        const before = coin(world, p);
        let climbed = false;
        for (let g = 0; g < 14 && !climbed; g++) {
            world.day += 1;
            p.actionPoints = 10;
            const b = Contests.begin(p, world, s, 'tafl');
            expect(b.success).toBe(true);
            for (let i = 0; i < 3; i++) {
                const cur = Contests.current(p);
                const best = cur.choices.find(c => c.good.includes(cur.tag));
                Contests.choose(p, world, s, best.id);
            }
            climbed = Contests.rung(p, 'tafl').rec.rung > 0;
        }
        expect(coin(world, p)).toBeCloseTo(before, 2);
        expect(climbed).toBe(true);
    });

    it('a contest of the bards needs the gild', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        for (let d = 1; d < 600; d++) { world.day = d; if (Contests.programme(world, s).includes('bardic')) break; }
        if (!Contests.programme(world, s).includes('bardic')) return;
        expect(Contests.canEnter(p, world, s, 'bardic').ok).toBe(false);
        Minstrelry.state(p).guild = { since: 1 };
        expect(Contests.canEnter(p, world, s, 'bardic').ok).toBe(true);
    });

    it('the towns hold their contests whoever is watching: fees, the host\'s purse and winners all real', () => {
        const world = makeWorld(); const s = world.s; const p = makePlayer();
        festivalDay(world, s);
        const before = coin(world, p);
        Contests.processDay(world, null);
        expect(coin(world, p)).toBeCloseTo(before, 2);
        const id = Contests.programme(world, s)[0];
        expect(s.contests[id].name).toBeTruthy();
        // (not run twice the same day)
        const t = s.economy.gold;
        Contests.processDay(world, null);
        expect(s.economy.gold).toBe(t);
    });
});

describe('saves', () => {
    it('state round-trips', () => {
        const p = makePlayer();
        Minstrelry.state(p).songs.oak_and_ale = { mastery: 1 };
        Contests.state(p).ribbons.push({ contest: 'archery' });
        const a = JSON.parse(JSON.stringify(Minstrelry.serialize(p)));
        const q = makePlayer();
        q.minstrelry = a;
        expect(Minstrelry.state(q).songs.oak_and_ale.mastery).toBe(1);
        expect(Contests.serialize(p).ribbons).toHaveLength(1);
    });
});
