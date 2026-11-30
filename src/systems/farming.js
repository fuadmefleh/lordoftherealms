// ============================================
// FARMING — the depth under the player's fields
// ============================================
// systems/crops.js grows the crops; this is what lies under and around them
// (data/farming.json; the crops themselves are data/crops.json):
//
//   soil      every tilled patch keeps a fertility (player.farmSoil) that the
//             terrain sets and harvests draw down; legumes and clover give it
//             back, idle ground rests up, manure/marl/ash mend it. A yield is
//             scaled by it. Rotation: the family last grown, and the one before
//   climate   a crop's terrain and temperature suit the hex (crops.json terr,
//             temp) — grain in a desert yields little, rice wants a marsh
//   pests     birds, mildew, weevils, voles: a daily chance per hex, worse on a
//             one-crop field, kept off by a scarecrow's guard or wood ash
//   tools     plough, harrow, scythe, sickle, flail: faster work, they wear out
//   hands     real townspeople hired for a daily wage out of the purse into
//             their own; they water the dry patches and bring the ripe ones into
//             the farm store. Labour peaks: ripe cereal sheds if left standing
//   store     a barn per hex: capacity, spoilage by keep class, rats
//   seed      part of a harvest becomes next year's seed; the strain wears out
//   tithe     on town land that isn't yours, a church tithe (an estate held by
//             another, its rent in kind), paid in goods into the town's stock
//   ledger    yields per field and year, and the almanac
//   estates   the same hazards cut the tenants' farms (estateFactor)
//
// State on the player (all saved, systems/saveLoad.js): farmSoil, farmTools,
// farmHands, farmStores, seedLots, farmLedger, farmTithe.
// Rolls are hashes of (hex, day, kind): no RNG stream is drawn, so a season of
// fields never disturbs the game's dice. Coin and goods only move.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { PlayerInventory } from '../core/inventory.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Estates } from '../world/estates.js';
import { Townsfolk } from './townsfolk.js';

const DEF = {
    soil: { start: 1, min: 0.2, max: 1.3, fallowGain: 0.004, yieldBase: 0.4, yieldSlope: 0.6, sameFamily: 0.85, twoSame: 0.75, freshFamily: 1.04, legumeAfter: 1.06, terrain: {}, noGrow: 0.3 },
    amend: {},
    hazards: { dmgCap: 0.85 },
    pests: { sameFamilyMult: 1.6, wardMult: 0.2, catMult: 0.5 },
    tools: { draught: ['ox', 'oxen', 'horse'] },
    labour: { handCells: 10, wage: 1.5, maxHands: 4, shedPerDay: 0.04, threshMinutes: 1.2, shedAfter: 2 },
    store: { capacity: 30, perFarm: 50, spoil: {}, ratsExtra: 0.01, catMult: 0.3 },
    seed: { share: 0.25, generation: 0.97, floor: 0.6, freshQuality: 1, minYield: 4 },
    tithe: { church: 0.1, rent: 0.12 },
    estate: { exposure: {}, scale: 0.45, floor: 0.4, samples: 6 },
    ledgerYears: 6,
    mill: { toll: 0.1 },
};

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _r3 = (v) => Math.round(v * 1000) / 1000;
const DAYS_PER_YEAR = 120;
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

/** A repeatable 0..1 roll from a key: no RNG draw. */
function _roll(key) {
    return ((Utils.hashStr(String(key)) >>> 0) % 100000) / 100000;
}

