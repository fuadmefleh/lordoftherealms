// ============================================
// FINANCE — Banks, Credit & Coin
// ============================================
// The money side of the world: banking houses that take deposits and lend,
// the player's credit standing, the crowns' war chests and debts, the purity
// of each realm's coin, and the rare panics when it all goes wrong.
//
// Banking houses — 3–5 named lending houses seated in capitals and cities
//   (picked from the map by a hash of the world seed: no RNG, no world-gen
//   change; created on the first daily tick or when a save loads). Each has
//   capital reserves (deposits are part of them, loans draw on them), an
//   interest rate that rises as reserves fall, and a relation with every
//   realm. Branches in the cities and capitals of its seat realm serve the
//   player as well as the seat.
// Deposits — earn a slow, safe rate (≈3–7.5% a game year) compounded daily,
//   and are at risk: when a house fails the receivers pay back only part.
// Loans — products from market.json → loanOptions (amount, flat interest for
//   the term, duration, minCredit), priced by the borrower's credit score and
//   the house's reserves. A missed day costs a late fee and extends the term;
//   being overdue escalates: bailiffs take goods from the packs (7 days), the
//   house seizes collateral — deposits with it, then properties, docked ships,
//   company capital (14 days, then weekly) — and at 30 days the debt is
//   declared in default: written off, the house blacklists the player, the
//   realm thinks less of them, the House loses Prestige, a large debt puts a
//   price on their head (Gossip bounty) and a very large one sends them to
//   the debtors' prison when caught in that realm's towns.
// Credit — a 300–850 score from repayment history, collateral (properties,
//   ships, the company, holdings, deposits), House Prestige and debt load;
//   it sets the borrowing limit, which products are offered and their rate.
// Crowns — kingdom.finance: a smoothed estimate of the crown's daily income,
//   war spending above it (warBurn × income a day at war), a reserve of
//   reserveDays of income. A crown at war (or raising a wonder) that falls
//   below its reserve borrows from the friendliest house with reserves to
//   spare; it pays its debts weekly from the treasury. A crown in crisis
//   (missed payments, unpaid armies, debt above its capacity) raises an
//   extraordinary levy (unrest), debases its coin (gold now, dearer markets
//   and less trust), or defaults (its lenders lose capital, may fail; its
//   stability and its relations with the houses suffer). The player can lend
//   to a crown through royal bonds: weekly coupons, the principal at
//   maturity, reputation and Prestige — and a haircut if the crown defaults.
// Coinage — kingdom.finance.purity, read by world/coinage.js: Economy.marketPrice
//   multiplies by Coinage.priceMultiplier (Finance.coinPriceMultiplier) and
//   KingdomStability.target adds Coinage.stabilityMod.
// Events — data/finance.json → events: runs on banks, lost ventures, crowns
//   seizing strongrooms, new silver at the mint; recorded in finance.history
//   for the heralds (systems/heralds.js) and townsfolk chatter.
//
// The daily tick draws from its own seeded stream (Utils.withRng, seeded by
// the world seed and the day) so it never reshuffles another system's dice;
// player actions draw no randomness at all. State: player.finance (banks,
// accounts, loans, bonds, credit history; saved with the player) and
// kingdom.finance (saved with the kingdom). Content in data/finance.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { PlayerInventory } from '../core/inventory.js';
import { Coinage } from '../world/coinage.js';
import { MoneySupply } from '../world/moneySupply.js';
import { Economy } from '../world/economy.js';
import { CrownBooks } from '../world/crownBooks.js';
import { KingdomAI } from '../world/kingdomAI.js';
import { Technology } from './technology.js';
import { House } from './house.js';
import { Gossip } from './gossip.js';
import { Ships } from './ships.js';
import { PenalLabour } from './penalLabour.js';
import { GoodsOwed } from './goodsOwed.js';
import { GroundGoods } from './groundGoods.js';
import { MerchantHouses } from './merchantHouses.js';
import { Ledger } from './ledger.js';
import { Names } from '../core/names.js';
// (written receipts and contracts trusted where people read: systems/literacy.js; run time only)
import { Literacy } from './literacy.js';

