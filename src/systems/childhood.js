// ============================================
// CHILDHOOD — growing up in the House
// ============================================
// The years from the cradle to the coming of age, in stages, with choices at each
// (data/childhood.json). Over systems/upbringing.js (the focus, tutors, dilemmas,
// the coming of age), systems/heirPaths.js (squire, guild apprentice, novice,
// scholar, abroad), systems/heirAgency.js (fosterings, betrothals): this adds what
// they did not have. State on each child: child.upbringing.growth =
//   { stage, apt: {metalwork..}, bent, lesson, provider, trades: {skill: xp},
//     bonds: {sibling:id: n, tutor: n, master: n}, indenture, pilgrimage,
//     mishap, nursing, ceremony, log }
//
//   STAGES      infancy, childhood, youth, coming; a notice on each
//   APTITUDES   exposure each month to what the child hangs around — the town's
//               smithy, church, school, stables, harbour, the court; the parent's
//               craft; a pet. The child's own bent (a hash) is taken in faster.
//               A score is a talent, then a gift, and speeds the matching lesson
//   LESSONS     one at a time: reading, arms, a trade, a tongue, manners, faith.
//               They land in what the adult keeps: child.literacy, combat, child.
//               trades (the heir's practised skills at succession), child.
//               languages, diplomacy, faith. Taught by the household, the tutor,
//               the town school (a yearly fee into the schoolmaster's PURSE) or a
//               master
//   INDENTURE   apprentice a child to a town's master (TradeSkills.master, a real
//               townsperson): fee into the master's purse and the town's, a term,
//               board a year; a master teaches best; the bond with them grows
//   PILGRIMAGE  a youth goes to a shrine for a month: alms into a town's purse;
//               they return with faith and the road's wisdom; the road may bite
//   BONDS       with each sibling, the tutor, the master: grow with time together,
//               may sour. A close sibling stays the heir's friend at succession
//   MISHAPS     illness, a runaway, mischief, bullying: a month's choice, a
//               default if you let it lapse
//   CEREMONY    at 15 the House marks the coming of age: a knighting, vows, the
//               guildhall, a court, the road, or a quiet supper; a gift of arms
//               on a knighting comes out of the town's smiths (systems/armourer.js)
//
// Real economy: every fee goes into a purse of a real person or town; nothing
// teaches from nowhere. Deterministic: every roll is a hash of the world seed, the
// child, the day. Pure domain module: player, world, settlement are parameters.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Upbringing } from './upbringing.js';
import { HeirPaths } from './heirPaths.js';
import { TradeSkills } from './tradeSkills.js';
import { PracticeSkills } from './practiceSkills.js';
import { Townsfolk } from './townsfolk.js';
import { TownSchool } from './townSchool.js';
import { Languages } from './languages.js';
import { House } from './house.js';
import { Relationships } from './relationships.js';
import { Arms } from './arms.js';
import { Ledger } from './ledger.js';
import { Economy } from '../world/economy.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day, 0);
const _fmt = (s, v) => String(s == null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (v[k] == null ? m : String(v[k])));

function _hash(s) {
    let h = 2166136261;
    const str = String(s);
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return h >>> 0;
}
const _frac = (...p) => _hash(p.join('|')) / 4294967296;
const _seed = (world) => { const g = world && world.generationParams; return g && g.seed != null ? g.seed : 'world'; };

