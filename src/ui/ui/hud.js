// UI — hud methods.
import { UI } from './core.js';
import { Seasons } from '../../world/seasons.js';
import { Utils, ActionMenu, Religion, Economy, Terrain, PlayerEconomy, PlayerMilitary, PlayerReligion, Infrastructure, Peoples, CustomObjects, Characters, Culture, Quests, Technology, Banking, MarketDynamics, Taxation, Hex, SaveLoad, audioManager, NpcFamily, Relationships, Housing, InnerMapCharacters, WEATHER_TYPES, Treasures, InnerMap } from './_imports.js';
import { Traits } from '../../systems/traits.js';
import { NamedLegacy } from '../../systems/namedLegacy.js';
import { GeoNames } from '../../world/geoNames.js';
import { Companions } from '../../systems/companions.js';
import { Ailments } from '../../systems/ailments.js';
import { Crafting } from '../../player/crafting.js';
import { RealmEscort } from '../../player/realmEscort.js';
import { HoldingSieges } from '../../systems/holdingSieges.js';
import { updateCounselBadge } from '../actionMenu/counsel.js';
import { updateFirstStepsCard } from '../firstStepsCard.js';
import { uiZoom } from '../uiScale.js';
import { NpcPortrait } from '../npcPortrait.js';
import { updatePrestigeChip } from '../prestigeChip.js';
import { updateAPChip } from '../apChip.js';
import { Calendar } from '../../systems/calendar.js';
import { Climate } from '../../world/climate.js';
import { Thirst } from '../../player/thirst.js';
import { Barter } from '../../world/barter.js';
import { setCoinless, lede, chips, rowList } from '../actionMenu/uiKit.js';
import { installTimeSkipControls } from '../actionMenu/timeSkip.js';

