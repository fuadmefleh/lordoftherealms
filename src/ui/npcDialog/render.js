// npcDialog — render functions.
import { InnerMap } from '../../world/innerMap.js';
import { ActionMenu } from '../actionMenu.js';
import { NpcFamily } from '../../systems/npcFamily.js';
import { NpcBrain } from '../../systems/npcBrain.js';
import { NpcDisposition } from '../../systems/npcDisposition.js';
import { Quests } from '../../systems/quests.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { NpcMemory } from '../../systems/npcMemory.js';
import { HouseQuests } from '../../systems/houseQuests.js';
import { NpcTasks } from '../../systems/npcTasks.js';
import { NpcKnowledge } from '../../systems/npcKnowledge.js';
import { Relationships } from '../../systems/relationships.js';
import { Fame } from '../../systems/fame.js';
import { StreetCrime } from '../../systems/streetCrime.js';
import { Languages } from '../../systems/languages.js';
import { LanguageDepth } from '../../systems/languageDepth.js';
import { Cultures } from '../../world/cultures.js';
import { _suspectChoices } from './suspect.js';
import { _witchChoices } from './witchcraft.js';
import { _heartChoices } from './hearts.js';
// (their work, your service, the church: systems/townJobs.js, systems/townWorship.js)
import { _workChoices } from './work.js';
import { _harbourChoices } from './harbour.js';
import { _guestChoices } from './guests.js';
import { _darkChoices } from './darkDeeds.js';
import { _feudChoices } from './bloodFeud.js';
import { _schoolChoices } from './schooling.js';
import { _waresChoices, _pedlarEmptyChoice } from './wares.js';
import { dialogData } from '../npcDialog.data.js';
import { dialogState } from './shared.js';
import { renderChoiceGrid, formatSpokenLine } from '../conversationScene.js';
import { NpcDialog } from './index.js'; // call-time facade ref (ESM cycle-safe)
import { _mem, _dispositionLabel, _getSettlement, _getKingdom, _getSkillTotal, _getPlayerTitle, _getGreeting, _worldContext, _memoryLines, _newsLeft, _stateOf, _identity } from './helpers.js';
import { _handleChoice, _updateDispositionBar, _taskChoice, _startFreeTalk, _renderFreeTalk, _questHooksFor } from './choices.js';
import { NpcChat } from '../../systems/npcChat.js';
import { IllnessPlayer } from '../../systems/illnessPlayer.js';
import { Hearsay } from '../../systems/hearsay.js';
import { Names } from '../../core/names.js';
// (the tongueless talk by signs, the blind turn to your voice; what they make of your own losses — systems/maimMarks.js, maiming.js)
import { MaimMarks } from '../../systems/maimMarks.js';
import { PenalLabour } from '../../systems/penalLabour.js';
import { Maiming } from '../../systems/maiming.js';

/**
 * The tongue the NPC speaks and what the player makes of it (systems/
 * languages.js): { lang, name, value, level, via, share } — null when there
 * is no gap (a shared tongue, the wilds, your own kin, a save from before
 * languages).
 */
function _tongueOf(npc) {
    const g = dialogState._game;
    const p = g && g.player;
    if (!p || !p.languages || !g.world || !InnerMap.currentWorldTile) return null;
    // Your own clan and kin speak your mother tongue
    if (npc && (npc.isKin || npc.campHub)) return null;
    // (systems/languageDepth.js talkTongue: the realm's dialect, the market pidgin of a port, and each kind of
    // words apart: a guard's talk is military, a priest's religious, a lord's courtly)
    const t = LanguageDepth.talkTongue(p, g.world, InnerMap.currentWorldTile, npc);
    if (!t || (t.minValue >= 80 && t.value >= 80)) return null;
    return { ...t, translator: t.via === 'translator' && p.translator ? p.translator.name : null };
}

/** The tongue between you as the free-talk persona hears of it (systems/npcChat.js tongueLine), or null. */
export function _tongueGap() {
    const t = dialogState._tongue;
    if (!t) return null;
    return { language: t.name, level: t.level && t.level.id, translator: t.via === 'translator' ? (t.translator || 'An interpreter') : null };
}

/**
 * Text as the player hears it from `line`'s speaker (a streamed line as it
 * grows, before it is the line's text): garbled where they lack the tongue.
 */
function _heardText(text, line) {
    if (!line || !line.isNpc) return text;
    if (dialogState._mute && line !== dialogState._lines[0]) return `${Maiming.line('muteAside') || '*By signs:*'} ${text}`;
    const t = dialogState._tongue;
    if (!t || t.via === 'translator') return text;
    return Cultures.hear(text, t.lang, LanguageDepth.lineShare(t, line._action));
}

/** A line as the player hears it: the words they don't know in the foreign tongue */
export function _heard(line) {
    // (a tongueless speaker answers by signs: you make out the gist)
    if (dialogState._mute && line && line.isNpc && line !== dialogState._lines[0]) return `${Maiming.line('muteAside') || '*By signs:*'} ${line.text}`;
    const t = dialogState._tongue;
    if (!t || !line || !line.isNpc || t.via === 'translator') return line ? line.text : '';
    if (line._heardFor !== line.text) {
        line._heard = Cultures.hear(line.text, t.lang, LanguageDepth.lineShare(t, line._action));
        line._heardFor = line.text;
    }
    return line._heard;
}

