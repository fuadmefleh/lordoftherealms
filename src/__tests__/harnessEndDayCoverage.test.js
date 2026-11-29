// The headless harness (playtest/harness.js endDay) keeps step with the real
// day's end (ui/game/endDay.js): every daily `X.process…(` / `X.updatePrices(`
// call endDay.js makes — and the systems of its `for (const sys of [A, B])`
// loops — is made by the harness too, so a bot run ticks the same world a
// player's End Turn does. A daily system added to endDay.js and not to the
// harness fails here. View-only calls (the street map's fields, the town's
// crowd reshuffled) are listed in VIEW_ONLY with the reason the harness skips
// them. And a short harness run goes through every one without throwing.

import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadData, newGame, endDay } from './playtest/harness.js';

const END_DAY = fileURLToPath(new URL('../ui/game/endDay.js', import.meta.url));
const HARNESS = fileURLToPath(new URL('./playtest/harness.js', import.meta.url));

/** Calls endDay.js makes that the harness need not: the view's half of the day. */
const VIEW_ONLY = {
    'TownProps.growFields': 'the street map on screen: its fields grown on the drawn tiles (no street map headless)',
    'InnerMap.reshuffleTownForNewDay': 'the street map on screen: its crowd shuffled for the new day (no street map headless)',
};

/** The daily calls of endDay.js as 'System.method'. */
function endDayCalls(src) {
    const out = new Set();
    for (const m of src.matchAll(/\b([A-Z][A-Za-z0-9]+)\.(process[A-Za-z]*|updatePrices)\(/g)) out.add(`${m[1]}.${m[2].replace(/(.)Steps$/, '$1')}`);
    for (const m of src.matchAll(/for \(const (\w+) of \[([A-Z][A-Za-z0-9, ]*)\]\)/g)) {
        // (the loop's body calls sys.<method>(…): the method named right after the loop variable)
        const body = src.slice(m.index, m.index + 400);
        const call = new RegExp(`\\b${m[1]}\\.(process[A-Za-z]*)\\(`).exec(body);
        for (const n of m[2].split(',').map(x => x.trim()).filter(Boolean)) out.add(`${n}.${call ? call[1] : 'processDay'}`);
    }
    return [...out];
}

beforeAll(async () => {
    await loadData();
});

describe('the harness day keeps step with endDay.js', () => {
    it('calls every daily system endDay.js calls (view-only ones excepted, with a reason)', () => {
        const ed = readFileSync(END_DAY, 'utf8');
        const harness = readFileSync(HARNESS, 'utf8');
        const calls = endDayCalls(ed);
        // (the reader works: these are certainly there)
        expect(calls).toEqual(expect.arrayContaining(['Townsfolk.processDay', 'MarketDynamics.updatePrices', 'FishTraps.processDay', 'Bourse.processDay']));
        const missing = calls.filter(c => !(c in VIEW_ONLY) && !harness.includes(`${c}(`));
        expect(missing).toEqual([]);
        // The view-only list stays honest: each still in endDay.js, each with its reason
        for (const [c, why] of Object.entries(VIEW_ONLY)) {
            expect(ed.includes(`${c}(`), c).toBe(true);
            expect(why.length > 8).toBe(true);
        }
    });

    it('a short harness run goes through every system without throwing', () => {
        const game = newGame(17);
        game.timing = {}; // (every step's label, each day: harness mark)
        for (let d = 0; d < 12; d++) {
            const r = endDay(game);
            expect(r.died == null || typeof r.died === 'string').toBe(true);
            if (r.died) break;
        }
        // the new calls are among the day's steps
        const steps = Object.keys(game.timing).join('|');
        for (const n of ['ShipOfficers', 'Betrothals', 'CrownMatches', 'Fratricide', 'CadaverSynod', 'Damnatio', 'FishTraps', 'Flaying', 'Immurement', 'Decimation', 'Interrogation', 'HeldProperties', 'Bequests', 'PlayerSchemes']) {
            expect(steps, n).toContain(`${n}.processDay`);
        }
    }, 120000);
});
