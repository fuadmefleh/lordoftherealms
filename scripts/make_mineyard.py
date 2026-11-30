"""
The mine yard's props (PixelLab bitforge sprites, assets/lpc/new/mineyard/source/<id>.png, transparent),
each cropped to itself, scaled (nearest up, then smoothed down) to fit its tiles box at FILL, stood on the
box's bottom and centred across it, one PNG per prop under assets/lpc/new/mineyard/<id>.png, with
data/mineYard.json "art": { id: { w, h, tilesW, tilesH } } (128 px a tile, as the graves' art).

Run from the repo root: python scripts/make_mineyard.py
"""
import json
import os

import numpy as np
from PIL import Image

TILE = 128
FILL = 0.94
OUT = 'assets/lpc/new/mineyard'
SRC = os.path.join(OUT, 'source')
# id: (tilesW, tilesH)
BOXES = {
    'headframe': (3, 4), 'adit_mouth': (3, 2), 'spoil_heap': (2, 1), 'ore_cart': (2, 1), 'timber_props': (2, 1),
    'pump_house': (2, 2), 'miners_shed': (3, 3), 'rubble': (2, 1), 'vent_stack': (1, 2), 'smelter': (2, 2),
    'stretcher': (1, 1),
    'blocks_limestone': (2, 1), 'blocks_marble': (2, 1), 'blocks_slate': (2, 1), 'blocks_clay': (2, 1),
    'face_limestone': (4, 3), 'face_marble': (4, 3), 'face_slate': (4, 3), 'face_clay': (4, 3),
}


def main():
    art = {}
    for pid, (tw, th) in BOXES.items():
        f = os.path.join(SRC, pid + '.png')
        if not os.path.exists(f):
            print('missing', pid)
            continue
        im = Image.open(f).convert('RGBA')
        a = np.array(im)[..., 3]
        ys, xs = np.where(a > 24)
        im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        bw, bh = tw * TILE, th * TILE
        s = min(bw * FILL / im.width, bh * FILL / im.height)
        k = max(1, int(np.ceil(s)))
        im = im.resize((im.width * k, im.height * k), Image.NEAREST)
        im = im.resize((max(1, round(im.width * s / k)), max(1, round(im.height * s / k))), Image.LANCZOS)
        c = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
        c.paste(im, ((bw - im.width) // 2, bh - im.height - 2), im)
        c.save(os.path.join(OUT, pid + '.png'))
        art[pid] = {'w': bw, 'h': bh, 'tilesW': tw, 'tilesH': th}
    p = 'data/mineYard.json'
    d = json.load(open(p)) if os.path.exists(p) else {}
    d['art'] = art
    json.dump(d, open(p, 'w'), indent=2)
    print(len(art), 'props')


if __name__ == '__main__':
    main()
