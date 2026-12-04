// ============================================
// END DAY � onPlayerArrived, endDay turn processing
// ============================================

import { Camera, Renderer, Player, World, SaveLoad, Terrain, Banking, MarketDynamics, Taxation, Characters, Minimap, UI, Quests, Achievements, Technology, Relationships, Ships, Titles, Councils, InnerMap, InnerMapRenderer, InnerMapCharacters, InnerMapCombat, LightSystem, ModStore, audioManager, DataLoader, Hex, Utils, PlayerActions, PlayerEconomy, PlayerMilitary, ActionMenu, Housing, House, Schemes, Petitions, RealmWars, Throne, Espionage, Gossip, Tavern, Economy, TiledExport, CustomObjects, CustomBuildings, Hotbar, NpcDialog, WorldEvents, WEATHER_TYPES, LegendaryArtifacts, Cartography } from './_gameImports.js';
import { DayClock } from './dayClock.js';
import { DayTurn } from './dayTurn.js';
import { Infrastructure } from '../../systems/infrastructure.js';
import { PlayerWorks } from '../../player/playerWorks.js';
import { TradeLines } from '../../player/tradeLines.js';
import { Thirst } from '../../player/thirst.js';
import { Water } from '../../systems/water.js';
import { BackRooms } from '../../systems/backRooms.js';
import { PitFights } from '../../systems/pitFights.js';
import { Contests } from '../../systems/contests.js';
import { Minstrelry } from '../../systems/minstrelry.js';
import { Afterlife } from '../../player/afterlife.js';
import { DawnBirth } from '../../player/dawnBirth.js';
import { Barter } from '../../world/barter.js';
import { Parentage } from '../../player/parentage.js';
import { StandingOrders } from '../../player/standingOrders.js';
import { Languages } from '../../systems/languages.js';
import { Commissions } from '../../systems/commissions.js';
import { CraftWorks } from '../../player/craftWorks.js';
import { Traits } from '../../systems/traits.js';
import { Hospitality } from '../../systems/hospitality.js';
import { RiverDrift } from '../../systems/riverDrift.js';
import { GroundGoods } from '../../systems/groundGoods.js';
import { InnerMapGroundGoods } from '../innerMapGroundGoods.js';
import { RiverFlotsam } from '../../systems/riverFlotsam.js';
import { RiverNets } from '../../systems/riverNets.js';
import { FishTraps } from '../../systems/fishTraps.js';
import { Ecology } from '../../world/ecology.js';
import { RiverLife } from '../../systems/riverLife.js';
import { Ports } from '../../systems/ports.js';
import { OceanCurrents } from '../../world/oceanCurrents.js';
import { Crops } from '../../systems/crops.js';
import { AnimalCompanions } from '../../systems/animalCompanions.js';
import { PetLife } from '../../systems/petLife.js';
import { Armourer } from '../../systems/armourer.js';
import { Childhood } from '../../systems/childhood.js';
import { Delves } from '../../systems/delves.js';
import { Ailments } from '../../systems/ailments.js';
import { ShipOfficers } from '../../systems/shipOfficers.js';
import { TownProps } from '../../world/townProps.js';
import { Underworld } from '../../systems/underworld.js';
import { Gangs } from '../../systems/gangs.js';
import { Holdings } from '../../systems/holdings.js';
import { Stewards } from '../../systems/stewards.js';
import { Rivals } from '../../systems/rivals.js';
import { Nemesis } from '../../systems/nemesis.js';
import { BloodFeuds } from '../../systems/bloodFeuds.js';
import { Fratricide } from '../../systems/fratricide.js';
import { CadaverSynod } from '../../systems/cadaverSynod.js';
import { Damnatio } from '../../systems/damnatio.js';
import { Bonds } from '../../systems/bonds.js';
import { Wanted } from '../../systems/wanted.js';
import { Trials } from '../../player/trials.js';
import { Ordeals } from '../../player/ordeals.js';
import { Begging } from '../../player/begging.js';
import { ProfaneCrimes } from '../../systems/profaneCrimes.js';
import { KinCrimes } from '../../systems/kinCrimes.js';
import { HouseQuests } from '../../systems/houseQuests.js';
import { Upbringing } from '../../systems/upbringing.js';
import { HeirAgency } from '../../systems/heirAgency.js';
import { Betrothals, CrownMatches } from '../../systems/betrothals.js';
import { RealmUnions } from '../../systems/realmUnions.js';
import { Raising } from '../../systems/raising.js';
import { HeirPaths } from '../../systems/heirPaths.js';
import { Regency } from '../../systems/regency.js';
import { Abdication } from '../../systems/abdication.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { TownMemory } from '../../systems/townMemory.js';
import { TownCrimes } from '../../systems/townCrimes.js';
import { TownEras } from '../../world/townEras.js';
import { Literacy } from '../../systems/literacy.js';
import { NpcMemory } from '../../systems/npcMemory.js';
import { Vanishings } from '../../systems/vanishings.js';
import { PeopleCrimes } from '../../systems/peopleCrimes.js';
import { Lots } from '../../systems/lots.js';
import { HeldProperties } from '../../player/heldProperties.js';
import { Bequests } from '../../systems/bequests.js';
import { Graveyards } from '../../systems/graveyards.js';
import { NpcTheft } from '../../systems/npcTheft.js';
import { Brawls } from '../../systems/brawls.js';
import { IllnessPlayer } from '../../systems/illnessPlayer.js';
import { InnerMapSickness } from '../innerMapSickness.js';
import { Livestock } from '../../systems/livestock.js';
import { Husbandry } from '../../systems/husbandry.js';
import { Sagas } from '../../systems/sagas.js';
import { Whispers } from '../../systems/whispers.js';
import { NpcChatImpact } from '../../systems/npcChatImpact.js';
import { Hearsay } from '../../systems/hearsay.js';
import { Devotion } from '../../systems/devotion.js';
import { DynastyTree } from '../../systems/dynastyTree.js';
import { Heirlooms } from '../../systems/heirlooms.js';
import { Household } from '../../player/household.js';
import { SoulPact } from '../../systems/soulPact.js';
import { CourtLetters } from '../../systems/courtLetters.js';
import { Couriers } from '../../systems/couriers.js';
import { Mail } from '../../systems/mail.js';
import { CourierRiders } from '../../systems/courierRiders.js';
import { RivalHouses } from '../../systems/rivalHouses.js';
import { CadetBranches } from '../../systems/cadetBranches.js';
import { PlayerSchemes } from '../../systems/playerSchemes.js';
import { PanelRefresh } from '../panelRefresh.js';
import { Fame } from '../../systems/fame.js';
import { Demands } from '../../systems/demands.js';
import { Sieges } from '../../systems/sieges.js';
import { Atrocities } from '../../systems/atrocities.js';
import { PrisonerFates } from '../../player/prisonerFates.js';
import { Maiming } from '../../systems/maiming.js';
import { Executions } from '../../systems/executions.js';
import { Gibbets } from '../../systems/gibbets.js';
import { PenalLabour } from '../../systems/penalLabour.js';
import { NavyHands } from '../../systems/navyHands.js';
import { Flaying } from '../../systems/flaying.js';
import { Immurement } from '../../systems/immurement.js';
import { Decimation } from '../../player/decimation.js';
import { HolyWars } from '../../systems/holyWars.js';
import { Inquisition } from '../../systems/inquisition.js';
import { Interrogation } from '../../systems/interrogation.js';
import { HoldingSieges } from '../../systems/holdingSieges.js';
import { Discovery } from '../../systems/discovery.js';
import { MerchantHouses } from '../../systems/merchantHouses.js';
import { Kingship } from '../../systems/kingship.js';
import { Chatter } from '../../systems/chatter.js';
import { Heralds } from '../../systems/heralds.js';
import { Annals } from '../../systems/annals.js';
import { LlmProse } from '../../systems/llmProse.js';
import { Patronage } from '../../systems/patronage.js';
import { OutlawLairs } from '../../systems/outlawLairs.js';
import { MerchantCaravans } from '../../systems/merchantCaravans.js';
import { RoadTraffic } from '../../systems/roadTraffic.js';
import { Finance } from '../../systems/finance.js';
import { Fiscal } from '../../systems/fiscal.js';
import { MarketFairs } from '../../systems/marketFairs.js';
import { MerchantPrince } from '../../systems/merchantPrince.js';
import { Labour } from '../../systems/labour.js';
import { Guilds } from '../../systems/guilds.js';
import { PriceKnowledge } from '../../systems/priceKnowledge.js';
import { PriceNews } from '../../systems/priceNews.js';
import { Concessions } from '../../systems/concessions.js';
import { Mineworks } from '../../systems/mineworks.js';
import { LandMarket } from '../../systems/landMarket.js';
import { PuttingOut } from '../../systems/puttingOut.js';
import { Harvests } from '../../world/harvests.js';
import { TradePolicy } from '../../systems/tradePolicy.js';
import { Coalitions } from '../../systems/coalitions.js';
import { RivalAgents } from '../../systems/rivalAgents.js';
import { EconomyChronicle } from '../../systems/economyChronicle.js';
import { Victory } from '../../systems/victory.js';
import { Ledger } from '../../systems/ledger.js';
import { Underwriting } from '../../systems/underwriting.js';
import { Bills } from '../../systems/bills.js';
import { Bourse } from '../../systems/bourse.js';
import { PublicWorks } from '../../systems/publicWorks.js';
import { GreatWorks } from '../../systems/greatWorks.js';
import { Mints } from '../../systems/mints.js';
import { Engrossing } from '../../systems/engrossing.js';
import { LawCouncil } from '../../systems/lawCouncil.js';
import { NamedLegacy } from '../../systems/namedLegacy.js';
import { FirstSteps } from '../../systems/firstSteps.js';
import { Reckoning } from '../../systems/reckoning.js';
import { Crises } from '../../systems/crises.js';
import { HighCrowns } from '../../systems/highCrowns.js';
import { CrownSuccession } from '../../systems/crownSuccession.js';
import { LastCrisis } from '../../systems/lastCrisis.js';
import { RealmDecline } from '../../systems/realmDecline.js';
import { PeasantRevolts } from '../../systems/peasantRevolts.js';
import { Harrying } from '../../systems/harrying.js';
import { Plague } from '../../systems/plague.js';
import { Climate } from '../../world/climate.js';
import { Calamities } from '../../world/calamities.js';
import { RealmTimeline } from '../../systems/realmTimeline.js';
import { onVoyageDay } from '../actionMenu/voyage.js';
import { onPassageDay } from '../actionMenu/passage.js';
import { Passage } from '../../systems/passage.js';
import { SeaInterception } from '../../systems/seaInterception.js';
import { showMorningBrief, updateCounselBadge } from '../actionMenu/counsel.js';
import { showDayBanner } from '../dayBanner.js';
import { settleScene } from '../actionMenu/choiceScenes.js';
import { Pirates } from '../../systems/pirates.js';
import { Landings } from '../../systems/landings.js';
import { MapTheft } from '../../systems/mapTheft.js';
import { NightStreets } from '../../systems/nightStreets.js';
import { checkMapAccusation } from '../actionMenu/treasureScenes.js';
import { MetaLegacy } from '../../systems/metaLegacy.js';
import { settleIronmanDeath } from './ironman.js';
import { fadeOut, fadeIn } from '../dayFade.js';
import { voice } from '../barterVoice.js';
import { Religion } from '../../systems/religion.js';

// The prose pen handed to the systems with a prose seam (systems/llmProse.js), on the first day
let _proseWired = false;

/**
 * A system's day notices, told without flooding and without losing any: the first
 * `cap` as cards; the rest written straight to the Activity Log (ui.notificationLog,
 * kept in the save) and one roll-up card "…and K more" pointing there.
 */
export function _tellNotices(ui, notices, cap = 3) {
    const list = (notices || []).filter(n => n && (n.title || n.text));
    if (!ui || !list.length) return 0;
    const head = (n) => (n.icon ? `${n.icon} ${n.title || ''}` : (n.title || '📜 News'));
    for (const n of list.slice(0, cap)) ui.showNotification(head(n), n.text || '', n.type || 'info');
    const rest = list.slice(cap);
    if (!rest.length) return list.length;
    const game = ui.game || null;
    for (const n of rest) {
        const title = voice(game, head(n));
        const text = voice(game, n.text || '');
        if (typeof ui._logNotification === 'function') ui._logNotification(title, text, n.type || 'info');
        else if (Array.isArray(ui.notificationLog)) ui.notificationLog.push({ title, message: text, type: n.type || 'info' });
    }
    const rank = { error: 3, warning: 2 };
    const worst = rest.reduce((w, n) => ((rank[n.type] || 1) > (rank[w] || 1) ? n.type : w), 'info');
    const what = [...new Set(rest.map(n => n.title).filter(Boolean))].slice(0, 3).join(', ');
    ui.showNotification('📜 More News', `…and ${rest.length} more${what ? ` (${what})` : ''}: see the Activity Log.`, worst);
    return list.length;
}

/**
 * Something left unpaid, told the first day and then once a week while it stays
 * unpaid (not every day). `items`: [{ key, ...notice }] for what is unpaid today; the
 * first unpaid day of each is kept on player[field] (transient, not saved: a load tells
 * it again once). Returns the notices due today.
 */
export function _unpaidNotices(player, world, field, items, lasting = (days) => `unpaid ${days} days now`) {
    if (!player) return [];
    const day = (world && world.day) || 0;
    const first = player[field] || (player[field] = {});
    const now = new Set();
    const out = [];
    for (const it of items || []) {
        const key = String(it.key != null ? it.key : it.title);
        now.add(key);
        if (first[key] == null) first[key] = day;
        const days = day - first[key];
        if (days % 7 === 0) {
            const n = { ...it };
            delete n.key;
            out.push(days > 0 ? { ...n, text: `${n.text} (${lasting(days)})` } : n);
        }
    }
    for (const k of Object.keys(first)) if (!now.has(k)) delete first[k];
    return out;
}

/** Governors whose wage went unpaid (holding.governor.unpaid days): the first day, then every week. */
export function _governorUnpaidNotices(owned) {
    const out = [];
    for (const ref of owned || []) {
        const s = ref && ref.settlement;
        const g = s && s.holding && s.holding.governor;
        const days = g ? Math.floor(Number(g.unpaid) || 0) : 0;
        if (!(days > 0) || (days !== 1 && days % 7 !== 0)) continue;
        out.push({ icon: '🏰', title: 'Governor Unpaid', text: `${g.name || 'Your governor'} of ${s.name} has not been paid${days > 1 ? ` for ${days} days` : ' today'} (${Utils.formatGold(g.wage)}g a day): their loyalty falls while the wage is owed.`, type: 'warning' });
    }
    return out;
}

/**
 * The faith's day told (player/playerReligion.js processDaily + worldFaithDaily), without
 * a card a day: realms' regard moved by devoted towns, the High Priest's tithe and the
 * world-faith temples' gold/renown/karma add up on player._faithWeek (transient, not
 * saved) and are told once a week; a temple consecrated, or a zealous realm's regard
 * reaching its floor, is told at once. Returns notices { icon, title, text, type }.
 */
