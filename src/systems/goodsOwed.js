// ============================================
// GOODS OWED — goods handed over where they really are, sold into real markets
// ============================================
// Every good comes from somewhere and goes somewhere. When the player is owed
// goods (a reward, a gift, loot, a caravan's load come home) what fits goes in
// the packs; what does not is sold on the spot into a real market — the town
// the player stands in (or the giver's town, or the nearest that keeps coin):
// the goods go into its market's stock (a good no market keeps: its folk's
// houses, settlement.finds) and its purse pays, only as many units as it can
// pay for, at what each is worth there (the sale share of its value, each
// unit at the stock it finds). What no one buys is set down on the ground at
// the spot, the player's own pile (systems/groundGoods.js), and only when the
// ground there is full does it go in the packs regardless. Nothing vanishes,
// and no coin is made.
//
// Also the market side of buying materials for works away from the packs:
// the cost of `n` units out of a town's stock (Economy's ask, along the
// scarcity curve), and the nearest town whose market holds them.
//
// No import-time effects; draws no dice. Tuned in data/markets.json owedGoods.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';
import { PlayerInventory } from '../core/inventory.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { GroundGoods } from './groundGoods.js';

const DEFAULTS = { sellShare: 0.7, carriagePerLbHex: 0.01, carriageMin: 2, reach: 40 };

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _tile = (world, q, r) => (world && typeof world.getTile === 'function' && Number.isFinite(q) ? world.getTile(q, r) : null);

function _goodDef(id) {
    const all = Economy._goods ? Economy._goods() : null;
    return (all && all[String(id).toUpperCase()]) || null;
}

function _base(id) {
    const g = _goodDef(id);
    return (g && g.basePrice) || PlayerInventory.goodValue(id) || 0;
}

