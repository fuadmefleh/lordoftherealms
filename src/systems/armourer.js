// ============================================
// ARMOURER — the armourer's and weaponsmith's trade
// ============================================
// Laid over the arms catalogue (systems/arms.js, data/arms.json) and the generic
// forge (player/crafting.js). Every helm, cuirass, gauntlet, greave and shield is
// already its own piece in its own slot; this is what the TRADE does to them
// (data/armourer.json; the marks live on the worn piece, systems/armsFit.js):
//
//   FITTING    a piece cut to its wearer's measure protects up to a third more
//              and weighs a third less on them; off the peg is middling; one cut
//              for someone else (an heir inherits the harness) is worse than that
//   PADDING    a quilted lining softens blunt blows, and weighs a little
//   RIVETS     the harness's rivets work loose with every blow it takes; below a
//              point the plates gape and protect less; a smith re-rivets (or you,
//              with nails)
//   TEMPER     a blade quenched and drawn right bites deeper and holds its edge
//   BALANCE    a well-balanced blade handles better; a very good one reaches
//   WHETSTONES a stone gives its honings and is used up (it is no longer cracked
//              by chance alone): hone(player)
//   ARMS       the House's heraldic device, painted on shield and surcoat; it
//              earns renown in duels and in towns, and people hail it
//   MASTERS    a town's best hand at Smithing (TradeSkills.master — a real
//              townsperson) does the work for a fee: 70% into THEIR purse
//              (person.purse), the rest the town's; goods from your packs or the
//              town's stock. Orders to a master have a deadline; late work is
//              rebated out of the master's purse
//   STOCK      what a town's arms-seller has on the block follows its smiths
//              and its iron ('iron' in the town's market): no iron, no new blades
//   RETINUE    fit the soldiers' kits (unit.kit.fitted) at a fee into the
//              masters' purses
//
// Real economy: every coin goes to a real purse; goods come out of packs or the
// town's stock; an order's pieces are goods the town's iron paid for. Pure
// domain module: player, world, settlement are parameters; no RNG but Utils.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Grades } from '../core/grades.js';
import { Arms, ARMOUR_SLOTS } from './arms.js';
import { ArmsFit } from './armsFit.js';
import { TradeSkills } from './tradeSkills.js';
import { Ledger } from './ledger.js';
import { Relationships } from './relationships.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Economy } from '../world/economy.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day, 0);
const TYPICAL = { village: 0, town: 3, city: 4, capital: 5 };
const _fmt = (s, v) => String(s == null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (v[k] == null ? m : String(v[k])));

function _hash(s) {
    let h = 2166136261;
    const str = String(s);
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
}
const _frac = (...p) => _hash(p.join('|')) / 4294967296;
const _seed = (world) => { const g = world && world.generationParams; return g && g.seed != null ? g.seed : 'world'; };

