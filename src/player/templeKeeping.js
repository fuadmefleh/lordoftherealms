// ============================================
// TEMPLE KEEPING — a keeper for the player's temples, and what the faithful give
// ============================================
// Over the player's houses of worship (tile.religiousBuilding: their own
// religion's, player.religion.buildings, and those raised to a world faith,
// player.devotion.temples — player/playerReligion.js):
//
//   THE KEEPER   hired from the townsfolk of the temple's town (systems/
//                townsfolk.js): a priest first, else a lettered grown
//                townsperson who takes orders; a temple in the wild takes a
//                hermit. `rb.keeper = { pid, name, quality, wage, since,
//                paidTo, missed, hermit }`, the person marked `servesTemple`.
//                Or SENT FOR: a priest of another town, anywhere (farCandidates /
//                sendFor): their journey and first month paid now into their
//                purse, `rb.keeperComing` until they arrive (days by distance);
//                then they move to the temple's town with their household
//                (systems/migration.js _leave / _place: purse, kin and the NPC
//                the player knows them by go with them) — or, to a temple in
//                the wild, leave home to live at it (still on their home roll,
//                `away.temple`; `rb.keeper.home`).
//                A monthly wage from the player's purse into the keeper's;
//                months unpaid and they walk out. They leave too when they
//                die or move away.
//   OFFERINGS    the faithful give each day — out of the town's purse, into
//                the temple's coffer (`rb.coffer`): far less to an untended
//                offering box. The player takes the coffer, or gives it to
//                the town's poor (karma).
//   WHAT A KEEPER DOES (read elsewhere): conversion around your own
//                religion's temple (PlayerReligion.spreadFaith,
//                TempleKeeping.conversionMult); your standing with a world
//                faith and the realm's piety (here, daily); the parish school
//                of a town with no priest of its own (systems/townSchool.js
//                priest reads `servesTemple`).
//
// No dice: who is offered is a sorted list. Tuned in data/templeKeeping.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { Religion } from '../systems/religion.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Devotion } from '../systems/devotion.js';
import { Ledger } from '../systems/ledger.js';
import { Migration } from '../systems/migration.js';
import { Hex } from '../core/hex.js';

const DEFAULTS = {
    payDays: 30, missedToLeave: 2,
    wage: { default: 10 }, wageLayShare: 0.7, wageHermitShare: 0.5,
    layQuality: 0.6, hermitQuality: 0.5, layMinLiteracy: 40, minAge: 20, maxAge: 70,
    perHead: 0.002, kindMult: { default: 1 }, worldShare: { same: 0.6, other: 0.08 },
    unkeptShare: 0.2, maxPurseShare: 0.003, clergyWageShare: 0.5,
    conversionBonus: 0.5, standingPerDay: 0.1, pietyPerDay: 0.02,
    givePerKarma: 20, giveKarmaMax: 5, candidates: 6,
    far: { candidates: 8, maxHexes: 0, wageMult: 1.2, travelPerHex: 0.4, travelMin: 3, hexesPerDay: 4, seedHexes: 14, seedTowns: 4 },
};

let _cfg = null;
let _cfgSrc;

function _num(v, d = 0) { return typeof v === 'number' && isFinite(v) ? v : d; }
function _obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
function _c2(v) { return Math.round(v * 100) / 100; }
function _day(world) { return _num(world && world.day, 1); }
function _by(table, kind) { return _num(table && table[kind], _num(table && table.default, 1)); }

