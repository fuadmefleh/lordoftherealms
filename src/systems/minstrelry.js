// ============================================
// MINSTRELRY — instruments, songs, ballads, the stage
// ============================================
// The player's own music. Learn an instrument (lessons from a town's
// players for a fee paid into their purse, or practice on one you own: a
// crafted good), learn songs (a people's songs from its locals, any song
// from a book), then play a set: a few rounds, each a song and a manner,
// answered by the room — your skill, how the song fits the house, the
// hour's mood and the crowd's warmth. Tips and fees come out of real purses
// (the town's, the lord's treasury, a family's). Ballads about real deeds
// (the House's chronicle) are sung into being by a bard and spread town to
// town by the days, raising or lowering your name; a troupe of hired
// townsfolk stages mystery, morality and farce plays, and a satire can
// anger a lord or the Church. A lord may take you into his household.
//
// State: player.minstrelry (saved). Content: data/minstrelry.json. Gold
// flows through Ledger ('performing'). Randomness only from Utils.random or
// a hash of the world seed and the day; no globals.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Economy } from '../world/economy.js';
import { Cultures } from '../world/cultures.js';
import { PitRing } from '../world/pitRing.js';
import { Townsfolk } from './townsfolk.js';
import { Ledger } from './ledger.js';
import { Underworld } from './underworld.js';
import { Devotion } from './devotion.js';
import { RivalHouses } from './rivalHouses.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _arr = (v) => (Array.isArray(v) ? v : []);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _c = (v) => Utils.cents(v);
const _day = (world) => Math.floor(_num(world && world.day));
const _seed = (world) => (world && world.generationParams && world.generationParams.seed) || 0;
const _sid = (s) => (s && s.id != null ? String(s.id) : s && Number.isFinite(s.q) ? `${s.q}_${s.r}` : String((s && s.name) || '?'));

