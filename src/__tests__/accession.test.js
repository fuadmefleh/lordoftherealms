import { describe, it, expect, beforeEach } from 'vitest';
import { Utils } from '../core/utils.js';
import { Accession } from '../systems/accession.js';
import { Throne } from '../systems/throne.js';

function mk(opts = {}) {
    const tile = { q: 5, r: 5, kingdom: opts.owner || null, terrain: { passable: true },
        settlement: { name: 'Wick', type: 'village', population: 60, kingdom: opts.owner || null, happiness: opts.happiness ?? 50, economy: { gold: 10 } } };
    const owner = opts.owner ? { id: opts.owner, name: 'Rhoden', isAlive: true, territory: [{ q: 5, r: 5 }], population: 900, relations: {} } : null;
    const world = {
        day: 100, events: [], kingdoms: owner ? [owner] : [],
        getTile: (q, r) => (q === 5 && r === 5 ? tile : null),
        getKingdom: (id) => (owner && owner.id === id ? owner : null),
    };
    const player = { name: 'Ayla', q: 5, r: 5, gold: 1000, renown: 10, karma: 0, reputation: {}, colonies: [], house: { prestige: 40 } };
    return { tile, owner, world, player };
}

describe('Accession (inviting a place to join)', () => {
    beforeEach(() => Utils.setSeed(7));

    it('an unclaimed village can be asked; a capital or own town cannot', () => {
        const { tile, world, player } = mk();
        expect(Accession.assess(player, world, tile).ok).toBe(true);
        tile.settlement.type = 'capital';
        expect(Accession.assess(player, world, tile).ok).toBe(false);
        tile.settlement.type = 'village';
        player.colonies.push({ q: 5, r: 5 });
        tile.settlement.colony = { isPlayerColony: true };
        expect(Accession.assess(player, world, tile).ok).toBe(false);
    });

    it('a gift raises the odds and goes into the town purse (real coin)', () => {
        const { tile, world, player } = mk();
        const none = Accession.assess(player, world, tile, 0).chance;
        const some = Accession.assess(player, world, tile, 300).chance;
        expect(some).toBeGreaterThan(none);
        const before = player.gold + tile.settlement.economy.gold;
        Accession.invite(player, world, tile, { gift: 300 });
        expect(player.gold + tile.settlement.economy.gold).toBe(before);
        expect(tile.settlement.economy.gold).toBeGreaterThanOrEqual(310);
    });

    it('a foreign town is harder than an unclaimed one, and restlessness helps', () => {
        const free = mk();
        const sworn = mk({ owner: 'rhoden' });
        const restive = mk({ owner: 'rhoden', happiness: 10 });
        const a = Accession.assess(free.player, free.world, free.tile).chance;
        const b = Accession.assess(sworn.player, sworn.world, sworn.tile).chance;
        const c = Accession.assess(restive.player, restive.world, restive.tile).chance;
        expect(b).toBeLessThan(a);
        expect(c).toBeGreaterThan(b);
    });

    it('a yes makes it your colony (counts for Form Kingdom); a no sets a cooldown', () => {
        let joined = null, declined = null;
        for (let seed = 1; seed < 60 && !(joined && declined); seed++) {
            Utils.setSeed(seed);
            const m = mk({ owner: 'rhoden' });
            const r = Accession.invite(m.player, m.world, m.tile, { gift: 800 });
            if (r.success && !joined) joined = { r, ...m };
            if (!r.success && !declined) declined = { r, ...m };
        }
        expect(joined).toBeTruthy();
        expect(joined.tile.settlement.colony.isPlayerColony).toBe(true);
        expect(joined.player.colonies.length).toBe(1);
        expect(joined.owner.territory.length).toBe(0);
        expect(joined.player.reputation.rhoden).toBeLessThan(0);
        expect(Throne.heldSettlements(joined.player, joined.world).length).toBe(1);
        expect(declined).toBeTruthy();
        expect(declined.tile.settlement.accession.until).toBeGreaterThan(declined.world.day);
        expect(Accession.assess(declined.player, declined.world, declined.tile).ok).toBe(false);
    });

    it('you must stand there', () => {
        const { tile, world, player } = mk();
        player.q = 9;
        expect(Accession.invite(player, world, tile).success).toBe(false);
    });
});
