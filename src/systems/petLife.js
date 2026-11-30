// ============================================
// PET LIFE — temperaments, hounds, guard dogs, ratters, litters, grief, falcons' seasons
// ============================================
// The depth under the animals you keep (systems/animalCompanions.js keeps their
// bodies: hunger, health, bond, age; systems/falconry.js the rules of a flight).
// data/petLife.json, state on each animal (a.temper, a.skill, a.ail, a.pregnant,
// hawk.manning, hawk.moult) and player.petLife = { v, litters, grief, goneSeen,
// falconer, rats } (saved: systems/saveLoad.js EXTRA_PLAYER_FIELDS):
//
//   TEMPER    one of seven, a hash of the world seed and its id: a bold dog barks
//             and bites more, a timid one runs, a loyal one bonds fast, a wilful
//             one will not be taught, a clever one learns at once
//   HOUND     houndHunt(): a hound with you finds game on the tile out of the real
//             stock (Ecology.take) — a find is a real carcass in your packs; its
//             track skill grows with every find; a hunted-out tile gives none
//   GUARD     guardWarning(): a dog with you, or kept at the house you lodge in,
//             barks at a thief (read by NpcTheft.awareness); barking teaches it
//   RATTERS   each day a home's larder may be raided by rats (the goods eaten go
//             out of the larder); a cat kept there kills them and it is noted
//   AILMENTS  mange, fever, a lame leg, a hawk's bumblefoot: a hash chance that
//             rises as health falls; tend() with goods from your packs, or a
//             healer's fee into the town's purse; untended it saps health
//   LITTERS   a bitch (or queen) and a dog (tom) of yours, adult and well, may
//             have young in spring; the young are weaned later and may be KEPT,
//             GIFTED to a person (their regard) or SOLD (the town's purse pays);
//             unclaimed ones go to neighbours. Only ever the parents' young
//   GRIEF     a death of a bonded animal leaves grief that dulls new bonds; a
//             burial shortens it
//   FALCON    manning (days on the fist, fed by hand), training stages by kills,
//             an annual moult (it will not fly), the falconer's skill, escape
//             of an unmanned or unloved hawk, and wild flights that take small
//             game from the real stock (Ecology.take) while you travel
//
// Pure domain module: world and player are parameters; every chance is a hash of
// the world seed and what it is about (no shared RNG stream is drawn).

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Ecology } from '../world/ecology.js';
import { Economy } from '../world/economy.js';
import { Ledger } from './ledger.js';
import { AnimalCompanions } from './animalCompanions.js';
import { Falconry } from './falconry.js';
import { StreetFollowers } from './streetFollowers.js';
import { Relationships } from './relationships.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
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

