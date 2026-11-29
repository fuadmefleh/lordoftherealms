// ============================================
// BUILD CARTS — building goods carted from a store-room to where you build
// ============================================
// The player's goods in a store-room (systems/merchantPrince.js warehouses)
// may be sent to another of their store-rooms, or to a build yard on any hex
// (systems/buildStores.js player.buildYards): a site out in the country, a
// town where they rent no store-room, the hex a property is going up on.
// What lies there is drawn on by whatever they build on that hex (properties,
// tech buildings, roads and works, buildings to let, repairs).
//
// Nothing teleports: hired carters take them as a distribution plan's goods
// go (player/distribution.js): days by the way by land (roads quicker),
// carriage by weight and distance paid to the carters' town (the store-room's),
// an export ban keeps them home, the realm entered takes its tolls, and the
// road's robbers may take a load (to an outlaw lair's hoard). A store-room
// too full to take a load lays the rest down in a build yard beside it.
//
// State: player.buildCarts { transit: [...], nextId } (saved with the
// player). Daily processDay(world, player) after Distribution.processDay
// (player/actions/index.js). Draws Utils.random only for a load's robbery,
// when one is sent.

import { Utils } from '../core/utils.js';
import { MerchantPrince } from '../systems/merchantPrince.js';
import { BuildStores } from '../systems/buildStores.js';
import { TradePolicy } from '../systems/tradePolicy.js';
import { Distribution } from './distribution.js';
import { PlayerEconomy } from './playerEconomy.js';
import { PlayerCoin } from './playerCoin.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _day = (world) => _num(world && world.day);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