function _num(v, d = 0) {
    return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

function _clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

function _day(world) {
    return (world && Number.isFinite(world.day)) ? world.day : 0;
}

function _seed(world) {
    const p = world && world.generationParams;
    return (p && p.seed) || 0;
}

function _hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** A deterministic fraction in [0, 1) from a key. */
function _frac(key) {
    return (_hash(key) % 100000) / 100000;
}

function _between(range, f) {
    if (!Array.isArray(range)) return _num(range);
    const lo = _num(range[0]);
    const hi = _num(range[1], lo);
    return lo + (hi - lo) * f;
}

function _kingdom(world, id) {
    if (!world || id == null) return null;
    if (typeof world.getKingdom === 'function') return world.getKingdom(id) || null;
    return (world.kingdoms || []).find(k => k && k.id === id) || null;
}

function _settlements(world) {
    if (!world) return [];
    if (typeof world.getSettlementViews === 'function') return world.getSettlementViews();
    return typeof world.getAllSettlements === 'function' ? world.getAllSettlements() : [];
}

function _round2(v) {
    return Math.round(v * 100) / 100;
}

function _clampShare(v) {
    return Math.max(0, Math.min(1, v));
}

const CROWN_LENDER = 'crown:';

export const Finance = {

    // ──────────── DATA ────────────

    data() {
        return DataLoader.finance || (DataLoader.get && DataLoader.get('finance')) || {};
    },

    config() {
        return Finance.data().config || {};
    },

    cfg(section) {
        return Finance.config()[section] || {};
    },

    yearDays() {
        return Math.max(1, _num(Finance.config().yearDays, 120));
    },

    event(id) {
        return (Finance.data().events || []).find(e => e && e.id === id) || null;
    },

    /** Loan products: market.json → loanOptions (Banking's catalogue). */
    products() {
        return Banking.catalogue();
    },

    /** Debased coin's multiplier on a settlement's prices (world/coinage.js). */
    coinPriceMultiplier(world, settlement) {
        return Coinage.priceMultiplier(world, settlement);
    },

    // ──────────── STATE ────────────

    _blank() {
        return {
            initialized: false,
            banks: [],
            accounts: {},
            loans: [],
            bonds: [],
            credit: { onTime: 0, missed: 0, repaid: 0, defaults: 0, settled: 0, lastDefaultDay: null },
            blacklist: {},
            wanted: {},
            history: [],
            nextId: 1,
            nextBankId: 1,
            lastDay: null,
            stats: { interestEarned: 0, interestPaid: 0, couponsEarned: 0, seized: 0, lostInFailures: 0, borrowed: 0, bondsBought: 0 },
        };
    },

    /** Get (creating / backfilling) the player's finance record. */
    state(player) {
        if (!player) return Finance._blank();
        let st = player.finance;
        if (!st || typeof st !== 'object' || Array.isArray(st)) {
            player.finance = Finance._blank();
            return player.finance;
        }
        const blank = Finance._blank();
        if (typeof st.initialized !== 'boolean') st.initialized = false;
        for (const key of ['banks', 'loans', 'bonds', 'history']) if (!Array.isArray(st[key])) st[key] = [];
        for (const key of ['accounts', 'blacklist', 'wanted']) if (!st[key] || typeof st[key] !== 'object' || Array.isArray(st[key])) st[key] = {};
        st.credit = { ...blank.credit, ...(st.credit && typeof st.credit === 'object' ? st.credit : {}) };
        st.stats = { ...blank.stats, ...(st.stats && typeof st.stats === 'object' ? st.stats : {}) };
        if (!(st.nextId > 0)) st.nextId = st.loans.length + st.bonds.length + 1;
        if (!(st.nextBankId > 0)) st.nextBankId = st.banks.length + 1;
        if (st.lastDay === undefined) st.lastDay = null;
        for (const b of st.banks) {
            if (!b.relations || typeof b.relations !== 'object') b.relations = {};
            if (!b.status) b.status = 'open';
            if (b.panic === undefined) b.panic = null;
        }
        return st;
    },

    serialize(player) {
        return player && player.finance ? JSON.parse(JSON.stringify(player.finance)) : null;
    },

    /**
     * After a load: backfill the record, set up the banking houses (a hash of
     * the seed; no RNG) and fold any loans from the old royal-bank model
     * (player.loans) into the new one.
     */
    loadState(player, world = null) {
        const st = Finance.state(player);
        if (world && Array.isArray(world.kingdoms)) {
            if (!st.initialized) Finance._initBanks(world, st);
            Finance.migrateLegacyLoans(player, world);
        }
        return st;
    },

    /** The crown's finance record on a kingdom (created / backfilled). */
    kingdomState(kingdom) {
        if (!kingdom) return null;
        let f = kingdom.finance;
        if (!f || typeof f !== 'object') {
            f = kingdom.finance = { purity: 1, debt: [], income: 0, lastTreasury: null, missed: 0, unpaid: 0, levy: null, defaults: 0, lastDefaultDay: null, debasements: 0, lastDebaseDay: null, debtRatio: 0, borrowed: 0 };
        }
        if (typeof f.purity !== 'number' || !Number.isFinite(f.purity)) f.purity = 1;
        if (!Array.isArray(f.debt)) f.debt = [];
        for (const key of ['income', 'missed', 'unpaid', 'defaults', 'debasements', 'debtRatio', 'borrowed']) f[key] = _num(f[key]);
        if (f.lastTreasury === undefined) f.lastTreasury = null;
        if (f.levy === undefined) f.levy = null;
        if (f.lastDefaultDay === undefined) f.lastDefaultDay = null;
        if (f.lastDebaseDay === undefined) f.lastDebaseDay = null;
        return f;
    },

    /** A kingdom's finance record for reading (never created on read). */
    _kf(kingdom) {
        const f = kingdom && kingdom.finance;
        return f && typeof f === 'object' ? f : { purity: 1, debt: [], income: 0, debtRatio: 0, defaults: 0, lastDefaultDay: null };
    },

    // ──────────── BANKING HOUSES ────────────

    _initBanks(world, st) {
        st.initialized = true;
        if (st.banks.length) { Finance._crownHouses(world, st); return; }
        const B = Finance.cfg('banks');
        const alive = (world.kingdoms || []).filter(k => k && k.isAlive !== false);
        if (!alive.length) return;
        const n = _clamp(Math.round(alive.length / _num(B.perRealms, 2.5)), _num(B.min, 3), _num(B.max, 5));
        const types = B.seatTypes || ['capital', 'city'];
        const seed = _seed(world);
        const seats = _settlements(world)
            .filter(s => s && types.includes(s.type) && s.kingdom != null && Number.isFinite(s.q))
            .map(s => ({ s, score: _num(s.population, 1000) * (s.type === 'capital' ? 1.2 : 1) * (0.8 + 0.4 * _frac(`${seed}|bankSeat|${s.q},${s.r}`)) }))
            .sort((a, b) => b.score - a.score || (a.s.q - b.s.q) || (a.s.r - b.s.r));
        const realms = new Set();
        for (const { s } of seats) {
            if (st.banks.length >= n) break;
            if (realms.has(s.kingdom)) continue;
            const k = _kingdom(world, s.kingdom);
            if (!k || k.isAlive === false) continue;
            realms.add(s.kingdom);
            Finance._newBank(world, st, s);
        }
        // ...and then every realm that strikes coin keeps a house of its own
        Finance._crownHouses(world, st);
    },

    /**
     * A realm that strikes its own coin has a banking house of its own: found
     * one in its capital (else its largest city or town) for every living
     * realm with a mint and no open house — a new realm, or one whose house
     * is gone and not about to be refounded. banks.everyRealm turns it off.
     * → the houses founded
     */
    _crownHouses(world, st, opts = {}) {
        const B = Finance.cfg('banks');
        if (B.everyRealm === false) return [];
        const made = [];
        const day = _day(world);
        const seats = _settlements(world).filter(s => s && s.kingdom != null && Number.isFinite(s.q));
        const rank = { capital: 4, city: 3, town: 2, village: 1 };
        for (const k of world.kingdoms || []) {
            if (!k || k.isAlive === false || k.id == null) continue;
            // Only a realm with coin of its own (world/moneySupply.js) — not the barter of the dawn
            if (MoneySupply.enabled() && !MoneySupply.realm(world, k.id)) continue;
            const has = st.banks.some(b => b && b.kingdomId === k.id && (b.status === 'open'
                || (b.status === 'failed' && !b.refounded && day - _num(b.failedDay) < _num(B.refoundDays, 90))));
            if (has) continue;
            const mine = seats.filter(s => s.kingdom === k.id && s.type !== 'village')
                .sort((a, b) => (rank[b.type] || 0) - (rank[a.type] || 0) || _num(b.population) - _num(a.population) || (a.q - b.q) || (a.r - b.r));
            const seat = mine[0];
            if (!seat) continue;
            const nb = Finance._newBank(world, st, seat);
            // Founded in a running world, its capital is raised in the realm — the crown's chests and
            // the seat's merchants — not struck from nothing (the coin census counts the vaults)
            if (opts.funded && !Finance._raiseCapital(world, k, seat, nb)) {
                // Not enough coin in the realm yet: try another week
                st.banks.splice(st.banks.indexOf(nb), 1);
                continue;
            }
            made.push(nb);
            if (st.initialized && day > 0) Finance._record(st, world, { kind: 'bank_founded', bankId: nb.id, bank: nb.name, kingdomId: nb.kingdomId, place: nb.seat });
        }
        return made;
    },

    /**
     * A house founded in a running world raises its capital in its realm: up to half
     * of it from the crown's chests (at most half of what they hold), the rest from
     * the seat town's merchants (at most half their purse). Sets the house's capital
     * and founding capital to what was raised → true, or puts the coin back and →
     * false when it comes to less than banks.minCrownHouse.
     */
    _raiseCapital(world, k, seat, nb, opts = {}) {
        const B = Finance.cfg('banks');
        const want = _num(nb.capital);
        // (a refounded house: its partners are the realm's merchants — banks.refoundTownShare of
        // each town's purse at most, by its people — and the crown puts nothing in)
        const crownShare = opts.crown === false ? 0 : 0.5;
        const fromCrown = k ? Math.min(want * crownShare, Math.max(0, _num(k.treasury)) * 0.5) : 0;
        const town = (world.getTile && world.getTile(seat.q, seat.r) || {}).settlement || seat;
        const drawn = [];
        let fromTown = 0;
        if (opts.realm && k) {
            const towns = Economy.realmTowns(k, world).filter(t => Economy.townPurse(t.settlement) != null)
                .map(t => ({ settlement: t.settlement, weight: Math.max(1, _num(t.settlement.population)) }));
            const res = Economy.drawTowns(towns, want - fromCrown, _clamp(_num(B.refoundTownShare, 0.3), 0, 1));
            fromTown = _num(res.paid);
            for (const t of res.towns || []) drawn.push(t);
        } else {
            fromTown = Economy.drawTown(town, Math.min(want - fromCrown, Math.max(0, _num(Economy.townPurse(town))) * 0.5)) || 0;
            if (fromTown > 0) drawn.push({ settlement: town, paid: fromTown });
        }
        const raised = Math.floor(fromCrown + fromTown);
        if (raised < _num(B.minCrownHouse, 3000)) {
            // (not enough coin in the realm yet: every town has its coin back)
            for (const d of drawn) Economy.payTown(d.settlement, _num(d.paid));
            return false;
        }
        if (k) k.treasury = _num(k.treasury) - fromCrown;
        // (the odd fraction floored off stays with the seat town)
        if (fromCrown + fromTown - raised > 0) Economy.payTown(town, fromCrown + fromTown - raised);
        nb.capital = raised;
        nb.baseCapital = raised;
        return true;
    },

    /**
     * Coin a banking house pays out — a failed house's receivers, the depositors a
     * run sends home, a lost venture's shippers — lands in its seat town's purse
     * (or, with no purse there, its realm's chests): it never just vanishes. → paid.
     */
    _ownPayOut(world, bank, amount) {
        const a = _round2(Math.max(0, _num(amount)));
        if (!(a > 0)) return 0;
        if (!Finance._payOut(world, bank, a)) MoneySupply.leak(world, -a, 'bankPaidOut');
        return a;
    },

    /** Coin into the player's house out of its seat town's purse: up to `amount`, at most `share` of the purse. Returns drawn. */
    _ownDraw(world, bank, amount, share = 0.05) {
        const town = Finance._seatOf(world, bank);
        const have = Economy.townPurse(town);
        if (have == null) return 0;
        return _round2(Economy.drawTown(town, Math.min(_num(amount), Math.max(0, have) * _clamp(share, 0, 1))));
    },

    _payOut(world, bank, amount) {
        const a = _round2(Math.max(0, _num(amount)));
        if (!(a > 0)) return 0;
        const t = world && typeof world.getTile === 'function' ? world.getTile(bank.q, bank.r) : null;
        const town = t && t.settlement;
        if (town && town.economy && Number.isFinite(town.economy.gold)) {
            town.economy.gold = _round2(town.economy.gold + a);
            return a;
        }
        const k = _kingdom(world, bank.kingdomId);
        if (k && k.isAlive !== false) { k.treasury = _num(k.treasury) + a; return a; }
        return 0;
    },

    _newBank(world, st, seat) {
        const B = Finance.cfg('banks');
        const seed = _seed(world);
        const id = `bank${st.nextBankId++}`;
        const names = Finance.data().names || [];
        const used = new Set(st.banks.map(b => b.name));
        let name = `The Bank of ${seat.name || 'the realm'}`;
        if (names.length) {
            const start = _hash(`${seed}|bankName|${id}`) % names.length;
            for (let i = 0; i < names.length; i++) {
                const cand = names[(start + i) % names.length];
                if (!used.has(cand)) { name = cand; break; }
            }
        }
        const k = _kingdom(world, seat.kingdom);
        const pop = _num(k && k.population) || _num(seat.population, 5000) * 3;
        const jitter = _between(B.capitalJitter || [0.8, 1.25], _frac(`${seed}|bankCapital|${id}`));
        const capital = Math.round((_num(B.capitalBase, 15000) + _num(B.capitalPerHead, 4) * pop) * jitter);
        const relations = {};
        for (const kk of world.kingdoms || []) {
            if (!kk || kk.id == null) continue;
            relations[kk.id] = _num(B.relationStart, 40) + (kk.id === seat.kingdom ? _num(B.relationSeat, 25) : 0);
        }
        const bank = {
            id, name, q: seat.q, r: seat.r, seat: seat.name || 'a city', kingdomId: seat.kingdom,
            capital, baseCapital: capital, status: 'open', panic: null, relations,
            founded: _day(world), failedDay: null, refounded: false,
        };
        st.banks.push(bank);
        return bank;
    },

    bank(player, id) {
        const st = player && player.finance;
        return (st && Array.isArray(st.banks) ? st.banks.find(b => b && b.id === id) : null) || null;
    },

    /** Houses still trading. */
    openBanks(player) {
        const st = player && player.finance;
        return st && Array.isArray(st.banks) ? st.banks.filter(b => b && b.status === 'open') : [];
    },

    /** Reserves against what the house started with (1 = as founded). */
    reserveRatio(bank) {
        if (bank && bank.owner === 'player') return _num(bank.capital) / Math.max(1, Finance.ownReserveNeed(bank));
        return bank ? _num(bank.capital) / Math.max(1, _num(bank.baseCapital, 1)) : 0;
    },

    inPanic(bank, day) {
        return !!(bank && bank.panic && _num(bank.panic.until) >= day);
    },

    /** Houses that serve the player on this tile: the seat, or a branch in its realm's cities. */
    banksAt(player, world, tile) {
        const s = tile && tile.settlement;
        if (!s) return [];
        const B = Finance.cfg('banks');
        const branch = B.branchTypes || ['capital', 'city'];
        // Every great house keeps an agent in every capital (banks.agentsIn), so no crown's seat is without a bank
        const agents = Array.isArray(B.agentsIn) ? B.agentsIn : ['capital'];
        if (agents.includes(s.type)) return Finance.openBanks(player);
        return Finance.openBanks(player).filter(b => (b.q === tile.q && b.r === tile.r)
            || (branch.includes(s.type) && s.kingdom != null && s.kingdom === b.kingdomId));
    },

    _here(player, world) {
        return world && typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
    },

    _serves(player, world, bank) {
        const tile = Finance._here(player, world);
        return Finance.banksAt(player, world, tile).some(b => b.id === bank.id);
    },

    /** The yearly rate a house pays on deposits (higher when it is short of coin). */
    depositApr(bank) {
        const D = Finance.cfg('deposits');
        const B = Finance.cfg('banks');
        const short = _num(B.targetReserve, 0.8) - Finance.reserveRatio(bank);
        return _clamp(_num(D.apr, 0.045) * (1 + short * _num(D.reserveSensitivity, 0.5)), _num(D.minApr, 0.03), _num(D.maxApr, 0.075));
    },

    // ──────────── THE PLAYER'S OWN HOUSE ────────────
    // A house the player charters is one more entry in st.banks (owner:
    // 'player'), so the crowns borrow from it and runs, ventures, seizures and
    // failure reach it like any other. On top of that it keeps the books only
    // an owner sees: the townsfolk's deposits (bank.publicDeposits, a debt to
    // them), the merchant loan book (bank.loanBook), the lending policy and a
    // daily profit account. bank.capital stays what it is for every house —
    // the coin in the vault — so equity = vault + loan book + crown loans −
    // deposits.

    /** The player's open house, if any. */
    ownBank(player) {
        return Finance.openBanks(player).find(b => b.owner === 'player') || null;
    },

    /** The coin the house must keep against its depositors. */
    ownReserveNeed(bank) {
        const P = Finance.cfg('playerBank');
        return Math.max(_num(P.reserveFloor, 1500), _num(bank && bank.publicDeposits) * _num(P.reserveShare, 0.35));
    },

    ownPolicy(bank) {
        const pol = Finance.cfg('playerBank').policies || {};
        return pol[bank && bank.policy] || pol.steady || { lend: 0.6, apr: 0.18, lossApr: 0.03, crowns: true };
    },

    /** What the crowns owe a house. */
    crownLoansOf(world, bankId) {
        let owed = 0;
        for (const k of (world && world.kingdoms) || []) {
            const f = k && k.finance;
            if (f && Array.isArray(f.debt)) for (const d of f.debt) if (d && d.bankId === bankId) owed += _num(d.owed);
        }
        return owed;
    },

    /** The house's worth to its owner: vault + loan book + crown loans − deposits. */
    ownEquity(world, bank) {
        if (!bank || bank.status !== 'open') return 0;
        return _num(bank.capital) + _num(bank.loanBook) + Finance.crownLoansOf(world, bank.id) - _num(bank.publicDeposits);
    },

    /** The settlement that seats a house (its tile's settlement). */
    _seatOf(world, bank) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(bank.q, bank.r) : null;
        return (t && t.settlement) || null;
    },

    /** How far the townsfolk trust the house with their savings (scales the deposits it draws). */
    ownTrust(player, world, bank) {
        const T = Finance.cfg('playerBank').trust || {};
        const day = _day(world);
        const rep = _num(player && player.reputation && player.reputation[bank.kingdomId]);
        const years = Math.max(0, day - _num(bank.founded, day)) / Finance.yearDays();
        let t = _num(T.base, 0.6) + rep * _num(T.perRep, 0.006) + Math.min(_num(T.ageMax, 0.3), years * _num(T.agePerYear, 0.1));
        if (bank.lastRunDay != null && day - bank.lastRunDay < _num(T.afterRunDays, 60)) t -= _num(T.runPenalty, 0.3);
        // (a lettered town trusts a written receipt and a contract: systems/literacy.js)
        t += Literacy.bankTrust(world, Finance._seatOf(world, bank));
        return _clamp(t, _num(T.min, 0.25), _num(T.max, 1.3));
    },

    /**
     * Can the player charter a house where they stand? → { ok, reason, fee,
     * minCapital, capitalOptions, seat, kingdom }.
     */
    charterTerms(player, world) {
        const P = Finance.cfg('playerBank');
        const tile = Finance._here(player, world);
        const s = tile && tile.settlement;
        const res = { ok: false, reason: null, fee: _num(P.charterFee, 2500), minCapital: _num(P.minCapital, 5000), capitalOptions: P.capitalOptions || [5000, 10000, 25000], seat: s ? s.name : null, kingdom: null };
        if (!s) { res.reason = 'A house is chartered in a city or capital.'; return res; }
        if (!(P.seatTypes || ['capital', 'city']).includes(s.type)) { res.reason = `Only a city or capital can seat a banking house (${s.name} is a ${s.type}).`; return res; }
        const k = _kingdom(world, s.kingdom);
        if (!k || k.isAlive === false) { res.reason = 'No crown here grants charters.'; return res; }
        res.kingdom = k.name;
        if (s.type === 'capital') res.fee = Math.round(res.fee * _num(P.capitalSeatFeeMult, 1.5));
        const st = Finance.state(player);
        const own = Finance.ownBank(player);
        if (own) { res.reason = `You already own ${own.name}.`; return res; }
        if (st.banks.some(b => b.status === 'open' && b.q === tile.q && b.r === tile.r)) { res.reason = `${s.name} already seats a banking house.`; return res; }
        if (Object.keys(st.blacklist).length) { res.reason = 'No crown charters a known defaulter: make good your old debts first.'; return res; }
        const rep = _num(player.reputation && player.reputation[s.kingdom]);
        if (rep < _num(P.minReputation, 10)) { res.reason = `${k.name} charters only those it trusts (reputation ${_num(P.minReputation, 10)}+, yours ${Math.round(rep)}).`; return res; }
        if (_num(player.gold) < res.fee + res.minCapital) { res.reason = `A charter costs ${Utils.formatGold(res.fee)}g and the house needs at least ${Utils.formatGold(res.minCapital)}g paid in.`; return res; }
        res.ok = true;
        return res;
    },

    /** Charter a house where the player stands, paying `capital` into its vault. */
    foundBank(player, world, capital, name = null) {
        const terms = Finance.charterTerms(player, world);
        if (!terms.ok) return { success: false, reason: terms.reason };
        capital = Math.floor(_num(capital));
        if (capital < terms.minCapital) return { success: false, reason: `Pay in at least ${Utils.formatGold(terms.minCapital)}g.` };
        if (_num(player.gold) < capital + terms.fee) return { success: false, reason: `You need ${Utils.formatGold(capital + terms.fee)}g (charter ${Utils.formatGold(terms.fee)}g + capital ${Utils.formatGold(capital)}g).` };
        const st = Finance.state(player);
        if (!st.initialized) Finance._initBanks(world, st);
        const tile = Finance._here(player, world);
        const s = tile.settlement;
        const k = _kingdom(world, s.kingdom);
        const bank = Finance._newBank(world, st, { q: tile.q, r: tile.r, name: s.name, kingdom: s.kingdom, population: s.population });
        const clean = String(name || '').replace(/[<>"'&]/g, '').trim().slice(0, 40);
        const surname = player.lastName || (player.house && player.house.name) || player.name || 'the Founder';
        bank.name = clean || `The House of ${surname}`;
        bank.owner = 'player';
        bank.capital = capital;
        bank.baseCapital = capital;
        bank.paidIn = capital;
        bank.publicDeposits = 0;
        bank.loanBook = 0;
        bank.policy = 'steady';
        bank.book = { profit: 0, drawn: 0, days: [] };
        bank.lastRunDay = null;
        player.gold -= capital + terms.fee;
        if (k) k.treasury = _num(k.treasury) + terms.fee;
        else Finance._spendNear(world, player, terms.fee);
        Ledger.record(player, 'bankCharter', -terms.fee);
        Ledger.record(player, 'bankCapital', -capital);
        Finance._record(st, world, { kind: 'bank_founded', bankId: bank.id, bank: bank.name, kingdomId: bank.kingdomId, place: bank.seat });
        return { success: true, bank, text: `${terms.kingdom} grants the charter. ${bank.name} opens its counters in ${s.name} with ${Utils.formatGold(capital)}g in the vault.` };
    },

    _ownAtSeat(player, world, bank) {
        const t = Finance._here(player, world);
        return !!(t && bank && t.q === bank.q && t.r === bank.r);
    },

    /** Pay more of the player's gold into the house's vault. */
    injectCapital(player, world, amount) {
        const bank = Finance.ownBank(player);
        amount = Math.floor(_num(amount));
        if (!bank) return { success: false, reason: 'You own no banking house.' };
        if (!Finance._ownAtSeat(player, world, bank)) return { success: false, reason: `The strongroom is in ${bank.seat}.` };
        if (amount <= 0 || _num(player.gold) < amount) return { success: false, reason: 'Not enough gold.' };
        player.gold -= amount;
        bank.capital = _num(bank.capital) + amount;
        bank.paidIn = _num(bank.paidIn) + amount;
        Ledger.record(player, 'bankCapital', -amount);
        return { success: true, text: `${Utils.formatGold(amount)}g into the vault of ${bank.name}.` };
    },

    /** The most the owner can take out and still keep the reserve the depositors need. */
    drawable(bank) {
        if (!bank || bank.status !== 'open') return 0;
        const P = Finance.cfg('playerBank');
        return Math.max(0, Math.floor(_num(bank.capital) - Finance.ownReserveNeed(bank) * _num(P.drawFloor, 1.2)));
    },

    /** Take coin out of the house (profit, or capital while the reserve allows). */
    drawFromBank(player, world, amount = null) {
        const bank = Finance.ownBank(player);
        if (!bank) return { success: false, reason: 'You own no banking house.' };
        if (!Finance._ownAtSeat(player, world, bank)) return { success: false, reason: `The strongroom is in ${bank.seat}.` };
        if (Finance.inPanic(bank, _day(world))) return { success: false, reason: 'Not during a run: every coin is wanted at the counters.' };
        const room = Finance.drawable(bank);
        const want = Math.floor(amount == null ? room : Math.min(_num(amount), room));
        if (want <= 0) return { success: false, reason: 'The vault holds no more than the depositors need.' };
        bank.capital -= want;
        bank.paidIn = Math.max(0, _num(bank.paidIn) - want);
        bank.book.drawn = _num(bank.book.drawn) + want;
        player.gold = _num(player.gold) + want;
        Ledger.record(player, 'bankCapital', want);
        return { success: true, amount: want, text: `You draw ${Utils.formatGold(want)}g from ${bank.name}.` };
    },

    /** Lending policy: cautious, steady or bold. */
    setBankPolicy(player, policy) {
        const bank = Finance.ownBank(player);
        const pol = Finance.cfg('playerBank').policies || {};
        if (!bank) return { success: false, reason: 'You own no banking house.' };
        if (!pol[policy]) return { success: false, reason: 'No such policy.' };
        bank.policy = policy;
        return { success: true, text: `${bank.name} now follows a ${(pol[policy].label || policy).toLowerCase()} policy.` };
    },

    /**
     * Wind the house up: the depositors are paid from the vault, the loan
     * book is called in (at a loss), the crowns' debts are sold to another
     * house at a discount, and what is left comes to the owner.
     */
    windUpBank(player, world) {
        const bank = Finance.ownBank(player);
        const P = Finance.cfg('playerBank');
        if (!bank) return { success: false, reason: 'You own no banking house.' };
        if (!Finance._ownAtSeat(player, world, bank)) return { success: false, reason: `The house is wound up in ${bank.seat}.` };
        if (Finance.inPanic(bank, _day(world))) return { success: false, reason: 'Not during a run.' };
        const buyer = Finance.openBanks(player).find(b => b.id !== bank.id && b.owner !== 'player') || null;
        const crownAsk = Math.floor(Finance.crownLoansOf(world, bank.id) * (buyer ? _num(P.crownSaleShare, 0.7) : 0));
        const recoverAsk = Math.floor(_num(bank.loanBook) * _num(P.windUpRecovery, 0.85));
        const est = Math.floor(_num(bank.capital) + recoverAsk + Math.min(crownAsk, Math.max(0, _num(buyer && buyer.capital))) - _num(bank.publicDeposits));
        if (est < 0) return { success: false, reason: `The house cannot pay its depositors in full (${Utils.formatGold(-est)}g short): put more in first.` };
        // The coin, for real: the merchants repay the book out of the realm's purses (what
        // they can), the buying house pays for the crowns' debts out of its vault, the
        // depositors are paid into the seat town's purse; the owner takes what is left
        const recovered = Finance._merchantInterest(world, bank, recoverAsk, _num(P.windUpTownShare, 0.5));
        const crown = buyer ? Math.min(crownAsk, Math.floor(Math.max(0, _num(buyer.capital)))) : 0;
        if (crown > 0) buyer.capital = _round2(_num(buyer.capital) - crown);
        const pot = _round2(Math.max(0, _num(bank.capital)) + recovered + crown);
        const toDepositors = Finance._ownPayOut(world, bank, Math.min(pot, _num(bank.publicDeposits)));
        const net = _round2(pot - toDepositors);
        for (const k of world.kingdoms || []) {
            const f = k && k.finance;
            if (!f || !Array.isArray(f.debt)) continue;
            if (buyer) for (const d of f.debt) if (d.bankId === bank.id) d.bankId = buyer.id;
            f.debt = f.debt.filter(d => d.bankId !== bank.id);
        }
        bank.status = 'closed';
        bank.capital = 0;
        bank.loanBook = 0;
        bank.publicDeposits = 0;
        bank.refounded = true;
        player.gold = _num(player.gold) + net;
        Ledger.record(player, 'bankCapital', net);
        Finance._record(Finance.state(player), world, { kind: 'bank_closed', bankId: bank.id, bank: bank.name, kingdomId: bank.kingdomId, place: bank.seat });
        return { success: true, amount: net, text: `${bank.name} pays its depositors and shuts its doors. ${Utils.formatGold(net)}g comes to you.` };
    },

    /** The owner's view of the books (null when the player owns no house). */
    ownBook(player, world) {
        const bank = Finance.ownBank(player);
        if (!bank) return null;
        const days = (bank.book && bank.book.days) || [];
        const sum = (n, key) => days.slice(-n).reduce((s, d) => s + _num(d[key]), 0);
        const seat = Finance._seatOf(world, bank);
        return {
            bank, policy: bank.policy, policyDef: Finance.ownPolicy(bank),
            vault: Math.floor(_num(bank.capital)), deposits: Math.floor(_num(bank.publicDeposits)), loanBook: Math.floor(_num(bank.loanBook)),
            crownLoans: Math.floor(Finance.crownLoansOf(world, bank.id)), equity: Math.floor(Finance.ownEquity(world, bank)),
            paidIn: Math.floor(_num(bank.paidIn)), need: Math.floor(Finance.ownReserveNeed(bank)), ratio: Finance.reserveRatio(bank),
            trust: Finance.ownTrust(player, world, bank), depositApr: Finance.depositApr(bank), drawable: Finance.drawable(bank),
            profit30: Math.round(sum(30, 'profit')), interest30: Math.round(sum(30, 'interest')), paidOut30: Math.round(sum(30, 'depInterest')),
            losses30: Math.round(sum(30, 'losses')), costs30: Math.round(sum(30, 'costs')), profitAll: Math.round(_num(bank.book && bank.book.profit)),
            drawn: Math.floor(_num(bank.book && bank.book.drawn)), seatPopulation: _num(seat && seat.population),
            atSeat: Finance._ownAtSeat(player, world, bank), panic: Finance.inPanic(bank, _day(world)),
        };
    },

    /** One day of the player's house: deposits come and go, the loan book earns and loses, clerks are paid. */
    _ownedBankDay(world, player, st, bank, out) {
        const P = Finance.cfg('playerBank');
        const yd = Finance.yearDays();
        const day = _day(world);
        const pol = Finance.ownPolicy(bank);
        const k = _kingdom(world, bank.kingdomId);
        const seat = Finance._seatOf(world, bank);
        bank.publicDeposits = _num(bank.publicDeposits);
        bank.loanBook = _num(bank.loanBook);
        if (!bank.book || typeof bank.book !== 'object') bank.book = { profit: 0, drawn: 0, days: [] };
        if (!Array.isArray(bank.book.days)) bank.book.days = [];
        const rec = { day, interest: 0, depInterest: 0, losses: 0, costs: 0, profit: 0 };

        if (Finance.inPanic(bank, day)) {
            // A run: each day the depositors take their coin. Short of it, the
            // house calls in loans at a loss; with nothing left to call, it fails
            const pull = Math.min(bank.publicDeposits, Math.ceil(bank.publicDeposits * _num(P.runWithdrawShare, 0.12)));
            const recovery = _num(P.runCallRecovery, 0.8);
            const short = pull - Math.max(0, _num(bank.capital));
            if (short > bank.loanBook * recovery) {
                Finance._fail(world, player, st, bank, out);
                return;
            }
            if (short > 0) {
                // (the loans called in are repaid by the merchants, out of the realm's purses)
                const got = Finance._merchantInterest(world, bank, short, _num(P.callTownShare, 0.25));
                const call = got / recovery;
                rec.losses += call - got;
                bank.loanBook = Math.max(0, bank.loanBook - call);
                bank.capital = _num(bank.capital) + got;
            }
            // (the depositors carry their coin home: into the seat town's purse, at most what the vault holds)
            const paid = Finance._ownPayOut(world, bank, Math.min(pull, Math.max(0, _num(bank.capital))));
            bank.capital -= paid;
            bank.publicDeposits -= paid;
        } else {
            // Deposits drift toward what the town will trust the house with: the townsfolk's
            // savings come out of the seat town's purse (at most depositTownShare of it a day)
            // and go back into it as they are withdrawn
            const target = _num(seat && seat.population, 4000) * _num(P.depositsPerHead, 2.5) * Finance.ownTrust(player, world, bank);
            const move = (target - bank.publicDeposits) * _num(P.depositDrift, 0.03);
            let flow = 0;
            if (move < 0) flow = -Finance._ownPayOut(world, bank, Math.min(-move, bank.publicDeposits, Math.max(0, _num(bank.capital))));
            else if (move > 0) flow = Finance._ownDraw(world, bank, move, _num(P.depositTownShare, 0.05));
            bank.publicDeposits += flow;
            bank.capital = _num(bank.capital) + flow;
        }

        // The loan book moves toward the policy's share of what the house holds
        // (called in during a run), never lending out the depositors' reserve
        const lendable = Math.max(0, _num(bank.capital) + bank.loanBook);
        const targetBook = Finance.inPanic(bank, day) ? bank.loanBook : lendable * _num(pol.lend, 0.6);
        let shift = (targetBook - bank.loanBook) * _num(P.bookDrift, 0.05);
        if (shift > 0) shift = Math.min(shift, Math.max(0, _num(bank.capital) - Finance.ownReserveNeed(bank) * _num(P.lendFloor, 0.5)));
        // (a loan is real coin paid into the realm's towns; a shrinking book is repaid out of them)
        if (shift > 0) shift = Finance._lendToTowns(world, bank, _round2(shift));
        else if (shift < 0) shift = -Finance._merchantInterest(world, bank, Math.min(bank.loanBook, -shift));
        bank.loanBook += shift;
        bank.capital -= shift;

        // What the merchants pay (out of the realm's purses), and what they never will
        // (a bad debt: the coin is already in the towns)
        rec.interest = Finance._merchantInterest(world, bank, bank.loanBook * _num(pol.apr, 0.18) / yd);
        let lossApr = _num(pol.lossApr, 0.03);
        if (k && Array.isArray(k.wars) && k.wars.length) lossApr *= _num(P.warLossMult, 2);
        let losses = bank.loanBook * lossApr / yd * (0.5 + Utils.random());
        const bad = P.badDebt || {};
        if (bank.loanBook > 0 && Utils.random() < _num(bad.chance, 0.003) * _num(pol.riskMult, 1)) {
            const hit = bank.loanBook * _between(bad.share || [0.04, 0.1], Utils.random());
            losses += hit;
            Finance._note(out, '📉', `A bad debt at ${bank.name}`, `A merchant who borrowed from your house has gone under, owing ${Utils.formatGold(hit)}g.`, 'warning');
        }
        losses = Math.min(losses, bank.loanBook);
        bank.loanBook -= losses;
        rec.losses += losses;

        // Interest to the depositors and the clerks' wages, from the vault
        rec.depInterest = bank.publicDeposits * Finance.depositApr(bank) / yd;
        rec.costs = _num(P.clerksPerDay, 2) + (bank.publicDeposits + bank.loanBook) / 1000 * _num(P.costPerThousand, 0.02);
        // (the depositors' interest and the clerks' wages are spent in the seat town; what the
        // vault cannot pay is owed: the vault goes into the red, and no coin is made for it)
        bank.capital = _num(bank.capital) + rec.interest;
        Finance._ownPayOut(world, bank, Math.min(rec.depInterest + rec.costs, Math.max(0, bank.capital)));
        bank.capital -= rec.depInterest + rec.costs;
        rec.profit = rec.interest - rec.depInterest - rec.losses - rec.costs;

        for (const key of ['interest', 'depInterest', 'losses', 'costs', 'profit']) rec[key] = _round2(rec[key]);
        bank.book.profit = _round2(_num(bank.book.profit) + rec.profit);
        bank.book.days.push(rec);
        if (bank.book.days.length > 120) bank.book.days.splice(0, bank.book.days.length - 120);
        bank.capital = _round2(bank.capital);
        bank.publicDeposits = _round2(Math.max(0, bank.publicDeposits));
        bank.loanBook = _round2(Math.max(0, bank.loanBook));
        // A vault in the red with nothing to call in: the counters close
        if (bank.capital < 0 && bank.loanBook <= 0 && !Finance.inPanic(bank, day)) Finance._startRun(world, player, st, bank, out, 'an empty vault');
    },

    // ──────────── CREDIT ────────────

    _propertyValue(prop) {
        const pt = (DataLoader._gamedata && DataLoader._gamedata.playerEconomy && DataLoader._gamedata.playerEconomy.PROPERTY_TYPES) || {};
        const def = pt[String(prop && prop.type || '').toUpperCase()];
        return _num(def && def.cost, 500);
    },

    _holdingCount(player, world) {
        if (!world || !Array.isArray(world.kingdoms)) return 0;
        let n = 0;
        for (const s of _settlements(world)) {
            const tile = world.getTile ? world.getTile(s.q, s.r) : null;
            const live = tile && tile.settlement;
            if (live && live.holding && typeof live.holding === 'object' && !live.holding.lost) n++;
        }
        return n;
    },

    /** What the player owns that a lender could take: { total, properties, ships, company, holdings, deposits }. */
    collateral(player, world) {
        const C = Finance.cfg('credit');
        const properties = (player && player.properties || []).reduce((s, p) => s + Finance._propertyValue(p), 0);
        const ships = (player && player.ships || []).reduce((s, sh) => s + _num(Ships.getShipValue(sh)), 0);
        const company = _num(MerchantHouses.companyValue(player));
        const holdings = Finance._holdingCount(player, world) * _num(C.holdingValue, 1500);
        const deposits = Finance.totalDeposits(player);
        return { total: Math.round(properties + ships + company + holdings + deposits), properties, ships, company, holdings, deposits: Math.round(deposits) };
    },

    totalDeposits(player) {
        const st = player && player.finance;
        if (!st || !st.accounts) return 0;
        let sum = 0;
        for (const [id, a] of Object.entries(st.accounts)) {
            const b = Finance.bank(player, id);
            if (b && b.status === 'open') sum += _num(a && a.balance);
        }
        return sum;
    },

    totalDebt(player) {
        const st = player && player.finance;
        return st && Array.isArray(st.loans) ? st.loans.reduce((s, l) => s + _num(l.totalOwed), 0) : 0;
    },

    /**
     * The credit report: { score, band, label, parts:[{label,value}], collateral,
     * debt, limit, available, overdue, defaults, blacklisted }.
     */
    creditReport(player, world = null) {
        const C = Finance.cfg('credit');
        const st = Finance.state(player);
        const cr = st.credit;
        const day = _day(world);
        const parts = [];
        const add = (label, v) => { if (Math.abs(v) >= 1) parts.push({ label, value: Math.round(v) }); return v; };
        let s = _num(C.base, 560);
        s += add('Loans repaid', Math.min(_num(C.repaidCap, 100), _num(cr.repaid) * _num(C.perRepaid, 20)));
        s += add('Payments on time', Math.min(_num(C.onTimeCap, 40), _num(cr.onTime) / Math.max(1, _num(C.onTimePer, 15))));
        s += add('Missed payments', -Math.min(_num(C.missedCap, 160), _num(cr.missed) * _num(C.perMissed, 3)));
        let def = -_num(cr.defaults) * _num(C.perDefault, 110);
        if (cr.lastDefaultDay != null && day - cr.lastDefaultDay < _num(C.recentDefaultDays, 240)) def -= _num(C.recentDefault, 40);
        s += add('Defaults', def);
        s += add('Debts made good', _num(cr.settled) * _num(C.perSettled, 40));
        const overdue = st.loans.reduce((a, l) => a + _num(l.overdue), 0);
        s += add('Overdue now', -overdue * _num(C.perOverdueDay, 4));
        const col = Finance.collateral(player, world);
        s += add('Collateral', Math.min(_num(C.collateralCap, 110), _num(C.collateralScale, 22) * Math.log2(1 + col.total / Math.max(1, _num(C.collateralUnit, 500)))));
        s += add('House Prestige', Math.min(_num(C.prestigeCap, 60), House.getPrestige(player) / Math.max(1, _num(C.prestigeDiv, 8))));
        // A master's guild stands behind them (systems/guilds.js keeps player.guilds.backing)
        s += add('Guild backing', _num(player && player.guilds && player.guilds.backing));
        const debt = Finance.totalDebt(player);
        const ratio = debt / Math.max(1, col.total + _num(player && player.gold));
        s += add('Debt load', -Math.min(_num(C.debtLoadCap, 120), ratio * _num(C.debtLoad, 80)));
        const score = Math.round(_clamp(s, _num(C.min, 300), _num(C.max, 850)));
        const bands = C.bands || [];
        const band = bands.find(b => score >= _num(b.min)) || { id: 'bad', label: 'Ruinous' };
        const factor = (score - _num(C.min, 300)) / Math.max(1, _num(C.max, 850) - _num(C.min, 300)) * 1.5 + 0.25;
        const hasDefault = Object.keys(st.blacklist).length > 0;
        const limit = Math.max(0, Math.round((col.total * _num(C.limitCollateral, 0.6) + _num(player && player.gold) * _num(C.limitGold, 1)) * factor
            + (hasDefault ? 0 : _num(C.limitFloor, 300))));
        return {
            score, band: band.id, label: band.label, parts, collateral: col, debt: Math.round(debt), limit,
            available: Math.max(0, limit - Math.round(debt)), overdue, defaults: _num(cr.defaults),
            blacklisted: Object.keys(st.blacklist),
        };
    },

    /** How a credit score scales a loan's interest (1 at creditFactorAt). */
    creditFactor(score) {
        const L = Finance.cfg('loans');
        const f = 1 + (_num(L.creditFactorAt, 600) - score) / 550 * _num(L.creditFactorSpan, 0.9);
        return _clamp(f, _num(L.creditFactorMin, 0.6), _num(L.creditFactorMax, 1.6));
    },

    /** How a house's reserves scale its loan rates (dearer when it is short). */
    reserveFactor(bank) {
        const L = Finance.cfg('loans');
        const B = Finance.cfg('banks');
        const f = 1 + (_num(B.targetReserve, 0.8) - Finance.reserveRatio(bank)) * _num(L.reserveSensitivity, 0.6);
        return _clamp(f, _num(L.reserveFactorMin, 0.85), _num(L.reserveFactorMax, 1.6));
    },

    // ──────────── LOANS ────────────

    /**
     * The loans a house offers the player: [{ id, name, amount, duration, rate,
     * totalOwed, dailyPayment, available, reason }].
     */
    loanOffers(player, world, bankId) {
        const bank = Finance.bank(player, bankId);
        if (!bank) return [];
        const st = Finance.state(player);
        const B = Finance.cfg('banks');
        const L = Finance.cfg('loans');
        const day = _day(world);
        const report = Finance.creditReport(player, world);
        const tech = Math.max(0, 1 - _num(Technology.getEffectTotal(player, 'loanInterestReduction')));
        let mult = Finance.creditFactor(report.score) * Finance.reserveFactor(bank) * tech;
        const rep = _num(player && player.reputation && player.reputation[bank.kingdomId]);
        if (rep <= _num(L.badStandingRep, -20)) mult *= _num(L.badStandingFactor, 1.2);
        const ev = Finance.event('bank_run');
        if (Finance.inPanic(bank, day)) mult *= _num(ev && ev.rateMult, 1.5);
        const mine = st.loans.filter(l => l.bankId === bank.id).length;
        return Finance.products().map(p => {
            const rate = _round2(_num(p.interestRate) * mult * 100) / 100;
            const totalOwed = Math.floor(_num(p.amount) * (1 + rate));
            let reason = null;
            if (bank.status !== 'open') reason = 'The house has failed.';
            else if (bank.owner === 'player') reason = 'A house does not lend to its own owner.';
            else if (st.blacklist[bank.id] != null) reason = 'The house will not lend to a defaulter until the old debt is made good.';
            else if (Finance.inPanic(bank, day)) reason = 'A run on the house: no new loans until it passes.';
            else if (mine >= _num(B.maxLoansPerBank, 3)) reason = `At most ${_num(B.maxLoansPerBank, 3)} loans from one house.`;
            else if (report.score < _num(p.minCredit)) reason = `Needs a credit score of ${p.minCredit} (yours: ${report.score}).`;
            else if (_num(p.amount) > report.available) reason = `Beyond your credit (${Utils.formatGold(report.available)}g available).`;
            else if (_num(p.amount) > _num(bank.capital) * _num(B.maxLoanShare, 0.25)) reason = 'The house cannot spare so much coin.';
            return {
                id: p.id, name: p.name, amount: _num(p.amount), duration: _num(p.duration), rate, totalOwed,
                dailyPayment: Math.ceil(totalOwed / Math.max(1, _num(p.duration, 30))),
                available: !reason, reason,
            };
        });
    },

    /** Borrow a product from a house the player stands at (seat or branch). */
    takeLoan(player, world, bankId, productId) {
        const st = Finance.state(player);
        const bank = Finance.bank(player, bankId);
        if (!bank) return { success: false, reason: 'No such banking house.' };
        if (!Finance._serves(player, world, bank)) return { success: false, reason: `Visit ${bank.name} in ${bank.seat} or one of its branches.` };
        const offer = Finance.loanOffers(player, world, bankId).find(o => o.id === productId);
        if (!offer) return { success: false, reason: 'No such loan.' };
        if (!offer.available) return { success: false, reason: offer.reason };
        // (a loan is the house's own coin: it lends no more than its vault holds)
        if (_num(bank.capital) < offer.amount) return { success: false, reason: `${bank.name} has not the coin in its vault to lend that.` };
        const loan = {
            id: `L${st.nextId++}`, bankId: bank.id, lender: bank.name, kingdomId: bank.kingdomId, product: offer.id,
            principal: offer.amount, interestRate: offer.rate, totalOwed: offer.totalOwed,
            dailyPayment: offer.dailyPayment, remainingDays: offer.duration, daysTaken: 0,
            overdue: 0, missed: 0, takenDay: _day(world),
        };
        st.loans.push(loan);
        bank.capital -= offer.amount;
        player.gold = _num(player.gold) + offer.amount;
        Ledger.record(player, 'borrowed', offer.amount);
        st.stats.borrowed += offer.amount;
        return { success: true, loan, text: `${bank.name} lends you ${Utils.formatGold(offer.amount)}g: ${Utils.formatGold(loan.totalOwed)}g to repay over ${offer.duration} days (${Utils.formatGold(loan.dailyPayment)}g a day).` };
    },

    /** Pay off a loan in full (anywhere: the house sends a clerk). */
    repayLoan(player, world, loanId) {
        const st = Finance.state(player);
        const i = st.loans.findIndex(l => l.id === loanId);
        if (i < 0) return { success: false, reason: 'Loan not found.' };
        const loan = st.loans[i];
        const owed = Math.ceil(_num(loan.totalOwed));
        if (_num(player.gold) < owed) return { success: false, reason: `Need ${Utils.formatGold(owed)} gold.` };
        player.gold -= owed;
        Finance._bookPayment(player, loan, owed);
        Finance._payLender(player, world, loan, owed);
        st.loans.splice(i, 1);
        st.credit.repaid++;
        st.stats.interestPaid += Math.max(0, _num(loan.totalPaid) + owed - _num(loan.principal));
        return { success: true, amount: owed, text: `Paid ${Utils.formatGold(owed)}g: your debt to ${loan.lender} is cleared.` };
    },

    /**
     * A payment on a loan in the player's ledger (systems/ledger.js): the
     * interest share of it (the loan's flat interest over all it will cost)
     * as loan interest, the rest as principal repaid.
     */
    _bookPayment(player, loan, pay) {
        const whole = _num(loan.totalPaid) + _num(loan.totalOwed);
        const share = whole > 0 ? _clampShare(1 - _num(loan.principal) / whole) : 0;
        const interest = _round2(pay * share);
        if (interest > 0) Ledger.record(player, 'loanInterest', -interest);
        if (pay - interest > 0) Ledger.record(player, 'loanPrincipal', -(pay - interest));
    },

    _payLender(player, world, loan, amount) {
        if (String(loan.bankId || '').startsWith(CROWN_LENDER)) {
            const k = _kingdom(world, loan.kingdomId);
            if (k) k.treasury = _num(k.treasury) + amount;
            else Finance._spendNear(world, player, amount);
            return;
        }
        const bank = Finance.bank(player, loan.bankId);
        if (bank) bank.capital = _num(bank.capital) + amount;
        else Finance._spendNear(world, player, amount);
    },

    /** Coin paid to a lender that is gone: its receivers spend it in the nearest town (else it is lost, booked). */
    _spendNear(world, player, amount) {
        if (!(amount > 0)) return;
        if (!Economy.payNearest(world, player.q, player.r, amount)) MoneySupply.leak(world, -amount, 'lenderGone');
    },

    _lenderName(player, world, loan) {
        if (loan.lender) return loan.lender;
        const k = _kingdom(world, loan.kingdomId);
        return k ? `the Exchequer of ${Names.realm(k.name)}` : 'your creditors';
    },

    /**
     * Fold loans from the old royal-bank model ({ kingdomId: [loan] } on
     * player.loans) into finance.loans: owed to the house seated in that
     * realm, or to the realm's own exchequer when it has none.
     */
    migrateLegacyLoans(player, world = null) {
        const legacy = player && player.loans;
        if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return 0;
        const st = Finance.state(player);
        let n = 0;
        for (const [kingdomId, loans] of Object.entries(legacy)) {
            for (const old of Array.isArray(loans) ? loans : []) {
                if (!old || typeof old !== 'object') continue;
                const bank = st.banks.find(b => b.status === 'open' && b.kingdomId === kingdomId) || null;
                const k = _kingdom(world, kingdomId);
                const owed = Math.max(0, Math.round(_num(old.totalOwed, _num(old.amount))));
                if (!owed) continue;
                const days = Math.max(1, Math.round(_num(old.remainingDays, 30)));
                st.loans.push({
                    id: `L${st.nextId++}`,
                    bankId: bank ? bank.id : `${CROWN_LENDER}${kingdomId}`,
                    lender: bank ? bank.name : `the Exchequer of ${k ? k.name : kingdomId}`,
                    kingdomId, product: old.type || 'legacy',
                    principal: Math.round(_num(old.principal, owed)), interestRate: _num(old.interestRate, 0.1),
                    totalOwed: owed, dailyPayment: Math.max(1, Math.round(_num(old.dailyPayment, Math.ceil(owed / days)))),
                    remainingDays: days, daysTaken: Math.round(_num(old.daysTaken)), overdue: 0, missed: 0,
                    takenDay: _day(world) - Math.round(_num(old.daysTaken)), migrated: true,
                });
                n++;
            }
        }
        player.loans = {};
        return n;
    },

    // ──────────── DEPOSITS ────────────

    account(player, bankId) {
        const st = Finance.state(player);
        if (!st.accounts[bankId]) st.accounts[bankId] = { balance: 0, interest: 0, opened: null };
        return st.accounts[bankId];
    },

    deposit(player, world, bankId, amount) {
        const bank = Finance.bank(player, bankId);
        const D = Finance.cfg('deposits');
        amount = Math.floor(_num(amount));
        if (!bank || bank.status !== 'open') return { success: false, reason: 'That house is not trading.' };
        if (bank.owner === 'player') return { success: false, reason: 'Your own house takes your coin as capital, at the owner’s desk.' };
        if (!Finance._serves(player, world, bank)) return { success: false, reason: `Visit ${bank.name} in ${bank.seat} or one of its branches.` };
        if (Finance.inPanic(bank, _day(world))) return { success: false, reason: 'Nobody sane deposits during a run on the house.' };
        if (amount < _num(D.minDeposit, 50)) return { success: false, reason: `The smallest deposit is ${Utils.formatGold(_num(D.minDeposit, 50))}g.` };
        if (_num(player.gold) < amount) return { success: false, reason: 'Not enough gold.' };
        const acct = Finance.account(player, bankId);
        if (acct.opened == null) acct.opened = _day(world);
        player.gold -= amount;
        acct.balance = _round2(_num(acct.balance) + amount);
        bank.capital = _num(bank.capital) + amount;
        return { success: true, text: `Deposited ${Utils.formatGold(amount)}g with ${bank.name} at ${(Finance.depositApr(bank) * 100).toFixed(1)}% a year.` };
    },

    /** Withdraw (all of it with amount null). During a run the house pays out only so much a day. */
    withdraw(player, world, bankId, amount = null) {
        const bank = Finance.bank(player, bankId);
        if (!bank || bank.status !== 'open') return { success: false, reason: 'That house is not trading.' };
        if (!Finance._serves(player, world, bank)) return { success: false, reason: `Visit ${bank.name} in ${bank.seat} or one of its branches.` };
        const acct = Finance.account(player, bankId);
        let want = Math.floor(amount == null ? _num(acct.balance) : Math.min(_num(amount), _num(acct.balance)));
        if (want <= 0) return { success: false, reason: 'Nothing to withdraw.' };
        const day = _day(world);
        if (Finance.inPanic(bank, day)) {
            const ev = Finance.event('bank_run') || {};
            const cap = Math.floor(_num(bank.capital) * _num(ev.withdrawCap, 0.05));
            const paidToday = bank.panic.paidDay === day ? _num(bank.panic.paid) : 0;
            const left = Math.max(0, cap - paidToday);
            if (left <= 0) return { success: false, reason: 'The counters are shut for today: the house has paid out all it will.' };
            want = Math.min(want, left);
            bank.panic.paid = paidToday + want;
            bank.panic.paidDay = day;
        }
        want = Math.min(want, Math.floor(Math.max(0, _num(bank.capital))));
        if (want <= 0) return { success: false, reason: 'The house has no coin to pay you.' };
        acct.balance = _round2(_num(acct.balance) - want);
        // Withdrawing everything closes the account (the clerk keeps the odd copper)
        if (acct.balance < 0.01 || (amount == null && acct.balance < 1)) delete Finance.state(player).accounts[bankId];
        bank.capital -= want;
        player.gold = _num(player.gold) + want;
        return { success: true, amount: want, text: `Withdrew ${Utils.formatGold(want)}g from ${bank.name}.` };
    },

    // ──────────── ROYAL BONDS ────────────

    /** A crown's yearly bond rate: dearer the deeper its debts and the worse its record. */
    bondApr(kingdom, day) {
        const D = Finance.cfg('bonds');
        const f = Finance._kf(kingdom);
        let apr = _num(D.apr, 0.06) + Math.min(1.5, _num(f.debtRatio)) * _num(D.debtPremium, 0.08)
            + (1 - Coinage.purity(kingdom)) * _num(D.purityPremium, 0.15);
        if (f.lastDefaultDay != null && day - f.lastDefaultDay < 240) apr += _num(D.defaultPremium, 0.06);
        if (_num(kingdom.stability, 50) < 35) apr += _num(D.unrestPremium, 0.02);
        return _round2(Math.min(_num(D.maxApr, 0.2), apr) * 100) / 100;
    },

    /** Crowns whose bonds a house can broker: [{ kingdom, apr, room, held }]. */
    bondOffers(player, world) {
        const D = Finance.cfg('bonds');
        const st = Finance.state(player);
        const day = _day(world);
        const ruled = Finance._ruledId(player);
        return (world && world.kingdoms || []).filter(k => k && k.isAlive !== false && k.id !== ruled).map(k => {
            const held = st.bonds.filter(b => b.kingdomId === k.id).reduce((s, b) => s + _num(b.principal), 0);
            return { kingdom: k, kingdomId: k.id, apr: Finance.bondApr(k, day), held, room: Math.max(0, _num(D.maxPerCrown, 20000) - held) };
        }).sort((a, b) => b.apr - a.apr || String(a.kingdomId).localeCompare(String(b.kingdomId)));
    },

    _ruledId(player) {
        const r = player && player.throne && player.throne.ruling;
        return r && r.kingdomId != null ? r.kingdomId : null;
    },

    /** Lend to a crown through a house's brokers: the crown gets the gold now. */
    buyBond(player, world, kingdomId, amount, term = null) {
        const D = Finance.cfg('bonds');
        const st = Finance.state(player);
        const k = _kingdom(world, kingdomId);
        amount = Math.floor(_num(amount));
        if (!k || k.isAlive === false) return { success: false, reason: 'No such crown.' };
        if (!Finance.banksAt(player, world, Finance._here(player, world)).length) return { success: false, reason: 'Royal bonds are sold through a banking house.' };
        if (k.id === Finance._ruledId(player)) return { success: false, reason: 'You cannot lend to your own crown.' };
        if (amount < _num(D.min, 500)) return { success: false, reason: `The smallest bond is ${Utils.formatGold(_num(D.min, 500))}g.` };
        if (_num(player.gold) < amount) return { success: false, reason: 'Not enough gold.' };
        const offer = Finance.bondOffers(player, world).find(o => o.kingdomId === kingdomId);
        if (!offer || amount > offer.room) return { success: false, reason: `The crown takes at most ${Utils.formatGold(offer ? offer.room : 0)}g more from you.` };
        const terms = D.terms || [120, 240];
        const days = terms.includes(term) ? term : terms[0];
        const day = _day(world);
        const bond = { id: `B${st.nextId++}`, kingdomId: k.id, kingdomName: k.name, principal: amount, apr: offer.apr, term: days, start: day, maturity: day + days, missed: 0, coupons: 0, haircut: 0 };
        st.bonds.push(bond);
        player.gold -= amount;
        k.treasury = _num(k.treasury) + amount;
        st.stats.bondsBought += amount;
        const f = Finance.kingdomState(k);
        f.borrowed = _num(f.borrowed) + amount;
        const rep = Math.min(_num(D.repCap, 10), Math.floor(amount / Math.max(1, _num(D.repPer, 500))));
        if (player.reputation && rep > 0) player.reputation[k.id] = Math.min(100, _num(player.reputation[k.id]) + rep);
        const prestige = Math.min(_num(D.prestigeCap, 25), Math.floor(amount / Math.max(1, _num(D.prestigePer, 400))));
        if (prestige > 0 && player.house) House.award(player.house, prestige, `royal bond to ${Names.realm(k.name)}`, day);
        return { success: true, bond, text: `You lend ${Utils.formatGold(amount)}g to the crown of ${Names.realm(k.name)} at ${(offer.apr * 100).toFixed(1)}% a year for ${days} days.${rep ? ` Reputation +${rep}.` : ''}${prestige ? ` Prestige +${prestige}.` : ''}` };
    },

    /** Sell a bond back through the brokers at a discount. */
    sellBond(player, world, bondId) {
        const D = Finance.cfg('bonds');
        const st = Finance.state(player);
        const i = st.bonds.findIndex(b => b.id === bondId);
        if (i < 0) return { success: false, reason: 'Bond not found.' };
        if (!Finance.banksAt(player, world, Finance._here(player, world)).length) return { success: false, reason: 'Bonds are sold through a banking house.' };
        const b = st.bonds[i];
        const k = _kingdom(world, b.kingdomId);
        const risk = k ? Math.min(0.5, Finance.bondApr(k, _day(world)) - _num(b.apr)) : 0.5;
        let price = Math.floor(_num(b.principal) * (1 - _num(D.sellDiscount, 0.1) - Math.max(0, risk)));
        // (the brokers' house buys it with its own coin: the bond is its claim on the crown now)
        const broker = Finance.banksAt(player, world, Finance._here(player, world)).find(x => x && x.owner !== 'player' && x.status === 'open' && _num(x.capital) > 0);
        if (!broker) return { success: false, reason: 'No broker here has the coin to buy it.' };
        price = Math.min(price, Math.floor(_num(broker.capital)));
        if (price <= 0) return { success: false, reason: 'No broker here has the coin to buy it.' };
        broker.capital = _round2(_num(broker.capital) - price);
        st.bonds.splice(i, 1);
        player.gold = _num(player.gold) + price;
        return { success: true, amount: price, text: `The brokers buy your ${b.kingdomName || 'royal'} bond for ${Utils.formatGold(price)}g.` };
    },

    // ──────────── THE DAILY TICK ────────────

    /**
     * One day of money: the houses' yields and events, deposit interest, the
     * player's loan payments and what follows a missed one, bond coupons, the
     * crowns' war chests, debts and crises, the debtors' prison.
     * → { notices: [{ icon, title, text, type }], paid, defaulted }
     */
    processDay(world, player) {
        const out = { notices: [], paid: 0, defaulted: [] };
        if (!world || !player || !Array.isArray(world.kingdoms)) return out;
        const st = Finance.state(player);
        const day = _day(world);
        if (st.lastDay === day) return out;
        st.lastDay = day;
        if (!st.initialized) Finance._initBanks(world, st);
        Finance.migrateLegacyLoans(player, world);
        Utils.withRng(Finance._dayRng(world), () => Finance._tick(world, player, st, out));
        return out;
    },

    /** Today's finance dice: a seeded stream from the world seed and the day. */
    _dayRng(world) {
        return Utils.seededRandom((_hash(`${_seed(world)}:finance:${_day(world)}`) % 233279) + 1);
    },

    _note(out, icon, title, text, type = 'info') {
        out.notices.push({ icon, title, text, type });
    },

    _record(st, world, rec) {
        const day = _day(world);
        st.history.push({ ...rec, day, key: `fin:${rec.kind}:${day}:${rec.bankId || rec.kingdomId || ''}` });
        const cap = Math.max(10, _num(Finance.config().history, 60));
        if (st.history.length > cap) st.history.splice(0, st.history.length - cap);
    },

    _tick(world, player, st, out) {
        const day = _day(world);
        Finance._banksDay(world, player, st, out);
        Finance._depositsDay(world, player, st, out);
        Finance.processLoans(world, player, out);
        Finance._bondsDay(world, player, st, out);
        Finance._crownsDay(world, player, st, out);
        Finance._eventsDay(world, player, st, out);
        Finance._prisonDay(world, player, st, out);
        Finance._refoundDay(world, player, st, day);
        // A new realm (or one whose house is gone) gets its own banking house, once a week
        if (day % 7 === 0) Finance._crownHouses(world, st, { funded: true });
    },

    _banksDay(world, player, st, out) {
        const day = _day(world);
        const B = Finance.cfg('banks');
        const yd = Finance.yearDays();
        for (const bank of st.banks) {
            if (bank.status !== 'open') continue;
            // The house's own lending to merchants earns its yield (the
            // player's house keeps real books: deposits, loan book, costs)
            if (bank.owner === 'player') Finance._ownedBankDay(world, player, st, bank, out);
            else if (bank.capital > 0) {
                // Its yield is ploughed back until the house is capitalCapMult × its
                // founding capital; past that its partners take the yield out (a
                // bank compounding 7% a year for centuries ran to astronomical sums)
                // (yieldUpTo: the merchants' lending is the house's own trade, abstract — it
                // only rebuilds a house below that multiple of its founding capital)
                const cap = _num(bank.baseCapital, bank.capital) * Math.min(_num(B.capitalCapMult, 6), _num(B.yieldUpTo, _num(B.capitalCapMult, 6)));
                // The merchants' loans (2026-11): the house lends merchantLend of what it holds
                // past merchantKeep x its founding capital into its realm's towns (the coin
                // circulates there instead of sleeping in the vault), and is repaid as the
                // book shrinks back (a crown's loan, a loss, a smaller house)
                Finance._merchantBookDay(world, bank, B, yd);
                const book = _num(bank.merchantBook);
                // (the yield is real: the interest its merchant borrowers pay, out of the purses
                // of the realm's towns: Finance._merchantInterest; with banks.yieldFromTowns
                // false, the old abstract yield). On the loans always; on its own coin only
                // while the house is below its founding capital (rebuilding)
                if (book > 0) {
                    const got = Finance._merchantInterest(world, bank, book * _num(B.merchantApr, _num(B.yield, 0.07)) / yd);
                    bank.capital = _round2(bank.capital + got);
                }
                if (bank.capital + book < cap) {
                    const want = Math.min(cap - bank.capital - book, bank.capital * _num(B.yield, 0.07) / yd);
                    const got = B.yieldFromTowns === false ? want : Finance._merchantInterest(world, bank, want);
                    bank.capital = _round2(bank.capital + got);
                }
                // The partners draw what the house holds (its vault and its loans) past
                // `payoutAbove` x its founding capital (the crown's interest, the tax farms'
                // takings) and spend it in the bank's city: the coin goes back into circulation
                const above = _num(B.payoutAbove, 0) > 0 ? bank.capital + book - _num(bank.baseCapital, bank.capital) * _num(B.payoutAbove) : 0;
                if (above > 1 && _num(B.payoutRate) > 0 && world && typeof world.getTile === 'function') {
                    const t = world.getTile(bank.q, bank.r);
                    const town = t && t.settlement;
                    if (town && town.economy && Number.isFinite(town.economy.gold)) {
                        const out = _round2(Math.min(Math.max(0, bank.capital), above * _num(B.payoutRate)));
                        bank.capital = _round2(bank.capital - out);
                        town.economy.gold = _round2(town.economy.gold + out);
                    }
                }
            }
            if (bank.status !== 'open') continue;
            if (bank.panic && _num(bank.panic.until) < day) Finance._endPanic(world, player, st, bank, out);
        }
    },

    /**
     * The interest an NPC house's merchant borrowers pay it today: up to `want`, out of
     * the purses of its realm's towns by their people (at most banks.yieldTownShare of
     * each purse a day) — or its seat town's alone when the realm is gone. → the coin paid.
     */
    _merchantInterest(world, bank, want, shareOverride = null) {
        if (!(want > 0) || !world || typeof world.getTile !== 'function') return 0;
        const B = Finance.cfg('banks');
        const share = _clamp(_num(shareOverride != null ? shareOverride : B.yieldTownShare, 0.02), 0, 1);
        const k = _kingdom(world, bank.kingdomId);
        let towns = k && k.isAlive !== false ? Economy.realmTowns(k, world) : [];
        if (!towns.length) {
            const t = world.getTile(bank.q, bank.r);
            if (t && t.settlement) towns = [{ settlement: t.settlement }];
        }
        const list = towns.filter(t => Economy.townPurse(t.settlement) != null)
            .map(t => ({ settlement: t.settlement, weight: Math.max(1, _num(t.settlement.population)) }));
        return list.length ? _num(Economy.drawTowns(list, want, share).paid) : 0;
    },

    /**
     * An NPC house's book of loans to its realm's merchants (bank.merchantBook: a claim,
     * not coin). It moves merchantDrift a day toward merchantLend x what the house
     * holds past merchantKeep x its founding capital: a loan pays real coin into the
     * realm's towns by their people; a shrinking book is repaid out of their purses (at
     * most yieldTownShare of each a day). merchantLossApr of it goes bad a year (the
     * towns keep that coin). Never in a run. Returns the coin lent (negative: repaid).
     */
    _merchantBookDay(world, bank, B, yd) {
        const lend = _clamp(_num(B.merchantLend), 0, 0.9);
        let book = Math.max(0, _num(bank.merchantBook));
        if (!(lend > 0) && !(book > 0)) return 0;
        if (Finance.inPanic(bank, _day(world))) return 0;
        // Bad debts: the book shrinks, the coin is already in the towns
        if (book > 0) book = Math.max(0, book * (1 - _num(B.merchantLossApr, 0.02) / yd));
        const keep = _num(bank.baseCapital, bank.capital) * _num(B.merchantKeep, 0.6);
        const target = lend * Math.max(0, _num(bank.capital) + book - keep);
        let moved = 0;
        const shift = (target - book) * _clamp(_num(B.merchantDrift, 0.02), 0, 1);
        if (shift > 1) {
            const amount = _round2(Math.min(shift, Math.max(0, _num(bank.capital) - keep)));
            const paid = amount > 0 ? Finance._lendToTowns(world, bank, amount) : 0;
            if (paid > 0) { bank.capital = _round2(bank.capital - paid); book += paid; moved = paid; }
        } else if (shift < -1 && book > 0) {
            const got = Finance._merchantInterest(world, bank, Math.min(book, -shift));
            if (got > 0) { bank.capital = _round2(bank.capital + got); book -= got; moved = -got; }
        }
        bank.merchantBook = _round2(Math.max(0, book));
        return moved;
    },

    /** Lend `amount` into the purses of a house's realm's towns, by their people (its seat's alone with no realm). Returns paid. */
    _lendToTowns(world, bank, amount) {
        if (!(amount > 0) || !world || typeof world.getTile !== 'function') return 0;
        const k = _kingdom(world, bank.kingdomId);
        let towns = k && k.isAlive !== false ? Economy.realmTowns(k, world) : [];
        if (!towns.length) {
            const t = world.getTile(bank.q, bank.r);
            if (t && t.settlement) towns = [{ settlement: t.settlement }];
        }
        const list = towns.filter(t => Economy.townPurse(t.settlement) != null && !t.settlement.inKind);
        const pop = list.reduce((a, t) => a + Math.max(1, _num(t.settlement.population)), 0);
        if (!(pop > 0)) return 0;
        let paid = 0;
        list.forEach((t, i) => {
            const part = i === list.length - 1 ? _round2(amount - paid) : Math.floor(amount * Math.max(1, _num(t.settlement.population)) / pop * 100) / 100;
            if (part > 0) paid = _round2(paid + Economy.payTown(t.settlement, part));
        });
        return paid;
    },

    _depositsDay(world, player, st, out) {
        const yd = Finance.yearDays();
        for (const [id, acct] of Object.entries(st.accounts)) {
            const bank = Finance.bank(player, id);
            if (!bank || bank.status !== 'open' || !acct) continue;
            const interest = _num(acct.balance) * Finance.depositApr(bank) / yd;
            if (interest <= 0) continue;
            Ledger.record(player, 'depositInterest', interest);
            acct.balance = _round2(_num(acct.balance) + interest);
            acct.interest = _round2(_num(acct.interest) + interest);
            st.stats.interestEarned = _round2(_num(st.stats.interestEarned) + interest);
        }
    },

    /**
     * The day's loan payments. A missed day adds a late fee and a day to the
     * term; long arrears bring bailiffs, seizures and finally a default.
     * Returns { paid, defaulted } (and fills `out` when given).
     */
    processLoans(world, player, out = null) {
        const res = out || { notices: [], paid: 0, defaulted: [] };
        const st = Finance.state(player);
        const L = Finance.cfg('loans');
        const D = Finance.cfg('default');
        for (const loan of st.loans.slice()) {
            loan.daysTaken = _num(loan.daysTaken) + 1;
            const pay = Math.min(_num(loan.dailyPayment), Math.ceil(_num(loan.totalOwed)));
            if (_num(player.gold) >= pay) {
                player.gold -= pay;
                Finance._bookPayment(player, loan, pay);
                loan.totalOwed = Math.max(0, _num(loan.totalOwed) - pay);
                loan.totalPaid = _num(loan.totalPaid) + pay;
                loan.remainingDays = Math.max(1, _num(loan.remainingDays) - 1);
                loan.overdue = 0;
                res.paid += pay;
                st.credit.onTime++;
                Finance._payLender(player, world, loan, pay);
                if (loan.totalOwed <= 0) {
                    Finance._closeLoan(st, loan);
                    st.credit.repaid++;
                    st.stats.interestPaid += Math.max(0, _num(loan.totalPaid) - _num(loan.principal));
                    Finance._note(res, '✅', 'Loan Repaid', `Your loan from ${Finance._lenderName(player, world, loan)} is paid off.`, 'success');
                }
                continue;
            }
            // Missed
            loan.missed = _num(loan.missed) + 1;
            loan.overdue = _num(loan.overdue) + 1;
            loan.remainingDays = _num(loan.remainingDays) + 1;
            loan.totalOwed = Math.ceil(_num(loan.totalOwed) + _num(loan.dailyPayment) * _num(L.lateFeeShare, 0.25));
            st.credit.missed++;
            res.defaulted.push({ ...loan });
            const lender = Finance._lenderName(player, world, loan);
            if (loan.overdue === 1) Finance._note(res, '⚠️', 'Loan Payment Missed', `You could not pay ${lender} today: a late fee is added. Keep missing and the bailiffs come.`, 'warning');
            if (loan.overdue === _num(D.bailiffsAt, 7)) Finance._bailiffs(world, player, st, loan, res);
            const seizeAt = _num(D.seizeAt, 14);
            if (loan.overdue >= seizeAt && (loan.overdue - seizeAt) % Math.max(1, _num(D.seizeEvery, 7)) === 0) Finance._seize(world, player, st, loan, res);
            if (st.loans.includes(loan) && loan.overdue >= _num(D.declareAt, 30)) Finance._declareDefault(world, player, st, loan, res);
        }
        return res;
    },

    _closeLoan(st, loan) {
        const i = st.loans.indexOf(loan);
        if (i >= 0) st.loans.splice(i, 1);
    },

    _repHit(player, kingdomId, amount) {
        if (!player.reputation || kingdomId == null || !amount) return;
        player.reputation[kingdomId] = Math.max(-100, _num(player.reputation[kingdomId]) - amount);
    },

    /**
     * Apply proceeds of a seizure or sale to a loan; closes it if cleared.
     * `from` is where the coin comes from: 'sale' (goods, a house, a ship sold —
     * the buyers are the nearest town's, which pays what it can), 'setoff' (the
     * lender's own deposits cancelled against the debt: no coin moves), 'company'
     * (the player's company's capital, which the coin census counts: the caller
     * takes it out, the lender is paid it), 'drawn' (coin the caller has already
     * drawn from a real buyer's purse — a seized ship's hold sold into its port:
     * the lender is paid it, the caller keeps what the debt did not need).
     */
    _applyProceeds(player, world, st, loan, proceeds, from = 'sale') {
        proceeds = Math.max(0, Math.floor(proceeds));
        if (!proceeds) return 0;
        let used = Math.min(proceeds, Math.ceil(_num(loan.totalOwed)));
        if (from === 'sale' && world && typeof world.getSettlementViews === 'function') {
            const town = Economy.nearestPurse(world, player.q, player.r);
            if (town) used = Utils.cents(Economy.drawTown(town, used));
        }
        if (!(used > 0)) return 0;
        loan.totalOwed = Math.max(0, _num(loan.totalOwed) - used);
        if (from !== 'setoff') Finance._payLender(player, world, loan, used);
        st.stats.seized += used;
        if (loan.totalOwed <= 0) {
            Finance._closeLoan(st, loan);
            loan.overdue = 0;
        }
        return used;
    },

    /** Bailiffs: goods taken from the packs, sold at a fraction of their worth. */
    _bailiffs(world, player, st, loan, out) {
        const D = Finance.cfg('default');
        const share = _num(D.goodsSaleShare, 0.5);
        const target = Math.ceil(_num(loan.totalOwed));
        const inv = player.inventory || {};
        const taken = [];
        let raised = 0;
        // The goods go to a real market (the nearest town that buys): its
        // merchants pay for them out of the town's purse, the coin against the
        // debt. What no one there will buy stays in the packs.
        const at = player && Number.isFinite(player.q) ? { q: player.q, r: player.r } : null;
        let town = world && at ? GoodsOwed.buyerAt(world, at) : null;
        if (!town && world && at && typeof world.getSettlementViews === 'function') {
            // (no town keeps a purse record yet: the nearest market, its draws paid in full)
            let bestD = Infinity;
            for (const v of world.getSettlementViews()) {
                const tile = v && Number.isFinite(v.q) && typeof world.getTile === 'function' ? world.getTile(v.q, v.r) : null;
                const s = tile && tile.settlement;
                if (!s || s.inKind) continue;
                const d = Hex.wrappingDistance(at.q, at.r, v.q, v.r, world.width || 0);
                if (d < bestD) { bestD = d; town = s; }
            }
        }
        const items = Object.keys(inv).filter(id => id !== 'gold' && _num(inv[id]) > 0 && PlayerInventory.goodValue(id) > 0)
            .sort((a, b) => PlayerInventory.goodValue(b) - PlayerInventory.goodValue(a) || a.localeCompare(b));
        for (const id of items) {
            if (!town || raised >= target) break;
            const unit = PlayerInventory.goodValue(id) * share;
            const want = Math.min(Math.floor(_num(inv[id])), Math.ceil((target - raised) / Math.max(0.01, unit)));
            if (want <= 0) continue;
            const r = GoodsOwed.sellInto(world, town, id, want);
            if (!(r.n > 0)) continue;
            inv[id] -= r.n;
            if (inv[id] <= 0) delete inv[id];
            raised = _round2(raised + r.gold);
            taken.push(`${r.n} ${id}`);
        }
        Finance._repHit(player, loan.kingdomId, _num(D.bailiffRep, 3));
        const lender = Finance._lenderName(player, world, loan);
        const used = raised > 0 ? Finance._applyProceeds(player, world, st, loan, raised, 'drawn') : 0;
        const rest = _round2(raised - used);
        if (rest > 0) player.gold = _round2(_num(player.gold) + rest);
        Finance._note(out, '🧾', 'Bailiffs!', taken.length
            ? `The bailiffs of ${lender} took ${taken.join(', ')} from your packs (${Utils.formatGold(used)}g against the debt).`
            : `The bailiffs of ${lender} came for your goods and found nothing worth taking. Your collateral is next.`, 'error');
    },

    /** Seize collateral: deposits with the lender, then a property, a docked ship, company capital. */
    _seize(world, player, st, loan, out) {
        const D = Finance.cfg('default');
        const share = _num(D.collateralSaleShare, 0.5);
        const lender = Finance._lenderName(player, world, loan);
        // Set-off: the house takes what the player keeps with it
        const acct = st.accounts[loan.bankId];
        if (acct && _num(acct.balance) > 0) {
            const take = Math.min(_num(acct.balance), Math.ceil(_num(loan.totalOwed)));
            acct.balance = _round2(_num(acct.balance) - take);
            if (acct.balance < 0.01) delete st.accounts[loan.bankId];
            // (the deposit is the house's own coin owed back to you: set off against the debt, no coin moves)
            Finance._applyProceeds(player, world, st, loan, take, 'setoff');
            Finance._note(out, '🏦', 'Deposits Seized', `${lender} took ${Utils.formatGold(take)}g of your deposits against your debt.`, 'error');
            if (!st.loans.includes(loan)) return;
        }
        // A property (the most valuable)
        const props = (player.properties || []).slice().sort((a, b) => Finance._propertyValue(b) - Finance._propertyValue(a));
        if (props.length) {
            const prop = props[0];
            Finance._removeProperty(player, world, prop);
            const used = Finance._applyProceeds(player, world, st, loan, Finance._propertyValue(prop) * share);
            Finance._note(out, '🏚️', 'Property Seized', `${lender} seized your ${prop.name || prop.type} at (${prop.q}, ${prop.r}) and sold it for ${Utils.formatGold(used)}g against the debt.`, 'error');
            return;
        }
        // A ship lying in port (never the one you stand on)
        const ships = (player.ships || []).filter(s => s && s.status === 'docked' && s.id !== player.boardedShip)
            .sort((a, b) => _num(Ships.getShipValue(b)) - _num(Ships.getShipValue(a)));
        if (ships.length) {
            const ship = ships[0];
            player.ships = player.ships.filter(s => s !== ship);
            const hold = Finance._seizedHold(world, player, st, loan, ship);
            const gone = Finance._seizedShipAshore(world, player, ship);
            const used = st.loans.includes(loan) ? Finance._applyProceeds(player, world, st, loan, _num(Ships.getShipValue(ship)) * share) : 0;
            const bits = [];
            if (hold.sold) bits.push(` Her hold (${hold.sold}) went to ${hold.where || 'the port'}'s merchants for ${Utils.formatGold(hold.gold)}g${hold.used > 0 ? `, ${Utils.formatGold(hold.used)}g of it against the debt` : ''}.`);
            if (hold.ground) bits.push(` ${hold.ground} nobody would buy was set on the quay.`);
            if (gone.crew > 0) bits.push(` ${gone.crew} hand${gone.crew === 1 ? '' : 's'} turned ashore.`);
            if (gone.home > 0) bits.push(` ${gone.home === 1 ? 'An officer' : `${gone.home} officers`} signed on ashore went home.`);
            Finance._note(out, '⚓', 'Ship Seized', `${lender} seized the ${ship.name || 'ship'} in port and sold her for ${Utils.formatGold(used)}g against the debt.${bits.join('')}`, 'error');
            return;
        }
        // The company's capital
        const c = MerchantHouses.company(player);
        if (c && _num(c.capital) > 0) {
            const take = Math.min(_num(c.capital), Math.ceil(_num(loan.totalOwed)));
            c.capital -= take;
            const used = Finance._applyProceeds(player, world, st, loan, take, 'company');
            // (what the debt did not need stays in the coffers)
            if (take - used > 0) c.capital = _num(c.capital) + (take - used);
            Finance._note(out, '⚖️', 'Company Funds Seized', `${lender} took ${Utils.formatGold(used)}g from the coffers of ${c.name}.`, 'error');
            return;
        }
        Finance._note(out, '⚠️', 'Nothing Left to Seize', `${lender} found nothing more to take. Pay, or be declared a defaulter at ${_num(D.declareAt, 30)} days overdue.`, 'error');
    },

    /**
     * A seized ship's hold: sold into the market of the port where she lies
     * (systems/goodsOwed.js sellInto — its purse pays what it can, at what each
     * unit is worth there), the coin against the debt and what is left over
     * the player's; what no one buys is set down on the quay as the player's
     * own pile (systems/groundGoods.js), else into the port's houses. Nothing
     * aboard vanishes. → { sold, ground (descriptions), gold, used, where }
     */
    _seizedHold(world, player, st, loan, ship) {
        const res = { sold: '', ground: '', gold: 0, used: 0, where: null };
        const cargo = ship && ship.cargo ? ship.cargo : {};
        ship.cargo = {};
        if (ship.lots) ship.lots = {};
        const items = Object.keys(cargo).filter(id => _num(cargo[id]) > 0).sort();
        if (!items.length || !world) return res;
        const at = Number.isFinite(ship.q) ? { q: ship.q, r: ship.r } : (player && Number.isFinite(player.q) ? { q: player.q, r: player.r } : null);
        const town = at ? GoodsOwed.buyerAt(world, at) : null;
        res.where = town ? town.name || null : null;
        const sold = {}, ground = {};
        let gold = 0;
        for (const id of items) {
            let qty = Math.floor(_num(cargo[id]));
            if (!(qty > 0)) continue;
            const r = town ? GoodsOwed.sellInto(world, town, id, qty) : { n: 0, gold: 0 };
            if (r.n > 0) { sold[id] = r.n; gold = _round2(gold + r.gold); qty -= r.n; }
            if (!(qty > 0)) continue;
            const pile = at ? GroundGoods.leave(world, at.q, at.r, id, qty, { by: 'player', byName: (player && player.name) || 'you', src: 'seized' }) : null;
            if (pile) { ground[id] = qty; continue; }
            // (the quay is full: the port's folk carry it off to their houses)
            const s = town || (at ? GoodsOwed.townAt(world, at.q, at.r) : null);
            if (s) {
                if (!s.finds || typeof s.finds !== 'object') s.finds = {};
                s.finds[id] = (s.finds[id] || 0) + qty;
            }
        }
        res.gold = gold;
        res.sold = Object.keys(sold).length ? PlayerInventory.describe(sold) : '';
        res.ground = Object.keys(ground).length ? PlayerInventory.describe(ground) : '';
        if (gold > 0) {
            // (the merchants' coin is already drawn from the port's purse: against the debt, the rest yours)
            res.used = Finance._applyProceeds(player, world, st, loan, gold, 'drawn');
            const rest = _round2(gold - res.used);
            if (rest > 0) player.gold = _round2(_num(player.gold) + rest);
        }
        return res;
    },

    /**
     * A seized ship's people: her hands paid off into the port's pool of
     * sailors, her officers signed on ashore gone home, and her fittings'
     * owner perks gone with her (as Ships.sellShip). → { crew, home }
     */
    _seizedShipAshore(world, player, ship) {
        let home = 0, crew = 0;
        if (world) {
            home = Ships._officersLeave(world, ship, false);
            const n = Ships.getCrew(ship) - home - Math.max(0, _num(ship.convictOars));
            if (Number.isFinite(ship.q)) crew = Ships._returnSailors(world, ship.q, ship.r, n);
            // (the convicts at her oars: to the crown's gang of the shore's realm, or let go — systems/penalLabour.js)
            PenalLabour.shipGone(world, player, ship, 'seized');
        }
        Ships._applyOwnerPerks(player, ship.customizations, -1);
        return { crew, home };
    },

    _removeProperty(player, world, prop) {
        player.properties = (player.properties || []).filter(p => p !== prop);
        const tile = world && world.getTile ? world.getTile(prop.q, prop.r) : null;
        if (!tile) return;
        if (Array.isArray(tile.playerProperties)) {
            const idx = tile.playerProperties.findIndex(p => p && (p.type === prop.type || p.id === prop.type));
            if (idx !== -1) tile.playerProperties.splice(idx, 1);
            if (tile.playerProperties.length > 0) tile.playerProperty = tile.playerProperties[0];
            else { tile.playerProperty = null; tile.playerProperties = null; }
        } else {
            tile.playerProperty = null;
        }
    },

    /** The debt is written off and the player is a defaulter. */
    _declareDefault(world, player, st, loan, out) {
        const D = Finance.cfg('default');
        const day = _day(world);
        const remaining = Math.ceil(_num(loan.totalOwed));
        const lender = Finance._lenderName(player, world, loan);
        Finance._closeLoan(st, loan);
        st.credit.defaults++;
        st.credit.lastDefaultDay = day;
        st.blacklist[loan.bankId] = _num(st.blacklist[loan.bankId]) + remaining;
        Finance._repHit(player, loan.kingdomId, _num(D.declareRep, 15));
        let prestige = 0;
        if (player.house) {
            prestige = Math.min(House.getPrestige(player), Math.round(_num(D.prestigeBase, 20) + remaining * _num(D.prestigePerGold, 0.005)));
            if (prestige > 0) House.spend(player.house, prestige, `defaulted on ${lender}`, day);
        }
        const k = _kingdom(world, loan.kingdomId);
        const realm = k ? k.name : 'the realm';
        let extra = '';
        if (remaining >= _num(D.bountyAt, 1500) && loan.kingdomId != null) {
            Gossip.initializePlayer(player);
            player.gossip.bounties = player.gossip.bounties.filter(b => !(b.kingdom === loan.kingdomId && b.description === 'debt'));
            player.gossip.bounties.push({ rumorId: null, kingdom: loan.kingdomId, gold: Math.min(_num(D.bountyMax, 3000), Math.round(remaining * _num(D.bountyShare, 0.25))), issuedDay: day, description: 'debt' });
            extra += ` A price is on your head in ${realm}.`;
        }
        if (remaining >= _num(D.prisonAt, 4000) && loan.kingdomId != null) {
            st.wanted[loan.kingdomId] = { amount: remaining, bankId: loan.bankId, day };
            extra += ` The debtors' prison waits for you in its towns.`;
        }
        out.defaulted.push({ ...loan, declared: true, remaining });
        Finance._record(st, world, { kind: 'player_default', bankId: loan.bankId, kingdomId: loan.kingdomId, lender, amount: remaining });
        Finance._note(out, '💀', 'Declared a Defaulter', `${lender} writes off ${Utils.formatGold(remaining)}g and names you a defaulter. Reputation in ${realm} -${_num(D.declareRep, 15)}${prestige ? `, Prestige -${prestige}` : ''}.${extra}`, 'error');
    },

    /** Make good a written-off debt: the house lends again and the warrant lapses. */
    settleDefault(player, world, bankId) {
        const st = Finance.state(player);
        const owed = Math.ceil(_num(st.blacklist[bankId]));
        if (!owed) return { success: false, reason: 'You owe that house nothing.' };
        if (_num(player.gold) < owed) return { success: false, reason: `Need ${Utils.formatGold(owed)} gold.` };
        player.gold -= owed;
        delete st.blacklist[bankId];
        const bank = Finance.bank(player, bankId);
        if (bank) bank.capital = _num(bank.capital) + owed;
        const kid = bank ? bank.kingdomId : (String(bankId).startsWith(CROWN_LENDER) ? String(bankId).slice(CROWN_LENDER.length) : null);
        if (kid != null) {
            if (st.wanted[kid] && st.wanted[kid].bankId === bankId) delete st.wanted[kid];
            if (player.gossip && Array.isArray(player.gossip.bounties)) player.gossip.bounties = player.gossip.bounties.filter(b => !(b.kingdom === kid && b.description === 'debt'));
            const k = _kingdom(world, kid);
            if (k && !bank) k.treasury = _num(k.treasury) + owed; // owed to the realm's exchequer
            else if (!bank) Finance._spendNear(world, player, owed);
        } else if (!bank) Finance._spendNear(world, player, owed);
        st.credit.settled++;
        return { success: true, amount: owed, text: `You make good ${Utils.formatGold(owed)}g of old debt${bank ? ` to ${bank.name}` : ''}. Your name is cleared.` };
    },

    _bondsDay(world, player, st, out) {
        const D = Finance.cfg('bonds');
        const day = _day(world);
        const every = Math.max(1, _num(D.couponEvery, 7));
        const yd = Finance.yearDays();
        for (const b of st.bonds.slice()) {
            const k = _kingdom(world, b.kingdomId);
            if (!k || k.isAlive === false) {
                st.bonds = st.bonds.filter(x => x !== b);
                st.stats.lostInFailures += _num(b.principal);
                Finance._note(out, '🏴', 'Bond Lost', `The crown of ${b.kingdomName || 'a fallen realm'} is no more, and your ${Utils.formatGold(b.principal)}g bond with it.`, 'error');
                continue;
            }
            if ((day - _num(b.start)) > 0 && (day - _num(b.start)) % every === 0) {
                const coupon = Math.floor(_num(b.principal) * _num(b.apr) / yd * every);
                if (coupon > 0 && _num(k.treasury) >= coupon) {
                    k.treasury -= coupon;
                    player.gold = _num(player.gold) + coupon;
                    Ledger.record(player, 'bondInterest', coupon);
                    b.coupons = _num(b.coupons) + coupon;
                    st.stats.couponsEarned += coupon;
                } else if (coupon > 0) {
                    b.missed = _num(b.missed) + 1;
                    Finance._note(out, '📉', 'Coupon Missed', `The crown of ${Names.realm(k.name)} could not pay the interest on your bond.`, 'warning');
                }
            }
            if (day >= _num(b.maturity)) {
                const due = Math.floor(_num(b.principal));
                if (_num(k.treasury) >= due) {
                    k.treasury -= due;
                    player.gold = _num(player.gold) + due;
                    st.bonds = st.bonds.filter(x => x !== b);
                    Finance._note(out, '📜', 'Bond Redeemed', `The crown of ${Names.realm(k.name)} repays your ${Utils.formatGold(due)}g bond (${Utils.formatGold(b.coupons)}g interest earned).`, 'success');
                } else {
                    b.maturity = day + _num(D.extendDays, 30);
                    b.missed = _num(b.missed) + 1;
                    Finance._note(out, '📉', 'Bond Extended', `The crown of ${Names.realm(k.name)} cannot repay your bond and puts you off for ${_num(D.extendDays, 30)} days.`, 'warning');
                }
            }
        }
    },

    // ──────────── CROWNS ────────────

    /** What a crown can carry: capacityDays of its daily income. */
    crownCapacity(kingdom) {
        const C = Finance.cfg('crowns');
        const f = Finance._kf(kingdom);
        return Math.max(1000, _num(f.income) * _num(C.capacityDays, 25));
    },

    crownDebt(kingdom) {
        const f = kingdom && kingdom.finance;
        return f && Array.isArray(f.debt) ? f.debt.reduce((s, d) => s + _num(d.owed), 0) : 0;
    },

    /** A crown's yearly borrowing rate from a house. */
    crownApr(kingdom, bank, day) {
        const C = Finance.cfg('crowns');
        const f = Finance._kf(kingdom);
        let apr = _num(C.apr, 0.12) + Math.min(2, _num(f.debtRatio)) * _num(C.debtPremium, 0.1)
            + (1 - Coinage.purity(kingdom)) * _num(C.purityPremium, 0.2);
        if (f.lastDefaultDay != null && day - f.lastDefaultDay < _num(C.refuseAfterDefault, 240) * 2) apr += _num(C.defaultPremium, 0.1);
        return _round2(apr * (bank ? Finance.reserveFactor(bank) : 1) * 100) / 100;
    },

    /** Is the crown at war, or raising a wonder? (what it borrows for) */
    _crownNeed(world, k) {
        if (Array.isArray(k.wars) && k.wars.length) return 'war';
        const gw = world.greatWorks;
        if (gw && Array.isArray(gw.npc) && gw.npc.some(n => n && n.kingdomId === k.id)) return 'wonder';
        // The Crown's Purse: a budget in deficit, or soldiers and officials owed their pay (systems/fiscal.js)
        const fs = CrownBooks.enabled() ? k.fisc : null;
        if (fs && (_num(fs.avg && fs.avg.exp) > _num(fs.avg && fs.avg.rev) * 1.02 || _num(fs.arrearsDays) > 0)) return 'deficit';
        return null;
    },

    _crownsDay(world, player, st, out) {
        const C = Finance.cfg('crowns');
        const books = CrownBooks.enabled();
        const day = _day(world);
        const ruled = Finance._ruledId(player);
        const kingdoms = (world.kingdoms || []).filter(k => k && k.isAlive !== false && k.id != null)
            .slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
        for (const k of kingdoms) {
            const f = Finance.kingdomState(k);
            const treasury = _num(k.treasury);
            // The Crown's Purse keeps real books: the income is the budget's smoothed revenue
            const fs = books ? CrownBooks.state(k) : null;
            // The crown's income: smoothed daily gain of the treasury before today's finance
            if (fs && _num(fs.avg.n) > 0) {
                f.income = Math.round(Math.max(1, _num(fs.avg.rev)));
            } else if (f.lastTreasury == null) {
                f.income = Math.max(_num(f.income), Math.round(_num(k.population) * _num(C.incomePerHead, 0.06)));
            } else {
                const a = _num(C.incomeSmoothing, 0.1);
                f.income = Math.round(f.income * (1 - a) + Math.max(0, treasury - f.lastTreasury) * a);
            }
            const need = Finance._crownNeed(world, k);
            const reserve = f.income * _num(C.reserveDays, 30);
            // War costs more than the realm brings in
            // (with real books the war's cost is the army's field pay: systems/fiscal.js)
            const spend = need === 'war' && !books ? Math.round(f.income * _num(C.warBurn, 1.6)) : 0;
            // (chests still holding deficitCoinShare of the realm's coin in circulation: no loan, at war or not)
            const R = need && _num(C.deficitCoinShare) > 0 && MoneySupply.enabled() ? MoneySupply.realm(world, k.id) : null;
            const flush = !!(R && R.counted && R.coin > 0 && _num(k.treasury) > _num(C.deficitCoinShare) * R.coin);
            if (need && !flush && k.id !== ruled && _num(k.treasury) - spend < reserve) {
                Finance._crownBorrow(world, player, st, k, reserve + spend * 7 - (_num(k.treasury) - spend), out);
            }
            if (fs) {
                // Days the soldiers and officials have gone unpaid
                f.unpaid = _num(fs.arrearsDays);
            } else if (spend > 0) {
                // (the war's cost is spent in the realm's towns: wages, fodder, arms)
                const paid = Economy.crownSpend(k, world, spend);
                f.unpaid = paid < spend ? f.unpaid + 1 : Math.max(0, f.unpaid - 1);
            } else if (f.unpaid > 0) {
                f.unpaid--;
            }
            // Interest runs daily; the crown pays weekly
            for (const d of f.debt) d.owed = _round2(_num(d.owed) * (1 + _num(d.apr) / Finance.yearDays()));
            if (f.debt.length && day % Math.max(1, _num(C.serviceEvery, 7)) === 0) Finance._crownService(world, player, st, k, out);
            f.debtRatio = _round2(Finance.crownDebt(k) / Finance.crownCapacity(k));
            // An extraordinary levy fills the coffers while it lasts
            // (with real books the levy is an extra tax on the towns: systems/fiscal.js)
            if (f.levy && _num(f.levy.until) >= day) { if (!books) Economy.crownRaise(k, world, Math.round(f.income * _num(f.levy.share, 0.3)), 0.05); }
            else if (f.levy) f.levy = null;
            // Honest coin returns slowly once the crown is out of trouble
            const G = Finance.cfg('coinage');
            // (recoinPerDay: a better standard for the new coin; the coin in hand improves only as it mixes in — MoneySupply.setStandard.
            // 0 since 2026-11: honest coin comes back by a recoinage, which costs the crown)
            if (f.purity < 1 && _num(G.recoinPerDay) > 0 && f.debtRatio < _num(G.recoinMaxRatio, 0.3) && !f.levy) MoneySupply.setStandard(world, k, Math.min(1, _round2((f.purity + _num(G.recoinPerDay)) * 1000) / 1000));
            // Crisis: the crown chooses how to get out of it
            const crisis = day % 7 === 0
                && (f.missed >= _num(C.crisisMissed, 2) || f.unpaid >= _num(C.crisisUnpaid, 14) || f.debtRatio > _num(C.crisisRatio, 1.2)
                    // ...or a budget weeks in deficit with the chests below the reserve
                    || (fs && fs.deficitWeeks >= _num(C.crisisDeficitWeeks, 8) && _num(k.treasury) < reserve));
            if (crisis && k.id !== ruled) Finance._crownCrisis(world, player, st, k, out);
            // The realm the player rules: its treasurers clip the coin only if the ruler allowed it
            else if (crisis && f.treasurersCoin === true) Finance._treasurersDebase(world, player, k, out);
            f.lastTreasury = _num(k.treasury);
        }
    },

    /** Borrow up to `want` from the friendliest house that will lend. */
    _crownBorrow(world, player, st, k, want, out, opts = {}) {
        const C = Finance.cfg('crowns');
        const B = Finance.cfg('banks');
        const f = Finance.kingdomState(k);
        const day = _day(world);
        if (!opts.force && f.lastDefaultDay != null && day - f.lastDefaultDay < _num(C.refuseAfterDefault, 240)) return null;
        const capRoom = Finance.crownCapacity(k) * _num(C.crisisRatio, 1.2) - Finance.crownDebt(k);
        const amount0 = Math.floor(Math.min(want, capRoom));
        if (amount0 < _num(C.minLoan, 2000)) return null;
        const lenders = st.banks.filter(b => b.status === 'open' && !Finance.inPanic(b, day) && _num(b.relations[k.id], 0) >= 0
                && (b.owner !== 'player' || Finance.ownPolicy(b).crowns))
            .map(b => {
                const exposure = f.debt.filter(d => d.bankId === b.id).reduce((s, d) => s + _num(d.owed), 0);
                const liquid = b.owner === 'player'
                    ? _num(b.capital) - Finance.ownReserveNeed(b) * _num(Finance.cfg('playerBank').drawFloor, 1.2)
                    : _num(b.capital) - _num(b.baseCapital) * _num(B.crownReserveFloor, 0.6);
                return { b, room: Math.floor(Math.min(_num(b.capital) * _num(B.maxCrownShare, 0.45) - exposure, liquid)) };
            })
            .filter(x => x.room >= _num(C.minLoan, 2000))
            .sort((x, y) => _num(y.b.relations[k.id]) - _num(x.b.relations[k.id]) || y.room - x.room || x.b.id.localeCompare(y.b.id));
        if (!lenders.length) return null;
        const { b, room } = lenders[0];
        const amount = Math.min(amount0, room);
        const apr = Finance.crownApr(k, b, day);
        b.capital -= amount;
        k.treasury = _num(k.treasury) + amount;
        CrownBooks.note(k, 'loans', amount);
        // Lent across a border, the coin leaves the house's realm (world/moneySupply.js)
        if (b.kingdomId != null && b.kingdomId !== k.id) MoneySupply.transfer(world, b.kingdomId, k.id, amount, 'loans');
        f.debt.push({ id: `D${st.nextId++}`, bankId: b.id, principal: amount, owed: amount, apr, day });
        f.borrowed = _num(f.borrowed) + amount;
        f.debtRatio = _round2(Finance.crownDebt(k) / Finance.crownCapacity(k));
        return { bank: b, amount, apr };
    },

    _crownService(world, player, st, k, out) {
        const C = Finance.cfg('crowns');
        const f = Finance.kingdomState(k);
        const reserve = f.income * _num(C.reserveDays, 30);
        let missed = false;
        for (const d of f.debt.slice()) {
            const bank = Finance.bank(player, d.bankId);
            const rich = _num(k.treasury) - _num(d.owed) > reserve * _num(C.repayAllAt, 3);
            const pay = Math.ceil(rich ? _num(d.owed) : Math.min(_num(d.owed), Math.max(_num(d.owed) * _num(C.serviceShare, 0.08), 1)));
            if (_num(k.treasury) >= pay) {
                k.treasury -= pay;
                CrownBooks.note(k, 'debt', pay);
                d.owed = _round2(_num(d.owed) - pay);
                if (bank) {
                    bank.capital = _num(bank.capital) + pay;
                    bank.relations[k.id] = Math.min(100, _num(bank.relations[k.id]) + _num(C.servicedRelation, 1));
                    if (bank.kingdomId != null && bank.kingdomId !== k.id) MoneySupply.transfer(world, k.id, bank.kingdomId, pay, 'loans');
                }
                if (d.owed < 1) f.debt = f.debt.filter(x => x !== d);
            } else {
                missed = true;
                if (bank) bank.relations[k.id] = Math.max(-100, _num(bank.relations[k.id]) - _num(C.missedRelation, 5));
            }
        }
        f.missed = missed ? f.missed + 1 : 0;
    },

    /** A crown in trouble: an extraordinary levy, debased coin, or a default. */
    _crownCrisis(world, player, st, k, out) {
        const C = Finance.cfg('crowns');
        const G = Finance.cfg('coinage');
        const f = Finance.kingdomState(k);
        const day = _day(world);
        const w = { ...(C.choices || { levy: 3, debase: 3, default: 2 }) };
        if (f.levy) w.levy = 0;
        // (a crown's temper: a warlike crown clips its coin readily, a merchant crown guards it — coinage.debaseBias)
        w.debase = _num(w.debase) * _num((G.debaseBias || {})[KingdomAI.personalityId(k)], 1);
        if (f.purity - _num(G.debaseStep, 0.1) < _num(G.floor, 0.5) - 1e-9) w.debase = 0;
        if (!f.debt.length) w.default = 0;
        // The Crown's Purse adds two more ways out: sell offices (corruption after), sell crown land
        const fs = CrownBooks.enabled() ? CrownBooks.state(k) : null;
        if (!fs) { w.offices = 0; w.land = 0; } else {
            w.offices = _num(w.offices) * (1 - _num(fs.corruption));
            if (fs.demesne <= _num(CrownBooks.config().demesne.min, 0.05) + 1e-9) w.land = 0;
        }
        if (_num(k.stability, 50) < 30) w.levy = _num(w.levy) * 0.3;
        const total = Object.values(w).reduce((s, v) => s + Math.max(0, _num(v)), 0);
        if (total <= 0) return null;
        let roll = Utils.random() * total;
        let choice = 'levy';
        for (const [id, v] of Object.entries(w)) {
            roll -= Math.max(0, _num(v));
            if (roll < 0) { choice = id; break; }
        }
        if (choice === 'levy') Finance._levy(world, player, st, k, out);
        else if (choice === 'debase') Finance.debase(world, player, k, out);
        else if (choice === 'offices') Finance._sale(world, player, st, k, 'offices', out);
        else if (choice === 'land') Finance._sale(world, player, st, k, 'land', out);
        else Finance.crownDefault(world, player, k, out);
        f.missed = 0;
        f.unpaid = 0;
        return choice;
    },

    _levy(world, player, st, k, out) {
        const C = Finance.cfg('crowns');
        const f = Finance.kingdomState(k);
        const day = _day(world);
        f.levy = { until: day + _num(C.levyDays, 60), share: _num(C.levyShare, 0.3), day };
        Finance._record(st, world, { kind: 'levy', kingdomId: k.id, kingdom: k.name });
        if (Finance._touches(player, k)) Finance._note(out, '💰', 'A War Levy', `The crown of ${Names.realm(k.name)}, deep in debt, raises an extraordinary levy. The realm grumbles.`, 'warning');
    },

    /**
     * Who pays for offices and crown land: the realm's towns (their merchants and
     * gentry buy them), each by its people, at most half its purse — real coin
     * into the chests, never struck from nothing. (Struck from nothing, a sale
     * priced at 20 days of a revenue that counted the last sale doubled the
     * chests week on week: a crown in crisis made trillions in a few years.)
     * → pay(amount) → the coin raised.
     */
    saleBuyers(world, k) {
        return (amount) => {
            // (only towns that keep a purse: one without would pay out of nothing — Economy.drawTown)
            const towns = Economy.realmTowns(k, world).filter(t => Economy.townPurse(t.settlement) != null)
                .map(t => ({ settlement: t.settlement, weight: Math.max(1, _num(t.settlement.population)) }));
            return Economy.drawTowns(towns, amount, 0.5).paid;
        };
    },

    /** Sell offices or crown land (the Crown's Purse, world/crownBooks.js): gold now, corruption or lost demesne after. */
    _sale(world, player, st, k, kind, out) {
        const pay = Finance.saleBuyers(world, k);
        const gain = kind === 'offices' ? CrownBooks.sellOffices(k, { pay }) : CrownBooks.sellLand(k, { pay });
        if (!(gain > 0)) return 0;
        Finance._record(st, world, { kind: kind === 'offices' ? 'offices_sold' : 'land_sold', kingdomId: k.id, kingdom: k.name, amount: gain });
        if (Finance._touches(player, k)) {
            Finance._note(out, kind === 'offices' ? '📜' : '🌾', kind === 'offices' ? 'Offices for Sale' : 'Crown Land Sold',
                kind === 'offices' ? `The crown of ${Names.realm(k.name)} sells judgeships and collectorships for ${Utils.formatGold(gain)}g. Their buyers mean to have it back.`
                    : `The crown of ${Names.realm(k.name)} sells royal manors to the great houses for ${Utils.formatGold(gain)}g. Its own rents will be the less.`, 'warning');
        }
        return gain;
    },

    /** Clip the coin: gold for the mint now, dearer markets and less trust after. */
    debase(world, player, k, out = null) {
        const G = Finance.cfg('coinage');
        const C = Finance.cfg('crowns');
        const st = Finance.state(player);
        const f = Finance.kingdomState(k);
        const step = _num(G.debaseStep, 0.1);
        if (f.purity - step < _num(G.floor, 0.5) - 1e-9) return { success: false, reason: 'The coin is as base as it can be made.' };
        const day = _day(world);
        const before = f.purity;
        // The mint's new standard: more pieces from the same silver. The coin in hand
        // is not changed at once (world/moneySupply.js setStandard: the old finer
        // pieces are restruck week by week, and prices follow them)
        MoneySupply.setStandard(world, k, _round2(before - step));
        f.purity = _round2(f.purity);
        f.debasements++;
        f.lastDebaseDay = day;
        const R = MoneySupply.enabled() ? MoneySupply.realm(world, k.id) : null;
        // The crown restrikes its own chests at once: the extra pieces the same silver makes
        const chest = Math.floor(Math.max(0, _num(k.treasury)) * (before / f.purity - 1));
        if (chest > 0) {
            k.treasury = _num(k.treasury) + chest;
            CrownBooks.note(k, 'debase', chest);
            MoneySupply.note(world, k.id, chest, 'debase');
        }
        let gain = chest;
        // ...and the first of the old coin in hand is brought in (debasement.firstCall): the holders
        // get back as many pieces as they brought, the crown keeps the extra pieces. With no coin
        // counted in hand (no tick yet, before the first coin) there is nothing old to restrike:
        // the new standard is the coin at once, and the crown gains only from its own chests
        if (R && R.coin > 0) gain += MoneySupply.restrike(world, k, _num(MoneySupply.config().debasement.firstCall, 0.3));
        else if (R) R.lag = 0;
        for (const b of st.banks) if (b.relations && b.relations[k.id] != null) b.relations[k.id] = Math.max(-100, b.relations[k.id] - _num(C.debaseRelation, 10));
        Finance._record(st, world, { kind: 'debased', kingdomId: k.id, kingdom: k.name, purity: f.purity });
        const full = Math.round((Coinage.purityFactor(k) - 1) * 100);
        const text = `The mint of ${Names.realm(k.name)} strikes its coin at ${Math.round(f.purity * 100)}% silver: ${Utils.formatGold(gain)}g for the crown now, and more as the old coin comes in to be restruck. Prices in its markets will rise by about ${full}% as the new coin spreads.`;
        if (out && Finance._touches(player, k)) Finance._note(out, '💱', 'Coin Debased', text, 'warning');
        return { success: true, gain, purity: f.purity, text };
    },

    /**
     * The ruler's treasurers, allowed to touch the coin (kingdom.finance.treasurersCoin),
     * debase it in a crisis rather than let the soldiers go unpaid: one step,
     * never below the floor, and the ruler is told.
     */
    _treasurersDebase(world, player, k, out) {
        const f = Finance.kingdomState(k);
        const G = Finance.cfg('coinage');
        if (f.purity - _num(G.debaseStep, 0.1) < _num(G.floor, 0.5) - 1e-9) return null;
        const res = Finance.debase(world, player, k, null);
        if (res && res.success) {
            Finance._note(out, '📒', 'The Treasurers Clip the Coin', `The chests of ${Names.realm(k.name)} are empty and its debts unpaid: as you allowed, your treasurers have the mint strike baser coin (${Math.round(f.purity * 100)}% silver), ${Utils.formatGold(res.gain)}g for the crown now. Forbid it in the Treasury.`, 'warning');
            f.missed = 0;
            f.unpaid = 0;
        }
        return res;
    },

    /** The crown repudiates (part of) its debts: its lenders take the loss. */
    crownDefault(world, player, k, out = null, share = null) {
        const C = Finance.cfg('crowns');
        const st = Finance.state(player);
        const f = Finance.kingdomState(k);
        const day = _day(world);
        const cut = share != null ? share : _between(C.defaultShare || [0.5, 1], Utils.random());
        let total = 0;
        const hit = new Map();
        for (const d of f.debt.slice()) {
            const loss = Math.round(_num(d.owed) * cut);
            d.owed = _round2(_num(d.owed) - loss);
            total += loss;
            hit.set(d.bankId, _num(hit.get(d.bankId)) + loss);
            if (d.owed < 1) f.debt = f.debt.filter(x => x !== d);
        }
        f.defaults++;
        f.lastDefaultDay = day;
        f.debtRatio = _round2(Finance.crownDebt(k) / Finance.crownCapacity(k));
        k.stability = Math.max(0, _num(k.stability, 50) - _num(C.defaultStability, 10));
        const run = Finance.event('bank_run');
        for (const [bankId, loss] of hit) {
            const b = Finance.bank(player, bankId);
            if (!b) continue;
            // (the loss is the claim written off — d.owed above; the coin left the vault
            // when it was lent, so the vault itself loses nothing more)
            const before = Math.max(1, _num(b.capital));
            b.relations[k.id] = Math.max(-100, _num(b.relations[k.id]) - _num(C.defaultRelation, 60));
            if (b.status === 'open' && (b.capital <= 0 || loss / before >= _num(C.runIfLossShare, 0.25)) && run) Finance._startRun(world, player, st, b, out, `the default of ${Names.realm(k.name)}`);
        }
        // Bondholders share the loss
        let bondLoss = 0;
        for (const b of st.bonds) {
            if (b.kingdomId !== k.id) continue;
            const loss = Math.floor(_num(b.principal) * cut);
            b.principal -= loss;
            b.haircut = _num(b.haircut) + loss;
            bondLoss += loss;
        }
        st.bonds = st.bonds.filter(b => _num(b.principal) >= 1);
        st.stats.lostInFailures += bondLoss;
        Finance._record(st, world, { kind: 'crown_default', kingdomId: k.id, kingdom: k.name, amount: total });
        const text = `The crown of ${Names.realm(k.name)} repudiates ${Math.round(cut * 100)}% of its debts (${Utils.formatGold(total)}g).${bondLoss ? ` Your bonds lose ${Utils.formatGold(bondLoss)}g.` : ''}`;
        if (out && (bondLoss || Finance._touches(player, k))) Finance._note(out, '📛', 'A Crown Defaults', text, bondLoss ? 'error' : 'warning');
        return { success: true, amount: total, bondLoss, text };
    },

    /** Does news of this realm concern the player (they are in it, hold its bonds, or rule it)? */
    _touches(player, k) {
        if (!player || !k) return false;
        if (Finance._ruledId(player) === k.id) return true;
        const st = player.finance;
        if (st && Array.isArray(st.bonds) && st.bonds.some(b => b.kingdomId === k.id)) return true;
        return player.allegiance === k.id;
    },

    // ── The player as ruler: the crown's purse ──

    /** The kingdom the player rules, if any. */
    ruledKingdom(player, world) {
        const id = Finance._ruledId(player);
        return id != null ? _kingdom(world, id) : null;
    },

    /** Borrow for your own crown from the friendliest house. */
    royalBorrow(player, world, amount) {
        const k = Finance.ruledKingdom(player, world);
        if (!k) return { success: false, reason: 'You rule no realm.' };
        const res = Finance._crownBorrow(world, player, Finance.state(player), k, Math.floor(_num(amount)), null, { force: false });
        if (!res) return { success: false, reason: 'No house will lend the crown so much now.' };
        return { success: true, ...res, text: `${res.bank.name} lends the crown ${Utils.formatGold(res.amount)}g at ${(res.apr * 100).toFixed(1)}% a year.` };
    },

    royalDebase(player, world) {
        const k = Finance.ruledKingdom(player, world);
        if (!k) return { success: false, reason: 'You rule no realm.' };
        return Finance.debase(world, player, k, null);
    },

    royalDefault(player, world) {
        const k = Finance.ruledKingdom(player, world);
        if (!k) return { success: false, reason: 'You rule no realm.' };
        if (!Finance.kingdomState(k).debt.length) return { success: false, reason: 'The crown owes nothing.' };
        return Finance.crownDefault(world, player, k, null, 1);
    },

    // ──────────── EVENTS: runs, losses, seizures, silver ────────────

    _eventsDay(world, player, st, out) {
        const day = _day(world);
        const run = Finance.event('bank_run');
        const venture = Finance.event('venture_loss');
        const seizure = Finance.event('royal_seizure');
        const silver = Finance.event('silver_find');
        for (const b of st.banks.slice()) {
            if (b.status !== 'open') continue;
            const ratio = Finance.reserveRatio(b);
            if (run && !Finance.inPanic(b, day)) {
                let chance = _num(run.chance);
                if (ratio < _num(run.lowReserveAt, 0.5)) chance += _num(run.lowReserveChance, 0.01) * (1 - ratio / Math.max(0.01, _num(run.lowReserveAt, 0.5)));
                if (Utils.random() < chance) Finance._startRun(world, player, st, b, out, null);
            }
            if (venture && Utils.random() < _num(venture.chance)) {
                const loss = Math.round(Math.max(0, _num(b.capital)) * _between(venture.loss || [0.1, 0.25], Utils.random()));
                b.capital -= loss;
                Finance._payOut(world, b, loss); // (the cargo was bought and the crews paid: the coin is in the seat town)
                Finance._record(st, world, { kind: 'venture_loss', bankId: b.id, bank: b.name, amount: loss });
                if (Finance._exposed(player, b)) Finance._note(out, venture.icon || '🌊', venture.name || 'A venture lost', Finance._fill(venture.text, { bank: b.name, place: b.seat }), 'warning');
            }
            const k = _kingdom(world, b.kingdomId);
            if (seizure && k && k.isAlive !== false && k.id !== Finance._ruledId(player)) {
                const f = Finance.kingdomState(k);
                const atWar = Array.isArray(k.wars) && k.wars.length > 0;
                if ((!seizure.needsWar || atWar) && _num(f.debtRatio) >= _num(seizure.needsCrisis, 0.8) && Utils.random() < _num(seizure.chance)) {
                    const amount = Math.round(Math.max(0, _num(b.capital)) * _between(seizure.share || [0.2, 0.4], Utils.random()));
                    b.capital -= amount;
                    k.treasury = _num(k.treasury) + amount;
                    b.relations[k.id] = Math.max(-100, _num(b.relations[k.id]) - _num(seizure.relation, 50));
                    Finance._record(st, world, { kind: 'royal_seizure', bankId: b.id, bank: b.name, kingdomId: k.id, kingdom: k.name, amount });
                    if (Finance._exposed(player, b) || Finance._touches(player, k)) {
                        Finance._note(out, seizure.icon || '👑', seizure.name || 'Royal seizure', Finance._fill(seizure.text, { bank: b.name, kingdom: k.name, amount }), 'warning');
                    }
                    if (run && !Finance.inPanic(b, day)) Finance._startRun(world, player, st, b, out, `the seizure by ${Names.realm(k.name)}`);
                }
            }
            if (b.status === 'open' && _num(b.capital) <= 0 && !Finance.inPanic(b, day) && run) Finance._startRun(world, player, st, b, out, 'empty vaults');
        }
        if (silver) {
            for (const k of (world.kingdoms || []).filter(x => x && x.isAlive !== false && x.finance && x.finance.purity < 1)) {
                if (Utils.random() >= _num(silver.chance)) continue;
                const f = Finance.kingdomState(k);
                // (the mint strikes finer coin again; it mixes into the coin in hand week by week)
                MoneySupply.setStandard(world, k, Math.min(1, _round2(f.purity + _num(silver.purity, 0.1))));
                Finance._record(st, world, { kind: 'silver_find', kingdomId: k.id, kingdom: k.name, purity: f.purity });
                if (Finance._touches(player, k)) Finance._note(out, silver.icon || '⛏️', silver.name || 'New silver', Finance._fill(silver.text, { kingdom: k.name }), 'success');
            }
        }
    },

    _fill(text, tokens) {
        return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (tokens[k] != null ? tokens[k] : m));
    },

    /** Does the player have money with this house (deposits) or owe it? */
    _exposed(player, bank) {
        const st = player && player.finance;
        if (!st) return false;
        if (bank.owner === 'player') return true;
        return _num(st.accounts[bank.id] && st.accounts[bank.id].balance) > 0 || st.loans.some(l => l.bankId === bank.id);
    },

    _startRun(world, player, st, bank, out, cause) {
        const run = Finance.event('bank_run');
        if (!run || bank.status !== 'open') return;
        const day = _day(world);
        bank.panic = { since: day, until: day + _num(run.days, 10), cause: cause || null, paid: 0, paidDay: null };
        if (bank.owner === 'player') bank.lastRunDay = day;
        Finance._record(st, world, { kind: 'bank_run', bankId: bank.id, bank: bank.name, kingdomId: bank.kingdomId, place: bank.seat });
        if (out && Finance._exposed(player, bank)) {
            Finance._note(out, run.icon || '🏃', `${run.name || 'Run on the bank'}: ${bank.name}`,
                `${Finance._fill(run.text, { bank: bank.name, place: bank.seat })}${cause ? ` (after ${cause})` : ''} Withdrawals are rationed for ${_num(run.days, 10)} days.`, 'error');
        }
    },

    /** A run ends: the house survives (poorer) or fails. */
    _endPanic(world, player, st, bank, out) {
        const run = Finance.event('bank_run') || {};
        const ratio = Finance.reserveRatio(bank);
        bank.panic = null;
        if (bank.owner === 'player') {
            Finance._note(out, '🏦', 'Your House Stands', `The run on ${bank.name} is over: you paid every depositor who came. Trust will take a while to return.`, 'success');
            return;
        }
        const fail = _clamp(_num(run.failBase, 0.1) + (0.6 - ratio) * _num(run.failPerReserve, 0.8), _num(run.failMin, 0.02), _num(run.failMax, 0.9));
        if (_num(bank.capital) <= 0 || Utils.random() < fail) {
            Finance._fail(world, player, st, bank, out);
        } else {
            // (what the run drew out went home with the depositors: the seat town's purse)
            const drawn = Math.max(0, _num(bank.capital)) * _num(run.survivorLoss, 0.1);
            bank.capital = _round2(_num(bank.capital) - drawn);
            Finance._payOut(world, bank, drawn);
            if (Finance._exposed(player, bank)) Finance._note(out, '🏦', 'The House Stands', `${bank.name} weathered the run, poorer but open.`, 'info');
        }
    },

    _fail(world, player, st, bank, out) {
        const run = Finance.event('bank_run') || {};
        const day = _day(world);
        bank.status = 'failed';
        bank.failedDay = day;
        bank.panic = null;
        const acct = st.accounts[bank.id];
        let text = `${bank.name} of ${bank.seat} has failed. Its doors are shut and its receivers sell what is left.`;
        // The receivers call in what they can of the house's loans to the merchants (out of
        // the realm's purses: run.receiverRecovery of the book), to pay its depositors
        if (bank.owner !== 'player' && _num(bank.merchantBook) > 0) {
            const got = Finance._merchantInterest(world, bank, _num(bank.merchantBook) * _num(run.receiverRecovery, 0.5), _num(Finance.cfg('playerBank').callTownShare, 0.25));
            bank.capital = _round2(Math.max(0, _num(bank.capital)) + got);
        }
        if (acct && _num(acct.balance) > 0) {
            const share = _between(run.recovery || [0.3, 0.6], Utils.random());
            const want = Math.floor(_num(acct.balance) * share);
            // (paid out of what the house had left — the player's deposit was part of its capital —
            // and, past its vault, out of its seat town's purse: the receivers sell its strongroom,
            // plate and paper to the town's merchants, as far as their coin goes; Bills does the same)
            const fromVault = Math.min(want, Math.floor(Math.max(0, _num(bank.capital))));
            bank.capital = _round2(_num(bank.capital) - fromVault);
            const seatTown = want > fromVault ? Finance._seatOf(world, bank) : null;
            const back = _round2(fromVault + (seatTown ? Economy.drawTown(seatTown, want - fromVault) : 0));
            const lost = Math.round(_num(acct.balance) - back);
            player.gold = _num(player.gold) + back;
            st.stats.lostInFailures += lost;
            text += ` The receivers pay you ${Utils.formatGold(back)}g of your ${Utils.formatGold(acct.balance)}g on deposit.`;
        }
        delete st.accounts[bank.id];
        if (bank.owner === 'player') {
            const P = Finance.cfg('playerBank');
            const lost = Math.max(0, Math.round(Finance.ownEquity(world, bank)));
            for (const k of world.kingdoms || []) {
                if (k && k.finance && Array.isArray(k.finance.debt)) k.finance.debt = k.finance.debt.filter(d => d.bankId !== bank.id);
            }
            // (the receivers pay what is left in the vault to the depositors: the seat town's purse)
            if (_num(bank.capital) > 0) Finance._ownPayOut(world, bank, bank.capital);
            bank.capital = 0;
            bank.loanBook = 0;
            bank.publicDeposits = 0;
            Finance._repHit(player, bank.kingdomId, _num(P.failRep, 20));
            const prestige = Math.min(House.getPrestige(player), _num(P.failPrestige, 25));
            if (prestige > 0 && player.house) House.spend(player.house, prestige, `the failure of ${bank.name}`, day);
            text = `Your house, ${bank.name}, has failed. The receivers take what is left for the depositors${lost ? `, and your ${Utils.formatGold(lost)}g stake is gone` : ''}. ${bank.seat} will not soon forget it.`;
        }
        // An NPC house's receivers sell what is left and pay it to its creditors and depositors —
        // the merchants of its seat town (the player's own share was paid above): the vault's coin
        // goes back into circulation, not into a shut strongroom the census no longer counts
        if (bank.owner !== 'player' && _num(bank.capital) > 0) {
            Finance._ownPayOut(world, bank, bank.capital);
            bank.capital = 0;
        }
        // (its loans to the merchants are written off: the coin is already in their towns)
        bank.merchantBook = 0;
        Finance._record(st, world, { kind: 'bank_failed', bankId: bank.id, bank: bank.name, kingdomId: bank.kingdomId, place: bank.seat });
        Finance._note(out, '🏚️', 'A Banking House Fails', text, acct || bank.owner === 'player' ? 'error' : 'warning');
    },

    /** A failed house's seat gets a new house after a while. */
    _refoundDay(world, player, st, day) {
        const B = Finance.cfg('banks');
        for (const b of st.banks.slice()) {
            if (b.status !== 'failed' || b.refounded || day - _num(b.failedDay) < _num(B.refoundDays, 90)) continue;
            b.refounded = true;
            const tile = world.getTile ? world.getTile(b.q, b.r) : null;
            const s = tile && tile.settlement;
            if (!s || s.kingdom == null) continue;
            const k = _kingdom(world, s.kingdom);
            if (!k || k.isAlive === false) continue;
            const nb = Finance._newBank(world, st, { q: b.q, r: b.r, name: s.name || b.seat, kingdom: s.kingdom, population: s.population });
            // (its capital raised in the realm, as any house founded in a running world: never struck from nothing;
            // short of the coin, the realm's own house is founded weekly once it can be — Finance._crownHouses)
            if (!Finance._raiseCapital(world, k, { q: b.q, r: b.r, name: s.name || b.seat }, nb, { crown: false, realm: true })) {
                st.banks.splice(st.banks.indexOf(nb), 1);
                continue;
            }
            Finance._record(st, world, { kind: 'bank_founded', bankId: nb.id, bank: nb.name, kingdomId: nb.kingdomId, place: nb.seat });
        }
    },

    // ──────────── DEBTORS' PRISON ────────────

    _prisonDay(world, player, st, out) {
        const D = Finance.cfg('default');
        if (player.jailState) return;
        const tile = Finance._here(player, world);
        const s = tile && tile.settlement;
        if (!s || s.kingdom == null) return;
        const w = st.wanted[s.kingdom];
        if (!w) return;
        if (Utils.random() >= _num(D.arrestChance, 0.2)) return;
        const days = Math.min(_num(D.prisonMaxDays, 20), Math.max(1, Math.round(_num(D.prisonBaseDays, 5) + _num(w.amount) / 1000 * _num(D.prisonDaysPer1000, 1))));
        player.jailState = {
            daysRemaining: days, totalDays: days, offense: 'unpaid debts', offenseNumber: 1,
            settlement: s.name || 'the town', bailCost: Math.round(_num(w.amount) * _num(D.prisonBailShare, 0.15)),
            escapeChance: 0.08 + _num(player.skills && player.skills.stealth) * 0.03,
        };
        player.stamina = 0;
        player.movementRemaining = 0;
        delete st.wanted[s.kingdom];
        Finance._note(out, '⛓️', "Debtors' Prison", `The watch of ${s.name || 'the town'} knows your face: you are thrown into the debtors' prison for ${days} days.`, 'error');
    },

    // ──────────── READERS ────────────

    /** A one-glance summary for panels and the counsel. */
    summary(player, world) {
        const st = Finance.state(player);
        const report = Finance.creditReport(player, world);
        const dailyDue = st.loans.reduce((s, l) => s + _num(l.dailyPayment), 0);
        return {
            deposits: Math.floor(Finance.totalDeposits(player)), debt: report.debt, dailyDue,
            bonds: st.bonds.reduce((s, b) => s + _num(b.principal), 0), loans: st.loans.length,
            overdue: st.loans.filter(l => _num(l.overdue) > 0).length, score: report.score, band: report.band, label: report.label,
            banks: Finance.openBanks(player).length,
        };
    },

    /** Loans at risk: [{ loan, lender, overdue, next: 'bailiffs'|'seizure'|'default', inDays }]. */
    atRisk(player, world) {
        const st = player && player.finance;
        if (!st || !Array.isArray(st.loans)) return [];
        const D = Finance.cfg('default');
        const out = [];
        for (const l of st.loans) {
            const o = _num(l.overdue);
            if (o <= 0) continue;
            const steps = [['bailiffs', _num(D.bailiffsAt, 7)], ['seizure', _num(D.seizeAt, 14)], ['default', _num(D.declareAt, 30)]];
            const next = steps.find(([, at]) => o < at) || ['default', _num(D.declareAt, 30)];
            out.push({ loan: l, lender: Finance._lenderName(player, world, l), overdue: o, next: next[0], inDays: Math.max(0, next[1] - o) });
        }
        return out.sort((a, b) => a.inDays - b.inDays);
    },

    /** A realm's money at a glance: { purity, priceMult, debt, ratio, levy, defaults, trust }. */
    realmReport(world, kingdom) {
        if (!kingdom) return null;
        const f = kingdom.finance || {};
        const day = _day(world);
        return {
            purity: Coinage.purity(kingdom), priceMult: Coinage.priceMultiplier(world, { kingdom: kingdom.id }),
            debt: Math.round(Finance.crownDebt(kingdom)), ratio: _num(f.debtRatio), income: _num(f.income),
            levy: !!(f.levy && _num(f.levy.until) >= day), defaults: _num(f.defaults), trust: Coinage.trust(kingdom, day, world),
            lastDefaultDay: f.lastDefaultDay != null ? f.lastDefaultDay : null,
        };
    },

    /** Recent money news within `days` (the heralds and chatter read finance.history directly). */
    recent(player, world, days = 30) {
        const st = player && player.finance;
        const day = _day(world);
        return st && Array.isArray(st.history) ? st.history.filter(h => h && day - _num(h.day) <= days) : [];
    },
};

// ============================================
// BANKING — the loan catalogue, and the old royal-bank calls kept as a
// thin facade over Finance (re-exported from marketDynamics.js)
// ============================================

export const Banking = {
    /** Fallback loan catalogue, used only when data/market.json has no loanOptions. */
    DEFAULT_LOAN_OPTIONS: [
        { id: 'small', name: 'Small Loan', amount: 500, interestRate: 0.10, duration: 30 },
        { id: 'medium', name: 'Medium Loan', amount: 2000, interestRate: 0.15, duration: 60 },
        { id: 'large', name: 'Large Loan', amount: 5000, interestRate: 0.20, duration: 90 },
    ],

    /** Loan catalogue from data/market.json (set by DataLoader). */
    _loanOptions: null,

    catalogue() {
        return Array.isArray(this._loanOptions) && this._loanOptions.length > 0 ? this._loanOptions : this.DEFAULT_LOAN_OPTIONS;
    },

    /**
     * The catalogue with a rough availability (gold × 2 + 500 a property);
     * the banking houses price and gate the real offers (Finance.loanOffers).
     */
    getLoanOptions(player, kingdomId) {
        const maxLoan = Math.floor(_num(player && player.gold) * 2 + ((player && player.properties && player.properties.length) || 0) * 500);
        return this.catalogue().map(opt => ({ ...opt, available: maxLoan >= opt.amount, kingdomId }));
    },

    /** Borrow from a house of that realm that serves the player here (see Finance.takeLoan). */
    takeLoan(player, loanType, kingdomId, world = null) {
        if (!world) return { success: false, reason: 'Visit a banking house to borrow.' };
        const here = Finance.banksAt(player, world, Finance._here(player, world));
        const bank = here.find(b => b.kingdomId === kingdomId) || here[0];
        if (!bank) return { success: false, reason: 'Visit a banking house to borrow.' };
        return Finance.takeLoan(player, world, bank.id, loanType);
    },

    /** The day's loan payments (Finance.processDay runs these as part of its tick). */
    processLoans(player, world) {
        Finance.migrateLegacyLoans(player, world);
        const res = Finance.processLoans(world, player);
        return { paid: res.paid, defaulted: res.defaulted };
    },

    repayLoan(player, loanId, world = null) {
        return Finance.repayLoan(player, world, loanId);
    },
};
