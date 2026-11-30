// The Royal Audience — meeting a lord's party on the road, staged as a
// ConversationScene: the lord's own portrait and a mood ring for their regard
// (opinion + your reputation in the realm), with gifts, petitions, oaths and
// threats as choices whose outcomes play out in the transcript.
//
// ActionMenu.showLordMeetingMenu and the meeting* methods (combat.js) delegate
// here; one audience costs the meeting's AP once, on its first real act.
//
// The ruler's words are data (data/lordVoice.json through systems/lordVoice.js):
// varied by their stance and traits, war or peace with your side, your title
// and fame, what they remember of you, and the realm's troubles. Talk is free:
// the realm's tales, how its lands fare (wars, famine, plague, a rising, the
// age's crisis) and what they make of you; those answers can lead on — a
// vassal of a crown at war asks how to serve (a sworn promise to ride,
// systems/courtLetters.js swearToRide), and a grudge can be mended with gold
// (amends: into the crown's chests, remembered as 'amends_made').
import { ActionMenu } from './_ref.js';
import { Languages } from '../../systems/languages.js';
import { ConversationScene } from '../conversationScene.js';
import { NPCLords, PlayerEffects, Treasures, Technology, Titles, Utils, Peoples, Religion } from './_imports.js';
import { Traits } from '../../systems/traits.js';
import { Coalitions } from '../../systems/coalitions.js';
import { npcVoice } from '../npcVoice.js';
import { Causes } from '../../player/causes.js';
import { whyIcon, opinionWhy } from '../whyPopover.js';
import { Names } from '../../core/names.js';
import { PlayerCoin } from '../../player/playerCoin.js';
import { MaimMarks } from '../../systems/maimMarks.js';
import { LordVoice } from '../../systems/lordVoice.js';

let _current = null; // the audience on stage: { unitId, used, paid, scene, total }

const TITLES = {
    talk: 'Converse', gift: 'Gifts', petition: 'Petitions', oath: 'Fealty', threat: 'Threats', office: 'Royal offices', serve: 'In their service', amends: 'Amends',
};

function _ctx(game, unitId) {
    const world = game.world;
    const unit = world.units.find(u => u.type === 'lord_party' && u.id === unitId && !u.destroyed);
    if (!unit) return null;
    const kingdom = world.getKingdom(unit.kingdomId);
    if (!kingdom || !kingdom.lord) return null;
    return { unit, kingdom, lord: kingdom.lord };
}

function _standing(player, kingdom, lord, world = null) {
    // (speaking the court's tongue well, or badly: systems/languageDepth.js)
    const opinion = NPCLords.getLordOpinion(lord, player, world) + PlayerEffects.lordOpinionBonus(player, lord) + Languages.courtRespect(player, world, kingdom);
    const reputation = player.reputation ? (player.reputation[kingdom.id] || 0) : 0;
    return { opinion, reputation, total: opinion + reputation };
}

const _has = (lord, id) => (lord.traits || []).some(t => t.id === id);
/** "the Kingdom of X" in a sentence; plain names stay bare. */
const _realm = k => (/^(Kingdom|Empire|Republic|Duchy|Principality|Realm|Dominion|Theocracy|Holds|Confederacy|Sultanate|Khanate|Caliphate|Free|Grand)\b/.test(k.name) ? `the ${k.name}` : k.name);
const _sign = n => `${n >= 0 ? '+' : ''}${n}`;
const _pct = p => Math.round(Math.max(0, Math.min(1, p)) * 100);
const _odds = c => (c >= 100 ? 'guaranteed' : c >= 60 ? 'likely' : 'risky');

function _armyStrength(player) {
    return player.army ? player.army.reduce((s, u) => s + (u.strength || 1), 0) : 0;
}

function _addRep(player, kingdomId, n) {
    if (!player.reputation) player.reputation = {};
    player.reputation[kingdomId] = (player.reputation[kingdomId] || 0) + n;
}

// ── Odds (the same formulas the old panel rolled against) ──

function _tradeChance(player, lord, total) {
    return Math.min(0.9, Math.max(0.1, 0.3 + total / 200 + lord.diplomacy / 40 + PlayerEffects.negotiationBonus(player)));
}
function _aidChance(player, lord, total) {
    return Math.min(0.8, Math.max(0.05, 0.2 + total / 150 + lord.martial / 50 + PlayerEffects.negotiationBonus(player)));
}
function _tributeChance(player, kingdom, lord) {
    const resistance = (kingdom.military || 10) + lord.martial * 3 + (_has(lord, 'brave') ? 20 : 0);
    return Math.min(0.85, (_armyStrength(player) / Math.max(1, resistance)) * 0.5);
}

// ── The stage ──

/** The words' context for this ruler now (systems/lordVoice.js). */
function _voice(game, kingdom, lord) {
    const st = _standing(game.player, kingdom, lord, game.world);
    return LordVoice.context(game.player, game.world, kingdom, lord, st.total);
}

const _pron = kingdom => LordVoice.pron(kingdom);

/** What the lord remembers of you (NPCLords.memoryOf), as a few lines. */
function _memoryHtml(kingdom, lord, n = 3) {
    const mem = NPCLords.memoryOf(lord).slice(0, n);
    if (!mem.length) return '';
    const p = _pron(kingdom);
    const lines = mem.map(m => {
        const color = m.weight >= 0 ? '#9fd89f' : '#e89090';
        const text = m.inherited
            ? `${p.his} ${p.parent}${m.from ? `, ${m.from},` : ''} spoke of ${m.label}.`
            : `${p.he} remembers ${m.label}${m.note ? ` (${m.note})` : ''}.`;
        return `<div style="color:${color}; font-size:11px;" title="${m.weight >= 0 ? '+' : ''}${Math.round(m.weight)} opinion, fading with time">${m.icon} ${text}</div>`;
    }).join('');
    return `<div class="npc-dialog-memory" style="margin-top:4px;">${lines}</div>`;
}

/**
 * The lord's memories of the player (NPCLords.memoryOf, strongest first) in
 * the lord's own terms, for the local model's prompt (systems/npcBrain.js).
 */
