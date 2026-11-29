// ============================================
// UNIT CREWS — the people and packs of the map's units
// ============================================
//
// Nothing on the road comes from nowhere. A caravan's drovers, a ship's hands,
// a raider band, a patrol, a royal procession, a column of refugees or settlers:
// each is drawn out of a real town's people when it sets out (a patrol out of
// its realm's standing army, kingdom.military), and its pack out of that town's
// market (SettlementMarket.take). When the unit leaves the map they go
// somewhere real again:
//   • arrived — into the town it reached (or, for a trader, back home);
//   • slain — counted among the fallen (world.unitCrews.fallen), the pack left
//     where they fell and carried to the nearest town by whoever beat them;
//   • aged out, stuck, robbed — the survivors walk to the nearest town, and
//     what they still carry goes to its market.
// A patrol's men go back into their realm's army; while out they are booked
// away (Kingdom.bookHosts 'mapCrews') so the recruiters don't fill their places.
// Only units drawn here (unit.crewFrom set) are settled here: the other systems'
// units keep their own books. data/units.json `crews`. Draws no RNG.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { SettlementMarket } from './settlementMarket.js';
import { Kingdom } from './kingdom.js';

const _num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

const DEFAULTS = {
    minLeft: 30,
    maxShare: 0.25,
    homeOnArrival: ['caravan', 'ship', 'trade_caravan', 'trade_ship', 'diplomatic_envoy', 'lord_party'],
    goodAlias: { food: 'grain', rum: 'liquor' },
    fallenTypes: ['raider', 'pirate', 'mercenary_band', 'smuggler', 'war_fleet'],
    poorPool: 3,
};

let _cfg = null, _cfgSrc;

