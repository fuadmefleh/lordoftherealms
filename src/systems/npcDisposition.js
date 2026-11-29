// ============================================
// NPC DISPOSITION — what an inner-map NPC's opinion of the player *does*
// ============================================
// The dialog writes a per-NPC memory (`npc._dialogMemory`: disposition,
// threatened, giftsReceived, playerTitle, ...). This module turns that memory
// into concrete effects so the numbers matter:
//
//   - shop prices, both ways, from disposition + personality traits
//   - gifts make later goodwill grow faster; threats make it grow slower,
//     make the NPC fearful, and can get them to refuse trade or report you
//   - a successful threat or persuasion grants something real (coin, map
//     knowledge, a treasure map, a hidden cache, true intel, a discount)
//   - harming / killing an NPC turns their family and friends against you
//
// Pure domain logic: no globals, randomness via Utils (seedable).

import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { NpcFamily } from './npcFamily.js';
import { Cartography } from './cartography.js';
import { Traits } from './traits.js';
import { Underworld } from './underworld.js';
import { Fame } from './fame.js';
import { StreetCrime } from './streetCrime.js';
import { Romance } from './romance.js';
// (what a townsperson remembers of the player's House, years on: systems/npcMemory.js)
import { NpcMemory } from './npcMemory.js';
import { Names } from '../core/names.js';
import { Economy } from '../world/economy.js';
import { GoodsOwed } from './goodsOwed.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Brands } from '../world/brands.js';
import { Townsfolk } from './townsfolk.js';
// (a family that owes your House blood will not deal with you: systems/bloodFeuds.js; run time only)
import { BloodFeuds } from './bloodFeuds.js';
import { DataLoader } from '../core/dataLoader.js';
// (the real places a promise points at: the outlaws' lair, an old ruin, what the market lacks — systems/npcKnowledge.js)
import { NpcKnowledge } from './npcKnowledge.js';
import { OutlawLairs } from './outlawLairs.js';

/**
 * What a flattered NPC actually hands over — aligned index-for-index with the
 * flatterSuccess lines in data/npcDialog.json (byType), so each promise is
 * kept. A line that names a place ({lair}, {site}, {good}) is filled from the
 * world by the reward (NpcDisposition._keepPromise); where the world has no
 * such place they say so instead. Each NPC rewards flattery once.
 */
export const FLATTER_REWARDS = {
    merchant:       [{ kind: 'market' }, { kind: 'discount', amount: 0.10 }],
    guard:          [{ kind: 'lair' }, { kind: 'intel' }],
    farmer:         [{ kind: 'item', item: 'grain', qty: 4 }, { kind: 'cache', lo: 10, hi: 40 }],
    priest:         [{ kind: 'karma', amount: 3 }, { kind: 'heal', amount: 15 }],
    blacksmith_npc: [{ kind: 'discount', amount: 0.10 }, { kind: 'reveal' }],
    villager:       [{ kind: 'item', item: 'bread', qty: 1 }, { kind: 'site' }],
    child:          [{ kind: 'cache', lo: 1, hi: 6 }, { kind: 'cache', lo: 3, hi: 12 }],
    noble:          [{ kind: 'reputation', amount: 2 }, { kind: 'reputation', amount: 3 }],
    traveler:       [{ kind: 'reveal' }, { kind: 'reveal' }],
    beggar:         [{ kind: 'cache', lo: 10, hi: 40 }, { kind: 'intel' }],
};

/**
 * What an intimidated NPC gives up — aligned with the threatSuccess lines in
 * data/npcDialog.json: coin (the old way: out of their purse), or what the
 * line promises — a discount, the outlaws' lair put on the map, the realm's
 * true books, food or a blade out of the town's stores. Once per NPC.
 */
export const THREAT_REWARDS = {
    merchant:       [{ kind: 'discount', amount: 0.10 }, { kind: 'gold' }],
    guard:          [{ kind: 'gold' }, { kind: 'lair' }],
    farmer:         [{ kind: 'lair' }, { kind: 'item', item: 'bread', qty: 2 }],
    priest:         [{ kind: 'gold' }, { kind: 'intel' }],
    blacksmith_npc: [{ kind: 'lair' }, { kind: 'item', item: 'weapons', qty: 1 }],
    villager:       [{ kind: 'lair' }, { kind: 'intel' }],
    child:          [{ kind: 'gold' }, { kind: 'site' }],
    noble:          [{ kind: 'gold' }, { kind: 'intel' }],
    traveler:       [{ kind: 'lair' }, { kind: 'reveal' }],
    beggar:         [{ kind: 'lair' }, { kind: 'gold' }],
};