function _memoryPrompt(kingdom, lord, n = 5) {
    const parent = _pron(kingdom).parent;
    return NPCLords.memoryOf(lord).slice(0, n).map(m => {
        const feel = m.weight >= 0 ? 'kindly' : 'bitterly';
        const what = `${m.label}${m.note ? ` (${m.note})` : ''}`;
        return m.inherited ? `your ${parent}${m.from ? `, ${m.from},` : ''} spoke ${feel} of ${what}` : `${what} — you remember it ${feel}`;
    });
}

function _factsHtml(player, kingdom, lord, st, world = null) {
    // "Why?": each part of his opinion, the deeds he remembers (player/causes.js)
    const why = whyIcon(opinionWhy(Causes.lordOpinion(world, lord, player)), 'Why does he think so?');
    const pip = (icon, label, v) => `<span class="npc-scene-stat" title="${label} ${v}/10">${icon}<b>${v}</b><i style="--v:${v * 10}%"></i></span>`;
    const traits = (lord.traits || []).map(t => `<span class="npc-dialog-trait" title="${t.description || ''}">${t.name}</span>`).join('');
    let tag = '';
    if (player.allegiance === kingdom.id) tag = '<div class="npc-dialog-rel-badge" style="color:#4fc3f7">🏳️ Your liege</div>';
    else if (player.allegiance && (kingdom.wars || []).includes(player.allegiance)) tag = '<div class="npc-dialog-rel-badge" style="color:#f44336">⚔️ At war with your realm</div>';
    return `${tag}
        <div class="npc-dialog-visits" title="The lord's own opinion, plus your reputation in ${Names.realm(kingdom.name)}">💭 Opinion ${_sign(st.opinion)} · Rep ${_sign(st.reputation)}${why}</div>
        <div class="npc-scene-stats">${pip('⚔️', 'Martial', lord.martial)}${pip('🗣️', 'Diplomacy', lord.diplomacy)}${pip('📊', 'Stewardship', lord.stewardship)}</div>
        ${traits ? `<div class="npc-dialog-traits">${traits}</div>` : ''}
        ${_memoryHtml(kingdom, lord)}`;
}

export function openLordAudience(game, unitId) {
    const c = _ctx(game, unitId);
    if (!c) {
        game.ui.showNotification('👑 Audience', 'The lord has already departed — or rules no longer.', 'info');
        return;
    }
    const { kingdom, lord } = c;
    const player = game.player;
    const world = game.world;
    // A lord sworn into a league against you will not receive you (systems/coalitions.js)
    const refused = Coalitions.audienceRefused(player, world, kingdom.id);
    if (refused) {
        game.ui.showNotification('⚜️ No Audience', refused, 'warning');
        return;
    }
    // A court that shares no tongue with you can't hear your case (systems/languages.js)
    const tongue = Languages.canAudience(player, world, kingdom);
    if (!tongue.ok) {
        game.ui.showNotification('🗣️ No Common Tongue', tongue.reason, 'warning');
        return;
    }
    const st = _standing(player, kingdom, lord, world);
    const tile = world.getTile(player.q, player.r);
    const place = tile && tile.settlement ? tile.settlement.name : 'On the road';

    // follow: the follow-up questions the last answer led to (serve, amends)
    const state = { unitId, used: new Set(), paid: false, scene: null, total: st.total, follow: [] };
    const greeting = LordVoice.greeting(LordVoice.context(player, world, kingdom, lord, st.total));
    state.scene = ConversationScene.open({
        variant: 'royal',
        name: lord.name,
        subtitle: `Ruler of <span style="color:${kingdom.color || '#4fc3f7'}">${kingdom.name}</span> · age ${lord.age}${lord.crossKnight ? ` · ✝️ ${lord.crossKnight.title || 'Knight of the Cross'}` : ''}${MaimMarks.tag(lord) ? ` · ${MaimMarks.tag(lord)}` : ''}`,
        where: `${place} · Day ${world.day || 1}`,
        icon: '👑', badge: '👑',
        // (what the ruler's body lost shows on the bust: ui/maimLook.js)
        sprite: { type: 'noble', id: ConversationScene.seedOf(lord.name), maimed: lord.maimed || null },
        mood: ConversationScene.moodFromStanding(st.total),
        moodTitle: `How ${lord.name} regards you`,
        facts: _factsHtml(player, kingdom, lord, st, world),
        greeting,
        // The lord's own words for every line, by the AI brain when it is on (ui/npcVoice.js)
        voice: npcVoice({
            id: `lord:${kingdom.id}:${lord.name}`, firstName: lord.name,
            traits: (lord.traits || []).map(t => t.name || t),
            role: `a medieval ruler of ${Names.realm(kingdom.name)} granting an audience`,
            disposition: st.total >= 50 ? 'warm' : st.total >= 20 ? 'favourable' : st.total >= -10 ? 'neutral' : st.total >= -40 ? 'cool' : 'hostile',
            memories: () => _memoryPrompt(kingdom, lord),
        }),
        onClose: () => {
            // Leaving without asking anything costs nothing
            if (!state.paid) ActionMenu._pendingAP = null;
            game.ui.updateStats(player, world);
        },
    });
    _current = state;
    _choices(game, state);
}

/**
 * Perform one act of an audience by key ('gold', 't:<itemId>', 'trade', 'oath',
 * 'office', 'aid', 'tribute', 'realm'), opening the audience first if needed.
 */
export function lordAudienceAct(game, unitId, key) {
    if (!_current || !_current.scene.isOpen || _current.unitId !== unitId) openLordAudience(game, unitId);
    const state = _current;
    if (!state || !state.scene.isOpen || state.unitId !== unitId) return;
    state.scene.afterSpoken(0, () => {
        const c = _ctx(game, unitId);
        if (!c || state.used.has(key)) return;
        if (key === 'office') { _officeMenu(game, state); return; }
        if (key.startsWith('t:')) { const id = key.slice(2); _do(game, state, key, (g, s) => _presentTreasure(g, s, id)); return; }
        const pledged = game.player.allegiance === c.kingdom.id;
        const acts = {
            gold: _giftGold, trade: _requestTrade, oath: pledged ? _renounce : _pledge,
            aid: _requestAid, tribute: _demandTribute, realm: _askRealm,
        };
        if (acts[key]) _do(game, state, key, acts[key]);
    });
}

