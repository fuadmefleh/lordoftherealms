// ============================================
// GAME LOOP & INPUT � gameLoop, input handlers, handleClick, handleDoubleClick
// ============================================

import { Camera, Renderer, Player, World, SaveLoad, Terrain, Banking, MarketDynamics, Taxation, Characters, Minimap, UI, Quests, Achievements, Technology, Relationships, Ships, Titles, Councils, InnerMap, InnerMapRenderer, InnerMapCharacters, InnerMapCombat, LightSystem, ModStore, audioManager, DataLoader, Hex, Utils, PlayerActions, PlayerEconomy, PlayerMilitary, ActionMenu, Housing, Espionage, Gossip, Tavern, Economy, TiledExport, CustomObjects, CustomBuildings, Hotbar, NpcDialog, PlayerInventory } from './_gameImports.js';
import { Passage } from '../../systems/passage.js';
import { PlayerCoin } from '../../player/playerCoin.js';
import { Afterlife } from '../../player/afterlife.js';
import { Parentage } from '../../player/parentage.js';
import { InnerMapTasks } from '../innerMapTasks.js';
import { InnerMapDigging } from '../innerMapDigging.js';
import { InnerMapGroundGoods } from '../innerMapGroundGoods.js';
import { GroundGoods } from '../../systems/groundGoods.js';
import { RoverBands } from '../../systems/roverBands.js';
import { InnerMapCarry } from '../innerMapCarry.js';
import { InnerMapCarts } from '../innerMapCarts.js';
import { InnerMapHitch } from '../innerMapHitch.js';
import { InnerMapDowned } from '../innerMapDowned.js';
import { InnerMapDiving } from '../innerMapDiving.js';
import { InnerMapClimbing } from '../innerMapClimbing.js';
import { InnerMapReactions } from '../innerMapReactions.js';
import { InnerMapJail } from '../innerMapJail.js';
import { InnerMapZones } from '../innerMapZones.js';
import { InnerMapDeck } from '../innerMapDeck.js';
import { InnerMapBelowDecks } from '../innerMapBelowDecks.js';
import { InnerMapSeaFight } from '../innerMapSeaFight.js';
import { InnerMapAnimals } from '../innerMapAnimals.js';
import { Swimming } from '../../player/swimming.js';
import { Running } from '../../player/running.js';
import { FpsCounter } from '../fpsCounter.js';
import { OceanCurrents } from '../../world/oceanCurrents.js';
import { InnerMapKeys } from '../innerMapKeys.js';
import { InnerMapNight } from '../innerMapNight.js';
import { InnerMapRoadWalk } from '../innerMapRoadWalk.js';
import { Gathering } from '../../player/gathering.js';
import { InnerMapFurnish } from '../innerMapFurnish.js';
import { InnerMapFelling } from '../innerMapFelling.js';
import { announceSkillUps } from '../skillUps.js';
import { DayClock } from './dayClock.js';
import { updateAPChip } from '../apChip.js';
import { updateTravelChip, cycleTravelMode } from '../travelModeChip.js';
import { InnerMapBattle } from '../innerMapBattle.js';
import { isInventoryKey } from '../inventoryHotkey.js';
import { InnerMapEscort } from '../innerMapEscort.js';
import { InnerMapCompanions } from '../innerMapCompanions.js';
import { InnerMapPets } from '../innerMapPets.js';
import { InnerMapMineYard } from '../innerMapMineYard.js';
import { InnerMapRaceMeet } from '../innerMapRaceMeet.js';
import { InnerMapHorseSwim } from '../innerMapHorseSwim.js';
import { InnerMapTournament } from '../innerMapTournament.js';
import { InnerMapHawk } from '../innerMapHawk.js';
import { InnerMapRowboat } from '../innerMapRowboat.js';
import { InnerMapBrawls } from '../innerMapBrawls.js';
import { InnerMapCourting } from '../innerMapCourting.js';
import { InnerMapSickness } from '../innerMapSickness.js';
import { InnerMapPlague } from '../innerMapPlague.js';
import { InnerMapTownWorld } from '../innerMapTownWorld.js';
import { InnerMapRites } from '../innerMapRites.js';
import { InnerMapKin } from '../innerMapKin.js';
import { InnerMapOverheard } from '../innerMapOverheard.js';
import { InnerMapRiverDrift } from '../innerMapRiverDrift.js';
import { InnerMapFishTraps } from '../innerMapFishTraps.js';
import { setWellsGame } from '../innerMapLayers/wells.js';
import { InnerMapPort } from '../innerMapPort.js';
import { InnerMapHandBuild } from '../innerMapHandBuild.js';
import { InnerMapTorchlight } from '../innerMapTorchlight.js';
import { InnerMapHiding } from '../innerMapHiding.js';
import { isRiverSwim, riverRunsOn, riverCarriesOut, riverEntryCell } from '../innerMapRiverEdge.js';
import { InnerMapSeasons } from '../innerMapSeasons.js';
import { InnerMapWeather } from '../innerMapWeather.js';
import { InteriorAmbience } from '../innerMapInteriorSound.js';
import { Soundscape } from '../soundscape.js';
import { ScreenTransition } from '../screenTransition.js';

// Blows at a tree or a rock land harder with Woodcutting / Mining (player/gathering.js): the
// world's swing damage (world/innerMap/movement.js), wrapped once, for every caller
if (!InnerMap._computeObjectDamage._practised) {
    const baseDamage = InnerMap._computeObjectDamage;
    InnerMap._computeObjectDamage = function (player, def) {
        return baseDamage.call(this, player, def) * Gathering.damageMult(player, def, InnerMap.currentWorldTile || null);
    };
    InnerMap._computeObjectDamage._practised = true;
}

export function gameLoop(timestamp, loopId) {
    if (!this.isRunning) return;
    // One rAF chain per game: a fresh start (called without an id — new game,
    // resume, HMR recovery) supersedes any chain still pending, so re-entering
    // never leaves two loops ticking the simulation at double speed.
    if (loopId === undefined) loopId = this._loopId = (this._loopId || 0) + 1;
    else if (loopId !== this._loopId) return;
    // The frame's own work, timed: the day turning across frames takes only what the
    // frame leaves of its 16 ms (ui/game/dayTurn.js reads game._frameMs)
    const frameT0 = performance.now();
    try {
        return _gameLoopFrame.call(this, timestamp, loopId);
    } finally {
        const ms = performance.now() - frameT0;
        // (a smoothed figure: one slow frame does not starve the day, nor one quick one flood it)
        this._frameMs = this._frameMs > 0 ? this._frameMs * 0.7 + ms * 0.3 : ms;
    }
}

