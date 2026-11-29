// ============================================
// COALITIONS — the realms band together against an overmighty player
// ============================================
// Directed opposition that grows with the player. Once a week:
//
//   POWER      the player's might, read from real state (power()): towns held
//              in their own name and colonies, properties, a crown and its
//              towns, an office, the army, net worth (EconomyChronicle),
//              House Prestige, renown, and towns taken in the last year (the
//              'conquest' memories of the lords, world/npcLords.js).
//   THREAT     each realm's envy and fear of it (assess()): fear grows with
//              power and nearness (the realm's capital to the player's
//              nearest holding), envy with power and the lord's ambition; both
//              shaded by the realm's personality. A grudge adds what the
//              lord remembers (NPCLords.memoryOpinion), a blood feud sworn
//              down the generations (NPCLords.vendettaOf), bad standing and a
//              rival House's feud; goodwill and an alliance with the player's
//              crown take it off. The difficulty (core/difficulty.js
//              'hostility') scales it.
//   A LEAGUE   when power stays past formAt for brewWeeks weeks and enough
//              realms are hostile, they swear a named league ("The League of
//              X") under the most hostile, mightiest realm, with a casus belli
//              (a vendetta, conquests, a crown, sheer power). It sends its
//              terms (a court letter, systems/courtLetters.js): concede within
//              ultimatumDays or face it.
//   AT WAR     defied (or ignored), every member declares war through the real
//              machinery: RealmWars.declareWar on the player's holdings (war
//              hosts, holding sieges) and KingdomAI.startWar on a realm the
//              player rules; its towns lay a trade levy on the player
//              (TradePolicy.barPlayer, read by TradePolicy.saleCheck) and
//              cancel their licences; a crown the player rules is embargoed;
//              so is every far crown they wear in personal union, which the
//              members make war on too (systems/highCrowns.js: the towns it
//              loses and the wars it loses stir its lords, those it wins quiet
//              them; a far crown's victory over a member costs the league heart);
//              member lords grow cold (NPCLords.coalitionChill → their
//              opinion, audiences); member rival Houses' feuds flare. The
//              league's resolve wears down week by week, with each host
//              broken and each member lost, and grows when the player keeps
//              growing.
//   THE CLOCK  short of formAt, the courts' patience still wears thin: a
//              pressure clock (systems/pressure.js, st.clock) winds weekly,
//              faster the mightier the player (from about the watch mark
//              up), paused while a league stands or its memory is fresh. When
//              it is ripe the envoys ride (st.primed): for primedDays the
//              realms band together at joinShare × joinAt hostility, so a
//              powerful House draws a league every year or two, a middling
//              one now and then, a weak one never.
//   ENDINGS    appeased (concessions), humbled (the player cut down below
//              dissolvePowerShare × formAt), broken (too few members, or
//              resolve spent). Every ending ends the wars the league started
//              (in exhaustion; a member's own older war runs on). A cooldown
//              follows.
//   SPLITTING  the player can buy a member out (gold), seal it with a marriage
//              (Heirs.marryForAlliance) or cede it a holding — each ends that
//              member's war and leaves the league weaker.
//   HEIRS      a league outlives its target: on a succession it carries on
//              against the heir at heirShare of its resolve, and members whose
//              hostility has cooled drop out.
//   VENDETTAS  realms whose lords hold a blood feud against the player (their
//              own wrongs or their fathers') are sworn as rival Houses
//              (house.rivals) with a feud floor — which drives schemes and
//              rival agents (systems/schemes.js, systems/rivalAgents.js).
//
//   EVERY REALM  the same rule for a dominant AI crown (processRealms, since
//              2026-11-25): its might reckoned as a crown's is in the player's
//              power (the crown and its towns by its might over the other
//              crowns' average, a title, the towns it took in the last year),
//              each AI neighbour's fear and envy of it by the same threat
//              terms (its regard of it standing in for the lord's memory and
//              the player's name), the same formAt, brewWeeks, joinAt,
//              members, ultimatum, resolve and cooldowns. The target answers
//              as the playtest bot answers the player's leagues: it bows (its
//              dynasty's prestige, keeping prestigeKeep), pays from chests
//              that keep reserveDays of spending (into the members' chests),
//              buys members out, or fights. At most realms.maxActive at a
//              time and realms.worldGap days between them: rare. The player's
//              realm is never a member (its court acts by the player). State
//              on world.realmLeagues (saved).
//
// The player's league runs only with a player; the leagues against AI realms
// run with or without one. No shared RNG is drawn: the few rolls are hashes
// and KingdomAI.startWar runs on its own stream. State on player.coalitions
// and world.realmLeagues (saved). Content: data/coalitions.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Difficulty } from '../core/difficulty.js';
import { NPCLords } from '../world/npcLords.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { LordInfluence } from '../world/kingdomState.js';
import { House } from './house.js';
import { RealmWars } from './realmWars.js';
import { TradePolicy } from './tradePolicy.js';
import { Heirs } from './heirs.js';
import { Ledger } from './ledger.js';
import { Technology } from './technology.js';
import { Ships } from './ships.js';
import { EconomyChronicle } from './economyChronicle.js';
import { Economy } from '../world/economy.js';
import { Taxation } from './marketDynamics.js';
import { CourtLetters } from './courtLetters.js';
import { Pressure } from './pressure.js';
import { LastCrisis } from './lastCrisis.js';
import { Names } from '../core/names.js';
import { HighCrowns } from './highCrowns.js';
// (a crown that rules by a written code is respected: slower to be banded against — systems/namedLegacy.js)
import { NamedLegacy } from './namedLegacy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { CrownBooks } from '../world/crownBooks.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _day = (world) => _num(world && world.day);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r1 = (v) => Math.round(v * 10) / 10;

/** A deterministic unit roll for `key` (no RNG stream is touched). */
function _roll(key) {
    // hashStr moves by 1 when the last character does: mix it, so next day's roll is a new one
    let h = Utils.hashStr(String(key)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return (h % 100000) / 100000;
}

function _seed(world) {
    const p = world && world.generationParams;
    return _num(p && p.seed, 1);
}

function _fill(text, vars) {
    return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

function _merge(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over || {})) {
        if (k.startsWith('_')) continue;
        out[k] = _obj(v) && _obj(base[k]) ? _merge(base[k], v) : v;
    }
    return out;
}

/** Built-in tuning; data/coalitions.json → config is laid over it. */
const DEFAULTS = {
    enabled: true, cadence: 7, offset: 3, difficultyScale: 1,
    power: {
        town: 12, property: 1.5, propertyCap: 30, crown: 40, crownTown: 4, title: 8,
        armyPer: 25, armyCap: 60, worthPer: 1500, worthCap: 50, prestigePer: 8, prestigeCap: 40,
        renownPer: 10, renownCap: 25, conquest: 12, conquestDays: 360, conquestCap: 48,
    },
    proximity: { near: 8, far: 40, floor: 0.25, noHoldings: 0.5 },
    // Leagues against an overmighty AI realm (Coalitions.processRealms): the same power,
    // threat, formAt, brewWeeks, joinAt, members, ultimatum, resolve and cooldowns as the
    // player's; at most maxActive at a time, worldGap days between any two.
    realms: {
        enabled: true, maxActive: 1, worldGap: 360, reserveDays: 5, keepPurse: 500, prestigeKeep: 60,
        // (the target's answer: fight with the odds its might over the members' gives, between fightLo and fightHi, x its personality's war; else the cheapest concession it can bear)
        answer: { fightLo: 0.5, fightHi: 1.3, yieldMinTowns: 3, yieldBack: true },
        // A realm the player rules sits in these leagues as any crown does (Coalitions._realmInvite,
        // joinRealmLeague, callRealmLeague): invited when its own regard (the threat terms) passes
        // inviteShare of joinAt; may call one against a crown at callShare of formAt, its envoys
        // (callCost gold) swaying realms at callJoinShare of joinAt; favour won and lost with the members
        player: { inviteShare: 0.6, callShare: 0.75, callJoinShare: 0.7, callCost: 250, callGapShare: 0.5, joinFavour: 5, targetFavour: -20, declineFavour: -3, leaveFavour: -15 },
    },
    threat: {
        fear: 0.55, envy: 0.35, ambitionEnvy: 0.5, fearShare: 0.6, envyShare: 0.5,
        grudge: 0.8, goodwill: 0.5, vendetta: 0.6, badRep: 0.25, goodRep: 0.3, feud: 0.3, allied: 0.5,
        personality: {},
    },
    concern: 70, alarmFeud: 2, formAt: 140, brewWeeks: 2, joinAt: 40, rejoinMargin: 15, minMembers: 2, maxMembers: 4,
    ultimatumDays: 14,
    resolve: {
        start: 50, perMember: 10, weekly: -3, max: 100, memberLost: -12, memberHumbled: -20,
        hostBroken: -4, holdingTaken: 3, powerGrowth: 0.2, turnedAgent: -4, exposedAgent: -8,
    },
    dissolvePowerShare: 0.6,
    cooldown: { appeased: 600, broken: 480, humbled: 360 },
    heirShare: 0.6,
    chill: { leader: 25, member: 15 },
    relationsFloor: -40,
    embargoLevy: 0.25,
    // (the gold asked is capped by the target's means, the player's and an AI crown's alike: revenueShare of a year's income + chestShare of its chests, at least floor)
    concession: { goldBase: 400, goldPerPower: 12, goldPerMember: 150, prestigeBase: 25, prestigePerMember: 5, goldShame: 10, means: { yearDays: 120, revenueShare: 0.25, chestShare: 0.3, floor: 150 } },
    buyoff: { goldBase: 250, perMilitary: 0.5, perThreat: 8, reputation: 10, resolve: -10, marriageDowry: 0 },
    cede: { resolve: -15, reputation: 15 },
    vendetta: { rivalAt: 15, maxRivals: 5, feudPerWeight: 1.5 },
    names: ['The League of {place}'],
    casusBelli: {
        vendetta: 'Blood calls for blood: {cause}.',
        conquest: 'To win back the towns {house} tore from its neighbours.',
        crown: 'To cast down the upstart crown of {realm}.',
        power: 'To check the overmighty {house} before it swallows them all.',
        empire: 'To break the false empire of {house} before every crown is its own.',
    },
};

let _cfg = null;
let _cfgSrc;

