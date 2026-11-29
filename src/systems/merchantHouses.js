// ============================================
// MERCHANT HOUSES — the trading company, its factors, contracts and rivals
// ============================================
// Trade is personal until the player founds a company: buy a charter from a
// kingdom (or be granted one by a petition or royal office), put capital in,
// and the company keeps its own treasury, ledger and reputation.
//
//   - Posts and factors: a factor hired in a town runs a trading post and
//     trades there once a week by the player's standing orders (buy X below
//     P, sell Y above Q, keep N). Factors pay and are paid exactly what the
//     player would be (Trading.getAvailableGoods / buyDiscount for buying,
//     Trading.saleUnitPrice — capped by Trading.saleUnitCap against the asks
//     on the tile and next door, Ships.nearbyAsks — for selling), so a post
//     can't run a buy→sell loop. Profit comes from timing (the seasons) and
//     from moving goods between posts. Skill sets weekly volume; a dishonest
//     factor skims; the underworld can rob a post.
//   - Contracts: realms post supply contracts (food for a famished or
//     besieged town, timber for a fleet, iron for a war). The town never
//     sells the good itself or next door, so goods must be brought in by
//     convoy (caravan or ship), by hand, or from a ship's hold. Late means a
//     broken contract: reputation, and gossip.
//   - Rival houses: 3–5 NPC houses (data/merchantHouses.json) set up lazily
//     and deterministically (a hash of the world seed — no RNG), simulated
//     only once the player has a company. They bid for contracts, undercut
//     posts in their towns, lobby for monopolies (a petition at the player's
//     own holdings), slander the company, sell shares, can be bought out or
//     ruined.
//   - Monopolies: settlement.monopolies[good] = { holder, untilDay }.
//     Nobody else may trade that good there (Trading.monopolyBlock for the
//     player; factors and rivals here). Petitions grant and revoke them.
//   - Investments: shares in rival houses (dividends) and royal ventures
//     (a fleet expedition: a long wait, then a multiple or a loss).
//
// State lives on player.merchant (serialized by saveLoad). All randomness
// flows through Utils, and none is drawn until the player has a company.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Difficulty } from '../core/difficulty.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Seasons } from '../world/seasons.js';
import { PlayerEconomy, Trading } from '../player/playerEconomy.js';
import { PlayerInventory } from '../player/inventory.js';
import { Ships } from './ships.js';
import { Underworld } from './underworld.js';
import { Gossip } from './gossip.js';
import { Petitions } from './petitions.js';
import { Taxation } from './marketDynamics.js';
import { RealmWars } from './realmWars.js';
import { HoldingSieges } from './holdingSieges.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { KingdomBonuses } from '../world/kingdomState.js';
import { Quests } from './quests.js';
import { LossBook } from './lossBook.js';
import { TradePolicy } from './tradePolicy.js';
import { Guilds } from './guilds.js';
import { Names } from '../core/names.js';
// (a post's factor is one of the town's own people: systems/townsfolk.js; run time only)
import { Townsfolk } from './townsfolk.js';
import { TownJobs } from './townJobs.js';
import { Literacy } from './literacy.js';
import { FarHire } from './farHire.js';

const DEFAULT_CONFIG = {
    charter: { baseCost: 900, perSettlement: 60, maxCost: 2400, minReputation: 0 },
    found: { minCapital: 500, startReputation: 30 },
    post: { openCost: 350, foreignMult: 1.5, foreignMinReputation: -10, maxPosts: 6, capacity: 300, weeklyRent: 5, maxOrders: 4, reserveWeeks: 2 },
    factor: {
        baseWage: 5, wagePerSkill: 2, commission: 0.04, volumeBase: 30, volumePerSkill: 8, skill: [2, 9], honesty: [0.35, 1], candidates: 3,
        skimRate: 0.18, dishonestBelow: 0.7, suspicionPerSkim: 4, suspicionShown: 12,
        auditCost: 60, auditFindChance: 0.85, auditRecover: 0.5, unpaidQuitWeeks: 2,
        // Factors are townsfolk of the post's town (candidates): fit = how well suited, from
        // their station, trade and letters; honesty from their temper, ± a little of their own
        folk: {
            minAge: 20, maxAge: 66, periodDays: 14, fitScale: 10, guessJitter: 0.2, knownGuess: 0.5,
            roles: { merchant: 4, noble: 2, priest: 1, villager: 0, farmer: -1, guard: -1 },
            jobs: { merchant: 4, stallkeeper: 3, scribe: 3, innkeeper: 2, carter: 2, miller: 1, brewer: 1, tailor: 1, baker: 1 },
            masterRank: 1, letters: 2, minFit: 1,
            honestyBase: 0.66, honestyJitter: 0.18,
            honestyTraits: { kind: 0.14, generous: 0.08, stern: 0.08, stubborn: 0.04, cautious: 0.05, quiet: 0.03, witty: -0.1, bold: -0.06, curious: -0.03, jovial: -0.03 },
        },
    },
    robbery: { base: 0.03, guildTown: 0.02, perGuard: 0.006, minChance: 0.01, guildFriendRank: 2, guildFriendMult: 0.3, insiderMult: 1.5, stockLoss: [0.2, 0.5] },
    contracts: { maxBoard: 5, spawnPerWeek: [1, 2], minReputation: 10, reputationReward: 6, reputationPenalty: 10, kingdomReputation: 3, rivalBidAfter: [6, 14] },
    convoy: { hexesPerDay: 2, shipHexesPerDay: 9, feePerUnitPerDay: 0.08, minFee: 5, riskPerDay: 0.012, shipRiskPerDay: 0.006, lossShare: [0.4, 1] },
    rivals: {
        count: [3, 5], minActive: 3, weeklyReturn: [-0.035, 0.05], contestedDrag: 0.006,
        dividendShare: 0.5, capitalCap: 60000, workingPerPost: 4000, overheadShare: 0.0015, sharePremium: 1.15, sellDiscount: 0.85, ruinCapital: 400,
        expandChance: 0.2, maxPosts: 6, lobbyChance: 0.07, slanderChance: 0.12, slanderRivalry: 50,
        undercutVolume: 0.75, newcomerChance: 0.25, newcomerYears: 3,
        priceWar: { minSpend: 200, damage: [0.9, 1.5], reputationCost: 3, rivalry: 25 },
        openRivalry: 10, contractRivalry: 5,
    },
    monopoly: { lobbyBase: 600, perPopulation: 0.4, minReputation: 40, minKingdomReputation: 10, days: 120, chance: 0.55, perReputation: 0.004, ownHoldingMult: 0.5, sellVolumeBonus: 0.25, rivalBribe: [80, 220] },
    ventures: { maxOpen: 3, spawnChance: 0.3, minStake: 100, maxStakeShare: 0.1, maxStake: 4000 },
    ledgerCap: 80, newsCap: 30, weeksCap: 12,
};

const FAMINE_EVENTS = ['famine', 'drought', 'blizzard', 'plague'];
const FLOWS = ['paidIn', 'drawn'];
/** A post's running books (post.totals): what its factor sold and bought, its wages and rent, and what thieves took. */
const POST_TOTALS = ['sales', 'purchases', 'wages', 'rent', 'robbed'];
// A timed event this hard on bread counts as hunger (a saga's hoarded granaries)
const HUNGER_FOOD_PRICES = 0.2;

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _day = (world) => _num(world && world.day);
const _key = (q, r) => `${q},${r}`;
const _hash = (s) => Utils.hashStr(String(s)) >>> 0;
const _label = (id) => String(id || '').replace(/_/g, ' ');

function _deepMerge(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over || {})) {
        out[k] = (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]))
            ? _deepMerge(base[k], v) : v;
    }
    return out;
}

let _cfgCache = null;
let _cfgSrc = null;

