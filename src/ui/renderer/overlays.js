// Renderer — overlays methods.
import { Renderer, HEX_FACE_DY } from './core.js';
import { Hex, Religion, Economy, Infrastructure, WorldUnit, Hinterland, Estates } from './_imports.js';
import { drawGlyph, drawIcon } from '../icons.js';
import { NpcPortrait } from '../npcPortrait.js';
import { drawMarkerPlate, fontPx, readableFont } from '../mapInk.js';
import { Quests } from '../../systems/quests.js';
import { Pirates } from '../../systems/pirates.js';
import { Hospitality } from '../../systems/hospitality.js';
import { RealmIntel } from '../../systems/realmIntel.js';
import { NamedLegacy } from '../../systems/namedLegacy.js';
import { Harrying } from '../../systems/harrying.js';
import { KingdomAI } from '../../world/kingdomAI.js';

/** Each unit type's glyph on its map token (ui/icons.js); unknown types keep their emoji. */
const UNIT_GLYPHS = {
    caravan: 'wagon', trade_caravan: 'wagon', raider: 'axe', patrol: 'helm', road_patrol: 'helm',
    settler: 'tent', ship: 'ship', trade_ship: 'ship', war_fleet: 'ship', pirate: 'skull',
    fishing_boat: 'boat', lord_party: 'crown', mercenary_band: 'swords', war_host: 'swords',
    lair_expedition: 'swords', pilgrim_group: 'chalice', smuggler: 'moon', refugee: 'sack',
    beast: 'paw', monster: 'claw', diplomatic_envoy: 'seal', courier_rider: 'horseshoe', rival_retinue: 'crown', cadet_retinue: 'crown',
    clan: 'fire', // a wandering clan's campfire of the Dawn of Man (world/dawn.js)
    migrants: 'sack', // families moving to a new town, refugees fleeing (systems/migration.js)
    peasant_host: 'fire', // the commons risen against their lord (systems/peasantRevolts.js)
};

/** Token metal by allegiance: rim/glyph colour and the enamel behind it. */
const TOKEN_METALS = {
    hostile: { rim: '#e8604f', hi: '#4a1414', lo: '#1a0606' },
    merchant: { rim: '#ecc56e', hi: '#3a2f18', lo: '#140f06' },
    royal: { rim: '#ffe08a', hi: '#43301a', lo: '#170e05' },
    watch: { rim: '#8fb8ea', hi: '#1d2c48', lo: '#080e1a' },
    settler: { rim: '#a9da70', hi: '#203317', lo: '#081106' },
    common: { rim: '#e6dcc4', hi: '#2a2e3a', lo: '#0c0e14' },
    rival: { rim: '#d89a4a', hi: '#4a1f1f', lo: '#180808' },
    kin: { rim: '#a8d68a', hi: '#22381c', lo: '#0a1408' },
};

function unitMetal(unit) {
    if (WorldUnit.isHostile(unit)) return TOKEN_METALS.hostile;
    // (ordinary road folk name their own: systems/roadTraffic.js)
    if (unit.metal && TOKEN_METALS[unit.metal]) return TOKEN_METALS[unit.metal];
    switch (unit.type) {
        case 'caravan': case 'trade_caravan': case 'ship': case 'trade_ship': case 'courier_rider': return TOKEN_METALS.merchant;
        case 'lord_party': return TOKEN_METALS.royal;
        case 'rival_retinue': return TOKEN_METALS.rival;
        case 'cadet_retinue': return TOKEN_METALS.kin; // a cadet branch of the House (systems/cadetBranches.js)
        case 'patrol': case 'road_patrol': case 'war_fleet': return TOKEN_METALS.watch;
        case 'settler': case 'clan': return TOKEN_METALS.settler;
        default: return TOKEN_METALS.common;
    }
}