export const Farming = {
    /** data/farming.json over the defaults. */
    config() {
        const src = (DataLoader._gamedata && DataLoader._gamedata.farming) || null;
        if (!src) return DEF;
        const out = { ...DEF, ...src };
        for (const k of Object.keys(DEF)) if (_obj(DEF[k])) out[k] = { ...DEF[k], ...(_obj(src[k]) || {}) };
        return out;
    },

    yearOf(day) { return Math.floor(Math.max(0, _num(day)) / DAYS_PER_YEAR); },
    seasonOfDay(day) { return SEASONS[Math.floor((Math.max(0, _num(day)) % DAYS_PER_YEAR) / 30) % 4]; },
    _cropData(id) {
        const c = DataLoader._gamedata && DataLoader._gamedata.crops && DataLoader._gamedata.crops.crops;
        return (c && c[id]) || null;
    },

    // ── Soil ──────────────────────────────────────────────

    _tile(world, wq, wr) {
        try { return world && typeof world.getTile === 'function' ? world.getTile(wq, wr) : null; } catch (e) { return null; }
    },

    /** A hex's terrain id, or null. */
    terrainOf(world, wq, wr) {
        const t = Farming._tile(world, wq, wr);
        return (t && t.terrain && t.terrain.id) || null;
    },

    /** The fertility a patch starts at on this hex's ground. */
    baseFert(world, wq, wr) {
        const tid = Farming.terrainOf(world, wq, wr);
        const S = Farming.config().soil;
        const v = tid != null ? S.terrain[tid] : null;
        return _clamp(_num(v, _num(S.start, 1)), _num(S.min, 0.2), _num(S.max, 1.3));
    },

    /** The soil record of a patch (made when `create`): { f, fam, fam2, idle, marl, ward }, or null. */
    soilRec(player, wq, wr, iq, ir, world = null, create = false) {
        if (!player) return null;
        if (!_obj(player.farmSoil)) { if (!create) return null; player.farmSoil = {}; }
        const hk = `${wq},${wr}`;
        let hex = player.farmSoil[hk];
        if (!hex) { if (!create) return null; hex = player.farmSoil[hk] = {}; }
        const ck = `${iq},${ir}`;
        let rec = hex[ck];
        if (!rec && create) rec = hex[ck] = { f: _r3(Farming.baseFert(world, wq, wr)), fam: null, fam2: null, idle: 0, marl: 0, ward: 0 };
        return rec || null;
    },

    /** A patch's fertility now. */
    fertility(player, world, wq, wr, iq, ir) {
        const rec = Farming.soilRec(player, wq, wr, iq, ir);
        return rec ? _num(rec.f, 1) : Farming.baseFert(world, wq, wr);
    },

    /** What a fertility does to a yield. */
    yieldMult(f) {
        const S = Farming.config().soil;
        return _clamp(_num(S.yieldBase, 0.4) + _num(S.yieldSlope, 0.6) * _num(f, 1), 0.3, 1.3);
    },

    /** How a crop suits this ground and climate: { mult, why }. 1 where nothing is known. */
    suit(world, wq, wr, crop) {
        if (!crop) return { mult: 1, why: null };
        let mult = 1, why = null;
        const t = Farming._tile(world, wq, wr);
        const tid = t && t.terrain && t.terrain.id;
        if (tid && _obj(crop.terr)) {
            const m = crop.terr[tid];
            mult *= m != null ? _num(m, 1) : 0.85;
        }
        if (t && typeof t.temperature === 'number' && Array.isArray(crop.temp)) {
            const [lo, hi] = crop.temp;
            const d = t.temperature < lo ? lo - t.temperature : t.temperature > hi ? t.temperature - hi : 0;
            if (d > 0) {
                mult *= Math.max(0.2, 1 - 2.2 * d);
                why = t.temperature < lo ? 'too cold' : 'too hot';
            }
        }
        return { mult: _r3(Math.min(1.25, mult)), why };
    },

    /**
     * What sowing this crop here does: rotation against the last two families
     * and the climate. → { rot, suit, family }
     */
    rotationFx(player, world, wq, wr, iq, ir, crop) {
        const S = Farming.config().soil;
        const rec = Farming.soilRec(player, wq, wr, iq, ir);
        const fam = crop && crop.family;
        let rot = 1;
        if (rec && fam && !crop.perennial) {
            if (rec.fam === fam && rec.fam2 === fam) rot = _num(S.twoSame, 0.75);
            else if (rec.fam === fam) rot = _num(S.sameFamily, 0.85);
            else if (rec.fam === 'legume' || rec.fam === 'fodder') rot = (fam === 'cereal' || fam === 'root' || fam === 'brassica') ? _num(S.legumeAfter, 1.06) : 1;
            else if (rec.fam && rec.fam2 !== fam) rot = _num(S.freshFamily, 1.04);
        }
        return { rot, suit: Farming.suit(world, wq, wr, crop).mult, family: fam || null };
    },

    /** A harvest draws the soil down (or, for legumes and clover, builds it up). */
    drawDown(player, world, wq, wr, iq, ir, crop) {
        const S = Farming.config().soil;
        const A = Farming.config().amend;
        const rec = Farming.soilRec(player, wq, wr, iq, ir, world, true);
        let d = _num(crop && crop.drain, 0.08);
        if (d > 0 && rec.marl > 0) { d *= _num((A.marl || {}).drainMult, 0.6); rec.marl -= 1; }
        rec.f = _r3(_clamp(_num(rec.f, 1) - d, _num(S.min, 0.2), _num(S.max, 1.3)));
        if (!(crop && crop.perennial)) { rec.fam2 = rec.fam; rec.fam = (crop && crop.family) || null; }
        rec.idle = 0;
        rec.ward = 0;
        return rec.f;
    },

    /** Idle ground rests: a little fertility a day, as far as the ceiling. */
    rest(player, wq, wr, iq, ir) {
        const rec = Farming.soilRec(player, wq, wr, iq, ir);
        if (!rec) return;
        const S = Farming.config().soil;
        rec.idle = _num(rec.idle) + 1;
        if (rec.f < 1.0) rec.f = _r3(Math.min(1.0, rec.f + _num(S.fallowGain, 0.004)));
    },

    /** Goods that mend a patch: [{ id, label, have }] the player carries. */
    amendments(player) {
        const A = Farming.config().amend;
        const inv = (player && player.inventory) || {};
        return Object.entries(A).map(([id, a]) => ({ id, label: a.label || id, have: _num(inv[id]), seconds: _num(a.seconds, 1.2), minutes: _num(a.minutes, 5) }));
    },

    /** Spread manure, marl or ash on a tilled patch (not a dead or ripe crop). { ok, reason, fert } */
    amend(player, world, wq, wr, iq, ir, kind, cell) {
        const A = Farming.config().amend[kind];
        if (!A) return { ok: false, reason: 'No such dressing.' };
        if (!cell) return { ok: false, reason: 'Till the ground first.' };
        if (cell.dead) return { ok: false, reason: 'Clear the dead plants first.' };
        if (!(_num(player.inventory && player.inventory[kind]) > 0)) return { ok: false, reason: `You have no ${kind.replace(/_/g, ' ')}.` };
        const rec = Farming.soilRec(player, wq, wr, iq, ir, world, true);
        const max = _num(Farming.config().soil.max, 1.3);
        if (rec.f >= max - 0.01 && !A.ward) return { ok: false, reason: 'The soil is as rich as it will get.' };
        player.inventory[kind] -= 1;
        if (player.inventory[kind] <= 0) delete player.inventory[kind];
        rec.f = _r3(Math.min(max, rec.f + _num(A.fert)));
        if (A.charges) rec.marl = _num(A.charges);
        if (A.ward) rec.ward = _num(A.ward);
        // (a crop already growing feels it at harvest)
        if (cell.crop) cell.fm = _r3(Farming.yieldMult(rec.f));
        return { ok: true, fert: rec.f };
    },

    // ── Hazards (calamities) ──────────────────────────────

    /**
     * What a day's hazards do to a field: [{ kind, sev, until }] (normalised) →
     * { dry: extra dry days to count, dmg: yield lost today, kill: reason|null, silt }.
     */
    hazardFx(hazards, crop, growthShare) {
        const H = Farming.config().hazards;
        const out = { dry: 0, dmg: 0, kill: null, silt: 0, kinds: [], drought: false };
        for (const h of hazards || []) {
            const spec = H[h.kind];
            if (!spec || !(h.sev > 0)) continue;
            out.kinds.push(h.kind);
            if (h.kind === 'drought' || h.kind === 'heatwave') { out.drought = true; out.dry = Math.max(out.dry, Math.ceil(h.sev * _num(spec.dryTolerance, 2))); }
            // (a flood drowns the young crop; a hard frost kills a tender one)
            if (spec.kills != null && h.sev >= spec.kills) {
                if (h.kind === 'flood' && growthShare < 0.6) out.kill = 'flooded';
                if ((h.kind === 'frost' || h.kind === 'blizzard') && crop && !crop.hardy) out.kill = 'frost';
                if (h.kind === 'wildfire') out.kill = 'burned';
                if (h.kind === 'landslide') out.kill = 'buried';
            }
            out.dmg += _num(spec.dmg) * h.sev;
            if (h.kind === 'flood') out.silt += _num(spec.silt) * h.sev;
        }
        return out;
    },

    /** Add damage to a cell (capped). */
    damage(cell, amount) {
        const cap = _num(Farming.config().hazards.dmgCap, 0.85);
        cell.dmg = _r3(_clamp(_num(cell.dmg) + amount, 0, cap));
    },

    // ── Pests ─────────────────────────────────────────────

    hasCat(player) {
        const st = player && _obj(player.animalCompanions);
        return !!(st && Array.isArray(st.list) && st.list.some(a => a && (a.species === 'cat' || a.sp === 'cat')));
    },

    /**
     * Pests of one hex today: each kind rolls (hash) against its chance, worse
     * on a one-crop field; a hit damages a share of the eligible patches.
     * `ctx`: { rained, guard(iq, ir) → 0..1 scarecrow guard }.
     * → { hits: [{ id, label, text, n }] }
     */
    pestDay(world, player, hk, plot, day, ctx, cropOf, total) {
        const P = Farming.config().pests;
        const out = [];
        const cells = Object.entries(plot.cells).filter(([, c]) => c && c.crop && !c.dead);
        if (!cells.length) return out;
        const same = cells.filter(([, c]) => { const k = cropOf(c.crop); return k && c.rot != null && c.rot < 1; }).length / cells.length;
        for (const [pid, spec] of Object.entries(P)) {
            if (!spec || typeof spec !== 'object' || spec.chance == null) continue;
            const elig = cells.filter(([, c]) => {
                const crop = cropOf(c.crop);
                if (!crop) return false;
                if (spec.families && !spec.families.includes(crop.family)) return false;
                const ripe = _num(c.growth) >= total(crop);
                if (spec.needs === 'sown') return ripe || _num(c.growth) < 4;
                if (spec.wetDays) return !ripe && ctx.rained && _num(c.wetDays) >= spec.wetDays && _num(c.dry) === 0;
                return !ripe;
            });
            if (!elig.length) continue;
            const chance = _num(spec.chance) * (1 + same * (_num(P.sameFamilyMult, 1.6) - 1));
            if (_roll(`${hk}|${day}|${pid}`) >= chance) continue;
            const [slo, shi] = spec.share || [0.3, 0.6];
            const [hlo, hhi] = spec.hit || [0.15, 0.3];
            const share = slo + (shi - slo) * _roll(`${hk}|${day}|${pid}|s`);
            const hit = hlo + (hhi - hlo) * _roll(`${hk}|${day}|${pid}|h`);
            let n = 0;
            for (const [ck, c] of elig) {
                if (_roll(`${hk}|${day}|${pid}|${ck}`) >= share) continue;
                let k = 1;
                const [iq, ir] = ck.split(',').map(Number);
                if (pid === 'birds' && ctx.guard) k *= 1 - Math.min(0.9, _num(ctx.guard(iq, ir)) * 3);
                const rec = Farming.soilRec(player, ...hk.split(',').map(Number), iq, ir);
                if (rec && rec.ward > 0) k *= _num(P.wardMult, 0.2);
                if (_roll(`${hk}|${day}|${pid}|${ck}|g`) >= k) continue;
                Farming.damage(c, hit * k);
                n++;
            }
            if (n) out.push({ id: pid, label: spec.label || pid, text: String(spec.text || pid).replace('%where%', ctx.where || 'fields'), n });
        }
        return out;
    },

    /** Ripe cereal left standing sheds its grain: the cost of a late harvest. */
    shed(cell, crop) {
        const L = Farming.config().labour;
        if (!crop || !(crop.family === 'cereal' || crop.family === 'buckwheat')) return;
        if (_num(cell.ripeDays) > _num(L.shedAfter, 2)) Farming.damage(cell, _num(L.shedPerDay, 0.04));
    },

    // ── Tools and draught ─────────────────────────────────

    /** Can the player's herd draw a plough at this hex? (a livestock herd with an ox or horse, grown and well) */
    draught(player, wq = null, wr = null) {
        const T = Farming.config().tools;
        const herds = player && _obj(player.livestock) && Array.isArray(player.livestock.herds) ? player.livestock.herds : [];
        for (const h of herds) {
            if (!h || !Array.isArray(h.animals)) continue;
            if (wq != null && h.place && h.place.q != null && (h.place.q !== wq || h.place.r !== wr)) continue;
            if (h.animals.some(a => a && T.draught.includes(a.sp) && !a.sick && _num(a.age) > 0 && !(a.young))) return true;
        }
        return false;
    },

    /** Work speed (a multiplier on minutes and seconds) from the tools carried: kind 'till' | 'sow' | 'harvest'. */
    workMult(player, kind, crop = null, wq = null, wr = null) {
        const T = Farming.config().tools;
        const inv = (player && player.inventory) || {};
        const has = (id) => _num(inv[id]) > 0;
        if (kind === 'till' && has('plough')) return Farming.draught(player, wq, wr) ? _num(T.plough.tillDraught, 0.45) : _num(T.plough.till, 0.75);
        if (kind === 'sow' && has('harrow')) return _num(T.harrow.sow, 0.75);
        if (kind === 'harvest') {
            const tool = (crop && crop.tool) || 'hand';
            if (tool === 'scythe' && has('scythe')) return _num(T.scythe.harvest, 0.55);
            if ((tool === 'scythe' || tool === 'sickle') && has('sickle')) return _num(T.sickle.harvest, 0.8);
        }
        return 1;
    },

    /** Which tool a piece of work wears. */
    toolFor(player, kind, crop = null) {
        const inv = (player && player.inventory) || {};
        const has = (id) => _num(inv[id]) > 0;
        if (kind === 'till') return has('plough') ? 'plough' : null;
        if (kind === 'sow') return has('harrow') ? 'harrow' : null;
        if (kind === 'harvest') {
            const tool = (crop && crop.tool) || 'hand';
            if (tool === 'scythe' && has('scythe')) return 'scythe';
            if ((tool === 'scythe' || tool === 'sickle') && has('sickle')) return 'sickle';
        }
        return null;
    },

    /** Wear a tool by `n` uses; broken, one is gone from the packs. → a message or null */
    wear(player, tool, n = 1) {
        const T = Farming.config().tools[tool];
        if (!T || !player) return null;
        if (!_obj(player.farmTools)) player.farmTools = {};
        player.farmTools[tool] = _num(player.farmTools[tool]) + n;
        if (player.farmTools[tool] < _num(T.uses, 100)) return null;
        player.farmTools[tool] = 0;
        if (_num(player.inventory && player.inventory[tool]) > 0) {
            player.inventory[tool] -= 1;
            if (player.inventory[tool] <= 0) delete player.inventory[tool];
            return `Your ${tool} is worn out and breaks.`;
        }
        return null;
    },

    /** Minutes to thresh `qty` of a cereal harvest (a flail halves it). */
    threshMinutes(player, crop, qty) {
        if (!crop || !(crop.family === 'cereal' || crop.family === 'buckwheat')) return 0;
        const L = Farming.config();
        const flail = _num(player && player.inventory && player.inventory.flail) > 0;
        return _num(qty) * _num(L.labour.threshMinutes, 1.2) * (flail ? _num(L.tools.flail.thresh, 0.5) : 1);
    },

    // ── Seed ──────────────────────────────────────────────

    /** The strain of the seed sown now (saved seed first). Call before the seed leaves the packs. → quality */
    drawSeed(player, crop) {
        const S = Farming.config().seed;
        const lots = _obj(player && player.seedLots);
        const lot = lots && lots[crop.id];
        if (!lot || !(lot.qty > 0)) return _num(S.freshQuality, 1);
        lot.qty = Math.min(lot.qty, _num(player.inventory && player.inventory[crop.seed]));
        if (!(lot.qty > 0)) return _num(S.freshQuality, 1);
        lot.qty -= 1;
        return _clamp(_num(lot.q, 1), _num(S.floor, 0.6), 1);
    },

    /** Part of a harvest becomes seed. → { saved, quality } (the caller takes `saved` off the harvest) */
    saveSeed(player, crop, qty, cell) {
        const S = Farming.config().seed;
        if (!player || !crop || crop.perennial || qty < _num(S.minYield, 4)) return { saved: 0 };
        const n = Math.floor(qty * _num(S.share, 0.25) + 1e-9);
        if (n < 1 || !PlayerInventory.canAdd(player, crop.seed)) return { saved: 0 };
        const q = _clamp(_num(cell && cell.sq, 1) * _num(S.generation, 0.97) * (1 - 0.4 * _num(cell && cell.dmg)), _num(S.floor, 0.6), 1);
        PlayerInventory.addItem(player, crop.seed, n);
        if (!_obj(player.seedLots)) player.seedLots = {};
        const lot = player.seedLots[crop.id] || (player.seedLots[crop.id] = { qty: 0, q: 1 });
        const have = _num(lot.qty);
        lot.q = _r3((_num(lot.q, 1) * have + q * n) / (have + n));
        lot.qty = have + n;
        return { saved: n, quality: q };
    },

    // ── The barn ──────────────────────────────────────────

    store(player, wq, wr, create = false) {
        if (!player) return null;
        if (!_obj(player.farmStores)) { if (!create) return null; player.farmStores = {}; }
        const hk = `${wq},${wr}`;
        let s = player.farmStores[hk];
        if (!s && create) s = player.farmStores[hk] = { goods: {}, rot: {} };
        return s || null;
    },

    used(s) { return s ? Object.values(s.goods).reduce((t, n) => t + _num(n), 0) : 0; },

    /** Room in the barn: a shed's worth, and more for each farm of yours on the hex. */
    capacity(player, wq, wr) {
        const C = Farming.config().store;
        const farms = ((player && player.properties) || []).filter(p => p && p.q === wq && p.r === wr && /farm|orchard|barn|granary|mill/.test(String(p.type))).length;
        return _num(C.capacity, 30) + farms * _num(C.perFarm, 50);
    },

    /** Put goods in the barn as far as it holds. → stored */
    deposit(player, wq, wr, good, qty) {
        const s = Farming.store(player, wq, wr, true);
        const room = Math.max(0, Farming.capacity(player, wq, wr) - Farming.used(s));
        const n = Math.max(0, Math.min(Math.floor(qty), room));
        if (n > 0) s.goods[good] = _num(s.goods[good]) + n;
        return n;
    },

    /** Take goods from the barn into the packs, as far as they carry. → taken */
    withdraw(player, wq, wr, good, qty) {
        const s = Farming.store(player, wq, wr);
        if (!s || !(_num(s.goods[good]) > 0)) return 0;
        let n = Math.min(Math.floor(qty), s.goods[good]);
        let got = 0;
        while (got < n && PlayerInventory.canAdd(player, good)) { PlayerInventory.addItem(player, good, 1); got++; }
        s.goods[good] -= got;
        if (s.goods[good] <= 0) { delete s.goods[good]; delete s.rot[good]; }
        return got;
    },

    /** The keep class of a good (what spoils it): from the crops that make it, else the seed class. */
    keepOf(good) {
        const all = (DataLoader._gamedata && DataLoader._gamedata.crops && DataLoader._gamedata.crops.crops) || {};
        for (const c of Object.values(all)) {
            if (c && (c.product === good || c.seed === good)) return c.product === good ? (c.keep || 'dry') : 'grain';
        }
        return 'dry';
    },

    /** A day in every barn: damp and rats take their share (fractions carry; whole units go). → [{ hex, lost }] */
    storeDay(world, player) {
        const out = [];
        if (!player || !_obj(player.farmStores)) return out;
        const C = Farming.config().store;
        const cat = Farming.hasCat(player);
        for (const [hk, s] of Object.entries(player.farmStores)) {
            if (!s || !_obj(s.goods)) continue;
            let lost = 0;
            for (const [g, n] of Object.entries(s.goods)) {
                const cls = Farming.keepOf(g);
                let rate = _num(C.spoil[cls], 0.005);
                if (cls === 'grain' || cls === 'dry') rate += _num(C.ratsExtra, 0.01) * (cat ? _num(C.catMult, 0.3) : 1);
                s.rot[g] = _num(s.rot[g]) + n * rate;
                const gone = Math.min(n, Math.floor(s.rot[g]));
                if (gone > 0) {
                    s.rot[g] -= gone;
                    s.goods[g] = n - gone;
                    lost += gone;
                    if (s.goods[g] <= 0) { delete s.goods[g]; delete s.rot[g]; }
                }
            }
            if (lost > 0) out.push({ hex: hk, lost });
        }
        return out;
    },

    /** The barn's grain ground into flour at a town's mill: the miller keeps his toll (into the town's stock). { ok, reason, grain, flour, toll } */
    mill(world, player, town, wq, wr) {
        const s = Farming.store(player, wq, wr);
        const n = s ? Math.floor(_num(s.goods.grain)) : 0;
        if (n < 2) return { ok: false, reason: 'You have no grain in the barn to grind.' };
        if (!town) return { ok: false, reason: 'There is no mill here.' };
        const toll = Math.max(1, Math.round(n * _num(Farming.config().mill.toll, 0.1)));
        const flour = n - toll;
        s.goods.grain -= n;
        if (s.goods.grain <= 0) { delete s.goods.grain; delete s.rot.grain; }
        const put = Farming.deposit(player, wq, wr, 'flour', flour);
        for (let i = put; i < flour && PlayerInventory.canAdd(player, 'flour'); i++) PlayerInventory.addItem(player, 'flour', 1);
        SettlementMarket.add(town, 'flour', toll);
        return { ok: true, grain: n, flour, toll };
    },

    // ── Tithe and rent ────────────────────────────────────

    /** Who is owed a share of a harvest here: { kind: 'church'|'rent'|null, rate, town } */
    terms(world, player, wq, wr) {
        const none = { kind: null, rate: 0, town: null };
        if (!world || !player) return none;
        const T = Farming.config().tithe;
        if ((player.properties || []).some(p => p && p.q === wq && p.r === wr)) return none;
        let est = null;
        try { est = world.estates ? Estates.fieldAt(world, wq, wr) : null; } catch (e) { est = null; }
        if (est) {
            if (est.holder === 'player') return none;
            let live = null;
            try { live = Estates._liveOfKey(world, est.town); } catch (e) { live = null; }
            return live ? { kind: 'rent', rate: _num(T.rent, 0.12), town: live, estate: est } : none;
        }
        const tile = Farming._tile(world, wq, wr);
        if (tile && tile.settlement) return { kind: 'church', rate: _num(T.church, 0.1), town: tile.settlement };
        return none;
    },

    /** The goods owed out of a harvest `qty` of `good`: taken into the town's stock. → units taken */
    owe(world, player, wq, wr, good, qty) {
        const t = Farming.terms(world, player, wq, wr);
        if (!t.kind || !t.town || !(qty > 0)) return 0;
        if (!_obj(player.farmTithe)) player.farmTithe = {};
        const k = `${wq},${wr}|${good}`;
        const acc = _num(player.farmTithe[k]) + qty * t.rate;
        let take = Math.min(Math.floor(acc + 1e-9), Math.max(0, qty - 1));
        // (into the town's stock; a good its market does not keep is not taken)
        if (take > 0) {
            let got = 0;
            try { got = SettlementMarket.add(t.town, good, take); } catch (e) { got = 0; }
            if (!(got > 0)) take = 0;
        }
        player.farmTithe[k] = _r3(acc - take);
        return take;
    },

    // ── Hired hands ───────────────────────────────────────

    hands(player, hk = null) {
        const l = player && Array.isArray(player.farmHands) ? player.farmHands : [];
        return hk ? l.filter(h => h && h.hex === hk) : l;
    },

    /** The roster of the town at (q, r), or null. */
    _folk(world, q, r) {
        const t = Farming._tile(world, q, r);
        return t && t.settlement && t.settlement.folk && Array.isArray(t.settlement.folk.people) ? { folk: t.settlement.folk, town: t.settlement } : null;
    },

    /** Who could be hired in a town: [{ p }] grown, here, free. */
    candidates(world, town, day) {
        const f = Farming._folk(world, town.q, town.r);
        if (!f) return [];
        return Townsfolk.residents(f.folk).filter(p => p && !p.hiredFarm && !p.farCall && (p.role === 'villager' || p.role === 'farmer')
            && Townsfolk.age(p, day) >= 16 && Townsfolk.age(p, day) <= 60).sort((a, b) => a.id - b.id);
    },

    /** Hire a townsman for the fields at hex `hk` ("wq,wr", within a hex of the town). { ok, reason, hand } */
    hire(world, player, town, hk, day) {
        const L = Farming.config().labour;
        if (!player || !town) return { ok: false, reason: 'No one to hire.' };
        const [wq, wr] = hk.split(',').map(Number);
        if (Math.max(Math.abs(wq - town.q), Math.abs(wr - town.r)) > 1) return { ok: false, reason: 'Those fields are too far from this town for a man to walk to each day.' };
        if (!(Farming.plotCells(player, hk) > 0)) return { ok: false, reason: 'You have no fields there.' };
        if (Farming.hands(player, hk).length >= _num(L.maxHands, 4)) return { ok: false, reason: `You keep ${_num(L.maxHands, 4)} hands there already.` };
        if (_num(player.gold) < _num(L.wage, 1.5) * 3) return { ok: false, reason: `A hand wants ${_num(L.wage, 1.5)}g a day, paid as you go: keep a few days' wages by you.` };
        const list = Farming.candidates(world, town, day);
        if (!list.length) return { ok: false, reason: 'No one in the town is free to take on.' };
        const p = list[0];
        p.hiredFarm = { by: 'player', hex: hk, day };
        const hand = { pid: p.id, name: Townsfolk.name(p), town: { q: town.q, r: town.r }, hex: hk, wage: _num(L.wage, 1.5), since: day, tended: 0 };
        if (!Array.isArray(player.farmHands)) player.farmHands = [];
        player.farmHands.push(hand);
        return { ok: true, hand };
    },

    /** Let a hand go. */
    dismiss(world, player, pid) {
        const list = Farming.hands(player);
        const i = list.findIndex(h => h && h.pid === pid);
        if (i < 0) return false;
        const h = list[i];
        const f = Farming._folk(world, h.town.q, h.town.r);
        const p = f && f.folk.people.find(x => x && x.id === h.pid);
        if (p) delete p.hiredFarm;
        player.farmHands.splice(i, 1);
        return true;
    },

    /** Patches tilled on a hex. */
    plotCells(player, hk) {
        const p = player && player.farmPlots && player.farmPlots[hk];
        return p && p.cells ? Object.keys(p.cells).length : 0;
    },

    /** Labour a hex's fields want at harvest: hands (one tends handCells patches a day). */
    labourNeed(player, hk) {
        return Math.ceil(Farming.plotCells(player, hk) / Math.max(1, _num(Farming.config().labour.handCells, 10)));
    },

    /**
     * Pay today's wages out of the purse into each hand's own (a hand who isn't paid
     * leaves; one who died or left town is struck off). → { paid, left: [name], hex: { hk: n working } }
     */
    payHands(world, player, day) {
        const out = { paid: 0, left: [], working: {} };
        if (!player || !Array.isArray(player.farmHands) || !player.farmHands.length) return out;
        const keep = [];
        for (const h of player.farmHands) {
            const f = h && Farming._folk(world, h.town.q, h.town.r);
            const p = f && f.folk.people.find(x => x && x.id === h.pid);
            if (!p || p.died != null) { out.left.push(`${(h && h.name) || 'A hand'} (gone)`); continue; }
            if (_num(player.gold) < h.wage) { delete p.hiredFarm; out.left.push(`${h.name} (unpaid)`); continue; }
            player.gold = Utils.cents(_num(player.gold) - h.wage);
            Townsfolk.purse(f.folk, p, world);
            p.purse = Utils.cents(_num(p.purse) + h.wage);
            out.paid = Utils.cents(out.paid + h.wage);
            out.working[h.hex] = (out.working[h.hex] || 0) + 1;
            keep.push(h);
        }
        player.farmHands = keep;
        return out;
    },

    // ── The ledger ────────────────────────────────────────

    /** Book something in the farm ledger for the year: ledger.years[y].fields[hex][crop] and .wages/.dead. */
    book(player, day, hk, cropId, patch = {}) {
        if (!player) return;
        if (!_obj(player.farmLedger)) player.farmLedger = { years: {} };
        const L = player.farmLedger;
        const y = String(Farming.yearOf(day));
        const yr = L.years[y] || (L.years[y] = { fields: {}, wages: 0, dead: {}, lost: 0 });
        if (cropId) {
            const f = yr.fields[hk] || (yr.fields[hk] = {});
            const c = f[cropId] || (f[cropId] = { n: 0, qty: 0, saved: 0, tithe: 0, dmg: 0 });
            for (const [k, v] of Object.entries(patch)) c[k] = _r2(_num(c[k]) + _num(v));
        } else {
            for (const [k, v] of Object.entries(patch)) {
                if (k === 'dead') { for (const [why, n] of Object.entries(v)) yr.dead[why] = _num(yr.dead[why]) + n; } else yr[k] = _r2(_num(yr[k]) + _num(v));
            }
        }
        const keep = _num(Farming.config().ledgerYears, 6);
        const ys = Object.keys(L.years).map(Number).sort((a, b) => a - b);
        while (ys.length > keep) delete L.years[String(ys.shift())];
    },

    /** The ledger as rows: [{ year, fields: [{ hex, crops: [{ id, n, qty, saved, tithe }] }], wages, dead }], newest first. */
    ledger(player) {
        const L = player && _obj(player.farmLedger);
        if (!L) return [];
        return Object.keys(L.years).map(Number).sort((a, b) => b - a).map(y => {
            const yr = L.years[String(y)];
            return { year: y, wages: _num(yr.wages), dead: yr.dead || {}, fields: Object.entries(yr.fields || {}).map(([hex, cs]) => ({ hex, crops: Object.entries(cs).map(([id, c]) => ({ id, ...c })) })) };
        });
    },

    // ── Estates: the same hazards on the tenants' farms ───

    /**
     * A month's yield factor on an estate from the hazards that lay on its
     * town's hexes (sampled across the month; weighted by the season each hurts
     * in). `hazardsOf(world, q, r, day)` is crops.js's hazardAt.
     * → { factor, causes: { kind: share } }
     */
    estateFactor(world, live, day, hazardsOf) {
        const E = Farming.config().estate;
        const H = Farming.config().hazards;
        const out = { factor: 1, causes: {} };
        if (!world || !live || typeof hazardsOf !== 'function') return out;
        const n = Math.max(1, Math.round(_num(E.samples, 6)));
        let loss = 0;
        for (let i = 0; i < n; i++) {
            const d = day - Math.floor((i * 30) / n);
            const season = Farming.seasonOfDay(d);
            for (const h of hazardsOf(world, live.q, live.r, d) || []) {
                const spec = H[h.kind];
                const ex = _num(((E.exposure || {})[h.kind] || {})[season], 0);
                if (!spec || !(ex > 0) || !(h.sev > 0)) continue;
                const part = _num(spec.dmg) * h.sev * ex * 30 * _num(E.scale, 0.45) / n;
                loss += part;
                out.causes[h.kind] = _r3(_num(out.causes[h.kind]) + part);
            }
        }
        out.factor = _r3(_clamp(1 - loss, _num(E.floor, 0.4), 1));
        return out;
    },
};
