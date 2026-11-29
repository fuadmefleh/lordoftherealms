// ============================================
// DAWN — a world begun before any town (the Dawn of Man)
// ============================================
//
// A world whose start year (generationParams.startYear) is earlier than
// data/dawn.json `dawnYear` has terrain, rivers and beasts but no realm,
// town, road or ruin. Wandering clans (WorldUnit 'clan') roam the land,
// drawn to good ground — rivers, lakes, shores, fertile plains — and in time
// make camp for good: a village, joined to its neighbours by a trodden path
// (World.layRoad). Villages grow quickly while the world is young, send out
// new clans, and become towns; a town with villages about it gathers them
// into a chiefdom — a realm like any other from then on (Kingdom AI, lords,
// a royal family, wars). Once the world holds as many realms as its
// generation asked for (kingdomCount) no more chiefdoms form, and once the
// last clan has settled the dawn is over and the world runs as usual.
//
// State lives on world.dawn (saved by Dawn.serialize / Dawn.restore, with the
// paths laid since the world began — regeneration from the seed doesn't
// know them). All randomness through Utils; world passed in, no globals.

import { Utils } from '../core/utils.js';
import { Shipcraft } from './shipcraft.js';
import { Hex } from '../core/hex.js';
import { DataLoader } from '../core/dataLoader.js';
import { Kingdom } from './kingdom.js';
import { NPCLords } from './npcLords.js';
import { Characters } from './characters.js';
import { Economy } from './economy.js';
import { WorldUnit } from './units.js';
import { Barter } from './barter.js';
import { TownSiting } from './townSiting.js';

const UNSETTLEABLE = new Set(['mountain', 'snow_peak', 'ice', 'snow']);
const WATER = new Set(['deep_ocean', 'ocean', 'coast', 'sea', 'lake']);

const _num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _fill = (s, vars) => String(s || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));