export function _faithNotices(player, world, faithDaily, temples) {
    const out = [];
    if (!player || !world) return out;
    const fd = faithDaily || {};
    const wt = temples || {};
    const name = (kid) => {
        const k = typeof world.getKingdom === 'function' ? world.getKingdom(kid) : null;
        return (k && k.name) || 'a realm';
    };
    const w = player._faithWeek || (player._faithWeek = { rep: {}, tithe: 0, realms: 0, gold: 0, renown: 0, karma: 0 });
    for (const [kid, d] of Object.entries(fd.reputation || {})) {
        if (!d) continue;
        w.rep[kid] = (w.rep[kid] || 0) + d;
        const floor = Number(Religion.PLAYER_INFLUENCE && Religion.PLAYER_INFLUENCE.militantFloor);
        const now = player.reputation ? player.reputation[kid] : null;
        if (d < 0 && Number.isFinite(floor) && now != null && now <= floor) {
            out.push({ icon: '⚔️', title: 'Zealots Turn Cold', text: `${name(kid)}'s zealous faith resents your devoted towns: your standing there has sunk to ${now}, as low as their resentment goes.`, type: 'warning' });
        }
    }
    if (fd.tithe && fd.tithe.gold > 0) { w.tithe += fd.tithe.gold; w.realms = Math.max(w.realms, fd.tithe.realms || 0); }
    w.gold += Number(wt.gold) || 0;
    w.renown += Number(wt.renown) || 0;
    w.karma += Number(wt.karma) || 0;
    for (const d of wt.dedicated || []) {
        out.push({ icon: '⛪', title: 'A Temple Consecrated', text: `Your ${String(d.name || 'temple').toLowerCase()}${d.at ? ` in ${d.at}` : ''} is consecrated to ${d.faith || 'the faith'}${d.realm ? `, among the temples of ${d.realm}` : ''}${d.standing ? ` (standing +${d.standing})` : ''}.`, type: 'success' });
    }
    if (((world.day || 0) % 7) !== 0) return out;
    const parts = [];
    const ups = [], downs = [];
    for (const [kid, d] of Object.entries(w.rep)) {
        if (d > 0) ups.push(`${name(kid)} +${d}`);
        else if (d < 0) downs.push(`${name(kid)} ${d}`);
    }
    if (ups.length) parts.push(`realms warm to you: ${ups.join(', ')}`);
    if (downs.length) parts.push(`zealous realms resent your faithful: ${downs.join(', ')}`);
    if (w.tithe > 0) parts.push(`the tithe brought ${Math.round(w.tithe)}g from ${w.realms} realm${w.realms === 1 ? '' : 's'}`);
    if (w.gold > 0) parts.push(`your temples' pilgrims gave ${Math.round(w.gold)}g`);
    if (w.renown > 0) parts.push(`renown +${Math.round(w.renown)}`);
    if (w.karma > 0) parts.push(`karma +${Math.round(w.karma)}`);
    if (parts.length) {
        const text = parts.join('; ');
        out.push({ icon: '🙏', title: 'The Faith This Week', text: text.charAt(0).toUpperCase() + text.slice(1) + '.', type: downs.length ? 'warning' : 'info' });
    }
    player._faithWeek = null;
    return out;
}

export function onPlayerArrived() {
    const tile = this.world.getTile(this.player.q, this.player.r);
    if (!tile) return;

    // Update music scene based on new terrain
    audioManager.updateSceneFromGameState(this);

    // Show reachable hexes
    this.renderer.reachableHexes = this.player.getReachableHexes(this.world);

    // Seeing land for yourself exposes the lies on your maps
    this._reportExposedDeceptions();

    // If arrived at a settlement
    if (tile.settlement) {
        Quests.trackSettlementVisited(this.player, tile.settlement.name);
        // A map-owner you robbed is waiting for you here (systems/mapTheft.js)
        checkMapAccusation(this);
        // Townsfolk talk of what is happening here (systems/chatter.js), now and then
        if (this.ui._townChatter !== false) {
            const key = `${this.player.q},${this.player.r}`;
            if (!this._chatterHeard) this._chatterHeard = {};
            const last = this._chatterHeard[key];
            if (last == null || this.world.day - last >= Chatter.config().ambientCooldownDays) {
                const said = Chatter.ambient(this.world, this.player, this.player.q, this.player.r);
                if (said) {
                    this._chatterHeard[key] = this.world.day;
                    const who = said.who.charAt(0).toUpperCase() + said.who.slice(1);
                    this.ui.showNotification(`🗣️ Overheard in ${said.settlementName}`, `${who}: "${said.text}"`, 'default');
                }
            }
        }
        // Kingdoms visited, for the Globe Trotter achievement
        const kId = tile.settlement.kingdom;
        if (kId) {
            if (!this.player.kingdomsVisited) this.player.kingdomsVisited = [];
            if (!this.player.kingdomsVisited.includes(kId)) this.player.kingdomsVisited.push(kId);
        }
        const sType = tile.settlement.type;
        this.ui.showNotification(
            `Arrived at ${tile.settlement.name}`,
            `You have arrived at this ${sType}. Population: ${Utils.formatNumber(tile.settlement.population)}.`,
            'success'
        );
        // A delivery taken from a notice board ends here: say where it is handed over
        for (const b of this.player.activeBounties || []) {
            if (b && b.type === 'delivery' && b.destQ === this.player.q && b.destR === this.player.r) {
                this.ui.showNotification(`${b.icon || '📦'} ${b.name || 'Delivery'}`,
                    `You have reached ${tile.settlement.name}. Hand it over at the 📋 Notice Board (Open Actions → Notice Board → ✓ Complete) to be paid ${Utils.formatGold(b.actualPay || 0)} gold.`, 'success');
            }
        }
        // Underworld heat: a warning at the gate, and perhaps a guard search
        const gate = Underworld.onEnterSettlement(this.player, this.world, tile);
        // The posters: the watch may know your face, and take you (systems/wanted.js)
        for (const n of Wanted.onEnterSettlement(this.player, this.world, tile)) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
        if (gate.warning) {
            this.ui.showNotification(`🔥 Heat ${Math.round(gate.heat)}`, gate.warning, gate.level === 'watched' ? 'warning' : 'error');
        }
        if (gate.search) {
            this.ui.showNotification(gate.search.arrested ? '🚔 Arrested at the Gate' : '🛂 Guard Search', gate.search.text,
                gate.search.arrested || gate.search.fine > 0 ? 'error' : 'warning');
            this.ui.updateStats(this.player, this.world);
        }
        // Your name here (systems/fame.js): crowds and gifts for the celebrated, guards for the shunned
        for (const n of Fame.onEnterSettlement(this.player, this.world, tile)) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
        // Discover basic kingdom knowledge by visiting a settlement
        if (tile.settlement.kingdom) {
            const learned = this.player.learnAboutKingdom(tile.settlement.kingdom, 'basics');
            if (learned.length > 0) {
                const k = this.world.getKingdom(tile.settlement.kingdom);
                if (k) this.ui.showNotification('Knowledge Gained', `You have learned about the realm of ${k.name}.`, 'info');
            }
        }
        // Rival adventurers resting here (systems/rivals.js)
        for (const m of Rivals.onPlayerArrived(this.player, this.world, tile)) {
            const att = Rivals.attitudeOf(m.rival);
            this.ui.showNotification(`${m.rival.icon} ${m.first ? 'You meet ' : ''}${m.rival.name}`,
                `${m.first ? `${Rivals.archetype(m.rival.archetype).label}, renown ${m.rival.renown}. ` : `${att.icon} ${att.label}. `}"${m.line}" (Adventurers here, in the action menu)`, 'info');
        }
    }

    // If arrived at a point of interest
    if (tile.improvement && !tile.improvement.explored) {
        // Just notify discovery, don't mark as explored (use Explore action for full rewards)
        this.ui.showNotification(
            'Location Discovered',
            `You found ${tile.improvement.name}! ${tile.improvement.icon} Use the Explore action to investigate.`,
            'info'
        );
    }

    // A site a rival adventurer got to first
    if (tile.improvement && tile.improvement.lootedBy) {
        this.ui.showNotification('🕯️ Already Looted', `${tile.improvement.name} has been stripped bare — ${tile.improvement.lootedBy} got here first.`, 'default');
    }

    // If tile has resources
    if (tile.resource) {
        this.ui.showNotification(
            'Resources Found',
            `This area has ${tile.resource.name} ${tile.resource.icon}`,
            'info'
        );
    }

    // A standing order to chart the area walks on from here (ui/game/autoChart.js)
    if (this.player.autoChart) this._autoChartStep();
}

/**
 * End the current day
 */
