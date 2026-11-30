// ============================================
// HORSE RACES — the town's race meets
// ============================================
// A town of a size to hold one (data/horseRaces.json) has a meet every
// meetEvery days, on a day fixed by a hash of the town and the period (no
// dice, nothing to store until someone enters). In the days before it you
// may enter a horse of yours (fit, sound, grown) for a fee, and — only where
// Laws.gambling says gaming is lawful there — stake on any runner.
//
// The money is all real. Entry fees (yours, and each rival owner's out of
// their own purse) go into the pot, with a share of the town's own purse
// (never from an empty one); the first three home share it by the split and
// their owners are paid into their purses. Stakes go into the town's purse,
// the house; a winning stake is paid out of it at the odds, down to what it
// holds. The race itself is a hash of the meet and its runners: speed and
// stamina by the length of the course, the horse's schooling, fitness, tiredness
// and temper, and the luck of the day.
//
// State: settlement.raceMeet { day, kind, entries[], bets[] } (saved with the
// town) and player.livestock.races [{ q, r, day }] (the meets awaiting the
// player's horses). Resolved by `processDay` (called from systems/husbandry.js).

import { DataLoader } from '../core/dataLoader.js';
import { Hex } from '../core/hex.js';
import { Utils } from '../core/utils.js';
import { Livestock } from './livestock.js';
import { Horses } from './horses.js';
import { Laws } from './laws.js';
import { Ledger } from './ledger.js';
import { Townsfolk } from './townsfolk.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day, 0);
const RANK = { village: 0, town: 1, city: 2, capital: 3 };

