/**
 * CustomObjects — runtime registry for editor-authored sprite objects.
 *
 * DATA CONTRACT
 * ─────────────
 * Two formats are supported:
 *
 * ── FORMAT A: Sheet-organized (legacy spritesheet_editor.html) ──
 *   {
 *     tileW: 32,  tileH: 32,
 *     sheets: {
 *       "<sheetName>": {
 *         path: "assets/lpc/...",
 *         width: <px>, height: <px>,
 *         objects: [
 *           {
 *             id, name, objectType,             // rock|tree|plant|decoration|building|furniture
 *             terrainBindings: [...],            // sub-terrain IDs
 *             spawnWeight: 1,
 *             sx, sy, sw, sh,                   // bounding box in sheet pixels
 *             bounds: { minCol, minRow, maxCol, maxRow },
 *             hasBlockedTiles, hasInteraction,
 *             tiles: [{ col, row, sx, sy, sw, sh, localCol, localRow,
 *                       impassable, interactionPoint }]
 *           }
 *         ]
 *       }
 *     }
 *   }
 *
 * ── FORMAT B: Composed / multi-sheet (from sprite_editor.html) ──
 *   {
 *     composed: true, tileW: 32, tileH: 32,
 *     objects: [
 *       {
 *         id, name, objectType,
 *         terrainBindings: [...],
 *         spawnWeight: 1,
 *         bounds: { minCol, minRow, maxCol, maxRow },
 *         hasBlockedTiles, hasInteraction,
 *         tiles: [{ localCol, localRow, sheetPath, sx, sy, sw, sh }],
 *         meta:  [{ localCol, localRow, impassable, interactionPoint }]
 *       }
 *     ]
 *   }
 *
 * USAGE (in innerMap.js generate()):
 *   // After terrain tiles are assigned, before returning:
 *   if (CustomObjects.isLoaded()) this._scatterCustomObjects(tiles, rng);
 *
 * TILE STORAGE (per InnerMap tile):
 *   tile.customObject = { defId, sheetPath }   — anchor tile (top-left of object footprint)
 *   tile.customObjectPart = { anchorQ, anchorR } — non-anchor footprint tiles
 *
 * RENDERING (in innerMapLayers.js _renderObjectLayer):
 *   If tile.customObject, look up def, draw each tile of the object.
 *   Skip tile.customObjectPart tiles during collection (avoid double-draw).
 */

import { DataLoader } from '../core/dataLoader.js';
import { ShipHulls } from './shipHulls.js';
import { loadSheetInto } from '../core/customSheets.js';
import { TownProps } from './townProps.js';
import { GraveArt } from './graveArt.js';
import { MineYardArt } from './mineYardArt.js';
import { TownWalls } from './townWalls.js';

// id → full definition (includes sheetName, sheetPath, tileW/H merged in)
const _defs       = new Map();
// sheetPath → HTMLImageElement
const _images     = new Map();
// subTerrainId → [def, ...]
const _byTerrain  = new Map();
// buildingTag → [def, ...]
const _byBuildingTag = new Map();
// objects with no terrain bindings (placed on any passable terrain)
const _unbound    = [];

let _loaded = false;
// the gamedata the defs were registered from (loadDefs / loadAll), or null
let _defsFrom = null;

