
import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { Ledger } from './ledger.js';

/**
 * Housing System
 * Allows the player (and simulates NPCs) to buy houses in settlements,
 * upgrade them, and gain renown / local influence from ownership.
 */
export const Housing = {

    /* ── Data accessors ─────────────────────────────────────── */

    _getHouseTypes() {
        return (typeof DataLoader !== 'undefined' && DataLoader.housing && DataLoader.housing.houseTypes)
            ? DataLoader.housing.houseTypes : [];
    },

    _getUpgrades() {
        return (typeof DataLoader !== 'undefined' && DataLoader.housing && DataLoader.housing.upgrades)
            ? DataLoader.housing.upgrades : [];
    },

    _getInfluenceSettings() {
        return (typeof DataLoader !== 'undefined' && DataLoader.housing && DataLoader.housing.influenceSettings)
            ? DataLoader.housing.influenceSettings : {
                baseInfluencePerHouse: 5, influencePerUpgrade: 2,
                maxInfluenceFromHousing: 50, homeRestBonus: 2, dailyMaintenanceCheck: true
            };
    },

    _getSellPenalty() {
        return (typeof DataLoader !== 'undefined' && DataLoader.housing && DataLoader.housing.sellPenalty != null)
            ? DataLoader.housing.sellPenalty : 0.5;
    },

    _getNpcOwnerTitles() {
        return (typeof DataLoader !== 'undefined' && DataLoader.housing && DataLoader.housing.npcOwnerTitles)
            ? DataLoader.housing.npcOwnerTitles : ['a wealthy merchant'];
    },

    _getNpcHouseChance() {
        return (typeof DataLoader !== 'undefined' && DataLoader.housing && DataLoader.housing.npcHouseChance)
            ? DataLoader.housing.npcHouseChance : { village: 0.05, town: 0.10, capital: 0.20 };
    },

    /* ── House type helpers ──────────────────────────────────── */

    getHouseType(id) {
        return this._getHouseTypes().find(h => h.id === id) || null;
    },

    getUpgrade(id) {
        return this._getUpgrades().find(u => u.id === id) || null;
    },

    /** Houses available for purchase in a settlement of the given type */
    getAvailableHouses(settlementType) {
        return this._getHouseTypes().filter(h => h.availableIn.includes(settlementType));
    },

    /** Upgrades applicable to a given house type that are not already installed */
    getAvailableUpgrades(houseId, installedUpgradeIds) {
        return this._getUpgrades().filter(u =>
            u.requiredHouse.includes(houseId) && !installedUpgradeIds.includes(u.id)
        );
    },

    /* ── Player house queries ────────────────────────────────── */

    /** All houses the player owns: array of { q, r, house } */
    getPlayerHouses(player) {
        return player.houses || [];
    },

    /** House owned at a specific tile, or null */
    getHouseAt(player, q, r) {
        return (player.houses || []).find(h => h.q === q && h.r === r) || null;
    },

    /** Is the player currently at one of their houses? */
    isPlayerHome(player) {
        return !!this.getHouseAt(player, player.q, player.r);
    },

    /* ── Buying a house ──────────────────────────────────────── */

    /**
     * Buy a house in the settlement at (q, r).
     * Returns { success, message } object.
     */
    buyHouse(player, q, r, houseTypeId, world) {
        const houseType = this.getHouseType(houseTypeId);
        if (!houseType) return { success: false, message: 'Unknown house type.' };

        // Already own a house here?
        if (this.getHouseAt(player, q, r)) {
            return { success: false, message: 'You already own property in this settlement.' };
        }

        // Settlement check
        const tile = world.getTile(q, r);
        if (!tile || !tile.settlement) return { success: false, message: 'No settlement here.' };
        if (!houseType.availableIn.includes(tile.settlement.type)) {
            return { success: false, message: `A ${houseType.name} cannot be built in a ${tile.settlement.type}.` };
        }

        // Cost
        const cost = this._getSettlementPrice(houseType.baseCost, tile.settlement);
        if (player.gold < cost) return { success: false, message: `Not enough gold. Need ${Utils.formatGold(cost)}g.` };

        // Renown requirement
        if ((player.renown || 0) < houseType.requiredRenown) {
            return { success: false, message: `You need at least ${houseType.requiredRenown} renown.` };
        }

        // Purchase (the price goes to the town's builders and sellers: its purse)
        player.gold -= cost;
        Economy.payTown(tile.settlement, cost);
        if (!player.houses) player.houses = [];
        const house = {
            q, r,
            typeId: houseTypeId,
            upgrades: [],
            purchaseDay: world.day || 0,
            condition: 100,         // 0-100
            settlementName: tile.settlement.name,
            kingdomId: tile.kingdom || null,
        };
        player.houses.push(house);

        // Track in finances
        if (player.financeToday) {
            player.financeToday.expenses.housing = (player.financeToday.expenses.housing || 0) + cost;
        }

        // Immediate renown + reputation boost
        player.renown = (player.renown || 0) + houseType.renownBonus;
        if (house.kingdomId) {
            player.reputation[house.kingdomId] = (player.reputation[house.kingdomId] || 0) + houseType.reputationBonus;
        }

        return { success: true, message: `Purchased a ${houseType.name} in ${tile.settlement.name} for ${Utils.formatGold(cost)}g!`, cost };
    },

    /**
     * A home that comes with a position (an origin's seat: player/scenarios.js):
     * no price, no purchase renown (the standing is the origin's own). The
     * finest type the town allows, from `typeId` down. opts: { name (what it
     * is called: 'the royal apartments'), keptBy (a kingdom id: its upkeep is
     * paid from that crown's treasury while the player rules it; { guild: id }:
     * from the town's guild hall while the player is its master) }. Already
     * owning property there: that house. → the house, or null.
     */
    grantHouse(player, world, q, r, typeId, opts = {}) {
        if (!player || !world || typeof world.getTile !== 'function') return null;
        const had = this.getHouseAt(player, q, r);
        if (had) return had;
        const tile = world.getTile(q, r);
        if (!tile || !tile.settlement) return null;
        const want = this.getHouseType(typeId);
        if (!want) return null;
        const fits = this._getHouseTypes().filter(h => h.availableIn.includes(tile.settlement.type) && h.baseCost <= want.baseCost)
            .sort((a, b) => b.baseCost - a.baseCost);
        const type = fits[0];
        if (!type) return null;
        if (!player.houses) player.houses = [];
        const house = {
            q, r, typeId: type.id, upgrades: [], purchaseDay: world.day || 0, condition: 100,
            settlementName: tile.settlement.name, kingdomId: tile.kingdom || null, granted: true,
            ...(opts.name ? { name: String(opts.name) } : {}),
            ...(opts.keptBy != null ? { keptBy: opts.keptBy } : {}),
        };
        player.houses.push(house);
        return house;
    },

    /**
     * Who keeps a house (house.keptBy), paying its upkeep from their treasury:
     * the crown the player rules, or the town's guild the player is master of;
     * else null (the player pays, as for any house).
     */
    _keeper(player, world, house) {
        if (!house || house.keptBy == null || !world) return null;
        if (typeof house.keptBy === 'object') {
            const tile = typeof world.getTile === 'function' ? world.getTile(house.q, house.r) : null;
            const gs = tile && tile.settlement && tile.settlement.guilds;
            const g = gs && house.keptBy.guild ? gs[house.keptBy.guild] : null;
            return g && g.master && g.master.player ? g : null;
        }
        const ruling = player && player.throne && player.throne.ruling;
        if (!ruling || String(ruling.kingdomId) !== String(house.keptBy)) return null;
        const k = typeof world.getKingdom === 'function' ? world.getKingdom(house.keptBy) : (world.kingdoms || []).find(x => x && x.id === house.keptBy);
        return k && k.isAlive !== false ? k : null;
    },

    /** Upgrade effect keys that raise a player attribute or skill directly. */
    UPGRADE_STAT_EFFECTS: {
        strengthBonus: ['attr', 'strength'], charismaBonus: ['attr', 'charisma'],
        intelligenceBonus: ['attr', 'intelligence'], faithBonus: ['attr', 'faith'],
        commerceSkillBonus: ['skill', 'commerce'], combatSkillBonus: ['skill', 'combat'],
        leadershipSkillBonus: ['skill', 'leadership'], diplomacySkillBonus: ['skill', 'diplomacy'],
    },

    /** Add (sign 1) or remove (sign -1) an upgrade's attribute/skill bonuses. */
    _applyUpgradeStats(player, effects, sign) {
        for (const [key, [kind, stat]] of Object.entries(this.UPGRADE_STAT_EFFECTS)) {
            const amount = effects[key];
            if (!amount) continue;
            if (kind === 'attr') {
                player[stat] = Math.max(0, (player[stat] || 0) + sign * amount);
            } else {
                player.skills = player.skills || {};
                player.skills[stat] = Math.max(0, (player.skills[stat] || 0) + sign * amount);
            }
        }
    },

    /* ── Selling a house ─────────────────────────────────────── */

    sellHouse(player, q, r, world = null) {
        const idx = (player.houses || []).findIndex(h => h.q === q && h.r === r);
        if (idx === -1) return { success: false, message: 'You do not own a house here.' };

        const house = player.houses[idx];
        if (house.keptBy != null) {
            const what = house.name ? house.name.charAt(0).toUpperCase() + house.name.slice(1) : 'This house';
            return { success: false, message: `${what} go${house.name && /s$/.test(house.name) ? '' : 'es'} with your office, kept by the ${typeof house.keptBy === 'object' ? 'guild' : 'crown'}: not yours to sell.` };
        }
        const houseType = this.getHouseType(house.typeId);
        const baseValue = houseType ? houseType.baseCost : 100;
        const upgradeValue = house.upgrades.reduce((sum, uid) => {
            const u = this.getUpgrade(uid);
            return sum + (u ? u.cost : 0);
        }, 0);
        const penalty = this._getSellPenalty();
        let salePrice = Math.floor((baseValue + upgradeValue) * penalty * (house.condition / 100));
        // The buyers pay out of a town's purse, what it holds: the town the house stands in,
        // else (a house out in the country) the nearest town that keeps coin. No town, no buyer.
        const sTile = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const buyers = (sTile && sTile.settlement) || (world ? Economy.nearestPurse(world, q, r) : null);
        if (!buyers) return { success: false, message: 'There is no one about with the coin to buy it.' };
        salePrice = Utils.cents(Economy.drawTown(buyers, salePrice));

        player.gold += salePrice;
        player.houses.splice(idx, 1);
        // The upgrades' attribute/skill bonuses leave with the house
        for (const uid of house.upgrades) {
            const u = this.getUpgrade(uid);
            if (u && u.effects) this._applyUpgradeStats(player, u.effects, -1);
        }

        // Small renown/rep loss
        if (houseType) {
            player.renown = Math.max(0, (player.renown || 0) - Math.floor(houseType.renownBonus / 2));
        }

        if (player.financeToday) {
            player.financeToday.income.houseSale = (player.financeToday.income.houseSale || 0) + salePrice;
        }

        return { success: true, message: `Sold your ${houseType ? houseType.name : 'house'} for ${Utils.formatGold(salePrice)}g.`, salePrice };
    },

    /* ── Upgrading a house ───────────────────────────────────── */

    /**
     * Install an upgrade on the player's house at (q, r).
     */
    installUpgrade(player, q, r, upgradeId, world = null) {
        const house = this.getHouseAt(player, q, r);
        if (!house) return { success: false, message: 'You do not own a house here.' };

        const houseType = this.getHouseType(house.typeId);
        if (!houseType) return { success: false, message: 'Invalid house type.' };

        const upgrade = this.getUpgrade(upgradeId);
        if (!upgrade) return { success: false, message: 'Unknown upgrade.' };

        if (!upgrade.requiredHouse.includes(house.typeId)) {
            return { success: false, message: `This upgrade is not available for a ${houseType.name}.` };
        }
        if (house.upgrades.includes(upgradeId)) {
            return { success: false, message: 'Already installed.' };
        }
        if (house.upgrades.length >= houseType.maxUpgradeSlots) {
            return { success: false, message: `No upgrade slots remaining (${houseType.maxUpgradeSlots} max).` };
        }
        if (player.gold < upgrade.cost) {
            return { success: false, message: `Not enough gold. Need ${Utils.formatGold(upgrade.cost)}g.` };
        }

        player.gold -= upgrade.cost;
        // (the masons and joiners are the town's: with the world, the coin reaches its purse)
        const uTile = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        if (uTile && uTile.settlement) Economy.payTown(uTile.settlement, upgrade.cost);
        house.upgrades.push(upgradeId);

        if (player.financeToday) {
            player.financeToday.expenses.housing = (player.financeToday.expenses.housing || 0) + upgrade.cost;
        }

        // Apply one-time renown/reputation from upgrade
        const effects = upgrade.effects || {};
        // Attribute and skill bonuses last as long as you own the house
        this._applyUpgradeStats(player, effects, 1);
        if (effects.renownBonus) player.renown = (player.renown || 0) + effects.renownBonus;
        if (effects.reputationBonus && house.kingdomId) {
            player.reputation[house.kingdomId] = (player.reputation[house.kingdomId] || 0) + effects.reputationBonus;
        }

        return { success: true, message: `Installed ${upgrade.name} in your ${houseType.name}!` };
    },

    /* ── Aggregate bonuses ───────────────────────────────────── */

    /**
     * Compute the total ongoing bonuses from all of the player's houses + upgrades.
     * Called during rest / endDay / stat checks.
     */
    getTotalBonuses(player) {
        const bonuses = {
            renown: 0, reputation: {},    // per-kingdom
            stamina: 0, healthRegen: 0,
            strength: 0, charisma: 0, intelligence: 0, faith: 0,
            commerce: 0, combat: 0, leadership: 0, diplomacy: 0,
            movement: 0, visibility: 0, defense: 0,
            karmaPerDay: 0, maintenanceReduction: 0,
        };

        for (const house of (player.houses || [])) {
            const ht = this.getHouseType(house.typeId);
            if (!ht) continue;

            // Base house bonuses (already given once on purchase for renown/rep, but stamina/health are ongoing)
            bonuses.stamina += ht.staminaBonus || 0;
            bonuses.healthRegen += ht.healthRegenBonus || 0;

            // Upgrade bonuses
            for (const uid of house.upgrades) {
                const u = this.getUpgrade(uid);
                if (!u || !u.effects) continue;
                const e = u.effects;
                if (e.healthRegenBonus) bonuses.healthRegen += e.healthRegenBonus;
                if (e.strengthBonus)    bonuses.strength += e.strengthBonus;
                if (e.charismaBonus)    bonuses.charisma += e.charismaBonus;
                if (e.intelligenceBonus) bonuses.intelligence += e.intelligenceBonus;
                if (e.faithBonus)       bonuses.faith += e.faithBonus;
                if (e.commerceSkillBonus) bonuses.commerce += e.commerceSkillBonus;
                if (e.combatSkillBonus)   bonuses.combat += e.combatSkillBonus;
                if (e.leadershipSkillBonus) bonuses.leadership += e.leadershipSkillBonus;
                if (e.diplomacySkillBonus)  bonuses.diplomacy += e.diplomacySkillBonus;
                if (e.movementBonus)    bonuses.movement += e.movementBonus;
                if (e.visibilityBonus)  bonuses.visibility += e.visibilityBonus;
                if (e.defenseBonus)     bonuses.defense += e.defenseBonus;
                if (e.karmaPerDay)      bonuses.karmaPerDay += e.karmaPerDay;
                if (e.maintenanceReduction) bonuses.maintenanceReduction += e.maintenanceReduction;
                if (e.renownBonus)      bonuses.renown += e.renownBonus;
                if (e.reputationBonus && house.kingdomId) {
                    bonuses.reputation[house.kingdomId] = (bonuses.reputation[house.kingdomId] || 0) + e.reputationBonus;
                }
            }
        }

        return bonuses;
    },

    /** Influence one house carries: base + per upgrade + upgrades' influenceBonus (Great Hall). */
    getHouseInfluence(house) {
        if (!house || !this.getHouseType(house.typeId)) return 0;
        const settings = this._getInfluenceSettings();
        let influence = (settings.baseInfluencePerHouse || 0) + (house.upgrades || []).length * (settings.influencePerUpgrade || 0);
        for (const uid of house.upgrades || []) {
            const u = this.getUpgrade(uid);
            if (u && u.effects && u.effects.influenceBonus) influence += u.effects.influenceBonus;
        }
        return influence;
    },

    /**
     * Calculate the player's total housing influence score (capped).
     * It helps negotiations with lords everywhere (getNegotiationBonus).
     */
    getInfluence(player) {
        const settings = this._getInfluenceSettings();
        let influence = 0;
        for (const house of (player.houses || [])) influence += this.getHouseInfluence(house);
        return Math.min(influence, settings.maxInfluenceFromHousing || 50);
    },

    /**
     * Local influence in `settlement` from houses the player owns there —
     * merchants give a known householder better prices.
     */
    getLocalInfluence(player, settlement) {
        if (!player || !settlement) return 0;
        let influence = 0;
        for (const house of (player.houses || [])) {
            const here = (typeof settlement.q === 'number' && house.q === settlement.q && house.r === settlement.r)
                || (settlement.name && house.settlementName === settlement.name);
            if (here) influence += this.getHouseInfluence(house);
        }
        return Math.min(influence, this._getInfluenceSettings().maxInfluenceFromHousing || 50);
    },

    /** Fractional price advantage in a settlement where you own a house (0.3% per point). */
    getLocalTradeBonus(player, settlement) {
        const per = this._getInfluenceSettings().tradeBonusPerLocalInfluence;
        return this.getLocalInfluence(player, settlement) * (per != null ? per : 0.003);
    },

    /** Added chance when negotiating with lords from total housing influence (0.2% per point). */
    getNegotiationBonus(player) {
        const per = this._getInfluenceSettings().negotiationPerInfluence;
        return this.getInfluence(player) * (per != null ? per : 0.002);
    },

    /* ── Daily processing ────────────────────────────────────── */

    /**
     * Called every day from game.endDay().
     * Handles maintenance costs, condition decay, home-rest bonuses, karma, NPC sim.
     */
    processDaily(player, world) {
        const houses = player.houses || [];
        // (the houses whose upkeep went short today, for the day's notices: ui/game/endDay.js)
        const unpaid = [];
        if (houses.length === 0) return { unpaid };

        let totalMaintenance = 0;
        const bonuses = this.getTotalBonuses(player);
        // (each house's upkeep is paid to its town — the builders, servants and carters
        // are its people — and only what the purse holds: a house left unpaid decays)
        let purse = Math.max(0, Number(player.gold) || 0);

        for (const house of houses) {
            const ht = this.getHouseType(house.typeId);
            if (!ht) continue;

            // Maintenance (reduced by servants' quarters)
            let maint = ht.maintenanceCost;
            if (bonuses.maintenanceReduction > 0) {
                maint = Math.max(0.1, Math.round(maint * (1 - bonuses.maintenanceReduction) * 100) / 100);
            }
            // (a seat kept by the crown the player rules: paid from its treasury, as far as it holds)
            const keeper = this._keeper(player, world, house);
            let paid;
            if (keeper) {
                paid = Math.min(Math.max(0, Number(keeper.treasury) || 0), maint);
                keeper.treasury = (Number(keeper.treasury) || 0) - paid;
            } else {
                paid = Math.min(purse, maint);
                purse -= paid;
                totalMaintenance += paid;
            }
            const tile = world && typeof world.getTile === 'function' ? world.getTile(house.q, house.r) : null;
            // (a house out in the country, or in a town that takes no coin: the nearest town's people)
            if (paid > 0 && !(tile && tile.settlement && Economy.payTown(tile.settlement, paid) > 0)
                && !Economy.payNearest(world, house.q, house.r, paid)) MoneySupply.leak(world, -paid, 'housing');

            if (paid < maint) unpaid.push({ house, name: house.name || ht.name, owed: Math.round((maint - paid) * 100) / 100, condition: house.condition, keeper: !!keeper });
            // Condition degrades slowly (1% every 30 days, approx); faster unkept
            if (Utils.random() < (paid < maint ? 0.2 : 0.033)) {
                house.condition = Math.max(10, house.condition - 1);
            }
        }

        // Deduct maintenance
        if (totalMaintenance > 0) {
            player.gold -= totalMaintenance;
            Ledger.record(player, 'housing', -totalMaintenance);
        }

        // Karma from chapel
        if (bonuses.karmaPerDay > 0) {
            player.karma = (player.karma || 0) + bonuses.karmaPerDay;
        }

        // If resting at home, bonus stamina & health
        if (this.isPlayerHome(player)) {
            const settings = this._getInfluenceSettings();
            player.health = Math.min(player.maxHealth, player.health + bonuses.healthRegen);
            // Extra stamina applied at rest-time via getHomeStaminaBonus
        }
        return { unpaid };
    },

    /**
     * Extra stamina the player receives when resting at a house they own.
     * Called by ActionMenu rest / player.endDay helpers.
     */
    getHomeStaminaBonus(player) {
        if (!this.isPlayerHome(player)) return 0;
        const bonuses = this.getTotalBonuses(player);
        return bonuses.stamina + (this._getInfluenceSettings().homeRestBonus || 0);
    },

    /* ── NPC house simulation ────────────────────────────────── */

    /**
     * Generate simulated NPC-owned houses for a settlement tile.
     * Creates them lazily & caches on tile.npcHouses.
     */
    getNpcHouses(tile) {
        if (!tile || !tile.settlement) return [];
        if (tile._npcHouses) return tile._npcHouses;

        const chances = this._getNpcHouseChance();
        const titles = this._getNpcOwnerTitles();
        const types = this.getAvailableHouses(tile.settlement.type);
        const npcHouses = [];

        // Larger settlements → more NPC homeowners
        const maxNpc = tile.settlement.type === 'capital' ? 8 :
                       tile.settlement.type === 'town' ? 4 : 2;

        for (let i = 0; i < maxNpc; i++) {
            const chance = chances[tile.settlement.type] || 0.05;
            if (Utils.random() < chance * 3) { // higher chance so settlements feel lived-in
                const ht = types[Math.floor(Utils.random() * types.length)];
                if (!ht) continue;
                const numUpgrades = Math.floor(Utils.random() * (ht.maxUpgradeSlots + 1));
                npcHouses.push({
                    owner: titles[Math.floor(Utils.random() * titles.length)],
                    typeId: ht.id,
                    upgrades: numUpgrades,
                });
            }
        }

        tile._npcHouses = npcHouses;
        return npcHouses;
    },

    /* ── Repair ──────────────────────────────────────────────── */

    /**
     * Repair a house back to 100% condition.
     * Cost = baseCost * 0.1 * (100 - condition)/100
     */
    repairHouse(player, q, r, world = null) {
        const house = this.getHouseAt(player, q, r);
        if (!house) return { success: false, message: 'No house to repair.' };
        if (house.condition >= 100) return { success: false, message: 'House is in perfect condition.' };

        const ht = this.getHouseType(house.typeId);
        const baseCost = ht ? ht.baseCost : 200;
        const damagePercent = (100 - house.condition) / 100;
        const repairCost = Math.max(5, Math.floor(baseCost * 0.1 * damagePercent));

        if (player.gold < repairCost) {
            return { success: false, message: `Not enough gold. Repairs cost ${Utils.formatGold(repairCost)}g.` };
        }

        player.gold -= repairCost;
        house.condition = 100;
        // The masons' wages go into the town's purse
        const rTile = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        if (rTile && rTile.settlement) Economy.payTown(rTile.settlement, repairCost);

        if (player.financeToday) {
            player.financeToday.expenses.housing = (player.financeToday.expenses.housing || 0) + repairCost;
        }

        return { success: true, message: `Repaired your ${ht ? ht.name : 'house'} for ${Utils.formatGold(repairCost)}g.`, repairCost };
    },

    /* ── Price helpers ───────────────────────────────────────── */

    /** Settlement type multiplier on base cost */
    _getSettlementPrice(baseCost, settlement) {
        const multipliers = { village: 0.8, town: 1.0, capital: 1.4 };
        const m = multipliers[settlement.type] || 1.0;
        return Math.floor(baseCost * m);
    },

    /** Total value of a house (for display) */
    getHouseValue(house) {
        const ht = this.getHouseType(house.typeId);
        const base = ht ? ht.baseCost : 100;
        const upgradeVal = house.upgrades.reduce((s, uid) => {
            const u = this.getUpgrade(uid);
            return s + (u ? u.cost : 0);
        }, 0);
        return Math.floor((base + upgradeVal) * (house.condition / 100));
    },

    /* ── Save / Load helpers ─────────────────────────────────── */

    /** Prepare player data for serialization (no-op since houses are on player) */
    prepareForSave(player) {
        // houses[] is already a plain serialisable array on the player object.
        // Nothing special needed. NPC houses (_npcHouses) are transient and regenerated.
    },
};
