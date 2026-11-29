// ============================================
// MANPOWER — men taken out of real towns, and sent back to them
// ============================================
// The shared book behind every band that is made of men: an outlaw lair, a
// gang's crew, a rival House's hired guards, a mercenary company. Nobody is
// conjured: a man who joins comes out of a town's head count
// (settlement.population), and where the town keeps a roster of named people
// (systems/townsfolk.js settlement.folk) one of them in so many goes too.
//
//   draw     up to n men from the towns about (q, r), best-scored first, each
//            giving at most `share` of its people above `minPop`. → a part
//            { n, from: [{ q, r, n, pids }], carried, people }: `from` is the
//            ledger the band keeps; `carried` the coin the named men brought
//            from their purses (mode 'away'); `people` the named ones taken.
//   add      merge a part's ledger into the band's.
//   split    take n men off a ledger (newest first) → the removed ledger.
//   home     a ledger's men go back where they came from (the head count
//            again, the named ones home off the road).
//   bury     a ledger's men are dead (the named ones die on their rosters).
//   unknown  a ledger entry for men of an older save, of no known town.
//
// Two modes: 'away' (the men leave town: a lair, a company — the named ones
// marked p.away { band } and their purses carried), and 'tag' (they stay in
// town but work for the band: a gang's crew — the named ones tagged p.band,
// their purses their own). No dice: who goes is a sorted list.

import { Hex } from '../core/hex.js';
import { Townsfolk } from './townsfolk.js';

function _num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function _c2(v) { return Math.round(_num(v) * 100) / 100; }

function _live(world, q, r) {
    const t = world && typeof world.getTile === 'function' && Number.isFinite(q) ? world.getTile(q, r) : null;
    return t && t.settlement ? t.settlement : null;
}

function _views(world) {
    if (!world) return [];
    if (typeof world.getSettlementViews === 'function') return world.getSettlementViews();
    return typeof world.getAllSettlements === 'function' ? world.getAllSettlements() : [];
}

function _dist(world, q1, r1, q2, r2) {
    return Hex.wrappingDistance(q1, r1, q2, r2, (world && world.width) || 0);
}

