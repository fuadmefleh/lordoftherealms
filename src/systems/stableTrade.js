// ============================================
// STABLE TRADE — the player's horse dealer's yard
// ============================================
// A Stable (a property of type `stable`, data/playerEconomy.json) is a horse
// dealer's yard in a town. It is a livestock place (data/livestock.json
// places.properties.stable: twelve horses): the player buys horses at the
// livestock market or breeds their own and keeps them there, fed and
// stabled like any herd (systems/livestock.js).
//
// Each day customers come (data/stables.json): the town's own people who can
// pay for a horse, a few a day by the size of the place, more at a low asking
// price and fewer at a high one. A buyer pays the asking price (the market's
// price for a horse here × the level's ask, less for a foal, an old or a
// sick horse as the market pays) out of their own purse into the player's
// and takes the horse home: the dearest the purse reaches, so a rich man is
// sold the best. When no townsperson can pay, a passing traveller may buy,
// out of the town's purse as a tavern's drinkers do — never from an empty one.
// The dealer's name grows with sales and lifts the footfall.
//
// State on the property: property.stable { level, rep, sold, takings, last }.
// Daily `runProperty(world, player, tile, property, upkeep, mult)` is called
// from PlayerEconomy.produceGoods (player/playerEconomy/property.js) like the
// tavern and the inns. Draws Utils.random for who comes. No globals.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Livestock } from './livestock.js';
import { Townsfolk } from './townsfolk.js';
import { Ledger } from './ledger.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Math.round(v * 100) / 100;

