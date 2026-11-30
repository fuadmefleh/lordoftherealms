// Renderer — features methods.
import { Renderer, HEX_FACE_DY } from './core.js';
import { Hex, Religion, Economy, Infrastructure, Hinterland, Estates } from './_imports.js';
import { Mineworks } from '../../systems/mineworks.js';
import { houseColour } from '../innerMapMineYard.js';
import { drawIcon } from '../icons.js';
import { Hospitality } from '../../systems/hospitality.js';

// A colony founded in play keeps camp until this many souls (world/innerMap/camp.js CAMP_OUTGROWN)
const CAMP_OUTGROWN = 150;

/**
 * Is this settlement still a camp of tents, as its street map draws it
 * (world/innerMap/camp.js _isDawnVillage)? → 'hide' (a dawn village), 'canvas'
 * (a colony freshly founded), or null. Reads only.
 */
function _campOf(s) {
    if (!s) return null;
    if (s.dawnBorn) {
        if (s.campEra === true) return s.type === 'village' || s.type === 'town' ? 'hide' : null;
        if (s.campEra === false) return null;
        return s.type === 'village' ? 'hide' : null;
    }
    if (s.type !== 'village' || !s.colony || s.campOutgrown) return null;
    return (Number(s.population) || 0) >= CAMP_OUTGROWN ? null : 'canvas';
}

// A hex's on-screen width in hex radii. Place art (towns, ruins, farms, rural
// sites) is scaled so a full 256-wide hex-tile frame spans exactly one hex,
// like the terrain beneath it — it used to be drawn 2.3 radii wide, a third
// wider than the hex, and spilled onto its neighbours.
const HEX_W = Math.sqrt(3);
// Loose building sprites (not a full hex-tile frame) are drawn at this many
// radii wide at most, centred on the hex face.
const LOOSE_PLACE_W = 1.4;
// Map markers of the metals that share a glyph (ore, ingot): copper, silver and gold by tint
const ORE_TINT = { copper: '#e39a5e', silver: '#e4eaf2', gold_ore: '#f4cf55' };

