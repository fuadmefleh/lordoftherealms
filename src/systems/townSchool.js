// ============================================
// TOWN SCHOOL — the townsfolk's children learn their letters
// ============================================
// Over the roster (systems/townsfolk.js) and its families
// (systems/townFamily.js, which steps this every `stepDays`):
//
//   WHO GOES — each child of school age (data ages) is, for a year at a
//   time, at the parish school (the priest, in the church or chapel), the
//   town school (a schoolmaster, in towns and cities), tutored at home (the
//   well-off), or at work beside their parents. The share that goes is by
//   the family's station and the town's size, more where a patron has funded
//   the school; a few bright youths go on to the church's learning (the
//   cloister: the clergy, the scribe's desk). Girls and boys alike.
//   LEARNING — `p.school = { yrs, kind, lit }` while a child; at 16 their
//   literacy is settled (`p.literacy`, 0–100: schooling plus a literate
//   home). mailVoice reads it: a schooled townsperson writes their own
//   letters, the rest need the priest to write for them. The jobs system
//   reads `p.school.yrs` / `p.literacy` / `p.school.track` for clerks,
//   scribes, priests and merchants (`schooling(p)`).
//   FEES — real coin, each season: from a parent's purse to the teacher's;
//   a patron's fund pays first; the parish pays for the poor out of the
//   town's purse; a town school with no one paying turns the child away.
//   The schoolmaster is a real townsperson (`p.teaches`).
//   THE PLAYER — `donate` to the town's school (its fund: more children go,
//   the teacher and the parents think the better of you, a large gift is
//   Prestige), `sponsor` a bright poor child (their schooling paid; they
//   grow up loyal to you).
//
// Every roll is a hash of the world seed, the town, the child and the year —
// never the shared RNG. Data: data/townSchool.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { Townsfolk } from './townsfolk.js';
import { TownFamily } from './townFamily.js';
import { House } from './house.js';
import { Laws } from './laws.js';
import { Holdings } from './holdings.js';
import { Mail } from './mail.js';
import { MailVoice } from './mailVoice.js';
import { FarHire } from './farHire.js';
import { Ledger } from './ledger.js';
import { Cultures } from '../world/cultures.js';
import { Languages } from './languages.js';
import { LanguageDepth } from './languageDepth.js';

const DEFAULTS = {
    enabled: true,
    ages: [6, 13],
    cloisterAges: [12, 15],
    hours: [8, 12],
    restEvery: 7,
    writeAt: 50,
    share: { byStation: { 0: 0.05, 1: 0.3, 2: 0.85, 3: 1 }, byTown: { village: 0.8, town: 1, city: 1.15, capital: 1.25 }, fundPerCoin: 0.004, fundMax: 0.35 },
    kinds: {
        parish: { label: 'the parish school', teacher: 'priest', fee: 1, litPerYear: 12, buildings: ['chapel', 'church', 'temple'] },
        grammar: { label: 'the town school', teacher: 'schoolmaster', fee: 3, litPerYear: 16, towns: ['town', 'city', 'capital'], buildings: ['library', 'church', 'chapel', 'temple'] },
        tutor: { label: 'a tutor at home', teacher: 'schoolmaster', fee: 8, litPerYear: 20, minStation: 2 },
        cloister: { label: 'the church\'s learning', teacher: 'priest', fee: 0, litPerYear: 25, share: 0.08, minSchooling: 3 },
        yours: { label: 'your class', teacher: 'player', fee: 0, litPerYear: 14, buildings: ['chapel', 'church', 'temple', 'library', 'tavern', 'inn'] },
    },
    // Grown folk at their letters: an evening class with the priest, the schoolmaster or you
    adult: { enabled: true, ages: [16, 60], below: 50, litPerYear: 9, fee: 1, hours: [18, 20],
        share: { 0: 0.03, 1: 0.07, 2: 0.12, 3: 0.08 }, fundShare: 0.5, playerShare: 0.3, minLit: 0 },
    // The player teaching the town's children (systems/literacy.js teach)
    player: { minLit: 60, hours: 4, fullDays: 60, share: 0.35, minLearn: 0.25, perPupil: 0.5, wageMax: 6, regard: 1,
        lesson: { base: 0.4, perLetter: 0.008, help: 0.5, night: 0.8 } },
    home: { literateParent: 15, base: 4 },
    truancy: 0.08,
    patron: { standingPerCoin: 0.05, maxStanding: 6, sponsorCost: 40, sponsorRegard: 20, prestigeAt: 100, loyalRegard: 85 },
    founding: { cost: 300, endowShare: 0.5, share: 0.12, perYear: 0.03, max: 0.3 },
    // A schoolmaster sent for from another town (farCandidates / sendForMaster)
    far: { enabled: true, settle: 15, minLiteracy: 60, minAge: 25, maxAge: 65, candidates: 8, perTown: 2, skipRoles: ['guard', 'noble', 'priest', 'beggar'] },
    lines: {},
};

const LETTERED = ['priest', 'noble', 'merchant'];

let _cfg = null;
let _cfgSrc;

function _obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
function _num(v, d = 0) { return typeof v === 'number' && isFinite(v) ? v : d; }
function _arr(v) { return Array.isArray(v) ? v : []; }
function _seed(world) { return (world && world.generationParams && world.generationParams.seed) || 1; }
function _h(...parts) { return ((Utils.hashStr(parts.join('|')) >>> 0) % 1000003) / 1000003; }

