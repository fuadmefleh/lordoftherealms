
import { DataLoader } from '../core/dataLoader.js';
import { Difficulty } from '../core/difficulty.js';
import { Shipcraft } from '../world/shipcraft.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';
import { PlayerInventory } from '../core/inventory.js';
import { Quests } from './quests.js';
import { Traits } from './traits.js';
import { Technology } from './technology.js';
import { WorldEvents } from '../world/worldEvents.js';
import { WEATHER_EFFECTS } from '../world/weather.js';
import { SeaStorms } from '../world/seaWinds.js';
import { LegendaryArtifacts } from './legendaryArtifacts.js';
import { Infrastructure } from './infrastructure.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { NavySquadrons } from '../world/navySquadrons.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Seasons } from '../world/seasons.js';
import { Climate } from '../world/climate.js';
import { Calamities } from '../world/calamities.js';
import { Underworld } from './underworld.js';
import { Ailments } from './ailments.js';
import { VoyageMethods } from './shipVoyages.js';
import { SeaInterception } from './seaInterception.js';
import { PriceKnowledge } from './priceKnowledge.js';
import { LossBook } from './lossBook.js';
import { Ledger } from './ledger.js';
import { TradePolicy } from './tradePolicy.js';
import { CombatSkills } from './combatSkills.js';
import { SocialSkills } from './socialSkills.js';
import { Names } from '../core/names.js';
import { Townsfolk } from './townsfolk.js';
import { PenalLabour } from './penalLabour.js';
import { GroundGoods } from './groundGoods.js';
import { SeaWrecks } from './seaWrecks.js';
import { RoverBands } from './roverBands.js';

/**
 * Ships System
 * Allows the player to buy, build, customize, move, and use ships.
 * Supports exploration, piracy, pirate hunting, and sea trade.
 */
