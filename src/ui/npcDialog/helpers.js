// npcDialog — helpers functions.
import { InnerMap } from '../../world/innerMap.js';
import { ActionMenu } from '../actionMenu.js';
import { NpcFamily } from '../../systems/npcFamily.js';
import { NpcDisposition } from '../../systems/npcDisposition.js';
import { NpcMemory } from '../../systems/npcMemory.js';
import { GREETINGS, RETURNING_GREETINGS, RESPECTFUL_GREETINGS, HOSTILE_GREETINGS, RUMORS, FAREWELLS, TIME_COMMENTS, WEATHER_COMMENTS, dialogData, jobTable } from '../npcDialog.data.js';
import { dialogState } from './shared.js';
import { Traits } from '../../systems/traits.js';
import { Chatter } from '../../systems/chatter.js';
import { ChurchDepth } from '../../systems/churchDepth.js';
import { NpcKnowledge } from '../../systems/npcKnowledge.js';
import { SocialSkills } from '../../systems/socialSkills.js';
import { Fame } from '../../systems/fame.js';
import { Hospitality } from '../../systems/hospitality.js';
import { Brawls } from '../../systems/brawls.js';
import { PitFights } from '../../systems/pitFights.js';
import { InnerMapBrawls } from '../innerMapBrawls.js';
// (their own day — mourning, hunger, a new baby, a fight, a feast — and their kin: systems/townsfolk.js, townWorship.js)
import { Townsfolk } from '../../systems/townsfolk.js';
import { TownWorship } from '../../systems/townWorship.js';

export function _mem(npc) {
    return NpcDisposition.getMemory(npc);
}

export function _dispositionLabel(d) {
    if (d >= 90) return { text: 'Devoted', color: '#4FC3F7', icon: '💙' };
    if (d >= 75) return { text: 'Friendly', color: '#66BB6A', icon: '😊' };
    if (d >= 55) return { text: 'Warm', color: '#A5D6A7', icon: '🙂' };
    if (d >= 40) return { text: 'Neutral', color: '#FFD54F', icon: '😐' };
    if (d >= 25) return { text: 'Wary', color: '#FF8A65', icon: '😒' };
    if (d >= 10) return { text: 'Unfriendly', color: '#EF5350', icon: '😠' };
    return { text: 'Hostile', color: '#D32F2F', icon: '🤬' };
}

export function _pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

export function _getTimeOfDay() {
    const h = InnerMap.timeOfDay || 8;
    if (h >= 5 && h < 12) return 'morning';
    if (h >= 12 && h < 17) return 'afternoon';
    if (h >= 17 && h < 21) return 'evening';
    return 'night';
}

export function _getWeather() {
    if (InnerMap.weather) return InnerMap.weather.type || 'clear';
    return 'clear';
}

export function _getSettlement() {
    if (!dialogState._game || !dialogState._game.world || !dialogState._game.player) return null;
    const tile = dialogState._game.world.getTile(dialogState._game.player.q, dialogState._game.player.r);
    return tile?.settlement || null;
}

export function _getKingdom() {
    const settlement = _getSettlement();
    const g = dialogState._game;
    if (!g || !g.world || !g.player) return null;
    // In town, the town's crown; out on the road, whoever holds the land
    const tile = settlement ? null : g.world.getTile(g.player.q, g.player.r);
    const kid = settlement ? settlement.kingdom : tile && tile.kingdom;
    if (kid == null) return null;
    return g.world.kingdoms?.find(k => k.id === kid) || null;
}

/**
 * Out on the open road (no town here): the roadhouse on this map, if any,
 * and whether this NPC keeps it — for systems/npcKnowledge.js aboutRoad.
 * Null in town.
 */
export function _roadContext(npc) {
    if (_getSettlement()) return null;
    const g = dialogState._game;
    if (!g || !g.world || !g.player) return null;
    const outer = InnerMap._outerMapState ? InnerMap._outerMapState.buildings : InnerMap.buildings;
    const b = (outer || []).find(x => x && x.establishmentId && (x.type === 'roadhouse' || x.type === 'inn'));
    const house = b ? Hospitality.get(g.world, g.player, b.establishmentId) : null;
    return { q: g.player.q, r: g.player.r, house, isKeeper: !!(b && npc && b.ownerId === npc.id) };
}

