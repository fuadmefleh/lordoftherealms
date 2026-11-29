// ============================================
// TOWN OWNERS — who owns a house or a lot in town, and their purses
// ============================================
// Every house and lot in town that is not the player's has a real owner with
// a real purse: a townsperson (systems/townsfolk.js: their own purse), a guild
// (its treasury), a noble house, the church, a merchant house or the burghers
// of the town (their landholder purses, world/estates.js), a rival House
// (its land's purse, topped up from the living House's own), the crown (its
// treasury), a friend (a relationship NPC's purse), or the town itself (its
// common purse). An owner is a small record:
//
//   { kind: 'folk'|'guild'|'noble'|'church'|'house'|'burghers'|'rival'|'crown'|'person'|'town', id, name, ... }
//
// (the shape player/heldProperties.js has always written, so a lot passed
// from an ended House and one bought from the player are owned alike).
//
//   pay / draw / purseOf      coin into and out of an owner's purse
//   candidates / findBuyer    who about a town could buy at a price — the one
//   bestOffer                 with the most coin who can pay and keep a reserve,
//                             or, when no one can pay it all, the best offer
//   successor                 a townsperson owner dead or gone: their heir in
//                             town, else one of their household, else the town
//
// Draws no dice: the richest buyer, ties by the order they are met in.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Names } from '../core/names.js';
import { Economy } from '../world/economy.js';
import { Estates } from '../world/estates.js';
import { CrownBooks } from '../world/crownBooks.js';
import { Townsfolk } from './townsfolk.js';
import { TownFamily } from './townFamily.js';
import { Relationships } from './relationships.js';
import { RivalHouses } from './rivalHouses.js';

const SELL = { enabled: true, levelValue: 0.25, reserve: 1.25, rivalReach: 16 };

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Math.round(v * 100) / 100;

function _settlementAt(world, q, r) {
    const t = world && typeof world.getTile === 'function' && Number.isFinite(q) ? world.getTile(q, r) : null;
    return (t && t.settlement) || null;
}
function _kingdom(world, id) {
    if (!world || id == null) return null;
    const k = typeof world.getKingdom === 'function' ? world.getKingdom(id) : (world.kingdoms || []).find(x => x && String(x.id) === String(id));
    return k && k.isAlive !== false ? k : null;
}
function _coinTown(s) {
    return !!(s && !s.inKind && s.economy && Number.isFinite(s.economy.gold));
}
const ESTATE_KINDS = new Set(['church', 'rival', 'noble', 'house', 'burghers']);

