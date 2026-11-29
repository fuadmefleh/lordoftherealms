// ============================================
// FAR HIRE — sending for a person of another town
// ============================================
// The shared machinery behind every "send for one from afar" order (a
// schoolmaster, a master of an empty trade, a tutor, a steward, a servant…):
//
//   find      the nearest towns' named people who fit (a filter over
//             settlement.folk.people), nearest first, with the journey's
//             cost and days. The nearest few towns not yet walked through
//             have their people reckoned (Townsfolk.seed) so there is someone
//             to ask beyond the towns the player knows.
//   send      marks the person (`p.farCall`) and returns a "coming" record
//             the caller keeps: { from: { q, r, pid, town }, name, sent,
//             arrives, purpose, to: { q, r } }.
//   arrive    on the day: they move to the new town with their spouse and
//             children at home (systems/migration.js _leave / _place: purse,
//             kin and the NPC the player knows them by go with them) and the
//             new roster record is returned. To a place with no roster (a
//             temple, a camp in the wild) they leave home instead (`p.away`).
//   callOff   they stay at home (whatever was paid is theirs).
//
// The caller pays: the journey and any wage go into the person's own purse
// (FarHire.pay), never into the air. No dice: who is offered is a sorted list.
// Tuned in data/farHire.json.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Townsfolk } from './townsfolk.js';
import { Migration } from './migration.js';
import { Relationships } from './relationships.js';

const DEFAULTS = {
    maxHexes: 0, travelPerHex: 0.4, travelMin: 3, hexesPerDay: 4,
    seedHexes: 14, seedTowns: 4, towns: 12, candidates: 8, minAge: 18, maxAge: 68,
};

let _cfg = null;
let _cfgSrc;

function _num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function _c2(v) { return Math.round(_num(v) * 100) / 100; }
function _day(world) { return Math.floor(_num(world && world.day, 0)); }

