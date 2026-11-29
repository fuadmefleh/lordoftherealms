// npcDialog shared state + the one way a side module says a line.
import { InnerMap } from '../../world/innerMap.js';
import { NpcDisposition } from '../../systems/npcDisposition.js';
import { NpcKnowledge } from '../../systems/npcKnowledge.js';
import { NpcFamily } from '../../systems/npcFamily.js';
import { NpcBrain } from '../../systems/npcBrain.js';
// (call-time only: these import this module back — ESM cycle-safe)
import { _render, _voiceLine } from './render.js';
import { _animateDispositionChange } from './choices.js';

export const dialogState = {
    _active: false,
    _game: null,
    _npc: null,
    _lines: [],
    _lineIndex: 0,
    _overlay: null,
    _typewriteTimer: null,
    _typewriteComplete: false,
    // What this NPC saw or heard of the player's violence (systems/streetCrime.js dialogFor)
    _street: null,
};

/** Has the player already chosen `action` in this conversation? */
export function _asked(action) {
    return dialogState._lines.some(l => l._action === action);
}

/**
 * The player says `said`; the NPC answers. Every side module (work, hearts,
 * wares, school, feuds, dark deeds, gifts, tasks) speaks through this, so an
 * answer is handled the same everywhere:
 *   - a question about `opts.topic` (news, town, family…) from someone who
 *     dislikes the player may be turned away instead (NpcKnowledge.rebuff);
 *   - the goodwill it earns goes through the gift/threat multiplier, is
 *     remembered as their last dealing with the player, and ripples to kin;
 *   - `remember` (a short line) goes into what they recall of the player
 *     (the free-talk persona reads it);
 *   - with the AI voice on (systems/npcBrain.js) the written line is said in
 *     their own words, the facts kept.
 * `reply`: a string, or fn(ctx) → { text, change, raw (no multiplier), note:
 * [title, text, type?], stats (refresh the HUD), shown (already given: only
 * shown), remember, followUps, noVoice }
 * (null: "*shrugs*"). ctx: { game, npc, player, world }.
 * opts: { topic, noVoice, social (need gain, default 3), already (the player's
 * line is on the transcript already) }.
 * → the NPC's line, or null when the dialog is closed.
 */
export function _say(action, said, reply, opts = {}) {
    const game = dialogState._game;
    const npc = dialogState._npc;
    if (!dialogState._active || !game || !npc) return null;
    const player = game.player;
    const world = game.world;
    const mem = NpcDisposition.getMemory(npc);
    // (opts.already: the player's words are on the transcript already, said while they thought)
    if (!opts.already) dialogState._lines.push({ speaker: 'You', text: said, isNpc: false, _action: action });

    const rebuff = opts.topic ? NpcKnowledge.rebuff(npc, mem, opts.topic, `${npc.uid || npc.id}|${(world && world.day) || 0}|${action}`) : null;
    let res;
    if (rebuff) res = { text: rebuff, change: NpcKnowledge.config().rebuff.pester || 0, raw: true };
    else res = (typeof reply === 'function' ? reply({ game, npc, player, world }) : { text: reply }) || { text: '*shrugs* I don\'t know what you mean.' };
    const line = { speaker: npc.name, icon: npc.icon, text: res.text || '…', isNpc: true, _action: action };
    if (Array.isArray(res.followUps) && res.followUps.length) line.followUps = res.followUps;
    dialogState._lines.push(line);
    dialogState._lineIndex = dialogState._lines.length - 1;

    // (shown: goodwill already given — a gift's, a sponsored child's family's: shown and passed to kin, not given twice)
    const applied = res.change ? (res.raw ? _rawAdjust(npc, res.change) : NpcDisposition.adjustDisposition(npc, res.change, player)) : (res.shown || 0);
    if (applied) {
        _animateDispositionChange(applied);
        NpcFamily.applySocialRipple(npc, applied, InnerMap.npcs || []);
    }
    mem.lastAction = action;
    if (res.remember && typeof res.remember === 'string') {
        if (!Array.isArray(mem.memories)) mem.memories = [];
        mem.memories.push({ day: (world && world.day) || 0, text: res.remember });
        if (mem.memories.length > 20) mem.memories.splice(0, mem.memories.length - 20);
    }
    const social = opts.social != null ? opts.social : 3;
    if (social && !rebuff && player && player.modifyNeed) player.modifyNeed('social', social);
    const ui = game.ui;
    if (res.note && ui && ui.showNotification) setTimeout(() => ui.showNotification(res.note[0], res.note[1], res.note[2] || 'info'), 900);
    if (res.stats && ui && ui.updateStats) ui.updateStats(player, world);
    _render();
    if (!opts.noVoice && !res.noVoice && !dialogState._mute && NpcBrain.isEnabled()) {
        _voiceLine(line, npc, { topic: `reply:${action}`, asked: said, says: line.text });
    }
    return line;
}

/** A change taken as it is (a rebuff's sting, a refund of goodwill): no multiplier, clamped. */
function _rawAdjust(npc, delta) {
    const mem = NpcDisposition.getMemory(npc);
    const before = mem.disposition;
    mem.disposition = Math.max(0, Math.min(100, Math.round(before + delta)));
    return mem.disposition - before;
}
