// ============================================
// TRAVEL MODES — on foot, on horseback, by horse and cart
// ============================================
// player.travelMode: 'walk' | 'ride' | 'cart' (saved), or unset. Each mode
// multiplies a hex's days (data/travel.json modes, read by
// Infrastructure.getPlayerHexDays): riding is much quicker on open land and
// roads, little in forest and hills, none in mountains and marsh, where the
// horse is led; a horse cart is a little quicker on a road than a laden
// walker, slow off it, no way at all through mountains and marsh off the
// road, and fords cost it more. Walking is as it always was.
//
// A mode is only what can be done: riding wants a sound horse
// (player.mount, not lame); the cart wants a horse cart and a sound horse in
// its shafts, else a handcart pushed on foot (key 'handcart'); anything
// else falls back to walking (chosen). Unset, the traveller goes on foot and
// takes to the cart only when the load needs it (auto), with every carrier
// bearing the load as before.
//
// The horse tires: player.mount.fatigue (0 fresh .. 100 spent) rises with
// each day's riding or drawing (work) and is rested off overnight, less when
// it goes hungry (restNight; its hunger is the animal companions' own,
// fed from the packs, the grazing and the market's fodder:
// systems/animalCompanions.js). A tired horse is slower; pushed on when
// spent it may go lame for days (player.mount.lame) — the one roll of
// chance here, through the seedable Utils.random, and only on a horse at work.
//
// Lives in core/ beside core/inventory.js (which asks it which carriers a
// mode loads).

import { DataLoader } from './dataLoader.js';
import { Utils } from './utils.js';
import { PlayerInventory } from './inventory.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/** The modes a player can choose, in the chip's order. */
export const TRAVEL_MODES = ['walk', 'ride', 'cart'];

const DEFAULT_HORSE = {
    workPerDay: 40, restPerNight: 30, hungryRest: 12, idleRest: 25, idleBelow: 0.15, fedAbove: 30,
    workHunger: 15, tiredFrom: 50, tiredExtra: 0.5,
    lameFrom: 85, lameChance: 0.02, lameChanceMax: 0.12, lameDays: 6, lameDaysMax: 12, lameHealth: 10,
};

