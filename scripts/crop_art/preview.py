"""Contact sheets for the crop sprites."""
from PIL import Image


def sheet(rows, out, sc=6):
    """rows: list of lists of PIL images (bottom-aligned in their cells)"""
    cw = max(i.width for r in rows for i in r) + 2
    ch = max(i.height for r in rows for i in r) + 2
    o = Image.new('RGBA', (cw * max(len(r) for r in rows), ch * len(rows)), (120, 150, 110, 255))
    for y, r in enumerate(rows):
        for x, i in enumerate(r):
            o.alpha_composite(i, (x * cw, y * ch + ch - i.height))
    o = o.resize((o.width * sc, o.height * sc), Image.NEAREST)
    o.save(out)
