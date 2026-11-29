// ============================================
// MINIMAP — Minimap rendering
// ============================================

import { InnerMap } from '../world/innerMap.js';
import { InnerMapRenderer } from './innerMapRenderer.js';
import { buildingGlyph, drawGlyph, furnitureGlyph } from './icons.js';

/** Inner-map minimap zoom levels in pixels per tile (0 = fit the whole map). */
const INNER_ZOOM_LEVELS = [0, 2, 3, 4, 6];
const INNER_ZOOM_DEFAULT = 2;
const INNER_REFRESH_MS = 100;
const INNER_TERRAIN_REBAKE_MS = 2000;
const FILTER_KEY = 'lotr_minimapFilters';

/** What the minimap can show or hide, by view. Buildings are grouped by type. */
const INNER_FILTERS = [
    { id: 'trade', label: 'Shops & trade' },
    { id: 'lodging', label: 'Inns & taverns' },
    { id: 'faith', label: 'Temples' },
    { id: 'civic', label: 'Hall & watch' },
    { id: 'work', label: 'Work & crafts' },
    { id: 'homes', label: 'Homes' },
    { id: 'people', label: 'People' },
];
const WORLD_FILTERS = [
    { id: 'towns', label: 'Towns' },
    { id: 'realms', label: 'Kingdom colours' },
];
const BUILDING_GROUP = {
    marketplace: 'trade', trading_post: 'trade', warehouse: 'trade', bank: 'trade', mint: 'trade', bakery: 'trade',
    apothecary: 'trade', post_house: 'trade',
    tavern: 'lodging', inn: 'lodging', guest_house: 'lodging', hotel: 'lodging', roadhouse: 'lodging', brewery: 'lodging', bathhouse: 'lodging',
    church: 'faith', temple: 'faith', chapel: 'faith',
    town_hall: 'civic', barracks: 'civic', guard_tower: 'civic', jail: 'civic', library: 'civic', guildhall: 'civic', manor: 'civic', castle: 'civic',
    house: 'homes',
};

/** Which filter group an inner-map building belongs to. */
export function minimapBuildingGroup(bldg) {
    const type = String((bldg && bldg.type) || '').replace(/^player_/, '');
    return BUILDING_GROUP[type] || 'work';
}

/** A building's name for the hover label. */
function _buildingLabel(bldg) {
    const type = String(bldg.type || '').replace(/^player_/, '').replace(/_/g, ' ');
    const kind = type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Building';
    // A proper name ("The Gilded Tankard") with its kind; a bare generic one ("House") gives way to the type
    if (bldg.name && /\s/.test(bldg.name.trim()) && bldg.name.toLowerCase() !== type.toLowerCase()) return `${bldg.name} (${kind})`;
    return kind;
}

export class Minimap {
    constructor(game) {
        this.game = game;
        this.canvas = document.getElementById('minimapCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.needsRedraw = true;

        // Drawing happens in logical units (w × h, width fixed at 220); the
        // backing store follows the canvas's on-screen size × device pixels so
        // the map stays sharp and unstretched at any interface scale.
        this.w = 220;
        this.h = 130;
        this._backing = '';
        this._syncResolution();

        // Click on minimap to navigate
        // (left looks; on the street map only a right click walks you there)
        this.canvas.addEventListener('click', (e) => this.handleClick(e, 'left'));
        this.canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.handleClick(e, 'right'); });

        // Hover: what's under the pointer (a building, a person, a town)
        this._markers = [];
        this.canvas.addEventListener('mousemove', (e) => this._hover(e));
        this.canvas.addEventListener('mouseleave', () => this._hideTip());

