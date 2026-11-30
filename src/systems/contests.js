// ============================================
// CONTESTS — wrestling, archery, races, stones, the popinjay, cooks,
// brewers, reapers, bards, and the board
// ============================================
// A town holds contests on its festival days (a fair, the first day of a
// season: world/pitRing.js nightOf), and a game of tafl or merels is always
// to be had in a tavern. Each has an entry fee, a prize pool of the entry
// fees plus what the host (the town's purse, or the lord's treasury) puts
// up — nothing from nowhere — and a short resolution of three rounds: the
// field draws a situation, you pick a tactic, your stat steadies the hand,
// the tactic that answers the situation lifts you. The locals who enter pay
// out of their own purses and take their winnings into them. Rival
// champions are named and return, trained. Ribbons and titles are kept.
//
// State: player.contests (saved); a town's champions on settlement.contests.
// Content: data/contests.json. Randomness from Utils.random or hashes.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { PitRing } from '../world/pitRing.js';
import { Townsfolk } from './townsfolk.js';
import { Ledger } from './ledger.js';
import { Minstrelry } from './minstrelry.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _arr = (v) => (Array.isArray(v) ? v : []);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _c = (v) => Utils.cents(v);
const _day = (world) => Math.floor(_num(world && world.day));
const _seed = (world) => (world && world.generationParams && world.generationParams.seed) || 0;
const _sid = (s) => (s && s.id != null ? String(s.id) : s && Number.isFinite(s.q) ? `${s.q}_${s.r}` : String((s && s.name) || '?'));
const RANK = { village: 0, town: 1, city: 2, capital: 3 };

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
    return (DataLoader.get && DataLoader.get('contests')) || (DataLoader._gamedata && DataLoader._gamedata.contests) || {};
}