export function endDay() {
    if (!this.world || !this.player) return;
    if (this.isProcessingTurn) return;
    // Dead and waiting: End Day lets a day of the world pass without the player (player/afterlife.js)
    if (Afterlife.active(this.player)) {
        ActionMenu.passInterregnumDays(this, 1);
        return;
    }

    // A time skip (ui/timeSkip.js) runs its days back to back: no chime, no pause
    // for the loading state, and the map, stats and panels are brought up to date
    // once when it ends (TimeSkip.run → _settleUi), not after every day
    const skipping = !!this._timeSkip;

    // Play end-turn SFX
    if (!skipping) audioManager.playSFX('turn');

    // Confirm end day if enabled
    if (this.ui && this.ui._confirmEndDay && !this._endDayConfirmed) {
        this._showEndDayConfirm();
        return;
    }
    this._endDayConfirmed = false;

    this.isProcessingTurn = true;
    // (the wait cursor: run across frames, the day's shield shows it — ui/game/dayTurn.js; the page's own
    // cursor is inherited by every element, and setting it restyles the whole page twice a day)
    const sliced = !!this.sliceDayEnd && DayTurn.canSlice();
    if (!sliced) document.body.style.cursor = 'wait';
    // Ended on the street map (not a midnight roll-over, not a skip): the night passes in the dark
    const fading = !skipping && !this._midnightRollover && typeof InnerMap !== 'undefined' && !!InnerMap.active;
    // The panel open as the day ends redraws with the new day's values (ui/panelRefresh.js)
    const panelBefore = skipping ? null : PanelRefresh.snapshot(this.ui);

    // The day's steps, run at once or a few milliseconds a frame (ui/game/dayTurn.js):
    // each `yield` is a place the turn may stop for a frame. In the browser the day runs
    // across frames so the map keeps drawing; tests and the headless harness run it at once.
    // Panels the day opens for afterwards wait for its last step (as they did when it all ran in one task)
    const deferred = [];
    const later = (fn, ms = 0) => { if (sliced) deferred.push([fn, ms]); else setTimeout(fn, ms); };
    const turnSteps = function* () {
        let heldScan = false;
        try {
            // A choice scene left open (sea, digs, prison, duties) is settled first (ui/actionMenu/choiceScenes.js)
            settleScene(this);
            yield;
            // The day's last hours: points left over go on the character's own
            // upkeep — a wash, clean clothes, a bed, an evening's company
            // (player/autoUpkeep.js; Settings → The Day's Last Hours)
            // — then the standing order with what's left: work, gather, train,
            // tend the holdings, drill, pray (player/standingOrders.js; set in the Wait panel)
            const lastHours = StandingOrders.endOfDay(this.player, this.world, { upkeepMode: this.ui && this.ui._autoUpkeep });
            const upkeep = lastHours.upkeep;
            if (upkeep) this.ui.showNotification('🌙 The Day\'s Last Hours', upkeep.text, 'info');
            if (lastHours.order) this.ui.showNotification(lastHours.order.title, lastHours.order.text, lastHours.order.ran ? 'info' : 'warning');
            // An evening with your people (player/eveningCompany.js): ties kept up, grown, now and then soured
            if (lastHours.company) {
                this.ui.showNotification('🕯️ Evening Company', lastHours.company.text, 'default');
                _tellNotices(this.ui, lastHours.company.notices, 3);
            }
            yield;
            // The courts (player/trials.js): an arrest held for trial before the jail's night,
            // the trial due, cases before your own court, the Houses' lawsuits
            // Trial by combat and ordeal (player/ordeals.js): perjury found out, a kinsman accused, a rival's wager of battle, a champion wanted
            _tellNotices(this.ui, Ordeals.processDay(this.world, this.player).notices, 3);
            _tellNotices(this.ui, Trials.processDay(this.world, this.player).notices, 4);
            yield;
            // Process player's daily activities
            const playerResults = PlayerActions.endDay(this.player, this.world);
            // A night between: whatever a deep dive took, the breath is back (player/diving.js)
            if (this.player.breathRecovery && !this.player.dive) this.player.breathRecovery = null;

            // Show jail update notifications
            if (playerResults.jailUpdate) {
                if (playerResults.jailUpdate.freed) {
                    this.ui.showNotification('🔓 Released!', playerResults.jailUpdate.message, 'success');
                }
                // A night in the cell: tools smuggled in, a snitch, a search (player/prison.js)
                for (const n of playerResults.jailUpdate.notices || []) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                // A day's march in chains: what happened on the road, or the jail at the end of it
                const march = playerResults.jailUpdate.march;
                if (march) later(() => ActionMenu.showMarch(this, march));
            }

            // Show title update notifications
            if (playerResults.titleUpdate) {
                const tu = playerResults.titleUpdate;
                if (tu.salary > 0) {
                    // Silent salary — don't spam every day
                }
                // Office pay the crown could not meet, and arrears paid (systems/titles.js takePayNotices)
                _tellNotices(this.ui, tu.payNotices || [], 2);
                if (tu.fugitiveUpdate) {
                    if (tu.fugitiveUpdate.escaped) {
                        this.ui.showNotification('💨 Fugitive Escaped!', tu.fugitiveUpdate.message, 'error');
                    } else if (tu.fugitiveUpdate.warning) {
                        this.ui.showNotification('⚠️ Fugitive Alert', tu.fugitiveUpdate.message, 'warning');
                    }
                }
                if (tu.audit) {
                    if (tu.audit.exposed) this.ui.showNotification('🧾 Audit: Caught Skimming!', `The crown's auditors found ${tu.audit.skimmed} gold missing from your collections. You repaid ${tu.audit.paid} of the ${tu.audit.owed} gold owed; your name is blackened at court.`, 'error');
                    else this.ui.showNotification('🧾 Audit Passed', `The crown's auditors went through your books and found nothing amiss (${tu.audit.skimmed} gold slipped past them).`, 'warning');
                }
                if (tu.evaluation) {
                    if (tu.evaluation.passed) {
                        this.ui.showNotification('✅ Duties Fulfilled!', `${tu.evaluation.progress} — Well done! Your service continues.`, 'success');
                    } else {
                        this.ui.showNotification('❌ Duties Failed!', `${tu.evaluation.progress} — Your performance was lacking.`, 'error');
                    }
                }
                if (tu.stripped) {
                    this.ui.showNotification('🏅 Title Stripped!', tu.strippedMessage, 'error');
                }
            }

            yield;
            // The council's factions drift with how you govern
            if (typeof Councils !== 'undefined') {
                const council = Councils.processDaily(this.player, this.world);
                if (council.warning) this.ui.showNotification('🏛️ Council in Uproar', council.warning, 'warning');
                if (council.removed) this.ui.showNotification('🏛️ No Confidence', 'The council has voted you out of office.', 'error');
            }

            yield;
            // Process world turn
            // Aqueducts/herbalism/plague prevention grow your colonies;
            // philosophy/printing press steady them
            // (the day's settlement scan is kept for the systems below; released in finally)
            if (typeof this.world.holdSettlementScan === 'function') { this.world.holdSettlementScan(); heldScan = true; }
            const dayOpts = {
                playerBonuses: {
                    colonyGrowth: Technology.getEffectTotal(this.player, 'settlementGrowthBonus')
                        + Technology.getEffectTotal(this.player, 'populationGrowthBonus'),
                    colonyLoyalty: 0.1 * Technology.getEffectTotal(this.player, 'stabilityBonus'),
                    colonyFood: Technology.getEffectTotal(this.player, 'settlementFoodBonus'),
                },
            };
            // (the world's day in steps too: World.advanceDaySteps; a stand-in world without them runs it at once)
            const result = typeof this.world.advanceDaySteps === 'function'
                ? yield* this.world.advanceDaySteps(this.player, dayOpts)
                : this.world.advanceDay(this.player, dayOpts);
            yield;
            // Before coin (world/barter.js): the purse in kind stays on while any town
            // barters; the heralds tell when coin emerges, spreads, or reaches every market
            Barter.syncPlayer(this.world, this.player);
            {
                const bn = this.world.barter && this.world.barter.news;
                if (bn && bn.day === this.world.day) this.ui.showNotification(bn.kind === 'firstCoin' ? '⚖️ The First Coin' : '⚖️ Coin Spreads', bn.text, 'info');
            }
            this.player.endDay(this.world);
            yield;
            // Low needs nag once per day on the world map too
            if (typeof this._checkNeedWarnings === 'function') this._checkNeedWarnings();
            yield;
            // World events on the player's tile: blizzards slow travel and
            // freeze armies camped in the open
            const eventEffects = WorldEvents.applyPlayerDailyEffects(this.world, this.player);
            if (eventEffects.unitsLost > 0) {
                this.ui.showNotification('❄️ Attrition', `The harsh conditions claimed ${eventEffects.unitsLost} of your soldiers. Shelter in a settlement to stop the losses.`, 'warning');
            }
            this._reportWeather(eventEffects);

            yield;
            // Thirst: the day's drain, drinking what is to hand, the parched days (player/thirst.js)
            {
                const thirstDay = Thirst.processDay(this.player, this.world, { weather: eventEffects.weather });
                _tellNotices(this.ui, thirstDay.notices, 2);
                if (thirstDay.died) {
                    this._triggerDeath('thirst');
                    return;
                }
            }

            yield;
            // Wounds and sickness: mend or fester, pass or worsen; new illness
            // from the night's exposure, the food, the swamp, plague or the sea
            const ailmentDay = Ailments.processDay(this.world, this.player, {
                exposure: eventEffects.weatherHealthLost || 0,
                weather: eventEffects.weather,
            });
            this._reportAilments(ailmentDay);
            if (ailmentDay.died) {
                this._triggerDeath(ailmentDay.died.cause);
                return;
            }
            this.player.updateVisibility(this.world, 4);
            this._reportExposedDeceptions();

            yield;
            // ── Check for hostile unit encounters (raiders/pirates) ──
            this._checkHostileEncounters();

            yield;
            // Apply spy-revealed vision tiles (after normal visibility reset)
            if (typeof Espionage !== 'undefined') {
                Espionage.applySpyVision(this.player, this.world);
            }

            // ── Starvation check ─────────────────────────────
            if (this.player.health <= 0 && this.player.starvationDays > 0) {
                // Player starved to death — play death animation then show screen
                this._triggerDeath('starvation');
                return; // Stop processing — death animation + screen handles continuation
            }

            // The kin's pot at the dawn (player/dawnBirth.js): fed, turned away, or repaid
            const kinMeal = this.player._kinMeal;
            if (kinMeal && kinMeal.text && !kinMeal.earned) {
                this.ui.showNotification(kinMeal.refused ? '🍲 Nothing in the Pot' : kinMeal.qty ? '🍲 To the Pot' : '🍲 Your Kin Share',
                    kinMeal.text, kinMeal.refused ? 'warning' : 'info');
            }

            yield;
            // Before the hunger comes: no meal on these stalls this purse can buy (player/begging.js)
            {
                const hw = this.player.starvationDays > 0 ? null : Begging.hungerWarning(this.player, this.world);
                if (hw) this.ui.showNotification(hw.title, hw.text, 'warning');
            }

            // Show starvation warnings
            if (this.player.starvationDays > 0) {
                const days = this.player.starvationDays;
                if (days >= 5) {
                    this.ui.showNotification('💀 Starving!',
                        `${days} days without food! Health: ${this.player.health}/${this.player.maxHealth}. Find food or you will die!`, 'error');
                } else if (days >= 3) {
                    this.ui.showNotification('⚠️ Starving',
                        `${days} days without food. Health: ${this.player.health}/${this.player.maxHealth}. Buy food at a settlement!`, 'error');
                } else {
                    this.ui.showNotification('🍽️ Hungry',
                        `No food! Day ${days} without eating. Health: ${this.player.health}/${this.player.maxHealth}`, 'warning');
                }
            }

            yield;
            // Reforged relics' daily blessings
            LegendaryArtifacts.processDaily(this.player);

            yield;
            // Process housing maintenance
            if (typeof Housing !== 'undefined') {
                const houseDay = Housing.processDaily(this.player, this.world);
                _tellNotices(this.ui, _unpaidNotices(this.player, this.world, '_housesUnpaid', ((houseDay && houseDay.unpaid) || []).map(u => ({
                    key: u.house && (u.house.id || `${u.house.q},${u.house.r}`),
                    icon: '🏚️', title: 'Upkeep Unpaid',
                    text: `${String(u.name || 'Your house').replace(/^./, c => c.toUpperCase())} is falling into disrepair: its upkeep went unpaid (${Utils.formatGold(u.owed)}g short today${u.keeper ? ', the crown’s treasury empty' : ''}; condition ${Math.round(u.condition)}%).`,
                    type: 'warning',
                }))), 2);
            }
            yield;
            // Your household: wages, the larder, guests, the rooms' good (player/household.js)
            _tellNotices(this.ui, Household.processDay(this.player, this.world).notices, 4);

            yield;
            // Process ship daily events
            if (typeof Ships !== 'undefined') {
                // Capture ship statuses before processing
                const shipsBefore = (this.player.ships || []).map(s => ({ id: s.id, status: s.status, name: s.name, buildDaysLeft: s.buildDaysLeft, travelDaysLeft: s.travelDaysLeft }));
                // The shipwrights draw the day's timber for the ships on the slip — or wait for it (systems/ports.js)
                for (const n of Ports.yardDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                const shipDay = Ships.processDaily(this.player, this.world);
                // A voyage under way: its day goes to the voyage panel once the day is done
                this._voyageDay = (shipDay && shipDay.voyage) || null;
                for (const rep of (shipDay && shipDay.stormReports) || []) {
                    const wx = WEATHER_TYPES[rep.weather] || { icon: '⛈️', name: 'Storm' };
                    let text = `${rep.name} was caught in a ${wx.name.toLowerCase()} at sea (hull −${rep.damage}%).`;
                    if (rep.delayed) text += ' The voyage is held back a day.';
                    if (rep.cargoLost) text += ` ${rep.cargoLost.qty} ${rep.cargoLost.good} washed overboard.`;
                    if (rep.crewLost) text += ' A sailor was lost overboard.';
                    this.ui.showNotification(`${wx.icon} Storm at Sea`, text, 'warning');
                }
                // A harbour frozen in: the ship stands off the ice (world/climate.js icebound)
                for (const rep of (shipDay && shipDay.iceReports) || []) {
                    this.ui.showNotification('❄️ Icebound', `${rep.name} cannot make ${rep.port}: the harbour is frozen. She stands off the ice until the thaw.`, 'warning');
                }
                // Sailing rose a level (systems/ships.js _sailingDay); on a voyage it is in the log too
                if (shipDay && shipDay.sailing) this.ui.showNotification(`${shipDay.sailing.icon} ${shipDay.sailing.name} Improved`, shipDay.sailing.text, 'success');
                const crewDay = shipDay && shipDay.crew;
                if (crewDay && !crewDay.paid) {
                    this.ui.showNotification('👥 Wages Unpaid',
                        `You couldn't pay your sailors ${Utils.formatGold(crewDay.wages)}g today. Their morale is falling — unpaid crews desert.`, 'warning');
                }
                // The fleet's day will soon run the purse dry (Ships._leanPurse: lay a ship up, or sell her)
                if (shipDay && shipDay.leanPurse) this.ui.showNotification('⚓ The Fleet Eats Your Purse', shipDay.leanPurse.text, 'warning');
                // Hostile patrols on the map stop ships at sea (systems/seaInterception.js); the ship you
                // are aboard waits on your choice (the 'intercept' scene, after the day)
                for (const ic of (shipDay && shipDay.interceptions) || []) {
                    if (ic.pending) continue;
                    const good = ic.won || ic.outcome === 'fled';
                    this.ui.showNotification(ic.won ? '⚓ Squadron Beaten Off' : ic.outcome === 'fled' ? '💨 Outran a Squadron' : '⚓ Ship Intercepted', ic.text, good ? 'success' : ic.outcome === 'drawn' ? 'warning' : 'error');
                }
                this._interceptHeld = ((shipDay && shipDay.interceptions) || []).some(ic => ic.pending);
                for (const d of (crewDay && crewDay.deserted) || []) {
                    this.ui.showNotification('👥 Desertion',
                        `${d.count} sailor${d.count === 1 ? '' : 's'} deserted the ${d.name} — morale had collapsed.`, 'error');
                }
                // Check for completed builds or arrived ships
                for (const before of shipsBefore) {
                    const after = Ships.getShipById(this.player, before.id);
                    if (!after) continue;
                    if (before.status === 'building' && after.status === 'docked') {
                        this.ui.showNotification('🔨 Ship Complete!', `${after.name} has been built and is ready at ${after.dockedAt}!`, 'success');
                    } else if (before.status === 'moving' && after.status === 'docked') {
                        this.ui.showNotification('⚓ Ship Arrived', `${after.name} has arrived at ${after.dockedAt}.`, 'info');
                    }
                }
                // The ships' officers: their pay, loyalty, desertion, the bosun's and surgeon's work (systems/shipOfficers.js)
                const officersDay = ShipOfficers.processDay(this.player, this.world, shipDay);
                for (const n of officersDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }

            yield;
            // The harbours: dues at a ship's arrival, what you owe, careened hulls, cargo over the quay (systems/ports.js)
            _tellNotices(this.ui, Ports.processDay(this.world, this.player).notices, 4);

            yield;
            // A passenger aboard someone else's barge or ship: it sails, a day of the way, the landing
            // (systems/passage.js); the day's report goes to the passage panel once the day is done
            {
                const passDay = Passage.processDay(this.world, this.player);
                _tellNotices(this.ui, passDay.notices, 3);
                this._passageDay = passDay.day || null;
            }

            yield;
            // Standing trade lines: caravans and ships going round their stops,
            // buying and selling by the player's rules (player/tradeLines.js)
            {
                const linesDay = TradeLines.processDay(this.world, this.player);
                for (const n of linesDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }

            yield;
            // Building work on everything the player has under way: properties,
            // temples, cultural buildings, roads (player/playerWorks.js — paced by
            // season, weather and hired crews, systems/construction.js)
            {
                const works = PlayerWorks.processDay(this.player, this.world);
                const praise = { religious: 'is now complete and will spread your faith!', infrastructure: 'is now open.' };
                for (const c of works.completed) {
                    this.ui.showNotification('🏗️ Construction Complete!', `Your ${c.name} ${praise[c.kind] || 'is now operational!'}`, 'success');
                }
                for (const c of works.crewsLeft) {
                    this.ui.showNotification('🏗️ Crews Walk Off', `${c.n} crew${c.n > 1 ? 's' : ''} at your ${c.name} went unpaid and left the work.`, 'warning');
                }
                // Recalculate reachable hexes once a road is open
                if (works.completed.some(c => c.kind === 'infrastructure')) this.renderer.reachableHexes = this.player.getReachableHexes(this.world);
            }

            yield;
            // Process relationships, aging, and dynasty
            if (typeof Relationships !== 'undefined') {
                // Daily relationship events (marriage events, NPC courtship, childbirth)
                const relEvents = Relationships.processDailyEvents(this.player, this.world);
                for (const evt of relEvents) {
                    if (evt.type === 'childbirth') {
                        this.ui.showNotification('🎉 New Child!', evt.text, 'success');
                    } else if (evt.type === 'marriage') {
                        const notifType = evt.impact === 'positive' ? 'info' : 'warning';
                        this.ui.showNotification('💍 Marriage', evt.text, notifType);
                    } else if (evt.type === 'court') {
                        this.ui.showNotification('💕 Romance', evt.text, 'info');
                    } else if (evt.type === 'matter') {
                        // Someone you know has something to settle with you (systems/relationships/matters.js)
                        this.ui.showNotification(`${evt.icon} ${evt.title}`, evt.text, evt.ignored ? 'warning' : 'info');
                    }
                }

                yield;
                // Aging (yearly check — every 120 days)
                const agingResult = Relationships.processAging(this.player, this.world);
                if (agingResult) {
                    if (agingResult.died) {
                        // Player has died of old age — play death animation then show screen
                        this._triggerDeath();
                        return; // Stop processing — death animation + screen handles continuation
                    } else {
                        this.ui.showNotification('🎂 Birthday', `You are now ${agingResult.age} years old.`, 'info');
                    }
                    for (const npc of (agingResult.deaths || [])) {
                        const who = `${npc.firstName} ${npc.dynasty || ''}`.trim();
                        this.ui.showNotification('🕯️ A Death', `${who} of ${npc.settlementName || 'the realm'} has died, aged ${npc.age}.`, 'warning');
                    }
                }

                // Raising the heirs — growth, tutors, childhood events, coming of age
                this._reportUpbringing(Upbringing.processDay(this.player, this.world));
                yield;
                // Children abroad and at work (fosterings, betrothals, embassies, a commander's wounds),
                // and a child's reign under a regent (systems/heirAgency.js, systems/regency.js)
                for (const n of HeirAgency.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // Children promised to a rival's child, a prince, a lord's house: the bond, their breaking it, the wedding (systems/betrothals.js)
                for (const n of Betrothals.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // The crowns promise their royal children to each other: truces, alliances at the wedding (systems/betrothals.js)
                CrownMatches.processDay(this.world);
                yield;
                // Two AI crowns on one head: unions formed by those weddings and successions, kept and broken (systems/realmUnions.js)
                for (const n of RealmUnions.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // Time together, tutors' wages, wards at court, the coming-of-age summary (systems/raising.js)
                for (const n of Raising.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // Formative paths, hostages and their terms, wards kept as leverage (systems/heirPaths.js)
                for (const n of HeirPaths.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // Stages, aptitudes, lessons, indentures, mishaps and the coming-of-age ceremony (systems/childhood.js)
                {
                    const here = this.world.getTile(this.player.q, this.player.r);
                    for (const n of Childhood.processDay(this.player, this.world, { settlement: here && here.settlement }).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                }
                yield;
                for (const n of Regency.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // The rulers who stepped down: pensions, counsel, plots; the court's pressure to step down (systems/abdication.js)
                const abd = Abdication.processDay(this.player, this.world);
                for (const n of abd.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                if (abd.abdicated) this.ui.updateStats(this.player, this.world);
                yield;
                // The family tree keeps every generation; heirlooms gather their stories (systems/dynastyTree.js, systems/heirlooms.js)
                if (this.player.house) DynastyTree.sync(this.player, this.world, { npc: id => Relationships.getNPC(id) });
                yield;
                for (const n of Heirlooms.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

                yield;
                // The townsfolk live a season: births, deaths, weddings, comings and goings.
                // Building lots and houses to let: rent day, and the town's other buyers (systems/lots.js)
                _tellNotices(this.ui, Lots.processDay(this.world, this.player).notices, 3);
                yield;
                // The dead to the ground: burials, leases run out and renewed, bone mills, ossuaries, your own dead (systems/graveyards.js)
                _tellNotices(this.ui, Graveyards.processDay(this.world, this.player).notices, 3);
                yield;
                // Burglars and cutpurses: the townsfolk's houses and purses, and the player's own (systems/npcTheft.js;
                // the town on the street map plays its own out: ui/innerMapThieves.js)
                _tellNotices(this.ui, NpcTheft.processDay(this.world, this.player, { onMap: !!InnerMap.active }).notices, 4);
                yield;
                // Townsfolk at each other: grudges born and cooling, a brawl now and then, off the street map
                // (the town on the street map plays its own: ui/innerMapBrawls.js) — systems/brawls.js
                _tellNotices(this.ui, Brawls.processDay(this.world, this.player, { onMap: !!InnerMap.active }).notices, 2);

                // Word reaches the player of the people they have met.
                const folkIcons = { died: '🕯️', wed: '💍', born: '👶', left: '🧳', arrived: '🏘️' };
                const townOf = (folk) => {
                    const town = folk && this.world.getTile && this.world.getTile(folk.q, folk.r);
                    return town && town.settlement ? town.settlement.name : 'afar';
                };
                // (a town a step: Townsfolk.processDaySteps)
                const folkNews = typeof Townsfolk.processDaySteps === 'function' ? yield* Townsfolk.processDaySteps(this.world, this.player) : Townsfolk.processDay(this.world, this.player);
                _tellNotices(this.ui, folkNews.filter(n => n.text)
                    .map(n => ({ icon: folkIcons[n.kind] || '📜', title: `Word from ${townOf(n.folk)}`, text: n.text, type: n.kind === 'died' ? 'warning' : 'info' })), 4);
                yield;
                // Long memory: the dead hand down what they remembered of your House (systems/npcMemory.js)
                NpcMemory.processDay(this.world, this.player);
                yield;
                // The townsfolk's sicknesses: caught, passed on, nursed, survived or not, town to town;
                // the player may catch what the town they stand in has (systems/illness.js, systems/illnessPlayer.js)
                const sickDay = IllnessPlayer.processDay(this.world, this.player, { contact: InnerMapSickness.takeContact() });
                _tellNotices(this.ui, sickDay.news.filter(x => x.text && (x.kind === 'died' || x.kind === 'fellIll'))
                    .map(n => ({ icon: n.kind === 'died' ? '🕯️' : '🤒', title: `Word from ${townOf(n.folk)}`, text: n.text, type: n.kind === 'died' ? 'warning' : 'info' })), 3);
                _tellNotices(this.ui, sickDay.notices, 3);
                yield;
                // Plague towns shut and open their gates; a town of yours asks you (systems/plague.js)
                _tellNotices(this.ui, Plague.processDay(this.world, this.player).notices, 2);
                yield;
                // The world remembers: town fires and their rebuilding, statues raised and pulled down,
                // cairns, new quarters (systems/townMemory.js)
                _tellNotices(this.ui, TownMemory.processDay(this.world, this.player).notices, 3);
                yield;
                // Crimes done to towns: a foul well, a plague scare, the hunt for the culprit, your grain lofts (systems/townCrimes.js)
                _tellNotices(this.ui, TownCrimes.processDay(this.world, this.player).notices, 3);
                yield;
                // The towns' water: foul and dry wells, the sick and the thirsty (systems/water.js)
                _tellNotices(this.ui, Water.processDay(this.world, this.player).notices, 2);
                yield;
                // The towns age: a new era of building, walls raised (world/townEras.js; once a year)
                _tellNotices(this.ui, TownEras.processDay(this.world, this.player).notices, 2);
                yield;
                // Who can read: towns' letters reckoned, the schools you endowed paid, your children's lessons (systems/literacy.js)
                _tellNotices(this.ui, Literacy.processDay(this.world, this.player).notices, 2);
                yield;
                // Townsfolk who are friends, lovers, companions or kin by marriage
                Relationships.syncFolk(this.player, this.world);
                yield;
                // Companions who never came home: word brought to their families, or none (systems/vanishings.js)
                _tellNotices(this.ui, Vanishings.processDay(this.world, this.player).notices, 2);
                yield;
                // Crimes against people: trials of the framed, captives fed or starved, the stocks, the cold, the sold coming home (systems/peopleCrimes.js)
                _tellNotices(this.ui, PeopleCrimes.processDay(this.world, this.player).notices, 3);
                yield;
                // The night's business: last nights' landings and curfew stops forgotten, grudges run out (systems/nightStreets.js)
                NightStreets.processDay(this.player, this.world);

                // Prepare relationship data for save
                Relationships.prepareForSave(this.player);
            }

            yield;
            // Process the House (dynasty spine) — Prestige decay + ambitions
            if (typeof House !== 'undefined') {
                const houseResult = House.processDaily(this.player, this.world);
                if (houseResult.ambition) {
                    const def = House._getAmbitionDef(houseResult.ambition.ambitionId);
                    const aName = def ? def.name : 'your ambition';
                    for (const msId of houseResult.ambition.milestonesCompleted) {
                        const msDef = def && def.milestones.find(x => x.id === msId);
                        this.ui.showNotification('🏛️ Ambition Advanced',
                            `${aName}: ${msDef ? msDef.label : 'milestone reached'} (+Prestige)`, 'success');
                    }
                    if (houseResult.ambition.capstoneCompleted) {
                        const got = houseResult.ambition.reward || [];
                        const next = houseResult.ambition.unlocked || [];
                        this.ui.showNotification('👑 Ambition Fulfilled!',
                            `${this.player.house.name} has achieved "${aName}"!${got.length ? ` ${got.join(', ')}.` : ''}${next.length ? ` A greater ambition opens: ${next.join(', ')}.` : ''} Choose a new ambition.`, 'success');
                    }
                }
                if (houseResult.rival) {
                    this.ui.showNotification('⚔️ Rival House',
                        `${houseResult.rival.name} covets your holdings, biding its time.`, 'warning');
                }
                // The House's court: stipends unpaid, courtiers leaving or dying, an officer's hand in the coffers (systems/court.js)
                _tellNotices(this.ui, ((houseResult.court && houseResult.court.notices) || []), 3);

                yield;
                // Rival Houses in the flesh — their heads ride, trade, sit at court, age and die (systems/rivalHouses.js)
                for (const n of RivalHouses.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // The House's cadet branches: their lives, loyalty, tribute and levies (systems/cadetBranches.js)
                for (const n of CadetBranches.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
                yield;
                // Your own plots and planted agents against the rival Houses (systems/playerSchemes.js)
                for (const n of PlayerSchemes.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

                yield;
                // Rival schemes — plots revealed, plots striking
                const plots = Schemes.processDaily(this.player, this.world);
                for (const name of plots.replaced) {
                    this.ui.showNotification('⚔️ Rival Fallen', `${name} has fallen — a new House rises to rival yours.`, 'info');
                }
                for (const s of plots.revealed) {
                    this.ui.showNotification('🕵️ Plot Uncovered',
                        `${Schemes.describe(s)} in ${s.dueDay - this.world.day} day(s)! Respond from Dynasty → House.`, 'warning');
                }
                for (const r of plots.resolved) {
                    if (r.outcome === 'struck') {
                        // (remembered, so Rival Houses can offer the answer in kind: systems/playerSchemes.js)
                        PlayerSchemes.noteStruck(this.player, r.scheme.rivalId, r.scheme.type, this.world.day, `${r.scheme.rivalName}: ${r.text}`);
                        this.ui.showNotification(r.revealed ? '🗡️ Scheme Strikes' : '🗡️ Struck Without Warning',
                            `${r.scheme.rivalName}: ${r.text} Answer them from Rival Houses (Dynasty).`, 'error');
                    } else if (r.outcome === 'foiled') {
                        this.ui.showNotification('🛡️ Plot Foiled', r.text, 'success');
                    }
                }

                yield;
                // Demands on a rich House — the crown's benevolences and forced loans, guilds, rival tribute (systems/demands.js)
                const demandDay = Demands.processDay(this.world, this.player);
                for (const n of demandDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }

            yield;
            // Court petitions — dilemmas brought to your holdings; unanswered ones expire
            const court = Petitions.processDay(this.player, this.world);
            for (const pet of court.expired) {
                this.ui.showNotification('⚖️ Petition Ignored',
                    `${pet.petition.title}: ${pet.text}${pet.effects.length ? ` (${pet.effects.join(', ')})` : ''}`, 'warning');
            }
            for (const pet of court.arrived) {
                const where = pet.ctx && pet.ctx.settlementName ? ` at ${pet.ctx.settlementName}` : '';
                this.ui.showNotification(`${pet.icon} Petitioners${where}`,
                    `${pet.title} — hear them at Court (action menu at your holdings) within ${Petitions.daysLeft(pet, this.world)} day(s).`, 'info');
            }

            yield;
            // Delves — an unfinished delve ends, injuries mend, a cursed idol bites,
            // awakened guardians roam until slain or their time passes
            const delveDay = Delves.processDay(this.world, this.player);
            if (delveDay.ended) {
                this.ui.showNotification('🕯️ Delve Ended',
                    `You leave ${delveDay.ended.name} with your haul (${delveDay.ended.chambers} of ${delveDay.ended.total} chambers).`, 'info');
            }
            for (const name of delveDay.healed) this.ui.showNotification('🤕 Mended', `Your ${name.toLowerCase()} has healed.`, 'success');
            if (delveDay.curse && delveDay.curse.health > 0) {
                this.ui.showNotification('🗿 Cursed', `The idol in your packs saps you (-${delveDay.curse.health} health, -${delveDay.curse.karma} karma). Sell it or be rid of it.`, 'warning');
            }
            for (const name of delveDay.slain) this.ui.showNotification('⚔️ Guardian Slain', `${name} will trouble the land no more.`, 'success');
            for (const name of delveDay.faded) this.ui.showNotification('🌫️ Guardian Returns', `${name} has gone back to the depths.`, 'info');
            for (const n of delveDay.notices || []) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Rival adventurers — their deeds near you, races, ambushes, slander
            const rivalDay = Rivals.processDay(this.world, this.player);
            for (const n of rivalDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Nemeses — named enemies who remember you, learn your habits and strike at your worst (systems/nemesis.js)
            for (const n of Nemesis.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Blood feuds — families, Houses and crowns owing each other (and you) blood; avengers, wergild, the generations (systems/bloodFeuds.js)
            _tellNotices(this.ui, BloodFeuds.processDay(this.world, this.player).notices, 3);
            yield;
            // The law of fratricide — the bowstring at the accession, the spared who plot, the mothers' schemes; AI realms' bowstrings and harems (systems/fratricide.js)
            _tellNotices(this.ui, Fratricide.processDay(this.world, this.player).notices, 3);
            yield;
            // The tombs of dead kings and House heads; hard crowns put an enemy's corpse on trial (systems/cadaverSynod.js)
            for (const n of CadaverSynod.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Houses wiped from the world: AI conquerors' damnatio, those who remember, names restored (systems/damnatio.js)
            for (const n of Damnatio.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Wanted: each realm's long charge sheet, posters, bounty hunters on your trail, orphans who grow into avengers (systems/wanted.js)
            _tellNotices(this.ui, Wanted.processDay(this.world, this.player).notices, 3);
            yield;
            // Profane crimes: fake relics found out, a desecrated House's grudge held and passed on (systems/profaneCrimes.js)
            for (const n of ProfaneCrimes.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Crimes against the blood — suspicion, exposure, grudges and the household's long memory (systems/kinCrimes.js)
            for (const n of KinCrimes.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Unfinished business of the House: quests from its own history — old grudges, debts, favours, lost heirlooms (systems/houseQuests.js)
            for (const n of HouseQuests.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Sagas — world storylines turning a chapter (systems/sagas.js)
            const sagaDay = Sagas.processDay(this.world, this.player);
            for (const n of sagaDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Whispers — court scandals hatching, spreading, proven or debunked; your planted tales traced (systems/whispers.js)
            const whisperDay = Whispers.processDay(this.world, this.player);
            for (const n of whisperDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Promises made in free talk that came due unkept: the one promised, and their family, remember (systems/npcChatImpact.js)
            _tellNotices(this.ui, NpcChatImpact.processDay(this.world, this.player).notices, 3);
            yield;
            // Hearsay: what you told folk spreads through town and on to the next (systems/hearsay.js)
            for (const n of Hearsay.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Friends & Bonds: friendships grow, fade, act for you or turn on you (systems/bonds.js)
            _tellNotices(this.ui, Bonds.processDay(this.world, this.player).notices, 3);

            yield;
            // Devotion — vows kept or broken, pilgrimages overdue (systems/devotion.js); the soul pact's debt (systems/soulPact.js)
            for (const n of Devotion.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            for (const n of SoulPact.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Stolen maps found out: bounties, heat, an owner waiting in his town (systems/mapTheft.js)
            for (const n of MapTheft.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Court letters — lords, liege, rival Houses and family write; loans fall due, promises judged (systems/courtLetters.js)
            const letterDay = CourtLetters.processDay(this.world, this.player);
            for (const n of letterDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The post — courier houses' week, Royal Post charters (systems/couriers.js); the player's
            // letters arrive, are lost, robbed or read, and replies come home (systems/mail.js)
            for (const n of Couriers.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // ...the riders on the map ride first, so a letter's rider is at its gates on its day (systems/courierRiders.js;
            // the headless harness skips it: its letters stay abstract)
            for (const n of CourierRiders.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            for (const n of Mail.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Hospitality — the morning after a night's lodging, your houses' week, the town houses' prices (systems/hospitality.js)
            for (const n of Hospitality.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // A ship lying at sea overnight goes with the current (world/oceanCurrents.js)
            if (this.player && this.player.boardedShip && !InnerMap.active && typeof this.player.driftWithCurrent === 'function') {
                const d = this.player.driftWithCurrent(this.world);
                if (d) this.ui.showNotification('🌊 The Current', `In the night ${d.name} carried your ship a league to the ${OceanCurrents.sideName(d.dir)}.`, 'info');
            }
            yield;
            // Things adrift on the rivers: carried on through the night, hex by hex (systems/riverDrift.js;
            // the game loop carries them by the hour, ui/innerMapRiverDrift.js)
            // ...and the rivers bring down things of their own: sticks, logs, reeds, what people lose (systems/riverFlotsam.js)
            RiverFlotsam.processDay(this.world, this.player, this.world.day);
            RiverDrift.processDay(this.world, this.player, this.world.day * 24);
            yield;
            // Goods left on the ground: perishables rot, finders carry piles off to somewhere real, towns throw out spoiled food
            // (systems/groundGoods.js; the street map the player is on is laid again: ui/innerMapGroundGoods.js)
            for (const n of GroundGoods.processDay(this.world, this.player, this.world.day).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            if (InnerMap.active) InnerMapGroundGoods.bind(this);
            yield;
            // Your fishing nets: the day's fish, what drifted in, a tear, a thief (systems/riverNets.js)
            for (const n of RiverNets.processDay(this.world, this.player, this.world.day, {
                goodOf: (id) => { const g = (PlayerEconomy.GOODS || {})[String(id).toUpperCase()]; return { name: (g && g.name) || id, icon: (g && g.icon) || '🐟' }; },
                rollBonus: (net) => RiverLife.netRollBonus(this.world, net),
            }).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Your fish traps: the hours' fish, a poacher in the night, an otter, a flood (systems/fishTraps.js)
            for (const n of FishTraps.processDay(this.world, this.player, this.world.day).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // The wild stocks: records long since regrown are dropped at each season's turn (world/ecology.js)
            Ecology.processDay(this.world, this.player, this.world.day);
            yield;
            // River life: spring floods, the water bailiff and poachers at your nets, fish going off (systems/riverLife.js)
            for (const n of RiverLife.processDay(this.world, this.player, this.world.day).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Your beasts: fodder, eggs and milk, births, sickness, wolves (systems/livestock.js)
            _tellNotices(this.ui, Livestock.processDay(this.world, this.player).notices, 4);
            // ...their pasture, young, sickness, herdsmen, thieves, and each horse's body; the race meets (systems/husbandry.js)
            _tellNotices(this.ui, Husbandry.processDay(this.world, this.player).notices, 4);
            yield;
            // Your dog, cat, hawk and horse: hungry, fed, older, closer to you (systems/animalCompanions.js)
            for (const n of AnimalCompanions.processDay(this.world, this.player, { larder: (key) => { const h = Household.home(this.player, key); return h ? h.larder : null; } }).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // Temperaments, ailments, litters, rats in the larders, grief, the hawk's moult (systems/petLife.js)
            for (const n of PetLife.processDay(this.world, this.player, { homes: Household.homes(this.player).map(h => h.key), larder: (key) => { const h = Household.home(this.player, key); return h ? h.larder : null; } }).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // Your arms known in the streets, an armourer's order ready (systems/armourer.js)
            {
                const here = this.world.getTile(this.player.q, this.player.r);
                for (const n of Armourer.processDay(this.player, this.world, { settlement: here && here.settlement }).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }
            yield;
            // Your own fields: crops grow, thirst, ripen, freeze or rot (systems/crops.js)
            _tellNotices(this.ui, Crops.processDay(this.world, this.player).notices, 3);
            yield;
            // Hired work finished in a town's mill, bakery, smithy… (systems/commissions.js)
            // (and refunds a short town still owed you for work called off, paid as its purse fills)
            _tellNotices(this.ui, Commissions.processDay(this.player, this.world).notices, 4);
            // Your hands at the bench work a batch from the store-room (player/craftWorks.js)
            _tellNotices(this.ui, CraftWorks.processDay(this.player, this.world).notices, 3);
            yield;
            // Tongues: living among speakers teaches; the interpreter is paid (systems/languages.js)
            for (const n of Languages.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // The Dawn of Man: the player's clan made camp for good — the family moves in (player/dawnBirth.js)
            {
                const settled = DawnBirth.sync(this.player, this.world);
                if (settled) this.ui.showNotification('🔥 Home', settled, 'success');
            }
            yield;
            // Under your parents' roof: curfew, the leash, duties, allowance, trust, coming of age (player/parentage.js)
            _tellNotices(this.ui, Parentage.processDay(this.player, this.world).notices, 4);
            if (ActionMenu.updateLettersBadge) ActionMenu.updateLettersBadge(this);

            yield;
            // The towns' gangs — protection, dens, the black market, wages, smuggling, wars, raids, betrayals (systems/gangs.js)
            _tellNotices(this.ui, Gangs.processDay(this.world, this.player).notices, 5);
            yield;
            // A back room in a tavern of yours, where gaming is forbidden: the watch may find it (systems/backRooms.js)
            for (const n of BackRooms.processDay(this.player, this.world).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The town pits' fight nights: bouts, the bear, the birds, your bets and fighters, the crowns' bans (systems/pitFights.js)
            _tellNotices(this.ui, PitFights.processDay(this.world, this.player).notices, 4);
            // Festival-day contests in the towns, and your ballads, troupe and lord's wage (systems/contests.js, systems/minstrelry.js)
            Contests.processDay(this.world, this.player);
            _tellNotices(this.ui, Minstrelry.processDay(this.world, this.player).notices, 3);

            yield;
            // Outlaw lairs — formation, growth, raiding parties, realm expeditions (systems/outlawLairs.js)
            const lairDay = OutlawLairs.processDay(this.world, this.player);
            for (const n of lairDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Uncharted lands — sightings at sea, finds close by, rivals' finds, claims (systems/discovery.js)
            const discoveryDay = Discovery.processDay(this.world, this.player);
            for (const n of discoveryDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Sea rovers — named captains grow and are replaced, infamy cools; at sea, hunters or a vengeful captain may come for you (systems/pirates.js)
            const pirateDay = Pirates.processDay(this.world, this.player);
            for (const n of pirateDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            if (pirateDay.threat) {
                const encounter = Pirates.startThreat(this.player, this.world, pirateDay.threat);
                if (encounter && typeof document !== 'undefined') ActionMenu.showScene(this, 'sea', encounter);
                else if (encounter) Pirates.autoResolve(this.player, this.world, encounter);
            }
            yield;
            // Sea reavers come ashore on your coastal holdings near their havens (systems/landings.js)
            const landingDay = Landings.processDay(this.world, this.player);
            for (const n of landingDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Kingdoms at war with the player — ultimatums, war hosts, sieges
            const war = RealmWars.processDaily(this.player, this.world);
            for (const u of war.ultimatums) {
                this.ui.showNotification('📜 Ultimatum',
                    `${u.name} demands ${u.tribute} gold within ${u.dueDay - this.world.day} days, or it means war. Respond from Dynasty → House.`, 'warning');
            }
            for (const w of war.declared) {
                this.ui.showNotification('⚔️ War Declared!', `${w.name} has declared war on you! Its armies will march on your holdings.`, 'error');
            }
            for (const m of war.marching) {
                const t = m.host.target;
                this.ui.showNotification('🚩 War Host Marching',
                    `${m.host.name} (strength ${m.host.strength}) marches on your ${t.kind === 'colony' ? `colony ${t.name}` : `${t.type}`} at (${t.q}, ${t.r}). Meet it in the field to stop it.`, 'warning');
            }
            for (const s of war.struck) {
                this.ui.showNotification(s.siege ? '🏰 Holding Besieged' : '🔥 Holding Attacked', s.text, 'error');
            }
            for (const e of war.ended) {
                if (e) this.ui.showNotification('🕊️ Peace', `The war with ${e.war.name} is over.`, 'info');
            }
            yield;
            // Sieges of your holdings — stores, works, storms, convoys, endings (systems/holdingSieges.js)
            const holdingSiegeDay = HoldingSieges.processDay(this.world, this.player);
            for (const n of holdingSiegeDay.notices) this.ui.showNotification(n.title, n.text, n.type);
            yield;
            // Directed opposition — the realms weigh your power; leagues form, march, break (systems/coalitions.js);
            // rival Houses' bought townsfolk inform, sabotage, skim (systems/rivalAgents.js)
            for (const n of Coalitions.processDay(this.world, this.player, { armyStrength: PlayerMilitary.getArmyStrength(this.player) }).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            for (const n of RivalAgents.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Claims & Crowns — succession crises, a war for a throne, the realm you rule
            const throne = Throne.processDaily(this.player, this.world, { armyStrength: PlayerMilitary.getArmyStrength(this.player) });
            for (const c of throne.crises) {
                this.ui.showNotification(`👑 ${c.causeLabel}`, `${c.text} Back a claimant from Dynasty → Claims & Crowns within ${c.endDay - this.world.day} days.`, 'warning');
            }
            for (const r of throne.crisesResolved) {
                const tail = r.rewards && r.rewards.gold ? ` Your reward: ${Utils.formatGold(r.rewards.gold)}g and the new ruler's favour.` : (r.backed ? ' The claimant you backed has lost.' : '');
                this.ui.showNotification('👑 Crisis Ends', `${r.winner} holds the throne of ${r.kingdomName}.${tail}`, r.rewards && r.rewards.gold ? 'success' : 'info');
            }
            for (const b of throne.battles) {
                this.ui.showNotification(b.won ? '🚩 Battle Won' : '🚩 Battle Lost',
                    `${b.won ? 'Your banners carry the field' : 'The loyalists carry the field'}${b.flipped ? ` — ${b.flipped} ${b.won ? 'declares for you' : 'returns to the crown'}` : ''}.`, b.won ? 'success' : 'warning');
            }
            if (throne.civilWar) {
                const cw = throne.civilWar;
                this.ui.showNotification(cw.ended === 'crowned' ? '👑 Crowned!' : (cw.ended === 'exile' ? '🥀 Exile' : '🚩 War Ends'),
                    cw.message || `Your war for ${cw.kingdomName} is over.`, cw.ended === 'crowned' ? 'success' : 'error');
            }
            if (throne.ruling && throne.ruling.lost) {
                this.ui.showNotification('💀 Crown Lost', `${throne.ruling.kingdomName} has fallen, and your crown with it.`, 'error');
            }
            for (const name of throne.peace) {
                this.ui.showNotification('🕊️ Royal Envoys', `Your envoys win peace with ${name}.`, 'info');
            }
            yield;
            // The royal court — council, edicts, vassals, factions and revolts (systems/kingship.js)
            const courtDay = Kingship.processDay(this.world, this.player);
            for (const n of courtDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Far crowns in personal union: viceroys, the lords' temper, offers of a crown, the high crown (systems/highCrowns.js)
            for (const n of HighCrowns.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Realms carved out of yours in a war of succession: their wars to take the rest (systems/crownSuccession.js)
            for (const n of CrownSuccession.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Sieges — the siege in progress, tribute owed (systems/sieges.js)
            const siegeDay = Sieges.processDay(this.world, this.player);
            for (const n of siegeDay.notices) this.ui.showNotification(n.title, n.text, n.type);
            yield;
            // Atrocities — hostages' ultimatum, the name for cruelty fading (systems/atrocities.js)
            for (const n of Atrocities.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The fate of prisoners — a column left undecided, ransom talks, turncoats, your men held, blinded columns, stakes, the realms' own captives (player/prisonerFates.js)
            for (const n of PrisonerFates.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Maiming — harsh realms take thieves' hands, raided towns count their maimed, an enemy's blades find your children (systems/maiming.js)
            for (const n of Maiming.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Executions — proclaimed days, the realms' scaffolds, martyrs' shrines, the truth about the innocent (systems/executions.js)
            for (const n of Executions.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The dead on show: the realms' heads over their gates, rot and fall, the kin and the priests at night; trophies' envoys (systems/gibbets.js)
            for (const n of Gibbets.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Penal labour — your convicts at the mines and oars, the crown's gangs, the realms' courts' lash and iron (systems/penalLabour.js)
            _tellNotices(this.ui, PenalLabour.processDay(this.world, this.player).notices, 3);
            // The realms' fleets' men: signed on and paid off at their ports, the sunk ships' dead, sea prisoners let go (systems/navyHands.js)
            NavyHands.processDay(this.world);
            yield;
            // Flaying — the realms' crowns flay their crooked officials and traitors (systems/flaying.js)
            for (const n of Flaying.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The walled-up dead — the servants' talk, the haunted houses, the night's apparitions (systems/immurement.js)
            for (const n of Immurement.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Decimation — steel and hatred in a decimated army, deserters; the realms decimate their own (player/decimation.js)
            for (const n of Decimation.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The inquisition: inquisitors on their rounds, hearings, burnings, the player summoned (systems/inquisition.js)
            _tellNotices(this.ui, Inquisition.processDay(this.world, this.player).notices, 3);
            yield;
            // The dungeon — an innocent you condemned found innocent; a rival House puts your hostage child to the question (systems/interrogation.js)
            for (const n of Interrogation.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Holdings — construction, governors, garrisons, unrest and rebellion, bandit raids
            const holdingsDay = Holdings.processDay(this.player, this.world);
            for (const c of holdingsDay.completed) this.ui.showNotification('🏗️ Project Finished', c.text, 'success');
            for (const r of holdingsDay.raids) this.ui.showNotification(r.repelled ? '🛡️ Raid Repelled' : '🔥 Holding Raided', r.text, r.repelled ? 'success' : 'error');
            for (const r of holdingsDay.rebellions) this.ui.showNotification('🔥 Rebellion!', r.text, 'error');
            for (const l of holdingsDay.lost) this.ui.showNotification('🏴 Holding Lost', l.text, 'error');
            for (const text of holdingsDay.notices) this.ui.showNotification('🏰 Holdings', text, 'warning');
            // A governor gone unpaid (systems/holdings.js g.unpaid, days): told the first day, then weekly
            _tellNotices(this.ui, _governorUnpaidNotices(Holdings.list(this.player, this.world)), 2);
            yield;
            // Stewards and governors run their seats by standing orders: embezzle, excel, abuse, take bribes, rise; the season's dispatch (systems/stewards.js)
            for (const n of Stewards.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // The trading company — factors' weekly trade, convoys, contracts, rival houses, ventures
            const companyDay = MerchantHouses.processDay(this.player, this.world);
            for (const n of companyDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Patronage — clients' works, stipends, rival offers; Great Works and the
            // kingdoms' wonders (systems/patronage.js)
            const patronageDay = Patronage.processDay(this.world, this.player);
            for (const n of patronageDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // The heralds cry the great news of the day as it reaches you (systems/heralds.js)
            const heraldDay = Heralds.processDay(this.world, this.player);
            if (this.ui._heralds !== false) {
                for (const n of heraldDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }
            yield;
            // The court scribe writes the Annals: closed chapters and reigns once, the living
            // chapter yearly; the prose pen's queue starts the day's work (systems/annals.js,
            // systems/llmProse.js — the model off, nothing at all)
            if (!_proseWired) {
                // The systems that take the pen by hand (their prose seams): handed it once
                _proseWired = true;
                try {
                    if (typeof Crises.useProse === 'function') Crises.useProse(LlmProse);
                    if (typeof LastCrisis.useProse === 'function') LastCrisis.useProse(LlmProse);
                    if (typeof Climate.useProse === 'function') Climate.useProse(LlmProse);
                    if (typeof Nemesis.setProse === 'function') Nemesis.setProse(LlmProse);
                    if (typeof NpcMemory.setProse === 'function') NpcMemory.setProse(LlmProse);
                } catch (e) { /* their templates stand */ }
            }
            Annals.processDay(this.world, this.player);

            yield;
            // Merchant caravans and trading ships on the roads: tolls, ambushes,
            // escorts, road wardens; cargo lands on arrival (systems/merchantCaravans.js)
            const caravanDay = MerchantCaravans.processDay(this.world, this.player);
            for (const n of caravanDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // The carters, peddlers, pilgrims and families on the roads (systems/roadTraffic.js)
            RoadTraffic.processDay(this.world, this.player);

            yield;
            // Fairs open and close, and the week's market news goes to the heralds (systems/marketFairs.js)
            const fairDay = MarketFairs.processDay(this.world, this.player);
            for (const n of fairDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // The harvests: the growing season's weather, war and blights; the harvest is
            // reckoned at summer's end and sizes the towns' crops for the year (world/harvests.js)
            const harvestDay = Harvests.processDay(this.world, this.player);
            for (const n of harvestDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The grain dealers buy into a failing harvest and sell at the peak; crowns may forbid it (systems/engrossing.js)
            for (const n of Engrossing.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The AI crowns change their laws: gates shut against a plague near, opened once it has passed (systems/lawCouncil.js)
            LawCouncil.processDay(this.world, this.player);
            yield;
            // Written codes (the jurists' work, the realms they steady), names on the map kept or taken back (systems/namedLegacy.js)
            for (const n of NamedLegacy.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // The hinterland: the rural sites around the towns dig and send their goods to
            // market on its day, deposits run down and veins are struck; mining leases
            // are paid, auctioned and revoked (world/hinterland.js, systems/concessions.js)
            const hinterlandDay = Concessions.processDay(this.world, this.player);
            for (const n of hinterlandDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // The player's mine works: crews, props, water, air, cave-ins, smelting, the week's sale (systems/mineworks.js)
            for (const n of Mineworks.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The land: each town's month of rents, tenants and land values, estates changing
            // hands; the cottagers' putting-out work (systems/landMarket.js, systems/puttingOut.js)
            for (const sys of [LandMarket, PuttingOut]) {
                for (const n of sys.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }
            yield;
            // The crowns' trade policy: tariffs, export bans, embargoes, treaties,
            // trade wars and granaries, each realm on its weekly turn (systems/tradePolicy.js)
            const tradePolicyDay = TradePolicy.processDay(this.world, this.player);
            for (const n of tradePolicyDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The roads: wear, the realms' upkeep, washouts and snowbound passes; public works
            // (roads, bridges, canals, harbours) buying their stone and hiring hands (systems/publicWorks.js)
            const worksDay = PublicWorks.processDay(this.world, this.player);
            for (const n of worksDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // An ended House's buildings worked by their new holders (player/heldProperties.js), and the
            // coin left to towns spent on their poor, their works and their halls (systems/bequests.js)
            _tellNotices(this.ui, HeldProperties.processDay(this.world, this.player).notices, 2);
            _tellNotices(this.ui, Bequests.processDay(this.world, this.player).notices, 2);
            // Works of the Ages: cathedrals, universities, bridges, canals, walls rising over decades,
            // their funders paying in turn, ruins and grudges (systems/greatWorks.js; weekly)
            _tellNotices(this.ui, GreatWorks.processDay(this.world, this.player).notices, 3);

            yield;
            // The settlement markets' day: production, consumption, NPC trade
            // (world/settlementMarket.js; lairs and sieges disrupt the roads)
            // (a few markets a step: MarketDynamics.updatePricesSteps)
            if (typeof MarketDynamics.updatePricesSteps === 'function') yield* MarketDynamics.updatePricesSteps(this.world, this.player);
            else MarketDynamics.updatePrices(this.world, this.player);

            yield;
            // Labour: each town's classes, hands, wages and welfare on its market day;
            // weekly migration, refugees, strikes and booms (systems/labour.js)
            // (a few towns a step: Labour.processDaySteps)
            const labourDay = typeof Labour.processDaySteps === 'function' ? yield* Labour.processDaySteps(this.world, this.player) : Labour.processDay(this.world, this.player);
            for (const n of labourDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Merchant Prince: the works' pay on market day, seizures; store-rooms'
            // spoilage, rent and thieves; forward contracts due (systems/merchantPrince.js)
            const princeDay = MerchantPrince.processDay(this.player, this.world);
            for (const n of princeDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Town guilds: each town's weekly turn (formation, dues, strikes, elections,
            // lobbying, feuds); the player's dues, guild loans and contracts (systems/guilds.js)
            const guildDay = Guilds.processDay(this.world, this.player);
            for (const n of guildDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The player's price book: the market they stand in, merchants met,
            // their factors' and stewards' reports (systems/priceKnowledge.js)
            PriceKnowledge.processDay(this.player, this.world, {
                posts: (MerchantHouses.company(this.player) || {}).posts || [],
                holdings: Holdings.list(this.player, this.world),
                traders: MerchantCaravans.traders(this.world),
            });
            yield;
            // Price news: the markets' news travelling town to town, rival lies, the
            // player's price letters and correspondents (systems/priceNews.js)
            for (const n of PriceNews.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The Economic Chronicle: the realms' weekly indices, the fashions at court,
            // the gazette where the player stands, their net worth (systems/economyChronicle.js)
            EconomyChronicle.processDay(this.world, this.player);
            yield;
            // The game's victory goal (systems/victory.js): met once, celebrated, and play goes on
            {
                const won = Victory.check(this.player, this.world);
                if (won) {
                    this.ui.showNotification(`${won.icon} ${won.name}`, won.text, 'success');
                    if (typeof document !== 'undefined') later(() => ActionMenu.showVictoryScene(this, won), 600);
                }
            }

            // Process informants and expire old intel
            let intelResult = { cost: 0 };
            if (typeof Tavern !== 'undefined') {
                Tavern.expireOldIntel(this.player, this.world.day);
                intelResult = Tavern.processInformants(this.player, this.world);
                if (intelResult.cost > 0) {
                    this.ui.showNotification('Informants', `-${Utils.formatGold(intelResult.cost)}g upkeep`, 'default');
                }
                if (intelResult.lostInformants > 0) {
                    this.ui.showNotification('Informant Lost', `${intelResult.lostInformants} informant(s) left — couldn't pay`, 'error');
                }
                if (intelResult.newRumors && intelResult.newRumors.length > 0) {
                    this.ui.showNotification('New Intel', `${intelResult.newRumors.length} new report(s) from informants`, 'info');
                }
            }

            yield;
            // Process espionage daily
            if (typeof Espionage !== 'undefined') {
                const espResult = Espionage.processDaily(this.player, this.world);
                if (espResult.upkeepPaid > 0) {
                    this.ui.showNotification('🕵️ Spy Network', `-${Utils.formatGold(espResult.upkeepPaid)}g upkeep`, 'default');
                }
                if (espResult.lostSpies > 0) {
                    this.ui.showNotification('🕵️ Spy Deserted!', `${espResult.lostSpies} spy(s) left due to low loyalty or unpaid wages.`, 'error');
                }
                for (const mission of espResult.completedMissions) {
                    const outcomeData = mission.outcomeData || {};
                    const notifType = mission.outcome === 'captured' ? 'error' :
                        mission.outcome === 'failure' ? 'warning' :
                        mission.outcome === 'criticalSuccess' ? 'success' : 'info';
                    this.ui.showNotification(
                        `${outcomeData.icon || '📋'} ${outcomeData.label || 'Mission Complete'}`,
                        mission.text,
                        notifType
                    );
                    if (mission.ultimatum) {
                        const u = mission.ultimatum;
                        this.ui.showNotification('📜 Ultimatum!', `${u.name} knows of your spies. Pay ${Utils.formatGold(u.tribute)}g in tribute by day ${u.dueDay}, or face war.`, 'error');
                    }
                    if (mission.levelUp) {
                        this.ui.showNotification('⬆️ Spy Level Up!', `${mission.spyName} reached level ${mission.newLevel}!`, 'success');
                    }
                }
                for (const reb of espResult.rebellionUpdates) {
                    if (reb.ended) {
                        const k = this.world.getKingdom(reb.kingdomId);
                        this.ui.showNotification('🔥 Rebellion Ended', `The rebellion in ${k ? k.name : 'a kingdom'} has subsided.`, 'info');
                    }
                }
                Espionage.prepareForSave(this.player);
            }

            yield;
            // Process gossip / rumors
            {
                const gossipResult = Gossip.processDaily(this.player, this.world);
                for (const c of gossipResult.newConsequences) {
                    if (c.consequence === 'bounty') {
                        this.ui.showNotification('⚠️ Bounty Issued!', `A bounty has been placed on you in ${c.settlementName} for ${c.rumorType}.`, 'error');
                    } else if (c.consequence === 'warrant') {
                        this.ui.showNotification('🚨 Kingdom Warrant!', `A kingdom-wide warrant for your arrest has been issued near ${c.settlementName}!`, 'error');
                    } else if (c.consequence === 'reputation') {
                        this.ui.showNotification('🗣️ Your Name Suffers', `Talk of your ${String(c.rumorType).replace(/_/g, ' ')} has reached ${c.settlementName}: reputation ${c.repLoss} in that realm.`, 'warning');
                    }
                }
            }

            yield;
            // The Crown's Purse — every realm's taxes, wages and books; tax farms,
            // tax revolts and its tax review weekly (systems/fiscal.js; before Finance,
            // which borrows, levies and debases on the books it closes)
            for (const n of Fiscal.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Banks, Credit & Coin — deposit interest, loan payments and what a
            // missed one brings, bond coupons, the crowns' debts and coin, panics
            // (systems/finance.js; runs the loans the old Banking.processLoans did)
            const financeDay = Finance.processDay(this.world, this.player);
            if (financeDay.paid > 0) {
                this.ui.showNotification('Loan Payment', `-${Utils.formatGold(financeDay.paid)} gold`, 'default');
            }
            for (const n of financeDay.notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Underwriters (premiums, claims on the day's losses, their books), bills of
            // exchange (stolen ones cashed, failed houses), the Bourse (prices, dividends, manias)
            for (const sys of [Underwriting, Bills, Bourse]) {
                for (const n of sys.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            }
            yield;
            // Specie & mints: the realms' coin, its flows and price levels (weekly), recoinages,
            // the player's mint lease, the money changers at a border (systems/mints.js, world/moneySupply.js)
            for (const n of Mints.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The climate of centuries: little ice ages, warm periods, droughts, wet decades (world/climate.js)
            for (const n of Climate.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // Floods, droughts, fires, gales and the other calamities begin, rage and end (world/calamities.js)
            for (const n of Calamities.processDay(this.world, this.world.day, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Age-defining crises: invasions, great plagues, schisms, famines, gold rushes (systems/crises.js)
            for (const n of Crises.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The last crisis of the age: the reckoning of a House grown too great (systems/lastCrisis.js)
            for (const n of LastCrisis.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The sees of the faiths: holy wars called and fought, the cross, excommunication (systems/holyWars.js)
            _tellNotices(this.ui, HolyWars.processDay(this.world, this.player).notices, 4);
            yield;
            // The weight of greatness: great old realms rot from within (systems/realmDecline.js)
            for (const n of RealmDecline.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The commons rise: grievances, risings, rebel hosts burning estates (systems/peasantRevolts.js)
            for (const n of PeasantRevolts.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // Harrying the countryside: burnt towns rebuild, pursuit hosts ride after the player, realms at war harry each other (systems/harrying.js)
            for (const n of Harrying.processDay(this.world, this.player, (Throne.ruledKingdom(this.player, this.world) || {}).id).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            yield;
            // The Timeline of the Realm: borders each season, wars, crises, reigns, deeds with places (systems/realmTimeline.js)
            RealmTimeline.processDay(this.world, this.player);

            yield;
            // Collect taxes (every 7 days)
            let taxCollected = 0;
            if (this.world.day % 7 === 0) {
                const taxResults = Taxation.collectTaxes(this.player, this.world);
                taxCollected = taxResults.collected || 0;
                if (taxCollected > 0) {
                    this.ui.showNotification('Tax Collection', `+${taxCollected} gold from settlements`, 'success');
                }
            }

            yield;
            // Resume queued multi-day travel if any (not while a band stands in the
            // way: the journey goes on once that is settled, ActionMenu._resumeHeldJourney)
            if (this.player.queuedPath && !this._pendingEncounter) {
                const crossing = typeof this.player.crossingStatus === 'function' ? this.player.crossingStatus(this.world) : null;
                if (skipping && crossing && typeof this.player.advanceCrossing === 'function') {
                    // Letting days pass mid-crossing: the day's march goes into the hex
                    // (no frames run between the skip's days); arriving ends the skip
                    const step = this.player.advanceCrossing(this.world);
                    if (step && step.arrived) {
                        this.ui.showNotification('⛰️ Across', `You are across ${step.name} after ${step.day} day${step.day === 1 ? '' : 's'}.`, 'info');
                        if (!this.player.queuedPath) this.onPlayerArrived();
                    }
                } else {
                    const resumed = this.player.resumeQueuedPath();
                    if (resumed) {
                        const dest = this.player.travelDestination;
                        const remaining = this.player.path.length - this.player.pathIndex;
                        if (crossing && crossing.longHex) {
                            this.ui.showNotification(`⛺ Crossing ${crossing.name}`, `Day ${crossing.day} of ${crossing.days}: you break camp and press on.`, 'info');
                        } else {
                            this.ui.showNotification('Resuming Travel',
                                `Continuing journey${dest ? ` to (${dest.q}, ${dest.r})` : ''} — ~${remaining} tiles remaining`, 'info');
                        }
                    }
                }
            }

            // The day's visibility pass re-fogs the map; standing cheats put it back
            if (this._cheats) this.ui.applyCheats(true);

            yield;
            // Show reachable hexes for the new day (a time skip does it once, at its end)
            if (!skipping) {
                this.renderer.reachableHexes = this.player.getReachableHexes(this.world);
                this.ui.updateStats(this.player, this.world);
                this.minimap.invalidate();
            }

            // The faith's day: realms' regard, the tithe, the temples' yields — a weekly roll-up
            _tellNotices(this.ui, _faithNotices(this.player, this.world, playerResults.faithDaily, playerResults.worldFaithTemples), 3);
            // Your temples' keepers: one sent for from afar arrived, one gone (player/templeKeeping.js)
            const tk = playerResults.templeKeeping;
            if (tk) {
                for (const a of tk.arrived || []) this.ui.showNotification('⛪ The Priest Arrives', `${a.name}${a.from ? `, come from ${a.from},` : ''} takes the keys of ${a.temple}.`, 'success');
                const WHY = { died: 'has died', gone: 'has moved away', unpaid: 'walked out, unpaid', 'never came': 'never came: they died or left before setting out' };
                for (const l of tk.left || []) this.ui.showNotification('⛪ The Temple Untended', `${l.name} ${WHY[l.why] || 'is gone'}; ${l.temple} has no keeper.`, 'warning');
            }
            // People sent for from afar: arrived, or never came (player/farCalls.js)
            const fc = playerResults.farCalls;
            if (fc) {
                _tellNotices(this.ui, (fc.arrived || []).map(a => ({ title: a.title, text: a.text, type: 'success' })), 4);
                _tellNotices(this.ui, (fc.failed || []).map(f => ({ icon: '🧳', title: 'Never Came', text: f.text, type: 'warning' })), 3);
            }
            // The clergy of your own faith: lost, unpaid, renounced (player/faithClergy.js)
            _tellNotices(this.ui, ((playerResults.faithClergy && playerResults.faithClergy.notices) || []), 3);
            // Distribution plans: the week's arrivals rolled up, robberies and returns at once (player/distribution.js)
            _tellNotices(this.ui, ((playerResults.distribution && playerResults.distribution.notices) || []), 4);

            yield;
            // Show player production notifications
            if (playerResults.production && Object.keys(playerResults.production).length > 0) {
                let msg = 'Produced: ';
                const parts = [];
                for (const [good, amount] of Object.entries(playerResults.production)) {
                    if (amount > 0) {
                        const icon = PlayerEconomy.GOODS[good.toUpperCase()] ? PlayerEconomy.GOODS[good.toUpperCase()].icon : '';
                        const name = PlayerEconomy.GOODS[good.toUpperCase()] ? PlayerEconomy.GOODS[good.toUpperCase()].name : good;
                        parts.push(`${icon} ${amount} ${name}`);
                    }
                }
                if (parts.length > 0) {
                    this.ui.showNotification('Production', msg + parts.join(', '), 'success');
                    this.ui.showNotification('Storage', 'Visit properties to collect produced goods', 'info');
                }
            }

            // Auto-sold output: which market each lot went to (player/playerEconomy/property.js autoSell)
            const sales = Array.isArray(this.player._autoSalesToday) ? this.player._autoSalesToday : [];
            if (sales.length) {
                const byTown = new Map();
                for (const s of sales) {
                    const g = PlayerEconomy.GOODS[String(s.good).toUpperCase()];
                    const row = byTown.get(s.town) || { parts: [], gold: 0 };
                    row.parts.push(`${s.n} ${g ? g.name.toLowerCase() : s.good}`);
                    row.gold += s.income;
                    byTown.set(s.town, row);
                }
                const text = [...byTown].map(([town, r]) => `${r.parts.join(', ')} to the market of ${town} (${Utils.formatGold(r.gold)}g)`).join('; ');
                this.ui.showNotification('🏷️ Auto-Sold', `Sold ${text}.`, 'info');
            }
            this.player._autoSalesToday = null;
            // Horses sold at your stable (systems/stableTrade.js)
            if (Array.isArray(this.player._stableSalesToday) && this.player._stableSalesToday.length) {
                const sold = this.player._stableSalesToday;
                this.ui.showNotification('🐴 Horses Sold', sold.map(n => n.text).join(' '), 'success');
            }
            this.player._stableSalesToday = null;
            // Properties idle for want of their upkeep, and output lost to full stores
            // (player/playerEconomy/property.js): told the first day, then weekly while it lasts
            const goodName = (id) => { const g = PlayerEconomy.GOODS[String(id).toUpperCase()]; return g ? g.name.toLowerCase() : String(id).replace(/_/g, ' '); };
            const cap1 = (s) => String(s || 'Your property').replace(/^./, c => c.toUpperCase());
            _tellNotices(this.ui, _unpaidNotices(this.player, this.world, '_propIdleSince',
                (Array.isArray(this.player._upkeepToday) ? this.player._upkeepToday : []).filter(r => r.idle === 'unpaid').map(r => ({
                    key: `${r.q},${r.r},${r.type}`, icon: '⛔', title: 'Idle: Upkeep Unpaid',
                    text: `${cap1(r.property)} stood idle today: you could not pay its ${Utils.formatGold(r.owed)}g upkeep, so no wages, no work and no output.`, type: 'warning',
                }))), 2);
            _tellNotices(this.ui, _unpaidNotices(this.player, this.world, '_propWasteSince',
                (Array.isArray(this.player._wastedToday) ? this.player._wastedToday : []).filter(w => w.n > 0).map(w => ({
                    key: `${w.q},${w.r},${w.type}`, icon: '📦', title: 'Output Wasted: Storage Full',
                    text: `${cap1(w.property)} made ${w.n} ${goodName(w.good)} more than its store could hold, and it was lost. Collect or sell what is there.`, type: 'warning',
                })), (days) => `full ${days} days now`), 2);

            if (playerResults.faithIncome > 0) {
                this.ui.showNotification('Faith Income', `+${Math.floor(playerResults.faithIncome)} gold from followers`, 'success');
            }

            yield;
            // Chance for traveling merchants
            PlayerEconomy.spawnTravelingMerchant(this.player, this.world);

            if (playerResults.upkeepCost > 0) {
                this.ui.showNotification('Army Upkeep', `-${Utils.formatGold(playerResults.upkeepCost)} gold`, 'default');
            }

            if (playerResults.mercenaryWages > 0) {
                this.ui.showNotification('Mercenary Wages', `-${Utils.formatGold(playerResults.mercenaryWages)} gold`, 'default');
            }

            if (playerResults.unitsLost > 0) {
                this.ui.showNotification('Desertion!', `Lost ${playerResults.unitsLost} units (couldn't pay upkeep)`, 'error');
            }

            if (playerResults.mercenaryEvents && playerResults.mercenaryEvents.length > 0) {
                for (const event of playerResults.mercenaryEvents) {
                    if (event.type === 'outbid_switch') {
                        this.ui.showNotification('💰 Mercenaries Defected!', event.text, 'error');
                    } else if (event.type === 'contract_expired') {
                        this.ui.showNotification('📜 Mercenary Contract Ended', event.text, 'default');
                    } else if (event.type === 'loyalty_warning') {
                        this.ui.showNotification('⚠️ Mercenary Loyalty', event.text, 'warning');
                    }
                }
            }

            // Caravan completions
            for (const caravan of playerResults.caravansCompleted) {
                if (caravan.eventType === 'auction') {
                    this.ui.showNotification(caravan.title || 'Auction', caravan.message || '', caravan.severity || 'default');
                    continue;
                }

                if (caravan.status === 'lost') {
                    this.ui.showNotification('Caravan Lost', caravan.message || `${caravan.from} → ${caravan.to} was lost on the road.`, 'error');
                } else if (caravan.status === 'smuggling_caught') {
                    this.ui.showNotification('Smuggling Intercepted', caravan.message || `${caravan.from} → ${caravan.to}: +${caravan.finalProfit} gold after confiscation`, 'default');
                } else if (caravan.status === 'selling') {
                    this.ui.showNotification('🐫 Caravan Waits for Coin', caravan.message, 'warning');
                } else if (caravan.status === 'onward') {
                    this.ui.showNotification('🐫 Caravan Goes On', caravan.message, 'info');
                } else if (caravan.status === 'returning') {
                    this.ui.showNotification('🐫 Caravan Turns Home', caravan.message, 'warning');
                } else if (caravan.status === 'returned') {
                    this.ui.showNotification('🐫 Caravan Home', caravan.message, 'info');
                } else if (caravan.message) {
                    this.ui.showNotification('Caravan Arrived!', caravan.message, 'success');
                } else {
                    this.ui.showNotification('Caravan Arrived!', `${caravan.from} → ${caravan.to}: +${Utils.formatGold(caravan.finalProfit)} gold`, 'success');
                }
            }

            // Contract updates
            if (playerResults.contractUpdate && playerResults.contractUpdate.completed) {
                const c = playerResults.contractUpdate;
                // House Prestige for fulfilling a contract (not for a rout).
                if (typeof House !== 'undefined' && c.success !== false) {
                    House.recordPlayerDeed(this.player, this.world, 'contract', { reason: `contract: ${c.contract.name}` });
                }
                const kind = c.success === false ? 'error' : (c.casualties > 0 ? 'default' : 'success');
                const title = c.outcome === 'defeat' ? 'Contract Failed' : c.outcome === 'abandoned' ? 'Contract Abandoned' : 'Contract Complete';
                this.ui.showNotification(`${c.contract.icon || '⚔️'} ${title}`, c.message || `${c.contract.name} finished. +${Utils.formatGold(c.payment)} gold`, kind);
            } else if (playerResults.contractUpdate && playerResults.contractUpdate.event) {
                const ev = playerResults.contractUpdate.event;
                this.ui.showNotification(ev.type === 'loot' ? '💰 Plunder' : ev.type === 'ambush' ? '⚔️ Ambush!' : '🏃 Desertion', ev.text, ev.type === 'loot' ? 'success' : 'warning');
            }

            // Faith spread
            if (playerResults.followersGained > 0) {
                this.ui.showNotification('Faith Spreads', `+${playerResults.followersGained} followers`, 'info');
            }

            // Religious building yields
            const ry = playerResults.religiousYields;
            if (ry && (ry.gold || ry.renown || ry.researchDays)) {
                const parts = [];
                if (ry.gold) parts.push(`+${Utils.formatGold(ry.gold)} pilgrim gold`);
                if (ry.renown) parts.push(`+${ry.renown} renown`);
                if (ry.researchDays) parts.push(`oracles advance research by ${ry.researchDays} day${ry.researchDays > 1 ? 's' : ''}`);
                this.ui.showNotification('Sacred Buildings', parts.join(', '), 'info');
            }

            // Blessings expired
            const blessingNames = {
                prosperity: 'Your Blessing of Prosperity has faded.',
                protection: 'Divine Protection no longer shields you.',
                honed_arms: "Your army's honed edges have dulled.",
                temple_blessing: "The priest's blessing for the road has worn off.",
                harvest: 'The Bountiful Harvest has run its course.',
                sanctuary: 'Your Holy Sanctuary is no longer consecrated ground.',
            };
            for (const blessing of (playerResults.blessingsExpired || [])) {
                this.ui.showNotification('Blessing Faded', blessingNames[blessing] || `${blessing} blessing has expired`, 'default');
            }
            for (const kingdomName of (playerResults.tradeAgreementsExpired || [])) {
                this.ui.showNotification('Trade Agreement Ended', `Your trade agreement with ${kingdomName} has expired.`, 'default');
            }

            // Technology research progress
            if (playerResults.researchUpdate) {
                if (playerResults.researchUpdate.completed) {
                    this.ui.showNotification('Research Complete!', `🔬 ${playerResults.researchUpdate.tech.name} blueprint acquired! Craft parts to implement.`, 'success');
                } else if (playerResults.researchUpdate.remaining) {
                    if (playerResults.researchUpdate.remaining <= 1) {
                        this.ui.showNotification('Research', `Almost done! 1 day remaining`, 'info');
                    }
                }
            }

            // Parts crafting progress
            if (playerResults.craftingUpdate) {
                if (playerResults.craftingUpdate.completed) {
                    this.ui.showNotification('Crafting Complete!', `🔧 ${playerResults.craftingUpdate.quantity}x parts crafted and added to inventory!`, 'success');
                } else if (playerResults.craftingUpdate.waitingForRoom) {
                    this.ui.showNotification('🔧 Parts Ready', `Your ${playerResults.craftingUpdate.quantity}x parts are finished but waiting at the workshop. ${playerResults.craftingUpdate.message}`, 'warning');
                } else if (playerResults.craftingUpdate.remaining) {
                    if (playerResults.craftingUpdate.remaining <= 1) {
                        this.ui.showNotification('Crafting', `Parts almost ready! 1 day remaining`, 'info');
                    }
                }
            }

            // Galleys serving with the liege's fleet
            const fs = playerResults.fleetService;
            if (fs) {
                if (fs.victories) this.ui.showNotification('⚓ Victory at Sea', `Your liege's fleet won ${fs.victories} sea battle${fs.victories === 1 ? '' : 's'} with your galleys in the line. Your merit grows.`, 'success');
                if (fs.defeats) this.ui.showNotification('⚓ Defeat at Sea', `Your liege's fleet was beaten at sea${fs.wounded ? `; ${fs.wounded} of your galleys limp home damaged` : ''}.`, 'warning');
                if (fs.ended) this.ui.showNotification('⛵ Fleet Service Ends', fs.ended, 'info');
            }

            // Winter trap lines raided or lapsed (player/seasonalWork.js)
            for (const n of (playerResults.trapLines || [])) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            // Spring planting contracts come due at the harvest
            for (const pc of (playerResults.plantingContracts || [])) {
                if (pc.lost) {
                    this.ui.showNotification('🌾 Contract Void', `${pc.settlementName} is gone — no harvest share from your planting contract.`, 'warning');
                } else {
                    const how = pc.factor > 1.05 ? ' A bountiful crop!' : pc.factor < 0.95 ? ' A poor crop cut your share.' : '';
                    this.ui.showNotification('🌾 Harvest Share', `${pc.settlementName} pays ${pc.paid} gold for the fields you sowed in spring.${how}`, 'success');
                }
            }

            // Your liege won a war you fought in
            // A commission in a realm's army (player/generalship.js)
            for (const n of ((playerResults.generalship && playerResults.generalship.notices) || [])) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            // The household guard a realm keeps for you (player/realmEscort.js)
            for (const n of ((playerResults.realmEscort && playerResults.realmEscort.notices) || [])) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
            for (const sp of (playerResults.warSpoils || [])) {
                this.ui.showNotification('🎖️ Spoils of War', `Your liege has humbled ${sp.enemy}. For your service: ${sp.gold} gold and ${sp.renown} renown.`, 'success');
            }

            // Plague — on the player, their soldiers, and their colonies
            const td = playerResults.techDaily;
            // Banking Systems: the week's interest, paid by a town's borrowers out of its purse
            if (td && td.interestWeek && td.interestWeek.gold > 0) {
                _tellNotices(this.ui, [{ icon: '🏦', title: 'Interest Paid', text: `Your bankers lent your gold out${td.interestWeek.from ? ` to the traders of ${td.interestWeek.from}` : ''}: ${Utils.formatGold(td.interestWeek.gold)} gold in interest this week, out of their purses.`, type: 'success' }], 1);
            }
            if (td && td.plague && td.plague.healthLost > 0) {
                const resist = td.plague.resistance > 0 ? ` Your medicine spared you ${Math.round(td.plague.resistance * 100)}% of it.` : '';
                this.ui.showNotification('☠️ Plague', `The sickness here costs you ${td.plague.healthLost} health${td.plague.unitsLost ? ` and ${td.plague.unitsLost} soldier(s)` : ''}.${resist}`, 'warning');
            }
            if (td && td.colonyPlague) {
                for (const hit of td.colonyPlague) {
                    if (hit.lost > 0 || hit.loyaltyLost > 0) {
                        this.ui.showNotification('☠️ Plague in ' + hit.name, `${hit.lost} settlers died and loyalty fell by ${hit.loyaltyLost}.`, 'warning');
                    }
                }
            }

            // Cultural building income
            if (playerResults.cultureIncome > 0) {
                this.ui.showNotification('Cultural Income', `+${playerResults.cultureIncome} gold from cultural buildings`, 'success');
            }
            if (playerResults.cultureRenown > 0) {
                this.ui.showNotification('Cultural Renown', `+${playerResults.cultureRenown} renown from monuments`, 'info');
            }

            if (playerResults.festivalUpdate) {
                const fu = playerResults.festivalUpdate;
                if (fu.moraleExpired) {
                    this.ui.showNotification('Festival Spirit Fades', 'Your recent celebration morale bonus has ended.', 'default');
                } else if (fu.moraleDaysLeft > 0) {
                    this.ui.showNotification('Festival Morale', `Army morale boosted by ${Math.round((fu.moraleValue || 0) * 100)}% for ${fu.moraleDaysLeft} more day(s).`, 'info');
                }
            }

            // Indentured servitude updates
            if (playerResults.servitudeUpdate) {
                const su = playerResults.servitudeUpdate;
                if (su.freed) {
                    this.ui.showNotification('Freedom!', su.message, 'success');
                } else {
                    this.ui.showNotification('Indentured Servitude', su.message, 'default');
                }
            }

            // Bounty hunting updates
            if (playerResults.bountyTracking && playerResults.bountyTracking.escalated && playerResults.bountyTracking.escalated.length > 0) {
                for (const update of playerResults.bountyTracking.escalated) {
                    this.ui.showNotification('Bounty Escalated', `${update.targetName} has grown more dangerous (difficulty ${update.difficulty}).`, 'warning');
                }
            }
            // Saga beasts on the hunter's list (systems/bountyHunting.js)
            for (const b of (playerResults.bountyTracking && playerResults.bountyTracking.beasts) || []) {
                if (b.outcome === 'slain') {
                    this.ui.showNotification('🎯 Notice Honoured', `You took the notice on ${b.targetName}: +${b.bonus} gold as the hunter's fee.${b.promoted ? ` Promoted to ${b.promoted.title}!` : ''}`, 'success');
                } else {
                    this.ui.showNotification('🎯 Notice Lapsed', `${b.targetName} is beyond reach now; the notice is taken down.`, 'info');
                }
            }
            // Outlaw chiefs on the hunter's list (systems/outlawLairs.js)
            for (const b of (playerResults.bountyTracking && playerResults.bountyTracking.chiefs) || []) {
                if (b.outcome === 'slain') {
                    // (a broke crown pays what it has and writes the rest as a writ: BountyHunting.owe)
                    const writ = b.owed > 0 ? ` ${b.realm || 'The crown'} could not pay it all: it gives you a writ for the other ${Utils.formatGold(b.owed)} gold, paid as its chests fill.` : '';
                    this.ui.showNotification('🎯 Bounty Paid', `The price on ${b.targetName}'s head is yours: +${Utils.formatGold(b.pay)} gold.${writ}${b.promoted ? ` Promoted to ${b.promoted.title}!` : ''}`, b.owed > 0 ? 'warning' : 'success');
                } else if (b.outcome === 'writPaid') {
                    this.ui.showNotification('📜 Writ Honoured', `${b.realm || 'The crown'} pays the last of what it owed you for ${b.targetName}: +${Utils.formatGold(b.pay)} gold.`, 'success');
                } else if (b.outcome === 'writPart') {
                    this.ui.showNotification('📜 On Account', `${b.realm || 'The crown'} pays ${b.pay} gold on its writ for ${b.targetName} (${b.left} still owed).`, 'info');
                } else if (b.outcome === 'writLapsed') {
                    this.ui.showNotification('📜 Writ Worthless', `The writ for ${b.targetName} is worth nothing now: ${b.left} gold you will never see.`, 'warning');
                } else {
                    this.ui.showNotification('🎯 Notice Lapsed', `${b.targetName} is beyond your reach now; the notice is taken down.`, 'info');
                }
            }

            // Bounties expired
            if (playerResults.bountiesExpired && playerResults.bountiesExpired.length > 0) {
                for (const bounty of playerResults.bountiesExpired) {
                    this.ui.showNotification('Bounty Expired', `${bounty.icon} ${bounty.name} — time ran out!`, 'error');
                }
            }

            yield;
            // Show day events
            if (result.events.length > 0) {
                // Only news that touches the player pops up (an effect on them, their realm,
                // the place they stand); the rest of the world's day goes to the log, so a busy
                // day of far-off patrols and festivals does not bury the player's own notices
                const here = this.world.getTile(this.player.q, this.player.r);
                const near = [];
                if (here && here.kingdom != null && typeof this.world.getKingdom === 'function') {
                    const k = this.world.getKingdom(here.kingdom);
                    if (k && k.name) near.push(k.name);
                }
                if (here && here.settlement && here.settlement.name) near.push(here.settlement.name);
                if (this.player.allegiance != null && typeof this.world.getKingdom === 'function') {
                    const k = this.world.getKingdom(this.player.allegiance);
                    if (k && k.name) near.push(k.name);
                }
                for (const event of result.events) {
                    // Allies' fortune and enemies' misfortune can reach the player
                    const effect = WorldEvents.applyPlayerEffects(event, this.player, this.world);
                    const text = effect ? `${event.text} ${effect}` : event.text;
                    const touches = !!effect || near.some(n => String(event.text || '').includes(n));
                    if (touches || typeof this.ui._logNotification !== 'function') this.ui.showNotification('World Event', text, effect ? 'success' : 'info');
                    else this.ui._logNotification('World Event', text, 'info');
                }
            }

            yield;
            // Check for completed quests
            const completedQuests = Quests.updateProgress(this.player, this.world);
            for (const quest of completedQuests) {
                const sold = quest.overflowSold ? ` (no room in your packs — sold for ${Utils.formatGold(quest.overflowSold.gold)}g)` : '';
                // (and what the giver's purse or the stalls could not cover: Quests.shortfallText)
                const shortBy = Quests.shortfallText(quest);
                this.ui.showNotification('Quest Complete!', `${quest.title} — Rewards: ${Quests.describeRewards(quest.rewards)}${sold}.${shortBy}`, shortBy ? 'warning' : 'success');
                // House Prestige for finishing a quest.
                if (typeof House !== 'undefined') {
                    House.recordPlayerDeed(this.player, this.world, 'quest', { reason: `quest: ${quest.title}` });
                }
            }
            yield;
            // Tasks: a thing found, a task failed (systems/quests.js)
            for (const n of Quests.takeNotices(this.player)) this.ui.showNotification(n.title, n.text, n.type);

            yield;
            // Earned traits: habits fade, tax policy reads as greed or goodwill,
            // the dynasty echo fades (gain/loss notices are shown by updateStats)
            Traits.processDay(this.player, this.world);

            yield;
            // The underworld: heat cools, hot goods cool, rackets and the Guildmaster's cut pay weekly
            {
                const uw = Underworld.processDay(this.player, this.world);
                for (const text of uw.notices) this.ui.showNotification('🗝️ Underworld', text, 'info');
            }

            yield;
            // First Steps — the guided first month: steps the day completed (a night at an inn, the day itself) (systems/firstSteps.js)
            for (const n of FirstSteps.processDay(this.world, this.player).notices) this.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);

            yield;
            // Check for new achievements
            const newAchievements = Achievements.checkAchievements(this.player, this.world);
            for (const achievement of newAchievements) {
                this.ui.showNotification('Achievement Unlocked!', `${achievement.icon} ${achievement.name}: ${achievement.description}`, 'success');
            }

            yield;
            // Auto-save every N days (0 = disabled); an Ironman run every day, quietly
            // (SaveLoad.shouldAutoSave; the run record: systems/metaLegacy.js, ui/game/ironman.js)
            MetaLegacy.ensureRun(this.world);
            settleIronmanDeath(this);
            yield;
            // (a time skip saves once, when it ends: TimeSkip.run)
            if (skipping && SaveLoad.shouldAutoSave(this)) {
                this._timeSkip.saveDue = true;
            } else if (SaveLoad.shouldAutoSave(this)) {
                // (the state read and written out a step at a time with the rest of the day,
                // SaveLoad.saveGameSteps; stored in the background: core/saveStore.js; a full store is said aloud)
                const saving = typeof SaveLoad.saveGameSteps === 'function' ? yield* SaveLoad.saveGameSteps(this) : SaveLoad.saveGame(this);
                saving.then((result) => {
                    if (result.success && !SaveLoad.isIronman(this)) this.ui.showNotification('Auto-Saved', 'Game progress saved', 'default');
                    else if (!result.success && !result.superseded) this.ui.showNotification('⚠️ Not saved', result.error, 'error');
                });
            }

            // ── Record daily finances ──────────────────────────────
            const dayFinance = {
                day: this.world.day,
                season: this.world.season,
                year: this.world.year,
                goldEnd: this.player.gold,
                income: {},
                expenses: {},
            };

            // Income sources
            if (playerResults.faithIncome > 0) dayFinance.income.faith = playerResults.faithIncome;
            if (playerResults.cultureIncome > 0) dayFinance.income.culture = playerResults.cultureIncome;
            if (playerResults.religiousYields && playerResults.religiousYields.gold > 0) {
                dayFinance.income.faith = (dayFinance.income.faith || 0) + playerResults.religiousYields.gold;
            }

            // Caravan profits
            let caravanProfit = 0;
            for (const c of playerResults.caravansCompleted) {
                if (c.eventType) continue;
                caravanProfit += c.finalProfit || 0;
            }
            if (caravanProfit > 0) dayFinance.income.caravans = caravanProfit;

            // (contract fees and plunder are in the ledger: MercContracts records them)

            // Tax income
            if (taxCollected > 0) dayFinance.income.taxes = taxCollected;

            // Expense sources
            if (playerResults.upkeepCost > 0) dayFinance.expenses.armyUpkeep = playerResults.upkeepCost;
            if (holdingsDay.upkeep > 0) dayFinance.expenses.holdings = holdingsDay.upkeep;
            if (playerResults.mercenaryWages > 0) dayFinance.expenses.mercenaryWages = playerResults.mercenaryWages;
            // (loan payments are in the ledger as interest and principal: Finance records them)
            if (princeDay.income > 0) dayFinance.income.industry = princeDay.income;
            if (princeDay.rent > 0) dayFinance.expenses.warehouseRent = princeDay.rent;
            if (princeDay.wages > 0) dayFinance.expenses.worksWages = princeDay.wages;
            if (guildDay.income > 0) dayFinance.income.guilds = guildDay.income;
            if (guildDay.expenses > 0) dayFinance.expenses.guildDues = guildDay.expenses;
            if (typeof Tavern !== 'undefined' && intelResult && intelResult.cost > 0) dayFinance.expenses.informants = intelResult.cost;

            yield;
            // Property upkeep (calculated from properties)
            let propertyUpkeep = 0;
            // (only what was really paid today: player/playerEconomy/property.js keeps the day's
            // rows, owed and paid, on player._upkeepToday — an unpaid property idles, unbooked)
            const upkeepRows = Array.isArray(this.player._upkeepToday) ? this.player._upkeepToday : null;
            if (upkeepRows) {
                for (const row of upkeepRows) propertyUpkeep += Number(row.paid) || 0;
            } else if (this.player.properties) {
                for (const prop of this.player.properties) {
                    const owned = PlayerEconomy.findPropertyAt(this.world.getTile(prop.q, prop.r), prop.type);
                    if (owned) {
                        // (wages at the local rate — world/townLabour.js — and the admin overhead)
                        propertyUpkeep += PlayerEconomy.getPropertyUpkeep(this.player, owned);
                    }
                }
            }
            if (propertyUpkeep > 0) dayFinance.expenses.propertyUpkeep = propertyUpkeep;

            yield;
            // Close the day's books: every flow the systems recorded today joins the
            // row, the totals are set and the last 120 days kept (systems/ledger.js)
            Ledger.closeDay(this.player, this.world, dayFinance);
            yield;
            // The Season's Reckoning: at a season's turn, what the player's doings changed
            // (systems/reckoning.js; shown unless switched off in Settings — always in the Journal)
            const reckoning = Reckoning.processDay(this.world, this.player);
            if (reckoning.report && this.ui._seasonReckoning !== false) {
                if (this._voyageDay) this.ui.showNotification('⏳ The Season’s Reckoning',`${reckoning.report.headline}. Read it in Journal → Season's Reckoning.`, 'info');
                else later(() => ActionMenu.showReckoning(this, 'last'));
            }

            // The day's clock for the new day (one clock, on the map or off it: ui/game/dayClock.js):
            // the day ended at midnight runs straight on (12:01 AM); a day ended by going to bed
            // (End Turn) wakes at 8
            if (typeof InnerMap !== 'undefined') {
                if (this._midnightRollover) {
                    InnerMap.timeOfDay = 0;
                    InnerMap._timeAccumulator = InnerMap.TIME_SCALE / 60; // one minute past
                    InnerMap._midnightDay = this.world.day;
                } else {
                    DayClock.wake();
                }
                InnerMap.dayEnded = false;
                this._innerMapDayEndShown = false;
                // (the street map's day, town or not: an interior's hour and season read it, world/innerMap/interiorState.js)
                InnerMap.worldDay = this.world.day;
                if (InnerMap._insideBuilding && InnerMap._interiorStateTick) InnerMap._interiorStateTick();
                // The town's fields grow on to the new day (world/townProps.js)
                if (InnerMap.tiles && InnerMap._currentWorldTileRef && InnerMap._currentWorldTileRef.settlement) {
                    TownProps.growFields(InnerMap.tiles, this.world.day);
                    // A pedlar come into town overnight, or moved on (world/innerMap/townTrading.js)
                    if (InnerMap._tradeNewDay) InnerMap._tradeNewDay(this.world);
                }
                // A night slept on the street map: the town's people are where the morning finds them (world/innerMap/townLife.js)
                if (fading && InnerMap.reshuffleTownForNewDay) InnerMap.reshuffleTownForNewDay(this.world.day);
            }
            this._midnightRollover = false;

            // The new day is announced across the map (ui/dayBanner.js); a new season or year gets the larger card
            const prevSeason = this._bannerSeason, prevYear = this._bannerYear;
            this._bannerSeason = this.world.season;
            this._bannerYear = this.world.year;
            yield;
            // (a time skip: no banner, brief or badge each day — ui/actionMenu/timeSkip.js
            // shows the brief and the badge once the wait is over)
            if (!skipping) showDayBanner({
                dayOfSeason: ((this.world.day - 1) % 30) + 1,
                season: this.world.season,
                year: this.world.year,
                kind: prevYear != null && prevYear !== this.world.year ? 'year'
                    : prevSeason != null && prevSeason !== this.world.season ? 'season' : 'day',
            });
            yield;
            // The Steward's morning brief: the top three matters (setting: morningBrief)
            if (!skipping) {
                showMorningBrief(this);
                updateCounselBadge(this);
            }
            // Waking in the town of a map-owner you robbed: he finds you at breakfast, not only on arrival (systems/mapTheft.js)
            if (!this._voyageDay) checkMapAccusation(this);

            yield;
            // At sea: show the voyage log, then sail on or wait for orders (ui/actionMenu/voyage.js)
            if (this._voyageDay) {
                const voyageDay = this._voyageDay;
                this._voyageDay = null;
                later(() => onVoyageDay(this, voyageDay));
            } else if (this._passageDay) {
                // A passenger aboard: the day's log, then on to the next day or the landing (ui/actionMenu/passage.js)
                const passageDay = this._passageDay;
                this._passageDay = null;
                later(() => onPassageDay(this, passageDay));
            } else if (this._interceptHeld && !skipping) {
                // Aboard, off a voyage: a patrol has brought her to (systems/seaInterception.js)
                this._interceptHeld = false;
                const st = SeaInterception.start(this.player, this.world);
                if (st) later(() => ActionMenu.showScene(this, 'intercept', st));
            }
        } catch (e) {
            console.error("Error ending day:", e);
            this.ui.showNotification('Error', 'Failed to end day. Check console.', 'error');
        } finally {
            if (heldScan) this.world.releaseSettlementScan();
            this.isProcessingTurn = false;
            if (!sliced) document.body.style.cursor = 'default';
            if (!skipping) PanelRefresh.refreshAfterDay(this.ui, panelBefore);
            // A standing order to chart the area goes on in the morning (ui/game/autoChart.js)
            if (this.player && this.player.autoChart && !this.player.isMoving) setTimeout(() => this._autoChartStep(), 0);
        }
    };
    const steps = turnSteps.call(this);
    const runTurn = (done) => {
        const settle = () => {
            for (const [fn, ms] of deferred.splice(0)) setTimeout(fn, ms);
            if (done) done();
        };
        if (!sliced) {
            try { DayTurn.runSync(steps); } finally { settle(); }
            return;
        }
        // (letting days pass, ui/timeSkip.js: a larger slice, and the wait's own bar stays above the shield)
        DayTurn.runSliced(this, steps, { budgetMs: skipping ? DayTurn.SKIP_BUDGET_MS : DayTurn.BUDGET_MS, mode: skipping ? 'skip' : 'full', onDone: settle });
    };
    // (a time skip starts the turn at once: TimeSkip's _realDay waits for isProcessingTurn to clear)
    if (skipping) runTurn();
    // On the street map the night passes in the dark: fade out, the day turns, fade back in (ui/dayFade.js)
    else if (fading) fadeOut(() => runTurn(() => fadeIn()));
    // (run at once, a moment after the click so the wait cursor shows; across frames, from the next one)
    else setTimeout(() => runTurn(), sliced ? 0 : 50);
}

/**
 * Player prays (gain karma)
 */


/**
 * Tell the player when the weather turns where they are, and what it costs.
 * Quiet on fair days and while the weather holds.
 */
export function _reportWeather(fx) {
    if (!fx || !fx.weather || !this.world.weather) return;
    const prev = this._lastReportedWeather;
    this._lastReportedWeather = fx.weather;
    const info = WEATHER_TYPES[fx.weather];
    if (!info) return;
    if (fx.weather !== prev && !['clear', 'cloudy'].includes(fx.weather)) {
        const effects = this.world.weather.describeEffects(fx.weather);
        this.ui.showNotification(`${info.icon} ${info.name}`, effects || 'The weather has turned.', 'info');
    }
    if (fx.calamityNote) this.ui.showNotification('⚠️ Calamity', fx.calamityNote, 'warning');
    if (fx.weatherHealthLost > 0 && !fx.calamityNote) {
        this.ui.showNotification(`${info.icon} Exposure`,
            `A night in the open in the ${info.name.toLowerCase()} cost you ${fx.weatherHealthLost} health. Shelter in a settlement, an inn or your own house.`, 'warning');
    }
}

/** Notices for the day's wounds and sickness (systems/ailments.js). */
export function _reportAilments(out) {
    if (!out) return;
    const n = (title, text, type) => this.ui.showNotification(title, text, type);
    const SOURCE = {
        exposure: 'A night in the open has made you ill',
        food: 'Something you ate has turned your stomach',
        swamp: 'The fen air has given you a fever',
        plague: 'You have caught the plague',
        lean: 'The fevers of the lean months have reached you',
        sea: 'Weeks at sea without fresh food are telling on you',
        companion: 'You have caught it from a companion',
    };
    for (const c of out.caught || []) {
        const from = c.from ? ` (from ${c.from})` : '';
        n(`${c.icon} ${c.name}`, `${SOURCE[c.source] || 'You have fallen ill'}${from}: ${c.text}. Rest indoors and see a physician.`, 'warning');
    }
    for (const c of out.crises || []) n('💀 A Bad Crisis', `Your ${c.name.toLowerCase()} nearly took you in the night (−${c.blow} health). Once you are weakened, the next crisis may kill. See a physician.`, 'error');
    for (const w of out.worsened || []) n(`${w.icon} ${w.stage}`, `Your ${w.name.toLowerCase()} has worsened. Rest at an inn or at home, and get it treated.`, 'error');
    for (const name of out.healed || []) n('🤕 Recovered', `Your ${name.toLowerCase()} has passed.`, 'success');
    for (const name of out.infected || []) n('🧫 Infection', `Your ${name.toLowerCase()} has turned infected and stopped mending. A physician or a healing salve can save it.`, 'error');
    for (const f of out.festered || []) n(`${f.icon} ${f.name}`, `Your infected ${f.wound.toLowerCase()} has poisoned your blood.`, 'error');
    for (const s of out.scarred || []) {
        const t = (s.traits || []).length ? ' You are now ' + s.traits.map(id => (Traits.TRAITS[id] || {}).name || id).join(', ') + '.' : '';
        n('💊 A Lasting Mark', `Your ${s.wound.toLowerCase()} has healed, but it left its mark.${t}`, 'warning');
    }
    for (const c of out.companions || []) {
        if (c.event === 'caught') n('🤒 Companion Ill', `${c.name} has caught your ${c.disease.toLowerCase()}.`, 'warning');
        else if (c.event === 'recovered') n('🤕 Companion Recovered', `${c.name} is over the ${c.disease.toLowerCase()}.`, 'success');
    }
    for (const c of out.crews || []) {
        if (c.event === 'outbreak') n('🤒 Sickness Aboard', `${c.disease} has broken out among the crew of the ${c.name}. Put into port to let it pass.`, 'warning');
        else if (c.event === 'sailorDied') n('⚓ Burial at Sea', `A sailor of the ${c.name} has died of ${c.disease.toLowerCase()}.`, 'warning');
        else if (c.event === 'over') n('⚓ Crew Recovered', `The sickness aboard the ${c.name} has run its course.`, 'info');
    }
}

/** Notices for the heirs' upbringing (systems/upbringing.js). */
export function _reportUpbringing(out) {
    if (!out) return;
    const n = (title, text, type) => this.ui.showNotification(title, text, type);
    for (const e of out.events || []) {
        if (e.event) n(`${e.event.icon} ${e.child.firstName}: ${e.event.title}`, `${e.event.text} Decide from Dynasty → ${e.child.firstName} within ${Math.max(0, e.event.expires - this.world.day)} days.`, 'info');
    }
    for (const r of out.resolved || []) n(`${r.event.icon || '📜'} ${r.child.firstName}`, `Left to the household: ${r.text}`, r.died ? 'error' : 'info');
    for (const t of out.tutorsLeft || []) n('👨‍🏫 Tutor Gone', t.text, 'warning');
    for (const c of out.comeOfAge || []) n('🎓 Coming of Age', `${c.text} Give them an office, a match or a wardship from the Dynasty menu.`, 'success');
    for (const w of out.wardsReturned || []) n('🏰 A Ward Returns', w.text, 'success');
    // Your example rubbing off on a child (Upbringing._growthTick)
    const byChild = new Map();
    for (const r of out.rubOff || []) {
        if (!r || !r.child) continue;
        if (!byChild.has(r.child)) byChild.set(r.child, []);
        byChild.get(r.child).push((Traits.TRAITS[r.traitId] || {}).name || r.traitId);
    }
    for (const [child, names] of byChild) {
        n(`👪 ${child.firstName} Watches You`, `${child.firstName} is picking up your ways: ${names.join(', ').toLowerCase()}.`, 'info');
    }
}

/** Tell the player when what they see contradicts a doctored map they trusted. */
export function _reportExposedDeceptions() {
    const exposed = Cartography.exposeDeceptions(this.player, this.world);
    if (exposed.length === 0) return;
    const first = exposed[0];
    const what = Cartography.describeDeception(first, this.world);
    const more = exposed.length > 1 ? ` (and ${exposed.length - 1} other falsehood${exposed.length > 2 ? 's' : ''})` : '';
    this.ui.showNotification('🗺️ The Map Lied',
        `Your "${first.mapName}" showed ${what} at (${first.q}, ${first.r}) — there is no such thing${more}.`, 'warning');
}
