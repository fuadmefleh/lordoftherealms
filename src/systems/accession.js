// ============================================
// ACCESSION — asking a village or town to join you, in peace
// ============================================
// Until now a settlement came to the player's crown only by founding or by
// the sword. Here a place may be INVITED: you stand in it, show what your
// House has done for it, and (if you like) lay a welcome gift on the
// council table. The elders weigh it:
//
//   · the town's standing for you — works of yours built there, the House's
//     fame in its realm (TownMemory.standing), the town's own mood
//   · the gift — real coin from your purse into the town's purse, so a rich
//     welcome counts for more in a poor place
//   · who owns it — a place no crown claims comes easily; a town of another
//     realm only turns when it is restless under it, and never a capital
//   · your own weight — ruling a realm already, or the House's prestige
//
// A yes makes it yours: a ruling player takes it into their realm (territory,
// people); otherwise it becomes your colony and counts toward Form Kingdom
// (systems/throne.js heldSettlements). A no costs a little face and the
// elders will not hear you again for a spell. A realm that loses a town this
// way remembers it. Randomness is Utils.random; settings in data/throne.json
// config.accession.
// ============================================

import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { Throne } from './throne.js';
import { TownMemory } from './townMemory.js';
import { Taxation } from './marketDynamics.js';
import { House } from './house.js';

const DEFAULTS = {
    ap: 4,
    retryDays: 20,
    base: 0.2,
    baseUnclaimed: 0.3,
    standingWeight: 0.004,
    fameWeight: 0.002,
    moodWeight: 0.012,
    prestigeWeight: 0.0015,
    ruleBonus: 0.08,
    restiveBelow: 45,
    restiveWeight: 0.006,
    foreignPenalty: 0.2,
    giftPerHead: 2,
    giftWeight: 0.35,
    giftPresets: [0, 100, 300, 800],
    minChance: 0.04,
    maxChance: 0.9,
    failReputation: -2,
    takenReputation: -12,
    successRenown: { village: 4, town: 8, city: 14 },
    loyalty: 55,
    minPopulation: 20,
};

