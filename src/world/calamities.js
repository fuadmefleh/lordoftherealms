// ============================================
// CALAMITIES — floods, droughts, fires and the other disasters
// ============================================
// Regional events that begin, last days or weeks, and end (data/calamities.json):
// drought, flood (rivers burst their banks), hail, hard frost, blizzard, heat
// wave, great storm (gales, lightning fires), wildfire, locusts, blight,
// landslide, sea gale, sea fog, and the rare earthquake and ashfall. Each is a
// centre, a radius in hexes, a severity 0..1 and a day it lasts until.
//
//   world.calamities = { v, next, last, list: [ { id, k, q, r, rad, sev, from,
//       until, on, near } ], recent: [...] }   (saved: systems/saveLoad.js; ended ones pruned)
//
// CONTRACT (other systems read it):
//   Calamities.activeAt(world, q, r, day)  -> [{ kind, severity, until, startedDay }]
//   Calamities.processDay(world, day, player = null) -> { notices }
//   Calamities.forecast(world, q, r, opts) -> { items, lines, line, accuracy }
//   Calamities.describe(entry)             -> 'Flood (severe), until day 140'
//   Calamities.farmFactor(world, q, r, day) -> 0.3..1 (the growing season's yield; world/harvests.js)
//   Calamities.travelFactor(world, q, r, day) -> 0.05..1 (roads, fords, bridges, ice, smoke, fog)
//   Calamities.seaDanger(world, q, r, day)    -> { type, danger, name } | null (ships' storms)
//
// A calamity makes nothing: goods it destroys are simply gone out of the
// town's stores (SettlementMarket.take), the homeless walk to other towns as
// real people (TownLabour.moveMix), the dead leave the count. Shortages reach
// prices by themselves (the markets' supply and demand, PriceNews). Relief is
// the player's own grain and coin carried to the town.
//
// Rolls are hashes of the world seed (no RNG stream is drawn, so a replay
// matches and the shared stream is undisturbed). The day-end costs a few
// microseconds: one slice of the map's regions a day, and a list of at most
// `maxActive` events. Runs with player = null (the interregnum).

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Climate } from './climate.js';
import { SettlementMarket } from './settlementMarket.js';
import { TownLabour } from './townLabour.js';
import { Rivers } from './rivers.js';
import { Economy } from './economy.js';

const YEAR = 120;
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const SEASON_TEMP = { Spring: 0.05, Summer: 0.15, Autumn: -0.05, Winter: -0.15 };
const WATER = new Set(['ocean', 'deep_ocean', 'sea', 'coast', 'lake']);
const BURN = new Set(['woodland', 'boreal_forest', 'seasonal_forest', 'temperate_rainforest', 'tropical_rainforest', 'grassland', 'savanna', 'plains']);
const HIGH = new Set(['mountain', 'hills', 'highlands', 'snow_peak']);
const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _arr = (v) => (Array.isArray(v) ? v : []);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _fill = (text, vars) => String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
const _seasonOf = (day) => SEASONS[Math.floor((((day - 1) % YEAR) + YEAR) % YEAR / 30)];

function _hash(s) {
    let h = Utils.hashStr(String(s)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}
const _seed = (world) => _num(world && world.generationParams && world.generationParams.seed, 1);
/** A unit roll in this world for `key` (no RNG stream touched). */
const _roll = (world, key) => (_hash(`${_seed(world)}|cal|${key}`) % 100000) / 100000;
const _span = (pair, u) => { const [lo, hi] = Array.isArray(pair) ? pair : [pair, pair]; return _num(lo) + u * (_num(hi, lo) - _num(lo)); };
const _wrapQ = (q, w) => (w > 0 ? ((q % w) + w) % w : q);

const DEFAULTS = {
    enabled: true, region: 16, examineEvery: 7, maxActive: 48, tick: 3, recentCap: 24,
    lore: { max: 400, half: 90, floor: 0.45, ceil: 0.95, perDayOutdoors: 1, perSignSeen: 2 },
    town: { strickenDays: 60, needPerHead: 0.1, needCap: 400, remit: 0.5, reliefRenown: 0.02, reliefRenownCap: 4, rebuildGoldPerPoint: 400 },
    player: { campShare: 0.5, clothesShare: 0.4, loreShare: 0.25, coldGear: ['wool_cloak', 'fur_coat'], bolt: 8 },
    climateBias: { perWet: 5 },
    kinds: {},
    text: {},
};

let _cfg = null;
let _cfgSrc;
/** The live state the hot-path readers (route search, units) look at: set by processDay/restore/state. */
const _cur = { world: null, list: null, day: -1, cache: new Map(), cacheDay: -1, cacheN: -1 };

function _merge(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over || {})) {
        if (k.startsWith('_')) continue;
        out[k] = _obj(v) && _obj(base[k]) ? _merge(base[k], v) : v;
    }
    return out;
}