export const HorseRaces = {
    config() {
        return (DataLoader.get && DataLoader.get('horseRaces')) || {};
    },

    /** Does this settlement hold meets? */
    holds(s) {
        const C = HorseRaces.config();
        return !!s && (RANK[s.type || 'village'] || 0) >= (RANK[C.minType || 'town'] || 1);
    },

    fee(s) {
        return _num((HorseRaces.config().fee || {})[s.type], 4);
    },

    /** The day of the meet of period `period` (a hash: no state). */
    meetDay(world, s, period) {
        const N = Math.max(5, _num(HorseRaces.config().meetEvery, 40));
        return period * N + Math.floor(Livestock.roll(Livestock.seed(world), s.q, s.r, 'meet', period) * N);
    },

    /** The next meet on or after `day`: { day, period, kind } or null where none is held. */
    next(world, s, day = _day(world)) {
        if (!HorseRaces.holds(s)) return null;
        const N = Math.max(5, _num(HorseRaces.config().meetEvery, 40));
        let period = Math.floor(day / N);
        let d = HorseRaces.meetDay(world, s, period);
        if (d < day) { period++; d = HorseRaces.meetDay(world, s, period); }
        const kinds = Object.keys(HorseRaces.config().kinds || { middle: 1 });
        const kind = kinds[Math.floor(Livestock.roll(Livestock.seed(world), s.q, s.r, 'kind', period) * kinds.length) % kinds.length];
        return { day: d, period, kind };
    },

    /** The record of a meet being entered (made on first entry), or null. */
    meetRecord(s, md = null) {
        const m = _obj(s && s.raceMeet);
        return m && (md == null || m.day === md.day) ? m : null;
    },

    /** The rivals of a meet: [{ id, owner, ownerId, name, strength }] (a hash; their fee out of their purse is taken at the race). */
    rivals(world, s, md) {
        const C = HorseRaces.config();
        const folk = s && s.folk;
        if (!folk || !Array.isArray(folk.people)) return [];
        const day = md.day;
        const fee = HorseRaces.fee(s);
        const size = Math.max(2, _num((C.field || {})[s.type], 5)) - 1;
        const pool = Townsfolk.residents(folk)
            .filter(p => p && p.role !== 'child' && Townsfolk.age(p, day) >= 16 && _num(p.purse) >= fee * _num(C.richMult, 6))
            .sort((a, b) => _num(b.purse) - _num(a.purse) || _num(a.id) - _num(b.id))
            .slice(0, size);
        const names = (Horses.config().names) || ['Bramble'];
        const seed = Livestock.seed(world);
        return pool.map(p => {
            const x = Livestock.roll(seed, p.id, 'race', md.day) * 2 - 1;
            return {
                id: `ai${p.id}`, ownerId: p.id, owner: `${p.first} ${p.last}`.trim(),
                name: names[Math.floor(Livestock.roll(seed, p.id, 'rname') * names.length) % names.length],
                strength: _r2(1 + x * _num(C.strengthSpread, 0.2)),
            };
        });
    },

    /** How a horse of yours would run this kind of course: its strength (1 is an even horse). */
    strength(a, kind) {
        const C = HorseRaces.config();
        const K = (C.kinds || {})[kind] || { speed: 0.5, stamina: 0.5 };
        Horses.ensure(a);
        const sp = _num(a.tr.speed, 1) * (1 + _num(a.skill && a.skill.racing) / 100 * 0.3);
        const st = _num(a.tr.stamina, 1) * (1 + _num(a.fit) / 100 * 0.25);
        const cond = (1 - _num(a.fat) / 220) * (0.6 + 0.4 * _num(a.hp, 100) / 100);
        return _r2((_num(K.speed) * sp + _num(K.stamina) * st) * cond);
    },

    _horseOf(player, ref) {
        if (!ref) return null;
        if (ref.mount) return player.mount && player.mount.horse ? player.mount.horse : null;
        for (const h of Livestock.state(player).herds) {
            const a = h.animals.find(x => x.id === ref.horseId && x.sp === 'horse');
            if (a) return a;
        }
        return null;
    },

    /** The runners as they stand: rivals and yours, with their chances and odds. */
    runners(world, player, s, md) {
        const C = HorseRaces.config();
        const m = HorseRaces.meetRecord(s, md);
        const out = HorseRaces.rivals(world, s, md).map(r => ({ ...r, mine: false }));
        for (const e of (m && m.entries) || []) {
            const a = e.mine ? HorseRaces._horseOf(player, e) : null;
            out.push({ id: e.id, owner: 'you', name: e.name, strength: a ? HorseRaces.strength(a, md.kind) : e.strength, mine: true, horseId: e.horseId });
        }
        const k = 6;
        const tot = out.reduce((t, r) => t + Math.pow(Math.max(0.05, r.strength), k), 0) || 1;
        for (const r of out) {
            r.chance = _r2(Math.pow(Math.max(0.05, r.strength), k) / tot);
            r.odds = _r2(Math.max(1.1, (1 / Math.max(0.02, r.chance)) * (1 - _num(C.houseCut, 0.12))));
        }
        return out.sort((a, b) => b.strength - a.strength || String(a.id).localeCompare(String(b.id)));
    },

    /** Is a bet lawful here? → { legal, why } (and there must be a purse to be the house). */
    bettingOk(world, s) {
        const g = Laws.gambling(world, s);
        if (!g.legal) return { legal: false, why: g.why };
        if (!(s.economy && _obj(s.economy))) return { legal: false, why: `${s.name} keeps no book to bet with.` };
        return { legal: true, why: '' };
    },

    /** The meets near the player (or a hex): [{ s, md, inDays, fee, open, mine, bets }]. */
    near(world, player, at = null, hexes = 8) {
        const q = at ? at.q : player.q;
        const r = at ? at.r : player.r;
        const views = world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
        const day = _day(world);
        const C = HorseRaces.config();
        const out = [];
        for (const v of views) {
            if (Hex.distance(q, r, v.q, v.r) > hexes) continue;
            const t = world.getTile(v.q, v.r);
            const s = t && t.settlement;
            if (!s || !HorseRaces.holds(s)) continue;
            const md = HorseRaces.next(world, s, day);
            if (!md) continue;
            const rec = HorseRaces.meetRecord(s, md);
            out.push({
                s, md, inDays: md.day - day, fee: HorseRaces.fee(s), open: md.day - day <= _num(C.noticeDays, 4),
                mine: rec ? rec.entries.filter(e => e.mine) : [], bets: rec ? rec.bets : [], dist: Hex.distance(q, r, s.q, s.r),
            });
        }
        return out.sort((a, b) => a.inDays - b.inDays || a.dist - b.dist);
    },

    /** Enter a horse of yours (`ref`: { horseId } or { mount: true }) at the town's next meet. */
    enter(world, player, s, ref) {
        const C = HorseRaces.config();
        const md = HorseRaces.next(world, s);
        if (!md) return { success: false, reason: `${s.name} holds no meets.` };
        const day = _day(world);
        if (md.day - day > _num(C.noticeDays, 4)) return { success: false, reason: `The entries open ${md.day - day - _num(C.noticeDays, 4)} days from now.` };
        if (Hex.distance(player.q, player.r, s.q, s.r) > 1) return { success: false, reason: 'Enter at the meet\'s town.' };
        const a = HorseRaces._horseOf(player, ref);
        if (!a) return { success: false, reason: 'No such horse.' };
        Horses.ensure(a);
        const why = Horses.unfit(a, day);
        if (why) return { success: false, reason: why };
        if (_num(a.fat) > _num(C.scratchFat, 55)) return { success: false, reason: `${a.name} is too tired to run.` };
        if (!ref.mount) {
            const herd = Livestock.state(player).herds.find(h => h.animals.includes(a));
            if (!herd || Hex.distance(herd.place.q, herd.place.r, s.q, s.r) > 3) return { success: false, reason: `${a.name} is kept too far from ${s.name} to be brought in.` };
        }
        let rec = HorseRaces.meetRecord(s, md);
        if (!rec) rec = s.raceMeet = { day: md.day, kind: md.kind, entries: [], bets: [] };
        if (rec.entries.some(e => e.mine)) return { success: false, reason: 'You have a horse entered already.' };
        const fee = HorseRaces.fee(s);
        if (_num(player.gold) < fee) return { success: false, reason: `The entry is ${Utils.formatGold(fee)}g.` };
        player.gold = _r2(_num(player.gold) - fee);
        Ledger.record(player, 'gambling', -fee);
        Livestock.book(player, 'entries', -fee, world);
        rec.entries.push({ id: `me${a.id}`, mine: true, horseId: a.id, mount: !!ref.mount, name: a.name, fee, strength: HorseRaces.strength(a, md.kind) });
        const st = Livestock.state(player);
        if (!Array.isArray(st.races)) st.races = [];
        if (!st.races.some(x => x.q === s.q && x.r === s.r && x.day === md.day)) st.races.push({ q: s.q, r: s.r, day: md.day });
        return { success: true, text: `${a.name} is entered at ${s.name} for ${Utils.formatGold(fee)}g: ${md.day - day} days to the meet, over ${(C.kinds[md.kind] || {}).name || 'the course'}.` };
    },

    /** Stake on a runner (a win bet), where gaming is lawful. */
    bet(world, player, s, runnerId, stake) {
        const C = HorseRaces.config();
        const md = HorseRaces.next(world, s);
        if (!md) return { success: false, reason: `${s.name} holds no meets.` };
        const ok = HorseRaces.bettingOk(world, s);
        if (!ok.legal) return { success: false, reason: ok.why };
        const day = _day(world);
        if (md.day - day > _num(C.noticeDays, 4)) return { success: false, reason: 'The book is not yet open.' };
        if (Hex.distance(player.q, player.r, s.q, s.r) > 1) return { success: false, reason: 'Bet at the meet\'s town.' };
        const amt = Math.floor(Math.max(1, Math.min(_num(stake, 1), _num(C.maxBet, 60))));
        if (_num(player.gold) < amt) return { success: false, reason: `You haven't ${amt}g.` };
        const run = HorseRaces.runners(world, player, s, md).find(r => r.id === runnerId);
        if (!run) return { success: false, reason: 'No such runner.' };
        let rec = HorseRaces.meetRecord(s, md);
        if (!rec) rec = s.raceMeet = { day: md.day, kind: md.kind, entries: [], bets: [] };
        player.gold = _r2(_num(player.gold) - amt);
        Livestock.purse(world, s, amt, 'raceBook');
        Ledger.record(player, 'gambling', -amt);
        Livestock.book(player, 'stakes', -amt, world);
        rec.bets.push({ runner: run.id, name: run.name, stake: amt, odds: run.odds });
        const st = Livestock.state(player);
        if (!Array.isArray(st.races)) st.races = [];
        if (!st.races.some(x => x.q === s.q && x.r === s.r && x.day === md.day)) st.races.push({ q: s.q, r: s.r, day: md.day });
        return { success: true, text: `You stake ${amt}g on ${run.name} at ${run.odds.toFixed(1)} to 1.` };
    },

    // ── The race ──────────────────────────────────────────

    /** Run a meet and settle every coin. → [{ icon, title, text, type }] */
    resolve(world, player, s, rec) {
        const C = HorseRaces.config();
        const notices = [];
        const md = { day: rec.day, kind: rec.kind };
        const seed = Livestock.seed(world);
        const fee = HorseRaces.fee(s);
        const econ = _obj(s.economy);
        // the field: rivals whose owners still have the fee, then yours
        const field = [];
        let pot = 0;
        for (const r of HorseRaces.rivals(world, s, md)) {
            const p = Townsfolk.get(s.folk, r.ownerId);
            if (!p || p.died != null || _num(p.purse) < fee) continue;
            p.purse = _r2(_num(p.purse) - fee);
            pot += fee;
            field.push({ ...r, p });
        }
        const mine = [];
        for (const e of rec.entries) {
            const a = HorseRaces._horseOf(player, e);
            pot += e.fee;
            if (!a || _num(a.lame) > 0 || a.ill || a.sick) {
                notices.push({ icon: '🏁', title: 'Scratched', text: `${e.name} could not run at ${s.name}: your entry of ${Utils.formatGold(e.fee)}g goes into the pot.`, type: 'warning' });
                continue;
            }
            const run = { id: e.id, owner: 'you', name: e.name, strength: HorseRaces.strength(a, md.kind), mine: true, a, e };
            field.push(run);
            mine.push(run);
        }
        const kindName = (C.kinds[md.kind] || {}).name || 'the course';
        if (field.length < 2) {
            // (no race: fees back to whoever paid them)
            for (const r of field) { if (r.p) r.p.purse = _r2(_num(r.p.purse) + fee); }
            for (const r of mine) { player.gold = _r2(_num(player.gold) + r.e.fee); Ledger.record(player, 'gambling', r.e.fee); Livestock.book(player, 'entries', r.e.fee, world); }
            if (mine.length) notices.push({ icon: '🏁', title: 'No Race', text: `Too few horses came to ${s.name}'s meet: your entry is returned.`, type: 'info' });
            HorseRaces._refundBets(world, player, s, rec, notices);
            return notices;
        }
        // the town's share of the pot
        if (econ) {
            const add = Math.min(_num(C.townMax, 60), Math.max(0, _num(econ.gold) - 100) * _num(C.townShare, 0.04));
            if (add > 0) { Livestock.purse(world, s, -add, 'raceMeet'); pot += add; }
        }
        pot = _r2(pot);
        // the running
        for (const r of field) {
            const temper = r.mine ? _num(r.a.tr.temper, 0.6) : 0.6;
            const h = Livestock.roll(seed, s.q, s.r, 'run', md.day, r.id) * 2 - 1;
            r.score = r.strength * (1 + _num(C.luck, 0.16) * h * (1.4 - temper));
        }
        const order = field.slice().sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
        // the prizes: each place a share of the pot, the first the remainder
        const split = C.prizeSplit || [0.6, 0.25, 0.15];
        const prizes = order.map((_, i) => (i < split.length ? _r2(pot * split[i]) : 0));
        prizes[0] = _r2(pot - prizes.slice(1).reduce((t, v) => t + v, 0));
        order.forEach((r, i) => {
            const prize = prizes[i];
            if (!(prize > 0)) return;
            if (r.mine) {
                player.gold = _r2(_num(player.gold) + prize);
                Ledger.record(player, 'gambling', prize);
                Livestock.book(player, 'prizes', prize, world);
            } else if (r.p) r.p.purse = _r2(_num(r.p.purse) + prize);
        });
        const winner = order[0];
        for (const r of mine) {
            const place = order.indexOf(r) + 1;
            const a = r.a;
            a.runs = _num(a.runs) + 1;
            a.fat = Math.min(100, _num(a.fat) + _num(C.runFatigue, 45));
            a.skill = a.skill || {};
            a.skill.racing = _r2(Math.min(100, _num(a.skill.racing) + _num(C.runXp, 2.5) + (place === 1 ? _num(C.winXp, 3) : 0)));
            if (place === 1) a.wins = _num(a.wins) + 1;
            if (r.e.mount && player.mount) player.mount.fatigue = a.fat;
            let text = `${a.name} finished ${HorseRaces._ord(place)} of ${field.length} over ${kindName} at ${s.name}${prizes[place - 1] > 0 ? ` and wins ${Utils.formatGold(prizes[place - 1])}g` : ''}.`;
            if (Utils.random() < _num(C.fall, 0.02) * (1.3 - _num(a.tr.temper, 0.6))) {
                a.lame = Utils.randInt(5, 11);
                if (r.e.mount && player.mount) player.mount.lame = a.lame;
                text += ` It came down at the last and is lame.`;
            }
            Horses.refresh(a);
            notices.push({ icon: '🏁', title: place === 1 ? 'A Winning Horse' : 'The Meet', text, type: place === 1 ? 'success' : 'info' });
        }
        if (!mine.length) notices.push({ icon: '🏁', title: 'The Meet', text: `${winner.name} won ${s.name}'s meet.`, type: 'info' });
        // the book
        for (const b of rec.bets) {
            if (b.runner === winner.id) {
                const pay = Math.floor(b.stake * b.odds);
                const have = econ ? Math.max(0, _num(econ.gold)) : 0;
                const got = Math.min(pay, Math.floor(have));
                if (got > 0) { Livestock.purse(world, s, -got, 'raceBook'); player.gold = _r2(_num(player.gold) + got); Ledger.record(player, 'gambling', got); Livestock.book(player, 'winnings', got, world); }
                notices.push({ icon: '💰', title: 'A Winning Stake', text: `${b.name} won: your ${b.stake}g pays ${Utils.formatGold(got)}g${got < pay ? ` (the book held no more)` : ''}.`, type: 'success' });
            } else {
                notices.push({ icon: '🎲', title: 'A Losing Stake', text: `${b.name} lost: your ${b.stake}g is gone to the book.`, type: 'info' });
            }
        }
        return notices;
    },

    _refundBets(world, player, s, rec, notices) {
        for (const b of rec.bets) {
            const econ = _obj(s.economy);
            const got = Math.min(b.stake, econ ? Math.floor(Math.max(0, _num(econ.gold))) : 0);
            if (got > 0) { Livestock.purse(world, s, -got, 'raceBook'); player.gold = _r2(_num(player.gold) + got); Ledger.record(player, 'gambling', got); Livestock.book(player, 'stakes', got, world); }
            notices.push({ icon: '💰', title: 'Stake Returned', text: `The meet at ${s.name} was not run: your ${b.stake}g is returned.`, type: 'info' });
        }
    },

    _ord(n) {
        return n === 1 ? 'first' : n === 2 ? 'second' : n === 3 ? 'third' : `${n}th`;
    },

    /** Run every meet awaiting the player's horses whose day has come. → { notices } */
    processDay(world, player) {
        const notices = [];
        const st = Livestock.state(player);
        if (!Array.isArray(st.races) || !st.races.length) return { notices };
        const day = _day(world);
        const keep = [];
        for (const w of st.races) {
            if (w.day > day) { keep.push(w); continue; }
            const t = world && typeof world.getTile === 'function' ? world.getTile(w.q, w.r) : null;
            const s = t && t.settlement;
            const rec = s && _obj(s.raceMeet);
            if (!rec || rec.day !== w.day) continue;
            for (const n of HorseRaces.resolve(world, player, s, rec)) notices.push(n);
            delete s.raceMeet;
        }
        st.races = keep;
        return { notices };
    },
};
