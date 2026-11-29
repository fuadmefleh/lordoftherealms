// ============================================
// HELD PROPERTIES — an ended House's buildings, working for their new holders
// ============================================
// When a House ends (player/estateSettlement.js), its farms, mines, workshops,
// taverns and inns, and its lots and houses in town, are not pulled down: each
// passes to a real new holder — sold at a fair price to a local buyer (the
// town's richest townsfolk, a guild, a noble house or the church of the realm,
// from their own purse), else given to the crown of its realm (royal property,
// run by a steward), the town (a town-owned work), or the heir the late ruler
// named in a will. The building stays where it stood, on the world map and the
// street map, its holder's name over it, and keeps working:
//
//   the hands     its upkeep (× its level, at the town's wage: world/townLabour.js)
//                 paid from the holder's purse into the town it hires from; a
//                 holder who cannot pay leaves it idle that day
//   the output    what it makes is sold into the town's market at sellShare of its
//                 worth there, the town's purse paying the holder as far as it can
//                 (what it cannot buy waits in the store; when the store is full
//                 the hands make no more); a recipe building buys its input at the
//                 market; a tavern takes its custom from the town's drinkers (an inn's
//                 keeper runs it on as a house of the town's: systems/hospitality.js)
//   the houses    tenants stay; their rent, out of their own purses, goes to the
//                 holder (systems/lots.js _ownedDay)
//
// It is run as the player's buildings are (PlayerEconomy.outputFactors: the
// land, the weather and the year's events, the season and the harvest, the
// hands the town can spare, re-hired monthly by systems/labour.js), with the
// holder's own bonuses in place of the player's (holderBonuses: a crown's
// arts as its realm knows them, a guild's craft in its own trade, a lord's or
// a church's steward, a townsman's trade; data/afterlife.json held.bonuses);
// the beasts of a pasture or ranch are the herd it passed with, restocked to
// at least herdFloor.
//
// Every review (held.review.days) its holder looks at the books: a month in
// profit mends it (mendShare of its worth a step, wages into the town); a
// holder who has lost money sellAfter months running, or who is short of
// coin, offers it at its worth less the wear — to a richer local buyer, else
// back to the town, else to the crown; one that goes on losing and finds no
// buyer lets it go to ruin (output × repair), and at the last only a ruin is
// left on the map (tile.heldRuin). Rival Houses buy at the sale with their real
// purses and hold it under their landholder record (world.estates), which
// outlives the House.
//
// A holder whose purse is gone (a townsman dead, a guild dissolved, a realm
// fallen) leaves it to the town. A later life sees them ("Once your House's")
// and may buy one back from its holder at the price it passed at (less wear).
//
// The property records live on the tile (tile.heldProperties, saved with it);
// each carries `held` { holder, from, since, price, takings, wages }. A lot's
// book record carries the holder (rec.holder, holderName, heldBy). Draws no
// dice. Tuned in data/afterlife.json → held, estate.sell.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { PlayerInventory } from '../core/inventory.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { TownLabour } from '../world/townLabour.js';
import { Seasons } from '../world/seasons.js';
import { Harvests } from '../world/harvests.js';
import { LotBook } from '../world/lotBook.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Hospitality } from '../systems/hospitality.js';
import { Ledger } from '../systems/ledger.js';
import { Laws } from '../systems/laws.js';
import { Technology } from '../systems/technology.js';
import { TownOwners } from '../systems/townOwners.js';
import { Lots } from '../systems/lots.js';
import { PlayerEconomy } from './playerEconomy.js';

const DEFAULTS = { sellShare: 0.6, tavernBase: { hamlet: 6, village: 10, town: 14, city: 18, capital: 20 }, tavernPerPop: 2, perPop: 250, tavernPopMax: 12, buyBack: 1, minAsk: 0.3 };
const SELL = { enabled: true, levelValue: 0.25, reserve: 1.25, rivalReach: 16 };
const BONUS = {
    herdFloor: 0.6,
    crown: { techShare: 0.5, tierPer: 200, maxTier: 5, steward: 1.05, skill: 1 },
    noble: { steward: 1.1, skill: 1.05 },
    church: { steward: 1.05, skill: 1 },
    rival: { steward: 1.1, skill: 1.05 },
    guild: { trade: 1.2, other: 1.05, steward: 1 },
    folk: { skill: 1, steward: 1, byRole: { merchant: 1.1, farmer: 1.1, blacksmith_npc: 1.1 } },
    person: { skill: 1.05, steward: 1 },
    town: { skill: 1, steward: 0.95 },
};
const REVIEW = { days: 30, sellAfter: 3, decayAfter: 4, decay: 0.15, mend: 0.1, mendShare: 0.02, needDays: 14, resale: 0.8, townBuys: true, crownBuys: true };
// [steward's label, skill's label] by holder kind
const LABELS = {
    crown: ["The crown's steward", "The crown's overseers"], noble: ["The lord's steward", "The lord's overseers"],
    church: ["The church's steward", "The brothers' care"], rival: ["The House's steward", "The House's overseers"],
    guild: ["The guild's wardens", "The guild's craft"], folk: ["The owner's eye", "The owner's trade"],
    person: ["The owner's eye", "The owner's trade"], town: ["The town's reeve", "The town's hands"],
};
// The arts a realm knows by its tier (technology ids), kept while the tech table is the same
const _techMemo = { src: null, tiers: {} };

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day);