export const BuildCarts = {
    state(player) {
        if (!player) return { transit: [], nextId: 1 };
        let st = player.buildCarts;
        if (!_obj(st)) st = player.buildCarts = { transit: [], nextId: 1 };
        if (!Array.isArray(st.transit)) st.transit = [];
        if (!(st.nextId > 0)) st.nextId = 1;
        return st;
    },

    _tile(world, q, r) {
        return world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
    },

    /** A place's name: its town, else 'the hex at q,r' (with a property of yours there, its name). */
    placeName(world, player, q, r) {
        const t = BuildCarts._tile(world, q, r);
        if (t && t.settlement) return t.settlement.name;
        const p = t ? PlayerEconomy.getPropertiesAt(t)[0] : null;
        return p ? `your ${String(p.name || 'site').toLowerCase()} (${q},${r})` : `the hex at ${q},${r}`;
    },

    /**
     * Where a store-room's goods may be carted: the hex you stand on, your other
     * store-rooms, your build yards and the hexes of your properties.
     * → [{ kind: 'warehouse'|'yard', id?, q, r, name, here? }]
     */
    destinations(player, world, fromId = null) {
        const out = [];
        const seen = new Set();
        const add = (d) => {
            const k = d.kind === 'warehouse' ? `w${d.id}` : `y${d.q},${d.r}`;
            if (seen.has(k)) return;
            seen.add(k);
            out.push(d);
        };
        const ws = player && player.merchantPrince && Array.isArray(player.merchantPrince.warehouses) ? player.merchantPrince.warehouses : [];
        const storeAt = (q, r) => ws.find(w => w.q === q && w.r === r) || null;
        if (player && Number.isFinite(player.q)) {
            const w = storeAt(player.q, player.r);
            if (w) { if (w.id !== fromId) add({ kind: 'warehouse', id: w.id, q: w.q, r: w.r, name: `your store-room in ${w.town} (here)`, here: true }); }
            else add({ kind: 'yard', q: player.q, r: player.r, name: `a build yard here (${BuildCarts.placeName(world, player, player.q, player.r)})`, here: true });
        }
        for (const w of ws) if (w.id !== fromId) add({ kind: 'warehouse', id: w.id, q: w.q, r: w.r, name: `your store-room in ${w.town}` });
        for (const y of BuildStores.yards(player)) add({ kind: 'yard', q: y.q, r: y.r, name: `your build yard at ${BuildCarts.placeName(world, player, y.q, y.r)}` });
        for (const p of (player && player.properties) || []) {
            if (!Number.isFinite(p.q) || storeAt(p.q, p.r)) continue;
            add({ kind: 'yard', q: p.q, r: p.r, name: `a build yard at ${BuildCarts.placeName(world, player, p.q, p.r)}` });
        }
        return out;
    },

    /** The terms of carting `qty` of `good` from store-room `fromId` to `to`: { ok, days, fee, rob, why }. */
    quote(player, world, fromId, to, good, qty) {
        const w = player && player.merchantPrince ? MerchantPrince.warehouse(player, fromId) : null;
        if (!w) return { ok: false, days: null, fee: 0, rob: 0, why: 'You no longer rent that store-room.' };
        if (!to || !Number.isFinite(to.q)) return { ok: false, days: null, fee: 0, rob: 0, why: 'No such place.' };
        if (to.kind === 'warehouse' && to.id === w.id) return { ok: false, days: null, fee: 0, rob: 0, why: 'It is already there.' };
        const n = Math.max(0, Math.floor(_num(qty)));
        if (!(n > 0)) return { ok: false, days: null, fee: 0, rob: 0, why: 'Nothing to send.' };
        const have = Math.floor(_num(w.goods[good]) + 1e-9);
        if (have < n) return { ok: false, days: null, fee: 0, rob: 0, why: `The store-room holds ${have} ${Distribution.goodName(good).toLowerCase()}.` };
        const rt = Distribution.route(world, w, to);
        if (!rt.ok) return { ok: false, days: null, fee: 0, rob: 0, why: rt.why };
        const fee = rt.hexes > 0 ? Distribution.carriage(good, n, rt) : 0;
        const rob = rt.hexes > 0 ? Distribution.robChance(world, player, w, to) : 0;
        const src = BuildCarts._tile(world, w.q, w.r);
        const dst = BuildCarts._tile(world, to.q, to.r);
        const banned = TradePolicy.exportBlock(player, world, (src && src.settlement) || src, (dst && dst.settlement) || dst, good);
        if (banned) return { ok: false, days: rt.days, fee, rob, why: banned };
        return { ok: true, days: rt.days, fee, rob, hexes: rt.hexes, why: null };
    },

    /** Send them. → { success, reason?, text, consignment } */
    send(player, world, fromId, to, good, qty) {
        const q = BuildCarts.quote(player, world, fromId, to, good, qty);
        if (!q.ok) return { success: false, reason: q.why };
        if (_num(player.gold) < q.fee) return { success: false, reason: `The carters ask ${Utils.formatGold(q.fee)}g; you have ${Utils.formatGold(_num(player.gold))}g.` };
        const w = MerchantPrince.warehouse(player, fromId);
        const n = Math.floor(_num(qty));
        const st = BuildCarts.state(player);
        const day = _day(world);
        const src = BuildCarts._tile(world, w.q, w.r);
        // (the carters are the store-room's town's: their pay goes there)
        Distribution._payCarters(world, player, (src && src.settlement) || PlayerCoin.nearestTown(world, null, w), src || w, q.fee);
        w.goods[good] = _num(w.goods[good]) - n;
        if (w.goods[good] <= 1e-9) delete w.goods[good];
        const lots = {};
        TradePolicy.book(lots, (src && src.settlement) || src || w, good, n);
        const toName = to.kind === 'warehouse' ? `your store-room in ${(MerchantPrince.warehouse(player, to.id) || {}).town || BuildCarts.placeName(world, player, to.q, to.r)}` : `your build yard at ${BuildCarts.placeName(world, player, to.q, to.r)}`;
        const c = {
            id: `B${st.nextId++}`, good, qty: n, cost: q.fee,
            from: { q: w.q, r: w.r, name: w.town, id: w.id },
            to: { kind: to.kind === 'warehouse' ? 'warehouse' : 'yard', id: to.kind === 'warehouse' ? to.id : null, q: to.q, r: to.r, name: toName },
            departDay: day, arriveDay: day + Math.max(0, _num(q.days)), lots,
            robbed: q.rob > 0 && Utils.random() < q.rob, done: false,
        };
        if (!(q.hexes > 0)) {
            // (on the same hex: laid down at once)
            const out = { notices: [] };
            BuildCarts._arrive(world, player, c, out);
            return { success: true, consignment: c, text: `${n} ${Distribution.goodName(good).toLowerCase()} laid down in ${toName}.` };
        }
        st.transit.push(c);
        return {
            success: true, consignment: c,
            text: `Carters set out from ${w.town} with ${n} ${Distribution.goodName(good).toLowerCase()} for ${toName}: ${q.days} day${q.days === 1 ? '' : 's'} on the road, ${Utils.formatGold(q.fee)}g carriage.`,
        };
    },

    /** Loads on the road: [{ id, good, qty, from, to, arriveDay }] */
    inTransit(player) {
        return player && player.buildCarts && Array.isArray(player.buildCarts.transit) ? player.buildCarts.transit.filter(c => !c.done) : [];
    },

    /** Daily: loads due arrive (or were robbed on the way). → { notices } */
    processDay(world, player) {
        const out = { notices: [] };
        if (!world || !player || !player.buildCarts) return out;
        const st = BuildCarts.state(player);
        const day = _day(world);
        for (const c of st.transit) {
            if (c.done || day < c.arriveDay) continue;
            if (c.robbed) {
                // (the road's robbers: to an outlaw lair's hoard or the nearest town's fences — Distribution._robbed)
                Distribution._robbed(world, player, Distribution.state(player), c, c.from, c.to, out);
                c.done = true;
                continue;
            }
            Distribution._tolls(world, player, Distribution.state(player), c, c.from, c.to);
            BuildCarts._arrive(world, player, c, out);
        }
        st.transit = st.transit.filter(c => !c.done);
        return out;
    },

    /** Into the store-room (as it has room; the rest in a build yard beside it), or the yard. */
    _arrive(world, player, c, out) {
        const day = _day(world);
        let n = c.qty;
        let into = 0;
        if (c.to.kind === 'warehouse') {
            const w = MerchantPrince.warehouse(player, c.to.id);
            if (w) {
                into = Math.min(n, MerchantPrince.room(w));
                if (into > 0) w.goods[c.good] = Math.round((_num(w.goods[c.good]) + into) * 100) / 100;
                n -= into;
            }
        }
        if (n > 0) BuildStores.putInYard(player, c.to, c.good, n, day);
        const gname = Distribution.goodName(c.good).toLowerCase();
        const rest = into > 0 && n > 0 ? ` (${into} into the store-room, ${n} laid down in a yard beside it: it was full)` : c.to.kind === 'warehouse' && n > 0 ? ' (the store-room was gone or full: laid down in a yard there)' : '';
        if (c.arriveDay > c.departDay) {
            out.notices.push({ icon: '🚚', title: 'Building Goods Arrive', text: `${c.qty} ${gname} from ${c.from.name} reached ${c.to.name}${rest}.`, type: 'info' });
        }
        c.qty = 0;
        c.done = true;
    },
};