export function _buildConversation(npc) {
    dialogState._freeTalk = null; // (a new conversation starts with the choices)
    // First impressions: the player's name here, and a rival House's feud (systems/fame.js)
    const g0 = dialogState._game;
    if (g0 && g0.player) NpcDisposition.seedFromStanding(npc, g0.player, Fame._kingdomAt(g0.world, g0.player.q, g0.player.r), g0.world);
    // Time apart: their feeling settles back toward 50 (systems/npcDisposition.js drift)
    NpcDisposition.drift(npc, (g0 && g0.world && g0.world.day) || 0);
    const mem = _mem(npc);
    // A newly titled player is congratulated (and liked a little more)
    const titleNews = NpcDisposition.notePlayerTitle(npc, _getPlayerTitle());
    mem.timesSpoken++;

    // What they saw of the player's violence in the street, or have heard of it
    const gw = g0 && g0.world;
    dialogState._street = g0 && g0.player
        ? StreetCrime.dialogFor(npc, g0.player, gw, { key: `${g0.player.q},${g0.player.r}`, day: (gw && gw.day) || 0 })
        : null;
    const street = dialogState._street;

    // The greeting, and what comes before it: thanks, a grievance, a debt, a
    // title, a memory… Each is worked out (and its effects applied) here; only
    // the strongest two are said (data/npcDialog.json greeting.weights), so a
    // greeting is never a wall of news.
    let greeting = _getGreeting(npc);
    const G = dialogData().greeting || {};
    const W = G.weights || {};
    const prefixes = [];
    const add = (kind, text) => { if (text) prefixes.push({ kind, text, w: W[kind] != null ? W[kind] : 10, at: prefixes.length }); };
    // A task done for this NPC (systems/quests.js) is remembered warmly
    const player = dialogState._game && dialogState._game.player;
    const thanks = player ? Quests.collectThanks(player, npc) : null;
    if (thanks) {
        NpcDisposition.adjustDisposition(npc, NpcTasks.config().thanksDisposition, player);
        mem.questAccepted = false;
        add('thanks', 'You kept your word — I won\'t forget what you did for me!');
    }
    // A task left undone, or a betrayal heard of (systems/quests.js grievances)
    const grievance = player ? Quests.collectGrievance(player, npc) : null;
    if (grievance) {
        if (grievance.delta) NpcDisposition.adjustDisposition(npc, grievance.delta, player);
        if (grievance.kind === 'wronged') mem.wronged = true;
        mem.questAccepted = false;
        add('grievance', grievance.text);
    } else if (player) {
        // The giver asks after a task still under way
        const pending = NpcTasks.pendingFor(player, npc);
        if (pending && pending.objectives[0]) add('pending', `Any word yet? (${pending.objectives[0].text}.)`);
    }
    // A favour's coin long overdue (systems/npcKnowledge.js → mem.owed)
    add('dun', NpcKnowledge.dunning(mem, (dialogState._game && dialogState._game.world && dialogState._game.world.day) || 0));
    if (titleNews.changed && !mem.grudge && !mem.threatened && !street) {
        add('title', `I hear you're ${titleNews.title} now — congratulations!`);
    }
    // Townsfolk remember the player across the years (systems/townsfolk.js)
    const world = dialogState._game && dialogState._game.world;
    if (world && !mem.threatened) {
        add('reunion', street && street.kind === 'witness' ? null : Townsfolk.reunionLine(npc, world));
        // What they remember of your House, years on: "Your grandfather hanged my father." (systems/npcMemory.js)
        // ...or, when it is open business of the House's (systems/houseQuests.js), the matter itself
        add('remembered', street || !player ? null : (HouseQuests.dialogLine(world, player, npc) || NpcMemory.greetLine(world, npc, player)));
        // What they remember you told them, or have heard said of you (systems/hearsay.js)
        const wt = InnerMap.currentWorldTile || player || {};
        add('heard', street || !player ? null : Hearsay.greetLine(player, world, npc, wt.q != null ? `${wt.q},${wt.r}` : null));
        // Sick, or sick kin at home (systems/illnessPlayer.js)
        add('sick', street ? null : IllnessPlayer.greetLine(npc, world));
        Townsfolk.noteSeen(npc, world.day || 1);
    }
    // Their own day shows: mourning, hunger, a new baby, a fight, a feast, their work (helpers.js _stateOf)
    if (!street && !mem.threatened) {
        const st = _stateOf(npc)[0];
        if (st && st.line) add('state', st.line.trim());
    }
    // The tongue between you (systems/languages.js): the gap, what's lost in it, and a word learned
    const tongue = _tongueOf(npc);
    dialogState._tongue = tongue;
    const LL = (Cultures.data().lines) || {};
    let aside = '';
    if (tongue) {
        if (tongue.via === 'translator') aside = (LL.viaTranslator || '*{translator} puts it into your tongue.*').replace('{translator}', tongue.translator || 'Your interpreter');
        else if (tongue.value >= 80) aside = '';
        else if (tongue.level.id === 'none') aside = (LL.noWords || '*You share no words with {name}. They speak {language}.*').replace('{name}', npc.name || 'them').replace('{language}', tongue.name);
        else aside = (LL.someWords || '*You catch a word here and there of their {language}.*').replace('{language}', tongue.name);
    }
    if (tongue && player) {
        const learned = Languages.noteTalk(player, world, tongue.lang);
        if (learned && dialogState._game.ui && dialogState._game.ui.showNotification) dialogState._game.ui.showNotification(`${learned.icon} ${learned.title}`, learned.text, learned.type);
    }
    // They warm to one who speaks their tongue, and the words of their trade are practised (systems/languageDepth.js)
    if (player && !street && !(npc && (npc.isKin || npc.campHub)) && InnerMap.currentWorldTile) {
        try { Languages.warmTalk(player, world, npc, mem, InnerMap.currentWorldTile); } catch { /* never blocks a greeting */ }
    }
    // The maimed speak as they can: no tongue, no words; no eyes, a face turned to your voice. And what they see of yours
    const maimBody = npc._person || npc;
    dialogState._mute = MaimMarks.mute(maimBody);
    const looked = player && !dialogState._mute ? Maiming.lookLine(player, npc) : null;
    add('looked', looked);
    // The strongest two (in the order they arose), then the greeting
    const max = G.maxPrefixes != null ? G.maxPrefixes : 2;
    const said = prefixes.slice().sort((a, b) => b.w - a.w || a.at - b.at).slice(0, max).sort((a, b) => a.at - b.at);
    // (a state line is how they are, said before the rest: "*eyes red* …")
    const lead = said.filter(p => p.kind === 'state' || p.kind === 'looked');
    const rest = said.filter(p => p.kind !== 'state' && p.kind !== 'looked');
    greeting = [...lead, ...rest].map(p => p.text).concat(greeting).join(' ').replace(/\s+/g, ' ').trim();
    if (dialogState._mute) greeting = Maiming.line('muteGreeting', { name: npc.name || 'They' }, npc.uid || npc.id) || '*They have no tongue, and make signs at you.*';
    else if (MaimMarks.blind(maimBody)) greeting = `${Maiming.line('blindGreeting', { name: npc.name || 'They' }, npc.uid || npc.id)} ${greeting}`;
    dialogState._lines = [{
        speaker: npc.name,
        icon: npc.icon,
        text: greeting,
        isNpc: true,
    }];
    // (the court's letter on a cheek, years at hard labour in a face: systems/penalLabour.js)
    const mark = PenalLabour.markAside(maimBody);
    if (mark) aside = aside ? `${mark} ${aside}` : mark;
    // (the aside is the narrator's, in plain words, not the NPC's)
    if (aside) dialogState._lines[0].aside = aside;
    dialogState._lineIndex = 0;

    // LLM voice (Spec 2): when the brain is enabled, the greeting is said in
    // their own words as it streams — the built line is the gist, so the thanks,
    // the debt, the title and the hearsay in it are all said (and a fresh line
    // every visit, never last time's from the cache). The written line shows at
    // once and stays if the model is off, slow, or offline.
    if (typeof NpcBrain !== 'undefined' && NpcBrain.isEnabled() && !dialogState._mute) {
        _voiceLine(dialogState._lines[0], npc, { topic: 'a fitting greeting', says: greeting });
    }
}