export function _skillCheck(skillName, difficulty) {
    if (!dialogState._game?.player) return false;
    const skillVal = dialogState._game.player.skills?.[skillName] || 0;
    const attrBonus = _getAttributeBonus(skillName);
    const total = skillVal + attrBonus;
    // Guaranteed pass if total >= difficulty, otherwise proportional chance
    if (total >= difficulty) return true;
    return Math.random() < (total / difficulty);
}

export function _getAttributeBonus(skillName) {
    if (!dialogState._game?.player) return 0;
    switch (skillName) {
        // (Persuasion's talk perk on top of charisma — systems/socialSkills.js)
        case 'diplomacy': return Math.floor((dialogState._game.player.charisma || 5) / 3) + SocialSkills.perk(dialogState._game.player, 'persuasion', 'talk');
        case 'combat': return Math.floor((dialogState._game.player.strength || 5) / 3);
        case 'stealth': return Math.floor((dialogState._game.player.luck || 5) / 4);
        case 'commerce': return Math.floor((dialogState._game.player.intelligence || 5) / 3);
        default: return 0;
    }
}

export function _getSkillTotal(skillName) {
    if (!dialogState._game?.player) return 0;
    return Math.round(((dialogState._game.player.skills?.[skillName] || 0) + _getAttributeBonus(skillName)) * 10) / 10;
}

export function _getPlayerTitle() {
    if (!dialogState._game?.player) return '';
    const pl = dialogState._game.player;
    if (pl.kingdomTitle === 'king' && pl.rulerTitle) return pl.rulerTitle;
    if (pl.kingdomTitle) return pl.kingdomTitle;
    if (dialogState._game.player.title && dialogState._game.player.title !== 'Nobody') return dialogState._game.player.title;
    return '';
}

export function _isPlayerRenowned() {
    if (!dialogState._game?.player) return false;
    // Celebrated or better here (systems/fame.js), or titled
    const settlement = _getSettlement();
    const stage = Fame.stageIn(dialogState._game.player, settlement ? settlement.kingdom : null);
    return stage.id === 'celebrated' || stage.id === 'legend' || (dialogState._game.player.renown || 0) >= 20 || !!_getPlayerTitle();
}