export const Dawn = {
    /** The year the calendar starts at when no start year is chosen */
    DEFAULT_YEAR: 853,

    data() {
        const g = DataLoader._gamedata;
        return (g && g.dawn) || {};
    },

    /** Start years before this begin at the dawn */
    dawnYear() {
        return _num(Dawn.data().dawnYear, 200);
    },

    /**
     * Settlements born at the dawn keep camp (tents round their fires, on the
     * town map: world/innerMap/camp.js) while the world is still in its dawn,
     * even when raised to a town; once the dawn year is past they're laid out
     * as villages and towns. settlement.campEra, refreshed each new year
     * (World._advanceDay) and when a village is founded.
     */
    syncCamps(world) {
        if (!world || typeof world.getSettlementViews !== 'function') return;
        const camp = _num(world.year, 0) < Dawn.dawnYear();
        for (const v of world.getSettlementViews()) {
            const t = Dawn._tile(world, v.q, v.r);
            const s = t && t.settlement;
            if (s && s.dawnBorn && s.campEra !== camp) s.campEra = camp;
        }
    },

    /** The calendar year a world with these generation params starts in */
    startYear(params) {
        const y = Math.floor(Number(params && params.startYear));
        return Number.isFinite(y) && y >= 1 ? y : Dawn.DEFAULT_YEAR;
    },

    /** Do these generation params begin before any town? */
    isDawnStart(params) {
        return Dawn.startYear(params) < Dawn.dawnYear();
    },

    /** Is this world still in its dawn (clans abroad or realms yet to form)? */
    isActive(world) {
        return !!(world && world.dawn && !world.dawn.over);
    },

    // ──────────── THE LAND ────────────

    _tile(world, q, r) {
        if (r < 0 || r >= world.height) return null;
        return world.tiles[r][Hex.wrapQ(q, world.width)];
    },

    _near(world, t) {
        const out = [];
        for (const n of Hex.neighbors(t.q, t.r)) {
            const nt = Dawn._tile(world, n.q, n.r);
            if (nt) out.push(nt);
        }
        return out;
    },

    /** How good a place this is to stay: fertile ground, fresh water, the shore */
    siteScore(world, t) {
        if (!t || !t.terrain || !t.terrain.passable || UNSETTLEABLE.has(t.terrain.id)) return 0;
        const S = Dawn.data().siteScore || {};
        const T = S.terrain || {};
        let score = _num(T[t.terrain.id], 1);
        if (t.hasRiver) score += _num(S.river, 3);
        const near = Dawn._near(world, t);
        if (!t.hasRiver && near.some(n => n.hasRiver)) score += _num(S.riverNear, 1.5);
        if (near.some(n => n.terrain && n.terrain.id === 'lake')) score += _num(S.lakeNear, 2);
        else if (near.some(n => n.terrain && WATER.has(n.terrain.id))) score += _num(S.coastNear, 1.5);
        if (t.resource) score += _num(S.resource, 1);
        return score;
    },

    /** Can a clan settle here: open land, no settlement within the spacing */
    canSettle(world, t) {
        if (!t || !t.terrain || !t.terrain.passable || UNSETTLEABLE.has(t.terrain.id)) return false;
        if (t.settlement || t.improvement) return false;
        const spacing = _num((Dawn.data().clans || {}).minSpacing, 4);
        for (const s of Dawn._views(world)) {
            if (Hex.wrappingOffsetDistance(t.q, t.r, s.q, s.r, world.width) < spacing) return false;
        }
        return true;
    },

    /** Every settlement, read-only (q/r stamped) */
    _views(world) {
        return typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : world.getAllSettlements();
    },

    _cultureFor(t) {
        const C = Dawn.data().cultures || {};
        return (C.byTerrain && t && t.terrain && C.byTerrain[t.terrain.id]) || C.default || 'Woodland';
    },

    // ──────────── GENESIS ────────────

    /**
     * Set a freshly generated, empty world going: the dawn's state and its
     * first clans, scattered over good land, and where the player begins
     * (beside a clan on a landmass worth walking). Called by World generation.
     */
    seed(world, params = {}) {
        const C = Dawn.data().clans || {};
        world.dawn = {
            startYear: Dawn.startYear(params),
            realmTarget: Math.max(1, _num(params.kingdomCount, 6)),
            clansFormed: 0, villagesFounded: 0, townsRisen: 0, realmsBorn: 0,
            realmsDone: false, over: false,
            nameSeq: 0,
            paths: {},
        };
        // No coin yet: goods for goods until barter breaks down (world/barter.js)
        Barter.fresh(world);

        const land = [];
        for (const row of world.tiles) for (const t of row) if (t.terrain.passable && !UNSETTLEABLE.has(t.terrain.id)) land.push(t);

        // People begin in one cradle, not on every land (data/dawn.json cradle)
        const R = Dawn.data().cradle || {};
        if (R.enabled !== false && land.length) {
            const placedC = Dawn._seedCradle(world, land, R);
            if (placedC.length) {
                let bestC = null;
                for (const t of placedC) {
                    const reach = Dawn._landReach(world, t, 40);
                    if (!bestC || reach > bestC.reach) bestC = { t, reach };
                }
                world.playerStart = { q: bestC.t.q, r: bestC.t.r };
                const L = Dawn.data().lines || {};
                if (L.cradle && Array.isArray(world.events)) world.events.push({ text: `🔥 ${L.cradle}`, type: 'growth' });
                return placedC.length;
            }
        }

        const count = Utils.clamp(Math.round(land.length / _num(C.perLandHexes, 90)), _num(C.min, 6), _num(C.max, 40));

        const placed = [];
        const good = land.filter(t => Dawn.siteScore(world, t) >= 2);
        const pool = good.length >= count ? good : land;
        for (let i = 0; i < count * 30 && placed.length < count && pool.length; i++) {
            const t = pool[Utils.randInt(0, pool.length - 1)];
            if (placed.some(p => Hex.wrappingOffsetDistance(p.q, p.r, t.q, t.r, world.width) < 5)) continue;
            placed.push(t);
            world.units.push(Dawn.makeClan(world, t.q, t.r, null));
        }

        // The player begins beside a clan on the largest-looking landmass
        let best = null;
        for (const t of placed) {
            const reach = Dawn._landReach(world, t, 40);
            if (!best || reach > best.reach) best = { t, reach };
        }
        if (best) world.playerStart = { q: best.t.q, r: best.t.r };
        return placed.length;
    },

    /**
     * The cradle of the peoples: the most fertile country of the largest
     * landmass (siteScore summed over cradle.radius, from cradle.samples
     * hexes tried), and its first few clans together there. Sets
     * world.dawn.cradle. -> the tiles the clans were placed on.
     */
    _seedCradle(world, land, R) {
        const sizes = new Map();
        for (const t of land) sizes.set(t.regionId, (sizes.get(t.regionId) || 0) + 1);
        let region = null, most = -1;
        for (const [id, n] of sizes) if (n > most) { most = n; region = id; }
        const mine = land.filter(t => t.regionId === region);
        const good = mine.filter(t => Dawn.siteScore(world, t) >= 2);
        const pool = good.length ? good : mine;
        const radius = Math.max(2, _num(R.radius, 6));
        const tries = Math.min(pool.length, Math.max(1, _num(R.samples, 240)));
        let heart = null;
        for (let i = 0; i < tries; i++) {
            const t = pool[Utils.randInt(0, pool.length - 1)];
            let v = 0;
            for (const h of Hex.hexesInRange(t.q, t.r, radius)) {
                const ht = Dawn._tile(world, h.q, h.r);
                if (ht && ht.regionId === region) v += Dawn.siteScore(world, ht);
            }
            if (!heart || v > heart.v) heart = { t, v };
        }
        if (!heart) return [];
        world.dawn.cradle = { q: heart.t.q, r: heart.t.r, region };

        const count = Utils.clamp(Math.round(land.length / _num(R.perLandHexes, 450)), _num(R.min, 5), _num(R.max, 10));
        const near = [];
        for (const h of Hex.hexesInRange(heart.t.q, heart.t.r, radius)) {
            const t = Dawn._tile(world, h.q, h.r);
            if (t && t.regionId === region && t.terrain.passable && !UNSETTLEABLE.has(t.terrain.id)) near.push(t);
        }
        const nearGood = near.filter(t => Dawn.siteScore(world, t) >= 2);
        const spot = nearGood.length >= count ? nearGood : near;
        const spacing = Math.max(0, _num(R.spacing, 2));
        const placed = [];
        for (let i = 0; i < count * 40 && placed.length < count && spot.length; i++) {
            const t = spot[Utils.randInt(0, spot.length - 1)];
            if (placed.some(p => Hex.wrappingOffsetDistance(p.q, p.r, t.q, t.r, world.width) < spacing)) continue;
            placed.push(t);
            world.units.push(Dawn.makeClan(world, t.q, t.r, null));
        }
        return placed;
    },

    /** A new wandering clan at (q, r) — of a culture, or the land's own */
    makeClan(world, q, r, culture) {
        const D = Dawn.data();
        const C = D.clans || {};
        const clan = new WorldUnit('clan', q, r);
        const names = D.clanNames && D.clanNames.length ? D.clanNames : ['Wolf'];
        const seq = world.dawn ? world.dawn.nameSeq++ : 0;
        const base = names[seq % names.length];
        const gen = Math.floor(seq / names.length);
        clan.clanName = gen ? `${base} ${['', 'Younger', 'Third', 'Fourth', 'Fifth'][Math.min(gen, 4)] || gen + 1}`.trim() : base;
        clan.name = `${clan.clanName} Clan`;
        clan.culture = culture || Dawn._cultureFor(Dawn._tile(world, q, r));
        clan.maxAge = 1e9; // a clan lasts until it settles
        const W = C.wanderDays || {};
        clan.wanderFor = Utils.randInt(_num(W.min, 25), _num(W.max, 110));
        clan.daysOut = 0;
        clan.targetQ = null;
        clan.targetR = null;
        // where its people came from (the cradle, or the village it budded from): settled far
        // from it, a clan takes up its new land's ways (foundVillage, data/dawn.json drift)
        clan.originQ = q;
        clan.originR = r;
        if (world.dawn) world.dawn.clansFormed++;
        return clan;
    },

    _landReach(world, from, cap) {
        const seen = new Set([`${from.q},${from.r}`]);
        const queue = [from];
        let count = 0;
        while (queue.length && count < cap) {
            const t = queue.shift();
            count++;
            for (const n of Dawn._near(world, t)) {
                const key = `${n.q},${n.r}`;
                if (seen.has(key) || !n.terrain.passable) continue;
                seen.add(key);
                queue.push(n);
            }
        }
        return count;
    },

    // ──────────── THE DAY ────────────

    /**
     * One day of the dawn: clans roam and settle (the player's own clan
     * keeps with them while they are near); every so often villages grow,
     * bud, rise, gather. `player` is passed by the world tick (may be null).
     */
    processDay(world, player = null) {
        // The dawn over, the empty lands across the sea are still being reached (_afterDawn)
        if (world && world.dawn && world.dawn.over) { Dawn._afterDawn(world); return; }
        if (!Dawn.isActive(world)) return;
        const D = Dawn.data();
        const st = world.dawn;

        for (const clan of world.units) {
            if (clan.type !== 'clan' || clan.destroyed) continue;
            if (clan.kinOfPlayer && player && Dawn._followPlayer(world, clan, player)) continue;
            Dawn._clanDay(world, clan);
        }

        const day = world.day || 0;
        if (day % 30 === 0) Dawn._grow(world);
        if (!st.realmsDone && day % _num((D.budding || {}).everyDays, 30) === 0) Dawn._bud(world);
        if (st.cradle && day % _num((D.sea || {}).everyDays, 120) === 60) Dawn._crossSea(world);
        if (day % 30 === 15) Dawn._raiseTowns(world);
        // (past the realms asked for, only a land with no realm yet may raise one: _gatherRealms)
        if (day % _num((D.chiefdom || {}).everyDays, 60) === 0) Dawn._gatherRealms(world);

        if (st.realmsDone && !world.units.some(u => u.type === 'clan' && !u.destroyed)) {
            st.over = true;
            st.overYear = world.year;
        }
    },

    /**
     * After the dawn (a world begun from a cradle): until every sizeable land
     * (sea.minLandmass hexes or more) has people, or sea.untilYears have
     * passed, families still cross the sea, the clans that landed still
     * wander and settle, their villages still become towns, and a land
     * with no realm yet still raises its own. Then st.seaDone.
     */
    _afterDawn(world) {
        const st = world.dawn;
        if (!st.cradle || st.seaDone) return;
        const D = Dawn.data();
        const S = D.sea || {};
        for (const clan of world.units) {
            if (clan.type === 'clan' && !clan.destroyed) Dawn._clanDay(world, clan);
        }
        const day = world.day || 0;
        const every = _num(S.everyDays, 120);
        if (day % every === 60) Dawn._crossSea(world);
        if (day % every === 15) Dawn._raiseTowns(world);
        if (day % _num((D.chiefdom || {}).everyDays, 60) === 0) Dawn._gatherRealms(world);
        if (day % every === 0) {
            const years = _num(world.year, 0) - _num(st.startYear, 0);
            if (years >= _num(S.untilYears, 500) || !Dawn.emptyLands(world).length) st.seaDone = true;
        }
    },

    /** Landmasses of sea.minLandmass hexes or more with no one on them yet: [regionId] */
    emptyLands(world) {
        const min = _num((Dawn.data().sea || {}).minLandmass, 30);
        const size = new Map();
        for (const row of world.tiles) for (const t of row) if (t.terrain.passable) size.set(t.regionId, (size.get(t.regionId) || 0) + 1);
        const peopled = new Set();
        for (const s of world.getAllSettlements()) {
            const t = Dawn._tile(world, s.q, s.r);
            if (t) peopled.add(t.regionId);
        }
        for (const u of world.units) {
            if (u.type !== 'clan' || u.destroyed) continue;
            const t = Dawn._tile(world, u.q, u.r);
            if (t) peopled.add(t.regionId);
        }
        return [...size].filter(([id, n]) => n >= min && !peopled.has(id)).map(([id]) => id);
    },

    /** The player's clan, if it still wanders (null once it has settled or is gone) */
    kinClan(world, player) {
        if (!world || !player || !player.dawnClan) return null;
        return world.units.find(u => u.type === 'clan' && !u.destroyed && u.id === player.dawnClan) || null;
    },

    /**
     * The player's clan keeps with them while they are within followRange:
     * it walks up to two hexes a day toward them and doesn't settle without
     * them (they choose where: Dawn.settleWithPlayer). Too far off — gone
     * riding or sailing — and it goes its own way (and may settle). → true when it followed.
     */
    _followPlayer(world, clan, player) {
        const C = Dawn.data().clans || {};
        const range = _num(C.followRange, 6);
        const d = Hex.wrappingOffsetDistance(clan.q, clan.r, player.q, player.r, world.width);
        if (d > range) return false;
        const pt = Dawn._tile(world, player.q, player.r);
        const ct = Dawn._tile(world, clan.q, clan.r);
        if (!pt || !ct || !pt.terrain.passable || pt.regionId !== ct.regionId) return false;
        clan.daysOut = (clan.daysOut || 0) + 1;
        for (let i = 0; i < 2 && (clan.q !== player.q || clan.r !== player.r); i++) {
            const cur = Dawn._tile(world, clan.q, clan.r);
            let step = null;
            let best = Hex.wrappingOffsetDistance(clan.q, clan.r, player.q, player.r, world.width);
            for (const n of Dawn._near(world, cur)) {
                if (!n.terrain.passable) continue;
                const nd = Hex.wrappingOffsetDistance(n.q, n.r, player.q, player.r, world.width);
                if (nd < best) { step = n; best = nd; }
            }
            if (!step) break;
            clan.q = step.q;
            clan.r = step.r;
        }
        clan.targetQ = player.q;
        clan.targetR = player.r;
        return true;
    },

    /**
     * "Keep in step" (player.dawnInStep): the clan walks with the player hex
     * for hex instead of trailing behind at two hexes a day. Called after each
     * of the player's steps (player/core/movement.js). It follows while it was
     * beside the player (on the hex they left, or one by it) and the new hex is
     * one it can walk to: the same land, passable, not aboard a ship. Where it
     * can't, it waits, and falls in again when the player is back beside it
     * (or catches up in the day's walk, _followPlayer). → true when it moved.
     */
    keepStep(world, player) {
        if (!player || !player.dawnInStep || player.boardedShip) return false;
        const clan = Dawn.kinClan(world, player);
        if (!clan) return false;
        const fromQ = Number.isFinite(player.prevQ) ? player.prevQ : player.q;
        const fromR = Number.isFinite(player.prevR) ? player.prevR : player.r;
        const near = Hex.wrappingOffsetDistance(clan.q, clan.r, fromQ, fromR, world.width) <= 1
            || Hex.wrappingOffsetDistance(clan.q, clan.r, player.q, player.r, world.width) <= 1;
        if (!near) return false;
        const pt = Dawn._tile(world, player.q, player.r);
        const ct = Dawn._tile(world, clan.q, clan.r);
        if (!pt || !ct || !pt.terrain || !pt.terrain.passable || pt.regionId !== ct.regionId) return false;
        clan.q = player.q;
        clan.r = player.r;
        clan.targetQ = player.q;
        clan.targetR = player.r;
        return true;
    },

    /**
     * The player's clan makes camp for good where the player stands: a
     * village, their home. → { success, settlement } or { success: false, reason }.
     */
    settleWithPlayer(world, player) {
        const clan = Dawn.kinClan(world, player);
        if (!clan) return { success: false, reason: 'Your clan is not with you.' };
        if (Hex.wrappingOffsetDistance(clan.q, clan.r, player.q, player.r, world.width) > 1) {
            return { success: false, reason: 'Your clan is not here yet — wait for them to catch up.' };
        }
        const tile = Dawn._tile(world, player.q, player.r);
        if (!tile || !tile.terrain.passable || UNSETTLEABLE.has(tile.terrain.id)) return { success: false, reason: 'No one could live here.' };
        if (tile.settlement || tile.improvement) return { success: false, reason: 'This ground is already taken.' };
        if (!Dawn.canSettle(world, tile)) return { success: false, reason: 'Another village stands too near. Find open land farther off.' };
        clan.q = tile.q;
        clan.r = tile.r;
        const settlement = Dawn.foundVillage(world, clan, tile);
        return { success: true, settlement, score: Dawn.siteScore(world, tile) };
    },

    _clanDay(world, clan) {
        const C = Dawn.data().clans || {};
        clan.daysOut = (clan.daysOut || 0) + 1;
        const here = Dawn._tile(world, clan.q, clan.r);
        const score = Dawn.siteScore(world, here);
        const minScore = _num(C.minSiteScore, 4);
        const ready = clan.daysOut >= (clan.wanderFor || 60);
        const desperate = clan.daysOut >= _num(C.giveUpDays, 400);
        // Since terrainGen 16 a clan also weighs where a town would grow (world/townSiting.js,
        // read as the land is now) and stays only where it would (a desperate clan takes any ground)
        const sited = TownSiting.forWorld(world);
        const SF = sited ? TownSiting.founded('dawn') : {};
        const siteW = _num(SF.weight, 0.5);
        const goodHere = !sited || sited.live(here.q, here.r, 'village') >= _num(SF.minLive, 2);
        if ((ready && score >= minScore && goodHere) || (desperate && score >= 1)) {
            if (Dawn.canSettle(world, here)) {
                Dawn.foundVillage(world, clan, here);
                return;
            }
        }

        // Where to go: the best ground in sight (a little chance in the choice)
        const atTarget = clan.targetQ == null || (clan.q === clan.targetQ && clan.r === clan.targetR);
        if (atTarget || clan.daysOut % 20 === 0) {
            const radius = _num(C.scanRadius, 4);
            let best = null;
            for (const h of Hex.hexesInRange(clan.q, clan.r, radius)) {
                const t = Dawn._tile(world, h.q, h.r);
                if (!t || t === here || !t.terrain.passable || t.regionId !== here.regionId) continue;
                if (!Dawn.canSettle(world, t)) continue;
                let v = Dawn.siteScore(world, t) + Utils.random() * 2;
                if (sited) v += siteW * Math.max(-10, sited.live(t.q, t.r, 'village'));
                if (!best || v > best.v) best = { t, v };
            }
            if (best) { clan.targetQ = best.t.q; clan.targetR = best.t.r; }
            else {
                // Nowhere good in sight: drift outward, away from the cradle and the crowded
                // country, to where the land is still free (at random in a world with no cradle)
                const opts = Dawn._near(world, here).filter(t => t.terrain.passable);
                const cr = world.dawn && world.dawn.cradle;
                let n = null;
                if (cr && opts.length) {
                    let bestV = -Infinity;
                    for (const t of opts) {
                        const v = Hex.wrappingOffsetDistance(t.q, t.r, cr.q, cr.r, world.width) + Utils.random() * 1.5;
                        if (v > bestV) { bestV = v; n = t; }
                    }
                } else n = Utils.randPick(opts);
                if (n) { clan.targetQ = n.q; clan.targetR = n.r; }
            }
        }

        for (let i = 0; i < _num(C.stepsPerDay, 1); i++) {
            if (clan.targetQ == null || (clan.q === clan.targetQ && clan.r === clan.targetR)) break;
            const cur = Dawn._tile(world, clan.q, clan.r);
            let step = null;
            let stepD = Hex.wrappingOffsetDistance(clan.q, clan.r, clan.targetQ, clan.targetR, world.width);
            for (const n of Dawn._near(world, cur)) {
                if (!n.terrain.passable) continue;
                const d = Hex.wrappingOffsetDistance(n.q, n.r, clan.targetQ, clan.targetR, world.width);
                if (d < stepD) { step = n; stepD = d; }
            }
            if (!step) { clan.targetQ = null; clan.targetR = null; break; }
            clan.q = step.q;
            clan.r = step.r;
        }
    },

    /** A clan stays: a village, and a path to the nearest neighbour */
    foundVillage(world, clan, tile) {
        const D = Dawn.data();
        const V = D.village || {};
        const L = D.lines || {};
        const P = V.population || {};
        // Far from where its people came from, or over the sea: the ways of the new land (data/dawn.json drift)
        const far = _num((D.drift || {}).distance, 10);
        if (clan.crossedSea || (Number.isFinite(clan.originQ) && Number.isFinite(clan.originR)
            && Hex.wrappingOffsetDistance(clan.originQ, clan.originR, tile.q, tile.r, world.width) >= far)) {
            clan.culture = Dawn._cultureFor(tile);
        }
        const name = Kingdom.generateCityName(clan.culture || 'Woodland', world);
        tile.settlement = {
            type: 'village',
            name,
            // (a clan budded off a village is its people, every head of them come from there; the first
            // peoples of the dawn, out of the cradle, are as many as the land's first villages hold)
            population: clan.budOf && _num(clan.population) > 0 ? Math.round(clan.population)
                : Utils.randInt(_num(P.min, 60), _num(P.max, 150)) + Math.round((clan.population || 0) / 2),
            level: 0,
            kingdom: tile.kingdom || null,
            founded: world.year,
            culture: clan.culture || null,
            dawnBorn: true,
            foundedBy: clan.name,
            // (a camp while the world is in its dawn: Dawn.syncCamps)
            campEra: _num(world.year, 0) < Dawn.dawnYear(),
        };
        // The named households who came with the clan off their old village's roster (systems/founding.js
        // nameBudSettlers): the new village's roster is made of them when first reckoned (Townsfolk.seed / attach)
        if (clan.folk && Array.isArray(clan.folk.ids) && clan.folk.ids.length) {
            tile.settlement.settlers = { q: clan.folk.q, r: clan.folk.r, ids: clan.folk.ids.slice(), key: clan.folk.key || null, d: world.day || 0, from: clan.homeName || null };
        } else if (clan.budOf && clan.homeName) {
            // (its mother village kept no roster: its people are named when its own roster is first
            // reckoned, those old enough marked as come from there — systems/townsfolk.js _create)
            tile.settlement.settledFrom = { q: clan.budOf.q, r: clan.budOf.r, name: clan.homeName, d: world.day || 0, n: Math.round(_num(clan.population)) };
        }
        Economy.initSettlement(tile.settlement, { fresh: true });
        // (a village that barters from its first day: world/barter.js)
        if (Barter.active(world, tile.settlement)) tile.settlement.inKind = true;
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();
        clan.destroyed = true;
        world.dawn.villagesFounded++;
        // The player's own people: their home now (player/dawnBirth.js moves the family in)
        if (clan.kinOfPlayer) {
            tile.settlement.playerKin = true;
            world.dawn.kinHome = { q: tile.q, r: tile.r, name, day: world.day, clanId: clan.id };
        }

        const near = Dawn._near(world, tile);
        const where = tile.hasRiver || near.some(n => n.hasRiver) ? L.whereRiver
            : near.some(n => n.terrain.id === 'lake') ? L.whereLake
                : near.some(n => WATER.has(n.terrain.id)) ? L.whereCoast : L.whereLand;
        world.events.push({ text: `🔥 ${_fill(L.settle, { clan: clan.clanName || clan.name, where: where || '', name })}`, type: 'growth' });

        // A trodden path to the nearest village on the same land
        let nearest = null;
        for (const s of world.getAllSettlements()) {
            if (s.q === tile.q && s.r === tile.r) continue;
            const st = Dawn._tile(world, s.q, s.r);
            if (!st || st.regionId !== tile.regionId) continue;
            const d = Hex.wrappingOffsetDistance(tile.q, tile.r, s.q, s.r, world.width);
            if (d <= _num(V.pathRange, 9) && (!nearest || d < nearest.d)) nearest = { s, d };
        }
        if (nearest && typeof world.findRoadPath === 'function') {
            const path = world.findRoadPath(tile.q, tile.r, nearest.s.q, nearest.s.r);
            if (path) {
                world.layRoad(path);
                for (const step of path) {
                    const t = Dawn._tile(world, step.q, step.r);
                    if (t && t.hasRoad) world.dawn.paths[`${t.q},${t.r}`] = t.roadLinks || 0;
                }
                world.events.push({ text: `🥾 ${_fill(L.path, { a: name, b: nearest.s.name })}`, type: 'growth' });
            }
        }
        return tile.settlement;
    },

    /** The young world's villages fill fast: a frontier bonus on top of their food-fed growth */
    _grow(world) {
        // (checked every 30 days — a season: a year is four seasons of 30 days)
        const rate = _num((Dawn.data().village || {}).growthPerSeason, 0.06);
        for (const s of world.getAllSettlements()) {
            const live = Dawn._tile(world, s.q, s.r).settlement;
            if (!live || !live.dawnBorn) continue;
            // ...tapering as the place nears what its kind of settlement can feed
            // (Economy.FOOD.capacity), so the frontier bonus can't compound forever
            const cap = _num((Economy.FOOD && Economy.FOOD.capacity || {})[live.type], 1500);
            const taper = Math.max(0, 1 - live.population / cap);
            if (taper <= 0) continue;
            live.population = Math.round(live.population * (1 + rate * taper * (0.5 + Utils.random())));
        }
    },

    /**
     * How many of a village's people go out as a new clan (data/dawn.json budding
     * share of its people, at least clanSize, never more than half): every one of
     * them leaves its head count, and the village they found is that many.
     */
    budSize(live) {
        const B = Dawn.data().budding || {};
        const pop = Math.max(0, Math.round(_num(live && live.population)));
        const want = Math.max(_num(B.clanSize, 40), Math.round(pop * _num(B.share, 0.25)));
        return Math.max(0, Math.min(want, Math.floor(pop / 2)));
    },

    /** Crowded villages send families out as a new clan, while there's land to take */
    _bud(world) {
        const B = Dawn.data().budding || {};
        const L = Dawn.data().lines || {};
        const settlements = world.getAllSettlements();
        let land = 0;
        for (const row of world.tiles) for (const t of row) if (t.terrain.passable) land++;
        const cap = Math.max(4, Math.round(land / _num(B.settlementsPerLandHexes, 40)));
        let total = settlements.length + world.units.filter(u => u.type === 'clan' && !u.destroyed).length;
        for (const s of settlements) {
            if (total >= cap) break;
            const live = Dawn._tile(world, s.q, s.r).settlement;
            if (!live || live.population < _num(B.minPopulation, 220)) continue;
            if (Utils.random() >= _num(B.chance, 0.25)) continue;
            const size = Dawn.budSize(live);
            live.population -= size;
            const clan = Dawn.makeClan(world, s.q, s.r, live.culture || null);
            clan.population = size;
            clan.homeName = live.name;
            // (its families are the village's own: named off its roster, if it keeps one — systems/founding.js nameBudSettlers)
            clan.budOf = { q: s.q, r: s.r };
            world.units.push(clan);
            total++;
            world.events.push({ text: `🔥 ${_fill(L.bud, { name: live.name, clan: clan.clanName })}`, type: 'growth' });
        }
    },

    /**
     * Over the water: a village by the sea sends families in boats to the
     * best open shore of another landmass within reach, the reach growing
     * with the years since the world began (data/dawn.json sea). So the
     * near lands are peopled first and the far ones last.
     */
    _crossSea(world) {
        const S = Dawn.data().sea || {};
        const L = Dawn.data().lines || {};
        const st = world.dawn;
        const years = _num(world.year, 0) - _num(st.startYear, _num(world.year, 0));
        const from = _num(S.fromYears, 25);
        if (years < from) return 0;
        const reach = Math.min(_num(S.maxReach, 22), _num(S.reach, 3) + Math.floor((years - from) / Math.max(1, _num(S.yearsPerHex, 20))));
        const isSea = (n) => n.terrain && WATER.has(n.terrain.id) && n.terrain.id !== 'lake';
        const sited = TownSiting.forWorld(world);
        const seaW = sited ? _num(TownSiting.founded('dawn').seaWeight, 0.25) : 0;
        const shores = [];
        const landBy = new Map();
        for (const row of world.tiles) {
            for (const t of row) {
                if (!t.terrain.passable) continue;
                landBy.set(t.regionId, (landBy.get(t.regionId) || 0) + 1);
                if (UNSETTLEABLE.has(t.terrain.id) || t.settlement || t.improvement) continue;
                if (Dawn._near(world, t).some(isSea) && Dawn.siteScore(world, t) >= 2) shores.push(t);
            }
        }
        if (!shores.length) return 0;
        const settlements = world.getAllSettlements();
        const peopled = new Map();
        const count = (q, r) => {
            const t = Dawn._tile(world, q, r);
            if (t) peopled.set(t.regionId, (peopled.get(t.regionId) || 0) + 1);
        };
        for (const s of settlements) count(s.q, s.r);
        for (const u of world.units) if (u.type === 'clan' && !u.destroyed) count(u.q, u.r);
        let crossed = 0;
        for (const s of settlements) {
            if (crossed >= _num(S.perCheck, 2)) break;
            const home = Dawn._tile(world, s.q, s.r);
            const live = home && home.settlement;
            if (!live || live.population < _num(S.minPopulation, 220)) continue;
            if (!Dawn._near(world, home).some(isSea)) continue;
            if (Utils.random() >= _num(S.chance, 0.2)) continue;
            // (only to a land emptier than their own: people leave where it is crowded)
            const homeDensity = (peopled.get(home.regionId) || 0) / Math.max(1, landBy.get(home.regionId) || 1);
            let best = null;
            for (const t of shores) {
                if (t.regionId === home.regionId) continue;
                const d = Hex.wrappingOffsetDistance(home.q, home.r, t.q, t.r, world.width);
                if (d > reach || !Dawn.canSettle(world, t)) continue;
                const density = (peopled.get(t.regionId) || 0) / Math.max(1, landBy.get(t.regionId) || 1);
                if (density >= homeDensity) continue;
                let v = -d - density * _num(S.densityWeight, 400) + Dawn.siteScore(world, t) * 0.5 + Utils.random();
                // (since terrainGen 16: + where a town would grow, world/townSiting.js)
                if (sited) v += seaW * Math.max(-10, sited.live(t.q, t.r, 'village'));
                if (!best || v > best.v) best = { t, v };
            }
            if (!best) continue;
            const size = Dawn.budSize(live);
            live.population -= size;
            const clan = Dawn.makeClan(world, best.t.q, best.t.r, live.culture || null);
            clan.population = size;
            clan.homeName = live.name;
            clan.budOf = { q: s.q, r: s.r };
            clan.crossedSea = true;
            world.units.push(clan);
            count(best.t.q, best.t.r);
            crossed++;
            st.seaCrossings = (st.seaCrossings || 0) + 1;
            if (L.sea) world.events.push({ text: `⛵ ${_fill(L.sea, { name: live.name, clan: clan.clanName })}`, type: 'growth' });
        }
        return crossed;
    },

    /** Big, old villages become towns */
    _raiseTowns(world) {
        const T = Dawn.data().town || {};
        const L = Dawn.data().lines || {};
        for (const s of world.getAllSettlements()) {
            const live = Dawn._tile(world, s.q, s.r).settlement;
            if (!live || live.type !== 'village' || !live.dawnBorn) continue;
            const age = (world.year || 0) - _num(live.founded, world.year);
            if (live.population < _num(T.population, 600) || age < _num(T.minAgeYears, 4)) continue;
            live.type = 'town';
            live.level = Math.max(1, live.level || 0);
            world.dawn.townsRisen++;
            world.events.push({ text: `🏘️ ${_fill(L.town, { name: live.name })}`, type: 'growth' });
        }
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();
    },

    /** A town with free villages about it gathers them into a chiefdom: a new realm */
    _gatherRealms(world) {
        const K = Dawn.data().chiefdom || {};
        const st = world.dawn;
        const radius = _num(K.radius, 6);
        const settlements = world.getAllSettlements();
        // Past the realms asked for, a land with no realm on it (peopled over the sea) still raises its own
        let realmLands = null;
        if (st.realmsDone) {
            realmLands = new Set();
            for (const k of world.kingdoms) {
                if (!k || !k.isAlive || !k.capital) continue;
                const ct = Dawn._tile(world, k.capital.q, k.capital.r);
                if (ct) realmLands.add(ct.regionId);
            }
        }
        for (const s of settlements) {
            const tile = Dawn._tile(world, s.q, s.r);
            const town = tile.settlement;
            if (!town || town.type !== 'town' || town.kingdom || tile.kingdom) continue;
            if (realmLands && realmLands.has(tile.regionId)) continue;
            const age = (world.year || 0) - _num(town.founded, world.year);
            if (age < _num(K.minTownAgeYears, 6)) continue;
            const members = settlements.filter(o => {
                if (o.q === s.q && o.r === s.r) return false;
                const ot = Dawn._tile(world, o.q, o.r);
                return ot && ot.settlement && !ot.settlement.kingdom && !ot.kingdom && ot.regionId === tile.regionId
                    && Hex.wrappingOffsetDistance(s.q, s.r, o.q, o.r, world.width) <= radius;
            });
            // A town standing alone long enough becomes a realm of its own (a
            // city-state): towns spaced apart never gather two free villages, and
            // without this a young world can stall at one realm for good
            const need = age >= _num(K.loneTownAgeYears, Infinity) ? 0 : _num(K.minVillages, 2);
            if (members.length < need) continue;
            Dawn.foundRealm(world, { q: s.q, r: s.r }, members.map(m => ({ q: m.q, r: m.r })));
            if (realmLands) realmLands.add(tile.regionId);
        }
    },

    /** Raise a realm seated at `seat`, holding the settlements at `members` */
    foundRealm(world, seat, members) {
        const K = Dawn.data().chiefdom || {};
        const L = Dawn.data().lines || {};
        const st = world.dawn;
        const seatTile = Dawn._tile(world, seat.q, seat.r);
        const town = seatTile.settlement;
        const culture = town.culture || Dawn._cultureFor(seatTile);
        const ids = new Set(world.kingdoms.map(k => k.id));
        let n = st.realmsBorn + 1;
        while (ids.has(`dawn_realm_${n}`)) n++;
        const id = `dawn_realm_${n}`;
        const used = new Set(world.kingdoms.map(k => String(k.color || '').toLowerCase()));
        const palette = K.colors && K.colors.length ? K.colors : ['#a0522d'];
        const color = palette.find(c => !used.has(c.toLowerCase())) || `#${Utils.randInt(0x202020, 0xd0d0d0).toString(16).padStart(6, '0')}`;
        const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
        const names = K.names && K.names.length ? K.names : ['Chiefdom of'];
        const traits = K.traits && K.traits.length ? K.traits : [['peaceful', 'orderly']];

        const kingdom = Kingdom.create({
            id,
            name: `${Utils.randPick(names)} ${town.name}`,
            ruler: Kingdom.generateRulerName(culture),
            color,
            colorLight: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.2)`,
            culture,
            description: 'A realm risen from the first villages of a young world.',
            preferredTerrain: ['plains', 'grassland', 'woodland', 'hills'],
            traits: [...Utils.randPick(traits)],
        });
        kingdom.foundedDay = world.day;
        kingdom.dawnBorn = true;
        kingdom.capital = { q: seat.q, r: seat.r };
        kingdom.colonization = { policy: 'coexistence', colonies: [], pioneersActive: 0 };
        kingdom.truces = {};
        kingdom.warState = {};
        kingdom.stability = 55;
        // A new chiefdom's chests hold no coin struck from nothing: only what its people pay it
        kingdom.treasury = 0;
        if (kingdom.royalBank) kingdom.royalBank.treasury = 0;
        // A chiefdom whose seat barters keeps no coin in its chests (world/barter.js)
        if (Barter.active(world, town)) Barter.coinlessRealm(kingdom);
        // Its shipwrights know nothing yet: the years teach them (world/shipcraft.js)
        Shipcraft.beginRealm(kingdom);

        const claim = (t) => {
            if (!t || !t.terrain.passable || t.kingdom) return;
            if (t.settlement && t.settlement.kingdom && t.settlement.kingdom !== id) return;
            t.kingdom = id;
            kingdom.territory.push({ q: t.q, r: t.r });
        };
        for (const m of [seat, ...members]) {
            const t = Dawn._tile(world, m.q, m.r);
            if (!t || !t.settlement) continue;
            t.settlement.kingdom = id;
            claim(t);
            for (const nt of Dawn._near(world, t)) if (!nt.settlement) claim(nt);
        }
        town.type = 'capital';
        town.level = Math.max(2, town.level || 0);

        for (const other of world.kingdoms) {
            if (!other || !other.relations) continue;
            const rel = Utils.randInt(-20, 30);
            other.relations[id] = rel;
            kingdom.relations[other.id] = rel;
        }
        Kingdom.initializeKingdomStats(kingdom, world.tiles, world.width, world.height);
        kingdom.lord = NPCLords.generateLord(kingdom);
        if (Characters && typeof Characters.generateRoyalFamily === 'function') {
            kingdom.characterData = Characters.generateRoyalFamily(kingdom, world);
            Characters.syncRulerName(kingdom);
        }
        world.kingdoms.push(kingdom);
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();

        st.realmsBorn++;
        if (world.kingdoms.filter(k => k.isAlive).length >= st.realmTarget) st.realmsDone = true;
        world.events.push({ text: `👑 ${_fill(L.chiefdom, { ruler: kingdom.ruler, name: town.name, realm: kingdom.name })}`, type: 'political' });
        return kingdom;
    },

    /** The age the world is in, for the calendar and the chronicle */
    eraName(world) {
        if (!world || !world.dawn) return null;
        if (!world.dawn.over && world.dawn.realmsBorn === 0) return 'the Dawn Age';
        if (!world.dawn.over) return 'the Age of Founding';
        return null;
    },

    // ──────────── SAVE ────────────

    serialize(world) {
        return world && world.dawn ? JSON.parse(JSON.stringify(world.dawn)) : null;
    },

    /** Put the dawn's state back, and the paths it laid (the seed doesn't know them) */
    restore(data, world) {
        if (!data || !world) return;
        world.dawn = data;
        for (const [key, links] of Object.entries(data.paths || {})) {
            const [q, r] = key.split(',').map(Number);
            const t = Dawn._tile(world, q, r);
            if (!t) continue;
            t.hasRoad = true;
            t.roadLinks = (t.roadLinks || 0) | links;
        }
    },
};