export const GoodsOwed = {
    config() {
        const d = DataLoader._gamedata && DataLoader._gamedata.markets && DataLoader._gamedata.markets.owedGoods;
        return { ...DEFAULTS, ...(d && typeof d === 'object' ? d : {}) };
    },

    /** The settlement on hex (q, r), or null. */
    townAt(world, q, r) {
        const t = _tile(world, q, r);
        return (t && t.settlement) || null;
    },

    /** The town that buys what is owed at `at` ({ q, r }): opts.town, the one there, else the nearest that keeps coin. */
    buyerAt(world, at, opts = {}) {
        if (opts.town) return opts.town;
        if (!world || !at || !Number.isFinite(at.q)) return null;
        const here = GoodsOwed.townAt(world, at.q, at.r);
        if (here && !here.inKind && Economy.townPurse(here) != null) return here;
        return Economy.nearestPurse(world, at.q, at.r);
    },

    /**
     * What `s` would pay for each of the next units of `goodId` it takes in, up
     * to `qty`: → [unit price…] (the sale share of its worth there, each unit at
     * the stock it finds; a good no market keeps at its base price).
     */
    _sellUnits(world, s, goodId, qty) {
        const share = _num(GoodsOwed.config().sellShare, 0.7);
        const base = _base(goodId);
        const out = [];
        const n = Math.max(0, Math.floor(qty));
        if (!(base > 0) || !n) return out;
        if (s && s.market && SettlementMarket.tracks(goodId)) {
            const tile = Economy.settlementTile(world, s);
            const now = SettlementMarket.scarcity(s, goodId) || 1;
            const unitBase = SettlementMarket.value(world, s, tile, goodId, base) / now;
            const s0 = SettlementMarket.stock(s, goodId);
            for (let j = 0; j < n; j++) out.push(unitBase * SettlementMarket.scarcity(s, goodId, s0 + j) * share);
        } else {
            for (let j = 0; j < n; j++) out.push(base * share);
        }
        return out;
    },

    /** What `qty` units would fetch in `s` (its purse not counted). */
    sellValue(world, s, goodId, qty) {
        return Utils.cents(GoodsOwed._sellUnits(world, s, goodId, qty).reduce((a, v) => a + v, 0));
    },

    /**
     * Sell up to `qty` units into `s`: as many as its purse covers. The goods
     * go into its market's stock (a good it keeps no market for: its folk's
     * houses), the coin out of its purse. → { n, gold }
     */
    sellInto(world, s, goodId, qty) {
        if (!s || s.inKind) return { n: 0, gold: 0 };
        const units = GoodsOwed._sellUnits(world, s, goodId, qty);
        const purse = Economy.townPurse(s);
        let n = 0, sum = 0;
        for (const v of units) {
            if (purse != null && sum + v > purse + 1e-9) break;
            sum += v;
            n++;
        }
        if (!n) return { n: 0, gold: 0 };
        const gold = Economy.drawTown(s, Utils.centsDown(sum));
        if (SettlementMarket.tracks(goodId) && SettlementMarket.add(s, goodId, n) > 0) { /* into the stalls */ } else {
            if (!s.finds || typeof s.finds !== 'object') s.finds = {};
            s.finds[goodId] = (s.finds[goodId] || 0) + n;
        }
        return { n, gold };
    },

    /**
     * The sink PlayerInventory.addOrSell sells through: into the market of the
     * town that buys at `at`; what it won't take set down on the ground there.
     */
    sink(world, player, at, opts = {}) {
        const town = GoodsOwed.buyerAt(world, at, opts);
        return {
            where: town ? town.name : null,
            town,
            sell: (id, qty) => (town ? GoodsOwed.sellInto(world, town, id, qty) : { n: 0, gold: 0 }),
            leave: (id, qty) => {
                const n = Math.floor(qty);
                if (!(n > 0) || !at || !Number.isFinite(at.q)) return 0;
                const pile = GroundGoods.leave(world, at.q, at.r, id, n, { by: 'player', byName: (player && player.name) || 'you', src: 'owed' });
                return pile ? n : 0;
            },
        };
    },

    /**
     * Give the player goods they are owed at `opts.at` (default: where they
     * stand): the packs first (unless opts.packs === false: the player is not
     * there), the rest sold into the market there, what no one buys on the
     * ground. Without a world, the old way (sold at base price, unbooked).
     * → { added, sold, gold, left, ground, where }
     */
    give(world, player, items, opts = {}) {
        if (!world) return PlayerInventory.addOrSell(player, items);
        const at = opts.at && Number.isFinite(opts.at.q) ? { q: opts.at.q, r: opts.at.r } : (player ? { q: player.q, r: player.r } : null);
        const sink = GoodsOwed.sink(world, player, at, opts);
        const res = PlayerInventory.addOrSell(player, items, sink, { packs: opts.packs !== false });
        // (the ground there is full: carried regardless, overburdened, rather than lost)
        const still = {};
        for (const [id, q] of Object.entries(res.left || {})) {
            const k = q - _num((res.ground || {})[id]);
            if (k > 0) still[id] = k;
        }
        if (Object.keys(still).length) {
            PlayerInventory.addItems(player, still, { force: true });
            for (const [id, k] of Object.entries(still)) res.added[id] = (res.added[id] || 0) + k;
        }
        return res;
    },

    /** A line for a notice: "sold 3 iron in Ashford for 41g; 2 stone left on the ground". */
    line(res) {
        if (!res) return '';
        const bits = [];
        if (res.sold && Object.keys(res.sold).length && res.gold > 0) bits.push(`sold ${PlayerInventory.describe(res.sold)}${res.where ? ` in ${res.where}` : ''} for ${Utils.formatGold(res.gold)}g`);
        if (res.ground && Object.keys(res.ground).length) bits.push(`${PlayerInventory.describe(res.ground)} left on the ground there`);
        return bits.join('; ');
    },

    // ── Buying out of a market's stock ────────────────────

    /**
     * What `n` units of `goodId` cost out of `s`'s stock (its ask, each unit
     * dearer as the stock thins). → { n (what it holds, at most n), cost } or
     * null when its market keeps no such good.
     */
    buyCost(world, s, goodId, n) {
        const g = _goodDef(goodId);
        if (!s || !s.market || !g || !SettlementMarket.tracks(goodId)) return null;
        const have = SettlementMarket.available(s, goodId);
        const k = Math.max(0, Math.min(Math.floor(n), have));
        const tile = Economy.settlementTile(world, s);
        const askBase = Economy.marketAskBase(g, s, tile, world);
        const s0 = SettlementMarket.stock(s, goodId);
        let cost = 0;
        for (let j = 0; j < k; j++) cost += Math.max(1, askBase * SettlementMarket.scarcity(s, goodId, Math.max(0, s0 - j)));
        return { n: k, cost: Math.ceil(cost) };
    },

    /** The carters' fee for bringing `n` units of a good `hexes` hexes. */
    carriage(goodId, n, hexes) {
        const C = GoodsOwed.config();
        if (!(hexes > 0) || !(n > 0)) return 0;
        const lb = PlayerInventory.itemWeight(goodId) * n;
        return Math.max(_num(C.carriageMin, 2), Math.ceil(lb * hexes * _num(C.carriagePerLbHex, 0.01)));
    },

    /** Towns near (q, r) nearest first: [{ s, dist }] (within opts.reach hexes). */
    townsNear(world, q, r, opts = {}) {
        if (!world || typeof world.getSettlementViews !== 'function' || !Number.isFinite(q)) return [];
        const reach = _num(opts.reach, GoodsOwed.config().reach);
        const out = [];
        for (const v of world.getSettlementViews()) {
            if (!v || !Number.isFinite(v.q)) continue;
            const s = GoodsOwed.townAt(world, v.q, v.r);
            if (!s) continue;
            const dist = Hex.wrappingDistance(q, r, v.q, v.r, world.width || 0);
            if (dist <= reach) out.push({ s, dist });
        }
        return out.sort((a, b) => a.dist - b.dist || String(a.s.name).localeCompare(String(b.s.name)));
    },

    /** The nearest town (not opts.except) whose market holds `n` of the good. → { s, dist } or null */
    nearestStocked(world, q, r, goodId, n = 1, opts = {}) {
        for (const e of GoodsOwed.townsNear(world, q, r, opts)) {
            if (opts.except && e.s === opts.except) continue;
            if (e.s.market && SettlementMarket.available(e.s, goodId) >= n) return e;
        }
        return null;
    },

    /** The nearest town (not opts.except) that passes `test(s)`. → { s, dist } or null */
    nearestWhere(world, q, r, test, opts = {}) {
        for (const e of GoodsOwed.townsNear(world, q, r, opts)) {
            if (opts.except && e.s === opts.except) continue;
            if (test(e.s)) return e;
        }
        return null;
    },
};