/** Who the NPC is, for the model: their trade and where they are. */
function _roleFor(npc) {
    const what = (npc && (npc.roleTitle || npc.occupation || npc.type)) || 'townsperson';
    const st = _getSettlement();
    return `a medieval ${String(what).replace(/_/g, ' ')}${st && st.name ? ` in ${st.name}` : ''}`;
}

/**
 * Have the model (systems/npcBrain.js) say a line already on the transcript in
 * the NPC's own voice: streamed words replace the written one as they come;
 * the written line stays if the model is off, slow or offline.
 * opts: { topic, asked (what the player said), says (the facts to tell),
 * onFirst() (the line is not yet shown: show it now), pending() (true while
 * it is not yet shown) }.
 */
export function _voiceLine(line, npc, opts = {}) {
    const mem = _mem(npc);
    const isCurrent = () => dialogState._overlay && dialogState._lines[dialogState._lineIndex] === line;
    const textEl = () => {
        const box = dialogState._overlay && dialogState._overlay.querySelector('.npc-dialog-box');
        return box && box.querySelector('.npc-dialog-text');
    };
    const written = line.text;
    let streamed = false;
    return NpcBrain.generateNpcLine(npc, {
        topic: opts.topic, asked: opts.asked, says: opts.says, fresh: !!opts.says, role: _roleFor(npc),
        history: (dialogState._lines || []).filter(l => l !== line).slice(-6).map(l => ({ npc: !!l.isNpc, text: l.text })),
        disposition: _dispositionLabel(mem.disposition || 0), fallback: written,
        worldContext: _worldContext(npc), memories: _memoryLines(npc), identity: _identity(npc),
        onPartial: (soFar) => {
            if (opts.pending && opts.pending()) { line.text = soFar.replace(/\*/g, ''); if (opts.onFirst) opts.onFirst(); }
            if (!isCurrent()) return;
            const el = textEl();
            if (!el) return;
            if (!streamed) {
                streamed = true;
                if (dialogState._typewriteTimer) clearTimeout(dialogState._typewriteTimer);
                dialogState._typewriteTimer = null;
                dialogState._typewriteComplete = false; // the choices wait for the line to finish
                _setSpeaking(true);
            }
            // (in a tongue the player lacks, the streamed words are garbled as the written ones are)
            el.textContent = _heardText(soFar.replace(/\*/g, ''), line);
            _scrollLog();
        },
    })
        .then((said) => {
            const text = said && said !== written ? said : written;
            if (opts.pending && opts.pending()) { line.text = text; if (opts.onFirst) opts.onFirst(); return; }
            if (!isCurrent()) { line.text = text; return; }
            const el = textEl();
            if (text === written) {
                // The stream broke down to the written line: show it whole again
                line.text = written;
                if (streamed && el) _skipTypewrite(el, _heard(line));
                return;
            }
            line.text = text;
            if (!el) return;
            if (streamed) {
                _skipTypewrite(el, _heard(line));
            } else {
                el.textContent = '';
                dialogState._typewriteComplete = false;
                _typewrite(el, _heard(line), 0);
            }
        })
        .catch(() => {
            line.text = written;
            if (opts.pending && opts.pending() && opts.onFirst) opts.onFirst();
        });
}

export function _render() {
    if (!dialogState._overlay) return;
    const box = dialogState._overlay.querySelector('.npc-dialog-box');
    if (!box) return;
    if (!dialogState._lines[dialogState._lineIndex]) return;

    _updateDispositionBar();
    _syncTranscript(box);
    _renderChoices(box);
}

/** Escape a line, then set its *stage directions* in italics. */
function _formatLine(text) {
    return formatSpokenLine(text);
}

function _scrollLog() {
    const log = dialogState._overlay && dialogState._overlay.querySelector('.npc-dialog-transcript');
    if (log) log.scrollTop = log.scrollHeight;
}

function _setSpeaking(on) {
    const portrait = dialogState._overlay && dialogState._overlay.querySelector('.npc-dialog-portrait');
    if (portrait) portrait.classList.toggle('speaking', on);
}

/**
 * Append every line of the conversation not yet in the transcript. The newest
 * NPC line is typed out; anything older appears at once.
 */
