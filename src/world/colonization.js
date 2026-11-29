// ============================================
// COLONIZATION — Frontier settlements, pioneering
//   parties, indigenous populations, colony management,
//   distance-from-capital control, independence movements
// ============================================

import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Economy } from './economy.js';
import { Kingdom } from './kingdom.js';
import { Infrastructure } from '../systems/infrastructure.js';
import { WorldUnit } from './units.js';
import { KingdomBonuses } from './kingdomState.js';
import { Religion } from '../systems/religion.js';
import { FaithFollowers } from '../systems/faithFollowers.js';
import { VillageFounding } from './villageFounding.js';
import { Barter } from './barter.js';
import { MoneySupply } from './moneySupply.js';
import { TownSiting } from './townSiting.js';
import { TownGrowth } from './townGrowth.js';
import { UnitCrews } from './unitCrews.js';
import { DataLoader } from '../core/dataLoader.js';
import { SettlementMarket } from './settlementMarket.js';

const _numC = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

export const Colonization = {

    // ── Configuration ──────────────────────────

    /** Cost for the player to found a colony */
    COLONY_COST: 500,

    /**
     * Founding a village with real settlers (world/villageFounding.js,
     * systems/founding.js): data/colonization.json `founding`, installed by
     * DataLoader. Empty here: those modules fall back to their own defaults.
     */
    FOUNDING: {},

    /** Minimum distance (hexes) from ANY existing settlement to found a colony */
    MIN_SETTLEMENT_DISTANCE: 4,

    /** Minimum distance from a kingdom capital before a settlement is considered a "colony" */
    COLONY_DISTANCE_THRESHOLD: 8,

    /** Maximum loyalty before a colony is considered fully integrated (no longer a colony) */
    INTEGRATION_LOYALTY: 95,

    /** Daily loyalty decay per hex of distance beyond the threshold */
    LOYALTY_DECAY_PER_HEX: 0.04,

    /** Daily base loyalty recovery from garrison / investment */
    BASE_LOYALTY_RECOVERY: 0.1,

    /** Independence revolt threshold */
    REVOLT_LOYALTY: 15,

    /** Chance per day a colony revolts when loyalty is below threshold */
    REVOLT_CHANCE_PER_DAY: 0.03,

    /** Incentive definitions for attracting settlers */
    INCENTIVES: {
        none:          { name: 'None',          icon: '—',  desc: 'No incentives offered.',                         dailyCost: 0,  attractionBonus: 0,   setupCost: 0 },
        land_grant:    { name: 'Free Land',     icon: '🏕️', desc: 'Offer free plots of land to settlers.',           dailyCost: 3,  attractionBonus: 0.15, setupCost: 50 },
        tax_break:     { name: 'Tax Holiday',   icon: '📜', desc: 'No taxes for the first year.',                   dailyCost: 5,  attractionBonus: 0.10, setupCost: 30 },
        free_housing:  { name: 'Free Housing',  icon: '🏠', desc: 'Build shelters for incoming settlers.',          dailyCost: 8,  attractionBonus: 0.25, setupCost: 100 },
        gold_bonus:    { name: 'Settling Bonus', icon: '💰', desc: 'Pay 10g per settler who arrives.',              dailyCost: 0,  attractionBonus: 0.20, setupCost: 0, perSettlerCost: 10 },
    },

    /** Indigenous population templates */
    INDIGENOUS_TRIBES: [
        { id: 'forest_folk',    name: 'Forest Folk',    icon: '🌲', terrains: ['forest', 'dense_forest', 'woodland', 'boreal_forest', 'seasonal_forest', 'temperate_rainforest', 'tropical_rainforest'], hostility: 0.3, tradeability: 0.6 },
        { id: 'steppe_riders',  name: 'Steppe Riders',  icon: '🐎', terrains: ['plains', 'savanna', 'grassland', 'steppe'], hostility: 0.5, tradeability: 0.4 },
        { id: 'mountain_clans', name: 'Mountain Clans',  icon: '⛰️', terrains: ['mountains', 'hills', 'highland'], hostility: 0.4, tradeability: 0.3 },
        { id: 'desert_nomads',  name: 'Desert Nomads',  icon: '🏜️', terrains: ['desert', 'arid', 'mesa', 'badlands'], hostility: 0.2, tradeability: 0.7 },
        { id: 'swamp_dwellers', name: 'Swamp Dwellers', icon: '🐊', terrains: ['swamp', 'wetland', 'marsh', 'mangrove'], hostility: 0.6, tradeability: 0.2 },
        { id: 'coastal_tribes', name: 'Coastal Tribes',  icon: '🐚', terrains: ['coast', 'beach'], hostility: 0.1, tradeability: 0.8 },
        { id: 'tundra_people',  name: 'Tundra People',  icon: '❄️', terrains: ['tundra', 'snow', 'ice', 'cold_desert', 'polar'], hostility: 0.2, tradeability: 0.3 },
    ],

    /** Colonization ideology/policy templates */
    POLICIES: {
        manifest_destiny: {
            id: 'manifest_destiny',
            name: 'Manifest Destiny',
            icon: '🌅',
            description: 'Aggressive expansion — higher growth, but indigenous hostility increases.',
            expansionBonus: 1.5,
            indigenousRelation: -0.3,
            loyaltyBonus: 0.05,
            productionBonus: 0.1,
        },
        coexistence: {
            id: 'coexistence',
            name: 'Coexistence',
            icon: '🤝',
            description: 'Peaceful integration — slower growth, but indigenous trade and harmony.',
            expansionBonus: 0.8,
            indigenousRelation: 0.4,
            loyaltyBonus: 0.15,
            productionBonus: 0.0,
        },
        exploitation: {
            id: 'exploitation',
            name: 'Exploitation',
            icon: '⛏️',
            description: 'Strip resources fast — high income, but massive unrest and decay.',
            expansionBonus: 1.0,
            indigenousRelation: -0.6,
            loyaltyBonus: -0.1,
            productionBonus: 0.3,
        },
        missionary: {
            id: 'missionary',
            name: 'Missionary',
            icon: '⛪',
            description: 'Spread faith to new lands — moderate growth, high cultural influence.',
            expansionBonus: 1.0,
            indigenousRelation: 0.1,
            loyaltyBonus: 0.1,
            productionBonus: 0.05,
            // Read by Colonization.applyMissionaryWork
            missionaryWork: {
                radius: 4, tribeRelation: 0.05, tribeConversion: 0.01, tribeFollowers: 0.02,
                settlementShare: 0.002, kingdomInfluence: 0.01, kingdomPiety: 0.01, maxKingdomGain: 0.05,
            },
        },
    },


    // ── Initialization ─────────────────────────

    /**
     * Called during world generation to seed indigenous populations
     */
    initialize(world) {
        Colonization.seedIndigenousPopulations(world);
        // Give each kingdom a default colonization policy
        for (const kingdom of world.kingdoms) {
            if (!kingdom.colonization) {
                kingdom.colonization = {
                    policy: Colonization.defaultPolicy(kingdom),
                    colonies: [],          // [{q, r, name}]
                    pioneersActive: 0,
                };
            }
        }
    },

    /**
     * Scatter indigenous tribes across unclaimed wilderness
     */
    seedIndigenousPopulations(world) {
        const count = Utils.randInt(15, 30);
        let placed = 0;

        for (let attempt = 0; attempt < count * 10 && placed < count; attempt++) {
            const q = Utils.randInt(0, world.width - 1);
            const r = Utils.randInt(3, world.height - 4);
            const tile = world.getTile(q, r);
            if (!tile || !tile.terrain.passable || tile.settlement || tile.kingdom || tile.indigenous) continue;

            // Match tribe to terrain
            const matching = Colonization.INDIGENOUS_TRIBES.filter(t => t.terrains.includes(tile.terrain.id));
            if (matching.length === 0) continue;

            // Distance check from settlements
            const settlements = (world.getSettlementViews ? world.getSettlementViews() : world.getAllSettlements()); // read-only
            let tooClose = false;
            for (const s of settlements) {
                if (Hex.wrappingDistance(q, r, s.q, s.r, world.width) < 3) { tooClose = true; break; }
            }
            if (tooClose) continue;

            const tribe = Utils.randPick(matching);
            tile.indigenous = {
                tribeId: tribe.id,
                name: tribe.name,
                icon: tribe.icon,
                population: Utils.randInt(30, 200),
                hostility: tribe.hostility + Utils.randFloat(-0.1, 0.1),
                tradeability: tribe.tradeability,
                relation: 0,   // -100 (hostile) to +100 (friendly)
                discovered: false,
            };
            placed++;
        }
    },


    // ── Daily Processing ───────────────────────

    /**
     * Called each day from World.advanceDay()
     */
    processTurn(world, playerBonuses = {}, player = null) {
        const steps = Colonization.processTurnSteps(world, playerBonuses, player);
        let r = steps.next();
        while (!r.done) r = steps.next();
    },

    /** processTurn as steps, a realm's colonies a step (World.advanceDaySteps; the day run across frames). */
    *processTurnSteps(world, playerBonuses = {}, player = null) {
        // 1. Process all colonies for every kingdom
        // (the distant years, player/afterlife.js: once every realmEvery days, worked as that many)
        const D = world._distant;
        const every = D ? Math.floor(Number(D.realmEvery) || 0) : 0;
        if (!(every > 1) || world.day % every === 0) {
            for (const kingdom of world.kingdoms) {
                if (!kingdom.isAlive || !kingdom.colonization) continue;
                if (every > 1) Colonization.processKingdomColonies(kingdom, world, playerBonuses, player, every);
                else Colonization.processKingdomColonies(kingdom, world, playerBonuses, player);
                yield;
            }
        }

        // 2. The player's own villages: fed outside a realm, frontier growth, towns, budding (world/villageFounding.js)
        VillageFounding.processDay(world, player, playerBonuses);
        yield;

        // 3. Process indigenous population dynamics
        Colonization.processIndigenous(world);
        yield;

        // 4. AI kingdom colonization attempts
        Colonization.processKingdomColonization(world);
    },

    /**
     * Process colony loyalty, growth, and independence for one kingdom
     */
    /**
     * @param {Object} [playerBonuses] - { colonyGrowth, colonyLoyalty } from the
     *   player's techs, applied to the player's own colonies only
     * @param {Object} [player] - the player, whose faith the player's own
     *   Missionary colonies spread
     */
    processKingdomColonies(kingdom, world, playerBonuses = {}, player = null, days = 1) {
        if (!kingdom.colonization || !kingdom.colonization.colonies) return;
        // (`days`: the distant years — the loyalty of `days` days on one reckoning of its
        // causes; growth, missions and the roll for revolt a day at a time)
        const n = days > 1 ? Math.floor(days) : 1;

        const capitalQ = kingdom.capital ? kingdom.capital.q : 0;
        const capitalR = kingdom.capital ? kingdom.capital.r : 0;

        const toRemove = [];
        // Culture/piety the mother kingdom has gained from missions today
        const missionBudget = { gained: 0 };

        for (const colony of kingdom.colonization.colonies) {
            const tile = world.getTile(colony.q, colony.r);
            if (!tile || !tile.settlement) {
                toRemove.push(colony);
                continue;
            }

            // Ensure colony data exists on the settlement
            if (!tile.settlement.colony) {
                tile.settlement.colony = {
                    loyalty: 60,
                    foundedDay: world.day,
                    motherKingdom: kingdom.id,
                    governor: null,
                    garrisonStrength: 0,
                    indigenousRelation: 0,
                    isPlayerColony: false,
                };
            }

            const colonyData = tile.settlement.colony;
            // A colony founded with its own policy (the player's) follows it;
            // the rest follow the mother kingdom's
            const colonyPolicy = Colonization.getColonyPolicy(colonyData, kingdom);
            const dist = Hex.wrappingDistance(colony.q, colony.r, capitalQ, capitalR, world.width);

            // ── Loyalty calculation ──
            // Distance decay
            const distBeyond = Math.max(0, dist - Colonization.COLONY_DISTANCE_THRESHOLD);
            let loyaltyChange = -distBeyond * Colonization.LOYALTY_DECAY_PER_HEX;

            // Road connection bonus
            if (typeof Infrastructure !== 'undefined' && Infrastructure.hasRoadConnection(world, capitalQ, capitalR, colony.q, colony.r)) {
                loyaltyChange += 0.15;
            }

            // Garrison bonus
            loyaltyChange += Math.min(0.2, colonyData.garrisonStrength * 0.01);

            // Policy bonus
            loyaltyChange += colonyPolicy.loyaltyBonus;

            // Base recovery
            loyaltyChange += Colonization.BASE_LOYALTY_RECOVERY;

            // Population happiness factor
            if (tile.settlement.population > 500) loyaltyChange += 0.05;
            if (tile.settlement.population > 2000) loyaltyChange += 0.05;

            // Indigenous conflict penalty
            const nearbyIndigenous = Colonization.getNearbyIndigenous(world, colony.q, colony.r, 3);
            for (const ind of nearbyIndigenous) {
                if (ind.relation < -30) loyaltyChange -= 0.05;
            }
            // The colony's standing with its neighbours (shown in its panel)
            colonyData.indigenousRelation = nearbyIndigenous.length
                ? Math.round(nearbyIndigenous.reduce((sum, ind) => sum + (ind.relation || 0), 0) / nearbyIndigenous.length)
                : 0;

            if (colonyData.isPlayerColony && playerBonuses.colonyLoyalty) loyaltyChange += playerBonuses.colonyLoyalty;
            colonyData.loyalty = Utils.clamp(colonyData.loyalty + (n > 1 ? loyaltyChange * n : loyaltyChange), 0, 100);

            let revolted = false;
            for (let d = 0; d < n && !revolted; d++) {
            // ── Missionary work (the Missionary policy's cultural influence) ──
            if (colonyPolicy.missionaryWork) {
                Colonization.applyMissionaryWork(tile, colony, colonyPolicy, kingdom, world, player, missionBudget);
            } else if (colonyData.missionary) {
                delete colonyData.missionary;
            }

            // ── Colony growth ──
            if (colonyData.loyalty > 40) {
                // Player colonies with 0 population don't grow organically
                // — they need settlers recruited by the player first
                if (colonyData.isPlayerColony && tile.settlement.population < 10) {
                    // Process settler arrivals from recruitment
                    Colonization._processSettlerArrivals(tile, world);
                } else if (tile.settlement.playerFounded) {
                    // A village founded by real settlers grows by the food it
                    // grows and the frontier's rule (world/villageFounding.js),
                    // not by people from nowhere
                } else {
                    // Its own births are the food model's, as every town's (Economy._feedPopulation);
                    // what a colony has beyond them is newcomers from its mother realm — real people
                    // out of the realm's most crowded town (Colonization._colonyMigrants)
                    let growthRate = 1 + (colonyPolicy.expansionBonus - 1) * 0.5;
                    if (colonyData.isPlayerColony && playerBonuses.colonyGrowth) growthRate *= 1 + playerBonuses.colonyGrowth;
                    // Developed holdings (systems/holdings.js: markets, granaries, inns) draw more
                    const holdingGrowth = Economy.holdingFx(tile.settlement, 'growth');
                    if (holdingGrowth) growthRate *= 1 + holdingGrowth * 10;
                    Colonization._colonyMigrants(tile.settlement, world, growthRate);
                }

                // Level up
                if (tile.settlement.population > 500 && tile.settlement.level < 1) {
                    tile.settlement.level = 1;
                    tile.settlement.type = 'village';
                }
                if (tile.settlement.population > 2000 && tile.settlement.level < 2) {
                    tile.settlement.level = 2;
                    tile.settlement.type = 'town';
                    world.events.push({
                        text: `📈 The colony of ${tile.settlement.name} has grown into a town!`,
                        type: 'colonization',
                        category: 'ECONOMIC',
                    });
                }
            }

            // ── Integration check ──
            if (colonyData.loyalty >= Colonization.INTEGRATION_LOYALTY && dist <= Colonization.COLONY_DISTANCE_THRESHOLD) {
                // Fully integrated — no longer a frontier colony
                delete tile.settlement.colony;
                toRemove.push(colony);
                world.events.push({
                    text: `🏘️ ${tile.settlement.name} has been fully integrated into ${kingdom.name}.`,
                    type: 'colonization',
                    category: 'POLITICAL',
                });
                revolted = true;
                continue;
            }

            // ── Independence revolt ──
            if (colonyData.loyalty <= Colonization.REVOLT_LOYALTY && Utils.random() < Colonization.REVOLT_CHANCE_PER_DAY) {
                // Colony declares independence!
                revolted = true;
                toRemove.push(colony);
                tile.kingdom = null;
                tile.settlement.kingdom = null;
                if (tile.settlement.colony) {
                    delete tile.settlement.colony;
                }

                // Remove hex from kingdom territory
                kingdom.territory = kingdom.territory.filter(t => t.q !== colony.q || t.r !== colony.r);

                // Also liberate a small radius
                const liberatedHexes = Hex.hexesInRange(colony.q, colony.r, 2);
                for (const lh of liberatedHexes) {
                    const lt = world.getTile(lh.q, lh.r);
                    if (lt && lt.kingdom === kingdom.id) {
                        lt.kingdom = null;
                        kingdom.territory = kingdom.territory.filter(t => t.q !== Hex.wrapQ(lh.q, world.width) || t.r !== lh.r);
                    }
                }

                world.events.push({
                    text: `🔥 The colony of ${tile.settlement.name} has declared independence from ${kingdom.name}!`,
                    type: 'colonization',
                    category: 'POLITICAL',
                });

                // Notify player if it was their colony
                if (colonyData.isPlayerColony) {
                    world.events.push({
                        text: `⚠️ Your colony, ${tile.settlement.name}, has broken away!`,
                        type: 'colonization',
                        category: 'POLITICAL',
                    });
                }
            }
            }
        }

        // Clean up removed colonies
        kingdom.colonization.colonies = kingdom.colonization.colonies.filter(c => !toRemove.includes(c));
    },

    /**
     * Process indigenous populations — growth, interaction, discovery
     */
    processIndigenous(world) {
        for (let r = 0; r < world.height; r++) {
            for (let q = 0; q < world.width; q++) {
                const tile = world.tiles[r][q];
                if (!tile.indigenous) continue;

                const ind = tile.indigenous;

                // Slow population growth
                if (ind.population < 500 && Utils.random() < 0.05) {
                    ind.population += Utils.randInt(1, 5);
                }

                // Check for nearby kingdom encroachment
                const neighbors = Hex.neighbors(q, r);
                let encroached = false;
                for (const n of neighbors) {
                    const nt = world.getTile(n.q, n.r);
                    if (nt && nt.kingdom) {
                        encroached = true;
                        const kingdom = world.getKingdom(nt.kingdom);
                        if (kingdom) {
                            const policy = Colonization.POLICIES[kingdom.colonization?.policy || 'coexistence'];
                            ind.relation += policy.indigenousRelation * 0.1;
                            ind.relation = Utils.clamp(ind.relation, -100, 100);
                        }
                        break;
                    }
                }

                // Hostile indigenous may attack nearby colonies — fierce peoples
                // (high temperament) take less provocation than peaceful ones
                if (encroached && Colonization.getTribeHostility(ind) >= Colonization.TRIBE_RAID_HOSTILITY && Utils.random() < 0.02) {
                    // Find nearest colony settlement
                    for (const n of neighbors) {
                        const nt = world.getTile(n.q, n.r);
                        if (nt && nt.settlement && nt.settlement.colony) {
                            const damage = Utils.randInt(5, 20);
                            nt.settlement.population = Math.max(10, nt.settlement.population - damage);
                            nt.settlement.colony.loyalty -= Utils.randInt(3, 8);
                            world.events.push({
                                text: `🏹 ${ind.name} raided the colony of ${nt.settlement.name}! ${damage} colonists lost.`,
                                type: 'colonization',
                                category: 'MILITARY',
                            });
                            break;
                        }
                    }
                }

                // Displacement — if tile gets claimed, tribe shrinks or migrates
                if (tile.kingdom) {
                    ind.population -= Utils.randInt(1, 3);
                    if (ind.population <= 0) {
                        delete tile.indigenous;
                    }
                }
            }
        }
    },


    // ── AI Kingdom Colonization ────────────────

    /**
     * AI kingdoms may send pioneer parties to colonize distant unclaimed land
     * (every ~15 days, 20% chance each).
     */
    processKingdomColonization(world) {
        for (const kingdom of world.kingdoms) {
            if (!kingdom.isAlive || !kingdom.capital) continue;
            Colonization._ensureKingdomColonization(kingdom);
            if (world.day % 15 !== 0 || Utils.random() > 0.20) continue;
            Colonization.launchKingdomPioneers(kingdom, world);
        }
    },

    _ensureKingdomColonization(kingdom) {
        if (!kingdom.colonization) {
            kingdom.colonization = { policy: Colonization.defaultPolicy(kingdom), colonies: [], pioneersActive: 0 };
        }
        return kingdom.colonization;
    },

    /** A realm's colonial policy by temperament: religious realms send missions. */
    defaultPolicy(kingdom) {
        const traits = (kingdom && kingdom.traits) || [];
        return traits.includes('religious') && Colonization.POLICIES.missionary ? 'missionary' : 'coexistence';
    },

    /**
     * One kingdom tries to send a pioneer party now (no schedule roll) — the
     * daily sweep above and an NPC lord's 'colonize' goal both use it.
     * Returns the settler unit, or null when the realm can't or finds no site.
     */
    launchKingdomPioneers(kingdom, world) {
        if (!kingdom || !kingdom.isAlive || !kingdom.capital) return null;
        Colonization._ensureKingdomColonization(kingdom);

        // Only if kingdom is stable enough
        if (kingdom.treasury < 300 || kingdom.military < 100) return null;
        if (kingdom.colonization.colonies.length >= 5) return null; // max 5 AI colonies
        // (the parties still out: counted off the map, so one lost on the road —
        // slain, turned back, aged out — never holds a place for good)
        kingdom.colonization.pioneersActive = Colonization.pioneersOut(kingdom, world);
        if (kingdom.colonization.pioneersActive >= 2) return null;

        // Find a target: unclaimed passable tile far from capital but reachable.
        // Explorer rulers (visionRadius) scout further and survey more sites.
        const vision = Math.max(0, KingdomBonuses.get(kingdom, 'visionRadius'));
        const targetDist = Utils.randInt(10, Math.round(20 * (1 + vision)));
        const attempts = Math.round(40 * (1 + vision));
        let bestTarget = null;
        let bestScore = -Infinity;
        // Since terrainGen 16 the pioneers also weigh where a town would grow
        // (world/townSiting.js, read as the land is now), and settle on the best
        // such hex near their pick; the dice are drawn as before.
        const sited = TownSiting.forWorld(world);
        const PF = sited ? TownSiting.founded('pioneer') : {};
        const siteW = Number.isFinite(PF.siteWeight) ? PF.siteWeight : 5;
        const settlements = (world.getSettlementViews ? world.getSettlementViews() : world.getAllSettlements()); // read-only
        // (the pioneers' reckoning of an open hex, or null when it is not for them)
        const reckon = (wq, tr) => {
            if (tr < 3 || tr >= world.height - 3) return null;
            const tile = world.getTile(wq, tr);
            if (!tile || !tile.terrain.passable || tile.settlement || tile.kingdom) return null;

            // Score by resources, distance from others
            const minDist = settlements.reduce((min, s) => Math.min(min, Hex.wrappingDistance(wq, tr, s.q, s.r, world.width)), Infinity);
            if (minDist < Colonization.MIN_SETTLEMENT_DISTANCE) return null;

            let score = minDist * 2;
            if (tile.resource) score += 30;
            const nearbyRes = Economy.getNearbyResources(wq, tr, world, 3);
            score += nearbyRes.length * 10;
            let site = 0;
            if (sited) {
                site = sited.live(wq, tr, 'village');
                if (!Number.isFinite(site)) return null;
                score += siteW * site;
            }
            return { score, site };
        };

        for (let attempt = 0; attempt < attempts; attempt++) {
            const angle = Utils.random() * Math.PI * 2;
            const tq = Math.round(kingdom.capital.q + Math.cos(angle) * targetDist);
            const tr = Math.round(kingdom.capital.r + Math.sin(angle) * targetDist * 0.75);
            const wq = Hex.wrapQ(tq, world.width);
            const v = reckon(wq, tr);
            if (!v) continue;

            if (v.score > bestScore) {
                bestScore = v.score;
                bestTarget = { q: wq, r: tr, site: v.site };
            }
        }

        if (sited && bestTarget) {
            const refine = Number.isFinite(PF.refine) ? PF.refine : 2;
            for (const h of Hex.hexesInRange(bestTarget.q, bestTarget.r, refine)) {
                const wq = Hex.wrapQ(h.q, world.width);
                if (wq === bestTarget.q && h.r === bestTarget.r) continue;
                const v = reckon(wq, h.r);
                if (v && v.score > bestScore) { bestScore = v.score; bestTarget = { q: wq, r: h.r, site: v.site }; }
            }
            if (bestTarget.site < (Number.isFinite(PF.minScore) ? PF.minScore : -1)) return null;
        }
        if (!bestTarget) return null;

        // Spawn a pioneer settler unit
        const settler = new WorldUnit('settler', kingdom.capital.q, kingdom.capital.r, bestTarget.q, bestTarget.r);
        settler.name = `${kingdom.name.split(' ').pop()} Pioneers`;
        settler.kingdomId = kingdom.id;
        settler.isPioneer = true;
        // The pioneers are the capital's people, their grain and tools its market's
        // (world/unitCrews.js): a capital that can spare no one sends no one
        const capTile = world.getTile(kingdom.capital.q, kingdom.capital.r);
        const capTown = capTile && capTile.settlement;
        if (!capTown) return null;
        if (capTown.q !== kingdom.capital.q || capTown.r !== kingdom.capital.r) { capTown.q = Hex.wrapQ(kingdom.capital.q, world.width); capTown.r = kingdom.capital.r; }
        if (!(UnitCrews.draw(world, settler, capTown) > 0)) return null;
        world.units.push(settler);

        kingdom.colonization.pioneersActive++;
        // (the crown's 200g goes with the pioneers, and is spent where they settle)
        const outfit = Math.min(200, Math.max(0, Number(kingdom.treasury) || 0));
        kingdom.treasury -= outfit;
        settler.inventory.gold = (Number(settler.inventory.gold) || 0) + outfit;

        world.events.push({
            text: `🚩 ${kingdom.name} has sent pioneers to colonize distant lands!`,
            type: 'colonization',
            category: 'POLITICAL',
        });
        return settler;
    },


    // ── Player Colonization Logic ──────────────

    /**
     * Check if the player can found a colony at (q, r)
     */
    canPlayerFoundColony(player, tile, world, q, r, opts = {}) {
        const cost = Number.isFinite(opts.cost) ? opts.cost : Colonization.COLONY_COST;
        if (!tile.terrain.passable) return { can: false, reason: 'Impassable terrain.' };
        if (tile.settlement) return { can: false, reason: 'A settlement already exists here.' };
        if (tile.playerProperty) return { can: false, reason: 'You already have a property here.' };
        if (player.gold < cost) return { can: false, reason: `Requires ${cost} gold.` };

        // Distance from existing settlements
        const settlements = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : world.getAllSettlements();
        for (const s of settlements) {
            if (Hex.wrappingDistance(q, r, s.q, s.r, world.width) < Colonization.MIN_SETTLEMENT_DISTANCE) {
                return { can: false, reason: 'Too close to an existing settlement.' };
            }
        }

        return { can: true };
    },

    /**
     * Who the price of a colony is paid to: the realm whose land it is (a
     * land grant, into its treasury) when the player is sworn to it and the
     * realm keeps coin; otherwise the nearest town (the hands, carts and
     * timber hired there: its purse, or its market in kind if it barters).
     * → { kingdom } | { town } | null
     */
    _colonyPayee(world, player, tile) {
        const liege = player && player.allegiance ? world.getKingdom(player.allegiance) : null;
        if (liege && liege.isAlive && (!tile.kingdom || tile.kingdom === liege.id) && !Barter.active(world)) return { kingdom: liege };
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : world.getAllSettlements();
        let best = null, bestD = Infinity;
        for (const v of views) {
            const d = Hex.wrappingDistance(tile.q, tile.r, v.q, v.r, world.width);
            if (d >= bestD || (v.q === tile.q && v.r === tile.r)) continue;
            const t = world.getTile(v.q, v.r);
            if (t && t.settlement) { best = t.settlement; bestD = d; }
        }
        return best ? { town: best } : null;
    },

    /** Pay `cost` for a colony to its payee (see _colonyPayee): coin into a purse, goods into a barter town's market */
    _payForColony(world, player, tile, cost) {
        if (!(cost > 0)) return null;
        const payee = Colonization._colonyPayee(world, player, tile);
        if (payee && payee.town && Barter.active(world, payee.town) && Barter.installed(player)) {
            Barter.pay(player, cost, payee.town);
            return payee;
        }
        player.gold -= cost;
        if (payee && payee.kingdom) payee.kingdom.treasury = (Number(payee.kingdom.treasury) || 0) + cost;
        else if (payee && payee.town) {
            Economy.initSettlement(payee.town);
            payee.town.economy.gold = (Number(payee.town.economy.gold) || 0) + cost;
        }
        return payee;
    },

    /**
     * Found a colony for the player. opts: { cost (default COLONY_COST),
     * firstColonists (default 5: hands from the nearest town with people to
     * spare, already on their way; 0 for none) }
     */
    foundPlayerColony(player, tile, world, q, r, name, policyId, opts = {}) {
        const cost = Number.isFinite(opts.cost) ? opts.cost : Colonization.COLONY_COST;
        const check = Colonization.canPlayerFoundColony(player, tile, world, q, r, { cost });
        if (!check.can) return { success: false, reason: check.reason };

        const policy = Colonization.POLICIES[policyId] || Colonization.POLICIES.coexistence;

        // The price goes to someone: the liege's treasury or the nearest town
        const payee = Colonization._payForColony(world, player, tile, cost);

        // Create the settlement
        const colonyName = name || Kingdom.generateCityName(
            player.allegiance ? (world.getKingdom(player.allegiance)?.culture || 'Imperial') : 'Imperial',
            world,
        );

        tile.settlement = {
            type: 'village',
            name: colonyName,
            population: 0,
            level: 0,
            kingdom: player.allegiance || null,
            founded: world.day,
        };
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();

        Economy.initSettlement(tile.settlement, { fresh: true });

        // Set colony data on the settlement
        tile.settlement.colony = {
            loyalty: 70,
            foundedDay: world.day,
            motherKingdom: player.allegiance || null,
            governor: player.name,
            garrisonStrength: Math.min(20, player.army ? player.army.length : 0),
            indigenousRelation: 0,
            isPlayerColony: true,
            policy: policyId,
            // Recruitment tracking
            recruitment: {
                recruited: 0,        // settlers recruited via word-of-mouth
                enRoute: 0,          // settlers currently traveling
                incentive: 'none',   // none, land_grant, tax_break, free_housing, gold_bonus
                incentiveCost: 0,    // daily cost of active incentive
                signboard: false,    // whether a signboard has been posted
                reputation: 0,       // word-of-mouth reputation (0-100)
                lastRecruitDay: 0,   // last day player recruited at another settlement
            },
        };

        // Claim territory for the player's kingdom if aligned
        if (player.allegiance) {
            tile.kingdom = player.allegiance;
            const kingdom = world.getKingdom(player.allegiance);
            if (kingdom) {
                kingdom.territory.push({ q, r });
                if (!kingdom.colonization) kingdom.colonization = { policy: policyId, colonies: [], pioneersActive: 0 };
                kingdom.colonization.colonies.push({ q, r, name: colonyName });

                // Also claim some neighboring hexes
                const claimRadius = 1;
                const neighbors = Hex.hexesInRange(q, r, claimRadius);
                for (const n of neighbors) {
                    const nt = world.getTile(n.q, n.r);
                    if (nt && nt.terrain.passable && !nt.kingdom && !nt.settlement) {
                        nt.kingdom = player.allegiance;
                        const wq = Hex.wrapQ(n.q, world.width);
                        kingdom.territory.push({ q: wq, r: n.r });
                    }
                }
            }
        }

        // Track as player property too
        if (!player.colonies) player.colonies = [];
        player.colonies.push({ q, r, name: colonyName, foundedDay: world.day });

        // Interact with indigenous
        const nearbyIndigenous = Colonization.getNearbyIndigenous(world, q, r, 4);
        for (const ind of nearbyIndigenous) {
            ind.relation += policy.indigenousRelation * 20;
            ind.relation = Utils.clamp(ind.relation, -100, 100);
            ind.discovered = true;
        }

        // The first hands come from a real town: the nearest with people to spare
        const first = Number.isFinite(opts.firstColonists) ? opts.firstColonists : 5;
        let firstColonists = 0;
        if (first > 0) {
            const donor = Colonization._settlerDonor(tile, world);
            if (donor) {
                firstColonists = Math.min(first, Math.max(0, donor.population - 50));
                donor.population -= firstColonists;
                const rec = tile.settlement.colony.recruitment;
                rec.enRoute += firstColonists;
                rec.recruited += firstColonists;
            }
        }

        return {
            success: true, name: colonyName, nearbyTribes: nearbyIndigenous.length, firstColonists,
            paidTo: payee ? (payee.kingdom ? payee.kingdom.name : payee.town.name) : null,
        };
    },

    /**
     * Process daily settler arrivals for a player colony
     */
    /**
     * A colony's incentive spending (timber and stores for the free land and housing,
     * the settling bonus sent home): out of its purse — what it holds — into the
     * nearest other town that keeps coin, where it is spent. → what was paid
     */
    _colonySpends(world, tile, amount) {
        const s = tile && tile.settlement;
        if (!s || !s.economy || !(amount > 0)) return 0;
        const paid = Math.min(Math.max(0, Number(s.economy.gold) || 0), amount);
        if (!(paid > 0)) return 0;
        let to = null, best = Infinity;
        const views = world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        for (const v of views) {
            if (!v || (v.q === tile.q && v.r === tile.r)) continue;
            const t = world.getTile(v.q, v.r);
            const o = t && t.settlement;
            if (!o || o === s || o.inKind || !o.economy || !Number.isFinite(o.economy.gold)) continue;
            const d = Hex.wrappingDistance(tile.q, tile.r, v.q, v.r, world.width);
            if (d < best) { best = d; to = o; }
        }
        // (no other town that keeps coin: it is spent among the colony's own people)
        if (!to) return 0;
        s.economy.gold = Math.round((s.economy.gold - paid) * 100) / 100;
        Economy.payTown(to, paid);
        return paid;
    },

    /**
     * Settlers on the road to one of the player's colonies come in, a few a day,
     * whatever the colony's size or loyalty: they have left their old town and
     * were paid to come (recruitSettlers), so they always arrive. Run daily for
     * every colony the player holds (VillageFounding.processDay).
     * → how many arrived today
     */
    _deliverSettlers(tile, world) {
        const s = tile && tile.settlement;
        const rec = s && s.colony && s.colony.recruitment;
        if (!rec || !(rec.enRoute > 0)) return 0;
        // A day's walk brings in a party: a third of those on the road (at least 1, 1–3 for a few)
        const party = rec.enRoute <= 3 ? Utils.randInt(1, 3) : Math.max(3, Math.ceil(rec.enRoute / 3));
        const arriving = Math.min(rec.enRoute, party);
        s.population = (s.population || 0) + arriving;
        rec.enRoute -= arriving;
        rec.arrived = (rec.arrived || 0) + arriving;
        // (no room for them yet: they camp at the village's edge and build, systems/arrivalCamps.js)
        TownGrowth.noteArrival(s, arriving, world && Number.isFinite(world.day) ? world.day : 0, 'recruited settlers', 'colonists');
        // Per-settler cost for gold_bonus incentive
        if (rec.incentive === 'gold_bonus') {
            const incentiveDef = Colonization.INCENTIVES.gold_bonus;
            // Out of the colony's purse, to the newcomers — who send it home to their kin
            Colonization._colonySpends(world, tile, arriving * (incentiveDef.perSettlerCost || 10));
        }
        if (Array.isArray(world.events)) {
            world.events.push({ category: 'colony', text: `🎒 ${arriving} settler${arriving === 1 ? '' : 's'} reached ${s.name || 'your colony'}${rec.enRoute > 0 ? ` (${rec.enRoute} still on the road)` : ''}.`, impact: 'positive', day: world.day });
        }
        return arriving;
    },

    /** data/colonization.json `migrants` (newcomers to a colony out of its mother realm). */
    _migrantsCfg() {
        const gd = DataLoader._gamedata;
        return { chance: 0.1, max: 5, untilPop: 2000, ...((gd && gd.colonization && gd.colonization.migrants) || {}) };
    },

    /**
     * Newcomers to a colony out of its mother realm: on a day the roll comes
     * up (`chance`), 1..max×rate people leave the realm's most crowded town that
     * can spare them (UnitCrews.spare, colonies aside) for the colony — until
     * the colony is `untilPop` strong, after which it grows by its own births.
     * A colony with no living mother realm draws no one. → people moved
     */
    _colonyMigrants(s, world, rate = 1) {
        const M = Colonization._migrantsCfg();
        if (!s || !s.colony || _numC(s.population) >= _numC(M.untilPop, 2000)) return 0;
        const mother = s.colony.motherKingdom != null && world.getKingdom ? world.getKingdom(s.colony.motherKingdom) : null;
        if (!mother || mother.isAlive === false) return 0;
        if (!(Utils.random() < _numC(M.chance, 0.1))) return 0;
        let from = null;
        for (const t of (world.getSettlementViews ? world.getSettlementViews() : [])) {
            if (!t || t === s || t.kingdom !== mother.id || t.colony) continue;
            if (!from || _numC(t.population) > _numC(from.population)) from = t;
        }
        if (!from) return 0;
        const n = Math.min(UnitCrews.spare(from), Utils.randInt(1, Math.max(1, Math.ceil(_numC(M.max, 5) * Math.max(0, rate)))));
        if (!(n > 0)) return 0;
        from.population = _numC(from.population) - n;
        s.population = _numC(s.population) + n;
        TownGrowth.noteArrival(s, n, Number.isFinite(world.day) ? world.day : 0, from.name || null, 'colonists');
        return n;
    },

    _processSettlerArrivals(tile, world) {
        const colony = tile.settlement.colony;
        if (!colony || !colony.recruitment) return;

        const rec = colony.recruitment;

        // (settlers on the road come in by _deliverSettlers, every day for every colony)

        // Passive attraction from signboard + reputation + incentives
        let arrivalChance = 0;

        // Signboard: very small trickle
        if (rec.signboard) arrivalChance += 0.05;

        // Reputation from word-of-mouth (0-100 → 0-0.3)
        arrivalChance += (rec.reputation || 0) * 0.003;

        // Incentive bonus
        const incentiveDef = Colonization.INCENTIVES[rec.incentive] || Colonization.INCENTIVES.none;
        arrivalChance += incentiveDef.attractionBonus;

        // A Tavern and Inn (systems/holdings.js) keeps passing travellers
        arrivalChance += Economy.holdingFx(tile.settlement, 'settlers');

        // Reputation decays slowly
        if (rec.reputation > 0) {
            rec.reputation = Math.max(0, rec.reputation - 0.3);
        }

        // Daily incentive cost (deducted from colony treasury)
        if (incentiveDef.dailyCost > 0 && tile.settlement.economy) Colonization._colonySpends(world, tile, incentiveDef.dailyCost);

        // Roll for passive settlers: they leave the nearest town with people
        // to spare (none near enough, none come)
        if (arrivalChance > 0 && Utils.random() < arrivalChance) {
            const donor = Colonization._settlerDonor(tile, world);
            if (donor) {
                const settlers = Math.min(Utils.randInt(1, 3), Math.max(0, donor.population - 50));
                donor.population -= settlers;
                rec.enRoute += settlers;
            }
        }

        // Milestone: first 10 settlers
        if (tile.settlement.population >= 10 && !colony._firstSettlersMilestone) {
            colony._firstSettlersMilestone = true;
            world.events.push({
                text: `🏘️ ${tile.settlement.name} now has enough settlers to function as a small hamlet!`,
                type: 'colonization',
                category: 'ECONOMIC',
            });
        }
    },

    /**
     * The town passing settlers come from: the nearest within 15 hexes on the
     * same land with more than 100 people (the live settlement), or null.
     */
    _settlerDonor(tile, world) {
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : world.getAllSettlements();
        let best = null, bestD = Infinity;
        for (const v of views) {
            if (v.q === tile.q && v.r === tile.r) continue;
            const d = Hex.wrappingDistance(tile.q, tile.r, v.q, v.r, world.width);
            if (d > 15 || d >= bestD) continue;
            const t = world.getTile(v.q, v.r);
            if (!t || !t.settlement || !(t.settlement.population > 100)) continue;
            if (t.regionId != null && tile.regionId != null && t.regionId !== tile.regionId) continue;
            best = t.settlement; bestD = d;
        }
        return best;
    },

    /**
     * Recruit settlers from another settlement to a player colony
     */
    recruitSettlers(player, sourceTile, targetColony, world, amount, method) {
        if (!player || !sourceTile.settlement || !targetColony.settlement?.colony) {
            return { success: false, reason: 'Invalid source or target.' };
        }

        const colony = targetColony.settlement.colony;
        if (!colony.recruitment) {
            colony.recruitment = { recruited: 0, enRoute: 0, incentive: 'none', incentiveCost: 0, signboard: false, reputation: 0, lastRecruitDay: 0 };
        }

        const rec = colony.recruitment;
        const sourcePop = sourceTile.settlement.population;

        // Can only recruit a small fraction of the source settlement
        const maxRecruit = Math.max(1, Math.floor(sourcePop * 0.02)); // 2% max
        const actual = Math.min(amount, maxRecruit);

        if (actual <= 0) {
            return { success: false, reason: 'This settlement is too small to spare any people.' };
        }

        let goldCost = 0;
        let karmaChange = 0;
        let renownChange = 0;

        if (method === 'persuade') {
            // Free but limited, charisma-dependent
            goldCost = 0;
            karmaChange = 1;
            renownChange = 2;
        } else if (method === 'hire') {
            // Pay settlers to move — 15g per person
            goldCost = actual * 15;
            if (player.gold < goldCost) {
                return { success: false, reason: `Not enough gold. Need ${goldCost}g to hire ${actual} settlers.` };
            }
        } else if (method === 'promise') {
            // Promise prosperity — builds reputation but can backfire
            goldCost = 0;
            karmaChange = -1; // slightly dubious
            renownChange = 3;
        }

        // Deduct and apply (the hired settlers carry their pay to the colony and spend it there)
        if (goldCost > 0) { player.gold -= goldCost; Economy.payTown(targetColony.settlement, goldCost); }
        player.karma = (player.karma || 0) + karmaChange;
        player.renown = (player.renown || 0) + renownChange;
        sourceTile.settlement.population -= actual;
        rec.enRoute += actual;
        rec.recruited += actual;
        rec.reputation = Math.min(100, (rec.reputation || 0) + actual * 5 + 5);
        rec.lastRecruitDay = world.day;

        // 2 AP cost
        player.actionPoints = Math.max(0, (player.actionPoints || 0) - 2);

        return {
            success: true,
            recruited: actual,
            goldSpent: goldCost,
            colonyName: targetColony.settlement.name,
            enRoute: rec.enRoute,
        };
    },

    /**
     * Set an incentive for a player colony
     */
    setColonyIncentive(player, tile, incentiveId) {
        if (!tile.settlement?.colony?.recruitment) return { success: false, reason: 'Not a valid colony.' };
        const inc = Colonization.INCENTIVES[incentiveId];
        if (!inc) return { success: false, reason: 'Unknown incentive type.' };

        if (inc.setupCost > 0 && player.gold < inc.setupCost) {
            return { success: false, reason: `Need ${inc.setupCost}g to set up ${inc.name}.` };
        }

        // (spent on the colony's hands and stores: into its purse)
        if (inc.setupCost > 0) { player.gold -= inc.setupCost; Economy.payTown(tile.settlement, inc.setupCost); }

        tile.settlement.colony.recruitment.incentive = incentiveId;
        tile.settlement.colony.recruitment.incentiveCost = inc.dailyCost;

        return { success: true, incentive: inc };
    },

    /**
     * Post a signboard at the colony to attract passing travelers
     */
    postSignboard(player, tile) {
        if (!tile.settlement?.colony?.recruitment) return { success: false, reason: 'Not a valid colony.' };
        if (tile.settlement.colony.recruitment.signboard) return { success: false, reason: 'Signboard already posted.' };

        const cost = 20;
        if (player.gold < cost) return { success: false, reason: `Need ${cost}g to post a signboard.` };

        player.gold -= cost;
        Economy.payTown(tile.settlement, cost); // (the sign-painter and the timber: the colony's purse)
        tile.settlement.colony.recruitment.signboard = true;
        return { success: true };
    },

    /** One day of a founding party's walk (WorldUnit.updateSettler → world/villageFounding.js) */
    expeditionDay(settler, world, player = null) {
        VillageFounding.travel(settler, world, player);
    },

    /**
     * Process player's pioneer settler arriving at destination
     * (called from World.processUnits when a settler with isPlayerPioneer arrives)
     */
    onPioneerArrival(settler, world, player) {
        // A founding party of real settlers (world/villageFounding.js)
        if (settler.expedition) { VillageFounding.arrive(settler, world, player); return; }
        const tile = world.getTile(settler.q, settler.r);
        if (!tile || tile.settlement) return;
        // (the pioneers who came are the colony: a party of no one founds nothing)
        const people = Math.max(0, Math.floor(Number(settler.population) || 0));
        if (!(people > 0)) return;

        const name = Kingdom.generateCityName(
            player && player.allegiance ? (world.getKingdom(player.allegiance)?.culture || 'Imperial') : 'Imperial',
            world,
        );

        tile.settlement = {
            type: 'village',
            name: name,
            population: people,
            level: 0,
            kingdom: settler.ownerAllegiance || null,
            founded: world.day,
        };
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();

        Economy.initSettlement(tile.settlement, { fresh: true });

        tile.settlement.colony = {
            loyalty: 60,
            foundedDay: world.day,
            motherKingdom: settler.ownerAllegiance || null,
            governor: null,
            garrisonStrength: 0,
            indigenousRelation: 0,
            isPlayerColony: true,
            policy: 'coexistence',
        };

        if (settler.ownerAllegiance) {
            tile.kingdom = settler.ownerAllegiance;
            const kingdom = world.getKingdom(settler.ownerAllegiance);
            if (kingdom) {
                kingdom.territory.push({ q: settler.q, r: settler.r });
                if (!kingdom.colonization) kingdom.colonization = { policy: 'coexistence', colonies: [], pioneersActive: 0 };
                kingdom.colonization.colonies.push({ q: settler.q, r: settler.r, name });
            }
        }

        if (player) {
            if (!player.colonies) player.colonies = [];
            player.colonies.push({ q: settler.q, r: settler.r, name, foundedDay: world.day });
        }

        world.events.push({
            text: `🏘️ Your pioneers have established the colony of ${name}!`,
            type: 'colonization',
            category: 'ECONOMIC',
        });
    },


    // ── AI Pioneer Settler Arrival ─────────────

    /**
     * Called when an AI kingdom's pioneer settler arrives
     */
    onKingdomPioneerArrival(settler, world) {
        const tile = world.getTile(settler.q, settler.r);
        const kingdom = world.getKingdom(settler.kingdomId);
        // The colony is the pioneers who came, no one else (none came: none founds it)
        const people = Math.max(0, Math.floor(Number(settler.population) || 0));
        if (!tile || tile.settlement || !tile.terrain || !tile.terrain.passable
            || !kingdom || !kingdom.isAlive || !(people > 0)) {
            Colonization._pioneersTurnBack(settler, kingdom);
            return;
        }

        const name = Kingdom.generateCityName(kingdom.culture, world);

        tile.settlement = {
            type: 'village',
            name: name,
            population: people,
            level: 0,
            kingdom: kingdom.id,
            founded: world.day,
            foundedDay: world.day,
        };
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();

        Economy.initSettlement(tile.settlement, { fresh: true });
        // (its granary and stalls hold what the pioneers carried out of the capital, nothing more)
        if (settler.crewFrom) UnitCrews.foundWith(settler, tile.settlement);

        tile.settlement.colony = {
            loyalty: 55,
            foundedDay: world.day,
            motherKingdom: kingdom.id,
            governor: null,
            garrisonStrength: Math.floor(kingdom.military * 0.02),
            indigenousRelation: 0,
            isPlayerColony: false,
            policy: kingdom.colonization?.policy || 'coexistence',
        };

        // Claim territory
        tile.kingdom = kingdom.id;
        kingdom.territory.push({ q: settler.q, r: settler.r });

        const claimRadius = 1;
        const neighbors = Hex.hexesInRange(settler.q, settler.r, claimRadius);
        for (const n of neighbors) {
            const nt = world.getTile(n.q, n.r);
            if (nt && nt.terrain.passable && !nt.kingdom && !nt.settlement) {
                nt.kingdom = kingdom.id;
                const wq = Hex.wrapQ(n.q, world.width);
                kingdom.territory.push({ q: wq, r: n.r });
            }
        }

        if (!kingdom.colonization) kingdom.colonization = { policy: 'coexistence', colonies: [], pioneersActive: 0 };
        kingdom.colonization.colonies.push({ q: settler.q, r: settler.r, name });
        kingdom.colonization.pioneersActive = Math.max(0, kingdom.colonization.pioneersActive - 1);

        world.events.push({
            text: `🏘️ ${kingdom.name} has established the colony of ${name} in distant lands!`,
            type: 'colonization',
            category: 'POLITICAL',
        });

        // Indigenous interaction
        const policy = Colonization.POLICIES[kingdom.colonization?.policy || 'coexistence'];
        const nearbyIndigenous = Colonization.getNearbyIndigenous(world, settler.q, settler.r, 4);
        for (const ind of nearbyIndigenous) {
            ind.relation += policy.indigenousRelation * 20;
            ind.relation = Utils.clamp(ind.relation, -100, 100);
        }
    },


    // ── Helpers ────────────────────────────────

    /** A realm's pioneer parties still on the map. */
    pioneersOut(kingdom, world) {
        if (!kingdom || !world || !Array.isArray(world.units)) return 0;
        let n = 0;
        for (const u of world.units) if (u && u.isPioneer && !u.destroyed && u.kingdomId === kingdom.id) n++;
        return n;
    },

    /**
     * A pioneer party that founds nothing turns back: its place among the
     * realm's parties out is freed, its people walk home to the town they left
     * (UnitCrews.settle, `homeward`), and the crown's outfit goes back into
     * the treasury it came from (a fallen realm's: to the town they reach).
     */
    _pioneersTurnBack(settler, kingdom) {
        if (!settler) return;
        settler.homeward = true;
        if (kingdom && kingdom.colonization) {
            kingdom.colonization.pioneersActive = Math.max(0, (Number(kingdom.colonization.pioneersActive) || 0) - 1);
        }
        const inv = settler.inventory;
        if (kingdom && kingdom.isAlive && inv && Number(inv.gold) > 0) {
            kingdom.treasury = (Number(kingdom.treasury) || 0) + Number(inv.gold);
            inv.gold = 0;
        }
    },

    /**
     * Get indigenous populations near a hex
     */
    /**
     * A Missionary colony's daily cultural influence (policy.missionaryWork):
     *  - tribes within `radius` warm to the newcomers (+tribeRelation/day) and
     *    gradually take up their faith (ind.converted, ind.faith);
     *  - the player's own missionary colonies spread the player's religion:
     *    nearby settlements' share of the faith grows (Religion.addPresence)
     *    and converted tribesfolk join as followers;
     *  - the mother kingdom gains cultural influence and piety (at most
     *    maxKingdomGain a day from all its missions).
     * The summary lands in colony.missionary for the colony panel.
     */
    applyMissionaryWork(tile, colony, policy, kingdom, world, player = null, budget = null) {
        const mw = policy && policy.missionaryWork;
        const colonyData = tile && tile.settlement && tile.settlement.colony;
        if (!mw || !colonyData) return null;
        const religion = colonyData.isPlayerColony && player && player.religion ? player.religion : null;
        const faithName = religion ? religion.name : (kingdom && kingdom.religion ? kingdom.religion.name : null);
        const out = { tribes: 0, settlements: 0, followers: 0, faith: faithName };

        for (const h of Hex.hexesInRange(colony.q, colony.r, mw.radius || 0)) {
            const t = world.getTile(h.q, h.r);
            if (!t) continue;
            const ind = t.indigenous;
            if (ind) {
                out.tribes++;
                ind.relation = Utils.clamp((ind.relation || 0) + (mw.tribeRelation || 0), -100, 100);
                if (faithName) {
                    if (!ind.faith || (ind.converted || 0) < 0.25) ind.faith = faithName;
                    if (ind.faith === faithName) {
                        ind.converted = Math.min(1, (ind.converted || 0) + (mw.tribeConversion || 0) * (1 - (ind.converted || 0)));
                        ind.converted = Math.round(ind.converted * 10000) / 10000;
                        if (religion) out.followers += (ind.population || 0) * (mw.tribeFollowers || 0);
                    }
                }
            }
            if (religion && t.settlement && t.settlement.population > 0) {
                FaithFollowers.convert(world, religion, FaithFollowers.townAt(t), mw.settlementShare || 0);
                out.settlements++;
            }
        }

        // Converted tribesfolk join the player's faith (fractions carry over)
        let joined = 0;
        if (religion && out.followers > 0) {
            colonyData.missionaryCarry = (colonyData.missionaryCarry || 0) + out.followers;
            joined = Math.floor(colonyData.missionaryCarry);
            if (joined > 0) {
                FaithFollowers.addTribe(religion, joined);
                colonyData.missionaryCarry -= joined;
            }
        }

        // The mother kingdom's culture and faith carry further
        if (kingdom) {
            const cap = typeof mw.maxKingdomGain === 'number' ? mw.maxKingdomGain : Infinity;
            const used = budget ? budget.gained : 0;
            const room = Math.max(0, cap - used);
            const inf = Math.min(room, mw.kingdomInfluence || 0);
            if (inf > 0 && kingdom.cultureData && typeof kingdom.cultureData.influence === 'number') {
                kingdom.cultureData.influence = Math.min(100, kingdom.cultureData.influence + inf);
            }
            const piety = Math.min(room, mw.kingdomPiety || 0);
            if (piety > 0 && kingdom.religion && typeof kingdom.religion.piety === 'number') {
                kingdom.religion.piety = Math.min(100, kingdom.religion.piety + piety);
            }
            if (budget) budget.gained += Math.max(inf, piety);
        }

        colonyData.missionary = {
            tribes: out.tribes,
            settlements: out.settlements,
            faith: faithName,
            converts: ((colonyData.missionary && colonyData.missionary.converts) || 0) + joined,
        };
        out.followers = joined;
        return out;
    },

    /** The policy a colony follows: its own (player colonies) or its mother kingdom's. */
    getColonyPolicy(colonyData, kingdom) {
        const P = Colonization.POLICIES;
        if (colonyData && colonyData.policy && P[colonyData.policy]) return P[colonyData.policy];
        const kp = kingdom && kingdom.colonization && kingdom.colonization.policy;
        return (kp && P[kp]) || P.coexistence;
    },

    /**
     * Fractional gold/goods bonus a colony earns from its policy
     * (productionBonus: Exploitation +30%, Manifest Destiny +10%, ...).
     * 0 for settlements that aren't frontier colonies.
     */
    getProductionBonus(settlement, kingdom) {
        if (!settlement || !settlement.colony) return 0;
        return Colonization.getColonyPolicy(settlement.colony, kingdom).productionBonus || 0;
    },

    // ── Indigenous diplomacy ──
    // A tribe's hostility (0-100) blends its people's temperament
    // (tribe.hostility, 0-1 from colonization.json) with how relations with
    // outsiders have gone (relation, -100..100). Trade and tribute improve
    // relation; how much trade helps depends on the tribe's tradeability.

    /** Current hostility 0-100 (higher = more dangerous). */
    getTribeHostility(ind) {
        if (!ind) return 0;
        const temperament = (typeof ind.hostility === 'number' ? ind.hostility : 0.3) * 100;
        return Math.round(Utils.clamp(temperament - (ind.relation || 0) * 0.6, 0, 100));
    },

    /** Display word for a hostility score. */
    getTribeDisposition(ind) {
        const h = Colonization.getTribeHostility(ind);
        return h > 70 ? 'Hostile' : h > 40 ? 'Wary' : h > 20 ? 'Cautious' : 'Friendly';
    },

    /** Hostility below which a tribe shares its knowledge. */
    TRIBE_LEARN_HOSTILITY: 40,
    /** Hostility at or above which a tribe raids encroaching colonies. */
    TRIBE_RAID_HOSTILITY: 70,
    TRIBE_TRADE_COST: 50,
    TRIBE_TRIBUTE_COST: 100,

    _shiftTribeRelation(ind, delta) {
        ind.relation = Utils.clamp((ind.relation || 0) + delta, -100, 100);
        ind.discovered = true;
    },

    /**
     * Trade goods with a tribe. Relation gain and the goods' resale profit
     * scale with the tribe's tradeability (0-1).
     * @returns {{success, reason?, relationGain?, profit?, karma?, hostility?}}
     */
    tradeWithTribe(player, ind, world = null, at = null) {
        if (!player || !ind) return { success: false, reason: 'No one to trade with.' };
        const cost = Colonization.TRIBE_TRADE_COST;
        if ((player.gold || 0) < cost) return { success: false, reason: `Need ${cost} gold to trade.` };
        const trade = typeof ind.tradeability === 'number' ? ind.tradeability : 0.5;
        player.gold -= cost;
        Colonization._tribeSpends(world, at || player, cost);
        const relationGain = Math.round(6 + 14 * trade);       // 9 (wary traders) .. 17 (keen)
        Colonization._shiftTribeRelation(ind, relationGain);
        // Exotic goods sell on: keen traders return more than you paid — sold in the
        // nearest town that keeps coin, which pays what its purse can
        let profit = Math.round(cost * (0.5 + trade) * Utils.randFloat(0.8, 1.2));
        if (world) {
            // ...and the goods themselves go on that town's stalls (data/colonization.json
            // tribeTrade: what the tribes trade, and what a unit of it fetches)
            const where = at || player;
            const town = Economy.nearestPurse(world, where.q, where.r);
            profit = town ? Utils.cents(Economy.drawTown(town, profit)) : 0;
            if (town && profit > 0) Colonization._tribeGoodsInto(town, profit, ind);
        }
        player.gold += profit;
        const karma = Utils.randInt(1, 3);
        player.karma = (player.karma || 0) + karma;
        return { success: true, relationGain, profit, karma, hostility: Colonization.getTribeHostility(ind) };
    },

    /** Pay tribute: a large, reliable relation gain plus renown. */
    tributeToTribe(player, ind, world = null, at = null) {
        if (!player || !ind) return { success: false, reason: 'No one to honour.' };
        const cost = Colonization.TRIBE_TRIBUTE_COST;
        if ((player.gold || 0) < cost) return { success: false, reason: `Need ${cost} gold for tribute.` };
        player.gold -= cost;
        Colonization._tribeSpends(world, at || player, cost);
        const relationGain = 25;
        Colonization._shiftTribeRelation(ind, relationGain);
        player.renown = (player.renown || 0) + 5;
        return { success: true, relationGain, renown: 5, hostility: Colonization.getTribeHostility(ind) };
    },

    /**
     * Coin a tribe is given (a trade, a tribute): a people without coin of its own trade
     * it on at the nearest town that keeps coin, into its purse; with no such town it is
     * lost to the world's books ('tribes').
     */
    /**
     * The exotic goods of a tribe trade, sold to `town` for `paid`: so many units
     * (paid ÷ each good's value, data/colonization.json tribeTrade.goods) onto its
     * market, the tribe's own pick by a hash of its name. → { good: qty }
     */
    _tribeGoodsInto(town, paid, ind) {
        const gd = DataLoader._gamedata;
        const T = (gd && gd.colonization && gd.colonization.tribeTrade) || {};
        const goods = Object.entries(T.goods || { spices: 14, hide: 4, herbs: 3 })
            .filter(([id, v]) => SettlementMarket.tracks(id) && _numC(v) > 0);
        if (!goods.length || !(paid > 0)) return {};
        const [id, value] = goods[(Utils.hashStr(String((ind && (ind.name || ind.id)) || 'tribe')) >>> 0) % goods.length];
        const qty = Math.max(1, Math.round(paid / _numC(value, 1)));
        SettlementMarket.add(town, id, qty);
        return { [id]: qty };
    },

    _tribeSpends(world, at, amount) {
        if (!world || !(amount > 0)) return;
        if (!Economy.payNearest(world, at && at.q, at && at.r, amount)) MoneySupply.leak(world, -amount, 'tribes');
    },

    /** Can the tribe be asked to share its knowledge? */
    canLearnFromTribe(ind) {
        return !!ind && Colonization.getTribeHostility(ind) < Colonization.TRIBE_LEARN_HOSTILITY;
    },

    /** After sharing knowledge the tribe grows a little warier (-3 relation). */
    noteTribeTaught(ind) {
        if (ind) Colonization._shiftTribeRelation(ind, -3);
    },

    getNearbyIndigenous(world, centerQ, centerR, radius) {
        const result = [];
        const hexes = Hex.hexesInRange(centerQ, centerR, radius);
        for (const h of hexes) {
            const tile = world.getTile(h.q, h.r);
            if (tile && tile.indigenous) {
                result.push(tile.indigenous);
            }
        }
        return result;
    },

    /**
     * Get all player colonies with status data
     */
    getPlayerColonies(player, world) {
        const colonies = player.colonies || [];
        return colonies.map(c => {
            const tile = world.getTile(c.q, c.r);
            if (!tile || !tile.settlement) return null;
            return {
                ...c,
                settlement: tile.settlement,
                colony: tile.settlement.colony || null,
                terrain: tile.terrain,
                hasRoad: tile.hasRoad || !!(tile.infrastructure),
                indigenous: Colonization.getNearbyIndigenous(world, c.q, c.r, 3),
            };
        }).filter(Boolean);
    },

    /**
     * Calculate distance control penalty for a colony
     */
    getDistancePenalty(world, kingdom, q, r) {
        if (!kingdom || !kingdom.capital) return 0;
        const dist = Hex.wrappingDistance(q, r, kingdom.capital.q, kingdom.capital.r, world.width);
        const beyond = Math.max(0, dist - Colonization.COLONY_DISTANCE_THRESHOLD);
        return beyond * Colonization.LOYALTY_DECAY_PER_HEX;
    },

    /**
     * Get wilderness score — how wild/untamed a hex is (for UI info)
     */
    getWildernessScore(tile, world, q, r) {
        let score = 100;
        if (tile.kingdom) score -= 40;
        if (tile.settlement) score -= 30;
        if (tile.hasRoad || tile.infrastructure) score -= 15;
        if (tile.indigenous) score += 20;

        // Check neighbors
        const neighbors = Hex.neighbors(q, r);
        for (const n of neighbors) {
            const nt = world.getTile(n.q, n.r);
            if (nt && nt.kingdom) score -= 5;
            if (nt && nt.settlement) score -= 5;
        }

        return Utils.clamp(score, 0, 100);
    },
};
