"""Assemble assets/lpc/new/crops_extra.png (32px cells) from picked PixelLab candidates, recoloured
LPC cells and derived growth stages. Prints the `art` blocks for data/crops.json.

  python scripts/crop_art/build_sheet.py <gen_dir>

Layout: one column per crop. Rows 0-3: stage 0, 1, 2, ripe (one cell each). Rows 4-11: the tall crops
(trees, hemp), two cells per stage, the stage's row being its lower cell (rows 5, 7, 9, 11).
"""
import colorsys
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from recolor import to_green, shrink, retint, bottom_of, is_soil  # noqa: E402
from paint import G0, G1, G2, G3, G4, G5  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
GEN = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "candidates")
OUT = os.path.join(ROOT, 'assets', 'lpc', 'new', 'crops_extra.png')
LPC = Image.open(os.path.join(ROOT, 'assets', 'lpc', 'crops.png')).convert('RGBA')


def lpc_cell(c, r, h=1):
    return LPC.crop((c * 32, (r - h + 1) * 32, c * 32 + 32, (r + 1) * 32))


def cand(name, i):
    return Image.open(os.path.join(GEN, f'{name}_{i}.png')).convert('RGBA')


def rgb(h, s, v):
    r, g, b = colorsys.hsv_to_rgb(h % 1.0, max(0, min(1, s)), max(0, min(1, v)))
    return (int(r * 255), int(g * 255), int(b * 255), 255)


def hsv(p):
    return colorsys.rgb_to_hsv(p[0] / 255.0, p[1] / 255.0, p[2] / 255.0)


def tall(im):
    """a 32x32 sprite on a 32x64 canvas (bottom aligned)"""
    out = Image.new('RGBA', (32, 64), (0, 0, 0, 0))
    out.alpha_composite(im, (0, 32))
    return out


# -- stage makers ----------------------------------------------------------------------------------
def grain(name, i, green_bias=-0.1):
    """ripe candidate -> [stage0, stage1, stage2 (green ears), ripe]"""
    ripe = cand(name, i)
    g = to_green(ripe, bias=green_bias)
    return [shrink(g, 0.5), shrink(g, 0.72), shrink(g, 0.9), ripe]


def paddy(img):
    """the soil mound of a sprite turned into a shallow flooded paddy"""
    bot = bottom_of(img)
    water = [rgb(0.55, 0.55, 0.38), rgb(0.55, 0.5, 0.52), rgb(0.54, 0.45, 0.68), rgb(0.52, 0.25, 0.85)]

    def f(p):
        pass
    out = img.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            p = px[x, y]
            if p[3] < 128 or not (y > bot - 11 and is_soil(p)):
                continue
            h, s, v = hsv(p)
            k = min(3, int(v * 4.2))
            px[x, y] = water[max(0, min(3, k))]
    return out


def recolor_hue(img, lo, hi, shift, sat=None, val=None, minsat=0.25):
    """shift hues in [lo, hi] by `shift` (fractions of the wheel)"""
    def f(p):
        h, s, v = hsv(p)
        if lo <= h <= hi and s >= minsat:
            return rgb(h + shift, s if sat is None else s * sat, v if val is None else v * val)
        return None
    return retint(img, f)


def fruit_tree(fruit_fn, leaf_fn=None):
    cells = [lpc_cell(29, r, 2) for r in (21, 23, 29, 27)]

    def f(p):
        h, s, v = hsv(p)
        if (h < 0.05 or h > 0.9) and s > 0.45 and v > 0.25:
            return fruit_fn(h, s, v)
        if leaf_fn:
            return leaf_fn(p)
        return None
    return [retint(c, f) for c in cells]


def olive_leaf(p):
    h, s, v = hsv(p)
    if 0.15 < h < 0.4 and s > 0.3:
        return rgb(0.27, 0.32, v * 0.9 + 0.1)
    return None


def soil_to_lpc(img, rows=13):
    """dark grey-brown soil of a generated mound -> the LPC mound browns"""
    ramp = [(70, 43, 30, 255), (90, 52, 40, 255), (116, 74, 51, 255), (136, 92, 60, 255)]
    bot = bottom_of(img)
    out = img.copy()
    px = out.load()
    for y in range(max(0, bot - rows), out.height):
        for x in range(out.width):
            p = px[x, y]
            if p[3] < 128:
                continue
            h, s, v = hsv(p)
            if v < 0.62 and s < 0.5 and not (0.18 < h < 0.45 and s > 0.3) and not (0.68 < h < 0.85 and s > 0.25):
                px[x, y] = ramp[min(3, int(v / 0.62 * 4))]
    return out


def flower_hue(img, src_lo, src_hi, dst_h, dst_s=None, dst_v=None):
    def f(p):
        h, s, v = hsv(p)
        if src_lo <= h <= src_hi and s > 0.2 and v > 0.45:
            return rgb(dst_h, s if dst_s is None else dst_s, v if dst_v is None else min(1, v * dst_v))
        return None
    return retint(img, f)


def fix_outline(img):
    """pure-black outlines of the generated art -> the sheet's dark teal outline"""
    def f(p):
        h, s, v = hsv(p)
        if v < 0.12:
            return (0, 48, 35, 255)
        return None
    return retint(img, f)


