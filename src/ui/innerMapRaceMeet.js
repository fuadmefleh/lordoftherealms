// ============================================
// INNER MAP RACE MEET — the bunting and the rope rail of a town's meet day
// ============================================
// A town that holds race meets (systems/horseRaces.js) is dressed on the day of
// its meet: strings of coloured pennants hung across the market square between
// tall poles, a rope rail on posts round the course ground (the square, with a
// gap at the corner where the horses come in) and a striped canopy at each of
// two corners where the bets are taken and ale sold. Drawing only: nothing
// stands in anyone's way (the rope is for looking at). Procedural, no art.

import { InnerMap } from '../world/innerMap.js';
import { HorseRaces } from '../systems/horseRaces.js';

const COLOURS = ['#c43a31', '#e8c445', '#2f6bb0', '#f0ece0', '#3f8f4a', '#d9792b'];
const _now = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) / 1000;

/** The meet being held on this map today ({ day, kind }), or null. */
function _meetToday(world) {
    const s = InnerMap._currentWorldTileRef && InnerMap._currentWorldTileRef.settlement;
    if (!s || !world) return null;
    try {
        const n = HorseRaces.next(world, s);
        return n && n.day === Math.floor(world.day || 0) ? n : null;
    } catch { return null; }
}

/** The course ground: the square's box (its _plaza tiles), else a patch about the middle. */
function _ground() {
    const tiles = InnerMap.tiles;
    if (!tiles) return null;
    if (InnerMap._meetBox && InnerMap._meetBox.tiles === tiles) return InnerMap._meetBox.box;
    let q0 = 1e9, r0 = 1e9, q1 = -1, r1 = -1, n = 0;
    for (let r = 0; r < tiles.length; r++) for (let q = 0; q < tiles[r].length; q++) {
        if (tiles[r][q] && tiles[r][q]._plaza) { q0 = Math.min(q0, q); r0 = Math.min(r0, r); q1 = Math.max(q1, q); r1 = Math.max(r1, r); n++; }
    }
    let box;
    if (n >= 12 && q1 - q0 >= 4 && r1 - r0 >= 3) box = { q0, r0, q1, r1 };
    else {
        const cq = Math.floor(tiles[0].length / 2), cr = Math.floor(tiles.length / 2);
        box = { q0: cq - 7, r0: cr - 5, q1: cq + 7, r1: cr + 5 };
    }
    InnerMap._meetBox = { tiles, box };
    return box;
}