export function _getGreeting(npc) {
    const type = npc.type || 'villager';
    const mem = _mem(npc);
    // (one seed for this conversation: the same greeting if the dialog is reopened at once)
    const day = dialogState._game?.world?.day || 0;
    const seed = `${_npcKey(npc)}|greet|${day}|${mem.timesSpoken}`;
    const roll = (salt) => Chatter.hash(`${seed}|${salt}`);

    // Someone who saw you beat or kill someone in the street, or heard of it
    // (systems/streetCrime.js; worked out in _buildConversation)
    if (dialogState._street && dialogState._street.text) return dialogState._street.text;

    // Someone who saw you harm their kin or friend remembers it
    const grudge = NpcDisposition.grudgeLine(npc);
    if (grudge && mem.disposition < 40) return grudge;

    // A threatened NPC is afraid of you (or refuses to talk at all)
    const fear = NpcDisposition.threatReaction(npc);
    if (fear) return fear.text;

    // Under the Church's weight: an inquisitor's hearing, a banned crown, the player cast out, a saint's day (systems/churchDepth.js)
    {
        const dg = dialogState._game;
        const ds = dg && dg.world ? _getSettlement() : null;
        const dread = ds ? ChurchDepth.dreadLine(dg.world, ds, `${seed}|dread`, dg.player) : null;
        if (dread && roll('dread') < dread.chance) return dread.text;
    }

    // Word of who you have become travels ahead of you (earned traits)
    const traitLine = Traits.greetingLine(dialogState._game?.player, roll('trait'), roll('traitPick'));
    if (traitLine) return traitLine;

    // Your name here (systems/fame.js): the celebrated are hailed, the shunned spat at
    const fg = dialogState._game;
    if (fg && fg.player && fg.world) {
        const settlement = _getSettlement();
        const stage = settlement ? Fame.stageIn(fg.player, settlement.kingdom) : null;
        if (stage && stage.id !== 'stranger' && Chatter.hash(`${_npcKey(npc)}|fame|${fg.world.day || 0}|${mem.timesSpoken}`) < 0.35) {
            const line = Fame.greeting(fg.player, fg.world, settlement, `${_npcKey(npc)}|${mem.timesSpoken}`);
            if (line) return line;
        }
    }

    // Talk of what is happening in the world (systems/chatter.js): wars, sieges,
    // plague, sagas, the player's deeds and name. Only from those not hostile.
    if (mem.disposition >= 20) {
        if (Chatter.hash(`${_npcKey(npc)}|greet|${day}|${mem.timesSpoken}`) < Chatter.config().greetChance) {
            const chat = _chatterLine(npc, 'greet');
            if (chat) return chat.text;
        }
    }

    // Check for family reaction first — if player treated a relative well/poorly
    const familyReaction = NpcFamily.getFamilyReactionLine(npc, InnerMap.npcs || []);
    if (familyReaction && roll('family') < 0.6) {
        return familyReaction;
    }

    // Out on the road: a greeting for the road, not for a town street (systems/npcKnowledge.js)
    const road = _roadContext(npc);
    if (road && mem.disposition >= 20 && dialogState._game?.world) {
        const line = NpcKnowledge.roadGreeting(dialogState._game.world, npc, { ...road, seed: `${_npcKey(npc)}|roadgreet|${mem.timesSpoken}` });
        if (line) return line;
    }

    // Pick pool based on disposition and memory — a stranger's greeting by their trade
    // (data/npcDialog.json byJob), the warmer and colder ones by their type
    let pool;
    if (mem.disposition < 20) {
        pool = HOSTILE_GREETINGS[type] || HOSTILE_GREETINGS.villager;
    } else if (_isPlayerRenowned() && mem.disposition >= 50) {
        pool = RESPECTFUL_GREETINGS[type] || RESPECTFUL_GREETINGS.villager;
    } else if (mem.timesSpoken > 1 && mem.disposition >= 40 && !(jobTable(_jobOf(npc), 'greetings') && roll('own') < 0.4)) {
        pool = RETURNING_GREETINGS[type] || RETURNING_GREETINGS.villager;
    } else {
        pool = _linesFor(npc, 'greetings', GREETINGS);
    }

    let greeting = _seedPick(pool, `${seed}|pool`);

    // Sometimes add a family mention (20% for NPCs with families)
    if (roll('famMention') < 0.2 && mem.timesSpoken > 0) {
        const familyComment = NpcFamily.getFamilyComment(npc, InnerMap.npcs || []);
        if (familyComment) {
            greeting += ' ' + familyComment;
            return greeting;
        }
    }

    // Occasionally add a time-of-day or weather comment
    const tod = _getTimeOfDay();
    const weather = _getWeather();
    if (roll('tod') < 0.4 && TIME_COMMENTS[tod]) {
        greeting += ' ' + _seedPick(TIME_COMMENTS[tod], `${seed}|todPick`);
    } else if (roll('weather') < 0.3 && weather !== 'clear' && WEATHER_COMMENTS[weather]) {
        greeting += ' ' + _seedPick(WEATHER_COMMENTS[weather], `${seed}|weatherPick`);
    }

    return greeting;
}

/** A rumour from the old tables, by their trade first (byJob rumours), else their type. */
export function _getRumor(npcOrType, salt = '') {
    const npc = npcOrType && typeof npcOrType === 'object' ? npcOrType : { type: npcOrType || 'villager' };
    const pool = _linesFor(npc, 'rumours', RUMORS);
    return salt ? _seedPick(pool, `${_npcKey(npc)}|rumourTable|${salt}`) : _pick(pool);
}

function _npcKey(npc) {
    return npc && (npc.id != null ? npc.id : npc.name) || 'npc';
}