Object.assign(UI.prototype, {
    setupEventListeners() {
        // Top bar buttons (use ?. for safety in React mode where DOM may not be ready)
        document.getElementById('btnCharacter')?.addEventListener('click', () => this.toggleCharacterPanel());
        document.getElementById('btnSettings')?.addEventListener('click', () => this.showSettingsPanel());
        document.getElementById('btnInventory')?.addEventListener('click', () => this.toggleInventoryPanel()); // also the I key (ui/game/gameLoop.js)
        document.getElementById('btnQuests')?.addEventListener('click', () => this.showQuestsPanel());
        const btnHistory = document.getElementById('btnHistory');
        if (btnHistory) {
            btnHistory.addEventListener('click', () => this.showHistoryPanel());
        }
        document.getElementById('btnTreasury')?.addEventListener('click', () => this.showTreasuryPanel(this.game.player, this.game.world));
        document.getElementById('btnProperties')?.addEventListener('click', () => this.showPropertiesPanel(this.game.player, this.game.world));

        // Dynasties button
        const btnDynasties = document.getElementById('btnDynasties');
        if (btnDynasties) {
            btnDynasties.addEventListener('click', () => this.showDynastiesPanel());
        }

        // Intel Journal button
        const btnIntel = document.getElementById('btnIntel');
        if (btnIntel) {
            btnIntel.addEventListener('click', () => ActionMenu.showIntelJournal(this.game));
        }

        // Sagas journal button (systems/sagas.js)
        document.getElementById('btnSagas')?.addEventListener('click', () => ActionMenu.showSagasJournal(this.game));
        // Letters inbox (systems/courtLetters.js)
        document.getElementById('btnLetters')?.addEventListener('click', () => ActionMenu.showLetters(this.game));
        document.getElementById('btnPeople')?.addEventListener('click', () => ActionMenu.showTownsfolkJournal(this.game));
        // Discoveries log: uncharted lands (systems/discovery.js)
        document.getElementById('btnDiscoveries')?.addEventListener('click', () => ActionMenu.showDiscoveries(this.game));
        // Outlaw lairs you know of (systems/outlawLairs.js)
        document.getElementById('btnOutlaws')?.addEventListener('click', () => ActionMenu.showOutlawLairs(this.game));
        // Deeds & Records: every system's counters, House and reign (systems/deeds.js)
        document.getElementById('btnDeeds')?.addEventListener('click', () => ActionMenu.showDeeds(this.game));
        // The laws of the realms — and, for a ruler, their own to proclaim (ui/actionMenu/laws.js)
        document.getElementById('btnLaws')?.addEventListener('click', () => ActionMenu.showLaws(this.game));
        // The Annals: the life and dynasty told as a book (systems/annals.js)
        document.getElementById('btnAnnals')?.addEventListener('click', () => ActionMenu.showAnnals(this.game));
        // The Almanac of the World: every person, House, place, realm, war and age on record (ui/actionMenu/almanac.js)
        document.getElementById('btnAlmanac')?.addEventListener('click', () => ActionMenu.showAlmanac(this.game));
        // The Timeline of the Realm: the borders and deeds of every season on a map (ui/actionMenu/timeline.js)
        document.getElementById('btnTimeline')?.addEventListener('click', () => ActionMenu.showTimeline(this.game));
        // The Season's Reckoning: what your doings changed last season (systems/reckoning.js)
        document.getElementById('btnReckoning')?.addEventListener('click', () => ActionMenu.showReckoning(this.game, 'last'));
        document.getElementById('btnCalendar')?.addEventListener('click', () => ActionMenu.showCalendar(this.game));
        // The date in the top bar opens the Calendar too
        document.getElementById('turnDisplay')?.addEventListener('click', () => ActionMenu.showCalendar(this.game));

        // Event Log button
        const btnEventLog = document.getElementById('btnEventLog');
        if (btnEventLog) {
            btnEventLog.addEventListener('click', () => this.showEventLogPanel());
        }

        // Technology button
        const btnTech = document.getElementById('btnTechnology');
        if (btnTech) {
            btnTech.addEventListener('click', () => this.showTechnologyPanel(this.game.player, this.game.world));
        }

        // Religion & Culture button
        const btnReligion = document.getElementById('btnReligion');
        if (btnReligion) {
            btnReligion.addEventListener('click', () => this.showReligionCulturePanel(this.game.player, this.game.world));
        }

        // Peoples & Subcultures button
        const btnPeoples = document.getElementById('btnPeoples');
        if (btnPeoples) {
            btnPeoples.addEventListener('click', () => this.showPeoplesPanel());
        }

        // Relationships button (Empire menu)
        const btnRelationships = document.getElementById('btnRelationships');
        if (btnRelationships) {
            btnRelationships.addEventListener('click', () => {
                const tile = this.game.world.getTile(this.game.player.q, this.game.player.r);
                ActionMenu.showRelationshipsMenu(this.game, tile);
            });
        }

        // Travel Party button (Empire menu)
        const btnTravelParty = document.getElementById('btnTravelParty');
        if (btnTravelParty) {
            btnTravelParty.addEventListener('click', () => {
                const tile = this.game.world.getTile(this.game.player.q, this.game.player.r);
                ActionMenu.showTravelPartyMenu(this.game, tile);
            });
        }

        // Council button (Empire menu)
        const btnCouncil = document.getElementById('btnCouncil');
        if (btnCouncil) {
            btnCouncil.addEventListener('click', () => {
                const tile = this.game.world.getTile(this.game.player.q, this.game.player.r);
                ActionMenu.showCouncilMenu(this.game, tile);
            });
        }

        // Global Control buttons
        document.getElementById('btnToggleResources')?.addEventListener('click', () => {
            const renderer = this.game.renderer;
            renderer.showResources = !renderer.showResources;
            const stateEl = document.getElementById('resourceToggleState');
            if (stateEl) {
                stateEl.textContent = renderer.showResources ? 'ON' : 'OFF';
                stateEl.classList.toggle('on', renderer.showResources);
            }
            this.showNotification('Display', `Resource Icons: ${renderer.showResources ? 'ON' : 'OFF'}`, 'info');
        });
        document.getElementById('btnToggleBorders')?.addEventListener('click', () => {
            const renderer = this.game.renderer;
            renderer.showTerritories = !renderer.showTerritories;
            const stateEl = document.getElementById('borderToggleState');
            if (stateEl) {
                stateEl.textContent = renderer.showTerritories ? 'ON' : 'OFF';
                stateEl.classList.toggle('on', renderer.showTerritories);
            }
            this.showNotification('Display', `Kingdom Borders: ${renderer.showTerritories ? 'ON' : 'OFF'}`, 'info');
        });
        // The atlas names of the land and the water (renderer/geoLabels.js), kept in the settings
        document.getElementById('btnToggleGeoNames')?.addEventListener('click', () => {
            const renderer = this.game.renderer;
            renderer.showGeoNames = renderer.showGeoNames === false;
            const stateEl = document.getElementById('geoNamesToggleState');
            if (stateEl) {
                stateEl.textContent = renderer.showGeoNames ? 'ON' : 'OFF';
                stateEl.classList.toggle('on', renderer.showGeoNames);
            }
            UI.saveSettings({ ...UI.loadSettings(), showGeoNames: renderer.showGeoNames });
            this.showNotification('Display', `Place Names: ${renderer.showGeoNames ? 'ON' : 'OFF'}`, 'info');
        });

        // Map modes: listed in the Map dropdown itself (M cycles them; ui/game/gameLoop.js)
        if (typeof document.querySelectorAll === 'function') document.querySelectorAll('[data-map-mode]').forEach(el => {
            el.addEventListener('click', () => this.setMapMode(el.getAttribute('data-map-mode')));
        });
        // Realm ▸ Ledgers and Journal ▸ World Events (they used to hide in the map-mode popup)
        document.getElementById('btnEconomy')?.addEventListener('click', () => ActionMenu.showEconomy(this.game));
        document.getElementById('btnTrends')?.addEventListener('click', () => this.showEconomicTrends());
        document.getElementById('btnCompare')?.addEventListener('click', () => this.showKingdomComparison());
        document.getElementById('btnWorldEvents')?.addEventListener('click', () => this.showEventLog());

        document.getElementById('btnEndTurn')?.addEventListener('click', () => this.game.endDay());

        // ── Sims-style time controls ──
        this._setupTimeControls();

        // --- Civ-style dropdown menu behavior ---
        this.setupCivDropdowns();

        // --- Redesigned HUD navigation (top tabs, left rail, zoom, log) ---
        this._setupHudNav();

        // The purse in the top bar opens the finance tracker (income and spending by kind)
        const goldChip = document.getElementById('tbGoldChip');
        if (goldChip) {
            goldChip.style.cursor = 'pointer';
            goldChip.title = 'Gold: click for your income and spending';
            goldChip.addEventListener('click', () => this.showFinancesPanel(this.game.player, this.game.world));
        }

        // Panel close buttons
        document.getElementById('hexInfoClose')?.addEventListener('click', () => this.hidePanel('hexInfoPanel'));
        document.getElementById('kingdomClose')?.addEventListener('click', () => this.hidePanel('kingdomPanel'));
        document.getElementById('characterClose')?.addEventListener('click', () => this.hidePanel('characterPanel'));

        // ── Sims HUD tab buttons ──
        document.getElementById('simsTabStats')?.addEventListener('click', () => this.switchHudTab('stats'));
        document.getElementById('simsTabRelationships')?.addEventListener('click', () => this.switchHudTab('relationships'));
        document.getElementById('simsTabInventory')?.addEventListener('click', () => this.switchHudTab('inventory'));
    },

    /**
     * Setup Sims-style time control buttons (pause / play / fast / ultra)
     */
    _setupTimeControls() {
        // Old top-bar buttons (hidden but still bound for compatibility)
        const btnPause = document.getElementById('btnTimePause');
        const btnPlay  = document.getElementById('btnTimePlay');
        const btnFast  = document.getElementById('btnTimeFast');
        const btnUltra = document.getElementById('btnTimeUltra');
        const oldButtons = [btnPause, btnPlay, btnFast, btnUltra];

        // New bottom HUD buttons
        const sPause = document.getElementById('simsTimePause');
        const sPlay  = document.getElementById('simsTimePlay');
        const sFast  = document.getElementById('simsTimeFast');
        const sUltra = document.getElementById('simsTimeUltra');
        const newButtons = [sPause, sPlay, sFast, sUltra];

        const allButtons = [...oldButtons, ...newButtons];

        const setSpeed = (speed) => {
            this.game.timeSpeed = speed;
            // Update active state on both sets
            allButtons.forEach(b => { if (b) { b.classList.remove('active', 'paused-flash'); } });
            const activeOld = oldButtons[speed];
            const activeNew = newButtons[speed];
            if (activeOld) activeOld.classList.add('active');
            if (activeNew) activeNew.classList.add('active');
            if (speed === 0) {
                if (btnPause) btnPause.classList.add('paused-flash');
                if (sPause) sPause.classList.add('paused-flash');
            }
        };

        if (btnPause) btnPause.addEventListener('click', () => setSpeed(0));
        if (btnPlay)  btnPlay.addEventListener('click',  () => setSpeed(1));
        if (btnFast)  btnFast.addEventListener('click',  () => setSpeed(2));
        if (btnUltra) btnUltra.addEventListener('click', () => setSpeed(3));

        if (sPause) sPause.addEventListener('click', () => setSpeed(0));
        if (sPlay)  sPlay.addEventListener('click',  () => setSpeed(1));
        if (sFast)  sFast.addEventListener('click',  () => setSpeed(2));
        if (sUltra) sUltra.addEventListener('click', () => setSpeed(3));

        // Wire bottom HUD End Day button
        const simsEndDay = document.getElementById('simsEndDay');
        const btnEndTurn = document.getElementById('btnEndTurn');
        if (simsEndDay && btnEndTurn) {
            simsEndDay.addEventListener('click', () => btnEndTurn.click());
        }

        // Pass the Time: the top bar's ⏳, Shift+Enter (a week), Escape stops it (ui/actionMenu/timeSkip.js)
        installTimeSkipControls(this.game);

        // Keyboard shortcuts: Space = toggle pause, 1/2/3 = speeds, Enter = end the day
        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
            if (e.target.isContentEditable) return;
            if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.repeat && this._canEndDayByKey()) {
                e.preventDefault();
                if (btnEndTurn) btnEndTurn.click();
                return;
            }
            if (e.code === 'Space' && !e.ctrlKey && !e.altKey) {
                e.preventDefault();
                setSpeed(this.game.timeSpeed === 0 ? 1 : 0);
            }
            if (e.key === '1' && !e.ctrlKey && !e.altKey) setSpeed(1);
            if (e.key === '2' && !e.ctrlKey && !e.altKey) setSpeed(2);
            if (e.key === '3' && !e.ctrlKey && !e.altKey) setSpeed(3);
        });
    },

    /**
     * Setup Civ-style dropdown menus for the top bar
     */
    setupCivDropdowns() {
        const menuPairs = [
            { btn: 'civMapBtn', dropdown: 'civMapDropdown' },
            { btn: 'civEmpireBtn', dropdown: 'civEmpireDropdown' },
            { btn: 'civRealmBtn', dropdown: 'civRealmDropdown' },
            { btn: 'civJournalBtn', dropdown: 'civJournalDropdown' },
        ];

        // Toggle dropdown on button click
        menuPairs.forEach(({ btn, dropdown }) => {
            const btnEl = document.getElementById(btn);
            const dropEl = document.getElementById(dropdown);
            if (!btnEl || !dropEl) return;

            btnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                const isOpen = dropEl.classList.contains('open');
                // Close all dropdowns first
                this.closeAllCivDropdowns(menuPairs);
                // Toggle the clicked one
                if (!isOpen) {
                    dropEl.classList.add('open');
                    btnEl.classList.add('active');
                }
            });
        });

        // Close dropdowns when clicking outside
        document.addEventListener('click', () => {
            this.closeAllCivDropdowns(menuPairs);
        });

        // Prevent dropdown clicks from closing (except for action items)
        document.querySelectorAll('.civ-dropdown').forEach(dd => {
            dd.addEventListener('click', (e) => {
                // Close dropdown after clicking an action item (not toggle items)
                const item = e.target.closest('.civ-dropdown-item');
                if (item) {
                    // Don't auto-close for toggle items (resources/borders)
                    const hasToggle = item.querySelector('.civ-dd-toggle');
                    if (!hasToggle) {
                        this.closeAllCivDropdowns(menuPairs);
                    }
                }
                e.stopPropagation();
            });
        });
    },

    /**
     * Close all Civ-style dropdown menus
     */
    closeAllCivDropdowns(menuPairs) {
        menuPairs.forEach(({ btn, dropdown }) => {
            const btnEl = document.getElementById(btn);
            const dropEl = document.getElementById(dropdown);
            if (btnEl) btnEl.classList.remove('active');
            if (dropEl) dropEl.classList.remove('open');
        });
    },

    /**
     * Open action menu at player's current location
     */
    openActionMenu() {
        const tile = this.game.world.getTile(this.game.player.q, this.game.player.r);
        if (tile) {
            ActionMenu.show(this.game, tile);
        }
    },

    /**
     * Update top bar stats display and bottom HUD needs bars
     */
    /**
     * Enter ends the day only on the open map: not with a panel, dialog or
     * menu open (Enter may be theirs), not in a town's inner map, not mid-turn.
     */
    _canEndDayByKey() {
        const g = this.game;
        if (!g || !g.player || g.isProcessingTurn || g.player.isMoving) return false;
        if (typeof document === 'undefined') return false;
        if (document.getElementById('customPanel')) return false;
        if (document.getElementById('actionMenu') || document.querySelector('.modal-panel:not(.hidden), [role="dialog"]')) return false;
        if (InnerMap && InnerMap.active) return false;
        return true;
    },

    /** The End Turn button glows once the day's action points are spent: nothing left but to rest. */
    _markDaySpent(player) {
        const btn = document.getElementById('simsEndDay');
        if (!btn) return;
        const spent = !!player && (player.actionPoints || 0) < 1 && !player.isMoving;
        btn.classList.toggle('hud-end-turn--spent', spent);
        btn.title = spent ? 'Out of action points: end the day (Enter)' : 'End the day (Enter)';
    },

    updateStats(player, world) {
        this._markDaySpent(player);
        // The day's action points beside the clock (ui/apChip.js; the game loop keeps it live too)
        updateAPChip(player);
        // Character traits gained or lost since the last refresh
        for (const n of Traits.drainNotices(player)) {
            this.showNotification(n.title, n.text, n.kind === 'gained' ? 'success' : 'warning');
        }
        // Travelling companions' comments, gripes, bonds and losses
        for (const n of Companions.drainNotices(player)) {
            this.showNotification(n.title, n.text, n.type || 'info');
        }
        document.getElementById('goldValue').textContent = Utils.formatNumber(player.gold);
        document.getElementById('karmaValue').textContent = player.karma;
        document.getElementById('renownValue').textContent = player.renown;

        // Add movement points display
        const movementDisplay = document.getElementById('movementValue');
        if (movementDisplay) {
            movementDisplay.textContent = `${Math.floor(player.movementRemaining)}/${player.maxStamina}`;
        }

        // Update action points display
        const apDisplay = document.getElementById('apValue');
        if (apDisplay) {
            const ap = player.actionPoints != null ? player.actionPoints : 10;
            const maxAp = player.maxActionPoints || 10;
            apDisplay.textContent = `${ap}/${maxAp}`;
            apDisplay.style.color = ap === 0 ? '#e74c3c' : ap <= 3 ? '#f39c12' : '';
        }

        // Update food display
        const foodDisplay = document.getElementById('foodValue');
        if (foodDisplay) {
            const foodCount = player.getFoodCount ? player.getFoodCount() : 0;
            foodDisplay.textContent = foodCount;
            foodDisplay.style.color = foodCount === 0 ? '#e74c3c' : foodCount < 10 ? '#f39c12' : '';
        }

        // Update HP display
        const hpDisplay = document.getElementById('hpValue');
        if (hpDisplay) {
            const hp = player.health != null ? player.health : 100;
            const maxHp = player.maxHealth || 100;
            hpDisplay.textContent = `${hp}/${maxHp}`;
            const pct = hp / maxHp;
            hpDisplay.style.color = pct <= 0.25 ? '#e74c3c' : pct <= 0.5 ? '#f39c12' : '';
        }

        // === Update Bottom HUD (Sims-style needs bars) ===
        this._updateSimsHUD(player, world);

        // === Update redesigned HUD regions (top bar, right rail, char card) ===
        this.updateTopBarResources(player, world);
        this.updateCharacterCard(player);
        this.updateMoodMeter(player);
        this.updateObjectivePanel(player);
        this.updateRegionPanel(player, world);
        this.updateEventsPanel();
        updateCounselBadge(this.game);
        // The guided first month: credit steps just done, redraw the tracker (ui/firstStepsCard.js)
        updateFirstStepsCard(this.game);

        // Show jail status if active
        let jailEl = document.getElementById('jailDisplay');
        if (player.jailState) {
            if (!jailEl) {
                jailEl = document.createElement('div');
                jailEl.id = 'jailDisplay';
                // Click: walk the cell on the jail map (ui/innerMapJail.js)
                if (jailEl.setAttribute) {
                    jailEl.setAttribute('data-am-act', 'enterJailMap');
                    jailEl.setAttribute('title', 'Walk your cell: your pallet, the loose flagstone, the cell door, your cellmates');
                }
                // (hung under the top bar's middle: in the bar's row it was squeezed off its right edge)
                jailEl.style.cssText = 'position: absolute; top: calc(100% + 26px); left: 50%; transform: translateX(-50%); white-space: nowrap; z-index: 5; color: #e74c3c; font-weight: bold; font-size: 12px; text-align: center; padding: 4px 8px; background: rgba(20,12,10,0.88); border: 1px solid rgba(231,76,60,0.6); border-radius: 4px; cursor: pointer;';
                const topBar = document.getElementById('topBar');
                if (topBar) topBar.appendChild(jailEl);
            }
            jailEl.textContent = `\ud83d\udd12 In Jail \u2014 ${player.jailState.daysRemaining} day(s) remain (${player.jailState.offense})`;
            jailEl.style.display = 'block';
        } else if (jailEl) {
            jailEl.style.display = 'none';
        }

        // Holdings under siege (systems/holdingSieges.js): a banner that opens the panel
        let siegeEl = document.getElementById('holdingSiegeBanner');
        const besieged = HoldingSieges.list(player);
        if (besieged.length) {
            if (!siegeEl) {
                siegeEl = document.createElement('div');
                siegeEl.id = 'holdingSiegeBanner';
                if (siegeEl.setAttribute) siegeEl.setAttribute('data-am-act', 'showHoldingSiegesPanel');
                siegeEl.style.cssText = 'position: absolute; top: calc(100% + 56px); left: 50%; transform: translateX(-50%); white-space: nowrap; z-index: 5; color: #ffb4a0; font-weight: bold; font-size: 12px; text-align: center; padding: 4px 8px; background: rgba(60,18,14,0.9); border: 1px solid rgba(231,76,60,0.6); border-radius: 4px; cursor: pointer;';
                const topBar = document.getElementById('topBar');
                if (topBar) topBar.appendChild(siegeEl);
            }
            const worst = besieged.reduce((a, b) => (b.stores < a.stores ? b : a), besieged[0]);
            siegeEl.textContent = besieged.length === 1
                ? `🏰 ${worst.name} is under siege — day ${world.day - worst.startDay}, ${Math.round(worst.stores)} days of food. Click to act.`
                : `🏰 ${besieged.length} holdings under siege — ${worst.name} has ${Math.round(worst.stores)} days of food. Click to act.`;
            siegeEl.style.display = 'block';
        } else if (siegeEl) {
            siegeEl.style.display = 'none';
        }

        // Show servitude status if active
        let servitudeEl = document.getElementById('servitudeDisplay');
        if (player.indenturedServitude) {
            if (!servitudeEl) {
                servitudeEl = document.createElement('div');
                servitudeEl.id = 'servitudeDisplay';
                servitudeEl.style.cssText = 'color: #e74c3c; font-weight: bold; font-size: 12px; text-align: center; padding: 4px 8px; background: rgba(231,76,60,0.15); border-radius: 4px; margin-top: 4px;';
                const topBar = document.getElementById('topBar');
                if (topBar) topBar.appendChild(servitudeEl);
            }
            servitudeEl.textContent = `⛓️ Indentured Servitude — ${player.indenturedServitude.daysRemaining} days remain`;
            servitudeEl.style.display = 'block';
        } else if (servitudeEl) {
            servitudeEl.style.display = 'none';
        }

        this._topBarDate(world);
    },

    /**
     * The date in the top bar (a button: it opens the Calendar). One line for
     * the world map and the town map alike: the hour, today's weather, the day
     * and the season (lean, when it is), the year, and the building you are in.
     * Its card on hover: the weather's effects, the season's outlook, the day
     * of the year and the days played (systems/calendar.js).
     */
    _topBarDate(world = this.game && this.game.world) {
        const turnEl = document.getElementById('turnDisplay');
        if (!turnEl || !world) return;
        const dayInSeason = ((world.day - 1) % 30) + 1;
        // The hour (the one clock: InnerMap's, which the town map runs and a day's end resets)
        let clock = '';
        if (InnerMap && typeof InnerMap.getTimeString === 'function' && Number.isFinite(InnerMap.timeOfDay)) {
            const period = typeof InnerMap.getTimePeriod === 'function' ? InnerMap.getTimePeriod() : null;
            const periodIcons = { morning: '🌅', midday: '☀️', afternoon: '🌤️', evening: '🌇', night: '🌙' };
            clock = `${periodIcons[period] || '🕐'} ${InnerMap.getTimeString()} · `;
        }
        // Today's weather where the player stands
        let wxText = '', wxTitle = '';
        if (world.weather && this.game && this.game.player) {
            const wx = world.weather.getWeather(this.game.player.q, this.game.player.r);
            const info = WEATHER_TYPES[wx.type];
            if (info) {
                wxText = `${info.icon} `;
                const fx = world.weather.describeEffects(wx.type);
                wxTitle = fx ? `${info.name}: ${fx}` : info.name;
            }
        }
        // The season's outlook: what's producing, what's cheap or dear (world/seasons.js)
        const outlook = Seasons.outlook(world.day);
        const leanMark = outlook.lean ? ' · Lean' : '';
        const inside = InnerMap && InnerMap.active && InnerMap._insideBuilding;
        const where = inside && inside.name ? ` · ${inside.name}` : '';
        const text = `${clock}${wxText}Day ${dayInSeason} of ${world.season}${leanMark}, Year ${world.year}${where}`;
        if (turnEl.textContent !== text) turnEl.textContent = text;
        // The card: weather, the season, and the year so far
        const cal = Calendar.date(world);
        const played = Calendar.daysPlayed(world);
        // The climate's era where you stand (world/climate.js): a little ice age, a drought...
        let climate = null;
        try {
            const pl = this.game && this.game.player;
            const d = pl ? Climate.describe(world, pl.q, pl.r) : null;
            climate = d ? d.text : null;
        } catch (e) { climate = null; }
        const title = [
            wxTitle,
            [`${outlook.icon} ${world.season}, day ${outlook.dayInSeason} of 30`, outlook.note, outlook.summary].filter(Boolean).join('\n'),
            climate,
            `Day ${cal.dayOfYear} of ${cal.daysInYear} of the year · ${played.toLocaleString()} day${played === 1 ? '' : 's'} played`,
            'Click to open the Calendar',
        ].filter(Boolean).join('\n\n');
        if (turnEl.title !== title) turnEl.title = title;
    },

    /**
     * Update the Sims-style bottom HUD — needs bars, resources, day display
     */
    _updateSimsHUD(player, world) {
        // ── Sims-style 6 Needs Bars (hidden while the needs system is off) ──
        const needsStrip = document.getElementById('hudNeeds');
        if (needsStrip) needsStrip.classList.toggle('hidden', !(player.needsEnabled && player.needs));
        if (player.needsEnabled && player.needs) {
            const needBars = {
                hunger:  'simsHungerBar',
                energy:  'simsEnergyBar',
                social:  'simsSocialBar',
                fun:     'simsFunBar',
                hygiene: 'simsHygieneBar',
                comfort: 'simsComfortBar',
            };
            for (const [need, barId] of Object.entries(needBars)) {
                const pct = Math.round(player.needs[need]);
                this._setNeedBar(barId, null, pct, '');
                const bar = document.getElementById(barId);
                const cell = bar && bar.closest ? bar.closest('.hud-need') : null;
                let tip = `${need.charAt(0).toUpperCase()}${need.slice(1)}: ${pct}%`;
                // Clothes cap hygiene: say so on the bar (player/core/needs.js)
                if (need === 'hygiene' && player.clothesState) {
                    const cs = player.clothesState();
                    tip += `
Clothes: ${cs.icon} ${cs.label} (${cs.freshness}%)`;
                    if (cs.capped) tip += ` — you can't get cleaner than ${cs.cap}% until they're washed`;
                }
                if (cell) cell.title = tip;
            }
            // Thirst, beside the needs (player/thirst.js)
            {
                const t = Thirst.level(player);
                this._setNeedBar('simsThirstBar', null, t, '');
                const bar = document.getElementById('simsThirstBar');
                const cell = bar && bar.closest ? bar.closest('.hud-need') : null;
                if (cell) {
                    const L = Thirst.label(player);
                    cell.title = `Thirst: ${t}% (${L.label})
Water carried: ${Thirst.held(player)} of ${Thirst.capacity(player)} draughts
Click for water`;
                    if (!cell._thirstClick) {
                        cell._thirstClick = true;
                        cell.style.cursor = 'pointer';
                        cell.addEventListener('click', () => { const g = this.game; if (g && g.player) ActionMenu.showWater(g); });
                    }
                }
            }
        }

        // Mood indicator
        if (player.getMood) {
            const mood = player.getMood();
            const moodIcon = document.getElementById('simsMoodIcon');
            const moodLabel = document.getElementById('simsMoodLabel');
            if (moodIcon) moodIcon.textContent = mood.icon;
            if (moodLabel) moodLabel.textContent = mood.label;

            // Color the mood label based on score
            if (moodLabel) {
                if (mood.score >= 70) moodLabel.style.color = '#2ecc71';
                else if (mood.score >= 50) moodLabel.style.color = '#f1c40f';
                else if (mood.score >= 30) moodLabel.style.color = '#e67e22';
                else moodLabel.style.color = '#e74c3c';
            }

            // Update diamond portrait border + plumbob color based on mood
            const diamond = document.getElementById('simsPortrait');
            const plumbob = document.getElementById('simsPlumbob');
            if (diamond) {
                diamond.classList.remove('mood-happy', 'mood-neutral', 'mood-bad');
                if (mood.score >= 60) diamond.classList.add('mood-happy');
                else if (mood.score >= 35) diamond.classList.add('mood-neutral');
                else diamond.classList.add('mood-bad');
            }
            if (plumbob) {
                if (mood.score >= 60) { plumbob.style.color = '#2ecc71'; plumbob.style.filter = 'drop-shadow(0 0 6px rgba(46,204,113,0.5))'; }
                else if (mood.score >= 35) { plumbob.style.color = '#f1c40f'; plumbob.style.filter = 'drop-shadow(0 0 6px rgba(241,196,15,0.5))'; }
                else { plumbob.style.color = '#e74c3c'; plumbob.style.filter = 'drop-shadow(0 0 6px rgba(231,76,60,0.5))'; }
            }
        }

        // Wounds and sickness: one icon each, tooltip with effects and time left
        const condEl = document.getElementById('hudConditions');
        if (condEl) {
            const info = Ailments.describe(player, world);
            const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
            const html = info.map(a => {
                const cls = a.infected ? ' infected' : (a.note && a.note.startsWith('This stage can kill') ? ' deadly' : '');
                return `<span class="hud-condition${cls}" title="${esc(Ailments.tooltip(a))}">${a.icon}</span>`;
            }).join('');
            if (condEl.innerHTML !== html) condEl.innerHTML = html;
        }

        // Day display
        const simsDay = document.getElementById('simsDay');
        if (simsDay && world) {
            const dayInSeason = ((world.day - 1) % 30) + 1;
            simsDay.textContent = `Day ${dayInSeason}`;
        }
    },

    /**
     * Helper: set a Sims-style need bar width, color class, and value text
     */
    _setNeedBar(barId, valId, pct, text) {
        const bar = document.getElementById(barId);
        const val = document.getElementById(valId);
        if (bar) {
            bar.style.width = pct + '%';
            bar.className = 'sims-need-bar-fill ' + (pct > 60 ? 'high' : pct > 25 ? 'mid' : 'low');
        }
        if (val) val.textContent = text;
    },

    // ══════════════════════════════════════════════════════════════════════════
    // SIMS HUD TAB SWITCHING (click active tab to collapse, click another to expand)
    // ══════════════════════════════════════════════════════════════════════════
    /**
     * Switch the center bar of the bottom HUD between pages: stats, relationships, inventory.
     * Clicking the already-active tab collapses the panel.
     * Clicking a different tab expands it and switches content.
     */
    switchHudTab(tabId) {
        const wrap = document.getElementById('simsCollapsible');
        const isCollapsed = wrap && wrap.classList.contains('collapsed');

        // If clicking the active tab, toggle collapse
        if (tabId === this._activeHudTab && !isCollapsed) {
            if (wrap) wrap.classList.add('collapsed');
            return;
        }

        // Expand if collapsed
        if (wrap && isCollapsed) {
            wrap.classList.remove('collapsed');
        }

        const tabs = ['stats', 'relationships', 'inventory'];
        const tabBtns = {
            stats: document.getElementById('simsTabStats'),
            relationships: document.getElementById('simsTabRelationships'),
            inventory: document.getElementById('simsTabInventory'),
        };
        const pages = {
            stats: document.getElementById('simsPageStats'),
            relationships: document.getElementById('simsPageRelationships'),
            inventory: document.getElementById('simsPageInventory'),
        };

        // Deactivate all tabs & hide all pages
        for (const t of tabs) {
            if (tabBtns[t]) tabBtns[t].classList.remove('active');
            if (pages[t]) pages[t].classList.add('hidden');
        }

        // Activate selected
        if (tabBtns[tabId]) tabBtns[tabId].classList.add('active');
        if (pages[tabId]) pages[tabId].classList.remove('hidden');

        // Populate content on switch
        if (tabId === 'relationships') {
            this._renderRelationshipsPanel();
            this._setupRelFilters();
        } else if (tabId === 'inventory') {
            this._renderInventoryPanel();
        }

        this._activeHudTab = tabId;
    },

    /**
     * Render the relationship panel as a grid of square tiles.
     * Each tile shows the NPC face; click/hover reveals a tooltip with stats.
     */
    _renderRelationshipsPanel() {
        const body = document.getElementById('simsRelBody');
        if (!body) return;

        const player = this.game?.player;
        if (!player) { body.innerHTML = '<p class="srel-empty">No data available.</p>'; return; }

        // Collect all entries into a flat list, then render as grid
        const entries = []; // { name, icon, preset, badge, badgeClass, score, maxScore, minScore, occupation, age, gender, subtitle, barColor, category }

        // ── SPOUSE & CHILDREN ──
        if (player.spouse) {
            const spouse = Relationships.getNPC(player.spouse);
            if (spouse) {
                const rel = Relationships.getRelationship(player, player.spouse);
                entries.push({
                    name: `${spouse.firstName} ${spouse.dynasty || ''}`.trim(),
                    icon: spouse.icon || (spouse.gender === 'female' ? '👩' : '👨'),
                    preset: spouse.preset || null,
                    badge: '💍 Spouse', badgeClass: 'romantic',
                    score: rel.affection ?? rel.score ?? 0, maxScore: 100, minScore: 0,
                    occupation: spouse.occupation || '', age: spouse.age, gender: spouse.gender,
                    barColor: '#ff69b4', category: 'family romantic',
                });
            }
        }
        if (player.children && player.children.length > 0) {
            for (const child of player.children) {
                if (!child.isAlive) continue;
                entries.push({
                    name: `${child.firstName} ${child.dynasty || ''}`.trim(),
                    icon: child.gender === 'male' ? '👦' : '👧',
                    preset: null,
                    badge: child.gender === 'male' ? '👦 Son' : '👧 Daughter', badgeClass: 'family',
                    score: 75, maxScore: 100, minScore: 0,
                    occupation: '', age: child.age, gender: child.gender,
                    barColor: '#66BB6A', category: 'family',
                });
            }
        }

        // ── INNER MAP NPCs ──
        const innerNpcs = NpcFamily._getInnerMapNpcs();
        const innerShown = new Set();
        if (innerNpcs && innerNpcs.length > 0) {
            const metNpcs = [];
            for (const npc of innerNpcs) {
                if (!npc || !npc.fullName) continue;
                if (!npc._dialogMemory && !player.relationships?.[npc.id]) continue;
                const status = NpcFamily.getPlayerNpcStatus(player, npc);
                metNpcs.push({ npc, status });
                innerShown.add(npc.id);
            }
            metNpcs.sort((a, b) => b.status.score - a.status.score);
            if (metNpcs.length > 0) {
                entries.push({ _sectionLabel: '🏘️ Locals' });
                for (const { npc, status } of metNpcs) {
                    const familyTag = npc.familyGroupId != null ? NpcFamily.getFamilyTagline(npc, innerNpcs) : '';
                    entries.push({
                        name: npc.fullName,
                        icon: npc.icon || '🧑',
                        preset: npc.preset || null,
                        badge: `${status.level.icon} ${status.level.label}`,
                        badgeClass: status.score >= 20 ? 'friend' : status.score <= -20 ? 'rival' : 'neutral',
                        score: status.score, maxScore: 100, minScore: -100,
                        occupation: npc.type ? npc.type.replace(/_/g, ' ') : '',
                        age: npc.age, gender: npc.gender, subtitle: familyTag,
                        barColor: status.level.color || '#888',
                        category: 'locals' + (status.score >= 20 ? ' friends' : '') + (status.score <= -20 ? ' rivals' : ''),
                    });
                }
            }
        }

        // ── PERSISTENT NPCs ──
        const allRels = Object.entries(player.relationships || {});
        const persistentEntries = [];
        for (const [npcId, rel] of allRels) {
            if (npcId === player.spouse) continue;
            const npc = Relationships.getNPC(npcId);
            if (!npc || !npc.isAlive) continue;
            if (innerShown.has(npcId) || innerShown.has(Number(npcId))) continue;
            persistentEntries.push({ npcId, npc, rel });
        }
        persistentEntries.sort((a, b) => (b.rel.score || 0) - (a.rel.score || 0));
        if (persistentEntries.length > 0) {
            entries.push({ _sectionLabel: '🌍 Known People' });
            for (const { npc, rel } of persistentEntries) {
                const label = Relationships.getRelationLabel(rel.score || 0);
                const isRomantic = rel.romantic;
                let badge, badgeClass;
                if (isRomantic) {
                    const stage = Relationships.getCourtingStage(rel.affection || 0, false);
                    badge = `${stage.icon} ${stage.label}`;
                    badgeClass = 'romantic';
                } else {
                    badge = `${label.icon} ${label.label}`;
                    badgeClass = rel.score >= 30 ? 'friend' : rel.score <= -30 ? 'rival' : 'neutral';
                }
                entries.push({
                    name: `${npc.firstName} ${npc.dynasty || ''}`.trim(),
                    icon: npc.icon || '🧑',
                    preset: npc.preset || null,
                    badge, badgeClass,
                    score: rel.score || 0, maxScore: 100, minScore: -100,
                    occupation: npc.occupation || '', age: npc.age, gender: npc.gender,
                    barColor: isRomantic ? '#ff69b4' : (rel.score >= 30 ? '#66BB6A' : rel.score <= -30 ? '#EF5350' : '#888'),
                    category: (isRomantic ? 'romantic' : '') + (rel.score >= 30 ? ' friends' : '') + (rel.score <= -30 ? ' rivals' : ''),
                });
            }
        }

        // ── Empty state ──
        if (entries.length === 0) {
            body.innerHTML = '<p class="srel-empty">You haven\'t met anyone yet.<br>Visit a settlement and talk to people!</p>';
            return;
        }

        // Build grid HTML
        let html = '<div class="srel-grid">';
        for (const entry of entries) {
            if (entry._sectionLabel) {
                html += `<div class="srel-section-label">${entry._sectionLabel}</div>`;
                continue;
            }
            html += this._renderRelTile(entry);
        }
        html += '</div>';
        body.innerHTML = html;

        // Draw sprite portraits into tile canvases
        this._drawTilePortraits(body);

        // Attach click/hover tooltip listeners
        this._attachTileTooltips(body);
    },

    /**
     * Render a single grid tile square.
     */
    _renderRelTile(entry) {
        const { name, icon, preset, badge, badgeClass, score, maxScore = 100, minScore = -100,
                occupation, age, gender, subtitle, barColor, category } = entry;
        const tileClass = badgeClass ? `srel-tile srel-tile--${badgeClass}` : 'srel-tile';
        const firstName = name.split(' ')[0];

        // Encode tooltip data as data attributes
        const genderIcon = gender === 'female' ? '♀' : gender === 'male' ? '♂' : '';
        const occStr = occupation ? occupation.charAt(0).toUpperCase() + occupation.slice(1) : '';
        const range = maxScore - minScore;
        const normalised = Math.max(0, Math.min(100, ((score - minScore) / range) * 100));

        let tile = `<div class="${tileClass}" data-category="${category || 'all'}"`;
        tile += ` data-tt-name="${this._escAttr(name)}"`;
        tile += ` data-tt-badge="${this._escAttr(badge)}"`;
        tile += ` data-tt-badgeclass="${badgeClass || 'neutral'}"`;
        tile += ` data-tt-score="${score}"`;
        tile += ` data-tt-bar="${normalised}"`;
        tile += ` data-tt-barcolor="${barColor}"`;
        tile += ` data-tt-occ="${this._escAttr(occStr)}"`;
        tile += ` data-tt-age="${age || ''}"`;
        tile += ` data-tt-gender="${genderIcon}"`;
        if (subtitle) tile += ` data-tt-subtitle="${this._escAttr(subtitle)}"`;
        tile += `>`;

        // Face — try sprite canvas first, fall back to emoji icon
        if (preset && InnerMapCharacters.isReady()) {
            tile += `<canvas class="srel-tile-face" data-preset="${preset}" width="48" height="48" style="width:42px;height:42px;"></canvas>`;
        } else {
            tile += `<span class="srel-tile-face">${icon}</span>`;
        }
        tile += `<span class="srel-tile-name">${firstName}</span>`;
        tile += `</div>`;
        return tile;
    },

    /** HTML-escape for data attributes */
    _escAttr(s) { return (s || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); },

    /**
     * Draw sprite portraits onto tile canvases that have a data-preset attribute.
     */
    _drawTilePortraits(container) {
        if (!InnerMapCharacters.isReady()) return;
        const canvases = container.querySelectorAll('canvas[data-preset]');
        for (const cvs of canvases) {
            const presetId = cvs.dataset.preset;
            const comp = InnerMapCharacters.getComposited(presetId);
            if (!comp) continue;
            const sheet = comp.idle || comp.walk;
            if (!sheet) continue;
            const ctx = cvs.getContext('2d');
            // Draw frame 0, direction 2 (facing down/towards camera)
            const fw = InnerMapCharacters.FRAME_W;
            const fh = InnerMapCharacters.FRAME_H;
            const dir = 2; // LPC direction rows: up=0, left=1, down=2, right=3
            // (a long weapon's look has 128px cells: its 64px figure sits in the middle)
            const cell = comp.cell || fw, o = (cell - fw) / 2;
            ctx.clearRect(0, 0, cvs.width, cvs.height);
            ctx.drawImage(sheet, o, dir * cell + o, fw, fh, 0, 0, cvs.width, cvs.height);
        }
    },

    /**
     * Attach hover & click tooltip behavior to relationship tiles
     */
    _attachTileTooltips(container) {
        // Create or reuse tooltip element
        let tooltip = document.getElementById('srelTooltip');
        if (!tooltip) {
            tooltip = document.createElement('div');
            tooltip.id = 'srelTooltip';
            tooltip.className = 'srel-tooltip';
            document.body.appendChild(tooltip);
        }

        let activeTile = null;
        let hideTimeout = null;

        const showTooltip = (tile) => {
            clearTimeout(hideTimeout);
            if (activeTile) activeTile.classList.remove('active');
            activeTile = tile;
            tile.classList.add('active');

            // dataset hands back the attribute values decoded, so escape them
            // again before they go into innerHTML
            const raw = tile.dataset;
            const d = {};
            for (const k of Object.keys(raw)) d[k] = this._escAttr(raw[k]);
            let html = `<div class="srel-tooltip-name">${d.ttName}</div>`;
            html += `<span class="srel-tooltip-badge ${d.ttBadgeclass}">${d.ttBadge}</span>`;
            if (d.ttSubtitle) html += `<div style="font-size:9px;color:rgba(160,196,176,0.4);font-style:italic;margin-top:3px;">${d.ttSubtitle}</div>`;
            html += `<hr class="srel-tooltip-divider">`;
            if (d.ttOcc) html += `<div class="srel-tooltip-row"><span>Occupation</span><span>${d.ttOcc}</span></div>`;
            if (d.ttAge) html += `<div class="srel-tooltip-row"><span>Age</span><span>${d.ttAge}</span></div>`;
            if (d.ttGender) html += `<div class="srel-tooltip-row"><span>Gender</span><span>${d.ttGender}</span></div>`;
            html += `<div class="srel-tooltip-row"><span>Relationship</span><span>${d.ttScore}</span></div>`;
            html += `<div class="srel-bar-bg"><div class="srel-bar-fill" style="width:${d.ttBar}%;background:${d.ttBarcolor};"></div></div>`;
            tooltip.innerHTML = html;

            // Position above the tile (the tooltip is zoomed: rects → its own px)
            const z = uiZoom();
            const rect = tile.getBoundingClientRect();
            const maxLeft = window.innerWidth / z - tooltip.offsetWidth - 4;
            const left = Math.min(maxLeft, (rect.left + rect.width / 2) / z - tooltip.offsetWidth / 2);
            tooltip.style.left = Math.max(4, left) + 'px';
            let top = rect.top / z - tooltip.offsetHeight - 8;
            // No room above: flip below the tile
            if (top < 4) top = rect.bottom / z + 8;
            tooltip.style.top = Math.max(4, Math.min(window.innerHeight / z - tooltip.offsetHeight - 4, top)) + 'px';
            tooltip.classList.add('visible');
        };

        const hideTooltip = () => {
            hideTimeout = setTimeout(() => {
                tooltip.classList.remove('visible');
                if (activeTile) activeTile.classList.remove('active');
                activeTile = null;
            }, 200);
        };

        const tiles = container.querySelectorAll('.srel-tile');
        tiles.forEach(tile => {
            tile.addEventListener('mouseenter', () => showTooltip(tile));
            tile.addEventListener('mouseleave', hideTooltip);
            tile.addEventListener('click', (e) => {
                e.stopPropagation();
                if (activeTile === tile && tooltip.classList.contains('visible')) {
                    hideTooltip();
                } else {
                    showTooltip(tile);
                }
            });
        });

        // Hide on any click outside a tile (tile clicks stop propagation).
        // One document listener for the tooltip's lifetime: a { once } listener
        // per render only worked for the first outside click.
        if (!tooltip._outsideClickBound) {
            tooltip._outsideClickBound = true;
            document.addEventListener('click', () => {
                if (!tooltip.classList.contains('visible')) return;
                tooltip.classList.remove('visible');
                document.querySelectorAll('.srel-tile.active').forEach(t => t.classList.remove('active'));
            });
        }
    },

    /**
     * Render a lightweight inventory summary inside the HUD inventory tab
     */
    _renderInventoryPanel() {
        const body = document.getElementById('simsInvBody');
        if (!body) return;
        const player = this.game?.player;
        if (!player || !player.inventory || Object.keys(player.inventory).length === 0) {
            body.innerHTML = '<p class="srel-empty">Your pack is empty.</p>';
            return;
        }

        let html = '';
        for (const [itemId, quantity] of Object.entries(player.inventory)) {
            if (quantity <= 0) continue;
            const item = PlayerEconomy.GOODS ? PlayerEconomy.GOODS[itemId.toUpperCase()] : null;
            const fallbackName = itemId.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
            const icon = (item && item.icon) ? item.icon : '📦';
            const name = (item && item.name) ? item.name : fallbackName;
            const fx = Treasures.describe(itemId);
            const qTag = Crafting.qualityTag(player, itemId);
            const tip = `${name} ×${quantity}${qTag ? ` [${qTag}]` : ''}${item && item.basePrice ? ` (~${Utils.formatGold(item.basePrice)}g each)` : ''}${fx.length ? ' — ' + fx.join('; ') : ''}`.replace(/"/g, '&quot;');
            html += `<div class="sinv-tile" title="${tip}">`;
            html += `<span class="sinv-tile-icon">${icon}</span>`;
            if (quantity > 1) html += `<span class="sinv-tile-qty">${quantity}</span>`;
            html += `<span class="sinv-tile-name">${name}${qTag ? ` <span class="sinv-tile-quality">${Crafting.bestTier(player, itemId).icon}</span>` : ''}</span>`;
            html += `</div>`;
        }
        body.innerHTML = html || '<p class="srel-empty">Your pack is empty.</p>';
    },

    /**
     * Wire up the relationship filter buttons
     */
    _setupRelFilters() {
        const container = document.getElementById('simsRelFilters');
        if (!container) return;
        const buttons = container.querySelectorAll('.srel-filter-btn');

        // The panel re-renders every time the tab opens: keep the chosen
        // filter applied to the fresh tiles
        const current = container.querySelector('.srel-filter-btn.active');
        if (current) this._applyRelFilter(current.dataset.filter);

        // Bind once — this runs on every switch to the tab, and stacking a
        // listener per visit re-ran the filter once per past visit
        if (container.dataset.bound) return;
        container.dataset.bound = '1';

        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                // Toggle active state
                buttons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this._applyRelFilter(btn.dataset.filter);
            });
        });
    },

    /** Show only the relationship tiles in `filter` ('all' shows every tile). */
    _applyRelFilter(filter) {
        const body = document.getElementById('simsRelBody');
        if (!body || !filter) return;
        const tiles = body.querySelectorAll('.srel-tile');
        const sections = body.querySelectorAll('.srel-section-label');

        if (filter === 'all') {
            tiles.forEach(c => c.style.display = '');
            sections.forEach(s => s.style.display = '');
        } else {
            tiles.forEach(c => {
                const cats = (c.dataset.category || '').split(' ');
                c.style.display = cats.includes(filter) ? '' : 'none';
            });
            // Hide section labels if all their following tiles are hidden
            sections.forEach(s => {
                let nextEl = s.nextElementSibling;
                let anyVisible = false;
                while (nextEl && !nextEl.classList.contains('srel-section-label')) {
                    if (nextEl.classList.contains('srel-tile') && nextEl.style.display !== 'none') {
                        anyVisible = true;
                    }
                    nextEl = nextEl.nextElementSibling;
                }
                s.style.display = anyVisible ? '' : 'none';
            });
        }
    },
});