export const InnerMapRaceMeet = {
    _world: null,

    setWorld(w) { this._world = w || null; },

    collect(items, ctx, camera, T) {
        const world = this._world;
        if (!InnerMap.active || InnerMap._insideBuilding || !world) return;
        const meet = _meetToday(world);
        if (!meet) return;
        const B = _ground();
        if (!B) return;
        const ds = T * camera.zoom;
        const W = ctx.canvas.width, H = ctx.canvas.height;
        const P = (q, r) => camera.worldToScreenFast(q * T, r * T);
        const mid = P((B.q0 + B.q1) / 2, (B.r0 + B.r1) / 2);
        if (Math.abs(mid.x - W / 2) > W + ds * 30 || Math.abs(mid.y - H / 2) > H + ds * 30) return;
        // the rail's posts: round the box, one a tile; a gap at the lower right corner
        const posts = [];
        for (let q = B.q0; q <= B.q1; q++) { posts.push([q, B.r0]); posts.push([q, B.r1]); }
        for (let r = B.r0 + 1; r < B.r1; r++) { posts.push([B.q0, r]); posts.push([B.q1, r]); }
        const gap = (q, r) => q >= B.q1 - 3 && r === B.r1;
        const has = new Set(posts.filter(p => !gap(p[0], p[1])).map(p => `${p[0]},${p[1]}`));
        for (const [q, r] of posts) {
            if (!has.has(`${q},${r}`)) continue;
            const s = P(q + 0.5, r + 1);
            const sx = s.x, sy = s.y;
            if (sx < -ds * 2 || sx > W + ds * 2 || sy < -ds * 2 || sy > H + ds * 2) continue;
            const right = has.has(`${q + 1},${r}`), down = has.has(`${q},${r + 1}`);
            items.push({ sortY: r * T + T - 1, zLayer: 2, sortX: q, draw: () => {
                ctx.save();
                const ph = ds * 0.62;
                ctx.fillStyle = '#6b4a2a';
                ctx.fillRect(Math.round(sx - ds * 0.04), Math.round(sy - ph), Math.max(2, Math.round(ds * 0.08)), Math.round(ph));
                ctx.fillStyle = '#f1e4c0';
                ctx.fillRect(Math.round(sx - ds * 0.05), Math.round(sy - ph - 1), Math.max(2, Math.round(ds * 0.1)), Math.max(2, Math.round(ds * 0.05)));
                ctx.strokeStyle = '#e9ddba';
                ctx.lineWidth = Math.max(1, ds * 0.03);
                ctx.beginPath();
                if (right) { ctx.moveTo(sx, sy - ph * 0.8); ctx.lineTo(sx + ds, sy - ph * 0.8); }
                if (down) { ctx.moveTo(sx, sy - ph * 0.8); ctx.lineTo(sx, sy - ph * 0.8 + ds * 0.98); }
                ctx.stroke();
                ctx.restore();
            } });
        }
        // two striped canopies at the top corners
        const stalls = [[B.q0 + 1, B.r0 - 1], [B.q1 - 3, B.r0 - 1]];
        stalls.forEach(([q, r], i) => {
            const s = P(q, r + 1);
            const sx = s.x, sy = s.y;
            if (sx < -ds * 5 || sx > W + ds * 5 || sy < -ds * 4 || sy > H + ds * 4) return;
            items.push({ sortY: r * T + T, zLayer: 2, sortX: q, draw: () => {
                ctx.save();
                const w = ds * 2, h = ds * 1.5;
                ctx.fillStyle = '#6b4a2a';
                ctx.fillRect(sx, sy - h, Math.max(2, ds * 0.07), h);
                ctx.fillRect(sx + w - ds * 0.07, sy - h, Math.max(2, ds * 0.07), h);
                ctx.fillStyle = '#8b6a3c';
                ctx.fillRect(sx + ds * 0.05, sy - h * 0.45, w - ds * 0.1, h * 0.45);   // the counter
                const n = 8, cw = w / n;
                for (let k = 0; k < n; k++) {
                    ctx.fillStyle = k % 2 ? '#f1ead6' : (i ? '#2f6bb0' : '#c43a31');
                    ctx.beginPath();
                    ctx.moveTo(sx + k * cw, sy - h); ctx.lineTo(sx + (k + 1) * cw, sy - h);
                    ctx.lineTo(sx + (k + 1) * cw + ds * 0.06, sy - h + ds * 0.42); ctx.lineTo(sx + k * cw - ds * 0.06, sy - h + ds * 0.42);
                    ctx.closePath(); ctx.fill();
                }
                ctx.restore();
            } });
        });
        // bunting across the square, hung between poles up the sides
        const lines = [[B.q0, B.r0 + 1, B.q1, B.r0 + 1], [B.q0, B.r1 - 1, B.q1, B.r1 - 1], [B.q0, B.r0 + 1, B.q0, B.r1 - 1], [B.q1, B.r0 + 1, B.q1, B.r1 - 1]];
        lines.forEach((ln, li) => {
            // (worldToScreenFast hands back one shared object: each end copied)
            const a0 = P(ln[0] + 0.5, ln[1] + 1), a = { x: a0.x, y: a0.y };
            const b0 = P(ln[2] + 0.5, ln[3] + 1), b = { x: b0.x, y: b0.y };
            if (Math.max(a.x, b.x) < -ds * 3 || Math.min(a.x, b.x) > W + ds * 3 || Math.max(a.y, b.y) < -ds * 6 || Math.min(a.y, b.y) > H + ds * 6) return;
            const ax = a.x, ay = a.y - ds * 2.1, bx = b.x, by = b.y - ds * 2.1;
            items.push({ sortY: Math.max(ln[1], ln[3]) * T + T, zLayer: 3, sortX: ln[0], draw: () => {
                const t = _now();
                ctx.save();
                ctx.strokeStyle = '#5a4630';
                ctx.lineWidth = Math.max(1, ds * 0.03);
                const sag = ds * 0.5, N = Math.max(6, Math.round(Math.hypot(bx - ax, by - ay) / (ds * 0.5)));
                const at = (u) => ({ x: ax + (bx - ax) * u, y: ay + (by - ay) * u + Math.sin(u * Math.PI) * sag });
                ctx.beginPath();
                for (let k = 0; k <= 24; k++) { const p = at(k / 24); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
                ctx.stroke();
                for (let k = 0; k < N; k++) {
                    const u = (k + 0.5) / N, p = at(u), sw = Math.sin(t * 2.4 + k * 0.9 + li) * ds * 0.03;
                    ctx.fillStyle = COLOURS[(k + li) % COLOURS.length];
                    ctx.beginPath();
                    ctx.moveTo(p.x - ds * 0.13, p.y); ctx.lineTo(p.x + ds * 0.13, p.y); ctx.lineTo(p.x + sw, p.y + ds * 0.34);
                    ctx.closePath(); ctx.fill();
                }
                ctx.restore();
            } });
        });
        // the corner poles with a pennant each
        for (const [q, r, ci] of [[B.q0, B.r0 + 1, 0], [B.q1, B.r0 + 1, 1], [B.q0, B.r1 - 1, 2], [B.q1, B.r1 - 1, 3]]) {
            const s = P(q + 0.5, r + 1);
            if (s.x < -ds * 2 || s.x > W + ds * 2 || s.y < -ds * 4 || s.y > H + ds * 4) continue;
            const sx = s.x, sy = s.y;
            items.push({ sortY: r * T + T, zLayer: 2, sortX: q, draw: () => {
                const t = _now(), h = ds * 2.1;
                ctx.save();
                ctx.fillStyle = '#4a311b';
                ctx.fillRect(Math.round(sx - 1.5), Math.round(sy - h), Math.max(2, Math.round(ds * 0.07)), Math.round(h));
                ctx.fillStyle = COLOURS[ci];
                ctx.beginPath();
                ctx.moveTo(sx + 2, sy - h);
                ctx.lineTo(sx + ds * 0.7, sy - h + ds * 0.12 + Math.sin(t * 3 + ci) * ds * 0.04);
                ctx.lineTo(sx + 2, sy - h + ds * 0.3);
                ctx.closePath(); ctx.fill();
                ctx.restore();
            } });
        }
    },
};
