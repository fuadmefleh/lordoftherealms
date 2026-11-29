// PlayerEconomy — property members.
import { PlayerEconomy } from './_ref.js';
import { Trading } from './trading.js';
import { TownLabour } from '../../world/townLabour.js';
import { Harvests } from '../../world/harvests.js';
import { Ledger } from '../../systems/ledger.js';
import { PlayerCoin } from '../playerCoin.js';
import { Hospitality } from '../../systems/hospitality.js';
import { StableTrade } from '../../systems/stableTrade.js';
import { Livestock } from '../../systems/livestock.js';
import { BackRooms } from '../../systems/backRooms.js';
import { Lots } from '../../systems/lots.js';
import { PenalLabour } from '../../systems/penalLabour.js';
import { Utils, Hex, WorldUnit, MarketDynamics, Quests, Technology, Infrastructure, WorldEvents, PlayerEffects, PlayerInventory, WEATHER_EFFECTS, Economy, Seasons, SettlementSize, SettlementMarket, BuildStores } from './_imports.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

Object.assign(PlayerEconomy, {
    /**
     * Definition for a property type id — base property types first, then
     * tech-unlocked buildings (whose ids differ from their keys).
     */
    getPropertyDef(type) {
        if (!type) return null;
        const key = String(type).toUpperCase();
        if (PlayerEconomy.PROPERTY_TYPES[key]) return PlayerEconomy.PROPERTY_TYPES[key];
        const tech = (typeof Technology !== 'undefined' && Technology.TECH_BUILDINGS) || {};
        return tech[key] || Object.values(tech).find(b => b.id === type) || null;
    },

    /**
     * What a property costs this player to build (stonecutting cuts it).
     * With a tile and world, stone and timber nearby cut it further
     * (resourceBonuses.construction).
     */
    getBuildCost(player, def, tile = null, world = null) {
        const reduction = (typeof Technology !== 'undefined') ? Technology.getBuildingCostReduction(player) : 0;
        const local = tile && world ? Economy.constructionModifiers(world, tile.q, tile.r).cost : 1;
        return Math.round(def.cost * (1 - reduction) * local);
    },

    /**
     * The coin a property costs to build here once the player's own store-room in
     * this town has given its share of the timber and stone (systems/buildStores.js).
     * → { full, cost, cover: { goodId: n }, saved }
     */
    getBuildPayment(player, def, tile = null, world = null) {
        const full = PlayerEconomy.getBuildCost(player, def, tile, world);
        // (in town its store-room and yard; out in the country the build yard on the hex)
        const s = tile ? (tile.settlement || tile) : null;
        if (!s) return { full, cost: full, cover: {}, saved: 0 };
        const pb = BuildStores.pricedBuild(player, s, full);
        return { full, cost: pb.cost, cover: pb.cover, saved: pb.saved };
    },

    /** Days to build `def` here: stone and timber nearby speed the work. */
    getConstructionDays(def, tile = null, world = null) {
        const days = (def && def.constructionDays) || 0;
        return tile && world ? Economy.scaleBuildDays(days, world, tile.q, tile.r) : days;
    },

    /** Does this property type turn inputs into outputs via recipes? */
    isRecipeBuilding(type) {
        const def = PlayerEconomy.getPropertyDef(type);
        return !!(def && (def.recipeBased || Array.isArray(def.allowedRecipes)));
    },

    /** Every player property on a tile (a tile can hold one of each type). */
    getPropertiesAt(tile) {
        if (!tile) return [];
        if (tile.playerProperties && tile.playerProperties.length > 0) return tile.playerProperties;
        return tile.playerProperty ? [tile.playerProperty] : [];
    },

    /** The player's property of a given type on a tile, or null. */
    findPropertyAt(tile, type) {
        return PlayerEconomy.getPropertiesAt(tile).find(p => p.type === type) || null;
    },

    /**
     * Check if player can build a property at a location
     */
    canBuildProperty(player, propertyType, tile, world) {
        const prop = PlayerEconomy.PROPERTY_TYPES[propertyType.toUpperCase()];
        if (!prop) return { canBuild: false, reason: 'Invalid property type' };

        // Check gold (what the player's store-room in the town gives stands in for its coin)
        const cost = PlayerEconomy.getBuildPayment(player, prop, tile, world).cost;
        if (player.gold < cost) {
            return { canBuild: false, reason: `Need ${Utils.formatGold(cost)} gold (have ${Math.floor(player.gold)})` };
        }

        // Check if already has THIS TYPE of property here (allow multiple different types)
        if (tile.playerProperties) {
            const existingOfType = tile.playerProperties.find(p => p.type === prop.id);
            if (existingOfType) {
                return { canBuild: false, reason: `Already have a ${prop.name} here` };
            }
        }

        // Check terrain requirements
        if (prop.requiredTerrain && !prop.requiredTerrain.includes(tile.terrain.id)) {
            // Special case for Fishing Wharf: can be built on coastal land adjacent to water
            if (propertyType.toUpperCase() === 'FISHING_WHARF') {
                // Only ocean/sea counts — lakes and rivers do not
                const nearbyOcean = Hex.neighbors(tile.q, tile.r).some(n => {
                    const nt = world.getTile(n.q, n.r);
                    return nt && ['ocean', 'deep_ocean', 'coast', 'sea'].includes(nt.terrain.id);
                });

                if (!nearbyOcean && !prop.requiredTerrain.includes(tile.terrain.id)) {
                    return { canBuild: false, reason: 'Requires a coastal location (adjacent to ocean or sea)' };
                }

                if (!tile.terrain.passable) {
                    return { canBuild: false, reason: 'Must be built on land' };
                }

                // Must have a settlement to serve as a port
                if (!tile.settlement) {
                    return { canBuild: false, reason: 'Requires a coastal settlement' };
                }

            } else {
                return { canBuild: false, reason: `Requires ${prop.requiredTerrain.join(' or ')} terrain` };
            }
        }

        // Fishing wharf always requires a settlement (even when terrain is coast/beach)
        if (propertyType.toUpperCase() === 'FISHING_WHARF' && !tile.settlement) {
            return { canBuild: false, reason: 'Requires a coastal settlement' };
        }

        // Check resource requirements
        if (prop.requiredResource) {
            if (!tile.resource || !prop.requiredResource.includes(tile.resource.id)) {
                return { canBuild: false, reason: `Requires ${prop.requiredResource.join(' or ')} resource` };
            }
        }

        // Check settlement requirements
        if (prop.requiredSettlement) {
            let hasSettlement = tile.settlement != null;

            // Production buildings may sit on a tile adjacent to a settlement
            const adjacentOk = PlayerEconomy.isRecipeBuilding(prop.id) || prop.allowAdjacentSettlement;
            if (!hasSettlement && adjacentOk) {
                const neighbors = Hex.neighbors(tile.q, tile.r);
                for (const n of neighbors) {
                    const nTile = world.getTile(n.q, n.r);
                    if (nTile && nTile.settlement) {
                        hasSettlement = true;
                        break;
                    }
                }
            }

            if (!hasSettlement) {
                return { canBuild: false, reason: 'Requires a settlement (or adjacent to one for production buildings)' };
            }
        }

        // Fine trades and big houses need a town's custom, not a hamlet's
        if (prop.minSettlement || prop.minPopulation) {
            const served = tile.settlement || Hex.neighbors(tile.q, tile.r)
                .map(n => world && world.getTile(n.q, n.r)).find(t => t && t.settlement)?.settlement;
            const size = SettlementSize.meets(prop, served);
            if (!size.ok) return { canBuild: false, reason: size.reason };
        }

        // A grand hotel needs a city's custom; a roadhouse an open road (systems/hospitality.js)
        if (prop.requiredSettlementTypes && !(tile.settlement && prop.requiredSettlementTypes.includes(tile.settlement.type))) {
            return { canBuild: false, reason: `Requires a ${prop.requiredSettlementTypes.join(' or ')}` };
        }
        if (prop.requiresRoad && !tile.hasRoad) {
            return { canBuild: false, reason: 'Must stand on a road' };
        }
        if (prop.forbidSettlement && tile.settlement) {
            return { canBuild: false, reason: 'Must stand on the open road, away from a town' };
        }

        return { canBuild: true, property: prop };
    },

    /**
     * Build a property
     */
    buildProperty(player, propertyType, tile, world, opts = {}) {
        const check = PlayerEconomy.canBuildProperty(player, propertyType, tile, world);
        if (!check.canBuild) return { success: false, reason: check.reason };

        const prop = check.property;

        // Deduct cost (kept on the property: its book value in the ledger's net worth)
        const pay = PlayerEconomy.getBuildPayment(player, prop, tile, world);
        const buildCost = pay.full;
        // In town it stands on a building lot: one of the player's (opts.lotId, chosen on the
        // town map), else a bare lot they hold, else a free one bought now (systems/lots.js)
        const lot = tile && tile.settlement ? Lots.lotForProperty(player, tile.settlement, { lotId: opts.lotId }) : null;
        if (lot && !lot.ok) return { success: false, reason: lot.reason };
        if (lot && lot.price > 0 && (player.gold || 0) < pay.cost + lot.price) {
            return { success: false, reason: `Needs ${Utils.formatGold(pay.cost)}g to build and ${Utils.formatGold(lot.price)}g for a building lot in ${tile.settlement.name || 'town'}` };
        }
        // (the builders and the timber merchants are the nearest town's: its purse is paid)
        // (the timber and stone of the player's own store-room in the town go into it at no coin: systems/buildStores.js)
        const place = tile.settlement || tile;
        const fromStore = BuildStores.draw(player, place, pay.cover);
        if (pay.cost > 0) PlayerCoin.pay(world, player, pay.cost, PlayerEconomy.propertyTown(world, tile, { hire: PlayerEconomy._nearTown(world, tile) }) || { q: tile.q, r: tile.r }, 'propertyBought');

        // Determine what this property produces
        let produces = prop.produces;
        if (prop.id === 'mine' && tile.resource) {
            produces = tile.resource.id; // Mine produces whatever resource is there
        }

        // Create property object
        const constructionDays = PlayerEconomy.getConstructionDays(prop, tile, world);
        const newProperty = {
            type: prop.id,
            name: prop.name,
            icon: prop.icon,
            produces,
            productionRate: prop.productionRate,
            upkeep: prop.upkeep || 0,
            cost: buildCost,
            level: 1,
            daysOwned: 0,
            storage: 0,
            inputStorage: 0, // For workshops
            activeRecipe: null, // For workshops
            autoSell: false,
            hasLab: false,   // Lab upgrade for technology research
            underConstruction: constructionDays > 0,
            constructionDaysLeft: constructionDays,
            constructionDaysTotal: constructionDays,
        };

        // Initialize playerProperties array if it doesn't exist
        if (!tile.playerProperties) {
            tile.playerProperties = [];
        }

        // Add property to tile's array
        tile.playerProperties.push(newProperty);

        // Also maintain the old playerProperty for backwards compatibility (use the first one)
        tile.playerProperty = tile.playerProperties[0];

        // Add to player's properties list
        if (!player.properties) player.properties = [];
        player.properties.push({
            q: tile.q,
            r: tile.r,
            type: prop.id,
            name: prop.name,
            produces,
        });

        // Its lot in town (bought now if it was a free one)
        let lotId = null, lotPrice = 0;
        if (lot) {
            const claim = Lots.claimLotForProperty(player, world, tile.settlement, newProperty, { lotId: lot.lotId });
            if (claim.success) { lotId = claim.lotId; lotPrice = claim.price; }
        }

        // Initialize player inventory if needed
        if (!player.inventory) player.inventory = {};

        // Increase commerce skill
        player.skills.commerce = Math.min(10, player.skills.commerce + 0.5);

        // Place property on inner map (assigns inner tile position and updates cache)
        // DISABLED: Inner map feature disabled
        // if (typeof InnerMap !== 'undefined') {
        //     InnerMap.placePropertyOnInnerMap(tile, newProperty, tile.q, tile.r);
        // }

        return { success: true, property: newProperty, underConstruction: constructionDays > 0, constructionDays, lotId, lotPrice, paid: pay.cost, fromStore, storeText: Object.keys(fromStore).length ? `${BuildStores.describe(fromStore)} from ${BuildStores.where(player, place)}` : '' };
    },

    /** Properties you can run before administrative overhead sets in. */
    ADMIN_FREE_PROPERTIES: 6,
    /** Extra upkeep per property beyond that, and the most it can add. */
    ADMIN_OVERHEAD_PER_PROPERTY: 0.03,
    ADMIN_OVERHEAD_CAP: 0.60,

    /**
     * Administration: a sprawling estate costs more to run. Every property
     * past ADMIN_FREE_PROPERTIES adds 3% to all property upkeep (max +60%);
     * administration technology (Writing's "administrationBonus") trims it.
     * Returns the upkeep multiplier (>= 1).
     */
    getAdministrationMultiplier(player) {
        const count = (player.properties || []).length;
        const excess = Math.max(0, count - PlayerEconomy.ADMIN_FREE_PROPERTIES);
        const overhead = Math.min(PlayerEconomy.ADMIN_OVERHEAD_CAP, excess * PlayerEconomy.ADMIN_OVERHEAD_PER_PROPERTY);
        const admin = (typeof Technology !== 'undefined') ? Technology.getEffectTotal(player, 'administrationBonus') : 0;
        return 1 + overhead * Math.max(0, 1 - admin);
    },

    /**
     * Daily upkeep of one property, including administrative overhead. Part
     * of it is the wages of the hands it hires from the nearest town, paid
     * at that town's wage (property.hire, kept by systems/labour.js —
     * world/townLabour.js wageUpkeep): dearer where hands are scarce.
     */
    getPropertyUpkeep(player, property) {
        const base = (property.upkeep || 0) * (property.level || 1);
        return Math.round(TownLabour.wageUpkeep(base, property.hire) * PlayerEconomy.getAdministrationMultiplier(player));
    },

    /**
     * The town a property trades with: the settlement on its tile, else the
     * town it hires its hands from (property.hire, systems/labour.js). Its
     * purse pays the property's takings and gets the goods it sells.
     */
    /**
     * The market a property's auto-sell sells into: its own town (propertyTown),
     * else the nearest town that keeps a purse. → a settlement or null.
     */
    autoSellTown(world, tile, property) {
        return PlayerEconomy.propertyTown(world, tile, property) || PlayerCoin.nearestTown(world, null, tile) || null;
    },

    /**
     * Is the player at this property (standing on its hex)? Goods only move
     * between the packs and a property's stores by hand, there: from afar the
     * orders that need no carrying (what it makes, auto-sell, distribution,
     * caravans out of its store) still work.
     */
    atProperty(player, tile) {
        return !!(player && tile && Number.isFinite(player.q) && player.q === tile.q && player.r === tile.r);
    },

    /** Why a goods-moving order can't be given from here (null when the player is there). */
    notHereReason(player, tile, prop = null) {
        if (PlayerEconomy.atProperty(player, tile)) return null;
        return `You must be at the ${prop && prop.name ? prop.name : 'property'} to move goods in or out by hand${tile ? ` (${tile.q}, ${tile.r})` : ''}; send a caravan or set a distribution plan from afar.`;
    },

    /**
     * Goods a property keeps that are not its current output (property.held,
     * by good): a former product left after a retooling, a workshop's old
     * inputs, a caravan's unsold load come home to a full store. Waits there
     * for the player to collect, or goes with the property when it is sold.
     */
    holdGoods(property, goodId, n) {
        const k = Math.floor(Number(n) || 0);
        if (!property || !goodId || !(k > 0)) return 0;
        if (!property.held || typeof property.held !== 'object') property.held = {};
        property.held[goodId] = (property.held[goodId] || 0) + k;
        return k;
    },

    /** Units held (property.held) of all goods. */
    heldCount(property) {
        return Object.values((property && property.held) || {}).reduce((a, v) => a + (v > 0 ? v : 0), 0);
    },

    propertyTown(world, tile, property) {
        if (tile && tile.settlement) return tile.settlement;
        const h = property && property.hire;
        if (h && Number.isFinite(h.q) && world && typeof world.getTile === 'function') {
            const t = world.getTile(h.q, h.r);
            if (t && t.settlement) return t.settlement;
        }
        return null;
    },

    /** The nearest settlement within 6 hexes of a tile, as { q, r }, or null. */
    _nearTown(world, tile) {
        if (!world || !tile || typeof world.getSettlementViews !== 'function') return null;
        let best = null, bd = 7;
        for (const s of world.getSettlementViews()) {
            if (Math.abs(s.r - tile.r) > 6) continue;
            const d = Hex.wrappingDistance(s.q, s.r, tile.q, tile.r, world.width);
            if (d < bd) { bd = d; best = s; }
        }
        return best ? { q: best.q, r: best.r } : null;
    },

    /** Base goods a property can hold per level, before technology. */
    STORAGE_PER_LEVEL: 100,

    /**
     * How many goods a property's storage holds. Collect, ship or auto-sell
     * before it fills — production beyond this is lost. The Granary technology
     * ("storageBonus") enlarges every store.
     */
    getStorageCapacity(player, property) {
        const bonus = (typeof Technology !== 'undefined') ? Technology.getStorageBonus(player) : 0;
        return Math.floor(PlayerEconomy.STORAGE_PER_LEVEL * (property.level || 1) * (1 + bonus));
    },

    /**
     * What a producing property turns out a day, factor by factor — the one
     * reckoning both the day's production (produceGoods) and the panels use, so
     * the number shown is the number made. No side effects.
     * → { amount (before the season), season (today's multiplier, 1 when the
     *    property has no seasonal curve), seasonal, perDay (today's estimate),
     *    resBonus, factors: [{ label, mult }] (each factor ≠ 1, in order) }
     * `owner` (a held building's holder, player/heldProperties.js holderBonuses):
     * { livestock, skill, skillLabel, tech, techLabel, steward, stewardLabel,
     * granary, farm } stand in for the player's herds, commerce, technology,
     * granaries, steward and blessings; the land, weather, events, the season,
     * the harvest and the town's hands are the world's, the same for anyone.
     */
    outputFactors(world, player, tile, property, owner = null) {
        const def = PlayerEconomy.getPropertyDef(property.type);
        const factors = [];
        const note = (label, mult) => { if (Number.isFinite(mult) && Math.abs(mult - 1) > 1e-6) factors.push({ label, mult }); return mult; };
        let amount = property.productionRate || 0;

        // Resource Bonus for Logging Camp
        if (property.type === 'logging_camp' && tile.resource && tile.resource.id === 'timber') {
            amount *= note('Timber on the hex', 1.5);
        }

        // Coal-fired forges, herds beside ranches and dairies, oil for
        // chandlers (data/economy.json propertyResourceBonuses). Recipe
        // buildings get it on their output instead (produceGoods).
        const resBonus = Economy.propertyResourceBonus(world, tile, property.type).bonus;
        const isRecipe = PlayerEconomy.isRecipeBuilding(property.type);
        if (resBonus > 0 && !isRecipe) amount *= note('Local resource', 1 + resBonus);

        // The beasts kept there (systems/livestock.js): a Pasture's flock, a
        // Dairy's milkers, a Ranch's cattle, a Horse Ranch's mares make its
        // output (1 at its target head); a farm's horses and pigs lift its harvest
        amount *= note('Livestock', owner ? _num(owner.livestock, 1) : Livestock.workFactor(world, player, tile, property) * Livestock.draftFactor(world, player, tile, property));

        // Level bonus (10% per level)
        amount *= note(`Level ${property.level || 1}`, 1 + ((property.level || 1) - 1) * 0.1);

        // Commerce skill bonus (5% per level)
        if (owner) amount *= note(owner.skillLabel || 'Skill', _num(owner.skill, 1));
        else amount *= note('Commerce skill', 1 + ((player.skills && player.skills.commerce) || 0) * 0.05);

        // Technology production bonus
        if (owner) {
            if (_num(owner.tech) > 0) amount *= note(owner.techLabel || 'Technology', 1 + _num(owner.tech));
        } else if (typeof Technology !== 'undefined') {
            const techBonus = Technology.getProductionBonus(player, property.type);
            if (techBonus > 0) amount *= note('Technology', 1 + techBonus);
        }

        // Infrastructure irrigation bonus (for farms/irrigated farms)
        if (typeof Infrastructure !== 'undefined' && (property.type === 'farm' || property.type === 'irrigated_farm')) {
            const irrigBonus = Infrastructure.getIrrigationBonus(tile);
            if (irrigBonus > 0) amount *= note('Irrigation', 1 + irrigBonus);
        }

        // Timed world events: droughts/harvests hit farms, gold rushes boost mines.
        // A Granary within a hex adds +20% and halves bad-harvest losses.
        if (def && def.category === 'farming') {
            const granary = owner ? !!owner.granary : Technology.hasBuildingNear(player, world, 'granary', tile.q, tile.r, 1);
            let farmMod = WorldEvents.getModifier(world, 'farmProduction', tile);
            // Today's weather: rain waters the fields, snow and heat wither them
            // (irrigation shields crops from heat waves)
            if (world.weather) {
                const wx = world.weather.getWeather(tile.q, tile.r);
                const irrigated = wx.type === 'heatwave' && Infrastructure.getIrrigationBonus(tile) > 0;
                if (!irrigated) farmMod += WEATHER_EFFECTS[wx.type]?.farmProduction || 0;
            }
            if (granary && farmMod < 0) farmMod /= 2;
            amount *= note(granary ? 'Weather, events and granary' : 'Weather and events', Math.max(0, 1 + farmMod + (granary ? 0.2 : 0)));
        }
        if (property.type === 'mine' || property.type === 'quarry') amount *= note('Events', Math.max(0, 1 + WorldEvents.getModifier(world, 'mineProduction', tile)));

        // Water-wheel bonus for mills built on a river
        if (def && def.riverBonus && tile.hasRiver) amount *= note('Water-wheel', 1 + def.riverBonus);

        // Prosperity miracle and a House Steward
        if (owner) amount *= note(owner.stewardLabel || 'Steward', _num(owner.steward, 1));
        else amount *= note('Steward and blessings', PlayerEffects.propertyIncomeMultiplier(player));
        // Only as many hands as the nearest town can spare (world/townLabour.js),
        // and a mine's or quarry's convict gang on top (systems/penalLabour.js)
        amount *= note('Hands the town can spare', PenalLabour.mineStaffing(property, TownLabour.staffing(property.hire)));
        // Bountiful Harvest miracle
        if (def && def.category === 'farming') amount *= note('Bountiful Harvest', owner ? _num(owner.farm, 1) : PlayerEffects.farmProductionMultiplier(player));

        // The year's harvest in its region, its soil and rotation (world/harvests.js),
        // and the agricultural year's curve (world/seasons.js: yearly mean 1)
        const seasonal = !!Seasons.propertyCurve(property.type);
        let season = 1;
        if (seasonal) {
            amount *= note("This year's harvest", Harvests.propertyFactor(world, tile, property));
            season = Seasons.propertyMultiplier(property.type, Seasons.today(world));
            const today = Seasons.today(world);
            note(today != null ? `${Seasons.seasonOf(today)} in the farm's year` : 'Season', season);
        }
        return { amount, season, seasonal, perDay: amount * season, resBonus, factors };
    },

    /**
     * The panels' words for a property's output (outputFactors), so they show what
     * it really makes: → { rate ('≈2.4'), now, yearly, last, line (now · over the
     * year · yesterday), why ('base 5 × Level 3 ×1.20 × …') } or null.
     */
    outputSummary(world, player, prop, tile = null) {
        if (!world || !player || !prop || !prop.produces || !prop.productionRate) return null;
        // (a tile's own property record carries no q/r: the caller passes its tile)
        if (!tile && Number.isFinite(prop.q) && Number.isFinite(prop.r) && world.getTile) tile = world.getTile(prop.q, prop.r);
        if (!tile) return null;
        // (the tile's own record, as produceGoods reads it: player.properties may hold a copy)
        prop = PlayerEconomy.findPropertyAt(tile, prop.type) || prop;
        const o = PlayerEconomy.outputFactors(world, player, tile, prop);
        const fmt = v => (v >= 10 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, ''));
        const parts = [`≈${fmt(o.perDay)}/day now`];
        if (o.seasonal && Math.abs(o.season - 1) > 0.05) parts.push(`~${fmt(o.amount)}/day over the year`);
        if (Number.isFinite(prop.lastOutput)) parts.push(`${prop.lastOutput} made yesterday${prop.wastedToday > 0 ? ` (${prop.wastedToday} lost: storage full)` : ''}`);
        const why = [`base ${prop.productionRate}`, ...o.factors.map(f => `${f.label} ×${f.mult.toFixed(2)}`)].join(' · ');
        return { rate: `≈${fmt(o.perDay)}`, now: o.perDay, yearly: o.amount, last: prop.lastOutput, line: parts.join(' · '), why };
    },

    /**
     * Produce goods from all properties
     */
    produceGoods(player, world) {
        // (the day's auto-sales, for one notice saying which market has them: ui/game/endDay.js)
        player._autoSalesToday = [];
        // (the day's upkeep, property by property — what was owed and what was really paid,
        // and which stood idle for want of it — and the output lost to full stores:
        // for the day-end's books and notices, ui/game/endDay.js)
        player._upkeepToday = [];
        player._stableSalesToday = null;
        player._wastedToday = [];
        if (!player.properties || player.properties.length === 0) return {};
        const _upkeepRow = (property, prop, owed, paid, idle = null) => {
            property.paidUpkeepToday = paid;
            if (idle === 'unpaid') property.unpaid = { day: world.day, owed };
            else if (paid > 0 || idle == null) delete property.unpaid;
            player._upkeepToday.push({ property: property.name || property.type, type: property.type, q: prop.q, r: prop.r, owed, paid, idle });
        };

        const production = {};

        // Raw producers run first so a recipe building on the same tile can
        // draw on today's harvest (e.g. a Mill beside a Farm).
        const refs = [...player.properties].sort((a, b) =>
            PlayerEconomy.isRecipeBuilding(a.type) - PlayerEconomy.isRecipeBuilding(b.type));

        for (const prop of refs) {
            const tile = world.getTile(prop.q, prop.r);
            // A tile can hold several property types — match this entry's own
            const property = PlayerEconomy.findPropertyAt(tile, prop.type);
            if (!property) continue;
            if (property.underConstruction) continue; // Still building
            // What it keeps besides its output (property.held: a former product, old inputs, a
            // caravan's load come home) is sold with it when auto-sell is on
            if (property.autoSell && !property.distPlan && property.held) PlayerEconomy._autoSellHeld(world, player, tile, property);
            // Sabotaged or raided by a rival House (systems/schemes.js)
            if (property.sabotagedDays > 0) {
                _upkeepRow(property, prop, 0, 0, 'sabotaged');
                property.sabotagedDays--;
                property.daysOwned = (property.daysOwned || 0) + 1;
                continue;
            }
            const def = PlayerEconomy.getPropertyDef(property.type);

            // Handle retooling countdown (workshop/brewery recipe change)
            if (property.retooling) {
                // (the hands are laid off while the tools are changed: no wages, no output)
                _upkeepRow(property, prop, 0, 0, 'retooling');
                property.retoolingDaysLeft = (property.retoolingDaysLeft || 0) - 1;
                if (property.retoolingDaysLeft <= 0) {
                    property.retooling = false;
                    property.retoolingDaysLeft = 0;
                }
                property.daysOwned = (property.daysOwned || 0) + 1;
                continue; // No production during retooling
            }

            // Tavern earns gold directly — handled separately
            if (property.type === 'tavern') {
                const upkeepCost = PlayerEconomy.getPropertyUpkeep(player, property);
                if (player.gold < upkeepCost) {
                    // (no wages, no open door: it stands idle today)
                    property.todayIncome = 0;
                    _upkeepRow(property, prop, upkeepCost, 0, 'unpaid');
                } else {
                    _upkeepRow(property, prop, upkeepCost, upkeepCost);
                    PlayerCoin.pay(world, player, upkeepCost, PlayerEconomy.propertyTown(world, tile, property) || { q: tile.q, r: tile.r }); // (the staff's wages)
                    // Calculate tavern income based on settlement size
                    let baseIncome = 14;
                    if (tile.settlement) {
                        const pop = tile.settlement.population || 50;
                        if (tile.settlement.type === 'capital') baseIncome = 22;
                        else if (tile.settlement.type === 'town' || tile.settlement.type === 'city') baseIncome = 18;
                        // +2g per 250 pop, up to +16: a tavern repays its cost over
                        // a season or two, not in days (docs/economy-balance.md)
                        baseIncome += Math.min(16, Math.floor(pop / 250) * 2);
                    }
                    // Level bonus
                    baseIncome = Math.floor(baseIncome * (1 + (property.level - 1) * 0.15));
                    // Commerce skill bonus
                    baseIncome = Math.floor(baseIncome * (1 + player.skills.commerce * 0.05));
                    // Beer/liquor stock bonus (if player has stocked the tavern)
                    const beerStock = property.beerStock || 0;
                    const liquorStock = property.liquorStock || 0;
                    // Currency minting: steadier coin, better takings
                    baseIncome = Math.floor(baseIncome * (1 + Technology.getEffectTotal(player, 'propertyIncomeBonus')));
                    if (beerStock > 0) {
                        baseIncome = Math.floor(baseIncome * 1.3);
                        property.beerStock = Math.max(0, beerStock - 2); // Consume 2 beer/day
                    }
                    if (liquorStock > 0) {
                        baseIncome = Math.floor(baseIncome * 1.2);
                        property.liquorStock = Math.max(0, liquorStock - 1); // Consume 1 liquor/day
                    }
                    // Gambling tables bonus: where gaming is forbidden they stand idle
                    // unless a back room hides them (systems/backRooms.js)
                    if (property.gamblingTables && BackRooms.tablesRun(world, tile, property).open) {
                        baseIncome = Math.floor(baseIncome * (1 + property.gamblingTables * 0.15));
                    }
                    // A town short of hands can't staff the taproom (world/townLabour.js)
                    baseIncome = Math.floor(baseIncome * TownLabour.staffing(property.hire));
                    // Prosperity miracle and a House Steward
                    baseIncome = Math.floor(baseIncome * PlayerEffects.propertyIncomeMultiplier(player));
                    // The drinkers pay out of the town's coin: a broke town drinks on tick
                    const town = PlayerEconomy.propertyTown(world, tile, property) || PlayerCoin.nearestTown(world, null, tile);
                    const can = town ? Economy.townPurse(town) : 0;
                    if (can != null) baseIncome = Math.min(baseIncome, Math.floor(can));
                    Economy.drawTown(town, baseIncome);
                    player.gold += baseIncome;
                    Ledger.record(player, 'properties', baseIncome);
                    property.storage = (property.storage || 0) + baseIncome; // Track total earnings in storage
                    property.todayIncome = baseIncome;
                    production['tavern_income'] = (production['tavern_income'] || 0) + baseIncome;
                }
                property.daysOwned = (property.daysOwned || 0) + 1;
                continue;
            }

            // Guest houses, inns, hotels and roadhouses fill their rooms from the
            // town's (or the road's) travellers (systems/hospitality.js)
            if (Hospitality.isKind(property.type)) {
                const upkeepCost = PlayerEconomy.getPropertyUpkeep(player, property);
                const mult = TownLabour.staffing(property.hire) * PlayerEffects.propertyIncomeMultiplier(player)
                    * (1 + Technology.getEffectTotal(player, 'propertyIncomeBonus')) * (1 + player.skills.commerce * 0.03);
                const day = Hospitality.runProperty(world, player, tile, property, upkeepCost, mult);
                // (its upkeep is paid inside the house's day, out of the takings and the purse)
                _upkeepRow(property, prop, upkeepCost, day && day.upkeepPaid != null ? day.upkeepPaid : upkeepCost);
                if (day.takings > 0) production['hospitality_income'] = (production['hospitality_income'] || 0) + day.takings;
                property.daysOwned = (property.daysOwned || 0) + 1;
                continue;
            }

            // A stable sells its horses to the town's people who can pay (systems/stableTrade.js)
            if (StableTrade.isKind(property.type)) {
                const upkeepCost = PlayerEconomy.getPropertyUpkeep(player, property);
                if (player.gold < upkeepCost) {
                    // (no hands, no open gate: it stands shut today)
                    property.todayIncome = 0;
                    _upkeepRow(property, prop, upkeepCost, 0, 'unpaid');
                } else {
                    _upkeepRow(property, prop, upkeepCost, upkeepCost);
                    PlayerCoin.pay(world, player, upkeepCost, PlayerEconomy.propertyTown(world, tile, property) || { q: tile.q, r: tile.r }); // (the grooms' wages)
                    const mult = TownLabour.staffing(property.hire) * PlayerEffects.propertyIncomeMultiplier(player)
                        * (1 + Technology.getEffectTotal(player, 'propertyIncomeBonus'));
                    const day = StableTrade.runProperty(world, player, tile, property, upkeepCost, mult);
                    // (told once at the day's end: ui/game/endDay.js)
                    if (day.notices.length) player._stableSalesToday = (player._stableSalesToday || []).concat(day.notices);
                }
                property.daysOwned = (property.daysOwned || 0) + 1;
                continue;
            }

            if (!property.produces) continue; // Trading posts don't produce

            // Calculate production (the same factors the panels show: outputFactors)
            const out = PlayerEconomy.outputFactors(world, player, tile, property);
            let amount = out.amount;
            const resBonus = out.resBonus;

            // The agricultural year (world/seasons.js): farms sow in spring and
            // reap in autumn, herds, orchards, lodges and fleets have their own
            // curves. Yearly mean 1; fractions carry over so totals hold.
            if (out.seasonal) {
                amount = amount * out.season + (property.seasonCarry || 0);
                const whole = Math.floor(amount);
                property.seasonCarry = Math.round((amount - whole) * 1000) / 1000;
                amount = whole;
            }

            amount = Math.floor(amount);

            // Pay upkeep first — an unpaid property idles and keeps its inputs
            const upkeepCost = PlayerEconomy.getPropertyUpkeep(player, property);
            if (player.gold < upkeepCost) {
                _upkeepRow(property, prop, upkeepCost, 0, 'unpaid');
                property.daysOwned++;
                continue;
            }
            _upkeepRow(property, prop, upkeepCost, upkeepCost);
            // (the hands' wages and the repairs go to the town they come from)
            PlayerCoin.pay(world, player, upkeepCost, PlayerEconomy.propertyTown(world, tile, property) || { q: tile.q, r: tile.r });

            let producedAmount = amount;
            let producedGood = property.produces;

            // Recipe-based production (workshops, mills, bakeries, ...)
            if (PlayerEconomy.isRecipeBuilding(property.type)) {
                if (!property.activeRecipe) {
                    producedAmount = 0; // No recipe, no production
                } else {
                    const recipe = PlayerEconomy.RECIPES[property.activeRecipe];
                    if (recipe) {
                        // Check input storage
                        const inputNeeded = recipe.inputQty;
                        const outputQty = recipe.outputQty;

                        // Calculate desired runs based on production rate (which we treat as number of runs or output? Let's treat rate as raw output capacity)
                        // But for simplicity, let's say rate = number of recipe runs per day?
                        // Or rate = amount of output units? 
                        // Let's stick to rate = output units.
                        // So desired runs = amount / outputQty

                        let runs = Math.floor(amount / outputQty);
                        if (runs < 1) runs = 1; // Minimum 1 run if rate allows at least something? Or maybe strict.

                        // Draw missing input straight from sibling properties on
                        // this tile that produce it (Farm -> Mill -> Bakery chains)
                        PlayerEconomy._pullInputFromNeighbours(tile, property, recipe.input,
                            runs * inputNeeded - (property.inputStorage || 0));

                        const maxRuns = Math.floor((property.inputStorage || 0) / inputNeeded);
                        const actualRuns = Math.min(runs, maxRuns);

                        if (actualRuns > 0) {
                            property.inputStorage -= actualRuns * inputNeeded;
                            producedAmount = actualRuns * outputQty;
                            producedGood = recipe.output;
                            // Steel Forging: better smithing yields more weapons from the same iron
                            // (fractional output rounds up by chance)
                            const weaponsBonus = recipe.output === 'weapons' ? Technology.getEffectTotal(player, 'weaponsCraftBonus') : 0;
                            if (weaponsBonus > 0) {
                                const boosted = producedAmount * (1 + weaponsBonus);
                                producedAmount = Math.floor(boosted) + (Utils.random() < boosted % 1 ? 1 : 0);
                            }
                            // A local resource (coal for the forge, ...) stretches the
                            // same inputs further; fractions carry over to the next day
                            if (resBonus > 0) {
                                const boosted = producedAmount * (1 + resBonus) + (property.resourceCarry || 0);
                                producedAmount = Math.floor(boosted);
                                property.resourceCarry = boosted - producedAmount;
                            }
                        } else {
                            producedAmount = 0; // Not enough input
                        }
                    }
                }
            }

            // Storage is finite: output beyond capacity spoils or is given away
            property.wastedToday = 0;
            if (producedAmount > 0) {
                const room = Math.max(0, PlayerEconomy.getStorageCapacity(player, property) - (property.storage || 0));
                const stored = Math.min(producedAmount, room);
                property.wastedToday = producedAmount - stored;
                producedAmount = stored;
                if (property.wastedToday > 0) player._wastedToday.push({ property: property.name || property.type, type: property.type, q: prop.q, r: prop.r, good: producedGood, n: property.wastedToday });
            }
            // (what was actually put by today, for the panels and the day's
            // distribution plan: player/distribution.js)
            property.lastOutput = Math.max(0, producedAmount || 0);
            property.lastGood = producedGood;
            property.outputDay = world.day;
            if (producedAmount > 0) {
                property.storage = (property.storage || 0) + producedAmount;
                production[producedGood] = (production[producedGood] || 0) + producedAmount;
            }

            // Increment days owned
            property.daysOwned++;

            // Auto sell if enabled (simple logic)
            // (a distribution plan says where the output goes instead: player/distribution.js)
            if (property.autoSell && !property.distPlan && property.storage > 0 && producedAmount > 0) {
                const sold = PlayerEconomy._autoSellLot(world, player, tile, property, producedGood, property.storage);
                if (sold > 0) property.storage = Math.max(0, property.storage - sold);
            }
        }

        return production;
    },

    /**
     * Auto-sell `n` of `goodId` out of a property's store into the market of
     * its town (autoSellTown): at half its worth in the season, the goods into
     * the town's stock and its purse paying, only as many as it can pay for.
     * A good no market trades stays (property.autoSellBlocked says why).
     * → units sold (the caller takes them out of the store)
     */
    _autoSellLot(world, player, tile, property, goodId, n) {
        const good = goodId ? PlayerEconomy.GOODS[String(goodId).toUpperCase()] : null;
        const sellAmount = Math.floor(Number(n) || 0);
        if (!good || !(sellAmount > 0)) return 0;
        if (!SettlementMarket.tracks(good.id)) {
            // (no market trades it: it stays in store to be collected, not paid for and lost)
            property.autoSellBlocked = `No market buys ${String(good.name || good.id).toLowerCase()}: it stays in store for you to collect.`;
            return 0;
        }
        // Auto-selling into the harvest glut fetches harvest prices; the
        // goods go to the town's market and its purse pays (as far as it can)
        property.autoSellBlocked = null;
        const town = PlayerEconomy.autoSellTown(world, tile, property);
        if (!town) return 0;
        const unit = good.basePrice * 0.5 * Seasons.priceMultiplier(good.id, Seasons.today(world));
        const can = Economy.townPurse(town);
        const k = can == null || !(unit > 0) ? sellAmount : Math.min(sellAmount, Math.floor(can / unit));
        if (!(k > 0)) return 0;
        const income = Math.floor(k * unit);
        Economy.drawTown(town, income);
        SettlementMarket.add(town, good.id, k);
        player.gold += income;
        Ledger.record(player, 'properties', income);
        // (where it went, for the property's panel and the day's notice: the market
        // that has it may not be the town you are standing in)
        property.lastSale = { day: world.day, good: good.id, n: k, income, town: town.name, q: town.q, r: town.r };
        if (Array.isArray(player._autoSalesToday)) player._autoSalesToday.push({ ...property.lastSale, property: property.name || property.type });
        return k;
    },

    /**
     * Auto-sell what a property keeps besides its output (property.held, by
     * good), each good as _autoSellLot finds buyers for it; what no market
     * takes, or its purse cannot pay for, stays held. → units sold
     */
    _autoSellHeld(world, player, tile, property) {
        const held = property && property.held;
        if (!held || typeof held !== 'object') return 0;
        let sold = 0;
        for (const g of Object.keys(held).sort()) {
            const have = Math.floor(Number(held[g]) || 0);
            if (!(have > 0)) { delete held[g]; continue; }
            const k = PlayerEconomy._autoSellLot(world, player, tile, property, g, have);
            if (k > 0) { held[g] = have - k; sold += k; }
            if (!(held[g] > 0)) delete held[g];
        }
        if (!Object.keys(held).length) delete property.held;
        return sold;
    },

    /**
     * Move up to `need` units of `goodId` from the storage of other
     * properties on the same tile into a recipe building's input storage.
     */
    _pullInputFromNeighbours(tile, property, goodId, need) {
        if (need <= 0) return;
        for (const sib of PlayerEconomy.getPropertiesAt(tile)) {
            if (need <= 0) break;
            if (sib === property || sib.underConstruction || sib.produces !== goodId || !(sib.storage > 0)) continue;
            const take = Math.min(need, sib.storage);
            sib.storage -= take;
            property.inputStorage = (property.inputStorage || 0) + take;
            need -= take;
        }
    },

    /**
     * Collect goods from properties into player inventory
     */
    collectGoods(player, world) {
        if (!player.properties || player.properties.length === 0) return {};

        if (!player.inventory) player.inventory = {};
        const collected = {};

        for (const prop of player.properties) {
            const tile = world.getTile(prop.q, prop.r);
            const property = PlayerEconomy.findPropertyAt(tile, prop.type);
            if (!property) continue;
            // Taverns pay out gold directly — their storage only tallies earnings
            if (!property.produces || property.produces === 'gold' || property.storage <= 0) continue;

            // Move from property storage to player inventory (stays put if the packs are full)
            const goodType = property.produces;
            if (!PlayerInventory.addItem(player, goodType, property.storage).success) continue;
            collected[goodType] = (collected[goodType] || 0) + property.storage;
            property.storage = 0;
        }

        return collected;
    },
});