/** Repaint the ring after an act and float the change. */
function _refreshMood(game, state) {
    const c = _ctx(game, state.unitId);
    if (!c) return;
    const st = _standing(game.player, c.kingdom, c.lord, game.world);
    const delta = Math.round(st.total - state.total);
    state.total = st.total;
    state.scene.setMood(ConversationScene.moodFromStanding(st.total), delta);
    const facts = state.scene.overlay.querySelector('.npc-dialog-facts');
    if (facts) facts.innerHTML = _factsHtml(game.player, c.kingdom, c.lord, st, game.world);
}

/** Pay the audience's AP on its first real act. False if it can't be paid. */
function _pay(game, state) {
    if (state.paid) return true;
    // Check first: commitPendingAP clears the pending cost even when it can't
    // be paid, which would make the audience's next act free
    const cost = ActionMenu._pendingAP;
    if (cost && (game.player.actionPoints || 0) < cost) return false;
    if (!ActionMenu.commitPendingAP(game)) return false;
    state.paid = true;
    return true;
}

function _choices(game, state) {
    const scene = state.scene;
    if (!scene.isOpen) return;
    const c = _ctx(game, state.unitId);
    if (!c) { scene.npc('*The retinue moves on.*'); scene.leave(); return; }
    const { kingdom, lord } = c;
    const player = game.player;
    const total = _standing(player, kingdom, lord, game.world).total;
    const pledged = player.allegiance === kingdom.id;
    const used = state.used;
    const act = (key, fn) => () => _do(game, state, key, fn);
    const list = [];
    const vc = LordVoice.context(player, game.world, kingdom, lord, total);

    // Where the last answer led (each backed by a real act)
    state.follow = (state.follow || []).filter(f => (f.id === 'serve' ? !used.has('serve') && !!LordVoice.serveOffer(vc) : f.id === 'amends' ? !used.has('amends') && !!LordVoice.amendsOffer(vc) : false));
    for (const f of state.follow) {
        list.push({
            icon: f.icon, label: f.label, group: 'talk',
            tooltip: f.id === 'serve' ? 'Ask what they would have of you in their war: they name a battle to win, which you may swear to.' : 'Ask what would mend their grudge: they name a price in gold, which you may pay or not.',
            onPick: () => _followUp(game, state, f),
        });
    }

    if (!used.has('affairs')) {
        list.push({
            icon: '🏰', label: 'How fare your lands, my lord?', group: 'talk',
            tooltip: 'Their wars, and any famine, plague or rising in the realm, in their own words. Free.',
            onPick: () => _talk(game, state, 'affairs', 'How fare your lands, my lord?'),
        });
    }
    if (!used.has('regard')) {
        list.push({
            icon: '❓', label: 'What do you make of me, my lord?', group: 'talk',
            tooltip: 'What they think of you, your standing and your name in their realm, and the deeds they remember. Free.',
            onPick: () => _talk(game, state, 'regard', 'What do you make of me, my lord?'),
        });
    }

    if (!used.has('realm')) {
        list.push({
            icon: '📜', label: 'Tell me of your realm.', group: 'talk',
            tooltip: `Hear of ${Names.realm(kingdom.name)}'s peoples, faith, strength and history (+2 reputation for the courtesy). They say more to those they favour.`,
            disabled: total < -40, disabledReason: 'they will not speak of it to you',
            onPick: act('realm', _askRealm),
        });
    }

    if (!used.has('gold')) {
        const amount = Math.min(player.gold, Math.max(50, Math.floor(player.gold * 0.1)));
        list.push({
            icon: '💰', label: 'Accept a gift of gold.', group: 'gift',
            extra: `<span class="npc-dialog-price">${Utils.formatGold(amount)}g</span>`,
            tooltip: `Give ${Utils.formatGold(amount)} gold (a tenth of your purse, at least 50) for reputation in ${Names.realm(kingdom.name)}.`,
            disabled: player.gold < 50, disabledReason: 'you need at least 50 gold',
            onPick: act('gold', _giftGold),
        });
    }
    for (const gift of Treasures.giftable(player).slice(0, 4)) {
        if (used.has(`t:${gift.id}`)) continue;
        list.push({
            icon: gift.def.icon || '🎁', label: `Present the ${gift.def.name}.`, group: 'gift',
            extra: `<span class="npc-dialog-price is-good">+${gift.value}</span>`,
            tooltip: `A gift worthy of a crown: about +${gift.value} reputation. You carry ${gift.qty}.`,
            onPick: act(`t:${gift.id}`, (g, s) => _presentTreasure(g, s, gift.id)),
        });
    }

    if (!used.has('trade')) {
        const active = player.tradeAgreements && player.tradeAgreements[kingdom.id]
            && player.tradeAgreements[kingdom.id].expires > (game.world.day || 0);
        const chance = _pct(_tradeChance(player, lord, total));
        list.push({
            icon: '⚖️', label: 'Grant me favourable trade terms.', group: 'petition',
            check: 'Petition', chance: active || total < -10 ? null : chance, skillTag: _odds(chance),
            tooltip: `10% better prices in ${Names.realm(kingdom.name)} for 90 days, and +5 reputation. ${chance}% chance — their diplomacy and regard for you weigh in.`,
            disabled: active || total < -10, disabledReason: active ? 'an agreement is already in force' : 'they think too little of you',
            onPick: act('trade', _requestTrade),
        });
    }
    if (pledged && !player.currentTitle && typeof Titles !== 'undefined' && !used.has('office')) {
        list.push({
            icon: '🏅', label: 'Appoint me to royal office.', group: 'petition',
            tooltip: 'Ask for a title with a salary and duties.',
            disabled: total < 10, disabledReason: 'they need to favour you more (10+)',
            onPick: () => _officeMenu(game, state),
        });
    }
    if (pledged && player.army && player.army.length > 0 && !used.has('aid')) {
        const chance = _pct(_aidChance(player, lord, total));
        list.push({
            icon: '🛡️', label: 'Lend me soldiers for my host.', group: 'petition',
            check: 'Petition', chance: total < 20 ? null : chance, skillTag: _odds(chance),
            tooltip: `Levies join your army; the favour costs 5 reputation. ${chance}% chance — their martial skill and regard weigh in.`,
            disabled: total < 20, disabledReason: 'they need to favour you (20+)',
            onPick: act('aid', _requestAid),
        });
    }

    if (!used.has('oath')) {
        if (!pledged) {
            list.push({
                icon: '🏳️', label: `I would swear fealty to ${_realm(kingdom)}.`, group: 'oath',
                tooltip: `Become a vassal of ${Names.realm(kingdom.name)}: +20 reputation, +5 renown. Your old liege will resent it.`,
                disabled: total < 0, disabledReason: 'they must at least be on neutral terms with you',
                onPick: act('oath', _pledge),
            });
        } else {
            list.push({
                icon: '💔', label: 'I renounce my oath.', group: 'oath', cls: 'npc-dialog-choice-dark',
                tooltip: `Leave ${kingdom.name}'s service: −25 reputation, any office is lost, and an oath broken marks you.`,
                onPick: act('oath', _renounce),
            });
        }
    }

    if (_armyStrength(player) >= 30) {
        const chance = _pct(_tributeChance(player, kingdom, lord));
        list.push({
            icon: '🗡️', label: 'Pay tribute, or face my army.', group: 'threat', cls: 'npc-dialog-choice-dark',
            check: 'Threat', chance, skillTag: _odds(chance),
            tooltip: `${chance}% they pay (your army against their realm's might): reputation −30, karma −5. Refused: reputation −15, karma −3, and you are driven off. They remember it either way.`,
            onPick: act('tribute', _demandTribute),
        });
    }

    list.push({
        icon: '🙇', label: 'By your leave, my lord.', group: 'leave',
        onPick: () => {
            scene.clearChoices();
            scene.skip();
            scene.player('By your leave.');
            scene.npc(LordVoice.farewell(LordVoice.context(player, game.world, kingdom, lord, total)));
            scene.leave();
        },
    });

    scene.choices(list, { titles: TITLES, hint: 'Address the lord — press 1–9, or Esc to take your leave.' });
}