function _h(...parts) {
    let h = 2166136261 >>> 0;
    for (const p of parts) {
        const str = String(p);
        for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        h ^= 0x2f; h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
}

function _data() {
    return (DataLoader.get && DataLoader.get('minstrelry')) || (DataLoader._gamedata && DataLoader._gamedata.minstrelry) || {};
}

export const Minstrelry = {
    data: _data,
    config() { return _obj(_data().config) || {}; },
    instruments() { return _obj(_data().instruments) || {}; },
    songs() { return _arr(_data().songs); },
    song(id) { return Minstrelry.songs().find(s => s.id === id) || null; },
    venues() { return _obj(_data().venues) || {}; },
    plays() { return _obj(_data().plays) || {}; },

    // ── State ────────────────────────────────────────────────────

    state(player) {
        if (!player) return null;
        let st = player.minstrelry;
        if (!_obj(st)) st = player.minstrelry = {};
        if (!_obj(st.inst)) st.inst = {};
        if (!_obj(st.songs)) st.songs = {};
        if (!_obj(st.played)) st.played = { day: -1, count: 0, keys: [] };
        if (!Array.isArray(st.ballads)) st.ballads = [];
        if (!_obj(st.regard)) st.regard = {};
        if (!_obj(st.courts)) st.courts = {};
        if (!_obj(st.troupe)) st.troupe = { members: [], plays: {}, missed: 0 };
        if (!Array.isArray(st.troupe.members)) st.troupe.members = [];
        if (!_obj(st.stats)) st.stats = { sets: 0, earned: 0, stars: 0, plays: 0 };
        if (!Array.isArray(st.log)) st.log = [];
        if (st.guild === undefined) st.guild = null;
        if (st.patron === undefined) st.patron = null;
        if (st.active === undefined) st.active = null;
        return st;
    },

    serialize(player) { return player && player.minstrelry ? JSON.parse(JSON.stringify(player.minstrelry)) : null; },
    loadState(player) { if (player && player.minstrelry) Minstrelry.state(player); },

    _log(player, day, text) {
        const st = Minstrelry.state(player);
        st.log.unshift({ d: day, text });
        if (st.log.length > 30) st.log.length = 30;
    },

    // ── Instruments ──────────────────────────────────────────────

    level(player, id) {
        const st = Minstrelry.state(player);
        const rec = st.inst[id];
        return rec ? _num(rec.level) : 0;
    },

    /** Your best instrument level. */
    bestLevel(player) {
        const st = Minstrelry.state(player);
        let b = 0;
        for (const r of Object.values(st.inst)) b = Math.max(b, _num(r && r.level));
        return b;
    },

    owns(player, id) {
        const def = Minstrelry.instruments()[id];
        if (!def) return false;
        if (!def.good) return true;
        return _num(player.inventory && player.inventory[def.good]) > 0;
    },

    /** Instruments you play (level >= 1) and own. */
    playable(player) {
        const st = Minstrelry.state(player);
        return Object.keys(Minstrelry.instruments()).filter(id => id === 'voice' || (_num(st.inst[id] && st.inst[id].level) >= 1 && Minstrelry.owns(player, id)));
    },

    _addXp(player, id, n) {
        const C = Minstrelry.config();
        const st = Minstrelry.state(player);
        const rec = st.inst[id] || (st.inst[id] = { xp: 0, level: 0 });
        rec.xp = _num(rec.xp) + n;
        const need = _arr(C.xpToLevel);
        let lvl = _num(rec.level);
        let up = false;
        while (lvl < _num(C.maxLevel, 10) && rec.xp >= _num(need[lvl + 1], 1e9)) { lvl++; up = true; }
        rec.level = lvl;
        return up ? lvl : 0;
    },

    _spendAP(player, n) {
        player.actionPoints = _num(player.actionPoints) - _num(n);
    },

    _apOk(player, n) { return _num(player.actionPoints) >= _num(n); },

    /** The highest level a town's players can teach. */
    teachCap(s) {
        return ({ village: 3, town: 6, city: 8, capital: 10 })[s && s.type] || 3;
    },

    /** A resident who plays for a living, for lessons and songs: the most musical by hash. */
    teacher(world, s) {
        if (!s || !s.folk) return null;
        const res = Townsfolk.residents(s.folk).filter(p => Townsfolk.age(p, _day(world)) >= 16 && p.died == null);
        if (!res.length) return null;
        let best = null, bv = -1;
        for (const p of res) { const v = _h('teach', _sid(s), p.id); if (v > bv) { bv = v; best = p; } }
        return best;
    },

    _payPerson(world, s, p, amount) {
        if (!p || !(amount > 0)) return;
        Townsfolk.purse(s.folk, p, world);
        p.purse = _c(_num(p.purse) + amount);
    },

    lessonFee(player, id) {
        const L = Minstrelry.config().lesson || {};
        return _c(_num(L.fee, 10) + _num(L.perLevel, 5) * Minstrelry.level(player, id));
    },

    /** Pay a town player for a lesson on an instrument you own. */
    lesson(player, world, s, id) {
        const def = Minstrelry.instruments()[id];
        const C = Minstrelry.config();
        if (!def) return { success: false, reason: 'No such instrument.' };
        if (!Minstrelry.owns(player, id)) return { success: false, reason: `You have no ${def.name.toLowerCase()} to learn on. A craftsman can make one.` };
        const lvl = Minstrelry.level(player, id);
        if (lvl >= Minstrelry.teachCap(s)) return { success: false, reason: 'No one here can teach you more. Seek out a greater town.' };
        const t = Minstrelry.teacher(world, s);
        if (!t) return { success: false, reason: 'There is no one here to teach you.' };
        const fee = Minstrelry.lessonFee(player, id);
        if (_num(player.gold) < fee) return { success: false, reason: `${Townsfolk.name(t)} asks ${Utils.formatGold(fee)}g.` };
        if (!Minstrelry._apOk(player, 1)) return { success: false, reason: 'You have no hours left for it today.' };
        player.gold = _c(player.gold - fee);
        Ledger.record(player, 'performing', -fee);
        Minstrelry._payPerson(world, s, t, fee);
        Minstrelry._spendAP(player, 1);
        const up = Minstrelry._addXp(player, id, _num((C.lesson || {}).xp, 2));
        if (id === 'voice' && !Minstrelry.state(player).inst.voice.level) Minstrelry._addXp(player, id, 3);
        return { success: true, fee, teacher: Townsfolk.name(t), levelUp: up, level: Minstrelry.level(player, id), text: `${Townsfolk.name(t)} sets you your exercises for ${Utils.formatGold(fee)}g.${up ? ` You have reached level ${up} on the ${def.name.toLowerCase()}.` : ''}` };
    },

    /** Practice alone; free but it only takes you so far. */
    practice(player, world, id) {
        const def = Minstrelry.instruments()[id];
        if (!def) return { success: false, reason: 'No such instrument.' };
        if (!Minstrelry.owns(player, id)) return { success: false, reason: 'You have nothing to practise on.' };
        const lvl = Minstrelry.level(player, id);
        if (lvl >= 4) return { success: false, reason: 'You have taken self-teaching as far as it goes. Find a master.' };
        if (!Minstrelry._apOk(player, 1)) return { success: false, reason: 'You have no hours left for it today.' };
        Minstrelry._spendAP(player, 1);
        const up = Minstrelry._addXp(player, id, _num(Minstrelry.config().practiceXp, 1));
        return { success: true, levelUp: up, level: Minstrelry.level(player, id), text: `You work at the ${def.name.toLowerCase()} until your fingers ache.${up ? ` Level ${up}.` : ''}` };
    },

    // ── Songs ────────────────────────────────────────────────────

    known(player) { return Object.keys(Minstrelry.state(player).songs); },

    repertoire(player) {
        const st = Minstrelry.state(player);
        return Minstrelry.songs().filter(s => st.songs[s.id]).map(s => ({ ...s, mastery: _num(st.songs[s.id].mastery) }));
    },

    cultureOf(world, s) { return Cultures.cultureOf(world, s); },

    /** Songs a town's locals can teach: those of its own culture you do not know. */
    songsHere(player, world, s) {
        const cul = Minstrelry.cultureOf(world, s);
        const st = Minstrelry.state(player);
        return Minstrelry.songs().filter(x => x.culture === cul && !st.songs[x.id]);
    },

    songFee(song) { return _c(_num(Minstrelry.config().songLearnFee, 14) * (1 + _num(song.difficulty, 1) * 0.5)); },

    /** Learn a song from the locals (a fee into their purse) or from a book in your pack. */
    learnSong(player, world, s, songId, how = 'local') {
        const song = Minstrelry.song(songId);
        const st = Minstrelry.state(player);
        if (!song) return { success: false, reason: 'No such song.' };
        if (st.songs[songId]) return { success: false, reason: 'You know it already.' };
        if (!Minstrelry._apOk(player, 1)) return { success: false, reason: 'You have no hours left for it today.' };
        if (how === 'book') {
            const inv = player.inventory || {};
            if (!(_num(inv.book) > 0 || _num(inv.rare_book) > 0)) return { success: false, reason: 'You need a book of songs in your pack.' };
            Minstrelry._spendAP(player, 1);
            const chance = _clamp(0.45 + _num(player.intelligence, 5) * 0.045 - song.difficulty * 0.06, 0.1, 0.95);
            if (Utils.random() > chance) return { success: false, spent: true, reason: `The notation of "${song.title}" defeats you for now. Try again.` };
            st.songs[songId] = { mastery: 0, from: 'book' };
            return { success: true, text: `You pick "${song.title}" out of the book, line by line.` };
        }
        if (song.culture !== Minstrelry.cultureOf(world, s)) return { success: false, reason: 'No one here sings that people\'s songs. Seek its own country, or a book.' };
        const t = Minstrelry.teacher(world, s);
        if (!t) return { success: false, reason: 'There is no one here to teach you.' };
        const fee = Minstrelry.songFee(song);
        if (_num(player.gold) < fee) return { success: false, reason: `${Townsfolk.name(t)} asks ${Utils.formatGold(fee)}g.` };
        player.gold = _c(player.gold - fee);
        Ledger.record(player, 'performing', -fee);
        Minstrelry._payPerson(world, s, t, fee);
        Minstrelry._spendAP(player, 1);
        st.songs[songId] = { mastery: 0, from: _sid(s) };
        return { success: true, fee, text: `${Townsfolk.name(t)} sings "${song.title}" until you have it, for ${Utils.formatGold(fee)}g.` };
    },

    /** A new player's two home songs, free (a childhood's lullaby and a tavern chorus). */
    seedRepertoire(player, culture) {
        const st = Minstrelry.state(player);
        const own = Minstrelry.songs().filter(s => s.culture === culture && s.difficulty <= 1).slice(0, 2);
        for (const s of own) if (!st.songs[s.id]) st.songs[s.id] = { mastery: 0, from: 'home' };
        if (!st.inst.voice) st.inst.voice = { xp: 0, level: 1 };
    },

    // ── Venues ───────────────────────────────────────────────────

    isFestival(world, s) {
        const n = PitRing.nightOf(s, _day(world));
        return !!(n && n.fight && (n.why === 'fair' || n.why === 'feast'));
    },

    /** The events at a town today: a wedding or a wake (a family's, by hash). */
    _event(world, s, kind) {
        const rate = kind === 'wedding' ? 0.1 : 0.08;
        return _h(_seed(world), _sid(s), _day(world), kind) < rate * ({ village: 0.7, town: 1, city: 1.5, capital: 1.8 }[s.type] || 1);
    },

    venuesHere(player, world, s) {
        const V = Minstrelry.venues();
        const out = [];
        const lvl = Minstrelry.bestLevel(player);
        for (const [id, v] of Object.entries(V)) {
            let why = null;
            if (v.festivalOnly && !Minstrelry.isFestival(world, s)) why = 'Only on a fair or feast day.';
            else if ((id === 'wedding' || id === 'funeral') && !Minstrelry._event(world, s, id)) why = id === 'wedding' ? 'No wedding feast today.' : 'No one is being waked today.';
            else if (v.needsRank && !v.needsRank.includes(s.type)) why = 'Only a larger town has a lord\'s hall.';
            else if (id === 'court' && Minstrelry._lord(world, s) == null) why = 'No lord holds court here.';
            else if (lvl < _num(v.level)) why = `Needs instrument level ${v.level}.`;
            out.push({ id, def: v, why });
        }
        return out;
    },

    _lord(world, s) {
        if (!s || !s.kingdom || !world || typeof world.getKingdom !== 'function') return null;
        const k = world.getKingdom(s.kingdom);
        return k && k.isAlive !== false ? k : null;
    },

    /** Take tip money from the venue's real payer: returns what was actually paid. */
    _draw(world, s, payer, amount) {
        const a = _c(Math.max(0, amount));
        if (!(a > 0)) return 0;
        if (payer === 'lord') {
            const k = Minstrelry._lord(world, s);
            if (!k) return 0;
            const paid = Math.min(Utils.centsDown(_num(k.treasury)), a);
            k.treasury = _c(_num(k.treasury) - paid);
            return paid;
        }
        if (payer === 'family') {
            const res = s.folk ? Townsfolk.residents(s.folk).filter(p => p.died == null) : [];
            let paid = 0;
            let left = a;
            const rich = res.map(p => ({ p, h: _h('fam', _sid(s), _day(world), p.id) })).sort((x, y) => y.h - x.h).slice(0, 4);
            for (const { p } of rich) {
                if (left <= 0) break;
                Townsfolk.purse(s.folk, p, world);
                const take = Math.min(Utils.centsDown(_num(p.purse)), left);
                if (take > 0) { p.purse = _c(p.purse - take); paid += take; left -= take; }
            }
            return _c(paid);
        }
        return Economy.drawTown(s, a);
    },

    // ── A set ────────────────────────────────────────────────────

    /** How many a house holds today, by hash and your name there. */
    listeners(player, world, s, venue) {
        const C = Minstrelry.config();
        const [lo, hi] = _arr(venue.listeners).length ? venue.listeners : [4, 10];
        const base = lo + (hi - lo) * _h(_seed(world), _sid(s), _day(world), 'crowd');
        const reg = _num(Minstrelry.state(player).regard[_sid(s)]);
        const fame = 1 + _clamp(_num(player.renown) * 0.004, 0, 0.4) + _clamp(reg * 0.04, -0.3, 0.3);
        return Math.max(1, Math.round(base * _num((C.townMult || {})[s.type], 1) * fame));
    },

    begin(player, world, s, venueId, instId) {
        const C = Minstrelry.config();
        const st = Minstrelry.state(player);
        const V = Minstrelry.venues()[venueId];
        if (!V) return { success: false, reason: 'No such place to play.' };
        const here = Minstrelry.venuesHere(player, world, s).find(v => v.id === venueId);
        if (!here || here.why) return { success: false, reason: (here && here.why) || 'Not here.' };
        if (!Minstrelry.playable(player).includes(instId)) return { success: false, reason: 'You cannot play that.' };
        const rep = Minstrelry.repertoire(player);
        if (!rep.length) return { success: false, reason: 'You know no songs. Learn one from the locals first.' };
        const day = _day(world);
        if (st.played.day !== day) st.played = { day, count: 0, keys: [] };
        if (st.played.count >= _num(C.dayCap, 3)) return { success: false, reason: 'Your voice and your fingers have done enough today.' };
        const key = `${_sid(s)}|${venueId}`;
        if (st.played.keys.includes(key)) return { success: false, reason: 'You have played this house today; they would be tired of you.' };
        if (!Minstrelry._apOk(player, _num(C.apCost, 1))) return { success: false, reason: 'You have no hours left for it today.' };
        Minstrelry._spendAP(player, _num(C.apCost, 1));
        st.active = {
            type: 'set', venue: venueId, inst: instId, town: _sid(s), day, key,
            round: 0, rounds: _num(C.rounds, 3), warmth: _num(C.warmthStart, 0.5), scores: [], used: [], lines: [],
            listeners: Minstrelry.listeners(player, world, s, V),
        };
        return { success: true, set: st.active };
    },

    /** The songs on offer for the next round (a shuffled handful of your repertoire). */
    offer(player, set) {
        const rep = Minstrelry.repertoire(player);
        const n = _num(Minstrelry.config().songChoices, 4);
        const pool = rep.slice();
        const out = [];
        while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Utils.random() * pool.length), 1)[0]);
        return out;
    },

    /** Score one round, 0..1.4: pure of the player's state but for the rng. */
    scoreRound(o, rng = Utils.random) {
        const C = Minstrelry.config();
        const song = o.song, V = o.venue, I = o.instrument;
        const level = _num(o.level);
        let s = 0.28 + level * _num(C.levelWeight, 0.06) + (_num(o.charisma, 5) - 5) * _num(C.charismaWeight, 0.015);
        // too hard a song for your hands
        s -= Math.max(0, _num(song.difficulty, 1) + _num(I.difficulty, 1) - 1 - Math.ceil(level / 2)) * 0.08;
        s += _num(o.mastery) * _num((C.mastery || {}).perLevel, 0.07);
        // how the song fits the house, and the instrument the song
        s += (_num((V.mood || {})[song.mood], 1) - 1) * _num(C.fitMood, 0.25);
        if (_arr(I.mood).includes(song.mood)) s += 0.06;
        if (o.culture) s += song.culture === o.culture ? _num(C.fitCulture, 0.2) : _num(C.foreignCulture, -0.08);
        if (!_arr(o.usedCultures).includes(song.culture)) s += _num(C.novelty, 0.12) * (song.culture === o.culture ? 0 : 1);
        if (_arr(o.used).includes(song.id)) s -= _num(C.repeatPenalty, 0.3);
        s += (_num(o.warmth, 0.5) - 0.5) * 0.3;
        const bold = o.manner === 'bold';
        const B = C.bold || {};
        s += bold ? _num(B.gain, 0.1) : 0;
        s += (rng() - 0.5) * 2 * (bold ? _num(B.swing, 0.28) : 0.08);
        return _clamp(s, 0, 1.4);
    },

    playRound(player, world, s, songId, manner = 'safe') {
        const st = Minstrelry.state(player);
        const set = st.active;
        if (!set || set.type !== 'set') return { success: false, reason: 'You are not playing.' };
        const song = Minstrelry.song(songId);
        const known = st.songs[songId];
        if (!song || !known) return { success: false, reason: 'You do not know that song.' };
        const V = Minstrelry.venues()[set.venue];
        const I = Minstrelry.instruments()[set.inst];
        const C = Minstrelry.config();
        const score = Minstrelry.scoreRound({
            song, venue: V, instrument: I, level: Minstrelry.level(player, set.inst), charisma: player.charisma,
            mastery: known.mastery, culture: Minstrelry.cultureOf(world, s), used: set.used, warmth: set.warmth,
            usedCultures: set.used.map(id => (Minstrelry.song(id) || {}).culture), manner,
        });
        set.scores.push(score);
        set.used.push(songId);
        set.warmth = _clamp(set.warmth + (score - 0.55) * _num(C.warmthPerRound, 0.1) * 4, 0.1, 1);
        known.mastery = Math.min(_num((C.mastery || {}).max, 3), _num(known.mastery) + (score > 0.5 ? 0.5 : 0.25));
        const word = score >= 0.9 ? 'The room hushes, then roars.' : score >= 0.65 ? 'They listen, tapping their cups.' : score >= 0.4 ? 'A polite scatter of applause.' : 'Someone coughs; someone talks over you.';
        set.lines.push(`"${song.title}": ${word}`);
        set.round++;
        if (set.round >= set.rounds) return Minstrelry.finish(player, world, s);
        return { success: true, done: false, score, line: set.lines[set.lines.length - 1], set };
    },

    stars(q) {
        const L = _arr(Minstrelry.config().scoreStars);
        let n = 0;
        for (const t of L) if (q >= t) n++;
        return n;
    },

    finish(player, world, s) {
        const C = Minstrelry.config();
        const st = Minstrelry.state(player);
        const set = st.active;
        const V = Minstrelry.venues()[set.venue];
        const q = _clamp(set.scores.reduce((a, b) => a + b, 0) / Math.max(1, set.scores.length), 0, 1);
        const stars = Minstrelry.stars(q);
        const reg = _num(st.regard[_sid(s)]);
        const mult = _num((C.townMult || {})[s.type], 1) * (reg > 0 ? 1.1 : reg < 0 ? 0.85 : 1);
        const fee = V.fee ? _c(_num(V.fee) * (0.6 + Minstrelry.level(player, set.inst) * 0.1) * (stars >= 2 ? 1 : 0.5)) : 0;
        const wantTips = _c(set.listeners * _num(V.tipPer, 1) * q * q * 1.3);
        const wantFee = _c(fee);
        const paidFee = Minstrelry._draw(world, s, V.payer, wantFee);
        const paidTips = Minstrelry._draw(world, s, V.payer, _c(wantTips * mult / Math.max(0.01, _num((C.townMult || {})[s.type], 1))));
        const earned = _c(paidFee + paidTips);
        if (earned > 0) { player.gold = _c(player.gold + earned); Ledger.record(player, 'performing', earned); }
        const up = Minstrelry._addXp(player, set.inst, 1 + (stars >= 3 ? 1 : 0));
        player.renown = _num(player.renown) + stars * _num(C.renownPerStar, 0.5) * (V.payer === 'lord' ? 1.5 : 1);
        if (V.payer === 'lord' && s.kingdom) {
            const cs = st.courts[s.kingdom] || (st.courts[s.kingdom] = { sets: 0, stars: 0, last: -1e9 });
            cs.sets++; cs.stars += stars; cs.last = _day(world);
        }
        if (stars >= 3) st.regard[_sid(s)] = _clamp(reg + 0.5, -10, 10);
        if (player.needs && typeof player.needs.energy === 'number') player.needs.energy = Math.max(0, player.needs.energy - 4);
        st.played.count++;
        st.played.keys.push(set.key);
        st.stats.sets++; st.stats.earned = _c(_num(st.stats.earned) + earned); st.stats.stars += stars;
        const out = {
            success: true, done: true, quality: q, stars, earned, paidFee, paidTips, levelUp: up, listeners: set.listeners, short: wantTips + wantFee > earned + 0.01,
            lines: set.lines.slice(), venue: set.venue,
        };
        out.text = `${'★'.repeat(stars)}${'☆'.repeat(4 - stars)} ${set.listeners} listened. ${earned > 0 ? `You were paid ${Utils.formatGold(earned)}g.` : 'The purse was empty.'}${out.short ? ' (They had little more to give.)' : ''}${up ? ` Your playing has risen to level ${up}.` : ''}`;
        Minstrelry._log(player, _day(world), `Played ${V.name.toLowerCase()} at ${s.name}: ${stars} stars, ${Utils.formatGold(earned)}g.`);
        st.active = null;
        return out;
    },

    abandon(player) { const st = Minstrelry.state(player); st.active = null; },

    // ── Ballads ──────────────────────────────────────────────────

    /** Real events a song could be about: the House's chronicle, newest first. */
    subjects(player, limit = 8) {
        const h = _arr(player && player.house && player.house.history);
        return h.filter(e => e && e.text).slice().reverse().slice(0, limit).map(e => ({ day: _num(e.day), text: String(e.text) }));
    },

    rivalNames(player) {
        return RivalHouses.rivals(player).map(r => ({ key: RivalHouses.keyOf(r), name: RivalHouses.headName(r) || r.name }));
    },

    balladFee(player) {
        const B = Minstrelry.config().ballads || _data().ballads || {};
        return _c(Math.min(_num(B.feeMax, 80), _num(B.fee, 18) + _num(player.renown) * _num(B.feePerRenown, 0.5)));
    },

    /**
     * Have a ballad made. kind 'praise' (you), 'mock' (you, cruelly) or
     * 'rival' (a rival's disgrace). A resident bard is paid; at level 3 you
     * can compose it yourself.
     */
    commissionBallad(player, world, s, o = {}) {
        const B = _data().ballads || {};
        const st = Minstrelry.state(player);
        const kind = ['praise', 'mock', 'rival'].includes(o.kind) ? o.kind : 'praise';
        const day = _day(world);
        const subject = o.subject || (Minstrelry.subjects(player, 1)[0]) || { day, text: 'a deed of the road' };
        const self = o.self === true;
        let q, fee = 0;
        if (self) {
            if (Minstrelry.bestLevel(player) < 3) return { success: false, reason: 'You need to play at level 3 to compose.' };
            q = _clamp(0.3 + Minstrelry.bestLevel(player) * 0.06 + (_num(player.intelligence, 5) - 5) * 0.02, 0.2, 1);
        } else {
            fee = Minstrelry.balladFee(player);
            const bard = Minstrelry.teacher(world, s);
            if (!bard) return { success: false, reason: 'There is no bard here.' };
            if (_num(player.gold) < fee) return { success: false, reason: `${Townsfolk.name(bard)} asks ${Utils.formatGold(fee)}g.` };
            player.gold = _c(player.gold - fee);
            Ledger.record(player, 'performing', -fee);
            Minstrelry._payPerson(world, s, bard, fee);
            q = _clamp(0.45 + _h(_seed(world), 'bard', bard.id) * 0.4, 0.3, 0.9);
        }
        if (!Minstrelry._apOk(player, 1)) return { success: false, reason: 'You have no hours left for it today.' };
        Minstrelry._spendAP(player, 1);
        const id = `b${day}_${st.ballads.length}_${Math.floor(_h(_seed(world), day, st.ballads.length) * 1000)}`;
        const about = kind === 'rival' ? (o.rivalName || 'a rival') : 'you';
        const b = { id, kind, day, subject: subject.text, about, q, towns: [_sid(s)], names: [s.name], pos: { q: s.q, r: s.r }, by: 'player', last: day, done: false };
        st.ballads.push(b);
        Minstrelry._reach(player, world, b, s);
        return { success: true, ballad: b, fee, text: `The song is made and sung first at ${s.name}.` };
    },

    _kindEffect(kind) {
        const B = _data().ballads || {};
        if (kind === 'praise') return B.praise || { renown: 0.6, regard: 1 };
        return B.mock || { renown: -0.8, regard: -2 };
    },

    /** A ballad arrives in a town: it moves your name there. */
    _reach(player, world, b, s) {
        const st = Minstrelry.state(player);
        const B = _data().ballads || {};
        const key = _sid(s);
        if (b.kind === 'rival') {
            // a rival's disgrace sung against him: a little glory for you, a house made smaller
            player.renown = _num(player.renown) + _num(B.rivalRenown, 1) * b.q * 0.5;
            st.regard[key] = _clamp(_num(st.regard[key]) + 0.3, -10, 10);
            return;
        }
        const eff = Minstrelry._kindEffect(b.kind);
        // (a song made BY a rival against you is cruel by the rival's wish: kind 'mock', by 'rival')
        player.renown = Math.max(0, _num(player.renown) + _num(eff.renown) * b.q);
        st.regard[key] = _clamp(_num(st.regard[key]) + _num(eff.regard) * b.q, -10, 10);
        if (s.kingdom && player.reputation) {
            player.reputation[s.kingdom] = _num(player.reputation[s.kingdom]) + (b.kind === 'praise' ? 0.3 * b.q : -0.4 * b.q);
        }
    },

    balladLine(b, townName, player) {
        const lines = ((_data().ballads || {}).lines || {})[b.kind] || ['A song is sung.'];
        const t = lines[Math.floor(_h(b.id, townName) * lines.length)];
        return t.replace('{name}', b.kind === 'rival' ? b.about : (player && player.name) || 'you').replace('{town}', townName).replace('{deed}', String(b.subject || 'a deed').replace(/\.$/, ''));
    },

    /** A rival's bard writes a song against you now and then (the rival's own purse pays). */
    _rivalSongs(player, world, day, out) {
        const st = Minstrelry.state(player);
        for (const r of RivalHouses.rivals(player)) {
            const key = RivalHouses.keyOf(r);
            if (_h(_seed(world), 'rivalsong', key, day) > 0.005) continue;
            const fee = 30;
            if (typeof r.gold === 'number') { if (r.gold < fee) continue; r.gold = _c(r.gold - fee); }
            const subj = Minstrelry.subjects(player, 6);
            const pick = subj.length ? subj[Math.floor(_h(_seed(world), 'rs', key, day, 'p') * subj.length)] : { day, text: 'the House of an upstart' };
            const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
            const v = views.length ? views[Math.floor(_h(_seed(world), 'rs', key, day, 'v') * views.length)] : null;
            const t = v && world.getTile(v.q, v.r);
            const s = t && t.settlement;
            if (!s) continue;
            const b = { id: `r${day}_${key}`, kind: 'mock', day, subject: pick.text, about: 'you', q: 0.6, towns: [_sid(s)], names: [s.name], pos: { q: s.q != null ? s.q : v.q, r: s.r != null ? s.r : v.r }, by: 'rival', last: day, done: false };
            st.ballads.push(b);
            Minstrelry._reach(player, world, b, s);
            out.push({ icon: '🎶', title: 'A Cruel Song', text: `A song against you is first sung at ${s.name}, and it is said ${RivalHouses.headName(r) || 'a rival'} paid for it.`, type: 'warning' });
        }
    },

    // ── The household of a lord; the gild ────────────────────────

    courtRecord(player, kingdomId) { return Minstrelry.state(player).courts[kingdomId] || { sets: 0, stars: 0 }; },

    canSeekPatron(player, world, s) {
        const P = _data().patronage || {};
        const st = Minstrelry.state(player);
        if (st.patron) return { ok: false, why: `You already serve ${st.patron.name}.` };
        if (Minstrelry.bestLevel(player) < _num(P.minLevel, 5)) return { ok: false, why: `Needs instrument level ${P.minLevel}.` };
        if (_num(player.renown) < _num(P.minRenown, 12)) return { ok: false, why: `Needs renown ${P.minRenown}.` };
        const k = Minstrelry._lord(world, s);
        if (!k) return { ok: false, why: 'No lord holds court here.' };
        const rec = Minstrelry.courtRecord(player, s.kingdom);
        if (rec.sets < 2 || rec.stars / Math.max(1, rec.sets) < 2) return { ok: false, why: 'Play his hall twice to good effect first.' };
        return { ok: true, kingdom: k };
    },

    seekPatron(player, world, s) {
        const chk = Minstrelry.canSeekPatron(player, world, s);
        if (!chk.ok) return { success: false, reason: chk.why };
        const k = chk.kingdom;
        const st = Minstrelry.state(player);
        st.patron = { kingdom: s.kingdom, name: `the court of ${k.name || 'the realm'}`, since: _day(world), lastPaid: _day(world), lastPlayed: _day(world) };
        return { success: true, text: `The lord takes you into his household as his minstrel: a retainer's wage, for as long as you play his hall now and then.` };
    },

    joinGuild(player, world, s) {
        const G = _data().guild || {};
        const st = Minstrelry.state(player);
        if (st.guild) return { success: false, reason: 'You are in the gild already.' };
        if (Minstrelry.bestLevel(player) < _num(G.minLevel, 3)) return { success: false, reason: `Needs instrument level ${G.minLevel}.` };
        if (s.type === 'village') return { success: false, reason: 'The gild meets only in towns.' };
        const dues = _num(G.dues, 20);
        if (_num(player.gold) < dues) return { success: false, reason: `Dues are ${dues}g.` };
        player.gold = _c(player.gold - dues);
        Ledger.record(player, 'performing', -dues);
        if (s.economy && Number.isFinite(s.economy.gold)) s.economy.gold = _c(s.economy.gold + dues);
        st.guild = { since: _day(world), town: s.name };
        return { success: true, text: `You pay your dues of ${dues}g and take the gild's badge.` };
    },

    guildTitle(player) {
        const G = _data().guild || {};
        const st = Minstrelry.state(player);
        if (!st.guild) return null;
        const lv = Minstrelry.bestLevel(player);
        let t = null;
        _arr(G.titles).forEach((name, i) => { if (lv >= _num(_arr(G.titleLevels)[i], 99)) t = name; });
        return t;
    },

    // ── The troupe & the stage ───────────────────────────────────

    troupeCandidates(player, world, s) {
        const T = _data().troupe || {};
        if (!s || !s.folk) return [];
        const day = _day(world);
        const st = Minstrelry.state(player);
        const have = new Set(st.troupe.members.map(m => m.id + '@' + m.town));
        return Townsfolk.residents(s.folk).filter(p => {
            const a = Townsfolk.age(p, day);
            return p.died == null && a >= _num(T.minAge, 14) && a <= _num(T.maxAge, 55) && !have.has(p.id + '@' + _sid(s));
        }).slice(0, 12);
    },

    hire(player, world, s, personId) {
        const T = _data().troupe || {};
        const st = Minstrelry.state(player);
        if (st.troupe.members.length >= _num(T.maxSize, 5)) return { success: false, reason: 'Your troupe is full.' };
        const p = Townsfolk.get(s.folk, personId);
        if (!p) return { success: false, reason: 'They are gone.' };
        const fee = _num(T.hireFee, 12);
        if (_num(player.gold) < fee) return { success: false, reason: `The signing fee is ${fee}g.` };
        player.gold = _c(player.gold - fee);
        Ledger.record(player, 'performing', -fee);
        Minstrelry._payPerson(world, s, p, fee);
        st.troupe.members.push({ id: p.id, town: _sid(s), q: _num(player.q), r: _num(player.r), name: Townsfolk.name(p), role: Townsfolk.roleTitle(p), joined: _day(world), skill: Math.round((0.3 + _h(_seed(world), 'act', p.id) * 0.5) * 100) / 100 });
        return { success: true, text: `${Townsfolk.name(p)} joins your players.` };
    },

    /** Coin into a troupe member's own purse (at home), else into the town's you are playing (spent there). */
    _payMember(world, m, amount, here = null) {
        if (!(amount > 0)) return;
        const tile = world && typeof world.getTile === 'function' && Number.isFinite(m.q) ? world.getTile(m.q, m.r) : null;
        const home = tile && tile.settlement;
        const p = home && home.folk ? Townsfolk.get(home.folk, m.id) : null;
        if (p) { Minstrelry._payPerson(world, home, p, amount); return; }
        const s = here || home;
        if (s && Economy.townPurse(s) != null) s.economy.gold = _c(s.economy.gold + amount);
    },

    dismiss(player, index) {
        const st = Minstrelry.state(player);
        const m = st.troupe.members.splice(index, 1)[0];
        return { success: !!m, text: m ? `${m.name} leaves the troupe.` : '' };
    },

    troupeQuality(player) {
        const T = _data().troupe || {};
        const ms = Minstrelry.state(player).troupe.members;
        let q = 0;
        for (const m of ms) q += _num(T.perMemberQuality, 0.07) * (0.6 + _num(m.skill, 0.5));
        return _clamp(q, 0, _num(T.maxQuality, 0.28));
    },

    /** Which plays your company can put on. */
    playsAvailable(player) {
        const n = Minstrelry.state(player).troupe.members.length + 1;
        return Object.entries(Minstrelry.plays()).map(([id, p]) => ({ id, def: p, ok: n >= _num(p.cast, 2), need: _num(p.cast, 2) }));
    },

    /** Stage a play. staging: 'earnest' | 'ribald' | 'pointed'. */
    stagePlay(player, world, s, playId, staging = 'earnest') {
        const T = _data().troupe || {};
        const st = Minstrelry.state(player);
        const play = Minstrelry.plays()[playId];
        if (!play) return { success: false, reason: 'No such play.' };
        if (st.troupe.members.length + 1 < _num(play.cast, 2)) return { success: false, reason: `It needs a cast of ${play.cast}.` };
        const day = _day(world);
        if (st.troupe.lastStaged && st.troupe.lastStaged.town === _sid(s) && day - st.troupe.lastStaged.day < 2) return { success: false, reason: 'They saw a play here but yesterday.' };
        if (!Minstrelry._apOk(player, 1)) return { success: false, reason: 'You have no hours left for it today.' };
        const cost = _num(T.cost, 10);
        if (_num(player.gold) < cost) return { success: false, reason: `Props and a stage cost ${cost}g.` };
        // the carpenter and the costumier are paid out of your purse
        const t = Minstrelry.teacher(world, s);
        player.gold = _c(player.gold - cost);
        Ledger.record(player, 'performing', -cost);
        if (t) Minstrelry._payPerson(world, s, t, cost);
        Minstrelry._spendAP(player, 1);
        const festival = Minstrelry.isFestival(world, s);
        const [lo, hi] = _arr(T.listeners).length ? T.listeners : [20, 45];
        const crowd = Math.round((lo + (hi - lo) * _h(_seed(world), _sid(s), day, 'playcrowd')) * (festival ? 1 : 0.4) * _num(({ village: 0.6, town: 1, city: 1.4, capital: 1.8 })[s.type], 1));
        const lvl = Minstrelry.bestLevel(player);
        let q = 0.3 + Minstrelry.troupeQuality(player) + lvl * 0.03 + (_num(player.charisma, 5) - 5) * 0.015 - (_num(play.difficulty, 1) - 1) * 0.04;
        q += staging === 'ribald' ? 0.08 : staging === 'pointed' && play.target ? 0.1 : 0;
        q += (Utils.random() - 0.5) * 0.2;
        q = _clamp(q, 0.05, 1);
        const wantTips = crowd * _num(T.tipPer, 2.4) * q * _num(play.crowd, 1);
        const paid = Minstrelry._draw(world, s, 'town', wantTips);
        const members = st.troupe.members;
        const share = members.length ? _c(paid * 0.5 * members.length / (members.length + 1)) : 0;
        if (share > 0) {
            for (const m of members) Minstrelry._payMember(world, m, _c(share / members.length), s);
        }
        const mine = _c(paid - share);
        if (mine > 0) { player.gold = _c(player.gold + mine); Ledger.record(player, 'performing', mine); }
        const stars = Minstrelry.stars(q);
        player.renown = _num(player.renown) + stars * 0.5;
        st.troupe.plays[playId] = _num(st.troupe.plays[playId]) + 1;
        st.troupe.lastStaged = { town: _sid(s), day };
        st.stats.plays++;
        const consequences = Minstrelry._playConsequences(player, world, s, play, playId, staging, q);
        for (const m of members) m.skill = Math.min(0.95, Math.round((_num(m.skill, 0.5) + 0.01) * 100) / 100);
        Minstrelry._log(player, day, `${play.name} at ${s.name}: ${stars} stars, ${Utils.formatGold(mine)}g to you.`);
        return {
            success: true, quality: q, stars, crowd, paid, mine, share, consequences,
            text: `${play.icon} ${play.name} before ${crowd}: ${'★'.repeat(stars)}${'☆'.repeat(4 - stars)}. ${paid > 0 ? `The hat came to ${Utils.formatGold(paid)}g; ${Utils.formatGold(mine)}g is yours.` : 'The hat came back empty.'}${consequences.map(c => ' ' + c.text).join('')}`,
        };
    },

    _playConsequences(player, world, s, play, playId, staging, q) {
        const out = [];
        const k = Minstrelry._lord(world, s);
        const day = _day(world);
        const faithId = k && k.religion && k.religion.faithId;
        if (_num(play.church) && faithId) {
            const d = Devotion._addStanding(player, faithId, Math.round(_num(play.church) * 40 * q));
            if (d) out.push({ kind: 'church', text: d > 0 ? 'The clergy hear it was a godly show.' : 'The clergy hear what was said.' });
        }
        if (play.target) {
            const mult = staging === 'pointed' ? 1.4 : staging === 'earnest' ? 0.7 : 1;
            const offended = _h(_seed(world), 'offence', _sid(s), day, playId) < _num(play.offence, 0.5) * mult;
            // the louder it landed, the farther it travels
            if (offended && k) {
                const fine = Math.min(_num(player.gold), _num(play.fine, 40));
                if (fine > 0) { player.gold = _c(player.gold - fine); Ledger.record(player, 'performing', -fine); k.treasury = _c(_num(k.treasury) + fine); }
                if (player.reputation) player.reputation[k.id] = _num(player.reputation[k.id]) + _num(play.regard, -5);
                if (play.target === 'lord') {
                    Underworld.addHeat(player, k.id, 6, world);
                    out.push({ kind: 'lord', text: `The lord's reeve fines you ${Utils.formatGold(fine)}g and the watch has your name.` });
                } else {
                    const ins = player.inquisition && typeof player.inquisition === 'object' ? player.inquisition : null;
                    if (!ins) player.inquisition = { summons: null, favour: {}, obstructions: 0, lastObstruct: -1e9, bribeRefused: -1e9, record: [], log: [] };
                    player.inquisition.mocked = day;
                    if (faithId) Devotion._addStanding(player, faithId, -Math.round(_num(play.heresy, 0.25) * 40));
                    out.push({ kind: 'church', text: `The Church takes offence: you are fined ${Utils.formatGold(fine)}g, and the inquisitors will remember who played it.` });
                }
                const st = Minstrelry.state(player);
                st.troupe.members = st.troupe.members.filter(m => _h(_seed(world), 'cast', m.id, day) > 0.2);
            } else if (!offended) {
                out.push({ kind: 'safe', text: 'The crowd roars; no one in authority is watching.' });
                player.renown = _num(player.renown) + 0.5;
            }
        }
        return out;
    },

    // ── The day ──────────────────────────────────────────────────

    processDay(world, player = null) {
        const out = { notices: [] };
        if (!player || !player.minstrelry) return out;
        const day = _day(world);
        const st = Minstrelry.state(player);
        const B = _data().ballads || {};
        const T = _data().troupe || {};
        // ballads spread
        for (const b of st.ballads) {
            if (b.done) continue;
            if (day - _num(b.last) < _num(B.spreadEvery, 4)) continue;
            if (b.towns.length >= _num(B.maxTowns, 8)) { b.done = true; continue; }
            const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
            let best = null, bd = 1e9;
            const radius = _num(B.spreadRadius, 14);
            for (const v of views) {
                const t = world.getTile(v.q, v.r);
                const s = t && t.settlement;
                if (!s || b.towns.includes(_sid(s))) continue;
                const d = Hex.offsetDistance(b.pos.q, b.pos.r, v.q, v.r) + _h(b.id, _sid(s)) * 2;
                if (d <= radius && d < bd) { bd = d; best = { s, v }; }
            }
            b.last = day;
            if (!best) { b.done = true; continue; }
            b.towns.push(_sid(best.s)); b.names.push(best.s.name);
            b.pos = { q: best.v.q, r: best.v.r };
            Minstrelry._reach(player, world, b, best.s);
            if (b.towns.length === 3 || b.towns.length === 6) {
                out.notices.push({ icon: '🎶', title: b.kind === 'mock' ? 'A Cruel Song Travels' : 'Your Song Travels', text: Minstrelry.balladLine(b, best.s.name, player), type: b.kind === 'mock' ? 'warning' : 'info' });
            }
        }
        Minstrelry._rivalSongs(player, world, day, out.notices);
        // the troupe's wages, out of your purse into theirs
        const ms = st.troupe.members;
        if (ms.length) {
            const wage = _num(T.wagePerDay, 0.5);
            for (const m of ms.slice()) {
                const w = _c(wage);
                if (_num(player.gold) >= w) {
                    player.gold = _c(player.gold - w); Ledger.record(player, 'performing', -w);
                    Minstrelry._payMember(world, m, w);
                    m.missed = 0;
                } else {
                    m.missed = _num(m.missed) + 1;
                    if (m.missed >= _num(T.quitMissedDays, 6)) {
                        ms.splice(ms.indexOf(m), 1);
                        out.notices.push({ icon: '🎭', title: 'A Player Leaves', text: `${m.name} leaves your troupe: they have not been paid.`, type: 'warning' });
                    }
                }
            }
        }
        // a lord's retainer
        if (st.patron) {
            const P = _data().patronage || {};
            const k = world.getKingdom && world.getKingdom(st.patron.kingdom);
            if (!k || k.isAlive === false) st.patron = null;
            else if (day - _num(st.patron.lastPaid) >= _num(P.everyDays, 7)) {
                const wage = _c(_num(P.wagePerDay, 0.6) * _num(P.everyDays, 7) * (1 + Minstrelry.bestLevel(player) * 0.4));
                const rec = st.courts[st.patron.kingdom];
                if (rec && day - _num(rec.last) > 90) {
                    out.notices.push({ icon: '🎼', title: 'Dismissed', text: `${st.patron.name} has heard nothing from you in a season and has filled your place.`, type: 'warning' });
                    st.patron = null;
                } else {
                    const paid = Math.min(Utils.centsDown(_num(k.treasury)), wage);
                    if (paid > 0) {
                        k.treasury = _c(k.treasury - paid);
                        player.gold = _c(player.gold + paid); Ledger.record(player, 'performing', paid);
                    }
                    st.patron.lastPaid = day;
                }
            }
        }
        return out;
    },
};
