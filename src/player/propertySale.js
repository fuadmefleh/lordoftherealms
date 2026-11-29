// ============================================
// PROPERTY SALE — selling or pulling down a finished property
// ============================================
// A finished property can be sold to a real buyer with a real purse: the
// richest of the town's townsfolk, a guild, a noble house, the church or a
// rival House of the realm (player/heldProperties.js findBuyer), else the town
// itself when its purse can stand it; no one able to pay it all, the price
// falls to the best offer anyone can make out of their purse (systems/
// townOwners.js bestOffer), down to offerFloor of the asking — below that, no
// sale, and the panel says why. The asking price is the property's fair price
// (what it cost × its level: HeldProperties.fairPrice) × its condition (wear
// by the years it has stood, to a floor) × the town's demand (its wealth),
// tuned in data/playerEconomy.json PROPERTY_SALE. The coin comes out of the
// buyer's purse into the player's; the building passes to the buyer and keeps
// working for them (HeldProperties.pass: on the tile's held list, its lot in
// town the buyer's with it). What is in its stores goes into the packs if the
// player is there (what won't fit sold into the market there), else it goes
// with the building, the buyer's. Its hands are let go with it (systems/
// labour.js hires only for the properties on the player's books), any
// distribution plan ends; beasts kept there with nowhere else to go are sold
// off by their keepers (systems/livestock.js).
//
// Or it can be pulled down: the demolition crew's wages out of the purse into
// the town, a share of its fabric (timber, stone, iron by its cost) salvaged —
// into the packs when the player is there, else sold into the market there —
// and its lot in town left bare, still the player's.
//
// PlayerEconomy.sellProperty / demolishProperty are these (assigned on import,
// as the other PlayerEconomy parts are). Draws no dice.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { LotBook } from '../world/lotBook.js';
import { Ledger } from '../systems/ledger.js';
import { GoodsOwed } from '../systems/goodsOwed.js';
import { PlayerEconomy } from './playerEconomy.js';
import { PlayerCoin } from './playerCoin.js';
import { PlayerInventory } from './inventory.js';
import { TownOwners } from '../systems/townOwners.js';
import { HeldProperties } from './heldProperties.js';
import { Distribution } from './distribution.js';

const DEFAULTS = {
    wearPerYear: 0.04, conditionFloor: 0.5, demandMin: 0.7, demandMax: 1.25,
    demolish: { labourShare: 0.05, salvagePer1000: { wood: 10, stone: 6, iron: 1 }, salvageShare: 0.5 },
};

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

function _goodsIn(prop) {
    const out = {};
    const add = (g, n) => { if (g && n >= 1) out[g] = (out[g] || 0) + Math.floor(n); };
    if (prop.produces && prop.produces !== 'gold') add(prop.produces, prop.storage);
    for (const [g, n] of Object.entries(_obj(prop.held) || {})) add(g, n);
    const recipe = prop.activeRecipe && PlayerEconomy.RECIPES ? PlayerEconomy.RECIPES[prop.activeRecipe] : null;
    if (recipe) add(recipe.input, prop.inputStorage);
    if (prop.type === 'tavern') { add('beer', prop.beerStock); add('liquor', prop.liquorStock); }
    return out;
}

function _emptyStores(prop) {
    if (prop.produces !== 'gold') prop.storage = 0;
    delete prop.held;
    prop.inputStorage = 0;
    if (prop.type === 'tavern') { prop.beerStock = 0; prop.liquorStock = 0; }
}

/** Off the player's books (the tile's list is the caller's: pass() moves it, demolish drops it). */
function _offBooks(player, world, tile, prop) {
    if (prop.distPlan) {
        try { Distribution.removePlan(player, world, prop.distPlan); } catch { /* no plan record */ }
        delete prop.distPlan;
    }
    player.properties = (player.properties || []).filter(r => !(r.q === tile.q && r.r === tile.r && r.type === prop.type));
}

