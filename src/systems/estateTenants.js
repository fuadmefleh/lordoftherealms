// ============================================
// ESTATE TENANTS — the households who farm the estates about every town
// ============================================
// An estate's tenant households (world/estates.js households: e.hh, derived
// from the town's peasants) are kept as a small roster of their own on the
// estate, e.ten: each a tenant holding, a household with its name, the
// households of its kin who farm with it (n), its purse, its arrears and
// where it came from. At most maxHoldings of them, so a great estate's
// hundred households are a dozen holdings (n each), and the work stays small
// (a town's estates once a month, from systems/landMarket.js _townMonth).
//
//   sync     the roster follows e.hh: more households — others of the town's
//            peasants take up land (from: the town; their people are the
//            town's already), with nothing in their purses; fewer — the last
//            holdings give it up and go back into the town, their purses
//            spent there (into its purse)
//   earn     the month's crop they can sell (the share of it over their own
//            keep) bought by the town's market: coin out of the town's purse,
//            as far as it holds it, into their purses by their households
//   collect  the month's rent, each holding's share by its households, out
//            of its own purse to the estate's holder; short, the rest is that
//            holding's arrears (paid back first in a better month)
//   spend    what a holding has over savingsMonths of its rent is spent in
//            the town (into its purse): tools, cloth, ale, the miller's toll
//   evict    a holding more than evictMonths of rent behind is put out: it
//            leaves for the nearest town (systems/landMarket.js _refuge:
//            its people with it, world/townLabour.js moveStratum), its
//            purse spent there; others of the town take up its land
//   leave    households driven off by the rent (the player's high rents):
//            the most indebted go first, to a real town, with their purses
//
// Coin only moves — never made: the town's purse buys their crop, they pay
// their rent and spend the rest back into it. Their purses are counted by
// systems/coinCensus.js (folk, in the estate's town's realm). A crown's own
// estates take no rent in coin here (it is counted in the crown's taxes),
// so their holdings are named but move no coin.
//
// Deterministic: names from a hash of the estate and the holding's id; no
// dice drawn. Tuned in data/estates.json tenants.

import { Utils } from '../core/utils.js';
import { Estates } from '../world/estates.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { TownLabour } from '../world/townLabour.js';
import { Cultures } from '../world/cultures.js';
import { Townsfolk } from './townsfolk.js';

const DEF = { enabled: true, maxHoldings: 12, savingsMonths: 1, evictMonths: 4, keepLog: 6 };
const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _r2 = (v) => Utils.cents(v);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

function _pick(list, key) {
    return list[(Utils.hashStr(String(key)) >>> 0) % list.length];
}

/** Coin spent in a town, into its purse (one that takes no coin: the nearest that does; none: booked lost). → spent */
function _toTown(world, live, amount) {
    const a = _r2(amount);
    if (!(a > 0) || !live) return 0;
    const paid = Economy.payTown(live, a);
    if (paid > 0) return paid;
    if (!Economy.payNearest(world, live.q, live.r, a)) MoneySupply.leak(world, -a, 'tenants');
    return a;
}

