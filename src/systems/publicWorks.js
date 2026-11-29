// ============================================
// PUBLIC WORKS — roads, bridges, canals and harbours; tolls
// ============================================
// The works that change the roads of world/transport.js:
//
//   repair            restore a segment to good repair
//   upgrade_road      a track made a road
//   upgrade_highway   a road paved as a highway (may be tolled)
//   bridge            a stone bridge over a ford or a washed-out crossing (may be tolled)
//   canal             a canal between two towns of one region (may be tolled)
//   harbour           harbour works at a port: its sea links haul cheaper
//
// Who builds: the NPC crowns on their weekly turn (staggered by realm),
// weighing their treasury, debt, people's welfare, war and temper (data/
// transport.json realms); the player as an investor (their own gold; they
// collect the tolls, less the crown's share abroad) or as a ruler (the
// realm's treasury; the tolls go to it).
//
// A work is built with real goods and real hands: every day it buys stone,
// timber and iron from its site town's market (and the town at the road's
// other end) at the going price — at most drawShare of a stock a day, so a
// short market slows the work while its price climbs — and hires land hands
// in the site town (systems/labour.js reads Transport.handsAt), paid the
// town's land wage. Materials short of the labour stall it; winter halves
// the pace; waiting on materials, only a skeleton crew is paid (idleWage).
// The player's budget is put up front and held by the work's paymaster: it
// is drawn down day by day at the work's pace (the day's wages, the day's
// materials), never past what the work still needs — Add funds takes at most
// what is left to do, with the reserve — and what is left is refunded on
// completion or abandonment. Each work keeps its books (w.book: funded,
// refunded, wages, goods and towns paid, its last fortnight day by day) and
// PublicWorks.outlook gives its burn rate and how long its budget lasts.
//
// Tolls: NPC trade over a tolled work pays its rate on the value carried
// (afterFlows, taken out of the two towns' trade income — a transfer, never
// new money); merchant caravans pay at the gate (caravanToll); the player
// pays a fee crossing a gate they don't own (playerCrossing), and a fare on
// a ferry. The player's tolls are booked in the Ledger ('roadTolls').
//
// Deterministic; no RNG. State on world.transport (world/transport.js).

import { Hex } from '../core/hex.js';
import { DataLoader } from '../core/dataLoader.js';
import { Transport } from '../world/transport.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { TownLabour } from '../world/townLabour.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { KingdomBonuses } from '../world/kingdomState.js';
import { EconomyIndex } from '../world/economyIndex.js';
import { Seasons } from '../world/seasons.js';
import { Ledger } from './ledger.js';
import { CrownBooks } from '../world/crownBooks.js';
import { Names } from '../core/names.js';
import { Utils } from '../core/utils.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';

// Coin (2026-11): a player's work's budget (w.budget) is held by its
// paymaster, counted coin (systems/coinCensus.js, in the site's realm): coin
// goes into it from the player's purse and out of it into real purses
// (materials to the market town, wages to the site town, what is returned to
// the player), unbooked. A work forgotten with budget still in it (its site
// gone and nobody to return it to) books that coin lost. A crown's work pays
// out of its chests into the same towns.
/** Coin into `town`'s purse, else the nearest town's to (q, r), else booked lost. */
function _payTownOr(world, town, q, r, amount) {
    const a = _r2(_num(amount));
    if (!(a > 0) || !world) return;
    // (a bare record that keeps no purse is not given one: the nearest town that does)
    if (town && Economy.townPurse(town) != null && Economy.payTown(town, a)) return;
    if (Number.isFinite(q) && Economy.payNearest(world, q, r, a)) return;
    MoneySupply.leak(world, -a, 'publicWorks');
}

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _key = (q, r) => `${q},${r}`;
// (coin moves in whole cents: the smallest coin is 0.01g — Utils.cents)
const _r2 = (v) => Utils.cents(v);
const _day = (world) => (world && Number.isFinite(world.day) ? world.day : 0);
const ROAD_WORKS = ['repair', 'upgrade_road', 'upgrade_highway', 'bridge'];
const TRAFFIC_DAYS = 28;
// (a work's books keep its last fortnight day by day: the panel's "where the money went")
const BOOK_DAYS = 14;

function _kingdom(world, id) {
    if (!world || id == null) return null;
    if (typeof world.getKingdom === 'function') return world.getKingdom(id) || null;
    return (world.kingdoms || []).find(k => k.id === id) || null;
}

function _basePrice(goodId) {
    const gd = DataLoader._gamedata;
    const G = gd && gd.playerEconomy && gd.playerEconomy.GOODS;
    const g = G && G[String(goodId).toUpperCase()];
    return g && g.basePrice > 0 ? g.basePrice : 5;
}

function _town(world, q, r) {
    const t = world && world.getTile(q, r);
    return t && t.settlement ? t.settlement : null;
}

function _ruledId(player) {
    const r = player && player.throne && player.throne.ruling;
    return r && r.kingdomId != null ? r.kingdomId : null;
}

