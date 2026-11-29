// ============================================
// LEGENDARY ARTIFACTS — Discovery, fragments, and reforging
// ============================================

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Quests } from './quests.js';
import { House } from './house.js';
import { MoneySupply } from '../world/moneySupply.js';
import { LostHoards } from '../world/lostHoards.js';
import { Economy } from '../world/economy.js';


export const LegendaryArtifacts = {
    _getDefinitions() {
        if (typeof DataLoader !== 'undefined' && DataLoader.artifacts && Array.isArray(DataLoader.artifacts.artifacts)) {
            return DataLoader.artifacts.artifacts;
        }
        return [];
    },

    initialize(player) {
        if (!player.artifacts) {
            player.artifacts = {
                fragments: {},
                forged: [],
                discovered: [],
            };
        }

        if (!player.artifacts.fragments || typeof player.artifacts.fragments !== 'object') {
            player.artifacts.fragments = {};
        }
        if (!Array.isArray(player.artifacts.forged)) {
            player.artifacts.forged = [];
        }
        if (!Array.isArray(player.artifacts.discovered)) {
            player.artifacts.discovered = [];
        }
    },

    /**
     * Sum of one lasting effect across the artifacts the player has reforged
     * (data/artifacts.json `passive`): battlePower, moraleBonus,
     * casualtyReduction, reputationGain, propertyIncome, tradeBonus,
     * shipSpeed, dailyHeal, karmaPerDay.
     */
    getPassiveTotal(player, key) {
        const forged = player && player.artifacts && player.artifacts.forged;
        if (!Array.isArray(forged) || forged.length === 0) return 0;
        let total = 0;
        for (const id of forged) {
            const def = this.getArtifactById(id);
            if (def && def.passive && typeof def.passive[key] === 'number') total += def.passive[key];
        }
        return total;
    },

    /** Daily blessings of reforged relics (the Chalice heals and purifies). Returns { healed }. */
    processDaily(player) {
        const heal = this.getPassiveTotal(player, 'dailyHeal');
        const before = player.health || 0;
        if (heal > 0) player.health = Math.min(player.maxHealth || 100, before + heal);
        const karma = this.getPassiveTotal(player, 'karmaPerDay');
        if (karma > 0) player.karma = (player.karma || 0) + karma;
        return { healed: (player.health || 0) - before };
    },

    getArtifactById(id) {
        return this._getDefinitions().find(artifact => artifact.id === id) || null;
    },

    getFragmentCount(player, artifactId) {
        this.initialize(player);
        return player.artifacts.fragments[artifactId] || 0;
    },

    getForgeableArtifacts(player) {
        this.initialize(player);
        return this._getDefinitions().filter(artifact => {
            if (player.artifacts.forged.includes(artifact.id)) return false;
            return (player.artifacts.fragments[artifact.id] || 0) >= artifact.fragmentsRequired;
        });
    },

    hasForgeableArtifacts(player) {
        return this.getForgeableArtifacts(player).length > 0;
    },

    getProgress(player) {
        this.initialize(player);
        return this._getDefinitions().map(artifact => ({
            ...artifact,
            fragmentsOwned: player.artifacts.fragments[artifact.id] || 0,
            isForged: player.artifacts.forged.includes(artifact.id),
            isDiscovered: player.artifacts.discovered.includes(artifact.id),
            isForgeable: (player.artifacts.fragments[artifact.id] || 0) >= artifact.fragmentsRequired && !player.artifacts.forged.includes(artifact.id),
        }));
    },

    _chooseArtifactForFragment(player, poiType) {
        const progress = this.getProgress(player)
            .filter(artifact => !artifact.isForged)
            .sort((a, b) => a.fragmentsOwned - b.fragmentsOwned);

        if (progress.length === 0) return null;

        const biased = progress.filter(artifact => Array.isArray(artifact.poiBias) && artifact.poiBias.includes(poiType));
        if (biased.length > 0 && Utils.random() < 0.75) {
            return Utils.randPick(biased);
        }

        return Utils.randPick(progress);
    },

    _chooseUndiscoveredArtifact(player, poiType, world = null) {
        // (one of each relic lies whole in the world's ruins, ever: one found by any life or House is not there to find again)
        const candidates = this.getProgress(player).filter(artifact => !artifact.isDiscovered && !artifact.isForged && !LostHoards.relicFound(world, artifact.id));
        if (candidates.length === 0) return null;

        const biased = candidates.filter(artifact => Array.isArray(artifact.poiBias) && artifact.poiBias.includes(poiType));
        if (biased.length > 0 && Utils.random() < 0.8) {
            return Utils.randPick(biased);
        }

        return Utils.randPick(candidates);
    },

    /**
     * Award one fragment of a relic (biased by the site type), as found by
     * exploring a POI or at the bottom of a delve (systems/delves.js).
     * Returns the same shape as a fragment discovery from discoverFromPOI.
     */
    grantFragment(player, poiType) {
        this.initialize(player);
        const artifact = this._chooseArtifactForFragment(player, poiType);
        if (!artifact) return { found: false };

        player.artifacts.fragments[artifact.id] = (player.artifacts.fragments[artifact.id] || 0) + 1;
        player.artifacts.discovered = Array.from(new Set([...(player.artifacts.discovered || []), artifact.id]));
        const fragmentsOwned = player.artifacts.fragments[artifact.id];
        const completedSet = fragmentsOwned >= artifact.fragmentsRequired;

        if (typeof Quests !== 'undefined') {
            Quests.generateAvailableQuests(player);
        }

        return {
            found: true,
            type: 'fragment',
            artifact,
            fragmentsOwned,
            fragmentsRequired: artifact.fragmentsRequired,
            completedSet,
            lore: completedSet
                ? `This fragment completes the set needed to reforge ${artifact.name}.`
                : `The fragment bears markings matching legends of ${artifact.name}.`,
        };
    },

    discoverFromPOI(player, world, tile, poi) {
        this.initialize(player);
        if (!poi) return { found: false };

        const fragmentChanceByType = {
            ruins: 0.38,
            monument: 0.3,
            cave: 0.26,
            shrine: 0.14,
            oasis: 0.12,
        };

        const directArtifactChanceByType = {
            ruins: 0.05,
            monument: 0.04,
            cave: 0.03,
            shrine: 0.01,
            oasis: 0.01,
        };

        const directChance = directArtifactChanceByType[poi.type] || 0.02;
        const fragmentChance = fragmentChanceByType[poi.type] || 0.16;

        const roll = Utils.random();

        if (roll < directChance) {
            const artifact = this._chooseUndiscoveredArtifact(player, poi.type, world);
            if (artifact) {
                player.artifacts.discovered.push(artifact.id);
                player.artifacts.forged.push(artifact.id);
                LostHoards.markRelic(world, artifact.id);

                const reward = artifact.reforgeRewards || {};
                // (the old coin buried with the relic in the ruin: the old world's, finite — one hoard
                // with each relic, and each relic lies whole in the world once (LostHoards.markRelic),
                // so it is found once in the world's whole run; booked found, as an old hoard is)
                if (reward.gold) { player.gold += reward.gold; MoneySupply.leak(world, reward.gold, 'relicHoard'); }
                if (reward.renown) player.renown += reward.renown;
                if (reward.combatSkill) player.skills.combat = Math.min(10, (player.skills.combat || 0) + reward.combatSkill);
                if (reward.diplomacySkill) player.skills.diplomacy = Math.min(10, (player.skills.diplomacy || 0) + reward.diplomacySkill);
                if (reward.cartographySkill) player.skills.cartography = Math.min(10, (player.skills.cartography || 0) + reward.cartographySkill);

                return {
                    found: true,
                    type: 'artifact',
                    artifact,
                    lore: `You recover the complete ${artifact.name}. Some relics survive the ages whole.`,
                };
            }
        }

        if (roll < fragmentChance) {
            return this.grantFragment(player, poi.type);
        }

        return { found: false };
    },

    reforgeArtifact(player, artifactId, world = null) {
        this.initialize(player);
        const artifact = this.getArtifactById(artifactId);
        if (!artifact) return { success: false, reason: 'Unknown artifact.' };

        if (player.artifacts.forged.includes(artifact.id)) {
            return { success: false, reason: `${artifact.name} has already been reforged.` };
        }

        const owned = player.artifacts.fragments[artifact.id] || 0;
        if (owned < artifact.fragmentsRequired) {
            return { success: false, reason: `Need ${artifact.fragmentsRequired} fragments (${owned} owned).` };
        }

        player.artifacts.fragments[artifact.id] = owned - artifact.fragmentsRequired;
        player.artifacts.forged.push(artifact.id);
        // (made whole, it is in the world: no ruin holds it whole to be found again)
        if (world) LostHoards.markRelic(world, artifact.id);

        const reward = { ...(artifact.reforgeRewards || {}) };
        // A legend made whole draws collectors and the faithful: their gifts come out of the
        // nearest town's purse (at most a tenth of it). No town that keeps coin, no gifts.
        if (reward.gold) {
            const town = world ? Economy.nearestPurse(world, player.q, player.r) : null;
            const want = town ? Math.min(reward.gold, Math.floor((Economy.townPurse(town) || 0) * 0.1)) : 0;
            const paid = want > 0 ? Economy.drawTown(town, want) : 0;
            player.gold = Utils.cents((player.gold || 0) + paid);
            reward.gold = paid;
            if (paid > 0) reward.goldFrom = town.name || null;
        }
        if (reward.renown) player.renown += reward.renown;
        if (reward.combatSkill) player.skills.combat = Math.min(10, (player.skills.combat || 0) + reward.combatSkill);
        if (reward.diplomacySkill) player.skills.diplomacy = Math.min(10, (player.skills.diplomacy || 0) + reward.diplomacySkill);
        if (reward.cartographySkill) player.skills.cartography = Math.min(10, (player.skills.cartography || 0) + reward.cartographySkill);

        if (typeof Quests !== 'undefined') {
            Quests.generateAvailableQuests(player);
        }

        // A legend made whole is the House's to boast of (systems/house.js)
        const prestige = House.recordPlayerDeed(player, world, 'artifactReforged', {
            reason: `reforged ${artifact.name}`,
            chronicle: `The House made ${artifact.name} whole again.`, tags: ['artifact', 'artifactReforged'],
        });

        return { success: true, artifact, reward, prestige };
    },
};