Object.assign(Renderer.prototype, {
    /**
     * Draw a place's sprite on the hex whose grid point is on screen at
     * (sx, sy). A full 256x384 hex-tile frame (the pop_center_images art) is
     * laid exactly over the terrain tile — one hex wide, its face on the
     * hex's face — times `scale`; any other sprite is fitted within
     * LOOSE_PLACE_W radii and centred on the hex face.
     */
    drawPlaceSprite(ctx, sprite, sx, sy, rs, scale = 1) {
        const faceY = sy + HEX_FACE_DY * rs;
        if (sprite.height >= 300) {
            const w = rs * HEX_W * scale;
            const h = w * (sprite.height / sprite.width);
            // The frame's face centre is two-thirds of the way down the image
            ctx.drawImage(sprite, sx - w / 2, faceY - h * (2 / 3), w, h);
            return;
        }
        const k = Math.min(rs * LOOSE_PLACE_W * scale / sprite.width, rs * LOOSE_PLACE_W * scale / sprite.height);
        const w = sprite.width * k, h = sprite.height * k;
        ctx.drawImage(sprite, sx - w / 2, faceY - h / 2, w, h);
    },

    /**
     * Render territory border lines between different kingdoms
     */
    renderTerritoryBorders(ctx) {
        if (!this.world || !this.showTerritories) return;
        const bounds = this.camera.getVisibleBounds();
        const world = this.world;
        const size = this.hexSize;
        const hexWidth = Math.sqrt(3) * size;
        const rowHeight = hexWidth * 0.75;
        const padding = 2;

        // Use same bound logic as renderHexGrid for consistency
        const startRow = Math.floor((bounds.top) / rowHeight) - padding;
        const endRow = Math.ceil((bounds.bottom) / rowHeight) + padding;

        const minR = Math.max(0, startRow);
        const maxR = Math.min(world.height - 1, endRow);

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Group edges by kingdom to draw them in batches for a "fully connected" look
        const kingdomEdges = new Map();

        for (let r = minR; r <= maxR; r++) {
            const offsetX = (r % 2 === 0) ? hexWidth / 2 : 0;
            const startCol = Math.floor((bounds.left - offsetX) / hexWidth) - padding;
            const endCol = Math.ceil((bounds.right - offsetX) / hexWidth) + padding;

            for (let q = startCol; q <= endCol; q++) {
                const wq = Hex.wrapQ(q, world.width);
                const tile = world.tiles[r][wq];

                if (!tile.kingdom || !tile.explored) continue;

                const px = q * hexWidth + offsetX;
                const py = r * rowHeight;
                const screen = this.camera.worldToScreen(px, py);
                const renderSize = size * this.camera.zoom;

                // Check each neighbor for border
                const corners = Hex.hexCorners(screen.x, screen.y, renderSize);
                const neighbors = Hex.neighbors(q, r);
                const neighborIndices = [0, 5, 4, 3, 2, 1];

                for (let i = 0; i < 6; i++) {
                    const neighborIdx = neighborIndices[i];
                    const n = neighbors[neighborIdx];
                    const nwq = Hex.wrapQ(n.q, world.width);

                    // Correct tile retrieval for neighbor
                    const nTile = world.getTile(nwq, n.r);

                    if (!nTile || nTile.kingdom !== tile.kingdom) {
                        if (!kingdomEdges.has(tile.kingdom)) {
                            kingdomEdges.set(tile.kingdom, []);
                        }
                        // Store edges as pairs of points
                        kingdomEdges.get(tile.kingdom).push({
                            v1: corners[i],
                            v2: corners[(i + 1) % 6]
                        });
                    }
                }
            }
        }

        // Draw each kingdom's boundary
        for (const [kingdomId, edges] of kingdomEdges) {
            const kingdom = world.getKingdom(kingdomId);
            if (!kingdom) continue;

            const color = kingdom.color;
            const zoom = this.camera.zoom;

            // 1. Draw "Glow" / Outer Stroke
            ctx.beginPath();
            for (const edge of edges) {
                ctx.moveTo(edge.v1.x, edge.v1.y);
                ctx.lineTo(edge.v2.x, edge.v2.y);
            }

            ctx.shadowBlur = 12 * zoom;
            ctx.shadowColor = color;
            ctx.strokeStyle = color;
            ctx.lineWidth = 4.5 * zoom;
            ctx.globalAlpha = 0.4;
            ctx.stroke();

            // 2. Draw Main Solid Border
            ctx.shadowBlur = 0;
            ctx.globalAlpha = 1.0;
            ctx.lineWidth = 2.5 * zoom;
            ctx.strokeStyle = color;
            ctx.stroke();

            // 3. Draw Inner Highlight (Inner Glow Effect)
            ctx.lineWidth = 1.0 * zoom;
            ctx.strokeStyle = '#ffffff';
            ctx.globalAlpha = 0.6;
            ctx.globalCompositeOperation = 'overlay';
            ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
        }

        ctx.restore();
    },

    /**
     * Render settlements (capitals, towns, villages)
     */
    renderSettlements(ctx) {
        const bounds = this.camera.getVisibleBounds();
        const world = this.world;
        const size = this.hexSize;

        // (only the hexes in view: a scan of every tile of the world, each frame, cost milliseconds)
        this.forEachTileInView(50, (tile, q, r) => {
            if (!tile.settlement || !tile.explored) return;

            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            if (screen.x < -50 || screen.x > this.canvas.width + 50) return;
            if (screen.y < -50 || screen.y > this.canvas.height + 50) return;

            const settlement = tile.settlement;
            let imageName = '', labelSize = 10;
            // A camp of tents still (as its street map: world/innerMap/camp.js _isDawnVillage)
            const camp = _campOf(settlement);

            switch (settlement.type) {
                case 'capital':
                    // The walled city once its castle stands; before the castle age, a great
                    // town about its lord's hall (world/castles.js)
                    imageName = settlement.castle === false ? 'village03.png' : 'walledCity.png';
                    labelSize = 13;
                    break;
                case 'town':
                    const townVariants = ['village00.png', 'village01.png', 'village02.png', 'village03.png'];
                    imageName = townVariants[(q + r) % townVariants.length];
                    labelSize = 11;
                    break;
                case 'village':
                    const villageVariants = ['villageSmall00.png', 'villageSmall01.png', 'villageSmall02.png', 'villageSmall03.png'];
                    imageName = villageVariants[(q + r) % villageVariants.length];
                    labelSize = 10;
                    break;
                default:
                    labelSize = 9;
            }
            if (camp) imageName = camp === 'hide' ? 'campHide00.png' : 'campCanvas00.png';

            // Draw Sprite
            const sprite = this.tileSprites.get(imageName);
            if (sprite) {
                // One hex wide, laid on the hex like its terrain tile; the
                // tiers keep their relative size from the art itself
                ctx.globalAlpha = 1.0;
                this.drawPlaceSprite(ctx, sprite, screen.x, screen.y, renderSize);
            } else {
                // Fallback to a glyph if the sprite failed to load
                this.drawMapMarker(ctx, settlement.type === 'capital' ? 'castle' : 'house',
                    screen.x, screen.y + renderSize * HEX_FACE_DY, Math.max(11, renderSize * 0.42));
            }

            // Draw name label
            if (this.camera.zoom > 0.4) {
                const fsize = Math.max(labelSize, labelSize * 1.2 * this.camera.zoom);
                const font = `700 ${fsize}px 'Cinzel', serif`;
                
                // Add to label queue with priority based on settlement type
                let priority = 5; // Default
                if (settlement.type === 'capital') priority = 9;
                else if (settlement.type === 'town') priority = 7;
                else if (settlement.type === 'village') priority = 5;

                this.addLabel(
                    settlement.name,
                    screen.x,
                    screen.y + renderSize * 0.45,
                    priority,
                    {
                        font: font,
                        fillStyle: settlement.type === 'capital' ? '#ffe9a8' : '#f4efe4',
                        shadowColor: 'rgba(0,0,0,0.9)',
                        textAlign: 'center',
                        textBaseline: 'top',
                        // A banner tinted by the owning realm (drawLabelPlaque in renderer/world.js)
                        plaque: {
                            accent: (tile.kingdom && this.world.getKingdom(tile.kingdom)?.color) || 'rgba(160,160,160,0.6)',
                            capital: settlement.type === 'capital',
                        },
                    }
                );
            }
        });
    },

    /**
     * Render improvements/POI
     */
    renderImprovements(ctx) {
        const world = this.world;
        const size = this.hexSize;

        // (only the hexes in view: a scan of every tile of the world, each frame, cost milliseconds)
        this.forEachTileInView(50, (tile, q, r) => {
            if (!tile.improvement || !tile.explored) return;

            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            if (screen.x < -50 || screen.x > this.canvas.width + 50) return;
            if (screen.y < -50 || screen.y > this.canvas.height + 50) return;

            const poi = tile.improvement;
            let imageName = '';

            switch (poi.type) {
                case 'ruins':
                    if (tile.terrain.id === 'desert') imageName = 'desertRuins00.png';
                    else if (tile.terrain.id === 'forest') imageName = 'castleRuinForest.png';
                    else if (tile.terrain.id === 'swamp') imageName = 'castleRuinMarsh.png';
                    else if (tile.terrain.id.includes('mountain')) imageName = 'templeRuins.png';
                    else imageName = 'castleRuinDirt.png';
                    break;
                case 'oasis':
                    imageName = (q + r) % 2 === 0 ? 'oasis00.png' : 'hexDesertDunesOasis00.png';
                    break;
                case 'cave':
                    if (tile.terrain.id.includes('volcano')) imageName = 'volcanoCave.png';
                    else imageName = (q + r) % 2 === 0 ? 'hexMountainCave00.png' : 'hexMountainCave01.png';
                    break;
                case 'monument':
                    imageName = (q + r) % 2 === 0 ? 'obelisk00.png' : 'standingStones.png';
                    break;
                case 'shrine':
                    imageName = (q + r) % 2 === 0 ? 'hexDirtTemple00.png' : 'standingStonesMossy.png';
                    break;
            }

            // Draw Sprite
            const sprite = this.tileSprites.get(imageName);
            if (sprite) {
                ctx.globalAlpha = 1.0;
                this.drawPlaceSprite(ctx, sprite, screen.x, screen.y, renderSize);
            } else {
                // Fallback to a glyph marker
                ctx.globalAlpha = 1.0;
                this.drawMapMarker(ctx, poi.icon || poi.type, screen.x, screen.y + renderSize * HEX_FACE_DY, Math.max(10, renderSize * 0.36));
            }

            // Draw name label for POIs
            if (this.camera.zoom > 0.7) {
                const fsize = Math.max(9, 10 * this.camera.zoom);
                const font = `700 ${fsize}px 'Cinzel', serif`;
                
                // Add to label queue with medium priority
                this.addLabel(
                    tile.improvement.name,
                    screen.x,
                    screen.y + renderSize * 0.35,
                    4, // POIs have priority 4
                    {
                        font: font,
                        fillStyle: '#ffffff',
                        shadowColor: 'rgba(0,0,0,0.9)',
                        textAlign: 'center',
                        textBaseline: 'top'
                    }
                );
            }
        });
    },

    /**
     * The countryside's working places, drawn as buildings: the hinterland's
     * rural sites (mines, quarries, salt pans, sheep runs, timber camps,
     * fisheries, studs, ranches — world/hinterland.js) and the estates' farms
     * about the towns (world/estates.js fieldHexes). Sprites come from data
     * (`sprites` in data/hinterland.json, `map` in data/estates.json); a hex
     * the player has built on keeps the player's own building.
     */
    renderRuralSites(ctx) {
        const world = this.world;
        if (!world) return;
        const rs = this.hexSize * this.camera.zoom;
        const pad = rs * 2;
        const items = [];
        // (off screen told first, without a point made for it: most of the world's sites are)
        const cam = this.camera;
        const fast = typeof cam.worldToScreenFast === 'function';
        const hexW = Math.sqrt(3) * this.hexSize, rowH = hexW * 0.75;
        const cw = this.canvas.width, ch = this.canvas.height;
        const visible = (q, r) => {
            const px = q * hexW + ((r % 2 === 0) ? hexW / 2 : 0), py = r * rowH;
            const p = fast ? cam.worldToScreenFast(px, py) : cam.worldToScreen(px, py);
            if (p.x < -pad || p.x > cw + pad || p.y < -pad || p.y > ch + pad) return null;
            const x = p.x, y = p.y;
            const tile = world.getTile(q, r);
            if (!tile || !tile.explored || tile.settlement || tile.playerProperty || tile.heldProperties || tile.heldRuin || tile.religiousBuilding) return null;
            return { x, y };
        };
        for (const site of Hinterland.sites(world)) {
            const k = Hinterland.kind(site.kind);
            if (!k || !k.sprites.length) continue;
            const s = visible(site.q, site.r);
            // (a works of yours: its headframe or stacked stone, your pennant and smoke over the site's own building)
            if (s) items.push({ q: site.q, r: site.r, s, variants: k.sprites, dim: site.st === 'exhausted' || site.st === 'building', works: site.mw ? Mineworks.onSite(world, site) : null });
        }
        if (Estates.enabled()) {
            const M = Estates.config().map;
            for (const f of Estates.fieldHexes(world)) {
                const est = Estates.estate(world, f.id);
                const s = est && visible(f.q, f.r);
                if (!s) continue;
                const enclosed = (est.enclosed || 0) >= M.enclosedAt && M.enclosed.length;
                items.push({ q: f.q, r: f.r, s, variants: enclosed ? M.enclosed : M.sprites });
            }
        }
        // Back rows first, so a nearer hex's building overlaps the one behind it
        items.sort((a, b) => a.r - b.r || a.q - b.q);
        for (const it of items) {
            if (!it.variants.length) continue;
            const variant = it.variants[((it.q * 7 + it.r * 13) >>> 0) % it.variants.length];
            ctx.save();
            // (a worked-out or unfinished site greyed: its sprite greyed once and kept, not a
            // canvas filter on every draw, which costs a pass of its own each frame)
            if (it.dim) ctx.globalAlpha = 0.6;
            this.drawSpriteVariant(ctx, variant, it.s.x, it.s.y, rs, it.dim);
            ctx.restore();
            if (it.works) this.drawWorksMark(ctx, it, rs);
        }
    },

    /**
     * What marks a hex's rural site as a works of the player's: a timber headframe (a quarry: a stack
     * of its stone) beside the old building, a pennant in the House's colour on a pole, and smoke
     * rising while the crew works (art: assets/lpc/new/mineyard, scripts/make_mineyard.py).
     */
    drawWorksMark(ctx, it, rs) {
        const mine = it.works;
        const cache = this._mwImgs || (this._mwImgs = new Map());
        const img = (name) => {
            if (!cache.has(name)) { const i = new Image(); i.src = `assets/lpc/new/mineyard/${name}.png`; cache.set(name, i); }
            const i = cache.get(name);
            return i.complete && i.naturalWidth ? i : null;
        };
        const quarry = !!(Mineworks.config().kinds[mine.kind] || {}).open;
        const x = it.s.x, y = it.s.y;
        const mark = img(quarry ? `blocks_${mine.stone || 'limestone'}` : 'headframe');
        if (mark) {
            const h = rs * (quarry ? 0.42 : 1.15);
            const w = h * mark.naturalWidth / mark.naturalHeight;
            ctx.drawImage(mark, x + rs * 0.28 - w / 2, y + rs * 0.5 - h, w, h);
        }
        // the pennant
        const t = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
        const px = x - rs * 0.55, py = y + rs * 0.42, ph = rs * 0.95;
        ctx.save();
        ctx.fillStyle = '#4a311b';
        ctx.fillRect(Math.round(px), Math.round(py - ph), Math.max(1, Math.round(rs * 0.04)), Math.round(ph));
        ctx.fillStyle = houseColour(this.player);
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const fw = rs * 0.5, fh = rs * 0.28, fx = px + rs * 0.04, fy = py - ph + rs * 0.03;
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + fw, fy + Math.sin(t * 3) * rs * 0.03 + fh * 0.1);
        ctx.lineTo(fx + fw * 0.8, fy + fh * 0.55);
        ctx.lineTo(fx + fw, fy + fh);
        ctx.lineTo(fx, fy + fh);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        // smoke while the crew works
        if (mine.st === 'working' && Array.isArray(mine.crew) && mine.crew.length) {
            for (let i = 0; i < 4; i++) {
                const u = ((t / 4.5) + i / 4) % 1;
                ctx.fillStyle = `rgba(190,190,195,${(0.4 * (1 - u) * Math.min(1, u * 5)).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(x + rs * 0.34 + Math.sin(u * 5 + i) * rs * 0.08 + u * rs * 0.25, y - rs * 0.1 - u * rs * 0.8, rs * (0.07 + 0.16 * u), 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    },

    /**
     * Draw one sprite variant (data format: an image path under assets/tiles/,
     * or a list of layers — a path or { img, x, y, s }) on the hex centred at
     * (sx, sy). Layers sit by their bottom-centre at (x, y) hex radii from the
     * centre at the settlements' scale × s; full hex tiles are centred like a town.
     */
    drawSpriteVariant(ctx, variant, sx, sy, rs, grey = false) {
        const layers = Array.isArray(variant) ? variant : [variant];
        // The settlements' scale: a 256-wide hex-tile frame spans one hex
        const unit = rs * HEX_W / 256;
        for (const raw of layers) {
            const L = typeof raw === 'string' ? { img: raw } : raw;
            const loaded = L && L.img ? this.lazySprite(L.img) : null;
            if (!loaded) continue;
            const sprite = grey ? this.greySprite(loaded) : loaded;
            if (sprite.height >= 300 && L.y == null) {
                // A full hex-tile frame: laid on the hex like a town
                this.drawPlaceSprite(ctx, sprite, sx + (L.x || 0) * rs, sy, rs, (L.s || 1) * sprite.width / 256);
                continue;
            }
            const sc = unit * (L.s || 1);
            const w = sprite.width * sc, h = sprite.height * sc;
            const x = sx + (L.x || 0) * rs - w / 2;
            const y = sy + (L.y != null ? L.y : 0.5) * rs - h;
            ctx.drawImage(sprite, x, y, w, h);
        }
    },

    /**
     * A sprite greyed as ctx.filter 'grayscale(0.85)' greys it, drawn once into a
     * canvas of its own size and kept (the image itself where there is no canvas).
     */
    greySprite(img) {
        if (!this._greySprites) this._greySprites = new WeakMap();
        let c = this._greySprites.get(img);
        if (c) return c;
        c = img;
        try {
            if (typeof document !== 'undefined' && img.width && img.height) {
                const cv = document.createElement('canvas');
                cv.width = img.width;
                cv.height = img.height;
                const g = cv.getContext('2d');
                if (g && 'filter' in g) {
                    g.filter = 'grayscale(0.85)';
                    g.drawImage(img, 0, 0);
                    c = cv;
                }
            }
        } catch { c = img; }
        this._greySprites.set(img, c);
        return c;
    },

    /** A sprite under assets/tiles/ by its path, loaded on first use (null until it has). */
    lazySprite(path) {
        const img = this.tileSprites.get(path);
        if (img) return img;
        if (!this._lazyLoads) this._lazyLoads = new Set();
        if (!this._lazyLoads.has(path)) {
            this._lazyLoads.add(path);
            this.loadTileSprite(path, 'assets/tiles/' + path);
        }
        return null;
    },

    /**
     * Render holy sites and cultural buildings on the map
     */
    renderHolySitesAndCulture(ctx) {
        const world = this.world;
        const size = this.hexSize;

        // (only the hexes in view: a scan of every tile of the world, each frame, cost milliseconds)
        this.forEachTileInView(60, (tile, q, r) => {
            if (!tile.explored) return;
            const hasHoly = !!tile.holySite;
            const hasCultural = !!tile.culturalBuilding;
            if (!hasHoly && !hasCultural) return;

            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            if (screen.x < -60 || screen.x > this.canvas.width + 60) return;
            if (screen.y < -60 || screen.y > this.canvas.height + 60) return;

            if (hasHoly) {
                const site = tile.holySite;
                // Glow effect for holy sites
                ctx.save();
                ctx.shadowColor = '#f5c542';
                ctx.shadowBlur = renderSize * 0.6;
                ctx.globalAlpha = 0.6;
                ctx.beginPath();
                ctx.arc(screen.x, screen.y + renderSize * HEX_FACE_DY, renderSize * 0.4, 0, Math.PI * 2);
                ctx.fillStyle = '#f5c542';
                ctx.fill();
                ctx.restore();

                // The site's glyph on a gold-rimmed plate
                ctx.globalAlpha = 1.0;
                this.drawMapMarker(ctx, site.icon, screen.x, screen.y + renderSize * HEX_FACE_DY, Math.max(11, renderSize * 0.4),
                    { rim: '#f5c542', color: '#ffe08a' });

                // Label
                if (this.camera.zoom > 0.5) {
                    const fsize = Math.max(9, 10 * this.camera.zoom);
                    const font = `700 ${fsize}px 'Cinzel', serif`;
                    
                    // Add to label queue with high priority
                    this.addLabel(
                        site.name,
                        screen.x,
                        screen.y + renderSize * 0.4,
                        8, // Holy sites have high priority
                        {
                            font: font,
                            fillStyle: '#f5c542',
                            shadowColor: 'rgba(0,0,0,0.9)',
                            textAlign: 'center',
                            textBaseline: 'top'
                        }
                    );
                }
            }

            if (hasCultural) {
                const building = tile.culturalBuilding;
                ctx.globalAlpha = 1.0;
                this.drawMapMarker(ctx, building.icon, screen.x, screen.y + renderSize * HEX_FACE_DY, Math.max(10, renderSize * 0.34));

                if (this.camera.zoom > 0.7) {
                    const fsize = Math.max(8, 9 * this.camera.zoom);
                    const font = `700 ${fsize}px 'Cinzel', serif`;
                    
                    // Add to label queue with low priority
                    this.addLabel(
                        building.name,
                        screen.x,
                        screen.y + renderSize * 0.35,
                        3, // Cultural buildings have lower priority
                        {
                            font: font,
                            fillStyle: '#ffffff',
                            shadowColor: 'rgba(0,0,0,0.9)',
                            textAlign: 'center',
                            textBaseline: 'top'
                        }
                    );
                }
            }
        });
    },

    /**
     * Render Great Works: finished wonders (world.greatWorks.built — the
     * player's and the kingdoms') as a gold-ringed icon at the top of their
     * town's hex, and the player's works still rising as faint scaffolding.
     */
    renderGreatWorks(ctx) {
        const world = this.world;
        const gw = world && world.greatWorks;
        const built = gw && Array.isArray(gw.built) ? gw.built : [];
        const rising = (this.player && this.player.patronage && Array.isArray(this.player.patronage.projects)) ? this.player.patronage.projects : [];
        if (!built.length && !rising.length) return;
        const renderSize = this.hexSize * this.camera.zoom;
        const perHex = {};
        const draw = (q, r, icon, name, finished) => {
            const tile = world.getTile(q, r);
            if (!tile || !tile.explored) return;
            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            if (screen.x < -60 || screen.x > this.canvas.width + 60) return;
            if (screen.y < -60 || screen.y > this.canvas.height + 60) return;
            const key = `${q},${r}`;
            const slot = perHex[key] = (perHex[key] || 0) + 1;
            const x = screen.x + renderSize * (0.42 - 0.34 * (slot - 1));
            const y = screen.y - renderSize * 0.5;
            const radius = Math.max(7, renderSize * 0.24);
            ctx.save();
            ctx.globalAlpha = finished ? 1 : 0.55;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fillStyle = finished ? 'rgba(30, 22, 8, 0.85)' : 'rgba(40, 40, 40, 0.7)';
            ctx.fill();
            ctx.lineWidth = Math.max(1.5, renderSize * 0.04);
            ctx.strokeStyle = finished ? '#f5c542' : '#9a9a9a';
            if (finished) { ctx.shadowColor = '#f5c542'; ctx.shadowBlur = renderSize * 0.3; }
            ctx.stroke();
            ctx.shadowBlur = 0;
            drawIcon(ctx, finished ? icon : 'hammer', x, y, radius * 1.35, finished ? '#ffe08a' : '#c8c8c8');
            ctx.restore();
            if (finished && this.camera.zoom > 0.9) {
                const fsize = Math.max(8, 9 * this.camera.zoom);
                this.addLabel(name, x, y - radius - 2, 6, {
                    font: `700 ${fsize}px 'Cinzel', serif`, fillStyle: '#f5c542',
                    shadowColor: 'rgba(0,0,0,0.9)', textAlign: 'center', textBaseline: 'bottom',
                });
            }
        };
        for (const b of built) if (b) draw(b.q, b.r, b.icon || '🏛️', b.name, true);
        for (const p of rising) if (p) draw(p.q, p.r, 'hammer', '', false);
    },

    /**
     * Render infrastructure (roads, bridges, irrigation channels)
     */
    renderInfrastructure(ctx) {
        const world = this.world;
        const size = this.hexSize;

        // (only the hexes in view: a scan of every tile of the world, each frame, cost milliseconds)
        this.forEachTileInView(100, (tile, q, r) => {
            if (!tile.infrastructure || !tile.explored) return;

            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            // Culling
            if (screen.x < -100 || screen.x > this.canvas.width + 100) return;
            if (screen.y < -100 || screen.y > this.canvas.height + 100) return;

            const infra = tile.infrastructure;
            const isUnderConstruction = infra.underConstruction;
            // A finished road is a real road hex: the world's road/bridge
            // sprites draw it (renderer/assets.js), like every other road
            if (!isUnderConstruction && tile.hasRoad && (infra.id === 'dirt_road' || infra.id === 'stone_road')) return;

            // Dim infrastructure that is still under construction
            if (isUnderConstruction) {
                ctx.globalAlpha = 0.4;
            }

            if (infra.id === 'dirt_road' || infra.id === 'stone_road') {
                // Draw road segments to neighbors that also have roads
                const neighbors = Hex.neighbors(q, r);
                ctx.strokeStyle = infra.renderColor || '#8B7355';
                ctx.lineWidth = (infra.renderWidth || 2) * this.camera.zoom;
                ctx.lineCap = 'round';

                let hasConnection = false;
                for (const n of neighbors) {
                    const wq = Hex.wrapQ(n.q, world.width);
                    const wr = n.r;
                    if (wr < 0 || wr >= world.height) continue;

                    const nTile = world.getTile(wq, wr);
                    if (!nTile || !nTile.infrastructure) continue;
                    if (!['dirt_road', 'stone_road', 'bridge'].includes(nTile.infrastructure.id)) continue;

                    const nPos = this.getHexPixelPos(wq, wr);
                    const nScreen = this.camera.worldToScreen(nPos.x, nPos.y);

                    ctx.beginPath();
                    ctx.moveTo(screen.x, screen.y);
                    ctx.lineTo(nScreen.x, nScreen.y);
                    ctx.stroke();
                    hasConnection = true;
                }

                // Draw center dot if no connections (standalone road tile)
                if (!hasConnection) {
                    ctx.beginPath();
                    ctx.arc(screen.x, screen.y, renderSize * 0.15, 0, Math.PI * 2);
                    ctx.fillStyle = infra.renderColor || '#8B7355';
                    ctx.fill();
                }

                // Dotted line pattern for dirt roads
                if (infra.id === 'dirt_road') {
                    ctx.setLineDash([]);
                }
            } else if (infra.id === 'bridge') {
                // The bridge's glyph
                this.drawMapMarker(ctx, 'bridge', screen.x, screen.y - renderSize * 0.1, Math.max(10, renderSize * 0.32));
            } else if (infra.id === 'jetty') {
                // Timber landing stage reaching out toward the water
                let water = null;
                for (const n of Hex.neighbors(q, r)) {
                    const wq = Hex.wrapQ(n.q, world.width);
                    if (n.r < 0 || n.r >= world.height) continue;
                    const nTile = world.getTile(wq, n.r);
                    if (nTile && Infrastructure.COAST_WATER.includes(nTile.terrain.id)) { water = { q: wq, r: n.r }; break; }
                }
                if (water) {
                    const wPos = this.getHexPixelPos(water.q, water.r);
                    const wScreen = this.camera.worldToScreen(wPos.x, wPos.y);
                    const ex = screen.x + (wScreen.x - screen.x) * 0.55;
                    const ey = screen.y + (wScreen.y - screen.y) * 0.55;
                    ctx.strokeStyle = infra.renderColor || '#C8A165';
                    ctx.lineWidth = Math.max(3, renderSize * 0.16);
                    ctx.lineCap = 'butt';
                    ctx.beginPath();
                    ctx.moveTo(screen.x, screen.y);
                    ctx.lineTo(ex, ey);
                    ctx.stroke();
                }
                this.drawMapMarker(ctx, 'anchor', screen.x, screen.y, Math.max(9, renderSize * 0.26));
            } else if (infra.id === 'irrigation_channel') {
                // Draw irrigation - blue wavy lines
                ctx.strokeStyle = infra.renderColor || '#4FC3F7';
                ctx.lineWidth = (infra.renderWidth || 2) * this.camera.zoom;
                ctx.globalAlpha = 0.7;

                // Draw a small water channel pattern
                const s = renderSize * 0.3;
                ctx.beginPath();
                ctx.moveTo(screen.x - s, screen.y + renderSize * 0.25);
                ctx.quadraticCurveTo(screen.x - s * 0.5, screen.y + renderSize * 0.15, screen.x, screen.y + renderSize * 0.25);
                ctx.quadraticCurveTo(screen.x + s * 0.5, screen.y + renderSize * 0.35, screen.x + s, screen.y + renderSize * 0.25);
                ctx.stroke();
                ctx.globalAlpha = 1.0;

                // Small label
                if (this.camera.zoom > 0.8) {
                    drawIcon(ctx, 'droplet', screen.x, screen.y + renderSize * 0.45, Math.max(12, renderSize * 0.32), '#7fd3f7');
                }
            }

            // Reset alpha after construction dimming
            if (isUnderConstruction) {
                ctx.globalAlpha = 1.0;
                // Draw construction indicator
                this.drawMapMarker(ctx, 'hammer', screen.x, screen.y - renderSize * 0.3, Math.max(9, renderSize * 0.26));
                // ...and how far the work has come (systems/construction.js: workDone of constructionDaysTotal)
                const cTot = infra.constructionDaysTotal || 0;
                const cDone = Number.isFinite(infra.workDone) ? infra.workDone : cTot - (infra.constructionDaysLeft || 0);
                const cPct = cTot > 0 ? Math.max(0, Math.min(1, cDone / cTot)) : 0;
                const bw = renderSize * 0.6, bh = Math.max(2, renderSize * 0.06);
                const bx = screen.x - bw / 2, by = screen.y - renderSize * 0.1;
                ctx.fillStyle = 'rgba(0,0,0,0.6)';
                ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
                ctx.fillStyle = '#f0b35a';
                ctx.fillRect(bx, by, bw * cPct, bh);
            }

            // Draw infrastructure name label at higher zoom
            if (this.camera.zoom > 1.0) {
                const fsize = Math.max(8, 9 * this.camera.zoom);
                const font = `${fsize}px 'Cinzel', serif`;
                
                // Add to label queue with low priority
                const labelText = isUnderConstruction
                    ? `${infra.name} (${infra.constructionDaysLeft} work-days)`
                    : infra.name;
                this.addLabel(
                    labelText,
                    screen.x,
                    screen.y + renderSize * 0.55,
                    2, // Infrastructure has priority 2
                    {
                        font: font,
                        fillStyle: infra.renderColor || '#ccc',
                        shadowColor: 'rgba(0,0,0,0.7)',
                        textAlign: 'center',
                        textBaseline: 'top'
                    }
                );
            }
        });
    },

    /**
     * Render player built properties and religious buildings
     */
    renderBuiltStructures(ctx) {
        const world = this.world;
        const size = this.hexSize;

        // (only the hexes in view: a scan of every tile of the world, each frame, cost milliseconds)
        this.forEachTileInView(100, (tile, q, r) => {
            if (!tile.explored) return;
            // (an ended House's building stands for its new holder: player/heldProperties.js)
            const built = tile.playerProperty || (tile.heldProperties && tile.heldProperties[0]) || null;
            // (one its holder let go to ruin: only the ruin is left)
            const ruin = !built && !tile.religiousBuilding && !tile.settlement ? tile.heldRuin : null;
            const structure = built || tile.religiousBuilding || ruin;
            if (!structure) return;

            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            if (screen.x < -100 || screen.x > this.canvas.width + 100) return;
            if (screen.y < -100 || screen.y > this.canvas.height + 100) return;

            let imageName = '';

            // If there's a settlement, don't draw the structure sprite on top of it
            // Instead, maybe we could draw a small indicator badge, but for now just skip the sprite
            if (tile.settlement) {
                // Do nothing, let the settlement sprite be the main visual
            } else if (built) {
                switch (built.type) {
                    case 'farm':
                        const farmVars = ['farm00.png', 'farm01.png', 'farm02.png', 'farm03.png'];
                        imageName = farmVars[(q + r) % farmVars.length];
                        break;
                    case 'mine':
                        const mineVars = ['mine00.png', 'mine01.png', 'mine02.png', 'mine03.png'];
                        imageName = mineVars[(q + r) % mineVars.length];
                        break;
                    case 'workshop': imageName = 'smithy.png'; break;
                    case 'trading_post': imageName = 'inn.png'; break;
                    case 'logging_camp':
                        const loggingVars = ['forester_hut00.png', 'forester_hut01.png', 'forester_hut02.png'];
                        imageName = loggingVars[(q + r) % loggingVars.length];
                        break;
                    case 'pasture': imageName = 'buildings/pasture00_sheep.png'; break;
                    case 'grain_mill':
                    case 'windmill_building':
                    case 'water_mill_building': imageName = 'buildings/windmill00.png'; break;
                    case 'cattle_ranch': imageName = 'buildings/corral00_cows.png'; break;
                    case 'horse_ranch':
                    case 'stable': imageName = 'buildings/corral01.png'; break;
                    case 'hunting_lodge':
                    case 'forager_hut': imageName = `buildings/foresterHut0${(q + r) % 3}.png`; break;
                    case 'clay_pit': imageName = 'buildings/clayPit00.png'; break;
                    case 'scriptorium': imageName = 'buildings/scriptorium00.png'; break;
                    case 'apothecary': imageName = 'buildings/alchemistsLab00.png'; break;
                    case 'fletcher': imageName = 'buildings/archeryRange00.png'; break;
                    case 'bakery':
                    case 'smokehouse':
                    case 'butcher': imageName = 'buildings/cookhouse00.png'; break;
                    case 'forge':
                    case 'blacksmith': imageName = 'smithy.png'; break;
                    case 'brewery':
                    case 'tavern': imageName = 'inn.png'; break;
                }
            } else if (ruin) {
                imageName = tile.terrain && tile.terrain.id === 'forest' ? 'castleRuinForest.png' : tile.terrain && tile.terrain.id === 'swamp' ? 'castleRuinMarsh.png' : 'castleRuinDirt.png';
            } else if (tile.religiousBuilding) {
                switch (tile.religiousBuilding.type) {
                    case 'shrine': imageName = 'standingStones.png'; break;
                    case 'temple': imageName = 'temple.png'; break;
                    case 'monastery': imageName = 'elvenLodge.png'; break;
                }
            }

            const sprite = this.tileSprites.get(imageName);
            // (a held building gone to disrepair stands faded: player/heldProperties.js repair)
            const worn = built && built.held && Number.isFinite(built.held.repair) && built.held.repair < 0.5;
            if (sprite) {
                ctx.globalAlpha = worn ? 0.6 : 1.0;
                this.drawPlaceSprite(ctx, sprite, screen.x, screen.y, renderSize);
                ctx.globalAlpha = 1.0;
            } else {
                // Fallback glyph marker
                this.drawMapMarker(ctx, structure.icon || 'house', screen.x, screen.y + renderSize * HEX_FACE_DY, Math.max(10, renderSize * 0.36));
            }

            // Draw name label
            if (this.camera.zoom > 0.6) {
                const fsize = Math.max(9, 10 * this.camera.zoom);
                const font = `600 ${fsize}px 'Cinzel', serif`;
                
                // Add to label queue with low priority
                this.addLabel(
                    ruin ? `Ruins of the ${structure.name}` : worn ? `${structure.name} (in disrepair)` : structure.name,
                    screen.x,
                    screen.y + renderSize * 0.4,
                    3, // Built structures have priority 3
                    {
                        font: font,
                        fillStyle: '#ffffff',
                        shadowColor: 'rgba(0,0,0,0.8)',
                        textAlign: 'center',
                        textBaseline: 'top'
                    }
                );
            }
        });
    },

    /**
     * Render resources on tiles
     */
    renderResources(ctx) {
        if (!this.showResources || this.camera.zoom < 0.8) return; // Only show if enabled and at closer zoom

        const world = this.world;
        const size = this.hexSize;
        // Hexes already showing a building of their own (rural sites, estate farms, roadhouses)
        // (kept while the lists are the same: rebuilt only when a site, a farm or a roadhouse comes or goes)
        const W = world.width;
        const sites = Hinterland.sites(world);
        const fields = Estates.enabled() ? Estates.fieldHexes(world) : null;
        const inns = Hospitality.enabled() ? Hospitality._waysideSites(world) : null;
        let bh = this._builtHexes;
        if (!bh || bh.world !== world || bh.sites !== sites || bh.ns !== sites.length || bh.fields !== fields || bh.nf !== (fields ? fields.length : 0) || bh.inns !== inns || bh.ni !== (inns ? inns.length : 0)) {
            const set = new Set();
            for (const s of sites) set.add(s.r * W + s.q);
            if (fields) for (const f of fields) set.add(f.r * W + f.q);
            if (inns) for (const s of inns) set.add(s.r * W + s.q);
            bh = this._builtHexes = { world, sites, ns: sites.length, fields, nf: fields ? fields.length : 0, inns, ni: inns ? inns.length : 0, set };
        }
        const built = bh.set;

        // (only the hexes in view: a scan of every tile of the world, each frame, cost milliseconds)
        this.forEachTileInView(50, (tile, q, r) => {
            if (!tile.resource || !tile.visible) return; // Resources only visible when in LOS

            const pos = this.getHexPixelPos(q, r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            if (screen.x < -50 || screen.x > this.canvas.width + 50) return;
            if (screen.y < -50 || screen.y > this.canvas.height + 50) return;

            // The resource's glyph on a small struck plate, in the middle of
            // the hex's face — or down in its corner when a town, site or
            // building already stands there, so it doesn't cover it
            const occupied = tile.settlement || tile.improvement || tile.playerProperty || tile.religiousBuilding
                || tile.holySite || tile.culturalBuilding || built.has(r * W + q);
            const px = screen.x + (occupied ? renderSize * 0.35 : 0);
            const py = screen.y + renderSize * (occupied ? 0.35 : HEX_FACE_DY);
            // (the metals share glyphs: copper, silver and gold are told apart by their tint)
            const tint = ORE_TINT[tile.resource.id];
            this.drawMapMarker(ctx, tile.resource.icon || 'satchel', px, py, Math.max(10, renderSize * 0.27), tint ? { color: tint } : undefined);
        });
    },

    /**
     * Render movement path
     */
    /**
     * A surveyed line of works (ui/actionMenu/roadPlan.js): the route, and a
     * marker on each hex — green to build, pale already done or a town's
     * streets, red where this work can't go.
     */
    renderRoadPlan(ctx, plan) {
        const segs = plan && plan.segments;
        if (!segs || segs.length < 2) return;
        const z = this.camera.zoom;
        const s = this.hexSize * z;
        const pts = segs.map(h => {
            const pos = this.getHexPixelPos(h.q, h.r);
            const c = this.camera.worldToScreen(pos.x, pos.y);
            return { x: c.x, y: c.y + 0.13 * s, status: h.status };
        });
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = 'rgba(12, 10, 6, 0.6)';
        ctx.lineWidth = 7 * z;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(214, 190, 130, 0.9)';
        ctx.lineWidth = 3 * z;
        ctx.setLineDash([6 * z, 5 * z]);
        ctx.stroke();
        ctx.setLineDash([]);
        const fill = { build: '#6fd36a', has: '#d8c99a', town: '#d8c99a', blocked: '#e5603f' };
        for (const p of pts) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, (p.status === 'build' ? 0.16 : 0.11) * s, 0, Math.PI * 2);
            ctx.fillStyle = fill[p.status] || '#d8c99a';
            ctx.fill();
            ctx.lineWidth = 1.5 * z;
            ctx.strokeStyle = 'rgba(20, 16, 8, 0.85)';
            ctx.stroke();
        }
        ctx.restore();
    },

    renderPath(ctx, path) {
        if (!path || path.length < 2) return;

        const z = this.camera.zoom;
        const s = this.hexSize * z;
        // Hex visual centres (sprites sit a little below the grid point)
        const pts = path.map(h => {
            const pos = this.getHexPixelPos(h.q, h.r);
            const c = this.camera.worldToScreen(pos.x, pos.y);
            return { x: c.x, y: c.y + 0.13 * s };
        });

        // A smooth route: straight out of the start, curving through each step's midpoint
        const trace = () => {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length - 1; i++) {
                const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
            }
            const last = pts[pts.length - 1];
            ctx.lineTo(last.x, last.y);
        };

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Dark casing so the route reads over any terrain
        trace();
        ctx.strokeStyle = 'rgba(12, 10, 6, 0.55)';
        ctx.lineWidth = 6 * z;
        ctx.stroke();
        // Marching gold dashes, walking toward the destination
        trace();
        ctx.strokeStyle = 'rgba(255, 214, 110, 0.95)';
        ctx.lineWidth = 2.6 * z;
        ctx.setLineDash([9 * z, 7 * z]);
        ctx.lineDashOffset = -this.time * 22 * z;
        ctx.stroke();
        ctx.setLineDash([]);

        // A pip on each step along the way
        ctx.fillStyle = 'rgba(255, 233, 168, 0.9)';
        for (let i = 1; i < pts.length - 1; i++) {
            ctx.beginPath();
            ctx.arc(pts[i].x, pts[i].y, 2.6 * z, 0, Math.PI * 2);
            ctx.fill();
        }

        // Destination: a pulsing ring and a pin
        const d = pts[pts.length - 1];
        const pulse = (this.time * 0.9) % 1;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y + 0.15 * s, (0.2 + 0.35 * pulse) * s, (0.1 + 0.17 * pulse) * s, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 214, 110, ${(1 - pulse) * 0.8})`;
        ctx.lineWidth = 2 * z;
        ctx.stroke();
        const bob = Math.sin(this.time * 3) * 2 * z;
        const pinR = 0.17 * s;
        const py = d.y - 0.32 * s + bob;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y + 0.1 * s);
        ctx.quadraticCurveTo(d.x - pinR * 1.1, py + pinR * 0.6, d.x - pinR, py);
        ctx.arc(d.x, py, pinR, Math.PI, 0);
        ctx.quadraticCurveTo(d.x + pinR * 1.1, py + pinR * 0.6, d.x, d.y + 0.1 * s);
        ctx.fillStyle = '#f5c542';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 6 * z;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#7a5410';
        ctx.lineWidth = 1.2 * z;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(d.x, py, pinR * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = '#5a3c08';
        ctx.fill();
        ctx.restore();
    },

    /**
     * The route a right-click would take: a faint dotted line, and a crescent
     * moon where each day's strength runs out and you would camp.
     */
    renderRoutePreview(ctx, est) {
        const path = est && est.path;
        if (!path || path.length < 2) return;
        const z = this.camera.zoom;
        const s = this.hexSize * z;
        const at = (h) => {
            const pos = this.getHexPixelPos(h.q, h.r);
            const c = this.camera.worldToScreen(pos.x, pos.y);
            return { x: c.x, y: c.y + 0.13 * s };
        };
        const pts = path.map(at);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.strokeStyle = 'rgba(12, 10, 6, 0.4)';
        ctx.lineWidth = 4 * z;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 233, 168, 0.75)';
        ctx.lineWidth = 1.8 * z;
        ctx.setLineDash([3 * z, 5 * z]);
        ctx.stroke();
        ctx.setLineDash([]);
        // A crescent at each night's camp — part-way into a hex that takes days
        // to cross (a mountain: two camps on its slopes)
        for (const stop of est.stops || []) {
            let p = at(stop);
            if (stop.toQ != null && stop.t > 0) {
                const b = at({ q: stop.toQ, r: stop.toR });
                // (not across the world's seam, where the two ends lie a map apart)
                if (Math.abs(b.x - p.x) < 3 * s) p = { x: p.x + (b.x - p.x) * stop.t * 0.85, y: p.y + (b.y - p.y) * stop.t * 0.85 };
            }
            const r = 0.16 * s;
            const cy = p.y - 0.3 * s;
            ctx.beginPath();
            ctx.arc(p.x, cy, r, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(16, 20, 32, 0.85)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(p.x, cy, r * 0.7, 0, Math.PI * 2);
            ctx.fillStyle = '#ffe9a8';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(p.x + r * 0.35, cy - r * 0.15, r * 0.6, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(16, 20, 32, 1)';
            ctx.fill();
        }
        ctx.restore();
    },

    /**
     * Render reachable hex highlights
     */
    /**
     * A Map keyed "q,r" as a flat [q, r, value, ...], parsed once per map (the
     * reachable hexes are a new Map each time they change), not every frame.
     */
    _keyedCoords(map) {
        if (!this._keyedCoordsCache) this._keyedCoordsCache = new WeakMap();
        let e = this._keyedCoordsCache.get(map);
        if (!e || e.size !== map.size) {
            const list = [];
            for (const [key, v] of map) {
                const [q, r] = String(key).split(',').map(Number);
                list.push(q, r, v);
            }
            e = { size: map.size, list };
            this._keyedCoordsCache.set(map, e);
        }
        return e.list;
    },

    /**
     * fn(x, y, value) for each hex of a flat [q, r, value, ...] list whose grid point is on
     * screen (within pad px), at its screen point: camera.worldToScreen's sum, worked without
     * a point made per hex (a reach of days runs to thousands of hexes, most off screen).
     */
    _eachHexOnScreen(list, pad, fn) {
        const cam = this.camera;
        const z = cam.zoom;
        const hexW = Math.sqrt(3) * this.hexSize, rowH = hexW * 0.75;
        const cx = this.canvas.width / 2, cy = this.canvas.height / 2;
        const xMin = -pad, xMax = this.canvas.width + pad, yMin = -pad, yMax = this.canvas.height + pad;
        const wpw = cam.worldPixelWidth, half = wpw / 2;
        for (let i = 0; i < list.length; i += 3) {
            const q = list[i], r = list[i + 1];
            const y = cy + (r * rowH - cam.y) * z;
            if (y < yMin || y > yMax) continue;
            let dx = q * hexW + ((r % 2 === 0) ? hexW / 2 : 0) - cam.x;
            if (wpw > 0) {
                if (dx > half) dx -= wpw;
                if (dx < -half) dx += wpw;
            }
            const x = cx + dx * z;
            if (x < xMin || x > xMax) continue;
            fn(x, y, list[i + 2]);
        }
    },

    renderReachableHexes(ctx) {
        if (!this.reachableHexes) return;

        const size = this.hexSize;
        const pulse = Math.sin(this.time * 3) * 0.1 + 0.2;

        const yScaleR = Math.sqrt(3) / 2;

        // The days after today (Player.getReachableHexes → .days): a fainter
        // wash and the day's count, so a forest reads 1 and a mountain 3
        const later = this.reachableHexes.days;
        if (later && later.size) {
            const s = size * this.camera.zoom;
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `bold ${Math.max(9, Math.round(0.34 * s))}px sans-serif`;
            const L = this._keyedCoords(later);
            // One path per wash (tomorrow's, the days after), then the counts' discs and
            // numbers over them: the faces never overlap, so this is the hex-by-hex drawing
            // in a few fills (a fill per hex cost the map a millisecond with a long reach)
            const X = 0.866 * s;
            const face = (x, y) => {
                ctx.moveTo(x, y - 0.732 * s);
                ctx.lineTo(x + X, y - 0.305 * s);
                ctx.lineTo(x + X, y + 0.567 * s);
                ctx.lineTo(x, y + 1.000 * s);
                ctx.lineTo(x - X, y + 0.567 * s);
                ctx.lineTo(x - X, y - 0.305 * s);
                ctx.closePath();
            };
            const shown = [];
            this._eachHexOnScreen(L, 50, (x, y, d) => shown.push(x, y, d));
            for (const near of [true, false]) {
                ctx.beginPath();
                let any = false;
                for (let i = 0; i < shown.length; i += 3) {
                    if ((shown[i + 2] === 1) !== near) continue;
                    face(shown[i], shown[i + 1]);
                    any = true;
                }
                if (!any) continue;
                ctx.fillStyle = `rgba(245, 197, 66, ${Math.max(0.03, pulse * (near ? 0.45 : 0.22))})`;
                ctx.fill();
            }
            if (s >= 14 && shown.length) {
                ctx.fillStyle = 'rgba(16, 20, 32, 0.55)';
                ctx.beginPath();
                for (let i = 0; i < shown.length; i += 3) {
                    ctx.moveTo(shown[i] + 0.24 * s, shown[i + 1] + 0.13 * s);
                    ctx.arc(shown[i], shown[i + 1] + 0.13 * s, 0.24 * s, 0, Math.PI * 2);
                }
                ctx.fill();
                ctx.fillStyle = '#ffe9a8';
                for (let i = 0; i < shown.length; i += 3) ctx.fillText(String(shown[i + 2] + 1), shown[i], shown[i + 1] + 0.14 * s);
            }
            ctx.restore();
        }

        const R = this._keyedCoords(this.reachableHexes);
        const s = size * this.camera.zoom;
        const X = 0.866 * s;
        ctx.beginPath();
        let any = false;
        this._eachHexOnScreen(R, 50, (x, y) => {
            ctx.moveTo(x, y - 0.732 * s);
            ctx.lineTo(x + X, y - 0.305 * s);
            ctx.lineTo(x + X, y + 0.567 * s);
            ctx.lineTo(x, y + 1.000 * s);
            ctx.lineTo(x - X, y + 0.567 * s);
            ctx.lineTo(x - X, y - 0.305 * s);
            ctx.closePath();
            any = true;
        });
        if (any) {
            ctx.fillStyle = `rgba(245, 197, 66, ${pulse})`;
            ctx.fill();
        }
    },

    /**
     * Render hex highlight
     */
    renderHexHighlight(ctx, q, r, fillColor, strokeColor) {
        const size = this.hexSize;
        const pos = this.getHexPixelPos(q, r);
        const screen = this.camera.worldToScreen(pos.x, pos.y);
        const s = size * this.camera.zoom;
        const x = screen.x, y = screen.y;
        const X = 0.866 * s; // √3/2

        // Corner offsets measured from sprite pixel data (256×384 tile):
        //   Top (128,128), Upper corners (0/255,191), Lower corners (0/255,320), Bottom (128,383)
        // Converted to screen-space offsets from (cx, cy) in units of renderSize.
        const corners = [
            { x: x,     y: y - 0.732 * s },  // top
            { x: x + X, y: y - 0.305 * s },  // upper-right
            { x: x + X, y: y + 0.567 * s },  // lower-right
            { x: x,     y: y + 1.000 * s },  // bottom
            { x: x - X, y: y + 0.567 * s },  // lower-left
            { x: x - X, y: y - 0.305 * s },  // upper-left
        ];

        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < 6; i++) ctx.lineTo(corners[i].x, corners[i].y);
        ctx.closePath();

        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2 * this.camera.zoom;
        ctx.stroke();
    },

    /** The six sprite-measured corners of hex (q, r) on screen, inset by `inset` (0–1). */
    hexScreenCorners(q, r, inset = 0) {
        const pos = this.getHexPixelPos(q, r);
        const c = this.camera.worldToScreen(pos.x, pos.y);
        const s = this.hexSize * this.camera.zoom;
        const cy = c.y + 0.134 * s;  // visual centre of the sprite hex
        const k = 1 - inset;
        const raw = [[0, -0.732], [0.866, -0.305], [0.866, 0.567], [0, 1], [-0.866, 0.567], [-0.866, -0.305]];
        return raw.map(([dx, dy]) => ({ x: c.x + dx * s * k, y: cy + (dy - 0.134) * s * k }));
    },

    /** Hover: a fine light outline, softer over the uncharted. */
    renderHoverMark(ctx, q, r) {
        const row = this.world.tiles[r];
        const tile = row ? row[Hex.wrapQ(q, this.world.width)] : null;
        const charted = !tile || tile.explored;
        const pts = this.hexScreenCorners(q, r, 0.04);
        ctx.save();
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fillStyle = charted ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)';
        ctx.fill();
        ctx.setLineDash(charted ? [] : [4 * this.camera.zoom, 4 * this.camera.zoom]);
        ctx.strokeStyle = charted ? 'rgba(255,255,255,0.55)' : 'rgba(220,230,255,0.35)';
        ctx.lineWidth = 1.5 * this.camera.zoom;
        ctx.stroke();
        ctx.restore();
    },

    /** Selection: a breathing gold rim with corner brackets, like a cartographer's mark. */
    renderSelectionMark(ctx, q, r) {
        const z = this.camera.zoom;
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
        const pts = this.hexScreenCorners(q, r, 0.03);
        ctx.save();
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fillStyle = `rgba(245,197,66,${(0.08 + 0.06 * pulse).toFixed(3)})`;
        ctx.fill();
        ctx.shadowColor = 'rgba(245,197,66,0.8)';
        ctx.shadowBlur = (6 + 8 * pulse) * z;
        ctx.strokeStyle = 'rgba(255,214,110,0.9)';
        ctx.lineWidth = 2 * z;
        ctx.stroke();
        ctx.shadowBlur = 0;
        // Corner brackets just outside the rim
        const out = this.hexScreenCorners(q, r, -0.1 - 0.03 * pulse);
        ctx.strokeStyle = '#ffe9a8';
        ctx.lineWidth = 2.5 * z;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const p = out[i], a = out[(i + 5) % 6], b = out[(i + 1) % 6];
            const L = 0.22;
            ctx.moveTo(p.x + (a.x - p.x) * L, p.y + (a.y - p.y) * L);
            ctx.lineTo(p.x, p.y);
            ctx.lineTo(p.x + (b.x - p.x) * L, p.y + (b.y - p.y) * L);
        }
        ctx.stroke();
        ctx.restore();
    },
});