export const TravelModes = {
    /** data/travel.json, or {}. */
    _travel() {
        return (DataLoader._gamedata && DataLoader._gamedata.travel) || {};
    },

    /** A mode's figures by key ('walk', 'ride', 'cart', 'handcart'), or null. */
    modeConfig(key) {
        const M = _obj(TravelModes._travel().modes);
        return (M && _obj(M[key])) || null;
    },

    horseConfig() {
        return { ...DEFAULT_HORSE, ...(_obj(TravelModes._travel().horse) || {}) };
    },

    /** The terrain's class for the modes' tables (data/travel.json terrainClass; default 'open'). */
    classOf(terrainId) {
        const T = _obj(TravelModes._travel().terrainClass) || {};
        return T[terrainId] || 'open';
    },

    /**
     * A mode's multiplier for a hex of `terrainId`: on a road its road figure,
     * else its terrain class's. null when the mode has no way there.
     */
    factor(key, terrainId, onRoad = false) {
        const c = TravelModes.modeConfig(key);
        if (!c) return 1;
        if (onRoad) return _num(c.road, 1) > 0 ? _num(c.road, 1) : 1;
        const t = _obj(c.terrain) || {};
        const cls = TravelModes.classOf(terrainId);
        if (!(cls in t)) return 1;
        const f = t[cls];
        if (f === null) return null;
        return _num(f, 1) > 0 ? _num(f, 1) : 1;
    },

    /** Does the player have a horse fit to ride or draw (not lame)? */
    horseSound(player) {
        const m = player && _obj(player.mount);
        return !!m && !(_num(m.lame) > 0);
    },

    _has(player, good) {
        const inv = player && player.inventory;
        return !!inv && _num(inv[good]) > 0;
    },

    /** Could the player go this way now (`mode` 'walk' | 'ride' | 'cart')? → { ok, key, why } */
    can(player, mode) {
        if (mode === 'walk') return { ok: true, key: 'walk' };
        if (mode === 'ride') {
            if (!player || !player.mount) return { ok: false, key: 'walk', why: 'You have no horse to ride.' };
            if (!TravelModes.horseSound(player)) return { ok: false, key: 'walk', why: `${player.mount.name || 'Your horse'} is lame and must be led.` };
            return { ok: true, key: 'ride' };
        }
        if (mode === 'cart') {
            if (TravelModes._has(player, 'horse_cart') && TravelModes.horseSound(player)) return { ok: true, key: 'cart' };
            if (TravelModes._has(player, 'handcart')) return { ok: true, key: 'handcart' };
            if (TravelModes._has(player, 'horse_cart')) {
                return { ok: false, key: 'walk', why: player && player.mount ? `${player.mount.name || 'Your horse'} is lame: no horse for the shafts.` : 'Your horse cart wants a horse in the shafts.' };
            }
            return { ok: false, key: 'walk', why: 'You have no cart: a handcart or a horse cart (with a horse) from the market.' };
        }
        return { ok: false, key: 'walk', why: 'No such way to travel.' };
    },

    /**
     * The mode the player chose, as it can be done (key 'walk' | 'ride' |
     * 'cart' | 'handcart'), or null when none is chosen (auto). No load
     * needed (core/inventory.js carriers asks it).
     */
    chosen(player) {
        const want = player && player.travelMode;
        if (!TRAVEL_MODES.includes(want)) return null;
        return TravelModes.can(player, want).key;
    },

    /** Which carriers (data/packLoad.json carriers ids) bear the load as the player goes, or null for all of them (auto). */
    carryFor(player) {
        const key = TravelModes.chosen(player);
        if (!key) return null;
        const c = TravelModes.modeConfig(key);
        return c && Array.isArray(c.carry) ? c.carry : null;
    },

    /**
     * How the player goes now: { key, want, auto, fellBack, why, cfg }.
     * key: the mode's figures ('walk' | 'ride' | 'cart' | 'handcart');
     * want: what was chosen (null when auto); fellBack: the chosen way can't
     * be done (no horse, a lame one, no cart) and they walk instead.
     */
    effective(player) {
        const want = player && TRAVEL_MODES.includes(player.travelMode) ? player.travelMode : null;
        if (want) {
            const r = TravelModes.can(player, want);
            return { key: r.key, want, auto: false, fellBack: !r.ok, why: r.why || '', cfg: TravelModes.modeConfig(r.key) };
        }
        // Auto: on foot, unless the load is more than back and horse bear and a cart is to hand
        let key = 'walk';
        if (player && player.inventory && PlayerInventory.loadConfig()) {
            const C = PlayerInventory.loadConfig();
            const mountLoad = player.mount ? _num(C.carriers && C.carriers.mount && C.carriers.mount.load) : 0;
            const walkCap = PlayerInventory.getBackLoad(player) + mountLoad;
            if (PlayerInventory.getLoad(player) > walkCap + 1e-9) {
                const cart = TravelModes.can(player, 'cart');
                if (cart.ok) key = cart.key;
            }
        }
        return { key, want: null, auto: true, fellBack: false, why: '', cfg: TravelModes.modeConfig(key) };
    },

    /** effective(), remembered while the packs, the horse and the choice stay as they are (the route planner asks it every hex). */
    effectiveCached(player) {
        if (!player) return TravelModes.effective(player);
        const m = player.mount;
        let key = `${player.travelMode || ''}|${m ? (_num(m.lame) > 0 ? 'L' : 'H') : '-'}|${player.strength || 0}`;
        const inv = player.inventory;
        if (inv && !player.travelMode && (_num(inv.horse_cart) > 0 || _num(inv.handcart) > 0)) {
            // (auto: the load decides, so the packs are in the key)
            let n = 0;
            for (const id in inv) {
                const q = inv[id];
                if (q > 0) n += q * (id.length * 977 + id.charCodeAt(0) * 31 + id.charCodeAt(id.length - 1)) + 0.5;
            }
            key += `|${n}`;
        } else if (inv) {
            key += `|${_num(inv.horse_cart) > 0 ? 1 : 0}${_num(inv.handcart) > 0 ? 1 : 0}`;
        }
        // (afloat, the land's ways don't apply)
        if (player.boardedShip) key += '|ship';
        const memo = player._travelModeMemo;
        if (memo && memo.key === key && memo.inv === inv && memo.gd === DataLoader._gamedata) return memo.eff;
        const eff = TravelModes.effective(player);
        Object.defineProperty(player, '_travelModeMemo', { value: { key, inv, eff, gd: DataLoader._gamedata }, writable: true, configurable: true, enumerable: false });
        return eff;
    },

    /** Does a horse carry the player or draw their cart (Endurance XP and thirst count a hex at a share)? */
    mounted(player) {
        if (!player) return false;
        const eff = TravelModes.effectiveCached(player);
        if (eff.cfg && eff.cfg.mounted) return true;
        // (unchosen with a horse: the old reckoning, as ridden)
        return eff.auto && eff.key === 'walk' && !!player.mount;
    },

    /** The share of a hex's thirst a rider counts (data/travel.json mountedThirst). */
    mountedThirst() {
        const v = TravelModes._travel().mountedThirst;
        return Number.isFinite(v) && v >= 0 ? v : 0.4;
    },

    /** Is a horse working as the player goes this way (riding, or in the shafts)? */
    horseWorking(player, eff = TravelModes.effectiveCached(player)) {
        return !!(eff && eff.cfg && eff.cfg.horse && player && player.mount);
    },

    /** Multiplier on a hex's days from a tired horse (1 when fresh, or no horse at work). */
    tiredFactor(player, eff = TravelModes.effectiveCached(player)) {
        if (!TravelModes.horseWorking(player, eff)) return 1;
        const H = TravelModes.horseConfig();
        const f = _num(player.mount.fatigue);
        const from = _num(H.tiredFrom, 50);
        // (a fast horse of good blood covers a hex in fewer days: systems/horses.js sets mount.pace)
        const pace = _num(player.mount.pace) > 0 ? _num(player.mount.pace) : 1;
        if (!(f > from)) return 1 / pace;
        return (1 + _num(H.tiredExtra, 0.5) * Math.min(1, (f - from) / Math.max(1, 100 - from))) / pace;
    },

    /** Multiplier on a hex's days from a heavily laden cart (1 off the cart). */
    cartLoadFactor(player, eff = TravelModes.effectiveCached(player)) {
        if (!eff || (eff.key !== 'cart' && eff.key !== 'handcart') || !player || !player.inventory) return 1;
        const C = _obj(TravelModes._travel().cartLoad) || {};
        const max = PlayerInventory.getMaxLoad(player);
        if (!(max > 0) || !Number.isFinite(max)) return 1;
        const share = PlayerInventory.getLoad(player) / max;
        const from = _num(C.heavyFrom, 0.6);
        if (!(share > from)) return 1;
        return 1 + _num(C.heavyExtra, 0.25) * Math.min(1, (share - from) / Math.max(1e-6, 1 - from));
    },

    /** Extra route-planning days for leaving the road in this mode (a cart keeps to roads). */
    offRoadPathDays(eff) {
        return eff && eff.cfg ? Math.max(0, _num(eff.cfg.offRoadPath)) : 0;
    },

    /** A mode's multiplier on a ford's days (a cart's wheels in a river). */
    fordFactor(eff) {
        return eff && eff.cfg && _num(eff.cfg.ford, 1) > 0 ? _num(eff.cfg.ford, 1) : 1;
    },

    // ──────────── THE HORSE ────────────

    /** "fresh" | "tired" | "spent" | "lame" for the horse, or '' with none. */
    horseState(player) {
        const m = player && _obj(player.mount);
        if (!m) return '';
        if (_num(m.lame) > 0) return 'lame';
        const H = TravelModes.horseConfig();
        const f = _num(m.fatigue);
        if (f >= _num(H.lameFrom, 85)) return 'spent';
        if (f > _num(H.tiredFrom, 50)) return 'tired';
        return 'fresh';
    },

    /**
     * The horse worked `days` of travel (a hex's days, or the part of a long
     * crossing done today): fatigue and hunger. `hexDone`: a hex was finished
     * (pushing a spent horse on risks lameness). → a notice when it goes lame, else null.
     */
    work(player, days, hexDone = false) {
        if (!(days > 0) || !TravelModes.horseWorking(player)) return null;
        const H = TravelModes.horseConfig();
        const m = player.mount;
        // (a horse of stamina tires slower: systems/horses.js sets mount.endurance)
        m.fatigue = Math.min(100, _num(m.fatigue) + days * _num(H.workPerDay, 30) / (_num(m.endurance) > 0 ? _num(m.endurance) : 1));
        m._worked = _num(m._worked) + days;
        if (Number.isFinite(m.hunger)) m.hunger = Math.max(0, m.hunger - days * _num(H.workHunger, 15));
        const from = _num(H.lameFrom, 85);
        if (!hexDone || !(m.fatigue >= from)) return null;
        const t = Math.min(1, (m.fatigue - from) / Math.max(1, 100 - from));
        const p = _num(H.lameChance, 0.02) + (_num(H.lameChanceMax, 0.12) - _num(H.lameChance, 0.02)) * t;
        if (Utils.random() >= p) return null;
        m.lame = Utils.randInt(Math.round(_num(H.lameDays, 6)), Math.round(Math.max(_num(H.lameDays, 6), _num(H.lameDaysMax, 12))));
        if (Number.isFinite(m.health)) m.health = Math.max(1, m.health - _num(H.lameHealth, 10));
        // (the memo keyed the sound horse: it is lame now)
        player._travelModeMemo = null;
        return {
            icon: '🐎', title: 'Gone Lame', type: 'warning',
            text: `${m.name || 'Your horse'}, ridden on when spent, has gone lame. It must be led for some ${m.lame} days; feed and rest mend it sooner.`,
        };
    },

    /**
     * The night: the horse rests off its fatigue (more when fed, more again on
     * a day it did no work), and a lame one mends. → a notice when it is
     * sound again, else null. (Player.endDay, player/core/lifecycle.js.)
     */
    restNight(player) {
        const m = player && _obj(player.mount);
        if (!m) return null;
        const H = TravelModes.horseConfig();
        const fed = !Number.isFinite(m.hunger) || m.hunger > _num(H.fedAbove, 30);
        const idle = _num(m._worked) < _num(H.idleBelow, 0.15);
        let rest = fed ? _num(H.restPerNight, 30) : _num(H.hungryRest, 12);
        if (idle) rest += fed ? _num(H.idleRest, 25) : _num(H.idleRest, 25) / 2;
        if (Number.isFinite(m.fatigue) && m.fatigue > 0) {
            m.fatigue = Math.max(0, m.fatigue - rest);
            if (m.fatigue === 0) delete m.fatigue;
        }
        delete m._worked;
        if (_num(m.lame) > 0) {
            m.lame = Math.max(0, m.lame - (fed && idle ? 2 : 1));
            if (m.lame === 0) {
                delete m.lame;
                player._travelModeMemo = null;
                return { icon: '🐎', title: 'Sound Again', type: 'info', text: `${m.name || 'Your horse'} is sound again and can be ridden.` };
            }
        }
        return null;
    },

    // ──────────── CHOOSING ────────────

    /**
     * Choose how to travel. → { success, mode, key, text } (a choice that
     * can't be done now is refused, with why).
     */
    setMode(player, mode) {
        if (!player) return { success: false, reason: 'No traveller.' };
        if (!TRAVEL_MODES.includes(mode)) return { success: false, reason: 'No such way to travel.' };
        if (player.boardedShip || (player.riverBoat && player.riverBoat.aboard)) return { success: false, reason: 'You are afloat.' };
        const r = TravelModes.can(player, mode);
        if (!r.ok) return { success: false, reason: r.why };
        player.travelMode = mode;
        player._travelModeMemo = null;
        const c = TravelModes.modeConfig(r.key) || {};
        return { success: true, mode, key: r.key, text: `${c.icon || ''} ${c.name || mode}`.trim() };
    },

    /** The next mode the player can take, after the one chosen (the chip and V cycle). → mode or null when only walking is possible. */
    nextMode(player) {
        const cur = TRAVEL_MODES.includes(player && player.travelMode) ? player.travelMode : 'walk';
        const i = TRAVEL_MODES.indexOf(cur);
        for (let k = 1; k <= TRAVEL_MODES.length; k++) {
            const m = TRAVEL_MODES[(i + k) % TRAVEL_MODES.length];
            if (m === cur) continue;
            if (TravelModes.can(player, m).ok) return m;
        }
        return null;
    },

    /**
     * Can the mode carry what is held? → { ok, load, max } (max: what the
     * mode's carriers and the back bear at full pace).
     */
    loadFits(player) {
        if (!player || !PlayerInventory.loadConfig()) return { ok: true, load: 0, max: Infinity };
        const load = PlayerInventory.getLoad(player);
        const max = PlayerInventory.getMaxLoad(player);
        return { ok: !(load > max + 1e-9), load, max };
    },

    /** "🐎 riding" (the hover route and the chip), "🐎 riding (tired)", "🚶 walking". */
    label(player, eff = TravelModes.effectiveCached(player)) {
        const c = (eff && eff.cfg) || TravelModes.modeConfig('walk') || {};
        let s = `${c.icon || ''} ${c.short || c.name || eff.key}`.trim();
        if (TravelModes.horseWorking(player, eff)) {
            const st = TravelModes.horseState(player);
            if (st === 'tired' || st === 'spent') s += ` (horse ${st})`;
        }
        return s;
    },
};
