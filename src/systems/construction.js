// ============================================
// CONSTRUCTION — building work that goes day by day
// ============================================
// Every build that is raised as a project (a road or bridge hex, a property,
// a temple, a cultural building, a holding's walls) carries the work-days it
// needs. Each day adds `pace` of them: the season, today's weather on the hex
// and any crews of hired hands (data/construction.json). Winter halves the
// work and a blizzard all but stops it; work goes on whether or not the
// builder is there to watch.
//
// A record keeps the classic fields the panels already read —
// underConstruction, constructionDaysLeft (whole work-days left) and
// constructionDaysTotal — plus workDone (work-days done, fractional) and
// crews (hired crews, 0..max). Older saves' records start from their days
// left.
//
// Crews are real labour: `hands` labourers hired in the nearest town at its
// land wage, paid each day from the builder's purse into the town's purse.
// A crew unpaid for a day walks off. They are the town's own idle hands: a
// crew draws on its labour pool while it works (settlement.crewSites, counted
// among the land jobs by systems/labour.js) and goes home when the work is
// done; a town with no hands to spare refuses, naming the nearest that has
// (a crew may be sent from there: hireCrew opts.from; rec.crewFrom).
//
// No RNG (weather is a hash field); no domain globals.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Seasons } from '../world/seasons.js';
import { Economy } from '../world/economy.js';
import { TownLabour } from '../world/townLabour.js';
import { Utils } from '../core/utils.js';

const DEFAULTS = {
    season: { Spring: 1, Summer: 1.1, Autumn: 0.9, Winter: 0.5 },
    weather: { clear: 1, cloudy: 1, rain: 0.75, storm: 0.35, snow: 0.5, blizzard: 0.1, heatwave: 0.85 },
    minPace: 0.05,
    terrainKinds: ['dirt_road', 'stone_road', 'irrigation_channel', 'river_dam'],
    terrain: { default: 1.3 },
    river: 1.5,
    crews: { hands: 6, wageMult: 1.5, speedPerCrew: 0.5, max: 3 },
};

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _r2 = (v) => Math.round(v * 100) / 100;