export const MerchantHouses = {

    // ── Data ────────────────────────────────────────────────────

    data() {
        return DataLoader.merchantHouses || (DataLoader.get && DataLoader.get('merchantHouses')) || {};
    },

    /** The merged config, rebuilt only when the data object changes (a deep merge per call cost ~0.1 ms). Treat as read-only. */
    config() {
        const src = MerchantHouses.data().config || null;
        if (!_cfgCache || _cfgSrc !== src) {
            _cfgCache = _deepMerge(DEFAULT_CONFIG, src || {});
            _cfgSrc = src;
        }
        return _cfgCache;
    },

    _good(id) {
        const G = PlayerEconomy.GOODS || {};
        return G[String(id || '').toUpperCase()] || Object.values(G).find(g => g && g.id === id) || null;
    },

    goodName(id) {
        const g = MerchantHouses._good(id);
        return g ? `${g.icon || ''} ${g.name || _label(id)}`.trim() : _label(id);
    },

    // ── State ───────────────────────────────────────────────────

    /** The player's merchant record (created and backfilled on demand). */
    state(player) {
        if (!player) return null;
        let m = player.merchant;
        if (!m || typeof m !== 'object' || Array.isArray(m)) m = player.merchant = {};
        if (!Array.isArray(m.charters)) m.charters = [];
        if (m.company === undefined) m.company = null;
        if (!Array.isArray(m.rivals)) m.rivals = [];
        if (!Array.isArray(m.board)) m.board = [];
        if (!Array.isArray(m.ventures)) m.ventures = [];
        if (!Array.isArray(m.news)) m.news = [];
        if (!(m.nextId > 0)) m.nextId = 1;
        if (m.rivalsSeeded === undefined) m.rivalsSeeded = false;
        if (m.company) MerchantHouses._backfillCompany(m.company);
        for (const r of m.rivals) MerchantHouses._backfillRival(r);
        return m;
    },

    _backfillCompany(c) {
        c.capital = Math.max(0, _num(c.capital));
        c.reputation = _clamp(_num(c.reputation, 30), 0, 100);
        for (const k of ['posts', 'contracts', 'convoys', 'ledger', 'weeks']) if (!Array.isArray(c[k])) c[k] = [];
        if (!c.investments || typeof c.investments !== 'object') c.investments = {};
        if (!c.investments.shares || typeof c.investments.shares !== 'object') c.investments.shares = {};
        if (!Array.isArray(c.investments.ventures)) c.investments.ventures = [];
        if (!c.pnl || typeof c.pnl !== 'object') c.pnl = {};
        if (!c.pnl.income || typeof c.pnl.income !== 'object') c.pnl.income = {};
        if (!c.pnl.expenses || typeof c.pnl.expenses !== 'object') c.pnl.expenses = {};
        if (!c.week || typeof c.week !== 'object') c.week = { income: 0, expenses: 0 };
        if (!c.flows || typeof c.flows !== 'object') c.flows = {};
        if (!c.candidates || typeof c.candidates !== 'object') c.candidates = {};
        c.stats = { contractsDone: 0, contractsFailed: 0, robberies: 0, convoysLost: 0, robbedValue: 0, convoyLossValue: 0, ...(c.stats || {}) };
        for (const p of c.posts) {
            if (!p.stock || typeof p.stock !== 'object') p.stock = {};
            // The stock's bookings by realm (systems/tradePolicy.js: customs on the factor's sales)
            if (!p.lots || typeof p.lots !== 'object') p.lots = {};
            if (!Array.isArray(p.orders)) p.orders = [];
            p.skimmed = _num(p.skimmed);
            p.suspicion = _num(p.suspicion);
            // The post's own books since it opened (MerchantHouses.diagnosis)
            if (!p.totals || typeof p.totals !== 'object') p.totals = {};
            for (const k of POST_TOTALS) p.totals[k] = _num(p.totals[k]);
            if (p.factor === undefined) p.factor = null;
        }
        if (c.nextWeekDay == null) c.nextWeekDay = _num(c.foundedDay) + 7;
    },

    _backfillRival(r) {
        r.capital = _num(r.capital);
        r.reputation = _clamp(_num(r.reputation, 40), 0, 100);
        r.rivalry = _clamp(_num(r.rivalry), 0, 100);
        if (!Array.isArray(r.posts)) r.posts = [];
        if (!Array.isArray(r.specialty)) r.specialty = [];
        if (!r.shares || typeof r.shares !== 'object') r.shares = {};
        r.shares.player = _clamp(_num(r.shares.player), 0, 100);
        // Shares the player holds in their own name on the Bourse (systems/bourse.js)
        r.shares.purse = _clamp(_num(r.shares.purse), 0, 100);
        if (!r.status) r.status = 'active';
    },

    company(player) {
        return (player && player.merchant && player.merchant.company) || null;
    },

    hasCompany(player) {
        return !!MerchantHouses.company(player);
    },

    loadState(player) {
        if (!player) return null;
        if (player.merchant == null) { player.merchant = null; return null; }
        return MerchantHouses.state(player);
    },

    serialize(player) {
        if (!player || !player.merchant) return null;
        return JSON.parse(JSON.stringify(player.merchant));
    },

    _nextId(player, prefix) {
        const m = MerchantHouses.state(player);
        return `${prefix}${m.nextId++}`;
    },

    _news(player, world, text, icon = '⚖️') {
        const m = MerchantHouses.state(player);
        m.news.unshift({ day: _day(world), icon, text });
        const cap = MerchantHouses.config().newsCap;
        if (m.news.length > cap) m.news.length = cap;
    },

    // ── Books ───────────────────────────────────────────────────

    _book(c, world, kind, cat, amount, text) {
        const amt = Math.round(amount);
        if (!amt) return;
        c.ledger.unshift({ day: _day(world), kind, cat, amount: amt, text });
        const cap = MerchantHouses.config().ledgerCap;
        if (c.ledger.length > cap) c.ledger.length = cap;
        // Capital paid in or drawn out is the owner's, not profit or loss
        if (FLOWS.includes(cat)) { c.flows[cat] = (c.flows[cat] || 0) + amt; return; }
        const side = kind === 'income' ? c.pnl.income : c.pnl.expenses;
        side[cat] = (side[cat] || 0) + amt;
        c.week[kind] = (c.week[kind] || 0) + amt;
    },

    _credit(c, world, amount, cat, text) {
        const amt = Math.max(0, Math.floor(amount));
        c.capital += amt;
        MerchantHouses._book(c, world, 'income', cat, amt, text);
        return amt;
    },

    _debit(c, world, amount, cat, text) {
        // (never more than the company holds: what it pays out is what it had)
        const amt = Math.min(Math.max(0, Math.ceil(amount)), Math.max(0, Math.floor(_num(c.capital))));
        c.capital = Math.max(0, c.capital - amt);
        MerchantHouses._book(c, world, 'expenses', cat, amt, text);
        return amt;
    },

    // ── The company's coin and the world's ──────────────────────
    // The company's coffers (company.capital) are counted coin (systems/coinCensus.js,
    // in its charter realm): every coin it takes in comes out of a real purse and
    // every coin it pays goes into one.

    /** Coin the company pays into a town's purse (rent, wages, fees, goods bought there). → what reached it. */
    _toTown(world, s, amount, near = null) {
        const a = _num(amount);
        if (!(a > 0)) return 0;
        if (Economy.payTown(s, a)) return a;
        // (a town that keeps no coin: the nearest that does; none at all, the coin is lost)
        const at = s && Number.isFinite(s.q) ? s : near;
        if (at && Number.isFinite(at.q) && Economy.payNearest(world, at.q, at.r, a)) return a;
        MoneySupply.leak(world, -a, 'merchantCompany');
        return 0;
    },

    /**
     * Coin a town's buyers pay the company for goods sold there: `earned` to the
     * company and `duty` (already credited to the crown by TradePolicy) out of the
     * town's purse, as far as it holds them. → what the company keeps.
     */
    _fromTown(world, s, earned, duty = 0) {
        const want = Math.max(0, Math.floor(_num(earned))) + Math.max(0, Math.round(_num(duty)));
        const have = Economy.townPurse(s);
        if (have == null) return Math.max(0, Math.floor(_num(earned)));
        const paid = Economy.drawTown(s, Math.min(want, Math.floor(have)));
        const keep = Math.max(0, Math.floor(paid - Math.max(0, Math.round(_num(duty)))));
        return keep;
    },

    /** Profit and loss, all time: { income, expenses, net, byCategory }. */
    profitAndLoss(player) {
        const c = MerchantHouses.company(player);
        if (!c) return null;
        const sum = (o) => Object.values(o || {}).reduce((a, b) => a + _num(b), 0);
        const income = sum(c.pnl.income);
        const expenses = sum(c.pnl.expenses);
        return { income, expenses, net: income - expenses, incomeBy: { ...c.pnl.income }, expensesBy: { ...c.pnl.expenses } };
    },

    /**
     * Routes between the company's own posts that would pay today, best
     * first: buy `good` at one post's market, carry it to another post and
     * sell it there, after the carriage and the risk on the road. A factor
     * sells at what the player would (about 0.7 of the ask), so buying and
     * selling in one market never pays: the margin is in the carrying.
     * → [{ fromPostId, toPostId, from, to, good, unit, sale, carriage, margin, qty, profit }]
     */
    routeIdeas(player, world, { qty = 30, limit = 5, minMargin = 0.12 } = {}) {
        const c = MerchantHouses.company(player);
        if (!c || !world) return [];
        const posts = c.posts.filter(p => p.factor);
        const out = [];
        for (const a of posts) {
            const ta = world.getTile(a.q, a.r);
            if (!ta || !ta.settlement) continue;
            const goods = Trading.getAvailableGoods(ta.settlement, ta, world).filter(g => g.quantity > 10 && g.price > 2);
            for (const b of posts) {
                if (b === a) continue;
                const tb = world.getTile(b.q, b.r);
                if (!tb || !tb.settlement) continue;
                const plan = MerchantHouses.convoyPlan(player, world, a, b.q, b.r, qty);
                for (const g of goods) {
                    const unit = MerchantHouses.factorBuyUnit(player, world, ta, g.id);
                    const sale = unit ? MerchantHouses.factorSaleUnit(player, world, tb, g.id, Math.ceil(qty / 2)) : 0;
                    if (!unit || !sale) continue;
                    const carriage = plan.fee / qty + sale * plan.risk * 0.7;
                    const margin = sale - unit - carriage;
                    if (margin < Math.max(1, unit * minMargin)) continue;
                    const n = Math.min(qty, Math.floor(g.quantity));
                    out.push({
                        fromPostId: a.id, toPostId: b.id, from: a.name, to: b.name, good: g.id, unit,
                        sale: Math.round(sale * 10) / 10, carriage: Math.round(carriage * 10) / 10,
                        margin: Math.round(margin * 10) / 10, qty: n, profit: Math.round(margin * n),
                    });
                }
            }
        }
        return out.sort((x, y) => y.profit - x.profit || (x.good < y.good ? -1 : 1)).slice(0, limit);
    },

    /**
     * Why the company makes or loses money, from its books since it was
     * founded: { trading: { sales, contracts, purchases, stock, inTransit,
     * margin }, overhead: { wages, rent, posts, audits, convoys, lobbying,
     * total }, losses: { robbed, convoys, skimmed }, investments: { out, back },
     * posts: [{ id, name, weeks, sales, purchases, wages, rent, robbed,
     * skimmed, stock, verdict }], advice: [{ icon, text, tone }] } (tone
     * 'bad' | 'warn' | 'good'). Stock is valued at what it would sell for, so
     * goods bought and not yet sold are not counted as a loss.
     */
    diagnosis(player, world) {
        const c = MerchantHouses.company(player);
        if (!c) return null;
        const E = c.pnl.expenses, I = c.pnl.income;
        const stockVal = (stock) => Object.entries(stock || {}).reduce((a, [id, q]) => {
            const g = MerchantHouses._good(id);
            return a + (g ? q * g.basePrice * Trading.SELL_SHARE : 0);
        }, 0);
        const stock = Math.round(c.posts.reduce((a, p) => a + stockVal(p.stock), 0));
        const inTransit = Math.round(c.convoys.reduce((a, v) => a + stockVal({ [v.good]: v.qty }), 0));
        const trading = { sales: _num(I.sales), contracts: _num(I.contracts), purchases: _num(E.purchases), stock, inTransit };
        trading.margin = Math.round(trading.sales + trading.contracts + stock + inTransit - trading.purchases);
        const overhead = { wages: _num(E.wages) + _num(E.commission), rent: _num(E.rent), posts: _num(E.posts), audits: _num(E.audits), convoys: _num(E.convoys), lobbying: _num(E.lobbying) };
        overhead.total = Object.values(overhead).reduce((a, b) => a + b, 0);
        const losses = {
            // (older books kept robbery as an expense line)
            robbed: Math.round(_num(c.stats.robbedValue) + _num(E.robbery)),
            convoys: Math.round(_num(c.stats.convoyLossValue)),
            skimmed: Math.round(c.posts.reduce((a, p) => a + _num(p.skimmed), 0)),
        };
        const investments = {
            out: _num(E.ventures) + _num(E.shares) + _num(E.buyouts) + _num(E.priceWar),
            back: _num(I.ventures) + _num(I.shares) + _num(I.dividends),
        };
        const day = _day(world);
        const cfg = MerchantHouses.config();
        const posts = c.posts.map(p => {
            const t = p.totals || {};
            const weeks = Math.max(0, Math.floor((day - _num(p.openedDay, day)) / 7));
            const held = Math.round(stockVal(p.stock));
            let verdict = 'ok';
            if (!p.factor) verdict = 'noFactor';
            else if (!p.orders.length) verdict = 'idle';
            else if (_num(t.purchases) > 0 && _num(t.sales) === 0 && held > 0 && weeks >= 4) verdict = 'piling';
            else if (_num(t.sales) + _num(t.purchases) === 0 && weeks >= 3) verdict = 'stalled';
            return {
                id: p.id, name: p.name, weeks, sales: _num(t.sales), purchases: _num(t.purchases), wages: _num(t.wages),
                rent: _num(t.rent), robbed: _num(t.robbed), skimmed: _num(p.skimmed), stock: held, verdict,
            };
        });
        const advice = [];
        const g = (n) => `${Utils.formatGold(n)}g`;
        const sold = trading.sales + trading.contracts;
        if (sold + trading.purchases > 0 && trading.margin < 0) {
            advice.push({ icon: '⚖️', tone: 'bad', text: `The factors have bought ${g(trading.purchases)} of goods and sold ${g(sold)} (${g(stock + inTransit)} still held): they buy dearer than they sell. A factor sells at what you would, about ${Math.round(Trading.SELL_SHARE * 100)}% of the ask, so buying and selling in one market loses. Carry goods to a post or a contract that pays more.` });
        }
        const weekly = c.posts.reduce((a, p) => a + cfg.post.weeklyRent + (p.factor ? MerchantHouses.factorWage(p.factor) : 0), 0);
        if (overhead.wages + overhead.rent > 0 && trading.margin < overhead.wages + overhead.rent) {
            advice.push({ icon: '🧾', tone: trading.margin > 0 ? 'warn' : 'bad', text: `Wages and rent (${g(overhead.wages + overhead.rent)}) outrun the trading margin (${g(trading.margin)}). ${c.posts.length} post${c.posts.length === 1 ? '' : 's'} cost about ${g(weekly)} a week whether they trade or not.` });
        }
        for (const p of posts) {
            if (p.verdict === 'idle') advice.push({ icon: '💤', tone: 'warn', text: `${p.name} has no orders, so its factor's wage is pure cost. Give it a good to buy or sell, or close it.` });
            else if (p.verdict === 'piling') advice.push({ icon: '📦', tone: 'warn', text: `${p.name} buys but has sold nothing: ${g(p.stock)} of stock sits in the warehouse and draws thieves. Send it by convoy to a post that pays more.` });
            else if (p.verdict === 'stalled') advice.push({ icon: '⏸️', tone: 'warn', text: `${p.name} has not traded in ${p.weeks} weeks: its orders' prices are never met.` });
        }
        if (losses.robbed + losses.convoys > Math.max(200, sold * 0.1)) {
            advice.push({ icon: '🗝️', tone: 'warn', text: `Thieves and the road have taken ${g(losses.robbed + losses.convoys)} of stock. Keep less in the warehouses, ship by sea, or win the friendship of a thieves' guild.` });
        }
        if (losses.skimmed > 0) advice.push({ icon: '🕵️', tone: 'warn', text: `A dishonest factor has skimmed ${g(losses.skimmed)}. Audit the post or replace them.` });
        if (investments.out > 0 && investments.back < investments.out * 0.8) {
            advice.push({ icon: '⛵', tone: 'warn', text: `Ventures and shares have taken ${g(investments.out)} and returned ${g(investments.back)} so far.` });
        }
        const idea = posts.length >= 2 ? MerchantHouses.routeIdeas(player, world, { limit: 1 })[0] : null;
        if (idea) advice.push({ icon: '🧭', tone: 'good', text: `A route that pays today: buy ${MerchantHouses.goodName(idea.good)} at ${idea.from} (${Utils.formatGold(idea.unit)}g), sell it at ${idea.to} (${Utils.formatGold(idea.sale)}g), about ${Utils.formatGold(idea.margin)}g a unit after the carriage.` });
        else if (c.posts.length < 2) advice.push({ icon: '🧭', tone: 'warn', text: 'With one post the factor can only buy and sell in one market. Open a second post where prices differ and carry goods between them.' });
        if (!advice.some(a => a.tone !== 'good') && sold > 0) advice.unshift({ icon: '✅', tone: 'good', text: `The trade pays: a margin of ${g(trading.margin)} over ${g(overhead.total)} of running costs.` });
        return { trading, overhead, losses, investments, posts, advice };
    },

    /** Capital + stock at sale value + shares held. */
    companyValue(player) {
        const c = MerchantHouses.company(player);
        if (!c) return 0;
        let v = c.capital;
        for (const p of c.posts) {
            for (const [id, qty] of Object.entries(p.stock)) {
                const g = MerchantHouses._good(id);
                if (g) v += qty * g.basePrice * Trading.SELL_SHARE;
            }
        }
        for (const r of MerchantHouses.state(player).rivals) {
            if (r.status === 'active' && r.shares.player > 0) v += r.shares.player * MerchantHouses.sharePrice(r);
        }
        return Math.round(v);
    },

    // ── Prices (the player's own rules) ─────────────────────────

    /**
     * What a factor pays per unit for `goodId` on `tile` — the market's price
     * after the player's own discount there, as Trading.buyGoods charges it.
     * null when the market doesn't sell it (or a monopoly bars the company).
     */
    factorBuyUnit(player, world, tile, goodId) {
        const s = tile && tile.settlement;
        if (!s) return null;
        const holder = Economy.monopolyHolder(s, goodId, _day(world));
        if (holder && holder !== 'player') return null;
        const entry = Trading.getAvailableGoods(s, tile, world).find(g => g.id === goodId);
        if (!entry) return null;
        // (the difficulty's market prices too, as Trading.buyCost charges the purchase)
        return Math.ceil(entry.price * Math.max(0.5, 1 - Trading.buyDiscount(player, s)) * Difficulty.mult(player, 'buyPrice'));
    },

    /**
     * What a factor gets per unit selling `qty` of `goodId` on `tile` — what
     * the player would (Trading.saleUnitPrice: the season, trade bonuses, a
     * tariff, capped under the asks here and next door). 0 when it can't
     * be sold openly here.
     */
    factorSaleUnit(player, world, tile, goodId, qty = 1) {
        const s = tile && tile.settlement;
        const good = MerchantHouses._good(goodId);
        if (!s || !good || !(qty > 0)) return 0;
        const holder = Economy.monopolyHolder(s, goodId, _day(world));
        if (holder && holder !== 'player') return 0;
        const legality = Underworld.legalSaleCheck({ inventory: { [goodId]: qty } }, goodId, qty, s, world);
        if (!legality.ok) return 0;
        return Math.max(0, Trading.saleUnitPrice(player, good, s, world, legality.priceMult, qty));
    },

    /**
     * A factor's sale of up to `qty` of `held` units booked in `lots` on
     * `tile`, as the crowns and the guild allow it: an outsider's weekly cap
     * on the guild's goods (systems/guilds.js), no units from a realm under
     * embargo here, the import tariff on units bought in another realm
     * (systems/tradePolicy.js). → { n, unit, earned, check } (n 0: nothing
     * may be sold). Settle with _settleFactorSale once the sale is made.
     */
    _factorSale(player, world, tile, lots, held, goodId, qty, { cap = true } = {}) {
        const s = tile && tile.settlement;
        const none = { n: 0, unit: 0, earned: 0, check: null };
        if (!s || !(qty > 0)) return none;
        let n = Math.min(Math.floor(qty), cap ? Guilds.outsiderRoom(player, s, goodId) : Infinity);
        let check = TradePolicy.consignCheck(player, world, lots, held, s, goodId, n);
        if (!check.ok) {
            n = Math.min(n, Math.floor(held - check.embargoed + 1e-9));
            check = TradePolicy.consignCheck(player, world, lots, held, s, goodId, n);
        }
        if (!(n > 0) || !check.ok) return none;
        const unit = MerchantHouses.factorSaleUnit(player, world, tile, goodId, n) * check.mult;
        return { n, unit, earned: Math.floor(unit * n), check };
    },

    /** After a factor's sale: the duty to the crown, the bookings drawn down, the guild's toll and the outsider's cap. */
    _settleFactorSale(player, world, s, lots, goodId, sale) {
        if (!sale || !(sale.n > 0)) return 0;
        const { duty } = TradePolicy.consignSale(player, world, lots, s, goodId, sale.n, sale.earned, sale.check);
        Guilds.onSale(player, s, goodId, sale.n, sale.earned, { standing: false });
        return duty;
    },

    // ── Charters & founding ─────────────────────────────────────

    charterCost(world, kingdom) {
        const cfg = MerchantHouses.config().charter;
        const n = kingdom && world && world.getSettlementsOf ? world.getSettlementsOf(kingdom.id).length
            : ((kingdom && kingdom.settlements) || []).length;
        const base = Math.min(cfg.maxCost, Math.round(cfg.baseCost + cfg.perSettlement * n));
        // A realm under the edict of merchant charters (systems/kingship.js) sells them cheap
        const edict = KingdomBonuses.crownEffect(kingdom, 'charterCost');
        return edict ? Math.max(1, Math.round(base * Math.max(0.1, 1 + edict))) : base;
    },

    hasCharter(player, kingdomId = null) {
        const m = player && player.merchant;
        const list = (m && Array.isArray(m.charters)) ? m.charters : [];
        return kingdomId == null ? list.length > 0 : list.some(ch => ch.kingdomId === kingdomId);
    },

    /** A royal office carries the right to charter a company in its realm. */
    officeCharter(player) {
        return !!(player && player.currentTitle && player.allegiance);
    },

    canBuyCharter(player, world, tile) {
        const s = tile && tile.settlement;
        if (!s || !s.kingdom) return { ok: false, reason: 'Charters are sold at a royal town.' };
        const k = world.getKingdom ? world.getKingdom(s.kingdom) : null;
        if (!k || !k.isAlive) return { ok: false, reason: 'No crown here to grant a charter.' };
        if (MerchantHouses.hasCharter(player, k.id)) return { ok: false, reason: `You already hold a charter from ${Names.realm(k.name)}.` };
        if (RealmWars.atWarWith(player, k.id)) return { ok: false, reason: `${k.name} is at war with you.` };
        const rep = _num(player.reputation && player.reputation[k.id]);
        const cfg = MerchantHouses.config().charter;
        if (rep < cfg.minReputation) return { ok: false, reason: `${k.name} won't charter a merchant of your reputation (${rep}).` };
        const cost = MerchantHouses.charterCost(world, k);
        if (_num(player.gold) < cost) return { ok: false, reason: `A charter from ${Names.realm(k.name)} costs ${Utils.formatGold(cost)} gold.`, cost, kingdom: k };
        return { ok: true, cost, kingdom: k };
    },

    buyCharter(player, world, tile) {
        const can = MerchantHouses.canBuyCharter(player, world, tile);
        if (!can.ok) return { success: false, reason: can.reason };
        const m = MerchantHouses.state(player);
        player.gold -= can.cost;
        can.kingdom.treasury = _num(can.kingdom.treasury) + can.cost;
        m.charters.push({ kingdomId: can.kingdom.id, source: 'purchase', day: _day(world) });
        return { success: true, cost: can.cost, kingdom: can.kingdom.name };
    },

    defaultName(player) {
        const names = MerchantHouses.data().names || {};
        const a = names.companyFirst && names.companyFirst.length ? names.companyFirst : ['Golden'];
        const b = names.companySecond && names.companySecond.length ? names.companySecond : ['Company'];
        const h = _hash(`${player.name || player.lastName || 'house'}`);
        return `The ${a[h % a.length]} ${b[(h >>> 8) % b.length]}`;
    },

    canFound(player, world, capital = null) {
        if (MerchantHouses.hasCompany(player)) return { ok: false, reason: 'You already run a company.' };
        if (!MerchantHouses.hasCharter(player) && !MerchantHouses.officeCharter(player)) {
            return { ok: false, reason: 'You need a charter: buy one from a crown, earn one at court, or hold a royal office.' };
        }
        const min = MerchantHouses.config().found.minCapital;
        const cap = capital == null ? min : capital;
        if (cap < min) return { ok: false, reason: `A company needs at least ${min} gold of capital.` };
        if (_num(player.gold) < cap) return { ok: false, reason: `You don't have ${cap} gold to put in.` };
        return { ok: true, capital: cap };
    },

    /** Found the company with `capital` gold from the player's purse. */
    found(player, world, { name = null, capital = null } = {}) {
        const can = MerchantHouses.canFound(player, world, capital);
        if (!can.ok) return { success: false, reason: can.reason };
        const m = MerchantHouses.state(player);
        if (!m.charters.length && MerchantHouses.officeCharter(player)) {
            m.charters.push({ kingdomId: player.allegiance, source: 'office', day: _day(world) });
        }
        const cfg = MerchantHouses.config();
        player.gold -= can.capital;
        m.company = {
            name: (name && String(name).trim().slice(0, 40)) || MerchantHouses.defaultName(player),
            foundedDay: _day(world),
            charterKingdom: m.charters[0].kingdomId,
            capital: 0,
            reputation: cfg.found.startReputation,
            nextWeekDay: _day(world) + 7,
        };
        MerchantHouses._backfillCompany(m.company);
        MerchantHouses._book(m.company, world, 'income', 'paidIn', can.capital, 'Founding capital');
        m.company.capital = can.capital;
        MerchantHouses.ensureRivals(player, world);
        MerchantHouses._news(player, world, `${m.company.name} is chartered and opens its ledger.`, '📜');
        return { success: true, company: m.company };
    },

    /** Move gold from the purse into the company. */
    deposit(player, world, amount) {
        const c = MerchantHouses.company(player);
        const amt = Math.floor(_num(amount));
        if (!c) return { success: false, reason: 'No company.' };
        if (amt <= 0 || amt > _num(player.gold)) return { success: false, reason: 'Not enough gold.' };
        player.gold -= amt;
        c.capital += amt;
        MerchantHouses._book(c, world, 'income', 'paidIn', amt, 'Capital paid in');
        return { success: true, amount: amt };
    },

    /** Draw gold from the company to the purse. */
    withdraw(player, world, amount) {
        const c = MerchantHouses.company(player);
        const amt = Math.floor(_num(amount));
        if (!c) return { success: false, reason: 'No company.' };
        // A floated company (systems/bourse.js): the outside shareholders take their part of anything drawn
        const outside = _clamp(_num(c.float && c.float.outside), 0, 99) / 100;
        const theirs = outside > 0 ? Math.ceil(amt * outside / (1 - outside)) : 0;
        if (amt <= 0 || amt + theirs > c.capital) return { success: false, reason: theirs ? `Drawing ${Utils.formatGold(amt)}g pays the shareholders ${Utils.formatGold(theirs)}g too: the company has not that much.` : 'The company has not that much.' };
        c.capital -= amt + theirs;
        player.gold = _num(player.gold) + amt;
        // (the outside shareholders spend their part where the company trades)
        if (theirs > 0) {
            const p0 = c.posts && c.posts[0];
            const t0 = p0 && world.getTile ? world.getTile(p0.q, p0.r) : null;
            MerchantHouses._toTown(world, t0 && t0.settlement, theirs, player);
        }
        MerchantHouses._book(c, world, 'expenses', 'drawn', amt, 'Drawn by the owner');
        if (theirs) {
            c.flows.dividendsOut = _num(c.flows.dividendsOut) + theirs;
            c.ledger.unshift({ day: _day(world), kind: 'expenses', cat: 'dividendsOut', amount: theirs, text: "The shareholders' part of the owner's draw" });
        }
        return { success: true, amount: amt, toShareholders: theirs };
    },

    // ── Rival houses ────────────────────────────────────────────

    /**
     * Set up the rival houses once, deterministically from the world's seed
     * (a hash — no RNG): which houses, where they sit, their capital.
     */
    ensureRivals(player, world) {
        const m = MerchantHouses.state(player);
        if (m.rivalsSeeded || !world) return m.rivals;
        m.rivalsSeeded = true;
        const defs = (MerchantHouses.data().rivalHouses || []).slice();
        if (!defs.length) return m.rivals;
        const seed = String((world.generationParams && world.generationParams.seed) || 'world');
        const [lo, hi] = MerchantHouses.config().rivals.count;
        const n = Math.min(defs.length, lo + (_hash(`${seed}:houses`) % (hi - lo + 1)));
        defs.sort((a, b) => _hash(`${seed}:${a.id}`) - _hash(`${seed}:${b.id}`));
        const towns = MerchantHouses._towns(world);
        for (const def of defs.slice(0, n)) m.rivals.push(MerchantHouses._makeRival(def, world, towns, seed, _day(world)));
        return m.rivals;
    },

    /** Settlements a house would trade in: towns and larger (villages if that's all there is). */
    _towns(world) {
        const all = world.getSettlementViews ? world.getSettlementViews() : world.getAllSettlements();
        const big = all.filter(s => s.type && s.type !== 'village');
        return (big.length >= 3 ? big : all).map(s => ({ q: s.q, r: s.r, name: s.name, kingdom: s.kingdom }));
    },

    _makeRival(def, world, towns, seed, day) {
        const h = (k) => _hash(`${seed}:${def.id}:${k}`);
        const seat = towns.length ? towns[h('seat') % towns.length] : null;
        const [cLo, cHi] = def.capital || [2000, 5000];
        const posts = seat ? [{ q: seat.q, r: seat.r, name: seat.name }] : [];
        if (seat) {
            const near = towns.filter(t => t.q !== seat.q || t.r !== seat.r)
                .map(t => ({ ...t, d: Hex.wrappingDistance(seat.q, seat.r, t.q, t.r, world.width) }))
                .sort((a, b) => a.d - b.d || a.name.localeCompare(b.name))
                .slice(0, 1 + (h('posts') % 2));
            for (const t of near) posts.push({ q: t.q, r: t.r, name: t.name });
        }
        const rival = {
            id: def.id, name: def.name, icon: def.icon || '⚖️', temperament: def.temperament || 'cautious',
            specialty: (def.specialty || []).slice(),
            capital: cLo + (h('capital') % Math.max(1, cHi - cLo + 1)),
            reputation: 35 + (h('rep') % 30),
            seat: seat ? { q: seat.q, r: seat.r, name: seat.name } : null,
            posts, status: 'active', rivalry: 0, shares: { player: 0 }, foundedDay: day, lastProfit: 0,
        };
        MerchantHouses._backfillRival(rival);
        // (its partners put up its capital out of the purses of its seat's realm's towns, at
        // most a tenth of each, by their people — towns not yet keeping a purse, at the
        // world's making, give it in full)
        const st0 = seat && world && typeof world.getTile === 'function' ? world.getTile(seat.q, seat.r) : null;
        const home = st0 && st0.settlement;
        // (at the world's making, its first day's turn, a house that was there before the game
        // began has its capital already — part of the world's opening coin, as the towns' first
        // purses are, booked so the census closes: drawn from the purses the towns opened that
        // morning, a realm's capital paid a quarter of its coin on day one)
        if (home && !home.inKind && _day(world) <= 2 && (Economy.initSettlement(home), Economy.townPurse(home)) > 0) {
            MoneySupply.leak(world, rival.capital, 'endowment');
        } else if (home && Economy.townPurse(home) != null) {
            const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
            const list = [];
            for (const v of views) {
                const t = world.getTile(v.q, v.r);
                const s2 = t && t.settlement;
                if (s2 && (s2 === home || (home.kingdom != null && s2.kingdom === home.kingdom)) && Economy.townPurse(s2) != null) list.push({ settlement: s2, weight: Math.max(1, _num(s2.population)) });
            }
            rival.capital = Math.floor(_num(Economy.drawTowns(list, rival.capital, 0.1).paid));
        }
        return rival;
    },

    rivals(player) {
        return (player && player.merchant && player.merchant.rivals) || [];
    },

    activeRivals(player) {
        return MerchantHouses.rivals(player).filter(r => r.status === 'active');
    },

    getRival(player, id) {
        return MerchantHouses.rivals(player).find(r => r.id === id) || null;
    },

    temperament(rival) {
        const t = (MerchantHouses.data().temperaments || {})[rival && rival.temperament] || {};
        return { returnBias: 0, expand: 1, lobby: 1, slander: 1, bid: 1, ...t };
    },

    sharePrice(rival) {
        return Math.max(1, _num(rival && rival.capital) / 100);
    },

    rivalsAt(player, q, r) {
        return MerchantHouses.activeRivals(player).filter(rv => rv.posts.some(p => p.q === q && p.r === r));
    },

    // ── Posts & factors ─────────────────────────────────────────

    postAt(player, q, r) {
        const c = MerchantHouses.company(player);
        return c ? c.posts.find(p => p.q === q && p.r === r) || null : null;
    },

    getPost(player, postId) {
        const c = MerchantHouses.company(player);
        return c ? c.posts.find(p => p.id === postId) || null : null;
    },

    stockTotal(post) {
        return Object.values((post && post.stock) || {}).reduce((a, b) => a + _num(b), 0);
    },

    factorWage(factor) {
        const f = MerchantHouses.config().factor;
        return Math.round(f.baseWage + f.wagePerSkill * _num(factor && factor.skill));
    },

    factorVolume(factor) {
        const f = MerchantHouses.config().factor;
        return Math.round(f.volumeBase + f.volumePerSkill * _num(factor && factor.skill));
    },

    /** What people say about a candidate's honesty (a guess, not the truth). */
    reference(factor) {
        const v = _num(factor && factor.honestyGuess, 0.5);
        if (v >= 0.85) return { label: 'spotless references', color: '#7fd07f' };
        if (v >= 0.65) return { label: 'well spoken of', color: '#c8d07f' };
        if (v >= 0.45) return { label: 'mixed references', color: '#e0b060' };
        return { label: 'a doubtful past', color: '#e08080' };
    },

    postCost(player, world, tile) {
        const c = MerchantHouses.company(player);
        const cfg = MerchantHouses.config().post;
        const s = tile && tile.settlement;
        const foreign = !!(c && s && s.kingdom && s.kingdom !== c.charterKingdom && !MerchantHouses.hasCharter(player, s.kingdom));
        return { cost: Math.round(cfg.openCost * (foreign ? cfg.foreignMult : 1)), foreign };
    },

    /** The folk uids of the company's factors (no one serves two posts). */
    _factorUids(player) {
        const c = MerchantHouses.company(player);
        const out = new Set();
        for (const p of (c && c.posts) || []) if (p.factor && p.factor.folkUid) out.add(p.factor.folkUid);
        return out;
    },

    /** The roster record behind a hired factor → { folk, p } or null (dead, gone, or an invented one). */
    factorPerson(world, factor) {
        if (!factor || !factor.home) return null;
        const r = FarHire.person(world, factor.home);
        return r && r.p && Townsfolk.isHere(r.p) ? { folk: r.at.folk, p: r.p } : null;
    },

    /**
     * Coin the company pays its factor (a wage, a commission, what he skims):
     * into his own purse when he is one of the town's people, else the town's.
     */
    _toFactor(world, s, factor, amount) {
        const a = _num(amount);
        if (!(a > 0)) return 0;
        const who = MerchantHouses.factorPerson(world, factor);
        if (!who) return MerchantHouses._toTown(world, s, a);
        Townsfolk.purse(who.folk, who.p, world);
        who.p.purse = Math.round((_num(who.p.purse) + a) * 100) / 100;
        return a;
    },

    /**
     * Townsfolk of the post's town who could keep its books, this fortnight:
     * merchants, clerks and the lettered, best suited first (a hash of the
     * person and the fortnight orders the near-equal) → [factor] or null (no roster).
     */
    _folkCandidates(player, world, tile, c) {
        const s = tile.settlement;
        let folk = s.folk;
        if (!folk || !Array.isArray(folk.people)) {
            try { folk = s.folk = Townsfolk.seed(s, world, { q: tile.q, r: tile.r }); } catch (e) { folk = null; }
        }
        if (!folk || !Array.isArray(folk.people)) return null;
        if (!Number.isFinite(folk.q)) { folk.q = tile.q; folk.r = tile.r; }
        const day = _day(world);
        try { TownJobs.ensure(folk, s, world, day); } catch (e) { /* no trades yet */ }
        try { Literacy.seedFolk(world, s, day); } catch (e) { /* letters unknown */ }
        const f = MerchantHouses.config().factor;
        const F = f.folk || {};
        const period = Math.floor(day / Math.max(1, _num(F.periodDays, 14)));
        const taken = MerchantHouses._factorUids(player);
        const seed = (world && world.generationParams && world.generationParams.seed) || 1;
        const readAt = _num(Literacy.config().readAt, 40);
        const busy = FarHire.serving(world, player, 'factor');
        const pool = [];
        for (const p of Townsfolk.residents(folk)) {
            if (p.role === 'child' || p.role === 'beggar' || p.farCall || p.wedHouse || busy(p, folk)) continue;
            const age = Townsfolk.age(p, day);
            if (age < _num(F.minAge, 20) || age > _num(F.maxAge, 66)) continue;
            const uid = `${folk.q},${folk.r}#${p.id}`;
            if (taken.has(uid)) continue;
            const lv = Literacy.personLevel(p);
            const reads = lv == null ? ['merchant', 'priest', 'noble'].includes(p.role) : lv >= readAt;
            let fit = _num((F.roles || {})[p.retired || p.role]);
            if (p.job && p.job.id) fit += _num((F.jobs || {})[p.job.id]);
            if (p.job && p.job.rank === 'master') fit += _num(F.masterRank, 1);
            if (reads) fit += _num(F.letters, 2);
            if (fit < _num(F.minFit, 1)) continue;
            const u = (_hash(`${seed}|factor|${uid}|${period}`) % 1000) / 1000;
            pool.push({ p, uid, fit, reads, lv, order: fit + u * 2 });
        }
        pool.sort((a, b) => b.order - a.order || a.p.id - b.p.id);
        const list = [];
        for (const x of pool.slice(0, f.candidates)) {
            const { p, uid } = x;
            // Skill: how suited, and a little of their own
            const own = (_hash(`${seed}|factorSkill|${uid}`) % 1000) / 1000;
            const lo = _num(f.skill[0], 2), hi = _num(f.skill[1], 9);
            const skill = Math.round(_clamp(lo + (hi - lo) * _clamp(x.fit / Math.max(1, _num(F.fitScale, 10)), 0, 1) + (own - 0.5) * 2, lo, hi));
            // Honesty: their temper, and their own (a hash of the person: the same man is the same man next fortnight)
            let honesty = _num(F.honestyBase, 0.66);
            for (const t of p.traits || []) honesty += _num((F.honestyTraits || {})[t]);
            honesty += ((_hash(`${seed}|factorHonest|${uid}`) % 1000) / 1000 - 0.5) * 2 * _num(F.honestyJitter, 0.18);
            honesty = Math.round(_clamp(honesty, _num(f.honesty[0], 0.35), _num(f.honesty[1], 1)) * 100) / 100;
            // Word around town: honest men are mostly spoken well of, and not always (less wrong of one the player knows)
            const known = (p.mem && p.mem.timesSpoken) || 0;
            const j = _num(F.guessJitter, 0.2) * (known > 0 ? _num(F.knownGuess, 0.5) : 1);
            const noise = ((_hash(`${seed}|factorWord|${uid}|${period}`) % 1000) / 1000 - 0.5) * 2 * j;
            const fac = {
                name: Townsfolk.name(p), skill, honesty,
                honestyGuess: _clamp(honesty + noise + (c.reputation - 50) / 500, 0, 1),
                folkUid: uid, home: { q: folk.q, r: folk.r, pid: p.id, town: s.name },
                role: Townsfolk.roleTitle(p), age: Townsfolk.age(p, day), lettered: !!x.reads,
            };
            fac.wage = MerchantHouses.factorWage(fac);
            list.push(fac);
        }
        return list;
    },

    /** Factors looking for work here this fortnight (the town's own people; drawn once, then kept). */
    candidates(player, world, tile) {
        const c = MerchantHouses.company(player);
        if (!c || !tile || !tile.settlement) return [];
        const key = _key(tile.q, tile.r);
        const day = _day(world);
        const cached = c.candidates[key];
        if (cached && day - cached.day < 14 && cached.list.length) {
            // (less any taken into another of the player's posts since the list was drawn)
            const busy = FarHire.serving(world, player, 'factor');
            const free = cached.list.filter(fac => {
                if (!fac.folkUid) return true;
                const who = MerchantHouses.factorPerson(world, fac);
                return !who || !busy(who.p, fac.home);
            });
            if (free.length) return free.length === cached.list.length ? cached.list : free;
            delete c.candidates[key];
        }
        const f = MerchantHouses.config().factor;
        const folkList = MerchantHouses._folkCandidates(player, world, tile, c);
        if (folkList && folkList.length) {
            c.candidates[key] = { day, list: folkList };
            return folkList;
        }
        // (a town with no roster to draw on: strangers, as before)
        const names = MerchantHouses.data().names || {};
        const given = names.factorGiven && names.factorGiven.length ? names.factorGiven : ['Factor'];
        const family = names.factorFamily && names.factorFamily.length ? names.factorFamily : [''];
        const list = [];
        for (let i = 0; i < f.candidates; i++) {
            const honesty = Math.round(Utils.randFloat(f.honesty[0], f.honesty[1]) * 100) / 100;
            const fac = {
                name: `${Utils.randPick(given)} ${Utils.randPick(family)}`.trim(),
                skill: Utils.randInt(f.skill[0], f.skill[1]),
                honesty,
                // Word around town: honest men are mostly spoken well of, and not always
                honestyGuess: _clamp(honesty + Utils.randFloat(-0.2, 0.2) + (c.reputation - 50) / 500, 0, 1),
            };
            fac.wage = MerchantHouses.factorWage(fac);
            list.push(fac);
        }
        c.candidates[key] = { day, list };
        return list;
    },

    canOpenPost(player, world, tile) {
        const c = MerchantHouses.company(player);
        if (!c) return { ok: false, reason: 'Found a company first.' };
        const s = tile && tile.settlement;
        if (!s) return { ok: false, reason: 'Posts stand in towns.' };
        if (MerchantHouses.postAt(player, tile.q, tile.r)) return { ok: false, reason: 'The company already has a post here.' };
        const cfg = MerchantHouses.config().post;
        if (c.posts.length >= cfg.maxPosts) return { ok: false, reason: `The company can run at most ${cfg.maxPosts} posts.` };
        if (s.kingdom && RealmWars.atWarWith(player, s.kingdom)) return { ok: false, reason: 'This realm is at war with you.' };
        const { cost, foreign } = MerchantHouses.postCost(player, world, tile);
        if (foreign && _num(player.reputation && player.reputation[s.kingdom]) < cfg.foreignMinReputation) {
            return { ok: false, reason: 'This realm distrusts you too much to license a foreign post.' };
        }
        if (c.capital < cost) return { ok: false, reason: `Opening a post here costs ${cost} gold of company capital.`, cost };
        return { ok: true, cost, foreign };
    },

    openPost(player, world, tile, candidateIdx = 0) {
        const can = MerchantHouses.canOpenPost(player, world, tile);
        if (!can.ok) return { success: false, reason: can.reason };
        const c = MerchantHouses.company(player);
        const list = MerchantHouses.candidates(player, world, tile);
        const factor = list[candidateIdx] || list[0];
        if (!factor) return { success: false, reason: 'Nobody here will work for you.' };
        if (factor.folkUid && (MerchantHouses._factorUids(player).has(factor.folkUid) || !MerchantHouses.factorPerson(world, factor))) {
            delete c.candidates[_key(tile.q, tile.r)];
            return { success: false, reason: `${factor.name} is no longer to be had.` };
        }
        // (the licence, the lease and the fitting-out: into the town's purse)
        MerchantHouses._toTown(world, tile.settlement, MerchantHouses._debit(c, world, can.cost, 'posts', `Post opened at ${tile.settlement.name}${can.foreign ? ' (foreign licence)' : ''}`));
        const post = {
            id: MerchantHouses._nextId(player, 'post'),
            q: tile.q, r: tile.r, name: tile.settlement.name, kingdom: tile.settlement.kingdom || null,
            openedDay: _day(world),
            factor: { ...factor, hiredDay: _day(world), unpaid: 0 },
            stock: {}, lots: {}, orders: [], skimmed: 0, suspicion: 0, lastWeek: null,
            totals: { sales: 0, purchases: 0, wages: 0, rent: 0, robbed: 0 },
        };
        c.posts.push(post);
        delete c.candidates[_key(tile.q, tile.r)];
        // Moving into a rival's town is a declaration
        for (const r of MerchantHouses.rivalsAt(player, tile.q, tile.r)) {
            r.rivalry = _clamp(r.rivalry + MerchantHouses.config().rivals.openRivalry, 0, 100);
        }
        return { success: true, post };
    },

    replaceFactor(player, world, postId, candidateIdx = 0) {
        const post = MerchantHouses.getPost(player, postId);
        if (!post) return { success: false, reason: 'No such post.' };
        const tile = world.getTile(post.q, post.r);
        const list = MerchantHouses.candidates(player, world, tile);
        const factor = list[candidateIdx];
        if (!factor) return { success: false, reason: 'No such candidate.' };
        if (factor.folkUid && (MerchantHouses._factorUids(player).has(factor.folkUid) || !MerchantHouses.factorPerson(world, factor))) {
            delete MerchantHouses.company(player).candidates[_key(post.q, post.r)];
            return { success: false, reason: `${factor.name} is no longer to be had.` };
        }
        const old = post.factor;
        post.factor = { ...factor, hiredDay: _day(world), unpaid: 0 };
        post.suspicion = 0;
        delete MerchantHouses.company(player).candidates[_key(post.q, post.r)];
        return { success: true, factor: post.factor, dismissed: old ? old.name : null };
    },

    /** Close a post: its stock is sold off here at today's prices. */
    closePost(player, world, postId) {
        const c = MerchantHouses.company(player);
        const post = MerchantHouses.getPost(player, postId);
        if (!c || !post) return { success: false, reason: 'No such post.' };
        const tile = world.getTile(post.q, post.r);
        let earned = 0;
        for (const [id, qty] of Object.entries(post.stock)) {
            if (!(qty > 0)) continue;
            // A clearance sale: the guild takes its toll but sets no cap; goods under embargo here are let go
            const sale = MerchantHouses._factorSale(player, world, tile, post.lots, qty, id, qty, { cap: false });
            if (!(sale.n > 0)) continue;
            const duty = MerchantHouses._settleFactorSale(player, world, tile.settlement, post.lots, id, sale);
            // (the town's buyers pay for it out of its purse)
            earned += MerchantHouses._fromTown(world, tile.settlement, sale.earned, duty);
        }
        if (earned > 0) MerchantHouses._credit(c, world, earned, 'sales', `Stock sold off closing ${post.name}`);
        c.posts = c.posts.filter(p => p !== post);
        return { success: true, earned };
    },

    /** Standing order: { good, buyBelow, buyQty, sellAbove, sellQty, keep }. */
    setOrder(player, postId, order) {
        const post = MerchantHouses.getPost(player, postId);
        if (!post) return { success: false, reason: 'No such post.' };
        const good = MerchantHouses._good(order && order.good);
        if (!good) return { success: false, reason: 'Unknown good.' };
        const n = (v) => Math.max(0, Math.floor(_num(Number(v))));
        const clean = {
            good: good.id,
            buyBelow: n(order.buyBelow), buyQty: n(order.buyQty),
            sellAbove: Math.max(1, n(order.sellAbove)), sellQty: n(order.sellQty),
            keep: n(order.keep),
        };
        const i = post.orders.findIndex(o => o.good === good.id);
        if (i >= 0) post.orders[i] = clean;
        else {
            if (post.orders.length >= MerchantHouses.config().post.maxOrders) return { success: false, reason: 'This factor already handles as many goods as he can.' };
            post.orders.push(clean);
        }
        return { success: true, order: clean };
    },

    removeOrder(player, postId, goodId) {
        const post = MerchantHouses.getPost(player, postId);
        if (!post) return { success: false, reason: 'No such post.' };
        post.orders = post.orders.filter(o => o.good !== goodId);
        return { success: true };
    },

    /** Go over a post's books: a skimming factor is likely found out. */
    audit(player, world, postId) {
        const c = MerchantHouses.company(player);
        const post = MerchantHouses.getPost(player, postId);
        if (!c || !post) return { success: false, reason: 'No such post.' };
        const f = MerchantHouses.config().factor;
        if (c.capital < f.auditCost) return { success: false, reason: `An audit costs ${Utils.formatGold(f.auditCost)} gold.` };
        const auditTile = world.getTile(post.q, post.r);
        const auditTown = auditTile && auditTile.settlement;
        // (the clerks who go over the books are paid in the post's town)
        MerchantHouses._toTown(world, auditTown, MerchantHouses._debit(c, world, f.auditCost, 'audits', `Audit of ${post.name}`));
        if (post.skimmed > 0 && Utils.random() < f.auditFindChance) {
            const found = post.skimmed;
            // (clawed back from the factor: out of his own purse as far as it goes; what he spent in the town, out of its purse)
            const want = Math.floor(found * f.auditRecover);
            const who = MerchantHouses.factorPerson(world, post.factor);
            let fromHim = 0;
            if (who) {
                Townsfolk.purse(who.folk, who.p, world);
                fromHim = Math.max(0, Math.min(want, Math.floor(_num(who.p.purse))));
                who.p.purse = Math.round((_num(who.p.purse) - fromHim) * 100) / 100;
            }
            const recovered = MerchantHouses._credit(c, world, fromHim + MerchantHouses._fromTown(world, auditTown, want - fromHim), 'recovered', `Recovered from ${post.factor ? post.factor.name : 'the factor'}`);
            post.skimmed = 0;
            post.suspicion = 0;
            if (post.factor) post.factor.caught = true;
            return { success: true, found, recovered, text: `The books don't balance: ${post.factor ? post.factor.name : 'the factor'} has skimmed ${Utils.formatGold(found)} gold. ${recovered} is clawed back.` };
        }
        post.suspicion = 0;
        return { success: true, found: 0, recovered: 0, text: 'The books are in order — as far as the auditors can tell.' };
    },

    /** Take goods from a post into the packs (the player must be there). */
    withdrawStock(player, world, postId, goodId, qty) {
        const post = MerchantHouses.getPost(player, postId);
        if (!post) return { success: false, reason: 'No such post.' };
        if (player.q !== post.q || player.r !== post.r) return { success: false, reason: `You must be at ${post.name}.` };
        const n = Math.min(Math.floor(_num(qty)), _num(post.stock[goodId]));
        if (n <= 0) return { success: false, reason: 'None in the warehouse.' };
        if (!PlayerInventory.canAdd(player, goodId)) return { success: false, reason: PlayerInventory.fullMessage(player) };
        PlayerInventory.addItem(player, goodId, n);
        post.stock[goodId] -= n;
        if (post.stock[goodId] <= 0) delete post.stock[goodId];
        return { success: true, qty: n };
    },

    /** Put goods from the packs into a post's warehouse (not stolen ones). */
    depositStock(player, world, postId, goodId, qty) {
        const post = MerchantHouses.getPost(player, postId);
        if (!post) return { success: false, reason: 'No such post.' };
        if (player.q !== post.q || player.r !== post.r) return { success: false, reason: `You must be at ${post.name}.` };
        if (!MerchantHouses._good(goodId)) return { success: false, reason: 'The factor only deals in trade goods.' };
        const have = _num(player.inventory && player.inventory[goodId]) - Underworld.hotQty(player, goodId, _day(world));
        const room = MerchantHouses.config().post.capacity - MerchantHouses.stockTotal(post);
        const n = Math.min(Math.floor(_num(qty)), have, room);
        if (n <= 0) return { success: false, reason: have <= 0 ? 'Nothing (clean) to deposit.' : 'The warehouse is full.' };
        player.inventory[goodId] -= n;
        if (player.inventory[goodId] <= 0) delete player.inventory[goodId];
        post.stock[goodId] = _num(post.stock[goodId]) + n;
        return { success: true, qty: n };
    },

    // ── Monopolies ──────────────────────────────────────────────

    _setMonopoly(settlement, goodId, holder, holderName, day, days) {
        if (!settlement.monopolies) settlement.monopolies = {};
        settlement.monopolies[goodId] = { holder, holderName, sinceDay: day, untilDay: days ? day + days : null };
    },

    /** Drop monopolies that ran out or whose holder is gone. Deterministic; no RNG. */
    expireMonopolies(player, world) {
        const day = _day(world);
        const gone = new Set(MerchantHouses.rivals(player).filter(r => r.status !== 'active').map(r => r.id));
        const views = world.getSettlementViews ? world.getSettlementViews() : [];
        let n = 0;
        for (const s of views) {
            if (!s.monopolies) continue;
            for (const [good, mono] of Object.entries(s.monopolies)) {
                const lapsed = mono && mono.untilDay != null && day >= mono.untilDay;
                // A crown monopoly outlives neither the edict nor the town's place in the realm
                const crownGone = mono && mono.holder === 'crown'
                    && !(s.kingdom === mono.kingdomId && world.getKingdom && KingdomBonuses.crownEffect(world.getKingdom(s.kingdom), 'crownMonopoly') > 0);
                const orphan = mono && (crownGone || gone.has(mono.holder) || (mono.holder === 'player' && !MerchantHouses.hasCompany(player)));
                if (!mono || lapsed || orphan) { delete s.monopolies[good]; n++; }
            }
            if (!Object.keys(s.monopolies).length) delete s.monopolies;
        }
        return n;
    },

    monopolyLobbyCost(player, world, post) {
        const cfg = MerchantHouses.config().monopoly;
        const tile = world.getTile(post.q, post.r);
        const pop = _num(tile && tile.settlement && tile.settlement.population);
        let cost = cfg.lobbyBase + cfg.perPopulation * pop;
        if (MerchantHouses._ownsSettlement(player, world, post.q, post.r)) cost *= cfg.ownHoldingMult;
        return Math.round(cost);
    },

    _ownsSettlement(player, world, q, r) {
        return Taxation.getPlayerSettlements(player, world).some(s => s.q === q && s.r === r);
    },

    canLobby(player, world, postId, goodId) {
        const c = MerchantHouses.company(player);
        const post = MerchantHouses.getPost(player, postId);
        if (!c || !post) return { ok: false, reason: 'No such post.' };
        const cfg = MerchantHouses.config().monopoly;
        const tile = world.getTile(post.q, post.r);
        const s = tile && tile.settlement;
        if (!s || !MerchantHouses._good(goodId)) return { ok: false, reason: 'Nothing to lobby for.' };
        if (s.monopolies && s.monopolies[goodId]) return { ok: false, reason: `${s.monopolies[goodId].holderName || 'Someone'} already holds that monopoly.` };
        const own = MerchantHouses._ownsSettlement(player, world, post.q, post.r);
        if (!own) {
            if (c.reputation < cfg.minReputation) return { ok: false, reason: `The company needs ${cfg.minReputation} reputation to be heard.` };
            if (s.kingdom && _num(player.reputation && player.reputation[s.kingdom]) < cfg.minKingdomReputation) {
                return { ok: false, reason: `The crown needs to think better of you (reputation ${cfg.minKingdomReputation}).` };
            }
        }
        const cost = MerchantHouses.monopolyLobbyCost(player, world, post);
        if (c.capital < cost) return { ok: false, reason: `Lobbying costs ${Utils.formatGold(cost)} gold.`, cost };
        const chance = own ? 1 : _clamp(cfg.chance + (c.reputation - 50) * cfg.perReputation, 0.1, 0.9);
        return { ok: true, cost, chance, own };
    },

    /** Lobby the crown (or rule it yourself) for a monopoly on a good at a post's town. */
    lobbyMonopoly(player, world, postId, goodId) {
        const can = MerchantHouses.canLobby(player, world, postId, goodId);
        if (!can.ok) return { success: false, reason: can.reason };
        const c = MerchantHouses.company(player);
        const post = MerchantHouses.getPost(player, postId);
        const s = world.getTile(post.q, post.r).settlement;
        const lobbied = MerchantHouses._debit(c, world, can.cost, 'lobbying', `Lobbying for ${_label(goodId)} at ${post.name}`);
        // (into the crown's chests, or the town's purse where no crown takes it)
        const lk = s && s.kingdom != null && world.getKingdom ? world.getKingdom(s.kingdom) : null;
        if (lk && lk.isAlive !== false) { lk.treasury = _num(lk.treasury) + lobbied; } else MerchantHouses._toTown(world, s, lobbied);
        const won = can.own || Utils.random() < can.chance;
        if (!won) return { success: true, granted: false, text: `The court takes your gold and grants nothing.` };
        const days = MerchantHouses.config().monopoly.days;
        MerchantHouses._setMonopoly(s, goodId, 'player', c.name, _day(world), days);
        for (const r of MerchantHouses.rivalsAt(player, post.q, post.r)) r.rivalry = _clamp(r.rivalry + 10, 0, 100);
        MerchantHouses._news(player, world, `${c.name} wins the ${_label(goodId)} monopoly at ${post.name}.`, '👑');
        return { success: true, granted: true, days, text: `${c.name} alone may trade ${_label(goodId)} in ${post.name} for ${days} days.` };
    },

    // ── Shares, buy-outs, price wars ────────────────────────────

    buyShares(player, world, rivalId, n) {
        const c = MerchantHouses.company(player);
        const r = MerchantHouses.getRival(player, rivalId);
        const k = Math.floor(_num(n));
        if (!c || !r || r.status !== 'active') return { success: false, reason: 'No such house.' };
        if (k <= 0 || r.shares.player + _num(r.shares.purse) + k > 100) return { success: false, reason: 'Not that many shares for sale.' };
        const cost = Math.ceil(k * MerchantHouses.sharePrice(r) * MerchantHouses.config().rivals.sharePremium);
        if (c.capital < cost) return { success: false, reason: `${k} shares cost ${Utils.formatGold(cost)} gold.` };
        // (bought from the house's partners: its capital is unchanged; they spend the price in its towns)
        MerchantHouses._toTown(world, MerchantHouses._rivalTown(world, r), MerchantHouses._debit(c, world, cost, 'shares', `${k} shares in ${r.name}`), player);
        r.shares.player += k;
        return { success: true, cost, shares: r.shares.player };
    },

    sellShares(player, world, rivalId, n) {
        const c = MerchantHouses.company(player);
        const r = MerchantHouses.getRival(player, rivalId);
        const k = Math.floor(_num(n));
        if (!c || !r || r.status !== 'active') return { success: false, reason: 'No such house.' };
        if (k <= 0 || k > r.shares.player) return { success: false, reason: 'You hold fewer shares than that.' };
        // (its partners buy them back out of their purses in its towns: as far as they hold)
        const want = Math.floor(k * MerchantHouses.sharePrice(r) * MerchantHouses.config().rivals.sellDiscount);
        const towns = MerchantHouses._rivalTowns(world, r);
        const drawn = towns.length ? Economy.drawTowns(towns.map(s => ({ settlement: s, weight: Math.max(1, _num(s.population)) })), want, 0.1).paid : 0;
        const paid = Math.floor(drawn);
        // (the odd coppers stay in its seat's town)
        if (drawn > paid) Economy.payTown(towns[0], Math.round((drawn - paid) * 100) / 100);
        r.shares.player -= k;
        MerchantHouses._credit(c, world, paid, 'shares', `${k} shares in ${r.name} sold`);
        return { success: true, earned: paid, shares: r.shares.player };
    },

    buyOutCost(player, rival) {
        if (!rival || rival.status !== 'active') return null;
        return Math.ceil((100 - rival.shares.player) * MerchantHouses.sharePrice(rival) * MerchantHouses.config().rivals.sharePremium);
    },

    /** With a majority of its shares, buy the rest and fold the house into yours. */
    buyOut(player, world, rivalId) {
        const c = MerchantHouses.company(player);
        const r = MerchantHouses.getRival(player, rivalId);
        if (!c || !r || r.status !== 'active') return { success: false, reason: 'No such house.' };
        if (r.shares.player < 51) return { success: false, reason: `You need a majority of ${r.name}'s shares first.` };
        const cost = MerchantHouses.buyOutCost(player, r);
        if (c.capital < cost) return { success: false, reason: `Buying the rest of ${r.name} costs ${Utils.formatGold(cost)} gold.` };
        // (the other shareholders are paid, and spend it in the house's towns)
        MerchantHouses._toTown(world, MerchantHouses._rivalTown(world, r), MerchantHouses._debit(c, world, cost, 'buyouts', `The rest of ${r.name}`), player);
        const assets = Math.floor(r.capital);
        r.capital = 0;
        r.status = 'bought';
        r.endedDay = _day(world);
        r.shares.player = 0;
        // (its coffers were counted coin: they leave the census books with it, into the company)
        MerchantHouses._credit(c, world, assets, 'buyouts', `${r.name}'s coffers`);
        c.reputation = _clamp(c.reputation + 8, 0, 100);
        // Its monopolies pass to the company
        for (const s of world.getSettlementViews ? world.getSettlementViews() : []) {
            for (const mono of Object.values(s.monopolies || {})) {
                if (mono.holder === r.id) { mono.holder = 'player'; mono.holderName = c.name; }
            }
        }
        MerchantHouses._news(player, world, `${c.name} buys out ${r.name}.`, '🤝');
        return { success: true, cost, assets };
    },

    /** Spend company gold undercutting a rival everywhere it trades. */
    priceWar(player, world, rivalId, spend) {
        const c = MerchantHouses.company(player);
        const r = MerchantHouses.getRival(player, rivalId);
        const cfg = MerchantHouses.config().rivals.priceWar;
        const amt = Math.floor(_num(spend));
        if (!c || !r || r.status !== 'active') return { success: false, reason: 'No such house.' };
        if (amt < cfg.minSpend) return { success: false, reason: `A price war needs at least ${Utils.formatGold(cfg.minSpend)} gold.` };
        if (c.capital < amt) return { success: false, reason: 'The company has not that much.' };
        // (the war is fought in cheap goods: the coin both houses lose is the buyers' gain, in the rival's towns)
        const spent = MerchantHouses._debit(c, world, amt, 'priceWar', `Price war on ${r.name}`);
        if (spent > 0 && !MerchantHouses._rivalSpend(world, r, spent)) MoneySupply.leak(world, -spent, 'merchantCompany');
        const damage = Math.min(Math.round(amt * Utils.randFloat(cfg.damage[0], cfg.damage[1])), Math.max(0, Math.floor(r.capital)));
        r.capital = Math.max(0, r.capital - damage);
        MerchantHouses._rivalSpend(world, r, damage);
        r.rivalry = _clamp(r.rivalry + cfg.rivalry, 0, 100);
        c.reputation = _clamp(c.reputation - cfg.reputationCost, 0, 100);
        const ruined = r.capital < MerchantHouses.config().rivals.ruinCapital;
        if (ruined) MerchantHouses._ruin(player, world, r, null);
        return { success: true, damage, ruined, text: `${r.name} loses ${damage} gold matching your prices${ruined ? ' — and goes under' : ''}.` };
    },

    _ruin(player, world, r, out) {
        r.status = 'ruined';
        // (what is left goes to its creditors, in its seat)
        if (_num(r.capital) > 0) { MerchantHouses._rivalSpend(world, r, r.capital); r.capital = 0; }
        r.endedDay = _day(world);
        const lost = r.shares.player;
        r.shares.player = 0;
        MerchantHouses.expireMonopolies(player, world);
        MerchantHouses._news(player, world, `${r.name} is ruined; its posts are boarded up${lost ? ` (your ${lost} shares are worthless)` : ''}.`, '💀');
        if (out) out.notices.push({ icon: '💀', title: 'A House Falls', text: `${r.name} has gone under.`, type: lost ? 'warning' : 'info' });
    },

    // ── Contracts ───────────────────────────────────────────────

    contractDefs() {
        return MerchantHouses.data().contracts || {};
    },

    board(player) {
        return (player && player.merchant && player.merchant.board) || [];
    },

    /**
     * What a contract pays per unit delivered today: its price, but never
     * as much as the good could be bought for at the town or next door (a
     * market that has since begun to sell it caps the pay), so nothing
     * bought on the spot pays out.
     */
    contractUnitPay(world, contract) {
        const near = Ships.nearbyAsks(world, contract.q, contract.r, contract.good);
        let pay = contract.pay;
        if (near.market != null) pay = Math.min(pay, Math.floor(near.market * 0.5) - 1);
        if (near.port != null) pay = Math.min(pay, near.port - 1);
        return Math.max(0, pay);
    },

    /**
     * The towns a kind of contract may be posted in today, each read from real
     * world state: famine and hunger (world events, and saga events such as
     * the Long Winter's frost and hoarded granaries), sieges (a port an enemy
     * fleet blockades — world/kingdomNavy.js — or a holding of the player's
     * under siege — systems/holdingSieges.js), realms at war, and realms with
     * a fleet to build or pirates on their coasts (Sea Reavers).
     */
    _triggerTowns(world, trigger, towns, player = null) {
        const day = _day(world);
        if (trigger === 'famine') {
            const out = [];
            const seen = new Set();
            for (const ev of world.activeEvents || []) {
                const fx = ev.effects || {};
                const hungry = FAMINE_EVENTS.includes(ev.id) || _num(fx.farmProduction) < 0 || _num(fx.foodPrices) >= HUNGER_FOOD_PRICES;
                if (!hungry || typeof ev.q !== 'number' || seen.has(_key(ev.q, ev.r))) continue;
                const t = world.getTile(ev.q, ev.r);
                if (t && t.settlement) {
                    seen.add(_key(ev.q, ev.r));
                    out.push({ q: ev.q, r: ev.r, name: t.settlement.name, kingdom: t.settlement.kingdom });
                }
            }
            // The lean weeks: any town may run short
            if (!out.length && Seasons.isLean(day)) return towns;
            return out;
        }
        if (trigger === 'siege') {
            const besieged = (player && player.realmWars && player.realmWars.besieged) || {};
            const out = towns.filter(t => !!besieged[_key(t.q, t.r)] || !!KingdomNavy.portBlockade(world, t.q, t.r));
            // A besieged holding too small for the town list still counts — if a realm can pay for it
            for (const s of Object.values(besieged)) {
                const tile = world.getTile(s.q, s.r);
                const st = tile && tile.settlement;
                if (st && st.kingdom && !out.some(t => t.q === s.q && t.r === s.r)) out.push({ q: s.q, r: s.r, name: st.name, kingdom: st.kingdom });
            }
            return out;
        }
        if (trigger === 'war') {
            return towns.filter(t => {
                const k = t.kingdom && world.getKingdom(t.kingdom);
                return k && k.isAlive && Array.isArray(k.wars) && k.wars.length > 0;
            });
        }
        if (trigger === 'fleet') {
            const harried = new Set((world.activeEvents || [])
                .filter(ev => ev.kingdomId && _num((ev.effects || {}).pirateSpawnRate) > 0).map(ev => ev.kingdomId));
            return towns.filter(t => {
                const k = t.kingdom && world.getKingdom(t.kingdom);
                if (!k || !k.isAlive || !Ships.isPortTile(world, t.q, t.r)) return false;
                return (k.navy && _num(k.navy.ports) > 0) || harried.has(k.id);
            });
        }
        return towns.filter(t => t.kingdom);
    },

    _spawnContract(player, world) {
        const m = MerchantHouses.state(player);
        const defs = MerchantHouses.contractDefs();
        const towns = MerchantHouses._towns(world);
        const busy = new Set(m.board.map(c => _key(c.q, c.r)).concat(((m.company && m.company.contracts) || []).map(c => _key(c.q, c.r))));
        const options = [];
        for (const [id, def] of Object.entries(defs)) {
            const places = MerchantHouses._triggerTowns(world, def.trigger || 'any', towns, player).filter(t => !busy.has(_key(t.q, t.r)));
            if (places.length) options.push({ value: { id, def, places }, weight: def.trigger === 'any' ? 1 : 2 });
        }
        if (!options.length) return null;
        const pick = Utils.weightedPick(options);
        const town = Utils.randPick(pick.places);
        const k = town.kingdom && world.getKingdom(town.kingdom);
        if (!k) return null;
        // Only goods the town can't buy at home or next door
        const goods = (pick.def.goods || []).filter(g => {
            if (!MerchantHouses._good(g)) return false;
            const near = Ships.nearbyAsks(world, town.q, town.r, g);
            return near.market == null && near.port == null;
        });
        if (!goods.length) return null;
        const goodId = Utils.randPick(goods);
        const good = MerchantHouses._good(goodId);
        const cfg = MerchantHouses.config().contracts;
        const [qLo, qHi] = pick.def.qty || [20, 50];
        const [pLo, pHi] = pick.def.premium || [1.3, 1.6];
        const [dLo, dHi] = pick.def.days || [20, 35];
        const [bLo, bHi] = cfg.rivalBidAfter;
        const day = _day(world);
        const fill = (t) => String(t || '').replace(/\{town\}/g, town.name).replace(/\{issuer\}/g, k.name).replace(/\{good\}/g, _label(goodId));
        const contract = {
            id: MerchantHouses._nextId(player, 'ctr'),
            defId: pick.id, icon: pick.def.icon || '📜', title: fill(pick.def.title), text: fill(pick.def.text),
            kingdomId: k.id, issuer: k.name, q: town.q, r: town.r, town: town.name,
            good: goodId, qty: Utils.randInt(qLo, qHi), delivered: 0,
            pay: Math.max(1, Math.round(good.basePrice * Utils.randFloat(pLo, pHi))),
            reputation: _num(pick.def.reputation, cfg.reputationReward),
            postedDay: day, deadline: day + Utils.randInt(dLo, dHi), bidDay: day + Utils.randInt(bLo, bHi),
            status: 'open',
        };
        m.board.push(contract);
        return contract;
    },

    canAcceptContract(player, contract) {
        const c = MerchantHouses.company(player);
        if (!c) return { ok: false, reason: 'Contracts go to chartered companies.' };
        if (!contract || contract.status !== 'open') return { ok: false, reason: 'That contract is gone.' };
        const min = MerchantHouses.config().contracts.minReputation;
        if (c.reputation < min) return { ok: false, reason: `No realm trusts a company with reputation under ${min}.` };
        return { ok: true };
    },

    acceptContract(player, world, contractId) {
        const m = MerchantHouses.state(player);
        const contract = m.board.find(x => x.id === contractId);
        const can = MerchantHouses.canAcceptContract(player, contract);
        if (!can.ok) return { success: false, reason: can.reason };
        m.board = m.board.filter(x => x !== contract);
        contract.status = 'accepted';
        contract.acceptedDay = _day(world);
        m.company.contracts.push(contract);
        return { success: true, contract };
    },

    getContract(player, contractId) {
        const c = MerchantHouses.company(player);
        return c ? c.contracts.find(x => x.id === contractId) || null : null;
    },

    /**
     * Hand over `qty` of the contract's good (from wherever it came); pays per
     * unit, less the town's crown's import duty on goods booked to another
     * realm (systems/tradePolicy.js), as any sale there would pay. `src` names
     * the goods' bookings: { lots, held } (a ship's hold, a post, a convoy) or
     * { player: true } (the player's packs). Units from a realm under embargo
     * there are refused (out.reason says why).
     */
    _deliver(player, world, contract, qty, how, out = null, src = null) {
        const c = MerchantHouses.company(player);
        let n = Math.min(Math.floor(_num(qty)), contract.qty - contract.delivered);
        if (n <= 0 || contract.status !== 'accepted') return 0;
        const tile = world.getTile(contract.q, contract.r);
        const s = tile && tile.settlement;
        // Customs at the town's gate
        const assess = (k) => (!s || !src ? null
            : src.player ? TradePolicy.saleCheck(player, world, s, contract.good, k)
                : TradePolicy.consignCheck(player, world, src.lots, src.held, s, contract.good, k));
        let check = assess(n);
        if (check && !check.ok) {
            n = Math.min(n, Math.floor(check.held - check.embargoed + 1e-9));
            check = n > 0 ? assess(n) : check;
            if (!(n > 0) || !check.ok) {
                if (out) out.reason = check.reason;
                return 0;
            }
        }
        const unit = MerchantHouses.contractUnitPay(world, contract);
        const earned = Math.floor(unit * n * (check ? check.mult : 1));
        contract.delivered += n;
        // (the duty inside the price to the crown; the units' bookings drawn down)
        const duty = !check ? 0 : src.player ? TradePolicy.onSale(player, world, s, contract.good, n, earned, check).duty
            : TradePolicy.consignSale(player, world, src.lots, s, contract.good, n, earned, check).duty;
        // (the town that ordered the goods pays out of its purse, as far as it holds: the
        // price and the crown's duty inside it, as a market sale does — the duty is not made from nothing)
        MerchantHouses._credit(c, world, MerchantHouses._fromTown(world, s, earned, duty), 'contracts', `${n} ${_label(contract.good)} to ${contract.town} (${how})`);
        // The goods reach one place, once: a holding of the player's under siege eats food
        // as siege stores; else they go onto the town's market (world/settlementMarket.js),
        // where its people buy and eat it — not also into its granary (that counted it twice)
        const sieged = Seasons.priceGroup(contract.good) === 'food'
            && HoldingSieges.receiveFood(player, world, contract.q, contract.r, n, `${c.name} (${how})`) > 0;
        if (!sieged && tile && tile.settlement) SettlementMarket.add(tile.settlement, contract.good, n);
        if (contract.delivered >= contract.qty) MerchantHouses._completeContract(player, world, contract, out);
        return n;
    },

    _completeContract(player, world, contract, out) {
        const c = MerchantHouses.company(player);
        const cfg = MerchantHouses.config().contracts;
        contract.status = 'done';
        contract.doneDay = _day(world);
        c.contracts = c.contracts.filter(x => x !== contract);
        c.reputation = _clamp(c.reputation + contract.reputation, 0, 100);
        if (!player.reputation) player.reputation = {};
        player.reputation[contract.kingdomId] = _clamp(_num(player.reputation[contract.kingdomId]) + cfg.kingdomReputation, -100, 100);
        c.stats.contractsDone++;
        if ((MerchantHouses.contractDefs()[contract.defId] || {}).trigger === 'siege') Quests.track(player, 'siege_supplies_delivered');
        MerchantHouses._news(player, world, `${c.name} fulfils "${contract.title}" for ${contract.issuer}.`, '✅');
        if (out) out.notices.push({ icon: '✅', title: 'Contract Fulfilled', text: `"${contract.title}": ${contract.issuer} is satisfied (+${contract.reputation} company reputation).`, type: 'success' });
    },

    _failContract(player, world, contract, out) {
        const c = MerchantHouses.company(player);
        const cfg = MerchantHouses.config().contracts;
        contract.status = 'failed';
        c.contracts = c.contracts.filter(x => x !== contract);
        c.reputation = _clamp(c.reputation - cfg.reputationPenalty, 0, 100);
        if (!player.reputation) player.reputation = {};
        player.reputation[contract.kingdomId] = _clamp(_num(player.reputation[contract.kingdomId]) - cfg.kingdomReputation, -100, 100);
        c.stats.contractsFailed++;
        MerchantHouses._rumor(player, world, 'contract_broken', contract.q, contract.r, contract.issuer, 0.85);
        MerchantHouses._news(player, world, `${c.name} breaks its contract with ${contract.issuer} ("${contract.title}").`, '❌');
        if (out) out.notices.push({ icon: '❌', title: 'Contract Broken', text: `"${contract.title}" ran out with ${contract.delivered}/${contract.qty} delivered. Reputation suffers, and the market talks.`, type: 'error' });
    },

    /** Ways the player can deliver to a contract right now: [{ from, label, qty, shipId? }]. */
    deliveryOptions(player, world, contractId) {
        const contract = MerchantHouses.getContract(player, contractId);
        if (!contract) return [];
        const out = [];
        const here = player.q === contract.q && player.r === contract.r;
        if (here) {
            const have = _num(player.inventory && player.inventory[contract.good]) - Underworld.hotQty(player, contract.good, _day(world));
            if (have > 0) out.push({ from: 'inventory', label: 'from your packs', qty: have });
            for (const ship of player.ships || []) {
                if (ship.q === contract.q && ship.r === contract.r && ship.status === 'docked' && _num(ship.cargo && ship.cargo[contract.good]) > 0) {
                    out.push({ from: 'ship', shipId: ship.id, label: `from ${ship.name}'s hold`, qty: ship.cargo[contract.good] });
                }
            }
        }
        const post = MerchantHouses.postAt(player, contract.q, contract.r);
        if (post && _num(post.stock[contract.good]) > 0) out.push({ from: 'post', postId: post.id, label: `from the ${post.name} warehouse`, qty: post.stock[contract.good] });
        return out;
    },

    /** Deliver by hand, from a docked ship's hold, or from the post at the contract town. */
    deliverContract(player, world, contractId, from = 'inventory', opts = {}) {
        const contract = MerchantHouses.getContract(player, contractId);
        if (!contract || contract.status !== 'accepted') return { success: false, reason: 'No such contract.' };
        const opt = MerchantHouses.deliveryOptions(player, world, contractId)
            .find(o => o.from === from && (opts.shipId == null || String(o.shipId) === String(opts.shipId)));
        if (!opt) return { success: false, reason: `Nothing to deliver ${from === 'post' ? 'from a post' : 'here'}.` };
        const want = opts.qty == null ? opt.qty : Math.min(opt.qty, Math.floor(_num(opts.qty)));
        const out = { notices: [] };
        // Where the goods' bookings by realm live (customs at the contract town)
        const ship = from === 'ship' ? (player.ships || []).find(sh => sh.id === opt.shipId) : null;
        const post = from === 'post' ? MerchantHouses.getPost(player, opt.postId) : null;
        const src = ship ? { lots: ship.lots, held: _num(ship.cargo && ship.cargo[contract.good]) }
            : post ? { lots: post.lots, held: _num(post.stock[contract.good]) }
                : { player: true };
        const n = MerchantHouses._deliver(player, world, contract, want, from === 'ship' ? 'by ship' : from === 'post' ? 'from the post' : 'by hand', out, src);
        if (n <= 0) return { success: false, reason: out.reason || 'Nothing delivered.' };
        if (from === 'inventory') {
            player.inventory[contract.good] -= n;
            if (player.inventory[contract.good] <= 0) delete player.inventory[contract.good];
        } else if (ship) {
            ship.cargo[contract.good] -= n;
            if (ship.cargo[contract.good] <= 0) delete ship.cargo[contract.good];
        } else {
            post.stock[contract.good] -= n;
            if (post.stock[contract.good] <= 0) delete post.stock[contract.good];
        }
        return { success: true, delivered: n, done: contract.status === 'done', notices: out.notices };
    },

    // ── Convoys ─────────────────────────────────────────────────

    /** Plan a convoy from a post to another post or a contract town: { days, fee, mode, risk }. */
    convoyPlan(player, world, post, q, r, qty) {
        const cfg = MerchantHouses.config().convoy;
        const dist = Hex.wrappingDistance(post.q, post.r, q, r, world.width);
        const bySea = Ships.isPortTile(world, post.q, post.r) && Ships.isPortTile(world, q, r);
        const days = Math.max(1, Math.ceil(dist / (bySea ? cfg.shipHexesPerDay : cfg.hexesPerDay)));
        const fee = Math.max(cfg.minFee, Math.ceil(qty * cfg.feePerUnitPerDay * days));
        const perDay = bySea ? cfg.shipRiskPerDay : cfg.riskPerDay;
        return { days, fee, mode: bySea ? 'ship' : 'caravan', risk: 1 - Math.pow(1 - perDay, days), dist };
    },

    /** Send goods from a post: to another post ({ postId }) or to a contract ({ contractId }). */
    dispatchConvoy(player, world, fromPostId, target, goodId, qty) {
        const c = MerchantHouses.company(player);
        const post = MerchantHouses.getPost(player, fromPostId);
        if (!c || !post) return { success: false, reason: 'No such post.' };
        const have = _num(post.stock[goodId]);
        let n = Math.min(Math.floor(_num(qty)), have);
        let dest;
        if (target && target.contractId) {
            const contract = MerchantHouses.getContract(player, target.contractId);
            if (!contract || contract.status !== 'accepted') return { success: false, reason: 'No such contract.' };
            if (contract.good !== goodId) return { success: false, reason: `That contract wants ${_label(contract.good)}.` };
            const inFlight = c.convoys.filter(v => v.contractId === contract.id).reduce((a, v) => a + v.qty, 0);
            n = Math.min(n, contract.qty - contract.delivered - inFlight);
            dest = { q: contract.q, r: contract.r, name: contract.town, contractId: contract.id };
        } else if (target && target.postId) {
            const to = MerchantHouses.getPost(player, target.postId);
            if (!to || to === post) return { success: false, reason: 'No such post.' };
            dest = { q: to.q, r: to.r, name: to.name, postId: to.id };
        } else return { success: false, reason: 'Send it where?' };
        if (n <= 0) return { success: false, reason: 'Nothing to send.' };
        // The crowns' trade policy (systems/tradePolicy.js): an export ban keeps
        // the goods in the realm; a realm under embargo at the far end takes none of its goods
        const fromTile = world.getTile(post.q, post.r);
        const destTile = world.getTile(dest.q, dest.r);
        const banned = TradePolicy.exportBlock(player, world, (fromTile && fromTile.settlement) || fromTile, (destTile && destTile.settlement) || destTile, goodId);
        if (banned) return { success: false, reason: banned };
        if (destTile && destTile.settlement) {
            const check = TradePolicy.consignCheck(player, world, post.lots, have, destTile.settlement, goodId, n);
            if (!check.ok) return { success: false, reason: check.reason };
        }
        const plan = MerchantHouses.convoyPlan(player, world, post, dest.q, dest.r, n);
        if (c.capital < plan.fee) return { success: false, reason: `The ${plan.mode} costs ${Utils.formatGold(plan.fee)} gold.` };
        // (the carters or the shipmaster are hired in the post's town)
        MerchantHouses._toTown(world, fromTile && fromTile.settlement, MerchantHouses._debit(c, world, plan.fee, 'convoys', `${plan.mode === 'ship' ? 'Ship' : 'Caravan'}: ${n} ${_label(goodId)} ${post.name} → ${dest.name}`));
        // The goods' bookings by realm travel with them
        const lots = {};
        TradePolicy.addLots(lots, goodId, TradePolicy.takeLots(post.lots, goodId, n, have));
        post.stock[goodId] -= n;
        if (post.stock[goodId] <= 0) delete post.stock[goodId];
        const convoy = {
            id: MerchantHouses._nextId(player, 'cv'), from: post.name, fromQ: post.q, fromR: post.r,
            to: dest.name, q: dest.q, r: dest.r, postId: dest.postId || null, contractId: dest.contractId || null,
            good: goodId, qty: n, mode: plan.mode, risk: plan.risk, departDay: _day(world), arriveDay: _day(world) + plan.days,
            lots,
        };
        c.convoys.push(convoy);
        return { success: true, convoy, plan };
    },

    _arriveConvoy(player, world, convoy, out) {
        const c = MerchantHouses.company(player);
        const cfg = MerchantHouses.config().convoy;
        let qty = convoy.qty;
        if (Utils.random() < convoy.risk) {
            const lost = Math.max(1, Math.round(qty * Utils.randFloat(cfg.lossShare[0], cfg.lossShare[1])));
            qty -= Math.min(qty, lost);
            c.stats.convoysLost++;
            c.stats.convoyLossValue = _num(c.stats.convoyLossValue) + Math.round(LossBook.saleValue({ [convoy.good]: lost }));
            LossBook.report(player, world, { kind: 'caravan', cause: convoy.mode === 'ship' ? 'storm and pirates' : 'bandits', value: LossBook.saleValue({ [convoy.good]: lost }), ref: `cv:${convoy.id}`, place: `${convoy.from} → ${convoy.to}`, q: convoy.q, r: convoy.r });
            out.notices.push({ icon: convoy.mode === 'ship' ? '🌊' : '🏴‍☠️', title: 'Convoy Struck', text: `Your ${convoy.mode} to ${convoy.to} lost ${lost} ${_label(convoy.good)} on the way${convoy.mode === 'ship' ? ' to storm and pirates' : ' to bandits'}.`, type: 'warning' });
        }
        if (qty <= 0) return;
        Quests.track(player, 'convoys_delivered');
        if (convoy.mode === 'ship') Quests.track(player, 'convoys_by_sea');
        if (convoy.contractId) {
            const contract = MerchantHouses.getContract(player, convoy.contractId);
            let left = qty;
            if (contract) left -= MerchantHouses._deliver(player, world, contract, qty, `by ${convoy.mode}`, out, { lots: convoy.lots, held: qty });
            if (left > 0) MerchantHouses._sellOff(player, world, c, convoy, left);
            return;
        }
        const post = MerchantHouses.getPost(player, convoy.postId);
        if (post) {
            post.stock[convoy.good] = _num(post.stock[convoy.good]) + qty;
            if (!post.lots) post.lots = {};
            TradePolicy.addLots(post.lots, convoy.good, convoy.lots && convoy.lots[convoy.good]);
        } else MerchantHouses._sellOff(player, world, c, convoy, qty);
    },

    /** A convoy with nowhere to go sells off in the town it reached (customs and the guild's toll paid; no outsider cap). */
    _sellOff(player, world, c, convoy, qty) {
        const tile = world.getTile(convoy.q, convoy.r);
        const sale = MerchantHouses._factorSale(player, world, tile, convoy.lots, qty, convoy.good, qty, { cap: false });
        if (!(sale.earned > 0)) return;
        const duty = MerchantHouses._settleFactorSale(player, world, tile.settlement, convoy.lots, convoy.good, sale);
        MerchantHouses._credit(c, world, MerchantHouses._fromTown(world, tile.settlement, sale.earned, duty), 'sales', `${sale.n} ${_label(convoy.good)} sold off at ${convoy.to}`);
    },

    // ── Royal ventures ──────────────────────────────────────────

    ventureDefs() {
        return MerchantHouses.data().ventures || [];
    },

    _spawnVenture(player, world) {
        const m = MerchantHouses.state(player);
        const kingdoms = (world.kingdoms || []).filter(k => k.isAlive && _num(k.treasury) > 300);
        if (!kingdoms.length) return null;
        const k = Utils.randPick(kingdoms);
        const port = !!(k.navy && _num(k.navy.ports) > 0);
        const defs = MerchantHouses.ventureDefs().filter(d => d.requires !== 'port' || port);
        if (!defs.length) return null;
        const def = Utils.randPick(defs);
        const [dLo, dHi] = def.days || [40, 70];
        const day = _day(world);
        const cfg = MerchantHouses.config().ventures;
        const v = {
            id: MerchantHouses._nextId(player, 'ven'), defId: def.id, name: def.name, icon: def.icon || '⛵',
            text: String(def.text || '').replace(/\{kingdom\}/g, k.name),
            kingdomId: k.id, kingdom: k.name, openUntil: day + 14, days: Utils.randInt(dLo, dHi),
            success: _num(def.success, 0.5), returnMult: def.returnMult || [1.5, 2], salvage: def.salvage || [0, 0.3],
            maxStake: Math.round(Math.min(cfg.maxStake, Math.max(cfg.minStake * 2, _num(k.treasury) * cfg.maxStakeShare))),
        };
        m.ventures.push(v);
        return v;
    },

    invest(player, world, ventureId, amount) {
        const c = MerchantHouses.company(player);
        const m = MerchantHouses.state(player);
        const v = m.ventures.find(x => x.id === ventureId);
        const cfg = MerchantHouses.config().ventures;
        const amt = Math.floor(_num(amount));
        if (!c || !v) return { success: false, reason: 'No such venture.' };
        const held = c.investments.ventures.filter(x => x.ventureId === v.id).reduce((a, x) => a + x.stake, 0);
        if (amt < cfg.minStake) return { success: false, reason: `The least stake is ${Utils.formatGold(cfg.minStake)} gold.` };
        if (held + amt > v.maxStake) return { success: false, reason: `The crown sells at most ${v.maxStake} gold of shares in this.` };
        if (c.capital < amt) return { success: false, reason: 'The company has not that much.' };
        const staked = MerchantHouses._debit(c, world, amt, 'ventures', `Stake in ${v.name}`);
        const k = world.getKingdom(v.kingdomId);
        if (k) { k.treasury = _num(k.treasury) + staked; } else MerchantHouses._toTown(world, Economy.nearestPurse(world, player.q, player.r), staked);
        c.investments.ventures.push({
            ventureId: v.id, name: v.name, icon: v.icon, kingdom: v.kingdom, kingdomId: v.kingdomId, stake: amt,
            resolveDay: _day(world) + v.days, success: v.success, returnMult: v.returnMult, salvage: v.salvage,
        });
        return { success: true, stake: amt };
    },

    _resolveVenture(player, world, stake, out) {
        const c = MerchantHouses.company(player);
        const won = Utils.random() < stake.success;
        const mult = won ? Utils.randFloat(stake.returnMult[0], stake.returnMult[1]) : Utils.randFloat(stake.salvage[0], stake.salvage[1]);
        // (the crown that sold the shares pays out: its chests, then its towns, as far as they hold)
        const vk = (stake.kingdomId != null && world.getKingdom ? world.getKingdom(stake.kingdomId) : null) || (world.kingdoms || []).find(k => k && k.name === stake.kingdom) || null;
        const want = Math.floor(stake.stake * mult);
        const back = want > 0 && vk && vk.isAlive !== false ? Math.floor(Economy.crownPays(vk, world, want)) : 0;
        if (back > 0) MerchantHouses._credit(c, world, back, 'ventures', `${stake.name} ${won ? 'comes home' : 'salvage'}`);
        const text = won ? `${stake.icon} ${stake.name} comes home laden: your ${stake.stake} gold returns ${back}.`
            : `${stake.icon} ${stake.name} is lost${back ? `; ${back} of your ${stake.stake} gold is salvaged` : ` with your ${Utils.formatGold(stake.stake)} gold`}.`;
        MerchantHouses._news(player, world, text, stake.icon);
        out.notices.push({ icon: stake.icon, title: won ? 'Venture Returns' : 'Venture Lost', text, type: won ? 'success' : 'warning' });
    },

    // ── Gossip ──────────────────────────────────────────────────

    _rumor(player, world, type, q, r, victimName, credibility) {
        const data = Gossip._getData();
        const def = data && data.rumorTypes && data.rumorTypes[type];
        const tile = world.getTile(q, r);
        if (!def || !tile || !tile.settlement) return null;
        Gossip.initializePlayer(player);
        const g = player.gossip;
        const rumor = {
            id: g.nextRumorId++, type,
            perpetrator: player.name || 'you',
            victim: { name: victimName, type: 'merchant', icon: '⚖️' },
            locationQ: q, locationR: r, locationName: tile.settlement.name, kingdom: tile.settlement.kingdom || null,
            dayCreated: _day(world), credibility, severity: def.baseSeverity * credibility,
            witnessCount: 0, witnessNames: [], spreadTo: [_key(q, r)], consequencesApplied: {}, expired: false,
            byMerchant: true,
        };
        g.rumors.push(rumor);
        return rumor;
    },

    // ── The weekly turn ─────────────────────────────────────────

    _runPost(player, world, post, out) {
        const c = MerchantHouses.company(player);
        const cfg = MerchantHouses.config();
        const tile = world.getTile(post.q, post.r);
        const s = tile && tile.settlement;
        if (!s) return;
        const day = _day(world);
        // Wages and rent: paid to the town's landlords and the factor, who
        // spend them where they live (the town's purse)
        const rent = cfg.post.weeklyRent;
        const toTown = (amt) => { MerchantHouses._toTown(world, s, amt); return amt; };
        if (!post.totals) post.totals = { sales: 0, purchases: 0, wages: 0, rent: 0, robbed: 0 };
        if (c.capital >= rent) post.totals.rent += toTown(MerchantHouses._debit(c, world, rent, 'rent', `Rent at ${post.name}`));
        if (post.factor) {
            const wage = MerchantHouses.factorWage(post.factor);
            if (c.capital >= wage) {
                post.totals.wages += MerchantHouses._toFactor(world, s, post.factor, MerchantHouses._debit(c, world, wage, 'wages', `${post.factor.name}'s wage`));
                post.factor.unpaid = 0;
            } else if (++post.factor.unpaid >= cfg.factor.unpaidQuitWeeks) {
                out.notices.push({ icon: '🚪', title: 'Factor Quits', text: `${post.factor.name} walks out of the ${post.name} post: no wages for ${post.factor.unpaid} weeks.`, type: 'warning' });
                post.factor = null;
            }
        }
        if (!post.factor) { post.lastWeek = { sales: 0, purchases: 0, idle: true }; return; }

        const rivalHere = MerchantHouses.rivalsAt(player, post.q, post.r).length > 0;
        let buyVolume = MerchantHouses.factorVolume(post.factor);
        let sellVolume = buyVolume;
        let sales = 0;
        let purchases = 0;
        const blocked = [];
        for (const order of post.orders) {
            const good = MerchantHouses._good(order.good);
            if (!good) continue;
            const holder = Economy.monopolyHolder(s, good.id, day);
            if (holder && holder !== 'player') { blocked.push(good.id); continue; }
            // Rivals in town take some of the custom, unless the company holds the monopoly
            const share = holder === 'player' ? 1 + cfg.monopoly.sellVolumeBonus : (rivalHere ? cfg.rivals.undercutVolume : 1);
            const spare = _num(post.stock[good.id]) - order.keep;
            const wantN = Math.min(order.sellQty, spare, Math.floor(sellVolume * share));
            // The guild's cap on an outsider's sales and the crowns' customs (systems/guilds.js, systems/tradePolicy.js)
            const sale = wantN > 0 ? MerchantHouses._factorSale(player, world, tile, post.lots, _num(post.stock[good.id]), good.id, wantN) : null;
            const sellN = sale ? sale.n : 0;
            if (sellN > 0) {
                const unit = sale.unit;
                if (unit > 0 && unit >= order.sellAbove) {
                    const duty = MerchantHouses._settleFactorSale(player, world, s, post.lots, good.id, sale);
                    // (the town's buyers pay out of its purse)
                    const earned = MerchantHouses._fromTown(world, s, sale.earned, duty);
                    post.stock[good.id] -= sellN;
                    if (post.stock[good.id] <= 0) delete post.stock[good.id];
                    sellVolume -= sellN;
                    sales += MerchantHouses._credit(c, world, earned, 'sales', `${post.name}: sold ${sellN} ${_label(good.id)} at ${Math.round(unit * 10) / 10}`);
                    // The goods join the town's store (as the player's do); food its granary too
                    SettlementMarket.add(s, good.id, sellN);
                    if (Seasons.priceGroup(good.id) === 'food') {
                        if (!s.economy) Economy.initSettlement(s);
                        s.economy.food = _num(s.economy.food) + sellN;
                    }
                }
            }
            if (order.buyQty > 0 && buyVolume > 0) {
                const unit = MerchantHouses.factorBuyUnit(player, world, tile, good.id);
                const entry = unit != null ? Trading.getAvailableGoods(s, tile, world).find(g => g.id === good.id) : null;
                if (entry && unit > 0 && unit <= order.buyBelow) {
                    const room = cfg.post.capacity - MerchantHouses.stockTotal(post);
                    // Factors never spend the company's running costs for the next weeks
                    const spendable = Math.max(0, c.capital - MerchantHouses.reserve(player));
                    let n = Math.min(order.buyQty, entry.quantity, buyVolume, room, Math.floor(spendable / unit));
                    // Each unit costs what the player would pay for it (the price climbs as the stock falls)
                    let cost = n > 0 ? Trading.buyCost(player, entry, n, s) : 0;
                    while (n > 0 && cost > spendable) cost = --n > 0 ? Trading.buyCost(player, entry, n, s) : 0;
                    if (n > 0) {
                        // (the town's sellers are paid into its purse)
                        purchases += toTown(MerchantHouses._debit(c, world, cost, 'purchases', `${post.name}: bought ${n} ${_label(good.id)} at ${Math.round(cost / n * 10) / 10}`));
                        post.stock[good.id] = _num(post.stock[good.id]) + n;
                        if (!post.lots) post.lots = {};
                        TradePolicy.book(post.lots, s, good.id, n);
                        SettlementMarket.take(s, good.id, n);
                        buyVolume -= n;
                    }
                }
            }
        }
        // A dishonest factor keeps a little of every coin that passes through
        const turnover = sales + purchases;
        if (post.factor.honesty < cfg.factor.dishonestBelow && turnover > 0) {
            const skim = Math.min(c.capital, Math.floor(turnover * cfg.factor.skimRate * (1 - post.factor.honesty)));
            if (skim > 0) {
                c.capital -= skim;
                // (into his own purse; a stranger spends it where he lives)
                MerchantHouses._toFactor(world, s, post.factor, skim);
                post.skimmed += skim;
                post.suspicion += cfg.factor.suspicionPerSkim;
            }
        }
        // The factor's commission on what he sold: most of his pay rides on the trade
        const commission = sales > 0 ? Math.floor(sales * _num(cfg.factor.commission)) : 0;
        if (commission > 0) post.totals.wages += MerchantHouses._toFactor(world, s, post.factor, MerchantHouses._debit(c, world, Math.min(commission, c.capital), 'commission', `${post.factor.name}'s commission`));
        post.totals.sales += sales;
        post.totals.purchases += purchases;
        post.lastWeek = { sales, purchases, blocked };
    },

    /** Gold the factors leave untouched: wages and rent for `post.reserveWeeks` weeks. */
    reserve(player) {
        const c = MerchantHouses.company(player);
        if (!c) return 0;
        const cfg = MerchantHouses.config().post;
        const weekly = c.posts.reduce((a, p) => a + cfg.weeklyRent + (p.factor ? MerchantHouses.factorWage(p.factor) : 0), 0);
        return weekly * _num(cfg.reserveWeeks, 2);
    },

    robberyChance(player, world, post) {
        const cfg = MerchantHouses.config().robbery;
        const tile = world.getTile(post.q, post.r);
        const s = tile && tile.settlement;
        if (!s) return 0;
        const k = s.kingdom && world.getKingdom ? world.getKingdom(s.kingdom) : null;
        let p = cfg.base + (Underworld.hasGuildPresence(s) ? cfg.guildTown : 0) - cfg.perGuard * Underworld.guardStrength(s, k);
        p = Math.max(cfg.minChance, p);
        const g = player.underworld && player.underworld.guild;
        if (g && g.member && _num(g.rank) >= cfg.guildFriendRank) p *= cfg.guildFriendMult;
        if (post.factor && post.factor.honesty < MerchantHouses.config().factor.dishonestBelow) p *= cfg.insiderMult;
        return p;
    },

    _robPost(player, world, post, out) {
        if (MerchantHouses.stockTotal(post) <= 0) return;
        if (Utils.random() >= MerchantHouses.robberyChance(player, world, post)) return;
        const c = MerchantHouses.company(player);
        const cfg = MerchantHouses.config().robbery;
        const share = Utils.randFloat(cfg.stockLoss[0], cfg.stockLoss[1]);
        let value = 0;
        const lost = [];
        for (const [id, qty] of Object.entries(post.stock)) {
            const n = Math.floor(qty * share);
            if (n <= 0) continue;
            post.stock[id] -= n;
            if (post.stock[id] <= 0) delete post.stock[id];
            const g = MerchantHouses._good(id);
            value += n * (g ? g.basePrice * Trading.SELL_SHARE : 0);
            lost.push(`${n} ${_label(id)}`);
        }
        if (!lost.length) return;
        c.stats.robberies++;
        LossBook.report(player, world, { kind: 'stock', cause: 'thieves', value: Math.round(value), ref: `post:${post.id}`, place: post.name, q: post.q, r: post.r });
        // (stock, not coin: its purchase is already on the books, so the loss is a
        // memo line and in the diagnosis, not a second expense)
        c.stats.robbedValue = _num(c.stats.robbedValue) + Math.round(value);
        if (post.totals) post.totals.robbed += Math.round(value);
        c.ledger.unshift({ day: _day(world), kind: 'memo', cat: 'robbery', amount: Math.round(value), text: `Thieves at ${post.name}: ${lost.join(', ')}` });
        if (c.ledger.length > MerchantHouses.config().ledgerCap) c.ledger.length = MerchantHouses.config().ledgerCap;
        out.notices.push({ icon: '🗝️', title: 'Post Robbed', text: `Thieves broke into the ${post.name} warehouse and carried off ${lost.join(', ')}.`, type: 'error' });
    },

    _rivalWeek(player, world, out) {
        const m = MerchantHouses.state(player);
        const c = m.company;
        const cfg = MerchantHouses.config().rivals;
        const day = _day(world);
        const views = world.getSettlementViews ? world.getSettlementViews() : [];
        for (const r of m.rivals) {
            if (r.status !== 'active') continue;
            const t = MerchantHouses.temperament(r);
            const contested = r.posts.filter(p => c.posts.some(cp => cp.q === p.q && cp.r === p.r)).length;
            const monopolies = views.reduce((a, s) => a + Object.values(s.monopolies || {}).filter(mo => mo.holder === r.id).length, 0);
            // Crown monopolies (an edict of a realm the player rules) squeeze the posts in that realm
            const crownDrag = r.posts.reduce((a, p) => {
                const tile = world.getTile(p.q, p.r);
                const k = tile && tile.settlement && tile.settlement.kingdom && world.getKingdom(tile.settlement.kingdom);
                return a + KingdomBonuses.crownEffect(k, 'rivalPostReturn');
            }, 0);
            const rate = Utils.randFloat(cfg.weeklyReturn[0], cfg.weeklyReturn[1]) + t.returnBias - contested * cfg.contestedDrag + monopolies * 0.002 + crownDrag;
            const delta = MerchantHouses._rivalTrade(world, r, r.capital * rate);
            r.capital = Math.max(0, r.capital + delta);
            r.lastProfit = Math.round(delta);
            r.lastWeek = day;
            r.lastDividend = 0;
            if (delta > 0) {
                const div = MerchantHouses._rivalPayout(r, delta, cfg);
                r.lastDividend = Math.round(div * 100) / 100;
                r.capital -= div;
                const mine = Math.floor(div * r.shares.player / 100);
                if (mine > 0) MerchantHouses._credit(c, world, mine, 'dividends', `Dividend from ${r.name}`);
                // (the other shareholders spend theirs in the house's seat)
                MerchantHouses._rivalSpend(world, r, div - Math.max(0, mine));
            }
            MerchantHouses._rivalOverheads(world, r, cfg);
            r.rivalry = _clamp(r.rivalry - 1, 0, 100);
            // Expand into a nearby town
            if (r.posts.length < cfg.maxPosts && r.capital > 2000 && Utils.random() < cfg.expandChance * t.expand) {
                const base = r.seat || r.posts[0];
                if (base) {
                    const towns = MerchantHouses._towns(world)
                        .filter(tw => !r.posts.some(p => p.q === tw.q && p.r === tw.r))
                        .map(tw => ({ ...tw, d: Hex.wrappingDistance(base.q, base.r, tw.q, tw.r, world.width) }))
                        .sort((a, b) => a.d - b.d)
                        .slice(0, 5);
                    if (towns.length) {
                        const tw = Utils.randPick(towns);
                        r.posts.push({ q: tw.q, r: tw.r, name: tw.name });
                        r.capital -= 300;
                        MerchantHouses._rivalSpend(world, r, 300, tw);
                        if (MerchantHouses.postAt(player, tw.q, tw.r)) {
                            r.rivalry = _clamp(r.rivalry + 10, 0, 100);
                            out.notices.push({ icon: r.icon, title: 'A Rival Moves In', text: `${r.name} opens a post in ${tw.name}, beside yours — your factor will feel it.`, type: 'warning' });
                        }
                    }
                }
            }
            if (Utils.random() < cfg.lobbyChance * t.lobby) MerchantHouses._rivalLobby(player, world, r, out);
            if (r.rivalry >= cfg.slanderRivalry && c.posts.length && Utils.random() < cfg.slanderChance * t.slander) {
                const p = Utils.randPick(c.posts);
                if (MerchantHouses._rumor(player, world, 'merchant_slander', p.q, p.r, r.name, 0.6)) {
                    c.reputation = _clamp(c.reputation - 2, 0, 100);
                    MerchantHouses._news(player, world, `${r.name} badmouths ${c.name} in ${p.name}.`, '🗣️');
                }
            }
            if (r.capital < cfg.ruinCapital) MerchantHouses._ruin(player, world, r, out);
        }
        MerchantHouses._newcomer(player, world, m, cfg, day);
    },

    /**
     * A newcomer takes a fallen house's place (with or without the player's
     * company: quietWeek runs it too — before, a world whose player kept no
     * company lost its houses one by one and never saw another). A house name
     * whose last bearer fell (ruined or bought out) `newcomerYears` ago may
     * open its books again, under a new id. Its capital is raised from its
     * seat realm's towns (_makeRival). → the newcomer or null
     */
    _newcomer(player, world, m, cfg, day) {
        const active = m.rivals.filter(r => r.status === 'active').length;
        if (active >= cfg.minActive || Utils.random() >= cfg.newcomerChance) return null;
        const wait = _num(cfg.newcomerYears, 3) * 120;
        const defOf = (r) => r.defId || r.id;
        const busy = new Set(m.rivals.filter(r => r.status === 'active' || (r.endedDay != null && day - _num(r.endedDay) < wait)).map(defOf));
        const free = (MerchantHouses.data().rivalHouses || []).filter(d => !busy.has(d.id));
        if (!free.length) return null;
        const def = Utils.randPick(free);
        const rival = MerchantHouses._makeRival(def, world, MerchantHouses._towns(world), `${day}:${Utils.randInt(1, 1e6)}`, day);
        // (a name borne before: a new house under it, its own id — the old one's shares and listing stay its own)
        if (m.rivals.some(r => r.id === rival.id)) { rival.defId = def.id; rival.id = `${def.id}-${day}`; }
        m.rivals.push(rival);
        MerchantHouses._news(player, world, `${rival.name} opens its books in ${rival.seat ? rival.seat.name : 'the realm'}.`, rival.icon);
        return rival;
    },

    /**
     * The rival houses' week while the player has no company (the Bourse keeps
     * their shares trading, systems/bourse.js): the return on capital, the
     * dividend, ruin. Only the money side — no posts, lobbying or slander,
     * which need a company to act against. The caller supplies the dice (the
     * Bourse runs it on its own seeded stream).
     */
    quietWeek(player, world) {
        const m = MerchantHouses.state(player);
        if (m.company) return;
        const cfg = MerchantHouses.config().rivals;
        const day = _day(world);
        for (const r of m.rivals) {
            if (r.status !== 'active') continue;
            const t = MerchantHouses.temperament(r);
            const delta = MerchantHouses._rivalTrade(world, r, r.capital * (Utils.randFloat(cfg.weeklyReturn[0], cfg.weeklyReturn[1]) + t.returnBias));
            r.capital = Math.max(0, r.capital + delta);
            r.lastProfit = Math.round(delta);
            r.lastWeek = day;
            r.lastDividend = delta > 0 ? Math.round(MerchantHouses._rivalPayout(r, delta, cfg) * 100) / 100 : 0;
            r.capital -= r.lastDividend;
            // (the dividend goes to its shareholders, in the house's seat; the player's
            // Bourse shares are paid back out of that purse: systems/bourse.js)
            MerchantHouses._rivalSpend(world, r, r.lastDividend);
            MerchantHouses._rivalOverheads(world, r, cfg);
            if (r.capital < cfg.ruinCapital) MerchantHouses._ruin(player, world, r, null);
        }
        MerchantHouses._newcomer(player, world, m, cfg, day);
    },

    /**
     * What a rival house pays out of a week's profit (`delta`, already in
     * r.capital): dividendShare of it, and all of it once the house stands at
     * capitalCap. Every temperament's return leans positive, so a house that
     * always ploughed half back compounded without end: over centuries its
     * capital, and the dividends on its shares, ran to millions.
     */
    /**
     * A rival house's week of trade in real coin (2026-11): a gain is drawn out of the
     * purses of the towns it keeps posts in (at most 2% of each), a loss — goods sold
     * under cost, wages, a bad venture — paid into them (never more than it holds).
     * Returns the change in its capital.
     */
    _rivalTrade(world, r, delta) {
        if (!Number.isFinite(delta) || !delta || !world) return 0;
        const towns = MerchantHouses._rivalTowns(world, r);
        if (!towns.length) return 0;
        if (delta > 0) {
            const res = Economy.drawTowns(towns.map(s => ({ settlement: s, weight: Math.max(1, _num(s.population)) })), delta, 0.02);
            return Math.round(_num(res.paid) * 100) / 100;
        }
        const loss = Math.round(Math.min(-delta, Math.max(0, _num(r.capital))) * 100) / 100;
        if (!(loss > 0)) return 0;
        const each = Math.floor(loss / towns.length * 100) / 100;
        towns.forEach((s, i) => Economy.payTown(s, i === towns.length - 1 ? Math.round((loss - each * (towns.length - 1)) * 100) / 100 : each));
        return -loss;
    },

    /** The live towns of a rival house's posts (its seat first). */
    _rivalTowns(world, r) {
        if (!world || typeof world.getTile !== 'function' || !r) return [];
        const out = [];
        for (const p of [r.seat, ...(r.posts || [])]) {
            if (!p || !Number.isFinite(p.q)) continue;
            const t = world.getTile(p.q, p.r);
            const s = t && t.settlement;
            if (s && !out.includes(s)) out.push(s);
        }
        return out;
    },

    /** Coin a rival house pays out: into the town at `at`, else its seat's (or first post's) purse. */
    /** The town a rival house's coin is spent in: its seat's, else its first post's. */
    _rivalTown(world, r) {
        return MerchantHouses._rivalTowns(world, r)[0] || null;
    },

    _rivalSpend(world, r, amount, at = null) {
        if (!(amount > 0) || !world || typeof world.getTile !== 'function') return 0;
        const t = at && Number.isFinite(at.q) ? world.getTile(at.q, at.r) : null;
        const s = (t && t.settlement) || MerchantHouses._rivalTowns(world, r)[0] || null;
        return s ? Economy.payTown(s, Math.round(amount * 100) / 100) : 0;
    },

    /**
     * A rival house's week of running costs, paid into the towns of its posts: its
     * factors' and clerks' wages, the carters and boatmen, warehouse rents: a share
     * of the capital it keeps working (overheadShare), split among its towns. → what it paid.
     */
    _rivalOverheads(world, r, cfg) {
        const towns = MerchantHouses._rivalTowns(world, r);
        if (!towns.length) return 0;
        const want = Math.max(0, _num(r.capital)) * _num(cfg.overheadShare, 0);
        const cost = Math.round(Math.min(Math.max(0, _num(r.capital)), want) * 100) / 100;
        if (!(cost > 0)) return 0;
        const each = Math.floor(cost / towns.length * 100) / 100;
        towns.forEach((s, i) => Economy.payTown(s, i === towns.length - 1 ? Math.round((cost - each * (towns.length - 1)) * 100) / 100 : each));
        r.capital = Math.round((_num(r.capital) - cost) * 100) / 100;
        r.lastCosts = cost;
        return cost;
    },

    /**
     * The capital a rival house keeps working: workingPerPost for each post (its seat
     * counting as one), never past capitalCap. Profit past it is all paid out.
     */
    _rivalCap(r, cfg) {
        const cap = _num(cfg.capitalCap, 60000);
        const per = _num(cfg.workingPerPost, 0);
        if (!(per > 0)) return cap;
        return Math.min(cap, per * (1 + (r && Array.isArray(r.posts) ? r.posts.length : 0)));
    },

    _rivalPayout(r, delta, cfg) {
        if (!(delta > 0)) return 0;
        const div = delta * _num(cfg.dividendShare, 0.5);
        const cap = MerchantHouses._rivalCap(r, cfg);
        // Above the cap nothing is ploughed back (but never more than the week's profit)
        return Math.min(delta, Math.max(div, _num(r.capital) - cap));
    },

    _rivalLobby(player, world, r, out) {
        if (!r.posts.length || !r.specialty.length) return;
        const p = Utils.randPick(r.posts);
        const goodId = Utils.randPick(r.specialty);
        const tile = world.getTile(p.q, p.r);
        const s = tile && tile.settlement;
        if (!s || (s.monopolies && s.monopolies[goodId]) || !MerchantHouses._good(goodId)) return;
        const cfg = MerchantHouses.config().monopoly;
        const c = MerchantHouses.company(player);
        if (MerchantHouses._ownsSettlement(player, world, p.q, p.r)) {
            // Your own town: they come to your court (once at a time)
            if (Petitions.pending(player).some(pt => pt.defId === `merchant_monopoly_${r.id}`)) return;
            const bribe = Utils.randInt(cfg.rivalBribe[0], cfg.rivalBribe[1]);
            const goodName = _label(goodId);
            const def = {
                title: `${r.name} Seeks a Monopoly`, icon: r.icon,
                text: `{name}, factor of ${r.name}, sets a purse of ${bribe} gold before you: the house asks for the sole right to trade ${goodName} in {settlement}.`,
                requires: { holding: ['settlement'] }, expires: 10,
                ignore: { result: `${r.name} takes its purse elsewhere.`, effects: {} },
                choices: [
                    { id: 'grant', label: 'Grant the monopoly and take the purse', effects: { gold: bribe, faction: { merchants: 2, commons: -3 }, monopoly: { good: goodId, holder: r.id, holderName: r.name, days: cfg.days } }, result: `${r.name} alone may trade ${goodName} in {settlement} now.` },
                    { id: 'refuse', label: 'Refuse: the market stays open', effects: { faction: { merchants: -2, commons: 2 } }, result: `${r.name}'s factor pockets the purse and leaves.` },
                ],
            };
            if (c) def.choices.push({ id: 'own', label: `Grant it to ${c.name} instead`, effects: { faction: { merchants: -3 }, monopoly: { good: goodId, holder: 'player', holderName: c.name, days: cfg.days } }, result: `The ${goodName} trade of {settlement} is ${c.name}'s alone.` });
            Petitions.spawnCustom(player, world, `merchant_monopoly_${r.id}`, def, { kind: 'settlement', q: p.q, r: p.r, settlement: s });
            return;
        }
        if (Utils.random() >= 0.5) return;
        MerchantHouses._setMonopoly(s, goodId, r.id, r.name, _day(world), cfg.days);
        r.capital -= 200;
        MerchantHouses._rivalSpend(world, r, 200, p);
        MerchantHouses._news(player, world, `${r.name} buys the ${_label(goodId)} monopoly at ${p.name}.`, '👑');
        const post = MerchantHouses.postAt(player, p.q, p.r);
        if (post && post.orders.some(o => o.good === goodId)) {
            out.notices.push({ icon: '👑', title: 'Monopoly Granted', text: `${r.name} now holds the ${_label(goodId)} monopoly at ${p.name}; your factor there may not trade it.`, type: 'warning' });
        }
    },

    _contractWeek(player, world, out) {
        const m = MerchantHouses.state(player);
        const cfg = MerchantHouses.config().contracts;
        const day = _day(world);
        // Rivals bid for what's been left on the board
        const active = MerchantHouses.activeRivals(player);
        for (const contract of m.board.slice()) {
            if (day < contract.bidDay || !active.length) continue;
            const bidder = active.slice().sort((a, b) => (b.reputation + b.capital / 200) - (a.reputation + a.capital / 200))[0];
            if (Utils.random() < 0.5 * MerchantHouses.temperament(bidder).bid) {
                m.board = m.board.filter(x => x !== contract);
                // (its margin on the contract: paid by the towns it delivers to)
                bidder.capital += Math.max(0, MerchantHouses._rivalTrade(world, bidder, Math.round(contract.qty * contract.pay * 0.15)));
                bidder.reputation = _clamp(bidder.reputation + 2, 0, 100);
                MerchantHouses._news(player, world, `${bidder.name} takes the contract "${contract.title}".`, bidder.icon);
            }
        }
        if (m.board.length < cfg.maxBoard) {
            const n = Utils.randInt(cfg.spawnPerWeek[0], cfg.spawnPerWeek[1]);
            for (let i = 0; i < n && m.board.length < cfg.maxBoard; i++) {
                const ct = MerchantHouses._spawnContract(player, world);
                if (ct) out.notices.push({ icon: ct.icon, title: 'Contract Posted', text: `${ct.issuer}: ${ct.qty} ${_label(ct.good)} to ${ct.town} by day ${ct.deadline}, ${Utils.formatGold(ct.pay)}g each (Trading Company).`, type: 'info' });
            }
        }
    },

    _week(player, world, out) {
        const m = MerchantHouses.state(player);
        const c = m.company;
        for (const post of c.posts.slice()) MerchantHouses._runPost(player, world, post, out);
        for (const post of c.posts) MerchantHouses._robPost(player, world, post, out);
        MerchantHouses._contractWeek(player, world, out);
        MerchantHouses._rivalWeek(player, world, out);
        // Royal ventures
        const vcfg = MerchantHouses.config().ventures;
        if (m.ventures.length < vcfg.maxOpen && Utils.random() < vcfg.spawnChance) {
            const v = MerchantHouses._spawnVenture(player, world);
            if (v) out.notices.push({ icon: v.icon, title: 'A Royal Venture', text: `${v.text} (Trading Company → Investments)`, type: 'info' });
        }
        for (const post of c.posts) {
            if (post.suspicion >= MerchantHouses.config().factor.suspicionShown && !post.warned) {
                post.warned = true;
                out.notices.push({ icon: '🧾', title: 'The Books Look Thin', text: `The ${post.name} accounts don't add up. An audit may be in order.`, type: 'warning' });
            }
        }
        // A bad name fades slowly with honest trading
        if (c.reputation < MerchantHouses.config().found.startReputation) c.reputation += 1;
        c.weeks.unshift({ day: _day(world), income: Math.round(c.week.income || 0), expenses: Math.round(c.week.expenses || 0), capital: Math.round(c.capital) });
        const cap = MerchantHouses.config().weeksCap;
        if (c.weeks.length > cap) c.weeks.length = cap;
        c.week = { income: 0, expenses: 0 };
    },

    /**
     * The daily tick. Lapsed monopolies are cleared every week (no RNG);
     * everything else waits until the player has a company.
     * @returns {{ notices: object[] }}
     */
    processDay(player, world) {
        const out = { notices: [] };
        if (!player || !world) return out;
        const day = _day(world);
        if (day % 7 === 0) MerchantHouses.expireMonopolies(player, world);
        const c = MerchantHouses.company(player);
        if (!c) return out;
        const m = MerchantHouses.state(player);
        MerchantHouses.ensureRivals(player, world);

        // Convoys arriving
        for (const convoy of c.convoys.slice()) {
            if (day < convoy.arriveDay) continue;
            c.convoys = c.convoys.filter(v => v !== convoy);
            MerchantHouses._arriveConvoy(player, world, convoy, out);
        }
        // Deadlines
        for (const contract of c.contracts.slice()) {
            if (contract.status === 'accepted' && day > contract.deadline) MerchantHouses._failContract(player, world, contract, out);
        }
        m.board = m.board.filter(x => day <= x.deadline);
        // Ventures coming home; offers closing
        for (const stake of c.investments.ventures.slice()) {
            if (day < stake.resolveDay) continue;
            c.investments.ventures = c.investments.ventures.filter(x => x !== stake);
            MerchantHouses._resolveVenture(player, world, stake, out);
        }
        m.ventures = m.ventures.filter(v => day <= v.openUntil);

        if (day >= c.nextWeekDay) {
            c.nextWeekDay = day + 7;
            MerchantHouses._week(player, world, out);
        }
        return out;
    },

    // ── Winding up ──────────────────────────────────────────────
    // (no one-way doors: a company once founded can be wound up again)

    /**
     * Can the company be wound up now? Not while a convoy is on the road or
     * a royal venture is still out (both come home on their own: wait).
     * → { ok, reason, preview: { posts, contracts, shares, capital, outsidePct } }
     */
    canDissolve(player, world) {
        const c = MerchantHouses.company(player);
        if (!c) return { ok: false, reason: 'You have no company.' };
        const preview = {
            posts: (c.posts || []).length,
            contracts: (c.contracts || []).filter(x => x.status === 'accepted').length,
            shares: (MerchantHouses.state(player).rivals || []).filter(r => r.status === 'active' && _num(r.shares && r.shares.player) > 0).length,
            capital: Math.floor(_num(c.capital)),
            outsidePct: _clamp(_num(c.float && c.float.outside), 0, 99),
        };
        if ((c.convoys || []).length) {
            const last = Math.max(...c.convoys.map(v => _num(v.arriveDay)));
            return { ok: false, reason: `A convoy is still on the road (in by day ${last}): wind up once it is in.`, preview };
        }
        const out = (c.investments && c.investments.ventures) || [];
        if (out.length) {
            const last = Math.max(...out.map(v => _num(v.resolveDay)));
            return { ok: false, reason: `A royal venture still has your stake (home by day ${last}): wind up once it is back.`, preview };
        }
        return { ok: true, preview };
    },

    /**
     * Wind the company up: its open contracts are given up (broken), every
     * post is closed (its stock sold into the town's market, the buyers
     * paying out of the town's purse), its shares in rival houses are sold
     * back to their partners, and the capital left is paid out — the outside
     * shareholders their part (spent in the towns it traded in), the rest to
     * the owner's purse. The charters stay: a new company may be founded.
     * → { success, text, paidOut, toShareholders, sales }
     */
    dissolve(player, world) {
        const can = MerchantHouses.canDissolve(player, world);
        if (!can.ok) return { success: false, reason: can.reason };
        const m = MerchantHouses.state(player);
        const c = m.company;
        const name = c.name;
        const out = { notices: [] };
        for (const contract of c.contracts.slice()) {
            if (contract.status === 'accepted') MerchantHouses._failContract(player, world, contract, out);
        }
        c.contracts = [];
        // (where the outside shareholders spend their part: its first post's town, before the posts close)
        const p0 = c.posts && c.posts[0];
        const t0 = p0 && world && typeof world.getTile === 'function' ? world.getTile(p0.q, p0.r) : null;
        const spendAt = t0 && t0.settlement;
        let sales = 0;
        for (const post of c.posts.slice()) {
            const pt = world && typeof world.getTile === 'function' ? world.getTile(post.q, post.r) : null;
            // (a post whose town is gone: nothing left to sell it to)
            if (!(pt && pt.settlement)) { c.posts = c.posts.filter(p => p !== post); continue; }
            const res = MerchantHouses.closePost(player, world, post.id);
            if (res && res.success) sales += _num(res.earned);
        }
        for (const r of m.rivals) {
            if (r.status !== 'active' || !(_num(r.shares && r.shares.player) > 0)) continue;
            const res = MerchantHouses.sellShares(player, world, r.id, r.shares.player);
            if (res && res.success) sales += _num(res.earned);
        }
        const capital = Math.max(0, Math.floor(_num(c.capital)));
        const outside = _clamp(_num(c.float && c.float.outside), 0, 99) / 100;
        const theirs = Math.floor(capital * outside);
        const mine = capital - theirs;
        if (theirs > 0) {
            MerchantHouses._toTown(world, spendAt, theirs, player);
            c.flows.dividendsOut = _num(c.flows.dividendsOut) + theirs;
        }
        if (mine > 0) {
            player.gold = _num(player.gold) + mine;
            MerchantHouses._book(c, world, 'expenses', 'drawn', mine, 'Paid out on winding up');
        }
        c.capital = 0;
        if (!Array.isArray(m.wound)) m.wound = [];
        m.wound.unshift({ name, foundedDay: c.foundedDay, day: _day(world), paidOut: mine, toShareholders: theirs, reputation: c.reputation });
        if (m.wound.length > 6) m.wound.length = 6;
        m.company = null;
        MerchantHouses._news(player, world, `${name} is wound up: its posts closed, its stock sold, ${Utils.formatGold(mine)} gold paid out to its owner${theirs ? ` and ${Utils.formatGold(theirs)} to its shareholders` : ''}.`, '📕');
        const broken = out.notices.length;
        return {
            success: true, paidOut: mine, toShareholders: theirs, sales,
            text: `${name} is wound up. ${Utils.formatGold(mine)} gold comes to your purse${theirs ? `, ${Utils.formatGold(theirs)} to the outside shareholders` : ''}.${broken ? ` ${broken} open contract${broken === 1 ? ' is' : 's are'} given up, and the market talks.` : ''}`,
        };
    },
};
