// ============================================
// HUSBANDRY — keeping beasts well: pasture, young, sickness, herdsmen, the road to market
// ============================================
// The depth under systems/livestock.js (data/husbandry.json):
//
//   pasture    a grazing place feeds a share of its room off the grass, by the
//              terrain, the season and the weather (calamities, when the
//              world keeps them: world.calamities.activeAt); past that the
//              herd overgrazes — its range falls, and the fodder it must be
//              bought rises — and the land mends when it is eased.
//   young      the species with a `breeding.gestation` conceive in their
//              season, a male of their kind kept with them, and give birth
//              that many days on: lambs in the dead of winter, calves in the
//              summer, foals the spring after (horses: systems/horses.js sets
//              the blood — sire, dam, traits). A dam may die in the birth, a
//              young be stillborn; a herdsman at hand halves both. Nothing is
//              born but of a dam.
//   sickness   murrain, foot rot, swine fever: a chance of an outbreak by the
//              weather (floods and storms bring them), crowding and the
//              season; they spread head to head and to the next yard; they
//              kill, or only lame; a fee a head to the town's healer cures.
//   herdsmen   a townsperson of the nearest town hired by the day: guards the
//              herd (wolves, rustlers), eases sickness and births, shoes your
//              horses and drills one a day. Paid out of your purse into
//              theirs. Gone when they die or leave.
//   rustlers   beasts led off in the night, fewer where a herdsman watches.
//   droving    beasts driven to a market up to droveMax hexes off: the
//              drover's fee, a shrink in weight a hex off the price.
//   dairy      a herd's milk made into cheese and butter in its store.
//   books      the ledger of the year (Livestock.book).
//
// Day-end: `processDay(world, player)` after Livestock.processDay; its own
// seeded stream (a hash of the world seed and the day), so no other system's
// rolls move. The race meets (systems/horseRaces.js) run from here too.
// No globals: world and player come in as parameters.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Calamities } from '../world/calamities.js';
import { Livestock } from './livestock.js';
import { Horses } from './horses.js';
import { HorseRaces } from './horseRaces.js';
import { Ledger } from './ledger.js';
import { Townsfolk } from './townsfolk.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day, 0);
const _season = (world) => (world && world.season) || 'Spring';

function _pair(p, d) {
    return Array.isArray(p) && p.length >= 2 ? [Math.round(_num(p[0], d)), Math.round(_num(p[1], d))] : [d, d];
}