export const Contests = {
    data: _data,
    config() { return _obj(_data().config) || {}; },
    defs() { return _obj(_data().contests) || {}; },
    def(id) { return Contests.defs()[id] || null; },

    state(player) {
        if (!player) return null;
        let st = player.contests;
        if (!_obj(st)) st = player.contests = {};
        if (!Array.isArray(st.ribbons)) st.ribbons = [];
        if (!_obj(st.titles)) st.titles = {};
        if (!_obj(st.rivals)) st.rivals = {};
        if (!_obj(st.ladder)) st.ladder = {};
        if (!_obj(st.entered)) st.entered = { day: -1, n: 0, keys: [] };
        if (!_obj(st.stats)) st.stats = { entered: 0, won: 0, earned: 0 };
        if (st.active === undefined) st.active = null;
        return st;
    },

    serialize(player) { return player && player.contests ? JSON.parse(JSON.stringify(player.contests)) : null; },
    loadState(player) { if (player && player.contests) Contests.state(player); },

    // ── What is on ───────────────────────────────────────────────

    /** The town's festival today: 'fair' | 'feast' | null. */
    festival(world, s) {
        const n = PitRing.nightOf(s, _day(world));
        return n && n.fight && (n.why === 'fair' || n.why === 'feast') ? n.why : null;
    },

    /** The contests a festival day brings to a town: two or three, by hash. */
    programme(world, s, day = _day(world)) {
        const why = Contests.festival(world, s);
        if (!why) return [];
        const season = (world && world.season) || null;
        const rank = RANK[s.type] != null ? RANK[s.type] : 0;
        const pool = Object.entries(Contests.defs()).filter(([, d]) => !d.board && d.festival
            && rank >= (RANK[d.minRank] || 0)
            && (!d.season || !season || d.season.includes(season)));
        const n = rank >= 2 ? 3 : 2;
        const keyed = pool.map(([id]) => ({ id, h: _h(_seed(world), _sid(s), day, id) })).sort((a, b) => a.h - b.h);
        return keyed.slice(0, n).map(k => k.id);
    },

    boardGames() { return Object.entries(Contests.defs()).filter(([, d]) => d.board).map(([id]) => id); },

    // ── Entrants ─────────────────────────────────────────────────

    _stat(player, key) {
        switch (key) {
            case 'music': return Minstrelry.bestLevel(player);
            case 'combat': return _num(player.skills && player.skills.combat);
            case 'cooking': case 'brewing': case 'farming': return _num(player.skills && player.skills[key], _num(player.intelligence, 5) * 0.5);
            default: return _num(player[key], 5);
        }
    },

    /** Your standing in a contest, 0..1. */
    skillOf(player, def) {
        const C = Contests.config();
        const stats = _arr(def.stat), mix = _arr(def.statMix);
        let v = 0;
        stats.forEach((k, i) => { v += Contests._stat(player, k) * _num(mix[i], 1 / stats.length); });
        return _clamp(_num(C.statBase, 0.22) + v * _num(C.statPer, 0.055), 0, 1);
    },

    /** Named rival champion of a contest; trains on every loss, returns after. */
    rival(player, world, contestId, create = true) {
        const st = Contests.state(player);
        const C = Contests.config();
        let r = st.rivals[contestId];
        if (!r && create) {
            const N = C.names || {};
            const f = _arr(N.first), l = _arr(N.last);
            const [lo, hi] = _arr((C.rival || {}).skill).length ? C.rival.skill : [0.58, 0.72];
            r = st.rivals[contestId] = {
                name: `${f[Math.floor(_h(_seed(world), 'rn', contestId) * f.length)] || 'Osric'} ${l[Math.floor(_h(_seed(world), 'rl', contestId) * l.length)] || 'the Red'}`,
                skill: Math.round((lo + (hi - lo) * _h(_seed(world), 'rs', contestId)) * 1000) / 1000,
                wins: 0, beaten: 0, last: -1e9,
            };
        }
        return r || null;
    },

    _entrants(player, world, s, id, def, day) {
        const C = Contests.config();
        const out = [];
        const [nlo, nhi] = _arr(C.entrants).length ? C.entrants : [4, 6];
        const n = Math.round(nlo + (nhi - nlo) * _h(_seed(world), _sid(s), day, id, 'n'));
        const res = s.folk ? Townsfolk.residents(s.folk).filter(p => p.died == null && Townsfolk.age(p, day) >= 16 && Townsfolk.age(p, day) <= 50) : [];
        const ordered = res.map(p => ({ p, h: _h(_seed(world), _sid(s), day, id, p.id) })).sort((a, b) => a.h - b.h).slice(0, n);
        const [slo, shi] = _arr(C.localSkill).length ? C.localSkill : [0.28, 0.62];
        for (const { p } of ordered) {
            const sk = slo + (shi - slo) * _h(_seed(world), 'sk', id, p.id);
            out.push({ id: p.id, name: Townsfolk.name(p), skill: sk, local: true, pts: 0 });
        }
        return out;
    },

    // ── Entering ─────────────────────────────────────────────────

    canEnter(player, world, s, id) {
        const def = Contests.def(id);
        const st = Contests.state(player);
        if (!def) return { ok: false, why: 'No such contest.' };
        if (!def.board) {
            if (!Contests.programme(world, s).includes(id)) return { ok: false, why: 'Not held here today.' };
        }
        if (def.needsGuild && !Minstrelry.state(player).guild) return { ok: false, why: 'Only members of the minstrels\' gild may enter.' };
        const day = _day(world);
        if (st.entered.day !== day) st.entered = { day, n: 0, keys: [] };
        const key = `${_sid(s)}|${id}`;
        if (!def.board && st.entered.keys.includes(key)) return { ok: false, why: 'You have already entered today.' };
        if (st.entered.n >= _num(Contests.config().dayCapEntries, 2) + (def.board ? 2 : 0)) return { ok: false, why: 'You are spent for the day.' };
        const ap = _num(Contests.config().apCost, 1);
        if (_num(player.actionPoints) < ap) return { ok: false, why: 'You have no hours left for it today.' };
        if (def.bring) {
            for (const [g, q] of Object.entries(def.bring)) {
                if (_num(player.inventory && player.inventory[g]) < q) return { ok: false, why: `You must bring ${q} ${g.replace(/_/g, ' ')} to enter.` };
            }
        }
        const fee = Contests.fee(world, s, def);
        if (_num(player.gold) < fee) return { ok: false, why: `The entry fee is ${Utils.formatGold(fee)}g.` };
        return { ok: true, fee };
    },

    fee(world, s, def) {
        if (def.board) return 0;
        return _c(_num(def.fee));
    },

    /** The board-game ladder: the opponent you face is your rung's. */
    rung(player, ladderKey) {
        const st = Contests.state(player);
        const L = (Contests.config().ladder || {})[ladderKey] || [];
        const rec = st.ladder[ladderKey] || (st.ladder[ladderKey] = { rung: 0, wins: 0, played: 0 });
        return { rec, opp: L[Math.min(rec.rung, L.length - 1)] || null, top: rec.rung >= L.length - 1, rungs: L.length };
    },

    begin(player, world, s, id) {
        const def = Contests.def(id);
        const chk = Contests.canEnter(player, world, s, id);
        if (!chk.ok) return { success: false, reason: chk.why };
        const st = Contests.state(player);
        const C = Contests.config();
        const day = _day(world);
        const sess = { id, town: _sid(s), townName: s.name, day, round: 0, picks: [], lines: [], situations: [], board: !!def.board };
        // The pool: the entry fees plus the host's purse
        sess.fee = chk.fee;
        sess.pool = 0;
        sess.entrants = [];
        if (def.board) {
            const r = Contests.rung(player, def.ladderKey);
            if (!r.opp) return { success: false, reason: 'No one will play.' };
            const stake = _num(r.opp.stake);
            // the opponent is a real townsperson, who stakes from his own purse
            const res = s.folk ? Townsfolk.residents(s.folk).filter(p => p.died == null && Townsfolk.age(p, day) >= 14) : [];
            const opp = res.length ? res.map(p => ({ p, h: _h(_seed(world), _sid(s), day, id, 'o', p.id) })).sort((a, b) => a.h - b.h)[0].p : null;
            let theirs = 0;
            if (opp) { Townsfolk.purse(s.folk, opp, world); theirs = Math.min(stake, Utils.centsDown(_num(opp.purse))); }
            const mine = Math.min(stake, _num(player.gold), theirs);
            player.gold = _c(player.gold - mine);
            if (opp) opp.purse = _c(_num(opp.purse) - mine);
            sess.stake = mine;
            sess.pool = _c(mine * 2);
            sess.entrants = [{ id: opp ? opp.id : null, name: opp ? `${Townsfolk.name(opp)}, ${r.opp.name}` : r.opp.name, skill: r.opp.skill, local: true, pts: 0 }];
            sess.ladder = def.ladderKey;
            if (mine > 0) Ledger.record(player, 'contests', -mine);
        } else {
            sess.entrants = Contests._entrants(player, world, s, id, def, day);
            // the locals' fees come from their purses; those who cannot pay do not enter
            const paying = [];
            for (const e of sess.entrants) {
                const p = s.folk ? Townsfolk.get(s.folk, e.id) : null;
                if (!p) continue;
                Townsfolk.purse(s.folk, p, world);
                if (_num(p.purse) >= sess.fee) { p.purse = _c(p.purse - sess.fee); sess.pool = _c(sess.pool + sess.fee); paying.push(e); }
            }
            sess.entrants = paying;
            player.gold = _c(player.gold - sess.fee);
            Ledger.record(player, 'contests', -sess.fee);
            sess.pool = _c(sess.pool + sess.fee);
            // a rival champion who has come for it
            const R = C.rival || {};
            const rv = Contests.rival(player, world, id);
            if (rv && (rv.last < 0 || day - rv.last >= _num(R.returnDays, 120)) && _h(_seed(world), 'rvcome', _sid(s), day, id) < _num(R.chance, 0.5)) {
                sess.entrants.push({ id: null, name: rv.name, skill: rv.skill, rival: true, pts: 0 });
            }
            // the host's purse: the town's, drawn for real
            const host = _c(_num(def.hostPurse) * _num((C.townMult || {})[s.type], 1));
            const drawn = host > 0 ? Economy.drawTown(s, host) : 0;
            sess.host = drawn;
            sess.pool = _c(sess.pool + drawn);
        }
        if (def.bring) for (const [g, q] of Object.entries(def.bring)) player.inventory[g] = _num(player.inventory[g]) - q;
        player.actionPoints = _num(player.actionPoints) - _num(C.apCost, 1);
        if (st.entered.day !== day) st.entered = { day, n: 0, keys: [] };
        st.entered.n++;
        if (!def.board) st.entered.keys.push(`${_sid(s)}|${id}`);
        st.stats.entered++;
        // the three situations, drawn up front (the situations are shown one round at a time)
        const sits = _arr(def.situations);
        for (let i = 0; i < _arr(def.rounds).length; i++) sess.situations.push(sits[Math.floor(Utils.random() * sits.length)].tag);
        sess.pts = 0;
        st.active = sess;
        return { success: true, session: sess };
    },

    /** The round now to be played: { title, text, choices }. */
    current(player) {
        const st = Contests.state(player);
        const sess = st.active;
        if (!sess) return null;
        const def = Contests.def(sess.id);
        const tag = sess.situations[sess.round];
        const sit = _arr(def.situations).find(x => x.tag === tag) || def.situations[0];
        return { title: def.rounds[sess.round], text: sit.text, tag, choices: def.choices, round: sess.round, rounds: def.rounds.length };
    },

    /** Round score for the player (0..1.3): stat, tactic against the situation, a risk's swing. */
    roundScore(base, choice, tag, rng = Utils.random) {
        const C = Contests.config();
        let s = base;
        if (_arr(choice.good).includes(tag)) s += _num(C.good, 0.17);
        else if (_arr(choice.bad).includes(tag)) s -= _num(C.bad, 0.1);
        s += (rng() - 0.5) * 2 * _num(choice.risk, 0.08);
        return _clamp(s, 0, 1.3);
    },

    choose(player, world, s, choiceId) {
        const st = Contests.state(player);
        const sess = st.active;
        if (!sess) return { success: false, reason: 'You are not in a contest.' };
        const def = Contests.def(sess.id);
        const choice = _arr(def.choices).find(c => c.id === choiceId);
        if (!choice) return { success: false, reason: 'No such tactic.' };
        const C = Contests.config();
        const tag = sess.situations[sess.round];
        const base = Contests.skillOf(player, def);
        const mine = Contests.roundScore(base, choice, tag);
        // the field: each entrant's skill and a noise
        const noise = _num(C.noise, 0.12);
        const scores = sess.entrants.map(e => ({ e, v: e.skill + (Utils.random() - 0.5) * 2 * noise }));
        scores.push({ e: null, v: mine });
        scores.sort((a, b) => b.v - a.v);
        const beat = scores.findIndex(x => x.e === null);
        sess.entrants.forEach(e => { const f = scores.find(x => x.e === e); e.pts = _num(e.pts) + f.v; });
        sess.pts = _num(sess.pts) + mine;
        const good = _arr(choice.good).includes(tag);
        const bad = _arr(choice.bad).includes(tag);
        const line = `${def.rounds[sess.round]}: ${choice.label}. ${good ? 'It was the right answer.' : bad ? 'It was the wrong answer for this.' : 'It held up.'} You placed ${beat + 1}${['st', 'nd', 'rd'][beat] || 'th'} of ${scores.length}.`;
        sess.lines.push(line);
        sess.round++;
        if (player.needs && typeof player.needs.energy === 'number') player.needs.energy = Math.max(0, player.needs.energy - _num(C.fatigue, 4) * 0.4);
        if (sess.round >= def.rounds.length) return Contests.settle(player, world, s);
        return { success: true, done: false, line, session: sess };
    },

    // ── The result ───────────────────────────────────────────────

    _titleText(def, s, kind) {
        return kind === 'champion' ? `Champion of ${s.name} ${def.name.replace(/^The |^Shooting at the /, '').toLowerCase()}` : `${def.name}, ${s.name}`;
    },

    settle(player, world, s) {
        const st = Contests.state(player);
        const sess = st.active;
        const def = Contests.def(sess.id);
        const C = Contests.config();
        const day = _day(world);
        const rows = sess.entrants.map(e => ({ e, pts: _num(e.pts) }));
        rows.push({ e: null, pts: sess.pts });
        rows.sort((a, b) => b.pts - a.pts);
        const place = rows.findIndex(r => r.e === null) + 1;
        const shares = sess.board ? [1] : _arr(C.placeShares);
        let prize = 0;
        const pool = _num(sess.pool);
        const lines = [];
        rows.forEach((r, i) => {
            const share = _num(shares[i]);
            if (!(share > 0)) return;
            const amt = _c(pool * share);
            if (r.e === null) { prize = amt; return; }
            const p = r.e.local && s.folk ? Townsfolk.get(s.folk, r.e.id) : null;
            if (p) Minstrelry._payPerson(world, s, p, amt);
            else if (!r.e.local && s.economy && Number.isFinite(s.economy.gold)) s.economy.gold = _c(s.economy.gold + amt);
            // (a travelling champion's winnings go back into the town's purse: the coin is never created or lost)
        });
        if (prize > 0) { player.gold = _c(player.gold + prize); Ledger.record(player, 'contests', prize); }
        const won = place === 1;
        const R = C.renown || {};
        const rv = !sess.board ? Contests.rival(player, world, sess.id, false) : null;
        const faced = rv && sess.entrants.some(e => e.rival);
        let text = '';
        const rec = { contest: sess.id, name: def.name, icon: def.icon, town: s.name, day, place, of: rows.length, prize };
        st.ribbons.unshift(rec);
        if (st.ribbons.length > 40) st.ribbons.length = 40;
        if (sess.board) {
            const r = Contests.rung(player, sess.ladder);
            r.rec.played++;
            if (won) {
                r.rec.wins++;
                if (r.rec.wins >= _num((C.ladder || {}).winsToRise, 2) && !r.top) { r.rec.rung++; r.rec.wins = 0; text += ' You have climbed a rung of the ladder: the next opponent is stronger.'; }
            } else if (r.rec.wins > 0) r.rec.wins--;
            player.renown = _num(player.renown) + (won ? 0.5 : 0.1);
            text = `${won ? 'You win the game' : 'You lose the game'}${prize > 0 ? ` and ${Utils.formatGold(prize)}g with it` : ''}.${text}`;
        } else {
            player.renown = _num(player.renown) + (won ? _num(R.win, 2.5) : place <= 3 ? _num(R.place, 1) : 0);
            text = `You placed ${place} of ${rows.length}${prize > 0 ? ` and took ${Utils.formatGold(prize)}g of the ${Utils.formatGold(pool)}g pool` : ''}.`;
            if (won) {
                const key = `${_sid(s)}|${sess.id}`;
                const t = st.titles[key] || (st.titles[key] = { town: s.name, contest: sess.id, wins: 0, first: day });
                t.wins++; t.last = day;
                if (t.wins === 1) { text += ` You are now ${Contests._titleText(def, s, 'champion')}.`; player.renown += _num(R.champion, 3); }
                const ch = s.contests || (s.contests = {});
                ch[sess.id] = { name: player.name || 'you', player: true, day };
                st.stats.won++;
            }
            if (faced) {
                const RR = C.rival || {};
                rv.last = day;
                const rvPlace = rows.findIndex(r => r.e && r.e.rival) + 1;
                if (place < rvPlace) { rv.beaten++; rv.skill = Math.min(_num(RR.maxSkill, 0.95), _c(rv.skill + _num(RR.trainOnLoss, 0.045))); text += ` You beat ${rv.name}; he will return, trained harder.`; player.renown += _num(R.rivalBeaten, 2); }
                else { rv.wins++; rv.skill = Math.min(_num(RR.maxSkill, 0.95), _c(rv.skill + _num(RR.growOnWin, 0.03))); text += ` ${rv.name} beat you.`; }
            }
        }
        st.stats.earned = _c(_num(st.stats.earned) + prize);
        if (!sess.board) {
            // the town remembers who ran it (the NPC pass skips a contest the player settled today)
            const rn = s.contests || (s.contests = {});
            rn.ran = _obj(rn.ran) || {};
            rn.ran[sess.id] = day;
            if (!won) {
                const top = rows[0];
                if (top && top.e) rn[sess.id] = { name: top.e.name, rival: !!top.e.rival, day };
            }
        }
        const out = { success: true, done: true, place, of: rows.length, prize, won, text, lines: sess.lines.slice(), ribbon: rec, standings: rows.map(r => ({ name: r.e ? r.e.name : 'You', pts: Math.round(r.pts * 100) / 100, rival: !!(r.e && r.e.rival) })) };
        st.active = null;
        return out;
    },

    abandon(player) { const st = Contests.state(player); st.active = null; },

    // ── Records ──────────────────────────────────────────────────

    /** "Champion of Oakham archery" and the like. */
    titles(player) {
        const st = Contests.state(player);
        return Object.values(st.titles).map(t => {
            const def = Contests.def(t.contest) || { name: t.contest };
            return `${Contests._titleText(def, { name: t.town }, 'champion')}${t.wins > 1 ? ` (${t.wins} times)` : ''}`;
        });
    },

    // ── The day: the towns hold their contests whoever is watching ──

    processDay(world, player = null) {
        const out = { notices: [] };
        if (!world || typeof world.getSettlementViews !== 'function') return out;
        const day = _day(world);
        for (const v of world.getSettlementViews()) {
            const t = world.getTile(v.q, v.r);
            const s = t && t.settlement;
            if (!s || s.inKind || !s.folk) continue;
            const prog = Contests.programme(world, s, day);
            if (!prog.length) continue;
            const id = prog[0];
            const def = Contests.def(id);
            const ch = s.contests || (s.contests = {});
            const ran = _obj(ch.ran) || (ch.ran = {});
            if (ran[id] === day) continue;
            ran[id] = day;
            const res = Townsfolk.residents(s.folk).filter(p => p.died == null && Townsfolk.age(p, day) >= 16 && Townsfolk.age(p, day) <= 50);
            if (res.length < 2) continue;
            const C = Contests.config();
            const fee = _c(_num(def.fee));
            // the locals' fees from their purses, the town's from its purse, the pool to the winners
            const field = res.map(p => ({ p, v: _h(_seed(world), 'npc', _sid(s), day, id, p.id) })).sort((a, b) => b.v - a.v).slice(0, 5);
            let pool = 0;
            const paying = [];
            for (const f of field) {
                Townsfolk.purse(s.folk, f.p, world);
                if (_num(f.p.purse) >= fee) { f.p.purse = _c(f.p.purse - fee); pool = _c(pool + fee); paying.push(f); }
            }
            if (paying.length < 2) { for (const f of paying) f.p.purse = _c(f.p.purse + fee); continue; }
            pool = _c(pool + Economy.drawTown(s, _c(_num(def.hostPurse) * _num((C.townMult || {})[s.type], 1))));
            const shares = _arr(C.placeShares);
            paying.forEach((f, i) => {
                const share = _num(shares[i]);
                if (share > 0) f.p.purse = _c(f.p.purse + _c(pool * share));
            });
            // (any rounding dust stays in the town)
            const paid = paying.slice(0, shares.length).reduce((a, f, i) => a + _c(pool * _num(shares[i])), 0);
            const dust = _c(pool - paid);
            if (dust > 0 && Economy.townPurse(s) != null) s.economy.gold = _c(s.economy.gold + dust);
            ch[id] = { name: Townsfolk.name(paying[0].p), id: paying[0].p.id, day };
        }
        return out;
    },
};
