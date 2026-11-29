// ============================================
// REALM WARS — kingdoms go to war with the player
// ============================================
// Kingdoms used to fight only each other. Now a kingdom whose hostility toward
// the player runs high (bad reputation plus, for rival Houses, the feud) first
// issues an *ultimatum* — pay tribute within a few days or face war. Ignore it
// and the kingdom declares war, then marches real *war hosts* (world units)
// at the player's properties and colonies. A host that reaches its target
// razes or damages a property, or lays a day-by-day siege to a holding
// (systems/holdingSieges.js), which may end with its capture. The
// player fights hosts in the field (they engage when adjacent, or can be
// attacked), and each host destroyed raises the player's war score. Wars end
// by buying peace, by forcing peace once the score is high enough, through
// exhaustion, or when the enemy kingdom falls; a truce follows.
//
// State lives on player.realmWars and is saved with the player. World units
// are not saved, so each host is also recorded here and re-spawned from that
// record after a load. Randomness flows through Utils only.

import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Difficulty } from '../core/difficulty.js';
import { WorldUnit } from '../world/units.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { CrownBooks } from '../world/crownBooks.js';
import { RealmArms } from '../world/realmArms.js';
import { Kingdom } from '../world/kingdom.js';
import { RealmMuster } from '../world/realmMuster.js';
import { House } from './house.js';
import { NPCLords } from '../world/npcLords.js';
import { Technology } from './technology.js';
import { Holdings } from './holdings.js';
import { HoldingSieges } from './holdingSieges.js';
import { Names } from '../core/names.js';
import { Water } from './water.js';
import { WarStakes } from '../world/warStakes.js';
import { DataLoader } from '../core/dataLoader.js';

/** The fate-of-prisoners tuning this module reads (data/prisonerFates.json): oaths kept or broken, stakes that turn hosts back. */
function _pf(key) {
    const d = DataLoader._gamedata && DataLoader._gamedata.prisonerFates;
    return (d && d[key]) || {};
}

/** 0..1, fixed for a key in this world (no shared dice). */
function _pfRoll(world, key) {
    const seed = (world && world.generationParams && world.generationParams.seed) || 0;
    return ((Utils.hashStr(`${seed}|realmWarsCaptives|${key}`) >>> 0) % 100000) / 100000;
}

const CONFIG = {
    checkCadence: 10,          // days between hostility checks
    hostilityThreshold: 80,    // −reputation + feud at which a kingdom threatens war
    ultimatumDays: 10,
    tributeBase: 300,
    tributePerMilitary: 0.5,
    truceDays: 120,
    hostCadence: 12,           // days between host dispatches per war
    maxHosts: 2,
    minMilitaryToSend: 60,
    hostSpeed: 3,
    scorePerHostDefeated: 30,
    scorePerHoldingLost: -20,
    enforcePeaceScore: 50,
    exhaustionDays: 150,
    peaceBase: 200,
    peacePerMilitary: 0.4,
    peaceScoreDiscount: 10,    // gold off the peace price per point of war score
    reparationsBase: 100,
    reparationsPerMilitary: 0.2,
    musterPerMan: 1,           // gold a host's muster costs its crown per man (paid into the capital)
    chestPerMan: 2,            // gold a host carries per man, out of the treasury (back when it comes home)
    foodPerMan: 1,             // victuals a host carries per man, out of its realm's granaries (back when it comes home)
    hostKeptShare: 0.8,        // of a host home from a strike: rejoin the army...
    hostDeadShare: 0.1,        // ...fell storming or sacking; the rest go home to the realm's towns
    brokenHomeShare: 0.3,      // of a host the player breaks: flee home to the realm's towns (the rest fell)
    peaceReputation: -10,      // standing with a realm once a war with it ends (at least)
    // Old wrongs fade: a realm's grudge against the player eases a point at a
    // time, so a war or a slander from a generation ago is not held forever.
    graceCadence: 30,          // days between easings
    graceStep: 1,              // reputation regained each time, up to 0
};

const dist = (world, a, b) => Hex.wrappingDistance(a.q, a.r, b.q, b.r, world.width);

function findProperty(world, ref) {
    const tile = world.getTile(ref.q, ref.r);
    if (!tile) return { tile: null, prop: null };
    let prop = Array.isArray(tile.playerProperties) ? tile.playerProperties.find(p => p && p.type === ref.type) : null;
    if (!prop && tile.playerProperty && tile.playerProperty.type === ref.type) prop = tile.playerProperty;
    return { tile, prop };
}

