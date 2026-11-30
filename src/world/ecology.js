// ============================================
// WILDERNESS ECOLOGY — game, fish and forage that run out and grow back
// ============================================
// Every world tile holds a stock of game, fish and forage (data/ecology.json).
// Nothing is stepped each day: a tile that has been taken from keeps a record
// { x: fill 0..1, d: the day it was last read } per kind in world.ecology, and
// the fill is grown back lazily when it is next read (by the season: spring
// and summer quicken it, winter all but stops it). A tile never touched is full
// to its cap, and the cap is 1 less what the townsfolk and their hunters
// about it already take (a standing pressure by population and nearness) —
// so the land beside a city is thinner than the land beside a hamlet, and an
// overhunted wood stays thin until it has had time.
//
// What you meet is the fill times the season (winter scarcity, autumn's
// fat game, a river's spawning run) times the terrain's richness. Everything
// here is a pure function of the world, the tile and the day; the only
// randomness is the few rolls that name Utils (seedable). The player's side of
// it — the nature journal, plant lore, a carcass's quality, a catch's weight —
// is player/natureLore.js.
//
// State: world.ecology = { v, tiles: { 'q,r': { game: [x,d], fish: [x,d], forage: [x,d], k: {game,fish,forage} } }, news: [] }
// (saved: systems/saveLoad.js).

import { Utils } from '../core/utils.js';
import { DataLoader } from '../core/dataLoader.js';
import { Seasons } from './seasons.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const KINDS = ['game', 'fish', 'forage'];
const NAMES = { game: 'game', fish: 'fish', forage: 'forage' };

let _override = null;
/** Settlement lists, by world (a WeakMap: never saved): { day, list } */
const _towns = new WeakMap();

