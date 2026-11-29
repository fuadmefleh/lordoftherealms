// ============================================
// BEQUESTS — coin left to a town, spent on the town
// ============================================
// A great sum given to a town — an heirless House's will, an estate that
// escheats with no crown to take it, a crown's royal grant in a House's memory
// (player/estateSettlement.js) — does not just sit in its purse. The town's
// council holds it as a trust (settlement.bequest.fund: counted coin, the
// town's coffers in systems/coinCensus.js) and spends it over the months on
// what the town can see, through the systems that already run the town:
//
//   relief     a share into the poor box (systems/townPoor.js: its dole feeds the
//              hungry poor), paid in over reliefDays; a large one endows an
//              almshouse in the House's name
//   works      the town's own works (two crews at a time): a level of a market works of one of its
//              trades (world/settlementMarket.js market.works, owner 'town'; priced
//              as data/merchantPrince.json prices a level), the trades that add the
//              most at today's stock first. Built over worksDays: the wood and stone
//              bought at the town's market at its price, the rest the builders'
//              wages, into the town's purse
//   civic      paving and walls the town's era has not yet brought it (world/
//              townEras.js paidNeeds): the high street paved, then its lanes, a
//              palisade, a palisade rebuilt in stone — up to civicShare of the
//              gift, priced in civic (wages × the town's size, stone or timber
//              at its market), built over their days; finished, the town's era
//              record lays the paving whole or raises the walls (finishPaid),
//              and the street map shows them
//   hall       the town hall, its streets and bridges mended: wood and stone from
//              its market, the rest wages
//   endowment  what is left is kept: each year endowYear of it goes half to the
//              poor box, half into the town's purse (its upkeep and repairs), until
//              it is spent down to endowFloor and the rest is given out
//
// A finished work lifts the town's happiness; the town remembers the bequest
// (systems/townMemory.js mark 'bequest': pride that fades over prideYears, its
// works listed on the mark). The coin moves from the fund into real purses
// only (the town's, the poor box); goods come out of the market's stock.
//
// State: settlement.bequest (saved with the tile). Draws no dice. Tuned in
// data/afterlife.json → bequest.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { TownMarks } from '../world/townMarks.js';
import { PlayerInventory } from '../core/inventory.js';
import { TownPoor } from './townPoor.js';
import { TownMemory } from './townMemory.js';
import { MerchantPrince } from './merchantPrince.js';
import { TownEras } from '../world/townEras.js';

const DEFAULTS = {
    minGift: 50, smallGift: 300, reliefShare: 0.15, hungryReliefShare: 0.3, reliefDays: 60, almshouseAt: 200,
    worksShare: 0.35, worksDays: 30, maxWorks: 10, crews: 2, hallShare: 0.15, hallMin: 400, hallDays: 90, matShare: 0.4,
    endowYear: 0.1, endowFloor: 20, happiness: 3, happinessMax: 85, pride: 3, prideYears: 40, daysPerYear: 120,
    civicShare: 0.3,
    civic: {
        typeMult: { village: 0.6, town: 1, city: 1.6, capital: 2.2 },
        pave_main: { label: 'the high street paved', icon: '🪨', gold: 900, need: { stone: 60 }, days: 45 },
        pave_lane: { label: 'the lanes paved', icon: '🪨', gold: 1400, need: { stone: 90 }, days: 60 },
        palisade: { label: 'a palisade raised about the town', icon: '🪵', gold: 1200, need: { wood: 120 }, days: 60 },
        stone: { label: 'the walls rebuilt in stone', icon: '🧱', gold: 3500, need: { stone: 220 }, days: 120 },
    },
};

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => _num(world && world.day);

function _settlementAt(world, q, r) {
    const t = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
    return (t && t.settlement) || null;
}

/** A good's worth at this town's stock today (its base worth × the market's scarcity). */
function _unit(s, g) {
    const base = PlayerInventory.goodValue(g);
    return base > 0 ? base * (SettlementMarket.tracks(g) ? SettlementMarket.scarcity(s, g) : 1) : 0;
}

