# Packs the chosen goods sprites (select.json: id -> [file, scale]) into assets/items/goods/goods2.png, tight-cropped,
# and writes items entries (sheet 'goods2') to stdout as JSON for data/itemSprites.json.
import json, os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sel = json.load(open(sys.argv[1], encoding='utf-8'))
cells = []
for i, (f, sc) in sel.items():
    im = Image.open(f).convert('RGBA')
    bb = im.getchannel('A').point(lambda a: 255 if a > 0 else 0).getbbox()
    cells.append((i, im.crop(bb), sc))
W, PAD = 512, 4
x = y = rowh = 0
placed = []
for i, im, sc in sorted(cells, key=lambda c: -c[1].height):
    if x + im.width + PAD > W: x, y, rowh = 0, y + rowh + PAD, 0
    placed.append((i, im, sc, x, y)); x += im.width + PAD; rowh = max(rowh, im.height)
sheet = Image.new('RGBA', (W, y + rowh + PAD), (0, 0, 0, 0))
items = {}
for i, im, sc, px, py in placed:
    sheet.paste(im, (px, py))
    items[i] = ['goods2', px, py, im.width, im.height] + ([sc] if sc != 1 else [])
sheet.save(os.path.join(ROOT, 'assets', 'items', 'goods', 'goods2.png'))
json.dump(items, open(sys.argv[2], 'w'))
print(len(items), sheet.size)
