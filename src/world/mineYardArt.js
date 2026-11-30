// ============================================
// MINE YARD ART — the props of a works' yard as editor-object defs
// ============================================
// The sprites (assets/lpc/new/mineyard/<id>.png, 128 px a tile, each fitted
// into its tiles box: scripts/make_mineyard.py; data/mineYard.json `art`) cut
// into the tiles of their box exactly as world/graveArt.js does, in the shape
// CustomObjects draws and blocks movement with. CustomObjects.loadAll
// registers MineYardArt.defs(). Pure: no randomness, no import-time effects.

import { DataLoader } from '../core/dataLoader.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Props that stand in the way over their whole footprint; the rest only on their ground row (their upper part is walked behind). */
const SOLID = /^(face_|blocks_|rubble|ore_cart|timber_props|spoil_heap|vent_stack)/;

export const MineYardArt = {
    config() { return (DataLoader.get && DataLoader.get('mineYard')) || (DataLoader._gamedata && DataLoader._gamedata.mineYard) || {}; },

    defId(id) { return `mineyard_${id}`; },

    isYardDef(defId) { return /^mineyard_/.test(String(defId || '')); },

    art(id) {
        const a = (MineYardArt.config().art || {})[id];
        return a && _num(a.w) > 0 && _num(a.h) > 0 ? a : null;
    },

    def(id) {
        const a = MineYardArt.art(id);
        if (!a) return null;
        const P = 128;
        const tw = Math.round(a.tilesW), th = Math.round(a.tilesH);
        const dir = MineYardArt.config().artDir || 'assets/lpc/new/mineyard';
        const solid = SOLID.test(id);
        const tiles = [], meta = [];
        for (let r = 0; r < th; r++) {
            for (let c = 0; c < tw; c++) {
                const lr = r - (th - 1);
                tiles.push({ localCol: c, localRow: lr, sheetPath: `${dir}/${id}.png`, sx: c * P, sy: r * P, sw: P, sh: P });
                meta.push({ localCol: c, localRow: lr, impassable: solid || lr === 0, interactionPoint: false });
            }
        }
        return {
            id: MineYardArt.defId(id), name: id.replace(/_/g, ' '), objectType: 'decoration', terrainBindings: [], spawnWeight: 0,
            townProp: true, mineYard: id, tags: ['mineyard', id],
            bounds: { minCol: 0, minRow: -(th - 1), maxCol: tw - 1, maxRow: 0 },
            hasBlockedTiles: true, hasInteraction: false, tiles, meta,
        };
    },

    defs() {
        const out = [];
        for (const id of Object.keys(MineYardArt.config().art || {})) {
            const d = MineYardArt.def(id);
            if (d) out.push(d);
        }
        return out;
    },
};
