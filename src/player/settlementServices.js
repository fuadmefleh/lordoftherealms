// ============================================
// SETTLEMENT SERVICES — what town buildings do for the player
// ============================================
// The blacksmith, temple, stable, guard tower and town hall each sell a
// service with a lasting effect. Timed effects live in `player.blessings`
// ({ key: daysRemaining }), which is already serialized and counted down
// daily by PlayerReligion.updateBlessings; the readers (army strength,
// daily movement) look them up through the helpers at the bottom.

import { Utils } from '../core/utils.js';
import { PlayerEffects } from './playerEffects.js';
import { Gossip } from '../systems/gossip.js';
import { Wanted } from '../systems/wanted.js';
import { TradeSkills } from '../systems/tradeSkills.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { GoodsOwed } from '../systems/goodsOwed.js';

// The stable's horses are the market's (data/markets.json): a riding horse out of its
// 'horse' stock, else picked out of its string of 'horses'; a horse sold to it goes into
// its 'horse' stock. A town with no market record (a bare test town) keeps the flat prices.
const MOUNT_GOODS = ['horse', 'horses'];

/** The market good the stable would sell a mount out of here, or null (none in stock). */
function _mountGood(settlement) {
    if (!settlement || !settlement.market) return null;
    return MOUNT_GOODS.find(g => SettlementMarket.available(settlement, g) >= 1) || null;
}

/** "the nearest stable with a horse to sell is at X (N hexes)" — or '' when none is near. */
function _nearestMount(world, settlement) {
    if (!world || !settlement || !Number.isFinite(settlement.q)) return '';
    const e = GoodsOwed.nearestWhere(world, settlement.q, settlement.r, (t) => t !== settlement && !!_mountGood(t), { except: settlement });
    return e ? ` The nearest with one to sell is ${e.s.name}, ${e.dist} hexes off.` : '';
}

/** Price multiplier by settlement size — bigger towns charge more. */
const SIZE_PRICE = { village: 0.85, town: 1.0, city: 1.15, capital: 1.3 };

export const SERVICE_CONFIG = {
    honedArms:  { key: 'honed_arms', days: 7, strengthBonus: 0.15, costPerUnit: 8, minCost: 25 },
    blessing:   { key: 'temple_blessing', days: 5, movementBonus: 2, healthRegen: 5, cost: 30 },
    mount:      { price: 160, movementBonus: 3, saddleCost: 25, resaleRate: 0.5, tamedHorseSale: 70 },
    fines:      { perOffense: 50, reputationGain: 3, warrantFee: 250 },
    tribute:    { tiers: [50, 150, 400], goldPerReputation: 25, maxReputation: 100 },
};

function _priceFactor(settlement) {
    return (settlement && SIZE_PRICE[settlement.type]) || 1.0;
}

/** The player pays for a service; the coin goes to the town that gave it (its purse), when there is one. */
function _spend(player, amount, category, settlement = null) {
    player.gold -= amount;
    if (settlement) Economy.payTown(settlement, amount);
    if (player.financeToday) {
        player.financeToday.expenses = player.financeToday.expenses || {};
        player.financeToday.expenses[category] = (player.financeToday.expenses[category] || 0) + amount;
    }
}

/** The player is paid by the town (the stable buying a horse): out of its purse, what it holds. → paid */
function _earn(player, amount, category, settlement = null) {
    if (settlement) amount = Economy.drawTown(settlement, amount);
    player.gold += amount;
    if (player.financeToday) {
        player.financeToday.income = player.financeToday.income || {};
        player.financeToday.income[category] = (player.financeToday.income[category] || 0) + amount;
    }
    return amount;
}

function _grantBlessing(player, key, days) {
    player.blessings = player.blessings || {};
    // Re-buying extends to the full duration; it never stacks past it.
    player.blessings[key] = Math.max(player.blessings[key] || 0, days);
}

