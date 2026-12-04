/**
 * Ordinary road traffic (systems/roadTraffic.js): carters, peddlers, pilgrims
 * and the rest are drawn out of real towns and returned to them — people and
 * coin conserved — saved with the world, deterministic, capped, and met by the
 * player on the road.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { CoinCensus } from '../systems/coinCensus.js';
import { MoneySupply } from '../world/moneySupply.js';
import { RoadTraffic } from '../systems/roadTraffic.js';
import { SaveLoad } from '../systems/saveLoad.js';
import { loadData, newGame, endDay } from './playtest/harness.js';

let logSpy, warnSpy;
beforeAll(async () => {
    await loadData();
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
}, 120000);
afterAll(() => { logSpy && logSpy.mockRestore(); warnSpy && warnSpy.mockRestore(); });

describe('road traffic', () => {
    it('puts travellers on the road, within the cap, and the coin census still closes', () => {
        const g = newGame(101, { kingdomCount: 4 });
        g.autoUpkeep = 'full';
        const live = () => { g.player.health = 100; g.player.starvationDays = 0; };
        const w = g.world;
        const cap = RoadTraffic.cap(w);
        for (let d = 0; d < 8; d++) { live(); endDay(g); }
        const w0 = CoinCensus.total(w, g.player).total;
        const b0 = MoneySupply.bookedChange(w);
        let peak = 0;
        for (let d = 0; d < 100; d++) {
            live();
            endDay(g);
            peak = Math.max(peak, RoadTraffic.folk(w).length);
        }
        expect(peak).toBeGreaterThan(5);
        expect(peak).toBeLessThanOrEqual(cap);
        expect(w.roadTraffic.stats.spawned).toBeGreaterThan(10);
        expect(w.roadTraffic.stats.arrived).toBeGreaterThan(0);
        for (const u of RoadTraffic.folk(w)) {
            expect(u.crewFrom).toBeTruthy();
            expect(u.population).toBeGreaterThan(0);
        }
        // (the road money and goods came out of towns and went back: no coin from nowhere)
        const w1 = CoinCensus.total(w, g.player).total;
        const unbooked = (w1 - w0) - (MoneySupply.bookedChange(w) - b0);
        expect(Math.abs(unbooked)).toBeLessThan(5);
    }, 300000);

    it('is deterministic for a seed and survives a save round trip', () => {
        const run = () => {
            const g = newGame(7);
            for (let d = 0; d < 25; d++) endDay(g);
            return g;
        };
        const a = run();
        const b = run();
        const sig = (g) => RoadTraffic.folk(g.world).map(u => `${u.kind}@${u.q},${u.r}>${u.targetQ},${u.targetR}`).join('|');
        expect(sig(a)).toBe(sig(b));
        const saved = JSON.parse(JSON.stringify(SaveLoad.serializeUnits(a.world.units)));
        const back = SaveLoad.restoreUnits(saved).filter(u => u.type === 'road_folk' && !u.destroyed);
        expect(back.length).toBe(RoadTraffic.folk(a.world).length);
        const st = JSON.parse(JSON.stringify(RoadTraffic.serialize(a.world)));
        expect(st.stats.spawned).toBe(a.world.roadTraffic.stats.spawned);
    }, 300000);

    it('lets the player hail and buy from a pack, and keeps books honest', () => {
        const g = newGame(101);
        const w = g.world;
        for (let d = 0; d < 20; d++) endDay(g);
        const trader = RoadTraffic.folk(w).find(u => Object.keys(u.inventory || {}).length);
        expect(trader).toBeTruthy();
        g.player.q = trader.q; g.player.r = trader.r;
        g.player.gold = 5000;
        expect(RoadTraffic.meetable(g.player, w)).toContain(trader);
        const offer = RoadTraffic.offers(trader)[0];
        const purse0 = trader.purse;
        const r = RoadTraffic.buy(g.player, w, trader.id, offer.id, 1);
        expect(r.success).toBe(true);
        expect(g.player.gold).toBe(5000 - r.cost);
        expect(trader.purse).toBeCloseTo(purse0 + r.cost, 2);
        expect(RoadTraffic.talk(trader).length).toBeGreaterThan(5);
    }, 300000);
});