const FREE = new Set(['realm', 'affairs', 'regard']);

/** Run one act: pay once, mark it used, then let the scene play it out. */
function _do(game, state, key, fn) {
    const c = _ctx(game, state.unitId);
    if (!c) return;
    // Talk is free; everything else is the audience's business
    if (!FREE.has(key) && !_pay(game, state)) {
        state.scene.note('⚡ You have no time left today for an audience.', 'bad');
        return;
    }
    state.used.add(key);
    // (a slip of the tongue before the court: an oath misworded, a clause misread)
    try {
        const slip = Languages.audienceSlip(game.player, game.world, c.kingdom, key);
        if (slip) state.scene.note(`🗣️ ${slip.text}${slip.rep ? ` · 📉 Reputation ${slip.rep}` : ''}`, 'bad');
    } catch { /* never blocks an audience */ }
    fn(game, state, c);
}

/** After an act: refresh the ring, then offer what is left once it's been said. */
function _after(game, state) {
    _refreshMood(game, state);
    game.ui.updateStats(game.player, game.world);
    state.scene.afterSpoken(250, () => _choices(game, state));
}

// ── Acts ──

function _giftGold(game, state, { kingdom, lord }) {
    const player = game.player;
    const scene = state.scene;
    const amount = Math.min(player.gold, Math.max(50, Math.floor(player.gold * 0.1)));
    // (into the crown's chests)
    PlayerCoin.pay(game.world, player, amount, kingdom, 'diplomacy');
    // A skilled diplomat (Diplomacy Mastery) makes each gold buy more goodwill
    const repBoost = PlayerEffects.scaleReputationGain(player, Math.floor(amount / (10 * Technology.getAllianceCostMultiplier(player))));
    _addRep(player, kingdom.id, repBoost);
    const giftDef = NPCLords.deedDef('gift');
    NPCLords.rememberDeed(game.world, lord, 'gift', { weight: giftDef ? Math.round(giftDef.weight * Utils.clamp(amount / 100, 0.5, 3) * 10) / 10 : undefined, note: `${Utils.formatGold(amount)} gold` });
    scene.exchange(`*offers a purse of ${Utils.formatGold(amount)} gold* A token of my esteem.`, () => {
        scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'gift'));
        scene.note(`💰 −${Utils.formatGold(amount)} gold · 📈 Reputation ${_sign(repBoost)}`, 'good');
        _after(game, state);
    });
}

function _presentTreasure(game, state, itemId) {
    const { kingdom } = _ctx(game, state.unitId);
    const player = game.player;
    const scene = state.scene;
    const result = Treasures.presentToLord(player, kingdom, itemId, (p, g) => PlayerEffects.scaleReputationGain(p, g));
    if (!result.success) {
        scene.note(result.reason, 'bad');
        state.used.delete(`t:${itemId}`);
        return;
    }
    NPCLords.rememberDeed(game.world, kingdom.lord, 'gift_treasure', { note: result.item });
    scene.exchange(`*presents the ${result.item}*`, () => {
        scene.npc(LordVoice.reply(_voice(game, kingdom, kingdom.lord), 'treasure', { item: result.item }));
        scene.note(`📈 Reputation with ${Names.realm(kingdom.name)} ${_sign(result.reputation)}`, 'good');
        _after(game, state);
    });
}

function _requestTrade(game, state, { kingdom, lord }) {
    const player = game.player;
    const scene = state.scene;
    const total = _standing(player, kingdom, lord, game.world).total;
    const success = Utils.random() < _tradeChance(player, lord, total);
    scene.exchange(`Let our merchants trade on better terms, my lord. ${kingdom.name} would profit as well as I.`, () => {
        scene.seal('Petition', success ? 'Granted' : 'Declined', success);
        if (success) {
            if (!player.tradeAgreements) player.tradeAgreements = {};
            player.tradeAgreements[kingdom.id] = { kingdom: kingdom.name, expires: game.world.day + 90 };
            const rep = PlayerEffects.scaleReputationGain(player, 5);
            _addRep(player, kingdom.id, rep);
            scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'tradeOk'));
            scene.note(`⚖️ 10% better prices in ${Names.realm(kingdom.name)} for 90 days · 📈 Reputation ${_sign(rep)}`, 'good');
        } else {
            scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'tradeNo'));
        }
        _after(game, state);
    }, 800);
}

