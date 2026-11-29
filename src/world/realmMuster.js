// ============================================
// REALM MUSTER — a realm's soldiers are its towns' people
// ============================================
// Every man a realm puts under arms comes out of one of its towns' head count
// (settlement.population, by stratum: labourers first, as the player's levies
// in player/playerMilitary/levies.js), and every man it sends home goes back
// into one. The draw is weighted by what each town can spare above a floor
// (`floor` people, or `keep` of its people, whichever is more), so a hamlet is
// never emptied and the big towns give the most; the return is weighted by
// size. A coin bounty paid for the men goes into the purses of the towns that
// gave them. Host victuals come out of the towns' granaries (economy.food)
// and go back when the host comes home.
//
// Pure world-layer model: no RNG (whole men split by largest remainder, ties
// by map order), no imports above world/.

import { TownLabour } from './townLabour.js';
import { Economy } from './economy.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Split whole `n` over `weights` by largest remainder (deterministic). → integer array */
function _split(n, weights) {
    const total = weights.reduce((s, w) => s + w, 0);
    const out = weights.map(() => 0);
    if (!(n > 0) || !(total > 0)) return out;
    let given = 0;
    const rem = [];
    for (let i = 0; i < weights.length; i++) {
        const exact = n * weights[i] / total;
        out[i] = Math.floor(exact);
        given += out[i];
        rem.push([exact - out[i], i]);
    }
    rem.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let j = 0; given < n && j < rem.length; j++) {
        if (weights[rem[j][1]] > 0) { out[rem[j][1]]++; given++; }
    }
    return out;
}

