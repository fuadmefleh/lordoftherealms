// ============================================
// LOTS — buying building land and vacant houses in town
// ============================================
// A town's building lots and vacant houses (world/lotBook.js; laid out by
// world/townPlanner.js, shown on the town map by world/innerMap/lots.js) are
// for anyone to buy: the player, a rival House of the realm (out of its
// purse), or a townsman. The player builds only within a lot they hold.
//
//   buyLot / buildOnLot      a lot, and the player's property standing on it
//   claimLotForProperty      a property built in town takes a lot of the
//                            player's (or buys a free one) to stand on
//   rentHouse / buyHouse     a vacant house: by the day, or outright
//   leaveHouse               give up a rented house
//   buildHouseOnLot          raise a house to let on your own lot
//   buildTenementOnLot / buildToLet
//                            row houses, a tenement, a lodging house, an
//                            apartment block or a townhouse to let (the build
//                            menu's To Let: a free lot bought with it) — the
//                            market's timber and stone, the town's builders paid;
//                            setRentLevel / setUpkeep / repairLet / putOutOne
//   letHouse / stopLetting / evictTenant
//                            your own houses (bought, or raised on a lot) let
//                            to townsfolk, who pay you rent by the day
//   sellLot / sellHouse      sell a lot (with any house on it) or a town house
//   holdingsView             every lot and house of the player's, for the panel
//   processDay               rent day for the player's houses (miss it and
//                            you're put out), your tenants' rent (and their
//                            arrears), a monthly word of rents taken and paid;
//                            the AI buys free lots and raises buildings on
//                            them, takes and leaves houses
//
// Tenants and lodgers are the town's own people (systems/townsfolk.js): a
// household that needs a roof — a newcomers' camp's first — marked as living
// there (p.tenancy, p.lotHome), paying a rent set on what they earn out of
// their own purses (short: arrears, the rent brought down, at last put out —
// see RENT below), gone when they die or move. A town with no roster: a name.
//
// Every house and lot not the player's has a real owner (systems/townOwners.js:
// a townsperson, a guild, a noble, the church, a merchant house, the burghers,
// a rival House, the town): the player's lot or house is sold to the richest
// of them who can pay, out of that purse (none can pay it all: the best offer,
// if it is not under sale.floor of its worth; else no sale); a free lot is
// bought, and its building raised, out of a buyer's purse into the town's.
// Their houses are let to the town's households as the player's are, the rent
// to the owner (_ownedDay); a vacant house of the town's is taken by a real
// household, its rent to the town. A townsperson owner who dies leaves it to
// their heir, else to the town. A town keeping no purse: names, as before.
//
// The AI's dice are its own (a hash of the day and the town), so no other
// system's rolls move. Player holdings are listed on player.lotHoldings.
// Data: data/lots.json.

import { LotBook } from '../world/lotBook.js';
import { Economy } from '../world/economy.js';
import { Laws } from './laws.js';
import { Ledger } from './ledger.js';
import { Utils } from '../core/utils.js';
// (a town's crowding sets its rents; the tenements and row houses a lot may take: world/townHousing.js)
import { TownHousing } from '../world/townHousing.js';
// (tenants and lodgers are the town's own people, in their households: systems/townsfolk.js, systems/migration.js)
import { Townsfolk } from './townsfolk.js';
import { Migration } from './migration.js';
// (every house and lot not the player's has a real owner with a real purse: systems/townOwners.js)
import { TownOwners } from './townOwners.js';
// (what a household earns and spends on its board sets the rent it can pay: systems/townJobs.js;
// a town's poor relief may make up a rent it cannot — booked as relief: systems/townPoor.js)
import { TownJobs } from './townJobs.js';
import { TownPoor } from './townPoor.js';
// (a building to let is built of the market's timber and stone by the town's own builders: world/settlementMarket.js, systems/arrivalCamps.js hire)
import { SettlementMarket } from '../world/settlementMarket.js';
import { ArrivalCamps } from './arrivalCamps.js';
import { BuildStores } from './buildStores.js';
import { DataLoader } from '../core/dataLoader.js';

const _num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const _day = world => _num(world && world.day, 0);
// (a day's pay by the town's size, as systems/townJobs.js payday reckons it)
const TYPE_PAY = { village: 0.8, town: 1, city: 1.15, capital: 1.3 };
// (the terms a tenant's rent is set on: data/lots.json letting.means)
const MEANS = { lodgingShare: 0.3, surplusShare: 0.5, savingsShare: 0.002, floor: 0.05, reviewDays: 120, raiseOver: 1.15, shunDays: 60 };

/** A good's base price (data/playerEconomy.json GOODS). */
function _basePrice(goodId) {
    const G = DataLoader._gamedata && DataLoader._gamedata.playerEconomy && DataLoader._gamedata.playerEconomy.GOODS;
    const g = G && G[String(goodId).toUpperCase()];
    return g && g.basePrice > 0 ? g.basePrice : 5;
}

function _strHash(s) {
    let h = 2166136261;
    for (let i = 0; i < String(s).length; i++) h = Math.imul(h ^ String(s).charCodeAt(i), 16777619);
    return h >>> 0;
}