function _pledge(game, state, { kingdom, lord }) {
    const player = game.player;
    const world = game.world;
    const scene = state.scene;
    const old = player.allegiance;
    player.allegiance = kingdom.id;
    player.kingdomTitle = 'citizen';
    player.title = `Citizen of ${Names.realm(kingdom.name)}`;
    if (typeof Titles !== 'undefined') Titles.initialize(player);
    _addRep(player, kingdom.id, 20);
    // Diplomacy Mastery (allianceCost) softens the old crown's resentment
    const desertion = Math.round(15 * Technology.getAllianceCostMultiplier(player));
    const oldKingdom = old && old !== kingdom.id ? world.getKingdom(old) : null;
    if (oldKingdom) _addRep(player, old, -desertion);
    player.renown = (player.renown || 0) + 5;
    NPCLords.rememberDeed(world, lord, 'oath_sworn');
    // The crown you left remembers the desertion (half an oath broken)
    if (oldKingdom && oldKingdom.lord) {
        const broke = NPCLords.deedDef('oath_broken');
        NPCLords.rememberDeed(world, oldKingdom.lord, 'oath_broken', { weight: broke ? broke.weight / 2 : undefined, note: `went over to ${Names.realm(kingdom.name)}` });
    }

    scene.exchange('*kneels* I offer you my sword and my loyalty.', () => {
        scene.seal('Oath', 'Sworn', true);
        scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'pledge'));
        scene.note(`🏳️ Sworn to ${Names.realm(kingdom.name)} · 📈 Reputation +20 · ⭐ Renown +5`, 'good');
        if (oldKingdom) scene.note(`📉 Reputation −${desertion} with ${Names.realm(oldKingdom.name)}`, 'bad');
        _after(game, state);
    }, 900);
}

function _renounce(game, state, { kingdom, lord }) {
    const player = game.player;
    const scene = state.scene;
    if (typeof Titles !== 'undefined' && player.currentTitle) Titles.resign(player, game.world);
    player.allegiance = null;
    player.kingdomTitle = null;
    player.title = 'Wanderer';
    Traits.recordDeed(player, 'deceit', 3); // an oath broken
    _addRep(player, kingdom.id, -25);
    NPCLords.rememberDeed(game.world, lord, 'oath_broken');
    scene.exchange('I release myself from your service.', () => {
        scene.seal('Oath', 'Broken', false);
        scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'renounce'));
        scene.note(`💔 Reputation −25 with ${Names.realm(kingdom.name)}`, 'bad');
        _refreshMood(game, state);
        game.ui.updateStats(player, game.world);
        scene.leave(1400);
    }, 800);
}

function _requestAid(game, state, { kingdom, lord }) {
    const player = game.player;
    const scene = state.scene;
    const total = _standing(player, kingdom, lord, game.world).total;
    const success = Utils.random() < _aidChance(player, lord, total);
    scene.exchange('My host is thin, my lord. Lend me soldiers and I will put them to good use.', () => {
        scene.seal('Petition', success ? 'Granted' : 'Denied', success);
        if (success) {
            const count = Utils.randInt(3, 8 + Math.floor(lord.martial / 2));
            const strength = Utils.randInt(2, 4);
            for (let i = 0; i < count; i++) {
                player.army.push({
                    type: `${kingdom.name} Levy`, name: `${kingdom.name} Levy`, icon: '🛡️',
                    strength, morale: 70 + Utils.randInt(0, 20), upkeep: 1, experience: 0, level: 1,
                });
            }
            _addRep(player, kingdom.id, -5); // favour spent
            scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'aidOk', { count }));
            scene.note(`🛡️ +${count} ${kingdom.name} Levy (strength ${strength} each) · 📉 Reputation −5 (favour spent)`, 'good');
        } else {
            scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'aidNo'));
        }
        _after(game, state);
    }, 800);
}

function _demandTribute(game, state, { kingdom, lord }) {
    const player = game.player;
    const scene = state.scene;
    const success = Utils.random() < _tributeChance(player, kingdom, lord);
    scene.exchange('*gestures at the army behind you* Your treasury, or your lands. Choose.', () => {
        scene.seal('Threat', success ? 'Paid' : 'Refused', success);
        if (success) {
            // (out of the crown's chests, then its towns: what it can pay)
            const gold = PlayerCoin.receive(game.world, player, Utils.randInt(50, 200 + Math.floor(kingdom.treasury * 0.1)), kingdom, 'rivalTribute');
            _addRep(player, kingdom.id, -30);
            player.karma = (player.karma || 0) - 5;
            NPCLords.rememberDeed(game.world, lord, 'extorted', { note: `${Utils.formatGold(gold)} gold` });
            scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'tributePaid', { amount: Utils.formatGold(gold) }));
            scene.note(`💰 +${Utils.formatGold(gold)} gold · 📉 Reputation −30 with ${Names.realm(kingdom.name)} · Karma −5`, 'gold');
        } else {
            _addRep(player, kingdom.id, -15);
            player.karma = (player.karma || 0) - 3;
            NPCLords.rememberDeed(game.world, lord, 'threat');
            scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'tributeRefused'));
            scene.note(`📉 Reputation −15 with ${Names.realm(kingdom.name)} · Karma −3 · You are driven off`, 'bad');
        }
        _refreshMood(game, state);
        game.ui.updateStats(player, game.world);
        scene.leave(1400);
    }, 900);
}

