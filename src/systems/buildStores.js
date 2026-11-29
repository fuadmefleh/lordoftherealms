// ============================================
// BUILD STORES — your own goods in a town, for your building work there
// ============================================
// What the player builds in a town (a building to let, a property, its
// repairs, a school endowed, a piece commissioned) takes its timber, stone and
// the rest from the player's own store-room in that town first
// (systems/merchantPrince.js warehouses: w.goods { goodId: n }), and buys only
// the rest off the town market's stalls. Goods from the store-room cost no
// coin: they were the player's already. They are taken from the store-room;
// none are made.
//
// A build away from a store-room (a property out in the country, a road, a
// town where the player rents none) draws on a build yard: the player's own
// pile of building goods on that hex (player.buildYards { 'q,r': { q, r,
// name, goods, since } }), carted there from a store-room by hired carters
// (player/buildCarts.js). A place's stock is its store-room's, then its yard's.
//
// cover(player, place, needs) tells what the place's stock can give, and
// draw(...) takes it, so a quote and the build that follows agree. `place` is
// a settlement or any { q, r } (a tile).
//
// No RNG; no domain globals.

import { DataLoader } from '../core/dataLoader.js';
import { SettlementMarket } from '../world/settlementMarket.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _cents = (v) => Math.round(v * 100) / 100;

const DEFAULTS = { share: 0.4, mix: { planks: 0.6, stone: 0.4 } };

function _basePrice(goodId) {
    const gd = DataLoader._gamedata;
    const G = gd && gd.playerEconomy && gd.playerEconomy.GOODS;
    const g = G && G[String(goodId).toUpperCase()];
    return g && g.basePrice > 0 ? g.basePrice : 5;
}