export const Coalitions = {

    DEFAULTS,

    // ──────────── DATA ────────────

    data() {
        const g = DataLoader._gamedata;
        return (g && _obj(g.coalitions)) || {};
    },

    config() {
        const src = Coalitions.data().config;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            _cfg = _merge(DEFAULTS, _obj(src) || {});
        }
        return _cfg;
    },

    /**
     * How hard the world pushes back: data's difficultyScale over the
     * player's difficulty (core/difficulty.js 'hostility'; 1 on Normal).
     * Thresholds are divided by it and hostility multiplied.
     */
    difficulty(player) {
        const C = Coalitions.config();
        let d = 1;
        if (Difficulty && typeof Difficulty.mult === 'function') d = _num(Difficulty.mult(player, 'hostility'), 1);
        return Math.max(0.1, _num(C.difficultyScale, 1) * d);
    },

    // ──────────── STATE ────────────

    _blank() {
        return {
            realms: {},          // { kid: assessment } — last week's envy/fear per realm
            power: null,         // last week's power reckoning
            pressure: 0,         // weeks in a row the player stood past formAt
            active: null,        // the league against the player, or null
            history: [],         // past leagues: { id, name, leader, members, formed, ended, how }
            cooldownUntil: 0,
            primed: null,        // the pressure clock ran out: envoys ride ({ day, might, score }; systems/pressure.js)
            clock: null,         // the pressure clock (systems/pressure.js)
            generation: null,    // the House generation last seen (heirs)
            nextId: 1,
            stats: { formed: 0, appeased: 0, humbled: 0, broken: 0, boughtOff: 0, married: 0, ceded: 0, defied: 0 },
        };
    },

    state(player) {
        if (!player) return null;
        if (!_obj(player.coalitions)) player.coalitions = Coalitions._blank();
        const st = player.coalitions;
        const blank = Coalitions._blank();
        if (!_obj(st.realms)) st.realms = {};
        if (!Array.isArray(st.history)) st.history = [];
        if (!_obj(st.active)) st.active = null;
        if (!_obj(st.primed)) st.primed = null;
        st.pressure = _num(st.pressure);
        st.cooldownUntil = _num(st.cooldownUntil);
        if (!Number.isFinite(st.nextId)) st.nextId = 1;
        st.stats = { ...blank.stats, ...(_obj(st.stats) || {}) };
        return st;
    },

    serialize(player) {
        return player && player.coalitions ? JSON.parse(JSON.stringify(player.coalitions)) : null;
    },

    /** Backfill for older saves (no record yet: the realms take their measure next week). */
    loadState(player) {
        if (!player) return;
        Coalitions.state(player);
    },

    /** The league standing against the player now, or null. */
    active(player) {
        const c = player && player.coalitions && player.coalitions.active;
        return _obj(c) ? c : null;
    },

    /** The members still in the league: [{ kingdomId, name, ... }]. */
    members(player) {
        const c = Coalitions.active(player);
        return c ? Object.values(c.members || {}).filter(m => !m.left) : [];
    },

    isMember(player, kingdomId) {
        const c = Coalitions.active(player);
        const m = c && c.members ? c.members[kingdomId] : null;
        return !!(m && !m.left);
    },

    // ──────────── POWER ────────────

    /** Land army strength, as PlayerMilitary reckons it (without the tech/skill bonuses). */
    _army(player) {
        let s = 0;
        for (const u of (player && player.army) || []) {
            if (!u || Ships.isNavalUnit(u)) continue;
            s += _num(u.strength) * (1 + (_num(u.level, 1) - 1) * 0.2) * (_num(u.woundedDays) > 0 ? 0.5 : 1);
        }
        return s;
    },

    /** Towns taken from the realms in the last `days` days (the lords' 'conquest' memories). */
    conquests(world, day, days) {
        let n = 0;
        for (const k of (world && world.kingdoms) || []) {
            const mem = k && k.lord && Array.isArray(k.lord.memory) ? k.lord.memory : [];
            for (const e of mem) if (e && e.k === 'conquest' && !e.inh && day - _num(e.d) <= days) n++;
        }
        return n;
    },

    /**
     * The player's might: { score, parts: { towns, properties, crown, title,
     * army, wealth, prestige, renown, conquests }, realm (the crown they rule,
     * or null) }. opts.armyStrength overrides the army reckoning (endDay passes
     * PlayerMilitary.getArmyStrength).
     */
    power(player, world, opts = {}) {
        const P = Coalitions.config().power;
        const parts = { towns: 0, properties: 0, crown: 0, title: 0, army: 0, wealth: 0, prestige: 0, renown: 0, conquests: 0 };
        if (!player || !world) return { score: 0, parts, realm: null };
        const day = _day(world);
        parts.towns = Taxation.getPlayerSettlements(player, world).length * _num(P.town);
        parts.properties = Math.min(_num(P.propertyCap), ((player.properties || []).length) * _num(P.property));
        const realm = KingdomAI.playerRealm(world);
        if (realm) {
            const towns = typeof world.getSettlementsOf === 'function' ? world.getSettlementsOf(realm.id).length : 0;
            // (weighed by the realm's might beside the other crowns': a crown is no threat for
            // being a crown — a small realm half as mighty as its neighbours weighs half; before
            // 2026-11-24 any crown of eight towns read as overmighty, and a realm with a tenth of
            // the world's towns drew a league's three wars at once every year or two)
            const others = (world.kingdoms || []).filter(k => k && k.isAlive && k !== realm);
            const avg = others.length ? others.reduce((s, k) => s + KingdomAI._might(k), 0) / others.length : 0;
            const share = avg > 0 ? Utils.clamp(KingdomAI._might(realm) / avg, _num(P.crownMightFloor, 0.25), _num(P.crownMightCap, 1.5)) : 1;
            parts.crown = (_num(P.crown) + towns * _num(P.crownTown)) * share;
        }
        // Far crowns worn in personal union, and a high crown proclaimed (systems/highCrowns.js)
        parts.crown += HighCrowns.coalitionPower(player, world, P);
        if (player.currentTitle) parts.title = _num(P.title);
        const army = Number.isFinite(opts.armyStrength) ? opts.armyStrength : Coalitions._army(player);
        parts.army = Math.min(_num(P.armyCap), army / Math.max(1, _num(P.armyPer, 25)));
        const worth = opts.netWorth != null ? _num(opts.netWorth) : EconomyChronicle.netWorth(player, world).total;
        parts.wealth = Math.min(_num(P.worthCap), Math.max(0, worth) / Math.max(1, _num(P.worthPer, 1500)));
        parts.prestige = Math.min(_num(P.prestigeCap), Math.max(0, _num(player.house && player.house.prestige)) / Math.max(1, _num(P.prestigePer, 8)));
        parts.renown = Math.min(_num(P.renownCap), Math.max(0, _num(player.renown)) / Math.max(1, _num(P.renownPer, 10)));
        parts.conquests = Math.min(_num(P.conquestCap), Coalitions.conquests(world, day, _num(P.conquestDays, 360)) * _num(P.conquest));
        for (const k of Object.keys(parts)) parts[k] = _r1(parts[k]);
        const score = _r1(Object.values(parts).reduce((s, v) => s + v, 0));
        return { score, parts, realm };
    },

    /** Where the player's power stands on the map: holdings, colonies, properties, a ruled realm's towns. */
    _points(player, world, realm) {
        const out = [];
        for (const h of RealmWars.holdings(player, world)) out.push({ q: h.q, r: h.r });
        for (const ref of Taxation.getPlayerSettlements(player, world)) out.push({ q: ref.q, r: ref.r });
        if (realm) {
            if (realm.capital) out.push({ q: realm.capital.q, r: realm.capital.r });
            if (typeof world.getSettlementsOf === 'function') for (const s of world.getSettlementsOf(realm.id)) out.push({ q: s.q, r: s.r });
        }
        return out;
    },

    /** The realm's seat for measuring distance: its capital, else its first town. */
    _seat(world, kingdom) {
        if (kingdom.capital && Number.isFinite(kingdom.capital.q)) return kingdom.capital;
        const towns = typeof world.getSettlementsOf === 'function' ? world.getSettlementsOf(kingdom.id) : [];
        return towns[0] || null;
    },

    /** 1 when the player's power sits at the realm's door, down to `floor` far away. */
    proximity(world, kingdom, points, player = null) {
        const X = Coalitions.config().proximity;
        const seat = Coalitions._seat(world, kingdom);
        if (!seat) return _num(X.floor, 0.25);
        let pts = points;
        let scale = 1;
        if (!pts || !pts.length) {
            if (!player || !Number.isFinite(player.q)) return _num(X.floor, 0.25);
            pts = [{ q: player.q, r: player.r }];
            scale = _num(X.noHoldings, 0.5);
        }
        let d = Infinity;
        for (const p of pts) d = Math.min(d, Hex.wrappingDistance(seat.q, seat.r, p.q, p.r, world.width || 0));
        const near = _num(X.near, 8), far = Math.max(near + 1, _num(X.far, 40));
        const t = _clamp((d - near) / (far - near), 0, 1);
        return _r1((1 - t * (1 - _num(X.floor, 0.25))) * scale * 100) / 100;
    },

    // ──────────── THREAT ────────────

    /**
     * One realm's regard for the player: { kingdomId, name, fear, envy,
     * grudge, vendetta, hostility (0–100), prox, reasons[] }. Pure: no state
     * is written and no RNG drawn.
     */
    assess(player, world, kingdom, power, points, realm) {
        const C = Coalitions.config();
        const T = C.threat;
        const day = _day(world);
        const out = { kingdomId: kingdom.id, name: kingdom.name, fear: 0, envy: 0, grudge: 0, vendetta: 0, generations: 0, hostility: 0, prox: 0, reasons: [] };
        if (!kingdom.isAlive || kingdom.id === player.allegiance || (realm && kingdom.id === realm.id)) return out;
        if (HighCrowns.unionCrown(player, kingdom.id)) return out; // (a crown the player wears through a viceroy)
        const pers = _obj((T.personality || {})[KingdomAI.personalityId(kingdom)]) || {};
        const P = _num(power && power.score);
        const prox = Coalitions.proximity(world, kingdom, points, player);
        out.prox = prox;
        // Fear: power at the door. Envy: power anywhere, more so for an ambitious lord.
        // An emperor is feared the more (systems/highCrowns.js)
        out.fear = _clamp(P * prox * _num(T.fear) * _num(pers.fear, 1) * HighCrowns.coalitionFear(player), 0, 100);
        const ambition = Math.max(0, LordInfluence.lean(kingdom, 'ambition'));
        out.envy = _clamp(P * _num(T.envy) * _num(pers.envy, 1) * (1 + ambition * _num(T.ambitionEnvy)) * (0.5 + 0.5 * prox), 0, 100);
        // The grudge: what the lord remembers, the blood owed, standing, a House feud
        const mem = NPCLords.memoryOpinion(kingdom.lord, day);
        const vend = NPCLords.vendettaOf(kingdom.lord, day);
        out.vendetta = vend.weight;
        out.generations = vend.generations;
        const rep = _num(player.reputation && player.reputation[kingdom.id]);
        const rival = player.house && player.house.rivals ? player.house.rivals[kingdom.id] : null;
        out.grudge = Math.max(0, -mem) * _num(T.grudge) - Math.max(0, mem) * _num(T.goodwill)
            + vend.weight * _num(T.vendetta)
            + Math.max(0, -rep) * _num(T.badRep) - Math.max(0, rep) * _num(T.goodRep)
            + _num(rival && rival.feud) * _num(T.feud);
        let h = out.fear * _num(T.fearShare) + out.envy * _num(T.envyShare) + out.grudge;
        if (realm && Array.isArray(kingdom.allies) && kingdom.allies.includes(realm.id)) h *= _num(T.allied, 0.5);
        // Kin by marriage or betrothal (systems/heirs.js, systems/heirAgency.js) are slow to turn on the House
        const kinship = Heirs.kinshipFactor(player, kingdom.id);
        if (kinship.kin) { h *= kinship.factor; out.kin = kinship.kin; }
        const respect = NamedLegacy.respectFactor(world, realm);
        if (respect < 1) { h *= respect; out.code = NamedLegacy.inForce(world, realm).name; }
        h *= Coalitions.difficulty(player);
        // A Golden Age holds the realms in awe; a Dark Age leaves less to fear (systems/lastCrisis.js)
        h *= LastCrisis.threatMult(world, player);
        out.hostility = Math.round(_clamp(h, 0, 100));
        out.fear = Math.round(out.fear);
        out.envy = Math.round(out.envy);
        out.grudge = Math.round(out.grudge);
        if (out.fear >= 25) out.reasons.push('fears your might at its borders');
        if (out.envy >= 25) out.reasons.push(ambition > 0.3 ? 'its ambitious lord envies your rise' : 'envies your rise');
        if (vend.weight >= 5) out.reasons.push(vend.generations ? `a blood feud sworn ${vend.generations > 1 ? `${vend.generations} generations` : 'a generation'} ago: ${vend.causes[0].label}` : `a blood feud: ${vend.causes[0].label}`);
        else if (mem <= -10) out.reasons.push('its lord remembers your wrongs');
        if (rival && _num(rival.feud) >= 30) out.reasons.push(`${rival.name} feuds with your House`);
        if (rep <= -30) out.reasons.push('your name is hated there');
        if (out.code) out.reasons.push(`respects a crown that rules by ${out.code} (slower to turn on you)`);
        if (out.kin) out.reasons.push(out.kin === 'married' ? 'bound to your House by marriage (slow to turn on you)' : 'promised to your House by a betrothal (slow to turn on you)');
        return out;
    },

    /** Every realm's regard, most hostile first. */
    assessAll(player, world, opts = {}) {
        if (!player || !world || !Array.isArray(world.kingdoms)) return [];
        const power = opts.power || Coalitions.power(player, world, opts);
        const points = Coalitions._points(player, world, power.realm);
        return world.kingdoms.filter(k => k && k.isAlive)
            .map(k => Coalitions.assess(player, world, k, power, points, power.realm))
            .filter(a => a.kingdomId !== player.allegiance && !(power.realm && a.kingdomId === power.realm.id))
            .sort((a, b) => b.hostility - a.hostility);
    },

    /** Power past which a league can form (formAt over the difficulty). */
    formThreshold(player) {
        return Math.round(_num(Coalitions.config().formAt, 140) / Coalitions.difficulty(player));
    },

    concernThreshold(player) {
        return Math.round(_num(Coalitions.config().concern, 70) / Coalitions.difficulty(player));
    },

    // ──────────── THE WEEK ────────────

    /**
     * The daily hook (weekly work on cadence). opts: { armyStrength }.
     * Returns { notices: [{ icon, title, text, type }], formed, activated, ended }.
     */
    processDay(world, player, opts = {}) {
        const out = { notices: [], formed: null, activated: null, ended: null };
        const C = Coalitions.config();
        if (!world || C.enabled === false || !Array.isArray(world.kingdoms)) return out;
        // (every realm can face a league, not the player alone: Coalitions.processRealms —
        // it runs with no one alive too, in the afterlife's world day)
        Coalitions.processRealms(world, player);
        if (!player) return out;
        if (player.interregnum) return out;
        const st = Coalitions.state(player);
        const day = _day(world);
        const c = st.active;
        // Days the House did not tick (an interregnum: the world turned on without
        // it) do not run down a forming league's ultimatum — an heir who takes up
        // the mantle gets the days the letter promised, not a war on their first morning
        if (c && c.stage === 'forming' && Number.isFinite(st.seenDay) && day - st.seenDay > 1) c.dueDay = _num(c.dueDay) + (day - st.seenDay - 1);
        st.seenDay = day;
        // A league in its forming days acts on its own deadline, not the week's
        if (c && c.stage === 'forming' && day >= _num(c.dueDay)) Coalitions._activate(player, world, out, 'its terms went unanswered');
        const cad = Math.max(1, _num(C.cadence, 7));
        if (day <= 0 || (day + _num(C.offset)) % cad !== 0) return out;
        Coalitions._week(world, player, opts, out);
        return out;
    },

    _week(world, player, opts, out) {
        const C = Coalitions.config();
        const st = Coalitions.state(player);
        const day = _day(world);
        const power = Coalitions.power(player, world, opts);
        const assessed = Coalitions.assessAll(player, world, { ...opts, power });
        st.power = { day, score: power.score, parts: power.parts, realm: power.realm ? power.realm.id : null };
        st.realms = {};
        for (const a of assessed) st.realms[a.kingdomId] = { ...a, day };

        // A new head of the House: the league carries on, weaker
        const gen = _num(player.house && player.house.generation, 1);
        if (st.generation == null) st.generation = gen;
        if (gen !== st.generation) {
            st.generation = gen;
            Coalitions._onSuccession(player, world, assessed, out);
        }

        Coalitions._vendettas(player, world, assessed, out);

        // Past the watch mark, the rival Houses of realms that already mislike you grow alarmed
        if (power.score >= Coalitions.concernThreshold(player) && player.house && player.house.rivals) {
            for (const a of assessed) {
                if (a.hostility >= _num(C.joinAt) / 2 && player.house.rivals[a.kingdomId]) {
                    House.accrueRivalFeud(player, world, a.kingdomId, _num(C.alarmFeud, 2), 'alarm at your rise');
                }
            }
        }

        const form = Coalitions.formThreshold(player);
        if (st.active) {
            Coalitions._tickActive(player, world, power, assessed, out);
            return;
        }
        // The pressure clock: the courts tire of a rising House even short of formAt
        const PC = Pressure.clockConfig('coalition');
        const might = Pressure.mightOf(power.score);
        const clk = Pressure.wind(st, 'coalition', might, day, { days: _num(C.cadence, 7), seed: _seed(world), paused: day < st.cooldownUntil, generation: gen });
        if (st.primed && day - _num(st.primed.day) > _num(PC.primedDays, 28)) st.primed = null; // the talk came to nothing
        if (clk.ripe && !st.primed && day >= st.cooldownUntil) {
            st.primed = { day, might, score: power.score };
            Pressure.spend(st, day);
        }
        const primed = !!st.primed;
        if (power.score >= form || primed) st.pressure++;
        else st.pressure = Math.max(0, st.pressure - 1);
        if (day < st.cooldownUntil) return;
        const joinAt = primed && power.score < form ? _num(C.joinAt) * _num(PC.joinShare, 0.6) : _num(C.joinAt);
        const hostile = assessed.filter(a => a.hostility >= joinAt);
        if (st.pressure === 1 && hostile.length >= _num(C.minMembers, 2)) {
            out.notices.push({ icon: '🕊️', title: 'Envoys on the Roads', text: `Envoys ride between ${hostile.slice(0, 3).map(a => a.name).join(', ')}. Talk in the courts is of a league against ${player.house ? player.house.name : 'you'}. (See Dynasty → Threats.)`, type: 'warning' });
        }
        if (st.pressure >= _num(C.brewWeeks, 2) && hostile.length >= _num(C.minMembers, 2)) {
            Coalitions._form(player, world, power, hostile, out);
        }
    },

    /** Realms whose lords owe the player blood are sworn as rival Houses, their feud kept hot. */
    _vendettas(player, world, assessed, out) {
        const house = player.house;
        if (!house) return;
        const V = Coalitions.config().vendetta;
        if (!_obj(house.rivals)) house.rivals = {};
        for (const a of assessed) {
            if (a.vendetta < _num(V.rivalAt, 15)) continue;
            const floor = Math.min(100, Math.round(a.vendetta * _num(V.feudPerWeight, 1.5)));
            const rival = house.rivals[a.kingdomId];
            if (rival) {
                if (_num(rival.feud) < floor) House.accrueRivalFeud(player, world, a.kingdomId, floor - _num(rival.feud), 'a blood feud');
                rival.vendetta = true;
                continue;
            }
            if (Object.keys(house.rivals).length >= _num(V.maxRivals, 5)) continue;
            const k = world.getKingdom ? world.getKingdom(a.kingdomId) : null;
            if (!k) continue;
            const dyn = k.characterData && k.characterData.dynasty;
            const name = dyn && dyn.name ? `House ${dyn.name}` : k.name;
            house.rivals[k.id] = { kingdomId: k.id, name, feud: floor, lastActedDay: _day(world), vendetta: true };
            const lord = k.lord ? k.lord.name : 'its lord';
            House._chronicle(house, world, `${name} of ${Names.realm(k.name)} swears a blood feud against ${house.name}${a.generations ? `, as ${lord}'s fathers swore before him` : ''}.`, ['rival', 'feud', 'vendetta']);
            out.notices.push({ icon: '🔴', title: 'A Blood Feud', text: `${lord} of ${Names.realm(k.name)} will not forget ${NPCLords.vendettaOf(k.lord, _day(world)).causes[0]?.label || 'what you did'}. ${name} is now a rival of your House.`, type: 'warning' });
        }
    },

    _place(world, kingdom) {
        const seat = Coalitions._seat(world, kingdom);
        const tile = seat && world.getTile ? world.getTile(seat.q, seat.r) : null;
        return (tile && tile.settlement && tile.settlement.name) || kingdom.name;
    },

    /** Swear a league. */
    _form(player, world, power, hostile, out) {
        const C = Coalitions.config();
        const st = Coalitions.state(player);
        const day = _day(world);
        const might = (k) => _num(k.military) + _num(k.population) * 0.1;
        const pool = hostile.slice(0, Math.max(_num(C.minMembers, 2), _num(C.maxMembers, 4)))
            .map(a => ({ a, k: world.getKingdom(a.kingdomId) })).filter(x => x.k && x.k.isAlive);
        if (pool.length < _num(C.minMembers, 2)) return null;
        const leader = pool.slice().sort((x, y) => (y.a.hostility * might(y.k)) - (x.a.hostility * might(x.k)))[0];
        const names = Array.isArray(C.names) && C.names.length ? C.names : DEFAULTS.names;
        const id = st.nextId++;
        const name = _fill(names[Math.floor(_roll(`coalition:${_seed(world)}:${id}:${leader.k.id}`) * names.length) % names.length], { place: Coalitions._place(world, leader.k) });
        // The casus belli: the strongest grievance among them
        const houseName = player.house ? player.house.name : player.name || 'you';
        const feud = pool.slice().sort((x, y) => y.a.vendetta - x.a.vendetta)[0];
        let cb = 'power';
        let cause = '';
        if (feud.a.vendetta >= 15) {
            cb = 'vendetta';
            const v = NPCLords.vendettaOf(feud.k.lord, day);
            cause = v.causes[0] ? `${v.causes[0].label}${v.causes[0].note ? ` (${v.causes[0].note})` : ''}` : 'old wrongs';
        } else if (HighCrowns.isEmperor(player)) cb = 'empire';
        else if (power.parts.conquests >= _num(C.power.conquest, 12)) cb = 'conquest';
        else if (power.realm) cb = 'crown';
        const casusBelli = _fill((C.casusBelli || {})[cb] || DEFAULTS.casusBelli[cb], { house: houseName, realm: power.realm ? power.realm.name : '', cause });
        const members = {};
        for (const { a, k } of pool) {
            members[k.id] = {
                kingdomId: k.id, name: k.name, joined: day, hostility: a.hostility,
                leader: k === leader.k, chill: k === leader.k ? _num(C.chill.leader) : _num(C.chill.member),
                war: null, left: false, why: null,
            };
        }
        const R = C.resolve;
        const c = {
            id, name, leaderId: leader.k.id, leaderName: leader.k.name, cb, casusBelli,
            stage: 'forming', formed: day, dueDay: day + _num(C.ultimatumDays, 14),
            target: houseName, generation: _num(player.house && player.house.generation, 1),
            powerAtForm: power.score, lastPower: power.score,
            // Each member's will to fight (threat.personality.*.war): warlike lords stiffen the league
            resolve: Math.min(_num(R.max, 100), _r1(_num(R.start) + HighCrowns.leagueResolve(player) + pool.reduce((sum, { k }) => sum + _num(R.perMember) * Coalitions.warWill(k), 0))),
            members, bought: [], log: [], tally: {},
            terms: Coalitions.concessionQuote(player, world, { power: power.score, members: pool.length }),
        };
        if (st.primed) c.via = 'pressure';
        st.active = c;
        st.pressure = 0;
        st.primed = null;
        st.stats.formed++;
        Coalitions._log(c, day, `${name} is sworn at the court of ${Names.realm(leader.k.name)}: ${pool.map(x => x.k.name).join(', ')}. ${casusBelli}`);
        if (player.house) House._chronicle(player.house, world, `${name} is sworn against ${houseName} — ${pool.map(x => x.k.name).join(', ')}, led by ${Names.realm(leader.k.name)}. ${casusBelli}`, ['coalition', 'war']);
        if (Array.isArray(world.events)) world.events.push({ text: `⚜️ ${name} is sworn against ${houseName}: ${pool.map(x => x.k.name).join(', ')}.`, type: 'diplomatic', category: 'POLITICAL' });
        // Rival Houses among them: the feud flares
        for (const { k } of pool) if (player.house && player.house.rivals && player.house.rivals[k.id]) House.accrueRivalFeud(player, world, k.id, 10, `sworn into ${name}`);
        Coalitions._sendTerms(player, world, c, leader.k);
        out.formed = c;
        out.notices.push({ icon: '⚜️', title: `${name} Is Sworn`, text: `${pool.map(x => x.k.name).join(', ')} have sworn a league against you, led by ${Names.realm(leader.k.name)}. ${casusBelli} Their terms: ${Utils.formatGold(c.terms.gold)} gold (or ${c.terms.prestige} Prestige) within ${_num(C.ultimatumDays, 14)} days — or war. Answer in Letters, or see Dynasty → Threats.`, type: 'error' });
        return c;
    },

    _log(c, day, text) {
        if (!Array.isArray(c.log)) c.log = [];
        c.log.push({ day, text });
        if (c.log.length > 30) c.log.splice(0, c.log.length - 30);
    },

    /** The league's terms come as a court letter from its leader. */
    _sendTerms(player, world, c, leader) {
        if (!CourtLetters || typeof CourtLetters.compose !== 'function' || !CourtLetters.kind('coalition_ultimatum')) return null;
        const letter = CourtLetters.compose(world, player, 'coalition_ultimatum', {
            key: `coalition:${c.id}`,
            from: { type: 'lord', kingdomId: leader.id, name: leader.lord && leader.lord.name ? `${leader.lord.name} of ${leader.name}` : leader.name },
            kingdom: leader,
            coalitionId: c.id, league: c.name, amount: c.terms.gold, prestige: c.terms.prestige,
            members: Coalitions.members(player).map(m => m.name).join(', '), cause: c.casusBelli,
            days: Math.max(1, _num(c.dueDay) - _day(world)),
        });
        letter.expires = _num(c.dueDay);
        CourtLetters.deliver(player, letter);
        c.letterId = letter.id;
        return letter;
    },

    /** What the league asks to stand down: { gold, prestige }. */
    concessionQuote(player, world, o = {}) {
        const c = Coalitions.active(player);
        const power = o.power != null ? o.power : _num(c && c.lastPower);
        const members = o.members != null ? o.members : Coalitions.members(player).length;
        return Coalitions.terms(power, members, Coalitions.means(world, { player }));
    },

    /**
     * What a target can bear, by one rule for the player and an AI crown:
     * { revenue (a day's income), chests }. An AI crown: its taxes and dues a
     * day (CrownBooks.lastRevenue) and its treasury. The player: the operating
     * income of the last 30 days a day (Ledger) and the purse, with the crown
     * they rule's revenue and chests besides (a league is paid from those too).
     */
    means(world, { player = null, kingdom = null } = {}) {
        let revenue = 0;
        let chests = 0;
        if (kingdom) {
            revenue += CrownBooks.lastRevenue(kingdom);
            chests += Math.max(0, _num(kingdom.treasury));
        }
        if (player) {
            const rows = Array.isArray(player.financeHistory) ? player.financeHistory.filter(r => r && _num(r.day) > _day(world) - 30) : [];
            if (rows.length) {
                const st = Ledger.statement(player, world, 30);
                revenue += Math.max(0, st.op.income.reduce((s, l) => s + _num(l.amount), 0)) / rows.length;
            }
            chests += Math.max(0, _num(player.gold));
            const realm = KingdomAI.playerRealm(world);
            if (realm && realm !== kingdom) {
                revenue += CrownBooks.lastRevenue(realm);
                chests += Math.max(0, _num(realm.treasury));
            }
        }
        return { revenue: _r1(revenue), chests: Math.round(chests) };
    },

    /**
     * A league's terms, one rule for every target: { gold, prestige, asked, cap }.
     * Asked: goldBase + goldPerPower × power + goldPerMember × members; the gold
     * is that capped by the target's means (means.revenueShare of a year's
     * revenue + means.chestShare of its chests), never below means.floor.
     */
    terms(power, members, means = null) {
        const K = Coalitions.config().concession;
        const M = _obj(K.means) || {};
        const asked = Math.round(_num(K.goldBase) + _num(power) * _num(K.goldPerPower) + _num(members) * _num(K.goldPerMember));
        const cap = means ? Math.round(_num(means.revenue) * _num(M.yearDays, 120) * _num(M.revenueShare, 0.25) + _num(means.chests) * _num(M.chestShare, 0.3)) : Infinity;
        return {
            gold: Math.max(Math.min(asked, _num(M.floor, 150)), Math.min(asked, cap)),
            prestige: Math.round(_num(K.prestigeBase) + _num(members) * _num(K.prestigePerMember)),
            asked, cap: Number.isFinite(cap) ? cap : null,
        };
    },

    /** The league goes to war: every member declares, the levies and embargoes fall. */
    _activate(player, world, out, why, opts = {}) {
        const st = Coalitions.state(player);
        const c = st.active;
        if (!c || c.stage === 'active') return;
        const day = _day(world);
        c.stage = 'active';
        c.activeDay = day;
        if (!opts.keepLetter) Coalitions._closeLetter(player, c);
        const declared = [];
        for (const m of Coalitions.members(player)) {
            const k = world.getKingdom(m.kingdomId);
            if (!k || !k.isAlive) continue;
            if (Coalitions._declare(player, world, c, m, k)) declared.push(k.name);
        }
        Coalitions._log(c, day, `${c.name} marches (${why}).${declared.length ? ` War from ${declared.join(', ')}.` : ''}`);
        if (player.house) House._chronicle(player.house, world, `${c.name} goes to war against ${player.house.name} (${why}).`, ['coalition', 'war']);
        out.activated = c;
        out.notices.push({ icon: '⚔️', title: `${c.name} Marches`, text: `${declared.length ? `${declared.join(', ')} declare war on you. ` : ''}Their towns levy your goods and cancel your licences; their lords will not receive you. Break the league from Dynasty → Threats.`, type: 'error' });
    },

    _closeLetter(player, c) {
        const L = player.letters;
        if (!L || !Array.isArray(L.inbox) || c.letterId == null) return;
        const letter = L.inbox.find(l => l.id === c.letterId);
        if (letter) CourtLetters._archive(player, letter, 'superseded', `${c.name} no longer waits for an answer.`);
    },

    /** One member goes to war (and the trade levy falls). Returns true when a war was declared. */
    _declare(player, world, c, m, k) {
        const C = Coalitions.config();
        const day = _day(world);
        let declared = false;
        const realm = KingdomAI.playerRealm(world);
        // The player's own holdings (properties, colonies, towns in their name): war hosts
        const truce = player.realmWars && player.realmWars.truces ? _num(player.realmWars.truces[k.id]) : 0;
        if (RealmWars.holdings(player, world).length && truce <= day && !RealmWars.atWarWith(player, k.id)) {
            RealmWars.declareWar(player, world, k, `sworn into ${c.name}`);
            m.war = 'holdings';
            declared = true;
        } else if (RealmWars.atWarWith(player, k.id)) {
            m.war = 'holdings';
            m.priorWar = true; // its own war, older than the league: the league's end does not end it
        }
        // A crown the player rules: a war between the realms and an embargo
        if (realm && realm !== k) {
            // (the limits every aggressor keeps — the truce, the wars the crown already fights:
            // KingdomAI.mayOpenWar — a league allowed one more than a lone realm)
            if (!(k.wars || []).includes(realm.id) && KingdomAI.mayOpenWar(k, realm, world, { rested: false, founding: false, beset: false, maxOn: KingdomAI.WAR.maxWarsOn + 1 }) && (k.wars || []).length < 3) {
                Utils.withRng(Utils.seededRandom((Utils.hashStr(`coalition-war:${_seed(world)}:${k.id}:${day}`) >>> 0) % 233279 + 1),
                    () => KingdomAI.startWar(k, realm, world));
                if (Array.isArray(world.events)) world.events.push({ text: `⚔️ ${k.name} marches on ${realm.name} for ${c.name}!`, type: 'military', kingdom: realm.id });
                m.realmWar = realm.id;
                declared = true;
            } else if ((k.wars || []).includes(realm.id)) { m.realmWar = realm.id; m.priorRealmWar = true; }
            TradePolicy._embargo(world, k, realm, 'coalition');
            m.embargo = realm.id;
        }
        // Each far crown worn in personal union: a realm war and an embargo too (systems/highCrowns.js)
        if (Coalitions._declareFar(player, world, c, m, k)) declared = true;
        TradePolicy.barPlayer(player, world, k.id, { levy: _num(C.embargoLevy, 0.25), why: c.name });
        m.levied = true;
        m.warDay = day;
        if (declared && player.house && player.house.rivals && player.house.rivals[k.id]) House.accrueRivalFeud(player, world, k.id, 5, `war for ${c.name}`);
        return declared;
    },

    /**
     * A member goes to war on each far crown the player wears in personal
     * union (systems/highCrowns.js), as on the home crown: a realm war and an
     * embargo. m.farWars[kid] = { towns (at the start), lost, day, war, prior,
     * seen (the last war-history entry read) }. → true when a war was declared.
     */
    _declareFar(player, world, c, m, k) {
        const day = _day(world);
        let declared = false;
        for (const fc of HighCrowns.crownsOf(player, world)) {
            if (fc.home || !fc.kingdom || fc.kingdom === k) continue;
            const f = fc.kingdom;
            if (!_obj(m.farWars)) m.farWars = {};
            if (m.farWars[f.id] && m.farWars[f.id].war) continue;
            const rec = m.farWars[f.id] || (m.farWars[f.id] = { name: f.name, towns: fc.towns, lost: 0, day, war: false, prior: false, seen: _num(world.warHistorySeq) });
            if ((k.wars || []).includes(f.id)) {
                rec.war = true;
                rec.prior = true; // its own war, older than the league
            } else if (!KingdomAI.hasTruce(k, f, world) && (k.wars || []).length < 4) {
                Utils.withRng(Utils.seededRandom((Utils.hashStr(`coalition-farwar:${_seed(world)}:${k.id}:${f.id}:${day}`) >>> 0) % 233279 + 1),
                    () => KingdomAI.startWar(k, f, world));
                if (Array.isArray(world.events)) world.events.push({ text: `⚔️ ${k.name} marches on ${f.name}, your far crown, for ${c.name}!`, type: 'military', kingdom: f.id });
                rec.war = true;
                rec.towns = fc.towns;
                rec.day = day;
                declared = true;
            }
            TradePolicy._embargo(world, k, f, 'coalition');
            rec.embargo = true;
        }
        return declared;
    },

    /** A member's wars on the far crowns, week by week: towns taken, wars won and lost (systems/highCrowns.js). */
    _tickFar(player, world, c, m, k, out) {
        const R = Coalitions.config().resolve;
        let open = false;
        let humbled = false;
        for (const [fid, rec] of Object.entries(_obj(m.farWars) || {})) {
            if (!rec || !rec.war) continue;
            const f = world.getKingdom ? world.getKingdom(fid) : null;
            // (a crown no longer worn: its war is its own now)
            if (!f || !f.isAlive || !HighCrowns.unionCrown(player, fid)) { rec.war = false; rec.gone = true; continue; }
            const towns = typeof world.getSettlementsOf === 'function' ? world.getSettlementsOf(f.id).length : rec.towns;
            const lost = Math.max(0, _num(rec.towns) - towns);
            if (lost > _num(rec.lost)) {
                const n = lost - _num(rec.lost);
                c.resolve += n * _num(R.holdingTaken);
                HighCrowns.onFarWar(player, world, f.id, 'townLost', n, k.name);
                out.notices.push({ icon: '🏴', title: `${f.name} Loses Ground`, text: `${k.name} takes ${n} town${n === 1 ? '' : 's'} of ${f.name} for ${c.name}. Its lords say a far king cannot keep them.`, type: 'warning' });
            }
            rec.lost = Math.max(_num(rec.lost), lost);
            // The war's end, read from the realms' war history (world.warHistory, KingdomAI.endWar)
            for (const h of (world.warHistory || [])) {
                if (_num(h.id) <= _num(rec.seen)) continue;
                if (!((h.a === k.id && h.b === f.id) || (h.a === f.id && h.b === k.id))) continue;
                rec.seen = _num(h.id);
                if (h.victor === f.id) {
                    rec.won = _num(rec.won) + 1;
                    humbled = true;
                    c.resolve += _num(R.hostBroken) * 2;
                    HighCrowns.onFarWar(player, world, f.id, 'won', 1, k.name);
                } else if (h.victor === k.id) {
                    rec.lostWar = _num(rec.lostWar) + 1;
                    HighCrowns.onFarWar(player, world, f.id, 'lost', 1, k.name);
                }
            }
            if ((k.wars || []).includes(f.id)) open = true;
            else rec.war = false;
        }
        return { open, humbled };
    },

    /** A member leaves the league: its levy is lifted; its embargo is left to the crowns' own weekly turn. */
    _leave(player, world, c, m, why, opts = {}) {
        if (!m || m.left) return;
        const day = _day(world);
        m.left = true;
        m.why = why;
        m.leftDay = day;
        m.chill = 0;
        TradePolicy.unbarPlayer(player, m.kingdomId);
        const k = world.getKingdom ? world.getKingdom(m.kingdomId) : null;
        const realm = KingdomAI.playerRealm(world);
        if (k && realm && m.embargo === realm.id) {
            const p = k.tradePolicy;
            const e = p && p.embargo ? p.embargo[realm.id] : null;
            if (e && e.why === 'coalition') TradePolicy._lift(world, k, realm);
        }
        // The far crowns: the embargo lifted, the league's wars on them ended with it
        for (const [fid, rec] of Object.entries(_obj(m.farWars) || {})) {
            const f = k && world.getKingdom ? world.getKingdom(fid) : null;
            if (!f || !rec) continue;
            const p = k.tradePolicy;
            const e = rec.embargo && p && p.embargo ? p.embargo[f.id] : null;
            if (e && e.why === 'coalition') TradePolicy._lift(world, k, f);
            if (opts.endWars && rec.war && !rec.gone && (k.wars || []).includes(f.id) && !(opts.leagueWarsOnly && rec.prior) && !KingdomAI.isSworn(k, f, world)) {
                KingdomAI.endWar(k, f, world, { text: `🕊️ ${k.name} makes peace with ${Names.realm(f.name)} and leaves ${c.name}.` });
            }
            rec.war = false;
        }
        if (opts.endWars && k) {
            // (a disbanding league ends only the wars it started: opts.leagueWarsOnly)
            if (RealmWars.atWarWith(player, k.id) && !(opts.leagueWarsOnly && m.priorWar)) RealmWars.endWar(player, world, k.id, opts.how || 'exhaustion');
            if (realm && (k.wars || []).includes(realm.id) && !(opts.leagueWarsOnly && m.priorRealmWar) && !KingdomAI.isSworn(k, realm, world)) KingdomAI.endWar(k, realm, world, { text: `🕊️ ${k.name} makes peace with ${Names.realm(realm.name)} and leaves ${c.name}.` });
        }
        Coalitions._log(c, day, `${m.name} leaves ${c.name}: ${why}.`);
    },

    _tickActive(player, world, power, assessed, out) {
        const C = Coalitions.config();
        const R = C.resolve;
        const st = Coalitions.state(player);
        const c = st.active;
        const day = _day(world);
        const realm = power.realm;
        const byId = {};
        for (const a of assessed) byId[a.kingdomId] = a;
        c.lastPower = power.score;

        for (const m of Coalitions.members(player)) {
            const k = world.getKingdom(m.kingdomId);
            if (!k || !k.isAlive) {
                Coalitions._leave(player, world, c, m, 'its crown has fallen');
                c.resolve += _num(R.memberLost);
                continue;
            }
            m.hostility = byId[k.id] ? byId[k.id].hostility : m.hostility;
            if (c.stage !== 'active') continue;
            // Wars that have ended take the member out of the league
            const tally = c.tally[k.id] || (c.tally[k.id] = { hosts: 0, lost: 0 });
            const war = player.realmWars && player.realmWars.wars ? player.realmWars.wars[k.id] : null;
            if (war) {
                const hosts = _num(war.hostsDefeated) - tally.hosts;
                const lost = _num(war.holdingsLost) - tally.lost;
                if (hosts > 0) c.resolve += hosts * _num(R.hostBroken);
                if (lost > 0) c.resolve += lost * _num(R.holdingTaken);
                tally.hosts = _num(war.hostsDefeated);
                tally.lost = _num(war.holdingsLost);
            }
            const holdingsWarOver = m.war === 'holdings' && !war;
            const realmWarOver = m.realmWar && (!realm || !(k.wars || []).includes(m.realmWar));
            // ...and its wars on the far crowns: a crown won since is marched on too
            Coalitions._declareFar(player, world, c, m, k);
            const far = Coalitions._tickFar(player, world, c, m, k, out);
            const farWars = Object.values(_obj(m.farWars) || {}).some(r => r && (r.war || r.lostWar || r.won || r.lost));
            const over = (!m.war || holdingsWarOver) && (!m.realmWar || realmWarOver) && !far.open && !!(m.war || m.realmWar || farWars);
            if (over) {
                const humbled = far.humbled || NPCLords.memoryOf(k.lord, day).some(e => e.key === 'humbled' && !e.inherited && e.day >= _num(m.warDay));
                Coalitions._leave(player, world, c, m, humbled ? 'humbled in the field' : 'its war with you is over');
                c.resolve += humbled ? _num(R.memberHumbled) : _num(R.memberLost);
                if (humbled && player.house) House.recordPlayerDeed(player, world, 'battleWon', { reason: `broke ${k.name} out of ${c.name}` });
                continue;
            }
            // Members keep their quarrel hot: relations with the crown stay sour, the levy stands
            if (realm && k.relations) k.relations[realm.id] = Math.min(_num(k.relations[realm.id]), _num(C.relationsFloor, -40));
            if (m.levied) TradePolicy.barPlayer(player, world, k.id, { levy: _num(C.embargoLevy, 0.25), why: c.name });
        }

        // The league's resolve: it tires week by week; the player's growth hardens it
        if (c.stage === 'active') c.resolve += _num(R.weekly);
        const grew = power.score - _num(c.powerSeen, c.powerAtForm);
        if (grew > 0) c.resolve += grew * _num(R.powerGrowth);
        c.powerSeen = Math.max(_num(c.powerSeen, c.powerAtForm), power.score);
        c.resolve = _r1(_clamp(c.resolve, -100, _num(R.max, 100)));

        // New members: realms grown hostile enough join an active league (one a week)
        if (c.stage === 'active' && Coalitions.members(player).length < _num(C.maxMembers, 4) + 1) {
            const joiner = assessed.find(a => a.hostility >= _num(C.joinAt) + _num(C.rejoinMargin)
                && !(c.members[a.kingdomId] && !c.members[a.kingdomId].left)
                && !(c.bought || []).includes(a.kingdomId));
            const k = joiner && world.getKingdom(joiner.kingdomId);
            if (k && k.isAlive) {
                const m = c.members[k.id] = {
                    kingdomId: k.id, name: k.name, joined: day, hostility: joiner.hostility,
                    leader: false, chill: _num(C.chill.member), war: null, left: false, why: null,
                };
                c.resolve = _r1(Math.min(_num(R.max, 100), c.resolve + _num(R.perMember) / 2));
                const declared = Coalitions._declare(player, world, c, m, k);
                Coalitions._log(c, day, `${k.name} joins ${c.name}.`);
                out.notices.push({ icon: '⚜️', title: `${k.name} Joins ${c.name}`, text: `${k.name} has sworn itself to the league against you${declared ? ' and declares war' : ''}.`, type: 'error' });
            }
        }

        // Endings
        const left = Coalitions.members(player);
        const form = Coalitions.formThreshold(player);
        if (power.score < form * _num(C.dissolvePowerShare, 0.6)) {
            Coalitions._end(player, world, 'humbled', `${player.house ? player.house.name : 'You'} no longer tower over them`, out);
        } else if (left.length < _num(C.minMembers, 2)) {
            Coalitions._end(player, world, 'broken', left.length ? `only ${left[0].name} is left in it` : 'its members are gone', out);
        } else if (c.resolve <= 0) {
            Coalitions._end(player, world, 'broken', 'its members have lost heart', out, { endWars: true });
        }
    },

    /**
     * The league disbands. how: 'appeased' | 'humbled' | 'broken'. The wars
     * it started end with it (in exhaustion, unless opts.how says otherwise):
     * with no league and no resolve left, nothing else would end them. A
     * member's own war, older than the league, runs on. opts.endWars: false
     * keeps every war.
     */
    _end(player, world, how, why, out, opts = {}) {
        const C = Coalitions.config();
        const st = Coalitions.state(player);
        const c = st.active;
        if (!c) return null;
        const day = _day(world);
        for (const m of Coalitions.members(player)) {
            Coalitions._leave(player, world, c, m, how === 'appeased' ? 'the terms were met' : 'the league disbands',
                { endWars: opts.endWars !== false, leagueWarsOnly: true, how: opts.how || 'exhaustion' });
        }
        c.stage = 'ended';
        c.ended = day;
        c.how = how;
        if (!opts.keepLetter) Coalitions._closeLetter(player, c);
        st.history.unshift({
            id: c.id, name: c.name, leaderName: c.leaderName, casusBelli: c.casusBelli, cb: c.cb || null,
            members: Object.values(c.members).map(m => m.name), formed: c.formed, ended: day, how, why,
            activeDay: Number.isFinite(c.activeDay) ? c.activeDay : null,
            // who left before the end, and why (bought out, wed, humbled, fallen...)
            left: Object.values(c.members).filter(m => m.left && m.why && m.why !== 'the league disbands' && m.why !== 'the terms were met')
                .map(m => ({ name: m.name, why: m.why, day: Number.isFinite(m.leftDay) ? m.leftDay : null })),
            via: c.via || null,
            generation: c.generation,
        });
        if (st.history.length > 12) st.history.length = 12;
        st.active = null;
        st.pressure = 0;
        st.cooldownUntil = day + _num((C.cooldown || {})[how], 240);
        st.stats[how] = _num(st.stats[how]) + 1;
        const text = { appeased: `${c.name} stands down: its terms were met.`, humbled: `${c.name} disbands: ${why}.`, broken: `${c.name} breaks apart: ${why}.` }[how] || `${c.name} is no more.`;
        if (player.house) House._chronicle(player.house, world, text, ['coalition', how]);
        if (how === 'broken' && player.house) House.recordPlayerDeed(player, world, 'battleWon', { scale: 2, reason: `outlasted ${c.name}` });
        if (out) {
            out.ended = { coalition: c, how };
            out.notices.push({ icon: how === 'broken' ? '🏆' : '🕊️', title: `${c.name} ${how === 'broken' ? 'Breaks Apart' : 'Disbands'}`, text, type: how === 'broken' ? 'success' : 'info' });
        }
        return c;
    },

    /** A succession: the league carries on against the heir, at reduced strength. */
    _onSuccession(player, world, assessed, out) {
        const C = Coalitions.config();
        const st = Coalitions.state(player);
        const c = st.active;
        st.pressure = 0;
        if (!c) return;
        c.resolve = _r1(c.resolve * _num(C.heirShare, 0.6));
        c.target = player.house ? player.house.name : player.name;
        const byId = {};
        for (const a of assessed) byId[a.kingdomId] = a;
        const dropped = [];
        for (const m of Coalitions.members(player)) {
            const a = byId[m.kingdomId];
            if (!m.leader && (!a || a.hostility < _num(C.joinAt))) {
                Coalitions._leave(player, world, c, m, 'its quarrel died with your predecessor', { endWars: true, how: 'exhaustion' });
                dropped.push(m.name);
            }
        }
        Coalitions._log(c, _day(world), `The league turns on the heir, ${player.name}.`);
        out.notices.push({ icon: '⚜️', title: `${c.name} Endures`, text: `${c.name} carries its quarrel to ${player.name}, though with less heart${dropped.length ? ` — ${dropped.join(', ')} ${dropped.length > 1 ? 'have' : 'has'} left it` : ''}.`, type: 'warning' });
        if (Coalitions.members(player).length < _num(C.minMembers, 2)) Coalitions._end(player, world, 'broken', 'the old quarrel died with your predecessor', out, { endWars: true });
    },

    // ──────────── THE PLAYER'S ANSWERS ────────────

    /** Concede the league's terms ('gold' or 'prestige'): it stands down. */
    concede(player, world, currency = 'gold', opts = {}) {
        const C = Coalitions.config();
        const c = Coalitions.active(player);
        if (!c) return { success: false, reason: 'No league stands against you.' };
        // While the league is forming its letter's terms stand (the price the
        // letter and its button name); once it marches the price follows its power
        const q = c.stage === 'forming' && _obj(c.terms) ? { gold: _num(c.terms.gold), prestige: _num(c.terms.prestige) } : Coalitions.concessionQuote(player, world);
        const day = _day(world);
        if (currency === 'prestige') {
            if (!player.house || !House.spend(player.house, q.prestige, `bowed to ${c.name}`, day)) return { success: false, reason: `You need ${q.prestige} Prestige.` };
        } else {
            // (the purse first, then the chests of the crown the player rules: the terms were set by both)
            const realm = KingdomAI.playerRealm(world);
            const chests = realm ? Math.max(0, Math.floor(_num(realm.treasury))) : 0;
            if (_num(player.gold) + chests < q.gold) return { success: false, reason: `You need ${Utils.formatGold(q.gold)} gold${realm ? ' between your purse and the crown\'s chests' : ''}.` };
            const fromPurse = Math.min(q.gold, Math.max(0, Math.floor(_num(player.gold))));
            const fromChests = q.gold - fromPurse;
            player.gold = _num(player.gold) - fromPurse;
            if (fromPurse > 0) Ledger.record(player, 'coalitionTerms', -fromPurse);
            if (fromChests > 0) realm.treasury = _num(realm.treasury) - fromChests;
            // Paying off a league is a humiliation all the same
            if (player.house) House.spend(player.house, Math.min(_num(player.house.prestige), _num(C.concession.goldShame, 10)), `paid off ${c.name}`, day);
            // (every coin of it into the members' chests: the last takes the odd coin)
            const takers = Coalitions.members(player).map(m => world.getKingdom(m.kingdomId)).filter(k => k && k.isAlive !== false);
            const share = Math.floor(q.gold / Math.max(1, takers.length));
            let chestLeft = fromChests;
            takers.forEach((k, i) => {
                const a = i === takers.length - 1 ? q.gold - share * (takers.length - 1) : share;
                k.treasury = _num(k.treasury) + a;
                const fromCrown = i === takers.length - 1 ? chestLeft : Math.min(chestLeft, Math.round(a * fromChests / Math.max(1, q.gold)));
                chestLeft -= fromCrown;
                if (fromCrown > 0) MoneySupply.transfer(world, realm.id, k.id, fromCrown, 'tribute');
            });
            if (!takers.length) Economy.payNearest(world, player.q, player.r, q.gold);
        }
        for (const m of Coalitions.members(player)) NPCLords.rememberRealm(world, m.kingdomId, 'tribute_paid', { note: c.name });
        Coalitions._end(player, world, 'appeased', 'its terms were met', null, { endWars: true, how: 'bought', keepLetter: !!opts.fromLetter });
        return { success: true, text: currency === 'prestige'
            ? `You bow before ${c.name} (−${q.prestige} Prestige). Its members stand down.`
            : `You pay ${c.name} ${Utils.formatGold(q.gold)} gold. Its members stand down, and the courts talk of how you bent.` };
    },

    /** Throw the terms back: the league marches at once. */
    defy(player, world, opts = {}) {
        const c = Coalitions.active(player);
        if (!c || c.stage !== 'forming') return { success: false, reason: 'There are no terms to defy.' };
        const st = Coalitions.state(player);
        st.stats.defied++;
        for (const m of Coalitions.members(player)) NPCLords.rememberRealm(world, m.kingdomId, 'coalition_defied', { note: c.name });
        const out = { notices: [] };
        Coalitions._activate(player, world, out, 'its terms were thrown back', { keepLetter: !!opts.fromLetter });
        return { success: true, text: `You throw ${c.name}'s terms back at its envoys. Its members march.`, notices: out.notices };
    },

    /** Gold to buy a member out of the league. */
    buyOffPrice(player, world, kingdomId) {
        const B = Coalitions.config().buyoff;
        const k = world.getKingdom ? world.getKingdom(kingdomId) : null;
        const m = Coalitions.active(player) && Coalitions.active(player).members[kingdomId];
        if (!k || !m) return 0;
        const mult = Technology && typeof Technology.getAllianceCostMultiplier === 'function' ? _num(Technology.getAllianceCostMultiplier(player), 1) : 1;
        return Math.round((_num(B.goldBase) + _num(k.military) * _num(B.perMilitary) + _num(m.hostility) * _num(B.perThreat)) * (m.leader ? 1.5 : 1) * mult);
    },

    /** Grown, unwed children who could seal a member's leaving with a marriage. */
    marriageable(player) {
        return CourtLetters._unwedChildren(player);
    },

    /** Holdings the player could cede to a member: colonies and towns held in their own name. */
    cedable(player, world) {
        return RealmWars.holdings(player, world).filter(h => h.kind === 'colony');
    },

    /**
     * Split a member off the league: how = 'gold' | 'marriage' (arg: childId)
     * | 'cede' (arg: "q,r" of a holding). Its war with the player ends; the
     * league is weaker for it. Returns { success, text } or { success:false, reason }.
     */
    splitMember(player, world, kingdomId, how, arg = null) {
        const C = Coalitions.config();
        const c = Coalitions.active(player);
        const m = c && c.members ? c.members[kingdomId] : null;
        if (!c || !m || m.left) return { success: false, reason: 'That realm is not in the league.' };
        const k = world.getKingdom(kingdomId);
        if (!k || !k.isAlive) return { success: false, reason: 'No such realm.' };
        const day = _day(world);
        let text;
        if (how === 'gold') {
            const cost = Coalitions.buyOffPrice(player, world, kingdomId);
            if (_num(player.gold) < cost) return { success: false, reason: `${k.name} wants ${Utils.formatGold(cost)} gold.` };
            player.gold = _num(player.gold) - cost;
            Ledger.record(player, 'coalitionTerms', -cost);
            k.treasury = _num(k.treasury) + cost;
            NPCLords.rememberDeed(world, k.lord, 'coalition_bought', { note: c.name });
            Coalitions.state(player).stats.boughtOff++;
            text = `${cost} gold buys ${k.name} out of ${c.name}.`;
        } else if (how === 'marriage') {
            const res = Heirs.marryForAlliance(player, world, arg, kingdomId, { minReputation: -1000, dowry: _num(C.buyoff.marriageDowry) });
            if (!res.success) return res;
            Coalitions.state(player).stats.married++;
            text = `${res.child.firstName} weds ${res.spouse.name}; ${k.name} leaves ${c.name} for the sake of the match.`;
        } else if (how === 'cede') {
            const [q, r] = String(arg || '').split(',').map(Number);
            const t = Coalitions.cedable(player, world).find(h => h.q === q && h.r === r);
            if (!t) return { success: false, reason: 'That holding is not yours to cede.' };
            RealmWars._captureHolding(player, world, k, null, t);
            NPCLords.rememberDeed(world, k.lord, 'holding_ceded', { note: t.name });
            if (!player.reputation) player.reputation = {};
            // (the buy-off's reputation is added for every split below: ceding earns cede.reputation in all)
            player.reputation[k.id] = _num(player.reputation[k.id]) + _num(C.cede.reputation) - _num(C.buyoff.reputation);
            c.resolve += _num(C.cede.resolve) - _num(C.buyoff.resolve); // ceding land costs the league more than gold
            Coalitions.state(player).stats.ceded++;
            if (player.house) House._chronicle(player.house, world, `${player.house.name} cedes ${t.name} to ${Names.realm(k.name)} to break ${c.name}.`, ['coalition', 'holdings']);
            text = `You cede ${t.name} to ${Names.realm(k.name)}, and it leaves ${c.name}.`;
        } else {
            return { success: false, reason: 'Unknown offer.' };
        }
        if (!player.reputation) player.reputation = {};
        player.reputation[k.id] = _num(player.reputation[k.id]) + _num(C.buyoff.reputation);
        c.bought = Array.isArray(c.bought) ? c.bought : [];
        if (!c.bought.includes(k.id)) c.bought.push(k.id);
        c.resolve = _r1(c.resolve + _num(C.buyoff.resolve));
        Coalitions._leave(player, world, c, m, how === 'gold' ? 'bought out' : how === 'marriage' ? 'bound by a marriage' : 'given a town', { endWars: true, how: 'bought' });
        if (player.realmWars && player.realmWars.truces) player.realmWars.truces[k.id] = Math.max(_num(player.realmWars.truces[k.id]), day + RealmWars.CONFIG.truceDays);
        const out = { notices: [] };
        // The leader gone, the league falls to the next most hostile
        if (m.leader) {
            const next = Coalitions.members(player).sort((a, b) => _num(b.hostility) - _num(a.hostility))[0];
            if (next) {
                next.leader = true;
                next.chill = _num(C.chill.leader);
                c.leaderId = next.kingdomId;
                c.leaderName = next.name;
            }
        }
        if (Coalitions.members(player).length < _num(C.minMembers, 2)) {
            Coalitions._end(player, world, 'broken', 'you split its members apart', out);
        } else if (c.resolve <= 0) {
            Coalitions._end(player, world, 'broken', 'its members have lost heart', out, { endWars: true });
        }
        return { success: true, text, notices: out.notices };
    },

    /** Would this realm's lord refuse to receive the player? Returns the reason, or null. */
    audienceRefused(player, world, kingdomId) {
        const c = Coalitions.active(player);
        const m = c && c.members ? c.members[kingdomId] : null;
        if (!m || m.left) return null;
        if (m.leader) return `${m.name} leads ${c.name} against you; its lord will not receive you.`;
        if (c.stage === 'active') return `${m.name} is sworn to ${c.name} and at war with you; its lord will not receive you.`;
        return null;
    },

    /** Resolve damage from the player's dealings with rival agents (systems/rivalAgents.js). */
    onAgent(player, world, kingdomId, what) {
        const c = Coalitions.active(player);
        if (!c || !Coalitions.isMember(player, kingdomId)) return 0;
        const R = Coalitions.config().resolve;
        const d = what === 'exposed' ? _num(R.exposedAgent) : what === 'turned' ? _num(R.turnedAgent) : what === 'leak' ? Coalitions._leakResolve() : 0;
        c.resolve = _r1(_clamp(c.resolve + d, -100, _num(R.max, 100)));
        return d;
    },

    /** A realm's appetite for war by its lord's personality (data: config.threat.personality.*.war; 1 = average). */
    warWill(kingdom) {
        const T = Coalitions.config().threat || {};
        const pers = _obj((T.personality || {})[KingdomAI.personalityId(kingdom)]) || {};
        return _num(pers.war, 1);
    },

    /** Resolve a league gains from each word an informant sells (data: agents.kinds.informant.leakResolve). */
    _leakResolve() {
        const k = _obj(((Coalitions.data().agents || {}).kinds || {}).informant);
        return k && Number.isFinite(k.leakResolve) ? k.leakResolve : 3;
    },

    // ──────────── THE VIEW ────────────

    // ──────────── LEAGUES AGAINST AN AI REALM ────────────

    _realmsBlank() {
        return { active: [], pressure: {}, cooldown: {}, lastEnd: -1e9, nextId: 1, history: [], stats: { formed: 0, appeased: 0, bowed: 0, paid: 0, yielded: 0, humbled: 0, broken: 0, boughtOff: 0, defied: 0 } };
    },

    /** world.realmLeagues, created or backfilled. */
    realmsState(world) {
        if (!world) return null;
        if (!_obj(world.realmLeagues)) world.realmLeagues = Coalitions._realmsBlank();
        const st = world.realmLeagues;
        const blank = Coalitions._realmsBlank();
        if (!Array.isArray(st.active)) st.active = [];
        if (!_obj(st.pressure)) st.pressure = {};
        if (!_obj(st.cooldown)) st.cooldown = {};
        if (!Array.isArray(st.history)) st.history = [];
        if (!Number.isFinite(st.nextId)) st.nextId = 1;
        if (!Number.isFinite(st.lastEnd)) st.lastEnd = -1e9;
        st.stats = { ...blank.stats, ...(_obj(st.stats) || {}) };
        return st;
    },

    serializeRealms(world) {
        return world && world.realmLeagues ? JSON.parse(JSON.stringify(world.realmLeagues)) : null;
    },

    restoreRealms(saved, world) {
        if (!world) return;
        world.realmLeagues = _obj(saved) ? JSON.parse(JSON.stringify(saved)) : null;
        Coalitions.realmsState(world);
    },

    /** The league standing against an AI realm now, or null. */
    leagueAgainst(world, kingdomId) {
        const st = world && _obj(world.realmLeagues);
        return st && Array.isArray(st.active) ? st.active.find(l => l && String(l.targetId) === String(kingdomId)) || null : null;
    },

    /** A realm the leagues against AI realms leave alone: the player's crown, a far crown they wear. */
    _playerHeld(world, player, k) {
        if (!k) return true;
        if (KingdomAI.isPlayerRuled(k)) return true;
        return !!(player && HighCrowns.unionCrown(player, k.id));
    },

    /**
     * An AI realm's might by the crown terms of the player's power():
     * { score, parts: { crown, title, conquests } }. The crown and its towns
     * weigh by its might over the other crowns' average (crownMightFloor ..
     * crownMightCap); a ruler's title; the towns it took in conquestDays.
     */
    realmPower(world, k) {
        const P = Coalitions.config().power;
        const parts = { crown: 0, title: 0, conquests: 0 };
        if (!world || !k || !k.isAlive) return { score: 0, parts };
        const towns = typeof world.getSettlementsOf === 'function' ? world.getSettlementsOf(k.id).length : 0;
        const others = (world.kingdoms || []).filter(o => o && o.isAlive && o !== k);
        const avg = others.length ? others.reduce((s, o) => s + KingdomAI._might(o), 0) / others.length : 0;
        const share = avg > 0 ? Utils.clamp(KingdomAI._might(k) / avg, _num(P.crownMightFloor, 0.25), _num(P.crownMightCap, 1.5)) : 1;
        parts.crown = (_num(P.crown) + towns * _num(P.crownTown)) * share;
        parts.title = _num(P.title);
        parts.conquests = Math.min(_num(P.conquestCap), KingdomAI.conquestsOf(k, world, _num(P.conquestDays, 360)) * _num(P.conquest));
        for (const key of Object.keys(parts)) parts[key] = _r1(parts[key]);
        return { score: _r1(parts.crown + parts.title + parts.conquests), parts };
    },

    /** Where an AI realm's power stands: its capital and towns. */
    _realmPoints(world, k) {
        const out = [];
        if (k.capital) out.push({ q: k.capital.q, r: k.capital.r });
        if (typeof world.getSettlementsOf === 'function') for (const s of world.getSettlementsOf(k.id)) out.push({ q: s.q, r: s.r });
        return out;
    },

    /**
     * One AI realm's regard for another, overmighty one, by the threat terms
     * of assess(): fear (power at its door), envy (an ambitious lord's the
     * more), its regard (relations) standing for the grudge and goodwill of
     * the player's name and the lord's memory, halved for an ally. Pure.
     */
    assessRealm(world, kingdom, target, power, points) {
        const T = Coalitions.config().threat;
        const out = { kingdomId: kingdom.id, name: kingdom.name, fear: 0, envy: 0, grudge: 0, hostility: 0, prox: 0 };
        if (!kingdom.isAlive || kingdom === target) return out;
        const pers = _obj((T.personality || {})[KingdomAI.personalityId(kingdom)]) || {};
        const P = _num(power && power.score);
        const prox = Coalitions.proximity(world, kingdom, points, null);
        out.prox = prox;
        out.fear = _clamp(P * prox * _num(T.fear) * _num(pers.fear, 1), 0, 100);
        const ambition = Math.max(0, LordInfluence.lean(kingdom, 'ambition'));
        out.envy = _clamp(P * _num(T.envy) * _num(pers.envy, 1) * (1 + ambition * _num(T.ambitionEnvy)) * (0.5 + 0.5 * prox), 0, 100);
        const rel = _num(kingdom.relations && kingdom.relations[target.id]);
        out.grudge = Math.max(0, -rel) * _num(T.badRep) - Math.max(0, rel) * _num(T.goodRep);
        let h = out.fear * _num(T.fearShare) + out.envy * _num(T.envyShare) + out.grudge;
        if (Array.isArray(kingdom.allies) && kingdom.allies.includes(target.id)) h *= _num(T.allied, 0.5);
        out.hostility = Math.round(_clamp(h, 0, 100));
        return out;
    },

    /**
     * The leagues against AI realms, daily (the week's work on the cadence):
     * forming ones answered on their deadline, standing ones ticked, new ones
     * sworn against a realm past formAt for brewWeeks. Runs with or without a
     * player. → notices (word of the leagues, for a player to hear).
     */
    processRealms(world, player = null) {
        const C = Coalitions.config();
        const RC = _obj(C.realms) || {};
        const out = [];
        if (!world || C.enabled === false || RC.enabled === false || !Array.isArray(world.kingdoms)) return out;
        const day = _day(world);
        const st = world.realmLeagues ? Coalitions.realmsState(world) : null;
        // (a forming league acts on its own deadline)
        if (st) for (const L of st.active.slice()) if (L.stage === 'forming' && day >= _num(L.dueDay)) Coalitions._realmAnswer(world, player, L, out);
        const cad = Math.max(1, _num(C.cadence, 7));
        if (day <= 0 || (day + _num(C.offset)) % cad !== 0) return out;
        Coalitions._realmsWeek(world, player, out);
        return out;
    },

    _realmsWeek(world, player, out) {
        const C = Coalitions.config();
        const RC = _obj(C.realms) || {};
        const st = Coalitions.realmsState(world);
        const day = _day(world);
        const alive = world.kingdoms.filter(k => k && k.isAlive);
        for (const L of st.active.slice()) Coalitions._realmTick(world, player, L, out);
        const form = _num(C.formAt, 140);
        for (const t of alive) {
            if (Coalitions._playerHeld(world, player, t)) { delete st.pressure[t.id]; continue; }
            const power = Coalitions.realmPower(world, t);
            if (power.score >= form) st.pressure[t.id] = _num(st.pressure[t.id]) + 1;
            else if (st.pressure[t.id]) {
                st.pressure[t.id] = Math.max(0, st.pressure[t.id] - 1);
                if (!st.pressure[t.id]) delete st.pressure[t.id];
            }
            if (_num(st.pressure[t.id]) < _num(C.brewWeeks, 2)) continue;
            if (st.active.length >= _num(RC.maxActive, 1) || day - _num(st.lastEnd, -1e9) < _num(RC.worldGap, 360)) continue;
            if (day < _num(st.cooldown[t.id]) || Coalitions.leagueAgainst(world, t.id)) continue;
            const points = Coalitions._realmPoints(world, t);
            const hostile = alive
                .filter(k => k !== t && !Coalitions._playerHeld(world, player, k) && !Coalitions.leagueAgainst(world, k.id)
                    && KingdomAI.unionPartner(k, world) !== t)
                .map(k => Coalitions.assessRealm(world, k, t, power, points))
                .filter(a => a.hostility >= _num(C.joinAt))
                .sort((a, b) => b.hostility - a.hostility);
            if (hostile.length < _num(C.minMembers, 2)) continue;
            const L = Coalitions._realmForm(world, t, power, hostile, out);
            // (a realm the player rules is asked to swear too, when its regard runs that way)
            if (L) Coalitions._realmInvite(world, player, L, power, points, out);
        }
    },

    _realmForm(world, t, power, hostile, out) {
        const C = Coalitions.config();
        const st = Coalitions.realmsState(world);
        const day = _day(world);
        const might = (k) => _num(k.military) + _num(k.population) * 0.1;
        const pool = hostile.slice(0, Math.max(_num(C.minMembers, 2), _num(C.maxMembers, 4)))
            .map(a => ({ a, k: world.getKingdom(a.kingdomId) })).filter(x => x.k && x.k.isAlive);
        if (pool.length < _num(C.minMembers, 2)) return null;
        const leader = pool.slice().sort((x, y) => (y.a.hostility * might(y.k)) - (x.a.hostility * might(x.k)))[0];
        const names = Array.isArray(C.names) && C.names.length ? C.names : DEFAULTS.names;
        const id = st.nextId++;
        const name = _fill(names[Math.floor(_roll(`realm-league:${_seed(world)}:${id}:${leader.k.id}`) * names.length) % names.length], { place: Coalitions._place(world, leader.k) });
        const cb = power.parts.conquests >= _num(C.power.conquest, 12) ? 'conquest' : 'crown';
        const casusBelli = cb === 'conquest' ? `To win back the towns ${t.name} tore from its neighbours.` : `To check the overmighty ${t.name} before it swallows them all.`;
        const members = {};
        for (const { a, k } of pool) {
            members[k.id] = { kingdomId: k.id, name: k.name, joined: day, hostility: a.hostility, leader: k === leader.k, war: false, prior: (k.wars || []).includes(t.id), left: false, why: null };
        }
        const R = C.resolve;
        const L = {
            id, name, targetId: t.id, targetName: t.name, leaderId: leader.k.id, leaderName: leader.k.name, cb, casusBelli,
            stage: 'forming', formed: day, dueDay: day + _num(C.ultimatumDays, 14),
            powerAtForm: power.score, lastPower: power.score,
            resolve: Math.min(_num(R.max, 100), _r1(_num(R.start) + pool.reduce((sum, { k }) => sum + _num(R.perMember) * Coalitions.warWill(k), 0))),
            members, bought: [], log: [],
            // (the player's rule: capped by its means)
            terms: Coalitions.terms(power.score, pool.length, Coalitions.means(world, { kingdom: t })),
        };
        st.active.push(L);
        delete st.pressure[t.id];
        st.stats.formed++;
        const list = pool.map(x => x.k.name).join(', ');
        Coalitions._log(L, day, `${name} is sworn at the court of ${Names.realm(leader.k.name)} against ${t.name}: ${list}. ${casusBelli}`);
        const text = `⚜️ ${name} is sworn against ${Names.realm(t.name)}: ${list}. Their terms: ${Utils.formatGold(L.terms.gold)} gold within ${_num(C.ultimatumDays, 14)} days, or war.`;
        if (Array.isArray(world.events)) world.events.push({ text, type: 'diplomatic', category: 'POLITICAL', kingdom: t.id });
        out.push({ icon: '⚜️', title: `${name} Is Sworn`, text, type: 'info' });
        return L;
    },

    /** What an AI crown's chests may spare: what they hold over realms.reserveDays of spending (at least keepPurse). */
    _chestSpare(k) {
        const RC = _obj(Coalitions.config().realms) || {};
        const f = k && _obj(k.fisc);
        const exp = Math.max(1, _num(f && f.avg && f.avg.exp, 0) || 1);
        return _num(k && k.treasury) - Math.max(_num(RC.keepPurse, 500), exp * _num(RC.reserveDays, 30));
    },

    /** The AI realm's own dynasty (world/characters: its prestige grows with each child born), or null. */
    _dynasty(k) {
        const d = k && k.characterData && _obj(k.characterData.dynasty);
        return d && Number.isFinite(d.prestige) ? d : null;
    },

    /** Coin out of a crown's chests into the members' chests, split evenly (the last takes the odd coin). → the gold paid */
    _payMembers(world, payer, takers, amount) {
        const gold = Math.floor(Math.min(_num(amount), Math.max(0, _num(payer.treasury))));
        if (!(gold > 0) || !takers.length) return 0;
        payer.treasury = _num(payer.treasury) - gold;
        const share = Math.floor(gold / takers.length);
        takers.forEach((k, i) => {
            const a = i === takers.length - 1 ? gold - share * (takers.length - 1) : share;
            k.treasury = _num(k.treasury) + a;
            MoneySupply.transfer(world, payer.id, k.id, a, 'tribute');
        });
        return gold;
    },

    _realmMembers(L) {
        return L ? Object.values(L.members || {}).filter(m => !m.left) : [];
    },

    /**
     * The target answers the league's terms on the deadline. It weighs its
     * might (KingdomAI._might) against the members': at fightLo of theirs or
     * less it will not fight, at fightHi or more it surely does, between by a
     * hash roll (× its personality's war). Not fighting, it makes the
     * cheapest concession it can bear: it bows (its dynasty's prestige,
     * keeping prestigeKeep in hand), pays from chests that keep reserveDays
     * of spending, or yields a disputed border town (one a member lost to it,
     * else the one nearest the leader, with yieldMinTowns towns or more).
     * With none it can bear, it fights. → L.answer: bowed | paid | yielded | defied
     */
    _realmAnswer(world, player, L, out) {
        const C = Coalitions.config();
        const RC = _obj(C.realms) || {};
        const A = _obj(RC.answer) || {};
        const st = Coalitions.realmsState(world);
        const t = world.getKingdom(L.targetId);
        if (!t || !t.isAlive) { Coalitions._realmEnd(world, L, 'broken', `${L.targetName} has fallen`, out); return; }
        const day = _day(world);
        const dyn = Coalitions._dynasty(t);
        const takers = Coalitions._realmMembers(L).map(m => world.getKingdom(m.kingdomId)).filter(k => k && k.isAlive);
        const theirs = takers.reduce((s, k) => s + KingdomAI._might(k), 0);
        const ratio = theirs > 0 ? KingdomAI._might(t) / theirs : 9;
        const lo = _num(A.fightLo, 0.5);
        const hi = Math.max(lo + 0.01, _num(A.fightHi, 1.3));
        const pers = _obj(((C.threat || {}).personality || {})[KingdomAI.personalityId(t)]) || {};
        const will = _clamp(((ratio - lo) / (hi - lo)) * _num(pers.war, 1), 0, 1);
        const roll = _roll(`realm-league-answer:${_seed(world)}:${L.id}:${t.id}`);
        L.weighed = { ratio: Math.round(ratio * 100) / 100, will: Math.round(will * 100) / 100, spare: Math.round(Coalitions._chestSpare(t)), chests: Math.round(_num(t.treasury)), revenue: Math.round(CrownBooks.lastRevenue(t)), upkeep: Math.round(_num(t.fisc && t.fisc.avg && t.fisc.avg.exp)), prestige: dyn ? Math.round(dyn.prestige) : null };
        if (roll >= will && takers.length) {
            if (dyn && L.terms.prestige > 0 && dyn.prestige >= L.terms.prestige + _num(RC.prestigeKeep, 60)) {
                dyn.prestige -= L.terms.prestige;
                L.answer = 'bowed';
                for (const k of takers) NPCLords.rememberRealm(world, k.id, 'tribute_paid', { note: L.name });
                st.stats.bowed++;
                Coalitions._log(L, day, `${t.name} bows before ${L.name}.`);
                Coalitions._realmEnd(world, L, 'appeased', `${t.name} bowed before it`, out);
                return;
            }
            if (L.terms.gold > 0 && Coalitions._chestSpare(t) >= L.terms.gold) {
                Coalitions._payMembers(world, t, takers, L.terms.gold);
                L.answer = 'paid';
                for (const k of takers) NPCLords.rememberRealm(world, k.id, 'tribute_paid', { note: L.name });
                if (dyn) dyn.prestige = Math.max(0, dyn.prestige - _num(C.concession.goldShame, 10));
                st.stats.paid = _num(st.stats.paid) + 1;
                Coalitions._log(L, day, `${t.name} pays ${L.name} ${Utils.formatGold(L.terms.gold)} gold.`);
                Coalitions._realmEnd(world, L, 'appeased', `${t.name} paid its terms`, out);
                return;
            }
            const y = Coalitions._realmYieldTown(world, L, t, takers);
            if (y) {
                L.answer = 'yielded';
                L.yielded = { town: y.town, to: y.to.name };
                for (const k of takers) NPCLords.rememberRealm(world, k.id, 'tribute_paid', { note: L.name });
                if (dyn) dyn.prestige = Math.max(0, dyn.prestige - _num(C.concession.goldShame, 10));
                st.stats.yielded = _num(st.stats.yielded) + 1;
                Coalitions._log(L, day, `${t.name} yields ${y.town} to ${y.to.name} to satisfy ${L.name}.`);
                const text = `🏳️ ${t.name} yields ${y.town} to ${Names.realm(y.to.name)} rather than face ${L.name}.`;
                if (Array.isArray(world.events)) world.events.push({ text, type: 'diplomatic', category: 'POLITICAL', kingdom: t.id });
                Coalitions._realmEnd(world, L, 'appeased', `${t.name} yielded ${y.town}`, out);
                return;
            }
        }
        st.stats.defied++;
        L.answer = 'defied';
        Coalitions._realmActivate(world, L, out);
    },

    /**
     * The border town an AI target would yield a league: one a member held
     * before it (settlement.formerKingdom), back to that member; else, with
     * yieldMinTowns towns or more, its town nearest a member's capital. Never
     * its capital. Hands it over (KingdomAI.takeTile, on its own stream). → { town, to } or null
     */
    _realmYieldTown(world, L, t, takers) {
        const A = _obj((Coalitions.config().realms || {}).answer) || {};
        const towns = typeof world.getSettlementsOf === 'function' ? world.getSettlementsOf(t.id) : [];
        const isCap = (s) => t.capital && s.q === t.capital.q && s.r === t.capital.r;
        const open = towns.filter(s => !isCap(s));
        if (!open.length) return null;
        const ids = new Set(takers.map(k => k.id));
        let pick = null;
        if (A.yieldBack !== false) {
            for (const s of open) {
                const st = s.settlement || (world.getTile && (world.getTile(s.q, s.r) || {}).settlement) || s;
                if (st && st.formerKingdom != null && ids.has(st.formerKingdom)) { pick = { s, to: takers.find(k => k.id === st.formerKingdom) }; break; }
            }
        }
        if (!pick && towns.length >= _num(A.yieldMinTowns, 3)) {
            for (const s of open) {
                for (const k of takers) {
                    if (!k.capital) continue;
                    const d = Hex.wrappingOffsetDistance(k.capital.q, k.capital.r, s.q, s.r, world.width || 0);
                    if (!pick || d < pick.d) pick = { s, to: k, d };
                }
            }
        }
        if (!pick || !pick.to) return null;
        const to = pick.to;
        const hadWar = !!(to.warState && to.warState[t.id]);
        let r = null;
        Utils.withRng(Utils.seededRandom((Utils.hashStr(`realm-league-yield:${_seed(world)}:${L.id}`) >>> 0) % 233279 + 1), () => {
            r = KingdomAI.takeTile(to, t, world, pick.s.q, pick.s.r);
        });
        // (a yielded town is no war's gain: no war state is left behind between realms at peace)
        if (!hadWar && to.warState && !(to.wars || []).includes(t.id)) delete to.warState[t.id];
        if (!r || !r.taken) return null;
        if (r.town) KingdomAI.afterTownLoss(t, to, world);
        return { town: r.town ? r.town.name : 'a border town', to };
    },
    /** The league marches: each member goes to war with the target, under the limits every aggressor keeps (a league allowed one more). */
    _realmActivate(world, L, out) {
        const t = world.getKingdom(L.targetId);
        const day = _day(world);
        L.stage = 'active';
        L.activeDay = day;
        const declared = [];
        for (const m of Coalitions._realmMembers(L)) {
            const k = world.getKingdom(m.kingdomId);
            if (!k || !k.isAlive || !t) continue;
            if ((k.wars || []).includes(t.id)) { m.war = true; m.prior = true; continue; }
            if (KingdomAI.mayOpenWar(k, t, world, { rested: false, founding: false, beset: false, maxOn: KingdomAI.WAR.maxWarsOn + 1 }) && (k.wars || []).length < 3) {
                Utils.withRng(Utils.seededRandom((Utils.hashStr(`realm-league-war:${_seed(world)}:${k.id}:${t.id}:${day}`) >>> 0) % 233279 + 1),
                    () => KingdomAI.startWar(k, t, world));
                if ((k.wars || []).includes(t.id)) { m.war = true; m.warDay = day; declared.push(k.name); }
            }
        }
        const text = `⚔️ ${L.name} marches on ${Names.realm(L.targetName)}${declared.length ? `: war from ${declared.join(', ')}` : ''}.`;
        Coalitions._log(L, day, text);
        if (Array.isArray(world.events)) world.events.push({ text, type: 'military', category: 'POLITICAL', kingdom: L.targetId });
        out.push({ icon: '⚔️', title: `${L.name} Marches`, text, type: 'info' });
        // (no member could open a war: the league comes to nothing)
        if (!Coalitions._realmMembers(L).some(m => m.war)) Coalitions._realmEnd(world, L, 'broken', 'none of its members could march', out);
    },

    /** A league against an AI realm, weekly: members whose war is over leave, the target buys the mightiest out, resolve wears, it ends. */
    _realmTick(world, player, L, out) {
        const C = Coalitions.config();
        const R = C.resolve;
        const day = _day(world);
        const t = world.getKingdom(L.targetId);
        if (!t || !t.isAlive || Coalitions._playerHeld(world, player, t)) { Coalitions._realmEnd(world, L, 'broken', `${L.targetName} is no longer its quarry`, out); return; }
        if (L.stage !== 'active') return;
        const power = Coalitions.realmPower(world, t);
        L.lastPower = power.score;
        for (const m of Coalitions._realmMembers(L)) {
            const k = world.getKingdom(m.kingdomId);
            if (!k || !k.isAlive) { Coalitions._realmLeave(world, L, m, 'its crown has fallen'); L.resolve += _num(R.memberLost); continue; }
            if (m.war && !(k.wars || []).includes(t.id)) {
                const beaten = (world.warHistory || []).some(h => h && h.victor === t.id && ((h.a === k.id && h.b === t.id) || (h.a === t.id && h.b === k.id)) && _num(h.day, day) >= _num(L.activeDay));
                Coalitions._realmLeave(world, L, m, beaten ? `humbled in the field by ${t.name}` : `its war with ${t.name} is over`);
                L.resolve += beaten ? _num(R.memberHumbled) : _num(R.memberLost);
                continue;
            }
            if (k.relations) k.relations[t.id] = Math.min(_num(k.relations[t.id]), _num(C.relationsFloor, -40));
        }
        // The target buys the mightiest member it can afford out of the league (the bot's way with the player's)
        const B = C.buyoff;
        // (the player's crown is not bought out behind its back)
        const left = Coalitions._realmMembers(L).map(m => ({ m, k: world.getKingdom(m.kingdomId) })).filter(x => x.k && x.k.isAlive && !x.m.player)
            .sort((a, b) => _num(b.k.military) - _num(a.k.military));
        for (const { m, k } of left) {
            const price = Math.round((_num(B.goldBase) + _num(k.military) * _num(B.perMilitary) + _num(m.hostility) * _num(B.perThreat)) * (m.leader ? 1.5 : 1));
            if (!(price > 0) || Coalitions._chestSpare(t) < price) continue;
            Coalitions._payMembers(world, t, [k], price);
            Coalitions._realmLeave(world, L, m, `bought out by ${t.name}`, { endWar: true });
            L.bought.push(k.id);
            L.resolve += _num(B.resolve, -10);
            Coalitions.realmsState(world).stats.boughtOff++;
            break;
        }
        L.resolve += _num(R.weekly);
        const grew = power.score - _num(L.powerSeen, L.powerAtForm);
        if (grew > 0) L.resolve += grew * _num(R.powerGrowth);
        L.powerSeen = Math.max(_num(L.powerSeen, L.powerAtForm), power.score);
        L.resolve = _r1(_clamp(L.resolve, -100, _num(R.max, 100)));
        const n = Coalitions._realmMembers(L).length;
        if (power.score < _num(C.formAt, 140) * _num(C.dissolvePowerShare, 0.6)) Coalitions._realmEnd(world, L, 'humbled', `${t.name} no longer towers over them`, out);
        else if (n < _num(C.minMembers, 2)) Coalitions._realmEnd(world, L, 'broken', n ? `only ${Coalitions._realmMembers(L)[0].name} is left in it` : 'its members are gone', out);
        else if (L.resolve <= 0) Coalitions._realmEnd(world, L, 'broken', 'its members have lost heart', out);
    },

    _realmLeave(world, L, m, why, opts = {}) {
        if (!m || m.left) return;
        m.left = true;
        m.why = why;
        m.leftDay = _day(world);
        const k = world.getKingdom(m.kingdomId);
        const t = world.getKingdom(L.targetId);
        // (the league's war ends with its leaving; a member's own older war runs on)
        if (opts.endWar && k && t && m.war && !m.prior && (k.wars || []).includes(t.id) && !KingdomAI.isSworn(k, t, world)) {
            KingdomAI.endWar(k, t, world, { text: `🕊️ ${k.name} makes peace with ${Names.realm(t.name)} and leaves ${L.name}.` });
        }
        Coalitions._log(L, _day(world), `${m.name} leaves ${L.name}: ${why}.`);
    },

    /** The league against an AI realm disbands; the wars it started end with it. how: 'appeased' | 'humbled' | 'broken'. */
    _realmEnd(world, L, how, why, out) {
        const C = Coalitions.config();
        const st = Coalitions.realmsState(world);
        const day = _day(world);
        for (const m of Coalitions._realmMembers(L)) Coalitions._realmLeave(world, L, m, how === 'appeased' ? 'the terms were met' : 'the league disbands', { endWar: true });
        L.stage = 'ended';
        L.ended = day;
        L.how = how;
        st.active = st.active.filter(x => x !== L);
        st.history.unshift({
            id: L.id, name: L.name, targetId: L.targetId, targetName: L.targetName, leaderName: L.leaderName, cb: L.cb,
            members: Object.values(L.members).map(m => m.name), formed: L.formed, activeDay: Number.isFinite(L.activeDay) ? L.activeDay : null, ended: day, how, why, answer: L.answer || null, bought: (L.bought || []).length, terms: L.terms ? { gold: L.terms.gold, asked: L.terms.asked, prestige: L.terms.prestige } : null, weighed: L.weighed || null, yielded: L.yielded || null,
        });
        if (st.history.length > 12) st.history.length = 12;
        st.cooldown[L.targetId] = day + _num((C.cooldown || {})[how], 240);
        st.lastEnd = day;
        st.stats[how] = _num(st.stats[how]) + 1;
        const text = how === 'appeased' ? `🕊️ ${L.name} stands down: ${why}.` : how === 'humbled' ? `🕊️ ${L.name} disbands: ${why}.` : `${L.name} breaks apart: ${why}.`;
        if (Array.isArray(world.events)) world.events.push({ text, type: 'diplomatic', category: 'POLITICAL', kingdom: L.targetId });
        if (out) out.push({ icon: '🕊️', title: `${L.name} Ends`, text, type: 'info' });
    },

    // ──────────── THE PLAYER'S CROWN IN A LEAGUE AGAINST AN AI REALM ────────────
    // (2026-11-28) A realm the player rules was left out of every league
    // against an overmighty AI crown (_playerHeld). Now it is asked to swear
    // when its own regard for the quarry (assessRealm) runs high enough, may
    // swear (joinRealmLeague), refuse, or call one itself (callRealmLeague) —
    // and once sworn it is a member like any other: its share of what the
    // quarry pays, war with the quarry when the league marches
    // (_realmActivate), its relations held at the floor, and it leaves when
    // that war is over. Walking out (leaveRealmLeague) ends the war it brought
    // and costs it the members' regard. Members marked m.player.

    _playerCfg() {
        return _obj((Coalitions.config().realms || {}).player) || {};
    },

    _playerRealm(world) {
        return KingdomAI.playerRealm(world);
    },

    /** Ask the player's crown to swear to a league just formed, when its regard for the quarry runs that way. */
    _realmInvite(world, player, L, power, points, out) {
        const pr = Coalitions._playerRealm(world);
        const t = world.getKingdom(L.targetId);
        if (!player || !pr || !t || pr === t || (L.members && L.members[pr.id]) || KingdomAI.unionPartner(pr, world) === t) return null;
        const C = Coalitions.config();
        const P = Coalitions._playerCfg();
        const a = Coalitions.assessRealm(world, pr, t, power, points);
        if (a.hostility < _num(C.joinAt) * _num(P.inviteShare, 0.6)) return null;
        L.invite = { kingdomId: pr.id, hostility: a.hostility, day: _day(world), untilDay: _num(L.dueDay, _day(world) + 14) };
        Coalitions._log(L, _day(world), `${L.leaderName} asks ${pr.name} to swear to ${L.name}.`);
        out.push({ icon: '⚜️', title: 'A League Asks Your Crown', text: `${Names.realm(L.leaderName)} asks ${pr.name} to swear to ${L.name} against ${Names.realm(L.targetName)}. Answer from Dynasty → Threats before day ${L.invite.untilDay}.`, type: 'info' });
        return L.invite;
    },

    _leagueById(world, id) {
        const st = world && _obj(world.realmLeagues);
        return st && Array.isArray(st.active) ? st.active.find(l => l && String(l.id) === String(id)) || null : null;
    },

    _bend(k, ids, delta) {
        if (!k) return;
        if (!k.relations) k.relations = {};
        for (const id of ids) k.relations[id] = _clamp(_num(k.relations[id]) + delta, -100, 100);
    },

    /** The members (not the player's crown) of a league, as kingdoms. */
    _aiMembers(world, L) {
        return Coalitions._realmMembers(L).filter(m => !m.player).map(m => world.getKingdom(m.kingdomId)).filter(k => k && k.isAlive);
    },

    /** Put the player's crown into the league: a member like any other. A league already marching: war now. */
    _swear(world, L, pr, hostility, caller = false) {
        const P = Coalitions._playerCfg();
        const t = world.getKingdom(L.targetId);
        const day = _day(world);
        L.members[pr.id] = { kingdomId: pr.id, name: pr.name, joined: day, hostility, leader: false, war: false, prior: (pr.wars || []).includes(L.targetId), left: false, why: null, player: true, caller };
        L.resolve = Math.min(_num(Coalitions.config().resolve.max, 100), _r1(_num(L.resolve) + _num(Coalitions.config().resolve.perMember) * Coalitions.warWill(pr)));
        for (const k of Coalitions._aiMembers(world, L)) Coalitions._bend(k, [pr.id], _num(P.joinFavour, 5));
        if (t) Coalitions._bend(t, [pr.id], _num(P.targetFavour, -20));
        delete L.invite;
        const m = L.members[pr.id];
        if (L.stage === 'active' && t && t.isAlive) {
            if (m.prior) m.war = true;
            else if (KingdomAI.mayOpenWar(pr, t, world, { rested: false, founding: false, beset: false, maxOn: KingdomAI.WAR.maxWarsOn + 1 })) {
                Utils.withRng(Utils.seededRandom((Utils.hashStr(`realm-league-war:${_seed(world)}:${pr.id}:${t.id}:${day}`) >>> 0) % 233279 + 1), () => KingdomAI.startWar(pr, t, world));
                if ((pr.wars || []).includes(t.id)) { m.war = true; m.warDay = day; }
            }
        }
        Coalitions._log(L, day, `${pr.name} swears to ${L.name}.`);
        return m;
    },

    /** Swear the player's crown to a league it was asked to join. → { success, text } */
    joinRealmLeague(world, player, leagueId) {
        const L = Coalitions._leagueById(world, leagueId);
        const pr = Coalitions._playerRealm(world);
        if (!L || !pr) return { success: false, reason: 'There is no such league, or no crown of yours to swear.' };
        if (!L.invite || String(L.invite.kingdomId) !== String(pr.id)) return { success: false, reason: 'Your crown was not asked.' };
        if (L.members[pr.id] && !L.members[pr.id].left) return { success: false, reason: 'Your crown is already sworn.' };
        const m = Coalitions._swear(world, L, pr, _num(L.invite.hostility));
        const text = `${pr.name} swears to ${L.name} against ${Names.realm(L.targetName)}.${L.stage === 'active' ? (m.war ? ' Your realm is at war with it now.' : ' Your realm cannot open a war on it yet (a truce, or too many wars).') : ` If ${L.targetName} will not meet the terms by day ${L.dueDay}, your realm marches with the rest.`}`;
        if (player && player.house) House._chronicle(player.house, world, text, ['coalition', 'realm']);
        return { success: true, text };
    },

    /** Refuse a league's invitation (its members think a little less of your crown). */
    declineRealmLeague(world, player, leagueId) {
        const L = Coalitions._leagueById(world, leagueId);
        const pr = Coalitions._playerRealm(world);
        if (!L || !pr || !L.invite || String(L.invite.kingdomId) !== String(pr.id)) return { success: false, reason: 'There is nothing to refuse.' };
        for (const k of Coalitions._aiMembers(world, L)) Coalitions._bend(k, [pr.id], _num(Coalitions._playerCfg().declineFavour, -3));
        delete L.invite;
        Coalitions._log(L, _day(world), `${pr.name} declines to swear.`);
        return { success: true, text: `${pr.name} will not swear to ${L.name}. Its members note it.` };
    },

    /** Walk the player's crown out of a league: the war it brought ends, the members remember. */
    leaveRealmLeague(world, player, leagueId) {
        const L = Coalitions._leagueById(world, leagueId);
        const pr = Coalitions._playerRealm(world);
        const m = L && pr ? L.members[pr.id] : null;
        if (!m || m.left || !m.player) return { success: false, reason: 'Your crown is not sworn to it.' };
        Coalitions._realmLeave(world, L, m, 'its crown, yours, withdrew', { endWar: true });
        L.resolve = _r1(_num(L.resolve) + _num(Coalitions.config().resolve.memberLost));
        for (const k of Coalitions._aiMembers(world, L)) Coalitions._bend(k, [pr.id], _num(Coalitions._playerCfg().leaveFavour, -15));
        const out = [];
        if (Coalitions._realmMembers(L).length < _num(Coalitions.config().minMembers, 2)) Coalitions._realmEnd(world, L, 'broken', `${pr.name} walked out of it`, out);
        const text = `${pr.name} withdraws from ${L.name}. Its members call it oath-breaking.${L.stage === 'ended' ? ' The league breaks apart.' : ''}`;
        if (player && player.house) House._chronicle(player.house, world, text, ['coalition', 'realm']);
        return { success: true, text, notices: out };
    },

    /**
     * Why the player's crown cannot call a league against `targetId` now (null when it can):
     * { why, pool } — pool the AI realms its envoys would sway.
     */
    callCheck(world, player, targetId) {
        const C = Coalitions.config();
        const RC = _obj(C.realms) || {};
        const P = Coalitions._playerCfg();
        const pr = Coalitions._playerRealm(world);
        const t = world && world.getKingdom ? world.getKingdom(targetId) : null;
        const res = { why: null, pool: [], power: 0 };
        if (C.enabled === false || RC.enabled === false) { res.why = 'Not in this world.'; return res; }
        if (!pr) { res.why = 'You rule no realm to call a league.'; return res; }
        if (!t || !t.isAlive || t === pr || Coalitions._playerHeld(world, player, t)) { res.why = 'Not a crown you can league against.'; return res; }
        if (KingdomAI.unionPartner(pr, world) === t) { res.why = 'Your realms are joined in union.'; return res; }
        const st = Coalitions.realmsState(world);
        const day = _day(world);
        if (Coalitions.leagueAgainst(world, t.id)) { res.why = 'A league already stands against it.'; return res; }
        if (st.active.length >= _num(RC.maxActive, 1)) { res.why = 'The courts are taken up with another league.'; return res; }
        if (day - _num(st.lastEnd, -1e9) < _num(RC.worldGap, 360) * _num(P.callGapShare, 0.5)) { res.why = 'The last league is too fresh in the courts\' minds.'; return res; }
        if (day < _num(st.cooldown[t.id])) { res.why = `None will league against it again before day ${st.cooldown[t.id]}.`; return res; }
        const power = Coalitions.realmPower(world, t);
        res.power = power.score;
        if (power.score < _num(C.formAt, 140) * _num(P.callShare, 0.75)) { res.why = `${t.name} does not tower over the others enough to frighten them (${Math.round(power.score)} of ${Math.round(_num(C.formAt, 140) * _num(P.callShare, 0.75))}).`; return res; }
        const points = Coalitions._realmPoints(world, t);
        res.pool = world.kingdoms.filter(k => k && k.isAlive && k !== t && k !== pr && !Coalitions._playerHeld(world, player, k) && !Coalitions.leagueAgainst(world, k.id) && KingdomAI.unionPartner(k, world) !== t)
            .map(k => Coalitions.assessRealm(world, k, t, power, points))
            .filter(a => a.hostility >= _num(C.joinAt) * _num(P.callJoinShare, 0.7))
            .sort((a, b) => b.hostility - a.hostility);
        if (res.pool.length < Math.max(1, _num(C.minMembers, 2) - 1)) { res.why = `No crown fears ${t.name} enough to answer your call.`; return res; }
        const cost = _num(P.callCost, 250);
        if (_num(player && player.gold) < cost) { res.why = `Your envoys need ${Utils.formatGold(cost)} gold.`; return res; }
        res.cost = cost;
        res.t = t;
        res.pr = pr;
        res.powerObj = power;
        return res;
    },

    /** The player's crown calls a league against an overmighty AI realm, and leads it. → { success, text, league } */
    callRealmLeague(world, player, targetId) {
        const chk = Coalitions.callCheck(world, player, targetId);
        if (chk.why) return { success: false, reason: chk.why };
        const { t, pr, cost } = chk;
        player.gold = _num(player.gold) - cost;
        Ledger.record(player, 'coalitionTerms', -cost);
        // (the envoys' journeys and gifts are spent at the courts they ride to)
        const at = pr.capital || player;
        if (!(at && Economy.payNearest(world, at.q, at.r, cost))) MoneySupply.leak(world, -cost, 'coalitions');
        const C = Coalitions.config();
        const mine = { kingdomId: pr.id, name: pr.name, hostility: Math.max(_num(C.joinAt), 50), fear: 0, envy: 0, grudge: 0, prox: 1 };
        const out = [];
        const pool = [mine, ...chk.pool].slice(0, Math.max(_num(C.minMembers, 2), _num(C.maxMembers, 4)));
        const L = Coalitions._realmForm(world, t, chk.powerObj, pool, out);
        if (!L) return { success: false, reason: 'The league could not be sworn.' };
        const m = L.members[pr.id];
        if (m) { m.player = true; m.caller = true; }
        L.calledBy = 'player';
        for (const k of Coalitions._aiMembers(world, L)) Coalitions._bend(k, [pr.id], _num(Coalitions._playerCfg().joinFavour, 5));
        Coalitions._bend(t, [pr.id], _num(Coalitions._playerCfg().targetFavour, -20));
        const text = `At your call, ${L.name} is sworn against ${Names.realm(t.name)}: ${Object.values(L.members).map(x => x.name).join(', ')}. Their terms: ${Utils.formatGold(L.terms.gold)} gold by day ${L.dueDay}, or war.`;
        if (player.house) House._chronicle(player.house, world, text, ['coalition', 'realm']);
        return { success: true, text, league: L, notices: out };
    },

    /**
     * The leagues against AI realms as the player's crown sees them:
     * { ruled, leagues: [{ id, name, target, stage, dueDay, resolve, members, invited, sworn, terms, log }], callable: [{ kingdomId, name, power, why, pool }] }.
     */
    realmLeaguesView(world, player) {
        const pr = Coalitions._playerRealm(world);
        const st = world && _obj(world.realmLeagues) ? Coalitions.realmsState(world) : null;
        const leagues = (st ? st.active : []).map(L => {
            const m = pr ? L.members[pr.id] : null;
            return {
                id: L.id, name: L.name, target: L.targetName, targetId: L.targetId, leader: L.leaderName, stage: L.stage, dueDay: L.dueDay,
                resolve: Math.round(_num(L.resolve)), terms: L.terms, members: Coalitions._realmMembers(L).map(x => ({ name: x.name, war: !!x.war, player: !!x.player })),
                invited: !!(pr && L.invite && String(L.invite.kingdomId) === String(pr.id)), sworn: !!(m && !m.left), atWar: !!(m && !m.left && m.war), log: (L.log || []).slice(-3),
            };
        });
        const callable = [];
        if (pr) {
            for (const k of (world.kingdoms || []).filter(x => x && x.isAlive && x !== pr && !KingdomAI.isPlayerRuled(x))) {
                const chk = Coalitions.callCheck(world, player, k.id);
                callable.push({ kingdomId: k.id, name: k.name, power: Math.round(chk.power), why: chk.why, pool: chk.pool.map(a => a.name), cost: _num(Coalitions._playerCfg().callCost, 250) });
            }
            callable.sort((a, b) => b.power - a.power);
        }
        return { ruled: pr ? pr.name : null, leagues, callable: callable.slice(0, 4) };
    },

    /**
     * Everything the Threats panel shows: { power, concern, form, realms[],
     * active, history, pressure, cooldownUntil }.
     */
    view(player, world) {
        const st = Coalitions.state(player);
        const power = st.power || { score: 0, parts: {} };
        const realms = Object.values(st.realms || {}).sort((a, b) => b.hostility - a.hostility);
        return {
            power, realms, active: st.active, history: st.history, pressure: st.pressure,
            cooldownUntil: st.cooldownUntil, stats: st.stats,
            clock: Pressure.progress(st, 'coalition', _seed(world)), clockInfo: Pressure.describe(st, 'coalition', _seed(world)), primed: st.primed || null,
            concern: Coalitions.concernThreshold(player), form: Coalitions.formThreshold(player),
            joinAt: Coalitions.config().joinAt, quote: st.active ? Coalitions.concessionQuote(player, world) : null,
        };
    },
};
