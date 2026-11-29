// The audiences' words and where they lead (core/voiceLines.js,
// systems/rivalAudience.js + data/rivalVoice.json, systems/lordVoice.js +
// data/lordVoice.json, ui/actionMenu/rivalAudience.js and lordAudience.js):
// lines varied by manner, stance, mood, memory and the state of the realm,
// and follow-up questions that open real offers with real effects.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { VoiceLines } from '../core/voiceLines.js';
import { Names } from '../core/names.js';
import { RivalHouses } from '../systems/rivalHouses.js';
import { RivalAudience } from '../systems/rivalAudience.js';
import { LordVoice } from '../systems/lordVoice.js';
import { CourtLetters } from '../systems/courtLetters.js';
import { Languages } from '../systems/languages.js';
import { Coalitions } from '../systems/coalitions.js';
import { NPCLords } from '../world/npcLords.js';
import { loadData, newGame, endDay } from './playtest/harness.js';

let ActionMenu;
beforeAll(async () => {
    await loadData();
    ({ ActionMenu } = await import('../ui/actionMenu.js'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const MANNERS = ['haughty', 'silken', 'soft', 'brisk', 'plain'];
const STANCES = ['warm', 'civil', 'cold', 'hostile'];
const LORD_STANCES = ['warm', 'fav', 'neutral', 'cool', 'hostile'];
const TRAITS = ['ambitious', 'cautious', 'greedy', 'honorable', 'cruel', 'pious', 'cunning', 'brave'];

function days(game, n) {
    for (let i = 0; i < n; i++) endDay(game);
}

function meet(game, i = 0) {
    const rival = RivalHouses.rivals(game.player)[i];
    const unit = RivalHouses.retinueOf(game.world, rival);
    game.player.q = unit.q;
    game.player.r = unit.r;
    return { rival, unit };
}

function fakeScene() {
    const s = {
        isOpen: true, said: [], notes: [], list: [], cfg: null,
        overlay: { querySelector: () => null },
        npc(t) { s.said.push(t); return s; }, player() { return s; }, note(h) { s.notes.push(h); return s; }, card() { return s; },
        seal() {}, setMood() {}, thinking() { return s; }, clearChoices() {}, skip() {}, leave() { s.isOpen = false; }, close() { s.isOpen = false; },
        exchange(line, fn) { fn(); }, afterSpoken(p, fn) { fn(); }, choices(list) { s.list = list; },
    };
    return s;
}

const pick = (scene, re) => {
    const c = scene.list.find(x => re.test(x.label));
    if (!c) throw new Error(`no choice ${re} among: ${scene.list.map(x => x.label).join(' | ')}`);
    c.onPick();
};

describe('voice nodes', () => {
    it('pools "any" with every matching key, lets a "!key" stand alone, and picks by hash', () => {
        const node = { any: ['a1', 'a2'], warm: ['w1'], brave: { any: ['b1'], warm: ['bw'] }, '!hostile': ['h1', 'h2'] };
        expect(VoiceLines.pool(node, ['cold'])).toEqual(['a1', 'a2']);
        expect(VoiceLines.pool(node, ['warm', 'brave'])).toEqual(['a1', 'a2', 'w1', 'b1', 'bw']);
        expect(VoiceLines.pool(node, ['hostile', 'brave'])).toEqual(['h1', 'h2']);
        expect(VoiceLines.pool('one', [])).toEqual(['one']);
        const a = VoiceLines.pick(node, ['warm'], 'seed:1');
        expect(VoiceLines.pick(node, ['warm'], 'seed:1')).toBe(a);
        expect(VoiceLines.pool(node, ['warm'])).toContain(a);
        const seen = new Set();
        for (let i = 0; i < 40; i++) seen.add(VoiceLines.pick(node, ['warm', 'brave'], `day:${i}`));
        expect(seen.size).toBeGreaterThan(2);
        expect(VoiceLines.fill('{you} of {realm} {nope}', { you: 'Ada', realm: 'Arn' })).toBe('Ada of Arn {nope}');
    });
});

describe('the breadth of the words', () => {
    it('gives a rival head at least four lines for every topic, act and offer, in every manner and stance', () => {
        const V = RivalAudience.voice();
        const T = V.topics;
        const nodes = {
            greeting: V.greeting, farewell: V.farewell, 'parley.ok': V.parley.ok, 'parley.fail': V.parley.fail,
            'gift.first': V.gift.first, 'gift.again': V.gift.again, insult: V.insult, insultAgain: V.insultAgain,
            'flatter.ok': V.flatter.ok, 'flatter.fail': V.flatter.fail, 'threaten.cowed': V.threaten.cowed, 'threaten.defiant': V.threaten.defiant,
            'demand.paid': V.demand.paid, 'demand.refused': V.demand.refused, matchYes: V.matchYes, branded: V.branded,
            noNews: T.noNews, familyNone: T.familyNone, heirLine: T.heirLine, askYours: T.askYours,
            reasons: T.reasons, reasonsGood: T.reasonsGood, butGood: T.butGood, butBad: T.butBad,
        };
        for (const [k, n] of Object.entries(T.business)) nodes[`business.${k}`] = n;
        for (const [k, n] of Object.entries(T.ambition)) nodes[`ambition.${k}`] = n;
        for (const [k, n] of Object.entries(T.family)) nodes[`family.${k}`] = n;
        for (const [k, n] of Object.entries(T.otherHouse)) nodes[`otherHouse.${k}`] = n;
        for (const [k, n] of Object.entries(T.passion)) nodes[`passion.${k}`] = n;
        for (const s of STANCES) nodes[`you.${s}`] = T.you[s];
        for (const [k, o] of Object.entries(V.offers)) for (const part of ['pitch', 'accept', 'decline']) nodes[`offers.${k}.${part}`] = o[part];
        for (const [k, n] of Object.entries(V.settle)) nodes[`settle.${k}`] = n;
        for (const [k, n] of Object.entries(V.recall)) nodes[`recall.${k}`] = n;
        for (const [k, n] of Object.entries(V.moodOpeners)) nodes[`mood.${k}`] = n;
        for (const p of V.persona.passions) expect(T.passion[p.id], p.id).toBeTruthy();
        for (const [name, node] of Object.entries(nodes)) {
            for (const m of MANNERS) {
                for (const s of STANCES) expect(VoiceLines.pool(node, [m, s, 'calm']).length, `${name} (${m}, ${s})`).toBeGreaterThanOrEqual(4);
            }
        }
    });

    it('gives a ruler at least four lines for every reply and topic, whatever their temper', () => {
        const D = LordVoice.data();
        const nodes = { greeting: D.greeting, farewell: D.farewell, grudge: D.grudge, kindness: D.kindness, warMany: D.affairs.warMany, warYou: D.affairs.warYou, askOath: D.affairs.askOath };
        for (const [k, n] of Object.entries(D.replies)) nodes[`replies.${k}`] = n;
        for (const [k, n] of Object.entries(D.opener)) nodes[`opener.${k}`] = n;
        for (const k of ['peace', 'war', 'famine', 'plague', 'rebellion']) nodes[`affairs.${k}`] = D.affairs[k];
        for (const [k, n] of Object.entries(D.affairs.crisis)) nodes[`crisis.${k}`] = n;
        for (const s of LORD_STANCES) nodes[`you.${s}`] = D.you[s];
        for (const [k, n] of Object.entries(D.fame)) nodes[`fame.${k}`] = n;
        for (const [k, n] of Object.entries(D.title)) nodes[`title.${k}`] = n;
        for (const [k, n] of Object.entries(D.serve)) nodes[`serve.${k}`] = n;
        for (const [k, n] of Object.entries(D.amends)) nodes[`amends.${k}`] = n;
        for (const [name, node] of Object.entries(nodes)) {
            for (const s of LORD_STANCES) {
                for (const t of TRAITS) expect(VoiceLines.pool(node, [s, t]).length, `${name} (${s}, ${t})`).toBeGreaterThanOrEqual(4);
            }
        }
        // Their recent deeds in their own words: every keyed deed is a real lordMemory deed
        for (const k of Object.keys(D.deeds)) expect(NPCLords.deedDef(k), k).toBeTruthy();
    });
});

describe('a rival head: the words change, and the talk leads somewhere', () => {
    it('says a topic differently from day to day, every placeholder filled', () => {
        const game = newGame(371);
        days(game, 2);
        const { player, world } = game;
        const { rival } = meet(game);
        rival.feud = 10;
        const seen = new Set();
        for (let i = 0; i < 12; i++) {
            world.day += 1;
            for (const id of ['business', 'family', 'passion', 'news']) {
                for (const l of RivalAudience.topic(player, world, rival, id).lines) {
                    expect(l).not.toMatch(/\{\w+\}/);
                    if (id === 'passion') seen.add(l);
                }
            }
        }
        expect(seen.size).toBeGreaterThan(2);
    }, 120000);

    it('a grievance of words: "what would settle it?" asks an apology, which costs renown and cools the feud', () => {
        const game = newGame(372);
        days(game, 1);
        const { player, world } = game;
        const { rival } = meet(game);
        rival.feud = 30;
        player.renown = 10;
        RivalHouses.remember(rival, world, 'insult');
        const res = RivalAudience.topic(player, world, rival, 'you');
        expect(res.follow.map(f => f.id)).toContain('settle');
        const s = RivalAudience.settle(player, world, rival);
        expect(s.kind).toBe('words');
        expect(RivalAudience.voice().settle.words.map(l => RivalAudience.fill(l, RivalAudience.vars(player, world, rival)))).toContain(s.line);
        expect(s.offer.kind).toBe('apology');
        const out = RivalAudience.accept(player, world, rival, s.offer);
        expect(out.success).toBe(true);
        expect(out.text).toBe('−3 renown; feud −12.');
        expect(player.renown).toBe(7);
        expect(rival.feud).toBe(18);
        expect(RivalHouses.recalls(rival, world, 'apology', 1)).toBe(true);
        // Asked once a day, and an apology is not asked for again so soon
        expect(RivalAudience.settleOpen(player, world, rival)).toBe(false);
        world.day += 1;
        expect(RivalAudience._settlement(player, world, rival).offer?.kind).not.toBe('apology');
    }, 120000);

    it('blood spilled: what would settle it is a blood price, and the follow-up only shows when an offer stands behind it', () => {
        const game = newGame(373);
        days(game, 1);
        const { player, world } = game;
        const { rival } = meet(game);
        rival.feud = 70;
        RivalHouses.remember(rival, world, 'attacked');
        const s = RivalAudience.settle(player, world, rival);
        expect(s.kind).toBe('blood');
        expect(s.offer.kind).toBe('bloodPrice');
        // In a truce, with nothing else they want, there is nothing to name: no follow-up
        world.day += 1;
        rival.truceUntil = world.day + 50;
        rival.feud = 20;
        rival.ambition = null;
        rival.gold = 99999;
        rival.memory = [];
        for (const r of RivalHouses.rivals(player)) if (r !== rival) RivalHouses.bond(rival, r, 100);
        expect(RivalAudience.settleOpen(player, world, rival)).toBe(false);
        expect(RivalAudience.topic(player, world, rival, 'you').follow).toEqual([]);
    }, 120000);

    it('an ambition leads to the offer that serves it: a word at court', () => {
        const game = newGame(374);
        days(game, 1);
        const { player, world } = game;
        const { rival } = meet(game);
        rival.feud = 10;
        rival.ambition = { id: 'favour', since: world.day };
        player.reputation = {};
        for (const k of world.kingdoms) player.reputation[k.id] = 30;
        const res = RivalAudience.topic(player, world, rival, 'business');
        expect(res.follow.map(f => f.id)).toContain('offer:speak');
        const o = RivalAudience.allOffers(player, world, rival).find(x => x.kind === 'speak');
        const rep = player.reputation[o.realmId];
        expect(RivalAudience.accept(player, world, rival, o).success).toBe(true);
        expect(player.reputation[o.realmId]).toBe(rep - 5);
    }, 120000);

    it('on the stage: the follow-up appears after the answer, opens the offer, and the deal is struck', async () => {
        const { ConversationScene } = await import('../ui/conversationScene.js');
        const game = newGame(375);
        days(game, 1);
        const { player, world } = game;
        const { rival, unit } = meet(game);
        rival.feud = 30;
        player.renown = 10;
        RivalHouses.remember(rival, world, 'insult');
        const scene = fakeScene();
        const spy = vi.spyOn(ConversationScene, 'open').mockImplementation((c) => { scene.cfg = c; return scene; });
        game.ui = { showNotification: vi.fn(), updateStats: vi.fn(), showCustomPanel: vi.fn(), hideCustomPanel: vi.fn() };
        ActionMenu._pendingAP = null;
        try {
            ActionMenu.showRivalHead(game, unit.id);
            expect(scene.list.some(c => /settle it/.test(c.label))).toBe(false);
            pick(scene, /What do you think of me, truly\?/);
            pick(scene, /What would settle it between us\?/);
            pick(scene, /I was wrong, and I unsay it/);
            expect(player.renown).toBe(7);
            expect(rival.feud).toBe(18);
            expect(scene.notes.some(n => /feud −12/.test(n))).toBe(true);
            // Spent: the follow-up is gone
            expect(scene.list.some(c => /settle it/.test(c.label))).toBe(false);
        } finally {
            spy.mockRestore();
        }
    }, 120000);
});

describe('a ruler: war and peace, your name, the realm, and how to serve', () => {
    function setup(seed) {
        const game = newGame(seed);
        days(game, 1);
        const { player, world } = game;
        const alive = world.kingdoms.filter(k => k.isAlive !== false && k.lord);
        const [k, e, o] = alive;
        for (const x of alive) x.wars = [];
        return { game, player, world, k, e, o };
    }

    it('a liege at war speaks of the war, and a vassal can swear to ride: a real promise, kept or broken by the campaign', () => {
        const { player, world, k, e } = setup(381);
        k.wars = [e.id];
        e.wars = [k.id];
        player.allegiance = k.id;
        const ctx = LordVoice.context(player, world, k, k.lord, 30);
        expect(ctx.keys).toEqual(expect.arrayContaining(['fav', 'liege', 'war']));
        expect(ctx.atWar).toBe(false);
        const aff = LordVoice.affairs(ctx);
        const enemy = Names.realm(e.name);
        expect(aff.lines.join(' ')).toContain(enemy);
        expect(aff.follow.map(f => f.id)).toEqual(['serve']);
        const sv = LordVoice.serve(ctx);
        expect(sv.offer).toMatchObject({ enemyId: e.id, days: CourtLetters.ridePromiseDays() });
        expect(sv.line).toContain(enemy);
        const res = LordVoice.swear(ctx, sv.offer);
        expect(res.success).toBe(true);
        const p = CourtLetters.state(player).promises.find(x => x.liegeId === k.id && x.enemyId === e.id);
        expect(p.due).toBe(world.day + res.days);
        expect(NPCLords.memoryOf(k.lord, world.day).some(m => m.key === 'call_answered')).toBe(true);
        // Sworn: no second promise for the same war, and the follow-up is gone
        const again = LordVoice.context(player, world, k, k.lord, 30);
        expect(LordVoice.serveOffer(again)).toBe(null);
        expect(LordVoice.affairs(again).follow).toEqual([]);
        expect(LordVoice.serve(again).line).toContain(enemy);
        // Broken when the term runs out with the war still on
        world.day = p.due;
        const out = { notices: [] };
        CourtLetters._promises(world, player, out);
        expect(out.notices.some(n => n.title === 'A Promise Broken')).toBe(true);
    }, 120000);

    it('a ruler at war with your side greets you as an enemy and takes no amends', () => {
        const { player, world, k, e } = setup(382);
        k.wars = [e.id];
        e.wars = [k.id];
        player.allegiance = k.id;
        NPCLords.rememberDeed(world, e.lord, 'threat');
        const ctx = LordVoice.context(player, world, e, e.lord, -20);
        expect(ctx.atWar).toBe(true);
        expect(LordVoice.data().greeting['!atWar'].map(l => VoiceLines.fill(l, ctx.vars)).some(l => LordVoice.greeting(ctx).includes(l))).toBe(true);
        expect(LordVoice.data().affairs.warYou.map(l => VoiceLines.fill(l, ctx.vars))).toContain(LordVoice.affairs(ctx).lines[0]);
        expect(LordVoice.affairs(ctx).follow).toEqual([]);
        expect(LordVoice.amendsOffer(ctx)).toBe(null);
        expect(LordVoice.data().amends.atWar.map(l => VoiceLines.fill(l, ctx.vars))).toContain(LordVoice.amends(ctx).line);
    }, 120000);

    it('the realm\'s troubles colour the talk: a rising, a famine', () => {
        const { player, world, k } = setup(383);
        world.peasantRevolts = world.peasantRevolts || { revolts: [], towns: {}, realms: {}, nextId: 1, stats: {} };
        world.peasantRevolts.revolts.push({ id: 99, kingdomId: k.id, leader: { name: 'Wat Tyler' }, townNames: ['Kettlebridge'] });
        world.activeEvents = (world.activeEvents || []).concat([{ id: 'famine', kingdomId: k.id }]);
        try {
            const ctx = LordVoice.context(player, world, k, k.lord, 0);
            expect(ctx.keys).toEqual(expect.arrayContaining(['rebellion', 'famine']));
            const said = LordVoice.affairs(ctx).lines.join(' ');
            expect(said).toMatch(/Kettlebridge/);
            expect(LordVoice.data().affairs.famine.map(l => VoiceLines.fill(l, ctx.vars)).some(l => said.includes(l))).toBe(true);
            // The aid they refuse in a rising says so
            const no = LordVoice.reply(ctx, 'aidNo');
            expect(no).not.toMatch(/\{\w+\}/);
        } finally {
            world.peasantRevolts.revolts.pop();
            world.activeEvents.pop();
        }
    }, 120000);

    it('every reply fills its words, whatever the ruler\'s temper', () => {
        const { player, world, k } = setup(384);
        for (const total of [80, 30, 0, -30, -80]) {
            const ctx = LordVoice.context(player, world, k, k.lord, total);
            for (const key of Object.keys(LordVoice.data().replies)) {
                const l = LordVoice.reply(ctx, key, { count: 5, office: 'Reeve', item: 'a silver cup', amount: '120' });
                expect(l.length, key).toBeGreaterThan(0);
                expect(l, key).not.toMatch(/\{\w+\}/);
            }
            for (const l of LordVoice.regard(ctx).lines) expect(l).not.toMatch(/\{\w+\}/);
            expect(LordVoice.farewell(ctx)).not.toMatch(/\{\w+\}/);
        }
    }, 120000);

    it('in the audience: a vassal asks how their lands fare, then how to serve, and swears to ride', async () => {
        const { ConversationScene } = await import('../ui/conversationScene.js');
        const { openLordAudience } = await import('../ui/actionMenu/lordAudience.js');
        const { game, player, world, k, e } = setup(386);
        k.wars = [e.id];
        e.wars = [k.id];
        player.allegiance = k.id;
        world.units.push({ id: 'lp-serve', type: 'lord_party', kingdomId: k.id, q: player.q, r: player.r });
        const scene = fakeScene();
        const spies = [
            vi.spyOn(ConversationScene, 'open').mockImplementation((c) => { scene.cfg = c; return scene; }),
            vi.spyOn(Languages, 'canAudience').mockReturnValue({ ok: true }),
            vi.spyOn(Coalitions, 'audienceRefused').mockReturnValue(null),
        ];
        game.ui = { showNotification: vi.fn(), updateStats: vi.fn() };
        ActionMenu._pendingAP = null;
        try {
            openLordAudience(game, 'lp-serve');
            expect(scene.list.some(c => /How can I serve/.test(c.label))).toBe(false);
            pick(scene, /How fare your lands, my lord\?/);
            expect(scene.said.join(' ')).toContain(Names.realm(e.name));
            pick(scene, /How can I serve, my lord\?/);
            pick(scene, /I swear it: I will ride against/);
            expect(CourtLetters.state(player).promises.some(p => p.liegeId === k.id && p.enemyId === e.id)).toBe(true);
            expect(scene.notes.some(n => /Realm Politics → Campaign/.test(n))).toBe(true);
            expect(scene.list.some(c => /How can I serve/.test(c.label))).toBe(false);
        } finally {
            for (const s of spies) s.mockRestore();
            world.units = world.units.filter(u => u.id !== 'lp-serve');
        }
    }, 120000);

    it('in the audience: what they make of you leads to amends, paid into the crown and remembered', async () => {
        const { ConversationScene } = await import('../ui/conversationScene.js');
        const { openLordAudience } = await import('../ui/actionMenu/lordAudience.js');
        const { game, player, world, k } = setup(385);
        world.units.push({ id: 'lp-amends', type: 'lord_party', kingdomId: k.id, q: player.q, r: player.r });
        NPCLords.rememberDeed(world, k.lord, 'threat');
        player.gold = 10000;
        const scene = fakeScene();
        const spies = [
            vi.spyOn(ConversationScene, 'open').mockImplementation((c) => { scene.cfg = c; return scene; }),
            vi.spyOn(Languages, 'canAudience').mockReturnValue({ ok: true }),
            vi.spyOn(Coalitions, 'audienceRefused').mockReturnValue(null),
        ];
        game.ui = { showNotification: vi.fn(), updateStats: vi.fn() };
        ActionMenu._pendingAP = null;
        try {
            openLordAudience(game, 'lp-amends');
            expect(scene.cfg.greeting).toContain(NPCLords.deedDef('threat').recall);
            pick(scene, /What do you make of me, my lord\?/);
            pick(scene, /How might I make amends\?/);
            const ctx = LordVoice.context(player, world, k, k.lord, 0);
            const price = LordVoice.amendsOffer(ctx).price;
            const treasury = k.treasury || 0;
            pick(scene, /gold in amends\.$/);
            expect(player.gold).toBe(10000 - price);
            expect(k.treasury || 0).toBeGreaterThan(treasury);
            expect(NPCLords.memoryOf(k.lord, world.day).some(m => m.key === 'amends_made')).toBe(true);
            expect(LordVoice.amendsOffer(LordVoice.context(player, world, k, k.lord, 0))).toBe(null);
            expect(scene.list.some(c => /make amends/.test(c.label))).toBe(false);
        } finally {
            for (const s of spies) s.mockRestore();
            world.units = world.units.filter(u => u.id !== 'lp-amends');
        }
    }, 120000);
});