export const BuildStores = {
    /** data/construction.json storeMaterials: the share of a priced build that is its stuff, and the stuff's mix. */
    config() {
        const d = (DataLoader._gamedata && DataLoader._gamedata.construction && DataLoader._gamedata.construction.storeMaterials) || {};
        return { ...DEFAULTS, ...d, mix: { ...(d.mix || DEFAULTS.mix) } };
    },

    /** A good's price in this town (its base × the market's scarcity there). */
    price(settlement, id) {
        const tracked = settlement && settlement.market && !settlement.inKind && SettlementMarket.tracks(id);
        return Math.max(0.1, _basePrice(id) * (tracked ? SettlementMarket.scarcity(settlement, id) : 1));
    },

    /**
     * A build priced in coin (a property, a house on a lot): `share` of its cost
     * is its timber and stone (mix), at the town's price. What the player's
     * store-room here holds of them stands in for that coin.
     * → { needs: { id: n }, cover: { id: n }, saved: coin, cost: coin left to pay }
     */
    pricedBuild(player, settlement, cost, kind = null) {
        const C0 = BuildStores.config();
        // (a kind of its own: data storeMaterials.kinds — a dirt road is mostly digging, a stone road its stone)
        const K = kind && C0.kinds && C0.kinds[kind];
        const C = K ? { share: _num(K.share, C0.share), mix: K.mix || C0.mix } : C0;
        const stuff = Math.max(0, _num(cost)) * Math.max(0, Math.min(1, _num(C.share)));
        const needs = {};
        for (const [id, f] of Object.entries(C.mix)) {
            const n = Math.floor(stuff * Math.max(0, _num(f)) / BuildStores.price(settlement, id) + 1e-9);
            if (n > 0) needs[id] = n;
        }
        const cover = player ? BuildStores.cover(player, settlement, needs) : {};
        let saved = 0;
        for (const [id, n] of Object.entries(cover)) saved += n * BuildStores.price(settlement, id);
        saved = _cents(Math.min(_num(cost), saved));
        return { needs, cover, saved, cost: _cents(Math.max(0, _num(cost) - saved)) };
    },

    /** The player's store-room in this town, or null. (Does not create the player's trade records.) */
    storeAt(player, settlement) {
        if (!player || !settlement || !player.merchantPrince || !Array.isArray(player.merchantPrince.warehouses)) return null;
        return player.merchantPrince.warehouses.find(w => w && w.q === settlement.q && w.r === settlement.r) || null;
    },

    /** The player's build yard on this hex, or null (create: start one there). */
    yardAt(player, place, create = false, name = null) {
        if (!player || !place || !Number.isFinite(place.q) || !Number.isFinite(place.r)) return null;
        const key = `${place.q},${place.r}`;
        let yards = player.buildYards;
        if (!yards || typeof yards !== 'object' || Array.isArray(yards)) {
            if (!create) return null;
            yards = player.buildYards = {};
        }
        if (!yards[key] && create) yards[key] = { q: place.q, r: place.r, name: name || place.name || null, goods: {}, since: null };
        const y = yards[key] || null;
        if (y && (!y.goods || typeof y.goods !== 'object')) y.goods = {};
        return y;
    },

    /** Every build yard of the player's: [{ q, r, name, goods }]. */
    yards(player) {
        const y = player && player.buildYards;
        return y && typeof y === 'object' && !Array.isArray(y) ? Object.values(y).filter(x => x && x.goods) : [];
    },

    /** Goods laid down in the yard on this hex. */
    putInYard(player, place, id, n, day = null) {
        if (!(n > 0)) return 0;
        const y = BuildStores.yardAt(player, place, true);
        y.goods[id] = _cents(_num(y.goods[id]) + n);
        if (y.since == null) y.since = day;
        return n;
    },

    /** A yard emptied is cleared away. */
    _tidy(player, place) {
        const y = BuildStores.yardAt(player, place);
        if (y && !Object.values(y.goods).some(v => _num(v) > 1e-9)) delete player.buildYards[`${place.q},${place.r}`];
    },

    _whole(o, id) {
        return o && o.goods ? Math.max(0, Math.floor(_num(o.goods[id]) + 1e-9)) : 0;
    },

    /** How much of a good the player has to build with here: their store-room in the town, and their yard on the hex (whole units). */
    has(player, place, id) {
        return BuildStores._whole(BuildStores.storeAt(player, place), id) + BuildStores._whole(BuildStores.yardAt(player, place), id);
    },

    /**
     * What the store-room here gives toward `needs` ({ goodId: n }), whole
     * units, never more than it holds. → { goodId: n } (only goods it gives)
     */
    cover(player, settlement, needs) {
        const out = {};
        if (!needs) return out;
        for (const [id, n0] of Object.entries(needs)) {
            const want = Math.max(0, Math.floor(_num(n0) + 1e-9));
            const n = Math.min(want, BuildStores.has(player, settlement, id));
            if (n > 0) out[id] = n;
        }
        return out;
    },

    /** Take `n` of a good from the stock here: the store-room first, then the yard. → taken */
    take(player, place, id, n) {
        let want = Math.max(0, Math.floor(_num(n) + 1e-9));
        let got = 0;
        for (const o of [BuildStores.storeAt(player, place), BuildStores.yardAt(player, place)]) {
            if (!o || !o.goods || !(want > 0)) continue;
            const k = Math.min(want, BuildStores._whole(o, id));
            if (!(k > 0)) continue;
            const left = _num(o.goods[id]) - k;
            if (left > 1e-9) o.goods[id] = left;
            else delete o.goods[id];
            got += k;
            want -= k;
        }
        if (got > 0) BuildStores._tidy(player, place);
        return got;
    },

    /** Take a cover() from the store-room here. → { goodId: taken } */
    draw(player, settlement, cover) {
        const out = {};
        for (const [id, n] of Object.entries(cover || {})) {
            const got = BuildStores.take(player, settlement, id, n);
            if (got > 0) out[id] = got;
        }
        return out;
    },

    /** "4 planks and 2 stone" for a notice, or ''. */
    describe(goods) {
        const parts = Object.entries(goods || {}).filter(([, n]) => n > 0).map(([id, n]) => `${n} ${String(id).replace(/_/g, ' ')}`);
        if (parts.length <= 1) return parts.join('');
        return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
    },

    /** Where the stock here lies, for a notice ('your store-room in X', 'your build yard here'). */
    where(player, place) {
        const w = BuildStores.storeAt(player, place);
        const y = BuildStores.yardAt(player, place);
        const bits = [];
        if (w) bits.push(`your store-room in ${w.town || place.name}`);
        if (y || !w) bits.push('your build yard here');
        return bits.join(' and ');
    },
};