export const PublicWorks = {
    KINDS: ['repair', 'upgrade_road', 'upgrade_highway', 'bridge', 'canal', 'harbour'],

    // ── The day ───────────────────────────────────────────

    /**
     * The roads' day (world/transport.js tick: wear, upkeep, weather), the
     * works' progress, and the crowns' weekly turns. → { notices }
     */
    processDay(world, player = null) {
        const out = { notices: [] };
        if (!world || typeof world.getTile !== 'function') return out;
        const day = _day(world);
        const st = Transport.state(world);
        if (st.pwDay === day) return out;
        st.pwDay = day;
        Transport.tick(world, day);
        for (const w of st.works) {
            if (!w || (w.status !== 'building' && w.status !== 'stalled')) continue;
            PublicWorks._progress(world, player, w, day, out);
        }
        // The crowns weigh their roads, each on its own day of the week
        const ruled = _ruledId(player);
        for (const k of world.kingdoms || []) {
            if (!k || k.isAlive === false || k.id === ruled) continue;
            if (Transport.hash(`pw:${k.id}`) % 7 !== ((day % 7) + 7) % 7) continue;
            PublicWorks._realmTurn(world, k, day);
        }
        // Old finished works are forgotten (their effects stay on the roads)
        const keep = _num(Transport.config().build.keepDone, 40);
        const done = st.works.filter(w => w && w.status !== 'building' && w.status !== 'stalled' && !w.toll);
        if (done.length > keep) {
            const drop = new Set(done.slice(0, done.length - keep));
            // (a budget nobody took back goes with the paymaster: booked lost)
            for (const w of drop) if (_num(w.budget) > 0) { MoneySupply.leak(world, -_r2(w.budget), 'worksBudget'); w.budget = 0; }
            st.works = st.works.filter(w => !drop.has(w));
        }
        return out;
    },

    // ── Quotes and commissions ────────────────────────────

    /** The target of a work: a segment (road works), a pair of towns (canal) or a town (harbour), or a reason it can't be. */
    _target(world, kind, target) {
        const st = Transport.state(world);
        if (ROAD_WORKS.includes(kind)) {
            const seg = Transport.segment(world, target);
            if (!seg) return { reason: 'There is no such road.' };
            const s = Transport.segState(world, seg);
            const B = Transport.config().bands;
            if (kind === 'repair' && _num(s.c) >= 90) return { reason: 'The road is in good repair.' };
            if (kind === 'upgrade_road' && s.t !== 'track') return { reason: 'Only a track can be made a road.' };
            if (kind === 'upgrade_highway' && s.t !== 'road') return { reason: 'Only a road can be paved as a highway.' };
            if (kind === 'bridge' && (!seg.rivers.length || s.x === 'bridge')) return { reason: seg.rivers.length ? 'A bridge already carries the road.' : 'The road crosses no river.' };
            const big = (_num(seg.a.s && seg.a.s.population) >= _num(seg.b.s && seg.b.s.population)) ? seg.a : seg.b;
            const alt = big === seg.a ? seg.b : seg.a;
            const mid = seg.gate >= 0 ? Transport.hexOf(world, seg.gate) : big;
            return { seg, s, hexes: seg.len, site: big, alt, q: mid.q, r: mid.r, kid: seg.kid, name: Transport.describe(world, seg).name, worn: _num(s.c) < B.worn };
        }
        if (kind === 'canal') {
            const [ak, bk] = String(target).split('|');
            if (!ak || !bk) return { reason: 'A canal joins two towns.' };
            const [aq, ar] = ak.split(',').map(Number), [bq, br] = bk.split(',').map(Number);
            const a = _town(world, aq, ar), b = _town(world, bq, br);
            if (!a || !b) return { reason: 'A canal joins two towns.' };
            const pk = ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
            if (st.canals[pk]) return { reason: 'A canal already joins them.' };
            const W = Transport.work('canal') || {};
            const d = Hex.wrappingDistance(aq, ar, bq, br, world.width);
            if (d < _num(W.minDist, 3) || d > _num(W.maxDist, 10)) return { reason: `A canal needs towns ${_num(W.minDist, 3)}–${_num(W.maxDist, 10)} hexes apart (these are ${d}).` };
            const ta = world.getTile(aq, ar), tb = world.getTile(bq, br);
            if (!ta || !tb || ta.regionId === undefined || ta.regionId !== tb.regionId) return { reason: 'Both towns must stand on one land.' };
            const ports = KingdomNavy.isPortTile(world, aq, ar) || KingdomNavy.isPortTile(world, bq, br);
            let river = 0;
            if (!ports) {
                let dq = bq - aq;
                if (Math.abs(dq) > world.width / 2) dq -= Math.sign(dq) * world.width;
                for (const p of Hex.lineDraw(aq, ar, aq + dq, br)) {
                    const t = world.getTile(Hex.wrapQ(p.q, world.width), p.r);
                    if (t && t.hasRiver) river++;
                }
            }
            if (!ports && river < 1) return { reason: 'A canal needs a port at one end or a river between them.' };
            const site = _num(a.population) >= _num(b.population) ? { q: aq, r: ar, s: a } : { q: bq, r: br, s: b };
            const alt = site.s === a ? { q: bq, r: br, s: b } : { q: aq, r: ar, s: a };
            return { pair: pk, hexes: d, site, alt, q: Math.round(aq + (bq - aq) / 2), r: Math.round((ar + br) / 2), kid: site.s.kingdom != null ? site.s.kingdom : null, name: `${a.name} – ${b.name}` };
        }
        if (kind === 'harbour') {
            const [q, r] = String(target).split(',').map(Number);
            const s = _town(world, q, r);
            if (!s) return { reason: 'Harbour works need a town.' };
            if (!KingdomNavy.isPortTile(world, q, r)) return { reason: `${s.name} is no port.` };
            if (st.harbours[_key(q, r)]) return { reason: `${s.name} has its harbour works.` };
            return { town: _key(q, r), hexes: 1, site: { q, r, s }, alt: null, q, r, kid: s.kingdom != null ? s.kingdom : null, name: s.name };
        }
        return { reason: 'Unknown work.' };
    },

    /** Cost multiplier for the realm a work is in: the Royal Road-Building edict pays part of it. */
    _edict(world, kid) {
        const k = _kingdom(world, kid);
        return k ? Math.max(0.1, 1 + KingdomBonuses.crownEffect(k, 'roadCost')) : 1;
    },

    /**
     * What a work would take: { ok, reason, kind, name, goods {g: n}, goodsCost
     * (at the site's prices now), wages, cost (both), days, hands, tollRate, q, r }.
     */
    quote(world, kind, target) {
        const W = Transport.work(kind);
        if (!W) return { ok: false, reason: 'Unknown work.' };
        const tg = PublicWorks._target(world, kind, target);
        if (tg.reason) return { ok: false, reason: tg.reason };
        const B = Transport.config().build;
        const mult = W.perHex ? tg.hexes : 1;
        const goods = {};
        let goodsCost = 0;
        const site = tg.site && tg.site.s;
        for (const [g, n] of Object.entries(W.goods || {})) {
            const units = Math.ceil(_num(n) * mult * 10) / 10;
            if (!(units > 0)) continue;
            goods[g] = units;
            const sc = site && SettlementMarket.tracks(g) ? SettlementMarket.scarcity(site, g) : 1;
            goodsCost += units * _basePrice(g) * sc;
        }
        const days = Math.max(_num(W.minDays, 1), Math.ceil(_num(W.days, 1) * (W.perHex ? tg.hexes : 1)));
        const hands = _num(W.hands, 20);
        const wage = PublicWorks._wage(site);
        const wages = hands * wage * days * _num(B.wageMult, 1);
        const edict = PublicWorks._edict(world, tg.kid);
        const cost = Math.round((goodsCost + wages) * edict);
        return {
            ok: true, kind, target: String(target), name: `${W.name}: ${tg.name}`, workName: W.name, icon: W.icon || '🏗️',
            goods, goodsCost: Math.round(goodsCost * edict), wages: Math.round(wages * edict), cost, days, hands,
            tollRate: _num(W.toll), playerToll: _num(W.playerToll), tollable: _num(W.toll) > 0, kid: tg.kid, q: tg.q, r: tg.r, site: tg.site, alt: tg.alt,
        };
    },

    /** A hand's daily land wage in a town. */
    _wage(s) {
        const lab = s && s.labour;
        const w = lab && lab.wage && Number.isFinite(lab.wage.land) ? lab.wage.land : TownLabour.baseWage(s ? s.type : 'town', 'land');
        return Math.max(0.1, _num(w, 0.4));
    },

    /** Works under way on this target. */
    _busy(world, kind, target) {
        const st = Transport.state(world);
        const t = String(target);
        return st.works.some(w => w && (w.status === 'building' || w.status === 'stalled') && w.target === t
            && (ROAD_WORKS.includes(kind) ? ROAD_WORKS.includes(w.kind) : w.kind === kind));
    },

    /**
     * Commission a work. `by`: 'player' (their gold: they collect its tolls)
     * or a kingdom id (its treasury: an NPC crown, or the player's own realm
     * with opts.asRuler). opts.toll: charge a toll over it (tollable works).
     * → { success, message, work, quote }
     */
    commission(world, player, kind, target, opts = {}) {
        const q = PublicWorks.quote(world, kind, target);
        if (!q.ok) return { success: false, message: q.reason };
        if (PublicWorks._busy(world, kind, q.target)) return { success: false, message: 'Works are already under way there.' };
        const st = Transport.state(world);
        const B = Transport.config().build;
        const day = _day(world);
        let owner, payer, budget = 0;
        if (opts.by === 'player' || (opts.by == null && !opts.asRuler)) {
            if (!player) return { success: false, message: 'No one to pay for it.' };
            const mine = st.works.filter(w => w && w.owner === 'player' && (w.status === 'building' || w.status === 'stalled')).length;
            if (mine >= _num(B.maxPlayer, 4)) return { success: false, message: `You have ${mine} works under way already.` };
            const k = _kingdom(world, q.kid);
            if (k && Array.isArray(k.wars) && player.kingdomId != null && k.wars.includes(player.kingdomId)) return { success: false, message: `${k.name} is at war with your realm.` };
            budget = Math.ceil(q.cost * (1 + _num(B.budgetPad, 0.15)));
            if (_num(player.gold) < budget) return { success: false, message: `You need ${Utils.formatGold(budget)}g (the estimate and a reserve; what is left is returned).` };
            player.gold -= budget;
            Ledger.record(player, 'publicWorks', -budget);
            owner = 'player'; payer = 'player';
        } else {
            const kid = opts.asRuler ? _ruledId(player) : opts.by;
            const k = _kingdom(world, kid);
            if (!k || k.isAlive === false) return { success: false, message: 'No crown to pay for it.' };
            if (opts.asRuler && q.kid !== kid) return { success: false, message: 'That lies outside your realm.' };
            if (_num(k.treasury) < q.cost * 0.5) return { success: false, message: `The treasury of ${Names.realm(k.name)} cannot bear it (${Utils.formatGold(q.cost)}g).` };
            owner = kid; payer = 'crown';
        }
        const id = `pw${st.seq++}`;
        const site = q.site, alt = q.alt;
        const w = {
            id, kind, target: q.target, name: q.name, icon: q.icon, owner, payer, kid: q.kid,
            toll: !!(opts.toll && q.tollable), tollRate: opts.toll && q.tollable ? q.tollRate : 0, playerToll: q.playerToll,
            status: 'building', started: day, done: null, days: q.days, daysDone: 0, hands: q.hands,
            need: { ...q.goods }, got: Object.fromEntries(Object.keys(q.goods).map(g => [g, 0])),
            est: q.cost, spent: 0, budget, tollIncome: 0, stall: null,
            book: { funded: budget, refunded: 0, wages: 0, goods: {}, towns: {}, days: [] },
            tq: site.q, tr: site.r, aq: alt ? alt.q : null, ar: alt ? alt.r : null, q: q.q, r: q.r,
        };
        st.works.push(w);
        return { success: true, message: `${q.name} begun: about ${q.days} days, ${q.hands} hands hired in ${site.s ? site.s.name : 'the town'}.`, work: w, quote: q };
    },

    /**
     * Put more gold into a work of the player's. `amount` (optional): the sum
     * to add; by default what finishing it still wants beyond the budget held.
     * Never more than that (with the reserve, budgetPad): a work holds no coin
     * it cannot spend. → { success, message, amount }
     */
    fund(world, player, workId, amount = null) {
        const st = Transport.state(world);
        const w = st.works.find(x => x && x.id === workId);
        if (!w || w.owner !== 'player' || (w.status !== 'building' && w.status !== 'stalled')) return { success: false, message: 'No such work of yours under way.' };
        const room = PublicWorks.fundRoom(world, w);
        if (!(room > 0)) return { success: false, message: `The budget (${Utils.formatGold(w.budget)}g) already covers what is left to do; what is not spent comes back to you.` };
        let add = amount == null ? room : Math.min(Math.ceil(_num(amount)), room);
        if (!(add > 0)) return { success: false, message: 'Put in something.' };
        if (_num(player.gold) < add) {
            if (amount != null) return { success: false, message: `You need ${Utils.formatGold(add)}g.` };
            add = Math.floor(_num(player.gold));
            if (!(add > 0)) return { success: false, message: `You need ${Utils.formatGold(room)}g.` };
        }
        player.gold = _r2(_num(player.gold) - add);
        w.budget = _r2(_num(w.budget) + add);
        PublicWorks._book(w).funded = _r2(_num(PublicWorks._book(w).funded) + add);
        Ledger.record(player, 'publicWorks', -add);
        if (w.stall === 'funds') { w.stall = null; w.status = 'building'; w._noted = null; }
        const o = PublicWorks.outlook(world, w);
        const lasts = o.lastsDays != null ? ` At ~${Utils.formatGold(o.burn)}g a day it lasts about ${o.lastsDays} days.` : '';
        return { success: true, amount: add, message: `${Utils.formatGold(add)}g more for the ${w.name} (budget ${Utils.formatGold(w.budget)}g).${lasts}` };
    },

    /** The most a player's work will take into its budget now: what is left to do, with the reserve, less what it holds. */
    fundRoom(world, w) {
        const o = PublicWorks.outlook(world, w);
        const pad = 1 + _num(Transport.config().build.budgetPad, 0.15);
        return Math.max(0, Math.ceil(o.toFinish * pad - _num(w.budget)));
    },

    // ── The works' books ──────────────────────────────────

    /** A work's books: funded, refunded, totals by wages / good / town, and the last BOOK_DAYS days. */
    _book(w) {
        if (!_obj(w.book)) w.book = { funded: _num(w.budget) + _num(w.spent), refunded: 0, wages: 0, goods: {}, towns: {}, days: [] };
        const b = w.book;
        if (!_obj(b.goods)) b.goods = {};
        if (!_obj(b.towns)) b.towns = {};
        if (!Array.isArray(b.days)) b.days = [];
        return b;
    },

    /** Today's line of a work's books (made on its first payment of the day). */
    _bookDay(w, day) {
        const b = PublicWorks._book(w);
        let row = b.days[b.days.length - 1];
        if (!row || row.d !== day) {
            row = { d: day, wages: 0, hands: 0, wageTown: null, goods: [] };
            b.days.push(row);
            if (b.days.length > BOOK_DAYS) b.days.splice(0, b.days.length - BOOK_DAYS);
        }
        return row;
    },

    /** Note a payment in the work's books: 'wages' (to the site town) or 'goods' (n of g at price, from town). */
    _note(w, day, what, amount, town, g = null, n = 0) {
        const a = _r2(amount);
        if (!(a > 0)) return;
        const b = PublicWorks._book(w);
        const row = PublicWorks._bookDay(w, day);
        const tn = (town && town.name) || 'the nearest town';
        b.towns[tn] = _r2(_num(b.towns[tn]) + a);
        if (what === 'wages') {
            b.wages = _r2(_num(b.wages) + a);
            row.wages = _r2(row.wages + a);
            row.hands = _num(w.hands);
            row.wageTown = tn;
        } else {
            const e = b.goods[g] || (b.goods[g] = { n: 0, gold: 0 });
            e.n = _r2(e.n + n);
            e.gold = _r2(e.gold + a);
            const same = row.goods.find(x => x.g === g && x.from === tn);
            if (same) { same.n = _r2(same.n + n); same.gold = _r2(same.gold + a); } else row.goods.push({ g, n: _r2(n), gold: a, from: tn });
        }
    },

    /**
     * What a work still wants and how fast it spends: { toFinish (gold to finish at
     * today's prices and wages), daily (a full day's pay and materials at its pace),
     * burn (gold a day over its last days, else daily), lastsDays (the budget at that
     * burn, null for a crown's work), daysLeft (days of work left) }.
     */
    outlook(world, w) {
        const B = Transport.config().build;
        const site = _town(world, w.tq, w.tr);
        const edict = PublicWorks._edict(world, w.kid);
        const pace = Math.max(1, _num(w.days));
        const wage = PublicWorks._wage(site) * _num(w.hands) * _num(B.wageMult, 1) * edict;
        let goodsLeft = 0, goodsDay = 0;
        for (const [g, n] of Object.entries(w.need || {})) {
            const left = Math.max(0, _num(n) - _num(w.got && w.got[g]));
            const sc = site && SettlementMarket.tracks(g) ? SettlementMarket.scarcity(site, g) : 1;
            const p = _basePrice(g) * sc * edict;
            goodsLeft += left * p;
            goodsDay += Math.min(left, _num(n) / pace) * p;
        }
        const daysLeft = Math.max(0, Math.ceil(pace - _num(w.daysDone) - 1e-9));
        const toFinish = _r2(goodsLeft + wage * daysLeft);
        const daily = _r2(wage + goodsDay);
        const rows = (_obj(w.book) && Array.isArray(w.book.days) ? w.book.days : []).slice(-7);
        const spentRows = rows.reduce((s, r) => s + _num(r.wages) + (r.goods || []).reduce((a, x) => a + _num(x.gold), 0), 0);
        const burn = rows.length >= 3 ? _r2(spentRows / rows.length) : daily;
        const lastsDays = w.payer === 'player' && burn > 0 ? Math.floor(_num(w.budget) / burn) : null;
        // (covers: the budget holds what finishing it wants at today's prices — the materials
        // are bought a little ahead of the work, so the first days burn faster than the average)
        const covers = w.payer === 'player' ? _num(w.budget) >= toFinish : null;
        return { toFinish, daily, burn, lastsDays, covers, daysLeft, wageDay: _r2(wage), goodsDay: _r2(goodsDay) };
    },

    /** Abandon a work of the player's: what is left of the budget comes back, what was built is lost. */
    abandon(world, player, workId) {
        const st = Transport.state(world);
        const w = st.works.find(x => x && x.id === workId);
        if (!w || w.owner !== 'player' || (w.status !== 'building' && w.status !== 'stalled')) return { success: false, message: 'No such work of yours under way.' };
        const back = PublicWorks._returnBudget(world, w);
        w.status = 'abandoned';
        w.done = _day(world);
        if (back > 0) { player.gold += back; Ledger.record(player, 'publicWorks', back); }
        return { success: true, message: `The ${w.name} is abandoned; ${Utils.formatGold(back)}g of its budget returned.` };
    },

    /** Share of a work done: the lesser of its days and its materials. */
    progress(w) {
        const dayF = _num(w.days) > 0 ? Math.min(1, _num(w.daysDone) / w.days) : 1;
        let need = 0, got = 0;
        for (const [g, n] of Object.entries(w.need || {})) { need += _num(n); got += Math.min(_num(n), _num(w.got && w.got[g])); }
        const goodsF = need > 0 ? got / need : 1;
        return Math.min(dayF, goodsF);
    },

    // ── Building ──────────────────────────────────────────

    /** What is left of a player's work's budget, returned to the player (to the copper); the budget emptied. → the coin. */
    _returnBudget(world, w) {
        const back = _r2(Math.max(0, _num(w.budget)));
        w.budget = 0;
        if (back > 0) { const b = PublicWorks._book(w); b.refunded = _r2(_num(b.refunded) + back); }
        return back;
    },

    /**
     * Spend from the work's payer into `town`'s purse (the seller, the hands);
     * false when it can't. `note`: { what: 'wages' | 'goods', g, n, day } for the work's books.
     */
    _pay(world, player, w, amount, town = null, note = null) {
        if (!(amount > 0)) return true;
        if (w.payer === 'player') {
            if (_num(w.budget) + 1e-9 < amount) return false;
            const before = _num(w.budget);
            w.budget = _r2(before - amount);
            amount = _r2(before - w.budget);
            _payTownOr(world, town, w.tq, w.tr, amount);
        } else {
            const k = _kingdom(world, w.owner);
            if (!k || k.isAlive === false) return false;
            if (_num(k.treasury) - amount < _num(Transport.config().upkeep.floor, 400)) return false;
            amount = _r2(amount);
            k.treasury = _r2(_num(k.treasury) - amount);
            CrownBooks.note(k, 'works', amount);
            _payTownOr(world, town, w.tq, w.tr, amount);
        }
        w.spent = _r2(_num(w.spent) + amount);
        if (note) PublicWorks._note(w, note.day, note.what, amount, town || _town(world, w.tq, w.tr), note.g, note.n);
        return true;
    },

    _progress(world, player, w, day, out) {
        const B = Transport.config().build;
        const site = _town(world, w.tq, w.tr);
        if (!site) {
            w.status = 'abandoned';
            w.done = day;
            // (what is left of a player's budget comes back to them)
            if (w.payer === 'player' && player) {
                const back = PublicWorks._returnBudget(world, w);
                if (back > 0) { player.gold = _num(player.gold) + back; Ledger.record(player, 'publicWorks', back); }
            }
            return;
        }
        const alt = w.aq != null ? _town(world, w.aq, w.ar) : null;
        const edict = PublicWorks._edict(world, w.kid);
        // Materials: bought at the going price, a share of the stock a day
        const share = Math.max(0.01, _num(B.drawShare, 0.3));
        const pace = Math.max(1, _num(w.days));
        let short = false;
        for (const [g, n] of Object.entries(w.need || {})) {
            let want = Math.min(_num(n) - _num(w.got[g]), (_num(n) / pace) * 1.6 + 0.05);
            if (!(want > 0.001)) continue;
            for (const town of [site, alt]) {
                if (!town || !(want > 0.001) || !SettlementMarket.tracks(g)) continue;
                const avail = SettlementMarket.stock(town, g) * share;
                const take = Math.min(want, avail);
                if (!(take > 0.01)) continue;
                const price = _basePrice(g) * SettlementMarket.scarcity(town, g) * edict;
                if (!PublicWorks._pay(world, player, w, take * price, town, { what: 'goods', g, n: take, day })) { w.stall = 'funds'; break; }
                SettlementMarket.take(town, g, take);
                w.got[g] = _r2(_num(w.got[g]) + take);
                want -= take;
            }
            if (want > 0.05) short = true;
        }
        if (w.stall === 'funds') {
            w.status = 'stalled';
            PublicWorks._stallNote(w, out, 'the money has run out');
            return;
        }
        // Labour: the hands are paid every day; they build as far as the materials allow
        const wage = PublicWorks._wage(site) * w.hands * _num(B.wageMult, 1) * edict;
        const matF = PublicWorks.progress({ ...w, days: 0 });
        const ahead = _num(w.daysDone) / Math.max(1, w.days) > matF + 0.15;
        // (waiting on materials, most hands are laid off: a skeleton crew keeps the yard)
        const pay = ahead ? wage * Math.max(0, Math.min(1, _num(B.idleWage, 0.25))) : wage;
        if (!PublicWorks._pay(world, player, w, pay, site, { what: 'wages', day })) {
            w.status = 'stalled';
            w.stall = 'funds';
            PublicWorks._stallNote(w, out, 'the hands want their wages');
            return;
        }
        w.status = 'building';
        w.stall = ahead ? 'materials' : (short ? 'slow' : null);
        if (!ahead) w.daysDone = _r2(_num(w.daysDone) + (Seasons.seasonOf(day) === 'Winter' && w.kind !== 'repair' ? 0.5 : 1));
        if (PublicWorks.progress(w) >= 0.999) PublicWorks._complete(world, player, w, day, out);
    },

    _stallNote(w, out, why) {
        if (w.owner !== 'player' || w._noted === w.stall) return;
        w._noted = w.stall;
        out.notices.push({ icon: '🚧', title: 'Works Stalled', text: `The ${w.name} has stopped: ${why}. Fund it from the Public Works panel.`, type: 'warning' });
    },

    _complete(world, player, w, day, out) {
        const st = Transport.state(world);
        w.status = 'done';
        w.done = day;
        w.stall = null;
        const W = Transport.work(w.kind) || {};
        let kind = null;
        if (ROAD_WORKS.includes(w.kind)) {
            const seg = Transport.segment(world, w.target);
            if (seg) {
                const fields = { c: 100 };
                if (W.to) { fields.t = W.to; if (seg.rivers.length) fields.x = 'bridge'; }
                if (w.kind === 'bridge') { fields.x = 'bridge'; fields.cl = null; }
                if (w.toll) fields.toll = w.id;
                const s = Transport.setSegment(world, seg, fields);
                if (w.kind === 'bridge') delete s.wash;
                kind = w.kind === 'upgrade_highway' ? 'highway_opened' : w.kind === 'bridge' ? 'bridge_built' : w.kind === 'upgrade_road' ? 'road_built' : null;
                if (kind) Transport.record(world, { kind, seg, day, own: w.owner === 'player', work: w.id });
            }
        } else if (w.kind === 'canal') {
            st.canals[w.target] = { id: w.id, owner: w.owner, toll: !!w.toll, day };
            const [ak, bk] = w.target.split('|');
            const [aq, ar] = ak.split(',').map(Number), [bq, br] = bk.split(',').map(Number);
            const a = _town(world, aq, ar), b = _town(world, bq, br);
            Transport.record(world, { kind: 'canal_opened', place: a ? a.name : 'the town', other: b ? b.name : 'the town', q: w.q, r: w.r, day, kingdomId: w.kid, own: w.owner === 'player', work: w.id });
        } else if (w.kind === 'harbour') {
            st.harbours[w.target] = { id: w.id, owner: w.owner, day };
            const s = _town(world, w.tq, w.tr);
            Transport.record(world, { kind: 'harbour_built', place: s ? s.name : 'the port', other: '', q: w.tq, r: w.tr, day, kingdomId: w.kid, own: w.owner === 'player', work: w.id });
        }
        if (w.owner === 'player' && player) {
            const back = PublicWorks._returnBudget(world, w);
            if (back > 0) { player.gold += back; Ledger.record(player, 'publicWorks', back); }
            out.notices.push({ icon: w.icon || '🏗️', title: 'Works Finished', text: `The ${w.name} is finished (${Utils.formatGold(w.spent)}g spent${back > 0 ? `, ${Utils.formatGold(back)}g returned` : ''}).${w.toll ? ' Its tolls are yours.' : ''}`, type: 'success' });
        }
    },

    // ── The crowns ────────────────────────────────────────

    /** An NPC crown's weekly look at its roads: one new work at most. */
    _realmTurn(world, k, day) {
        const C = Transport.config();
        const R = C.realms;
        const st = Transport.state(world);
        const mine = st.works.filter(w => w && w.owner === k.id && (w.status === 'building' || w.status === 'stalled'));
        // A stalled work of the crown's is given up once it has stood a season
        for (const w of mine) if (w.status === 'stalled' && day - _num(w.started) > 120) { w.status = 'abandoned'; w.done = day; }
        if (mine.filter(w => w.status === 'building').length >= _num(C.build.maxPerRealm, 2)) return null;
        const f = _obj(k.finance) || {};
        if (_num(f.missed) > 0 || _num(f.debtRatio) > _num(R.maxDebt, 0.5)) return null;
        const pm = _num(R.personality[KingdomAI.personalityId(k)], 1);
        const tr = _num(k.treasury);
        const atWar = Array.isArray(k.wars) && k.wars.length > 0;
        const segs = Transport.segments(world).filter(s => s.kid === k.id);
        const busy = new Set(st.works.filter(w => w && (w.status === 'building' || w.status === 'stalled')).map(w => w.target));
        const go = (kind, target) => {
            if (busy.has(String(target))) return null;
            const q = PublicWorks.quote(world, kind, target);
            if (!q.ok || q.cost > tr * 0.25) return null;
            const res = PublicWorks.commission(world, null, kind, target, { by: k.id, toll: q.tollable && KingdomAI.personalityId(k) !== 'peaceful' && _num(f.debtRatio) > 0.2 });
            return res.success ? res.work : null;
        };
        if (tr < _num(R.repairAt, 1500) * pm) return null;
        // 1. Bridges washed away, then ruined roads
        for (const seg of segs) {
            const s = Transport.segState(world, seg);
            if (s.wash && s.x !== 'bridge') { const w = go('bridge', seg.key); if (w) return w; }
        }
        let worst = null;
        for (const seg of segs) {
            const s = Transport.segState(world, seg);
            if (_num(s.c) < C.bands.worn && (!worst || _num(s.c) < _num(Transport.segState(world, worst).c))) worst = seg;
        }
        if (worst) { const w = go('repair', worst.key); if (w) return w; }
        if (atWar) return null;
        const welfare = (EconomyIndex.latest(world, k.id) || {}).welfare;
        if (Number.isFinite(welfare) && welfare > 0 && welfare < _num(R.minWelfare, 0.35)) return null;
        // Each kind of great work at most once in its interval per realm (a failed search waits too)
        const due = (what, every) => day - _num(st.realms[`${what}:${k.id}`], -1e9) >= every;
        const mark = (what) => { st.realms[`${what}:${k.id}`] = day; };
        // 2. The busiest road a tier up (traffic: gold a day carried over it, measured by afterFlows)
        if (tr >= _num(R.upgradeAt, 9000) * pm && due('upgrade', _num(R.upgradeEvery, 120))) {
            let best = null, bestV = _num(R.upgradeTraffic, 30) / pm;
            for (const seg of segs) {
                const s = Transport.segState(world, seg);
                if (!Transport.nextTier(s.t)) continue;
                const v = _num(st.traffic && st.traffic[seg.key]) * (s.t === 'track' ? 2 : 1);
                if (v > bestV) { bestV = v; best = seg; }
            }
            if (best) {
                const s = Transport.segState(world, best);
                const w = go(s.t === 'track' ? 'upgrade_road' : 'upgrade_highway', best.key);
                if (w) { mark('upgrade'); return w; }
            }
        }
        // 3. Harbour works at its great ports, then a canal
        const wantHarbour = tr >= _num(R.harbourAt, 20000) * pm && due('harbour', _num(R.harbourEvery, 360));
        const wantCanal = tr >= _num(R.canalAt, 30000) * pm && due('canal', _num(R.canalEvery, 360));
        if (!wantHarbour && !wantCanal) return null;
        const towns = (typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : []).filter(v => v.kingdom === k.id || (_town(world, v.q, v.r) || {}).kingdom === k.id);
        if (wantHarbour) {
            mark('harbour');
            const port = towns.filter(v => KingdomNavy.isPortTile(world, v.q, v.r) && !st.harbours[_key(v.q, v.r)])
                .sort((x, y) => _num(y.population) - _num(x.population))[0];
            if (port) { const w = go('harbour', _key(port.q, port.r)); if (w) return w; }
        }
        // (canals are rare: at most canalPerTowns of the world's towns, and only where no good road runs)
        const canals = Object.keys(st.canals).length + st.works.filter(w => w && w.kind === 'canal' && (w.status === 'building' || w.status === 'stalled')).length;
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews().length : 0;
        if (wantCanal && canals < Math.max(1, Math.floor(views * _num(R.canalPerTowns, 0.06)))) {
            mark('canal');
            let best = null, bestV = 0;
            for (let i = 0; i < towns.length; i++) {
                for (let j = i + 1; j < towns.length; j++) {
                    const a = towns[i], b = towns[j];
                    const ak = _key(a.q, a.r), bk = _key(b.q, b.r);
                    const pk = ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
                    if (st.canals[pk]) continue;
                    const band = Transport.linkBand(world, a, b);
                    if (band === 'good' || band === 'canal') continue;
                    const v = _num(a.population) * _num(b.population);
                    if (v <= bestV) continue;
                    if (PublicWorks._target(world, 'canal', pk).reason) continue;
                    best = pk; bestV = v;
                }
            }
            if (best) {
                const w = go('canal', best);
                if (w) return w;
            }
        }
        return null;
    },

    // ── Tolls ─────────────────────────────────────────────

    /** Pay a toll to a work's owner (the player's share booked in the Ledger; the crown's cut abroad). */
    _payToll(world, player, w, amount) {
        // (whole cents: the smallest coin is 0.01g)
        amount = _r2(_num(amount));
        if (!(amount > 0)) return 0;
        w.tollIncome = _r2(_num(w.tollIncome) + amount);
        const st = Transport.state(world);
        st.stats.tolls = _r2(_num(st.stats.tolls) + amount);
        if (w.owner === 'player') {
            const k = _kingdom(world, w.kid);
            const foreign = k && k.id !== _ruledId(player);
            const cut = foreign ? _r2(amount * _num(Transport.config().build.crownShare, 0.25)) : 0;
            if (cut > 0 && k) { k.treasury = _r2(_num(k.treasury) + cut); CrownBooks.note(k, 'customs', cut); }
            const mine = _r2(amount - (cut > 0 && k ? cut : 0));
            if (player) {
                player.gold = _r2(_num(player.gold) + mine);
                Ledger.record(player, 'roadTolls', _r2(mine));
            } else _payTownOr(world, _town(world, w.tq, w.tr), w.tq, w.tr, mine); // (no one to take it: the toll-keeper spends it)
            return amount;
        }
        const k = _kingdom(world, w.owner);
        if (k && k.isAlive !== false) { k.treasury = _r2(_num(k.treasury) + amount); CrownBooks.note(k, 'customs', amount); }
        else _payTownOr(world, _town(world, w.tq, w.tr), w.tq, w.tr, amount);
        return amount;
    },

    /**
     * After the day's NPC trade (MarketDynamics): links over tolled works pay
     * their rate on the value carried, out of the two towns' trade income
     * (an embodied link's caravan pays at the gate instead); and each road
     * segment's traffic (gold a day) is measured for the crowns and the Steward.
     */
    afterFlows(world, links, player = null, day = null) {
        if (!world || !Array.isArray(links)) return 0;
        const st = Transport.state(world);
        if (!_obj(st.tAcc)) st.tAcc = {};
        if (!_obj(st.traffic)) st.traffic = {};
        if (!Number.isFinite(st.tFrom)) st.tFrom = _num(day);
        if (_num(day) - st.tFrom >= TRAFFIC_DAYS) {
            const span = Math.max(1, _num(day) - st.tFrom);
            st.traffic = {};
            for (const [key, v] of Object.entries(st.tAcc)) st.traffic[key] = _r2(v / span);
            st.tAcc = {};
            st.tFrom = _num(day);
        }
        let paid = 0;
        for (const l of links) {
            const val = _num(l.val);
            if (!(val > 0) || l.sea) continue;
            if (l.road && Array.isArray(l._ids) && l._rt) {
                for (const id of l._ids) {
                    const seg = l._rt.segs[id];
                    if (seg) st.tAcc[seg.key] = _num(st.tAcc[seg.key]) + val;
                }
            }
            if (!l.tolls || !(l.toll > 0) || l.embody === true) continue;
            let due = val * l.toll;
            // The merchants pay the toll out of the towns' coin (their margin is
            // assessed lower by as much: economy.tradeIncome)
            const ga = Math.max(0, _num(l.a.economy && l.a.economy.gold)), gb = Math.max(0, _num(l.b.economy && l.b.economy.gold));
            due = Math.min(due, ga + gb);
            if (!(due > 0.01)) continue;
            const ia = _num(l.a.economy && l.a.economy.tradeIncome), ib = _num(l.b.economy && l.b.economy.tradeIncome);
            const fa = ga + gb > 0 ? ga / (ga + gb) : 0.5;
            // (whole cents each side, and the tolls share out exactly what the towns paid)
            const tw = l.tolls.map(id => st.works.find(x => x && x.id === id)).filter(Boolean);
            if (!tw.length) continue;
            const da = Math.min(Utils.centsDown(ga), Utils.cents(Utils.centsDown(due) * fa));
            const db = Math.min(Utils.centsDown(gb), _r2(Utils.centsDown(due) - da));
            due = _r2(da + db);
            if (l.a.economy) { l.a.economy.gold = _r2(ga - da); l.a.economy.tradeIncome = _r2(Math.max(0, ia - da)); }
            if (l.b.economy) { l.b.economy.gold = _r2(gb - db); l.b.economy.tradeIncome = _r2(Math.max(0, ib - db)); }
            let left = due;
            tw.forEach((w, i) => {
                const part = i === tw.length - 1 ? left : Math.min(left, Utils.centsDown(due * (l.toll > 0 ? _num(w.tollRate) / l.toll : 0)));
                left = _r2(left - part);
                paid += PublicWorks._payToll(world, player, w, part);
            });
        }
        return paid;
    },

    /** A merchant caravan at a toll gate pays the work's rate on its cargo, once per work. */
    caravanToll(world, u, tile, player = null) {
        const id = tile && tile.tollGate;
        if (!id || !u) return 0;
        if (!Array.isArray(u.tollWorks)) u.tollWorks = [];
        if (u.tollWorks.includes(id)) return 0;
        u.tollWorks.push(id);
        const st = Transport.state(world);
        const w = st.works.find(x => x && x.id === id);
        if (!w || !(w.tollRate > 0)) return 0;
        const due = Math.min(Math.floor(_num(u.purse)), Math.round(_num(u.value) * w.tollRate));
        if (!(due > 0)) return 0;
        u.purse = _num(u.purse) - due;
        PublicWorks._payToll(world, player, w, due);
        return due;
    },

    /**
     * The player steps on a toll gate or a ferry: the toll to the gate's
     * owner (nothing at their own), the ferryman's fare. → gold paid.
     */
    /** What playerCrossing would ask on this tile, without paying it (the hover route's costs). → gold */
    crossingFee(world, player, tile) {
        if (!world || !player || !tile || player.boardedShip) return 0;
        let fee = 0;
        if (tile.tollGate) {
            const w = Transport.state(world).works.find(x => x && x.id === tile.tollGate);
            const own = w && (w.owner === 'player' || (w.owner === _ruledId(player)));
            if (w && !own) fee += Math.max(0, Math.round(_num(w.playerToll)));
        }
        if (tile.roadCross === 'ferry') fee += Math.max(0, Math.round(_num(Transport.config().rivers.ferryFare, 2)));
        return fee;
    },

    playerCrossing(world, player, tile) {
        if (!world || !player || !tile || player.boardedShip) return 0;
        let paid = 0;
        if (tile.tollGate) {
            const st = Transport.state(world);
            const w = st.works.find(x => x && x.id === tile.tollGate);
            const own = w && (w.owner === 'player' || (w.owner === _ruledId(player)));
            const fee = w ? Math.round(_num(w.playerToll)) : 0;
            if (w && !own && fee > 0 && _num(player.gold) >= fee) {
                player.gold -= fee;
                Ledger.record(player, 'roadTolls', -fee);
                PublicWorks._payToll(world, null, w, fee);
                paid += fee;
            }
        }
        if (tile.roadCross === 'ferry') {
            const fare = Math.round(_num(Transport.config().rivers.ferryFare, 2));
            if (fare > 0 && _num(player.gold) >= fare) {
                player.gold -= fare;
                Ledger.record(player, 'roadTolls', -fare);
                // (the ferryman's fare: spent in the nearest town)
                _payTownOr(world, null, tile.q, tile.r, fare);
                paid += fare;
            }
        }
        return paid;
    },

    // ── Reading ───────────────────────────────────────────

    works(world, filter = null) {
        const st = _obj(world && world.transport);
        const list = st && Array.isArray(st.works) ? st.works.filter(Boolean) : [];
        return filter ? list.filter(filter) : list;
    },

    playerWorks(world) {
        return PublicWorks.works(world, w => w.owner === 'player');
    },

    /** Estimated toll income a day (to the player, after the crown's cut) and payback of a tolled work on a segment. */
    tollEstimate(world, player, kind, segKey) {
        const q = PublicWorks.quote(world, kind, segKey);
        if (!q.ok || !q.tollable) return null;
        const st = Transport.state(world);
        const traffic = _num(st.traffic && st.traffic[segKey]);
        const k = _kingdom(world, q.kid);
        const foreign = k && k.id !== _ruledId(player);
        const perDay = traffic * q.tollRate * (foreign ? 1 - _num(Transport.config().build.crownShare, 0.25) : 1);
        return { perDay: _r2(perDay), cost: q.cost, payback: perDay > 0 ? Math.round(q.cost / perDay) : null, traffic };
    },

    /** One line for the HUD / panels about the roads where the player stands. */
    summary(world) {
        const st = _obj(world && world.transport) || {};
        const segs = Transport.segments(world);
        const bands = { good: 0, worn: 0, ruined: 0, closed: 0 };
        for (const seg of segs) bands[Transport.band(Transport.segState(world, seg))]++;
        return { segments: segs.length, bands, works: (st.works || []).filter(w => w && w.status === 'building').length, canals: Object.keys(st.canals || {}).length, upkeep: _num(st.stats && st.stats.upkeep), tolls: _num(st.stats && st.stats.tolls) };
    },
};