/** Their occupation (systems/townJobs.js id): the dressed NPC's, else the roster person's. */
export function _jobOf(npc) {
    if (!npc) return null;
    if (npc.job) return npc.job;
    const p = npc._person;
    return p && p.job && p.job.id ? p.job.id : null;
}

/**
 * The lines of a kind for this NPC: their trade's own (byJob[job][kind]),
 * else their type's from `typeTable`, else the villager's.
 */
export function _linesFor(npc, kind, typeTable) {
    const own = jobTable(_jobOf(npc), kind);
    if (own) return own;
    const type = (npc && npc.type) || 'villager';
    return (typeTable && (typeTable[type] || typeTable.villager)) || [''];
}

/** A pick from `arr` by a hash of `salt` (no draw on any RNG stream). */
export function _seedPick(arr, salt) {
    if (!Array.isArray(arr) || !arr.length) return '';
    return arr[Math.floor(Chatter.hash(String(salt)) * arr.length) % arr.length];
}

/**
 * A line about the world from this NPC (systems/chatter.js), chosen by the
 * situation here, who they are and who the player is. Deterministic per NPC,
 * day and conversation; avoids repeating what they already said. Null when
 * nothing fits.
 */
export function _chatterLine(npc, purpose) {
    const g = dialogState._game;
    if (!g || !g.world || !g.player || !npc) return null;
    const mem = _mem(npc);
    if (!Array.isArray(mem.chatterSaid)) mem.chatterSaid = [];
    const chat = Chatter.lineFor(g.world, g.player, {
        q: g.player.q, r: g.player.r, npc, disposition: mem.disposition,
        seed: `${_npcKey(npc)}|${purpose}|${mem.timesSpoken}|${mem.rumorsTold}`,
        exclude: mem.chatterSaid,
    });
    if (chat) {
        mem.chatterSaid.push(chat.id);
        if (mem.chatterSaid.length > 12) mem.chatterSaid.shift();
    }
    return chat;
}

/**
 * "What news?": the world's news first (most of the time), else a rumour
 * drawn from the world (systems/npcKnowledge.js rumourInfo: where it is, who
 * they had it from), else their trade's or type's old rumour table.
 * → { text, place (real: { q, r, name, kind, lairId? } | null), source }
 */
export function _getNews(npc) {
    const mem = _mem(npc);
    const g = dialogState._game;
    const day = g?.world?.day || 0;
    const salt = `${day}|${mem.rumorsTold}`;
    const settlement = _getSettlement();
    const source = (jobs) => (g && g.world ? NpcKnowledge.newsSource(g.world, settlement, npc, `${_npcKey(npc)}|src|${salt}`, jobs) : null);
    if (Chatter.hash(`${_npcKey(npc)}|news|${day}|${mem.rumorsTold}`) < Chatter.config().newsChance) {
        const chat = _chatterLine(npc, 'news');
        if (chat) return { text: chat.text, place: null, source: source(null) };
    }
    // A rumour drawn from the world as it is; the old table only when the world is quiet
    if (g && g.world && g.player) {
        if (!Array.isArray(mem.newsHeard)) mem.newsHeard = [];
        const r = NpcKnowledge.rumourInfo(g.world, g.player, npc, { settlement, seed: `${_npcKey(npc)}|rumour|${salt}`, exclude: mem.newsHeard });
        if (r) {
            mem.newsHeard.push(r.text);
            if (mem.newsHeard.length > 8) mem.newsHeard.shift();
            return r;
        }
    }
    return { text: _getRumor(npc, salt), place: null, source: source(null) };
}

/**
 * How much news they have left for the player today (data/npcDialog.json
 * news.perDay): a new day, a new budget — what they have heard renews.
 * → { left, told, perDay }
 */
export function _newsLeft(npc) {
    const mem = _mem(npc);
    const day = dialogState._game?.world?.day || 0;
    const perDay = (dialogData().news || {}).perDay || 3;
    const told = mem.newsDay === day ? (mem.newsToday || 0) : 0;
    return { left: Math.max(0, perDay - told), told, perDay };
}