export const TownOwners = {
    /** The buyers' terms (data/afterlife.json estate.sell: reserve, rivalReach). */
    config() {
        const d = DataLoader._gamedata && DataLoader._gamedata.afterlife;
        return { ...SELL, ...(_obj(d && d.estate && d.estate.sell) || {}) };
    },

    // ── Owners ──────────────────────────────────────────

    crown(world, k) {
        return k ? { kind: 'crown', id: String(k.id), kid: k.id, name: `the crown of ${Names.realm(k.name)}` } : null;
    },
    town(s) {
        return s ? { kind: 'town', id: `${s.q},${s.r}`, q: s.q, r: s.r, name: `the town of ${s.name}` } : null;
    },
    church(world, kid) {
        const h = Estates.ensureHolder(world, `church:${kid != null ? kid : 'free'}`);
        return h ? { kind: 'church', id: h.id, kid: h.kid, name: h.name } : null;
    },
    noble(h) {
        return h ? { kind: 'noble', id: h.id, kid: h.kid, name: h.name } : null;
    },
    /** A landholder of world/estates.js as an owner (a noble, the church, a merchant house, the burghers). */
    estate(h) {
        if (!h) return null;
        const kind = h.kind === 'town' ? 'burghers' : h.kind;
        return ESTATE_KINDS.has(kind) ? { kind, id: h.id, kid: h.kid, name: h.name } : null;
    },
    guild(s, g) {
        return s && g ? { kind: 'guild', id: `${s.q},${s.r}:${g.id}`, q: s.q, r: s.r, gid: g.id, name: g.name || 'the guild' } : null;
    },
    /** A townsperson; `ids` their household's people (the house stays with them when the head dies). */
    folk(s, p, ids = null) {
        if (!s || !p) return null;
        const h = { kind: 'folk', id: `${s.q},${s.r}:${p.id}`, q: s.q, r: s.r, folkId: p.id, name: `${p.first || 'a townsman'}${p.last ? ` ${p.last}` : ''}` };
        if (Array.isArray(ids) && ids.length) h.ids = ids.slice();
        return h;
    },
    person(npc) {
        return npc ? { kind: 'person', id: String(npc.id), npcId: npc.id, name: `${npc.firstName || npc.name || 'a friend'}${npc.lastName ? ` ${npc.lastName}` : ''}` } : null;
    },
    /** A rival House holds under its landholder record (world.estates), which outlives the House. */
    rival(world, rv) {
        if (!rv || !RivalHouses._landOn(world)) return null;
        const e = RivalHouses._holder(world, rv);
        return e ? { kind: 'rival', id: RivalHouses.holderId(rv), kid: rv.kingdomId, name: rv.name } : null;
    },

    /** The id a lot's book writes for its owner. */
    key(h) {
        return h ? `${h.kind === 'folk' ? 'townsman' : h.kind}:${h.id}` : null;
    },

    /** Is this owner the town `s` itself? */
    isTown(h, s) {
        return !!(h && s && h.kind === 'town' && h.q === s.q && h.r === s.r);
    },

    // ── Purses ──────────────────────────────────────────

    /** The living rival House behind a 'rival' owner (on the player's House), or null. */
    _liveRival(player, h) {
        if (!player || !h || h.kind !== 'rival') return null;
        return RivalHouses.rivals(player).find(r => r && RivalHouses.holderId(r) === h.id) || null;
    },

    /** What a living rival House can spare from its own purse (above its reserve). */
    _rivalSpare(rv) {
        return rv ? Math.max(0, _num(rv.gold) - _num(RivalHouses.config().invest.reserve, 400)) : 0;
    },

    /** The owner's purse: { obj, key } (obj[key] is its coin), or null when it holds none any more. */
    _purse(world, h) {
        if (!h || !world) return null;
        switch (h.kind) {
            case 'crown': { const k = _kingdom(world, h.kid); return k ? { obj: k, key: 'treasury', k } : null; }
            case 'town': { const s = _settlementAt(world, h.q, h.r); return _coinTown(s) && _num(s.population, 1) > 0 ? { obj: s.economy, key: 'gold', s } : null; }
            case 'church':
            case 'rival':
            case 'noble':
            case 'house':
            case 'burghers': {
                const st = _obj(world.estates);
                const e = st && _obj(st.holders) ? st.holders[h.id] : null;
                if (!e) return null;
                if (typeof e.purse !== 'number') e.purse = 0;
                return { obj: e, key: 'purse' };
            }
            case 'guild': { const s = _settlementAt(world, h.q, h.r); const g = s && _obj(s.guilds) ? s.guilds[h.gid] : null; return g ? { obj: g, key: 'treasury' } : null; }
            case 'folk': {
                const s = _settlementAt(world, h.q, h.r);
                const p = s && s.folk ? Townsfolk.get(s.folk, h.folkId) : null;
                if (!p || p.died != null || p.away) return null;
                if (typeof p.purse !== 'number') p.purse = 0;
                return { obj: p, key: 'purse' };
            }
            case 'person': {
                const n = Relationships.getNPC(h.npcId);
                if (!n || n.isAlive === false) return null;
                if (typeof n.purse !== 'number') n.purse = 0;
                return { obj: n, key: 'purse' };
            }
            default: return null;
        }
    },

    /** Is the owner still there to hold anything? */
    alive(world, h) {
        return !!TownOwners._purse(world, h);
    },

    /** Coin the owner has (0 for an owner gone). */
    purseOf(world, h, player = null) {
        const p = TownOwners._purse(world, h);
        if (!p) return 0;
        // (a living rival House's spare purse counts with its land's)
        return Math.max(0, _num(p.obj[p.key])) + TownOwners._rivalSpare(TownOwners._liveRival(player, h));
    },

    /** Put coin into the owner's purse (a crown books it on `line`). → paid (0: the owner is gone) */
    pay(world, h, amount, line = 'demesne') {
        const a = Utils.cents(Math.max(0, _num(amount)));
        const p = TownOwners._purse(world, h);
        if (!p || !(a > 0)) return 0;
        p.obj[p.key] = _r2(_num(p.obj[p.key]) + a);
        if (p.k) CrownBooks.note(p.k, line, a);
        return a;
    },

    /** Take coin out of the owner's purse, as far as it holds it (a living rival House first tops its land's purse up from its own). → taken */
    draw(world, h, amount, line = 'works', player = null) {
        const p = TownOwners._purse(world, h);
        if (!p) return 0;
        const rv = TownOwners._liveRival(player, h);
        const short = Math.max(0, _num(amount) - Math.max(0, _num(p.obj[p.key])));
        if (rv && short > 0) {
            const t = Utils.cents(Math.min(short, TownOwners._rivalSpare(rv)));
            if (t > 0) { rv.gold = _r2(_num(rv.gold) - t); p.obj[p.key] = _r2(_num(p.obj[p.key]) + t); }
        }
        const a = Utils.centsDown(Math.min(Math.max(0, _num(amount)), Math.max(0, _num(p.obj[p.key]))));
        if (!(a > 0)) return 0;
        p.obj[p.key] = _r2(_num(p.obj[p.key]) - a);
        if (p.k) CrownBooks.note(p.k, line, a);
        return a;
    },

    // ── Buyers ──────────────────────────────────────────

    /**
     * Everyone about town `s` with coin to buy with: [{ h, coin }] — its grown
     * townsfolk (their own purses), its guilds, the nobles and the church of its
     * realm; with opts.houses the merchant houses holding land about it and its
     * burghers; with opts.player the rival Houses of its realm or seated near it.
     * opts.exclude: an owner key left out (the seller).
     */
    candidates(world, s, opts = {}) {
        const C = TownOwners.config();
        const out = [];
        if (!C.enabled || !s) return out;
        const add = (h, coin) => { if (h && coin > 0 && (!opts.exclude || TownOwners.key(h) !== opts.exclude)) out.push({ h, coin }); };
        for (const p of (s.folk && Array.isArray(s.folk.people) ? s.folk.people : [])) {
            if (!p || p.died != null || p.away || p.role === 'child' || !(typeof p.purse === 'number')) continue;
            if (opts.day != null && Townsfolk.age(p, opts.day) < 16) continue;
            add(TownOwners.folk(s, p), p.purse);
        }
        for (const g of Object.values(_obj(s.guilds) || {})) if (g) add(TownOwners.guild(s, g), _num(g.treasury));
        const est = _obj(world && world.estates);
        const holders = (est && _obj(est.holders)) || {};
        // (the merchant houses with land about this town)
        let houses = null;
        if (opts.houses && est && _obj(est.estates)) {
            houses = new Set();
            const at = `${s.q},${s.r}`;
            for (const e of Object.values(est.estates)) if (e && e.town === at && Estates.kindOf(e.holder) === 'house') houses.add(e.holder);
        }
        for (const h of Object.values(holders)) {
            if (!h || h.purse == null) continue;
            if (h.kind === 'noble' || h.kind === 'church') {
                if (s.kingdom == null || String(h.kid) !== String(s.kingdom)) continue;
                add(TownOwners.estate(h), _num(h.purse));
            } else if (opts.houses && h.kind === 'house' && houses && houses.has(h.id)) {
                add(TownOwners.estate(h), _num(h.purse));
            } else if (opts.houses && h.kind === 'town' && h.id === `town:${s.q}:${s.r}`) {
                add(TownOwners.estate(h), _num(h.purse));
            }
        }
        // The rival Houses of its realm, or seated near it, with their real purses (and their land's)
        if (opts.player && RivalHouses._landOn(world)) {
            const w = (world && world.width) || 0;
            for (const rv of RivalHouses.rivals(opts.player)) {
                if (!rv) continue;
                const near = rv.seat && Number.isFinite(rv.seat.q) && Hex.wrappingDistance(rv.seat.q, rv.seat.r, s.q, s.r, w) <= _num(C.rivalReach, 16);
                if (!near && (s.kingdom == null || String(rv.kingdomId) !== String(s.kingdom))) continue;
                const land = Estates.holder(world, RivalHouses.holderId(rv));
                const coin = TownOwners._rivalSpare(rv) + Math.max(0, _num(land && land.purse));
                if (coin > 0) add(TownOwners.rival(world, rv), coin);
            }
        }
        return out;
    },

    /** The one with the most coin who can pay `price` and keep reserve × it. → owner or null */
    findBuyer(world, s, price, opts = {}) {
        if (!(price > 0)) return null;
        const need = price * Math.max(1, _num(opts.reserve, _num(TownOwners.config().reserve, 1.25)));
        let best = null, bestCoin = 0;
        for (const c of TownOwners.candidates(world, s, opts)) if (c.coin >= need && c.coin > bestCoin) { best = c.h; bestCoin = c.coin; }
        return best;
    },

    /** No one can pay it all: the best anyone would offer (their coin over the reserve). → { h, coin, offer } or null */
    bestOffer(world, s, opts = {}) {
        const reserve = Math.max(1, _num(opts.reserve, _num(TownOwners.config().reserve, 1.25)));
        let best = null;
        for (const c of TownOwners.candidates(world, s, opts)) if (!best || c.coin > best.coin) best = c;
        return best ? { h: best.h, coin: best.coin, offer: Math.floor(best.coin / reserve) } : null;
    },

    // ── Owners who die ──────────────────────────────────

    /**
     * Who owns it now, the owner `h` gone: a townsperson's heir in town
     * (systems/townFamily.js heirOf), else the eldest grown one left of their
     * household, else the town. Other owners gone: the town. → owner (h itself while it lives)
     */
    successor(world, s, h) {
        if (!h || TownOwners.alive(world, h)) return h;
        if (h.kind === 'folk' && s && s.folk) {
            const folk = s.folk;
            const day = _num(world && world.day, 0);
            const dead = Townsfolk.get(folk, h.folkId);
            let heir = dead ? TownFamily.heirOf(folk, dead, day) : null;
            if (heir && (!Townsfolk.isHere(heir) || heir.role === 'child')) heir = null;
            if (!heir) {
                heir = (h.ids || []).map(id => Townsfolk.get(folk, id)).filter(p => Townsfolk.isHere(p) && Townsfolk.age(p, day) >= 14)
                    .sort((a, b) => Townsfolk.age(b, day) - Townsfolk.age(a, day) || a.id - b.id)[0] || null;
            }
            if (heir) {
                Townsfolk.purse(folk, heir, world);
                return TownOwners.folk(s, heir, (h.ids || []).filter(id => Townsfolk.isHere(Townsfolk.get(folk, id))));
            }
        }
        return s && Economy.townPurse(s) != null ? TownOwners.town(s) : null;
    },
};