export const FarHire = {
    config() {
        const src = DataLoader.get ? DataLoader.get('farHire') : null;
        if (_cfg && _cfgSrc === src) return _cfg;
        _cfgSrc = src;
        _cfg = { ...DEFAULTS, ...(src && typeof src === 'object' ? src : {}) };
        return _cfg;
    },

    /** The roster of the town at q,r → { tile, folk, s } or null. */
    folkAt(world, q, r) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const f = t && t.settlement && t.settlement.folk;
        return f && Array.isArray(f.people) ? { tile: t, folk: f, s: t.settlement } : null;
    },

    /** The journey from `d` hexes: { travel (gold), days }. opts override the config. */
    journey(d, opts = {}) {
        const C = { ...FarHire.config(), ...opts };
        return {
            travel: _c2(Math.max(_num(C.travelMin, 3), d * _num(C.travelPerHex, 0.4))),
            days: Math.max(1, Math.ceil(d / Math.max(1, _num(C.hexesPerDay, 4)))),
        };
    },

    /**
     * The other towns, nearest first, with their rosters (the nearest few not
     * yet walked through reckoned now): [{ at: { tile, folk, s }, d }].
     * opts: { maxHexes, seedHexes, seedTowns, towns, exclude: [{ q, r }], filterTown(s, d) }
     */
    towns(world, q, r, opts = {}) {
        const C = { ...FarHire.config(), ...opts };
        if (!world || typeof world.getSettlementViews !== 'function') return [];
        const W = world.width || 0;
        const ex = (opts.exclude || []).concat([{ q, r }]);
        const views = [];
        for (const v of world.getSettlementViews()) {
            if (!v || !Number.isFinite(v.q) || ex.some(e => e && e.q === v.q && e.r === v.r)) continue;
            const d = Hex.wrappingDistance(v.q, v.r, q, r, W);
            if (_num(C.maxHexes) > 0 && d > C.maxHexes) continue;
            views.push({ v, d });
        }
        views.sort((a, b) => a.d - b.d || a.v.q - b.v.q || a.v.r - b.v.r);
        const out = [];
        let seeded = 0;
        for (const { v, d } of views) {
            let at = FarHire.folkAt(world, v.q, v.r);
            if (!at && d <= _num(C.seedHexes, 14) && seeded < _num(C.seedTowns, 4)) {
                const t = world.getTile(v.q, v.r);
                if (t && t.settlement) {
                    seeded++;
                    try { Townsfolk.seed(t.settlement, world, { q: t.q, r: t.r }); } catch (e) { /* none to ask */ }
                    at = FarHire.folkAt(world, v.q, v.r);
                }
            }
            if (!at) continue;
            if (typeof opts.filterTown === 'function' && !opts.filterTown(at.s, d)) continue;
            out.push({ at, d });
            if (out.length >= _num(C.towns, 12)) break;
        }
        return out;
    },

    /**
     * People of other towns who fit, nearest first:
     * [{ p, id, name, town, q, r, dist, days, travel, age, at }].
     * `fit(p, at, d)` → truthy to offer them (the resident, not away, not
     * already called, of an age is checked here). opts: as towns(), plus
     * { candidates, minAge, maxAge, perTown, sort(a, b), player, role } —
     * with `player`, anyone already in another of the player's posts
     * (serving()) is passed over; `role` is the asker's own post.
     */
    find(world, q, r, fit, opts = {}) {
        const C = { ...FarHire.config(), ...opts };
        const day = _day(world);
        const out = [];
        // (opts.player: none already in another post of the player's — opts.role is the asker's own)
        const busy = opts.player ? FarHire.serving(world, opts.player, opts.role || null) : null;
        for (const { at, d } of FarHire.towns(world, q, r, opts)) {
            const here = [];
            for (const p of Townsfolk.residents(at.folk)) {
                if (!p || p.farCall || p.templeCall || !Townsfolk.isHere(p)) continue;
                if (busy && busy(p, at.tile)) continue;
                const age = Townsfolk.age(p, day);
                if (age < _num(C.minAge, 18) || age > _num(C.maxAge, 68)) continue;
                if (fit && !fit(p, at, d)) continue;
                const j = FarHire.journey(d, opts);
                here.push({ p, id: p.id, name: Townsfolk.name(p), town: at.s.name, q: at.tile.q, r: at.tile.r, dist: d, days: j.days, travel: j.travel, age: Math.floor(age), at });
            }
            if (typeof opts.sort === 'function') here.sort(opts.sort);
            out.push(...here.slice(0, Math.max(1, _num(opts.perTown, 99))));
            if (out.length >= _num(C.candidates, 8)) break;
        }
        return out.slice(0, Math.max(1, _num(C.candidates, 8)));
    },

    /** The person a coming record (or { q, r, pid }) points at → { at, p } (either may be null). */
    person(world, from) {
        if (!from) return { at: null, p: null };
        const at = FarHire.folkAt(world, from.q, from.r);
        return { at, p: at ? Townsfolk.get(at.folk, from.pid) : null };
    },

    // ── One person, one post ──
    // Every system that takes a townsperson into the player's service keeps
    // its own book (spies, factors, the interpreter, servants, stewards and
    // governors, tutors, salon clients, informants, scheme agents) or marks
    // the person (p.clergy, p.job.employer === 'player', p.job.hired, p.away
    // for those gone to sea or the army). hires() reads all of those books
    // once into uid → role; serving() asks of a person. Nothing is stored, so
    // nothing goes stale when someone is dismissed, dies or moves.

    /** "q,r#id" of everyone in the player's service → Map(uid → role). */
    hires(player, world = null) {
        const out = new Map();
        if (!player) return out;
        const add = (uid, role) => { if (uid && !out.has(String(uid))) out.set(String(uid), role); };
        const at = (o, role) => { if (o && Number.isFinite(o.q)) add(`${o.q},${o.r}#${o.pid != null ? o.pid : o.id}`, role); };
        const npc = (id, role) => {
            if (id == null) return;
            if (String(id).includes('#')) { add(id, role); return; }
            const n = typeof Relationships.getNPC === 'function' ? Relationships.getNPC(id) : null;
            if (n && n.folkUid) add(n.folkUid, role);
        };
        const office = (rec, role) => { if (rec) { npc(rec.id, role); if (rec.st && rec.st.folkUid) add(rec.st.folkUid, role); } };
        for (const sp of (player.espionage && player.espionage.spies) || []) if (sp && sp.status !== 'dead') add(sp.folkUid, 'spy');
        const co = player.merchant && player.merchant.company;
        for (const post of (co && co.posts) || []) if (post && post.factor) add(post.factor.folkUid, 'factor');
        if (player.translator && typeof player.translator === 'object') add(player.translator.folkUid, 'interpreter');
        const homes = player.household && player.household.homes;
        for (const h of Object.values(homes && typeof homes === 'object' ? homes : {})) {
            for (const s of (h && h.servants) || []) if (s && s.folkId != null) add(`${h.q},${h.r}#${s.folkId}`, 'servant');
        }
        const seats = player.stewards && player.stewards.seats;
        for (const rec of Object.values(seats && typeof seats === 'object' ? seats : {})) office(rec, 'steward');
        if (world && typeof world.getTile === 'function') {
            for (const ref of [...(player.settlements || []), ...(player.colonies || [])]) {
                const t = ref && Number.isFinite(ref.q) ? world.getTile(ref.q, ref.r) : null;
                const h = t && t.settlement && t.settlement.holding;
                if (h && h.governor) office(h.governor, 'steward');
            }
        }
        const reg = player.regency && player.regency.active && player.regency.regent;
        if (reg) npc(reg.id, 'regent');
        for (const c of player.children || []) {
            const tu = c && c.upbringing && c.upbringing.tutor;
            if (tu && tu.npcId != null) npc(tu.npcId, 'tutor');
        }
        for (const c of (player.patronage && player.patronage.clients) || []) if (c) add(c.folkUid, 'client');
        for (const i of (player.intel && player.intel.informants) || []) if (i && i.folk) at(i.folk, 'informant');
        const ps = player.playerSchemes;
        for (const a of (ps && ps.agents) || []) at(a, 'agent');
        for (const pl of (ps && ps.plots) || []) if (pl && pl.agent) at(pl.agent, 'agent');
        return out;
    },

    /**
     * What a person already is to the player, or null: 'spy', 'factor',
     * 'interpreter', 'servant', 'steward', 'regent', 'tutor', 'client',
     * 'informant', 'agent', 'clergy', 'staff' / 'worker' (their job is the
     * player's), 'hired' (a tradesman on the player's order), 'away' (at sea or
     * with the army). `where` is their roster or tile ({ q, r }); `book` a
     * hires() map to reuse across many asks; `day` (if known) lets a
     * tradesman's finished order lapse.
     */
    role(player, p, where, book = null, day = null) {
        if (!p) return null;
        if (p.clergy) return 'clergy';
        const j = p.job;
        if (j && j.employer === 'player') return j.pk === 'inn' ? 'staff' : 'worker';
        if (j && j.hired && (day == null || _num(j.hired.until, Infinity) > day)) return 'hired';
        if (p.away && (p.away.withPlayer || p.away.ship != null || p.away.army != null || p.away.lt != null)) return 'away';
        if (!player || !where || !Number.isFinite(where.q)) return null;
        const b = book || FarHire.hires(player, null);
        return b.get(`${where.q},${where.r}#${p.id}`) || null;
    },

    /**
     * A check for pickers: (p, where) → the other role they hold for the
     * player, or null when free for `own` (a role a picker's own book already
     * handles — a spy list asks with own 'spy', so its own taken-check decides).
     * The books are read once, when the check is made.
     */
    serving(world, player, own = null) {
        const book = FarHire.hires(player, world);
        const day = _day(world);
        return (p, where) => {
            const r = FarHire.role(player, p, where, book, day);
            return r && r !== own ? r : null;
        };
    },

    /** Pay `amount` from the player's purse into the person's own. */
    pay(player, folk, p, amount, world = null) {
        const a = _c2(Math.max(0, _num(amount)));
        player.gold = _c2(_num(player.gold) - a);
        if (p && folk) {
            Townsfolk.purse(folk, p, world);
            p.purse = _c2(_num(p.purse) + a);
        }
        return a;
    },

    /**
     * Send for them: `cand` from find(); `to` = { q, r, name? }; `purpose` a
     * short tag ('school', 'trade', 'tutor', …). The person is marked as called
     * (no one else may send for them meanwhile). → the coming record.
     */
    send(world, cand, to, purpose, extra = {}) {
        const day = _day(world);
        const { p } = FarHire.person(world, { q: cand.q, r: cand.r, pid: cand.id });
        if (p) p.farCall = { q: to.q, r: to.r, day, why: purpose };
        return {
            from: { q: cand.q, r: cand.r, pid: cand.id, town: cand.town },
            to: { q: to.q, r: to.r, name: to.name || null },
            name: cand.name, sent: day, arrives: day + _num(cand.days, 1), purpose, ...extra,
        };
    },

    // ── The player's book of people sent for (player.farCalls, saved) ──
    // Every order but the temple's keeps its coming record here; the day's
    // arrivals are handled by player/farCalls.js, which hands each to the
    // system it belongs to (by `purpose`).

    /** Book a coming record (from send()). */
    add(player, coming) {
        if (!player) return coming;
        if (!Array.isArray(player.farCalls)) player.farCalls = [];
        if (!coming.key) coming.key = `${coming.purpose}|${coming.from.q},${coming.from.r}#${coming.from.pid}|${coming.sent}`;
        player.farCalls.push(coming);
        return coming;
    },

    /** The records on the way, optionally those matching `match` (an object of fields, or a function). */
    pending(player, match = null) {
        const list = player && Array.isArray(player.farCalls) ? player.farCalls : [];
        if (!match) return list.slice();
        if (typeof match === 'function') return list.filter(match);
        return list.filter(c => Object.keys(match).every(k => {
            const v = match[k];
            if (v && typeof v === 'object') return c[k] && Object.keys(v).every(kk => c[k][kk] === v[kk]);
            return c[k] === v;
        }));
    },

    /** Take a record off the book (by key, or the record itself). */
    remove(player, coming) {
        if (!player || !Array.isArray(player.farCalls)) return;
        const key = typeof coming === 'string' ? coming : coming && coming.key;
        player.farCalls = player.farCalls.filter(c => c !== coming && c.key !== key);
    },

    /** Call off a booked record: they stay at home; it leaves the book. → the record or null */
    cancel(player, world, key) {
        const c = FarHire.pending(player).find(x => x.key === key);
        if (!c) return null;
        FarHire.callOff(world, c);
        FarHire.remove(player, c);
        return c;
    },

    /** Is a coming record due (today or past)? */
    due(world, coming) {
        return !!coming && _day(world) >= _num(coming.arrives, 0);
    },

    /** Call it off: they stay at home. → the person or null */
    callOff(world, coming) {
        const { p } = FarHire.person(world, coming && coming.from);
        if (p) delete p.farCall;
        return p;
    },

    /**
     * They arrive: moved with their household to the town at coming.to (or
     * `opts.settlement`), and their new record returned → { p, folk, s } or
     * null (they died, or left, before setting out). opts: { alone: true } to
     * move only the person; { why } the migration tag; { player } so the NPC the
     * player knows them by moves home with them.
     */
    arrive(world, coming, opts = {}) {
        if (!coming) return null;
        const day = _day(world);
        const { at, p } = FarHire.person(world, coming.from);
        if (p) delete p.farCall;
        if (!p || !Townsfolk.isHere(p)) return null;
        const toTile = world.getTile(coming.to.q, coming.to.r);
        const s = opts.settlement || (toTile && toTile.settlement) || null;
        if (s && !s.folk) { try { Townsfolk.seed(s, world, { q: coming.to.q, r: coming.to.r }); } catch (e) { /* no roster */ } }
        const here = s && s.folk && Array.isArray(s.folk.people) ? s.folk : null;
        if (!here) {
            // A place with no roster: they leave home to live there (still on their town's roll)
            p.away = { d: day, to: coming.to.name || (s && s.name) || 'afar', far: coming.purpose || 1, q: coming.to.q, r: coming.to.r };
            return { p, folk: at.folk, s: at.s, home: true };
        }
        const hh = [p];
        if (!opts.alone) {
            const sp = p.spouse != null ? Townsfolk.get(at.folk, p.spouse) : null;
            if (sp && Townsfolk.isHere(sp)) hh.push(sp);
            for (const kid of p.kids || []) {
                const k = Townsfolk.get(at.folk, kid);
                if (k && Townsfolk.isHere(k) && k.role === 'child' && !hh.includes(k)) hh.push(k);
            }
        }
        // (their place on the old roster is left: a trade's job, a school's master)
        if (p.job) delete p.job;
        if (p.teaches) delete p.teaches;
        const toRef = { name: s.name, q: coming.to.q, r: coming.to.r, culture: s.culture };
        const moved = Migration._leave(world, at.folk, hh, { ...at.s, q: coming.from.q, r: coming.from.r }, toRef, opts.why || 'sent for', 'far', day);
        delete at.folk._index;
        Migration._place(world, { ...s, folk: here, q: coming.to.q, r: coming.to.r, name: s.name }, [moved], at.s, day, opts.player || null);
        const np = (p.away && p.away.nid != null ? Townsfolk.get(here, p.away.nid) : null)
            || here.people.find(x => x && x.from && x.from.id === p.id && x.from.town === (at.s.name || coming.from.town) && x.mig && x.mig.d === day) || null;
        if (!np) return null;
        delete here._index;
        return { p: np, folk: here, s };
    },
};