function _officeMenu(game, state) {
    const scene = state.scene;
    const player = game.player;
    const world = game.world;
    Titles.initialize(player);
    const qualifying = [];
    for (const [id, def] of Object.entries(Titles.getTitleDefinitions())) {
        if (Titles.meetsRequirements(player, id, world).meets) qualifying.push({ id, ...def });
    }
    const c = _ctx(game, state.unitId);
    const said = (key, extra) => (c ? LordVoice.reply(_voice(game, c.kingdom, c.lord), key, extra) : '');
    scene.exchange('I would serve you in some office, my lord.', () => {
        if (!qualifying.length) {
            state.used.add('office');
            scene.npc(said('officeNone'));
            _after(game, state);
            return;
        }
        scene.npc(said(qualifying.length > 1 ? 'officeSome' : 'officeOne'));
        scene.afterSpoken(150, () => {
            const back = () => {
                scene.player('Perhaps another time.');
                _choices(game, state);
            };
            const list = qualifying.map(t => ({
                icon: t.icon || '🏅', label: t.name, group: 'office',
                extra: `<span class="npc-dialog-price is-good">${Utils.formatGold(t.salary)}g/day</span>`,
                tooltip: t.description,
                onPick: () => _do(game, state, 'office', (g, s) => _appoint(g, s, t)),
            }));
            list.push({ icon: '↩️', label: 'Perhaps another time.', group: 'leave', onPick: back });
            scene.choices(list, { titles: TITLES, back, hint: 'Each office pays a salary — and comes with duties.' });
        });
    });
}

function _appoint(game, state, t) {
    const scene = state.scene;
    const result = Titles.appoint(game.player, t.id, game.world);
    const c = _ctx(game, state.unitId);
    const said = (key, extra) => (c ? LordVoice.reply(_voice(game, c.kingdom, c.lord), key, extra) : '');
    scene.exchange(`I accept the office of ${t.name}.`, () => {
        if (!result.success) {
            scene.npc(said('appointFail'));
            scene.note(result.reason, 'bad');
            _after(game, state);
            return;
        }
        const title = result.title;
        scene.seal('Office', 'Bestowed', true);
        scene.npc(said('appoint', { office: title.name }));
        scene.note(`${title.icon || '🏅'} ${title.name} · 💰 ${title.salary} gold a day · 📋 ${title.duties.type.replace(/_/g, ' ')} within ${title.duties.deadlineDays} days`, 'gold');
        _after(game, state);
    }, 700);
}

function _askRealm(game, state, { kingdom, lord }) {
    const player = game.player;
    const scene = state.scene;
    const learned = player.learnAboutKingdom(kingdom.id, ['basics', 'ruler', 'peoples', 'religion', 'military', 'diplomacy', 'economy']);
    const total = _standing(player, kingdom, lord, game.world).total;
    // More is shared with those the lord favours
    const detailLevel = total >= 50 ? 'full' : total >= 10 ? 'good' : 'basic';
    const tales = realmTalesHtml(game, kingdom, detailLevel);
    _addRep(player, kingdom.id, 2);

    scene.exchange('Tell me of your realm, my lord.', () => {
        scene.npc(LordVoice.reply(_voice(game, kingdom, lord), 'realm'));
        scene.card(`<div class="npc-scene-card-title">📜 Tales of ${Names.realm(kingdom.name)}</div>${tales}`);
        scene.note(`📖 Learned of ${Names.realm(kingdom.name)}${learned.length ? `: ${learned.join(', ')}` : ''} · 📈 Reputation +2`, 'info');
        _after(game, state);
    }, 700);
}

// ── Talk and where it leads ──

/** A free question: their answer in lines, and the follow-ups it leads to. */
function _talk(game, state, key, label) {
    _do(game, state, key, (g, s, c) => {
        s.scene.exchange(label, () => {
            const vc = _voice(g, c.kingdom, c.lord);
            const res = key === 'affairs' ? LordVoice.affairs(vc) : LordVoice.regard(vc);
            for (const line of res.lines) s.scene.npc(line);
            s.follow = res.follow || [];
            _after(g, s);
        }, 600);
    });
}

/** Ask the follow-up: how to serve in their war, or how to make amends; their answer, then the real choice. */
function _followUp(game, state, f) {
    const scene = state.scene;
    state.follow = state.follow.filter(x => x !== f);
    scene.exchange(f.label, () => {
        const c = _ctx(game, state.unitId);
        if (!c) return;
        const vc = _voice(game, c.kingdom, c.lord);
        const res = f.id === 'serve' ? LordVoice.serve(vc) : LordVoice.amends(vc);
        scene.npc(res.line);
        if (!res.offer) { _after(game, state); return; }
        scene.afterSpoken(150, () => (f.id === 'serve' ? _serveChoices(game, state, res.offer) : _amendsChoices(game, state, res.offer)));
    }, 600);
}

function _serveChoices(game, state, offer) {
    const scene = state.scene;
    const enemy = Names.realm(offer.enemyName);
    const back = () => {
        scene.player('Let me think on it.');
        const c = _ctx(game, state.unitId);
        if (c) scene.npc(LordVoice.say(_voice(game, c.kingdom, c.lord), 'serve.notNow', 'serve:notNow'));
        _after(game, state);
    };
    const noArmy = !(game.player.army && game.player.army.length);
    scene.choices([
        {
            icon: '⚔️', label: `I swear it: I will ride against ${enemy}.`, group: 'serve',
            tooltip: `A promise: win a campaign battle against ${enemy} for your liege (Realm Politics → Campaign) within ${offer.days} days. Kept: they remember it well. Broken: −10 reputation, and they remember that.${noArmy ? ' You will need an army to campaign.' : ''}`,
            onPick: () => _do(game, state, 'serve', (g, s, c) => {
                scene.exchange(`*before the retinue* I swear it. I will ride against ${enemy}.`, () => {
                    const res = LordVoice.swear(_voice(g, c.kingdom, c.lord), offer);
                    if (!res.success) { scene.note(res.reason, 'bad'); _after(g, s); return; }
                    scene.seal('Oath', 'Sworn', true);
                    scene.npc(res.line);
                    scene.note(res.text, 'gold');
                    _after(g, s);
                }, 700);
            }),
        },
        { icon: '↩️', label: 'Let me think on it.', group: 'leave', onPick: back },
    ], { titles: TITLES, back });
}

