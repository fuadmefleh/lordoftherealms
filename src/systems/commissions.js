// ============================================
// COMMISSIONS — hire a town's tradesmen to work your goods
// ============================================
//
// Bring grain to the mill and come back for flour; flour or grain to the
// baker for bread; iron and coal to the smithy for tools; hides to the
// tannery... every trade a town keeps (data/markets.json `recipes`, where the
// place is big enough for it) and every craft recipe its craftsmen will take
// on (data/crafting.json, by station: the inn's cook, the workshops, the
// smelter, the apothecary, the tanner).
//
// You pay for their time one of two ways:
//   - a fee: a share of what the product is worth here (more when you
//     haggle in a tongue you lack, systems/languages.js); the gold goes to
//     the town's coffers;
//   - a cut: the tradesman keeps a share of the product, which goes into
//     the town's market stock.
// The inputs are handed over at once. The job takes as many days as the
// trade's hands need; it is collected at the same town, and the player is
// told when it's ready (processDay).
//
// State: player.commissions = [{ id, kind, recipeId, label, town, q, r,
// runs, pay, fee, out: {good: n}, readyDay, collected, startDay, inputs,
// workFee, materials, materialsCost, cancelled, sent }]. Content in
// data/commissions.json. No randomness; player and world passed in.
//
// No one-way doors: a job not yet done can be called off (cancel) - the
// finished share of the product and the unworked share of your goods wait
// for you, and the unworked share of the fee comes back from the town's
// purse less what the craftsman keeps for his trouble (cancel.refundShare);
// an ordered piece's unbought stuff goes back to the town's stock and its
// price back to you. A finished job can be sent after you (send): a carrier
// of that town, paid into its purse by distance and load, brings it to you
// wherever you are after days on the road (send.hexesPerDay).
//
// Grades (core/grades.js): the work comes out in the town's grades — its
// craftsmanship for the product (world/marketGrades.js, + the trade's
// data/craftGrades.json hired.levelBonus, + the grade of the goods you
// brought) sets the shares of Poor, Fine, Excellent and Masterwork, rounded
// down, the rest Common (job.grades; handed over on collection, best first).
// The town's best hand at the trade's practised skill (Smithing, Tanning &
// Weaving, Brewing — systems/tradeSkills.js, its townsfolk roster) raises or
// lowers that craftsmanship by their level (quote.master).

import { BuildStores } from './buildStores.js';
import { DataLoader } from '../core/dataLoader.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { PlayerInventory } from '../core/inventory.js';
import { Grades } from '../core/grades.js';
import { MarketGrades } from '../world/marketGrades.js';
import { Languages } from './languages.js';
import { Ledger } from './ledger.js';
import { TradeSkills } from './tradeSkills.js';
// (the real worker who takes the job, away from the town's own work till it's done)
import { TownJobs } from './townJobs.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Economy } from '../world/economy.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _day = (world) => _num(world && world.day, 0);
const RANK = { village: 0, town: 1, city: 2, capital: 3 };

let _nextId = 1;