export const RealmMuster = {
    /** A town keeps at least this many people, or this share of them. */
    FLOOR: 30,
    KEEP: 0.5,
    /** A granary keeps at least this share of its food when it victuals a host. */
    FOOD_KEEP: 0.5,

    /** The realm's live towns (its own banner). */
    towns(kingdom, world) {
        if (!kingdom || !world) return [];
        if (typeof world.getSettlementViews === 'function') {
            return world.getSettlementViews().filter(s => s && s.kingdom === kingdom.id);
        }
        const out = [];
        if (Array.isArray(kingdom.territory) && typeof world.getTile === 'function') {
            for (const t of kingdom.territory) {
                const tile = world.getTile(t.q, t.r);
                if (tile && tile.settlement && tile.settlement.kingdom === kingdom.id) out.push(tile.settlement);
            }
        }
        return out;
    },

    /** How many people a town can give up and keep its floor. */
    spare(settlement, opts = {}) {
        const pop = Math.max(0, Math.floor(_num(settlement && settlement.population)));
        const floor = Math.max(_num(opts.floor, RealmMuster.FLOOR), Math.ceil(pop * _num(opts.keep, RealmMuster.KEEP)));
        return Math.max(0, pop - floor);
    },

    /** Take `men` people out of a town's head count (labourers first). → taken */
    takeHeads(settlement, men) {
        men = Math.max(0, Math.floor(men));
        if (!settlement || !men) return 0;
        const pop = Math.max(0, _num(settlement.population));
        men = Math.min(men, Math.floor(pop));
        const lab = settlement.labour;
        if (lab && TownLabour._valid(lab)) {
            const delta = {};
            let left = men;
            for (const s of ['peasants', 'artisans', 'merchants']) {
                const have = Math.floor(pop * _num(lab.sh[s]));
                const t = Math.min(left, have);
                if (t > 0) { delta[s] = -t; left -= t; }
            }
            if (left > 0) delta.peasants = _num(delta.peasants) - left;
            TownLabour._shift(settlement, lab, delta);
        } else {
            settlement.population = Math.max(0, Math.round(pop - men));
        }
        return men;
    },

    /** Put `men` people back into a town's head count (as labourers). */
    giveHeads(settlement, men) {
        men = Math.max(0, Math.floor(men));
        if (!settlement || !men) return 0;
        const lab = settlement.labour;
        if (lab && TownLabour._valid(lab)) TownLabour._shift(settlement, lab, { peasants: men });
        else settlement.population = Math.max(0, Math.round(_num(settlement.population) + men));
        return men;
    },

    /**
     * Draw up to `men` out of `towns` (live settlements), weighted by what each
     * can spare. → { men, towns: [{ settlement, men }] }
     */
    drawFrom(towns, men, opts = {}) {
        const out = { men: 0, towns: [] };
        const want = Math.max(0, Math.floor(men));
        const list = (towns || []).filter(Boolean);
        if (!want || !list.length) return out;
        const spare = list.map(s => RealmMuster.spare(s, opts));
        const can = spare.reduce((s, x) => s + x, 0);
        const shares = _split(Math.min(want, can), spare);
        for (let i = 0; i < list.length; i++) {
            const n = Math.min(shares[i], spare[i]);
            if (!(n > 0)) continue;
            const t = RealmMuster.takeHeads(list[i], n);
            if (t > 0) { out.men += t; out.towns.push({ settlement: list[i], men: t }); }
        }
        return out;
    },

    /** Send `men` home into `towns`, weighted by size. → men placed */
    returnTo(towns, men) {
        const n = Math.max(0, Math.floor(men));
        const list = (towns || []).filter(Boolean);
        if (!n || !list.length) return 0;
        const w = list.map(s => Math.max(1, _num(s.population)));
        const shares = _split(n, w);
        let placed = 0;
        for (let i = 0; i < list.length; i++) placed += RealmMuster.giveHeads(list[i], shares[i]);
        return placed;
    },

    /** Raise up to `men` from the realm's towns. → { men, towns } */
    draw(kingdom, world, men, opts = {}) {
        return RealmMuster.drawFrom(opts.towns || RealmMuster.towns(kingdom, world), men, opts);
    },

    /**
     * Send `men` home to the realm's towns; a realm with no town left sends
     * them to the nearest town of any banner to (opts.q, opts.r) or its capital.
     * → men placed
     */
    release(kingdom, world, men, opts = {}) {
        const n = Math.max(0, Math.floor(men));
        if (!n) return 0;
        let towns = opts.towns || RealmMuster.towns(kingdom, world);
        if (!towns.length) {
            const at = opts.q != null ? opts : (kingdom && kingdom.capital) || null;
            const s = at ? RealmMuster.nearestTown(world, at.q, at.r) : null;
            towns = s ? [s] : [];
        }
        return RealmMuster.returnTo(towns, n);
    },

    /** The nearest live town to (q, r) of any banner, or null. */
    nearestTown(world, q, r) {
        if (!world || typeof world.getSettlementViews !== 'function' || !Number.isFinite(q) || !Number.isFinite(r)) return null;
        let best = null, bestD = Infinity;
        for (const s of world.getSettlementViews()) {
            if (!s || !Number.isFinite(s.q)) continue;
            const dq = Math.abs(s.q - q), w = _num(world.width, 0);
            const d = Math.max(w > 0 ? Math.min(dq, w - dq) : dq, Math.abs(s.r - r));
            if (d < bestD) { bestD = d; best = s; }
        }
        return best;
    },

    /** Other towns near `town`: its own realm's first, then by distance (at most `max`). */
    neighbours(world, town, max = 8) {
        if (!world || !town || typeof world.getSettlementViews !== 'function') return [];
        const w = _num(world.width, 0);
        const dist = (s) => {
            const dq = Math.abs(s.q - town.q);
            return Math.max(w > 0 ? Math.min(dq, w - dq) : dq, Math.abs(s.r - town.r));
        };
        return world.getSettlementViews()
            .filter(s => s && s !== town && !(s.q === town.q && s.r === town.r))
            .map(s => ({ s, own: s.kingdom === town.kingdom ? 0 : 1, d: dist(s) }))
            .sort((a, b) => a.own - b.own || a.d - b.d)
            .slice(0, max)
            .map(e => e.s);
    },

    /** People come to `town` from its neighbours (never below their floors). → arrived */
    migrateTo(world, town, n) {
        // (its own realm's towns first; the rest from beyond its borders)
        const near = RealmMuster.neighbours(world, town);
        const own = near.filter(s => s.kingdom === town.kingdom);
        let got = RealmMuster.drawFrom(own, n).men;
        if (got < n) got += RealmMuster.drawFrom(near.filter(s => s.kingdom !== town.kingdom), n - got).men;
        return RealmMuster.giveHeads(town, got);
    },

    /** People leave `town` (keeping `minPop`) for its neighbours. → left */
    migrateFrom(world, town, n, minPop = 10) {
        const near = RealmMuster.neighbours(world, town, 4);
        if (!town || !near.length) return 0;
        const can = Math.max(0, Math.floor(_num(town.population)) - minPop);
        const left = RealmMuster.takeHeads(town, Math.min(Math.floor(n), can));
        RealmMuster.returnTo(near, left);
        return left;
    },

    /**
     * Pay `gold` into the purses of the towns that gave the men (by men given).
     * → paid (what a town that barters could not take is left unpaid)
     */
    payTowns(drawn, gold) {
        const g = _num(gold);
        if (!(g > 0) || !drawn || !drawn.men) return 0;
        let paid = 0;
        for (const t of drawn.towns) paid += Economy.payTown(t.settlement, g * t.men / drawn.men);
        return Math.round(paid * 100) / 100;
    },

    /**
     * Victual a host: draw up to `amount` food from the towns' granaries
     * (economy.food), each keeping FOOD_KEEP of its stock. → food drawn
     */
    victualFrom(towns, amount) {
        const want = Math.max(0, Math.floor(_num(amount)));
        const list = (towns || []).filter(s => s && s.economy && Number.isFinite(s.economy.food) && s.economy.food > 0);
        if (!want || !list.length) return 0;
        const spare = list.map(s => Math.max(0, Math.floor(s.economy.food * (1 - RealmMuster.FOOD_KEEP))));
        const can = spare.reduce((s, x) => s + x, 0);
        const shares = _split(Math.min(want, can), spare);
        let got = 0;
        for (let i = 0; i < list.length; i++) {
            const n = Math.min(shares[i], spare[i]);
            if (!(n > 0)) continue;
            list[i].economy.food = Math.max(0, list[i].economy.food - n);
            got += n;
        }
        return got;
    },

    /** Victual a host out of its realm's granaries. → food drawn */
    victual(kingdom, world, amount, opts = {}) {
        return RealmMuster.victualFrom(opts.towns || RealmMuster.towns(kingdom, world), amount);
    },

    /** Food a host brings home back into the granaries (by size). → food stored */
    restock(towns, amount) {
        const n = Math.max(0, Math.floor(_num(amount)));
        const list = (towns || []).filter(s => s && s.economy && Number.isFinite(s.economy.food));
        if (!n || !list.length) return 0;
        const shares = _split(n, list.map(s => Math.max(1, _num(s.population))));
        for (let i = 0; i < list.length; i++) list[i].economy.food += shares[i];
        return n;
    },
};
