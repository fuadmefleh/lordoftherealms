// UI — hexinfo methods.
import { UI } from './core.js';
import { Rivers } from '../../world/rivers.js';
import { voice } from '../barterVoice.js';
import { Cultures } from '../../world/cultures.js';
import { Languages } from '../../systems/languages.js';
import { RealmIntel } from '../../systems/realmIntel.js';
import { Causes } from '../../player/causes.js';
import { whyIcon, stabilityWhy } from '../whyPopover.js';
import { Fame } from '../../systems/fame.js';
import { Kingship } from '../../systems/kingship.js';
import { RealmUnions } from '../../systems/realmUnions.js';
import { Names } from '../../core/names.js';
import { Pirates } from '../../systems/pirates.js';
import { NavySquadrons } from '../../world/navySquadrons.js';
import { Construction } from '../../systems/construction.js';
import { OceanCurrents } from '../../world/oceanCurrents.js';
import { SeaPassage } from '../../systems/seaPassage.js';
import { Literacy } from '../../systems/literacy.js';
import { Migration } from '../../systems/migration.js';
import { ArrivalCamps } from '../../systems/arrivalCamps.js';
import { TownLand } from '../../world/townLand.js';
import { Plague } from '../../systems/plague.js';

// '42% · ~37d' for a build under way (systems/construction.js)
const _works = (rec, world, q, r) => `${Math.round(Construction.progress(rec) * 100)}% · ~${Construction.eta(rec, world, q, r)}d`;
import { Utils, ActionMenu, Religion, Economy, PlayerEconomy, PlayerReligion, Infrastructure, Peoples, CustomObjects, Characters, Culture, Quests, Technology, Banking, MarketDynamics, Taxation, Hex, SaveLoad, audioManager, NpcFamily, Relationships, Housing, WorldEvents, InnerMap, InnerMapRenderer, KingdomBonuses, KingdomStability, KingdomNavy, WEATHER_TYPES, Cartography, Terrain, Hinterland, Estates } from './_imports.js';