export const Construction = {
    config() {
        const d = (DataLoader._gamedata && DataLoader._gamedata.construction) || {};
        return {
            ...DEFAULTS, ...d,
            season: { ...DEFAULTS.season, ...(d.season || {}) },
            weather: { ...DEFAULTS.weather, ...(d.weather || {}) },
            terrain: { ...DEFAULTS.terrain, ...(d.terrain || {}) },
            crews: { ...DEFAULTS.crews, ...(d.crews || {}) },
        };
    },

    // ── How long ──

    /** Hard-ground factor for a road-like work on this hex (1 on open level ground). */
    terrainFactor(tile, kindId) {
        const C = Construction.config();
        if (!tile || !(C.terrainKinds || []).includes(kindId)) return 1;
        const tid = tile.terrain && (tile.terrain.id || tile.terrain);
        let f = _num(C.terrain[tid], _num(C.terrain.default, 1));
        if ((tile.hasRiver || tile.river) && kindId !== 'river_dam') f *= _num(C.river, 1);
        return f;
    },

    /** Work-days for infrastructure on a hex: its buildTime x hard ground x the local stone and timber. */
    infraDays(infra, tile, world) {
        const base = _num(infra && infra.buildTime, 0);
        if (!(base > 0)) return 0;
        const days = base * Construction.terrainFactor(tile, infra.id);
        return world && tile ? Economy.scaleBuildDays(days, world, tile.q, tile.r) : Math.max(1, Math.round(days));
    },

    // ── How fast today ──

    /** Today's weather type on a hex, or null. */
    _weatherAt(world, q, r) {
        const w = world && world.weather;
        if (!w || typeof w.getWeather !== 'function') return null;
        try {
            const x = w.getWeather(q, r, Number.isFinite(world.day) ? world.day : undefined);
            return x && x.type ? x.type : null;
        } catch {
            return null;
        }
    },

    /**
     * Work-days done today on a build at (q, r).
     * opts.crews overrides the record's; opts.sheltered halves the weather and season slowdowns (work under a roof).
     * → { pace, season, weather, crews, notes[] }
     */
    pace(world, q, r, rec = null, opts = {}) {
        const C = Construction.config();
        const day = Seasons.today(world);
        const season = day == null ? null : Seasons.seasonOf(day);
        let sF = season ? _num(C.season[season], 1) : 1;
        const weather = Construction._weatherAt(world, q, r);
        let wF = weather ? _num(C.weather[weather], 1) : 1;
        if (opts.sheltered) { sF = 1 - (1 - sF) / 2; wF = 1 - (1 - wF) / 2; }
        const crews = Math.max(0, Math.floor(_num(opts.crews, _num(rec && rec.crews, 0))));
        const cF = 1 + _num(C.crews.speedPerCrew, 0.5) * crews;
        const pace = Math.max(_num(C.minPace, 0.05), sF * wF * cF);
        const notes = [];
        if (sF < 1) notes.push(`${season}`);
        if (wF < 1) notes.push(`${weather}`);
        if (crews > 0) notes.push(`${crews} crew${crews > 1 ? 's' : ''}`);
        return { pace: _r2(pace), season, weather, crews, notes };
    },

    // ── Progress ──

    /** Work-days a record needs in all. */
    total(rec) {
        return Math.max(0, _num(rec && rec.constructionDaysTotal, _num(rec && rec.constructionDaysLeft, 0)));
    },

    /** Work-days done (older records: from their days left). */
    done(rec) {
        if (!rec) return 0;
        if (Number.isFinite(rec.workDone)) return rec.workDone;
        return Math.max(0, Construction.total(rec) - _num(rec.constructionDaysLeft, 0));
    },

    /** Share of the work done, 0..1. */
    progress(rec) {
        const t = Construction.total(rec);
        if (!rec || !rec.underConstruction || !(t > 0)) return 1;
        return Math.max(0, Math.min(1, Construction.done(rec) / t));
    },

    /**
     * One day's work on a record at (q, r). → true when it is finished today.
     * Leaves underConstruction for the caller's own completion step.
     */
    advance(rec, world, q, r, opts = {}) {
        if (!rec || !rec.underConstruction) return false;
        const t = Construction.total(rec);
        if (!(t > 0)) return true;
        if (!Number.isFinite(rec.constructionDaysTotal)) rec.constructionDaysTotal = t;
        const p = Construction.pace(world, q, r, rec, opts);
        rec.workDone = _r2(Math.min(t, Construction.done(rec) + p.pace));
        rec.constructionDaysLeft = Math.max(0, Math.ceil(t - rec.workDone - 1e-9));
        rec.pace = p.pace;
        return rec.constructionDaysLeft <= 0;
    },

    /**
     * Days until done, walking the calendar forward with the season (today's
     * weather for today only; the crews kept on). Capped at 20 years.
     */
    eta(rec, world, q, r, opts = {}) {
        if (!rec || !rec.underConstruction) return 0;
        let left = Construction.total(rec) - Construction.done(rec);
        if (!(left > 0)) return 0;
        const C = Construction.config();
        const crews = Math.max(0, Math.floor(_num(opts.crews, _num(rec.crews, 0))));
        const cF = 1 + _num(C.crews.speedPerCrew, 0.5) * crews;
        const today = Seasons.today(world);
        let days = 0;
        // today, with its weather
        left -= Construction.pace(world, q, r, rec, opts).pace;
        days++;
        while (left > 1e-9 && days < 2400) {
            const season = today == null ? null : Seasons.seasonOf(today + days);
            let sF = season ? _num(C.season[season], 1) : 1;
            if (opts.sheltered) sF = 1 - (1 - sF) / 2;
            left -= Math.max(_num(C.minPace, 0.05), sF * cF);
            days++;
        }
        return days;
    },

    // ── Crews of hired hands ──

    /** The settlement nearest a hex (its labourers build the works), or null. */
    nearestTown(world, q, r) {
        const near = Construction._townsNear(world, q, r);
        return near.length ? near[0].s : null;
    },

    /** Every settlement, nearest the hex first: [{ s, d, q, r }] (ties by place). */
    _townsNear(world, q, r) {
        if (!world || typeof world.getTile !== 'function') return [];
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews()
            : typeof world.getAllSettlements === 'function' ? world.getAllSettlements() : [];
        const W = _num(world.width, 0);
        const out = [];
        for (const v of views || []) {
            if (!v || !Number.isFinite(v.q) || !Number.isFinite(v.r)) continue;
            const t = world.getTile(v.q, v.r);
            const s = (t && t.settlement) || null;
            if (!s) continue;
            const d = W > 0 ? Hex.wrappingDistance(q, r, v.q, v.r, W) : Hex.distance(q, r, v.q, v.r);
            out.push({ s, d, q: v.q, r: v.r });
        }
        out.sort((a, b) => a.d - b.d || a.q - b.q || a.r - b.r);
        return out;
    },

    /** A crew's pay for one day, hired in `s` (its land wage). */
    _wageIn(s) {
        const C = Construction.config();
        const lab = s && s.labour;
        const w = lab && lab.wage && Number.isFinite(lab.wage.land) ? lab.wage.land : TownLabour.baseWage(s ? s.type : 'town', 'land');
        return Math.max(1, Math.round(_num(C.crews.hands, 6) * Math.max(0.1, _num(w, 0.4)) * _num(C.crews.wageMult, 1.5) * 10) / 10);
    },

    /** A crew's pay for one day, hired in the town nearest (q, r). */
    crewWage(world, q, r) {
        return Construction._wageIn(Construction.nearestTown(world, q, r));
    },

    // The hands a town's crews draw (settlement.crewSites, saved with the tile):
    //   { 'q,r|what': { n: hands, at: day } } — each build's entry refreshed
    //   whenever its crews are hired, let go or paid (each day), so a build that
    //   is finished, abandoned or cleared stops drawing on the town a day later.
    // systems/labour.js counts them among the land jobs at the town's labour
    // turn (handsAt(..., true) notes how many it counted: settlement.crewCounted).

    _siteKey(rec, q, r) {
        return `${q},${r}|${(rec && (rec.type || rec.id || rec.name)) || 'works'}`;
    },

    /** The hands every live crew hired from the town at (q, r) draws today (stale entries dropped). */
    handsAt(world, q, r, count = false) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const s = t && t.settlement;
        if (!s) return 0;
        const n = Construction._drawn(s, _num(world.day, 0));
        if (count) {
            if (n > 0) s.crewCounted = n;
            else delete s.crewCounted;
        }
        return n;
    },

    _drawn(s, day) {
        const sites = s && s.crewSites;
        if (!sites || typeof sites !== 'object') return 0;
        let n = 0;
        for (const k of Object.keys(sites)) {
            const e = sites[k];
            if (!e || !(_num(e.n) > 0) || day - _num(e.at, -1e9) > 1 || _num(e.at) > day + 1) { delete sites[k]; continue; }
            n += _num(e.n);
        }
        if (!Object.keys(sites).length) delete s.crewSites;
        return n;
    },

    /**
     * Labourers the town could spare for a crew today: its idle land hands at
     * its last labour turn, less the crews hired since (null when the town keeps
     * no labour record — no pool to count: anyone may be hired).
     */
    spareHands(world, s) {
        const lab = s && s.labour;
        if (!lab || !lab.hands || !lab.jobs || !Number.isFinite(lab.hands.land) || !Number.isFinite(lab.jobs.land)) return null;
        const now = Construction._drawn(s, _num(world && world.day, 0));
        return Math.max(0, Math.floor(lab.hands.land - lab.jobs.land + _num(s.crewCounted) - now));
    },

    /** The nearest towns to (q, r) with a crew's hands to spare (within crews.farHexes): [{ s, d, spare }]. */
    townsWithHands(world, q, r, need = null, opts = {}) {
        const C = Construction.config();
        const want = need == null ? _num(C.crews.hands, 6) : need;
        const far = _num(C.crews.farHexes, 10);
        const out = [];
        for (const e of Construction._townsNear(world, q, r)) {
            if (far > 0 && e.d > far) break;
            if (opts.exclude && e.s === opts.exclude) continue;
            const spare = Construction.spareHands(world, e.s);
            if (spare == null || spare >= want) out.push({ ...e, spare });
            if (out.length >= _num(opts.max, 3)) break;
        }
        return out;
    },

    /** Where a build's crews came from: [{ q, r, town, n }] (older records: all from the nearest town). */
    _from(rec, world, q, r) {
        const crews = Math.max(0, Math.floor(_num(rec && rec.crews, 0)));
        const from = Array.isArray(rec.crewFrom) ? rec.crewFrom.filter(f => f && _num(f.n) > 0) : [];
        let sum = from.reduce((t, f) => t + Math.floor(_num(f.n)), 0);
        if (sum < crews) {
            const s = Construction.nearestTown(world, q, r);
            if (s) {
                const f = from.find(x => x.q === s.q && x.r === s.r);
                if (f) f.n = Math.floor(_num(f.n)) + crews - sum;
                else from.push({ q: s.q, r: s.r, town: s.name, n: crews - sum });
                sum = crews;
            }
        }
        // (crews let go elsewhere — a build finished, a cheat: the last hired go first)
        while (sum > crews && from.length) {
            const f = from[from.length - 1];
            const cut = Math.min(Math.floor(_num(f.n)), sum - crews);
            f.n = Math.floor(_num(f.n)) - cut;
            sum -= cut;
            if (f.n <= 0) from.pop();
        }
        if (from.length) rec.crewFrom = from;
        else delete rec.crewFrom;
        return from;
    },

    /** Write the build's crews into each town's draw (and clear the towns it no longer draws on). */
    _sync(rec, world, q, r) {
        if (!rec || !world || typeof world.getTile !== 'function') return;
        const C = Construction.config();
        const hands = _num(C.crews.hands, 6);
        const day = _num(world.day, 0);
        const key = Construction._siteKey(rec, q, r);
        const from = Construction._from(rec, world, q, r);
        const live = new Set();
        for (const f of from) {
            const t = world.getTile(f.q, f.r);
            const s = t && t.settlement;
            if (!s) continue;
            live.add(s);
            if (!s.crewSites || typeof s.crewSites !== 'object') s.crewSites = {};
            s.crewSites[key] = { n: Math.floor(_num(f.n)) * hands, at: day };
        }
        for (const ref of rec.crewTowns || []) {
            const t = ref && world.getTile(ref.q, ref.r);
            const s = t && t.settlement;
            if (s && !live.has(s) && s.crewSites) {
                delete s.crewSites[key];
                if (!Object.keys(s.crewSites).length) delete s.crewSites;
            }
        }
        if (live.size) rec.crewTowns = [...live].map(s => ({ q: s.q, r: s.r }));
        else delete rec.crewTowns;
    },

    /**
     * Take on one more crew for a build: `hands` labourers of the nearest town
     * (or opts.from = { q, r }, a town farther off), drawn from its idle hands.
     * A town with none to spare refuses, naming the nearest that has.
     * → { success, crews, wage, town, reason, alt? }
     */
    hireCrew(player, rec, world, q, r, opts = {}) {
        const C = Construction.config();
        if (!rec || !rec.underConstruction) return { success: false, reason: 'Nothing is being built there.' };
        const crews = Math.max(0, Math.floor(_num(rec.crews, 0)));
        if (crews >= _num(C.crews.max, 3)) return { success: false, reason: `At most ${_num(C.crews.max, 3)} crews can work one site.` };
        const hands = _num(C.crews.hands, 6);
        let town = Construction.nearestTown(world, q, r);
        if (opts && opts.from) {
            const t = world && typeof world.getTile === 'function' ? world.getTile(opts.from.q, opts.from.r) : null;
            const far = _num(C.crews.farHexes, 10);
            const d = t && t.settlement ? Hex.wrappingDistance(q, r, opts.from.q, opts.from.r, _num(world.width, 0) || 1e9) : Infinity;
            if (!t || !t.settlement || (far > 0 && d > far)) return { success: false, reason: 'No town near enough to send a crew.' };
            town = t.settlement;
        }
        const spare = town ? Construction.spareHands(world, town) : null;
        if (spare != null && spare < hands) {
            const alt = Construction.townsWithHands(world, q, r, hands, { exclude: town, max: 1 })[0] || null;
            const tail = alt ? ` ${alt.s.name}, ${alt.d} hex${alt.d === 1 ? '' : 'es'} off, has hands to spare.` : ' No town near has any.';
            return {
                success: false,
                reason: `${town.name} has no labourers to spare: every hand there is at work${spare > 0 ? ` (${spare} idle; a crew is ${hands})` : ''}.${tail}`,
                alt: alt ? { q: alt.s.q, r: alt.s.r, name: alt.s.name, d: alt.d, wage: Construction._wageIn(alt.s) } : null,
            };
        }
        const wage = Construction._wageIn(town);
        if (_num(player && player.gold) < wage) return { success: false, reason: `A crew wants ${Utils.formatGold(wage)}g a day.` };
        const from = Construction._from(rec, world, q, r);
        rec.crews = crews + 1;
        if (town) {
            const f = from.find(x => x.q === town.q && x.r === town.r);
            if (f) f.n = Math.floor(_num(f.n)) + 1;
            else from.push({ q: town.q, r: town.r, town: town.name, n: 1 });
            rec.crewFrom = from;
        }
        Construction._sync(rec, world, q, r);
        return { success: true, crews: rec.crews, wage, town: town ? town.name : null };
    },

    /** Let one crew go (the last hired): its hands go back to their town. */
    dismissCrew(rec, world = null, q = null, r = null) {
        if (!rec || !(_num(rec.crews) > 0)) return { success: false, reason: 'No crews are hired there.' };
        rec.crews = Math.max(0, Math.floor(_num(rec.crews)) - 1);
        if (world && Number.isFinite(q) && Number.isFinite(r)) Construction._sync(rec, world, q, r);
        else if (Array.isArray(rec.crewFrom)) {
            const f = rec.crewFrom[rec.crewFrom.length - 1];
            if (f) { f.n = Math.floor(_num(f.n)) - 1; if (f.n <= 0) rec.crewFrom.pop(); }
        }
        return { success: true, crews: rec.crews };
    },

    /**
     * Pay a build's crews for the day, purse to each crew's town's purse (at its
     * wage). Crews the purse cannot cover walk off, home. → { paid, left }
     */
    payCrews(player, rec, world, q, r) {
        const crews = Math.max(0, Math.floor(_num(rec && rec.crews, 0)));
        if (!crews || !player) {
            if (rec && world && (rec.crewFrom || rec.crewTowns)) Construction._sync(rec, world, q, r);
            return { paid: 0, left: 0 };
        }
        const from = Construction._from(rec, world, q, r);
        let paid = 0, kept = 0;
        const byTown = from.length ? from : [{ q: null, r: null, n: crews }];
        for (const f of byTown) {
            const t = f.q != null && world && typeof world.getTile === 'function' ? world.getTile(f.q, f.r) : null;
            const town = (t && t.settlement) || Construction.nearestTown(world, q, r);
            const wage = Construction._wageIn(town);
            const afford = Math.max(0, Math.min(Math.floor(_num(f.n)), Math.floor((_num(player.gold) - paid + 1e-9) / wage)));
            const pay = _r2(afford * wage);
            if (pay > 0) {
                paid = _r2(paid + pay);
                if (town) Economy.payTown(town, pay);
            }
            f.n = afford;
            kept += afford;
        }
        if (paid > 0) player.gold = _r2(_num(player.gold) - paid);
        rec.crews = kept;
        if (from.length) {
            const left = from.filter(f => _num(f.n) > 0);
            if (left.length) rec.crewFrom = left;
            else delete rec.crewFrom;
        }
        Construction._sync(rec, world, q, r);
        return { paid, left: crews - kept };
    },
};
