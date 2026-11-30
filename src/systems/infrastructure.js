// ============================================
// INFRASTRUCTURE — Roads, bridges, irrigation
// ============================================

import { BuildStores } from './buildStores.js';
import { Technology } from './technology.js';
import { Hex } from '../core/hex.js';
import { LandRegions } from '../world/landRegions.js';
import { Quests } from './quests.js';
import { Economy } from '../world/economy.js';
import { KingdomBonuses } from '../world/kingdomState.js';
import { Transport } from '../world/transport.js';
import { LandHistory } from '../world/landHistory.js';
import { Construction } from './construction.js';
import { DataLoader } from '../core/dataLoader.js';
import { PlayerInventory } from '../core/inventory.js';
import { TravelModes } from '../core/travelModes.js';
import { MoneySupply } from '../world/moneySupply.js';
import { Utils } from '../core/utils.js';
import { MountainBarriers } from '../world/mountainBarriers.js';
import { Calamities } from '../world/calamities.js';


/** Player-built works a road search may cross (Infrastructure._roadReach). */
const ROAD_IDS = ['dirt_road', 'stone_road', 'bridge'];
/** The distant years' road floods (hasRoadConnection): world → { day, map: 'q,r' → Set }. */
const _distantReach = new WeakMap();

export const Infrastructure = {
    // ── Infrastructure Types ──
    TYPES: {
        DIRT_ROAD: {
            id: 'dirt_road',
            name: 'Dirt Road',
            icon: '🛤️',
            cost: 30,
            buildTime: 10, // work-days on open level ground (data/infrastructure.json; x terrain, systems/construction.js)
            moveCostOverride: 1, // always costs 1 to traverse
            moveCostReduction: null,
            requiredTech: null, // anyone can clear a dirt path
            requiredTerrain: null, // any passable land
            description: 'A cleared dirt path. Movement cost is always 1.',
            renderColor: '#8B7355',
            renderWidth: 2,
        },
        STONE_ROAD: {
            id: 'stone_road',
            name: 'Stone Road',
            icon: '🛣️',
            cost: 80,
            buildTime: 40,
            moveCostOverride: 1, // always costs 1 to traverse
            moveCostReduction: null,
            requiredTech: 'paved_roads',
            requiredTerrain: null,
            upgradesFrom: 'dirt_road', // can upgrade existing dirt road
            description: 'A paved stone road. Movement cost is always 1.',
            renderColor: '#A0A0A0',
            renderWidth: 3,
        },
        BRIDGE: {
            id: 'bridge',
            name: 'Bridge',
            icon: '🌉',
            cost: 150,
            buildTime: 90,
            moveCostOverride: 1,
            moveCostReduction: null,
            requiredTech: 'bridge_construction',
            requiredTerrain: ['swamp', 'highlands'], // or tiles adjacent to rivers
            allowRiverTiles: true, // can also be placed on tiles with rivers
            description: 'A sturdy bridge. Negates river and swamp penalties (cost = 1).',
            renderColor: '#8B4513',
            renderWidth: 4,
        },
        IRRIGATION_CHANNEL: {
            id: 'irrigation_channel',
            name: 'Irrigation Channel',
            icon: '💧',
            cost: 60,
            buildTime: 25,
            moveCostOverride: null,
            moveCostReduction: null,
            requiredTech: 'irrigation',
            requiredTerrain: ['plains', 'grassland', 'savanna', 'desert', 'hills'],
            description: 'Water channels that boost farm productivity on this hex by 50%.',
            productivityBonus: 0.50,
            renderColor: '#4FC3F7',
            renderWidth: 2,
        },
    },

    // ═══════════════════════════════════════
    //  INFRASTRUCTURE PLACEMENT
    // ═══════════════════════════════════════

    /**
     * Check if player can build infrastructure on a tile
     */
    canBuild(player, infraType, tile, world) {
        const infra = Infrastructure.TYPES[infraType.toUpperCase()];
        if (!infra) return { can: false, reason: 'Unknown infrastructure type' };

        // Check tech requirement
        if (infra.requiredTech && !Technology.isImplemented(player, infra.requiredTech)) {
            const tech = Technology.getTechByID(infra.requiredTech);
            return { can: false, reason: `Requires: ${tech ? tech.name : infra.requiredTech}` };
        }

        // Check gold
        let cost = infra.cost;
        // If upgrading from dirt to stone, reduce cost
        if (infra.upgradesFrom && tile.infrastructure && tile.infrastructure.id === infra.upgradesFrom) {
            cost = Math.floor(cost * 0.6); // 40% discount for upgrade
        }
        // Stone and timber close at hand cut the cost and the time
        const local = world ? Economy.constructionModifiers(world, tile.q, tile.r) : { cost: 1 };
        cost = Math.round(cost * local.cost);
        // A royal road-building programme (an edict of the realm, systems/kingship.js) pays for part of it
        if (world && tile.kingdom && /road|bridge/.test(infra.id) && typeof world.getKingdom === 'function') {
            const roadFx = KingdomBonuses.crownEffect(world.getKingdom(tile.kingdom), 'roadCost');
            if (roadFx) cost = Math.max(1, Math.round(cost * Math.max(0.1, 1 + roadFx)));
        }
        // Work-days: hills, forest and marsh are slower ground (systems/construction.js), stone and timber near at hand faster
        // (an upgrade lays stone on a bed already cleared and graded: a quarter less work)
        const upgrading = !!(infra.upgradesFrom && tile.infrastructure && tile.infrastructure.id === infra.upgradesFrom);
        const rawDays = Construction.infraDays(infra, tile, world);
        const buildDays = upgrading && rawDays > 0 ? Math.max(1, Math.round(rawDays * 0.75)) : rawDays;
        // (the player's own stone and timber on the hex — a build yard, or their store-room in the town —
        // stand in for that much coin: systems/buildStores.js)
        const pb = BuildStores.pricedBuild(player, tile.settlement || tile, cost, infra.id);
        const full = cost;
        cost = pb.cost;
        if (player.gold < cost) {
            return { can: false, reason: `Need ${Utils.formatGold(cost)} gold (have ${Math.floor(player.gold)})` };
        }

        // Check terrain passability
        if (!tile.terrain.passable) {
            return { can: false, reason: 'Cannot build on impassable terrain' };
        }

        // Check terrain requirements
        if (infra.requiredTerrain) {
            let terrainOk = infra.requiredTerrain.includes(tile.terrain.id);
            // Bridge: allow on tiles with rivers too
            if (!terrainOk && infra.allowRiverTiles && (tile.hasRiver || tile.river)) {
                terrainOk = true;
            }
            if (!terrainOk) {
                return { can: false, reason: `Requires ${infra.requiredTerrain.join(' or ')} terrain` };
            }
        }

        // A dam goes across a river (systems/riverDrift.js)
        if (infra.requiresRiver && !tile.hasRiver) {
            return { can: false, reason: 'Must be built across a river' };
        }

        // Docks (jetties) need open water beside them; settlements on the
        // water are ports already
        if (infra.requiresCoast) {
            // ...except a colony founded from a landing party, which has no quay yet (systems/landings.js)
            if (tile.settlement && !(tile.settlement.colony && tile.settlement.colony.landfall)) {
                return { can: false, reason: 'Settlements on the water are already ports' };
            }
            if (!Infrastructure.isCoastal(tile, world)) {
                return { can: false, reason: 'Must be built on land next to open water' };
            }
        }

        // Check if same infrastructure already exists
        if (tile.infrastructure) {
            if (tile.infrastructure.id === infra.id) {
                return { can: false, reason: `Already has a ${infra.name} here` };
            }
            // Allow upgrade
            if (infra.upgradesFrom && tile.infrastructure.id === infra.upgradesFrom) {
                // OK — upgrading
            } else if (!infra.upgradesFrom) {
                // Can replace different types (e.g., road with irrigation or vice versa)
                // For simplicity, one infrastructure per tile
                return { can: false, reason: `Already has ${tile.infrastructure.name}. Remove it first.` };
            }
        }

        // Irrigation channels should only be on farm-suitable land
        if (infra.id === 'irrigation_channel') {
            // OK on required terrain (already checked)
        }

        return { can: true, cost, full, cover: pb.cover, saved: pb.saved, buildDays };
    },

    /**
     * Build infrastructure on a tile
     */
    build(player, infraType, tile, world) {
        const check = Infrastructure.canBuild(player, infraType, tile, world);
        if (!check.can) return { success: false, reason: check.reason };

        const infra = Infrastructure.TYPES[infraType.toUpperCase()];
        const cost = check.cost;

        const fromStore = BuildStores.draw(player, tile.settlement || tile, check.cover);
        player.gold -= cost;
        // The work is done by hands hired from the nearest town: the coin goes to its purse
        const town = Infrastructure._nearestTown(world, tile.q, tile.r);
        if (cost > 0) {
            if (town) Economy.payTown(town, cost);
            else MoneySupply.leak(world, -cost, 'infrastructure');
        }

        const buildDays = check.buildDays != null ? check.buildDays : (infra.buildTime || 0);

        // Place infrastructure on tile
        tile.infrastructure = {
            id: infra.id,
            name: infra.name,
            icon: infra.icon,
            moveCostOverride: infra.moveCostOverride,
            moveCostReduction: infra.moveCostReduction,
            productivityBonus: infra.productivityBonus || 0,
            isDock: !!infra.isDock,
            renderColor: infra.renderColor,
            renderWidth: infra.renderWidth,
            builtDay: world ? world.day : 0,
            underConstruction: buildDays > 0,
            constructionDaysLeft: buildDays,
            constructionDaysTotal: buildDays,
        };

        // Track tile coordinates for construction tick
        tile.infrastructure._tileQ = tile.q;
        tile.infrastructure._tileR = tile.r;

        if (infra.id === 'dirt_road' || infra.id === 'stone_road') Quests.track(player, 'roads_built');
        // Built instantly (no build time): it joins the road network now
        if (!tile.infrastructure.underConstruction) Infrastructure.joinRoadNetwork(world, tile);

        return { success: true, infrastructure: tile.infrastructure, cost, buildDays, fromStore };
    },

    /**
     * Remove infrastructure from a tile (refund 25%)
     */
    /**
     * Plan a line of works (a road, most often) from one hex to another: the
     * route the surveyors would take (A* over passable land, cheapest ground
     * and existing roads first) and what each hex on it needs.
     * → { ok, reason?, infra, path: [{q,r}], segments: [{ q, r, status, cost, days, reason }],
     *     build: [segments to build], cost, days (the longest single segment), skipped }
     * status: 'build' | 'has' (already there or better) | 'town' (a settlement's streets) | 'blocked'
     * Gold is not checked here — commissionRoute does that for the whole line.
     */
    planRoute(player, infraType, world, from, to) {
        const infra = Infrastructure.TYPES[String(infraType || '').toUpperCase()];
        if (!infra) return { ok: false, reason: 'Unknown infrastructure type' };
        if (!world || typeof world.getTile !== 'function' || !from || !to) return { ok: false, reason: 'Nowhere to build' };
        if (from.q === to.q && from.r === to.r) return { ok: false, reason: 'Pick a hex further away' };
        // A survey that ignores the purse: the cost of each hex, as if coin were no object
        const rich = Object.create(player || {});
        Object.defineProperty(rich, 'gold', { value: Number.MAX_SAFE_INTEGER, writable: true });
        const same = (tile) => {
            const cur = tile && tile.infrastructure;
            if (!cur) return false;
            if (cur.id === infra.id) return true;
            // a stone road already stands where a dirt one is asked for
            const better = Object.values(Infrastructure.TYPES).find(t => t.id === cur.id);
            return !!(better && better.upgradesFrom === infra.id);
        };
        const checkCache = new Map();
        const check = (q, r) => {
            const k = `${q},${r}`;
            if (checkCache.has(k)) return checkCache.get(k);
            const tile = world.getTile(q, r);
            let res;
            if (!tile || !tile.terrain || !tile.terrain.passable) res = { status: 'blocked', reason: 'Impassable ground' };
            else if (tile.settlement) res = { status: 'town', reason: `${tile.settlement.name || 'A town'}'s own streets` };
            else if (same(tile)) res = { status: 'has', reason: tile.infrastructure.underConstruction ? 'Already being built' : `${tile.infrastructure.name} already here` };
            else {
                const c = Infrastructure.canBuild(rich, infraType, tile, world);
                res = c.can ? { status: 'build', cost: c.cost, days: c.buildDays || 0 } : { status: 'blocked', reason: c.reason };
            }
            checkCache.set(k, res);
            return res;
        };
        const W = world.width, H = world.height;
        const passable = (q, r) => {
            const t = world.getTile(q, r);
            return !!(t && t.terrain && t.terrain.passable);
        };
        const stepCost = (q, r) => {
            const c = check(q, r);
            if (c.status === 'has' || c.status === 'town') return 0.25;
            if (c.status === 'build') return 1 + (c.days || 0) / 40;
            return 8; // passable but this work can't go here: go round if at all possible
        };
        // (water between: no overland line, and no need for the A* to search the whole landmass to say so)
        const path = LandRegions.connected(world, from, to) ? Hex.findPath(from.q, from.r, to.q, to.r, W, H, passable, stepCost) : null;
        if (!path || path.length < 2) return { ok: false, reason: 'No way overland to there (too far, or water between)' };
        const segments = path.map(h => ({ q: h.q, r: h.r, ...check(h.q, h.r) }));
        const build = segments.filter(s => s.status === 'build');
        const cost = build.reduce((a, s) => a + (s.cost || 0), 0);
        const days = build.reduce((a, s) => Math.max(a, s.days || 0), 0);
        return { ok: true, infra, path, segments, build, cost, days, skipped: segments.length - build.length };
    },

    /**
     * Commission every buildable hex of a planned line at once: each hex is
     * its own work site (hands from the nearest town, its own crews), paid for
     * now. All or nothing on the purse — the whole line or none of it.
     * → { success, built: [{q,r}], cost, reason? }
     */
    commissionRoute(player, infraType, world, plan) {
        if (!plan || !plan.ok) return { success: false, reason: (plan && plan.reason) || 'No route' };
        if (!plan.build.length) return { success: false, reason: 'Nothing to build along that way' };
        // Re-price now (the purse, the ground or a neighbour's work may have changed)
        let total = 0;
        const sites = [];
        const rich = Object.create(player || {});
        Object.defineProperty(rich, 'gold', { value: Number.MAX_SAFE_INTEGER, writable: true });
        for (const s of plan.build) {
            const tile = world.getTile(s.q, s.r);
            const c = tile && Infrastructure.canBuild(rich, infraType, tile, world);
            if (c && c.can) { total += c.cost; sites.push(tile); }
        }
        if (!sites.length) return { success: false, reason: 'Nothing left to build along that way' };
        if ((player.gold || 0) < total) return { success: false, reason: `The whole line costs ${Utils.formatGold(total)} gold (you have ${Math.floor(player.gold || 0)})` };
        const built = [];
        let paid = 0;
        for (const tile of sites) {
            const r = Infrastructure.build(player, infraType, tile, world);
            if (!r.success) continue;
            paid += r.cost;
            built.push({ q: tile.q, r: tile.r, days: r.buildDays });
            if (r.buildDays > 0) {
                if (!Array.isArray(player.infrastructureUnderConstruction)) player.infrastructureUnderConstruction = [];
                if (!player.infrastructureUnderConstruction.some(x => x.q === tile.q && x.r === tile.r)) player.infrastructureUnderConstruction.push({ q: tile.q, r: tile.r });
            }
        }
        return { success: built.length > 0, built, cost: paid, days: built.reduce((a, b) => Math.max(a, b.days || 0), 0) };
    },

    demolish(player, tile, world = null) {
        if (!tile.infrastructure) return { success: false, reason: 'No infrastructure here' };

        const infra = Infrastructure.TYPES[tile.infrastructure.id.toUpperCase()] ||
            Object.values(Infrastructure.TYPES).find(t => t.id === tile.infrastructure.id);
        let refund = infra ? Math.floor(infra.cost * 0.25) : 0;
        // The salvage is sold in the nearest town: its buyers pay what they can
        if (world && refund > 0) {
            const town = Infrastructure._nearestTown(world, tile.q, tile.r);
            refund = town ? Utils.cents(Economy.drawTown(town, refund)) : 0;
        }

        player.gold += refund;
        const name = tile.infrastructure.name;
        tile.infrastructure = null;
        if (world) Infrastructure.leaveRoadNetwork(world, tile);

        return { success: true, refund, name };
    },

    // ── Built roads join the world's road network ──
    // A finished dirt/stone road becomes a real road hex (tile.hasRoad +
    // roadLinks), exactly like the generated ones: the map draws it with the
    // same road/bridge sprites, and the transport network (segments, trade
    // friction, caravans) re-derives to include it. tile.builtRoad marks the
    // hexes the player made, so demolishing takes back only those, and a load
    // (the world regenerates from the seed) can lay them again.

    /** Is this a finished player road that should be part of the network? */
    isFinishedRoad(tile) {
        const infra = tile && tile.infrastructure;
        return !!(infra && !infra.underConstruction && (infra.id === 'dirt_road' || infra.id === 'stone_road'));
    },

    /** Make a finished built road a real road hex, linked to the roads and towns beside it. */
    joinRoadNetwork(world, tile, rederive = true) {
        if (!world || !tile || !Infrastructure.isFinishedRoad(tile)) return false;
        if (!tile.hasRoad) tile.builtRoad = true;
        tile.hasRoad = true;
        if (!Number.isInteger(tile.roadLinks)) tile.roadLinks = 0;
        const ns = Hex.neighbors(tile.q, tile.r);
        for (let i = 0; i < 6; i++) {
            if (ns[i].r < 0 || ns[i].r >= world.height) continue;
            const n = world.getTile(Hex.wrapQ(ns[i].q, world.width), ns[i].r);
            if (!n || !(n.hasRoad || n.settlement)) continue;
            tile.roadLinks |= 1 << i;
            if (n.hasRoad) n.roadLinks = (Number.isInteger(n.roadLinks) ? n.roadLinks : 0) | (1 << ((i + 3) % 6));
        }
        if (rederive) Transport.derive(world);
        return true;
    },

    /** Take a demolished built road back out of the network (generated roads stay). */
    leaveRoadNetwork(world, tile) {
        if (!world || !tile || !tile.builtRoad) return;
        delete tile.builtRoad;
        tile.hasRoad = false;
        tile.roadLinks = 0;
        for (const k of ['roadSeg', 'roadMove', 'roadExtra', 'roadBand', 'roadTier', 'roadCross', 'roadCrossMove', 'tollGate']) delete tile[k];
        const ns = Hex.neighbors(tile.q, tile.r);
        for (let i = 0; i < 6; i++) {
            if (ns[i].r < 0 || ns[i].r >= world.height) continue;
            const n = world.getTile(Hex.wrapQ(ns[i].q, world.width), ns[i].r);
            if (n && Number.isInteger(n.roadLinks)) n.roadLinks &= ~(1 << ((i + 3) % 6));
        }
        Transport.derive(world);
    },

    /** A road's construction is done: it opens and joins the network. */
    finishConstruction(world, tile) {
        if (!tile || !tile.infrastructure) return;
        tile.infrastructure.underConstruction = false;
        tile.infrastructure.constructionDaysLeft = 0;
        Infrastructure.joinRoadNetwork(world, tile);
    },

    /** After a load: lay the player's finished roads into the regenerated world again. */
    restoreRoads(world) {
        if (!world || !Array.isArray(world.tiles)) return;
        // No re-derive here: the caller restores the transport state next,
        // which drops the memoised network so it derives with these roads.
        for (const row of world.tiles) {
            for (const t of row) if (Infrastructure.isFinishedRoad(t)) Infrastructure.joinRoadNetwork(world, t, false);
        }
    },

    /** Water terrains a jetty can reach out into. */
    COAST_WATER: ['ocean', 'deep_ocean', 'coast', 'lake', 'sea'],

    /** Is this land tile next to open water? */
    isCoastal(tile, world) {
        if (!tile || !world || !world.getTile) return false;
        return Hex.neighbors(tile.q, tile.r).some(n => {
            const t = world.getTile(n.q, n.r);
            return !!(t && t.terrain && Infrastructure.COAST_WATER.includes(t.terrain.id));
        });
    },

    /** Does this tile have a finished dock (a jetty) ships can berth at? */
    hasDock(tile) {
        const infra = tile && tile.infrastructure;
        return !!(infra && !infra.underConstruction && (infra.isDock || infra.id === 'jetty'));
    },

    // ═══════════════════════════════════════
    //  MOVEMENT COST CALCULATION
    // ═══════════════════════════════════════

    /**
     * Get effective movement cost for a tile, considering infrastructure
     */
    getEffectiveMoveCost(tile) {
        if (!tile || !tile.terrain.passable) return Infinity;

        let baseCost = tile.terrain.moveCost;

        if (tile.infrastructure && !tile.infrastructure.underConstruction) {
            // Stone road / bridge: override to fixed cost
            if (tile.infrastructure.moveCostOverride !== null && tile.infrastructure.moveCostOverride !== undefined) {
                return tile.infrastructure.moveCostOverride;
            }
            // Dirt road: reduce cost
            if (tile.infrastructure.moveCostReduction) {
                baseCost = Math.max(1, Math.ceil(baseCost * tile.infrastructure.moveCostReduction));
            }
        } else if (tile.hasRoad) {
            // World-generated roads (connecting settlements): ×0.5 by default; a
            // track, a highway, a rutted or ruined road, spring mud and a pass in
            // snow come from the road's state (world/transport.js bakes them)
            const m = tile.roadMove > 0 ? tile.roadMove : 0.5;
            baseCost = Math.max(1, Math.ceil(baseCost * m - 1e-9)) + (tile.roadExtra > 0 ? tile.roadExtra : 0);
        }

        return baseCost;
    },

    /** Extra stamina the player pays to ford a river tile with no crossing. */
    RIVER_CROSSING_PENALTY: 2,

    /**
     * Does a finished road or bridge on this tile already carry travellers
     * over its river? World-generated roads are drawn with a bridge where
     * they meet a river, so they count too. Irrigation channels don't.
     */
    hasRiverCrossing(tile) {
        const infra = tile.infrastructure;
        if (infra && !infra.underConstruction) {
            // Roads and bridges are the infrastructure that touches movement
            const isRoute = (infra.moveCostOverride !== null && infra.moveCostOverride !== undefined) ||
                !!infra.moveCostReduction;
            if (isRoute) return true;
        }
        // ...unless its bridge is down (a ford or a ferry: world/transport.js)
        return !!tile.hasRoad && tile.roadCross !== 'ford' && tile.roadCross !== 'ferry';
    },

    /**
     * Extra movement the player pays to enter a river tile: +2 by default,
     * 0 where a road/bridge spans it, reduced by riverCrossReduction techs
     * (Bridge Construction halves it to +1). Always an integer.
     */
    getRiverPenalty(tile, player) {
        if (!tile || !tile.hasRiver || !tile.terrain || !tile.terrain.passable) return 0;
        if (Infrastructure.hasRiverCrossing(tile)) return 0;
        const factor = Infrastructure.riverCrossFactor(player);
        // A road's ford or ferry is easier than wading where there is no road
        const base = tile.hasRoad && Number.isFinite(tile.roadCrossMove) ? tile.roadCrossMove : Infrastructure.RIVER_CROSSING_PENALTY;
        return Math.round(base * factor);
    },

    /**
     * What the player's river crossings cost of the full (1: all of it):
     * Bridge Construction (riverCrossReduction techs), plus a Grand Bridge's
     * wardens (systems/patronage.js → player.patronage.fx). Also scales a big
     * river's crossing (world/rivers.js, player/core/movement.js).
     */
    riverCrossFactor(player) {
        const pfx = player && player.patronage && player.patronage.fx;
        const reduction = player ? Technology.getEffectTotal(player, 'riverCrossReduction')
            + (pfx && Number.isFinite(pfx.riverCross) ? pfx.riverCross : 0) : 0;
        return Math.max(0, 1 - Math.min(1, reduction));
    },

    /**
     * Movement cost for the player specifically: the shared terrain/infra cost
     * plus the river-fording penalty. Kept separate from getEffectiveMoveCost
     * so world units and NPCs are unaffected.
     */
    getPlayerMoveCost(tile, player) {
        const base = Infrastructure.getEffectiveMoveCost(tile);
        if (base === Infinity) return base;
        return base + Infrastructure.getRiverPenalty(tile, player);
    },

    /** data/travel.json (with defaults when the data isn't loaded). */
    travelConfig() {
        const T = (DataLoader._gamedata && DataLoader._gamedata.travel) || {};
        const obj = (v) => (v && typeof v === 'object' ? v : {});
        return {
            hexDays: obj(T.hexDays),
            floorDays: obj(T.floorDays),
            roads: obj(T.roads),
            roadTerrain: obj(T.roadTerrain),
            roadExtraDays: Number.isFinite(T.roadExtraDays) ? T.roadExtraDays : 0.25,
            riverFordDays: Number.isFinite(T.riverFordDays) ? T.riverFordDays : 0.25,
            speed: obj(T.speed),
            crossingNames: obj(T.crossingNames),
        };
    },

    /**
     * The road the player would travel on this hex, in days per hex (before
     * rough ground, extras and speed), or null when there is none: a finished
     * road or bridge the player built, else the world's road by its tier and
     * repair (a ruined one is no road).
     */
    _roadDays(tile, C) {
        const R = C.roads;
        const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
        const inf = tile.infrastructure;
        if (inf && !inf.underConstruction) {
            if (inf.id === 'stone_road') return num(R.stone, 0.25);
            if (inf.id === 'bridge') return num(R.bridge, num(R.stone, 0.25));
            if (inf.id === 'dirt_road') return num(R.dirt, 0.5);
        }
        if (!tile.hasRoad) return null;
        const m = tile.roadMove > 0 ? tile.roadMove : 0.5;
        if (m >= 1) return null; // ruined: no better than open country
        let tierMove = 0.5, days = num(R.defaultWorldRoad, 0.5);
        if (tile.roadTier) {
            const T = Transport.tier(tile.roadTier);
            if (T && T.move > 0) tierMove = T.move;
            days = num(R[tile.roadTier], days);
        }
        // Rutted: slower by the same factor its move multiplier is
        return days * Math.max(1, m / tierMove);
    },

    /**
     * Days it takes the player to cross this hex on foot (data/travel.json):
     * the terrain's days, or a road's; a river with no crossing adds a little;
     * the player's travel speed (player._travelSpeed, bonuses, capped) shaves
     * a little off, but never below the terrain's floor off the road; in
     * winter, off the road, the heights cost more (`day`, the player's
     * _travelDay by default: world/mountainBarriers.js winterMult — the peaks
     * snowbound in deep winter, a pass only slower). Infinity when impassable.
     */
    /** A route search under way: { player, speed } — the load's pace worked out once for it (withLoadSpeed). */
    _loadScope: null,

    /**
     * Run fn() with `player`'s load pace (PlayerInventory.loadSpeed) worked out
     * once, not for every hex a route search weighs. → fn's result.
     */
    withLoadSpeed(player, fn) {
        if (!player || !player.inventory) return fn();
        const prev = Infrastructure._loadScope;
        // (and the way they travel: on foot, riding, by cart — core/travelModes.js)
        const mode = Infrastructure._modeParts(player, TravelModes.effective(player));
        Infrastructure._loadScope = { player, speed: PlayerInventory.loadSpeed(player), mode };
        try {
            return fn();
        } finally {
            Infrastructure._loadScope = prev;
        }
    },

    /**
     * The way the player travels, as getPlayerHexDays wants it: { eff, walk,
     * ride (a horse under them or in the shafts: the stable horse's own +movement
     * is in the mode's figures, not the day's speed), extra (tired horse x a
     * laden cart) }. A route search works it out once (withLoadSpeed).
     */
    _modeParts(player, eff) {
        const walk = !eff || eff.key === 'walk' || !eff.cfg;
        if (walk) return { eff, walk: true, ride: false, extra: 1 };
        return {
            eff, walk: false, ride: !!eff.cfg.horse,
            extra: TravelModes.tiredFactor(player, eff) * TravelModes.cartLoadFactor(player, eff),
        };
    },

    /** The way the player travels now (the route search's, else worked out: _modeParts). */
    playerMode(player) {
        if (!player) return { eff: null, walk: true, ride: false, extra: 1 };
        const sc = Infrastructure._loadScope;
        if (sc && sc.player === player && sc.mode) return sc.mode;
        return Infrastructure._modeParts(player, TravelModes.effectiveCached(player));
    },

    /** Can the player's way of travel (a cart) go onto this tile at all? Off the road a cart has no way through mountains or marsh. */
    modeBlocks(tile, player) {
        if (!player || !tile || !tile.terrain) return false;
        const M = Infrastructure.playerMode(player);
        if (M.walk) return false;
        if (Infrastructure._roadDays(tile, Infrastructure.travelConfig()) != null) return false;
        return TravelModes.factor(M.eff.key, tile.terrain.id, false) === null;
    },

    getPlayerHexDays(tile, player, day = player && Number.isFinite(player._travelDay) ? player._travelDay : null) {
        if (!tile || !tile.terrain || !tile.terrain.passable) return Infinity;
        const C = Infrastructure.travelConfig();
        const id = tile.terrain.id;
        const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
        // On foot, riding or by cart (core/travelModes.js): walking is the figures as they stand
        const M = player ? Infrastructure.playerMode(player) : null;
        const moded = !!M && !M.walk;
        let speed = player && Number.isFinite(player._travelSpeed) && player._travelSpeed > 0 ? player._travelSpeed : 1;
        // (riding or in the shafts, the horse's pace is the mode's: the day's speed without the stable horse's bonus)
        if (moded && M.ride && Number.isFinite(player._travelSpeedRide) && player._travelSpeedRide > 0) speed = player._travelSpeedRide;
        // Overburdened: a load past what back, horse and cart carry slows every hex (core/inventory.js;
        // a route search works it out once: withLoadSpeed)
        if (player && player.inventory) {
            const sc = Infrastructure._loadScope;
            speed *= sc && sc.player === player ? sc.speed : PlayerInventory.loadSpeedCached(player);
        }
        const road = Infrastructure._roadDays(tile, C);
        let days;
        if (road != null) {
            days = road * num(C.roadTerrain[id], 1) / speed;
            if (moded) days *= TravelModes.factor(M.eff.key, id, true) * M.extra;
            if (!tile.infrastructure && tile.roadExtra > 0) days += tile.roadExtra * C.roadExtraDays;
        } else {
            days = num(C.hexDays[id], num(C.hexDays.default, 0.75)) / speed;
            const floor = C.floorDays[id];
            if (Number.isFinite(floor) && floor > 0) days = Math.max(days, floor);
            // A pass goes at a trodden way's pace; winter on the heights: the peaks
            // snowbound, a pass only slower (world/mountainBarriers.js)
            days = MountainBarriers.passDays(tile, days) * MountainBarriers.winterMult(tile, day);
            // An old road (world/landHistory.js, terrainGen 17): a little quicker than open ground
            if (tile._oldRoad) days *= LandHistory.travelFactor();
            // The way of travel: a horse quick on the open, a cart slow off the road, no way at all for it through mountains
            if (moded) {
                const f = TravelModes.factor(M.eff.key, id, false);
                if (f === null) return Infinity;
                days *= f * M.extra;
            }
        }
        // Fording: the stamina penalty's share of a full wade (a road's ford or ferry is half, a bridge none;
        // a cart's wheels in the river take longer)
        const pen = Infrastructure.getRiverPenalty(tile, player);
        if (pen > 0) days += C.riverFordDays * pen / Infrastructure.RIVER_CROSSING_PENALTY * (moded ? TravelModes.fordFactor(M.eff) : 1);
        // Floods, bridges swept away, blizzards, smoke (world/calamities.js)
        return days / Calamities.tileFactor(tile, day);
    },

    /** Open land's days per hex (data/travel.json hexDays.default): the crow-flies fallback. */
    openDays() {
        const d = Infrastructure.travelConfig().hexDays.default;
        return Number.isFinite(d) && d > 0 ? d : 0.75;
    },

    /**
     * Days on foot from (q, r) to every passable hex within `maxDays`, the
     * quickest way (getPlayerHexDays, so roads, fords and rough ground count;
     * `player` for their speed and fording, or null for an ordinary walker).
     * Stops early once `target` ({ q, r }) is settled. → Map 'q,r' → days.
     */
    travelDaysFrom(world, q, r, maxDays = 12, player = null, target = null) {
        return Infrastructure.withLoadSpeed(player, () => Infrastructure._travelDaysFrom(world, q, r, maxDays, player, target));
    },

    _travelDaysFrom(world, q, r, maxDays, player, target) {
        const out = new Map();
        if (!world || typeof world.getTile !== 'function' || !Number.isFinite(q) || !Number.isFinite(r)) return out;
        const W = world.width || 0;
        const H = world.height || 0;
        const day = Number.isFinite(world.day) ? world.day : null; // (winter on the heights)
        const wrap = (x) => (W ? ((x % W) + W) % W : x);
        const startKey = `${wrap(q)},${r}`;
        const tKey = target ? `${wrap(target.q)},${target.r}` : null;
        const best = new Map([[startKey, 0]]);
        // A small binary heap of [days, q, r]
        const heap = [[0, wrap(q), r]];
        const push = (n) => {
            heap.push(n);
            let i = heap.length - 1;
            while (i > 0) {
                const p = (i - 1) >> 1;
                if (heap[p][0] <= heap[i][0]) break;
                [heap[p], heap[i]] = [heap[i], heap[p]];
                i = p;
            }
        };
        const pop = () => {
            const top = heap[0];
            const last = heap.pop();
            if (heap.length) {
                heap[0] = last;
                let i = 0;
                for (;;) {
                    const a = 2 * i + 1, b = a + 1;
                    let m = i;
                    if (a < heap.length && heap[a][0] < heap[m][0]) m = a;
                    if (b < heap.length && heap[b][0] < heap[m][0]) m = b;
                    if (m === i) break;
                    [heap[m], heap[i]] = [heap[i], heap[m]];
                    i = m;
                }
            }
            return top;
        };
        while (heap.length) {
            const [d, cq, cr] = pop();
            const key = `${cq},${cr}`;
            if (d > best.get(key) + 1e-9 || out.has(key)) continue;
            out.set(key, d);
            if (key === tKey) break;
            for (const n of Hex.neighbors(cq, cr)) {
                if (H && (n.r < 0 || n.r >= H)) continue;
                const nq = wrap(n.q);
                const nk = `${nq},${n.r}`;
                if (out.has(nk)) continue;
                const t = world.getTile(nq, n.r);
                if (!t) continue;
                const step = Infrastructure.getPlayerHexDays(t, player, day);
                if (!Number.isFinite(step)) continue;
                const nd = d + step;
                if (nd > maxDays + 1e-9) continue;
                if (!best.has(nk) || nd < best.get(nk) - 1e-9) {
                    best.set(nk, nd);
                    push([nd, nq, n.r]);
                }
            }
        }
        return out;
    },

    /**
     * Days on foot from `a` to `b` ({ q, r }) the quickest way, or null when
     * there is no way by land within `maxDays` (or no world map to walk).
     */
    routeDays(world, a, b, player = null, maxDays = 60) {
        if (!a || !b) return null;
        const m = Infrastructure.travelDaysFrom(world, a.q, a.r, maxDays, player, b);
        const W = world && world.width;
        const d = m.get(`${W ? ((b.q % W) + W) % W : b.q},${b.r}`);
        return Number.isFinite(d) ? d : null;
    },

    /** A crossing time for the eye: '¾ day', '1 day', '1½ days', '0.6 day'. */
    formatDays(days) {
        if (!Number.isFinite(days)) return '—';
        const whole = Math.floor(days + 1e-6);
        const frac = days - whole;
        const F = [[0, ''], [0.25, '¼'], [0.5, '½'], [0.75, '¾']];
        const hit = F.find(([f]) => Math.abs(frac - f) < 0.02) || (Math.abs(frac - 1) < 0.02 ? [1, ''] : null);
        if (hit) {
            const w = whole + (hit[0] === 1 ? 1 : 0);
            const text = `${w > 0 ? w : ''}${hit[1]}` || '0';
            return `${text} ${w + (hit[0] === 1 ? 0 : hit[0]) > 1 ? 'days' : 'day'}`;
        }
        const r = Math.round(days * 10) / 10;
        return `${r} ${r > 1 ? 'days' : 'day'}`;
    },

    /** What a long crossing of this terrain is called ('the mountains'). */
    crossingName(terrain) {
        const id = terrain && terrain.id;
        const n = id && Infrastructure.travelConfig().crossingNames[id];
        if (n) return n;
        return terrain && terrain.name ? `the ${String(terrain.name).toLowerCase()}` : 'the wilds';
    },

    /**
     * Get farm productivity bonus from irrigation on this tile
     */
    getIrrigationBonus(tile) {
        if (!tile.infrastructure || tile.infrastructure.underConstruction) return 0;
        return tile.infrastructure.productivityBonus || 0;
    },

    // ═══════════════════════════════════════
    //  ROAD NETWORK HELPERS
    // ═══════════════════════════════════════

    /**
     * Check if two hexes are connected by a road network
     */
    hasRoadConnection(world, startQ, startR, endQ, endR) {
        // While a day is simulated the road network can't change: flood it
        // once per start (e.g. a capital with many colonies) and look the
        // end up in what the search would have reached
        if (typeof world.isSimulatingDay === 'function' && world.isSimulatingDay()
            && Number.isInteger(startQ) && Number.isInteger(startR) && Number.isInteger(endQ) && Number.isInteger(endR)) {
            // (the distant years, player/afterlife.js: the floods are kept for realmEvery days —
            // nobody is building roads while the world turns without you, or hardly)
            const D = world._distant;
            const every = D ? Math.floor(Number(D.realmEvery) || 0) : 0;
            if (every > 1) {
                let c = _distantReach.get(world);
                if (!c || !(world.day >= c.day && world.day - c.day < every)) _distantReach.set(world, c = { day: world.day, map: new Map() });
                const sk = `${startQ},${startR}`;
                let reach = c.map.get(sk);
                if (!reach) c.map.set(sk, reach = Infrastructure._roadReach(world, startQ, startR));
                return reach.has(`${endQ},${endR}`);
            }
            return world.dayMemo('roadReach', startQ, startR, () => Infrastructure._roadReach(world, startQ, startR))
                .has(`${endQ},${endR}`);
        }
        // BFS only through road/bridge tiles (both world-generated and player-built)
        const visited = new Set();
        const queue = [{ q: startQ, r: startR }];
        visited.add(`${startQ},${startR}`);

        const startTile = world.getTile(startQ, startR);
        if (!startTile || (!startTile.infrastructure && !startTile.hasRoad)) return false;
        // Don't count under-construction infrastructure as usable roads
        if (startTile.infrastructure && startTile.infrastructure.underConstruction) {
            if (!startTile.hasRoad) return false;
        }

        while (queue.length > 0) {
            const current = queue.shift();
            if (current.q === endQ && current.r === endR) return true;

            const neighbors = Hex.neighbors(current.q, current.r);
            for (const n of neighbors) {
                const wq = Hex.wrapQ(n.q, world.width);
                const wr = n.r;
                if (wr < 0 || wr >= world.height) continue;

                const key = `${wq},${wr}`;
                if (visited.has(key)) continue;

                const nTile = world.getTile(wq, wr);
                if (!nTile) continue;

                // Accept world-generated roads
                if (nTile.hasRoad) {
                    visited.add(key);
                    queue.push({ q: wq, r: wr });
                    continue;
                }

                // Accept player-built road/bridge infrastructure (skip under construction)
                if (!nTile.infrastructure || nTile.infrastructure.underConstruction) continue;
                const isRoad = ['dirt_road', 'stone_road', 'bridge'].includes(nTile.infrastructure.id);
                if (!isRoad) continue;

                visited.add(key);
                queue.push({ q: wq, r: wr });
            }
        }
        return false;
    },

    /**
     * Every hex hasRoadConnection's search from (startQ, startR) would visit
     * if it never stopped early, as "q,r" keys (the start as given, the rest
     * wrapped). Empty when the start is not on a usable road.
     */
    _roadReach(world, startQ, startR) {
        const reached = new Set();
        const startTile = world.getTile(startQ, startR);
        if (!startTile || (!startTile.infrastructure && !startTile.hasRoad)) return reached;
        if (startTile.infrastructure && startTile.infrastructure.underConstruction && !startTile.hasRoad) return reached;
        // The flood over a numeric visited grid (the same hexes, in the same order, as the
        // keyed search below — which stays for a start given off the grid, e.g. unwrapped)
        const W = world.width, H = world.height;
        if (Number.isInteger(W) && Number.isInteger(H) && W > 0 && H > 0 && Number.isInteger(startQ) && Number.isInteger(startR)
            && startQ >= 0 && startQ < W && startR >= 0 && startR < H && Array.isArray(world.tiles)) {
            const seen = new Uint8Array(W * H);
            seen[startR * W + startQ] = 1;
            const qs = [startQ], rs = [startR];
            for (let head = 0; head < qs.length; head++) {
                const cq = qs[head], cr = rs[head];
                reached.add(`${cq},${cr}`);
                for (const n of Hex.neighbors(cq, cr)) {
                    const wr = n.r;
                    if (wr < 0 || wr >= H) continue;
                    const wq = Hex.wrapQ(n.q, W);
                    const i = wr * W + wq;
                    if (seen[i]) continue;
                    const nTile = world.getTile(wq, wr);
                    if (!nTile) continue;
                    if (!nTile.hasRoad) {
                        if (!nTile.infrastructure || nTile.infrastructure.underConstruction) continue;
                        if (!ROAD_IDS.includes(nTile.infrastructure.id)) continue;
                    }
                    seen[i] = 1;
                    qs.push(wq);
                    rs.push(wr);
                }
            }
            return reached;
        }

        const visited = new Set([`${startQ},${startR}`]);
        const queue = [{ q: startQ, r: startR }];
        for (let head = 0; head < queue.length; head++) {
            const current = queue[head];
            reached.add(`${current.q},${current.r}`);
            for (const n of Hex.neighbors(current.q, current.r)) {
                const wq = Hex.wrapQ(n.q, world.width);
                const wr = n.r;
                if (wr < 0 || wr >= world.height) continue;
                const key = `${wq},${wr}`;
                if (visited.has(key)) continue;
                const nTile = world.getTile(wq, wr);
                if (!nTile) continue;
                if (!nTile.hasRoad) {
                    if (!nTile.infrastructure || nTile.infrastructure.underConstruction) continue;
                    if (!['dirt_road', 'stone_road', 'bridge'].includes(nTile.infrastructure.id)) continue;
                }
                visited.add(key);
                queue.push({ q: wq, r: wr });
            }
        }
        return reached;
    },

    /**
     * Count total road tiles the player has built
     */
    countInfrastructure(world) {
        const counts = { dirt_road: 0, stone_road: 0, bridge: 0, irrigation_channel: 0, jetty: 0 };
        for (let r = 0; r < world.height; r++) {
            for (let q = 0; q < world.width; q++) {
                const tile = world.tiles[r][q];
                if (tile.infrastructure && counts.hasOwnProperty(tile.infrastructure.id)) {
                    counts[tile.infrastructure.id]++;
                }
            }
        }
        return counts;
    },

    /**
     * Get available infrastructure types a player can build at a given tile
     */
    /** The settlement nearest a hex (its labourers build the works), or null. */
    _nearestTown(world, q, r) {
        if (!world || typeof world.getTile !== 'function') return null;
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews()
            : typeof world.getAllSettlements === 'function' ? world.getAllSettlements() : [];
        let best = null, bd = Infinity;
        for (const v of views || []) {
            if (!v || !Number.isFinite(v.q) || !Number.isFinite(v.r)) continue;
            const d = Hex.distance(q, r, v.q, v.r);
            if (d < bd) { bd = d; best = v; }
        }
        const t = best ? world.getTile(best.q, best.r) : null;
        return (t && t.settlement) || null;
    },

    getAvailableTypes(player, tile, world) {
        const available = [];
        for (const [key, infra] of Object.entries(Infrastructure.TYPES)) {
            const check = Infrastructure.canBuild(player, key, tile, world);
            if (check.can) {
                available.push({ ...infra, actualCost: check.cost, actualDays: check.buildDays });
            }
        }
        return available;
    },
};
