# contact sheet: python contact.py <dir> <out.png> [prefix...]  (each cell 64px upscaled x3, labelled)
import os, sys
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
pre = sys.argv[3:]
fs = sorted(f for f in os.listdir(d) if f.endswith('.png') and (not pre or any(f.startswith(p) for p in pre)))
S, cols = 3, 6
cw, ch = 64 * S + 8, 64 * S + 18
rows = (len(fs) + cols - 1) // cols
im = Image.new('RGB', (cols * cw, rows * ch), (120, 150, 90))
dr = ImageDraw.Draw(im)
for k, f in enumerate(fs):
    a = Image.open(os.path.join(d, f)).convert('RGBA')
    a = a.resize((a.width * S, a.height * S), Image.NEAREST)
    x, y = (k % cols) * cw, (k // cols) * ch
    im.paste(a, (x + 4, y + 14), a)
    dr.text((x + 4, y + 2), f[:-4], fill=(255, 255, 255))
im.save(out)