Object.assign(UI.prototype, {
    /**
     * Show hex info panel when a tile is clicked
     */
    showHexInfo(tile, q, r) {
        const panel = document.getElementById('hexInfoPanel');
        const title = document.getElementById('hexInfoTitle');
        const body = document.getElementById('hexInfoBody');

        const isPlayerTile = !!this.game?.player && this.game.player.q === q && this.game.player.r === r;
        const isKnownTile = !!tile && (tile.explored || tile.visible || isPlayerTile);

        // Defensive backfill for older/mismatched states where visibility is present
        // but explored flag wasn't persisted.
        if (tile && tile.visible && !tile.explored) {
            tile.explored = true;
        }

        // Unexplored tiles: show only coordinates
        if (!isKnownTile) {
            title.textContent = 'Unexplored';
            title.style.color = '#888888';
            body.innerHTML = `
                <div class="info-row">
                    <span class="info-label">Coordinates</span>
                    <span class="info-value">${q}, ${r}</span>
                </div>
                <div style="color:#666; font-style:italic; margin-top:8px; font-size:12px;">
                    This area has not been explored yet. Travel nearby or acquire maps to reveal it.
                </div>
            `;
            // The panel is shown by dropping .hidden (a .visible class does nothing)
            this.showPanel('hexInfoPanel');
            return;
        }

        title.textContent = tile.terrain.name;
        title.style.color = '#ffffff';

        // Calculate Temperature & Weather
        const temp = this.game.world.weather.getTemperature(q, r);
        const weather = this.game.world.weather.getWeather(q, r);
        const tempColor = temp.celsius > 30 ? '#e74c3c' : temp.celsius < 0 ? '#3498db' : '#f1c40f';

        // A doctored map's claim about a hex you can't currently see
        const deception = !tile.visible ? Cartography.getDeception(this.game.player, q, r) : null;
        const mapClaim = deception ? Cartography.describeDeception(deception, this.game.world) : '';
        const mapClaimSource = deception ? `per ${deception.mapName}` : '';
        const wxInfo = WEATHER_TYPES[weather.type] || { name: 'Unknown', icon: '❓' };
        const weatherLabel = wxInfo.name;
        const weatherIcon = wxInfo.icon;
        const weatherEffects = this.game.world.weather.describeEffects(weather.type);
        const forecast = this.game.world.weather.getForecast(q, r, 3)
            .map(t => (WEATHER_TYPES[t] || { icon: '❓' }).icon).join(' ');

        // Calculate Elevation String
        let elevStr = 'Sea Level';
        if (tile.elevation < 0.2) elevStr = 'Abyssal Depth';
        else if (tile.elevation < 0.4) elevStr = 'Deep Water';
        else if (tile.elevation < 0.42) elevStr = 'Shallow Water';
        else if (tile.elevation < 0.5) elevStr = 'Lowlands';
        else if (tile.elevation < 0.7) elevStr = 'Highlands';
        else if (tile.elevation < 0.85) elevStr = 'Mountainous';
        else elevStr = 'Peak';

        const elevPct = Math.round(tile.elevation * 100);
        // Fording an unbridged river costs the player extra stamina
        const riverPenalty = (typeof Infrastructure !== 'undefined' && Infrastructure.getRiverPenalty)
            ? Infrastructure.getRiverPenalty(tile, this.game?.player) : 0;

        // The set of the sea (world/oceanCurrents.js)
        const seaCurrent = OceanCurrents.describe(OceanCurrents.at(this.game.world, q, r));
        // The wind, a storm, the coast's dangers and a lighthouse's light (systems/seaPassage.js)
        const seaNotes = SeaPassage.hexNotes(this.game.world, this.game.player, q, r);
        let html = `
            <div class="info-row">
                <span class="info-label">Terrain</span>
                <span class="info-value" style="color:#ffffff !important;">${tile.terrain.icon} ${tile.terrain.name}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Coordinates</span>
                <span class="info-value">${q}, ${r}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Conditions</span>
                <span class="info-value" style="color:${tempColor}">
                    ${weatherIcon} ${weatherLabel} (${temp.celsius}°C / ${temp.fahrenheit}°F)
                </span>
            </div>
            ${weatherEffects ? `<div class="info-row">
                <span class="info-label">Weather</span>
                <span class="info-value" style="color:#e6b35c">${weatherEffects}</span>
            </div>` : ''}
            <div class="info-row">
                <span class="info-label">Forecast</span>
                <span class="info-value">${forecast}</span>
            </div>
            ${seaCurrent ? `<div class="info-row">
                <span class="info-label">Current</span>
                <span class="info-value" style="color:#9fc8e8">🌊 ${seaCurrent}</span>
            </div>` : ''}
            ${seaNotes.length ? `<div class="info-row">
                <span class="info-label">At Sea</span>
                <span class="info-value" style="color:#9fc8e8">${seaNotes.join('<br>')}</span>
            </div>` : ''}
            ${mapClaim ? `<div class="info-row">
                <span class="info-label">Your Map</span>
                <span class="info-value" style="color:#d8b878; font-style:italic;">Shows ${mapClaim} <span style="opacity:0.7;">(${mapClaimSource})</span></span>
            </div>` : ''}
            <div class="info-row">
                <span class="info-label">Elevation</span>
                <span class="info-value">${elevStr} (${elevPct}%)</span>
            </div>
            <div class="info-row">
                <span class="info-label">Movement Cost</span>
                <span class="info-value">${tile.terrain.moveCost === Infinity ? '∞' : tile.terrain.moveCost}${tile.infrastructure ? ` → ${typeof Infrastructure !== 'undefined' ? Infrastructure.getEffectiveMoveCost(tile) : tile.terrain.moveCost} (${tile.infrastructure.name})` : ''}${riverPenalty > 0 ? ` +${riverPenalty} (river)` : ''}</span>
            </div>
        `;

        // The river's size, and how it is crossed (world/rivers.js)
        const riverBand = Rivers.band(this.game.world, q, r);
        if (riverBand) {
            const how = Rivers.crossingAt(tile);
            const C = Rivers.config().crossing;
            const wade = riverBand === 'great' && !how ? ` · no crossing: +${C.player.great} day to get across` : '';
            const cross = { town: ' · bridged in the town', bridge: ' · bridged', road: ` · the road's ${tile.roadCross || 'ford'}`, ford: ' · a ford' }[how] || '';
            const boats = Rivers.boatable(this.game.world, q, r) ? ' · boats' : '';
            const name = Rivers.bandName(riverBand);
            html += `<div class="info-row"><span class="info-label">River</span><span class="info-value">${name.charAt(0).toUpperCase()}${name.slice(1)}${boats}${cross}${wade}</span></div>`;
        }

        // Timed world events reaching this tile (droughts, plagues, booms, ...)
        const tileEvents = WorldEvents.getEventsAt(this.game.world, tile);
        if (tileEvents.length > 0) {
            html += '<div class="info-row" style="flex-direction: column; align-items: flex-start; gap: 2px;">';
            html += '<span class="info-label">Active events</span>';
            for (const ev of tileEvents) {
                const where = ev.kingdomId ? ev.regionName : 'Realm-wide';
                html += `<span class="info-value" style="font-size: 12px;" title="${(ev.text || '').replace(/"/g, '&quot;')}">${ev.icon} ${ev.name} · ${where} · ${ev.daysLeft}d left</span>`;
                const effects = WorldEvents.describeEffects(ev);
                if (effects) html += `<span style="font-size: 10px; color: var(--text-secondary); padding-left: 18px;">${effects}</span>`;
            }
            html += '</div>';
        }

        // The pestilence in a town, and its gates shut against it (systems/plague.js)
        if (tile.settlement) {
            const sev = Plague.severityAt(this.game.world, tile.settlement);
            const shut = Plague.isQuarantined(this.game.world, tile.settlement);
            if (sev > 0 || shut) {
                html += `<div class="info-row"><span class="info-label">${Plague.isPlague(this.game.world, tile.settlement) ? '🐀 Plague' : '🤒 Sickness'}</span><span class="info-value">${sev > 0 ? `${Math.round(sev * 100)}%` : 'passed'}${shut ? ' · 🚧 gates shut' : ''}</span></div>`;
            }
        }

        // Show infrastructure info
        if (tile.infrastructure) {
            const infraStatus = tile.infrastructure.underConstruction
                ? ` <span style="color: #e0a040;">🔨 ${_works(tile.infrastructure, this.game.world, q, r)}</span>`
                : '';
            html += `
                <div class="info-section-title">Infrastructure</div>
                <div class="info-row">
                    <span class="info-label">${tile.infrastructure.icon} ${tile.infrastructure.name}${infraStatus}</span>
                </div>
            `;
            if (tile.infrastructure.productivityBonus > 0 && !tile.infrastructure.underConstruction) {
                html += `
                    <div class="info-row">
                        <span class="info-label">Farm Bonus</span>
                        <span class="info-value" style="color: #4FC3F7;">+${Math.round(tile.infrastructure.productivityBonus * 100)}%</span>
                    </div>
                `;
            }
        }

        // Add Actions button if player is here
        if (this.game.player.q === q && this.game.player.r === r) {
            html += `
                <button data-ui-act="openActionMenu" class="hexinfo-actions-btn">
                    <span>⚔</span> Open Actions
                </button>
            `;
        }

        if (tile.resource) {
            const resourceName = tile.resource.name || tile.resource.id || 'Unknown Resource';
            const resourceIcon = tile.resource.icon || '📦';
            html += `
                <div class="info-section-title">Resources</div>
                <div class="info-row">
                    <span class="info-label">${resourceIcon} ${resourceName}</span>
                </div>
            `;
        }

        if (tile.kingdom) {
            const kingdom = this.game.world.getKingdom(tile.kingdom);
            if (kingdom) {
                html += `
                    <div class="info-section-title">Territory</div>
                    <div class="info-row">
                        <span class="info-label">Kingdom</span>
                        <span class="info-value" style="color:#ffffff !important;">
                            <span class="kingdom-dot" style="color:${kingdom.color}; background:${kingdom.color}"></span>
                            ${kingdom.name}
                        </span>
                    </div>
                `;
            }
        }

        if (tile.settlement) {
            // Get economic summary
            const econ = Economy.getSummary(tile.settlement, tile, this.game.world);
            const kId = tile.settlement.kingdom;
            const knowsEcon = kId ? this.game.player.knowsAbout(kId, 'economy') : false;
            const knowsPeoples = kId ? this.game.player.knowsAbout(kId, 'peoples') : false;

            html += `
                <div class="info-section-title">Settlement</div>
                <div class="info-row">
                    <span class="info-label">Name</span>
                    <span class="info-value" style="color:#ffffff !important; cursor: pointer; text-decoration: underline;" data-ui-act="showSettlementDetails" data-ui-args="[${q}, ${r}]">${tile.settlement.name}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Type</span>
                    <span class="info-value">${tile.settlement.type}</span>
                </div>
                ${(() => {
                    // A quarter on the next hex and its town, counted as one (world/townLand.js)
                    const wh = TownLand.whole(this.game.world, tile.settlement);
                    return wh ? `<div class="info-row"><span class="info-label">${wh.quarter === tile.settlement ? 'Quarter of' : 'Quarter'}</span><span class="info-value" title="${wh.line}">${wh.quarter === tile.settlement ? wh.parent.name : wh.quarter.name} · ${Utils.formatNumber(wh.people)} in all</span></div>` : '';
                })()}
                ${tile.settlement.castleWorks ? `<div class="info-row"><span class="info-label">Castle</span><span class="info-value" style="color:#e0a040;">🏗️ rising: year ${tile.settlement.castleWorks.done || 0} of ${tile.settlement.castleWorks.years || '?'}</span></div>` : ''}
                <div class="info-row">
                    <span class="info-label">Population</span>
                    <span class="info-value">${Utils.formatNumber(tile.settlement.population)}</span>
                </div>
                ${(() => {
                    // Growing or shrinking, and the year's comings and goings (systems/migration.js)
                    const tr = Migration.trend(tile.settlement, this.game.world.day);
                    if (!tr || !tr.history.length || tr.span < 30) return '';
                    const pct = Math.round(tr.change * 100);
                    const top = tr.why[0];
                    const R = top ? Migration.reasonDef(top.id) : null;
                    const why = R ? ` · ${top.in ? 'in' : 'out'}: ${R.short || top.id}` : '';
                    return `<div class="info-row" data-am-act="showTownPeople" data-am-args="[null, ${q}, ${r}]" style="cursor:pointer;" title="This year ${tr.yearIn} came and ${tr.yearOut} left"><span class="info-label">Trend</span><span class="info-value" style="color:${tr.color} !important;">${tr.label} ${pct >= 0 ? '+' : ''}${pct}%${why}</span></div>`;
                })()}
                ${(() => {
                    // Newcomers camped outside with nowhere to live (systems/arrivalCamps.js)
                    const cs = ArrivalCamps.summary(tile.settlement);
                    if (!cs) return '';
                    return `<div class="info-row" data-am-act="showArrivalCamp" data-am-args="[${q}, ${r}]" style="cursor:pointer;" title="The newcomers' camp: their houses, and how you can help"><span class="info-label">Camp</span><span class="info-value" style="color:#e8c070 !important;">⛺ ${cs.under} under canvas · ${cs.building} house${cs.building === 1 ? '' : 's'} going up</span></div>`;
                })()}
                ${(() => {
                    // Its culture and tongue, and how well you speak it (world/cultures.js, systems/languages.js)
                    const culture = Cultures.cultureOf(this.game.world, tile.settlement);
                    const tongue = Languages.describeHere(this.game.player, this.game.world, q, r);
                    if (!culture || !tongue) return '';
                    const col = { none: '#e57373', broken: '#e8a040', conversational: '#c5e1a5', fluent: '#81c784' }[tongue.level.id] || 'inherit';
                    return `<div class="info-row" title="Click to see your tongues, lessons and interpreters">
                    <span class="info-label">Culture</span>
                    <span class="info-value">${culture} · <span style="cursor:pointer; text-decoration:underline; text-underline-offset:3px; color:${col};" data-am-act="showLanguages">${tongue.name} (you: ${tongue.level.name.toLowerCase()}${tongue.via === 'translator' ? ', via interpreter' : ''})</span></span>
                </div>`;
                })()}
                ${(() => {
                    // Who reads here (systems/literacy.js): the Schools & Letters panel when you stand in it
                    const line = Literacy.infoLine(this.game.world, tile.settlement);
                    if (!line) return '';
                    const here = this.game.player.q === q && this.game.player.r === r;
                    return `<div class="info-row" title="The share of grown folk who read and write: taxes, posted laws, posters, rumour and trust follow it">
                    <span class="info-label">Letters</span>
                    <span class="info-value"${here ? ' style="cursor:pointer; text-decoration:underline; text-underline-offset:3px;" data-am-act="showSchool"' : ''}>📖 ${line}</span>
                </div>`;
                })()}
                ${typeof tile.settlement.growthRate === 'number' ? `
                <div class="info-row" title="Yearly growth set by your tax policy; projection is 30 days out">
                    <span class="info-label">Growth</span>
                    <span class="info-value" style="color:${tile.settlement.growthRate > 0 ? '#81c784' : tile.settlement.growthRate < 0 ? '#e57373' : 'inherit'};">${tile.settlement.growthRate > 0 ? '+' : ''}${Math.round(tile.settlement.growthRate * 100)}%/yr → ~${Utils.formatNumber(Taxation.projectPopulation(tile.settlement, 30))} next month</span>
                </div>` : ''}
            `;

            if (knowsEcon) {
                html += `
                <div class="info-section-title">Economy</div>
                <div class="info-row economic-row" data-ui-act="showEconomicBreakdown" data-ui-args='["${q},${r}"]' style="cursor:pointer; transition: background 0.2s; border-radius: 4px; padding: 4px;" title="Click for economic breakdown">
                    <span class="info-label">💰 Gold Production</span>
                    <span class="info-value">+${Utils.formatGold(econ.production.gold)}/day <i style="font-size:10px; opacity:0.6;">(details)</i></span>
                </div>
                <div class="info-row economic-row" data-ui-act="showEconomicBreakdown" data-ui-args='["${q},${r}"]' style="cursor:pointer; transition: background 0.2s; border-radius: 4px; padding: 4px;" title="Click for economic breakdown">
                    <span class="info-label">🌾 Food Production</span>
                    <span class="info-value">+${econ.production.food}/day <i style="font-size:10px; opacity:0.6;">(details)</i></span>
                </div>
                <div class="info-row economic-row" data-ui-act="showEconomicBreakdown" data-ui-args='["${q},${r}"]' style="cursor:pointer; transition: background 0.2s; border-radius: 4px; padding: 4px;" title="Click for economic breakdown">
                    <span class="info-label">📦 Goods Production</span>
                    <span class="info-value">+${econ.production.goods}/day <i style="font-size:10px; opacity:0.6;">(details)</i></span>
                </div>
                <div class="info-row">
                    <span class="info-label">Trade Routes</span>
                    <span class="info-value">${econ.tradeRoutes}</span>
                </div>
            `;
            }

            // Cultural demographics
            if (knowsPeoples && typeof Peoples !== 'undefined' && tile.settlement.demographics) {
                html += Peoples.buildDemographicsHTML(tile.settlement, this.game && this.game.player);
            }
        }

        if (tile.playerProperties && tile.playerProperties.length > 0) {
            html += `<div class="info-section-title">Properties (${tile.playerProperties.length})</div>`;

            for (const prop of tile.playerProperties) {
                const constructionStatus = prop.underConstruction
                    ? `<div class="info-row"><span class="info-label">Status</span><span class="info-value" style="color:#e0a040;">🔨 Building (${_works(prop, this.game.world, q, r)})</span></div>`
                    : '';
                html += `
                    <div style="background: rgba(0,0,0,0.2); padding: 8px; border-radius: 4px; margin-bottom: 8px;${prop.underConstruction ? ' opacity: 0.7; border-left: 3px solid #e0a040;' : ''}">
                        <div class="info-row">
                            <span class="info-label">Building</span>
                            <span class="info-value" style="color:#ffffff !important;">${prop.icon} ${prop.name}</span>
                        </div>
                        ${constructionStatus}
                        ${!prop.underConstruction ? `<div class="info-row">
                            <span class="info-label">Level</span>
                            <span class="info-value">${prop.level}</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">Production</span>
                            <span class="info-value">${(() => { const s = this.game && PlayerEconomy.outputSummary(this.game.world, this.game.player, prop, tile); return s ? `${s.rate}/day now` : `${prop.productionRate}/day`; })()} (${prop.produces})</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">Storage</span>
                            <span class="info-value">${prop.storage}${this.game && this.game.player && prop.type !== 'tavern' ? ` / ${PlayerEconomy.getStorageCapacity(this.game.player, prop)}` : ''}</span>
                        </div>` : ''}
                    </div>
                `;
            }
        }

        if (tile.religiousBuilding) {
            const building = PlayerReligion.ensureBuildingStats(tile.religiousBuilding);
            const extraYields = [
                building.karmaBonus ? `+${building.karmaBonus} karma/day` : '',
                building.incomeBonus ? `+${Utils.formatGold(building.incomeBonus * 0.1 * (building.level || 1) * (1 + Math.min(2, (building.followers || 0) / 500)))} gold/day` : '',
                building.renownPerDay ? `+${building.renownPerDay * (building.level || 1)} renown/day` : '',
                building.scholarshipBonus ? `+${building.scholarshipBonus * 2 * (building.level || 1)}% research` : '',
            ].filter(Boolean).join(', ');
            html += `
                <div class="info-section-title">Religious Building</div>
                <div class="info-row">
                    <span class="info-label">Name</span>
                    <span class="info-value" style="color:#ffffff !important;">${building.icon} ${building.name}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Religion</span>
                    <span class="info-value" style="color:var(--gold);">${building.religion}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Faith Gain</span>
                    <span class="info-value">+${building.faithGain || 0} followers/day</span>
                </div>
                ${extraYields ? `<div class="info-row"><span class="info-label">Yields</span><span class="info-value">${extraYields}</span></div>` : ''}
                <div class="info-row">
                    <span class="info-label">Followers</span>
                    <span class="info-value">${Utils.formatNumber(building.followers)}</span>
                </div>
            `;
        }

        if (tile.holySite) {
            const site = tile.holySite;
            const faith = site.faithId && typeof Religion !== 'undefined' ? Religion.FAITHS[site.faithId] : null;
            html += `
                <div class="info-section-title">⛲ Holy Site</div>
                <div class="info-row">
                    <span class="info-label">Name</span>
                    <span class="info-value" style="color:var(--gold);">${site.icon} ${site.name}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Description</span>
                    <span class="info-value" style="font-size:11px;">${site.description}</span>
                </div>
                ${faith ? `<div class="info-row"><span class="info-label">Faith</span><span class="info-value">${faith.icon} ${faith.name}</span></div>` : ''}
                ${site.controller ? `<div class="info-row"><span class="info-label">Controller</span><span class="info-value">${this.game.world.getKingdom(site.controller)?.name || 'Unknown'}</span></div>` : '<div class="info-row"><span class="info-label">Status</span><span class="info-value" style="color:#f39c12;">Unclaimed</span></div>'}
                <div class="info-row">
                    <span class="info-label">Pilgrims</span>
                    <span class="info-value">${Utils.formatNumber(site.pilgrimCount || 0)}</span>
                </div>
            `;
        }

        if (tile.culturalBuilding) {
            const building = tile.culturalBuilding;
            html += `
                <div class="info-section-title">📚 Cultural Building</div>
                <div class="info-row">
                    <span class="info-label">Name</span>
                    <span class="info-value" style="color:#ffffff !important;">${building.icon} ${building.name}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Level</span>
                    <span class="info-value">${building.level || 1}/${Culture.LEVELS.max}${building.underConstruction ? ` · 🏗️ ${_works(building, this.game.world, q, r)}` : ''}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Influence</span>
                    <span class="info-value">+${building.influencePerDay * (building.level || 1)}/day${building.influenceRadius ? ` (radius ${building.influenceRadius})` : ''}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Scholarship</span>
                    <span class="info-value">+${building.scholarshipBonus}</span>
                </div>
                ${building.researchBonus ? `<div class="info-row"><span class="info-label">Research Bonus</span><span class="info-value">+${Math.round(building.researchBonus * Culture.levelMultiplier(building) * 100)}%</span></div>` : ''}
                ${building.incomeBonus ? `<div class="info-row"><span class="info-label">Income</span><span class="info-value">+${Utils.formatGold(Math.round(Culture.dailyIncome(building) * 10) / 10)} gold/day</span></div>` : ''}
                ${building.owner === 'player' && Culture.getUpgradeCost(building) !== null ? `<div class="info-row"><span class="info-label">Upgrade</span><span class="info-value">${Utils.formatGold(Culture.getUpgradeCost(building))} gold (stand here → Upgrade)</span></div>` : ''}
            `;
        }

        if (tile.improvement) {
            html += `
                <div class="info-section-title">Point of Interest</div>
                <div class="info-row">
                    <span class="info-value" style="color:#ffffff !important;">${tile.improvement.icon} ${tile.improvement.name}</span>
                </div>
                ${tile.improvement.lore ? `<div class="info-row"><span class="info-value" style="font-style:italic;">${tile.improvement.lore}</span></div>` : ''}
                <div class="info-row">
                    <span class="info-label">Discovered</span>
                    <span class="info-value">${tile.improvement.founded ? `Year ${tile.improvement.founded} (${this.game.world.year - tile.improvement.founded} years ago)` : 'Unknown'}</span>
                </div>
            `;
        }

        // The countryside's working places drawn on this hex (renderer/features.js renderRuralSites)
        const world = this.game.world;
        const townOf = (key) => {
            const [tq, tr] = String(key || '').split(',').map(Number);
            const t = Number.isFinite(tq) ? world.getTile(tq, tr) : null;
            return t && t.settlement ? t.settlement.name : null;
        };
        const site = Hinterland.siteAt(world, q, r);
        const siteInfo = site && Hinterland.describe(site);
        const estate = !site && Estates.enabled() ? Estates.fieldAt(world, q, r) : null;
        if (siteInfo || estate) {
            const rows = [];
            // A value that opens something: the town's details, or its Hinterland panel
            const LINK = 'cursor:pointer; text-decoration:underline; text-underline-offset:3px;';
            const posOf = (key) => {
                const [tq, tr] = String(key || '').split(',').map(Number);
                return Number.isFinite(tq) && Number.isFinite(tr) ? [tq, tr] : null;
            };
            const townLink = (key, name) => {
                const p = posOf(key);
                return p ? { html: name, attrs: `data-ui-act="showSettlementDetails" data-ui-args="[${p[0]}, ${p[1]}]" title="Open ${name}"`, link: true } : name;
            };
            const hinterLink = (key, text) => {
                const p = posOf(key);
                return p ? { html: text, attrs: `data-am-act="showHinterland" data-am-args="[null, ${p[0]}, ${p[1]}]" title="Open the Hinterland: this town's mines, fields and leases"`, link: true } : text;
            };
            if (siteInfo) {
                const home = townOf(site.h);
                const left = Number.isFinite(site.ready) ? Math.max(0, site.ready - (world.day || 0)) : null;
                const state = site.st === 'exhausted' ? 'Worked out'
                    : site.st === 'open' ? `Working · yield ${Math.round(siteInfo.yield * 100)}%`
                        : site.st === 'building' ? `Being built${left != null ? ` · opens in ${left} day${left === 1 ? '' : 's'}` : ''}` : site.st;
                rows.push(['Site', `${siteInfo.icon} ${siteInfo.name}`]);
                if (home) rows.push(['Worked by', townLink(site.h, home)]);
                rows.push(['State', home ? hinterLink(site.h, state) : state]);
                if (siteInfo.deposit && site.st !== 'exhausted') rows.push(['Reserve', home ? hinterLink(site.h, `${Math.round(siteInfo.reserve * 100)}% left`) : `${Math.round(siteInfo.reserve * 100)}% left`]);
            } else {
                const M = Estates.config().map;
                const town = townOf(estate.town);
                rows.push(['Estate', `🌾 ${estate.name}`]);
                rows.push(['Held by', estate.holder === 'player' ? 'You' : Estates.holderName(world, estate.holder)]);
                if (town) rows.push(['Farmland of', townLink(estate.town, town)]);
                if ((estate.enclosed || 0) >= M.enclosedAt) rows.push(['Fields', 'Enclosed for sheep']);
            }
            const cell = (v) => (v && typeof v === 'object')
                ? `<span class="info-value" style="${LINK}" ${v.attrs}>${v.html}</span>`
                : `<span class="info-value">${v}</span>`;
            html += `
                <div class="info-section-title">Countryside</div>
                ${rows.map(([l, v]) => `<div class="info-row"><span class="info-label">${l}</span>${cell(v)}</div>`).join('')}
            `;
        }

        // A pirate haven you know of here, or a captain lately sighted (systems/pirates.js)
        const rovers = this.game.player ? Pirates.hexInfo(this.game.player, world, q, r) : [];
        if (rovers.length) {
            html += `
                <div class="info-section-title">Sea Rovers</div>
                ${rovers.map(line => `<div class="info-row"><span class="info-value" style="text-align:left;">${String(line).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span></div>`).join('')}
            `;
        }

        // Royal squadrons on this hex: a blockade on station, a patrol (world/navySquadrons.js)
        const squadrons = tile.visible ? NavySquadrons.list(world).filter(s => s.q === q && s.r === r) : [];
        if (squadrons.length) {
            html += `
                <div class="info-section-title">Royal Squadrons</div>
                ${squadrons.map(s => `<div class="info-row"><span class="info-value" style="text-align:left;">⚓ ${String(s.name).replace(/&/g, '&amp;').replace(/</g, '&lt;')}: ${s.ships} sail, strength ${s.strength}${s.kind === 'blockade' ? ' — on station, stopping ships in and out' : ' — on patrol'}</span></div>`).join('')}
            `;
        }

        // Add units on this tile
        const units = this.game.world.units.filter(u => u.q === q && u.r === r);
        if (units.length > 0) {
            html += `<div class="info-section-title">Units</div>`;
            for (const unit of units) {
                // Format inventory string
                let invStr = '';
                if (unit.inventory && Object.keys(unit.inventory).length > 0) {
                    const items = Object.entries(unit.inventory)
                        .map(([item, qty]) => `${qty} ${item.charAt(0).toUpperCase() + item.slice(1)}`)
                        .join(', ');
                    invStr = `<div style="font-size:11px; color:var(--text-secondary); margin-left:22px;">📦 Carrying: ${items}</div>`;
                }

                // Format destination string
                let destStr = '';
                if (unit.targetQ != null && unit.targetR != null) {
                    let destName = `(${unit.targetQ}, ${unit.targetR})`;
                    // Try to find a settlement at target coordinates
                    const targetTile = this.game.world.getTile(unit.targetQ, unit.targetR);
                    if (targetTile && targetTile.settlement) {
                        destName = targetTile.settlement.name;
                    }
                    destStr = `<div style="font-size:11px; color:var(--text-secondary); margin-left:22px;">📍 Heading to: <span style="color:#ffffff !important;">${destName}</span></div>`;
                }

                // Format origin string
                let originStr = '';
                if (unit.sourceQ != null && unit.sourceR != null) {
                    let originName = `(${unit.sourceQ}, ${unit.sourceR})`;
                    // Try to find a settlement at source coordinates
                    const sourceTile = this.game.world.getTile(unit.sourceQ, unit.sourceR);
                    if (sourceTile && sourceTile.settlement) {
                        originName = sourceTile.settlement.name;
                    }
                    originStr = `<div style="font-size:11px; color:var(--text-secondary); margin-left:22px;">🚩 Coming from: <span style="color:#ffffff !important;">${originName}</span></div>`;
                }

                html += `
                    <div class="info-row" style="flex-direction:column; align-items:flex-start; height:auto; padding:4px 0;">
                        <div style="display:flex; justify-content:space-between; width:100%;">
                            <span class="info-label">${unit.icon} ${unit.name}</span>
                            <span class="info-value" style="font-size:11px;">👫 ${unit.population} | ⚔️ ${unit.strength}</span>
                        </div>
                        ${invStr}
                        ${originStr}
                        ${destStr}
                        ${unit.tradeCaravan ? `<div style="font-size:11px; color:#e8c070; margin-left:22px;">${(unit.house && unit.house.icon) || '⚖️'} ${(unit.house && unit.house.name) || 'Free traders'} · cargo worth ~${Utils.formatGold(unit.value || 0)}g${unit.tollsPaid ? ` · ${Utils.formatGold(unit.tollsPaid)}g in tolls` : ''}${unit.escort && unit.escort.by === 'player' ? ' · 🛡️ under your guard' : ''}</div>` : ''}
                        ${unit.type === 'road_patrol' ? `<div style="font-size:11px; color:#66ccff; margin-left:22px;">💂 Riding the road until day ${unit.untilDay}</div>` : ''}
                    </div>
                `;
            }
        }

        body.innerHTML = voice(this.game, html); // (goods' worth where the player deals in kind: ui/barterVoice.js)
        this.showPanel('hexInfoPanel');
    },

    /**
     * Show hex info panel for an inner-map tile.
     * Mirrors the world-map showHexInfo() but with inner-tile details.
     */
    showInnerHexInfo(tile, q, r) {
        const panel = document.getElementById('hexInfoPanel');
        const title = document.getElementById('hexInfoTitle');
        const body  = document.getElementById('hexInfoBody');

        if (!tile) return;

        // Unexplored inner tile
        if (!tile.explored) {
            title.textContent = 'Unexplored';
            title.style.color = '#888888';
            body.innerHTML = `
                <div class="info-row">
                    <span class="info-label">Coordinates</span>
                    <span class="info-value">${q}, ${r}</span>
                </div>
                <div style="color:#666; font-style:italic; margin-top:8px; font-size:12px;">
                    This area has not been explored yet. Move closer to reveal it.
                </div>
            `;
            panel.classList.add('visible');
            this.showPanel('hexInfoPanel');
            return;
        }

        const terrain = tile.subTerrain;

        // ── Determine what the primary "object" on this tile is for the panel title ──
        let panelTitle = terrain.name;
        if (tile.building || tile.buildingInfo) panelTitle = tile.buildingInfo ? tile.buildingInfo.name : _innerBuildingReadableName(tile.building);
        title.textContent = panelTitle;
        title.style.color = (tile.building || tile.buildingInfo) ? 'var(--gold)' : '#ffffff';

        // Helper: turn a building sprite path into a readable name
        function _innerBuildingReadableName(spritePath) {
            if (!spritePath) return 'Building';
            const base = spritePath.split('/').pop().replace(/\.\w+$/, '');
            // Insert spaces before capitals, replace underscores, strip trailing digits
            return base
                .replace(/([a-z])([A-Z])/g, '$1 $2')
                .replace(/_/g, ' ')
                .replace(/\s*\d+$/, '')
                .replace(/\b\w/g, c => c.toUpperCase())
                .trim() || 'Building';
        }

        // Helper: object overlay info table
        const _OBJECT_INFO = {
            tree:     { icon: '🌲', label: 'Tree',          yields: 'Wood, Bark',          desc: 'A harvestable tree. Yields lumber and bark.' },
            rock:     { icon: '⛰️', label: 'Rock Formation', yields: 'Stone, Flint',        desc: 'Loose rocks or a stone outcrop. Yields stone and flint.' },
            plant:    { icon: '🌿', label: 'Wild Plant',     yields: 'Herbs, Fiber',         desc: 'Wild vegetation useful for medicine or rope.' },
            flower:   { icon: '🌸', label: 'Wildflowers',    yields: 'Dye, Reagents',        desc: 'Colourful flora with alchemical and dye uses.' },
            mushroom: { icon: '🍄', label: 'Mushrooms',      yields: 'Food, Alchemical Base', desc: 'Edible or toxic fungi used in potions.' },
        };

        const parentLabel = tile.parentTerrain
            ? tile.parentTerrain.charAt(0).toUpperCase() + tile.parentTerrain.slice(1).replace(/_/g, ' ')
            : 'Unknown';

        let html = '';

        // ── Custom object section ──
        if (typeof CustomObjects !== 'undefined' && CustomObjects.isLoaded()) {
            // Resolve anchor if this is a footprint part
            let objDefId = null;
            let anchorTile = tile;
            if (tile.customObject) {
                objDefId = tile.customObject.defId;
            } else if (tile.customObjectPart) {
                const anchor = InnerMap.getTile(tile.customObjectPart.anchorQ, tile.customObjectPart.anchorR);
                if (anchor && anchor.customObject) { objDefId = anchor.customObject.defId; anchorTile = anchor; }
            }
            if (objDefId) {
                const def = CustomObjects.getDef(objDefId);
                if (def) {
                    // Override panel title
                    panelTitle = def.name || objDefId;
                    title.textContent = panelTitle;
                    title.style.color = 'var(--gold)';

                    const _TYPE_ICONS = { rock: '⛰️', tree: '🌲', plant: '🌿', decoration: '✨', furniture: '💺', building: '🏠', other: '📌' };
                    const typeIcon = _TYPE_ICONS[def.objectType] || '📦';
                    const bw = def.bounds ? (def.bounds.maxCol - def.bounds.minCol + 1) : 1;
                    const bh = def.bounds ? (def.bounds.maxRow - def.bounds.minRow + 1) : 1;

                    html += `<div class="info-section-title">${typeIcon} ${def.name || objDefId}</div>`;
                    html += `<div class="info-row"><span class="info-label">Type</span><span class="info-value">${(def.objectType || 'other').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</span></div>`;
                    html += `<div class="info-row"><span class="info-label">Size</span><span class="info-value">${bw}×${bh} tiles</span></div>`;

                    if (def.animation && def.animation !== 'none') {
                        const _ANIM_LABELS = { combat_1h_slash: '⚔️ Chop / Slash', combat_1h_halfslash: '🗡️ Half Swing', legacy_swing: '⛏️ Swing (Mine/Dig)', sitting: '💺 Sit', idle: '👤 Idle / Inspect', emotes: '🙏 Emote / Pray', climb: '⛰️ Climb' };
                        html += `<div class="info-row"><span class="info-label">Interact</span><span class="info-value" style="color:#4FC3F7;">${_ANIM_LABELS[def.animation] || def.animation}</span></div>`;
                    }
                    if (def.resource) {
                        html += `<div class="info-row"><span class="info-label">Resource</span><span class="info-value" style="color:#81c784;">${(def.resource.type || '?').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())} ×${def.resource.amount || 1}</span></div>`;
                    }
                    if (def.terrainBindings && def.terrainBindings.length) {
                        html += `<div class="info-row"><span class="info-label">Terrain</span><span class="info-value" style="font-size:11px; color:rgba(255,255,255,0.5);">${def.terrainBindings.map(t=>t.replace(/_/g,' ')).join(', ')}</span></div>`;
                    }
                }
            }
        }

        // ── Object overlay section (built-in tree, rock, plant, etc.) ──
        if (typeof InnerMapRenderer !== 'undefined' && typeof InnerMapRenderer._getObjectOverlay === 'function') {
            const overlay = InnerMapRenderer._getObjectOverlay(tile);
            if (overlay && overlay.type) {
                const oi = _OBJECT_INFO[overlay.type] || { icon: '🌱', label: overlay.type, yields: '—', desc: '' };
                html += `
                    <div class="info-section-title">${oi.icon} ${oi.label}</div>
                    <div class="info-row">
                        <span class="info-label">Yields</span>
                        <span class="info-value" style="color:#81c784;">${oi.yields}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-value" style="font-size:11px; color:rgba(255,255,255,0.45); font-style:italic;">${oi.desc}</span>
                    </div>
                `;
            }
        }

        // ── Building section ──
        if (tile.buildingInfo) {
            // Rich building data (player property or named structure)
            const bldg = tile.buildingInfo;
            html += `<div class="info-section-title">🏛️ ${bldg.name}</div>`;
            if (bldg.description) {
                html += `<div class="info-row"><span class="info-value" style="font-size:11px; color:rgba(255,255,255,0.45); font-style:italic;">${bldg.description}</span></div>`;
            }
            if (bldg.produces) {
                html += `<div class="info-row"><span class="info-label">Produces</span><span class="info-value" style="color:#81c784;">${bldg.produces}</span></div>`;
            }
            if (typeof InnerMap !== 'undefined') {
                const actions = InnerMap.getBuildingActions(bldg);
                if (actions.length > 0 && actions[0] !== 'closed') {
                    html += `<div class="info-row"><span class="info-label">Actions</span><span class="info-value" style="font-size:11px; color:#4FC3F7;">Right-click to interact</span></div>`;
                } else if (actions[0] === 'closed') {
                    html += `<div class="info-row"><span class="info-label">Status</span><span class="info-value" style="color:#e74c3c;">🚫 Closed</span></div>`;
                }
            }
        } else if (tile.building) {
            // Settlement building — derive name from sprite path
            const bName = _innerBuildingReadableName(tile.building);
            const hint = tile._buildingTypeHint;
            const typeDesc = hint === 'farm' ? 'Farm' : 'Settlement Building';
            html += `
                <div class="info-section-title">🏛️ ${bName}</div>
                <div class="info-row">
                    <span class="info-label">Type</span>
                    <span class="info-value">${typeDesc}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Access</span>
                    <span class="info-value" style="color:#e74c3c;">🚫 Impassable</span>
                </div>
            `;
        }

        // ── Terrain section ──
        html += `
            <div class="info-section-title">🗺️ Terrain</div>
            <div class="info-row">
                <span class="info-label">Ground</span>
                <span class="info-value">${terrain.icon || ''} ${terrain.name}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Region</span>
                <span class="info-value">${parentLabel}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Position</span>
                <span class="info-value" style="color:rgba(255,255,255,0.5); font-size:11px;">${q}, ${r}</span>
            </div>
        `;
        if (terrain.passable === false) {
            html += `<div class="info-row"><span class="info-label">Passable</span><span class="info-value" style="color:#e74c3c;">✘ No</span></div>`;
        }

        // ── NPCs on this tile ──
        if (typeof InnerMap !== 'undefined') {
            const npcsHere = InnerMap.getNPCsAt(q, r);
            if (npcsHere.length > 0) {
                html += `<div class="info-section-title">👥 People Here</div>`;
                for (const npc of npcsHere.slice(0, 5)) {
                    const typeDef = InnerMap.NPC_TYPES[npc.type] || {};
                    const stateLabel = npc.state === 'walking' ? '🚶 Walking'
                        : npc.state === 'at_building' ? `🏛️ ${npc.currentBuilding || 'At building'}`
                        : '💭 Idle';
                    html += `
                        <div class="info-row" style="padding-top:5px;">
                            <span class="info-label">${npc.icon} ${npc.name}</span>
                            <span class="info-value" style="color:rgba(255,255,255,0.45); font-size:10px;">${typeDef.name || npc.type}</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label" style="font-size:10px; padding-left:18px; color:rgba(255,255,255,0.35);">Activity</span>
                            <span class="info-value" style="font-size:10px;">${stateLabel}</span>
                        </div>
                    `;
                }
                if (npcsHere.length > 5) {
                    html += `<div class="info-row"><span class="info-value" style="font-size:10px; color:rgba(255,255,255,0.35);">…and ${npcsHere.length - 5} more</span></div>`;
                }
            }
        }

        // ── Player standing here ──
        if (typeof InnerMap !== 'undefined' && InnerMap.playerInnerQ === q && InnerMap.playerInnerR === r) {
            html += `
                <div class="info-section-title">🧭 You Are Here</div>
            `;
        }

        // Exploration summary
        if (typeof InnerMap !== 'undefined') {
            const summary = InnerMap.getSummary();
            if (summary) {
                html += `
                    <div class="info-section-title">Exploration</div>
                    <div class="info-row">
                        <span class="info-label">Progress</span>
                        <span class="info-value">${summary.exploredPercent}%</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Discoveries</span>
                        <span class="info-value">${summary.discoveredEncounters} / ${summary.encounters}</span>
                    </div>
                `;
            }
        }

        body.innerHTML = voice(this.game, html); // (goods' worth where the player deals in kind: ui/barterVoice.js)
        this.showPanel('hexInfoPanel');
    },

    /**
     * Show detailed economic breakdown for a settlement
     */
    showEconomicBreakdown(coordStr) {
        const [q, r] = coordStr.split(',').map(Number);
        const tile = this.game.world.getTile(q, r);
        if (!tile || !tile.settlement) return;

        const settlement = tile.settlement;
        const econ = Economy.getSummary(settlement, tile, this.game.world);
        const breakdown = econ.production.breakdown;

        let itemsHtml = '';
        for (const [itemId, amount] of Object.entries(breakdown.items)) {
            const good = PlayerEconomy.GOODS[itemId.toUpperCase()];
            const name = good ? `${good.icon} ${good.name}` : itemId.charAt(0).toUpperCase() + itemId.slice(1);
            itemsHtml += `
                <div class="info-row" style="padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">
                    <span class="info-label">${name}</span>
                    <span class="info-value" style="color:var(--gold); font-weight:600;">+${amount}/day</span>
                </div>
            `;
        }

        // Goods / military / trade / construction bonuses from nearby resources
        const rb = econ.resourceBonuses || { goods: 0, military: 0, trade: 0, construction: 0, sources: [] };
        const pct = (f) => Math.round(f * 100);
        const fxRows = [
            ['📦 Goods output', rb.goods > 0 ? `+${pct(rb.goods * Economy.effectScale('goods'))}%` : null],
            ['⚔️ Recruit cost (yours) · army regrowth', rb.military > 0 ? `−${pct(rb.military * Economy.effectScale('recruitCost'))}% · +${pct(rb.military * Economy.effectScale('armyRegen'))}%` : null],
            ['🐪 Trade-route income · caravans', rb.trade > 0 ? `+${pct(rb.trade * Economy.effectScale('routeIncome'))}% · +${pct(rb.trade * Economy.effectScale('caravanProfit'))}%` : null],
            ['🧱 Build cost · time · repairs', rb.construction > 0 ? `−${pct(rb.construction * Economy.effectScale('buildCost'))}% · −${pct(rb.construction * Economy.effectScale('buildTime'))}% · +${pct(rb.construction * Economy.effectScale('repair'))}%` : null],
        ].filter(r => r[1]);
        let resourceHtml = '';
        if (fxRows.length) {
            const names = [...new Set((rb.sources || []).map(s => {
                const def = (Terrain.RESOURCES || {})[String(s.id).toUpperCase()];
                return def ? `${def.icon} ${def.name}` : s.id;
            }))].join(', ');
            resourceHtml = `<div class="info-section-title" style="margin-top:20px;">Resource Advantages</div>
                <div style="font-size: 11px; color: var(--text-secondary); margin-bottom: 4px;">From ${names}</div>
                ${fxRows.map(([label, value]) => `<div class="info-row" style="padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">
                    <span class="info-label">${label}</span><span class="info-value" style="color:#81c784; font-weight:600;">${value}</span></div>`).join('')}`;
        }

        const html = `
            <div style="margin-bottom: 20px; text-align:center; padding: 15px; background: rgba(0,0,0,0.2); border-radius: 8px; border: 1px solid rgba(255,215,0,0.1);">
                <div style="font-size: 14px; color: var(--text-secondary);">Production for</div>
                <div style="font-family: var(--font-display); font-size: 24px; color: var(--gold);">${settlement.name}</div>
                <div style="font-size: 12px; color: var(--text-secondary); opacity: 0.8;">Population: ${Utils.formatNumber(settlement.population)}</div>
            </div>

            <div class="info-section-title">Common Output</div>
            <div class="info-row" style="padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">
                <span class="info-label">💰 Base Gold</span>
                <span class="info-value" style="color:#f1c40f; font-weight:600;">+${Utils.formatGold(breakdown.gold)}/day</span>
            </div>
            <div class="info-row" style="padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">
                <span class="info-label">🌾 Total Food</span>
                <span class="info-value" style="color:#2ecc71; font-weight:600;">+${breakdown.food}/day</span>
            </div>

            <div class="info-section-title" style="margin-top:20px;">Detailed Goods Production</div>
            ${itemsHtml}
            ${resourceHtml}

            <div style="margin-top: 24px; font-size: 11px; color: var(--text-secondary); font-style: italic; padding: 10px; background: rgba(255,255,255,0.03); border-radius: 4px;">
                Production varies based on settlement type, population size, and access to natural resources within a 2-tile radius. 
                Larger cities have significantly higher base output and generic goods generation.
            </div>
        `;

        this.showCustomPanel('Economic Breakdown', html);
    },

    /**
     * Show kingdom info panel
     */
    showKingdomInfo(kingdom) {
        const panel = document.getElementById('kingdomPanel');
        const title = document.getElementById('kingdomTitle');
        const body = document.getElementById('kingdomBody');
        const player = this.game.player;
        const knows = (cat) => player.knowsAbout(kingdom.id, cat);
        // The figures are for those inside the realm's affairs; the rest hear the street's word (systems/realmIntel.js)
        const intel = (kind) => RealmIntel.whyLabel(player, this.game.world, kingdom, kind);
        const badge = (why) => (why ? ` <span style="font-size:10px; color:#9fd89f;" title="You know this through ${why}">🔓</span>` : '');
        const rumour = (text) => `<span style="opacity:0.75;" title="Rumour: the figures are for the realm's officers, its ruler and your spies">${text} <span style="font-size:10px;">(rumour)</span></span>`;

        title.innerHTML = `<span class="kingdom-dot" style="color:${kingdom.color}; background:${kingdom.color}"></span> ${kingdom.name}`;

        let relationsHtml = '';
        if (knows('diplomacy')) {
        for (const k of this.game.world.kingdoms) {
            if (k.id === kingdom.id) continue;
            const rel = (kingdom.relations && kingdom.relations[k.id]) || 0;
            const relColor = rel > 20 ? '#27ae60' : rel < -20 ? '#c0392b' : '#9a8e7e';
            const relLabel = rel > 20 ? 'Friendly' : rel < -20 ? 'Hostile' : 'Neutral';
            relationsHtml += `
                <div class="info-row">
                    <span class="info-label">
                        <span class="kingdom-dot" style="color:${k.color}; background:${k.color}"></span>
                        ${k.name.replace('Kingdom of ', '').replace('Khanate of ', '').replace('Theocracy of ', '').replace('Republic of ', '')}
                    </span>
                    <span class="info-value" style="color:${relColor}">${relLabel} (${rel > 0 ? '+' : ''}${rel})</span>
                </div>
            `;
        }
        } else {
            relationsHtml = '<div style="color:#666; font-size:12px; font-style:italic;">You know nothing of their diplomatic ties.</div>';
        }

        let warsHtml = '';
        if (knows('military') && kingdom.wars && kingdom.wars.length > 0) {
            for (const enemyId of kingdom.wars) {
                const enemy = this.game.world.getKingdom(enemyId);
                if (enemy) {
                    warsHtml += `
                        <div class="info-row">
                            <span class="info-label">
                                <span class="kingdom-dot" style="color:${enemy.color}; background:${enemy.color}"></span>
                                ${enemy.name.replace('Kingdom of ', '').replace('Khanate of ', '').replace('Theocracy of ', '').replace('Republic of ', '')}
                            </span>
                            <span class="info-value" style="color:#c0392b">⚔️ At War</span>
                        </div>
                    `;
                }
            }
        }

        let alliesHtml = '';
        if (knows('diplomacy') && kingdom.allies && kingdom.allies.length > 0) {
            for (const allyId of kingdom.allies) {
                const ally = this.game.world.getKingdom(allyId);
                if (ally) {
                    alliesHtml += `
                        <div class="info-row">
                            <span class="info-label">
                                <span class="kingdom-dot" style="color:${ally.color}; background:${ally.color}"></span>
                                ${ally.name.replace('Kingdom of ', '').replace('Khanate of ', '').replace('Theocracy of ', '').replace('Republic of ', '')}
                            </span>
                            <span class="info-value" style="color:#27ae60">${RealmUnions.together(kingdom, ally) ? '👑 One crown (personal union)' : '🤝 Allied'}</span>
                        </div>
                    `;
                }
            }
        }

        // Lord information — enhanced with Character system data
        let lordHtml = '';
        if (!knows('ruler')) {
            lordHtml = '<div class="info-section-title">👑 Ruler</div><div style="color:#666; font-size:12px; font-style:italic;">You know little of their ruler. Visit their lands or speak with travelers to learn more.</div>';
        } else if (kingdom.characterData) {
            const cd = kingdom.characterData;
            const ruler = cd.ruler;
            if (ruler && ruler.isAlive) {
                const traitBadges = (ruler.traits || []).map(t => {
                    const colorMap = { positive: '#27ae60', negative: '#c0392b', neutral: '#f1c40f' };
                    const color = colorMap[t.category] || '#9a8e7e';
                    return `<span style="background:${color}22; color:${color}; padding:1px 6px; border-radius:4px; font-size:11px; margin-right:3px;" title="${t.description}">${t.icon || ''} ${t.name}</span>`;
                }).join('');

                const skillBar = (label, val) => {
                    const pct = (val / 20) * 100;
                    return `<div class="info-row">
                        <span class="info-label">${label}</span>
                        <span class="info-value" style="display:flex;align-items:center;gap:6px;">
                            <div style="width:60px;height:6px;background:rgba(255,255,255,0.1);border-radius:3px;overflow:hidden;">
                                <div style="width:${pct}%;height:100%;background:var(--gold);border-radius:3px;"></div>
                            </div>
                            <span>${val}</span>
                        </span>
                    </div>`;
                };

                // (the junior crown of a personal union: its own royal keeps the court for the king abroad — systems/realmUnions.js)
                const unionRole = (RealmUnions.describe(this.game.world, kingdom) || {});
                lordHtml = `
                    <div class="info-section-title">👑 ${unionRole.role === 'junior' ? `Royal at court (${unionRole.residentRole})` : 'Ruler'}</div>
                    <div class="info-row">
                        <span class="info-label">Name</span>
                        <span class="info-value">${Characters.getFullName(ruler)}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Age</span>
                        <span class="info-value">${ruler.age} years ${ruler.isIll ? '🤒' : ''}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Health</span>
                        <span class="info-value">${ruler.health}%</span>
                    </div>
                    <div style="margin:6px 0;">${traitBadges}</div>
                    ${skillBar('⚔️ Martial', ruler.skills.martial)}
                    ${skillBar('🗣️ Diplomacy', ruler.skills.diplomacy)}
                    ${skillBar('💰 Stewardship', ruler.skills.stewardship)}
                    ${skillBar('🗝️ Intrigue', ruler.skills.intrigue)}
                    ${skillBar('📖 Learning', ruler.skills.learning)}
                `;

                // Dynasty info
                if (cd.dynasty) {
                    lordHtml += `
                        <div class="info-section-title">🏰 Dynasty: ${cd.dynasty.name}</div>
                        <div class="info-row">
                            <span class="info-label">Prestige</span>
                            <span class="info-value">⭐ ${cd.dynasty.prestige}</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">Rulers in Line</span>
                            <span class="info-value">${cd.dynasty.bloodline.length}</span>
                        </div>
                    `;
                }

                // Spouse
                if (cd.spouse && cd.spouse.isAlive) {
                    lordHtml += `
                        <div class="info-section-title">💒 Consort</div>
                        <div class="info-row">
                            <span class="info-label">Name</span>
                            <span class="info-value">${Characters.getFullName(cd.spouse)}</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">Age</span>
                            <span class="info-value">${cd.spouse.age} years</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">Culture</span>
                            <span class="info-value">${cd.spouse.culture}${cd.spouse.culture !== kingdom.culture ? ' (Foreign)' : ''}</span>
                        </div>
                    `;
                } else if (unionRole.partner) {
                    // (a personal union: the spouse is the royal of the other crown)
                    const pr = RealmUnions._ruler(unionRole.partner);
                    if (pr && ruler.spouseId != null && ruler.spouseId === pr.id) {
                        lordHtml += `
                        <div class="info-section-title">💒 Consort</div>
                        <div class="info-row">
                            <span class="info-label">Name</span>
                            <span class="info-value">${Characters.getFullName(pr)}</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">Reigns in</span>
                            <span class="info-value">${unionRole.partner.name}</span>
                        </div>
                    `;
                    }
                }

                // Children (heirs)
                if (cd.children && cd.children.length > 0) {
                    const livingChildren = cd.children.filter(c => c.isAlive);
                    if (livingChildren.length > 0) {
                        lordHtml += `<div class="info-section-title">👨‍👧‍👦 Heirs (${livingChildren.length})</div>`;
                        for (const child of livingChildren.sort((a, b) => b.age - a.age)) {
                            const isEligible = child.age >= 16;
                            lordHtml += `
                                <div class="info-row">
                                    <span class="info-label">${Characters.getFullName(child)}</span>
                                    <span class="info-value">${child.age}y ${child.gender === 'male' ? '♂' : '♀'} ${isEligible ? '✅' : '👶'}</span>
                                </div>
                            `;
                        }
                    }
                }

                // Advisors
                if (cd.advisors) {
                    lordHtml += `<div class="info-section-title">📋 Royal Council</div>`;
                    for (const [roleId, advisor] of Object.entries(cd.advisors)) {
                        if (!advisor) continue;
                        const role = Characters.ADVISOR_ROLES[roleId];
                        if (!role) continue;
                        const loyaltyColor = advisor.loyalty > 60 ? '#27ae60' : advisor.loyalty > 30 ? '#f39c12' : '#c0392b';
                        lordHtml += `
                            <div class="info-row">
                                <span class="info-label">${role.icon} ${role.name}</span>
                                <span class="info-value">${Characters.getFullName(advisor)}</span>
                            </div>
                        `;
                        // How able a councillor is, and how loyal, is known inside the court
                        const courtWhy = intel('court');
                        if (courtWhy) lordHtml += `
                            <div class="info-row" style="padding-left:20px;">
                                <span class="info-label" style="font-size:11px">Skill ${advisor.skills[role.primarySkill]}/20${badge(courtWhy)}</span>
                                <span class="info-value" style="color:${loyaltyColor}; font-size:11px">Loyalty: ${advisor.loyalty}%</span>
                            </div>
                        `;
                    }
                }
            }
        } else if (kingdom.lord) {
            const lord = kingdom.lord;
            const traitNames = (lord.traits || []).map(t => t.name).join(', ');
            lordHtml = `
                <div class="info-section-title">Lord</div>
                <div class="info-row">
                    <span class="info-label">Age</span>
                    <span class="info-value">${lord.age} years</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Traits</span>
                    <span class="info-value">${traitNames || 'None'}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Ambition</span>
                    <span class="info-value">${lord.ambition}/10</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Martial</span>
                    <span class="info-value">${lord.martial}/10</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Diplomacy</span>
                    <span class="info-value">${lord.diplomacy}/10</span>
                </div>
            `;
        }

        // Religion & Culture info for the kingdom
        let religionHtml = '';
        if (knows('religion') && kingdom.religion && typeof Religion !== 'undefined') {
            const faith = Religion.FAITHS[kingdom.religion.faithId];
            religionHtml = `
                <div class="info-section-title">Religion</div>
                <div class="info-row">
                    <span class="info-label">Faith</span>
                    <span class="info-value" style="color:var(--gold);">${faith ? faith.icon : ''} ${kingdom.religion.name}</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Piety</span>
                    <span class="info-value">${Math.floor(kingdom.religion.piety)}/100</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Unity</span>
                    <span class="info-value">${Math.floor(kingdom.religion.unity)}/100</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Holy Sites</span>
                    <span class="info-value">${kingdom.religion.holySites ? kingdom.religion.holySites.length : 0}</span>
                </div>
                ${kingdom.religion.pilgrimIncome > 0 ? `<div class="info-row"><span class="info-label">Pilgrim Income</span><span class="info-value">+${kingdom.religion.pilgrimIncome}/day</span></div>` : ''}
                ${kingdom.religion.heresies && kingdom.religion.heresies.length > 0 ? `<div class="info-row"><span class="info-label">⚠️ Heresies</span><span class="info-value" style="color:#e74c3c;">${kingdom.religion.heresies.map(h => h.name).join(', ')}</span></div>` : ''}
            `;
        }

        let cultureHtml = '';
        if (knows('peoples') && kingdom.cultureData && typeof Culture !== 'undefined') {
            cultureHtml = `
                <div class="info-section-title">Cultural</div>
                <div class="info-row">
                    <span class="info-label">Tradition</span>
                    <span class="info-value">${kingdom.cultureData.tradition ? kingdom.cultureData.tradition.icon + ' ' + kingdom.cultureData.tradition.name : kingdom.culture}</span>
                </div>
                ${KingdomBonuses.describeTradition(kingdom.cultureData.tradition).length ? `<div class="info-row">
                    <span class="info-label">Tradition bonuses</span>
                    <span class="info-value" style="font-size: 11px;">${KingdomBonuses.describeTradition(kingdom.cultureData.tradition).join(', ')}</span>
                </div>` : ''}
                <div class="info-row">
                    <span class="info-label">Influence</span>
                    <span class="info-value">${Math.floor(kingdom.cultureData.influence)}/100</span>
                </div>
                <div class="info-row">
                    <span class="info-label">Scholarship</span>
                    <span class="info-value">${Math.floor(kingdom.cultureData.scholarship)}/100</span>
                </div>
                ${(() => {
                    const d = Culture.describeKingdom(kingdom);
                    return `<div class="info-row">
                        <span class="info-label">Culture effects</span>
                        <span class="info-value" style="font-size: 11px;">${d.effects.join(', ')}</span>
                    </div>
                    ${d.buildings.length ? `<div class="info-row"><span class="info-label">Cultural buildings</span><span class="info-value" style="font-size: 11px;">${d.buildings.join(', ')}</span></div>` : ''}
                    ${d.events.length ? `<div class="info-row"><span class="info-label">Cultural events</span><span class="info-value" style="font-size: 11px;">${d.events.join(', ')}</span></div>` : ''}`;
                })()}
            `;
        }

        body.innerHTML = `
            <div class="info-row">
                <span class="info-label">Ruler</span>
                <span class="info-value">${knows('ruler') ? kingdom.ruler : '<span style="color:#666;">Unknown</span>'}</span>
            </div>
            ${(() => {
                // Two crowns on one head (systems/realmUnions.js)
                const un = knows('ruler') ? RealmUnions.describe(this.game.world, kingdom) : null;
                return un ? `<div class="info-row"><span class="info-label">Union</span><span class="info-value" style="font-size: 11px; color: var(--gold);" title="${un.text.replace(/"/g, '&quot;')}">👑 ${un.role === 'junior' ? `Ruled from ${Names.realm(un.partnerName)}` : `Also wears the crown of ${Names.realm(un.partnerName)}`}${un.role === 'junior' ? ` · lords ${un.mood}` : ''}</span></div>` : '';
            })()}
            <div class="info-row">
                <span class="info-label">Culture</span>
                <span class="info-value">${knows('peoples') ? kingdom.culture : '<span style="color:#666;">Unknown</span>'}</span>
            </div>
            ${lordHtml}
            <div class="info-section-title">Kingdom Stats</div>
            <div class="info-row">
                <span class="info-label">Territory</span>
                <span class="info-value">${(kingdom.territory || []).length} tiles</span>
            </div>
            <div class="info-row">
                <span class="info-label">Population</span>
                <span class="info-value">${Utils.formatNumber(kingdom.population || 0)}</span>
            </div>
            ${typeof kingdom.stability === 'number' ? `<div class="info-row">
                <span class="info-label">Stability</span>
                <span class="info-value" style="color:${KingdomStability.color(kingdom.stability)};">🏛️ ${Math.round(kingdom.stability)}/100 · ${KingdomStability.label(kingdom.stability)}${whyIcon(stabilityWhy(Causes.stability(kingdom, this.game.world)), 'Why?')}</span>
            </div>` : ''}
            ${(() => {
                // The crown's policies: a player-king's edicts, any crown's Royal Post (systems/kingship.js)
                const pol = Kingship.crownPolicies(this.game.player, this.game.world, kingdom.id);
                return pol.length ? `<div class="info-row"><span class="info-label">Crown policy</span><span class="info-value" style="font-size: 11px;">${pol.map(p => `${p.icon} ${p.label}${p.id === 'royal_post' ? ` (${p.text})` : ''}`).join(' · ')}</span></div>` : '';
            })()}
            ${intel('military') ? `<div class="info-row">
                <span class="info-label">Military${badge(intel('military'))}</span>
                <span class="info-value" title="Standing army / what the realm can support">⚔️ ${Utils.formatNumber(kingdom.military || 0)}${typeof kingdom.militaryCap === 'number' ? ` <span style="opacity:0.6;">/ ${Utils.formatNumber(kingdom.militaryCap)}</span>` : ''}</span>
            </div>` : knows('military') ? `<div class="info-row">
                <span class="info-label">Military</span>
                <span class="info-value">⚔️ ${rumour(RealmIntel.band('military', kingdom.military))}</span>
            </div>` : `<div class="info-row">
                <span class="info-label">Military</span>
                <span class="info-value" style="color:#666;">Unknown</span>
            </div>`}
            ${knows('military') && kingdom.navy ? `<div class="info-row">
                <span class="info-label">Fleet</span>
                <span class="info-value" title="Royal fleet strength / what its ports and treasury can keep afloat">⚓ ${intel('military') ? `${Utils.formatNumber(kingdom.navy.strength || 0)} <span style="opacity:0.6;">/ ${Utils.formatNumber(kingdom.navy.cap || 0)}` : `${rumour(RealmIntel.band('fleet', kingdom.navy.strength))} <span style="opacity:0.6;">`} · ${kingdom.navy.ports || 0} port${kingdom.navy.ports === 1 ? '' : 's'}</span>${KingdomNavy.isBlockaded(kingdom) ? ` <span style="color:#e67e22;">· blockaded by ${KingdomNavy.blockaders(kingdom).map(id => (this.game.world.getKingdom(id) || {}).name || id).join(', ')}</span>` : ''}</span>
            </div>` : ''}
            ${intel('books') ? `<div class="info-row">
                <span class="info-label">Treasury${badge(intel('books'))}</span>
                <span class="info-value">💰 ${Utils.formatNumber(Math.round(kingdom.treasury || 0))}</span>
            </div>` : knows('economy') ? `<div class="info-row">
                <span class="info-label">Treasury</span>
                <span class="info-value">💰 ${rumour(RealmIntel.band('treasury', kingdom.treasury))}</span>
            </div>` : `<div class="info-row">
                <span class="info-label">Treasury</span>
                <span class="info-value" style="color:#666;">Unknown</span>
            </div>`}
            <p style="margin-top:12px; color: var(--text-secondary); font-size: 12px; font-style: italic;">
                "${kingdom.description || 'Little is written of this realm.'}"
            </p>
            ${religionHtml}
            ${cultureHtml}
            ${warsHtml ? `<div class="info-section-title">Active Wars</div>${warsHtml}` : ''}
            ${alliesHtml ? `<div class="info-section-title">Allies</div>${alliesHtml}` : ''}
            <div class="info-section-title">Relations</div>
            ${relationsHtml}
            <div class="info-section-title">Your Reputation</div>
            <div class="info-row">
                <span class="info-label">Standing</span>
                <span class="info-value">${(this.game.player.reputation && this.game.player.reputation[kingdom.id]) || 0}</span>
            </div>
            ${(() => {
                const fame = Fame.stageIn(this.game.player, kingdom.id);
                const rh = Fame.rivalHouse(this.game.player, kingdom.id);
                return `<div class="info-row" title="${(fame.blurb || '').replace(/"/g, '&quot;')}">
                <span class="info-label">${fame.icon || '🗣️'} Your Name</span>
                <span class="info-value" style="color:${fame.color || 'inherit'};">${fame.label}</span>
            </div>${rh ? `<div class="info-row"><span class="info-label">⚔️ Rival House</span><span class="info-value">${rh.name} (feud ${Math.round(rh.feud)})</span></div>` : ''}`;
            })()}
        `;

        this.showPanel('kingdomPanel');
    },
});
