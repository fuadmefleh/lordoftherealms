// World — runtime methods.
import { World } from './core.js';
import { Terrain, Kingdom, WeatherSystem, NPCLords, Hex, Utils, WorldEvents, WorldUnit, Characters, Religion, Culture, Peoples, Colonization, Cartography, KingdomAI, Dawn, Barter, Shipcraft, Castles } from './_imports.js';
import { Names } from '../../core/names.js';
import { Economy } from '../economy.js';
import { MoneySupply } from '../moneySupply.js';
import { UnitCrews } from '../unitCrews.js';

/** World units moved per step of the day run in steps (processUnitsSteps). */
const UNITS_PER_STEP = 24;

Object.assign(World.prototype, {
    /**
     * Get tile at wrapped coordinates
     */
    getTile(q, r) {
        if (r < 0 || r >= this.height) return null;
        const wq = Hex.wrapQ(q, this.width);
        return this.tiles[r][wq];
    },

    /**
     * Get kingdom by ID
     */
    getKingdom(id) {
        return this.kingdoms.find(k => k.id === id);
    },

    /**
     * Advance one day
     */
    /**
     * @param {Object} [player]
     * @param {Object} [opts] - { playerBonuses: { colonyGrowth, colonyLoyalty, colonyFood } }
     *   computed by the caller from the player's techs (world code can't
     *   import the tech system)
     */
    advanceDay(player = null, opts = {}) {
        const steps = this.advanceDaySteps(player, opts);
        let r = steps.next();
        while (!r.done) r = steps.next();
        return r.value;
    },

    /**
     * advanceDay as a generator of steps (a `yield` between the realms' turns and
     * the systems): driven to the end at once by advanceDay, or a few milliseconds
     * a frame by the browser's day turn (ui/game/dayTurn.js). The same steps in the
     * same order either way.
     */
    *advanceDaySteps(player = null, opts = {}) {
        // Every system below scans the world's settlements; share one scan
        // (and the per-day memos) for the whole day
        this._settlementCache = { positions: null };
        this._dayMemo = new Map();
        try {
            return yield* this._advanceDaySteps(player, opts);
        } finally {
            // (a caller holding the scan keeps it for the rest of its day turn)
            if (!(this._scanHolds > 0)) this._settlementCache = null;
            this._dayMemo = null;
        }
    },

    /**
     * Keep the settlement scan cached until releaseSettlementScan — for the
     * day turn's systems that run after advanceDay (markets, labour, guilds,
     * caravans... each lists the settlements). Founding a settlement calls
     * invalidateSettlements and a vanished one is noticed, as inside
     * advanceDay. Holds nest.
     */
    holdSettlementScan() {
        this._scanHolds = (this._scanHolds || 0) + 1;
        if (!this._settlementCache) this._settlementCache = { positions: null };
    },

    releaseSettlementScan() {
        this._scanHolds = Math.max(0, (this._scanHolds || 0) - 1);
        if (!this._scanHolds && !this._dayMemo) this._settlementCache = null;
    },

    /** True while advanceDay runs (the per-day caches are live). */
    isSimulatingDay() {
        return !!this._dayMemo;
    },

    /**
     * A memo that lives while one day is being simulated (outside advanceDay
     * it just computes), for lookups that cannot change within the day —
     * e.g. what map resources lie around a hex. `name` picks the table and
     * (q, r) the hex.
     */
    dayMemo(name, q, r, compute) {
        const memo = this._dayMemo;
        if (!memo || !Number.isInteger(q) || !Number.isInteger(r) || Math.abs(q) >= 32768 || Math.abs(r) >= 32768) return compute();
        let table = memo.get(name);
        if (!table) { table = new Map(); memo.set(name, table); }
        const k = (q + 32768) * 65536 + (r + 32768);
        if (table.has(k)) return table.get(k);
        const value = compute();
        table.set(k, value);
        return value;
    },

    /** The day's world turn at once (advanceDay without the per-day caches). */
    _advanceDay(player, opts) {
        const steps = this._advanceDaySteps(player, opts);
        let r = steps.next();
        while (!r.done) r = steps.next();
        return r.value;
    },

    *_advanceDaySteps(player, opts) {
        this.day++;

        // Season tracking (30 days per season)
        const seasonNum = Math.floor(((this.day - 1) % 120) / 30);
        const seasons = ['Spring', 'Summer', 'Autumn', 'Winter'];
        this.season = seasons[seasonNum];
        const lastYear = this.year;
        this.year = this.baseYear + Math.floor((this.day - 1) / 120);
        // A new year: capitals whose castle's year has come raise it, if their crown can pay (world/castles.js)
        if (this.year !== lastYear) {
            Castles.sync(this);
            // Dawn-born places leave camp for streets once the dawn year is past (world/dawn.js)
            Dawn.syncCamps(this);
        }

        // Clear previous events
        this.events = [];

        // Process NPC lord actions
        for (const kingdom of this.kingdoms) {
            if (kingdom.isAlive && kingdom.lord) {
                NPCLords.processLordActions(kingdom, this);
            }
        }
        yield;

        // Process kingdom AI turns
        // (the distant years, player/afterlife.js: each realm's turn once every realmEvery
        // days, staggered by realm, worked as that many days — KingdomAI.processTurn)
        const realmEvery = this._distant ? Math.floor(Number(this._distant.realmEvery) || 0) : 0;
        for (let i = 0; i < this.kingdoms.length; i++) {
            const kingdom = this.kingdoms[i];
            if (!kingdom.isAlive) continue;
            if (realmEvery > 1) {
                if ((this.day + i) % realmEvery === 0) KingdomAI.processTurn(kingdom, this, opts.playerBonuses || {}, realmEvery);
            } else {
                KingdomAI.processTurn(kingdom, this, opts.playerBonuses || {});
            }
            yield;
        }

        // Process character system (dynasties, advisors, succession, marriages)
        if (typeof Characters !== 'undefined') {
            Characters.processTurn(this);
        }
        yield;

        // Process wars
        KingdomAI.processWars(this);
        yield;
        // Fallen realms may rise again in their old towns
        KingdomAI.processRestorations(this);
        yield;

        // Generate world events
        const worldEvents = WorldEvents.generateEvents(this);
        this.events.push(...worldEvents);
        yield;

        // Timed events (droughts, plagues, gold rushes, ...)
        const timed = WorldEvents.processTimedEvents(this);
        for (const ev of timed.started) {
            this.events.push({ text: `${ev.icon} ${ev.text} (${ev.daysLeft} days)`, type: 'timed', timedEvent: ev });
        }
        for (const ev of timed.ended) {
            this.events.push({ text: `${ev.icon} ${ev.name} in ${ev.regionName} has passed.`, type: 'timed' });
        }
        yield;

        // Process world religion (pilgrim income, heresies, holy site contestation)
        if (typeof Religion !== 'undefined') {
            Religion.processTurn(this);
        }
        yield;

        // Process cultural events & influence
        if (typeof Culture !== 'undefined') {
            Culture.processTurn(this);
        }
        yield;

        // Process multicultural peoples dynamics
        if (typeof Peoples !== 'undefined') {
            Peoples.processTurn(this);
        }
        yield;

        // Process colonization (colony loyalty, indigenous, AI expansion)
        if (typeof Colonization !== 'undefined') {
            // (a realm's colonies a step: Colonization.processTurnSteps)
            if (typeof Colonization.processTurnSteps === 'function') yield* Colonization.processTurnSteps(this, opts.playerBonuses || {}, player);
            else Colonization.processTurn(this, opts.playerBonuses || {}, player);
        }
        yield;

        // Process cartography (propaganda maps, kingdom cartography)
        if (typeof Cartography !== 'undefined') {
            Cartography.processTurn(this);
        }
        yield;

        // Market stocks are real inventories now, restocked by what each town
        // produces and trades (world/settlementMarket.js, ticked daily by
        // MarketDynamics.updatePrices)

        // A new year: the dawn's realms learn their shipcraft (world/shipcraft.js)
        if ((this.day - 1) % 120 === 0) {
            for (const l of Shipcraft.yearly(this)) {
                const name = String(l.tech).replace(/_/g, ' ');
                this.events.push({ text: `⚓ The shipwrights of ${Names.realm(l.kingdom.name)} have learned ${name}.`, type: 'growth' });
            }
        }

        // The Dawn of Man: clans settle, villages rise, chiefdoms form (world/dawn.js)
        Dawn.processDay(this, player);
        yield;

        // Process units (player injected so raiders can target them without a global)
        yield* this.processUnitsSteps(player);
        yield;

        // In a world begun before coin, coin comes when barter breaks down (world/barter.js)
        Barter.processDay(this);

        // Every town keeps a purse record once the coin is being counted (world/moneySupply.js):
        // a place without one would pay out without limit (Economy.drawTown)
        if (this.money && this.money.lastDay != null) Economy.ensurePurses(this);

        return {
            day: this.day,
            season: this.season,
            year: this.year,
            events: this.events,
        };
    },

    /**
     * Spawn a healthy population of units at game start so the world feels alive
     */
    spawnInitialUnits() {
        const settlements = this.getAllSettlements();
        if (settlements.length < 2) return;

        // --- Caravans: one per settlement pair ---
        const caravanCount = Math.min(settlements.length, 12);
        for (let i = 0; i < caravanCount; i++) {
            const s1 = settlements[i % settlements.length];
            const t1 = this.getTile(s1.q, s1.r);
            if (!t1) continue;
            const reachable = settlements.filter(s => {
                if (s.q === s1.q && s.r === s1.r) return false;
                const t2 = this.getTile(s.q, s.r);
                return t2 && t2.regionId === t1.regionId;
            });
            if (reachable.length > 0) {
                const s2 = Utils.randPick(reachable);
                this._sendOut(new WorldUnit('caravan', s1.q, s1.r, s2.q, s2.r), t1.settlement);
            }
        }

        // --- Ships: from coastal settlements ---
        const coastalSettlements = settlements.filter(s => {
            return Hex.neighbors(s.q, s.r).some(n => {
                const nt = this.getTile(n.q, n.r);
                return nt && (nt.terrain.id === 'ocean' || nt.terrain.id === 'deep_ocean' || nt.terrain.id === 'sea');
            });
        });
        const shipCount = Math.min(coastalSettlements.length * 2, 10);
        for (let i = 0; i < shipCount; i++) {
            const s1 = coastalSettlements[i % coastalSettlements.length];
            let waterRegionId = null;
            const neighbors1 = Hex.neighbors(s1.q, s1.r);
            for (const n of neighbors1) {
                const nt = this.getTile(n.q, n.r);
                if (nt && !nt.terrain.passable) {
                    waterRegionId = nt.regionId;
                    break;
                }
            }
            if (waterRegionId !== null) {
                const reachable = coastalSettlements.filter(s => {
                    if (s.q === s1.q && s.r === s1.r) return false;
                    return Hex.neighbors(s.q, s.r).some(n => {
                        const nt = this.getTile(n.q, n.r);
                        return nt && nt.regionId === waterRegionId;
                    });
                });
                if (reachable.length > 0) {
                    const s2 = Utils.randPick(reachable);
                    this._sendOut(new WorldUnit('ship', s1.q, s1.r, s2.q, s2.r), this.getTile(s1.q, s1.r).settlement);
                }
            }
        }

        // --- Raiders: scattered on land ---
        for (let i = 0; i < 8; i++) {
            let attempts = 0;
            while (attempts < 50) {
                attempts++;
                const q = Utils.randInt(0, this.width - 1);
                const r = Utils.randInt(0, this.height - 1);
                if (this.isPassable(q, r)) {
                    // (the band's men are the poor of the towns near where it rides)
                    this._sendOut(new WorldUnit('raider', q, r), UnitCrews.poorTownNear(this, q, r));
                    break;
                }
            }
        }

        // --- Pirates: on ocean tiles ---
        for (let i = 0; i < 5; i++) {
            let attempts = 0;
            while (attempts < 50) {
                attempts++;
                const q = Utils.randInt(0, this.width - 1);
                const r = Utils.randInt(0, this.height - 1);
                const tile = this.getTile(q, r);
                if (tile && (tile.terrain.id === 'ocean' || tile.terrain.id === 'deep_ocean')) {
                    // (its hands are the poor of the ports nearest where it puts out)
                    this._sendOut(new WorldUnit('pirate', q, r), UnitCrews.poorTownNear(this, q, r, coastalSettlements.length ? coastalSettlements : null));
                    break;
                }
            }
        }

        // --- Patrols: from kingdom capitals ---
        for (const kingdom of this.kingdoms) {
            if (!kingdom.isAlive) continue;
            const capital = settlements.find(s => s.kingdom === kingdom.id && s.type === 'capital');
            if (capital) {
                // 2 patrols per kingdom (men of its standing army once mustered — KingdomAI; before, the capital's people)
                const town = this.getTile(capital.q, capital.r).settlement;
                this._sendOut(new WorldUnit('patrol', capital.q, capital.r), town, kingdom._militaryInit ? { realm: kingdom } : {});
                this._sendOut(new WorldUnit('patrol', capital.q, capital.r), town, kingdom._militaryInit ? { realm: kingdom } : {});
            }
        }

        // --- Lord Parties: one per kingdom, starting at capital ---
        for (const kingdom of this.kingdoms) {
            if (!kingdom.isAlive || !kingdom.lord) continue;
            const capital = settlements.find(s => s.kingdom === kingdom.id && s.type === 'capital');
            if (capital) {
                const lordUnit = new WorldUnit('lord_party', capital.q, capital.r);
                lordUnit.kingdomId = kingdom.id;
                lordUnit.lordName = kingdom.lord.name;
                lordUnit.name = `${kingdom.lord.name}'s Procession`;
                this._sendOut(lordUnit, this.getTile(capital.q, capital.r).settlement);
            }
        }

        // --- Settlers: a couple already on the move ---
        for (let i = 0; i < 2; i++) {
            const s = Utils.randPick(settlements);
            if (s) {
                this._sendOut(new WorldUnit('settler', s.q, s.r), this.getTile(s.q, s.r).settlement);
            }
        }

        // Advance all units a few steps so they're mid-journey, not all clustered at settlements
        for (let step = 0; step < 5; step++) {
            for (const unit of this.units) {
                unit.update(this);
            }
            // Remove destroyed ones (their people and packs go where they went: UnitCrews.settle;
            // their rolled coin is not drawn yet, so none is paid out)
            for (const u of this.units) if (u.destroyed) UnitCrews.settle(this, u);
            this.units = this.units.filter(u => !u.destroyed);
        }

        console.log(`Spawned ${this.units.length} initial world units`);
    },

    /**
     * Process all world units
     */
    processUnits(player = null) {
        const steps = this.processUnitsSteps(player);
        let r = steps.next();
        while (!r.done) r = steps.next();
    },

    /** processUnits as steps, a few dozen units a step (advanceDaySteps). */
    *processUnitsSteps(player = null) {
        if (!this.units) this.units = [];

        // Move units
        let moved = 0;
        for (let i = this.units.length - 1; i >= 0; i--) {
            const unit = this.units[i];
            if (unit._rolledGold != null) this.fundUnitCoin(unit);
            unit.update(this, player);
            if (unit.destroyed) {
                UnitCrews.settle(this, unit);
                this.settleUnitCoin(unit);
                this.units.splice(i, 1);
            }
            if (++moved % UNITS_PER_STEP === 0) yield;
        }
        yield;

        // Spawn new units if needed
        this.spawnUnits();
        for (const u of this.units) if (u && u._rolledGold != null) this.fundUnitCoin(u);
        // (the realms' men out on patrol are booked away from their armies)
        UnitCrews.bookRealmCrews(this, this.day || 0);
    },

    /**
     * Put a unit on the map manned and loaded out of `town` (UnitCrews.draw: its
     * people from the town, or opts.realm's army; its pack from the town's market).
     * A town that can spare nobody sends nobody. → the unit, or null
     */
    _sendOut(unit, town, opts = {}) {
        if (!unit || !(town || opts.realm)) return null;
        if (!(UnitCrews.draw(this, unit, town || null, opts) > 0)) return null;
        this.units.push(unit);
        return unit;
    },

    /**
     * A new unit's coin (its theme's roll, WorldUnit._rolledGold) comes out of the
     * purse of the town it sets out from, else the nearest town's (a band's takings,
     * a monster's carried-off hoard): what that purse can pay, never coin from nothing.
     */
    fundUnitCoin(unit, opts = {}) {
        const rolled = Math.max(0, Number(unit._rolledGold) || 0);
        delete unit._rolledGold;
        const inv = unit.inventory;
        // (the roll's own pack replaced since — the spawner gave it coin of its own, or none —
        // there is no roll left to fund: opts.now, a spawner funding the coin it just set)
        const stale = !opts.now && unit._rolledInv && unit._rolledInv !== inv;
        if (unit._rolledInv) unit._rolledInv = null;
        if (stale) return 0;
        if (!inv || !(rolled > 0)) return 0;
        const owed = Math.min(rolled, Math.max(0, Number(inv.gold) || 0));
        if (!(owed > 0)) return 0;
        const here = this.getTile(unit.q, unit.r);
        const from = here && here.settlement && here.settlement.economy && !here.settlement.inKind ? here.settlement : null;
        const paid = from ? Economy.drawTown(from, owed) : Economy.drawNearest(this, unit.q, unit.r, owed);
        inv.gold = Math.round((inv.gold - owed + paid) * 100) / 100;
        if (typeof unit.purse === 'number') unit.purse = inv.gold;
        return paid;
    },

    /**
     * The coin a unit leaving the map still carries (its purse, else its bag's gold)
     * is paid into the nearest town: a caravan's takings at its journey's end, the
     * purses of a band ridden down, found on them and spent there. With no town that
     * keeps coin anywhere it is lost, and booked as lost (MoneySupply.leak).
     */
    settleUnitCoin(unit) {
        const inv = unit && unit.inventory;
        // (a rider with the player's letter or a reply carries coin the mail keeps its own
        // book of — systems/mail.js pays it on delivery: nothing more is left to find)
        if (unit && unit.bag && unit.bag.player) {
            if (inv && inv.gold) inv.gold = 0;
            return 0;
        }
        const purse = typeof unit.purse === 'number' ? Math.max(0, unit.purse) : 0;
        const bag = inv && Number.isFinite(inv.gold) ? Math.max(0, inv.gold) : 0;
        // (a trade caravan's inventory.gold mirrors its purse: counted once, as the census does)
        const coin = typeof unit.purse === 'number' ? purse : bag;
        if (typeof unit.purse === 'number') unit.purse = 0;
        if (inv && inv.gold) inv.gold = 0;
        if (!(coin > 0)) return 0;
        const kid = unit.kingdomId != null ? unit.kingdomId : unit.kingdom != null ? unit.kingdom : null;
        if (!Economy.payNearest(this, unit.q, unit.r, coin, { kid })) MoneySupply.leak(this, -coin, 'unitsLost');
        return coin;
    },

    /**
     * Spawn dynamic units
     */
    /**
     * Rarer travelers and creatures from data/units.json. One roll per day
     * picks at most one to spawn; timed events (crusades, refugee waves,
     * monster sightings) make their kind far more likely.
     */
    _spawnSpecialUnits() {
        const active = (id) => (this.activeEvents || []).some(ev => ev.id === id);
        const count = (type) => this.units.filter(u => u.type === type && !u.destroyed).length;
        const settlements = this.getSettlementViews(); // read-only
        const randomTile = (test) => {
            for (let i = 0; i < 20; i++) {
                const q = Utils.randInt(0, this.width - 1);
                const r = Utils.randInt(0, this.height - 1);
                const t = this.getTile(q, r);
                if (t && test(t)) return t;
            }
            return null;
        };
        const atSettlement = (filter = () => true) => {
            const pool = settlements.filter(filter);
            return pool.length ? Utils.randPick(pool) : null;
        };
        // [type, cap, weight, where]
        const options = [
            ['mercenary_band', 2, 3, () => atSettlement()],
            ['pilgrim_group', 3, active('holy_crusade') ? 20 : 4, () => atSettlement()],
            ['smuggler', 2, 3, () => atSettlement()],
            ['refugee', 3, active('refugee_wave') ? 25 : 1, () => atSettlement()],
            ['diplomatic_envoy', 2, 2, () => atSettlement(s => s.type === 'capital')],
            ['beast', 4, 5, () => randomTile(t => t.terrain.passable && !t.settlement
                && /forest|woodland|hills|rainforest/.test(t.terrain.id))],
            ['monster', 1, active('monster_sighting') ? 15 : 0.5, () => randomTile(t => t.terrain.passable && !t.settlement
                && ['mountain', 'highlands', 'hills'].includes(t.terrain.id))],
            ['war_fleet', 2, active('pirate_surge') ? 10 : 2, () => randomTile(t => t.terrain.id === 'ocean' || t.terrain.id === 'deep_ocean')],
        ].filter(([type, cap]) => count(type) < cap);
        if (options.length === 0) return;

        // Weights are % chances per day; roll once, then pick by weight
        const total = options.reduce((s, o) => s + o[2], 0);
        let roll = Utils.random() * 100;
        if (roll >= total) return;
        const pick = options.find(o => (roll -= o[2]) < 0) || options[options.length - 1];
        const where = pick[3]();
        if (!where) return;
        const unit = new WorldUnit(pick[0], where.q, where.r);
        // Travellers set out from the town they stand in and are its people (refugees: the
        // town they flee); a war fleet's crews are the nearest port's sailors; a beast or a
        // monster is no one's
        if (WorldUnit.TRAVELER_TYPES.includes(pick[0])) this._sendOut(unit, where);
        else if (pick[0] === 'war_fleet') this._sendOut(unit, UnitCrews.nearestTown(this, where.q, where.r));
        else this.units.push(unit);
    },

    spawnUnits() {
        const settlements = this.getSettlementViews(); // read-only
        if (settlements.length < 2) return;

        // Spawn caravan
        if (this.units.filter(u => u.type === 'caravan').length < settlements.length) {
            // Trade booms put more caravans on the road
            if (Utils.random() < 0.4 * Math.max(0, 1 + WorldEvents.getModifierAnywhere(this, 'caravanFrequency'))) {
                const s1 = Utils.randPick(settlements);
                const t1 = this.getTile(s1.q, s1.r);
                if (t1) {
                    const reachable = settlements.filter(s => {
                        if (s.name === s1.name) return false;
                        const t2 = this.getTile(s.q, s.r);
                        return t2 && t2.regionId === t1.regionId;
                    });

                    if (reachable.length > 0) {
                        const s2 = Utils.randPick(reachable);
                        this._sendOut(new WorldUnit('caravan', s1.q, s1.r, s2.q, s2.r), t1.settlement);
                    }
                }
            }
        }

        // Spawn ship
        const coastalSettlements = settlements.filter(s => {
            return Hex.neighbors(s.q, s.r).some(n => {
                const nt = this.getTile(n.q, n.r);
                return nt && (nt.terrain.id === 'ocean' || nt.terrain.id === 'deep_ocean');
            });
        });
        if (coastalSettlements.length >= 2 && this.units.filter(u => u.type === 'ship').length < coastalSettlements.length * 2) {
            if (Utils.random() < 0.4) {
                const s1 = Utils.randPick(coastalSettlements);

                // Find water region for ship
                let waterRegionId = null;
                const neighbors1 = Hex.neighbors(s1.q, s1.r);
                for (const n of neighbors1) {
                    const nt = this.getTile(n.q, n.r);
                    if (nt && !nt.terrain.passable) {
                        waterRegionId = nt.regionId;
                        break;
                    }
                }

                if (waterRegionId !== null) {
                    const reachable = coastalSettlements.filter(s => {
                        if (s.name === s1.name) return false;
                        const neighbors2 = Hex.neighbors(s.q, s.r);
                        return neighbors2.some(n => {
                            const nt = this.getTile(n.q, n.r);
                            return nt && nt.regionId === waterRegionId;
                        });
                    });

                    if (reachable.length > 0) {
                        const s2 = Utils.randPick(reachable);
                        this._sendOut(new WorldUnit('ship', s1.q, s1.r, s2.q, s2.r), s1);
                    }
                }
            }
        }

        this._spawnSpecialUnits();

        // Spawn raider
        if (this.units.filter(u => u.type === 'raider').length < 8) {
            // Only spawn raiders if zoomed in enough to see them, or if camera is not defined (e.g., headless mode)
            if (!this.camera || this.camera.zoom > 0.4) {
                // Bandit uprisings and the like raise the spawn rate
                // (regional uprisings and rebellions count, and half the time
                // the new band appears near the troubled settlement)
                if (Utils.random() < 0.2 * Math.max(0, 1 + WorldEvents.getModifierAnywhere(this, 'raiderSpawnRate'))) {
                    let q = Utils.randInt(0, this.width - 1);
                    let r = Utils.randInt(0, this.height - 1);
                    const hotspots = WorldEvents.hotspots(this, 'raiderSpawnRate');
                    if (hotspots.length > 0 && Utils.random() < 0.5) {
                        const h = hotspots[Utils.randInt(0, hotspots.length - 1)];
                        q = h.q + Utils.randInt(-3, 3);
                        r = h.r + Utils.randInt(-3, 3);
                    }
                    // A law-keeping lord's wardens may put the band down at once
                    // (its men are the poor of the towns nearest where it gathers: UnitCrews.poorTownNear)
                    if (this.isPassable(q, r) && !NPCLords.suppressesRaiders(this, q, r)) {
                        this._sendOut(new WorldUnit('raider', q, r), UnitCrews.poorTownNear(this, q, r));
                    }
                }
            }
        }

        // Spawn pirate
        if (this.units.filter(u => u.type === 'pirate').length < 6) {
            if (Utils.random() < 0.1 * Math.max(0, 1 + WorldEvents.getModifierAnywhere(this, 'pirateSpawnRate'))) {
                const q = Utils.randInt(0, this.width - 1);
                const r = Utils.randInt(0, this.height - 1);
                const tile = this.getTile(q, r);
                // (its hands are the poor of the ports nearest where it puts out)
                if (tile && (tile.terrain.id === 'ocean' || tile.terrain.id === 'deep_ocean')) {
                    this._sendOut(new WorldUnit('pirate', q, r), UnitCrews.poorTownNear(this, q, r, coastalSettlements.length ? coastalSettlements : null));
                }
            }
        }

        // Spawn patrol
        if (this.units.filter(u => u.type === 'patrol').length < 4) {
            if (Utils.random() < 0.05) {
                const capital = settlements.find(s => s.type === 'capital');
                if (capital) {
                    // (men of the capital's realm's standing army; a crownless capital's own people)
                    const realm = capital.kingdom != null ? this.getKingdom(capital.kingdom) : null;
                    this._sendOut(new WorldUnit('patrol', capital.q, capital.r), capital, realm && realm.isAlive !== false && realm._militaryInit ? { realm } : {});
                }
            }
        }

        // Spawn settler
        if (this.day % 20 === 0 && Utils.random() < 0.1 && this.units.filter(u => u.type === 'settler').length < 2) {
            const s = Utils.randPick(settlements);
            this._sendOut(new WorldUnit('settler', s.q, s.r), s);
        }

        // Spawn lord parties for kingdoms that don't have one
        for (const kingdom of this.kingdoms) {
            if (!kingdom.isAlive || !kingdom.lord) continue;
            const hasLordParty = this.units.some(u => u.type === 'lord_party' && u.kingdomId === kingdom.id && !u.destroyed);
            if (!hasLordParty) {
                const capital = settlements.find(s => s.kingdom === kingdom.id && s.type === 'capital');
                if (capital) {
                    const lordUnit = new WorldUnit('lord_party', capital.q, capital.r);
                    lordUnit.kingdomId = kingdom.id;
                    lordUnit.lordName = kingdom.lord.name;
                    lordUnit.name = `${kingdom.lord.name}'s Procession`;
                    // (the household that rides with the crown is the capital's people)
                    this._sendOut(lordUnit, capital);
                }
            }
        }
    },

    /**
     * Generate random world events
     */
    generateEvents() {
        this.events = [];

        // Small chance of various events
        if (Utils.random() < 0.05) {
            const k1 = Utils.randPick(this.kingdoms.filter(k => k.isAlive));
            const k2 = Utils.randPick(this.kingdoms.filter(k => k.isAlive && k.id !== k1.id));
            if (k1 && k2) {
                const eventTypes = [
                    { text: `Tensions rise between ${k1.name} and ${k2.name} `, type: 'diplomatic' },
                    { text: `A trade agreement is signed between ${k1.name} and ${k2.name} `, type: 'trade' },
                    { text: `Border skirmish reported between ${k1.name} and ${k2.name} `, type: 'military' },
                ];
                this.events.push(Utils.randPick(eventTypes));
            }
        }

        if (Utils.random() < 0.03) {
            this.events.push({
                text: `Traveling merchants report a bountiful harvest in the ${this.season} `,
                type: 'economic'
            });
        }
    },

    /**
     * Check if a tile is passable for movement
     */
    isPassable(q, r) {
        const tile = this.getTile(q, r);
        if (!tile) return false;
        return tile.terrain.passable;
    },

    /**
     * Get all settlements in the world
     */
    getAllSettlements() {
        return this._settlementCopies(null);
    },

    /**
     * getAllSettlements().filter(s => s.kingdom === kingdomId), without
     * copying every other realm's towns. Same copies, same order.
     */
    getSettlementsOf(kingdomId) {
        return this._settlementCopies(kingdomId);
    },

    /**
     * The live settlement objects (tile.settlement, stamped with q/r) in the
     * same order as getAllSettlements — no copying. READ-ONLY use: for code
     * that only reads q/r/name/type/kingdom and goes to the tile for the rest.
     */
    getSettlementViews() {
        const positions = this._settlementPositions();
        const out = new Array(positions.length / 2);
        for (let i = 0; i < positions.length; i += 2) {
            const r = positions[i], q = positions[i + 1];
            const s = this.tiles[r][q].settlement;
            if (s.q !== q || s.r !== r) { s.q = q; s.r = r; }
            out[i / 2] = s;
        }
        return out;
    },

    /** A settlement as getAllSettlements hands it out: a fresh { q, r, ...s } copy. */
    copySettlement(s) {
        const copy = { q: s.q, r: s.r };
        for (const key in s) copy[key] = s[key];
        return copy;
    },

    /**
     * Fresh shallow copies ({ q, r, ...settlement }) of the settlements in
     * row-major order — callers may mutate them. With `kingdomId` set, only
     * that realm's. The tile scan is cached while a day is simulated.
     */
    _settlementCopies(kingdomId) {
        const positions = this._settlementPositions();
        const settlements = [];
        for (let i = 0; i < positions.length; i += 2) {
            const r = positions[i], q = positions[i + 1];
            const s = this.tiles[r][q].settlement;
            // Settlements are created without their position; code that
            // holds a tile's settlement (recruiting, resource bonuses,
            // planting contracts, NPC homes) reads settlement.q/r
            if (s.q !== q || s.r !== r) { s.q = q; s.r = r; }
            if (kingdomId !== null && s.kingdom !== kingdomId) continue;
            // = { q, r, ...s } (settlements are plain objects), but a for-in
            // copy is several times faster on their many differing shapes
            const copy = { q, r };
            for (const key in s) copy[key] = s[key];
            settlements.push(copy);
        }
        return settlements;
    },

    /**
     * Flat [r0, q0, r1, q1, ...] of the tiles holding a settlement, in
     * row-major order. Outside a day's simulation every call rescans (code
     * and tests may set tile.settlement directly). Inside advanceDay the
     * scan is reused until a settlement is founded (the founding code calls
     * invalidateSettlements) or one vanishes from its tile (checked here).
     */
    _settlementPositions() {
        const cache = this._settlementCache;
        if (cache && cache.positions) {
            const pos = cache.positions;
            let intact = true;
            for (let i = 0; i < pos.length; i += 2) {
                if (!this.tiles[pos[i]][pos[i + 1]].settlement) { intact = false; break; }
            }
            if (intact) return pos;
        }
        const positions = [];
        for (let r = 0; r < this.height; r++) {
            const row = this.tiles[r];
            for (let q = 0; q < this.width; q++) {
                if (row[q].settlement) positions.push(r, q);
            }
        }
        if (cache) cache.positions = positions;
        return positions;
    },

    /** A settlement was founded or removed: drop the cached settlement scan. */
    invalidateSettlements() {
        if (this._settlementCache) this._settlementCache.positions = null;
    },
});