export const TownSchool = {
    config() {
        const src = DataLoader._gamedata ? DataLoader._gamedata.townSchool : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            const d = _obj(src) || {};
            _cfg = { ...DEFAULTS, ...d };
            for (const k of ['share', 'home', 'patron', 'founding', 'lines', 'player', 'adult', 'far']) _cfg[k] = { ...DEFAULTS[k], ...(_obj(d[k]) || {}) };
            _cfg.kinds = { ...DEFAULTS.kinds };
            for (const [k, v] of Object.entries(_obj(d.kinds) || {})) _cfg.kinds[k] = { ...(DEFAULTS.kinds[k] || {}), ...(_obj(v) || {}) };
        }
        return _cfg;
    },

    /** The town's school book: { v, fund, master, fees, given }. */
    state(folk) {
        if (!folk) return null;
        if (!_obj(folk.school)) folk.school = { v: 1, fund: 0, master: null, fees: 0, given: 0 };
        return folk.school;
    },

    _year(day) { return Math.floor((Math.max(1, _num(day, 1)) - 1) / Townsfolk.config().daysPerYear); },

    /** Who keeps the child: parents at home, else the guardian. */
    _keepers(folk, p) {
        const out = (p.parents || []).map(id => Townsfolk.get(folk, id)).filter(x => x && Townsfolk.isHere(x));
        if (!out.length && p.ward != null) { const g = Townsfolk.get(folk, p.ward); if (g && Townsfolk.isHere(g)) out.push(g); }
        return out;
    },

    /** The family's station (0 beggar … 3 noble): the higher of those who keep them. */
    familyStation(folk, p) {
        const k = TownSchool._keepers(folk, p);
        return k.length ? Math.max(...k.map(x => TownFamily.station(x, folk))) : 1;
    },

    /** The town's priest (the parish teacher), or null. */
    priest(folk) {
        // (the town's own priest; else the priest keeping the player's temple here: player/templeKeeping.js)
        const own = Townsfolk.residents(folk).filter(x => x.role === 'priest').sort((a, b) => a.id - b.id)[0];
        if (own) return own;
        return Townsfolk.residents(folk).filter(x => x.servesTemple && x.role !== 'child' && Townsfolk.isHere(x)).sort((a, b) => a.id - b.id)[0] || null;
    },

    /** The schoolmaster: kept on the book while they live here, else a lettered grown townsperson takes it up. */
    master(world, folk, day) {
        const st = TownSchool.state(folk);
        const cur = Townsfolk.get(folk, st.master);
        if (cur && Townsfolk.isHere(cur) && Townsfolk.age(cur, day) < 75) return cur;
        const able = Townsfolk.residents(folk).filter(x => x.role !== 'child' && x.role !== 'guard' && Townsfolk.age(x, day) >= 25 && Townsfolk.age(x, day) < 70
            && (_num(x.literacy, LETTERED.includes(x.retired || x.role) ? 80 : 0) >= 60));
        if (!able.length) return TownSchool.priest(folk);
        able.sort((a, b) => _h(_seed(world), folk.q, folk.r, 'master', a.id) - _h(_seed(world), folk.q, folk.r, 'master', b.id));
        const m = able[0];
        if (cur && cur !== m) delete cur.teaches;
        st.master = m.id;
        m.teaches = 'schoolmaster';
        return m;
    },

    /** The teacher for a kind of schooling, or null (no priest: no parish school). */
    teacherFor(world, folk, kind, day) {
        const K = TownSchool.config().kinds[kind];
        if (!K || K.teacher === 'player') return null;   // (your class: you teach it, not a townsperson)
        return K.teacher === 'priest' ? TownSchool.priest(folk) : TownSchool.master(world, folk, day);
    },

    /**
     * This year's schooling for a child: 'parish' | 'grammar' | 'tutor' |
     * 'cloister' | null (at work beside their family). Hashed per child and year.
     */
    kindFor(world, settlement, folk, p, day) {
        const C = TownSchool.config();
        if (!C.enabled || !p || !Townsfolk.isHere(p)) return null;
        const age = Townsfolk.age(p, day);
        const yr = TownSchool._year(day);
        const type = (settlement && settlement.type) || 'village';
        const K = C.kinds;
        const u = k => _h(_seed(world), folk.q, folk.r, p.id, yr, k);
        // A few bright youths go on to the church's learning
        const [cl, ch] = C.cloisterAges;
        if (age >= cl && age <= ch && p.school && _num(p.school.yrs) >= _num(K.cloister.minSchooling, 3)
            && _h(_seed(world), folk.q, folk.r, p.id, 'bright') < _num(K.cloister.share, 0.08) && TownSchool.priest(folk)) return 'cloister';
        const [lo, hi] = C.ages;
        if (age < lo || age > hi || p.role !== 'child') return null;
        // (a school founded by decree: a town school even in a village, and more of the town sent to it)
        const founded = TownSchool.state(folk).founded;
        const grammar = (K.grammar.towns || []).includes(type) || !!founded;
        if (p.sponsored) return grammar ? 'grammar' : 'parish';
        const station = TownSchool.familyStation(folk, p);
        if (station >= _num(K.tutor.minStation, 2) && u('tutor') < (station >= 3 ? 0.7 : 0.35)) return 'tutor';
        const S = C.share;
        const fund = Math.min(_num(S.fundMax, 0.35), _num(TownSchool.state(folk).fund) * _num(S.fundPerCoin, 0.004));
        // (the player's own class this year: more of the town sent, and a school where there was none)
        const taught = TownSchool.playerTaught(folk, day);
        const share = _num(S.byStation[station], 0.3) * _num(S.byTown[type], 1) + fund + TownSchool.foundedShare(folk, day)
            + taught * _num(C.player.share, 0.35);
        if (u('go') >= share) return null;
        if (grammar && u('which') < 0.6) return 'grammar';
        return TownSchool.priest(folk) ? 'parish' : (grammar ? 'grammar' : (taught > 0 ? 'yours' : null));
    },

    /**
     * How much of a full year's teaching the player has given this town this year
     * (0–1: classes kept / player.fullDays; last year's counts at half until the
     * next year turns).
     */
    playerTaught(folk, day, which = 'day') {
        // ('night': the night school for grown folk, counted apart from the children's mornings)
        const t = folk && _obj(folk.school) && _obj(which === 'night' ? folk.school.nightTaught : folk.school.taught);
        if (!t) return 0;
        const yr = TownSchool._year(day);
        const full = Math.max(1, _num(TownSchool.config().player.fullDays, 60));
        if (t.yr === yr) return Math.min(1, _num(t.days) / full);
        if (t.yr === yr - 1) return Math.min(1, _num(t.days) / full) * 0.5;
        return 0;
    },

    /** Count a class the player kept today (once a day). → this year's classes */
    notePlayerClass(folk, day, which = 'day') {
        const st = TownSchool.state(folk);
        const yr = TownSchool._year(day);
        const key = which === 'night' ? 'nightTaught' : 'taught';
        if (!_obj(st[key]) || st[key].yr !== yr) st[key] = { yr, days: 0, last: null };
        if (st[key].last === day) return st[key].days;
        st[key].days += 1;
        st[key].last = day;
        return st[key].days;
    },

    /**
     * This year's evening class for a grown townsperson who cannot yet write:
     * 'parish' (the priest), 'grammar' (the schoolmaster, in a town school),
     * 'yours' (the player's class) or null. A share by their station, more where
     * the school is funded or the player teaches; hashed per person and year.
     */
    adultKindFor(world, settlement, folk, p, day) {
        const C = TownSchool.config();
        const A = C.adult;
        if (!C.enabled || !A || A.enabled === false || !p || !Townsfolk.isHere(p) || p.role === 'child') return null;
        if (typeof p.literacy !== 'number' || p.literacy >= _num(A.below, 50)) return null;
        const age = Townsfolk.age(p, day);
        const [lo, hi] = Array.isArray(A.ages) ? A.ages : [16, 60];
        if (age < lo || age > hi) return null;
        const yr = TownSchool._year(day);
        const type = (settlement && settlement.type) || 'village';
        const st = TownSchool.state(folk);
        const grammar = (C.kinds.grammar.towns || []).includes(type) || !!st.founded;
        // (the player's night school: systems/literacy.js teach 'night')
        const taught = TownSchool.playerTaught(folk, day, 'night');
        const priest = TownSchool.priest(folk);
        if (!priest && !grammar && !(taught > 0)) return null;
        const station = TownFamily.station(p, folk);
        const fund = Math.min(_num(C.share.fundMax, 0.35), _num(st.fund) * _num(C.share.fundPerCoin, 0.004)) * _num(A.fundShare, 0.5);
        const share = _num(A.share && A.share[station], 0.06) + fund + taught * _num(A.playerShare, 0.3);
        // (one who has begun keeps at it, year on year, until they can write)
        const going = p.adultSchool && _num(p.adultSchool.yr, -9) >= yr - 1;
        if (!going && _h(_seed(world), folk.q, folk.r, p.id, yr, 'adult') >= share) return null;
        // (your class where you teach and there is no other; else the school's, the town school's in a town)
        if (taught > 0 && !priest && !grammar) return 'yours';
        if (grammar && TownSchool.master(world, folk, day)) return 'grammar';
        return priest ? 'parish' : (taught > 0 ? 'yours' : null);
    },

    /** A grown pupil's season's fee: out of their own purse into the teacher's; the fund or the parish for the poor. */
    _payAdultFee(world, settlement, folk, p, kind, day) {
        const fee = _num(TownSchool.config().adult.fee, 1);
        if (fee <= 0 || kind === 'yours') return true;
        const st = TownSchool.state(folk);
        const teacher = TownSchool.teacherFor(world, folk, kind, day);
        if (!teacher) return false;
        Townsfolk.purse(folk, teacher, world);
        const pay = amt => { teacher.purse = _num(teacher.purse) + amt; st.fees = _num(st.fees) + amt; };
        if (Townsfolk.purse(folk, p, world) >= fee) { p.purse -= fee; pay(fee); return true; }
        if (_num(st.fund) >= fee) { st.fund -= fee; st.given = _num(st.given) + fee; pay(fee); return true; }
        if (kind === 'parish' && settlement) {
            const got = Economy.drawTown(settlement, fee);
            if (got > 0) { pay(got); return true; }
        }
        return false;
    },

    /** A school day (not every restEvery-th day)? */
    schoolDay(day) {
        const r = _num(TownSchool.config().restEvery, 7);
        return !(r > 0 && _num(day) % r === 0);
    },

    /** Is the child in class at this hour today? → { kind, truant } or null */
    inClass(world, settlement, folk, p, day, hour) {
        const C = TownSchool.config();
        if (!TownSchool.schoolDay(day) || hour < C.hours[0] || hour >= C.hours[1]) return null;
        const kind = TownSchool.kindFor(world, settlement, folk, p, day);
        if (!kind || (p.school && p.school.unpaid === TownSchool._year(day))) return null;
        const truant = kind !== 'tutor' && _h(_seed(world), folk.q, folk.r, p.id, day, 'truant') < _num(C.truancy, 0.08);
        return { kind, truant };
    },

    /**
     * Does the child carry a satchel now? A pupil of the parish or grammar school (paid up), on a
     * school day, from a little before class until a while after (satchelHours: [before, after]).
     */
    carriesSatchel(world, settlement, folk, p, day, hour) {
        const C = TownSchool.config();
        if (!C.enabled || !p || !TownSchool.schoolDay(day)) return false;
        const [before, after] = Array.isArray(C.satchelHours) ? C.satchelHours : [2, 2];
        if (hour < C.hours[0] - _num(before, 2) || hour >= C.hours[1] + _num(after, 2)) return false;
        const kind = TownSchool.kindFor(world, settlement, folk, p, day);
        if (kind !== 'parish' && kind !== 'grammar') return false;
        return !(p.school && p.school.unpaid === TownSchool._year(day));
    },

    // ──────────── THE STEP (from systems/townFamily.js) ────────────

    step(world, settlement, folk, day, player = null) {
        const C = TownSchool.config();
        if (!C.enabled) return;
        const Y = Townsfolk.config().daysPerYear;
        const stepDays = TownFamily.config().stepDays;
        const st = TownSchool.state(folk);
        const feeDay = _num(day) % Townsfolk.config().tickDays === 0;
        for (const p of Townsfolk.residents(folk)) {
            const age = Townsfolk.age(p, day);
            if (age >= Townsfolk.config().comeOfAge) {
                if (p.literacy == null && (p.school || p.born > _num(st.since, Infinity) - 16 * Y)) TownSchool._settle(folk, p, day, world, player);
                // Grown folk at their letters in the evenings
                const ak = TownSchool.adultKindFor(world, settlement, folk, p, day);
                if (ak) {
                    const as = p.adultSchool || (p.adultSchool = { yrs: 0, kind: ak, from: p.literacy });
                    if (feeDay && !TownSchool._payAdultFee(world, settlement, folk, p, ak, day)) { as.unpaid = TownSchool._year(day); continue; }
                    if (as.unpaid === TownSchool._year(day)) continue;
                    // (your night school teaches at each class you keep — systems/literacy.js teach; between them, only their own practice)
                    const pace = ak === 'yours' ? _num(C.player.minLearn, 0.25) : 1;
                    const before = p.literacy;
                    as.kind = ak;
                    as.yr = TownSchool._year(day);
                    as.yrs = Math.round((_num(as.yrs) + stepDays / Y) * 1000) / 1000;
                    p.literacy = Math.min(100, Math.round((before + _num(C.adult.litPerYear, 9) * pace * stepDays / Y) * 10) / 10);
                    if (before < C.writeAt && p.literacy >= C.writeAt) Townsfolk._log(p, day, 'lettered', null, ak);
                }
                continue;
            }
            const kind = TownSchool.kindFor(world, settlement, folk, p, day);
            if (!kind) continue;
            const sc = p.school || (p.school = { yrs: 0, lit: 0, kind });
            if (feeDay && !TownSchool._payFee(world, settlement, folk, p, kind, day)) { sc.unpaid = TownSchool._year(day); continue; }
            if (sc.unpaid === TownSchool._year(day)) continue;
            const K = C.kinds[kind];
            sc.kind = kind;
            sc.yrs = Math.round((_num(sc.yrs) + stepDays / Y) * 1000) / 1000;
            // (your class teaches at each class you keep — systems/literacy.js teach; between classes, only their own practice)
            const pace = kind === 'yours' ? _num(C.player.minLearn, 0.25) : 1;
            sc.lit = Math.min(100, Math.round((_num(sc.lit) + _num(K.litPerYear, 12) * pace * stepDays / Y) * 10) / 10);
            if (kind === 'cloister') sc.track = 'clergy';
        }
        if (st.since == null) st.since = day;
    },

    /** At 16: their letters settled for life. */
    _settle(folk, p, day, world = null, player = null) {
        const C = TownSchool.config();
        const keepers = (p.parents || []).map(id => Townsfolk.get(folk, id)).filter(Boolean);
        const lettered = keepers.some(x => _num(x.literacy, LETTERED.includes(x.retired || x.role) ? 80 : 0) >= C.writeAt);
        const lit = (p.school ? _num(p.school.lit) : 0) + _num(C.home.base, 4) + (lettered ? _num(C.home.literateParent, 15) : 0);
        p.literacy = Math.max(0, Math.min(100, Math.round(lit)));
        if (p.school && _num(p.school.yrs) >= 1) Townsfolk._log(p, day, 'schooled', null, p.school.kind);
        // A child the player schooled grows up loyal to them
        if (p.sponsored) TownSchool._grownLoyal(world, folk, p, day, player);
    },

    /** The season's fee: a parent's purse → the teacher's (a patron's fund, or the parish for the poor). */
    _payFee(world, settlement, folk, p, kind, day) {
        const K = TownSchool.config().kinds[kind];
        const fee = _num(K && K.fee);
        if (fee <= 0) return true;
        const st = TownSchool.state(folk);
        const teacher = TownSchool.teacherFor(world, folk, kind, day);
        if (!teacher) return false;
        Townsfolk.purse(folk, teacher, world);
        const pay = amt => { teacher.purse = _num(teacher.purse) + amt; st.fees = _num(st.fees) + amt; };
        // The patron's fund pays for the sponsored first, and for the poor
        const poor = TownSchool.familyStation(folk, p) <= 1;
        if ((p.sponsored || poor) && _num(st.fund) >= fee) { st.fund -= fee; st.given = _num(st.given) + fee; pay(fee); return true; }
        for (const k of TownSchool._keepers(folk, p)) {
            if (Townsfolk.purse(folk, k, world) >= fee) { k.purse -= fee; pay(fee); return true; }
        }
        // The parish keeps the poor at their letters out of the town's purse
        if (kind === 'parish' && settlement) {
            const got = Economy.drawTown(settlement, fee);
            if (got > 0) { pay(got); return true; }
        }
        return false;
    },

    // ──────────── WHAT OTHERS READ ────────────

    /** Literacy 0–100: settled, or a child's so far; null for those the book never saw (an old save's grown folk). */
    literacy(p) {
        if (!p) return null;
        if (typeof p.literacy === 'number') return p.literacy;
        return p.school ? _num(p.school.lit) : null;
    },

    /** Can they write a letter themselves? null when the book doesn't know (the caller keeps its old guess). */
    canWrite(p) {
        return typeof (p && p.literacy) === 'number' ? p.literacy >= TownSchool.config().writeAt : null;
    },

    /** { yrs, kind, track, literacy } — for the jobs system's clerks, scribes, priests and merchants. */
    schooling(p) {
        return { yrs: p && p.school ? _num(p.school.yrs) : 0, kind: p && p.school ? p.school.kind : null, track: p && p.school ? p.school.track || null : null, literacy: TownSchool.literacy(p) };
    },

    /** The town's grown literacy: { share able to write, of those the book knows }. */
    townLiteracy(folk, day) {
        const C = TownSchool.config();
        const grown = Townsfolk.residents(folk).filter(p => Townsfolk.age(p, day) >= 16 && typeof p.literacy === 'number');
        return { known: grown.length, share: grown.length ? grown.filter(p => p.literacy >= C.writeAt).length / grown.length : 0 };
    },

    /** The town's school as the player sees it: { pupils by kind, teacher, master, fund, fees }. */
    view(world, settlement, folk, day) {
        const by = {};
        let adults = 0;
        for (const p of Townsfolk.residents(folk)) {
            const k = TownSchool.kindFor(world, settlement, folk, p, day);
            if (k) by[k] = (by[k] || 0) + 1;
            else if (TownSchool.adultKindFor(world, settlement, folk, p, day)) adults++;
        }
        if (adults) by.adult = adults;
        const st = TownSchool.state(folk);
        const pr = TownSchool.priest(folk);
        const m = TownSchool.master(world, folk, day);
        return { pupils: by, priest: pr ? Townsfolk.name(pr) : null, master: m ? Townsfolk.name(m) : null, fund: _num(st.fund), fees: _num(st.fees), literacy: TownSchool.townLiteracy(folk, day) };
    },

    // ──────────── THE SPOKEN TONGUE AT SCHOOL ────────────
    // (data/languageDepth.json school) The parish priest and the schoolmaster, who speak the
    // town's tongue and a neighbour's, take you through the words for a few coin (the teacher's
    // purse and the town's), more slowly and only so far as a school goes; and the House's
    // children of school age are taught the town's tongue and then a region's second tongue.

    tongueConfig() {
        const g = DataLoader._gamedata;
        const s = (g && _obj(g.languageDepth) && _obj(g.languageDepth.school)) || {};
        return {
            fee: 3, teacherShare: 0.7, gain: 1.2, cap: 50, childFee: 1, childPerDay: 0.3, childCap: 70, ...s,
        };
    },

    /** The school's teachers here (the schoolmaster, the priest), real townspeople who keep the school */
    _tongueTeachers(world, folk, day) {
        const out = [];
        for (const p of [TownSchool.master(world, folk, day), TownSchool.priest(folk)]) {
            if (p && Townsfolk.isHere(p) && !out.includes(p)) out.push(p);
        }
        return out;
    },

    /** The tongues the school's teachers speak: [{ lang, teacher }] (the town's own first) */
    tongueTaught(world, settlement, folk, day) {
        const teach = Languages.teachable(world, settlement);
        const own = Languages.settlementLanguage(world, settlement);
        const out = [];
        const seen = new Set();
        for (const t of TownSchool._tongueTeachers(world, folk, day)) {
            const speaks = Languages.folkTongues(world, folk, settlement, t, teach);
            for (const lang of speaks) if (!seen.has(lang)) { seen.add(lang); out.push({ lang, teacher: t }); }
        }
        return out.sort((a, b) => (b.lang === own) - (a.lang === own));
    },

    /** The school's lessons in the spoken tongue for the player here → [{ lang, name, teacher, role, fee, gain, cap, fluency, can, reason }] */
    tongueLessons(player, world, settlement) {
        if (!player || !world || !settlement || !TownSchool.config().enabled) return [];
        const t = { q: player.q, r: player.r };
        const folk = LanguageDepth._folkOf(world, settlement, t);
        if (!folk) return [];
        const C = TownSchool.tongueConfig();
        const day = _num(world.day);
        const done = player.langTalk && player.langTalk.day === day && player.langTalk.schoolLesson;
        return TownSchool.tongueTaught(world, settlement, folk, day).filter(x => x.lang !== player.nativeLanguage).slice(0, 4).map(({ lang, teacher }) => {
            const fluency = Math.round(Languages.fluency(player, lang));
            const fee = _num(C.fee);
            let reason = '';
            if (!TownSchool.schoolDay(day)) reason = 'There is no school today.';
            else if (done) reason = 'You have had your schooling for today.';
            else if (fluency >= _num(C.cap)) reason = `The school can take you no further than ${_num(C.cap)}; a tutor or the streets will.`;
            else if (_num(player.gold) < fee) reason = `The fee is ${fee} gold.`;
            return {
                lang, name: Cultures.languageName(lang), teacher: Townsfolk.name(teacher), role: Townsfolk.roleTitle(teacher),
                fee, gain: _num(C.gain), cap: _num(C.cap), fluency, can: !reason, reason,
            };
        });
    },

    /** A morning at the school's benches in the spoken tongue → { success, text } | { success: false, reason } */
    takeTongueLesson(player, world, settlement, lang) {
        const lesson = TownSchool.tongueLessons(player, world, settlement).find(l => l.lang === lang);
        if (!lesson) return { success: false, reason: `No one at the school here teaches that tongue.` };
        if (!lesson.can) return { success: false, reason: lesson.reason };
        const folk = LanguageDepth._folkOf(world, settlement, { q: player.q, r: player.r });
        const day = _num(world.day);
        const hit = TownSchool.tongueTaught(world, settlement, folk, day).find(x => x.lang === lang);
        const C = TownSchool.tongueConfig();
        const fee = lesson.fee;
        const toTeacher = Math.round(fee * _num(C.teacherShare, 0.7));
        player.gold -= fee;
        Ledger.record(player, 'languages', -fee);
        if (toTeacher > 0) {
            Townsfolk.purse(folk, hit.teacher, world);
            hit.teacher.purse = _num(hit.teacher.purse) + toTeacher;
            TownSchool.state(folk).fees = _num(TownSchool.state(folk).fees) + toTeacher;
        }
        // (the rest into the town's purse, the school's upkeep; a town with none, to the teacher)
        const rest = fee - toTeacher;
        if (rest > 0 && !Economy.payTown(settlement, rest)) hit.teacher.purse = _num(hit.teacher.purse) + rest;
        if (!player.langTalk || player.langTalk.day !== day) player.langTalk = { day, n: 0 };
        player.langTalk.schoolLesson = true;
        const g = Languages._gain(player, lang, _num(C.gain, 1.2));
        const lv = g && g.levelUp ? Languages._levelNotice(lang, g.levelUp) : null;
        const extra = LanguageDepth.lessonExtras(player, world, settlement, lang);
        return {
            success: true, spent: fee,
            text: `A morning at the school bench with ${lesson.teacher}: ${lesson.name} ${Math.round(g ? g.to : Languages.fluency(player, lang))}/100 (${fee} gold, ${toTeacher} of it to ${lesson.teacher}).${extra}${lv ? ` ${lv.text}` : ''}`,
        };
    },

    /**
     * The House's children of school age, at the school where the House is lodged: each school day
     * the town's tongue (then a region's second tongue) is taught them for a small fee out of the
     * House's purse to the teacher. Quietly; no notices. → children taught
     */
    houseLessons(player, world) {
        if (!player || !world || !TownSchool.config().enabled || !Array.isArray(player.children) || !player.children.length) return 0;
        const tile = world.getTile(player.q, player.r);
        const s = tile && tile.settlement;
        if (!s) return 0;
        const day = _num(world.day);
        if (!TownSchool.schoolDay(day)) return 0;
        const folk = LanguageDepth._folkOf(world, s, { q: player.q, r: player.r });
        if (!folk) return 0;
        const taught = TownSchool.tongueTaught(world, s, folk, day);
        if (!taught.length) return 0;
        const C = TownSchool.tongueConfig();
        const [lo, hi] = TownSchool.config().ages;
        let n = 0;
        for (const c of player.children) {
            if (!c || c.isAlive === false || c.pathKind || _num(c.age) < lo || _num(c.age) > hi) continue;
            if (!_obj(c.languages)) c.languages = {};
            const mother = Cultures.languageOfCulture(c.culture) || player.nativeLanguage;
            const pick = taught.find(x => x.lang !== mother && _num(c.languages[x.lang]) < _num(C.childCap, 70));
            if (!pick) continue;
            const fee = _num(C.childFee, 1);
            if (_num(player.gold) < fee) break;
            player.gold -= fee;
            Ledger.record(player, 'languages', -fee);
            Townsfolk.purse(folk, pick.teacher, world);
            pick.teacher.purse = _num(pick.teacher.purse) + fee;
            c.languages[pick.lang] = Math.round(Math.min(_num(C.childCap, 70), _num(c.languages[pick.lang]) + _num(C.childPerDay, 0.3)) * 100) / 100;
            n++;
        }
        return n;
    },

    // ──────────── A SCHOOLMASTER SENT FOR FROM AFAR ────────────
    // A town with no lettered grown townsperson to keep its school (only the
    // priest standing in, or no one at all) may send to another town for one:
    // a lettered adult of letters far.minLiteracy or better (their own
    // schoolmaster first, flagged when they are the only one there). The
    // journey (systems/farHire.js) and a settling purse (far.settle) go into
    // their purse now; on the day they arrive (player/farCalls.js →
    // onFarArrive) they move here with their household and keep the school.

    /** Is a lettered adult fit to keep a school? (their letters, by the book or by their station) */
    _lettered(p) {
        return _num(p && p.literacy, LETTERED.includes(p && (p.retired || p.role)) ? 80 : 0);
    },

    /** The town's own schoolmaster (not the priest standing in), or null. */
    ownMaster(world, folk, day) {
        if (!folk || !Array.isArray(folk.people)) return null;
        const m = TownSchool.master(world, folk, day);
        return m && m.teaches === 'schoolmaster' ? m : null;
    },

    /** Where the town stands: { q, r } (its roster's, else the settlement's). */
    _where(settlement) {
        const f = settlement && settlement.folk;
        const q = Number.isFinite(f && f.q) ? f.q : settlement && settlement.q;
        const r = Number.isFinite(f && f.r) ? f.r : settlement && settlement.r;
        return Number.isFinite(q) && Number.isFinite(r) ? { q, r } : null;
    },

    /** The schoolmaster on the way to this town (player.farCalls), or null. */
    farComing(player, settlement) {
        const at = TownSchool._where(settlement);
        if (!at) return null;
        return FarHire.pending(player, { purpose: 'school', to: { q: at.q, r: at.r } })[0] || null;
    },

    /** The settling purse for a schoolmaster sent for. */
    farSettle() {
        return Math.max(0, _num(TownSchool.config().far.settle, 15));
    },

    /**
     * Lettered grown folk of other towns who would come to keep this town's
     * school, nearest first: [{ id, name, town, q, r, dist, days, travel, settle,
     * total, lit, age, role, isMaster, onlyMaster }]. Empty when the town keeps
     * its own schoolmaster.
     */
    farCandidates(player, world, settlement) {
        const C = TownSchool.config();
        const F = C.far;
        const folk = settlement && settlement.folk;
        const at = TownSchool._where(settlement);
        if (!C.enabled || !F.enabled || !folk || !at || !world) return [];
        const day = _num(world.day, 1);
        if (TownSchool.ownMaster(world, folk, day)) return [];
        const minLit = _num(F.minLiteracy, 60);
        const skip = _arr(F.skipRoles);
        const fit = p => p.role !== 'child' && !skip.includes(p.role) && !p.servesTemple && !p.court && !p.office
            && !(p.job && p.job.employer === 'player') && TownSchool._lettered(p) >= minLit;
        const settle = TownSchool.farSettle();
        const found = FarHire.find(world, at.q, at.r, fit, {
            minAge: _num(F.minAge, 25), maxAge: _num(F.maxAge, 65), candidates: _num(F.candidates, 8), perTown: _num(F.perTown, 2),
            sort: (a, b) => ((b.p.teaches === 'schoolmaster') - (a.p.teaches === 'schoolmaster')) || TownSchool._lettered(b.p) - TownSchool._lettered(a.p) || a.id - b.id,
        });
        return found.map(c => {
            const isMaster = c.p.teaches === 'schoolmaster';
            // (the only lettered grown hand there besides them: their town would lose its school)
            const others = isMaster ? Townsfolk.residents(c.at.folk).filter(x => x !== c.p && x.role !== 'child' && x.role !== 'guard'
                && Townsfolk.age(x, day) >= 25 && Townsfolk.age(x, day) < 70 && TownSchool._lettered(x) >= 60).length : 1;
            return { id: c.id, name: c.name, town: c.town, q: c.q, r: c.r, dist: c.dist, days: c.days, travel: c.travel, settle,
                total: Math.round((c.travel + settle) * 100) / 100, lit: Math.round(TownSchool._lettered(c.p)), age: c.age, role: c.p.role,
                isMaster, onlyMaster: isMaster && others === 0 };
        });
    },

    /**
     * Send for a schoolmaster from another town (`q,r` their town, `pid` their
     * id): the road and the settling purse into their purse now; they arrive in
     * days by distance. → { success, reason?, coming, candidate }
     */
    sendForMaster(player, world, settlement, q, r, pid) {
        const folk = settlement && settlement.folk;
        const at = TownSchool._where(settlement);
        if (!folk || !at) return { success: false, reason: 'There is no town here to keep a school.' };
        const day = _num(world && world.day, 1);
        const own = TownSchool.ownMaster(world, folk, day);
        if (own) return { success: false, reason: `${Townsfolk.name(own)} keeps the school already.` };
        const coming = TownSchool.farComing(player, settlement);
        if (coming) return { success: false, reason: `${coming.name} is on the way already.` };
        const c = TownSchool.farCandidates(player, world, settlement).find(x => x.q === q && x.r === r && x.id === pid);
        if (!c) return { success: false, reason: 'They will not come.' };
        if (_num(player.gold) < c.total) return { success: false, reason: `Their journey and settling purse come to ${Utils.formatGold(c.total)}g.` };
        const { at: from, p } = FarHire.person(world, { q, r, pid });
        if (!p) return { success: false, reason: 'They will not come.' };
        FarHire.pay(player, from.folk, p, c.total, world);
        Ledger.record(player, 'schools', -c.total);
        const rec = FarHire.add(player, FarHire.send(world, c, { q: at.q, r: at.r, name: settlement.name || null }, 'school', { total: c.total, lit: c.lit }));
        return { success: true, coming: rec, candidate: c };
    },

    /** Call off the schoolmaster on the way (what was paid is theirs). → { success, name|reason } */
    callOffMaster(player, world, settlement) {
        const c = TownSchool.farComing(player, settlement);
        if (!c) return { success: false, reason: 'No one is on the way.' };
        FarHire.cancel(player, world, c.key);
        return { success: true, name: c.name };
    },

    /** player/farCalls.js: the schoolmaster sent for has come (or not). → a notice */
    onFarArrive(player, world, rec, arrived) {
        const town = (rec.to && rec.to.name) || 'the town';
        if (!arrived || !arrived.p || arrived.home) return { title: '🏫 No schoolmaster', text: `${rec.name} never came to keep the school of ${town}.` };
        const folk = arrived.folk;
        const day = _num(world && world.day, 1);
        const st = TownSchool.state(folk);
        const cur = Townsfolk.get(folk, st.master);
        if (cur && cur !== arrived.p) delete cur.teaches;
        const p = arrived.p;
        if (typeof p.literacy !== 'number' && _num(rec.lit) > 0) p.literacy = rec.lit;
        st.master = p.id;
        p.teaches = 'schoolmaster';
        st.farMaster = { pid: p.id, d: day, from: rec.from && rec.from.town };
        return { title: '🏫 A schoolmaster comes', text: `${rec.name} has come from ${(rec.from && rec.from.town) || 'afar'} to keep the school of ${(arrived.s && arrived.s.name) || town}.` };
    },

    // ──────────── FOUNDED BY DECREE ────────────

    /** The extra share of the town sent to a school founded by decree: grows each year it stands. */
    foundedShare(folk, day) {
        const f = folk && folk.school && folk.school.founded;
        if (!f) return 0;
        const F = TownSchool.config().founding;
        const yrs = Math.max(0, (_num(day) - _num(f.d)) / Townsfolk.config().daysPerYear);
        return Math.min(_num(F.max, 0.3), _num(F.share, 0.12) + yrs * _num(F.perYear, 0.03));
    },

    /**
     * May the player found a school in this town by decree? The ruler of its
     * realm (from the crown's treasury) or its lord (a holding: from their own
     * purse). → { ok, reason?, cost, payer: 'crown'|'purse' }
     */
    canFound(player, world, settlement) {
        const C = TownSchool.config();
        const cost = Math.round(_num(C.founding.cost, 300));
        if (!C.enabled || !settlement || !settlement.folk) return { ok: false, reason: 'There is no town here to found a school in.', cost };
        if (settlement.folk.school && settlement.folk.school.founded) return { ok: false, reason: `${settlement.name || 'The town'} already has its school.`, cost };
        const k = Laws.ruled(player, world);
        if (k && settlement.kingdom != null && k.id === settlement.kingdom) {
            if (_num(k.treasury) < cost) return { ok: false, reason: `Founding a school costs the crown ${Utils.formatGold(cost)}g; the treasury holds ${Utils.formatGold(_num(k.treasury))}g.`, cost, payer: 'crown' };
            return { ok: true, cost, payer: 'crown' };
        }
        if (Holdings.isHolding(player, world, settlement.q, settlement.r)) {
            if (_num(player.gold) < cost) return { ok: false, reason: `Founding a school costs ${Utils.formatGold(cost)}g.`, cost, payer: 'purse' };
            return { ok: true, cost, payer: 'purse' };
        }
        return { ok: false, reason: 'Only the ruler of the realm or the lord of the town may found its school.', cost };
    },

    /**
     * Found the town's school: the coin (the crown's or the lord's) goes half to
     * building and furnishing it (into the town's purse: its masons and joiners),
     * half to the school's fund; a schoolmaster is appointed from the town's
     * lettered folk; from now on it is a town school, and more of the town sends
     * its children each year. → { success, text|reason }
     */
    found(player, world, settlement) {
        const can = TownSchool.canFound(player, world, settlement);
        if (!can.ok) return { success: false, reason: can.reason };
        const C = TownSchool.config();
        const folk = settlement.folk;
        const day = _num(world && world.day, 1);
        if (can.payer === 'crown') {
            const k = Laws.ruled(player, world);
            k.treasury = _num(k.treasury) - can.cost;
        } else {
            player.gold = _num(player.gold) - can.cost;
        }
        const endow = Math.round(can.cost * _num(C.founding.endowShare, 0.5));
        Economy.payTown(settlement, can.cost - endow);
        const st = TownSchool.state(folk);
        st.fund = _num(st.fund) + endow;
        st.founded = { d: day, by: player.firstName || player.name || 'the crown', payer: can.payer };
        const m = TownSchool.master(world, folk, day);
        Townsfolk._annal(folk, world, day, { k: 'schoolFounded', a: m ? m.id : null, b: null, x: st.founded.by }, []);
        House.recordPlayerDeed(player, world, 'schoolFunded', { reason: `founded the school of ${settlement.name || 'a town'}`, scale: 2 });
        return { success: true, text: `By your decree ${settlement.name || 'the town'} has its school${m ? `, with ${Townsfolk.name(m)} as schoolmaster` : ''}. ${Utils.formatGold(can.cost)}g ${can.payer === 'crown' ? 'from the treasury' : 'from your purse'}: half to the building, ${Utils.formatGold(endow)}g to its fund.` };
    },

    /** The town's annal of its school's founding. */
    annalText(folk, entry, world) {
        if (entry.k !== 'schoolFounded') return null;
        const m = Townsfolk.get(folk, entry.a);
        return `The town school was founded ${Townsfolk.when(entry.d, world)} by the decree of ${entry.x || 'the crown'}${m ? `, with ${Townsfolk.name(m)} as its master` : ''}.`;
    },

    // ──────────── THE SPONSORED, GROWN ────────────

    /**
     * A child the player paid to school comes of age: loyal for life (high
     * regard, a memory), ready to serve (the dialog's offer: TownJobs' hire),
     * and a letter of thanks in their own hand that keeps them writing.
     */
    _grownLoyal(world, folk, p, day, player) {
        const P = TownSchool.config().patron;
        TownSchool._regard(p, 0);
        p.mem.disposition = Math.max(_num(p.mem.disposition, 50), _num(P.loyalRegard, 85));
        p.mem.timesSpoken = Math.max(1, _num(p.mem.timesSpoken));
        p.loyal = 'player';
        Townsfolk._log(p, day, 'sponsoredGrown', null, p.sponsored && p.sponsored.by ? (player && (player.firstName || player.name)) || 'my patron' : 'my patron');
        if (!player || !world || typeof world.getTile !== 'function') return;
        try {
            const key = `folk:${folk.q},${folk.r}:${p.id}`;
            const to = Mail.recipients(player, world).find(r => r.key === key);
            if (!to) return;
            Mail.state(player);
            const R = Mail._sendUnprompted(world, player, to, 'grateful', {}, 'In my own hand');
            // ...and a correspondent from now on (they write now and then)
            const corr = MailVoice.corr(player, key);
            corr.n = Math.max(1, _num(corr.n));
            p.thanked = R ? day : null;
        } catch { /* (a letter is a nicety: never let it stop the town's year) */ }
    },

    // ──────────── THE PLAYER ────────────

    _regard(p, d) {
        if (!p) return;
        if (!p.mem) p.mem = { timesSpoken: 0, disposition: 50, lastAction: null, giftsReceived: 0, threatened: false, flattered: false, questOffered: false, rumorsTold: 0, playerTitle: null };
        p.mem.disposition = Math.max(0, Math.min(100, _num(p.mem.disposition, 50) + d));
    },

    /** Give coin to the town's school fund: → { success, reason?, standing } */
    donate(player, world, settlement, amount) {
        const folk = settlement && settlement.folk;
        const g = Math.floor(_num(amount));
        if (!player || !folk || g <= 0) return { success: false, reason: 'Nothing to give.' };
        if (_num(player.gold) < g) return { success: false, reason: 'You haven\'t the coin.' };
        const C = TownSchool.config();
        const day = _num(world && world.day, 1);
        player.gold -= g;
        TownSchool.state(folk).fund = _num(TownSchool.state(folk).fund) + g;
        const standing = Math.min(_num(C.patron.maxStanding, 6), Math.round(g * _num(C.patron.standingPerCoin, 0.05)));
        // The teacher and the parents of the town's pupils think the better of you
        const touched = new Set();
        const pr = TownSchool.priest(folk);
        if (pr) touched.add(pr);
        for (const p of Townsfolk.residents(folk)) {
            if (p.school && Townsfolk.age(p, day) < 16) for (const k of TownSchool._keepers(folk, p)) touched.add(k);
        }
        for (const p of touched) TownSchool._regard(p, standing);
        let prestige = 0;
        if (g >= _num(C.patron.prestigeAt, 100)) prestige = House.recordPlayerDeed(player, world, 'schoolFunded', { reason: `funded the school of ${settlement.name || 'a town'}` });
        return { success: true, standing, touched: touched.size, prestige, fund: TownSchool.state(folk).fund };
    },

    /** Pay for a bright poor child's schooling: → { success, reason?, cost } */
    sponsor(player, world, settlement, p) {
        const folk = settlement && settlement.folk;
        const C = TownSchool.config();
        const cost = _num(C.patron.sponsorCost, 40);
        const day = _num(world && world.day, 1);
        if (!player || !folk || !p || !Townsfolk.isHere(p)) return { success: false, reason: 'No such child.' };
        if (p.sponsored) return { success: false, reason: `${p.first}'s schooling is already paid for.` };
        const age = Townsfolk.age(p, day);
        if (age < C.ages[0] || age > C.ages[1]) return { success: false, reason: `${p.first} is not of an age for school.` };
        if (_num(player.gold) < cost) return { success: false, reason: `It takes ${Utils.formatGold(cost)} gold.` };
        player.gold -= cost;
        TownSchool.state(folk).fund = _num(TownSchool.state(folk).fund) + cost;
        p.sponsored = { by: 'player', d: day };
        TownSchool._regard(p, _num(C.patron.sponsorRegard, 20));
        for (const k of TownSchool._keepers(folk, p)) TownSchool._regard(k, Math.round(_num(C.patron.sponsorRegard, 20) / 2));
        Townsfolk._log(p, day, 'sponsored', null, player.firstName || player.name || 'a patron');
        return { success: true, cost };
    },

    /** Children of the town the player could sponsor (poor, of school age, not yet at school): [person] */
    sponsorable(world, settlement, folk, day) {
        const C = TownSchool.config();
        return Townsfolk.residents(folk).filter(p => p.role === 'child' && !p.sponsored && TownSchool.familyStation(folk, p) <= 1
            && Townsfolk.age(p, day) >= C.ages[0] && Townsfolk.age(p, day) <= C.ages[1] && !TownSchool.kindFor(world, settlement, folk, p, day));
    },

    /** The kind's school building types on the street map (empty for a tutor at home). */
    buildingsFor(kind) {
        const K = TownSchool.config().kinds[kind];
        return K && Array.isArray(K.buildings) ? K.buildings : [];
    },

    line(key, seedKey = '') {
        const list = (TownSchool.config().lines || {})[key];
        if (!Array.isArray(list) || !list.length) return null;
        return list[Math.floor(_h(seedKey, key) * list.length) % list.length];
    },

    lifeText(folk, p, e, world) {
        const when = Townsfolk.when(e.d, world);
        const K = TownSchool.config().kinds[e.x] || {};
        if (e.k === 'schooled') return `I learned my letters at ${K.label || 'school'}.`;
        if (e.k === 'lettered') return `I learned to read and write as a grown ${p.gender === 'female' ? 'woman' : 'man'}, at ${K.label || 'the evening class'}, ${when}. Never too late.`;
        if (e.k === 'sponsored') return `${e.x || 'A patron'} paid for my schooling ${when}. I'll not forget it.`;
        if (e.k === 'sponsoredGrown') return `I'm grown now, and lettered, thanks to ${e.x || 'my patron'}. I owe them everything.`;
        return null;
    },

    biographyLine(folk, p, e, world) {
        const when = Townsfolk.when(e.d, world);
        const K = TownSchool.config().kinds[e.x] || {};
        if (e.k === 'schooled') return `Schooled at ${K.label || 'school'}.`;
        if (e.k === 'lettered') return `Learned to read and write, grown, at ${K.label || 'the evening class'} ${when}.`;
        if (e.k === 'sponsored') return `Schooling paid for by ${e.x || 'a patron'} ${when}.`;
        if (e.k === 'sponsoredGrown') return `Came of age ${when}, loyal to ${e.x || 'their patron'} for the schooling.`;
        return null;
    },
};