/** Count one piece of news told today. */
export function _noteNewsTold(npc) {
    const mem = _mem(npc);
    const day = dialogState._game?.world?.day || 0;
    if (mem.newsDay !== day) { mem.newsDay = day; mem.newsToday = 0; }
    mem.newsToday++;
    mem.rumorsTold = (mem.rumorsTold || 0) + 1;
}

/** The world around the NPC in plain sentences, for the LLM voice's prompt. */
export function _worldContext(npc) {
    const g = dialogState._game;
    if (!g || !g.world || !g.player) return '';
    const mem = _mem(npc);
    const facts = Chatter.promptFacts(Chatter.context(g.world, g.player, { q: g.player.q, r: g.player.r, npc, disposition: mem.disposition }));
    return [facts, ..._ownFights(npc, g.world)].filter(Boolean).join(' ');
}

/**
 * The fights this person was in, for the AI voice: one on the street now, the
 * brawls they were in lately and the grudges they hold (systems/brawls.js
 * selfLines). Without this they cannot say why they were fighting.
 */
function _ownFights(npc, world) {
    const day = world && Number.isFinite(world.day) ? world.day : 0;
    let live = null;
    try { live = InnerMapBrawls.liveFightOf(npc); } catch { live = null; }
    const lf = npc && npc._lastFight;
    if (!live && lf && lf.foe && day - (lf.d || 0) <= 2) {
        live = { foe: lf.foe, cause: lf.cause };
    }
    let lines = [];
    try { lines = Brawls.selfLines(world, _getSettlement(), npc && npc._person, day, live); } catch { lines = []; }
    // (the pit: their record, the belt, the men they killed in it, the book they keep — systems/pitFights.js)
    try { lines = lines.concat(PitFights.selfLines(world, _getSettlement(), npc && npc._person)); } catch { /* no pit */ }
    if (!lines.length) return [];
    return ['Your own fights:', ...lines, 'If asked about a fight, answer from this, in your own voice: own it, justify it, or play it down, but do not pretend it did not happen.'];
}

/**
 * What this NPC remembers of the player, for the local model's prompt
 * (systems/npcBrain.js): the dialog memory NpcDisposition already keeps
 * (npc._dialogMemory) put into words, weightiest first. [] for a stranger.
 */
export function _memoryLines(npc) {
    const mem = npc && npc._dialogMemory;
    if (!mem) return [];
    const out = [];
    if (mem.threatened) out.push('the player once threatened you');
    if (mem.giftsReceived > 0) out.push(mem.giftsReceived > 1 ? `the player has given you ${mem.giftsReceived} gifts` : 'the player once gave you a gift');
    if (mem.flattered) out.push('the player has flattered you before');
    // (timesSpoken already counts this conversation — the dialog counts it on opening)
    const before = (mem.timesSpoken || 0) - 1;
    if (before > 1) out.push(`you have spoken with the player ${before} times before`);
    else if (before === 1) out.push('you have met the player once before');
    if (mem.lastAction && typeof mem.lastAction === 'string') out.push(`last time, the player chose to ${mem.lastAction.replace(/_/g, ' ')}`);
    // The deeds of the player's House this person (and their family) remember, strongest first (systems/npcMemory.js)
    const g = dialogState._game;
    if (g && g.player && npc._person) out.push(...NpcMemory.llmLines(g.world, npc, g.player, 3));
    return out;
}

export function _getFarewell(npcOrType) {
    const npc = npcOrType && typeof npcOrType === 'object' ? npcOrType : { type: npcOrType || 'villager' };
    return _pick(_linesFor(npc, 'farewells', FAREWELLS));
}

/**
 * How this person is today, from their own life on the roll (systems/
 * townsfolk.js, townJobs.js, brawls.js, townWorship.js): [{ kind, line, says }]
 * strongest first — line: what shows in their greeting (data/npcDialog.json
 * state.*), says: the same for the AI voice. [] for a stranger off the roll.
 */