function _gameLoopFrame(timestamp, loopId) {

    const deltaTime = Math.min((timestamp - this.lastTime) / 1000, 0.1);
    this.lastTime = timestamp;
    // The FPS readout, from the raw frame time (ui/fpsCounter.js; F3 or Settings)
    FpsCounter.tick(timestamp);
    // Practised-skill level-ups queued by the systems (ui/skillUps.js)
    announceSkillUps(this, timestamp);
    // Action points spent pass the day's hours; the hours left cap the points (ui/game/dayClock.js)
    DayClock.sync(this);
    // ...and the top bar shows what is left of them, on every map (ui/apChip.js: DOM only on change)
    updateAPChip(this.player);
    // ...and beside them, how you travel overland (ui/travelModeChip.js: DOM only on change)
    updateTravelChip(this);
    // ...and the street map's hotbar follows the packs, whatever put goods in or took them out
    // (ui/hotbar.js: redraws only when PlayerInventory.stamp changes)
    Hotbar.sync(this);
    // Things adrift on the rivers: the world carries them on; on a street map the current
    // does, cell by cell, at the map's pace (ui/innerMapRiverDrift.js)
    const _driftSpeed = Number.isFinite(this.timeSpeed) ? this.timeSpeed : 1;
    InnerMapRiverDrift.update(this, InnerMap.active ? deltaTime * (_driftSpeed === 3 ? 4 : _driftSpeed) : deltaTime);
    // Your fish traps on this street map: brought up to the hour, a poacher seen off (ui/innerMapFishTraps.js)
    if (InnerMap.active) InnerMapFishTraps.update(this);
    // The harbour and the river at work on this street map: who is where this hour (ui/innerMapPort.js)
    if (InnerMap.active) InnerMapPort.update(this);
    // The foul wells marked on the street map read this game's world (ui/innerMapLayers/wells.js)
    if (InnerMap.active) setWellsGame(this);
    // Building by hand: the mode kept to the open air, the work's chain (ui/innerMapHandBuild.js)
    if (InnerMap.active || InnerMapHandBuild.active) InnerMapHandBuild.update(this);
    // The torch or lantern you carry: burning down by the clock, its light, the fish drawn to it (ui/innerMapTorchlight.js)
    InnerMapTorchlight.update(this);
    // Hiding in cover on the street map, being spotted, those lying in wait (ui/innerMapHiding.js)
    InnerMapHiding.update(InnerMap.active ? deltaTime * (Number.isFinite(this.timeSpeed) ? (this.timeSpeed === 3 ? 4 : this.timeSpeed) : 1) : deltaTime, this);
    // Off the inner map a winded diver still gets their breath back (ui/innerMapDiving.js)
    if (!InnerMap.active && this.player && this.player.breathRecovery) InnerMapDiving.recoverOnSurface(deltaTime, this);
    // Off the street map you are out of your rowboat (not between two maps of a river: ui/innerMapRowboat.js)
    if (!InnerMap.active && InnerMap._aboardBoat) InnerMapRowboat.update(deltaTime, this);
    // Off the street map the rain's sound falls silent (ui/innerMapWeather.js)
    if (!InnerMap.active) InnerMapWeather.offMap();
    // The room's sound indoors, the street ducked meanwhile; silent outside, paused, in the settings
    // (ui/innerMapInteriorSound.js)
    InteriorAmbience.update(this, deltaTime);
    // What the world sounds like here: the music's mood, the ambience beds by place, hour, season and
    // weather, footsteps by the ground underfoot, doors, blows (ui/soundscape.js)
    Soundscape.update(this, deltaTime);

    // What people wear follows the world's year (world/eraWardrobe.js: a no-op unless it changed)
    InnerMapCharacters.setYear(this.world ? this.world.year : null);

    // -- Inner Map Mode --
    if (InnerMap.active) {
        // The world camera shares the canvas; keep it from panning in here
        this.camera.locked = true;
        try {
        this.innerMapCamera.update(deltaTime);
        this.innerMapCamera.precomputeFrame();

        // Apply time speed multiplier for inner map simulation
        // speed 0 = paused, 1 = normal, 2 = fast (2×), 3 = ultra (4×)
        const innerSpeed = Number.isFinite(this.timeSpeed) ? this.timeSpeed : 1;
        const simDelta = deltaTime * (innerSpeed === 3 ? 4 : innerSpeed);
        // The fires, smoke and turning wheels run at their own pace while time runs, and stop when paused
        // (ui/innerMapLayers/ambient.js)
        InnerMapRenderer.tickAmbient(deltaTime, innerSpeed);

        // Update inner map hover
        const hasMouse = this.mouseX !== null && this.mouseY !== null;
        InnerMapRenderer._hoveredInnerHex = hasMouse
            ? InnerMapRenderer.getInnerHexAtScreen(this.mouseX, this.mouseY, this.innerMapCamera)
            : null;
        InnerMapRenderer._mouseX = this.mouseX;
        InnerMapRenderer._mouseY = this.mouseY;

        // Update time system (1 hour per real minute) — not while a battle is fought on this map:
        // it runs on its own clock and moves the day on by its hours when it ends (ui/innerMapBattle.js)
        const prevHour = InnerMap.timeOfDay;
        const timeResult = InnerMapBattle.active ? null : InnerMap.updateTime(simDelta);

        // ── Hourly needs decay ──
        if (InnerMap.timeOfDay > prevHour && this.player && this.player.needs) {
            const context = {
                insideBuilding: !!InnerMap._insideBuilding,
                isNight: InnerMap.timeOfDay >= 21 || InnerMap.timeOfDay < 6,
                isRaining: !!(InnerMap._weather && InnerMap._weather.type === 'rain'),
                inOwnHouse: false,
            };
            // Check if inside player's own house
            if (InnerMap._insideBuilding && this.player.houses) {
                context.inOwnHouse = this.player.houses.some(h =>
                    h.q === this.player.q && h.r === this.player.r);
            }
            // Any building of the player's, and how well they've furnished it (world/innerMap/furnishing.js)
            if (InnerMap._insideBuilding && InnerMap.isOwnHome && InnerMap.isOwnHome()) {
                context.inOwnHouse = true;
                context.homeComfort = InnerMap.homeComfort();
                // (its flowers, books and paintings lift the spirits: capped, data/furniture.json decorCap)
                if (InnerMap.homeCheer) context.homeCheer = InnerMap.homeCheer();
            }
            // Decay once per hour that passed
            const hoursPassed = InnerMap.timeOfDay - prevHour;
            for (let i = 0; i < hoursPassed; i++) {
                this.player.decayNeedsPerHour(context);
            }
            // Check for low-need warnings
            this._checkNeedWarnings();
        }

        // Midnight: the turn ends by itself and the clock runs on from 12:01 AM
        // (endDay sees the rollover and doesn't wake you at 8 — ui/game/endDay.js)
        if (timeResult === 'day_ended' && !this._innerMapDayEndShown && !this.isProcessingTurn) {
            this._innerMapDayEndShown = true;
            this._midnightRollover = true;
            this._endDayConfirmed = true;
            this.endDay();
            if (!this.isProcessingTurn) {
                // (the day couldn't end — dead, or between lives: leave the clock at midnight)
                this._midnightRollover = false;
                this._endDayConfirmed = false;
            }
        }

        // The top bar's date, with the inner map's hour (ui/ui/hud.js _topBarDate)
        if (this.ui && typeof this.ui._topBarDate === 'function') this.ui._topBarDate(this.world);

        // Update toolbar: show/hide "Exit Building" button
        this._updateBuildingExitButton();

        // May the player take to the water (player/swimming.js; world/innerMap/swimming.js)?
        const swimOk = Swimming.canSwim(this.player);
        InnerMap._swimAllowed = swimOk.ok || InnerMap.isPlayerSwimming(); // (already in: always on to the shore)
        InnerMap._swimRefusal = swimOk.ok ? null : swimOk.reason;
        InnerMap._swimSpeedBonus = Swimming.speedBonus(this.player);
        // On horseback the horse decides: it swims you over, or won't (ui/innerMapHorseSwim.js)
        InnerMapHorseSwim.gate(this);

        // Up and down the crags' faces; the body skills' level-ups told (ui/innerMapClimbing.js)
        InnerMapClimbing.update(simDelta, this);
        // WASD / the arrow keys walk the street map (ui/innerMapKeys.js); not in a battle on it
        if (!InnerMapBattle.active) InnerMapKeys.update(this, this.innerMapCamera && this.innerMapCamera.keys);
        // Following the road (ui/innerMapRoadWalk.js): a takeover noticed, the road taken up across an edge
        if (!InnerMapBattle.active) InnerMapRoadWalk.update(this);
        // Update player walking animation
        const preQ = InnerMap.playerInnerQ, preR = InnerMap.playerInnerR;
        // (held while the day turns across frames at midnight: ui/game/dayTurn.js)
        const playerStepResult = this._dayTurning ? null : InnerMap.updatePlayer(simDelta);
        // A stroke through the water: tiredness, the cold, a wash, going under
        if (InnerMap.playerInnerQ !== preQ || InnerMap.playerInnerR !== preR) {
            _swimStep(this);
            InnerMapClimbing.onStep(this);
        }
        // The current takes a swimmer: down the river, along the sea (world/innerMap/currents.js)
        _currentStep(this, simDelta);
        // The season on the street: a new day's ground, the ice underfoot, the fair or the fire told (ui/innerMapSeasons.js)
        InnerMapSeasons.update(this, simDelta);
        // The weather on the street hour by hour: rain, mud, puddles, getting wet, the storm's thunder (ui/innerMapWeather.js)
        InnerMapWeather.update(this, simDelta);
        // Wilderness encounters come into sight a few paces off (player/wilds.js)
        if (InnerMap._playerWalking || playerStepResult) {
            for (const e of InnerMap.spotWildEncounters(6)) {
                this.ui.showNotification(`${e.icon} ${e.name}`, `${e.description} (walk to it, or select it and Examine)`, 'info');
            }
        }
        if (playerStepResult) {
            if (playerStepResult.moved) {
                // (No tile panel on every step: it only cluttered the street view)
                const arrivedTile = InnerMap.getTile(InnerMap.playerInnerQ, InnerMap.playerInnerR);

                if (playerStepResult.encounter) {
                    this._showEncounterNotification(playerStepResult.encounter);
                } else if (arrivedTile && arrivedTile.encounter && arrivedTile.encounter.slot != null) {
                    // Walking onto an encounter already spotted from afar
                    this._showEncounterNotification(arrivedTile.encounter);
                }

                // ── Up or down the stairs, walking onto them (world/innerMap/floors.js) ──
                if (arrivedTile && InnerMap._insideBuilding && arrivedTile._stairs && playerStepResult.arrived && typeof this._takeStairs === 'function') {
                    this._takeStairs(arrivedTile._stairs.to);
                }

                // ── Auto-enter building when stepping on a door tile ──
                // Only triggers on tiles with an explicit _doorMarker set by the building editor.
                if (arrivedTile && !InnerMap._insideBuilding && arrivedTile._doorMarker) {
                    const autoEnterBuilding = InnerMap.getBuildingAt(arrivedTile._doorMarker.anchorQ, arrivedTile._doorMarker.anchorR);
                    if (autoEnterBuilding && typeof InnerMap.enterBuilding === 'function') {
                        InnerMap.cancelPlayerWalk();
                        InnerMap._pendingInteraction = null;
                        InnerMap._pendingAction = null;
                        InnerMap._pendingCombat = null;
                        InnerMap._pendingDialog = null;
                        const success = InnerMap.enterBuilding(autoEnterBuilding, this);
                        if (success) {
                            if (typeof this._configureInnerMapCamera === 'function') {
                                this._configureInnerMapCamera('interior');
                            } else if (this.innerMapCamera) {
                                const tileSize = InnerMapRenderer.tileSize;
                                const innerPixelWidth = tileSize * InnerMap.width;
                                const innerPixelHeight = tileSize * InnerMap.height;
                                this.innerMapCamera.setWorldBounds(0, innerPixelHeight);
                                const canvasW = this.canvas.width;
                                const canvasH = this.canvas.height;
                                const fitZoom = Math.min(canvasW / innerPixelWidth, canvasH / innerPixelHeight);
                                const zoomLevel = (Number.isFinite(fitZoom) && fitZoom > 0) ? fitZoom * 0.9 : 1.5;
                                this.innerMapCamera.minZoom = Math.max(0.5, zoomLevel * 0.6);
                                this.innerMapCamera.maxZoom = Math.max(this.innerMapCamera.minZoom + 0.5, zoomLevel * 2.5);
                                this.innerMapCamera.zoom = zoomLevel;
                                this.innerMapCamera.targetZoom = zoomLevel;
                                const pWorld = InnerMap.getPlayerWorldPos();
                                this.innerMapCamera.centerOn(pWorld.x, pWorld.y);
                                this.innerMapCamera.precomputeFrame();
                            }
                            this.ui.showNotification(`🚪 Entered ${autoEnterBuilding.name}`, `You step inside ${autoEnterBuilding.name}. Press ESC or click "Exit" to leave.`, 'info');
                        } else if (InnerMap._entryRefused) {
                            // Turned away at a lord's door (world/innerMap/seats.js): back off the step
                            const no = InnerMap._entryRefused;
                            InnerMap._entryRefused = null;
                            const back = InnerMap._findPassableAdjacentTile(autoEnterBuilding.q, autoEnterBuilding.r);
                            if (back) { InnerMap.playerInnerQ = back.q; InnerMap.playerInnerR = back.r; }
                            const who = no.by ? `${no.by.name}, ${no.by.roleTitle || 'Guard'}` : autoEnterBuilding.name;
                            this.ui.showNotification(no.by ? `💂 ${who}` : '🚪 Barred', no.by ? `"${no.text}"` : no.text, 'warning');
                        }
                    }
                }

                // ── Trigger pending object interaction on arrival ──
                if (playerStepResult.arrived && InnerMap._pendingInteraction) {
                    const pi = InnerMap._pendingInteraction;
                    const piDef = typeof CustomObjects !== 'undefined' ? CustomObjects.getDef(pi.defId) : null;
                    InnerMap._pendingInteraction = null;
                    if (Gathering.skillFor(piDef) && Gathering.tooSpent(this.player)) {
                        this.ui.showNotification('😮‍💨 Spent', 'You are too tired for that work. Eat and sleep first.', 'warning');
                    } else InnerMap.startInteraction(pi.anchorQ, pi.anchorR, pi.defId,
                        InnerMap._computeObjectDamage(this.player, piDef));
                    // Face the object
                    const dir = InnerMap.getDirectionTowardObject(pi.anchorQ, pi.anchorR, piDef);
                    InnerMapRenderer._playerFacing = dir;
                }
                // ── Use the furniture / object the player walked over to ──
                if (playerStepResult.arrived && InnerMap._pendingAction) {
                    InnerMap.runPendingAction();
                } else if (playerStepResult.arrived && !InnerMap._pendingInteraction && !InnerMap._pendingCombat) {
                    // ── Walked (or swam) to the map's edge: on into the next hex's map ──
                    _crossEdge(this);
                }
                // ── Trigger pending NPC combat on arrival ──
                if (playerStepResult.arrived && InnerMap._pendingCombat) {
                    const pc = InnerMap._pendingCombat;
                    InnerMap._pendingCombat = null;
                    if (pc.type === 'npc' && typeof InnerMapCombat !== 'undefined') {
                        const targetNpc = InnerMap.npcs && InnerMap.npcs.find(n => n.id === pc.npc.id);
                        if (targetNpc) InnerMapCombat._beginNPCAttack(pc.game || this, targetNpc);
                    }
                }
                // ── Trigger pending NPC dialog on arrival ──
                if (playerStepResult.arrived && InnerMap._pendingDialog) {
                    const pd = InnerMap._pendingDialog;
                    InnerMap._pendingDialog = null;
                    if (pd.npc) {
                        // Face the NPC
                        const dir = InnerMap.getDirectionToward(pd.npc.q, pd.npc.r);
                        InnerMapRenderer._playerFacing = dir;
                        NpcDialog.open(pd.game || this, pd.npc);
                    }
                }
            } else if (playerStepResult.blocked) {
                InnerMap._pendingInteraction = null;
                InnerMap._pendingAction = null;
                InnerMap._pendingCombat = null;
                // Unfreeze NPC if dialog walk was blocked
                if (InnerMap._pendingDialog) {
                    const pd = InnerMap._pendingDialog;
                    InnerMap._pendingDialog = null;
                    if (pd.npc) {
                        pd.npc._dialogFrozen = false;
                        if (pd.npc.state === 'dialog') {
                            pd.npc.state = 'idle';
                            pd.npc.idleTimer = 1;
                        }
                    }
                }
                if (playerStepResult.climbRefused) this.ui.showNotification('⛰️ Can\'t Climb', InnerMapClimbing._refusal || 'That face is too much for you now.', 'warning');
                else this.ui.showNotification('Blocked', 'Path blocked — impassable terrain!', 'error');
            }
        }

        // ── Update active object interaction ──
        const interactionResult = InnerMap.updateInteraction(simDelta);
        // The chips and leaves of the blows, the trees coming down (ui/innerMapFelling.js)
        InnerMapFelling.update(simDelta);
        // The town's woodcutters at their trees (world/innerMap/townWoodcutters.js): the same chips,
        // shudder and fall, heard only near enough
        if (InnerMap._chopEvents && InnerMap._chopEvents.length) {
            for (const ev of InnerMap._chopEvents) {
                const evDef = CustomObjects.getDef(ev.defId);
                const quiet = Math.max(Math.abs(ev.q - InnerMap.playerInnerQ), Math.abs(ev.r - InnerMap.playerInnerR)) > 16;
                if (ev.kind === 'hit') InnerMapFelling.onHit(ev.q, ev.r, evDef, ev.cutterQ, ev.cutterR, quiet);
                else if (ev.kind === 'felled') InnerMapFelling.onFelled(evDef, ev.q, ev.r, 0, null, quiet);
                else if (ev.kind === 'broken') InnerMapFelling.onBroken(ev.q, ev.r, ev.defId, quiet);
            }
            InnerMap._chopEvents.length = 0;
        }
        for (const landed of InnerMap.updateFelling(simDelta)) InnerMapFelling.onLanded(landed);
        // stumps sprouting and saplings grown into trees as the day turns (world/innerMap/felling.js _regrowLive)
        if (InnerMap._regrown && InnerMap._regrown.length) {
            for (const g of InnerMap._regrown) InnerMapFelling.onRegrow(g.q, g.r, g.defId);
            InnerMap._regrown.length = 0;
        }
        if (interactionResult && interactionResult.hit && typeof InnerMapCombat !== 'undefined') {
            // Spawn floating damage number over object on each swing
            // (the felling blow ends the interaction: the result carries the object then)
            const ia = InnerMap._activeInteraction || (interactionResult.felled ? interactionResult : null);
            if (ia) InnerMapCombat.onObjectHit(ia.anchorQ, ia.anchorR, interactionResult.damage, interactionResult.healthPct);
            // Smashing the town's things: the street sees, the watch comes (ui/innerMapReactions.js)
            if (ia) InnerMapReactions.onVandalism(this, ia.anchorQ, ia.anchorR, ia.defId);
            // A blow at a tree or a rock: tiring work, and Woodcutting / Mining practice (player/gathering.js)
            const hitDef = ia && CustomObjects.getDef(ia.defId);
            const sw = hitDef && Gathering.swing(this.player, hitDef);
            if (sw && sw.levelUp) this.ui.showNotification(`${sw.levelUp.icon} ${sw.levelUp.name} Improved`, sw.levelUp.text, 'success');
            // ...and hours of it: each blow takes its time on the clock (a tree is a morning's work, not a moment's)
            if (sw && sw.minutes > 0) InnerMap.passHours(sw.minutes / 60);
            // Worn out: the work stops, the tree left standing as it is (its cuts stay)
            if (sw && InnerMap._activeInteraction && Gathering.tooSpent(this.player)) {
                InnerMap._activeInteraction = null;
                this.ui.showNotification('😮‍💨 Spent', 'You are too tired to swing again. Eat and sleep, then come back to it.', 'warning');
            }
            // chips fly, the crown shudders and sheds, the axe knocks
            if (ia) InnerMapFelling.onHit(ia.anchorQ, ia.anchorR, hitDef, InnerMap.playerInnerQ, InnerMap.playerInnerR);
        }
        if (interactionResult && interactionResult.completed) {
            if (interactionResult.nonDestructive) {
                // Non-destructive interaction (sitting, emoting) — no resource, no removal
            } else if (interactionResult.wreck) {
                // A ship struck down: she breaks up, her salvage floats free (world/innerMap/harbour.js);
                // your own ship leaves your fleet, her hold in the crates (systems/ships.js wreckShip)
                const w = interactionResult.wreck;
                let cargo = null;
                let lost = null;
                if (w.object && w.object.playerShip) {
                    const res = Ships.wreckShip(this.player, w.object.playerShip, this.world);
                    if (res.success) { cargo = res.cargo; lost = res.ship; }
                }
                // (a harbour ship is one of the port's real hulls, settlement.fleet: wrecked, she leaves it,
                // and her timbers float free once — a hull the fleet no longer has leaves no wreck)
                let hullOk = true;
                if (w.object && w.object.harbour && !(w.object && w.object.playerShip)) {
                    const at = InnerMap.currentWorldTile;
                    const hs = at ? (this.world.getTile(at.q, at.r) || {}).settlement : null;
                    const fleet = hs ? Ships._fleetOf(hs) : null;
                    hullOk = !!(fleet && fleet.n >= 1);
                    if (hullOk) { fleet.n -= 1; if (fleet.hulls.length) fleet.hulls.pop(); }
                }
                // (a boarding's enemy hull alongside is a real one: a pirate band's (RoverBands.loseShip) or a
                // realm's warship (a point of its fleet, sunk — its men reckoned by systems/navyHands.js);
                // a hull they no longer have breaks up into nothing, and each breaks up once)
                if (w.object && w.object.pirateShip) {
                    if (w.object.realm != null) {
                        const k = typeof this.world.getKingdom === 'function' ? this.world.getKingdom(w.object.realm) : null;
                        hullOk = !!(k && k.navy && (k.navy.strength || 0) >= 1);
                        if (hullOk) { k.navy.strength -= 1; k.navy.sunk = (k.navy.sunk || 0) + 1; }
                    } else {
                        const st = this.player && this.player.seaRoving;
                        const band = st ? RoverBands.of(st, w.object.band && w.object.band !== 'nameless' ? w.object.band : null) : null;
                        hullOk = !!(band && RoverBands.loseShip(band));
                    }
                    w.object.band = null; w.object.realm = null; w.object.pirateShip = false;
                }
                const rolled = hullOk ? InnerMap.scatterWreck(w, { cargo }) : [];
                // (a crate and a strongbox are what she really held — her hold, the water's wreck pool, her
                // owners' purse — none there, none floats: systems/groundGoods.js wreckSalvage)
                const wt = InnerMap.currentWorldTile;
                const pieces = wt ? GroundGoods.wreckSalvage(this.world, wt.q, wt.r, rolled, { cargo, town: w.object && w.object.harbour ? (this.world.getTile(wt.q, wt.r) || {}).settlement || null : null }) : rolled;
                for (const p of rolled) if (!pieces.includes(p)) { const t = InnerMap.getTile(p.q, p.r); if (t && t.groundItem === p.item) delete t.groundItem; }
                // ...kept by the world, not the street map: they last past its redrawing, and others may haul them in
                // (a strongbox is the swimmer's alone, and sinks in time: ui/innerMapGroundGoods.js lay, systems/groundGoods.js)
                for (const p of pieces) {
                    const t = InnerMap.getTile(p.q, p.r);
                    const gi = t && t.groundItem;
                    if (!gi || gi.pileId) continue;
                    const label = String(gi.name || '').replace(/ ×\d+$/, '');
                    delete t.groundItem;
                    if (!InnerMapGroundGoods.lay(this, t, gi.itemId, gi.quantity || 1, { kind: 'salvage', by: 'wreck', byName: (w.object && w.object.label) || 'a wreck', src: 'salvage', label, icon: gi.icon, salvage: gi.salvage, gold: gi.gold || 0 })) t.groundItem = gi;
                }
                const name = lost ? `the ${lost.name}` : (w.object && w.object.label) || 'the ship';
                this.ui.showNotification(lost ? '⚓ Your Ship Is Lost' : '💥 Wrecked',
                    `${name.charAt(0).toUpperCase()}${name.slice(1)} breaks up.${pieces.length ? ` ${pieces.length} pieces of wreckage float free — swim out and haul them in.` : ''}`,
                    lost ? 'warning' : 'info');
                if (lost) this.ui.updateStats(this.player, this.world);
            } else if (interactionResult.resource) {
                const resType = interactionResult.resource.type;
                // Felled or broken: extra logs or stone, a rarer find in the rock, and the practice (player/gathering.js)
                const wt = InnerMap.currentWorldTile;
                const gotDef = CustomObjects.getDef(interactionResult.defId);
                const got = Gathering.felled(this.player, gotDef, interactionResult.resource,
                    wt && wt.terrain ? wt.terrain.id : null, InnerMap.season, wt || null);
                // the creak as it goes, the XP over the stump (ui/innerMapFelling.js)
                if (got.skill === 'woodcutting') InnerMapFelling.onFelled(gotDef, interactionResult.anchorQ, interactionResult.anchorR, got.xp);
                const resAmt = got.skill ? got.amount : (interactionResult.resource.amount || 1);
                let gathered = true;
                if (resType === 'gold') {
                    // (gold out of the rock was in no purse: found, on the books)
                    PlayerCoin.found(this.world, this.player, resAmt, 'minedGold', 'exploration');
                } else {
                    gathered = PlayerInventory.addItem(this.player, resType, resAmt).success;
                }
                // Format resource name for display
                const displayName = resType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                const bonus = (got.extra ? ` (${got.extra} more for a practised hand)` : '')
                    + (got.campExtra ? ` (${got.campExtra} more from your ${got.camp.name})` : '');
                // What else came of it: the branches for firewood, resin, fruit in season, a bees' nest (fellGives)
                const more = [];
                for (const g of got.gives || []) {
                    const ok = PlayerInventory.addItem(this.player, g.item, g.qty).success;
                    const gName = g.item.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                    more.push(ok ? `+${g.qty} ${gName}` : `${g.qty} ${gName} (no room)`);
                }
                const extras = more.length ? `, ${more.join(', ')}` : '';
                const tool = got.tool ? ` Your ${got.tool.name} made short work of it.` : '';
                const felledTitle = gotDef && gotDef.topples ? `🌲 ${gotDef.name || 'Tree'} Felled` : gotDef && gotDef.objectType === 'stump' ? '🌲 Stump Grubbed Out' : 'Gathered';
                if (gathered) {
                    this.ui.showNotification(felledTitle, `+${resAmt} ${displayName}${bonus}${extras}.${tool}`, 'success');
                } else {
                    this.ui.showNotification('Packs Full', `${resAmt} ${displayName} left on the ground. ${PlayerInventory.fullMessage(this.player)}`, 'warning');
                }
                if (got.rare) {
                    const rName = got.rare.item.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                    const ok = PlayerInventory.addItem(this.player, got.rare.item, got.rare.qty).success;
                    this.ui.showNotification('⛏️ A Find in the Rock', ok ? `+${got.rare.qty} ${rName}` : `${got.rare.qty} ${rName}, but your packs are full.`, ok ? 'success' : 'warning');
                }
                for (const up of got.levelUps) this.ui.showNotification(`${up.icon} ${up.name} Improved`, up.text, 'success');
            } else {
                this.ui.showNotification('Cleared', 'Object removed.', 'info');
            }
            // Clear selection if it was this object
            if (InnerMapRenderer._selectedObject &&
                InnerMapRenderer._selectedObject.anchorQ === interactionResult.anchorQ &&
                InnerMapRenderer._selectedObject.anchorR === interactionResult.anchorR) {
                InnerMapRenderer._selectedObject = null;
            }
        }

        // Follow the player with the camera — but a room that fits on the screen
        // is shown whole, centred (or its top rows hide under the top bar)
        const pWorld = InnerMap.getPlayerWorldPos();
        const cam = this.innerMapCamera;
        const Tz = InnerMapRenderer.tileSize * cam.zoom;
        const roomFits = InnerMap._insideBuilding && this.canvas
            && InnerMap.width * Tz <= this.canvas.width * 0.9 && InnerMap.height * Tz <= this.canvas.height * 0.68;
        if (roomFits) {
            const Ts = InnerMapRenderer.tileSize;
            // (a touch below centre: the bottom bar covers more of the screen than the top)
            // centred in the band clear of the bars (the top bar ~7%, the hotbar and day panel from ~75%)
            cam.follow(InnerMap.width * Ts / 2, InnerMap.height * Ts / 2 + (0.5 - 0.41) * this.canvas.height / cam.zoom);
        } else if (InnerMapBattle.active) {
            // A battle on this ground: the camera over the field, panned with WASD / the arrows
            const bc = InnerMapBattle.cameraTarget();
            cam.follow(bc.x, bc.y);
        } else {
            cam.follow(pWorld.x, pWorld.y);
        }

        // Update NPCs
        InnerMap.updateNPCs(simDelta);
        // The town scenes' sounds: the smith's anvil, the church bell (world/innerMap/townScenes.js)
        if (InnerMap._sceneSounds && InnerMap._sceneSounds.length) {
            for (const snd of InnerMap._sceneSounds.splice(0)) {
                try { audioManager.playSFX(snd.kind, snd.q != null ? { q: snd.q, r: snd.r, far: 26 } : null); } catch { /* sound is best-effort */ }
            }
        }
        // The deer graze, wander and bolt (world/innerMap/animals.js)
        InnerMapAnimals.update(simDelta, this);

        // ── Update combat system (NPC attacks, float numbers, hit flashes) ──
        if (typeof InnerMapCombat !== 'undefined') {
            InnerMapCombat.update(simDelta, this);
            // Townsfolk at each other: tavern brawls, grudges, the watch (ui/innerMapBrawls.js)
            InnerMapBrawls.update(simDelta, this);
            InnerMapJail.update(this);
            InnerMapZones.update(this);
        }
        // Jobs done in person on the street map (ui/innerMapTasks.js)
        InnerMapTasks.update(simDelta, this);
        // A tournament's lists: the joust you ride, the melee, the knights' bouts you watch (ui/innerMapTournament.js)
        InnerMapTournament.update(simDelta, this);
        // Sweethearts' words, flowers, a ♥, a wedding at the church (ui/innerMapCourting.js)
        InnerMapCourting.update(simDelta, this);
        // A funeral walked to the churchyard; the town's word on a ruler who missed the holy day (ui/innerMapRites.js)
        InnerMapRites.update(simDelta, this);
        // The sick coughing and abed, the healer's round, a frightened town, mourners (ui/innerMapSickness.js)
        InnerMapSickness.update(simDelta, this);
        // A plague town: empty streets, boarded doors, masked healers, herb fires, the open grave (ui/innerMapPlague.js)
        InnerMapPlague.update(simDelta, this);
        // The realm's affairs in the streets: soldiers, the muster, the siege fires, crusaders, the preacher, banners (ui/innerMapTownWorld.js)
        InnerMapTownWorld.update(simDelta, this);
        // Children at play and at school, the old greying in the sun (ui/innerMapKin.js)
        InnerMapKin.update(simDelta, this);
        // Townsfolk talking about the player within earshot (ui/innerMapOverheard.js)
        InnerMapOverheard.update(simDelta, this);
        // Digging, filling in, burying (ui/innerMapDigging.js)
        InnerMapDigging.update(simDelta, this);
        // Goods on the ground as the world keeps them, and the finders who come for them (ui/innerMapGroundGoods.js)
        InnerMapGroundGoods.update(simDelta, this);
        // Someone senseless over your shoulder: through doors with you, waking, laid down (ui/innerMapCarry.js)
        InnerMapCarry.update(simDelta, this);
        // Handcarts and wagons: carters, the death cart, a caravan loading, the player's own (ui/innerMapCarts.js)
        InnerMapCarts.update(simDelta, this);
        // Your horse in your horse cart's shafts, you driving from the seat (ui/innerMapHitch.js)
        InnerMapHitch.update(simDelta, this);
        // The downed: bleeding out, the bound calling out, the buried alive (ui/innerMapDowned.js)
        InnerMapDowned.update(simDelta, this);
        // Under the water, scavenging the bottom (ui/innerMapDiving.js)
        InnerMapDiving.update(simDelta, this);
        // Aboard ship: the crew, the sea's events, boarders (ui/innerMapDeck.js)
        InnerMapDeck.update(simDelta, this);
        // Below decks: who is where at the hour, the hands' talk (ui/innerMapBelowDecks.js)
        InnerMapBelowDecks.update(simDelta, this);
        // A sea fight under sail around the deck (ui/innerMapSeaFight.js)
        InnerMapSeaFight.update(simDelta, this);
        // A battle on the field: its own clock (paused / 1× / 2× / 4×), not the day's (ui/innerMapBattle.js)
        InnerMapBattle.update(deltaTime, this);
        // The realm's household guard walking behind you (ui/innerMapEscort.js)
        // Your travelling companions, walking with you ahead of the guard (ui/innerMapCompanions.js)
        InnerMapCompanions.update(simDelta, this);
        // Your dog, cat, hawk and horse after them (ui/innerMapPets.js)
        InnerMapPets.update(simDelta, this);
        // Your horse through the fords and swimming the rivers: its strength spent and got back (ui/innerMapHorseSwim.js)
        InnerMapHorseSwim.update(simDelta, this);
        // Your hawk on the fist, flown at quarry (ui/innerMapHawk.js: after the pets, it takes the hawk over)
        InnerMapHawk.update(simDelta, this);
        // Your rowboats on the water, and you in one (ui/innerMapRowboat.js)
        InnerMapRowboat.update(simDelta, this);
        InnerMapEscort.update(simDelta, this);

        // Update light system from time of day
        if (typeof LightSystem !== 'undefined') {
            LightSystem.updateFromTime();
            LightSystem.collectLights(this.innerMapCamera);
        }

        // (whose House the works' flag shows, and the world whose meet day the square is dressed for)
        InnerMapMineYard.setPlayer(this.player);
        InnerMapRaceMeet.setWorld(this.world);
        // Render inner map
        InnerMapRenderer.render(this.renderer.ctx, this.canvas, this.innerMapCamera, deltaTime);
        InnerMapTasks.render(this.renderer.ctx, this.innerMapCamera, this.canvas);
        InnerMapDeck.renderHud(this.renderer.ctx, this.innerMapCamera, this.canvas);
        InnerMapSeaFight.renderHud(this.renderer.ctx, this.innerMapCamera, this.canvas);
        // A door's wipe / a fade when the place changed this frame (ui/screenTransition.js)
        ScreenTransition.update(this, InnerMap, deltaTime);
        ScreenTransition.draw(this.renderer.ctx, this.canvas);

        // Render minimap for inner map
        this.minimap.render();

        } catch (innerErr) {
            console.error('CRASH in inner map branch of gameLoop:', innerErr);
        }
        requestAnimationFrame((t) => this.gameLoop(t, loopId));
        return;
    }

    // While inner map is loading, skip world-map updates/rendering.
    if (this._enteringInnerMap) {
        requestAnimationFrame((t) => this.gameLoop(t, loopId));
        return;
    }

    // A throw anywhere below must not end the rAF chain (a frozen game);
    // log it and draw the next frame, as the inner-map branch does.
    try {
    // Follow the player unless the camera was panned away (drag, keys, minimap)
    this.camera.locked = false;
    if (this.camera.following) {
        const pos = this.renderer.getHexPixelPos(this.player.q, this.player.r);
        this.camera.follow(pos.x, pos.y);
    }
    this.camera.update(deltaTime);
    this.camera.precomputeFrame();

    // Update weather
    if (this.world && this.world.weather) {
        this.world.weather.update(deltaTime);
    }

    // Advance inner-map hour clock on the world map so time visibly progresses.
    // DISABLED: Inner map feature disabled
    // const speed = Number.isFinite(this.timeSpeed) ? this.timeSpeed : 1;
    // if (speed <= 0) {
    //     // paused — do nothing
    // } else if (!this.isProcessingTurn && this.player) {
    //     const simDelta = deltaTime * (speed === 3 ? 4 : speed);
    //     InnerMap._timeAccumulator += simDelta;
    //     if (InnerMap._timeAccumulator >= InnerMap.TIME_SCALE) {
    //         InnerMap._timeAccumulator -= InnerMap.TIME_SCALE;
    //         InnerMap.timeOfDay++;
    //     }
    //     // Update time cache for the player's current tile so the HUD reflects it
    //     const tileKey = `${this.player.q},${this.player.r}`;
    //     InnerMap._timeCache[tileKey] = {
    //         timeOfDay: InnerMap.timeOfDay,
    //         _timeAccumulator: InnerMap._timeAccumulator,
    //         dayEnded: InnerMap.dayEnded,
    //     };
    //     // When the clock hits 24, end the day and reset to 8 AM
    //     if (InnerMap.timeOfDay >= 24) {
    //         InnerMap.timeOfDay = 8;
    //         InnerMap._timeAccumulator = 0;
    //         InnerMap.dayEnded = false;
    //         this.endDay();
    //     }
    // }

    // Standing cheats (infinite movement, god mode) hold every frame
    if (this._cheats) this.ui.applyCheats();

    // Update player movement (not while the day is turning across frames: the journey
    // resumed in the morning sets off once the day is done, ui/game/dayTurn.js)
    if (this.player.isMoving && !this._dayTurning) {
        const moved = this.player.stepAlongPath(this.world, deltaTime);
        // Turned back at a town's gate shut against the plague (player/core/movement.js; ui/innerMapPlague.js)
        if (this.player.turnedAway) InnerMapPlague.turnedAway(this);
        // At the helm she struck the coast: a reef, shoals, a bar, fjord rocks (systems/seaPassage.js helmHex)
        if (this.player.seaNotes && this.player.seaNotes.length) {
            // (and the ferryman's crossing of a great river: systems/ports.js ferryStep)
            for (const n of this.player.seaNotes.splice(0)) this.ui.showNotification(`${n.icon} ${n.title || 'Struck!'}`, n.text, n.type || 'warning');
        }
        if (moved) {
            // The miles build Endurance: a level-up told (player/endurance.js)
            InnerMapClimbing.flushSkillUps(this);
            if (this._cheats && this._cheats.fullVision) this.ui.applyCheats(true);
            this.ui.updateStats(this.player, this.world);
            this.minimap.invalidate();

            // Check if arrived at destination
            if (!this.player.isMoving) {
                if (this.player.queuedPath) {
                    // Ran out of stamina mid-journey — auto-end day to continue
                    const dest = this.player.travelDestination;
                    const remaining = this.player.queuedPath.length - this.player.queuedPathIndex;
                    this.ui.showNotification('Resting for the Night',
                        `~${remaining} tiles remaining to destination. Press Escape to cancel.`, 'info');
                    this.endDay();
                } else {
                    this.onPlayerArrived();
                }
            }

            // Camera follows player while moving (unless panned away)
            if (this.camera.following) {
                const pos = this.renderer.getHexPixelPos(this.player.q, this.player.r);
                this.camera.follow(pos.x, pos.y);
            }
        } else if (!this.player.isMoving && this.player.queuedPath && !this.isProcessingTurn) {
            // Too spent for the next hex (or out of action points as you set out): the step queued
            // the way for tomorrow, so make camp and go on in the morning, as running out mid-step does
            const crossing = this.player.crossingStatus ? this.player.crossingStatus(this.world) : null;
            if (crossing && crossing.longHex) {
                // A hex of days (data/travel.json): camp on the way, go on in the morning
                const left = crossing.days - crossing.day;
                this.ui.showNotification(`⛺ Crossing ${crossing.name}`,
                    `Day ${crossing.day} of ${crossing.days}: you make camp on the way${left > 0 ? ` and go on at first light (${left} more day${left === 1 ? '' : 's'})` : ''}. Press Escape to turn back.`, 'info');
            } else if (this.player.autoChart) {
                this.ui.showNotification('🧭 Resting for the Night', 'You make camp and will go on charting in the morning. Press Escape to stop.', 'info');
            } else {
                const remaining = this.player.queuedPath.length - this.player.queuedPathIndex;
                this.ui.showNotification('🌙 Resting for the Night',
                    `You make camp and set off at first light: ~${remaining} tiles to go. Press Escape to cancel.`, 'info');
            }
            this.endDay();
        }
    }

    // Update hover hex
    this.updateHoveredHex();

    // Update stats display periodically (every ~0.5s) so clock is visible
    this._worldStatsTimer = (this._worldStatsTimer || 0) + deltaTime;
    if (this._worldStatsTimer >= 0.5) {
        this._worldStatsTimer = 0;
        this.ui.updateStats(this.player, this.world);
    }

    // Render
    this.renderer.render(deltaTime);
    // ...and the fade off the street map (ui/screenTransition.js)
    ScreenTransition.update(this, InnerMap, deltaTime);
    ScreenTransition.draw(this.renderer.ctx, this.canvas);

    // Render minimap (less frequently)
    this.minimap.render();

    } catch (worldErr) {
        console.error('CRASH in world map branch of gameLoop:', worldErr);
    }
    requestAnimationFrame((t) => this.gameLoop(t, loopId));
}

