// ============================================
// MINEWORKS — mines and quarries as real places
// ============================================
// A hinterland site (world/hinterland.js) the player holds — a lease from the
// crown (systems/concessions.js) or a claim staked on a vein their own
// prospectors struck — can be opened as a WORKS:
//
//   - LAYOUT. Shafts sunk level by level; each level holds seams with a share
//     of the deposit's finite reserve and a grade. The seams add up to the
//     site's reserve, and every ton dug draws both down; a fresh vein (the
//     hinterland's renewals) becomes a new seam. A quarry cuts benches; its
//     stone (limestone, marble, slate, clay) is picked by the site's hash.
//   - CREW. Real townsfolk (p.job.employer 'player', pk 'mine') paid out of the
//     purse into their own, who learn the trade (p.mineXp), grumble at foul
//     air, flooded drifts, deaths and late pay, and strike. A hired manager
//     (another townsperson) supervises, restocks and steadies the men.
//   - SUPPLIES. Props of wood, lamp oil, tools that wear and rope to sink are
//     bought from the home town's market (its stock falls, its purse is paid).
//   - THE GROUND. Water seeps into each level (pumps lift it, an adit drains
//     it), air thickens with depth (vent shafts, safety lamps against firedamp),
//     props hold the roof or do not. Cave-ins kill and trap real people
//     (rescue is work), floods drown, gas burns; the news goes to the heralds.
//   - THE CHAIN. Iron is dug as ore; at a pithead bloomery (ore + charcoal or
//     coal -> iron, the ratios of data/crafting.json) it becomes bar iron and
//     sells at the market; raw ore sells to the town's smiths at a discount.
//   - THE CROWN. Leases carry their royalty; a claim pays its own, higher in a
//     crown in crisis, and a crown may seize it (an enemy, an embargo, arrears,
//     a weekly chance in crisis). An heir pays a relief to keep it.
//   - THE TOWN. Working pits with ore left draw hands (the town grows); a
//     failing seam sends them away; a worked-out mine closes (Concessions).
//   - GEOLOGY. Reading the ground and assays, by a lore skill that grows.
//
// Deterministic: draws no RNG (hash rolls of the world seed, the mine and the
// day). The works' state is on world.mineworks (saved by systems/saveLoad.js);
// the crew's on their people. Tuned in data/mineworks.json. When a calamity
// system is present (world.calamities) floods, storms, frosts, landslides and
// earthquakes press on the works (a guarded read).

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { PlayerInventory } from '../core/inventory.js';
import { Hinterland } from '../world/hinterland.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Concessions } from './concessions.js';
import { Townsfolk } from './townsfolk.js';
import { TownJobs } from './townJobs.js';
import { MerchantPrince } from './merchantPrince.js';
import { TradePolicy } from './tradePolicy.js';
import { Throne } from './throne.js';
import { Ledger } from './ledger.js';
import { TownLabour } from '../world/townLabour.js';
import { Calamities } from '../world/calamities.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Utils.cents(v);
const _day = (world) => _num(world && world.day);
// (a hash draw in [0, 1): the string hash scrambled, so that keys differing in a last digit — the days — roll unrelated)
const _roll = (k) => {
    let h = Utils.hashStr(String(k)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
};
const _key = (q, r) => `${q},${r}`;

const DEFAULTS = {
    boost: 3.5, hireMax: { base: 1, perLevel: 0.35 }, watchRange: 6, payEvery: 7, binDays: 14, skillDays: 540,
    supplyRange: 8, supplyTowns: 3, haulSurcharge: 0.1, sellShare: 0.85, rawOreShare: 0.55, rawSmithLoss: 0.25, untrackedShare: 0.85, log: 30,
    wage: { fair: 1.25, min: 0.6, max: 2.5, managerX: 2.5, step: 0.1 },
    morale: { ease: 0.15, payK: 0.9, late: 0.25, air: 0.3, water: 0.2, deaths: 0.35, hard: 0.2, manager: 0.08, strikeBelow: 0.25, strikeDays: 3, demand: 1.15, drift: 20, returnShare: 0.5 },
    hazard: { collapse: 0.004, inrush: 0.0006, damp: 0.012, depthK: 0.35, unpropped: 4, skill: 0.35, manager: 0.75, unwatched: 1.3, safetyLamp: 0.15, pace: { light: 0.5, normal: 1, hard: 2.5 }, caught: [2, 6], deadShare: 0.35, inrushKilled: [1, 5], dampKilled: [2, 8], idleDays: 6 },
    rescue: { base: 6, perLevel: 3, perHand: 0.4, volunteerPay: 3, volunteerRate: 0.9, grace: 2, dieDay: 0.22, widowDays: 30 },
    water: { springMin: 0.006, springMax: 0.035, deep: 0.4, bail: 0.02, floodAt: 0.9, dryAt: 0.4, slowAt: 0.5, wetSwing: 0.5, aditSpringCut: 0.5 },
    air: { dull: 0.5, deadly: 0.9, vent: 0.3, adit: 0.15, dampAt: 0.5 },
    tool: { wearPerHand: 0.0015, slowAt: 0.7, minF: 0.55 },
    light: { good: 'lamp_oil', perHand: 0.006, alt: { candles: 2, torch: 2, tallow: 3, firewood: 8 } }, propDepth: 0.25, restock: ['wood', 'lamp_oil', 'tools'],
    projects: {}, smelt: {}, kinds: {}, stones: [],
    claim: { fee: 90, royalty: 0.08, crisisX: 1.6, grace: 28, crisisSeize: 0.04, relief: 0.5 },
    lore: { xp: 220, read: 2, assay: 6, open: 12, trueBase: 0.35, trueLore: 0.6, assayFee: 25, assayErr: 0.5 },
    town: { boomAbove: 0.5, dyingBelow: 0.2, boom: 0.15, fade: 0.1, every: 30 },
    seams: { levelStep: 700, minLevels: 2, maxLevels: 5, deepRich: 0.35, gradeMin: 0.75, gradeMax: 1.35, fathoms: 6 },
    masons: { perPop: 0.0008, eraX: {} },
    signs: {}, springSigns: [], drySigns: [], falseSigns: [], damp: '',
};

let _cfg = null;
let _src;
function _cfgOf() {
    const src = DataLoader._gamedata ? DataLoader._gamedata.mineworks : undefined;
    if (!_cfg || src !== _src) {
        _src = src;
        const d = _obj(src) || {};
        _cfg = { ...DEFAULTS, ...d };
        for (const k of ['wage', 'morale', 'hazard', 'rescue', 'water', 'air', 'tool', 'light', 'claim', 'lore', 'town', 'seams', 'masons', 'hireMax']) _cfg[k] = { ...DEFAULTS[k], ...(d[k] || {}) };
        _cfg.hazard.pace = { ...DEFAULTS.hazard.pace, ...((d.hazard && d.hazard.pace) || {}) };
    }
    return _cfg;
}

/** The calamities in force at a hex (a guarded read: none without the calamity system's state on the world). */
function _calamities(world, q, r, day) {
    // (a test or a mod may stand its own api in; else the calamity system, once the world has one)
    const api = Mineworks._calamityApi || (world && world.calamities ? Calamities : null);
    if (!api || typeof api.activeAt !== 'function') return [];
    try {
        const a = api.activeAt(world, q, r, day);
        return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
}

export const Mineworks = {
    /** An api standing in for Calamities.activeAt(world, q, r, day) (tests). */
    _calamityApi: null,

    config() { return _cfgOf(); },

    // ── State ─────────────────────────────────────────────

    state(world) {
        if (!world) return null;
        let st = _obj(world.mineworks);
        if (!st) st = world.mineworks = { v: 1, mines: [], seq: 1, lore: { xp: 0, read: {} }, log: [], lastDay: null };
        if (!Array.isArray(st.mines)) st.mines = [];
        if (!Array.isArray(st.log)) st.log = [];
        if (!_obj(st.lore)) st.lore = { xp: 0, read: {} };
        if (!_obj(st.lore.read)) st.lore.read = {};
        if (!Number.isFinite(st.seq)) st.seq = 1;
        return st;
    },

    serialize(world) {
        const st = world && _obj(world.mineworks);
        return st ? JSON.parse(JSON.stringify(st)) : null;
    },

    restore(saved, world) {
        if (!world) return;
        world.mineworks = _obj(saved) ? JSON.parse(JSON.stringify(saved)) : null;
        if (world.mineworks) Mineworks.state(world);
    },

    get(world, id) {
        const st = world && _obj(world.mineworks);
        return st ? st.mines.find(m => m.id === id) || null : null;
    },

    /** The player's mines (every one, closed or not unless `live`). */
    mine(world, live = false) {
        const st = world && _obj(world.mineworks);
        return st ? st.mines.filter(m => !live || (m.st !== 'closed' && m.st !== 'lost')) : [];
    },

    onSite(world, site) {
        if (!site || !site.mw) return null;
        const m = Mineworks.get(world, site.mw);
        return m && m.st !== 'closed' && m.st !== 'lost' ? m : null;
    },

    _log(world, text) {
        const st = Mineworks.state(world);
        st.log.push({ day: _day(world), text });
        const cap = Math.max(5, _num(_cfgOf().log, 30));
        if (st.log.length > cap) st.log.splice(0, st.log.length - cap);
    },

    // ── Lore: reading the ground, assays ──────────────────

    /** 0..1: what the player knows of rock. */
    lore(world) {
        const st = Mineworks.state(world);
        return _clamp(_num(st.lore.xp) / Math.max(1, _num(_cfgOf().lore.xp, 220)), 0, 1);
    },

    _teach(world, xp) {
        const st = Mineworks.state(world);
        st.lore.xp = Math.round((_num(st.lore.xp) + xp) * 100) / 100;
    },

    /**
     * What the ground of a hex shows a prospector: signs of the vein (true with
     * a chance that grows with lore), springs and foul air. Reading a hex the
     * first time teaches a little. → { q, r, signs: [text], guess: kindId|null,
     * springs: bool, foul: bool, firm: bool (lore enough to trust it) }.
     */
    readGround(world, tile) {
        const C = _cfgOf();
        const out = { q: tile && tile.q, r: tile && tile.r, signs: [], guess: null, springs: false, foul: false, firm: false };
        if (!tile || !tile.terrain) return out;
        const key = _key(tile.q, tile.r);
        const seed = Hinterland.seed(world);
        const lore = Mineworks.lore(world);
        const kind = tile._oldVein && Hinterland.kind(tile._oldVein) ? tile._oldVein : Hinterland.kindFor(tile, world);
        const kd = kind ? C.kinds[kind] : null;
        const site = Hinterland.siteAt(world, tile.q, tile.r);
        const trueP = _clamp(_num(C.lore.trueBase) + _num(C.lore.trueLore) * lore, 0, 0.98);
        if (kd && !(site && site.st === 'exhausted')) {
            const lines = C.signs[kind] || [];
            if (_roll(`mw:sign:${seed}:${key}`) < trueP && lines.length) {
                out.signs.push(lines[Math.floor(_roll(`mw:signl:${seed}:${key}`) * lines.length) % lines.length]);
                out.guess = kind;
            } else if (C.falseSigns.length) {
                out.signs.push(C.falseSigns[Math.floor(_roll(`mw:fsign:${seed}:${key}`) * C.falseSigns.length) % C.falseSigns.length]);
            }
        } else out.signs.push('nothing worth the digging shows');
        const spring = Mineworks._spring(world, key);
        out.springs = spring > (_num(C.water.springMin) + _num(C.water.springMax)) / 2;
        const arr = out.springs ? C.springSigns : C.drySigns;
        if (arr.length) out.signs.push(arr[Math.floor(_roll(`mw:spr:${seed}:${key}`) * arr.length) % arr.length]);
        out.foul = !!(kd && kd.gas && _roll(`mw:gas:${seed}:${key}`) < 0.5);
        if (out.foul && C.damp) out.signs.push(C.damp);
        out.firm = lore >= 0.6;
        if (!_wasRead(world, key)) {
            Mineworks.state(world).lore.read[key] = _day(world);
            Mineworks._teach(world, _num(C.lore.read));
        }
        return out;
    },

    /** A spring's seep for a hex (a fraction of a level's capacity a day), a hash of the world and the hex. */
    _spring(world, key) {
        const W = _cfgOf().water;
        return _num(W.springMin) + _roll(`mw:spring:${Hinterland.seed(world)}:${key}`) * (_num(W.springMax) - _num(W.springMin));
    },

    /**
     * An assay of a site (the player pays a town assayer): its reserve within
     * a margin that shrinks with lore, the levels it may hold, the water and
     * air to expect. → { ok, reason, fee, report }.
     */
    assay(player, world, siteId) {
        const C = _cfgOf();
        const site = Hinterland.site(world, siteId);
        const kd = site && C.kinds[site.kind];
        if (!site || !kd || !(site.res0 > 0)) return { ok: false, reason: 'There is nothing here to assay.', fee: 0 };
        const fee = _num(C.lore.assayFee);
        if (_num(player.gold) < fee) return { ok: false, reason: `An assay costs ${fee} gold.`, fee };
        const town = _town(world, site.h);
        player.gold = _r2(_num(player.gold) - fee);
        Ledger.record(player, 'concessions', -fee);
        Economy.payTown(town, fee);
        const lore = Mineworks.lore(world);
        const err = (1 - lore) * _num(C.lore.assayErr);
        const bias = (_roll(`mw:assay:${Hinterland.seed(world)}:${site.id}`) * 2 - 1) * err;
        const est = Math.round(site.res * (1 + bias));
        const lv = Mineworks._levelsFor(site);
        const spring = Mineworks._spring(world, site.id);
        const report = {
            site: site.id, kind: site.kind, reserve: est, margin: Math.round(err * 100), levels: lv,
            water: spring > 0.035 ? 'wet' : spring > 0.02 ? 'damp' : 'dry', air: kd.gas ? 'gassy' : kd.air > 0.25 ? 'close' : 'sweet',
            stone: kd.open ? Mineworks._stoneOf(world, site).name : null,
        };
        Mineworks._teach(world, _num(C.lore.assay));
        return { ok: true, fee, report };
    },

    // ── Layout ────────────────────────────────────────────

    _levelsFor(site) {
        const S = _cfgOf().seams;
        return _clamp(Math.floor(_num(S.minLevels) + _num(site.res0) / Math.max(1, _num(S.levelStep))), _num(S.minLevels), _num(S.maxLevels));
    },

    /** The stone a quarry cuts (limestone, marble, slate, clay): a hash of the site. */
    _stoneOf(world, site) {
        const stones = _cfgOf().stones;
        const total = stones.reduce((a, s) => a + _num(s.weight, 1), 0) || 1;
        let x = _roll(`mw:stone:${Hinterland.seed(world)}:${site.id}`) * total;
        for (const s of stones) { x -= _num(s.weight, 1); if (x <= 0) return s; }
        return stones[0] || { id: 'limestone', name: 'limestone', good: 'stone', per: 1 };
    },

    /** The levels and seams of a fresh works: the site's reserve split among them. */
    _layout(world, site) {
        const S = _cfgOf().seams;
        const n = Mineworks._levelsFor(site);
        const seed = Hinterland.seed(world);
        let wsum = 0;
        const w = [];
        for (let i = 0; i < n; i++) { w[i] = 1 + _num(S.deepRich) * i; wsum += w[i]; }
        const levels = [];
        let left = _num(site.res);
        for (let i = 0; i < n; i++) {
            const count = _roll(`mw:nseam:${seed}:${site.id}:${i}`) < 0.4 ? 2 : 1;
            const level = { n: i + 1, depth: (i + 1) * _num(S.fathoms, 6), driven: i === 0, water: 0, flooded: false, seams: [] };
            const share = i === n - 1 ? left : Math.round(_num(site.res) * w[i] / wsum * 100) / 100;
            for (let s = 0; s < count; s++) {
                const rem = s === count - 1 ? Math.max(0, Math.round((share - level.seams.reduce((a, x) => a + x.rem0, 0)) * 100) / 100) : Math.round(share / count * 100) / 100;
                const grade = Math.round((_num(S.gradeMin) + _roll(`mw:grade:${seed}:${site.id}:${i}:${s}`) * (_num(S.gradeMax) - _num(S.gradeMin))) * 100) / 100;
                level.seams.push({ id: `${i + 1}${'abc'[s]}`, rem0: rem, rem: rem, grade });
            }
            left = Math.max(0, Math.round((left - share) * 100) / 100);
            levels.push(level);
        }
        return levels;
    },

    /** Ore in the seams, and a fresh vein (the site's reserve grown past them) becoming a new seam. */
    _sync(mine, site) {
        let sum = 0;
        for (const L of mine.levels) for (const s of L.seams) sum += s.rem;
        const res = _num(site.res);
        if (res > sum + 0.5) {
            const add = Math.round((res - sum) * 100) / 100;
            const L = mine.levels.find(l => l.driven) ? mine.levels.filter(l => l.driven).pop() : mine.levels[0];
            const sid = `${L.n}v${L.seams.length}`;
            L.seams.push({ id: sid, rem0: add, rem: add, grade: Math.round((_num(L.seams[0] && L.seams[0].grade, 1) * 1.05) * 100) / 100 });
        }
        return sum;
    },

    // ── Eligibility and opening ───────────────────────────

    _realm(world, site) {
        return Concessions.realmOf(world, site);
    },

    /** Can the player open a works on this site, and by what right? → { ok, reason, tenure, fee }. */
    canOpen(player, world, siteId) {
        const C = _cfgOf();
        const site = Hinterland.site(world, siteId);
        const kd = site && C.kinds[site.kind];
        if (!site || !kd) return { ok: false, reason: 'No mine or quarry here.' };
        if (!(site.res0 > 0)) return { ok: false, reason: 'This site holds no deposit.' };
        if (site.st !== 'open') return { ok: false, reason: site.st === 'exhausted' ? 'It is worked out.' : 'It is not yet built.' };
        if (Mineworks.onSite(world, site)) return { ok: false, reason: 'A works already stands here.' };
        const c = Concessions.onSite(world, site);
        if (c) {
            if (c.holder !== 'player') return { ok: false, reason: `${c.holderName} hold the lease.` };
            return { ok: true, tenure: 'lease', fee: 0 };
        }
        if (site.by !== 'player') return { ok: false, reason: 'Lease it from the crown first (or find a vein of your own).' };
        const fee = _num(C.claim.fee);
        if (_num(player.gold) < fee) return { ok: false, reason: `Staking the claim costs ${fee} gold.`, tenure: 'claim', fee };
        return { ok: true, tenure: 'claim', fee };
    },

    /** Open a works on a site you hold (or stake your claim and open it). */
    open(player, world, siteId) {
        const C = _cfgOf();
        const q = Mineworks.canOpen(player, world, siteId);
        if (!q.ok) return { success: false, reason: q.reason };
        const site = Hinterland.site(world, siteId);
        const home = _town(world, site.h);
        const st = Mineworks.state(world);
        const day = _day(world);
        if (q.tenure === 'claim') {
            player.gold = _r2(_num(player.gold) - q.fee);
            Ledger.record(player, 'concessions', -q.fee);
            const realm = Mineworks._realm(world, site);
            if (realm) realm.treasury = _r2(_num(realm.treasury) + q.fee);
            else Economy.payTown(home, q.fee);
            // (the finder's auction is withdrawn: the vein is the finder's own)
            for (const a of Hinterland.state(world).auctions) if (a.site === site.id && a.status === 'open') a.status = 'cancelled';
        }
        const kd = C.kinds[site.kind];
        const fair = Mineworks.fairWage(world, home);
        const mine = {
            id: `M${st.seq++}`, site: site.id, kind: site.kind, tenure: q.tenure, st: 'working', opened: day, heldBy: player.name || 'you',
            levels: Mineworks._layout(world, site), spring: Mineworks._spring(world, site.id),
            stone: kd.open ? Mineworks._stoneOf(world, site).id : null,
            crew: [], manager: null, wage: _r2(fair), pace: 'normal', sell: 'market',
            bins: {}, wear: 0, morale: 0.7, lowDays: 0, lateDays: 0, owedWages: 0, owedRoyalty: 0, owedSince: null, stock: {},
            projects: [], pumps: 0, adit: false, vents: 0, safety: false, smelter: false,
            trapped: null, strike: null, deaths: [], slot: Math.abs(Utils.hashStr(site.id) | 0) % 7,
            ledger: { dug: 0, sold: 0, revenue: 0, wages: 0, supplies: 0, royalty: 0, works: 0, deaths: 0, accidents: 0, smelted: 0, net: 0 },
            week: { dug: 0, base: 0 },
        };
        st.mines.push(mine);
        site.mw = mine.id;
        Mineworks._teach(world, _num(C.lore.open));
        Mineworks._log(world, `Opened a works at the ${Hinterland.kind(site.kind).name.toLowerCase()} near ${home ? home.name : '?'} (${q.tenure}).`);
        return { success: true, mine, spent: q.fee || 0 };
    },

    fairWage(world, home) {
        const lab = home && home.labour && home.labour.wage && Number.isFinite(home.labour.wage.land) ? home.labour.wage.land : TownLabour.baseWage(home ? home.type : 'town', 'land');
        return _num(lab, 0.4) * _num(_cfgOf().wage.fair, 1.5);
    },

    /** Most hands the workings can use. */
    maxHands(mine) {
        const C = _cfgOf();
        const kd = Hinterland.kind(mine.kind);
        const driven = mine.levels.filter(l => l.driven).length;
        return Math.max(2, Math.round(_num(kd && kd.hands, 10) * (_num(C.hireMax.base, 1) + _num(C.hireMax.perLevel, 0.35) * (driven - 1))));
    },

    // ── The crew: real townsfolk ──────────────────────────

    _folk(world, town) {
        if (!town) return null;
        return (town.folk && Array.isArray(town.folk.people)) ? town.folk : Townsfolk.seed(town, world);
    },

    /** Free grown townsfolk of the town fit for the work, miners first. */
    _pool(world, town) {
        const folk = Mineworks._folk(world, town);
        if (!folk) return { folk: null, list: [] };
        const day = _day(world);
        const jid = (p) => (p.job && p.job.id) || 'unemployed';
        const list = folk.people.filter(p => Townsfolk.isHere(p) && p.role !== 'child' && !p.retired && !(p.job && (p.job.employer === 'player' || p.job.hired))
            && Townsfolk.age(p, day) >= 16 && Townsfolk.age(p, day) <= 58 && !p.clergy && jid(p) !== 'priest' && jid(p) !== 'guard'
            && !(p.jailedUntil != null && day < p.jailedUntil));
        const rank = (p) => (jid(p) === 'miner' ? 0 : jid(p) === 'unemployed' || jid(p) === 'labourer' ? 1 : 2);
        list.sort((a, b) => rank(a) - rank(b) || _num(b.mineXp) - _num(a.mineXp) || (a.id - b.id));
        return { folk, list };
    },

    /** The mine's working crew as { p, folk } (the dead and departed dropped). */
    crew(world, mine) {
        const home = _town(world, Hinterland.site(world, mine.site) && Hinterland.site(world, mine.site).h);
        const folk = home && home.folk;
        const out = [];
        const keep = [];
        for (const id of mine.crew) {
            const p = folk ? Townsfolk.get(folk, id) : null;
            if (p && Townsfolk.isHere(p) && p.job && p.job.employer === 'player' && p.job.mine === mine.id) { out.push(p); keep.push(id); }
        }
        mine.crew = keep;
        return { folk, list: out };
    },

    /** Take `n` townsfolk on at the works. → { success, hired }. */
    hire(player, world, mineId, n = 1) {
        const mine = Mineworks.get(world, mineId);
        if (!mine || mine.st === 'closed') return { success: false, reason: 'No such works.' };
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site && site.h);
        if (!home) return { success: false, reason: 'The town is gone.' };
        const { folk, list } = Mineworks._pool(world, home);
        if (!folk) return { success: false, reason: `${home.name} has no one to hire.` };
        const room = Mineworks.maxHands(mine) - mine.crew.length;
        if (room <= 0) return { success: false, reason: 'The workings can use no more hands: sink a level.' };
        const day = _day(world);
        let hired = 0;
        for (const p of list) {
            if (hired >= n || hired >= room) break;
            const prev = p.job ? p.job.id : 'unemployed';
            p.job = { id: 'miner', rank: 'journeyman', since: day, employer: 'player', pk: 'mine', mine: mine.id, wage: mine.wage * 7, paid: day, prev };
            mine.crew.push(p.id);
            hired++;
        }
        if (!hired) return { success: false, reason: `${home.name} has no free hands.` };
        site.hire = mine.crew.length;
        return { success: true, hired };
    },

    /** Let `n` hands go (the least skilled first). */
    release(player, world, mineId, n = 1) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const { folk, list } = Mineworks.crew(world, mine);
        list.sort((a, b) => _num(a.mineXp) - _num(b.mineXp));
        let k = 0;
        for (const p of list) {
            if (k >= n) break;
            TownJobs.dismiss(world, folk, p, 'dismissed', null);
            k++;
        }
        Mineworks.crew(world, mine);
        const site = Hinterland.site(world, mine.site);
        if (site) site.hire = mine.crew.length;
        return k ? { success: true, released: k } : { success: false, reason: 'No one to let go.' };
    },

    /** Skill 0..1 of one person. */
    skillOf(p) {
        return _clamp(_num(p && p.mineXp) / Math.max(1, _num(_cfgOf().skillDays, 720)), 0, 1);
    },

    setWage(player, world, mineId, dir) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const W = _cfgOf().wage;
        const site = Hinterland.site(world, mine.site);
        const fair = Mineworks.fairWage(world, _town(world, site && site.h));
        const step = _num(W.step, 0.1);
        mine.wage = _r2(_clamp(mine.wage * (1 + (dir > 0 ? step : -step)), fair * _num(W.min), fair * _num(W.max)));
        return { success: true, wage: mine.wage };
    },

    setPace(player, world, mineId, pace) {
        const mine = Mineworks.get(world, mineId);
        if (!mine || !_cfgOf().hazard.pace[pace]) return { success: false, reason: 'No such pace.' };
        mine.pace = pace;
        return { success: true };
    },

    setSell(player, world, mineId, mode) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        mine.sell = mode === 'hold' ? 'hold' : 'market';
        return { success: true };
    },

    /** Take on (or dismiss) a manager from the town's people: the most practised of the trade. */
    hireManager(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        if (mine.manager) return { success: false, reason: 'You have a manager.' };
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site && site.h);
        const { folk, list } = Mineworks._pool(world, home);
        if (!folk) return { success: false, reason: 'No one to take on.' };
        const day = _day(world);
        const bonus = (p) => (p.job && (p.job.id === 'merchant' || p.job.id === 'mason') ? 200 : 0);
        const pick = list.filter(p => Townsfolk.age(p, day) >= 24).sort((a, b) => (_num(b.mineXp) + bonus(b)) - (_num(a.mineXp) + bonus(a)) || a.id - b.id)[0];
        if (!pick) return { success: false, reason: `${home.name} has no one fit to manage a mine.` };
        pick.job = { id: 'miner', rank: 'master', since: day, employer: 'player', pk: 'mine', mine: mine.id, mgr: true, wage: mine.wage * 7 * _num(_cfgOf().wage.managerX, 2.5), paid: day, prev: pick.job ? pick.job.id : 'unemployed' };
        mine.manager = { id: pick.id, since: day, name: Townsfolk.name(pick) };
        return { success: true, name: mine.manager.name };
    },

    dismissManager(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine || !mine.manager) return { success: false, reason: 'No manager.' };
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site && site.h);
        const folk = home && home.folk;
        const p = folk ? Townsfolk.get(folk, mine.manager.id) : null;
        if (p && p.job && p.job.employer === 'player') TownJobs.dismiss(world, folk, p, 'dismissed', null);
        mine.manager = null;
        return { success: true };
    },

    /** The manager's skill 0..1 (0 when none, or gone). */
    managerSkill(world, mine) {
        if (!mine.manager) return 0;
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site && site.h);
        const p = home && home.folk ? Townsfolk.get(home.folk, mine.manager.id) : null;
        if (!p || !Townsfolk.isHere(p) || !p.job || p.job.employer !== 'player') { mine.manager = null; return 0; }
        return 0.5 + 0.5 * Mineworks.skillOf(p);
    },

    // ── Goods: the town's market ──────────────────────────

    /** What a unit of a good costs at the town's market now. */
    price(world, town, good) {
        const base = Concessions.basePrice(good);
        if (!town || !SettlementMarket.tracks(good)) return base;
        const t = world.getTile(town.q, town.r);
        const v = SettlementMarket.value(world, town, t, good, base, SettlementMarket.stock(town, good));
        return _num(v, base) > 0 ? _num(v, base) : base;
    },

    /** The towns a works buys from: its home, its market town, then the nearest others within `supplyRange` hexes (carted in at a surcharge). */
    _sources(world, mine) {
        const C = _cfgOf();
        const site = Hinterland.site(world, mine.site);
        const out = [];
        const add = (t) => { if (t && !out.includes(t)) { SettlementMarket.ensure(t); out.push(t); } };
        for (const k of [site && site.h, site && site.m]) add(k ? _town(world, k) : null);
        if (site && typeof world.getSettlementViews === 'function') {
            const R = _num(C.supplyRange, 8);
            const near = world.getSettlementViews()
                .map(t => ({ t, d: Hex.wrappingDistance(t.q, t.r, site.q, site.r, world.width || 0) }))
                .filter(x => x.d <= R && !out.includes(x.t))
                .sort((a, b) => a.d - b.d || (a.t.q - b.t.q) || (a.t.r - b.t.r))
                .slice(0, _num(C.supplyTowns, 3));
            for (const x of near) add(x.t);
        }
        return out;
    },

    /** Buy up to `n` units into the bins from the towns' stock; the purse pays them. → units got. */
    _buy(world, player, mine, town, good, n, bucket = 'supplies') {
        if (!(n > 0) || !SettlementMarket.tracks(good)) return 0;
        const towns = Mineworks._sources(world, mine);
        if (town && !towns.includes(town)) towns.unshift(town);
        let total = 0;
        const sur = 1 + _num(_cfgOf().haulSurcharge, 0.1);
        const ranked = towns.map((t, i) => ({ t, unit: _r2(Mineworks.price(world, t, good) * (i === 0 ? 1 : sur)) })).sort((a, b) => a.unit - b.unit);
        for (const { t, unit } of ranked) {
            const left = n - total;
            if (!(left > 0.01)) break;
            const afford = unit > 0 ? Math.floor(Utils.centsDown(Math.max(0, _num(player.gold))) / unit * 100) / 100 : left;
            const want = Math.min(left, afford, SettlementMarket.stock(t, good));
            if (!(want > 0.01)) continue;
            const got = SettlementMarket.take(t, good, want);
            if (!(got > 0)) continue;
            const cost = _r2(got * unit);
            player.gold = _r2(_num(player.gold) - cost);
            Ledger.record(player, 'concessions', -cost);
            Economy.payTown(t, cost);
            mine.bins[good] = Math.round((_num(mine.bins[good]) + got) * 100) / 100;
            mine.ledger[bucket] = _r2(_num(mine.ledger[bucket]) + cost);
            total += got;
        }
        return total;
    },

    /** Daily need of each supply at the current pace, per day: { wood, lamp_oil, tools }. */
    needs(mine, hands = null, tons = null) {
        const C = _cfgOf();
        const kd = C.kinds[mine.kind] || {};
        const h = hands == null ? mine.crew.length : hands;
        const t = tons == null ? Math.max(0, mine.lastTons || h * 0.15) : tons;
        const deepest = mine.levels.filter(l => l.driven).length;
        // (a pithead bloomery burns wood for its charcoal)
        const rec = C.smelt.charcoal || {};
        const smeltWood = mine.smelter && kd.smelts ? Math.min(_num(C.projects.smelter && C.projects.smelter.cap, 5), t) / Math.max(1, _num(rec.ore, 4)) * _num(rec.fuel) * _num(rec.woodPerFuel) : 0;
        return {
            wood: t * _num(kd.props) * (1 + _num(C.propDepth) * (deepest - 1)) + smeltWood,
            [C.light.good]: kd.open ? 0 : h * _num(C.light.perHand),
            tools: h * _num(C.tool.wearPerHand) * _num(Concessions.rate(mine.pace).wear, 1),
        };
    },

    _restock(world, player, mine, town) {
        const C = _cfgOf();
        const need = Mineworks.needs(mine);
        for (const g of C.restock) {
            let want = need[g] * _num(C.binDays) - _num(mine.bins[g]);
            // (tools come whole: a pick is bought when the last is worn out)
            if (g === 'tools' && _num(mine.bins[g]) < 1 && need[g] > 0) want = Math.max(want, 1);
            if (want > 0.01) Mineworks._buy(world, player, mine, town, g, want);
        }
        // No lamp oil to be had: the men light the pit with what the market has (candles, torches, tallow, pine-knots)
        const lg = C.light.good;
        let measures = _num(mine.bins[lg]);
        const wantM = need[lg] * _num(C.binDays);
        for (const [alt, per] of Object.entries(C.light.alt || {})) measures += _num(mine.bins[alt]) / Math.max(0.01, _num(per, 1));
        if (wantM > 0 && measures < wantM * 0.5) {
            for (const [alt, per] of Object.entries(C.light.alt || {})) {
                const short = (wantM - measures) * _num(per, 1);
                if (!(short > 0.01)) break;
                const got = Mineworks._buy(world, player, mine, town, alt, short);
                measures += got / Math.max(0.01, _num(per, 1));
            }
        }
    },

    /** Quote of a project: { ok, reason, gold, goods, days }. */
    quote(world, player, mine, what) {
        const C = _cfgOf();
        const P = C.projects[what];
        if (!P) return { ok: false, reason: 'Unknown work.' };
        let gold = _num(P.gold), days = _num(P.days);
        const goods = { ...(P.goods || {}) };
        if (what === 'sink') {
            const next = mine.levels.find(l => !l.driven);
            if (!next) return { ok: false, reason: 'The workings are as deep as the seams go.' };
            gold += _num(P.goldPerLevel) * (next.n - 1);
            days += _num(P.daysPerLevel) * (next.n - 1);
            for (const [g, n] of Object.entries(P.goodsPerLevel || {})) goods[g] = _num(goods[g]) + n * (next.n - 1);
        } else if (what === 'pump') {
            if (mine.pumps >= _num(P.max, 3)) return { ok: false, reason: 'The pumps are the best there are.' };
            const m = P.marks[mine.pumps];
            gold = _num(m.gold); days = _num(m.days);
            Object.assign(goods, m.goods);
        } else if (what === 'vent') {
            if (mine.vents >= _num(P.max, 2)) return { ok: false, reason: 'Air shafts enough.' };
        } else if (what === 'adit' && mine.adit) return { ok: false, reason: 'The adit is cut.' };
        else if (what === 'safety' && mine.safety) return { ok: false, reason: 'The men have safety lamps.' };
        else if (what === 'smelter') {
            const kd = C.kinds[mine.kind] || {};
            if (!kd.smelts) return { ok: false, reason: 'This ore wants no bloomery.' };
            if (mine.smelter) return { ok: false, reason: 'The smelter stands.' };
        }
        // (a quarry's benches are cut, not sunk)
        if (what === 'sink' && (C.kinds[mine.kind] || {}).open) { gold = Math.round(gold * 0.5); days = Math.round(days * 0.6); for (const k of Object.keys(goods)) goods[k] = Math.ceil(goods[k] * 0.5); }
        for (const k of Object.keys(goods)) if (!(goods[k] > 0)) delete goods[k];
        if (mine.projects.some(p => p.what === what)) return { ok: false, reason: 'That work is under way.', gold, goods, days };
        if (mine.st === 'closed') return { ok: false, reason: 'The works is closed.', gold, goods, days };
        if (_num(player.gold) < gold) return { ok: false, reason: `You need ${gold} gold.`, gold, goods, days };
        return { ok: true, gold, goods, days };
    },

    /** Begin a project: the gold goes to the town's craftsmen, the goods come out of the bins and the market. */
    build(player, world, mineId, what) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const q = Mineworks.quote(world, player, mine, what);
        if (!q.ok) return { success: false, reason: q.reason };
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site.h);
        // The goods first: from the bins, then the market; refused whole if the town cannot supply them
        const short = {};
        for (const [g, n] of Object.entries(q.goods)) {
            const have = _num(mine.bins[g]) + _num(player.inventory && player.inventory[g]);
            if (have + 1e-6 < n) {
                const room = Mineworks._sources(world, mine).reduce((a, t) => a + Math.max(0, SettlementMarket.stock(t, g)), 0);
                if (!SettlementMarket.tracks(g) || room + have + 1e-6 < n) short[g] = n - have - room;
            }
        }
        if (Object.keys(short).length) {
            const g = Object.keys(short)[0];
            return { success: false, reason: `${home.name}'s market cannot spare the ${Concessions.goodName(g).toLowerCase()}.` };
        }
        // (afford it before anything is taken from the market)
        let est = q.gold;
        for (const [g, n] of Object.entries(q.goods)) est += Math.max(0, n - _num(mine.bins[g]) - _num(player.inventory && player.inventory[g])) * Mineworks.price(world, home, g);
        if (_num(player.gold) < est) return { success: false, reason: `You need about ${Math.ceil(est)} gold with the goods.` };
        let spend = q.gold;
        for (const [g, n] of Object.entries(q.goods)) {
            const have = _num(mine.bins[g]);
            const useBin = Math.min(have, n);
            mine.bins[g] = Math.round((have - useBin) * 100) / 100;
            let need = n - useBin;
            // (what you carry to the pit comes first)
            const carried = Math.min(need, Math.floor(_num(player.inventory && player.inventory[g])));
            if (carried > 0) {
                player.inventory[g] -= carried;
                if (player.inventory[g] <= 0) delete player.inventory[g];
                need -= carried;
            }
            for (const t of Mineworks._sources(world, mine)) {
                if (!(need > 1e-6)) break;
                const got = SettlementMarket.take(t, g, need);
                spend += _r2(got * Mineworks.price(world, t, g));
                need -= got;
            }
        }
        spend = _r2(spend);
        spend = Math.min(spend, Math.max(0, Utils.centsDown(_num(player.gold))));
        player.gold = _r2(_num(player.gold) - spend);
        Ledger.record(player, 'concessions', -spend);
        Economy.payTown(home, spend);
        mine.ledger.works = _r2(_num(mine.ledger.works) + spend);
        mine.projects.push({ what, due: _day(world) + q.days });
        return { success: true, spent: spend, days: q.days };
    },

    _finish(world, mine, pr, out) {
        const C = _cfgOf();
        const label = (C.projects[pr.what] || {}).label || pr.what;
        if (pr.what === 'sink') {
            const next = mine.levels.find(l => !l.driven);
            if (next) next.driven = true;
        } else if (pr.what === 'pump') mine.pumps++;
        else if (pr.what === 'adit') mine.adit = true;
        else if (pr.what === 'vent') mine.vents++;
        else if (pr.what === 'safety') mine.safety = true;
        else if (pr.what === 'smelter') mine.smelter = true;
        Mineworks._log(world, `${label} finished at the works near ${Mineworks._placeName(world, mine)}.`);
        out.notices.push({ icon: '⛏️', title: 'Works Finished', text: `${label} is finished at your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${Mineworks._placeName(world, mine)}.`, type: 'success' });
    },

    _placeName(world, mine) {
        const site = Hinterland.site(world, mine.site);
        const t = site ? _town(world, site.h) : null;
        return t ? t.name : 'the hills';
    },

    // ── The day ───────────────────────────────────────────

    /**
     * One day of every works (a single pass, cheap with few mines). With no
     * player (the interregnum) the pits stand idle: nothing is dug, paid or
     * bought until an heir takes up the keys. → { notices, news }
     */
    processDay(world, player = null) {
        const out = { notices: [], news: [] };
        const st = world && _obj(world.mineworks);
        if (!st || !st.mines.length || !player) return out;
        const day = _day(world);
        if (st.lastDay === day) return out;
        st.lastDay = day;
        for (const mine of st.mines) {
            if (mine.st === 'closed' || mine.st === 'lost') continue;
            try { Mineworks._mineDay(world, player, mine, day, out); } catch (e) { Mineworks._fault(world, mine, e); }
        }
        if (day % _num(_cfgOf().town.every, 30) === 0) Mineworks._townsMonth(world, day);
        return out;
    },

    _fault(world, mine, e) {
        mine.fault = String(e && e.message ? e.message : e).slice(0, 120);
    },

    _mineDay(world, player, mine, day, out) {
        const C = _cfgOf();
        const site = Hinterland.site(world, mine.site);
        const home = site ? _town(world, site.h) : null;
        if (!site || !home) { Mineworks._end(world, mine, 'lost', out); return; }
        // An heir takes up the keys
        if (mine.heldBy !== (player.name || 'you')) Mineworks._inherit(world, player, mine, site, home, out);
        // The right to dig: a lease still the player's; a claim the crown has not seized
        if (mine.tenure === 'lease') {
            const c = Concessions.onSite(world, site);
            if (!c || c.holder !== 'player') { Mineworks._end(world, mine, 'lost', out, 'The lease is gone: the works is shut.'); return; }
        } else if (day % 7 === 3 && Mineworks._seized(world, player, mine, site, home, day, out)) return;
        if (site.st === 'exhausted') { Mineworks._end(world, mine, 'closed', out, 'The seams are worked out: the works is shut.'); return; }

        const { folk, list: crew } = Mineworks.crew(world, mine);
        const mgrSkill = Mineworks.managerSkill(world, mine);
        const supervised = mgrSkill > 0 || Mineworks._near(world, player, site);
        site.hire = crew.length;
        Mineworks._sync(mine, site);

        // Projects falling due
        for (const pr of mine.projects.slice()) if (day >= pr.due) { Mineworks._finish(world, mine, pr, out); mine.projects.splice(mine.projects.indexOf(pr), 1); }

        // The ground: water and air
        const cal = _calamities(world, site.q, site.r, day);
        Mineworks._water(world, mine, crew.length, cal, day);
        const air = Mineworks._airOf(mine);

        // Weekly pay and supplies
        if (day % _num(C.payEvery, 7) === mine.slot) Mineworks._payday(world, player, mine, crew, folk, home, day, out);
        if ((supervised && (day + mine.slot) % 7 === 0) || day === mine.opened) Mineworks._restock(world, player, mine, home);

        // Rescue
        if (mine.trapped) Mineworks._rescueDay(world, player, mine, crew, folk, home, day, out);

        // The strike
        let working = crew.filter(p => !(mine.trapped && mine.trapped.ids.includes(p.id)));
        if (mine.strike) {
            Mineworks._strikeDay(world, player, mine, crew, folk, home, day, out);
            working = [];
        }
        // Pump hands are taken off the face
        const pumpMen = Math.min(working.length, mine.pumps ? _num(C.projects.pump.marks[mine.pumps - 1].hands) : 0);
        const smelterMen = mine.smelter && working.length > pumpMen ? 1 : 0;
        const diggers = Math.max(0, working.length - pumpMen - smelterMen);

        // Dig
        const dug = Mineworks._dig(world, mine, site, working, diggers, home, air, cal, supervised, day);
        mine.lastTons = dug.tons;
        if (dug.tons > 0) {
            for (const p of working) p.mineXp = _num(p.mineXp) + 1;
            if (mine.manager) { const mp = folk && Townsfolk.get(folk, mine.manager.id); if (mp) mp.mineXp = _num(mp.mineXp) + 0.5; }
        }

        // Accidents
        if (working.length && !mine.trapped) Mineworks._hazards(world, player, mine, site, home, working, folk, dug, air, cal, supervised, mgrSkill, day, out);

        // Smelting and the weekly sale
        if (mine.smelter) Mineworks._smelt(world, mine, home);
        Mineworks._morale(world, mine, crew, air, day);
        if ((day + mine.slot) % 7 === 0) Mineworks._sell(world, player, mine, site, home, day, out);

        // Worked out
        if (dug.gone === 'exhausted') {
            Concessions._exhausted(world, player, site, home, day, out);
            Mineworks._end(world, mine, 'closed', out, `Your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name} is worked out.`);
        }
        // News of a fall in the seams (running low)
        if (mine.st === 'working' && Hinterland.reserveFrac(site) < 0.15 && !mine.lowWarned) {
            mine.lowWarned = true;
            out.notices.push({ icon: '🕳️', title: 'Seams Failing', text: `The seams of your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name} are nearly spent.`, type: 'warning' });
        }
    },

    _near(world, player, site) {
        const R = _num(_cfgOf().watchRange, 6);
        try { return Hex.wrappingDistance(player.q, player.r, site.q, site.r, world.width || 0) <= R; } catch (e) { return false; }
    },

    _end(world, mine, how, out, text = null) {
        mine.st = how;
        mine.endDay = _day(world);
        const site = Hinterland.site(world, mine.site);
        if (site && site.mw === mine.id) site.mw = null;
        const { folk, list } = Mineworks.crew(world, mine);
        for (const p of list) TownJobs.dismiss(world, folk, p, how === 'lost' ? 'dismissed' : 'unpaid', null);
        if (mine.manager) Mineworks.dismissManager(null, world, mine.id);
        mine.crew = [];
        if (site) site.hire = 0;
        if (text) out.notices.push({ icon: '🕳️', title: 'Works Shut', text, type: 'warning' });
        Mineworks._log(world, text || 'The works is shut.');
    },

    // ── Ground ────────────────────────────────────────────

    _water(world, mine, hands, cal, day) {
        const W = _cfgOf().water;
        const wet = 1 + _num(W.wetSwing) * Math.sin((day / 360) * Math.PI * 2 - 1);
        let flood = 1;
        for (const c of cal) if (c.kind === 'flood') flood += _num(c.severity, 0.5) * 2;
        const lift = mine.pumps ? _num(_cfgOf().projects.pump.marks[mine.pumps - 1].lift) : 0;
        const bail = hands > 0 ? _num(W.bail) : 0;
        const adit = mine.adit ? _num(_cfgOf().projects.adit.lift) : 0;
        const spring = mine.spring * (mine.adit ? _num(W.aditSpringCut, 0.5) : 1);
        let pumpLeft = lift;
        const driven = mine.levels.filter(l => l.driven);
        // (the pumps work from the bottom up: the deepest level first)
        for (let i = driven.length - 1; i >= 0; i--) {
            const L = driven[i];
            const inflow = spring * wet * flood * (1 + _num(W.deep) * (L.n - 1));
            let drain = bail;
            if (L.n <= _num(_cfgOf().projects.adit.floorLevels, 2)) drain += adit;
            const take = Math.min(pumpLeft, Math.max(0, L.water + inflow - drain));
            pumpLeft -= take;
            drain += take;
            L.water = _clamp(Math.round((L.water + inflow - drain) * 1000) / 1000, 0, 1);
            if (!L.flooded && L.water >= _num(W.floodAt)) L.flooded = true;
            else if (L.flooded && L.water <= _num(W.dryAt)) L.flooded = false;
        }
    },

    /** Foul air of the deepest worked level 0..1. */
    _airOf(mine) {
        const A = _cfgOf().air;
        const kd = _cfgOf().kinds[mine.kind] || {};
        const driven = mine.levels.filter(l => l.driven);
        const n = driven.length;
        const a = _num(kd.air) * (0.5 + 0.25 * n) - _num(A.vent) * mine.vents - (mine.adit ? _num(A.adit) : 0);
        return _clamp(a, 0, 1);
    },

    // ── Digging ───────────────────────────────────────────

    /**
     * The day's digging: tons drawn from the shallowest worked seams, the
     * goods landing in the pithead stock, supplies burnt and tools worn.
     * → { tons, units, good, gone }.
     */
    _dig(world, mine, site, working, diggers, home, air, cal, supervised, day) {
        const C = _cfgOf();
        const kd = C.kinds[mine.kind] || {};
        const out = { tons: 0, units: 0, good: kd.good, gone: null };
        if (mine.st === 'closed' || !diggers) return out;
        // (storms and frosts stop the open workings; a flooded drift stops the face)
        if (kd.open && cal.some(c => (c.kind === 'storm' || c.kind === 'frost') && _num(c.severity, 0.5) >= 0.5)) return out;
        if (_num(mine.idleUntil) > day) return out;
        const open = mine.levels.filter(l => l.driven && !l.flooded && l.seams.some(s => s.rem > 0.01));
        if (!open.length) { mine.st = mine.levels.some(l => l.driven && l.flooded) ? 'flooded' : mine.levels.some(l => !l.driven) ? 'deeper' : 'working'; return out; }
        mine.st = 'working';
        if (air >= _num(C.air.deadly)) return out;
        // Light: no oil, no work underground
        const need = Mineworks.needs(mine, working.length, null);
        const lg = C.light.good;
        let lightF = 1;
        if (!kd.open) {
            const want = working.length * _num(C.light.perHand);
            const have = _num(mine.bins[lg]);
            const useOil = Math.min(have, want);
            mine.bins[lg] = Math.max(0, Math.round((have - useOil) * 1000) / 1000);
            // (what stands in for oil, at its measures)
            let rest = want - useOil;
            for (const [alt, per] of Object.entries(C.light.alt || {})) {
                if (!(rest > 1e-9)) break;
                const units = Math.min(_num(mine.bins[alt]), rest * _num(per, 1));
                mine.bins[alt] = Math.max(0, Math.round((_num(mine.bins[alt]) - units) * 1000) / 1000);
                rest -= units / Math.max(0.01, _num(per, 1));
            }
            lightF = want > 0 ? _clamp(1 - Math.max(0, rest) / want, 0, 1) : 1;
            if (lightF <= 0) { mine.dark = true; return out; }
        }
        mine.dark = false;
        const skill = working.reduce((a, p) => a + Mineworks.skillOf(p), 0) / Math.max(1, working.length);
        const stoneDef = kd.open ? (C.stones.find(s => s.id === mine.stone) || { per: 1, good: kd.good }) : null;
        const hk = Hinterland.kind(mine.kind);
        const per = Math.max(_num(C.perHandMin, 0.04), (_num(hk.goods[0] && hk.goods[0][1]) / Math.max(1, hk.hands)) * _num(C.boost, 1.3)) * (stoneDef ? _num(stoneDef.per, 1) : 1) * (kd.ratio ? _num(kd.ratio, 1) : 1);
        const rt = Concessions.rate(mine.pace);
        // Water on the working levels slows the men
        const deep = open[open.length - 1];
        const waterF = 1 - 0.7 * _clamp((deep.water - _num(C.water.slowAt)) / (1 - _num(C.water.slowAt)), 0, 1);
        const airF = 1 - 0.6 * _clamp((air - _num(C.air.dull)) / Math.max(0.01, _num(C.air.deadly) - _num(C.air.dull)), 0, 1);
        const toolF = mine.wear <= _num(C.tool.slowAt) ? 1 : _clamp(1 - (mine.wear - _num(C.tool.slowAt)) * 0.5, _num(C.tool.minF), 1);
        const moraleF = 0.75 + 0.25 * mine.morale;
        const watchF = supervised ? 1 : 0.85;
        const depthF = 1 - 0.04 * (open.length - 1);
        let tons = diggers * per * Hinterland.yieldOf(site) * (0.85 + 0.4 * skill) * waterF * airF * toolF * moraleF * watchF * depthF * _num(rt.out, 1) * lightF;
        tons = Math.min(tons, _num(site.res));
        // The seams, shallowest first
        let take = tons;
        let units = 0;
        for (const L of open) {
            for (const s of L.seams) {
                if (take <= 0) break;
                const t = Math.min(take, s.rem);
                if (t <= 0) continue;
                s.rem = Math.round((s.rem - t) * 100) / 100;
                units += t * s.grade;
                take -= t;
            }
            if (take <= 0) break;
        }
        const dugTons = tons - take;
        if (dugTons <= 0) return out;
        // Props
        const propsWant = dugTons * _num(kd.props) * (1 + _num(C.propDepth) * (open.length - 1));
        const haveW = _num(mine.bins.wood);
        const usedW = Math.min(haveW, propsWant);
        mine.bins.wood = Math.round((haveW - usedW) * 100) / 100;
        mine.propsF = propsWant > 0 ? usedW / propsWant : 1;
        // Tools
        mine.wear = _num(mine.wear) + working.length * _num(C.tool.wearPerHand) * _num(rt.wear, 1);
        if (mine.wear >= 1) {
            if (_num(mine.bins.tools) >= 1) { mine.bins.tools = Math.round((mine.bins.tools - 1) * 100) / 100; mine.wear -= 1; }
        }
        // Draw the deposit down (the seams and the site's reserve together)
        const before = _num(site.res);
        out.gone = Hinterland.deplete(site, dugTons, Math.max(1, _num(rt.wear, 1)));
        // (a hard pace wastes some of the vein: the site draws more than the seams gave)
        const drew = before - _num(site.res);
        if (drew > dugTons + 0.01) Mineworks._wasteSeams(mine, drew - dugTons);
        out.tons = dugTons;
        out.units = units;
        const good = stoneDef ? stoneDef.good : kd.good;
        out.good = good;
        mine.stock[good] = Math.round((_num(mine.stock[good]) + units) * 100) / 100;
        mine.ledger.dug = Math.round((_num(mine.ledger.dug) + units) * 100) / 100;
        mine.week.dug += units;
        mine.week.base += units * Concessions.basePrice(good);
        site.out = Math.round(units * 100) / 100;
        site.day = day;
        return out;
    },

    /** A hard pace wastes ore left in the ground (the seams lose the extra the site drew). */
    _wasteSeams(mine, waste) {
        let left = waste;
        for (const L of mine.levels) for (const s of L.seams) {
            if (left <= 0) return;
            const t = Math.min(left, s.rem);
            s.rem = Math.round((s.rem - t) * 100) / 100;
            left -= t;
        }
    },

    // ── Accidents ─────────────────────────────────────────

    _hazards(world, player, mine, site, home, working, folk, dug, air, cal, supervised, mgrSkill, day, out) {
        const C = _cfgOf();
        const H = C.hazard;
        const kd = C.kinds[mine.kind] || {};
        const seed = Hinterland.seed(world);
        const n = mine.levels.filter(l => l.driven).length;
        const depthM = 1 + _num(H.depthK) * (n - 1);
        const skill = working.reduce((a, p) => a + Mineworks.skillOf(p), 0) / Math.max(1, working.length);
        const pace = _num(H.pace[mine.pace], 1);
        let mult = depthM * pace * (1 - _num(H.skill) * skill) * (mgrSkill ? 1 - (1 - _num(H.manager)) * mgrSkill : 1) * (supervised ? 1 : _num(H.unwatched));
        const propsF = dug.tons > 0 ? _clamp(_num(mine.propsF, 1), 0, 1) : 1;
        let quake = 1;
        for (const c of cal) if (c.kind === 'earthquake' || c.kind === 'landslide') quake += _num(c.severity, 0.5) * 4;
        const key = `${seed}:${mine.id}:${day}`;
        // A cave-in
        const pCave = _num(H.collapse) * _num(kd.collapse, 1) * mult * quake * (1 + (_num(H.unpropped) - 1) * (1 - propsF)) * (kd.open ? 1 : 1);
        if (dug.tons > 0 && _roll(`mw:cave:${key}`) < pCave) { Mineworks._caveIn(world, player, mine, site, home, working, folk, day, out, quake > 1.5 ? 'an earth tremor brings the roof down' : null); return; }
        // An inrush of water
        const deepest = mine.levels.filter(l => l.driven).pop();
        const pIn = _num(H.inrush) * mult * (deepest && deepest.water > 0.6 ? 3 : 1) * (kd.open ? 0.3 : 1) * (1 + (cal.some(c => c.kind === 'flood') ? 2 : 0));
        if (_roll(`mw:inrush:${key}`) < pIn) { Mineworks._inrush(world, player, mine, site, home, working, folk, day, out); return; }
        // Firedamp
        if (kd.gas && air > _num(C.air.dampAt)) {
            const p = _num(H.damp) * ((air - _num(C.air.dampAt)) / (1 - _num(C.air.dampAt))) * mult * (mine.safety ? _num(H.safetyLamp) : 1);
            if (_roll(`mw:damp:${key}`) < p) Mineworks._blast(world, player, mine, site, home, working, folk, day, out);
        }
    },

    /** The fate of the unlucky: `n` real townsfolk of the working crew die; the rest come away. */
    _kill(world, mine, home, folk, victims, why, day) {
        const dead = [];
        for (const p of victims) {
            Townsfolk._die(folk, p, day, why, world);
            if (p.job && p.job.employer === 'player') p.job = { id: p.job.prev || 'labourer', rank: 'journeyman', since: day };
            dead.push(p);
        }
        mine.crew = mine.crew.filter(id => !dead.some(p => p.id === id));
        for (const p of dead) mine.deaths.push({ day, name: Townsfolk.name(p), why });
        if (mine.deaths.length > 40) mine.deaths.splice(0, mine.deaths.length - 40);
        mine.ledger.deaths += dead.length;
        return dead;
    },

    /** Widows' pay: compensation of `widowDays` wages goes to each dead man's purse (the heir inherits it). */
    _compensate(player, world, mine, folk, dead) {
        const days = _num(_cfgOf().rescue.widowDays);
        let paid = 0;
        for (const p of dead) {
            const want = _r2(mine.wage * days);
            const can = Math.min(want, Utils.centsDown(Math.max(0, _num(player.gold))));
            if (can <= 0) continue;
            player.gold = _r2(_num(player.gold) - can);
            Ledger.record(player, 'concessions', -can);
            // (paid to the family: the dead man's heir, else the town: Townsfolk.leavePurse)
            Townsfolk.purse(folk, p, world);
            p.purse = _r2(_num(p.purse) + can);
            Townsfolk.leavePurse(folk, p, world, _day(world));
            paid += can;
        }
        mine.ledger.works = _r2(_num(mine.ledger.works) + paid);
        return paid;
    },

    _victims(world, mine, working, k, tag) {
        const sorted = working.slice().sort((a, b) => _roll(`mw:v:${mine.id}:${tag}:${a.id}`) - _roll(`mw:v:${mine.id}:${tag}:${b.id}`));
        return sorted.slice(0, Math.min(k, sorted.length));
    },

    _pick(range, roll) {
        const [lo, hi] = Array.isArray(range) ? range : [1, 3];
        return Math.max(1, Math.round(lo + roll * Math.max(0, hi - lo)));
    },

    _accidentNews(world, mine, site, home, n, cause, day, out, player) {
        const kd = Hinterland.kind(mine.kind);
        const h = Hinterland.record(world, { key: `accident:${site.id}:${day}`, kind: 'accident', place: home.name, site: kd.name, n, cause, q: site.q, r: site.r, kingdomId: home.kingdom || null, own: true, holder: player.name || 'you' });
        if (h) out.news.push(h);
        home.happiness = _clamp(_num(home.happiness, 50) - Math.min(8, 1 + n), 0, 100);
        if (home.kingdom) {
            if (!player.reputation) player.reputation = {};
            player.reputation[home.kingdom] = _clamp(_num(player.reputation[home.kingdom]) - Math.min(4, n), -100, 100);
        }
        mine.morale = _clamp(mine.morale - 0.12, 0, 1);
        mine.ledger.accidents++;
        mine.lastDeath = day;
    },

    _caveIn(world, player, mine, site, home, working, folk, day, out, because = null) {
        const H = _cfgOf().hazard;
        const caught = Math.min(working.length, Mineworks._pick(H.caught, _roll(`mw:cn:${mine.id}:${day}`)));
        const victims = Mineworks._victims(world, mine, working, caught, `cave${day}`);
        const killN = Math.min(victims.length, Math.max(0, Math.round(victims.length * _num(H.deadShare))));
        const dead = Mineworks._kill(world, mine, home, folk, victims.slice(0, killN), 'a fall of rock in the mine', day);
        const trapped = victims.slice(killN);
        Mineworks._compensate(player, world, mine, folk, dead);
        const deepest = mine.levels.filter(l => l.driven).length;
        mine.trapped = trapped.length ? { ids: trapped.map(p => p.id), since: day, progress: 0, level: deepest, volunteers: 0 } : null;
        mine.idleUntil = day + _num(H.idleDays);
        Mineworks._accidentNews(world, mine, site, home, dead.length + trapped.length, 'cave-in', day, out, player);
        Mineworks._log(world, `A fall at the works near ${home.name}: ${dead.length} dead, ${trapped.length} trapped.`);
        out.notices.push({ icon: '💥', title: 'Cave-In', text: `${because ? `${because[0].toUpperCase()}${because.slice(1)}: ` : 'A gallery falls in: '}${dead.length} miners killed${trapped.length ? `, ${trapped.length} trapped behind the fall (dig them out!)` : ''} at your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name}.`, type: 'error' });
    },

    _inrush(world, player, mine, site, home, working, folk, day, out) {
        const H = _cfgOf().hazard;
        const k = Mineworks._pick(H.inrushKilled, _roll(`mw:ik:${mine.id}:${day}`));
        const dead = Mineworks._kill(world, mine, home, folk, Mineworks._victims(world, mine, working, k, `flood${day}`), 'drowned in the mine', day);
        Mineworks._compensate(player, world, mine, folk, dead);
        const deepest = mine.levels.filter(l => l.driven).pop();
        if (deepest) { deepest.water = 1; deepest.flooded = true; }
        mine.idleUntil = day + _num(H.idleDays);
        Mineworks._accidentNews(world, mine, site, home, dead.length, 'flood', day, out, player);
        Mineworks._log(world, `Water breaks into the works near ${home.name}: ${dead.length} drowned.`);
        out.notices.push({ icon: '🌊', title: 'Inrush', text: `Water bursts into the deep drift of your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name}: ${dead.length} drowned. It will want pumping.`, type: 'error' });
    },

    _blast(world, player, mine, site, home, working, folk, day, out) {
        const H = _cfgOf().hazard;
        const k = Mineworks._pick(H.dampKilled, _roll(`mw:dk:${mine.id}:${day}`));
        const dead = Mineworks._kill(world, mine, home, folk, Mineworks._victims(world, mine, working, k, `damp${day}`), 'burned by firedamp', day);
        Mineworks._compensate(player, world, mine, folk, dead);
        mine.idleUntil = day + _num(H.idleDays);
        Mineworks._accidentNews(world, mine, site, home, dead.length, 'firedamp', day, out, player);
        Mineworks._log(world, `Firedamp at the works near ${home.name}: ${dead.length} burned.`);
        out.notices.push({ icon: '🔥', title: 'Firedamp', text: `The foul air of your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name} takes fire: ${dead.length} dead.${mine.safety ? '' : ' Safety lamps and a vent shaft would help.'}`, type: 'error' });
    },

    // ── Rescue ────────────────────────────────────────────

    /** Pay volunteers to dig out the trapped (they add to the crew's own work today). */
    rescue(player, world, mineId, n = 8) {
        const mine = Mineworks.get(world, mineId);
        if (!mine || !mine.trapped) return { success: false, reason: 'No one is trapped.' };
        const R = _cfgOf().rescue;
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site.h);
        const cost = _r2(n * mine.wage * _num(R.volunteerPay));
        if (_num(player.gold) < cost) return { success: false, reason: `Volunteers want ${cost} gold.` };
        player.gold = _r2(_num(player.gold) - cost);
        Ledger.record(player, 'concessions', -cost);
        Economy.payTown(home, cost);
        mine.ledger.works = _r2(_num(mine.ledger.works) + cost);
        mine.trapped.volunteers = n;
        return { success: true, spent: cost };
    },

    _rescueDay(world, player, mine, crew, folk, home, day, out) {
        const R = _cfgOf().rescue;
        const t = mine.trapped;
        const free = crew.filter(p => !t.ids.includes(p.id)).length;
        t.progress += free * _num(R.perHand) + t.volunteers * _num(R.volunteerRate) * (t.volunteers > 0 ? 1 : 0);
        t.volunteers = 0;
        const need = _num(R.base) + _num(R.perLevel) * t.level;
        const age = day - t.since;
        // (the trapped die by the day once past the grace)
        if (age > _num(R.grace)) {
            const gone = [];
            for (const id of t.ids) if (_roll(`mw:rd:${mine.id}:${id}:${day}`) < _num(R.dieDay)) {
                const p = Townsfolk.get(folk, id);
                if (p && Townsfolk.isHere(p)) gone.push(p);
            }
            if (gone.length) {
                const dead = Mineworks._kill(world, mine, home, folk, gone, 'smothered behind a fall of rock', day);
                Mineworks._compensate(player, world, mine, folk, dead);
                t.ids = t.ids.filter(id => !dead.some(p => p.id === id));
                Mineworks._log(world, `${dead.length} trapped miners die before they can be reached.`);
            }
        }
        if (t.progress >= need || !t.ids.length) {
            const saved = t.ids.filter(id => { const p = Townsfolk.get(folk, id); return p && Townsfolk.isHere(p); }).length;
            if (saved) {
                mine.morale = _clamp(mine.morale + 0.1, 0, 1);
                out.notices.push({ icon: '🙏', title: 'Rescued', text: `${saved} trapped miners are dug out alive at your works near ${home.name}.`, type: 'success' });
                Mineworks._log(world, `${saved} trapped miners dug out alive.`);
            }
            mine.trapped = null;
        }
    },

    // ── Pay, morale, strikes ──────────────────────────────

    _payday(world, player, mine, crew, folk, home, day, out) {
        const C = _cfgOf();
        let due = mine.owedWages;
        for (const p of crew) due += mine.wage * _num(C.payEvery, 7) * (mine.strike ? 0 : 1);
        const mgrP = mine.manager && folk ? Townsfolk.get(folk, mine.manager.id) : null;
        const mgrDue = mgrP && Townsfolk.isHere(mgrP) ? mine.wage * _num(C.wage.managerX) * _num(C.payEvery, 7) : 0;
        due = _r2(due + mgrDue);
        const can = Math.min(due, Utils.centsDown(Math.max(0, _num(player.gold))));
        if (due <= 0) { mine.lateDays = 0; return; }
        const share = due > 0 ? can / due : 1;
        if (can > 0) {
            player.gold = _r2(_num(player.gold) - can);
            Ledger.record(player, 'concessions', -can);
            // (each person's pay into their own purse)
            const each = crew.length ? (can - mgrDue * share) / crew.length : 0;
            for (const p of crew) { Townsfolk.purse(folk, p, world); p.purse = _r2(_num(p.purse) + each); if (p.job) p.job.paid = day; }
            if (mgrP && mgrDue > 0) { Townsfolk.purse(folk, mgrP, world); mgrP.purse = _r2(_num(mgrP.purse) + mgrDue * share); if (mgrP.job) mgrP.job.paid = day; }
            mine.ledger.wages = _r2(_num(mine.ledger.wages) + can);
        }
        mine.owedWages = _r2(due - can);
        if (mine.owedWages > 0.01) {
            mine.lateDays += _num(C.payEvery, 7);
            if (mine.owedSince == null) mine.owedSince = day;
            out.notices.push({ icon: '💰', title: 'Wages Late', text: `You cannot pay the hands of your works near ${home.name}: ${Utils.formatGold(mine.owedWages)}g owing.`, type: 'warning' });
        } else { mine.lateDays = 0; mine.owedSince = null; }
    },

    _morale(world, mine, crew, air, day) {
        const M = _cfgOf().morale;
        const site = Hinterland.site(world, mine.site);
        const fair = Mineworks.fairWage(world, _town(world, site && site.h));
        const deep = mine.levels.filter(l => l.driven).pop();
        const rt = Concessions.rate(mine.pace);
        let target = 0.65 + _num(M.payK) * (mine.wage / Math.max(0.01, fair) - 1)
            - (mine.lateDays > 0 ? _num(M.late) * Math.min(3, 1 + mine.lateDays / 14) : 0)
            - _num(M.air) * _clamp((air - _num(_cfgOf().air.dull)) / 0.5, 0, 1)
            - _num(M.water) * _clamp(((deep ? deep.water : 0) - 0.5) / 0.5, 0, 1)
            - (mine.lastDeath != null && day - mine.lastDeath < 30 ? _num(M.deaths) : 0)
            - (mine.pace === 'hard' ? _num(M.hard) : 0) - _num(rt.unrest) * 0.2
            + (mine.manager ? _num(M.manager) : 0) + (mine.dark ? -0.1 : 0);
        target = _clamp(target, 0, 1);
        mine.morale = _clamp(Math.round((mine.morale + (target - mine.morale) * _num(M.ease)) * 1000) / 1000, 0, 1);
        if (!mine.strike && crew.length) {
            mine.lowDays = mine.morale < _num(M.strikeBelow) ? mine.lowDays + 1 : 0;
            if (mine.lowDays >= _num(M.strikeDays)) {
                mine.strike = { since: day, demand: _r2(Math.max(mine.wage, fair) * _num(M.demand)) };
                mine.lowDays = 0;
                mine.st = 'striking';
                const home = _town(world, site.h);
                if (home) home.happiness = _clamp(_num(home.happiness, 50) - 3, 0, 100);
                Mineworks._log(world, `The hands of the works near ${home ? home.name : '?'} walk out.`);
                Hinterland.record(world, { key: `walkout:${mine.id}:${day}`, kind: 'walkout', place: home ? home.name : '?', site: Hinterland.kind(mine.kind).name, q: site.q, r: site.r, kingdomId: home ? home.kingdom || null : null, own: true });
                mine._struck = true;
            }
        }
    },

    _strikeDay(world, player, mine, crew, folk, home, day, out) {
        if (mine._struck) {
            mine._struck = false;
            out.notices.push({ icon: '✊', title: 'Walk-Out', text: `The hands of your works near ${home.name} have downed tools: they want ${Utils.formatGold(mine.strike.demand)}g a day and their arrears. Settle it or they drift away.`, type: 'error' });
        }
        const M = _cfgOf().morale;
        if (day - mine.strike.since > _num(M.drift)) {
            // The men drift away: most seek other work, the pit stands empty
            const { folk: f2, list } = Mineworks.crew(world, mine);
            for (const p of list) TownJobs.dismiss(world, f2, p, 'unpaid', null);
            mine.crew = [];
            mine.strike = null;
            mine.st = 'working';
            mine.morale = 0.5;
            Mineworks._log(world, `The strikers of the works near ${home.name} have found other work.`);
            out.notices.push({ icon: '🕳️', title: 'The Pit Stands Empty', text: `Your hands near ${home.name} have gone elsewhere. You will have to hire again.`, type: 'warning' });
        }
    },

    /** Meet the strikers: raise the wage to their demand and pay the arrears. */
    settle(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine || !mine.strike) return { success: false, reason: 'No strike.' };
        const cost = _r2(mine.owedWages);
        if (_num(player.gold) < cost) return { success: false, reason: `The arrears are ${cost} gold.` };
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site.h);
        const { folk, list } = Mineworks.crew(world, mine);
        if (cost > 0) {
            player.gold = _r2(_num(player.gold) - cost);
            Ledger.record(player, 'concessions', -cost);
            const each = list.length ? cost / list.length : 0;
            for (const p of list) { Townsfolk.purse(folk, p, world); p.purse = _r2(_num(p.purse) + each); }
            mine.ledger.wages = _r2(_num(mine.ledger.wages) + cost);
            mine.owedWages = 0;
            mine.owedSince = null;
        }
        mine.wage = Math.max(mine.wage, mine.strike.demand);
        mine.strike = null;
        mine.lateDays = 0;
        mine.morale = 0.5;
        mine.st = 'working';
        Mineworks._log(world, `The strike near ${home ? home.name : '?'} is settled.`);
        return { success: true, spent: cost };
    },

    // ── The smelter ───────────────────────────────────────

    /** Bloomery: ore + charcoal (burnt from the works' wood) or coal -> iron, to the smelter's cap a day. */
    _smelt(world, mine, home) {
        const C = _cfgOf();
        const kd = C.kinds[mine.kind] || {};
        if (!kd.smelts) return;
        const ore = _num(mine.stock.ore);
        if (ore < 0.5) return;
        const cap = _num(C.projects.smelter.cap, 5);
        let use = Math.min(ore, cap);
        let recipe = C.smelt.charcoal;
        // Fuel: charcoal from wood in the bins, else coal
        const woodPer = _num(recipe.woodPerFuel);
        const woodHave = _num(mine.bins.wood);
        const fuelByWood = woodPer > 0 ? woodHave / woodPer : 0;
        let fuelKind = 'charcoal';
        if (use / recipe.ore * recipe.fuel > fuelByWood + 0.01) {
            if (_num(mine.bins.coal) >= 0.5) { recipe = C.smelt.coal; fuelKind = 'coal'; }
        }
        let fuelNeed = use / recipe.ore * recipe.fuel;
        const fuelHave = fuelKind === 'coal' ? _num(mine.bins.coal) : fuelByWood;
        if (fuelNeed > fuelHave) { use = fuelHave / recipe.fuel * recipe.ore; fuelNeed = fuelHave; }
        if (use < 0.25) return;
        mine.stock.ore = Math.round((ore - use) * 100) / 100;
        if (fuelKind === 'coal') mine.bins.coal = Math.round((mine.bins.coal - fuelNeed) * 100) / 100;
        else mine.bins.wood = Math.round((woodHave - fuelNeed * woodPer) * 100) / 100;
        const iron = use / recipe.ore * recipe.iron;
        mine.stock.iron = Math.round((_num(mine.stock.iron) + iron) * 100) / 100;
        mine.ledger.smelted = Math.round((_num(mine.ledger.smelted) + iron) * 100) / 100;
        void home;
    },

    /** Buy coal for the smelter's use (a pit's own coal is a separate works). */
    stockFuel(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const site = Hinterland.site(world, mine.site);
        const home = _town(world, site.h);
        const got = Mineworks._buy(world, player, mine, home, 'coal', 20);
        return got > 0 ? { success: true, got } : { success: false, reason: `${home.name} has no coal to sell.` };
    },

    // ── Selling, royalty ──────────────────────────────────

    /** Realm's royalty rate on this mine. */
    royaltyRate(world, mine, home) {
        const C = _cfgOf();
        if (mine.tenure === 'lease') {
            const site = Hinterland.site(world, mine.site);
            const c = site && Concessions.onSite(world, site);
            return _num(c && c.royalty, _num(Concessions.config().royalty, 0.12));
        }
        let r = _num(C.claim.royalty);
        if (home && MerchantPrince.crownInCrisis(world, home)) r *= _num(C.claim.crisisX, 1.6);
        return r;
    },

    /** The mason's yard's weekly demand for dressed stone at a town (units). */
    masonDemand(world, town) {
        const M = _cfgOf().masons;
        let era = 1;
        try {
            const e = town && town.era;
            const id = e && (e.id || e);
            era = _num(M.eraX && M.eraX[id], 1);
        } catch (err) { era = 1; }
        return Math.max(1, _num(town && town.population) * _num(M.perPop, 0.0008) * 7 * era);
    },

    _sell(world, player, mine, site, home, day, out) {
        const C = _cfgOf();
        let revenue = 0;
        const cands = Mineworks._sources(world, mine);
        const sur = 1 - _num(C.haulSurcharge, 0.1);
        const sold = {};
        const stock = mine.stock;
        if (mine.sell !== 'hold') {
            for (const g of Object.keys(stock)) {
                if (!(_num(stock[g]) > 0.05)) continue;
                const base = Concessions.basePrice(g);
                const tracked = SettlementMarket.tracks(g);
                // (the factor works down the towns in reach, best price first, less the haul; each pays out of its own purse)
                const ranked = cands.map(t => {
                    const tt = world.getTile(t.q, t.r);
                    const at = t === home || t === _town(world, site.m) ? 1 : sur;
                    let v;
                    if (g === 'ore') v = base * _num(C.rawOreShare, 0.55);
                    else if (tracked) v = SettlementMarket.value(world, t, tt, g, base, SettlementMarket.stock(t, g) + _num(stock[g]) / 2) * _num(C.sellShare, 0.85);
                    else v = base * _num(C.untrackedShare, 0.85);
                    return { t, v: v * at };
                }).sort((a, b) => b.v - a.v);
                for (const { t: market, v: value } of ranked) {
                    const units = _num(stock[g]);
                    if (!(units > 0.05)) break;
                    // Dressed stone the masons will bear (marble, slate, clay): a weekly cap on the town's use
                    const take = !tracked && g !== 'ore' ? Math.min(units, Mineworks.masonDemand(world, market)) : units;
                    const worth = _r2(take * value);
                    const paid = Economy.drawTown(market, worth);
                    const units2 = worth > 0 ? take * paid / worth : 0;
                    if (!(units2 > 0)) continue;
                    stock[g] = Math.round((units - units2) * 100) / 100;
                    if (tracked) SettlementMarket.add(market, g, units2);
                    else if (g === 'ore') SettlementMarket.add(market, 'iron', units2 / Math.max(1, _num((C.kinds.iron_mine || {}).ratio, 1.33)) * (1 - _num(C.rawSmithLoss, 0.25)));
                    revenue += paid;
                    sold[g] = Math.round((_num(sold[g]) + units2) * 100) / 100;
                }
            }
        }
        revenue = _r2(revenue);
        if (revenue > 0) {
            player.gold = _r2(_num(player.gold) + revenue);
            Ledger.record(player, 'concessions', revenue);
            mine.ledger.revenue = _r2(_num(mine.ledger.revenue) + revenue);
            mine.ledger.sold = Math.round((_num(mine.ledger.sold) + Object.values(sold).reduce((a, b) => a + b, 0)) * 100) / 100;
        }
        mine.lastSold = sold;
        // Royalty on what was dug this week
        const rate = Mineworks.royaltyRate(world, mine, home);
        const due = _r2(mine.week.base * rate + _num(mine.owedRoyalty));
        mine.week.dug = 0;
        mine.week.base = 0;
        const can = Math.min(due, Utils.centsDown(Math.max(0, _num(player.gold))));
        if (can > 0) {
            player.gold = _r2(_num(player.gold) - can);
            Ledger.record(player, 'concessions', -can);
            const realm = Mineworks._realm(world, site);
            if (realm) realm.treasury = _r2(_num(realm.treasury) + can);
            else Economy.payTown(home, can);
            mine.ledger.royalty = _r2(_num(mine.ledger.royalty) + can);
        }
        mine.owedRoyalty = _r2(due - can);
        mine.owedSince = mine.owedRoyalty > 0.01 ? (mine.owedSince == null ? day : mine.owedSince) : (mine.owedWages > 0.01 ? mine.owedSince : null);
        const L = mine.ledger;
        L.net = _r2(L.revenue - L.wages - L.supplies - L.royalty - L.works);
    },

    /** Carry goods from your pack to the works' stores (props, oil, picks, coal). */
    stow(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const site = Hinterland.site(world, mine.site);
        if (!site || !Mineworks._near(world, player, site)) return { success: false, reason: 'You must be at the works.' };
        const C = _cfgOf();
        const goods = [...C.restock, 'coal', ...Object.keys(C.light.alt || {})];
        const put = {};
        for (const g of goods) {
            const n = Math.floor(_num(player.inventory && player.inventory[g]));
            if (n < 1) continue;
            player.inventory[g] -= n;
            if (player.inventory[g] <= 0) delete player.inventory[g];
            mine.bins[g] = Math.round((_num(mine.bins[g]) + n) * 100) / 100;
            put[g] = n;
        }
        return Object.keys(put).length ? { success: true, put } : { success: false, reason: 'You carry nothing the works can use.' };
    },

    /** Haul the pithead stock into your pack (what fits); smelted iron first. */
    collect(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const site = Hinterland.site(world, mine.site);
        if (!site || !Mineworks._near(world, player, site)) return { success: false, reason: 'You must be at the works to load the stock.' };
        const got = {};
        for (const g of Object.keys(mine.stock)) {
            const n = Math.floor(_num(mine.stock[g]));
            if (n < 1) continue;
            const res = PlayerInventory.addItem(player, g, n, { partial: true });
            const k = res && res.added != null ? _num(res.added) : (res && res.success ? n : 0);
            if (k > 0) { mine.stock[g] = Math.round((mine.stock[g] - k) * 100) / 100; got[g] = k; }
        }
        return Object.keys(got).length ? { success: true, got } : { success: false, reason: 'Nothing to load, or no room in your pack.' };
    },

    close(player, world, mineId) {
        const mine = Mineworks.get(world, mineId);
        if (!mine) return { success: false, reason: 'No such works.' };
        const out = { notices: [] };
        Mineworks._end(world, mine, 'closed', out, 'You shut the works.');
        return { success: true };
    },

    // ── The crown ─────────────────────────────────────────

    _seized(world, player, mine, site, home, day, out) {
        const C = _cfgOf().claim;
        const realm = Mineworks._realm(world, site);
        if (!realm) return false;
        const say = (why) => { Mineworks._end(world, mine, 'lost', out, `${realm.name}'s officers seize your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name}: ${why}.`); return true; };
        if (MerchantPrince.hostile(player, world, home)) return say('it is war');
        const mineK = Throne.ruledKingdom(player, world) || (player && player.allegiance && typeof world.getKingdom === 'function' ? world.getKingdom(player.allegiance) : null);
        if (mineK && mineK !== realm && TradePolicy.embargoed(mineK, realm)) return say('there is an embargo');
        if (mine.owedRoyalty > 0 && mine.owedSince != null && day - mine.owedSince > _num(C.grace, 28)) return say('the royalty is unpaid');
        if (!MerchantPrince.inOwnRealm(player, world, home) && MerchantPrince.crownInCrisis(world, home) && _roll(`mw:seize:${Hinterland.seed(world)}:${mine.id}:${day}`) < _num(C.crisisSeize, 0.04)) return say('the crown is in want and claims the regalia of its mines');
        return false;
    },

    /** An heir takes up the keys: the crown's relief, paid or owing. */
    _inherit(world, player, mine, site, home, out) {
        const C = _cfgOf().claim;
        const from = mine.heldBy;
        mine.heldBy = player.name || 'you';
        mine.morale = _clamp(mine.morale - 0.05, 0, 1);
        if (mine.tenure === 'claim') {
            const relief = _r2(_num(C.fee) * _num(C.relief));
            const can = Math.min(relief, Utils.centsDown(Math.max(0, _num(player.gold))));
            if (can > 0) {
                player.gold = _r2(_num(player.gold) - can);
                Ledger.record(player, 'concessions', -can);
                const realm = Mineworks._realm(world, site);
                if (realm) realm.treasury = _r2(_num(realm.treasury) + can);
                else Economy.payTown(home, can);
                mine.ledger.royalty = _r2(_num(mine.ledger.royalty) + can);
            }
            mine.owedRoyalty = _r2(_num(mine.owedRoyalty) + relief - can);
            if (mine.owedRoyalty > 0.01 && mine.owedSince == null) mine.owedSince = _day(world);
        }
        Mineworks._log(world, `The works near ${home.name} passes from ${from} to ${mine.heldBy}.`);
        out.notices.push({ icon: '🗝️', title: 'The Pit Is Yours', text: `Your ${Hinterland.kind(mine.kind).name.toLowerCase()} near ${home.name} passes to you from ${from}: the men look to see what manner of master you will be.`, type: 'info' });
    },

    /** The House ends: every works returns to the crown, its crew sent home. */
    escheat(old, world) {
        const st = world && _obj(world.mineworks);
        let n = 0;
        if (!st) return n;
        const out = { notices: [] };
        for (const m of st.mines) if (m.st !== 'closed' && m.st !== 'lost') { Mineworks._end(world, m, 'lost', out, 'The House has ended: the crown takes the mine.'); n++; }
        return n;
    },

    // ── Mining towns ──────────────────────────────────────

    /** A month's drift of hands: a rich working pit draws people, a failing one loses them. */
    _townsMonth(world, day) {
        const T = _cfgOf().town;
        const C = _cfgOf();
        for (const site of Hinterland.sites(world)) {
            if (site.st !== 'open' || !C.kinds[site.kind] || !(site.res0 > 0) || site.kind === 'quarry') continue;
            const works = Mineworks.onSite(world, site);
            const hands = works ? works.crew.length : _num(site.hire);
            if (!(hands > 0) || !(_num(site.out) > 0)) continue;
            const home = _town(world, site.h);
            if (!home) continue;
            const other = Concessions._nearest(world, home);
            if (!other) continue;
            const f = Hinterland.reserveFrac(site);
            if (f > _num(T.boomAbove, 0.5)) {
                const n = Math.max(1, Math.round(hands * _num(T.boom, 0.15)));
                site.boom = (site.boom || 0) + TownLabour.moveStratum(other, home, 'peasants', n, 60);
            } else if (f < _num(T.dyingBelow, 0.2)) {
                const n = Math.max(1, Math.round(hands * _num(T.fade, 0.1)));
                site.fade = (site.fade || 0) + TownLabour.moveStratum(home, other, 'peasants', n, 60);
            }
        }
        void day;
    },

    // ── Summary for panels ────────────────────────────────

    /** One works's picture: { mine, site, home, kind, levels, seams: {rem, rem0}, hands, max, ... }. */
    describe(world, mine) {
        const site = Hinterland.site(world, mine.site);
        const home = site ? _town(world, site.h) : null;
        const C = _cfgOf();
        let rem = 0, rem0 = 0;
        for (const L of mine.levels) for (const s of L.seams) { rem += s.rem; rem0 += s.rem0; }
        const pace = Concessions.rate(mine.pace);
        const stoneDef = mine.stone ? C.stones.find(s => s.id === mine.stone) : null;
        return {
            mine, site, home, name: Hinterland.kind(mine.kind).name, icon: Hinterland.kind(mine.kind).icon,
            good: stoneDef ? stoneDef.good : (C.kinds[mine.kind] || {}).good, stone: stoneDef ? stoneDef.name : null,
            rem: Math.round(rem), rem0: Math.round(rem0), frac: rem0 > 0 ? rem / rem0 : 0,
            hands: mine.crew.length, max: Mineworks.maxHands(mine), air: Mineworks._airOf(mine), pace: pace.label || mine.pace,
            fair: Mineworks.fairWage(world, home), needs: Mineworks.needs(mine),
        };
    },
};

function _wasRead(world, key) {
    return !!Mineworks.state(world).lore.read[key];
}

function _town(world, key) {
    if (!key || key === 'none') return null;
    const [q, r] = String(key).split(',').map(Number);
    const t = world.getTile(q, r);
    return t && t.settlement ? t.settlement : null;
}
