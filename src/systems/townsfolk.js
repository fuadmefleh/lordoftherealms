// ============================================
// TOWNSFOLK — the people of every settlement live their lives
// ============================================
// Each settlement the player has walked through keeps a roster of its people
// on `settlement.folk` (saved with the tile). They are born, grow up, take a
// trade, marry, have children, grow old, retire, move away and die — a season
// at a time, for every town with a roster, whether the player is there or not.
//
//   folk = { v, q, r, n (next id), target, tick (last season reckoned),
//            visit, prevVisit, people: [person], annals: [entry] }
//   person = { id, first, last, maiden, gender, born, died, cause, role,
//              retired, traits, spouse, parents, kids, away: {d, to}|null,
//              log: [{d, k, o, x}], seen: {d, age, role}|undefined,
//              mem: dialog memory (systems/npcDisposition.js)|undefined,
//              practiceSkills: { diving: xp, … } (systems/practiceSkills.js;
//              seeded from role, age and a coastal town, grown each season) }
//
// The inner map (world/innerMap/npcs.js) spawns the walking NPCs from the
// roster (`attach` + `dress`); the dialog reads it for reunions, family and
// the town's news. All rolls come from a hash of the world seed, the town and
// the day — no draws on the shared RNG. Tuned in data/townsfolk.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { WorldEvents } from '../world/worldEvents.js';
import { Cultures } from '../world/cultures.js';
import { Characters } from '../world/characters.js';
import { Names } from '../core/names.js';
import { PracticeSkills } from './practiceSkills.js';
// (courtship: who notices whom, and the weddings it comes to — systems/romance.js; called at run time only)
import { Romance } from './romance.js';
// (conception, birth, households, orphans, inheritance, ageing — systems/townFamily.js; run time only)
import { TownFamily } from './townFamily.js';
// (everyone's work: systems/townJobs.js; called at run time only)
import { TownJobs } from './townJobs.js';
import { TownWorship } from './townWorship.js';
// (the townsfolk's sicknesses: systems/illness.js; called at run time only)
import { Illness } from './illness.js';
// (the townsfolk trading among themselves: systems/townTrade.js; called at run time only)
import { TownTrade } from './townTrade.js';
// (the player's leased graves ask after their kin: world/graveBook.js)
import { GraveBook } from '../world/graveBook.js';
import { MoneySupply } from '../world/moneySupply.js';
import { SettlementWealth } from '../world/settlementWealth.js';
// (real moves between rosters — those who leave, those who come, a founded village's
// settlers; used inside functions only, so the import cycle is harmless)
import { Migration } from './migration.js';
import { Founding } from './founding.js';
// (the player's faith's followers are real people: carried by birth and wedding; systems/faithFollowers.js)
import { FaithFollowers } from './faithFollowers.js';

const DEFAULTS = {
    enabled: true,
    daysPerYear: 120,
    tickDays: 30,
    comeOfAge: 16,
    onMapMinAge: 4,
    mortality: [
        { under: 5, rate: 0.04 }, { under: 16, rate: 0.006 }, { under: 40, rate: 0.008 },
        { under: 55, rate: 0.016 }, { under: 65, rate: 0.045 }, { under: 75, rate: 0.11 },
        { under: 85, rate: 0.22 }, { under: 999, rate: 0.4 },
    ],
    hardship: { dearth: 2, plague: 4, winterOld: 1.4, warSoldierDeath: 0.03 },
    marriage: { minAge: 17, maxAge: 45, chance: 0.22, outsiderChance: 0.06 },
    birth: { motherMin: 18, motherMax: 42, chance: 0.32, maxChildren: 5, childbedDeath: 0.02, namedForKin: 0.3 },
    departure: { minAge: 17, maxAge: 30, chance: 0.05, crowdedChance: 0.15 },
    // (seedHexes/seedTowns/seedPerDay/seedMinPop: a town keeping no roster within seedHexes has its people
    // reckoned (Townsfolk.seed) to send one — nearest first, at most seedTowns a call and seedPerDay a day)
    arrival: { belowShare: 0.85, chance: 0.9, real: true, maxCalls: 4, nearHexes: 8, minSource: 6, minSourceFill: 0.6, fillerBy: 0.1, maxHousehold: 6, wanderersFrom: 'the countryside', seedHexes: 16, seedTowns: 2, seedPerDay: 2, seedMinPop: 60 },
    retireAge: 62,
    retiringRoles: ['guard', 'farmer', 'blacksmith_npc'],
    inheritRoleChance: 0.55,
    roleWeights: { villager: 4, farmer: 2, merchant: 1, guard: 1, priest: 0.25 },
    inheritableRoles: ['farmer', 'blacksmith_npc', 'merchant', 'priest', 'guard', 'noble'],
    reunionAfterDays: 60,
    maxAnnals: 60,
    maxLog: 14,
    pruneAfterYears: 40,
    pruneDeadAfterYears: 5,
    // Towns far from the player (more than nearHexes off: a couple of days' ride) live their day-to-day lives in longer
    // steps: their trade every tradeEvery × its stepDays (systems/townTrade.js), their sick every
    // illnessEvery × theirs (systems/illness.js) — the same rates over the longer step, so the
    // century's rosters cost about the same as the first year's. The player near, or no player
    // (the interregnum), every step is lived.
    // ...and towns beyond farHexes (most of a century's rosters: days of riding off) longer still: far + kind + 'Every'.
    distant: { enabled: true, nearHexes: 6, tradeEvery: 3, illnessEvery: 2, farHexes: 12, farTradeEvery: 6, farIllnessEvery: 4 },
    // (what the long dead no longer need: their skills, health, work, schooling — data/townsfolk.json)
    compact: {
        afterYears: 1,
        drop: ['practiceSkills', 'skillAge', 'imm', 'ill', 'job', 'brawled', 'atService', 'devout', 'heart', 'literacy', 'school',
            'shopped', 'robbedDay', 'diet', 'seen', 'hurt', 'nmSaid', 'preg', 'postpartum', 'cbChk', 'jailedUntil',
            // (a living one's marks: put out of a let house, a house or tenancy held, sent for
            // from afar or to a temple, an informant, a band's man, a pilot, at adult school, promised)
            'putOut', 'tenancy', 'lotHome', 'farCall', 'templeCall', 'informant', 'band', 'piloting', 'adultSchool', 'promised'],
    },
    names: {
        male: ['Brom', 'Dorn', 'Finn', 'Holt', 'Lars', 'Nils', 'Rolf', 'Tor', 'Arne', 'Dag', 'Knut', 'Sven', 'Ulf'],
        female: ['Ada', 'Clara', 'Eva', 'Greta', 'Iris', 'Maeve', 'Siv', 'Una', 'Wren', 'Elsa', 'Inga', 'Lena', 'Thora'],
    },
    lastNames: ['Stoneheart', 'Ironwood', 'Oakshield', 'Ashborne', 'Blackthorn', 'Greymoor', 'Millbrook', 'Hayward'],
    causes: {
        infant: ['a fever in the cradle'], old: ['old age'], common: ['a fever', 'a bad fall'],
        winter: ['the winter cold'], dearth: ['hunger in the dearth'], plague: ['the plague'],
        childbed: ['childbed'], war: ['the fighting against {enemy}'],
    },
    roleTitles: {
        villager: 'townsman', farmer: 'farmer', merchant: 'merchant', guard: 'guard', priest: 'priest',
        blacksmith_npc: 'smith', noble: 'noble', beggar: 'beggar', child: 'child',
    },
    // The residents of a town no one has walked through yet (seed): the inner
    // map's NPC pools (world/innerMap/state.js) without the passing travellers
    seedPools: {
        village: { villager: 6, farmer: 3, child: 3, merchant: 1 },
        town: { villager: 10, merchant: 4, guard: 2, farmer: 3, priest: 1, blacksmith_npc: 1, child: 5 },
        city: { villager: 14, merchant: 6, guard: 4, farmer: 3, priest: 2, blacksmith_npc: 2, noble: 3, child: 6, beggar: 2 },
        capital: { villager: 18, merchant: 8, guard: 6, farmer: 3, priest: 3, blacksmith_npc: 2, noble: 5, child: 8, beggar: 3 },
    },
};

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

let _cfg = null;
let _cfgSrc;
// Townsfolk.playerRefs, once a day
const _refs = { player: null, day: null, out: null };

function _obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
function _num(v, d = 0) { return typeof v === 'number' && isFinite(v) ? v : d; }

