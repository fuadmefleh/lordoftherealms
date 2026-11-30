# Generates ground-item sprites for goods (PixelLab bitforge `create`, 64px, in the look of assets/items/goods/goods.png).
#   python scripts/goods_sprites/gen.py <outdir> <variants> <id> [id...]     (prompts in prompts.json; skips existing)
import json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'scripts', 'goods_sprites')
P = json.load(open(os.path.join(HERE, 'prompts.json'), encoding='utf-8'))
out, nvar, ids = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
os.makedirs(out, exist_ok=True)
STYLE = os.path.join(ROOT, 'assets', 'items', 'goods', 'goods.png')
jobs = [(i, v) for i in ids for v in range(nvar) if not os.path.exists(os.path.join(out, f'{i}__{v}.png'))]
def make(j):
    i, v = j
    f = os.path.join(out, f'{i}__{v}.png')
    cmd = ['node', os.path.join(ROOT, 'scripts', 'pixellab.mjs'), 'create', f, '--desc', P['prefix'] + P['items'][i] + P['suffix'],
           '--size', '64', '--view', 'side', '--seed', str(1000 + int(os.environ.get('GSOFF','0')) + v * 7919 + sum(map(ord, i))), '--neg', P['neg']]
    if '--nostyle' not in os.environ.get('GS', ''):
        cmd += ['--style', STYLE, '--crop', P.get('crop', '68,262,64,64'), '--strength', str(P.get('strength', 30))]
    for _ in range(40):
        r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
        if r.returncode == 0:
            print('made', f, flush=True); return
        e = (r.stderr or r.stdout)[-200:]
        if '429' in e: time.sleep(8); continue
        print('ERR', i, e, flush=True); return
with ThreadPoolExecutor(max_workers=3) as p: list(p.map(make, jobs))
print('done')
