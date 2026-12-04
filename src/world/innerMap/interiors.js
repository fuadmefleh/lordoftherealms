// InnerMap — interiors members (split from the original monolith).
import { InnerMap } from './_ref.js';
import { Utils, Hex, CustomObjects, CustomBuildings, CustomInteriors, generateSpriteInterior, SettlementGenerator, DataLoader, Terrain, NpcFamily, TownProps, Economy, Cultures } from './_imports.js';
import { sidesMask } from '../../core/tileSides.js';

Object.assign(InnerMap, {
    /**
     * Enter an inner map from the world map
     * @param {Object} game - The game instance
     * @param {number} worldQ - World tile q coordinate
     * @param {number} worldR - World tile r coordinate
     */
    enter(game, worldQ, worldR) {
        const worldTile = game.world.getTile(worldQ, worldR);
        if (!worldTile) return false;

        const hasSettlement = !!worldTile.settlement;

        // All inner maps are a fixed size
        this.width = this.INNER_MAP_SIZE;
        this.height = this.INNER_MAP_SIZE;

        // Season must be set before generation — the 9-tile brushes pick
        // their seasonal tiles from it while stamping.
        // Snowfields and ice stay white the year round (the season is only the map's look)
        const coldId = worldTile.terrain ? worldTile.terrain.id : null;
        this.season = ['snow', 'ice', 'snow_peak'].includes(coldId) ? 'Winter' : (game.world ? game.world.season : 'Spring');
        // …or as the ground lies today: a snowless winter bare, a snowy spring white (world/innerMap/streetSeasons.js)
        if (this._streetLookSeason) this.season = this._streetLookSeason(game.world, worldTile, worldQ, worldR, this.season);

        // Generate/retrieve inner map
        this.tiles = this.getOrGenerate(worldTile, worldQ, worldR, game);
        this.currentWorldTile = { q: worldQ, r: worldR };
        this._currentWorldTileRef = worldTile;
        this.active = true;

        // Place player in center
        this.playerInnerQ = Math.floor(this.width / 2);
        this.playerInnerR = Math.floor(this.height / 2);

        // Make sure center and surroundings are explored
        this._revealAround(this.tiles, this.playerInnerQ, this.playerInnerR, 2);

        // ── The day's clock runs on: one clock for the day, on every map and off them
        // (ui/game/dayClock.js; the new day's reset is endDay's) ──
        if (!Number.isFinite(this.timeOfDay)) {
            this.timeOfDay = 8;  // Start at 8 AM
            this._timeAccumulator = 0;
        }
        this.dayEnded = this.timeOfDay >= 24;

        // ── Snapshot weather / temperature from world ──
        if (game.world && game.world.weather) {
            this.weather = game.world.weather.getWeather(worldQ, worldR);
            this.temperature = game.world.weather.getTemperature(worldQ, worldR);
        } else {
            this.weather = { type: 'clear', intensity: 0 };
            this.temperature = { value: 0.5, celsius: 10, fahrenheit: 50 };
        }
        this.worldDay = game.world ? (game.world.day || 0) : 0;

        // ── Generate buildings list for settlement tiles ──
        this.buildings = [];
        this.roads = [];
        if (hasSettlement) {
            // Buildings the AI's holders have finished on their lots (world/innerMap/lots.js)
            if (this._raiseLotBuildings) this._raiseLotBuildings(worldTile.settlement, game.world ? game.world.day || 0 : 0);
            // The player's own properties here, each on its lot as a building of its kind (world/innerMap/lots.js)
            if (this._standPlayerProperties) this._standPlayerProperties(worldTile.settlement, game.world ? game.world.day || 0 : 0, game.player || null);
            // The churchyard's graves, and the player's grounds, crypts, bone mills and ossuaries (world/innerMap/graves.js)
            if (this._layGraves) this._layGraves(worldTile.settlement, game.world);
            this._buildBuildingList();
            // Use pre-generated road data from SettlementGenerator if available
            if (this.tiles._settlementLayout && this.tiles._settlementLayout.roadTiles) {
                const roadSet = new Set();
                for (const rt of this.tiles._settlementLayout.roadTiles) {
                    const key = `${rt.q},${rt.r}`;
                    if (!roadSet.has(key)) {
                        roadSet.add(key);
                        this.roads.push({ q: rt.q, r: rt.r });
                        const tile = this.getTile(rt.q, rt.r);
                        if (tile) tile.isRoad = true;
                    }
                }
            } else if (this.tiles.some(row => row.some(t => t && t.isRoad))) {
                // The layout is a property on the tiles array, which JSON
                // save/load drops — but the per-tile road flags survive, so
                // rebuild the list from them instead of carving a fresh
                // network through the already-stamped grass.
                for (let r = 0; r < this.height; r++) {
                    for (let q = 0; q < this.width; q++) {
                        if (this.tiles[r][q].isRoad) this.roads.push({ q, r });
                    }
                }
            } else {
                this._generateRoads();
            }
            // Roads added after generation cut through the grass layer —
            // re-auto-tile it so grass edges meet the dirt cleanly.
            this._refreshGrassLayer(this.tiles);
            // …and where a road now comes down to the water, the shore beside it is a dirt bank
            this._dirtBankShores(this.tiles);
        }
        // ── A neighbouring town's faubourg on this open hex (world/townGrowth.js layFaubourg): its
        // plots' houses stand as the town's own lots' do, from the town's lot book ──
        this._faubourgOf = null;
        if (!hasSettlement && this.tiles._faubourg && game.world && typeof game.world.getTile === 'function') {
            const ft = game.world.getTile(this.tiles._faubourg.q, this.tiles._faubourg.r);
            if (ft && ft.settlement) {
                this._faubourgOf = ft.settlement;
                if (this._raiseLotBuildings) this._raiseLotBuildings(ft.settlement, game.world.day || 0);
                // (in sight from the road, as a town is: its lanes and houses not lost in the dark)
                for (const l of this.townLots ? this.townLots() : []) this._revealAround(this.tiles, Math.round((l.q0 + l.q1) / 2), Math.round((l.r0 + l.r1) / 2), 6);
            }
        }

        // ── The town's fields grown to the day (world/townProps.js) ──
        // (and the fields of the player's farms out in the country: world/innerMap/propertySites.js)
        if (hasSettlement || this.tiles._propertyPlots) TownProps.growFields(this.tiles, this.worldDay);
        // ── Its fences joined at the corners (a town laid out before fences joined comes right on entry) ──
        if (hasSettlement) TownProps.joinFences(this.tiles);
        // ── What the player built here by hand: sites, fences, gates, sheds… (world/innerMap/handBuilding.js; before the gates) ──
        if (this._bindHandBuilt) this._bindHandBuilt(game.world, `${worldQ},${worldR}`);
        // ── Its gates as the player left them: shut, or open (world/innerMap/gates.js) ──
        this._bindGates(game.world, `${worldQ},${worldR}`);
        // ── The trees felled here: their stumps, saplings, or the trees grown back (world/innerMap/felling.js) ──
        if (this._bindFelling) this._bindFelling(game.world, `${worldQ},${worldR}`, this.worldDay);
        // ── The drifts and shafts dug here, as the record has them (world/innerMap/mines.js) ──
        if (this._bindMines) this._bindMines(game.world, `${worldQ},${worldR}`);
        // ── The yard of a works of yours: headframe or quarry face, spoil, shed (world/innerMap/mineYards.js) ──
        if (this._layMineYard) this._layMineYard(game.world);
        // ── The player's own dead buried here: mounds, graves and their markers (world/burials.js, world/innerMap/graves.js) ──
        if (this._bindBurials) this._bindBurials(game.world, `${worldQ},${worldR}`, this.worldDay);
        // ── Its granary stocked from the first day (world/economy.js), for the farmers to carry into and the keeper to sell from ──
        if (hasSettlement && worldTile && worldTile.settlement && !worldTile.settlement.economy) Economy.initSettlement(worldTile.settlement);

        // ── The player's tilled fields and crops here (world/innerMap/farmPlots.js) ──
        if (this.applyFarmPlots) this.applyFarmPlots(game.player);

        // ── The player's own ships docked here lie at the pier (world/innerMap/harbour.js) ──
        if (this._mooringPlayerShips && !(worldTile.terrain && Terrain.isWaterId(worldTile.terrain.id))) this._mooringPlayerShips(game);

        // ── Add player property buildings (works for settlement and wilderness tiles) ──
        this._addPropertyBuildings();
        // ── Guest houses, inns, hotels and roadhouses: their names and houses (systems/hospitality.js) ──
        this._bindHospitality(game.world);
        // ── Newcomers camped on the outskirts, as the town's record has it today (world/innerMap/arrivalCamp.js) ──
        if (hasSettlement && this._pitchArrivalCamp) this._pitchArrivalCamp(worldTile.settlement, game.world);
        else this._campView = null;

        // ── Spawn NPCs ──
        this.npcs = [];
        this._npcMoveTimer = 0;
        if (hasSettlement) {
            this._spawnNPCs(worldTile.settlement, game.world);
            // In a dawn village its folk keep about the fires (world/innerMap/camp.js)
            const villageHub = this._isDawnVillage && this._isDawnVillage(worldTile.settlement) ? this._villageHub(this.tiles) : null;
            if (villageHub) {
                let k = 0;
                for (const n of this.npcs) {
                    n.campHub = { q: villageHub.q, r: villageHub.r };
                    // start them among the tents (a ring of spots round the fire)
                    for (let i = 0; i < 12; i++, k++) {
                        const a = k * 2.399, d = 2 + (k % 9);
                        const q = Math.round(villageHub.q + Math.cos(a) * d * 1.2), r = Math.round(villageHub.r + Math.sin(a) * d * 0.9);
                        const t = this.tiles[r] && this.tiles[r][q];
                        if (t && t.subTerrain && t.subTerrain.passable && !t.customObject && !t.customObjectPart) {
                            n.q = n.targetQ = n.prevQ = q; n.r = n.targetR = n.prevR = r;
                            break;
                        }
                    }
                    k++; // (the next one tries the next spot: a break skips the loop's own step)
                }
                if (this._revealAround) this._revealAround(this.tiles, villageHub.q, villageHub.r, 18);
            }
            // Houses standing vacant, to rent or buy (world/innerMap/lots.js) — kept from the residents
            if (this._markVacancies) this._markVacancies(worldTile.settlement);
            this._assignBuildingOwners(game.player, game.world);
            if (this._applyLotHolders) this._applyLotHolders(worldTile.settlement);
            // Homes, work, the watch, and where the hour finds everyone (world/innerMap/townLife.js)
            let tseed = ((worldTile.q * 92837111 ^ worldTile.r * 689287499) + (game.world ? game.world.day || 0 : 0)) >>> 0;
            this._settleTownLife(worldTile.settlement, () => { tseed = (tseed * 1664525 + 1013904223) & 0x7fffffff; return tseed / 0x7fffffff; });
            // Its stalls kept, its crier, its faith and its news (world/innerMap/townScenes.js)
            if (this._settleTownScenes) this._settleTownScenes(worldTile.settlement, game.world);
            // Each at their trade, the homeless in their doorways (world/innerMap/townWork.js)
            if (this._settleTownWork) this._settleTownWork(worldTile.settlement, game.world, game.player);
        } else {
            // A roadhouse on the open road keeps its keeper and a guest or two
            this._spawnRoadhouseFolk(game.world);
            // A clan of the Dawn of Man makes camp here: tents, a fire, its people (world/innerMap/camp.js)
            if (this._pitchCamps) this._pitchCamps(game);
            // (no town's scenes here: world/innerMap/townScenes.js)
            if (this._settleTownScenes) this._settleTownScenes(null, game.world);
        }
        // The hex's deer, grazing where the hash puts their herds (world/innerMap/animals.js)
        if (this._spawnAnimals) this._spawnAnimals(game, worldTile, worldQ, worldR);
        // ...and the newcomers' beasts about their camp (world/innerMap/arrivalCamp.js)
        if (hasSettlement && this._campAnimals) this._campAnimals();
        // The road's wayfarers: along an open hex's road, at a town's gates (world/innerMap/wildRoads.js)
        if (this._roadFolkEnter) this._roadFolkEnter(game, worldTile, worldQ, worldR);
        // The season on the ground: ice, mud, the going, the fair or the bonfire (world/innerMap/streetSeasons.js)
        if (this._bindStreetSeason) this._bindStreetSeason(game.world, worldTile, worldQ, worldR);
        // The miners at your works, picks swinging (world/innerMap/mineYards.js)
        if (this._staffMineYard) this._staffMineYard(game.world);

        // For settlements, reveal all tiles (you're visiting a known location)
        if (hasSettlement) {
            for (let r = 0; r < this.height; r++) {
                for (let q = 0; q < this.width; q++) {
                    this.tiles[r][q].explored = true;
                    this.tiles[r][q].visible = true;
                }
            }
        }

        return true;
    },

    /**
     * Exit the inner map back to the world map
     */
    exit(game) {
        // If inside a building, exit to the outer map first
        if (this._insideBuilding) {
            this.exitBuilding(game);
        }

        // Save time state for this tile before exiting
        if (this.currentWorldTile) {
            const timeKey = `${this.currentWorldTile.q},${this.currentWorldTile.r}`;
            this._timeCache[timeKey] = {
                timeOfDay: this.timeOfDay,
                _timeAccumulator: this._timeAccumulator,
                dayEnded: this.dayEnded
            };
        }

        this.active = false;
        this.currentWorldTile = null;
        this._currentWorldTileRef = null;
        this.npcs = [];
        this.animals = [];
        this.buildings = [];
        this.roads = [];
        this.dayEnded = false;
        this._pendingInteraction = null;
        this._pendingAction = null;
        this._activeInteraction = null;
        this._pendingDialog = null;
        this._insideBuilding = null;
        this._outerMapState = null;
        // Tiles remain cached for re-entry
    },

    // ══════════════════════════════════════════════
    // BUILDING INTERIOR SYSTEM
    // Enter and explore the inside of buildings
    // ══════════════════════════════════════════════
    /**
     * Interior layout definitions for each building type.
     * Defines the size, floor tile, wall placement, and furniture/objects.
     */
    INTERIOR_LAYOUTS: {
        town_hall: {
            width: 12, height: 10, floor: 'herringbone_floor', wall: 'stone', wallColor: '#5a4a3a',
            furniture: [
                { type: 'table', icon: '💺', name: 'Council Table', q: 5, r: 4, passable: false },
                { type: 'table', icon: '💺', name: 'Council Table', q: 6, r: 4, passable: false },
                { type: 'throne', icon: '👑', name: 'Lord\'s Chair', q: 6, r: 2, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 1, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 2, r: 1, passable: false },
                { type: 'desk', icon: '✒️', name: 'Clerk\'s Desk', q: 9, r: 4, passable: false },
                { type: 'chest', icon: '📦', name: 'Storage Chest', q: 10, r: 1, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candelabra', q: 5, r: 2, passable: true },
                { type: 'banner', icon: '🚩', name: 'Royal Banner', q: 4, r: 1, passable: true },
                { type: 'banner', icon: '🚩', name: 'Royal Banner', q: 8, r: 1, passable: true },
                { type: 'rug', icon: '♦️', name: 'Red Carpet', q: 6, r: 6, passable: true },
                { type: 'rug', icon: '♦️', name: 'Red Carpet', q: 6, r: 7, passable: true },
            ]
        },
        marketplace: {
            width: 14, height: 10, floor: 'stone_floor', wall: 'timber', wallColor: '#6a5a4a',
            furniture: [
                { type: 'stall', icon: '🏪', name: 'Merchant Stall', q: 3, r: 3, passable: false },
                { type: 'stall', icon: '🏪', name: 'Food Stall', q: 7, r: 3, passable: false },
                { type: 'stall', icon: '🏪', name: 'Cloth Stall', q: 11, r: 3, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Barrel', q: 1, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Barrel', q: 2, r: 1, passable: false },
                { type: 'crate', icon: '📦', name: 'Crate', q: 12, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Grain Sacks', q: 1, r: 6, passable: false },
                { type: 'shelf', icon: '🏺', name: 'Pottery Shelf', q: 12, r: 6, passable: false },
                { type: 'scales', icon: '⚖️', name: 'Scales', q: 5, r: 5, passable: true },
            ]
        },
        // Houses of hospitality (systems/hospitality.js): beds to take, a desk or
        // bar for the keeper, tables to dine at, a tub to bathe in
        guest_house: {
            width: 10, height: 8, floor: 'wood_floor', wall: 'plaster', wallColor: '#6a5040',
            furniture: [
                { type: 'bar', icon: '🛎️', name: 'Front Desk', q: 2, r: 2, passable: false },
                { type: 'table', icon: '💺', name: 'Breakfast Table', q: 5, r: 4, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Hearth', q: 5, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Guest Bed', q: 8, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Guest Bed', q: 8, r: 3, passable: false },
                { type: 'bucket', icon: '🧺', name: 'Wash Basin', q: 1, r: 5, passable: true },
                { type: 'candle', icon: '🕯️', name: 'Candle', q: 3, r: 4, passable: true },
            ]
        },
        inn: {
            width: 13, height: 10, floor: 'wood_floor', wall: 'timber', wallColor: '#5a4030',
            furniture: [
                { type: 'bar', icon: '🛎️', name: 'Innkeeper\'s Counter', q: 2, r: 2, passable: false },
                { type: 'bar', icon: '🍺', name: 'Bar Counter', q: 3, r: 2, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Ale Barrel', q: 1, r: 1, passable: false },
                { type: 'table', icon: '💺', name: 'Common Table', q: 3, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Common Table', q: 6, r: 5, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Fireplace', q: 6, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Common-Room Bunk', q: 9, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Common-Room Bunk', q: 11, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Room Bed', q: 10, r: 4, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Room Bed', q: 10, r: 6, passable: false },
                { type: 'bucket', icon: '🛁', name: 'Bath Tub', q: 1, r: 7, passable: false },
                { type: 'stairs', icon: '🔼', name: 'Stairs Up', q: 11, r: 8, passable: true },
            ]
        },
        hotel: {
            width: 15, height: 12, floor: 'marble_floor', wall: 'plaster', wallColor: '#6a6070',
            furniture: [
                { type: 'bar', icon: '🛎️', name: 'Reception Desk', q: 7, r: 9, passable: false },
                { type: 'table', icon: '🍷', name: 'Dining Table', q: 3, r: 3, passable: false },
                { type: 'table', icon: '🍷', name: 'Dining Table', q: 5, r: 3, passable: false },
                { type: 'table', icon: '🍷', name: 'Dining Table', q: 3, r: 5, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Grand Fireplace', q: 7, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Suite Bed', q: 12, r: 2, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Guest Bed', q: 12, r: 5, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Guest Bed', q: 10, r: 5, passable: false },
                { type: 'bucket', icon: '♨️', name: 'Bathhouse Pool', q: 2, r: 8, passable: false },
                { type: 'banner', icon: '🚩', name: 'House Banner', q: 9, r: 1, passable: true },
                { type: 'candle', icon: '🕯️', name: 'Chandelier', q: 7, r: 5, passable: true },
                { type: 'rug', icon: '♦️', name: 'Carpet', q: 7, r: 7, passable: true },
                { type: 'stairs', icon: '🔼', name: 'Marble Stairs', q: 13, r: 10, passable: true },
            ]
        },
        roadhouse: {
            width: 10, height: 8, floor: 'dirt_floor', wall: 'planks', wallColor: '#4a3a2a',
            furniture: [
                { type: 'bar', icon: '🛎️', name: 'Keeper\'s Counter', q: 2, r: 2, passable: false },
                { type: 'table', icon: '💺', name: 'Trestle Table', q: 4, r: 4, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Hearth', q: 5, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Bunk', q: 8, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Bunk', q: 8, r: 3, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Room Bed', q: 8, r: 5, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Water Barrel', q: 1, r: 5, passable: false },
            ]
        },
        tavern: {
            width: 12, height: 10, floor: 'wood_floor', wall: 'timber', wallColor: '#4a3a2a',
            furniture: [
                { type: 'bar', icon: '🍺', name: 'Bar Counter', q: 2, r: 2, passable: false },
                { type: 'bar', icon: '🍺', name: 'Bar Counter', q: 3, r: 2, passable: false },
                { type: 'bar', icon: '🍺', name: 'Bar Counter', q: 4, r: 2, passable: false },
                { type: 'table', icon: '💺', name: 'Table', q: 2, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Table', q: 6, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Table', q: 9, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Table', q: 3, r: 7, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Ale Barrel', q: 1, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Wine Barrel', q: 2, r: 1, passable: false },
                { type: 'shelf', icon: '🍶', name: 'Bottle Shelf', q: 4, r: 1, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Fireplace', q: 9, r: 1, passable: false },
                { type: 'stairs', icon: '🔼', name: 'Stairs Up', q: 10, r: 8, passable: true },
            ]
        },
        blacksmith: {
            width: 10, height: 8, floor: 'dirt_floor', wall: 'fieldstone', wallColor: '#3a3a3a',
            furniture: [
                { type: 'anvil', icon: '🔨', name: 'Anvil', q: 4, r: 3, passable: false },
                { type: 'forge', icon: '🔥', name: 'Forge', q: 2, r: 1, passable: false },
                { type: 'forge', icon: '🔥', name: 'Forge', q: 3, r: 1, passable: false },
                { type: 'rack', icon: '⚔️', name: 'Weapon Rack', q: 7, r: 1, passable: false },
                { type: 'rack', icon: '🛡️', name: 'Armor Rack', q: 8, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Quench Barrel', q: 1, r: 3, passable: false },
                { type: 'sack', icon: '⚫', name: 'Coal Sacks', q: 1, r: 5, passable: false, art: 'sack_coal' },
                { type: 'chest', icon: '📦', name: 'Supply Chest', q: 8, r: 6, passable: false },
            ]
        },
        church: {
            width: 10, height: 12, floor: 'stone_floor', wall: 'stone', wallColor: '#7a7a8a',
            furniture: [
                { type: 'altar', icon: '⛪', name: 'Altar', q: 4, r: 2, passable: false },
                { type: 'altar', icon: '⛪', name: 'Altar', q: 5, r: 2, passable: false },
                { type: 'lectern', icon: '📖', name: 'Lectern', q: 7, r: 3, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 3, r: 5, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 6, r: 5, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 3, r: 7, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 6, r: 7, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candle Stand', q: 2, r: 2, passable: true },
                { type: 'candle', icon: '🕯️', name: 'Candle Stand', q: 7, r: 2, passable: true },
                { type: 'bookshelf', icon: '📖', name: 'Holy Texts', q: 1, r: 1, passable: false },
                { type: 'rug', icon: '♦️', name: 'Aisle Runner', q: 5, r: 9, passable: true },
            ]
        },
        temple: {
            width: 12, height: 12, floor: 'marble_floor', wall: 'stone', wallColor: '#8a7a6a',
            furniture: [
                { type: 'altar', icon: '🕌', name: 'Sacred Altar', q: 5, r: 2, passable: false },
                { type: 'altar', icon: '🕌', name: 'Sacred Altar', q: 6, r: 2, passable: false },
                { type: 'statue', icon: '🗿', name: 'Statue', q: 2, r: 3, passable: false },
                { type: 'statue', icon: '🗿', name: 'Statue', q: 9, r: 3, passable: false },
                { type: 'pew', icon: '💺', name: 'Prayer Mat', q: 4, r: 6, passable: false },
                { type: 'pew', icon: '💺', name: 'Prayer Mat', q: 7, r: 6, passable: false },
                { type: 'pew', icon: '💺', name: 'Prayer Mat', q: 4, r: 8, passable: false },
                { type: 'pew', icon: '💺', name: 'Prayer Mat', q: 7, r: 8, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Incense Burner', q: 5, r: 4, passable: true },
                { type: 'candle', icon: '🕯️', name: 'Incense Burner', q: 6, r: 4, passable: true },
                { type: 'chest', icon: '📦', name: 'Offering Box', q: 10, r: 1, passable: false },
            ]
        },
        barracks: {
            width: 12, height: 10, floor: 'stone_floor', wall: 'dark_stone', wallColor: '#4a4a4a',
            furniture: [
                { type: 'bed', icon: '🛏️', name: 'Bunk', q: 1, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Bunk', q: 3, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Bunk', q: 5, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Bunk', q: 1, r: 3, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Bunk', q: 3, r: 3, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Bunk', q: 5, r: 3, passable: false },
                { type: 'rack', icon: '⚔️', name: 'Weapon Rack', q: 9, r: 1, passable: false },
                { type: 'rack', icon: '🛡️', name: 'Shield Rack', q: 10, r: 1, passable: false },
                { type: 'table', icon: '💺', name: 'Mess Table', q: 8, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Mess Table', q: 9, r: 5, passable: false },
                { type: 'banner', icon: '🚩', name: 'Company Colours', q: 7, r: 1, passable: true },
                { type: 'chest', icon: '📦', name: 'Equipment Chest', q: 10, r: 8, passable: false },
            ]
        },
        house: {
            width: 8, height: 7, floor: 'wood_floor', wall: 'plaster', wallColor: '#6a5a4a',
            furniture: [
                { type: 'bed', icon: '🛏️', name: 'Bed', q: 1, r: 1, passable: false },
                { type: 'table', icon: '💺', name: 'Table', q: 4, r: 2, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Hearth', q: 6, r: 1, passable: false },
                { type: 'chest', icon: '📦', name: 'Storage Chest', q: 1, r: 5, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Water Barrel', q: 6, r: 5, passable: false },
                { type: 'rug', icon: '⬛', name: 'Rag Rug', q: 3, r: 4, passable: true },
            ]
        },
        manor: {
            width: 14, height: 12, floor: 'herringbone_floor', wall: 'plaster', wallColor: '#5a4a3a',
            furniture: [
                { type: 'throne', icon: '👑', name: 'Lord\'s Chair', q: 6, r: 2, passable: false },
                { type: 'table', icon: '💺', name: 'Dining Table', q: 5, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Dining Table', q: 6, r: 5, passable: false },
                { type: 'table', icon: '💺', name: 'Dining Table', q: 7, r: 5, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Master Bed', q: 11, r: 2, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Library', q: 1, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Library', q: 2, r: 1, passable: false },
                { type: 'desk', icon: '✒️', name: 'Writing Desk', q: 2, r: 3, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Grand Fireplace', q: 12, r: 1, passable: false },
                { type: 'chest', icon: '📦', name: 'Treasury Chest', q: 12, r: 10, passable: false },
                { type: 'banner', icon: '🚩', name: 'Family Banner', q: 6, r: 1, passable: true },
                { type: 'rug', icon: '♦️', name: 'Carpet', q: 6, r: 7, passable: true },
                { type: 'stairs', icon: '🔼', name: 'Staircase', q: 1, r: 10, passable: true },
            ]
        },
        granary: {
            width: 8, height: 8, floor: 'wood_floor', wall: 'planks', wallColor: '#6a5a4a',
            furniture: [
                { type: 'barrel', icon: '🛢️', name: 'Grain Barrel', q: 1, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Grain Barrel', q: 2, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Grain Barrel', q: 3, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Grain Sacks', q: 5, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Grain Sacks', q: 6, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Grain Sacks', q: 6, r: 2, passable: false },
                { type: 'scales', icon: '⚖️', name: 'Scales', q: 3, r: 4, passable: true },
            ]
        },
        warehouse: {
            width: 12, height: 10, floor: 'stone_floor', wall: 'planks', wallColor: '#5a5a5a',
            furniture: [
                { type: 'crate', icon: '📦', name: 'Crate', q: 1, r: 1, passable: false },
                { type: 'crate', icon: '📦', name: 'Crate', q: 2, r: 1, passable: false },
                { type: 'crate', icon: '📦', name: 'Crate', q: 3, r: 1, passable: false },
                { type: 'crate', icon: '📦', name: 'Crate', q: 1, r: 2, passable: false },
                { type: 'sack', icon: '🌾', name: 'Sacks of Wool', q: 1, r: 4, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Barrel', q: 8, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Barrel', q: 9, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Barrel', q: 10, r: 1, passable: false },
                { type: 'desk', icon: '✒️', name: 'Tally Desk', q: 8, r: 5, passable: false },
                { type: 'chest', icon: '📦', name: 'Locked Chest', q: 10, r: 8, passable: false },
                { type: 'scales', icon: '⚖️', name: 'Scales', q: 5, r: 5, passable: true },
            ]
        },
        stable: {
            width: 10, height: 8, floor: 'dirt_floor', wall: 'planks', wallColor: '#5a4a3a',
            furniture: [
                { type: 'stall', icon: '🐴', name: 'Horse Stall', q: 1, r: 1, passable: false },
                { type: 'stall', icon: '🐴', name: 'Horse Stall', q: 3, r: 1, passable: false },
                { type: 'stall', icon: '🐴', name: 'Horse Stall', q: 5, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Water Trough', q: 7, r: 1, passable: false },
                { type: 'crate', icon: '🌾', name: 'Hay Bale', q: 8, r: 1, passable: false },
                { type: 'crate', icon: '🌾', name: 'Hay Bale', q: 8, r: 2, passable: false },
                { type: 'sack', icon: '🌾', name: 'Oat Sacks', q: 1, r: 5, passable: false },
            ]
        },
        well: {
            width: 6, height: 6, floor: 'stone_floor', wall: 'stone', wallColor: '#7a7a7a',
            furniture: [
                { type: 'well', icon: '💧', name: 'Well', q: 2, r: 2, passable: false },
                { type: 'bucket', icon: '🧺', name: 'Bucket', q: 3, r: 3, passable: true },
            ]
        },
        barn: {
            width: 10, height: 8, floor: 'dirt_floor', wall: 'planks', wallColor: '#6a4a3a',
            furniture: [
                { type: 'crate', icon: '🌾', name: 'Hay Bale', q: 1, r: 1, passable: false },
                { type: 'crate', icon: '🌾', name: 'Hay Bale', q: 2, r: 1, passable: false },
                { type: 'crate', icon: '🌾', name: 'Hay Bale', q: 1, r: 2, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Feed Barrel', q: 7, r: 1, passable: false },
                { type: 'chest', icon: '📦', name: 'Tool Chest', q: 8, r: 6, passable: false },
            ]
        },
        guard_tower: {
            width: 6, height: 8, floor: 'stone_floor', wall: 'dark_stone', wallColor: '#5a5a5a',
            furniture: [
                { type: 'rack', icon: '⚔️', name: 'Weapon Rack', q: 1, r: 1, passable: false },
                { type: 'rack', icon: '🛡️', name: 'Shield Rack', q: 4, r: 1, passable: false },
                { type: 'table', icon: '💺', name: 'Watch Table', q: 2, r: 3, passable: false },
                { type: 'stairs', icon: '🔼', name: 'Stairs Up', q: 4, r: 6, passable: true },
            ]
        },
        farm: {
            width: 8, height: 6, floor: 'dirt_floor', wall: 'plaster', wallColor: '#6a5a4a',
            furniture: [
                { type: 'table', icon: '💺', name: 'Work Table', q: 3, r: 2, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Straw Bed', q: 1, r: 1, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Water Barrel', q: 6, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Seed Sacks', q: 6, r: 4, passable: false },
            ]
        },
        // ── The town's trades and offices (BUILDING_TYPES in state.js) ──
        guildhall: {
            width: 12, height: 10, floor: 'herringbone_floor', wall: 'timber', wallColor: '#5a4030',
            furniture: [
                { type: 'table', icon: '💺', name: 'Guild Table', q: 4, r: 4, passable: false },
                { type: 'table', icon: '💺', name: 'Guild Table', q: 5, r: 4, passable: false },
                { type: 'table', icon: '💺', name: 'Guild Table', q: 6, r: 4, passable: false },
                { type: 'throne', icon: '👑', name: 'Master\'s Chair', q: 5, r: 2, passable: false },
                { type: 'banner', icon: '🚩', name: 'Guild Banner', q: 3, r: 1, passable: true },
                { type: 'banner', icon: '🚩', name: 'Guild Banner', q: 7, r: 1, passable: true },
                { type: 'desk', icon: '✒️', name: 'Registrar\'s Desk', q: 9, r: 2, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Guild Rolls', q: 10, r: 1, passable: false },
                { type: 'chest', icon: '📦', name: 'Guild Chest', q: 1, r: 1, passable: false },
                { type: 'rack', icon: '🔨', name: 'Masterpieces', q: 1, r: 4, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Hearth', q: 10, r: 6, passable: false },
            ]
        },
        bank: {
            width: 10, height: 8, floor: 'marble_floor', wall: 'stone', wallColor: '#6a6a70',
            furniture: [
                { type: 'bar', icon: '🏦', name: 'Teller\'s Counter', q: 3, r: 3, passable: false },
                { type: 'bar', icon: '🏦', name: 'Teller\'s Counter', q: 4, r: 3, passable: false },
                { type: 'bar', icon: '🏦', name: 'Teller\'s Counter', q: 6, r: 3, passable: false },
                { type: 'scales', icon: '⚖️', name: 'Money Scales', q: 4, r: 2, passable: false },
                { type: 'chest', icon: '💰', name: 'Strongbox', q: 1, r: 1, passable: false },
                { type: 'chest', icon: '💰', name: 'Strongbox', q: 2, r: 1, passable: false },
                { type: 'desk', icon: '✒️', name: 'Ledger Desk', q: 7, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Ledgers', q: 8, r: 1, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candle', q: 5, r: 2, passable: true },
            ]
        },
        post_house: {
            width: 10, height: 8, floor: 'wood_floor', wall: 'brick', wallColor: '#5a4a3a',
            furniture: [
                { type: 'bar', icon: '📮', name: 'Post Counter', q: 3, r: 3, passable: false },
                { type: 'bar', icon: '📮', name: 'Post Counter', q: 4, r: 3, passable: false },
                { type: 'shelf', icon: '✉️', name: 'Letter Racks', q: 1, r: 1, passable: false },
                { type: 'shelf', icon: '✉️', name: 'Letter Racks', q: 2, r: 1, passable: false },
                { type: 'desk', icon: '✒️', name: 'Sorting Desk', q: 6, r: 1, passable: false },
                { type: 'sack', icon: '👜', name: 'Mailbags', q: 8, r: 1, passable: false },
                { type: 'sack', icon: '👜', name: 'Mailbags', q: 8, r: 2, passable: false },
                { type: 'rack', icon: '🐎', name: 'Saddle Rack', q: 8, r: 5, passable: false },
                { type: 'bucket', icon: '💧', name: 'Water for the Riders', q: 1, r: 5, passable: true },
            ]
        },
        apothecary: {
            width: 9, height: 8, floor: 'tile_floor', wall: 'plaster', wallColor: '#5a5a40',
            furniture: [
                { type: 'bar', icon: '⚗️', name: 'Apothecary\'s Counter', q: 3, r: 3, passable: false },
                { type: 'bar', icon: '⚗️', name: 'Apothecary\'s Counter', q: 5, r: 3, passable: false },
                { type: 'shelf', icon: '🏺', name: 'Shelves of Jars', q: 1, r: 1, passable: false },
                { type: 'shelf', icon: '🏺', name: 'Shelves of Jars', q: 2, r: 1, passable: false },
                { type: 'shelf', icon: '🌿', name: 'Drying Herbs', q: 3, r: 1, passable: false },
                { type: 'cauldron', icon: '⚗️', name: 'Still', q: 6, r: 1, passable: false },
                { type: 'bookshelf', icon: '📖', name: 'Herbals', q: 7, r: 1, passable: false },
                { type: 'bed', icon: '🛏️', name: 'Sickbed', q: 7, r: 5, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candle', q: 4, r: 2, passable: true },
            ]
        },
        bathhouse: {
            width: 12, height: 9, floor: 'tile_floor', wall: 'stone', wallColor: '#6a7078',
            furniture: [
                { type: 'tub', icon: '🛁', name: 'Hot Bath', q: 2, r: 2, passable: false },
                { type: 'tub', icon: '🛁', name: 'Hot Bath', q: 4, r: 2, passable: false },
                { type: 'tub', icon: '🛁', name: 'Cold Plunge', q: 8, r: 2, passable: false },
                { type: 'tub', icon: '🛁', name: 'Hot Bath', q: 2, r: 5, passable: false },
                { type: 'bucket', icon: '🧺', name: 'Laundry Tub', q: 9, r: 5, passable: false },
                { type: 'fireplace', icon: '🔥', name: 'Stove for the Water', q: 10, r: 1, passable: false },
                { type: 'bar', icon: '🛎️', name: 'Attendant\'s Desk', q: 4, r: 6, passable: false },
                { type: 'pew', icon: '💺', name: 'Bench', q: 8, r: 6, passable: false },
                { type: 'shelf', icon: '🧴', name: 'Towels & Oils', q: 1, r: 7, passable: false },
            ]
        },
        library: {
            width: 12, height: 10, floor: 'herringbone_floor', wall: 'brick', wallColor: '#5a4a3a',
            furniture: [
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 1, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 2, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 3, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 8, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 9, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 10, r: 1, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 1, r: 4, passable: false },
                { type: 'bookshelf', icon: '📚', name: 'Bookshelf', q: 10, r: 4, passable: false },
                { type: 'desk', icon: '🗺️', name: 'Map Table', q: 5, r: 3, passable: false },
                { type: 'desk', icon: '🗺️', name: 'Map Table', q: 7, r: 3, passable: false },
                { type: 'lectern', icon: '📖', name: 'Reading Lectern', q: 4, r: 6, passable: false },
                { type: 'lectern', icon: '📖', name: 'Reading Lectern', q: 8, r: 6, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candelabra', q: 6, r: 5, passable: true },
            ]
        },
        bakery: {
            width: 9, height: 7, floor: 'tile_floor', wall: 'brick', wallColor: '#6a4a3a',
            furniture: [
                { type: 'oven', icon: '🔥', name: 'Bread Oven', q: 1, r: 1, passable: false },
                { type: 'oven', icon: '🔥', name: 'Bread Oven', q: 2, r: 1, passable: false },
                { type: 'table', icon: '🥖', name: 'Kneading Table', q: 3, r: 3, passable: false },
                { type: 'bar', icon: '🍞', name: 'Bread Counter', q: 6, r: 3, passable: false },
                { type: 'shelf', icon: '🍞', name: 'Bread Shelf', q: 6, r: 1, passable: false },
                { type: 'shelf', icon: '🍞', name: 'Bread Shelf', q: 7, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Flour Sacks', q: 1, r: 4, passable: false },
                { type: 'barrel', icon: '🛢️', name: 'Water Barrel', q: 7, r: 5, passable: false },
            ]
        },
        mill: {
            width: 9, height: 8, floor: 'wood_floor', wall: 'planks', wallColor: '#6a5a4a',
            furniture: [
                { type: 'millstone', icon: '⚙️', name: 'Millstones', q: 4, r: 2, passable: false },
                { type: 'sack', icon: '🌾', name: 'Flour Sacks', q: 1, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Flour Sacks', q: 2, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Grain Sacks', q: 7, r: 1, passable: false },
                { type: 'sack', icon: '🌾', name: 'Grain Sacks', q: 7, r: 2, passable: false },
                { type: 'scales', icon: '⚖️', name: 'Miller\'s Scales', q: 2, r: 4, passable: true },
                { type: 'crate', icon: '📦', name: 'Bins', q: 7, r: 5, passable: false },
                { type: 'stairs', icon: '🔼', name: 'Ladder to the Stones', q: 1, r: 6, passable: true },
            ]
        },
        jail: {
            width: 11, height: 9, floor: 'stone_floor', wall: 'dark_stone', wallColor: '#3a3a40',
            furniture: [
                { type: 'cell', icon: '⛓️', name: 'Cell', q: 1, r: 1, passable: false },
                { type: 'cell', icon: '⛓️', name: 'Cell', q: 3, r: 1, passable: false },
                { type: 'cell', icon: '⛓️', name: 'Cell', q: 5, r: 1, passable: false },
                { type: 'cell', icon: '⛓️', name: 'Cell', q: 7, r: 1, passable: false },
                { type: 'table', icon: '💺', name: 'Gaoler\'s Table', q: 3, r: 5, passable: false },
                { type: 'desk', icon: '📜', name: 'Charge Book', q: 7, r: 5, passable: false },
                { type: 'rack', icon: '⚔️', name: 'Weapon Rack', q: 9, r: 1, passable: false },
                { type: 'chest', icon: '📦', name: 'Confiscated Goods', q: 9, r: 6, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Lantern', q: 5, r: 4, passable: true },
            ]
        },
        mint: {
            width: 11, height: 9, floor: 'stone_floor', wall: 'brick', wallColor: '#5a4a40',
            furniture: [
                { type: 'forge', icon: '🔥', name: 'Melting Furnace', q: 1, r: 1, passable: false },
                { type: 'forge', icon: '🔥', name: 'Melting Furnace', q: 2, r: 1, passable: false },
                { type: 'press', icon: '💰', name: 'Coining Press', q: 4, r: 2, passable: false },
                { type: 'press', icon: '💰', name: 'Coining Press', q: 6, r: 2, passable: false },
                { type: 'anvil', icon: '🔨', name: 'Die Anvil', q: 3, r: 4, passable: false },
                { type: 'scales', icon: '⚖️', name: 'Assay Scales', q: 8, r: 4, passable: false },
                { type: 'chest', icon: '💰', name: 'Coin Chest', q: 9, r: 1, passable: false },
                { type: 'chest', icon: '💰', name: 'Coin Chest', q: 9, r: 2, passable: false },
                { type: 'desk', icon: '✒️', name: 'Mintmaster\'s Desk', q: 8, r: 6, passable: false },
                { type: 'rack', icon: '⚔️', name: 'Guard\'s Rack', q: 1, r: 6, passable: false },
            ]
        },
        chapel: {
            width: 8, height: 9, floor: 'stone_floor', wall: 'stone', wallColor: '#7a7a7a',
            furniture: [
                { type: 'altar', icon: '⛪', name: 'Altar', q: 3, r: 1, passable: false },
                { type: 'altar', icon: '⛪', name: 'Altar', q: 4, r: 1, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candles', q: 2, r: 1, passable: true },
                { type: 'candle', icon: '🕯️', name: 'Candles', q: 5, r: 1, passable: true },
                { type: 'pew', icon: '💺', name: 'Pew', q: 2, r: 4, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 5, r: 4, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 2, r: 6, passable: false },
                { type: 'pew', icon: '💺', name: 'Pew', q: 5, r: 6, passable: false },
                { type: 'statue', icon: '🗿', name: 'Saint\'s Statue', q: 6, r: 2, passable: false },
            ]
        },
        // The almshouse a town's poor box became (world/townAlmshouse.js): a long hall of cots, a table for the dole
        almshouse: {
            width: 12, height: 8, floor: 'wood_floor', wall: 'plaster', wallColor: '#6a5a4a',
            furniture: [
                { type: 'bed', icon: '🛌', name: 'Cot', q: 1, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Cot', q: 3, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Cot', q: 5, r: 1, passable: false },
                { type: 'bed', icon: '🛌', name: 'Cot', q: 7, r: 1, passable: false },
                { type: 'table', icon: '🥣', name: 'Dole Table', q: 4, r: 4, passable: false },
                { type: 'table', icon: '🥣', name: 'Dole Table', q: 5, r: 4, passable: false },
                { type: 'chair', icon: '🪑', name: 'Bench', q: 4, r: 5, passable: true },
                { type: 'chair', icon: '🪑', name: 'Bench', q: 5, r: 5, passable: true },
                { type: 'barrel', icon: '🛢️', name: 'Water Barrel', q: 10, r: 1, passable: false },
                { type: 'chest', icon: '🥣', name: 'The Poor Box', q: 9, r: 1, passable: false },
                { type: 'candle', icon: '🕯️', name: 'Candle', q: 10, r: 5, passable: true },
            ]
        },
    },

    /**
     * Floor tile definitions for building interiors
     */
    INTERIOR_FLOORS: {
        wood_floor:  { color: '#8B7355', altColor: '#7A6548', name: 'Wooden Floor' },
        stone_floor: { color: '#8a8a8a', altColor: '#7a7a7a', name: 'Stone Floor' },
        dirt_floor:  { color: '#9a8a6a', altColor: '#8a7a5a', name: 'Dirt Floor' },
        tile_floor:  { color: '#a89a86', altColor: '#988a76', name: 'Tiled Floor' },
        marble_floor: { color: '#c8c4bc', altColor: '#b8b4ac', name: 'Marble Floor' },
        herringbone_floor: { color: '#8e6a48', altColor: '#7e5a3a', name: 'Parquet Floor' },
    },

    /**
     * Furniture type rendering info
     */
    FURNITURE_COLORS: {
        table: '#6a4a2a', throne: '#8a6a3a', bookshelf: '#5a3a1a', chest: '#7a5a2a',
        candle: '#f5c542', banner: '#c0392b', bar: '#5a3a1a', barrel: '#6a4a2a',
        fireplace: '#e74c3c', bed: '#7a6a5a', rack: '#5a5a5a', anvil: '#4a4a4a',
        forge: '#e74c3c', stall: '#6a5a3a', altar: '#aaaacc', pew: '#6a4a2a',
        statue: '#999999', crate: '#7a5a2a', scales: '#aaaaaa', well: '#6a8aaa',
        bucket: '#6a5a4a', stairs: '#8a7a6a', stairs_down: '#5a4a3a',
        desk: '#6a4a2a', shelf: '#5a3a1a', cauldron: '#3a3a3a', tub: '#b87333', oven: '#8a4a3a',
        millstone: '#8a8a8a', cell: '#4a4a52', press: '#5a5a5a', lectern: '#6a4a2a', sack: '#a08a5a', rug: '#8a2a2a',
        flagstone: '#5a5a60',
        // (the planner's pieces: world/innerMap/interiorPlanner.js, data/interiorPlans.json)
        dresser: '#6a4a2a', cupboard: '#5a3a1a', workbench: '#6a4a2a', loom: '#7a5a3a', spinning_wheel: '#7a5a3a',
        basket: '#a08a5a', firewood: '#6a4a2a', plant: '#4a7a3a', washstand: '#7a6a5a', chair: '#6a4a2a',
        wardrobe: '#5a3a1a', cradle: '#7a5a3a', sack_pile: '#a08a5a', crate_stack: '#7a5a2a', barrel_rack: '#6a4a2a',
        coat_rack: '#5a4a3a',
    },

    /**
     * Pieces of furniture bigger than a tile, [wide, deep] in tiles: a bed a person lies in
     * (its head at the top), a table four sit at, a bath, a market stall, an altar, a forge.
     * _joinPieces makes them so where the room allows (two side by side become one; a lone
     * one claims the free tile beside it), else they stay a tile's piece.
     */
    PIECE_SPANS: { bed: [1, 2], table: [2, 1], desk: [2, 1], tub: [2, 1], stall: [2, 1], altar: [2, 1], forge: [2, 1], fireplace: [2, 1] },

    /** The wealth rules (data/architecture.json `wealth`) */
    _wealthRules() {
        const g = DataLoader._gamedata;
        return (g && g.architecture && g.architecture.wealth) || {};
    },

    /** The inside wall (interiorArt.walls) of an outside wall of the building kit, or null */
    _insideWallOf(outside) {
        if (!outside) return null;
        const M = this._wealthRules().interiorWall || {};
        const exact = M.exact || {};
        if (exact[outside]) return exact[outside];
        let best = null;
        for (const [pre, wall] of Object.entries(M.prefix || {})) {
            if (String(outside).startsWith(pre) && (!best || pre.length > best.pre.length)) best = { pre, wall };
        }
        return best ? best.wall : null;
    },

    /**
     * What a building is inside, from what it is outside (data/architecture.json `wealth`):
     * { wall, floor, tier, kind, tint }. Its walls are its outside walls' inside face (stone
     * outside, stone in; timber framing, timber; logs, logs; mud brick, adobe). A building
     * of a wealth tier (a culture building as the poor, middling or rich build it,
     * world/customBuildings.js tierVariant) has that tier's floor for its kind (home, hall;
     * a workshop keeps its own); an older culture building without one keeps its culture's
     * `interior`; any other building with a known wall, that wall inside; else the layout's.
     */
    _interiorLook(def, type, layout) {
        const t = String(type || '').replace(/^player_/, '');
        const W = this._wealthRules();
        const F = W.floors || {};
        const kind = (F.work || []).includes(t) ? 'work' : (F.hall || []).includes(t) ? 'hall' : 'home';
        const ok = (f) => !!(f && this.INTERIOR_FLOORS[f]);
        const look = { wall: layout.wall, floor: layout.floor, tier: null, kind, tint: null };
        if (!def) return look;
        const insideWall = this._insideWallOf(def.wall);
        // The inside wall takes the outside wall's own colour (wealth.wallColours), but where its
        // pattern is its colour (timber framing: wallTint.skip)
        const tintOf = (inside) => {
            const T = W.wallTint || {};
            const c = (W.wallColours || {})[def.wall];
            return c && inside && !(T.skip || []).includes(inside) ? c : null;
        };
        if (def.tier && ['poor', 'mid', 'rich'].includes(def.tier)) {
            look.tier = def.tier;
            if (insideWall) look.wall = insideWall;
            look.tint = insideWall ? tintOf(insideWall) : null;
            if (kind !== 'work') {
                const g = DataLoader._gamedata;
                const own = def.culture && g && g.architecture && g.architecture.cultures && g.architecture.cultures[def.culture];
                const tierSpec = (own && own.tiers && own.tiers[def.tier]) || {};
                const want = tierSpec.floor || ((F[def.tier] || {})[kind]);
                if (ok(want)) look.floor = want;
            }
            return look;
        }
        if (def.culture) {
            // (a culture building without a tier: its culture's own stuff inside, as before)
            const inside = (Cultures.architecture(def.culture) || {}).interior || null;
            if (inside) {
                look.wall = inside.wall || look.wall;
                if (ok(inside.floor) && ['house', 'farm', 'guest_house'].includes(layout === this.INTERIOR_LAYOUTS.house ? 'house' : t)) look.floor = inside.floor;
            }
            return look;
        }
        if (insideWall) { look.wall = insideWall; look.tint = tintOf(insideWall); }
        return look;
    },

    /**
     * A layout's furniture as a tier keeps house (furnish.poor): the poor without the
     * finery (candles, hangings, carpets, statues, books), sleeping on straw. A workshop's
     * pieces are never taken, nor the trade's: the forge, the bar and the pews stay.
     */
    _furnishByTier(list, tier, kind) {
        if (tier !== 'poor' || kind === 'work') return list;
        const P = (this._wealthRules().furnish || {}).poor || {};
        const drop = new Set((P.drop || []).filter(t => kind === 'home' || t !== 'bookshelf'));   // (a hall keeps its books)
        const art = P.art || {}, names = P.names || {};
        // (join: a type that still makes its two-tile piece in its own look — the wooden tub, <art>_2x1)
        const join = new Set(P.join || []);
        return list.filter(f => !drop.has(f.type)).map(f => {
            if (!art[f.type]) return f;
            const out = { ...f, art: art[f.type], name: names[f.type] || f.name };
            if (!join.has(f.type)) out.noJoin = true;
            return out;
        });
    },

    /**
     * A rich room's finery (furnish.rich.add): a carpet in the middle, a candelabra by
     * the table, a chest, a bookshelf (in a home) and a hanging against the back wall,
     * each only where the room has a free tile for it and never shutting a walkable tile
     * off from the door. Placed by a scan of the room: no dice.
     */
    _addFinery(tiles, w, h, kind, door = null) {
        const A = ((this._wealthRules().furnish || {}).rich || {}).add || [];
        const T = (q, r) => (tiles[r] && tiles[r][q]) || null;
        door = door || { q: Math.floor(w / 2), r: h - 1 };
        const free = (t) => !!(t && t.baseTerrain !== 'wall' && !t._isDoor && !t._furniture && t.subTerrain.passable);
        const has = (type) => tiles.some(row => row.some(t => t && t._furniture && t._furniture.type === type));
        const reachAll = () => {
            const seen = new Set([`${door.q},${door.r}`]);
            const queue = [door];
            while (queue.length) {
                const { q, r } = queue.shift();
                for (const [dq, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const t = T(q + dq, r + dr), key = `${q + dq},${r + dr}`;
                    if (!t || seen.has(key) || !t.subTerrain.passable) continue;
                    seen.add(key);
                    queue.push({ q: q + dq, r: r + dr });
                }
            }
            return seen;
        };
        const before = reachAll();
        const set = (t, a) => {
            const prev = t.subTerrain;
            t._furniture = { type: a.type, icon: a.icon, name: a.name, passable: !!a.passable };
            if (a.passable) return true;
            t.subTerrain = { id: `furniture_${a.type}`, name: a.name, icon: a.icon, color: this.FURNITURE_COLORS[a.type] || '#6a5a4a', passable: false };
            const seen = reachAll();
            for (const key of before) {
                const [q, r] = key.split(',').map(Number);
                if (T(q, r).subTerrain.passable && !seen.has(key)) { t._furniture = null; t.subTerrain = prev; return false; }
            }
            return true;
        };
        // (nothing in the door's column or beside it near the door: the way in stays open)
        const clearOfDoor = (q, r) => !(Math.abs(q - door.q) <= 1 && r >= h - 3);
        for (const a of A) {
            if (!a || !a.type || (a.home && kind !== 'home')) continue;
            if (a.type === 'rug' && has('rug')) continue;
            const spots = [];
            if (a.at === 'centre') {
                const cq = Math.floor(w / 2), cr = Math.floor(h / 2);
                for (let d = 0; d <= 2; d++) for (const [dq, dr] of [[0, d], [0, -d], [d, 0], [-d, 0]]) spots.push([cq + dq, cr + dr]);
            } else if (a.at === 'table') {
                for (let r = 1; r < h - 1; r++) for (let q = 1; q < w - 1; q++) {
                    const t = T(q, r);
                    if (t && t._furniture && t._furniture.type === 'table') for (const [dq, dr] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) spots.push([q + dq, r + dr]);
                }
            } else {
                // against the back wall, from the corners in
                for (let i = 1; i < w - 1; i++) spots.push([i % 2 ? Math.ceil(i / 2) : w - 1 - i / 2, 1]);
            }
            for (const [q, r] of spots) {
                const t = T(q, r);
                if (!free(t) || !clearOfDoor(q, r)) continue;
                // (a piece against the back wall keeps the tile in front of it free)
                if (a.at === 'wall' && !a.passable && !free(T(q, r + 1))) continue;
                if (set(t, a)) break;
            }
        }
    },

    /**
     * Join the furniture of a room into its big pieces (PIECE_SPANS). Each tile of a piece keeps
     * the piece's furniture, with piece = { q, r, w, h, i, j } (its head's tile, its size, this
     * tile's place in it); nothing is joined that would cut a walkable tile off from start.
     * (Horse stalls are stalls of another kind, and left alone.)
     */
    _joinPieces(tiles, w, h, start) {
        const T = (q, r) => (tiles[r] && tiles[r][q]) || null;
        const free = (t) => t && t.baseTerrain !== 'wall' && !t._isDoor && !t._furniture && t.subTerrain.passable && !t.customObject;
        const flood = () => {
            const seen = new Set([`${start.q},${start.r}`]); const queue = [start];
            while (queue.length) {
                const { q, r } = queue.shift();
                for (const [dq, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const t = T(q + dq, r + dr), key = `${q + dq},${r + dr}`;
                    if (!t || seen.has(key) || !t.subTerrain.passable) continue;
                    seen.add(key); queue.push({ q: q + dq, r: r + dr });
                }
            }
            return seen;
        };
        // (what could be walked to before still can: a corner the layout already shut off stays so)
        const before = start ? flood() : null;
        const reached = () => {
            if (!before) return true;
            const seen = flood();
            for (const key of before) {
                const [q, r] = key.split(',').map(Number);
                if (T(q, r).subTerrain.passable && !seen.has(key)) return false;
            }
            return true;
        };
        for (let r = 0; r < h; r++) {
            for (let q = 0; q < w; q++) {
                const t = T(q, r), f = t && t._furniture;
                if (!f || f.piece || f.noJoin || /horse/i.test(f.name || '')) continue;
                const span = this.PIECE_SPANS[f.type];
                if (!span) continue;
                const [sw, sh] = span;
                const step = sw > 1 ? [1, 0] : [0, 1];
                const same = (o) => o && o._furniture && o._furniture.type === f.type && !o._furniture.piece && !/horse/i.test(o._furniture.name || '');
                const after = T(q + step[0], r + step[1]), before = T(q - step[0], r - step[1]);
                let head = null, other = null, claimed = null;
                if (same(after)) { head = t; other = after; }
                else if (free(after)) { head = t; other = after; claimed = after; }
                else if (free(before)) { head = before; other = t; claimed = before; }
                if (!head) continue;
                if (claimed) {
                    const prev = claimed.subTerrain;
                    claimed._furniture = { ...f };
                    if (!f.passable) claimed.subTerrain = { ...t.subTerrain };
                    if (!reached()) { claimed._furniture = null; claimed.subTerrain = prev; continue; }
                }
                // (head: the top or left tile; other: the one after it — either may be the one claimed)
                const base = { q: head === t ? q : q - step[0], r: head === t ? r : r - step[1], w: sw, h: sh };
                head._furniture = { ...(head === claimed ? f : head._furniture), piece: { ...base, i: 0, j: 0 } };
                other._furniture = { ...(other === claimed ? f : other._furniture), piece: { ...base, i: step[0], j: step[1] } };
                // (one piece, one name: the head's)
                other._furniture.name = head._furniture.name;
            }
        }
    },

    /**
     * Enter a building interior. Saves outer map state and generates interior tiles.
     * @param {Object} building - The building object from InnerMap.buildings[]
     * @param {Object} game - The game instance
     * @returns {boolean} Success
     */
    enterBuilding(building, game, opts = {}) {
        if (!building || !this.active) return false;
        if (this._insideBuilding) return false; // Already inside
        this._entryRefused = null;
        // A rowboat on your shoulders doesn't go through a door (ui/innerMapRowboat.js); the gaol takes you regardless
        if (this._boatCarried && !opts.force && !(building._jail || building.type === 'jail')) {
            this._entryRefused = { ok: false, text: 'You can\'t get a rowboat through the door: set her down by the water first.' };
            return false;
        }
        // A house of hospitality that has thrown you out keeps its door shut to you (world/innerMap/guestRooms.js)
        if (!opts.force && this._lodgingRefusal) {
            const no = this._lodgingRefusal(building, game);
            if (no) { this._entryRefused = no; return false; }
        }
        // A lord's seat: barred when nobody's home, its guards say who goes in (world/innerMap/seats.js)
        let seatVerdict = null;
        if (!opts.force && this.isSeat && this.isSeat(building)) {
            seatVerdict = this.seatEntry(building, game);
            if (!seatVerdict.ok) { this._entryRefused = seatVerdict; return false; }
        }

        // Save current outer map state
        this._outerMapState = {
            tiles: this.tiles,
            width: this.width,
            height: this.height,
            playerInnerQ: this.playerInnerQ,
            playerInnerR: this.playerInnerR,
            buildings: this.buildings,
            roads: this.roads,
            npcs: this.npcs,
            _npcMoveTimer: this._npcMoveTimer,
        };

        // Get or generate interior
        const interiorKey = `${this.currentWorldTile.q},${this.currentWorldTile.r}_${building.type}_${building.q}_${building.r}`;
        const isJail = !!(building._jail || building.type === 'jail');
        // (the session's interiors are of this world; a building visited before laid back as it
        // was kept — world/innerMap/persistInteriors.js)
        const world = (game && game.world) || null;
        const keeps = !!(world && this.keepsInterior && this.keepsInterior(building));
        if (world && this._interiorCacheFor) this._interiorCacheFor(world);
        let interior = isJail ? null : this._interiorCache[interiorKey];
        if (!interior && keeps && this._restoreInterior(world, interiorKey)) interior = this._interiorCache[interiorKey];
        if (!interior) {
            interior = this._generateInterior(building, interiorKey);
            // The jail is built fresh for each stay (its cell door opens on release)
            if (!isJail) this._interiorCache[interiorKey] = interior;
        }

        // Its floors, and the stairs up from this one and down to its cellar (world/innerMap/floors.js)
        if (this._prepareFloors) this._prepareFloors(interior, building, interiorKey, game);

        // Apply interior state
        this._insideBuilding = building;
        // (every floor built and kept on the first visit: world/innerMap/persistInteriors.js)
        if (keeps) this._noteInteriorVisit(world, interiorKey, building);
        this.tiles = interior.tiles;
        this.width = interior.width;
        this.height = interior.height;
        this.buildings = []; // No sub-buildings inside
        this.roads = [];
        // A home of the player's they've furnished: lay their furniture out (world/innerMap/furnishing.js)
        if (this.applyHomeFurnishings && game && game.player) this.applyHomeFurnishings(game.player);
        // The marketplace hall's stalls: each its trade and its name (world/innerMap/stalls.js)
        if (this._dressHallStalls) this._dressHallStalls(building);
        // The hour, the season and what has happened, laid over the plan (world/innerMap/interiorState.js)
        if (this._applyInteriorState) this._applyInteriorState(building, interiorKey);

        // Populate interior with NPCs that are currently inside this building: those
        // on the ground floor (upstairs folk are met upstairs, sleepers in their beds — world/innerMap/floors.js)
        this.npcs = this._peopleOnFloor(interior, 0);

        // Place player just inside the door (where the street front has it: interiorPlanner.js)
        const inDoor = this._interiorDoorOf(interior);
        this.playerInnerQ = inDoor.q;
        this.playerInnerR = Math.max(0, inDoor.r - 1);

        // The castle: its garrison and household, the lord before the throne (world/innerMap/seats.js)
        this._seatVisit = seatVerdict ? { building, held: this.playerHoldsSeat(building, game), verdict: seatVerdict } : null;
        if (String(building.type).replace(/^player_/, '') === 'castle' && this._populateCastle) this._populateCastle(building);
        // The player's own household: its rooms, servants and guests (world/innerMap/household.js)
        if (this._householdArrive) this._householdArrive(game);
        // An inn's let rooms behind their locked doors, your key to yours (world/innerMap/guestRooms.js)
        if (this._guestRoomsArrive) this._guestRoomsArrive(game);

        // Walking into the gaol free: its prisoners behind their bars, the gaoler about (world/innerMap/jail.js)
        if (isJail && !building._jail && this._visitJail) this._visitJail(building);

        // Cancel any walk/interaction state
        this.cancelPlayerWalk();
        this._pendingInteraction = null;
        this._pendingAction = null;
        this._activeInteraction = null;

        return true;
    },

    /** An interior's front door: its own (interior.door), else the door tile in its bottom row, else the bottom middle. */
    _interiorDoorOf(interior) {
        if (!interior || !interior.tiles) return { q: 0, r: 0 };
        if (interior.door) return interior.door;
        const h = interior.height, w = interior.width;
        const row = interior.tiles[h - 1] || [];
        const q = row.findIndex(t => t && t._isDoor);
        return { q: q >= 0 ? q : Math.floor(w / 2), r: h - 1 };
    },

    /**
     * Exit the building interior and restore the outer inner map.
     * @param {Object} game - The game instance
     */
    exitBuilding(game) {
        if (!this._insideBuilding || !this._outerMapState) return false;
        // A prisoner can't walk out of the jail (world/innerMap/jail.js)
        if (this.jailLocked && this.jailLocked()) return false;
        if ((this._insideBuilding._jail || this._insideBuilding.type === 'jail') && this.clearJail) this.clearJail();

        const building = this._insideBuilding;
        // (the hour's layer taken off: the cached interior is the plan again — world/innerMap/interiorState.js)
        if (this._clearInteriorState) this._clearInteriorState();
        // (what changed inside written back to the world's records — world/innerMap/persistInteriors.js)
        if (this._flushInteriorOnExit && game && game.world) this._flushInteriorOnExit(game.world, this._floorKey);

        // Interior NPCs drop whatever they were doing in here
        for (const npc of this.npcs) {
            if (this._sceneDrop) this._sceneDrop(npc);
            npc._act = null;
            npc.activity = null;
            npc.path = null;
            npc.moveProgress = 0;
        }

        // Restore outer map state
        this.tiles = this._outerMapState.tiles;
        this.width = this._outerMapState.width;
        this.height = this._outerMapState.height;
        this.playerInnerQ = this._outerMapState.playerInnerQ;
        this.playerInnerR = this._outerMapState.playerInnerR;
        this.buildings = this._outerMapState.buildings;
        this.roads = this._outerMapState.roads;
        this.npcs = this._outerMapState.npcs;
        this._npcMoveTimer = this._outerMapState._npcMoveTimer;

        // Place player next to the building they exited
        // Try to place at the building's position (or adjacent)
        const adj = this._findPassableAdjacentTile(building.q, building.r);
        if (adj) {
            this.playerInnerQ = adj.q;
            this.playerInnerR = adj.r;
        }

        // Any NPCs that were shown in the interior go back to inside_building state
        // (they'll eventually exit on their own timer from outerNpcs)

        // (an inn's keeper on their rounds: a picked door found open is locked again — world/innerMap/guestRooms.js)
        if (this._guestRoomsLeave) this._guestRoomsLeave(game);
        this._insideBuilding = null;
        this._outerMapState = null;
        this._seatVisit = null;
        this._floor = 0;
        this._floorCount = 1;
        this._floorInteriors = null;
        this._hasCellar = false;
        this._cellarKind = undefined;

        // Cancel any walk/interaction state
        this.cancelPlayerWalk();
        this._pendingInteraction = null;
        this._pendingAction = null;
        this._activeInteraction = null;
        return true;
    },

    /**
     * Place an NPC at a walkable position inside a building interior.
     * Modifies npc.q/r in place. Returns true if placed successfully.
     */
    _placeNpcInInterior(npc, interior) {
        const w = interior.width, h = interior.height;
        const tiles = interior.tiles;
        // Collect passable interior tiles (avoid the door row)
        const candidates = [];
        for (let r = 1; r < h - 1; r++) {
            for (let q = 1; q < w - 1; q++) {
                if (tiles[r] && tiles[r][q] && tiles[r][q].subTerrain &&
                    tiles[r][q].subTerrain.passable && !tiles[r][q]._isDoor) {
                    candidates.push({ q, r });
                }
            }
        }
        if (candidates.length === 0) return false;
        const pos = candidates[Math.floor(Utils.random() * candidates.length)];
        npc.q = pos.q;
        npc.r = pos.r;
        npc.prevQ = pos.q;
        npc.prevR = pos.r;
        npc.path = null;
        npc.moveProgress = 0;
        npc._act = null;
        npc.activity = null;
        // Linger long enough to be seen using the place
        npc.idleTimer = Math.max(npc.idleTimer || 0, 30 + Utils.random() * 45);
        // Keep them idle inside the interior (state stays inside_building
        // but the renderer will show them because _insideBuilding is set)
        return true;
    },

    /**
     * Find a passable tile adjacent to the given position
     */
    _findPassableAdjacentTile(q, r) {
        const dirs = [
            { dq: 0, dr: 1 }, { dq: 1, dr: 0 }, { dq: 0, dr: -1 }, { dq: -1, dr: 0 },
            { dq: 1, dr: 1 }, { dq: -1, dr: 1 }, { dq: 1, dr: -1 }, { dq: -1, dr: -1 },
        ];
        for (const d of dirs) {
            const nq = q + d.dq, nr = r + d.dr;
            if (nq >= 0 && nq < this.width && nr >= 0 && nr < this.height) {
                const tile = this.tiles[nr] && this.tiles[nr][nq];
                if (tile && tile.subTerrain && tile.subTerrain.passable) return { q: nq, r: nr };
            }
        }
        return { q, r };
    },

    /**
     * Generate the interior tile grid for a building.
     * If CustomInteriors has a matching authored interior, use it; otherwise
     * fall back to the hardcoded INTERIOR_LAYOUTS procedural generation.
     * @param {Object} building - Building definition with type/name
     * @param {string} [interiorKey] - Cache key used as deterministic seed
     * @returns {{ tiles: Array, width: number, height: number }}
     */
    _generateInterior(building, interiorKey) {
        // The jail: cells, bars, the gaoler's room (world/innerMap/jail.js) — the same gaol each visit
        if (building && (building._jail || building.type === 'jail') && this._generateJailInterior) return this._generateJailInterior();
        // A way underground: a cave, a drift or a shaft (world/innerMap/mines.js)
        if (building && building._underground && this._generateUnderground) return this._generateUnderground(building);
        // Below decks on your ship: berths, galley, hold, cabin (world/innerMap/belowDecks.js)
        if (building && building._shipBelow && this._generateBelowDecks) return this._generateBelowDecks(building);
        // The castle: gatehouse, courtyard and keep (world/innerMap/seats.js)
        if (building && String(building.type).replace(/^player_/, '') === 'castle' && this._generateCastleInterior) return this._generateCastleInterior(building);
        // ── Try linked custom interior first (by building def ID) ──
        if (building._customDefId && typeof CustomInteriors !== 'undefined') {
            const linked = CustomInteriors.pickForBuildingId(building._customDefId);
            if (linked) {
                console.log(`[Interior] Using linked interior "${linked.id || linked.name}" for building "${building.name}" (defId: ${building._customDefId})`);
                return this._generateCustomInterior(linked, building);
            }
        }

        // ── Try custom-authored interior by building type (plus aliases) ──
        if (typeof CustomInteriors !== 'undefined' && CustomInteriors.hasAny()) {
            const seed = interiorKey || `${building.type}_${building.q}_${building.r}`;
            const typeCandidates = [];
            const addType = (t) => {
                if (!t || typeof t !== 'string') return;
                if (!typeCandidates.includes(t)) typeCandidates.push(t);
            };

            addType(building.type);
            addType((building.type || '').replace(/^player_/, ''));

            if (building._customDefId && typeof CustomBuildings !== 'undefined' && typeof CustomBuildings.getBuilding === 'function') {
                const customDef = CustomBuildings.getBuilding(building._customDefId);
                if (customDef && customDef.buildingType) {
                    addType(customDef.buildingType);
                }
            }

            const typeAlias = {
                marketplace: 'market',
                market: 'marketplace',
                town_hall: 'townhall',
                townhall: 'town_hall',
                blacksmith: 'smithy',
                smithy: 'blacksmith',
                // Houses of hospitality borrow an authored tavern or house when they have none of their own
                inn: 'tavern',
                roadhouse: 'tavern',
                guest_house: 'house',
                hotel: 'manor',
                // (a tenement's rooms and a row's are a house's, floor upon floor: data/townHousing.json)
                tenement: 'house',
                rowhouse: 'house',
            };
            for (const t of [...typeCandidates]) {
                addType(typeAlias[t]);
            }

            for (const t of typeCandidates) {
                const def = CustomInteriors.pickForBuilding(t, `${seed}_${t}`);
                if (def) {
                    return this._generateCustomInterior(def, building);
                }
            }
        }

        // ── Try sprite-based procedural interior (interior_floor/interior_wall brushes) ──
        // This runs after custom authored interiors and before the colored-box fallback.
        // Returns null if no interior brush types are registered, so the fallback still works.
        if (typeof CustomInteriors !== 'undefined') {
            const seed = interiorKey || `${building.type}_${building.q}_${building.r}`;
            const spriteInterior = generateSpriteInterior(building, seed);
            if (spriteInterior) {
                return spriteInterior;
            }
        }

        // ── Fallback: procedural interior from INTERIOR_LAYOUTS ──
        console.log(`[Interior] Falling back to procedural interior for "${building.name}" (type: ${building.type}, defId: ${building._customDefId || 'none'}, customInteriorsLoaded: ${typeof CustomInteriors !== 'undefined' ? CustomInteriors.hasAny() : false})`);
        const baseLayout = this.INTERIOR_LAYOUTS[building.type]
            || this.INTERIOR_LAYOUTS[String(building.type || '').replace(/^player_/, '')]
            || this.INTERIOR_LAYOUTS.house;
        // Inside as it is outside: the walls of what the building is built of, the floor and the
        // furnishing of its wealth (_interiorLook); the layout's own where the building says nothing
        const ownDef = building._customDefId && typeof CustomBuildings !== 'undefined' ? CustomBuildings.getBuilding(building._customDefId) : null;
        const look = this._interiorLook(ownDef, building.type, baseLayout);
        const layout = { ...baseLayout, wall: look.wall, floor: look.floor, furniture: this._furnishByTier(baseLayout.furniture || [], look.tier, look.kind) };
        // Planned by rules (world/innerMap/interiorPlanner.js, data/interiorPlans.json): its own size,
        // rooms, furniture and decor from its seed; the old fixed layout where no plan is loaded
        const seedKey = interiorKey || `${building.type}_${building.q}_${building.r}`;
        // (whose it is: its street front, its household and trades, its culture — interiorPlanner.js)
        const who = this._interiorIdentity ? this._interiorIdentity(building, ownDef) : null;
        const plan = this._planInterior ? this._planInterior(building, seedKey, baseLayout, look, ownDef, who) : null;
        const { tiles, width: w, height: h } = plan || this._layFixedInterior(layout, look, building);
        // (the door where the street front has it: the planner's, else the bottom middle)
        const door = (plan && plan.door) || { q: Math.floor(w / 2), r: h - 1 };

        // A rich house's finery, where the room has the space for it (furnish.rich.add)
        if (look.tier === 'rich' && look.kind !== 'work') this._addFinery(tiles, w, h, look.kind, door);

        // Beds, tables, baths, stalls, altars and forges at their own size, where the room allows
        this._joinPieces(tiles, w, h, door);

        // Things on its tables and shelves, and on its walls (world/innerMap/interiorPlanner.js)
        if (plan && this._decorateInterior) this._decorateInterior(tiles, w, h, plan.info);

        // ── Overlay nine-tile brush sprites if available ──
        if (typeof CustomInteriors !== 'undefined' && CustomInteriors.getBrushes().length > 0) {
            const seed = interiorKey || `${building.type}_${building.q}_${building.r}`;
            const floorBrush = CustomInteriors.pickFloorBrush(seed);
            const wallBrush  = CustomInteriors.pickWallBrush(seed + '_wall');

            if (floorBrush || wallBrush) {
                // Build brushGroupMap for auto-tiling
                const brushGroupMap = {};
                for (let r2 = 0; r2 < h; r2++) {
                    for (let q2 = 0; q2 < w; q2++) {
                        const tile = tiles[r2][q2];
                        const key = `${q2},${r2}`;
                        if (tile.baseTerrain === 'wall' && wallBrush) {
                            brushGroupMap[key] = { brushId: wallBrush.id, layer: 'walls' };
                        } else if (tile.baseTerrain !== 'wall' && !tile._isDoor && floorBrush) {
                            brushGroupMap[key] = { brushId: floorBrush.id, layer: 'floor' };
                        }
                    }
                }

                // Resolve auto-tile for each cell and attach _customTile data
                for (let r2 = 0; r2 < h; r2++) {
                    for (let q2 = 0; q2 < w; q2++) {
                        const tile = tiles[r2][q2];
                        const key = `${q2},${r2}`;
                        const entry = brushGroupMap[key];
                        if (!entry) continue;

                        const brush = entry.layer === 'walls' ? wallBrush : floorBrush;
                        const resolved = CustomInteriors.resolveNineTile(brush, q2, r2, brushGroupMap, w, h);
                        if (resolved && resolved.sheetPath) {
                            tile._customTile = {
                                floor:   entry.layer === 'floor' ? resolved : null,
                                walls:   entry.layer === 'walls' ? resolved : null,
                                furniture: null,
                                overlay:   null,
                            };
                        }
                    }
                }
            }
        }

        // (its rooms, where it was planned: [{ id, name, cells }])
        // (and whose it is, for the floors above: floors.js — its household's beds, its upper windows)
        return plan ? { tiles, width: w, height: h, rooms: plan.rooms, door, _who: who, _tier: plan.info.tier } : { tiles, width: w, height: h };
    },

    /**
     * The old fixed layout: INTERIOR_LAYOUTS' rectangle, its furniture at its own coordinates
     * (where no interior plan is loaded: data/interiorPlans.json).
     */
    _layFixedInterior(layout, look, building) {
        const w = layout.width;
        const h = layout.height;
        const floorDef = this.INTERIOR_FLOORS[layout.floor] || this.INTERIOR_FLOORS.wood_floor;

        const tiles = [];
        for (let r = 0; r < h; r++) {
            tiles[r] = [];
            for (let q = 0; q < w; q++) {
                const isDoor = (r === h - 1 && q === Math.floor(w / 2));
                // (the front wall too: the door stands in it, not loose on the floor)
                const isWall = !isDoor && (r === 0 || q === 0 || q === w - 1 || r === h - 1);

                // Checkerboard floor pattern
                const isAlt = (q + r) % 2 === 0;

                tiles[r][q] = {
                    q, r,
                    baseTerrain: isWall ? 'wall' : layout.floor,
                    subTerrain: isWall ? {
                        id: 'wall', name: 'Wall', icon: '🧱', color: layout.wallColor, passable: false
                    } : {
                        id: layout.floor, name: floorDef.name, icon: '🏠',
                        color: isAlt ? floorDef.color : floorDef.altColor, passable: true
                    },
                    explored: true,
                    visible: true,
                    parentTerrain: 'interior',
                    encounter: null,
                    building: null,
                    _isInterior: true,
                    _interiorBuildingType: building.type,
                    _wallMaterial: layout.wall || null,
                    // (the inside wall in the outside wall's own colour: ui/innerMapLayers/terrainRoads.js)
                    ...(isWall && look.tint ? { _wallTint: look.tint } : {}),
                    _furniture: null,
                    effectiveTemp: 20,
                    moisture: 0.3,
                    weatherType: 'clear',
                };

                // Door tile
                if (isDoor) {
                    tiles[r][q].baseTerrain = layout.floor;
                    tiles[r][q].subTerrain = {
                        id: 'door', name: 'Door', icon: '🚪',
                        color: '#6a4a2a', passable: true
                    };
                    tiles[r][q]._isDoor = true;
                    // (drawn in the wall it stands in, in that wall's colour)
                    if (look.tint) tiles[r][q]._wallTint = look.tint;
                }
            }
        }

        // Place furniture
        for (const furn of (layout.furniture || [])) {
            if (furn.q >= 0 && furn.q < w && furn.r >= 0 && furn.r < h) {
                const tile = tiles[furn.r][furn.q];
                tile._furniture = {
                    type: furn.type,
                    icon: furn.icon,
                    name: furn.name,
                    passable: furn.passable,
                };
                // (its own look, where a type's usual sprite would mislead: coal in the sacks, a poor bed of straw)
                if (furn.art) tile._furniture.art = furn.art;
                if (furn.noJoin) tile._furniture.noJoin = true;
                // Pews face the altar ahead of them: seen from the door, their backs
                if (furn.type === 'pew' && (layout.furniture || []).some(a => a.type === 'altar' && a.r < furn.r)) tile._furniture.facing = 'up';
                if (!furn.passable) {
                    tile.subTerrain = {
                        id: `furniture_${furn.type}`,
                        name: furn.name,
                        icon: furn.icon,
                        color: this.FURNITURE_COLORS[furn.type] || '#6a5a4a',
                        passable: false,
                    };
                }
            }
        }
        return { tiles, width: w, height: h };
    },

    /**
     * Generate interior tiles from a custom-authored interior definition.
     * Tiles carry _customTile data so the renderer can draw spritesheets.
     * @param {Object} def - The CustomInteriors definition
     * @param {Object} building - The building being entered
     * @returns {{ tiles: Array, width: number, height: number }}
     */
    _generateCustomInterior(def, building) {
        const w = def.width;
        const h = def.height;
        const oq = def.bounds.minCol;  // origin offset
        const or_ = def.bounds.minRow;

        const tiles = [];
        for (let r = 0; r < h; r++) {
            tiles[r] = [];
            for (let q = 0; q < w; q++) {
                // Absolute coords in the editor grid
                const aq = q + oq;
                const ar = r + or_;
                const key = `${aq},${ar}`;

                // Gather per-layer sprite data
                const floorCell   = def._layerMaps.floor     && def._layerMaps.floor[key];
                const furnCell    = def._layerMaps.furniture  && def._layerMaps.furniture[key];
                const wallsCell   = def._layerMaps.walls      && def._layerMaps.walls[key];
                const overlayCell = def._layerMaps.overlay    && def._layerMaps.overlay[key];
                const meta        = def._metaMap[key] || {};

                const hasFloor = !!floorCell;
                const hasWall  = !!wallsCell;
                const isDoor   = !!meta.door;
                const isImpass = !!meta.impassable || (hasWall && !isDoor);
                const hasFurn  = !!meta.furniture;

                // Determine passability and display info
                let passable = !isImpass;
                if (isDoor) passable = true;
                if (hasFurn && meta.furniture && meta.furniture.passable === false) passable = false;

                const terrainId = isDoor ? 'door'
                    : hasWall ? 'wall'
                    : hasFloor ? 'custom_floor'
                    : 'void';

                tiles[r][q] = {
                    q, r,
                    baseTerrain: terrainId,
                    subTerrain: {
                        id: terrainId,
                        name: isDoor ? 'Door' : hasWall ? 'Wall' : 'Floor',
                        icon: isDoor ? '🚪' : hasWall ? '🧱' : '🏠',
                        color: isDoor ? '#6a4a2a' : hasWall ? '#5a4a3a' : '#8B7355',
                        passable: passable,
                    },
                    explored: true,
                    visible: true,
                    parentTerrain: 'interior',
                    encounter: null,
                    building: null,
                    _isInterior: true,
                    _interiorBuildingType: building.type,
                    // (its own copy: the hour's layer and the player's doings mark the piece, never the design)
                    _furniture: hasFurn ? { ...meta.furniture } : null,
                    _isDoor: isDoor,
                    // Sides no one can cross (core/tileSides.js): set per tile
                    // and by the floor brush's edge slots
                    blockedSides: sidesMask(meta.blockSides) | sidesMask(meta.brushSides),
                    effectiveTemp: 20,
                    moisture: 0.3,
                    weatherType: 'clear',
                    // Spritesheet rendering data for the renderer
                    _customTile: {
                        floor:     floorCell     || null,
                        furniture: furnCell      || null,
                        walls:     wallsCell     || null,
                        overlay:   overlayCell   || null,
                    },
                };
            }
        }

        // ── Place custom objects from the interior definition ──
        if (Array.isArray(def.placedObjects) && def.placedObjects.length > 0 &&
            typeof CustomObjects !== 'undefined' && CustomObjects.isLoaded()) {
            for (const po of def.placedObjects) {
                const aq = po.anchorQ;
                const ar = po.anchorR;
                // Bounds check — anchor must be within the generated tile grid
                if (aq < 0 || aq >= w || ar < 0 || ar >= h) continue;

                const objDef = po.defId ? CustomObjects.getDef(po.defId) : null;
                // Use the CustomObjects def tiles if available, otherwise use embedded tiles
                const objTiles = (objDef && objDef.tiles) ? objDef.tiles : (po.tiles || []);
                if (objTiles.length === 0) continue;

                // Set the anchor tile's customObject reference
                tiles[ar][aq].customObject = {
                    defId: po.defId || null,
                    sheetPath: objDef ? objDef.sheetPath : null,
                    currentHealthPct: 100,
                    _interiorPlaced: true,
                };

                // Build meta lookup for impassable flags
                let metaLookup = null;
                if (objDef && Array.isArray(objDef.meta) && objDef.meta.length > 0) {
                    metaLookup = {};
                    for (const m of objDef.meta) {
                        metaLookup[`${m.localCol},${m.localRow}`] = m;
                    }
                }

                // Mark footprint tiles
                for (const td of objTiles) {
                    const fq = aq + td.localCol;
                    const fr = ar + td.localRow;
                    if (fq < 0 || fq >= w || fr < 0 || fr >= h) continue;
                    const ft = tiles[fr][fq];
                    // Non-anchor tiles get a back-reference
                    if (td.localCol !== 0 || td.localRow !== 0) {
                        ft.customObjectPart = { anchorQ: aq, anchorR: ar };
                    }
                    // Honour impassable flags
                    const meta = metaLookup && metaLookup[`${td.localCol},${td.localRow}`];
                    if (td.impassable || (meta && meta.impassable)) {
                        ft.subTerrain.passable = false;
                    }
                }
            }
        }

        // Its inner walls, doorways, decor, wall decor and windows, its rooms and its door, as a
        // planned interior has them (world/innerMap/authoredInterior.js): the same dressing, light
        // and hour's layer then work in it
        const dressed = this._dressAuthoredInterior ? this._dressAuthoredInterior(tiles, w, h, def, building) : null;
        if (!dressed) return { tiles, width: w, height: h };
        const out = { tiles, width: w, height: h, rooms: dressed.rooms, _authored: def.id || true };
        if (dressed.door) out.door = dressed.door;
        return out;
    },
});
