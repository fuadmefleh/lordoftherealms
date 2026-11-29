// ============================================
// FAITH FOLLOWERS — the faithful are real people
// ============================================
// The player's faith (player.religion) has followers among the named
// townspeople of every town's roster (settlement.folk.people): a person
// follows it or does not (`person.follows`). A town's share of the faithful
// is that roster's share — kept as the faith's presence there
// (religion.presence["q,r"], read all over: devoted towns, offerings,
// worship) — and its headcount that share of the town's people (the roster
// stands for the town). The faith's total, religion.followers, is the sum of
// those headcounts (plus the tribesfolk its missions won), recounted every
// week and after each change; nothing adds to it from nowhere.
//
//   convert    a sermon, temple, miracle, priest or mission wins a share of
//              those who do not follow yet — person by person, the persuadable
//              first (a priest of the town's church last) — fractions carried
//              (folk.faithCarry)
//   winHeads   the same asked as a number of people (capped by those left to win)
//   loseHeads  the other way (a scandal, doubt): followers fall away
//   sync       the roster's share into presence, the towns' heads into the total
//   inherit    a child follows its parents; a spouse may follow a spouse
//   seed       the first time a town's people are named under a faith that already
//              holds a share of it: that share of them, by a fixed hash (the same
//              people as TownWorship used to pick on the fly)
//
// A town with no roster keeps only the share (a number) until its people are
// named. Deaths and leavings take followers with the person (migration carries
// `follows`). Deterministic: hashes of the town, the person and the day; draws
// nothing from the shared RNG. Data: data/faithFollowers.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Townsfolk } from './townsfolk.js';
import { Religion } from './religion.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r5 = (v) => Math.round(v * 100000) / 100000;