export const Armourer = {
    data() { return ArmsFit.cfg(); },
    line(key, vars = {}) { return _fmt((Armourer.data().lines || {})[key] || '', vars); },

    // ──────────── STATE ────────────

    /** player.armourer = { v, arms: device|null, surcoat: device|null, orders: [], seq, stone, hailed } (created / backfilled). */
    state(player) {
        if (!player) return null;
        let st = player.armourer;
        if (!_obj(st)) st = player.armourer = { v: 1, arms: null, surcoat: null, orders: [], seq: 0, stone: 0, hailed: -99 };
        if (!Array.isArray(st.orders)) st.orders = [];
        if (!Number.isFinite(st.seq)) st.seq = 0;
        if (!Number.isFinite(st.stone)) st.stone = 0;
        return st;
    },

    _piece(player, slot) {
        const eq = Arms._eq(player);
        return Arms.equipped(player, slot) ? eq[slot] : null;
    },

    // ──────────── THE MASTER ────────────

    /** The town's master smith → { person, name, level, typical } or null (no smithy). Real townsperson where the town has a roster. */
    master(settlement, world) {
        if (!Arms.hasSmith(settlement)) return null;
        const m = TradeSkills.master(settlement, world, 'smithing');
        if (m) return { person: m.person, name: m.name, level: Math.max(1, m.level), typical: false };
        const lv = TYPICAL[settlement.type] || 3;
        return { person: null, name: `the ${settlement.name || 'town'} smith`, level: lv, typical: true };
    },

    _pay(player, world, settlement, master, fee) {
        const a = Utils.cents(Math.min(fee, Math.max(0, _num(player.gold))));
        if (!(a > 0)) return 0;
        player.gold = Utils.cents(_num(player.gold) - a);
        Ledger.record(player, 'armsKit', -a);
        const F = Armourer.data().fees || {};
        const own = master && master.person ? Utils.cents(a * _num(F.masterShare, 0.7)) : 0;
        if (own > 0) master.person.purse = Utils.cents(_num(master.person.purse) + own);
        if (a - own > 0) Economy.payTown(settlement, Utils.cents(a - own));
        return a;
    },

    // ──────────── GOODS ────────────

    /** What the goods cost here: market price each (else base), and whether the packs or the town's stock hold them. */
    _goods(player, world, settlement, goods) {
        let cost = 0;
        const fromPack = {}, fromTown = {}, short = [];
        for (const [g, n] of Object.entries(goods || {})) {
            const have = Math.floor(_num(player.inventory && player.inventory[g]));
            const use = Math.min(have, n);
            if (use > 0) fromPack[g] = use;
            const need = n - use;
            if (need > 0) {
                if (!SettlementMarket.tracks(g)) {
                    // (a smith's own stores: nails, dyes — bought at their worth, no market stock to run short)
                    cost += need * Arms._worth(world, settlement, g);
                } else if (settlement && SettlementMarket.available(settlement, g) >= need) {
                    fromTown[g] = need;
                    cost += need * Arms._worth(world, settlement, g);
                } else short.push(g);
            }
        }
        return { cost: Math.round(cost), fromPack, fromTown, short };
    },

    _take(player, settlement, plan) {
        for (const [g, n] of Object.entries(plan.fromPack)) Grades.remove(player, g, n, { order: 'worst' });
        for (const [g, n] of Object.entries(plan.fromTown)) SettlementMarket.take(settlement, g, n);
    },

    // ──────────── SERVICES ────────────

    /** The services that can be done on a worn slot: [{ kind, label, fee, hours, goods, ok, why }]. */
    services(player, world, settlement, slot) {
        const p = Arms.equipped(player, slot);
        const out = [];
        if (!p) return out;
        const D = Armourer.data();
        const def = Arms.item(p.id);
        const m = Armourer.master(settlement, world);
        const level = m ? m.level : 0;
        const base = Math.max(1, Arms.basePrice(p.id));
        const armour = ARMOUR_SLOTS.includes(slot) || slot === 'off';
        const blade = slot === 'main' && p.stats.melee;
        const add = (kind, label, goodsKey, extra = {}) => {
            const goods = D[goodsKey] && D[goodsKey].goods ? D[goodsKey].goods : {};
            const plan = Armourer._goods(player, world, settlement, goods);
            const fee = Math.max(_num((D.fees || {}).min, 3), Math.round(base * _num((D.fees || {})[kind], 0.2)));
            let ok = !!m, why = m ? '' : 'There is no smith here.';
            if (ok && plan.short.length) { ok = false; why = `No ${plan.short.join(', ')} to be had.`; }
            if (ok && extra.minLevel && level < extra.minLevel) { ok = false; why = 'The smith here is not skilled enough.'; }
            out.push({ kind, label, fee, goods, goodsCost: plan.cost, total: fee + plan.cost, hours: _num((D.hours || {})[kind], 1), ok, why, master: m ? m.name : null });
        };
        if (armour) { add('fit', 'Cut to your measure', 'fit'); add('lining', 'Quilt a lining', 'lining'); add('rivets', 'Re-rivet', 'rivets'); }
        if (blade && def.edge) { add('temper', 'Temper the blade', 'temper', { minLevel: _num(D.temper && D.temper.minLevel, 3) }); }
        if (blade) add('balance', 'Balance to the hand', 'balance');
        if (Armourer.state(player).arms && (slot === 'off' || slot === 'head')) add('device', 'Paint your arms', 'device');
        return out;
    },

    /**
     * Have a smith do a service on a worn slot, or do it yourself (opts.self, only re-riveting and
     * lining: with the goods in your packs). → { success, text, reason, cost, hours }
     */
    service(player, world, settlement, slot, kind, opts = {}) {
        const p = Arms.equipped(player, slot);
        if (!p) return { success: false, reason: 'Nothing worn there.' };
        const D = Armourer.data();
        const e = Arms._eq(player)[slot];
        const m = Armourer.master(settlement, world);
        const self = !!opts.self;
        if (self && !['rivets', 'lining'].includes(kind)) return { success: false, reason: 'That wants a smith\'s forge and hand.' };
        const svc = Armourer.services(player, world, settlement, slot).find(s => s.kind === kind);
        if (!self && !svc) return { success: false, reason: 'The smith cannot do that for this piece.' };
        if (!self && !svc.ok) return { success: false, reason: svc.why };
        const goods = (D[kind] && D[kind].goods) || {};
        const plan = Armourer._goods(player, world, settlement, goods);
        if (self) {
            if (Object.keys(plan.fromTown).length || plan.short.length) return { success: false, reason: 'You have not the goods in your packs.' };
        } else if (_num(player.gold) < svc.fee + plan.cost) return { success: false, reason: `The smith wants ${Utils.formatGold(svc.fee + plan.cost)} gold.` };
        const level = self ? Math.max(1, Math.round(TradeSkills.craftLevel(player, 'smithing')) + 1) : m.level;
        const who = ArmsFit.keyOf(player);
        const name = Arms.nameOf(p.id).toLowerCase();
        let key;
        if (kind === 'fit') {
            e.fit = Math.max(_num(e.fit, 0), Math.min(_num(D.fit.cap, 100), _num(D.fit.base, 55) + level * _num(D.fit.perLevel, 5)));
            e.fitFor = who;
            key = 'fitted';
        } else if (kind === 'lining') {
            e.lining = Math.min(100, _num(e.lining) + _num(D.lining.perJob, 40));
            if (e.fit == null) e.fit = _num(D.stockFit, 50);
            key = 'lined';
        } else if (kind === 'rivets') {
            e.rivets = 100;
            e.cond = Math.min(100, _num(e.cond, 100) + 10);
            key = 'riveted';
        } else if (kind === 'temper') {
            e.temper = Math.min(_num(D.temper.cap, 100), Math.max(_num(e.temper), _num(D.temper.base, 18) + level * _num(D.temper.perLevel, 6)));
            key = 'tempered';
        } else if (kind === 'balance') {
            e.balance = Math.min(_num(D.balance.cap, 95), Math.max(_num(e.balance), _num(D.balance.base, 50) + level * _num(D.balance.perLevel, 5)));
            key = 'balanced';
        } else if (kind === 'device') {
            const dev = Armourer.state(player).arms;
            if (!dev) return { success: false, reason: 'You have no arms to paint. Design them first.' };
            e.device = { ...dev };
            key = 'painted';
        } else return { success: false, reason: 'No such work.' };
        Armourer._take(player, settlement, plan);
        let cost = 0;
        if (!self) {
            cost = Armourer._pay(player, world, settlement, m, svc.fee);
            if (plan.cost > 0) { player.gold = Utils.cents(_num(player.gold) - plan.cost); Economy.payTown(settlement, plan.cost); Ledger.record(player, 'armsKit', -plan.cost); cost += plan.cost; }
        }
        return {
            success: true, kind, cost, hours: _num((D.hours || {})[kind], 1),
            text: Armourer.line(key, { master: self ? 'You' : m.name, wearer: player.firstName || 'you', item: name, device: (e.device && e.device.label) || '' }),
        };
    },

    /** How the piece sits: { word, fit, lining, rivets, temper, balance } for a panel. */
    describe(player, slot) {
        const p = Arms.equipped(player, slot);
        if (!p) return null;
        const e = Arms._eq(player)[slot] || {};
        const key = ArmsFit.keyOf(player);
        return { id: p.id, word: ArmsFit.fitWord(e, key), fit: ArmsFit.fitFor(e, key), lining: _num(e.lining), rivets: e.rivets == null ? 100 : _num(e.rivets), temper: e.temper == null ? null : _num(e.temper), balance: e.balance == null ? null : _num(e.balance), device: e.device ? e.device.label : null };
    },

    // ──────────── WHETSTONES ────────────

    /**
     * Hone the main-hand blade with a whetstone: each stone gives its honings (D.whetstone.honings)
     * and is then used up; an honing restores the edge. → { success, text|reason, spent }
     */
    hone(player) {
        const p = Arms.equipped(player, 'main');
        if (!p || !Arms.item(p.id).edge) return { success: false, reason: 'You have no edged weapon in hand.' };
        if (p.edge >= 99.5) return { success: false, reason: 'The edge is already keen.' };
        const st = Armourer.state(player);
        const W = Armourer.data().whetstone || { honings: 3, edgeBack: 100 };
        if (st.stone <= 0) {
            if (Math.floor(_num(player.inventory && player.inventory.whetstone)) < 1) return { success: false, reason: 'You have no whetstone.' };
            Grades.remove(player, 'whetstone', 1, { order: 'worst' });
            st.stone = W.honings;
        }
        st.stone -= 1;
        Arms._eq(player).main.edge = W.edgeBack;
        const spent = st.stone <= 0;
        return { success: true, spent, text: `You hone the ${Arms.nameOf(p.id).toLowerCase()} until it shaves.${spent ? ' The stone is worn away.' : ''}`, hours: 0.5 };
    },

    // ──────────── HERALDRY ────────────

    /** Design the House's arms (free: it is a thing of the mind; painting costs). Returns the device. */
    design(player, o = {}) {
        const D = Armourer.data().device;
        const pick = (list, v, i) => (list.includes(v) ? v : list[i % list.length]);
        const field = pick(D.fields, o.field, 0), ord = pick(D.ordinaries, o.ordinary, 0), charge = pick(D.charges, o.charge, 0);
        const st = Armourer.state(player);
        st.arms = { field, ordinary: ord, charge, label: `${ord === 'plain' ? 'a field' : ord} ${field}, ${charge}`.replace(/^a field /, 'a field '), renown: _num(st.arms && st.arms.renown) };
        return st.arms;
    },

    /** Paint the surcoat (linen and dyes; a seamstress's fee into the town purse). */
    paintSurcoat(player, world, settlement) {
        const st = Armourer.state(player);
        if (!st.arms) return { success: false, reason: 'Design your arms first.' };
        const D = Armourer.data().device;
        const plan = Armourer._goods(player, world, settlement, D.surcoatGoods);
        if (plan.short.length) return { success: false, reason: `No ${plan.short.join(', ')} to be had.` };
        const fee = Math.max(3, Math.round(plan.cost * 0.5));
        if (_num(player.gold) < fee + plan.cost) return { success: false, reason: `It costs ${Utils.formatGold(fee + plan.cost)} gold.` };
        Armourer._take(player, settlement, plan);
        const paid = Utils.cents(fee + plan.cost);
        player.gold = Utils.cents(_num(player.gold) - paid);
        Economy.payTown(settlement, paid);
        Ledger.record(player, 'armsKit', -paid);
        st.surcoat = { ...st.arms };
        return { success: true, cost: paid, text: Armourer.line('painted', { device: st.arms.label, item: 'surcoat' }) };
    },

    /** Is the device shown (on the shield worn, or the surcoat)? → where | null */
    shown(player) {
        const st = Armourer.state(player);
        if (!st.arms) return null;
        const off = Arms._eq(player).off;
        if (off && off.device && Arms.equipped(player, 'off')) return 'shield';
        return st.surcoat ? 'surcoat' : null;
    },

    renown(player) { const a = Armourer.state(player).arms; return a ? _num(a.renown) : 0; },

    /** Renown stages: unknown | known | famous. */
    stage(player) {
        const D = Armourer.data().device, r = Armourer.renown(player);
        return r >= D.famousAt ? 'famous' : r >= D.knownAt ? 'known' : 'unknown';
    },

    /** A duel fought under your arms: the winner's device is talked of. */
    noteDuel(player, won) {
        const a = Armourer.state(player).arms;
        if (!a || !Armourer.shown(player)) return 0;
        const D = Armourer.data().device;
        const add = won ? D.renownPerDuelWon : 0.5;
        a.renown = _r2(Math.min(D.renownCap, _num(a.renown) + add));
        return add;
    },

    /** The chance a stranger knows your arms (0..1): what rivals' and NPCs' recognition reads. */
    recogniseChance(player) {
        const D = Armourer.data().device;
        return Armourer.shown(player) ? _clamp(D.recogniseBase + Armourer.renown(player) * D.recognisePerRenown, 0, 0.6) : 0;
    },

    // ──────────── STOCK ────────────

    _iron(cls, def) {
        const S = Armourer.data().stock;
        if (S.heavyClasses.includes(cls)) return S.ironPerPiece.heavy;
        if (S.lightClasses.includes(cls)) return S.ironPerPiece.light;
        return S.ironPerPiece.medium;
    },

    /**
     * What the town's arms-seller has on the block: pieces its smiths could make from its iron
     * (SettlementMarket 'iron_ingot'), as many lines as its master's level allows. No smithy: nothing.
     * → [{ id, name, slot, price, iron, qty }]
     */
    stock(player, world, settlement) {
        const S = Armourer.data().stock;
        const m = Armourer.master(settlement, world);
        if (!m) return [];
        const iron = SettlementMarket.tracks('iron') ? SettlementMarket.available(settlement, 'iron') : 0;
        if (iron < 1) return [];
        const lines = Math.min(S.maxLines, Math.max(1, Math.round(m.level * S.perMasterLevel * 2)));
        const items = Arms.items ? Object.keys(Arms.items()) : [];
        const ranked = items.filter(id => Arms.basePrice(id) > 0)
            .map(id => ({ id, h: _frac('stock', _seed(world), settlement.name, id, Math.floor(_day(world) / 30)) }))
            .sort((a, b) => a.h - b.h);
        const out = [];
        for (const { id } of ranked) {
            const def = Arms.item(id);
            // (a bronze blade wants no iron; the better steel wants a better hand)
            const need = def.material === 'bronze' ? 0 : Armourer._iron(def.class, def);
            if (def.tier >= 1.15 && m.level < 5) continue;
            if (need > iron) continue;
            out.push({ id, name: Arms.nameOf(id), slot: def.slot, iron: need, price: Math.max(1, Math.round(Arms.basePrice(id) * S.markup)), qty: need > 0 ? Math.min(3, Math.floor(iron / need)) : 2 });
            if (out.length >= lines) break;
        }
        return out;
    },

    /** Buy a piece from the block: paid into the town's purse and master's; the iron is used from the town's stock. */
    buyStock(player, world, settlement, id) {
        const line = Armourer.stock(player, world, settlement).find(l => l.id === id);
        if (!line) return { success: false, reason: 'It is not on the block.' };
        if (_num(player.gold) < line.price) return { success: false, reason: `It costs ${Utils.formatGold(line.price)} gold.` };
        if (line.iron > 0 && SettlementMarket.take(settlement, 'iron', line.iron) < line.iron) return { success: false, reason: 'The smiths have run out of iron.' };
        Armourer._pay(player, world, settlement, Armourer.master(settlement, world), line.price);
        player.inventory = player.inventory || {};
        player.inventory[id] = _num(player.inventory[id]) + 1;
        Grades.add(player, id, 1, Grades.COMMON);
        return { success: true, text: `You buy ${line.name} for ${Utils.formatGold(line.price)} gold.`, cost: line.price };
    },

    // ──────────── ORDERS (with a deadline) ────────────

    /** The days a master needs to make a piece (a heavier piece, longer; a better hand, quicker). */
    daysFor(id, level) {
        const O = Armourer.data().orders;
        const def = Arms.item(id);
        return Math.max(1, Math.round(O.baseDays + _num(def && def.weight) * O.daysPerWeight - level * 0.3));
    },

    /** Quote an order for a new piece cut to your measure. → { fee, goods, days, dueDay, level, master } or { reason } */
    quote(player, world, settlement, id) {
        const def = Arms.item(id);
        if (!def) return { reason: 'No such piece.' };
        const m = Armourer.master(settlement, world);
        if (!m) return { reason: 'There is no smith here.' };
        const need = def.material === 'bronze' ? {} : { iron: Armourer._iron(def.class, def) };
        const plan = Armourer._goods(player, world, settlement, need);
        if (plan.short.length) return { reason: `The town has no ${plan.short.join(', ')} for it.` };
        const O = Armourer.data().orders;
        const fee = Math.max(5, Math.round(Arms.basePrice(id) * 0.35));
        const days = Armourer.daysFor(id, m.level);
        return { id, fee, goodsCost: plan.cost, total: fee + plan.cost, days, dueDay: _day(world) + days + O.lateGraceDays * 0, level: m.level, master: m.name, goods: need };
    },

    /** Place the order: paid now; the master (a real person) works it. → { success, order } */
    order(player, world, settlement, id) {
        const q = Armourer.quote(player, world, settlement, id);
        if (q.reason) return { success: false, reason: q.reason };
        if (_num(player.gold) < q.total) return { success: false, reason: `It will cost ${Utils.formatGold(q.total)} gold.` };
        const m = Armourer.master(settlement, world);
        const plan = Armourer._goods(player, world, settlement, q.goods);
        Armourer._take(player, settlement, plan);
        Armourer._pay(player, world, settlement, m, q.fee);
        if (q.goodsCost > 0) { player.gold = Utils.cents(_num(player.gold) - q.goodsCost); Economy.payTown(settlement, q.goodsCost); Ledger.record(player, 'armsKit', -q.goodsCost); }
        const st = Armourer.state(player);
        st.seq += 1;
        const o = {
            id: `ao${st.seq}`, item: id, town: settlement.name || 'the town', q: settlement.q, r: settlement.r, master: m.name,
            masterId: m.person ? m.person.id : null, level: m.level, paid: q.fee + q.goodsCost, placed: _day(world), due: q.dueDay,
            readyDay: q.dueDay, done: false, delivered: false,
        };
        // (a fine hand keeps its word; a rushed town forge runs late now and then)
        if (_frac('late', _seed(world), o.id) < 0.25 - m.level * 0.02) o.readyDay = q.dueDay + 1 + Math.floor(_frac('lateby', o.id) * 5);
        st.orders.push(o);
        return { success: true, order: o, text: `${m.name} will have the ${Arms.nameOf(id).toLowerCase()} ready by day ${o.due}.` };
    },

    /** Collect finished work at the town it was ordered in. A late one is rebated out of the master's purse. */
    collect(player, world, settlement) {
        const st = Armourer.state(player);
        const got = [];
        for (const o of st.orders) {
            if (o.delivered || o.q !== settlement.q || o.r !== settlement.r || _day(world) < o.readyDay) continue;
            const O = Armourer.data().orders;
            const score = _clamp(0.35 + o.level * 0.045 + O.levelGradeBonus * 0, 0.1, 0.95);
            const g = Grades.roll(score, 0.15);
            player.inventory = player.inventory || {};
            player.inventory[o.item] = _num(player.inventory[o.item]) + 1;
            Grades.add(player, o.item, 1, g);
            o.delivered = true;
            let rebate = 0;
            const late = o.readyDay - o.due;
            if (late > 0) {
                const want = Utils.cents(o.paid * Math.min(0.5, 0.05 * late) * O.lateRefund * 2);
                const person = o.masterId != null ? (settlement.folk && settlement.folk.people || []).find(p => p && p.id === o.masterId) : null;
                const draw = person ? Math.min(want, Math.max(0, _num(person.purse))) : Economy.drawTown(settlement, want);
                if (person && draw > 0) person.purse = Utils.cents(_num(person.purse) - draw);
                if (draw > 0) { player.gold = Utils.cents(_num(player.gold) + draw); Ledger.record(player, 'armsKit', draw); rebate = draw; }
            }
            // (a piece ordered to the measure arrives fitted)
            st.fitted = st.fitted || {};
            st.fitted[o.item] = { fit: Math.min(100, 70 + o.level * 3), for: ArmsFit.keyOf(player) };
            got.push({ order: o, grade: g, rebate });
        }
        st.orders = st.orders.filter(o => !o.delivered || _day(world) - o.readyDay < 30);
        return got;
    },

    /** A piece the House had made to its measure is fitted the first time it is worn (Arms picks it up). */
    applyOrdered(player) {
        const st = Armourer.state(player);
        if (!st.fitted) return;
        const eq = Arms._eq(player);
        for (const slot of Object.keys(eq)) {
            const e = eq[slot];
            const f = e && st.fitted[e.id];
            if (f && e.fit == null) { e.fit = f.fit; e.fitFor = f.for; delete st.fitted[e.id]; }
        }
    },

    // ──────────── RETINUE ────────────

    /** Fit the army's kits to their men at a master's hand: a fee a head into the master's purse; bonus in unitFactor. */
    fitRetinue(player, world, settlement) {
        const m = Armourer.master(settlement, world);
        if (!m) return { success: false, reason: 'There is no smith here.' };
        const R = Armourer.data().retinue;
        const units = (player.army || []).filter(u => u && _obj(u.kit) && !u.kit.fitted && !u.mercenary);
        if (!units.length) return { success: false, reason: 'No soldier has a kit wanting a fitting.' };
        const fee = Math.round(units.length * R.fitFee);
        if (_num(player.gold) < fee) return { success: false, reason: `The fitting of ${units.length} kits costs ${Utils.formatGold(fee)} gold.` };
        Armourer._pay(player, world, settlement, m, fee);
        for (const u of units) u.kit.fitted = true;
        return { success: true, units: units.length, cost: fee, text: `${m.name} fits ${units.length} kits to their men for ${Utils.formatGold(fee)} gold.` };
    },

    fittedMult(unit) {
        return ArmsFit.unitMult(unit);
    },

    // ──────────── THE DAY ────────────

    /** Renown creeps with days spent shown in towns; strangers hail the arms. → { notices } */
    processDay(player, world, ctx = {}) {
        const notices = [];
        if (!player) return { notices };
        const st = Armourer.state(player);
        Armourer.applyOrdered(player);
        const D = Armourer.data().device;
        const shown = Armourer.shown(player);
        const s = ctx.settlement || null;
        if (st.arms && shown && s) {
            st.arms.renown = _r2(Math.min(D.renownCap, _num(st.arms.renown) + D.renownPerDay));
            const day = _day(world);
            if (day - st.hailed >= D.hailEvery && _frac('hail', _seed(world), day, s.name) < Armourer.recogniseChance(player)) {
                st.hailed = day;
                notices.push({ icon: '🛡️', title: 'Your Arms Are Known', text: Armourer.line('hailed', { where: shown, device: st.arms.label }), type: 'info' });
                // the relationship hook: someone of the town thinks the better of you
                try {
                    const tile = world && typeof world.getTile === 'function' ? world.getTile(s.q, s.r) : null;
                    const npcs = tile && Relationships.getNPCsAtSettlement ? Relationships.getNPCsAtSettlement(tile, world, player) : [];
                    const npc = (npcs || []).filter(n => n && n.id != null)[_hash(`hail|${day}`) % Math.max(1, (npcs || []).length)];
                    if (npc) {
                        const rel = Relationships.getRelationship(player, npc.id);
                        if (rel) rel.score = _num(rel.score) + D.regardPerHail;
                    }
                } catch (err) { /* a town with no one to hail you */ }
            }
        }
        // orders ready
        for (const o of st.orders) {
            if (!o.done && !o.delivered && _day(world) >= o.readyDay) {
                o.done = true;
                notices.push({ icon: '⚒️', title: 'Your Order Is Ready', text: `${o.master} has finished the ${Arms.nameOf(o.item).toLowerCase()} in ${o.town}.`, type: 'success' });
            }
        }
        return { notices: notices.slice(0, 3) };
    },
};