/** A deterministic stream for one town on one day. */
function _rng(world, folk, day, salt = '') {
    const seed = (world && world.generationParams && world.generationParams.seed) || 1;
    let s = (Utils.hashStr(`${seed}|${folk.q},${folk.r}|${day}|folk${salt}`) >>> 0) || 1;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function _pick(arr, rng) { return arr && arr.length ? arr[Math.floor(rng() * arr.length)] : null; }

function _weighted(weights, rng) {
    const entries = Object.entries(weights).filter(([, w]) => w > 0);
    const total = entries.reduce((t, [, w]) => t + w, 0);
    let roll = rng() * total;
    for (const [k, w] of entries) { roll -= w; if (roll <= 0) return k; }
    return entries.length ? entries[entries.length - 1][0] : 'villager';
}

/** Chance per season from a yearly rate. */
function _seasonal(rate) {
    const C = Townsfolk.config();
    const f = C.tickDays / C.daysPerYear;
    return 1 - Math.pow(1 - Math.min(0.99, Math.max(0, rate)), f);
}

function _article(word) { return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`; }
function _cap2(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

const _distCache = new WeakMap();

export const Townsfolk = {
    config() {
        const src = DataLoader._gamedata ? DataLoader._gamedata.townsfolk : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            _cfg = { ...DEFAULTS, ...(_obj(src) || {}) };
            for (const k of ['hardship', 'marriage', 'birth', 'departure', 'arrival', 'names', 'causes', 'roleTitles', 'compact', 'distant']) {
                _cfg[k] = { ...DEFAULTS[k], ...(_obj(src && src[k]) || {}) };
            }
        }
        return _cfg;
    },

    /**
     * How many of its own steps a town far from the player lives at once
     * (distant): 1 near the player (within nearHexes), with no player, or
     * off; else distant[kind + 'Every'], and beyond farHexes
     * distant['far' + Kind + 'Every'] (never less). kind: 'trade' | 'illness'.
     */
    distantEvery(world, s, player, kind) {
        const D = Townsfolk.config().distant;
        if (!player || !s || !_obj(D) || !D.enabled || !Number.isFinite(player.q) || !Number.isFinite(s.q)) return 1;
        // (asked for every town every day and more: kept per town while the player and the config stand)
        let c = _distCache.get(s);
        if (!c || c.pq !== player.q || c.pr !== player.r || c.sq !== s.q || c.sr !== s.r || c.D !== D || c.en !== D.enabled) {
            c = { pq: player.q, pr: player.r, sq: s.q, sr: s.r, D, en: D.enabled };
            _distCache.set(s, c);
        }
        if (c[kind] === undefined) c[kind] = Townsfolk._distantEvery(s, player, kind, D);
        return c[kind];
    },

    _distantEvery(s, player, kind, D) {
        const every = Math.max(1, Math.round(_num(D[`${kind}Every`], 1)));
        const K = `far${kind.charAt(0).toUpperCase()}${kind.slice(1)}Every`;
        const far = Math.max(every, Math.round(_num(D[K], every)));
        if (far === 1) return 1;
        const d = Hex.offsetDistance(player.q, player.r, s.q, s.r);
        if (d <= _num(D.nearHexes, 6)) return 1;
        return D.farHexes != null && d > _num(D.farHexes) ? far : every;
    },

    // ── Lookups ──────────────────────────────────────────

    get(folk, id) {
        if (!folk || id == null) return null;
        if (!folk._index || folk._index.size !== folk.people.length) {
            Object.defineProperty(folk, '_index', { value: new Map(), writable: true, configurable: true, enumerable: false });
            for (const p of folk.people) folk._index.set(p.id, p);
        }
        return folk._index.get(id) || null;
    },

    age(p, day) {
        const Y = Townsfolk.config().daysPerYear;
        const until = p.died != null ? p.died : day;
        return Math.max(0, Math.floor((until - p.born) / Y));
    },

    isHere(p) { return !!p && p.died == null && !p.away; },

    residents(folk) {
        if (!folk) return [];
        // (asked of every roster many times a day: a plain loop, not filter's callback)
        const ppl = folk.people;
        const out = [];
        for (let i = 0; i < ppl.length; i++) {
            const p = ppl[i];
            if (p && p.died == null && !p.away) out.push(p);
        }
        return out;
    },

    name(p) { return p ? `${p.first} ${p.last}` : 'someone'; },

    roleTitle(p) {
        if (!p) return 'townsman';
        if (p.retired) return `retired ${Townsfolk.title(p.retired, p.gender)}`;
        return Townsfolk.title(p.role, p.gender);
    },

    /** What a role is called, for a man or a woman. */
    title(role, gender) {
        if (role === 'villager' && gender === 'female') return 'townswoman';
        const T = Townsfolk.config().roleTitles;
        return T[role] || role;
    },

    kinWord(p, rel) {
        const f = p && p.gender === 'female';
        return { spouse: f ? 'wife' : 'husband', parent: f ? 'mother' : 'father', child: f ? 'daughter' : 'son', sibling: f ? 'sister' : 'brother' }[rel] || rel;
    },

    /** "in the winter of 861" */
    when(d, world) {
        const Y = Townsfolk.config().daysPerYear;
        const base = _num(world && world.baseYear, 853);
        const year = base + Math.floor((Math.max(1, d) - 1) / Y);
        const season = SEASONS[Math.floor(((Math.max(1, d) - 1) % Y) / (Y / 4))] || 'spring';
        return `in the ${season} of ${year}`;
    },

    siblings(folk, p) {
        if (!p || !p.parents || !p.parents.length) return [];
        return folk.people.filter(o => o.id !== p.id && o.parents && o.parents.some(id => p.parents.includes(id)));
    },

    // ── The roster ───────────────────────────────────────

    /**
     * The people to show on the inner map. Builds the roster from the freshly
     * generated NPCs on a first visit; afterwards reckons any seasons not yet
     * lived and returns the residents old enough to be about.
     * @param {object} opts { q, r, target } — target: the town's usual head count
     */
    attach(settlement, world, npcs, opts = {}) {
        const C = Townsfolk.config();
        if (!C.enabled || !settlement || !world) return null;
        const day = _num(world.day, 1);
        let folk = settlement.folk;
        if (!_obj(folk) || !Array.isArray(folk.people)) {
            // (a village founded by named settlers: its roster is them — systems/founding.js)
            folk = settlement.settlers ? Townsfolk._settlersRoster(settlement, world, opts, day)
                : Townsfolk._create(settlement, world, npcs || [], opts, day);
        } else {
            Townsfolk.catchUp(world, settlement, day);
        }
        // Those who came in off the road while no one walked it (world/unitCrews.js walkIns)
        if (_num(folk.walkIns) > 0) {
            const n = Math.floor(_num(folk.walkIns));
            folk.walkIns = 0;
            Townsfolk.welcome(world, settlement, n, { day, counted: true });
        }
        // The newcomers it asked for while no one walked it (Townsfolk.answerCalls)
        if (Array.isArray(folk.calls) && folk.calls.length) {
            const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
            Townsfolk._answer(world, settlement, folk, day, null, views);
        }
        // Those who left other towns for this one are here now (Townsfolk._queueTo)
        Townsfolk._takeInbox(world, settlement, folk, day);
        // Every grown resident at a trade (an old save's on first sight: systems/townJobs.js)
        TownJobs.ensure(folk, settlement, world, day);
        // (scaled by how far the town has grown or shrunk since its roster was made: systems/migration.js)
        if (opts.target) folk.target = Math.max(1, Math.round(opts.target * (Number.isFinite(folk.mScale) ? folk.mScale : 1)));
        folk.prevVisit = folk.visit != null ? folk.visit : null;
        folk.visit = day;
        const shown = Townsfolk.residents(folk).filter(p => Townsfolk.age(p, day) >= C.onMapMinAge);
        // Crowded towns: the people the player knows are always about
        const cap = Math.max(4, Math.round((folk.target || shown.length) * 1.3));
        if (shown.length <= cap) return shown;
        // (and the newcomers camped outside the town, so its camp has its people: systems/arrivalCamps.js)
        const keep = p => (p.mem && p.mem.timesSpoken > 0) || !!p.camp;
        const known = shown.filter(keep);
        const rest = shown.filter(p => !keep(p));
        const rng = _rng(world, folk, day, 'crowd');
        for (let i = rest.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        return known.concat(rest).slice(0, cap);
    },

    /**
     * A roster for a town the player has never walked through — so the
     * systems that work through named townspeople (rival Houses' agents,
     * systems/rivalAgents.js) can reach it headless. Built from the town's
     * size (config seedPools) on the town's own hash stream; never draws on
     * the shared RNG. The first visit then dresses the walking NPCs from it,
     * as on any revisit. Returns the folk (the existing one if there is one).
     */
    seed(settlement, world, opts = {}) {
        const C = Townsfolk.config();
        if (!C.enabled || !settlement || !world) return null;
        if (_obj(settlement.folk) && Array.isArray(settlement.folk.people)) return settlement.folk;
        const day = _num(world.day, 1);
        const q = _num(opts.q, settlement.q);
        const r = _num(opts.r, settlement.r);
        if (settlement.settlers) return Townsfolk._settlersRoster(settlement, world, { q, r }, day);
        const pools = _obj(C.seedPools) || DEFAULTS.seedPools;
        const pool = _obj(pools[settlement.type]) || _obj(pools.village) || DEFAULTS.seedPools.village;
        const rng = _rng(world, { q, r }, day, 'seed');
        const npcs = [];
        for (const [type, count] of Object.entries(pool)) {
            if (type === 'traveler') continue;
            for (let i = 0; i < _num(count); i++) {
                const age = type === 'child' ? 5 + Math.floor(rng() * 10) : 18 + Math.floor(rng() * 40);
                npcs.push({ id: npcs.length, type, age, gender: rng() < 0.5 ? 'male' : 'female', name: null });
            }
        }
        const folk = Townsfolk._create(settlement, world, npcs, { q, r, target: npcs.length }, day);
        folk.seeded = day;
        return folk;
    },

    /** First names for a town's people: its culture's (world/cultures.js), else the common pool */
    _firstNames(folk, gender) {
        const C = Townsfolk.config();
        const culture = folk && folk.culture;
        // The culture's noble names, its own tongue's, and its common folk's
        // (data/cultures.json names / commonNames), each once
        const own = culture ? Names.merge(
            Cultures.firstNames(culture, gender, Characters.FIRST_NAMES),
            Cultures.firstNames(culture, gender, null),
            Cultures.commonNames(culture, gender)) : null;
        return own && own.length ? own : (C.names[gender] || []);
    },

    /** Family names for a town's people: its culture's common surnames and houses, else the common pool */
    _lastNames(folk) {
        const C = Townsfolk.config();
        const culture = folk && folk.culture;
        const own = culture ? Names.merge(
            Cultures.surnames(culture),
            (Characters.DYNASTY_NAMES && Characters.DYNASTY_NAMES[culture]) || Cultures.dynastyNames(culture)) : null;
        return own && own.length ? own : C.lastNames;
    },

    /** Full names ("First Last") the living of a town answer to (away ones too) */
    liveNames(folk) {
        const out = new Set();
        for (const p of (folk && folk.people) || []) if (p && p.died == null) out.add(`${p.first} ${p.last}`);
        return out;
    },

    /**
     * A first name of the town's culture for someone of family `last` that no
     * living townsman shares in full (and not in `avoid`, a set of first
     * names: living siblings, parents). `r` is ONE draw in [0, 1) — the pick
     * never costs more, so the town's streams stay as they were.
     */
    freshFirst(folk, gender, last, r, avoid = null, live = null) {
        const pool = Townsfolk._firstNames(folk, gender);
        const held = live || Townsfolk.liveNames(folk);
        return Names.pickFree(pool, r, n => (avoid && avoid.has(n)) || held.has(`${n} ${last}`));
    },

    _create(settlement, world, npcs, opts, day) {
        const C = Townsfolk.config();
        const Y = C.daysPerYear;
        const folk = {
            v: 1, q: _num(opts.q, settlement.q), r: _num(opts.r, settlement.r), n: 0,
            target: opts.target || 0, tick: day - (day % C.tickDays), visit: null, prevVisit: null,
            people: [], annals: [],
        };
        // Its people's names are of its culture (world/cultures.js)
        if (settlement.culture) folk.culture = settlement.culture;
        const rng = _rng(world, folk, day, 'create');
        const byNpc = new Map();
        const live = new Set();
        for (const npc of npcs) {
            if (npc.type === 'traveler') continue;
            const age = _num(npc.age, 30);
            const gender = npc.gender || (rng() < 0.5 ? 'male' : 'female');
            const names = Townsfolk._firstNames(folk, gender);
            // (a name already of the culture's or the common pool is kept — unless
            // someone here already answers to it in full; the draws are as before)
            const fresh = names.length && !names.includes(npc.name) && !(C.names[gender] || []).includes(npc.name);
            const rFirst = fresh ? rng() : null;
            const last = npc.lastName || _pick(Townsfolk._lastNames(folk), rng);
            let first = fresh ? Names.pickFree(names, rFirst, n => live.has(`${n} ${last}`)) : npc.name;
            if (!fresh && live.has(`${first} ${last}`) && names.length) {
                const at = Math.max(0, names.indexOf(first));
                first = Names.pickFree(names, at / names.length, n => live.has(`${n} ${last}`));
            }
            live.add(`${first} ${last}`);
            const p = {
                id: folk.n++,
                first,
                last,
                gender,
                born: day - age * Y - Math.floor(rng() * Y),
                died: null, cause: null,
                role: npc.type,
                traits: (npc.personalityTraits || []).slice(),
                spouse: null, parents: [], kids: [], away: null, log: [],
            };
            byNpc.set(npc.id, p);
            folk.people.push(p);
        }
        for (const npc of npcs) {
            const p = byNpc.get(npc.id);
            if (!p) continue;
            const sp = npc.spouseId != null ? byNpc.get(npc.spouseId) : null;
            if (sp) p.spouse = sp.id;
            p.parents = (npc.parentIds || []).map(id => byNpc.get(id)).filter(Boolean).map(o => o.id);
            p.kids = (npc.childIds || []).map(id => byNpc.get(id)).filter(Boolean).map(o => o.id);
        }
        // A child is the right age for the parents it was given
        for (const p of folk.people) {
            if (!p.parents.length) continue;
            const youngest = Math.max(...p.parents.map(id => Townsfolk.get(folk, id).born));
            const minBorn = youngest + 17 * Y;
            if (p.born < minBorn) p.born = Math.min(day - Y, minBorn + Math.floor(rng() * 4 * Y));
            if (Townsfolk.age(p, day) >= C.comeOfAge && p.role === 'child') p.role = 'villager';
        }
        // ...and the parents not too old for their youngest
        for (const par of folk.people) {
            if (!par.kids.length) continue;
            const kids = par.kids.map(id => Townsfolk.get(folk, id));
            const gap = par.gender === 'female' ? 40 : 50;
            const lo = Math.max(...kids.map(k => k.born)) - gap * Y;
            const hi = Math.min(...kids.map(k => k.born)) - 17 * Y;
            if (lo <= hi && par.born < lo) par.born = lo + Math.floor(rng() * Math.min(hi - lo + 1, 8 * Y));
        }
        // A dawn village whose clan came off a mother village keeping no roster (world/dawn.js
        // settledFrom): those of its people old enough came with the clan — named now, from there
        const sf = _obj(settlement.settledFrom);
        if (sf && sf.name) {
            const at = _num(sf.d, day);
            for (const p of folk.people) {
                if (!(p.born < at) || p.from) continue;
                p.from = { q: Number.isFinite(sf.q) ? sf.q : null, r: Number.isFinite(sf.r) ? sf.r : null, id: null, town: sf.name };
                p.log.push({ d: at, k: 'arrived', x: sf.name });
            }
        }
        settlement.folk = folk;
        // The town's courtships, a few already under way (systems/romance.js)
        if (Romance.config().enabled) Romance.state(folk, world, folk.tick);
        if (TownFamily.config().enabled) TownFamily.state(folk, world, folk.tick);
        return folk;
    },

    // ── The seasons turn ─────────────────────────────────

    /**
     * Reckon every season since the roster was last reckoned. Returns the
     * news of people the player has spoken with.
     */
    catchUp(world, settlement, day, player = null) {
        const folk = settlement && settlement.folk;
        if (!_obj(folk) || !Array.isArray(folk.people)) return [];
        const C = Townsfolk.config();
        const news = [];
        let t = _num(folk.tick, day);
        // The town's courtships step between its seasons (systems/romance.js)
        const love = Romance.config().enabled || TownFamily.config().enabled;
        // At most a lifetime at a time (a very old save opening)
        let guard = 0;
        while (t + C.tickDays <= day && guard++ < 400) {
            t += C.tickDays;
            if (love) Townsfolk._lives(world, settlement, folk, t - 1, news, player);
            // (the town's trade and its sick, day by day, between the seasons: systems/townTrade.js, systems/illness.js)
            Townsfolk._days(world, settlement, folk, t - 1, news, player);
            // (the season's own day worshipped and traded first, as it is lived day by day: they run before the seasons)
            TownWorship.catchUp(world, settlement, t, player);
            TownTrade.catchUp(world, settlement, t, player);
            Townsfolk._season(world, settlement, folk, t, news, player);
        }
        folk.tick = Math.max(_num(folk.tick, 0), t);
        if (love) Townsfolk._lives(world, settlement, folk, day, news, player);
        Townsfolk._days(world, settlement, folk, day, news, player);
        return news;
    },

    /**
     * The town's worship, trade and sick up to `upTo`, interleaved by the day
     * in the order a day is lived (worship, trade, then the sick) — so a town
     * caught up late comes out the same as one lived day by day
     * (systems/townWorship.js, systems/townTrade.js, systems/illness.js; each
     * a no-op on a day it has nothing to do).
     */
    _days(world, settlement, folk, upTo, news, player, sick = true) {
        const ill = sick && Illness.on();
        const st = ill ? Illness.state(world, settlement, folk, upTo) : null;
        const tt = settlement.townTrade;
        const anchor = Math.min(upTo, _num(folk.tick, upTo)) - 1;
        let d = Math.min(st ? st.tick : Infinity, tt && Number.isFinite(tt.day) ? tt.day : anchor, Number.isFinite(folk.worshipDay) ? folk.worshipDay : anchor);
        if (!Number.isFinite(d)) d = upTo - 1;
        for (let guard = 0; ++d <= upTo && guard < 20000; guard++) {
            // (the day pass before the seasons: yesterday's sick are lived first, whoever drives the days)
            if (!sick && Illness.on()) Illness.catchUp(world, settlement, folk, d - 1, news, player);
            TownWorship.catchUp(world, settlement, d, player);
            TownTrade.catchUp(world, settlement, d, player);
            if (ill) Illness.catchUp(world, settlement, folk, d, news, player);
        }
    },

    /** Courtships and family life step together, day by day (systems/romance.js, systems/townFamily.js). */
    _lives(world, settlement, folk, upTo, news, player) {
        const fam = TownFamily.config().enabled;
        const step = Math.max(1, _num(Romance.config().stepDays, 10));
        const from = Math.min(Romance.state(folk, world, _num(folk.tick, upTo)).tick, fam ? TownFamily.state(folk, world, _num(folk.tick, upTo)).tick : Infinity);
        for (let d = from + step, guard = 0; d <= upTo && guard < 1500; d += step, guard++) {
            // (the sick first, up to the same day: systems/illness.js — the same order lived day by day)
            Townsfolk._days(world, settlement, folk, d, news, player);
            Romance.catchUp(world, settlement, folk, d, news, player);
            if (fam) TownFamily.catchUp(world, settlement, folk, d, news, player);
        }
    },

    /** The daily hook: every tickDays, every town with a roster lives a season (its courtships step more often). */
    processDay(world, player = null) {
        const steps = Townsfolk.processDaySteps(world, player);
        let r = steps.next();
        while (!r.done) r = steps.next();
        return r.value;
    },

    /**
     * processDay as steps, a town a step (the day's end run across frames:
     * ui/game/dayTurn.js). The same towns in the same order either way. → news
     */
    *processDaySteps(world, player = null) {
        const C = Townsfolk.config();
        const step = Romance.config().enabled ? Math.max(1, _num(Romance.config().stepDays, C.tickDays)) : C.tickDays;
        // Every day: the player's own servants paid (systems/townJobs.js), the holy day and the burials (systems/townWorship.js)
        const views = world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        const news = [];
        if (C.enabled && world) {
            // (a daughter village's settlers set out today: named households of their mother's roster, systems/founding.js)
            Founding.nameBudSettlers(world);
            // (one who leaves unpaid says so in the town's annals)
            TownJobs.processDay(world, player);
            // Each town's day: its worship and its trade (shopping, producers to market, barter, pedlars:
            // systems/townTrade.js) — before the seasons, as a late catch-up lives them (_days). Its sick
            // come after (here on a season's or a step's day, else systems/illness.js processDay)
            for (const s of views) {
                if (s && _obj(s.folk) && Array.isArray(s.folk.people)) {
                    Townsfolk._days(world, s, s.folk, _num(world.day, 1), news, player, false);
                    yield;
                }
            }
            // (the ruler in town who sat out the holy day: systems/townWorship.js)
            TownWorship.processDay(world, player);
        }
        if (!C.enabled || !world || (_num(world.day) % C.tickDays !== 0 && _num(world.day) % step !== 0)) return news;
        for (const s of views) {
            if (s && s.folk) {
                news.push(...Townsfolk.catchUp(world, s, world.day, player));
                yield;
            }
        }
        // (every town has lived the day: the newcomers they asked for come from the others' rosters)
        yield* Townsfolk.answerCallsSteps(world, player, views);
        return news;
    },

    _context(world, settlement, folk, day, player = null) {
        const ctx = { dearth: false, plague: false, winter: false, enemy: null, towns: [], rivalHouse: null, feud: 0 };
        try { ctx.dearth = SettlementMarket.inDearth(settlement); } catch (e) { ctx.dearth = false; }
        try { ctx.plague = WorldEvents.getEventsAt(world, { q: folk.q, r: folk.r, settlement }).some(ev => ev.id === 'plague'); } catch (e) { ctx.plague = false; }
        const Y = Townsfolk.config().daysPerYear;
        ctx.winter = Math.floor(((day - 1) % Y) / (Y / 4)) === 3;
        const kingdom = settlement.kingdom != null && typeof world.getKingdom === 'function' ? world.getKingdom(settlement.kingdom) : null;
        if (kingdom && Array.isArray(kingdom.wars) && kingdom.wars.length) {
            const foe = world.getKingdom(kingdom.wars[0]);
            ctx.enemy = foe ? foe.name : 'the enemy';
        }
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        // (ctx.townViews runs alongside ctx.towns: the same pick names the town and finds its roster)
        ctx.townViews = [];
        for (const s of views) if (s && s.name && s !== settlement && s.name !== settlement.name) { ctx.towns.push(s.name); ctx.townViews.push(s); }
        // A rival House of the player's holds this realm (systems/house.js rivals, keyed by kingdom)
        const rival = player && player.house && player.house.rivals && settlement.kingdom != null ? player.house.rivals[settlement.kingdom] : null;
        if (rival) { ctx.rivalHouse = rival.name; ctx.feud = _num(rival.feud); }
        return ctx;
    },

    // ── Real moves between rosters ───────────────────────

    /** A town's reference for systems/migration.js (_leave / _place). */
    _ref(settlement, folk) {
        return { name: settlement.name, q: folk ? folk.q : settlement.q, r: folk ? folk.r : settlement.r, culture: settlement.culture || null, kingdom: settlement.kingdom != null ? settlement.kingdom : null };
    },

    /**
     * `group` leaves `folk` for the town `toV`, which keeps a roster: marked away
     * here now (purse and kin carried on the clone), written into its roster once
     * every town has lived the day (Townsfolk.answerCalls), or when it is walked
     * (toV.folk.inbox → Townsfolk._takeInbox). → true if queued
     */
    _queueTo(world, settlement, folk, group, toV, why, day) {
        const tf = toV && _obj(toV.folk) && Array.isArray(toV.folk.people) ? toV.folk : null;
        if (!tf || tf === folk || !Number.isFinite(toV.q)) return false;
        const from = Townsfolk._ref(settlement, folk);
        const to = Townsfolk._ref(toV, tf);
        const n = folk.annals.length;
        const moved = Migration._leave(world, folk, group, from, to, why, 'season', day);
        if (folk.annals.length > n) folk.annals.splice(n);
        delete folk._index;
        // (their coin goes ahead of them into the town they go to — counted there, never on the
        // road unseen: systems/coinCensus.js counts purses of those at home)
        const coin = Migration._householdCoin([moved]);
        const e = toV.economy;
        if (coin > 0 && e && Number.isFinite(e.gold) && !toV.inKind) {
            e.gold = Math.round((e.gold + coin) * 100) / 100;
            for (const c of moved.people) if (c) c.purse = 0;
        }
        if (!Array.isArray(tf.inbox)) tf.inbox = [];
        tf.inbox.push({ d: day, h: moved, from });
        // (a town no one walks: the oldest wait no longer)
        const cap = Math.max(1, _num(Townsfolk.config().inboxMax, 40));
        if (tf.inbox.length > cap) tf.inbox.splice(0, tf.inbox.length - cap);
        return true;
    },

    /** Those on their way to this town (Townsfolk._queueTo) settle on its roster. → how many */
    _takeInbox(world, settlement, folk, day, player = null) {
        if (!folk || !Array.isArray(folk.inbox) || !folk.inbox.length) return 0;
        const list = folk.inbox;
        delete folk.inbox;
        const to = { ...Townsfolk._ref(settlement, folk), folk };
        let n = 0;
        for (const e of list) n += Migration._place(world, to, [e.h], e.from, day, player);
        return n;
    },

    // ── Arrivals from other towns ────────────────────────

    /**
     * Invented newcomers (a couple, perhaps little ones) — only with the
     * arrivals' `real` switched off (data/townsfolk.json arrival.real: false,
     * the old way): with it on, everyone who comes is a real person of a real
     * town (Townsfolk._fetch). The draws are those the arrivals always made.
     */
    _wanderers(folk, day, rng, from, note) {
        const C = Townsfolk.config();
        const roleWeights = { ...C.roleWeights };
        const a = Townsfolk._newcomer(folk, day, rng, { age: 19 + Math.floor(rng() * 22), from, role: _weighted(roleWeights, rng) });
        note('arrived', a.id, null, from);
        if (rng() < 0.45) {
            const b = Townsfolk._newcomer(folk, day, rng, {
                gender: a.gender === 'male' ? 'female' : 'male',
                age: Math.max(18, Townsfolk.age(a, day) - 3 + Math.floor(rng() * 7)),
                from, role: _weighted(roleWeights, rng), last: a.last,
            });
            Townsfolk._wed(folk, a, b, day, true);
            const kids = Math.floor(rng() * 3);
            const mother = a.gender === 'female' ? a : b;
            const father = a.gender === 'female' ? b : a;
            for (let i = 0; i < kids && Townsfolk.age(mother, day) >= 20; i++) {
                const c = Townsfolk._born(folk, mother, father, day - Math.floor(rng() * 10 * C.daysPerYear), rng, true);
                c.log = [{ d: day, k: 'arrived', x: from }];
            }
        }
        return a;
    },

    /**
     * The last answer to a town short of people when no other town can send
     * anyone: a household of its own people not yet on its roster. A roster
     * names a share of the town's people (folk.target follows its head count,
     * systems/migration.js mScale); while it names fewer than that share, the
     * town's head count holds people it does not name, and one of their
     * households is written in — of the town, no newcomers (no arrival in
     * their lives: p.local the day they were named). Only while the roster
     * is short of its share, and never past the town's head count. → the people named, or null
     */
    _nameLocal(world, settlement, folk, day, rng) {
        if (!settlement || !folk) return null;
        const res = Townsfolk.residents(folk).length;
        if (!(_num(folk.target) > res)) return null;
        // (never more named than the town has people)
        if (typeof settlement.population === 'number' && settlement.population <= res) return null;
        const n0 = folk.people.length;
        Townsfolk._wanderers(folk, day, rng, settlement.name || 'here', () => {});
        const named = folk.people.slice(n0);
        for (const p of named) { p.log = []; p.local = day; }
        return named.length ? named : null;
    },

    /** The other towns keeping a roster that could send people to `folk`'s town. */
    _sources(world, settlement, folk, views) {
        const out = [];
        for (const v of views || []) {
            if (!v || v === settlement || !_obj(v.folk) || !Array.isArray(v.folk.people) || v.folk === folk) continue;
            out.push(v);
        }
        return out;
    },

    /**
     * The towns near `folk`'s keeping no roster yet whose people could be
     * reckoned (Townsfolk.seed) to send someone: within arrival.seedHexes, of
     * seedMinPop people or more, nearest first (ties by name). Reads only
     * whether a town keeps a roster, never what is on one.
     */
    _seedable(world, settlement, folk, views) {
        const A = Townsfolk.config().arrival;
        const reach = Math.max(0, _num(A.seedHexes, 16));
        if (!(reach > 0) || !folk || !Number.isFinite(folk.q)) return [];
        const out = [];
        for (const v of views || []) {
            if (!v || v === settlement || (_obj(v.folk) && Array.isArray(v.folk.people)) || !Number.isFinite(v.q)) continue;
            if (v.name && settlement && v.name === settlement.name) continue;
            // (a town of too few people to spare any; one whose head count is not kept is not turned away)
            if (typeof v.population === 'number' && v.population < _num(A.seedMinPop, 60)) continue;
            const d = Hex.wrappingOffsetDistance(folk.q, folk.r, v.q, v.r, (world && world.width) || 1e9);
            if (d <= reach) out.push({ v, d });
        }
        out.sort((a, b) => a.d - b.d || String(a.v.name).localeCompare(String(b.v.name)));
        return out.map(x => x.v);
    },

    /** Is there a real town that could send people to this one (keeping a roster, or near enough to reckon one)? */
    _anySource(world, settlement, folk, views) {
        return Townsfolk._sources(world, settlement, folk, views).length > 0
            || Townsfolk._seedable(world, settlement, folk, views).length > 0;
    },

    /** A town short of people asks for a household (o: { job, role } for a tradesman). Answered by answerCalls. */
    _callFor(folk, day, o = null) {
        if (!Array.isArray(folk.calls)) folk.calls = [];
        const cap = Math.max(1, _num(Townsfolk.config().arrival.maxCalls, 4));
        if (folk.calls.length >= cap) return false;
        folk.calls.push(o ? { d: day, ...o } : { d: day });
        return true;
    },

    /**
     * Every town's calls for newcomers answered, once all of them have lived
     * the day (Townsfolk.processDay; on entry, Townsfolk.attach): a real
     * household leaves a real town's roster for each — nearer, poorer and more
     * crowded towns the likelier — or, where none of the rostered towns has
     * anyone free to go, the nearest town keeping no roster has its people
     * reckoned and sends one of its households (arrival.seedPerDay towns a day
     * at most). No town can send anyone: a household of the town's own people
     * its roster does not yet name (Townsfolk._nameLocal — only while the
     * roster names fewer than its share of the head count); nobody comes from
     * nowhere. Each town's draws are its own stream (day + town), never the
     * shared one. → how many people came
     */
    answerCalls(world, player = null, views = null) {
        const steps = Townsfolk.answerCallsSteps(world, player, views);
        let r = steps.next();
        while (!r.done) r = steps.next();
        return r.value;
    },

    /** answerCalls as steps, a town's calls a step. → how many people came */
    *answerCallsSteps(world, player = null, views = null) {
        if (!world) return 0;
        const list = views || (typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : []);
        const budget = { seeds: Math.max(0, Math.floor(_num(Townsfolk.config().arrival.seedPerDay, 2))) };
        let n = 0;
        // (those who left other towns for one keeping a roster settle there now, walked or not —
        // never left waiting on the road until the player comes: Townsfolk._queueTo)
        for (const s of list) {
            if (s && _obj(s.folk) && Array.isArray(s.folk.inbox) && s.folk.inbox.length) n += Townsfolk._takeInbox(world, s, s.folk, _num(world.day, 1), player);
        }
        for (const s of list.slice()) {
            if (s && _obj(s.folk) && Array.isArray(s.folk.calls) && s.folk.calls.length) {
                n += Townsfolk._answer(world, s, s.folk, _num(world.day, 1), player, list, budget);
                yield;
            }
        }
        return n;
    },

    _answer(world, settlement, folk, day, player, views, budget = null) {
        const calls = folk.calls || [];
        delete folk.calls;
        if (!Array.isArray(folk.people)) return 0;
        const A = Townsfolk.config().arrival;
        const rng = _rng(world, folk, day, 'arrive');
        const before = folk.people.length;
        const note = (k, a, b, x) => Townsfolk._annal(folk, world, day, { k, a, b, x }, []);
        const bud = budget || { seeds: Math.max(0, Math.floor(_num(A.seedPerDay, 2))) };
        for (const c of calls) {
            // (a match met elsewhere: Townsfolk._outsiderMatch)
            if (c.wed != null) { Townsfolk._fetchSpouse(world, settlement, folk, c, day, rng, player, views, bud); continue; }
            const got = Townsfolk._fetch(world, settlement, folk, c, day, rng, player, views, bud);
            if (got) continue;
            // (no town can send anyone: a household of its own people its roster does not yet name)
            if (A.real !== false) { if (!c.job) Townsfolk._nameLocal(world, settlement, folk, day, rng); continue; }
            // (the old way, arrival.real off: invented wanderers from the road)
            const from = A.wanderersFrom || 'the countryside';
            if (c.job) {
                const Y = Townsfolk.config().daysPerYear;
                const p = Townsfolk._newcomer(folk, day, rng, { age: 24 + Math.floor(rng() * 16), from, role: c.role || 'villager' });
                p.job = { id: c.job, rank: 'master', since: day - Y * (3 + Math.floor(rng() * 8)) };
                if (folk.vacant) delete folk.vacant[c.job];
                note('arrived', p.id, null, from);
            } else Townsfolk._wanderers(folk, day, rng, from, note);
        }
        if (folk.people.length !== before) delete folk._index;
        return folk.people.length - before;
    },

    /**
     * A real household for one call: the source town picked by weight (near,
     * poor, crowded; never one itself short of people), a household there that
     * may go (Migration._mayGo — for a tradesman's call, one whose grown member
     * keeps that trade) moved off its roster onto this one. None of the rostered
     * towns can spare one: the nearest towns keeping no roster (_seedable) have
     * their people reckoned, at most arrival.seedTowns a call and `budget.seeds`
     * in all, and one of theirs comes. → the people, or null
     */
    _fetch(world, settlement, folk, call, day, rng, player, views, budget = null) {
        const A = Townsfolk.config().arrival;
        const near = Math.max(1, _num(A.nearHexes, 8));
        const cands = [];
        // (people go from fuller towns to emptier: never from one as short of people as this one)
        const here = Townsfolk.residents(folk).length / Math.max(1, _num(folk.target, 1));
        const fuller = call.job ? _num(A.minSourceFill, 0.6) : Math.max(_num(A.minSourceFill, 0.6), here + _num(A.fillerBy, 0.1));
        for (const v of Townsfolk._sources(world, settlement, folk, views)) {
            const ff = v.folk;
            const res = Townsfolk.residents(ff).length;
            const tgt = Math.max(1, _num(ff.target, res));
            if (res < _num(A.minSource, 6) || res < tgt * fuller) continue;
            const dist = Number.isFinite(v.q) && Number.isFinite(folk.q)
                ? Hex.wrappingOffsetDistance(folk.q, folk.r, v.q, v.r, world.width || 1e9) : near * 3;
            const wealth = SettlementWealth.score(v);
            const w = (1 / (1 + dist / near)) * Math.min(3, res / tgt) * (1.5 - wealth);
            if (w > 0) cands.push({ v, w });
        }
        while (cands.length) {
            const tot = cands.reduce((t, c) => t + c.w, 0);
            let roll = rng() * tot;
            let i = 0;
            for (; i < cands.length - 1; i++) { roll -= cands[i].w; if (roll <= 0) break; }
            const { v } = cands.splice(i, 1)[0];
            const placed = Townsfolk._takeFrom(world, settlement, folk, v, call, day, rng, player);
            if (placed) return placed;
        }
        // None of the rostered towns can spare anyone: the nearest towns keeping no roster are reckoned
        if (A.real === false || !budget) return null;
        let tries = Math.max(0, Math.floor(_num(A.seedTowns, 2)));
        for (const v of Townsfolk._seedable(world, settlement, folk, views)) {
            if (tries <= 0 || !(budget.seeds > 0)) break;
            tries--;
            budget.seeds--;
            let ff = null;
            try { ff = Townsfolk.seed(v, world, { q: v.q, r: v.r }); } catch (e) { ff = null; }
            if (!ff || !Array.isArray(ff.people)) continue;
            const placed = Townsfolk._takeFrom(world, settlement, folk, v, call, day, rng, player);
            if (placed) return placed;
        }
        return null;
    },

    /** One household of town `v`'s roster that may go, moved onto `folk`'s (a tradesman's call: one keeping the trade). → the people placed, or null */
    _takeFrom(world, settlement, folk, v, call, day, rng, player) {
        const A = Townsfolk.config().arrival;
        const adult = p => Townsfolk.age(p, day) >= 17;
        const ff = v.folk;
        let hs = Migration.households(ff, day).filter(g => g.length <= _num(A.maxHousehold, 6)
            && !g.some(p => p.camp || p.lotHome || p.away) && Migration._mayGo(g, day, player));
        if (call.job) hs = hs.filter(g => g.some(p => adult(p) && p.job && p.job.id === call.job && p.job.employer !== 'player'));
        if (!hs.length) return null;
        const g = hs[Math.floor(rng() * hs.length)];
        const fromRef = Townsfolk._ref(v, ff);
        const to = { ...Townsfolk._ref(settlement, folk), folk };
        const why = call.job ? 'wages' : (Townsfolk.residents(ff).length > _num(ff.target, 0) * 1.2 ? 'crowding' : 'better');
        const moved = Migration._leave(world, ff, g, fromRef, to, why, 'season', day);
        delete ff._index;
        const n0 = folk.people.length;
        Migration._place(world, to, [moved], fromRef, day, player);
        const placed = folk.people.slice(n0);
        if (call.job) {
            // (the one who keeps the trade takes it up here, at their rank)
            const i0 = g.findIndex(p => adult(p) && p.job && p.job.id === call.job);
            const p = placed[i0];
            if (p) p.job = { id: call.job, rank: g[i0].job.rank || 'master', since: _num(g[i0].job.since, day) };
            if (folk.vacant) delete folk.vacant[call.job];
        }
        return placed;
    },

    /** One who leaves for a town with no roster takes their coin there (its purse); else home's. */
    _purseTo(world, folk, p, toV) {
        const e = toV && toV.economy;
        if (typeof p.purse === 'number' && p.purse > 0 && e && Number.isFinite(e.gold) && !toV.inKind) {
            e.gold = Math.round((e.gold + p.purse) * 100) / 100;
            p.purse = 0;
            return;
        }
        Townsfolk.leavePurse(folk, p, world, _num(world && world.day, 1), { toTown: true });
    },

    /**
     * The roster of a village founded by named settlers (settlement.settlers,
     * set by world/villageFounding.js found): the households who went, moved
     * off their old town's roster into this one. → the folk
     */
    _settlersRoster(settlement, world, opts, day) {
        const st = settlement.settlers;
        const q = _num(opts.q, settlement.q);
        const r = _num(opts.r, settlement.r);
        const folk = Townsfolk._create(settlement, world, [], { q, r, target: 0 }, day);
        folk.seeded = day;
        delete settlement.settlers;
        const t = st && st.q != null && typeof world.getTile === 'function' ? world.getTile(st.q, st.r) : null;
        const ff = t && t.settlement && _obj(t.settlement.folk) && Array.isArray(t.settlement.folk.people) ? t.settlement.folk : null;
        if (!ff || !Array.isArray(st.ids)) return folk;
        const g = st.ids.map(id => Townsfolk.get(ff, id))
            .filter(p => p && p.died == null && p.away && p.away.settling != null && (!st.key || p.away.settling === st.key));
        if (!g.length) return folk;
        for (const p of g) p.away = null;
        const from = Townsfolk._ref(t.settlement, ff);
        const to = { ...Townsfolk._ref(settlement, folk), folk };
        const moved = Migration._leave(world, ff, g, from, to, 'founded a village', 'founding', day);
        delete ff._index;
        Migration._place(world, to, [moved], from, day, null);
        return folk;
    },

    _season(world, settlement, folk, day, news, player) {
        const C = Townsfolk.config();
        const rng = _rng(world, folk, day);
        const ctx = Townsfolk._context(world, settlement, folk, day, player);
        const H = C.hardship;
        const note = (k, a, b, x) => Townsfolk._annal(folk, world, day, { k, a, b, x }, news);

        // Deaths
        for (const p of Townsfolk.residents(folk)) {
            const age = Townsfolk.age(p, day);
            let rate = (C.mortality.find(m => age < m.under) || { rate: 0.4 }).rate;
            // (with sickness on, its share of the dying — fevers, the flux, the plague — is systems/illness.js's)
            rate *= Illness.baseShare(age);
            if (ctx.dearth && (age < 5 || age >= 60)) rate *= H.dearth;
            if (ctx.plague && !Illness.handlesPlague()) rate *= H.plague;
            if (ctx.winter && age >= 60) rate *= 1 + (H.winterOld - 1) * 4;   // the whole year's extra falls in winter
            let cause = null;
            if (rng() < _seasonal(rate)) cause = Illness.baseCause(age, ctx, rng) || Townsfolk._cause(age, ctx, rng);
            else if (ctx.enemy && p.role === 'guard' && rng() < H.warSoldierDeath) {
                cause = (_pick(C.causes.war, rng) || 'the war').replace('{enemy}', ctx.enemy);
            }
            if (cause) {
                Townsfolk._die(folk, p, day, cause, world);
                note('died', p.id, null, cause);
            }
        }

        // Growing up and growing old
        for (const p of Townsfolk.residents(folk)) {
            const age = Townsfolk.age(p, day);
            if (p.role === 'child' && age >= C.comeOfAge) {
                p.role = Townsfolk._chooseRole(folk, p, rng);
                // (an apprentice grows into the trade's role: systems/townJobs.js)
                p.role = TownJobs.comingOfAgeRole(folk, p) || p.role;
                Townsfolk._log(p, day, 'grown', null, p.role);
                note('grown', p.id, null, p.role);
            } else if (age >= C.retireAge && C.retiringRoles.includes(p.role)) {
                p.retired = p.role;
                p.role = 'villager';
                Townsfolk._log(p, day, 'retired', null, p.retired);
            }
        }

        // Weddings
        const M = C.marriage;
        const single = p => {
            const sp = Townsfolk.get(folk, p.spouse);
            return !sp || sp.died != null;
        };
        const eligible = p => {
            const a = Townsfolk.age(p, day);
            return a >= M.minAge && a <= M.maxAge && single(p) && p.role !== 'priest';
        };
        const pool = Townsfolk.residents(folk).filter(eligible);
        // With courtship (systems/romance.js) the town's own matches are made
        // there, step by step; a season brings only the match met elsewhere
        if (Romance.config().enabled) {
            for (const a of pool) {
                if (!eligible(a) || Romance.courtOf(folk, a.id) || rng() >= _seasonal(M.outsiderChance * _num(Romance.config().outsiderShare, 0.6))) continue;
                // (the town they met in: the same draw as ever)
                const toV = _pick(ctx.townViews, rng);
                // (whom they could love: systems/romance.js leaning)
                const lean = Romance.leaning(world, folk, a);
                const same = lean === 'same' || (lean === 'both' && rng() < 0.5);
                Townsfolk._outsiderMatch(world, settlement, folk, a, same ? a.gender : (a.gender === 'male' ? 'female' : 'male'), toV, day, note, player, eligible);
            }
        }
        for (const a of Romance.config().enabled ? [] : pool) {
            if (!eligible(a) || rng() >= _seasonal(M.chance)) continue;
            const kin = new Set([...a.parents, ...a.kids, ...Townsfolk.siblings(folk, a).map(s => s.id)]);
            const ageA = Townsfolk.age(a, day);
            const match = pool.find(b => b !== a && b.gender !== a.gender && eligible(b) && !kin.has(b.id) &&
                Math.abs(Townsfolk.age(b, day) - ageA) <= 12);
            if (match) {
                Townsfolk._wed(folk, a, match, day);
                note('wed', a.id, match.id);
            } else if (rng() < M.outsiderChance / Math.max(0.01, M.chance)) {
                Townsfolk._outsiderMatch(world, settlement, folk, a, a.gender === 'male' ? 'female' : 'male', _pick(ctx.townViews, rng), day, note, player, eligible);
            }
        }

        // Births
        const B = C.birth;
        // (with family life on, births come of real pregnancies: systems/townFamily.js)
        for (const mother of TownFamily.config().enabled ? [] : Townsfolk.residents(folk)) {
            if (mother.gender !== 'female') continue;
            const age = Townsfolk.age(mother, day);
            if (age < B.motherMin || age > B.motherMax) continue;
            const father = Townsfolk.get(folk, mother.spouse);
            if (!Townsfolk.isHere(father) || father.gender === mother.gender) continue;
            if (mother.wedDay != null && day - mother.wedDay < C.daysPerYear * 0.75) continue;
            const living = mother.kids.map(id => Townsfolk.get(folk, id)).filter(k => k && k.died == null).length;
            if (living >= B.maxChildren) continue;
            // A year at least between little ones
            const last = mother.kids.map(id => Townsfolk.get(folk, id)).filter(Boolean).reduce((m, k) => Math.max(m, k.born), -Infinity);
            if (day - last < C.daysPerYear * 1.25) continue;
            if (rng() >= _seasonal(B.chance * (1 - living * 0.12))) continue;
            const child = Townsfolk._born(folk, mother, father, day, rng);
            note('born', child.id, mother.id);
            if (rng() < B.childbedDeath) {
                Townsfolk._die(folk, mother, day, _pick(C.causes.childbed, rng) || 'childbed', world);
                note('died', mother.id, null, mother.cause);
            }
        }

        // Leaving for elsewhere
        const D = C.departure;
        const crowded = folk.target && Townsfolk.residents(folk).length > folk.target * 1.4;
        for (const p of Townsfolk.residents(folk)) {
            const age = Townsfolk.age(p, day);
            if (age < D.minAge || age > D.maxAge || !single(p) || p.role === 'noble') continue;
            if (rng() >= _seasonal(crowded ? D.crowdedChance : D.chance)) continue;
            const toV = _pick(ctx.townViews, rng);
            const to = (toV && toV.name) || 'the wider world';
            // (word of it in the parents' lives: the living ones)
            for (const pid of p.parents) { const par = Townsfolk.get(folk, pid); if (par && par.died == null) Townsfolk._log(par, day, 'kidLeft', p.id, to); }
            note('left', p.id, null, to);
            // A town with a roster of its own: they go there for real, purse and all — off this
            // roster now, onto theirs once every town has lived the day or it is walked (Townsfolk._takeInbox:
            // placing them inside the seasons would make that town's story hang on the order towns are reckoned)
            if (toV && Townsfolk._queueTo(world, settlement, folk, [p], toV, 'left', day)) continue;
            // Elsewhere: they sell up and take the coin with them — spent in the town they go to
            if (toV) Townsfolk._purseTo(world, folk, p, toV);
            else Townsfolk.leavePurse(folk, p, world, day, { toTown: true });
            p.away = { d: day, to };
            Townsfolk._log(p, day, 'left', null, to);
        }

        // New arrivals keep a shrinking town alive
        const A = C.arrival;
        if (folk.target && Townsfolk.residents(folk).length < folk.target * A.belowShare && rng() < _seasonal(A.chance)) {
            const from = _pick(ctx.towns, rng) || 'a distant town';
            // A real household of another town comes — sent for once every town has lived this
            // day (Townsfolk.answerCalls), so this town's own story never hangs on whether that
            // town was caught up first; one keeping no roster has its people reckoned to send them.
            // No town near enough to send any: a household of its own people its roster does not yet name
            // (Townsfolk._nameLocal — this town's roster only, so its story is the same lived daily or at
            // once). arrival.real off: invented wanderers, the old way
            if (A.real !== false) {
                if (Townsfolk._anySource(world, settlement, folk, ctx.townViews)) Townsfolk._callFor(folk, day);
                else Townsfolk._nameLocal(world, settlement, folk, day, rng);
            } else Townsfolk._wanderers(folk, day, rng, from, note);
        }

        // A feuding rival House's men come asking after the player's House
        if (ctx.rivalHouse && ctx.feud >= 30 && player && player.house && rng() < 0.25) {
            note('rivalMen', null, null, `${ctx.rivalHouse}|${player.house.name}`);
        }

        // A season of work: each grown resident's practised skills (diving, swimming, …) grow by their trade
        const coastal = PracticeSkills.coastalAt(world, folk.q, folk.r);
        const mountain = PracticeSkills.mountainAt(world, folk.q, folk.r);
        // (who courts whom, once for the roster: Romance.courtIndex)
        const courts = Romance.courtIndex(folk);
        for (const p of Townsfolk.residents(folk)) {
            const who = Townsfolk.skillWho(folk, p, day, coastal, mountain);
            PracticeSkills.seedNpc(p, who);
            // (the lovestruck work a little harder, the heartbroken less: systems/romance.js)
            PracticeSkills.growNpc(p, who, Math.round(C.tickDays * Romance.workFactor(folk, p, day, courts)));
        }

        // A season of work: apprentices, masters, the empty trades filled, wages and board (systems/townJobs.js)
        TownJobs.season(world, settlement, folk, day, news, player);

        Townsfolk._prune(folk, day, player, world);
    },

    /**
     * A match met elsewhere (the seasons' outsider weddings) for `a`, who loves
     * those of `gender`: with another town about (`toV`, the town they met in),
     * a call is filed (folk.calls { wed, g, from }) and answered once every
     * town has lived the day (Townsfolk._fetchSpouse: one of that town's — else
     * another's — real unwed people comes to wed them, off their roster onto
     * this one), so this town's story never hangs on another's. No other town:
     * one of their own town's unwed, the nearest in age. Nobody is made up.
     * → true if wed or sent for
     */
    _outsiderMatch(world, settlement, folk, a, gender, toV, day, note, player = null, eligible = null) {
        if (toV && Townsfolk.config().arrival.real !== false) {
            if (!Array.isArray(folk.calls)) folk.calls = [];
            // (a match is sent for at most once at a time; a few more than the newcomers' calls in all)
            const cap = Math.max(1, _num(Townsfolk.config().arrival.maxCalls, 4)) + 2;
            if (folk.calls.length >= cap || folk.calls.some(c => c.wed === a.id)) return false;
            folk.calls.push({ d: day, wed: a.id, g: gender, from: toV.name || null });
            return true;
        }
        const b = Townsfolk._ownMatch(world, folk, a, gender, day, eligible);
        if (!b) return false;
        Townsfolk._wed(folk, a, b, day);
        note('wed', a.id, b.id);
        return true;
    },

    /** Unwed, of age to wed, free to (no priest, none courting another, none away or in a camp). */
    _free(world, folk, p, day) {
        const M = Townsfolk.config().marriage;
        if (!p || !Townsfolk.isHere(p) || p.role === 'priest' || p.role === 'noble' || p.camp) return false;
        const x = Townsfolk.age(p, day);
        if (x < M.minAge || x > M.maxAge) return false;
        const sp = Townsfolk.get(folk, p.spouse);
        if (sp && sp.died == null) return false;
        return !Romance.courtOf(folk, p.id);
    },

    /** Would `b` love one of `a`'s sex (systems/romance.js leaning)? */
    _lovesSex(world, folk, b, gender) {
        if (!Romance.config().enabled) return b.gender !== gender;
        const l = Romance.leaning(world, folk, b);
        return l === 'both' || (l === 'same' ? b.gender === gender : b.gender !== gender);
    },

    /** The best match for `a` among their own town's unwed of `gender` (no kin; the nearest in age, within 12 years). */
    _ownMatch(world, folk, a, gender, day, eligible = null) {
        const kin = new Set([...(a.parents || []), ...(a.kids || []), ...Townsfolk.siblings(folk, a).map(x => x.id)]);
        const ageA = Townsfolk.age(a, day);
        let best = null, bd = Infinity;
        for (const b of Townsfolk.residents(folk)) {
            if (b === a || b.gender !== gender || kin.has(b.id) || (eligible && !eligible(b)) || !Townsfolk._free(world, folk, b, day)) continue;
            if (!Townsfolk._lovesSex(world, folk, b, a.gender)) continue;
            const d = Math.abs(Townsfolk.age(b, day) - ageA);
            if (d <= 12 && d < bd) { best = b; bd = d; }
        }
        return best;
    },

    /**
     * Answer a wedding call (Townsfolk._outsiderMatch): one of the unwed of the
     * town they met in — else of the other towns keeping a roster, nearest
     * first, else of the nearest town keeping none (its people reckoned, within
     * the day's `budget`) — of the sex they love and who would love them, the
     * nearest in age, comes with their little children (Migration._leave /
     * _place) and the two are wed. None anywhere: one of their own town's.
     * `a` since wed, gone or courting: nothing. → the people placed (or [the match]) or null
     */
    _fetchSpouse(world, settlement, folk, call, day, rng, player, views, budget = null) {
        const a = Townsfolk.get(folk, call.wed);
        if (!a || !Townsfolk._free(world, folk, a, day)) return null;
        const C = Townsfolk.config();
        const ageA = Townsfolk.age(a, day);
        const home = settlement && settlement.name;
        const tryTown = (v) => {
            const ff = v.folk;
            let best = null, bd = Infinity;
            for (const p of Townsfolk.residents(ff)) {
                if (p.gender !== call.g || !Townsfolk._free(world, ff, p, day) || !Townsfolk._lovesSex(world, ff, p, a.gender)) continue;
                // (no kin of theirs who moved there, nor the one they came here from)
                if (p.from && p.from.town === home && (p.from.id === a.id || (a.parents || []).includes(p.from.id) || (a.kids || []).includes(p.from.id))) continue;
                if (a.from && a.from.town === v.name && a.from.id === p.id) continue;
                const d = Math.abs(Townsfolk.age(p, day) - ageA);
                if (d > 12 || d >= bd) continue;
                const young = (p.kids || []).map(id => Townsfolk.get(ff, id)).filter(k => k && Townsfolk.isHere(k) && Townsfolk.age(k, day) < C.comeOfAge);
                if (young.some(k => k.camp || k.away) || !Migration._mayGo([p, ...young], day, player)) continue;
                best = { p, young };
                bd = d;
            }
            if (!best) return null;
            const fromRef = Townsfolk._ref(v, ff);
            const to = { ...Townsfolk._ref(settlement, folk), folk };
            const moved = Migration._leave(world, ff, [best.p, ...best.young], fromRef, to, 'wed', 'season', day);
            delete ff._index;
            const n0 = folk.people.length;
            Migration._place(world, to, [moved], fromRef, day, player);
            const placed = folk.people.slice(n0);
            const b = placed.find(x => x.from && x.from.id === best.p.id) || placed[0];
            if (!b) return null;
            Townsfolk._wed(folk, a, b, day);
            Townsfolk._annal(folk, world, day, { k: 'wed', a: a.id, b: b.id, x: v.name }, []);
            return placed;
        };
        const far = (v) => (Number.isFinite(v.q) && Number.isFinite(folk.q) ? Hex.wrappingOffsetDistance(folk.q, folk.r, v.q, v.r, world.width || 1e9) : 1e9);
        const srcs = Townsfolk._sources(world, settlement, folk, views)
            .map(v => ({ v, k: (v.name === call.from ? -1e9 : 0) + far(v) })).sort((x, y) => x.k - y.k || String(x.v.name).localeCompare(String(y.v.name))).map(x => x.v);
        for (const v of srcs) { const got = tryTown(v); if (got) return got; }
        if (budget) {
            let tries = Math.max(0, Math.floor(_num(C.arrival.seedTowns, 2)));
            for (const v of Townsfolk._seedable(world, settlement, folk, views)) {
                if (tries <= 0 || !(budget.seeds > 0)) break;
                tries--;
                budget.seeds--;
                let ff = null;
                try { ff = Townsfolk.seed(v, world, { q: v.q, r: v.r }); } catch (e) { ff = null; }
                if (!ff || !Array.isArray(ff.people)) continue;
                const got = tryTown(v);
                if (got) return got;
            }
        }
        // (none free anywhere else: one of their own town's)
        const b = Townsfolk._ownMatch(world, folk, a, call.g, day);
        if (!b) return null;
        Townsfolk._wed(folk, a, b, day);
        Townsfolk._annal(folk, world, day, { k: 'wed', a: a.id, b: b.id }, []);
        return [b];
    },

    /** Who a person is, for their practised skills (systems/practiceSkills.js) */
    skillWho(folk, p, day, coastal, mountain = false) {
        return { key: `${folk.q},${folk.r}#${p.id}`, role: p.role, age: Townsfolk.age(p, day), coastal: !!coastal, mountain: !!mountain };
    },

    /**
     * Any walking NPC's practised skills → a holder for systems/practiceSkills.js.
     * A townsperson's are their person's (kept, grown each season); anyone
     * else (a traveller, a ship's hand) is seeded from who they are, kept on
     * the NPC unsaved. at: the world hex they are met on (for a coastal town).
     */
    npcSkills(npc, world, at = null) {
        if (!npc) return null;
        if (npc._person && npc._folk) return Townsfolk.skillsOf(npc._folk, npc._person, world);
        const stale = npc._skills && npc._skills.practiceSkills && npc._skills.practiceSkills._seed !== PracticeSkills._seedSig();
        if (!npc._skills || stale) {
            const holder = npc._skills || {};
            const role = npc._skillRole || (npc.deckRole ? 'sailor' : (npc.type || 'villager'));
            const coastal = !!npc.deckRole || (at ? PracticeSkills.coastalAt(world, at.q, at.r) : false);
            const mountain = at ? PracticeSkills.mountainAt(world, at.q, at.r) : false;
            PracticeSkills.seedNpc(holder, { key: npc.uid || npc.id || npc.fullName || npc.name || '', role, age: _num(npc.age, 30), coastal, mountain });
            if (!npc._skills) Object.defineProperty(npc, '_skills', { value: holder, configurable: true, enumerable: false, writable: true });
        }
        return npc._skills;
    },

    /** A person's practised skills, seeded from who they are on first asking → the holder (p) */
    skillsOf(folk, p, world) {
        if (!p) return null;
        if (!p.practiceSkills || p.practiceSkills._seed !== PracticeSkills._seedSig()) {
            // First asking, or seeded before some skills existed: fill them in
            const day = _num(world && world.day, 1);
            PracticeSkills.seedNpc(p, Townsfolk.skillWho(folk, p, day, PracticeSkills.coastalAt(world, folk.q, folk.r), PracticeSkills.mountainAt(world, folk.q, folk.r)));
        }
        return p;
    },

    // ── Life events ──────────────────────────────────────

    _log(p, d, k, o = null, x = null) {
        if (!p) return;
        const entry = { d, k };
        if (o != null) entry.o = o;
        if (x != null) entry.x = x;
        p.log.push(entry);
        const cap = Townsfolk.config().maxLog;
        if (p.log.length > cap) p.log.splice(0, p.log.length - cap);
    },

    _annal(folk, world, day, entry, news) {
        entry.d = day;
        folk.annals.push(entry);
        const cap = Townsfolk.config().maxAnnals;
        if (folk.annals.length > cap) folk.annals.splice(0, folk.annals.length - cap);
        // Word reaches the player of the people they know
        const known = [entry.a, entry.b].map(id => Townsfolk.get(folk, id)).filter(p => p && p.mem && p.mem.timesSpoken > 0);
        if (!known.length) return;
        const close = known.some(p => p.mem.timesSpoken >= 2 || _num(p.mem.disposition, 50) >= 65);
        if (entry.k === 'died' || (close && entry.k !== 'grown')) {
            news.push({ kind: entry.k, folk, entry, text: Townsfolk.annalText(folk, entry, world) });
        }
    },

    _die(folk, p, day, cause, world = null) {
        // (the purse is left to the heir here, else the town: a dead man's coin is not lost —
        // without the world to hand it waits for the estate, systems/townFamily.js)
        if (world) Townsfolk.leavePurse(folk, p, world, day);
        p.died = day;
        p.cause = cause;
        // (to be buried: systems/townWorship.js keeps the town's unburied dead)
        if (Array.isArray(folk._deadQ)) folk._deadQ.push(p);
        Townsfolk._log(p, day, 'died', null, cause);
        const sp = Townsfolk.get(folk, p.spouse);
        if (sp && sp.died == null && sp.spouse === p.id) Townsfolk._log(sp, day, 'widowed', p.id, cause);
        for (const id of p.kids) {
            const k = Townsfolk.get(folk, id);
            if (k && k.died == null) Townsfolk._log(k, day, 'parentDied', p.id, cause);
        }
        for (const id of p.parents) {
            const par = Townsfolk.get(folk, id);
            if (par && par.died == null) Townsfolk._log(par, day, 'childDied', p.id, cause);
        }
    },

    _wed(folk, a, b, day, quiet = false) {
        a.spouse = b.id;
        b.spouse = a.id;
        a.wedDay = day;
        b.wedDay = day;
        // (a spouse may take up the other's faith: systems/faithFollowers.js)
        FaithFollowers.marry(a, b, day);
        const bride = a.gender === 'female' ? a : b;
        const groom = bride === a ? b : a;
        // (two brides or two grooms keep their own names)
        // (nor does a bride whose wedded name another living townswoman already bears)
        if (a.gender !== b.gender && bride.last !== groom.last
            && !folk.people.some(p => p !== bride && p.died == null && p.first === bride.first && p.last === groom.last)) {
            bride.maiden = bride.maiden || bride.last; bride.last = groom.last;
        }
        if (!quiet) {
            Townsfolk._log(a, day, 'wed', b.id);
            Townsfolk._log(b, day, 'wed', a.id);
        }
    },

    _born(folk, mother, father, day, rng, quiet = false) {
        const C = Townsfolk.config();
        const gender = rng() < 0.5 ? 'male' : 'female';
        // Never a living brother's or sister's name (either parent's children), nor a
        // parent's, nor a name someone living here already answers to in full
        const taken = new Set([...mother.kids, ...father.kids].map(id => Townsfolk.get(folk, id)).filter(k => k && k.died == null).map(k => k.first));
        taken.add(mother.first);
        taken.add(father.first);
        const live = Townsfolk.liveNames(folk);
        const free = n => !taken.has(n) && !live.has(`${n} ${father.last}`);
        let first = null;
        let namedFor = null;
        if (rng() < C.birth.namedForKin) {
            // Named for a grandparent who has died — the old name back in the house
            const elders = [...mother.parents, ...father.parents].map(id => Townsfolk.get(folk, id))
                .filter(e => e && e.gender === gender && e.died != null && free(e.first));
            const e = _pick(elders, rng);
            if (e) { first = e.first; namedFor = e.id; }
        }
        if (!first) {
            const pool = Townsfolk._firstNames(folk, gender);
            first = (pool.length ? Names.pickFree(pool, rng(), n => !free(n)) : null) || 'Ash';
        }
        const child = {
            id: folk.n++, first, last: father.last, gender, born: day, died: null, cause: null,
            role: 'child', traits: Townsfolk._traits(rng), spouse: null,
            parents: [mother.id, father.id], kids: [], away: null, log: [],
        };
        if (namedFor != null) child.namedFor = namedFor;
        // (the faithful's children are the faithful's: systems/faithFollowers.js)
        FaithFollowers.inherit(child, mother, father);
        folk.people.push(child);
        mother.kids.push(child.id);
        father.kids.push(child.id);
        if (!quiet) {
            Townsfolk._log(mother, day, 'birth', child.id);
            Townsfolk._log(father, day, 'birth', child.id);
        }
        return child;
    },

    _newcomer(folk, day, rng, o = {}) {
        const C = Townsfolk.config();
        const gender = o.gender || (rng() < 0.5 ? 'male' : 'female');
        // (the first name's draw comes first, as it always has; it is fitted to the family name after)
        const rFirst = Townsfolk._firstNames(folk, gender).length ? rng() : null;
        const last = o.last || _pick(Townsfolk._lastNames(folk), rng) || 'Stone';
        const p = {
            id: folk.n++,
            first: (rFirst != null ? Townsfolk.freshFirst(folk, gender, last, rFirst) : null) || 'Ash',
            last,
            gender,
            born: day - _num(o.age, 25) * C.daysPerYear - Math.floor(rng() * C.daysPerYear),
            died: null, cause: null,
            role: o.role || _weighted(C.roleWeights, rng),
            traits: Townsfolk._traits(rng),
            spouse: null, parents: [], kids: [], away: null,
            log: [{ d: day, k: 'arrived', x: o.from || 'elsewhere' }],
        };
        folk.people.push(p);
        return p;
    },

    /**
     * `n` people come to live in the town from elsewhere (men of a band or a
     * crew whose own town is not known or is gone). Unless `opts.counted`, they
     * join its head count; where it keeps a roster, its share of them are
     * named newcomers on it (one in so many, as the roster stands for the town).
     * opts { day, from, gender, counted }. → the named newcomers
     */
    welcome(world, settlement, n, opts = {}) {
        const k = Math.max(0, Math.floor(_num(n)));
        if (!settlement || !k) return [];
        if (!opts.counted) settlement.population = Math.round(_num(settlement.population) + k);
        const folk = _obj(settlement.folk) && Array.isArray(settlement.folk.people) ? settlement.folk : null;
        if (!folk) return [];
        const day = _num(opts.day, _num(world && world.day, 1));
        const res = Townsfolk.residents(folk).length;
        const pop = Math.max(1, _num(settlement.population));
        const debt = _num(folk.walkDebt) + k * Math.max(1, res) / pop;
        const take = Math.min(k, Math.floor(debt));
        folk.walkDebt = Math.round(Math.max(0, Math.min(3, debt - take)) * 100) / 100;
        const out = [];
        if (!(take > 0)) return out;
        const rng = _rng(world, folk, day, `walkin${k}`);
        for (let i = 0; i < take; i++) {
            out.push(Townsfolk._newcomer(folk, day, rng, {
                gender: opts.gender || null, age: 18 + Math.floor(rng() * 28), from: opts.from || 'the road',
            }));
        }
        delete folk._index;
        return out;
    },

    _traits(rng) {
        const pool = ['kind', 'stern', 'jovial', 'quiet', 'bold', 'cautious', 'witty', 'generous', 'stubborn', 'curious'];
        const out = [];
        const n = 1 + Math.floor(rng() * 2);
        for (let i = 0; i < n; i++) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
        return out;
    },

    _cause(age, ctx, rng) {
        const C = Townsfolk.config().causes;
        if (ctx.plague && rng() < 0.6) return _pick(C.plague, rng);
        if (ctx.dearth && (age < 5 || age >= 60) && rng() < 0.5) return _pick(C.dearth, rng);
        if (ctx.winter && age >= 60 && rng() < 0.5) return _pick(C.winter, rng);
        if (age < 5) return _pick(C.infant, rng);
        if (age >= 62 && rng() < 0.75) return _pick(C.old, rng);
        return _pick(C.common, rng);
    },

    _chooseRole(folk, p, rng) {
        const C = Townsfolk.config();
        const parents = p.parents.map(id => Townsfolk.get(folk, id)).filter(Boolean);
        const roles = parents.map(par => par.retired || par.role);
        if (roles.includes('noble')) return 'noble';
        const trade = roles.find(r => C.inheritableRoles.includes(r));
        if (trade && rng() < C.inheritRoleChance) return trade;
        return _weighted(C.roleWeights, rng);
    },

    /**
     * Forget the long-gone whom the player never met and no one living names,
     * and keep only a short record of the rest. The dead go after
     * pruneDeadAfterYears, as does anyone gone for good (goneForGood: moved
     * away, left for the wider world, eloped — not those away with the player
     * or missing), unless
     * something still asks after them: a living resident's spouse, parents,
     * grandparents, children, ward, namesake or a line of their life (the
     * family tree, "my late father"), the town's annals, a grave the player
     * leases (systems/graveyards.js), the player (spoken with, a relationship
     * NPC, wed into the House) or anything in the player's state that names
     * them by "q,r#id" or {q, r, pid} — hearsay, bonds, blood debts
     * (systems/wanted.js), grudges, quests, captives (playerRefs). Without a
     * player to ask (the interregnum) only the old pruneAfterYears holds.
     * A dead person (and one gone for good the player's state doesn't name)
     * a compact.afterYears gone is compacted: their skills, health, work and
     * the like let go (compact.drop).
     * (Only those still here, or away with the player, name their kin: the
     * gone-for-good naming each other kept whole emigrant families for ever.)
     */
    _prune(folk, day, player = null, world = null) {
        const C = Townsfolk.config();
        const Y = C.daysPerYear;
        const horizon = day - C.pruneAfterYears * Y;
        const deadHorizon = player ? day - _num(C.pruneDeadAfterYears, C.pruneAfterYears) * Y : horizon;
        const named = new Set();
        const nameKin = (id) => { if (id != null) named.add(id); };
        for (const p of folk.people) {
            if (p.died != null || Townsfolk.goneForGood(p)) continue;
            nameKin(p.spouse);
            for (const id of p.parents) {
                named.add(id);
                // (the grandparents, for the family line: systems/townFamily.js lineage)
                const par = Townsfolk.get(folk, id);
                if (par && Array.isArray(par.parents)) for (const g of par.parents) named.add(g);
            }
            for (const id of p.kids) named.add(id);
            nameKin(p.namedFor);
            nameKin(p.ward);
            // (the late first spouse, the one who took them in: their life's lines name them)
            if (Array.isArray(p.log)) for (const e of p.log) nameKin(e && e.o);
        }
        for (const e of folk.annals || []) { nameKin(e.a); nameKin(e.b); }
        // A grave the player leases asks after its kin when the lease runs out (systems/graveyards.js _leaseDay)
        if (world) {
            const tile = typeof world.getTile === 'function' ? world.getTile(folk.q, folk.r) : null;
            const s = tile && tile.settlement;
            if (s && s.folk === folk) {
                for (const gr of GraveBook.grounds(s)) {
                    if (gr.owner !== 'player' || !gr.plots || typeof gr.plots !== 'object') continue;
                    for (const g of Object.values(gr.plots)) if (g && g.pid != null && g.lapsed == null && !g.kin) named.add(g.pid);
                }
            }
        }
        const refs = player ? Townsfolk.playerRefs(player, day).uids : null;
        const at = `${folk.q},${folk.r}#`;
        const keep = folk.people.filter(p => {
            const gone = p.died != null ? p.died : (p.away ? p.away.d : null);
            // (one gone for good — a moved household's forwarding record, the departed — goes as the dead do, once nothing asks after them)
            if (gone == null || gone > (p.died != null || Townsfolk.goneForGood(p) ? deadHorizon : horizon)) return true;
            // Those in the player's life (systems/relationships/folk.js) are never forgotten
            return named.has(p.id) || (p.mem && p.mem.timesSpoken > 0) || p.rnpc || p.wedHouse || (refs && refs.has(at + p.id));
        });
        if (keep.length !== folk.people.length) {
            // (a purse still on someone forgotten — an estate never settled, a traveller's — is
            // counted coin, systems/coinCensus.js: it goes to their heir or the town first)
            if (world) {
                const kept = new Set(keep);
                for (const p of folk.people) {
                    if (kept.has(p) || !(typeof p.purse === 'number' && p.purse > 0)) continue;
                    if (!p.away) Townsfolk.leavePurse(folk, p, world, day);
                    if (p.purse > 0) {
                        const t = typeof world.getTile === 'function' && Number.isFinite(folk.q) ? world.getTile(folk.q, folk.r) : null;
                        const s = t && t.settlement;
                        if (s && !s.inKind && s.economy && Number.isFinite(s.economy.gold)) s.economy.gold = Math.round((s.economy.gold + p.purse) * 100) / 100;
                        else MoneySupply.leak(world, -p.purse, 'townsfolk');
                        p.purse = 0;
                    }
                }
            }
            folk.people = keep;
            delete folk._index;
        }
        Townsfolk._compact(folk, day, refs);
    },

    /**
     * Gone from the town for good: moved away (systems/migration.js), left for
     * the wider world, eloped, exiled — not away with the player (party, wed
     * into the House, at court) nor missing (a task may yet find them). A
     * captive or one sold off is in the player's state (playerRefs) and kept whole.
     */
    goneForGood(p) {
        return !!p && p.died == null && !!p.away && !p.away.withPlayer && !p.away.missing;
    },

    /** Let go the heavy, living-only parts of the long dead (and of those gone for good the player's state doesn't name). */
    _compact(folk, day, refs = null) {
        const K = Townsfolk.config().compact;
        if (!_obj(K) || !Array.isArray(K.drop) || !K.drop.length) return;
        const before = day - _num(K.afterYears, 1) * Townsfolk.config().daysPerYear;
        const at = `${folk.q},${folk.r}#`;
        for (const p of folk.people) {
            if (p.cmp) continue;
            const dead = p.died != null && p.died <= before;
            // (a moved household's forwarding record always; another gone for good once the player's state is
            // there to ask — not in an interregnum — and doesn't name them: a captive, one sold to the galleys)
            const moved = !dead && Townsfolk.goneForGood(p) && _num(p.away.d, day) <= before
                && ((p.away.mig && p.away.nid != null) || (refs != null && !refs.has(at + p.id)));
            if (!dead && !moved) continue;
            for (const k of K.drop) if (p[k] !== undefined) delete p[k];
            // (a life the player knew is told in their journal: systems/townsfolk.js acquaintances)
            if (!(p.mem && p.mem.timesSpoken > 0)) p.log = [];
            p.cmp = 1;
        }
    },

    /**
     * Every folk "q,r#id" and relationship NPC id ("rnpc_N") the player's state
     * names, by value, by key or as {q, r, pid} — hearsay, bonds, blood debts,
     * grudges, quests, captives, courts and chronicles. The relationship NPCs
     * named only by the relationships themselves (player.relationships,
     * player._relationshipNpcs) or by bonds long ended (bonds.past) are not
     * counted among `rnpcs`. Worked out once a day per player.
     * → { uids: Set, rnpcs: Set }
     */
    playerRefs(player, day) {
        if (_refs.player === player && _refs.day === day && _refs.out) return _refs.out;
        const out = { uids: new Set(), rnpcs: new Set() };
        const UID = /^-?\d+,-?\d+#\d+$/;
        const RN = /^rnpc_\d+$/;
        const seen = new Set();
        let budget = 600000;
        const note = (v, quiet) => {
            if (typeof v !== 'string' || v.length > 24) return;
            if (UID.test(v)) out.uids.add(v);
            else if (!quiet && RN.test(v)) out.rnpcs.add(v);
        };
        const walk = (n, quiet, depth) => {
            if (n == null || typeof n !== 'object' || depth > 18 || budget-- <= 0 || seen.has(n)) return;
            seen.add(n);
            if (Array.isArray(n)) {
                for (const c of n) { if (typeof c === 'string') note(c, quiet); else walk(c, quiet, depth + 1); }
                return;
            }
            // (never into the world itself, should anything of the player's hold it)
            if (depth > 0 && (n instanceof Map || n instanceof Set || typeof n.getTile === 'function' || (n.tiles && n.kingdoms))) return;
            if (Number.isFinite(n.q) && Number.isFinite(n.r) && Number.isFinite(n.pid)) out.uids.add(`${n.q},${n.r}#${n.pid}`);
            for (const k of Object.keys(n)) {
                note(k, quiet);
                const v = n[k];
                const q = quiet || (depth === 0 && (k === 'relationships' || k === '_relationshipNpcs')) || k === 'past';
                if (typeof v === 'string') note(v, q);
                else walk(v, q, depth + 1);
            }
        };
        walk(player, false, 0);
        _refs.player = player;
        _refs.day = day;
        _refs.out = out;
        return out;
    },

    // ── On the inner map ─────────────────────────────────

    /** Make an inner-map NPC this person: name, age, family, memory. */
    dress(npc, p, folk, world) {
        const day = _num(world && world.day, 1);
        npc.name = p.first;
        npc.lastName = p.last;
        npc.fullName = Townsfolk.name(p);
        npc.age = Townsfolk.age(p, day);
        npc.gender = p.gender;
        npc.type = p.role;
        npc.personalityTraits = (p.traits || []).slice();
        npc.roleTitle = Townsfolk.roleTitle(p);
        // Their occupation (systems/townJobs.js): the inner map puts them to it
        npc.job = p.job ? p.job.id : null;
        if (p.job && !p.retired) npc.roleTitle = TownJobs.title(p) || npc.roleTitle;
        npc.uid = `${folk.q},${folk.r}#${p.id}`;
        // (gaunt with hunger: seasons short of their board with no dole to make it up — systems/townJobs.js payday)
        npc.gaunt = !!p.starve;
        npc.familyGroupId = null;
        npc.spouseId = null;
        npc.parentIds = [];
        npc.childIds = [];
        npc.siblingIds = [];
        Object.defineProperty(npc, '_person', { value: p, configurable: true, enumerable: false, writable: true });
        Object.defineProperty(npc, '_folk', { value: folk, configurable: true, enumerable: false, writable: true });
        // The dialog memory lives on the person, so it outlasts the visit
        Object.defineProperty(npc, '_dialogMemory', {
            configurable: true,
            enumerable: false,
            get() { return p.mem; },
            set(v) { p.mem = v; },
        });
        if (p.mem) p.mem.questOffered = false;
        return npc;
    },

    /** Point the NPCs' family ids at each other (only those on the map). */
    linkFamilies(npcs) {
        const byPerson = new Map();
        for (const n of npcs) if (n._person) byPerson.set(n._person.id, n);
        for (const n of npcs) {
            const p = n._person;
            if (!p) continue;
            const sp = byPerson.get(p.spouse);
            if (sp && sp._person.spouse === p.id) n.spouseId = sp.id;
            n.parentIds = p.parents.map(id => byPerson.get(id)).filter(Boolean).map(o => o.id);
            n.childIds = p.kids.map(id => byPerson.get(id)).filter(Boolean).map(o => o.id);
            n.siblingIds = Townsfolk.siblings(n._folk, p).map(s => byPerson.get(s.id)).filter(Boolean).map(o => o.id);
            // One household under one roof (systems/townFamily.js)
            n._hh = p.hh != null ? p.hh : null;
        }
    },

    // ── Brawls (ui/innerMapCombat.js, systems/duels.js) ──

    /**
     * The coin a person carries, rolled once on this town's own hash stream
     * (range [lo, hi] by trade, from data/duels.json) and kept on the person.
     */
    purse(folk, p, world, range = [2, 12]) {
        if (!folk || !p) return 0;
        if (typeof p.purse !== 'number') {
            const rng = _rng(world, folk, p.born || 0, `purse${p.id}`);
            const lo = _num(range[0]);
            const hi = Math.max(lo, _num(range[1], lo));
            p.purse = lo + Math.floor(rng() * (hi - lo + 1));
            // (the coin in it is the town's: rolling a purse moves it out of the town's common
            // purse, so a purse first looked at — a theft, a beating — is not coin from nothing)
            const t = world && typeof world.getTile === 'function' && Number.isFinite(folk.q) ? world.getTile(folk.q, folk.r) : null;
            const s = t && t.settlement;
            if (s && s.economy && Number.isFinite(s.economy.gold)) {
                const got = Math.min(p.purse, Math.max(0, s.economy.gold));
                s.economy.gold = Math.round((s.economy.gold - got) * 100) / 100;
                p.purse = got;
            } else if (s && (s.dawnBorn || s.freshPurse || s.economy)) {
                // (a town born with no coin of its own, or a record with no coin in it: an empty purse, not coin from nothing)
                p.purse = 0;
            }
        }
        return p.purse;
    },

    /**
     * A person leaving the roster (dead, or gone from town) leaves their coin
     * behind: to their heir here (systems/townFamily.js heirOf: a spouse, a
     * grown child, a sibling), else — or with `opts.toTown` (one who leaves for
     * elsewhere sells up and spends it on the road out) — into the town's
     * purse, so it stays counted (systems/coinCensus.js counts only those
     * here). Only a rolled purse holds coin. → the coin moved
     */
    leavePurse(folk, p, world, day, opts = {}) {
        if (!folk || !p || p.away || typeof p.purse !== 'number' || !(p.purse > 0)) return 0;
        const coin = p.purse;
        const heir = opts.toTown ? null : TownFamily.heirOf(folk, p, _num(day, 1));
        if (heir && heir !== p && Townsfolk.isHere(heir)) {
            Townsfolk.purse(folk, heir, world);
            heir.purse = Math.round((heir.purse + coin) * 100) / 100;
            p.purse = 0;
            return coin;
        }
        const t = world && typeof world.getTile === 'function' && Number.isFinite(folk.q) ? world.getTile(folk.q, folk.r) : null;
        const s = t && t.settlement;
        if (!s || s.inKind || !s.economy || !Number.isFinite(s.economy.gold)) return 0;
        s.economy.gold = Math.round((s.economy.gold + coin) * 100) / 100;
        p.purse = 0;
        return coin;
    },

    /** Take the person's purse (a robbery or a beating): returns the coin. */
    takePurse(folk, p, world, range) {
        const coin = Townsfolk.purse(folk, p, world, range);
        p.purse = 0;
        return coin;
    },

    /** Record a beating: { hp, max } on day `day`, healed a share of max a day. */
    injure(p, day, hp, max) {
        if (!p) return;
        p.hurt = { hp: Math.max(0, Math.round(hp)), max: Math.max(1, Math.round(max)), d: _num(day) };
    },

    /** The person's hit points today ({ hp, max }), or null when whole. */
    injury(p, day, healPerDay = 0.12) {
        const h = p && p.hurt;
        if (!h) return null;
        const hp = Math.min(h.max, h.hp + Math.max(0, _num(day) - h.d) * h.max * healPerDay);
        if (hp >= h.max) { delete p.hurt; return null; }
        return { hp: Math.round(hp), max: h.max };
    },

    /** The person was killed (by the player's hand): they die on the roster. */
    slay(folk, p, day, cause = 'a brawl', world = null) {
        if (!folk || !p || p.died != null) return;
        delete p.hurt;
        Townsfolk._die(folk, p, day, cause, world);
    },

    // ── What others do in town (systems/schemes.js) ─────

    /** Write an entry into the town's annals (so townNews and the journal tell it). Returns the news for the player. */
    record(folk, world, day, entry) {
        if (!folk || !Array.isArray(folk.annals) || !entry) return [];
        const news = [];
        Townsfolk._annal(folk, world, _num(day, 1), { ...entry }, news);
        return news;
    },

    /** Add a line to a person's own life (reunions and the journal tell it). */
    note(p, day, k, o = null, x = null) {
        Townsfolk._log(p, _num(day, 1), k, o, x);
    },

    /** Drive a person out of town (exile): they are gone from the roster's living here. */
    exile(folk, p, day, to = 'exile', world = null) {
        if (!folk || !p || p.died != null) return;
        if (world) Townsfolk.leavePurse(folk, p, world, day, { toTown: true });
        p.away = { d: _num(day, 1), to };
        Townsfolk._log(p, _num(day, 1), 'exiled', null, to);
    },

    // ── In conversation ──────────────────────────────────

    /** The player has spoken with this person today. */
    noteSeen(npc, day) {
        const p = npc && npc._person;
        if (!p) return;
        p.seen = { d: day, age: Townsfolk.age(p, day), role: p.role };
    },

    /**
     * What someone says on seeing the player again after a long while: how
     * they have grown, and what has happened to them since.
     */
    reunionLine(npc, world) {
        const p = npc && npc._person;
        const folk = npc && npc._folk;
        if (!p || !folk || !p.seen) return null;
        const C = Townsfolk.config();
        const day = _num(world && world.day, 1);
        const gap = day - p.seen.d;
        if (gap < C.reunionAfterDays) return null;
        const parts = [];
        const nowAge = Townsfolk.age(p, day);
        if (p.seen.role === 'child' && p.role !== 'child') {
            parts.push(`Do you remember me? I was only a child of ${p.seen.age} when you were last here. I'm ${_article(Townsfolk.roleTitle(p))} now — ${nowAge} years old!`);
        } else if (p.role === 'child' && nowAge - p.seen.age >= 1) {
            parts.push(`You came before! I was only ${p.seen.age} then. I'm ${nowAge} now.`);
        }
        const rank = { ...Romance.reunionRanks(), ...Illness.reunionRanks(), takenIn: 5, tookIn: 4, inherited: 3, expecting: 3, stillborn: 4, widowed: 6, childDied: 5, rescued: 5, spared: 5, wed: 4, informant: 4, birth: 3, wronged: 3, raided: 3, robbed: 3, parentDied: 2, favour: 2, pickpocketed: 1, retired: 1, job: 2 };
        const since = p.log.filter(e => e.d > p.seen.d && rank[e.k]).sort((a, b) => rank[b.k] - rank[a.k] || b.d - a.d);
        for (const e of since.slice(0, 2)) {
            const t = Townsfolk.lifeText(folk, p, e, world);
            if (t) parts.push(t);
        }
        if (!parts.length && gap >= C.daysPerYear * 2) {
            parts.push(`It's been ${Math.floor(gap / C.daysPerYear)} years since you last came through!`);
        }
        return parts.length ? parts.join(' ') : null;
    },

    /** A first-person line about one entry of a person's life. */
    lifeText(folk, p, e, world) {
        const o = Townsfolk.get(folk, e.o);
        const when = Townsfolk.when(e.d, world);
        switch (e.k) {
            case 'wed': return o ? `I wed ${Townsfolk.name(o)} ${when}.` : null;
            case 'birth': return o ? `We had a little ${o.gender === 'female' ? 'girl' : 'boy'} ${when} — ${o.first}${o.died != null ? ', though we lost the poor thing' : ''}.` : null;
            case 'widowed': return o ? `My ${Townsfolk.kinWord(o, 'spouse')} ${o.first} died ${when} — ${e.x}. I miss ${o.gender === 'female' ? 'her' : 'him'} every day.` : null;
            case 'childDied': return o ? `We lost our ${Townsfolk.kinWord(o, 'child')} ${o.first} ${when}. ${e.x ? `It was ${e.x}.` : ''}`.trim() : null;
            case 'parentDied': return o ? `My ${Townsfolk.kinWord(o, 'parent')} ${o.first} passed ${when}.` : null;
            case 'retired': return `I've given up the work of ${_article(Townsfolk.title(e.x, p.gender))} — my bones are too old for it now.`;
            case 'kidLeft': return o ? `Our ${o.first} went off to ${e.x} ${when}.` : null;
            case 'arrived': return `I came here from ${e.x} ${when}.`;
            // The player's tasks (systems/npcTasks.js)
            case 'rescued': return `I was lost ${when}, and you brought me home.`;
            case 'favour': return `You did me a good turn ${when}. I haven't forgotten it.`;
            case 'wronged': return `You wronged me ${when}. I haven't forgotten that either.`;
            // Rival Houses' plots (systems/schemes.js)
            case 'spared': return `You let me go ${when}, when you could have had me hanged for ${e.x || 'what I did'}. I'll not forget it.`;
            case 'informant': return `I've kept my ears open for you since ${when}, as we agreed. ${e.x || 'They'} still don't suspect me.`;
            case 'raided': return `${e.x || 'Raiders'} came ${when} and the fighting reached our door. We've not slept easy since.`;
            // Thieves (systems/npcTheft.js): o = the thief, if anyone saw who; x = what was taken
            case 'robbed': return `Our house was broken into ${when}${e.x && e.x !== 'little' ? ` — they took ${e.x}` : ''}.${o ? ` It was ${Townsfolk.name(o)}. I'll not forgive it.` : ' We never found out who.'}`;
            case 'pickpocketed': return o ? `${Townsfolk.name(o)} had a hand in my purse ${when}${e.x === 'caught' ? ', and the watch took them for it' : ''}. I keep my eye on them now.` : null;
            // Fights (systems/brawls.js): x = won | lost | parted | words
            case 'brawl': {
                const who = o ? Townsfolk.name(o) : 'someone';
                if (e.x === 'won') return `I came to blows with ${who} ${when}, and I gave better than I got.`;
                if (e.x === 'lost') return `${who} gave me a beating ${when}. I've not forgotten it.`;
                if (e.x === 'words') return `${who} and I had hard words ${when}.`;
                return `${who} and I came to blows ${when}, till we were pulled apart.`;
            }
            case 'jailed': return `I spent some days in the cells ${when}${e.x ? ` for ${e.x}` : ''}.`;
            // The lash, the pillory, the iron, the mines and the oar (systems/penalLabour.js): x = what was done
            case 'penal': return e.x ? `${e.x} ${when}.` : null;
            // Matters of the heart (systems/romance.js)
            // Their work (systems/townJobs.js)
            case 'job': return TownJobs.lifeText(folk, p, e, world);
            // Bargains, barter and caravans (systems/townTrade.js)
            case 'cheated': case 'fined': case 'bartered': case 'dealt': return TownTrade.lifeText(folk, p, e, world);
            default: return (Illness.isLog(e.k) ? Illness.lifeText(folk, p, e, world) : null) || Romance.lifeText(folk, p, e, world) || TownFamily.lifeText(folk, p, e, world);
        }
    },

    /** How the speaker names someone: "I", "my mother Ada", or "Ada Stoneheart". */
    _call(folk, p, speaker) {
        if (!speaker) return Townsfolk.name(p);
        if (p.id === speaker.id) return 'I';
        let rel = null;
        if (speaker.spouse === p.id) rel = 'spouse';
        else if (speaker.parents.includes(p.id)) rel = 'parent';
        else if (speaker.kids.includes(p.id)) rel = 'child';
        else if (p.parents.some(id => speaker.parents.includes(id))) rel = 'sibling';
        return rel ? `my ${Townsfolk.kinWord(p, rel)} ${p.first}` : Townsfolk.name(p);
    },

    /**
     * A line about one of the town's annals — in the third person, or as the
     * speaker (a townsperson) would put it.
     */
    annalText(folk, entry, world, speaker = null) {
        const a = Townsfolk.get(folk, entry.a);
        const b = Townsfolk.get(folk, entry.b);
        const when = Townsfolk.when(entry.d, world);
        if (entry.k === 'rivalMen') {
            const [rival, house] = String(entry.x || '').split('|');
            return `Men in the colours of ${rival || 'a great House'} came through ${when}, asking questions about ${house || 'your House'}.`;
        }
        // The dead robbed (systems/scavengers.js, systems/graveyards.js): x = "name|robber" — the robber if anyone saw
        if (entry.k === 'graveRobbed') {
            const [name, by] = String(entry.x || '').split('|');
            const kin = !!(a && speaker && a.id !== speaker.id && [a.spouse, ...(a.kids || []), ...(a.parents || [])].includes(speaker.id));
            const whose = kin ? `My own ${a.gender === 'female' ? 'kinswoman' : 'kinsman'} ${a.first}'s grave was` : `The grave of ${name || 'one of ours'} was`;
            return `${whose} found dug open ${when}, its goods gone. The priest preached hellfire on whoever did it${by ? `, and folk say it was ${by}` : ''}.`;
        }
        // A body looted in the street: x = "victim|looter|caught"
        if (entry.k === 'looted') {
            const [victim, by, caught] = String(entry.x || '').split('|');
            return `${_cap2(by || 'Someone')} was seen going through ${victim || 'a body'}'s things in the street ${when}${caught === '1' ? ', and the watch took them for it' : ''}.`;
        }
        // Burglaries and cutpurses (systems/npcTheft.js): x = the told line, {when} filled in
        if (entry.k === 'npcTheft') return _cap2(String(entry.x || '').replace('{when}', when)) || null;
        // The town's history: fires, sacks, statues, cairns (systems/townMemory.js): x = the told line, {when} filled in
        if (entry.k === 'townMemory') return _cap2(String(entry.x || '').replace('{when}', when)) || null;
        // Fights between townsfolk (systems/brawls.js): x = the told line, {when} filled in
        if (entry.k === 'brawl') return _cap2(String(entry.x || '').replace('{when}', when)) || null;
        // Blood feuds between families (systems/bloodFeuds.js): x = the told line, {when} filled in
        if (entry.k === 'bloodFeud') return _cap2(String(entry.x || '').replace(' {when}', ` ${when}`).replace('{when}', when)) || null;
        // Apprenticed, made master, a trade taken up (systems/townJobs.js)
        if (entry.k === 'job') return TownJobs.annalText(folk, entry, world, speaker);
        // Burials and a service shouted down (systems/townWorship.js)
        if (entry.k === 'worship') return TownWorship.annalText(folk, entry, world);
        // Short weight fined, a pedlar come through (systems/townTrade.js)
        if (TownTrade.isAnnal(entry.k)) return TownTrade.annalText(folk, entry, world);
        // Betrothals, jiltings, elopements, scandals (systems/romance.js)
        if (Romance.isRomanceAnnal(entry.k)) return Romance.annalText(folk, entry, world, speaker);
        // Sickness come and gone (systems/illness.js)
        if (Illness.isAnnal(entry.k)) return Illness.annalText(folk, entry, world, speaker);
        // Inheritance, orphans taken in (systems/townFamily.js)
        if (TownFamily.isFamilyAnnal(entry.k)) return TownFamily.annalText(folk, entry, world, speaker);
        if (!a) return null;
        const A = Townsfolk._call(folk, a, speaker);
        const self = speaker && a.id === speaker.id;
        let t;
        switch (entry.k) {
            case 'died': t = `${A} died ${when}, aged ${Townsfolk.age(a, entry.d)} — ${entry.x}.`; break;
            case 'wedHouse': t = self ? `I wed into ${entry.x} ${when}.` : `${A} wed into ${entry.x} ${when}. Imagine that.`; break;
            case 'wed': {
                if (!b) return null;
                const called = Townsfolk._call(folk, b, speaker);
                const B = called === Townsfolk.name(b) ? `${b.first} ${b.maiden || b.last}` : called;
                const from = entry.x ? ` (${b.gender === 'female' ? 'she' : 'he'} came from ${entry.x})` : '';
                if (self) t = `I wed ${B} ${when}${from}.`;
                else if (called === 'I') t = `I wed ${A} ${when}.`;
                else t = `${A === Townsfolk.name(a) ? `${a.first} ${a.maiden || a.last}` : A} and ${B} were wed ${when}${from}.`;
                break;
            }
            case 'born': {
                if (!b) return null;
                const M = Townsfolk._call(folk, b, speaker);
                const kid = a.gender === 'female' ? 'daughter' : 'son';
                t = M === 'I' ? `I had a ${kid}, ${a.first}, ${when}.`
                    : `${M} had a ${kid}, ${a.first}, ${when}${a.namedFor != null ? ' — named for a grandparent' : ''}.`;
                if (self) t = `I was born ${when}.`;
                break;
            }
            case 'left': t = self ? `I left for ${entry.x} ${when}.` : `${A} left for ${entry.x} ${when}.`; break;            case 'arrived': t = self ? `I came here from ${entry.x} ${when}.` : `${A} came here from ${entry.x} ${when}.`; break;
            case 'grown': t = self ? `I'm grown now — ${_article(Townsfolk.title(entry.x, a.gender))}.` : `${A} is grown now — ${_article(Townsfolk.title(entry.x, a.gender))}.`; break;
            // Rival Houses' plots (systems/schemes.js): x = "rival|deed"
            case 'plot': {
                const [rival, deed] = String(entry.x || '').split('|');
                t = self ? `I did a shameful thing ${when}: ${deed || 'I took'} for ${rival || 'a great House'}.`
                    : `They say ${A}, ${_article(Townsfolk.roleTitle(a))}, ${deed || 'took the coin of'} for ${rival || 'a great House'} ${when}.`;
                break;
            }
            case 'plotFoiled': {
                const [rival] = String(entry.x || '').split('|');
                t = self ? `I was caught out ${when}, doing ${rival || 'a great House'}'s dirty work.` : `${A} was caught ${when} doing ${rival || 'a great House'}'s dirty work.`;
                break;
            }
            case 'exiled': t = self ? `I was driven out ${when}.` : `${A} was named a traitor and driven out of town ${when}${entry.x ? ` — ${entry.x}` : ''}.`; break;
            // Violence in the street (systems/streetCrime.js): x = who did it, if anyone saw
            case 'beaten': t = self ? `I was beaten in the street ${when}${entry.x ? ` by ${entry.x}` : ''}.` : `${A} was beaten in the street ${when}${entry.x ? ` — by ${entry.x}, they say` : ', and no one saw who did it'}.`; break;
            default: return null;
        }
        return t.charAt(0).toUpperCase() + t.slice(1);
    },

    /**
     * The town's news since the player's previous visit (or the latest, on a
     * first), the people the player knows first.
     */
    townNews(folk, world, limit = 4, speaker = null) {
        if (!folk || !folk.annals || !folk.annals.length) return [];
        const since = folk.prevVisit != null ? folk.prevVisit : -Infinity;
        // The speaker's own news is told in the reunion; here, everyone else's
        const own = e => speaker && (e.a === speaker.id || (e.b === speaker.id && e.k !== 'died'));
        let entries = folk.annals.filter(e => e.d > since && !own(e));
        if (!entries.length) return [];
        const weight = { plot: 6, exiled: 5, died: 5, graveRobbed: 5, looted: 3, npcTheft: 3, beaten: 4, plotFoiled: 4, born: 4, wed: 3, rivalMen: 2, left: 2, arrived: 1, grown: 1, affair: 5, eloped: 5, jilted: 4, forbidden: 3, betrothed: 3, rivalWon: 3, job: 2, worship: 3, inherited: 3, tookIn: 4, ...Illness.newsWeights() };
        const knows = e => [e.a, e.b].some(id => { const p = Townsfolk.get(folk, id); return p && p.mem && p.mem.timesSpoken > 0; });
        entries = entries.slice().sort((x, y) => (knows(y) - knows(x)) || (weight[y.k] - weight[x.k]) || (y.d - x.d));
        return entries.slice(0, limit).sort((x, y) => x.d - y.d).map(e => Townsfolk.annalText(folk, e, world, speaker)).filter(Boolean);
    },

    // ── The player's journal ────────────────────────────

    /** A third-person line about one entry of a person's life. */
    biographyLine(folk, p, e, world) {
        const o = Townsfolk.get(folk, e.o);
        const when = Townsfolk.when(e.d, world);
        switch (e.k) {
            case 'wed': return o ? `Married ${Townsfolk.name(o)} ${when}.` : null;
            case 'birth': return o ? `A ${o.gender === 'female' ? 'daughter' : 'son'}, ${o.first}, born ${when}.` : null;
            case 'widowed': return o ? `Widowed ${when}: ${o.first} died — ${e.x}.` : null;
            case 'childDied': return o ? `Lost ${p.gender === 'female' ? 'her' : 'his'} ${Townsfolk.kinWord(o, 'child')} ${o.first} ${when}.` : null;
            case 'parentDied': return o ? `${p.gender === 'female' ? 'Her' : 'His'} ${Townsfolk.kinWord(o, 'parent')} ${o.first} died ${when}.` : null;
            case 'retired': return `Gave up the work of ${_article(Townsfolk.title(e.x, p.gender))} ${when}.`;
            case 'kidLeft': return o ? `${o.first} left home for ${e.x} ${when}.` : null;
            case 'grown': return `Came of age ${when} and became ${_article(Townsfolk.title(e.x, p.gender))}.`;
            case 'left': return `Left for ${e.x} ${when}.`;
            case 'arrived': return `Came here from ${e.x} ${when}.`;
            case 'died': return `Died ${when}, aged ${Townsfolk.age(p, e.d)} — ${e.x}.`;
            case 'leftWithPlayer': return `Took to the road with ${e.x} ${when}.`;
            case 'wedPlayer': return `Married ${e.x} ${when}.`;
            case 'wedHouse': return `Married ${e.x} ${when}, and went to live with the House.`;
            case 'cameHome': return `Came home ${when}.`;
            case 'plotted': return `Took ${e.x || 'a rival House'}'s coin to work against you ${when}.`;
            case 'spared': return `You spared them ${when}.`;
            case 'informant': return `Became your informant ${when}.`;
            case 'exiled': return `Driven out of town ${when}.`;
            case 'job': return TownJobs.biographyLine(folk, p, e, world);
            case 'cheated': case 'fined': case 'bartered': case 'dealt': return TownTrade.biographyLine(folk, p, e, world);
            default: return (Illness.isLog(e.k) ? Illness.biographyLine(folk, p, e, world) : null) || Romance.biographyLine(folk, p, e, world) || TownFamily.biographyLine(folk, p, e, world);
        }
    },

    /** Status of a person for the journal: here, away, or dead. */
    status(p, world) {
        const day = _num(world && world.day, 1);
        if (p.died != null) return { kind: 'dead', text: `Died ${Townsfolk.when(p.died, world)}, aged ${Townsfolk.age(p, day)} — ${p.cause}` };
        if (p.away && p.away.withPlayer) return { kind: 'away', text: `Away — ${p.away.to}, since ${Townsfolk.when(p.away.d, world).replace(/^in /, '')}` };
        if (p.away) return { kind: 'away', text: `Moved to ${p.away.to} ${Townsfolk.when(p.away.d, world)}` };
        return { kind: 'here', text: `${Townsfolk.roleTitle(p)}, ${Townsfolk.age(p, day)}${p.preg && !p.preg.aff ? ', with child' : ''}${p.starve ? (p.starve >= 2 ? ', starving' : ', gaunt with hunger') : ''}` };
    },

    /**
     * Everyone the player has spoken with, in every town with a roll:
     * [{ person, folk, town, status, lines, spouse, kids }], the living first.
     */
    acquaintances(world) {
        const views = world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        const out = [];
        for (const s of views) {
            const folk = s && s.folk;
            if (!folk || !Array.isArray(folk.people)) continue;
            for (const p of folk.people) {
                if (!(p.mem && p.mem.timesSpoken > 0)) continue;
                const sp = Townsfolk.get(folk, p.spouse);
                out.push({
                    person: p, folk, town: s.name,
                    status: Townsfolk.status(p, world),
                    spouse: sp ? `${Townsfolk.kinWord(sp, 'spouse')} ${Townsfolk.name(sp)}${sp.died != null ? ' (late)' : ''}` : null,
                    kids: p.kids.map(id => Townsfolk.get(folk, id)).filter(Boolean).map(k => `${k.first}${k.died != null ? ' †' : (k.away ? ' (away)' : ` (${Townsfolk.age(k, _num(world.day, 1))})`)}`),
                    lines: p.log.map(e => Townsfolk.biographyLine(folk, p, e, world)).filter(Boolean),
                    // (the generations: systems/townFamily.js)
                    family: TownFamily.familyLine(folk, p, world),
                });
            }
        }
        const order = { here: 0, away: 1, dead: 2 };
        out.sort((a, b) => (order[a.status.kind] - order[b.status.kind]) || a.town.localeCompare(b.town) || a.person.first.localeCompare(b.person.first));
        return out;
    },

    /** The latest word of the people the player knows, newest first. */
    recentWord(world, limit = 8) {
        const views = world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        const out = [];
        for (const s of views) {
            const folk = s && s.folk;
            if (!folk || !folk.annals) continue;
            for (const e of folk.annals) {
                const known = [e.a, e.b].some(id => { const p = Townsfolk.get(folk, id); return p && p.mem && p.mem.timesSpoken > 0; });
                if (known && e.k !== 'grown') out.push({ d: e.d, kind: e.k, town: s.name, text: Townsfolk.annalText(folk, e, world) });
            }
        }
        return out.filter(x => x.text).sort((a, b) => b.d - a.d).slice(0, limit);
    },

    /** Everything this person can say about their family, living and dead. */
    familyLines(npc, world) {
        const p = npc && npc._person;
        const folk = npc && npc._folk;
        if (!p || !folk) return null;
        const day = _num(world && world.day, 1);
        const lines = [];
        const sp = Townsfolk.get(folk, p.spouse);
        if (sp) {
            const kin = Townsfolk.kinWord(sp, 'spouse');
            if (sp.died != null) lines.push(`My ${kin} ${sp.first} died ${Townsfolk.when(sp.died, world)} — ${sp.cause}.`);
            else lines.push(`My ${kin} ${sp.first} is ${_article(Townsfolk.roleTitle(sp))} here.`);
        }
        // Those they were married to before
        for (const e of p.log.filter(x => x.k === 'widowed' && x.o !== p.spouse)) {
            const late = Townsfolk.get(folk, e.o);
            if (late) lines.push(`My first ${Townsfolk.kinWord(late, 'spouse')}, ${late.first}, died ${Townsfolk.when(e.d, world)} — ${e.x}.`);
        }
        const kids = p.kids.map(id => Townsfolk.get(folk, id)).filter(Boolean);
        const home = kids.filter(Townsfolk.isHere);
        if (home.length) {
            lines.push(home.length === 1
                ? `Our ${Townsfolk.kinWord(home[0], 'child')} ${home[0].first} is ${Townsfolk.age(home[0], day)}.`
                : `We have ${home.length} at home: ${home.map(k => `${k.first} (${Townsfolk.age(k, day)})`).join(', ')}.`);
        }
        for (const k of kids.filter(k => k.away && k.died == null)) {
            lines.push(k.away.withPlayer ? `${k.first} is away — ${k.away.to}. You'd know better than I how they fare.` : `${k.first} went off to ${k.away.to}.`);
        }
        for (const k of kids.filter(k => k.died != null)) lines.push(`We lost ${k.first} ${Townsfolk.when(k.died, world)}.`);
        for (const par of p.parents.map(id => Townsfolk.get(folk, id)).filter(Boolean)) {
            const kin = Townsfolk.kinWord(par, 'parent');
            if (par.died != null) lines.push(`My ${kin} ${par.first} passed ${Townsfolk.when(par.died, world)}.`);
            else if (Townsfolk.isHere(par)) lines.push(`My ${kin} ${par.first} is ${Townsfolk.age(par, day)} and still with us.`);
        }
        const sibs = Townsfolk.siblings(folk, p).filter(Townsfolk.isHere);
        if (sibs.length) lines.push(`My ${sibs.length === 1 ? Townsfolk.kinWord(sibs[0], 'sibling') : 'kin'} ${sibs.map(s => s.first).join(' and ')} ${sibs.length === 1 ? 'lives' : 'live'} here too.`);
        if (p.namedFor != null) {
            const n = Townsfolk.get(folk, p.namedFor);
            if (n) lines.push(`I'm named for my grand${p.gender === 'female' ? 'mother' : 'father'}, ${n.first}.`);
        }
        if (!lines.length) return null;
        // (with child, grandchildren, the orphans they took in: systems/townFamily.js)
        lines.push(...TownFamily.familyTalk(folk, p, world));
        return `We're the ${p.last} family. ` + lines.join(' ');
    },
};
