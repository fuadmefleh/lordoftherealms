// Cartography — creation members (split from the original monolith).
import { Cartography } from './_ref.js';
import { Utils, Hex, KingdomAtlas } from './_imports.js';
import { Names } from '../../core/names.js';
import { LostHoards } from '../../world/lostHoards.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

Object.assign(Cartography, {
    // ── Configuration ──────────────────────────
    /** Cost to create a basic regional map */
    MAP_CREATION_COST: 30,

    /** Cost to create a detailed survey map */
    SURVEY_COST: 80,

    /** Base gold value of a map for trading */
    BASE_MAP_VALUE: 25,

    /** Base price to buy a map at a settlement */
    BUY_MAP_PRICE: 60,

    /** Skill gain per map created */
    SKILL_GAIN_CREATE: 0.15,

    /** Skill gain per tile charted */
    SKILL_GAIN_CHART: 0.002,

    /** Max deliberate errors that can be injected */
    MAX_DELIBERATE_ERRORS: 8,

    /** Chance per day a kingdom generates a propaganda map */
    PROPAGANDA_CHANCE: 0.005,

    /** Map quality tiers */
    QUALITY: {
        crude:      { label: 'Crude',      icon: '📜', accuracy: 0.40, minSkill: 0, value: 15 },
        basic:      { label: 'Basic',      icon: '🗺️', accuracy: 0.60, minSkill: 2, value: 30 },
        detailed:   { label: 'Detailed',   icon: '📐', accuracy: 0.80, minSkill: 4, value: 60 },
        masterwork: { label: 'Masterwork', icon: '🏆', accuracy: 0.95, minSkill: 7, value: 120 },
    },

    /** Map types */
    MAP_TYPES: {
        regional: {
            id: 'regional',
            name: 'Regional Map',
            icon: '🗺️',
            description: 'Shows terrain and settlements in a region',
            radius: 15,
            cost: 30,
        },
        survey: {
            id: 'survey',
            name: 'Survey Map',
            icon: '📐',
            description: 'Detailed survey showing resources and terrain',
            radius: 10,
            cost: 80,
        },
        kingdom: {
            id: 'kingdom',
            name: 'Kingdom Map',
            icon: '👑',
            description: 'Reveals all territory of a kingdom',
            radius: 0,  // Uses kingdom territory tiles, not radius
            cost: 120,
        },
        propaganda: {
            id: 'propaganda',
            name: 'Propaganda Map',
            icon: '📣',
            description: 'Shows exaggerated borders — may be inaccurate',
            radius: 25,
            cost: 0,
        },
        ancient: {
            id: 'ancient',
            name: 'Ancient Map',
            icon: '📜',
            description: 'Fragment of an old map revealing forgotten places',
            radius: 15,
            cost: 0,
        },
        stolen: {
            id: 'stolen',
            name: 'Stolen Map',
            icon: '🗡️',
            description: 'Acquired through dubious means',
            radius: 18,
            cost: 0,
        },
        treasure: {
            id: 'treasure',
            name: 'Treasure Map',
            icon: '💎',
            description: 'Marks the location of buried valuables',
            radius: 3,
            cost: 0,
        },
        continent: {
            id: 'continent',
            name: 'Continent Map',
            icon: '🌍',
            description: 'Reveals an entire continent — extremely rare',
            radius: 0,  // Uses regionId, not radius
            cost: 5000,
        },
    },

    // ── Initialization ─────────────────────────
    /**
     * Initialize cartography for world — seed ancient maps into POIs and taverns
     */
    initialize(world) {
        // Scatter some ancient map fragments in ruins/caves
        const pois = [];
        for (let r = 0; r < world.height; r++) {
            for (let q = 0; q < world.width; q++) {
                const tile = world.tiles[r][q];
                if (tile.improvement && (tile.improvement.type === 'ruins' || tile.improvement.type === 'cave')) {
                    pois.push({ q, r, tile });
                }
            }
        }

        // 20-40% of ruins/caves get an ancient map
        const mapCount = Math.max(2, Math.floor(pois.length * Utils.randFloat(0.20, 0.40)));
        const shuffled = Utils.shuffle ? Utils.shuffle([...pois]) : pois.sort(() => Utils.random() - 0.5);

        for (let i = 0; i < Math.min(mapCount, shuffled.length); i++) {
            const poi = shuffled[i];
            if (!poi.tile.improvement.loot) poi.tile.improvement.loot = [];
            const ancientMap = Cartography.generateAncientMap(world, poi.q, poi.r);
            poi.tile.improvement.loot.push(ancientMap);
        }

        // Give kingdoms initial cartographic knowledge
        for (const kingdom of world.kingdoms) {
            if (!kingdom.isAlive) continue;
            kingdom.cartography = null;
            KingdomAtlas.ensure(kingdom); // royal archive (world/kingdomAtlas.js)
        }
        // The old world's hoards and loose coin, counted once from the land (world/lostHoards.js)
        LostHoards.oldWorld(world);
    },

    // ── Map Generation ─────────────────────────
    /**
     * Determine map quality based on player skill
     */
    getQualityForSkill(skill) {
        if (skill >= 7) return 'masterwork';
        if (skill >= 4) return 'detailed';
        if (skill >= 2) return 'basic';
        return 'crude';
    },

    // Player maps are charted tile by tile and drawn up from the draft (charting.js)

    /**
     * Generate a propaganda map (shows false borders for a kingdom)
     */
    generatePropagandaMap(kingdom, world) {
        if (!kingdom || !kingdom.capital) return null;

        const map = {
            id: `prop_${Utils.nextId()}_${Utils.randInt(0, 9999)}`,
            type: 'propaganda',
            name: `Official Map of ${Names.realm(kingdom.name)}`,
            icon: '📣',
            quality: 'detailed',
            accuracy: 0.4,
            kingdomId: kingdom.id,
            centerQ: kingdom.capital.q,
            centerR: kingdom.capital.r,
            radius: Cartography.MAP_TYPES.propaganda.radius,
            createdDay: world.day,
            createdBy: `${kingdom.ruler}'s Court Cartographer`,
            value: 40,
            tiles: Cartography._chartPropagandaTiles(kingdom, world),
            deliberateErrors: Cartography._generateBorderLies(kingdom, world),
            isPropaganda: true,
            isStolen: false,
            isAncient: false,
            propagandaKingdom: kingdom.id,
            notes: `Official map commissioned by ${kingdom.ruler}. Some borders may be... aspirational.`,
        };

        return map;
    },

    /**
     * Generate an ancient map (reveals forgotten sites)
     */
    generateAncientMap(world, fromQ, fromR) {
        // Pick a random distant location
        const targetQ = Utils.randInt(0, world.width - 1);
        const targetR = Utils.randInt(5, world.height - 6);
        const radius = Cartography.MAP_TYPES.ancient.radius;

        // Find interesting things near that location
        const sites = [];
        const hexes = Hex.hexesInRange(targetQ, targetR, radius);
        for (const h of hexes) {
            const tile = world.getTile(h.q, h.r);
            if (!tile) continue;
            if (tile.improvement) sites.push({ q: h.q, r: h.r, type: tile.improvement.type, name: tile.improvement.name });
            if (tile.resource) sites.push({ q: h.q, r: h.r, type: 'resource', name: tile.resource });
            if (tile.holySite) sites.push({ q: h.q, r: h.r, type: 'holy_site', name: tile.holySite.name });
        }

        const map = {
            id: `ancient_${Utils.nextId()}_${Utils.randInt(0, 9999)}`,
            type: 'ancient',
            name: `Ancient Map Fragment — ${Cartography._getRegionName(targetQ, targetR, world)}`,
            icon: '📜',
            quality: 'crude',
            accuracy: 0.5 + Utils.random() * 0.3,
            centerQ: targetQ,
            centerR: targetR,
            radius: radius,
            createdDay: 0,
            createdBy: 'Unknown',
            value: 50 + sites.length * 15,
            tiles: Cartography._chartTiles(targetQ, targetR, radius, world, 0.5),
            sites: sites,
            deliberateErrors: [],
            isPropaganda: false,
            isStolen: false,
            isAncient: true,
            notes: `A weathered parchment showing lands long forgotten. ${sites.length > 0 ? `Marks ${sites.length} notable location${sites.length > 1 ? 's' : ''}.` : 'The markings are faded.'}`,
        };

        return map;
    },

    /**
     * The old world's hoards are finite: as many as its long past laid down (one
     * for every `hoardLand` open hexes of land, data/cartography.json →
     * treasureDigs.hoardLand — counted once, world/lostHoards.js oldWorld), each a
     * pirate hoard, a bandit stash, a noble's cache or a tomb (systems/treasureDigs.js
     * origins), laid when the first map of it turns up. → { max, laid (the old
     * world's laid so far), open: [{ tile, q, r }] (every cache on the map not yet
     * dug, the old world's or from a loss in play) } or null (a world without a
     * tile grid to count: no limit)
     */
    _hoards(world) {
        const rows = world && Array.isArray(world.tiles) ? world.tiles : null;
        if (!rows) return null;
        let laid = 0;
        const open = [];
        for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            if (!Array.isArray(row)) continue;
            for (let q = 0; q < row.length; q++) {
                const t = row[q];
                if (!t || !t.buried) continue;
                if (!t.buried.from || t.buried.from === 'old') laid++;
                if (!t.buried.discovered) open.push({ tile: t, q: Number.isFinite(t.q) ? t.q : q, r: Number.isFinite(t.r) ? t.r : r });
            }
        }
        return { max: Math.max(1, _num(LostHoards.oldWorld(world).max)), laid, open };
    },

    /**
     * A treasure map points to something real that was lost (world/lostHoards.js):
     * first the losses of the world in play — what the earth took of goods left in
     * the wilds, what a sacked town's people hid outside its walls, the caches and
     * grave goods of the dead long forgotten — and only with none of those a hoard
     * of the old world's finite seeding (laid once each); with all of those laid, a
     * copy of an old map to a cache not yet dug; with every one dug, none (null).
     */
    generateTreasureMap(world) {
        let targetQ, targetR, targetTile;
        const real = LostHoards.mapTargets(world);
        const hoards = Cartography._hoards(world);
        if (real.length) {
            const pick = Utils.randPick(real);
            targetTile = LostHoards.lay(world, pick);
            targetQ = pick.q; targetR = pick.r;
            if (!targetTile) return null;
        } else if (hoards && hoards.laid >= hoards.max) {
            // Every hoard the land holds is laid: this map is another copy of an old
            // one, to a cache not yet dug — or, all dug, there is none to draw
            if (!hoards.open.length) return null;
            const h = Utils.randPick(hoards.open);
            targetTile = h.tile; targetQ = h.q; targetR = h.r;
        } else {
            // Pick a random passable tile (not one whose cache was dug out already)
            for (let attempt = 0; attempt < 50; attempt++) {
                targetQ = Utils.randInt(0, world.width - 1);
                targetR = Utils.randInt(5, world.height - 6);
                targetTile = world.getTile(targetQ, targetR);
                if (targetTile && targetTile.terrain.passable && !targetTile.settlement && !(targetTile.buried && targetTile.buried.discovered)) break;
            }
        }
        if (!targetTile || !targetTile.terrain.passable || (targetTile.buried && targetTile.buried.discovered)) return null;

        // An old world's hoard (the coin of it is booked as found treasure when dug,
        // MoneySupply 'treasure'; its goods are this hoard's, laid once when it is dug)
        if (!targetTile.buried) {
            targetTile.buried = {
                gold: Utils.randInt(100, 500),
                items: [],
                discovered: false,
                from: 'old',
            };
            // Sometimes include a bonus item
            if (Utils.random() < 0.3) {
                targetTile.buried.items.push('ancient_relic');
            }
        }

        const map = {
            id: `treasure_${Utils.nextId()}_${Utils.randInt(0, 9999)}`,
            type: 'treasure',
            name: 'Treasure Map',
            icon: '💎',
            quality: 'basic',
            accuracy: 0.7 + Utils.random() * 0.2,
            centerQ: targetQ,
            centerR: targetR,
            radius: 3,
            createdDay: 0,
            createdBy: 'Unknown',
            value: 80,
            treasureQ: targetQ,
            treasureR: targetR,
            tiles: [],
            deliberateErrors: [],
            isPropaganda: false,
            isStolen: false,
            isAncient: false,
            notes: `"X marks the spot" — hints at treasure near ${Cartography._getRegionName(targetQ, targetR, world)}.`,
        };

        return map;
    },

    // ── Deliberate Errors ──────────────────────
    /**
     * Add deliberate errors to a map (for security / deception)
     */
    addDeliberateErrors(map, count, world) {
        const errors = [];
        const hexes = Hex.hexesInRange(map.centerQ, map.centerR, map.radius);

        for (let i = 0; i < count && i < Cartography.MAX_DELIBERATE_ERRORS; i++) {
            const hex = Utils.randPick(hexes);
            if (!hex) continue;
            const tile = world.getTile(hex.q, hex.r);
            if (!tile) continue;

            const errorTypes = ['terrain', 'settlement', 'path'];
            const errorType = Utils.randPick(errorTypes);

            let error;
            switch (errorType) {
                case 'terrain':
                    error = { q: hex.q, r: hex.r, type: 'terrain', false_terrain: Utils.randPick(['forest', 'mountains', 'swamp', 'desert']), real_terrain: tile.terrain.id };
                    break;
                case 'settlement':
                    error = { q: hex.q, r: hex.r, type: 'settlement', false_settlement: Utils.randPick(['Phantom Town', 'Lost Village', 'Ghost Keep']), has_real_settlement: !!tile.settlement };
                    break;
                case 'path':
                    error = { q: hex.q, r: hex.r, type: 'path', false_road: true, has_real_road: !!(tile.infrastructure) };
                    break;
            }

            if (error) errors.push(error);
        }

        map.deliberateErrors = errors;
        map.accuracy = Math.max(0.2, map.accuracy - (count * 0.05));
        map.notes = (map.notes ? map.notes + ' ' : '') + `[${count} deliberate alteration${count > 1 ? 's' : ''} applied]`;
        return map;
    },

    /**
     * Generate false border claims for propaganda maps
     */
    _generateBorderLies(kingdom, world) {
        const lies = [];
        if (!kingdom.territory || kingdom.territory.length === 0) return lies;

        // Claim neighboring non-owned tiles as territory
        const borderTiles = new Set();
        for (const t of kingdom.territory) {
            const neighbors = Hex.neighbors(t.q, t.r);
            for (const n of neighbors) {
                const tile = world.getTile(n.q, n.r);
                if (tile && tile.terrain.passable && tile.kingdom !== kingdom.id) {
                    borderTiles.add(`${n.q},${n.r}`);
                }
            }
        }

        // Claim 30-60% of border tiles
        const borderArr = [...borderTiles];
        const claimCount = Math.floor(borderArr.length * Utils.randFloat(0.3, 0.6));
        for (let i = 0; i < claimCount; i++) {
            const key = Utils.randPick(borderArr);
            if (key) {
                const [q, r] = key.split(',').map(Number);
                lies.push({ q, r, type: 'false_border', claimedKingdom: kingdom.id });
            }
        }

        return lies;
    },
});
