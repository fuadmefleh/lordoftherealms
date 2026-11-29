// The street conversation, reworked: lines by trade (data/npcDialog.json),
// promises in threat and flattery lines kept with real places, news that
// renews each day and can be followed up (where, and who said it), favours
// asked out of the town's real troubles, gossip read off the roll, the
// language gate for every choice, the AI told who the NPC really is, and
// disposition settling between visits. Seeded worlds from the playtest harness.

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { NpcDisposition, THREAT_REWARDS, FLATTER_REWARDS } from '../systems/npcDisposition.js';
import { NpcKnowledge } from '../systems/npcKnowledge.js';
import { NpcFamily } from '../systems/npcFamily.js';
import { NpcChat } from '../systems/npcChat.js';
import { NpcBrain } from '../systems/npcBrain.js';
import { Chatter } from '../systems/chatter.js';
import { Quests } from '../systems/quests.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { OutlawLairs } from '../systems/outlawLairs.js';
import { Brawls } from '../systems/brawls.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { THREAT_SUCCESS, FLATTER_SUCCESS, GREETINGS, NPC_QUEST_HOOKS, dialogData, jobTable } from '../ui/npcDialog.data.js';
import { dialogState, _say } from '../ui/npcDialog/shared.js';
import { _linesFor, _newsLeft, _noteNewsTold, _getNews, _stateOf, _identity } from '../ui/npcDialog/helpers.js';
import { _gateByTongue } from '../ui/npcDialog/render.js';
import { _questHooksFor } from '../ui/npcDialog/choices.js';
import { loadData, newGame, endDay } from './playtest/harness.js';

beforeAll(async () => { await loadData(); });

/** A seeded game a few days in, standing in a town with a roster. */
function townGame(seed = 7, days = 3) {
    const game = newGame(seed);
    for (let i = 0; i < days; i++) endDay(game);
    const { world, player } = game;
    const tile = world.getTile(player.q, player.r);
    const s = tile.settlement;
    Townsfolk.attach(s, world, [
        { id: 1, type: 'farmer', name: 'Brom', age: 44, gender: 'male', childIds: [2], spouseId: 4 },
        { id: 2, type: 'villager', name: 'Finn', age: 15, gender: 'male', parentIds: [1, 4] },
        { id: 3, type: 'merchant', name: 'Ada', age: 30, gender: 'female' },
        { id: 4, type: 'villager', name: 'Greta', age: 41, gender: 'female', childIds: [2], spouseId: 1 },
        { id: 5, type: 'guard', name: 'Holt', age: 35, gender: 'male' },
    ], { q: s.q, r: s.r });
    const folk = s.folk;
    const person = (first) => folk.people.find(p => p.first === first);
    const npcFor = (p, extra = {}) => {
        const n = { id: `npc${p.id}`, icon: '🙂' };
        Townsfolk.dress(n, p, folk, world);
        return Object.assign(n, extra);
    };
    return { ...game, s, folk, person, npcFor };
}

/** Open the dialog's shared state on an NPC, with no overlay (nothing is drawn). */
function openOn(game, npc) {
    dialogState._active = true;
    dialogState._game = { ...game, ui: { showNotification() {}, updateStats() {} } };
    dialogState._npc = npc;
    dialogState._lines = [{ speaker: npc.name, text: 'Hello.', isNpc: true }];
    dialogState._lineIndex = 0;
    dialogState._overlay = null;
    dialogState._tongue = null;
}

beforeEach(() => {
    dialogState._active = false;
    dialogState._game = null;
    dialogState._npc = null;
    dialogState._lines = [];
});

