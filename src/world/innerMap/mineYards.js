// ============================================
// InnerMap — the yard of a works of yours
// ============================================
// A hex that holds a mine or quarry of the player's (systems/mineworks.js; the
// hinterland site's `mw`) shows it on its street map: a timber headframe over
// the shaft (or a quarry's cut face with stacked blocks of its stone), a spoil
// heap, an ore cart, a timber stack and a miners' shed, with a pump house when
// pumps are in, a vent stack a shaft, the adit's mouth, a bloomery smelter, and
// after a cave-in the rubble. The yard is a plan (data/mineYard.json `plans`)
// laid on a clear patch of open ground in a ring about where you come in,
// hash-placed (no rng drawn), and visible only while the works is yours: lifted
// and laid again on every entry, so a map kept in the cache follows the works
// (a pump put in, a works closed). Its miners stand at the work and swing their
// picks while the crew is hired and the hour is day; ui/innerMapMineYard.js
// draws the House's flag and the smoke over it.

import { InnerMap } from './_ref.js';
import { CustomObjects } from './_imports.js';
import { Hinterland } from '../hinterland.js';
import { Mineworks } from '../../systems/mineworks.js';
import { MineYardArt } from '../mineYardArt.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function _hash(...parts) {
    let h = 0x811c9dc5;
    for (const p of parts) {
        const s = String(p);
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        h ^= 0x9e3779b9;
        h = Math.imul(h, 2246822519) >>> 0;
    }
    return h >>> 0 || 1;
}

const _wetOrWater = t => !!(t && (t._wet || t._sea));
const _taken = t => !t || !!(t.building || t.customBuilding || t.customBuildingPart || t.customObject || t.customObjectPart
    || t.isRoad || t._lot || t._plaza || t._grave || t._pier || t._deck || t._propSite || t._cragTop !== undefined
    || t._adit || t._shaft || t._caveMouthOf || t._tilled || t._dug
    || (t.subTerrain && t.subTerrain.id === 'cliff'));
const _open = t => !!t && !_taken(t) && !_wetOrWater(t) && !!(t.subTerrain && t.subTerrain.passable !== false);

/** The anchor of a scatter prop (a tree, a rock, a bush) a yard may clear away, or null. */
function _clearAnchor(map, t) {
    if (!t || (!t.customObject && !t.customObjectPart)) return null;
    let aq = t.q, ar = t.r, co = t.customObject;
    if (!co) {
        const p = t.customObjectPart;
        const at = map.getTile(p.anchorQ, p.anchorR);
        if (!at || !at.customObject) return null;
        aq = p.anchorQ; ar = p.anchorR; co = at.customObject;
    }
    const def = CustomObjects.getDef(co.defId);
    return def && !def.mineYard && !def.graveMarker && !co.handBuilt && ['tree', 'rock', 'plant', 'stump'].includes(def.objectType) ? { q: aq, r: ar } : null;
}

