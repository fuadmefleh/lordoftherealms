// ============================================
// CHURCH DEPTH — the Church beyond your own faith
// ============================================
// What systems/holyWars.js (the sees, the ban, holy wars) and
// systems/inquisition.js (the hearings) left shallow. Data: data/churchDepth.json.
//
//   THE BAN'S WEIGHT  A ruler long under the ban (HolyWars bans):
//         - his towns defect to a faithful neighbouring realm (a real change
//           of allegiance: KingdomAI.cedeTown, the town's tiles and all);
//         - the player's own vassals, if the realm is the player's, renounce
//           their oaths (Kingship vassals: the levy refused, a grudge
//           nursed, until the ban is lifted);
//         - an AI realm that cannot buy its way out raises an ANTIPOPE: a new
//           rite, a see of its own and no schism needed (the sees are keyed
//           faith|rite, HolyWars._syncSees makes the new one next week).
//         A PERSONAL ban on the player (player.churchShut, a list of faith
//         ids, synced daily) shuts the faith's temples' rites (Devotion
//         _compute), church weddings (Betrothals.processDay waits), and the
//         town churchyard to the player's dead (Graveyards.kinQuote).
//   HOLY ORDERS  Monasteries: a founding on land (acres), brothers, a tithe
//         drawn from the town's purse and spent back into its market for the
//         brothers' keep (what is over goes to the see's coffers), a scriptorium
//         that copies books (the town's shelves rise a tier: Books.shelfTier
//         ctx.monastery; a copy may be bought) and a guest house: travellers
//         and the player may take shelter for the night. No purse of their own:
//         the order is cash-through, so the coin census is untouched.
//   RELICS  Items with a provenance trail: kept in shrines (holy sites) and
//         monasteries, venerated for a miracle's worth of devotion (standing,
//         karma, a chance of healing), bought from an order, stolen
//         (Containers theft odds; the see's grievance rises), forged (a
//         counterfeit that an order may buy unless it sees through it, and
//         may in time be exposed) and sold on.
//   ROUTES  A faith's shrines and houses chained into pilgrimage routes: walk
//         every stop and the road is done (onVisit).
//   FEASTS  A saint's day: a few days of the 120-day year for each faith; the
//         town keeping it holds a procession (ui/innerMapTownWorld.js) and
//         gives alms out of its purse to the order's poor.
//   DREAD  The lines townsfolk say under an inquisitor's hearing, a ban, a
//         feast (dreadLine, read by ui/npcDialog/helpers.js).
//
// World state on world.churchDepth, the player's on player.churchDepth (both
// saved). Randomness: hashes for the world's own choices; Utils.random for the
// player's gambles (a forgery's sale, a theft). The daily tick runs inside
// Inquisition.processDay (world tick in the afterlife: player may be null).

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Economy } from '../world/economy.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { Religion } from './religion.js';
import { Devotion } from './devotion.js';
import { HolyWars } from './holyWars.js';
import { Kingship } from './kingship.js';
import { Containers } from './containers.js';
import { Underworld } from './underworld.js';
import { ProfaneCrimes } from './profaneCrimes.js';

const YEAR = 120;
const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _arr = (v) => (Array.isArray(v) ? v : []);
const _day = (world) => Math.floor(_num(world && world.day));
const _r2 = (v) => Math.round(v * 100) / 100;
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _alive = (k) => !!(k && k.isAlive !== false);
const _key = (q, r) => `${q},${r}`;
const _seed = (world) => (world && world.generationParams && world.generationParams.seed) || 0;
function _hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
}
const _u = (world, key) => _hash(`${_seed(world)}|cd|${key}`) / 4294967296;
const _fill = (t, vars) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
const _cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function _kingdom(world, id) {
    if (!world || id == null) return null;
    if (typeof world.getKingdom === 'function') return world.getKingdom(id) || null;
    return (world.kingdoms || []).find(k => k && k.id === id) || null;
}

function _views(world) {
    return world && typeof world.getSettlementViews === 'function' ? (world.getSettlementViews() || []) : [];
}

function _settlementAt(world, q, r) {
    const t = world && typeof world.getTile === 'function' && Number.isFinite(q) ? world.getTile(q, r) : null;
    return (t && t.settlement) || null;
}

function _dist(world, a, b) {
    if (!a || !b || !Number.isFinite(a.q) || !Number.isFinite(b.q)) return Infinity;
    return Hex.wrappingDistance(a.q, a.r, b.q, b.r, (world && world.width) || 0);
}

const DEFAULTS = {
    enabled: true,
    ban: {
        defect: { afterDays: 240, chance: 0.14, maxHex: 10, minTowns: 3, cooldownDays: 240 },
        vassals: { afterDays: 90, chance: 0.35, opinionBelow: 15, refuseDays: 120, grudge: 14, maxPerWeek: 2 },
        antipope: { afterDays: 720, chance: 0.05, rite: 'antipapal', relHit: -15 },
        shut: { marriageDelayDays: 30 },
    },
    orders: { perRealm: 2, townsPerOrder: 3, foundChance: 0.2, brothers: [8, 22], land: [20, 80], tithe: 0.004, titheCap: 40, costPerBrother: 1.2, keep: 150, seeShare: 0.3, copyWeeks: 8, copyCost: 6, shelterNights: 3, shelterAlms: 2, shelterFeeds: 0.8, kinds: ['Abbey', 'Priory', 'Monastery'] },
    relics: { perSite: 1, perOrder: 1, kinds: [{ id: 'bone', name: 'a finger-bone', of: 'of {saint}', value: 120, worth: 5 }], venerateCooldown: 30, venerateFee: 3, miracleChance: 0.18, miracleHeal: 30, standing: 1.2, karma: 1.5, priceMult: 1.6, forgeCost: 60, forgeSkill: 0.04, detect: { base: 0.25, order: 0.15, perScholar: 0.02, floor: 0.05 }, sellShare: 0.5, exposeWeekly: 0.012, stealGood: 'amulet', stolenRecognised: 0.4, grievance: 12, exposedStanding: -8 },
    routes: { maxStops: 5, maxLegHex: 14, bonusStanding: 6, bonusKarma: 6, bonusRenown: 8 },
    feasts: { perFaith: 4, hours: [9, 17], procession: 4, pilgrims: 3, alms: 8 },
    saints: ['Aldwyn', 'Maren', 'Oswin'],
    lines: {},
    texts: {},
};