describe('lines by trade, from the data', () => {
    it('every occupation has its own greetings, farewells and rumours, read through DataLoader', () => {
        const jobs = Object.keys(DataLoader._gamedata.townJobs.occupations);
        expect(jobs.length).toBeGreaterThanOrEqual(30);
        for (const j of jobs) {
            expect((jobTable(j, 'greetings') || []).length, j).toBeGreaterThanOrEqual(4);
            expect((jobTable(j, 'farewells') || []).length, j).toBeGreaterThanOrEqual(3);
            expect((jobTable(j, 'rumours') || []).length, j).toBeGreaterThanOrEqual(3);
        }
        // the old tables are views of the data (byType), iterable as before
        expect(GREETINGS.villager).toEqual(dialogData().byType.greetings.villager);
        expect(Object.keys(NPC_QUEST_HOOKS)).toContain('child');
    });

    it('a miller dressed as a farmer speaks as a miller; with no trade, as their type', () => {
        const miller = { type: 'farmer', job: 'miller' };
        expect(_linesFor(miller, 'greetings', GREETINGS)).toBe(jobTable('miller', 'greetings'));
        expect(_linesFor({ type: 'guard' }, 'greetings', GREETINGS)).toBe(GREETINGS.guard);
        expect(_linesFor({ type: 'nobody' }, 'greetings', GREETINGS)).toBe(GREETINGS.villager);
    });

    it('chatter lines can be keyed to a trade, and the data still validates', () => {
        const ctx = { occupation: 'villager', job: 'miller' };
        expect(Chatter._test('occupation', ['miller'], ctx)).toBe(true);
        expect(Chatter._test('occupation', ['villager'], ctx)).toBe(true);
        expect(Chatter._test('occupation', ['guard'], ctx)).toBe(false);
        expect(Chatter.validate()).toEqual([]);
    });
});

describe('every promise kept', () => {
    it('each threat and flattery line has a reward of its own', () => {
        for (const [type, lines] of Object.entries(THREAT_SUCCESS)) {
            if (type === 'threatEmpty') continue;
            expect(THREAT_REWARDS[type], type).toBeDefined();
            expect(THREAT_REWARDS[type].length, type).toBe(lines.length);
        }
        for (const list of Object.values(FLATTER_REWARDS)) for (const spec of list) expect(spec).not.toBeNull();
        expect(Object.keys(FLATTER_SUCCESS).length).toBe(Object.keys(FLATTER_REWARDS).length);
    });

    it('a cowed farmer names the real lair close by and it goes on the map — no coin', () => {
        const g = townGame();
        // (a band of our own, two hexes out: the nearest the farmer can name)
        if (!g.player.outlawLairs) g.player.outlawLairs = { lairs: [] };
        const lair = { id: 'test-lair', name: 'Crow Hollow', q: g.s.q + 2, r: g.s.r, status: 'active', known: false };
        g.player.outlawLairs.lairs.unshift(lair);
        const npc = g.npcFor(g.person('Brom'), { type: 'farmer' });
        const gold = g.player.gold;
        const out = NpcDisposition.resolveThreat(npc, g.player, true, g.world, { lineIndex: 0, type: 'farmer' });
        expect(out.reward.kind).toBe('lair');
        expect(out.reward.vars.lair).toBe('Crow Hollow');
        expect(lair.known).toBe(true);
        expect(g.player.gold).toBe(gold);
    });

    it('with no outlaws about, the threatened say so instead of a made-up camp', () => {
        const npc = { name: 'Tam', type: 'farmer' };
        const p = { gold: 0, q: 0, r: 0 };
        Utils.setSeed(3);
        const out = NpcDisposition.resolveThreat(npc, p, true, null, { lineIndex: 0, type: 'farmer' });
        expect(out.reward.kind).toBe('none');
        expect(out.reward.line).toMatch(/quiet|Not round here/);
    });

    it('a merchant flattered names what really is cheap and dear in the market here', () => {
        const g = townGame();
        const s = g.s;
        if (!s.market) return;
        const npc = g.npcFor(g.person('Ada'), { type: 'merchant' });
        const res = NpcDisposition.flatterReward(npc, 0, { player: g.player, world: g.world, settlement: s, type: 'merchant' });
        const tip = NpcKnowledge.marketTip(s);
        if (tip.glut && tip.short) {
            expect(res.kind).toBe('market');
            expect(res.vars.short).toBe(tip.short);
        } else {
            expect(res.line).toBeTruthy();
        }
    });

    it('secrets differ from one person to the next, and so do refusals', () => {
        const spots = new Set();
        const refusals = new Set();
        for (let i = 0; i < 12; i++) {
            const npc = { id: `n${i}`, type: 'villager', job: ['miller', 'smith', 'fisher', null][i % 4] };
            spots.add(NpcDisposition._hidingSpot(npc));
            refusals.add(NpcDisposition.persuadeRefusal(npc, i));
        }
        expect(spots.size).toBeGreaterThan(2);
        expect(refusals.size).toBeGreaterThan(2);
        expect(NpcDisposition.persuadeRefusal({ id: 1, type: 'guard', job: 'guard' }, 'x')).toBeTruthy();
    });
});