export const Commissions = {
    config() {
        const g = DataLoader._gamedata;
        return (g && _obj(g.commissions)) || { fee: { share: 0.2, min: 1 }, cut: { share: 0.25 }, tradeShare: 0.5, minPerDay: 4, maxRuns: 200, stations: {}, tradeNames: {}, tradeVerbs: {} };
    },

    _goodName(id) {
        const G = DataLoader._gamedata && DataLoader._gamedata.playerEconomy && DataLoader._gamedata.playerEconomy.GOODS;
        const g = G && G[String(id).toUpperCase()];
        return (g && g.name) || String(id).replace(/_/g, ' ');
    },

    _base(id) {
        const G = DataLoader._gamedata && DataLoader._gamedata.playerEconomy && DataLoader._gamedata.playerEconomy.GOODS;
        const g = G && G[String(id).toUpperCase()];
        return g && g.basePrice > 0 ? g.basePrice : 5;
    },

    /** What a unit of a good is worth in this town today */
    _worth(world, settlement, id) {
        const base = Commissions._base(id);
        if (settlement && settlement.market && SettlementMarket.tracks(id)) {
            const tile = world && typeof world.getTile === 'function' ? world.getTile(settlement.q, settlement.r) : null;
            const v = SettlementMarket.value(world, settlement, tile, id, base);
            if (v > 0) return v;
        }
        return base;
    },

    /**
     * Every process for hire in a settlement: [{ id, kind: 'trade'|'craft',
     * recipeId, label, who, in: {good: per run}, out: {good: per run},
     * perDay }].
     */
    offers(world, settlement) {
        if (!settlement) return [];
        const C = Commissions.config();
        const out = [];
        // The town's own trades
        const recipes = (DataLoader._gamedata && DataLoader._gamedata.markets && DataLoader._gamedata.markets.recipes) || [];
        for (const rc of recipes) {
            if (!SettlementMarket.hasTrade(settlement, rc.id)) continue;
            const inp = SettlementMarket.recipeGoods(rc.id, 'in');
            const outp = SettlementMarket.recipeGoods(rc.id, 'out');
            if (!Object.keys(inp).length || !Object.keys(outp).length) continue;
            const cap = SettlementMarket.tradeCapacity(settlement, rc.id);
            const verb = (C.tradeVerbs || {})[rc.id] || 'Work';
            const outName = Object.keys(outp).map(Commissions._goodName).join(', ');
            out.push({
                id: `trade:${rc.id}`, kind: 'trade', recipeId: rc.id,
                label: `${verb} ${outName.toLowerCase()}`, who: (C.tradeNames || {})[rc.id] || rc.id,
                in: inp, out: outp,
                perDay: Math.max(_num(C.minPerDay, 4), Math.floor(cap * _num(C.tradeShare, 0.5))),
            });
        }
        // The craftsmen's work (data/crafting.json), by station
        const craft = (DataLoader._gamedata && DataLoader._gamedata.crafting && DataLoader._gamedata.crafting.recipes) || [];
        const rank = RANK[settlement.type] != null ? RANK[settlement.type] : 0;
        for (const r of craft) {
            const st = _obj((C.stations || {})[r.station]);
            if (!st || rank < (RANK[st.minType] || 0)) continue;
            // (a town's workshops take on harder work than a village's; a city's armourers the hardest)
            let s = rank >= 1 && st.town ? { ...st, ...st.town } : st;
            if (rank >= 2 && _obj(st.city)) s = { ...s, ...st.city };
            if (_num(r.difficulty, 1) > _num(s.maxDifficulty, 3)) continue;
            if (!_obj(r.ingredients) || !_obj(r.result)) continue;
            out.push({
                id: `craft:${r.id}`, kind: 'craft', recipeId: r.id,
                label: r.label || r.id, icon: r.icon || null, who: s.who || r.station,
                in: { ...r.ingredients }, out: { ...r.result },
                perDay: Math.max(1, _num(s.perDay, 4)),
            });
        }
        return out;
    },

    /** The practised skill the work of an offer takes (systems/tradeSkills.js), or null */
    skillOf(offer) {
        if (!offer) return null;
        if (offer.kind === 'trade') return TradeSkills.forTrade(offer.recipeId);
        const recipes = (DataLoader._gamedata && DataLoader._gamedata.crafting && DataLoader._gamedata.crafting.recipes) || [];
        const r = recipes.find(x => x.id === offer.recipeId);
        if (!r) return null;
        return (r.skill && TradeSkills.forCraft(r.skill)) || TradeSkills.forStation(r.station);
    },

    /** Is this the weaponsmith's work (a craft recipe of the arms station)? */
    isArmsOffer(offer) {
        if (!offer || offer.kind !== 'craft') return false;
        const recipes = (DataLoader._gamedata && DataLoader._gamedata.crafting && DataLoader._gamedata.crafting.recipes) || [];
        const r = recipes.find(x => x.id === offer.recipeId);
        return !!r && r.station === 'arms';
    },

    offer(world, settlement, offerId) {
        return Commissions.offers(world, settlement).find(o => o.id === offerId) || null;
    },

    /** How many runs the player's pack can feed (whole units of every input) — with a town, its store-room of theirs too */
    maxRuns(player, offer, settlement = null) {
        const inv = (player && player.inventory) || {};
        let n = Infinity;
        for (const [g, per] of Object.entries(offer.in)) n = Math.min(n, Math.floor((_num(inv[g]) + (settlement ? BuildStores.has(player, settlement, g) : 0)) / per));
        return Number.isFinite(n) ? Math.max(0, Math.min(n, _num(Commissions.config().maxRuns, 200))) : 0;
    },

    /**
     * What `runs` of an offer cost and give, paid by `pay` ('fee' | 'cut'):
     * { inputs, made, keep, give, fee, days }.
     */
    quote(player, world, settlement, offer, runs, pay = 'fee', opts = {}) {
        const C = Commissions.config();
        const n = Math.max(1, Math.floor(runs));
        const inputs = {};
        for (const [g, per] of Object.entries(offer.in)) inputs[g] = Math.ceil(per * n - 1e-9);
        if (opts.supply) {
            // An order: he finds the stuff himself, out of the town's stock, at its price
            const sup = Commissions.supplyQuote(world, settlement, inputs);
            const q = Commissions.quote(null, world, settlement, offer, n, 'fee');
            const tongue = player ? Languages.tradeModifier(player, settlement, world) : 0;
            const fee = Math.max(_num((C.fee || {}).min, 1), Math.round(q.worth * _num((C.fee || {}).share, 0.2) * (1 - tongue)));
            return { ...q, inputs: {}, fee, supply: true, materials: sup.goods, materialsCost: sup.cost, short: sup.short, total: fee + sup.cost };
        }
        const made = {};
        for (const [g, per] of Object.entries(offer.out)) made[g] = Math.floor(per * n + 1e-9);
        let worth = 0;
        for (const [g, q] of Object.entries(made)) worth += q * Commissions._worth(world, settlement, g);
        let fee = 0;
        const keep = {};
        const give = { ...made };
        if (pay === 'cut') {
            const share = _num((C.cut || {}).share, 0.25);
            for (const [g, q] of Object.entries(made)) {
                const k = Math.min(q, Math.max(q > 1 ? 1 : 0, Math.round(q * share)));
                keep[g] = k;
                give[g] = q - k;
            }
        } else {
            // a fee on what the work adds; dearer when you can't haggle in the tongue
            const tongue = player ? Languages.tradeModifier(player, settlement, world) : 0;
            fee = Math.max(_num((C.fee || {}).min, 1), Math.round(worth * _num((C.fee || {}).share, 0.2) * (1 - tongue)));
        }
        const days = Math.max(0, Math.ceil(n / Math.max(1, offer.perDay)) - 1);
        const hand = TradeSkills.hiredBonus(settlement, world, Commissions.skillOf(offer));
        const grades = Commissions.gradesFor(player, settlement, inputs, give, hand.bonus);
        return { runs: n, inputs, made, keep, give, fee, worth: Math.round(worth), days, grades, master: hand.master, masterBonus: hand.bonus };
    },

    /**
     * The town goods an order's inputs come to: goods the market keeps are
     * bought as they are; a part it doesn't keep (a grip, a haft, a shield
     * boss) is made from the inputs of the craft recipe that makes it, down
     * to market goods. → { goods: {good: n}, cost, short: [goods the town
     * lacks or nobody here can make] }.
     */
    supplyQuote(world, settlement, inputs) {
        const recipes = (DataLoader._gamedata && DataLoader._gamedata.crafting && DataLoader._gamedata.crafting.recipes) || [];
        const goods = {};
        const short = new Set();
        const expand = (g, qty, depth) => {
            if (!(qty > 0)) return;
            if (SettlementMarket.tracks(g)) { goods[g] = _num(goods[g]) + qty; return; }
            const r = depth < 3 && recipes.find(x => x && _obj(x.result) && _num(x.result[g]) > 0 && _obj(x.ingredients)
                && Object.keys(x.ingredients).every(k => SettlementMarket.tracks(k) || k !== g));
            if (!r) { short.add(g); return; }
            const runs = Math.ceil(qty / _num(r.result[g], 1) - 1e-9);
            for (const [k, per] of Object.entries(r.ingredients)) expand(k, per * runs, depth + 1);
        };
        for (const [g, n] of Object.entries(inputs || {})) expand(g, n, 0);
        let cost = 0;
        for (const [g, n] of Object.entries(goods)) {
            const have = settlement && settlement.market ? SettlementMarket.available(settlement, g) : 0;
            if (have < n) short.add(g);
            cost += n * Commissions._worth(world, settlement, g);
        }
        return { goods, cost: Math.round(cost), short: [...short] };
    },

    /**
     * The grades the work comes out in: { good: { poor, fine, excellent,
     * masterwork } } of the units handed back (the rest Common).
     */
    gradesFor(player, settlement, inputs, give, handBonus = 0) {
        const out = {};
        if (!settlement) return out;
        // The goods you bring: better stuff makes better work
        let n = 0, sum = 0;
        for (const [g, k] of Object.entries(inputs || {})) {
            if (!Grades.gradeable(g) || !player) continue;
            const p = Grades.peek(player, g, k, { order: 'best' });
            n += p.n; sum += p.index * p.n;
        }
        const inputBonus = n > 0 ? (sum / n - Grades.COMMON) * 1.5 : 0;
        const bonus = _num(((Grades.data() || {}).hired || {}).levelBonus, 0.5) + inputBonus + _num(handBonus);
        for (const [g, q] of Object.entries(give || {})) {
            if (!(q > 0) || !Grades.gradeable(g)) continue;
            const mix = MarketGrades.mix(MarketGrades.level(settlement, g) + bonus);
            const e = {};
            let left = q;
            for (const id of ['masterwork', 'excellent', 'fine', 'poor']) {
                const k = Math.min(left, Math.floor(q * mix[id] + 1e-9));
                if (k > 0) { e[id] = k; left -= k; }
            }
            if (Object.keys(e).length) out[g] = e;
        }
        return out;
    },

    /**
     * Hand the goods over: the job starts. → { success, job, text } or
     * { success: false, reason }.
     */
    commission(player, world, offerId, runs, pay = 'fee', opts = {}) {
        const tile = world && world.getTile(player.q, player.r);
        const s = tile && tile.settlement;
        if (!s) return { success: false, reason: 'There is no one here to hire.' };
        const offer = Commissions.offer(world, s, offerId);
        if (!offer) return { success: false, reason: `No one in ${s.name} does that work.` };
        if (Math.floor(runs) < 1) return { success: false, reason: 'Nothing to do.' };
        if (opts.supply) return Commissions._order(player, world, s, offer, runs);
        const q = Commissions.quote(player, world, s, offer, runs, pay);
        const inv = player.inventory || (player.inventory = {});
        // (the stuff from the player's own store-room in the town first, then the packs: systems/buildStores.js)
        const stored = BuildStores.cover(player, s, q.inputs);
        for (const [g, n] of Object.entries(q.inputs)) {
            if (_num(inv[g]) + _num(stored[g]) < n) return { success: false, reason: `You need ${n} ${Commissions._goodName(g).toLowerCase()}${_num(stored[g]) > 0 ? ` (${stored[g]} in your store-room here)` : ''}.` };
        }
        if (pay !== 'cut' && _num(player.gold) < q.fee) return { success: false, reason: `${offer.who[0].toUpperCase() + offer.who.slice(1)} ask${offer.who.endsWith('s') ? '' : 's'} ${Utils.formatGold(q.fee)} gold.` };
        if (Object.values(q.give).every(v => v <= 0)) return { success: false, reason: 'That is too little to be worth their while: bring more.' };
        // (the best of what you carry goes to the work — core/grades.js)
        const fromStore = BuildStores.draw(player, s, stored);
        for (const [g, n] of Object.entries(q.inputs)) {
            const rest = n - _num(fromStore[g]);
            if (rest > 0) Grades.remove(player, g, rest, { order: 'best' });
        }
        if (pay !== 'cut') {
            player.gold -= q.fee;
            Ledger.record(player, 'hiredWork', -q.fee);
            Commissions._payTown(world, s, q.fee);
        } else if (s.market) {
            for (const [g, n] of Object.entries(q.keep)) if (n > 0 && SettlementMarket.tracks(g)) SettlementMarket.add(s, g, n);
        }
        if (!Array.isArray(player.commissions)) player.commissions = [];
        const job = {
            id: `cm_${_day(world)}_${_nextId++}_${player.commissions.length}`,
            kind: offer.kind, recipeId: offer.recipeId, label: offer.label, who: offer.who,
            town: s.name, q: s.q, r: s.r, runs: q.runs, pay, fee: q.fee, kept: q.keep,
            out: q.give, grades: q.grades, readyDay: _day(world) + q.days, collected: false, told: false,
            startDay: _day(world), inputs: { ...q.inputs }, workFee: pay === 'cut' ? 0 : q.fee,
        };
        player.commissions.push(job);
        const hand = TownJobs.engage(world, s, offer, job.readyDay, offer.label);
        if (hand) job.worker = `${hand.first} ${hand.last}`;
        const outText = Object.entries(q.give).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${Commissions._goodName(g).toLowerCase()}`).join(', ');
        const when = q.days <= 0 ? 'by the end of the day' : `in ${q.days + 1} days`;
        return { success: true, job, text: `${offer.who[0].toUpperCase() + offer.who.slice(1)} will have ${outText} for you ${when}${pay === 'cut' ? ' (keeping their cut)' : ` (${Utils.formatGold(q.fee)} gold)`}.` };
    },

    /**
     * Order a piece: the craftsman buys the stuff out of the town's stock
     * (its price into the town's purse) and works it for his fee.
     */
    _order(player, world, s, offer, runs) {
        const q = Commissions.quote(player, world, s, offer, runs, 'fee', { supply: true });
        const name = (g) => Commissions._goodName(g).toLowerCase();
        if (q.short.length) return { success: false, reason: `${s.name} has no ${q.short.map(name).join(' or ')} to spare for it.` };
        if (_num(player.gold) < q.total) return { success: false, reason: `${offer.who[0].toUpperCase() + offer.who.slice(1)} ask${offer.who.endsWith('s') ? '' : 's'} ${Utils.formatGold(q.total)} gold, the stuff and the work.` };
        for (const [g, n] of Object.entries(q.materials)) SettlementMarket.take(s, g, n);
        player.gold -= q.total;
        Ledger.record(player, 'hiredWork', -q.total);
        Commissions._payTown(world, s, q.total);
        if (!Array.isArray(player.commissions)) player.commissions = [];
        const job = {
            id: `cm_${_day(world)}_${_nextId++}_${player.commissions.length}`,
            kind: offer.kind, recipeId: offer.recipeId, label: offer.label, who: offer.who,
            town: s.name, q: s.q, r: s.r, runs: q.runs, pay: 'order', fee: q.total, kept: {},
            out: q.give, grades: q.grades, readyDay: _day(world) + q.days, collected: false, told: false,
            startDay: _day(world), inputs: {}, workFee: q.fee, materials: { ...q.materials }, materialsCost: _num(q.materialsCost),
        };
        player.commissions.push(job);
        const hand = TownJobs.engage(world, s, offer, job.readyDay, offer.label);
        if (hand) job.worker = `${hand.first} ${hand.last}`;
        const outText = Object.entries(q.give).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${name(g)}`).join(', ');
        const when = q.days <= 0 ? 'by the end of the day' : `in ${q.days + 1} days`;
        return { success: true, job, text: `${offer.who[0].toUpperCase() + offer.who.slice(1)} will have ${outText} for you ${when} (${Utils.formatGold(q.total)} gold, the stuff bought in ${s.name}).` };
    },

    /** `n` units of `g` just handed over from a job: its graded units go first, best first. */
    _handGrades(player, job, g, n) {
        const e = _obj(job.grades) && _obj(job.grades[g]);
        if (!e || !(n > 0)) return;
        let left = n;
        for (const id of ['masterwork', 'excellent', 'fine', 'poor']) {
            const k = Math.min(left, _num(e[id]));
            if (k > 0) {
                Grades.add(player, g, k, id);
                e[id] -= k;
                left -= k;
                if (!(e[id] > 0)) delete e[id];
            }
        }
    },

    /** Jobs not yet collected */
    pending(player) {
        return (Array.isArray(player && player.commissions) ? player.commissions : []).filter(j => !j.collected);
    },

    isReady(job, world) {
        return !!job && _day(world) >= _num(job.readyDay);
    },

    /** Collect every ready job at the town the player is in → { success, got, left, text } */
    collect(player, world) {
        const tile = world && world.getTile(player.q, player.r);
        const s = tile && tile.settlement;
        if (!s) return { success: false, reason: 'Your work waits in the town you left it in.' };
        const here = Commissions.pending(player).filter(j => j.q === s.q && j.r === s.r && !j.sent);
        const ready = here.filter(j => Commissions.isReady(j, world));
        if (!ready.length) return { success: false, reason: here.length ? 'Nothing is ready yet.' : 'You have no work waiting here.' };
        const got = {};
        let full = false;
        for (const job of ready) if (Commissions._handOver(player, job, got)) full = true;
        player.commissions = player.commissions.filter(j => !j.collected);
        const gotText = Object.entries(got).map(([g, n]) => `${n} ${Commissions._goodName(g).toLowerCase()}`).join(', ');
        return {
            success: Object.keys(got).length > 0, got, full,
            reason: full && !Object.keys(got).length ? PlayerInventory.fullMessage(player) : undefined,
            text: gotText ? `You collect ${gotText}.${full ? ' Your pack is full: the rest waits for you.' : ''}` : '',
        };
    },

    /** A job's goods into the player's packs, what fits (got: tally). -> true when the pack filled */
    _handOver(player, job, got) {
        let full = false;
        for (const [g, n] of Object.entries(job.out)) {
            if (n <= 0) continue;
            const added = PlayerInventory.addItems(player, { [g]: n });
            if (added && added.full) {
                // Take what fits, one at a time; the rest stays with the tradesman
                let taken = 0;
                for (let i = 0; i < n; i++) {
                    const a = PlayerInventory.addItems(player, { [g]: 1 });
                    if (a && a.full) break;
                    taken++;
                }
                job.out[g] = n - taken;
                if (taken) got[g] = _num(got[g]) + taken;
                Commissions._handGrades(player, job, g, taken);
                full = true;
            } else {
                got[g] = _num(got[g]) + n;
                job.out[g] = 0;
                Commissions._handGrades(player, job, g, n);
            }
        }
        if (Object.values(job.out).every(v => v <= 0)) job.collected = true;
        return full;
    },

    _find(player, jobId) {
        return Commissions.pending(player).find(j => j.id === jobId) || null;
    },

    _origin(world, job) {
        const t = world && typeof world.getTile === 'function' && job ? world.getTile(job.q, job.r) : null;
        return (t && t.settlement) || null;
    },

    _cancelCfg() {
        return { refundShare: 0.75, ...(_obj(Commissions.config().cancel) || {}) };
    },

    _sendCfg() {
        return { base: 3, perHex: 0.6, perUnitHex: 0.02, hexesPerDay: 6, minDays: 1, ...(_obj(Commissions.config().send) || {}) };
    },

    /**
     * What calling a job off now would come to: { progress, made, back,
     * refund, stock } - made: the finished share of the product; back: the
     * unworked share of your goods; refund: coin from the town's purse;
     * stock: an order's unbought stuff back to the town's market.
     */
    cancelQuote(player, world, job) {
        const day = _day(world);
        const start = Number.isFinite(job.startDay) ? job.startDay : null;
        const span = start != null ? Math.max(1, _num(job.readyDay) - start) : 1;
        // (an old job with no start day: taken as half done)
        const progress = start == null ? 0.5 : Math.max(0, Math.min(1, (day - start) / span));
        const made = {}, back = {}, stock = {};
        for (const [g, n] of Object.entries(job.out || {})) { const k = Math.floor(_num(n) * progress + 1e-9); if (k > 0) made[g] = k; }
        for (const [g, n] of Object.entries(_obj(job.inputs) || {})) { const k = Math.floor(_num(n) * (1 - progress) + 1e-9); if (k > 0) back[g] = k; }
        for (const [g, n] of Object.entries(_obj(job.materials) || {})) { const k = Math.floor(_num(n) * (1 - progress) + 1e-9); if (k > 0) stock[g] = k; }
        const C = Commissions._cancelCfg();
        const workFee = job.workFee != null ? _num(job.workFee) : (job.pay === 'cut' ? 0 : _num(job.fee));
        let refund = workFee * (1 - progress) * Math.max(0, Math.min(1, _num(C.refundShare, 0.75)));
        refund += _num(job.materialsCost) * (1 - progress);
        refund = Math.floor(refund);
        const s = Commissions._origin(world, job);
        // (the coin comes back out of the town's purse, as far as it holds — the rest is owed,
        // paid as the purse fills; a town gone has none to give, a town without a purse took none)
        let owed = 0;
        if (!s && world && typeof world.getTile === 'function') refund = 0;
        else if (s) {
            const have = s.economy && Number.isFinite(s.economy.gold) ? Math.max(0, Math.floor(s.economy.gold)) : 0;
            const due = refund;
            refund = Math.max(0, Math.min(due, have));
            owed = Math.max(0, due - refund);
        }
        return { progress, made, back, refund, owed, stock };
    },

    /** Call off a job not yet done (from anywhere). -> { success, text, refund } */
    cancel(player, world, jobId) {
        const job = Commissions._find(player, jobId);
        if (!job) return { success: false, reason: 'There is no such work.' };
        if (job.sent) return { success: false, reason: 'It is already on the road to you.' };
        if (job.cancelled != null) return { success: false, reason: 'You have already called it off: it waits to be collected.' };
        if (Commissions.isReady(job, world)) return { success: false, reason: 'It is done: collect it or have it sent.' };
        const q = Commissions.cancelQuote(player, world, job);
        const s = Commissions._origin(world, job);
        if (q.refund > 0) {
            const got = s ? Economy.drawTown(s, q.refund) : q.refund;
            player.gold = _num(player.gold) + got;
            Ledger.record(player, 'hiredWork', got);
        }
        if (q.owed > 0 && s) {
            if (!Array.isArray(player.commissionRefundsOwed)) player.commissionRefundsOwed = [];
            player.commissionRefundsOwed.push({ q: job.q, r: job.r, town: job.town, amount: q.owed });
        }
        if (s && s.market) for (const [g, n] of Object.entries(q.stock)) if (SettlementMarket.tracks(g)) SettlementMarket.add(s, g, n);
        // What waits: the finished part (its grades scaled down) and your unworked goods
        const out = { ...q.made };
        for (const [g, n] of Object.entries(q.back)) out[g] = _num(out[g]) + n;
        if (_obj(job.grades)) {
            for (const [g, e] of Object.entries(job.grades)) {
                if (!_obj(e)) continue;
                for (const id of Object.keys(e)) { e[id] = Math.min(Math.floor(_num(e[id]) * q.progress + 1e-9), _num(q.made[g])); if (!(e[id] > 0)) delete e[id]; }
            }
        }
        job.out = out;
        job.cancelled = _day(world);
        job.readyDay = _day(world);
        job.told = true;
        if (Object.values(out).every(v => !(v > 0))) job.collected = true;
        player.commissions = player.commissions.filter(j => !j.collected);
        const what = Object.entries(out).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${Commissions._goodName(g).toLowerCase()}`).join(', ');
        const who = String(job.who || 'the tradesman');
        return {
            success: true, refund: q.refund, owed: q.owed,
            text: `You call off the ${job.label} in ${job.town}.${q.refund > 0 ? ` ${Utils.formatGold(q.refund)} gold comes back to you; ${who} keeps the rest for the work done.` : ''}${q.owed > 0 ? ` The town's purse is short: ${Utils.formatGold(q.owed)} gold more is owed you, paid as it comes in.` : ''}${what ? ` Waiting for you there (or have it sent): ${what}.` : ''}`,
        };
    },

    /** Carriage for a finished job to where the player is now: { cost, days, dist, units } */
    /**
     * Coin paid to a town's workers goes into its purse. A town that keeps no
     * purse record pays the nearest town that does (its people trade there); with
     * none on the map the town is given a record (empty: no coin from nowhere)
     * and takes it. A town that barters takes none: the nearest purse does. → the town paid
     */
    _payTown(world, s, amount) {
        const a = Utils.cents(amount);
        if (!s || !(a > 0)) return null;
        if (s.economy && !s.inKind && Economy.payTown(s, a) > 0) return s;
        const near = Economy.payNearest(world, s.q, s.r, a);
        if (near) return near;
        if (s.inKind) return null;
        if (!s.economy) { Economy.initSettlement(s); s.economy.gold = 0; }
        Economy.payTown(s, a);
        return s;
    },

    sendQuote(player, world, job) {
        const C = Commissions._sendCfg();
        const dist = world && player && job ? Hex.wrappingDistance(job.q, job.r, player.q, player.r, world.width || 0) : 0;
        const units = Object.values(job.out || {}).reduce((a, n) => a + Math.max(0, _num(n)), 0);
        const cost = Math.max(1, Math.round(_num(C.base) + _num(C.perHex) * dist + _num(C.perUnitHex) * units * dist));
        const days = Math.max(_num(C.minDays, 1), Math.ceil(dist / Math.max(1, _num(C.hexesPerDay, 6))));
        return { cost, days, dist, units };
    },

    /** Have a finished job carried to you (from anywhere): paid to a carrier of its town. -> { success, text } */
    send(player, world, jobId) {
        const job = Commissions._find(player, jobId);
        if (!job) return { success: false, reason: 'There is no such work.' };
        if (job.sent) return { success: false, reason: `It is already on the road to you (day ${job.sent.arriveDay}).` };
        if (!Commissions.isReady(job, world)) return { success: false, reason: 'It is not done yet.' };
        if (player.q === job.q && player.r === job.r) return { success: false, reason: 'You are here: collect it yourself.' };
        const q = Commissions.sendQuote(player, world, job);
        if (_num(player.gold) < q.cost) return { success: false, reason: `The carrier asks ${Utils.formatGold(q.cost)} gold.` };
        player.gold = _num(player.gold) - q.cost;
        Ledger.record(player, 'hiredWork', -q.cost);
        // (a carter of that town: the hire is the town's)
        const s = Commissions._origin(world, job);
        // (a town gone, or one that keeps no purse: whoever carries it lives nearby)
        if (s) Commissions._payTown(world, s, q.cost);
        else Economy.payNearest(world, job.q, job.r, q.cost);
        job.sent = { day: _day(world), arriveDay: _day(world) + q.days, cost: q.cost };
        job.told = true;
        return { success: true, text: `A carrier of ${job.town} will bring your ${job.label} to you in about ${q.days} day${q.days === 1 ? '' : 's'} (${Utils.formatGold(q.cost)} gold).` };
    },

    /** The carrier finds you: into your packs, what fits; the rest waits in the town you are in. */
    _arrive(player, world, job, out) {
        const got = {};
        const full = Commissions._handOver(player, job, got);
        const gotText = Object.entries(got).map(([g, n]) => `${n} ${Commissions._goodName(g).toLowerCase()}`).join(', ');
        if (!job.collected) {
            const t = world && typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
            if (t && t.settlement) {
                job.q = t.settlement.q; job.r = t.settlement.r; job.town = t.settlement.name;
                job.sent = null;
            } else {
                job.sent.arriveDay = _day(world) + 1;
            }
        }
        const rest = job.collected ? '' : job.sent ? ' The carrier stays by you until you have room.' : ` The rest waits for you in ${job.town}.`;
        out.notices.push({ icon: '🛒', title: 'Goods Delivered', text: `${gotText ? `A carrier brings your ${job.label}: ${gotText}.` : `A carrier has your ${job.label}, but your pack is full.`}${full ? rest : ''}`, type: gotText ? 'success' : 'warning' });
    },

    /**
     * Refunds a short town still owes you for work called off: paid out of its purse
     * as it holds coin (at most half of it a day). A town gone owes nothing more.
     */
    /** The refunds short towns still owe you: { total, list: [{ town, amount }] }. */
    refundsOwed(player) {
        const list = (Array.isArray(player && player.commissionRefundsOwed) ? player.commissionRefundsOwed : []).filter(d => d && d.amount > 0);
        return { total: Utils.cents(list.reduce((a, d) => a + _num(d.amount), 0)), list };
    },

    _payOwedRefunds(player, world, out) {
        const list = player && player.commissionRefundsOwed;
        if (!Array.isArray(list) || !list.length || !world || typeof world.getTile !== 'function') return;
        const keep = [];
        for (const d of list) {
            const t = world.getTile(d.q, d.r);
            const s = t && t.settlement;
            if (!(d.amount > 0)) continue;
            if (!s) {
                out.notices.push({ icon: '🏚️', title: 'A Refund Lost', text: `${d.town} is no more: the ${Utils.formatGold(d.amount)} gold it owed you for the work called off will never be paid.`, type: 'warning' });
                continue;
            }
            const have = Economy.townPurse(s) || 0;
            const got = Economy.drawTown(s, Math.min(d.amount, Math.floor(have * 0.5)));
            if (got > 0) {
                player.gold = _num(player.gold) + got;
                Ledger.record(player, 'hiredWork', got);
                d.amount = Utils.cents(d.amount - got);
                d.paid = Utils.cents(_num(d.paid) + got);
                if (!(d.amount > 0)) out.notices.push({ icon: '💰', title: 'Refund Paid', text: `${d.town} has paid the last of what it owed you for the work called off (${Utils.formatGold(d.paid)} gold in all).`, type: 'success' });
                else {
                    // (a part paid: told once a week, not every day)
                    d.paidWeek = Utils.cents(_num(d.paidWeek) + got);
                    if (d.toldDay == null) d.toldDay = _day(world);
                    if (_day(world) - _num(d.toldDay) >= 7) {
                        out.notices.push({ icon: '💰', title: 'Refund in Part', text: `${d.town} paid ${Utils.formatGold(d.paidWeek)} gold this week of the refund it owes you; ${Utils.formatGold(d.amount)} gold is still owed.`, type: 'info' });
                        d.paidWeek = 0;
                        d.toldDay = _day(world);
                    }
                }
            }
            if (d.amount > 0) keep.push(d);
        }
        if (keep.length) player.commissionRefundsOwed = keep;
        else delete player.commissionRefundsOwed;
    },

    /** The day: jobs that are done are announced (once) → { notices } */
    processDay(player, world) {
        const out = { notices: [] };
        for (const j of Commissions.pending(player)) {
            if (j.sent && _day(world) >= _num(j.sent.arriveDay)) Commissions._arrive(player, world, j, out);
            // The town the work waits in is gone (razed, abandoned): what was done is saved, to be sent for
            else if (!j.sent && !j.orphan && world && typeof world.getTile === 'function' && !Commissions._origin(world, j)) {
                j.orphan = _day(world);
                if (!Commissions.isReady(j, world)) {
                    const cq = Commissions.cancelQuote(player, world, j);
                    const keep = { ...cq.made };
                    for (const [g, n] of Object.entries(cq.back)) keep[g] = _num(keep[g]) + n;
                    j.out = keep;
                    j.readyDay = _day(world);
                }
                j.told = true;
                if (Object.values(j.out).some(v => v > 0)) out.notices.push({ icon: '🏚️', title: 'Work Saved', text: `${j.town} is no more, but your ${j.label} was saved from it: have it sent to you from the tradesmen's panel.`, type: 'warning' });
                else j.collected = true;
            }
        }
        if (Array.isArray(player && player.commissions)) player.commissions = player.commissions.filter(j => !j.collected);
        Commissions._payOwedRefunds(player, world, out);
        for (const j of Commissions.pending(player)) {
            if (j.told || !Commissions.isReady(j, world)) continue;
            j.told = true;
            const what = Object.entries(j.out).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${Commissions._goodName(g).toLowerCase()}`).join(', ');
            out.notices.push({ icon: '🏭', title: 'Work Ready', text: `${j.who[0].toUpperCase() + j.who.slice(1)} in ${j.town} ${j.who.endsWith('s') ? 'have' : 'has'} finished: ${what} waiting for you.`, type: 'success' });
        }
        return out;
    },
};