export const PropertySale = {
    config() {
        const d = DataLoader._gamedata && DataLoader._gamedata.playerEconomy && DataLoader._gamedata.playerEconomy.PROPERTY_SALE;
        const o = _obj(d) || {};
        return { ...DEFAULTS, ...o, demolish: { ...DEFAULTS.demolish, ...(_obj(o.demolish) || {}) } };
    },

    /** The town it trades with, the market its buyers come from. */
    town(world, tile, prop) {
        return HeldProperties.tradeTown(world, tile, prop);
    },

    /** Its condition: wear by the years it has stood, to the floor (0..1). */
    condition(prop) {
        const C = PropertySale.config();
        const years = Math.max(0, _num(prop && prop.daysOwned)) / 360;
        return Math.max(_num(C.conditionFloor, 0.5), 1 - years * _num(C.wearPerYear, 0.04));
    },

    /** The town's demand for property: its wealth (SettlementMarket.wealthMult), held within bounds. */
    demand(s) {
        const C = PropertySale.config();
        const w = s ? _num(SettlementMarket.wealthMult(s), 1) : 1;
        return Math.min(_num(C.demandMax, 1.25), Math.max(_num(C.demandMin, 0.7), w));
    },

    /**
     * What it would fetch and who would pay: → { ok, price, fair, condition,
     * demand, buyer, town, reason }.
     */
    quote(player, world, tile, prop) {
        if (!tile || !prop) return { ok: false, reason: 'No such property.' };
        if (prop.underConstruction) return { ok: false, reason: 'It is still being built.' };
        const s = PropertySale.town(world, tile, prop);
        const fair = HeldProperties.fairPrice(prop);
        const condition = PropertySale.condition(prop);
        const demand = PropertySale.demand(s);
        const C = PropertySale.config();
        const price = Math.max(1, Math.round(fair * condition * demand));
        if (!s) return { ok: false, price, fair, condition, demand, town: s, reason: 'There is no town near enough to find a buyer in.' };
        const opts = { player, houses: true, day: _num(world && world.day) };
        let buyer = HeldProperties.findBuyer(world, s, price, opts);
        // (no one in town rich enough: the town itself, when its purse can stand it)
        const townPurse = _num(Economy.townPurse(s));
        const townReserve = Math.max(1, _num(C.townReserve, 1.5));
        if (!buyer && townPurse >= price * townReserve) buyer = HeldProperties.town(s);
        if (buyer) return { ok: true, price, fair, condition, demand, buyer, town: s };
        // No one can pay it all: the price falls to the best offer anyone can make out of
        // their purse (keeping their reserve), down to offerFloor of the asking price
        let best = TownOwners.bestOffer(world, s, { ...opts, reserve: HeldProperties.config().sell.reserve });
        const townOffer = Math.floor(townPurse / townReserve);
        if ((!best || townOffer > best.offer) && townOffer > 0) best = { h: HeldProperties.town(s), offer: townOffer };
        const offer = best ? Math.min(price, Math.max(0, Math.floor(best.offer))) : 0;
        const floor = Math.max(0, Math.min(1, _num(C.offerFloor, 0.6)));
        if (best && offer > 0 && offer >= price * floor) {
            return { ok: true, price: offer, asked: price, fell: true, fair, condition, demand, buyer: best.h, town: s, note: `No one in ${s.name} can pay ${Utils.formatGold(price)}g for it now; the best offer is ${Utils.formatGold(offer)}g, from ${best.h.name}.` };
        }
        const low = best && offer > 0 ? ` The best offer, ${Utils.formatGold(offer)}g from ${best.h.name}, is under ${Math.round(floor * 100)}% of the asking price.` : '';
        return { ok: false, price, fair, condition, demand, town: s, reason: `No one in ${s.name} can pay ${Utils.formatGold(price)}g for it now.${low}` };
    },

    /**
     * Sell it to the buyer the quote finds. → { success, price, buyer, text | reason }
     */
    sell(player, world, tile, prop) {
        const q = PropertySale.quote(player, world, tile, prop);
        if (!q.ok) return { success: false, reason: q.reason };
        if (!PlayerEconomy.getPropertiesAt(tile).includes(prop)) return { success: false, reason: 'That property is no longer yours.' };
        const got = HeldProperties.draw(world, q.buyer, q.price, 'works', player);
        if (got + 0.01 < q.price) {
            if (got > 0) HeldProperties.pay(world, q.buyer, got, 'sales');
            return { success: false, reason: `${q.buyer.name} cannot find the coin after all.` };
        }
        player.gold = Utils.cents(_num(player.gold) + got);
        Ledger.record(player, 'properties', got);
        // What is in its stores: into the packs if you are there (the overflow sold in the
        // market there), else it goes with the building, the buyer's now
        const here = PlayerEconomy.atProperty(player, tile);
        let goodsLine = '';
        const goods = _goodsIn(prop);
        if (here && Object.keys(goods).length) {
            _emptyStores(prop);
            const r = GoodsOwed.give(world, player, goods, { at: tile });
            goodsLine = ` You take ${PlayerInventory.describe(r.added || {}) || 'nothing'} out of its stores${GoodsOwed.line(r) ? `; ${GoodsOwed.line(r)}` : ''}.`;
        } else if (Object.keys(goods).length) {
            goodsLine = ` What is in its stores (${PlayerInventory.describe(goods)}) goes with it.`;
        }
        _offBooks(player, world, tile, prop);
        HeldProperties.pass(world, tile, prop, q.buyer, { from: (player.house && player.house.name) || player.name || null, price: got, sold: true });
        // (its lot in town passes with it: pass() writes the buyer into the lot's record)
        if (prop.lotId && Array.isArray(player.lotHoldings)) {
            player.lotHoldings = player.lotHoldings.filter(h => !(h && h.kind === 'lot' && h.id === prop.lotId && h.q === tile.q && h.r === tile.r));
        }
        return { success: true, price: got, buyer: q.buyer, text: `You sell the ${prop.name || prop.type} to ${q.buyer.name} for ${Utils.formatGold(got)}g${q.fell ? ` (you asked ${Utils.formatGold(q.asked)}g; no one in ${q.town.name} could pay more)` : ''}.${goodsLine}` };
    },

    /** What pulling it down costs and gives back: → { labour, salvage: { good: n } } */
    demolishQuote(prop) {
        const D = PropertySale.config().demolish;
        const fair = HeldProperties.fairPrice(prop);
        const labour = Math.max(1, Math.round(fair * _num(D.labourShare, 0.05)));
        const salvage = {};
        const share = _num(D.salvageShare, 0.5) * PropertySale.condition(prop);
        for (const [g, per] of Object.entries(_obj(D.salvagePer1000) || {})) {
            const n = Math.floor(fair / 1000 * _num(per) * share);
            if (n > 0) salvage[g] = n;
        }
        return { labour, salvage };
    },

    /** Pull it down. → { success, text | reason, salvage } */
    demolish(player, world, tile, prop) {
        if (!tile || !prop) return { success: false, reason: 'No such property.' };
        if (!PlayerEconomy.getPropertiesAt(tile).includes(prop)) return { success: false, reason: 'That property is no longer yours.' };
        const dq = PropertySale.demolishQuote(prop);
        if (_num(player.gold) < dq.labour) return { success: false, reason: `The demolition crew want ${Utils.formatGold(dq.labour)}g.` };
        const s = PropertySale.town(world, tile, prop);
        PlayerCoin.pay(world, player, dq.labour, s || { q: tile.q, r: tile.r }, 'worksBought');
        const here = PlayerEconomy.atProperty(player, tile);
        // Its stores and its salvage: the packs if you are here, else sold in the market there
        const goods = _goodsIn(prop);
        for (const [g, n] of Object.entries(dq.salvage)) goods[g] = (goods[g] || 0) + n;
        _emptyStores(prop);
        const r = Object.keys(goods).length ? GoodsOwed.give(world, player, goods, { at: tile, town: here ? null : s, packs: here }) : null;
        _offBooks(player, world, tile, prop);
        if (Array.isArray(tile.playerProperties)) tile.playerProperties = tile.playerProperties.filter(p => p !== prop);
        if (tile.playerProperties && !tile.playerProperties.length) tile.playerProperties = null;
        tile.playerProperty = (tile.playerProperties && tile.playerProperties[0]) || null;
        // (its lot in town is left bare, still yours)
        if (prop.lotId && tile.settlement) {
            const rec = LotBook.lot(tile.settlement, prop.lotId);
            if (rec && LotBook.isPlayer(rec)) rec.built = null;
        }
        const got = r ? PlayerInventory.describe(r.added || {}) : '';
        const line = r ? GoodsOwed.line(r) : '';
        return {
            success: true, salvage: dq.salvage,
            text: `The ${prop.name || prop.type} is pulled down (${Utils.formatGold(dq.labour)}g to the crew).${got ? ` Into your packs: ${got}.` : ''}${line ? ` ${line[0].toUpperCase()}${line.slice(1)}.` : ''}`,
        };
    },
};

Object.assign(PlayerEconomy, {
    /** Sell a finished property to a real buyer (player/propertySale.js). */
    sellProperty(player, world, tile, prop) { return PropertySale.sell(player, world, tile, prop); },
    /** Pull a property down for some of its fabric (player/propertySale.js). */
    demolishProperty(player, world, tile, prop) { return PropertySale.demolish(player, world, tile, prop); },
});
