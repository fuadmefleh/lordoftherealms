// ============================================
// TIME SKIP — wait a day, three, a week, a fortnight, a season
// ============================================
// `TimeSkip.start(game, days)` runs `days` real turns, one after another, each
// through game.endDay() (ui/game/endDay.js), so every system ticks exactly as
// it does when the player presses End Turn. Between days it yields to the
// browser (the map keeps drawing, the progress bar moves, Stop / Escape work):
// a macrotask after each day, a frame every FRAME_BUDGET_MS. While it runs,
// endDay.js runs each turn at once (no 50 ms pause) and leaves the per-day view
// work — chime, reachable hexes, stats, minimap, day banner, morning brief,
// counsel badge, panel refresh, autosave — to `_settleUi` once at the end.
//
// The skip stops early on anything that needs the player (`check`):
//   - the central interrupt queue (core/interrupts.js) — any system may raise
//     one; serious notices (type 'error', or a title naming war, a siege, an
//     ambush, a crisis …) are raised into it by the capture below;
//   - a band on the player (game._pendingEncounter), a choice scene
//     (game._scene), a field battle, a panel or menu that opened by itself;
//   - death, or the day failing to end;
//   - a hostile band newly within APPROACH hexes, a new illness or wound,
//     a death in the House, hunger / tiredness / health falling past a threshold,
//     starvation setting in;
//   - your own trial a few days off (HEARING_WARN);
//   - only when the player asks for it (player.skipStops, `stopsFor`; both off
//     by default — they wait in the inbox and at court, and the digest lists
//     them): a pressing letter arriving or near its deadline (CourtLetters.pressing),
//     and the court's business (`_courtCheck`): a summons to answer a rival's
//     suit or a hearing near, petitioners come to your court or a townsfolk case
//     put before it, and again the day before they leave unheard — unless the
//     'court' standing order will answer them where you stand (player/standingOrders.js);
//   - no bed for the night where the player had taken one.
//
// Notifications during the skip are not shown one by one: they go to the
// activity log as usual and are collected for one digest at the end ("While
// the days passed…", ui/actionMenu/timeSkip.js).
//
// Nights: in the player's own house they rest there as usual; a room taken
// at an inn is taken again each night and paid for (systems/hospitality.js
// `book`); elsewhere they make camp (as Rest / Camp does).
//
// Not while travelling, at sea, in a battle or a choice scene (`canSkip`).
// Dead and waiting (the interregnum), the wait goes to
// ActionMenu.passInterregnumDays (player/afterlife.js's world-only days).

import { Interrupts } from '../core/interrupts.js';
import { Hex } from '../core/hex.js';
import { WorldUnit } from '../world/units.js';
import { Seasons } from '../world/seasons.js';
import { Hospitality } from '../systems/hospitality.js';
import { CourtLetters } from '../systems/courtLetters.js';
import { Ailments } from '../systems/ailments.js';
import { Afterlife } from '../player/afterlife.js';
import { SaveLoad } from '../systems/saveLoad.js';
import { DayTurn } from './game/dayTurn.js';
import { Petitions } from '../systems/petitions.js';
import { StandingOrders } from '../player/standingOrders.js';