export const CustomObjects = {

    /** Objects and their sheets in hand (the street map can be drawn). */
    isLoaded() { return _loaded; },

    /**
     * The object defs in hand (their sheets or not): enough to lay a town out —
     * a survey of its room (world/innerMap/arrivalCamp.js surveyGrowth), the soak
     * harness, a town's map before its first visit. loadDefs makes them so.
     */
    defsReady() { return _loaded || _defsFrom != null; },

    /** Register the object defs from the loaded gamedata now, without their sheets (synchronous). → defsReady() */
    loadDefs() {
        if (!_loaded && DataLoader._gamedata) CustomObjects.loadAll({ defsOnly: true });
        return CustomObjects.defsReady();
    },

    /** Clear all registered defs and images so loadAll() can rebuild from fresh gamedata. */
    reset() {
        _defs.clear();
        _images.clear();
        _byTerrain.clear();
        _byBuildingTag.clear();
        _unbound.length = 0;
        _loaded = false;
        _defsFrom = null;
    },

    // ── Loading ────────────────────────────────────────────────

    /**
     * Load manifest + all referenced object files.
     * Reads from the flat `objects` array in gamedata, or falls back to
     * legacy `custom_objects` nested format.
     * Returns a Promise that resolves when all images are ready.
     * opts.defsOnly: register the defs and stop (no sheets loaded; loadDefs).
     * The defs are registered once per gamedata; a later call loads the sheets.
     */
    loadAll(opts = {}) {
        // ── shared object registration ──────────────────────────────────
        function registerObj(obj) {
            const fullDef = { ...obj, sheetName: null, sheetPath: null, tileW: 32, tileH: 32 };
            _defs.set(obj.id, fullDef);
            for (const terrainId of (obj.terrainBindings || [])) {
                if (!_byTerrain.has(terrainId)) _byTerrain.set(terrainId, []);
                _byTerrain.get(terrainId).push(fullDef);
            }
            if (!obj.terrainBindings || obj.terrainBindings.length === 0) _unbound.push(fullDef);
            // Index by buildingTags
            for (const tag of (obj.buildingTags || [])) {
                if (!_byBuildingTag.has(tag)) _byBuildingTag.set(tag, []);
                _byBuildingTag.get(tag).push(fullDef);
            }
            // Collect all sheet paths from tiles and objLayers for preloading
            const _queueTile = td => { if (td.sheetPath && !_images.has(td.sheetPath)) _images.set(td.sheetPath, null); };
            const _queueLayers = lyrs => { if (!lyrs) return; for (const ln of ['base','detail','top']) for (const td of (lyrs[ln] || [])) _queueTile(td); };
            for (const td of (obj.tiles || [])) _queueTile(td);
            _queueLayers(obj.objLayers);
            for (const hs of (obj.healthStates || [])) {
                for (const td of (hs.tiles || [])) _queueTile(td);
                _queueLayers(hs.objLayers);
            }
            for (const sarr of Object.values(obj.seasonVariants || {})) {
                for (const td of (sarr || [])) _queueTile(td);
            }
            for (const gs of (obj.growthStates || [])) {
                for (const td of (gs.tiles || [])) _queueTile(td);
                _queueLayers(gs.objLayers);
            }
            for (const rv of (obj.rotationVariants || [])) {
                for (const td of (rv.tiles || [])) _queueTile(td);
                _queueLayers(rv.objLayers);
            }
            for (const cv of (obj.colorVariants || [])) {
                for (const td of (cv.tiles || [])) _queueTile(td);
                _queueLayers(cv.objLayers);
                for (const rv of (cv.rotationVariants || [])) {
                    for (const td of (rv.tiles || [])) _queueTile(td);
                    _queueLayers(rv.objLayers);
                }
                for (const sarr of Object.values(cv.seasonVariants || {})) {
                    for (const td of (sarr || [])) _queueTile(td);
                }
            }
        }

        // ── shared per-file processor (legacy sheet-organized format) ──
        function processData(data) {
            if (!data) return;
            if (data.composed && Array.isArray(data.objects)) {
                for (const obj of data.objects) registerObj(obj);
                return;
            }
            for (const [sheetName, sheetDef] of Object.entries(data.sheets || {})) {
                for (const obj of (sheetDef.objects || [])) {
                    const fullDef = { ...obj, sheetName, sheetPath: sheetDef.path, tileW: data.tileW || 32, tileH: data.tileH || 32 };
                    _defs.set(obj.id, fullDef);
                    for (const terrainId of (obj.terrainBindings || [])) {
                        if (!_byTerrain.has(terrainId)) _byTerrain.set(terrainId, []);
                        _byTerrain.get(terrainId).push(fullDef);
                    }
                    if (!obj.terrainBindings || obj.terrainBindings.length === 0) _unbound.push(fullDef);
                }
                if (!_images.has(sheetDef.path)) _images.set(sheetDef.path, null);
            }
        }

        function loadImages() {
            const imgPromises = [];
            for (const [path] of _images) {
                const p = new Promise(resolve => {
                    const img = new Image();
                    img.onload  = () => { _images.set(path, img); resolve(); };
                    // (a detail sheet repainted in the modern style loads its repaint, else the original: core/customSheets.js)
                    loadSheetInto(img, path, DataLoader._gamedata, () => { console.warn(`Objects: image not found — ${path}`); resolve(); });
                });
                imgPromises.push(p);
            }
            return Promise.all(imgPromises);
        }

        function finalize() {
            _loaded = true;
            console.log(`Objects loaded: ${_defs.size} defs, ` +
                `${_byTerrain.size} terrain bindings, ${_images.size} sheets`);
        }

        if (typeof DataLoader !== 'undefined' && DataLoader._gamedata) {
            const gd = DataLoader._gamedata;
            if (_defsFrom !== gd) {
                // (registered from older gamedata since replaced: those defs go first)
                if (_defsFrom) { _defs.clear(); _byTerrain.clear(); _byBuildingTag.clear(); _unbound.length = 0; }
                _defsFrom = gd;
                // ── New flat format: gamedata.objects = [...]  ────────────
                const arr = DataLoader._gamedata.objects;
                if (Array.isArray(arr)) {
                    for (const obj of arr) registerObj(obj);
                }
                // Town props — wells, stalls, fences, fields (world/townProps.js)
                for (const obj of TownProps.defs()) registerObj(obj);
                // Grave markers, tombs, the crypt, the rail, ossuary and bone mill (world/graveArt.js)
                for (const obj of GraveArt.defs()) registerObj(obj);
                // The yard of a works of yours: headframe, shed, spoil, stone (world/mineYardArt.js)
                for (const obj of MineYardArt.defs()) registerObj(obj);
                // A town's walls: palisade and stone pieces, its towers (world/townWalls.js)
                for (const obj of TownWalls.defs()) registerObj(obj);
                // The LPC ships, as the artist composed them (world/shipHulls.js)
                for (const obj of ShipHulls.defs()) registerObj(obj);

                // ── Apply buildingTag overrides from interior editor ──────
                // taggedObjects is an array of { id, buildingTags } patches
                const taggedObjects = DataLoader._gamedata.taggedObjects;
                if (Array.isArray(taggedObjects)) {
                    for (const patch of taggedObjects) {
                        const def = _defs.get(patch.id);
                        if (def && Array.isArray(patch.buildingTags)) {
                            def.buildingTags = patch.buildingTags;
                            for (const tag of patch.buildingTags) {
                                if (!_byBuildingTag.has(tag)) _byBuildingTag.set(tag, []);
                                if (!_byBuildingTag.get(tag).includes(def)) _byBuildingTag.get(tag).push(def);
                            }
                        }
                    }
                }

                // ── Legacy nested format (custom_objects.manifest/files) ──
                if (!arr && DataLoader._gamedata.custom_objects) {
                    const co = DataLoader._gamedata.custom_objects;
                    const manifest = co.manifest || {};
                    const files = co.files || {};
                    for (const filename of (manifest.files || Object.keys(files))) {
                        processData(files[filename]);
                    }
                }
            }
            if (opts && opts.defsOnly) return Promise.resolve();

            return loadImages().catch(err => {
                console.warn('Objects: image load error —', err);
            }).finally(finalize);
        }

        console.info('Objects: no gamedata available');
        finalize();
        return Promise.resolve();
    },

    // ── Queries ────────────────────────────────────────────────

    getObjectsForTerrain(terrainId) {
        return _byTerrain.get(terrainId) || [];
    },

    /**
     * Weighted-random pick for a given terrain.
     * rngVal should be a uniform [0, 1) value.
     */
    pickObjectForTerrain(terrainId, rngVal) {
        const pool = this.getObjectsForTerrain(terrainId);
        if (!pool.length) return null;

        const total = pool.reduce((s, d) => s + (d.spawnWeight || 1), 0);
        let r = rngVal * total;
        for (const def of pool) {
            r -= (def.spawnWeight || 1);
            if (r <= 0) return def;
        }
        return pool[pool.length - 1];
    },

    getImage(path)  { return _images.get(path) || null; },
    getDef(id)      { return _defs.get(id)     || null; },

    /** Return an iterable of all registered definitions. */
    getAllDefs() { return _defs.values(); },

    /** Return the list of objects with no terrain bindings (universal) */
    getUnboundObjects() { return _unbound; },

    /**
     * Return all objects tagged for a given building type.
     * @param {string} buildingType - e.g. 'tavern'
     * @returns {Object[]} Matching definitions
     */
    getObjectsForType(buildingType) {
        return _byBuildingTag.get(buildingType) || [];
    },

    /** True if there is at least one def available for scattering */
    hasAnyBindings() { return _byTerrain.size > 0 || _unbound.length > 0; },
};