export const Manpower = {
    /** Men a town can spare to one draw. */
    spare(s, share = 0.04, minPop = 40) {
        if (!s) return 0;
        return Math.max(0, Math.floor((_num(s.population) - minPop) * share));
    },

    /** Men on a ledger. */
    count(ledger) {
        if (!Array.isArray(ledger)) return 0;
        let n = 0;
        for (const e of ledger) n += Math.max(0, _num(e && e.n));
        return n;
    },

    /** A ledger entry for men of no known town (an older save's band). */
    unknown(n) {
        const k = Math.max(0, Math.round(_num(n)));
        return k > 0 ? [{ q: null, r: null, n: k, pids: [] }] : [];
    },

    /**
     * Up to n men from the towns about (q, r). opts: { radius (10), share
     * (0.04), minPop (40), score(s, d) → higher first (default: nearest),
     * filterTown(s, d), fit(p, s), mode ('away'|'tag'), tag, to (where they
     * are said to have gone), day, maxAge (50), minAge (16) }. → part
     */
    draw(world, q, r, n, opts = {}) {
        const out = { n: 0, from: [], carried: 0, people: [] };
        const want = Math.max(0, Math.floor(_num(n)));
        if (!world || !(want > 0) || !Number.isFinite(q)) return out;
        const radius = _num(opts.radius, 10);
        const share = _num(opts.share, 0.04);
        const minPop = _num(opts.minPop, 40);
        const towns = [];
        const seen = new Set();
        for (const v of _views(world)) {
            if (!v || !Number.isFinite(v.q)) continue;
            const key = `${v.q},${v.r}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const d = _dist(world, q, r, v.q, v.r);
            if (d > radius) continue;
            const s = _live(world, v.q, v.r);
            if (!s || !(Manpower.spare(s, share, minPop) > 0)) continue;
            if (typeof opts.filterTown === 'function' && !opts.filterTown(s, d)) continue;
            const sc = typeof opts.score === 'function' ? _num(opts.score(s, d)) : -d;
            towns.push({ s, q: v.q, r: v.r, d, sc });
        }
        towns.sort((a, b) => b.sc - a.sc || a.d - b.d || a.q - b.q || a.r - b.r);
        let left = want;
        for (const t of towns) {
            if (left <= 0) break;
            const k = Math.min(left, Manpower.spare(t.s, share, minPop));
            if (!(k > 0)) continue;
            const popBefore = Math.max(1, _num(t.s.population));
            t.s.population = Math.max(1, Math.round(popBefore - k));
            left -= k;
            out.n += k;
            const e = { q: t.q, r: t.r, n: k, pids: [] };
            Manpower._named(world, t, e, k, popBefore, opts, out);
            out.from.push(e);
        }
        out.carried = _c2(out.carried);
        return out;
    },

    /** The named ones among k men from town t (one in so many of its roster). */
    _named(world, t, e, k, popBefore, opts, out) {
        const folk = t.s.folk;
        if (!folk || !Array.isArray(folk.people)) return;
        const day = _num(opts.day, _num(world.day, 1));
        const res = Townsfolk.residents(folk);
        if (!res.length) return;
        // (the roster stands for the town: one named man in every population ÷ roster)
        let debt = _num(folk.manDebt) + k * res.length / popBefore;
        const take = Math.min(k, Math.floor(debt));
        if (!(take > 0)) { folk.manDebt = _c2(Math.min(3, debt)); return; }
        const minAge = _num(opts.minAge, 16);
        const maxAge = _num(opts.maxAge, 50);
        const pool = res.filter(p => {
            if (!p || p.farCall || p.templeCall || p.band || p.clergy || p.camp) return false;
            if (p.job && p.job.employer === 'player') return false;
            const a = Townsfolk.age(p, day);
            if (a < minAge || a > maxAge) return false;
            if (opts.gender && p.gender && p.gender !== opts.gender) return false;
            return typeof opts.fit === 'function' ? !!opts.fit(p, t.s) : true;
        });
        // (the unwed and the poorest go first: they have least to leave)
        pool.sort((a, b) => (a.spouse != null ? 1 : 0) - (b.spouse != null ? 1 : 0)
            || _num(a.purse) - _num(b.purse) || a.id - b.id);
        const mode = opts.mode === 'tag' ? 'tag' : 'away';
        const tag = opts.tag != null ? String(opts.tag) : 'band';
        let got = 0;
        for (const p of pool) {
            if (got >= take) break;
            got++;
            e.pids.push(p.id);
            // (what was in his purse goes with him: it is his — part.people[].carried, so a
            // muster that comes to nothing can hand it back: Manpower.unDraw)
            let carried = 0;
            if (mode === 'away') {
                if (typeof p.purse === 'number' && p.purse > 0) { carried = p.purse; out.carried += p.purse; p.purse = 0; }
                p.away = { d: day, to: opts.to || 'the road', band: tag };
                Townsfolk.note(p, day, 'left', null, opts.to || 'the road');
            } else {
                p.band = tag;
            }
            out.people.push(carried > 0 ? { p, q: t.q, r: t.r, carried } : { p, q: t.q, r: t.r });
        }
        if (got) delete folk._index;
        folk.manDebt = _c2(Math.max(0, Math.min(3, debt - got)));
    },

    /** Merge a part's ledger (or a ledger) into `ledger` (in place) → ledger. */
    add(ledger, part) {
        const list = Array.isArray(part) ? part : (part && part.from) || [];
        for (const e of list) {
            if (!e || !(e.n > 0)) continue;
            const same = ledger.find(x => x.q === e.q && x.r === e.r);
            if (same) {
                same.n += e.n;
                same.pids = (same.pids || []).concat(e.pids || []);
            } else ledger.push({ q: e.q, r: e.r, n: e.n, pids: (e.pids || []).slice() });
        }
        return ledger;
    },

    /** Take n men off a ledger (newest entries first) → the removed ledger. */
    split(ledger, n) {
        const out = [];
        let left = Math.max(0, Math.floor(_num(n)));
        if (!Array.isArray(ledger)) return out;
        for (let i = ledger.length - 1; i >= 0 && left > 0; i--) {
            const e = ledger[i];
            const k = Math.min(left, Math.max(0, _num(e.n)));
            if (!(k > 0)) { if (!(e.n > 0)) ledger.splice(i, 1); continue; }
            const pids = e.pids || [];
            const m = pids.length;
            // (the named go with their share, and never more named than men stay behind)
            const pk = Math.min(m, k, Math.max(m - (e.n - k), Math.round(k * m / Math.max(1, e.n))));
            out.push({ q: e.q, r: e.r, n: k, pids: pids.splice(m - pk, pk) });
            e.n -= k;
            left -= k;
            if (!(e.n > 0)) ledger.splice(i, 1);
        }
        return out;
    },

    /** The named man behind a ledger entry's pid, or null. */
    person(world, e, pid) {
        const s = _live(world, e.q, e.r);
        return s && s.folk && Array.isArray(s.folk.people) ? { s, folk: s.folk, p: Townsfolk.get(s.folk, pid) } : null;
    },

    /**
     * A drawn part that comes to nothing goes home as it came: the men back into
     * their towns (Manpower.home) and each named man's purse back in his hand. → men sent
     */
    unDraw(world, part, opts = {}) {
        if (!part) return 0;
        const sent = Manpower.home(world, part.from, opts);
        for (const x of part.people || []) if (x && x.p && x.carried > 0) x.p.purse = _c2(_num(x.p.purse) + x.carried);
        part.carried = 0;
        return sent;
    },

    /** Men of a ledger go home (opts.near {q, r}: where to send men of no known town). → men sent */
    home(world, ledger, opts = {}) {
        let sent = 0;
        if (!world || !Array.isArray(ledger)) return 0;
        const day = _num(opts.day, _num(world.day, 1));
        for (const e of ledger) {
            if (!e || !(e.n > 0)) continue;
            let s = _live(world, e.q, e.r);
            if (!s) {
                // (their town is gone, or not known: the nearest one takes them in — into its
                // head count, and its share of them named newcomers on its roster)
                const at = Number.isFinite(e.q) ? e : opts.near;
                s = at ? Manpower.nearest(world, at.q, at.r) : null;
                if (s) {
                    Townsfolk.welcome(world, s, e.n, { day, from: opts.from || 'the road', gender: opts.gender || 'male' });
                    sent += e.n;
                }
                e.n = 0;
                e.pids = [];
                continue;
            }
            s.population = Math.round(_num(s.population) + e.n);
            sent += e.n;
            for (const pid of e.pids || []) {
                const hit = Manpower.person(world, e, pid);
                const p = hit && hit.p;
                if (!p || p.died != null) continue;
                if (p.band) delete p.band;
                if (p.away && p.away.band != null) {
                    p.away = null;
                    Townsfolk.note(p, day, 'returned', null, opts.from || null);
                }
                delete hit.folk._index;
            }
            e.n = 0;
            e.pids = [];
        }
        return sent;
    },

    /** Men of a ledger are dead: the named ones die on their rosters. → men buried */
    bury(world, ledger, cause = 'fell fighting', opts = {}) {
        let n = 0;
        if (!Array.isArray(ledger)) return 0;
        const day = _num(opts.day, _num(world && world.day, 1));
        for (const e of ledger) {
            if (!e || !(e.n > 0)) continue;
            n += e.n;
            for (const pid of e.pids || []) {
                const hit = world ? Manpower.person(world, e, pid) : null;
                const p = hit && hit.p;
                if (!p || p.died != null) continue;
                if (p.band) delete p.band;
                if (p.away) {
                    // (dead far from home: no purse left behind, he carried it)
                    p.died = day;
                    p.cause = cause;
                    Townsfolk.note(p, day, 'died', null, cause);
                } else {
                    Townsfolk.slay(hit.folk, p, day, cause, world);
                }
            }
            e.n = 0;
            e.pids = [];
        }
        return n;
    },

    /** The nearest live town to (q, r), or null. */
    nearest(world, q, r) {
        let best = null;
        let bd = Infinity;
        for (const v of _views(world)) {
            if (!v || !Number.isFinite(v.q)) continue;
            const s = _live(world, v.q, v.r);
            if (!s) continue;
            const d = _dist(world, q, r, v.q, v.r);
            if (d < bd) { bd = d; best = s; }
        }
        return best;
    },
};
