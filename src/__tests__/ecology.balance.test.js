// Balance probe for the wilderness ecology (skipped unless ECO_PROBE=1):
//   ECO_PROBE=1 npx vitest run src/__tests__/ecology.balance.test.js
// Prints (1) gold-equivalent per run of the standing orders' hunt / forage / fish and odd jobs at several skill ranks,
// by season, on a land worked every day; (2) how fast a hamlet's lands deplete under heavy take and how fast they recover.
import { describe, it, beforeAll, vi } from 'vitest';
import { loadData, newGame } from './playtest/harness.js';
import { StandingOrders } from '../player/standingOrders.js';
import { PracticeSkills } from '../systems/practiceSkills.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { Ecology } from '../world/ecology.js';
import { Utils } from '../core/utils.js';

const ON = !!process.env.ECO_PROBE;
const run = ON ? describe : describe.skip;

beforeAll(async () => {
    if (!ON) return;
    await loadData();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
}, 120000);

const worth = (inv) => {
    let g = 0;
    for (const [id, n] of Object.entries(inv || {})) {
        const def = PlayerEconomy.GOODS && PlayerEconomy.GOODS[String(id).toUpperCase()];
        g += (def ? def.basePrice : 0) * (n || 0);
    }
    return g;
};
const fresh = (p) => {
    p.actionPoints = 10;
    Object.assign(p.needs, { hunger: 90, energy: 90, hygiene: 90, comfort: 90, social: 90, fun: 90 });
    p.health = p.maxHealth || 100;
};

run('ecology balance', () => {
    it('gold per run by order, rank and season (a land worked every day)', () => {
        const rows = [];
        for (const lvl of [1, 4, 8]) {
            for (const order of ['hunt', 'gather-forage', 'gather-fish', 'work']) {
                const { world, player } = newGame(4242, { terrainGen: 3 });
                Utils.setSeed(99);
                let t;
                if (order === 'gather-fish') t = world.tiles.flat().find(x => x && x.terrain && x.terrain.passable && !x.settlement && StandingOrders._fishSpot(world, x));
                else if (order === 'work') t = world.getTile(player.q, player.r);
                else t = world.tiles.flat().find(x => x && x.terrain && ['forest', 'woodland'].includes(x.terrain.id) && !x.settlement);
                player.q = t.q; player.r = t.r;
                PracticeSkills.setLevel(player, 'hunting', lvl);
                PracticeSkills.setLevel(player, 'foraging', lvl);
                PracticeSkills.setLevel(player, 'fishing', lvl);
                const id = order.startsWith('gather') ? 'gather' : order;
                const bySeason = { Spring: [0, 0], Summer: [0, 0], Autumn: [0, 0], Winter: [0, 0] };
                for (let day = 1; day <= 360; day++) {
                    world.day = day;
                    fresh(player);
                    player.gold = 500;
                    player.inventory = { bow: 1, arrows: 60, wooden_bow: 1, short_bow: 1, bread: 5, fishing_rod: 1 };
                    const before = { ...player.inventory };
                    StandingOrders.set(player, id);
                    const gold0 = player.gold;
                    const res = StandingOrders.run(player, world);
                    const inv = {};
                    for (const [k, v] of Object.entries(player.inventory)) if ((v || 0) > (before[k] || 0)) inv[k] = v - (before[k] || 0);
                    const g = worth(inv) + (player.gold - gold0);
                    const s = Ecology.seasonOf(day);
                    bySeason[s][0] += res && res.ran ? g : 0;
                    bySeason[s][1]++;
                }
                const avg = Object.fromEntries(Object.entries(bySeason).map(([s, [g, n]]) => [s, Math.round(g / n * 10) / 10]));
                const all = Object.values(bySeason).reduce((a, [g]) => a + g, 0) / 360;
                rows.push({ skill: lvl, order, perRun: Math.round(all * 10) / 10, ...avg });
            }
        }
        process.stdout.write(`\nGOLD PER RUN (one run a day, same land)\n${rows.map(r => JSON.stringify(r)).join('\n')}\n`);
    }, 600000);

    it('how fast a hamlet\'s lands deplete and recover', () => {
        const towns = [{ q: 5, r: 5, population: 120, name: 'Hamlet' }];
        const w = { day: 1, getTile: (q, r) => ({ q, r, terrain: { id: 'forest' } }), getSettlementViews: () => towns };
        const out = [];
        for (const kind of ['game', 'fish', 'forage']) {
            for (const perDay of [1, 2, 3]) {
                w.ecology = undefined;
                const t = { q: 6, r: 5, terrain: { id: 'forest' } };
                let thin = null, bare = null, day = 100; // start of summer-ish: day 100 is winter? (seasons: 30 days)
                const start = 31; // Summer
                for (day = start; day < start + 120; day++) {
                    for (let i = 0; i < perDay; i++) Ecology.take(w, t, kind, 1, { day });
                    const a = Ecology.abundance(w, t, kind, day, 'river');
                    if (thin == null && a < 0.45) thin = day - start + 1;
                    if (bare == null && a < 0.22) bare = day - start + 1;
                    if (bare != null) break;
                }
                // recovery from the day it went bare, left alone: days to fair (>= 0.45 abundance) and to whole
                const from = day;
                let fair = null, whole = null;
                for (let d = from; d < from + 400; d++) {
                    const a = Ecology.abundance(w, t, kind, d, 'river');
                    const f = Ecology.fill(w, t, kind, d);
                    if (fair == null && a >= 0.45) fair = d - from;
                    if (whole == null && f >= Ecology.cap(w, t.q, t.r, kind, d) - 0.05) { whole = d - from; break; }
                }
                out.push({ kind, takesPerDay: perDay, daysToThin: thin, daysToBare: bare, recoverFair: fair, recoverWhole: whole, startSeason: Ecology.seasonOf(from) });
            }
        }
        process.stdout.write(`\nDEPLETION / RECOVERY (a hamlet, from full, starting Summer)\n${out.map(r => JSON.stringify(r)).join('\n')}\n`);
    });
});
