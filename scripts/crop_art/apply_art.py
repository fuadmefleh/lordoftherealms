"""Write each crop's `art` block (and the new `extra` sheet) into data/crops.json, line by line."""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, '..', '..', 'data', 'crops.json')
extra = json.load(open(os.path.join(HERE, 'art_map.json')))


def cells(a):
    return '[' + ','.join(str(x) for x in a) + ']'


def art_str(a):
    return '{ "sheet": "%s", "stages": [%s], "ripe": %s }' % (a['sheet'], ','.join(cells(c) for c in a['stages']), cells(a['ripe']))


def lpc(col, rows=(1, 3, 5, 7), h=None):
    cs = [[col, r] + ([h] if h else []) for r in rows]
    return {'sheet': 'crops', 'stages': cs[:3], 'ripe': cs[3]}


LPC = {
    'onion': lpc(13), 'leek': lpc(15),  'parsnip': lpc(7), 'beet': lpc(9),
    'kale': lpc(4, (11, 13, 15, 17)), 'pumpkin': lpc(27),
    'beans': lpc(29, (11, 13, 15, 17)), 'peas': lpc(31, (11, 13, 15, 17)),
    'grapevine': lpc(24, (11, 13, 15, 17)), 'hops': lpc(30, (11, 13, 15, 17)),
    'hemp': {'sheet': 'crops', 'stages': [[30, 1], [30, 3, 2], [30, 5, 2]], 'ripe': [30, 9, 2]},
    'herbs': lpc(9, (11, 13, 15, 17)),
    'apple': {'sheet': 'crops', 'stages': [[29, 21], [29, 23, 2], [29, 29, 2]], 'ripe': [29, 27, 2]},
}
art = dict(LPC)
art.update(extra)

src = open(PATH, encoding='utf8').read()
out = []
for line in src.split('\n'):
    m = re.match(r'^(\s+)"([a-z_]+)": \{ "name"', line)
    if m and m.group(2) in art:
        line = re.sub(r'"art": \{.*?\}(?=, "family")', lambda _: '"art": ' + art_str(art[m.group(2)]), line, count=1)
        art.pop(m.group(2))
    out.append(line)
text = '\n'.join(out)
if "\"extra\": \"assets" not in text:
    text = text.replace('"wheat": "assets/lpc/ThatchedHouses/tilesets/wheat.png" }', '"wheat": "assets/lpc/ThatchedHouses/tilesets/wheat.png", "extra": "assets/lpc/new/crops_extra.png" }', 1)
open(PATH, 'w', encoding='utf8', newline='\n').write(text)
print('unused:', list(art))