export function _syncTranscript(box) {
    const overlay = dialogState._overlay;
    const log = box && box.querySelector('.npc-dialog-transcript');
    if (!overlay || !log) return;
    log.querySelectorAll('.npc-dialog-thinking').forEach(el => el.remove());

    const from = overlay._shown || 0;
    const lines = dialogState._lines;
    for (let i = from; i < lines.length; i++) {
        const line = lines[i];
        const entry = document.createElement('div');
        entry.className = `npc-dialog-line ${line.isNpc ? 'is-npc' : 'is-player'}`;
        const textEl = document.createElement('div');
        textEl.className = 'npc-dialog-line-text';
        entry.appendChild(textEl);
        log.appendChild(entry);

        // (a language you lack: a narrator's aside, then the words as you hear them)
        if (line.aside) {
            const asideEl = document.createElement('div');
            asideEl.className = 'npc-dialog-line-aside';
            asideEl.style.cssText = 'opacity:0.75;font-size:0.9em;margin-bottom:2px;';
            asideEl.innerHTML = _formatLine(line.aside);
            entry.insertBefore(asideEl, textEl);
        }
        const shown = _heard(line);
        const typeIt = line.isNpc && i === lines.length - 1;
        if (typeIt) {
            // Only the line being spoken carries .npc-dialog-text (the LLM voice swaps into it)
            log.querySelectorAll('.npc-dialog-text').forEach(el => el.classList.remove('npc-dialog-text'));
            textEl.classList.add('npc-dialog-text');
            dialogState._typewriteComplete = false;
            _typewrite(textEl, shown, 0);
        } else {
            textEl.innerHTML = _formatLine(shown);
        }
    }
    overlay._shown = lines.length;
    _scrollLog();
}

/** Three bobbing dots while the NPC considers their answer. */
export function _showThinking(box) {
    const log = box && box.querySelector('.npc-dialog-transcript');
    if (!log || log.querySelector('.npc-dialog-thinking')) return;
    const dots = document.createElement('div');
    dots.className = 'npc-dialog-line is-npc npc-dialog-thinking';
    dots.innerHTML = '<span></span><span></span><span></span>';
    log.appendChild(dots);
    _scrollLog();
}

export function _typewrite(el, text, idx) {
    if (dialogState._typewriteTimer) clearTimeout(dialogState._typewriteTimer);
    if (idx === 0) _setSpeaking(true);
    // Stage-direction asterisks are hidden while typing and italicised at the end
    while (idx < text.length && text[idx] === '*') idx++;
    if (idx >= text.length) {
        el.innerHTML = _formatLine(text);
        dialogState._typewriteTimer = null;
        dialogState._typewriteComplete = true;
        _setSpeaking(false);
        _scrollLog();
        return;
    }
    const ch = text[idx];
    el.textContent += ch;
    if (idx % 12 === 0) _scrollLog();
    // Speech has rhythm: a beat after sentences, a breath after commas
    const delay = '.!?'.includes(ch) && text[idx + 1] === ' ' ? 170 : ',;—'.includes(ch) ? 70 : 15;
    dialogState._typewriteTimer = setTimeout(() => _typewrite(el, text, idx + 1), delay);
}

export function _skipTypewrite(el, text) {
    if (dialogState._typewriteTimer) clearTimeout(dialogState._typewriteTimer);
    dialogState._typewriteTimer = null;
    el.innerHTML = _formatLine(text);
    dialogState._typewriteComplete = true;
    _setSpeaking(false);
    _scrollLog();
}

const GROUP_OF = {
    ask_rumor: 'talk', ask_location: 'talk', ask_kingdom: 'talk', ask_folk_news: 'talk',
    ask_family: 'talk', ask_about_npc: 'talk',
    trade: 'deal', ask_quest: 'deal', accept_quest: 'deal', decline_quest: 'deal', give_gift: 'deal', bargain: 'deal', ask_favour: 'deal', repay_favour: 'deal',
    flatter: 'sway', threat: 'sway', persuade: 'sway',
    farewell: 'leave',
};
const GROUP_TITLES = { task: 'Your Task', talk: 'Converse', deal: 'Dealings', sway: 'Sway', gift: 'Coin', goods: 'Goods', people: 'Ask about…' };

/** Odds of a skill check as a choice tag: guaranteed / likely / risky. */
function _oddsTag(chance) {
    return chance >= 100 ? 'guaranteed' : chance >= 60 ? 'likely' : 'risky';
}

/**
 * Lay out choices as grouped, numbered buttons (keys 1–9; the farewell or
 * back option sits on Esc). `opts.back` makes Esc return instead of closing.
 */
export function _renderChoiceList(choicesEl, choices, opts = {}) {
    renderChoiceGrid(dialogState._overlay, choicesEl, choices, {
        ...opts,
        titles: GROUP_TITLES,
        groupOf: c => c.group || GROUP_OF[c.action] || 'talk',
        onPick: c => _handleChoice(c.action),
    });
}

