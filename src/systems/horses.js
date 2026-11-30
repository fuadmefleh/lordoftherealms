// ============================================
// HORSES — each horse a creature of its own blood, schooling and health
// ============================================
// The horses of the player's herds (systems/livestock.js) are individuals:
//
//   blood     traits (speed, stamina, carry, size, temper), a coat, a name, a
//             sire and dam, a line (the founding sire's name) and a generation.
//             A bought or founding horse's traits are a hash of its id (no
//             dice); a foal's are its parents' mean pulled a little to the
//             breed's, with a small noise or, now and then, a mutation;
//             close kin breed weak (data/horses.json genetics).
//   schooling a skill 0..100 in each discipline (riding, packing, war, plough,
//             racing): a session a day, an oats ration, a tire, a risk of
//             injury; untrained skill fades. A saddled horse gives its
//             rider its pace, stamina and load (player.mount.pace /
//             endurance / loadMul, read by core/travelModes.js and
//             core/inventory.js).
//   body      fatigue, fitness, hoof wear (a farrier — a smith of the town,
//             paid into his own purse, with your horseshoes sparing him iron),
//             lameness, colic (treated by the farrier-healer for a fee).
//   worth     a price multiplier from its traits, schooling and wins: read by
//             the market, the stable's asking price and the sale of a horse.
//   oats      a working horse, a mare in foal and a growing foal eat grain:
//             the herd's bin first (herd.bin.oats, stocked from your packs),
//             then bought at the town (its food store down, the coin to its
//             purse). Hay and grass are the herd's fodder (livestock.js).
//
// Mares conceive and foal through systems/husbandry.js (gestation), which
// asks `foalOf` for the blood. A foal is born of a mare: nothing from nowhere.
// No globals; draws Utils.random in the day's herd stream; hashes elsewhere.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { PlayerInventory } from '../core/inventory.js';
import { Livestock } from './livestock.js';
import { Ledger } from './ledger.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day, 0);
const TRAITS = ['speed', 'stamina', 'carry', 'size', 'temper'];