Object.assign(Renderer.prototype, {
    /**
     * A realm's army or chests as the player knows them, for the map modes
     * (systems/realmIntel.js): the figure for an insider, the rumour's floor
     * for one who knows of the realm, null (unshaded) otherwise. Worked out
     * once a day per realm: the overlays ask for every hex.
     */
    _seenRealm(k, kind) {
        const day = (this.world && this.world.day) || 0;
        if (!this._intelCache || this._intelCache.day !== day || this._intelCache.player !== this.player) this._intelCache = { day, player: this.player, v: {} };
        const key = `${kind}:${k.id}`;
        if (key in this._intelCache.v) return this._intelCache.v[key];
        const p = this.player;
        const knows = !p || typeof p.knowsAbout !== 'function' || p.knowsAbout(k.id, kind === 'military' ? 'military' : 'economy');
        const v = !p ? (kind === 'military' ? k.military : k.treasury)
            : RealmIntel.seen(p, this.world, k, kind === 'military' ? 'military' : 'books', kind === 'military' ? 'military' : 'treasury', kind === 'military' ? k.military : k.treasury, knows).value;
        this._intelCache.v[key] = v;
        return v;
    },

    /**
     * Render the player character
     */
    renderPlayer(ctx) {
        const size = this.hexSize;
        let pixelPos = this.getHexPixelPos(this.player.q, this.player.r);
        // Camped part-way across a hex that takes days (a mountain): drawn on the way
        const cross = typeof this.player.crossingProgress === 'function' ? this.player.crossingProgress() : 0;
        if (cross > 0 && this.player.crossing) {
            const to = this.getHexPixelPos(this.player.crossing.q, this.player.crossing.r);
            if (Math.abs(to.x - pixelPos.x) < size * 4) {
                const t = cross * 0.8;
                pixelPos = { x: pixelPos.x + (to.x - pixelPos.x) * t, y: pixelPos.y + (to.y - pixelPos.y) * t };
            }
        }
        const screen = this.camera.worldToScreen(pixelPos.x, pixelPos.y);
        const renderSize = size * this.camera.zoom;
        const isDead = !!this.player._isDead;

        // Player glow
        const glowPulse = Math.sin(this.time * 2) * 0.2 + 0.4;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, renderSize * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = isDead
            ? `rgba(200, 30, 30, ${glowPulse * 0.2})`
            : `rgba(255, 255, 255, ${glowPulse * 0.15})`;
        ctx.fill();

        // Player circle
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, renderSize * 0.38, 0, Math.PI * 2);
        ctx.fillStyle = isDead ? '#2e0a0a' : '#1a1a2e';
        ctx.fill();
        ctx.strokeStyle = isDead ? '#aa3333' : '#ffffff';
        ctx.lineWidth = 2.5 * this.camera.zoom;
        ctx.stroke();

        // The player: their own character's bust in the disc (a glyph at sea,
        // in death, or while the sprites load)
        const discR = renderSize * 0.38;
        const glyphSize = Math.max(14, renderSize * 0.5);
        if (isDead) {
            drawIcon(ctx, 'skull', screen.x, screen.y, glyphSize, '#e8604f', 2);
        } else if (this.player.boardedShip) {
            drawIcon(ctx, 'ship', screen.x, screen.y, glyphSize, '#ffe08a', 2);
        } else if (this.player.riverBoat && this.player.riverBoat.aboard) {
            // Aboard a river boat of your own (systems/riverBoats.js)
            drawIcon(ctx, 'boat', screen.x, screen.y, glyphSize, '#bfe7ff', 2);
        } else if (!this._drawPlayerBust(ctx, screen.x, screen.y, discR)) {
            drawIcon(ctx, 'person', screen.x, screen.y, glyphSize, '#f4efe4', 2);
        }

        // The realm's household guard riding with you (player/realmEscort.js): a small token in the
        // realm's colours at your shoulder, the men counted beside it
        const guard = !isDead && this.player.realmEscort && this.player.realmEscort.guard;
        if (guard && !this.player.boardedShip) {
            const k = this.world && typeof this.world.getKingdom === 'function' ? this.world.getKingdom(guard.kingdomId) : null;
            const men = (this.player.army || []).reduce((s, u) => s + (u && u.realmGuard != null ? (u.strength || 0) : 0), 0);
            if (men > 0) {
                const gr = Math.max(6, renderSize * 0.17);
                const gx = screen.x + renderSize * 0.42, gy = screen.y + renderSize * 0.22;
                ctx.beginPath();
                ctx.arc(gx, gy, gr, 0, Math.PI * 2);
                ctx.fillStyle = (k && k.color) || '#43301a';
                ctx.fill();
                ctx.strokeStyle = '#ffe08a';
                ctx.lineWidth = 1.5 * this.camera.zoom;
                ctx.stroke();
                drawIcon(ctx, 'helm', gx, gy, gr * 1.35, '#fff6d8', 1.6);
                if (this.camera.zoom > 0.6) {
                    ctx.save();
                    ctx.font = `700 ${Math.max(8, gr * 0.95)}px 'Inter', sans-serif`;
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'middle';
                    ctx.lineWidth = 3;
                    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
                    ctx.strokeText(String(men), gx + gr + 2, gy);
                    ctx.fillStyle = '#ffe08a';
                    ctx.fillText(String(men), gx + gr + 2, gy);
                    ctx.restore();
                }
            }
        }

        // Plumbob above player on world map
        if (isDead) {
            this._drawWorldDeadPlumbob(ctx, screen.x, screen.y - renderSize * 0.55, renderSize);
        } else {
            this._drawWorldPlumbob(ctx, screen.x, screen.y - renderSize * 0.55, renderSize);
        }

        // Direction indicator / name
        if (this.camera.zoom > 0.7) {
            const fsize = Math.max(9, 11 * this.camera.zoom);
            const font = `700 ${fsize}px 'Inter', sans-serif`;
            // Standing in a town: its name plaque sits under the hex (renderer/features.js),
            // so your name goes below it rather than over it (you could not tell where you were)
            const here = this.world && typeof this.world.getTile === 'function' ? this.world.getTile(this.player.q, this.player.r) : null;
            // (the plaque's height as renderer/features.js draws it: its font, grown for reading)
            const tl = here && here.settlement ? ({ capital: 13, town: 11, village: 10 }[here.settlement.type] || 9) : 0;
            const townPx = tl ? fontPx(readableFont(`700 ${Math.max(tl, tl * 1.2 * this.camera.zoom)}px 'Cinzel', serif`)) : 0;
            const nameY = tl && this.camera.zoom > 0.4
                ? screen.y + renderSize * 0.45 + townPx * 1.3 + (this.labelPadding || 5) * 2 + 2
                : screen.y + renderSize * 0.55;

            // Add to label queue with highest priority
            this.addLabel(
                isDead ? 'Dead' : this.player.name,
                screen.x,
                nameY,
                10,
                {
                    font: font,
                    fillStyle: isDead ? '#aa3333' : '#ffffff',
                    shadowColor: 'rgba(0,0,0,0.6)',
                    textAlign: 'center',
                    textBaseline: 'top'
                }
            );
        }
    },

    /**
     * Render the player's ships that are waiting somewhere — anchored offshore
     * after rowing ashore, or docked. The boarded ship is drawn as the player
     * icon itself, and ships under construction or sailing alone are skipped.
     */
    renderPlayerShips(ctx) {
        const ships = this.player.ships || [];
        const renderSize = this.hexSize * this.camera.zoom;
        for (const ship of ships) {
            if (ship.id === this.player.boardedShip) continue;
            if (ship.status !== 'anchored' && ship.status !== 'docked') continue;

            const pos = this.getHexPixelPos(ship.q, ship.r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            // Docked ships sit beside the settlement icon; anchored ones own their hex
            const anchored = ship.status === 'anchored';
            const x = anchored ? screen.x : screen.x + renderSize * 0.42;
            const y = anchored ? screen.y : screen.y + renderSize * 0.3;
            const r = renderSize * (anchored ? 0.34 : 0.24);

            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(16, 32, 56, 0.85)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(245,197,66,0.8)';
            ctx.lineWidth = 1.5 * this.camera.zoom;
            ctx.stroke();

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (!drawGlyph(ctx, 'ship', x, y, r * 1.35, '#ffe08a', 2)) {
                ctx.font = `${Math.max(10, r * 1.4)}px serif`;
                ctx.fillText('⛵', x, y);
            }
            if (anchored) {
                this.drawMapMarker(ctx, 'anchor', x + r * 0.8, y + r * 0.7, Math.max(7, r * 0.42));
            }

            if (anchored && this.camera.zoom > 0.7) {
                this.addLabel(ship.name, x, y + r + 2, 5, {
                    font: `600 ${Math.max(8, 10 * this.camera.zoom)}px 'Inter', sans-serif`,
                    fillStyle: '#f5c542',
                    shadowColor: 'rgba(0,0,0,0.6)',
                    textAlign: 'center',
                    textBaseline: 'top',
                });
            }
        }
    },

    /**
     * Draw a Sims plumbob (green diamond) above the player on the world map
     */
    _drawWorldPlumbob(ctx, x, topY, renderSize) {
        const size = Math.max(5, renderSize * 0.2);
        const now = performance.now() / 1000;
        const bob = Math.sin(now * 2.5) * size * 0.25;
        const cy = topY + bob;

        ctx.save();
        const glowAlpha = 0.25 + Math.sin(now * 3) * 0.1;
        ctx.shadowColor = `rgba(46, 204, 113, ${glowAlpha + 0.3})`;
        ctx.shadowBlur = size * 1.2;

        ctx.beginPath();
        ctx.moveTo(x, cy - size);
        ctx.lineTo(x + size * 0.6, cy);
        ctx.lineTo(x, cy + size);
        ctx.lineTo(x - size * 0.6, cy);
        ctx.closePath();

        const grad = ctx.createLinearGradient(x, cy - size, x, cy + size);
        grad.addColorStop(0, '#5dfc8a');
        grad.addColorStop(0.45, '#2ecc71');
        grad.addColorStop(1, '#1a9c52');
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    },

    /**
     * Draw a red "dead" plumbob — static, no bob — on the world map.
     */
    _drawWorldDeadPlumbob(ctx, x, topY, renderSize) {
        const size = Math.max(5, renderSize * 0.2);
        ctx.save();
        ctx.shadowColor = 'rgba(200, 30, 30, 0.6)';
        ctx.shadowBlur = size * 1.5;

        ctx.beginPath();
        ctx.moveTo(x, topY - size);
        ctx.lineTo(x + size * 0.6, topY);
        ctx.lineTo(x, topY + size);
        ctx.lineTo(x - size * 0.6, topY);
        ctx.closePath();

        const grad = ctx.createLinearGradient(x, topY - size, x, topY + size);
        grad.addColorStop(0, '#ff4444');
        grad.addColorStop(0.45, '#cc2222');
        grad.addColorStop(1, '#881111');
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    },

    /**
     * Get hex at screen position
     */
    getHexAtScreen(screenX, screenY) {
        const worldPos = this.camera.screenToWorld(screenX, screenY);

        const size = this.hexSize;
        const hexWidth = Math.sqrt(3) * size;
        // Reverting to 0.75 width spacing (perspective view) to match tiles
        const rowHeight = hexWidth * 0.75;

        // Estimate row and column
        const approxR = Math.round(worldPos.y / rowHeight);
        const approxQ = Math.round(worldPos.x / hexWidth);

        let bestHex = null;
        let minDistSq = Infinity;

        // Check neighborhood (R-1 to R+1, Q-1 to Q+1)
        for (let r = approxR - 1; r <= approxR + 1; r++) {
            for (let q = approxQ - 1; q <= approxQ + 1; q++) {
                // Check bounds (rows do not wrap)
                if (r < 0 || r >= this.world.height) continue;

                // Wrap Q
                const wq = Hex.wrapQ(q, this.world.width);

                // Get EXACT center of this candidate hex
                // We use the raw 'q' here to calculate position in unwrapped world space close to mouse
                const px = q * hexWidth + ((r % 2 === 0) ? hexWidth / 2 : 0);
                const py = r * rowHeight;

                const distSq = (worldPos.x - px) ** 2 + (worldPos.y - py) ** 2;

                if (distSq < minDistSq) {
                    minDistSq = distSq;
                    bestHex = { q: wq, r: r };
                }
            }
        }

        return bestHex;
    },

    /**
     * Dim a hex color string
     */
    dimColor(colorStr, factor) {
        // Parse hex color
        const hex = colorStr.replace('#', '');
        const r = Math.floor(parseInt(hex.substr(0, 2), 16) * factor);
        const g = Math.floor(parseInt(hex.substr(2, 2), 16) * factor);
        const b = Math.floor(parseInt(hex.substr(4, 2), 16) * factor);
        return `rgb(${r},${g},${b})`;
    },

    /**
     * Render rivers
     */
    renderRivers(ctx) {
        // Rivers are now rendered as overlays in renderHexGrid
    },

    /**
     * Render dynamic world units
     */
    /**
     * Falsehoods from doctored or propaganda maps the player has read
     * (player.mapDeceptions): drawn faintly on hexes the player can't see,
     * gone once they look for themselves (Cartography.exposeDeceptions).
     */
    renderMapDeceptions(ctx) {
        const decs = this.player && this.player.mapDeceptions;
        if (!decs || !this.world) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const d of Object.values(decs)) {
            const tile = this.world.getTile(d.q, d.r);
            if (!tile || tile.visible) continue;
            const pos = this.getHexPixelPos(d.q, d.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -60 || s.x > this.canvas.width + 60 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            ctx.globalAlpha = 0.7;
            if (d.type === 'settlement') {
                this.drawMapMarker(ctx, 'house', s.x, s.y, Math.max(11, size * 0.38));
                if (z > 0.6) {
                    this.drawMapText(ctx, d.false_settlement, s.x, s.y + size * 0.75, { size: 11 * z, color: 'rgba(240, 220, 170, 0.95)' });
                }
            } else if (d.type === 'path') {
                ctx.strokeStyle = 'rgba(190, 150, 90, 0.8)';
                ctx.lineWidth = Math.max(1.5, 3 * z);
                ctx.setLineDash([4 * z, 3 * z]);
                ctx.beginPath();
                ctx.moveTo(s.x - size * 0.6, s.y);
                ctx.lineTo(s.x + size * 0.6, s.y);
                ctx.stroke();
                ctx.setLineDash([]);
            } else if (d.type === 'terrain') {
                const icon = { forest: 'tree', mountains: 'mountain', swamp: 'wheat', desert: 'sun' }[d.false_terrain] || 'help';
                drawIcon(ctx, icon, s.x, s.y, Math.max(14, size * 0.55), 'rgba(240, 220, 170, 0.95)', 2);
            } else if (d.type === 'false_border') {
                const k = this.world.getKingdom(d.claimedKingdom);
                ctx.fillStyle = (k && k.color) || 'rgba(200, 60, 60, 1)';
                ctx.globalAlpha = 0.22;
                ctx.beginPath();
                ctx.arc(s.x, s.y, size * 0.8, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    },

    /**
     * Places on no map until found (player.discovery, systems/discovery.js):
     * found places with their name, a faint ❔ where a chart or rumour points.
     */
    renderDiscoveries(ctx) {
        const st = this.player && this.player.discovery;
        if (!st || !Array.isArray(st.sites) || !this.world) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        const ICON = { island: 'island', cove: 'wave', valley: 'mountain', reef: 'shell' };
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const site of st.sites) {
            let q = site.q;
            let r = site.r;
            let icon = ICON[site.kind] || 'help';
            if (!site.known) {
                if (!site.hint) continue;
                icon = 'help';
                if (site.hint === 'rumoured') { q = site.hintQ; r = site.hintR; }
            }
            const pos = this.getHexPixelPos(q, r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -60 || s.x > this.canvas.width + 60 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            ctx.globalAlpha = site.known ? 1 : 0.6;
            this.drawMapMarker(ctx, icon, s.x + size * 0.35, s.y - size * 0.35, Math.max(10, size * 0.3));
            if (site.known && z > 0.6) {
                this.drawMapText(ctx, site.name, s.x, s.y + size * 0.8, {
                    size: 11 * z,
                    color: site.claim && site.claim.by === 'player' ? 'rgba(160, 230, 160, 1)' : 'rgba(240, 220, 170, 1)',
                });
            }
        }
        ctx.restore();
    },

    /**
     * Where the active quests point next (systems/npcTasks.js markers): a
     * gold quest plate on the hex with a slow pulsing ring, and the target's
     * name — the ruin to search, the band to run down, the person to see,
     * the giver to go back to.
     */
    renderQuestMarkers(ctx) {
        if (!this.player || !this.world || !this.player.quests) return;
        const marks = Quests.taskMarkers(this.player, this.world);
        if (!marks.length) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        const pulse = 0.55 + 0.45 * Math.sin((typeof performance !== 'undefined' ? performance.now() : 0) / 450);
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const m of marks) {
            const pos = this.getHexPixelPos(m.q, m.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -60 || s.x > this.canvas.width + 60 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            ctx.globalAlpha = 0.35 + 0.4 * pulse;
            ctx.strokeStyle = 'rgba(245, 197, 66, 1)';
            ctx.lineWidth = Math.max(1.5, 2.2 * z);
            ctx.beginPath();
            ctx.arc(s.x, s.y, size * (0.62 + 0.08 * pulse), 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
            this.drawMapMarker(ctx, m.icon || 'scroll', s.x - size * 0.38, s.y - size * 0.42, Math.max(9, size * 0.26), { rim: '#f5c542', color: '#ffe9a8' });
            if (z > 0.55 && m.label) {
                this.drawMapText(ctx, m.label, s.x, s.y - size * 0.95, { size: 10.5 * z, color: 'rgba(255, 226, 140, 1)' });
            }
        }
        ctx.restore();
    },

    /**
     * Outlaw lairs the player knows of (player.outlawLairs, systems/outlawLairs.js):
     * the lair's icon with a red ring scaled by notoriety, its name and chief;
     * a faint ❔ where tavern talk places a lair not yet found; a gold ring
     * round a lair under a bargain (tribute or partnership).
     */
    renderOutlawLairs(ctx) {
        const st = this.player && this.player.outlawLairs;
        if (!st || !Array.isArray(st.lairs) || !this.world) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        const ICON = { bandit_camp: 'tent', smugglers_den: 'anchor', deserter_fort: 'ruin', cultist_grotto: 'candle', beast_den: 'paw' };
        const day = this.world.day || 0;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const lair of st.lairs) {
            if (!lair || lair.status !== 'active' || !(lair.known || lair.rumoured)) continue;
            const q = lair.known ? lair.q : lair.hintQ;
            const r = lair.known ? lair.r : lair.hintR;
            const pos = this.getHexPixelPos(q, r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -60 || s.x > this.canvas.width + 60 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            if (!lair.known) {
                ctx.globalAlpha = 0.6;
                this.drawMapMarker(ctx, 'help', s.x, s.y, Math.max(10, size * 0.3), { rim: '#e8604f', color: '#ffb8a8' });
                ctx.globalAlpha = 1;
                continue;
            }
            const bargain = lair.allied || (lair.tribute && lair.tribute.until >= day);
            const n = Math.max(0, Math.min(100, lair.notoriety || 0));
            ctx.globalAlpha = 0.85;
            ctx.strokeStyle = bargain ? 'rgba(230, 190, 60, 0.9)' : `rgba(${150 + Math.round(n)}, 40, 30, 0.9)`;
            ctx.lineWidth = Math.max(1.5, (1.5 + n / 40) * z);
            ctx.beginPath();
            ctx.arc(s.x, s.y, size * 0.7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
            this.drawMapMarker(ctx, ICON[lair.kind] || 'tent', s.x, s.y, Math.max(11, size * 0.36),
                bargain ? { rim: '#f5c542', color: '#ffe08a' } : { rim: '#e8604f', color: '#ffb8a8' });
            if (z > 0.55) {
                this.drawMapText(ctx, lair.name, s.x, s.y + size * 0.85, {
                    size: 11 * z, color: bargain ? 'rgba(240, 215, 130, 1)' : 'rgba(255, 170, 150, 1)',
                });
                if (z > 0.9 && lair.leader) {
                    this.drawMapText(ctx, lair.leader.slain ? 'leaderless' : lair.leader.name, s.x, s.y + size * 0.85 + Math.max(14, 13 * z), {
                        size: 10 * z, weight: 500, family: 'body', color: 'rgba(225, 205, 195, 1)',
                    });
                }
            }
        }
        ctx.restore();
    },

    /**
     * Pirate havens the player knows of (player.seaRoving, systems/pirates.js
     * mapMarkers): an island plate in a black-and-red ring with the haven's
     * name and the captains who sail from it (greyed while the hoard refills
     * after a raid), and a faint skull where a captain was last sighted.
     */
    renderPirateHavens(ctx) {
        if (!this.player || !this.player.seaRoving || !this.world) return;
        const marks = Pirates.mapMarkers(this.player, this.world);
        if (!marks.length) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const m of marks) {
            const pos = this.getHexPixelPos(m.q, m.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -60 || s.x > this.canvas.width + 60 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            if (m.kind === 'sighting') {
                ctx.globalAlpha = 0.55;
                this.drawMapMarker(ctx, 'skull', s.x + size * 0.3, s.y - size * 0.3, Math.max(9, size * 0.26), { rim: '#c9c2b4', color: '#efe6d2' });
                ctx.globalAlpha = 1;
                if (z > 0.9) this.drawMapText(ctx, m.name, s.x, s.y + size * 0.75, { size: 9.5 * z, weight: 500, family: 'body', color: 'rgba(220, 210, 195, 0.9)' });
                continue;
            }
            ctx.globalAlpha = m.raidable ? 0.9 : 0.5;
            ctx.strokeStyle = 'rgba(20, 16, 14, 0.9)';
            ctx.lineWidth = Math.max(3, 4 * z);
            ctx.beginPath();
            ctx.arc(s.x, s.y, size * 0.7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(200, 50, 40, 0.95)';
            ctx.lineWidth = Math.max(1.2, 1.6 * z);
            ctx.setLineDash([size * 0.18, size * 0.12]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = m.raidable ? 1 : 0.6;
            this.drawMapMarker(ctx, 'island', s.x, s.y, Math.max(11, size * 0.36), { rim: '#c8322a', color: '#f2e2c4' });
            ctx.globalAlpha = 1;
            if (z > 0.55) {
                this.drawMapText(ctx, m.name, s.x, s.y + size * 0.85, { size: 11 * z, color: 'rgba(255, 175, 150, 1)' });
                if (z > 0.9 && m.captains.length) {
                    this.drawMapText(ctx, m.captains.map(c => c.name).join(', '), s.x, s.y + size * 0.85 + Math.max(14, 13 * z), {
                        size: 10 * z, weight: 500, family: 'body', color: 'rgba(225, 205, 195, 1)',
                    });
                }
            }
        }
        ctx.restore();
    },

    /**
     * Regions and seas named after a House (systems/namedLegacy.js): the name in
     * wide italic letters over the place, where its anchor hex is explored.
     */
    renderNamedPlaces(ctx) {
        if (!this.world) return;
        const z = this.camera.zoom;
        if (z < 0.3) return;
        const labels = NamedLegacy.mapLabels(this.world);
        if (!labels.length) return;
        for (const p of labels) {
            const tile = this.world.getTile(p.q, p.r);
            if (!tile || !tile.explored) continue;
            const pos = this.getHexPixelPos(p.q, p.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -200 || s.x > this.canvas.width + 200 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            this.drawMapText(ctx, p.name, s.x, s.y, {
                size: Math.max(11, 15 * z), weight: 600, alpha: 0.85,
                color: p.kind === 'sea' ? 'rgba(190, 220, 245, 0.95)' : 'rgba(245, 228, 180, 0.95)',
            });
        }
    },

    /**
     * Where a roadhouse's buildings stand on its hex: the variant (a hash of
     * the hex), maybe mirrored, and the group's shift in hex radii, chosen so
     * the buildings' ground stands clear of the road and the river crossing
     * the hex (each a line from the centre to the edge it leaves by) and
     * inside the hex, as near the centre as that allows; set back behind the
     * road on a tie. Worked out once per site, when its sprites have loaded,
     * and kept (null until then).
     */
    _roadhouseLayout(site, tile) {
        if (!this._rhLayouts || this._rhLayoutsWorld !== this.world) {
            this._rhLayouts = new Map();
            this._rhLayoutsWorld = this.world;
        }
        const key = site.q * 100003 + site.r;
        let L = this._rhLayouts.get(key);
        if (L && L.links === tile.roadLinks) return L;
        const variants = Hospitality.config().wayside.sprites;
        if (!Array.isArray(variants) || !variants.length) {
            L = { variant: null, ox: 0, oy: 0, links: tile.roadLinks };
            this._rhLayouts.set(key, L);
            return L;
        }
        const base = variants[((site.q * 7 + site.r * 13) >>> 0) % variants.length];
        const layers = (Array.isArray(base) ? base : [base]).map(raw => (typeof raw === 'string' ? { img: raw } : raw));
        // Each building's ground: the lower part of its image, in hex radii
        const px = Math.sqrt(3) / 256;
        const boxes = [];
        for (const l of layers) {
            const img = l.img ? this.lazySprite(l.img) : null;
            if (!img) return null;
            const w = img.width * px * (l.s || 1), h = img.height * px * (l.s || 1);
            const y = l.y != null ? l.y : 0.5;
            // (a small prop — the sign — may stand on the verge, just not in the middle of the road)
            boxes.push({ x: l.x || 0, w: w * 0.45, y0: y - h * 0.4, y1: y, prop: w < 0.3 });
        }
        // The road's and river's lines out of the hex, sampled as points
        const world = this.world;
        const nb = Hex.neighbors(site.q, site.r);
        const c = this.getHexPixelPos(site.q, site.r);
        const pts = [];
        const addDirs = (dirs) => {
            for (const i of dirs) {
                const p = this.getHexPixelPos(nb[i].q, nb[i].r);
                const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy) || 1;
                for (let k = 0; k <= 8; k++) pts.push((dx / d) * 0.9 * k / 8, (dy / d) * 0.9 * k / 8);
            }
        };
        if (this.roadDirections) addDirs(this.roadDirections(tile, site.q, site.r, world.width, world.height));
        if (tile.hasRiver && this.riverDirections) addDirs(this.riverDirections(tile, site.q, site.r, world.width, world.height));
        let best = null, bestScore = -Infinity;
        for (const m of [1, -1]) {
            for (let oy = -0.55; oy <= 0.451; oy += 0.05) {
                for (let ox = -0.5; ox <= 0.501; ox += 0.05) {
                    let clear = 1, propClear = 1, out = 0;
                    for (const b of boxes) {
                        const x0 = m * b.x + ox - b.w, x1 = m * b.x + ox + b.w, y0 = b.y0 + oy, y1 = b.y1 + oy;
                        for (let k = 0; k < pts.length; k += 2) {
                            const ex = Math.max(x0 - pts[k], 0, pts[k] - x1), ey = Math.max(y0 - pts[k + 1], 0, pts[k + 1] - y1);
                            const d = Math.hypot(ex, ey);
                            if (b.prop) { if (d < propClear) propClear = d; } else if (d < clear) clear = d;
                        }
                        out = Math.max(out, Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), y1) - 0.84, Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), y0) - 0.84);
                    }
                    const score = Math.min(clear, 0.14) * 3 - (propClear < 0.03 ? 0.1 : 0) - Math.max(0, out) * 4 - Math.hypot(ox, oy) * 0.25 - (oy > 0 ? 0.08 : 0) - (m < 0 ? 0.005 : 0);
                    if (score > bestScore) { bestScore = score; best = { m, ox, oy }; }
                }
            }
        }
        const variant = best.m > 0 ? layers : layers.map(l => ({ ...l, x: -(l.x || 0) }));
        L = { variant, ox: best.ox, oy: best.oy, links: tile.roadLinks };
        this._rhLayouts.set(key, L);
        return L;
    },

    /**
     * May a roadhouse's buildings be drawn on this hex? Not where the hex
     * already shows a building (the player's, a shrine, a rural site, an
     * estate's farm, a ruin or other place of note): there it keeps its marker.
     * Asked again once a day (kept as day * 2 + answer, per hex).
     */
    _roadhouseDrawn(tile, q, r) {
        if (!tile) return false;
        const world = this.world, day = world.day || 0;
        if (!this._rhDrawn || this._rhDrawnWorld !== world) {
            this._rhDrawn = new Map();
            this._rhDrawnWorld = world;
        }
        const key = q * 100003 + r;
        const memo = this._rhDrawn.get(key);
        if (memo !== undefined && Math.floor(memo / 2) === day) return memo % 2 === 1;
        const ok = !(tile.settlement || tile.playerProperty || tile.religiousBuilding || tile.improvement || tile.holySite || tile.culturalBuilding)
            && !Hinterland.siteAt(world, q, r)
            && !(Estates.enabled() && Estates.fieldAt(world, q, r));
        this._rhDrawn.set(key, day * 2 + (ok ? 1 : 0));
        return ok;
    },

    /**
     * Roadhouses on the open road (systems/hospitality.js), drawn as buildings
     * at the settlements' scale (variants in data/hospitality.json
     * config.wayside.sprites): a timbered house, a stable or barn, the inn's
     * hanging sign, set to the side of the road. Called with the rural sites,
     * beneath the towns, the path and the units.
     */
    renderRoadhouseBuildings(ctx) {
        if (!this.world || !Hospitality.enabled()) return;
        const sites = Hospitality._waysideSites(this.world);
        if (!sites.length) return;
        const rs = this.hexSize * this.camera.zoom;
        const pad = rs * 1.5;
        const cw = this.canvas.width, ch = this.canvas.height;
        for (const site of sites) {
            const tile = this.world.getTile(site.q, site.r);
            if (!tile || !tile.explored) continue;
            const pos = this.getHexPixelPos(site.q, site.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -pad || s.x > cw + pad || s.y < -pad || s.y > ch + pad) continue;
            if (!this._roadhouseDrawn(tile, site.q, site.r)) continue;
            const L = this._roadhouseLayout(site, tile);
            if (L && L.variant) this.drawSpriteVariant(ctx, L.variant, s.x + L.ox * rs, s.y + L.oy * rs, rs);
        }
    },

    /**
     * Roadhouses' names when zoomed in, under the buildings; a bed on a small
     * plate only where no building is drawn (the hex is the player's, or a
     * rural site's, or its sprites are still loading or none are given).
     */
    renderRoadhouses(ctx) {
        if (!this.world || !Hospitality.enabled()) return;
        const z = this.camera.zoom;
        if (z < 0.45) return;
        const sites = Hospitality._waysideSites(this.world);
        if (!sites.length) return;
        const size = this.hexSize * z;
        const pl = this.player;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const site of sites) {
            const tile = this.world.getTile(site.q, site.r);
            if (!tile || !tile.explored) continue;
            const pos = this.getHexPixelPos(site.q, site.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -60 || s.x > this.canvas.width + 60 || s.y < -60 || s.y > this.canvas.height + 60) continue;
            const drawn = this._roadhouseDrawn(tile, site.q, site.r);
            const L = drawn ? this._roadhouseLayout(site, tile) : null;
            if (!drawn || !L || !L.variant) {
                this.drawMapMarker(ctx, 'bed', s.x - size * 0.32, s.y - size * 0.32, Math.max(8, size * 0.22), { rim: 'rgba(214, 170, 100, 0.85)', color: '#f2e2c4' });
            }
            // (no name under it while the player stands there: it ran into the player's own label)
            if (z > 1.1 && !(pl && pl.q === site.q && pl.r === site.r)) {
                const h = Hospitality.roadhouseAt(this.world, site.q, site.r);
                const lx = s.x + (L ? L.ox * size : 0);
                const ly = s.y + (L ? Math.max(0.2, L.oy + 0.58) : 0.7) * size;
                if (h) this.drawMapText(ctx, h.name, lx, ly, { size: 9.5 * z, weight: 500, family: 'body', color: 'rgba(235, 215, 180, 0.95)' });
            }
        }
        ctx.restore();
    },

    /**
     * The hinterland's rural sites on explored hexes (world/hinterland.js):
     * the site's icon, small, with a deposit's reserve as a bar beneath it
     * (green, amber, red as it runs down), a grey cross over a worked-out
     * mine and a gold ring round the player's own leases.
     */
    renderHinterland(ctx) {
        const st = this.world && this.world.hinterland;
        if (!st || !Array.isArray(st.sites) || !st.sites.length) return;
        const z = this.camera.zoom;
        const M = Hinterland.config().markers;
        if (z < M.minZoom) return;
        const size = this.hexSize * z;
        const mine = new Set((st.concessions || []).filter(c => c.status === 'active' && c.holder === 'player').map(c => c.site));
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const site of st.sites) {
            // (off screen told first: most of the world's sites are)
            const pos = this.getHexPixelPos(site.q, site.r);
            const s = this.camera.worldToScreen(pos.x, pos.y);
            if (s.x < -40 || s.x > this.canvas.width + 40 || s.y < -40 || s.y > this.canvas.height + 40) continue;
            const tile = this.world.getTile(site.q, site.r);
            if (!tile || !tile.explored) continue;
            const k = Hinterland.kind(site.kind);
            if (!k) continue;
            // In the middle of the hex's face, over the site's own building —
            // up in the corner only where it shares the hex with a town
            const x = s.x + (tile.settlement ? size * 0.38 : 0);
            const y = s.y + (tile.settlement ? -size * 0.38 : size * HEX_FACE_DY);
            ctx.globalAlpha = site.st === 'exhausted' ? 0.5 : 1;
            this.drawMapMarker(ctx, k.icon, x, y, Math.max(9, size * 0.22));
            if (mine.has(site.id)) {
                ctx.strokeStyle = 'rgba(240, 200, 70, 0.95)';
                ctx.lineWidth = Math.max(1.2, 1.5 * z);
                ctx.beginPath();
                ctx.arc(x, y, size * 0.26, 0, Math.PI * 2);
                ctx.stroke();
            }
            if (site.st === 'exhausted') {
                ctx.strokeStyle = 'rgba(200, 200, 200, 0.9)';
                ctx.lineWidth = Math.max(1, z);
                const d = size * 0.15;
                ctx.beginPath();
                ctx.moveTo(x - d, y - d); ctx.lineTo(x + d, y + d);
                ctx.moveTo(x + d, y - d); ctx.lineTo(x - d, y + d);
                ctx.stroke();
            } else if (site.res0 > 0) {
                const f = Hinterland.reserveFrac(site);
                const w = size * 0.4, h = Math.max(2, 2.5 * z);
                ctx.globalAlpha = 0.85;
                ctx.fillStyle = 'rgba(0,0,0,0.55)';
                ctx.fillRect(x - w / 2, y + size * 0.2, w, h);
                ctx.fillStyle = f > M.low ? '#5fbf6a' : f > M.critical ? '#e8a040' : '#e74c3c';
                ctx.fillRect(x - w / 2, y + size * 0.2, w * f, h);
            }
        }
        ctx.restore();
    },

    /**
     * Holdings under siege (player.realmWars.besieged, systems/holdingSieges.js):
     * a red ring on the hex, crossed swords and the day count of the siege.
     */
    renderHoldingSieges(ctx) {
        const b = this.player && this.player.realmWars && this.player.realmWars.besieged;
        if (!b || !this.world) return;
        const sieges = Object.values(b);
        if (!sieges.length) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const s of sieges) {
            const pos = this.getHexPixelPos(s.q, s.r);
            const p = this.camera.worldToScreen(pos.x, pos.y);
            if (p.x < -60 || p.x > this.canvas.width + 60 || p.y < -60 || p.y > this.canvas.height + 60) continue;
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = s.stores <= 0 ? 'rgba(255, 60, 40, 0.95)' : 'rgba(231, 76, 60, 0.85)';
            ctx.lineWidth = Math.max(2, 3 * z);
            if (ctx.setLineDash) ctx.setLineDash([6 * z, 4 * z]);
            ctx.beginPath();
            ctx.arc(p.x, p.y, size * 0.85, 0, Math.PI * 2);
            ctx.stroke();
            if (ctx.setLineDash) ctx.setLineDash([]);
            this.drawMarkerPlate(ctx, p.x - size * 0.45, p.y - size * 0.45, Math.max(8, size * 0.28), '#e8604f');
            drawIcon(ctx, 'swords', p.x - size * 0.45, p.y - size * 0.45, Math.max(10, size * 0.36), '#ff8a78', 2.2);
            if (z > 0.5) {
                this.drawMapText(ctx, `Siege · day ${(this.world.day || 0) - s.startDay}`, p.x, p.y - size * 0.95, {
                    size: 11 * z, color: 'rgba(255, 190, 170, 1)',
                });
            }
        }
        ctx.restore();
    },

    /**
     * The fronts of the wars between crowns (world/kingdomAI.js noteFront): a
     * town besieged gets a thin red ring and crossed swords, one threatened
     * the swords alone — on hexes the player has seen, not the player's own
     * holdings (renderHoldingSieges has those).
     */
    renderWarFronts(ctx) {
        const world = this.world;
        if (!world || !Array.isArray(world.kingdoms)) return;
        const own = this.player && this.player.realmWars && this.player.realmWars.besieged;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        let saved = false;
        for (const k of world.kingdoms) {
            if (!k || k.isAlive === false || !k.warState || !Array.isArray(k.wars)) continue;
            for (const id of k.wars) {
                const f = KingdomAI.frontOf(k, id, world);
                if (!f) continue;
                const tile = world.getTile(f.q, f.r);
                if (!tile || !tile.explored || (own && own[`${f.q},${f.r}`])) continue;
                const pos = this.getHexPixelPos(f.q, f.r);
                const p = this.camera.worldToScreen(pos.x, pos.y);
                if (p.x < -60 || p.x > this.canvas.width + 60 || p.y < -60 || p.y > this.canvas.height + 60) continue;
                if (!saved) { ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; saved = true; }
                ctx.globalAlpha = f.siege ? 0.85 : 0.7;
                if (f.siege) {
                    ctx.strokeStyle = 'rgba(214, 72, 56, 0.85)';
                    ctx.lineWidth = Math.max(2, 2.5 * z);
                    if (ctx.setLineDash) ctx.setLineDash([4 * z, 4 * z]);
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, size * 0.78, 0, Math.PI * 2);
                    ctx.stroke();
                    if (ctx.setLineDash) ctx.setLineDash([]);
                }
                const r = Math.max(6, size * (f.siege ? 0.24 : 0.2));
                this.drawMarkerPlate(ctx, p.x + size * 0.45, p.y - size * 0.45, r, f.siege ? '#d6483a' : '#d08a3a');
                drawIcon(ctx, 'swords', p.x + size * 0.45, p.y - size * 0.45, r * 1.25, f.siege ? '#ff9a88' : '#ffc27a', 2);
                if (z > 0.8) {
                    this.drawMapText(ctx, `${f.siege ? 'Besieged by' : 'Threatened by'} ${k.name}`, p.x, p.y - size * 0.95, {
                        size: 10 * z, color: f.siege ? 'rgba(255, 180, 160, 0.95)' : 'rgba(255, 210, 160, 0.9)',
                    });
                }
            }
        }
        if (saved) ctx.restore();
    },

    /**
     * Towns harried in war (systems/harrying.js): an ash-dark wash over the hex
     * (burnt fields and houses, fading as they are rebuilt and regrow), a
     * smouldering fire marker while the houses are still in ashes. Only the
     * hexes the player has seen.
     */
    renderHarried(ctx) {
        if (!this.world || !this.world.harrying) return;
        const scars = Harrying.scars(this.world);
        if (!scars.length) return;
        const z = this.camera.zoom;
        const size = this.hexSize * z;
        const day = this.world.day || 0;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const s of scars) {
            const tile = this.world.getTile(s.q, s.r);
            if (!tile || !tile.explored) continue;
            const pos = this.getHexPixelPos(s.q, s.r);
            const p = this.camera.worldToScreen(pos.x, pos.y);
            if (p.x < -60 || p.x > this.canvas.width + 60 || p.y < -60 || p.y > this.canvas.height + 60) continue;
            // The fresher the harrying, the darker the land
            const fresh = Math.max(0.25, 1 - Math.max(0, day - s.d) / 240);
            const g = ctx.createRadialGradient(p.x, p.y, size * 0.1, p.x, p.y, size * 1.05);
            g.addColorStop(0, `rgba(28, 18, 12, ${0.55 * fresh})`);
            g.addColorStop(0.7, `rgba(46, 30, 20, ${0.35 * fresh})`);
            g.addColorStop(1, 'rgba(46, 30, 20, 0)');
            ctx.globalAlpha = 1;
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(p.x, p.y, size * 1.05, 0, Math.PI * 2);
            ctx.fill();
            if (s.burnt > 0.05 || s.fields) {
                const flicker = 0.75 + 0.25 * Math.sin((this.time || 0) * 0.004 + s.q * 1.7 + s.r);
                this.drawMarkerPlate(ctx, p.x + size * 0.45, p.y - size * 0.45, Math.max(7, size * 0.24), '#e0773a');
                ctx.globalAlpha = flicker;
                drawIcon(ctx, 'fire', p.x + size * 0.45, p.y - size * 0.45, Math.max(9, size * 0.3), '#ffa048', 2);
                ctx.globalAlpha = 1;
            }
            if (z > 0.7) {
                this.drawMapText(ctx, 'Harried', p.x, p.y + size * 0.95, { size: 10 * z, color: 'rgba(240, 170, 120, 0.95)' });
            }
        }
        ctx.restore();
    },

    // (drawMapMarker, the map's markers kept as pictures: renderer/markerCache.js)

    /**
     * The player's character bust (their chosen look) clipped into the disc of
     * their map token. False until the sprites have loaded.
     */
    _drawPlayerBust(ctx, x, y, r) {
        const preset = NpcPortrait.playerPreset(this.player);
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r * 0.92, 0, Math.PI * 2);
        ctx.clip();
        const ok = NpcPortrait.drawBust(ctx, preset, this.time, x - r, y - r * 0.95, r * 2);
        ctx.restore();
        if (!ok && !this._bustLoading) {
            this._bustLoading = true;
            NpcPortrait.ensureLoaded();
        }
        return ok;
    },

    /** A small dark plate with a metal rim: the ground every map marker sits on. */
    drawMarkerPlate(ctx, x, y, r, rim) {
        drawMarkerPlate(ctx, x, y, r, rim);
    },

    /**
     * A unit as a struck token: an enamelled disc rimmed in its allegiance's
     * metal with the type's glyph engraved on it. Ships ride the swell, hostile
     * tokens smoulder, a caravan you guard wears a gold halo.
     */
    renderUnitToken(ctx, unit, x, y, renderSize) {
        const glyph = unit.glyph || UNIT_GLYPHS[unit.type];
        // (the carters, peddlers and pilgrims of the road, systems/roadTraffic.js: a smaller token than the realm's own parties)
        const r = unit.ambient ? Math.max(7, renderSize * 0.25) : Math.max(9, renderSize * 0.34);
        const metal = unitMetal(unit);
        const hostile = metal === TOKEN_METALS.hostile;
        const phase = (unit.q * 7 + unit.r * 13) % 10;
        if (unit.domain === 'sea' || /ship|boat|fleet|pirate/.test(unit.type)) y += Math.sin(this.time * 1.6 + phase) * r * 0.08;

        ctx.save();
        // Shadow cast on the land
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(x, y + r * 0.95, r * 0.85, r * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();

        if (hostile || (unit.escort && unit.escort.by === 'player')) {
            const pulse = 0.5 + 0.5 * Math.sin(this.time * 3 + phase);
            ctx.shadowColor = metal.rim;
            ctx.shadowBlur = r * (0.6 + 0.6 * pulse);
        }
        // Enamel
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
        g.addColorStop(0, metal.hi);
        g.addColorStop(1, metal.lo);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        // Rim: dark bevel, the metal, an inner hairline
        ctx.lineWidth = Math.max(1.5, r * 0.16);
        ctx.strokeStyle = metal.rim;
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.beginPath();
        ctx.arc(x, y, r + ctx.lineWidth + r * 0.06, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.78, 0, Math.PI * 2);
        ctx.stroke();

        drawIcon(ctx, glyph || unit.icon || 'help', x, y, r * 1.25, metal.rim, 2);
        ctx.restore();
    },

    renderUnits(ctx) {
        if (!this.world || !this.world.units) return;

        const bounds = this.camera.getVisibleBounds();
        const size = this.hexSize;

        for (const unit of this.world.units) {
            // FOW: only show units on tiles the player can currently see
            const unitTile = this.world.getTile(unit.q, unit.r);
            // (your own house's riders and your letters' riders report in: shown through the fog — systems/courierRiders.js)
            // (ordinary road folk walk roads you have seen: shown there out of sight too, dimmed — public traffic, not intelligence)
            if (!unitTile || (!unitTile.visible && !(unit.type === 'courier_rider' && (unit.own || unit.mine)) && !(unit.ambient && unitTile.explored))) continue;

            const pos = this.getHexPixelPos(unit.q, unit.r);
            const screen = this.camera.worldToScreen(pos.x, pos.y);
            const renderSize = size * this.camera.zoom;

            // Simple culling
            if (screen.x < -100 || screen.x > this.canvas.width + 100) continue;
            if (screen.y < -100 || screen.y > this.canvas.height + 100) continue;

            const dim = unit.ambient && !unitTile.visible;
            if (dim) { ctx.save(); ctx.globalAlpha = 0.55; }
            this.renderUnitToken(ctx, unit, screen.x, screen.y, renderSize);
            if (dim) ctx.restore();

            // Unit name label (the road's ordinary folk only when zoomed in: a label on every cart would bury the map)
            if (this.camera.zoom > (unit.ambient ? 0.85 : 0.4) && !dim) {
                const fsize = Math.max(8, 10 * this.camera.zoom);
                const font = `500 ${fsize}px 'Inter', sans-serif`;

                let color = '#ffffff';
                if (WorldUnit.isHostile(unit)) color = '#ff6666';
                if (unit.type === 'patrol' || unit.type === 'road_patrol') color = '#66ccff';
                // NPC merchants (systems/merchantCaravans.js): gold, brighter when you guard them
                if (unit.type === 'trade_caravan' || unit.type === 'trade_ship') color = unit.escort && unit.escort.by === 'player' ? '#ffe680' : '#e8c070';
                if (unit.type === 'settler') color = '#ccff66';
                if (unit.type === 'migrants') color = unit.migKind === 'refugees' ? '#f0c890' : '#e6dcc4';
                if (unit.type === 'courier_rider') color = unit.own || unit.mine ? '#b8e0a0' : '#e0d0a0';

                // Add to label queue with medium-low priority
                this.addLabel(
                    unit.name,
                    screen.x,
                    screen.y + renderSize * 0.4,
                    3, // Units have priority 3
                    {
                        font: font,
                        fillStyle: color,
                        shadowColor: 'rgba(0,0,0,0.7)',
                        textAlign: 'center',
                        textBaseline: 'top'
                    }
                );
            }
        }
    },

    // renderWeather lives in renderer/atmosphere.js (animated rain, snow, lightning)

    // ============================================
    // MAP MODE OVERLAY SYSTEM
    // ============================================
    /**
     * Render a map-mode colour overlay on a single hex.
     * Called inside renderSpriteHex after the hex clip path is set.
     */
    renderMapModeOverlay(ctx, tile) {
        let color = null;
        let alpha = 0.45;

        switch (this.mapMode) {
            case 'political': {
                if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    if (k) color = k.color;
                    alpha = 0.35;
                } else {
                    color = '#222';
                    alpha = 0.15;
                }
                break;
            }

            case 'religion': {
                let faithId = null;
                if (tile.holySite) {
                    faithId = tile.holySite.faithId;
                    alpha = 0.65;
                } else if (tile.religiousBuilding) {
                    faithId = tile.religiousBuilding.faithId || (tile.kingdom && this.world.getKingdom(tile.kingdom)?.religion?.faithId);
                    alpha = 0.55;
                } else if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    faithId = k?.religion?.faithId;
                    alpha = 0.30;
                }
                if (faithId && Religion.FAITHS[faithId]) {
                    color = Religion.FAITHS[faithId].holyColor;
                } else {
                    color = '#1a1a2e';
                    alpha = 0.20;
                }
                break;
            }

            case 'wealth': {
                if (tile.settlement) {
                    const prod = Economy.calculateDetailedProduction(tile.settlement, tile, this.world);
                    const gold = prod ? prod.gold : 0;
                    // Scale: 0→red, 50→yellow, 150+→green
                    const t = Math.min(1, gold / 150);
                    const r = Math.round(255 * (1 - t));
                    const g = Math.round(200 * t);
                    color = `rgb(${r},${g},40)`;
                    alpha = 0.55;
                } else if (tile.resource) {
                    color = '#d4a017';
                    alpha = 0.30;
                } else if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    const seen = k ? this._seenRealm(k, 'treasury') : null;
                    if (k && seen != null) {
                        const wealthPerHex = seen / Math.max(1, k.territory.length);
                        const t = Math.min(1, wealthPerHex / 30);
                        const r = Math.round(200 * (1 - t));
                        const g = Math.round(180 * t);
                        color = `rgb(${r},${g},50)`;
                        alpha = 0.25;
                    }
                } else {
                    color = '#111';
                    alpha = 0.15;
                }
                break;
            }

            case 'military': {
                if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    const seen = k ? this._seenRealm(k, 'military') : null;
                    if (k && seen != null) {
                        // Normalise military 0-5000 → intensity (the army as far as you know it)
                        const ratio = Math.min(1, seen / 5000);
                        const r = Math.round(255 * ratio);
                        const g = Math.round(60 * (1 - ratio));
                        color = `rgb(${r},${g},30)`;
                        alpha = 0.35;
                        // Capital gets stronger tint
                        if (k.capital && tile.settlement && tile.settlement.type === 'capital') alpha = 0.55;
                    }
                } else {
                    color = '#111';
                    alpha = 0.10;
                }
                break;
            }

            case 'trade': {
                if (tile.hasRoad || (tile.infrastructure && tile.infrastructure.id)) {
                    color = '#f5c542';
                    alpha = 0.50;
                } else if (tile.settlement) {
                    color = '#e08e45';
                    alpha = 0.45;
                } else if (tile.resource) {
                    color = '#d4a017';
                    alpha = 0.30;
                } else if (tile.terrain && !tile.terrain.passable) {
                    color = '#0a0a20';
                    alpha = 0.40;
                } else {
                    color = '#111';
                    alpha = 0.10;
                }
                break;
            }

            case 'prices': {
                // The trade map: the land dimmed so the price markers stand out
                color = tile.settlement ? '#2a2318' : '#07080f';
                alpha = tile.settlement ? 0.25 : 0.4;
                break;
            }

            case 'culture': {
                if (tile.culturalBuilding) {
                    const owner = tile.culturalBuilding.owner;
                    if (owner) {
                        const k = this.world.getKingdom(owner);
                        color = k ? k.color : '#9b59b6';
                    } else {
                        color = '#9b59b6';
                    }
                    alpha = 0.60;
                } else if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    if (k && k.cultureData) {
                        const influence = k.cultureData.influence || 0;
                        const t = Math.min(1, influence / 100);
                        const r = Math.round(100 + 155 * t);
                        const g = Math.round(60 * (1 - t));
                        const b = Math.round(120 + 60 * t);
                        color = `rgb(${r},${g},${b})`;
                        alpha = 0.30;
                    }
                } else {
                    color = '#111';
                    alpha = 0.10;
                }
                break;
            }
        }

        if (color) {
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = alpha;
            ctx.fillStyle = color;
            ctx.fill();
            ctx.globalAlpha = 1.0;
        }
    },

    /**
     * Render trade route lines between settlements (used in 'trade' map mode)
     */
    renderTradeRoutes(ctx) {
        if (this.mapMode !== 'trade' || !this.world) return;

        const settlements = this.world.getAllSettlements();
        if (!settlements || settlements.length < 2) return;

        ctx.save();
        ctx.strokeStyle = 'rgba(245, 197, 66, 0.25)';
        ctx.lineWidth = 2 * this.camera.zoom;
        ctx.setLineDash([6 * this.camera.zoom, 4 * this.camera.zoom]);

        // Draw connections between settlements within the same kingdom
        for (let i = 0; i < settlements.length; i++) {
            for (let j = i + 1; j < settlements.length; j++) {
                const a = settlements[i];
                const b = settlements[j];
                if (a.kingdom !== b.kingdom) continue;

                const dist = Hex.wrappingDistance(a.q, a.r, b.q, b.r, this.world.width);
                if (dist > 12) continue; // Only show nearby trade links

                const posA = this.getHexPixelPos(a.q, a.r);
                const posB = this.getHexPixelPos(b.q, b.r);
                const screenA = this.camera.worldToScreen(posA.x, posA.y);
                const screenB = this.camera.worldToScreen(posB.x, posB.y);

                ctx.beginPath();
                ctx.moveTo(screenA.x, screenA.y);
                ctx.lineTo(screenB.x, screenB.y);
                ctx.stroke();
            }
        }

        // Also draw pilgrim routes if Religion system shows them
        if (typeof Religion !== 'undefined' && Religion.PILGRIM_ROUTES) {
            ctx.strokeStyle = 'rgba(200, 160, 255, 0.30)';
            ctx.lineWidth = 2.5 * this.camera.zoom;
            ctx.setLineDash([4 * this.camera.zoom, 6 * this.camera.zoom]);

            for (const route of Religion.PILGRIM_ROUTES) {
                if (!route.from || !route.to) continue;
                const posA = this.getHexPixelPos(route.from.q, route.from.r);
                const posB = this.getHexPixelPos(route.to.q, route.to.r);
                const screenA = this.camera.worldToScreen(posA.x, posA.y);
                const screenB = this.camera.worldToScreen(posB.x, posB.y);

                ctx.beginPath();
                ctx.moveTo(screenA.x, screenA.y);
                ctx.lineTo(screenB.x, screenB.y);
                ctx.stroke();
            }
        }

        ctx.setLineDash([]);
        ctx.restore();
    },

    /**
     * Get colour for a tile based on current map mode (used by Minimap)
     */
    getMapModeColor(tile) {
        switch (this.mapMode) {
            case 'political':
                if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    return k ? k.color : tile.terrain.color;
                }
                return this.dimColor(tile.terrain.color, 0.5);

            case 'religion': {
                let faithId = null;
                if (tile.holySite) faithId = tile.holySite.faithId;
                else if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    faithId = k?.religion?.faithId;
                }
                if (faithId && Religion.FAITHS[faithId]) return Religion.FAITHS[faithId].holyColor;
                return '#1a1a2e';
            }

            case 'wealth': {
                if (tile.settlement) {
                    const prod = Economy.calculateDetailedProduction(tile.settlement, tile, this.world);
                    const g = prod ? prod.gold : 0;
                    const t = Math.min(1, g / 150);
                    return `rgb(${Math.round(255*(1-t))},${Math.round(200*t)},40)`;
                }
                if (tile.resource) return '#d4a017';
                if (tile.kingdom) return '#4a3520';
                return '#111';
            }

            case 'military': {
                if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    const seen = k ? this._seenRealm(k, 'military') : null;
                    if (k && seen != null) {
                        const ratio = Math.min(1, seen / 5000);
                        return `rgb(${Math.round(255*ratio)},${Math.round(60*(1-ratio))},30)`;
                    }
                }
                return '#111';
            }

            case 'trade': {
                // Roads by their state (world/transport.js bakes roadBand / roadTier)
                if (tile.hasRoad && tile.roadBand && tile.roadBand !== 'good') {
                    return tile.roadBand === 'closed' ? '#8fb4d8' : tile.roadBand === 'ruined' ? '#b0443a' : '#d08a3a';
                }
                if (tile.hasRoad && tile.roadTier === 'highway') return '#fff3b0';
                if (tile.hasRoad && tile.roadTier === 'track') return '#b8954a';
                if (tile.hasRoad || tile.infrastructure) return '#f5c542';
                if (tile.settlement) return '#e08e45';
                if (tile.resource) return '#d4a017';
                return tile.terrain.passable ? '#2a2520' : '#0a0a20';
            }

            case 'prices':
                return tile.settlement ? '#e08e45' : this.dimColor(tile.terrain.color, 0.35);

            case 'topo':
                return this.topoColor(tile);

            case 'flow':
                return this.flowColor(tile);

            case 'ores':
                return this.oreColor(tile);

            case 'culture': {
                if (tile.culturalBuilding) return '#9b59b6';
                if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    if (k && k.cultureData) {
                        const inf = Math.min(1, (k.cultureData.influence || 0) / 100);
                        return `rgb(${Math.round(100+155*inf)},${Math.round(60*(1-inf))},${Math.round(120+60*inf)})`;
                    }
                }
                return '#111';
            }

            default:
                if (tile.kingdom) {
                    const k = this.world.getKingdom(tile.kingdom);
                    return k ? k.color : tile.terrain.color;
                }
                return tile.terrain.color;
        }
    },
});