export const Childhood = {
    data() { return (DataLoader.get && DataLoader.get('childhood')) || {}; },
    line(key, vars = {}) { return _fmt((Childhood.data().lines || {})[key] || '', vars); },

    // ──────────── STATE ────────────

    /** A child's growth book (created / backfilled). Never draws RNG. */
    growth(child) {
        if (!child) return null;
        const up = Upbringing.ensure(child);
        let g = up.growth;
        if (!_obj(g)) g = up.growth = { stage: null, apt: {}, bent: null, lesson: null, provider: 'parent', trades: {}, bonds: {}, indenture: null, pilgrimage: null, mishap: null, nursing: null, ceremony: null, log: [] };
        if (!_obj(g.apt)) g.apt = {};
        if (!_obj(g.trades)) g.trades = {};
        if (!_obj(g.bonds)) g.bonds = {};
        if (!Array.isArray(g.log)) g.log = [];
        return g;
    },

    stageOf(child) {
        const age = _num(child && child.age);
        const S = Childhood.data().stages || [];
        return S.find(s => age >= s.from && age <= s.to) || S[S.length - 1] || { id: 'childhood', name: 'Childhood' };
    },

    _kids(player) { return ((player && player.children) || []).filter(c => c && c.isAlive !== false); },
    _child(player, id) { return ((player && player.children) || []).find(c => c && c.id === id) || null; },

    /** The child's own bent: the aptitude they take to fastest (a hash, fixed). */
    bent(world, child) {
        const g = Childhood.growth(child);
        const ids = Object.keys(Childhood.data().aptitudes || {});
        if (!g.bent || !ids.includes(g.bent)) g.bent = ids[Math.floor(_frac('bent', _seed(world), child.id, child.firstName) * ids.length)] || null;
        return g.bent;
    },

    log(child, world, text) {
        const g = Childhood.growth(child);
        g.log.push({ day: _day(world), text });
        if (g.log.length > 14) g.log.splice(0, g.log.length - 14);
    },

    // ──────────── PAYING REAL PEOPLE ────────────

    _person(world, settlement, kind) {
        const folk = settlement && settlement.folk;
        if (!folk || !Array.isArray(folk.people)) return null;
        if (kind === 'master') return null;
        const cand = Townsfolk.residents(folk).filter(p => p.role !== 'child' && p.role !== 'beggar');
        if (!cand.length) return null;
        return cand[_hash(`${_seed(world)}|neighbour|${settlement.name}|${_day(world)}`) % cand.length];
    },

    /** Pay `amount` (from the player's purse) to a person's purse (share) and the town's (rest). */
    _pay(player, world, settlement, amount, person = null, share = 1) {
        const a = Utils.cents(Math.min(amount, Math.max(0, _num(player.gold))));
        if (!(a > 0)) return 0;
        player.gold = Utils.cents(_num(player.gold) - a);
        Ledger.record(player, 'family', -a);
        const own = person ? Utils.cents(a * share) : 0;
        if (own > 0) person.purse = Utils.cents(_num(person.purse) + own);
        if (a - own > 0) {
            if (!settlement || !Economy.payTown(settlement, Utils.cents(a - own))) {
                if (world && !Economy.payNearest(world, _num(player.q), _num(player.r), Utils.cents(a - own))) { /* the coin is spent in the road's inns */ }
            }
        }
        return a;
    },

    // ──────────── EXPOSURE AND APTITUDE ────────────

    /** What this place offers a child to hang around: { aptitude: weight }. */
    _exposures(player, world, settlement) {
        const out = {};
        const add = (k, w) => { out[k] = _num(out[k]) + w; };
        if (settlement) {
            if (Arms.hasSmith(settlement)) add('metalwork', 1);
            if (settlement.type !== 'village') add('trade', 0.8);
            if (settlement.type === 'capital' || settlement.type === 'city') { add('court', 0.7); add('letters', 0.5); }
            if (settlement.type !== 'village') add('letters', 0.4);
            if (settlement.coastal || settlement.port || settlement.isPort) add('trade', 0.5);
            if (settlement.temple || settlement.church || (settlement.buildings || []).some(b => /church|temple|chapel/i.test(String(b && (b.type || b.id || b))))) add('faith', 1);
            else if (settlement.type !== 'village') add('faith', 0.4);
        }
        if (player.mount) add('horses', 1);
        if (_num(player.skills && player.skills.combat) >= 3 || (player.army || []).length) add('arms', 1);
        if (AnimalsHere(player)) add('wild', 0.8);
        add('wild', 0.2);
        if (player.house && (player.house.household || player.guests)) add('court', 0.2);
        return out;
    },

    /** One month of the child's days: the places they spend them, the parent's craft, their bent. */
    _expose(player, world, child, settlement) {
        const E = Childhood.data().exposure || {};
        const g = Childhood.growth(child);
        const bent = Childhood.bent(world, child);
        const ex = Childhood._exposures(player, world, settlement);
        // (the parent's craft rubs off: the highest practised skill gives its aptitude a share)
        const sk = player.skills || {};
        if (_num(sk.smithing) >= 3) ex.metalwork = _num(ex.metalwork) + _num(E.parentCraft, 0.8);
        if (_num(sk.commerce) >= 3) ex.trade = _num(ex.trade) + _num(E.parentCraft, 0.8);
        for (const [k, w] of Object.entries(ex)) {
            const m = k === bent ? _num(E.bentMult, 1.8) : 1;
            // (a day-by-day hash: not every child takes to everything they see)
            const roll = 0.5 + _frac('expose', _seed(world), child.id, k, _day(world));
            g.apt[k] = _r2(Math.min(_num(E.cap, 60), _num(g.apt[k]) * _num(E.decay, 0.97) + w * m * roll * _num(E.perTick, 1.2)));
        }
    },

    /** The child's aptitudes: [{ id, name, score, level: 'talent'|'gift'|null, text }] strongest first. */
    aptitudes(child) {
        const E = Childhood.data().exposure || {};
        const A = Childhood.data().aptitudes || {};
        const g = Childhood.growth(child);
        return Object.entries(g.apt).filter(([id]) => A[id]).map(([id, v]) => ({
            id, name: A[id].name, score: _num(v),
            level: _num(v) >= _num(E.giftedAt, 24) ? 'gift' : _num(v) >= _num(E.talentAt, 10) ? 'talent' : null,
            text: A[id].talent,
        })).sort((a, b) => b.score - a.score);
    },

    _talentMult(child, aptId) {
        const D = Childhood.data();
        const v = _num(Childhood.growth(child).apt[aptId]);
        const E = D.exposure || {};
        return v >= _num(E.giftedAt, 24) ? _num(D.giftedMult, 2) : v >= _num(E.talentAt, 10) ? _num(D.talentMult, 1.5) : 1;
    },

    /** The path that suits the child's strongest aptitude: { kind, aptitude } or null. */
    suggest(child) {
        const top = Childhood.aptitudes(child)[0];
        const A = Childhood.data().aptitudes || {};
        return top && A[top.id] && A[top.id].path && top.score >= _num((Childhood.data().exposure || {}).talentAt, 10) ? { kind: A[top.id].path, aptitude: top.id } : null;
    },

    // ──────────── LESSONS ────────────

    /** Choose the one lesson (and who teaches it). */
    setLesson(player, world, childId, lessonId, providerId = null, settlement = null) {
        const child = Childhood._child(player, childId);
        if (!child) return { success: false, reason: 'No such child.' };
        const D = Childhood.data();
        const L = (D.lessons || {})[lessonId];
        if (lessonId && !L) return { success: false, reason: 'No such lesson.' };
        const g = Childhood.growth(child);
        if (Upbringing.ensure(child).comeOfAge) return { success: false, reason: `${child.firstName} is grown.` };
        const provider = providerId || (g.indenture ? 'master' : (child.upbringing.tutor ? 'tutor' : 'parent'));
        const P = (D.providers || {})[provider];
        if (!P) return { success: false, reason: 'No such teacher.' };
        if (provider === 'master' && !g.indenture) return { success: false, reason: `${child.firstName} has no master.` };
        if (provider === 'tutor' && !child.upbringing.tutor) return { success: false, reason: `${child.firstName} has no tutor.` };
        if (provider === 'school') {
            if (_num(child.age) < _num(P.minAge, 6)) return { success: false, reason: `${child.firstName} is too young for school.` };
            const folk = settlement && settlement.folk;
            if (!folk || !TownSchool.master(world, folk, _day(world))) return { success: false, reason: 'There is no schoolmaster here.' };
            g.school = { q: settlement.q, r: settlement.r, town: settlement.name, since: _day(world), paidTo: _day(world) };
        }
        g.lesson = lessonId || null;
        g.provider = provider;
        return { success: true, lesson: L || null, provider: P };
    },

    /** The teacher's quality: parent less than a tutor, a master the best. */
    _quality(player, child, g) {
        const P = (Childhood.data().providers || {})[g.provider] || { quality: 0.6 };
        let q = _num(P.quality, 0.6);
        if (g.provider === 'tutor' && child.upbringing.tutor) q = _num(child.upbringing.tutor.quality, 1);
        if (g.provider === 'master' && g.indenture) q *= 0.8 + 0.1 * _num(g.indenture.level, 3);
        return q;
    },

    _lessonTick(player, world, child, settlement, out) {
        const D = Childhood.data();
        const g = Childhood.growth(child);
        if (!g.lesson || g.pilgrimage) return;
        const L = D.lessons[g.lesson];
        if (!L || Childhood.stageOf(child).id === 'infancy') return;
        // the school's year is paid in the schoolmaster's own purse
        if (g.provider === 'school') {
            const tile = g.school && world && typeof world.getTile === 'function' ? world.getTile(g.school.q, g.school.r) : null;
            const s = tile && tile.settlement;
            const folk = s && s.folk;
            const master = folk ? TownSchool.master(world, folk, _day(world)) : null;
            if (!master) { g.provider = 'parent'; out.push({ icon: '🏫', title: 'School Closed', text: `${child.firstName}'s school has no master; lessons go on at home.`, type: 'warning' }); }
            else if (_day(world) - _num(g.school.paidTo) >= Upbringing._daysPerYear() || g.school.paidTo === g.school.since) {
                const fee = _num(D.providers.school.feeYear, 4);
                if (_num(player.gold) >= fee) {
                    Childhood._pay(player, world, s, fee, master, 1);
                    g.school.paidTo = _day(world);
                } else { g.provider = 'parent'; out.push({ icon: '🏫', title: 'School Fee Unpaid', text: `${child.firstName} is taken out of school: the fee was not paid.`, type: 'warning' }); }
            }
        }
        const q = Childhood._quality(player, child, g) * Childhood._talentMult(child, L.aptitude);
        const pts = _num(L.perTick) * q;
        if (L.unit === 'literacy') child.literacy = _r2(Math.min(_num(L.cap, 100), _num(child.literacy) + pts));
        else if (L.unit === 'combat') Upbringing._addXp(child, 'skill', 'combat', pts);
        else if (L.unit === 'diplomacy') Upbringing._addXp(child, 'skill', 'diplomacy', pts);
        else if (L.unit === 'faith') Upbringing._addXp(child, 'stat', 'faith', pts);
        else if (L.unit === 'trade') {
            const skill = g.indenture ? g.indenture.skill : (Childhood.suggest(child) && Childhood.data().aptitudes[Childhood.suggest(child).aptitude].trade) || 'smithing';
            if (PracticeSkills.def(skill)) g.trades[skill] = _r2(_num(g.trades[skill]) + pts);
        } else if (L.unit === 'language') {
            const lang = (settlement && Languages.settlementLanguage(world, settlement)) || null;
            const mother = player.nativeLanguage;
            if (lang && lang !== mother) {
                if (!_obj(child.languages)) child.languages = {};
                child.languages[lang] = _r2(Math.min(_num(L.cap, 70), _num(child.languages[lang]) + pts));
            }
        }
        for (const [id, v] of Object.entries((D.aptitudes[L.aptitude] || {}).seeds || {})) Upbringing._addSeeds(child, { [id]: v * 0.3 });
    },

    // ──────────── INDENTURE ────────────

    /** The town's master of a trade as an offer: { person, name, level, fee, years, trade } or { reason }. */
    masterOffer(player, world, settlement, skill = 'smithing') {
        const A = Childhood.data().apprenticeship || {};
        if (!settlement || !settlement.folk) return { reason: 'There is no one to take a child on here.' };
        const m = TradeSkills.master(settlement, world, skill);
        if (!m) return { reason: `No master of that trade lives in ${settlement.name || 'this town'}.` };
        return { person: m.person, name: m.name, level: m.level, trade: A.tradeNames[skill] || skill, skill, years: _num(A.years, 3), fee: Math.round(_num(A.feeBase, 14) + m.level * _num(A.feePerLevel, 2)) };
    },

    /** Bind a child to a town master: a fee into the master's purse (and the town's), a term, board a year. */
    apprentice(player, world, childId, settlement, skill = 'smithing') {
        const child = Childhood._child(player, childId);
        const A = Childhood.data().apprenticeship || {};
        if (!child) return { success: false, reason: 'No such child.' };
        const g = Childhood.growth(child);
        if (_num(child.age) < _num(A.minAge, 10)) return { success: false, reason: `${child.firstName} is too young to be bound.` };
        if (Upbringing.ensure(child).comeOfAge) return { success: false, reason: `${child.firstName} is grown.` };
        if (g.indenture) return { success: false, reason: `${child.firstName} is already bound.` };
        if (Upbringing.isAway(child)) return { success: false, reason: `${child.firstName} is away.` };
        const o = Childhood.masterOffer(player, world, settlement, skill);
        if (o.reason) return { success: false, reason: o.reason };
        const yearsLeft = Math.max(1, _num(Upbringing.config().comeOfAgeAge, 16) - _num(child.age));
        const years = Math.min(o.years, yearsLeft);
        if (_num(player.gold) < o.fee) return { success: false, reason: `The master wants ${Utils.formatGold(o.fee)} gold to take ${child.firstName} on.` };
        Childhood._pay(player, world, settlement, o.fee, o.person, _num(A.masterShare, 0.75));
        const day = _day(world);
        g.indenture = { skill, trade: o.trade, master: o.name, masterId: o.person ? o.person.id : null, q: settlement.q, r: settlement.r, town: settlement.name, level: o.level, since: day, until: day + years * Upbringing._daysPerYear(), paidBoard: day, years };
        g.lesson = 'trade';
        g.provider = 'master';
        g.bonds.master = _num(g.bonds.master);
        Childhood.log(child, world, `Bound to ${o.name} as ${o.trade} apprentice.`);
        if (player.house) House._chronicle(player.house, world, Childhood.line('apprenticed', { child: child.firstName, master: o.name, trade: o.trade, years }), ['heirs', 'upbringing']);
        return { success: true, indenture: g.indenture, cost: o.fee, text: Childhood.line('apprenticed', { child: child.firstName, master: o.name, trade: o.trade, years }) };
    },

    _indentureTick(player, world, child, out) {
        const g = Childhood.growth(child);
        const ind = g.indenture;
        if (!ind) return;
        const A = Childhood.data().apprenticeship || {};
        const day = _day(world);
        g.bonds.master = _clamp(_num(g.bonds.master) + _num(A.masterBondPerTick, 2.5), 0, 100);
        const Y = Upbringing._daysPerYear();
        // board is paid a year at a time, to the master's own purse
        if (day - ind.paidBoard >= Y && day < ind.until) {
            const tile = world && typeof world.getTile === 'function' ? world.getTile(ind.q, ind.r) : null;
            const s = tile && tile.settlement;
            const person = s && s.folk && ind.masterId != null ? Townsfolk.get(s.folk, ind.masterId) : null;
            const board = _num(A.boardYear, 4);
            if (_num(player.gold) >= board) { Childhood._pay(player, world, s, board, person, 1); ind.paidBoard = day; }
            else { out.push({ icon: '🔨', title: 'Indenture Broken', text: `${child.firstName} is sent home: the board was not paid.`, type: 'warning' }); g.indenture = null; g.lesson = null; g.provider = 'parent'; return; }
        }
        if (day >= ind.until) {
            for (const [id, v] of Object.entries(A.finishSeeds || {})) Upbringing._addSeeds(child, { [id]: v });
            Childhood.log(child, world, `Finished the indenture to ${ind.master}.`);
            out.push({ icon: '🔨', title: 'Indenture Done', text: Childhood.line('apprenticeEnd', { child: child.firstName, master: ind.master }), type: 'success' });
            g.indenturePast = { ...ind, done: day };
            g.indenture = null;
            g.provider = child.upbringing.tutor ? 'tutor' : 'parent';
        }
    },

    // ──────────── PILGRIMAGE ────────────

    /** A youth is sent to a shrine for a month: alms into a town's purse. */
    pilgrimage(player, world, childId, settlement = null) {
        const P = Childhood.data().pilgrimage || {};
        const child = Childhood._child(player, childId);
        if (!child) return { success: false, reason: 'No such child.' };
        const g = Childhood.growth(child);
        if (_num(child.age) < _num(P.minAge, 11) || Upbringing.ensure(child).comeOfAge) return { success: false, reason: `${child.firstName} is not of an age to be sent.` };
        if (g.pilgrimage || g.indenture || Upbringing.isAway(child)) return { success: false, reason: `${child.firstName} is already away.` };
        const fee = _num(P.fee, 10);
        if (_num(player.gold) < fee) return { success: false, reason: `The alms and the road cost ${Utils.formatGold(fee)} gold.` };
        Childhood._pay(player, world, settlement, fee, Childhood._person(world, settlement, 'priest'), 0.5);
        const day = _day(world);
        const late = _frac('pilgrim-late', _seed(world), child.id, day) < _num(P.mishapChance, 0.12);
        g.pilgrimage = { since: day, until: day + _num(P.days, 24) + (late ? _num(P.lateDays, 10) : 0), late };
        return { success: true, until: g.pilgrimage.until, text: Childhood.line('pilgrim', { child: child.firstName }) };
    },

    isTravelling(child) { const g = child && child.upbringing && child.upbringing.growth; return !!(g && g.pilgrimage); },

    _pilgrimTick(player, world, child, out) {
        const g = Childhood.growth(child);
        if (!g.pilgrimage || _day(world) < g.pilgrimage.until) return;
        const P = Childhood.data().pilgrimage || {};
        Upbringing._addXp(child, 'stat', 'faith', _num(P.faithXp, 1));
        Upbringing._addSeeds(child, P.seeds || {});
        if (g.pilgrimage.late) { Upbringing._addSeeds(child, P.wiseSeeds || {}); child.health = _clamp(_num(child.health, 100) - 10, 1, 100); }
        g.pilgrimage = null;
        Childhood.log(child, world, 'Came home from the shrine.');
        out.push({ icon: '🕯️', title: 'Pilgrim Home', text: Childhood.line('pilgrimHome', { child: child.firstName }), type: 'success' });
    },

    // ──────────── NURSING ────────────

    /** An infant at the breast of the mother, or of a wet-nurse paid a yearly fee into her own purse. */
    setNursing(player, world, childId, how, settlement = null) {
        const child = Childhood._child(player, childId);
        if (!child) return { success: false, reason: 'No such child.' };
        if (Childhood.stageOf(child).id !== 'infancy') return { success: false, reason: `${child.firstName} is past the cradle.` };
        const g = Childhood.growth(child);
        const N = Childhood.data().nursing || {};
        if (how === 'wetnurse') {
            const person = Childhood._person(world, settlement, 'nurse');
            if (!person) return { success: false, reason: 'No one in this town will take on a nursling.' };
            const fee = _num(N.wetnurseFeeYear, 8);
            if (_num(player.gold) < fee) return { success: false, reason: `A wet-nurse wants ${Utils.formatGold(fee)} gold a year.` };
            Childhood._pay(player, world, settlement, fee, person, 1);
            g.nursing = { how, until: _day(world) + Upbringing._daysPerYear(), nurse: Townsfolk.name ? Townsfolk.name(person) : 'a wet-nurse' };
        } else g.nursing = { how: 'mother', until: null };
        return { success: true, nursing: g.nursing };
    },

    // ──────────── BONDS ────────────

    bond(child, who) { return _num(Childhood.growth(child).bonds[who]); },

    _bondTick(player, world, child, out) {
        const B = Childhood.data().bonds || {};
        const g = Childhood.growth(child);
        for (const sib of Childhood._kids(player)) {
            if (sib.id === child.id || child.id > sib.id) continue;
            if (Math.abs(_num(sib.age) - _num(child.age)) > 6) continue;
            const key = `sibling:${sib.id}`;
            const gs = Childhood.growth(sib);
            const away = Upbringing.isAway(child) || Upbringing.isAway(sib);
            let d = away ? -_num(B.decayAway, 0.5) : _num(B.siblingPerTick, 1.5);
            const q = _frac('sibling', _seed(world), child.id, sib.id, _day(world));
            if (!away && q < _num(B.quarrelChance, 0.04)) d = -12;
            const before = _num(g.bonds[key]);
            g.bonds[key] = _clamp(before + d, -100, 100);
            gs.bonds[`sibling:${child.id}`] = g.bonds[key];
            if (before < B.closeAt && g.bonds[key] >= B.closeAt) out.push({ icon: '🤝', title: 'Close Siblings', text: Childhood.line('bondClose', { child: child.firstName, other: sib.firstName }), type: 'info' });
            if (before > B.rivalAt && g.bonds[key] <= B.rivalAt) out.push({ icon: '⚔️', title: 'Fallen Out', text: Childhood.line('bondQuarrel', { child: child.firstName, other: sib.firstName }), type: 'warning' });
        }
        const t = child.upbringing.tutor;
        if (t) g.bonds.tutor = _clamp(_num(g.bonds.tutor) + _num(B.tutorPerTick, 1), 0, 100);
        // a close tutor who is a companion of the House: their regard for the House grows
        if (t && t.npcId != null && _num(g.bonds.tutor) >= B.closeAt) {
            const rel = Relationships.getRelationship(player, t.npcId);
            if (rel && _num(rel.score) < _num(B.regardCap, 80)) rel.score = _num(rel.score) + 1;
        }
        const p = child.upbringing.path;
        if (p && p.active) g.bonds[`foster:${p.key || p.name}`] = _clamp(_num(g.bonds[`foster:${p.key || p.name}`]) + _num(B.fosterPerTick, 1.2), 0, 100);
    },

    // ──────────── MISHAPS ────────────

    _mishapIds(child) {
        const M = Childhood.data().mishaps || {};
        return ['illness', 'runaway', 'mischief', 'bullying'].filter(id => M[id] && _num(child.age) >= _num(M[id].minAge, 0));
    },

    _rollMishap(player, world, child) {
        const M = Childhood.data().mishaps || {};
        const g = Childhood.growth(child);
        if (g.mishap || g.pilgrimage) return null;
        let chance = _num(M.chance, 0.22);
        if (g.nursing && g.nursing.how === 'wetnurse') chance *= 0.8;
        if (_frac('mishap', _seed(world), child.id, _day(world)) >= chance) return null;
        const ids = Childhood._mishapIds(child);
        if (!ids.length) return null;
        const id = ids[Math.floor(_frac('mishap-kind', _seed(world), child.id, _day(world)) * ids.length)];
        const sib = Childhood._kids(player).filter(c => c.id !== child.id)[0] || null;
        g.mishap = { id, day: _day(world), expires: _day(world) + _num(M.expireDays, 20), siblingId: sib ? sib.id : null };
        return g.mishap;
    },

    _pr(child) { const f = child && child.gender === 'female'; return { them: f ? 'her' : 'him', they: f ? 'she' : 'he' }; },

    /** A child's pending mishap, filled in for display. */
    pendingMishap(player, child) {
        const g = Childhood.growth(child);
        const m = g.mishap;
        if (!m) return null;
        const def = (Childhood.data().mishaps || {})[m.id];
        if (!def) return null;
        const sib = m.siblingId ? Childhood._child(player, m.siblingId) : null;
        const v = { child: child.firstName, sibling: sib ? sib.firstName : 'a sibling', ...Childhood._pr(child) };
        return {
            id: m.id, title: _fmt(def.title, v), text: _fmt(def.text, v), icon: def.icon, expires: m.expires,
            choices: def.choices.filter(c => !c.needsSibling || sib).map(c => ({ id: c.id, label: _fmt(c.label, v), cost: _num(c.cost), isDefault: !!c.default, affordable: _num(player.gold) >= _num(c.cost) && Object.entries(c.goods || {}).every(([k, n]) => _num(player.inventory && player.inventory[k]) >= n) })),
        };
    },

    /** Answer the mishap (choiceId null: the default). → { success, text, died } */
    respond(player, world, childId, choiceId = null, settlement = null) {
        const child = Childhood._child(player, childId);
        if (!child) return { success: false, reason: 'No such child.' };
        const g = Childhood.growth(child);
        const m = g.mishap;
        const def = m && (Childhood.data().mishaps || {})[m.id];
        if (!def) return { success: false, reason: 'Nothing wants an answer.' };
        const ch = def.choices.find(c => c.id === (choiceId || (def.choices.find(x => x.default) || def.choices[0]).id));
        if (!ch) return { success: false, reason: 'No such answer.' };
        const forced = !choiceId;
        if (!forced) {
            if (_num(ch.cost) > _num(player.gold)) return { success: false, reason: `That costs ${Utils.formatGold(ch.cost)} gold.` };
            for (const [k, n] of Object.entries(ch.goods || {})) if (_num(player.inventory && player.inventory[k]) < n) return { success: false, reason: `You have no ${k}.` };
        }
        if (!forced && ch.cost) {
            // (the neighbour's damages go to the neighbour's own purse; a physician's fee to the physician's)
            const person = ch.payee === 'neighbour' ? Childhood._person(world, settlement, 'neighbour')
                : m.id === 'illness' && settlement ? ((TradeSkills.master(settlement, world, 'medicine') || {}).person || null) : null;
            Childhood._pay(player, world, settlement, ch.cost, person, 0.7);
        }
        if (!forced) for (const [k, n] of Object.entries(ch.goods || {})) { player.inventory[k] -= n; if (player.inventory[k] <= 0) delete player.inventory[k]; }
        Upbringing._addSeeds(child, ch.seeds || {});
        for (const [apt, v] of Object.entries(ch.aptitude || {})) g.apt[apt] = _num(g.apt[apt]) + v;
        const raising = child.upbringing.raising;
        if (raising && Number.isFinite(raising.bond) && ch.bond) raising.bond = _clamp(raising.bond + ch.bond, -100, 100);
        let died = false, text;
        const v = { child: child.firstName, ...Childhood._pr(child) };
        if (m.id === 'illness') {
            const ok = _frac('recover', _seed(world), child.id, m.day) < _num(ch.recover, 0.5);
            if (!ok && _frac('death', _seed(world), child.id, m.day) < _num(def.deathChanceIfNot, 0.5) * (_num(child.age) < 6 ? 1.2 : 0.7)) {
                died = true;
                Childhood._die(player, world, child);
                text = `${child.firstName} did not survive the fever.`;
            } else if (!ok) {
                child.health = _clamp(_num(child.health, 100) - 25, 1, 100);
                text = `${child.firstName} lives, but the fever has left ${v.them} weak.`;
            } else text = `${child.firstName} sweats the fever out and mends.`;
            if (!died && ch.bondBonus && raising) raising.bond = _clamp(_num(raising.bond) + ch.bondBonus, -100, 100);
        } else if (m.id === 'runaway') text = `${child.firstName} is home within ${ch.returnDays || 3} days, ${ch.id === 'wait' ? 'hungry and chastened' : 'sheepish'}.`;
        else if (m.id === 'mischief') text = ch.id === 'pay' ? 'The neighbour is paid and the matter closed.' : ch.id === 'punish' ? `${child.firstName} is punished and sullen.` : 'The neighbours are not amused, but the child is.';
        else text = ch.id === 'fight' ? `${child.firstName} learns to hit back.` : ch.id === 'complain' ? 'You have words with the other families.' : ch.id === 'move' ? `${child.firstName} is kept at home.` : 'Nothing is said; the boys wait again tomorrow.';
        g.mishap = null;
        Childhood.log(child, world, text);
        return { success: true, text, died, child, forced };
    },

    _die(player, world, child) {
        child.isAlive = false;
        child.deathDay = _day(world);
        if (player.house) House._chronicle(player.house, world, `${child.firstName} died young of a fever.`, ['heirs']);
    },

    // ──────────── CEREMONY ────────────

    /** The coming-of-age choices for a child at 15 (or later), filled: [{ id, label, cost, suited, affordable }]. */
    ceremonyOptions(player, child) {
        const C = (Childhood.data().ceremony || {}).choices || {};
        const top = Childhood.aptitudes(child).filter(a => a.score >= _num((Childhood.data().exposure || {}).talentAt, 10)).map(a => a.id);
        return Object.entries(C).map(([id, c]) => ({ id, label: c.label, icon: c.icon, cost: _num(c.cost), suited: !!(c.needs && top.includes(c.needs)), isDefault: !!c.default, affordable: _num(player.gold) >= _num(c.cost) }));
    },

    /** Mark the coming of age: the choice's seeds, skill, a gift of arms, and, if suited, the path it suggests. */
    holdCeremony(player, world, childId, choiceId, settlement = null) {
        const child = Childhood._child(player, childId);
        const Cn = Childhood.data().ceremony || {};
        if (!child) return { success: false, reason: 'No such child.' };
        const g = Childhood.growth(child);
        if (g.ceremony && g.ceremony.done) return { success: false, reason: 'It has been done.' };
        const c = (Cn.choices || {})[choiceId || 'quiet'];
        if (!c) return { success: false, reason: 'No such ceremony.' };
        if (_num(c.cost) > _num(player.gold)) return { success: false, reason: `It costs ${Utils.formatGold(c.cost)} gold.` };
        let spent = 0;
        if (c.cost) spent = Childhood._pay(player, world, settlement, c.cost, null, 0);
        Upbringing._addSeeds(child, c.seeds || {});
        for (const [s, n] of Object.entries(c.skills || {})) child.skills[s] = Math.min(Upbringing.config().skillCap, _num(child.skills[s]) + n);
        for (const [s, n] of Object.entries(c.stats || {})) child[s] = Math.min(Upbringing.config().statCap, _num(child[s]) + n);
        const raising = child.upbringing.raising;
        if (raising && Number.isFinite(raising.bond) && c.bond) raising.bond = _clamp(raising.bond + c.bond, -100, 100);
        let gift = null;
        if (c.gift === 'arms' && player.inventory) {
            // (a sword out of your own packs: nothing arises from nowhere)
            const pick = Object.keys(player.inventory).find(id => Arms.isArms(id) && Arms.item(id).slot === 'main' && _num(player.inventory[id]) >= 1 && id !== (Arms.equipped(player, 'main') || {}).id);
            if (pick) { player.inventory[pick] -= 1; if (player.inventory[pick] <= 0) delete player.inventory[pick]; (child.gifts = child.gifts || []).push(pick); gift = pick; }
        }
        g.ceremony = { id: choiceId || 'quiet', done: _day(world), spent, gift };
        const sug = Childhood.suggest(child);
        const text = `${child.firstName} is marked as grown: ${c.label.toLowerCase()}.${gift ? ` ${Arms.nameOf(gift)} is given ${Childhood._pr(child).them}.` : ''}`;
        Childhood.log(child, world, text);
        if (player.house) House._chronicle(player.house, world, text, ['heirs', 'upbringing']);
        return { success: true, text, suggest: sug, gift, cost: spent };
    },

    // ──────────── SUCCESSION ────────────

    /**
     * The heir takes the seat with what they grew up with: the trade they learned goes into their practised
     * skills, their closest sibling stays a friend of the throne. → { trades, friends }
     */
    onSuccession(player, world, child) {
        const out = { trades: [], friends: [] };
        if (!player || !child) return out;
        const g = Childhood.growth(child);
        for (const [skill, xp] of Object.entries(g.trades || {})) {
            if (xp > 0 && PracticeSkills.def(skill)) { PracticeSkills.gain(player, skill, xp); out.trades.push(skill); }
        }
        const B = Childhood.data().bonds || {};
        for (const [k, v] of Object.entries(g.bonds || {})) {
            if (!k.startsWith('sibling:') || v < _num(B.closeAt, 60)) continue;
            const sib = Childhood._child(player, Number(k.split(':')[1])) || Childhood._child(player, k.split(':')[1]);
            if (sib) out.friends.push(sib.firstName);
        }
        if (out.friends.length) {
            player.childhoodKin = out.friends;
            if (player.house) House._chronicle(player.house, world, `${child.firstName} came to the seat with ${out.friends.join(' and ')} close at ${Childhood._pr(child).them === 'her' ? 'her' : 'his'} side.`, ['heirs']);
        }
        return out;
    },

    // ──────────── THE DAY ────────────

    /** → { notices }. ctx.settlement: where the House is (the town the child spends their days in). */
    processDay(player, world, ctx = {}) {
        const notices = [];
        if (!player) return { notices };
        const D = Childhood.data();
        const day = _day(world);
        const settlement = ctx.settlement || null;
        for (const child of Childhood._kids(player)) {
            const g = Childhood.growth(child);
            const up = Upbringing.ensure(child);
            const st = Childhood.stageOf(child);
            if (g.stage !== st.id) {
                if (g.stage) notices.push({ icon: '🌱', title: 'Growing Up', text: Childhood.line('stage', { child: child.firstName, stage: st.name.toLowerCase() }), type: 'info' });
                g.stage = st.id;
            }
            // a mishap unanswered lapses to its default
            if (g.mishap && day >= g.mishap.expires) {
                const r = Childhood.respond(player, world, child.id, null, settlement);
                if (r.success) notices.push({ icon: '📜', title: child.firstName, text: `Left to the household: ${r.text}`, type: r.died ? 'error' : 'info' });
                if (child.isAlive === false) continue;
            }
            // the ceremony is offered at 15; a lapsed one is a quiet supper
            if (st.id === 'coming' && !up.comeOfAge && !(g.ceremony && g.ceremony.done)) {
                if (!g.ceremony) {
                    g.ceremony = { offered: day, expires: day + _num((D.ceremony || {}).expireDays, 60), done: null };
                    notices.push({ icon: '🎓', title: 'Coming of Age', text: `${child.firstName} is of an age to be marked as grown. Choose how from the Dynasty menu.`, type: 'info' });
                } else if (day >= g.ceremony.expires && !g.ceremony.done) {
                    Childhood.holdCeremony(player, world, child.id, 'quiet', settlement);
                }
            }
            if (day === 0 || day % _num(D.tickDays, 30) !== 0) continue;
            if (g.pilgrimage) { Childhood._pilgrimTick(player, world, child, notices); continue; }
            if (up.comeOfAge) continue;
            Childhood._expose(player, world, child, settlement);
            for (const a of Childhood.aptitudes(child)) {
                const was = (g.noted = g.noted || {})[a.id];
                if (a.level && was !== a.level) { g.noted[a.id] = a.level; notices.push({ icon: '✨', title: a.level === 'gift' ? 'A Gift' : 'A Talent', text: Childhood.line(a.level === 'gift' ? 'gift' : 'talent', { child: child.firstName, talent: a.text, name: a.name }), type: 'success' }); }
            }
            Childhood._lessonTick(player, world, child, settlement, notices);
            Childhood._indentureTick(player, world, child, notices);
            Childhood._bondTick(player, world, child, notices);
            if (!up.pending) {
                const m = Childhood._rollMishap(player, world, child);
                if (m) { const pm = Childhood.pendingMishap(player, child); if (pm) notices.push({ icon: pm.icon, title: pm.title, text: `${pm.text} Decide from Dynasty within ${Math.max(0, m.expires - day)} days.`, type: 'warning' }); }
            }
        }
        return { notices: notices.slice(0, 6) };
    },

    /** A child's whole picture for a panel. */
    profile(player, child) {
        const g = Childhood.growth(child);
        return {
            stage: Childhood.stageOf(child), aptitudes: Childhood.aptitudes(child), lesson: g.lesson, provider: g.provider, indenture: g.indenture,
            pilgrimage: g.pilgrimage, trades: { ...g.trades }, bonds: { ...g.bonds }, mishap: Childhood.pendingMishap(player, child),
            ceremony: g.ceremony, suggest: Childhood.suggest(child), log: g.log.slice(-5),
        };
    },

    /** Send a child on one of HeirPaths' formative paths, at the first venue (the cheapest by fee). */
    sendAway(player, world, childId, kindId) {
        const child = Childhood._child(player, childId);
        if (!child) return { success: false, reason: 'No such child.' };
        const venues = HeirPaths.venues(player, world, kindId, child) || [];
        if (!venues.length) return { success: false, reason: 'There is nowhere to send them.' };
        const v = venues[0];
        return HeirPaths.begin(player, world, childId, kindId, v.key);
    },
};

function AnimalsHere(player) {
    const st = player && player.animalCompanions;
    return !!(st && Array.isArray(st.list) && st.list.some(a => a && !a.keptAt));
}
