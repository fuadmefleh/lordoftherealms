"""Recolour / rescale helpers that turn one generated ripe sprite into growth stages."""
import colorsys
from PIL import Image
from paint import G0, G1, G2, G3, G4, G5

GREEN_RAMP = [G0, G1, G2, G3, G4, G5]


def _hsv(p):
    return colorsys.rgb_to_hsv(p[0] / 255.0, p[1] / 255.0, p[2] / 255.0)


def is_soil(p):
    h, s, v = _hsv(p)
    return 0.03 <= h <= 0.11 and v < 0.62 and s > 0.3


def is_crop_gold(p):
    """straw / gold / orange / cream pixels of a ripe grain (not the soil, not the dark outline)"""
    h, s, v = _hsv(p)
    if is_soil(p):
        return False
    return v > 0.42 and (0.05 <= h <= 0.17 or (s < 0.4 and v > 0.6))


def bottom_of(im):
    bb = im.getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()
    return bb[3] - 1 if bb else im.height - 1


def to_green(im, ramp=GREEN_RAMP, bias=0.0, soil_rows=11):
    """swap the gold/straw of a ripe sprite for greens (light/dark order kept); the soil mound stays"""
    out = im.copy()
    px = out.load()
    bot = bottom_of(im)
    for y in range(out.height):
        for x in range(out.width):
            p = px[x, y]
            if p[3] < 128:
                continue
            h, s, v = _hsv(p)
            in_soil = y > bot - soil_rows and is_soil(p)
            if in_soil:
                continue
            if v < 0.36 and 0.02 <= h <= 0.14 and s > 0.3:      # dark amber outline of the ears
                px[x, y] = ramp[0]
            elif (0.04 <= h <= 0.18 and s > 0.28 and v >= 0.36) or (s < 0.4 and v > 0.62):
                t = max(0.0, min(1.0, (v - 0.40) / 0.6 + bias))
                px[x, y] = ramp[1 + int(round(t * (len(ramp) - 2)))]
    return out


def retint(im, fn):
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            p = px[x, y]
            if p[3] >= 128:
                q = fn(p)
                if q:
                    px[x, y] = q
    return out


def shrink(im, k, anchor_bottom=True):
    """nearest-ish downscale to k (0..1) of the size, bottom-centre anchored on the same canvas"""
    w, h = im.size
    nw, nh = max(1, int(round(w * k))), max(1, int(round(h * k)))
    sm = im.resize((nw, nh), Image.BOX)
    px = sm.load()
    for y in range(nh):          # alpha back to hard edges
        for x in range(nw):
            p = px[x, y]
            px[x, y] = (p[0], p[1], p[2], 255 if p[3] > 110 else 0)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.alpha_composite(sm, ((w - nw) // 2, h - nh))
    return out