const _num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const _clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const Accession = {
    config() {
        const c = (Throne.config() || {}).accession || {};
        return { ...DEFAULTS, ...c, successRenown: { ...DEFAULTS.successRenown, ...(c.successRenown || {}) } };
    },

    /** The AP an invitation costs. */
    apCost() { return Accession.config().ap; },

    /** Does the player already hold this place? */
    isHeld(player, world, tile) {
        const settlement = tile && tile.settlement;
        if (!settlement) return false;
        try { if (Taxation.getPlayerSettlements(player, world).some(r => r.q === tile.q && r.r === tile.r)) return true; } catch (e) { /* none */ }
        const ruled = Throne.ruledKingdom(player, world);
        return !!(ruled && settlement.kingdom === ruled.id);
    },

    /**
     * Can the player ask this place, and how likely is a yes?
     * → { ok, reason?, chance, parts: [{label, value}], gifts: [..] } (chance 0..1 for the gift in `gift`)
     */
    assess(player, world, tile, gift = 0) {
        const C = Accession.config();
        const s = tile && tile.settlement;
        if (!player || !world || !s) return { ok: false, reason: 'There is no place here to ask.', chance: 0, parts: [] };
        if (Accession.isHeld(player, world, tile)) return { ok: false, reason: `${s.name} is already yours.`, chance: 0, parts: [] };
        if (s.type === 'capital') return { ok: false, reason: `${s.name} is a seat of a crown; its council cannot give it away.`, chance: 0, parts: [] };
        if (_num(s.population) < C.minPopulation) return { ok: false, reason: `${s.name} is too small to have a council to ask.`, chance: 0, parts: [] };
        const st = s.accession;
        const day = _num(world.day);
        if (st && st.until > day) return { ok: false, reason: `The elders of ${s.name} will not hear you again for ${st.until - day} days.`, chance: 0, parts: [] };
        if (Throne.state(player).civilWar) return { ok: false, reason: 'You are fighting for another crown; no town will bind itself to you now.', chance: 0, parts: [] };

        const owner = s.kingdom ? Throne._kingdom(world, s.kingdom) : null;
        const ruled = Throne.ruledKingdom(player, world);
        const foreign = !!(owner && owner.isAlive !== false && !(ruled && owner.id === ruled.id));
        const parts = [];
        let p = foreign ? C.base - C.foreignPenalty : C.baseUnclaimed;
        parts.push({ label: foreign ? `Sworn to ${owner.name}` : 'Under no crown', value: p });

        let held = null;
        try { held = new Set(Taxation.getPlayerSettlements(player, world).map(r => `${r.q},${r.r}`)); } catch (e) { held = new Set(); }
        let standing = { score: 0, net: 0 };
        try { standing = TownMemory.standing(player, world, s, held); } catch (e) { /* none */ }
        const dStand = _num(standing.score) * C.standingWeight + _num(standing.net) * C.fameWeight;
        if (dStand) parts.push({ label: 'Your name and works there', value: dStand });
        p += dStand;

        let mood = 0;
        try { mood = TownMemory.moodOf(s); } catch (e) { mood = 0; }
        const happy = _num(s.happiness, 50);
        const dMood = mood * C.moodWeight + (foreign ? Math.max(0, C.restiveBelow - happy) * C.restiveWeight : 0);
        if (dMood) parts.push({ label: foreign ? 'Its restlessness under its crown' : 'Its mood', value: dMood });
        p += dMood;

        const prestige = House.getPrestige ? _num(House.getPrestige(player)) : 0;
        const dPres = prestige * C.prestigeWeight + (ruled ? C.ruleBonus : 0);
        if (dPres) parts.push({ label: ruled ? `Your House and your crown` : 'Your House', value: dPres });
        p += dPres;

        const g = Math.max(0, Math.floor(_num(gift)));
        if (g > 0) {
            const heads = Math.max(1, _num(s.population));
            const dGift = _clamp(g / (heads * C.giftPerHead), 0, 1) * C.giftWeight;
            parts.push({ label: `A welcome gift of ${g}g`, value: dGift });
            p += dGift;
        }
        const chance = _clamp(p, C.minChance, C.maxChance);
        return { ok: true, chance, parts, foreign, owner, ruled, gifts: C.giftPresets.slice(), settlement: s };
    },

    /** Ask the place to join. gift is paid first and kept either way. */
    invite(player, world, tile, opts = {}) {
        const C = Accession.config();
        const a = Accession.assess(player, world, tile, 0);
        if (!a.ok) return { success: false, reason: a.reason };
        const s = tile.settlement;
        const here = player.q === tile.q && player.r === tile.r;
        if (!here) return { success: false, reason: `You must stand in ${s.name} to put it to the elders.` };
        let gift = Math.max(0, Math.floor(_num(opts.gift)));
        if (gift > _num(player.gold)) return { success: false, reason: `You haven't ${gift} gold for a welcome gift.` };
        // The gift is real coin: your purse to the town's (Economy.payTown)
        if (gift > 0) {
            player.gold -= gift;
            gift = Economy.payTown(s, gift);
        }
        const chance = Accession.assess(player, world, tile, gift).chance;
        const day = _num(world.day);
        const roll = Utils.random();
        if (roll >= chance) {
            s.accession = { until: day + C.retryDays, lastBy: player.name || 'the player' };
            if (!player.reputation) player.reputation = {};
            if (s.kingdom) player.reputation[s.kingdom] = _num(player.reputation[s.kingdom]) + C.failReputation;
            return { success: false, declined: true, chance, gift, reason: `The elders of ${s.name} thank you, and decline. They will not hear you again for ${C.retryDays} days.${gift ? ' The gift stays with the town.' : ''}` };
        }
        return Accession._join(player, world, tile, a, gift, chance);
    },

    _join(player, world, tile, a, gift, chance) {
        const C = Accession.config();
        const s = tile.settlement;
        const day = _num(world.day);
        const prev = a.owner && a.foreign ? a.owner : null;
        const ruled = a.ruled;
        // Leave the old crown
        if (prev) {
            prev.territory = (prev.territory || []).filter(t => t.q !== tile.q || t.r !== tile.r);
            prev.population = Math.max(0, _num(prev.population) - _num(s.population));
            if (prev.colonization && Array.isArray(prev.colonization.colonies)) prev.colonization.colonies = prev.colonization.colonies.filter(c => c.q !== tile.q || c.r !== tile.r);
            if (!player.reputation) player.reputation = {};
            player.reputation[prev.id] = _num(player.reputation[prev.id]) + C.takenReputation;
            if (prev.relations) prev.relations.player = _num(prev.relations.player) - 10;
        }
        if (ruled) {
            s.kingdom = ruled.id;
            tile.kingdom = ruled.id;
            if (!Array.isArray(ruled.territory)) ruled.territory = [];
            if (!ruled.territory.some(t => t.q === tile.q && t.r === tile.r)) ruled.territory.push({ q: tile.q, r: tile.r });
            ruled.population = _num(ruled.population) + _num(s.population);
        } else {
            s.kingdom = null;
            tile.kingdom = null;
        }
        if (!s.colony) s.colony = {};
        s.colony.isPlayerColony = true;
        s.colony.foundedDay = s.colony.foundedDay || day;
        s.colony.loyalty = C.loyalty;
        s.colony.joinedBy = 'invitation';
        if (!Array.isArray(player.colonies)) player.colonies = [];
        if (!player.colonies.some(c => c.q === tile.q && c.r === tile.r)) player.colonies.push({ q: tile.q, r: tile.r, name: s.name, foundedDay: day, joined: true });
        delete s.accession;
        const renown = _num(C.successRenown[s.type], 4);
        player.renown = _num(player.renown) + renown;
        const text = `🤝 ${s.name} ${ruled ? `joins ${ruled.name}` : `puts itself under ${player.name || 'its new lord'}`} of its own will${prev ? `, leaving ${prev.name}` : ''}.`;
        if (Array.isArray(world.events)) world.events.push({ text, type: 'political', category: 'political', kingdom: ruled ? ruled.id : (prev ? prev.id : undefined) });
        if (Throne._log) { try { Throne._log(player, world, text); } catch (e) { /* none */ } }
        return { success: true, chance, gift, renown, text, joinedRealm: ruled ? ruled.name : null, left: prev ? prev.name : null };
    },
};