export const PetLife = {
    data() { return (DataLoader.get && DataLoader.get('petLife')) || {}; },
    line(key, vars = {}) { return _fmt((PetLife.data().lines || {})[key] || '', vars); },

    state(player) {
        if (!player) return null;
        let st = player.petLife;
        if (!_obj(st)) st = player.petLife = { v: 1, litters: [], grief: null, goneSeen: 0, falconer: 0, rats: 0 };
        if (!Array.isArray(st.litters)) st.litters = [];
        if (!Number.isFinite(st.goneSeen)) st.goneSeen = 0;
        if (!Number.isFinite(st.falconer)) st.falconer = 0;
        return st;
    },

    // ──────────── TEMPER AND SKILL ────────────

    /** An animal's temperament (backfilled by a hash: the same animal always has the same one). */
    temper(world, a) {
        if (!a) return null;
        const T = PetLife.data().temperaments || {};
        const ids = Object.keys(T);
        if (!ids.length) return null;
        if (!T[a.temper]) a.temper = ids[Math.floor(_frac('temper', _seed(world), a.id, a.name) * ids.length)];
        return a.temper;
    },

    temperDef(world, a) {
        const id = PetLife.temper(world, a);
        return (PetLife.data().temperaments || {})[id] || { bark: 1, bond: 1, run: 1, train: 1, fight: 1, greed: 1 };
    },

    /** An animal's learned skills { track, guard, rat }. */
    skill(a) {
        if (!_obj(a.skill)) a.skill = { track: 0, guard: 0, rat: 0 };
        return a.skill;
    },

    // ──────────── HOUND ────────────

    _hounds(player) {
        return AnimalCompanions._with(player).filter(a => a.species === 'dog' && AnimalCompanions.breed('dog', a.breed) && StreetFollowers.walks(player, StreetFollowers.animalKey(a.id)));
    },

    /**
     * Your hound runs game on this tile: the chance of a find follows its nose (track skill, breed), the
     * tile's real game and its own fitness; a find takes one head out of the stock (Ecology.take) and puts
     * the meat in your packs. → { success, found, text, animal }
     */
    houndHunt(world, player, tile) {
        const H = PetLife.data().hound || {};
        const hounds = PetLife._hounds(player).sort((x, y) => (y.breed === 'hound') - (x.breed === 'hound') || PetLife.skill(y).track - PetLife.skill(x).track);
        const a = hounds[0];
        if (!a) return { success: false, reason: 'You have no dog with you.' };
        if (!tile) return { success: false, reason: 'There is nowhere to hunt.' };
        const day = _day(world);
        a.hunts = a.hunts && a.hunts.day === day ? a.hunts : { day, n: 0 };
        if (a.hunts.n >= _num(H.huntsPerDay, 3)) return { success: false, reason: `${a.name} has run enough today.` };
        a.hunts.n += 1;
        const sk = PetLife.skill(a);
        const td = PetLife.temperDef(world, a);
        const ab = Ecology.enabled && Ecology.enabled() ? _num(Ecology.abundance(world, tile, 'game', day)) : 0.5;
        const nose = AnimalCompanions.effectOf(a, 'huntQty', world) / 0.12;
        const base = _num(H.findBase, 0.12) + sk.track * _num(H.findPerSkill, 0.004);
        const chance = _clamp((base + ab * _num(H.perAbundance, 0.5)) * Math.min(1.6, 0.5 + nose * 0.5) * td.train ** 0.5, 0, 0.9);
        if (ab < _num(H.minAbundance, 0.15) || _frac('hound', _seed(world), day, a.id, a.hunts.n, tile.q, tile.r) >= chance) {
            sk.track = _clamp(sk.track + _num(H.skillPerMiss, 0.5), 0, 100);
            return { success: true, found: false, animal: a, text: `${a.name} casts about and finds nothing.` };
        }
        if (Ecology.enabled && Ecology.enabled()) Ecology.take(world, tile, 'game', 1);
        player.inventory = player.inventory || {};
        for (const [g, n] of Object.entries(H.items || { game_meat: 1 })) player.inventory[g] = _num(player.inventory[g]) + n;
        if (_frac('hound-hide', _seed(world), day, a.id, a.hunts.n) < _num(H.hideChance, 0.5)) player.inventory.hide = _num(player.inventory.hide) + 1;
        sk.track = _clamp(sk.track + _num(H.skillPerFind, 3), 0, 100);
        a.bond = _clamp(_num(a.bond) + 0.5, 0, 100);
        let hurt = false;
        if (_frac('hound-hurt', _seed(world), day, a.id, a.hunts.n) < _num(H.hurtChance, 0.06) / Math.max(0.5, td.fight)) { a.health = _clamp(_num(a.health, 100) - _num(H.hurt, 10), 0, 100); hurt = true; }
        return { success: true, found: true, animal: a, hurt, text: `${PetLife.line('found', { name: a.name })}${hurt ? ' It came away with a bite.' : ''}` };
    },

    // ──────────── GUARD ────────────

    /**
     * The warning a dog gives at a thief's hand: the best of the dogs with you, and the dogs kept at the house
     * you lodge in (homeKey) at a share. Temperament and the dog's guard skill count.
     */
    guardWarning(player, world = null, homeKey = null) {
        if (!player) return 0;
        const G = PetLife.data().guard || {};
        let best = 0;
        const st = _obj(player.animalCompanions);
        for (const a of (st && Array.isArray(st.list) ? st.list : [])) {
            if (!a || a.species !== 'dog') continue;
            const here = !a.keptAt && StreetFollowers.walks(player, StreetFollowers.animalKey(a.id));
            const kept = a.keptAt && homeKey != null && a.keptAt === homeKey;
            if (!here && !kept) continue;
            const base = AnimalCompanions.effectOf(a, 'theftWarn', world) || 0;
            const v = base * PetLife.temperDef(world, a).bark * (1 + PetLife.skill(a).guard * _num(G.perSkill, 0.002) * 10) * (kept ? _num(G.homeShare, 0.8) : 1);
            best = Math.max(best, v);
        }
        return _clamp(best, 0, _num(G.max, 0.45));
    },

    /** A bark was heard (a thief spotted): the dog learns its work. → the dog */
    noteBark(player, world = null) {
        const G = PetLife.data().guard || {};
        let top = null, tv = 0;
        for (const a of AnimalCompanions._with(player)) {
            if (a.species !== 'dog') continue;
            const v = AnimalCompanions.effectOf(a, 'theftWarn', world);
            if (v > tv) { tv = v; top = a; }
        }
        if (top) PetLife.skill(top).guard = _clamp(PetLife.skill(top).guard + _num(G.skillPerBark, 2), 0, 100);
        return top;
    },

    // ──────────── AILMENTS ────────────

    _ailFor(world, a, day) {
        const A = PetLife.data().ailments || {};
        const D = PetLife.data();
        const low = Math.max(0, 80 - _num(a.health, 100));
        const p = _num(D.ailChance, 0.004) + low * _num(D.ailChancePerLowHealth, 0.0004);
        if (_frac('ail', _seed(world), day, a.id) >= p) return null;
        const ids = Object.keys(A).filter(id => (A[id].species || []).includes(a.species));
        if (!ids.length) return null;
        return ids[Math.floor(_frac('ail-kind', _seed(world), day, a.id) * ids.length)];
    },

    /** Tend an ailing animal: the cure's goods from your packs (a healer's fee in a town instead, into its purse). */
    tend(player, world, id, settlement = null) {
        const a = AnimalCompanions.get(player, id);
        if (!a) return { success: false, reason: 'No such animal.' };
        if (!a.ail) return { success: false, reason: `${a.name} is not ailing.` };
        const def = (PetLife.data().ailments || {})[a.ail.id] || {};
        const cure = def.cure || {};
        const inv = player.inventory || {};
        if (Object.entries(cure).every(([g, n]) => _num(inv[g]) >= n)) {
            for (const [g, n] of Object.entries(cure)) { inv[g] -= n; if (inv[g] <= 0) delete inv[g]; }
            a.ail = null;
            a.bond = _clamp(_num(a.bond) + 3, 0, 100);
            return { success: true, text: `You dress ${a.name}'s trouble with your own goods. ${PetLife.line('cured', { name: a.name })}` };
        }
        if (!settlement) return { success: false, reason: `You need ${Object.keys(cure).join(' and ')}, or a healer in a town.` };
        const fee = _num(PetLife.data().vetFee, 6);
        if (_num(player.gold) < fee) return { success: false, reason: `The healer wants ${Utils.formatGold(fee)} gold.` };
        player.gold = Utils.cents(player.gold - fee);
        Economy.payTown(settlement, fee);
        Ledger.record(player, 'animals', -fee);
        a.ail = null;
        a.bond = _clamp(_num(a.bond) + 2, 0, 100);
        return { success: true, cost: fee, text: `A healer sees to ${a.name} for ${Utils.formatGold(fee)} gold. ${PetLife.line('cured', { name: a.name })}` };
    },

    // ──────────── LITTERS ────────────

    /** Pups and kits waiting on a homing decision: [{ id, species, breed, dam, born, n, weanDay, deadline }]. */
    litters(player) { return PetLife.state(player).litters; },

    _mate(player, dam, world) {
        const st = AnimalCompanions.state(player);
        const B = PetLife.data().breeding || {};
        return st.list.find(m => m && m !== dam && m.species === dam.species && m.sex === 'm' && AnimalCompanions.ageDays(m, world) >= _num((AnimalCompanions.species(m.species) || {}).matureDays, 90)
            && _num(m.bond) >= _num(B.minBond, 30) && _num(m.health, 100) >= _num(B.minHealth, 60) && (m.keptAt || null) === (dam.keptAt || null));
    },

    _breed(world, player, notices) {
        const B = PetLife.data().breeding || {};
        const day = _day(world);
        const season = world && (world.season || null);
        const st = PetLife.state(player);
        for (const a of AnimalCompanions.list(player, world)) {
            if (!a || !B.gestationDays || !B.gestationDays[a.species]) continue;
            if (a.pregnant) {
                if (day < a.pregnant.due) continue;
                const mate = a.pregnant.sire;
                const [lo, hi] = (B.litter || {})[a.species] || [2, 4];
                const n = lo + Math.floor(_frac('litter', _seed(world), a.id, a.pregnant.due) * (hi - lo + 1));
                const breed = a.breed;
                st.litters.push({ id: `L${day}-${a.id}`, species: a.species, breed, dam: a.name, sire: mate, born: day, n, weanDay: day + _num(B.weanDays, 24), deadline: day + _num(B.weanDays, 24) + _num(B.homesAfterDays, 12), weaned: false, bond: _num(a.bond) });
                a.pregnant = null;
                a.nursed = day;
                notices.push({ icon: a.species === 'dog' ? '🐶' : '🐱', title: 'A Litter', text: PetLife.line(a.species === 'cat' ? 'litterCat' : 'litter', { dam: a.name, n }), type: 'success' });
                continue;
            }
            if (a.sex !== 'f' || (a.nursed != null && day - a.nursed < 60)) continue;
            if (AnimalCompanions.ageDays(a, world) < _num((AnimalCompanions.species(a.species) || {}).matureDays, 90)) continue;
            if (!(B.season || []).includes(season)) continue;
            if (_num(a.bond) < _num(B.minBond, 30) || _num(a.health, 100) < _num(B.minHealth, 60) || _num(a.hunger, 80) < _num(B.minHunger, 40)) continue;
            const sire = PetLife._mate(player, a, world);
            if (!sire) continue;
            if (_frac('mate', _seed(world), day, a.id) < _num(B.chance, 0.05)) a.pregnant = { sire: sire.name, due: day + _num(B.gestationDays[a.species], 21) };
        }
        // weaned, then homed by neighbours when nobody has them
        for (const l of st.litters.slice()) {
            if (!l.weaned && day >= l.weanDay) {
                l.weaned = true;
                notices.push({ icon: '🐾', title: 'Weaned', text: PetLife.line('weaned', { dam: l.dam, days: Math.max(0, l.deadline - day) }), type: 'info' });
            }
            if (day >= l.deadline) {
                st.litters = st.litters.filter(x => x !== l);
                notices.push({ icon: '🐾', title: 'Homed', text: PetLife.line('homed', { dam: l.dam }), type: 'info' });
            }
        }
    },

    _pupPrice(world, l) {
        const B = PetLife.data().breeding || {};
        const b = AnimalCompanions.breed(l.species, l.breed);
        return Math.max(1, Math.round(_num(b && b.price, _num((B.price || {})[l.species], 8)) * 0.6));
    },

    /** Keep one of a weaned litter as your own (room for it, a bond from the start). */
    keepPup(player, world, litterId) {
        const l = PetLife.state(player).litters.find(x => x.id === litterId);
        if (!l || !l.weaned || l.n < 1) return { success: false, reason: 'None to keep.' };
        const B = PetLife.data().breeding || {};
        if (AnimalCompanions.state(player).list.length >= AnimalCompanions.config().maxAnimals) return { success: false, reason: 'You cannot look after more animals.' };
        l.n -= 1;
        const a = AnimalCompanions.acquire(world, player, l.species, { breed: l.breed, ageDays: _num(B.weanDays, 24), bond: _num(B.keepBond, 55), from: 'bred' });
        PetLife._tidy(player);
        return { success: true, animal: a, text: `You keep one of ${l.dam}'s young: ${a.name}.` };
    },

    /** Sell a pup: the town's purse pays (what it can). */
    sellPup(player, world, settlement, litterId) {
        const l = PetLife.state(player).litters.find(x => x.id === litterId);
        if (!l || !l.weaned || l.n < 1) return { success: false, reason: 'None to sell.' };
        const price = PetLife._pupPrice(world, l);
        const got = Economy.drawTown(settlement, price);
        if (!(got > 0)) return { success: false, reason: 'The town cannot pay for one now.' };
        l.n -= 1;
        player.gold = Utils.cents(_num(player.gold) + got);
        Ledger.record(player, 'animals', got);
        PetLife._tidy(player);
        return { success: true, gold: got, text: `You sell one of ${l.dam}'s young for ${Utils.formatGold(got)} gold.` };
    },

    /** Give a pup to a person you know: their regard for you grows. */
    giftPup(player, world, npcId, litterId) {
        const l = PetLife.state(player).litters.find(x => x.id === litterId);
        if (!l || !l.weaned || l.n < 1) return { success: false, reason: 'None to give.' };
        const B = PetLife.data().breeding || {};
        const rel = Relationships.getRelationship(player, npcId);
        if (!rel) return { success: false, reason: 'You do not know them.' };
        l.n -= 1;
        rel.score = _num(rel.score) + _num(B.giftRegard, 6);
        if (Array.isArray(rel.history)) rel.history.push({ day: _day(world), action: 'gift_pup', result: l.dam });
        PetLife._tidy(player);
        return { success: true, regard: _num(B.giftRegard, 6), text: `You give one of ${l.dam}'s young to a friend; they are touched.` };
    },

    _tidy(player) {
        const st = PetLife.state(player);
        st.litters = st.litters.filter(l => l.n > 0);
    },

    // ──────────── GRIEF ────────────

    /** Notice animals gone since last seen: a bonded one leaves grief. */
    _mourn(player, world, notices) {
        const G = PetLife.data().grief || {};
        const st = PetLife.state(player);
        const gone = AnimalCompanions.state(player).gone;
        // (each loss is mourned once, and only if it is recent: an old save's dead are long grieved)
        const fresh = gone.filter(g => g && !g.mourned && _day(world) - _num(g.day) <= 3);
        for (const g of gone) if (g) g.mourned = true;
        st.goneSeen = gone.length;
        for (const g of fresh) {
            if (g.how === 'ran off' || _num(g.bond) < _num(G.minBond, 30)) continue;
            const days = Math.min(_num(G.maxDays, 40), Math.round(_num(g.bond) * _num(G.daysPerBond, 0.4)));
            const cur = st.grief;
            st.grief = { name: g.name, since: _day(world), until: Math.max(cur ? cur.until : 0, _day(world) + days), depth: Math.min(1, _num(g.bond) / 100) };
            notices.push({ icon: '🕯️', title: `${g.name} Is Mourned`, text: PetLife.line('grief', { name: g.name }), type: 'warning' });
        }
        if (st.grief && _day(world) >= st.grief.until) st.grief = null;
    },

    grieving(player, world) {
        const g = PetLife.state(player).grief;
        return g && _day(world) < g.until ? g : null;
    },

    /** Bury the lost one: it eases the grief (a burial's share of the days left). */
    bury(player, world) {
        const g = PetLife.grieving(player, world);
        if (!g) return { success: false, reason: 'There is nothing to mourn.' };
        const left = g.until - _day(world);
        g.until = _day(world) + Math.round(left * _num(PetLife.data().grief.burialShare, 0.5));
        g.buried = true;
        return { success: true, text: `You lay ${g.name} to rest. It helps.` };
    },

    // ──────────── FALCON ────────────

    manning(hawk) { return hawk ? _num(hawk.manning) : 0; },

    /** Training stage in words: { id, name, next } by manning and kills. */
    stage(hawk) {
        const F = PetLife.data().falcon || {};
        const kills = _num(hawk && hawk.hawking && hawk.hawking.kills);
        const manned = PetLife.manning(hawk) >= _num(F.mannedAt, 24);
        let cur = F.stages[0];
        for (const s of F.stages) if ((!s.manned || manned) && kills >= s.kills) cur = s;
        const i = F.stages.indexOf(cur);
        return { id: cur.id, name: cur.name, next: F.stages[i + 1] || null, manned };
    },

    falconerLevel(player) {
        const F = PetLife.data().falcon || {};
        return Math.floor(_num(PetLife.state(player).falconer) / Math.max(1, _num(F.falconerPerLevel, 8)));
    },

    /** The hawk's flights improve with the falconer's skill: a bonus on the kill chance (read by Falconry.chance). */
    flightBonus(player) {
        return PetLife.falconerLevel(player) * _num((PetLife.data().falcon || {}).chancePerLevel, 0.015);
    },

    /** Hand-feeding a hawk on the fist: it comes to man. → { success, text } */
    handFeed(player, world, id) {
        const hawk = AnimalCompanions.get(player, id);
        const F = PetLife.data().falcon || {};
        if (!hawk || hawk.species !== 'hawk') return { success: false, reason: 'That is not a hawk.' };
        const day = _day(world);
        if (hawk.manned === day) return { success: false, reason: `${hawk.name} has been worked with today.` };
        if (_num(hawk.bond) < _num(F.mannedBondMin, 20) && hawk.manning > 8) return { success: false, reason: `${hawk.name} will not stand the glove: win it with food first.` };
        const fed = AnimalCompanions.feed(player, id, null, world);
        if (fed && fed.success === false) return { success: false, reason: fed.reason || 'You have nothing to give it.' };
        const td = PetLife.temperDef(world, hawk);
        hawk.manning = _num(hawk.manning) + _num(F.mannedPerDay, 1) * td.train;
        hawk.manned = day;
        PetLife.state(player).falconer += 0.2;
        return { success: true, text: `${hawk.name} takes the meat from your glove. It is ${PetLife.stage(hawk).name}.` };
    },

    moulting(world, hawk) { return !!(hawk && hawk.moult && _day(world) < hawk.moult.until); },

    /** A flight at wild quarry while you travel: small game out of the real stock. → { success, found, text } */
    wildFlight(world, player, tile) {
        const hawk = AnimalCompanions._with(player).find(a => a.species === 'hawk');
        const F = PetLife.data().falcon || {};
        if (!hawk || !tile) return { success: false, reason: 'No hawk with you.' };
        if (hawk.raked || PetLife.moulting(world, hawk) || !PetLife.stage(hawk).manned) return { success: false, reason: `${hawk.name} cannot be flown.` };
        const day = _day(world);
        if (hawk.wild && hawk.wild.day === day && hawk.wild.n >= _num(F.wildFlights, 2)) return { success: false, reason: `${hawk.name} has flown enough today.` };
        hawk.wild = hawk.wild && hawk.wild.day === day ? hawk.wild : { day, n: 0 };
        hawk.wild.n += 1;
        const ab = Ecology.enabled && Ecology.enabled() ? _num(Ecology.abundance(world, tile, 'game', day)) : 0.5;
        const chance = _clamp((_num(F.wildFlightChance, 0.3) + Falconry.training(hawk) * 0.3 + PetLife.flightBonus(player)) * Math.min(1.2, ab * 1.5), 0, 0.85);
        hawk.hawked = { day, flights: _num(hawk.hawked && hawk.hawked.day === day ? hawk.hawked.flights : 0) + 1, kills: _num(hawk.hawked && hawk.hawked.kills), fed: false };
        PetLife.state(player).falconer += _num(F.falconerPerFlight, 0.4);
        if (ab < 0.15 || _frac('wildflight', _seed(world), day, hawk.id, hawk.wild.n) >= chance) return { success: true, found: false, text: `${hawk.name} stoops and misses.` };
        if (Ecology.enabled && Ecology.enabled()) Ecology.take(world, tile, 'game', 1);
        Falconry.bound(world, hawk);
        player.inventory = player.inventory || {};
        for (const [g, n] of Object.entries(F.wildItems || {})) player.inventory[g] = _num(player.inventory[g]) + n;
        hawk.bond = _clamp(_num(hawk.bond) + 1, 0, 100);
        return { success: true, found: true, text: PetLife.line('found', { name: hawk.name }) };
    },

    _hawkDay(world, player, a, notices) {
        const F = PetLife.data().falcon || {};
        const day = _day(world);
        const doy = day % _num(AnimalCompanions.config().dayYear, 120);
        if (!a.moult && doy >= F.moultStart && doy < F.moultStart + 3 && !(a.moultYear === Math.floor(day / 120))) {
            a.moult = { until: day + F.moultDays };
            a.moultYear = Math.floor(day / 120);
            notices.push({ icon: '🪶', title: 'Moulting', text: PetLife.line('moult', { name: a.name }), type: 'info' });
        } else if (a.moult && day >= a.moult.until) {
            a.moult = null;
            notices.push({ icon: '🪶', title: 'In Fine Feather', text: PetLife.line('moultDone', { name: a.name }), type: 'success' });
        }
        // an unmanned or unloved hawk may leave for good
        const manned = PetLife.manning(a) >= F.mannedAt;
        const p = (!manned ? _num(F.unmannedEscape, 0.03) : 0) + (_num(a.bond) < _num(F.escapeBondBelow, 25) ? _num(F.escapeChance, 0.04) : 0);
        if (p > 0 && _frac('hawk-escape', _seed(world), day, a.id) < p * PetLife.temperDef(world, a).run) {
            AnimalCompanions._die(player, a, 'ran off', world, null);
            notices.push({ icon: '🪶', title: `${a.name} Escapes`, text: PetLife.line('escaped', { name: a.name }), type: 'warning' });
            return true;
        }
        return false;
    },

    // ──────────── THE DAY ────────────

    /**
     * ctx.larder(homeKey) → a home's larder; ctx.homes → the keys of homes you keep. → { notices }
     */
    processDay(world, player, ctx = {}) {
        const notices = [];
        if (!player) return { notices };
        const day = _day(world);
        const D = PetLife.data();
        const st = PetLife.state(player);
        const grief = PetLife.grieving(player, world);
        for (const a of AnimalCompanions.list(player, world)) {
            if (!a || a.id === 'mount') continue;
            const td = PetLife.temperDef(world, a);
            // a loyal one grows closer, a wilful one slips away; grief dulls it (a fed animal's bond was already given its day)
            const fed = _num(a.hunger) > 30;
            if (fed && !a.keptAt) a.bond = _clamp(_num(a.bond) + _num(AnimalCompanions.config().bondPerDayFed) * (td.bond - 1) * (grief ? _num(D.grief.bondDull, 0.5) : 1), 0, 100);
            if (_num(a.hunger) < 25 && _frac('run', _seed(world), day, a.id) < 0.03 * td.run && _num(a.bond) < 35) {
                AnimalCompanions._die(player, a, 'ran off', world, null);
                notices.push({ icon: '🐾', title: `${a.name} Is Gone`, text: AnimalCompanions.line('ranOff', { name: a.name }), type: 'warning' });
                continue;
            }
            // ailments
            if (a.ail) {
                const def = (D.ailments || {})[a.ail.id] || {};
                a.health = _clamp(_num(a.health, 100) + _num(def.healthPerDay), 0, 100);
                if (day - a.ail.since >= _num(def.days, 10)) {
                    a.ail = null;
                    notices.push({ icon: '🐾', title: 'Well Again', text: PetLife.line('cured', { name: a.name }), type: 'info' });
                } else if (a.health <= 0) { AnimalCompanions._die(player, a, 'sickness', world, notices); continue; }
            } else {
                const id = PetLife._ailFor(world, a, day);
                if (id) { a.ail = { id, since: day }; notices.push({ icon: '🐾', title: `${a.name} Is Ailing`, text: PetLife.line('ailing', { name: a.name, ail: D.ailments[id].name }), type: 'warning' }); }
            }
            if (a.species === 'hawk' && PetLife._hawkDay(world, player, a, notices)) continue;
        }
        PetLife._breed(world, player, notices);
        // rats in the larders
        const R = D.rats || {};
        for (const key of ctx.homes || []) {
            const larder = typeof ctx.larder === 'function' ? _obj(ctx.larder(key)) : null;
            if (!larder) continue;
            const cats = AnimalCompanions.keptAtHome(player, key).filter(a => a.species === 'cat');
            const cat = cats.sort((x, y) => PetLife.skill(y).rat - PetLife.skill(x).rat)[0];
            if (cat) {
                if (_frac('rat-kill', _seed(world), day, key, cat.id) < 0.25) {
                    PetLife.skill(cat).rat = _clamp(PetLife.skill(cat).rat + _num(R.catSkillPerKill, 1.5), 0, 100);
                    st.rats += _num(R.catKills, 2);
                }
                continue;
            }
            if (_frac('rat-raid', _seed(world), day, key) >= _num(R.raidChance, 0.015)) continue;
            const goods = Object.keys(larder).filter(g => _num(larder[g]) >= 1 && (R.foodGoods || []).includes(g));
            if (!goods.length) continue;
            const g = goods[Math.floor(_frac('rat-good', _seed(world), day, key) * goods.length)];
            const lost = Math.min(Math.floor(larder[g]), _num(R.raidLoss, 3));
            larder[g] -= lost;
            if (larder[g] <= 0) delete larder[g];
            notices.push({ icon: '🐀', title: 'Rats', text: PetLife.line('rats', { home: key, lost: `${lost} ${g.replace(/_/g, ' ')}` }), type: 'warning' });
        }
        PetLife._mourn(player, world, notices);
        return { notices: notices.slice(0, 4) };
    },
};