export const StableTrade = {
    config() {
        return (DataLoader.get && DataLoader.get('stables')) || {};
    },

    isKind(type) {
        return type === 'stable';
    },

    /** The property's own record (made on first use). */
    state(property) {
        if (!_obj(property.stable)) property.stable = { level: 'fair', rep: 0, sold: 0, takings: 0, last: null };
        const st = property.stable;
        if (!StableTrade.levels()[st.level]) st.level = 'fair';
        st.rep = _num(st.rep);
        st.sold = _num(st.sold);
        st.takings = _num(st.takings);
        return st;
    },

    levels() {
        return _obj(StableTrade.config().levels) || { fair: { name: 'Fair', ask: 1.08, demand: 1 } };
    },

    /** Set the asking level: 'low' | 'fair' | 'high'. */
    setLevel(property, level) {
        if (!StableTrade.levels()[level]) return false;
        StableTrade.state(property).level = level;
        return true;
    },

    /** The herd the stable on the hex `at` ({ q, r }) keeps (made when `make`). */
    herd(player, at, make = false) {
        const place = { kind: 'property', q: at.q, r: at.r, type: 'stable' };
        const key = Livestock.placeKey(place);
        return Livestock.herd(player, key, make ? place : null);
    },

    /** The horses on hand: [{ head, price }] dearest first, priced at this town's asking level. */
    stock(world, player, tile, property) {
        const herd = StableTrade.herd(player, tile);
        const s = tile && tile.settlement;
        if (!herd || !s) return [];
        return herd.animals.filter(a => a.sp === 'horse').map(a => ({ head: a, price: StableTrade.askingPrice(world, s, tile, property, a) }))
            .sort((a, b) => b.price - a.price || String(a.head.id).localeCompare(String(b.head.id)));
    },

    /** What one horse is asked here: the market's price at a steady stock × the level's ask, less for a foal, an old or a sick horse. */
    askingPrice(world, s, tile, property, a) {
        const M = (Livestock.config().market) || {};
        const sp = Livestock.species('horse');
        const lvl = StableTrade.levels()[StableTrade.state(property).level];
        let p = Livestock.unitPrice(world, s, 'horse', 4, 4, tile) * _num(lvl.ask, 1);
        if (a) {
            if (Livestock.isYoung(a, sp)) p *= _num(M.young, 0.5);
            else if (Livestock.isOld(a, sp)) p *= _num(M.old, 0.6);
            if (a.sick) p *= _num(M.sick, 0.3);
            if (a.worth > 0) p *= a.worth; // (blood and schooling: systems/horses.js)
        }
        return Math.max(1, Math.round(p));
    },

    /** A day's expected customers (before the dice): the place's size, the level, the name, the hands and the dealer's skill. */
    footfall(tile, property, mult = 1, commerce = 0) {
        const C = StableTrade.config();
        const s = tile && tile.settlement;
        const st = StableTrade.state(property);
        const lvl = StableTrade.levels()[st.level];
        const base = _num((C.perDay || {})[s ? s.type || 'village' : 'village'], 0.35);
        const name = 1 + Math.min(_num(C.repMax, 20), st.rep) * _num(C.repShare, 0.015);
        return base * _num(lvl.demand, 1) * name * (1 + commerce * _num(C.skill, 0.04)) * Math.max(0, mult);
    },

    /** The town's people who might buy: adults with a purse, a sample of `pickBuyers`, richest first. */
    _buyers(world, s, rnd) {
        const folk = s && s.folk;
        if (!folk || !Array.isArray(folk.people)) return [];
        const C = StableTrade.config();
        const day = _num(world && world.day);
        const pool = Townsfolk.residents(folk).filter(p => p && p.role !== 'child' && Townsfolk.age(p, day) >= 16 && _num(p.purse) > 0);
        const out = [];
        const n = Math.min(pool.length, Math.max(1, Math.round(_num(C.pickBuyers, 8))));
        const taken = new Set();
        for (let i = 0; i < n; i++) {
            const k = Math.floor(rnd() * pool.length) % pool.length;
            if (taken.has(k)) continue;
            taken.add(k);
            out.push(pool[k]);
        }
        return out.sort((a, b) => _num(b.purse) - _num(a.purse) || a.id - b.id);
    },

    /**
     * One day at the stable: customers come and buy what they can pay for.
     * → { sold, takings, notices, upkeepPaid } (upkeep is paid by the caller)
     */
    runProperty(world, player, tile, property, upkeep = 0, mult = 1) {
        const st = StableTrade.state(property);
        const out = { sold: 0, takings: 0, notices: [], upkeepPaid: upkeep };
        property.todayIncome = 0;
        const s = tile && tile.settlement;
        const herd = StableTrade.herd(player, tile);
        if (!s || !herd) return out;
        // (the day's callers: the expected number, the fraction carried to the next day)
        const want = StableTrade.footfall(tile, property, mult, _num(player.skills && player.skills.commerce)) + _num(st.carry);
        const callers = Math.floor(want);
        st.carry = _r2(want - callers);
        const rnd = () => Utils.random();
        for (let i = 0; i < callers; i++) {
            const stock = StableTrade.stock(world, player, tile, property);
            if (!stock.length) break;
            const buyers = StableTrade._buyers(world, s, rnd);
            let done = null;
            for (const b of buyers) {
                const reach = _num(b.purse) * 0.9;
                // (the dearest horse their purse reaches)
                const pick = stock.find(x => x.price <= reach);
                if (!pick) continue;
                b.purse = _r2(Math.max(0, _num(b.purse) - pick.price));
                b.horses = _num(b.horses) + 1;
                done = { pick, who: `${b.first || 'Someone'} ${b.last || ''}`.trim(), traveller: false };
                break;
            }
            if (!done) {
                // (a traveller passing through, paid for out of the town's purse: not from an empty one)
                const e = s.economy && _obj(s.economy) ? s.economy : null;
                const cheapest = stock[stock.length - 1];
                if (e && _num(e.gold) >= cheapest.price * 3 && rnd() < 0.5) {
                    e.gold = _r2(Math.max(0, _num(e.gold) - cheapest.price));
                    done = { pick: cheapest, who: 'a traveller', traveller: true };
                }
            }
            if (!done) continue;
            herd.animals = herd.animals.filter(a => a !== done.pick.head);
            player.gold = _num(player.gold) + done.pick.price;
            Ledger.record(player, 'livestock', done.pick.price);
            out.sold++;
            out.takings += done.pick.price;
            st.sold++;
            st.rep = Math.min(_num(StableTrade.config().repMax, 20), st.rep + _num(StableTrade.config().rep, 0.5));
            const sp = Livestock.species('horse');
            const what = done.pick.head.sex === 'm' ? (Livestock.isYoung(done.pick.head, sp) ? 'a colt' : 'a stallion') : (Livestock.isYoung(done.pick.head, sp) ? 'a filly' : 'a mare');
            st.last = { day: _num(world && world.day), who: done.who, what, price: done.pick.price };
            out.notices.push({ icon: '🐴', title: 'A Horse Sold', text: `${done.who} bought ${what} at your stable in ${s.name} for ${Utils.formatGold(done.pick.price)}g.`, type: 'success' });
        }
        st.takings = _r2(st.takings + out.takings);
        property.todayIncome = out.takings;
        property.storage = (property.storage || 0) + out.takings;
        return out;
    },

    /** A tally of the horses on hand: { total, foals, mares, stallions, value }. */
    summary(world, player, tile, property) {
        const stock = StableTrade.stock(world, player, tile, property);
        const sp = Livestock.species('horse');
        const out = { total: stock.length, foals: 0, mares: 0, stallions: 0, value: 0 };
        for (const { head, price } of stock) {
            out.value += price;
            if (Livestock.isYoung(head, sp)) out.foals++;
            else if (head.sex === 'm') out.stallions++;
            else out.mares++;
        }
        return out;
    },
};