export function _stateOf(npc) {
    const g = dialogState._game;
    const world = g && g.world;
    const p = npc && npc._person;
    const folk = npc && npc._folk;
    const day = (world && world.day) || 0;
    const S = dialogData().state || {};
    const key = `${_npcKey(npc)}|state|${day}`;
    const line = (kind, vars = {}) => _seedPick(S[kind] || [], `${key}|${kind}`).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
    const out = [];
    if (p && folk) {
        // Mourning: a spouse, a parent or a child buried this last month
        const loss = (p.log || []).slice().reverse().find(e => e && ['widowed', 'parentDied', 'childDied'].includes(e.k) && day - e.d <= 30);
        if (loss) {
            const who = Townsfolk.get(folk, loss.o);
            const rel = loss.k === 'widowed' ? 'spouse' : loss.k === 'parentDied' ? 'parent' : 'child';
            const kin = who ? Townsfolk.kinWord(who, rel) : rel;
            const name = who ? who.first : '';
            out.push({ kind: 'grieving', line: line('grieving', { kin, name }), says: `You are in mourning: your ${kin} ${name} died lately.` });
        }
        if (npc.gaunt || p.starve) out.push({ kind: 'gaunt', line: line('gaunt'), says: 'You are gaunt with hunger; there has not been enough to eat for a season.' });
        else if (p.hungry != null && day - p.hungry < 2) out.push({ kind: 'hungry', line: line('hungry'), says: 'You have not eaten today.' });
        if (p.brawled && Number.isFinite(p.brawled.d) && day - p.brawled.d <= 1) out.push({ kind: 'sore', line: line('sore'), says: 'You are bruised and sore from a fight yesterday.' });
        const baby = (p.kids || []).some(id => { const k = Townsfolk.get(folk, id); return k && k.died == null && day - k.born < 90; });
        if (baby) out.push({ kind: 'tired', line: line('tired'), says: 'You are worn out: a new baby keeps the house up at night.' });
    }
    // A feast of the year (systems/townWorship.js)
    const feast = TownWorship.feast(day);
    if (feast && feast.name) out.push({ kind: 'feast', line: line('feast', { feast: feast.name }), says: `Today is ${feast.name}, a feast day.` });
    // At their work: in the field, or in the shop they work in while you stand in it
    const ib = InnerMap._insideBuilding;
    const atWork = !!(npc && (npc._field || (npc._work && ib && ib.q === npc._work.q && ib.r === npc._work.r)));
    if (atWork) out.push({ kind: 'atWork', line: line('atWork'), says: 'You are at your work right now, and busy.' });
    return out;
}

/**
 * Who this person is, for the AI voice (systems/npcBrain.js identity): their
 * work, their family, how they are today, and who the player is here — the
 * rank they hold and the name they have. One short paragraph ('' for none).
 */
export function _identity(npc) {
    const g = dialogState._game;
    const parts = [];
    const job = npc && (npc.roleTitle || _jobOf(npc));
    if (job) parts.push(`You work as ${/^[aeiou]/i.test(job) ? 'an' : 'a'} ${String(job).replace(/_/g, ' ')}.`);
    const fam = g && g.world ? Townsfolk.familyLines(npc, g.world) : null;
    if (fam) parts.push(fam.split(/(?<=\.)\s+/).slice(0, 4).join(' '));
    for (const s of _stateOf(npc)) parts.push(s.says);
    if (g && g.player) {
        const title = _getPlayerTitle();
        const settlement = _getSettlement();
        const stage = Fame.stageIn(g.player, settlement ? settlement.kingdom : null);
        parts.push(`The player is ${title ? `${/^[aeiou]/i.test(title) ? 'an' : 'a'} ${title}` : 'a commoner, no lord'}${stage && stage.label ? `; here their name is ${String(stage.label).toLowerCase()}${stage.blurb ? ` (${stage.blurb.replace(/\.$/, '')})` : ''}` : ''}.`);
    }
    return parts.join(' ');
}

/** The family lines and today's state, as the free-talk persona's sentences (systems/npcChat.js townSubject). */
export function _personaFacts(npc) {
    const g = dialogState._game;
    const fam = g && g.world ? Townsfolk.familyLines(npc, g.world) : null;
    return {
        family: fam ? [`Your family, as you would tell it: ${fam}`] : [],
        situation: _stateOf(npc).map(s => s.says),
    };
}