export const Ships = {

    _nextId: 1,

    /* ── Data accessors ─────────────────────────────────────── */

    _getShipTypes() {
        return (typeof DataLoader !== 'undefined' && DataLoader.ships && DataLoader.ships.shipTypes)
            ? DataLoader.ships.shipTypes : [];
    },

    _getCustomizations() {
        return (typeof DataLoader !== 'undefined' && DataLoader.ships && DataLoader.ships.customizations)
            ? DataLoader.ships.customizations : [];
    },

    _getExplorationEvents() {
        return (typeof DataLoader !== 'undefined' && DataLoader.ships && DataLoader.ships.explorationEvents)
            ? DataLoader.ships.explorationEvents : [];
    },

    _getTradeGoods() {
        return (typeof DataLoader !== 'undefined' && DataLoader.ships && DataLoader.ships.tradeGoods)
            ? DataLoader.ships.tradeGoods : [];
    },

    _getSettings() {
        return (typeof DataLoader !== 'undefined' && DataLoader.ships && DataLoader.ships.settings)
            ? DataLoader.ships.settings : {
                usedShipConditionRange: [40, 85],
                usedShipPriceMultiplier: [0.4, 0.75],
                maxUsedShipsPerSettlement: 3,
                buildCostMultiplier: { village: 1.2, town: 1.0, capital: 0.9 },
                repairCostPerPercent: 0.005,
                conditionDecayChance: 0.04,
                shipMovementPerDay: 3,
                npcShipBuyChance: 0.02
            };
    },

    /* ── Status words for the panels ─────────────────────────── */

    /** A ship's status as the panels show it: { icon, text } (ships.json statusLabels may reword it). */
    STATUS_LABELS: {
        docked: { icon: '⚓', text: 'in harbour' },
        anchored: { icon: '⚓', text: 'at anchor' },
        at_sea: { icon: '🌊', text: 'at sea' },
        moving: { icon: '🧭', text: 'under way' },
        building: { icon: '🏗️', text: 'on the slip' },
        careened: { icon: '🛠️', text: 'careened for repair' },
    },

    statusLabel(status) {
        const over = typeof DataLoader !== 'undefined' && DataLoader.ships && DataLoader.ships.statusLabels;
        const L = (over && over[status]) || this.STATUS_LABELS[status];
        if (L) return { icon: L.icon || '⛵', text: L.text || String(status) };
        // (an unknown id still reads as words, not snake_case)
        return { icon: '⛵', text: String(status || 'unknown').replace(/_/g, ' ') };
    },

    /* ── Type / customization lookups ────────────────────────── */

    getShipType(id) {
        return this._getShipTypes().find(s => s.id === id) || null;
    },

    getCustomization(id) {
        return this._getCustomizations().find(c => c.id === id) || null;
    },

    getAvailableCustomizations(shipTypeId) {
        const st = this.getShipType(shipTypeId);
        if (!st || !st.customizations) return [];
        return st.customizations.map(cid => this.getCustomization(cid)).filter(Boolean);
    },

    _getCustomizationEffectTotals(ship) {
        const totals = {
            speedBonus: 0,
            cargoBonus: 0,
            combatBonus: 0,
            armorBonus: 0,
            crewBonus: 0,
            stealthBonus: 0,
            explorationBonus: 0,
            captureBonus: 0,
            fishingBonus: 0,
            renownBonus: 0,
            charismaBonus: 0,
        };

        for (const cid of (ship && ship.customizations) || []) {
            const c = this.getCustomization(cid);
            if (!c || !c.effects) continue;
            for (const [key, value] of Object.entries(c.effects)) {
                if (!Number.isFinite(value)) continue;
                if (totals[key] === undefined) totals[key] = 0;
                totals[key] += value;
            }
        }

        return totals;
    },

    getShipEffectiveStats(ship) {
        const st = this.getShipType(ship.typeId);
        const fx = this._getCustomizationEffectTotals(ship);

        return {
            speed: Math.max(1, (st ? st.speed : 3) + (fx.speedBonus || 0)),
            cargoCapacity: Math.max(0, (st ? st.cargoCapacity : 10) + (fx.cargoBonus || 0)),
            combatStrength: Math.max(1, (st ? st.combatStrength : 5) + (fx.combatBonus || 0)),
            armor: Math.max(0, (st ? st.armor : 0) + (fx.armorBonus || 0)),
            crewRequired: Math.max(1, (st ? st.crewRequired : 1) + (fx.crewBonus || 0)),
            effects: fx,
        };
    },

    /* ── Customization effects ───────────────────────────────── */
    // Ship stats from ships.json that act on play:
    //   armor (hull + Reinforced Hull)  — soaks hull damage: x 10/(10+armor)
    //   captureBonus (Boarding Planks)  — chance to seize a beaten pirate ship
    //                                     as a prize; bigger plunder hauls
    //   explorationBonus (Crow's Nest, Navigator's Quarters) — +10% sea
    //                                     rewards per point, finds pirates/prey sooner
    //   stealthBonus (Crow's Nest -1)   — piracy is noticed more/less (reputation)
    //   fishingBonus (Deep-Sea Nets)    — extra casts when fishing beside the ship
    //   renownBonus / charismaBonus (Luxury Cabin) — renown once when fitted,
    //                                     charisma while you own the ship

    /** Hull damage after armor. Always at least 1 for any real hit. */
    mitigateHullDamage(ship, damage) {
        if (!(damage > 0)) return 0;
        const armor = this.getShipEffectiveStats(ship).armor || 0;
        return Math.max(1, Math.round(damage * 10 / (10 + armor)));
    },

    /** Multiplier on gold from sea exploration: Navigation tech + the ship's fittings. */
    getExplorationMultiplier(player, ship) {
        const tech = player ? Technology.getEffectTotal(player, 'explorationBonus') : 0;
        const fitted = ship ? (this.getShipEffectiveStats(ship).effects.explorationBonus || 0) : 0;
        return 1 + tech + 0.1 * fitted;
    },

    /**
     * Extra fishing casts from Deep-Sea Nets on one of the player's ships
     * moored within a hex of (q, r) — the best such ship counts.
     */
    getFishingBonus(player, q, r, world = null) {
        let best = 0;
        for (const ship of (player && player.ships) || []) {
            if (!['docked', 'anchored', 'at_sea'].includes(ship.status)) continue;
            if (typeof ship.q !== 'number') continue;
            const dist = world && world.width
                ? Hex.wrappingDistance(q, r, ship.q, ship.r, world.width)
                : Hex.distance(q, r, ship.q, ship.r);
            if (dist > 1) continue;
            // Nets need hands to haul them: a short-handed ship nets fewer fish
            const nets = this.getShipEffectiveStats(ship).effects.fishingBonus || 0;
            best = Math.max(best, Math.floor(nets * this.getCrewRatio(ship)));
        }
        return best;
    },

    /** Add (sign 1) or remove (sign -1) the owner perks of fitted customizations. */
    _applyOwnerPerks(player, customizationIds, sign) {
        let renown = 0;
        let charisma = 0;
        for (const cid of customizationIds || []) {
            const c = this.getCustomization(cid);
            if (!c || !c.effects) continue;
            renown += c.effects.renownBonus || 0;
            charisma += c.effects.charismaBonus || 0;
        }
        // Renown is earned once, when the fitting is shown off
        if (sign > 0 && renown) player.renown = (player.renown || 0) + renown;
        if (charisma) player.charisma = Math.max(0, (player.charisma || 0) + sign * charisma);
        return { renown: sign > 0 ? renown : 0, charisma: sign * charisma };
    },

    getUpgradeableCustomizations(ship) {
        const st = this.getShipType(ship && ship.typeId);
        if (!st || !Array.isArray(st.customizations)) return [];
        const installed = new Set((ship && ship.customizations) || []);
        return st.customizations
            .filter(cid => !installed.has(cid))
            .map(cid => this.getCustomization(cid))
            .filter(Boolean);
    },

    getShipUpgradeQuote(ship, customizationIds) {
        const wantIds = Array.isArray(customizationIds) ? customizationIds : [customizationIds];
        const available = new Map(this.getUpgradeableCustomizations(ship).map(c => [c.id, c]));
        const picked = [];
        let totalCost = 0;

        for (const cid of wantIds) {
            const c = available.get(cid);
            if (!c) continue;
            picked.push(c);
            totalCost += c.cost || 0;
            available.delete(cid);
        }

        return { totalCost, picked };
    },

    /* ── Player ship queries ─────────────────────────────────── */

    getShipById(player, shipId) {
        return (player.ships || []).find(s => s.id === shipId) || null;
    },

    /** Ships docked at a specific location */
    getShipsAt(player, q, r) {
        return (player.ships || []).filter(s => s.q === q && s.r === r && s.status === 'docked');
    },

    /** All player ships regardless of status */
    getAllShips(player) {
        return player.ships || [];
    },

    /* ── Naval techs ─────────────────────────────────────────── */

    /** Max ships the player may own (Shipbuilding raises it). */
    getFleetCapacity(player) {
        return Technology.getFleetCapacity(player);
    },

    /** Why the player can't add another ship, or null if they can. */
    fleetLimitReason(player) {
        const cap = this.getFleetCapacity(player);
        if ((player.ships || []).length < cap) return null;
        const hint = Technology.getEffectTotal(player, 'navalCapacity') > 0
            ? 'Sell a ship to make room.'
            : 'Implement Shipbuilding to command more.';
        return `Your fleet is at its limit of ${cap} ships. ${hint}`;
    },

    /**
     * The player's Sailing perk on a ship they are aboard (0 for one they
     * are not, or without the skill): systems/combatSkills.js, as a fraction.
     */
    seamanship(player, ship, perkId) {
        if (!player || !ship || player.boardedShip !== ship.id || !CombatSkills.has('sailing')) return 0;
        return Math.max(0, CombatSkills.perk(player, 'sailing', perkId) / 100);
    },

    /** Hexes per day a ship sails, with Navigation's speed bonus. */
    getSailingSpeed(player, ship) {
        const base = this.getShipEffectiveStats(ship).speed;
        // The Astrolabe of Tides reads the currents for you
        const relic = player ? 1 + LegendaryArtifacts.getPassiveTotal(player, 'shipSpeed') : 1;
        // Too few hands on the oars and sheets: an undercrewed ship is slower
        // (a skilled captain gets more out of the hands there are)
        const crew = 1 - (1 - this.getCrewSpeedFactor(ship)) * (1 - this.seamanship(player, ship, 'crew'));
        return Math.max(1, Math.round(base * relic * crew * (player ? Technology.getSailingSpeedMultiplier(player) : 1)));
    },

    /* ── Crew ────────────────────────────────────────────────── */
    // Ships need sailors (crewRequired). They are hired at ports and paid a
    // daily wage. A short-handed ship sails slower, fights worse and nets
    // fewer fish; below a skeleton crew it cannot leave port. Morale rests
    // at restingMorale; storms, defeats and missed wages lower it, victories
    // raise it, and sailors desert a ship whose morale falls too low.
    // Ships from older saves have no crew fields — they count as fully
    // crewed at resting morale (and restoreFromSave writes that in).

    _getCrewSettings() {
        const c = this._getSettings().crew || {};
        return {
            hireCostPerSailor: 12,
            wagePerSailorPerDay: 1,
            startingMorale: 70,
            restingMorale: 70,
            minCrewShare: 0.25,
            unpaidMoraleLoss: 15,
            desertionMorale: 25,
            desertionShare: 0.1,
            stormMoraleLoss: 6,
            stormOverboardChance: 0.3,
            victoryMorale: 6,
            victoryLossChance: 0.4,
            defeatMoraleLoss: 12,
            defeatLossShare: [0.1, 0.25],
            ...c,
        };
    },

    /** Sailors aboard (legacy ships without the field are fully crewed). */
    getCrew(ship) {
        if (ship && Number.isFinite(ship.crew)) return ship.crew;
        return this.getShipEffectiveStats(ship || {}).crewRequired;
    },

    getMorale(ship) {
        if (ship && Number.isFinite(ship.morale)) return ship.morale;
        return this._getCrewSettings().restingMorale;
    },

    /** Share of the required crew aboard, 0..1. */
    getCrewRatio(ship) {
        const need = this.getShipEffectiveStats(ship).crewRequired;
        return Math.max(0, Math.min(1, this.getCrew(ship) / need));
    },

    /** Skeleton crew needed to leave port at all. */
    getMinCrew(ship) {
        const need = this.getShipEffectiveStats(ship).crewRequired;
        return Math.max(1, Math.ceil(need * this._getCrewSettings().minCrewShare));
    },

    /** Why this ship cannot sail, or null if it can. */
    crewSailReason(ship) {
        const min = this.getMinCrew(ship);
        if (this.getCrew(ship) >= min) return null;
        return `${ship.name} needs at least ${min} sailors to leave port (has ${this.getCrew(ship)}). Hire crew at a port.`;
    },

    /** Speed multiplier: half speed with no crew, full speed fully crewed. */
    getCrewSpeedFactor(ship) {
        return 0.5 + 0.5 * this.getCrewRatio(ship);
    },

    /**
     * Fighting multiplier: 40% with no crew, 100% fully crewed, scaled by
     * morale around its resting value (100 morale: +15%, 0 morale: −35%).
     */
    getCrewCombatFactor(ship, player = null) {
        const s = this._getCrewSettings();
        const moraleMult = Math.max(0.5, 1 + (this.getMorale(ship) - s.restingMorale) / 200);
        // A skilled captain aboard: the crew works better (Sailing's crew perk)
        return (0.4 + 0.6 * this.getCrewRatio(ship)) * moraleMult * (1 + this.seamanship(player, ship, 'crew'));
    },

    /** Stamina per hex while the player sails the ship: 2 fully crewed, up to 4 short-handed. */
    getSailHexCost(ship) {
        return Math.round(2 / this.getCrewSpeedFactor(ship));
    },

    /** Daily wages for the sailors aboard. */
    getDailyWages(ship) {
        // (convicts at the oars draw no wage: systems/penalLabour.js keeps ship.convictOars)
        const unpaid = Math.min(this.getCrew(ship), Math.max(0, Number((ship && ship.convictOars) || 0)));
        return Math.round((this.getCrew(ship) - unpaid) * this._getCrewSettings().wagePerSailorPerDay);
    },

    /** Resting morale lost to a sullen convict bench: the convicts' share of the crew × moralePerShare (data/penalLabour.json galleys). */
    convictMoraleShift(ship) {
        const n = Math.max(0, Number((ship && ship.convictOars) || 0));
        const crew = this.getCrew(ship);
        if (!n || !(crew > 0)) return 0;
        const g = DataLoader._gamedata && DataLoader._gamedata.penalLabour && DataLoader._gamedata.penalLabour.galleys;
        const per = g && Number.isFinite(g.moralePerShare) ? g.moralePerShare : -20;
        return Math.round(Math.min(1, n / crew) * per);
    },

    /** Gold to sign on `count` sailors. */
    getHireCost(count) {
        return Math.max(0, Math.floor(count)) * this._getCrewSettings().hireCostPerSailor;
    },

    /** Write explicit crew fields onto a ship (backfill for older saves). */
    _ensureCrew(ship) {
        if (!Number.isFinite(ship.crew)) ship.crew = this.getCrew(ship);
        if (!Number.isFinite(ship.morale)) ship.morale = this.getMorale(ship);
    },

    _setMorale(ship, value) {
        ship.morale = Math.max(0, Math.min(100, Math.round(value)));
    },

    /* ── The port's hands: sailors to be had ─────────────────── */
    // A port has so many men and women who will sign on (settings.crew.pool):
    // a share of its people (its population, else its size; at least the able
    // adults of its roster × folkShare). Hiring takes them; they come back
    // slowly (refillShare of the whole a day, as the young grow up to it and
    // the fishing fleets come in), and hands paid off, or a crew turned
    // ashore when a ship is sold, go back into it. State: settlement.sailorPool
    // = { n, day } (saved with the tile); a port never asked keeps a full pool.

    sailorPoolSettings() {
        const p = this._getCrewSettings().pool || {};
        return {
            popShare: 0.02, folkShare: 0.3, min: 3, max: 150, refillShare: 0.04, refillMin: 0.5,
            ...p,
            byType: { village: 8, town: 24, city: 45, capital: 60, ...(p.byType || {}) },
        };
    },

    /** The most hands a port's people can spare. */
    sailorPoolCap(settlement, world = null) {
        if (!settlement) return 0;
        const P = this.sailorPoolSettings();
        const pop = Number(settlement.population) || 0;
        let cap = pop > 0 ? Math.round(pop * P.popShare) : Number(P.byType[settlement.type] != null ? P.byType[settlement.type] : P.byType.town) || 0;
        const folk = settlement.folk && Array.isArray(settlement.folk.people) ? settlement.folk.people : null;
        if (folk) {
            const day = Number(world && world.day) || 0;
            let able = 0;
            for (const f of folk) {
                if (!f || f.died != null || f.away || ['child', 'noble', 'priest'].includes(f.role)) continue;
                const age = Number.isFinite(f.born) ? Townsfolk.age(f, day) : 30;
                if (age >= 16 && age <= 55) able++;
            }
            cap = Math.max(cap, Math.round(able * P.folkShare));
        }
        return Math.max(Math.round(P.min), Math.min(Math.round(P.max), cap));
    },

    /** The port's pool now → { n (whole hands to be had), cap, town, q, r } or null for no port. */
    sailorsAt(world, q, r) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const s = t && t.settlement;
        if (!s) return null;
        const cap = this.sailorPoolCap(s, world);
        const day = Number(world.day) || 0;
        const st = s.sailorPool;
        let n = cap;
        if (st && Number.isFinite(st.n)) {
            const P = this.sailorPoolSettings();
            const rate = Math.max(Number(P.refillMin) || 0, cap * (Number(P.refillShare) || 0));
            const since = Math.max(0, day - (Number(st.day) || day));
            // (over what the port's people can spare — men paid off from a fleet, put ashore — the
            // surplus drifts back to work ashore at the same rate: townsfolk again, not sailors)
            n = st.n >= cap ? Math.max(cap, st.n - since * rate) : Math.min(cap, st.n + since * rate);
        }
        return { n: Math.max(0, Math.floor(n + 1e-9)), exact: Math.max(0, n), cap, town: s.name || 'the port', q, r, settlement: s };
    },

    /** Take `n` hands out of the port's pool (they have signed on). */
    _takeSailors(world, q, r, n) {
        const at = this.sailorsAt(world, q, r);
        if (!at || !(n > 0)) return 0;
        const k = Math.min(n, at.n);
        at.settlement.sailorPool = { n: Math.round((at.exact - k) * 100) / 100, day: Number(world.day) || 0 };
        return k;
    },

    /**
     * `n` hands come ashore at (q, r) and go back into a port's pool: this
     * port's, or — put ashore on open coast, or taking the boats at sea —
     * the nearest port's, where they walk or row to look for a berth.
     * `out.town` (if passed) names where they went. → how many.
     */
    _returnSailors(world, q, r, n, out = null) {
        const k = Math.max(0, Math.floor(Number(n) || 0));
        if (!k || !world || !Number.isFinite(q) || !Number.isFinite(r)) return 0;
        let pq = q, pr = r;
        if (!this.isPortTile(world, q, r)) {
            const near = this.portsNear(world, q, r, { limit: 1 })[0];
            if (!near) return 0;
            pq = near.q; pr = near.r;
        }
        const at = this.sailorsAt(world, pq, pr);
        if (!at) return 0;
        at.settlement.sailorPool = { n: Math.round((at.exact + k) * 100) / 100, day: Number(world.day) || 0 };
        if (out) { out.town = at.town; out.q = pq; out.r = pr; }
        return k;
    },

    /* ── The port's own ships: its merchants' hulls ─────────── */
    // A port's merchants own so many hulls (settlement.fleet = { n, hulls:
    // [{ typeId, name, day, condition }] }, saved with the tile): counted the
    // first time anyone asks (settings.portFleet.byType — the port as it was
    // found when the world began: world seeding, like its houses and its first
    // stores; a town founded since starts with none), then only ever moved: a
    // ship you sell to its buyers joins it, a prize sold to a broker joins his
    // port's, a merchantman taken or sunk at sea leaves her port's, rovers cut
    // their hulls out of it, its own yard builds new ones out of its market's
    // timber (systems/ports.js townYards), and its merchants sell the odd
    // hull at the shipyard (getUsedShipsForSale: keep hulls they never sell).

    portFleetSettings() {
        const p = this._getSettings().portFleet || {};
        return {
            byType: { village: 1, town: 3, city: 6, capital: 8, ...(p.byType || {}) },
            records: Number.isFinite(p.records) ? p.records : 12,
            keep: Number.isFinite(p.keep) ? p.keep : 1,
        };
    },

    /** The hulls a port's merchants were found with / aim to keep. */
    portFleetTarget(settlement) {
        const B = this.portFleetSettings().byType;
        return Math.max(0, Math.round(Number(settlement && B[settlement.type] != null ? B[settlement.type] : B.town) || 0));
    },

    /** settlement.fleet, backfilled (a town founded after the world began has built none yet). */
    _fleetOf(s) {
        if (!s) return null;
        if (!s.fleet || typeof s.fleet !== 'object' || !Number.isFinite(s.fleet.n)) {
            const late = Number.isFinite(s.foundedDay) && s.foundedDay > 1;
            s.fleet = { n: late ? 0 : this.portFleetTarget(s), hulls: [] };
        }
        if (!Array.isArray(s.fleet.hulls)) s.fleet.hulls = [];
        return s.fleet;
    },

    /** The port at (q, r)'s fleet record (backfilled), or null for no port. */
    portFleet(world, q, r) {
        if (!world || !this.isPortTile(world, q, r)) return null;
        return this._fleetOf(world.getTile(q, r).settlement);
    },

    /** A hull joins the fleet of the port at (q, r) (else the nearest port's). → the port's name, or null. */
    _hullToPort(world, q, r, ship) {
        let pq = q, pr = r;
        if (!this.portFleet(world, q, r)) {
            const near = this.portsNear(world, q, r, { limit: 1 })[0];
            if (!near) return null;
            pq = near.q; pr = near.r;
        }
        const f = this.portFleet(world, pq, pr);
        f.n += 1;
        const rec = { typeId: (ship && ship.typeId) || 'cog', name: (ship && ship.name) || null, day: Number(world.day) || 0 };
        if (ship && Number.isFinite(ship.condition)) rec.condition = Math.max(5, Math.min(100, Math.round(ship.condition)));
        f.hulls.push(rec);
        const keep = this.portFleetSettings().records;
        if (f.hulls.length > keep) f.hulls.splice(0, f.hulls.length - keep);
        return world.getTile(pq, pr).settlement.name || 'the port';
    },

    /** A hull leaves the fleet of the port at (q, r) (taken, sunk, cut out). → { typeId, name } or null (none to be had). */
    _hullFromPort(world, q, r) {
        const f = this.portFleet(world, q, r);
        if (!f || f.n < 1) return null;
        f.n -= 1;
        const rec = f.hulls.length ? f.hulls.pop() : null;
        return rec || { typeId: 'cog', name: null };
    },

    /**
     * The nearest other port with at least `need` hands to be had (else the
     * one with most) → { town, q, r, n, dist } or null.
     */
    portWithHands(world, q, r, need = 1) {
        if (!world || typeof world.getSettlementViews !== 'function') return null;
        const W = world.width || 0;
        let best = null, most = null;
        for (const v of world.getSettlementViews()) {
            if (!v || !Number.isFinite(v.q) || (v.q === q && v.r === r)) continue;
            if (!this.isPortTile(world, v.q, v.r)) continue;
            const at = this.sailorsAt(world, v.q, v.r);
            if (!at || at.n <= 0) continue;
            const dist = Hex.wrappingDistance(v.q, v.r, q, r, W);
            const row = { town: at.town, q: v.q, r: v.r, n: at.n, dist };
            if (at.n >= need && (!best || dist < best.dist)) best = row;
            if (!most || at.n > most.n || (at.n === most.n && dist < most.dist)) most = row;
        }
        return best || most;
    },

    /**
     * Hire sailors for a ship docked at a port on the player's hex. `count`
     * defaults to filling every empty berth, as far as the port has hands
     * to sign on (sailorsAt). New hands join at starting morale, which
     * blends into the ship's morale.
     */
    hireCrew(player, world, shipId, count = Infinity) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (ship.status !== 'docked' || ship.q !== player.q || ship.r !== player.r) {
            return { success: false, message: 'Your ship must be docked where you stand.' };
        }
        if (!world || !this.isPortTile(world, ship.q, ship.r)) {
            return { success: false, message: 'Sailors sign on at ports, not on open coast.' };
        }
        this._ensureCrew(ship);
        const open = this.getShipEffectiveStats(ship).crewRequired - ship.crew;
        if (open <= 0) return { success: false, message: `${ship.name} is fully crewed.` };
        let n = Math.min(open, Math.max(0, Math.floor(count)));
        const pool = this.sailorsAt(world, ship.q, ship.r);
        const hands = pool ? pool.n : 0;
        if (hands <= 0) {
            const other = this.portWithHands(world, ship.q, ship.r, Math.min(n, open));
            return { success: false, noHands: true, message: `No one in ${pool ? pool.town : 'this port'} will sign on: every hand who would go to sea has gone.${other ? ` ${other.town} has ${other.n} to be had, ${other.dist} leagues off.` : ' More will come in as the days pass.'}` };
        }
        const short = n > hands;
        n = Math.min(n, hands);
        const each = this._getCrewSettings().hireCostPerSailor;
        n = Math.min(n, Math.floor((player.gold || 0) / each));
        if (n <= 0) return { success: false, message: `Not enough gold. Each sailor costs ${Utils.formatGold(each)}g to sign on.` };
        this._takeSailors(world, ship.q, ship.r, n);

        const cost = this.getHireCost(n);
        player.gold -= cost;
        // (the sailors' signing money is spent in the port)
        this._payPort(world, ship.q, ship.r, cost);
        const s = this._getCrewSettings();
        this._setMorale(ship, (ship.morale * ship.crew + s.startingMorale * n) / (ship.crew + n));
        ship.crew += n;
        if (player.financeToday) {
            player.financeToday.expenses.crewWages = (player.financeToday.expenses.crewWages || 0) + cost;
        }
        const left = short ? ` That is every hand ${pool.town} has to give.` : '';
        return { success: true, hired: n, cost, short, message: `Signed on ${n} sailor${n === 1 ? '' : 's'} for ${ship.name} (${Utils.formatGold(cost)}g).${left}` };
    },

    /**
     * The player's ships docked at a port on hex (q, r) with empty berths:
     * [{ ship, open, cost }] — the sailors each still needs and their signing-on.
     */
    shortHandedAt(player, world, q, r) {
        if (!player || !world || !this.isPortTile(world, q, r)) return [];
        return this.getShipsAt(player, q, r)
            .map(ship => {
                const open = Math.max(0, this.getShipEffectiveStats(ship).crewRequired - this.getCrew(ship));
                return { ship, open, cost: this.getHireCost(open) };
            })
            .filter(row => row.open > 0);
    },

    /** Pay off sailors from a docked ship to save on wages (with the world: they go ashore into the port's pool). */
    dismissCrew(player, shipId, count = 1, world = null) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (ship.status !== 'docked') return { success: false, message: 'Ship must be docked to pay off crew.' };
        this._ensureCrew(ship);
        const n = Math.min(ship.crew, Math.max(0, Math.floor(count)));
        if (n <= 0) return { success: false, message: 'No crew to dismiss.' };
        ship.crew -= n;
        if (world) this._returnSailors(world, ship.q, ship.r, n);
        // (the last hand gone, she is laid up: a share of her upkeep — settings.layUp)
        const laid = ship.crew <= 0 ? ` She is laid up: ${Math.round(this.layUpSettings().upkeepShare * 100)}% of her upkeep until you crew her again.` : '';
        return { success: true, dismissed: n, laidUp: ship.crew <= 0, message: `Paid off ${n} sailor${n === 1 ? '' : 's'} from ${ship.name}.${laid}` };
    },

    /**
     * Board a docked ship to sail it yourself. Needs a skeleton crew.
     */
    boardShip(player, shipId, world = null) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (ship.status !== 'docked') return { success: false, message: 'Ship must be docked to board.' };
        const noCrew = this.crewSailReason(ship);
        if (noCrew) return { success: false, message: noCrew };
        const ice = this.iceSailReason(world, ship);
        if (ice) return { success: false, message: ice };
        player.boardedShip = shipId;
        ship.status = 'at_sea';
        return { success: true, ship };
    },

    /**
     * Crew after a sea fight: a win lifts morale and may cost a sailor; a
     * defeat costs 10–25% of the crew and a big morale hit.
     * Returns { lost, moraleChange } and a short text for the battle report.
     */
    _crewAfterBattle(ship, won) {
        this._ensureCrew(ship);
        const s = this._getCrewSettings();
        const before = ship.morale;
        let lost = 0;
        if (won) {
            if (ship.crew > 1 && Utils.random() < s.victoryLossChance) lost = 1;
            this._setMorale(ship, ship.morale + s.victoryMorale);
        } else {
            const [lo, hi] = s.defeatLossShare;
            lost = Math.min(ship.crew, Math.ceil(ship.crew * Utils.randFloat(lo, hi)));
            this._setMorale(ship, ship.morale - s.defeatMoraleLoss);
        }
        ship.crew -= lost;
        const moraleChange = ship.morale - before;
        const text = lost > 0 ? ` ${lost} sailor${lost === 1 ? '' : 's'} lost.` : '';
        return { lost, moraleChange, text };
    },

    /* ── Naval squadron (War Galleys in the army) ────────────── */
    // Army units whose domain is "sea" (data/military.json → War Galley) never
    // fight inland. They escort the player's own ships (escortShare of their
    // strength joins every sea fight) and, through PlayerMilitary, blockade
    // coastal settlements and fight at full strength on the water.

    getNavalRules() {
        const rules = (typeof DataLoader !== 'undefined' && DataLoader.military && DataLoader.military.navalRules) || {};
        return {
            theatreWeights: {
                land: { land: 1, sea: 0 },
                coastal: { land: 1, sea: 0.5 },
                sea: { land: 0.5, sea: 1 },
                ...(rules.theatreWeights || {}),
            },
            escortShare: Number.isFinite(rules.escortShare) ? rules.escortShare : 0.5,
        };
    },

    /** Is this army unit a warship (domain "sea")? Older saves fall back to the unit type's data. */
    isNavalUnit(unit) {
        if (!unit) return false;
        if (unit.domain) return unit.domain === 'sea';
        const defs = (typeof DataLoader !== 'undefined' && DataLoader.military && DataLoader.military.unitTypes) || {};
        const def = Object.values(defs).find(d => d && d.id === unit.type);
        return !!(def && def.domain === 'sea');
    },

    /** The army's warships. */
    getSquadron(player) {
        return ((player && player.army) || []).filter(u => this.isNavalUnit(u));
    },

    /**
     * Fighting strength of the war-galley squadron: level, wounds, the
     * commander's combat skill and Naval Warfare drill all count.
     */
    getSquadronStrength(player) {
        const squadron = this.getSquadron(player);
        if (squadron.length === 0) return 0;
        const skill = 1 + ((player.skills && player.skills.combat) || 0) * 0.1;
        const drill = 1 + Technology.getEffectTotal(player, 'navalCombatBonus');
        let total = 0;
        for (const unit of squadron) {
            let s = (unit.strength || 0) * (1 + ((unit.level || 1) - 1) * 0.2);
            if (unit.woundedDays > 0) s *= 0.5;
            total += s;
        }
        return Math.floor(total * skill * drill);
    },

    /** Strength the squadron adds to each of the player's own ship fights. */
    getEscortStrength(player) {
        // Galleys lent to the liege's fleet are away at war, not escorting
        if (player && player.politics && player.politics.fleetService) return 0;
        return Math.floor(this.getSquadronStrength(player) * this.getNavalRules().escortShare);
    },

    /* ── What the shipwrights know ───────────────────────────── */

    /** The technologies a ship type needs its builders to know (data/ships.json `requires`) */
    requires(st) {
        return st && Array.isArray(st.requires) ? st.requires : [];
    },

    /**
     * Can this ship be built at this settlement? Its shipwrights' craft
     * (world/shipcraft.js) plus the player's own research.
     * → { ok, missing: [techId], names: 'Shipbuilding, Navigation' }
     */
    canBuild(player, world, settlement, st) {
        const known = new Set(Shipcraft.townKnows(world, settlement));
        if (player) {
            try {
                for (const t of this.requires(st)) if (Technology.hasResearched(player, t)) known.add(t);
            } catch (e) { /* a player with no technology record */ }
        }
        const missing = this.requires(st).filter(t => !known.has(t));
        return { ok: missing.length === 0, missing, names: missing.map(t => this.techName(t)).join(', ') };
    },

    /** A technology's display name */
    techName(id) {
        const T = DataLoader._gamedata && DataLoader._gamedata.technology && DataLoader._gamedata.technology.TECHS;
        const t = T && (T[String(id).toUpperCase()] || Object.values(T).find(x => x && x.id === id));
        return (t && t.name) || String(id).replace(/_/g, ' ');
    },

    /* ── Used ships for sale ─────────────────────────────────── */

    /**
     * The hulls the port's merchants will sell (settlement.fleet): ships of
     * its own fleet — those sold to it, prizes a broker bought, hulls its yard
     * built — never the last `portFleet.keep` of them. A hull on record is
     * offered as she is (her type, name and condition); the rest of the fleet
     * are its own hulls, of a kind its shipwrights know (world/shipcraft.js).
     * The price is her type's cost × the middle of usedShipPriceMultiplier ×
     * her condition, paid into the port's purse. No RNG: the same fleet shows
     * the same ships. → [{ typeId, name, description, condition, price, rec }]
     */
    getUsedShipsForSale(tile, world = null) {
        if (!tile || !tile.settlement) return [];
        const s = tile.settlement;
        if (world && Number.isFinite(tile.q) && !this.isPortTile(world, tile.q, tile.r)) return [];
        const f = this._fleetOf(s);
        const settings = this._getSettings();
        const F = this.portFleetSettings();
        const saleable = Math.max(0, f.n - Math.max(0, F.keep));
        const maxUsed = Math.min(saleable, Math.max(0, settings.maxUsedShipsPerSettlement || 3));
        if (!(maxUsed > 0)) return [];
        // Only hulls of the kind its shipwrights know are its own (world/shipcraft.js)
        const craft = new Set(Shipcraft.townKnows(world, s));
        const types = this._getShipTypes().filter(st => (st.availableIn || []).includes(s.type)
            && this.requires(st).every(t => craft.has(t)));
        const names = (DataLoader.ships && DataLoader.ships.usedShipNames) || ['Old Ship'];
        const descs = (DataLoader.ships && DataLoader.ships.usedShipDescriptions) || ['A used ship'];
        const condRange = settings.usedShipConditionRange || [40, 85];
        const priceRange = settings.usedShipPriceMultiplier || [0.4, 0.75];
        const priceMult = (Number(priceRange[0]) + Number(priceRange[1])) / 2;
        const seed = this._hash(Number(tile.q) || 0, Number(tile.r) || 0, f.n);
        const ships = [];
        const pick = (arr, salt) => arr[this._hash(seed, salt) % arr.length];
        // her records, newest first
        for (let i = f.hulls.length - 1; i >= 0 && ships.length < maxUsed; i--) {
            const h = f.hulls[i];
            const st = h && this.getShipType(h.typeId);
            if (!st) continue;
            const condition = Number.isFinite(h.condition) ? h.condition : condRange[0] + (this._hash(seed, i, 7) % Math.max(1, condRange[1] - condRange[0]));
            ships.push({ typeId: st.id, name: h.name || pick(names, i + 11), description: pick(descs, i + 31), condition, price: Math.floor(st.baseCost * priceMult * (condition / 100)), rec: i });
        }
        // the port's own hulls not on record
        const unrecorded = Math.max(0, f.n - f.hulls.length);
        // (never the name of a hull already listed: a ship sold back keeps hers on record)
        const taken = new Set(ships.map(x => x.name));
        // (and the recorded hulls stand in the first places: the unrecorded start after them)
        for (let j = f.hulls.length; j < f.hulls.length + unrecorded && ships.length < maxUsed && types.length; j++) {
            const st = types[this._hash(seed, j, 3) % types.length];
            const condition = condRange[0] + (this._hash(seed, j, 5) % Math.max(1, condRange[1] - condRange[0]));
            let name = pick(names, j + 51);
            for (let k = 1; taken.has(name) && k <= names.length; k++) name = pick(names, j + 51 + k * 97);
            taken.add(name);
            ships.push({ typeId: st.id, name, description: pick(descs, j + 71), condition, price: Math.floor(st.baseCost * priceMult * (condition / 100)), rec: null });
        }
        return ships;
    },

    /* ── Buying a used ship ──────────────────────────────────── */

    buyUsedShip(player, world, q, r, usedIndex) {
        const tile = world ? world.getTile(q, r) : null;
        const usedShips = tile ? this.getUsedShipsForSale(tile, world) : [];
        if (usedIndex < 0 || usedIndex >= usedShips.length) {
            return { success: false, message: 'Ship no longer available.' };
        }

        const used = usedShips[usedIndex];
        const fleetFull = this.fleetLimitReason(player);
        if (fleetFull) return { success: false, message: fleetFull };
        if (player.gold < used.price) {
            return { success: false, message: `Not enough gold. Need ${Utils.formatGold(used.price)}g.` };
        }

        player.gold -= used.price;
        // (the seller is the port: its purse)
        this._payPort(world, q, r, used.price);
        if (!player.ships) player.ships = [];

        const ship = {
            id: 'ship_' + (Ships._nextId++),
            typeId: used.typeId,
            name: used.name,
            q, r,
            status: 'docked',
            condition: used.condition,
            customizations: [],
            cargo: {},
            crew: 0, // the old crew is long gone — hire sailors at a port
            morale: this._getCrewSettings().startingMorale,
            dockedAt: tile && tile.settlement ? tile.settlement.name : 'Unknown',
            purchaseDay: world ? world.day : 0,
        };
        player.ships.push(ship);

        // (she was one of the port's own hulls: out of its fleet, her record with her)
        const f = this._fleetOf(tile.settlement);
        f.n = Math.max(0, f.n - 1);
        if (used.rec != null && f.hulls[used.rec]) f.hulls.splice(used.rec, 1);

        // A hull bought is capital, not upkeep (systems/ledger.js)
        Ledger.record(player, 'shipsBought', -used.price);

        const st = this.getShipType(used.typeId);
        return {
            success: true,
            shipId: ship.id,
            message: `Purchased ${used.name} (${st ? st.name : 'ship'}) for ${Utils.formatGold(used.price)}g! She has no crew — hire sailors here before you sail.`,
        };
    },

    /* ── Commissioning a new ship ────────────────────────────── */

    commissionShip(player, q, r, typeId, name, customizationIds, world) {
        const st = this.getShipType(typeId);
        if (!st) return { success: false, message: 'Unknown ship type.' };

        const tile = world.getTile(q, r);
        if (!tile || !tile.settlement) return { success: false, message: 'Must be at a settlement.' };
        const fleetFull = this.fleetLimitReason(player);
        if (fleetFull) return { success: false, message: fleetFull };
        // The shipwrights must know how (world/shipcraft.js), or you must
        const craft = this.canBuild(player, world, tile.settlement, st);
        if (!craft.ok) {
            const yards = this.portsThatBuild(player, world, st, q, r, 3);
            const where = yards.length ? ` The nearest yards that can: ${yards.map(y => `${y.name} (${y.dist} leagues)`).join(', ')}.` : '';
            return { success: false, yards, message: `The shipwrights of ${tile.settlement.name} don't know how to build a ${st.name.toLowerCase()}: it needs ${craft.names}.${where}` };
        }

        const baseCost = this._getSettlementBuildCost(st.baseCost, tile.settlement);
        let totalCost = baseCost;

        // Add customization costs
        const validCustoms = [];
        for (const cid of (customizationIds || [])) {
            const c = this.getCustomization(cid);
            if (c && st.customizations && st.customizations.includes(cid)) {
                totalCost += c.cost;
                validCustoms.push(cid);
            }
        }

        if (player.gold < totalCost) {
            return { success: false, message: `Not enough gold. Need ${Utils.formatGold(totalCost)}g.` };
        }

        player.gold -= totalCost;
        // (the shipwrights are paid: the town's purse)
        this._payPort(world, q, r, totalCost);
        if (!player.ships) player.ships = [];

        const ship = {
            id: 'ship_' + (Ships._nextId++),
            typeId,
            name: name || this._generateShipName(),
            q, r,
            status: 'building',
            condition: 100,
            customizations: validCustoms,
            cargo: {},
            crew: 0, // hire sailors at a port before she can sail
            morale: this._getCrewSettings().startingMorale,
            dockedAt: tile.settlement.name,
            buildDaysLeft: st.buildDays,
            purchaseDay: world.day || 0,
        };
        player.ships.push(ship);
        this._applyOwnerPerks(player, validCustoms, 1);

        // A new hull is capital, not upkeep (systems/ledger.js)
        Ledger.record(player, 'shipsBought', -totalCost);

        return {
            success: true,
            message: `Commissioned ${st.icon} ${ship.name} for ${Utils.formatGold(totalCost)}g. Ready in ${st.buildDays} days — hire ${this.getShipEffectiveStats(ship).crewRequired} sailors at a port to crew her.`
        };
    },

    /* ── Selling a ship ──────────────────────────────────────── */

    /** settings.sale with its defaults: { cargoShare } — what a port's buyers pay for a sold ship's hold, as a share of its value there. */
    saleSettings() {
        const S = this._getSettings().sale || {};
        return { cargoShare: Number.isFinite(S.cargoShare) ? Math.max(0, S.cargoShare) : 0.7 };
    },

    /** What the port at `tile` pays a unit for `n` of a good out of a sold ship's hold (the lot's value as it lands in store × cargoShare). */
    _cargoSaleUnit(world, town, tile, item, n) {
        const g = this._getTradeGoods().find(x => x && x.id === item);
        const base = PlayerInventory.goodValue(item) || (g && g.basePrice) || 0;
        const k = Math.max(1, Math.floor(n));
        if (!(base > 0) || !town) return 0;
        return SettlementMarket.lotValue(world, town, tile, item, base, k) / k * this.saleSettings().cargoShare;
    },

    /**
     * What selling a docked ship would do, without doing it:
     *   asked       her price (half her value) — the port's purse pays it
     *   packs       { item: n } of her hold that goes into your packs (you at her quay, `cargo: 'auto'`)
     *   market      { item: { n, gold } } that the port's merchants buy into their stores
     *   stuck       { item: n } nobody can take (the port's purse is spent): the sale waits on it
     *   crewAshore  hands paid off into the port's sailor pool
     *   officersHome  names of officers signed on ashore, who go home
     *   officersAshore names of officers raised from the hands, who go ashore with them
     *   convicts    convicts at her oars
     * `opts.cargo`: 'auto' (packs first, then the port) or 'withShip' (the hold is sold with her, all to the port).
     */
    saleQuote(player, world, shipId, opts = {}) {
        const ship = player ? this.getShipById(player, shipId) : null;
        if (!ship) return null;
        const mode = opts.cargo === 'withShip' ? 'withShip' : 'auto';
        const asked = Math.floor(this.getShipValue(ship) * 0.5);
        const tile = world && typeof world.getTile === 'function' && typeof ship.q === 'number' ? world.getTile(ship.q, ship.r) : null;
        const town = (tile && tile.settlement) || null;
        const purse = town && !town.inKind ? Economy.townPurse(town) : null;
        let left = purse == null ? Infinity : Math.max(0, purse - asked);
        const ashore = !!player && player.q === ship.q && player.r === ship.r && (!player.boardedShip || player.boardedShip === ship.id);
        // (the packs are tried on a copy: nothing moves until the sale is made)
        const sim = ashore && mode === 'auto' ? { ...player, inventory: { ...(player.inventory || {}) } } : null;
        const packs = {}, market = {}, stuck = {};
        let marketGold = 0;
        for (const [item, held] of Object.entries(ship.cargo || {})) {
            let qty = Math.max(0, Number(held) || 0);
            if (!(qty > 0)) continue;
            if (sim) {
                const r = PlayerInventory.addItem(sim, item, qty, { partial: true });
                if (r.success && r.added > 0) { packs[item] = r.added; qty -= r.added; }
            }
            if (!(qty > 0)) continue;
            if (!town) { stuck[item] = qty; continue; }
            const unit = this._cargoSaleUnit(world, town, tile, item, qty);
            const n = unit > 0 && left !== Infinity ? Math.min(qty, Math.floor(left / unit)) : qty;
            const gold = Math.floor(n * unit);
            if (n > 0) { market[item] = { n, gold }; left -= gold; marketGold += gold; }
            if (qty - n > 0) stuck[item] = qty - n;
        }
        const officers = Object.values(ship.officers || {}).filter(Boolean);
        const officersHome = officers.filter(o => o.folk).map(o => o.name);
        const officersAshore = officers.filter(o => !o.folk).map(o => o.name);
        const convicts = Math.max(0, Number(ship.convictOars) || 0);
        const crewAshore = Math.max(0, this.getCrew(ship) - officersHome.length - convicts);
        return { ship, mode, asked, town: town ? town.name || 'the port' : null, ashore, packs, market, marketGold, stuck, crewAshore, officersHome, officersAshore, convicts };
    },

    /** "12 cloth, 3 food" */
    _goodsList(goods) {
        return Object.entries(goods || {}).map(([g, v]) => `${typeof v === 'object' ? v.n : v} ${String(g).replace(/_/g, ' ')}`).join(', ');
    },

    /**
     * Sell a docked ship to her port's buyers. Nothing aboard is lost: her
     * hold goes into your packs if you stand at her quay and it fits, the
     * rest into the port's stores at its price (`opts.cargo: 'withShip'`:
     * all of it to the port); her hands are paid off into the port's pool;
     * officers signed on ashore go home. Without the world (old callers):
     * the old flat price, unbooked.
     */
    sellShip(player, shipId, world = null, opts = {}) {
        const idx = (player.ships || []).findIndex(s => s.id === shipId);
        if (idx === -1) return { success: false, message: 'Ship not found.' };

        const ship = player.ships[idx];
        if (ship.status !== 'docked') {
            return { success: false, message: 'Ship must be docked to sell.' };
        }

        const quote = world ? this.saleQuote(player, world, shipId, opts) : null;
        if (quote && Object.keys(quote.stuck).length) {
            return { success: false, stuck: quote.stuck, message: `${quote.town || 'The port'} cannot take all of her hold (${this._goodsList(quote.stuck)}): its merchants' purse is spent. Unload or sell it first.` };
        }
        const asked = quote ? quote.asked : Math.floor(this.getShipValue(ship) * 0.5);
        // (the port's buyers pay out of its purse, as far as it holds; called without the world: the old flat price, unbooked)
        const salePrice = world ? Math.floor(this._drawPort(world, ship.q, ship.r, asked)) : asked;
        if (world && asked > 0 && salePrice <= 0) return { success: false, message: 'The port has no coin to buy her.' };

        player.gold += salePrice;
        player.ships.splice(idx, 1);
        // Her hold: into your packs, else the port's stores for its coin
        const toPacks = {}, toPort = {};
        let cargoGold = 0;
        if (quote) {
            const tile = world.getTile(ship.q, ship.r);
            const town = tile && tile.settlement;
            for (const [item, held] of Object.entries(ship.cargo || {})) {
                let qty = Math.max(0, Number(held) || 0);
                const want = quote.packs[item] || 0;
                if (want > 0) {
                    const r = PlayerInventory.addItem(player, item, Math.min(want, qty), { partial: true });
                    const got = r.success ? r.added : 0;
                    if (got > 0) {
                        if (ship.lots) TradePolicy.givePlayerLots(player, item, TradePolicy.takeLots(ship.lots, item, got, qty));
                        toPacks[item] = got;
                        qty -= got;
                    }
                }
                if (!(qty > 0) || !town) continue;
                const unit = this._cargoSaleUnit(world, town, tile, item, qty);
                const paid = unit > 0 ? Math.floor(this._drawPort(world, ship.q, ship.r, Math.floor(qty * unit))) : 0;
                GroundGoods._intoTown(town, item, qty);
                player.gold += paid;
                cargoGold += paid;
                toPort[item] = { n: qty, gold: paid };
                if (paid > 0) PriceKnowledge.recordSale(player, town, item, qty, paid, 'portTrade');
            }
        }
        ship.cargo = {};
        // (her crew is turned ashore here; officers signed on ashore go home — systems/shipOfficers.js)
        // (convicts at her oars are marched off to the crown's gang, or let go where no law keeps them — systems/penalLabour.js)
        let home = 0, convicts = null;
        if (world) {
            home = this._officersLeave(world, ship, false);
            this._returnSailors(world, ship.q, ship.r, this.getCrew(ship) - home - Math.max(0, Number(ship.convictOars) || 0));
            convicts = PenalLabour.shipGone(world, player, ship, 'sold');
        }
        // (her new owners are the port's merchants: she joins its fleet)
        if (world) this._hullToPort(world, ship.q, ship.r, ship);
        // Luxury fittings' charisma leaves with the ship
        this._applyOwnerPerks(player, ship.customizations, -1);
        // (never left aboard a ship that is no longer yours)
        if (player.boardedShip === shipId) {
            player.boardedShip = null;
            player.q = ship.q;
            player.r = ship.r;
            player.path = null;
        }

        if (player.financeToday) {
            player.financeToday.income.shipSale = (player.financeToday.income.shipSale || 0) + salePrice;
        }

        const parts = [`Sold ${ship.name} for ${Utils.formatGold(salePrice)}g.`];
        if (Object.keys(toPacks).length) parts.push(`Into your packs: ${this._goodsList(toPacks)}.`);
        if (Object.keys(toPort).length) parts.push(`The port's merchants bought ${this._goodsList(toPort)} for ${Utils.formatGold(cargoGold)}g.`);
        const crewOff = quote ? quote.crewAshore : 0;
        if (crewOff > 0) parts.push(`${crewOff} hand${crewOff === 1 ? '' : 's'} paid off ashore.`);
        if (home > 0) parts.push(`${quote.officersHome.join(', ')} go${home === 1 ? 'es' : ''} home.`);
        if (convicts && convicts.crown) parts.push(`${convicts.crown} convict${convicts.crown === 1 ? '' : 's'} from her oars marched off to the crown's gang.`);
        if (convicts && convicts.freed) parts.push(`${convicts.freed} convict${convicts.freed === 1 ? '' : 's'} from her oars let go, with no law here to hold them.`);
        return { success: true, message: parts.join(' '), salePrice, cargoGold, toPacks, toPort, convicts };
    },

    /**
     * The officers signed on ashore leave a ship that is gone from you: home
     * (alive), or dead at sea (`lost`) — as ShipOfficers._release does. → how many.
     */
    _officersLeave(world, ship, lost = false) {
        let n = 0;
        for (const o of Object.values((ship && ship.officers) || {})) {
            if (!o || !o.folk) continue;
            n++;
            const t = world && typeof world.getTile === 'function' ? world.getTile(o.folk.q, o.folk.r) : null;
            const folk = t && t.settlement && t.settlement.folk;
            const who = folk && Array.isArray(folk.people) ? Townsfolk.get(folk, o.folk.pid) : null;
            if (!who || who.died != null || !(who.away && who.away.far === 'sea')) continue;
            if (lost) Townsfolk._die(folk, who, Number(world.day) || 0, 'lost at sea', world);
            else { who.away = null; delete folk._index; }
        }
        return n;
    },

    /**
     * Your ship broken up where she lay (struck down on the town map: the
     * wreck's pieces float free, world/innerMap/harbour.js scatterWreck), or
     * sunk or taken in a sea fight. She leaves your fleet, her fittings'
     * perks with her. → { success, ship, cargo } — cargo is what was in her
     * hold, to float off in crates. With the world: in a port, her hands
     * swim ashore into its pool and her officers from ashore go home; at
     * sea (`opts.lost`), the officers from ashore are lost with her. You
     * aboard her are set ashore at the nearest port. `opts.takenBy` (a
     * realm's id, or 'rovers'): carried by boarders rather than sunk.
     */
    wreckShip(player, shipId, world = null, opts = {}) {
        const idx = (player && player.ships ? player.ships : []).findIndex(s => s.id === shipId);
        if (idx === -1) return { success: false, message: 'Ship not found.' };
        const ship = player.ships[idx];
        player.ships.splice(idx, 1);
        this._applyOwnerPerks(player, ship.customizations, -1);
        let ashoreAt = null;
        if (world) {
            // (broken up where she lay, her hands swim ashore: into this port's pool, else the nearest port's; lost at sea, they go down with her)
            // (taken by boarders, her officers from ashore are let go home; sunk, they drown)
            const home = this._officersLeave(world, ship, !!opts.lost && opts.takenBy == null);
            const hands = Math.max(0, this.getCrew(ship) - home - Math.max(0, Number(ship.convictOars) || 0));
            if (!opts.lost) this._returnSailors(world, ship.q, ship.r, hands);
            else if (opts.takenBy == null && Number.isFinite(ship.q)) {
                // (sunk: her hold to the bottom, a share of her hands adrift for a passing ship to pick up — systems/seaWrecks.js)
                SeaWrecks.sink(world, ship.q, ship.r, ship.cargo || {});
                ship.cargo = {};
                SeaWrecks.sinkHands(world, ship.q, ship.r, hands, ship.name);
            }
            // (taken, not sunk — `opts.takenBy`: a realm's id, or 'rovers' — her convicts go to the takers' gang, or off the chain with the rovers)
            const taken = opts.takenBy != null;
            PenalLabour.shipGone(world, player, ship, !opts.lost ? 'wrecked' : !taken ? 'lost' : opts.takenBy === 'rovers' ? 'freedAtSea' : 'seized', taken && opts.takenBy !== 'rovers' ? opts.takenBy : null);
        }
        if (player.boardedShip === shipId) {
            player.boardedShip = null;
            ashoreAt = this._setAshore(player, world);
        }
        const cargo = { ...(ship.cargo || {}) };
        return { success: true, ship, cargo, ashoreAt, message: `The ${ship.name} breaks up and is gone.${ashoreAt ? ` You come ashore at ${ashoreAt.name}.` : ''}` };
    },

    /* ── Ports near a place ──────────────────────────────────── */

    /**
     * Ports by distance from (q, r) → [{ name, q, r, dist, settlement }]
     * (nearest first; `filter(settlement, tile)` keeps some; (q, r) itself
     * left out unless `here`).
     */
    portsNear(world, q, r, { limit = 3, filter = null, here = false } = {}) {
        if (!world || typeof world.getSettlementViews !== 'function' || typeof q !== 'number') return [];
        const W = world.width || 0;
        const out = [];
        for (const v of world.getSettlementViews()) {
            if (!v || !Number.isFinite(v.q) || (!here && v.q === q && v.r === r)) continue;
            if (!this.isPortTile(world, v.q, v.r)) continue;
            const t = world.getTile(v.q, v.r);
            const s = t && t.settlement;
            if (!s || (filter && !filter(s, t))) continue;
            const dist = W ? Hex.wrappingDistance(v.q, v.r, q, r, W) : Hex.distance(v.q, v.r, q, r);
            out.push({ name: s.name || 'a port', q: v.q, r: v.r, dist, settlement: s });
        }
        out.sort((a, b) => a.dist - b.dist || String(a.name).localeCompare(String(b.name)));
        return limit > 0 ? out.slice(0, limit) : out;
    },

    /** The nearest ports whose shipwrights can build ship type `st` (Ships.canBuild) → [{ name, q, r, dist }]. */
    portsThatBuild(player, world, st, q, r, limit = 3) {
        if (!st) return [];
        return this.portsNear(world, q, r, { limit, filter: s => this.canBuild(player, world, s, st).ok });
    },

    /**
     * Set the player on dry land after their ship is gone from under them:
     * where they stand if it is land, else the nearest port. → { name, q, r } or null.
     */
    _setAshore(player, world) {
        if (!player || !world || typeof world.getTile !== 'function' || typeof player.q !== 'number') return null;
        const here = world.getTile(player.q, player.r);
        if (here && here.terrain && here.terrain.passable && !this.isWaterTile(here)) return null;
        const port = this.portsNear(world, player.q, player.r, { limit: 1, here: true })[0];
        if (!port) return null;
        player.q = port.q;
        player.r = port.r;
        player.path = null;
        return { name: port.name, q: port.q, r: port.r };
    },

    /** The ship you are aboard is gone (sold, sunk, seized by another hand): off her, and ashore. → the port or null. */
    checkBoarded(player, world = null) {
        if (!player || player.boardedShip == null) return null;
        if (this.getShipById(player, player.boardedShip)) return null;
        player.boardedShip = null;
        return this._setAshore(player, world) || { name: null };
    },

    /* ── Ship value ──────────────────────────────────────────── */

    getShipValue(ship) {
        const st = this.getShipType(ship.typeId);
        const base = st ? st.baseCost : 200;
        const customValue = (ship.customizations || []).reduce((sum, cid) => {
            const c = this.getCustomization(cid);
            return sum + (c ? c.cost : 0);
        }, 0);
        return Math.floor((base + customValue) * (ship.condition / 100));
    },

    /* ── Ship repair ─────────────────────────────────────────── */

    /** The repair bill for `pct` points of hull damage (getRepairCost's rate): what an underwriter pays for it. */
    hullDamageValue(ship, pct) {
        const st = this.getShipType(ship && ship.typeId);
        const per = this._getSettings().repairCostPerPercent || 0.005;
        return Math.max(0, (st ? st.baseCost : 200) * per * Math.max(0, pct || 0));
    },

    /** A hull worn below settings.leakBelow (50%) leaks: storms wash out up to twice the cargo. */
    leakFactor(ship) {
        const below = this._getSettings().leakBelow || 50;
        const cond = typeof (ship && ship.condition) === 'number' ? ship.condition : 100;
        return cond < below ? 1 + (below - cond) / below : 1;
    },

    /** Report a loss at sea to the underwriters (systems/lossBook.js; no RNG, no other effect). */
    _reportSeaLoss(player, world, ship, hullPct, goods, cause) {
        const pos = this._shipPosition(player, ship);
        LossBook.report(player, world, {
            kind: 'marine', cause, ref: ship.id, place: ship.name, q: pos.q, r: pos.r,
            value: this.hullDamageValue(ship, hullPct) + LossBook.saleValue(goods),
        });
    },

    getRepairCost(ship) {
        const st = this.getShipType(ship.typeId);
        const baseCost = st ? st.baseCost : 200;
        const settings = this._getSettings();
        const costPerPercent = settings.repairCostPerPercent || 0.005;
        const damage = 100 - ship.condition;
        return Math.max(5, Math.floor(baseCost * costPerPercent * damage));
    },

    repairShip(player, shipId, world = null) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (ship.condition >= 100) return { success: false, message: 'Ship is in perfect condition.' };
        if (ship.status !== 'docked') return { success: false, message: 'Ship must be docked.' };

        const cost = this.getRepairCost(ship);
        if (player.gold < cost) return { success: false, message: `Need ${Utils.formatGold(cost)}g for repairs.` };

        player.gold -= cost;
        // (the shipwrights' fee: the port's purse)
        if (world) this._payPort(world, ship.q, ship.r, cost);
        ship.condition = 100;

        if (player.financeToday) {
            player.financeToday.expenses.ships = (player.financeToday.expenses.ships || 0) + cost;
        }

        return { success: true, message: `Repaired ${ship.name} for ${Utils.formatGold(cost)}g.` };
    },

    upgradeShip(player, shipId, customizationIds, world = null) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (ship.status !== 'docked') return { success: false, message: 'Ship must be docked for upgrades.' };

        const ids = Array.isArray(customizationIds) ? customizationIds : [customizationIds];
        if (!ids.length) return { success: false, message: 'No upgrades selected.' };

        const quote = this.getShipUpgradeQuote(ship, ids);
        if (!quote.picked.length) return { success: false, message: 'No valid upgrades available.' };

        if (player.gold < quote.totalCost) {
            return { success: false, message: `Not enough gold. Need ${Utils.formatGold(quote.totalCost)}g.` };
        }

        player.gold -= quote.totalCost;
        if (world) this._payPort(world, ship.q, ship.r, quote.totalCost);
        if (!Array.isArray(ship.customizations)) ship.customizations = [];
        for (const c of quote.picked) ship.customizations.push(c.id);
        this._applyOwnerPerks(player, quote.picked.map(c => c.id), 1);

        if (player.financeToday) {
            player.financeToday.expenses.ships = (player.financeToday.expenses.ships || 0) + quote.totalCost;
        }

        const names = quote.picked.map(c => c.name).join(', ');
        return {
            success: true,
            message: `Upgraded ${ship.name} with ${names} for ${Utils.formatGold(quote.totalCost)}g.`,
            totalCost: quote.totalCost,
            upgrades: quote.picked,
        };
    },

    /**
     * Why a docked ship cannot put out today, or null: her harbour is frozen
     * in (world/climate.js icebound — the cold north's winter, longer in a
     * little ice age). `world` null (headless callers): no ice.
     */
    iceSailReason(world, ship) {
        if (!world || !ship || ship.status !== 'docked' || typeof ship.q !== 'number') return null;
        if (!Climate.icebound(world, ship.q, ship.r, world.day)) return null;
        const tile = typeof world.getTile === 'function' ? world.getTile(ship.q, ship.r) : null;
        const port = (tile && tile.settlement && tile.settlement.name) || ship.dockedAt || 'the harbour';
        return `${ship.name} is frozen in at ${port}: the harbour ice will not break until the thaw.`;
    },

    /* ── Moving ships between ports ──────────────────────────── */

    moveShip(player, shipId, destQ, destR, destName, world) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (ship.status !== 'docked') return { success: false, message: 'Ship must be docked to move.' };
        const noCrewMove = this.crewSailReason(ship);
        if (noCrewMove) return { success: false, message: noCrewMove };
        const iceMove = this.iceSailReason(world, ship);
        if (iceMove) return { success: false, message: iceMove };

        const dist = Hex.distance(ship.q, ship.r, destQ, destR);
        const speed = this.getSailingSpeed(player, ship);
        const travelDays = Math.max(1, Math.ceil(dist / speed));

        // (the port she sails from, to put back to if the way is barred: divert)
        ship.lastPort = { q: ship.q, r: ship.r, name: ship.dockedAt || null };
        ship.status = 'moving';
        ship.destQ = destQ;
        ship.destR = destR;
        ship.destinationName = destName;
        ship.travelDaysLeft = travelDays;

        return { success: true, message: `${ship.name} is sailing to ${destName}. ETA: ${travelDays} days.` };
    },

    /** Is this ship under way held off a harbour frozen in (processDaily sets ship.iceHeld)? */
    isIceHeld(world, ship) {
        if (!ship || ship.status !== 'moving') return false;
        if (ship.iceHeld) return true;
        return !!world && typeof ship.destQ === 'number' && (ship.travelDaysLeft || 1) <= 1 && Climate.icebound(world, ship.destQ, ship.destR, world.day);
    },

    /** The port she last sailed from (ship.lastPort; older ships: where she lay, ship.q/r and dockedAt). */
    lastPortOf(ship) {
        if (!ship) return null;
        if (ship.lastPort && typeof ship.lastPort.q === 'number') return ship.lastPort;
        return typeof ship.q === 'number' ? { q: ship.q, r: ship.r, name: ship.dockedAt || null } : null;
    },

    /**
     * Where an ice-held ship may turn to instead: she stands off her frozen
     * destination, and sails from there. → { from, ports: [{ name, q, r,
     * dist, days }] (the nearest open harbours), back: { name, q, r, dist,
     * days, frozen } (her last port) } or null when she is not held.
     */
    divertOptions(player, world, shipId, limit = 4) {
        const ship = this.getShipById(player, shipId);
        if (!ship || !world || !this.isIceHeld(world, ship)) return null;
        const from = { q: ship.destQ, r: ship.destR, name: ship.destinationName || 'the port' };
        const speed = this.getSailingSpeed(player, ship);
        const days = (d) => Math.max(1, Math.ceil(d / speed));
        const W = world.width || 0;
        const ports = this.portsNear(world, from.q, from.r, { limit, filter: (s, t) => !Climate.icebound(world, t.q, t.r, world.day) })
            .map(p => ({ name: p.name, q: p.q, r: p.r, dist: p.dist, days: days(p.dist) }));
        const lp = this.lastPortOf(ship);
        let back = null;
        if (lp && (lp.q !== from.q || lp.r !== from.r)) {
            const t = world.getTile(lp.q, lp.r);
            const dist = W ? Hex.wrappingDistance(lp.q, lp.r, from.q, from.r, W) : Hex.distance(lp.q, lp.r, from.q, from.r);
            back = { name: lp.name || (t && t.settlement && t.settlement.name) || 'her last port', q: lp.q, r: lp.r, dist, days: days(dist), frozen: Climate.icebound(world, lp.q, lp.r, world.day) };
        }
        return { from, ports, back };
    },

    /**
     * A ship held off an icebound harbour changes course for (q, r): she
     * sails from where she stands off the ice (the old destination's hex),
     * her days reckoned afresh at her speed. Only a ship under way and held
     * by the ice may be diverted (a docked ship is sent with moveShip).
     */
    divert(player, shipId, q, r, name, world) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        if (!world) return { success: false, message: 'No word can reach her.' };
        if (!this.isIceHeld(world, ship)) return { success: false, message: `${ship.name} is not held by the ice: she keeps her course.` };
        if (typeof q !== 'number' || typeof r !== 'number') return { success: false, message: 'No such port.' };
        const fromQ = ship.destQ, fromR = ship.destR;
        if (q === fromQ && r === fromR) return { success: false, message: `${ship.name} is already standing off ${ship.destinationName || 'that port'}.` };
        if (!this.hasDock(world, q, r)) return { success: false, message: 'She can only make for a harbour.' };
        const t = world.getTile(q, r);
        const destName = name || (t && t.settlement && t.settlement.name) || 'port';
        if (Climate.icebound(world, q, r, world.day)) return { success: false, message: `${destName} is frozen in too.` };
        const W = world.width || 0;
        const dist = W ? Hex.wrappingDistance(fromQ, fromR, q, r, W) : Hex.distance(fromQ, fromR, q, r);
        const travelDays = Math.max(1, Math.ceil(dist / this.getSailingSpeed(player, ship)));
        // (she stands off the ice where her old course ended)
        if (!ship.lastPort) ship.lastPort = this.lastPortOf(ship);
        ship.q = fromQ;
        ship.r = fromR;
        ship.dockedAt = null;
        ship.destQ = q;
        ship.destR = r;
        ship.destinationName = destName;
        ship.travelDaysLeft = travelDays;
        delete ship.iceHeld;
        return { success: true, travelDays, message: `${ship.name} bears away from the ice for ${destName}. ETA: ${travelDays} day${travelDays === 1 ? '' : 's'}.` };
    },

    /** An ice-held ship puts back to the port she sailed from (divert to ship.lastPort). */
    putBack(player, shipId, world) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };
        const lp = this.lastPortOf(ship);
        if (!lp) return { success: false, message: `${ship.name} has no port to put back to.` };
        return this.divert(player, shipId, lp.q, lp.r, lp.name, world);
    },

    /* ── Player sails on their ship ──────────────────────────── */

    /**
     * Set out with the player aboard for a port. The voyage takes real days
     * (systems/shipVoyages.js): each day's tick moves the ship along a sea
     * route, feeds the crew and may bring an event at sea.
     */
    sailPlayerTo(player, shipId, destQ, destR, destName, world) {
        return this.startVoyage(player, world, shipId, destQ, destR, destName);
    },

    /* ── Landing ashore / ports ──────────────────────────────── */

    /** Terrain ids a ship can float on (beach is land you can wade onto). */
    WATER_TERRAINS: ['ocean', 'deep_ocean', 'coast', 'lake', 'sea'],

    /** Cargo units a ship's boat can ferry per day where there is no port. */
    LANDING_BOAT_CAPACITY: 5,

    isWaterTile(tile) {
        return !!(tile && tile.terrain && this.WATER_TERRAINS.includes(tile.terrain.id));
    },

    /** A port is a settlement on the water — the only place cargo unloads freely. */
    isPortTile(world, q, r) {
        const tile = world.getTile(q, r);
        if (!tile || !tile.settlement) return false;
        return Hex.neighbors(q, r).some(n => this.isWaterTile(world.getTile(n.q, n.r)));
    },

    /**
     * Somewhere ships can berth and cargo moves freely: a port, or a
     * finished jetty the player has built on open coast. Unlike a port, a
     * jetty has no market.
     */
    hasDock(world, q, r) {
        if (this.isPortTile(world, q, r)) return !this.awaitsQuay(world.getTile(q, r));
        const tile = world.getTile(q, r);
        return Infrastructure.hasDock(tile) && Hex.neighbors(q, r).some(n => this.isWaterTile(world.getTile(n.q, n.r)));
    },

    /**
     * A colony founded from a landing party (systems/landings.js) has no
     * quay yet: ships berth there only by boat until a jetty is built on its
     * hex or a harbour (systems/holdings.js) is finished.
     */
    awaitsQuay(tile) {
        const s = tile && tile.settlement;
        if (!s || !s.colony || !s.colony.landfall) return false;
        if (Infrastructure.hasDock(tile)) return false;
        return !(s.holding && s.holding.built && s.holding.built.harbour);
    },

    /** Walkable land hexes next to (q, r) that the ship's boat can row to. */
    getRowAshoreTargets(world, q, r) {
        return Hex.neighbors(q, r)
            .map(n => world.getTile(n.q, n.r))
            .filter(t => t && t.terrain && t.terrain.passable && !this.isWaterTile(t));
    },

    /** Ships anchored offshore on, or next to, hex (q, r). */
    getAnchoredShipsNear(player, q, r) {
        return (player.ships || []).filter(s => s.status === 'anchored' && Hex.distance(s.q, s.r, q, r) <= 1);
    },

    /** Total units currently in the ship's hold. */
    getCargoUsed(ship) {
        return Object.values(ship.cargo || {}).reduce((s, n) => s + n, 0);
    },

    /** Free space left in the ship's hold. */
    getCargoFree(ship) {
        return Math.max(0, this.getShipEffectiveStats(ship).cargoCapacity - this.getCargoUsed(ship));
    },

    /**
     * Units the ship's boat can still ferry today between the hold and
     * shore at (q, r). Unlimited at a port or jetty; elsewhere the boat
     * moves LANDING_BOAT_CAPACITY units per ship per day, in either direction.
     */
    getFerryAllowance(ship, world, q, r) {
        if (this.hasDock(world, q, r)) return Infinity;
        const used = ship.ferryDay === (world.day || 0) ? (ship.ferryUnits || 0) : 0;
        return Math.max(0, this.LANDING_BOAT_CAPACITY - used);
    },

    /** Record boat trips against today's ferry allowance. */
    _useFerry(ship, world, units) {
        const day = world.day || 0;
        if (ship.ferryDay !== day) {
            ship.ferryDay = day;
            ship.ferryUnits = 0;
        }
        ship.ferryUnits += units;
    },

    /**
     * Ships whose hold the player can reach from where they stand: docked on
     * the player's hex, or anchored next to it while the player is ashore.
     * Never while aboard — goods only cross between hold and shore by dock
     * or boat, which is what keeps the boat-load limit meaningful.
     */
    getShipsWithHoldAccess(player) {
        if (player.boardedShip) return [];
        return (player.ships || []).filter(s =>
            (s.status === 'docked' && s.q === player.q && s.r === player.r) ||
            (s.status === 'anchored' && Hex.distance(s.q, s.r, player.q, player.r) <= 1));
    },

    /**
     * Load `qty` of an inventory item into a ship the player has hold access
     * to, limited by free hold space and (off-port) the day's boat allowance.
     */
    loadCargo(player, world, shipId, itemId, qty) {
        const ship = this.getShipsWithHoldAccess(player).find(s => s.id === shipId);
        if (!ship) return { success: false, message: "You cannot reach that ship's hold from here." };
        const have = (player.inventory && player.inventory[itemId]) || 0;
        const allowance = this.getFerryAllowance(ship, world, player.q, player.r);
        const n = Math.min(qty, have, this.getCargoFree(ship), allowance);
        if (n <= 0) {
            const why = have <= 0 ? 'You have none of that.'
                : this.getCargoFree(ship) <= 0 ? 'The hold is full.'
                    : 'The boat has made all its trips today — a port or jetty has no such limit.';
            return { success: false, message: why };
        }
        // The goods' bookings by realm go aboard with them (systems/tradePolicy.js)
        if (!ship.lots) ship.lots = {};
        TradePolicy.addLots(ship.lots, itemId, TradePolicy.takePlayerLots(player, itemId, n));
        player.inventory[itemId] = have - n;
        if (player.inventory[itemId] <= 0) delete player.inventory[itemId];
        if (!ship.cargo) ship.cargo = {};
        ship.cargo[itemId] = (ship.cargo[itemId] || 0) + n;
        if (allowance !== Infinity) this._useFerry(ship, world, n);
        return { success: true, ship, loaded: n };
    },

    /**
     * Unload cargo from a ship the player has hold access to into their
     * inventory — `itemId` alone, or the whole hold when omitted — limited
     * off-port by the day's boat allowance.
     */
    unloadToPlayer(player, world, shipId, itemId = null, qty = Infinity) {
        const ship = this.getShipsWithHoldAccess(player).find(s => s.id === shipId);
        if (!ship) return { success: false, message: "You cannot reach that ship's hold from here." };
        const allowance = this.getFerryAllowance(ship, world, player.q, player.r);
        if (allowance <= 0) {
            return { success: false, message: 'The boat has made all its trips today — a port or jetty has no such limit.' };
        }
        const cargo = this.unloadCargo(ship, player, Math.min(qty, allowance), itemId);
        if (allowance !== Infinity) this._useFerry(ship, world, cargo.total);
        return { success: true, ship, cargo };
    },

    /**
     * Move up to maxUnits of cargo (optionally one item only) from the ship's
     * hold into the player's inventory. Returns what moved and how much is
     * left aboard.
     */
    unloadCargo(ship, player, maxUnits = Infinity, itemId = null) {
        const moved = {};
        const leftAboard = {};
        let budget = maxUnits;
        let total = 0;
        if (!player.inventory) player.inventory = {};
        for (const [item, qty] of Object.entries(ship.cargo || {})) {
            if (budget <= 0) break;
            if (itemId && item !== itemId) continue;
            const take = Math.min(qty, budget);
            if (take <= 0) continue;
            // A new kind of good needs a free slot in the packs; otherwise it stays aboard
            if (!PlayerInventory.addItem(player, item, take).success) { leftAboard[item] = qty; continue; }
            if (ship.lots) TradePolicy.givePlayerLots(player, item, TradePolicy.takeLots(ship.lots, item, take, qty));
            ship.cargo[item] = qty - take;
            if (ship.cargo[item] <= 0) delete ship.cargo[item];
            moved[item] = take;
            budget -= take;
            total += take;
        }
        return { moved, total, remaining: this.getCargoUsed(ship), leftAboard, packsFull: Object.keys(leftAboard).length > 0 };
    },

    /**
     * Leave the boarded ship where the player is standing (a beach or a
     * port). Ports unload the whole hold; anywhere else only a boat-load.
     */
    disembark(player, world) {
        const ship = this.getShipById(player, player.boardedShip);
        if (!ship) return { success: false, message: 'Ship not found.' };
        const tile = world.getTile(player.q, player.r);
        if (!tile || !tile.terrain.passable) {
            return { success: false, message: 'You must be on land or a beach to disembark.' };
        }
        const isPort = this.hasDock(world, player.q, player.r);
        if (ship.voyage) this._endVoyage(ship, world, 'Went ashore before the voyage was done.');
        player.boardedShip = null;
        ship.status = 'docked';
        ship.q = player.q;
        ship.r = player.r;
        ship.dockedAt = !isPort ? null : tile.settlement ? tile.settlement.name : 'Jetty';
        const cargo = this._landCargo(ship, player, world, player.q, player.r);
        return { success: true, ship, isPort, cargo };
    },

    /**
     * Row the ship's boat from the boarded ship onto an adjacent land hex.
     * The ship drops anchor where it is and waits offshore; without a port
     * only a boat-load of cargo comes ashore.
     */
    rowAshore(player, world, destQ, destR) {
        const ship = this.getShipById(player, player.boardedShip);
        if (!ship) return { success: false, message: 'You are not aboard a ship.' };
        const dest = world.getTile(destQ, destR);
        const isTarget = !!dest && this.getRowAshoreTargets(world, player.q, player.r)
            .some(t => t.q === dest.q && t.r === dest.r);
        if (!isTarget) return { success: false, message: 'You can only row to walkable land next to your ship.' };

        if (ship.voyage) this._endVoyage(ship, world, 'Rowed ashore before the voyage was done.');
        ship.status = 'anchored';
        ship.q = player.q;
        ship.r = player.r;
        ship.dockedAt = null;
        player.boardedShip = null;
        player.q = dest.q;
        player.r = dest.r;
        player.path = null;

        const isPort = this.hasDock(world, dest.q, dest.r);
        const cargo = this._landCargo(ship, player, world, dest.q, dest.r);
        return { success: true, ship, isPort, cargo };
    },

    /** Bring cargo ashore on landing, within the day's boat allowance. */
    _landCargo(ship, player, world, q, r) {
        const allowance = this.getFerryAllowance(ship, world, q, r);
        const cargo = this.unloadCargo(ship, player, allowance);
        if (allowance !== Infinity) this._useFerry(ship, world, cargo.total);
        return cargo;
    },

    /** Row back out to an anchored ship next to the player and board it. */
    rowToShip(player, shipId) {
        const ship = this.getShipById(player, shipId);
        if (!ship || ship.status !== 'anchored') return { success: false, message: 'No anchored ship there.' };
        if (Hex.distance(ship.q, ship.r, player.q, player.r) > 1) {
            return { success: false, message: 'Your ship is too far offshore.' };
        }
        player.q = ship.q;
        player.r = ship.r;
        player.path = null;
        player.boardedShip = ship.id;
        ship.status = 'at_sea';
        return { success: true, ship };
    },

    /* ── Sea activities ──────────────────────────────────────── */

    exploreOcean(player, shipId, world) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };

        const st = this.getShipType(ship.typeId);
        const events = this._getExplorationEvents();
        if (events.length === 0) {
            return { success: true, icon: '🌊', title: 'Calm seas. Nothing of note found.', type: 'info' };
        }

        // Pick event by weighted chance
        const roll = Utils.random();
        let cumulative = 0;
        let event = null;
        for (const e of events) {
            cumulative += e.chance;
            if (roll < cumulative) { event = e; break; }
        }
        if (!event) {
            // Default calm event
            return { success: true, icon: '🌊', title: 'You sail the open waters but find nothing interesting.', type: 'info' };
        }

        let resultText = event.description;
        let resultType = 'info';

        // A pirate ambush is a real band at sea nearby (systems/roverBands.js): a
        // captain sailing from a haven near here, else the nameless rovers;
        // no rovers who can put to sea, no ambush. They fight with the men they
        // have; beaten, their dead come out of the band and their strongbox out
        // of its takings — no gold from nowhere.
        let rovers = null;
        if (event.id === 'pirate_ambush' && world) {
            const sea = player.seaRoving || null;
            const cfg = (DataLoader._gamedata && DataLoader._gamedata.pirates && DataLoader._gamedata.pirates.config) || {};
            rovers = sea ? RoverBands.nearSea(world, sea, Number.isFinite(ship.q) ? ship.q : player.q, Number.isFinite(ship.r) ? ship.r : player.r, Number(cfg.captainMeetRadius) || 40) : null;
            if (!rovers) {
                ship.condition = Math.max(5, ship.condition - 1);
                return { success: true, icon: '🌊', title: 'You sail the open waters but find nothing interesting.', type: 'info' };
            }
        }

        // Handle danger events
        if (event.danger) {
            if (event.danger.combatStrength) {
                let enemyStr = Array.isArray(event.danger.combatStrength)
                    ? event.danger.combatStrength[0] + Math.floor(Utils.random() * (event.danger.combatStrength[1] - event.danger.combatStrength[0]))
                    : event.danger.combatStrength;
                if (rovers) {
                    enemyStr = Math.max(1, Math.min(enemyStr, RoverBands.strengthOf(player.seaRoving, rovers.band)));
                    const who = rovers.cap ? `${rovers.cap.name}${rovers.cap.shipName ? ` in the ${rovers.cap.shipName}` : ''}` : 'Nameless rovers';
                    resultText = `${event.description} ${who} — ${rovers.band.crew} men.`;
                }
                const shipStr = this._getShipCombatStrength(ship, player);

                const won = shipStr * (0.8 + Utils.random() * 0.4) > enemyStr * (0.8 + Utils.random() * 0.4);
                const crewToll = this._crewAfterBattle(ship, won);
                if (won) {
                    resultText += ' You fought and won!' + crewToll.text;
                    resultType = 'success';
                    Quests.track(player, 'battles_won');
                    Traits.recordDeed(player, 'seafaring', 2);
                    if (event.id === 'sea_monster') Quests.track(player, 'special_creatures_defeated');
                    if (event.id === 'pirate_ambush') {
                        Quests.track(player, 'raiders_defeated');
                        Quests.track(player, 'pirates_defeated');
                    }
                    // Give rewards
                    if (rovers) {
                        // (their dead out of the band; their strongbox out of its takings, as far as they hold)
                        const dead = RoverBands.casualties(rovers.band);
                        const R = event.reward || {};
                        const want = Array.isArray(R.gold) ? R.gold[0] + Math.floor(Utils.random() * (R.gold[1] - R.gold[0])) : Number(R.gold) || 0;
                        const got = RoverBands.takeLoot(rovers.band, want);
                        player.gold += got;
                        if (got > 0) Ledger.record(player, 'plunder', got);
                        this._applyReward(player, { ...R, gold: 0 }, ship, world);
                        resultText += ` ${dead} of them dead.` + (got > 0 ? ` ${Utils.formatGold(got)}g in their strongbox.` : ' Their strongbox was empty.');
                    } else if (event.reward) this._applyReward(player, event.reward, ship, world);
                } else {
                    resultText += ' You were overwhelmed!' + crewToll.text;
                    resultType = 'error';
                    const dmg = event.danger.damage
                        ? (Array.isArray(event.danger.damage)
                            ? event.danger.damage[0] + Math.floor(Utils.random() * (event.danger.damage[1] - event.danger.damage[0]))
                            : event.danger.damage)
                        : 10;
                    ship.condition = Math.max(5, ship.condition - this.mitigateHullDamage(ship, dmg));
                    player.health = Math.max(1, player.health - Math.floor(dmg / 2));
                    const wound = Ailments.maybeWound(player, world, 'sea_battle');
                    if (wound) resultText += ` ${wound.icon} You took ${wound.name.toLowerCase()} in the fighting.`;
                }
            } else if (event.danger.damage) {
                const dmg = Array.isArray(event.danger.damage)
                    ? event.danger.damage[0] + Math.floor(Utils.random() * (event.danger.damage[1] - event.danger.damage[0]))
                    : event.danger.damage;
                const hullDmg = this.mitigateHullDamage(ship, dmg);
                ship.condition = Math.max(5, ship.condition - hullDmg);
                resultType = 'warning';
                resultText += ` Ship took ${hullDmg}% damage.`;
            }
        } else if (event.reward) {
            this._applyReward(player, event.reward, ship, world);
            resultType = 'success';
        }

        // Slight condition wear from exploration
        ship.condition = Math.max(5, ship.condition - 1);

        return { success: true, icon: event.icon, title: resultText, type: resultType };
    },

    huntPirates(player, shipId, world) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };

        const data = (typeof DataLoader !== 'undefined' && DataLoader.ships) ? DataLoader.ships : {};
        const pirateStr = data.pirateStrength || { min: 8, max: 30 };
        const rolledStrength = pirateStr.min + Math.floor(Utils.random() * (pirateStr.max - pirateStr.min));
        const shipStr = this._getShipCombatStrength(ship, player);
        const fx = this.getShipEffectiveStats(ship).effects;

        // 50% chance to find pirates (lookouts and charts find them sooner)
        if (Utils.random() < Math.max(0.2, 0.5 - 0.05 * (fx.explorationBonus || 0))) {
            ship.condition = Math.max(5, ship.condition - 1);
            return {
                success: true,
                icon: '🌊',
                title: 'You patrol the waters but find no pirates today.',
                type: 'info'
            };
        }

        // (with the world, the pirates met are the nameless rovers of the lanes, as many as they are — systems/roverBands.js)
        const band = world && player.seaRoving ? RoverBands.nameless(player.seaRoving) : null;
        const most = band ? RoverBands.namelessStrength(player.seaRoving) : 0;
        if (world && !(most > 0)) {
            ship.condition = Math.max(5, ship.condition - 1);
            return { success: true, icon: '🌊', title: 'You patrol the waters but find no pirates today.', type: 'info' };
        }
        const enemyStrength = world ? Math.max(1, Math.min(most, rolledStrength)) : rolledStrength;

        const playerPower = shipStr * (0.8 + Utils.random() * 0.4);
        // Tougher / softer foes (core/difficulty.js enemyStrength): exactly 1 on Normal
        const enemyPower = enemyStrength * Difficulty.mult(player, 'enemyStrength') * (0.8 + Utils.random() * 0.4);

        const crewToll = this._crewAfterBattle(ship, playerPower > enemyPower);
        if (playerPower > enemyPower) {
            Quests.track(player, 'battles_won');
            Quests.track(player, 'raiders_defeated');
            Quests.track(player, 'pirates_defeated');
            // (the bounty is the nearest port's, out of its purse as far as it holds)
            const loot = Math.floor(this._drawPort(world, ship.q, ship.r, enemyStrength * (2 + Math.floor(Utils.random() * 4))));
            player.gold += loot;
            player.karma = (player.karma || 0) + 2;
            player.renown = (player.renown || 0) + 3;
            ship.condition = Math.max(5, ship.condition - this.mitigateHullDamage(ship, Math.floor(Utils.random() * 5 + 2)));

            // (their dead, out of the band)
            if (band) RoverBands.casualties(band);
            // Boarding planks: board the beaten pirate and sell her as a prize
            let prize = 0;
            if (fx.captureBonus > 0 && Utils.random() < fx.captureBonus && (!band || band.ships >= 1)) {
                // (the band's hull, sold to the nearest port's buyers out of its purse: she joins its fleet)
                if (band) { RoverBands.loseShip(band); this._hullToPort(world, ship.q, ship.r, { typeId: 'sloop', name: null }); }
                prize = Math.floor(this._drawPort(world, ship.q, ship.r, enemyStrength * 15));
                player.gold += prize;
            }

            if (player.financeToday) {
                player.financeToday.income.pirateBounty = (player.financeToday.income.pirateBounty || 0) + loot + prize;
            }

            return {
                success: true,
                icon: '⚔️',
                title: `Victory! Defeated pirates (str ${enemyStrength}) and claimed ${Utils.formatGold(loot)}g bounty! +3 renown, +2 karma.` +
                    (prize ? ` Your boarders seized their ship — sold as a prize for ${Utils.formatGold(prize)}g!` : '') + crewToll.text,
                type: 'success',
                prize,
            };
        } else {
            const dmg = this.mitigateHullDamage(ship, 5 + Math.floor(Utils.random() * 15));
            ship.condition = Math.max(5, ship.condition - dmg);
            player.health = Math.max(1, player.health - Math.floor(dmg / 2));
            const wound = Ailments.maybeWound(player, world, 'sea_battle');
            return {
                success: true,
                icon: '💀',
                title: `Defeated! The pirates were too strong (str ${enemyStrength}). Ship took ${dmg}% damage.${crewToll.text}` +
                    (wound ? ` ${wound.icon} You took ${wound.name.toLowerCase()} in the fighting.` : ''),
                type: 'error'
            };
        }
    },

    commitPiracy(player, shipId, world) {
        const ship = this.getShipById(player, shipId);
        if (!ship) return { success: false, message: 'Ship not found.' };

        const data = (typeof DataLoader !== 'undefined' && DataLoader.ships) ? DataLoader.ships : {};
        const karmaLoss = data.piracyKarmaLoss || 5;
        const renownLoss = data.piracyRenownLoss || 2;
        const goldRange = data.piracyGoldRange || [50, 300];

        const fx = this.getShipEffectiveStats(ship).effects;

        // 60% chance to find a target (better with lookouts and charts)
        if (Utils.random() < Math.max(0.15, 0.4 - 0.05 * (fx.explorationBonus || 0))) {
            ship.condition = Math.max(5, ship.condition - 1);
            return {
                success: true,
                icon: '🌊',
                title: 'You lurk the shipping lanes but no prey appears.',
                type: 'info'
            };
        }

        // Target merchant ship strength
        const targetStr = 3 + Math.floor(Utils.random() * 12);
        const shipStr = this._getShipCombatStrength(ship, player);
        const playerPower = shipStr * (0.8 + Utils.random() * 0.4);
        const targetPower = targetStr * (0.8 + Utils.random() * 0.4);

        const crewToll = this._crewAfterBattle(ship, playerPower > targetPower);
        if (playerPower > targetPower) {
            // Boarding planks strip the prize more thoroughly
            const want = Math.floor((goldRange[0] + Math.floor(Utils.random() * (goldRange[1] - goldRange[0]))) * (1 + (fx.captureBonus || 0)));
            // (a merchantman's strongbox is its home port's coin: out of the nearest town's purse, as far as it holds)
            const loot = world ? Math.floor(Economy.drawNearest(world, player.q, player.r, want)) : want;
            player.gold += loot;
            player.karma = (player.karma || 0) - karmaLoss;
            player.renown = Math.max(0, (player.renown || 0) - renownLoss);
            Quests.track(player, 'piracy_committed'); // travelling companions take note
            ship.condition = Math.max(5, ship.condition - this.mitigateHullDamage(ship, Math.floor(Utils.random() * 3 + 1)));

            // Reputation loss with all kingdoms — a conspicuous ship (Crow's
            // Nest, stealth -1) is recognised more; a stealthy one less
            const repLoss = Math.max(1, 3 - (fx.stealthBonus || 0));
            for (const kId of Object.keys(player.reputation || {})) {
                player.reputation[kId] = (player.reputation[kId] || 0) - repLoss;
            }
            // The realm whose waters these were remembers: underworld heat
            Underworld.recordPiracy(player, world, typeof ship.q === 'number' ? ship.q : player.q, typeof ship.r === 'number' ? ship.r : player.r);

            if (player.financeToday) {
                player.financeToday.income.piracy = (player.financeToday.income.piracy || 0) + loot;
            }

            return {
                success: true,
                icon: '🏴‍☠️',
                title: `Plundered a merchant vessel for ${Utils.formatGold(loot)}g! -${karmaLoss} karma, -${renownLoss} renown. Your reputation suffers.${crewToll.text}`,
                type: 'warning'
            };
        } else {
            const dmg = this.mitigateHullDamage(ship, 5 + Math.floor(Utils.random() * 10));
            ship.condition = Math.max(5, ship.condition - dmg);
            player.karma = (player.karma || 0) - Math.floor(karmaLoss / 2);
            return {
                success: true,
                icon: '💀',
                title: `The merchant fought back hard! Failed to board. Ship took ${dmg}% damage.${crewToll.text}`,
                type: 'error'
            };
        }
    },

    /* ── Port markets ────────────────────────────────────────── */

    /** Days a port's prices hold before they drift. */
    PORT_PRICE_PERIOD: 7,

    /**
     * Deterministic 32-bit hash of integers — port prices must be stable for
     * a given port/good/week without drawing from the game RNG.
     */
    _hash(...nums) {
        let h = 2166136261;
        for (const n of nums) {
            h ^= (n | 0);
            h = Math.imul(h, 16777619);
            h ^= h >>> 13;
        }
        return h >>> 0;
    },

    /** A player holding with a finished Harbour at (q, r). */
    _harbourAt(world, q, r) {
        const tile = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const fx = tile && tile.settlement && tile.settlement.holding && tile.settlement.holding.fx;
        return !!(fx && fx.port > 0);
    },

    /** Port-price bonus of a player holding's Harbour at (q, r) (settlement.holding.fx). */
    _harbourBonus(world, q, r) {
        const tile = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const fx = tile && tile.settlement && tile.settlement.holding && tile.settlement.holding.fx;
        return fx && fx.port > 0 ? (fx.portPrices || 0) : 0;
    },

    /**
     * What a port trades in. Each port is an exporter (cheap to buy, pays
     * little), importer (pays well, sells none) or local market for each
     * good; roles are fixed per port, prices drift every PORT_PRICE_PERIOD
     * days. Buy low at an exporter, sail, sell high at an importer.
     * @returns {Array<{id, name, icon, role, buy: number|null, sell: number}>}
     */
    /** Port price multiples of the land base price (data/ships.json → settings.portPrices). */
    _getPortPriceSettings() {
        return {
            export: [0.7, 0.9],
            exportResale: 0.75,
            local: [0.9, 1.1],
            localMarkup: 1.1,
            localResale: 0.85,
            import: [1.15, 1.5],
            ...(this._getSettings().portPrices || {}),
        };
    },

    /**
     * A sea good's land base price (data/playerEconomy.json GOODS), so ports
     * and the land economy share one scale; the trade good's own basePrice
     * is the fallback for goods the land economy doesn't know.
     */
    tradeGoodBasePrice(good) {
        const land = PlayerInventory.goodValue(good.id);
        return land > 0 ? land : (good.basePrice || 10);
    },

    getPortMarket(world, q, r) {
        const period = Math.floor((world.day || 0) / this.PORT_PRICE_PERIOD);
        const lerp = ([lo, hi], t) => lo + (hi - lo) * t;
        const P = this._getPortPriceSettings();
        // An enemy fleet off the harbour: prices suffer, or the port is shut
        const blockade = this.getPortBlockade(world, q, r);
        if (blockade && blockade.closed) return [];
        const tile = typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        // The season moves sea goods as it moves land goods (fixed for the price period)
        const seasonDay = Number.isFinite(world.day) ? period * this.PORT_PRICE_PERIOD : null;
        const town = tile && tile.settlement;
        const market = this._getTradeGoods().filter(g => g.id).map((g, i) => {
            let roleRoll = this._hash(q, r, i) % 3;
            // The town's own stores (world/settlementMarket.js): a glut ships
            // out, a dearth is bought in — and prices follow the same stock
            const kept = town && town.market && SettlementMarket.tracks(g.id);
            const scarcity = kept ? SettlementMarket.scarcity(town, g.id) : 1;
            if (kept && scarcity <= 0.8) roleRoll = 0;
            else if (kept && scarcity >= 1.4) roleRoll = 1;
            // A town whose own market stocks the good doesn't import it
            if (roleRoll === 1 && tile && Economy.marketAsk(world, tile, g.id) != null) roleRoll = 2;
            const t = (this._hash(q, r, i, period) % 1000) / 1000;
            const basePrice = kept
                ? SettlementMarket.value(world, town, tile, g.id, this.tradeGoodBasePrice(g))
                : this.tradeGoodBasePrice(g) * Seasons.priceMultiplier(g.id, seasonDay)
                    * SettlementMarket.fashionFactor(town, g.id); // the fashion at court (world/fashions.js)
            const base = { id: g.id, name: g.name, icon: g.icon || '📦', basePrice: Math.round(basePrice) };
            if (roleRoll === 0) {
                const buy = Math.max(2, Math.round(basePrice * lerp(P.export, t)));
                return { ...base, role: 'export', buy, sell: Math.max(1, Math.min(buy - 1, Math.round(buy * P.exportResale))) };
            }
            if (roleRoll === 1) {
                return { ...base, role: 'import', buy: null, sell: Math.max(1, Math.round(basePrice * lerp(P.import, t))) };
            }
            // Local market: about the base price, with a spread
            // (a port always charges more than it pays, so there's no same-port loop)
            const mid = basePrice * lerp(P.local, t);
            const buy = Math.max(2, Math.ceil(mid * P.localMarkup));
            return { ...base, role: 'local', buy, sell: Math.max(1, Math.min(buy - 1, Math.floor(mid * P.localResale))) };
        });
        // Your own Harbour (systems/holdings.js) gives you better terms here
        const harbour = this._harbourBonus(world, q, r);
        if (harbour > 0) {
            for (const e of market) {
                if (e.buy !== null) e.buy = Math.max(2, Math.round(e.buy * (1 - harbour)));
                e.sell = Math.max(1, Math.round(e.sell * (1 + harbour)));
                if (e.buy !== null) e.sell = Math.min(e.sell, e.buy - 1);
            }
        }
        if (!blockade) return market;
        const B = KingdomNavy.CONFIG.blockade;
        return market.map(e => {
            const buy = e.buy === null ? null : Math.max(2, Math.ceil(e.buy * B.marketBuy));
            const sell = Math.max(1, Math.floor(e.sell * B.marketSell));
            return { ...e, buy, sell: buy === null ? sell : Math.min(sell, buy - 1), blockaded: true };
        });
    },

    /**
     * The blockade over this port, if its realm's harbours are held by an
     * enemy fleet: { kingdom, blockaders, closed } or null.
     */
    getPortBlockade(world, q, r) {
        if (!world || typeof world.getTile !== 'function' || typeof world.getKingdom !== 'function') return null;
        return KingdomNavy.portBlockade(world, q, r);
    },

    _closedPortMessage(world, q, r, player = null) {
        const b = this.getPortBlockade(world, q, r);
        if (!b || !b.closed) return null;
        // A ship that ran the blockade in trades here a while (systems/blockadeRunning.js)
        if (this._blockadeRunnerAt(player, world, q, r)) return null;
        return `The harbour is closed: ${b.blockaders.map(k => k.name).join(' and ')} blockades the ports of ${Names.realm(b.kingdom.name)}.`;
    },

    /** Did the player run the blockade into the port at (q, r) lately (player.blockadeRun)? */
    _blockadeRunnerAt(player, world, q, r) {
        const b = player && player.blockadeRun;
        return !!(b && b.q === q && b.r === r && (b.until || 0) >= ((world && world.day) || 0));
    },

    /** The player's ship docked at a port on the player's hex, if any. */
    _getShipAtPort(player, world, shipId) {
        if (!this.isPortTile(world, player.q, player.r)) return null;
        return this.getShipsWithHoldAccess(player)
            .find(s => s.id === shipId && s.status === 'docked') || null;
    },

    /** Buy a trade good at this port straight into a docked ship's hold. */
    buyTradeGood(player, world, shipId, goodId, qty) {
        const ship = this._getShipAtPort(player, world, shipId);
        if (!ship) return { success: false, message: 'Your ship must be docked at this port.' };
        const closedBuy = this._closedPortMessage(world, player.q, player.r, player);
        if (closedBuy) return { success: false, message: closedBuy };
        const entry = this.getPortMarket(world, player.q, player.r).find(e => e.id === goodId);
        if (!entry || entry.buy === null) return { success: false, message: 'This port does not sell that.' };
        // A big purchase of a good the town keeps drains its stores: each unit
        // costs what the stock it leaves behind commands (as selling a lot
        // floods them — see portSaleUnitPrice)
        const portTown = world.getTile(player.q, player.r);
        const town = portTown && portTown.settlement;
        // A hold filled at port is bound abroad: the realm's export ban holds it (systems/tradePolicy.js)
        const banned = TradePolicy.exportBlock(player, world, town || portTown, null, goodId);
        if (banned) return { success: false, message: banned };
        const kept = town && town.market && SettlementMarket.tracks(goodId);
        const s0 = kept ? SettlementMarket.stock(town, goodId) : 0;
        const unitCost = (j) => kept
            ? Math.max(entry.buy, Math.ceil(entry.buy * SettlementMarket.levelFactor(town, goodId, Math.max(0, s0 - j))))
            : entry.buy;
        const limit = Math.min(qty, this.getCargoFree(ship));
        let n = 0, cost = 0;
        while (n < limit) {
            const c = unitCost(n);
            if (cost + c > (player.gold || 0)) break;
            cost += c;
            n++;
        }
        if (n <= 0) {
            return { success: false, message: this.getCargoFree(ship) <= 0 ? 'The hold is full.' : 'You cannot afford any.' };
        }
        player.gold -= cost;
        // The port's merchants are paid: the coin goes into the town's purse
        // (a town that barters takes it in kind: Economy.payTown)
        if (town) Economy.payTown(town, cost);
        if (!ship.cargo) ship.cargo = {};
        ship.cargo[goodId] = (ship.cargo[goodId] || 0) + n;
        // Booked by the realm it was bought in: another realm's customs read it on landing
        if (!ship.lots) ship.lots = {};
        TradePolicy.book(ship.lots, town || portTown, goodId, n);
        // What the town has in store goes first (the rest comes off foreign hulls)
        if (portTown && portTown.settlement) SettlementMarket.take(portTown.settlement, goodId, n);
        // The player's books: the lot's cost into the good's average, goods bought (systems/ledger.js)
        PriceKnowledge.recordBuy(player, town || { name: 'a port' }, goodId, n, cost, 'portTrade');
        return { success: true, ship, bought: n, cost };
    },

    /**
     * What this port pays the player per unit for a market entry, with trade
     * bonuses — but never past what the same goods cost here: below the
     * port's own asking price, and at most half the town market's (the
     * least a player's discounts can buy them for).
     */
    portSaleUnitPrice(player, world, q, r, entry, qty = 1) {
        const portTile = world.getTile(q, r);
        // A big cargo of a good the town keeps floods its stores: each unit
        // fetches what the stock it finds commands (averaged over the lot)
        const town = portTile && portTile.settlement;
        let depth = 1;
        if (qty > 1 && town && town.market && SettlementMarket.tracks(entry.id)) {
            const s0 = SettlementMarket.stock(town, entry.id);
            let sum = 0;
            for (let j = 0; j < qty; j++) sum += SettlementMarket.levelFactor(town, entry.id, s0 + j);
            depth = sum / qty;
        }
        const eventMod = WorldEvents.getModifier(world, 'tradeIncome', portTile) + WorldEvents.getModifier(world, 'seaTradeIncome', portTile)
            // A Lighthouse you own beside the port brings ships in safely
            + (Technology.hasBuildingNear(player, world, 'lighthouse_building', q, r, 1) ? 0.15 : 0)
            // Lighthouse tech: charted harbours pay better at every port
            + Technology.getEffectTotal(player, 'portTradeBonus');
        // A runner's cargo in a shut harbour: the only goods in for weeks (systems/blockadeRunning.js)
        const runner = entry.blockaded && this._blockadeRunnerAt(player, world, q, r) ? 1.4 : 1;
        const price = entry.sell * depth * runner * (1 + Technology.getTradeProfitBonus(player)) * (1 + eventMod);
        // Never past what the same goods cost here or in a settlement next door
        const near = this.nearbyAsks(world, q, r, entry.id);
        let unitCap = entry.buy ? entry.buy - 1 : Infinity;
        if (near.port != null) unitCap = Math.min(unitCap, near.port - 1);
        if (near.market != null) unitCap = Math.min(unitCap, Math.floor(near.market * 0.5));
        return Math.max(0, Math.min(price, unitCap));
    },

    /**
     * The cheapest open asking prices for a good on (q, r) and in the
     * settlements on the hexes next to it: { market, port }, each null when
     * nobody there sells it. Every outlet that buys from the player caps its
     * price under these, so goods bought here or next door never sell
     * straight back for a profit. `skipHereMarket` leaves out this tile's own
     * town market (a good banned here isn't on its stalls). `markets` lists
     * each town market's ask with its settlement, for callers that apply the
     * player's discount there.
     */
    nearbyAsks(world, q, r, goodId, { skipHereMarket = false } = {}) {
        const out = { market: null, port: null, markets: [] };
        if (!world || typeof world.getTile !== 'function' || !goodId) return out;
        const W = world.width || 0;
        const spots = [{ q, r }, ...Hex.neighbors(q, r)];
        for (let i = 0; i < spots.length; i++) {
            const t = world.getTile(W ? Hex.wrapQ(spots[i].q, W) : spots[i].q, spots[i].r);
            if (!t || !t.settlement) continue;
            if (i > 0 || !skipHereMarket) {
                const ask = Economy.marketAsk(world, t, goodId);
                if (ask != null && (out.market == null || ask < out.market)) out.market = ask;
                if (ask != null) out.markets.push({ ask, settlement: t.settlement });
            }
            if (this.isPortTile(world, t.q, t.r)) {
                const e = this.getPortMarket(world, t.q, t.r).find(x => x.id === goodId);
                if (e && e.buy && (out.port == null || e.buy < out.port)) out.port = e.buy;
                // The ship's chandler sells provisions here too
                if (goodId === this._getProvisionSettings().item) {
                    const chandler = this.provisionPrice(world, t.q, t.r);
                    if (out.port == null || chandler < out.port) out.port = chandler;
                }
            }
        }
        return out;
    },

    /** Sell a trade good from a docked ship's hold to this port. */
    sellTradeGood(player, world, shipId, goodId, qty) {
        const ship = this._getShipAtPort(player, world, shipId);
        if (!ship) return { success: false, message: 'Your ship must be docked at this port.' };
        const closedSell = this._closedPortMessage(world, player.q, player.r, player);
        if (closedSell) return { success: false, message: closedSell };
        const entry = this.getPortMarket(world, player.q, player.r).find(e => e.id === goodId);
        if (!entry) return { success: false, message: 'Nobody here buys that.' };
        const n = Math.min(qty, (ship.cargo && ship.cargo[goodId]) || 0);
        if (n <= 0) return { success: false, message: 'None of that in the hold.' };
        // Customs: cargo booked in another realm pays this one's import tariff;
        // a realm under embargo here lands nothing openly (systems/tradePolicy.js)
        const portTown = world.getTile(player.q, player.r);
        const held = ship.cargo[goodId];
        const policy = portTown && portTown.settlement
            ? TradePolicy.consignCheck(player, world, ship.lots, held, portTown.settlement, goodId, n) : null;
        if (policy && !policy.ok) return { success: false, message: policy.reason, embargoed: true };
        const revenue = Math.max(0, Math.floor(n * this.portSaleUnitPrice(player, world, player.q, player.r, entry, n) * (policy ? policy.mult : 1)));
        // The port's merchants pay out of the town's purse, the crown's duty inside it:
        // a town without the coin can't buy the cargo (as a market sale: Trading.sellGoods)
        const town = portTown && portTown.settlement;
        const purse = Economy.townPurse(town);
        const rate = policy && policy.rate > 0 ? policy.rate : 0;
        const outlay = revenue + (rate > 0 ? Math.round(revenue * rate / Math.max(0.1, 1 - rate)) : 0);
        if (purse != null && outlay > purse) {
            return { success: false, message: `The merchants of ${town.name || 'this port'} have only ${Math.floor(purse)} gold to spend.`, townPurse: Math.floor(purse) };
        }
        const duty = policy ? TradePolicy.consignSale(player, world, ship.lots, portTown.settlement, goodId, n, revenue, policy).duty : 0;
        if (town) Economy.drawTown(town, revenue + duty);
        ship.cargo[goodId] -= n;
        if (ship.cargo[goodId] <= 0) delete ship.cargo[goodId];
        player.gold = (player.gold || 0) + revenue;
        // The cargo lands in the town's stores
        if (portTown && portTown.settlement) SettlementMarket.add(portTown.settlement, goodId, n);
        Quests.track(player, 'trade_profit', revenue);
        if (player.skills && Utils.random() < 0.2) {
            player.skills.commerce = Math.min(10, (player.skills.commerce || 1) + 0.1);
        }
        // The player's books: the margin against what the cargo cost, goods sold (systems/ledger.js)
        PriceKnowledge.recordSale(player, (portTown && portTown.settlement) || { name: 'a port' }, goodId, n, revenue, 'portTrade');
        return { success: true, ship, sold: n, revenue, duty };
    },

    /* ── Daily processing ────────────────────────────────────── */

    processDaily(player, world) {
        // (aboard a ship that is no longer yours — sold, seized, lost by another path: ashore)
        const stranded = this.checkBoarded(player, world);
        const ships = player.ships || [];
        if (ships.length === 0) return stranded ? { stranded } : undefined;

        const settings = this._getSettings();
        const layUp = this.layUpSettings();
        let totalUpkeep = 0;
        const stormReports = [];
        const storms = {};
        const iceReports = [];

        for (const ship of ships) {
            // A Shipyard you own repairs docked ships beside it for free
            // ... and so does the Harbour of one of your holdings
            if (ship.status === 'docked' && world && ship.condition < 100
                && (Technology.hasBuildingNear(player, world, 'shipyard', ship.q, ship.r, 1) || this._harbourAt(world, ship.q, ship.r))) {
                ship.condition = Math.min(100, ship.condition + 5);
            }
            // Storms at sea batter hulls and hold ships back a day
            const storm = this._stormAtSea(ship, world);
            if (storm) storms[ship.id] = storm;
            if (storm) {
                // A skilled captain aboard rides it out better (Sailing: stormSafety, crew)
                const safe = 1 - this.seamanship(player, ship, 'stormSafety');
                const steady = 1 - this.seamanship(player, ship, 'crew');
                const damage = this.mitigateHullDamage(ship, Math.round(Utils.randInt(3, 8) * storm.danger * safe));
                const condBefore = ship.condition || 100;
                ship.condition = Math.max(10, condBefore - damage);
                const report = { shipId: ship.id, name: ship.name, weather: storm.type, stormName: storm.name || null, damage, delayed: false, cargoLost: null };
                if (ship.status === 'moving' && Utils.random() < 0.5 * storm.danger) {
                    ship.travelDaysLeft = (ship.travelDaysLeft || 0) + 1;
                    report.delayed = true;
                }
                // Heavy seas can wash part of the cargo overboard
                const goods = Object.keys(ship.cargo || {}).filter(g => ship.cargo[g] > 0);
                if (goods.length > 0 && Utils.random() < 0.2 * storm.danger * safe) {
                    const good = Utils.randPick(goods);
                    // A worn, leaking hull loses more of it
                    const lost = Math.min(ship.cargo[good], Math.max(1, Math.floor(ship.cargo[good] * 0.2 * this.leakFactor(ship))));
                    this._dropLots(ship, good, lost);
                    ship.cargo[good] -= lost;
                    if (ship.cargo[good] <= 0) delete ship.cargo[good];
                    report.cargoLost = { good, qty: lost };
                    // (washed overboard, it lies in these waters — systems/seaWrecks.js)
                    if (world) SeaWrecks.sink(world, ship.q, ship.r, { [good]: lost });
                }
                this._reportSeaLoss(player, world, ship, condBefore - ship.condition, report.cargoLost ? { [report.cargoLost.good]: report.cargoLost.qty } : null, `a ${storm.type} at sea`);
                // The crew is shaken, and a sailor may go over the side
                this._ensureCrew(ship);
                const crewCfg = this._getCrewSettings();
                this._setMorale(ship, ship.morale - Math.round(crewCfg.stormMoraleLoss * storm.danger * steady));
                report.crewLost = 0;
                if (ship.crew > 0 && Utils.random() < crewCfg.stormOverboardChance * storm.danger * safe) {
                    ship.crew -= 1;
                    report.crewLost = 1;
                }
                stormReports.push(report);
            }

            const st = this.getShipType(ship.typeId);
            if (!st) continue;

            // Building progress
            if (ship.status === 'building') {
                ship.buildDaysLeft = (ship.buildDaysLeft || 1) - 1;
                if (ship.buildDaysLeft <= 0) {
                    ship.status = 'docked';
                    ship.buildDaysLeft = 0;
                    // Notification handled by caller if needed
                }
            }

            // Ship movement
            // A harbour frozen in (the cold north's winter, longer in a little ice
            // age: world/climate.js) — the ship stands off the ice till the thaw
            const iceHeld = ship.status === 'moving' && (ship.travelDaysLeft || 1) <= 1 && !!world
                && typeof ship.destQ === 'number' && Climate.icebound(world, ship.destQ, ship.destR, world.day);
            if (iceHeld) {
                ship.travelDaysLeft = 1;
                if (!ship.iceHeld) iceReports.push({ shipId: ship.id, name: ship.name, port: ship.destinationName || 'port' });
                ship.iceHeld = true;
            } else if (ship.iceHeld) delete ship.iceHeld;
            if (ship.status === 'moving' && !iceHeld) {
                ship.travelDaysLeft = (ship.travelDaysLeft || 1) - 1;
                if (ship.travelDaysLeft <= 0) {
                    ship.q = ship.destQ;
                    ship.r = ship.destR;
                    ship.dockedAt = ship.destinationName || 'Unknown';
                    ship.status = 'docked';
                    ship.travelDaysLeft = 0;
                    delete ship.destQ;
                    delete ship.destR;
                    delete ship.destinationName;
                    delete ship.lastPort;
                }
            }

            // Daily upkeep (pirate surges raise crew pay and escort costs)
            const shipTile = world && world.getTile && typeof ship.q === 'number' ? world.getTile(ship.q, ship.r) : null;
            const navalCost = world ? WorldEvents.getModifier(world, 'navalCost', shipTile) : 0;
            const upkeep = navalCost ? Math.round(st.dailyUpkeep * Math.max(0, 1 + navalCost)) : st.dailyUpkeep;
            // (laid up — docked with no crew aboard — she pays a share of it: settings.layUp)
            totalUpkeep += this.isLaidUp(ship) ? Utils.cents(upkeep * layUp.upkeepShare) : upkeep;

            // Condition decay
            if (Utils.random() < (settings.conditionDecayChance || 0.04)) {
                ship.condition = Math.max(10, ship.condition - 1);
            }
        }

        // Deduct total upkeep — never past an empty purse: what can't be
        // paid goes undone, and neglected hulls wear
        // (...and never past the bread money the owner keeps back: settings.layUp.keepBack)
        let upkeepShort = 0;
        totalUpkeep = Utils.cents(totalUpkeep);
        if (totalUpkeep > 0) {
            const paidUpkeep = Utils.cents(Math.min(totalUpkeep, Math.max(0, (player.gold || 0) - layUp.keepBack)));
            upkeepShort = totalUpkeep - paidUpkeep;
            player.gold -= paidUpkeep;
            // (the chandlers, riggers and harbour dues of the ports the fleet keeps to)
            if (paidUpkeep > 0) this._payFleet(world, ships, paidUpkeep);
            if (player.financeToday && paidUpkeep > 0) {
                player.financeToday.expenses.ships = (player.financeToday.expenses.ships || 0) + paidUpkeep;
            }
            if (upkeepShort > 0) {
                for (const ship of ships) ship.condition = Math.max(10, (ship.condition || 100) - 1);
            }
        }

        // An interception left undecided yesterday: her master decides (systems/seaInterception.js)
        const interceptions = [];
        for (const ship of ships) {
            if (ship.intercept && (ship.intercept.day || 0) < ((world && world.day) || 0)) {
                const rep = SeaInterception.masterDecides(player, world, ship);
                if (rep) interceptions.push(rep);
            }
        }

        // The player's voyage sails on (systems/shipVoyages.js)
        const voyageShip = this.getVoyageShip(player);
        const voyage = this._voyageDay(player, world, voyageShip ? storms[voyageShip.id] || null : null);

        // Hostile royal patrols on the map stop ships whose way crosses their water
        interceptions.push(...this._interceptShips(player, world, voyage));
        const held = voyage && interceptions.find(ic => ic.pending && ic.shipId === voyage.shipId);
        if (held) voyage.intercept = held;

        // Crews away from port eat from the hold
        const provisions = this._feedCrews(player, world);
        const crew = this._payCrews(player, ships, world);
        // A day at sea aboard your own ship teaches Sailing (most of all a storm, and making port)
        const sailing = this._sailingDay(player, storms, voyage);
        if (voyage && sailing) this._voyageLog(this.getShipById(player, voyage.shipId) || {}, sailing.icon, sailing.text, world);
        if (voyage) this._logVoyageDay(player, world, voyage, { stormReports, interceptions, provisions, crew });
        const leanPurse = this._leanPurse(player, world, totalUpkeep + crew.wages, layUp);
        return { stormReports, iceReports, crew, interceptions, upkeepShort, provisions, voyage, sailing, leanPurse, stranded };
    },

    /** settings.layUp with its defaults: { upkeepShare, keepBack, warnDays, warnEvery }. */
    layUpSettings() {
        const L = this._getSettings().layUp || {};
        const n = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
        return { upkeepShare: Math.max(0, n(L.upkeepShare, 0.25)), keepBack: Math.max(0, n(L.keepBack, 25)), warnDays: n(L.warnDays, 5), warnEvery: Math.max(1, n(L.warnEvery, 5)) };
    },

    /** Laid up: docked with no crew aboard (she costs settings.layUp.upkeepShare of her upkeep). */
    isLaidUp(ship) {
        return !!ship && ship.status === 'docked' && this.getCrew(ship) <= 0;
    },

    /**
     * The fleet's day (upkeep and wages, perDay) will run the purse dry within
     * layUp.warnDays: a warning, at most every warnEvery days (player.fleetWarnDay).
     * → { perDay, days, crewed, text } | null
     */
    _leanPurse(player, world, perDay, layUp) {
        if (!(perDay > 0) || !(layUp.warnDays > 0)) return null;
        const gold = Math.max(0, (player.gold || 0) - layUp.keepBack);
        const days = Math.floor(gold / perDay);
        if (days >= layUp.warnDays) return null;
        const day = world && Number.isFinite(world.day) ? world.day : null;
        if (day != null && player.fleetWarnDay != null && day - player.fleetWarnDay < layUp.warnEvery) return null;
        if (day != null) player.fleetWarnDay = day;
        const crewed = (player.ships || []).filter(s => s && s.status === 'docked' && this.getCrew(s) > 0).length;
        const share = Math.round(layUp.upkeepShare * 100);
        const text = `Your ships cost ${Utils.formatGold(perDay)}g a day in upkeep and wages; your purse covers ${days} more day${days === 1 ? '' : 's'} of it. `
            + (crewed ? `Pay off a docked ship's crew to lay her up (${share}% of her upkeep), or sell her. ` : 'Sell a ship you cannot keep. ')
            + `The harbour waits for its dues before you go hungry: the last ${Utils.formatGold(layUp.keepBack)}g stay yours for bread, and the hulls wear meanwhile.`;
        return { perDay: Utils.cents(perDay), days, crewed, text };
    },

    /**
     * Sailing XP for the day: aboard one of your ships away from the quay
     * (on a voyage, at the helm, at anchor), more in a storm, more on making
     * port. → a level-up event or null.
     */
    _sailingDay(player, storms, voyage) {
        const arrived = !!(voyage && voyage.arrived);
        const shipId = arrived ? voyage.shipId : player && player.boardedShip;
        if (!player || shipId == null || !CombatSkills.has('sailing')) return null;
        const ship = this.getShipById(player, shipId);
        if (!ship || (!arrived && !['moving', 'at_sea', 'anchored'].includes(ship.status) && !ship.voyage)) return null;
        let xp = CombatSkills.xpFor('sailing', 'day');
        if (storms && storms[ship.id]) xp += CombatSkills.xpFor('sailing', 'storm');
        if (arrived) xp += CombatSkills.xpFor('sailing', 'port');
        return CombatSkills.train(player, 'sailing', xp);
    },

    /* ── Royal fleets at sea ─────────────────────────────────── */

    /**
     * How a realm's fleet regards the player's ships: 'war' (at war with the
     * player or the player's liege), 'hostile' (reputation at or below
     * intercept.hostileReputation) or null.
     */
    fleetHostility(player, world, kingdom) {
        if (!player || !kingdom || kingdom.id === player.allegiance) return null;
        if (player.realmWars && player.realmWars.wars && player.realmWars.wars[kingdom.id]) return 'war';
        const liege = player.allegiance && world && world.getKingdom ? world.getKingdom(player.allegiance) : null;
        if (liege && liege.isAlive && (liege.wars || []).includes(kingdom.id)) return 'war';
        const rep = (player.reputation && player.reputation[kingdom.id]) || 0;
        return rep <= KingdomNavy.CONFIG.intercept.hostileReputation ? 'hostile' : null;
    },

    /** Where a ship is on the map: the player's hex while aboard her. */
    _shipPosition(player, ship) {
        if (player && player.boardedShip === ship.id && typeof player.q === 'number') return { q: player.q, r: player.r };
        return { q: ship.q, r: ship.r };
    },

    /**
     * The water a ship sailed through today: the voyage's day's path for the
     * ship on a voyage (shipVoyages _voyageDay → out.path), else where she
     * lies (and where she is bound, a ship moving on her own).
     */
    _dayPath(player, ship, voyage = null) {
        if (voyage && voyage.shipId === ship.id && Array.isArray(voyage.path) && voyage.path.length) return voyage.path;
        const pos = this._shipPosition(player, ship);
        const out = typeof pos.q === 'number' ? [pos] : [];
        if (ship.status === 'moving' && typeof ship.destQ === 'number') out.push({ q: ship.destQ, r: ship.destR });
        return out;
    },

    /**
     * Each ship under way or at anchor whose day's path crosses the water a
     * hostile patrol squadron swept today (world/navySquadrons.js
     * patrolsAlong) may be brought to — by NavySquadrons.catchChance:
     * closeness, sail on the picket, the dark, weather, her speed against
     * theirs, stealth. No patrol near, no interception. The ship you are
     * aboard is held for your choice (systems/seaInterception.js: fight,
     * flee, strike — a { pending } report); a ship sailing without you is
     * settled by her master at once. Consorts in company with your ship
     * sail in her fight.
     * @returns {object[]} one report per interception
     */
    _interceptShips(player, world, voyage = null) {
        const reports = [];
        if (!world || !Array.isArray(world.kingdoms) || typeof world.getKingdom !== 'function' || typeof world.getTile !== 'function') return reports;
        const ships = (player.ships || []).filter(s => ['at_sea', 'anchored', 'moving'].includes(s.status) && !s.intercept);
        // the ship you stand aboard first: her squadron fights with her
        ships.sort((a, b) => (b.id === player.boardedShip ? 1 : 0) - (a.id === player.boardedShip ? 1 : 0));
        let flagHeld = null;
        const W = world.width || 0;
        for (const ship of ships) {
            if (ship.voyage && ship.voyage.blockade) continue; // lying off a blockade (systems/blockadeRunning.js)
            const pos = this._shipPosition(player, ship);
            if (flagHeld && typeof pos.q === 'number'
                && (W ? Hex.wrappingOffsetDistance(pos.q, pos.r, flagHeld.q, flagHeld.r, W) : Hex.offsetDistance(pos.q, pos.r, flagHeld.q, flagHeld.r)) <= 1) continue;
            const path = this._dayPath(player, ship, voyage);
            if (!path.length) continue;
            const near = NavySquadrons.patrolsAlong(world, path)
                .map(n => ({ ...n, stance: this.fleetHostility(player, world, world.getKingdom(n.squadron.kingdomId)) }))
                .filter(n => n.stance);
            if (!near.length) continue;
            const { squadron, distance, stance } = near[0];
            const fx = this.getShipEffectiveStats(ship).effects || {};
            const aboard = player.boardedShip === ship.id;
            const pressOn = !!(ship.voyage && ship.voyage.orders === 'press');
            const odds = NavySquadrons.catchChance({
                distance, ships: squadron.ships, night: pressOn ? 0.5 : 0,
                weather: this._weatherAt(world, pos.q, pos.r),
                speed: aboard ? this.getSailingSpeed(player, ship) : (this.getShipEffectiveStats(ship).speed || 3) * this.getCrewSpeedFactor(ship),
                squadronSpeed: squadron.speed,
                stealth: aboard ? ((player.skills && player.skills.stealth) || 0) : 0, shipStealth: fx.stealthBonus || 0,
                war: stance === 'war',
            });
            if (Utils.random() >= odds.chance) continue;
            const rep = SeaInterception.hold(player, world, ship, squadron, stance, odds.chance);
            if (aboard) {
                reports.push(rep);
                flagHeld = pos;
            } else {
                reports.push(SeaInterception.masterDecides(player, world, ship) || rep);
            }
        }
        return reports;
    },

    _weatherAt(world, q, r) {
        const w = world && world.weather && typeof world.weather.getWeather === 'function' && typeof q === 'number' ? world.weather.getWeather(q, r) : null;
        return (w && w.type) || 'clear';
    },

    /**
     * Pay every crew its daily wage, then settle morale: paid crews drift
     * back toward resting morale (faster in harbour), unpaid crews sour, and
     * a share of any crew whose morale has collapsed deserts.
     * Returns { wages, paid, deserted: [{ shipId, name, count }] }.
     */
    _payCrews(player, ships, world = null) {
        const cfg = this._getCrewSettings();
        let wages = 0;
        for (const ship of ships) {
            this._ensureCrew(ship);
            wages += this.getDailyWages(ship);
        }
        // (never past the bread money the owner keeps back: settings.layUp.keepBack)
        const paid = wages <= 0 || (player.gold || 0) - this.layUpSettings().keepBack >= wages;
        if (paid && wages > 0) {
            player.gold -= wages;
            // (the sailors spend their pay ashore)
            this._payFleet(world, ships, wages);
            if (player.financeToday) {
                player.financeToday.expenses.crewWages = (player.financeToday.expenses.crewWages || 0) + wages;
            }
        }

        const deserted = [];
        // Leadership: a crew rests in better spirits and holds on longer before it deserts (systems/socialSkills.js)
        const lead = ships.some(sh => sh.crew > 0) ? SocialSkills.perk(player, 'leadership', 'crew') : 0;
        const resting = cfg.restingMorale + lead;
        let crewed = 0;
        for (const ship of ships) {
            if (ship.crew <= 0) continue;
            crewed++;
            // (a sullen convict bench holds the whole ship's spirits down)
            const rest = resting + this.convictMoraleShift(ship);
            if (!paid) {
                this._setMorale(ship, ship.morale - cfg.unpaidMoraleLoss);
            } else if (ship.morale < rest) {
                // Shore leave in a harbour mends spirits faster than the open sea
                this._setMorale(ship, Math.min(rest, ship.morale + (ship.status === 'docked' ? 3 : 1)));
            } else if (ship.morale > rest) {
                this._setMorale(ship, ship.morale - 1);
            }
            if (ship.morale < cfg.desertionMorale - lead) {
                const count = Math.min(ship.crew, Math.max(1, Math.ceil(ship.crew * cfg.desertionShare)));
                ship.crew -= count;
                // (deserting in harbour, they melt into the port's people; on open coast or at sea they take a boat for the nearest port)
                if (world) this._returnSailors(world, ship.q, ship.r, count);
                deserted.push({ shipId: ship.id, name: ship.name, count });
            }
        }
        // A paid crew under you: Leadership practice
        if (paid && crewed) SocialSkills.trainBy(player, 'leadership', 'perCrewDay', crewed);
        return { wages, paid, deserted };
    },

    /**
     * A storm or blizzard on the open sea around a sailing or anchored ship.
     * Ships under way are checked at both ends of the voyage; a docked ship
     * rides it out in harbour. Returns { type, danger } or null.
     */
    _stormAtSea(ship, world) {
        if (!world || !['moving', 'at_sea', 'anchored'].includes(ship.status)) return null;
        const spots = [[ship.q, ship.r]];
        if (ship.status === 'moving' && typeof ship.destQ === 'number') spots.push([ship.destQ, ship.destR]);
        let worst = null;
        for (const [q, r] of spots) {
            if (typeof q !== 'number') continue;
            const w = world.weather ? world.weather.getWeather(q, r) : null;
            const danger = (w && WEATHER_EFFECTS[w.type]?.seaDanger) || 0;
            if (danger > 0 && (!worst || danger > worst.danger)) worst = { type: w.type, danger };
            // ...or a storm crossing the sea (a gale, a hurricane: world/seaWinds.js SeaStorms)
            const sea = SeaStorms.dangerAt(world, q, r, world.day);
            if (sea && (!worst || sea.danger > worst.danger)) worst = { type: sea.type, danger: sea.danger, name: sea.storm.name };
            // ...or a calamity: a sea gale, fog, an ash-dark sky (world/calamities.js)
            const cal = Calamities.seaDanger(world, q, r, world.day);
            if (cal && (!worst || cal.danger > worst.danger)) worst = { type: cal.type, danger: cal.danger, name: cal.name };
        }
        return worst;
    },

    /* ── Combat helpers ──────────────────────────────────────── */

    _getShipCombatStrength(ship, player = null) {
        const stats = this.getShipEffectiveStats(ship);
        let strength = stats.combatStrength;

        // Naval Warfare drills your crews for battle at sea
        const navalBonus = player ? Technology.getEffectTotal(player, 'navalCombatBonus') : 0;
        if (navalBonus > 0) strength *= 1 + navalBonus;

        // Condition penalty
        strength *= ship.condition / 100;
        // Short-handed or demoralised crews fight worse
        strength = Math.floor(strength * this.getCrewCombatFactor(ship, player));
        // War galleys in the army sail alongside as escorts
        if (player) strength += this.getEscortStrength(player);
        return Math.max(1, strength);
    },

    /* ── Port purses ─────────────────────────────────────────── */

    /** Coin the player pays a port (shipwrights, sailors, chandlers): into the town at (q, r), else the nearest keeping coin, else booked lost. */
    _payPort(world, q, r, amount) {
        const a = Math.round((Number(amount) || 0) * 100) / 100;
        if (!(a > 0)) return 0;
        const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        if (t && t.settlement && Economy.payTown(t.settlement, a)) return a;
        if (world && Economy.payNearest(world, q, r, a)) return a;
        MoneySupply.leak(world, -a, 'ships');
        return a;
    },

    /** `n` of a good gone out of her hold (seized, washed overboard): its bookings go with it (systems/tradePolicy.js lots). */
    _dropLots(ship, good, n, held = null) {
        if (!ship || !ship.lots || !(n > 0)) return;
        TradePolicy.takeLots(ship.lots, good, n, held != null ? held : Math.max(0, Number((ship.cargo || {})[good]) || 0));
        if (ship.lots[good] && !Object.keys(ship.lots[good]).length) delete ship.lots[good];
    },

    /**
     * Goods taken off the player's ship by a realm (a blockade's dues or
     * seizure, pirate hunters' prize court): landed in the stores of that
     * realm's nearest port (else the nearest port at all), and the crown's
     * prize money paid into its treasury out of that port's merchants'
     * purse, at what they would pay for a sold hold (as far as it holds).
     * → { town, q, r, gold, goods } or null (no port anywhere: nothing landed).
     */
    _seizedGoodsAshore(world, kid, q, r, goods) {
        const lots = Object.entries(goods || {}).filter(([, n]) => Number(n) > 0);
        if (!world || !lots.length || !Number.isFinite(q) || !Number.isFinite(r)) return null;
        const ofRealm = (st, t) => kid != null && String((t && t.kingdom != null) ? t.kingdom : st.kingdom) === String(kid);
        const port = (kid != null && this.portsNear(world, q, r, { limit: 1, here: true, filter: ofRealm })[0])
            || this.portsNear(world, q, r, { limit: 1, here: true })[0];
        if (!port) return null;
        const town = port.settlement;
        const tile = world.getTile(port.q, port.r);
        let gold = 0;
        const landed = {};
        for (const [item, n] of lots) {
            const qty = Math.floor(Number(n));
            if (!(qty > 0)) continue;
            const unit = this._cargoSaleUnit(world, town, tile, item, qty);
            // (a good the market does not keep goes into its folk's houses — systems/groundGoods.js)
            GroundGoods._intoTown(town, item, qty);
            landed[item] = qty;
            if (unit > 0) gold += Math.floor(qty * unit);
        }
        const k = kid != null && typeof world.getKingdom === 'function' ? world.getKingdom(kid) : null;
        let paid = 0;
        if (k && k.isAlive !== false && gold > 0) {
            paid = Math.floor(this._drawPort(world, port.q, port.r, gold));
            k.treasury = Math.round(((Number(k.treasury) || 0) + paid) * 100) / 100;
        }
        return { town: port.name, q: port.q, r: port.r, gold: paid, goods: landed };
    },

    /** Coin a port pays the player (a hull bought, a bounty): out of the town at (q, r), else the nearest keeping coin, as far as it holds. → paid */
    _drawPort(world, q, r, amount) {
        const a = Math.max(0, Number(amount) || 0);
        if (!(a > 0)) return 0;
        // (called without the world — old callers, bare tests: the old flat sum, unbooked)
        if (!world) return a;
        const t = typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const s = t && t.settlement;
        if (s && !s.inKind && Economy.townPurse(s) != null) return Economy.drawTown(s, a);
        return Economy.drawNearest(world, q, r, a);
    },

    /** A fleet's outgoings, spread over the ports by its ships (each ship's share near where it lies). */
    _payFleet(world, ships, amount) {
        const list = (ships || []).filter(x => x && Number.isFinite(x.q) && Number.isFinite(x.r));
        if (!list.length) { MoneySupply.leak(world, -amount, 'ships'); return; }
        let left = Math.round(amount * 100) / 100;
        list.forEach((ship, i) => {
            const share = i === list.length - 1 ? left : Math.floor(amount / list.length * 100) / 100;
            left = Math.round((left - share) * 100) / 100;
            this._payPort(world, ship.q, ship.r, share);
        });
    },

    /* ── Reward helper ───────────────────────────────────────── */

    _applyReward(player, reward, ship = null, world = null) {
        if (reward.gold) {
            const rolled = Array.isArray(reward.gold)
                ? reward.gold[0] + Math.floor(Utils.random() * (reward.gold[1] - reward.gold[0]))
                : reward.gold;
            // Navigation (tech) and the ship's charts and lookouts make the most of what the sea offers
            let amt = Math.floor(rolled * this.getExplorationMultiplier(player, ship));
            // (the sea's finds - a wreck, a hoard - are coin that went down in these waters
            // (systems/seaWrecks.js): none went down here, none is found)
            if (world) {
                const q = ship && Number.isFinite(ship.q) ? ship.q : player.q, r = ship && Number.isFinite(ship.r) ? ship.r : player.r;
                amt = SeaWrecks.takeCoin(world, q, r, amt);
            }
            player.gold += amt;
            if (player.financeToday) {
                player.financeToday.income.exploration = (player.financeToday.income.exploration || 0) + amt;
            }
        }
        if (reward.renown) player.renown = (player.renown || 0) + reward.renown;
        if (reward.karma) player.karma = (player.karma || 0) + reward.karma;
        // Extra travel today (stamina itself refills each morning)
        if (reward.stamina) player.movementRemaining = (player.movementRemaining || 0) + reward.stamina;
        if (reward.luck) player.luck = (player.luck || 5) + reward.luck;
    },

    /* ── Name generation ─────────────────────────────────────── */

    _generateShipName() {
        const data = (typeof DataLoader !== 'undefined' && DataLoader.ships) ? DataLoader.ships : {};
        const prefixes = data.shipNamePrefixes || ['The', 'HMS'];
        const words = data.shipNameWords || ['Tempest', 'Horizon', 'Phoenix'];
        const prefix = prefixes[Math.floor(Utils.random() * prefixes.length)];
        const word = words[Math.floor(Utils.random() * words.length)];
        return `${prefix} ${word}`;
    },

    /* ── Price helpers ───────────────────────────────────────── */

    _getSettlementBuildCost(baseCost, settlement) {
        const settings = this._getSettings();
        const mults = settings.buildCostMultiplier || { village: 1.2, town: 1.0, capital: 0.9 };
        const m = mults[settlement.type] || 1.0;
        return Math.floor(baseCost * m);
    },

    /* ── Save / Load ─────────────────────────────────────────── */

    prepareForSave(player) {
        // ships[] on player is already serializable
        // Restore _nextId from ships array
        if (player.ships && player.ships.length > 0) {
            let maxId = 0;
            for (const s of player.ships) {
                const num = parseInt((s.id || '').replace('ship_', ''), 10);
                if (!isNaN(num) && num > maxId) maxId = num;
            }
            Ships._nextId = maxId + 1;
        }
    },

    restoreFromSave(player) {
        // Saves from before crews existed: those ships sailed fully manned,
        // so they keep a full crew at resting morale
        for (const ship of player.ships || []) {
            this._ensureCrew(ship);
            // ...and provisions/voyage fields from before voyages took days
            this._backfillVoyage(player, ship);
        }
        // ...and their war galleys learn they belong at sea
        for (const unit of player.army || []) {
            if (!unit.domain && this.isNavalUnit(unit)) unit.domain = 'sea';
        }
        if (player.ships && player.ships.length > 0) {
            let maxId = 0;
            for (const s of player.ships) {
                const num = parseInt((s.id || '').replace('ship_', ''), 10);
                if (!isNaN(num) && num > maxId) maxId = num;
            }
            Ships._nextId = maxId + 1;
        }
    },
};

// Provisions, voyages that take real days, and events at sea
Object.assign(Ships, VoyageMethods);