Object.assign(InnerMap, {
    mineYardConfig() { return MineYardArt.config(); },

    /** The player's live works on this hex: [{ mine, site }]. */
    _worksHere(world) {
        const wt = this.currentWorldTile;
        if (!wt || !world) return [];
        const out = [];
        for (const mine of Mineworks.mine(world, true)) {
            const site = Hinterland.site(world, mine.site);
            if (site && site.q === wt.q && site.r === wt.r) out.push({ mine, site });
        }
        return out;
    },

    /** The plan's props for a works, ids resolved to their stone, conditions weighed. */
    _yardPlan(mine) {
        const C = this.mineYardConfig();
        const kd = (Mineworks.config().kinds || {})[mine.kind] || {};
        const quarry = !!kd.open;
        const stone = mine.stone || 'limestone';
        const cond = {
            adit: !!mine.adit, pumps: _num(mine.pumps) > 0, vents: _num(mine.vents) >= 1, vents2: _num(mine.vents) >= 2,
            smelter: !!mine.smelter, trapped: !!mine.trapped, rich: _num(mine.ledger && mine.ledger.dug) > 30,
        };
        const list = [];
        for (const it of (C.plans || {})[quarry ? 'quarry' : 'mine'] || []) {
            if (it.when && !cond[it.when]) continue;
            let id = it.id;
            if (id === 'face' || id === 'blocks') id = `${id}_${MineYardArt.art(`${id}_${stone}`) ? stone : 'limestone'}`;
            const art = MineYardArt.art(id);
            if (!art) continue;
            list.push({ id, defId: MineYardArt.defId(id), col: it.at[0], row: it.at[1], tw: art.tilesW, th: art.tilesH });
        }
        return { list, quarry, stone };
    },

    /** Take the yard off the map (its props, its footing). */
    _liftMineYard() {
        const Y = this._mineYard;
        this._mineYard = null;
        if (!Y || !Y.tiles) return;
        // (on the map it was laid on, which may not be the one in hand now)
        const get = (q, r) => (Y.tiles[r] && Y.tiles[r][q]) || null;
        for (const o of Y.objs) {
            const a = get(o.q, o.r);
            if (a && a.customObject && a.customObject.defId === o.defId) a.customObject = null;
            for (const c of o.cells) {
                const t = get(c.q, c.r);
                if (!t) continue;
                if (t.customObjectPart && t.customObjectPart.anchorQ === o.q && t.customObjectPart.anchorR === o.r) t.customObjectPart = null;
                if (t._yardPass !== undefined && t.subTerrain) { t.subTerrain.passable = t._yardPass; delete t._yardPass; }
            }
        }
    },

    /** Lay the yard of the player's works on this hex (on every entry; see the head). */
    _layMineYard(world) {
        this._liftMineYard();
        if (!this.tiles || this._insideBuilding || !(CustomObjects.loadDefs && CustomObjects.loadDefs())) return 0;
        const works = this._worksHere(world);
        if (!works.length) return 0;
        const C = this.mineYardConfig();
        const Y = C.yard || {};
        const W = _num(Y.w, 17), H = _num(Y.h, 9);
        const wt = this.currentWorldTile;
        const mw = this.width, mh = this.height;
        const cx = Math.floor(mw / 2), cy = Math.floor(mh / 2);
        const { mine } = works[0];
        const plan = this._yardPlan(mine);
        if (!plan.list.length) return 0;
        // (footprint cells of the plan, relative to the yard's origin)
        const cells = [];
        for (const p of plan.list) {
            const def = CustomObjects.getDef(p.defId);
            if (!def) continue;
            for (const m of def.meta) cells.push({ c: p.col + m.localCol, r: p.row + m.localRow });
        }
        const minR = Math.min(...cells.map(x => x.r)), maxR = Math.max(...cells.map(x => x.r));
        // (every origin in reach scored: ground that is open costs nothing, a scatter prop to clear a little,
        // anything else rules it out; the cheapest wins, the nearer to where you come in the better, a hash breaks ties)
        const place = () => {
            const maxD = _num(Y.maxDist, 26) * 1.7, minD = _num(Y.minDist, 7);
            const cost = (q, r) => {
                const t = this.getTile(q, r);
                if (_open(t)) return 0;
                if (t && !t.building && !t.customBuilding && !t.customBuildingPart && !t.isRoad && !_wetOrWater(t) && !t._tilled && !t._dug
                    && t.subTerrain && t.subTerrain.passable !== false && _clearAnchor(this, t)) return 1;
                return -1;
            };
            let best = null, bestScore = Infinity;
            for (let or = Math.max(4, 4 - minR); or + maxR <= mh - 5; or++) {
                for (let oq = 4; oq + W <= mw - 4; oq++) {
                    const dx = oq + W / 2 - cx, dy = or + H / 2 - cy;
                    const d = Math.hypot(dx, dy);
                    if (d < minD || d > maxD) continue;
                    let c = 0, ok = true;
                    for (const x of cells) {
                        const k = cost(oq + x.c, or + x.r);
                        if (k < 0) { ok = false; break; }
                        c += k;
                    }
                    if (!ok) continue;
                    const score = c * 3 + d * 0.4 + (_hash('yard', wt.q, wt.r, mine.id, oq, or) % 100) / 50;
                    if (score < bestScore) { bestScore = score; best = { oq, or }; }
                }
            }
            return best;
        };
        const at = place();
        if (!at) return 0;
        const Z = { tiles: this.tiles, mineId: mine.id, mineRef: mine, oq: at.oq, or: at.or, objs: [], items: [], stone: plan.stone, quarry: plan.quarry, flag: null };
        for (const p of plan.list) {
            const q = at.oq + p.col, r = at.or + p.row;
            const def = CustomObjects.getDef(p.defId);
            const cellsOf = def.meta.map(m => ({ q: q + m.localCol, r: r + m.localRow, impassable: m.impassable }));
            // (what stood there — a tree, a rock — goes)
            for (const c of cellsOf) {
                const an = _clearAnchor(this, this.getTile(c.q, c.r));
                if (an) this._removeCustomObject(an.q, an.r, { spawn: false });
            }
            if (cellsOf.some(c => !_open(this.getTile(c.q, c.r)))) continue;
            const a = this.getTile(q, r);
            a.customObject = { defId: p.defId, sheetPath: null, currentHealthPct: 100, planted: true, mineYard: true };
            for (const c of cellsOf) {
                const t = this.getTile(c.q, c.r);
                if (t !== a) t.customObjectPart = { anchorQ: q, anchorR: r };
                if (c.impassable && t.subTerrain) { t._yardPass = t.subTerrain.passable; t.subTerrain.passable = false; }
            }
            Z.objs.push({ defId: p.defId, q, r, cells: cellsOf });
            Z.items.push({ id: p.id, q, r, tw: p.tw, th: p.th });
        }
        const fl = C.flag || {};
        if (fl.at) Z.flag = { q: at.oq + fl.at[0], r: at.or + fl.at[1] };
        this._mineYard = Z;
        return 1;
    },

    /** Put the miners at the work (after the map's people are spawned). */
    _staffMineYard(world) {
        const Z = this._mineYard;
        if (!Z || Z.tiles !== this.tiles || !world) return;
        const mine = Mineworks.get(world, Z.mineId);
        if (!mine || mine.st === 'closed' || mine.st === 'lost') return;
        Z.mineRef = mine;
        const M = this.mineYardConfig().miners || {};
        const crew = Array.isArray(mine.crew) ? mine.crew.length : 0;
        const n = Math.min(_num(M.max, 6), Math.ceil(crew * 0.6));
        if (!n) return;
        const spots = Z.quarry ? [[5, 5], [6, 5], [7, 5], [8, 5], [4, 5], [9, 5]] : [[4, 6], [6, 6], [7, 6], [3, 6], [2, 6], [1, 6]];
        const presets = M.presets || ['male_docker_1'];
        let id = this.npcs.reduce((m, x) => Math.max(m, _num(x.id, 0)), 0) + 1;
        let placed = 0;
        for (const sp of spots) {
            if (placed >= n) break;
            const q = Z.oq + sp[0], r = Z.or + sp[1];
            const t = this.getTile(q, r);
            if (!t || !t.subTerrain || t.subTerrain.passable === false || t.customObject || t.customObjectPart) continue;
            const h = _hash('miner', mine.id, placed);
            const names = this.NPC_FIRST_NAMES;
            this.npcs.push({
                id: id++, type: 'villager', name: names[h % names.length], icon: '⛏️', speed: 0.3,
                preset: presets[h % presets.length], facing: 0, q, r, targetQ: q, targetR: r, path: null, pathIndex: 0, moveProgress: 0,
                prevQ: q, prevR: r, idleTimer: 1e9, state: 'idle', currentBuilding: null, destinations: [], visitsLeft: -1, departing: false,
                shopInventory: null, _mineWorker: mine.id,
                activity: { type: 'mining', anim: 'slash', tool: M.tool || 'pickaxe', quiet: true },
                _swing: { tool: M.tool || 'pickaxe', interval: _num(M.swing, 1.15), t: (h % 100) / 100 * _num(M.swing, 1.15), sound: null },
            });
            placed++;
        }
    },

    /** Each frame (from updateNPCs): the miners' picks swing by day, and rest by night or under a fall. */
    _updateMineYard(dt) {
        const Z = this._mineYard;
        if (!Z || Z.tiles !== this.tiles) return;
        const M = this.mineYardConfig().miners || {};
        const h = _num(this.timeOfDay, 12);
        const day = h >= _num(M.dayFrom, 6) && h < _num(M.dayTo, 19);
        const rest = !day || !!(Z.mineRef && Z.mineRef.trapped);
        for (const n of this.npcs) {
            if (!n._mineWorker || !n.activity) continue;
            n.activity.anim = rest ? 'idle' : 'slash';
            if (!rest && n._swing && n.state === 'idle') n._swing.t = (n._swing.t + dt) % (n._swing.interval || 1);
        }
    },
});