export const Horses = {
    config() {
        return (DataLoader.get && DataLoader.get('horses')) || {};
    },

    _t(id) {
        return _obj((Horses.config().traits || {})[id]) || { min: 0.7, max: 1.4, mean: 1, spread: 0.15 };
    },

    // ── Blood ─────────────────────────────────────────────

    /** Give a horse its blood, if it has none yet (a hash of its id: no dice drawn). Returns it. */
    ensure(a) {
        if (!a || a.tr) return a;
        const C = Horses.config();
        a.tr = {};
        for (const k of TRAITS) {
            const T = Horses._t(k);
            const x = Livestock.roll(a.id, 'tr', k) + Livestock.roll(a.id, 'tr2', k) - 1; // −1..1, centred
            a.tr[k] = _r2(_clamp(_num(T.mean, 1) + x * _num(T.spread, 0.15), _num(T.min), _num(T.max)));
        }
        const coats = C.coats || ['bay'];
        if (!a.coat) a.coat = coats[Math.floor(Livestock.roll(a.id, 'coat') * coats.length) % coats.length];
        if (!a.name) {
            const names = C.names || ['Bramble'];
            a.name = names[Math.floor(Livestock.roll(a.id, 'name') * names.length) % names.length];
        }
        if (!_obj(a.skill)) a.skill = {};
        a.gen = _num(a.gen, 0);
        Horses.refresh(a);
        return a;
    },

    /** Re-reckon a horse's worth (the market's multiplier) from its traits, schooling and wins. */
    refresh(a) {
        if (!a || !a.tr) return a;
        const W = Horses.config().worth || {};
        let w = 0;
        let tot = 0;
        for (const [k, wt] of Object.entries(W.weights || {})) {
            const T = Horses._t(k);
            const v = _num(a.tr[k], _num(T.mean, 1));
            // (relative to the breed's mean: 1 is a common horse)
            w += _num(wt) * (v / Math.max(0.05, _num(T.mean, 1)));
            tot += _num(wt);
        }
        let m = tot > 0 ? w / tot : 1;
        const best = Math.max(0, ...Object.values(a.skill || {}).map(v => _num(v)));
        m += (best / 100) * _num(W.skillWorth, 0.5) + _num(a.wins) * _num(W.winWorth, 0.06);
        a.worth = _r2(_clamp(m, _num(W.worthMin, 0.55), _num(W.worthMax, 2.6)));
        return a;
    },

    /** A tally of what a horse is, for the panels: { tr, grade } with grade 'plain' | 'good' | 'fine' | 'noble'. */
    grade(a) {
        const w = _num(a && a.worth, 1);
        return w >= 1.6 ? 'noble' : w >= 1.25 ? 'fine' : w >= 0.95 ? 'good' : 'plain';
    },

    /** Are two horses close kin (a parent and child, or sharing a parent)? */
    related(a, b) {
        if (!a || !b) return false;
        const pa = [a.sireId, a.damId].filter(Boolean);
        const pb = [b.sireId, b.damId].filter(Boolean);
        if (pa.includes(b.id) || pb.includes(a.id)) return true;
        return pa.some(x => pb.includes(x));
    },

    /** The stallion a mare is put to: the one you named for the herd (herd.sire) if grown and sound, else the best grown stallion. */
    sireFor(herd, dam) {
        const sp = Livestock.species('horse');
        const ok = (m) => m.sp === 'horse' && m.sex === 'm' && !m.gelded && !Livestock.isYoung(m, sp) && !m.sick && !(_num(m.lame) > 0) && !m.ill && m !== dam;
        const studs = herd.animals.filter(ok);
        if (!studs.length) return null;
        const named = herd.sire ? studs.find(m => m.id === herd.sire) : null;
        if (named) return Horses.ensure(named);
        // (not close kin if another will do; else the best)
        const best = studs.map(Horses.ensure).sort((x, y) => (Horses.related(x, dam) ? 1 : 0) - (Horses.related(y, dam) ? 1 : 0) || _num(y.worth, 1) - _num(x.worth, 1) || String(x.id).localeCompare(String(y.id)));
        return best[0];
    },

    /**
     * The blood of a foal of `sire` and `dam` (both ensured): { tr, coat, sireId, damId, sireName, damName, line, gen, inbred }.
     * Draws Utils.random (the day's herd stream).
     */
    blood(sire, dam) {
        const C = Horses.config();
        const G = C.genetics || {};
        const inbred = Horses.related(sire, dam);
        const tr = {};
        for (const k of TRAITS) {
            const T = Horses._t(k);
            let v = (_num(sire.tr[k], 1) + _num(dam.tr[k], 1)) / 2;
            v += (_num(T.mean, 1) - v) * _num(G.regress, 0.12);
            const jump = Utils.random() < _num(G.mutationChance, 0.18);
            v += (Utils.random() * 2 - 1) * (jump ? _num(G.mutation, 0.14) : _num(G.noise, 0.03));
            if (inbred) v -= (v - _num(T.min)) * _num(G.inbredLoss, 0.18);
            tr[k] = _r2(_clamp(v, _num(T.min), _num(T.max)));
        }
        const coats = C.coats || ['bay'];
        let coat = Utils.random() < 0.5 ? sire.coat : dam.coat;
        if (Utils.random() < _num(G.coatMutation, 0.08)) coat = coats[Math.floor(Utils.random() * coats.length) % coats.length];
        return {
            tr, coat: coat || coats[0], sireId: sire.id, damId: dam.id, sireName: sire.name, damName: dam.name,
            line: sire.line || sire.name, gen: Math.max(_num(sire.gen), _num(dam.gen)) + 1, inbred,
        };
    },

    /** Put a foal of that blood in the herd (a new head, a day old). Returns it. */
    foalOf(player, herd, blood, sex, world) {
        const a = Livestock._addHead(player, herd, 'horse', sex, 0, {
            tr: blood.tr, coat: blood.coat, sireId: blood.sireId, damId: blood.damId, sireName: blood.sireName, damName: blood.damName,
            line: blood.line, gen: blood.gen, skill: {}, born: _day(world),
        });
        const names = Horses.config().names || ['Bramble'];
        a.name = names[Math.floor(Livestock.roll(a.id, 'name') * names.length) % names.length];
        if (blood.inbred && Utils.random() < _num((Horses.config().genetics || {}).weakChance, 0.25)) a.hp = 45;
        Horses.refresh(a);
        return a;
    },

    // ── The yard's people ─────────────────────────────────

    /** The farrier of a town: a smith of its roster (paid into his own purse), or null. */
    farrier(s) {
        const folk = s && s.folk;
        if (!folk || !Array.isArray(folk.people)) return null;
        let best = null;
        for (const p of folk.people) {
            if (!p || p.died != null || p.away) continue;
            const smith = (p.job && p.job.id === 'smith') || p.role === 'blacksmith_npc';
            if (!smith) continue;
            const rank = p.job && p.job.rank === 'master' ? 0 : 1;
            if (!best || rank < best.rank || (rank === best.rank && _num(p.id) < _num(best.p.id))) best = { p, rank };
        }
        return best ? best.p : null;
    },

    /** Pay a person out of the player's purse into theirs. false when the purse cannot. */
    _payPerson(player, person, amount, kind, world) {
        const a = _r2(amount);
        if (a <= 0) return true;
        if (_num(player.gold) < a) return false;
        player.gold = _r2(_num(player.gold) - a);
        if (person) person.purse = _r2(_num(person.purse) + a);
        Ledger.record(player, 'livestock', -a);
        Livestock.book(player, kind, -a, world);
        return true;
    },

    // ── Oats ──────────────────────────────────────────────

    /**
     * A ration of `units` oats (grain) for a horse of this herd: from the bin first (herd.bin.oats),
     * the rest bought at the town (its food store down, the coin into its purse). → true when fed.
     */
    ration(world, player, herd, pl, units) {
        if (!(units > 0)) return true;
        if (!_obj(herd.bin)) herd.bin = {};
        const have = _num(herd.bin.oats);
        const fromBin = Math.min(have, units);
        herd.bin.oats = _r2(have - fromBin);
        const need = units - fromBin;
        if (need <= 1e-9) return true;
        const C = Horses.config().care || {};
        const per = Math.max(0.1, _num(C.oatsPerGold, 2));
        const cost = _r2(need / per);
        const town = Livestock.townNear(world, pl && pl.q, pl && pl.r);
        const e = town && _obj(town.economy) ? town.economy : null;
        const food = cost * _num((Livestock.config().fodder || {}).foodPerGold, 0.5);
        if (_num(player.gold) < cost || (e && e.food != null && _num(e.food) < food)) return false;
        player.gold = _r2(_num(player.gold) - cost);
        Livestock.purse(world, town, cost);
        if (e && e.food != null) e.food = _r2(Math.max(0, _num(e.food) - food));
        Ledger.record(player, 'livestockFeed', -cost);
        Livestock.book(player, 'oats', -cost, world);
        return true;
    },

    /** Stock the herd's bin with oats from your packs (grain). → { success, text|reason } */
    stockOats(player, herd, units) {
        const have = _num(player.inventory && player.inventory.grain);
        const C = Horses.config().care || {};
        if (!herd) return { success: false, reason: 'No such herd.' };
        if (!_obj(herd.bin)) herd.bin = {};
        const room = Math.max(0, _num(C.binMax, 60) - _num(herd.bin.oats));
        const n = Math.floor(Math.min(units, have, room));
        if (n <= 0) return { success: false, reason: have <= 0 ? 'You have no grain in your packs.' : 'The bin is full.' };
        player.inventory.grain = have - n;
        if (player.inventory.grain <= 0) delete player.inventory.grain;
        herd.bin.oats = _r2(_num(herd.bin.oats) + n);
        return { success: true, text: `You pour ${n} grain into the bin: ${Math.floor(herd.bin.oats)} in all.` };
    },

    // ── Schooling ─────────────────────────────────────────

    /** Why a horse cannot be worked today (or ''). */
    unfit(a, day) {
        const sp = Livestock.species('horse');
        const C = Horses.config();
        if (!a || a.sp !== 'horse') return 'That is no horse.';
        if (_num(a.age) < _num(C.startAge, 240)) return `${a.name || 'It'} is too young to be broken to work.`;
        if (a.sick || a.ill) return `${a.name || 'It'} is ill.`;
        if (_num(a.lame) > 0) return `${a.name || 'It'} is lame.`;
        if (a.inFoal && _num(a.inFoal.due) - day < 30) return `${a.name || 'She'} is too near her time.`;
        if (_num(a.fat) > _num((C.training || {}).maxFatigue, 60)) return `${a.name || 'It'} is tired out: rest it.`;
        if (Livestock.isOld(a, sp) && _num(a.hp, 100) < 50) return `${a.name || 'It'} is too frail.`;
        return '';
    },

    /**
     * One session of schooling: `disc` (ridden | packed | war | plough | racing). Costs an oats ration and
     * tires the horse; a restless one may be hurt. `by`: the trainer's skill (the player's, or the
     * herdsman's) 0..10. → { success, gain, text | reason }
     */
    train(world, player, herd, pl, a, disc, by = 1) {
        const C = Horses.config();
        const D = (C.disciplines || {})[disc];
        const T = C.training || {};
        if (!D || !a) return { success: false, reason: 'No such schooling.' };
        const day = _day(world);
        Horses.ensure(a);
        const why = Horses.unfit(a, day);
        if (why) return { success: false, reason: why };
        if (a.trainedDay === day) return { success: false, reason: `${a.name} has had its lesson today.` };
        if (_num(herd.hungry) > 0) return { success: false, reason: 'The herd is hungry: feed it before you school it.' };
        if (!Horses.ration(world, player, herd, pl, _num((C.care || {}).workOats, 0.5))) return { success: false, reason: 'There are no oats to be had for a working horse.' };
        const cur = _num(a.skill[disc]);
        const need = D.needs === 'speed' ? _num(a.tr.speed, 1) : (0.5 + _num(a.tr.temper, 0.6));
        const gain = _r2(_num(D.rate, 3) * need * (1 + _num(T.skillShare, 0.04) * by) * Math.max(0.1, 1 - cur / _num(T.diminish, 140)));
        a.skill[disc] = _r2(Math.min(100, cur + gain));
        a.trainedDay = day;
        a.fat = Math.min(100, _num(a.fat) + _num(T.sessionFatigue, 26));
        a.fit = _r2(Math.min(100, _num(a.fit) + _num(T.fitGain, 1.2)));
        a.hoof = _r2(_num(a.hoof) + _num((C.care || {}).hoofWork, 2.2));
        a.workedDay = day;
        Horses.refresh(a);
        let text = `${a.name} learns: ${D.name.toLowerCase()} ${Math.round(a.skill[disc])}/100.`;
        if (Utils.random() < _num(T.trainInjury, 0.012) * (1.3 - _num(a.tr.temper, 0.6))) {
            a.lame = Utils.randInt(...(((C.care || {}).lameDays) || [5, 11]));
            text += ` But it threw a shoe and went lame: rest it ${a.lame} days.`;
        }
        return { success: true, gain, text };
    },

    // ── The farrier, the healer ───────────────────────────

    /** Have a horse shod by the town's farrier: the fee into his purse (less the iron you bring). */
    shoe(world, player, herd, pl, a) {
        const C = Horses.config().care || {};
        Horses.ensure(a);
        const town = Livestock.townNear(world, pl && pl.q, pl && pl.r);
        const f = Horses.farrier(town);
        if (!f) return { success: false, reason: `${(town && town.name) || 'The town'} has no smith to shoe a horse.` };
        const sets = _num(C.shoeSet, 4);
        const own = _num(player.inventory && player.inventory.horseshoes) >= sets;
        const fee = _r2(_num(C.shoeFee, 1.2) * (own ? 1 - _num(C.shoeIron, 0.7) : 1));
        if (!Horses._payPerson(player, f, fee, 'farrier', world)) return { success: false, reason: `The farrier asks ${Utils.formatGold(fee)}g.` };
        if (own) { player.inventory.horseshoes -= sets; if (player.inventory.horseshoes <= 0) delete player.inventory.horseshoes; }
        a.hoof = 0;
        a.shodDay = _day(world);
        return { success: true, fee, text: `${_who(f)} shoes ${a.name} for ${Utils.formatGold(fee)}g${own ? ' (with your horseshoes)' : ''}.` };
    },

    /** Have the farrier-healer treat a horse with colic or a hurt hoof. */
    treat(world, player, herd, pl, a) {
        const C = Horses.config().care || {};
        const town = Livestock.townNear(world, pl && pl.q, pl && pl.r);
        const f = Horses.farrier(town);
        if (!f) return { success: false, reason: `${(town && town.name) || 'The town'} has no one to treat a horse.` };
        if (!a || (!a.ill && !(_num(a.lame) > 0))) return { success: false, reason: 'It needs no treating.' };
        const fee = _r2(_num(C.treatFee, 3));
        if (!Horses._payPerson(player, f, fee, 'treatment', world)) return { success: false, reason: `The healer asks ${Utils.formatGold(fee)}g.` };
        const colic = !!a.ill;
        delete a.ill;
        if (_num(a.lame) > 0) a.lame = Math.max(1, Math.ceil(a.lame / 2));
        return { success: true, fee, text: `${_who(f)} ${colic ? 'walks the colic out of' : 'poultices'} ${a.name} for ${Utils.formatGold(fee)}g.` };
    },

    /** Geld a stallion (a calmer horse that cannot sire). */
    geld(a) {
        if (!a || a.sex !== 'm' || a.gelded) return { success: false, reason: 'It is not a stallion.' };
        Horses.ensure(a);
        a.gelded = true;
        a.tr.temper = _r2(Math.min(1, _num(a.tr.temper) + 0.15));
        Horses.refresh(a);
        return { success: true, text: `${a.name} is gelded: calmer, and no longer a sire.` };
    },

    // ── The day ───────────────────────────────────────────

    /**
     * One horse's day in a herd: fatigue and fitness, hoof and lameness, colic, the growing foal's oats,
     * schooling fading. `notices`: pushed to. Returns 'dead' when it died today.
     */
    horseDay(world, player, herd, pl, a, ctx) {
        const C = Horses.config();
        const care = C.care || {};
        const T = C.training || {};
        const day = _day(world);
        Horses.ensure(a);
        const hungry = _num(herd.hungry) > 0;
        const worked = a.workedDay === day;
        if (_num(a.fat) > 0) a.fat = Math.max(0, a.fat - _num(C.fatigueRest, 30) * (hungry ? 0.4 : 1));
        if (!(a.fat > 0)) delete a.fat;
        if (!worked && day - _num(a.trainedDay, -999) > 3) a.fit = Math.max(0, _num(a.fit) - _num(T.fitDecay, 0.3));
        if (!(a.fit > 0)) delete a.fit;
        // hooves wear when the horse is worked, a little as it stands
        if (!worked) a.hoof = _r2(_num(a.hoof) + _num(care.hoofIdle, 0.18));
        // lameness: a worked horse on worn hooves goes lame; it mends by the day (the faster at grass)
        if (_num(a.lame) > 0) {
            a.lame = Math.max(0, a.lame - (pl && pl.grazing ? 2 : _num(care.lameMend, 1)));
            if (!(a.lame > 0)) delete a.lame;
        } else if (worked && _num(a.hoof) > _num(care.hoofLame, 70)) {
            if (Utils.random() < _num(care.lameBase, 0.01) + _num(care.lameWear, 0.002) * (a.hoof - _num(care.hoofLame, 70))) {
                a.lame = Utils.randInt(..._pairOf(care.lameDays, [5, 11]));
                ctx.notices.push({ icon: '🐴', title: 'A Lame Horse', text: `${a.name} has gone lame on worn hooves at ${pl.name}: have the farrier see it.`, type: 'warning' });
            }
        }
        // colic
        const sp = Livestock.species('horse');
        if (a.ill) {
            a.ill.days = _num(a.ill.days) - 1;
            if (a.ill.days <= 0) { delete a.ill; ctx.notices.push({ icon: '🐴', title: 'Colic Passed', text: `${a.name} is over its colic.`, type: 'info' }); }
            else if (Utils.random() < _num(care.colicDeath, 0.12) * (herd.herdsman ? 0.5 : 1)) return 'colic';
        } else if (!Livestock.isYoung(a, sp) || _num(a.age) > 60) {
            let p = _num(care.colicBase, 0.0012);
            if (hungry) p *= _num(care.colicHunger, 4);
            if (_num(a.fat) > 40) p *= _num(care.colicWork, 2.2);
            if (Livestock.isOld(a, sp)) p *= _num(care.colicOld, 1.8);
            if (Utils.random() < p) {
                a.ill = { kind: 'colic', days: _num(care.colicDays, 8) };
                ctx.notices.push({ icon: '🤢', title: 'Colic', text: `${a.name} is down with colic at ${pl.name}. A farrier can treat it; left, it may die.`, type: 'warning' });
            }
        }
        // a growing foal and a mare heavy in foal eat oats
        const young = Livestock.isYoung(a, sp);
        const weaned = _num(a.age) >= _num(C.weanDays, 30);
        const heavy = a.inFoal && _num(a.inFoal.due) - day < _num(C.gestationDays, 112) / 2;
        if ((young && weaned) || heavy) {
            if (!Horses.ration(world, player, herd, pl, _num(care.foalOats, 0.3))) a.stunted = _num(a.stunted) + 1;
        }
        // an orphaned sucking foal wastes
        if (young && _num(a.age) < _num(C.weanDays, 30) && a.damId && !herd.animals.some(m => m.id === a.damId)) a.hp = _num(a.hp, 100) - _num(C.orphanLoss, 4);
        // schooling fades when left
        for (const k of Object.keys(a.skill || {})) {
            if (_num(a.skill[k]) > _num(T.decayFrom, 40) && day - _num(a.trainedDay, day) > 60) a.skill[k] = _r2(Math.max(_num(T.decayFrom, 40), a.skill[k] - _num(T.decay, 0.05)));
        }
        return '';
    },

    // ── The horse under you ───────────────────────────────

    /** Set the pace, stamina and load of the player's mount from its blood and schooling (read by core/travelModes.js, core/inventory.js). */
    syncMount(player) {
        const m = player && _obj(player.mount);
        if (!m) return null;
        if (!_obj(m.horse)) return m;
        const M = Horses.config().mount || {};
        const a = Horses.ensure(m.horse);
        const sk = a.skill || {};
        m.pace = _r2(_clamp(_num(a.tr.speed, 1) * (1 + _num(sk.ridden) / 100 * _num(M.paceSkill, 0.08)), _num(M.paceMin, 0.75), _num(M.paceMax, 1.35)));
        m.endurance = _r2(_clamp(_num(a.tr.stamina, 1) * (1 + _num(a.fit) / 100 * _num(M.staminaFit, 0.2)), 0.6, 1.8));
        m.loadMul = _r2(_clamp(_num(a.tr.carry, 1) * (0.75 + 0.25 * _num(a.tr.size, 1)) * (1 + _num(sk.packed) / 100 * _num(M.packSkill, 0.2)), 0.6, 1.8));
        return m;
    },

    /** The day your mount is ridden: its riding schooling and fitness grow a little, and it is fed what it eats (animalCompanions). */
    mountDay(player) {
        const m = player && _obj(player.mount);
        if (!m || !_obj(m.horse)) return;
        const M = Horses.config().mount || {};
        const a = Horses.ensure(m.horse);
        const used = _num(m.fatigue) > 0 || _num(m._worked) > 0;
        if (used) {
            a.skill.ridden = _r2(Math.min(100, _num(a.skill.ridden) + _num(M.rideXp, 0.06)));
            a.fit = _r2(Math.min(100, _num(a.fit) + 0.4));
            a.hoof = _r2(_num(a.hoof) + _num((Horses.config().care || {}).hoofWork, 2.2) * 0.5);
        }
        Horses.refresh(a);
        Horses.syncMount(player);
    },

    // ── War ───────────────────────────────────────────────

    /** The horses of yours schooled for war: [{ a, herd }] best first. */
    warHorses(player) {
        const min = _num((Horses.config().war || {}).minSkill, 30);
        const out = [];
        for (const h of Livestock.state(player).herds) {
            for (const a of h.animals) if (a.sp === 'horse' && _num(a.skill && a.skill.war) >= min && !a.sick && !a.ill && !(_num(a.lame) > 0) && !a.inFoal) out.push({ a, herd: h });
        }
        return out.sort((x, y) => _num(y.a.skill.war) - _num(x.a.skill.war));
    },

    /** The share of a cavalryman's price a war horse of yours saves (1 when you have none). */
    remountMult(player) {
        return player && Horses.warHorses(player).length ? 1 - _num((Horses.config().war || {}).remount, 0.3) : 1;
    },

    /** A trooper takes your best war horse (it goes with him). → the horse's name, or null. */
    takeWarHorse(player) {
        const w = Horses.warHorses(player)[0];
        if (!w) return null;
        w.herd.animals = w.herd.animals.filter(x => x !== w.a);
        return w.a.name || 'a war horse';
    },
};

function _pairOf(p, d) {
    return Array.isArray(p) && p.length >= 2 ? [Math.round(_num(p[0], d[0])), Math.round(_num(p[1], d[1]))] : d;
}

function _who(p) {
    return p ? `${p.first || 'The'} ${p.last || 'farrier'}`.trim() : 'The farrier';
}