function _h(...parts) {
    let h = Utils.hashStr(parts.join('|'));
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

export const Ecology = {
    KINDS,

    /** Install the tuning (tests; DataLoader serves data/ecology.json otherwise). */
    configure(data) { _override = data || null; },

    cfg() {
        return _override || (DataLoader.get && DataLoader.get('ecology')) || { enabled: false, units: {}, regrow: {}, growSeason: {}, pressure: {}, seasons: {}, terrainMap: {}, categories: {}, labels: [] };
    },

    enabled() { return this.cfg().enabled !== false; },

    seasonOf(day) { return Seasons.seasonOf(Number.isFinite(day) ? day : 0); },

    _day(world, day) { return Number.isFinite(day) ? day : _num(world && world.day, 0); },

    key(q, r) { return `${q},${r}`; },

    /** The tile's category (forest, plains, hills, coast, desert, swamp) or 'default'. */
    category(tile) {
        const id = tile && tile.terrain && tile.terrain.id;
        return (this.cfg().terrainMap || {})[id] || 'default';
    },

    richness(tile, kind) {
        const C = this.cfg();
        const row = (C.categories || {})[this.category(tile)] || (C.categories || {}).default || {};
        let v = _num(row[kind], 0.5);
        if (kind === 'fish' && tile && tile.hasRiver) v += _num(C.riverFishBonus, 0.5);
        return v;
    },

    // ── The record ───────────────────────────────

    state(world, make = true) {
        if (!world) return null;
        if (!world.ecology || typeof world.ecology !== 'object') {
            if (!make) return null;
            world.ecology = { v: 1, tiles: {}, news: [] };
        }
        if (!world.ecology.tiles) world.ecology.tiles = {};
        if (!Array.isArray(world.ecology.news)) world.ecology.news = [];
        return world.ecology;
    },

    /** The settlements as { q, r, pop }, cached for a while (they hardly move). */
    _settlements(world, day) {
        const C = this.cfg().pressure || {};
        const c = _towns.get(world);
        if (c && day - c.day < _num(C.refreshDays, 60) && day >= c.day) return c.list;
        let list = [];
        const views = world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        for (const s of views || []) {
            if (!s || !Number.isFinite(s.q) || !Number.isFinite(s.r)) continue;
            list.push({ q: s.q, r: s.r, pop: _num(s.population, _num(C.defaultPop, 250)), name: s.name || null });
        }
        _towns.set(world, { day, list });
        return list;
    },

    /** The nearest settlement within `reach` tiles: { name, q, r, d } or null. */
    nearTown(world, q, r, reach = 4, day = null) {
        let best = null;
        for (const s of this._settlements(world, this._day(world, day))) {
            const d = Math.max(Math.abs(s.q - q), Math.abs(s.r - r));
            if (d <= reach && (!best || d < best.d)) best = { name: s.name, q: s.q, r: s.r, d, pop: s.pop };
        }
        return best;
    },

    /** The share of a tile's stock the townsfolk about it already take (0 .. pressure.max). */
    pressure(world, q, r, kind, day = null) {
        const P = this.cfg().pressure || {};
        const rad = _num(P.radius, 3);
        const per = _num((P.perPop || {})[kind], 0.00025);
        let sum = 0;
        for (const s of this._settlements(world, this._day(world, day))) {
            const d = Math.max(Math.abs(s.q - q), Math.abs(s.r - r));
            if (d > rad) continue;
            sum += s.pop * per / (1 + d);
        }
        return Math.min(_num((P.max || {})[kind], 0.4), sum);
    },

    cap(world, q, r, kind, day = null) {
        return 1 - this.pressure(world, q, r, kind, day);
    },

    /** The units a tile holds of a kind: units × its richness (never below a third). */
    units(tile, kind) {
        return _num((this.cfg().units || {})[kind], 10) * Math.max(0.3, this.richness(tile, kind));
    },

    /** The fill 0..1 of a tile's kind today: its record grown back by the seasons since it was last read. */
    fill(world, tile, kind, day = null) {
        if (!world || !tile) return 1;
        day = this._day(world, day);
        const cap = this.cap(world, tile.q, tile.r, kind, day);
        const st = this.state(world, false);
        const rec = st && st.tiles[this.key(tile.q, tile.r)];
        const cell = rec && rec[kind];
        if (!cell) return cap;
        let [x, t] = cell;
        if (t > day) return Math.min(x, cap);
        const C = this.cfg();
        const base = _num((C.regrow || {})[kind], 0.02);
        const gs = (C.growSeason || {})[kind] || {};
        if (day - t > 200) t = day - 200;
        while (t < day) {
            const step = Math.min(10, day - t);
            const rate = base * _num(gs[this.seasonOf(t + step / 2)], 1);
            x = Math.min(cap, x + rate * step * (0.4 + 0.6 * x) * Math.max(0.2, 1 - x / Math.max(cap, 0.01) * 0.5));
            t += step;
        }
        cell[0] = Math.round(x * 1000) / 1000;
        cell[1] = day;
        return Math.min(cap, cell[0]);
    },

    /** What a tile's season says of a kind: the multiplier on what is to be found. */
    seasonMult(kind, season, water = 'lake') {
        const S = this.cfg().seasons || {};
        if (kind === 'fish') return _num(((S.fish || {})[water] || {})[season], 1);
        return _num((S[kind] || {})[season], 1);
    },

    /** The abundance of a kind (fill × season × richness): about 1 for a fair, full, summer land. */
    abundance(world, tile, kind, day = null, water = null) {
        if (!this.enabled() || !tile) return 1;
        day = this._day(world, day);
        const f = this.fill(world, tile, kind, day);
        const w = kind === 'fish' ? (water || this.waterType(world, tile)) : null;
        return f * this.seasonMult(kind, this.seasonOf(day), w) * Math.min(1.3, 0.5 + 0.5 * this.richness(tile, kind));
    },

    /** The word and icon for an abundance. */
    label(a) {
        for (const L of this.cfg().labels || []) if (a >= _num(L.min, 0)) return { text: L.text, icon: L.icon || '' };
        return { text: 'barren', icon: '' };
    },

    /**
     * Take from a tile's stock. n head of game, fish or patches of forage;
     * `gear` (rod, net, spear, trap) costs a fish more or less. → { before, after }
     */
    take(world, tile, kind, n = 1, opts = {}) {
        if (!this.enabled() || !world || !tile || !(n > 0)) return null;
        const day = this._day(world, opts.day);
        const before = this.fill(world, tile, kind, day);
        let cost = n;
        if (kind === 'fish' && opts.gear) cost *= _num((this.cfg().fishTake || {})[opts.gear], 1);
        const st = this.state(world);
        const key = this.key(tile.q, tile.r);
        const rec = st.tiles[key] || (st.tiles[key] = { k: {} });
        const after = Math.max(0, before - cost / this.units(tile, kind));
        rec[kind] = [Math.round(after * 1000) / 1000, day];
        if (!rec.k) rec.k = {};
        rec.k[kind] = _num(rec.k[kind]) + n;
        const thin = 0.3;
        if (before >= thin && after < thin) this._news(world, tile, kind, day);
        return { before, after };
    },

    _news(world, tile, kind, day) {
        const st = this.state(world);
        const town = this.nearTown(world, tile.q, tile.r, 5, day);
        const text = town
            ? `The ${NAMES[kind]} about ${town.name || 'the town'} are running thin.`
            : `The ${NAMES[kind]} near (${tile.q}, ${tile.r}) are running thin.`;
        st.news.push({ d: day, q: tile.q, r: tile.r, kind, town: town ? town.name : null, text });
        if (st.news.length > 14) st.news.splice(0, st.news.length - 14);
    },

    /** How much of a hex's herd is missing for want of game (0..0.85): hunted out, or the lean of winter. */
    thin(world, q, r, day = null) {
        if (!this.enabled() || !world) return 0;
        day = this._day(world, day);
        const tile = typeof world.getTile === 'function' ? world.getTile(q, r) : { q, r };
        const T = this.cfg().thin || {};
        const from = _num(T.from, 0.85);
        const f = this.fill(world, tile || { q, r }, 'game', day);
        const fillThin = f < from ? Math.min(_num(T.max, 0.85), (from - f) / from) : 0;
        const seasonThin = Math.max(0, 1 - this.seasonMult('game', this.seasonOf(day))) * 0.5;
        return _clamp(1 - (1 - fillThin) * (1 - seasonThin), 0, _num(T.max, 0.85));
    },

    // ── Water ────────────────────────────────────

    /** 'sea' | 'river' | 'lake': the water by this shore tile. */
    waterType(world, tile) {
        const W = (this.cfg().fishWater || {});
        const sea = new Set(W.sea || []);
        const own = tile && tile.terrain && tile.terrain.id;
        if (sea.has(own) && own !== 'beach') return 'sea';
        let river = !!(tile && tile.hasRiver);
        let seaNear = own === 'coast' || own === 'beach';
        if (world && typeof world.getTile === 'function' && tile) {
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]];
            for (const [dq, dr] of dirs) {
                const n = world.getTile(tile.q + dq, tile.r + dr);
                if (!n) continue;
                if (n.hasRiver) river = true;
                if (n.terrain && sea.has(n.terrain.id) && n.terrain.id !== 'beach') seaNear = true;
            }
        }
        if (seaNear) return 'sea';
        return river ? 'river' : 'lake';
    },

    // ── Sign, wind and the rut ────────────────────

    /** The day's wind over a hex: { dir, from, force 0..3, text } (the same for all of a hex all day). */
    wind(q, r, day) {
        const S = (this.cfg().signs || {});
        const dirs = S.windFrom || ['north', 'east', 'south', 'west'];
        const dir = Math.floor(_h('wind', Math.floor(day / 2)) * dirs.length);
        const force = Math.floor(_h('windf', q, r, day) * 4);
        return { dir, from: dirs[dir], force, text: (S.wind || [])[force] || 'still' };
    },

    /** The wind's help or hindrance to a stalker (-.. +): calm is neutral, a wind in your face (upwind) hides you, at your back it betrays you. */
    windStealth(q, r, day, heading = null) {
        const w = this.wind(q, r, day);
        const S = ((this.cfg().signs || {}).stealth) || {};
        if (w.force === 0) return _num(S.calm);
        // by the bearing of the approach when it is known (windEdge); else the wind's own pull: a half measure
        if (heading) return this.windEdge(w, heading.x, heading.y);
        return _num(S.downwind) * (w.force / 3);
    },

    /**
     * The stalk bonus (-.. +) of walking along (hx, hy) (the map's x east, y south) in a day's wind: walking
     * into the wind (toward where it blows from) keeps you downwind of the game, your scent carried away from
     * it (signs.stealth.downwind, a bonus); with the wind at your back it carries you to them (upwind, a
     * penalty); across it, little either way. Scaled by the wind's force; calm is neutral.
     */
    windEdge(wind, hx, hy) {
        const S = ((this.cfg().signs || {}).stealth) || {};
        if (!wind || !(wind.force > 0)) return _num(S.calm);
        const src = [[0, -1], [1, 0], [0, 1], [-1, 0]][wind.dir] || [0, -1];
        const len = Math.hypot(hx, hy);
        if (!(len > 0)) return _num(S.calm);
        const align = (hx * src[0] + hy * src[1]) / len;
        return (align >= 0 ? _num(S.downwind) * align : _num(S.upwind) * -align) * (wind.force / 3);
    },

    /** The species of a kind's rut in this season? (data species[kind].rut) */
    rutting(kind, season) {
        const sp = (this.cfg().species || {})[kind];
        return !!(sp && Array.isArray(sp.rut) && sp.rut.includes(season));
    },

    /** The ecology species id for an animal ('stag' is a 'deer', 'wolf' a 'wolf'). */
    kindOf(animal) {
        const k = animal && (animal.kind || animal.species);
        const S = this.cfg().species || {};
        if (S[k]) return k;
        const sp = animal && animal.species;
        if (S[sp]) return sp;
        return null;
    },

    /** Game species that live on this tile's ground, thickest first: [{ id, def, share }] by hash and abundance. */
    present(world, tile, day = null) {
        day = this._day(world, day);
        const cat = this.category(tile);
        const out = [];
        for (const [id, def] of Object.entries(this.cfg().species || {})) {
            if (Array.isArray(def.terrain) && !def.terrain.includes(cat)) continue;
            const u = _h('spoor', tile.q, tile.r, id);
            if (u < 0.3) continue;
            out.push({ id, def, share: u });
        }
        return out.sort((a, b) => b.share - a.share);
    },

    /**
     * Read the ground: what has passed, how long ago, how thick the game is.
     * `level` (0..4, the journal rank's signs) widens what a reader learns.
     * `animals`: the beasts actually on the map (InnerMap.animals) when it is the ground in question: the
     * sign is then read from them (their kinds and how many, wild ones only), not guessed from the land.
     * → { lines: [string], abundance, label, wind, stealth, danger: [ids], real, species }
     */
    readSigns(world, tile, level = 0, day = null, animals = null) {
        day = this._day(world, day);
        const S = this.cfg().signs || {};
        const a = this.abundance(world, tile, 'game', day);
        const lab = this.label(a);
        const season = this.seasonOf(day);
        const wind = this.wind(tile.q, tile.r, day);
        const lines = [];
        const danger = [];
        let list = this.present(world, tile, day);
        const real = Array.isArray(animals);
        if (real) {
            const seen = {};
            for (const an of animals) {
                if (!an || an.livestock || an.state === 'dead') continue;
                const id = this.kindOf(an);
                if (id) seen[id] = (seen[id] || 0) + 1;
            }
            list = Object.entries(seen).sort((x, y) => y[1] - x[1]).map(([id, n]) => ({ id, def: (this.cfg().species || {})[id], share: n, n }));
        }
        const shown = real ? list.length : Math.max(0, Math.min(list.length, Math.round(a * 3.2)));
        for (let i = 0; i < shown; i++) {
            const { id, def } = list[i];
            // (real sign is fresh: the beasts are here now; guessed sign is aged by the hash and how hunted the ground is)
            const ageIdx = real ? Math.floor(_h('age', tile.q, tile.r, id, day) * 2) : Math.min((S.ages || []).length - 1, Math.floor(_h('age', tile.q, tile.r, id, day) * 4 + (1 - Math.min(1, a)) * 1));
            const age = (S.ages || [])[Math.max(0, ageIdx)] || 'a few days old';
            if (def.danger) danger.push(id);
            if (level <= 0) { lines.push(i === 0 ? 'tracks and droppings of various kinds' : null); continue; }
            let line = level >= 2 ? `${def.name}: ${def.track}, ${age}` : `${def.track}`;
            if (real && level >= 2 && list[i].n > 1) line += ` (${list[i].n >= 4 ? 'a herd' : 'several'})`;
            if (level >= 3) line += ` (${(def.sign || '').trim()})`;
            if (level >= 3 && def.danger) line += ' -- beware';
            if (level >= 4 && this.rutting(id, season)) line += '; it is the rut, and they are bold';
            lines.push(line);
        }
        const text = lines.filter(Boolean);
        if (real && !list.length) text.push((S.tells || {}).empty || 'Nothing wild stirs on this ground today.');
        const tell = a < 0.22 ? (S.tells || {}).scarce : a > 1.0 ? (S.tells || {}).plentiful : null;
        if (tell) text.push(tell);
        const stealthCfg = S.stealth || {};
        const stealth = wind.force === 0 ? _num(stealthCfg.calm) : _num(stealthCfg.downwind) * (wind.force / 3);
        return { lines: text, abundance: a, label: lab, wind, stealth, danger, real, species: list.map(x => x.id) };
    },

    // ── The carcass ──────────────────────────────

    /** A beast's age class from its id: 'young' | 'prime' | 'old' (fixed for the beast). */
    ageClass(id) {
        const A = (this.cfg().carcass || {}).ages || { young: 0.25, prime: 0.5, old: 0.25 };
        const u = _h('age', id);
        if (u < _num(A.young, 0.25)) return 'young';
        if (u < _num(A.young, 0.25) + _num(A.prime, 0.5)) return 'prime';
        return 'old';
    },

    /**
     * How good a kill is: { age, meat, pelt, trophy, rut, clean } — meat and
     * pelt are yield multipliers; trophy is the score of a showpiece (>= trophyAt
     * and clean is one worth mounting). `a.wounded` / `a.shots` say whether it
     * was a clean kill (one shot, not run on wounded).
     */
    carcassQuality(a, season = null) {
        const C = this.cfg().carcass || {};
        const age = this.ageClass(a && a.id);
        const kind = this.kindOf(a);
        const rut = !!(kind && this.rutting(kind, season));
        const wounded = !!(a && (a.wounded || a.woundedKill));
        const shots = _num(a && a.shots, 1);
        const clean = !wounded && shots <= 1;
        let meat = _num((C.meat || {})[age], 1) * (rut ? _num(C.rutMeat, 0.85) : 1) * (wounded ? _num(C.wounded, 0.85) : 1);
        let pelt = _num((C.pelt || {})[age], 1) * (clean ? 1 : _num(C.ruined, 0.6));
        const build = 0.85 + _h('build', a && a.id) * 0.5;
        const trophy = build * _num((C.trophy || {})[age], 1) * (rut ? _num(C.rutTrophy, 1.3) : 1) * (clean ? 1 : 0.6);
        return { age, kind, meat, pelt, trophy: Math.round(trophy * 100) / 100, rut, clean, wounded };
    },

    /** Do predators come after a kill? → a species id or null. `blood`: wounded run, a long butchering. */
    followers(world, tile, o = {}) {
        const P = this.cfg().predators || {};
        let p = _num(P.followChance, 0.1);
        if (o.wounded) p += _num(P.wounded, 0.1);
        if (o.blood) p += _num(P.bloodExtra, 0.15);
        if (this.seasonOf(this._day(world, o.day)) === 'Winter') p += _num(P.winter, 0.08);
        p *= Math.max(0.3, this.richness(tile, 'game'));
        if (Utils.random() >= p) return null;
        const pool = (P.species || []).filter(id => {
            const def = (this.cfg().species || {})[id];
            return def && (!def.terrain || def.terrain.includes(this.category(tile)));
        });
        if (!pool.length) return null;
        return pool[Utils.randInt(0, pool.length - 1)];
    },

    // ── Slow upkeep ──────────────────────────────

    /** Prune records long since regrown (called a few times a year): keeps the save small. */
    processDay(world, player, day) {
        if (!world || !world.ecology || !this.enabled()) return;
        if (Seasons.dayInSeason(day) !== 1) return;
        const st = world.ecology;
        for (const key of Object.keys(st.tiles || {})) {
            const rec = st.tiles[key];
            const [q, r] = key.split(',').map(Number);
            const tile = { q, r };
            let full = true;
            for (const kind of KINDS) {
                const cell = rec[kind];
                if (!cell) continue;
                if (day - cell[1] > 400 || this.fill(world, tile, kind, day) >= this.cap(world, q, r, kind, day) - 0.01) delete rec[kind];
                else full = false;
            }
            if (full) {
                // keep the kill counts a little (the journal's lands) but let a long-quiet tile go
                if (!rec.k || Object.values(rec.k).reduce((s, v) => s + _num(v), 0) < 1) delete st.tiles[key];
            }
        }
    },

    /** How a town's lands stand: { game, fish, forage } averaged over the tiles about it that have a record, labelled. */
    townLands(world, settlement, day = null) {
        const st = this.state(world, false);
        const out = { game: null, fish: null, forage: null };
        if (!st || !settlement) return out;
        day = this._day(world, day);
        for (const kind of KINDS) {
            let sum = 0, n = 0;
            for (const key of Object.keys(st.tiles)) {
                if (!st.tiles[key][kind]) continue;
                const [q, r] = key.split(',').map(Number);
                if (Math.max(Math.abs(q - settlement.q), Math.abs(r - settlement.r)) > 3) continue;
                sum += this.fill(world, { q, r }, kind, day);
                n++;
            }
            out[kind] = n ? sum / n : null;
        }
        return out;
    },

    /**
     * How the lands about a settlement stand against what they hold when left alone (fill / cap, 0..1):
     * { game, fish, forage } each { h (health: 1 = whole, a few thin tiles count for little: shrunk by
     * market.shrink), n (tiles with a record), back (tiles hunted before and grown back whole) } or null with no
     * record. A 7x7 look-up about the town, not a scan of every record.
     */
    townHealth(world, settlement, day = null) {
        const st = this.state(world, false);
        const out = { game: null, fish: null, forage: null };
        if (!st || !settlement || !this.enabled()) return out;
        day = this._day(world, day);
        const M = this.cfg().market || {};
        const shrink = _num(M.shrink, 6);
        const R = 3;
        for (const kind of KINDS) {
            let sum = 0, n = 0, back = 0;
            for (let dq = -R; dq <= R; dq++) {
                for (let dr = -R; dr <= R; dr++) {
                    const q = settlement.q + dq, r = settlement.r + dr;
                    const rec = st.tiles[this.key(q, r)];
                    if (!rec) continue;
                    const cell = rec[kind];
                    const tookBefore = _num(rec.k && rec.k[kind]) > 0;
                    const cap = Math.max(0.05, this.cap(world, q, r, kind, day));
                    const ratio = cell ? Math.min(1, this.fill(world, { q, r }, kind, day) / cap) : 1;
                    if (!cell && !tookBefore) continue;
                    sum += ratio; n++;
                    if (tookBefore && ratio >= _num(M.backAt, 0.97)) back++;
                }
            }
            if (n) out[kind] = { h: 1 - (1 - sum / n) * n / (n + shrink), n, back };
        }
        return out;
    },

    /**
     * What a town's wild food does to its supply (data market): { mult: { goodId: factor }, push, note } — a
     * depleted hunt, fishery or forage cuts the matching goods (meat only by the game share of it), lands grown
     * back after being worked add a little, and a poor town short of food sinks into dearth sooner (push). The
     * market's own mechanics (stock, scarcity, prices) do the rest. null when there is nothing to say.
     */
    marketFactors(world, settlement, day = null) {
        const M = this.cfg().market;
        if (!M || !this.enabled() || !settlement) return null;
        const th = this.townHealth(world, settlement, day);
        if (!th.game && !th.fish && !th.forage) return null;
        const mult = {};
        let worst = 1, worstKind = null, thrive = false;
        for (const [good, def] of Object.entries(M.goods || {})) {
            const t = th[def.kind];
            if (!t) continue;
            let f = 1 - _num(M.gain, 0.9) * _num(def.share, 1) * (1 - t.h);
            if (t.n >= _num(M.thriveTiles, 3) && t.back >= t.n * 0.8 && t.h >= 0.97) { f += _num(M.thrive, 0.06) * _num(def.share, 1); thrive = true; }
            mult[good] = Math.max(_num(M.min, 0.3), f);
        }
        for (const kind of KINDS) if (th[kind] && th[kind].h < worst) { worst = th[kind].h; worstKind = kind; }
        const push = worstKind ? _num(M.push, 0.12) * Math.max(0, (1 - worst) / 0.5) : 0;
        let note = null;
        if (worstKind && worst < _num(M.noteBelow, 0.75)) note = ((M.notes || {}).thin || '{kind}').replace('{kind}', (M.kindWords || {})[worstKind] || worstKind).replace('{town}', settlement.name || 'The town');
        else if (thrive) note = ((M.notes || {}).thrive || '').replace('{town}', settlement.name || 'The town');
        return { mult, push: Math.min(_num(M.pushMax, 0.12), push), note, health: { game: th.game && th.game.h, fish: th.fish && th.fish.h, forage: th.forage && th.forage.h } };
    },

    serialize(world) {
        const st = this.state(world, false);
        return st ? JSON.parse(JSON.stringify(st)) : null;
    },

    restore(data, world) {
        if (!world) return;
        if (data && typeof data === 'object' && data.tiles && typeof data.tiles === 'object') {
            world.ecology = { v: 1, tiles: data.tiles, news: Array.isArray(data.news) ? data.news : [] };
        } else {
            delete world.ecology;
        }
    },
};
