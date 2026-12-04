// InnerMap — npcs members (split from the original monolith).
import { InnerMap } from './_ref.js';
import { Utils, Hex, CustomObjects, CustomBuildings, CustomInteriors, generateSpriteInterior, SettlementGenerator, DataLoader, Terrain, NpcFamily, Townsfolk, Cultures, Characters } from './_imports.js';

Object.assign(InnerMap, {
    // ══════════════════════════════════════════════
    // BUILDING SYSTEM — Named interactable buildings
    // ══════════════════════════════════════════════
    /**
     * Build the list of named buildings from the tiles that had buildings placed
     */
    _buildBuildingList() {
        this.buildings = [];
        if (!this._currentWorldTileRef || !this._currentWorldTileRef.settlement) return;

        const settlement = this._currentWorldTileRef.settlement;
        const type = settlement.type || 'village';
        const layout = this.settlementLayout(settlement);

        // Collect tiles that have building sprites
        const buildingTiles = [];
        for (let r = 0; r < this.height; r++) {
            for (let q = 0; q < this.width; q++) {
                if (this.tiles[r][q].building || this.tiles[r][q].customBuilding) {
                    buildingTiles.push({ q, r, sprite: this.tiles[r][q].building });
                }
            }
        }

        if (buildingTiles.length === 0) return;

        // Assign building types: required first, then optional
        const assigned = [];
        const required = [...layout.required];
        const optional = [...layout.optional];

        // A building drawn as a church (or smithy, or bank…) is that building, so its
        // role is taken before plain houses are handed the rest
        if (typeof CustomBuildings !== 'undefined' && typeof CustomBuildings.getBuilding === 'function') {
            for (const bt of buildingTiles) {
                const cb = this.tiles[bt.r][bt.q].customBuilding;
                const def = cb && CustomBuildings.getBuilding(cb.defId);
                const t = def && def.buildingType;
                if (!t || t === 'house') continue;
                const ri = required.indexOf(t);
                if (ri !== -1) { required.splice(ri, 1); continue; }
                const oi = optional.indexOf(t);
                if (oi !== -1) optional.splice(oi, 1);
            }
        }

        // A walled, roofed building (a tile-composed cottage or shop) is never handed an
        // open-air role: a "well" there was a cottage with a well for its interior
        const OPEN_AIR = new Set(['well']);
        const takeRole = (list, walled) => {
            const i = walled ? list.findIndex((t) => !OPEN_AIR.has(t)) : 0;
            return i >= 0 && i < list.length ? list.splice(i, 1)[0] : null;
        };

        // Center tile gets the first required building (town_hall / marketplace / tavern)
        const centerQ = Math.floor(this.width / 2);
        const centerR = Math.floor(this.height / 2);

        // Sort building tiles: center first, then by distance to center
        buildingTiles.sort((a, b) => {
            const distA = Math.abs(a.q - centerQ) + Math.abs(a.r - centerR);
            const distB = Math.abs(b.q - centerQ) + Math.abs(b.r - centerR);
            return distA - distB;
        });

        for (let i = 0; i < buildingTiles.length; i++) {
            const bt = buildingTiles[i];
            let buildingType;
            let customBuildingDef = null;

            // Honour placement-time type hint (e.g. farm tiles placed at outer ring)
            const tile = this.tiles[bt.r][bt.q];
            const customDefId = tile.customBuilding && tile.customBuilding.defId;
            if (customDefId && typeof CustomBuildings !== 'undefined' && typeof CustomBuildings.getBuilding === 'function') {
                customBuildingDef = CustomBuildings.getBuilding(customDefId);
                // Only use the custom def's buildingType if it's a specific role
                // (not the generic 'house' default), so settlement role assignment
                // (tavern, blacksmith, marketplace, etc.) can take precedence.
                if (customBuildingDef && customBuildingDef.buildingType &&
                    customBuildingDef.buildingType !== 'house') {
                    // An authored inn (or smithy...) fills its own slot in the layout (claimed above)
                    buildingType = customBuildingDef.buildingType;
                }
            }
            // A building raised on a lot is what it was built as, never one of the town's roles
            if (tile.customBuilding && tile.customBuilding.lotId) buildingType = (customBuildingDef && customBuildingDef.buildingType) || 'house';
            // Skip player property tiles — they are handled by _addPropertyBuildings()
            if (tile._buildingTypeHint === 'player_property') continue;
            // (nor a newcomer's house still going up: a building site, no way in yet — systems/arrivalCamps.js)
            if (tile.customBuilding && tile.customBuilding.siteP != null) continue;
            if (!buildingType && tile._buildingTypeHint) {
                buildingType = tile._buildingTypeHint;
                // Remove from required/optional lists to avoid double-assignment
                const reqIdx = required.indexOf(buildingType);
                if (reqIdx !== -1) required.splice(reqIdx, 1);
                const optIdx = optional.indexOf(buildingType);
                if (optIdx !== -1) optional.splice(optIdx, 1);
            } else if (!buildingType && (buildingType = takeRole(required, !!tile.customBuilding))) {
                // (taken from the town's required roles)
            } else if (!buildingType && (buildingType = takeRole(optional, !!tile.customBuilding))) {
                // (taken from its optional roles)
            } else if (!buildingType) {
                buildingType = 'house'; // fallback
            }

            const def = this.BUILDING_TYPES[buildingType] || this.BUILDING_TYPES.house;

            const bldg = {
                q: bt.q,
                r: bt.r,
                type: buildingType,
                // (its own name only while it is what it was drawn as: a farmhouse handed the
                // town's chapel is the Chapel, not a "Farmhouse" with an altar inside)
                name: customBuildingDef && customBuildingDef.name
                    && ((customBuildingDef.buildingType || 'house') === buildingType || buildingType === 'house' || !this.BUILDING_TYPES[buildingType])
                    ? customBuildingDef.name : def.name,
                icon: def.icon,
                sprite: bt.sprite,  // keep original sprite for visuals
                actions: [...def.actions],
            };

            if (customDefId) {
                bldg._customDefId = customDefId;
            }
            // A building on a lot (world/innerMap/lots.js)
            const lotId = this.tiles[bt.r][bt.q].customBuilding && this.tiles[bt.r][bt.q].customBuilding.lotId;
            if (lotId) bldg._lotId = lotId;

            // Update the tile's building info
            this.tiles[bt.r][bt.q].buildingInfo = bldg;
            this.tiles[bt.r][bt.q].building = bt.sprite; // keep sprite
            assigned.push(bldg);
        }

        this.buildings = assigned;
    },

    /**
     * Generate roads connecting buildings in settlements
     */
    _generateRoads() {
        this.roads = [];
        if (this.buildings.length < 2) return;

        const roadSet = new Set();
        const centerQ = Math.floor(this.width / 2);
        const centerR = Math.floor(this.height / 2);

        // Connect each building to the center with a simple road
        for (const bldg of this.buildings) {
            const path = this._findPath(bldg.q, bldg.r, centerQ, centerR);
            if (path) {
                for (const step of path) {
                    const key = `${step.q},${step.r}`;
                    if (!roadSet.has(key)) {
                        const tile = this.getTile(step.q, step.r);
                        if (!tile || !tile.subTerrain.passable) continue;
                        roadSet.add(key);
                        this.roads.push({ q: step.q, r: step.r });
                        if (!tile.building) {
                            tile.isRoad = true;
                        }
                    }
                }
            }
        }

        // Connect buildings to each other via nearest neighbor (simple spanning)
        for (let i = 0; i < this.buildings.length - 1; i++) {
            const a = this.buildings[i];
            const b = this.buildings[i + 1];
            const path = this._findPath(a.q, a.r, b.q, b.r);
            if (path) {
                for (const step of path) {
                    const key = `${step.q},${step.r}`;
                    if (!roadSet.has(key)) {
                        const tile = this.getTile(step.q, step.r);
                        if (!tile || !tile.subTerrain.passable) continue;
                        roadSet.add(key);
                        this.roads.push({ q: step.q, r: step.r });
                        if (!tile.building) {
                            tile.isRoad = true;
                        }
                    }
                }
            }
        }

        // Widen roads by 1 tile in cardinal directions for smoother appearance
        const extraRoads = [];
        for (const rd of this.roads) {
            const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
            for (const [dq, dr] of dirs) {
                const nq = rd.q + dq, nr = rd.r + dr;
                const key = `${nq},${nr}`;
                if (roadSet.has(key)) continue;
                if (nq < 0 || nq >= this.width || nr < 0 || nr >= this.height) continue;
                const tile = this.getTile(nq, nr);
                if (!tile || !tile.subTerrain.passable || tile.building) continue;
                roadSet.add(key);
                extraRoads.push({ q: nq, r: nr });
                tile.isRoad = true;
            }
        }
        for (const rd of extraRoads) this.roads.push(rd);
    },

    /**
     * Get the building at a specific tile, if any.
     * Checks legacy buildings (this.buildings array + footprint) AND
     * custom editor-authored buildings (tile.customBuilding / customBuildingPart).
     */
    getBuildingAt(q, r) {
        // 1) Check exact anchor tile in legacy buildings list
        const exact = this.buildings.find(b => b.q === q && b.r === r);
        if (exact) return exact;

        // 2) Check if (q,r) falls within any legacy building's visual footprint
        //    Buildings render 3 tiles wide (anchor q-1..q+1) and 3 tiles tall (anchor r-2..r).
        const footprint = this.buildings.find(b =>
            q >= b.q - 1 && q <= b.q + 1 &&
            r >= b.r - 2 && r <= b.r
        );
        if (footprint) return footprint;

        // 3) Check for custom editor-authored buildings (CustomBuildings system)
        const tile = this.getTile(q, r);
        if (!tile) return null;

        let anchorQ = q, anchorR = r;
        let customBuildingTile = tile;

        // If this tile is part of a custom building, follow the reference to the anchor
        if (tile.customBuildingPart) {
            anchorQ = tile.customBuildingPart.anchorQ;
            anchorR = tile.customBuildingPart.anchorR;
            customBuildingTile = this.getTile(anchorQ, anchorR);
        }

        if (customBuildingTile && customBuildingTile.customBuilding) {
            const defId = customBuildingTile.customBuilding.defId;
            // Get the definition from CustomBuildings if available
            let def = null;
            if (typeof CustomBuildings !== 'undefined' && CustomBuildings.isLoaded()) {
                def = CustomBuildings.getBuilding(defId);
            }
            const bType = (def && def.buildingType) || 'house';
            const bDef = this.BUILDING_TYPES[bType] || this.BUILDING_TYPES.house;
            // A burnt-out or sacked shell (world/townMarks.js): nothing to do there but look
            const ruin = customBuildingTile.customBuilding.ruin;
            if (ruin === 'burnt' || ruin === 'sacked') {
                return { q: anchorQ, r: anchorR, type: bType, name: ruin === 'burnt' ? 'Burnt-out Shell' : 'Sacked Ruin', icon: ruin === 'burnt' ? '🔥' : '🏚️',
                    sprite: null, actions: [], _isCustomBuilding: true, _customDefId: defId, _ruin: ruin, _mark: customBuildingTile.customBuilding.mark || null };
            }
            return {
                q: anchorQ,
                r: anchorR,
                type: bType,
                name: (def && def.name) || bDef.name,
                icon: bDef.icon,
                sprite: null,
                actions: [...bDef.actions],
                _isCustomBuilding: true,
                _customDefId: defId,
            };
        }

        return null;
    },

    /**
     * Get available actions for a building
     */
    getBuildingActions(building) {
        if (!building) return [];
        // The player's guest house, inn, hotel or roadhouse: stay, or run it
        if (building.isPlayerProperty && building.establishmentId) {
            const pDef = this.PROPERTY_BUILDING_DEFS[String(building.type).replace(/^player_/, '')];
            return pDef ? [...pDef.actions] : [];
        }
        const def = this.BUILDING_TYPES[building.type];
        if (!def) return [];

        // Filter actions based on time of day
        const period = this.getTimePeriod();
        let actions = [...def.actions];

        // Tavern has more options at night / evening
        if (building.type === 'tavern' && (period === 'evening' || period === 'night')) {
            if (!actions.includes('buy_drink')) actions.push('buy_drink');
        }

        // Church closed at night
        if ((building.type === 'church' || building.type === 'temple') && period === 'night') {
            actions = actions.filter(a => a !== 'pray' && a !== 'donate');
            actions.push('closed');
        }

        // Market closed at night
        if (building.type === 'marketplace' && period === 'night') {
            actions = ['closed'];
        }

        // Shuttered against the plague (ui/innerMapPlague.js lists them, systems/plague.js shopShut)
        if (this._plagueShops && this._plagueShops.has(`${building.q},${building.r}`)) actions = ['closed'];
        // A temple shut under the Church's ban (ui/innerMapTownWorld.js, systems/holyWars.js)
        if (this._shutDoors && this._shutDoors.has(`${building.q},${building.r}`)) actions = ['closed'];

        return actions;
    },

    // ══════════════════════════════════════════════
    // NPC SYSTEM — Townspeople that walk around
    // ══════════════════════════════════════════════
    /**
     * Spawn NPCs for the current settlement
     */
    _spawnNPCs(settlement, world = null) {
        this.npcs = [];
        const type = settlement.type || 'village';
        const pool = this.NPC_POOLS[type] || this.NPC_POOLS.village;

        // Seeded RNG for deterministic NPC placement
        const wt = this.currentWorldTile;
        let seed = ((wt.q * 73856093 ^ wt.r * 19349663) + 42) >>> 0;
        const rng = () => {
            seed = (seed * 1664525 + 1013904223) & 0x7fffffff;
            return seed / 0x7fffffff;
        };

        let npcId = 0;
        for (const [npcType, count] of Object.entries(pool)) {
            for (let i = 0; i < count; i++) {
                const npc = this._makeNpc(npcType, npcId, rng);
                if (npc) { this.npcs.push(npc); npcId++; }
            }
        }

        // Generate family trees and NPC-NPC relationships
        NpcFamily.setInnerMapRef(this);
        NpcFamily.generateFamilies(this.npcs, rng);

        // The town's people persist, age and die between visits (systems/townsfolk.js)
        if (world) this._settleTownsfolk(settlement, world, pool, rng);
        // A pedlar in town, and the world the street's trade is done in (world/innerMap/townTrading.js)
        if (this._tradeSpawn) this._tradeSpawn(settlement, world);
    },

    /** First names of the culture of the map's settlement (both genders), or null */
    _localNames() {
        const s = this._currentWorldTileRef && this._currentWorldTileRef.settlement;
        const culture = s && s.culture;
        if (!culture) return null;
        const pools = Characters && Characters.FIRST_NAMES;
        const m = Cultures.firstNames(culture, 'male', pools) || [];
        const f = Cultures.firstNames(culture, 'female', pools) || [];
        const all = m.concat(f);
        return all.length ? all : null;
    },

    /** One walking NPC of a type at a random passable spot (null if none found). */
    _makeNpc(npcType, id, rng) {
        const typeDef = this.NPC_TYPES[npcType];
        if (!typeDef) return null;

        // On the town's own streets (world/innerMap/townLife.js) — never out in the fields or at the map's edge
        let q, r, attempts = 0;
        const spot = this.townSpot ? this.townSpot(rng) : null;
        if (spot) { q = spot.q; r = spot.r; } else do {
            q = Math.floor(rng() * this.width);
            r = Math.floor(rng() * this.height);
            attempts++;
        } while (attempts < 50 && (!this.tiles[r] || !this.tiles[r][q] ||
            !this.tiles[r][q].subTerrain.passable));

        if (attempts >= 50) return null;

        // A name of the place's own culture (world/cultures.js); the old common pool otherwise
        const pool = this._localNames ? this._localNames() : null;
        const name = pool && pool.length ? pool[Math.floor(rng() * pool.length)] : this.NPC_FIRST_NAMES[Math.floor(rng() * this.NPC_FIRST_NAMES.length)];

        // Character presets live in the UI layer (InnerMapCharacters), which
        // world code can't import — the renderer falls back by NPC type.
        const preset = null;

        return {
            id,
            type: npcType,
            name: name,
            icon: typeDef.icon,
            speed: typeDef.speed,
            preset: preset,         // LPC character preset ID
            facing: 2,              // Default facing: down
            q: q,
            r: r,
            // Movement
            targetQ: q,
            targetR: r,
            path: null,
            pathIndex: 0,
            moveProgress: 0,   // 0-1 animation between tiles
            prevQ: q,
            prevR: r,
            // Behavior
            idleTimer: rng() * 5 + 2,  // seconds until next move
            state: 'idle',  // idle, walking, at_building
            currentBuilding: null,
            destinations: typeDef.destinations || [],
            // Traveler tracking
            visitsLeft: npcType === 'traveler' ? (1 + Math.floor(rng() * 3)) : -1,
            departing: false,
            // Personal trade inventory (merchants, travelers, blacksmiths)
            shopInventory: this._generateNpcShop(npcType, rng),
        };
    },

    /**
     * Swap the freshly generated residents for the town's living roster: the
     * same people as last time, older — or gone, and others born or arrived.
     * Travelers pass through and stay transient.
     */
    _settleTownsfolk(settlement, world, pool, rng) {
        const wt = this.currentWorldTile;
        const target = Object.entries(pool).reduce((t, [k, c]) => (k === 'traveler' ? t : t + c), 0);
        const people = Townsfolk.attach(settlement, world, this.npcs, { q: wt.q, r: wt.r, target });
        if (!people) return;

        const buckets = {};
        const transients = [];
        for (const n of this.npcs) {
            if (n.type === 'traveler') transients.push(n);
            else (buckets[n.type] = buckets[n.type] || []).push(n);
        }
        const out = [];
        let id = 0;
        for (const p of people) {
            const type = this.NPC_TYPES[p.role] ? p.role : 'villager';
            const npc = (buckets[type] && buckets[type].shift()) || this._makeNpc(type, 0, rng);
            if (!npc) continue;
            npc.id = id++;
            npc.icon = this.NPC_TYPES[type].icon;
            npc.speed = this.NPC_TYPES[type].speed;
            npc.destinations = this.NPC_TYPES[type].destinations || [];
            Townsfolk.dress(npc, p, settlement.folk, world);
            out.push(npc);
        }
        for (const t of transients) {
            t.id = id++;
            t.familyGroupId = null;
            t.spouseId = null;
            t.parentIds = [];
            t.childIds = [];
            t.siblingIds = [];
            out.push(t);
        }
        Townsfolk.linkFamilies(out);
        this.npcs = out;
        NpcFamily.adoptFamilies(this.npcs, rng);
    },

    NPC_FIRST_NAMES: ['Ada', 'Brom', 'Clara', 'Dorn', 'Eva', 'Finn', 'Greta', 'Holt',
        'Iris', 'Jace', 'Kira', 'Lars', 'Maeve', 'Nils', 'Ora', 'Per', 'Quinn', 'Rolf',
        'Siv', 'Tor', 'Una', 'Voss', 'Wren', 'Xara', 'Yves', 'Zara', 'Arne', 'Bjorn',
        'Cora', 'Dag', 'Elsa', 'Frey', 'Gerd', 'Hakon', 'Inga', 'Jarl', 'Knut', 'Lena',
        'Marta', 'Njord', 'Olga', 'Peder', 'Ragna', 'Sven', 'Thora', 'Ulf', 'Viggo', 'Ylva'],

    /**
     * Update all NPCs — called every frame with deltaTime (seconds)
     */
    updateNPCs(deltaTime) {
        if (!this.active) return;
        // The road's wayfarers: new arrivals by the hour, the drovers' flocks (world/innerMap/wildRoads.js)
        if (this._rf && !this._insideBuilding && this._rfUpdate) this._rfUpdate(deltaTime);
        // Gates townsfolk opened to pass, shut behind them once the gateway is clear (world/innerMap/gates.js)
        if (!this._insideBuilding && this._closeGatesBehind) this._closeGatesBehind();
        // Stalls kept, services held, the tavern full — people come in to an empty room (world/innerMap/townScenes.js)
        if (this._updateTownScenes) this._updateTownScenes(deltaTime);
        // The miners at a works of yours swing their picks by day (world/innerMap/mineYards.js)
        if (!this._insideBuilding && this._updateMineYard) this._updateMineYard(deltaTime);
        // Inside: the fires, candles, shutters and tables as the hour turns (world/innerMap/interiorState.js)
        if (this._insideBuilding && this._interiorStateTick) this._interiorStateTick();
        // The staff down to the cellar for ale, wine or stores, and back up (world/innerMap/cellarTrips.js)
        if (this._insideBuilding && this._updateCellarTrips) this._updateCellarTrips(deltaTime);
        if (this.npcs.length === 0) return;
        // The town's woodcutters at their trees (world/innerMap/townWoodcutters.js)
        if (!this._insideBuilding && this._updateTownChopping) this._updateTownChopping(deltaTime);
        // The player in the pews through a service (world/innerMap/townWork.js)
        if (this._updateTownWork) this._updateTownWork(deltaTime);

        for (const npc of this.npcs) {
            // The downed lie where they were laid (a bed, a cell), the carried go with the player
            // (ui/innerMapCarry.js, ui/innerMapDowned.js): no wandering, no relocating
            if (npc.state === 'unconscious' || npc.state === 'bound' || npc._carried) continue;
            // At a cart's handles, or leading a wagon: ui/innerMapCarts.js walks them
            if (npc._cartDriver) continue;
            // Safety: if NPC is somehow on an impassable tile, relocate to nearest passable
            // (not someone asleep in bed: they lie on it — world/innerMap/floors.js)
            const curTile = this.tiles[npc.r] && this.tiles[npc.r][npc.q];
            // (nor someone sat on a pew: world/innerMap/townScenes.js)
            if (!npc._asleep && !npc._seatOn && (!curTile || !curTile.subTerrain.passable)) {
                let relocated = false;
                const neighbors = [
                    { q: npc.q + 1, r: npc.r },
                    { q: npc.q - 1, r: npc.r },
                    { q: npc.q, r: npc.r + 1 },
                    { q: npc.q, r: npc.r - 1 },
                ];
                for (const nb of neighbors) {
                    if (nb.q >= 0 && nb.q < this.width && nb.r >= 0 && nb.r < this.height) {
                        const t = this.tiles[nb.r][nb.q];
                        if (t && t.subTerrain.passable) {
                            npc.q = nb.q; npc.r = nb.r;
                            npc.prevQ = nb.q; npc.prevR = nb.r;
                            npc.path = null;
                            npc.state = 'idle';
                            npc.idleTimer = 1;
                            relocated = true;
                            break;
                        }
                    }
                }
                if (!relocated) { npc.state = 'gone'; continue; }
            }

            // Skip update for NPCs frozen in dialog
            if (npc._dialogFrozen || npc.state === 'dialog') continue;
            // In a fight between townsfolk, or the ring round it: ui/innerMapBrawls.js moves them
            if (npc._fight) continue;

            switch (npc.state) {
                case 'idle':
                    npc.idleTimer -= deltaTime;
                    if (npc.idleTimer <= 0) {
                        // A wayfarer stopped for a word goes on along the road (world/innerMap/wildRoads.js)
                        if (npc._way && npc._way.full && this._wayResume && this._wayResume(npc)) break;
                        // Pick a new destination
                        this._npcPickDestination(npc);
                    }
                    break;

                case 'walking':
                    if (npc.path && npc.pathIndex < npc.path.length) {
                        // (slower through snow and mud off the cleared streets: world/innerMap/streetSeasons.js)
                        const nx = npc.path[npc.pathIndex];
                        npc.moveProgress += deltaTime * npc.speed * 2 * (this._ssPace && nx ? this._groundPace(nx.q, nx.r) : 1)
                            // (the rain's mud, and a hurry to be out of the wet: world/innerMap/streetWeather.js)
                            * (this._swPace && nx ? this.weatherPace(nx.q, nx.r, 'npc') : 1);
                        if (npc.moveProgress >= 1.0) {
                            npc.moveProgress = 0;
                            npc.prevQ = npc.q;
                            npc.prevR = npc.r;
                            const step = npc.path[npc.pathIndex];

                            // A cart in the way (world/innerMap/carts.js): wait for it, then go round
                            if (this._cartBlocks && this._cartBlocks(step.q, step.r, npc) && this._npcWaitForCart(npc, step, deltaTime)) continue;
                            // The lists raised across their way (world/innerMap/lists.js): stop, and go round on the next walk
                            if (this._listsBlock && this._listsBlocks(step.q, step.r)) {
                                npc.path = null;
                                npc.state = 'idle';
                                npc.idleTimer = 1;
                                break;
                            }

                            // Defensive: never step onto impassable tile
                            const stepTile = this.tiles[step.r] && this.tiles[step.r][step.q];
                            // (a shut gate they open to pass, and shut behind them: world/innerMap/gates.js)
                            if (!stepTile || (!stepTile.subTerrain.passable && !this._npcPassGate(npc, stepTile, step.q, step.r))) {
                                npc.path = null;
                                npc.state = 'idle';
                                npc.idleTimer = 1 + Utils.random() * 3;
                                break;
                            }

                            npc.q = step.q;
                            npc.r = step.r;
                            npc.pathIndex++;

                            if (npc.pathIndex >= npc.path.length) {
                                // Arrived at destination
                                npc.path = null;

                                // If departing traveler reached map edge, remove them
                                if (npc.departing) {
                                    npc.state = 'gone';
                                    continue;
                                }

                                // Check if we arrived at a building we were targeting
                                const bldg = npc._targetBuilding || this.getBuildingAt(npc.q, npc.r);
                                if (bldg) {
                                    // NPC "enters" the building — hidden from outdoor map
                                    npc.state = 'inside_building';
                                    npc.currentBuilding = bldg.type;
                                    npc._insideBuildingQ = bldg.q;
                                    npc._insideBuildingR = bldg.r;
                                    npc._outsideQ = npc.q; // remember position for when they exit
                                    npc._outsideR = npc.r;
                                    npc.idleTimer = 8 + Utils.random() * 20; // stay inside 8-28 seconds
                                    // Night: home for the night (guards keep their watch)
                                    if (this._isNpcNight() && npc.type !== 'guard') npc.idleTimer = 40 + Utils.random() * 40;
                                    // As long as the business takes (world/innerMap/townLife.js)
                                    if (npc._stayFor) { npc.idleTimer = npc._stayFor; npc._stayFor = null; }
                                    npc._targetBuilding = null;
                                    // A farmer's load carried into the granary (world/innerMap/townLife.js)
                                    if (npc._carry && this._townDelivered) this._townDelivered(npc, bldg);
                                    // A bed or a supper paid for at the inn (world/innerMap/hospitality.js)
                                    if (this._townEntered) this._townEntered(npc, bldg);
                                    // Traveler visited a place
                                    if (npc.visitsLeft > 0) npc.visitsLeft--;
                                } else if (npc._activity) {
                                    // At the market, the well, a friend's side, a post (world/innerMap/townLife.js)
                                    this._npcArrivedInTown(npc);
                                } else {
                                    npc.state = 'idle';
                                    npc.idleTimer = 1 + Utils.random() * 4;
                                    npc._targetBuilding = null;
                                }
                            }
                        }
                    } else {
                        npc.state = 'idle';
                        npc.idleTimer = 1 + Utils.random() * 3;
                    }
                    break;

                case 'at_building':
                    npc.idleTimer -= deltaTime;
                    if (npc.idleTimer <= 0) {
                        npc.currentBuilding = null;
                        npc.state = 'idle';
                        npc.idleTimer = 0.5;
                    }
                    break;

                case 'inside_building':
                    // The player is in here too — go about their business on the furniture
                    if (this._insideBuilding) {
                        // (a part in the scene in here: the bar, the pews — world/innerMap/townScenes.js)
                        if (!(this._sceneNpcUpdate && this._sceneNpcUpdate(npc, deltaTime))) this._updateInteriorNpc(npc, deltaTime);
                        break;
                    }
                    npc.idleTimer -= deltaTime;
                    if (npc.idleTimer <= 0) {
                        // Abed at night: stay in till morning (world/innerMap/townLife.js)
                        const longer = this._townStayInside(npc);
                        if (longer > 0) { npc.idleTimer = longer; break; }
                        if (this._insideBuilding) {
                            // Player is viewing this interior — NPC "leaves" the building
                            // Remove from interior npcs array (they'll reappear outside
                            // when player exits, since outerMapState still has them)
                            npc.state = 'leaving_building';
                        } else {
                            // Normal outdoor map — NPC exits, reappear at outdoor position
                            // (where they were: out of the tavern late, some go home drunk — world/innerMap/townScenes.js)
                            npc._lastVenue = npc.currentBuilding;
                            npc.currentBuilding = null;
                            npc._insideBuildingQ = undefined;
                            npc._insideBuildingR = undefined;
                            if (npc._outsideQ != null) {
                                npc.q = npc._outsideQ;
                                npc.r = npc._outsideR;
                                npc.prevQ = npc.q;
                                npc.prevR = npc.r;
                            }
                            npc._outsideQ = undefined;
                            npc._outsideR = undefined;
                            npc.state = 'idle';
                            npc.idleTimer = 1 + Utils.random() * 3;
                        }
                    }
                    break;
            }
        }

        // Remove departed travelers and NPCs that left the building interior
        if (this._insideBuilding) {
            // When inside a building, NPCs that "leave" should be marked as
            // exited in the outer map state so they reappear outside
            for (const npc of this.npcs) {
                if (npc.state === 'leaving_building' && this._outerMapState) {
                    const outerNpc = this._outerMapState.npcs.find(n => n.id === npc.id);
                    if (outerNpc) {
                        outerNpc.state = 'idle';
                        outerNpc.idleTimer = 1 + Utils.random() * 3;
                        outerNpc.currentBuilding = null;
                        if (outerNpc._outsideQ != null) {
                            outerNpc.q = outerNpc._outsideQ;
                            outerNpc.r = outerNpc._outsideR;
                            outerNpc.prevQ = outerNpc.q;
                            outerNpc.prevR = outerNpc.r;
                        }
                        outerNpc._outsideQ = undefined;
                        outerNpc._outsideR = undefined;
                        outerNpc._insideBuildingQ = undefined;
                        outerNpc._insideBuildingR = undefined;
                    }
                }
            }
            this.npcs = this.npcs.filter(n => n.state !== 'leaving_building' && n.state !== 'gone');
        } else {
            this.npcs = this.npcs.filter(n => n.state !== 'gone');
        }
    },

    /**
     * Find the nearest passable edge tile from a given position
     */
    _findNearestEdgeTile(fromQ, fromR) {
        let best = null;
        let bestDist = Infinity;
        const W = this.width, H = this.height;
        // Only scan actual edge tiles (borders of the map) instead of the entire grid
        for (let q = 0; q < W; q++) {
            // Top edge (r=0)
            if (this.tiles[0] && this.tiles[0][q] && this.tiles[0][q].subTerrain.passable) {
                const dist = Math.abs(q - fromQ) + fromR;
                if (dist < bestDist) { bestDist = dist; best = { q, r: 0 }; }
            }
            // Bottom edge (r=H-1)
            if (this.tiles[H - 1] && this.tiles[H - 1][q] && this.tiles[H - 1][q].subTerrain.passable) {
                const dist = Math.abs(q - fromQ) + Math.abs(H - 1 - fromR);
                if (dist < bestDist) { bestDist = dist; best = { q, r: H - 1 }; }
            }
        }
        for (let r = 1; r < H - 1; r++) {
            // Left edge (q=0)
            if (this.tiles[r] && this.tiles[r][0] && this.tiles[r][0].subTerrain.passable) {
                const dist = fromQ + Math.abs(r - fromR);
                if (dist < bestDist) { bestDist = dist; best = { q: 0, r }; }
            }
            // Right edge (q=W-1)
            if (this.tiles[r] && this.tiles[r][W - 1] && this.tiles[r][W - 1].subTerrain.passable) {
                const dist = Math.abs(W - 1 - fromQ) + Math.abs(r - fromR);
                if (dist < bestDist) { bestDist = dist; best = { q: W - 1, r }; }
            }
        }
        return best;
    },

    /**
     * Pick a new destination for an NPC to walk to
     */
    _npcPickDestination(npc) {
        // Aboard ship: the crew at their stations, boarders at their foes (world/innerMap/deckLife.js).
        // First, before the traveler rule below: boarders are 'traveler' sprites
        // with no visits, and would otherwise walk off the deck and vanish.
        if ((npc.deckRole || npc._boarder) && this._deckDestination) {
            this._deckDestination(npc);
            return;
        }

        // Traveler departing: head to edge of map
        if (npc.type === 'traveler' && npc.visitsLeft <= 0 && !npc.departing) {
            const edge = this._findNearestEdgeTile(npc.q, npc.r);
            if (edge) {
                const path = this._findPath(npc.q, npc.r, edge.q, edge.r);
                if (path && path.length > 1) {
                    npc.departing = true;
                    npc.path = path.slice(1);
                    npc.pathIndex = 0;
                    npc.moveProgress = 0;
                    npc.prevQ = npc.q;
                    npc.prevR = npc.r;
                    npc.state = 'walking';
                    return;
                }
            }
            // Can't path to edge, just vanish
            npc.state = 'gone';
            return;
        }

        // Of an evening, the eldest's stories by the fire (world/innerMap/townScenes.js)
        if (npc.campHub && this._campScene && this._campScene(npc)) return;
        // A clan's people keep about their campfire (world/innerMap/camp.js)
        if (npc.campHub && this._campDestination) {
            const spot = this._campDestination(npc);
            const path = spot ? this._findPath(npc.q, npc.r, spot.q, spot.r) : null;
            if (path && path.length > 1) {
                npc.path = path.slice(1);
                npc.pathIndex = 0;
                npc.moveProgress = 0;
                npc.prevQ = npc.q;
                npc.prevR = npc.r;
                npc.state = 'walking';
                return;
            }
            npc.state = 'idle';
            npc.idleTimer = 3 + Utils.random() * 5;
            return;
        }

        // In a town: home, work, market, tavern, a word with a neighbour, the
        // watch's posts and beat — always within the town (world/innerMap/townLife.js)
        if (!this._insideBuilding && this.townArea()) {
            npc._activity = null;
            const ok = this._townPickActivity(npc);
            if (!ok && npc.state !== 'walking' && npc.state !== 'inside_building') {
                npc.state = 'idle';
                npc.idleTimer = 2 + Utils.random() * 3;
            }
            return;
        }

        // Day/night schedule: after dark most folk head home (travelers to the
        // tavern/inn); guards keep patrolling their usual beat.
        let nightTypes = null;
        if (this._isNpcNight() && npc.type !== 'guard') {
            nightTypes = npc.type === 'traveler' ? ['tavern', 'inn', 'guest_house', 'hotel', 'roadhouse'] : ['house'];
        }
        const nightCandidates = nightTypes
            ? (this.buildings || []).filter(b => nightTypes.includes(b.type) && (b.q !== npc.q || b.r !== npc.r))
            : [];

        // Find buildings matching NPC's preferred destinations
        const candidates = nightCandidates.length > 0 ? nightCandidates : this.buildings.filter(b =>
            npc.destinations.includes(b.type) && (b.q !== npc.q || b.r !== npc.r)
        );

        let target = null;
        let targetBuilding = null;
        if (candidates.length > 0) {
            const bldg = candidates[Math.floor(Utils.random() * candidates.length)];
            // Path to a passable tile adjacent to the building (anchor may be impassable)
            const adj = this._findPassableAdjacentTile(bldg.q, bldg.r);
            target = adj;
            targetBuilding = bldg;
        } else {
            // Random passable tile
            let attempts = 0;
            do {
                const rq = Math.floor(Utils.random() * this.width);
                const rr = Math.floor(Utils.random() * this.height);
                if (this.tiles[rr] && this.tiles[rr][rq] && this.tiles[rr][rq].subTerrain.passable) {
                    target = { q: rq, r: rr };
                    break;
                }
                attempts++;
            } while (attempts < 20);
        }

        if (target) {
            const path = this._findPath(npc.q, npc.r, target.q, target.r);
            if (path && path.length > 1) {
                npc.path = path.slice(1); // Remove start position
                npc.pathIndex = 0;
                npc.moveProgress = 0;
                npc.prevQ = npc.q;
                npc.prevR = npc.r;
                npc.state = 'walking';
                npc._targetBuilding = targetBuilding; // remember the building we're headed to
                return;
            }
        }

        // Couldn't find a path, just idle again
        npc.state = 'idle';
        npc.idleTimer = 2 + Utils.random() * 5;
    },

    /** Night hours for NPC schedules (9 PM – 5 AM, inner-map clock). */
    _isNpcNight() {
        const h = (this.timeOfDay == null ? 8 : this.timeOfDay) % 24;
        return h >= 21 || h < 5;
    },

    /**
     * The NPCs on a tile — as drawn: one walking is on the tile it is more than
     * half way into (the renderer slides it along its path), so a click on the
     * figure finds it rather than the tile it set out from.
     */
    getNPCsAt(q, r) {
        return this.npcs.filter(n => {
            const next = (n.state === 'walking' || n.state === 'inside_building') && n.path && n.moveProgress > 0.5 ? n.path[n.pathIndex] : null;
            return next ? next.q === q && next.r === r : n.q === q && n.r === r;
        });
    },
});