export const RealmWars = {

    CONFIG,

    /** A civil war (systems/throne.js) ends with a crown or with exile, not a treaty. */
    CIVIL_WAR_REASON: 'A war for the throne ends with a crown or with exile — see Claims & Crowns.',

    _state(player) {
        if (!player.realmWars) player.realmWars = { wars: {}, ultimatums: {}, truces: {} };
        const s = player.realmWars;
        s.wars = s.wars || {};
        s.ultimatums = s.ultimatums || {};
        s.truces = s.truces || {};
        return s;
    },

    atWarWith(player, kingdomId) {
        return !!(player.realmWars && player.realmWars.wars && player.realmWars.wars[kingdomId]);
    },

    wars(player) {
        return Object.values(RealmWars._state(player).wars);
    },

    ultimatums(player) {
        return Object.values(RealmWars._state(player).ultimatums);
    },

    /** How badly a kingdom wants war with the player (0+). */
    hostility(player, kingdom, day) {
        if (!kingdom || kingdom.id === player.allegiance) return 0;
        const rep = (player.reputation && player.reputation[kingdom.id]) || 0;
        const rival = player.house && player.house.rivals && player.house.rivals[kingdom.id];
        // A lord who remembers wrongs (or kindness) leans that way (world/npcLords.js memory)
        const memory = NPCLords.memoryOpinion(kingdom.lord, day) * NPCLords.memoryConfig().hostilityWeight;
        // ...and the difficulty scales it (core/difficulty.js; 1 on Normal)
        return Math.max(0, -rep + ((rival && rival.feud) || 0) - memory) * Difficulty.mult(player, 'hostility');
    },

    /** Does the cross the player took shield their lands from this crown (a realm of the faith, not the holy war's foe)? */
    churchShields(player, kingdom) {
        const c = player && player.holyWars && player.holyWars.cross;
        return !!(c && kingdom && kingdom.religion && kingdom.religion.faithId === c.faithId && kingdom.id !== c.target);
    },

    /** Everything a war host can march on: properties and colonies. */
    holdings(player, world) {
        const out = [];
        for (const ref of player.properties || []) {
            if (findProperty(world, ref).prop) out.push({ kind: 'property', q: ref.q, r: ref.r, type: ref.type });
        }
        for (const c of player.colonies || []) {
            const t = world.getTile(c.q, c.r);
            if (t && t.settlement && t.settlement.colony) out.push({ kind: 'colony', q: c.q, r: c.r, name: c.name });
        }
        // Towns held in your own name (taken while sworn to no one)
        for (const ref of player.settlements || []) {
            const t = world.getTile(ref.q, ref.r);
            const s = t && t.settlement;
            if (!s || s.kingdom || out.some(o => o.q === ref.q && o.r === ref.r)) continue;
            out.push({ kind: 'colony', q: ref.q, r: ref.r, name: s.name });
        }
        return out;
    },

    /** Tribute demanded; Diplomacy Mastery (allianceCost) talks it down. */
    tribute(kingdom, player = null) {
        const base = CONFIG.tributeBase + (kingdom.military || 0) * CONFIG.tributePerMilitary;
        return Math.round(base * (player ? Technology.getAllianceCostMultiplier(player) : 1));
    },

    peacePrice(player, kingdom) {
        const war = RealmWars._state(player).wars[kingdom.id];
        const score = war ? Math.max(0, war.score) : 0;
        const price = Math.max(100, CONFIG.peaceBase + (kingdom.military || 0) * CONFIG.peacePerMilitary
            - score * CONFIG.peaceScoreDiscount);
        // Diplomacy Mastery (allianceCost) makes treaties cheaper
        return Math.round(price * Technology.getAllianceCostMultiplier(player));
    },

    reparations(kingdom) {
        return Math.round(CONFIG.reparationsBase + (kingdom.military || 0) * CONFIG.reparationsPerMilitary);
    },

    // ── Ultimatums ──────────────────────────────────────────────

    issueUltimatum(player, world, kingdom) {
        const s = RealmWars._state(player);
        const u = {
            kingdomId: kingdom.id,
            name: kingdom.name,
            issuedDay: world.day,
            dueDay: world.day + CONFIG.ultimatumDays,
            tribute: RealmWars.tribute(kingdom, player),
        };
        s.ultimatums[kingdom.id] = u;
        return u;
    },

    payTribute(player, world, kingdomId) {
        const s = RealmWars._state(player);
        const u = s.ultimatums[kingdomId];
        if (!u) return { success: false, reason: 'No such ultimatum.' };
        if ((player.gold || 0) < u.tribute) return { success: false, reason: `Need ${Utils.formatGold(u.tribute)} gold.` };
        player.gold -= u.tribute;
        // (into the demanding crown's chests)
        const k = world.getKingdom ? world.getKingdom(kingdomId) : null;
        if (k) k.treasury = (k.treasury || 0) + u.tribute;
        else MoneySupply.leak(world, -u.tribute, 'crownLosses'); // (a crown gone: the envoy keeps it, abroad)
        delete s.ultimatums[kingdomId];
        s.truces[kingdomId] = world.day + Math.round(CONFIG.truceDays / 2);
        if (player.reputation) player.reputation[kingdomId] = (player.reputation[kingdomId] || 0) + 20;
        NPCLords.rememberRealm(world, kingdomId, 'tribute_paid', { note: `${Utils.formatGold(u.tribute)} gold` });
        House.accrueRivalFeud(player, world, kingdomId, -10);
        return { success: true, cost: u.tribute };
    },

    // ── War ─────────────────────────────────────────────────────

    declareWar(player, world, kingdom, reason) {
        const s = RealmWars._state(player);
        if (s.wars[kingdom.id]) return s.wars[kingdom.id];
        delete s.ultimatums[kingdom.id];
        const war = {
            kingdomId: kingdom.id,
            name: kingdom.name,
            startDay: world.day,
            score: 0,
            hosts: [],
            lastHostDay: world.day - CONFIG.hostCadence + 3, // first host marches within days
            holdingsLost: 0,
            hostsDefeated: 0,
            reason: reason || 'hostility',
        };
        s.wars[kingdom.id] = war;
        if (player.reputation) player.reputation[kingdom.id] = Math.min(player.reputation[kingdom.id] || 0, -60);
        NPCLords.rememberDeed(world, kingdom.lord, 'war_on_us');
        if (player.house) House._chronicle(player.house, world, `${kingdom.name} declares war on ${player.house.name}.`, ['war']);
        if (world.events) world.events.push({ text: `⚔️ ${kingdom.name} has declared war on ${player.name || 'you'}!`, type: 'military', category: 'MILITARY' });
        return war;
    },

    endWar(player, world, kingdomId, how) {
        const s = RealmWars._state(player);
        const war = s.wars[kingdomId];
        if (!war) return null;
        HoldingSieges.onWarEnded(player, world, kingdomId);
        const kingdom = world.getKingdom ? world.getKingdom(kingdomId) : null;
        for (const h of war.hosts) {
            const unit = (world.units || []).find(u => u.id === h.id);
            if (unit) { RealmWars._homeChest(kingdom, unit, h, world); unit.destroyed = true; }
            // (peace: the host marches home under arms — its men are not lost to the realm)
            if (kingdom && kingdom.isAlive !== false) {
                kingdom.military = (kingdom.military || 0) + Math.max(0, Math.round(Number(h.strength) || 0));
                if (h.arms) RealmArms.attach(kingdom, { stock: h.arms }, 1);
            } else RealmMuster.release(kingdom, world, Math.max(0, Math.round(Number(h.strength) || 0)), { q: h.q, r: h.r });
        }
        war.hosts = [];
        delete s.wars[kingdomId];
        RealmWars.bookHosts(player, world);
        s.truces[kingdomId] = world.day + CONFIG.truceDays;
        if (player.reputation) player.reputation[kingdomId] = Math.max(player.reputation[kingdomId] || 0, CONFIG.peaceReputation);
        House.accrueRivalFeud(player, world, kingdomId, -30);
        if (how === 'bought') NPCLords.rememberRealm(world, kingdomId, 'peace_bought');
        else if (how === 'victory') NPCLords.rememberRealm(world, kingdomId, 'humbled');
        const label = { bought: 'peace was bought', victory: 'peace was won on the field', exhaustion: 'both sides were exhausted', fallen: 'the kingdom fell' }[how] || how;
        if (player.house) House._chronicle(player.house, world, `The war with ${war.name} ends: ${label}.`, ['war', 'peace']);
        return { war, how };
    },

    /** Pay the enemy to end the war. */
    sueForPeace(player, world, kingdomId) {
        const war = RealmWars._state(player).wars[kingdomId];
        const kingdom = world.getKingdom ? world.getKingdom(kingdomId) : null;
        if (!war || !kingdom) return { success: false, reason: 'No such war.' };
        if (war.civilWar) return { success: false, reason: RealmWars.CIVIL_WAR_REASON };
        const cost = RealmWars.peacePrice(player, kingdom);
        if ((player.gold || 0) < cost) return { success: false, reason: `Need ${Utils.formatGold(cost)} gold.` };
        player.gold -= cost;
        kingdom.treasury = (kingdom.treasury || 0) + cost; // (the price of peace, into its chests)
        RealmWars.endWar(player, world, kingdomId, 'bought');
        return { success: true, cost };
    },

    /** Force peace and reparations once the war has gone your way. */
    demandPeace(player, world, kingdomId) {
        const war = RealmWars._state(player).wars[kingdomId];
        const kingdom = world.getKingdom ? world.getKingdom(kingdomId) : null;
        if (!war || !kingdom) return { success: false, reason: 'No such war.' };
        if (war.civilWar) return { success: false, reason: RealmWars.CIVIL_WAR_REASON };
        if (war.score < CONFIG.enforcePeaceScore) {
            return { success: false, reason: `Need a war score of ${CONFIG.enforcePeaceScore} (now ${war.score}). Defeat their war hosts.` };
        }
        // Reparations out of the beaten crown's chests, the rest levied on its towns
        // (as much as they hold: no coin from nowhere)
        const gold = RealmWars._exact(kingdom, world, RealmWars.reparations(kingdom));
        player.gold = (player.gold || 0) + gold;
        RealmWars.endWar(player, world, kingdomId, 'victory');
        House.recordPlayerDeed(player, world, 'battleWon', {
            scale: 3, reason: `victory over ${Names.realm(kingdom.name)}`,
            chronicle: `${kingdom.name} sues for peace and pays ${gold} gold in reparations.`, tags: ['war', 'victory'],
        });
        return { success: true, gold };
    },

    /**
     * Draw `amount` from a crown: its treasury first, then its towns' purses
     * (none emptied: Economy.drawTowns' share cap). → what was raised.
     */
    _exact(kingdom, world, amount) {
        const want = Math.max(0, Math.round(Number(amount) || 0));
        if (!kingdom || !(want > 0)) return 0;
        const fromChest = Math.min(want, Math.max(0, Math.floor(kingdom.treasury || 0)));
        kingdom.treasury = (kingdom.treasury || 0) - fromChest;
        let got = fromChest;
        if (got < want) {
            const towns = Economy.realmTowns(kingdom, world).map(t => ({ settlement: t.settlement, weight: Math.max(1, t.settlement.population || 0) }));
            const paid = Economy.drawTowns(towns, want - got, 0.5).paid;
            got += Math.floor(paid);
            // (the odd coppers levied stay in the crown's chests)
            if (paid - Math.floor(paid) > 0) kingdom.treasury = Math.round(((kingdom.treasury || 0) + paid - Math.floor(paid)) * 100) / 100;
        }
        return got;
    },

    /**
     * A host's war chest goes home with it (marched home, struck and returned,
     * the war over, beaten and its survivors fled): what is left in the unit's
     * bags back into its crown's treasury. → the coin returned.
     */
    _homeChest(kingdom, unit, rec = null, world = null) {
        const inv = unit && unit.inventory;
        const coin = inv ? Math.max(0, Number(inv.gold) || 0) : 0;
        if (rec) rec.chest = 0;
        // (with `world`: the victuals it carried back into the granaries it was fed from)
        const food = inv ? Math.max(0, Math.floor(Number(inv.food) || 0)) : 0;
        if (world && food > 0) {
            const towns = RealmMuster.towns(kingdom, world);
            const near = towns.length ? towns : [RealmMuster.nearestTown(world, unit.q, unit.r)];
            if (RealmMuster.restock(near, food) > 0) { inv.food = 0; if (rec) rec.food = 0; }
        }
        // (a fallen crown's host: the bags stay on the unit, paid into the nearest town when it leaves the map)
        if (!kingdom || kingdom.isAlive === false) return 0;
        if (inv) inv.gold = 0;
        if (coin > 0) kingdom.treasury = Math.round(((kingdom.treasury || 0) + coin) * 100) / 100;
        return coin;
    },

    // ── War hosts ───────────────────────────────────────────────

    _spawnUnit(world, kingdom, rec) {
        const unit = new WorldUnit('war_host', rec.q, rec.r, rec.targetQ, rec.targetR);
        unit.id = rec.id;
        unit.icon = '🚩';
        unit.name = rec.name;
        unit.speed = CONFIG.hostSpeed;
        // (its men fight as they are armed: world/realmArms.js — rec.armed, set when it marched)
        unit.strength = Math.max(1, Math.round(rec.strength * (Number.isFinite(rec.armed) ? rec.armed : 1)));
        unit.population = rec.strength * 2;
        unit.kingdomId = kingdom.id;
        unit.objectiveQ = rec.targetQ;
        unit.objectiveR = rec.targetR;
        unit.maxAge = 100000;
        // (its war chest, drawn from the treasury when it marched: rec.chest)
        // (its victuals, drawn from its realm's granaries when it marched: rec.food)
        unit.inventory = { gold: Math.max(0, Math.floor(Number(rec.chest) || 0)), food: Math.max(0, Math.floor(Number(rec.food) || 0)) };
        if (rec.besieging) unit.besieging = rec.besieging;
        // (men sworn to the player never to bear arms against them, marching anyway: player/prisonerFates.js)
        if (rec.oathBreakers > 0) unit.oathBreakers = rec.oathBreakers;
        world.units.push(unit);
        return unit;
    },

    _dispatchHost(player, world, kingdom, war) {
        const targets = RealmWars.holdings(player, world);
        if (!targets.length || !world.getAllSettlements) return null;
        // A realm whose blinded army came home has no heart to send another (world/warStakes.js)
        if (WarStakes.dismay(kingdom, world.day) > 0) return null;
        const bases = world.getAllSettlements().filter(s => s.kingdom === kingdom.id);
        if (!bases.length) return null;
        // March on the holding closest to any of the kingdom's settlements.
        let best = null;
        for (const t of targets) {
            for (const b of bases) {
                const d = dist(world, t, b);
                if (!best || d < best.d) best = { d, t, b };
            }
        }
        // The player's stakes on the road to the target: the crown may not march at all (player/prisonerFates.js)
        const I = _pf('impale');
        const dread = WarStakes.dreadAt(world, best.t.q, best.t.r, Number(I.deterRadius) || 6);
        if (dread > 0 && _pfRoll(world, `stay|${kingdom.id}|${world.day}`) < (Number(I.stayHome) || 0.6) * dread) {
            war.lastHostDay = world.day;
            war.deterred = (war.deterred || 0) + 1;
            return null;
        }
        // Men sworn to the player: an honourable crown keeps them home, another marches them anyway
        const O = _pf('oath');
        const bound = WarStakes.oathBound(kingdom, world.day);
        let oathBreakers = 0;
        let available = kingdom.military || 0;
        if (bound > 0) {
            const honour = Number(kingdom.lord && kingdom.lord.honor) || 5;
            const keep = Math.min(Number(O.keepMax) || 0.95, (Number(O.keepBase) || 0.35) + honour * (Number(O.keepPerHonour) || 0.06));
            if (_pfRoll(world, `oath|${kingdom.id}|${world.day}`) < keep) available = Math.max(0, available - Math.round(bound / 2));
            else oathBreakers = bound;
            if (available < CONFIG.minMilitaryToSend) { war.lastHostDay = world.day; return null; }
        }
        const strength = Utils.clamp(Math.round(20 + available * 0.04), 25, 180);
        // A host marches on its crown's coin: its muster (paid to the captains and the
        // sutlers in the capital) and its war chest (carried, the spoils of beating it).
        // A crown that cannot pay the muster sends none
        const muster = Math.round(strength * CONFIG.musterPerMan);
        if ((kingdom.treasury || 0) < muster) return null;
        // (no capital purse to spend it in: the muster costs nothing, the coin stays in the chests)
        if (CrownBooks.spendAtCapital(world, kingdom, muster) > 0) {
            kingdom.treasury -= muster;
            CrownBooks.note(kingdom, 'army', muster);
        }
        const chest = Math.min(Math.max(0, Math.floor(kingdom.treasury || 0)), Math.round(strength * CONFIG.chestPerMan));
        kingdom.treasury -= chest;
        kingdom.military = Math.max(0, (kingdom.military || 0) - strength);
        // The host takes its share of the realm's armoury (and quivers) with it
        const arms = RealmArms.detach(kingdom, strength);
        // ...and its victuals out of the realm's granaries, each keeping half its stock (world/realmMuster.js)
        const food = RealmMuster.victual(kingdom, world, Math.round(strength * CONFIG.foodPerMan));
        const rec = {
            id: `wh_${kingdom.id}_${world.day}_${war.hosts.length}`,
            name: `${kingdom.name} War Host`,
            q: best.b.q, r: best.b.r,
            targetQ: best.t.q, targetR: best.t.r,
            target: best.t,
            strength,
            arms: arms ? arms.stock : null,
            armed: arms ? arms.armed : 1,
            chest,
            food,
            // (oath-breakers in its ranks, found out when the player meets it: player/prisonerFates.js)
            ...(oathBreakers > 0 ? { oathBreakers: Math.min(oathBreakers, Math.round(strength * 2 * (Number(O.breakShare) || 0.5))) } : {}),
        };
        war.hosts.push(rec);
        war.lastHostDay = world.day;
        RealmWars._spawnUnit(world, kingdom, rec);
        RealmWars.bookHosts(player, world);
        return rec;
    },

    /**
     * The men out in the realms' war hosts (marching, or camped before a
     * holding: systems/holdingSieges.js keeps rec.strength) are booked away
     * from their realm's army (world/kingdom.js menAway), so its recruiters
     * fill the ranks only to the cap less them: a host is drawn from the
     * realm's army, not raised on top of it. Read live each day, so the
     * fallen are never counted back. Draws no RNG.
     */
    bookHosts(player, world) {
        const s = player && player.realmWars;
        const totals = {};
        for (const war of Object.values((s && s.wars) || {})) {
            for (const h of war.hosts || []) totals[war.kingdomId] = (totals[war.kingdomId] || 0) + Math.max(0, Number(h.strength) || 0);
        }
        Kingdom.bookHosts(world, 'warHosts', totals, world.day || 0);
    },

    /** Called by PlayerMilitary.attackUnit when the player destroys a host. */
    onHostDefeated(player, world, unit) {
        const war = player.realmWars && player.realmWars.wars && player.realmWars.wars[unit.kingdomId];
        if (!war) return null;
        const before = war.hosts.length;
        const rec = war.hosts.find(h => h.id === unit.id);
        war.hosts = war.hosts.filter(h => h.id !== unit.id);
        if (war.hosts.length === before) return null;
        // (broken, not all slain: brokenHomeShare of its men flee home to the realm's towns)
        const men = Math.max(0, Math.round(Number(rec && rec.strength) || 0));
        RealmMuster.release(world.getKingdom ? world.getKingdom(unit.kingdomId) : null, world, Math.round(men * CONFIG.brokenHomeShare), { q: unit.q, r: unit.r });
        war.score += CONFIG.scorePerHostDefeated;
        war.hostsDefeated++;
        House.recordPlayerDeed(player, world, 'battleWon', { reason: `broke the ${unit.name}` });
        // A host broken before a besieged holding relieves it
        if (unit.besieging) HoldingSieges.onHostDefeated(player, world, { besieging: unit.besieging });
        // (what the victor did not take of its chest goes home with the survivors)
        RealmWars._homeChest(world.getKingdom ? world.getKingdom(unit.kingdomId) : null, unit);
        return war;
    },

    _strike(player, world, kingdom, war, rec, unit) {
        const t = rec.target;
        let text = null;
        let lost = false;
        if (t.kind === 'property') {
            const { tile, prop } = findProperty(world, t);
            if (prop) {
                if ((prop.level || 1) > 1) {
                    prop.level -= 1;
                    prop.storage = 0;
                    prop.sabotagedDays = Math.max(prop.sabotagedDays || 0, 20);
                    text = `${rec.name} sacks your ${t.type} at (${t.q}, ${t.r}): it falls to level ${prop.level} and stops producing for 20 days.`;
                    lost = true;
                } else {
                    if (Array.isArray(tile.playerProperties)) tile.playerProperties = tile.playerProperties.filter(p => p !== prop);
                    if (tile.playerProperty === prop) tile.playerProperty = (tile.playerProperties && tile.playerProperties[0]) || null;
                    player.properties = (player.properties || []).filter(r => !(r.q === t.q && r.r === t.r && r.type === t.type));
                    text = `${rec.name} burns your ${t.type} at (${t.q}, ${t.r}) to the ground.`;
                    lost = true;
                }
            }
        } else if (t.kind === 'colony') {
            const tile = world.getTile(t.q, t.r);
            const settlement = tile && tile.settlement;
            const colony = settlement && settlement.colony;
            if (colony) {
                // Stationed troops, militia and walls (systems/holdings.js) hold the gates
                const defense = Holdings.defenseRating(settlement) * Utils.randFloat(0.8, 1.4);
                if (rec.strength > defense) {
                    RealmWars._captureHolding(player, world, kingdom, null, t);
                    text = `${rec.name} storms your colony ${settlement.name}. It now belongs to ${Names.realm(kingdom.name)}.`;
                    lost = true;
                } else {
                    colony.loyalty = Math.max(0, (colony.loyalty || 0) - 10);
                    const fallen = Holdings.onSiegeRepelled(settlement);
                    text = `${rec.name} besieges ${settlement.name}, but the garrison holds (−10 loyalty${fallen ? `, ${fallen} stationed troops lost` : ''}).`;
                    war.score += 10;
                }
            }
        }
        // The host goes home either way (with what is left of its chest).
        RealmWars._homeChest(kingdom, unit, rec, world);
        unit.destroyed = true;
        war.hosts = war.hosts.filter(h => h.id !== rec.id);
        // Most rejoin the army, some fell at the walls, the rest go home to the realm's towns
        const men = Math.max(0, Math.round(rec.strength || 0));
        const kept = Math.round(men * CONFIG.hostKeptShare);
        const dead = Math.min(men - kept, Math.round(men * CONFIG.hostDeadShare));
        kingdom.military = (kingdom.military || 0) + kept;
        RealmMuster.release(kingdom, world, men - kept - dead, { q: unit.q, r: unit.r });
        // ...and the survivors' arms back into the armoury
        RealmArms.attach(kingdom, { stock: rec.arms }, CONFIG.hostKeptShare);
        if (lost) {
            war.score += CONFIG.scorePerHoldingLost;
            war.holdingsLost++;
        }
        if (text && player.house) House._chronicle(player.house, world, text, ['war']);
        return text;
    },

    /**
     * A holding taken by the enemy: it joins the realm and leaves the player's
     * colonies and towns (Holdings sees it lost on its next tick). With a war
     * record, the loss counts against the war score.
     */
    _captureHolding(player, world, kingdom, war, t) {
        const tile = world.getTile(t.q, t.r);
        const settlement = tile && tile.settlement;
        if (!settlement) return false;
        settlement.kingdom = kingdom.id;
        tile.kingdom = kingdom.id;
        if (settlement.colony) settlement.colony.isPlayerColony = false;
        if (kingdom.territory && !kingdom.territory.some(p => p.q === tile.q && p.r === tile.r)) kingdom.territory.push({ q: tile.q, r: tile.r });
        kingdom.population = (kingdom.population || 0) + (settlement.population || 0);
        player.colonies = (player.colonies || []).filter(c => !(c.q === t.q && c.r === t.r));
        if (Array.isArray(player.settlements)) player.settlements = player.settlements.filter(c => !(c.q === t.q && c.r === t.r));
        if (war) {
            war.score += CONFIG.scorePerHoldingLost;
            war.holdingsLost++;
        }
        return true;
    },

    _tickWar(player, world, kingdom, war, out) {
        // Keep host records in sync with their units, re-spawning after a load.
        for (const rec of war.hosts.slice()) {
            let unit = world.units.find(u => u.id === rec.id);
            if (!unit) unit = RealmWars._spawnUnit(world, kingdom, rec);
            if (unit.destroyed) continue; // defeated today; onHostDefeated already ran
            if (rec.besieging) continue;  // camped before a holding (systems/holdingSieges.js)
            // (a host slow on a climb is not stuck: WorldUnit.marchToward carries its day into the hex)
            rec.stuckDays = (unit.q === rec.q && unit.r === rec.r && !(unit._marchCarry > 0)) ? (rec.stuckDays || 0) + 1 : 0;
            rec.q = unit.q; rec.r = unit.r;
            // Dry country on the march: the host thirsts and thins (systems/water.js)
            Water.armyUnitDay(world, unit, rec);
            rec.chest = unit.inventory ? Math.max(0, Math.floor(Number(unit.inventory.gold) || 0)) : 0;
            rec.food = unit.inventory ? Math.max(0, Math.floor(Number(unit.inventory.food) || 0)) : 0;
            // The player's stakes along the road: the host may turn back (player/prisonerFates.js)
            const I = _pf('impale');
            const dread = WarStakes.dreadAt(world, unit.q, unit.r, Number(I.deterRadius) || 6);
            if (dread > 0 && _pfRoll(world, `turn|${rec.id}|${world.day}`) < (Number(I.turnBack) || 0.35) * dread) {
                RealmWars._homeChest(kingdom, unit, rec, world);
                unit.destroyed = true;
                war.hosts = war.hosts.filter(h => h.id !== rec.id);
                kingdom.military = (kingdom.military || 0) + rec.strength;
                RealmArms.attach(kingdom, { stock: rec.arms }, 1);
                war.deterred = (war.deterred || 0) + 1;
                out.struck.push({ kingdomId: kingdom.id, text: `${rec.name} came upon the stakes along your road, and turned back.` });
                continue;
            }
            if (rec.stuckDays >= 8) {
                // No way through — the host gives up and marches home.
                RealmWars._homeChest(kingdom, unit, rec, world);
                unit.destroyed = true;
                war.hosts = war.hosts.filter(h => h.id !== rec.id);
                kingdom.military = (kingdom.military || 0) + rec.strength;
                RealmArms.attach(kingdom, { stock: rec.arms }, 1);
                continue;
            }
            if (unit.q === rec.targetQ && unit.r === rec.targetR) {
                // A holding is besieged day by day; a property is struck at once
                const siege = rec.target.kind === 'colony' ? HoldingSieges.begin(player, world, kingdom, war, rec, unit) : null;
                if (siege) {
                    out.struck.push({ kingdomId: kingdom.id, text: siege.text, siege: true });
                    continue;
                }
                const text = RealmWars._strike(player, world, kingdom, war, rec, unit);
                if (text) out.struck.push({ kingdomId: kingdom.id, text });
            }
        }
        if (war.hosts.length < CONFIG.maxHosts
            && world.day - war.lastHostDay >= CONFIG.hostCadence
            && (kingdom.military || 0) >= CONFIG.minMilitaryToSend) {
            const rec = RealmWars._dispatchHost(player, world, kingdom, war);
            if (rec) out.marching.push({ kingdomId: kingdom.id, host: rec });
        }
        if (!war.civilWar && !war.hosts.length && world.day - war.startDay >= CONFIG.exhaustionDays) {
            out.ended.push(RealmWars.endWar(player, world, kingdom.id, 'exhaustion'));
        }
    },

    /** Every realm not at war with or threatening the player forgets a little of its grudge. */
    easeGrudges(player, world) {
        const rep = player.reputation;
        if (!rep) return;
        const s = RealmWars._state(player);
        for (const k of world.kingdoms || []) {
            if (!k || !k.isAlive || s.wars[k.id] || s.ultimatums[k.id]) continue;
            const v = rep[k.id];
            if (Number.isFinite(v) && v < 0) rep[k.id] = Math.min(0, v + CONFIG.graceStep);
        }
    },

    /**
     * Advance wars and ultimatums one day. Call after world.advanceDay (units
     * have moved) from the end-of-day sequence.
     * @returns {{ ultimatums: object[], declared: object[], marching: object[], struck: object[], ended: object[] }}
     */
    processDaily(player, world) {
        const out = { ultimatums: [], declared: [], marching: [], struck: [], ended: [] };
        if (!player || !world || !world.kingdoms) return out;
        const s = RealmWars._state(player);
        const day = world.day || 0;
        if (!world.units) world.units = [];

        for (const war of Object.values(s.wars)) {
            const kingdom = world.kingdoms.find(k => k.id === war.kingdomId);
            if (!kingdom || !kingdom.isAlive) { out.ended.push(RealmWars.endWar(player, world, war.kingdomId, 'fallen')); continue; }
            RealmWars._tickWar(player, world, kingdom, war, out);
        }
        RealmWars.bookHosts(player, world);

        for (const u of Object.values(s.ultimatums)) {
            const kingdom = world.kingdoms.find(k => k.id === u.kingdomId);
            if (!kingdom || !kingdom.isAlive || kingdom.id === player.allegiance) { delete s.ultimatums[u.kingdomId]; continue; }
            if (day >= u.dueDay) out.declared.push(RealmWars.declareWar(player, world, kingdom, 'ultimatum ignored'));
        }

        if (day > 0 && day % CONFIG.graceCadence === 0) RealmWars.easeGrudges(player, world);

        if (day > 0 && day % CONFIG.checkCadence === 0 && RealmWars.holdings(player, world).length) {
            for (const k of world.kingdoms) {
                if (!k.isAlive || k.id === player.allegiance) continue;
                if (s.wars[k.id] || s.ultimatums[k.id]) continue;
                if ((s.truces[k.id] || 0) > day) continue;
                // Under the cross: the crowns of the faith keep a crusader's lands (systems/holyWars.js player.holyWars.cross)
                if (RealmWars.churchShields(player, k)) continue;
                const h = RealmWars.hostility(player, k, day);
                if (h < CONFIG.hostilityThreshold) continue;
                if (Utils.random() < (h - 60) / 200) {
                    out.ultimatums.push(RealmWars.issueUltimatum(player, world, k));
                    break; // one new threat at a time
                }
            }
        }
        return out;
    },
};