/** Snap the world camera back onto the player and follow them again */
export function recenterCamera() {
    if (!this.player || !this.renderer) return;
    const pos = this.renderer.getHexPixelPos(this.player.q, this.player.r);
    this.camera.centerOn(pos.x, pos.y);
    this.camera.following = true;
}

/**
 * Set up mouse/click handlers
 */
export function _clientToCanvas(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const safeW = rect.width || 1;
    const safeH = rect.height || 1;
    const scaleX = this.canvas.width / safeW;
    const scaleY = this.canvas.height / safeH;
    return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY,
    };
}

export function setupInputHandlers() {
    this.canvas.addEventListener('mousemove', (e) => {
        const p = this._clientToCanvas(e.clientX, e.clientY);
        this.mouseX = p.x;
        this.mouseY = p.y;
    });

    // Clear hover when the cursor leaves the canvas so no stale highlight sticks
    this.canvas.addEventListener('mouseleave', () => {
        this.mouseX = null;
        this.mouseY = null;
    });

    this.canvas.addEventListener('mousedown', (e) => {
        if (e.button === 0 || e.button === 2) {
            this.mouseDown = true;
            this.mouseDownButton = e.button;
            this.mouseDownTime = Date.now();
            this.mouseDownX = e.clientX;
            this.mouseDownY = e.clientY;
        }
    });

    // Mouse up
    this.canvas.addEventListener('mouseup', (e) => {
        if (this.mouseDown && e.button === this.mouseDownButton) {
            const dist = Math.hypot(e.clientX - this.mouseDownX, e.clientY - this.mouseDownY);
            const timeDiff = Date.now() - this.mouseDownTime;
            if (dist < 5 && timeDiff < 500) {
                const p = this._clientToCanvas(e.clientX, e.clientY);
                // Left click = show info, Right click = move
                if (e.button === 0) {
                    this.handleClick(p.x, p.y, 'left');
                } else if (e.button === 2) {
                    this.handleClick(p.x, p.y, 'right');
                }
            }
            this.mouseDown = false;
        }
    });

    // Prevent context menu on right-click
    this.canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        return false;
    });

    // Double-click for quick info
    this.canvas.addEventListener('dblclick', (e) => {
        const p = this._clientToCanvas(e.clientX, e.clientY);
        this.handleDoubleClick(p.x, p.y);
    });

    // Hold Shift to run on the street map (world/innerMap/movement.js reads InnerMap._runHeld)
    const setRun = (e) => { InnerMap._runHeld = !!e.shiftKey; };
    window.addEventListener('keydown', setRun, true);
    window.addEventListener('keyup', setRun, true);
    window.addEventListener('blur', () => { InnerMap._runHeld = false; });

    // Hold Alt on the street map: every building's storeys and roof drop to a ghost, the ground
    // plans, alleys and yards behind them showing (ui/innerMapLayers/buildingDepth.js). Alt alone
    // is bound to nothing else (other keys only skip themselves while it is down); kept from the
    // browser's menu, and let go when the window loses the keyboard (an Alt+Tab never sends the keyup)
    const setXray = (e) => {
        const on = !!e.altKey && !e.ctrlKey && !e.metaKey;
        if (e.key === 'Alt' && InnerMap.active) e.preventDefault();
        InnerMapRenderer._xrayHeld = on && InnerMap.active;
    };
    window.addEventListener('keydown', setXray, true);
    window.addEventListener('keyup', setXray, true);
    window.addEventListener('blur', () => { InnerMapRenderer._xrayHeld = false; });

    // Keyboard shortcut: M to cycle map modes
    window.addEventListener('keydown', (e) => {
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
        // Nothing to drive until a game is running (title/loading: no UI, world or player yet)
        if (!this.ui || !this.world || !this.player) return;
        // A battle on the field takes its keys first: select, orders, pause, pan (ui/innerMapBattle.js)
        if (InnerMapBattle.active && InnerMap.active && InnerMapBattle.key(this, e)) return;
        // Riding a pass in the lists: SPACE strikes (ui/innerMapTournament.js)
        if (InnerMap.active && InnerMapTournament.key(this, e)) return;
        // FPS counter: F3 (ui/fpsCounter.js), remembered in the settings
        if (e.key === 'F3') {
            e.preventDefault();
            const on = FpsCounter.toggle();
            const st = this.ui.loadSettings();
            st.showFps = on;
            this.ui.saveSettings(st);
            return;
        }
        // Cheats panel: ` or F9
        if (e.key === '`' || e.key === 'F9') {
            e.preventDefault();
            this.ui.toggleCheatsPanel();
            return;
        }
        // I: open or close the Inventory (ui/ui/inventoryPanel.js; not while typing, nor in a conversation)
        if (isInventoryKey(e) && !document.getElementById('npcDialogOverlay') && !document.getElementById('wildsEncounterOverlay')) {
            e.preventDefault();
            if (typeof this.ui.toggleInventoryPanel === 'function') this.ui.toggleInventoryPanel();
            return;
        }
        if (e.key === 'Escape' && this._hexPick && typeof this._hexPick.onCancel === 'function') {
            this._hexPick.onCancel();
            return;
        }
        if (e.key === 'Escape' && this._cheatTeleportArmed) {
            this._cheatTeleportArmed = false;
            this.ui.showNotification('🧪 Teleport', 'Cancelled', 'default');
            return;
        }
        // H: hide in cover or come out; F: spring on whoever passes within reach (ui/innerMapHiding.js)
        if (InnerMap.active && InnerMapHiding.key(this, e)) return;
        // L: shutter or light your lantern on the street map (ui/innerMapNight.js)
        if ((e.key === 'l' || e.key === 'L') && InnerMap.active && !e.ctrlKey && !e.metaKey && !e.altKey) {
            InnerMapNight.toggleLight(this);
            return;
        }
        // V: the next way to travel overland — on foot, riding, by cart (ui/travelModeChip.js)
        if ((e.key === 'v' || e.key === 'V') && !InnerMap.active && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat
            && !document.getElementById('npcDialogOverlay') && !document.getElementById('customPanel') && !document.getElementById('actionMenu')
            && !(e.target && /^(INPUT|TEXTAREA|SELECT)$/i.test(e.target.tagName || ''))) {
            cycleTravelMode(this);
            return;
        }
        // C: snap the world camera back to the player
        if ((e.key === 'c' || e.key === 'C') && !InnerMap.active && !e.ctrlKey && !e.metaKey) {
            this.recenterCamera();
        }
        if (e.key === 'm' || e.key === 'M') {
            const modes = ['normal', 'topo', 'flow', 'ores', 'political', 'religion', 'wealth', 'military', 'trade', 'prices', 'culture'];
            const current = this.renderer.mapMode;
            const idx = modes.indexOf(current);
            const next = modes[(idx + 1) % modes.length];
            this.ui.setMapMode(next);
        }
        // The trade map: G steps through the goods (Shift+G back)
        if ((e.key === 'g' || e.key === 'G') && this.renderer.mapMode === 'prices') {
            const id = this.renderer.cycleTradeMapGood(e.shiftKey ? -1 : 1);
            if (this.minimap) this.minimap.invalidate();
            this.ui.showNotification('📈 Trade Map', `Showing ${id}`, 'info');
        }
        // Backspace: back out of an open window (to the one before, or the tile's menu)
        if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && document.getElementById('customPanel')) {
            const t = e.target, tag = t && t.tagName;
            if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !(t && t.isContentEditable)) {
                e.preventDefault();
                if (this.ui.customPanelBack()) return;
            }
        }
        if (e.key === 'Escape') {
            // An open panel takes Escape first: close the topmost one rather
            // than also cancelling travel or leaving the inner map
            if (document.getElementById('actionMenu')) {
                ActionMenu.close();
                return;
            }
            const customPanel = document.getElementById('customPanel');
            if (customPanel) {
                // A locked panel (the death screen) closes only through its own buttons
                if (!customPanel._locked) this.ui.hideCustomPanel();
                return;
            }
            const openSide = ['characterPanel', 'kingdomPanel', 'hexInfoPanel'].find(id => {
                const el = document.getElementById(id);
                return el && !el.classList.contains('hidden');
            });
            if (openSide) {
                this.ui.hidePanel(openSide);
                return;
            }
            // Exit inner map mode
            if (InnerMap.active) {
                // If inside a building, exit the building first
                if (InnerMap._insideBuilding) {
                    InnerMapRenderer.closeContextMenu();
                    // (Re-sets the camera for the outer map; refuses in a locked cell)
                    this._leaveBuilding();
                    return;
                }
                this.exitInnerMap();
                return;
            }
            if (this.player && this.player.autoChart) this.stopAutoChart();
            if (this.player && (this.player.queuedPath || this.player.isMoving)) {
                this.player.cancelTravel();
                this.renderer.reachableHexes = this.player.getReachableHexes(this.world);
                this.ui.showNotification('Travel Cancelled', 'You stopped your journey.', 'default');
            }
        }
        // R key: rotate selected custom object (cycle rotation variants)
        if ((e.key === 'r' || e.key === 'R') && InnerMap.active) {
            const sel = InnerMapRenderer._selectedObject;
            let rotated = false;
            if (sel && typeof CustomObjects !== 'undefined') {
                const def = CustomObjects.getDef(sel.defId);
                if (def && def.rotationVariants && def.rotationVariants.length > 0) {
                    const tile = InnerMap.getTile(sel.anchorQ, sel.anchorR);
                    if (tile && tile.customObject) {
                        rotated = true;
                        const total = def.rotationVariants.length + 1; // +1 for default
                        tile.customObject.rotationIdx = ((tile.customObject.rotationIdx || 0) + 1) % total;
                    }
                }
            }
            // Nothing to turn: R follows the road, or stops (ui/innerMapRoadWalk.js)
            if (!rotated && !e.ctrlKey && !e.metaKey && !document.getElementById('npcDialogOverlay') && !document.getElementById('customPanel')) InnerMapRoadWalk.toggle(this);
        }
        // T key: cycle color variants on selected custom object
        if ((e.key === 't' || e.key === 'T') && InnerMap.active) {
            const sel = InnerMapRenderer._selectedObject;
            if (sel && typeof CustomObjects !== 'undefined') {
                const def = CustomObjects.getDef(sel.defId);
                if (def && def.colorVariants && def.colorVariants.length > 0) {
                    const tile = InnerMap.getTile(sel.anchorQ, sel.anchorR);
                    if (tile && tile.customObject) {
                        const total = def.colorVariants.length + 1; // +1 for default
                        tile.customObject.colorVariantIdx = ((tile.customObject.colorVariantIdx || 0) + 1) % total;
                    }
                }
            }
        }
    });
}

