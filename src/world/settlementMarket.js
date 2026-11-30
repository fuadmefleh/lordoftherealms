// ============================================
// SETTLEMENT MARKET — one goods economy for every town
// ============================================
// Each settlement keeps a single inventory of goods (settlement.market.stock,
// saved with the tile). The land around it, its map resources, craftsmen and
// the player's properties nearby put goods in; its people eat, drink, burn
// and wear them out; a town with the trade mills grain, bakes bread, brews
// beer and smiths iron. NPC trade (flows) moves goods along trade routes
// from glut to dearth. Prices everywhere read this stock:
//
//   scarcity = (stock / (daily need × target days)) ^ -elasticity, clamped
//   value    = base × scarcity × season × cold demand × world events
//   ask      = value × settlement size × local-resource discount × monopoly
//              (Economy.marketPrice — what the market charges)
//
// Buying removes real stock (the price climbs with every unit), selling adds
// it (the price falls). Shortages bite: a sustained food dearth strains the
// granary (Economy.produceDaily, Kingship.hunger), missing tools slow every
// workshop, a winter without fuel sours the mood, and plenty of beer and
// fine things lifts it a little.
//
// Pure model, deterministic and RNG-free. The daily tick (production
// profiles, trade links and their disruptions) is driven from
// systems/marketDynamics.js, which owns the player-side state (lairs,
// sieges) this layer may not import. Tuned in data/markets.json.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Seasons } from './seasons.js';
import { WorldEvents } from './worldEvents.js';
import { Coinage } from './coinage.js';
import { TownLabour } from './townLabour.js';
import { Transport } from './transport.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * A trade (or works) short of input j of recipe `rc` by `short` units: the
 * earlier trade that makes that input (rc.upIx — the mill, for the bakery's
 * flour) runs on with its spare runs this turn (capLeft) to make it up, as far
 * as its own inputs allow (above the town's daily need). → the runs it made.
 */
function _pullUpstream(C, st, needOf, k, rc, j, short, capLeft, trRuns, keepOf = null) {
    const up = rc.upIx ? rc.upIx[j] : -1;
    if (up < 0 || !(short > 0.01) || !(capLeft[up] > 0.01)) return 0;
    const u = C.recipesI[up];
    let ur = Math.min(capLeft[up], short / rc.upPer[j]);
    // (above the town's daily need — or, grinding for a works, above what the works must leave the town)
    for (let x = 0; x < u.inIdx.length; x++) {
        const floor = keepOf ? keepOf(u.inIdx[x]) : needOf[u.inIdx[x]] * k;
        ur = Math.min(ur, Math.max(0, st[u.inIdx[x]] - floor) / u.inPer[x]);
    }
    if (!(ur > 0.01)) return 0;
    for (let x = 0; x < u.inIdx.length; x++) st[u.inIdx[x]] = Math.max(0, st[u.inIdx[x]] - ur * u.inPer[x]);
    for (let x = 0; x < u.outIdx.length; x++) st[u.outIdx[x]] += ur * u.outPer[x];
    capLeft[up] -= ur;
    if (trRuns) trRuns[up] += ur;
    return ur;
}
const _round2 = (v) => Math.round(v * 100) / 100;

const COLD_BIOMES = ['tundra', 'snowy_wasteland', 'ice_sheet', 'taiga', 'boreal_forest', 'snow', 'ice'];
const MINED = ['iron', 'gold_ore', 'gems', 'coal', 'stone', 'salt', 'oil'];
const PLENTY_GROUPS = ['drink', 'luxury'];

let _cfgSrc;
let _cfg = null;
const _shapes = new WeakMap();
// The world's sense of price each market is bound to (world/priceAnchors.js
// bindAnchors): market -> { f: Float64Array (each good's anchor, config order),
// floor: the craftsmen's floor on }. A market never bound (generation, bare
// fixtures) prices on its stock alone, as before.
const _bound = new WeakMap();
const _goodTables = new WeakMap();
// (SettlementMarket.readOnly: the craftsmen's floors asked while no stock moves, per market)
let _readOnly = null;
const _readOnlyShapes = new WeakMap();

/** The built config: data/markets.json merged over empty defaults. */
function buildConfig(src) {
    const d = src && typeof src === 'object' ? src : {};
    const goods = {};
    for (const [id, g] of Object.entries(d.goods || {})) {
        if (!g || typeof g !== 'object' || id.startsWith('_')) continue;
        goods[id] = {
            perCapita: _num(g.perCapita), days: Math.max(1, _num(g.days, 20)), spoil: _clamp(_num(g.spoil), 0, 0.5),
            cap: Math.max(1, _num(g.cap, 4)), group: g.group || null, coldMult: _num(g.coldMult, 1) || 1,
            minType: g.minType || 'village', minStock: Math.max(0, _num(g.minStock)),
        };
    }
    const groups = {};
    for (const [id, g] of Object.entries(goods)) if (g.group) (groups[g.group] = groups[g.group] || []).push(id);
    const isFood = {}, isMined = {};
    for (const id of groups.food || []) isFood[id] = true;
    for (const id of MINED) isMined[id] = true;
    const typeRank = { village: 0, town: 1, city: 2, capital: 3, ...(d.typeRank || {}) };
    const recipes = (Array.isArray(d.recipes) ? d.recipes : []).filter(r => r && r.in && r.out).map(r => ({
        ...r, cap: _num(r.cap), rank: Number.isFinite(typeRank[r.minType || 'village']) ? typeRank[r.minType || 'village'] : 0,
    }));
    // Index tables for the daily tick (typed arrays, one slot per good)
    const goodIds = Object.keys(goods);
    const n = goodIds.length;
    const idx = {};
    goodIds.forEach((id, i) => { idx[id] = i; });
    const A = {
        spoil: new Float64Array(n), cap: new Float64Array(n), cold: new Float64Array(n),
        food: new Uint8Array(n), mined: new Uint8Array(n),
    };
    goodIds.forEach((id, i) => {
        const g = goods[id];
        A.spoil[i] = g.spoil; A.cap[i] = g.cap; A.cold[i] = g.coldMult;
        A.food[i] = isFood[id] ? 1 : 0; A.mined[i] = isMined[id] ? 1 : 0;
    });
    const groupIdx = {};
    for (const [grp, gids] of Object.entries(groups)) groupIdx[grp] = Int32Array.from(gids.map(id => idx[id]));
    const toIdx = (o) => Object.entries(o || {}).filter(([id, per]) => idx[id] !== undefined && per > 0).map(([id, per]) => [idx[id], per]);
    const recipesI = recipes.map(r => ({ id: r.id, fill: Math.max(0.5, _num(r.fill, 1)), rank: r.rank, cap: r.cap, inI: toIdx(r.in), outI: toIdx(r.out) }))
        .filter(r => r.inI.length && r.outI.length)
        .map((r, ix) => ({
            id: r.id, ix, fill: r.fill, rank: r.rank, cap: r.cap,
            inIdx: Int32Array.from(r.inI.map(x => x[0])), inPer: Float64Array.from(r.inI.map(x => x[1])),
            outIdx: Int32Array.from(r.outI.map(x => x[0])), outPer: Float64Array.from(r.outI.map(x => x[1])),
        }));
    // A trade's inputs that an earlier trade makes (the bakery's flour, the mill's):
    // for each input, that upstream trade's index and how much a run of it yields, or -1
    for (const rc of recipesI) {
        rc.upIx = new Int32Array(rc.inIdx.length).fill(-1);
        rc.upPer = new Float64Array(rc.inIdx.length);
        for (let j = 0; j < rc.inIdx.length; j++) {
            for (const up of recipesI) {
                if (up.ix >= rc.ix) break;
                const k = Array.prototype.indexOf.call(up.outIdx, rc.inIdx[j]);
                if (k >= 0) { rc.upIx[j] = up.ix; rc.upPer[j] = up.outPer[k]; break; }
            }
        }
    }
    // The craftsmen's goods (data/markets.json supply) that a trade makes from inputs:
    // for each good, the first recipe that makes it (or -1). The craftsmen work the
    // same inputs (craftInputs.share of their output must be made from them)
    const craftRc = new Int32Array(n).fill(-1), craftOut = new Float64Array(n);
    // (and the later recipes that make it too — the bronzesmith's tools for the
    // smithy's: what the first can't make for want of inputs, they make from theirs)
    const craftAlt = new Array(n).fill(null);
    for (const rc of recipesI) {
        for (let j = 0; j < rc.outIdx.length; j++) {
            const i = rc.outIdx[j];
            if (!(d.supply && d.supply[goodIds[i]])) continue;
            if (craftRc[i] >= 0) { (craftAlt[i] || (craftAlt[i] = [])).push([rc.ix, rc.outPer[j]]); continue; }
            craftRc[i] = rc.ix;
            craftOut[i] = rc.outPer[j];
        }
    }
    // Scratch buffers for the daily tick (reused: allocating typed arrays is slow)
    const buf = {
        st: new Float64Array(n), prod: new Float64Array(n), needs: new Float64Array(n), unmet: new Float64Array(n),
        // (each trade's runs and capacity this turn, for the works that take a share of them)
        trRuns: new Float64Array(recipesI.length), trCap: new Float64Array(recipesI.length),
    };
    // Produce (data/markets.json produce): the gardens', fields', orchards' and woods'
    // goods, each with its climate, land, culture and season (normalised to a
    // yearly mean of 1); A.produce marks them for the daily tick
    const PR = d.produce && typeof d.produce === 'object' ? d.produce : {};
    const produce = {};
    const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
    A.produce = new Uint8Array(n);
    A.prodSeason = new Float64Array(n * 4).fill(1);
    A.demSeason = new Float64Array(n * 4).fill(1);
    for (const [id, p] of Object.entries(PR.goods || {})) {
        if (!p || typeof p !== 'object' || id.startsWith('_') || idx[id] === undefined) continue;
        const raw = SEASONS.map(x => Math.max(0, _num(p.season && p.season[x], 1)));
        const mean = raw.reduce((a, b) => a + b, 0) / 4;
        const season = raw.map(v => (mean > 0 ? v / mean : 1));
        const follow = _clamp(_num(p.follow), 0, 1);
        const temp = Array.isArray(p.temp) && p.temp.length === 2 ? [_num(p.temp[0], 0), _num(p.temp[1], 1)] : [0, 1];
        produce[id] = {
            kind: p.kind || 'veg', fields: !!p.fields, temp, floor: _clamp(_num(p.floor), 0, 1), base: Math.max(0, _num(p.base, 1)),
            land: p.land && typeof p.land === 'object' ? p.land : {}, cultures: p.cultures && typeof p.cultures === 'object' ? p.cultures : {},
            season, follow,
        };
        const i = idx[id];
        A.produce[i] = 1;
        for (let x = 0; x < 4; x++) {
            A.prodSeason[i * 4 + x] = season[x];
            A.demSeason[i * 4 + x] = 1 + (season[x] - 1) * follow;
        }
    }
    const terrainClass = {};
    for (const [cls, ids] of Object.entries(d.terrain || {})) {
        if (!Array.isArray(ids)) continue;
        for (const id of ids) (terrainClass[id] = terrainClass[id] || []).push(cls);
    }
    return {
        price: { elasticity: 0.6, min: 0.55, max: 2.4, noNeedMax: 1, trendAlpha: 0.15, trendBand: 0.06, ...(d.price || {}) },
        typeDemand: { village: 0.8, town: 1, city: 1.1, capital: 1.25, ...(d.typeDemand || {}) },
        typeRank,
        goods,
        goodIds,
        idx,
        A,
        groupIdx,
        recipesI,
        buf,
        groups,
        groupNames: Object.keys(groups),
        isFood,
        isMined,
        noNeedRef: _num(d.noNeedRef, 0.25),
        // A town on a river, a lake or the sea eats more of these (settlement.waterside, systems/riverLife.js)
        watersideA: goodIds.map(id => Math.max(0, _num(d.watersideDemand && d.watersideDemand[id], 1)) || 1),
        terrainClass,
        terrainClasses: Object.keys(d.terrain || {}),
        fertility: d.fertility || {},
        food: { selfSupply: {}, fishWater: 0.6, fishResource: 0.25, meatPasture: 0.25, meatResource: 0.25, grainMin: 0.3, ...(d.food || {}) },
        supply: d.supply || {},
        produce,
        produceIds: Object.keys(produce),
        produceFade: Math.max(0.01, _num(PR.fade, 0.2)),
        resourceScale: _num(d.resourceScale, 0.35),
        craftScale: _num(d.craftScale, 0.04),
        itemGoods: d.itemGoods || {},
        extraResources: d.extraResources || {},
        propertySpill: { radius: 3, share: 0.25, ...(d.propertySpill || {}) },
        recipes,
        shortage: {
            alpha: 0.12, dearth: 0.25, foodStrain: 0.6, toolPenalty: 0.25, fuelMood: 6, plentyMood: 2, plentyAt: 1.15, moodStep: 0.5, eatShare: 0.5,
            ...(d.shortage || {}),
        },
        trade: {
            partners: 6, localRange: 7, seaRange: 14, maxRange: 16, frontierRange: 30, perHex: 0.035, roadFactor: 0.6, seaFactor: 0.5,
            capacity: 60, perRoute: 25, maxRoutes: 4, share: 0.2, keepDays: 0.5, goldScale: 6,
            lairRadius: 3, lairCut: 0.6, raiderRadius: 2, raiderCut: 0.35, warCut: 1, siegeCut: 1, atWarFactor: 0.75,
            ...(d.trade || {}),
        },
        // Works the player built or funded (market.works; systems/merchantPrince.js)
        works: { fill: 2, keep: 0.75, minMargin: 0.1, steps: 4, lootDamage: 0.6, capture: 0, ...(d.works || {}) },
        recipeById: Object.fromEntries(recipesI.map(r => [r.id, r])),
        craftRc,
        craftOut,
        craftAlt,
        craftInputs: { share: 0, ...(d.craftInputs || {}) },
        // Each good's anchor learns what it trades for across the world (world/priceAnchors.js)
        anchors: { enabled: true, sampleDays: 30, smooth: 0.1, rate: 0.3, maxStep: 0.03, min: 0.5, max: 2.5, ...(d.anchors || {}) },
        // A made good's price never falls below its inputs at that market plus the work
        craftFloor: { enabled: true, work: 0.1, max: 3, depth: 3, craftRecipes: true, ...(d.craftFloor || {}) },
        wealth: { ref: 2, elasticity: 0, min: 1, max: 1, step: 0.05, ...(d.wealth || {}) },
        labels: Array.isArray(d.labels) && d.labels.length ? d.labels : [{ max: 99, label: 'Steady', color: '#aaa' }],
        tickDays: Number.isInteger(d.tickDays) && d.tickDays >= 1 ? d.tickDays : 1,
        // Identifies the goods list a market's tables were laid out for
        layout: goodIds.join(',').split('').reduce((h, ch) => ((h * 31) + ch.charCodeAt(0)) >>> 0, 7),
    };
}

export const SettlementMarket = {
    // ── Config ─────────────────────────────────────────────

    config() {
        const src = DataLoader._gamedata ? DataLoader._gamedata.markets : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            _cfg = buildConfig(src);
        }
        return _cfg;
    },

    /** The market definition of a good (data/markets.json), or null when markets don't trade it. */
    good(goodId) {
        return SettlementMarket.config().goods[goodId] || null;
    },

    /** Does the settlement market keep this good in stock? */
    tracks(goodId) {
        return !!SettlementMarket.good(goodId);
    },

    _rank(type) {
        const r = SettlementMarket.config().typeRank;
        return Number.isFinite(r[type]) ? r[type] : 0;
    },

    /**
     * Per-settlement need table for its current size and type (memoised:
     * prices are read many times a day): { usedA, needA, targetA }, typed
     * arrays in config order (C.idx[goodId] → index).
     */
    _shape(settlement) {
        const C = SettlementMarket.config();
        // Needs follow the population in steps of 25 people (so the table holds for days)
        const pop = Math.round(Math.max(0, _num(settlement.population)) / 25) * 25;
        const type = settlement.type;
        // ...and the coin in its purse: a town with money to spend buys more, a
        // broke one does without (data/markets.json wealth; in steps, so the table holds)
        // (the same purse and people as the table last asked give the same multiplier: not worked out again)
        let sh = _shapes.get(settlement);
        const eco = settlement.economy;
        const wg = eco ? eco.gold : undefined;
        const wp = settlement.population;
        const wm = sh && sh.cfg === C && sh.wg === wg && sh.wp === wp && sh.weco === eco ? sh.wm : SettlementMarket.wealthMult(settlement);
        // ...and the water by it: a river, lake or sea town eats more fish (settlement.waterside, systems/riverLife.js)
        const ws = settlement.waterside ? 1 : 0;
        // (the same labour record at the same mix key gives the same class demand:
        // skip asking for it — this is read hundreds of times a day)
        const lab = settlement.labour;
        const lcfg = TownLabour.config();
        if (sh && sh.pop === pop && sh.type === type && sh.cfg === C && sh.lab === lab && sh.lcfg === lcfg && sh.wm === wm && sh.ws === ws
            && (!lab || (sh.mk === lab.mk && sh.lsh === lab.sh && sh.fk === lab.fk))) {
            sh.wg = wg; sh.wp = wp; sh.weco = eco;
            return sh;
        }
        // ...and the class mix: nobles buy wine, peasants grain (world/townLabour.js)
        const dm = TownLabour.demandMults(settlement, C);
        if (sh && sh.pop === pop && sh.type === type && sh.cfg === C && sh.dm === dm && sh.wm === wm && sh.ws === ws) {
            sh.lab = lab; sh.lcfg = lcfg; sh.mk = lab ? lab.mk : undefined; sh.lsh = lab ? lab.sh : undefined; sh.fk = lab ? lab.fk : undefined;
            sh.wg = wg; sh.wp = wp; sh.weco = eco;
            return sh;
        }
        const n = C.goodIds.length;
        // (always fresh arrays: a caller may still hold the old table mid-trade)
        sh = {
            pop, type, cfg: C, dm, wm, ws,
            usedA: new Uint8Array(n), needA: new Float64Array(n), targetA: new Float64Array(n),
            lab, lcfg, mk: lab ? lab.mk : undefined, lsh: lab ? lab.sh : undefined, fk: lab ? lab.fk : undefined,
            wg, wp, weco: eco,
        };
        const rank = Number.isFinite(C.typeRank[type]) ? C.typeRank[type] : 0;
        const td = _num(C.typeDemand[type], 1) || 1;
        const G = SettlementMarket._goodTable(C);
        const usedA = sh.usedA, needA = sh.needA, targetA = sh.targetA;
        for (let i = 0; i < n; i++) {
            const perCapita = G.perCapita[i];
            const used = perCapita > 0 && rank >= G.minRank[i];
            const need = used ? pop * perCapita * td * (dm ? dm[i] : 1) * wm * (ws ? C.watersideA[i] : 1) : 0;
            // (a town keeps at least the good's minStock of what its people use)
            const target = Math.max(Math.max(0.05, need > 0 ? need : pop * perCapita * C.noNeedRef) * G.days[i], used ? G.minStock[i] : 0);
            usedA[i] = used ? 1 : 0;
            needA[i] = need;
            targetA[i] = target;
        }
        _shapes.set(settlement, sh);
        return sh;
    },

    /** The goods' per-head use, rank, days and minimum stock as arrays in config order (once per config). */
    _goodTable(C) {
        let G = _goodTables.get(C);
        if (G) return G;
        const ids = C.goodIds;
        G = { perCapita: [], minRank: [], days: [], minStock: [] };
        for (let i = 0; i < ids.length; i++) {
            const g = C.goods[ids[i]];
            G.perCapita.push(g.perCapita);
            G.minRank.push(Number.isFinite(C.typeRank[g.minType]) ? C.typeRank[g.minType] : 0);
            G.days.push(g.days);
            G.minStock.push(g.minStock);
        }
        _goodTables.set(C, G);
        return G;
    },

    /**
     * How much more (or less) a town's people buy for the coin they hold:
     * (coin per head / wealth.ref) ^ elasticity, clamped to [min, max] and
     * rounded to `step`. 1 for a town without a purse (data/markets.json wealth).
     */
    wealthMult(settlement) {
        const W = SettlementMarket.config().wealth;
        if (!(W.elasticity > 0)) return 1;
        const e = settlement && settlement.economy;
        const pop = _num(settlement && settlement.population);
        if (!e || !Number.isFinite(e.gold) || !(pop > 0)) return 1;
        const perHead = Math.max(0, e.gold) / pop;
        const raw = perHead > 0 ? Math.pow(perHead / Math.max(0.01, W.ref), W.elasticity) : W.min;
        const step = W.step > 0 ? W.step : 0.05;
        return Math.round(_clamp(raw, W.min, W.max) / step) * step;
    },

    /**
     * Give the market's stock and trend tables every traded good, in config
     * order (0 where none) — one stable shape that the daily tick updates in
     * place. Done once per market (and again if the goods list changes).
     */
    _canon(m) {
        const C = SettlementMarket.config();
        if (m.layout === C.layout) return m;
        const stock = {}, trend = {};
        const oldS = m.stock || {}, oldT = m.trend || {};
        for (const id of C.goodIds) {
            stock[id] = Math.max(0, _num(oldS[id]));
            trend[id] = Math.max(0, _num(oldT[id]));
        }
        m.stock = stock;
        m.trend = trend;
        m.layout = C.layout;
        return m;
    },

    /** The market's stock as a typed array in config order (for the daily tick). */
    _load(m, into = null) {
        SettlementMarket._canon(m);
        const ids = SettlementMarket.config().goodIds;
        const arr = into || new Float64Array(ids.length);
        const st = m.stock;
        for (let i = 0; i < ids.length; i++) {
            const v = st[ids[i]];
            arr[i] = v > 0 ? v : 0;
        }
        return arr;
    },

    /** Write a typed stock array back into the market's stock (in place, rounded to hundredths). */
    _store(m, arr) {
        SettlementMarket._canon(m);
        const ids = SettlementMarket.config().goodIds;
        const st = m.stock;
        for (let i = 0; i < ids.length; i++) {
            st[ids[i]] = arr[i] > 0.004 ? Math.round(arr[i] * 100) / 100 : 0;
        }
    },

    /** Do this settlement's people use the good (its size is at least the good's minType)? */
    uses(settlement, goodId) {
        if (!settlement || !SettlementMarket.good(goodId)) return false;
        return SettlementMarket._shape(settlement).usedA[SettlementMarket.config().idx[goodId]] === 1;
    },

    _pop(settlement) {
        return Math.max(0, _num(settlement && settlement.population));
    },

    _typeDemand(settlement) {
        const t = SettlementMarket.config().typeDemand;
        return _num(t[settlement && settlement.type], 1) || 1;
    },

    /** Units a day the settlement's people use of a good in fair weather (0 when they don't use it). */
    need(settlement, goodId) {
        if (!settlement || !SettlementMarket.good(goodId)) return 0;
        return SettlementMarket._shape(settlement).needA[SettlementMarket.config().idx[goodId]];
    },

    /** The daily need prices are measured against (a small trading need where nobody uses it). */
    refNeed(settlement, goodId) {
        const g = SettlementMarket.good(goodId);
        return g && settlement ? SettlementMarket._shape(settlement).targetA[SettlementMarket.config().idx[goodId]] / g.days : 0;
    },

    /** The stock a market aims to hold: its reference need × the good's target days. */
    target(settlement, goodId) {
        if (!settlement || !SettlementMarket.good(goodId)) return 0;
        return SettlementMarket._shape(settlement).targetA[SettlementMarket.config().idx[goodId]];
    },

    // ── State ─────────────────────────────────────────────

    /**
     * The settlement's market, created at its equilibrium (every good its
     * people use stocked to its target, so prices start at the old base)
     * the first time it is needed — new towns and old saves alike. Old
     * saves' bought-counters and the unused stockpile are dropped.
     */
    ensure(settlement) {
        if (!settlement || typeof settlement !== 'object') return null;
        let m = settlement.market;
        if (m && typeof m === 'object' && m.stock && typeof m.stock === 'object') {
            // A market saved before a good was traded (an old save, new goods in
            // data/markets.json): its people's new goods start at their target, as
            // a new market's do, rather than at nothing
            if (m.layout !== SettlementMarket.config().layout) SettlementMarket._seedNew(settlement, m);
            return m;
        }
        m = { stock: {}, trend: {}, short: { food: 0, tools: 0, fuel: 0 }, plenty: 0, trade: { in: 0, out: 0, cut: 0 } };
        for (const id of SettlementMarket.config().goodIds) {
            const used = SettlementMarket.uses(settlement, id);
            m.stock[id] = used ? _round2(SettlementMarket.target(settlement, id)) : 0;
            m.trend[id] = used ? 1 : 0;
        }
        m.layout = SettlementMarket.config().layout;
        settlement.market = m;
        if ('marketStock' in settlement) delete settlement.marketStock;
        if (settlement.economy && settlement.economy.stockpile) delete settlement.economy.stockpile;
        return m;
    },

    /**
     * Stock the produce a market has never held (no key in its stock table: a
     * save from before the gardens' and orchards' goods were traded) at its
     * target where its people use it, and lay its tables out for the current
     * goods list. Other missing goods start at nothing, as before.
     */
    _seedNew(settlement, m) {
        const C = SettlementMarket.config();
        const stock = m.stock, trend = m.trend || (m.trend = {});
        for (const id of C.produceIds) {
            if (id in stock) continue;
            const used = SettlementMarket.uses(settlement, id);
            stock[id] = used ? _round2(SettlementMarket.target(settlement, id)) : 0;
            trend[id] = used ? 1 : 0;
        }
        SettlementMarket._canon(m);
        // (its production profile was laid out for the old goods: worked out afresh)
        if (Array.isArray(m.prod) && m.prod.length !== C.goodIds.length) delete m.prod;
        return m;
    },

    /** Units of a good in store (0 when none or not traded). */
    stock(settlement, goodId) {
        const m = settlement && settlement.market;
        return m && m.stock ? Math.max(0, _num(m.stock[goodId])) : 0;
    },

    /** Whole units a buyer can take. */
    available(settlement, goodId) {
        return Math.floor(SettlementMarket.stock(settlement, goodId) + 1e-9);
    },

    /** Take up to `n` units out of store (a purchase); returns what was taken. */
    take(settlement, goodId, n) {
        if (!SettlementMarket.tracks(goodId) || !(n > 0)) return 0;
        const m = SettlementMarket.ensure(settlement);
        if (!m) return 0;
        const have = Math.max(0, _num(m.stock[goodId]));
        const got = Math.min(have, n);
        m.stock[goodId] = _round2(have - got);
        return got;
    },

    /** Put `n` units into store (a sale, a delivery, a convoy's cargo). */
    add(settlement, goodId, n) {
        if (!SettlementMarket.tracks(goodId) || !(n > 0)) return 0;
        const m = SettlementMarket.ensure(settlement);
        if (!m) return 0;
        m.stock[goodId] = _round2(Math.max(0, _num(m.stock[goodId])) + n);
        return n;
    },

    /** Burn or carry off `share` of every store (a sack, a raid, a conquest). */
    loot(settlement, share) {
        const m = SettlementMarket.ensure(settlement);
        if (!m) return {};
        const keep = 1 - _clamp(_num(share), 0, 1);
        // (what went out of the stalls, { good: units }: the caller says where it went — systems/sieges.js
        // hides a share of a sacked town's durables in the land's lost hoards, world/lostHoards.js)
        const taken = {};
        for (const id in m.stock) {
            const was = Math.max(0, _num(m.stock[id]));
            m.stock[id] = _round2(was * keep);
            const gone = _round2(was - m.stock[id]);
            if (gone > 0) taken[id] = gone;
        }
        // ...and the mills and workshops in town take their share of the damage
        SettlementMarket.damageWorks(settlement, _clamp(_num(share), 0, 1) * SettlementMarket.config().works.lootDamage);
        return taken;
    },

    // ── Works (industry the player built or funded) ───────

    /** A local industry by recipe id (data/markets.json recipes): { id, rank, cap, fill, inIdx, ... } or null. */
    recipe(recipeId) {
        return SettlementMarket.config().recipeById[recipeId] || null;
    },

    /** The recipe's inputs or outputs as { goodId: units per run }. */
    recipeGoods(recipeId, side = 'in') {
        const rc = SettlementMarket.recipe(recipeId);
        if (!rc) return {};
        const ids = SettlementMarket.config().goodIds;
        const idx = side === 'out' ? rc.outIdx : rc.inIdx, per = side === 'out' ? rc.outPer : rc.inPer;
        const out = {};
        for (let j = 0; j < idx.length; j++) out[ids[idx[j]]] = per[j];
        return out;
    },

    /** Can this settlement have the trade (its size is at least the recipe's minType)? */
    hasTrade(settlement, recipeId) {
        const rc = SettlementMarket.recipe(recipeId);
        return !!(rc && settlement && SettlementMarket._rank(settlement.type) >= rc.rank);
    },

    /** Runs a day the town's own trade can work at most (per 1000 people × its cap). */
    tradeCapacity(settlement, recipeId) {
        const rc = SettlementMarket.recipe(recipeId);
        if (!rc || !SettlementMarket.hasTrade(settlement, recipeId)) return 0;
        return rc.cap * SettlementMarket._pop(settlement) / 1000;
    },

    /** The works for a recipe at this settlement (market.works[recipeId]), or null. */
    works(settlement, recipeId) {
        const m = settlement && settlement.market;
        const w = m && m.works && m.works[recipeId];
        return w && typeof w === 'object' ? w : null;
    },

    /**
     * Build or extend works: `cap` runs a day at full repair, `lvl` levels,
     * `owner` who takes the profit ('player', 'crown', 'town'). Returns the entry.
     */
    setWorks(settlement, recipeId, fields) {
        const m = SettlementMarket.ensure(settlement);
        if (!m || !SettlementMarket.recipe(recipeId)) return null;
        if (!m.works || typeof m.works !== 'object') m.works = {};
        const w = m.works[recipeId] || (m.works[recipeId] = { cap: 0, lvl: 0, cond: 1, owner: 'player', runs: 0, va: 0, day: null });
        Object.assign(w, fields || {});
        w.cap = Math.max(0, _num(w.cap));
        w.cond = _clamp(_num(w.cond, 1), 0, 1);
        if (!(w.lvl > 0) || !(w.cap > 0)) delete m.works[recipeId];
        if (!Object.keys(m.works).length) delete m.works;
        return SettlementMarket.works(settlement, recipeId);
    },

    /**
     * Deliver `n` units of an input into the works' own store (w.feed), up to
     * `cap` units held; the works use it before the town's spare stock. The
     * rest goes to the town's market. → units the works took.
     */
    feedWorks(settlement, recipeId, goodId, n, cap = Infinity) {
        const w = SettlementMarket.works(settlement, recipeId);
        if (!w || !(n > 0) || !(goodId in SettlementMarket.recipeGoods(recipeId, 'in'))) return 0;
        if (!w.feed || typeof w.feed !== 'object') w.feed = {};
        const room = Math.max(0, _num(cap, Infinity) - _num(w.feed[goodId]));
        const took = Math.min(n, room);
        if (took > 0) w.feed[goodId] = _round2(_num(w.feed[goodId]) + took);
        if (n - took > 0) SettlementMarket.add(settlement, goodId, n - took);
        return took;
    },

    /** Knock `share` off the repair of every works in town (a raid, a sack, a bombardment). */
    damageWorks(settlement, share) {
        const m = settlement && settlement.market;
        if (!m || !m.works || !(share > 0)) return;
        for (const id in m.works) {
            const w = m.works[id];
            w.cond = _round2(_clamp(_num(w.cond, 1) * (1 - _clamp(share, 0, 1)), 0, 1));
        }
    },

    /** Base prices of the traded goods in config order (data/playerEconomy.json GOODS), memoised. */
    _bases() {
        const C = SettlementMarket.config();
        const G = DataLoader._gamedata && DataLoader._gamedata.playerEconomy ? DataLoader._gamedata.playerEconomy.GOODS : null;
        if (C._bases && C._basesSrc === G) return C._bases;
        const arr = new Float64Array(C.goodIds.length);
        C.goodIds.forEach((id, i) => {
            const g = G && G[id.toUpperCase()];
            arr[i] = g && g.basePrice > 0 ? g.basePrice : 0;
        });
        C._bases = arr;
        C._basesSrc = G;
        return arr;
    },

    /**
     * One turn of the player's works (from processSettlement, after the
     * town's own trades), up to cap × repair × `mult` runs:
     *   - first they take over a share of the runs the town's own trade
     *     made this turn (`trRuns`, its capacity `trCap`, by recipe index):
     *     capture × works / (works + trade capacity) of them — the town's
     *     craftsmen bring their work to the better-found works, so the
     *     stores are as the trade left them and only the margin changes
     *     hands. A big, busy trade gives a level its full share; a small or
     *     idle one little;
     *   - then they run on top while the town keeps `keep` of its target
     *     of the inputs and the output stays under `fill` × its target.
     * Every run must still add `minMargin` of its output's worth (and its
     * hands' wages) at today's stock. Records the turn's runs (`runs`, of
     * which `took` were the trade's) and the value added (gold, at the
     * town's scarcity) on the works.
     */
    _runWorks(m, st, sh, k, mult, day, settlement = null, trRuns = null, trCap = null) {
        const C = SettlementMarket.config();
        const W = C.works;
        const bases = SettlementMarket._bases();
        const target = sh.targetA, needOf = sh.needA, used = sh.usedA;
        const steps = Math.max(1, Math.floor(_num(W.steps, 4)));
        for (const id in m.works) {
            const w = m.works[id];
            const rc = C.recipeById[id];
            w.runs = 0;
            w.va = 0;
            if (day != null) w.day = day;
            if (!rc || !(w.cap > 0)) continue;
            let left = w.cap * _clamp(_num(w.cond, 1), 0, 1) * mult;
            const oi = rc.outIdx, op = rc.outPer, ii = rc.inIdx, ip = rc.inPer;
            // The hands' wages for a run (world/townLabour.js): a run must pay them too
            const wageRun = settlement ? TownLabour.worksWagePerRun(settlement, id, w) : 0;
            let runs = 0, va = 0, took = 0;
            // A share of the trade's own runs this turn (the stores already hold their output)
            const tRuns = trRuns ? trRuns[rc.ix] : 0;
            if (tRuns > 0 && W.capture > 0 && left > 0.005) {
                const share = _clamp(W.capture, 0, 1) * left / (left + Math.max(0, trCap[rc.ix]));
                const n = Math.min(left, tRuns * share);
                let outV = 0, inV = 0;
                for (let j = 0; j < oi.length; j++) outV += op[j] * bases[oi[j]] * SettlementMarket.curve(st[oi[j]] / target[oi[j]], used[oi[j]]);
                for (let j = 0; j < ii.length; j++) inV += ip[j] * bases[ii[j]] * SettlementMarket.curve(st[ii[j]] / target[ii[j]], used[ii[j]]);
                if (n > 0.005 && outV > 0 && outV - inV - wageRun >= outV * W.minMargin) {
                    took = n;
                    runs += n;
                    va += n * (outV - inV);
                    left -= n;
                }
            }
            // (inputs delivered to the works' own store — a concession's contract,
            // systems/concessions.js — are used before the town's spare stock)
            const feed = w.feed && typeof w.feed === 'object' ? w.feed : null;
            // What the works must leave the town of an input: its keep share — but all of a
            // made good (the flour the mill grinds), which the works get only by the mill grinding
            // spare grain for them (_pullUpstream below)
            const worksKeep = (j) => Math.max(needOf[ii[j]] * k, target[ii[j]] * (rc.upIx && rc.upIx[j] >= 0 ? 1 : W.keep));
            for (let s = 0; s < steps && left > 0.005; s++) {
                let chunk = left / (steps - s);
                for (let j = 0; j < oi.length; j++) chunk = Math.min(chunk, Math.max(0, target[oi[j]] * W.fill - st[oi[j]]) / op[j]);
                // (the town's upstream trade makes up a short input with its spare hands:
                // the mill grinds for your bakehouse too — C.buf.trLeft, this turn's)
                if (C.buf && C.buf.trLeft && C.buf.trLeftFor === settlement) {
                    for (let j = 0; j < ii.length; j++) {
                        const keep = worksKeep(j);
                        const fd = feed ? _num(feed[C.goodIds[ii[j]]]) : 0;
                        const short = chunk * ip[j] - (st[ii[j]] - keep + fd); // (below the keep counts too)
                        _pullUpstream(C, st, needOf, k, rc, j, short, C.buf.trLeft, trRuns,
                            (gi) => Math.max(needOf[gi] * k, target[gi] * W.keep));
                    }
                }
                for (let j = 0; j < ii.length; j++) {
                    const keep = worksKeep(j);
                    const fd = feed ? _num(feed[C.goodIds[ii[j]]]) : 0;
                    chunk = Math.min(chunk, (Math.max(0, st[ii[j]] - keep) + fd) / ip[j]);
                }
                if (!(chunk > 0.005)) break;
                // What a run adds at today's stock: its output's worth less its inputs'
                // (an input from the works' own store — the holder's own ore — counts at
                // no more than its base price, whatever the town pays for it)
                let outV = 0, inV = 0;
                for (let j = 0; j < oi.length; j++) outV += op[j] * bases[oi[j]] * SettlementMarket.curve(st[oi[j]] / target[oi[j]], used[oi[j]]);
                for (let j = 0; j < ii.length; j++) {
                    const sc = SettlementMarket.curve(st[ii[j]] / target[ii[j]], used[ii[j]]);
                    const own = feed && _num(feed[C.goodIds[ii[j]]]) >= chunk * ip[j];
                    inV += ip[j] * bases[ii[j]] * (own ? Math.min(1, sc) : sc);
                }
                if (!(outV > 0) || outV - inV - wageRun < outV * W.minMargin) break;
                for (let j = 0; j < ii.length; j++) {
                    let use = chunk * ip[j];
                    if (feed) {
                        const gid = C.goodIds[ii[j]];
                        const fd = Math.min(_num(feed[gid]), use);
                        if (fd > 0) { feed[gid] = _round2(_num(feed[gid]) - fd); use -= fd; if (!(feed[gid] > 0)) delete feed[gid]; }
                    }
                    st[ii[j]] = Math.max(0, st[ii[j]] - use);
                }
                for (let j = 0; j < oi.length; j++) st[oi[j]] += chunk * op[j];
                runs += chunk;
                va += chunk * (outV - inV);
                left -= chunk;
            }
            w.runs = _round2(runs);
            w.va = _round2(va);
            if (took > 0) w.took = _round2(took);
            else delete w.took;
        }
    },

    // ── Fairs ─────────────────────────────────────────────

    /** The fair being held here ({ id, name, until, ask, sell }), or null (systems/marketFairs.js). */
    fair(settlement) {
        const m = settlement && settlement.market;
        return m && m.fair && typeof m.fair === 'object' ? m.fair : null;
    },

    /** Factor on what the market asks while a fair is on (merchants from afar undercut the stalls). */
    fairAsk(settlement) {
        const f = SettlementMarket.fair(settlement);
        return f ? _clamp(_num(f.ask, 1), 0.5, 1) : 1;
    },

    // ── Prices ────────────────────────────────────────────

    /** Scarcity multiplier for a stock/target ratio. */
    curve(ratio, used = true) {
        const P = SettlementMarket.config().price;
        const hi = used ? P.max : Math.min(P.max, P.noNeedMax);
        if (!(ratio > 0)) return hi;
        return _clamp(Math.pow(ratio, -P.elasticity), P.min, hi);
    },

    /**
     * How dear a good is here against its base: (stock / target) ^ -e,
     * clamped, and never below what its makers' inputs cost here plus their
     * work (the craftsmen's floor) - the floor only once the market is
     * bound to its world's anchors (bindAnchors). The anchors themselves
     * don't move the price: the people's need doesn't answer to it, so an
     * anchor that did would feed on itself (world/priceAnchors.js). 1 for
     * a settlement without a market or a good it doesn't trade (pure price
     * fixtures and old code paths stay on the base formula). `level` prices
     * a hypothetical stock (a purchase path).
     */
    scarcity(settlement, goodId, level = null) {
        const m = settlement && settlement.market;
        if (!m || !m.stock || !SettlementMarket.tracks(goodId)) return 1;
        return SettlementMarket._scarcityAt(settlement, m, SettlementMarket.config().idx[goodId], level, 0);
    },

    /** scarcity() by config index; `depth` counts the craftsmen's floor's steps down its inputs. */
    _scarcityAt(settlement, m, i, level, depth, sh = null) {
        const C = SettlementMarket.config();
        const stock = level == null ? Math.max(0, _num(m.stock[C.goodIds[i]])) : Math.max(0, level);
        // (one shape for the whole walk down the craftsmen's floor: nothing changes mid-walk —
        // nor inside SettlementMarket.readOnly, where a town's shape is asked once)
        if (!sh && _readOnly) {
            const key = _readOnlyShapes.get(settlement);
            sh = key && key.win === _readOnly ? key.sh : null;
            if (!sh) _readOnlyShapes.set(settlement, { win: _readOnly, sh: sh = SettlementMarket._shape(settlement) });
        }
        if (!sh) sh = SettlementMarket._shape(settlement);
        const b = _bound.get(m);
        const s = SettlementMarket.curve(stock / sh.targetA[i], sh.usedA[i] === 1);
        return b && b.floor ? Math.max(s, SettlementMarket._craftFloor(settlement, m, i, depth, sh)) : s;
    },

    // -- The world's sense of price (world/priceAnchors.js) --

    /**
     * Binds a settlement's market to its world's anchors: `binding` =
     * { f: Float64Array (each good's anchor, config order), floor: bool }.
     * One binding is shared by every market of a world and updated in place.
     */
    bindAnchors(settlement, binding) {
        const m = settlement && settlement.market;
        if (m && binding && binding.f && binding.f.length === SettlementMarket.config().goodIds.length) _bound.set(m, binding);
    },

    /** The good's anchor this market is bound to (1 for an unbound market or an untracked good). */
    anchorOf(settlement, goodId) {
        const m = settlement && settlement.market;
        const b = m ? _bound.get(m) : null;
        const i = SettlementMarket.config().idx[goodId];
        return b && i !== undefined && b.f[i] > 0 ? b.f[i] : 1;
    },

    /**
     * The ways each good is made, for the craftsmen's floor: per good (config
     * order) a list of { inIdx, inPer, out } - the town trades
     * (data/markets.json recipes) and, with craftFloor.craftRecipes, the
     * craft recipes (data/crafting.json) whose goods all trade. Memoised.
     */
    _floorRoutes() {
        const C = SettlementMarket.config();
        const CR = DataLoader._gamedata && DataLoader._gamedata.crafting ? DataLoader._gamedata.crafting.recipes : null;
        if (C._routes && C._routesSrc === CR) return C._routes;
        const routes = C.goodIds.map(() => []);
        for (const rc of C.recipesI) {
            for (let j = 0; j < rc.outIdx.length; j++) {
                routes[rc.outIdx[j]].push({ inIdx: rc.inIdx, inPer: rc.inPer, out: rc.outPer[j] });
            }
        }
        if (C.craftFloor.craftRecipes && Array.isArray(CR)) {
            for (const r of CR) {
                if (!r || !r.ingredients || !r.result) continue;
                const ins = Object.entries(r.ingredients);
                if (!ins.length || !ins.every(([id, n]) => C.idx[id] !== undefined && n > 0)) continue;
                for (const [id, n] of Object.entries(r.result)) {
                    const i = C.idx[id];
                    if (i === undefined || !(n > 0) || r.ingredients[id]) continue;
                    routes[i].push({ inIdx: Int32Array.from(ins.map(x => C.idx[x[0]])), inPer: Float64Array.from(ins.map(x => x[1])), out: n });
                }
            }
        }
        C._routes = routes;
        C._routesSrc = CR;
        return routes;
    },

    /**
     * The craftsmen's floor on good i here, as a scarcity: what the cheapest
     * way of making a unit costs in inputs at this market's prices (each at
     * its own scarcity, its own floor included a few steps down), plus
     * craftFloor.work for the work, against the good's base. 0 for a good
     * nothing makes, or when the floor is off.
     */
    _craftFloor(settlement, m, i, depth, sh = null, memo = null) {
        const C = SettlementMarket.config();
        const F = C.craftFloor;
        const maxDepth = Math.max(1, _num(F.depth, 3));
        if (!F.enabled || depth >= maxDepth) return 0;
        const routes = SettlementMarket._floorRoutes()[i];
        if (!routes || !routes.length) return 0;
        const bases = SettlementMarket._bases();
        if (!(bases[i] > 0)) return 0;
        if (!sh) sh = SettlementMarket._shape(settlement);
        // (inside SettlementMarket.readOnly: no stock moves, so a market's floor on a good is asked once)
        const win = depth === 0 && !memo ? _readOnly : null;
        let row = null;
        if (win) {
            row = win.get(m);
            if (!row || row.sh !== sh) win.set(m, row = { sh, v: new Float64Array(C.goodIds.length).fill(-1) });
            if (row.v[i] >= 0) return row.v[i];
        }
        const v = SettlementMarket._craftFloorWalk(settlement, m, i, depth, sh, memo, C, routes, bases, maxDepth);
        if (row) row.v[i] = v;
        return v;
    },

    /**
     * Run fn while nothing changes any market's stock (a House weighing its
     * bargains, systems/rivalHouses.js _findTrade): the craftsmen's floors
     * it asks of a town are worked out once, not once a lot. → fn's result
     */
    readOnly(fn) {
        const outer = _readOnly;
        if (!outer) _readOnly = new Map();
        try {
            return fn();
        } finally {
            if (!outer) _readOnly = null;
        }
    },

    _craftFloorWalk(settlement, m, i, depth, sh, memo, C, routes, bases, maxDepth) {
        const F = C.craftFloor;
        const b = _bound.get(m);
        const floorOn = !!(b && b.floor);
        // (an input's scarcity at a depth is the same wherever it is asked in this walk: asked once)
        const n = C.goodIds.length;
        if (!memo) memo = new Float64Array(n * (maxDepth + 1)).fill(-1);
        const sc = (x, d) => {
            const key = d * n + x;
            let v = memo[key];
            if (v >= 0) return v;
            const stock = Math.max(0, _num(m.stock[C.goodIds[x]]));
            v = SettlementMarket.curve(stock / sh.targetA[x], sh.usedA[x] === 1);
            if (floorOn) v = Math.max(v, SettlementMarket._craftFloor(settlement, m, x, d, sh, memo));
            memo[key] = v;
            return v;
        };
        let best = Infinity;
        for (const r of routes) {
            let cost = 0;
            for (let j = 0; j < r.inIdx.length && cost < best * r.out * bases[i]; j++) {
                const x = r.inIdx[j];
                cost += r.inPer[j] * bases[x] * sc(x, depth + 1);
            }
            const f = cost / (r.out * bases[i]);
            if (f < best) best = f;
        }
        if (!Number.isFinite(best)) return 0;
        return Math.min(Math.max(0, _num(F.max, 3)), best * (1 + Math.max(0, _num(F.work, 0.1))));
    },

    /**
     * Factor on a unit's price at stock `level` against the price at the
     * current stock — what buying (level below) or selling (level above)
     * moves the price by.
     */
    levelFactor(settlement, goodId, level) {
        const now = SettlementMarket.scarcity(settlement, goodId);
        return now > 0 ? SettlementMarket.scarcity(settlement, goodId, level) / now : 1;
    },

    /**
     * Cold-weather demand for firewood and warm clothes. `world` is null in
     * headless fixtures, which falls back to the biome.
     */
    coldFactor(world, tile, goodId) {
        if (goodId !== 'firewood' && goodId !== 'clothes') return 1;
        if (world && world.weather && tile) {
            const temp = world.weather.getTemperature(tile.q, tile.r);
            const celsius = typeof temp === 'object' ? temp.celsius : 15;
            const wx = world.weather.getWeather(tile.q, tile.r).type;
            const isCold = celsius < 5 || wx === 'snow' || wx === 'blizzard';
            if (goodId === 'firewood') return isCold ? 1.5 : 0.8;
            return isCold ? 1.3 : 1;
        }
        if (goodId !== 'firewood') return 1;
        const biome = tile && tile.terrain && tile.terrain.id;
        return COLD_BIOMES.includes(biome) ? 1.5 : 0.8;
    },

    /** Running world events (a market crash, drought food prices, ...) on prices here. */
    eventFactor(world, tile, goodId) {
        if (!world || !Array.isArray(world.activeEvents) || !world.activeEvents.length) return 1;
        let mod = WorldEvents.getModifier(world, 'prices', tile);
        if (WorldEvents.FOOD_GOODS.includes(goodId)) mod += WorldEvents.getModifier(world, 'foodPrices', tile);
        return Math.max(0.1, 1 + mod);
    },

    /**
     * What a unit of the good is worth in this town today, before the
     * market's own markup: base × scarcity × season × cold × events. Sales,
     * caravans, ports and tavern talk read this.
     */
    value(world, settlement, tile, goodId, basePrice, level = null, factors = null) {
        const base = _num(basePrice);
        if (!(base > 0)) return 0;
        const f = factors || SettlementMarket.valueFactors(world, settlement, tile, goodId);
        // (multiplied in this order, factor by factor: the same sum whether the factors were kept or not)
        return base * SettlementMarket.scarcity(settlement, goodId, level) * f[0] * f[1] * f[2] * f[3] * f[4];
    },

    /**
     * value()'s factors past the scarcity, which hold for a town and a good
     * through a day's reckoning (a caller pricing many lots there can keep
     * them): [season, cold, events, coinage, fashion].
     */
    valueFactors(world, settlement, tile, goodId) {
        return [
            Seasons.priceMultiplier(goodId, Seasons.today(world)),
            SettlementMarket.coldFactor(world, tile, goodId),
            SettlementMarket.eventFactor(world, tile, goodId),
            Coinage.priceMultiplier(world, settlement), // a debased coin buys less (world/coinage.js)
            SettlementMarket.fashionFactor(settlement, goodId), // the fashion at court, on goods no market keeps
        ];
    },

    /**
     * What the fashion at court does to the price of a good no market keeps
     * (exotics, silk, ivory: world/fashions.js sets it weekly on the town's
     * labour record). 1 for goods the market keeps — their fashion moves the
     * town's need, and the price follows the stock.
     */
    fashionFactor(settlement, goodId) {
        if (!settlement || SettlementMarket.tracks(goodId)) return 1;
        return TownLabour.fashionPrice(settlement, goodId);
    },

    /**
     * What `qty` units are worth to this town if they all land in its store
     * at once: each unit at the value the stock it finds commands (the
     * first at today's value, the last after the rest have glutted it).
     */
    lotValue(world, settlement, tile, goodId, basePrice, qty) {
        const q = Math.max(0, Math.floor(qty));
        if (!(q > 0)) return 0;
        const now = SettlementMarket.value(world, settlement, tile, goodId, basePrice);
        if (!settlement || !settlement.market || !SettlementMarket.tracks(goodId)) return now * q;
        const s0 = SettlementMarket.stock(settlement, goodId);
        let sum = 0;
        for (let j = 0; j < q; j++) sum += SettlementMarket.levelFactor(settlement, goodId, s0 + j);
        return now * sum;
    },

    /** Stock label for a scarcity: { label, color } (Glut … Dearth). */
    label(scarcity) {
        const labels = SettlementMarket.config().labels;
        for (const l of labels) if (scarcity <= l.max) return l;
        return labels[labels.length - 1];
    },

    /**
     * 'rising' | 'falling' | 'stable': today's scarcity against the scarcity
     * of the stock's moving average (market.trend keeps stock / target).
     */
    trend(settlement, goodId) {
        const m = settlement && settlement.market;
        if (!m || !m.trend || !(goodId in m.trend)) return 'stable';
        const now = SettlementMarket.scarcity(settlement, goodId);
        const used = SettlementMarket.uses(settlement, goodId);
        // (above the craftsmen's floor, as today's is)
        let avg = SettlementMarket.curve(_num(m.trend[goodId]), used);
        const b = _bound.get(m);
        if (b && b.floor) avg = Math.max(avg, SettlementMarket._craftFloor(settlement, m, SettlementMarket.config().idx[goodId], 0));
        const band = SettlementMarket.config().price.trendBand;
        if (now > avg * (1 + band)) return 'rising';
        if (now < avg * (1 - band)) return 'falling';
        return 'stable';
    },

    /** One good at a settlement, for the market screen: stock, days of need, scarcity, label, trend. */
    info(settlement, goodId) {
        const stock = SettlementMarket.stock(settlement, goodId);
        const need = SettlementMarket.need(settlement, goodId);
        const scarcity = SettlementMarket.scarcity(settlement, goodId);
        // (labelled against the good's anchor: a good dear everywhere for years is its normal)
        const anchor = SettlementMarket.anchorOf(settlement, goodId);
        const l = SettlementMarket.label(scarcity / anchor);
        return {
            stock, need, scarcity, anchor,
            days: need > 0 ? stock / need : null,
            label: l.label, color: l.color,
            trend: SettlementMarket.trend(settlement, goodId),
        };
    },

    // ── Shortages and their effects ────────────────────────

    /** Food shortage gauge 0..1 (moving average of the share of food need unmet). */
    foodShortage(settlement) {
        const m = settlement && settlement.market;
        if (!m || !m.short) return 0;
        const f = _clamp(_num(m.short.food), 0, 1);
        // (a town whose wild food is thin sinks into dearth sooner: m.wild.push, set by systems/marketDynamics.js)
        return f > 0.02 && m.wild && m.wild.push > 0 ? _clamp(f + _num(m.wild.push), 0, 1) : f;
    },

    /**
     * Share of its people's food the market met lately (the moving average of
     * the day's cover, 0..1; 1 for a town without a market yet).
     */
    foodCover(settlement) {
        const m = settlement && settlement.market;
        if (!m) return 1;
        if (m.met && Number.isFinite(m.met.food)) return _clamp(m.met.food, 0, 1);
        return 1 - SettlementMarket.foodShortage(settlement);
    },

    /** Is the town in dearth (a sustained food shortage)? */
    inDearth(settlement) {
        return SettlementMarket.foodShortage(settlement) >= SettlementMarket.config().shortage.dearth;
    },

    /**
     * Extra consumption a food dearth puts on the town's granary (fraction
     * for Economy._feedPopulation's consumption modifier): people who can't
     * buy bread eat harder into the stores.
     */
    foodStrain(settlement) {
        const S = SettlementMarket.config().shortage;
        const f = SettlementMarket.foodShortage(settlement);
        return f > S.dearth * 0.5 ? f * S.foodStrain : 0;
    },

    /** Output factor while tools are short (1 = no shortage). */
    toolFactor(settlement) {
        const m = settlement && settlement.market;
        if (!m || !m.short) return 1;
        return 1 - _clamp(_num(m.short.tools), 0, 1) * SettlementMarket.config().shortage.toolPenalty;
    },

    /**
     * The good this town is shortest of (scarcity at least `min`), or null:
     * { id, scarcity }. Food staples count first in a dearth.
     */
    worstShortage(settlement, min = 1.6) {
        const m = settlement && settlement.market;
        if (!m || !m.stock) return null;
        let best = null;
        for (const id of SettlementMarket.config().goodIds) {
            if (!SettlementMarket.uses(settlement, id)) continue;
            // (nobody frets over cherries in winter: produce out of its season isn't a shortage)
            if (SettlementMarket.offSeason(id, m.day)) continue;
            const s = SettlementMarket.scarcity(settlement, id);
            if (s >= min && (!best || s > best.scarcity)) best = { id, scarcity: s };
        }
        return best;
    },

    /** The good this town has most of (scarcity at most `max`), or null. */
    biggestGlut(settlement, max = 0.7) {
        const m = settlement && settlement.market;
        if (!m || !m.stock) return null;
        let best = null;
        for (const id of SettlementMarket.config().goodIds) {
            if (!(SettlementMarket.stock(settlement, id) >= 5)) continue;
            const s = SettlementMarket.scarcity(settlement, id);
            if (s <= max && (!best || s < best.scarcity)) best = { id, scarcity: s };
        }
        return best;
    },

    // ── Production profile ────────────────────────────────

    /**
     * What the land around a hex is like: shares of each terrain class over
     * the seven hexes, farmland fertility, a river, and the map resources
     * within two hexes ({ id, direct }). Static unless the land is changed.
     */
    landProfile(world, q, r) {
        const C = SettlementMarket.config();
        const shares = {};
        for (const cls of C.terrainClasses) shares[cls] = 0;
        const F = C.fertility;
        let fert = 0, fertN = 0, river = false, n = 0;
        if (world && typeof world.getTile === 'function') {
            for (const h of Hex.hexesInRange(q, r, 1)) {
                const t = world.getTile(world.width ? Hex.wrapQ(h.q, world.width) : h.q, h.r);
                if (!t || !t.terrain) continue;
                n++;
                const id = t.terrain.id;
                for (const cls of C.terrainClass[id] || []) shares[cls]++;
                if (t.hasRiver) river = true;
                if (!(C.terrainClass[id] || []).includes('water')) {
                    fert += _num(F[id], _num(F._default, 0.8));
                    fertN++;
                }
            }
        }
        if (n > 0) for (const cls in shares) shares[cls] /= n;
        let fertility = fertN > 0 ? fert / fertN : _num(F._default, 0.8);
        if (river) fertility += _num(F.riverBonus);
        fertility = _clamp(fertility, _num(F.min, 0.35), _num(F.max, 1.4));
        // (the climate where it stands: the town's own tile's temperature, 0 polar .. 1 tropical)
        let temp = 0.5;
        if (world && typeof world.getTile === 'function') {
            const ct = world.getTile(world.width ? Hex.wrapQ(q, world.width) : q, r);
            if (ct && typeof ct.temperature === 'number' && Number.isFinite(ct.temperature)) temp = ct.temperature;
        }
        const resources = [];
        // (worlds since terrainGen 17: the fishing grounds off the town — Terrain._fishingGrounds17)
        let gSum = 0, gMax = 0, gN = 0, marked = false;
        if (world && typeof world.getTile === 'function') {
            for (const h of Hex.hexesInRange(q, r, 2)) {
                const t = world.getTile(world.width ? Hex.wrapQ(h.q, world.width) : h.q, h.r);
                if (t && t.resource && t.resource.id) resources.push({ id: t.resource.id, direct: h.q === q && h.r === r });
                if (t && typeof t.fishing === 'number') {
                    marked = true;
                    if (SettlementMarket._isSeaTile(t)) { gN++; gSum += t.fishing; gMax = Math.max(gMax, t.fishing); }
                }
            }
        }
        const out = { shares, fertility, river, resources, temp };
        if (marked) {
            // the grounds' strength (half the best within two hexes, half their mean) and the
            // share of the seven hexes that is sea (the rest of the water: lakes, fished as before)
            out.fishing = gN ? Math.round((0.5 * gMax + 0.5 * gSum / gN) * 1000) / 1000 : 0;
            let seaN = 0, n7 = 0;
            for (const h of Hex.hexesInRange(q, r, 1)) {
                const t = world.getTile(world.width ? Hex.wrapQ(h.q, world.width) : h.q, h.r);
                if (!t || !t.terrain) continue;
                n7++;
                if (SettlementMarket._isSeaTile(t)) seaN++;
            }
            out.seaShare = n7 ? seaN / n7 : 0;
        }
        return out;
    },

    /** Open sea water (not a lake) — where the fishing grounds of terrainGen 17 lie. */
    _isSeaTile(t) {
        return !!(t && t.terrain && ['coast', 'sea', 'ocean', 'deep_ocean'].includes(t.terrain.id) && !t._lake);
    },

    // ── Produce ───────────────────────────────────────────

    /** A produce good's definition (data/markets.json produce.goods), or null. */
    produceDef(goodId) {
        return SettlementMarket.config().produce[goodId] || null;
    },

    /**
     * How well a produce good grows by a town (0 = not at all): the climate
     * (its temperature band, fading to its floor outside it) x (1 + the land's
     * terrain shares x its land weights) x its culture's multiplier.
     */
    produceFit(goodId, land, culture = null) {
        const p = SettlementMarket.produceDef(goodId);
        if (!p) return 0;
        const C = SettlementMarket.config();
        const t = land && Number.isFinite(land.temp) ? land.temp : 0.5;
        const [lo, hi] = p.temp;
        let tf = 1;
        if (t < lo) tf = 1 - (lo - t) / C.produceFade;
        else if (t > hi) tf = 1 - (t - hi) / C.produceFade;
        tf = Math.max(p.floor, tf);
        if (!(tf > 0)) return 0;
        const shares = (land && land.shares) || {};
        let lm = 1;
        for (const cls in p.land) lm += _num(shares[cls]) * _num(p.land[cls]);
        const cm = culture && Number.isFinite(p.cultures[culture]) ? Math.max(0, p.cultures[culture]) : 1;
        return tf * Math.max(0, lm) * cm;
    },

    /** A produce good's output multiplier on a day (its season, yearly mean 1); 1 for other goods or no date. */
    produceSeason(goodId, day) {
        const C = SettlementMarket.config();
        const i = C.idx[goodId];
        if (i === undefined || !C.A.produce[i] || !Number.isFinite(day)) return 1;
        return C.A.prodSeason[i * 4 + SettlementMarket._seasonIx(day)];
    },

    /** Is the produce good out of its season on that day (it yields under a third of its mean)? */
    offSeason(goodId, day) {
        return Number.isFinite(day) && SettlementMarket.produceDef(goodId) !== null && SettlementMarket.produceSeason(goodId, day) < 0.34;
    },

    _seasonIx(day) {
        return Math.max(0, Seasons.NAMES.indexOf(Seasons.seasonOf(day)));
    },

    /**
     * Units a day of each good the settlement brings to market before the
     * day's season, events, damage and tool shortages:
     *   food: need × selfSupply × fertility × food multiplier (the
     *         breakdown's resource and peoples bonuses), split into grain,
     *         fish and meat by the waters and pastures around;
     *   land and craftsmen: need × (base + terrain shares × weights);
     *   resources: the breakdown's items (iron, gems, timber, …);
     *   player properties nearby (`spill`: { goodId: units }).
     * `breakdown` is Economy.calculateDetailedProduction's (or the one
     * produceDaily stored today); `foodBase` the type's base food × popMod.
     */
    production(settlement, land, breakdown, foodBase, spill = null) {
        const C = SettlementMarket.config();
        const pop = SettlementMarket._pop(settlement);
        const out = {};
        if (!(pop > 0)) return out;
        const td = SettlementMarket._typeDemand(settlement);
        const add = (id, n) => { if (n > 0 && C.goods[id]) out[id] = (out[id] || 0) + n; };
        const baseNeed = (id) => pop * C.goods[id].perCapita * td;
        const shares = (land && land.shares) || {};

        // Food: the land's grain, the waters' fish, the pastures' meat
        const groups = C.groups.food || [];
        let foodNeed = 0;
        // (the garden's and orchard's produce is grown on its own, below)
        for (const id of groups) if (!C.produce[id] && SettlementMarket.uses(settlement, id)) foodNeed += baseNeed(id);
        // ...and the grain its brewers and distillers turn into drink
        for (const [id, per] of Object.entries(C.food.grainFor || {})) {
            if (C.goods[id] && SettlementMarket.uses(settlement, id)) foodNeed += baseNeed(id) * _num(per);
        }
        const bdFood = breakdown && Number.isFinite(breakdown.food) ? breakdown.food : null;
        const foodMult = bdFood != null && foodBase > 0 ? _clamp(bdFood / foodBase, 0.2, 4) : 1;
        const selfSupply = _num(C.food.selfSupply[settlement.type], 1);
        let food = foodNeed * selfSupply * _num(land && land.fertility, 1) * foodMult;
        const items = (breakdown && breakdown.items) || {};
        food += _num(items.food) * C.resourceScale;
        const res = (land && land.resources) || [];
        const has = (id) => res.some(r => r.id === id);
        let water = _num(shares.water);
        // (worlds since terrainGen 17: the sea fishes by the grounds off the town, lakes as before)
        if (land && Number.isFinite(land.fishing)) {
            const G = C.food.fishGrounds || {};
            const seaW = Math.min(water, _num(land.seaShare));
            water += seaW * (_num(G.floor, 0.35) + _num(G.gain, 1.3) * land.fishing - 1);
        }
        const wFish = water * C.food.fishWater + (has('fish') ? C.food.fishResource : 0);
        const wMeat = _num(C.food.meatBase) + _num(shares.pasture) * C.food.meatPasture + (has('cattle') ? C.food.meatResource : 0);
        const wGrain = Math.max(C.food.grainMin, 1 - wFish - wMeat);
        const wSum = wFish + wMeat + wGrain;
        add('grain', food * wGrain / wSum);
        add('fish', food * wFish / wSum);
        add('meat', food * wMeat / wSum);

        // Produce: the kitchen gardens, fields and orchards, the woods and the hen-yards,
        // by the climate, the land and the town's culture (data/markets.json produce)
        const fert = _num(land && land.fertility, 1);
        for (const id of C.produceIds) {
            const p = C.produce[id];
            const fit = SettlementMarket.produceFit(id, land, settlement.culture || null);
            if (!(fit > 0)) continue;
            add(id, baseNeed(id) * selfSupply * p.base * fit * foodMult * (p.fields ? fert : 1));
        }

        // The land and the craftsmen
        for (const [id, def] of Object.entries(C.supply)) {
            if (!C.goods[id] || !def || typeof def !== 'object') continue;
            let k = _num(def.base);
            for (const cls of C.terrainClasses) if (def[cls]) k += _num(shares[cls]) * def[cls];
            add(id, baseNeed(id) * k);
        }

        // Map resources (after the goods bonus and the peoples' crafts)
        for (const [item, n] of Object.entries(items)) {
            if (item === 'food') continue;
            if (item === 'textiles') { add('textiles', n * C.craftScale); continue; }
            const goods = C.itemGoods[item] || (C.goods[item] ? [item] : []);
            goods.forEach((id, i) => add(id, n * C.resourceScale * (i > 0 ? 0.5 : 1)));
        }
        const popMod = 1 + (pop / 10000) * 0.5;
        for (const r of res) {
            const extra = C.extraResources[r.id];
            if (!extra) continue;
            for (const [id, per] of Object.entries(extra)) add(id, _num(per) * popMod * (r.direct ? 1 : 0.5));
        }
        if (spill) for (const [id, n] of Object.entries(spill)) add(id, n);
        return out;
    },

    /** A production table ({ goodId: units }) as a list in config order (rounded), for the market to keep. */
    productionList(prod) {
        return SettlementMarket.config().goodIds.map(id => (prod && prod[id] > 0 ? Math.round(prod[id] * 1000) / 1000 : 0));
    },

    /**
     * The agricultural year as the market feels it: the settlements' food
     * curve (Seasons.settlementFoodMultiplier, yearly mean 1) damped by
     * food.seasonality — granaries and cellars smooth the rest.
     */
    seasonalFood(day) {
        const k = _num(SettlementMarket.config().food.seasonality, 1);
        return 1 + (Seasons.settlementFoodMultiplier(day) - 1) * k;
    },

    /**
     * The distant years (player/afterlife.js passDay on a long wait sets
     * world._distant): every market and link takes its turn together once
     * every `marketSpan` days, worked as that many days (processSettlement's
     * ctx.days, flows' opts.span) — the same goods made, eaten and carried,
     * in fewer, larger steps. 0 in the ordinary day (each market on its
     * tickDays slot).
     */
    span(world) {
        const d = world && world._distant;
        const n = d ? Math.floor(_num(d.marketSpan)) : 0;
        return n > 1 ? n : 0;
    },

    /** Days between a market's (or a trade link's) turns in the daily tick (data/markets.json tickDays). */
    tickDays() {
        const v = SettlementMarket.config().tickDays;
        return Number.isInteger(v) && v >= 1 ? v : 1;
    },

    /** The turn (0 .. tickDays-1) of a market at (q, r), or of a link (sums of its towns' q and r). */
    slot(q, r) {
        const k = SettlementMarket.tickDays();
        const h = (Math.abs(Math.floor(q)) * 7 + Math.abs(Math.floor(r)) * 13) % k;
        return h;
    },

    /** Is it cold at the settlement today (fuel and warm clothes in demand)? */
    isCold(world, tile) {
        if (world && world.weather && tile && typeof world.weather.getTemperature === 'function') {
            const temp = world.weather.getTemperature(tile.q, tile.r);
            const celsius = temp && typeof temp === 'object' ? temp.celsius : 15;
            if (celsius < 5) return true;
            const wx = typeof world.weather.getWeather === 'function' ? world.weather.getWeather(tile.q, tile.r) : null;
            return !!(wx && (wx.type === 'snow' || wx.type === 'blizzard'));
        }
        const day = Seasons.today(world);
        if (day != null && Seasons.seasonOf(day) === 'Winter') return true;
        return !!(tile && tile.terrain && COLD_BIOMES.includes(tile.terrain.id));
    },

    // ── The day ───────────────────────────────────────────

    /**
     * One day of a settlement's market: production (× season for food, ×
     * droughts, mine output, damage, holdings and tool shortages), local
     * industry, the people's consumption (staples stand in for each other
     * within food and fuel), the shortage gauges and their mood, spoilage,
     * and the price trend. `prod` from SettlementMarket.production; `ctx`:
     * { day, cold, foodMult, mineMult, intact, goodsMult, crew, withhold }.
     * The named townsfolk's own trade (systems/townTrade.js): `market.named`
     * (what their households ate from their larders since the last turn)
     * comes off the people's eating, and `ctx.withhold` keeps their
     * producers' share of the output back on `market.withheld`.
     */
    processSettlement(settlement, prod, ctx = {}) {
        const m = SettlementMarket.ensure(settlement);
        if (!m) return null;
        const C = SettlementMarket.config();
        const S = C.shortage;
        const P = C.price;
        const A = C.A;
        const ids = C.goodIds;
        const n = ids.length;
        // A market may be worked several days at a time (ctx.days): output,
        // use and spoilage scale with it, the gauges move as many steps
        const k = Math.max(1, Math.floor(_num(ctx.days, 1)));
        const pop = Math.max(0, _num(settlement.population));
        const short = m.short || (m.short = { food: 0, tools: 0, fuel: 0 });
        const toolF = 1 - _clamp(_num(short.tools), 0, 1) * S.toolPenalty;
        // Hands at work (world/townLabour.js): a town short of peasants reaps
        // less, one short of artisans makes less, a strike idles the trades
        const lf = TownLabour.factors(settlement, ctx.day);
        const craftMask = TownLabour.craftMask(C);
        // The named hands at each trade (ctx.crew, systems/townJobs.js): { g: { goodId: f }, r: { recipeId: f } }
        // — a town at its trades' strength works at 1; one that lost its smith makes little iron
        const crewG = ctx.crew && ctx.crew.g, crewR = ctx.crew && ctx.crew.r;
        const foodMult = _num(ctx.foodMult, 1) * toolF * k * lf.land;
        // Produce keeps its own season (cherries in summer, apples in autumn) in place of the
        // staples' food curve (ctx.foodSeason, which ctx.foodMult carries); the people eat more
        // of what is in season (demSeason)
        const dated = Number.isFinite(ctx.day);
        const six = dated ? SettlementMarket._seasonIx(ctx.day) : 0;
        const produceMult = foodMult / Math.max(0.05, _num(ctx.foodSeason, 1));
        const otherMult = _num(ctx.intact, 1) * _num(ctx.goodsMult, 1) * toolF * k;
        const minedMult = otherMult * _num(ctx.mineMult, 1) * lf.land;
        const landMult = otherMult * lf.land, craftMult = otherMult * lf.craft;
        const sh = SettlementMarket._shape(settlement);
        const target = sh.targetA, needOf = sh.needA, used = sh.usedA;
        const B = C.buf;
        const st = SettlementMarket._load(m, B.st);
        // Today's trade counters (filled by flows)
        // (the barter books run the whole season: world/barter.js closes them)
        const bt = m.trade;
        m.trade = { in: 0, out: 0, cut: 0 };
        if (bt) for (const key of ['bv', 'bvc', 'bvLast', 'bvcLast']) if (bt[key]) m.trade[key] = bt[key];

        // Production
        // (`prod` is a list in config order — SettlementMarket.productionList — or { goodId: units })
        const prodA = B.prod;
        if (Array.isArray(prod) && prod.length === n) {
            for (let i = 0; i < n; i++) prodA[i] = prod[i] > 0 ? prod[i] : 0;
        } else {
            prodA.fill(0);
            for (const id in prod || {}) {
                const i = C.idx[id];
                if (i !== undefined && prod[id] > 0) prodA[i] = prod[id];
            }
        }
        // A trade on strike (market.idle[recipeId] = until-day, systems/guilds.js):
        // its craftsmen bring nothing of their goods to market and its recipe stands idle
        let idle = null;
        if (m.idle) {
            for (const rid in m.idle) {
                const until = m.idle[rid];
                if (ctx.day != null && !(until > ctx.day)) continue;
                const rc = C.recipeById[rid];
                if (!rc) continue;
                (idle || (idle = {}))[rid] = true;
                for (let j = 0; j < rc.outIdx.length; j++) prodA[rc.outIdx[j]] = 0;
            }
        }
        // (the craftsmen's goods that a trade makes from inputs are made from them:
        // craftInputs.share of the output needs the recipe's inputs, from the stock
        // above the town's own need — no iron, no tools)
        const cShare = _clamp(_num(C.craftInputs.share), 0, 1);
        // The town's named producers keep back their share of the turn's output (ctx.withhold,
        // systems/townTrade.js: { goods: { goodId: units }, share }) — their wares, brought to
        // market at their next step; what was kept is left on market.withheld for them
        const whG = ctx.withhold && ctx.withhold.goods, whShare = _clamp(_num(ctx.withhold && ctx.withhold.share, 0.25), 0, 1);
        for (let i = 0; i < n; i++) {
            if (!(prodA[i] > 0)) continue;
            let amt = prodA[i] * (A.produce[i] ? produceMult * (dated ? A.prodSeason[i * 4 + six] : 1)
                : A.food[i] ? foodMult : A.mined[i] ? minedMult : craftMask[i] ? craftMult : landMult);
            if (crewG && crewG[ids[i]] != null) amt *= crewG[ids[i]];
            const ri = cShare > 0 ? C.craftRc[i] : -1;
            if (ri >= 0) {
                // (made by the first recipe as far as its inputs go, the rest by the next)
                let want = amt * cShare, made = 0;
                const alts = C.craftAlt[i];
                for (let a = -1; a < (alts ? alts.length : 0) && want > 1e-9; a++) {
                    const rc = C.recipesI[a < 0 ? ri : alts[a][0]];
                    const per = a < 0 ? C.craftOut[i] : alts[a][1];
                    let runs = want / per;
                    for (let j = 0; j < rc.inIdx.length; j++) {
                        const x = rc.inIdx[j];
                        runs = Math.min(runs, Math.max(0, st[x] - needOf[x] * k) / rc.inPer[j]);
                    }
                    if (!(runs > 0)) continue;
                    for (let j = 0; j < rc.inIdx.length; j++) st[rc.inIdx[j]] = Math.max(0, st[rc.inIdx[j]] - runs * rc.inPer[j]);
                    made += runs * per;
                    want -= runs * per;
                }
                amt = amt * (1 - cShare) + made;
            }
            if (whG && whG[ids[i]] > 0 && amt > 0) {
                const kept = Math.min(whG[ids[i]], amt * whShare);
                amt -= kept;
                const wd = m.withheld || (m.withheld = {});
                wd[ids[i]] = _num(wd[ids[i]]) + kept;
            }
            st[i] += amt;
        }

        // Local industry: only where the output runs below target
        const rank = Number.isFinite(C.typeRank[settlement.type]) ? C.typeRank[settlement.type] : 0;
        // (how busy the trades ran — read by the labour market as the artisans' work)
        let runsAll = 0, capAll = 0;
        const trRuns = m.works ? B.trRuns : null, trCap = m.works ? B.trCap : null;
        if (trRuns) { trRuns.fill(0); trCap.fill(0); }
        // (each trade's runs it has left this turn, for a later trade it supplies)
        const capLeft = B.trLeft || (B.trLeft = new Float64Array(C.recipesI.length));
        capLeft.fill(0);
        B.trLeftFor = settlement;
        for (const rc of C.recipesI) {
            if (rank < rc.rank || (idle && idle[rc.id])) continue;
            let runs = rc.cap * pop / 1000 * toolF * k * lf.craft;
            if (crewR && crewR[rc.id] != null) runs *= crewR[rc.id];
            if (!(runs > 0)) continue;
            capAll += runs;
            capLeft[rc.ix] = runs;
            if (trCap) trCap[rc.ix] = runs;
            const oi = rc.outIdx, op = rc.outPer, ii = rc.inIdx, ip = rc.inPer;
            // A trade with `fill` works ahead of need while its inputs are in glut (brewers
            // brew the harvest's cheap grain): up to fill × target at twice the inputs' target
            let fill = 1;
            if (rc.fill > 1) {
                let glut = 1;
                for (let j = 0; j < ii.length; j++) glut = Math.min(glut, _clamp(st[ii[j]] / target[ii[j]] - 1, 0, 1));
                fill = 1 + (rc.fill - 1) * glut;
            }
            for (let j = 0; j < oi.length; j++) runs = Math.min(runs, Math.max(0, target[oi[j]] * fill - st[oi[j]] + needOf[oi[j]] * k) / op[j]);
            // Short of an input an earlier trade makes (the baker's flour): that trade works
            // on with its spare hands to make it up (the mill grinds for the bakery)
            for (let j = 0; j < ii.length; j++) {
                // (the mill keeps the flour at its target while the bakers draw on it, so flour stays at its price)
                const short = runs * ip[j] - (st[ii[j]] - Math.max(needOf[ii[j]] * k, target[ii[j]]));
                runsAll += _pullUpstream(C, st, needOf, k, rc, j, short, capLeft, trRuns);
            }
            for (let j = 0; j < ii.length; j++) runs = Math.min(runs, Math.max(0, st[ii[j]] - needOf[ii[j]] * k) / ip[j]);
            if (!(runs > 0.01)) continue;
            runsAll += runs;
            capLeft[rc.ix] -= runs;
            if (trRuns) trRuns[rc.ix] = runs;
            for (let j = 0; j < ii.length; j++) st[ii[j]] = Math.max(0, st[ii[j]] - runs * ip[j]);
            for (let j = 0; j < oi.length; j++) st[oi[j]] += runs * op[j];
        }
        m.util = capAll > 0 ? Math.round(Math.min(1, runsAll / capAll) * 1000) / 1000 : 0;
        // Works the player built or funded here (market.works) run on after the town's own trades
        if (m.works) SettlementMarket._runWorks(m, st, sh, k, toolF * k * _num(ctx.intact, 1) * _num(ctx.worksMult, 1) * lf.craft, ctx.day, settlement, trRuns, trCap);

        // Consumption; staples stand in for one another within a group
        // (bread short: they eat porridge; no firewood: they burn coal)
        const needs = B.needs, unmet = B.unmet;
        needs.fill(0);
        unmet.fill(0);
        // (what the named households ate from their own larders since the last turn is their
        // share of the town's eating, not the market's: systems/townTrade.js books it on market.named)
        const named = m.named;
        if (named) delete m.named;
        // (what the town's poor cannot pay for goes unbought — clothes, then fuel, then bread:
        // settlement.poor.cut, systems/townPoor.js — and stays on the stalls)
        const pcut = settlement.poor && settlement.poor.cut;
        let cutA = null;
        if (pcut) {
            cutA = B.cutA && B.cutA.length === n ? B.cutA : (B.cutA = new Float64Array(n));
            cutA.fill(0);
            for (const grp of ['food', 'fuel', 'clothes']) {
                const v = _num(pcut[grp]);
                const gi = v > 0 ? C.groupIdx[grp] : null;
                if (gi) for (let j = 0; j < gi.length; j++) cutA[gi[j]] = Math.min(0.9, v);
            }
        }
        for (let i = 0; i < n; i++) {
            let need = needOf[i];
            if (!(need > 0)) continue;
            need *= k;
            if (cutA && cutA[i] > 0) need *= 1 - cutA[i];
            if (ctx.cold) need *= A.cold[i];
            if (dated && A.produce[i]) need *= A.demSeason[i * 4 + six];
            needs[i] = need;
            // Short of a good, people make do rather than strip the stalls
            // bare: they buy at most `eatShare` of what's left (the rest
            // stays on sale, dear)
            const rest = named ? need - Math.min(need, _num(named[ids[i]])) : need;
            const avail = st[i] >= rest ? rest : st[i] * S.eatShare;
            st[i] -= avail;
            if (avail < rest) unmet[i] = rest - avail;
        }
        const cover = {};
        for (const grp of C.groupNames) {
            const gi = C.groupIdx[grp];
            let need = 0, left = 0;
            for (let j = 0; j < gi.length; j++) { need += needs[gi[j]]; left += unmet[gi[j]]; }
            if (!(need > 0)) continue;
            if (left > 0 && (grp === 'food' || grp === 'fuel')) {
                for (let j = 0; j < gi.length && left > 0; j++) {
                    const i = gi[j];
                    // (making do with another staple strips its stall no barer than eating
                    // short of it does: it takes at most eatShare of what is left — the
                    // rest stays on sale, dear, rather than a village's grain eaten to crumbs)
                    const spare = Math.min(st[i] - needs[i], st[i] * S.eatShare);
                    if (spare <= 0) continue;
                    const use = Math.min(spare, left);
                    st[i] -= use;
                    left -= use;
                }
            }
            cover[grp] = 1 - left / need;
        }

        // Shortage gauges (moving averages of the unmet share)
        const a = 1 - Math.pow(1 - S.alpha, k);
        const ema = (cur, x, hi = 1) => Math.round(((1 - a) * _num(cur) + a * _clamp(x, 0, hi)) * 1000) / 1000;
        short.food = ema(short.food, 1 - (cover.food != null ? cover.food : 1));
        short.tools = ema(short.tools, 1 - (cover.tools != null ? cover.tools : 1));
        short.fuel = ema(short.fuel, 1 - (cover.fuel != null ? cover.fuel : 1));
        // How much of each want the market met (moving averages; the classes' welfare reads them)
        const metG = m.met || (m.met = {});
        for (const grp of C.groupNames) {
            if (cover[grp] == null) { delete metG[grp]; continue; }
            metG[grp] = Number.isFinite(metG[grp]) ? ema(metG[grp], cover[grp]) : Math.round(_clamp(cover[grp], 0, 1) * 1000) / 1000;
        }
        // Plenty: the drink and fine things wanted today, and more than enough on hand
        let want = 0, wantN = 0, lux = 0, luxN = 0;
        for (const grp of PLENTY_GROUPS) {
            if (cover[grp] == null) continue;
            want += cover[grp];
            wantN++;
            const gi = C.groupIdx[grp];
            for (let j = 0; j < gi.length; j++) {
                const i = gi[j];
                if (!(needs[i] > 0)) continue;
                lux += Math.min(1.5, st[i] / target[i]);
                luxN++;
            }
        }
        // (every want met: how far past their target the stores run, up to 1.5; else the share met)
        const met = wantN ? want / wantN : 0;
        m.plenty = ema(m.plenty, wantN && luxN ? (met >= 0.99 ? lux / luxN : Math.min(met, lux / luxN)) : 0, 1.5);

        // Mood: a cold hearth sours it, plenty lifts it (tracked so it's given back)
        const fuelPain = ctx.cold ? _num(short.fuel) * S.fuelMood : 0;
        const plentyJoy = m.plenty > S.plentyAt ? (m.plenty - S.plentyAt) / Math.max(0.01, 1.5 - S.plentyAt) * S.plentyMood : 0;
        const moodTarget = _round2(Math.min(S.plentyMood, plentyJoy) - fuelPain);
        const cur = _num(settlement.marketMood);
        const step = S.moodStep * k;
        const next = cur < moodTarget ? Math.min(moodTarget, cur + step) : Math.max(moodTarget, cur - step);
        const delta = next - cur;
        if (delta !== 0) {
            settlement.marketMood = _round2(next);
            if (settlement.marketMood === 0) delete settlement.marketMood;
            const h = typeof settlement.happiness === 'number' ? settlement.happiness : 50;
            settlement.happiness = _clamp(h + delta, 0, 100);
        }

        // Spoilage and storage limits; the trend (a moving average of the
        // stock against its target — the price moves the other way)
        const ta = 1 - Math.pow(1 - P.trendAlpha, k);
        const trend = m.trend;
        for (let i = 0; i < n; i++) {
            let s = st[i];
            if (s > 0) {
                const f = 1 - A.spoil[i];
                let keep = f;
                for (let j = 1; j < k; j++) keep *= f;
                s *= keep;
                const cap = target[i] * A.cap[i] + prodA[i] * 20;
                if (s > cap) s = cap;
                st[i] = s;
            }
            const prev = trend[ids[i]];
            if (!(s > 0.004) && !(prev > 0)) continue;
            const ratio = s > 0.004 ? Math.min(10, s / target[i]) : 0;
            trend[ids[i]] = Math.round(((1 - ta) * prev + ta * ratio) * 1000) / 1000;
        }
        SettlementMarket._store(m, st);
        m.day = ctx.day != null ? ctx.day : m.day;
        return m;
    },

    /**
     * NPC trade for the day: along each link { a, b, friction, capacity,
     * factor } (live settlements; factor 0 = cut), every good moves from the
     * town where it's cheap to the one where it's dear while the gap beats
     * the haul's friction — a share of the exporter's surplus, at most the
     * importer's shortfall, within the link's capacity in gold. Both towns
     * keep goldScale × the value gap of what moved as trade income
     * (economy.tradeIncome, credited by Economy.processTrade).
     * A link marked `embody` (systems/merchantCaravans.js picked it to send
     * a caravan) takes the goods out of the exporter as usual but does not
     * land them: they are left on link.cargoAB / link.cargoBA (typed arrays
     * in config order, a→b and b→a) for the caravan to carry, and reach the
     * importer only when it arrives. Its trade income is not credited here
     * either: the margin of each direction is left on link.goldAB /
     * link.goldBA, and the caravan pays it to both towns on arrival
     * (MerchantCaravans) — a cargo lost on the road earns them nothing.
     * Crown tariffs (link.dutyAB / dutyBA, per good, set by
     * systems/tradePolicy.js) add to the friction a good must beat to move
     * that way (Infinity: its export is banned); the duty on what moves is
     * left on link.paidAB / paidBA for the treasuries.
     * The coin the importing towns paid the exporters each way is left on
     * link.valAB / valBA for the money supply's books (world/moneySupply.js).
     * Before coin (world/barter.js flowOpts; null in a world begun with coin):
     * `opts.inKind(settlement)` says a town barters — a link with a barter town
     * on either end is goods for goods: each lot is owed in kind, and at the
     * end of the link's turn the side that owes pays the balance in its spare
     * goods (its most plentiful first), with no coin and no duty; and
     * `opts.short` lets coin towns pay in kind what their purse can't. The
     * value bartered is booked on each barter town's market.trade.bv (and
     * .bvc, the part with coin towns) for the coming of coin.
     * @returns {{ moved:number, value:number, gold:number, barter:number }}
     */
    flows(links, basePrices, day = null, opts = null) {
        const C = SettlementMarket.config();
        const T = C.trade;
        // Each link trades every `tickDays` (staggered by its towns), moving that many days' worth
        // (opts.span, the distant years: every link at once, moving `span` days' worth)
        const k = SettlementMarket.tickDays();
        const span = opts && opts.span > 1 ? Math.floor(opts.span) : 0;
        const turn = !span && Number.isFinite(day) && k > 1 ? ((day % k) + k) % k : null;
        const kk = span || (turn !== null ? k : 1);
        const share = kk > 1 ? 1 - Math.pow(1 - T.share, kk) : T.share;
        const out = { moved: 0, value: 0, gold: 0, barter: 0 };
        const inKindOf = opts && typeof opts.inKind === 'function' ? opts.inKind : null;
        const shortKind = !!(opts && opts.short);
        const P = C.price;
        const lo = P.min, hiUsed = P.max, hiFree = Math.min(P.max, P.noNeedMax), e = -P.elasticity;
        const sc = (stock, target, used) => {
            const hi = used ? hiUsed : hiFree;
            if (!(stock > 0)) return hi;
            const v = Math.pow(stock / target, e);
            return v < lo ? lo : v > hi ? hi : v;
        };
        const kd = T.keepDays;
        const ids = C.goodIds;
        const n = ids.length;
        // Food follows a dearth's price: a town short of bread pays dear, and its
        // neighbours' merchants sell it their stores below the usual reserve —
        // down to where the two prices meet across the haul, never below foodKeep
        // of the exporter's own target (data/markets.json trade.foodKeep; 0 = off)
        const foodKeep = _clamp(_num(T.foodKeep), 0, 1);
        const isFoodA = C.A.food;
        const invE = 1 / Math.max(0.05, P.elasticity);
        const bases = new Float64Array(n);
        for (let i = 0; i < n; i++) bases[i] = basePrices[ids[i]] > 0 ? basePrices[ids[i]] : 0;
        // Each town's stock as a typed array for the day's trading, written back after
        const arrays = new Map();
        const arr = (s) => {
            let x = arrays.get(s);
            if (!x) { x = SettlementMarket._load(s.market); arrays.set(s, x); }
            return x;
        };
        const income = (s, g) => { if (s.economy) s.economy.tradeIncome = _num(s.economy.tradeIncome) + g; };
        // The goods are paid for: the importing town's purse pays the exporter the
        // price between the two markets (the merchants buy at one and sell at the
        // other; the margin is theirs, split between the towns). A town can import
        // no more than its purse pays for. Without a purse (a bare test town) the
        // goods move unpaid, as before. (payMid: share of the gap the importer pays)
        const payMid = _clamp(_num(T.payMid, 0.5), 0, 1);
        const purse = (s) => (s.economy && Number.isFinite(s.economy.gold) ? Math.max(0, s.economy.gold) : Infinity);
        const pay = (from, to, g) => {
            if (!(g > 0)) return;
            if (from.economy && Number.isFinite(from.economy.gold)) from.economy.gold = _round2(from.economy.gold - g);
            if (to.economy && Number.isFinite(to.economy.gold)) {
                to.economy.gold = _round2(to.economy.gold + g);
                // (what the town took for its goods: the crown's land tax reads it, systems/fiscal.js)
                to.economy.fySales = _round2(_num(to.economy.fySales) + g);
            }
        };
        for (const link of links) {
            link.val = 0;
            link.bigQ = 0;
            if (!(link.factor > 0)) continue;
            const a = link.a, b = link.b;
            if (turn !== null && link.slot !== undefined && link.slot !== turn) continue;
            const ma = SettlementMarket.ensure(a), mb = SettlementMarket.ensure(b);
            if (!ma || !mb) continue;
            const sha = SettlementMarket._shape(a), shb = SettlementMarket._shape(b);
            const xa = arr(a), xb = arr(b);
            let budget = link.capacity * link.factor * kk;
            // (+ the money changers' spread between two realms' coins: world/moneySupply.js collectTrade)
            const fr = 1 + link.friction + (link.changers > 0 ? link.changers : 0);
            // The road's pace (world/transport.js applyLink: 1 = the old road)
            const rate = link.rate > 0 ? link.rate : 1;
            const shareR = Math.min(0.9, share * rate);
            // ...and its merchants hold back less stock against the next delivery (link.keep, 1 = the old reserve)
            const kdL = kd * (link.keep > 0 ? link.keep : 1);
            // Stock ratios further apart than this can't beat the friction (the curve is a power law)
            const frR = Math.pow(fr, 1 / P.elasticity);
            // Barter (world/barter.js): goods for goods on a link with a barter town;
            // in kind for what a coin town's purse can't pay in a world begun before coin.
            // cred: the worth of each side's spare goods, owed: what each owes in kind
            const kindLink = inKindOf !== null && (!!inKindOf(a) || !!inKindOf(b));
            const mayKind = kindLink || (inKindOf !== null && shortKind);
            let owedA = 0, owedB = 0, credA = 0, credB = 0;
            if (mayKind) {
                for (let i = 0; i < n; i++) {
                    if (!(bases[i] > 0)) continue;
                    const spA = xa[i] - sha.targetA[i] * kdL, spB = xb[i] - shb.targetA[i] * kdL;
                    if (spA > 0) credA += spA * bases[i] * sc(xa[i], sha.targetA[i], sha.usedA[i]);
                    if (spB > 0) credB += spB * bases[i] * sc(xb[i], shb.targetA[i], shb.usedA[i]);
                }
            }
            let movedA = 0, movedB = 0, goldLink = 0;
            const emb = link.embody === true;
            let cAB = null, cBA = null, gAB = 0, gBA = 0, payAB = 0, payBA = 0;
            // Crown tariffs and export bans (systems/tradePolicy.js): extra friction on
            // a→b / b→a goods (Infinity = banned); the duty paid is left on the link
            const dAB = link.dutyAB || null, dBA = link.dutyBA || null;
            let paidAB = 0, paidBA = 0, valAB = 0, valBA = 0;
            // Perishables spoil on the way (world/transport.js): more friction, part lost
            const per = link.perish > 0 ? link.perish : 0, lossP = link.loss > 0 ? link.loss : 0;
            const pm = per > 0 || lossP > 0 ? Transport.perishMask(ids) : null;
            let valLink = 0;
            for (let i = 0; i < n; i++) {
                if (!(budget > 0)) break;
                const base = bases[i];
                if (!(base > 0)) continue;
                const stA = xa[i], stB = xb[i];
                if (stA <= 0 && stB <= 0) continue;
                const ta = sha.targetA[i], tb = shb.targetA[i];
                // (food into a dearth: the reserve can fall to foodKeep — checked against the prices below)
                const kdI = foodKeep > 0 && foodKeep < kdL && isFoodA[i] === 1 ? foodKeep : kdL;
                // Neither way can trade (no surplus over keepDays on one side with room under
                // target on the other): skip before pricing — the checks below would anyway
                if (!((stA - ta * kdI > 0 && tb - stB > 0) || (stB - tb * kdI > 0 && ta - stA > 0))) continue;
                if (stA > 0 && stB > 0) {
                    const q = (stA / ta) / (stB / tb);
                    if (q < frR && q > 1 / frR) continue;
                }
                const sa = sc(stA, ta, sha.usedA[i]), sb = sc(stB, tb, shb.usedA[i]);
                const sp = pm !== null && pm[i] === 1 ? per : 0;
                const uAB = (dAB !== null ? dAB[i] : 0) + sp, uBA = (dBA !== null ? dBA[i] : 0) + sp;
                let xe, xi, se, si, tE, tI, aExports, dut;
                if (sb > sa * (fr + uAB)) { xe = xa; xi = xb; se = sa; si = sb; tE = ta; tI = tb; aExports = true; dut = uAB; }
                else if (sa > sb * (fr + uBA)) { xe = xb; xi = xa; se = sb; si = sa; tE = tb; tI = ta; aExports = false; dut = uBA; }
                else continue;
                // The exporter's reserve: keepDays of its target — for food, as low as the stock
                // at which its price would meet the importer's across the haul (not under foodKeep)
                let keep = kdL;
                if (kdI < kdL) keep = Math.max(kdI, Math.min(kdL, Math.pow(si / (fr + dut), -invE)));
                const surplus = xe[i] - tE * keep;
                if (!(surplus > 0)) continue;
                const room = tI - xi[i];
                if (!(room > 0)) continue;
                const gap = (si - se * (fr + dut)) / si;
                let qty = Math.min(surplus * shareR, room * 0.5 * gap * rate + 0.05, budget / (base * se));
                // (the importer pays the price between the markets, and the crown's duty on top)
                const imp = aExports ? b : a, exp = aExports ? a : b;
                const duty = dut - (pm !== null && pm[i] === 1 ? per : 0);
                const unitPay = base * (se + (si - se) * payMid), unitDuty = duty > 0 && !emb && !kindLink ? base * se * duty : 0;
                // (in kind: what the importer's spare goods are worth, less what it owes already)
                const kindRoom = mayKind && (kindLink || !emb) ? Math.max(0, aExports ? credB - owedB + owedA : credA - owedA + owedB) : 0;
                const coinHas = kindLink ? 0 : purse(imp);
                const cash = coinHas + kindRoom;
                if (cash < qty * (unitPay + unitDuty)) qty = cash / (unitPay + unitDuty);
                if (!(qty >= 0.05)) continue;
                qty = Math.floor(qty * 100) / 100;
                // Coin first, the rest owed in kind
                const coinPay = kindLink ? 0 : Math.min(qty * unitPay, coinHas);
                const kindPay = qty * unitPay - coinPay;
                if (kindPay > 0) { if (aExports) owedB += kindPay; else owedA += kindPay; }
                // (an embodied lot is paid for when its caravan arrives: link.payAB / payBA)
                if (!emb) pay(imp, exp, coinPay);
                else if (aExports) payAB += coinPay; else payBA += coinPay;
                // (the duty in whole cents, the same sum off the importer's purse as is left for the crowns)
                let dutyPaid = 0;
                if (unitDuty > 0 && imp.economy && Number.isFinite(imp.economy.gold)) {
                    dutyPaid = Math.max(0, Math.min(_round2(qty * unitDuty), Math.floor(Math.max(0, imp.economy.gold) * 100) / 100));
                    imp.economy.gold = _round2(imp.economy.gold - dutyPaid);
                } else if (unitDuty > 0 && !imp.economy) dutyPaid = _round2(qty * unitDuty); // (a town with no purse record pays as Economy.drawTown has it)
                xe[i] -= qty;
                if (!emb) xi[i] += pm !== null && pm[i] === 1 ? Math.round(qty * (1 - lossP) * 100) / 100 : qty;
                else if (aExports) (cAB || (cAB = new Float64Array(n)))[i] += qty;
                else (cBA || (cBA = new Float64Array(n)))[i] += qty;
                budget -= qty * base * se;
                const g = qty * base * (si - se) * T.goldScale;
                goldLink += g;
                // (valAB / valBA: the coin the importer paid the exporter today, for the money supply's books)
                const coinPaid = emb ? 0 : coinPay;
                if (aExports) { movedA += qty; gAB += g; valAB += coinPaid; } else { movedB += qty; gBA += g; valBA += coinPaid; }
                // (the biggest lot of the turn on the link: systems/barges.js shows it on the river)
                if (qty > link.bigQ) { link.bigQ = qty; link.bigI = i; link.bigAB = aExports; }
                // (an embodied lot pays its duty as the caravan's border toll instead)
                if (dutyPaid > 0) { if (aExports) paidAB += dutyPaid; else paidBA += dutyPaid; }
                valLink += qty * base * se;
                out.moved += qty;
                out.value += qty * base * se;
            }
            // Barter: the side that owes pays the balance in its spare goods (most plentiful first)
            if (mayKind && (owedA > 0 || owedB > 0)) {
                const settle = (xf, shF, xt, value) => {
                    let rem = value;
                    const order = [];
                    for (let i = 0; i < n; i++) if (bases[i] > 0 && xf[i] - shF.targetA[i] * kdL > 0.01) order.push(i);
                    order.sort((i, j) => (xf[j] / Math.max(1e-6, shF.targetA[j])) - (xf[i] / Math.max(1e-6, shF.targetA[i])) || i - j);
                    for (const i of order) {
                        if (!(rem > 0.01)) break;
                        const u = bases[i] * sc(xf[i], shF.targetA[i], shF.usedA[i]);
                        if (!(u > 0)) continue;
                        const q = Math.floor(Math.min(xf[i] - shF.targetA[i] * kdL, rem / u) * 100) / 100;
                        if (!(q > 0)) continue;
                        xf[i] -= q;
                        xt[i] += q;
                        rem -= q * u;
                    }
                    return value - rem;
                };
                const net = owedA - owedB;
                if (net > 0.01) settle(xa, sha, xb, net);
                else if (net < -0.01) settle(xb, shb, xa, -net);
                // The barter books (world/barter.js): the goods traded in kind, and with coin towns
                const kv = owedA + owedB;
                const book = (s, m, partnerCoin) => {
                    if (!inKindOf(s) || !m.trade) return;
                    m.trade.bv = _round2(_num(m.trade.bv) + kv);
                    if (partnerCoin) m.trade.bvc = _round2(_num(m.trade.bvc) + kv);
                };
                book(a, ma, !inKindOf(b));
                book(b, mb, !inKindOf(a));
                out.barter += kv;
            }
            // What moved, for the tolls and the roads' traffic (systems/publicWorks.js)
            link.val = valLink;
            if (emb) { link.cargoAB = cAB; link.cargoBA = cBA; link.goldAB = gAB; link.goldBA = gBA; link.payAB = _round2(payAB); link.payBA = _round2(payBA); }
            if (paidAB > 0 || paidBA > 0) { link.paidAB = _round2(_num(link.paidAB) + paidAB); link.paidBA = _round2(_num(link.paidBA) + paidBA); }
            // The coin paid each way, for the money supply's books (world/moneySupply.js collectTrade)
            if (valAB > 0 || valBA > 0) { link.valAB = _num(link.valAB) + valAB; link.valBA = _num(link.valBA) + valBA; }
            if (movedA > 0 || movedB > 0) {
                // An embodied link's margin rides with its caravans (paid on arrival)
                if (!emb) {
                    income(a, goldLink / 2);
                    income(b, goldLink / 2);
                }
                ma.trade.out = _round2(_num(ma.trade.out) + movedA);
                ma.trade.in = _round2(_num(ma.trade.in) + movedB);
                mb.trade.out = _round2(_num(mb.trade.out) + movedB);
                mb.trade.in = _round2(_num(mb.trade.in) + movedA);
                out.gold += goldLink;
            }
        }
        for (const [s, x] of arrays) {
            SettlementMarket._store(s.market, x, SettlementMarket._shape(s).usedA);
            if (s.economy && s.economy.tradeIncome) s.economy.tradeIncome = _round2(s.economy.tradeIncome);
        }
        return out;
    },
};