export const SettlementServices = {
    // ──────────── BLACKSMITH ────────────

    /** Cost to hone the army's weapons at this settlement. */
    honeArmsCost(player, settlement) {
        const cfg = SERVICE_CONFIG.honedArms;
        const units = (player.army || []).length;
        return Math.round(Math.max(cfg.minCost, units * cfg.costPerUnit) * _priceFactor(settlement));
    },

    /**
     * Sharpen blades and mend armour: +15% army strength for a week — longer
     * from the town's best smith, shorter from a poor one (their Smithing
     * level against 5 adds or takes a day each; systems/tradeSkills.js).
     */
    honeArmsDays(settlement, world = null) {
        const cfg = SERVICE_CONFIG.honedArms;
        const smith = TradeSkills.master(settlement, world, 'smithing');
        return { days: Math.max(4, cfg.days + (smith ? smith.level - 5 : 0)), smith };
    },

    honeArms(player, settlement, world = null) {
        const cfg = SERVICE_CONFIG.honedArms;
        if (!player.army || player.army.length === 0) {
            return { success: false, reason: 'You have no soldiers whose arms need tending.' };
        }
        const cost = this.honeArmsCost(player, settlement);
        if (player.gold < cost) return { success: false, reason: `The smith wants ${Utils.formatGold(cost)} gold.` };
        _spend(player, cost, 'smithing', settlement);
        const { days, smith } = this.honeArmsDays(settlement, world);
        _grantBlessing(player, cfg.key, days);
        return {
            success: true, cost, days,
            message: `${smith ? `${smith.name} (Smithing ${smith.level})` : 'The smith'} hones your company's arms. Army strength +${Math.round(cfg.strengthBonus * 100)}% for ${days} days.`,
        };
    },

    // ──────────── TEMPLE ────────────

    blessingCost(settlement) {
        return Math.round(SERVICE_CONFIG.blessing.cost * _priceFactor(settlement));
    },

    /** A priest's blessing for the road: extra movement and healing for five days. */
    seekBlessing(player, settlement) {
        const cfg = SERVICE_CONFIG.blessing;
        const cost = this.blessingCost(settlement);
        if (player.gold < cost) return { success: false, reason: `The customary offering is ${Utils.formatGold(cost)} gold.` };
        _spend(player, cost, 'offerings', settlement);
        _grantBlessing(player, cfg.key, cfg.days);
        player.karma = (player.karma || 0) + 1;
        return {
            success: true, cost, days: cfg.days,
            message: `The priest blesses your journey: +${cfg.movementBonus} movement and +${cfg.healthRegen} healing each day for ${cfg.days} days. +1 karma.`,
        };
    },

    // ──────────── STABLE ────────────

    /** What a riding horse costs here: the market's ask for the horse it would sell (else the flat price). */
    mountPrice(settlement, world = null) {
        const good = _mountGood(settlement);
        const def = good ? Economy._goods()[good.toUpperCase()] : null;
        if (def) {
            // (a horse out of the string is broken to the saddle: priced as a riding horse at least)
            const ask = Economy.marketPrice(def, settlement, Economy.settlementTile(world, settlement), world);
            return Math.max(ask, good === 'horse' ? 0 : Math.round(ask * 1.5));
        }
        return Math.round(SERVICE_CONFIG.mount.price * _priceFactor(settlement));
    },

    /** Has the stable a horse to sell? → null, or why not (with the nearest town that has one). */
    mountShortage(settlement, world = null) {
        if (!settlement || !settlement.market) return null;
        if (_mountGood(settlement)) return null;
        return `The stable of ${settlement.name || 'this town'} has no horse to sell.${_nearestMount(world, settlement)}`;
    },

    /** Buy a riding horse. One mount at a time; it adds daily movement. */
    buyMount(player, settlement, day, world = null) {
        if (player.mount) return { success: false, reason: `You already ride ${player.mount.name}.` };
        const short = this.mountShortage(settlement, world);
        if (short) return { success: false, reason: short };
        const price = this.mountPrice(settlement, world);
        if (player.gold < price) return { success: false, reason: `A riding horse costs ${Utils.formatGold(price)} gold.` };
        // (out of the market's stock: the stable sells the town's own horses)
        const good = _mountGood(settlement);
        if (good) SettlementMarket.take(settlement, good, 1);
        _spend(player, price, 'horses', settlement);
        player.mount = { name: this._horseName(), price, acquiredDay: day || 0 };
        return {
            success: true, cost: price,
            message: `You buy ${player.mount.name}, a sturdy riding horse. +${SERVICE_CONFIG.mount.movementBonus} movement each day.`,
        };
    },

    /** Saddle one of your tamed horses as your mount, for the cost of tack. */
    saddleTamedHorse(player, day, settlement = null) {
        const cfg = SERVICE_CONFIG.mount;
        if (player.mount) return { success: false, reason: `You already ride ${player.mount.name}.` };
        if (!player.inventory || (player.inventory.horse || 0) < 1) {
            return { success: false, reason: 'You have no tamed horse to saddle.' };
        }
        if (player.gold < cfg.saddleCost) return { success: false, reason: `Saddle and tack cost ${Utils.formatGold(cfg.saddleCost)} gold.` };
        _spend(player, cfg.saddleCost, 'horses', settlement);
        player.inventory.horse -= 1;
        if (player.inventory.horse <= 0) delete player.inventory.horse;
        player.mount = { name: this._horseName(), price: cfg.price, acquiredDay: day || 0 };
        return {
            success: true, cost: cfg.saddleCost,
            message: `The stablehands saddle your tamed horse. You name it ${player.mount.name}. +${cfg.movementBonus} movement each day.`,
        };
    },

    /** Sell your mount back to the stable at half what it cost. */
    sellMount(player, settlement = null) {
        if (!player.mount) return { success: false, reason: 'You have no horse to sell.' };
        const value0 = Math.round((player.mount.price || SERVICE_CONFIG.mount.price) * SERVICE_CONFIG.mount.resaleRate);
        const name = player.mount.name;
        player.mount = null;
        const value = _earn(player, value0, 'horses', settlement);
        // (the horse joins the town's stock, for the next buyer)
        if (settlement && settlement.market) SettlementMarket.add(settlement, 'horse', 1);
        return { success: true, gold: value, message: `You sell ${name} for ${Utils.formatGold(value)} gold.` };
    },

    /** What the stable pays for each tamed horse: the market's worth of one (else the flat price). */
    tamedHorsePrice(settlement, world = null, count = 1) {
        if (settlement && settlement.market && SettlementMarket.tracks('horse')) {
            const n = Math.max(1, Math.floor(count));
            return Math.max(1, Math.floor(GoodsOwed.sellValue(world, settlement, 'horse', n) / n));
        }
        return SERVICE_CONFIG.mount.tamedHorseSale;
    },

    /** Sell tamed horses from your inventory to the stable: into the town's stock, as many as its purse covers. */
    sellTamedHorses(player, settlement = null, world = null) {
        const count = (player.inventory && player.inventory.horse) || 0;
        if (count < 1) return { success: false, reason: 'You have no tamed horses to sell.' };
        if (settlement && settlement.market && SettlementMarket.tracks('horse')) {
            const r = GoodsOwed.sellInto(world, settlement, 'horse', count);
            if (!(r.n > 0)) return { success: false, reason: `The stable of ${settlement.name || 'this town'} cannot pay for a horse today.` };
            player.inventory.horse = count - r.n;
            if (player.inventory.horse <= 0) delete player.inventory.horse;
            player.gold += r.gold;
            if (player.financeToday) {
                player.financeToday.income = player.financeToday.income || {};
                player.financeToday.income.horses = (player.financeToday.income.horses || 0) + r.gold;
            }
            return { success: true, gold: r.gold, count: r.n, message: `You sell ${r.n} tamed horse${r.n > 1 ? 's' : ''} for ${Utils.formatGold(r.gold)} gold.${r.n < count ? ` The stable can pay for no more today.` : ''}` };
        }
        const value0 = count * SERVICE_CONFIG.mount.tamedHorseSale;
        delete player.inventory.horse;
        const value = _earn(player, value0, 'horses', settlement);
        return { success: true, gold: value, count, message: `You sell ${count} tamed horse${count > 1 ? 's' : ''} for ${Utils.formatGold(value)} gold.` };
    },

    _horseName() {
        const names = ['Bramble', 'Ashfoot', 'Thistle', 'Copper', 'Duskmane', 'Wren', 'Old Barley', 'Storm', 'Hazel', 'Ember', 'Pike', 'Clover'];
        return names[Utils.randInt(0, names.length - 1)];
    },

    // ──────────── GUARD TOWER ────────────

    offenseCount(player) {
        const rec = player.criminalRecord || {};
        return Object.values(rec).reduce((sum, n) => sum + (Number(n) || 0), 0);
    },

    fineAmount(player, settlement) {
        return Math.round(this.offenseCount(player) * SERVICE_CONFIG.fines.perOffense * _priceFactor(settlement));
    },

    /** Bounty gold the local crown has posted on the player over gossip of their crimes. */
    bountyOwed(player, settlement) {
        const kingdomId = settlement && settlement.kingdom;
        // (plus the lesser part of the crown's long charge sheet, systems/wanted.js; a killing is not fined away)
        return kingdomId ? Gossip.bountyTotalForKingdom(player, kingdomId) + Wanted.lesserBounty(player, kingdomId) : 0;
    },

    /** True when the local crown has a warrant out for the player. */
    hasWarrant(player, settlement) {
        const kingdomId = settlement && settlement.kingdom;
        return !!(kingdomId && player.gossip && player.gossip.warrants && player.gossip.warrants[kingdomId]);
    },

    /**
     * Settle every outstanding fine and bounty: clears the criminal record,
     * pays off this crown's bounties, lifts its warrant and mends standing.
     */
    payFines(player, settlement) {
        const offenses = this.offenseCount(player);
        const bounty = this.bountyOwed(player, settlement);
        const warrant = this.hasWarrant(player, settlement);
        if (offenses === 0 && bounty === 0 && !warrant) {
            return { success: false, reason: 'Your record is clean. The guards have nothing against you.' };
        }
        const fine = this.fineAmount(player, settlement) + bounty + (warrant ? SERVICE_CONFIG.fines.warrantFee : 0);
        if (player.gold < fine) return { success: false, reason: `Your fines and bounties come to ${Utils.formatGold(fine)} gold.` };
        _spend(player, fine, 'fines', settlement);
        player.criminalRecord = {};
        const kingdomId = settlement && settlement.kingdom;
        const bountiesCleared = kingdomId ? Gossip.settleWithKingdom(player, kingdomId) : 0;
        if (kingdomId && player.reputation) {
            player.reputation[kingdomId] = Math.min(100, (player.reputation[kingdomId] || 0)
                + PlayerEffects.scaleReputationGain(player, SERVICE_CONFIG.fines.reputationGain));
        }
        const parts = [];
        if (offenses) parts.push(`${offenses} offense${offenses > 1 ? 's' : ''}`);
        if (bountiesCleared) parts.push(`${bountiesCleared} bount${bountiesCleared > 1 ? 'ies' : 'y'}`);
        if (warrant) parts.push('the warrant for your arrest');
        return {
            success: true, cost: fine, offenses, bountiesCleared, warrantLifted: warrant,
            message: `You pay ${fine} gold to settle ${parts.join(', ')}. Your name is clear here.`,
        };
    },

    // ──────────── TOWN HALL ────────────

    /** Pay tribute to the local crown in exchange for standing (1 rep per 25 gold). */
    payTribute(player, settlement, amount) {
        const cfg = SERVICE_CONFIG.tribute;
        const kingdomId = settlement && settlement.kingdom;
        if (!kingdomId) return { success: false, reason: 'No crown rules here to receive tribute.' };
        if (!(amount > 0)) return { success: false, reason: 'Choose an amount.' };
        if (player.gold < amount) return { success: false, reason: `You don't have ${Utils.formatGold(amount)} gold.` };
        player.reputation = player.reputation || {};
        const before = player.reputation[kingdomId] || 0;
        if (before >= cfg.maxReputation) return { success: false, reason: 'The crown already holds you in the highest regard.' };
        _spend(player, amount, 'tribute', settlement); // (the town hall banks it; the crown's collectors take their share)
        const gain = PlayerEffects.scaleReputationGain(player, Math.max(1, Math.floor(amount / cfg.goldPerReputation)));
        player.reputation[kingdomId] = Math.min(cfg.maxReputation, before + gain);
        return {
            success: true, cost: amount, reputationGain: player.reputation[kingdomId] - before,
            message: `You pay ${amount} gold in tribute. Reputation +${player.reputation[kingdomId] - before}.`,
        };
    },

    // ──────────── EFFECT READERS ────────────

    /** Multiplier on army strength from honed arms. */
    armyStrengthMultiplier(player) {
        return (player.blessings && player.blessings[SERVICE_CONFIG.honedArms.key] > 0)
            ? 1 + SERVICE_CONFIG.honedArms.strengthBonus
            : 1;
    },

    /** Extra movement per day from a mount and a temple blessing. */
    movementBonus(player) {
        let bonus = 0;
        if (player.mount) bonus += SERVICE_CONFIG.mount.movementBonus;
        if (player.blessings && player.blessings[SERVICE_CONFIG.blessing.key] > 0) bonus += SERVICE_CONFIG.blessing.movementBonus;
        return bonus;
    },

    /** Extra daily healing from a temple blessing. */
    healthRegenBonus(player) {
        return (player.blessings && player.blessings[SERVICE_CONFIG.blessing.key] > 0)
            ? SERVICE_CONFIG.blessing.healthRegen
            : 0;
    },
};