def narrow(im):
    """a 64x64 candidate -> 32x64, the plant centred in the middle 32 columns"""
    bb = im.getchannel('A').point(lambda a: 255 if a > 100 else 0).getbbox()
    cx = (bb[0] + bb[2]) // 2
    x0 = max(0, min(32, cx - 16))
    return im.crop((x0, 0, x0 + 32, 64))


def hide_bulb(img):
    """white/cream bulb pixels of an allium -> soil, so the plant reads as not yet bulbed"""
    ramp = [(90, 52, 40, 255), (116, 74, 51, 255), (136, 92, 60, 255)]
    bot = bottom_of(img)

    def f(p):
        h, s, v = hsv(p)
        if s < 0.3 and v > 0.5:
            return ramp[min(2, int((v - 0.5) / 0.5 * 3))]
        return None
    out = img.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            p = px[x, y]
            if p[3] > 128 and y > bot - 14:
                q = f(p)
                if q:
                    px[x, y] = q
    return out


def make_all():
    C = {}
    if GEN is None:
        raise SystemExit('give the generated-candidates dir')
    # cereals: gold ripe candidate -> green stages by recolour and shrinking
    for cid, nm, i in (('barley', 's2_barley', 8), ('oats', 's2_barley', 10), ('rye', 's2_barley', 47),
                       ('spelt', 's2_barley', 14), ('millet', 's2_barley', 41), ('wheat_winter', 's2_barley', 3)):
        C[cid] = grain(nm, i)
    # rice: the same, standing in a flooded paddy
    r = grain('s2_barley', 24)
    C['rice'] = [paddy(x) if k != 3 else paddy(x) for k, x in enumerate(r)]
    # flax and (recoloured) woad
    fl = [soil_to_lpc(x) for x in (shrink(cand('flax', 4), 0.62), cand('flax', 20), cand('flax', 7), cand('flax', 14))]
    C['flax'] = fl
    wd = []
    for x in fl:
        y = flower_hue(x, 0.45, 0.66, 0.14, 0.85, 1.05)                 # blue -> yellow flowers
        y = recolor_hue(y, 0.2, 0.42, 0.07, sat=0.8, val=0.95)         # leaves bluer
        wd.append(y)
    C['woad'] = wd
    C['cotton'] = [cand('cotton', 10), cand('cotton', 11), cand('cotton', 15), cand('cotton', 47)]
    C['clover'] = [soil_to_lpc(cand('clover', i)) for i in (1, 9, 11, 23)]
    C['lentils'] = [soil_to_lpc(cand('legume', i)) for i in (1, 2, 11, 31)]
    chick = [soil_to_lpc(cand('legume', i)) for i in (9, 13, 27, 55)]
    C['chickpeas'] = [flower_hue(recolor_hue(x, 0.05, 0.14, 0.015, sat=0.45, val=1.15, minsat=0.3), 0.05, 0.14, 0.12, 0.38, 1.1) for x in chick]
    C['buckwheat'] = [cand('buckwheat', i) for i in (33, 42, 43, 39)]
    C['madder'] = [shrink(cand('madder', 10), 0.5), shrink(cand('madder', 18), 0.75), cand('madder', 1), cand('madder', 53)]
    g0 = hide_bulb(cand('garlic', 12))
    C['garlic'] = [shrink(g0, 0.5), shrink(g0, 0.72), g0, cand('garlic', 4)]
    # mustard: the original LPC fennel-with-yellow-flowers cells (the game's repaint of that column is basil, kept for herbs)
    C['mustard'] = [lpc_cell(9, r, 2) for r in (11, 13, 15, 17)]
    # fruit trees: the LPC apple tree with the fruit and leaves recoloured
    C['pear'] = fruit_tree(lambda h, s, v: rgb(0.19, 0.62, min(1, v * 0.8 + 0.3)))
    C['plum'] = fruit_tree(lambda h, s, v: rgb(0.76, 0.6, v * 0.8 + 0.1))
    C['olive'] = fruit_tree(lambda h, s, v: rgb(0.74, 0.3, v * 0.5 + 0.08), olive_leaf)
    for k in C:
        C[k] = [fix_outline(x) for x in C[k]]
    return C


CROPS = {}


def layout(C):
    """paste every crop into the sheet; returns (sheet image, {crop: art})"""
    n = len(C)
    sheet = Image.new('RGBA', (n * 32, 12 * 32), (0, 0, 0, 0))
    arts = {}
    for col, (cid, imgs) in enumerate(C.items()):
        is_tall = imgs[0].height > 32
        cells = []
        for k, im in enumerate(imgs):
            if is_tall:
                row = 5 + 2 * k
                sheet.alpha_composite(im, (col * 32, (row - 1) * 32))
                cells.append([col, row, 2])
            else:
                sheet.alpha_composite(im, (col * 32, k * 32))
                cells.append([col, k])
        arts[cid] = {'sheet': 'extra', 'stages': cells[:3], 'ripe': cells[3]}
    return sheet, arts


if __name__ == '__main__':
    C = make_all()
    sheet, arts = layout(C)
    sheet.save(OUT)
    json.dump(arts, open(os.path.join(HERE, 'art_map.json'), 'w'), indent=1)
    print('wrote', OUT, sheet.size, len(C), 'crops')