export function _renderChoices(box) {
    const choicesEl = box.querySelector('.npc-dialog-choices');
    if (!choicesEl) return;
    choicesEl.innerHTML = '';

    const line = dialogState._lines[dialogState._lineIndex];
    if (!line || !line.isNpc || dialogState._overlay._closing) return;

    // Talking freely: a box to type in instead of the choices (choices.js _renderFreeTalk)
    if (dialogState._freeTalk) { _renderFreeTalk(box, choicesEl); return; }

    const mem = _mem(dialogState._npc);
    const choices = [];

    // The watch: a guard who knows of your violence in the street moves to arrest you
    const street = dialogState._street;
    const game0 = dialogState._game;
    if (street && street.arrest && game0 && game0.player && !game0.player.jailState) {
        const day0 = (game0.world && game0.world.day) || 0;
        const inc = StreetCrime.pendingAt(game0.player, `${game0.player.q},${game0.player.r}`, day0);
        if (inc) {
            const open = () => {
                const guard = dialogState._npc;
                NpcDialog.close();
                ActionMenu.showScene(game0, 'street_watch', { incidentId: inc.id, guardId: guard.id, guardName: guard.name || 'The guard' });
            };
            choices.push({ group: 'task', icon: '⛓️', label: inc.k === 'murder' ? 'I\'ll come quietly.' : 'What do you want of me?', cls: 'npc-dialog-choice-urgent', tooltip: 'Answer to the watch: give yourself up, pay, run, or fight.', onPick: open });
            choices.push({ icon: '👋', label: 'Farewell.', action: 'farewell', tooltip: 'Walk away. The guard will not let it rest.' });
            _renderChoiceList(choicesEl, choices, { hint: 'The watch has you.' });
            return;
        }
    }

    // A terrified or hateful NPC won't talk — only amends (a gift) or leaving
    if (((mem.threatened || mem.grudge) && mem.disposition < 15) || StreetCrime.refusesTalk(dialogState._npc)) {
        if (dialogState._game?.player?.gold > 0 || _hasGiftableInventory()) {
            choices.push({ icon: '🎁', label: 'Let me make amends.', action: 'give_gift', tooltip: 'Gifts are the only way back into their good graces.' });
        }
        choices.push({ icon: '👋', label: 'Farewell.', action: 'farewell' });
        _renderChoiceList(choicesEl, choices, { hint: (StreetCrime.config().lines || {}).refuseTalk || 'They want nothing to do with you.' });
        return;
    }

    // ── Tasks: hand one in to its giver, deliver to / fetch from the person it names ──
    const game = dialogState._game;
    if (game && game.player) {
        const present = new Set((InnerMap.npcs || []).map(n => n && n.uid).filter(Boolean));
        // (each choice says what it takes of a shared tongue — `needs`: 'gesture', 'simple' or 'words' — for the language gate below)
        const from = (list, needs) => { for (const c of list) choices.push({ needs, ...c }); };
        for (const opt of NpcTasks.talkOptions(game.player, dialogState._npc, { q: game.player.q, r: game.player.r }, present)) {
            from(_taskChoices(opt), opt.kind === 'return' || opt.kind === 'deliver' ? 'gesture' : 'simple');
        }
        // A townsperson named in a rival House's plot (systems/schemes.js)
        from(_suspectChoices(), 'words');
        // Cry witch on a healer or an old woman (systems/profaneCrimes.js)
        from(_witchChoices(), 'words');
        // Sweethearts: who is sweet on whom, a love letter, a good word, a tale (systems/romance.js)
        from(_heartChoices(), 'words');
        // Their work; work in your service; the church (ui/npcDialog/work.js)
        from(_workChoices(), 'words');
        // The harbourmaster at his post: dues, berths, ships in, hands, the ferry (ui/npcDialog/harbour.js)
        from(_harbourChoices(), 'simple');
        // Calling on them at home: a visit, their table, a bed for the night (ui/npcDialog/guests.js)
        from(_guestChoices(), 'simple');
        // The town's school: how it fares, a gift to it, a poor child's schooling paid (systems/townSchool.js)
        from(_schoolChoices(), 'simple');
        // Buying from their own stock, or a pedlar's pack (ui/npcDialog/wares.js)
        from(_waresChoices(), 'gesture');
        // A tip to the watch about goods you hid; a mark of yours on them (ui/npcDialog/darkDeeds.js)
        from(_darkChoices(), 'words');
        // Blood owed between your House and theirs; a feud of two families to judge (ui/npcDialog/bloodFeud.js)
        from(_feudChoices(), 'words');
    }

    // ── What was just said opens new questions (the line's followUps: "Where exactly?", "Who told you?") ──
    const cur = dialogState._lines[dialogState._lineIndex];
    if (cur && Array.isArray(cur.followUps)) {
        for (const f of cur.followUps) {
            if (f.done) continue;
            choices.push({
                group: 'talk', needs: 'simple', cls: 'npc-dialog-choice-follow', ...f,
                onPick: () => {
                    f.done = true;
                    f.onPick();
                    // (the questions not yet asked stay open after the answer)
                    const now = dialogState._lines[dialogState._lineIndex];
                    const rest = cur.followUps.filter(x => !x.done);
                    if (now && now !== cur && rest.length && !now.followUps) {
                        now.followUps = rest;
                        if (dialogState._overlay) _renderChoices(dialogState._overlay.querySelector('.npc-dialog-box'));
                    }
                },
            });
        }
    }

    // ── Say whatever you like, with the AI brain on (systems/npcChat.js) ──
    if (NpcChat.available() && game && game.player) {
        const ap = NpcChat.config().apCost || 0;
        choices.push({
            icon: '🗣️', label: 'Talk freely…', needs: 'words', onPick: () => _startFreeTalk(),
            tooltip: `Say whatever you like to ${dialogState._npc.name || 'them'}, in your own words${ap ? ` (${ap} AP)` : ''}. How it goes is up to them.`,
        });
    }

    // ── Ask for news: a few pieces a day, and a new day brings more (helpers.js _newsLeft) ──
    const news = _newsLeft(dialogState._npc);
    if (news.left > 0) {
        choices.push({
            icon: '💬', label: news.told ? 'What else have you heard?' : 'What news do you have?', action: 'ask_rumor',
            tooltip: `News and rumour — ${news.told ? `${news.left} more they might tell you today` : `they'll tell you up to ${news.perDay} things a day`}. Ask where, or who said it, after.`,
        });
    }

    // ── Ask about location ──
    const askedLocation = dialogState._lines.some(l => l._action === 'ask_location');
    if (!askedLocation) {
        choices.push({ icon: '🗺️', label: 'Tell me about this place.', action: 'ask_location', tooltip: 'Learn about the settlement around you.' });
    }

    // ── Ask about kingdom ──
    const kingdom = _getKingdom();
    const askedKingdom = dialogState._lines.some(l => l._action === 'ask_kingdom');
    // (anyone may be asked: who knows little says so, and hedges — systems/npcKnowledge.js aboutKingdom)
    if (kingdom && !askedKingdom) {
        const ex = NpcKnowledge.expertise(dialogState._npc.type || 'villager', dialogState._npc.job);
        const sure = (ex.sure || 0) >= 2;
        choices.push({
            icon: '👑', label: `What do you know about ${kingdom.name}?`, action: 'ask_kingdom',
            tooltip: sure ? `Adds to what you know of ${Names.realm(kingdom.name)}.` : `What they've heard of ${Names.realm(kingdom.name)} — they're no courtier, and may have it wrong.`,
        });
    }

    // ── Ask about family (if NPC has family members, living or dead) ──
    const person = dialogState._npc._person;
    const hasFamily = (dialogState._npc.spouseId != null || (dialogState._npc.childIds && dialogState._npc.childIds.length > 0) ||
        (dialogState._npc.parentIds && dialogState._npc.parentIds.length > 0) || (dialogState._npc.siblingIds && dialogState._npc.siblingIds.length > 0) ||
        !!(person && (person.spouse != null || person.kids.length || person.parents.length)));

    // ── What has become of the townsfolk since the player was last here ──
    const askedFolk = dialogState._lines.some(l => l._action === 'ask_folk_news');
    const world = dialogState._game && dialogState._game.world;
    if (!askedFolk && dialogState._npc._folk && dialogState._npc.type !== 'child' && Townsfolk.townNews(dialogState._npc._folk, world, 1, dialogState._npc._person).length) {
        const folk = dialogState._npc._folk;
        choices.push({
            icon: '🕯️', label: folk.prevVisit != null ? 'What\'s become of folk here since I was last through?' : 'What\'s happened among the folk here?',
            action: 'ask_folk_news', tooltip: 'Births, deaths, weddings and comings and goings.',
        });
    }
    const askedFamily = dialogState._lines.some(l => l._action === 'ask_family');
    if (hasFamily && !askedFamily) {
        choices.push({
            icon: '👨‍👩‍👧', label: 'Tell me about your family.', action: 'ask_family',
            tooltip: 'Learn about their relatives.',
        });
    }

    // ── Ask about someone (gossip about another NPC) ──
    const knownNpcs = NpcFamily.getKnownNpcs(dialogState._npc, InnerMap.npcs || []);
    const askedAbout = dialogState._lines.some(l => l._action === 'ask_about_npc');
    if (!askedAbout && knownNpcs.length > 0) {
        choices.push({
            icon: '🗣️', label: 'What do you think of the people here?', action: 'ask_about_npc',
            tooltip: `They know ${knownNpcs.length} ${knownNpcs.length === 1 ? 'person' : 'people'} here.`,
        });
    }

    // ── Into the player's life: friendship, courtship, the road (systems/relationships/folk.js) ──
    const folkOf = dialogState._npc._folk;
    if (person && folkOf && dialogState._game && Relationships.canKnow(folkOf, person, world).ok
        && (Relationships.npcForPerson(folkOf, person) || (_mem(dialogState._npc).disposition >= 45 && _mem(dialogState._npc).timesSpoken >= 2))) {
        const linked = Relationships.npcForPerson(folkOf, person);
        choices.push({
            icon: '🤝', label: linked ? 'Let\'s spend some time together.' : 'I\'d like to know you better.', needs: 'words',
            tooltip: 'Friendship, courtship, an invitation to the road.',
            onPick: () => _knowBetter(),
        });
    }

    // ── Trade (merchants, blacksmiths, travelers, and whoever keeps a market stall — world/innerMap/stalls.js) ──
    const keepsStall = !!(InnerMap.stallOfKeeper && InnerMap.stallOfKeeper(dialogState._npc));
    // (a pedlar sells from the pack — its goods listed above — not the town's market: sold out, they say so)
    const soldOut = dialogState._npc._pedlar ? _pedlarEmptyChoice() : null;
    if (soldOut) choices.push(soldOut);
    const npcType = dialogState._npc.type || 'villager';
    if (!dialogState._npc._pedlar && (npcType === 'merchant' || npcType === 'blacksmith_npc' || npcType === 'traveler' || keepsStall)) {
        const g0 = dialogState._game;
        const pm = NpcDisposition.getPriceModifiers(dialogState._npc, g0 && g0.player ? { player: g0.player, world: g0.world, kingdomId: Fame._kingdomAt(g0.world, g0.player.q, g0.player.r) } : null);
        if (pm.refuses) {
            choices.push({ icon: '🚫', label: 'Show me your wares.', action: 'trade', tooltip: pm.refuseReason, cls: 'npc-dialog-choice-muted' });
        } else {
            const why = pm.reasons.map(r => `${r.label} ${r.pct > 0 ? '+' : ''}${r.pct}%`).join(', ');
            const extra = pm.pct === 0 ? ''
                : `<span class="npc-dialog-price ${pm.pct > 0 ? 'is-up' : 'is-down'}">${pm.pct > 0 ? '+' : ''}${pm.pct}%</span>`;
            choices.push({ icon: '💰', label: 'Show me your wares.', action: 'trade', extra, tooltip: why ? `Prices: ${why}.` : 'Fair prices.' });
            // A stall's keeper will haggle, face to face (player/haggling.js, ui/actionMenu/haggle.js)
            if (keepsStall && typeof ActionMenu.showHaggle === 'function') {
                choices.push({
                    icon: '⚖️', label: 'Let\'s haggle.', needs: 'simple', tooltip: 'Name your price for their wares, or for yours. Push too hard and they won\'t deal with you today.',
                    onPick: () => {
                        const g = dialogState._game;
                        const stall = InnerMap.stallOfKeeper(dialogState._npc);
                        NpcDialog.close();
                        if (g && stall) ActionMenu.showHaggle(g, stall);
                    },
                });
            }
        }
    }

    // ── Quest hook (once per NPC, disposition >= 40): their type's, their trade's, or the town's own troubles ──
    if (!mem.questOffered && !mem.wronged && mem.disposition >= 40 && _questHooksFor(dialogState._npc).length) {
        choices.push({
            icon: '📜', label: 'Do you need any help?', action: 'ask_quest',
            tooltip: 'Ask if they have a task for you.',
        });
    }

    // ── Accept / decline a pending quest ──
    if (mem.pendingHook && !mem.questAccepted) {
        choices.push({ icon: '✅', label: "I'll help you.", action: 'accept_quest', cls: 'npc-dialog-choice-urgent', tooltip: 'Take on their task.' });
        choices.push({ icon: '❌', label: "That's not for me.", action: 'decline_quest', tooltip: 'They will be a little disappointed.' });
    }

    // ── Give gift ──
    const hasGiftableItems = dialogState._game?.player?.gold > 0 || _hasGiftableInventory();
    if (hasGiftableItems && mem.disposition < 95) {
        choices.push({
            icon: '🎁', label: 'I have something for you.', action: 'give_gift',
            tooltip: 'Coin or goods. Each gift makes the next count for more.',
        });
    }

    // ── Spend goodwill: a bargain from a trader, a favour from anyone else ──
    const day = (world && world.day) || 0;
    // ── Pay back a favour's coin (systems/npcKnowledge.js) ──
    const owed = NpcKnowledge.owedTo(mem, day);
    if (owed) {
        choices.push({
            icon: '💰', label: `Here's the ${owed.amount} gold I owe you.`, action: 'repay_favour',
            tooltip: owed.overdue ? 'Late — they asked for it already.' : `Due by day ${owed.due}: paid on time, they'll think the better of you.`,
        });
    }
    if (NpcKnowledge.canBargain(dialogState._npc, mem)) {
        choices.push({
            icon: '⚖️', label: 'Surely you can do better on the price?', action: 'bargain',
            tooltip: `Spend a little of their goodwill (−${NpcKnowledge.config().favour.bargainCost}) for a better price this visit.`,
        });
    } else if (NpcKnowledge.canAskFavour(dialogState._npc, mem, day)) {
        choices.push({
            icon: '🙏', label: 'Could I ask a favour of you?', action: 'ask_favour',
            tooltip: `They like you enough to help (−${NpcKnowledge.config().favour.cost} goodwill; once a month).`,
        });
    }

    // ── Charm / Flatter [Diplomacy check] ──
    const flattered = dialogState._lines.some(l => l._action === 'flatter');
    if (!flattered) {
        const diplomacyTotal = _getSkillTotal('diplomacy');
        const sd = NpcKnowledge.socialDifficulty(dialogState._npc, mem, 'flatter');
        const difficulty = sd.difficulty;
        const chance = Math.min(100, Math.round((diplomacyTotal / difficulty) * 100));
        choices.push({
            icon: '😊', check: 'Charm', label: 'You seem wise — tell me more.', action: 'flatter',
            skillTag: _oddsTag(chance), chance,
            tooltip: `Persuasion ${diplomacyTotal} against ${difficulty}${sd.reasons.length ? ` (${sd.reasons.join(', ')})` : ''}: ${chance}% chance. Success warms them and they may make good on a promise.`,
        });
    }

    // ── Intimidate [Combat check] ──
    const threatened = dialogState._lines.some(l => l._action === 'threat');
    if (!threatened) {
        const combatTotal = _getSkillTotal('combat');
        const baseDifficulty = npcType === 'guard' || npcType === 'blacksmith_npc' ? 5 : npcType === 'noble' ? 4 : 2;
        const difficulty = dialogState._npc ? NpcDisposition.threatDifficulty(dialogState._npc, baseDifficulty, dialogState._game?.player) : baseDifficulty;
        const cowed = difficulty < baseDifficulty ? ' They already fear you.' : '';
        const chance = Math.min(100, Math.round((combatTotal / difficulty) * 100));
        choices.push({
            icon: '😠', check: 'Intimidate', label: 'Watch your tongue.', action: 'threat',
            skillTag: _oddsTag(chance), chance, cls: 'npc-dialog-choice-dark',
            tooltip: `Combat ${combatTotal} against ${difficulty}: ${chance}% chance.${cowed} Success: they hand over coin. ⚠ They will like you less and may report you to the guard.`,
        });
    }

    // ── Persuade [Diplomacy check] — convince NPC to reveal deeper secrets ──
    if (mem.disposition >= 60 && !dialogState._lines.some(l => l._action === 'persuade')) {
        const diplomacyTotal = _getSkillTotal('diplomacy');
        const sd = NpcKnowledge.socialDifficulty(dialogState._npc, mem, 'persuade');
        const difficulty = sd.difficulty;
        const chance = Math.min(100, Math.round((diplomacyTotal / difficulty) * 100));
        choices.push({
            icon: '🤝', check: 'Persuade', label: 'I need your trust on something important.', action: 'persuade',
            skillTag: _oddsTag(chance), chance,
            tooltip: `Persuasion ${diplomacyTotal} against ${difficulty}${sd.reasons.length ? ` (${sd.reasons.join(', ')})` : ''}: ${chance}% chance. They may share a map, a cache, true intel or a discount.`,
        });
    }

    // ── Farewell ──
    choices.push({ icon: '👋', label: 'Farewell.', action: 'farewell', tooltip: 'End the conversation politely.' });

    // Someone who dislikes the player may tell them nothing at all (systems/npcKnowledge.js rebuff)
    const will = NpcKnowledge.willingness(mem);
    if (will !== 'open') {
        const warn = will === 'refuses' ? ' ⚠ They dislike you — they\'ll tell you nothing.' : ' ⚠ They\'re wary of you — they may send you off.';
        const asks = new Set(['ask_rumor', 'ask_location', 'ask_kingdom', 'ask_folk_news', 'ask_family', 'ask_about_npc', 'ask_quest']);
        for (const c of choices) if (asks.has(c.action)) c.tooltip = (c.tooltip || '') + warn;
    }

    // Without the words, only what can be done by gesture (systems/languages.js)
    const tongue = dialogState._tongue;
    const keep = _gateByTongue(choices, tongue);
    if (keep) {
        const hint = tongue.level.id === 'none'
            ? `You share no tongue with them (${tongue.name}): you can only point and gesture. Learn it, or hire an interpreter in town.`
            : `Your ${tongue.name} is broken: simple questions only.`;
        _renderChoiceList(choicesEl, _foldQuestions(box, choicesEl, keep), { hint });
        return;
    }

    _renderChoiceList(choicesEl, _foldQuestions(box, choicesEl, choices));
}