/** Hexes within which a hostile band counts as approaching. */
const APPROACH = 3;
/** Needs and health thresholds (falling past one stops the skip). */
const THRESHOLDS = { hunger: 20, energy: 12, healthPct: 0.35 };
/** Serious notices: these stop a skip whatever their type. */
const SERIOUS = /war declared|besieged|siege|attacked|ambush|waylaid|crisis|rebellion|arrested|assassin|scheme strikes|struck without|plot uncovered|ultimatum|kidnap|captured|abducted|fire!|plague in|starving|covets|stores running low/i;
/** Days before a hearing (your trial, a lawsuit) the wait stops, to give you time to prepare or ride there. */
const HEARING_WARN = 3;
/** Days before petitioners (or a case) leave your court unheard that the wait stops again. */
const COURT_DUE_WARN = 1;
/** Routine notices folded away in the digest. */
const ROUTINE_TITLES = /^(auto-saved|tax collection|army upkeep|mercenary wages|informants|loan payment|production|storage|faith income|cultural income|🌙 the day's last hours|🕯️ evening company|🛏️ a good night|\S+ standing order)/i;
const BRIEF_TITLE = /steward's brief/i;
/** Comfort needs running low (ui/game/innerMap.js _checkNeedWarnings): logged, never a reason to stop a wait. */
const MINOR_NEEDS = /^\S*\s*(bored|lonely|dirty|uncomfortable)!?$/i;
/** Notices of letters and court business: with those stops off, they never stop a wait either. */
const LETTER_NOTICE = /letter|promise broken/i;
const COURT_NOTICE = /petition|unheard|lapses|lawsuit|summons|\bsuit\b/i;

/** The choices offered in the Wait menu: [days or 'season', label]. */
export const SKIP_CHOICES = [
    { id: 1, days: 1, label: 'A day', icon: '🌙' },
    { id: 3, days: 3, label: 'Three days', icon: '🌗' },
    { id: 7, days: 7, label: 'A week', icon: '📅' },
    { id: 14, days: 14, label: 'A fortnight', icon: '🗓️' },
    { id: 30, days: 30, label: 'A month', icon: '🌕' },
    { id: 'season', days: null, label: 'Until the season turns', icon: '🍂' },
];

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _hasDoc = () => typeof document !== 'undefined' && !!document.getElementById;

function _yield() {
    // One frame (the map redraws, input is handled), or a macrotask headless
    return new Promise(res => {
        if (typeof requestAnimationFrame === 'function' && _hasDoc()) requestAnimationFrame(() => setTimeout(res, 0));
        else setTimeout(res, 0);
    });
}

/** A macrotask only: the timers a day queued (a march, a scene) run first; no frame waited for. */
function _tick() {
    return new Promise(res => setTimeout(res, 0));
}

/** Milliseconds of days run back to back before the map is given a frame (the bar moves, Stop is heard). */
const FRAME_BUDGET_MS = 50;

/** Run one real turn through game.endDay(); resolves true once the day has moved on. */
async function _realDay(game) {
    const before = game.world.day;
    game._endDayConfirmed = true;
    game.endDay();
    const started = performance.now();
    while (game.isProcessingTurn) {
        await new Promise(res => setTimeout(res, 8));
        if (performance.now() - started > 60000) return false; // a day that never ends
    }
    return !!game.world && game.world.day > before;
}

/** A crossing under way (player/core/movement.js crossingStatus), or null. */
function _crossing(p, world) {
    return p && typeof p.crossingStatus === 'function' ? p.crossingStatus(world) : null;
}

export const TimeSkip = {
    APPROACH,
    THRESHOLDS,

    /** Days until the next season's turn (1–30). */
    daysToSeason(world) {
        const per = Seasons.DAYS_PER_SEASON || 30;
        const day = _num(world && world.day, 1);
        return per - ((Math.max(1, day) - 1) % per);
    },

    /** How many days a choice means today. */
    daysFor(world, choice) {
        if (choice === 'season' || (choice && choice.id === 'season')) return this.daysToSeason(world);
        const n = typeof choice === 'object' && choice ? choice.days : Number(choice);
        return Math.max(1, Math.floor(_num(n, 1)));
    },

    /** Is a skip running? */
    active(game) {
        return !!(game && game._timeSkip);
    },

    /**
     * May the player let days pass now? → { ok, reason }. `game.isProcessingTurn`
     * aside, these are the states a run of End Turns would break or skip past.
     */
    canSkip(game) {
        const p = game && game.player;
        if (!game || !game.world || !p) return { ok: false, reason: 'No game is running.' };
        if (game._timeSkip) return { ok: false, reason: 'The days are already passing.' };
        if (game.isProcessingTurn) return { ok: false, reason: 'The day is still ending.' };
        if (Afterlife.active(p)) return { ok: true, interregnum: true };
        if (p._isDead) return { ok: false, reason: 'You are dead.' };
        // Camped part-way across a hex of days (a mountain): the skip carries the crossing on
        if (p.isMoving || (p.queuedPath && !_crossing(p, game.world)) || p.autoChart) return { ok: false, reason: 'You are on the road. Arrive first, or stop the journey (Escape).' };
        if ((p.ships || []).some(s => s && s.voyage)) return { ok: false, reason: 'You are at sea. The voyage goes a day at a time.' };
        // (a passenger aboard: the passage panel lets its days go by — ui/actionMenu/passage.js)
        if (p.passage && p.passage.status === 'aboard') return { ok: false, reason: 'You are aboard as a passenger. The days go by on the passage panel.' };
        if (game._pendingEncounter) return { ok: false, reason: 'A band stands in your way.' };
        if (game._scene) return { ok: false, reason: 'A matter waits on your choice.' };
        if (game._fieldBattle) return { ok: false, reason: 'A battle is under way.' };
        return { ok: true };
    },

    /** How the player will sleep: { kind: 'house'|'inn'|'camp'|'town', house?, tier?, price?, text }. */
    lodgingPlan(game) {
        const { world, player: p } = game;
        const ownHouse = (p.houses || []).some(h => h.q === p.q && h.r === p.r);
        if (ownHouse) return { kind: 'house', text: 'You sleep under your own roof.' };
        const L = p.lodging;
        if (L && L.night === world.day) {
            const price = this._nightPrice(world, p, L.id, L.tier);
            return { kind: 'inn', id: L.id, tier: L.tier, name: L.name, price, text: `You keep your room at ${L.name}${price ? `, ${price} gold a night` : ''}.` };
        }
        const tile = world.getTile ? world.getTile(p.q, p.r) : null;
        if (tile && tile.settlement) {
            const cheapest = this.cheapestRoom(world, p);
            return { kind: 'town', cheapest, text: cheapest
                ? `No room taken: a common-room bench, or take ${String(cheapest.tierName).toLowerCase()} at ${cheapest.name} (${cheapest.price} gold a night).`
                : 'No room taken: you find a bench in a common room.' };
        }
        return { kind: 'camp', text: 'You make camp each night.' };
    },

    /** The price of another night of a room (null when it can't be had). */
    _nightPrice(world, player, id, tierId) {
        try {
            const v = Hospitality.get(world, player, id);
            return v ? Hospitality.roomPrice(world, player, v, tierId) : null;
        } catch (e) {
            return null;
        }
    },

    /** The cheapest room for tonight where the player stands: { id, tier, tierName, name, price } or null. */
    cheapestRoom(world, player) {
        let best = null;
        try {
            for (const v of Hospitality.listAt(world, player, player.q, player.r)) {
                const q = Hospitality.quote(world, player, v.id);
                if (!q) continue;
                for (const t of q.tiers) {
                    if (!t.ok) continue;
                    if (!best || t.price < best.price) best = { id: v.id, tier: t.id, tierName: t.name, name: v.name, price: t.price };
                }
            }
        } catch (e) {
            return null;
        }
        return best;
    },

    /** What the player's state is before a day, for `check` to compare against. */
    snapshot(game) {
        const { world, player: p } = game;
        const near = new Set();
        try {
            for (const u of world.units || []) {
                if (u && !u.destroyed && WorldUnit.isHostile(u) && !u.sparesPlayer
                    && Hex.wrappingDistance(u.q, u.r, p.q, p.r, world.width) <= APPROACH) near.add(u.id);
            }
        } catch (e) { /* a world without units */ }
        let letters = 0;
        const letterIds = new Set();
        const lettersDue = new Set();
        try {
            letters = _num(CourtLetters.state(p).stats.received);
            const warn = CourtLetters.dueWarnDays();
            for (const l of CourtLetters.open(p)) {
                letterIds.add(l.id);
                if (CourtLetters.pressing(l) && _num(l.expires) - _num(world.day) <= warn) lettersDue.add(l.id);
            }
        } catch (e) { letters = 0; }
        let ailments = [];
        try { ailments = Ailments.list(p).map(a => a.id); } catch (e) { ailments = []; }
        return {
            day: world.day,
            crossing: !!_crossing(p, world),
            near,
            letters,
            letterIds,
            lettersDue,
            court: this._court(game),
            ailments,
            kin: (p.children || []).filter(c => c && c.deathDay == null).length,
            spouse: p.spouse || null,
            needs: { ...(p.needs || {}) },
            health: _num(p.health, 100),
            maxHealth: _num(p.maxHealth, 100),
            starving: _num(p.starvationDays),
            panelOpen: _hasDoc() && !!document.getElementById('customPanel'),
        };
    },

    /**
     * After a day: why the skip must stop, or null. `before` is the snapshot
     * taken before the day. Returns { icon, reason, quiet? } (quiet: no digest —
     * the death screen is coming).
     */
    /** What the wait stops for besides danger: { letters, court } (both off unless the player turned them on). */
    stopsFor(player) {
        const s = (player && player.skipStops) || {};
        return { letters: s.letters === true, court: s.court === true };
    },

    /** Turn a stop on or off: kind 'letters' | 'court'. */
    setStop(player, kind, on) {
        if (!player || !['letters', 'court'].includes(kind)) return false;
        player.skipStops = { ...(player.skipStops || {}), [kind]: !!on };
        return true;
    },

    /** What waits for the player after a skip: open letters wanting an answer, petitions and cases at court. */
    waiting(game) {
        const { world, player: p } = game;
        const out = { letters: 0, pressing: 0, soonest: null, petitions: 0, cases: 0 };
        try {
            for (const l of CourtLetters.open(p)) {
                out.letters++;
                if (!CourtLetters.pressing(l)) continue;
                out.pressing++;
                const left = _num(l.expires) - _num(world.day);
                if (out.soonest == null || left < out.soonest) out.soonest = left;
            }
        } catch (e) { /* no letters */ }
        try { out.petitions = Petitions.pending(p).length; } catch (e) { out.petitions = 0; }
        out.cases = ((p && p.trials && p.trials.cases) || []).length;
        return out;
    },

    check(game, before) {
        const { world, player: p } = game;
        const stops = this.stopsFor(p);
        if (!p || p._isDead) return { icon: '💀', reason: 'Death came for you.', quiet: true };
        if (Afterlife.active(p)) return { icon: '💀', reason: 'Your life has ended.', quiet: true };
        // The central queue first: systems and serious notices feed it
        const raised = Interrupts.take(world);
        if (raised.length) {
            const top = raised[raised.length - 1];
            return { icon: top.icon || '⚠️', reason: top.reason, all: raised };
        }
        if (game._pendingEncounter) return { icon: '⚔️', reason: 'A band fell on you on the road.' };
        if (game._scene) return { icon: '❗', reason: 'A matter needs your choice.' };
        if (game._fieldBattle) return { icon: '🚩', reason: 'A battle is joined.' };
        if (before && before.crossing && !_crossing(p, world)) return { icon: '⛰️', reason: 'You have made the crossing.' };
        if (p.isMoving || (p.queuedPath && !_crossing(p, world))) return { icon: '🧭', reason: 'You are on the move.' };
        if (_hasDoc()) {
            if (document.getElementById('actionMenu')) return { icon: '❗', reason: 'Something needs your attention.' };
            if (!before.panelOpen && document.getElementById('customPanel')) return { icon: '📜', reason: 'Something needs your attention.' };
        }
        // Hostile bands newly in sight
        try {
            for (const u of world.units || []) {
                if (!u || u.destroyed || !WorldUnit.isHostile(u) || u.sparesPlayer || before.near.has(u.id)) continue;
                if (Hex.wrappingDistance(u.q, u.r, p.q, p.r, world.width) <= APPROACH && !WorldUnit.isSafeHaven(world, p.q, p.r)) {
                    return { icon: '🏴', reason: `${u.name || 'A hostile band'} is on the road nearby.` };
                }
            }
        } catch (e) { /* no units */ }
        // A new illness or wound
        try {
            const fresh = Ailments.list(p).find(a => !before.ailments.includes(a.id));
            if (fresh) return { icon: '🤒', reason: `You have taken ${Ailments.displayName ? Ailments.displayName(fresh) : 'ill'}.` };
        } catch (e) { /* no ailments */ }
        // A letter that will not wait (a war, a hostage, an ultimatum…: CourtLetters.pressing),
        // come in or near its deadline; invitations, offers and news keep in the inbox
        if (stops.letters) try {
            const seen = before.letterIds || new Set();
            const due = before.lettersDue || new Set();
            const warn = CourtLetters.dueWarnDays();
            for (const l of CourtLetters.open(p)) {
                if (!CourtLetters.pressing(l)) continue;
                const subj = l.subject ? `: ${l.subject}` : '';
                if (!seen.has(l.id)) return { icon: '✉️', reason: `A letter has come that wants an answer${subj}.` };
                const left = _num(l.expires) - _num(world.day);
                if (left <= warn && !due.has(l.id)) return { icon: '✉️', reason: `A letter's answer is due ${left <= 0 ? 'today' : `in ${left} day${left === 1 ? '' : 's'}`}${subj}.` };
            }
        } catch (e) { /* no letters */ }
        // The law's days: a summons, a hearing near, petitioners and cases at your court
        const law = this._courtCheck(game, before, stops);
        if (law) return law;
        // A death in the House
        const kin = (p.children || []).filter(c => c && c.deathDay == null).length;
        if (kin < before.kin) return { icon: '🕯️', reason: 'A death in your House.' };
        if (before.spouse && !p.spouse) return { icon: '🕯️', reason: 'Your marriage is ended.' };
        // The body: starvation, hunger, tiredness, health
        if (_num(p.starvationDays) > before.starving && before.starving === 0) return { icon: '💀', reason: 'You are starving.' };
        const needs = p.needs || {};
        if (_num(needs.hunger, 100) < THRESHOLDS.hunger && _num(before.needs.hunger, 100) >= THRESHOLDS.hunger) return { icon: '🍽️', reason: 'You are hungry.' };
        if (_num(needs.energy, 100) < THRESHOLDS.energy && _num(before.needs.energy, 100) >= THRESHOLDS.energy) return { icon: '😴', reason: 'You are exhausted.' };
        const line = _num(p.maxHealth, 100) * THRESHOLDS.healthPct;
        if (_num(p.health, 100) < line && before.health >= line) return { icon: '❤️', reason: 'Your health is failing.' };
        return null;
    },

    /**
     * The court's state for `check` to compare: pending petitions and cases
     * (and those near their last day), open lawsuits (and those near the
     * hearing), the player's own trial near.
     */
    _court(game) {
        const { world, player: p } = game;
        const day = _num(world && world.day);
        const out = { petitions: new Set(), petitionsDue: new Set(), cases: new Set(), casesDue: new Set(), suits: new Set(), suitsDue: new Set(), trialDue: false };
        try {
            for (const pet of Petitions.pending(p)) {
                out.petitions.add(pet.id);
                if (_num(pet.expiresDay) - day <= COURT_DUE_WARN) out.petitionsDue.add(pet.id);
            }
            const t = (p && p.trials) || {};
            for (const c of t.cases || []) {
                out.cases.add(c.id);
                if (_num(c.expires) - day <= COURT_DUE_WARN) out.casesDue.add(c.id);
            }
            for (const suit of t.suits || []) {
                if (!suit || suit.status !== 'open') continue;
                out.suits.add(suit.id);
                if (_num(suit.hearing) - day <= HEARING_WARN) out.suitsDue.add(suit.id);
            }
            out.trialDue = !!(t.trial && _num(t.trial.day) - day <= HEARING_WARN);
        } catch (e) { /* no court */ }
        return out;
    },

    /**
     * Why the law stops the wait, or null: a rival's suit filed against you
     * (the summons), a hearing or your trial within HEARING_WARN days,
     * petitioners or a case newly at your court or on their last day — unless
     * the 'court' standing order will answer that one where you stand.
     */
    _courtCheck(game, before, stops = { court: true }) {
        const b = before && before.court;
        if (!b) return null;
        const { world, player: p } = game;
        const day = _num(world && world.day);
        const now = this._court(game);
        const inDays = (n) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
        const t = (p && p.trials) || {};
        if (now.trialDue && !b.trialDue && t.trial) {
            return { icon: '⚖️', reason: `Your trial${t.trial.town ? ` at ${t.trial.town}` : ''} is ${inDays(_num(t.trial.day) - day)}.` };
        }
        // (your own trial always stops it, above; the rest of the court's business only when asked)
        if (!stops.court) return null;
        for (const suit of t.suits || []) {
            if (!suit || suit.status !== 'open') continue;
            const where = suit.town ? ` before the court of ${suit.town}` : '';
            const left = _num(suit.hearing) - day;
            if (!b.suits.has(suit.id) && suit.plaintiff !== 'player') {
                return { icon: '📜', reason: `A summons: ${suit.rivalName || 'a rival House'} sues you${where}; the hearing is ${inDays(left)}.` };
            }
            if (now.suitsDue.has(suit.id) && !b.suitsDue.has(suit.id)) {
                const what = suit.plaintiff === 'player' ? `your suit against ${suit.rivalName || 'a rival House'}` : `${suit.rivalName || 'a rival House'}'s suit against you`;
                return { icon: '📜', reason: `The hearing of ${what}${where} is ${inDays(left)}.` };
            }
        }
        // (the court order answers them at a seat of yours: no need to stop for those it can)
        let seat = false;
        try {
            seat = StandingOrders.get(p) === 'court' && Petitions.canHoldCourtAt(p, world, world.getTile(p.q, p.r));
        } catch (e) { seat = false; }
        for (const pet of Petitions.pending(p)) {
            if (seat && StandingOrders.petitionChoice(p, pet)) continue;
            const where = pet.ctx && pet.ctx.settlementName ? ` at ${pet.ctx.settlementName}` : '';
            const left = _num(pet.expiresDay) - day;
            if (!b.petitions.has(pet.id)) return { icon: pet.icon || '⚖️', reason: `Petitioners have come to your court${where}: ${pet.title} (hear them ${left <= 0 ? 'today' : `within ${left} days`}).` };
            if (now.petitionsDue.has(pet.id) && !b.petitionsDue.has(pet.id)) return { icon: pet.icon || '⚖️', reason: `Petitioners${where} leave unheard ${inDays(left)}: ${pet.title}.` };
        }
        for (const c of t.cases || []) {
            if (seat && StandingOrders.caseVerdict(p, world, c)) continue;
            const left = _num(c.expires) - day;
            const who = `${(c.accused && c.accused.name) || 'one'} of ${c.town || 'your town'}`;
            if (!b.cases.has(c.id)) return { icon: '⚖️', reason: `A case for your court: ${who}, accused of ${c.crimeLabel || 'a crime'} (judge it ${left <= 0 ? 'today' : `within ${left} days`}).` };
            if (now.casesDue.has(c.id) && !b.casesDue.has(c.id)) return { icon: '⚖️', reason: `The case against ${who} must be judged ${inDays(left)}, or it lapses.` };
        }
        return null;
    },

    /** A notice is serious enough to stop a skip. */
    isSerious(title, type) {
        const t = String(title || '').trim();
        if (MINOR_NEEDS.test(t)) return false;
        return type === 'error' || SERIOUS.test(t);
    },

    /** A notice the digest folds away as routine. */
    isRoutine(title, type) {
        return type === 'default' || ROUTINE_TITLES.test(String(title || '').trim());
    },

    /**
     * Put the night's bed in order before a day ends: the room again (paid),
     * or a camp. → null, or { icon, reason } when the room can't be had.
     */
    _prepareNight(game, skip) {
        const { world, player: p } = game;
        if ((p.houses || []).some(h => h.q === p.q && h.r === p.r)) return null;
        if (skip.lodge) {
            if (p.lodging && p.lodging.night === world.day) return null;
            const r = Hospitality.book(world, p, skip.lodge.id, skip.lodge.tier);
            if (!r.ok) return { icon: '🛏️', reason: `No bed at ${skip.lodge.name || 'the inn'} tonight: ${r.text}` };
            skip.lodgingPaid += _num(r.cost);
            skip.nights++;
            return null;
        }
        const tile = world.getTile ? world.getTile(p.q, p.r) : null;
        if (!(tile && tile.settlement) && !p._restTypeOverride) p._restTypeOverride = 'camp';
        return null;
    },

    /**
     * The skip itself (awaitable). opts:
     *   runDay(game) → bool|Promise<bool>  one day (default: the real game.endDay())
     *   yieldFn() → Promise                 between days (default: a frame)
     *   onProgress(skip)                    after each day
     *   lodge: { id, tier, name }           take this room each night (else the room taken tonight, if any)
     * Resolves to the skip record: { total, done, startDay, endDay, reason, cancelled, digest, … }.
     */
    async run(game, days, opts = {}) {
        const total = Math.max(1, Math.floor(_num(days, 1)));
        const can = this.canSkip(game);
        if (!can.ok) return { total, done: 0, refused: can.reason, digest: [] };
        const { world, player: p } = game;
        const runDay = opts.runDay || _realDay;
        // Between days: a frame when FRAME_BUDGET_MS of days have run since the last
        // one, else only a macrotask (a day's queued timers still run before the check)
        const yieldFn = opts.yieldFn || (() => {
            const now = performance.now();
            if (now - lastFrame < FRAME_BUDGET_MS) return _tick();
            lastFrame = now;
            return _yield();
        });
        let lastFrame = performance.now();
        const plan = this.lodgingPlan(game);
        const skip = game._timeSkip = {
            total, done: 0, stop: false, cancelled: false, reason: null,
            startDay: world.day, endDay: world.day,
            startGold: _num(p.gold), startHealth: _num(p.health, 100),
            lodge: opts.lodge || (plan.kind === 'inn' ? { id: plan.id, tier: plan.tier, name: plan.name } : null),
            lodgingPaid: 0, nights: 0,
            orders: { ran: 0, rested: 0, gold: 0, lines: [] },
            company: { evenings: 0, people: {}, met: [], soured: 0, milestones: [] },
            digest: [],
        };
        Interrupts.clear(world);
        const restore = this._capture(game, skip);
        try {
            while (skip.done < total) {
                if (skip.stop) { skip.cancelled = true; skip.reason = { icon: '✋', reason: 'You stopped the wait.' }; break; }
                const bed = this._prepareNight(game, skip);
                if (bed) { skip.reason = bed; break; }
                const before = this.snapshot(game);
                skip.dayIndex = skip.done + 1;
                let ok = false;
                // (between days the turn counts as processing, so End Turn / Enter / the
                // travel loop can't slip a day in; endDay itself needs it clear)
                game.isProcessingTurn = false;
                try {
                    ok = await runDay(game);
                } catch (e) {
                    console.error('[TimeSkip] a day failed', e);
                    ok = false;
                }
                if (!ok) { skip.reason = skip.reason || { icon: '⚠️', reason: 'The day could not end.' }; break; }
                skip.done++;
                skip.endDay = world.day;
                this._tallyOrder(skip, game.player, before.day);
                this._tallyCompany(skip, game.player, before.day);
                game.isProcessingTurn = true;
                await yieldFn();
                const why = this.check(game, before);
                if (why) { skip.reason = why; break; }
                if (opts.onProgress) opts.onProgress(skip);
            }
        } finally {
            game.isProcessingTurn = false;
            restore();
            if (game._timeSkip === skip) game._timeSkip = null;
            // What ui/game/endDay.js leaves undone while the days run back to back
            if (skip.done > 0) this._settleUi(game, skip);
            skip.endDay = game.world ? game.world.day : skip.endDay;
            skip.goldChange = _num(game.player && game.player.gold) - skip.startGold;
            skip.healthChange = _num(game.player && game.player.health, 100) - skip.startHealth;
        }
        return skip;
    },

    /**
     * The standing order's day (player/standingOrders.js keeps it on
     * player.standingOrder.last) into the skip's tally: days it ran, days it
     * fell back to rest and why, the coin it made or cost.
     */
    _tallyOrder(skip, player, day) {
        const last = player && player.standingOrder && player.standingOrder.last;
        if (!last || last.day !== day || !skip.orders) return;
        const o = skip.orders;
        if (last.ran) o.ran++;
        else o.rested++;
        o.gold += _num(last.gold);
        const key = last.ran ? last.text : (last.why || last.text);
        const row = o.lines.find(l => l.text === key && l.ran === !!last.ran);
        if (row) row.count++;
        else if (o.lines.length < 40) o.lines.push({ text: key, ran: !!last.ran, icon: last.icon, count: 1 });
    },

    /**
     * The evening's company (player/eveningCompany.js keeps it on
     * player.eveningCompany.last) into the skip's tally: evenings spent with
     * whom, faces met, evenings that went sour, ties that grew a step.
     */
    _tallyCompany(skip, player, day) {
        const last = player && player.eveningCompany && player.eveningCompany.last;
        const t = skip && skip.company;
        if (!t || !last || last.day !== day) return;
        t.evenings++;
        for (const s of last.steps || []) {
            const key = `${s.kind}|${s.who}`;
            const row = t.people[key] || (t.people[key] = { kind: s.kind, who: s.who, icon: s.icon, count: 0 });
            row.count++;
            if (s.met && !t.met.includes(s.who)) t.met.push(s.who);
            if (s.bad) t.soured++;
        }
        for (const m of last.notices || []) if (t.milestones.length < 20) t.milestones.push(m);
    },

    /**
     * Once a skip ends: the map, stats and minimap brought up to the last day,
     * and the autosave a day of it was due (an Ironman run's included) made
     * once — endDay.js skips these while the days run back to back.
     */
    _settleUi(game, skip) {
        const p = game.player;
        try {
            if (game.renderer && p && game.world && typeof p.getReachableHexes === 'function') game.renderer.reachableHexes = p.getReachableHexes(game.world);
            if (game.ui && typeof game.ui.updateStats === 'function' && p) game.ui.updateStats(p, game.world);
            if (game.minimap && typeof game.minimap.invalidate === 'function') game.minimap.invalidate();
        } catch (e) {
            console.error('[TimeSkip] refreshing the view failed', e);
        }
        if (skip.saveDue && p && !p._isDead && !Afterlife.active(p)) {
            try {
                const told = (res) => {
                    if (!game.ui || !res) return;
                    if (res.success && !SaveLoad.isIronman(game)) game.ui.showNotification('Auto-Saved', 'Game progress saved', 'default');
                    else if (!res.success && !res.superseded) game.ui.showNotification('⚠️ Not saved', res.error, 'error');
                };
                if (game.sliceDayEnd && DayTurn.canSlice() && typeof SaveLoad.saveGameSteps === 'function') {
                    // (read and written out a few milliseconds a frame, as a day's autosave is: ui/game/dayTurn.js;
                    // the turn held meanwhile so no day starts on a half-read world)
                    game.isProcessingTurn = true;
                    const steps = (function* () { (yield* SaveLoad.saveGameSteps(game)).then(told); })();
                    DayTurn.runSliced(game, steps, { onDone: () => { game.isProcessingTurn = false; } });
                } else {
                    SaveLoad.saveGame(game).then(told);
                }
            } catch (e) {
                console.error('[TimeSkip] autosave failed', e);
            }
        }
    },

    /** Ask a running skip to stop after the day under way. */
    cancel(game) {
        if (game && game._timeSkip) game._timeSkip.stop = true;
    },

    /**
     * Collect notifications while the skip runs: logged as usual (the activity
     * log), gathered for the digest, serious ones raised as interrupts. Returns
     * the function that puts showNotification back.
     */
    _capture(game, skip) {
        const ui = game.ui;
        if (!ui || typeof ui.showNotification !== 'function') return () => {};
        const own = Object.prototype.hasOwnProperty.call(ui, 'showNotification');
        const orig = ui.showNotification;
        ui.showNotification = (title, message, type = 'default') => {
            const world = game.world;
            skip.digest.push({ day: world ? world.day : 0, title: String(title || ''), message: String(message || ''), type });
            if (typeof ui._logNotification === 'function') {
                try { ui._logNotification(title, message, type); } catch (e) { /* no log */ }
            }
            const stops = this.stopsFor(game.player);
            const t = String(title || '');
            const quiet = (!stops.letters && LETTER_NOTICE.test(t)) || (!stops.court && COURT_NOTICE.test(t));
            if (world && !quiet && this.isSerious(title, type)) Interrupts.raise(world, { reason: String(title || '').trim(), icon: '⚠️', source: 'notice' });
        };
        return () => {
            if (own) ui.showNotification = orig;
            else delete ui.showNotification;
        };
    },

    /**
     * The digest, grouped: { stoppedBy, important: [...], routine: [...], brief }.
     * Duplicates (same title and text) fold into one with a count.
     */
    digestOf(skip) {
        const important = [], routine = [];
        let brief = null;
        const seen = new Map();
        for (const n of skip.digest || []) {
            if (BRIEF_TITLE.test(n.title)) { brief = n; continue; }
            const key = `${n.title}|${n.message}`;
            if (seen.has(key)) { seen.get(key).count++; continue; }
            const item = { ...n, count: 1 };
            seen.set(key, item);
            (this.isRoutine(n.title, n.type) ? routine : important).push(item);
        }
        return { stoppedBy: skip.cancelled ? null : skip.reason, important, routine, brief };
    },
};