function _roll(...parts) {
    let h = Utils.hashStr(parts.join('|')) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/** Where a town is: its own hex, else its roster's. */
function _at(s) {
    const folk = s && _obj(s.folk);
    const q = Number.isFinite(s && s.q) ? s.q : (folk ? folk.q : undefined);
    const r = Number.isFinite(s && s.r) ? s.r : (folk ? folk.r : undefined);
    return { q, r };
}

export const FaithFollowers = {
    config() {
        const d = (DataLoader._gamedata && DataLoader._gamedata.faithFollowers) || {};
        return { syncEvery: 7, priestResists: 1, childBoth: 0.97, childOne: 0.6, marry: 0.4, persuade: {}, ...d };
    },

    /** The settlement on a tile, knowing where it stands (a town built by hand may not say). */
    townAt(tile) {
        const s = tile && tile.settlement;
        if (s && tile && Number.isFinite(tile.q) && !Number.isFinite(s.q)) { s.q = tile.q; s.r = tile.r; }
        return s || null;
    },

    isFollower(p) {
        return !!p && p.follows === true;
    },

    /** The people of a town's roster that count (alive, at home): [] with none. */
    _people(s) {
        const folk = s && _obj(s.folk);
        return folk && Array.isArray(folk.people) ? Townsfolk.residents(folk) : [];
    },

    /** A faith's token on a roster (a faith founded later reseeds). */
    _token(religion) {
        return String((religion && (religion.id || religion.name)) || 'faith');
    },

    /**
     * Name the town's people under the faith: each who is not yet decided (person.follows undefined:
     * newly named, born, come) follows by the share the faith held here — a fixed hash of the person —
     * so a town's new faces keep its share. A faith founded later starts every roster afresh.
     */
    seed(s, religion) {
        const folk = s && _obj(s.folk);
        if (!folk || !Array.isArray(folk.people) || !religion) return;
        const tok = FaithFollowers._token(religion);
        const fresh = folk.faithSeeded !== tok;
        if (fresh) {
            // (a follower who came of their own before any faith was kept stays one: only the old faith's marks go)
            if (folk.faithSeeded !== undefined) for (const p of folk.people) if (p) delete p.follows;
            folk.faithSeeded = tok;
            folk.faithCarry = 0;
        }
        const share = Religion.getPresence(religion, _at(s).q, _at(s).r);
        for (const p of folk.people) {
            if (!p || p.died != null || p.follows !== undefined) continue;
            FaithFollowers._decide(folk, p, share);
        }
    },

    /** One person's faith, by the share (their hash against it); a priest of the church is never won so. */
    _decide(folk, p, share) {
        p.follows = share > 0 && !(p.job && p.job.id === 'priest') && _roll(folk.q, folk.r, p.id, 'faith') < share;
    },

    /** One person's faith, decided on first sight (TownWorship asks it of each churchgoer). */
    decide(s, religion, p) {
        const folk = s && _obj(s.folk);
        if (!folk || !religion || !p) return;
        const tok = FaithFollowers._token(religion);
        if (folk.faithSeeded !== tok) { FaithFollowers.seed(s, religion); return; }
        if (p.follows === undefined) FaithFollowers._decide(folk, p, Religion.getPresence(religion, _at(s).q, _at(s).r));
    },

    /** The share of a town's people who follow: the roster's, else the number kept. */
    share(religion, s) {
        const ppl = FaithFollowers._people(s);
        if (ppl.length && religion) {
            FaithFollowers.seed(s, religion);
            return ppl.filter(FaithFollowers.isFollower).length / ppl.length;
        }
        return Religion.getPresence(religion, _at(s).q, _at(s).r);
    },

    /** A town's followers: its share of its people. */
    heads(religion, s) {
        return Math.round(Religion.getPresence(religion, _at(s).q, _at(s).r) * Math.max(0, _num(s && s.population)));
    },

    _order(folk, key, people) {
        const C = FaithFollowers.config();
        return people.map(p => ({ p, k: _roll(folk.q, folk.r, p.id, key) + (p.job && p.job.id === 'priest' ? _num(C.priestResists) : _num((C.persuade || {})[p.job && p.job.id])) }))
            .sort((a, b) => a.k - b.k || a.p.id - b.p.id).map(x => x.p);
    },

    /**
     * Win `share` (0..1) of the town's people who do not follow yet. → people won (named ones with a roster).
     * The share kept as presence follows the roster; a town with no roster only has its number raised.
     */
    convert(world, religion, s, share) {
        if (!religion || !s || !(share > 0)) return 0;
        const ppl = FaithFollowers._people(s);
        if (!ppl.length) { Religion.addPresence(religion, _at(s).q, _at(s).r, share); return 0; }
        FaithFollowers.seed(s, religion);
        const folk = s.folk;
        const left = ppl.filter(p => !FaithFollowers.isFollower(p));
        const want = Math.min(1, share) * left.length + _num(folk.faithCarry);
        const flips = Math.min(left.length, Math.floor(want + 1e-9));
        folk.faithCarry = _r5(Math.max(0, want - flips));
        if (flips > 0) {
            const day = _num(world && world.day);
            for (const p of FaithFollowers._order(folk, 'convert', left).slice(0, flips)) { p.follows = true; p.followDay = day; }
        }
        FaithFollowers._setShare(religion, s, ppl);
        return flips;
    },

    /** Followers fall away: `share` of those who follow (the least devoted first). → people lost */
    lapse(world, religion, s, share) {
        if (!religion || !s || !(share > 0)) return 0;
        const ppl = FaithFollowers._people(s);
        if (!ppl.length) {
            const at = _at(s);
        const key = `${at.q},${at.r}`;
            if (religion.presence && religion.presence[key]) religion.presence[key] = _r5(Math.max(0, religion.presence[key] * (1 - Math.min(1, share))));
            return 0;
        }
        FaithFollowers.seed(s, religion);
        const mine = ppl.filter(FaithFollowers.isFollower);
        const lost = Math.min(mine.length, Math.round(Math.min(1, share) * mine.length));
        for (const p of FaithFollowers._order(s.folk, 'lapse', mine).reverse().slice(0, lost)) p.follows = false;
        FaithFollowers._setShare(religion, s, ppl);
        return lost;
    },

    _setShare(religion, s, ppl) {
        const n = ppl.filter(FaithFollowers.isFollower).length;
        const share = ppl.length ? _r5(n / ppl.length) : 0;
        if (!religion.presence) religion.presence = {};
        const at = _at(s);
        const key = `${at.q},${at.r}`;
        if (share > 0) religion.presence[key] = share;
        else delete religion.presence[key];
    },

    /** Win `heads` people (a number) in this town, no more than are left to win. → the heads gained */
    winHeads(world, religion, s, heads) {
        if (!religion || !s || !(heads > 0)) return 0;
        const pop = Math.max(1, _num(s.population));
        const before = Religion.getPresence(religion, _at(s).q, _at(s).r);
        const left = pop * (1 - before);
        if (!(left > 0)) return 0;
        FaithFollowers.convert(world, religion, s, Math.min(1, heads / left));
        return Math.max(0, FaithFollowers.heads(religion, s) - Math.round(before * pop));
    },

    /** Lose `heads` people in this town. → heads lost */
    loseHeads(world, religion, s, heads) {
        if (!religion || !s || !(heads > 0)) return 0;
        const pop = Math.max(1, _num(s.population));
        const before = Religion.getPresence(religion, _at(s).q, _at(s).r);
        if (!(before > 0)) return 0;
        FaithFollowers.lapse(world, religion, s, Math.min(1, heads / (pop * before)));
        return Math.max(0, Math.round(before * pop) - FaithFollowers.heads(religion, s));
    },

    /** The towns the faith holds a share of: [{ s, share, heads }]. */
    towns(world, religion) {
        const out = [];
        if (!religion || !religion.presence || !world || typeof world.getTile !== 'function') return out;
        for (const [key, share] of Object.entries(religion.presence)) {
            if (!(share > 0)) continue;
            const [q, r] = key.split(',').map(Number);
            const s = FaithFollowers.townAt(world.getTile(q, r));
            if (s && s.population > 0) out.push({ s, share, heads: Math.round(share * s.population) });
        }
        return out;
    },

    /**
     * The roster's shares into presence, and the towns' heads into the total.
     * → religion.followers. `force`: whatever the day (else every syncEvery days).
     */
    sync(world, religion, force = false) {
        if (!religion || !world) return 0;
        const day = _num(world.day);
        if (!force && religion.followersSync != null && day - religion.followersSync < Math.max(1, _num(FaithFollowers.config().syncEvery, 7))) return _num(religion.followers);
        religion.followersSync = day;
        let total = 0;
        for (const key of Object.keys(religion.presence || {})) {
            const [q, r] = key.split(',').map(Number);
            const s = typeof world.getTile === 'function' ? FaithFollowers.townAt(world.getTile(q, r)) : null;
            if (!s) continue;
            const ppl = FaithFollowers._people(s);
            if (ppl.length) {
                FaithFollowers.seed(s, religion);
                FaithFollowers._setShare(religion, s, ppl);
            }
            total += Math.round(_num(religion.presence[key]) * Math.max(0, _num(s.population)));
        }
        religion.followers = total + Math.max(0, Math.round(_num(religion.tribeHeads)));
        religion.influence = Math.floor(religion.followers / 100);
        return religion.followers;
    },

    /** A newborn follows its parents' faith (both, nearly always; one, more often than not). */
    inherit(child, mother, father) {
        if (!child) return;
        const C = FaithFollowers.config();
        // (no faith kept among its parents yet: the child is named by the town's share, like any new face)
        if (!mother || !father || (mother.follows === undefined && father.follows === undefined)) return;
        const a = FaithFollowers.isFollower(mother), b = FaithFollowers.isFollower(father);
        const u = _roll(child.id, child.born, child.first, 'inherit');
        child.follows = (a || b) && u < (a && b ? _num(C.childBoth) : _num(C.childOne));
    },

    /** A wedding: a spouse may take up the faith of the other. */
    marry(a, b, day = 0) {
        if (!a || !b) return;
        const fa = FaithFollowers.isFollower(a), fb = FaithFollowers.isFollower(b);
        if (fa === fb) return;
        const who = fa ? b : a;
        if (who.job && who.job.id === 'priest') return;
        if (_roll(a.id, b.id, day, 'marry') < _num(FaithFollowers.config().marry)) { who.follows = true; who.followDay = day; }
    },

    /** The tribesfolk a mission wins (counted by the tribe's own share, not a roster). */
    addTribe(religion, heads) {
        if (!religion || !(heads > 0)) return 0;
        religion.tribeHeads = _num(religion.tribeHeads) + heads;
        religion.followers = _num(religion.followers) + heads;
        religion.influence = Math.floor(religion.followers / 100);
        return heads;
    },
};