/**
 * Update the hovered hex based on mouse position
 */
export function updateHoveredHex() {
    if (!this.world) return;
    const hasMouse = this.mouseX !== null && this.mouseY !== null;
    this.renderer.hoveredHex = hasMouse ? this.renderer.getHexAtScreen(this.mouseX, this.mouseY) : null;
    this.renderer.mouseX = this.mouseX;
    this.renderer.mouseY = this.mouseY;
    this._updateHoverRoute();
}

/**
 * The trip to the hovered hex: its route (drawn with the nights' camps) and
 * how long it takes, for the label by the cursor. Worked out again only when
 * the hex, your place, the day or your strength changes.
 */
export function _updateHoverRoute() {
    const r = this.renderer;
    const h = r.hoveredHex;
    const p = this.player;
    if (!h || !p || p.isMoving || this.isProcessingTurn) {
        r.hoverRoute = null;
        r.hoverRouteLabel = '';
        this._hoverRouteKey = null;
        return;
    }
    const key = `${h.q},${h.r}|${p.q},${p.r}|${this.world.day}|${p.actionPoints}|${p.movementRemaining}|${p.boardedShip || ''}|${p.travelMode || ''}`;
    if (key === this._hoverRouteKey) return;
    this._hoverRouteKey = key;
    const tile = this.world.getTile(h.q, h.r);
    const est = tile && tile.explored && typeof p.travelEstimate === 'function' ? p.travelEstimate(this.world, h.q, h.r) : null;
    r.hoverRoute = est;
    r.hoverRouteLabel = !est ? ''
        : (est.days === 0 ? `${est.steps} hex${est.steps === 1 ? '' : 'es'}, today`
            : `${est.steps} hex${est.steps === 1 ? '' : 'es'}, ${est.days === 1 ? 'arrive tomorrow' : `${est.days + 1} days`}`)
            // The long crossings on the way (a mountain: 3 days)
            + ((est.crossings || []).length ? ` · ${est.crossings.slice(0, 2).map(c => `${c.name.replace(/^the /, '')} ${Math.ceil(c.days - 1e-6)}d`).join(', ')}${est.crossings.length > 2 ? '…' : ''}` : '')
            // How you go (on foot, riding, by cart: core/travelModes.js), and the horse when tired
            + (est.mode ? ` · ${est.mode.label}` : '')
            // A meal a night on the road, against what the packs hold (Player.travelEstimate foodShort)
            + (est.days > 0 && est.food != null ? ` · food ${Math.min(est.food, est.days)}/${est.days}` : '')
            + (est.foodShort ? ' ⚠' : '')
            // Tolls and fares on the way
            + (est.costs && est.costs.fees > 0 ? ` · ${est.costs.fees}g tolls` : '')
            // The way chosen can't be done (no horse, a lame one) or can't carry the load
            + (est.mode && est.mode.fellBack ? ' · ⚠ on foot' : '')
            + (est.mode && est.mode.overloaded ? ' · ⚠ overburdened' : '');
}