// ══════════════════════════════════════════════════════════════════════════
// REDESIGNED HUD — pure display helpers (module scope; not on the prototype)
// ══════════════════════════════════════════════════════════════════════════

/** Alignment label: "Unaligned" when the player owes no allegiance. */
function hudAlignment(player) {
    if (player.allegiance == null) return 'Unaligned';
    if (player.kingdomTitle === 'king' && player.rulerTitle) return player.rulerTitle;
    // A titled subject (a great lord's "Duke of Crownhaven") is named by the title, not "Citizen"
    const t = typeof player.title === 'string' ? player.title.trim() : '';
    if (t && !/^(nobody|citizen|deposed)$/i.test(t)) return t;
    const k = player.kingdomTitle;
    return k ? String(k).charAt(0).toUpperCase() + String(k).slice(1) : 'Citizen';
}

/** Moral stance derived from karma. */
function hudStance(player) {
    const k = player.karma || 0;
    if (k >= 25) return 'Righteous';
    if (k <= -25) return 'Ruthless';
    return 'Neutral';
}

/** Morale % derived from health. Starts at 100 (full health) to match the mockup. */
function hudMorale(player) {
    const hp = player.health != null ? player.health : 100;
    const max = player.maxHealth || 100;
    return Math.max(0, Math.min(100, Math.round((hp / max) * 100)));
}