export const Husbandry = {
    config() {
        return (DataLoader.get && DataLoader.get('husbandry')) || {};
    },

    // ── The weather ───────────────────────────────────────

    /** The calamities on a hex today: [{ kind, severity, until }] ([] when the world keeps none). */
    calamitiesAt(world, q, r) {
        const c = world && world.calamities;
        if (!c) return [];
        try {
            // (the world's own calamities: world/calamities.js; a world that carries its own reader is asked first)
            const list = typeof c.activeAt === 'function' ? c.activeAt(world, q, r, _day(world)) : Calamities.activeAt(world, q, r, _day(world));
            return Array.isArray(list) ? list.filter(x => x && typeof x.kind === 'string') : [];
        } catch {
            return [];
        }
    },

    // ── Pasture ───────────────────────────────────────────

    /** A grazing place's grass: { cap, used, load, terrain } or null (a yard, with no grass). */
    pasture(world, pl, herd) {
        if (!pl || !pl.grazing) return null;
        const P = Husbandry.config().pasture || {};
        const t = world && typeof world.getTile === 'function' ? world.getTile(pl.q, pl.r) : null;
        const terrain = (t && t.terrain && t.terrain.id) || 'grassland';
        let cap = _num(pl.capacity) * _num(P.capacityShare, 0.7) * _num((P.terrain || {})[terrain], 1) * _num((P.seasons || {})[_season(world)], 1);
        let lost = 0;
        for (const c of Husbandry.calamitiesAt(world, pl.q, pl.r)) lost += _num((P.calamities || {})[c.kind]) * _clamp(_num(c.severity, 0.5), 0, 1);
        cap *= Math.max(0.1, 1 - Math.min(0.9, lost));
        const used = Livestock.used(herd);
        return { cap: _r2(cap), used, load: cap > 0 ? _r2(used / cap) : 9, terrain };
    },

    _rangeDay(world, herd, pl) {
        const P = Husbandry.config().pasture || {};
        const g = Husbandry.pasture(world, pl, herd);
        if (!g) { delete herd.range; return; }
        const was = herd.range == null ? 1 : _num(herd.range, 1);
        const spare = g.cap - g.used;
        // (in winter the herd is fed: the ground rests)
        const next = spare < 0 && _season(world) !== 'Winter'
            ? was - _num(P.overgraze, 0.05) * Math.min(1, -spare / Math.max(1, g.cap))
            : was + _num(P.regrow, 0.03);
        herd.range = _r2(_clamp(next, 0, 1));
    },

    // ── Young ─────────────────────────────────────────────

    _breedDay(world, player, herd, pl, ctx) {
        const day = _day(world);
        const season = _season(world);
        const H = Husbandry.config();
        const hungry = _num(herd.hungry) > 0;
        const guard = herd.herdsman ? _num(H.herdsmanBirth, 0.45) : 1;
        const born = {};
        const lost = [];
        for (const a of herd.animals.slice()) {
            const sp = Livestock.species(a.sp);
            const b = sp && _obj(sp.breeding);
            if (!b || !b.gestation || a.sex !== 'f') continue;
            if (a.inFoal) {
                if (day < _num(a.inFoal.due)) continue;
                // (room in the yard first)
                const [lo, hi] = _pair(b.young, 1);
                const room = Math.floor((pl.capacity - Livestock.used(herd)) / Livestock.space(a.sp));
                if (room < 1) { a.inFoal.due = day + 3; continue; }
                const n = Math.min(room, lo + Math.floor(Utils.random() * (hi - lo + 1)));
                const snap = a.inFoal;
                delete a.inFoal;
                a.rest = _num(b.restDays, 40);
                const deathP = _num(H.birthDeath, 0.008) * (a.sp === 'horse' ? 1.5 : 1) * (_num(a.hp, 100) < 60 ? 2 : 1) * guard;
                const kids = [];
                let still = 0;
                for (let i = 0; i < n; i++) {
                    if (Utils.random() < _num(H.stillborn, 0.04) * guard * (_num(a.hp, 100) < 60 ? 2 : 1)) { still++; continue; }
                    const sex = Utils.random() < _num(b.femaleShare, 0.5) ? 'f' : 'm';
                    if (a.sp === 'horse' && snap.sire) {
                        Horses.ensure(a);
                        kids.push(Horses.foalOf(player, herd, Horses.blood(snap.sire, a), sex, world));
                    } else {
                        const k = Livestock._addHead(player, herd, a.sp, sex, 0, { damId: a.id });
                        kids.push(k);
                    }
                }
                born[a.sp] = _num(born[a.sp]) + kids.length;
                Livestock.book(player, '#born', kids.length, world);
                if (still) Livestock.book(player, '#stillborn', still, world);
                if (a.sp === 'horse' && kids.length) {
                    const k = kids[0];
                    ctx.notices.push({ icon: '🐴', title: 'A Foal', text: `${a.name || 'A mare'} foaled a ${k.coat || ''} ${k.sex === 'm' ? 'colt' : 'filly'}, ${k.name}, by ${(snap.sire && snap.sire.name) || 'a stallion'}${k.line ? ` of the ${k.line} line` : ''} at ${pl.name}.`.replace('  ', ' '), type: 'success' });
                } else if (still && !kids.length) {
                    ctx.notices.push({ icon: '💔', title: 'Stillborn', text: `A ${Livestock.headName(a)} at ${pl.name} lost her young at the birth.`, type: 'warning' });
                }
                if (Utils.random() < deathP) lost.push(a);
                continue;
            }
            if (a.sick || hungry || Livestock.isYoung(a, sp) || _num(a.rest) > 0) continue;
            if (Array.isArray(b.seasons) && !b.seasons.includes(season)) continue;
            let sire = null;
            if (a.sp === 'horse') {
                Horses.ensure(a);
                if (a.ill || _num(a.lame) > 0 || _num(a.fat) > _num(Horses.config().conceiveFat, 60)) continue;
                sire = Horses.sireFor(herd, a);
                if (!sire) continue;
            } else if (!herd.animals.some(m => m.sp === a.sp && m.sex === 'm' && !m.gelded && !Livestock.isYoung(m, sp))) continue;
            const age = Livestock.isOld(a, sp) ? 0.5 : 1;
            if (Utils.random() >= _num(b.chance, 0.03) * age) continue;
            const spread = a.sp === 'horse' ? _num(Horses.config().gestationSpread, 8) : 3;
            a.inFoal = { due: day + Math.round(_num(b.gestation, 60)) + Math.floor(Utils.random() * (spread * 2 + 1)) - spread };
            if (sire) {
                a.inFoal.sire = { id: sire.id, name: sire.name, tr: { ...sire.tr }, coat: sire.coat, line: sire.line, gen: sire.gen, sireId: sire.sireId, damId: sire.damId };
                a.inFoal.sireName = sire.name;
            }
        }
        if (lost.length) {
            herd.animals = herd.animals.filter(a => !lost.includes(a));
            for (const a of lost) {
                Livestock.book(player, '#lost:birth', 1, world);
                ctx.notices.push({ icon: '💀', title: 'Lost at the Birth', text: `${a.name ? a.name : `A ${Livestock.headName(a)}`} died giving birth at ${pl.name}.`, type: 'warning' });
            }
        }
        for (const [id, n] of Object.entries(born)) {
            if (id === 'horse') continue;
            const sp = Livestock.species(id);
            ctx.notices.push({ icon: sp.icon || '🐣', title: id === 'sheep' ? 'Lambing' : id === 'cow' || id === 'highland_cow' ? 'Calving' : 'Born in the Yard', text: `${n} ${Livestock.plural(sp.youngName || 'young', n)} born at ${pl.name}.`, type: 'success' });
        }
    },

    /** The mares of a herd that are in foal (or the dams with young to come): [{ a, due }]. */
    expecting(herd) {
        return herd.animals.filter(a => a.inFoal).map(a => ({ a, due: _num(a.inFoal.due) })).sort((x, y) => x.due - y.due);
    },

    // ── Sickness ──────────────────────────────────────────

    _wetMul(D, season) {
        return _num((D.wetSeasons || {})[season], 1);
    },

    _diseaseDay(world, player, herd, pl, ctx) {
        const H = Husbandry.config();
        const season = _season(world);
        const day = _day(world);
        const over = Math.max(0, Livestock.used(herd) / Math.max(1, pl.capacity) - 1);
        const cal = Husbandry.calamitiesAt(world, pl.q, pl.r);
        const guard = herd.herdsman ? _num((H.herdsman || {}).guardDisease, 0.6) : 1;
        const infect = (a, id, D) => {
            const [lo, hi] = _pair(D.days, 8);
            a.sick = lo + Math.floor(Utils.random() * (hi - lo + 1));
            a.dis = id;
            if (D.lameOnly) a.mild = true;
        };
        for (const [id, D] of Object.entries(H.diseases || {})) {
            const prey = herd.animals.filter(a => (D.species || []).includes(a.sp));
            if (!prey.length) continue;
            const sick = prey.filter(a => a.dis === id && a.sick);
            if (!sick.length) {
                let p = _num(D.base) * (1 + _num(D.crowding, 3) * over) * Husbandry._wetMul(D, season) * guard * Math.sqrt(prey.length);
                for (const c of cal) p *= 1 + (_num((D.calamities || {})[c.kind], 1) - 1) * _clamp(_num(c.severity, 0.5), 0, 1);
                // (a neighbouring yard in the grip of it)
                const N = H.outbreakNear || {};
                for (const o of Livestock.state(player).herds) {
                    if (o === herd || !o.place || !o.animals.some(x => x.dis === id && x.sick)) continue;
                    if (Hex.distance(o.place.q, o.place.r, pl.q, pl.r) <= _num(N.hexes, 3)) { p += _num(N.chance, 0.01) * guard; break; }
                }
                const well = prey.filter(a => !a.sick);
                if (well.length && Utils.random() < p) {
                    infect(well[Math.floor(Utils.random() * well.length)], id, D);
                    herd.outbreak = { kind: id, day };
                    ctx.notices.push({ icon: D.icon || '🤒', title: D.name, text: String(D.text || '{place}: sickness.').replace('{place}', pl.name), type: 'error' });
                    Livestock.book(player, `#outbreak:${id}`, 1, world);
                }
                continue;
            }
            // spreading, and the toll
            const dead = [];
            for (const a of sick) {
                if (herd.curedDay === day) break;
                const well = prey.filter(x => !x.sick);
                if (well.length && Utils.random() < _num(D.spread, 0.2) * (1 + over) * guard) infect(well[Math.floor(Utils.random() * well.length)], id, D);
                if (!D.lameOnly && Utils.random() < _num(D.death, 0.03) * (herd.herdsman ? 0.7 : 1)) dead.push(a);
            }
            if (dead.length) {
                herd.animals = herd.animals.filter(a => !dead.includes(a));
                Livestock.book(player, `#lost:${id}`, dead.length, world);
                ctx.notices.push({ icon: '💀', title: `${D.name} Takes Its Toll`, text: `${dead.length} ${dead.length === 1 ? 'beast' : 'beasts'} died of ${D.name.toLowerCase()} at ${pl.name}.`, type: 'warning' });
            }
        }
        for (const a of herd.animals) if (a.dis && !a.sick) { delete a.dis; delete a.mild; }
    },

    /** Sickly beasts of a herd by disease: { id: { name, n } }. */
    ailing(herd) {
        const out = {};
        const D = Husbandry.config().diseases || {};
        for (const a of herd.animals) {
            if (!a.dis || !a.sick) continue;
            const o = out[a.dis] || (out[a.dis] = { name: (D[a.dis] || {}).name || a.dis, n: 0 });
            o.n++;
        }
        return out;
    },

    /** Treat a herd's sick of a disease: a fee a head to the town's healer (else its purse); the sickness ends within days. */
    treatHerd(world, player, herdKey, id) {
        const herd = Livestock.herd(player, herdKey);
        const D = (Husbandry.config().diseases || {})[id];
        if (!herd || !D) return { success: false, reason: 'No such herd.' };
        const sick = herd.animals.filter(a => a.dis === id && a.sick);
        if (!sick.length) return { success: false, reason: 'None of them have it.' };
        const fee = _r2(_num(D.cure, 0.5) * sick.length);
        if (_num(player.gold) < fee) return { success: false, reason: `Treating them costs ${Utils.formatGold(fee)}g.` };
        const town = Livestock.townNear(world, herd.place.q, herd.place.r);
        const healer = town && town.folk && Array.isArray(town.folk.people) ? town.folk.people.find(p => p && p.died == null && !p.away && p.job && p.job.id === 'healer') : null;
        player.gold = _r2(_num(player.gold) - fee);
        if (healer) healer.purse = _r2(_num(healer.purse) + fee);
        else Livestock.purse(world, town, fee);
        Ledger.record(player, 'livestock', -fee);
        Livestock.book(player, 'treatment', -fee, world);
        const days = Math.max(1, Math.round(_num(D.cureDays, 3)));
        for (const a of sick) a.sick = Math.min(a.sick, days);
        herd.curedDay = _day(world);
        return { success: true, fee, text: `${healer ? `${healer.first} ${healer.last}` : 'The town\'s healer'} treats ${sick.length} of your beasts for ${Utils.formatGold(fee)}g; the ${D.name.toLowerCase()} will pass in ${days} days.` };
    },

    // ── Thieves ───────────────────────────────────────────

    _rustleDay(world, player, herd, pl, ctx) {
        const R = Husbandry.config().rustlers || {};
        if (!herd.animals.length) return;
        let value = 0;
        for (const a of herd.animals) value += Livestock.baseValue(a.sp) * _num(a.worth, 1);
        const p = (_num(R.base, 0.0006) + _num(R.perHeadValue, 0.00004) * value) * (herd.herdsman ? _num(R.herdsmanRustle, 0.35) : 1);
        if (Utils.random() >= p) return;
        const [lo, hi] = _pair(R.take, 1);
        const n = Math.min(herd.animals.length, lo + Math.floor(Utils.random() * (hi - lo + 1)));
        // (the best-looking beasts go first)
        const taken = herd.animals.slice().sort((x, y) => _num(y.worth, 1) * Livestock.baseValue(y.sp) - _num(x.worth, 1) * Livestock.baseValue(x.sp) || String(x.id).localeCompare(String(y.id))).slice(0, n);
        herd.animals = herd.animals.filter(a => !taken.includes(a));
        Livestock.book(player, '#lost:rustled', n, world);
        ctx.notices.push({ icon: '🦹', title: 'Rustlers', text: `Rustlers led ${n === 1 ? `${taken[0].name || `a ${Livestock.headName(taken[0])}`}` : `${n} of your beasts`} out of ${pl.name} in the night.${herd.herdsman ? '' : ' A herdsman would keep a watch.'}`, type: 'warning' });
    },

    // ── Herdsmen ──────────────────────────────────────────

    _skill(p) {
        return _r2(0.7 + Livestock.roll(p.id, 'herdsman') * 0.6);
    },

    /** The townsfolk of the town nearest a herd who could be hired to tend it: [{ p, skill, wage, name }] best first. */
    candidates(world, player, herdKey) {
        const herd = Livestock.herd(player, herdKey);
        if (!herd) return [];
        const H = Husbandry.config().herdsman || {};
        const town = Livestock.townNear(world, herd.place.q, herd.place.r);
        const folk = town && town.folk;
        if (!folk || !Array.isArray(folk.people)) return [];
        const day = _day(world);
        const out = [];
        for (const p of folk.people) {
            if (!p || p.died != null || p.away || p.herdsmanOf || p.role === 'child' || p.role === 'noble' || p.role === 'beggar') continue;
            const age = Townsfolk.age(p, day);
            if (age < _num(H.minAge, 17) || age > _num(H.maxAge, 62)) continue;
            const jobId = (p.job && p.job.id) || 'unemployed';
            const rank = (H.roles || []).indexOf(jobId);
            if (rank < 0) continue;
            const skill = _r2(Husbandry._skill(p) + (rank < 2 ? 0.15 : 0));
            out.push({ p, rank, skill, wage: _r2(_num(H.wage, 0.55) * skill), name: `${p.first} ${p.last}`.trim(), job: jobId, town });
        }
        return out.sort((x, y) => x.rank - y.rank || y.skill - x.skill || _num(x.p.id) - _num(y.p.id)).slice(0, 6);
    },

    hire(world, player, herdKey, pid) {
        const herd = Livestock.herd(player, herdKey);
        if (!herd) return { success: false, reason: 'No such herd.' };
        if (herd.herdsman) return { success: false, reason: `${herd.herdsman.name} already tends them.` };
        const c = Husbandry.candidates(world, player, herdKey).find(x => x.p.id === pid);
        if (!c) return { success: false, reason: 'They are not to be hired.' };
        c.p.herdsmanOf = herdKey;
        herd.herdsman = { pid: c.p.id, name: c.name, skill: c.skill, wage: c.wage, since: _day(world), town: { q: c.town.q, r: c.town.r }, drill: null, unpaid: 0 };
        return { success: true, text: `${c.name} takes charge of the herd at ${Utils.formatGold(c.wage)}g a day, paid into his own purse.` };
    },

    dismiss(world, player, herdKey) {
        const herd = Livestock.herd(player, herdKey);
        if (!herd || !herd.herdsman) return { success: false, reason: 'You have no herdsman there.' };
        const name = herd.herdsman.name;
        Husbandry._release(world, herd);
        return { success: true, text: `${name} goes back to his own work.` };
    },

    _release(world, herd) {
        const hm = herd.herdsman;
        if (!hm) return;
        const t = world && typeof world.getTile === 'function' ? world.getTile(hm.town.q, hm.town.r) : null;
        const p = t && t.settlement && t.settlement.folk && Array.isArray(t.settlement.folk.people) ? t.settlement.folk.people.find(x => x && x.id === hm.pid) : null;
        if (p) delete p.herdsmanOf;
        delete herd.herdsman;
    },

    _herdsmanDay(world, player, herd, pl, ctx) {
        const hm = herd.herdsman;
        if (!hm) return;
        const H = Husbandry.config().herdsman || {};
        const t = world && typeof world.getTile === 'function' ? world.getTile(hm.town.q, hm.town.r) : null;
        const p = t && t.settlement && t.settlement.folk && Array.isArray(t.settlement.folk.people) ? t.settlement.folk.people.find(x => x && x.id === hm.pid) : null;
        if (!p || p.died != null || p.away) {
            ctx.notices.push({ icon: '🧑‍🌾', title: 'Herdsman Gone', text: `${hm.name}, who tended your herd at ${pl.name}, is no longer to be found.`, type: 'warning' });
            delete herd.herdsman;
            return;
        }
        // wage, into his purse
        if (_num(player.gold) >= hm.wage) {
            player.gold = _r2(_num(player.gold) - hm.wage);
            p.purse = _r2(_num(p.purse) + hm.wage);
            Ledger.record(player, 'livestock', -hm.wage);
            Livestock.book(player, 'wages', -hm.wage, world);
            hm.unpaid = 0;
        } else {
            hm.unpaid = _num(hm.unpaid) + 1;
            if (hm.unpaid >= 3) {
                ctx.notices.push({ icon: '🧑‍🌾', title: 'Herdsman Quits', text: `${hm.name} leaves your herd at ${pl.name}: three days unpaid.`, type: 'warning' });
                Husbandry._release(world, herd);
                return;
            }
        }
        const town = t.settlement;
        // the farrier, when a hoof is worn
        const care = Horses.config().care || {};
        for (const a of herd.animals) {
            if (a.sp !== 'horse' || !a.hoof || a.hoof < _num(care.hoofLame, 70) * 0.85 || a.shodDay === _day(world)) continue;
            if (Horses.farrier(town)) Horses.shoe(world, player, herd, pl, a);
        }
        // a lesson a day
        if (hm.drill) {
            const D = (Horses.config().disciplines || {})[hm.drill];
            const pupils = herd.animals.filter(a => a.sp === 'horse' && !Horses.unfit(Horses.ensure(a), _day(world)) && a.trainedDay !== _day(world))
                .sort((x, y) => _num(x.skill[hm.drill]) - _num(y.skill[hm.drill]) || String(x.id).localeCompare(String(y.id)));
            const a = pupils[0];
            if (D && a) {
                const before = _num(a.skill[hm.drill]);
                const r = Horses.train(world, player, herd, pl, a, hm.drill, hm.skill * 2);
                if (r.success) {
                    // (a hired hand teaches less than a master)
                    a.skill[hm.drill] = _r2(before + (a.skill[hm.drill] - before) * _num(H.drillGain, 0.7));
                    Horses.refresh(a);
                }
            }
        }
    },

    setDrill(player, herdKey, disc) {
        const herd = Livestock.herd(player, herdKey);
        if (!herd || !herd.herdsman) return { success: false, reason: 'You have no herdsman there.' };
        if (disc && !(Horses.config().disciplines || {})[disc]) return { success: false, reason: 'No such schooling.' };
        herd.herdsman.drill = disc || null;
        return { success: true, text: disc ? `${herd.herdsman.name} will school a horse a day in ${Horses.config().disciplines[disc].name.toLowerCase()}.` : `${herd.herdsman.name} will leave the schooling.` };
    },

    // ── To market ─────────────────────────────────────────

    /**
     * Drive `n` head of `id` from a herd to a market `s` up to droveMax hexes away: the drover's fee a head a hex
     * (to your herdsman, else the home town's purse) and a shrink of weight a hex off the price.
     */
    drove(world, player, herdKey, s, id, n = 1) {
        const herd = Livestock.herd(player, herdKey);
        if (!herd || !s) return { success: false, reason: 'No such herd or market.' };
        const M = Livestock.config().market || {};
        const hexes = Hex.distance(herd.place.q, herd.place.r, s.q, s.r);
        if (hexes > _num(M.droveMax, 12)) return { success: false, reason: `${s.name} is too far to drive them (${hexes} hexes).` };
        const D = Husbandry.config().droving || {};
        const shrink = Math.min(_num(D.shrinkMax, 0.15), _num(D.shrink, 0.012) * hexes);
        const fee = Livestock.droveFee(id, n, hexes);
        if (_num(player.gold) < fee) return { success: false, reason: `The drovers ask ${Utils.formatGold(fee)}g.` };
        const res = Livestock.sell(world, player, s, herdKey, id, n, { far: true, priceMul: 1 - shrink });
        if (!res.success) return res;
        // the drovers' fee: the herdsman's, else the home town's
        const gold = Math.min(fee, _num(player.gold));
        player.gold = _r2(_num(player.gold) - gold);
        const hm = herd.herdsman;
        const home = Livestock.townNear(world, herd.place.q, herd.place.r);
        const man = hm && home && home.folk && Array.isArray(home.folk.people) ? home.folk.people.find(x => x && x.id === hm.pid) : null;
        if (man) man.purse = _r2(_num(man.purse) + gold);
        else Livestock.purse(world, home, gold);
        Ledger.record(player, 'livestockFeed', -gold);
        Livestock.book(player, 'droving', -gold, world);
        res.fee = gold;
        res.text = `${res.text} (${hexes} hexes of road: ${Math.round(shrink * 100)}% off for the weight lost${gold ? `, ${Utils.formatGold(gold)}g to the drovers` : ''}).`;
        return res;
    },

    // ── Dairy ─────────────────────────────────────────────

    /** Make cheese or butter of a herd's stored milk (the milk is used up). */
    dairy(world, player, herdKey, kind) {
        const herd = Livestock.herd(player, herdKey);
        const R = (Husbandry.config().dairy || {})[kind];
        if (!herd || !R) return { success: false, reason: 'No such dairy work.' };
        const milk = Math.floor(_num(herd.store && herd.store.milk));
        const n = Math.floor(milk / _num(R.milk, 5)) * _num(R.makes, 1);
        if (n <= 0) return { success: false, reason: `It takes ${R.milk} milk for ${R.makes} ${R.name}: you have ${milk}.` };
        herd.store.milk = milk - (n / _num(R.makes, 1)) * _num(R.milk, 5) + (_num(herd.store.milk) - milk);
        if (herd.store.milk <= 0) delete herd.store.milk;
        herd.store[R.good] = _num(herd.store[R.good]) + n;
        Livestock.book(player, `#${R.good}`, n, world);
        return { success: true, made: n, text: `The dairy turns the milk into ${n} ${R.name}: collect it from the store.` };
    },

    // ── The sire ──────────────────────────────────────────

    setSire(player, herdKey, horseId) {
        const herd = Livestock.herd(player, herdKey);
        if (!herd) return { success: false, reason: 'No such herd.' };
        if (!horseId) { delete herd.sire; return { success: true, text: 'The best stallion will be put to the mares.' }; }
        const a = herd.animals.find(x => x.id === horseId && x.sp === 'horse' && x.sex === 'm' && !x.gelded);
        if (!a) return { success: false, reason: 'That is no stallion.' };
        herd.sire = a.id;
        return { success: true, text: `${Horses.ensure(a).name} will cover your mares.` };
    },

    // ── The day ───────────────────────────────────────────

    /**
     * The husbandry day of every herd, after Livestock.processDay: grass, wages, the young, sickness,
     * thieves, each horse's body; then your mount's schooling and the race meets.
     * → { notices }
     */
    processDay(world, player) {
        const notices = [];
        if (!player || !world) return { notices };
        const st = Livestock.state(player);
        const day = _day(world);
        if (st.hbDay === day) return { notices };
        st.hbDay = day;
        Horses.mountDay(player);
        if (st.herds.length) {
            const places = new Map(Livestock.places(world, player).map(pl => [pl.key, pl]));
            const rng = Livestock.stream(`${Livestock.seed(world)}:husbandry:${day}`);
            Utils.withRng(rng, () => {
                for (const herd of st.herds.slice()) {
                    const pl = places.get(herd.key);
                    if (!pl) continue;
                    const ctx = { notices };
                    Husbandry._herdDay(world, player, herd, pl, ctx);
                }
                st.herds = st.herds.filter(h => h.animals.length || Object.keys(h.store || {}).some(k => _num(h.store[k]) > 0));
            });
        }
        for (const n of HorseRaces.processDay(world, player).notices) notices.push(n);
        return { notices };
    },

    _herdDay(world, player, herd, pl, ctx) {
        Husbandry._rangeDay(world, herd, pl);
        Husbandry._herdsmanDay(world, player, herd, pl, ctx);
        Husbandry._breedDay(world, player, herd, pl, ctx);
        // each horse's body
        const dead = [];
        for (const a of herd.animals.slice()) {
            if (a.sp !== 'horse') continue;
            if (Horses.horseDay(world, player, herd, pl, a, ctx)) dead.push(a);
        }
        if (dead.length) {
            herd.animals = herd.animals.filter(a => !dead.includes(a));
            for (const a of dead) {
                Livestock.book(player, '#lost:colic', 1, world);
                ctx.notices.push({ icon: '💀', title: 'Dead of Colic', text: `${a.name} died of colic at ${pl.name}.`, type: 'error' });
            }
        }
        Husbandry._diseaseDay(world, player, herd, pl, ctx);
        Husbandry._rustleDay(world, player, herd, pl, ctx);
        // the day's fodder, for the books (the herd paid it in Livestock.processDay)
    },

    // ── For the panels ────────────────────────────────────

    /** The husbandry ledger: { flow, prev, net, prevNet } (money by kind; '#kind' are counts). */
    ledger(player) {
        const b = Livestock.state(player).books || { flow: {}, prev: {} };
        const sum = (f) => _r2(Object.entries(f || {}).filter(([k]) => !k.startsWith('#')).reduce((s, [, v]) => s + _num(v), 0));
        return { flow: { ...(b.flow || {}) }, prev: { ...(b.prev || {}) }, net: sum(b.flow), prevNet: sum(b.prev) };
    },

    /** Per herd, for the panel: pasture, herdsman, ailing, expecting. */
    herdView(world, player) {
        const places = new Map(Livestock.places(world, player).map(pl => [pl.key, pl]));
        const out = [];
        for (const herd of Livestock.state(player).herds) {
            const pl = places.get(herd.key);
            if (!pl) continue;
            out.push({ herd, pl, key: herd.key, name: pl.name, pasture: Husbandry.pasture(world, pl, herd), ailing: Husbandry.ailing(herd), expecting: Husbandry.expecting(herd), herdsman: herd.herdsman || null });
        }
        return out;
    },
};