export const EstateTenants = {
    config() {
        const d = _obj(Estates.config().tenants);
        return { ...DEF, ...(d || {}) };
    },

    on() { return EstateTenants.config().enabled !== false; },

    /** The estate's tenant holdings (made on first asking). */
    list(e) {
        if (!e) return [];
        if (!Array.isArray(e.ten)) e.ten = [];
        return e.ten;
    },

    /** Households on the roster (Σ n). */
    households(e) {
        return EstateTenants.list(e).reduce((t, h) => t + Math.max(0, _num(h.n)), 0);
    },

    /** Coin in the tenants' purses. */
    coin(e) {
        return _r2(EstateTenants.list(e).reduce((t, h) => t + Math.max(0, _num(h.purse)), 0));
    },

    /** A tenant's name in the town's tongue. */
    _name(world, e, live, id) {
        let culture = null;
        try { culture = live ? Cultures.cultureOf(world, live) : null; } catch (err) { culture = null; }
        const TC = Townsfolk.config();
        const firsts = (culture && Cultures.commonNames(culture, 'male')) || (TC.names && TC.names.male) || ['Tam'];
        const lasts = (culture && Cultures.surnames(culture)) || TC.lastNames || ['Hayward'];
        return `${_pick(firsts, `${e.id}|f|${id}`)} ${_pick(lasts, `${e.id}|l|${id}`)}`;
    },

    /** Share out the estate's households among its holdings (kin farming together). */
    _spread(ten, hh) {
        const n = ten.length;
        if (!n) return;
        const base = Math.floor(hh / n);
        let extra = hh - base * n;
        for (const h of ten) { h.n = base + (extra > 0 ? 1 : 0); if (extra > 0) extra--; }
    },

    /**
     * The roster follows e.hh: new holdings are the town's own peasants taking
     * up land; holdings given up go back into the town, their purses spent there.
     */
    sync(world, e, live, day) {
        if (!EstateTenants.on() || !e) return;
        const C = EstateTenants.config();
        const ten = EstateTenants.list(e);
        const hh = Math.max(0, Math.round(_num(e.hh)));
        const want = Math.min(Math.max(1, Math.round(_num(C.maxHoldings, 12))), hh);
        while (ten.length > want) {
            // (the newest give up their land first)
            const h = ten.pop();
            _toTown(world, live, _num(h.purse));
            h.purse = 0;
        }
        while (ten.length < want) {
            const id = e.tid = _num(e.tid) + 1;
            ten.push({ id, name: EstateTenants._name(world, e, live, id), n: 1, purse: 0, owed: 0, since: _num(day), from: (live && live.name) || null });
        }
        EstateTenants._spread(ten, hh);
    },

    /** The month's crop they sell, bought by the town's market out of its purse, into their purses. → paid */
    earn(world, e, live, amount) {
        const ten = EstateTenants.list(e);
        const hh = EstateTenants.households(e);
        if (!(amount > 0) || !hh || !live || !live.economy || !Number.isFinite(live.economy.gold)) return 0;
        const got = Utils.centsDown(Math.min(amount, Math.max(0, live.economy.gold)));
        if (!(got > 0)) return 0;
        live.economy.gold = _r2(live.economy.gold - got);
        let left = got;
        ten.forEach((h, i) => {
            const share = i === ten.length - 1 ? left : Utils.centsDown(got * _num(h.n) / hh);
            h.purse = _r2(_num(h.purse) + share);
            left = _r2(left - share);
        });
        return got;
    },

    /**
     * The month's rent `amount`, each holding's share by its households, out of
     * its own purse; short, the rest is its arrears; a good month pays back what
     * it owes first. → { taken, short }
     */
    collect(world, e, amount) {
        const ten = EstateTenants.list(e);
        const hh = EstateTenants.households(e);
        const out = { taken: 0, short: 0 };
        if (!(amount > 0) || !hh) return out;
        for (const h of ten) {
            const share = _r2(amount * _num(h.n) / hh);
            const due = _r2(share + Math.max(0, _num(h.owed)));
            const take = Utils.centsDown(Math.min(due, Math.max(0, _num(h.purse))));
            h.purse = _r2(_num(h.purse) - take);
            h.owed = _r2(Math.max(0, due - take));
            h.due = share;
            out.taken = _r2(out.taken + take);
            if (take + 0.004 < share) out.short = _r2(out.short + share - take);
        }
        return out;
    },

    /** What each holding has over savingsMonths of its rent is spent in the town. → spent */
    spend(world, e, live) {
        const C = EstateTenants.config();
        let spent = 0;
        for (const h of EstateTenants.list(e)) {
            const keep = _num(C.savingsMonths, 3) * Math.max(_num(h.due), 1);
            const over = Utils.centsDown(_num(h.purse) - keep);
            if (!(over > 0)) continue;
            const paid = _toTown(world, live, over);
            h.purse = _r2(_num(h.purse) - paid);
            spent = _r2(spent + paid);
        }
        return spent;
    },

    /** A holding gone from the land: its people to `dest` (or back into the town), its purse spent there. */
    _go(world, e, live, h, dest, n, hhSize, move = true) {
        const share = _num(h.n) > 0 ? Math.min(1, n / _num(h.n)) : 1;
        const coin = Utils.centsDown(_num(h.purse) * share);
        const to = dest || live;
        if (move && dest && dest !== live) TownLabour.moveStratum(live, dest, 'peasants', n * hhSize);
        const paid = _toTown(world, to, coin);
        h.purse = _r2(_num(h.purse) - paid);
        h.owed = _r2(Math.max(0, _num(h.owed)) * (1 - share));
        h.n = Math.max(0, _num(h.n) - n);
    },

    /** Note who left, and for where (the last few). */
    _note(e, h, n, why, to, day) {
        const C = EstateTenants.config();
        if (!Array.isArray(e.tenGone)) e.tenGone = [];
        e.tenGone.push({ name: h.name, n, why, to: (to && to.name) || null, day: _num(day) });
        if (e.tenGone.length > _num(C.keepLog, 6)) e.tenGone.splice(0, e.tenGone.length - _num(C.keepLog, 6));
    },

    /**
     * Holdings more than evictMonths of rent behind are put out: to the town
     * `dest` (a town, or a function giving it: asked only when one is put out),
     * their purses with them; others of the town take up the land (a fresh
     * holding in its place). → [{ name, n, to }]
     */
    evict(world, e, live, dest, day, hhSize = 5) {
        const C = EstateTenants.config();
        const ten = EstateTenants.list(e);
        const out = [];
        for (let i = 0; i < ten.length; i++) {
            const h = ten[i];
            if (!(_num(h.due) > 0) || _num(h.owed) <= _num(C.evictMonths, 4) * _num(h.due)) continue;
            if (typeof dest === 'function') dest = dest() || null;
            const n = Math.max(1, _num(h.n));
            EstateTenants._go(world, e, live, h, dest, n, hhSize);
            EstateTenants._note(e, h, n, 'evicted', dest, day);
            out.push({ name: h.name, n, to: dest ? dest.name : null });
            const id = e.tid = _num(e.tid) + 1;
            ten[i] = { id, name: EstateTenants._name(world, e, live, id), n, purse: 0, owed: 0, since: _num(day), from: (live && live.name) || null };
        }
        return out;
    },

    /**
     * `n` households leave the land for `dest` (driven off by the rent): the most
     * indebted first, with their purses (`moved`: their people already moved, by
     * the caller's moveStratum). → households gone
     */
    leave(world, e, live, dest, n, day, hhSize = 5, moved = false) {
        const ten = EstateTenants.list(e).slice().sort((a, b) => _num(b.owed) - _num(a.owed) || _num(b.id) - _num(a.id));
        let left = Math.max(0, Math.round(n));
        let gone = 0;
        for (const h of ten) {
            if (left <= 0) break;
            const k = Math.min(left, Math.max(0, _num(h.n)));
            if (!(k > 0)) continue;
            EstateTenants._go(world, e, live, h, dest, k, hhSize, !moved);
            EstateTenants._note(e, h, k, 'rent', dest, day);
            left -= k;
            gone += k;
        }
        e.ten = EstateTenants.list(e).filter(h => _num(h.n) > 0);
        return gone;
    },
};
