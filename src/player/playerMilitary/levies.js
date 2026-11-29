// PlayerMilitary — levies: the men a recruit is raised from.
//
// A company raised in a town is made of that town's people: the town's head
// count falls by the men taken (from its labourers first: world/townLabour.js),
// and where the town keeps a roster of named people (systems/townsfolk.js) the
// young men who took the bounty are marked away with the army
// (p.away = { to: 'the army', withPlayer: true, army: levyId }). They come home
// when the company is let go or deserts (PlayerMilitary.releaseLevy 'home'), and
// die with it when it is destroyed ('died'). A weekly sweep (sweepLevies) finds
// companies lost by any other road (battle, thirst, the scaffold...) and
// counts their men among the dead.
//
// How many a town can give is per town per period (settlement.levy, saved with
// its tile): data/military.json → levies.

import { PlayerMilitary } from './_ref.js';
import { DataLoader } from '../../core/dataLoader.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { FarHire } from '../../systems/farHire.js';
import { TownLabour } from '../../world/townLabour.js';
import { Economy, Peoples } from './_imports.js';

const DEFAULTS = {
    periodDays: 30,      // a town's levy count resets after this many days
    perPeople: 50,       // one company per this many people, per period
    menPerStrength: 1,   // a company's men = its strength × this
    minMen: 1,
    maxMen: 30,
    minPopulation: 20,   // a town never gives up its last few people
    minAge: 17,
    maxAge: 40,
    womenToo: false,     // only men take the bounty, unless no man is left to
    sweepEvery: 7,       // days between sweeps for companies lost elsewhere
};

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const STAY = ['wedHouse', 'ward', 'court', 'office', 'steward', 'agent', 'protegeOf', 'farCall', 'templeCall', 'camp'];