/**
 * Handle click on the map
 */
export function handleClick(screenX, screenY, button = 'left') {
    if (!this.world || !this.player) return;

    // Block clicks while inner map is loading
    if (this._enteringInnerMap) return;

    // Block clicks while NPC dialog is open
    if (NpcDialog.active) return;

    // -- Inner Map Mode clicks --
    if (InnerMap.active) {
        const innerHex = InnerMapRenderer.getInnerHexAtScreen(screenX, screenY, this.innerMapCamera);
        if (!innerHex) return;
        // A battle on the field: clicks select companies and give orders (ui/innerMapBattle.js)
        if (InnerMapBattle.active && InnerMapBattle.click(this, innerHex.q, innerHex.r, button, screenX, screenY)) return;
        // Riding a pass in the lists: a click strikes (ui/innerMapTournament.js)
        if (InnerMapTournament.click(this, button)) return;
        // Furnishing a home: clicks pick up and set down furniture (ui/innerMapFurnish.js)
        if (InnerMapFurnish.active && InnerMapFurnish.click(this, innerHex.q, innerHex.r, button)) return;
        // Building by hand: a click stakes out the thing in hand (ui/innerMapHandBuild.js)
        if (InnerMapHandBuild.active && InnerMapHandBuild.click(this, innerHex.q, innerHex.r, button)) return;

        if (button === 'left') {
            // ── Hotbar placement on left-click ──
            if (Hotbar.activeItemId) {
                Hotbar.useActiveItem(innerHex.q, innerHex.r);
                return;
            }

            InnerMapRenderer._selectedInnerHex = innerHex;
            InnerMapRenderer.closeContextMenu();
            const innerTile = InnerMap.getTile(innerHex.q, innerHex.r);
            const isPlayerTile = (innerHex.q === InnerMap.playerInnerQ && innerHex.r === InnerMap.playerInnerR);

            // ── Resolve custom object selection (anchor or footprint part) ──
            let objAnchor = null;
            if (innerTile) {
                if (innerTile.customObject) {
                    objAnchor = { anchorQ: innerHex.q, anchorR: innerHex.r, defId: innerTile.customObject.defId };
                } else if (innerTile.customObjectPart) {
                    const p = innerTile.customObjectPart;
                    const anchorTile = InnerMap.getTile(p.anchorQ, p.anchorR);
                    if (anchorTile && anchorTile.customObject) {
                        objAnchor = { anchorQ: p.anchorQ, anchorR: p.anchorR, defId: anchorTile.customObject.defId };
                    }
                }
            }
            InnerMapRenderer._selectedObject = objAnchor;

            // Always show context menu on left-click (terrain, objects, buildings)
            if (innerTile) {
                InnerMapRenderer.showContextMenu(this, innerHex.q, innerHex.r, screenX, screenY);
            }
        } else if (button === 'right') {
            // Right click = walk player to target tile (or interact with object)
            InnerMapRenderer.closeContextMenu();
            InnerMapRenderer._selectedObject = null;

            // Cancel any current walk / interaction
            InnerMap.cancelPlayerWalk();
            InnerMap._pendingInteraction = null;
            InnerMap._pendingAction = null;
            // (sat down: up, and the time sat settled — world/innerMap/furnitureUse.js)
            if (InnerMap._playerSeated) InnerMap.standPlayerUp();
            InnerMap._activeInteraction = null;

            // Unfreeze NPC if we were walking to talk
            if (InnerMap._pendingDialog) {
                const pd = InnerMap._pendingDialog;
                InnerMap._pendingDialog = null;
                if (pd.npc) {
                    pd.npc._dialogFrozen = false;
                    if (pd.npc.state === 'dialog') {
                        pd.npc.state = 'idle';
                        pd.npc.idleTimer = 1;
                    }
                }
            }

            // Check if the clicked tile has a custom object with a resource
            // AND the clicked tile is an interaction point on that object
            let objAnchorQ = null, objAnchorR = null, objDef = null;
            let clickedLocalCol = 0, clickedLocalRow = 0;
            const innerTile = InnerMap.getTile(innerHex.q, innerHex.r);
            if (innerTile) {
                if (innerTile.customObject) {
                    objAnchorQ = innerHex.q;
                    objAnchorR = innerHex.r;
                    clickedLocalCol = 0;
                    clickedLocalRow = 0;
                } else if (innerTile.customObjectPart) {
                    objAnchorQ = innerTile.customObjectPart.anchorQ;
                    objAnchorR = innerTile.customObjectPart.anchorR;
                    clickedLocalCol = innerHex.q - objAnchorQ;
                    clickedLocalRow = innerHex.r - objAnchorR;
                }
                if (objAnchorQ != null) {
                    const at = InnerMap.getTile(objAnchorQ, objAnchorR);
                    if (at && at.customObject && typeof CustomObjects !== 'undefined') {
                        objDef = CustomObjects.getDef(at.customObject.defId);
                    }
                }
            }

            // Only allow interaction if the clicked tile is an interactionPoint
            let clickedInteractTile = false;
            if (objDef && objDef.meta) {
                for (const m of objDef.meta) {
                    if (m.interactionPoint &&
                        m.localCol === clickedLocalCol &&
                        m.localRow === clickedLocalRow) {
                        clickedInteractTile = true;
                        break;
                    }
                }
            }

            if (objDef && objDef.resource && clickedInteractTile) {
                // ── Object interaction: walk to adjacent tile, then interact ──
                const adj = InnerMap.findAdjacentToObject(objAnchorQ, objAnchorR, objDef);
                if (adj) {
                    // If player is already at the adjacent tile, start immediately
                    if (Gathering.skillFor(objDef) && Gathering.tooSpent(this.player)) {
                        this.ui.showNotification('😮‍💨 Spent', 'You are too tired for that work. Eat and sleep first.', 'warning');
                    } else if (InnerMap.playerInnerQ === adj.q && InnerMap.playerInnerR === adj.r) {
                        InnerMap.startInteraction(objAnchorQ, objAnchorR, objDef.id,
                            InnerMap._computeObjectDamage(this.player, objDef));
                        // Face the object
                        const dir = InnerMap.getDirectionTowardObject(objAnchorQ, objAnchorR, objDef);
                        InnerMapRenderer._playerFacing = dir;
                    } else {
                        InnerMap._pendingInteraction = { anchorQ: objAnchorQ, anchorR: objAnchorR, defId: objDef.id };
                        const walkResult = InnerMap.movePlayerTo(adj.q, adj.r);
                        if (!walkResult.started) {
                            InnerMap._pendingInteraction = null;
                            this.ui.showNotification('Blocked', 'Cannot reach that object!', 'error');
                        }
                    }
                } else {
                    this.ui.showNotification('Blocked', 'Cannot reach that object!', 'error');
                }
            } else {
                // Normal walk
                const result = InnerMap.movePlayerTo(innerHex.q, innerHex.r);
                if (!result.started && !result.outOfBounds) {
                    this.ui.showNotification('Blocked', 'Cannot move there — impassable terrain!', 'error');
                }
            }
        }
        return;
    }

    const hex = this.renderer.getHexAtScreen(screenX, screenY);
    if (!hex) return;

    // A panel waiting on a map pick takes the click (the new life's town, ui/actionMenu/afterlife.js)
    if (this._hexPick && typeof this._hexPick.onPick === 'function') {
        if (button === 'left') this._hexPick.onPick(hex.q, hex.r);
        return;
    }

    // Cheats: an armed teleport takes the next map click
    if (this._cheatTeleportArmed) {
        this.ui.cheatTeleportTo(hex.q, hex.r);
        return;
    }

    const tile = this.world.getTile(hex.q, hex.r);
    if (!tile) return;

    // Dead and waiting (player/afterlife.js): the map can be looked at, not walked
    if (Afterlife.active(this.player)) {
        this.renderer.selectedHex = hex;
        this.ui.showHexInfo(tile, hex.q, hex.r);
        return;
    }

    // Left click = inspect the tile clicked (your own tile also opens the action menu);
    // only a right click moves
    if (button === 'left') {
        this.renderer.selectedHex = hex;
        this.ui.showHexInfo(tile, hex.q, hex.r);
        if (this.player.q === hex.q && this.player.r === hex.r) ActionMenu.show(this, tile);
        return;
    }

    // Right click = move
    if (button === 'right') {
        // Same rules the player's pathfinding uses (land vs. aboard a ship)
        const isAccessible = this.player._canEnterHex(hex.q, hex.r, this.world);

        // If clicking on an accessible, explored tile — try to move there
        if (isAccessible) {
            // Don't move if clicking current position
            if (hex.q === this.player.q && hex.r === this.player.r) {
                return;
            }

            // Under your parents' roof (player/parentage.js): grounded keeps you home;
            // beyond where they let you go is defiance, and you are told so
            const parents = Parentage.travelCheck(this.player, this.world, hex.q, hex.r);
            if (parents && parents.refused) {
                this.ui.showNotification('🔒 Grounded', parents.text, 'error');
                return;
            }
            if (parents && parents.warn) this.ui.showNotification('🧭 Your Parents', parents.text, 'warning');
            // An order to go elsewhere ends a survey in hand (ui/game/autoChart.js)
            this.stopAutoChart('You leave off charting to go elsewhere.');
            // The nights on the road, a meal each: the same reckoning as the hover route (Player.travelEstimate)
            const tripEst = typeof this.player.travelEstimate === 'function' ? this.player.travelEstimate(this.world, hex.q, hex.r) : null;
            const success = this.player.moveTo(hex.q, hex.r, this.world);
            if (success) {
                // Setting out brings the camera back to the player
                this.camera.following = true;
                // A long way round by land that water would cut short: a word on passage (systems/passage.js; on click only, the sea search is not cheap)
                if (tripEst && tripEst.days >= 6) {
                    let quick = null;
                    try { quick = Passage.suggest(this.world, this.player, hex, { landDays: tripEst.days + 1 }); } catch (e) { quick = null; }
                    if (quick && quick.text) this.ui.showNotification('⛵ Quicker by Water', quick.text, 'info');
                }
                // Check if low on food and at a settlement — offer auto-purchase
                const pathLen = tripEst ? tripEst.days : 0;
                const foodCount = this.player.getFoodCount();
                const currentTile = this.world.getTile(this.player.q, this.player.r);
                const atSettlement = currentTile && currentTile.settlement;

                if (foodCount < pathLen && atSettlement) {
                    // At a settlement with insufficient food — show buy modal
                    this._showFoodPurchaseModal(pathLen, foodCount, currentTile, hex);
                } else if (foodCount < pathLen) {
                    // Not at a settlement — just warn
                    const deficit = pathLen - foodCount;
                    if (foodCount === 0) {
                        this.ui.showNotification('⚠️ No Food!',
                            `You have no food! You will go hungry ${pathLen} night${pathLen === 1 ? '' : 's'} on the road. Buy food at a settlement.`, 'error');
                    } else {
                        this.ui.showNotification('⚠️ Low Food',
                            `You have ${foodCount} food for ${pathLen} nights on the road. You\'ll go hungry the last ${deficit}.`, 'error');
                    }
                }
                this.renderer.selectedHex = null;
                // Update reachable hexes
                this.renderer.reachableHexes = null;
            } else if (Passage.aboard(this.player)) {
                this.ui.showNotification('⛵ Aboard', 'You are aboard as a passenger: you go where the boat goes until it lands.', 'info');
            } else {
                // No way by land: passage by barge or ship, if one would take you (systems/passage.js)
                let sug = null;
                try { sug = Passage.suggest(this.world, this.player, hex, { landDays: null }); } catch (e) { sug = null; }
                if (sug && sug.text) this.ui.showNotification('⛵ No Road There', sug.text, 'info');
                else this.ui.showNotification('No Path', 'Cannot reach that location!', 'error');
            }
        } else {
            this.ui.showNotification('Cannot Move', 'That tile is not accessible!', 'error');
        }
    }
}