export const TempleKeeping = {
    config() {
        const src = DataLoader._gamedata ? DataLoader._gamedata.templeKeeping : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            const d = _obj(src) || {};
            _cfg = { ...DEFAULTS, ...d };
            for (const k of ['wage', 'kindMult', 'worldShare', 'far']) _cfg[k] = { ...DEFAULTS[k], ...(_obj(d[k]) || {}) };
        }
        return _cfg;
    },

    /** Every house of worship the player keeps: [{ q, r, tile, rb, world: bool }] */
    temples(player, world) {
        const out = [];
        if (!player || !world || typeof world.getTile !== 'function') return out;
        const seen = new Set();
        const add = (ref, isWorld) => {
            const key = `${ref.q},${ref.r}`;
            if (seen.has(key)) return;
            const tile = world.getTile(ref.q, ref.r);
            const rb = tile && tile.religiousBuilding;
            if (!rb || !TempleKeeping.isMine(player, tile)) return;
            seen.add(key);
            // (an older save's: marked the player's, so the inner map stands it as theirs)
            if (!rb.builtBy) rb.builtBy = 'player';
            out.push({ q: ref.q, r: ref.r, tile, rb, world: isWorld });
        };
        for (const ref of (player.religion && player.religion.buildings) || []) add(ref, false);
        for (const ref of (player.devotion && Array.isArray(player.devotion.temples) && player.devotion.temples) || []) add(ref, true);
        return out;
    },

    /** Is the house of worship on this tile the player's? */
    isMine(player, tile) {
        const rb = tile && tile.religiousBuilding;
        if (!rb || !player) return false;
        if (rb.patron === 'player' && rb.faithId) {
            const list = (player.devotion && Array.isArray(player.devotion.temples) && player.devotion.temples) || [];
            return list.some(t => t.q === tile.q && t.r === tile.r && t.faithId === rb.faithId);
        }
        return !!(player.religion && rb.religion === player.religion.name
            && (player.religion.buildings || []).some(b => b.q === tile.q && b.r === tile.r));
    },

    /** The town's roster at the temple (none in the wild). */
    _folk(tile) {
        const f = tile && tile.settlement && tile.settlement.folk;
        return f && Array.isArray(f.people) ? f : null;
    },

    /** A month's wage for a keeper of this kind of house. */
    wage(rb, kind = 'priest') {
        const C = TempleKeeping.config();
        const w = _by(C.wage, rb && rb.type);
        return _c2(kind === 'hermit' ? w * C.wageHermitShare : kind === 'lay' ? w * C.wageLayShare : w);
    },

    /**
     * Who would keep it: the town's priests first, then lettered grown townsfolk
     * (not guards, nobles or anyone keeping another of your temples); in the wild,
     * a hermit. → [{ id|null, name, kind: 'priest'|'lay'|'hermit', quality, wage, lit, age }]
     */
    candidates(player, world, tile) {
        const C = TempleKeeping.config();
        const rb = tile && tile.religiousBuilding;
        if (!rb) return [];
        const folk = TempleKeeping._folk(tile);
        if (!folk) {
            if (tile.settlement) return [];
            return [{ id: null, name: 'A hermit of the hills', kind: 'hermit', quality: C.hermitQuality, wage: TempleKeeping.wage(rb, 'hermit'), lit: null, age: null }];
        }
        const day = _day(world);
        const out = [];
        // (a temple of your own religion: its own clergy first, already on its stipend — player/faithClergy.js)
        const own = !rb.faithId && player && player.religion && rb.religion === player.religion.name ? player.religion.name : null;
        for (const p of Townsfolk.residents(folk)) {
            if (!Townsfolk.isHere(p) || p.servesTemple) continue;
            const age = Townsfolk.age(p, day);
            if (age < C.minAge || age > C.maxAge || p.role === 'child' || p.role === 'guard' || p.role === 'noble') continue;
            const lit = typeof p.literacy === 'number' ? p.literacy : (p.role === 'priest' ? 90 : p.role === 'merchant' ? 70 : 0);
            const clergy = !!(own && p.clergy && p.clergy.faith === own);
            if (clergy && p.farCall) continue;
            const priest = p.role === 'priest' || clergy;
            if (!priest && lit < C.layMinLiteracy) continue;
            const wage = clergy ? _c2(TempleKeeping.wage(rb, 'priest') * _num(C.clergyWageShare, 0.5)) : TempleKeeping.wage(rb, priest ? 'priest' : 'lay');
            out.push({ id: p.id, name: Townsfolk.name(p), kind: priest ? 'priest' : 'lay', quality: priest ? 1 : C.layQuality, wage, lit: Math.round(lit), age: Math.floor(age), role: p.role, clergy });
        }
        out.sort((a, b) => b.clergy - a.clergy || (b.kind === 'priest') - (a.kind === 'priest') || b.lit - a.lit || a.id - b.id);
        return out.slice(0, Math.max(1, C.candidates));
    },

    /** Hire a keeper (`pid`: a candidate's id; null for the hermit). The first month is paid now. → { success, reason?, keeper } */
    hire(player, world, tile, pid = null) {
        const rb = tile && tile.religiousBuilding;
        if (!rb || !TempleKeeping.isMine(player, tile)) return { success: false, reason: 'This is not your temple.' };
        if (rb.keeper) return { success: false, reason: `${rb.keeper.name} keeps it already.` };
        if (rb.keeperComing) return { success: false, reason: `${rb.keeperComing.name} is on the way to keep it.` };
        const c = TempleKeeping.candidates(player, world, tile).find(x => x.id === pid);
        if (!c) return { success: false, reason: 'They will not take it on.' };
        if (_num(player.gold) < c.wage) return { success: false, reason: `The first month's wage is ${Utils.formatGold(c.wage)}g.` };
        const folk = TempleKeeping._folk(tile);
        const p = folk && c.id != null ? Townsfolk.get(folk, c.id) : null;
        const day = _day(world);
        rb.keeper = { pid: c.id, name: c.name, kind: c.kind, quality: c.quality, wage: c.wage, since: day, paidTo: day + TempleKeeping.config().payDays, missed: 0, hermit: c.kind === 'hermit' };
        TempleKeeping._pay(player, folk, p, c.wage, world, tile);
        if (p) p.servesTemple = { q: tile.q, r: tile.r };
        return { success: true, keeper: rb.keeper };
    },

    // ──────────── SENDING FOR A PRIEST FROM AFAR ────────────

    /** The roster of the town at q,r → { tile, folk, s } or null. */
    _folkAt(world, q, r) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
        const f = t && t.settlement && t.settlement.folk;
        return f && Array.isArray(f.people) ? { tile: t, folk: f, s: t.settlement } : null;
    },

    /**
     * Priests of other towns who would come to keep this temple, nearest first:
     * [{ id, name, town, q, r, dist, days, wage, travel, total, onlyPriest, age }].
     * The nearest few towns not yet walked through have their people reckoned
     * (Townsfolk.seed), so there are priests to ask beyond the towns you know.
     */
    farCandidates(player, world, tile) {
        const C = TempleKeeping.config();
        const F = C.far;
        const rb = tile && tile.religiousBuilding;
        if (!rb || !world || typeof world.getSettlementViews !== 'function') return [];
        const W = world.width || 0;
        const day = _day(world);
        const views = [];
        for (const v of world.getSettlementViews()) {
            if (!v || !Number.isFinite(v.q) || (v.q === tile.q && v.r === tile.r)) continue;
            const d = Hex.wrappingDistance(v.q, v.r, tile.q, tile.r, W);
            if (_num(F.maxHexes) > 0 && d > F.maxHexes) continue;
            views.push({ v, d });
        }
        views.sort((a, b) => a.d - b.d || a.v.q - b.v.q || a.v.r - b.v.r);
        let seeded = 0;
        const out = [];
        for (const { v, d } of views) {
            let at = TempleKeeping._folkAt(world, v.q, v.r);
            if (!at && d <= _num(F.seedHexes, 14) && seeded < _num(F.seedTowns, 4)) {
                const t = world.getTile(v.q, v.r);
                if (t && t.settlement) {
                    seeded++;
                    try { Townsfolk.seed(t.settlement, world, { q: t.q, r: t.r }); } catch (e) { /* none to ask */ }
                    at = TempleKeeping._folkAt(world, v.q, v.r);
                }
            }
            if (!at) continue;
            const priests = Townsfolk.residents(at.folk).filter(p => p.role === 'priest' && !p.servesTemple);
            for (const p of priests) {
                if (p.templeCall) continue;
                const age = Townsfolk.age(p, day);
                if (age < C.minAge || age > C.maxAge) continue;
                const wage = _c2(TempleKeeping.wage(rb, 'priest') * _num(F.wageMult, 1.2));
                const travel = _c2(Math.max(_num(F.travelMin, 3), d * _num(F.travelPerHex, 0.4)));
                const days = Math.max(1, Math.ceil(d / Math.max(1, _num(F.hexesPerDay, 4))));
                out.push({ id: p.id, name: Townsfolk.name(p), town: at.s.name, q: at.tile.q, r: at.tile.r, dist: d, days, wage, travel,
                    total: _c2(wage + travel), onlyPriest: priests.length === 1, age: Math.floor(age) });
            }
            if (out.length >= _num(F.candidates, 8)) break;
        }
        return out.slice(0, Math.max(1, _num(F.candidates, 8)));
    },

    /**
     * Send for a priest of another town (`q,r` their town, `pid` their id): the
     * journey and the first month's wage paid now into their purse; they set out
     * and keep the temple from the day they arrive. → { success, reason?, coming, candidate }
     */
    sendFor(player, world, tile, q, r, pid) {
        const rb = tile && tile.religiousBuilding;
        if (!rb || !TempleKeeping.isMine(player, tile)) return { success: false, reason: 'This is not your temple.' };
        if (rb.keeper) return { success: false, reason: `${rb.keeper.name} keeps it already.` };
        if (rb.keeperComing) return { success: false, reason: `${rb.keeperComing.name} is on the way already.` };
        const c = TempleKeeping.farCandidates(player, world, tile).find(x => x.q === q && x.r === r && x.id === pid);
        if (!c) return { success: false, reason: 'They will not come.' };
        if (_num(player.gold) < c.total) return { success: false, reason: `Their journey and first month come to ${Utils.formatGold(c.total)}g.` };
        const at = TempleKeeping._folkAt(world, q, r);
        const p = at && Townsfolk.get(at.folk, pid);
        if (!p) return { success: false, reason: 'They will not come.' };
        const day = _day(world);
        TempleKeeping._pay(player, at.folk, p, c.total, world);
        p.templeCall = { q: tile.q, r: tile.r, day };
        rb.keeperComing = { from: { q, r, pid, town: c.town }, name: c.name, wage: c.wage, sent: day, arrives: day + c.days, quality: 1 };
        return { success: true, coming: rb.keeperComing, candidate: c };
    },

    /** Call off a priest on the way (what was paid is theirs). → { success, name } */
    callOff(player, world, tile) {
        const rb = tile && tile.religiousBuilding;
        const c = rb && rb.keeperComing;
        if (!c) return { success: false, reason: 'No one is on the way.' };
        const at = TempleKeeping._folkAt(world, c.from.q, c.from.r);
        const p = at && Townsfolk.get(at.folk, c.from.pid);
        if (p) delete p.templeCall;
        delete rb.keeperComing;
        return { success: true, name: c.name };
    },

    /**
     * The priest sent for arrives: moved to the temple's town with their spouse
     * and children at home (Migration's move: purses, kin, the NPC the player knows
     * them by), or, to a temple in the wild, gone from home to live at it.
     * → the keeper, or null (they died or left before setting out)
     */
    _arrive(player, world, tile, rb) {
        const c = rb.keeperComing;
        delete rb.keeperComing;
        const day = _day(world);
        const at = TempleKeeping._folkAt(world, c.from.q, c.from.r);
        const p = at && Townsfolk.get(at.folk, c.from.pid);
        if (p) delete p.templeCall;
        if (!p || !Townsfolk.isHere(p)) return null;
        const base = { name: c.name, kind: 'priest', quality: _num(c.quality, 1), wage: c.wage, since: day,
            paidTo: _num(c.sent, day) + TempleKeeping.config().payDays, missed: 0, hermit: false, from: c.from.town };
        const here = TempleKeeping._folk(tile);
        if (here && tile.settlement) {
            const hh = [p];
            const sp = p.spouse != null ? Townsfolk.get(at.folk, p.spouse) : null;
            if (sp && Townsfolk.isHere(sp)) hh.push(sp);
            for (const kid of p.kids || []) {
                const k = Townsfolk.get(at.folk, kid);
                if (k && Townsfolk.isHere(k) && k.role === 'child' && !hh.includes(k)) hh.push(k);
            }
            const moved = Migration._leave(world, at.folk, hh, at.s, tile.settlement, 'temple', 'temple', day);
            delete at.folk._index;
            Migration._place(world, tile.settlement, [moved], at.s, day, player);
            // (their new record: the forward Migration left on the old one, else the newcomer from there today)
            const np = (p.away && p.away.nid != null ? Townsfolk.get(here, p.away.nid) : null)
                || here.people.find(x => x && x.from && x.from.id === p.id && x.from.town === at.s.name && x.mig && x.mig.d === day) || null;
            if (!np) return null;
            np.servesTemple = { q: tile.q, r: tile.r };
            rb.keeper = { ...base, pid: np.id };
        } else {
            // A temple in the wild: they leave home to live at it (still on their town's roll)
            p.away = { d: day, to: rb.name, temple: 1, q: tile.q, r: tile.r };
            p.servesTemple = { q: tile.q, r: tile.r };
            rb.keeper = { ...base, pid: null, home: { q: c.from.q, r: c.from.r, pid: p.id } };
        }
        return rb.keeper;
    },

    /** The keeper's record and roster → { folk, p } (a wild temple's priest is on their home roll). */
    _keeperPerson(world, tile, k) {
        if (!k) return { folk: null, p: null };
        if (k.home) {
            const at = TempleKeeping._folkAt(world, k.home.q, k.home.r);
            return { folk: at ? at.folk : null, p: at ? Townsfolk.get(at.folk, k.home.pid) : null };
        }
        const folk = TempleKeeping._folk(tile);
        return { folk, p: folk && k.pid != null ? Townsfolk.get(folk, k.pid) : null };
    },

    /** Let the keeper go. → { success, reason? } */
    dismiss(player, world, tile, why = null) {
        const rb = tile && tile.religiousBuilding;
        if (!rb || !rb.keeper) return { success: false, reason: 'No one keeps it.' };
        const { p } = TempleKeeping._keeperPerson(world, tile, rb.keeper);
        if (p) {
            delete p.servesTemple;
            // (a wild temple's priest goes home)
            if (rb.keeper.home && p.away && p.away.temple) p.away = null;
        }
        const name = rb.keeper.name;
        delete rb.keeper;
        return { success: true, name, why };
    },

    _pay(player, folk, p, amount, world = null, at = null) {
        player.gold = _c2(_num(player.gold) - amount);
        Ledger.record(player, 'faith', -amount);
        if (p && folk) {
            Townsfolk.purse(folk, p, world);
            p.purse = _c2(_num(p.purse) + amount);
        } else if (world && at && Number.isFinite(at.q)) {
            // (a hermit keeps no purse of record: what they are paid is spent in the nearest town)
            Economy.payNearest(world, at.q, at.r, amount);
        }
    },

    /** How much faster the faith spreads from this house: 1 untended, up to 1 + conversionBonus kept. */
    conversionMult(rb) {
        const k = rb && rb.keeper;
        return k ? 1 + TempleKeeping.config().conversionBonus * _num(k.quality, 1) : 1;
    },

    /** The share of the town's people who keep the temple's faith. */
    faithfulShare(player, world, tile) {
        const rb = tile.religiousBuilding;
        const C = TempleKeeping.config();
        if (rb.faithId) {
            const s = tile.settlement;
            const kid = (s && s.kingdom) || tile.kingdom;
            const k = kid != null && typeof world.getKingdom === 'function' ? world.getKingdom(kid) : null;
            return k && k.religion && k.religion.faithId === rb.faithId ? C.worldShare.same : C.worldShare.other;
        }
        return player.religion ? Religion.getPresence(player.religion, tile.q, tile.r) : 0;
    },

    /** Today's offerings due at a temple (before the town's purse is asked): gold. */
    offeringsDue(player, world, tile) {
        const rb = tile.religiousBuilding;
        const s = tile.settlement;
        if (!s || rb.underConstruction) return 0;
        const C = TempleKeeping.config();
        const pop = Math.max(0, _num(s.population));
        const care = rb.keeper ? _num(rb.keeper.quality, 1) : C.unkeptShare;
        return pop * TempleKeeping.faithfulShare(player, world, tile) * C.perHead * care * _by(C.kindMult, rb.type);
    },

    /**
     * The day of the player's temples: keepers paid (each payDays), gone when they
     * die or move away or go unpaid; offerings into the coffers; a world faith's
     * standing and its realm's piety tended; a priest sent for arrives.
     * → { offerings, wages, left: [{ temple, name, why }], arrived: [{ temple, name, from }] }
     */
    processDay(player, world) {
        const out = { offerings: 0, wages: 0, left: [], arrived: [] };
        if (!player || !world) return out;
        const C = TempleKeeping.config();
        const day = _day(world);
        for (const t of TempleKeeping.temples(player, world)) {
            const { rb, tile } = t;
            // A priest sent for from afar, come at last
            if (rb.keeperComing && !rb.keeper && day >= _num(rb.keeperComing.arrives, day)) {
                const { name, from } = rb.keeperComing;
                const kept = TempleKeeping._arrive(player, world, tile, rb);
                if (kept) out.arrived.push({ temple: rb.name, name, from: from && from.town });
                else out.left.push({ temple: rb.name, name, why: 'never came' });
            }
            const k = rb.keeper;
            if (k) {
                const { folk, p } = TempleKeeping._keeperPerson(world, tile, k);
                const gone = k.home ? (!p || p.died != null || !(p.away && p.away.temple)) : (!p || !Townsfolk.isHere(p));
                if ((k.pid != null || k.home) && gone) {
                    TempleKeeping.dismiss(player, world, tile);
                    out.left.push({ temple: rb.name, name: k.name, why: p && p.died != null ? 'died' : 'gone' });
                    continue;
                }
                if (day >= _num(k.paidTo, day)) {
                    if (_num(player.gold) >= k.wage) {
                        TempleKeeping._pay(player, folk, p, k.wage, world, tile);
                        out.wages += k.wage;
                        k.missed = 0;
                    } else if (++k.missed >= C.missedToLeave) {
                        TempleKeeping.dismiss(player, world, tile);
                        out.left.push({ temple: rb.name, name: k.name, why: 'unpaid' });
                        continue;
                    }
                    k.paidTo = _num(k.paidTo, day) + C.payDays;
                }
            }
            if (rb.underConstruction) continue;
            // The faithful's offerings, out of the town's purse into the coffer
            const due = TempleKeeping.offeringsDue(player, world, tile);
            if (due > 0.004 && tile.settlement) {
                const purse = Economy.townPurse(tile.settlement);
                const cap = purse == null ? due : Math.max(0, purse) * C.maxPurseShare;
                const got = Economy.drawTown(tile.settlement, Math.min(due, cap));
                if (got > 0) {
                    rb.coffer = _c2(_num(rb.coffer) + got);
                    rb.offered = _c2(_num(rb.offered) + got);
                    out.offerings += got;
                }
            }
            // A keeper tends the faith: your standing with a world faith, the realm's piety
            if (rb.keeper && rb.faithId) {
                Devotion._addStanding(player, rb.faithId, C.standingPerDay * _num(rb.keeper.quality, 1));
                if (rb.realmTemple != null && typeof world.getKingdom === 'function') {
                    const kg = world.getKingdom(rb.realmTemple);
                    if (kg && kg.religion && kg.religion.faithId === rb.faithId) {
                        kg.religion.piety = Math.min(100, _num(kg.religion.piety) + C.pietyPerDay * _num(rb.keeper.quality, 1));
                    }
                }
            }
        }
        out.offerings = _c2(out.offerings);
        return out;
    },

    /** Empty the coffer into your purse. → { success, amount } */
    takeCoffer(player, tile) {
        const rb = tile && tile.religiousBuilding;
        const n = _c2(_num(rb && rb.coffer));
        if (!rb || !(n > 0)) return { success: false, reason: 'The coffer is empty.' };
        rb.coffer = 0;
        player.gold = _c2(_num(player.gold) + n);
        Ledger.record(player, 'faith', n);
        return { success: true, amount: n };
    },

    /** Give the coffer to the town's poor: into its purse, karma for it. → { success, amount, karma } */
    giveCoffer(player, tile) {
        const rb = tile && tile.religiousBuilding;
        const n = _c2(_num(rb && rb.coffer));
        if (!rb || !(n > 0)) return { success: false, reason: 'The coffer is empty.' };
        if (!tile.settlement) return { success: false, reason: 'There is no town here to give it to.' };
        const C = TempleKeeping.config();
        rb.coffer = 0;
        Economy.payTown(tile.settlement, n);
        const karma = Math.min(C.giveKarmaMax, Math.floor(n / Math.max(1, C.givePerKarma)));
        if (karma > 0) player.karma = _num(player.karma) + karma;
        return { success: true, amount: n, karma };
    },
};