/** Mood label + icon derived from morale %, reusing the needs.js thresholds. */
function hudMoodFromMorale(pct) {
    if (pct >= 85) return { label: 'Ecstatic', icon: '😄' };
    if (pct >= 70) return { label: 'Happy', icon: '😊' };
    if (pct >= 50) return { label: 'Content', icon: '😐' };
    if (pct >= 30) return { label: 'Tense', icon: '😟' };
    if (pct >= 15) return { label: 'Miserable', icon: '😩' };
    return { label: 'Desperate', icon: '😵' };
}

/** Character level derived from renown + skill totals (1 at game start). */
function hudLevel(player) {
    const renown = player.renown || 0;
    const skillSum = Object.values(player.skills || {}).reduce((a, b) => a + (b || 0), 0);
    return 1 + Math.floor(renown / 100) + Math.floor(skillSum / 50);
}

/** Minimal HTML escaper for injected event strings. */
function hudEscHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/**
 * A notification's message as plain text for the Activity Log: showNotification
 * renders HTML (line breaks, bold, escaped text), the log shows text — so "<br>"
 * read literally there. Breaks become " · ", tags go, entities read as characters
 * (escaped again by hudEscHtml).
 */
function hudPlainMsg(s) {
    return String(s == null ? '' : s)
        .replace(/<br\s*\/?>/gi, ' · ')
        .replace(/<[^>]*>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&');
}

// ══════════════════════════════════════════════════════════════════════════
// REDESIGNED HUD — prototype update methods + navigation (additive)
// ══════════════════════════════════════════════════════════════════════════

Object.assign(UI.prototype, {
    /** Set an element's textContent only when it changed (cheap for the 0.5s loop). */
    _setHudText(id, val) {
        const el = document.getElementById(id);
        if (el && el.textContent !== String(val)) el.textContent = String(val);
    },

    /** Top-bar gold + income + stars (renown) + shields (army strength). */
    updateTopBarResources(player, world) {
        // Before coin (world/barter.js) the purse is the worth of the goods carried:
        // "~120" under a pack, not coins; the panels' purse and prices say so too (uiKit)
        const inKind = Barter.inKind(player);
        setCoinless(inKind);
        this._setHudText('tbGold', inKind ? `~${Utils.formatNumber(Math.floor(Number(player.gold) || 0))}` : Utils.formatGold(player.gold));
        {
            const box = document.getElementById('tbGold');
            const res = box && typeof box.closest === 'function' ? box.closest('.tb-res-gold') : null;
            if (res && res.classList.contains('tb-barter') !== inKind) res.classList.toggle('tb-barter', inKind);
            if (res) {
                const coin = Barter.coinOf(player);
                const tip = inKind
                    ? `Goods worth ~${Math.floor(Number(player.gold) || 0)} — there is no coin here: you pay and are paid in goods${coin > 0 ? ` (your ${Utils.formatGold(coin)} coin waits for a town that uses coin)` : ''}`
                    : 'Gold: click for your income and spending';
                if (res.title !== tip) res.title = tip;
            }
        }

        // Per-day income: the average of the last week's finance snapshots (0 before
        // day 1 ends). One day's robbery or windfall no longer reads as a daily rate;
        // the tooltip tells yesterday apart from the week.
        const hist = Array.isArray(player.financeHistory) ? player.financeHistory : [];
        const week = hist.slice(-7);
        const net = week.length ? Utils.cents(week.reduce((s, f) => s + (Number(f && f.netChange) || 0), 0) / week.length) : 0;
        const last = hist.length ? Utils.cents(Number(hist[hist.length - 1].netChange) || 0) : 0;
        const signed = (v) => `${v >= 0 ? '+' : '−'}${Utils.formatGold(Math.abs(v))}`;
        const incomeStr = `${signed(net)}/d`;
        for (const id of ['tbIncome']) {
            const el = document.getElementById(id);
            if (el) {
                if (el.textContent !== incomeStr) el.textContent = incomeStr;
                el.classList.toggle('negative', net < 0);
                const tip = week.length
                    ? `Average over the last ${week.length} day${week.length === 1 ? '' : 's'}: ${signed(net)} gold a day · yesterday ${signed(last)}. Click the purse for the ledger.`
                    : 'Your gold a day, once a day has ended. Click the purse for the ledger.';
                if (el.title !== tip) el.title = tip;
            }
        }

        this._setHudText('tbStars', player.renown || 0);
        const shields = (typeof PlayerMilitary !== 'undefined' && PlayerMilitary.getArmyStrength)
            ? PlayerMilitary.getArmyStrength(player)
            : (player.army ? player.army.length : 0);
        this._setHudText('tbShields', shields);
        // The realm's household guard riding with you (player/realmEscort.js) in the chip's tooltip
        {
            const chip = document.getElementById('tbShields');
            const box = chip && chip.parentElement;
            const line = RealmEscort.hudLine(player);
            const tip = line ? `Military Strength — 🛡️ ${line}` : 'Military Strength';
            if (box && box.title !== tip) box.title = tip;
        }
        updatePrestigeChip(player, world);
    },

    /** Bottom-left character card: name, alignment, morale, stance, level, portrait. */
    updateCharacterCard(player) {
        this._setHudText('charCardName', (player.name || player.firstName || 'Wanderer').toUpperCase());
        this._setHudText('charCardAlignment', hudAlignment(player));
        this._setHudText('charCardMorale', `${hudMorale(player)}%`);
        this._setHudText('charCardStance', hudStance(player));
        this._setHudText('charCardLevel', hudLevel(player));
        const port = document.getElementById('charCardPortrait');
        if (port) {
            const icon = player.icon || '🧑';
            const glyph = port.firstChild && port.firstChild.nodeType === 3 ? port.firstChild : null;
            if (glyph) { if (glyph.nodeValue !== icon) glyph.nodeValue = icon; }
            else if (!port.dataset || !port.dataset.preset) port.textContent = icon;
            NpcPortrait.attachPlayer(port, player);
        }
        NpcPortrait.attachPlayer(document.getElementById('tbPortrait'), player);
    },

    /** Bottom-bar mood label + meter, derived from morale so it reads high at full health. */
    updateMoodMeter(player) {
        // With the needs system on, the bar shows the real (needs-driven) mood;
        // otherwise fall back to the health-derived morale.
        let pct, mood;
        if (player.needsEnabled && player.needs && typeof player.getMood === 'function') {
            mood = player.getMood();
            pct = Math.max(0, Math.min(100, mood.score));
        } else {
            pct = hudMorale(player);
            mood = hudMoodFromMorale(pct);
        }
        this._setHudText('simsMoodIcon', mood.icon);
        this._setHudText('simsMoodLabel', mood.label.toUpperCase());
        const fill = document.getElementById('moodMeterFill');
        if (fill) fill.style.width = pct + '%';
        const label = document.getElementById('simsMoodLabel');
        if (label && mood.effects) {
            const fx = mood.effects;
            const parts = [];
            if (fx.combatBonus) parts.push('+5% battle power');
            if (fx.charismaBonus) parts.push('+3% trade, +1 diplomacy');
            if (fx.reputationGain) parts.push('+10% reputation gains');
            if (fx.combatPenalty) parts.push('−5% battle power');
            if (fx.charismaPenalty) parts.push('−3% trade, −1 diplomacy');
            if (fx.movementPenalty) parts.push(`${fx.movementPenalty} movement`);
            if (fx.healthDrain) parts.push(`−${fx.healthDrain} health a day`);
            label.title = `Mood ${pct}/100${parts.length ? ' — ' + parts.join(', ') : ''}`;
        }
    },

    /** Right-rail Current Objective, bound to the first active quest. Read-only. */
    updateObjectivePanel(player) {
        const titleEl = document.getElementById('objectiveTitle');
        const descEl = document.getElementById('objectiveDesc');
        const progEl = document.getElementById('objectiveProgress');
        if (!titleEl && !descEl && !progEl) return;
        // The label beside the counter says what is counted (it once always read "Explore hexes")
        const labelEl = document.getElementById('objectiveProgLabel');
        const setLabel = (t) => { if (labelEl && labelEl.textContent !== t) labelEl.textContent = t; };

        const q = player.quests && player.quests.active && player.quests.active[0];
        // No quest: a bounty taken from a notice board is the next thing to do
        const b = !q && Array.isArray(player.activeBounties) ? player.activeBounties[0] : null;
        if (b) {
            const here = b.type === 'delivery' && player.q === b.destQ && player.r === b.destR;
            const left = Number.isFinite(b.daysLimit) ? b.daysLimit - (b.daysElapsed || 0) : null;
            const text = here
                ? `You are in ${b.destName || 'the place'}: hand it over at the 📋 Notice Board (Open Actions).`
                : b.destName ? `Take it to ${b.destName}, then hand it over at its 📋 Notice Board.`
                    : (b.targetQ != null ? `Last seen near (${b.targetQ}, ${b.targetR}).` : (b.description || ''));
            if (titleEl && titleEl.textContent !== b.name) titleEl.textContent = b.name || 'Bounty';
            if (descEl && descEl.textContent !== text) descEl.textContent = text;
            const s = left != null ? `${Math.max(0, left)}d left` : '';
            if (progEl && progEl.textContent !== s) progEl.textContent = s;
            setLabel(s ? '◆ Bounty' : '');
            return;
        }
        if (!q) {
            setLabel('');
            if (titleEl) titleEl.textContent = 'No Active Objective';
            if (descEl) descEl.textContent = 'Take work from a town’s 📋 Notice Board, or ask the 🗝️ Counsel (top bar) what needs you.';
            if (progEl) progEl.textContent = '';
            return;
        }

        const objectives = q.objectives || [];
        const obj = objectives.find(o => !o.completed) || objectives[objectives.length - 1];
        if (titleEl && titleEl.textContent !== q.title) titleEl.textContent = q.title;
        if (descEl) {
            const text = (obj && obj.text) || q.description || '';
            if (descEl.textContent !== text) descEl.textContent = text;
        }
        if (progEl) {
            // Objectives without a numeric target (visit/talk) show no counter
            const s = obj && obj.target != null ? `${obj.current || 0} / ${obj.target}` : '';
            if (progEl.textContent !== s) progEl.textContent = s;
            setLabel(s ? `◆ ${(obj && obj.label) || (obj && /^(explore|tiles_explored)/.test(String(obj.type)) ? 'Explore hexes' : 'Progress')}` : '');
        }
    },

    /** Right-rail Region Details for the player's current tile. Region name memoized. */
    updateRegionPanel(player, world) {
        const tile = world.getTile(player.q, player.r);
        if (!tile || !tile.terrain) return;

        this._setHudText('regionTerrain', tile.terrain.name);
        this._setHudText('regionTerrainIcon', tile.terrain.icon || '');
        // How long the hex takes to cross on foot (days per hex, data/travel.json)
        const days = Infrastructure.getPlayerHexDays(tile, player, world.day);
        this._setHudText('regionMoveCost', Infrastructure.formatDays(days));

        // Region name + description, memoized by regionId.
        if (!this._regionCache) this._regionCache = {};
        const rid = tile.regionId;
        let info = this._regionCache[rid];
        if (!info) {
            info = {
                name: Terrain.getRegionName(tile, world),
                desc: Terrain.getRegionDescription(tile, world),
            };
            this._regionCache[rid] = info;
        }
        // A region or sea named after a House (systems/namedLegacy.js) wins over the land's own
        const named = NamedLegacy.placeAt(world, tile.q, tile.r);
        // ...and the land's own name for the place, if it has one: "Coastal Highlands — the Grey Teeth" (world/geoNames.js)
        const geo = named ? null : GeoNames.nameAt(world, tile.q, tile.r);
        this._setHudText('regionName', named ? named.name : (geo ? `${info.name} — ${geo}` : info.name));
        this._setHudText('regionDesc', info.desc);

        // Claim status.
        let subtitle = 'Unclaimed Lands';
        if (tile.kingdom != null && world.getKingdom) {
            const kd = world.getKingdom(tile.kingdom);
            subtitle = kd && kd.name ? kd.name : 'Claimed Territory';
        }
        this._setHudText('regionSubtitle', subtitle);
    },

    /** Right-rail Recent Events + bottom Activity Log, from notificationLog. */
    updateEventsPanel() {
        const log = this.notificationLog || [];
        // A count of every entry ever logged, not the length: the log is
        // capped (200), so at the cap a new entry leaves the length unchanged
        const seq = this._notifSeq || log.length;
        if (this._lastEventSeq === seq) return;
        this._lastEventSeq = seq;

        const typeIcons = { success: '✅', error: '⚠️', info: 'ℹ️', default: '📜' };
        const iconOf = (e) => typeIcons[e.type] || typeIcons.default;
        const eventRows = (entries) => {
            if (entries.length === 0) return '<div class="hud-event-empty">No events yet. Your journey begins…</div>';
            let rows = '';
            for (const e of entries) {
                rows += `<div class="hud-event">`
                    + `<span class="hud-event-icon">${iconOf(e)}</span>`
                    + `<div class="hud-event-body">`
                    + `<span class="hud-event-head"><span class="hud-event-title">${hudEscHtml(e.title)}</span>`
                    + `<span class="hud-event-day">Day ${e.day}</span></span>`
                    + `<span class="hud-event-msg">${hudEscHtml(hudPlainMsg(e.message))}</span>`
                    + `</div></div>`;
            }
            return rows;
        };

        // The expanded Activity Log keeps the history (the right rail no longer repeats it).
        // (folded away it is not rebuilt — 40 rows a notice re-laid out the page while the day turned;
        // it is drawn when opened: _setupHudNav)
        const logBody = document.getElementById('activityLogBody');
        if (logBody && !logBody.classList.contains('collapsed')) {
            logBody.innerHTML = eventRows(log.slice(-40).reverse());
            this._logBodySeq = seq;
        }

        // The bar's ticker: the two newest entries on one line.
        const ticker = document.getElementById('activityLogTicker');
        if (ticker) {
            const latest = log.slice(-2).reverse();
            ticker.innerHTML = latest.length === 0
                ? '<span class="hud-ticker-empty">Your journey begins… the road awaits.</span>'
                : latest.map(e => `<span class="hud-ticker-item" title="${hudEscHtml(e.title)}: ${hudEscHtml(hudPlainMsg(e.message))}">`
                    + `<span class="hud-ticker-day">Day ${e.day}</span>`
                    + `<span class="hud-ticker-icon">${iconOf(e)}</span>`
                    + `<span class="hud-ticker-msg">${hudEscHtml(hudPlainMsg(e.message) || e.title)}</span></span>`).join('');
        }
    },

    /** Wire the redesigned top tabs, left rail, minimap zoom, and activity-log toggle. */
    _setupHudNav() {
        const game = this.game;
        const bind = (id, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', fn);
        };
        const tileAt = () => game.world.getTile(game.player.q, game.player.r);
        const recenter = () => game.recenterCamera();

        // Top tabs — Map/Character/Realm/Journal are dropdown buttons (see setupCivDropdowns);
        // Quests and Counsel are direct-action tabs.
        bind('navTabQuests', () => this.showQuestsPanel());
        bind('navTabCounsel', () => ActionMenu.showCounsel(game));
        // Realm dropdown: the realms and the settlements of the world
        bind('btnDiplomacy', () => this._showDiplomacyPanel(game.player, game.world));
        bind('btnSettlements', () => this._showSettlementsPanel(game.player, game.world));
        // Your House: the Character dropdown and the Prestige chip both open it
        const openHouse = () => {
            if (game.player && game.player.house) ActionMenu.showHousePanel(game, tileAt());
            else this.showNotification('🏰 Your House', 'Your House has not yet been founded.', 'info');
        };
        bind('btnHouse', openHouse);
        bind('tbPrestige', () => { if (game.player && game.player.house) openHouse(); });
        const chip = document.getElementById('tbPrestige');
        if (chip) chip.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && game.player && game.player.house) { e.preventDefault(); openHouse(); } });
        // The portrait in the top bar opens the Character Sheet
        const portrait = document.getElementById('tbPortrait');
        if (portrait) {
            portrait.style.cursor = 'pointer';
            portrait.addEventListener('click', () => this.toggleCharacterPanel());
            portrait.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.toggleCharacterPanel(); } });
        }

        // Help: where everything is, and the keys
        bind('btnHelp', () => this.showHelpPanel());

        // Activity log collapse toggle
        const logToggle = document.getElementById('activityLogToggle');
        if (logToggle) {
            logToggle.addEventListener('click', () => {
                const body = document.getElementById('activityLogBody');
                if (body) body.classList.toggle('collapsed');
                logToggle.classList.toggle('collapsed');
                // (opened: the rows it skipped while folded)
                if (body && !body.classList.contains('collapsed') && this._logBodySeq !== (this._notifSeq || (this.notificationLog || []).length)) {
                    this._lastEventSeq = null;
                    this.updateEventsPanel();
                }
            });
        }

        // Minimap zoom controls
        const zoomBy = (delta) => {
            if (!game.camera) return;
            const base = game.camera.targetZoom != null ? game.camera.targetZoom : game.camera.zoom;
            game.camera.targetZoom = Utils.clamp(base + delta, game.camera.minZoom, game.camera.maxZoom);
        };
        const step = () => (game.camera && game.camera.zoomStep ? game.camera.zoomStep * 2 : 0.2);
        // In the inner map the buttons zoom the minimap itself — the inner
        // camera is locked to the player and has its own wheel zoom.
        const innerMinimap = () => (game.innerMapMode && game.minimap) ? game.minimap : null;
        bind('minimapZoomIn', () => { const m = innerMinimap(); if (m) m.zoomInner(1); else zoomBy(step()); });
        bind('minimapZoomOut', () => { const m = innerMinimap(); if (m) m.zoomInner(-1); else zoomBy(-step()); });
        bind('minimapZoomReset', () => { const m = innerMinimap(); if (m) m.resetInnerZoom(); else recenter(); });
    },

    /** Realms & Diplomacy (Realm ▸): every living realm, your standing with it; a row opens the realm. */
    _showDiplomacyPanel(player, world) {
        const kingdoms = (world.kingdoms || []).filter(k => k.isAlive !== false);
        const repOf = (k) => (player.reputation && player.reputation[k.id]) || 0;
        kingdoms.sort((a, b) => repOf(b) - repOf(a));
        let html = lede('The realms of the world and how each regards you. Choose one to see its ruler, lands and wars.');
        const liege = player.allegiance ? kingdoms.find(k => k.id === player.allegiance) : null;
        html += chips([
            ['👑', 'Realms', kingdoms.length],
            liege ? ['🛡️', 'Sworn to', hudEscHtml(liege.name)] : ['🛡️', 'Sworn to', 'none', 'dim'],
        ]);
        html += kingdoms.length ? rowList(kingdoms.map(k => {
            const rep = repOf(k);
            const label = rep >= 50 ? 'Friendly' : rep <= -50 ? 'Hostile' : 'Neutral';
            return {
                icon: `<span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${hudEscHtml(k.color || '#888')};"></span>`,
                name: hudEscHtml(k.name),
                desc: liege === k ? 'Your liege' : '',
                side: `${label} ${rep >= 0 ? '+' : ''}${rep}`,
                tone: rep >= 50 ? 'good' : rep <= -50 ? 'bad' : null,
                attrs: `data-ui-act="showKingdomDetails" data-ui-args='${hudEscHtml(JSON.stringify([k.id]))}'`,
            };
        })) : rowList([{ icon: '🌫️', name: 'No known realms', desc: 'The world has no living realm' }]);
        this.showCustomPanel('🤝 Realms & Diplomacy', html);
    },

    /** Settlements (Realm ▸): every settlement, largest first; a row opens its details. */
    _showSettlementsPanel(player, world) {
        const settlements = (world.getAllSettlements ? world.getAllSettlements() : []).slice();
        settlements.sort((a, b) => (b.population || 0) - (a.population || 0));
        const realmName = (s) => {
            const k = s.kingdom && world.getKingdom ? world.getKingdom(s.kingdom) : null;
            return k ? k.name : 'Unclaimed';
        };
        let html = lede('The towns and villages of the world, the largest first. Choose one for its people, trade and lord.');
        html += settlements.length ? rowList(settlements.map(s => ({
            icon: s.type === 'capital' ? '👑' : s.type === 'city' ? '🏰' : s.type === 'town' ? '🏘️' : '🏚️',
            name: hudEscHtml(s.name || 'Unknown'),
            desc: `${hudEscHtml((s.type || 'settlement').replace(/\b\w/g, c => c.toUpperCase()))} · ${hudEscHtml(realmName(s))}`,
            side: `👥 ${Utils.formatNumber(s.population || 0)}`,
            attrs: `data-ui-act="showSettlementDetails" data-ui-args="[${Number(s.q)}, ${Number(s.r)}]"`,
        }))) : rowList([{ icon: '🌫️', name: 'No settlements yet', desc: 'None has been discovered' }]);
        this.showCustomPanel('🏰 Settlements', html);
    },

    /** How to Play (the top bar's ?): where every kind of thing is found, and the keys. */
    showHelpPanel() {
        const where = [
            { icon: '🖱️', name: 'Click a hex', desc: 'Travel there; click your own hex (or a town) for what you can do there' },
            { icon: '📋', name: 'The action menu', desc: 'Everything done in a place: trade, work, court, arms, building. Type to search it; ☆ pins an action' },
            { icon: '🧭', name: 'Map', desc: 'Resource icons, borders and the map modes' },
            { icon: '🧑', name: 'Character', desc: 'Your sheet, inventory, party, relationships, House, treasury and properties' },
            { icon: '🏰', name: 'Realm', desc: 'Realms & diplomacy, settlements, council, laws, technology, faith and peoples' },
            { icon: '🚩', name: 'Quests', desc: 'Your quest journal' },
            { icon: '📖', name: 'Journal', desc: 'Letters, people, annals and records; world history; calendar and event log' },
            { icon: '🗝️', name: 'Counsel', desc: 'What needs you now: threats, opportunities and goals, each a click from its panel' },
            { icon: '⏳', name: 'The turn bar', desc: 'Speed, standing order, Wait…, a week at a go, and End Turn' },
        ];
        const keys = [
            ['Enter', 'End the day'], ['Shift+Enter', 'Pass a week (Esc stops it)'], ['Space', 'Pause / resume'],
            ['1 2 3', 'Time speed'], ['I', 'Inventory'], ['M', 'Next map mode'], ['G', 'Next good on the trade map'],
            ['C', 'Centre on yourself'], ['Esc', 'Close the top panel, stop travel, leave a town'],
        ];
        let html = lede('Right-click a hex to travel, left-click to look at it; end each day to let the world move. What you can do in a place is in its action menu; overviews live in the top bar.');
        html += rowList(where, 'Where things are');
        html += rowList(keys.map(([k, d]) => ({ icon: '⌨️', name: d, side: `<kbd>${k}</kbd>` })), 'Keys');
        this.showCustomPanel('❓ How to Play', html);
    },
});