/**
 * Handle double-click — show detailed info or enter inner map
 */
export function handleDoubleClick(screenX, screenY) {
    if (!this.world) return;

    // Block clicks while inner map is loading
    if (this._enteringInnerMap) return;

    // Double-click in inner map selects the tile (no tile-info panel on the street map)
    if (InnerMap.active) {
        const innerHex = InnerMapRenderer.getInnerHexAtScreen(screenX, screenY, this.innerMapCamera);
        if (innerHex) InnerMapRenderer._selectedInnerHex = innerHex;
        return;
    }

    const hex = this.renderer.getHexAtScreen(screenX, screenY);
    if (!hex) return;

    const tile = this.world.getTile(hex.q, hex.r);
    if (!tile || !tile.explored) return;

    this.renderer.selectedHex = hex;
    this.ui.showHexInfo(tile, hex.q, hex.r);

    // If tile belongs to a kingdom, also show kingdom panel
    if (tile.kingdom) {
        const kingdom = this.world.getKingdom(tile.kingdom);
        if (kingdom) {
            this.ui.showKingdomInfo(kingdom);
        }
    }
}

// ═══════════════════════════════════════
// INNER MAP — Explore the interior of a world tile
// ═══════════════════════════════════════

/**
 * Enter the inner map for a given world tile
 */


