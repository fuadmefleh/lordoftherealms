"""Tiny pixel painter for the crop sprites (32px cells, LPC crops.png palette).
A sprite is a dict of (x,y)->rgba on a W x H canvas. Layers: 'mass' pixels get the sheet's dark
outline; 'fine' pixels (thin stalks, awns, petals) are drawn after the outline, without one."""
import random
from PIL import Image

OUT = (0, 48, 35, 255)
G0 = (0, 67, 55, 255)     # deepest teal green
G1 = (16, 91, 45, 255)    # dark green
G2 = (57, 126, 0, 255)    # mid green
G3 = (129, 161, 0, 255)   # light green
G4 = (168, 190, 59, 255)  # highlight green
G5 = (207, 220, 120, 255)  # pale lime
Y0 = (116, 74, 51, 255)   # brown dark
Y1 = (136, 92, 60, 255)   # brown
Y2 = (184, 135, 81, 255)  # tan dark
Y3 = (230, 170, 80, 255)  # straw dark
Y4 = (255, 213, 88, 255)  # gold
Y5 = (255, 226, 140, 255)  # gold light
Y6 = (255, 238, 191, 255)  # cream
O1 = (255, 123, 58, 255)
R1 = (164, 4, 37, 255)
R2 = (239, 71, 85, 255)
R3 = (242, 121, 129, 255)
SH = (47, 32, 37, 153)
W0 = (255, 255, 255, 255)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(4))


class Sprite:
    def __init__(self, w=32, h=32):
        self.w, self.h = w, h
        self.mass = {}
        self.fine = {}
        self.under = {}

    # -- primitives ------------------------------------------------------------------------
    def p(self, x, y, c, layer='mass'):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            getattr(self, layer)[(x, y)] = c

    def line(self, x0, y0, x1, y1, c, layer='fine'):
        x0, y0, x1, y1 = int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1))
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            self.p(x0, y0, c, layer)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def ell(self, cx, cy, rx, ry, cols, layer='mass'):
        """filled ellipse, shaded top-left light -> bottom-right dark; cols = [light, mid, dark]"""
        for y in range(int(cy - ry - 1), int(cy + ry + 2)):
            for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                dx, dy = (x + 0.5 - cx) / max(rx, 0.1), (y + 0.5 - cy) / max(ry, 0.1)
                d = dx * dx + dy * dy
                if d <= 1.0:
                    s = (dx + dy) * 0.5 + 0.1 * (d - 0.5)   # -1..1, top-left negative
                    c = cols[0] if s < -0.3 else (cols[1] if s < 0.35 or len(cols) < 3 else cols[2])
                    self.p(x, y, c, layer)

    def blade(self, x, y, ang, ln, wd, cols, layer='mass', curve=0.0):
        """a leaf blade from (x,y) pointing at angle ang (deg, 0 = right, -90 = up)"""
        import math
        steps = max(int(ln * 2), 2)
        for i in range(steps + 1):
            t = i / steps
            a = math.radians(ang + curve * t * 40)
            px = x + math.cos(a) * ln * t
            py = y + math.sin(a) * ln * t
            w = wd * (1 - t) ** 0.7 * (1 if t > 0.12 else 0.6)
            n = max(int(round(w)), 1)
            for k in range(-(n // 2), n - n // 2):
                nx = px - math.sin(a) * k
                ny = py + math.cos(a) * k
                c = cols[0] if k < 0 else (cols[1] if (len(cols) < 3 or k == 0 or t < 0.5) else cols[2])
                if len(cols) >= 3 and k > 0:
                    c = cols[2]
                self.p(nx, ny, c, layer)

    def shadow(self, cx, cy, rx, ry):
        for y in range(int(cy - ry - 1), int(cy + ry + 2)):
            for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                if ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1:
                    self.under[(x, y)] = SH

    # -- output ----------------------------------------------------------------------------
    def render(self, outline=True):
        im = Image.new('RGBA', (self.w, self.h), (0, 0, 0, 0))
        px = im.load()
        for (x, y), c in self.under.items():
            px[x, y] = c
        if outline:
            for (x, y) in list(self.mass):
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    q = (x + dx, y + dy)
                    if q not in self.mass and 0 <= q[0] < self.w and 0 <= q[1] < self.h:
                        px[q] = OUT
        for (x, y), c in self.mass.items():
            px[x, y] = c
        for (x, y), c in self.fine.items():
            px[x, y] = c
        return im