function _amendsChoices(game, state, offer) {
    const scene = state.scene;
    const player = game.player;
    const back = () => {
        scene.player('Not now.');
        const c = _ctx(game, state.unitId);
        if (c) scene.npc(LordVoice.say(_voice(game, c.kingdom, c.lord), 'amends.decline', 'amends:decline'));
        _after(game, state);
    };
    scene.choices([
        {
            icon: '🕊️', label: `Pay ${Utils.formatGold(offer.price)} gold in amends.`, group: 'amends',
            extra: `<span class="npc-dialog-price">${Utils.formatGold(offer.price)}g</span>`,
            tooltip: `Into the crown's chests, for ${offer.grudge}. They remember the amends made (an old wrong set right: a lasting good memory that weighs against the grudge).`,
            disabled: (player.gold || 0) < offer.price, disabledReason: `you need ${Utils.formatGold(offer.price)} gold`,
            onPick: () => _do(game, state, 'amends', (g, s, c) => {
                scene.exchange(`*sets a purse of ${Utils.formatGold(offer.price)} gold before them* For ${offer.grudge}.`, () => {
                    const vc = _voice(g, c.kingdom, c.lord);
                    if (!LordVoice.amendsOffer(vc) || (g.player.gold || 0) < offer.price) { scene.note('The moment has passed.', 'bad'); _after(g, s); return; }
                    PlayerCoin.pay(g.world, g.player, offer.price, c.kingdom, 'diplomacy');
                    NPCLords.rememberDeed(g.world, c.lord, 'amends_made', { note: `for ${offer.grudge}` });
                    scene.seal('Amends', 'Accepted', true);
                    scene.npc(LordVoice.say(_voice(g, c.kingdom, c.lord), 'amends.paid', 'amends:paid'));
                    scene.note(`💰 −${Utils.formatGold(offer.price)} gold to the crown · 🕊️ They remember the amends you made`, 'good');
                    _after(g, s);
                }, 700);
            }),
        },
        { icon: '↩️', label: 'Not now.', group: 'leave', onPick: back },
    ], { titles: TITLES, back });
}

// The realm's tales, in the panels' voice (styles.css "PANEL REVAMP"): soft cards
// with a hairline gold edge, letter-spaced gold heads, chips for the numbers.
// Inline, since the scene's card is not a custom panel.
const TALE_CARD = 'background:linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0.015)); border:1px solid rgba(245,197,66,0.12); border-radius:8px; padding:9px 12px; margin-bottom:8px;';
const TALE_HEAD = 'font-size:11px; font-weight:600; letter-spacing:1.5px; text-transform:uppercase; color:rgba(245,197,66,0.85); margin-bottom:6px;';
const TALE_CHIP = 'background:rgba(0,0,0,0.28); border:1px solid rgba(245,197,66,0.16); border-radius:999px; padding:2px 9px;';
const TALE_ROW = 'padding:5px 2px; border-bottom:1px solid rgba(245,197,66,0.07);';