/**
 * The current carries a swimmer on the street map: the river down its
 * course, the sea with the hex's ocean current; a better swimmer holds
 * against it (data/currents.json swim.skillResist). Told once a swim.
 */
let _seaCur = { key: null, cur: null };
function _currentStep(game, dt) {
    const at = InnerMap.currentWorldTile;
    const world = game.world;
    let sea = null;
    if (world && at) {
        const key = `${at.q},${at.r}|${world.generationParams && world.generationParams.seed}`;
        if (_seaCur.key !== key) _seaCur = { key, cur: OceanCurrents.near(world, at.q, at.r) };
        sea = _seaCur.cur;
    }
    const sw = OceanCurrents.config().swim || {};
    // (a swimming horse under you holds against it in its own way: ui/innerMapHorseSwim.js)
    const resist = InnerMapHorseSwim.carrying() ? InnerMapHorseSwim.resist()
        : game.player && !InnerMap._aboardBoat ? Swimming.practice(game.player) * (Number(sw.skillResist) || 0) : 0;
    const res = InnerMap.driftPlayer(dt, sea, resist);
    if (!InnerMap.isPlayerSwimming() && !InnerMap._aboardBoat) { game._currentTold = false; game._riverEdgeTried = null; return; }
    _riverEdgeStep(game);
    if (res && res.carried && !game._currentTold) {
        game._currentTold = true;
        if (res.kind === 'river' && InnerMap._aboardBoat) game.ui.showNotification('🛶 The Current', 'The oars rest and the river takes the boat downstream. Row to hold against it, or Tie Up at a bank.', 'info');
        else if (res.kind === 'river') game.ui.showNotification('🌊 The Current', 'The river takes you — it carries you downstream. Swim across it, or make for the bank.', 'info');
        else game.ui.showNotification('🌊 The Current', `The sea runs ${OceanCurrents.sideName(sea && sea.dir)} here and carries you with it.`, 'info');
    }
}

/**
 * Carried to the map's edge where the river runs off it: on with the river
 * into the next hex (ui/innerMapRiverEdge.js). Only drifting — a swim under
 * way to somewhere crosses by its own arrival. Tried once a cell: held at
 * the edge, the reason is told once, not every frame.
 */