export const UnitCrews = {
    config() {
        const gd = DataLoader._gamedata;
        const src = gd && gd.units ? gd.units.crews : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            _cfg = { ...DEFAULTS, ...(src || {}) };
            _cfg.goodAlias = { ...DEFAULTS.goodAlias, ...((src && src.goodAlias) || {}) };
        }
        return _cfg;
    },

    /** The market good a pack item is drawn from and sold back as (data `goodAlias`), or null when none trades it. */
    goodFor(item) {
        const C = UnitCrews.config();
        const id = Object.prototype.hasOwnProperty.call(C.goodAlias, item) ? C.goodAlias[item] : item;
        return id && SettlementMarket.tracks(id) ? id : null;
    },

    /** How many people a town can send out today (it keeps `minLeft`, and sends at most `maxShare` of itself). */
    spare(town) {
        const C = UnitCrews.config();
        const pop = Math.max(0, Math.floor(_num(town && town.population)));
        return Math.max(0, Math.min(pop - _num(C.minLeft, 30), Math.ceil(pop * _num(C.maxShare, 0.25))));
    },

    /**
     * Man and load `unit` out of `town` (a live settlement, q/r stamped). The
     * rolled population is what it wanted: it gets what the town can spare (a
     * patrol: what its realm's army can — opts.realm, a kingdom). Its strength
     * shrinks with a short crew; its pack holds only what the market had.
     * opts.goods false: the pack is left alone (a spawner that loads its own).
     * → the people drawn (0: nobody could go — the caller should not send it)
     */
    draw(world, unit, town, opts = {}) {
        if (!unit) return 0;
        const want = Math.max(0, Math.floor(_num(unit.population)));
        let n = 0;
        const realm = opts.realm || null;
        if (realm) {
            n = Math.min(want, Math.max(0, Math.floor(_num(realm.military))));
            realm.military = Math.max(0, _num(realm.military) - n);
            unit.crewRealm = realm.id;
        } else if (town) {
            n = Math.min(want, UnitCrews.spare(town));
            town.population = Math.max(0, _num(town.population) - n);
        }
        if (want > 0 && n < want) unit.strength = Math.max(n > 0 ? 1 : 0, Math.round(_num(unit.strength) * n / want));
        unit.population = n;
        unit.crew = n;
        unit.crewFrom = town ? { q: town.q, r: town.r } : (realm && realm.capital ? { q: realm.capital.q, r: realm.capital.r } : { q: unit.q, r: unit.r });
        if (opts.goods !== false) UnitCrews.loadPack(unit, town);
        return n;
    },

    /** Fill the unit's pack (all but its coin) out of the town's market: what it rolled, as far as the stalls hold. */
    loadPack(unit, town) {
        const inv = unit.inventory || (unit.inventory = {});
        for (const item of Object.keys(inv)) {
            if (item === 'gold') continue;
            const want = Math.max(0, Math.floor(_num(inv[item])));
            const good = UnitCrews.goodFor(item);
            const got = good && town && want > 0 ? Math.floor(SettlementMarket.take(town, good, Math.min(want, SettlementMarket.available(town, good)))) : 0;
            if (got > 0) inv[item] = got;
            else delete inv[item];
        }
        unit.packFrom = true;
    },

    /** The nearest live town to (q, r) (optionally passing `test`), or null. */
    nearestTown(world, q, r, test = null) {
        if (!world || typeof world.getSettlementViews !== 'function') return null;
        let best = null, bd = Infinity;
        for (const s of world.getSettlementViews()) {
            if (!s || (test && !test(s))) continue;
            const d = Hex.wrappingDistance(q, r, s.q, s.r, world.width);
            if (d < bd) { bd = d; best = s; }
        }
        return best;
    },

    /** Coin per head (a town outside any realm counts half as rich: no law to keep the poor in it). */
    _wealth(s) {
        const gold = s.economy ? _num(s.economy.gold) : 0;
        return (gold / Math.max(1, _num(s.population))) * (s.kingdom == null ? 0.5 : 1);
    },

    /**
     * Where a band of outlaws comes from: the poorest of the few towns nearest
     * (q, r) (data `poorPool`) that can spare anyone. → a live town or null.
     */
    poorTownNear(world, q, r, pool = null) {
        if (!world) return null;
        const list = (pool || (typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : []))
            .filter(s => s && UnitCrews.spare(s) > 0);
        if (!list.length) return null;
        const k = Math.max(1, _num(UnitCrews.config().poorPool, 3));
        const near = list.map(s => ({ s, d: Hex.wrappingDistance(q, r, s.q, s.r, world.width) }))
            .sort((a, b) => a.d - b.d || (a.s.r - b.s.r) || (a.s.q - b.s.q)).slice(0, k);
        near.sort((a, b) => UnitCrews._wealth(a.s) - UnitCrews._wealth(b.s) || a.d - b.d);
        return near[0].s;
    },

    _stats(world) {
        if (!world.unitCrews || typeof world.unitCrews !== 'object') world.unitCrews = { fallen: 0, returned: 0, settled: 0 };
        return world.unitCrews;
    },

    _townAt(world, q, r) {
        const t = q != null && world.getTile ? world.getTile(q, r) : null;
        return t && t.settlement ? t.settlement : null;
    },

    /** Did the unit's people die where it ended (beaten by the player or a patrol, sunk)? */
    _fell(unit) {
        if (unit._slain) return true;
        if (!unit.slainByPlayer) return false;
        return UnitCrews.config().fallenTypes.includes(unit.type) || unit.hostile === true;
    },

    /**
     * A unit leaves the map: its people and pack go where they really go (see
     * the head of the file). Coin is World.settleUnitCoin's. Idempotent.
     * → { people, to } (to: the town they went to, 'army', or 'fallen')
     */
    settle(world, unit) {
        if (!world || !unit || !unit.crewFrom || unit._crewSettled) return null;
        Object.defineProperty(unit, '_crewSettled', { value: true, enumerable: false, writable: true, configurable: true });
        const C = UnitCrews.config();
        const people = Math.max(0, Math.min(Math.floor(_num(unit.population)), Math.floor(_num(unit.crew, Infinity))));
        unit.crew = 0;
        const st = UnitCrews._stats(world);
        const home = UnitCrews._townAt(world, unit.crewFrom.q, unit.crewFrom.r);
        const here = UnitCrews._townAt(world, unit.q, unit.r);
        const fell = UnitCrews._fell(unit);
        let town = null;
        // (a party that turned back — pioneers who founded nothing — walks home)
        if (unit.homeward && home) town = home;
        else if (unit.arrived && here) town = C.homeOnArrival.includes(unit.type) && home ? home : here;
        if (!town) town = here || UnitCrews.nearestTown(world, unit.q, unit.r);
        // The pack: to that town's market (the victors carry a fallen band's spoils in)
        const inv = unit.inventory || {};
        if (unit.packFrom) {
            const marketTown = (unit.arrived && here) ? here : town;
            for (const item of Object.keys(inv)) {
                if (item === 'gold') continue;
                const n = Math.max(0, _num(inv[item]));
                const good = UnitCrews.goodFor(item);
                if (n > 0 && good && marketTown) SettlementMarket.add(marketTown, good, n);
                delete inv[item];
            }
        }
        if (!(people > 0)) return { people: 0, to: null };
        if (fell) {
            st.fallen += people;
            return { people, to: 'fallen' };
        }
        const realm = unit.crewRealm != null && world.getKingdom ? world.getKingdom(unit.crewRealm) : null;
        if (realm && realm.isAlive !== false) {
            realm.military = _num(realm.military) + people;
            st.returned += people;
            return { people, to: 'army' };
        }
        if (!town) {
            st.fallen += people;
            return { people, to: 'fallen' };
        }
        town.population = _num(town.population) + people;
        if (town === home) st.returned += people;
        else st.settled += people;
        // (no home left to go to: they are the town's people now — where it keeps a roster,
        // its share of them are named there when it is next walked, systems/townsfolk.js welcome)
        if (!home && town.folk && Array.isArray(town.folk.people)) town.folk.walkIns = _num(town.folk.walkIns) + people;
        return { people, to: town };
    },

    /**
     * Settlers found `settlement` (just put on its tile, an economy given it):
     * its people are theirs (the caller set its population from the unit), and
     * its market and granary hold only what they carried — grain and food into
     * the granary, the rest on the stalls (as world/villageFounding.js founds).
     * Their coin is World.settleUnitCoin's (paid into the nearest town: this one).
     */
    foundWith(unit, settlement) {
        if (!unit || !settlement) return;
        unit.crew = 0;
        const m = SettlementMarket.ensure(settlement);
        if (m && m.stock) for (const id of Object.keys(m.stock)) m.stock[id] = 0;
        const inv = unit.inventory || {};
        let grain = 0;
        for (const item of Object.keys(inv)) {
            if (item === 'gold') continue;
            const n = Math.max(0, _num(inv[item]));
            const good = UnitCrews.goodFor(item);
            if (n > 0 && good === 'grain') grain += n;
            else if (n > 0 && good) SettlementMarket.add(settlement, good, n);
            delete inv[item];
        }
        // (a village not yet given its books keeps the grain on its stalls)
        if (grain > 0 && settlement.economy) settlement.economy.food = Math.round(_num(settlement.economy.food) + grain);
        else if (grain > 0) SettlementMarket.add(settlement, 'grain', grain);
    },

    /** Book the realms' men out on the map in crews (patrols, road wardens) away from their armies today. */
    bookRealmCrews(world, day) {
        if (!world || !Array.isArray(world.units) || !Array.isArray(world.kingdoms)) return;
        const totals = {};
        let any = false;
        for (const u of world.units) {
            if (!u || u.destroyed || u.crewRealm == null || !(u.crew > 0)) continue;
            totals[u.crewRealm] = (totals[u.crewRealm] || 0) + Math.min(Math.floor(_num(u.population)), u.crew);
            any = true;
        }
        if (!any && !world.kingdoms.some(k => k && k.menAway && k.menAway.mapCrews)) return;
        Kingdom.bookHosts(world, 'mapCrews', totals, day);
    },
};
