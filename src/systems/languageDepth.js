// ============================================
// LANGUAGE DEPTH — a tongue is more than a number
// ============================================
//
// systems/languages.js keeps the overall fluency (0-100) of each tongue, the
// interpreters and the town's tutors. This layer sits under it (all tuned in
// data/languageDepth.json):
//
//   KINDS OF WORDS  street, trade, courtly, military, religious. A tongue's
//                   category skill is its fluency times the category's weight
//                   (court and scripture come slowly) plus a practised bonus
//                   earned by speaking in that setting, a lesson with a focus
//                   or a primer. So a trader haggles fluently and is lost at
//                   court until he has been to one.
//   WRITING         a written tongue per language (player.langDepth.script),
//                   apart from speech: books, scripture and letters in a
//                   foreign tongue need it (and the letters to begin with:
//                   systems/literacy.js).
//   KIN TONGUES     a tongue of a family you know already is learned faster;
//                   one tongue drifts into DIALECTS between realms, and you
//                   are a stranger in a realm's speech until you have lived in it.
//   MARKET CANT     the pidgin of the ports and great towns: cheap to pick up,
//                   good for bargains and nothing else.
//   PEOPLE          tutors you hire (they travel with you, paid daily into
//                   their own purse), primers bought of a town's scribe (the
//                   coin into the town), a spouse or companion who teaches you
//                   over days; interpreters have a skill and an honesty (a
//                   dishonest one shades the prices against you).
//   CONSEQUENCES    slips at market, oath and treaty from not having the words;
//                   people warm to one who speaks their tongue; courts respect
//                   a courtly one; milestones win a realm's regard.
//   SPREAD          a conquered town's tongue slowly shifts (settlement.speaks),
//                   a village borrows a little of a big neighbour's.
//   HEIRS           children take their parents' tongues, and a tutor's, from
//                   the cradle (child.languages); the heir keeps them.
//
// State: player.langDepth (saved by systems/saveLoad.js), settlement.tongueMix
// / settlement.speaks (saved with the settlement). Randomness only from
// Utils (slips, a caught interpreter); everything else is a hash. World and
// player are passed in.

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';
import { Cultures } from '../world/cultures.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { Ledger } from './ledger.js';
import { Townsfolk } from './townsfolk.js';
import { TownJobs } from './townJobs.js';
import { FarHire } from './farHire.js';
import { Literacy } from './literacy.js';
import { Relationships } from './relationships.js';
import { Languages } from './languages.js';
import { TownSchool } from './townSchool.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _day = (world) => _num(world && world.day, 0);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const WATER = ['ocean', 'deep_ocean', 'coast', 'lake', 'sea'];

function _hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
const _unit = (str) => (_hash(str) % 1000) / 1000;

/** Coin owed to no one on the books: spent in the nearest town (else lost, booked) */
function _spendNear(world, player, amount, why) {
    if (!(amount > 0) || !world) return;
    if (!Economy.payNearest(world, player.q, player.r, amount)) MoneySupply.leak(world, -amount, why);
}