export const Bequests = {
    config() {
        const d = DataLoader._gamedata && DataLoader._gamedata.afterlife;
        const b = _obj(d && d.bequest) || {};
        const civic = { ...DEFAULTS.civic, ...(_obj(b.civic) || {}) };
        civic.typeMult = { ...DEFAULTS.civic.typeMult, ...(_obj(civic.typeMult) || {}) };
        return { ...DEFAULTS, ...b, civic };
    },

    /** The town's trust (created on first use). */
    state(s, create = false) {
        if (!s) return null;
        if (!_obj(s.bequest)) {
            if (!create) return null;
            s.bequest = { fund: 0, endow: 0, seq: 1, gifts: [], plan: [], done: [], book: { wages: 0, goods: 0, relief: 0, town: 0 } };
        }
        const b = s.bequest;
        if (!Array.isArray(b.gifts)) b.gifts = [];
        if (!Array.isArray(b.plan)) b.plan = [];
        if (!Array.isArray(b.done)) b.done = [];
        if (!_obj(b.book)) b.book = { wages: 0, goods: 0, relief: 0, town: 0 };
        return b;
    },

    /**
     * `amount` of coin (already taken from its giver) is given to the town:
     * held in trust and planned out. info: { from (who gave it, as a phrase),
     * house (the House's name), kind ('will' | 'escheat' | 'grant') }.
     * → the gift record { id, amount, plan: [labels] }, or null (no town).
     */
    endow(world, s, amount, info = {}) {
        const a = Utils.cents(Math.max(0, _num(amount)));
        if (!s || !(a > 0)) return null;
        const C = Bequests.config();
        const b = Bequests.state(s, true);
        const day = _day(world);
        const gift = { id: b.seq++, from: info.from || 'a benefactor', house: info.house || null, kind: info.kind || 'will', amount: a, day, markId: null, works: [] };
        b.fund = _r2(_num(b.fund) + a);
        b.gifts.push(gift);
        if (b.gifts.length > 12) b.gifts.splice(0, b.gifts.length - 12);
        const plan = Bequests._plan(world, s, b, gift, a, C);
        gift.plan = plan.map(p => p.label);
        // The town remembers it (systems/townMemory.js): pride while it lasts
        if (a >= C.smallGift) {
            const m = TownMemory.mark(s, 'bequest', { from: gift.from, house: gift.house, amount: Math.round(a), gift: gift.id, works: [], pride: _num(C.pride, 3), years: _num(C.prideYears, 40) }, world);
            if (m) gift.markId = m.id;
        }
        return gift;
    },

    /** Lay out how the gift is spent: relief, the town's works, the hall, the endowment. → the projects */
    _plan(world, s, b, gift, a, C) {
        const out = [];
        const add = (p) => { const rec = { id: b.seq++, gift: gift.id, status: 'waiting', got: {}, done: 0, spent: 0, ...p }; b.plan.push(rec); out.push(rec); return rec; };
        let left = a;
        if (a < C.smallGift || s.inKind) {
            // (a small gift, or a town that trades in kind: it all goes to the poor)
            add({ kind: 'relief', label: 'alms for the poor', icon: '🥣', budget: a, left: a, days: Math.max(1, Math.round(C.reliefDays / 3)) });
            return out;
        }
        const hungry = TownPoor.hunger(s) > 0.1;
        const relief = _r2(a * (hungry ? C.hungryReliefShare : C.reliefShare));
        if (relief > 0) {
            add({ kind: 'relief', label: 'alms for the poor', icon: '🥣', budget: relief, left: relief, days: C.reliefDays });
            left = _r2(left - relief);
        }
        // The town's works: a level of the trade that adds the most here today, and the next…
        let worksBudget = Math.min(left, _r2(a * C.worksShare));
        const planned = {};
        for (const p of b.plan) if (p.kind === 'works' && p.status !== 'done') planned[p.recipe] = (planned[p.recipe] || 0) + 1;
        const kinds = MerchantPrince.kinds();
        const I = MerchantPrince.config().industry;
        for (let n = 0; n < C.maxWorks; n++) {
            let best = null;
            for (const [id, def] of Object.entries(kinds)) {
                if (!SettlementMarket.hasTrade(s, id)) continue;
                const w = SettlementMarket.works(s, id);
                // (works the player funded stay theirs: the town builds its own)
                if (w && w.owner === 'player') continue;
                const lvl = (w ? _num(w.lvl) : 0) + (planned[id] || 0);
                if (lvl >= _num(def.maxLevel, 3)) continue;
                const gold = Math.round(_num(def.gold) * Math.pow(_num(I.levelCost, 1), lvl));
                const mats = _obj(def.materials) || {};
                let matV = 0;
                for (const [g, q] of Object.entries(mats)) matV += _num(q) * _unit(s, g);
                const cost = _r2(gold + matV);
                if (cost > worksBudget) continue;
                const m = MerchantPrince.runMargin(s, id).perRun;
                if (!(m > 0)) continue;
                const score = m * _num(def.runsPerLevel, 1) / Math.max(1, cost);
                if (!best || score > best.score || (score === best.score && id < best.id)) best = { id, def, gold, mats, cost, score, lvl };
            }
            if (!best) break;
            planned[best.id] = (planned[best.id] || 0) + 1;
            add({
                kind: 'works', recipe: best.id, lvl: best.lvl + 1, label: `the ${String(best.def.name || best.id).toLowerCase()}${best.lvl > 0 ? ` enlarged (level ${best.lvl + 1})` : ''}`, icon: best.def.icon || '⚙️',
                budget: best.cost, left: best.cost, gold: best.gold, need: { ...best.mats }, days: C.worksDays,
            });
            worksBudget = _r2(worksBudget - best.cost);
            left = _r2(left - best.cost);
        }
        // Paving and walls the town's era has not brought it (world/townEras.js), as paid works
        let civic = Math.min(left, _r2(a * _num(C.civicShare, 0.3)));
        const inPlan = new Set(b.plan.filter(p => p.kind === 'civic' && p.status !== 'done').map(p => p.civic));
        for (const kind of TownEras.paidNeeds(world, s)) {
            const D = _obj(C.civic && C.civic[kind]);
            if (!D || inPlan.has(kind)) continue;
            const mult = _num((C.civic.typeMult || {})[s.type], 1);
            const gold = Math.round(_num(D.gold) * mult);
            const need = {};
            let matV = 0;
            for (const [g, q] of Object.entries(_obj(D.need) || {})) { need[g] = Math.ceil(_num(q) * mult); matV += need[g] * (_unit(s, g) || 1); }
            const cost = _r2(gold + matV);
            if (!(cost > 0) || cost > civic) continue;
            add({ kind: 'civic', civic: kind, label: D.label || kind, icon: D.icon || '🧱', budget: cost, left: cost, gold, need, days: Math.max(1, _num(D.days, 60)) });
            inPlan.add(kind);
            civic = _r2(civic - cost);
            left = _r2(left - cost);
        }
        // The hall, the streets and the bridges mended
        const hall = Math.min(left, _r2(a * C.hallShare));
        if (hall >= C.hallMin) {
            const mat = hall * C.matShare;
            const wv = _unit(s, 'wood') || 1, sv = _unit(s, 'stone') || 1;
            const need = { wood: Math.ceil(mat * 0.5 / wv), stone: Math.ceil(mat * 0.5 / sv) };
            add({ kind: 'hall', label: `${s.type === 'village' || s.type === 'hamlet' ? 'the moot hall' : 'the town hall'}, its streets and bridges mended`, icon: '🏛️', budget: hall, left: hall, gold: _r2(hall - mat), need, days: C.hallDays });
            left = _r2(left - hall);
        }
        // The rest is kept as an endowment
        if (left > 0) b.endow = _r2(_num(b.endow) + left);
        gift.endow = Math.max(0, _r2(left));
        return out;
    },

    /** The coin the trust holds for one project or the endowment, taken out of the fund. */
    _spend(b, p, want) {
        const a = Utils.centsDown(Math.max(0, Math.min(want, p ? _num(p.left) : _num(b.endow), _num(b.fund))));
        if (!(a > 0)) return 0;
        b.fund = _r2(_num(b.fund) - a);
        if (p) { p.left = _r2(_num(p.left) - a); p.spent = _r2(_num(p.spent) + a); } else b.endow = _r2(_num(b.endow) - a);
        return a;
    },

    /** Into the town's purse (a barter town keeps the coin in the trust). → paid */
    _toTown(s, b, a) {
        if (!(a > 0)) return 0;
        const paid = Economy.payTown(s, a);
        return paid;
    },

    _toPoor(world, s, b, a, gift) {
        if (!(a > 0)) return 0;
        const C = Bequests.config();
        const p = TownPoor.ensure(s);
        p.box = _r2(_num(p.box) + a);
        p.given = _r2(_num(p.given) + a);
        b.book.relief = _r2(_num(b.book.relief) + a);
        if (!p.almshouse && p.given >= C.almshouseAt) p.almshouse = { by: 'bequest', name: (gift && gift.house) || (gift && gift.from) || 'a benefactor', day: _day(world) };
        return a;
    },

    /**
     * A day of every town's trust: alms paid in, the works built, the
     * endowment's yearly gift. → { notices: [{ icon, title, text, type, q, r }] }
     */
    processDay(world, player = null) {
        const notices = [];
        if (!world || typeof world.getSettlementViews !== 'function') return { notices };
        for (const v of world.getSettlementViews()) {
            const s = _settlementAt(world, v.q, v.r);
            if (!s || !_obj(s.bequest)) continue;
            Bequests._day(world, s, Bequests.state(s), notices, player);
        }
        return { notices };
    },

    _day(world, s, b, notices, player) {
        const C = Bequests.config();
        const day = _day(world);
        if (!(_num(b.fund) > 0.004)) { b.fund = 0; b.endow = 0; b.plan = b.plan.filter(p => p.status !== 'done'); return; }
        const giftOf = (p) => b.gifts.find(g => g.id === p.gift) || null;
        // The alms, paid in day by day
        for (const p of b.plan) {
            if (p.kind !== 'relief' || p.status === 'done') continue;
            p.status = 'building';
            const a = Bequests._spend(b, p, Math.max(1, p.budget / Math.max(1, p.days)));
            Bequests._toPoor(world, s, b, a, giftOf(p));
            if (!(p.left > 0.004)) Bequests._finish(world, s, b, p, giftOf(p), notices, player, false);
        }
        // Two works at a time, in the plan's order
        const now = b.plan.filter(x => (x.kind === 'works' || x.kind === 'hall' || x.kind === 'civic') && x.status !== 'done').slice(0, Math.max(1, _num(C.crews, 2)));
        for (const p of now) Bequests._build(world, s, b, p, giftOf(p), notices, player, C, day);
        // The endowment's yearly gift, a day's share of it
        if (_num(b.endow) > 0) {
            if (b.endow < C.endowFloor) {
                Bequests._toPoor(world, s, b, Bequests._spend(b, null, b.endow), null);
            } else {
                const a = Bequests._spend(b, null, b.endow * C.endowYear / Math.max(1, C.daysPerYear));
                const half = Utils.centsDown(a / 2);
                Bequests._toPoor(world, s, b, half, null);
                const t = _r2(a - half);
                const paid = Bequests._toTown(s, b, t);
                b.book.town = _r2(_num(b.book.town) + paid);
                // (a town that takes no coin: what it would not take stays in the trust's endowment)
                if (paid < t) { b.fund = _r2(b.fund + t - paid); b.endow = _r2(b.endow + t - paid); }
            }
        }
        if (b.done.length > 16) b.done.splice(0, b.done.length - 16);
    },

    /** A day's work: the day's share of the materials bought at the market, the hands paid. */
    _build(world, s, b, p, gift, notices, player, C, day) {
        if (p.status === 'waiting') { p.status = 'building'; p.started = day; }
        const days = Math.max(1, _num(p.days, 30));
        const next = Math.min(days, _num(p.done) + 1);
        let onPace = true;
        for (const [g, n] of Object.entries(_obj(p.need) || {})) {
            const want = Math.max(0, _num(n) * next / days - _num(p.got[g]));
            if (!(want > 0.004)) continue;
            const unit = _unit(s, g);
            const afford = unit > 0 ? Math.min(want, Math.max(0, _num(p.left) - _num(p.gold) * (days - _num(p.done)) / days) / unit) : 0;
            const took = afford > 0.004 ? SettlementMarket.take(s, g, Math.round(afford * 100) / 100) : 0;
            if (took > 0) {
                const cost = Bequests._spend(b, p, took * unit);
                const paid = Bequests._toTown(s, b, cost);
                if (paid < cost) { b.fund = _r2(b.fund + cost - paid); p.left = _r2(p.left + cost - paid); p.spent = _r2(p.spent - cost + paid); }
                b.book.goods = _r2(_num(b.book.goods) + paid);
                p.got[g] = _r2(_num(p.got[g]) + took);
            }
            if (_num(p.got[g]) + 0.01 < _num(n) * next / days) onPace = false;
        }
        // The hands: a full day's wages on pace, a skeleton crew's while waiting on stone and timber
        const daily = _num(p.gold) / days;
        const wage = Bequests._spend(b, p, onPace ? daily : daily * 0.25);
        const paid = Bequests._toTown(s, b, wage);
        if (paid < wage) { b.fund = _r2(b.fund + wage - paid); p.left = _r2(p.left + wage - paid); }
        b.book.wages = _r2(_num(b.book.wages) + paid);
        if (onPace || !(_num(p.left) > 0.5)) p.done = next;
        if (p.done >= days) Bequests._finish(world, s, b, p, gift, notices, player, true);
    },

    _finish(world, s, b, p, gift, notices, player, work) {
        const C = Bequests.config();
        const day = _day(world);
        p.status = 'done';
        p.finished = day;
        // (what the project did not spend goes to the endowment)
        if (_num(p.left) > 0) { b.endow = _r2(_num(b.endow) + p.left); p.left = 0; }
        if (p.kind === 'works') {
            const w = SettlementMarket.works(s, p.recipe);
            const def = MerchantPrince.kind(p.recipe);
            if (def && (!w || w.owner !== 'player')) {
                SettlementMarket.setWorks(s, p.recipe, { lvl: (w ? _num(w.lvl) : 0) + 1, cap: _r2((w ? _num(w.cap) : 0) + _num(def.runsPerLevel, 1)), cond: 1, owner: w && w.owner ? w.owner : 'town' });
            }
        }
        // Paving laid or walls raised: the town's era record has them now (and the street map)
        if (p.kind === 'civic') TownEras.finishPaid(world, s, p.civic, gift ? (gift.house || gift.from) : null);
        if (work) {
            const h = typeof s.happiness === 'number' ? s.happiness : 50;
            if (h < C.happinessMax) s.happiness = Math.min(C.happinessMax, h + C.happiness * (p.kind === 'hall' || p.kind === 'civic' ? 1.5 : 1));
        }
        const by = gift ? (gift.house ? `the bequest of ${gift.house}` : gift.from) : 'the bequest';
        b.done.push({ label: p.label, icon: p.icon, day, by, kind: p.kind });
        if (gift) {
            if (!Array.isArray(gift.works)) gift.works = [];
            gift.works.push(p.label);
            const m = gift.markId ? TownMarks.marks(s, 'bequest').find(x => x.id === gift.markId) : null;
            if (m) { if (!Array.isArray(m.works)) m.works = []; m.works.push(p.label); }
        }
        b.plan = b.plan.filter(x => x !== p);
        if (player && Number.isFinite(player.q) && Hex.wrappingDistance(player.q, player.r, s.q, s.r, (world && world.width) || 0) <= 8) {
            const what = p.kind === 'relief' ? `${by} has filled the poor box` : `${String(p.label).replace(/^./, c => c.toUpperCase())} — paid for by ${by} — is finished`;
            notices.push({ icon: p.icon || '🏛️', title: `${s.name}: a Bequest at Work`, text: `${what}.`, type: 'success', q: s.q, r: s.r });
        }
    },

    /** For a panel: { fund, endow, gifts, building: [{ label, icon, pct, spent, budget }], done, book } or null. */
    view(s) {
        const b = s && _obj(s.bequest);
        if (!b) return null;
        return {
            fund: Math.round(_num(b.fund)), endow: Math.round(_num(b.endow)),
            gifts: b.gifts.map(g => ({ from: g.from, house: g.house, amount: Math.round(g.amount), day: g.day, works: g.works || [], plan: g.plan || [] })),
            building: b.plan.map(p => ({ label: p.label, icon: p.icon, kind: p.kind, status: p.status, pct: p.kind === 'relief' ? Math.round(100 * _num(p.spent) / Math.max(1, p.budget)) : Math.round(100 * _num(p.done) / Math.max(1, p.days)), spent: Math.round(_num(p.spent)), budget: Math.round(_num(p.budget)) })),
            done: b.done.slice(), book: { ...b.book },
        };
    },

    /** One line for a notice: "relief for the poor, the tannery, the town hall mended, an endowment of 2,000" */
    planLine(s, gift) {
        const b = s && _obj(s.bequest);
        if (!b || !gift) return '';
        const parts = b.plan.filter(p => p.gift === gift.id).map(p => p.label);
        if (_num(gift.endow) >= 1) parts.push(`an endowment of ${Utils.formatGold(Math.round(gift.endow))} crowns for its poor and its upkeep`);
        return parts.join('; ');
    },
};