/** The lord's account of their realm: peoples, faith, strength, neighbours and old tales. */
function realmTalesHtml(game, kingdom, detailLevel) {
    const player = game.player;
    const world = game.world;
    let html = '';
    // ── 1. The Peoples ──
    html += `<div style="${TALE_CARD}">`;
    html += `<div style="${TALE_HEAD}">🏛️ The Peoples of ${Names.realm(kingdom.name)}</div>`;

    if (typeof Peoples !== 'undefined') {
        const tribes = Peoples.getTribesForCulture(kingdom.culture);
        if (tribes.length > 0) {
            html += `<div style="color:#cbbf9f; font-size:12px; margin-bottom:6px;">"Our realm was founded by the union of ancient peoples..."</div>`;
            for (const tribe of tribes) {
                html += `<div style="${TALE_ROW}">`;
                html += `<div style="color:#ece2c8; font-size:13px;">${tribe.icon} <strong>${tribe.name}</strong></div>`;
                html += `<div style="color:#9d937c; font-size:11px;">Origin: ${tribe.origin} | Traits: ${tribe.traits.join(', ')}</div>`;
                if (detailLevel !== 'basic') {
                    html += `<div style="color:#cbbf9f; font-size:11px; font-style:italic; margin-top:2px;">"${tribe.proverb}"</div>`;
                }
                if (detailLevel === 'full') {
                    html += `<div style="color:#ffcf6a; font-size:10px; margin-top:2px;">🎨 ${tribe.artForms.join(', ')} | 🍲 ${tribe.cuisine.slice(0, 2).join(', ')}</div>`;
                }
                html += `</div>`;
            }
        } else {
            html += `<div style="color:#cbbf9f; font-size:12px;">"Our people are of the <strong>${kingdom.culture}</strong> tradition."</div>`;
        }
    } else {
        html += `<div style="color:#cbbf9f; font-size:12px;">"We are a proud <strong>${kingdom.culture}</strong> people."</div>`;
    }
    html += `</div>`;

    // ── 2. Religion ──
    html += `<div style="${TALE_CARD}">`;
    html += `<div style="${TALE_HEAD}">🙏 Faith of the Realm</div>`;

    if (kingdom.religion && typeof Religion !== 'undefined') {
        const faith = Religion.FAITHS ? Religion.FAITHS[kingdom.religion.faithId] : null;
        const faithIcon = faith ? faith.icon : '🙏';
        html += `<div style="color:#cbbf9f; font-size:12px;">"We follow the ways of <span style='color:#ffcf6a;'>${faithIcon} ${kingdom.religion.name}</span>."</div>`;
        html += `<div style="display:flex; flex-wrap:wrap; gap:4px 6px; margin-top:6px; font-size:11px;">`;
        html += `<div style="${TALE_CHIP} color:#cbbf9f;">🕊️ Piety: ${Math.floor(kingdom.religion.piety)}/100</div>`;
        html += `<div style="${TALE_CHIP} color:#cbbf9f;">⚖️ Unity: ${Math.floor(kingdom.religion.unity)}/100</div>`;
        html += `</div>`;
        if (detailLevel !== 'basic') {
            const holySiteCount = kingdom.religion.holySites ? kingdom.religion.holySites.length : 0;
            html += `<div style="color:#9d937c; font-size:11px; margin-top:4px;">⛪ ${holySiteCount} holy site${holySiteCount !== 1 ? 's' : ''} under our protection.</div>`;
            const templeUnity = Religion.templeUnity(kingdom);
            if (templeUnity > 0) {
                html += `<div style="color:#9d937c; font-size:11px; margin-top:2px;">🏛️ Our ${kingdom.temples.length} temple${kingdom.temples.length !== 1 ? 's' : ''} bind the faithful together (+${Math.round(templeUnity * 10) / 10} unity).</div>`;
            }
            if (kingdom.playerFaith && kingdom.playerFaith.devoted > 0 && game.player.religion) {
                html += `<div style="color:#b39ddb; font-size:11px; margin-top:2px;">🙏 ${kingdom.playerFaith.devoted} of our towns follow your ${game.player.religion.name}${kingdom.playerFaith.stability > 0 ? ` (+${kingdom.playerFaith.stability} stability)` : ''}.</div>`;
            }
        }
        if (detailLevel === 'full' && kingdom.religion.heresies && kingdom.religion.heresies.length > 0) {
            html += `<div style="color:#e0846a; font-size:11px; margin-top:4px;">⚠️ Heresies trouble the realm: ${kingdom.religion.heresies.map(h => h.name).join(', ')}</div>`;
        }
    } else {
        html += `<div style="color:#cbbf9f; font-size:12px;">"Our people follow the old traditions, without a formal church."</div>`;
    }
    html += `</div>`;

    // ── 3. Kingdom Strength ──
    html += `<div style="${TALE_CARD}">`;
    html += `<div style="${TALE_HEAD}">⚔️ Strength of the Realm</div>`;

    const settlements = world.getAllSettlements().filter(s => s.kingdom === kingdom.id);
    const totalPop = settlements.reduce((sum, s) => sum + s.population, 0);
    html += `<div style="display:flex; flex-wrap:wrap; gap:4px 6px; font-size:11px;">`;
    html += `<div style="${TALE_CHIP} color:#cbbf9f;">🏘️ Settlements: ${settlements.length}</div>`;
    html += `<div style="${TALE_CHIP} color:#cbbf9f;">👥 Population: ${Utils.formatNumber(totalPop)}</div>`;
    if (detailLevel !== 'basic') {
        html += `<div style="${TALE_CHIP} color:#cbbf9f;">🗺️ Territory: ${kingdom.territory ? kingdom.territory.length : 0} tiles</div>`;
        html += `<div style="${TALE_CHIP} color:#cbbf9f;">🛡️ Military: ${kingdom.military || 0}</div>`;
    }
    if (detailLevel === 'full') {
        html += `<div style="${TALE_CHIP} color:#cbbf9f;">💰 Treasury: ~${Utils.formatNumber(Math.round((kingdom.treasury || 0) / 100) * 100)}</div>`;
        const wars = kingdom.wars || [];
        const allies = kingdom.allies || [];
        if (wars.length > 0) {
            const warNames = wars.map(wId => world.getKingdom(wId)?.name || 'Unknown').join(', ');
            html += `<div style="${TALE_CHIP} color:#e0846a;">⚔️ At war with: ${warNames}</div>`;
        }
        if (allies.length > 0) {
            const allyNames = allies.map(aId => world.getKingdom(aId)?.name || 'Unknown').join(', ');
            html += `<div style="${TALE_CHIP} color:#8fd18a;">🤝 Allies: ${allyNames}</div>`;
        }
    }
    html += `</div></div>`;

    // ── 4. Diplomacy with Other Kingdoms ──
    if (detailLevel !== 'basic') {
        const otherKingdoms = world.kingdoms.filter(k => k.id !== kingdom.id && k.isAlive);
        if (otherKingdoms.length > 0) {
            html += `<div style="${TALE_CARD}">`;
            html += `<div style="${TALE_HEAD}">🌍 Relations with Neighbors</div>`;
            for (const other of otherKingdoms) {
                const rel = kingdom.relations[other.id] || 0;
                const atWar = kingdom.wars && kingdom.wars.includes(other.id);
                let relText, relColor;
                if (atWar) { relText = '⚔️ At War'; relColor = '#e0846a'; }
                else if (rel > 50) { relText = '🤝 Allied'; relColor = '#8fd18a'; }
                else if (rel > 0) { relText = '😐 Neutral'; relColor = '#b9ae94'; }
                else if (rel > -50) { relText = '😠 Tense'; relColor = '#f0b35a'; }
                else { relText = '💢 Hostile'; relColor = '#e0846a'; }

                html += `<div style="display:flex; justify-content:space-between; padding:3px 0; font-size:11px; border-bottom:1px solid rgba(245,197,66,0.07);">`;
                html += `<span style="color:#cbbf9f;"><span style="color:${other.color};">●</span> ${other.name}</span>`;
                html += `<span style="color:${relColor};">${relText}</span>`;
                html += `</div>`;
            }
            html += `</div>`;
        }
    }

    // ── 5. Discover World History Lore ──
    let discoveredEntries = [];
    if (typeof Peoples !== 'undefined') {
        // Lords share more lore at higher disposition: 1-3 entries
        const loreCount = detailLevel === 'full' ? 3 : detailLevel === 'good' ? 2 : 1;
        discoveredEntries = Peoples.discoverLore(player, world, {
            kingdom: kingdom.id,
            count: loreCount
        });
    }

    if (discoveredEntries.length > 0) {
        html += `<div style="${TALE_CARD}">`;
        html += `<div style="${TALE_HEAD}">📖 Histories Revealed (${discoveredEntries.length})</div>`;
        html += `<div style="color:#9d937c; font-size:11px; margin-bottom:6px;">"Let me share some tales of our past..."</div>`;
        for (const entry of discoveredEntries) {
            html += `<div style="${TALE_ROW}">`;
            html += `<div style="color:#ffcf6a; font-size:10px;">Year ${entry.year}</div>`;
            html += `<div style="color:#ece2c8; font-size:12px; line-height:1.4;">${entry.text}</div>`;
            html += `</div>`;
        }
        html += `<div style="color:#8a826e; font-size:10px; font-style:italic; margin-top:4px;">View all in 📜 World History panel</div>`;
        html += `</div>`;
    }

    return html;
}
