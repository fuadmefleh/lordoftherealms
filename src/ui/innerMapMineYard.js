// ============================================
// INNER MAP MINE YARD — the flag, the smoke and the lamps over a works of yours
// ============================================
// The yard's props are map objects (world/innerMap/mineYards.js); what moves is
// drawn here, depth-sorted with the rest: your House's pennant on a pole at the
// yard's gate (the field of your arms if you have them, else a colour of your
// name), smoke from the shed's flue and the smelter's stack while the works is
// working by day, and a lamp's glow at the headframe by night. Drawing only.

import { InnerMap } from '../world/innerMap.js';
import { Armourer } from '../systems/armourer.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _now = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) / 1000;

const FIELDS = { argent: '#e8e4d6', azure: '#2b4f9e', gules: '#a3242a', vert: '#2f6b36', sable: '#26262a', or: '#e0b73a', purpure: '#5c2b7b' };
const FALLBACK = ['#a3242a', '#2b4f9e', '#2f6b36', '#5c2b7b', '#c46d1d', '#e0b73a'];

export function houseColour(player) {
    try {
        const a = player && Armourer.state(player).arms;
        if (a && FIELDS[a.field]) return FIELDS[a.field];
    } catch { /* no arms */ }
    let h = 7;
    for (const c of String((player && player.name) || 'you')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return FALLBACK[h % FALLBACK.length];
}

export const InnerMapMineYard = {
    _player: null,

    /** The player whose House the flag shows (set once from the game). */
    setPlayer(p) { this._player = p || null; },

    collect(items, ctx, camera, T) {
        const Z = InnerMap._mineYard;
        if (!InnerMap.active || InnerMap._insideBuilding || !Z || Z.tiles !== InnerMap.tiles) return;
        const ds = T * camera.zoom;
        const mine = Z.mineRef;
        const day = _num(InnerMap.timeOfDay, 12);
        const light = day >= 6 && day < 19;
        const working = !!mine && mine.st === 'working' && !mine.trapped;
        const W = ctx.canvas.width, H = ctx.canvas.height;
        const colour = houseColour(this._player);
        const cfg = (InnerMap.mineYardConfig() || {});
        // The House's pennant at the gate
        if (Z.flag) {
            const s = camera.worldToScreenFast(Z.flag.q * T + T / 2, Z.flag.r * T + T);
            const fx = s.x, fy = s.y;
            if (fx > -ds * 3 && fx < W + ds * 3 && fy > -ds * 5 && fy < H + ds * 3) {
                items.push({ sortY: Z.flag.r * T + T, zLayer: 2, sortX: Z.flag.q, draw: () => {
                    const h = ds * _num((cfg.flag || {}).height, 2.4);
                    const top = fy - h;
                    const t = _now();
                    ctx.save();
                    ctx.fillStyle = 'rgba(0,0,0,0.25)';
                    ctx.beginPath(); ctx.ellipse(fx, fy, ds * 0.16, ds * 0.05, 0, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = '#4a311b';
                    ctx.fillRect(Math.round(fx - 1.5), Math.round(top), Math.max(2, Math.round(ds * 0.07)), Math.ceil(h));
                    ctx.fillStyle = '#c9a24a';
                    ctx.beginPath(); ctx.arc(fx, top, Math.max(2, ds * 0.06), 0, Math.PI * 2); ctx.fill();
                    // (a swallow-tailed pennant rippling in the wind)
                    const L = ds * 0.85, B = ds * 0.34, x0 = fx + ds * 0.04, y0 = top + ds * 0.08;
                    ctx.fillStyle = colour;
                    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
                    ctx.lineWidth = Math.max(1, ds * 0.025);
                    ctx.beginPath();
                    ctx.moveTo(x0, y0);
                    for (let i = 1; i <= 6; i++) ctx.lineTo(x0 + L * i / 6, y0 + Math.sin(t * 3.2 + i * 0.8) * ds * 0.05 * (i / 6) + B * 0.04 * i);
                    ctx.lineTo(x0 + L * 0.8, y0 + B * 0.6);
                    ctx.lineTo(x0 + L, y0 + B * 1.1);
                    for (let i = 6; i >= 0; i--) ctx.lineTo(x0 + L * 0.98 * i / 6, y0 + B + Math.sin(t * 3.2 + i * 0.8) * ds * 0.05 * (i / 6));
                    ctx.closePath();
                    ctx.fill(); ctx.stroke();
                    ctx.restore();
                } });
            }
        }
        // Smoke from the flue and the stack
        if (working && light) {
            const P = cfg.smoke || {};
            const n = Math.max(2, _num(P.puffs, 6)), rise = _num(P.rise, 1.6), period = _num(P.period, 5);
            for (const it of Z.items) {
                let ex = null, ey = null;
                if (it.id === 'miners_shed') { ex = it.q + it.tw * 0.78; ey = it.r - it.th + 1.1; }
                else if (it.id === 'smelter') { ex = it.q + it.tw * 0.5; ey = it.r - it.th + 1.2; }
                if (ex == null) continue;
                const s = camera.worldToScreenFast(ex * T, ey * T);
                const bx = s.x, by = s.y;
                if (bx < -ds * 3 || bx > W + ds * 3 || by < -ds * 5 || by > H + ds * 3) continue;
                items.push({ sortY: (it.r + 1) * T + 2, zLayer: 3, sortX: it.q, draw: () => {
                    const t = _now();
                    ctx.save();
                    for (let i = 0; i < n; i++) {
                        const u = ((t / period) + i / n) % 1;
                        const a = 0.34 * (1 - u) * Math.min(1, u * 6);
                        const r = ds * (0.1 + 0.28 * u);
                        ctx.fillStyle = `rgba(${200 - u * 40},${200 - u * 40},${205 - u * 40},${a.toFixed(3)})`;
                        ctx.beginPath(); ctx.arc(bx + Math.sin(u * 5 + i) * ds * 0.15 + u * ds * 0.5, by - u * ds * rise, r, 0, Math.PI * 2); ctx.fill();
                    }
                    ctx.restore();
                } });
            }
        }
        // A lamp at the headframe once it is dark
        if (!light && mine) {
            for (const it of Z.items) {
                if (it.id !== 'headframe' && it.id !== 'miners_shed') continue;
                const s = camera.worldToScreenFast((it.q + it.tw * (it.id === 'headframe' ? 0.5 : 0.32)) * T, (it.r - (it.id === 'headframe' ? 1.5 : 0.6)) * T);
                const bx = s.x, by = s.y;
                if (bx < -ds * 3 || bx > W + ds * 3 || by < -ds * 5 || by > H + ds * 3) continue;
                items.push({ sortY: (it.r + 1) * T + 2, zLayer: 3, sortX: it.q, draw: () => {
                    const g = ctx.createRadialGradient(bx, by, 0, bx, by, ds * 1.6);
                    g.addColorStop(0, 'rgba(255,200,110,0.45)');
                    g.addColorStop(1, 'rgba(255,200,110,0)');
                    ctx.save();
                    ctx.fillStyle = g;
                    ctx.fillRect(bx - ds * 1.6, by - ds * 1.6, ds * 3.2, ds * 3.2);
                    ctx.fillStyle = '#ffd98a';
                    ctx.beginPath(); ctx.arc(bx, by, Math.max(2, ds * 0.07), 0, Math.PI * 2); ctx.fill();
                    ctx.restore();
                } });
            }
        }
    },
};