function _riverEdgeStep(game) {
    if (!InnerMap.active || InnerMap._insideBuilding || game._crossingEdge || InnerMap._playerWalking) return;
    const q = InnerMap.playerInnerQ, r = InnerMap.playerInnerR;
    const side = edgeSide(q, r, InnerMap.width, InnerMap.height);
    const at = InnerMap.currentWorldTile;
    const key = side === null || !at ? null : `${at.q},${at.r}|${q},${r}`;
    // (just swum in upstream: not swept straight back out until clear of the edge)
    if (game._riverEdgeHold && (!at || game._riverEdgeHold !== `${at.q},${at.r}` || Math.min(q, r, InnerMap.width - 1 - q, InnerMap.height - 1 - r) > 2)) game._riverEdgeHold = null;
    if (game._riverEdgeHold) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (InnerMap.isPlayerSwimming() || InnerMap._aboardBoat) game._riverSwamAt = now;
    if (!key) { game._riverEdgeTried = null; return; }
    let out = isRiverSwim(InnerMap.tiles, q, r) && riverCarriesOut(InnerMap.currentAt(q, r), side);
    // (washed by the current into the river's own shallows at the very edge, a moment ago
    // still swimming, where it runs off the map beside you: on with it all the same — but
    // not one who walked down to the bank there on purpose)
    if (!out && game._riverSwamAt && now - game._riverSwamAt < 1500) {
        const t = InnerMap.tiles[r] && InnerMap.tiles[r][q];
        if (t && t._wet && t._waterKind === 'river' && !t._bridge) {
            for (let d = -2; d <= 2 && !out; d++) {
                const nq = side === 0 || side === 3 ? q : q + d, nr = side === 0 || side === 3 ? r + d : r;
                if (edgeSide(nq, nr, InnerMap.width, InnerMap.height) !== side) continue;
                out = isRiverSwim(InnerMap.tiles, nq, nr) && riverCarriesOut(InnerMap.currentAt(nq, nr), side);
            }
        }
    }
    if (!out) { if (!isRiverSwim(InnerMap.tiles, q, r)) game._riverEdgeTried = null; return; }
    if (game._riverEdgeTried === key) return;
    game._riverEdgeTried = key;
    _crossEdge(game, { drift: true });
}

/**
 * The player has moved a tile on the inner map: in deep water that is a
 * stroke (player/swimming.js — tired, cold, washed, going under), on land the
 * swim is over. Health gone in the water is drowning.
 */
function _swimStep(game) {
    const player = game.player;
    if (!player) return;
    // A tile run on foot tires you; spent, you're winded and walk till you've got your breath (player/running.js)
    if (InnerMap._lastStepRan) {
        InnerMap._lastStepRan = false;
        Running.step(player);
    }
    const winded = Running.winded(player, InnerMap._winded);
    if (winded && !InnerMap._winded && InnerMap._runHeld) game.ui.showNotification('😓 Winded', 'You are too spent to run. Walk a while, or rest.', 'warning');
    InnerMap._winded = winded;
    if (!InnerMap.isPlayerSwimming()) {
        const strokes = Swimming.ashore(player);
        if (strokes && strokes > 3) game.ui.showNotification('🏖️ Ashore', 'You haul yourself out of the water, dripping.', 'info');
        return;
    }
    // (on a swimming horse it is the horse that swims, not you: ui/innerMapHorseSwim.js)
    if (InnerMapHorseSwim.carrying()) return;
    const wt = game.world && InnerMap.currentWorldTile ? game.world.getTile(InnerMap.currentWorldTile.q, InnerMap.currentWorldTile.r) : null;
    const res = Swimming.stroke(player, game.world, wt, { deep: true });
    for (const n of res.notices.slice(0, 2)) game.ui.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
    if (typeof game.ui.updateStats === 'function' && (res.drowning || res.struggling || res.cold)) game.ui.updateStats(player, game.world);
    if (player.health <= 0 && typeof game._triggerDeath === 'function') {
        InnerMap.cancelPlayerWalk();
        setTimeout(() => game._triggerDeath('drowning'), 0);
    }
}

/**
 * The side of the world hex a map edge faces (Hex.neighbors order: E, NE, NW,
 * W, SW, SE) — the top and bottom edges are two sides each, split down the
 * middle (as rivers cross them: world/innerMap/water.js _riverGate). null
 * off the edge.
 */
export function edgeSide(q, r, W, H) {
    if (r <= 0) return q < W / 2 ? 2 : 1;
    if (r >= H - 1) return q < W / 2 ? 4 : 5;
    if (q <= 0) return 3;
    if (q >= W - 1) return 0;
    return null;
}

/** Where on the next hex's map you come in, crossing by `side` from (q, r) on this one. */
export function edgeEntry(side, q, r, W, H) {
    const half = Math.floor(W / 2);
    const clampQ = x => Math.max(0, Math.min(W - 1, x));
    switch (side) {
        case 0: return { q: 0, r };
        case 3: return { q: W - 1, r };
        // out by the north-east, in by the south-west: the right half of the top → the left half of the bottom
        case 1: return { q: clampQ(q - half), r: H - 1 };
        case 2: return { q: clampQ(q + half), r: H - 1 };
        case 4: return { q: clampQ(q + half), r: 0 };
        case 5: return { q: clampQ(q - half), r: 0 };
        default: return { q, r };
    }
}

/**
 * The player stands on the edge of the inner map: go on into the neighbouring
 * hex — onto the world hex itself, then its own map, coming in on the matching
 * edge, the clock running on. Not out of a building, off your ship's deck,
 * onto ground no one can walk, or out over the open sea.
 */
function _crossEdge(game, opts = {}) {
    if (!InnerMap.active || InnerMap._insideBuilding || game._crossingEdge) return;
    const W = InnerMap.width, H = InnerMap.height;
    const q = InnerMap.playerInnerQ, r = InnerMap.playerInnerR;
    const side = edgeSide(q, r, W, H);
    if (side === null) return;
    const player = game.player, world = game.world;
    if (InnerMap._deck || player.boardedShip) {
        game.ui.showNotification('⛵ Aboard', 'Your ship is here. Take the helm to sail on, or make for port.', 'info');
        return;
    }
    if (InnerMap.jailLocked && InnerMap.jailLocked()) return;
    const n = Hex.neighbors(player.q, player.r)[side];
    const nq = world.width ? Hex.wrapQ(n.q, world.width) : n.q;
    const nt = n.r >= 0 && n.r < world.height ? world.getTile(nq, n.r) : null;
    // In a river that runs on across this edge: carried (or swimming) on in it (ui/innerMapRiverEdge.js)
    const inRiver = isRiverSwim(InnerMap.tiles, q, r);
    if (!nt) { game.ui.showNotification('🌫️ The Edge of the World', inRiver ? 'The river runs out into nothing. The current holds you at the edge.' : 'There is nothing beyond.', 'info'); return; }
    const water = Terrain.isWaterId(nt.terrain.id);
    if (water) {
        game.ui.showNotification('🌊 Open Water', inRiver
            ? `The river runs out into ${nt.terrain.name ? nt.terrain.name.toLowerCase() : 'the sea'} beyond — too far to swim. Make for the bank, or take a ship.`
            : `${nt.terrain.name || 'The sea'} stretches away — too far to swim. You need a ship.`, 'warning');
        return;
    }
    if (!nt.terrain.passable) {
        game.ui.showNotification('⛰️ No Way Through', `${nt.terrain.name || 'That ground'} lies beyond — there is no way on from here.`, 'warning');
        return;
    }
    const byRiver = inRiver && riverRunsOn(world, nq, n.r, (side + 3) % 6);
    if (opts.drift && !byRiver) {
        game.ui.showNotification('🌊 The River Ends', `The river goes no further into ${nt.terrain.name ? nt.terrain.name.toLowerCase() : 'the next hex'} — the current holds you at the edge. Swim on out, or make for the bank.`, 'info');
        return;
    }
    // In your rowboat: on by water only where the river runs on (ui/innerMapRowboat.js); the boat comes too
    if (InnerMap._aboardBoat && !byRiver) {
        game.ui.showNotification('🛶 No Way On by Water', 'The boat can go no further this way. Step ashore first, or row back.', 'info');
        return;
    }
    const boatCarry = InnerMapRowboat.beforeCross(game);
    // On to the next hex, the hour unchanged
    const clock = { timeOfDay: InnerMap.timeOfDay, acc: InnerMap._timeAccumulator };
    const entry = edgeEntry(side, q, r, W, H);
    game._crossingEdge = true;
    InnerMap.cancelPlayerWalk();
    game.exitInnerMap({ quiet: true });
    player.prevQ = player.q; player.prevR = player.r;
    player.q = nq; player.r = n.r;
    nt.explored = true;
    if (typeof player.revealArea === 'function') player.revealArea(world, 1);
    if (typeof player.updateVisibility === 'function') player.updateVisibility(world, 4);
    if (typeof game.onPlayerArrived === 'function') game.onPlayerArrived();
    Promise.resolve(game.enterInnerMap(nq, n.r)).then(() => {
        if (!InnerMap.active) return;
        InnerMap.timeOfDay = clock.timeOfDay;
        InnerMap._timeAccumulator = clock.acc;
        // In on the matching edge: in the river there (still in the water, the current on), or the nearest spot you can stand (or swim)
        let at = byRiver ? riverEntryCell(InnerMap.tiles, (side + 3) % 6, entry, (x, y) => edgeSide(x, y, W, H)) : null;
        for (let d = 0; d <= 8 && !at; d++) {
            for (let dq = -d; dq <= d && !at; dq++) {
                for (let dr = -d; dr <= d && !at; dr++) {
                    if (Math.max(Math.abs(dq), Math.abs(dr)) !== d) continue;
                    const x = entry.q + dq, y = entry.r + dr;
                    const t = InnerMap.tiles[y] && InnerMap.tiles[y][x];
                    if (t && !t.building && (t.subTerrain.passable || InnerMap.isSwimmable(x, y))) at = { q: x, r: y };
                }
            }
        }
        // (your rowboat, carried on with you: tied up afresh on this hex — or left on the old one)
        InnerMapRowboat.afterCross(game, boatCarry, at);
        if (at) {
            InnerMap.playerInnerQ = at.q;
            InnerMap.playerInnerR = at.r;
            InnerMap.cancelPlayerWalk();
            if (InnerMap._revealAround) InnerMap._revealAround(InnerMap.tiles, at.q, at.r, 2);
            const pw = InnerMap.getPlayerWorldPos();
            game.innerMapCamera.centerOn(pw.x, pw.y);
            game.innerMapCamera.precomputeFrame();
            if (byRiver && (InnerMap.isPlayerSwimming() || InnerMap._aboardBoat)) {
                game._currentTold = true;
                game._riverEdgeTried = null;
                game._riverEdgeHold = opts.drift ? null : `${nq},${n.r}`;
                game.ui.showNotification('🌊 Downstream', opts.drift
                    ? `The river carries you on into ${nt.terrain.name ? nt.terrain.name.toLowerCase() : 'the next hex'}.`
                    : `You ${InnerMap._aboardBoat ? 'row' : 'swim'} on along the river into ${nt.terrain.name ? nt.terrain.name.toLowerCase() : 'the next hex'}.`, 'info');
            }
        }
        game.ui.updateStats(player, world);
    }).finally(() => { game._crossingEdge = false; });
}

/** The edge crossing, for specs (src/__tests__/innerMapRiverEdge.test.js); takes the game as its argument, not as `this`. */
export const _edgeCrossing = { cross: _crossEdge, riverStep: _riverEdgeStep };