/**
 * The choices left when the player lacks the NPC's tongue (null: no gap, or
 * an interpreter). A choice with an `action` is kept by the language's own
 * list (data/cultures.json effects.dialog); one without — talk freely, their
 * work, their wares, a haggle, a follow-up — by what it `needs`: with no
 * words only what is done by gesture, broken only gesture and simple things.
 * A choice that does not say needs words.
 */
export function _gateByTongue(choices, tongue) {
    const allowed = tongue && tongue.via !== 'translator' && tongue.level ? Languages.dialogChoices(tongue.level.id) : null;
    if (!allowed) return null;
    const ok = tongue.level.id === 'none' ? ['gesture'] : ['gesture', 'simple'];
    return choices.filter(c => (c.action ? allowed.includes(c.action) : ok.includes(c.needs || 'words')));
}

// The questions about the place, the realm, the folk and the family: folded
// into one "I'd like to ask about…" when there are three or more of them, so
// the first screen of a conversation is not a wall of buttons. (News stays
// out front: it is the one most asked.)
const FOLDED_ASKS = new Set(['ask_location', 'ask_kingdom', 'ask_folk_news', 'ask_family', 'ask_about_npc']);

function _foldQuestions(box, choicesEl, choices) {
    const asks = choices.filter(c => FOLDED_ASKS.has(c.action));
    if (asks.length < 3) return choices;
    const at = choices.indexOf(asks[0]);
    const rest = choices.filter(c => !FOLDED_ASKS.has(c.action));
    const back = () => _renderChoices(box);
    const ask = {
        icon: '❓', label: 'I\'d like to ask about…', group: 'talk',
        tooltip: `Ask about ${asks.length} things: the place, the realm, its people, their family.`,
        onPick: () => _renderChoiceList(choicesEl, [
            ...asks,
            { icon: '↩️', label: 'Something else.', group: 'leave', tooltip: 'Back to the other things to say.', onPick: back },
        ], { back, hint: 'What would you ask? Esc goes back.' }),
    };
    rest.splice(Math.min(at, rest.length), 0, ask);
    return rest;
}