export const ChurchDepth = {
    // ──────────── CONFIG & STATE ────────────

    config() {
        const d = _obj(DataLoader._gamedata && DataLoader._gamedata.churchDepth) || {};
        const C = { ...DEFAULTS, ...d };
        for (const k of ['ban', 'orders', 'relics', 'routes', 'feasts']) C[k] = { ...DEFAULTS[k], ...(_obj(d[k]) || {}) };
        for (const k of ['defect', 'vassals', 'antipope', 'shut']) C.ban[k] = { ...DEFAULTS.ban[k], ...(_obj((d.ban || {})[k]) || {}) };
        C.lines = _obj(d.lines) || {};
        C.texts = _obj(d.texts) || {};
        C.saints = _arr(d.saints).length ? d.saints : DEFAULTS.saints;
        return C;
    },

    text(key, vars = {}) {
        return _fill(ChurchDepth.config().texts[key] || '', vars);
    },

    state(world) {
        const blank = () => ({ v: 1, n: 1, orders: [], relics: [], sites: null, routes: null, feasts: {}, defected: {}, antipopes: [], log: [] });
        if (!world) return blank();
        if (!_obj(world.churchDepth) || world.churchDepth.v !== 1) world.churchDepth = blank();
        const st = world.churchDepth;
        for (const k of ['orders', 'relics', 'antipopes', 'log']) if (!Array.isArray(st[k])) st[k] = [];
        if (!_obj(st.feasts)) st.feasts = {};
        if (!_obj(st.defected)) st.defected = {};
        return st;
    },

    serialize(world) {
        return world && _obj(world.churchDepth) ? JSON.parse(JSON.stringify(world.churchDepth)) : null;
    },

    restore(saved, world) {
        if (!world) return;
        world.churchDepth = _obj(saved) && saved.v === 1 ? JSON.parse(JSON.stringify(saved)) : null;
        ChurchDepth.state(world);
    },

    pstate(player) {
        if (!player) return null;
        if (!_obj(player.churchDepth)) player.churchDepth = { venerated: {}, routes: {}, sheltered: {}, copies: [], forged: 0, log: [] };
        const p = player.churchDepth;
        if (!_obj(p.venerated)) p.venerated = {};
        if (!_obj(p.routes)) p.routes = {};
        if (!_obj(p.sheltered)) p.sheltered = {};
        if (!Array.isArray(p.copies)) p.copies = [];
        if (!Array.isArray(p.log)) p.log = [];
        return p;
    },

    _log(world, text, extra = {}) {
        const st = ChurchDepth.state(world);
        st.log.unshift({ day: _day(world), text, ...extra });
        if (st.log.length > 60) st.log.length = 60;
        if (Array.isArray(world.events)) world.events.push({ text, type: 'religious', category: 'religious', ...(extra.kingdomId != null ? { kingdom: extra.kingdomId } : {}) });
    },

    _plog(player, world, text) {
        const p = ChurchDepth.pstate(player);
        if (!p) return;
        p.log.unshift({ d: _day(world), text });
        if (p.log.length > 30) p.log.length = 30;
    },

    _faithName(id) {
        const f = Religion.FAITHS[id];
        return f ? f.name : 'the faith';
    },

    // ──────────── THE BAN'S WEIGHT ────────────

    /**
     * The faiths the player is personally cast out of (player.churchShut, kept
     * in step with HolyWars each day). → the list.
     */
    syncShut(world, player) {
        if (!player) return [];
        const list = HolyWars.playerBans(player, world).filter(b => b.who === 'player').map(b => b.see.faithId);
        const uniq = [...new Set(list)];
        if (uniq.length) player.churchShut = uniq;
        else if (player.churchShut) delete player.churchShut;
        return uniq;
    },

    /** Is the player shut out of this faith's temples, weddings and churchyards? */
    shutFrom(player, faithId = null) {
        const list = player && Array.isArray(player.churchShut) ? player.churchShut : [];
        return faithId ? list.includes(faithId) : list.length > 0;
    },

    /** Weekly: what the long ban does to each ruler cast out. */
    _banWeek(world, player, day, out) {
        const B = ChurchDepth.config().ban;
        const st = ChurchDepth.state(world);
        const hw = _obj(world.holyWars);
        if (!hw || !_obj(hw.sees)) return;
        for (const see of Object.values(hw.sees)) {
            for (const who of Object.keys(see.bans || {})) {
                if (who === 'player') continue;
                const k = _kingdom(world, who);
                if (!_alive(k) || HolyWars.keyOfRealm(k) !== see.key) continue;
                const ban = see.bans[who];
                const age = day - _num(ban.since, day);
                const mine = !!(player && KingdomAI.isPlayerRuled(k));
                if (mine) ChurchDepth._vassalsRenounce(world, player, k, age, day, out);
                if (age >= _num(B.defect.afterDays)) ChurchDepth._defect(world, player, see, k, age, day, mine, out);
                if (!mine && age >= _num(B.antipope.afterDays)) ChurchDepth._antipope(world, player, see, k, age, day, out);
            }
        }
        // A ban lifted: the vassals who renounced come back to the oath
        if (player) {
            const k = KingdomAI.isPlayerRuled ? (world.kingdoms || []).find(x => _alive(x) && KingdomAI.isPlayerRuled(x)) : null;
            if (k && !HolyWars.isBanned(world, k.id)) ChurchDepth._vassalsReturn(world, player, day);
        }
        void st;
    },

    /** A town of the banned realm goes over to a faithful neighbour (never the capital, never the last towns). */
    _defect(world, player, see, k, age, day, mine, out) {
        const D = ChurchDepth.config().ban.defect;
        const st = ChurchDepth.state(world);
        if (day - _num(st.defected[k.id], -1e9) < _num(D.cooldownDays)) return null;
        if (ChurchDepth._u(world, `defect|${k.id}|${day}`) >= _num(D.chance) * (1 + Math.min(2, age / YEAR))) return null;
        const views = _views(world);
        const mineTowns = views.filter(s => s && s.kingdom === k.id && Number.isFinite(s.q));
        if (mineTowns.length < _num(D.minTowns, 3)) return null;
        const flock = HolyWars.flock(world, see.key).filter(o => o.id !== k.id && !see.bans[o.id] && !_arr(k.wars).includes(o.id) && !_arr(o.wars).includes(k.id));
        let best = null;
        for (const o of flock) {
            const theirs = views.filter(s => s && s.kingdom === o.id && Number.isFinite(s.q));
            for (const t of mineTowns) {
                if (k.capital && t.q === k.capital.q && t.r === k.capital.r) continue;
                for (const x of theirs) {
                    const d = _dist(world, t, x);
                    if (d <= _num(D.maxHex, 10) && (!best || d < best.d)) best = { d, t, o };
                }
            }
        }
        if (!best) return null;
        const s = KingdomAI.cedeTown(k, best.o, world, best.t.q, best.t.r);
        if (!s) return null;
        st.defected[k.id] = day;
        const vars = { town: s.name, faithful: best.o.name, realm: k.name };
        ChurchDepth._log(world, ChurchDepth.text(mine ? 'defectYou' : 'defect', vars), { kingdomId: k.id, town: s.name });
        if (mine && out) out.notices.push({ icon: '🏳️', title: `${s.name} Defects`, text: ChurchDepth.text('defectYou', vars), type: 'error' });
        return s;
    },

    /** The player's own vassals renounce a crown cast out. */
    _vassalsRenounce(world, player, k, age, day, out) {
        const V = ChurchDepth.config().ban.vassals;
        if (age < _num(V.afterDays)) return 0;
        const court = Kingship.court(player);
        if (!court || !Array.isArray(court.vassals)) return 0;
        let n = 0;
        for (const v of court.vassals) {
            if (n >= _num(V.maxPerWeek, 2)) break;
            if (!v || v.rebel || v.renouncedDay != null) continue;
            if (_num(v.opinion) >= _num(V.opinionBelow, 15)) continue;
            if (ChurchDepth._u(world, `vassal|${v.id}|${day}`) >= _num(V.chance, 0.35)) continue;
            v.renouncedDay = day;
            v.refusingUntil = Math.max(_num(v.refusingUntil), day + _num(V.refuseDays));
            v.grudge = _num(v.grudge) + _num(V.grudge);
            n++;
            const name = Kingship.fullName ? Kingship.fullName(v) : (v.name || 'A lord');
            const text = ChurchDepth.text('vassal', { lord: name });
            if (Kingship._log) Kingship._log(court, world, `⛪ ${text}`);
            if (out) out.notices.push({ icon: '⛪', title: 'An Oath Renounced', text, type: 'error' });
        }
        return n;
    },

    /** The ban lifted: those who renounced their oath may be won back (their grudge eased, the refusal over). */
    _vassalsReturn(world, player, day) {
        const court = Kingship.court(player);
        if (!court || !Array.isArray(court.vassals)) return 0;
        let n = 0;
        for (const v of court.vassals) {
            if (!v || v.renouncedDay == null) continue;
            v.renouncedDay = null;
            if (_num(v.refusingUntil) > day) v.refusingUntil = day;
            v.grudge = Math.max(0, _num(v.grudge) - _num(ChurchDepth.config().ban.vassals.grudge) * 0.5);
            n++;
        }
        return n;
    },

    /** An AI realm under a long ban that cannot buy its way out raises its own pontiff (no schism needed). */
    _antipope(world, player, see, k, age, day, out) {
        const A = ChurchDepth.config().ban.antipope;
        if (HolyWars.counterSee(world, see)) return false;
        if (ChurchDepth._u(world, `antipope|${k.id}|${day}`) >= _num(A.chance, 0.05)) return false;
        const price = HolyWars.banPrice(world, null, see, k.id);
        if (_num(k.treasury) >= price * 1.5) return false;
        k.religion.rite = A.rite || 'antipapal';
        k.religion.riteOf = `antipope:${see.key}:${day}`;
        delete see.bans[k.id];
        see.grievance[k.id] = 0;
        for (const o of HolyWars.flock(world, see.key)) {
            if (!o.relations) o.relations = {};
            o.relations[k.id] = Math.max(-100, _num(o.relations[k.id]) + _num(A.relHit, -15));
            if (k.relations) k.relations[o.id] = Math.max(-100, _num(k.relations[o.id]) + _num(A.relHit, -15));
        }
        const st = ChurchDepth.state(world);
        st.antipopes.push({ day, kingdomId: k.id, seeKey: see.key });
        const text = ChurchDepth.text('antipope', { realm: k.name });
        ChurchDepth._log(world, text, { kingdomId: k.id });
        if (HolyWars._log) HolyWars._log(world, { kind: 'counterPope', key: see.key, realm: k.id, text });
        if (player && out && HolyWars._playerFaith(player) === see.faithId) out.notices.push({ icon: '⛪', title: 'An Antipope', text, type: 'warning' });
        return true;
    },

    _u(world, key) {
        return _u(world, key);
    },

    // ──────────── HOLY ORDERS ────────────

    /** Does this town keep a coin purse that can be drawn on and paid into (not a bare record, not a bartering town)? */
    _keepsPurse(s) {
        return !!s && !s.inKind && Economy.townPurse(s) != null;
    },

    /** Coin paid to a town where the payer stands: its purse if it keeps one that takes coin, else the nearest town's. */
    _payHere(world, s, q, r, amount) {
        if (ChurchDepth._keepsPurse(s)) return Economy.payTown(s, amount);
        return Economy.payNearest(world, q, r, amount) ? amount : 0;
    },

    /** Orders in a realm. */
    ordersOf(world, kingdomId) {
        return ChurchDepth.state(world).orders.filter(o => o.kingdomId === kingdomId && !o.closed);
    },

    /** The order at a town, or null. */
    orderAt(world, q, r) {
        return ChurchDepth.state(world).orders.find(o => !o.closed && o.q === q && o.r === r) || null;
    },

    _saint(world, key) {
        const list = ChurchDepth.config().saints;
        return list[Math.floor(_u(world, `saint|${key}`) * list.length) % list.length];
    },

    /** Weekly: realms of a faith found houses; each house tithes, copies, shelters. */
    _ordersWeek(world, player, day, out) {
        const O = ChurchDepth.config().orders;
        const st = ChurchDepth.state(world);
        const views = _views(world);
        for (const k of world.kingdoms || []) {
            if (!_alive(k) || !k.religion || !k.religion.faithId || !Religion.FAITHS[k.religion.faithId]) continue;
            const towns = views.filter(s => s && s.kingdom === k.id && Number.isFinite(s.q) && _num(s.population) > 0);
            const want = Math.min(_num(O.perRealm, 2), Math.floor(towns.length / _num(O.townsPerOrder, 3)));
            const have = ChurchDepth.ordersOf(world, k.id);
            if (have.length >= want || _u(world, `found|${k.id}|${day}`) >= _num(O.foundChance, 0.2)) continue;
            const free = towns.filter(s => !ChurchDepth.orderAt(world, s.q, s.r) && !(k.capital && k.capital.q === s.q && k.capital.r === s.r) && ChurchDepth._keepsPurse(_settlementAt(world, s.q, s.r)));
            if (!free.length) continue;
            const s = free[Math.floor(_u(world, `site|${k.id}|${day}`) * free.length) % free.length];
            ChurchDepth._found(world, player, k, s, day, out);
        }
        for (const o of st.orders.slice()) if (!o.closed) ChurchDepth._orderWeek(world, player, o, day, out);
    },

    _found(world, player, k, s, day, out) {
        const O = ChurchDepth.config().orders;
        const st = ChurchDepth.state(world);
        const id = st.n++;
        const range = (key, [lo, hi]) => Math.round(lo + (hi - lo) * _u(world, `${key}|${id}`));
        const saint = ChurchDepth._saint(world, `order|${id}`);
        const kinds = _arr(O.kinds).length ? O.kinds : ['Abbey'];
        const kind = kinds[Math.floor(_u(world, `kind|${id}`) * kinds.length) % kinds.length];
        const order = {
            id, name: `${kind} of St ${saint}`, saint, kindName: kind, faithId: k.religion.faithId, kingdomId: k.id, q: s.q, r: s.r, town: s.name,
            founded: day, brothers: range('brothers', O.brothers), acres: range('acres', O.land), copying: null, copies: 0, shelter: 0, tithed: 0, alms: 0, closed: false,
        };
        st.orders.push(order);
        ChurchDepth._stockRelic(world, order.q, order.r, order.faithId, `order|${id}`, { holder: { t: 'order', id } });
        ChurchDepth._log(world, _cap(ChurchDepth.text('orderFounded', { order: order.name, town: s.name, acres: order.acres, brothers: order.brothers })), { kingdomId: k.id, town: s.name });
        return order;
    },

    /**
     * A week of a house: the tithe from the town's purse, the brothers' keep
     * spent back in the town's market, the rest to the see; a copy of a book.
     */
    _orderWeek(world, player, o, day, out) {
        const O = ChurchDepth.config().orders;
        const k = _kingdom(world, o.kingdomId);
        const s = _settlementAt(world, o.q, o.r);
        if (!_alive(k) || !s || s.kingdom !== o.kingdomId || (k.religion && k.religion.faithId !== o.faithId)) { o.closed = true; return; }
        // (a town that keeps no purse, or barters, can give no tithe: drawing on it would make coin from nothing)
        if (!ChurchDepth._keepsPurse(s)) return;
        // The tithe: a share of the town's purse, drawn for the house
        const purse = Math.max(0, _num(Economy.townPurse(s)));
        const due = Math.min(_num(O.titheCap), purse * _num(O.tithe));
        let held = due > 0 ? Economy.drawTown(s, due) : 0;
        o.tithed = _r2(_num(o.tithed) + held);
        // The brothers' keep, bought of the town (back into its purse)
        const keep = Math.min(held, _num(o.brothers) * _num(O.costPerBrother));
        if (keep > 0) { Economy.payTown(s, keep); held = _r2(held - keep); }
        // The scriptorium's ink, vellum and candles are the town's, too
        let copyCost = 0;
        if (o.copying) {
            copyCost = Math.min(held, _num(O.copyCost));
            if (copyCost > 0) { Economy.payTown(s, copyCost); held = _r2(held - copyCost); }
            o.copying.weeks += 1;
            if (o.copying.weeks >= _num(O.copyWeeks, 8)) { o.copies += 1; o.lastCopy = o.copying.book; o.copying = null; }
        } else if (_u(world, `copy|${o.id}|${day}`) < 0.5) {
            o.copying = { book: ChurchDepth._bookFor(world, o, day), weeks: 0 };
        }
        // What is left goes to the see
        if (held > 0) {
            const see = HolyWars.seeOfRealm(world, k);
            if (see) HolyWars.deposit(world, player, see, held, k.id);
            else Economy.payTown(s, held);
        }
        o.brothers = _clamp(_num(o.brothers) + (_u(world, `bro|${o.id}|${day}`) < 0.1 ? 1 : _u(world, `brod|${o.id}|${day}`) < 0.08 ? -1 : 0), 3, 40);
    },

    /** A book the house copies: a title from the shelves' list (data/books.json), by hash. */
    _bookFor(world, o, day) {
        const books = (DataLoader._gamedata && DataLoader._gamedata.books && DataLoader._gamedata.books.books) || [];
        if (!books.length) return null;
        return books[Math.floor(_u(world, `book|${o.id}|${day}`) * books.length) % books.length].id;
    },

    /**
     * A night's shelter at a house: a bed and a meal for an alms. The player's
     * lodging (the morning wakes them as at an inn). → { ok, text }
     */
    shelter(player, world, orderId) {
        const o = ChurchDepth.state(world).orders.find(x => x.id === orderId && !x.closed);
        if (!o) return { ok: false, text: 'There is no such house.' };
        if (player.q !== o.q || player.r !== o.r) return { ok: false, text: `The house is at ${o.town}.` };
        if (ChurchDepth.shutFrom(player, o.faithId)) return { ok: false, text: 'The porter will not open: you are under the ban of the faith.' };
        const O = ChurchDepth.config().orders;
        const p = ChurchDepth.pstate(player);
        const day = _day(world);
        const used = _num(p.sheltered[o.id] && p.sheltered[o.id].n);
        const rec = p.sheltered[o.id];
        if (rec && day - _num(rec.since) < 30 && used >= _num(O.shelterNights, 3)) return { ok: false, text: `The brothers have given you your ${O.shelterNights} nights this month.` };
        if (player.lodging) return { ok: false, text: 'You have a bed already.' };
        const alms = Math.min(_num(player.gold), _num(O.shelterAlms, 2));
        if (alms > 0) {
            player.gold = _r2(player.gold - alms);
            const s = _settlementAt(world, o.q, o.r);
            ChurchDepth._payHere(world, s, o.q, o.r, alms);
        }
        player.lodging = { id: `order:${o.id}`, name: o.name, kind: 'monastery', tier: 'common', stars: 2, night: day, services: [], own: false };
        player._restTypeOverride = 'inn';
        p.sheltered[o.id] = { n: rec && day - _num(rec.since) < 30 ? used + 1 : 1, since: rec && day - _num(rec.since) < 30 ? rec.since : day };
        o.shelter = _num(o.shelter) + 1;
        return { ok: true, text: `A brother shows you to a cell in ${o.name}: bread, pottage and a straw bed${alms > 0 ? `, for ${alms}g in the alms box` : ''}.` };
    },

    /** Buy a copy of the book the house has finished (the player may then read it anywhere). → { ok, text } */
    buyCopy(player, world, orderId) {
        const o = ChurchDepth.state(world).orders.find(x => x.id === orderId && !x.closed);
        if (!o || !o.lastCopy) return { ok: false, text: 'The scriptorium has no finished copy to sell.' };
        if (player.q !== o.q || player.r !== o.r) return { ok: false, text: `The house is at ${o.town}.` };
        const books = (DataLoader._gamedata && DataLoader._gamedata.books && DataLoader._gamedata.books.books) || [];
        const b = books.find(x => x.id === o.lastCopy);
        if (!b) return { ok: false, text: 'The copy is spoiled.' };
        const price = Math.round(30 + _num(b.tier, 1) * 25);
        if (_num(player.gold) < price) return { ok: false, text: `The copy is ${price}g; you have ${Math.floor(_num(player.gold))}g.` };
        const p = ChurchDepth.pstate(player);
        if (p.copies.includes(b.id)) return { ok: false, text: 'You own this copy already.' };
        player.gold = _r2(player.gold - price);
        const s = _settlementAt(world, o.q, o.r);
        ChurchDepth._payHere(world, s, o.q, o.r, price);
        p.copies.push(b.id);
        // (the book becomes the one at hand: Books.nextBook reads the open book anywhere)
        if (player.reading && typeof player.reading === 'object') { player.reading.current = b.id; if (player.reading.progress && player.reading.progress[b.id] == null) player.reading.progress[b.id] = 0; }
        o.lastCopy = null;
        return { ok: true, text: `You buy ${b.title} from the scriptorium of ${o.name} for ${price}g.` };
    },

    // ──────────── RELICS ────────────

    _sites(world) {
        const st = ChurchDepth.state(world);
        if (Array.isArray(st.sites)) return st.sites;
        let sites = [];
        try {
            sites = Devotion.holySites(world).map(h => ({ q: h.q, r: h.r, name: h.site.name, faithId: h.site.faithId || null }));
        } catch (e) { sites = []; }
        st.sites = sites;
        return sites;
    },

    /** Lay a relic in a place (a shrine, an order's house). → the relic */
    _stockRelic(world, q, r, faithId, key, opts = {}) {
        const R = ChurchDepth.config().relics;
        const st = ChurchDepth.state(world);
        const kinds = _arr(R.kinds);
        if (!kinds.length) return null;
        const kind = kinds[Math.floor(_u(world, `rk|${key}`) * kinds.length) % kinds.length];
        const saint = ChurchDepth._saint(world, `relic|${key}`);
        const id = `rel${st.relics.length + 1}_${_hash(`${_seed(world)}|${key}`) % 9973}`;
        const rel = {
            id, kind: kind.id, saint, faithId: faithId || null, genuine: true, forged: false, exposed: null,
            name: `${kind.name} ${_fill(kind.of || 'of {saint}', { saint: `St ${saint}` })}`,
            value: _num(kind.value, 100), worth: _num(kind.worth, 4),
            holder: opts.holder || { t: 'shrine', q, r }, q, r, forSale: false, hot: null,
            provenance: [{ day: _day(world), text: `Kept at ${opts.where || 'its shrine'} since before living memory.` }],
        };
        st.relics.push(rel);
        return rel;
    },

    /** Weekly (first time: stock the shrines). */
    _relicsInit(world) {
        const st = ChurchDepth.state(world);
        if (st.relicsInit) return;
        st.relicsInit = true;
        for (const s of ChurchDepth._sites(world)) {
            const R = ChurchDepth.config().relics;
            for (let i = 0; i < _num(R.perSite, 1); i++) ChurchDepth._stockRelic(world, s.q, s.r, s.faithId, `site|${s.q},${s.r}|${i}`, { holder: { t: 'shrine', q: s.q, r: s.r }, where: s.name });
        }
    },

    relic(world, id) {
        return ChurchDepth.state(world).relics.find(r => r.id === id) || null;
    },

    /** The relics kept at a place (a shrine or house there), not stolen or lost. */
    relicsAt(world, q, r) {
        return ChurchDepth.state(world).relics.filter(x => x.holder && (x.holder.t === 'shrine' || x.holder.t === 'order' || x.holder.t === 'fence') && x.q === q && x.r === r);
    },

    /** The relics the player carries. */
    relicsOf(world, player) {
        return player ? ChurchDepth.state(world).relics.filter(x => x.holder && x.holder.t === 'player') : [];
    },

    _where(world, rel) {
        const o = rel.holder && rel.holder.t === 'order' ? ChurchDepth.state(world).orders.find(x => x.id === rel.holder.id) : null;
        const s = _settlementAt(world, rel.q, rel.r);
        return o ? o.name : (s ? `the shrine at ${s.name}` : 'its shrine');
    },

    /**
     * Kneel before a relic (at the place it is kept): standing with its faith,
     * karma, and a chance of a miracle of healing (a genuine relic only; a
     * forgery moves the faithful just the same until it is found out).
     * → { ok, text, standing, karma, healed }
     */
    venerate(player, world, id) {
        const R = ChurchDepth.config().relics;
        const rel = ChurchDepth.relic(world, id);
        if (!rel || !rel.holder || !['shrine', 'order'].includes(rel.holder.t)) return { ok: false, text: 'There is no such relic here.' };
        if (player.q !== rel.q || player.r !== rel.r) return { ok: false, text: 'The relic is elsewhere.' };
        if (rel.exposed != null) return { ok: false, text: 'The reliquary is empty now: the relic was a forgery, and has been taken away.' };
        if (ChurchDepth.shutFrom(player, rel.faithId)) return { ok: false, text: 'The keepers bar the reliquary to you: you lie under the ban.' };
        const p = ChurchDepth.pstate(player);
        const day = _day(world);
        if (day - _num(p.venerated[rel.id], -1e9) < _num(R.venerateCooldown, 30)) return { ok: false, text: 'You knelt here not long ago; the relic has given what it had.' };
        const fee = Math.min(_num(player.gold), _num(R.venerateFee, 3));
        if (fee > 0) {
            player.gold = _r2(player.gold - fee);
            const s = _settlementAt(world, rel.q, rel.r);
            ChurchDepth._payHere(world, s, rel.q, rel.r, fee);
        }
        const creed = Devotion.creed(player);
        const match = Devotion.matchOf(creed, rel.faithId);
        const mult = (match === 'same' ? 1 : match === 'foreign' ? 0.35 : 0.6) * (rel.worth / 5);
        const standing = rel.faithId ? Devotion._addStanding(player, rel.faithId, _r2(_num(R.standing, 1.2) * mult)) : 0;
        const karma = _r2(_num(R.karma, 1.5) * mult);
        player.karma = _r2(_num(player.karma) + karma);
        let healed = 0;
        let text = `You kneel before ${rel.name}.`;
        if (rel.genuine && Utils.random() < _num(R.miracleChance, 0.18) * Math.min(2, mult + 0.3)) {
            const before = _num(player.health, 100);
            player.health = Math.min(_num(player.maxHealth, 100), before + _num(R.miracleHeal, 30));
            healed = Math.round(player.health - before);
            text = ChurchDepth.text('relicMiracle', { relic: rel.name });
            if (Devotion.raiseStat) Devotion.raiseStat(player, 'faith', 0.15);
        }
        p.venerated[rel.id] = day;
        rel.provenance.push({ day, text: 'Venerated by a pilgrim.' });
        ChurchDepth.onVisit(player, world, rel.q, rel.r);
        return { ok: true, text, standing, karma, healed };
    },

    /** The price of a relic offered for sale at its house. */
    price(rel) {
        return Math.round(_num(rel.value) * _num(ChurchDepth.config().relics.priceMult, 1.6));
    },

    /** A house sells a lesser relic now and then: mark it for sale (the cloth of a saint, the lamp). */
    _forSaleWeek(world, day) {
        for (const rel of ChurchDepth.state(world).relics) {
            if (!rel.holder || rel.holder.t !== 'order') continue;
            const sale = rel.worth <= 4 && _u(world, `sale|${rel.id}|${Math.floor(day / 28)}`) < 0.5;
            rel.forSale = sale;
        }
    },

    /**
     * Buy a relic from the house (a lesser one the brothers offer) where you
     * stand. It goes into your packs as a carried relic (systems/profaneCrimes.js
     * keeps what you carry: it may be sold, venerated or lost) with its history.
     * → { ok, text }
     */
    buy(player, world, id) {
        const rel = ChurchDepth.relic(world, id);
        if (!rel || !rel.holder || rel.holder.t !== 'order') return { ok: false, text: 'It is not for sale.' };
        if (player.q !== rel.q || player.r !== rel.r) return { ok: false, text: 'The relic is elsewhere.' };
        if (!rel.forSale) return { ok: false, text: 'The brothers will not part with it.' };
        if (ChurchDepth.shutFrom(player, rel.faithId)) return { ok: false, text: 'The porter will not hear you: you lie under the ban.' };
        const price = ChurchDepth.price(rel);
        if (_num(player.gold) < price) return { ok: false, text: `It is ${price}g; you have ${Math.floor(_num(player.gold))}g.` };
        player.gold = _r2(player.gold - price);
        const s = _settlementAt(world, rel.q, rel.r);
        ChurchDepth._payHere(world, s, rel.q, rel.r, price);
        const seller = ChurchDepth._where(world, rel);
        ChurchDepth._carry(player, world, rel, `Bought for ${price}g from ${seller}.`);
        rel.provenance.push({ day: _day(world), text: `Sold for ${price}g to a pilgrim.` });
        rel.holder = { t: 'lost' };
        rel.forSale = false;
        return { ok: true, text: `You buy ${rel.name} for ${price}g.`, price };
    },

    /** Put a relic of the world's into the player's packs as a carried relic (ProfaneCrimes' list), with its provenance. */
    _carry(player, world, rel, how) {
        const st = ProfaneCrimes.state(player);
        const id = `rl${++st.seq}`;
        const carried = {
            id, name: rel.name, faithId: rel.faithId, fake: false, from: how, day: _day(world), worth: rel.worth, saint: rel.saint, relicId: rel.id,
            provenance: [...rel.provenance.slice(-3).map(p => ({ day: p.day, text: p.text })), { day: _day(world), text: how }],
        };
        st.relics.push(carried);
        return carried;
    },

    /**
     * Steal a relic from the shrine or house where you stand. The odds are the
     * theft odds of Containers (the amulet's value); caught: the fine and the
     * record; away: it is in your packs and hot, and the see's grievance
     * rises. → { ok, caught, text }
     */
    steal(player, world, id, scene = {}) {
        const R = ChurchDepth.config().relics;
        const rel = ChurchDepth.relic(world, id);
        if (!rel || !rel.holder || !['shrine', 'order'].includes(rel.holder.t)) return { ok: false, caught: false, text: 'There is nothing to take.' };
        if (player.q !== rel.q || player.r !== rel.r) return { ok: false, caught: false, text: 'The relic is elsewhere.' };
        const s = _settlementAt(world, rel.q, rel.r);
        const where = ChurchDepth._where(world, rel);
        const ctx = { worldQ: rel.q, worldR: rel.r, q: 0, r: 0, furnitureType: 'reliquary', building: null, inSettlement: !!s, kingdom: (s && s.kingdom) || null, settlementName: s ? s.name : null, ownerName: where };
        const good = R.stealGood || 'amulet';
        const sc = { witnesses: 1, guards: 0, ownerInside: true, ...scene };
        if (Containers.caughtAt(player, ctx, good, 1, sc)) {
            const res = Containers.punishTheft(player, world, ctx, good, 1);
            ChurchDepth._grieve(player, world, rel, _num(R.grievance, 12) * 1.5);
            return { ok: false, caught: true, text: `Caught lifting ${rel.name} from ${where}! ${res.text}`, jailDays: res.jailDays };
        }
        const from = rel.holder;
        rel.provenance.push({ day: _day(world), text: `Stolen from ${where}.` });
        rel.hot = { day: _day(world), from: from.t === 'order' ? `order:${from.id}` : `shrine:${rel.q},${rel.r}` };
        rel.holder = { t: 'lost' };
        const carried = ChurchDepth._carry(player, world, rel, `Stolen from ${where}.`);
        carried.hot = true;
        Underworld.recordCrime(player, world, 'theft', { kingdom: ctx.kingdom, caught: false, scale: 2 });
        ChurchDepth._grieve(player, world, rel, _num(R.grievance, 12));
        ChurchDepth._log(world, _cap(ChurchDepth.text('relicStolen', { order: where, relic: rel.name })), { town: s ? s.name : null });
        return { ok: true, caught: false, text: `You slip ${rel.name} from ${where}. It is hot: the faithful will know it.` };
    },

    _grieve(player, world, rel, amount) {
        const see = HolyWars.see(world, HolyWars.keyOf(rel.faithId, 'orthodox')) || Object.values(HolyWars.state(world).sees).find(x => x.faithId === rel.faithId);
        if (see) HolyWars.playerGrievance(player, world, see, amount);
    },

    /**
     * Kneel with a relic you carry at a temple (or house) of its faith: the
     * relic's worth in standing and karma, once a season for that relic. A
     * forgery (ProfaneCrimes' fakes) moves the believer in proportion to its
     * quality until it is found out, but works no healing. → { ok, text, standing, karma }
     */
    venerateCarried(player, world, relicId) {
        const R = ChurchDepth.config().relics;
        const rel = ProfaneCrimes.relics(player).find(r => r.id === relicId);
        if (!rel) return { ok: false, text: 'You carry no such relic.' };
        const s = _settlementAt(world, player.q, player.r);
        const t = s ? ProfaneCrimes.templeOf(world, s) : null;
        if (!t) return { ok: false, text: 'There is no temple here to kneel in.' };
        if (ChurchDepth.shutFrom(player, t.faithId)) return { ok: false, text: 'The priests bar the door to you: you lie under the ban.' };
        if (rel.hot && rel.faithId === t.faithId) return { ok: false, text: 'The priests would know it for stolen: you keep it out of sight.' };
        const day = _day(world);
        if (day - _num(rel.venerated, -1e9) < _num(R.venerateCooldown, 30)) return { ok: false, text: 'You knelt with it not long ago.' };
        const match = rel.fake ? 'same' : Devotion.matchOf(Devotion.creed(player), rel.faithId || t.faithId);
        const mult = (match === 'same' ? 1 : match === 'foreign' ? 0.35 : 0.6) * (rel.fake ? _num(rel.quality, 0.4) : _num(rel.worth, 4) / 5);
        const standing = Devotion._addStanding(player, rel.faithId || t.faithId, _r2(_num(R.standing, 1.2) * mult));
        const karma = _r2(_num(R.karma, 1.5) * mult);
        player.karma = _r2(_num(player.karma) + karma);
        rel.venerated = day;
        if (!Array.isArray(rel.provenance)) rel.provenance = [];
        rel.provenance.push({ day, text: `Carried in prayer to the temple at ${s.name}.` });
        ChurchDepth.onVisit(player, world, s.q, s.r);
        return { ok: true, text: `You kneel in the temple at ${s.name} with ${rel.name}.`, standing, karma };
    },

    // ──────────── PILGRIMAGE ROUTES ────────────

    /** The faith's pilgrimage routes: chains of shrines and houses, nearest next. → [{ id, faithId, name, stops: [{ q, r, name }] }] */
    routes(world) {
        const st = ChurchDepth.state(world);
        if (Array.isArray(st.routes)) return st.routes;
        const R = ChurchDepth.config().routes;
        const byFaith = new Map();
        for (const s of ChurchDepth._sites(world)) {
            const f = s.faithId || 'any';
            if (!byFaith.has(f)) byFaith.set(f, []);
            byFaith.get(f).push({ q: s.q, r: s.r, name: s.name });
        }
        for (const o of st.orders) {
            if (!byFaith.has(o.faithId)) byFaith.set(o.faithId, []);
            byFaith.get(o.faithId).push({ q: o.q, r: o.r, name: o.name });
        }
        const routes = [];
        for (const [faithId, pts] of byFaith) {
            const left = pts.slice().sort((a, b) => a.q - b.q || a.r - b.r);
            let n = 0;
            while (left.length >= 2) {
                const chain = [left.shift()];
                while (chain.length < _num(R.maxStops, 5)) {
                    const last = chain[chain.length - 1];
                    let bi = -1, bd = Infinity;
                    left.forEach((p, i) => { const d = _dist(world, last, p); if (d < bd) { bd = d; bi = i; } });
                    if (bi < 0 || bd > _num(R.maxLegHex, 14)) break;
                    chain.push(left.splice(bi, 1)[0]);
                }
                if (chain.length >= 2) routes.push({ id: `${faithId}#${n++}`, faithId: faithId === 'any' ? null : faithId, name: `The ${chain[0].name} road`, stops: chain });
            }
        }
        st.routes = routes;
        return routes;
    },

    /** The player's progress on every route that has a stop at (q, r) or has been begun. */
    routeProgress(player, world) {
        const p = ChurchDepth.pstate(player);
        return ChurchDepth.routes(world).map(r => {
            const rec = p.routes[r.id] || { visited: {}, done: null };
            const n = r.stops.filter(s => rec.visited[_key(s.q, s.r)] != null).length;
            return { id: r.id, name: r.name, faithId: r.faithId, stops: r.stops, visited: n, total: r.stops.length, done: rec.done };
        }).filter(r => r.visited > 0 || r.done != null);
    },

    /** A shrine or house visited (a pilgrimage kneeled, a relic venerated): the routes through it advance; a finished road gives its bonus. → [route completed] */
    onVisit(player, world, q, r) {
        if (!player || !world) return [];
        const R = ChurchDepth.config().routes;
        const p = ChurchDepth.pstate(player);
        const day = _day(world);
        const done = [];
        for (const route of ChurchDepth.routes(world)) {
            if (!route.stops.some(s => s.q === q && s.r === r)) continue;
            const rec = p.routes[route.id] || (p.routes[route.id] = { visited: {}, done: null });
            rec.visited[_key(q, r)] = day;
            if (rec.done == null && route.stops.every(s => rec.visited[_key(s.q, s.r)] != null)) {
                rec.done = day;
                if (route.faithId) Devotion._addStanding(player, route.faithId, _num(R.bonusStanding, 6));
                player.karma = _r2(_num(player.karma) + _num(R.bonusKarma, 6));
                player.renown = Math.max(0, _num(player.renown) + _num(R.bonusRenown, 8));
                ChurchDepth._plog(player, world, `You walked the whole of ${route.name}: ${route.stops.length} stops.`);
                done.push(route);
            }
        }
        return done;
    },

    // ──────────── SAINTS' DAYS ────────────

    /** A faith's feast days: [{ day (of the 120-day year), saint }], stable once drawn. */
    feastsOf(world, faithId) {
        const st = ChurchDepth.state(world);
        if (!faithId) return [];
        if (!st.feasts[faithId]) {
            const F = ChurchDepth.config().feasts;
            const list = [];
            const used = new Set();
            for (let i = 0; i < _num(F.perFaith, 4); i++) {
                let d = Math.floor(_u(world, `feast|${faithId}|${i}`) * YEAR);
                while (used.has(d)) d = (d + 1) % YEAR;
                used.add(d);
                list.push({ day: d, saint: ChurchDepth._saint(world, `feast|${faithId}|${i}`) });
            }
            st.feasts[faithId] = list.sort((a, b) => a.day - b.day);
        }
        return st.feasts[faithId];
    },

    /** The feast a town keeps today (the faith of its realm), or null. → { faithId, saint, name, hours, order } */
    feastAt(world, q, r, day = null) {
        const s = _settlementAt(world, q, r);
        if (!s) return null;
        const k = _kingdom(world, s.kingdom);
        const faithId = k && k.religion && k.religion.faithId;
        if (!faithId || !Religion.FAITHS[faithId]) return null;
        const d = day == null ? _day(world) : day;
        const f = ChurchDepth.feastsOf(world, faithId).find(x => x.day === ((d % YEAR) + YEAR) % YEAR);
        if (!f) return null;
        const o = ChurchDepth.orderAt(world, q, r);
        const F = ChurchDepth.config().feasts;
        return { faithId, saint: f.saint, name: `the feast of St ${f.saint}`, hours: _arr(F.hours).length ? F.hours : [9, 17], order: o ? o.name : null, relic: ChurchDepth.relicsAt(world, q, r)[0] || null, bearers: _num(F.procession, 4), pilgrims: _num(F.pilgrims, 3) };
    },

    /** The next feast of the player's faith (or any), for panels: { name, in: days }. */
    nextFeast(world, faithId, day = null) {
        const d = day == null ? _day(world) : day;
        const list = ChurchDepth.feastsOf(world, faithId);
        if (!list.length) return null;
        const doy = ((d % YEAR) + YEAR) % YEAR;
        const f = list.find(x => x.day >= doy) || list[0];
        return { name: `St ${f.saint}'s day`, in: (f.day - doy + YEAR) % YEAR };
    },

    /** A feast day: the town's purse gives alms at the house's gate (coin to the poor box, real). */
    _feastDay(world, day) {
        const F = ChurchDepth.config().feasts;
        for (const o of ChurchDepth.state(world).orders) {
            if (o.closed) continue;
            const f = ChurchDepth.feastAt(world, o.q, o.r, day);
            if (!f) continue;
            const s = _settlementAt(world, o.q, o.r);
            if (!s || !ChurchDepth._keepsPurse(s)) continue;
            const give = Economy.drawTown(s, _num(F.alms, 8));
            if (give > 0) {
                if (s.poor && typeof s.poor.box === 'number') s.poor.box = _r2(s.poor.box + give);
                else Economy.payTown(s, give);
                o.alms = _r2(_num(o.alms) + give);
            }
        }
    },

    // ──────────── WHAT FOLK SAY ────────────

    /**
     * The line a townsperson says under the Church's weight: an inquisitor's
     * hearing, a fearful town, a ruler under the ban, the player cast out, a feast.
     * → { text, chance } or null
     */
    dreadLine(world, s, seed, player = null) {
        if (!world || !s) return null;
        const L = ChurchDepth.config().lines;
        const pick = (pool, tag) => {
            const list = _arr(L[pool]);
            return list.length ? list[Math.floor(_hash(`${seed}|${tag}`) / 4294967296 * list.length) % list.length] : null;
        };
        const k = _kingdom(world, s.kingdom);
        const inq = s.inquisition && _num(s.inquisition.fear) > 0 ? s.inquisition : null;
        const feast = ChurchDepth.feastAt(world, s.q, s.r);
        if (player && ChurchDepth.shutFrom(player) && _u(world, `youban|${seed}`) < 0.5) {
            const t = pick('banYou', 'by');
            if (t) return { text: t, chance: 0.5 };
        }
        const hearing = world.inquisition && Array.isArray(world.inquisition.list) && world.inquisition.list.some(i => i && i.phase === 'hearing' && i.q === s.q && i.r === s.r);
        if (inq && _num(inq.fear) >= 20) {
            const t = hearing && _u(world, `h|${seed}`) < 0.4 ? pick('hearing', 'h') : pick('fear', 'f');
            if (t) return { text: t, chance: _clamp(_num(inq.fear) / 100 + 0.2, 0.2, 0.85) };
        }
        if (k && k.church && k.church.banned) {
            const t = pick('ban', 'b');
            if (t) return { text: t, chance: 0.4 };
        }
        if (feast) {
            const t = pick('feast', 'fe');
            if (t) return { text: _fill(t, { saint: `St ${feast.saint}` }), chance: 0.5 };
        }
        return null;
    },

    /** A line for a street figure (a hearing's crowd, the accused, the procession), by pool. */
    line(pool, seed, vars = {}) {
        const list = _arr(ChurchDepth.config().lines[pool]);
        if (!list.length) return null;
        const t = list[Math.floor(_hash(String(seed)) / 4294967296 * list.length) % list.length];
        return _fill(t, vars);
    },

    // ──────────── THE DAY ────────────

    /** Each day (called from Inquisition.processDay, a world tick): the shut flags; weekly the ban's weight, the houses; a feast's alms. → { notices } */
    processDay(world, player = null) {
        const out = { notices: [] };
        const C = ChurchDepth.config();
        if (!world || C.enabled === false || !Array.isArray(world.kingdoms)) return out;
        const day = _day(world);
        if (player) ChurchDepth.syncShut(world, player);
        if (((day % 7) + 7) % 7 === 5) {
            ChurchDepth._relicsInit(world);
            ChurchDepth._ordersWeek(world, player, day, out);
            ChurchDepth._forSaleWeek(world, day);
            ChurchDepth._banWeek(world, player, day, out);
        }
        if (ChurchDepth.state(world).orders.length) ChurchDepth._feastDay(world, day);
        return out;
    },

    /** For the panel. */
    view(world, player) {
        const st = ChurchDepth.state(world);
        const here = player ? { q: player.q, r: player.r } : null;
        const o = here ? ChurchDepth.orderAt(world, here.q, here.r) : null;
        const faithId = player ? HolyWars._playerFaith(player) : null;
        return {
            shut: player ? (player.churchShut || []).slice() : [],
            order: o,
            orders: st.orders.filter(x => !x.closed),
            relicsHere: here ? ChurchDepth.relicsAt(world, here.q, here.r) : [],
            carried: ChurchDepth.relicsOf(world, player),
            routes: player ? ChurchDepth.routeProgress(player, world) : [],
            feast: here ? ChurchDepth.feastAt(world, here.q, here.r) : null,
            nextFeast: faithId ? ChurchDepth.nextFeast(world, faithId) : null,
            antipopes: st.antipopes.slice(),
            log: st.log.slice(0, 8),
        };
    },
};