/** The street-dialog tables (data/npcDialog.json), {} before the data loads. */
function _dlg() {
    const d = DataLoader._gamedata && DataLoader._gamedata.npcDialog;
    return d && typeof d === 'object' ? d : {};
}
function _hpick(arr, seed) {
    return Array.isArray(arr) && arr.length ? arr[(Utils.hashStr(String(seed)) >>> 0) % arr.length] : null;
}
function _fillVars(text, vars) {
    return String(text || '').replace(/{(w+)}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
}
function _npcKey(npc) {
    return (npc && (npc.uid || npc.id || npc.name)) || 'npc';
}

/** Price shift per personality trait (positive = dearer for the player). */
export const TRAIT_PRICE_MODS = {
    generous: -0.08,
    kind: -0.05,
    jovial: -0.03,
    curious: 0,
    witty: 0,
    quiet: 0,
    bold: 0.02,
    cautious: 0.03,
    stubborn: 0.04,
    stern: 0.05,
    greedy: 0.12,
};

/** Coin an intimidated NPC hands over, by type ([min, max]). */
const EXTORTION_GOLD = {
    merchant: [20, 60], noble: [30, 80], blacksmith_npc: [15, 40], traveler: [10, 30],
    priest: [5, 20], farmer: [3, 12], villager: [3, 12], beggar: [0, 2], child: [0, 3], guard: [10, 25],
};

const TRADER_TYPES = new Set(['merchant', 'traveler', 'blacksmith_npc']);

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

export const NpcDisposition = {
    /** Get (creating if needed) the dialog memory of an NPC. */
    getMemory(npc) {
        if (!npc._dialogMemory) {
            npc._dialogMemory = {
                timesSpoken: 0,      // Total conversations
                disposition: 50,     // 0=hostile, 50=neutral, 100=friendly
                lastAction: null,    // Last player action toward this NPC
                giftsReceived: 0,    // How many gifts
                threatened: false,   // Ever threatened (cleared by making amends)
                flattered: false,    // Ever flattered
                questOffered: false, // Already offered a quest this session
                rumorsTold: 0,       // How many rumors shared
                playerTitle: null,   // Last known player title
            };
        }
        return npc._dialogMemory;
    },

    /**
     * Multiplier on future positive disposition gains: gifts build a habit of
     * goodwill (+10% per gift, up to +50%); a threatened NPC warms at half speed.
     * The player's earned traits colour it too: the Generous and the Beloved
     * are warmed to quickly, a Dread Lord is loved by none.
     */
    gainMultiplier(npc, player = null) {
        const mem = NpcDisposition.getMemory(npc);
        let mult = 1 + Math.min(0.5, (mem.giftsReceived || 0) * 0.1);
        if (mem.threatened) mult *= 0.5;
        if (player) mult *= Traits.npcWarmthMultiplier(player);
        // A known thieves' guild member: guards and priests cool, beggars warm
        if (player) mult *= Underworld.npcWarmthFactor(player, npc.type);
        return mult;
    },

    /**
     * Change an NPC's disposition, applying the gift/threat multiplier to
     * positive changes. Returns the change actually applied.
     */
    adjustDisposition(npc, delta, player = null) {
        const mem = NpcDisposition.getMemory(npc);
        let applied = delta > 0 ? Math.max(1, Math.round(delta * NpcDisposition.gainMultiplier(npc, player))) : Math.round(delta);
        const before = mem.disposition;
        mem.disposition = clamp(before + applied, 0, 100);
        applied = mem.disposition - before;
        return applied;
    },

    /**
     * Record a gift; three gifts after a threat make amends. With the giver
     * passed in, the gift counts toward Generous (and Merciful for the poor).
     */
    recordGift(npc, player = null) {
        const mem = NpcDisposition.getMemory(npc);
        mem.giftsReceived = (mem.giftsReceived || 0) + 1;
        const needy = npc.type === 'beggar' || npc.type === 'child';
        Traits.recordDeeds(player, { generosity: 1, mercy: needy ? 1 : 0, popularity: 0.5 });
        if (mem.threatened) {
            mem.amends = (mem.amends || 0) + 1;
            if (mem.amends >= 3) {
                mem.threatened = false;
                mem.fearful = false;
                mem.amends = 0;
                return { forgiven: true };
            }
        }
        return { forgiven: false };
    },

    /**
     * Trade price modifiers for this NPC.
     * @returns {{ buy:number, sell:number, pct:number, reasons:Array<{label:string,pct:number}>, refuses:boolean, refuseReason?:string }}
     *   buy  — multiplier on what the player pays
     *   sell — multiplier on what the NPC pays the player
     *   pct  — net % change to buy prices (for display)
     */
    getPriceModifiers(npc, ctx = null) {
        const mem = NpcDisposition.getMemory(npc);
        const reasons = [];
        const d = mem.disposition;

        if (mem.threatened && d < 25) {
            return {
                buy: 1, sell: 1, pct: 0, reasons, refuses: true,
                refuseReason: `${npc.name || 'They'} won't deal with someone who threatened them.`,
            };
        }
        // Haggled past their patience today (player/haggling.js): no deal till tomorrow
        if (mem.haggleSpurned != null && ctx && ctx.world && mem.haggleSpurned === Math.floor(Number(ctx.world.day) || 0)) {
            return { buy: 1, sell: 1, pct: 0, reasons, refuses: true, refuseReason: `${npc.name || 'They'} won't deal with you again today: you haggled them past their patience.` };
        }
        // Saw the player beat or kill someone in the street (systems/streetCrime.js)
        const street = StreetCrime.tradeRefusal(npc);
        if (street.refuses) return { buy: 1, sell: 1, pct: 0, reasons, refuses: true, refuseReason: street.reason };

        // What they remember of the player's House: a grudge long held, a kindness not forgotten
        const memPlayer = ctx && ctx.player;
        const remembered = memPlayer && npc._person ? NpcMemory.priceShift((ctx && ctx.world) || null, npc, memPlayer) : null;
        if (remembered && remembered.refuses) return { buy: 1, sell: 1, pct: 0, reasons, refuses: true, refuseReason: remembered.reason };
        // Their family owes your House blood vengeance (systems/bloodFeuds.js)
        const blood = memPlayer && ctx.world ? BloodFeuds.refusesTrade(ctx.world, memPlayer, npc) : null;
        if (blood && blood.refuses) return { buy: 1, sell: 1, pct: 0, reasons, refuses: true, refuseReason: blood.reason };
        // A court's brand (world/brands.js): respectable folk of the realm that burned it will not deal
        const branded = memPlayer && ctx.kingdomId != null ? memPlayer : null;
        if (branded && Brands.refuses(branded, ctx.kingdomId, npc.type, (ctx && ctx.world) || null)) {
            return { buy: 1, sell: 1, pct: 0, reasons, refuses: true, refuseReason: `${npc.name || 'They'} will not deal with a branded criminal.` };
        }

        let shift = 0;
        if (remembered && remembered.shift) {
            shift += remembered.shift;
            reasons.push({ label: remembered.label, pct: Math.round(remembered.shift * 100) });
        }
        const dispShift = Math.round(((50 - d) / 250) * 100) / 100; // ±0.20
        if (dispShift !== 0) {
            shift += dispShift;
            reasons.push({ label: d > 50 ? 'Goodwill' : 'Dislikes you', pct: Math.round(dispShift * 100) });
        }
        for (const t of (npc.personalityTraits || [])) {
            const m = TRAIT_PRICE_MODS[t];
            if (m) {
                shift += m;
                reasons.push({ label: t.charAt(0).toUpperCase() + t.slice(1), pct: Math.round(m * 100) });
            }
        }
        // In love, a trader is free with a bargain; heartbroken, short with you (systems/romance.js)
        const heart = Romance.priceShift(npc);
        if (heart) {
            shift += heart.shift;
            reasons.push({ label: heart.label, pct: Math.round(heart.shift * 100) });
        }
        if (mem.threatened) {
            shift += 0.10;
            reasons.push({ label: 'Distrusts you', pct: 10 });
        }
        if (mem.fearful) {
            // A frightened trader wants you gone and pads the price to make it so
            shift += 0.05;
            reasons.push({ label: 'Afraid of you', pct: 5 });
        }
        if (mem.discount) {
            shift -= mem.discount;
            reasons.push({ label: 'Owes you a favour', pct: -Math.round(mem.discount * 100) });
        }
        // A bargain struck in this conversation (systems/npcKnowledge.js)
        if (mem.bargain && mem.bargain.spoken === mem.timesSpoken && mem.bargain.pct > 0) {
            shift -= mem.bargain.pct;
            reasons.push({ label: 'Bargained', pct: -Math.round(mem.bargain.pct * 100) });
        }

        // The player's local fame (systems/fame.js): the celebrated pay less, the shunned more
        const famePlayer = (ctx && ctx.player) || null;
        if (famePlayer) {
            const fame = Fame.priceShift(famePlayer, ctx.kingdomId != null ? ctx.kingdomId : null);
            if (fame.shift) {
                shift += fame.shift;
                reasons.push({ label: `Your name (${fame.label})`, pct: Math.round(fame.shift * 100) });
            }
        }

        // ...and elsewhere, the respectable charge the branded more
        const brandShift = memPlayer ? Brands.priceShift(memPlayer, ctx.kingdomId != null ? ctx.kingdomId : null, npc.type, (ctx && ctx.world) || null) : 0;
        if (brandShift) {
            shift += brandShift;
            reasons.push({ label: 'Your brand', pct: Math.round(brandShift * 100) });
        }

        const buy = clamp(1 + shift, 0.6, 1.5);
        const sell = clamp(1 - shift * 0.75, 0.6, 1.3);
        return { buy, sell, pct: Math.round((buy - 1) * 100), reasons, refuses: false };
    },

    /** Price the player pays for an item with this NPC (ctx: { player, kingdomId } for fame). */
    buyPrice(npc, basePrice, ctx = null) {
        return Math.max(1, Math.round(basePrice * NpcDisposition.getPriceModifiers(npc, ctx).buy));
    },

    /** Price the NPC pays the player per unit. */
    sellPrice(npc, basePrice, ctx = null) {
        return Math.max(1, Math.floor(basePrice * NpcDisposition.getPriceModifiers(npc, ctx).sell));
    },

    /**
     * First impression: before the player has ever spoken with this person,
     * their starting disposition is set from the player's local fame and any
     * rival House's feud in this realm (systems/fame.js). Applied once.
     * @returns {{ delta:number, reasons:Array }|null}
     */
    seedFromStanding(npc, player, kingdomId = null, world = null) {
        if (!npc || !player) return null;
        const mem = NpcDisposition.getMemory(npc);
        if (mem.seeded || mem.timesSpoken > 0) return null;
        mem.seeded = true;
        const seed = Fame.dispositionSeed(player, kingdomId, world);
        if (seed.delta) mem.disposition = clamp(mem.disposition + seed.delta, 0, 100);
        return seed;
    },

    /**
     * Note that the player now holds a title the NPC hadn't seen before.
     * Returns { changed, title } — a newly titled player earns a one-time +5.
     */
    notePlayerTitle(npc, title) {
        const mem = NpcDisposition.getMemory(npc);
        const prev = mem.playerTitle;
        mem.playerTitle = title || null;
        if (title && prev !== title && mem.timesSpoken > 0) {
            NpcDisposition.adjustDisposition(npc, 5);
            return { changed: true, title, previous: prev };
        }
        return { changed: false, title };
    },

    /**
     * How much easier it is to intimidate this NPC again. Someone you have
     * already cowed (`fearful`) folds faster: −2 to the threat difficulty.
     * Returns a non-positive modifier to add to the base difficulty.
     */
    intimidationModifier(npc, player = null) {
        const mem = NpcDisposition.getMemory(npc);
        // A Dread Lord's (or Cruel, Cunning) reputation does half the work
        const traitMod = player ? Math.round(Traits.effect(player, 'intimidation')) : 0;
        return (mem.fearful ? -2 : 0) + traitMod;
    },

    /** Threat difficulty after the NPC's fear and the player's traits (min 1). */
    threatDifficulty(npc, baseDifficulty, player = null) {
        return Math.max(1, baseDifficulty + NpcDisposition.intimidationModifier(npc, player));
    },

    /**
     * Reaction of a threatened NPC when the player talks to them again.
     * @returns {null|{ kind:'refuse'|'fear', text:string }}
     */
    threatReaction(npc) {
        const mem = NpcDisposition.getMemory(npc);
        if (!mem.threatened) return null;
        if (mem.disposition < 15) {
            return { kind: 'refuse', text: '*backs away* Stay away from me! I have nothing more to say to you.' };
        }
        if (!mem.fearful) {
            // They stood up to the threat last time — wary, not cowed
            return { kind: 'defiant', text: '*folds arms* You again. Your threats did not work last time either.' };
        }
        return { kind: 'fear', text: '*flinches* W-what do you want now? I gave you what you asked for...' };
    },

    /**
     * Resolve a threat. On success the NPC gives up what their line promised
     * (THREAT_REWARDS[type][lineIndex]: coin from their purse, a discount, the
     * outlaws' lair, the realm's books, goods), once per NPC. Either way they
     * may run to the guard — the caller reports that as an assault through
     * Gossip when `reported` is set.
     * opts: { lineIndex, type (the dialog's table), kingdom, settlement }
     * @returns {{ gold:number, reported:boolean, alreadyExtorted:boolean, reward?:{kind,summary,vars?,line?} }}
     */
    resolveThreat(npc, player, success, world = null, opts = {}) {
        const mem = NpcDisposition.getMemory(npc);
        const type = npc.type || 'villager';
        const out = { gold: 0, reported: false, alreadyExtorted: false, reward: null };
        mem.threatened = true;
        mem.amends = 0;
        Traits.recordDeeds(player, { dread: 2, cruelty: 1 }); // intimidation shapes a reputation
        if (success) {
            mem.fearful = true;
            if (mem.extorted) {
                out.alreadyExtorted = true;
            } else {
                const table = THREAT_REWARDS[opts.type || type] || THREAT_REWARDS.villager;
                const spec = Number.isInteger(opts.lineIndex) ? table[opts.lineIndex] : null;
                if (spec && spec.kind !== 'gold') {
                    // What the line promised, kept (systems/npcKnowledge.js places, the town's stores)
                    out.reward = NpcDisposition._keepPromise(npc, spec, { player, world, kingdom: opts.kingdom, settlement: opts.settlement, why: 'threat' });
                    if (out.reward && out.reward.gold) out.gold = out.reward.gold;
                } else {
                    const [lo, hi] = EXTORTION_GOLD[type] || EXTORTION_GOLD.villager;
                    out.gold = hi > 0 ? Utils.randInt(lo, hi) : 0;
                    // (out of their own purse, or their town's: as much as they have — NpcDisposition._npcPays)
                    if (out.gold > 0 && world) out.gold = NpcDisposition._npcPays(world, npc, player, out.gold);
                    if (player && out.gold > 0) player.gold = (player.gold || 0) + out.gold;
                }
                mem.extorted = true;
                if (out.gold > 0) Traits.recordDeed(player, 'greed', 2); // extortion
            }
        }
        // Guards don't report themselves; the bold and the angry report more often
        if (type !== 'guard') {
            const traits = npc.personalityTraits || [];
            let chance = success ? 0.25 : 0.45;
            if (traits.includes('bold') || traits.includes('stern')) chance += 0.15;
            if (traits.includes('cautious') || traits.includes('quiet')) chance -= 0.1;
            out.reported = Utils.random() < chance;
        }
        return out;
    },

    /**
     * Something concrete an NPC reveals when persuaded. The kind is drawn as
     * before (Utils); its words from data/npcDialog.json persuade.*, picked by
     * a hash of who they are — a miller's cache is behind the millrace sluice,
     * not under the same old well as everyone else's.
     * @param {object} ctx { player, world, kingdom, settlementTile }
     * @returns {{ kind:string, text:string, gold?:number, tilesRevealed?:number, map?:object, discount?:number }}
     */
    persuadeSecret(npc, ctx) {
        const { player, world, kingdom } = ctx || {};
        const mem = NpcDisposition.getMemory(npc);
        const type = npc.type || 'villager';
        const P = _dlg().persuade || {};
        const key = _npcKey(npc);
        const say = (pool, salt, fallback) => _fillVars(_hpick(pool, `${key}|${salt}`) || fallback, { spot: NpcDisposition._hidingSpot(npc) });

        const options = [];
        if (world && player) options.push('map', 'cache');
        if (world && player && world.width) options.push('treasure');
        if (kingdom) options.push('intel');
        if (TRADER_TYPES.has(type) && !mem.discount) options.push('discount', 'discount');
        if (options.length === 0) options.push('cache');
        if (mem.secretsShared) {
            // One big secret per NPC; later ones are small talk with a little coin
            return NpcDisposition._grantCache(npc, player, 5, 15, say(P.again, `again|${mem.timesSpoken || 0}`, 'I\'ve told you all I know... but here — take this.'), world);
        }
        mem.secretsShared = true;

        const kind = Utils.randPick(options);
        switch (kind) {
            case 'map': {
                const revealed = NpcDisposition._revealNearbyRegion(player, world);
                if (revealed > 0) return { kind, tilesRevealed: revealed, text: say(P.map, 'map', 'Here — I\'ll sketch the lands round about for you.') };
                return NpcDisposition._grantCache(npc, player, 20, 60, say(P.mapNone, 'mapNone', 'You know the land better than I. Here — for your trouble.'), world);
            }
            case 'treasure': {
                const map = Cartography.generateTreasureMap(world);
                if (map) {
                    map.createdBy = npc.name || 'a local';
                    map.createdDay = world.day || 0;
                    if (!player.maps) player.maps = [];
                    player.maps.push(map);
                    return { kind, map, text: say(P.treasure, 'treasure', 'Someone drew this map long ago. Take it.') };
                }
                return NpcDisposition._grantCache(npc, player, 20, 60, say(P.cache, 'cache', 'There\'s a cache behind the {spot}. Go on, take it.'), world);
            }
            case 'intel': {
                if (player && typeof player.learnAboutKingdom === 'function') player.learnAboutKingdom(kingdom.id, ['military', 'economy']);
                return { kind, text: NpcDisposition._intelText(world, kingdom) };
            }
            case 'discount': {
                mem.discount = 0.15;
                return { kind, discount: 0.15, text: say(P.discount, 'discount', 'From now on you get my family price — fifteen off everything.') };
            }
            default:
                return NpcDisposition._grantCache(npc, player, 30, 120, say(P.cache, 'cache', 'There\'s a cache behind the {spot}. Go before anyone else does.'), world);
        }
    },

    /** Where this person would hide a purse: their trade's place, else one of the town's (data persuade.spots). */
    _hidingSpot(npc) {
        const S = (_dlg().persuade || {}).spots || {};
        const job = npc && (npc.job || (npc._person && npc._person.job && npc._person.job.id));
        const pool = (job && S[job]) || S[npc && npc.type] || S.default || ['old well'];
        return _hpick(pool, `${_npcKey(npc)}|spot`) || 'old well';
    },

    /** The realm's true strength and purse, as one who knows them would whisper it. */
    _intelText(world, kingdom) {
        const soldiers = kingdom.military || 0;
        const treasury = kingdom.treasury || 0;
        const atWar = Array.isArray(kingdom.wars) && kingdom.wars.length > 0;
        const enemy = atWar && world && world.kingdoms ? world.kingdoms.find(k => k.id === kingdom.wars[0]) : null;
        let text = `${kingdom.name} fields about ${Utils.formatNumber(soldiers)} soldiers, and the treasury holds near ${Utils.formatGold(Math.round(treasury / 100) * 100)} gold.`;
        text += enemy ? ` They're at war with ${enemy.name} — the garrisons are thinner than they look.` : ' Not a war in sight, so the lords are getting restless.';
        return text;
    },

    /**
     * A refusal when persuasion fails: by their trade first, else the common
     * pool (data/npcDialog.json persuade.fail / failByJob), hashed per try.
     */
    persuadeRefusal(npc, seed = '') {
        const P = _dlg().persuade || {};
        const job = npc && (npc.job || (npc._person && npc._person.job && npc._person.job.id));
        const own = (P.failByJob || {})[job] || (P.failByJob || {})[npc && npc.type] || [];
        const pool = own.concat(P.fail || []);
        return _hpick(pool, `${_npcKey(npc)}|refuse|${seed}`) || 'I... I\'m sorry, but I can\'t share that. It\'s not safe.';
    },

    /**
     * Pay out what a flattered NPC promised (FLATTER_REWARDS[type][lineIndex]).
     * Once per NPC; later flattery only warms them. A place-naming line gets
     * its place (vars to fill it, or a line of its own when there is none).
     * @param {object} ctx { player, world, kingdom, settlement?, type? (dialog type override) }
     * @returns {{ kind:string, summary:string, vars?:object, line?:string }|null}
     */
    flatterReward(npc, lineIndex, ctx = {}) {
        const { player } = ctx;
        if (!npc || !player) return null;
        const mem = NpcDisposition.getMemory(npc);
        if (mem.flatterRewarded) return null;
        const table = FLATTER_REWARDS[ctx.type || npc.type] || FLATTER_REWARDS.villager;
        const spec = table[lineIndex];
        if (!spec) return null;
        mem.flatterRewarded = true;
        return NpcDisposition._keepPromise(npc, spec, { ...ctx, why: 'flatter' });
    },

    /**
     * Keep one promise (a reward spec of FLATTER_REWARDS / THREAT_REWARDS).
     * → { kind, summary, gold?, vars?, line? } — vars fill the line's {lair}
     * {dir} {dist} {site} {good} {short}; line replaces it when the world has
     * nothing to point at (data/npcDialog.json promise.*). Null when nothing
     * at all could be given (no summary to show).
     */
    _keepPromise(npc, spec, ctx = {}) {
        const { player, world, kingdom } = ctx;
        const mem = NpcDisposition.getMemory(npc);
        const F = _dlg().promise || {};
        const key = _npcKey(npc);
        const fb = (k, def) => _hpick(F[k], `${key}|${k}`) || def;
        const at = NpcDisposition._whereOf(npc, player, world, ctx.settlement);
        switch (spec.kind) {
            case 'discount':
                if (mem.discount >= spec.amount) return { kind: 'discount', summary: 'Already gives you a good price' };
                mem.discount = spec.amount;
                return { kind: 'discount', summary: `${Math.round(spec.amount * 100)}% off with ${npc.name || 'them'} from now on` };
            case 'item': {
                // The gift is real: out of their town's stores (NpcDisposition._giftGoods);
                // none to spare, only the kind word
                const qty = NpcDisposition._giftGoods(world, npc, player, spec.item, spec.qty);
                if (!(qty > 0)) {
                    if (ctx.why === 'threat') {
                        // (nothing of the kind to be had: they empty their purse instead)
                        const r = NpcDisposition._grantCache(npc, player, 3, 15, '', world);
                        return { kind: 'cache', gold: r.gold, summary: r.gold > 0 ? `+${Utils.formatGold(r.gold)} gold` : 'Nothing to give', line: fb('itemNone', '*empties a purse at your feet* I\'ve none to give — take this and go!') };
                    }
                    return { kind: 'item', qty: 0, summary: `${npc.name || 'They'} would give you ${spec.item}, but there is none to spare` };
                }
                // (packs full: sold into the market here or nearest — the goods into its stock, its
                // purse paying as far as it holds; what no one buys is left on the ground)
                const res = GoodsOwed.give(world, player, { [spec.item]: qty });
                const ground = res.ground && Object.keys(res.ground).length;
                return { kind: 'item', qty, summary: res.gold ? `Packs full — sold the gift for ${Utils.formatGold(res.gold)}g` : ground ? `Packs full — the gift is left on the ground` : `+${qty} ${spec.item}` };
            }
            case 'cache': {
                const r = NpcDisposition._grantCache(npc, player, spec.lo, spec.hi, '', world);
                return { kind: 'cache', gold: r.gold, summary: `+${Utils.formatGold(r.gold)} gold` };
            }
            case 'karma':
                player.karma = (player.karma || 0) + spec.amount;
                return { kind: 'karma', summary: `+${spec.amount} karma (blessed)` };
            case 'heal': {
                const max = player.maxHealth || 100;
                const before = player.health || 0;
                player.health = Math.min(max, before + spec.amount);
                return { kind: 'heal', summary: `+${player.health - before} health` };
            }
            case 'reputation': {
                if (!kingdom) return { kind: 'reputation', summary: 'A kind word at court' };
                if (!player.reputation) player.reputation = {};
                player.reputation[kingdom.id] = (player.reputation[kingdom.id] || 0) + spec.amount;
                return { kind: 'reputation', summary: `+${spec.amount} reputation with ${Names.realm(kingdom.name)}` };
            }
            case 'reveal': {
                const n = NpcDisposition._revealNearbyRegion(player, world);
                if (n > 0) return { kind: 'reveal', summary: `${n} map tiles revealed` };
                const r = NpcDisposition._grantCache(npc, player, 5, 20, '', world);
                return { kind: 'cache', gold: r.gold, summary: `You already know these lands — they tip you ${r.gold} gold instead` };
            }
            case 'intel':
                if (kingdom && typeof player.learnAboutKingdom === 'function') {
                    player.learnAboutKingdom(kingdom.id, ['military', 'economy']);
                    return { kind: 'intel', summary: `Learned ${kingdom.name}'s military & economy` };
                }
                return { kind: 'none', summary: null, line: fb('intelNone', 'I know nothing of crowns and courts, and that\'s the truth.') };
            case 'lair': {
                // The outlaws close by, put on the player's map (systems/outlawLairs.js)
                const near = at ? NpcKnowledge.nearestLair(world, player, at.q, at.r, 14) : null;
                if (!near) return { kind: 'none', summary: null, line: fb('lairNone', 'The roads are quiet, for once. There\'s no band near here that I know of.') };
                OutlawLairs.reveal(player, near.lair.id);
                return { kind: 'lair', summary: `${near.name} is marked on your map`, lairId: near.lair.id, vars: { lair: near.name, dir: near.dir, dist: near.dist } };
            }
            case 'site': {
                // An old place nobody has been to the bottom of, marked explored on the map
                const near = at ? NpcKnowledge.nearestSite(world, at.q, at.r, 12) : null;
                if (!near) {
                    const n = NpcDisposition._revealNearbyRegion(player, world);
                    return { kind: n > 0 ? 'reveal' : 'none', summary: n > 0 ? `${n} map tiles revealed` : null, line: fb('siteNone', 'There\'s nowhere round here nobody\'s been. But I know the land — here.') };
                }
                const t = world && typeof world.getTile === 'function' ? world.getTile(near.site.q, near.site.r) : null;
                if (t && !t.explored) t.explored = true;
                return { kind: 'site', summary: `${near.name.replace(/^the /, 'The ')} is marked on your map`, vars: { site: near.name, dir: near.dir, dist: near.dist } };
            }
            case 'market': {
                // What the market here is glutted with and short of (world/settlementMarket.js)
                const tip = NpcKnowledge.marketTip(at && at.settlement);
                if (!tip.glut || !tip.short) {
                    if (!(mem.discount >= 0.05)) mem.discount = 0.05;
                    return { kind: 'discount', summary: `5% off with ${npc.name || 'them'} from now on`, line: fb('marketNone', 'Prices here are fair as they come, more\'s the pity. But for you — five off, from now on.') };
                }
                return { kind: 'market', summary: `${tip.glut[0].toUpperCase() + tip.glut.slice(1)} is cheap here; ${tip.short} is dear`, vars: { good: tip.glut[0].toUpperCase() + tip.glut.slice(1), short: tip.short } };
            }
            default:
                return null;
        }
    },

    /** Where an NPC stands for what they know of the land: their town (folk), else the player's hex. */
    _whereOf(npc, player, world = null, settlement = null) {
        const folk = npc && npc._folk;
        const q = folk && Number.isFinite(folk.q) ? folk.q : player && player.q;
        const r = folk && Number.isFinite(folk.r) ? folk.r : player && player.r;
        if (q == null) return null;
        const t = !settlement && world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        return { q, r, settlement: settlement || (t && t.settlement) || null };
    },

    /**
     * Between visits a person's feeling for the player settles back toward 50:
     * 1 point per drift.everyDays since they last spoke (data/npcDialog.json),
     * at most drift.maxStep, never past 50. A grudge does not cool. Called as
     * the dialog opens. → the change applied.
     */
    drift(npc, day) {
        const mem = NpcDisposition.getMemory(npc);
        const D = _dlg().drift || {};
        const d0 = Number.isFinite(day) ? day : 0;
        const last = mem.lastDay;
        mem.lastDay = d0;
        if (!Number.isFinite(last) || d0 <= last) return 0;
        if (mem.grudge && D.grudgeHolds !== false && mem.disposition < 50) return 0;
        const every = Math.max(1, D.everyDays || 6);
        let step = Math.min(D.maxStep || 12, Math.floor((d0 - last) / every));
        if (step <= 0) return 0;
        const before = mem.disposition;
        if (before > 50) mem.disposition = Math.max(50, before - step);
        else if (before < 50) mem.disposition = Math.min(50, before + step);
        step = mem.disposition - before;
        return step;
    },

    /**
     * Coin a person of the town hands the player: out of their own purse (a
     * townsperson's, systems/townsfolk.js), else out of their town's common
     * purse (the nearest that keeps one) — as much as there is. → what they paid.
     */
    _npcPays(world, npc, player, want) {
        const w = Math.max(0, Math.floor(want));
        if (!(w > 0) || !world) return 0;
        const p = npc && npc._person;
        const folk = npc && npc._folk;
        if (p && folk && p.died == null) {
            const purse = Townsfolk.purse(folk, p, world);
            const paid = Math.min(w, Math.max(0, Math.floor(purse)));
            p.purse = Math.round((purse - paid) * 100) / 100;
            return paid;
        }
        const t = folk && Number.isFinite(folk.q) && typeof world.getTile === 'function' ? world.getTile(folk.q, folk.r) : null;
        const s = (t && t.settlement) || (player ? Economy.nearestPurse(world, player.q, player.r) : null);
        if (!s) return 0;
        return Utils.cents(Economy.drawTown(s, Math.min(w, Math.floor(Economy.townPurse(s) ?? 0))));
    },

    /**
     * Goods an NPC gives the player, out of real stores: their town's stalls
     * (the farmer's grain is in its market), bought there with their own coin
     * when they keep a purse (into the town's), as many as it holds and they
     * can pay for. Without a world, the old way (handed over). → units given
     */
    _giftGoods(world, npc, player, goodId, qty) {
        const want = Math.max(0, Math.floor(qty));
        if (!world || !want) return want;
        const folk = npc && npc._folk;
        const at = folk && Number.isFinite(folk.q) ? folk : player;
        const s = at && Number.isFinite(at.q) ? GoodsOwed.townAt(world, at.q, at.r) : null;
        if (!s || !s.market || !SettlementMarket.tracks(goodId)) return 0;
        let n = Math.min(want, SettlementMarket.available(s, goodId));
        const p = npc && npc._person;
        if (n > 0 && p && folk && p.died == null && !s.inKind) {
            // (their own coin buys it off the stalls, into the town's purse)
            const purse = Math.max(0, Townsfolk.purse(folk, p, world));
            let q = GoodsOwed.buyCost(world, s, goodId, n);
            while (n > 0 && q && q.cost > purse) { n--; q = n > 0 ? GoodsOwed.buyCost(world, s, goodId, n) : null; }
            const cost = n > 0 && q ? q.cost : 0;
            if (cost > 0) { p.purse = Math.round((purse - cost) * 100) / 100; Economy.payTown(s, cost); }
        }
        return n > 0 ? SettlementMarket.take(s, goodId, n) : 0;
    },

    _grantCache(npc, player, lo, hi, text, world = null) {
        const want = Utils.randInt(lo, hi);
        // (out of the giver's own purse or their town's, when the world is known)
        const gold = world ? NpcDisposition._npcPays(world, npc, player, want) : want;
        if (player) player.gold = (player.gold || 0) + gold;
        return { kind: 'cache', gold, text };
    },

    /** Mark unexplored tiles around a point 5-10 hexes away as explored. */
    _revealNearbyRegion(player, world) {
        if (!world || typeof world.getTile !== 'function' || player.q == null) return 0;
        const ring = Hex.hexesInRange(player.q, player.r, 10)
            .filter(h => Hex.distance(player.q, player.r, h.q, h.r) >= 5)
            .filter(h => { const t = world.getTile(h.q, h.r); return t && !t.explored; });
        if (ring.length === 0) return 0;
        const center = Utils.randPick(ring);
        let revealed = 0;
        for (const h of Hex.hexesInRange(center.q, center.r, 3)) {
            const t = world.getTile(h.q, h.r);
            if (t && !t.explored) { t.explored = true; revealed++; }
        }
        return revealed;
    },

    /**
     * The player harmed (assault) or killed (murder) an NPC. Relatives turn
     * against the player, friends sour, and the grieving family draws closer.
     * @param {object} victim
     * @param {Array} allNpcs inner-map NPCs (victim may already be removed)
     * @param {'assault'|'murder'} severity
     * @returns {{ affected:Array<{id, name, relation, delta}> }}
     */
    onNpcHarmed(victim, allNpcs, severity = 'assault') {
        const affected = [];
        if (!victim || !Array.isArray(allNpcs)) return { affected };
        const base = severity === 'murder' ? -70 : -25;

        // The victim's own memory (they may survive an assault)
        if (severity !== 'murder') {
            const vm = NpcDisposition.getMemory(victim);
            vm.disposition = clamp(vm.disposition + base, 0, 100);
            vm.assaulted = true;
        }

        const relations = [];
        if (victim.spouseId != null) relations.push({ id: victim.spouseId, factor: 0.9, relation: 'spouse' });
        for (const id of (victim.childIds || [])) relations.push({ id, factor: 0.8, relation: 'child' });
        for (const id of (victim.parentIds || [])) relations.push({ id, factor: 0.8, relation: 'parent' });
        for (const id of (victim.siblingIds || [])) relations.push({ id, factor: 0.6, relation: 'sibling' });

        const familyIds = new Set(relations.map(r => r.id));
        for (const r of relations) {
            const rel = allNpcs.find(n => n.id === r.id);
            if (!rel || rel.id === victim.id) continue;
            const mem = NpcDisposition.getMemory(rel);
            const delta = Math.round(base * r.factor);
            mem.disposition = clamp(mem.disposition + delta, 0, 100);
            mem.grudge = { victimName: victim.name, relation: r.relation, severity };
            if (!mem._familyEvents) mem._familyEvents = [];
            mem._familyEvents.push({ npcId: victim.id, npcName: victim.name, relation: r.relation, delta, original: base });
            affected.push({ id: rel.id, name: rel.name, relation: r.relation, delta });
        }

        // Friends (NPC-NPC bonds) of the victim sour too
        for (const other of allNpcs) {
            if (other.id === victim.id || familyIds.has(other.id)) continue;
            const bond = NpcFamily.getNpcRelationship(victim.id, other.id);
            if (!bond || bond.score < 30) continue;
            const mem = NpcDisposition.getMemory(other);
            const delta = Math.round(base * 0.4 * (bond.score / 100));
            if (delta === 0) continue;
            mem.disposition = clamp(mem.disposition + delta, 0, 100);
            mem.grudge = mem.grudge || { victimName: victim.name, relation: 'friend', severity };
            affected.push({ id: other.id, name: other.name, relation: 'friend', delta });
        }

        // The family closes ranks — shared grief strengthens their bonds
        const family = relations.map(r => r.id).filter(id => allNpcs.some(n => n.id === id));
        const event = severity === 'murder' ? `mourned ${victim.name}` : `tended ${victim.name}'s wounds`;
        for (let i = 0; i < family.length; i++) {
            for (let j = i + 1; j < family.length; j++) {
                NpcFamily.modifyNpcRelationship(family[i], family[j], severity === 'murder' ? 15 : 5, event);
            }
            NpcFamily.modifyNpcRelationship(victim.id, family[i], severity === 'murder' ? 10 : 5, event);
        }

        return { affected };
    },

    /** A line a relative with a grudge says instead of a greeting, or null. */
    grudgeLine(npc) {
        const mem = npc._dialogMemory;
        if (!mem || !mem.grudge) return null;
        const g = mem.grudge;
        const who = g.relation === 'friend' ? `my friend ${g.victimName}` : `my ${g.relation === 'child' ? 'parent' : g.relation === 'parent' ? 'child' : g.relation} ${g.victimName}`;
        return g.severity === 'murder'
            ? `*glares with red eyes* You... you killed ${who}. Get out of my sight.`
            : `I saw what you did to ${who}. Don't think I'll forget it.`;
    },
};