/** A small generator seeded by a string (mulberry32). */
function _rng(seed) {
    let a = _strHash(seed);
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function _holdings(player) {
    if (!player.lotHoldings) player.lotHoldings = [];
    return player.lotHoldings;
}

function _settlementAt(world, q, r) {
    const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
    return (t && t.settlement) || null;
}

/** The holding's id within its town: a lot's id, or a house's key. */
const _ref = h => (h.kind === 'lot' ? h.id : h.key);

function _findHolding(player, q, r, ref) {
    return _holdings(player || {}).find(h => h.q === q && h.r === r && _ref(h) === ref) || null;
}

/** A townsperson to take a house: one of the town's people (systems/townsfolk.js roll), else a name from the data. */
function _tenantName(s, rnd, A) {
    const folk = s && s.folk;
    const people = folk && Array.isArray(folk.people) ? folk.people.filter(p => p && p.died == null && !p.away && p.role !== 'child' && p.first) : [];
    if (people.length) {
        const p = people[Math.floor(rnd() * people.length)];
        return `${p.first} ${p.last || ''}`.trim();
    }
    const names = Array.isArray(A.buyers) && A.buyers.length ? A.buyers : ['a townsman'];
    return names[Math.floor(rnd() * names.length)];
}

/** The holder id a lot's book writes for an owner (a rival House: its landholder id, 'rival:<kingdomId>'). */
function _ownerKey(h) {
    return h && h.kind === 'rival' ? h.id : TownOwners.key(h);
}

/** Does a town keep coin (else its buyers and tenants are names, as before)? */
function _coinTown(s) {
    return !!s && !s.inKind && Economy.townPurse(s) != null;
}

/** The month's rents (player.lotRentBook): taken from tenants and paid as one. */
function _rentBook(player, day) {
    let b = player.lotRentBook;
    if (!b || typeof b !== 'object') b = player.lotRentBook = { since: day, collected: 0, from: [], paid: 0, paidFor: [], missed: 0 };
    if (!Array.isArray(b.from)) b.from = [];
    if (!Array.isArray(b.paidFor)) b.paidFor = [];
    return b;
}

export const Lots = {
    config() { return LotBook.config(); },

    // ──────────── LOTS ────────────

    /**
     * Buy a free lot.
     * @param {object} lot { id, w, h } (from the town map)
     */
    buyLot(player, world, settlement, lot) {
        if (!player || !settlement || !lot) return { success: false, reason: 'There is no lot here.' };
        const law = Laws.mayHoldLand(world, player, settlement.kingdom);
        if (!law.ok) return { success: false, reason: law.reason };
        const book = LotBook.of(settlement);
        if (book.lots[lot.id]) return { success: false, reason: `This lot is already ${LotBook.isPlayer(book.lots[lot.id]) ? 'yours' : `sold to ${book.lots[lot.id].holderName}`}.` };
        const price = LotBook.lotPrice(settlement.type, lot.w, lot.h);
        if (!Number.isFinite(price) || price < 0) return { success: false, reason: 'This lot has no price.' };
        if (_num(player.gold) < price) return { success: false, reason: `The lot costs ${Utils.formatGold(price)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        player.gold -= price;
        Ledger.record(player, 'townLand', -price);
        // (the town sells its ground: the price goes into its purse)
        Economy.payTown(settlement, price);
        book.lots[lot.id] = { holder: 'player', holderName: player.name || 'You', price, day: _day(world), built: null };
        _holdings(player).push({ kind: 'lot', q: settlement.q, r: settlement.r, id: lot.id, town: settlement.name, price });
        return { success: true, price, text: `You buy the lot (${lot.w}×${lot.h}) in ${settlement.name} for ${Utils.formatGold(price)}g. Build on it when you will.` };
    },

    /** The player's property now stands on their lot. */
    buildOnLot(player, world, settlement, lotId, property) {
        const rec = LotBook.lot(settlement, lotId);
        if (!LotBook.isPlayer(rec)) return false;
        return LotBook.bindProperty(settlement, lotId, property, _day(world), (player && player.name) || 'You');
    },

    /**
     * The lot a new property in this town would stand on: the one asked for (opts.lotId,
     * a lot of the player's chosen on the town map), else a bare lot they hold, else the
     * cheapest free lot (bought at its price).
     * → { ok, lotId, price, w, h, reason }
     */
    lotForProperty(player, settlement, opts = {}) {
        if (!settlement) return { ok: false, reason: 'There is no town here.' };
        if (opts.lotId) {
            // (a free lot named outright is bought with the build)
            const free = !LotBook.lot(settlement, opts.lotId) && LotBook.freeLots(settlement).find(l => l.id === opts.lotId);
            if (free) return { ok: true, lotId: free.id, price: free.price, w: free.w, h: free.h };
            const ok = this.canBuildOnLot(settlement, opts.lotId);
            return ok.ok ? { ok: true, lotId: opts.lotId, price: 0 } : { ok: false, reason: ok.reason };
        }
        const bare = LotBook.bareLotsOfPlayer(settlement);
        if (bare.length) return { ok: true, lotId: bare[0], price: 0 };
        const free = LotBook.freeLots(settlement).sort((a, b) => a.price - b.price || (a.id < b.id ? -1 : 1));
        if (!free.length) return { ok: false, reason: `Every building lot in ${settlement.name || 'town'} is taken; land in town goes by the lot.` };
        const f = free[0];
        return { ok: true, lotId: f.id, price: f.price, w: f.w, h: f.h };
    },

    /**
     * A property just built in a town takes its lot (buying it when it is a free one):
     * the lot's built record is the property, property.lotId the lot.
     * → { success, lotId, price, reason }
     */
    claimLotForProperty(player, world, settlement, property, opts = {}) {
        const at = this.lotForProperty(player, settlement, opts);
        if (!at.ok) return { success: false, reason: at.reason };
        const book = LotBook.of(settlement);
        if (!book.lots[at.lotId]) {
            if (_num(player && player.gold) < at.price) return { success: false, reason: `A building lot in ${settlement.name} costs ${Utils.formatGold(at.price)}g.` };
            player.gold = _num(player.gold) - at.price;
            Ledger.record(player, 'townLand', -at.price);
            Economy.payTown(settlement, at.price);
            book.lots[at.lotId] = { holder: 'player', holderName: player.name || 'You', price: at.price, day: _day(world), built: null };
            _holdings(player).push({ kind: 'lot', q: settlement.q, r: settlement.r, id: at.lotId, town: settlement.name, price: at.price });
        }
        if (!this.buildOnLot(player, world, settlement, at.lotId, property)) return { success: false, reason: 'That lot is not yours.' };
        return { success: true, lotId: at.lotId, price: at.price };
    },

    /** May the player build on this lot (theirs, and nothing stands on it yet)? */
    canBuildOnLot(settlement, lotId) {
        const rec = LotBook.lot(settlement, lotId);
        if (!rec) return { ok: false, reason: 'Buy the lot first.' };
        if (!LotBook.isPlayer(rec)) return { ok: false, reason: `This lot belongs to ${rec.holderName}.` };
        if (rec.built) return { ok: false, reason: `Your ${rec.built.name || 'building'} already stands here.` };
        return { ok: true };
    },

    /** Raise a house to let on the player's own lot: gold now, standing after the builders' days. */
    buildHouseOnLot(player, world, settlement, lotId) {
        if (!player || !settlement) return { success: false, reason: 'There is no lot here.' };
        const ok = this.canBuildOnLot(settlement, lotId);
        if (!ok.ok) return { success: false, reason: ok.reason };
        const cost = LotBook.houseCost(settlement.type);
        // (the timber and stone of the player's own store-room in the town stand in for their coin: systems/buildStores.js)
        const pb = BuildStores.pricedBuild(player, settlement, cost);
        if (_num(player.gold) < pb.cost) return { success: false, reason: `Masons and timber for a house come to ${Utils.formatGold(pb.cost)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        const stored = BuildStores.draw(player, settlement, pb.cover);
        player.gold -= pb.cost;
        if (pb.cost > 0) Ledger.record(player, 'townLand', -pb.cost);
        // (the masons and the timber merchants are the town's)
        if (pb.cost > 0) Economy.payTown(settlement, pb.cost);
        const days = LotBook.houseDays(settlement.type);
        const rec = LotBook.lot(settlement, lotId);
        rec.built = { type: 'house', kind: 'house', name: 'House', by: 'player', readyDay: _day(world) + days, cost, let: true, tenant: null };
        const mine = Object.keys(stored).length ? `, with ${BuildStores.describe(stored)} from ${BuildStores.where(player, settlement)}` : '';
        return { success: true, cost: pb.cost, days, text: `Masons set to work on a house on your lot in ${settlement.name} (${Utils.formatGold(pb.cost)}g${mine}). It stands in ${days} days, and goes to let as soon as it does.` };
    },

    // ──────────── BUILDINGS TO LET: ROW HOUSES, TENEMENTS, LODGING HOUSES, APARTMENTS, TOWNHOUSES ────────────
    //
    // What the player may raise on a lot of their own to let (data/townHousing.json
    // player.kinds): let by the room (row houses, a tenement), by the bed (a
    // lodging house), by the flat to whole households (an apartment block), or
    // whole to one well-off household (a townhouse). Built for real
    // (rentalQuote): the materials off the town market's stalls at its price,
    // into the town's purse (short: it goes up bare, slower); a crew of the
    // town's own carpenters, masons and labourers paid into their purses for
    // its days (_payHands). Standing, it joins the town's housing
    // (systems/townPoor.js countLots: rec.dwelling) and its street map (rec.type,
    // the design). Kept up (_upkeepDay) by the town's craftsmen, or left to fall
    // into disrepair; let at a rent level (low / fair / high: the asking ceiling).

    /**
     * Raise a building to let on the player's own lot (a kind of
     * data/townHousing.json player.kinds): paid now (materials bought off the
     * market, the builders' wages), standing after the builders' days.
     */
    buildTenementOnLot(player, world, settlement, lotId, kind = 'tenement') {
        if (!player || !settlement) return { success: false, reason: 'There is no lot here.' };
        const K = this.tenementKind(kind);
        if (!K) return { success: false, reason: 'No such building.' };
        if (!this.mayBuildTenement(settlement, kind)) return { success: false, reason: this._gateReason(settlement, K) };
        const ok = this.canBuildOnLot(settlement, lotId);
        if (!ok.ok) return { success: false, reason: ok.reason };
        const q = this.rentalQuote(settlement, kind, player);
        if (_num(player.gold) < q.total) return { success: false, reason: `The stuff and the builders for ${K.label || K.name.toLowerCase()} come to ${Utils.formatGold(q.total)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        const day = _day(world);
        player.gold = Utils.cents(_num(player.gold) - q.total);
        Ledger.record(player, 'townLand', -q.total);
        // (the timber and stone off the market's stalls, at its price, into the town's purse)
        for (const m of q.materials) if (m.tracked && m.got > 0) SettlementMarket.take(settlement, m.id, m.got);
        // (...and the player's own from their store-room in the town)
        const stored = BuildStores.draw(player, settlement, q.fromStore);
        if (q.matCost > 0) this._payTownOr(world, settlement, q.matCost);
        // (the builders: the town's own carpenters, masons and labourers, paid into their purses)
        const crew = this._payHands(world, settlement, q.wages, q.crew, q.days, `building your ${String(K.name).toLowerCase()}`, q.trades);
        const rec = LotBook.lot(settlement, lotId);
        const units = K.letBy === 'flat' ? { flats: Math.max(1, Math.round(_num(K.flats, 4))), flatTenants: [] }
            : K.letBy === 'house' ? {} : { rooms: Math.max(1, Math.round(_num(K.rooms, 6))), lodgers: [] };
        rec.built = {
            type: K.design || kind, letKind: kind, letBy: K.letBy || 'room', kind: 'house', name: K.name, by: 'player', readyDay: day + q.days, cost: q.total,
            let: true, tenant: null, ...units, dwelling: K.dwelling || kind, rentLevel: 'fair', cond: 100, upkeep: true, upkeepDay: day + q.days,
            ...(q.bare ? { bare: 1 } : {}), ...(crew.length ? { builders: crew.slice(0, 4) } : {}),
        };
        const what = K.letBy === 'flat' ? `${rec.built.flats} flats to let to households` : K.letBy === 'house' ? `one house to let to ${K.wellOff ? 'a well-off household' : 'a household'}`
            : `${rec.built.rooms} ${K.letBy === 'bed' ? 'beds' : 'rooms'} to let`;
        const hands = crew.length ? ` ${crew.slice(0, 3).join(', ')}${crew.length > 3 ? ' and others' : ''} of the town's builders are at work on it.` : '';
        const bare = q.bare ? ` The market is short of ${q.short.join(' and ')}: it goes up slower.` : '';
        const mine = Object.keys(stored).length ? ` ${BuildStores.describe(stored)} came from ${BuildStores.where(player, settlement)}.` : '';
        return {
            success: true, cost: q.total, days: q.days, quote: q,
            text: `Work begins on ${K.label || K.name.toLowerCase()} on your lot in ${settlement.name} (${Utils.formatGold(q.total)}g: ${Utils.formatGold(q.matCost)}g of timber and stone bought in town, ${Utils.formatGold(q.wages)}g in wages): ${what}. It stands in ${q.days} days; tenants pay about ${Utils.formatGold(this.unitRent(settlement, rec.built))}g a day each.${mine}${hands}${bare}`,
        };
    },

    /**
     * Build to let from the property build menu: on a bare lot of the player's
     * in this town (opts.lotId, a lot picked on the town map), else a free lot
     * bought for it (buyLot) — then built (buildTenementOnLot).
     */
    buildToLet(player, world, settlement, kind, opts = {}) {
        if (!player || !settlement) return { success: false, reason: 'There is no town here.' };
        const K = this.tenementKind(kind);
        if (!K) return { success: false, reason: 'No such building.' };
        if (!this.mayBuildTenement(settlement, kind)) return { success: false, reason: this._gateReason(settlement, K) };
        const at = this.lotForProperty(player, settlement, opts);
        if (!at.ok) return { success: false, reason: at.reason };
        const q = this.rentalQuote(settlement, kind, player);
        const lotPrice = LotBook.lot(settlement, at.lotId) ? 0 : _num(at.price);
        if (_num(player.gold) < q.total + lotPrice) return { success: false, reason: `${K.name} comes to ${Utils.formatGold(q.total)}g${lotPrice ? `, and a building lot to ${Utils.formatGold(lotPrice)}g` : ''}; you have ${Utils.formatGold(_num(player.gold))}g.` };
        let bought = null;
        if (!LotBook.lot(settlement, at.lotId)) {
            bought = this.buyLot(player, world, settlement, { id: at.lotId, w: at.w || 6, h: at.h || 5 });
            if (!bought.success) return bought;
        }
        const res = this.buildTenementOnLot(player, world, settlement, at.lotId, kind);
        if (!res.success) return res;
        return { ...res, lotId: at.lotId, lotPrice: bought ? bought.price : 0, text: `${bought ? `A building lot is bought for it (${Utils.formatGold(bought.price)}g). ` : ''}${res.text}` };
    },

    tenementKind(kind) {
        const P = TownHousing.config().player || {};
        return (P.kinds && P.kinds[kind]) || null;
    },

    /** Kinds the player may raise here: [{ id, name, icon, letBy, rooms, flats, units, cost, days, short, rent, desc }] */
    tenementKinds(settlement, player = null, opts = {}) {
        const P = TownHousing.config().player || {};
        // (opts.all: the kinds barred here too, each with `blocked` — why not, for the build menu to grey)
        return Object.entries(P.kinds || {}).filter(([id]) => (opts && opts.all) || this.mayBuildTenement(settlement, id)).map(([id, K]) => {
            const blocked = this.mayBuildTenement(settlement, id) ? null : this._gateReason(settlement, K);
            const q = this.rentalQuote(settlement, id, player);
            const letBy = K.letBy || 'room';
            const units = letBy === 'flat' ? Math.round(_num(K.flats, 4)) : letBy === 'house' ? 1 : Math.round(_num(K.rooms));
            const rent = this.unitRent(settlement, { letKind: id, rooms: letBy === 'flat' || letBy === 'house' ? 0 : units, flats: letBy === 'flat' ? units : 0, rentLevel: 'fair', cond: 100 });
            const desc = letBy === 'flat' ? `${units} flats, a household to each` : letBy === 'house' ? (K.wellOff ? 'One house for a well-off household' : 'One house for a household of the town') : letBy === 'bed' ? `${units} cheap beds for lone labourers and newcomers` : `${units} rooms, a lodger to each`;
            return { id, blocked, name: K.name, icon: K.icon || '🏘️', letBy, rooms: letBy === 'flat' || letBy === 'house' ? 0 : units, flats: letBy === 'flat' ? units : 0, units, cost: q.total, days: q.days, short: q.short, rent, desc: `${desc}; about ${Utils.formatGold(rent)}g a day each. Stands in ${q.days} days${Object.keys(q.fromStore).length ? `; ${BuildStores.describe(q.fromStore)} from your store-room here` : ''}${q.bare ? ` (the market is short of ${q.short.join(' and ')})` : ''}` };
        });
    },

    mayBuildTenement(settlement, kind) {
        const K = this.tenementKind(kind);
        if (!K || !settlement) return false;
        const T = TownHousing.TYPES;
        if (T.indexOf(settlement.type) < T.indexOf(K.minType || 'town')) return false;
        // (what the town's own builders raise in its age: a hearth-age town no tenements, apartments only in stone)
        return !Array.isArray(K.eras) || K.eras.includes(TownHousing.era(settlement));
    },

    _gateReason(settlement, K) {
        const T = TownHousing.TYPES;
        if (T.indexOf(settlement.type) < T.indexOf(K.minType || 'town')) return `${settlement.name} is too small a place for ${K.label || K.name.toLowerCase()}: ${K.minType === 'city' ? 'a city' : 'a town'}'s lots take them.`;
        return `No one in ${settlement.name} builds ${K.label || K.name.toLowerCase()} yet: the town has not come to that age of building.`;
    },

    /** What the building costs here (the quote's total: materials at the market's price and the builders' wages). */
    tenementCost(settlement, kind, player = null) {
        return this.tenementKind(kind) && settlement ? this.rentalQuote(settlement, kind, player).total : 0;
    },

    /**
     * The price of raising a building to let here, from what is on the market's
     * stalls now: { materials: [{ id, want, got, price, tracked }], matCost,
     * crew, wage, wages, days, bare, short: [goods short], trades, total }.
     */
    rentalQuote(settlement, kind, player = null) {
        const K = this.tenementKind(kind) || {};
        const s = settlement;
        const type = s && s.type;
        const H = ArrivalCamps.hireConfig();
        const B = TownHousing.config().build || {};
        if (s && !s.inKind) SettlementMarket.ensure(s);
        const materials = [];
        let matCost = 0, bare = false;
        const short = [];
        // (the player's own store-room in the town gives first, at no coin: systems/buildStores.js)
        const own = player ? BuildStores.cover(player, s, K.materials || {}) : {};
        const fromStore = {};
        for (const [id, n0] of Object.entries(K.materials || {})) {
            const want = Math.max(0, Math.round(_num(n0)));
            if (!(want > 0)) continue;
            const mine = Math.min(want, _num(own[id]));
            if (mine > 0) fromStore[id] = mine;
            const rest = want - mine;
            const tracked = SettlementMarket.tracks(id) && !!(s && s.market);
            const got = tracked ? Math.min(rest, SettlementMarket.available(s, id)) : rest;
            const price = Utils.cents(_basePrice(id) * (tracked ? SettlementMarket.scarcity(s, id) : 1));
            if (mine + got < want * 0.5) bare = true;
            if (mine + got < want) short.push(id.replace(/_/g, ' '));
            matCost += got * price;
            materials.push({ id, want, got, mine, price, tracked });
        }
        matCost = Utils.cents(matCost);
        const days = Math.max(1, Math.round(_num((K.days || {})[type], 60) * (bare ? _num(B.bareDays, 1.6) : 1)));
        const crew = Math.max(1, Math.floor(_num(K.crew, 3)));
        const wage = _num(H.wage && (H.wage[type] != null ? H.wage[type] : H.wage.village), 1.5);
        const wages = Utils.cents(wage * crew * days);
        return { materials, matCost, fromStore, crew, wage, wages, days, bare, short, trades: Array.isArray(H.trades) ? H.trades : ['carpenter', 'mason', 'labourer'], total: Utils.cents(matCost + wages) };
    },

    /** Coin into the town's purse (a town keeping none: the nearest that does). */
    _payTownOr(world, s, amount) {
        if (!(amount > 0)) return 0;
        if (Economy.payTown(s, amount)) return amount;
        if (world && typeof world.getSettlementViews === 'function' && Economy.payNearest(world, s.q, s.r, amount)) return amount;
        return 0;
    },

    /**
     * Wages for a crew of the town's own hands (`trades` of its roster, free of
     * other hire, the first in `trades` first): `amount` split into their
     * purses, each taken off other work for `days`. A town keeping no roster of
     * them: into its purse. → the names of those paid
     */
    _payHands(world, s, amount, crewN, days, label, trades = null) {
        if (!(amount > 0)) return [];
        const folk = this._folkFor(world, s);
        const day = _day(world);
        const tr = Array.isArray(trades) && trades.length ? trades : ArrivalCamps.hireConfig().trades || ['carpenter', 'mason', 'labourer'];
        const crew = folk ? folk.people.filter(p => Townsfolk.isHere(p) && p.job && tr.includes(p.job.id) && p.job.employer !== 'player'
            && !(p.job.hired && _num(p.job.hired.until) > day) && !p.camp && Townsfolk.age(p, day) >= 16)
            .sort((a, z) => tr.indexOf(a.job.id) - tr.indexOf(z.job.id) || a.id - z.id).slice(0, Math.max(1, crewN)) : [];
        if (!crew.length) { this._payTownOr(world, s, amount); return []; }
        const each = Math.floor(amount / crew.length * 100) / 100;
        let rest = Utils.cents(amount - each * crew.length);
        for (const p of crew) {
            p.purse = Utils.cents(Townsfolk.purse(folk, p, world) + each + rest);
            rest = 0;
            if (days > 0) p.job.hired = { until: day + Math.max(1, Math.round(days)), label };
        }
        return crew.map(p => Townsfolk.name(p));
    },

    // ── Rents, rent levels and repair ──

    _P() { return TownHousing.config().player || {}; },

    /** The rent levels (data player.rentLevels): { low, fair, high: { name, ask, take, leave } } */
    rentLevels() {
        return { low: { name: 'Low', ask: 0.8, take: 1.6, leave: 0.6 }, fair: { name: 'Fair', ask: 1, take: 1, leave: 1 }, high: { name: 'High', ask: 1.3, take: 0.45, leave: 1.8 }, ...(this._P().rentLevels || {}) };
    },

    _level(rec) {
        const L = this.rentLevels();
        return L[rec && rec.rentLevel] || L.fair;
    },

    _upkeepTerms() {
        return { decay: 0.06, every: 30, share: 0.00025, matShare: 0.35, crew: 2, trades: ['carpenter', 'mason', 'labourer'], repairShare: 0.5, condMin: 0.6, leaveMult: 3, noLetBelow: 25, warn: [60, 40, 20], saleMin: 0.5, ...(this._P().upkeep || {}) };
    },

    /** A building's condition, 0..100 (one from before upkeep was kept: 100). */
    _cond(rec) {
        return rec && Number.isFinite(rec.cond) ? Math.max(0, Math.min(100, rec.cond)) : 100;
    },

    /** Its asking rent in disrepair: under 50, down toward condMin. */
    _condAsk(rec) {
        const c = this._cond(rec);
        if (c >= 50) return 1;
        const m = _num(this._upkeepTerms().condMin, 0.6);
        return m + (1 - m) * c / 50;
    },

    /** How readily a unit is taken: the rent level's take, less in disrepair, none past noLetBelow. */
    _takeMult(rec) {
        if (!rec || !rec.letKind) return 1;
        const c = this._cond(rec);
        if (c < _num(this._upkeepTerms().noLetBelow, 25)) return 0;
        return _num(this._level(rec).take, 1) * (c < 50 ? 0.5 : 1);
    },

    /** How readily a tenant goes: the rent level's leave, leaveMult× in disrepair. */
    _leaveMult(rec) {
        if (!rec || !rec.letKind) return 1;
        return _num(this._level(rec).leave, 1) * (this._cond(rec) < 50 ? _num(this._upkeepTerms().leaveMult, 3) : 1);
    },

    /**
     * The asking rent of one unit of a building to let (a room, a bed, a flat, the
     * house): the town's rent × its kind's share × the crowding, × the rent level
     * and its condition. A house or rooms from before the kinds: as they were.
     */
    unitRent(settlement, rec) {
        const K = rec && rec.letKind ? this.tenementKind(rec.letKind) : null;
        let base;
        if (K && K.share != null) {
            const L = this.config().letting || {};
            base = Math.max(0.1, Utils.cents(LotBook.rentPerDay(settlement && settlement.type) * _num(L.rentMult, 1) * _num(K.share) * (settlement ? TownHousing.rentMult(settlement) : 1)));
        } else if (rec && _num(rec.rooms) > 0) base = this.roomRent(settlement);
        else base = this.rentFor(settlement);
        if (!rec || !rec.letKind) return base;
        return Math.max(0.1, Utils.cents(base * _num(this._level(rec).ask, 1) * this._condAsk(rec)));
    },

    /** A month's upkeep of a building to let (share × its cost a day × every days). */
    upkeepCost(rec) {
        const U = this._upkeepTerms();
        return Utils.cents(Math.max(0.5, _num(rec && rec.cost, 500) * _num(U.share, 0.00025) * Math.max(1, _num(U.every, 30))));
    },

    /** Making good its disrepair now: (100 − condition)% × repairShare × its cost. */
    repairCost(rec) {
        const U = this._upkeepTerms();
        const c = this._cond(rec);
        return c >= 99.5 ? 0 : Utils.cents(Math.max(0.5, _num(rec && rec.cost, 500) * _num(U.repairShare, 0.5) * (100 - c) / 100));
    },

    /**
     * Pay for work on the building: matShare of it buys planks off the town's
     * market (at its price, into the town's purse), the rest to the town's
     * carpenters and masons. → { paid, hands }
     */
    _payWork(world, player, s, amount, label) {
        const U = this._upkeepTerms();
        const g = 'planks';
        const price = Math.max(0.1, _basePrice(g) * (!s.inKind && SettlementMarket.tracks(g) && s.market ? SettlementMarket.scarcity(s, g) : 1));
        // (planks of the player's own store-room in the town first, at no coin: systems/buildStores.js)
        const wanted = Math.floor(Math.max(0, amount) * _num(U.matShare, 0.35) / price);
        const ownPlanks = Math.min(wanted, BuildStores.has(player, s, g));
        const saved = Utils.cents(Math.min(amount, ownPlanks * price));
        const cost = Utils.cents(Math.min(_num(player.gold), amount - saved));
        if (!(cost > 0) && !(ownPlanks > 0)) return { paid: 0, coin: 0, hands: [], ownPlanks: 0 };
        if (ownPlanks > 0) BuildStores.take(player, s, g, ownPlanks);
        player.gold = Utils.cents(_num(player.gold) - cost);
        if (cost > 0) Ledger.record(player, 'propertyUpkeep', -cost);
        let mat = 0;
        if (!s.inKind && SettlementMarket.tracks(g) && s.market) {
            const n = Math.min(SettlementMarket.available(s, g), wanted - ownPlanks, Math.floor(cost / price));
            if (n > 0) { SettlementMarket.take(s, g, n); mat = Utils.cents(Math.min(cost, n * price)); this._payTownOr(world, s, mat); }
        }
        const hands = this._payHands(world, s, Utils.cents(cost - mat), Math.max(1, Math.floor(_num(U.crew, 2))), 1, label, U.trades);
        // (paid: the work's worth, coin and the player's own planks together)
        return { paid: Utils.cents(cost + saved), coin: cost, hands, ownPlanks };
    },

    /**
     * A day of a building to let's upkeep: its condition falls; kept, every `every`
     * days its upkeep is paid to the town's craftsmen and it is made good; unpaid
     * or neglected, it falls into disrepair (a notice past each warn mark).
     */
    _upkeepDay(world, player, h, s, rec, day, notices) {
        if (!rec || !rec.letKind) return;
        const U = this._upkeepTerms();
        const was = this._cond(rec);
        rec.cond = Math.max(0, Math.round((was - _num(U.decay, 0.06)) * 1000) / 1000);
        const name = String(rec.name || 'building').toLowerCase();
        if (rec.upkeep !== false && day - _num(rec.upkeepDay, day) >= Math.max(1, _num(U.every, 30))) {
            rec.upkeepDay = day;
            const cost = this.upkeepCost(rec);
            if (_num(player.gold) >= cost) {
                const w = this._payWork(world, player, s, cost, `keeping up your ${name}`);
                rec.cond = 100;
                rec.upkeepPaid = Utils.cents(_num(rec.upkeepPaid) + w.paid);
                rec.upkeepMissed = 0;
            } else {
                rec.upkeepMissed = _num(rec.upkeepMissed) + 1;
                notices.push({ icon: '🏚️', title: 'Upkeep Unpaid', text: `You could not find the ${Utils.formatGold(cost)}g to keep up your ${name} in ${s.name}: it is falling into disrepair (condition ${Math.round(rec.cond)}%).`, type: 'warning' });
            }
        }
        const now = this._cond(rec);
        for (const mark of Array.isArray(U.warn) ? U.warn : []) {
            if (was >= mark && now < mark) {
                const bad = now < _num(U.noLetBelow, 25) ? 'No one will take a room in it now.' : now < 50 ? 'Its tenants grumble and drift away, and it asks less rent.' : 'The roof leaks and the plaster cracks.';
                notices.push({ icon: '🏚️', title: 'Disrepair', text: `Your ${name} in ${s.name} is in disrepair (condition ${Math.round(now)}%). ${bad} Have it repaired, or keep up its upkeep.`, type: 'warning' });
                break;
            }
        }
    },

    /** The building to let of a holding: { s, rec, ready }, else { reason }. */
    _letBuilding(player, world, q, r, ref) {
        const lr = this._letRecord(world, _findHolding(player, q, r, ref));
        if (!lr) return { reason: 'You have no building to let there.' };
        return lr;
    },

    /** Set its rent level (the asking ceiling): sitting tenants paying over the new asking come down to it. */
    setRentLevel(player, world, q, r, ref, level) {
        const lr = this._letBuilding(player, world, q, r, ref);
        if (lr.reason) return { success: false, reason: lr.reason };
        const L = this.rentLevels();
        if (!L[level]) return { success: false, reason: 'No such rent.' };
        if (!lr.rec.letKind) return { success: false, reason: 'That house is let at the town\'s rent.' };
        lr.rec.rentLevel = level;
        const ask = this.unitRent(lr.s, lr.rec);
        for (const t of this._occupants(lr.rec)) if (_num(t.rent) > ask) t.rent = ask;
        const unit = _num(lr.rec.flats) ? ' a flat' : _num(lr.rec.rooms) ? (lr.rec.letBy === 'bed' ? ' a bed' : ' a room') : '';
        const note = level === 'high' ? ' Fewer will take it, and more will leave.' : level === 'low' ? ' It fills faster, and they stay.' : '';
        return { success: true, text: `${L[level].name} rents on your ${String(lr.rec.name || 'house').toLowerCase()} in ${lr.s.name}: up to ${Utils.formatGold(ask)}g a day${unit}.${note}` };
    },

    /** Keep up its upkeep (paid monthly to the town's craftsmen), or let it go. */
    setUpkeep(player, world, q, r, ref, on) {
        const lr = this._letBuilding(player, world, q, r, ref);
        if (lr.reason || !lr.rec.letKind) return { success: false, reason: lr.reason || 'That house keeps itself.' };
        lr.rec.upkeep = !!on;
        return { success: true, text: on ? `The town's carpenters and masons will keep up your ${String(lr.rec.name).toLowerCase()} in ${lr.s.name}: about ${Utils.formatGold(this.upkeepCost(lr.rec))}g a month.` : `You stop paying for upkeep on your ${String(lr.rec.name).toLowerCase()} in ${lr.s.name}. It will fall into disrepair.` };
    },

    /** Repair it now: the town's craftsmen paid to make its disrepair good. */
    repairLet(player, world, q, r, ref) {
        const lr = this._letBuilding(player, world, q, r, ref);
        if (lr.reason || !lr.rec.letKind) return { success: false, reason: lr.reason || 'Nothing to repair.' };
        const cost = this.repairCost(lr.rec);
        if (!(cost > 0)) return { success: false, reason: 'It is in good repair.' };
        if (_num(player.gold) < cost) return { success: false, reason: `Repairs come to ${Utils.formatGold(cost)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        const w = this._payWork(world, player, lr.s, cost, `repairing your ${String(lr.rec.name).toLowerCase()}`);
        lr.rec.cond = 100;
        lr.rec.upkeepDay = _day(world);
        const coin = w.coin;
        const own = w.ownPlanks > 0 ? ` (${w.ownPlanks} planks from ${BuildStores.where(player, lr.s)})` : '';
        return { success: true, cost: coin, text: `Your ${String(lr.rec.name).toLowerCase()} in ${lr.s.name} is repaired for ${Utils.formatGold(coin)}g${own}${w.hands.length ? `, by ${w.hands.slice(0, 2).join(' and ')}` : ''}.` };
    },

    /** Everyone renting in a building: its tenant, lodgers and flats' households. */
    _occupants(rec) {
        if (!rec) return [];
        return [rec.tenant, ...(Array.isArray(rec.lodgers) ? rec.lodgers : []), ...(Array.isArray(rec.flatTenants) ? rec.flatTenants : [])].filter(Boolean);
    },

    /** Put one lodger or flat's household out (`who`: their head's id, or '#i' the i-th). Their arrears are lost. */
    putOutOne(player, world, q, r, ref, who) {
        const lr = this._letBuilding(player, world, q, r, ref);
        if (lr.reason) return { success: false, reason: lr.reason };
        for (const key of ['lodgers', 'flatTenants']) {
            const list = Array.isArray(lr.rec[key]) ? lr.rec[key] : [];
            const i = String(who).startsWith('#') ? Number(String(who).slice(1)) : list.findIndex(t => String(t.pid) === String(who));
            const t = Number.isInteger(i) && i >= 0 ? list[i] : null;
            if (!t) continue;
            this._moveOut(lr.s, t, ref);
            list.splice(i, 1);
            const owed = _num(t.owed);
            return { success: true, text: `${t.name} is put out of your ${String(lr.rec.name || 'house').toLowerCase()} in ${lr.s.name}${owed ? `, ${Utils.formatGold(owed)}g of rent unpaid` : ''}.` };
        }
        return { success: false, reason: 'No such tenant.' };
    },
    /** A vacant house's daily rent in this town (dearer when it is crowded). */
    houseRent(settlement) {
        return Math.max(1, Math.round(LotBook.rentPerDay(settlement && settlement.type) * (settlement ? TownHousing.rentMult(settlement) : 1)));
    },

    /** A room's daily rent to a lodger (the town's rent × roomShare × its crowding). */
    roomRent(settlement) {
        const P = TownHousing.config().player || {};
        const L = this.config().letting || {};
        return Math.max(0.1, Utils.cents(LotBook.rentPerDay(settlement && settlement.type) * _num(L.rentMult, 1) * _num(P.roomShare, 0.35) * (settlement ? TownHousing.rentMult(settlement) : 1)));
    },

    /**
     * A day of the player's rooms: lodgers come (the oftener the more
     * crowded the town), pay the room's rent out of their own purse (a town
     * with no roster: a name, out of the town's people's purse, now and then
     * missing it), or leave. -> the rent taken
     */
    _roomsDay(world, player, h, s, rec, day, book, notices) {
        const P = TownHousing.config().player || {};
        if (!Array.isArray(rec.lodgers)) rec.lodgers = [];
        const rnd = _rng(`${day}|rooms|${s.name}|${s.q},${s.r}|${_ref(h)}`);
        const crowd = TownHousing.crowd(s);
        // (the rent level and its repair: how readily a room is taken — a high rent or a leaking roof, fewer)
        const pull = _num(P.tenantChance, 0.1) * Math.max(0.2, Math.min(3, 1 + (crowd - 0.95) * 6)) * this._takeMult(rec);
        const rooms = Math.max(1, _num(rec.rooms, 1));
        const ask = this.unitRent(s, rec);
        const K = rec.letKind ? this.tenementKind(rec.letKind) : null;
        const perDay = Math.max(1, Math.floor(_num(K && K.perDay, 2)));
        // (the town's roster reckoned if need be: its lodgers are real people — names only where it can keep none)
        if (this._folkFor(world, s)) {
            rec.lodgers = rec.lodgers.map(t => (this._named(t) ? t : this._realTenant(world, s, { ...t, q: h.q, r: h.r }, _ref(h), rnd, true, ask))).filter(Boolean);
        }
        // (lodgers come one at a time, a couple a day at most — a lodging house's beds a few)
        for (let i = 0; i < perDay && rec.let && rec.lodgers.length < rooms; i++) {
            if (rnd() >= pull) break;
            // (one of the town's people living alone, the neediest first; a town with no roster: a name)
            const found = this._seekTenant(world, s, rnd, _ref(h), true);
            if (!found && this._folk(s)) break;
            const who = found ? this._moveIn(s, h.q, h.r, _ref(h), found, true) : { name: _tenantName(s, rnd, this.config().ai || {}) };
            // (the room's rent: what the lodger can pay, up to what it asks)
            rec.lodgers.push({ ...who, since: day, rent: found ? this.tenantRent(world, s, found.ids, ask) : ask, owed: 0 });
            if (rec.lodgers.length === rooms) notices.push({ icon: '🔑', title: rec.letBy === 'bed' ? 'Every Bed Taken' : 'Every Room Let', text: `Every ${rec.letBy === 'bed' ? 'bed' : 'room'} of your ${String(rec.name || 'tenement').toLowerCase()} in ${s.name} is let.`, type: 'info' });
        }
        let taken = 0;
        const keep = [];
        const ref = _ref(h);
        for (const t of rec.lodgers) {
            if (t.since === day) { keep.push(t); continue; }
            // (dead, or moved away: the room is free)
            if (this._stillThere(world, s, t, ref) === 'gone') { this._moveOut(s, t, ref); continue; }
            if (rnd() < _num(P.leaveChance, 0.01) * (crowd < 0.9 ? 3 : 1) * this._leaveMult(rec)) { this._moveOut(s, t, ref); continue; }
            // (a townsperson pays out of their purse; short, arrears; long behind, put out)
            if (this._named(t)) {
                const res = this._rentDue(world, s, t, ask, day);
                taken += res.paid;
                if (res.short && _num(t.owed) > _num(t.rent) * 8) { this._putOut(world, s, t, ref); continue; }
                keep.push(t);
                continue;
            }
            if (rnd() < _num(P.missChance, 0.04)) {
                t.owed = _num(t.owed) + _num(t.rent);
                if (t.owed > _num(t.rent) * 8) { this._moveOut(s, t, ref); continue; }
                keep.push(t);
                continue;
            }
            const due = _num(t.rent) + Math.min(_num(t.owed), _num(t.rent));
            // (a town keeping no roster: a lodger only a name, paying out of the town's people's common purse)
            const paid = Utils.cents(Economy.drawTown(s, due));
            t.owed = Math.max(0, _num(t.owed) - Math.max(0, paid - _num(t.rent)));
            taken += paid;
            keep.push(t);
        }
        rec.lodgers = keep;
        if (taken > 0) {
            player.gold = _num(player.gold) + taken;
            Ledger.record(player, 'townRentIncome', taken);
            book.collected += taken;
            const k = `${h.q},${h.r}|${_ref(h)}`;
            if (!book.from.includes(k)) book.from.push(k);
        }
        return taken;
    },

    /** Put every lodger (or every flat's household) out of the player's building. */
    clearLodgers(player, world, q, r, ref) {
        const lr = this._letRecord(world, _findHolding(player, q, r, ref));
        const key = lr && Array.isArray(lr.rec.flatTenants) && lr.rec.flatTenants.length ? 'flatTenants' : 'lodgers';
        if (!lr || !Array.isArray(lr.rec[key]) || !lr.rec[key].length) return { success: false, reason: 'No lodgers there.' };
        const n = lr.rec[key].length;
        for (const t of lr.rec[key]) this._moveOut(lr.s, t, ref);
        lr.rec[key] = [];
        const who = key === 'flatTenants' ? `household${n === 1 ? '' : 's'}` : `lodger${n === 1 ? '' : 's'}`;
        return { success: true, text: `${n} ${who} put out of your ${String(lr.rec.name || 'rooms').toLowerCase()} in ${lr.s.name}.` };
    },

    // ──────────── FLATS: AN APARTMENT BLOCK, A HOUSEHOLD TO EACH ────────────
    //
    // An apartment block's flats (rec.flats, its households rec.flatTenants)
    // are let as whole houses are, a flat at a time: to real households of the
    // town's roster, the neediest first (a newcomers' camp's, then newcomers'),
    // marked as living there (p.tenancy, p.lotHome); each flat's rent set on its
    // household's means up to the flat's asking (unitRent), out of their own
    // purses; short, arrears and the rent down to what they can pay; long
    // behind (letting.leaveAfterMissed days), put out. A town with no roster: names.

    /**
     * A day of an apartment block's flats, whoever owns it (`by` their key): a
     * household or so taken in, each flat's rent due. → { paid, came: [t], gone: [t], out: [t], lowered: [[t, was]], full }
     */
    _flatsTick(world, s, rec, ref, hq, hr, by, day, rnd) {
        const L = this.config().letting || {};
        const P = TownHousing.config().player || {};
        if (!Array.isArray(rec.flatTenants)) rec.flatTenants = [];
        const out = { paid: 0, came: [], gone: [], out: [], lowered: [], full: false };
        const flats = Math.max(1, Math.floor(_num(rec.flats, 1)));
        const ask = this.unitRent(s, rec);
        const folk = this._folkFor(world, s);
        // (flats let before the town's roster was reckoned: real households take them, else they stand empty)
        if (folk) rec.flatTenants = rec.flatTenants.map(t => (this._named(t) ? t : this._realTenant(world, s, { ...t, q: hq, r: hr }, ref, rnd, false, ask))).filter(Boolean);
        const K = rec.letKind ? this.tenementKind(rec.letKind) : null;
        const crowd = TownHousing.crowd(s);
        const pull = _num(L.tenantChance, 0.12) * Math.max(0.3, Math.min(2.5, 1 + (crowd - 0.95) * 4)) * this._takeMult(rec);
        for (let i = 0; i < Math.max(1, Math.floor(_num(K && K.perDay, 1))) && rec.let !== false && rec.flatTenants.length < flats; i++) {
            if (rnd() >= pull) break;
            const found = folk ? this._seekTenant(world, s, rnd, ref, false) : null;
            if (!found && folk) break;
            const who = found ? this._moveIn(s, hq, hr, ref, found, false, by) : { name: _tenantName(s, rnd, this.config().ai || {}) };
            const t = { ...who, since: day, rent: found ? this.tenantRent(world, s, found.ids, ask) : ask, paidDay: null, owed: 0, missed: 0 };
            if (found && found.camp) t.camp = 1;
            rec.flatTenants.push(t);
            out.came.push(t);
            if (rec.flatTenants.length === flats) out.full = true;
        }
        const keep = [];
        for (const t of rec.flatTenants) {
            if (t.since === day) { keep.push(t); continue; }
            if (this._stillThere(world, s, t, ref) === 'gone') { this._moveOut(s, t, ref); out.gone.push(t); continue; }
            if (rnd() < _num(P.leaveChance, 0.01) * 0.5 * this._leaveMult(rec)) { this._moveOut(s, t, ref); out.gone.push(t); continue; }
            if (this._named(t)) {
                const res = this._rentDue(world, s, t, ask, day);
                out.paid = Utils.cents(out.paid + res.paid);
                if (res.short && t.missed >= _num(L.leaveAfterMissed, 10)) { this._putOut(world, s, t, ref); out.out.push(t); continue; }
                if (res.lowered) out.lowered.push([t, res.was]);
                keep.push(t);
                continue;
            }
            // (a town keeping no roster: a household only a name, paying out of the town's people's common purse)
            const rent = _num(t.rent, ask);
            if (rnd() < _num(L.missChance, 0.03)) {
                t.missed = _num(t.missed) + 1;
                t.owed = Utils.cents(_num(t.owed) + rent);
                if (t.missed >= _num(L.leaveAfterMissed, 10)) { out.gone.push(t); continue; }
                keep.push(t);
                continue;
            }
            const back = Math.min(_num(t.owed), rent);
            const got = Utils.cents(Economy.drawTown(s, rent + back));
            t.owed = Utils.cents(Math.max(0, _num(t.owed) - Math.max(0, got - rent)));
            t.missed = 0;
            t.paidDay = day;
            out.paid = Utils.cents(out.paid + got);
            keep.push(t);
        }
        rec.flatTenants = keep;
        return out;
    },

    /** The player's apartment block, for a day: the flats' rents into their purse, and word of who came and went. */
    _flatsDay(world, player, h, s, rec, day, book, notices) {
        const ref = _ref(h);
        const rnd = _rng(`${day}|flats|${s.name}|${s.q},${s.r}|${ref}`);
        const res = this._flatsTick(world, s, rec, ref, h.q, h.r, 'player', day, rnd);
        const where = `your ${String(rec.name || 'apartment block').toLowerCase()} in ${s.name}`;
        for (const t of res.came) {
            const kin = (t.ids || []).length > 1 ? ` with ${t.ids.length - 1 === 1 ? 'one of their family' : `${t.ids.length - 1} of their family`}` : '';
            notices.push({ icon: '🔑', title: 'A Flat Let', text: `${t.name}${t.camp ? ', out of the newcomers\' camp,' : ''} takes a flat in ${where}${kin} at ${Utils.formatGold(t.rent)}g a day.`, type: 'info' });
        }
        if (res.full) notices.push({ icon: '🔑', title: 'Every Flat Let', text: `Every flat in ${where} is let.`, type: 'info' });
        for (const t of res.out) notices.push({ icon: '🏚️', title: 'A Household Put Out', text: `${t.name} is ${t.missed} days behind on their flat in ${where}, owing you ${Utils.formatGold(t.owed)}g they cannot pay. They are put out; the flat is to let again.`, type: 'warning' });
        for (const [t, was] of res.lowered) notices.push({ icon: '⚠️', title: 'Rent Lowered', text: `${t.name} couldn't find the ${Utils.formatGold(was)}g rent on their flat in ${where}. It comes down to ${Utils.formatGold(t.rent)}g a day: what their household can pay.`, type: 'warning' });
        if (res.paid > 0) {
            player.gold = Utils.cents(_num(player.gold) + res.paid);
            Ledger.record(player, 'townRentIncome', res.paid);
            book.collected += res.paid;
            const k = `${h.q},${h.r}|${ref}`;
            if (!book.from.includes(k)) book.from.push(k);
        }
        return res.paid;
    },

    // ──────────── TENANTS: TOWNSFOLK WHO LIVE IN YOUR HOUSES ────────────
    //
    // A tenant is a household of the town's roster (systems/townsfolk.js;
    // households as systems/migration.js reckons them): the neediest first —
    // a newcomers' camp household still without a lot (systems/arrivalCamps.js:
    // it leaves the camp, counted housed), then newcomers of the last months,
    // then any household without a house of its own (p.lotHome). Its people
    // are marked as living there (p.tenancy = { q, r, ref, by: 'player' }, and
    // a whole house p.lotHome = ref), so no one rents two of your houses or is
    // housed twice. The rent, set on the household's means, comes out of its
    // own purses (the head's first); short, arrears, and long behind they are
    // put out (see RENT, below). The head dead, the eldest
    // left keeps the house; all dead or moved, it is to let again. A lodger is
    // one grown townsperson living alone. A town keeping no roster: a name
    // from the data, the rent the town's (as before).

    _folk(s) {
        const f = s && s.folk;
        return f && Array.isArray(f.people) ? f : null;
    },

    /**
     * The town's roster, reckoned now if no one has walked its streets yet
     * (Townsfolk.seed): the player's tenants are its real households, not names.
     * → the roster, or null when the town can keep none
     */
    _folkFor(world, s) {
        const have = this._folk(s);
        if (have || !s || !world || !Number.isFinite(s.q)) return have;
        try { Townsfolk.seed(s, world, { q: s.q, r: s.r }); } catch (e) { /* a town that keeps no roster */ }
        return this._folk(s);
    },

    /**
     * A tenant or lodger only a name (let before the town's roster was reckoned)
     * in a town that now keeps one: a real household takes their place, else the
     * name is gone and the place to let. (Their arrears were owed by no one.)
     * → the real tenant's record, or null
     */
    _realTenant(world, s, t, ref, rnd, single, asking) {
        const found = this._seekTenant(world, s, rnd, ref, single);
        if (!found) return null;
        const who = this._moveIn(s, t.q != null ? t.q : s.q, t.r != null ? t.r : s.r, ref, found, single);
        return { ...who, since: t.since, rent: this.tenantRent(world, s, found.ids, asking), paidDay: null, owed: 0, missed: 0 };
    },

    /** Is this record (a tenant's or a lodger's) a townsperson's? */
    _named(t) {
        return !!t && t.pid != null;
    },

    /**
     * A household of the town to take a house (or, `single`, a lone grown
     * townsperson to take a room), the neediest first — opts.wellOff (a
     * townhouse): the household of the best means. → { head, ids } or null
     */
    _seekTenant(world, s, rnd, ref, single = false, opts = {}) {
        const folk = this._folk(s);
        if (!folk) return null;
        const day = _day(world);
        const camp = s.growth && s.growth.camp;
        const campHh = camp && Array.isArray(camp.hh) ? camp.hh : [];
        const tiers = [[], [], []];
        const shun = _num(this._meansTerms().shunDays, 60);
        for (const g of Migration.households(folk, day)) {
            if (!g.length) continue;
            if (g.some(p => p.tenancy || p.lotHome || p.farCall || ['noble', 'priest'].includes(p.role))) continue;
            // (put out of a house for its rent lately: no landlord lets them a whole house again yet; a room, perhaps)
            if (!single && g.some(p => p.putOut != null && day - p.putOut < shun)) continue;
            const adults = g.filter(p => Townsfolk.age(p, day) >= 16).sort((a, b) => Townsfolk.age(b, day) - Townsfolk.age(a, day) || a.id - b.id);
            if (!adults.length) continue;
            if (single && (g.length !== 1 || (adults[0].spouse != null && Townsfolk.isHere(Townsfolk.get(folk, adults[0].spouse))))) continue;
            const inCamp = g.some(p => p.camp);
            if (inCamp) {
                // (a camp household whose lot is already found waits for its own house)
                const h = campHh.find(x => x.ids && x.ids.includes(adults[0].id));
                if (h && (h.lot || h.housed)) continue;
                tiers[0].push({ head: adults[0], ids: g.map(p => p.id), camp: h || null });
                continue;
            }
            const fresh = g.some(p => p.mig && day - _num(p.mig.d, -1e9) <= _num((this.config().letting || {}).newcomerDays, 120));
            tiers[fresh ? 1 : 2].push({ head: adults[0], ids: g.map(p => p.id), camp: null });
        }
        if (opts && opts.wellOff) {
            // (a well-off household, not out of the camp: its means a day, its people's trades and savings)
            const rich = tiers[1].concat(tiers[2]).map(x => {
                const m = this.householdMeans(world, s, x.ids);
                return { x, w: m.pay - m.board + _num(this._meansTerms().savingsShare) * m.savings };
            }).filter(e => e.w > 0).sort((a, b) => b.w - a.w || a.x.head.id - b.x.head.id);
            return rich.length ? rich[0].x : null;
        }
        const pool = tiers.find(t => t.length);
        if (!pool) return null;
        pool.sort((a, b) => a.head.id - b.head.id);
        return pool[Math.floor(rnd() * pool.length) % pool.length];
    },

    /** They move in: marked as living there; a camp household leaves the camp. → the tenant's fields */
    _moveIn(s, hq, hr, ref, found, room = false, by = 'player') {
        const folk = this._folk(s);
        for (const id of found.ids) {
            const p = Townsfolk.get(folk, id);
            if (!p) continue;
            p.tenancy = { q: hq, r: hr, ref, by, ...(room ? { room: true } : {}) };
            if (!room && !p.lotHome) p.lotHome = ref;
            if (p.camp) delete p.camp;
        }
        const camp = s.growth && s.growth.camp;
        if (found.camp && camp) {
            found.camp.housed = true;
            found.camp.lot = found.camp.lot || 'let';
            camp.housed = Math.min(_num(camp.n), _num(camp.housed) + found.ids.length);
        }
        return { name: Townsfolk.name(found.head), pid: found.head.id, ids: found.ids.slice() };
    },

    /** The house changes hands with them in it: they rent from its new owner (`by`). */
    _newLandlord(s, t, ref, by) {
        const folk = this._folk(s);
        if (!folk || !t || !this._named(t)) return;
        for (const id of t.ids || [t.pid]) {
            const p = Townsfolk.get(folk, id);
            if (p && p.tenancy && p.tenancy.ref === ref) p.tenancy.by = by;
        }
    },

    /** They are no longer your tenants (put out, gone, the house sold: `stay` keeps them living there). */
    _moveOut(s, t, ref, stay = false) {
        const folk = this._folk(s);
        if (!folk || !t || !this._named(t)) return;
        for (const id of t.ids || [t.pid]) {
            const p = Townsfolk.get(folk, id);
            if (!p) continue;
            if (p.tenancy && p.tenancy.ref === ref) delete p.tenancy;
            if (!stay && p.lotHome === ref) delete p.lotHome;
        }
    },

    /**
     * A named tenant's household still there? The head dead or gone, the eldest
     * left takes the tenancy. → 'ok' | 'heir' | 'gone' ({ was } the head's name)
     */
    _stillThere(world, s, t, ref) {
        if (!this._named(t)) return 'ok';
        const folk = this._folk(s);
        if (!folk) return 'ok';
        const day = _day(world);
        const here = p => p && Townsfolk.isHere(p) && p.tenancy && p.tenancy.ref === ref;
        const head = Townsfolk.get(folk, t.pid);
        t.ids = (t.ids || [t.pid]).filter(id => here(Townsfolk.get(folk, id)));
        if (here(head)) return 'ok';
        const next = t.ids.map(id => Townsfolk.get(folk, id)).filter(p => Townsfolk.age(p, day) >= 14)
            .sort((a, b) => Townsfolk.age(b, day) - Townsfolk.age(a, day) || a.id - b.id)[0];
        if (!next) return 'gone';
        t.was = t.name;
        t.pid = next.id;
        t.name = Townsfolk.name(next);
        return 'heir';
    },

    // ──────────── RENT: WHAT A HOUSEHOLD CAN PAY ────────────
    //
    // A tenant's rent is set, when they move in, on what their household can
    // pay (tenantRent): a share of its board (data/townJobs.json living: the
    // roof is part of what a household spends to live), a share of what its
    // grown people earn at their trades over their board, and a little of its
    // savings — never over what the house would ask (rentFor: the town's
    // rents and its crowding), never under means.floor. The rent comes out of
    // the household's own purses, the head's first (_takeRent); what they
    // pay for their roof comes off what they spend on board at payday
    // (person.shopped, as systems/townTrade.js books the market), so a
    // tenant is not charged twice for a roof. Short, the rest is arrears
    // (_rentDue) — unless the town keeps poor relief (a poor rate or the
    // crown's dole by law, or an almshouse's box), which may make it up, booked
    // as relief on the town's poor (settlement.poor.rentAid). Behind, the
    // landlord would rather a lower rent than an empty house: it comes down to
    // what they can pay; every reviewDays it is set again to their means (up,
    // when they earn more). Long behind, they are put out (_putOut): back to
    // the town's common housing (a lone one may take a room), not offered a
    // whole house again for shunDays. Data: data/lots.json letting.means.

    _meansTerms() {
        return { ...MEANS, ...(((this.config().letting || {}).means) || {}) };
    },

    /** A grown townsperson's day's pay at their trade (as systems/townJobs.js payday reckons it). */
    _dayPay(s, p) {
        const j = p && p.job;
        if (!j) return 0;
        if (j.employer === 'player') return _num(j.wage) / 7;
        const C = TownJobs.config();
        if (j.id === 'beggar') return _num((C.living || {}).alms, 0.15);
        const o = TownJobs.occ(j.id);
        if (!o || !(o.wage > 0) || o.pay === 'none') return 0;
        const rank = (C.ranks || {})[j.rank] || (C.ranks || {}).master || { wage: 1 };
        return _num(o.wage) * _num(rank.wage, 1) * _num(TYPE_PAY[s && s.type], 1);
    },

    /** A household's means a day: { pay (its grown people's trades), board (what it spends to live), savings (their purses) }. */
    householdMeans(world, s, ids) {
        const folk = this._folk(s);
        const out = { pay: 0, board: 0, savings: 0 };
        if (!folk) return out;
        const day = _day(world);
        const C = TownJobs.config();
        const L = C.living || {};
        const adult = _num(C.adultAge, 16);
        for (const id of ids || []) {
            const p = Townsfolk.get(folk, id);
            if (!p || !Townsfolk.isHere(p)) continue;
            if (Townsfolk.age(p, day) < adult) { out.board += _num(L.child, 0.12); continue; }
            out.board += _num(L.perDay, 0.32);
            out.pay += this._dayPay(s, p);
            if (typeof p.purse === 'number' && p.purse > 0) out.savings += p.purse;
        }
        return out;
    },

    /** The daily rent a household (its people's ids) can pay for a roof asking `asking` a day. */
    tenantRent(world, s, ids, asking) {
        const M = this._meansTerms();
        const top = Math.max(_num(M.floor, 0.05), _num(asking, 1));
        if (!this._folk(s)) return top;
        const m = this.householdMeans(world, s, ids);
        const can = m.board * _num(M.lodgingShare) + _num(M.surplusShare) * Math.max(0, m.pay - m.board) + _num(M.savingsShare) * m.savings;
        return Utils.cents(Math.max(_num(M.floor, 0.05), Math.min(top, can)));
    },

    /** The household's grown people who pay, the head first. */
    _payers(s, t) {
        const folk = this._folk(s);
        if (!folk || !this._named(t)) return [];
        const out = [];
        for (const id of [t.pid, ...(t.ids || []).filter(x => x !== t.pid)]) {
            const p = Townsfolk.get(folk, id);
            if (p && Townsfolk.isHere(p) && p.role !== 'child') out.push(p);
        }
        return out;
    },

    /**
     * A day's rent from a named tenant: out of their household's purses, the
     * head's first; short, the town's poor relief where it keeps one (booked).
     * What is paid comes off their board at payday. → paid
     */
    _takeRent(world, s, t, due) {
        if (!(due > 0)) return 0;
        const folk = this._folk(s);
        const payers = this._payers(s, t);
        let paid = 0;
        for (const p of payers) {
            if (due - paid <= 0.004) break;
            Townsfolk.purse(folk, p, world);
            const take = Utils.cents(Math.min(Math.max(0, _num(p.purse)), due - paid));
            if (take > 0) { p.purse = Utils.cents(_num(p.purse) - take); paid = Utils.cents(paid + take); }
        }
        if (due - paid > 0.004 && payers.length) paid = Utils.cents(paid + this._rentRelief(world, s, Utils.cents(due - paid)));
        // (the roof is part of their board: what they pay for it they don't spend on board — townJobs payday)
        const head = payers[0];
        if (head && paid > 0) {
            const L = TownJobs.config().living || {};
            const roof = _num(L.perDay, 0.32) * _num(this._meansTerms().lodgingShare) * payers.length;
            head.shopped = Utils.cents(_num(head.shopped) + Math.min(paid, roof));
        }
        return paid;
    },

    /**
     * A rent the tenant can't make up, out of the town's poor relief — only where
     * it keeps one (the realm's poor rate or the crown's dole, the town's own rate,
     * an almshouse's box): the box, then the church's alms (TownPoor.namedRelief),
     * booked on the town's poor (poor.rentAid, poor.rentAidDay). → paid
     */
    _rentRelief(world, s, want) {
        if (!(want > 0) || !s || s.inKind || !TownPoor.on()) return 0;
        const box = !!s.poor && _num(s.poor.box) > 0;
        if (!box && TownPoor.relief(world, s) === 'charity') return 0;
        const got = Utils.cents(TownPoor.namedRelief(world, s, want));
        if (got > 0) {
            const P = TownPoor.ensure(s);
            P.rentAid = Utils.cents(_num(P.rentAid) + got);
            P.rentAidDay = _day(world);
        }
        return got;
    },

    /**
     * A named tenant's rent day: the day's rent and up to a day's arrears out of
     * their purses. Short: the rest is arrears, and the rent comes down to what
     * they can pay (an empty house pays nothing). Every reviewDays it is set again
     * to their means (up only). → { paid, short, lowered, was }
     */
    _rentDue(world, s, t, asking, day) {
        const M = this._meansTerms();
        const rent = _num(t.rent, asking);
        const back = Math.min(Math.max(0, _num(t.owed)), rent);
        const paid = this._takeRent(world, s, t, Utils.cents(rent + back));
        if (paid + 0.004 >= rent) {
            t.owed = Utils.cents(Math.max(0, _num(t.owed) - (paid - rent)));
            t.missed = 0;
            t.paidDay = day;
            if (day - _num(t.reviewed, _num(t.since, day)) >= _num(M.reviewDays, 120)) {
                t.reviewed = day;
                const fair = this.tenantRent(world, s, t.ids || [t.pid], asking);
                if (fair > rent * _num(M.raiseOver, 1.15)) t.rent = fair;
            }
            return { paid, short: false, lowered: false, was: rent };
        }
        t.owed = Utils.cents(_num(t.owed) + rent - paid);
        t.missed = _num(t.missed) + 1;
        const fair = this.tenantRent(world, s, t.ids || [t.pid], asking);
        let lowered = false;
        if (fair + 0.004 < rent) { t.rent = fair; t.reviewed = day; lowered = true; }
        return { paid, short: true, lowered, was: rent };
    },

    /**
     * Long behind, they are put out: back to the town's common housing (no house
     * of their own; a lone one may still take a room), not let a whole house again
     * for shunDays. Their arrears are lost.
     */
    _putOut(world, s, t, ref) {
        this._moveOut(s, t, ref);
        const folk = this._folk(s);
        if (!folk || !this._named(t)) return;
        const day = _day(world);
        for (const id of t.ids || [t.pid]) {
            const p = Townsfolk.get(folk, id);
            if (p && Townsfolk.isHere(p)) p.putOut = day;
        }
    },

    // ──────────── VACANT HOUSES ────────────

    rentHouse(player, world, settlement, key, name = 'the house') {
        const book = LotBook.of(settlement);
        if (!player || !key) return { success: false, reason: 'No house here.' };
        if (book.vacancies[key]) return { success: false, reason: 'Someone has taken it already.' };
        const law = Laws.mayHoldLand(world, player, settlement.kingdom);
        if (!law.ok) return { success: false, reason: law.reason };
        const rent = this.houseRent(settlement);
        if (_num(player.gold) < rent) return { success: false, reason: `The first day's rent is ${Utils.formatGold(rent)}g.` };
        player.gold -= rent;
        Ledger.record(player, 'townRent', -rent);
        Economy.payTown(settlement, rent);
        book.vacancies[key] = { status: 'rented', holder: 'player', holderName: player.name || 'You', rent, day: _day(world) };
        _holdings(player).push({ kind: 'rent', q: settlement.q, r: settlement.r, key, town: settlement.name, rent, name });
        return { success: true, text: `You take ${name} in ${settlement.name} at ${Utils.formatGold(rent)}g a day, paid at each day's end.` };
    },

    buyHouse(player, world, settlement, key, name = 'the house') {
        const book = LotBook.of(settlement);
        if (!player || !key) return { success: false, reason: 'No house here.' };
        const v = book.vacancies[key];
        if (v && v.holder !== 'player') return { success: false, reason: 'Someone has taken it already.' };
        const law = Laws.mayHoldLand(world, player, settlement.kingdom);
        if (!law.ok) return { success: false, reason: law.reason };
        if (v && v.status === 'owned') return { success: false, reason: 'It is yours already.' };
        const price = LotBook.salePrice(settlement.type);
        if (_num(player.gold) < price) return { success: false, reason: `The house costs ${Utils.formatGold(price)}g.` };
        player.gold -= price;
        Ledger.record(player, 'townLand', -price);
        Economy.payTown(settlement, price);
        book.vacancies[key] = { status: 'owned', holder: 'player', holderName: player.name || 'You', price, day: _day(world) };
        const hs = _holdings(player).filter(h => !(h.kind === 'rent' && h.key === key && h.q === settlement.q && h.r === settlement.r));
        hs.push({ kind: 'house', q: settlement.q, r: settlement.r, key, town: settlement.name, price, name });
        player.lotHoldings = hs;
        return { success: true, text: `${name} in ${settlement.name} is yours for ${Utils.formatGold(price)}g.` };
    },

    leaveHouse(player, world, settlement, key) {
        const book = LotBook.of(settlement);
        const v = book.vacancies[key];
        if (!v || v.holder !== 'player' || v.status !== 'rented') return { success: false, reason: 'You don\'t rent this house.' };
        delete book.vacancies[key];
        player.lotHoldings = _holdings(player).filter(h => !(h.kind === 'rent' && h.key === key && h.q === settlement.q && h.r === settlement.r));
        return { success: true, text: 'You hand back the key. The house stands empty again.' };
    },

    // ──────────── YOUR HOUSES TO LET ────────────

    /**
     * The record that carries a holding's letting (a bought house's vacancy,
     * or the house on a lot), with whether it stands yet; null when the
     * holding is no house of the player's own.
     */
    _letRecord(world, h) {
        const s = h && _settlementAt(world, h.q, h.r);
        if (!s) return null;
        if (h.kind === 'house') {
            const v = LotBook.vacancy(s, h.key);
            if (!v || v.holder !== 'player' || v.status !== 'owned') return null;
            return { s, rec: v, ready: true };
        }
        if (h.kind === 'lot') {
            const rec = LotBook.lot(s, h.id);
            const b = rec && LotBook.isPlayer(rec) ? rec.built : null;
            if (!b || b.kind !== 'house') return null;
            return { s, rec: b, ready: b.readyDay == null || _day(world) >= b.readyDay };
        }
        return null;
    },

    /** Offer one of your houses to let (a tenant is found within days). */
    letHouse(player, world, q, r, ref) {
        const lr = this._letRecord(world, _findHolding(player, q, r, ref));
        if (!lr) return { success: false, reason: 'You have no house there to let.' };
        if (lr.rec.tenant) return { success: false, reason: `${lr.rec.tenant.name} lives there already.` };
        lr.rec.let = true;
        return { success: true, text: `The house in ${lr.s.name} is to let at ${Utils.formatGold(this.rentFor(lr.s))}g a day. Word goes round the town.` };
    },

    /** Take a house off the letting (only with no tenant in it). */
    stopLetting(player, world, q, r, ref) {
        const lr = this._letRecord(world, _findHolding(player, q, r, ref));
        if (!lr) return { success: false, reason: 'You have no house there.' };
        if (lr.rec.tenant) return { success: false, reason: `${lr.rec.tenant.name} lives there: put them out first.` };
        lr.rec.let = false;
        return { success: true, text: `The house in ${lr.s.name} is no longer to let.` };
    },

    /** Put the tenant out (their arrears are lost); the house stays to let. */
    evictTenant(player, world, q, r, ref) {
        const lr = this._letRecord(world, _findHolding(player, q, r, ref));
        const t = lr && lr.rec.tenant;
        if (!t) return { success: false, reason: 'No one rents that house from you.' };
        this._moveOut(lr.s, t, ref);
        lr.rec.tenant = null;
        const owed = _num(t.owed);
        return { success: true, text: `${t.name} is put out of your house in ${lr.s.name}${owed ? `, ${Utils.formatGold(owed)}g of rent still unpaid` : ''}. It is to let again.` };
    },

    /** A tenant's daily rent in a town. */
    rentFor(settlement) {
        const L = this.config().letting || {};
        return Math.max(1, Math.round(LotBook.rentPerDay(settlement && settlement.type) * _num(L.rentMult, 1) * (settlement ? TownHousing.rentMult(settlement) : 1)));
    },

    // ──────────── SELLING ────────────

    _sellBack() { return Math.max(0, Math.min(1, _num(this.config().sellBack, 0.75))); },

    /** What a lot (with any house you raised on it) or a bought house fetches. */
    saleValue(world, h) {
        const s = h && _settlementAt(world, h.q, h.r);
        if (!s) return 0;
        if (h.kind === 'lot') {
            const rec = LotBook.lot(s, h.id);
            if (!LotBook.isPlayer(rec)) return 0;
            // (a building to let in disrepair fetches less: saleMin + the rest × its condition)
            const sm = _num(this._upkeepTerms().saleMin, 0.5);
            const kept = rec.built && rec.built.letKind ? sm + (1 - sm) * this._cond(rec.built) / 100 : 1;
            const house = rec.built && rec.built.kind === 'house' ? _num(rec.built.cost) * kept : 0;
            return Math.round((_num(rec.price, _num(h.price, 0)) + house) * this._sellBack());
        }
        if (h.kind === 'house') return Math.round(_num(h.price, LotBook.salePrice(s.type)) * this._sellBack());
        return 0;
    },

    /** The terms of a sale (data/lots.json sale): the lowest share of its worth taken, the town's reserve. */
    _saleTerms() {
        const S = this.config().sale || {};
        return { floor: Math.max(0, Math.min(1, _num(S.floor, 0.5))), townReserve: Math.max(1, _num(S.townReserve, 1.5)) };
    },

    /**
     * Who would buy a lot or house of the player's, and for what — out of a
     * real purse. A house (or a lot with one on it): the richest of the town's
     * people, guilds, nobles, church, merchant houses, burghers and rival Houses
     * who can pay its worth and keep their reserve (systems/townOwners.js); else
     * the town itself, when its purse can stand it. A bare lot: the town takes its
     * ground back, as far as its purse goes. No one can pay it all: the best offer,
     * if it is at least sale.floor of the worth; else no sale (said why).
     * → { ok, value, price, buyer, fell, note, reason }
     */
    saleQuote(world, player, h) {
        const s = h && _settlementAt(world, h.q, h.r);
        const value = this.saleValue(world, h);
        if (!s || !(value > 0)) return { ok: false, value, price: 0, buyer: null, reason: 'It would fetch nothing.' };
        // (a town keeping no coin: a townsman's name, the price as it stands)
        if (!_coinTown(s)) return { ok: true, value, price: value, buyer: null, legacy: true };
        const T = this._saleTerms();
        const bare = h.kind === 'lot' && !(LotBook.lot(s, h.id) || {}).built;
        const town = TownOwners.town(s);
        const townPurse = _num(Economy.townPurse(s));
        const opts = { player, houses: true, day: _day(world) };
        let buyer = bare ? null : TownOwners.findBuyer(world, s, value, opts);
        if (!buyer && townPurse >= value * T.townReserve) buyer = town;
        if (buyer) return { ok: true, value, price: value, buyer, fell: false };
        // No one can pay it all: the best offer
        let best = bare ? null : TownOwners.bestOffer(world, s, opts);
        const townOffer = Math.floor(townPurse / T.townReserve);
        if ((!best || townOffer > best.offer) && townOffer > 0) best = { h: town, offer: townOffer };
        const price = best ? Math.min(value, Math.max(0, Math.floor(best.offer))) : 0;
        if (best && price > 0 && price >= value * T.floor) {
            return { ok: true, value, price, buyer: best.h, fell: true, note: `No one in ${s.name} can pay ${Utils.formatGold(value)}g for it now; the best offer is ${Utils.formatGold(price)}g, from ${best.h.name}.` };
        }
        const offer = best && price > 0 ? ` The best offer, ${Utils.formatGold(price)}g from ${best.h.name}, is under ${Math.round(T.floor * 100)}% of its worth.` : '';
        return { ok: false, value, price, buyer: null, reason: `No one in ${s.name} can pay ${Utils.formatGold(value)}g for it now.${offer} Let it, or wait for better times.` };
    },

    /** The buyer pays: out of their purse (the town's own, for the town). → the coin taken (0: they could not) */
    _buyerPays(world, player, s, buyer, price) {
        const town = TownOwners.isTown(buyer, s);
        const got = town ? Utils.cents(Economy.drawTown(s, price)) : TownOwners.draw(world, buyer, price, 'works', player);
        if (got + 0.01 < price) {
            if (got > 0) { if (town) Economy.payTown(s, got); else TownOwners.pay(world, buyer, got, 'sales'); }
            return 0;
        }
        return got;
    },

    /**
     * The new owner's household moves into a house they bought with no one in
     * it, when they have no house of their own in town. → true when they did
     */
    _ownerMovesIn(world, s, rec, ref, owner) {
        const folk = this._folk(s);
        // (the buyer is the sitting tenant: theirs to live in now, rent-free)
        const t = rec.tenant;
        if (folk && owner && owner.kind === 'folk' && t && this._named(t) && (t.ids || [t.pid]).includes(owner.folkId)) {
            const ids = (t.ids || [t.pid]).slice();
            for (const id of ids) {
                const p = Townsfolk.get(folk, id);
                if (!p) continue;
                if (p.tenancy && p.tenancy.ref === ref) delete p.tenancy;
                p.lotHome = ref;
            }
            rec.tenant = null;
            rec.home = { pid: owner.folkId, ids };
            owner.ids = ids.slice();
            return true;
        }
        if (!folk || !owner || owner.kind !== 'folk' || rec.tenant || (Array.isArray(rec.lodgers) && rec.lodgers.length) || (Array.isArray(rec.flatTenants) && rec.flatTenants.length)) return false;
        // (a block of flats is let, not lived in by its buyer's one household)
        if (_num(rec.flats) > 0) return false;
        const head = Townsfolk.get(folk, owner.folkId);
        if (!head || !Townsfolk.isHere(head) || head.lotHome || head.tenancy) return false;
        const day = _day(world);
        const g = Migration.households(folk, day).find(x => x.some(p => p.id === head.id)) || [head];
        if (g.some(p => p.lotHome || p.tenancy)) return false;
        for (const p of g) p.lotHome = ref;
        rec.home = { pid: head.id, ids: g.map(p => p.id) };
        owner.ids = rec.home.ids.slice();
        return true;
    },

    /**
     * Sell a lot. Bare, the town takes its ground back (out of its purse); with
     * your house on it, a real buyer pays for the two out of their purse (and
     * keeps any tenant and lodgers, who rent from them now). Not while a property
     * of yours (a workshop, a shop...) stands on it.
     */
    sellLot(player, world, q, r, lotId) {
        const h = _findHolding(player, q, r, lotId);
        const s = h && _settlementAt(world, q, r);
        const rec = s && LotBook.lot(s, lotId);
        if (!h || h.kind !== 'lot' || !LotBook.isPlayer(rec)) return { success: false, reason: 'That lot is not yours.' };
        if (rec.built && rec.built.kind !== 'house') return { success: false, reason: `Your ${rec.built.name || 'building'} stands on it: it goes with the property.` };
        const day = _day(world);
        const sq = this.saleQuote(world, player, h);
        if (!sq.ok) return { success: false, reason: sq.reason };
        let value, who = null;
        if (sq.legacy) {
            // (a town keeping no coin: a townsman by name)
            value = Utils.cents(Economy.drawTown(s, sq.price));
            if (rec.built) { this._moveOut(s, rec.built.tenant, lotId, true); for (const t of rec.built.lodgers || []) this._moveOut(s, t, lotId); for (const t of rec.built.flatTenants || []) this._moveOut(s, t, lotId, true); }
            if (rec.built) {
                who = _tenantName(null, _rng(`${day}|sell|${s.name}|${lotId}`), this.config().ai || {});
                s.lotBook.lots[lotId] = { holder: `npc:${who}`, holderName: who, price: value, day, built: { type: 'house', by: `npc:${who}`, readyDay: rec.built.readyDay } };
            } else {
                delete s.lotBook.lots[lotId];
            }
        } else {
            value = this._buyerPays(world, player, s, sq.buyer, sq.price);
            if (!(value > 0)) return { success: false, reason: `${sq.buyer.name} cannot find the coin after all.` };
            who = sq.buyer.name;
            if (!rec.built) {
                // (the town's common ground again, for anyone to buy)
                delete s.lotBook.lots[lotId];
            } else {
                const key = _ownerKey(sq.buyer);
                const b = { ...rec.built, by: key, let: true };
                // (the tenant and the lodgers stay on, renting from the new owner)
                // (and the flats' households)
                for (const t of this._occupants(b)) this._newLandlord(s, t, lotId, key);
                s.lotBook.lots[lotId] = { holder: key, holderName: sq.buyer.name, owner: sq.buyer, price: value, day, boughtFrom: (player.house && player.house.name) || player.name || null, built: b };
                if (this._ownerMovesIn(world, s, b, lotId, sq.buyer)) b.let = false;
            }
        }
        player.gold = _num(player.gold) + value;
        Ledger.record(player, 'townLand', value);
        player.lotHoldings = _holdings(player).filter(x => x !== h);
        const to = who && !sq.legacy ? ` to ${who}` : '';
        const less = sq.fell ? ` (less than its worth of ${Utils.formatGold(sq.value)}g: no one could pay more)` : '';
        return { success: true, value, buyer: who, text: `You sell your lot${rec.built ? ' and its house' : ''} in ${s.name}${to} for ${Utils.formatGold(value)}g${less}.` };
    },

    /** Sell a house you bought: a real buyer pays out of their purse (and keeps any tenant). */
    sellHouse(player, world, q, r, key) {
        const h = _findHolding(player, q, r, key);
        const s = h && _settlementAt(world, q, r);
        const v = s && LotBook.vacancy(s, key);
        if (!h || h.kind !== 'house' || !v || v.holder !== 'player' || v.status !== 'owned') return { success: false, reason: 'That house is not yours.' };
        const day = _day(world);
        const sq = this.saleQuote(world, player, h);
        if (!sq.ok) return { success: false, reason: sq.reason };
        let value, who;
        if (sq.legacy) {
            value = Utils.cents(Economy.drawTown(s, sq.price));
            this._moveOut(s, v.tenant, key, true);
            who = _tenantName(null, _rng(`${day}|sellh|${s.name}|${key}`), this.config().ai || {});
            s.lotBook.vacancies[key] = { status: 'owned', holder: `npc:${who}`, holderName: who, price: value, day };
        } else {
            value = this._buyerPays(world, player, s, sq.buyer, sq.price);
            if (!(value > 0)) return { success: false, reason: `${sq.buyer.name} cannot find the coin after all.` };
            who = sq.buyer.name;
            const t = v.tenant && this._named(v.tenant) ? v.tenant : null;
            if (v.tenant && !t) this._moveOut(s, v.tenant, key);
            if (TownOwners.isTown(sq.buyer, s)) {
                // (the town's own again: empty, it stands vacant; a tenant rents it from the town)
                if (t) {
                    this._newLandlord(s, t, key, _ownerKey(sq.buyer));
                    s.lotBook.vacancies[key] = { status: 'rented', holder: `townsman:${s.q},${s.r}:${t.pid}`, holderName: t.name, owner: sq.buyer, rent: _num(t.rent, this.houseRent(s)), day, tenant: { ...t } };
                } else {
                    delete s.lotBook.vacancies[key];
                }
            } else {
                const k = _ownerKey(sq.buyer);
                this._newLandlord(s, t, key, k);
                const rec = { status: 'owned', holder: k, holderName: sq.buyer.name, owner: sq.buyer, price: value, day, boughtFrom: (player.house && player.house.name) || player.name || null, let: true, tenant: t ? { ...t } : null };
                s.lotBook.vacancies[key] = rec;
                if (this._ownerMovesIn(world, s, rec, key, sq.buyer)) rec.let = false;
            }
        }
        player.gold = _num(player.gold) + value;
        Ledger.record(player, 'townLand', value);
        player.lotHoldings = _holdings(player).filter(x => x !== h);
        const less = sq.fell ? ` (less than its worth of ${Utils.formatGold(sq.value)}g: no one could pay more)` : '';
        return { success: true, value, buyer: who, text: `${h.name || 'Your house'} in ${h.town} is sold to ${who} for ${Utils.formatGold(value)}g${less}.` };
    },

    // ──────────── THE PANEL ────────────

    /**
     * Every lot and house of the player's, as the panel shows them:
     * [{ kind, q, r, ref, town, name, state ('empty'|'building'|'built'|'rented'|'owned'),
     *    what, daysLeft, rent, paidDay, tenant, owed, missed, letting, ready, value, houseCost,
     *    canBuildHouse, canLet, canStopLetting, canEvict, canSell, canLeave }]
     */
    holdingsView(world, player) {
        const out = [];
        const day = _day(world);
        for (const h of _holdings(player || {})) {
            const s = _settlementAt(world, h.q, h.r);
            if (!s) continue;
            const row = {
                kind: h.kind, q: h.q, r: h.r, ref: _ref(h), town: s.name || h.town, name: h.name || null, state: 'empty', what: null, daysLeft: 0,
                rent: null, paidDay: null, tenant: null, owed: 0, missed: 0, letting: false, ready: true, value: 0, houseCost: 0,
                canBuildHouse: false, canLet: false, canStopLetting: false, canEvict: false, canSell: false, canLeave: false,
            };
            if (h.kind === 'lot') {
                const rec = LotBook.lot(s, h.id);
                if (!LotBook.isPlayer(rec)) continue;
                row.name = `Lot ${String(h.id).replace(/^lot/, '#')}`;
                const b = rec.built;
                if (!b) {
                    row.canBuildHouse = true;
                    row.houseCost = LotBook.houseCost(s.type);
                    row.tenements = this.tenementKinds(s);
                    row.canSell = true;
                } else if (b.kind === 'house') {
                    const unit = b.letBy === 'bed' ? 'beds' : 'rooms';
                    row.what = _num(b.flats) > 0 ? `${String(b.name || 'an apartment block').toLowerCase()}: ${b.flats} flats to let`
                        : _num(b.rooms) > 0 ? `${String(b.name || 'a tenement').toLowerCase()}: ${b.rooms} ${unit} to let`
                            : b.letKind ? String(b.name || 'a townhouse').toLowerCase() : 'a house to let';
                    if (_num(b.rooms) > 0) { row.rooms = b.rooms; row.lodgers = Array.isArray(b.lodgers) ? b.lodgers.length : 0; row.roomRent = this.unitRent(s, b); row.unit = b.letBy === 'bed' ? 'bed' : 'room'; }
                    if (_num(b.flats) > 0) { row.flats = b.flats; row.flatsLet = Array.isArray(b.flatTenants) ? b.flatTenants.length : 0; row.flatRent = this.unitRent(s, b); row.unit = 'flat'; }
                    // (a building to let of the kinds: who rents, at what, owing what; its rent level, its repair)
                    if (b.letKind) {
                        row.letKind = b.letKind;
                        row.letBy = b.letBy || 'room';
                        row.rentLevel = this.rentLevels()[b.rentLevel] ? b.rentLevel : 'fair';
                        row.cond = Math.round(this._cond(b));
                        row.upkeep = b.upkeep !== false;
                        row.upkeepCost = this.upkeepCost(b);
                        row.repairCost = this.repairCost(b);
                        row.askRent = this.unitRent(s, b);
                        if (b.builders) row.builders = b.builders.slice();
                    }
                    const occ = [...(Array.isArray(b.lodgers) ? b.lodgers : []), ...(Array.isArray(b.flatTenants) ? b.flatTenants : [])];
                    if (occ.length) {
                        row.occupants = occ.map((t, i) => ({ who: t.pid != null ? String(t.pid) : `#${i - (i >= (b.lodgers || []).length ? (b.lodgers || []).length : 0)}`, name: t.name, rent: _num(t.rent), owed: _num(t.owed), missed: _num(t.missed), size: (t.ids || []).length || 1 }));
                        row.occupantRent = Utils.cents(occ.reduce((a, t) => a + _num(t.rent), 0));
                        row.occupantOwed = Utils.cents(occ.reduce((a, t) => a + _num(t.owed), 0));
                    }
                    row.ready = b.readyDay == null || day >= b.readyDay;
                    row.state = row.ready ? 'built' : 'building';
                    row.daysLeft = row.ready ? 0 : b.readyDay - day;
                    row.canSell = true;
                } else {
                    const prop = this._lotProperty(world, h, h.id);
                    row.what = b.name || String(b.type || 'building').replace(/_/g, ' ');
                    const building = prop ? !!prop.underConstruction : false;
                    row.state = building ? 'building' : 'built';
                    row.daysLeft = building ? _num(prop.constructionDaysLeft) : 0;
                }
            } else if (h.kind === 'rent') {
                const v = LotBook.vacancy(s, h.key);
                if (!v || v.holder !== 'player') continue;
                row.state = 'rented';
                row.rent = _num(v.rent, LotBook.rentPerDay(s.type));
                row.paidDay = v.paidDay != null ? v.paidDay : v.day;
                row.canLeave = true;
            } else if (h.kind === 'house') {
                const v = LotBook.vacancy(s, h.key);
                if (!v || v.holder !== 'player') continue;
                row.state = 'owned';
                row.canSell = true;
            }
            const lr = this._letRecord(world, h);
            if (lr) {
                const t = lr.rec.tenant;
                row.letting = !!lr.rec.let;
                if (t) {
                    row.tenant = t.name;
                    row.rent = _num(t.rent, this.rentFor(s));
                    row.paidDay = t.paidDay != null ? t.paidDay : null;
                    row.owed = _num(t.owed);
                    row.missed = _num(t.missed);
                    row.canEvict = true;
                } else {
                    row.rent = lr.rec.letKind ? this.unitRent(s, lr.rec) : this.rentFor(s);
                    row.canLet = lr.ready && !lr.rec.let;
                    row.canStopLetting = !!lr.rec.let;
                }
            }
            if (row.canSell) {
                // (who would buy it, out of what purse, and whether the price falls: saleQuote)
                const sq = this.saleQuote(world, player, h);
                row.worth = sq.value;
                row.value = sq.ok ? sq.price : 0;
                row.buyer = sq.ok && sq.buyer ? sq.buyer.name : null;
                row.saleNote = sq.ok ? (sq.note || null) : sq.reason;
                row.saleOk = !!sq.ok;
            }
            out.push(row);
        }
        return out;
    },

    /** The player's property standing on a lot (for its construction days), if any. */
    _lotProperty(world, h, lotId) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(h.q, h.r) : null;
        const props = (t && t.playerProperties) || [];
        return props.find(p => p && p.lotId === lotId) || null;
    },

    // ──────────── THE DAY ────────────

    /**
     * Rent day, and the town's other buyers.
     * @returns {{ notices: Array<{icon,title,text,type}> }}
     */
    processDay(world, player) {
        const notices = [];
        const day = _day(world);
        if (player && Array.isArray(player.lotHoldings)) this._rentDay(world, player, day, notices);
        this._ownedDay(world, player, day, notices);
        this._aiDay(world, player, day, notices);
        return { notices };
    },

    // ──────────── HOUSES OWNED BY OTHERS ────────────
    //
    // Every house on a lot and every town house whose owner is someone else's
    // (rec.owner, or rec.heldBy for one passed from an ended House: player/
    // heldProperties.js) is lived in by real people: the owner's own household
    // (rec.home), else a tenant household of the town's roster (the neediest
    // first, as the player's are found) or, in a tenement, lodgers — their rent
    // out of their purses (short: arrears; see RENT), into the owner's purse. A vacant house of the town's taken
    // by a household (status 'rented', owner the town) pays the town. The
    // owner dead or gone: their heir in town, else the town (TownOwners.successor).

    /** Is this lot's building somewhere to live? */
    _isDwelling(b) {
        return !!b && b.kind !== 'property' && (b.kind === 'house' || b.type === 'house' || !!b.dwelling || !!b.tenant || _num(b.rooms) > 0 || _num(b.flats) > 0);
    },

    _ownedDay(world, player, day, notices) {
        if (!world || typeof world.getSettlementViews !== 'function') return;
        for (const view of world.getSettlementViews() || []) {
            const s = _settlementAt(world, view.q, view.r) || view;
            const book = s && s.lotBook;
            if (!book || !_coinTown(s)) continue;
            for (const [id, rec] of Object.entries(book.lots || {})) {
                // (an old save's lot held by a name, or a rival's id, with no owner record: given a real one)
                if (rec && !rec.owner && !rec.heldBy && !LotBook.isPlayer(rec)) this._adoptOwner(world, player, s, book, rec, id, true);
                if (!rec || LotBook.isPlayer(rec) || !(rec.owner || rec.heldBy) || !this._isDwelling(rec.built)) continue;
                this._houseDay(world, player, s, rec, rec.built, id, day, notices);
            }
            for (const [key, v] of Object.entries(book.vacancies || {})) {
                if (v && !v.owner && !v.heldBy && v.holder !== 'player' && this._adoptOwner(world, player, s, book, v, key, false)) continue;
                if (!v || v.holder === 'player' || !(v.owner || v.heldBy)) continue;
                this._houseDay(world, player, s, v, v, key, day, notices);
            }
        }
    },

    /**
     * A lot or house from before every owner was real (an old save, or a town
     * that kept no coin then): its holder 'npc:<name>' (or a rival House's
     * 'rival:<kingdomId>') with no owner record, so no one took its rent or
     * lived in it. Given a real owner, in a town keeping coin: the townsperson
     * of that name on its roster (their household moves in, if it has no
     * house); else the rival House, if it still stands; else a real buyer of the
     * town pays the town its worth (the late owner's goods, sold by the town);
     * else the town itself. A vacant house 'rented' by a name: that townsperson's
     * household, if it needs a roof, rents it from the town; else it stands
     * empty again. → true when the record was changed (a vacancy: replaced or gone)
     */
    _adoptOwner(world, player, s, book, rec, ref, isLot) {
        const holder = String(rec.holder || '');
        const npc = holder.startsWith('npc:');
        const rival = holder.startsWith('rival:');
        if (!npc && !rival) return false;
        const folk = this._folk(s);
        const day = _day(world);
        const name = rec.holderName || holder.slice(4);
        const person = npc && folk ? folk.people.find(p => p && Townsfolk.isHere(p) && p.role !== 'child' && Townsfolk.age(p, day) >= 16 && Townsfolk.name(p) === name) || null : null;
        const household = (p) => Migration.households(folk, day).find(g => g.some(x => x.id === p.id)) || [p];
        if (!isLot && rec.status === 'rented') {
            // (a house the town let to a name: the townsperson of that name rents it, if they need a roof)
            const g = person ? household(person) : null;
            if (g && !g.some(p => p.lotHome || p.tenancy)) {
                const town = TownOwners.town(s);
                const who = this._moveIn(s, s.q, s.r, ref, { head: person, ids: g.map(p => p.id), camp: null }, false, _ownerKey(town));
                const rent = this.tenantRent(world, s, who.ids, this.houseRent(s));
                book.vacancies[ref] = { status: 'rented', holder: `townsman:${s.q},${s.r}:${who.pid}`, holderName: who.name, owner: town, rent, day, tenant: { ...who, since: day, rent, paidDay: null, owed: 0, missed: 0 } };
            } else {
                delete book.vacancies[ref];
            }
            return true;
        }
        let owner = null;
        if (person) owner = TownOwners.folk(s, person, household(person).map(p => p.id));
        else if (rival) {
            const kid = holder.slice(6);
            const rv = Object.values((player && player.house && player.house.rivals) || {}).find(r => r && !r.extinct && String(r.kingdomId) === kid) || null;
            owner = rv ? TownOwners.rival(world, rv) : null;
        }
        if (!owner) {
            // (the late owner's house, sold by the town to the richest who can pay its worth)
            const worth = isLot ? Math.max(0, Math.round(_num(rec.price) + (rec.built ? LotBook.houseCost(s.type) : 0))) : LotBook.salePrice(s.type);
            const buyer = worth > 0 ? TownOwners.findBuyer(world, s, worth, { player, houses: true, day }) : null;
            if (buyer) {
                const got = TownOwners.draw(world, buyer, worth, 'works', player);
                if (got + 0.01 >= worth) { Economy.payTown(s, got); owner = buyer; rec.price = got; rec.day = day; rec.boughtFrom = name; } else if (got > 0) TownOwners.pay(world, buyer, got, 'sales');
            }
        }
        if (!owner) owner = TownOwners.town(s);
        if (!owner) return false;
        // (a town house come back to the town: it stands vacant, the town's own, to let)
        if (!isLot && TownOwners.isTown(owner, s)) { delete book.vacancies[ref]; return true; }
        const key = _ownerKey(owner);
        rec.owner = owner;
        rec.holder = key;
        rec.holderName = owner.name;
        const r = isLot ? rec.built : rec;
        if (r) {
            if (r.by && r.by !== 'player') r.by = key;
            // (a townsperson's household with no house of its own moves in: _houseDay)
            if (owner.kind === 'folk' && this._isDwelling(isLot ? r : { kind: 'house' })) r.forHome = true;
        }
        return !isLot;
    },

    /** The owner now (its successor written in when it is gone). → owner or null */
    _ownerOf(world, s, rec) {
        const cur = rec.owner || rec.heldBy;
        if (TownOwners.alive(world, cur)) return cur;
        const next = TownOwners.successor(world, s, cur);
        if (!next) return null;
        const key = _ownerKey(next);
        if (rec.owner) rec.owner = next;
        if (rec.heldBy) rec.heldBy = next;
        // (a vacancy rented from the town keeps its tenant as its holder)
        if (rec.status !== 'rented') { rec.holder = key; rec.holderName = next.name; }
        if (rec.built && rec.built.by && rec.built.by !== 'player') rec.built.by = key;
        return next;
    },

    /** One house owned by another, for a day: who lives there, and the rent to its owner. */
    _houseDay(world, player, s, rec, r, ref, day, notices) {
        if (r.readyDay != null && day < r.readyDay) return;
        if (r.ownDay === day) return;
        r.ownDay = day;
        const owner = this._ownerOf(world, s, rec);
        if (!owner) return;
        const by = _ownerKey(owner);
        const folk = this._folk(s);
        const townLet = rec === r && r.status === 'rented';
        // The owner's own household lives there
        if (r.home) {
            const ids = folk ? (r.home.ids || []).filter(id => { const p = Townsfolk.get(folk, id); return Townsfolk.isHere(p) && p.lotHome === ref; }) : [];
            if (ids.length) { r.home.ids = ids; return; }
            delete r.home;
            r.let = true;
        }
        if (!folk) return;
        // (a house raised for its owner's own household: they move in when it stands)
        if (r.forHome) {
            delete r.forHome;
            if (this._ownerMovesIn(world, s, r, ref, owner)) { r.let = false; return; }
        }
        if (_num(r.rooms) > 0) { this._ownedRooms(world, s, r, ref, owner, by, day); return; }
        // (an apartment block: its flats' households pay the owner)
        if (_num(r.flats) > 0) {
            const res = this._flatsTick(world, s, r, ref, s.q, s.r, by, day, _rng(`${day}|ownflats|${s.name}|${s.q},${s.r}|${ref}`));
            this._payOwner(world, s, owner, res.paid);
            return;
        }
        const L = this.config().letting || {};
        const rnd = _rng(`${day}|own|${s.name}|${s.q},${s.r}|${ref}`);
        let t = r.tenant;
        // (a tenant only a name, from before the town kept its people: gone, and the house let to a real household)
        if (t && !this._named(t)) { r.tenant = t = null; }
        if (!t) {
            if (townLet) { delete s.lotBook.vacancies[ref]; return; }
            if (r.let === false || rnd() >= _num(L.tenantChance, 0.12)) return;
            const found = this._seekTenant(world, s, rnd, ref, false);
            if (!found) return;
            // (the owner's own household needs the roof: they live in it themselves)
            if (owner.kind === 'folk' && found.ids.includes(owner.folkId)) {
                for (const id of found.ids) { const p = Townsfolk.get(folk, id); if (p) { p.lotHome = ref; if (p.camp) delete p.camp; } }
                r.home = { pid: owner.folkId, ids: found.ids.slice() };
                r.let = false;
                return;
            }
            const who = this._moveIn(s, s.q, s.r, ref, found, false, by);
            r.tenant = { ...who, since: day, rent: this.tenantRent(world, s, found.ids, this.rentFor(s)), paidDay: null, owed: 0, missed: 0 };
            return;
        }
        if (t.since === day) return;
        const still = this._stillThere(world, s, t, ref);
        if (still === 'gone') {
            this._moveOut(s, t, ref);
            r.tenant = null;
            if (townLet) delete s.lotBook.vacancies[ref];
            return;
        }
        if (townLet && still === 'heir') { rec.holder = `townsman:${s.q},${s.r}:${t.pid}`; rec.holderName = t.name; }
        // (out of their purses; short: arrears, and the rent down to what they can pay)
        const res = this._rentDue(world, s, t, townLet ? this.houseRent(s) : this.rentFor(s), day);
        this._payOwner(world, s, owner, res.paid);
        if (townLet) rec.rent = t.rent;
        // (long behind, they are put out)
        if (res.short && t.missed >= _num(L.leaveAfterMissed, 10)) {
            this._putOut(world, s, t, ref);
            r.tenant = null;
            if (townLet) delete s.lotBook.vacancies[ref];
        }
    },

    /** Rent into the owner's purse (the town's, for the town; an owner gone: the town). */
    _payOwner(world, s, owner, amount) {
        if (!(amount > 0)) return 0;
        const got = TownOwners.isTown(owner, s) ? Economy.payTown(s, amount) : TownOwners.pay(world, owner, amount, 'demesne');
        if (got + 0.004 < amount) Economy.payTown(s, Utils.cents(amount - got));
        return amount;
    },

    /** A tenement or row houses owned by another: lodgers, one grown townsperson to a room, paying the owner. */
    _ownedRooms(world, s, r, ref, owner, by, day) {
        const P = TownHousing.config().player || {};
        if (!Array.isArray(r.lodgers)) r.lodgers = [];
        const rnd = _rng(`${day}|ownrooms|${s.name}|${s.q},${s.r}|${ref}`);
        const rooms = Math.max(1, _num(r.rooms, 1));
        if (r.let !== false && r.lodgers.length < rooms && rnd() < _num(P.tenantChance, 0.1)) {
            const found = this._seekTenant(world, s, rnd, ref, true);
            if (found) r.lodgers.push({ ...this._moveIn(s, s.q, s.r, ref, found, true, by), since: day, rent: this.tenantRent(world, s, found.ids, this.unitRent(s, r)), owed: 0 });
        }
        const keep = [];
        for (const t of r.lodgers) {
            if (!this._named(t)) continue;
            if (t.since === day) { keep.push(t); continue; }
            if (this._stillThere(world, s, t, ref) === 'gone' || rnd() < _num(P.leaveChance, 0.01)) { this._moveOut(s, t, ref); continue; }
            const res = this._rentDue(world, s, t, this.unitRent(s, r), day);
            this._payOwner(world, s, owner, res.paid);
            if (res.short && _num(t.owed) > _num(t.rent) * 8) { this._putOut(world, s, t, ref); continue; }
            keep.push(t);
        }
        r.lodgers = keep;
    },

    _rentDay(world, player, day, notices) {
        const book = _rentBook(player, day);
        const keep = [];
        for (const h of player.lotHoldings) {
            if (h.kind !== 'rent') {
                keep.push(h);
                this._tenantDay(world, player, h, day, book, notices);
                continue;
            }
            const s = _settlementAt(world, h.q, h.r);
            const v = s && LotBook.vacancy(s, h.key);
            if (!v || v.holder !== 'player') continue;
            if (v.day === day) { keep.push(h); continue; }
            const rent = _num(v.rent, LotBook.rentPerDay(s.type));
            if (_num(player.gold) >= rent) {
                player.gold -= rent;
                Ledger.record(player, 'townRent', -rent);
                Economy.payTown(s, rent);
                v.paidDay = day;
                book.paid += rent;
                const k = `${h.q},${h.r}|${h.key}`;
                if (!book.paidFor.includes(k)) book.paidFor.push(k);
                keep.push(h);
            } else {
                delete s.lotBook.vacancies[h.key];
                notices.push({ icon: '🏚️', title: 'Put Out', text: `You couldn't find the ${Utils.formatGold(rent)}g rent for ${h.name || 'your house'} in ${h.town}. The landlord has changed the locks.`, type: 'warning' });
            }
        }
        player.lotHoldings = keep;
        this._monthOfRents(player, day, book, notices);
    },

    /** One of your houses to let, for a day: a tenant found, rent paid or missed, a tenant who slips away. */
    _tenantDay(world, player, h, day, book, notices) {
        const lr = this._letRecord(world, h);
        if (!lr || !lr.ready) return;
        const { s, rec } = lr;
        // (a building to let of the kinds: its upkeep, paid to the town's craftsmen, or its disrepair)
        if (rec.letKind) this._upkeepDay(world, player, h, s, rec, day, notices);
        // (a tenement or row houses, a lodging house: let by the room or the bed)
        if (_num(rec.rooms) > 0) { this._roomsDay(world, player, h, s, rec, day, book, notices); return; }
        // (an apartment block: a flat to each household)
        if (_num(rec.flats) > 0) { this._flatsDay(world, player, h, s, rec, day, book, notices); return; }
        const L = this.config().letting || {};
        const rnd = _rng(`${day}|let|${s.name}|${s.q},${s.r}|${_ref(h)}`);
        const where = `your ${rec.letKind ? String(rec.name || 'house').toLowerCase().replace(/ to let$/, '') : 'house'} in ${s.name}`;
        const ref = _ref(h);
        const ask = this.unitRent(s, rec);
        const K = rec.letKind ? this.tenementKind(rec.letKind) : null;
        // (the town's roster reckoned if need be: the tenant is a real household — a name only where it can keep none)
        const folk = this._folkFor(world, s);
        if (folk && rec.tenant && !this._named(rec.tenant)) {
            const was = rec.tenant;
            rec.tenant = this._realTenant(world, s, { ...was, q: h.q, r: h.r }, ref, rnd, false, ask);
            if (rec.tenant) {
                notices.push({ icon: '🔑', title: 'A Tenant', text: `${rec.tenant.name} now rents ${where} at ${Utils.formatGold(rec.tenant.rent)}g a day.`, type: 'info' });
                return;
            }
        }
        if (!rec.tenant) {
            if (!rec.let || rnd() >= _num(L.tenantChance, 0.12) * this._takeMult(rec)) return;
            // (a household of the town that needs a roof, the neediest first — a townhouse: the best-off who can pay; a town with no roster: a name)
            const found = this._seekTenant(world, s, rnd, ref, false, K && K.wellOff ? { wellOff: true } : {});
            if (!found && this._folk(s)) return;
            const who = found ? this._moveIn(s, h.q, h.r, ref, found, false) : { name: _tenantName(s, rnd, this.config().ai || {}) };
            // (the rent: what their household can pay, up to what the house would ask)
            rec.tenant = { ...who, since: day, rent: found ? this.tenantRent(world, s, found.ids, ask) : ask, paidDay: null, owed: 0, missed: 0 };
            const kin = found && found.ids.length > 1 ? ` with ${found.ids.length - 1 === 1 ? 'one of their family' : `${found.ids.length - 1} of their family`}` : '';
            const from = found && found.camp ? ', out of the newcomers\' camp,' : '';
            notices.push({ icon: '🔑', title: 'A Tenant', text: `${who.name}${from} takes ${where}${kin} at ${Utils.formatGold(rec.tenant.rent)}g a day.`, type: 'info' });
            return;
        }
        const t = rec.tenant;
        if (t.since === day) return;
        // (the head dead or gone: the eldest left keeps the house; none left, it is to let again)
        const still = this._stillThere(world, s, t, ref);
        if (still === 'gone') {
            this._moveOut(s, t, ref);
            rec.tenant = null;
            notices.push({ icon: '🏚️', title: 'A Tenant Gone', text: `${t.name} no longer lives in ${where}: dead, or moved away. It is to let again.`, type: 'info' });
            return;
        }
        if (still === 'heir') notices.push({ icon: '🔑', title: 'The Tenancy Passes', text: `${t.was} is gone; ${t.name} keeps on ${where}.`, type: 'info' });
        const k = `${h.q},${h.r}|${_ref(h)}`;
        // A townsperson's household pays out of its own purses: short, arrears (and the rent down to what they can pay); long behind, put out
        if (this._named(t)) {
            const res = this._rentDue(world, s, t, ask, day);
            if (res.paid > 0) {
                player.gold = _num(player.gold) + res.paid;
                Ledger.record(player, 'townRentIncome', res.paid);
                book.collected += res.paid;
                if (!book.from.includes(k)) book.from.push(k);
            }
            if (!res.short) return;
            book.missed = _num(book.missed) + 1;
            if (t.missed >= _num(L.leaveAfterMissed, 10)) {
                this._putOut(world, s, t, ref);
                rec.tenant = null;
                notices.push({ icon: '🏚️', title: 'A Tenant Put Out', text: `${t.name} is ${t.missed} days behind on ${where}, owing you ${Utils.formatGold(t.owed)}g they cannot pay. They are put out; the house is to let again.`, type: 'warning' });
            } else if (res.lowered) {
                notices.push({ icon: '⚠️', title: 'Rent Lowered', text: `${t.name} couldn't find the ${Utils.formatGold(res.was)}g rent on ${where}. Rather than an empty house, it comes down to ${Utils.formatGold(t.rent)}g a day: what their household can pay.`, type: 'warning' });
            } else if (t.missed === 1) {
                notices.push({ icon: '⚠️', title: 'Rent Unpaid', text: `${t.name} couldn't pay all the ${Utils.formatGold(res.was)}g rent on ${where} today.`, type: 'warning' });
            } else if (t.missed % Math.max(1, _num(L.warnEvery, 5)) === 0) {
                notices.push({ icon: '⚠️', title: 'Rent in Arrears', text: `${t.name} is ${t.missed} days behind on ${where} and owes you ${Utils.formatGold(t.owed)}g. Put them out, or wait on them.`, type: 'warning' });
            }
            return;
        }
        // (a town keeping no roster: a tenant only a name, paying out of the town's people's common purse)
        const rent = _num(t.rent, ask);
        const miss = _num(L.missChance, 0.03) * (_num(t.missed) > 0 ? _num(L.behindMult, 6) : 1);
        if (rnd() < Math.min(1, miss)) {
            t.missed = _num(t.missed) + 1;
            t.owed = _num(t.owed) + rent;
            book.missed = _num(book.missed) + 1;
            if (t.missed >= _num(L.leaveAfterMissed, 10)) {
                this._moveOut(s, t, ref);
                rec.tenant = null;
                notices.push({ icon: '🏚️', title: 'A Tenant Gone', text: `${t.name} has slipped away from ${where} by night, owing you ${Utils.formatGold(t.owed)}g. The house is to let again.`, type: 'warning' });
            } else if (t.missed === 1) {
                notices.push({ icon: '⚠️', title: 'Rent Unpaid', text: `${t.name} couldn't pay the ${Utils.formatGold(rent)}g rent on ${where} today.`, type: 'warning' });
            } else if (t.missed % Math.max(1, _num(L.warnEvery, 5)) === 0) {
                notices.push({ icon: '⚠️', title: 'Rent in Arrears', text: `${t.name} is ${t.missed} days behind on ${where} and owes you ${Utils.formatGold(t.owed)}g. Put them out, or wait on them.`, type: 'warning' });
            }
            return;
        }
        const back = Math.min(_num(t.owed), rent);
        const amount = Math.round(Economy.drawTown(s, rent + back) * 100) / 100;
        t.owed = _num(t.owed) - back;
        t.missed = 0;
        t.paidDay = day;
        player.gold = _num(player.gold) + amount;
        Ledger.record(player, 'townRentIncome', amount);
        book.collected += amount;
        if (!book.from.includes(k)) book.from.push(k);
    },

    /** Every summaryDays: the rents taken and paid since the last word. */
    _monthOfRents(player, day, book, notices) {
        const L = this.config().letting || {};
        if (day - _num(book.since, day) < Math.max(1, _num(L.summaryDays, 30))) return;
        const parts = [];
        const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
        if (book.collected > 0) parts.push(`Rents collected: ${Utils.formatGold(book.collected)}g from ${n(book.from.length, 'house', 'houses')}.`);
        if (book.paid > 0) parts.push(`Rent paid: ${Utils.formatGold(book.paid)}g for ${n(book.paidFor.length, 'house', 'houses')}.`);
        if (book.missed > 0) parts.push(`${n(book.missed, 'day', 'days')} of rent went unpaid.`);
        if (parts.length) notices.unshift({ icon: '📜', title: 'Rents of the Month', text: parts.join(' '), type: 'info' });
        player.lotRentBook = { since: day, collected: 0, from: [], paid: 0, paidFor: [], missed: 0 };
    },

    _aiDay(world, player, day, notices) {
        if (!world || typeof world.getSettlementViews !== 'function') return;
        const C = this.config();
        const A = C.ai || {};
        const rivals = Object.values((player && player.house && player.house.rivals) || {}).filter(Boolean);
        for (const view of world.getSettlementViews() || []) {
            const s = _settlementAt(world, view.q, view.r) || view;
            if (!s || !s.type) continue;
            const rnd = _rng(`${day}|${s.name}|${s.q},${s.r}`);
            const book = s.lotBook;
            const coin = _coinTown(s);
            // A free lot bought
            if (rnd() < _num((A.buyChance || {})[s.type], 0)) {
                const known = book && book.known && Array.isArray(book.known.lots) ? book.known.lots : null;
                const ids = known ? known.map(l => l.id) : LotBook.lotIds(s.type);
                const free = ids.filter(id => !LotBook.lot(s, id));
                if (free.length) {
                    const id = free[Math.floor(rnd() * free.length)];
                    const geo = (known || []).find(l => l.id === id) || { w: 6, h: 5 };
                    const price = LotBook.lotPrice(s.type, geo.w, geo.h);
                    const builds = Array.isArray(A.builds) && A.builds.length ? A.builds : ['house'];
                    let type = builds[Math.floor(rnd() * builds.length)];
                    const home = type === 'house';
                    // (a house goes up as the town builds now: row houses or a tenement where ground is scarce — world/townHousing.js)
                    let dwelling = null;
                    if (type === 'house' && TownHousing.on()) { dwelling = TownHousing.nextDwellingType(s); type = TownHousing.designOf(dwelling); }
                    if (coin) this._aiBuysLot(world, player, s, id, price, type, dwelling, home, day, notices);
                    else {
                        // (a town keeping no coin: a rival House of the realm from its purse, else a townsman by name)
                        const rival = rivals.find(r => r.kingdomId === s.kingdom && _num(r.gold) >= price + 200);
                        let holder, holderName;
                        if (rival) {
                            rival.gold -= price;
                            Economy.payTown(s, price);
                            holder = `rival:${rival.kingdomId}`;
                            holderName = rival.name;
                            notices.push({ icon: '🏗️', title: 'A Rival Builds', text: `${rival.name} buys a building lot in ${s.name} and sets masons to work on a ${type}.`, type: 'info' });
                        } else {
                            const names = Array.isArray(A.buyers) && A.buyers.length ? A.buyers : ['a townsman'];
                            holderName = names[Math.floor(rnd() * names.length)];
                            holder = `npc:${holderName}`;
                        }
                        LotBook.of(s).lots[id] = { holder, holderName, price, day, built: { type, by: holder, readyDay: day + _num(A.buildDays, 20), ...(dwelling ? { dwelling } : {}) } };
                    }
                }
            }
            // Houses taken and left (only where the town's houses are known)
            const keys = book && book.known && Array.isArray(book.known.vacancies) ? book.known.vacancies : [];
            for (const key of keys) {
                const v = LotBook.vacancy(s, key);
                if (!v && rnd() < _num(A.rentChance, 0.02)) {
                    if (coin) {
                        // (a household of the town that needs a roof takes it, renting from the town; a town keeping no roster: none)
                        const found = this._seekTenant(world, s, rnd, key, false);
                        if (!found) continue;
                        const town = TownOwners.town(s);
                        const who = this._moveIn(s, s.q, s.r, key, found, false, _ownerKey(town));
                        const rent = this.tenantRent(world, s, found.ids, this.houseRent(s));
                        LotBook.of(s).vacancies[key] = { status: 'rented', holder: `townsman:${s.q},${s.r}:${who.pid}`, holderName: who.name, owner: town, rent, day, tenant: { ...who, since: day, rent, paidDay: null, owed: 0, missed: 0 } };
                    } else {
                        const names = Array.isArray(A.buyers) && A.buyers.length ? A.buyers : ['a townsman'];
                        const who = names[Math.floor(rnd() * names.length)];
                        LotBook.of(s).vacancies[key] = { status: 'rented', holder: `npc:${who}`, holderName: who, rent: this.houseRent(s), day };
                    }
                } else if (v && v.holder !== 'player' && v.status === 'rented' && rnd() < _num(A.leaveChance, 0.006)) {
                    if (v.tenant) this._moveOut(s, v.tenant, key);
                    delete book.vacancies[key];
                }
            }
        }
    },

    /**
     * Someone of the town buys a free lot and raises a building on it, out of
     * their own purse: the richest who can pay the lot and the masons and keep
     * their reserve (systems/townOwners.js) — a townsperson, a guild, a noble,
     * the church, a merchant house, the burghers or a rival House. The lot's
     * price and the masons' wages go into the town's purse. No one can: it stays
     * free. A townsperson's household with no house of its own moves into the
     * house when it stands (_houseDay). → true when it was bought
     */
    _aiBuysLot(world, player, s, id, price, type, dwelling, home, day, notices) {
        const A = this.config().ai || {};
        const cost = Math.max(0, Math.round(LotBook.houseCost(s.type)));
        const buyer = TownOwners.findBuyer(world, s, price + cost, { player, houses: true, day });
        if (!buyer) return false;
        const got = TownOwners.draw(world, buyer, price + cost, 'works', player);
        if (got + 0.01 < price + cost) { if (got > 0) TownOwners.pay(world, buyer, got, 'sales'); return false; }
        Economy.payTown(s, got);
        const holder = _ownerKey(buyer);
        const built = { type, by: holder, readyDay: day + _num(A.buildDays, 20), cost, ...(dwelling ? { dwelling } : {}) };
        if (home && buyer.kind === 'folk') built.forHome = true;
        LotBook.of(s).lots[id] = { holder, holderName: buyer.name, owner: buyer, price, day, built };
        if (buyer.kind === 'rival') notices.push({ icon: '🏗️', title: 'A Rival Builds', text: `${buyer.name} buys a building lot in ${s.name} and sets masons to work on a ${type}.`, type: 'info' });
        return true;
    },
};