export const Calamities = {
    config() {
        const src = DataLoader._gamedata && DataLoader._gamedata.calamities;
        if (_cfg && _cfgSrc === src) return _cfg;
        _cfgSrc = src;
        _cfg = _merge(DEFAULTS, _obj(src) || {});
        _cfg.kindIds = Object.keys(_cfg.kinds);
        return _cfg;
    },

    // ── State ─────────────────────────────────────────

    state(world) {
        if (!world) return null;
        let st = _obj(world.calamities);
        if (!st || st.v !== 1) st = world.calamities = { v: 1, next: 1, last: 0, list: [], recent: [] };
        if (!Array.isArray(st.list)) st.list = [];
        if (!Array.isArray(st.recent)) st.recent = [];
        if (!(st.next >= 1)) st.next = 1;
        _cur.world = world;
        _cur.list = st.list;
        return st;
    },

    serialize(world) {
        const st = world && _obj(world.calamities);
        if (!st) return null;
        return { v: 1, next: st.next, last: st.last, list: st.list.map(e => ({ ...e })), recent: st.recent.slice(-Calamities.config().recentCap) };
    },

    restore(saved, world) {
        if (!world) return;
        _cur.cache.clear();
        if (!_obj(saved) || saved.v !== 1) { world.calamities = null; Calamities.state(world); return; }
        world.calamities = { v: 1, next: _num(saved.next, 1), last: _num(saved.last), list: _arr(saved.list).filter(e => e && typeof e.k === 'string'), recent: _arr(saved.recent) };
        Calamities.state(world);
    },

    // ── Reading ───────────────────────────────────────

    /** Does the entry's footprint cover (q, r)? Radius, then the kind's own ground. */
    covers(world, e, q, r) {
        const def = Calamities.config().kinds[e.k];
        if (!def) return false;
        const d = Hex.wrappingOffsetDistance(e.q, e.r, q, r, _num(world.width, 80));
        if (d > e.rad) return false;
        const cover = def.cover || 'any';
        if (cover === 'any') return true;
        const t = typeof world.getTile === 'function' ? world.getTile(_wrapQ(q, world.width), r) : null;
        if (!t) return false;
        const id = t.terrain && t.terrain.id;
        const water = WATER.has(id);
        if (cover === 'land') return !water;
        if (cover === 'water') return water;
        if (cover === 'burn') return BURN.has(id);
        if (cover === 'high') return HIGH.has(id);
        if (cover === 'river') {
            if (water) return false;
            if (t.hasRiver) return true;
            // the flood plain: low ground at the river's edge
            if (d > Math.ceil(e.rad * 0.7)) return false;
            for (const n of Hex.neighbors(q, r)) {
                const nt = world.getTile(_wrapQ(n.q, world.width), n.r);
                if (nt && nt.hasRiver && !(nt.terrain && WATER.has(nt.terrain.id))) return !HIGH.has(id);
            }
            return false;
        }
        return true;
    },

    _live(world, day) {
        const st = world && _obj(world.calamities);
        return st && st.list.length ? st.list : null;
    },

    /**
     * Calamities in force at a hex: [{ kind, severity, until, startedDay }].
     * An event that has not begun (its warning days) or is over does not count.
     */
    activeAt(world, q, r, day = world && world.day) {
        const list = Calamities._live(world, day);
        if (!list) return [];
        const out = [];
        for (const e of list) {
            if (e.from > day || e.until < day) continue;
            if (!Calamities.covers(world, e, q, r)) continue;
            out.push({ kind: e.k, severity: e.sev, until: e.until, startedDay: e.from });
        }
        return out;
    },

    /** Any calamity in force anywhere (the cheap test for the hot paths). */
    anyActive(world, day = world && world.day) {
        const list = Calamities._live(world, day);
        if (!list) return false;
        for (const e of list) if (e.from <= day && e.until >= day) return true;
        return false;
    },

    /** A line for one entry (as activeAt returns it). */
    describe(entry) {
        if (!entry) return '';
        const def = Calamities.config().kinds[entry.kind || entry.k] || {};
        const sev = _num(entry.severity != null ? entry.severity : entry.sev);
        const word = sev >= 0.8 ? 'terrible' : sev >= 0.6 ? 'severe' : sev >= 0.4 ? 'serious' : 'mild';
        return `${def.label || entry.kind || entry.k} (${word}), until day ${entry.until}`;
    },

    /** Icon, label and severity word for UI rows. */
    info(entry) {
        const def = Calamities.config().kinds[entry && (entry.kind || entry.k)] || {};
        return { icon: def.icon || '⚠️', label: def.label || '', text: Calamities.describe(entry) };
    },

    /** Share of the growing season's yield that survives (1 = untouched) at a hex. */
    farmFactor(world, q, r, day = world && world.day) {
        const list = Calamities._live(world, day);
        if (!list) return 1;
        const C = Calamities.config();
        const season = _seasonOf(day);
        let f = 1;
        for (const e of list) {
            if (e.from > day || e.until < day) continue;
            const def = C.kinds[e.k];
            if (!def || !(def.farm > 0)) continue;
            // winter's fields lie bare; frost and hail bite only what stands
            if (season === 'Winter' && e.k !== 'flood') continue;
            if (!Calamities.covers(world, e, q, r)) continue;
            f *= 1 - _clamp(e.sev * def.farm, 0, 0.95);
        }
        return _clamp(f, 0.05, 1);
    },

    /**
     * Speed multiplier (0.05..1) of a hex's crossing: floods and bridges washed out, snow,
     * smoke, fog and gales at sea. Land marchers, travellers and ships all read it.
     */
    travelFactor(world, q, r, day = world && world.day) {
        const list = Calamities._live(world, day);
        if (!list) return 1;
        const C = Calamities.config();
        let f = 1;
        let tile;
        for (const e of list) {
            if (e.from > day || e.until < day) continue;
            const def = C.kinds[e.k];
            if (!def || !(def.travel > 0)) continue;
            if (!Calamities.covers(world, e, q, r)) continue;
            f *= 1 - _clamp(e.sev * def.travel, 0, 0.95);
            if (e.k === 'flood' && def.fordBlock != null) {
                tile = tile || world.getTile(_wrapQ(q, world.width), r);
                if (tile && tile.hasRiver && !(tile.terrain && WATER.has(tile.terrain.id))) {
                    const how = Rivers.crossingAt(tile);
                    if (how === 'bridge') {
                        // a bridge swept away: stays gone for the flood's duration
                        if (e.sev >= def.bridgeWash && _roll(world, `wash|${e.id}|${q},${r}`) < (e.sev - def.bridgeWash) * 2 + 0.2) f *= 0.1;
                    } else if (how !== 'town' && e.sev >= def.fordBlock) {
                        f *= 0.08; // fords and ferries closed: the water is too high to wade
                    }
                }
            }
        }
        return _clamp(f, 0.05, 1);
    },

    /** The worst gale, fog or quake at sea over (q, r): { type, danger, name } or null (Ships._stormAtSea). */
    seaDanger(world, q, r, day = world && world.day) {
        const list = Calamities._live(world, day);
        if (!list) return null;
        const C = Calamities.config();
        let best = null;
        for (const e of list) {
            if (e.from > day || e.until < day) continue;
            const def = C.kinds[e.k];
            if (!def || !(def.sea > 0)) continue;
            if (!Calamities.covers(world, e, q, r)) continue;
            const danger = _r2(e.sev * def.sea);
            if (!best || danger > best.danger) best = { type: (def.label || e.k).toLowerCase(), danger, name: e.near ? `the ${(def.label || e.k).toLowerCase()} off ${e.near}` : null, kind: e.k };
        }
        return best;
    },

    /**
     * The hot-path read for a route search over many hexes (Infrastructure.getPlayerHexDays): the
     * live world's factor at a tile, cached per day.
     */
    tileFactor(tile, day) {
        const w = _cur.world;
        const list = _cur.list;
        if (!w || !list || !list.length || !tile || !Number.isFinite(tile.q)) return 1;
        const d = Number.isFinite(day) ? day : w.day;
        if (_cur.cacheDay !== d || _cur.cacheN !== list.length) { _cur.cache.clear(); _cur.cacheDay = d; _cur.cacheN = list.length; }
        const key = tile.r * 4096 + tile.q;
        let f = _cur.cache.get(key);
        if (f === undefined) { f = Calamities.travelFactor(w, tile.q, tile.r, d); _cur.cache.set(key, f); }
        return f;
    },

    /** The player's own hex, for the action menu: what is in force here, as lines. */
    linesAt(world, q, r, day = world && world.day) {
        return Calamities.activeAt(world, q, r, day).map(a => { const i = Calamities.info(a); return `${i.icon} ${i.text}`; });
    },

    /** Recent news within `radius` hexes of a place (for rumours, the almanac): [{ icon, text, day }]. */
    newsAt(world, q, r, day = world && world.day, radius = 40) {
        const st = world && _obj(world.calamities);
        if (!st) return [];
        const C = Calamities.config();
        const out = [];
        for (const e of st.list.concat(st.recent)) {
            if (e.from > day || (e.until != null && e.until < day - 30)) continue;
            if (Hex.wrappingOffsetDistance(e.q, e.r, q, r, _num(world.width, 80)) > radius + e.rad) continue;
            const def = C.kinds[e.k] || {};
            out.push({ icon: def.icon || '⚠️', day: e.from, text: `${def.label || e.k}${e.near ? ` about ${e.near}` : ''}${e.until < day ? ' (ended)' : ''}` });
        }
        return out.sort((a, b) => b.day - a.day).slice(0, 6);
    },

    // ── Weather lore ──────────────────────────────────

    /** How well the player reads the signs, floor..ceil, by player.weatherLore. */
    accuracy(player) {
        const L = Calamities.config().lore;
        const lore = Math.max(0, _num(player && player.weatherLore));
        return _r2(L.floor + (L.ceil - L.floor) * (1 - Math.exp(-lore / Math.max(1, L.half))));
    },

    /** A line on the skill, for panels. */
    loreWord(player) {
        const a = Calamities.accuracy(player);
        return a >= 0.85 ? 'a weatherwise eye' : a >= 0.7 ? 'a fair eye for the sky' : a >= 0.55 ? 'some feel for the weather' : 'little feel for the weather';
    },

    /**
     * What the signs foretell at a place (q, r) in the next days (weather lore). The signs are
     * only as reliable as the reader (opts.player: accuracy rises with player.weatherLore): a poor
     * reader misses some and cries wolf at others — each a fixed fate per day, never random.
     * → { items: [{ kind, inDays, sure, sign, text, icon }], lines, line, accuracy }
     */
    forecast(world, q, r, opts = {}) {
        const out = { items: [], lines: [], line: '', accuracy: Calamities.accuracy(opts.player) };
        if (!world) return out;
        const day = _num(opts.day, _num(world.day, 1));
        const C = Calamities.config();
        const acc = out.accuracy;
        const ahead = _num(opts.days, 8);
        const st = _obj(world.calamities);
        const width = _num(world.width, 80);
        if (st) {
            for (const e of st.list) {
                if (e.until < day) continue;
                const def = C.kinds[e.k];
                if (!def) continue;
                const d = Hex.wrappingOffsetDistance(e.q, e.r, q, r, width);
                if (d > e.rad + 12) continue;
                const inDays = Math.max(0, e.from - day);
                if (inDays > ahead) continue;
                const here = d <= e.rad;
                if (_roll(world, `seen|${e.id}|${day}`) > acc + (inDays === 0 ? 0.3 : 0)) continue; // missed the signs
                const sure = _roll(world, `sure|${e.id}`) < acc;
                const when = inDays <= 0 ? 'now' : inDays === 1 ? 'tomorrow' : `in about ${Math.max(1, inDays + (sure ? 0 : (_roll(world, `slip|${e.id}`) < 0.5 ? -1 : 1)))} days`;
                out.items.push({
                    kind: e.k, inDays, sure, icon: def.icon, sign: def.sign,
                    text: inDays <= 0
                        ? `${def.icon} ${def.label} ${here ? 'is upon you' : 'rages nearby'}${e.until >= day ? `, lasting until day ${e.until}` : ''}`
                        : `${def.icon} ${def.sign}. ${sure ? 'A' : 'Perhaps a'} ${def.label.toLowerCase()} ${here ? 'will come' : 'will strike nearby'} ${when}.`,
                });
            }
        }
        // False omens: a poor reader sees storms in every cloud
        if (acc < 0.9 && _roll(world, `omen|${day}|${q},${r}`) < (1 - acc) * 0.18) {
            const ids = ['storm', 'frost', 'hail', 'flood'].filter(k => C.kinds[k]);
            const k = ids[_hash(`${day}|${q}|${r}`) % Math.max(1, ids.length)];
            const def = C.kinds[k];
            if (def && !out.items.some(i => i.kind === k)) out.items.push({ kind: k, inDays: 2, sure: false, icon: def.icon, sign: def.sign, omen: true, text: `${def.icon} ${def.sign}. Perhaps a ${def.label.toLowerCase()} is coming.` });
        }
        // The ordinary weather's next days (world/weather.js: it can be read off the sky)
        if (world.weather && typeof world.weather.getForecast === 'function') {
            const wf = world.weather.getForecast(q, r, 3);
            for (let i = 0; i < wf.length; i++) {
                if (!['storm', 'blizzard', 'snow', 'heatwave'].includes(wf[i])) continue;
                if (out.items.some(x => x.kind === wf[i] || (wf[i] === 'storm' && x.kind === 'storm'))) continue;
                if (_roll(world, `wx|${day}|${i}|${q},${r}`) > acc) continue;
                out.items.push({ kind: wf[i], inDays: i + 1, sure: acc >= 0.75, icon: '🌤️', sign: 'the sky', text: `The sky says ${wf[i] === 'heatwave' ? 'a heat wave' : wf[i]} ${i === 0 ? 'tomorrow' : `in ${i + 1} days`}.` });
                break;
            }
        }
        out.items.sort((a, b) => a.inDays - b.inDays);
        out.lines = out.items.map(i => i.text);
        out.line = out.lines.length ? out.lines.slice(0, 2).join(' ') : `The signs are quiet (${Calamities.loreWord(opts.player)}).`;
        return out;
    },

    /** Everything the rest and camp panels want: the forecast, and the ground you lie on. */
    campLine(world, player) {
        if (!world || !player) return '';
        const f = Calamities.forecast(world, player.q, player.r, { player });
        let line = f.line;
        const tile = typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
        if (tile && tile.hasRiver && f.items.some(i => i.kind === 'flood')) line += ' You lie on low ground by the river: move to higher ground.';
        return line;
    },

    // ── The day ───────────────────────────────────────

    /**
     * One day: a slice of the regions is looked at for new events, the begun ones touch the towns,
     * the ended ones are told and dropped. → { notices }
     */
    processDay(world, day, player = null) {
        const out = { notices: [] };
        const C = Calamities.config();
        if (!world || !C.enabled) return out;
        day = _num(day, _num(world.day, 1));
        const st = Calamities.state(world);
        if (st.last === day) return out;
        st.last = day;
        Calamities._spawn(world, st, C, day);
        const tick = Math.max(1, C.tick);
        for (let i = st.list.length - 1; i >= 0; i--) {
            const e = st.list[i];
            if (day >= e.from && !e.on) { e.on = 1; Calamities._begin(world, e, C, day, player, out); }
            else if (e.on && (e.id + day) % tick === 0 && day <= e.until) Calamities._drain(world, e, C, day, tick);
            if (e.on && e.k === 'storm' && day <= e.until) Calamities._lightning(world, st, C, e, day);
            if (e.until < day) {
                Calamities._end(world, st, e, C, day, player, out);
                st.list.splice(i, 1);
            }
        }
        _cur.cache.clear();
        // The sky read every day outdoors teaches (never in the world tick: no player)
        if (player) {
            const L = C.lore;
            const t = typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
            if (t && !t.settlement && !player.boardedShip) player.weatherLore = Math.min(L.max, _num(player.weatherLore) + L.perDayOutdoors);
        }
        return out;
    },

    /** The slice of regions looked at today: each region once every `examineEvery` days. */
    _spawn(world, st, C, day) {
        const W = _num(world.width, 80), H = _num(world.height, 60);
        const cell = Math.max(4, C.region);
        const nx = Math.max(1, Math.ceil(W / cell)), ny = Math.max(1, Math.ceil(H / cell));
        const every = Math.max(1, C.examineEvery);
        if (st.list.length >= C.maxActive) return;
        const season = _seasonOf(day);
        const examsPerYear = YEAR / every;
        for (let idx = day % every; idx < nx * ny; idx += every) {
            const gx = idx % nx, gy = Math.floor(idx / nx);
            for (const kind of C.kindIds) {
                const def = C.kinds[kind];
                const sw = def.seasons ? _num(def.seasons[season], 1) : 1;
                if (!(sw > 0)) continue;
                const mean = def.seasons ? Object.values(def.seasons).reduce((a, b) => a + _num(b), 0) / 4 : 1;
                let p = _num(def.perYear) * (sw / Math.max(0.05, mean)) / examsPerYear;
                if (!(p > 0)) continue;
                const base = `${kind}|${gx},${gy}|${day}`;
                // (a cheap first gate: most kinds on most days stop here, before any tile is read)
                if (_roll(world, `p|${base}`) > p * 4) continue;
                // the centre: the first of a few hashed hexes in the region that suits the kind
                let centre = null;
                for (let a = 0; a < 4 && !centre; a++) {
                    const cq = _wrapQ(gx * cell + Math.floor(_roll(world, `cq${a}|${base}`) * cell), W);
                    const cr = Math.min(H - 1, gy * cell + Math.floor(_roll(world, `cr${a}|${base}`) * cell));
                    if (cr < 0 || cr >= H) continue;
                    if (Calamities._suits(world, def, cq, cr, day, season)) centre = { q: cq, r: cr };
                }
                if (!centre) continue;
                // the climate and what already afflicts the place
                const tile = world.getTile(centre.q, centre.r);
                const wet = Climate.wetAt(world, centre.q, centre.r, day);
                if (def.wetBias) p *= _clamp(1 + def.wetBias * wet * _num(C.climateBias.perWet, 5), 0.25, 3);
                if (def.boost) for (const [b, m] of Object.entries(def.boost)) if (Calamities._kindNear(st, b, centre.q, centre.r, world, day)) p *= m;
                if (tile && tile.moisture != null && def.wetBias) p *= _clamp(1 + def.wetBias * (_num(tile.moisture, 0.5) - 0.5) * 1.2, 0.4, 1.8);
                if (_roll(world, `p|${base}`) > p) continue;
                if (Calamities._overlaps(st, kind, centre, world, def)) continue;
                Calamities._make(world, st, C, kind, def, centre.q, centre.r, day, base);
                if (st.list.length >= C.maxActive) return;
            }
        }
    },

    _kindNear(st, kind, q, r, world, day) {
        for (const e of st.list) if (e.k === kind && e.until >= day && Hex.wrappingOffsetDistance(e.q, e.r, q, r, _num(world.width, 80)) <= e.rad) return true;
        return false;
    },

    _overlaps(st, kind, c, world, def) {
        const W = _num(world.width, 80);
        for (const e of st.list) if (e.k === kind && Hex.wrappingOffsetDistance(e.q, e.r, c.q, c.r, W) < e.rad + _num(def.radius && def.radius[0], 4)) return true;
        return false;
    },

    /** Does this hex suit the kind (ground, warmth)? */
    _suits(world, def, q, r, day, season) {
        const t = world.getTile(q, r);
        if (!t || !t.terrain) return false;
        const id = t.terrain.id;
        const water = WATER.has(id);
        switch (def.need) {
            case 'land': if (water) return false; break;
            case 'water': if (!water) return false; break;
            case 'river': if (water || !t.hasRiver) return false; break;
            case 'burn': if (!BURN.has(id)) return false; break;
            case 'high': if (!HIGH.has(id)) return false; break;
            case 'volcano': if (!(t._volcano != null || id === 'volcano' || t.volcano)) return false; break;
            default: break;
        }
        if (def.temp) {
            const base = typeof t.temperature === 'number' ? t.temperature : 0.5;
            const temp = _clamp(base + (SEASON_TEMP[season] || 0) + Climate.tempAt(world, t, day), 0, 1);
            if (temp < def.temp[0] || temp > def.temp[1]) return false;
        }
        return true;
    },

    _make(world, st, C, kind, def, q, r, day, base) {
        const sev = _r2(_span(def.sev, _roll(world, `sev|${base}`)));
        const e = {
            id: st.next++, k: kind, q, r,
            rad: Math.round(_span(def.radius, _roll(world, `rad|${base}`))),
            sev,
            from: day + Math.round(_span(def.lead || [0, 0], _roll(world, `lead|${base}`))),
            until: 0, on: 0, near: null,
        };
        e.until = e.from + Math.max(1, Math.round(_span(def.days, _roll(world, `dur|${base}`)) * (0.7 + 0.3 * sev)));
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        let bd = Infinity;
        for (const s of views) {
            const d = Hex.wrappingOffsetDistance(q, r, s.q, s.r, _num(world.width, 80));
            if (d < bd) { bd = d; e.near = s.name; }
        }
        st.list.push(e);
        return e;
    },

    // ── What it does to towns ─────────────────────────

    _townsIn(world, e) {
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        const out = [];
        for (const s of views) {
            if (Hex.wrappingOffsetDistance(e.q, e.r, s.q, s.r, _num(world.width, 80)) > e.rad) continue;
            if (Calamities.covers(world, e, s.q, s.r) || (Calamities.config().kinds[e.k].cover === 'water')) out.push(s);
        }
        return out;
    },

    /** The first day of an event: its impact on every town in its footprint, and the news. */
    _begin(world, e, C, day, player, out) {
        const def = C.kinds[e.k];
        if (!def) return;
        const st = world.calamities;
        st.recent.push({ id: e.id, k: e.k, q: e.q, r: e.r, rad: e.rad, sev: e.sev, from: e.from, until: e.until, near: e.near });
        if (st.recent.length > C.recentCap) st.recent.shift();
        const hit = [];
        if (def.impact) for (const s of Calamities._townsIn(world, e)) {
            const r = Calamities._strike(world, s, e, def, C, day);
            if (r) hit.push(r);
        }
        if (player && Hex.wrappingOffsetDistance(e.q, e.r, player.q, player.r, _num(world.width, 80)) <= e.rad + 25) {
            const t = _fill(def.begin, { near: e.near || 'the land' });
            out.notices.push({ icon: def.icon, title: def.label, text: hit.length ? `${t} ${hit.map(h => h.line).join(' ')}` : t, type: e.sev >= 0.6 ? 'warning' : 'info' });
        }
    },

    /** Impact on one town: buildings damaged, goods destroyed, people dead and homeless (and fled). */
    _strike(world, s, e, def, C, day) {
        const im = def.impact;
        const sev = e.sev;
        const lines = [];
        if (im.damage > 0) s.damage = Math.round(Math.min(0.9, _num(s.damage) + im.damage * sev) * 1000) / 1000;
        const pop0 = Math.max(0, _num(s.population));
        const dead = im.dead > 0 ? Math.min(Math.max(0, pop0 - 10), Math.round(pop0 * im.dead * sev)) : 0;
        if (dead > 0) s.population = Math.max(1, pop0 - dead);
        // goods destroyed: out of the town's stores, made into nothing, never moved elsewhere
        let lost = 0;
        if (im.goods && SettlementMarket.ensure) {
            const share = _clamp(_num(im.goods.share) * sev, 0, 0.9);
            for (const g of _arr(im.goods.list)) {
                if (!SettlementMarket.tracks(g)) continue;
                const have = SettlementMarket.stock(s, g);
                if (have <= 0) continue;
                lost += SettlementMarket.take(s, g, have * share);
            }
            if (s.economy && Number.isFinite(s.economy.food) && im.goods.list.includes('grain')) s.economy.food = Math.floor(s.economy.food * (1 - share * 0.5));
        }
        const fled = im.homeless > 0 ? Calamities._flee(world, s, Math.round(pop0 * im.homeless * sev), e) : 0;
        if (im.damage > 0 || dead || lost > 0) s.happiness = _clamp(_num(s.happiness, 50) - 10 * sev, 0, 100);
        const T = C.town;
        const need = Math.min(T.needCap, Math.round(pop0 * T.needPerHead * sev * (im.damage > 0 ? 1 : 0.4)));
        s.stricken = { kind: e.k, id: e.id, day, until: day + T.strickenDays, sev, need: Math.max(_num(s.stricken && s.stricken.until > day ? s.stricken.need : 0), need), dead, fled };
        if (dead) lines.push(`${dead} dead`);
        if (fled) lines.push(`${fled} homeless leave`);
        if (lost >= 1) lines.push(`${Math.round(lost)} measures of stores lost`);
        return { town: s.name, line: `${s.name}: ${lines.length ? lines.join(', ') : 'damaged'}.`, dead, fled, lost };
    },

    /** The homeless walk to the nearest towns (real people, with their trades: TownLabour.moveMix). */
    _flee(world, s, n, e) {
        if (!(n >= 1)) return 0;
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        const W = _num(world.width, 80);
        const cands = views.filter(t => t !== s && _num(t.population) > 0 && !(t.stricken && t.stricken.until > _num(world.day) && t.stricken.id === e.id)
            && (s.kingdom == null || t.kingdom === s.kingdom))
            .map(t => ({ t, d: Hex.wrappingOffsetDistance(s.q, s.r, t.q, t.r, W) }))
            .filter(x => x.d <= 14 && x.d > 0)
            .sort((a, b) => a.d - b.d).slice(0, 3);
        if (!cands.length) return 0;
        const wts = cands.map(x => Math.sqrt(Math.max(1, _num(x.t.population))) / Math.max(1, x.d));
        const wsum = wts.reduce((a, b) => a + b, 0);
        let moved = 0;
        const fk = `${s.q},${s.r}`;
        cands.forEach((x, i) => {
            const want = i === cands.length - 1 ? n - moved : Math.floor(n * wts[i] / wsum);
            const got = TownLabour.moveMix(s, x.t, want, 10);
            if (!(got > 0)) return;
            moved += got;
            const lt = x.t.labour;
            if (lt) { // (remembered as refugees: they go home when it is safe, systems/labour.js)
                lt.refugees = _num(lt.refugees) + got;
                lt.from = _obj(lt.from) || {};
                lt.from[fk] = _num(lt.from[fk]) + got;
            }
        });
        return moved;
    },

    /** Daily spoilage while an event lasts (stores spoiled: gone, not moved). */
    _drain(world, e, C, day, tick) {
        const def = C.kinds[e.k];
        if (!def || !def.drain) return;
        const share = _clamp(_num(def.drain.share) * e.sev * tick, 0, 0.5);
        if (!(share > 0)) return;
        for (const s of Calamities._townsIn(world, e)) {
            for (const g of _arr(def.drain.list)) {
                if (!SettlementMarket.tracks(g)) continue;
                const have = SettlementMarket.stock(s, g);
                if (have > 0) SettlementMarket.take(s, g, have * share);
            }
        }
    },

    /** Lightning in a great storm may light the dry wood. */
    _lightning(world, st, C, e, day) {
        const def = C.kinds[e.k];
        if (!(def.fire > 0) || st.list.length >= C.maxActive) return;
        const dry = Climate.wetAt(world, e.q, e.r, day) < 0 || ['Summer', 'Autumn'].includes(_seasonOf(day));
        if (_roll(world, `fire|${e.id}|${day}`) > def.fire * e.sev * (dry ? 2 : 0.4)) return;
        const fdef = C.kinds.wildfire;
        if (!fdef) return;
        for (let a = 0; a < 6; a++) {
            const q = _wrapQ(e.q + Math.round((_roll(world, `fq${a}|${e.id}|${day}`) * 2 - 1) * e.rad), _num(world.width, 80));
            const r = e.r + Math.round((_roll(world, `fr${a}|${e.id}|${day}`) * 2 - 1) * e.rad);
            const t = world.getTile(q, r);
            if (!t || !t.terrain || !BURN.has(t.terrain.id)) continue;
            if (Calamities._kindNear(st, 'wildfire', q, r, world, day)) return;
            Calamities._make(world, st, C, 'wildfire', fdef, q, r, day, `lightning|${e.id}|${day}`).from = day;
            return;
        }
    },

    _end(world, st, e, C, day, player, out) {
        const def = C.kinds[e.k];
        if (!def || !e.on) return;
        if (player && Hex.wrappingOffsetDistance(e.q, e.r, player.q, player.r, _num(world.width, 80)) <= e.rad + 25 && e.sev >= 0.4) {
            out.notices.push({ icon: def.icon, title: `${def.label} ends`, text: _fill(def.end, { near: e.near || 'the land' }), type: 'info' });
        }
    },

    // ── The player ────────────────────────────────────

    /**
     * Exposure for a traveller waking where a calamity rages (worldEvents._applyPlayerWeather):
     * cold, heat, hail, gales, lightning, smoke, falling rock — unless sheltered; a camp halves it,
     * warm clothes and a good eye for the signs blunt it. Adds to result.weatherHealthLost.
     */
    applyToPlayer(world, player, tile, result) {
        if (!world || !player || !result || player.boardedShip) return;
        const day = _num(world.day, 1);
        const here = Calamities.activeAt(world, player.q, player.r, day);
        if (!here.length) return;
        const C = Calamities.config();
        const P = C.player;
        const rest = player._lastRestType || 'outdoors';
        const housed = !!(tile && tile.settlement) || rest === 'inn' || rest === 'ownHouse';
        const names = [];
        let lost = 0;
        let bolt = false;
        let inv = _obj(player.inventory) || {};
        const geared = _arr(P.coldGear).some(g => _num(inv[g]) > 0);
        for (const a of here) {
            const def = C.kinds[a.kind] || {};
            names.push(def.label || a.kind);
            const ex = def.exposure;
            if (!ex || housed) continue;
            let dmg = 0;
            for (const [type, n] of Object.entries(ex)) {
                let d = n * a.severity;
                if (type === 'cold' && geared) d *= 1 - P.clothesShare;
                dmg += d;
            }
            if (def.bolt > 0 && _roll(world, `bolt|${player.q},${player.r}|${day}`) < def.bolt * a.severity * (rest === 'camp' ? 1 : 1.3)) {
                dmg += P.bolt * (0.6 + a.severity * 0.6);
                bolt = true;
            }
            if (def.buried > 0 && _roll(world, `bury|${player.q},${player.r}|${day}`) < def.buried * a.severity) dmg += 4 + 6 * a.severity;
            const lore = Calamities.accuracy(player) - C.lore.floor;
            dmg *= 1 - P.loreShare * _clamp(lore / Math.max(0.01, C.lore.ceil - C.lore.floor), 0, 1);
            if (rest === 'camp') dmg *= P.campShare;
            lost += dmg;
        }
        lost = Math.round(lost);
        if (lost > 0) {
            player.health = Math.max(1, _num(player.health) - lost);
            if (typeof player.modifyNeed === 'function' && player.needs) player.modifyNeed('comfort', -lost * 3);
            result.weatherHealthLost = _num(result.weatherHealthLost) + lost;
        }
        result.calamities = here.map(a => a.kind);
        result.calamityNote = `${names.join(' and ')}${bolt ? ': ' + (C.text.bolt || 'Struck by lightning!') : ''}${lost > 0 ? ` (health -${lost})` : housed ? ' (you are under a roof)' : ''}`;
    },

    // ── Towns and relief ──────────────────────────────

    /** Is a settlement stricken (a calamity struck it within `strickenDays`)? → its record or null. */
    stricken(s, day) {
        const k = s && s.stricken;
        return k && k.until > _num(day, 0) ? k : null;
    },

    /** The share of this town's tax a crown or lord remits while it is stricken (marketDynamics.collectTaxes). */
    taxFactor(s, day) {
        const k = Calamities.stricken(s, day);
        return k ? 1 - Calamities.config().town.remit * _clamp(_num(k.sev, 0.5) + 0.3, 0, 1) : 1;
    },

    /**
     * The player sends grain (from their pack) to a stricken town: it goes into the town's own
     * stores (SettlementMarket.add: real goods, from the player), the town's need falls, and the
     * giver's name rises (renown, karma, the town's good opinion). opts.good defaults to grain.
     * → { success, reason?, gave, renown, need }
     */
    relief(world, player, s, n, opts = {}) {
        const C = Calamities.config();
        const day = _num(world && world.day, 1);
        const k = Calamities.stricken(s, day);
        if (!k) return { success: false, reason: `${(s && s.name) || 'The town'} is in no great want of relief.` };
        const good = opts.good || 'grain';
        const inv = player.inventory || (player.inventory = {});
        const gave = Math.min(Math.floor(_num(n)), Math.floor(_num(inv[good])));
        if (!(gave >= 1)) return { success: false, reason: `You carry no ${good.replace(/_/g, ' ')} to send.` };
        inv[good] = _num(inv[good]) - gave;
        if (inv[good] <= 0) delete inv[good];
        SettlementMarket.add(s, good, gave);
        const before = k.need;
        k.need = Math.max(0, _num(k.need) - gave);
        const credit = Math.min(gave, before);
        const T = C.town;
        k.credited = _num(k.credited) + credit;
        const renown = Math.min(Math.max(0, T.reliefRenownCap - _num(k.renowned)), credit * T.reliefRenown);
        k.renowned = _num(k.renowned) + renown;
        if (renown > 0) player.renown = _num(player.renown) + renown;
        if (credit > 0) player.karma = _num(player.karma) + Math.min(2, credit / 50);
        s.happiness = _clamp(_num(s.happiness, 50) + Math.min(8, credit / 20), 0, 100);
        return { success: true, gave, renown: Math.round(renown * 100) / 100, need: k.need };
    },

    /** The player pays for rebuilding: coin into the town's purse, and its damage mended by what it buys. */
    rebuild(world, player, s, gold) {
        const day = _num(world && world.day, 1);
        const g = Math.floor(_num(gold));
        if (!(g >= 1) || _num(player.gold) < g) return { success: false, reason: 'You cannot spare that.' };
        if (!(_num(s.damage) > 0)) return { success: false, reason: `${s.name} has no ruin to mend.` };
        const per = Math.max(1, Calamities.config().town.rebuildGoldPerPoint);
        const scale = Math.max(1, _num(s.population) / 400); // a bigger town takes more to mend
        const mend = Math.min(_num(s.damage), g / (per * scale));
        const cost = Math.min(g, Math.ceil(mend * per * scale));
        player.gold -= cost;
        Economy.payTown(s, cost);
        s.damage = Math.round(Math.max(0, _num(s.damage) - mend) * 1000) / 1000;
        const k = Calamities.stricken(s, day);
        const renown = Math.min(3, cost / 400);
        player.renown = _num(player.renown) + renown;
        if (k) k.need = Math.max(0, _num(k.need) - cost / 4);
        return { success: true, paid: cost, mended: Math.round(mend * 1000) / 1000, renown };
    },
};