describe('time apart', () => {
    it('feeling settles toward 50 between visits, a little at a time and never past it; a grudge does not cool', () => {
        const friend = { id: 'a' };
        const m = NpcDisposition.getMemory(friend);
        m.disposition = 80;
        NpcDisposition.drift(friend, 10);
        expect(m.disposition).toBe(80);
        NpcDisposition.drift(friend, 40);
        expect(m.disposition).toBeLessThan(80);
        expect(m.disposition).toBeGreaterThanOrEqual(50);
        // (years apart cool a friendship by at most drift.maxStep in one go)
        const was = m.disposition;
        NpcDisposition.drift(friend, 4000);
        expect(m.disposition).toBe(Math.max(50, was - dialogData().drift.maxStep));
        for (let d = 5000; d < 9000; d += 1000) NpcDisposition.drift(friend, d);
        expect(m.disposition).toBe(50);
        const foe = { id: 'b' };
        const f = NpcDisposition.getMemory(foe);
        f.disposition = 20; f.grudge = { victimName: 'Tom' };
        NpcDisposition.drift(foe, 1);
        NpcDisposition.drift(foe, 200);
        expect(f.disposition).toBe(20);
    });
});

describe('news', () => {
    it('a few pieces a day, and a new day brings more', () => {
        const g = townGame();
        const npc = g.npcFor(g.person('Greta'));
        openOn(g, npc);
        const per = _newsLeft(npc).perDay;
        for (let i = 0; i < per; i++) _noteNewsTold(npc);
        expect(_newsLeft(npc).left).toBe(0);
        g.world.day += 1;
        expect(_newsLeft(npc).left).toBe(per);
    });

    it('a rumour says where (a real place) and who it came from (a real neighbour)', () => {
        const g = townGame();
        let placed = 0;
        let sourced = 0;
        for (let i = 0; i < 10; i++) {
            const r = NpcKnowledge.rumourInfo(g.world, g.player, { id: i, type: 'villager' }, { settlement: g.s, seed: `r${i}` });
            if (!r) continue;
            if (r.place) {
                placed++;
                expect(Number.isFinite(r.place.q) && Number.isFinite(r.place.r)).toBe(true);
            }
            if (r.source && r.source.real) {
                sourced++;
                expect(g.folk.people.some(p => Townsfolk.name(p) === r.source.name)).toBe(true);
            }
        }
        expect(placed + sourced).toBeGreaterThan(0);
    });

    it('the dialog news carries its place and source, and does not repeat itself while there is more', () => {
        const g = townGame();
        const npc = g.npcFor(g.person('Brom'));
        openOn(g, npc);
        const seen = [];
        for (let i = 0; i < 3; i++) {
            const n = _getNews(npc);
            expect(typeof n.text).toBe('string');
            expect('place' in n && 'source' in n).toBe(true);
            seen.push(n.text);
            _noteNewsTold(npc);
        }
        expect(new Set(seen).size).toBeGreaterThan(1);
    });
});