function _tile(world, q, r) {
    return world && typeof world.getTile === 'function' && Number.isFinite(q) ? world.getTile(q, r) : null;
}
function _settlementAt(world, q, r) {
    const t = _tile(world, q, r);
    return (t && t.settlement) || null;
}
function _kingdom(world, id) {
    if (!world || id == null) return null;
    const k = typeof world.getKingdom === 'function' ? world.getKingdom(id) : (world.kingdoms || []).find(x => x && String(x.id) === String(id));
    return k && k.isAlive !== false ? k : null;
}
function _coinTown(s) {
    return !!(s && !s.inKind && s.economy && Number.isFinite(s.economy.gold));
}

export const HeldProperties = {
    config() {
        const d = DataLoader._gamedata && DataLoader._gamedata.afterlife;
        const h = _obj(d && d.held) || {};
        const sell = _obj(d && d.estate && d.estate.sell) || {};
        const b = _obj(h.bonuses) || {};
        const bonuses = { ...BONUS, ...b };
        for (const k of Object.keys(BONUS)) if (_obj(BONUS[k])) bonuses[k] = { ...BONUS[k], ...(_obj(b[k]) || {}) };
        return {
            ...DEFAULTS, ...h, tavernBase: { ...DEFAULTS.tavernBase, ...(_obj(h.tavernBase) || {}) }, sell: { ...SELL, ...sell },
            bonuses, review: { ...REVIEW, ...(_obj(h.review) || {}) },
        };
    },

    // ── Holders ─────────────────────────────────────────
    // { kind: 'crown'|'town'|'church'|'noble'|'guild'|'folk'|'person', id, name, ... }

    // (the owners and their purses are systems/townOwners.js's: a house or a lot in
    // town bought from the player, or passed from an ended House, is owned alike)
    crown(world, k) { return TownOwners.crown(world, k); },
    town(s) { return TownOwners.town(s); },
    church(world, kid) { return TownOwners.church(world, kid); },
    noble(h) { return TownOwners.noble(h); },
    guild(s, g) { return TownOwners.guild(s, g); },
    folk(s, p) { return TownOwners.folk(s, p); },
    person(npc) { return TownOwners.person(npc); },
    /** A rival House (systems/rivalHouses.js) holds under its landholder record (world.estates), which outlives the House. */
    rival(world, rv) { return TownOwners.rival(world, rv); },

    /** The living rival House behind a 'rival' holder (on the player's House), or null. */
    _liveRival(player, h) { return TownOwners._liveRival(player, h); },

    /** What a living rival House can spare from its own purse (above its reserve). */
    _rivalSpare(rv) { return TownOwners._rivalSpare(rv); },

    /** The id a lot's book writes for its holder. */
    key(h) { return TownOwners.key(h); },

    /** The holder's purse: { obj, key } (obj[key] is its coin), or null when it holds none any more. */
    _purse(world, h) { return TownOwners._purse(world, h); },

    /** Coin the holder has (0 for a holder gone). */
    purseOf(world, h, player = null) { return TownOwners.purseOf(world, h, player); },

    /** Put coin into the holder's purse (a crown books it on `line`). → paid (0: the holder is gone) */
    pay(world, h, amount, line = 'demesne') { return TownOwners.pay(world, h, amount, line); },

    /** Take coin out of the holder's purse, as far as it holds it (a living rival House first tops its land's purse up from its own). → taken */
    draw(world, h, amount, line = 'works', player = null) { return TownOwners.draw(world, h, amount, line, player); },

    /** Is this holder the town itself (no coin moves between the two)? */
    _isTown(h, s) {
        return !!(h && s && h.kind === 'town' && h.q === s.q && h.r === s.r);
    },

    // ── Prices and buyers ───────────────────────────────

    /** A fair price for a property: what it cost to build (its type's price at least), more for each level. */
    fairPrice(prop) {
        const def = PlayerEconomy.getPropertyDef(prop && prop.type);
        const base = Math.max(_num(prop && prop.cost), _num(def && def.cost, 500));
        return Math.round(base * (1 + HeldProperties.config().sell.levelValue * Math.max(0, _num(prop && prop.level, 1) - 1)));
    },

    /**
     * Who in or about town `s` could buy at `price`: the richest of its
     * townsfolk, its guilds, the nobles and the church of its realm — the one
     * with the most coin that can pay and keep `reserve` × the price. → holder or null
     */
    findBuyer(world, s, price, opts = {}) {
        const C = HeldProperties.config().sell;
        if (!C.enabled || !s || !(price > 0)) return null;
        return TownOwners.findBuyer(world, s, price, { ...opts, reserve: Math.max(1, _num(C.reserve, 1.25)) });
    },

    // ── Passing on ──────────────────────────────────────

    /** The town a property trades with (its tile's, its hands', else the nearest with a purse). */
    tradeTown(world, tile, prop) {
        return PlayerEconomy.propertyTown(world, tile, prop) || (tile ? Economy.nearestPurse(world, tile.q, tile.r) : null);
    },

    /**
     * The player's property `prop` on `tile` passes to `holder`: off the
     * player's lists, onto the tile's held list (it stands where it stood);
     * its lot goes with it. info: { from (the House's name), price, sold }.
     */
    pass(world, tile, prop, holder, info = {}) {
        if (!tile || !prop || !holder) return null;
        const day = _day(world);
        if (Array.isArray(tile.playerProperties)) tile.playerProperties = tile.playerProperties.filter(p => p !== prop);
        if (tile.playerProperties && !tile.playerProperties.length) tile.playerProperties = null;
        tile.playerProperty = (tile.playerProperties && tile.playerProperties[0]) || null;
        // (what was the player's own way of running it ends with them)
        delete prop.distPlan;
        prop.autoSell = false;
        delete prop.sabotagedDays;
        const s = HeldProperties.tradeTown(world, tile, prop);
        prop.held = {
            holder, from: info.from || null, since: day, price: Math.round(_num(info.price, HeldProperties.fairPrice(prop))), sold: !!info.sold,
            town: s ? { q: s.q, r: s.r, name: s.name } : null, takings: 0, wages: 0,
            // (the herd it passed with: a holder restocks to at least herdFloor of a working herd)
            herd: Number.isFinite(info.herd) ? Math.round(info.herd * 1000) / 1000 : 1,
            // (its upkeep, and this review's books: held.review)
            repair: 1, mDay: day, mIn: 0, mOut: 0, loss: 0,
        };
        if (!Array.isArray(tile.heldProperties)) tile.heldProperties = [];
        tile.heldProperties.push(prop);
        // Its lot in town: the holder's now, the building standing on it
        if (prop.lotId && tile.settlement) {
            const rec = LotBook.lot(tile.settlement, prop.lotId);
            if (rec) {
                rec.holder = HeldProperties.key(holder);
                rec.holderName = holder.name;
                rec.heldBy = holder;
                rec.heldFrom = info.from || null;
                const kind = LotBook.propertyKinds(prop.type).find(k => k !== 'house') || 'house';
                rec.built = { type: kind, propType: prop.type, name: prop.name, kind: 'property', by: rec.holder, readyDay: day };
            }
        }
        return prop;
    },

    /**
     * A lot (with whatever house stands on it) or a bought house of the player's
     * in town `s` passes to `holder`; tenants and lodgers stay. kind 'lot' | 'house'.
     */
    passLot(world, s, kind, ref, holder, info = {}) {
        if (!s || !holder) return false;
        const book = LotBook.of(s);
        const rec = kind === 'lot' ? book.lots[ref] : book.vacancies[ref];
        if (!rec || rec.holder !== 'player') return false;
        rec.holder = HeldProperties.key(holder);
        rec.holderName = holder.name;
        rec.heldBy = holder;
        rec.heldFrom = info.from || null;
        rec.heldPrice = Math.round(_num(info.price, 0));
        rec.heldSince = _day(world);
        if (kind === 'lot' && rec.built && rec.built.by === 'player') rec.built.by = rec.holder;
        // (the tenants and lodgers stay on, renting from the holder now: systems/lots.js _ownedDay takes their rent)
        const home = kind === 'lot' ? rec.built : rec;
        if (home) for (const t of Lots._occupants(home)) Lots._newLandlord(s, t, ref, rec.holder);
        return true;
    },

    // ── The day ─────────────────────────────────────────

    /** Every held property in the world: [{ tile, prop }]. */
    all(world) {
        const out = [];
        // (a world's tiles are rows of tiles; a test's mock world may keep them in an object)
        const tiles = world && world.tiles;
        const rows = Array.isArray(tiles) ? tiles : tiles && typeof tiles === 'object' ? Object.values(tiles) : [];
        for (const row of rows) {
            for (const tile of Array.isArray(row) ? row : row && typeof row === 'object' ? [row] : []) {
                if (tile && Array.isArray(tile.heldProperties) && tile.heldProperties.length) for (const p of tile.heldProperties) if (p) out.push({ tile, prop: p });
            }
        }
        return out;
    },

    /**
     * A day of every held property: hands paid, output sold, takings to the
     * holder; held houses' rents. → { notices, takings }
     */
    processDay(world, player = null) {
        const out = { notices: [], takings: 0, sold: 0, ruined: 0 };
        if (!world) return out;
        for (const { tile, prop } of HeldProperties.all(world)) {
            out.takings = _r2(out.takings + HeldProperties._run(world, tile, prop, player));
            if (prop.held) HeldProperties._review(world, tile, prop, player, out);
        }
        HeldProperties._rents(world);
        return out;
    },

    // ── The holder's own bonuses ────────────────────────

    /** A realm's tier of the arts (1..maxTier, by its military, as espionage reckons it). */
    realmTier(k) {
        const C = HeldProperties.config().bonuses.crown;
        if (!k) return 1;
        return Math.max(1, Math.min(_num(C.maxTier, 5), Math.floor(_num(k.military) / Math.max(1, _num(C.tierPer, 200))) + 1));
    },

    /** The production bonus a realm of tier `tier` knows for a building type (data/technology: the techs of that tier and below). */
    realmTech(tier, type) {
        const T = Technology.TECHS || {};
        if (_techMemo.src !== T) { _techMemo.src = T; _techMemo.tiers = {}; }
        if (!_techMemo.tiers[tier]) {
            const ids = Object.values(T).filter(t => t && t.id && _num(t.tier, 1) <= tier).map(t => t.id);
            _techMemo.tiers[tier] = { ids, by: {} };
        }
        const m = _techMemo.tiers[tier];
        if (m.by[type] == null) m.by[type] = Technology.getProductionBonus({ technology: { implemented: m.ids, researched: [] } }, type);
        return m.by[type];
    },

    /**
     * What the holder brings to running it, in place of the player's commerce,
     * technology, herds, steward and blessings (PlayerEconomy.outputFactors'
     * `owner`): { livestock, skill, skillLabel, tech, techLabel, steward,
     * stewardLabel, granary, farm }. data/afterlife.json held.bonuses.
     */
    holderBonuses(world, h, prop, s = null) {
        const B = HeldProperties.config().bonuses;
        const kind = (h && h.kind) || 'town';
        const D = _obj(B[kind]) || {};
        const [stewardLabel, skillLabel] = LABELS[kind] || LABELS.town;
        const held = (prop && prop.held) || {};
        const herd = Number.isFinite(held.herd) ? held.herd : 1;
        const out = {
            livestock: Math.max(_num(B.herdFloor, 0.6), herd), skill: _num(D.skill, 1), skillLabel, tech: 0, techLabel: 'Arts of the realm',
            steward: _num(D.steward, 1), stewardLabel, granary: false, farm: 1,
        };
        if (kind === 'crown') {
            const k = _kingdom(world, h.kid);
            out.tech = HeldProperties.realmTech(HeldProperties.realmTier(k), prop && prop.type) * _num(D.techShare, 0.5);
        } else if (kind === 'guild') {
            // (in its own trade a guild's masters know the craft; in another, a little)
            const def = DataLoader._gamedata && DataLoader._gamedata.guilds && DataLoader._gamedata.guilds.guilds && DataLoader._gamedata.guilds.guilds[h.gid];
            const goods = (def && Array.isArray(def.goods) ? def.goods : []).concat(def && Array.isArray(def.inputs) ? def.inputs : []);
            const recipe = prop && prop.activeRecipe ? PlayerEconomy.RECIPES[prop.activeRecipe] : null;
            const makes = [prop && prop.produces, recipe && recipe.output].filter(Boolean);
            out.skill = makes.some(g => goods.includes(g)) ? _num(D.trade, 1.2) : _num(D.other, 1.05);
        } else if (kind === 'folk') {
            const town = s || _settlementAt(world, h.q, h.r);
            const p = town && town.folk ? Townsfolk.get(town.folk, h.folkId) : null;
            const byRole = _obj(D.byRole) || {};
            if (p && byRole[p.role] != null) out.skill = _num(byRole[p.role], 1);
        }
        return out;
    },

    /** How well kept it is (1 sound … 0 a ruin). */
    repairOf(prop) {
        const v = prop && prop.held ? prop.held.repair : 1;
        return Math.max(0, Math.min(1, _num(v, 1)));
    },

    /** The holder, or the town (else the crown) when it is gone. */
    _holder(world, tile, prop, s) {
        const h = prop.held.holder;
        if (HeldProperties._purse(world, h)) return h;
        const town = s && _coinTown(s) ? HeldProperties.town(s) : null;
        const k = s ? _kingdom(world, s.kingdom) : null;
        const next = town || HeldProperties.crown(world, k);
        if (next) HeldProperties._setHolder(tile, prop, next);
        return next;
    },

    /** Hand the building (and its lot's book) to a new holder. */
    _setHolder(tile, prop, next) {
        prop.held.holder = next;
        if (prop.lotId && tile.settlement) {
            const rec = LotBook.lot(tile.settlement, prop.lotId);
            if (rec && rec.heldBy) { rec.heldBy = next; rec.holder = HeldProperties.key(next); rec.holderName = next.name; if (rec.built) rec.built.by = rec.holder; }
        }
    },

    /** One property's day. → the holder's takings */
    _run(world, tile, prop, player = null) {
        const C = HeldProperties.config();
        if (!prop.held) return 0;
        const held = prop.held;
        const day = _day(world);
        prop.daysOwned = _num(prop.daysOwned) + 1;
        if (prop.underConstruction) {
            // (the builders were paid when it was begun)
            prop.constructionDaysLeft = Math.max(0, _num(prop.constructionDaysLeft) - 1);
            if (prop.constructionDaysLeft <= 0) prop.underConstruction = false;
            return 0;
        }
        const s = HeldProperties.tradeTown(world, tile, prop);
        if (!s || !_coinTown(s)) return 0;
        const h = HeldProperties._holder(world, tile, prop, s);
        if (!h) return 0;
        const own = HeldProperties._isTown(h, s);
        const lvl = Math.max(1, _num(prop.level, 1));
        const repair = HeldProperties.repairOf(prop);
        const bon = HeldProperties.holderBonuses(world, h, prop, s);
        const staffing = TownLabour.staffing(prop.hire);
        // The hands: wages from the holder to the town they come from (the town's own: a cost on its books only)
        const wage = Utils.cents(TownLabour.wageUpkeep(_num(prop.upkeep) * lvl, prop.hire));
        if (wage > 0 && own) held.mOut = _r2(_num(held.mOut) + wage);
        else if (wage > 0) {
            if (HeldProperties.purseOf(world, h, player) < wage) { prop.lastOutput = 0; prop.outputDay = day; held.idle = _num(held.idle) + 1; return 0; }
            const paid = HeldProperties.draw(world, h, wage, 'works', player);
            Economy.payTown(s, paid);
            held.wages = _r2(_num(held.wages) + paid);
            held.mOut = _r2(_num(held.mOut) + paid);
        }
        let takings = 0;
        // (an inn, a guest house, a hotel: its keeper runs it on as a house of the town's, systems/hospitality.js)
        if (Hospitality.isKind(prop.type)) return 0;
        // A tavern: the town's drinkers (the holder's steward and trade, its upkeep)
        if (prop.type === 'tavern') {
            const pop = _num(s.population, 50);
            let income = _num(C.tavernBase[s.type], 12) + Math.min(_num(C.tavernPopMax, 12), Math.floor(pop / Math.max(1, _num(C.perPop, 250))) * _num(C.tavernPerPop, 2));
            income = Math.floor(income * (1 + (lvl - 1) * 0.15) * staffing * bon.skill * bon.steward * repair);
            if (own) { prop.todayIncome = income; held.mIn = _r2(_num(held.mIn) + income); return 0; }
            const got = Economy.drawTown(s, Math.min(income, Math.floor(Math.max(0, s.economy.gold))));
            takings = HeldProperties.pay(world, h, got, 'demesne');
            if (takings < got) Economy.payTown(s, got - takings);
            prop.todayIncome = takings;
            held.takings = _r2(_num(held.takings) + takings);
            held.mIn = _r2(_num(held.mIn) + takings);
            return takings;
        }
        if (!prop.produces && !prop.activeRecipe) return 0;
        // What the hands make today: the player's own reckoning (the land, the weather and events,
        // the harvest and the season, the hands), with the holder's bonuses — and its wear
        const isRecipe = PlayerEconomy.isRecipeBuilding(prop.type);
        const o = PlayerEconomy.outputFactors(world, null, tile, prop, bon);
        let amount = o.amount * repair;
        if (o.seasonal) {
            amount = amount * o.season + _num(prop.seasonCarry);
            const whole = Math.floor(amount);
            prop.seasonCarry = Math.round((amount - whole) * 1000) / 1000;
            amount = whole;
        }
        amount = Math.floor(amount);
        held.why = [`base ${_num(prop.productionRate)}`, ...o.factors.map(f => `${f.label} ×${f.mult.toFixed(2)}`), ...(repair < 1 ? [`Upkeep ×${repair.toFixed(2)}`] : [])].join(' · ');
        let good = prop.produces;
        const cap = PlayerEconomy.STORAGE_PER_LEVEL * lvl;
        // What the town will buy today, and the room in the store for the rest
        const sellOf = (g) => (SettlementMarket.tracks(g) ? PlayerInventory.goodValue(g) * SettlementMarket.scarcity(s, g) * C.sellShare : 0);
        if (isRecipe) {
            const recipe = prop.activeRecipe ? PlayerEconomy.RECIPES[prop.activeRecipe] : null;
            if (!recipe) amount = 0;
            else {
                good = recipe.output;
                const runs = Math.max(1, Math.floor(amount / Math.max(1, recipe.outputQty)));
                let need = runs * recipe.inputQty - _num(prop.inputStorage);
                // (the input bought at the town's market: from the holder's purse, unless the town runs it)
                if (need > 0 && SettlementMarket.tracks(recipe.input)) {
                    const unit = PlayerInventory.goodValue(recipe.input) * SettlementMarket.scarcity(s, recipe.input);
                    if (!own && unit > 0) need = Math.min(need, Math.floor(HeldProperties.purseOf(world, h, player) / unit));
                    const took = need > 0 ? Math.floor(SettlementMarket.take(s, recipe.input, need)) : 0;
                    if (took > 0) {
                        const cost = own ? _r2(took * unit) : HeldProperties.draw(world, h, took * unit, 'works', player);
                        if (!own) Economy.payTown(s, cost);
                        held.mOut = _r2(_num(held.mOut) + cost);
                        prop.inputStorage = _num(prop.inputStorage) + took;
                    }
                }
                const done = Math.min(runs, Math.floor(_num(prop.inputStorage) / Math.max(1, recipe.inputQty)));
                prop.inputStorage = _num(prop.inputStorage) - done * recipe.inputQty;
                amount = done * recipe.outputQty;
            }
        }
        // Sell the store and the day's output, as far as the town's purse buys it
        const unit = good ? sellOf(good) : 0;
        if (good && unit > 0) {
            const room = Math.max(0, cap - _num(prop.storage));
            const canPay = own ? Infinity : Math.floor(Math.max(0, s.economy.gold) / unit);
            const sell = Math.min(_num(prop.storage) + amount, canPay);
            amount = Math.min(amount, sell + room);
            prop.storage = _num(prop.storage) + amount;
            const n = Math.min(sell, prop.storage);
            if (n > 0) {
                SettlementMarket.add(s, good, n);
                prop.storage -= n;
                if (!own) {
                    const got = Economy.drawTown(s, n * unit);
                    takings = HeldProperties.pay(world, h, got, 'demesne');
                    if (takings < got) Economy.payTown(s, got - takings);
                    held.mIn = _r2(_num(held.mIn) + takings);
                } else held.mIn = _r2(_num(held.mIn) + n * unit);
            }
        } else if (good) {
            // (a good no market here takes: it waits in the store)
            amount = Math.min(amount, Math.max(0, cap - _num(prop.storage)));
            prop.storage = _num(prop.storage) + amount;
        }
        prop.lastOutput = Math.max(0, amount);
        prop.lastGood = good;
        prop.outputDay = day;
        held.takings = _r2(_num(held.takings) + takings);
        return takings;
    },

    // ── The holder's books: mending, selling on, ruin ───

    /** Its daily wage bill at today's wage. */
    _wageOf(prop) {
        return Utils.cents(TownLabour.wageUpkeep(_num(prop.upkeep) * Math.max(1, _num(prop.level, 1)), prop.hire));
    },

    /**
     * Once a review (review.days): the month's books closed. In profit it is
     * mended; losing sellAfter months running, or with the holder short of
     * coin, it is offered on (once to each holder for losses); losing past
     * decayAfter it wears down by `decay` a review, and at nothing it is a ruin.
     */
    _review(world, tile, prop, player, out) {
        const R = HeldProperties.config().review;
        const held = prop.held;
        const day = _day(world);
        if (!Number.isFinite(held.mDay)) { held.mDay = day; held.mIn = 0; held.mOut = 0; return; }
        if (day - held.mDay < Math.max(1, _num(R.days, 30))) return;
        const net = _r2(_num(held.mIn) - _num(held.mOut));
        held.lastNet = net;
        held.mDay = day; held.mIn = 0; held.mOut = 0;
        // (a building still going up, or one that has made and cost nothing, is not judged)
        if (prop.underConstruction) return;
        held.loss = net < 0 ? _num(held.loss) + 1 : 0;
        const s = HeldProperties.tradeTown(world, tile, prop);
        const h = held.holder;
        if (!s || !h) return;
        const own = HeldProperties._isTown(h, s);
        const repair = HeldProperties.repairOf(prop);
        // In profit: mended a step (masons' and carpenters' wages into the town)
        if (net > 0 && repair < 1) {
            const cost = Utils.cents(HeldProperties.fairPrice(prop) * _num(R.mendShare, 0.02));
            const paid = own ? cost : (HeldProperties.purseOf(world, h, player) >= cost ? HeldProperties.draw(world, h, cost, 'works', player) : 0);
            if (paid > 0 && !own) Economy.payTown(s, paid);
            if (own || paid + 0.01 >= cost) held.repair = Math.min(1, repair + _num(R.mend, 0.1));
        }
        const needCoin = !own && h.kind !== 'crown' && HeldProperties.purseOf(world, h, player) < HeldProperties._wageOf(prop) * _num(R.needDays, 14);
        const losing = held.loss >= _num(R.sellAfter, 3) && held.offered !== HeldProperties.key(h);
        if (losing || needCoin) {
            if (losing) held.offered = HeldProperties.key(h);
            if (HeldProperties._resell(world, tile, prop, s, player, losing ? 'loss' : 'coin', out)) return;
        }
        if (held.loss >= _num(R.decayAfter, 4)) {
            held.repair = _r2(Math.max(0, repair - _num(R.decay, 0.15)));
            if (held.repair <= 0.001) HeldProperties._ruin(world, tile, prop, player, out);
        }
    },

    /** What it would fetch now: its worth less its wear (× review.resale). */
    resalePrice(prop) {
        return Math.max(1, Math.round(HeldProperties.fairPrice(prop) * Math.max(0.05, HeldProperties.repairOf(prop)) * _num(HeldProperties.config().review.resale, 0.8)));
    },

    /**
     * The holder sells it on: to the richest local buyer that can pay, else back
     * to the town (its purse), else to the crown of its realm (its treasury). The
     * price out of the buyer's purse into the seller's. → true when sold
     */
    _resell(world, tile, prop, s, player, why, out) {
        const R = HeldProperties.config().review;
        const reserve = Math.max(1, _num(HeldProperties.config().sell.reserve, 1.25));
        const held = prop.held;
        const h = held.holder;
        const price = HeldProperties.resalePrice(prop);
        let buyer = HeldProperties.findBuyer(world, s, price, { player, exclude: HeldProperties.key(h) });
        if (!buyer && R.townBuys && h.kind !== 'town' && _coinTown(s) && _num(s.economy.gold) >= price * reserve) buyer = HeldProperties.town(s);
        if (!buyer && R.crownBuys && h.kind !== 'crown') {
            const k = _kingdom(world, s.kingdom);
            if (k && _num(k.treasury) >= price * reserve) buyer = HeldProperties.crown(world, k);
        }
        if (!buyer) return false;
        const got = HeldProperties.draw(world, buyer, price, 'works', player);
        if (got + 0.01 < price) { if (got > 0) HeldProperties.pay(world, buyer, got, 'sales'); return false; }
        const paid = HeldProperties.pay(world, h, got, 'sales');
        if (paid < got) Economy.payTown(s, got - paid);
        const from = h.name;
        HeldProperties._setHolder(tile, prop, buyer);
        held.price = Math.round(got);
        held.since = _day(world);
        held.sold = true;
        held.prev = from;
        held.sales = _num(held.sales) + 1;
        held.offered = null;
        out.sold = _num(out.sold) + 1;
        if (HeldProperties._near(world, player, tile)) {
            out.notices.push({ icon: '🔑', title: 'A Building Changes Hands', text: `${from} sells the ${prop.name || prop.type}${held.from ? `, once ${held.from}'s,` : ''} to ${buyer.name} for ${Utils.formatGold(got)}g${why === 'loss' ? ' (it had lost money for months)' : ' (to raise coin)'}.`, type: 'info', q: tile.q, r: tile.r });
        }
        return true;
    },

    /** Gone to ruin: off the books, a ruin left where it stood (tile.heldRuin); its lot stands empty, still the holder's. */
    _ruin(world, tile, prop, player, out) {
        const held = prop.held;
        tile.heldProperties = (tile.heldProperties || []).filter(p => p !== prop);
        if (!tile.heldProperties.length) delete tile.heldProperties;
        tile.heldRuin = { type: prop.type, name: prop.name || prop.type, from: held.from || null, holder: held.holder ? held.holder.name : null, day: _day(world) };
        if (prop.lotId && tile.settlement) {
            const rec = LotBook.lot(tile.settlement, prop.lotId);
            if (rec && rec.heldBy) rec.built = null;
        }
        // (what was in its store is lost with it; the market never had it)
        out.ruined = _num(out.ruined) + 1;
        if (HeldProperties._near(world, player, tile)) {
            out.notices.push({ icon: '🏚️', title: 'Fallen to Ruin', text: `The ${prop.name || prop.type}${held.from ? `, once ${held.from}'s,` : ''} has fallen to ruin: ${held.holder ? held.holder.name : 'its holder'} let it go when no one would buy it.`, type: 'warning', q: tile.q, r: tile.r });
        }
    },

    _near(world, player, tile) {
        return !!(player && Number.isFinite(player.q) && tile && Hex.wrappingDistance(player.q, player.r, tile.q, tile.r, (world && world.width) || 0) <= 8);
    },

    /**
     * The rent of the houses and rooms on held lots is systems/lots.js's to take
     * (Lots._ownedDay): out of each tenant household's own purse to the holder.
     */
    _rents() {},

    // ── A later life: seeing them, buying them back ─────

    /**
     * The held properties, lots and houses about a town (within `reach` hexes),
     * as a panel shows them: [{ kind, q, r, ref, name, type, town, holder, from,
     * since, price, takings, lastOutput, lastGood }].
     */
    near(world, s, reach = 6) {
        const out = [];
        if (!world || !s) return out;
        const w = world.width || 0;
        for (const { tile, prop } of HeldProperties.all(world)) {
            if (Hex.wrappingDistance(tile.q, tile.r, s.q, s.r, w) > reach) continue;
            out.push({
                kind: 'property', q: tile.q, r: tile.r, ref: prop.type, name: prop.name || prop.type, type: prop.type, icon: prop.icon || '🏠',
                town: tile.settlement ? tile.settlement.name : (prop.held.town && prop.held.town.name) || null,
                holder: prop.held.holder ? prop.held.holder.name : 'no one', from: prop.held.from, since: prop.held.since,
                price: HeldProperties.askPrice(prop), repair: HeldProperties.repairOf(prop), lastNet: prop.held.lastNet, why: prop.held.why || null, takings: Math.round(_num(prop.held.takings)), lastOutput: prop.lastOutput, lastGood: prop.lastGood,
            });
        }
        const book = s.lotBook;
        if (book) {
            for (const [id, rec] of Object.entries(book.lots || {})) {
                if (!rec || !rec.heldBy || (rec.built && rec.built.kind === 'property')) continue;
                out.push({ kind: 'lot', q: s.q, r: s.r, ref: id, name: rec.built ? (rec.built.name || 'A house on its lot') : `Lot ${String(id).replace(/^lot/, '#')}`, town: s.name, holder: rec.holderName, from: rec.heldFrom, since: rec.heldSince, price: HeldProperties.buyPrice(rec.heldPrice), tenant: rec.built && rec.built.tenant ? rec.built.tenant.name : null });
            }
            for (const [key, rec] of Object.entries(book.vacancies || {})) {
                if (!rec || !rec.heldBy) continue;
                out.push({ kind: 'house', q: s.q, r: s.r, ref: key, name: 'A town house', town: s.name, holder: rec.holderName, from: rec.heldFrom, since: rec.heldSince, price: HeldProperties.buyPrice(rec.heldPrice), tenant: rec.tenant ? rec.tenant.name : null });
            }
        }
        return out;
    },

    buyPrice(price) {
        return Math.max(1, Math.round(_num(price, 0) * _num(HeldProperties.config().buyBack, 1)));
    },

    /** What its holder asks a later life for it: the price it last changed hands at, less its wear (to minAsk). */
    askPrice(prop) {
        const C = HeldProperties.config();
        return Math.max(1, Math.round(HeldProperties.buyPrice(prop && prop.held ? prop.held.price : 0) * Math.max(_num(C.minAsk, 0.3), HeldProperties.repairOf(prop))));
    },

    /**
     * Buy a held property back from its holder at its price: the coin to the
     * holder (to the town, if the holder is gone), the building the player's
     * again (its store and its lot with it). → { success, text | reason, price }
     */
    buyBack(world, player, q, r, type) {
        const tile = _tile(world, q, r);
        const prop = tile && Array.isArray(tile.heldProperties) ? tile.heldProperties.find(p => p && p.type === type) : null;
        if (!prop || !prop.held) return { success: false, reason: 'No such building is held there.' };
        if (PlayerEconomy.findPropertyAt(tile, type)) return { success: false, reason: `You already have a ${prop.name || type} there.` };
        const s = HeldProperties.tradeTown(world, tile, prop);
        const kid = tile.settlement ? tile.settlement.kingdom : s ? s.kingdom : null;
        const law = Laws.mayHoldLand(world, player, kid);
        if (!law.ok) return { success: false, reason: law.reason };
        const price = HeldProperties.askPrice(prop);
        if (_num(player.gold) < price) return { success: false, reason: `${prop.held.holder.name} asks ${Utils.formatGold(price)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        const holder = prop.held.holder;
        player.gold = _r2(_num(player.gold) - price);
        let paid = HeldProperties.pay(world, holder, price, 'sales');
        if (paid < price) paid += s ? Economy.payTown(s, price - paid) : 0;
        // (no one left to take it: the coin stays with the buyer)
        if (paid < price) player.gold = _r2(player.gold + price - paid);
        Ledger.record(player, 'propertyBought', -paid);
        tile.heldProperties = tile.heldProperties.filter(p => p !== prop);
        if (!tile.heldProperties.length) delete tile.heldProperties;
        const from = prop.held.from;
        delete prop.held;
        if (!Array.isArray(tile.playerProperties)) tile.playerProperties = [];
        tile.playerProperties.push(prop);
        tile.playerProperty = tile.playerProperties[0];
        if (!Array.isArray(player.properties)) player.properties = [];
        player.properties.push({ q: tile.q, r: tile.r, type: prop.type, name: prop.name, produces: prop.produces });
        if (prop.lotId && tile.settlement) {
            const set = tile.settlement;
            const rec = LotBook.lot(set, prop.lotId);
            if (rec) {
                rec.holder = 'player';
                rec.holderName = player.name || 'You';
                delete rec.heldBy; delete rec.heldFrom;
                rec.built = { type: prop.type, name: prop.name, kind: 'property', by: 'player', readyDay: _day(world) };
                if (!Array.isArray(player.lotHoldings)) player.lotHoldings = [];
                if (!player.lotHoldings.some(h => h.kind === 'lot' && h.q === set.q && h.r === set.r && h.id === prop.lotId)) player.lotHoldings.push({ kind: 'lot', q: set.q, r: set.r, id: prop.lotId, town: set.name, price: 0 });
            }
        }
        return { success: true, price: paid, text: `You buy back the ${prop.name || type}${from ? `, once ${from}'s,` : ''} from ${holder.name} for ${Utils.formatGold(paid)}g. It is yours again${prop.storage > 0 ? `, with ${Math.floor(prop.storage)} in its store` : ''}.` };
    },

    /** Buy back a held lot (with its house) or a held town house. → { success, text | reason } */
    buyBackLot(world, player, q, r, kind, ref) {
        const s = _settlementAt(world, q, r);
        const book = s && s.lotBook;
        const rec = book ? (kind === 'lot' ? book.lots && book.lots[ref] : book.vacancies && book.vacancies[ref]) : null;
        if (!rec || !rec.heldBy) return { success: false, reason: 'That is not held for sale.' };
        if (kind === 'lot' && rec.built && rec.built.kind === 'property') return { success: false, reason: 'It goes with the building on it.' };
        const law = Laws.mayHoldLand(world, player, s.kingdom);
        if (!law.ok) return { success: false, reason: law.reason };
        const price = HeldProperties.buyPrice(rec.heldPrice);
        if (_num(player.gold) < price) return { success: false, reason: `${rec.holderName} asks ${Utils.formatGold(price)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        player.gold = _r2(_num(player.gold) - price);
        let paid = HeldProperties.pay(world, rec.heldBy, price, 'sales');
        if (paid < price) paid += Economy.payTown(s, price - paid);
        if (paid < price) player.gold = _r2(player.gold + price - paid);
        Ledger.record(player, 'townLand', -paid);
        const from = rec.heldFrom, who = rec.holderName;
        rec.holder = 'player';
        rec.holderName = player.name || 'You';
        delete rec.heldBy; delete rec.heldFrom; delete rec.heldPrice; delete rec.heldSince;
        if (kind === 'lot' && rec.built) rec.built.by = 'player';
        if (kind === 'house') rec.status = 'owned';
        if (!Array.isArray(player.lotHoldings)) player.lotHoldings = [];
        player.lotHoldings.push(kind === 'lot'
            ? { kind: 'lot', q: s.q, r: s.r, id: ref, town: s.name, price: paid }
            : { kind: 'house', q: s.q, r: s.r, key: ref, town: s.name, name: 'A town house', price: paid });
        return { success: true, price: paid, text: `You buy back ${kind === 'lot' ? 'the lot' : 'the house'} in ${s.name}${from ? `, once ${from}'s,` : ''} from ${who} for ${Utils.formatGold(paid)}g.` };
    },
};
