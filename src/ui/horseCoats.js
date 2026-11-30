// ============================================
// HORSE COATS — the horse sheet worn in a horse's own colour (drawing only)
// ============================================
// systems/horses.js gives each horse a coat (bay, chestnut, black, grey, dun,
// roan, palomino, piebald). The one painted horse sheet is a bay; the coat is
// worn over it once per sheet and kept in a cached canvas (as ui/animalRecolor.js
// does for the pheasant): the body's brown takes the coat's colour with its own
// shading, the dark mane, tail and hooves take the coat's points, the white blaze
// and socks stay. A piebald is patched in white and black, a roan flecked.
//
//   recolorPixels(data, w, h, fw, fh, coat)  the pure per-pixel pass (RGBA in place)
//   sheet(img, key, coat)                     the recoloured canvas, built once per key (null in node)

const _cache = new Map();

/** body: the colour of a mid-light body pixel; points: the mane, tail and hooves (null: the sheet's own darks) */
const COATS = {
    chestnut: { body: [184, 98, 46], points: [96, 52, 30] },
    black: { body: [52, 50, 56], points: [26, 25, 29], dark: true },
    grey: { body: [158, 160, 168], points: [88, 90, 98] },
    dun: { body: [200, 164, 104], points: [58, 44, 34] },
    roan: { body: [168, 104, 96], points: [70, 40, 40], fleck: true },
    palomino: { body: [226, 182, 96], points: [238, 224, 188] },
    piebald: { body: [236, 232, 226], points: [34, 32, 36], patch: true },
};

const _hash = (x, y) => {
    let h = Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
    return (h >>> 0) / 4294967296;
};

export const HorseCoats = {
    known(coat) { return !!COATS[coat]; },

    recolorPixels(data, w, h, fw, fh, coat) {
        const C = COATS[coat];
        if (!C) return data;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                if (data[i + 3] < 8) continue;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
                const L = 0.3 * r + 0.59 * g + 0.11 * b;
                const sat = mx ? (mx - mn) / mx : 0;
                let out;
                if (L > 175 && sat < 0.3) continue;                       // the blaze and socks
                if (sat > 0.22 && L > 52) {                               // the body
                    const k = Math.max(0.55, Math.min(1.45, L / 96));
                    let base = C.body;
                    if (C.patch) {
                        // (patches of a few pixels: white or black, the same each frame of a cell's place)
                        const lx = x % fw, ly = y % fh;
                        const n = Math.sin(lx * 0.13 + Math.sin(ly * 0.17) * 1.6) + Math.sin(ly * 0.16 + Math.sin(lx * 0.11) * 1.4) + 0.5 * Math.sin((lx + ly) * 0.31);
                        base = n < -0.25 ? [38, 36, 42] : [236, 232, 226];
                    }
                    out = [base[0] * k, base[1] * k, base[2] * k];
                    if (C.fleck) {
                        const f = _hash(x, y) < 0.18 ? 1.28 : 1;
                        out = [out[0] * f, out[1] * f, out[2] * f];
                    }
                } else if (L <= 52 + 8) {                                  // mane, tail, hooves, the outline
                    const k = Math.max(0.5, L / 40);
                    out = [C.points[0] * k, C.points[1] * k, C.points[2] * k];
                    if (C.points[0] > 150) out = [C.points[0] * Math.min(1, 0.7 + L / 120), C.points[1] * Math.min(1, 0.7 + L / 120), C.points[2] * Math.min(1, 0.7 + L / 120)];
                } else continue;
                data[i] = Math.max(0, Math.min(255, out[0]));
                data[i + 1] = Math.max(0, Math.min(255, out[1]));
                data[i + 2] = Math.max(0, Math.min(255, out[2]));
            }
        }
        return data;
    },

    /** The sheet in a coat (a canvas), or null for bay, an unknown coat, or no canvas. */
    sheet(img, key, coat, fw = 128, fh = 128) {
        if (!img || !COATS[coat] || typeof document === 'undefined') return null;
        const k = `${key}|${coat}`;
        if (_cache.has(k)) return _cache.get(k);
        let out = null;
        try {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth || img.width;
            c.height = img.naturalHeight || img.height;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(img, 0, 0);
            const d = g.getImageData(0, 0, c.width, c.height);
            HorseCoats.recolorPixels(d.data, c.width, c.height, fw, fh, coat);
            g.putImageData(d, 0, 0);
            out = c;
        } catch { out = null; }
        _cache.set(k, out);
        return out;
    },
};