export const LanguageDepth = {
    cfg() {
        const g = DataLoader._gamedata;
        return (g && _obj(g.languageDepth)) || {};
    },

    categories() {
        return Array.isArray(LanguageDepth.cfg().categories) ? LanguageDepth.cfg().categories : [];
    },

    category(id) {
        return LanguageDepth.categories().find(c => c.id === id) || null;
    },

    lingua() {
        return _obj(LanguageDepth.cfg().lingua) || null;
    },

    /** The trade pidgin's language record (for Cultures.language) */
    linguaRecord(id) {
        const l = LanguageDepth.lingua();
        return l && l.id === id ? l : null;
    },

    // ── State ──────────────────────────────────────────────

    _blank() {
        return { cats: {}, script: {}, books: {}, tutor: null, focus: null, today: { day: -1 }, familiar: {}, milestones: {}, warmed: {}, journal: [], pick: null };
    },

    state(player) {
        if (!player) return LanguageDepth._blank();
        if (!_obj(player.langDepth)) player.langDepth = LanguageDepth._blank();
        const st = player.langDepth;
        for (const [k, v] of Object.entries(LanguageDepth._blank())) if (st[k] == null) st[k] = v;
        return st;
    },

    reset(player) {
        if (player) player.langDepth = null;
    },

    note(player, world, text) {
        const st = LanguageDepth.state(player);
        st.journal.push({ day: _day(world), text });
        const keep = _num((LanguageDepth.cfg().journal || {}).keep, 40);
        if (st.journal.length > keep) st.journal.splice(0, st.journal.length - keep);
    },

    // ── Kinds of words ─────────────────────────────────────

    weight(lang, cat) {
        const L = LanguageDepth.lingua();
        if (L && L.id === lang) return _num((L.weights || {})[cat], 0.5);
        const c = LanguageDepth.category(cat);
        return c ? _num(c.weight, 1) : 1;
    },

    bonus(player, lang, cat) {
        const st = player && _obj(player.langDepth);
        return _num(st && st.cats && st.cats[lang] && st.cats[lang][cat]);
    },

    /**
     * Category skill from a base understanding of `lang` (0-100): the weighted
     * share plus the practised bonus, never more than `bonusReach` above the
     * base itself.
     */
    catValue(player, lang, cat, base) {
        if (!(base > 0)) return 0;
        const P = LanguageDepth.cfg().practice || {};
        const w = LanguageDepth.weight(lang, cat);
        const b = Math.min(LanguageDepth.bonus(player, lang, cat), _num(P.bonusCap, 40));
        // (a tongue mastered is mastered in every kind of words: the weight bites hardest in the middle)
        const share = w + (1 - w) * Math.pow(base / 100, 2);
        return _clamp(Math.min(base * share + b, base + _num(P.bonusReach, 25)), 0, 100);
    },

    /** What the player makes of `lang` in one kind of words: { value, level, via } */
    skill(player, lang, cat) {
        const c = Languages.comprehension(player, lang);
        if (!lang || c.via === 'translator' || c.via == null) return c;
        const value = LanguageDepth.catValue(player, lang, cat, c.value);
        return { value, level: Cultures.level(value), via: c.via };
    },

    /** A little practice in one kind of words (diminishing towards the cap) */
    practice(player, lang, cat, amount) {
        if (!player || !lang || !cat || !(amount > 0)) return 0;
        if (!(_num(player.languages && player.languages[lang]) > 0)) return 0;
        const P = LanguageDepth.cfg().practice || {};
        const cap = _num(P.bonusCap, 40);
        const st = LanguageDepth.state(player);
        if (!_obj(st.cats[lang])) st.cats[lang] = {};
        const from = _num(st.cats[lang][cat]);
        if (from >= cap) return 0;
        const to = Math.min(cap, from + amount * (1 - from / cap));
        st.cats[lang][cat] = _r2(to);
        return to - from;
    },

    /** Which kind of words a person's trade speaks in */
    roleCategory(npc) {
        const P = (LanguageDepth.cfg().practice || {}).roles || {};
        const p = (npc && npc._person) || npc || {};
        const jobs = [p.job && (p.job.id || p.job), p.occupation, p.role, npc && npc.role, npc && npc.occupation, npc && npc.job && (npc.job.id || npc.job)];
        for (const j of jobs) {
            const key = String(j || '').toLowerCase();
            if (!key) continue;
            for (const [cat, list] of Object.entries(P)) if (list.includes(key)) return cat;
        }
        return 'street';
    },

    /** What a level of a kind of words lets you do: { can: [], next: {at, text}|null } */
    canDo(value, cat) {
        const c = LanguageDepth.category(cat);
        const list = (c && c.canDo) || [];
        return {
            can: list.filter(x => value >= x.at).map(x => x.text),
            next: list.find(x => value < x.at) || null,
        };
    },

    // ── Learning: kin head start, focus, dialects ──────────

    /** How much faster `lang` goes for what you already know of its family, and the pidgin's ease */
    gainMult(player, lang) {
        const L = LanguageDepth.lingua();
        const D = LanguageDepth.cfg().learning || {};
        if (L && L.id === lang) return _num(D.pidginCheap, 1.8);
        const fam = Cultures.family(lang);
        if (!fam || !player) return 1;
        let best = 0;
        for (const [other, v] of Object.entries(_obj(player.languages) || {})) {
            if (other !== lang && Cultures.family(other) === fam) best = Math.max(best, _num(v));
        }
        return 1 + (best >= _num(D.kinHeadStartAt, 20) ? _num(D.kinHeadStart, 0.9) * best / 100 : 0);
    },

    kinOf(player, lang) {
        const fam = Cultures.family(lang);
        const out = [];
        if (!fam || !player) return out;
        for (const [other, v] of Object.entries(_obj(player.languages) || {})) {
            if (other !== lang && Cultures.family(other) === fam && _num(v) > 0) out.push({ lang: other, name: Cultures.languageName(other), fluency: Math.round(_num(v)) });
        }
        return out.sort((a, b) => b.fluency - a.fluency);
    },

    setFocus(player, cat) {
        const st = LanguageDepth.state(player);
        st.focus = cat && LanguageDepth.category(cat) ? cat : null;
        return st.focus;
    },

    _kingdomOf(world, target) {
        if (!target || !world) return null;
        if (target.settlement || target.kingdom != null) {
            const k = target.kingdom != null ? target.kingdom : target.settlement.kingdom;
            return k != null ? k : null;
        }
        if (Number.isFinite(target.q) && typeof world.getTile === 'function') {
            const t = world.getTile(target.q, target.r);
            if (t && t.settlement && t.settlement.kingdom != null) return t.settlement.kingdom;
            if (t && t.kingdom != null) return t.kingdom;
        }
        return null;
    },

    /** The dialect of a tongue in a realm: key and a 0.3-1 drift from the standard speech */
    dialect(world, lang, target) {
        const kid = LanguageDepth._kingdomOf(world, target);
        const key = `${lang}:${kid == null ? 'wild' : kid}`;
        const realm = kid != null && world && typeof world.getKingdom === 'function' ? world.getKingdom(kid) : null;
        return { key, drift: 0.3 + 0.7 * _unit(`dialect:${key}`), realm: realm ? realm.name : null };
    },

    /** Fluency points lost to a strange dialect (not for your mother tongue or a nearly perfect command) */
    dialectPenalty(player, world, lang, target) {
        if (!player || !lang || lang === player.nativeLanguage || !world) return 0;
        if (LanguageDepth.lingua() && LanguageDepth.lingua().id === lang) return 0;
        const D = LanguageDepth.cfg().dialect || {};
        const f = _num(player.languages && player.languages[lang]);
        if (f <= 0 || f >= 95) return 0;
        const d = LanguageDepth.dialect(world, lang, target);
        const fam = Math.min(1, _num(LanguageDepth.state(player).familiar[d.key]) / Math.max(1, _num(D.familiarDays, 60)));
        return Math.round(_num(D.driftMax, 14) * d.drift * (1 - fam) * 10) / 10;
    },

    // ── The trade pidgin ───────────────────────────────────

    isPort(world, s) {
        if (!world || !s || typeof world.getTile !== 'function' || !Number.isFinite(s.q)) return false;
        return Hex.neighbors(s.q, s.r).some(n => {
            const t = world.getTile(n.q, n.r);
            return !!(t && t.terrain && WATER.includes(t.terrain.id));
        });
    },

    /** The market's common tongue in a settlement, or null: great towns, and ports of any size */
    hub(world, s) {
        const L = LanguageDepth.lingua();
        if (!L || !s) return null;
        if ((L.hubTypes || []).includes(s.type)) return L.id;
        if ((L.portTypes || []).includes(s.type) && LanguageDepth.isPort(world, s)) return L.id;
        return null;
    },

    /**
     * What the player makes of a market's talk: the local tongue (with the
     * trade words and the dialect), or the pidgin where there is one, or the
     * interpreter → { value, level, via: 'self'|'kin'|'translator'|'cant'|null }.
     */
    tradeComprehension(player, world, settlement) {
        const lang = Languages.settlementLanguage(world, settlement);
        const c = Languages.comprehension(player, lang, { world, settlement });
        let out = c;
        if (lang && c.via !== 'translator' && c.via != null) {
            const v = LanguageDepth.catValue(player, lang, 'trade', c.value);
            out = { value: v, level: Cultures.level(v), via: c.via };
        }
        const hub = LanguageDepth.hub(world, settlement);
        if (hub && lang && out.via !== 'translator') {
            const L = LanguageDepth.lingua();
            const cant = _num(player && player.languages && player.languages[hub]) * _num(L.tradeShare, 0.85);
            if (cant > out.value) out = { value: cant, level: Cultures.level(cant), via: 'cant' };
        }
        return out;
    },

    // ── Talk in the street: what each kind of words comes to ──

    /** The kind of words a line of talk is in: by its action (trade, oath, parley, prayer…), else null */
    topicCategory(action) {
        const W = (LanguageDepth.cfg().talk || {}).topicWords || {};
        const a = String(action || '');
        if (!a) return null;
        for (const [cat, re] of Object.entries(W)) if (new RegExp(re).test(a)) return cat;
        return null;
    },

    /**
     * What the player makes of a stranger's talk where they stand, kind of words
     * by kind of words: the dialect of the realm, the market's pidgin in a port
     * or great town (for bargains and the street), a guard's talk being military,
     * a priest's religious, a lord's courtly.
     * → { lang, name, cat, value, level, via, share, cats: {cat: {value, share, cant}}, dialect, hub, minValue } | null (no tongue here)
     */
    talkTongue(player, world, tile, npc) {
        if (!player || !_obj(player.languages) || !world || !tile) return null;
        const lang = Cultures.languageAt(world, tile.q, tile.r);
        if (!lang) return null;
        const settlement = tile.settlement || (typeof world.getTile === 'function' && (world.getTile(tile.q, tile.r) || {}).settlement) || null;
        const c = Languages.comprehension(player, lang, { world, q: tile.q, r: tile.r });
        const dialect = c.via === 'translator' ? 0 : LanguageDepth.dialectPenalty(player, world, lang, { q: tile.q, r: tile.r });
        const hub = settlement ? LanguageDepth.hub(world, settlement) : null;
        const L = LanguageDepth.lingua();
        const cantF = hub && L ? _num(player.languages[hub]) : 0;
        const share = (v) => _clamp((v - 10) / 70, 0, 1);
        const cats = {};
        let minValue = 100;
        for (const cat of LanguageDepth.categories()) {
            let value = c.via === 'translator' ? c.value : LanguageDepth.catValue(player, lang, cat.id, c.value);
            let cant = false;
            if (cantF > 0 && c.via !== 'translator') {
                const w = cat.id === 'trade' ? _num(L.tradeShare, 0.85) : _num((L.weights || {})[cat.id], 0);
                if (cantF * w > value) { value = cantF * w; cant = true; }
            }
            cats[cat.id] = { value, share: share(value), cant };
            minValue = Math.min(minValue, value);
        }
        const cat = LanguageDepth.roleCategory(npc);
        const head = cats[cat] || cats.street;
        return {
            lang, name: Cultures.languageName(lang), cat, value: head.value, level: Cultures.level(head.value), via: head.cant ? 'cant' : c.via,
            share: head.share, cats, dialect, hub, minValue, base: c.value,
        };
    },

    /** The share of this line of talk the player makes out: by the kind of words it is in (its topic, else the speaker's trade) */
    lineShare(tongue, action) {
        if (!tongue || !tongue.cats) return tongue ? tongue.share : 1;
        const cat = LanguageDepth.topicCategory(action) || tongue.cat;
        const e = tongue.cats[cat] || tongue.cats[tongue.cat];
        return e ? e.share : tongue.share;
    },

    // ── Interpreters ───────────────────────────────────────

    /** An interpreter's skill and honesty from who they are (a hash: the same all week) */
    shapeInterpreter(offer) {
        const I = LanguageDepth.cfg().interpreter || {};
        if (!offer || !_obj(I)) return offer;
        const key = String(offer.folkUid || offer.name);
        const [slo, shi] = Array.isArray(I.skill) ? I.skill : [70, 95];
        const [hlo, hhi] = Array.isArray(I.honesty) ? I.honesty : [15, 95];
        let honesty = hlo + _unit(`${key}:honest`) * (hhi - hlo);
        const role = String(offer.role || '').toLowerCase();
        for (const [r, v] of Object.entries(I.honestRoles || {})) if (role.includes(r)) honesty += _num(v);
        offer.fluency = Math.round(slo + _unit(`${key}:skill`) * (shi - slo));
        offer.honesty = Math.round(_clamp(honesty, 0, 100));
        offer.wage = Math.max(1, Math.round(offer.wage * (1 + (offer.fluency - slo) / 100 * _num(I.wageSkill, 0.5))));
        return offer;
    },

    /** The price shaded against you by a dishonest interpreter today in this town (<= 0): a hash of the day */
    skim(player, world, settlement) {
        const t = player && _obj(player.translator);
        const I = LanguageDepth.cfg().interpreter || {};
        if (!t || t.arrives != null || typeof t.honesty !== 'number') return 0;
        const bad = _num(I.dishonestBelow, 50);
        if (t.honesty >= bad) return 0;
        const dis = 1 - t.honesty / bad;
        if (_unit(`skim:${t.name}:${_day(world)}:${settlement && settlement.name}`) > _num(I.skimChance, 0.8) * dis) return 0;
        return -_num(I.skimMax, 0.09) * dis;
    },

    // ── What not having the words costs ────────────────────

    /**
     * A slip for want of the words: kind 'trade' | 'oath' | 'treaty' | 'insult'.
     * Rolled from Utils; applied at once (coin into the town, regard lost with
     * the realm). → { kind, text, loss?, rep? } or null. ctx: { lang, settlement, kingdom }.
     */
    mishap(player, world, kind, ctx = {}) {
        const M = _obj(((LanguageDepth.cfg().mishaps || {}).kinds || {})[kind]);
        if (!M || !player || !_obj(player.languages)) return null;
        const lang = ctx.lang || (ctx.settlement ? Languages.settlementLanguage(world, ctx.settlement) : ctx.kingdom ? Cultures.languageOfCulture(ctx.kingdom.culture) : null);
        if (!lang || lang === player.nativeLanguage) return null;
        const mul = (LanguageDepth.cfg().mishaps || {}).multiplier || {};
        let c;
        if (kind === 'trade' && ctx.settlement) c = LanguageDepth.tradeComprehension(player, world, ctx.settlement);
        else c = LanguageDepth.skill(player, lang, M.cat);
        if (c.value >= _num(mul.skillFloor, 90)) return null;
        let chance = _num(M.chance, 0.2) * Math.pow(1 - c.value / 100, 1.3);
        if (c.via === 'translator') chance *= _num(mul.interpreter, 0.3);
        if (!(Utils.random() < chance)) return null;
        const text = String(Utils.randPick(M.texts || ['You are misunderstood.']));
        const out = { kind, text };
        if (kind === 'trade') {
            const [lo, hi] = Array.isArray(M.flat) ? M.flat : [2, 9];
            const loss = Math.max(0, Math.min(Math.round(Utils.randInt(lo, hi)), Math.floor(_num(player.gold) * _num(M.purseShare, 0.1))));
            if (loss > 0) {
                player.gold -= loss;
                Ledger.record(player, 'languages', -loss);
                if (!ctx.settlement || !Economy.payTown(ctx.settlement, loss)) _spendNear(world, player, loss, 'mistranslation');
                out.loss = loss;
            }
            out.text = text.replace('{loss}', String(loss));
        } else if (ctx.kingdom) {
            const [lo, hi] = Array.isArray(M.rep) ? M.rep : [1, 3];
            const rep = Math.round(Utils.randInt(lo, hi));
            if (!_obj(player.reputation)) player.reputation = {};
            player.reputation[ctx.kingdom.id] = _num(player.reputation[ctx.kingdom.id]) - rep;
            out.rep = -rep;
        }
        LanguageDepth.note(player, world, `Lost in translation: ${out.text}`);
        return out;
    },

    /** The slip (if any) of an act at a lord's audience, and the court practice it is (key: oath, trade, aid, tribute, office, gold) */
    audienceSlip(player, world, kingdom, key) {
        if (!player || !kingdom) return null;
        const lang = Cultures.languageOfCulture(kingdom.culture);
        if (!lang) return null;
        const kinds = { oath: 'oath', trade: 'treaty', aid: 'treaty', tribute: 'treaty', office: 'treaty', gold: 'insult' };
        const P = LanguageDepth.cfg().practice || {};
        const kind = kinds[key];
        const slip = kind ? LanguageDepth.mishap(player, world, kind, { lang, kingdom }) : null;
        LanguageDepth.practice(player, lang, 'courtly', _num(P.perAudience, 1.5));
        return slip;
    },

    /** The court's regard for how you speak its tongue (added to the lord's opinion of you) */
    courtRespect(player, world, kingdom) {
        if (!player || !kingdom || !_obj(player.languages)) return 0;
        const lang = Cultures.languageOfCulture(kingdom.culture);
        if (!lang || lang === player.nativeLanguage) return 0;
        const c = Languages.comprehension(player, lang);
        if (c.via === 'translator') return 0;
        const v = LanguageDepth.catValue(player, lang, 'courtly', c.value);
        for (const t of (LanguageDepth.cfg().warmth || {}).courtRespect || []) if (v >= t.min) return _num(t.v);
        return 0;
    },

    /**
     * A conversation in a tongue not yours: practice in the kind of words their
     * trade speaks in, and they warm to you a little, once a day (their
     * memory of you: mem.disposition). → the warmth given, or 0.
     */
    warmTalk(player, world, npc, mem, tile) {
        if (!player || !world || !npc || !tile || !_obj(player.languages)) return 0;
        const lang = Cultures.languageAt(world, tile.q, tile.r);
        if (!lang || lang === player.nativeLanguage) return 0;
        const c = Languages.comprehension(player, lang);
        if (c.via === 'translator' || !(c.value > 0)) return 0;
        const P = LanguageDepth.cfg().practice || {};
        const cat = LanguageDepth.roleCategory(npc);
        LanguageDepth.practice(player, lang, cat, _num(P.perTalk, 0.6));
        const v = LanguageDepth.catValue(player, lang, cat, c.value);
        const st = LanguageDepth.state(player);
        const key = String(npc.uid || npc.id || npc.name || '');
        const day = _day(world);
        if (!key || st.warmed[key] === day) return 0;
        const tier = ((LanguageDepth.cfg().warmth || {}).tiers || []).find(t => v >= t.min);
        if (!tier || !mem) return 0;
        st.warmed[key] = day;
        // (a ledger of the day's talks, trimmed when the day turns)
        mem.disposition = _clamp(_num(mem.disposition, 50) + _num(tier.rel), 0, 100);
        return _num(tier.rel);
    },

    // ── Writing ────────────────────────────────────────────

    /** How well the player reads `lang` 0-100 (their mother tongue: whatever their letters allow, handled by systems/literacy.js) */
    script(player, lang) {
        if (!player || !lang) return 100;
        if (lang === player.nativeLanguage) return 100;
        if (!Literacy.canRead(player)) return 0;
        const S = LanguageDepth.cfg().script || {};
        const st = LanguageDepth.state(player);
        let best = _num(st.script[lang]);
        const fam = Cultures.family(lang);
        // (the script of a kindred tongue carries over, and the mother tongue's letters most of all)
        if (fam) for (const [other, v] of Object.entries({ ...st.script, [player.nativeLanguage]: 100 })) if (other !== lang && Cultures.family(other) === fam) best = Math.max(best, _num(v) * _num(S.kinShare, 0.5));
        return Math.min(100, best);
    },

    /** The share of a text in `lang` the player makes out (1 for the mother tongue, or read aloud by an interpreter) */
    readShare(player, lang) {
        if (!player || !lang || !_obj(player.languages) || lang === player.nativeLanguage) return 1;
        if (Languages.translatorIn(player, lang) > 0) return 1;
        const s = LanguageDepth.script(player, lang);
        return s >= 80 ? 1 : _clamp((s - 10) / 70, 0, 1);
    },

    // ── Maps written in a tongue ───────────────────────────

    /** The tongue a map's labels are written in: set where it was drawn (map.lang), else null (your own hand, an old chart) */
    mapLang(world, map) {
        return map && map.lang ? map.lang : null;
    },

    /** The tongue a map drawn at/for this settlement or realm is written in */
    mapLangFor(world, settlement, map = null) {
        if (map && map.kingdomId != null && world && typeof world.getKingdom === 'function') {
            const k = world.getKingdom(map.kingdomId);
            const l = k && Cultures.languageOfCulture(k.culture);
            if (l) return l;
        }
        return settlement ? Languages.settlementLanguage(world, settlement) : null;
    },

    /** The share (0-1) of a map's marks the player can read: the script they hold, a scribe's reading, or the pictures alone */
    mapShare(player, map) {
        const lang = map && map.lang;
        if (!lang || !player || map.scribed || map.createdBy === player.name) return 1;
        const M = _obj(LanguageDepth.cfg().maps) || {};
        return Math.max(_num(M.pictureShare, 0.1), LanguageDepth.readShare(player, lang));
    },

    /** What reading this map comes to here: { lang, name, share, fee, scribe } (fee/scribe only where a townsperson can read it aloud) */
    mapReading(player, world, map) {
        const lang = map && map.lang;
        const share = LanguageDepth.mapShare(player, map);
        const out = { lang: lang || null, name: lang ? Cultures.languageName(lang) : null, share, fee: 0, scribe: null };
        if (!lang || share >= 1) return out;
        const M = _obj(LanguageDepth.cfg().maps) || {};
        const offer = LanguageDepth.tutorOffer(player, world, lang);
        if (!offer) return out;
        out.scribe = { name: offer.name, role: offer.role, town: offer.town, offer };
        out.fee = Math.max(_num(M.scribeMin, 8), Math.round((_num(M.scribeBase, 8) + _num(map.value) * _num(M.scribeValueShare, 0.12)) * (1.15 - 0.3 * offer.skill + (1 - share) * 0.5)));
        return out;
    },

    /** Pay a townsperson who has the tongue to read the map aloud; the whole map is open to you from then on */
    hireScribe(player, world, map) {
        if (!map || !map.lang) return { success: false, reason: 'That map needs no reading.' };
        const rd = LanguageDepth.mapReading(player, world, map);
        if (rd.share >= 1) return { success: false, reason: 'You can read it all already.' };
        if (!rd.scribe) return { success: false, reason: `No one here can read ${rd.name} aloud for you.` };
        if (_num(player.gold) < rd.fee) return { success: false, reason: `${rd.scribe.name} asks ${rd.fee} gold to read it through.` };
        const who = Languages.translatorPerson(world, rd.scribe.offer);
        if (!who) return { success: false, reason: `${rd.scribe.name} is no longer to be found.` };
        Ledger.record(player, 'languages', -rd.fee);
        FarHire.pay(player, who.folk, who.p, rd.fee, world);
        map.scribed = true;
        LanguageDepth.note(player, world, `${rd.scribe.name} of ${rd.scribe.town} reads ${map.name} out to you.`);
        return { success: true, spent: rd.fee, text: `${rd.scribe.name} (${rd.scribe.role}) reads the ${rd.name} on ${map.name} out to you for ${rd.fee} gold; every mark on it is plain now.` };
    },

    /** A little of the script picked up from puzzling over a map you cannot wholly read */
    mapStudied(player, map) {
        if (!map || !map.lang || !player || !Literacy.canRead(player)) return;
        const S = LanguageDepth.cfg().script || {};
        const st = LanguageDepth.state(player);
        st.script[map.lang] = _r2(Math.min(100, _num(st.script[map.lang]) + _num(S.perBook, 2) * 0.15));
    },

    /** A book in a tongue: { blocked: text } or {} (and a little of its script learned) */
    readBook(player, book) {
        if (!player || !book || !book.lang || !_obj(player.languages) || book.lang === player.nativeLanguage) return {};
        if (Languages.translatorIn(player, book.lang) > 0) return {};
        const S = LanguageDepth.cfg().script || {};
        const name = Cultures.languageName(book.lang);
        const script = LanguageDepth.script(player, book.lang);
        if (script < _num(S.readNeed, 40)) {
            return { blocked: `${book.title} is written in ${name}, and you cannot yet read that script (${Math.round(script)}/${_num(S.readNeed, 40)}). A primer, a lesson in letters or an interpreter would open it.` };
        }
        const speech = Languages.comprehension(player, book.lang).value;
        const need = _num((S.bookNeed || {}).religious, 40);
        if (speech < need && /faith|devotion|forgotten|prayer|scripture/i.test(String(book.topic || ''))) {
            return { blocked: `You can sound out the ${name} words of ${book.title}, but not their meaning (${Math.round(speech)}/${need}).` };
        }
        const st = LanguageDepth.state(player);
        st.script[book.lang] = _r2(Math.min(100, _num(st.script[book.lang]) + _num(S.perBook, 2) * 0.25));
        return {};
    },

    // ── Hired tutors, primers, lessons ─────────────────────

    _folkOf(world, s, t) {
        let folk = s.folk;
        if (!_obj(folk) || !Array.isArray(folk.people)) {
            try { folk = s.folk = Townsfolk.seed(s, world, { q: t.q, r: t.r }); } catch (e) { folk = null; }
        }
        if (!_obj(folk) || !Array.isArray(folk.people)) return null;
        if (!Number.isFinite(folk.q)) { folk.q = t.q; folk.r = t.r; }
        try { TownJobs.ensure(folk, s, world); } catch (e) { /* no trades yet */ }
        return folk;
    },

    /** A tutor of this town to take into your service for `lang` → offer | null */
    tutorOffer(player, world, lang) {
        const t = world && world.getTile(player.q, player.r);
        const s = t && t.settlement;
        const T = _obj(LanguageDepth.cfg().tutor);
        if (!s || !T || !lang) return null;
        const folk = LanguageDepth._folkOf(world, s, t);
        if (!folk) return null;
        const week = Math.floor(_day(world) / 7);
        const big = s.type === 'capital' || s.type === 'city' ? 1.5 : 1;
        const teach = Languages.teachable(world, s);
        const own = Languages.settlementLanguage(world, s);
        const hired = _obj(player.translator) && player.translator.folkUid;
        const cur = _obj(player.langDepth && player.langDepth.tutor);
        let best = null;
        for (const p of Townsfolk.residents(folk)) {
            const uid = `${folk.q},${folk.r}#${p.id}`;
            if (uid === hired || (cur && cur.folkUid === uid) || p.role === 'child' || p.farCall || p.wedHouse) continue;
            const age = Townsfolk.age(p, _day(world));
            if (age < _num(T.minAge, 20) || age > _num(T.maxAge, 72)) continue;
            if (!Languages.folkTongues(world, folk, s, p, teach).includes(lang)) continue;
            const [lo, hi] = Array.isArray(T.skill) ? T.skill : [0.7, 1.25];
            let skill = lo + _unit(`${uid}:tutor`) * (hi - lo) * 0.75;
            skill += _num((T.roles || {})[p.retired || p.role]) + _num((T.jobs || {})[p.job && p.job.id]);
            if (lang === own) skill += 0.1;
            skill = _clamp(skill, lo, hi);
            const order = skill + _unit(`${uid}:${week}`) * 0.05;
            if (!best || order > best.order) best = { p, skill, order, uid };
        }
        if (!best) return null;
        return {
            name: Townsfolk.name(best.p), role: Townsfolk.roleTitle(best.p), town: s.name, lang,
            skill: _r2(best.skill), gain: _r2(_num(T.gain, 2.4) * best.skill),
            hire: Math.round(_num(T.hire, 30) * big * (0.8 + best.skill * 0.2)), wage: Math.max(1, Math.round(_num(T.wage, 5) * big * best.skill)),
            folkUid: best.uid, home: { q: folk.q, r: folk.r, pid: best.p.id, town: s.name },
        };
    },

    hireTutor(player, world, lang) {
        const offer = LanguageDepth.tutorOffer(player, world, lang);
        if (!offer) return { success: false, reason: `No one here speaks ${Cultures.languageName(lang)} well enough to teach it.` };
        const st = LanguageDepth.state(player);
        if (st.tutor) return { success: false, reason: `${st.tutor.name} already teaches you. Let them go first.` };
        if (Languages.fluency(player, lang) >= 100) return { success: false, reason: `You already speak ${Cultures.languageName(lang)} like a native.` };
        if (_num(player.gold) < offer.hire) return { success: false, reason: `${offer.name} asks ${offer.hire} gold to take you on.` };
        const who = Languages.translatorPerson(world, offer);
        if (!who) return { success: false, reason: `${offer.name} is no longer to be found.` };
        Ledger.record(player, 'languages', -offer.hire);
        FarHire.pay(player, who.folk, who.p, offer.hire, world);
        st.tutor = { ...offer, since: _day(world), days: 0, paid: 0 };
        LanguageDepth.note(player, world, `${offer.name} of ${offer.town} takes you on to teach ${Cultures.languageName(lang)}.`);
        return { success: true, spent: offer.hire, text: `${offer.name} (${offer.role}) will teach you ${Cultures.languageName(lang)}, going where you go, for ${offer.wage} gold a day.` };
    },

    dismissTutor(player) {
        const st = LanguageDepth.state(player);
        if (!st.tutor) return { success: false, reason: 'You have no tutor.' };
        const name = st.tutor.name;
        st.tutor = null;
        return { success: true, text: `${name} takes leave of you, with thanks.` };
    },

    /** The primers a town's scribe has for a tongue: [{ id, title, blurb, price, cats, owned, key }] */
    primerOffers(player, world, lang) {
        const D = LanguageDepth.cfg();
        const st = LanguageDepth.state(player);
        const copy = Literacy.canWrite(player) ? _num((D.primerStudy || {}).copyShare, 0.4) : 1;
        return (D.primers || []).map(p => ({
            ...p, key: `${p.id}:${lang}`, lang,
            price: Math.max(1, Math.round(p.price * copy)), copying: copy < 1,
            owned: !!st.books[`${p.id}:${lang}`],
        }));
    },

    buyPrimer(player, world, primerId, lang) {
        const t = world.getTile(player.q, player.r);
        const s = t && t.settlement;
        if (!s) return { success: false, reason: 'Primers are sold by the scribes of towns and villages.' };
        if (!Languages.teachable(world, s).includes(lang)) return { success: false, reason: `No one in ${s.name} has a primer in ${Cultures.languageName(lang)}.` };
        const offer = LanguageDepth.primerOffers(player, world, lang).find(p => p.id === primerId);
        if (!offer) return { success: false, reason: 'No such primer.' };
        if (offer.owned) return { success: false, reason: 'You own that one already.' };
        if (_num(player.gold) < offer.price) return { success: false, reason: `It costs ${Utils.formatGold(offer.price)} gold.` };
        player.gold -= offer.price;
        Ledger.record(player, 'languages', -offer.price);
        if (!Economy.payTown(s, offer.price)) _spendNear(world, player, offer.price, 'primer');
        LanguageDepth.state(player).books[offer.key] = { id: offer.id, lang, day: _day(world), readings: 0 };
        LanguageDepth.note(player, world, `You ${offer.copying ? 'copy out' : 'buy'} ${offer.title} in ${Cultures.languageName(lang)}.`);
        return { success: true, spent: offer.price, text: `${offer.copying ? 'You copy out' : 'You buy'} ${offer.title} in ${Cultures.languageName(lang)} for ${Utils.formatGold(offer.price)} gold (paid into ${s.name}).` };
    },

    /** An hour with a primer (once a day) → { success, text } | { success: false, reason } */
    study(player, world, key) {
        const D = LanguageDepth.cfg();
        const st = LanguageDepth.state(player);
        const own = st.books[key];
        const P = own && (D.primers || []).find(p => p.id === own.id);
        if (!own || !P) return { success: false, reason: 'You have no such book.' };
        if (!Literacy.canRead(player)) return { success: false, reason: 'You cannot read it; a tutor or a lesson in letters comes first.' };
        const day = _day(world);
        if (st.today.day !== day) st.today = { day };
        const S = D.primerStudy || {};
        if (_num(st.today.studied) >= _num(S.perDay, 1)) return { success: false, reason: 'You have studied enough for today.' };
        if (Languages.fluency(player, own.lang) >= 100) return { success: false, reason: `You speak ${Cultures.languageName(own.lang)} like a native.` };
        const wear = Math.max(1, _num(S.wear, 20));
        if (own.readings >= wear) return { success: false, reason: `${P.title} is worn to rags; you know it by heart.` };
        st.today.studied = _num(st.today.studied) + 1;
        own.readings++;
        const mult = Math.max(_num(S.minGain, 0.2), 1 - own.readings / wear);
        const g = Languages._gain(player, own.lang, P.gain * mult);
        st.script[own.lang] = _r2(Math.min(100, _num(st.script[own.lang]) + _num(P.script) * mult));
        for (const [cat, n] of Object.entries(P.cats || {})) LanguageDepth.practice(player, own.lang, cat, n * mult * 0.3);
        const lv = g && g.levelUp ? Languages._levelNotice(own.lang, g.levelUp) : null;
        return { success: true, text: `An hour over ${P.title}: ${Cultures.languageName(own.lang)} ${Math.round(Languages.fluency(player, own.lang))}/100, script ${Math.round(LanguageDepth.script(player, own.lang))}.${lv ? ` ${lv.text}` : ''}`, notice: lv };
    },

    /** What a town lesson adds besides the overall gain: the day's focus, letters, a taste of the town's dialect */
    lessonExtras(player, world, settlement, lang) {
        const D = LanguageDepth.cfg();
        const st = LanguageDepth.state(player);
        const bits = [];
        if (st.focus) {
            LanguageDepth.practice(player, lang, st.focus, _num((D.learning || {}).focusGain, 6));
            bits.push(`the ${LanguageDepth.category(st.focus).name.toLowerCase()} words`);
        }
        if (Literacy.canRead(player)) st.script[lang] = _r2(Math.min(100, _num(st.script[lang]) + _num((D.learning || {}).lessonScript, 1.5)));
        const d = LanguageDepth.dialect(world, lang, settlement);
        st.familiar[d.key] = _num(st.familiar[d.key]) + _num((D.dialect || {}).lessonDays, 10);
        return bits.length ? ` You work on ${bits.join(' and ')}.` : '';
    },

    // ── Daily life ─────────────────────────────────────────

    _personTongue(world, npc) {
        if (!npc) return null;
        if (typeof npc.tongue === 'string') return npc.tongue;
        if (npc.culture) { const l = Cultures.languageOfCulture(npc.culture); if (l) return l; }
        const k = npc.kingdomId != null && world && typeof world.getKingdom === 'function' ? world.getKingdom(npc.kingdomId) : null;
        return k ? Cultures.languageOfCulture(k.culture) : null;
    },

    /** A spouse or companion who speaks a tongue you lack teaches it over the days. */
    _partners(player, world, out) {
        const D = LanguageDepth.cfg().partner || {};
        const people = [];
        try {
            if (player.spouse != null) {
                const sp = Relationships.getNPC(player.spouse);
                if (sp && sp.isAlive !== false) {
                    const near = Number.isFinite(sp.settlementQ) ? Hex.wrappingDistance(player.q, player.r, sp.settlementQ, sp.settlementR, world.width || 0) <= _num(D.withinHexes, 3) : false;
                    const inParty = Array.isArray(player.travelParty) && player.travelParty.includes(sp.id);
                    if (near || inParty) people.push({ npc: sp, spouse: true });
                }
            }
            for (const npc of Relationships.getTravelPartyMembers(player) || []) if (npc && npc.id !== player.spouse) people.push({ npc, spouse: false });
        } catch (e) { return; }
        for (const { npc, spouse } of people) {
            const lang = LanguageDepth._personTongue(world, npc);
            if (!lang || lang === player.nativeLanguage || Languages.fluency(player, lang) >= 90) continue;
            const rel = player.relationships && player.relationships[npc.id];
            const aff = spouse ? 1 : _clamp(_num(rel && rel.score) / 100, 0, 1);
            const amount = _num(D.perDay, 0.35) * (1 + _num(D.affectionBonus, 0.4) * aff);
            const g = Languages._gain(player, lang, amount);
            const st = LanguageDepth.state(player);
            st.partnerDays = _num(st.partnerDays) + 1;
            if (g && g.levelUp) {
                const n = Languages._levelNotice(lang, g.levelUp);
                if (n) { out.notices.push({ ...n, text: `${n.text} (${npc.firstName || npc.name} has been teaching you.)` }); LanguageDepth.note(player, world, `${npc.firstName || npc.name} has taught you to speak ${Cultures.languageName(lang)}: ${g.levelUp.name}.`); }
            }
        }
    },

    /** Children take their parents' tongues from the cradle, and a hired tutor's */
    _children(player, world) {
        const C = LanguageDepth.cfg().children || {};
        let Y = 120;
        try { Y = Relationships._getHeirSettings().daysPerYear || 120; } catch (e) { /* default year */ }
        const tutor = LanguageDepth.state(player).tutor;
        for (const c of player.children || []) {
            if (!c || c.isAlive === false || c.pathKind || _num(c.age) >= 18) continue;
            if (!_obj(c.languages)) c.languages = {};
            const mother = Cultures.languageOfCulture(c.culture) || player.nativeLanguage;
            if (mother && _num(c.languages[mother]) < 100) c.languages[mother] = _r2(Math.min(100, _num(c.languages[mother]) + 100 / (Math.max(1, _num(C.motherTongueBy, 5)) * Y)));
            for (const [lang, f] of Object.entries(_obj(player.languages) || {})) {
                if (lang === mother || _num(f) < _num(C.minParentFluency, 50)) continue;
                const cap = _num(f) * _num(C.parentShare, 0.85);
                const have = _num(c.languages[lang]);
                if (have < cap) c.languages[lang] = _r2(Math.min(cap, have + _num(C.perDay, 0.06) * _num(f) / 100));
            }
            if (tutor && tutor.lang) {
                const cap = 100 * _num(C.tutorShare, 0.5) + 30;
                const have = _num(c.languages[tutor.lang]);
                if (have < cap) c.languages[tutor.lang] = _r2(Math.min(cap, have + _num(C.perDay, 0.06) * _num(tutor.skill, 1) * 2));
            }
        }
    },

    /** The heir keeps what they were raised in and a share of the practised ways; the House's books stay */
    takeHeir(player, child) {
        if (!player) return;
        const C = LanguageDepth.cfg().children || {};
        const old = _obj(player.langDepth) || LanguageDepth._blank();
        const fresh = LanguageDepth._blank();
        fresh.books = old.books || {};
        fresh.journal = [];
        for (const [lang, cats] of Object.entries(old.cats || {})) {
            if (_num(player.languages && player.languages[lang]) < 20) continue;
            fresh.cats[lang] = {};
            for (const [cat, v] of Object.entries(cats)) fresh.cats[lang][cat] = _r2(_num(v) * _num(C.catShare, 0.5));
        }
        for (const [lang, v] of Object.entries(old.script || {})) fresh.script[lang] = _r2(_num(v) * _num(C.catShare, 0.5) * (Literacy.canRead(player) ? 1 : 0));
        player.langDepth = fresh;
        const tutor = old.tutor && old.tutor.lang ? old.tutor.lang : null;
        if (tutor && child && _num(child.languages && child.languages[tutor]) > 0) LanguageDepth.note(player, null, `${child.firstName || 'The heir'} learned ${Cultures.languageName(tutor)} from the old tutor.`);
    },

    /** The day: the market's cant, the region's speech, tutor, partner, children, milestones, the world's tongues drifting */
    processDay(player, world, out) {
        if (!player || !world) return;
        const D = LanguageDepth.cfg();
        const st = LanguageDepth.state(player);
        const tile = world.getTile(player.q, player.r);
        const s = tile && tile.settlement;
        const P = D.practice || {};
        // The market's pidgin, picked up cheaply wherever the quays and great markets are
        const hub = s ? LanguageDepth.hub(world, s) : null;
        if (hub) {
            const L = LanguageDepth.lingua();
            const f = _num(player.languages && player.languages[hub]);
            if (f < _num(L.cap, 60)) {
                const g = Languages._gain(player, hub, Math.min(_num(L.cap, 60) - f, _num(L.immersion, 1.3)));
                if (g && g.levelUp) { const n = Languages._levelNotice(hub, g.levelUp); if (n) out.notices.push(n); }
            }
            const local = Languages.settlementLanguage(world, s);
            if (local && local !== player.nativeLanguage) LanguageDepth.practice(player, local, 'trade', _num(P.perDayAtMarket, 0.3));
        }
        // Living in a realm's speech makes its dialect familiar
        const lang = Cultures.languageAt(world, player.q, player.r);
        if (lang && lang !== player.nativeLanguage && _num(player.languages && player.languages[lang]) > 0) {
            const d = LanguageDepth.dialect(world, lang, s ? { settlement: s } : { q: player.q, r: player.r });
            const before = _num(st.familiar[d.key]);
            st.familiar[d.key] = before + 1;
            if (before < _num((D.dialect || {}).familiarDays, 60) && before + 1 >= _num((D.dialect || {}).familiarDays, 60) && d.realm) {
                LanguageDepth.note(player, world, `You no longer stumble over the speech of ${d.realm}.`);
            }
        }
        // Dishonest interpreters: found out sometimes
        const tr = _obj(player.translator);
        if (tr && s && tr.arrives == null && typeof tr.honesty === 'number' && LanguageDepth.skim(player, world, s) < 0) {
            tr.skimmed = _num(tr.skimmed) + 1;
            if (!tr.caught && Utils.random() < _num((D.interpreter || {}).discover, 0.12)) {
                tr.caught = true;
                out.notices.push({ icon: '🗣️', title: 'Your interpreter shades the figures', text: `You catch ${tr.name} putting the prices against you. You can dismiss them.`, type: 'warning' });
                LanguageDepth.note(player, world, `You caught ${tr.name} shading the prices.`);
            }
        }
        LanguageDepth._tutorDay(player, world, out);
        LanguageDepth._partners(player, world, out);
        LanguageDepth._children(player, world);
        // (the House's children at the school bench: the town's tongue, then a region's second)
        TownSchool.houseLessons(player, world);
        LanguageDepth._milestones(player, world, out);
        if (_day(world) % 14 === 0) st.warmed = {};
        out.at = { q: player.q, r: player.r };
        LanguageDepth.worldDay(world, out);
        delete out.at;
    },

    _tutorDay(player, world, out) {
        const st = LanguageDepth.state(player);
        const t = st.tutor;
        if (!t) return;
        const T = LanguageDepth.cfg().tutor || {};
        const who = Languages.translatorPerson(world, t);
        if (!who) {
            out.notices.push({ icon: '📖', title: 'Your tutor is gone', text: `${t.name} is no longer with you.`, type: 'warning' });
            st.tutor = null;
            return;
        }
        if (_num(player.gold) < t.wage) {
            out.notices.push({ icon: '📖', title: 'Your tutor leaves', text: `${t.name} goes unpaid and leaves you.`, type: 'warning' });
            st.tutor = null;
            return;
        }
        Ledger.record(player, 'languages', -t.wage);
        FarHire.pay(player, who.folk, who.p, t.wage, world);
        t.paid = _num(t.paid) + t.wage;
        t.days++;
        const g = Languages._gain(player, t.lang, t.gain);
        if (st.focus) LanguageDepth.practice(player, t.lang, st.focus, t.gain * _num(T.focusBonus, 0.5));
        if (Literacy.canRead(player)) st.script[t.lang] = _r2(Math.min(100, _num(st.script[t.lang]) + 0.4 * t.skill));
        if (g && g.levelUp) { const n = Languages._levelNotice(t.lang, g.levelUp); if (n) out.notices.push(n); }
        if (t.days >= _num(T.maxDays, 90)) {
            out.notices.push({ icon: '📖', title: 'Your tutor\'s term ends', text: `${t.name} has taught you all they agreed to, and goes home.`, type: 'info' });
            LanguageDepth.note(player, world, `${t.name}'s term as your tutor ends: ${Cultures.languageName(t.lang)} ${Math.round(Languages.fluency(player, t.lang))}/100.`);
            st.tutor = null;
        }
    },

    /** Reaching a level in a realm's tongue wins that realm's regard, once per level */
    _milestones(player, world, out) {
        const W = (LanguageDepth.cfg().warmth || {}).milestones || {};
        const st = LanguageDepth.state(player);
        for (const [lang, f] of Object.entries(_obj(player.languages) || {})) {
            if (lang === player.nativeLanguage) continue;
            const lv = Cultures.level(f);
            const seen = st.milestones[lang] || 'none';
            if (seen === lv.id) continue;
            const order = ['none', 'broken', 'conversational', 'fluent'];
            if (order.indexOf(lv.id) < order.indexOf(seen)) { st.milestones[lang] = lv.id; continue; }
            st.milestones[lang] = lv.id;
            const rep = _num(W[lv.id]);
            if (!(rep > 0)) continue;
            const names = [];
            for (const k of world.kingdoms || []) {
                if (!k || k.isAlive === false || Cultures.languageOfCulture(k.culture) !== lang) continue;
                if (!_obj(player.reputation)) player.reputation = {};
                player.reputation[k.id] = _num(player.reputation[k.id]) + rep;
                names.push(k.name);
            }
            if (names.length) {
                LanguageDepth.note(player, world, `Speaking ${Cultures.languageName(lang)} ${lv.name.toLowerCase()} earns regard in ${names.join(', ')} (+${rep}).`);
                out.notices.push({ icon: '👑', title: `${Cultures.languageName(lang)} wins you regard`, text: `They say the stranger speaks ${Cultures.languageName(lang)} ${lv.id === 'fluent' ? 'like one of their own' : 'well enough'}: +${rep} reputation in ${names.slice(0, 2).join(' and ')}${names.length > 2 ? '…' : ''}.`, type: 'success' });
            }
        }
    },

    // ── The world's tongues drift ──────────────────────────

    /** Monthly: a conquered town's tongue shifts, a village borrows a neighbour's. Once per month of the world's days. */
    worldDay(world, out = null) {
        const S = LanguageDepth.cfg().spread;
        if (!world || !_obj(S) || !Array.isArray(world.tiles)) return [];
        const day = _day(world);
        const last = world._langDriftDay;
        if (last != null && day - last < _num(S.everyDays, 30)) return [];
        world._langDriftDay = day;
        const shifts = [];
        const towns = [];
        for (const row of world.tiles) for (const t of row) if (t && t.settlement && t.settlement.type !== 'village') towns.push(t.settlement);
        for (const row of world.tiles) {
            for (const t of row) {
                const s = t && t.settlement;
                if (!s) continue;
                if (!Number.isFinite(s.q)) { s.q = t.q; s.r = t.r; }
                const base = Cultures.languageOfCulture(Cultures.cultureOf(world, s));
                if (!base) continue;
                const mix = _obj(s.tongueMix) || (s.tongueMix = {});
                const k = s.kingdom != null && typeof world.getKingdom === 'function' ? world.getKingdom(s.kingdom) : null;
                const ruler = k && k.isAlive !== false ? Cultures.languageOfCulture(k.culture) : null;
                // (a village's big neighbour is its fed tongue: it is not worn away the same month it is picked up)
                let nl = null;
                if (s.type === 'village') {
                    let near = null;
                    for (const o of towns) {
                        const d = Hex.wrappingDistance(s.q, s.r, o.q, o.r, world.width || 0);
                        if (d <= _num(S.neighbourReach, 6) && (!near || d < near.d)) near = { d, o };
                    }
                    nl = near ? Languages.settlementLanguage(world, near.o) : null;
                    if (nl === base || nl === ruler) nl = null;
                }
                for (const l of Object.keys(mix)) {
                    if ((l !== ruler || ruler === base) && l !== nl) mix[l] = _r2(Math.max(0, _num(mix[l]) - _num(S.decayPerMonth, 0.3)));
                    if (!(mix[l] > 0)) delete mix[l];
                }
                if (ruler && ruler !== base) mix[ruler] = _r2(Math.min(100, _num(mix[ruler]) + _num(S.conquestPerMonth, 0.7)));
                if (nl) mix[nl] = _r2(Math.min(_num(S.neighbourCap, 40), _num(mix[nl]) + _num(S.neighbourPerMonth, 0.08)));
                // The shift: a tongue most of the town now speaks becomes its own; falls back if it fades
                const lead = Object.entries(mix).sort((a, b) => b[1] - a[1])[0];
                if (lead && lead[1] >= _num(S.shiftAt, 70) && s.speaks !== lead[0]) {
                    s.speaks = lead[0];
                    s.speaksSince = day;
                    shifts.push({ town: s.name, lang: lead[0], q: s.q, r: s.r });
                } else if (s.speaks && (!lead || lead[0] !== s.speaks || lead[1] < _num(S.shiftAt, 70) - 15)) {
                    delete s.speaks;
                    delete s.speaksSince;
                }
            }
        }
        if (out && Array.isArray(out.notices)) {
            for (const sh of shifts.filter(x => !out.at || Hex.wrappingDistance(out.at.q, out.at.r, x.q, x.r, world.width || 0) <= 25).slice(0, 2)) out.notices.push({ icon: '🗣️', title: `${sh.town} speaks ${Cultures.languageName(sh.lang)} now`, text: `Under its new masters the tongue of ${sh.town} has changed: ${Cultures.languageName(sh.lang)} is what you hear in its streets.`, type: 'info' });
        }
        return shifts;
    },

    /** How far a settlement is drifting: [{ lang, name, pct }] (largest first), and what it speaks now */
    speech(world, s) {
        if (!s) return { speaks: null, mix: [] };
        const mix = Object.entries(_obj(s.tongueMix) || {}).filter(([, v]) => _num(v) >= 1).map(([lang, v]) => ({ lang, name: Cultures.languageName(lang), pct: Math.round(_num(v)) })).sort((a, b) => b.pct - a.pct);
        return { speaks: s.speaks || null, mix };
    },

    // ── For panels ─────────────────────────────────────────

    /** The language journal: per tongue, what you can and cannot do, and who is teaching you */
    journal(player, world) {
        const st = LanguageDepth.state(player);
        const tongues = Languages.known(player).map(k => {
            const cats = LanguageDepth.categories().map(c => {
                const value = Math.round(LanguageDepth.catValue(player, k.id, c.id, k.fluency));
                return { id: c.id, name: c.name, icon: c.icon, value, level: Cultures.level(value), ...LanguageDepth.canDo(value, c.id), bonus: Math.round(LanguageDepth.bonus(player, k.id, c.id)) };
            });
            return {
                ...k, family: (Cultures.data().families || {})[Cultures.family(k.id)] ? Cultures.data().families[Cultures.family(k.id)].name : null,
                script: Math.round(LanguageDepth.script(player, k.id)), cats,
                kin: LanguageDepth.kinOf(player, k.id), isCant: !!(LanguageDepth.lingua() && LanguageDepth.lingua().id === k.id),
            };
        });
        const tile = world && world.getTile(player.q, player.r);
        const s = tile && tile.settlement;
        const here = s ? { name: s.name, hub: LanguageDepth.hub(world, s), speech: LanguageDepth.speech(world, s), lang: Languages.settlementLanguage(world, s) } : null;
        if (here && here.lang) {
            const d = LanguageDepth.dialect(world, here.lang, { settlement: s });
            here.dialect = { realm: d.realm, penalty: LanguageDepth.dialectPenalty(player, world, here.lang, { settlement: s }), familiar: Math.min(100, Math.round(_num(st.familiar[d.key]) / Math.max(1, _num((LanguageDepth.cfg().dialect || {}).familiarDays, 60)) * 100)) };
        }
        return { tongues, here, tutor: st.tutor, focus: st.focus, books: Object.entries(st.books).map(([key, b]) => ({ key, ...b })), journal: st.journal.slice(-12).reverse(), partnerDays: _num(st.partnerDays) };
    },
};