Object.assign(PlayerMilitary, {
    /** The last day the military code saw (set by payUpkeep/recruitUnit with a world). */
    _levyToday: 0,

    levyConfig() {
        const src = DataLoader.military && DataLoader.military.levies;
        return { ...DEFAULTS, ...(src && typeof src === 'object' ? src : {}) };
    },

    /** Men in a company of `def` (a unit type or an army unit). */
    levyMen(def) {
        const C = PlayerMilitary.levyConfig();
        const n = Math.round(_num(def && def.strength, 5) * _num(C.menPerStrength, 1));
        return Math.max(_num(C.minMen, 1), Math.min(_num(C.maxMen, 30), n));
    },

    /** The town's levy record for the current period → { p, n } (reset when the period has turned). */
    _levyState(settlement, day) {
        const C = PlayerMilitary.levyConfig();
        const p = Math.floor(Math.max(0, _num(day)) / Math.max(1, _num(C.periodDays, 30)));
        if (!settlement.levy || typeof settlement.levy !== 'object') settlement.levy = { p, n: 0, out: [] };
        const L = settlement.levy;
        if (L.p !== p) { L.p = p; L.n = 0; }
        if (!Array.isArray(L.out)) L.out = [];
        return L;
    },

    /** Companies the town can give this period at most. */
    levyCap(settlement) {
        const C = PlayerMilitary.levyConfig();
        const pop = _num(settlement && settlement.population);
        const { capacityMult } = Peoples.recruitModifiers(settlement);
        const barracks = 1 + Economy.holdingFx(settlement, 'recruitCapacity');
        return Math.max(1, Math.floor((pop / Math.max(1, _num(C.perPeople, 50))) * capacityMult * barracks));
    },

    /** Companies still to be had from this town this period. */
    levyLeft(settlement, day = null) {
        if (!settlement) return 0;
        const d = day != null ? day : PlayerMilitary._levyToday;
        const L = PlayerMilitary._levyState(settlement, d);
        return Math.max(0, PlayerMilitary.levyCap(settlement) - _num(L.n));
    },

    /** Can this town spare `men` more people? */
    levyCanSpare(settlement, men) {
        const C = PlayerMilitary.levyConfig();
        return _num(settlement && settlement.population) - men >= _num(C.minPopulation, 20);
    },

    /** Young people of the roster who may take the bounty, likeliest first. */
    _levyCandidates(folk, day, player = null, world = null, where = null) {
        const C = PlayerMilitary.levyConfig();
        const out = [];
        // (none of the player's spies, factors, servants… marched off with the levy)
        const at = where && Number.isFinite(where.q) ? where : folk;
        const busy = player ? FarHire.serving(world || { day }, player, null) : null;
        for (const p of Townsfolk.residents(folk)) {
            const age = Townsfolk.age(p, day);
            if (age < _num(C.minAge, 17) || age > _num(C.maxAge, 40)) continue;
            if (p.role === 'noble' || p.role === 'priest' || p.role === 'child') continue;
            if (STAY.some(k => p[k] != null && p[k] !== false)) continue;
            if (p.job && (p.job.employer === 'player' || p.job.hired)) continue;
            if (p.ill && _num(p.ill.end, -1) >= day) continue;
            if (_num(p.jailedUntil) > day) continue;
            if (busy && busy(p, at)) continue;
            // (the player's own: a spouse, a lover, one who rides with them)
            if (p.rnpc != null && player) {
                if (player.spouse === p.rnpc) continue;
                const rel = player.relationships && player.relationships[p.rnpc];
                if (rel && (rel.isRomantic || rel.isLover || rel.betrothed)) continue;
                if (Array.isArray(player.travelParty) && player.travelParty.includes(p.rnpc)) continue;
            }
            out.push({ p, age });
        }
        const men = out.filter(x => x.p.gender !== 'female');
        const pool = men.length || !PlayerMilitary.levyConfig().womenToo ? men : out;
        // (the unwed young first, then the youngest; ties by id — no dice)
        pool.sort((a, b) => (a.p.spouse != null) - (b.p.spouse != null) || Math.abs(a.age - 21) - Math.abs(b.age - 21) || a.p.id - b.p.id);
        return pool.map(x => x.p);
    },

    /** Take `men` people out of the town's head count (labourers first). → taken */
    _levyTakeHeads(settlement, men) {
        const lab = settlement.labour;
        if (lab && TownLabour._valid(lab)) {
            const pop = Math.max(0, _num(settlement.population));
            const delta = {};
            let left = men;
            for (const s of ['peasants', 'artisans', 'merchants']) {
                const have = Math.floor(pop * _num(lab.sh[s]));
                const t = Math.min(left, have);
                if (t > 0) { delta[s] = -t; left -= t; }
            }
            if (left > 0) delta.peasants = _num(delta.peasants) - left;
            TownLabour._shift(settlement, lab, delta);
        } else {
            settlement.population = Math.max(0, Math.round(_num(settlement.population) - men));
        }
        return men;
    },

    /** Put `men` back into the town's head count. */
    _levyGiveHeads(settlement, men) {
        if (!(men > 0)) return;
        const lab = settlement.labour;
        if (lab && TownLabour._valid(lab)) TownLabour._shift(settlement, lab, { peasants: men });
        else settlement.population = Math.max(0, Math.round(_num(settlement.population) + men));
    },

    /**
     * Raise the men of a new company `unit` from `settlement`: the head count
     * falls, the roster's young men go with the army. Marks unit.levy and the
     * town's levy record. → { men, folk: [ids] }
     */
    raiseLevy(player, unit, settlement, world = null, opts = {}) {
        const day = world ? Math.floor(_num(world.day, 1)) : PlayerMilitary._levyToday;
        const men = opts.men != null ? opts.men : PlayerMilitary.levyMen(unit);
        const L = PlayerMilitary._levyState(settlement, day);
        L.n = _num(L.n) + 1;
        PlayerMilitary._levyTakeHeads(settlement, men);
        const id = `lv${day.toString(36)}_${(L.seq = _num(L.seq) + 1).toString(36)}_${_num(settlement.q, 0)}_${_num(settlement.r, 0)}`;
        const ids = [];
        const folk = settlement.folk && Array.isArray(settlement.folk.people) ? settlement.folk : null;
        if (folk) {
            // (the roster names a share of the town: men × residents ÷ people, the fraction carried over)
            const res = Townsfolk.residents(folk).length;
            const before = Math.max(1, _num(settlement.population) + men);
            let debt = _num(folk.levyDebt) + men * res / before;
            const cands = PlayerMilitary._levyCandidates(folk, day, player, world, settlement);
            while (debt >= 1 && cands.length) {
                const p = cands.shift();
                // (an away one's purse is in no count — systems/coinCensus.js: their heir's or their town's now)
                Townsfolk.leavePurse(folk, p, world, day);
                p.away = { d: day, to: 'the army', withPlayer: true, army: id };
                Townsfolk.note(p, day, 'enlisted', null, unit.name || 'the army');
                ids.push(p.id);
                debt -= 1;
            }
            folk.levyDebt = Math.max(0, Math.min(3, Math.round(debt * 100) / 100));
            if (ids.length) delete folk._index;
        }
        const q = settlement.q != null ? settlement.q : (opts.q != null ? opts.q : null);
        const r = settlement.r != null ? settlement.r : (opts.r != null ? opts.r : null);
        unit.levy = { id, q, r, town: settlement.name || null, men, folk: ids, d: day };
        L.out.push(id);
        if (!L.men || typeof L.men !== 'object') L.men = {};
        L.men[id] = men;
        return { men, folk: ids };
    },

    /** The settlement a levy record came from. */
    _levyTown(world, lv) {
        if (!world || !lv || lv.q == null || typeof world.getTile !== 'function') return null;
        const t = world.getTile(lv.q, lv.r);
        return t && t.settlement ? t.settlement : null;
    },

    /**
     * A company's men leave the army: 'home' (let go, deserted — back to their
     * town, its head count and its roster) or 'died' (they fell). Idempotent.
     */
    releaseLevy(player, world, unit, fate = 'home', cause = 'fell with the army') {
        const lv = unit && unit.levy;
        if (!lv || lv.done) return 0;
        lv.done = fate;
        const s = PlayerMilitary._levyTown(world, lv);
        if (!s) return 0;
        const day = world ? Math.floor(_num(world.day, 1)) : PlayerMilitary._levyToday;
        if (s.levy && Array.isArray(s.levy.out)) s.levy.out = s.levy.out.filter(x => x !== lv.id);
        if (s.levy && s.levy.men) delete s.levy.men[lv.id];
        if (fate === 'home') PlayerMilitary._levyGiveHeads(s, _num(lv.men));
        const folk = s.folk && Array.isArray(s.folk.people) ? s.folk : null;
        let n = 0;
        if (folk) {
            for (const id of lv.folk || []) {
                const p = Townsfolk.get(folk, id);
                if (!p || p.died != null || !p.away || p.away.army !== lv.id) continue;
                if (fate === 'home') {
                    p.away = null;
                    Townsfolk.note(p, day, 'cameHome', null, 'the army');
                } else {
                    p.away = null;
                    Townsfolk._die(folk, p, day, cause, world);
                }
                n++;
            }
            if (n) delete folk._index;
        }
        return n;
    },

    /** Every levy id still serving: the army and the garrisons of the towns `views`. */
    _liveLevies(player, views) {
        const live = new Set();
        for (const u of (player && player.army) || []) if (u && u.levy && !u.levy.done) live.add(u.levy.id);
        for (const s of views || []) {
            const g = s && s.holding && Array.isArray(s.holding.garrison) ? s.holding.garrison : null;
            if (g) for (const u of g) if (u && u.levy && !u.levy.done) live.add(u.levy.id);
        }
        return live;
    },

    /**
     * Weekly: companies gone from the army and the garrisons by any road not
     * released by name were lost — their men are counted among the dead.
     */
    sweepLevies(player, world) {
        if (!player || !world || typeof world.getSettlementViews !== 'function') return 0;
        const C = PlayerMilitary.levyConfig();
        const day = Math.floor(_num(world.day, 1));
        if (day % Math.max(1, _num(C.sweepEvery, 7)) !== 0) return 0;
        // (the dead or an interregnum: the army breaks up and the men walk home)
        const fate = player.interregnum || player.dead || player.isDead ? 'home' : 'died';
        const views = world.getSettlementViews();
        if (!views.some(s => s && s.levy && Array.isArray(s.levy.out) && s.levy.out.length)) return 0;
        const live = PlayerMilitary._liveLevies(player, views);
        let n = 0;
        for (const s of views) {
            const out = s && s.levy && Array.isArray(s.levy.out) ? s.levy.out : null;
            if (!out || !out.length) continue;
            for (const id of out.slice()) {
                if (live.has(id)) continue;
                n += PlayerMilitary._releaseById(world, s, id, fate);
            }
        }
        return n;
    },

    /** Release a levy known only by its id at town `s` (its unit is gone). */
    _releaseById(world, s, id, fate) {
        const folk = s.folk && Array.isArray(s.folk.people) ? s.folk : null;
        const ids = folk ? folk.people.filter(p => p && p.away && p.away.army === id).map(p => p.id) : [];
        const men = _num(s.levy && s.levy.men && s.levy.men[id]);
        return PlayerMilitary.releaseLevy(null, world, { levy: { id, q: s.q, r: s.r, men, folk: ids } }, fate);
    },
});