/** The choices one task option offers (systems/npcTasks.js talkOptions). */
function _taskChoices(opt) {
    const q = opt.quest;
    const o = opt.obj;
    const item = q.carrying || o.item || q.item || 'it';
    const giver = (q.giver && q.giver.name) || 'them';
    const base = { group: 'task', cls: 'npc-dialog-choice-urgent', tooltip: `${q.title}: ${o.text}.` };
    if (opt.kind === 'return') {
        const label = q.person ? `I found ${q.person.name} — safe and well.` : q.carrying ? `I've brought back ${q.carrying}.` : 'It\'s done, as you asked.';
        return [{ ...base, icon: '📜', label, onPick: () => _taskChoice(opt, 'return') }];
    }
    if (opt.kind === 'deliver') {
        return [{ ...base, icon: '✉️', label: `I bring ${item} from ${giver}.`, onPick: () => _taskChoice(opt, 'ask') }];
    }
    if (opt.kind === 'proxy') {
        return [{ ...base, icon: '✉️', label: `I've ${item} for ${o.person}. Will you see it reaches them?`, onPick: () => _taskChoice(opt, 'ask') }];
    }
    // fetch / proxy_fetch
    const out = [{
        ...base, icon: '📜', onPick: () => _taskChoice(opt, 'ask'),
        label: opt.kind === 'proxy_fetch' ? `I'm looking for ${o.person} — ${giver} sent me for ${item}.` : `${giver} sent me for ${item}.`,
    }];
    if (o.guarded) {
        const total = _getSkillTotal('stealth');
        const chance = Math.min(100, Math.round((total / 5) * 100));
        out.push({
            ...base, cls: 'npc-dialog-choice-dark', icon: '🤫', check: 'Stealth', skillTag: _oddsTag(chance), chance,
            label: `*Lift ${item} while they look away*`,
            tooltip: `Stealth ${total} against 5: ${chance}% chance. ⚠ If caught they will hate you.`,
            onPick: () => _taskChoice(opt, 'steal'),
        });
        if ((dialogState._game?.player?.gold || 0) >= 80) {
            out.push({ ...base, icon: '💰', label: `What would ${item} cost me? (80 gold)`, onPick: () => _taskChoice(opt, 'bribe') });
        }
    }
    return out;
}

export function _hasGiftableInventory() {
    if (!dialogState._game?.player?.inventory) return false;
    return Object.values(dialogState._game.player.inventory).some(qty => qty > 0);
}

/** Cross from the street conversation into the relationship scene with this person. */
function _knowBetter() {
    const game = dialogState._game;
    const npc = dialogState._npc;
    const folk = npc && npc._folk;
    if (!game || !folk || !npc._person) return;
    const tile = game.world.getTile(folk.q, folk.r);
    const res = Relationships.fromTownsperson(game.player, game.world, folk, npc._person, tile && tile.settlement);
    if (!res.success) {
        game.ui.showNotification('🤝 Not now', res.reason, 'info');
        return;
    }
    NpcDialog.close();
    ActionMenu.showCharacterDataModal(game, tile, res.npc.id, {});
}