describe('favours from the town as it is', () => {
    it('a market short of something asks for it — and the task is to bring that good', () => {
        const g = townGame();
        const s = g.s;
        if (!s.market) return;
        const short = SettlementMarket.worstShortage(s, 1.6);
        if (!short) return;
        const npc = g.npcFor(g.person('Ada'), { type: 'merchant' });
        const hooks = NpcKnowledge.worldHooks(g.world, g.player, npc, s, 'x');
        const h = hooks.find(x => x.real === 'shortage');
        expect(h).toBeTruthy();
        g.player.quests = null;
        const res = Quests.createNpcTask(g.player, h, npc, g.world);
        expect(res.success).toBe(true);
        expect(res.quest.objectives[0].type).toBe('deliver_item');
        expect(res.quest.objectives[0].item).toBe(short.id);
    });

    it('a parent may ask after their own child, by name', () => {
        const g = townGame();
        const npc = g.npcFor(g.person('Brom'));
        const kin = NpcKnowledge.worldHooks(g.world, g.player, npc, g.s, 'k').find(x => x.real === 'kin');
        expect(kin).toBeTruthy();
        expect(kin.text).toContain('Finn');
    });

    it('the dialog offers the town\'s, the trade\'s and the type\'s hooks; a child and a beggar have some', () => {
        const g = townGame();
        openOn(g, g.npcFor(g.person('Finn'), { type: 'child' }));
        expect(_questHooksFor(dialogState._npc).length).toBeGreaterThan(0);
        expect(NPC_QUEST_HOOKS.beggar.length).toBeGreaterThan(0);
    });
});

describe('what they say of one another', () => {
    it('gossip names a real spouse and a real grudge from the brawls', () => {
        const g = townGame();
        const brom = g.npcFor(g.person('Brom'));
        const ada = g.npcFor(g.person('Ada'));
        Brawls.addFeud(g.s, g.person('Brom').id, g.person('Holt').id, 'debt', g.world.day, 60);
        const facts = NpcKnowledge.personFacts(g.world, ada, brom, g.player, 's');
        expect(facts.join(' ')).toContain('Holt');
        expect(facts.join(' ')).toContain('Greta');
        const line = NpcFamily.getGossipAbout(ada, brom, { seed: 's', facts });
        expect(line).toContain('Holt');
        // the same seed, the same words; no draw on the shared RNG
        Utils.setSeed(5);
        const before = Utils.random();
        Utils.setSeed(5);
        expect(NpcFamily.getGossipAbout(ada, brom, { seed: 's', facts })).toBe(line);
        expect(Utils.random()).toBe(before);
    });
});

describe('one way to say a line', () => {
    it('_say: the line, the goodwill (through the multiplier), the last dealing and what they remember', () => {
        const g = townGame();
        const npc = g.npcFor(g.person('Greta'));
        openOn(g, npc);
        const m = NpcDisposition.getMemory(npc);
        m.disposition = 50;
        _say('test_ask', 'Hello there.', () => ({ text: 'And to you.', change: 4, remember: 'they said hello' }));
        expect(dialogState._lines.slice(-2).map(l => l.text)).toEqual(['Hello there.', 'And to you.']);
        expect(m.disposition).toBeGreaterThan(50);
        expect(m.lastAction).toBe('test_ask');
        expect(m.memories.some(x => x.text === 'they said hello')).toBe(true);
    });

    it('_say turns a question away from someone who dislikes the player', () => {
        const g = townGame();
        const npc = g.npcFor(g.person('Holt'));
        openOn(g, npc);
        NpcDisposition.getMemory(npc).disposition = 5;
        const line = _say('ask_hearts', 'Who\'s sweet on whom?', () => ({ text: 'SECRET' }), { topic: 'people' });
        expect(line.text).not.toBe('SECRET');
    });
});