        // What to show (kept per viewer)
        this.filters = {};
        try {
            const saved = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}');
            if (saved && typeof saved === 'object') this.filters = saved;
        } catch (e) { this.filters = {}; }
        const btn = document.getElementById('minimapFilterBtn');
        if (btn) btn.addEventListener('click', (e) => { e.stopPropagation(); this.toggleFilters(); });
    }

    /** Is this layer shown? (Everything is, until turned off.) */
    shows(id) {
        return this.filters[id] !== false;
    }

    setFilter(id, on) {
        this.filters[id] = !!on;
        try { localStorage.setItem(FILTER_KEY, JSON.stringify(this.filters)); } catch (e) { /* private window */ }
        this.needsRedraw = true;
        this._innerLastDraw = 0;
    }

    /** Open or close the "show on map" list for the current view. */
    toggleFilters() {
        const container = document.getElementById('minimapContainer');
        if (!container) return;
        let pop = document.getElementById('minimapFilters');
        if (pop) { pop.remove(); return; }
        const inner = this.game.innerMapMode && InnerMap.active;
        const list = inner ? INNER_FILTERS : WORLD_FILTERS;
        pop = document.createElement('div');
        pop.id = 'minimapFilters';
        pop.className = 'minimap-filters';
        pop.innerHTML = `<div class="minimap-filters-title">Show on map</div>${list.map(f => `
            <label class="minimap-filter"><input type="checkbox" data-filter="${f.id}" ${this.shows(f.id) ? 'checked' : ''}> ${f.label}</label>`).join('')}`;
        pop.addEventListener('change', (e) => {
            const id = e.target && e.target.dataset && e.target.dataset.filter;
            if (id) this.setFilter(id, e.target.checked);
        });
        pop.addEventListener('click', (e) => e.stopPropagation());
        container.appendChild(pop);
        const close = () => { pop.remove(); document.removeEventListener('click', close); };
        setTimeout(() => document.addEventListener('click', close), 0);
    }

    /** Pointer position in the minimap's drawing units. */
    _pointer(e) {
        const rect = this.canvas.getBoundingClientRect();
        return {
            mx: (e.clientX - rect.left) * (this.w / rect.width),
            my: (e.clientY - rect.top) * (this.h / rect.height),
        };
    }

    _hover(e) {
        const { mx, my } = this._pointer(e);
        let best = null;
        for (const m of this._markers) {
            const d = Math.hypot(m.x - mx, m.y - my);
            if (d <= m.r && (!best || d < best.d)) best = { m, d };
        }
        if (!best) { this._hideTip(); this.canvas.style.cursor = ''; return; }
        this.canvas.style.cursor = 'help';
        this._showTip(best.m.label, best.m.x, best.m.y);
    }

    _showTip(text, x, y) {
        const container = document.getElementById('minimapContainer');
        if (!container) return;
        let tip = document.getElementById('minimapTip');
        if (!tip) {
            tip = document.createElement('div');
            tip.id = 'minimapTip';
            tip.className = 'minimap-tip';
            container.appendChild(tip);
        }
        if (tip.textContent !== text) tip.textContent = text;
        // Drawing units to the container's own (zoomed) CSS pixels
        const sx = this.canvas.clientWidth / this.w;
        const sy = this.canvas.clientHeight / this.h;
        tip.style.left = `${this.canvas.offsetLeft + x * sx}px`;
        tip.style.top = `${this.canvas.offsetTop + y * sy}px`;
        tip.style.display = 'block';
    }

    _hideTip() {
        const tip = document.getElementById('minimapTip');
        if (tip) tip.style.display = 'none';
    }

    /**
     * Force a redraw on next frame
     */
    invalidate() {
        this.needsRedraw = true;
    }

    /** Match the backing store to the canvas's displayed size. */
    _syncResolution() {
        // (looked at four times a second, not every frame: reading the box forces the page's
        // layout when the HUD has changed, a stall on the frame's main thread)
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (this._backing && this._syncAt != null && now - this._syncAt < 250) return;
        this._syncAt = now;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) {
            if (!this._backing) {
                this.canvas.width = this.w;
                this.canvas.height = this.h;
                this._backing = 'fallback';
            }
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        const pxW = Math.round(rect.width * dpr);
        const pxH = Math.round(rect.height * dpr);
        const key = `${pxW}x${pxH}`;
        if (key === this._backing) return;
        this._backing = key;
        this.h = Math.round(this.w * rect.height / rect.width);
        this.canvas.width = pxW;
        this.canvas.height = pxH;
        this.ctx.setTransform(pxW / this.w, 0, 0, pxH / this.h, 0, 0);
        this.needsRedraw = true;
        this._innerLastDraw = 0;
    }

    /**
     * Where the world sits on the minimap: tiles keep the hex grid's aspect
     * (a row is 0.75 of a column, as in getHexPixelPos) and the map is centred.
     * @returns {{tileW: number, tileH: number, ox: number, oy: number}}
     */
    _worldView(world) {
        const tileW = Math.min(this.w / world.width, this.h / (world.height * 0.75));
        const tileH = tileW * 0.75;
        return {
            tileW,
            tileH,
            ox: (this.w - tileW * world.width) / 2,
            oy: (this.h - tileH * world.height) / 2,
        };
    }

    /**
     * Render minimap
     */
    render() {
        this._syncResolution();
        const inner = this.game.innerMapMode && InnerMap.active;
        const label = document.getElementById('minimapLabel');
        if (label) {
            const text = inner ? this._innerLabel() : 'World Map';
            if (label.textContent !== text) label.textContent = text;
        }

        if (inner) {
            this.renderInnerMap();
            return;
        }
        this._innerLastDraw = 0;

        if (!this.needsRedraw && !this.game.player.isMoving) return;
        // The map itself (terrain, realms, fog, towns) is drawn into a canvas of its own when
        // something asks for a redraw (a step taken, a day ended: invalidate); the frames between,
        // while the player walks, copy it and draw the marker and the view's frame over it
        // (it used to be drawn tile by tile every frame of a journey)
        const rebuild = this.needsRedraw || !this._base || this._base.key !== this._backing;
        this.needsRedraw = false;

        const ctx = this.ctx;
        const world = this.game.world;
        if (!world) {
            ctx.fillStyle = '#090d14';
            ctx.fillRect(0, 0, this.w, this.h);
            return;
        }
        const view = this._worldView(world);
        if (rebuild) this._drawBase(world, view);
        if (this._base) {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(this._base.c, 0, 0);
            ctx.restore();
        }
        this._drawOverlay(ctx, world, view);
    }

    /** The map's still layer into the base canvas (Minimap.render copies it each frame). */
    _drawBase(world, view) {
        const pw = this.canvas.width, ph = this.canvas.height;
        let base = this._base;
        if (!base || base.c.width !== pw || base.c.height !== ph) {
            const c = document.createElement('canvas');
            c.width = pw;
            c.height = ph;
            const g = c.getContext('2d');
            if (!g) { this._base = null; this._drawLayer(this.ctx, world, view); return; }
            base = this._base = { c, g, key: null };
        }
        base.key = this._backing;
        const g = base.g;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, pw, ph);
        g.setTransform(pw / this.w, 0, 0, ph / this.h, 0, 0);
        this._drawLayer(g, world, view);
    }

    /** Terrain, realms, fog and towns (and the towns' hover labels). */
    _drawLayer(ctx, world, view) {
        const w = this.w;
        const h = this.h;
        ctx.fillStyle = '#090d14';
        ctx.fillRect(0, 0, w, h);

        const { tileW, tileH, ox, oy } = view;
        const cell = (q, r) => [
            Math.floor(ox + q * tileW),
            Math.floor(oy + r * tileH),
            Math.ceil(tileW) + 1,
            Math.ceil(tileH) + 1,
        ];

        // Draw terrain (unexplored tiles stay the background colour)
        const renderer = this.game.renderer;
        const showRealms = this.shows('realms');
        const realmColor = new Map();
        for (const k of world.kingdoms || []) if (k && !realmColor.has(k.id)) realmColor.set(k.id, k.color);
        for (let r = 0; r < world.height; r++) {
            for (let q = 0; q < world.width; q++) {
                const tile = world.tiles[r][q];
                if (!tile.explored) continue;

                let color = tile.terrain.color;

                // If renderer has an active map mode, use its colour scheme
                if (renderer && renderer.mapMode !== 'normal') {
                    color = renderer.getMapModeColor(tile);
                } else if (tile.kingdom && showRealms) {
                    // Default: override with kingdom color for territory
                    const kc = realmColor.get(tile.kingdom);
                    if (kc !== undefined) {
                        color = kc;
                    }
                }

                ctx.fillStyle = color;
                ctx.fillRect(...cell(q, r));

                // Dim explored-but-not-visible tiles (fog of war)
                if (!tile.visible) {
                    ctx.fillStyle = 'rgba(9, 13, 20, 0.55)';
                    ctx.fillRect(...cell(q, r));
                }
            }
        }

        // Draw settlements (and remember them for the hover label)
        const markers = [];
        for (let r = 0; r < world.height && this.shows('towns'); r++) {
            for (let q = 0; q < world.width; q++) {
                const tile = world.tiles[r][q];
                if (!tile.settlement || !tile.explored) continue;

                const capital = tile.settlement.type === 'capital';
                ctx.fillStyle = capital ? '#f5c542' : '#ffffff';
                const dotSize = capital ? 3 : 1.5;
                const cx = ox + (q + 0.5) * tileW, cy = oy + (r + 0.5) * tileH;
                ctx.fillRect(cx - dotSize / 2, cy - dotSize / 2, dotSize, dotSize);
                const st = tile.settlement;
                const kingdom = st.kingdom != null && world.getKingdom ? world.getKingdom(st.kingdom) : null;
                const kind = st.type ? st.type.charAt(0).toUpperCase() + st.type.slice(1) : 'Settlement';
                markers.push({ x: cx, y: cy, r: 5, label: `${st.name || 'Settlement'} · ${kind}${kingdom && kingdom.name ? ` · ${kingdom.name}` : ''}` });
            }
        }
        this._markers = markers;
    }

    /** The player's marker and the camera's frame, over the map. */
    _drawOverlay(ctx, world, view) {
        const { tileW, tileH, ox, oy } = view;
        // Draw player position
        const player = this.game.player;
        const px = ox + (player.q + 0.5) * tileW;
        const py = oy + (player.r + 0.5) * tileH;

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.stroke();

        // Draw camera viewport indicator, clipped to the map's footprint
        this.renderViewportIndicator(ctx, view, world);
    }

    // ══════════════════════════════════════════════
    // INNER MAP MINIMAP
    // The inner map is far larger than the minimap (128×128 tiles in a
    // 220×130 box), so it shows a zoomable window centred on the player.
    // Building interiors are small enough to always show the whole room.
    // Static terrain is baked at 1px/tile into an offscreen canvas and
    // scaled up; only the moving markers are redrawn each refresh.
    // ══════════════════════════════════════════════

    /** Zoom the inner-map minimap in (+1) or out (-1). */
    zoomInner(dir) {
        const cur = this._innerZoom ?? INNER_ZOOM_DEFAULT;
        this._innerZoom = Math.max(0, Math.min(INNER_ZOOM_LEVELS.length - 1, cur + dir));
        this._innerLastDraw = 0;
    }

    resetInnerZoom() {
        this._innerZoom = INNER_ZOOM_DEFAULT;
        this._innerLastDraw = 0;
    }

    /** Colour of one inner-map tile on the minimap. */
    _innerTileColor(tile) {
        const sub = tile.subTerrain;
        if (tile._isInterior) {
            if (tile._isDoor) return '#f5c542';
            if (tile.customObject || tile.customObjectPart) return '#5a3a1a';
            if (tile._furniture) return InnerMap.FURNITURE_COLORS[tile._furniture.type] || '#6a5a4a';
            if (tile.baseTerrain === 'wall') return '#3a2e24';
            return (sub && sub.color) || '#8B7355';
        }
        if (tile.building || tile.customBuilding) return '#8B7355';
        if (tile.isRoad) return '#a08060';
        if (tile.customObject || tile.customObjectPart) {
            return (sub && sub.passable === false) ? '#2d4a22' : '#3d6a2e';
        }
        if (sub && !sub.passable) return sub.color || '#2b3647';
        if (tile.baseTerrain === 'water' || tile.baseTerrain === 'deep_water') return (sub && sub.color) || '#2a5a8a';
        if (tile.terrainDetail) return '#4B8434';
        return '#a0854d';
    }

    /** Bake the inner map's terrain into a 1px-per-tile offscreen canvas. */
    _bakeInnerTerrain(now) {
        const w = InnerMap.width, h = InnerMap.height;
        if (!this._innerTerrain) this._innerTerrain = document.createElement('canvas');
        const off = this._innerTerrain;
        if (off.width !== w || off.height !== h) {
            off.width = w;
            off.height = h;
        }
        const octx = off.getContext('2d');
        octx.fillStyle = '#090d14';
        octx.fillRect(0, 0, w, h);
        for (let r = 0; r < h; r++) {
            const row = InnerMap.tiles[r];
            if (!row) continue;
            for (let q = 0; q < w; q++) {
                const tile = row[q];
                if (!tile || !tile.explored) continue;
                octx.fillStyle = this._innerTileColor(tile);
                octx.fillRect(q, r, 1, 1);
                if (!tile.visible) {
                    octx.fillStyle = 'rgba(9, 13, 20, 0.5)';
                    octx.fillRect(q, r, 1, 1);
                }
            }
        }
        this._innerTerrainTiles = InnerMap.tiles;
        this._innerTerrainBakedAt = now;
    }

    /**
     * Tile→pixel transform for the current inner view: pixel = (tile - origin) * scale.
     * @returns {{scale: number, originQ: number, originR: number}}
     */
    _innerView() {
        const w = this.w, h = this.h;
        const mapW = InnerMap.width, mapH = InnerMap.height;
        const fitScale = Math.min(w / mapW, h / mapH);
        const level = INNER_ZOOM_LEVELS[this._innerZoom ?? INNER_ZOOM_DEFAULT];

        // Interiors and the "fit" level show the whole map, aspect preserved.
        // Never zoom out past fit — there's nothing beyond the map edge.
        const scale = (InnerMap._insideBuilding || level === 0) ? fitScale : Math.max(level, fitScale);
        const viewW = w / scale, viewH = h / scale;

        const axisOrigin = (mapLen, viewLen, playerPos) => (viewLen >= mapLen)
            ? -(viewLen - mapLen) / 2
            : Math.max(0, Math.min(mapLen - viewLen, playerPos + 0.5 - viewLen / 2));
        return {
            scale,
            originQ: axisOrigin(mapW, viewW, InnerMap.playerInnerQ),
            originR: axisOrigin(mapH, viewH, InnerMap.playerInnerR),
        };
    }

    renderInnerMap() {
        // Markers move every frame; ~10 fps is plenty for a minimap.
        const now = performance.now();
        if (this._innerLastDraw && now - this._innerLastDraw < INNER_REFRESH_MS) return;
        this._innerLastDraw = now;
        this.needsRedraw = true; // the world view must repaint once we leave

        const ctx = this.ctx;
        const w = this.w;
        const h = this.h;

        ctx.fillStyle = '#090d14';
        ctx.fillRect(0, 0, w, h);

        if (!InnerMap.tiles || !InnerMap.width || !InnerMap.height) return;

        if (this._innerTerrainTiles !== InnerMap.tiles ||
            now - (this._innerTerrainBakedAt || 0) > INNER_TERRAIN_REBAKE_MS) {
            this._bakeInnerTerrain(now);
        }

        const view = this._innerView();
        this._lastInnerView = view;
        const { scale, originQ, originR } = view;
        const toX = (q) => (q - originQ) * scale;
        const toY = (r) => (r - originR) * scale;

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this._innerTerrain, toX(0), toY(0), InnerMap.width * scale, InnerMap.height * scale);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // ── Building markers (outer map), by the groups the player chose to show ──
        const markers = [];
        if (!InnerMap._insideBuilding && InnerMap.buildings && InnerMap.buildings.length > 0) {
            const iconSize = Math.max(8, Math.min(16, Math.floor(scale * 3)));

            for (const bldg of InnerMap.buildings) {
                const tile = InnerMap.tiles[bldg.r] && InnerMap.tiles[bldg.r][bldg.q];
                if (!tile || !tile.explored) continue;
                if (!this.shows(minimapBuildingGroup(bldg))) continue;

                const bx = toX(bldg.q + 0.5);
                const by = toY(bldg.r + 0.5);
                if (bx < -iconSize || by < -iconSize || bx > w + iconSize || by > h + iconSize) continue;

                // Dark plate with a gold rim, the building's glyph on it
                ctx.fillStyle = 'rgba(10, 13, 22, 0.85)';
                ctx.beginPath();
                ctx.arc(bx, by, iconSize * 0.6, 0, Math.PI * 2);
                ctx.fill();
                ctx.lineWidth = 0.8;
                ctx.strokeStyle = 'rgba(232, 192, 112, 0.7)';
                ctx.stroke();
                drawGlyph(ctx, buildingGlyph(bldg), bx, by, iconSize * 0.95, '#ecd9a8', 2.2);
                markers.push({ x: bx, y: by, r: Math.max(5, iconSize * 0.7), label: _buildingLabel(bldg) });
            }
        }

        // ── Furniture glyphs (interiors are drawn large enough to read them) ──
        if (InnerMap._insideBuilding && scale >= 8) {
            const size = Math.min(14, scale * 0.85);
            for (let r = 0; r < InnerMap.height; r++) {
                const row = InnerMap.tiles[r];
                if (!row) continue;
                for (let q = 0; q < InnerMap.width; q++) {
                    const glyph = furnitureGlyph(row[q] && row[q]._furniture);
                    if (glyph) drawGlyph(ctx, glyph, toX(q + 0.5), toY(r + 0.5), size, '#f4e6c4', 2.2);
                }
            }
        }

        // ── NPCs ──
        const dot = Math.max(2, Math.min(4, scale * 0.6));
        for (const npc of (this.shows('people') ? (InnerMap.npcs || []) : [])) {
            if (!InnerMap._insideBuilding && npc.state === 'inside_building') continue;
            const tile = InnerMap.tiles[npc.r] && InnerMap.tiles[npc.r][npc.q];
            if (!tile || !tile.visible) continue;
            ctx.fillStyle = (npc.hostile || npc.isHostile) ? '#e74c3c' : '#7fc8ff';
            const nx = toX(npc.q + 0.5), ny = toY(npc.r + 0.5);
            ctx.fillRect(nx - dot / 2, ny - dot / 2, dot, dot);
            const kind = npc.type ? ` (${String(npc.type).replace(/_npc$/, '').replace(/_/g, ' ')})` : '';
            markers.push({ x: nx, y: ny, r: 4, label: `${npc.name || 'Someone'}${kind}` });
        }
        // ── Animals: small fawn-coloured dots (a beast set on you, red; a flock, wool-white) ──
        if (!InnerMap._insideBuilding) {
            for (const a of InnerMap.animals || []) {
                if (a.state === 'dead') continue;
                const tile = InnerMap.tiles[a.r] && InnerMap.tiles[a.r][a.q];
                if (!tile || !tile.visible) continue;
                ctx.fillStyle = (a.state === 'stalk' || a.state === 'charge' || a.state === 'attack' || a.state === 'threat') ? '#e0473a'
                    : a.livestock ? '#eee6d2' : '#c8955a';
                const ax = toX(a.q + 0.5), ay = toY(a.r + 0.5);
                ctx.fillRect(ax - dot / 2, ay - dot / 2, dot, dot);
            }
        }
        this._markers = markers;

        // ── Player ──
        const px = toX(InnerMap.playerInnerQ + 0.5);
        const py = toY(InnerMap.playerInnerR + 0.5);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.stroke();

        this.renderInnerViewportIndicator(ctx, view);
    }

    _innerLabel() {
        if (InnerMap._insideBuilding) return InnerMap._insideBuilding.name || 'Interior';
        const ref = InnerMap._currentWorldTileRef;
        if (ref && ref.settlement && ref.settlement.name) return ref.settlement.name;
        return 'Local Area';
    }

    /**
     * Render viewport rectangle on minimap
     */
    renderViewportIndicator(ctx, view, world) {
        const camera = this.game.camera;
        const hexWidth = Math.sqrt(3) * this.game.renderer.hexSize;
        const rowHeight = hexWidth * 0.75;
        const bounds = camera.getVisibleBounds();
        const { tileW, tileH, ox, oy } = view;

        // World pixels → minimap (inverse of getHexPixelPos)
        const x1 = ox + (bounds.left / hexWidth) * tileW;
        const y1 = oy + (bounds.top / rowHeight) * tileH;
        const x2 = ox + (bounds.right / hexWidth) * tileW;
        const y2 = oy + (bounds.bottom / rowHeight) * tileH;

        ctx.save();
        ctx.beginPath();
        ctx.rect(ox, oy, tileW * world.width, tileH * world.height);
        ctx.clip();
        ctx.fillStyle = 'rgba(245, 197, 66, 0.06)';
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
        ctx.strokeStyle = 'rgba(245, 197, 66, 0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, y2 - y1 - 1);
        ctx.restore();
    }

    renderInnerViewportIndicator(ctx, view) {
        const camera = this.game.innerMapCamera;
        if (!camera || InnerMap._insideBuilding) return;

        const tileSize = InnerMapRenderer.tileSize;
        const bounds = camera.getVisibleBounds();
        const x1 = (bounds.left / tileSize - view.originQ) * view.scale;
        const y1 = (bounds.top / tileSize - view.originR) * view.scale;
        const x2 = (bounds.right / tileSize - view.originQ) * view.scale;
        const y2 = (bounds.bottom / tileSize - view.originR) * view.scale;

        ctx.strokeStyle = 'rgba(245, 197, 66, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    }

    /**
     * Handle click on minimap to navigate
     */
    handleClick(e, button = 'left') {
        const rect = this.canvas.getBoundingClientRect();
        const mx = (e.clientX - rect.left) * (this.w / rect.width);
        const my = (e.clientY - rect.top) * (this.h / rect.height);

        // Inner map mode: the camera is locked to the player, so a right
        // click walks the player to that spot instead of panning.
        if (this.game.innerMapMode && InnerMap.active) {
            if (button !== 'right') return;
            const view = this._lastInnerView;
            if (!view) return;
            const q = Math.floor(mx / view.scale + view.originQ);
            const r = Math.floor(my / view.scale + view.originR);
            const tile = InnerMap.getTile(q, r);
            if (!tile || !tile.explored) return;
            InnerMap.cancelPlayerWalk();
            const result = InnerMap.movePlayerTo(q, r);
            if (result && result.started === false && this.game.ui) {
                this.game.ui.showNotification('Blocked', 'You cannot reach that spot.', 'error');
            }
            return;
        }

        const world = this.game.world;
        const { tileW, tileH, ox, oy } = this._worldView(world);
        const q = Math.max(0, Math.min(world.width - 1, Math.floor((mx - ox) / tileW)));
        const r = Math.max(0, Math.min(world.height - 1, Math.floor((my - oy) / tileH)));

        // Look at the clicked spot; the camera stops following the player
        // until they set out again or recentre (C / the minimap's reset)
        const pos = this.game.renderer.getHexPixelPos(q, r);
        this.game.camera.following = false;
        this.game.camera.follow(pos.x, pos.y);
    }

    dimColor(colorStr, factor) {
        const hex = colorStr.replace('#', '');
        const r = Math.floor(parseInt(hex.substr(0, 2), 16) * factor);
        const g = Math.floor(parseInt(hex.substr(2, 2), 16) * factor);
        const b = Math.floor(parseInt(hex.substr(4, 2), 16) * factor);
        return `rgb(${r},${g},${b})`;
    }
}