describe('the language gate', () => {
    it('with no words, only gestures; broken, simple things too; an interpreter lets all through', () => {
        const choices = [
            { label: 'farewell', action: 'farewell' },
            { label: 'news', action: 'ask_rumor' },
            { label: 'talk freely', needs: 'words', onPick() {} },
            { label: 'buy', needs: 'gesture', onPick() {} },
            { label: 'haggle', needs: 'simple', onPick() {} },
            { label: 'unmarked', onPick() {} },
        ];
        const none = _gateByTongue(choices, { level: { id: 'none' } }).map(c => c.label);
        expect(none).toEqual(['farewell', 'buy']);
        const broken = _gateByTongue(choices, { level: { id: 'broken' } }).map(c => c.label);
        expect(broken).toEqual(['farewell', 'news', 'buy', 'haggle']);
        expect(_gateByTongue(choices, { via: 'translator', level: { id: 'none' } })).toBeNull();
        expect(_gateByTongue(choices, null)).toBeNull();
    });

    it('the free-talk persona knows the gap, the family and the day', () => {
        const p = { name: 'Rowan', gender: 'male', q: 0, r: 0, gold: 10 };
        const npc = { id: 't1', name: 'Wren', type: 'villager', personalityTraits: ['jovial'] };
        const who = NpcChat.townSubject(p, npc, {
            place: 'Riptide', family: ['Your family: a husband, Tom.'], situation: ['You have not eaten today.'],
            tongue: { language: 'Old Vellish', level: 'none', translator: null },
        });
        const sheet = NpcChat.persona(p, { day: 3, season: 'spring' }, who);
        expect(sheet).toContain('Old Vellish');
        expect(sheet).toContain('a husband, Tom');
        expect(sheet).toContain('not eaten today');
        expect(who.traits).toEqual(['jovial']);
    });
});

describe('the AI is told who they are', () => {
    it('the line prompt reads a street NPC\'s personalityTraits and their identity', () => {
        const msgs = NpcBrain._buildLinePrompt({ firstName: 'Wren', personalityTraits: ['stern', 'kind'] }, {
            topic: 'a greeting', says: 'Good day.', identity: 'You work as a miller. You are mourning your father.',
        });
        const user = msgs.map(m => m.content).join('\n');
        expect(user).toContain('stern, kind');
        expect(user).toContain('You work as a miller');
    });

    it('the dialog builds that identity from the roll: trade, family, today, the player\'s rank', () => {
        const g = townGame();
        const npc = g.npcFor(g.person('Brom'));
        openOn(g, npc);
        const p = g.person('Brom');
        p.hungry = g.world.day;
        const st = _stateOf(npc);
        expect(st.some(x => x.kind === 'hungry')).toBe(true);
        const id = _identity(npc);
        expect(id).toContain('Greta');
        expect(id).toContain('not eaten');
        expect(id).toMatch(/The player is/);
    });
});

describe('the greeting', () => {
    it('opens with at most two of the things they have to say, then the greeting', async () => {
        const { _buildConversation } = await import('../ui/npcDialog/render.js');
        const g = townGame();
        const npc = g.npcFor(g.person('Greta'));
        openOn(g, npc);
        const m = NpcDisposition.getMemory(npc);
        // owed coin long overdue, a new title, and hungry today: three things to say
        m.timesSpoken = 2;
        m.playerTitle = 'Nobody';
        m.owed = { amount: 20, due: 1, asked: 0 };
        g.player.title = 'Knight';
        g.person('Greta').hungry = g.world.day;
        _buildConversation(npc);
        const text = dialogState._lines[0].text;
        expect(typeof text).toBe('string');
        expect(text).not.toMatch(/\{\w+\}/);
        const said = [/congratulations/.test(text), /eaten|Lean times|growls/.test(text), /owe|coin|gold/i.test(text)].filter(Boolean).length;
        expect(said).toBeLessThanOrEqual(2);
    });
});
