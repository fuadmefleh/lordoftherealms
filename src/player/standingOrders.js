// ============================================
// STANDING ORDERS — what the day's spare hours go on
// ============================================
// The player sets an order once; at each day's end (End Turn, and every day of
// a Wait / ⏩ Week, which run the real End Turn) the character carries it out
// with the points the day left, after self-care (player/autoUpkeep.js) has had
// its share. Once a day, through the game's own actions at their own costs —
// nothing here is free:
//
//   rest      nothing more
//   work      a day's labour in town (OddJobs.complete: the pay out of the
//             town's purse by its going wage, the training, the town's own
//             gain); the job your practised trade knows comes first
//   estates   collect what your properties and herds here have stored
//             (the Collect Goods action: into your packs, if they have room)
//   train     spar with the town's trainer (Combat Training's quick path):
//             the fee into the town's purse, a chance at combat, the army drills
//   gather    the quick forage in the wilds (Foraging.quickForage), or a quick
//             fishing trip where there is water (FoodSkills.rollFish / fishXp)
//   drill     your companies drilled: experience for green men (no veterans
//             past maxLevel — battle makes those), wear on their kits
//   devotion  prayer at a church or holy site, meditation elsewhere
//             (Devotion.devote: rest, karma, an omen now and then)
//   craft     make something with the materials in the packs (Crafting.craft:
//             the chosen recipe, else the one that adds most worth; the forge's
//             work only in a town, the bench and the cook-fire anywhere)
//   study     read on in a book (Books.read: a town's shelves, your own house,
//             your seat's library), or a lesson in your letters when you
//             can't read yet (Literacy.takeLesson: the fee to the teacher)
//   court     hold court at a seat of yours: petitions answered by a policy
//             (Petitions.rule) and townsfolk cases judged (Trials.rule) — no
//             blood shed by an order; a case where a right is demanded waits
//   farm      tend your fields here (Crops: the ripe harvested, the dry
//             watered where water is to hand) and take your beasts' eggs,
//             milk and wool (Livestock.collectAt)
//   traps     check your fish traps, nets and trap lines here (FishTraps.haul,
//             RiverNets.haul, SeasonalWork.tendTrapLine): emptied, re-baited,
//             mended where the packs have what it takes
//
// Each costs its action's AP and energy (Endurance.labour) and need effects.
// An order that can't run where the player stands (no town, no water, no
// soldiers, too tired, the outlaw turned away, a parents' rule…) says why and
// the character rests. Tunables: data/standingOrders.json.
//
// State: player.standingOrder = { id, recipe?, policy?, last: { day, id, ran, icon, text, why,
// ap, gold } } (saved, systems/saveLoad.js; recipe: the craft order's chosen recipe id;
// policy: the court order's chosen policy, else data court.policy). Domain rules: player / world are
// parameters; randomness through Utils (and the seeded streams of the systems
// it calls).

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { Seasons } from '../world/seasons.js';
import { Woodlands } from '../world/woodlands.js';
import { PlayerInventory } from '../core/inventory.js';
import { Economy } from '../world/economy.js';
import { Gossip } from '../systems/gossip.js';
import { Devotion } from '../systems/devotion.js';
import { FoodSkills } from '../systems/foodSkills.js';
import { PracticeSkills } from '../systems/practiceSkills.js';
import { Livestock } from '../systems/livestock.js';
import { Arms } from '../systems/arms.js';
import { OddJobs } from './oddJobs.js';
import { Foraging, Hunting } from './foraging.js';
import { NatureLore } from './natureLore.js';
import { Gathering } from './gathering.js';
import { HuntingBow } from './huntingBow.js';
import { Endurance } from './endurance.js';
import { SeasonalWork } from './seasonalWork.js';
import { Parentage } from './parentage.js';
import { PlayerEconomy } from './playerEconomy.js';
import { AutoUpkeep } from './autoUpkeep.js';
import { EveningCompany } from './eveningCompany.js';
import { Crafting } from './crafting.js';
import { Trials } from './trials.js';
import { Books } from '../systems/books.js';
import { Literacy } from '../systems/literacy.js';
import { Petitions } from '../systems/petitions.js';
import { Crops } from '../systems/crops.js';
import { FishTraps } from '../systems/fishTraps.js';
import { RiverNets } from '../systems/riverNets.js';
import { Library } from '../systems/library.js';
import { HandBuilding } from '../world/handBuilding.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

const ORDER_IDS = ['rest', 'work', 'estates', 'farm', 'traps', 'train', 'gather', 'fell', 'hunt', 'craft', 'drill', 'study', 'court', 'devotion'];
/** Orders that sit, not labour: they run however worn the body is. */
const RESTFUL = ['devotion', 'estates', 'study', 'court'];
/** The builder of each order's day. */
const BUILDERS = { work: '_work', estates: '_estates', farm: '_farm', traps: '_traps', train: '_train', gather: '_gather', fell: '_fell', hunt: '_hunt', craft: '_craft', drill: '_drill', study: '_study', court: '_court', devotion: '_devotion' };
/** Wooded ground a tree can be felled on (the Clear Trees action's). */
const FOREST = ['woodland', 'boreal_forest', 'seasonal_forest', 'temperate_rainforest', 'tropical_rainforest', 'forest', 'dense_forest'];
/** Ground with game to hunt (the Hunt action's). */
const HUNT_GROUND = ['forest', 'dense_forest', 'woodland', 'boreal_forest', 'seasonal_forest', 'temperate_rainforest', 'tropical_rainforest', 'plains', 'grassland', 'steppe', 'savanna', 'hills', 'highlands', 'coast', 'beach'];
const WATER = ['ocean', 'deep_ocean', 'coast', 'lake', 'sea'];
const DEEP = ['ocean', 'deep_ocean', 'sea'];

const DEFAULTS = {
    enabled: true,
    minEnergy: 15,
    minHealthShare: 0.3,
    orders: {
        rest: { name: 'Rest only', icon: '🛌' },
        work: { name: 'Work in town', icon: '🔨' },
        estates: { name: 'Tend your holdings', icon: '📦' },
        train: { name: 'Train at arms', icon: '⚔️' },
        gather: { name: 'Forage or fish', icon: '🌿' },
        fell: { name: 'Fell timber', icon: '⚒️' },
        hunt: { name: 'Hunt', icon: '🏹' },
        drill: { name: 'Drill your soldiers', icon: '🎖️' },
        devotion: { name: 'Pray and study', icon: '🧘' },
        craft: { name: 'Craft', icon: '🔨', desc: 'Make something from the materials in your packs: the recipe you choose, or whatever adds most worth. The forge and workshops in a town; the bench and the cook-fire anywhere.' },
        study: { name: 'Read and study', icon: '📖', desc: 'Read on in a book (a town\'s shelves, your own house, your library), or a lesson in your letters while you cannot read.' },
        court: { name: 'Hold court', icon: '⚖️', desc: 'At a seat of yours: petitions answered and townsfolk cases judged by your court\'s policy. An order sheds no blood; a right demanded waits for you.' },
        farm: { name: 'Tend fields and beasts', icon: '🌾', desc: 'Your fields here: the ripe brought in, the dry watered where water is to hand; your beasts\' eggs, milk and wool taken.' },
        traps: { name: 'Check traps and nets', icon: '🕸️', desc: 'Your fish traps, nets and trap lines here emptied, baited and mended (what it takes from your packs).' },
    },
    work: { ap: 4, energy: 8, needs: { social: 5 }, score: 40, professionWeight: 3 },
    gather: {
        forage: { ap: 3, energy: 8, needs: { hygiene: -5, fun: 5 } },
        fish: { ap: 3, energy: 5, needs: { fun: 12, comfort: 5 }, secondChance: 0.4, luckChance: 0.08 },
        fishFirstBelow: 3,
    },
    train: { ap: 4, energy: 15, needs: { hygiene: -10, fun: 8 }, fee: { capital: 75, other: 50 }, skillChance: 0.15, armyXp: 8, keepGold: 20 },
    drill: { ap: 4, energy: 10, needs: { hygiene: -6 }, xp: 3, maxLevel: 2, levelAt: 100, kitWear: 0.5 },
    estates: { ap: 1 },
    fell: { ap: 4, needs: { hygiene: -5 }, maxSwings: 40 },
    hunt: { ap: 4, energy: 12, needs: { hygiene: -8, fun: 10 } },
    devotion: { ap: 3, needs: { comfort: 15, energy: 8, fun: 3 }, quality: 0.5 },
    craft: { ap: 4, energy: 8, needs: { fun: 4 }, pieces: 2, forgeScore: 50, wildStations: ['cook', 'craft'], minGain: 1 },
    study: { ap: 3, needs: { fun: 6, social: -2 }, sittings: 2 },
    court: {
        ap: 2, needs: { social: 6 }, policy: 'justice', petitions: 3, cases: 3, keepGold: 50, verdicts: ['acquit', 'fine', 'stocks', 'jail', 'exile'], acquitBelowProof: 1,
        policies: {
            justice: { name: 'Justice', icon: '⚖️', desc: 'Sentences as harsh as the crime; petitions answered for a just name.' },
            mercy: { name: 'Mercy', icon: '🕊️', desc: 'A step lighter than the crime; petitions answered for a merciful name.' },
            severity: { name: 'Severity', icon: '⛓️', desc: 'The harshest sentence allowed, thin proof or not; petitions answered for a stern name.' },
            piety: { name: 'Piety', icon: '🙏', desc: 'Petitions answered as the faith would have them; sentences as the crime.' },
            generosity: { name: 'Generosity', icon: '🎁', desc: 'Petitions answered open-handed; sentences as the crime.' },
            thrift: { name: 'Thrift', icon: '💰', desc: 'Petitions answered for the coin they make or save; sentences as the crime.' },
        },
    },
    farm: { ap: 3, energy: 8, needs: { hygiene: -6 }, herds: true },
    traps: { ap: 2, energy: 4, needs: { hygiene: -3 }, hour: 18, bait: true, mend: true },
};

function _tileOf(player, world) {
    return world && typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
}

function _needs(player, needs) {
    if (typeof player.modifyNeed !== 'function') return;
    for (const [need, amt] of Object.entries(_obj(needs))) player.modifyNeed(need, _num(amt));
}

function _labour(player, energy) {
    if (energy > 0 && player.needs) Endurance.labour(player, energy);
}

const _goodName = (id) => String(id || '').replace(/_/g, ' ');

export const StandingOrders = {
    ORDERS: ORDER_IDS,

    config() {
        const d = _obj(DataLoader._gamedata && DataLoader._gamedata.standingOrders);
        const merge = (k) => ({ ...DEFAULTS[k], ..._obj(d[k]) });
        const orders = {};
        for (const id of ORDER_IDS) orders[id] = { ...DEFAULTS.orders[id], ..._obj(_obj(d.orders)[id]) };
        const gather = merge('gather');
        gather.forage = { ...DEFAULTS.gather.forage, ..._obj(_obj(d.gather).forage) };
        gather.fish = { ...DEFAULTS.gather.fish, ..._obj(_obj(d.gather).fish) };
        return {
            enabled: d.enabled !== false,
            minEnergy: _num(d.minEnergy, DEFAULTS.minEnergy),
            minHealthShare: _num(d.minHealthShare, DEFAULTS.minHealthShare),
            orders,
            work: merge('work'), gather, train: merge('train'), fell: merge('fell'), hunt: merge('hunt'), drill: merge('drill'), estates: merge('estates'), devotion: merge('devotion'),
            craft: merge('craft'), study: merge('study'), court: merge('court'), farm: merge('farm'), traps: merge('traps'),
        };
    },

    /** The order's display: { id, name, icon, desc }. */
    def(id) {
        const o = StandingOrders.config().orders[id] || StandingOrders.config().orders.rest;
        return { id: ORDER_IDS.includes(id) ? id : 'rest', name: o.name, icon: o.icon, desc: o.desc || '' };
    },

    /** Every order, in menu order. */
    list() {
        return ORDER_IDS.map(id => StandingOrders.def(id));
    },

    /** The player's order id ('rest' unless one is set). */
    get(player) {
        const s = player && player.standingOrder;
        return s && ORDER_IDS.includes(s.id) ? s.id : 'rest';
    },

    /** Set the order. → { ok, id } (an unknown id is refused). */
    set(player, id) {
        if (!player || !ORDER_IDS.includes(id)) return { ok: false, id: StandingOrders.get(player) };
        const s = _obj(player.standingOrder);
        player.standingOrder = { ...s, id };
        return { ok: true, id };
    },

    /** Why nothing can be done tonight whatever the order, or null. */
    blocked(player, world) {
        if (!player) return 'no one';
        if (player.jailState) return 'You are in a cell.';
        if (player.indenturedServitude) return 'Your days are your master\'s.';
        if (player.interregnum || player._isDead) return 'You are gone from the world.';
        if (!(_num(player.health, 1) > 0)) return 'You are dying.';
        if (player.sieges && player.sieges.active) return 'You are at a siege.';
        if (player.delves && player.delves.active) return 'You are below ground.';
        if (player.dive) return 'You are under water.';
        if (player.boardedShip) return 'You are aboard ship.';
        if (player.isMoving || player.queuedPath) {
            const c = typeof player.crossingStatus === 'function' ? player.crossingStatus(world) : null;
            return c && c.longHex ? `You are crossing ${c.name}.` : 'You are on the road.';
        }
        return null;
    },

    /** Too worn to work: low energy or health (work orders only). → reason or null */
    _worn(player, cfg) {
        const share = _num(player.health, 100) / Math.max(1, _num(player.maxHealth, 100));
        if (share < cfg.minHealthShare) return 'You are too hurt to work; you rest instead.';
        if (player.needs && _num(player.needs.energy, 100) < cfg.minEnergy) return 'You are too worn out; you rest instead.';
        return null;
    },

    /** A parents' rule against it (a standing order never defies them). → reason or null */
    _parents(player, world, type) {
        let c = null;
        try { c = Parentage.check(player, world, type); } catch { c = null; }
        if (!c) return null;
        return c.refused ? c.text : 'Your parents forbid it, and an order is not worth their anger.';
    },

    /** The settlement here that will serve the player, or a reason. */
    _town(player, world, tile, refusable) {
        if (!tile || !tile.settlement) return { why: 'There is no town here.' };
        if (refusable) {
            try {
                const v = Gossip.refusesService(player, player.q, player.r, world);
                if (v && v.refused) return { why: v.reason || 'The town turns you away.' };
            } catch { /* no gossip state: served */ }
        }
        return { town: tile.settlement };
    },

    // ── The orders, each → { ap, label, run() → step } or { why } ──

    /** The day's job for this player in this town: their trade's first, then what suits them. */
    pickJob(player, world, settlement, cfg = StandingOrders.config()) {
        const tier = settlement.type === 'capital' ? 'capital' : (settlement.type === 'town' || settlement.type === 'city' ? 'town' : 'village');
        const oj = _obj(DataLoader.earlyJobs && DataLoader.earlyJobs.oddJobs);
        const lists = _obj(oj.settlement_jobs);
        const base = Array.isArray(lists[tier]) ? lists[tier] : (Array.isArray(lists.village) ? lists.village : []);
        const jobs = [...SeasonalWork.jobsFor(tier, _num(world && world.day, 1), oj), ...base];
        if (!jobs.length) return null;
        const pw = _num(cfg.work.professionWeight, 3);
        let best = null, bestScore = -Infinity;
        jobs.forEach((job, i) => {
            let trade = 0;
            for (const id of Object.keys(_obj(job.practice))) {
                try { trade = Math.max(trade, _num(PracticeSkills.level(player, id))); } catch { /* unknown skill */ }
            }
            const pay = (_num(job.pay && job.pay.min) + _num(job.pay && job.pay.max)) / 2;
            const fit = OddJobs.statValue(player, job.stat) * 1.5 * OddJobs.wageFactor(settlement, job.sector);
            // (a seasonal job when it's in season, as the board lists it first; ties by the board's order)
            const score = trade * pw * 10 + pay * OddJobs.wageFactor(settlement, job.sector) + fit + (job.seasonal ? 5 : 0) - i * 0.001;
            if (score > bestScore) { bestScore = score; best = job; }
        });
        return best;
    },

    _work(player, world, tile, cfg) {
        const W = cfg.work;
        const t = StandingOrders._town(player, world, tile, true);
        if (t.why) return { why: t.why };
        const p = StandingOrders._parents(player, world, 'odd_jobs');
        if (p) return { why: p };
        const job = StandingOrders.pickJob(player, world, t.town, cfg);
        if (!job) return { why: 'No one is hiring here.' };
        return {
            ap: _num(W.ap, 4), label: `${job.icon || '🔨'} ${job.name}`,
            run: () => {
                _labour(player, _num(W.energy, 8));
                _needs(player, W.needs);
                const res = OddJobs.complete(player, world, t.town, job, _num(W.score, 40));
                const town = t.town.name || 'town';
                const learnt = res.gains.filter(g => g.kind !== 'practice' || g.event).map(g => g.kind === 'practice' ? g.event.text : `${g.id} +${g.by}`);
                let text = `worked as ${/^[aeiou]/i.test(job.name) ? 'an' : 'a'} ${job.name.toLowerCase()} in ${town} for ${Utils.formatGold(res.pay)} gold`;
                if (res.factors && res.factors.short) text += ` (the town could not pay the rest)`;
                if (res.contribution) text += `; the work brought ${res.contribution.qty} ${_goodName(res.contribution.good)} to its market`;
                if (learnt.length) text += ` (${learnt.join(', ')})`;
                return { icon: job.icon || '🔨', text, gold: res.pay };
            },
        };
    },

    _gather(player, world, tile, cfg) {
        const G = cfg.gather;
        if (!tile || !tile.terrain || !tile.terrain.passable) return { why: 'There is nothing to gather here.' };
        const forageData = DataLoader.earlyJobs && DataLoader.earlyJobs.foraging;
        const canForage = !tile.settlement && !!Foraging.lootTableFor(tile, forageData);
        const fish = StandingOrders._fishSpot(world, tile);
        const forageWhy = StandingOrders._parents(player, world, 'forage');
        const fishWhy = StandingOrders._parents(player, world, 'fish');
        const food = typeof player.getFoodCount === 'function' ? player.getFoodCount() : 99;
        const fishFirst = fish && !fishWhy && food < _num(G.fishFirstBelow, 3);
        if (canForage && !forageWhy && !fishFirst) {
            return {
                ap: _num(G.forage.ap, 3), label: '🌿 Forage',
                run: () => {
                    _labour(player, _num(G.forage.energy, 8));
                    _needs(player, G.forage.needs);
                    // (the land's say, as the by-hand quick forage has it: the season, the stock, look-alikes, the journal)
                    const res = Foraging.quickForage(player, tile, forageData, world ? { world } : null);
                    if (!res.success) return { icon: '🌿', text: 'searched the land and found nothing' };
                    const eco = StandingOrders._ecoText(res.eco);
                    if (res.empty) return { icon: '🌿', text: `searched the land and found nothing: the ground is bare of forage${eco}` };
                    if (res.mistaken) return { icon: '🌿', text: `gathered a bundle that was not what it seemed${eco}` };
                    const name = `${res.qty} ${String(res.entry.name || _goodName(res.entry.item)).toLowerCase()}`;
                    let text = res.added ? `foraged ${name}` : `foraged ${name} but had no room to carry it`;
                    if (res.rankUp) text += ` (${res.rankUp.name})`;
                    return { icon: res.entry.icon || '🌿', text: text + eco };
                },
            };
        }
        if (fish && !fishWhy) {
            return {
                ap: _num(G.fish.ap, 3), label: '🎣 Fish',
                run: () => {
                    _labour(player, _num(G.fish.energy, 5));
                    _needs(player, G.fish.needs);
                    return StandingOrders._fishTrip(player, fish, G.fish, world, tile);
                },
            };
        }
        if (forageWhy || fishWhy) return { why: forageWhy || fishWhy };
        return { why: tile.settlement ? 'There is no water to fish here, and nothing grows to forage in town.' : 'Nothing grows here worth gathering, and there is no water to fish.' };
    },

    /** What a forage's land notes add: a mistaken bundle, a new line in the nature journal. */
    _ecoText(eco) {
        if (!eco) return '';
        const bits = [...(eco.notes || []), ...(eco.learned || [])].filter(Boolean);
        return bits.length ? ` (${bits.join(' ')})` : '';
    },

    /** Water to fish from this tile, as Go Fishing finds it → { depth } or null. */
    _fishSpot(world, tile) {
        if (!tile || !tile.terrain || !tile.terrain.passable) return null;
        const near = Hex.neighbors(tile.q, tile.r).map(n => world.getTile(n.q, n.r)).filter(t => t && t.terrain);
        const isCoast = ['coast', 'beach'].includes(tile.terrain.id);
        if (!isCoast && !near.some(t => WATER.includes(t.terrain.id))) return null;
        const deepSea = near.some(t => DEEP.includes(t.terrain.id));
        const seaShore = isCoast || near.some(t => t.terrain.id === 'coast');
        return { isCoast, deepSea, seaShore };
    },

    /** The quick fishing trip (Go Fishing's quick path): 1–2 catches into the packs, XP. */
    _fishTrip(player, spot, F, world = null, tile = null) {
        const deep = FoodSkills.canFishDeep(player, spot.deepSea, spot.seaShore);
        const depth = deep ? 'deep' : (spot.isCoast ? 'mid' : 'shallow');
        const angler = FoodSkills.fishing(player);
        const luck = _num(player.luck, 5);
        const tries = 1 + (Utils.random() < _num(F.secondChance, 0.4) + angler.bites ? 1 : 0);
        const landed = [];
        const names = [];
        const learnt = [];
        for (let i = 0; i < tries; i++) {
            const roll = () => FoodSkills.rollFish(player, depth, () => Utils.random(), luck);
            // the water's say (world/ecology.js): its stock, the season, the water's kind; fished-out water gives nothing
            const fish = world && tile ? NatureLore.fishCast(world, tile, player, roll, { gear: 'rod' }) : roll();
            if (!fish || !fish.name || !(fish.value > 0)) continue;
            if (!PlayerInventory.addItem(player, fish.name, 1).success) continue;
            landed.push(fish);
            if (fish.learned) learnt.push(fish.learned);
            names.push(String(fish.label || _goodName(fish.name)).toLowerCase() + (fish.bigger ? ' (a big one)' : ''));
        }
        let text = names.length ? `fished and landed ${names.join(' and ')}` : 'fished, but nothing was biting';
        if (!names.length && world && tile && NatureLore.fishDensity(world, tile) < 0.3) text = 'fished, but the water is fished out and nothing bit';
        if (learnt.length) text += ` (${learnt.join(' ')})`;
        if (Utils.random() < _num(F.luckChance, 0.08)) {
            player.luck = luck + 1;
            text += '; luck smiled on you (+1 luck)';
        }
        const up = FoodSkills.fishXp(player, { casts: tries, catches: landed, quick: true });
        if (up && up.name) text += ` (${up.name})`;
        return { icon: '🎣', text };
    },

    /**
     * A tree of these woods, as the inner map's scatter would put one down
     * (data/townProps.json: a wild tree with a fell block), drawn by its weight
     * → a def like world/townProps.js builds: { id, name, objectType, resource, resistance, gives }
     */
    pickTree() {
        const props = ((DataLoader._gamedata && DataLoader._gamedata.townProps) || {}).props || [];
        const trees = props.filter(p => p && (p.tags || []).includes('tree') && !(p.tags || []).includes('palm') && p.wild && p.fell);
        if (!trees.length) return { id: 'tree', name: 'Tree', objectType: 'tree', resource: { type: 'wood', amount: 40 }, resistance: 25, gives: [] };
        const total = trees.reduce((t, p) => t + Math.max(0, _num(p.wild.weight, 0.1)), 0);
        let roll = Utils.random() * total;
        let pick = trees[trees.length - 1];
        for (const p of trees) {
            roll -= Math.max(0, _num(p.wild.weight, 0.1));
            if (roll < 0) { pick = p; break; }
        }
        const w = pick.wild, f = pick.fell;
        const amount = w.amount != null ? w.amount : w.wood != null ? w.wood : f.wood != null ? f.wood : 40;
        return { id: pick.id, name: pick.name || 'Tree', objectType: 'tree', resource: { type: w.give || 'wood', amount }, resistance: _num(f.hardness, 0), gives: Array.isArray(f.gives) ? f.gives : [], stump: f.stump || null };
    },

    /** Swings to bring a tree down: the inner map's blow (strength, luck, the tree's hardness) × Gathering.damageMult (skill, axe, a logging camp here). */
    swingsFor(player, def, tile) {
        // (the inner map's blow, world/woodlands.js — the same function its swings use)
        const blow = Woodlands.blowDamage(player, def) * Gathering.damageMult(player, def, tile);
        return Math.max(1, Math.ceil(100 / Math.max(1, blow)));
    },

    _fell(player, world, tile, cfg) {
        const F = cfg.fell;
        if (!tile || !tile.terrain || tile.settlement || !FOREST.includes(tile.terrain.id) || !Woodlands.stock(tile.terrain.id)) return { why: 'There are no woods to fell here.' };
        // (the hex's trees: every felling on it — by hand, the town's woodcutters, this order — holds one back until it grows again)
        const standing = Woodlands.standing(world, tile.q, tile.r, tile.terrain.id);
        if (standing <= 0) return { why: 'The woods here are cut over; they will grow back in time.' };
        if (Gathering.tooSpent(player)) return { why: 'You are too spent to fell a tree. Eat and sleep first.' };
        const p = StandingOrders._parents(player, world, 'clear_trees');
        if (p) return { why: p };
        const camp = Gathering.campBoost(player, { objectType: 'tree' }, tile);
        return {
            ap: _num(F.ap, 4), label: `⚒️ Fell a tree (${standing} standing)${camp ? ` (your ${camp.name})` : ''}`,
            run: () => {
                const def = StandingOrders.pickTree();
                const swings = Math.min(_num(F.maxSwings, 40), StandingOrders.swingsFor(player, def, tile));
                // every blow tires and teaches as it does on the map (Gathering.swing)
                const ups = [];
                for (let i = 0; i < swings; i++) {
                    const sw = Gathering.swing(player, def);
                    if (sw && sw.levelUp) ups.push(sw.levelUp);
                }
                _needs(player, F.needs);
                const season = world && Number.isFinite(world.day) ? Seasons.seasonOf(world.day) : null;
                const got = Gathering.felled(player, def, def.resource, tile.terrain.id, season, tile);
                // the tree is gone from the hex until it grows back (world.felled, as the inner map keeps its own)
                Woodlands.fell(world, tile.q, tile.r, def.id, def.stump, _num(world && world.day));
                ups.push(...got.levelUps);
                const res = def.resource.type;
                const kept = PlayerInventory.addItem(player, res, got.amount).success;
                const more = [];
                for (const g of got.gives || []) {
                    if (PlayerInventory.addItem(player, g.item, g.qty).success) more.push(`${g.qty} ${_goodName(g.item)}`);
                }
                const a = /^[aeiou]/i.test(def.name) ? 'an' : 'a';
                let text = kept
                    ? `felled ${a} ${String(def.name).toLowerCase()} in ${swings} swings for ${got.amount} ${_goodName(res)}`
                    : `felled ${a} ${String(def.name).toLowerCase()}, but had no room for the ${_goodName(res)}`;
                if (kept && got.campExtra) text += ` (${got.campExtra} more from your ${got.camp.name})`;
                if (more.length) text += `, and ${more.join(', ')}`;
                const named = ups.map(u => u && u.name).filter(Boolean);
                if (named.length) text += ` (${named.join(', ')})`;
                return { icon: '⚒️', text };
            },
        };
    },

    _hunt(player, world, tile, cfg) {
        const H = cfg.hunt;
        if (!tile || !tile.terrain || tile.settlement || !HUNT_GROUND.includes(tile.terrain.id)) return { why: 'There is no game to hunt here.' };
        const forageData = DataLoader.earlyJobs && DataLoader.earlyJobs.foraging;
        const huntData = DataLoader.earlyJobs && DataLoader.earlyJobs.hunting;
        const category = ((forageData && forageData.terrain_mapping) || {})[tile.terrain.id];
        const table = category && huntData && huntData.loot_table && huntData.loot_table[category];
        if (!Array.isArray(table) || !table.length) return { why: 'There is no game to hunt here.' };
        const gear = HuntingBow.gear(player);
        if (!gear.ok) return { why: gear.reason };
        const p = StandingOrders._parents(player, world, 'hunt');
        if (p) return { why: p };
        return {
            ap: _num(H.ap, 4), label: `🏹 Hunt (${HuntingBow.arrows(player)} to loose)`,
            run: () => {
                _labour(player, _num(H.energy, 12));
                _needs(player, H.needs);
                // The quick hunt (ui/actionMenu/jobs.js _huntQuick): a few shots at one quarry. The land has its say:
                // hunted-out ground (or winter) may hold nothing, and each kill comes off its stock of game
                if (world && NatureLore.huntFindsNothing(world, tile)) {
                    Hunting.finishTrip(player, []);
                    return { icon: '🏹', text: 'went out to hunt, but the country has been hunted bare and nothing stirred' };
                }
                const huntTable = world ? NatureLore.huntTable(world, tile, table) : table;
                const prey = Hunting.pickPrey(huntTable, player) || huntTable[0];
                const shots = HuntingBow.quickShots(player, prey);
                if (!shots.ok) return { icon: '🏹', text: 'went out to hunt, but had nothing to shoot with', fail: true };
                const name = String(prey.name || 'quarry').toLowerCase();
                let text;
                if (shots.fumble) player.health = Math.max(1, _num(player.health, 1) - _num(shots.fumble.damage));
                if (!shots.killed) {
                    // (a day in the field is still experience)
                    Hunting.finishTrip(player, []);
                    text = shots.wounded ? `hunted and wounded a ${name}, but it got away` : `hunted a ${name}, but it got away`;
                } else {
                    const res = Hunting.quickHunt(player, huntTable, prey);
                    if (world) NatureLore.killTaken(world, tile, player, null);
                    const got = `${res.qty} ${String(res.entry.name || _goodName(res.entry.item)).toLowerCase()}`;
                    text = res.added ? `hunted and took ${got}` : `hunted and took ${got}, but had no room to carry it`;
                    if (res.rankUp) text += ` (${res.rankUp.name})`;
                }
                text += ` (${shots.shots} ${shots.shots === 1 ? 'shot' : 'shots'} loosed${shots.recovered ? `, ${shots.recovered} recovered` : ''})`;
                if (shots.fumble) text += `; the string lashed your arm (-${shots.fumble.damage} health)`;
                if (shots.broke) text += '; your bow broke';
                return { icon: '🏹', text };
            },
        };
    },

    /** The trainer's fee in this town. */
    trainFee(settlement, cfg = StandingOrders.config()) {
        const F = _obj(cfg.train.fee);
        return settlement && settlement.type === 'capital' ? _num(F.capital, 75) : _num(F.other, 50);
    },

    /**
     * Pay the town's trainer (Combat Training, by hand or by order): the fee
     * out of the purse and into the town's. → { ok, fee } (ok false: can't pay).
     */
    payTrainer(player, settlement, cfg = StandingOrders.config()) {
        const fee = StandingOrders.trainFee(settlement, cfg);
        if (!player || _num(player.gold) < fee) return { ok: false, fee };
        player.gold = _num(player.gold) - fee;
        Economy.payTown(settlement, fee);
        if (player.financeToday) {
            player.financeToday.expenses = player.financeToday.expenses || {};
            player.financeToday.expenses.training = _num(player.financeToday.expenses.training) + fee;
        }
        return { ok: true, fee };
    },

    _train(player, world, tile, cfg) {
        const T = cfg.train;
        const t = StandingOrders._town(player, world, tile, true);
        if (t.why) return { why: t.why };
        const p = StandingOrders._parents(player, world, 'train_combat');
        if (p) return { why: p };
        const fee = StandingOrders.trainFee(t.town, cfg);
        if (_num(player.gold) - fee < _num(T.keepGold, 20)) return { why: `The trainer wants ${Utils.formatGold(fee)} gold, and your purse can't spare it.` };
        return {
            ap: _num(T.ap, 4), label: `⚔️ Spar (${Utils.formatGold(fee)}g)`,
            run: () => {
                // (the fee to the town's trainer: into its purse)
                StandingOrders.payTrainer(player, t.town, cfg);
                _labour(player, _num(T.energy, 15));
                _needs(player, T.needs);
                let text = `sparred with the trainer in ${t.town.name || 'town'} (${Utils.formatGold(fee)}g)`;
                if (Utils.random() < _num(T.skillChance, 0.15)) {
                    player.skills = player.skills || {};
                    player.skills.combat = Math.min(10, _num(player.skills.combat, 1) + 1);
                    text += '; your combat improved';
                }
                const army = Array.isArray(player.army) ? player.army : [];
                if (army.length && _num(T.armyXp) > 0) {
                    for (const unit of army) unit.experience = _num(unit.experience) + _num(T.armyXp);
                    text += `; your soldiers drilled alongside (+${_num(T.armyXp)} xp)`;
                }
                return { icon: '⚔️', text, gold: -fee };
            },
        };
    },

    _drill(player, world, tile, cfg) {
        const D = cfg.drill;
        const army = (Array.isArray(player.army) ? player.army : []).filter(u => u && _num(u.count, 1) > 0);
        if (!army.length) return { why: 'You have no soldiers to drill.' };
        if (!army.some(u => _num(u.level, 1) < _num(D.maxLevel, 2))) return { why: 'Your soldiers are seasoned past anything drill can teach them; battle makes veterans.' };
        const p = StandingOrders._parents(player, world, 'drill');
        if (p) return { why: p };
        return {
            ap: _num(D.ap, 4), label: `🎖️ Drill ${army.length} ${army.length === 1 ? 'company' : 'companies'}`,
            run: () => {
                _labour(player, _num(D.energy, 10));
                _needs(player, D.needs);
                const maxLevel = _num(D.maxLevel, 2);
                const at = _num(D.levelAt, 100);
                let green = 0, rose = 0;
                for (const unit of army) {
                    if (_num(unit.level, 1) >= maxLevel) continue;
                    green++;
                    unit.experience = _num(unit.experience) + _num(D.xp, 3);
                    if (unit.experience >= at) {
                        unit.level = _num(unit.level, 1) + 1;
                        unit.experience = 0;
                        if (Number.isFinite(unit.strength)) unit.strength = Math.floor(unit.strength * 1.2);
                        rose++;
                    }
                }
                // (the drill knocks the kit about: mending it at a smith costs coin, systems/arms.js)
                try { Arms.wearKits(player, _num(D.kitWear, 0.5)); } catch { /* no arms data */ }
                let text = `drilled your soldiers (+${_num(D.xp, 3)} xp to ${green} green ${green === 1 ? 'company' : 'companies'})`;
                if (rose) text += `; ${rose} ${rose === 1 ? 'company is' : 'companies are'} no longer green`;
                return { icon: '🎖️', text };
            },
        };
    },

    /** What is stored here for the taking: { props, herds }. */
    _stored(player, tile) {
        const props = tile ? PlayerEconomy.getPropertiesAt(tile).filter(p => p.produces && p.produces !== 'gold' && p.storage > 0) : [];
        let herds = [];
        try { herds = Object.keys(Livestock.storeAt(player, tile.q, tile.r)); } catch { herds = []; }
        return { props, herds };
    },

    /**
     * Collect stored goods from every property and herd on this tile into the
     * packs (the Collect Goods action). → { parts: ['3 Grain', …], full }
     */
    collectHere(player, world, tile) {
        if (!player.inventory) player.inventory = {};
        const parts = [];
        let full = false;
        // (goods come out of the stores by hand: only when the player stands there)
        if (!PlayerEconomy.atProperty(player, tile)) return { parts, full, away: PlayerEconomy.notHereReason(player, tile) };
        const take = (good, have) => {
            // As much as the packs take (by slot and by weight); the rest waits in store
            const r = PlayerInventory.addItem(player, good, have, { partial: true });
            const got = r.success ? r.added : 0;
            if (got < have) full = true;
            if (got > 0) {
                const goodDef = PlayerEconomy.GOODS[good.toUpperCase()];
                parts.push(`${got} ${goodDef ? goodDef.name : good}`);
            }
            return got;
        };
        for (const prop of PlayerEconomy.getPropertiesAt(tile)) {
            // Taverns pay out directly; their storage only tallies earnings
            if (prop.produces && prop.produces !== 'gold' && prop.storage > 0) prop.storage -= take(prop.produces, prop.storage);
            // ...and what it keeps by good: a former product, old inputs, a caravan's load come home
            for (const [good, n] of Object.entries(prop.held || {})) {
                if (n > 0) prop.held[good] = n - take(good, n);
                if (!(prop.held[good] > 0)) delete prop.held[good];
            }
            if (prop.held && !Object.keys(prop.held).length) delete prop.held;
        }
        // ...and the eggs, milk, wool and feathers of your beasts kept here (systems/livestock.js)
        const herd = Livestock.collectAt(world, player, tile.q, tile.r);
        for (const [good, n] of Object.entries(herd.taken)) {
            const goodDef = PlayerEconomy.GOODS[good.toUpperCase()];
            parts.push(`${n} ${goodDef ? goodDef.name : good}`);
        }
        if (herd.full) full = true;
        return { parts, full };
    },

    _estates(player, world, tile, cfg) {
        if (!tile) return { why: 'You hold nothing here.' };
        const own = PlayerEconomy.getPropertiesAt(tile).length > 0;
        const s = StandingOrders._stored(player, tile);
        if (!own && !s.herds.length) return { why: 'You hold no property or beasts here.' };
        if (!s.props.length && !s.herds.length) return { why: 'Nothing is waiting in storage here today.' };
        return {
            ap: _num(cfg.estates.ap, 1), label: '📦 Collect the stores',
            run: () => {
                const r = StandingOrders.collectHere(player, world, tile);
                if (!r.parts.length) return { icon: '🎒', text: 'went to collect your stores, but your packs are full', fail: true };
                return { icon: '📦', text: `collected ${r.parts.join(', ')} from your holdings${r.full ? ' (some stays in storage: your packs are full)' : ''}` };
            },
        };
    },

    _devotion(player, world, tile, cfg) {
        const V = cfg.devotion;
        if (!tile || !tile.terrain || !tile.terrain.passable) return { why: 'There is no quiet ground here.' };
        const p = StandingOrders._parents(player, world, 'meditate');
        if (p) return { why: p };
        const place = tile.holySite ? 'holy' : (tile.religiousBuilding ? 'temple' : 'field');
        const kind = place === 'field' ? 'meditate' : 'pray';
        return {
            ap: _num(V.ap, 3), label: kind === 'pray' ? '🙏 Pray' : '🧘 Meditate',
            run: () => {
                _needs(player, V.needs);
                const res = Devotion.devote(player, world, { kind, place, tile, quality: _num(V.quality, 0.5) });
                const bits = [];
                if (res.heal > 0) bits.push(`+${res.heal} health`);
                if (res.karma > 0) bits.push(`+${res.karma} karma`);
                if (res.faith > 0) bits.push('deeper faith');
                if (res.intelligence > 0) bits.push('a clearer mind');
                let text = `${kind === 'pray' ? 'prayed' : 'meditated'}${place === 'holy' ? ' at the holy site' : place === 'temple' ? ' in the church' : ''}${bits.length ? ` (${bits.join(', ')})` : ''}`;
                if (res.omen && res.omen.text) text += `. ${res.omen.text}`;
                if (res.harm > 0) text += `; it cost you ${res.harm} health`;
                return { icon: kind === 'pray' ? '🙏' : '🧘', text };
            },
        };
    },

    // ── Craft ──────────────────────────────────────

    /** A good's worth by the book (playerEconomy GOODS basePrice), 0 when unknown. */
    _worth(id) {
        const g = PlayerEconomy.GOODS && PlayerEconomy.GOODS[String(id || '').toUpperCase()];
        return _num(g && g.basePrice);
    },

    /** What a recipe adds: the worth of what it makes less the worth of what it uses. */
    craftGain(recipe) {
        if (!recipe) return 0;
        let gain = 0;
        for (const [id, n] of Object.entries(_obj(recipe.result))) gain += _num(n) * StandingOrders._worth(id);
        for (const [id, n] of Object.entries(_obj(recipe.ingredients))) gain -= _num(n) * StandingOrders._worth(id);
        return gain;
    },

    /** Can this recipe be worked here: the forge and the workshops in a town, the bench and the cook-fire anywhere. */
    _stationHere(recipe, tile, cfg = StandingOrders.config()) {
        if (!recipe) return false;
        if (tile && tile.settlement) return true;
        return !recipe.smith && (cfg.craft.wildStations || []).includes(recipe.station);
    },

    /** The recipes the packs hold the makings of, workable here, best gain first → [{ recipe, gain }]. */
    craftChoices(player, world, cfg = StandingOrders.config()) {
        const tile = _tileOf(player, world);
        return Crafting.recipes()
            .filter(r => StandingOrders._stationHere(r, tile, cfg) && Crafting.canCraft(player, r))
            .map(recipe => ({ recipe, gain: StandingOrders.craftGain(recipe) }))
            .sort((a, b) => b.gain - a.gain);
    },

    /** The craft order's chosen recipe (null: whatever adds most worth). → { ok, recipe } */
    setRecipe(player, recipeId) {
        if (!player) return { ok: false, recipe: null };
        if (recipeId != null && !Crafting.recipe(recipeId)) return { ok: false, recipe: StandingOrders.recipe(player) };
        const s = _obj(player.standingOrder);
        player.standingOrder = { ...s, recipe: recipeId || null };
        return { ok: true, recipe: recipeId || null };
    },

    /** The chosen recipe id, or null. */
    recipe(player) {
        const s = player && player.standingOrder;
        return s && typeof s.recipe === 'string' && Crafting.recipe(s.recipe) ? s.recipe : null;
    },

    _craft(player, world, tile, cfg) {
        const K = cfg.craft;
        const p = StandingOrders._parents(player, world, 'craft');
        if (p) return { why: p };
        const chosen = StandingOrders.recipe(player);
        let recipe = null;
        if (chosen) {
            recipe = Crafting.recipe(chosen);
            if (!StandingOrders._stationHere(recipe, tile, cfg)) return { why: `${recipe.label} wants ${recipe.smith ? 'a forge' : 'a workshop'}: in a town.` };
            if (!Crafting.canCraft(player, recipe)) return { why: `You lack the makings of ${recipe.label}.` };
        } else {
            const best = StandingOrders.craftChoices(player, world, cfg).find(c => c.gain >= _num(K.minGain, 1));
            if (!best) return { why: 'Nothing in your packs makes anything worth the making here.' };
            recipe = best.recipe;
        }
        return {
            ap: _num(K.ap, 4), label: `${recipe.icon || '🔨'} Make ${recipe.label}`,
            run: () => {
                _labour(player, _num(K.energy, 8));
                _needs(player, K.needs);
                const made = {}, ups = [];
                let spoiled = 0, full = false, best = null;
                for (let i = 0; i < Math.max(1, _num(K.pieces, 2)); i++) {
                    if (!Crafting.canCraft(player, recipe)) break;
                    const res = Crafting.craft(player, recipe, { world, forgeScore: recipe.smith ? _num(K.forgeScore, 50) : undefined });
                    if (res.full) { full = true; break; }
                    if (res.failed) spoiled++;
                    else if (res.success) {
                        for (const [id, n] of Object.entries(res.results || {})) made[id] = _num(made[id]) + _num(n);
                        if (res.quality && (best == null || res.tier > best.tier)) best = { tier: res.tier, name: res.tierName };
                    } else break;
                    for (const u of [res.levelUp, res.skillUp, res.rankUp]) if (u && u.name) ups.push(u.name);
                }
                const what = Object.entries(made).map(([id, n]) => `${n} ${_goodName(id)}`).join(', ');
                if (!what && !spoiled) return { icon: '🎒', text: full ? `sat down to make ${recipe.label.toLowerCase()}, but your packs had no room for it` : `could not make ${recipe.label.toLowerCase()}`, fail: true };
                let text = what ? `made ${what}${best ? ` (${best.name})` : ''}` : `tried your hand at ${recipe.label.toLowerCase()}`;
                if (spoiled) text += `; ${spoiled === 1 ? 'a piece' : `${spoiled} pieces`} spoiled`;
                if (ups.length) text += ` (${[...new Set(ups)].join(', ')})`;
                return { icon: recipe.icon || '🔨', text };
            },
        };
    },

    // ── Study ──────────────────────────────────────

    _study(player, world, tile, cfg) {
        const S = cfg.study;
        if (!tile) return { why: 'There is nowhere to sit with a book here.' };
        const town = tile.settlement || null;
        const day = _num(world && world.day);
        // Unlettered: a lesson at the town's school (the fee to the teacher)
        const gate = Literacy.readingGate(player);
        if (gate) {
            if (!town) return { why: gate };
            const terms = Literacy.lessonTerms(player, world, town);
            if (!terms.ok) return { why: terms.reason };
            return {
                ap: _num(S.ap, 3), label: `✍️ A lesson with ${terms.teacher} (${Utils.formatGold(terms.fee)}g)`,
                run: () => {
                    _needs(player, S.needs);
                    const r = Literacy.takeLesson(player, world, town);
                    if (!r.success) return { icon: '✍️', text: `went for a lesson, but ${String(r.reason || 'there was none to be had').replace(/\.$/, '')}`, fail: true };
                    return { icon: '✍️', text: `took a lesson in your letters. ${r.text}`.replace(/\.$/, '') };
                },
            };
        }
        const ownHouse = (player.houses || []).some(h => h.q === tile.q && h.r === tile.r);
        const lib = Library.state(player);
        const atLib = !!(lib && lib.seat && lib.seat.q === tile.q && lib.seat.r === tile.r && Array.isArray(lib.buildings) && lib.buildings.length);
        if (!town && !ownHouse && !atLib) return { why: 'There are no books here: a town\'s shelves, your own house or your library.' };
        const ctx = {
            shelfKey: `${tile.q},${tile.r}:order`, settlementType: town ? town.type : null, temple: !!tile.religiousBuilding,
            townKey: `${tile.q},${tile.r}`, building: atLib ? lib.buildings[0] : null,
        };
        const book = Books.nextBook(player, ctx);
        if (!book) return { why: 'You have read every book the shelves here hold.' };
        const rd = player.reading;
        const used = rd && rd.today && rd.today.day === day ? _num(rd.today.n) : 0;
        if (used >= _num(Books.config().sittingsPerDay, 2)) return { why: 'You have read all you can take in today.' };
        return {
            ap: _num(S.ap, 3), label: `📖 Read ${book.title}`,
            run: () => {
                _needs(player, S.needs);
                let n = 0, last = null;
                for (let i = 0; i < Math.max(1, _num(S.sittings, 2)); i++) {
                    const r = Books.read(player, world, ctx);
                    if (!r.counted) { if (!last) last = r; break; }
                    n++;
                    last = r;
                    if (r.finished) break;
                }
                if (!n) return { icon: '📖', text: `sat down with a book: ${String((last && last.text) || 'the words would not come').replace(/\.$/, '')}`, fail: true };
                const b = last.book;
                let text = last.finished
                    ? `finished ${b.title}${last.rewards && last.rewards.length ? ` (${last.rewards.join(', ')})` : ''}`
                    : `read on in ${b.title} by ${b.author} (${Math.floor(_num(last.progress))}/${last.sittings})`;
                if (n > 1) text += `, ${n} sittings`;
                return { icon: '📖', text };
            },
        };
    },

    // ── Court ──────────────────────────────────────

    /** The court policies an order may keep: [{ id, name, icon, desc }] (data court.policies). */
    courtPolicies(cfg = StandingOrders.config()) {
        const P = _obj(cfg.court && cfg.court.policies);
        const keys = Object.keys(P).filter(k => k[0] !== '_' && P[k] && typeof P[k] === 'object');
        const ids = keys.length ? keys : Object.keys(DEFAULTS.court.policies);
        return ids.map(id => ({ id, name: id, icon: '⚖️', desc: '', ..._obj(DEFAULTS.court.policies[id]), ..._obj(P[id]) }));
    },

    /** The court order's policy: the one the player chose (player.standingOrder.policy), else the data's. */
    courtPolicy(player, cfg = StandingOrders.config()) {
        const ids = StandingOrders.courtPolicies(cfg).map(p => p.id);
        const s = player && player.standingOrder;
        if (s && typeof s.policy === 'string' && ids.includes(s.policy)) return s.policy;
        const d = cfg.court && cfg.court.policy;
        return ids.includes(d) ? d : (ids.includes('justice') ? 'justice' : ids[0]);
    },

    /** Choose the court order's policy (null: back to the data's). → { ok, policy } */
    setCourtPolicy(player, policy) {
        if (!player) return { ok: false, policy: null };
        if (policy != null && !StandingOrders.courtPolicies().some(p => p.id === policy)) return { ok: false, policy: StandingOrders.courtPolicy(player) };
        const s = _obj(player.standingOrder);
        const next = { ...s };
        if (policy) next.policy = policy;
        else delete next.policy;
        player.standingOrder = next;
        return { ok: true, policy: StandingOrders.courtPolicy(player) };
    },

    /** The cases before the player's court (player/trials.js), read without making the record. */
    _cases(player) {
        const t = player && player.trials;
        return t && Array.isArray(t.cases) ? t.cases : [];
    },

    /**
     * The answer the court order gives a petition by its policy (court.policy:
     * mercy | severity | justice | piety | generosity | thrift): what it can
     * afford (never below keepGold), the policy's good name first, any good
     * name after, the coin it makes or costs, a gamble shunned. → choice or null
     */
    petitionChoice(player, petition, cfg = StandingOrders.config()) {
        const C = cfg.court;
        const policy = StandingOrders.courtPolicy(player, cfg);
        const def = Petitions.defOf(petition);
        let best = null, bestScore = -Infinity;
        for (const ch of (def && def.choices) || []) {
            if (!Petitions.canChoose(player, petition, ch).ok) continue;
            const fx = _obj(ch.effects);
            const gold = _num(fx.gold);
            if (gold < 0 && _num(player.gold) + gold < _num(C.keepGold, 50)) continue;
            const court = _obj(fx.court);
            let score = policy === 'thrift' ? gold / 5 : _num(court[policy]) * 10 + gold / 20;
            for (const v of Object.values(court)) if (_num(v) > 0) score += _num(v);
            if (ch.gamble) score -= 3;
            if (score > bestScore) { bestScore = score; best = ch; }
        }
        return best;
    },

    /**
     * The verdict the court order gives a case: only those the order may give
     * (court.verdicts: no blood), the acquittal where the proof is thin, else
     * by the policy (justice: as harsh as the crime; mercy: a step lighter;
     * severity: the harshest allowed). A case where the accused demands a right
     * (an ordeal, combat, oath-helpers) waits for the player. → verdict or null
     */
    caseVerdict(player, world, c, cfg = StandingOrders.config()) {
        const C = cfg.court;
        const policy = StandingOrders.courtPolicy(player, cfg);
        if (!c || c.demand) return null;
        let allowed = [];
        try { allowed = Trials.verdicts(world, c, player).filter(v => (C.verdicts || []).includes(v.id)); } catch { allowed = []; }
        if (!allowed.length) return null;
        const acquit = allowed.find(v => v.id === 'acquit');
        if (acquit && policy !== 'severity' && _num(c.proof, 2) <= _num(C.acquitBelowProof, 1)) return acquit;
        const sev = _num(c.severity, 2);
        const target = policy === 'severity' ? 99 : policy === 'mercy' ? sev - 1 : sev;
        let best = null;
        for (const v of allowed) {
            if (v.id === 'acquit' && target > 0) continue;
            const d = Math.abs(_num(v.harsh) - target);
            if (!best || d < best.d || (d === best.d && _num(v.harsh) < _num(best.v.harsh))) best = { v, d };
        }
        return best ? best.v : acquit || null;
    },

    _court(player, world, tile, cfg) {
        const C = cfg.court;
        let seat = false;
        try { seat = Petitions.canHoldCourtAt(player, world, tile); } catch { seat = false; }
        if (!seat) return { why: 'This is no seat of yours to hold court in.' };
        const waiting = Petitions.pending(player).length + StandingOrders._cases(player).length;
        if (!waiting) return { why: 'No petitioners or cases wait on your court.' };
        const pets = Petitions.pending(player).filter(p => StandingOrders.petitionChoice(player, p, cfg)).slice(0, Math.max(0, _num(C.petitions, 3)));
        const cases = StandingOrders._cases(player).filter(c => StandingOrders.caseVerdict(player, world, c, cfg)).slice(0, Math.max(0, _num(C.cases, 3)));
        if (!pets.length && !cases.length) return { why: 'What waits on your court wants your own word (a right demanded, or no ruling the purse can spare).' };
        return {
            ap: _num(C.ap, 2), label: `⚖️ Hold court (${pets.length + cases.length} to hear, by ${String((StandingOrders.courtPolicies(cfg).find(p => p.id === StandingOrders.courtPolicy(player, cfg)) || {}).name || StandingOrders.courtPolicy(player, cfg)).toLowerCase()})`,
            run: () => {
                _needs(player, C.needs);
                const done = [];
                for (const pet of pets) {
                    const ch = StandingOrders.petitionChoice(player, pet, cfg);
                    if (!ch) continue;
                    const r = Petitions.rule(player, world, pet.id, ch.id);
                    if (r.success) done.push(`"${pet.title}": ${Petitions.fill(ch.label, pet.ctx).toLowerCase()}`);
                }
                for (const c of cases) {
                    const v = StandingOrders.caseVerdict(player, world, c, cfg);
                    if (!v) continue;
                    const r = Trials.rule(player, world, c.id, v.id);
                    if (r.success) done.push(`${c.accused.name} of ${c.town}: ${String(v.label || v.id).toLowerCase()}`);
                }
                if (!done.length) return { icon: '⚖️', text: 'held court, but no ruling could be given', fail: true };
                return { icon: '⚖️', text: `held court and ruled (${done.join('; ')})` };
            },
        };
    },

    // ── Fields and beasts ──────────────────────────

    /** Water a crop can be watered from on this hex: a river, a town's wells, water beside it. */
    _waterAtHand(world, tile) {
        return !!(tile && (tile.hasRiver || tile.river || tile.settlement || StandingOrders._fishSpot(world, tile)));
    },

    _farm(player, world, tile, cfg) {
        const F = cfg.farm;
        if (!tile) return { why: 'You have no fields or beasts here.' };
        const plot = Crops.plot(player, tile.q, tile.r);
        const cells = plot ? Object.entries(plot.cells || {}) : [];
        const ripe = cells.filter(([, c]) => Crops.isRipe(c));
        const rain = Crops.rainedOn(world, tile.q, tile.r);
        const water = StandingOrders._waterAtHand(world, tile);
        const thirsty = cells.filter(([, c]) => c && c.crop && !c.dead && !c.watered && !Crops.isRipe(c));
        const dry = water && !rain ? thirsty : [];
        let herds = false;
        if (F.herds !== false) {
            try { herds = Object.values(Livestock.storeAt(player, tile.q, tile.r)).some(n => _num(n) > 0); } catch { herds = false; }
        }
        if (!cells.length && !herds) return { why: 'You have no fields or beasts with anything to take here.' };
        if (!ripe.length && !dry.length && !herds) {
            return { why: thirsty.length && !water && !rain ? 'Your crops here are dry, and there is no water at hand to carry to them.' : 'Your fields here need nothing today.' };
        }
        const p = StandingOrders._parents(player, world, 'farm');
        if (p) return { why: p };
        return {
            ap: _num(F.ap, 3), label: `🌾 Tend ${[ripe.length ? `${ripe.length} ripe` : '', dry.length ? `${dry.length} dry` : '', herds ? 'the beasts' : ''].filter(Boolean).join(', ')}`,
            run: () => {
                _labour(player, _num(F.energy, 8));
                _needs(player, F.needs);
                const got = {}, ups = [];
                let watered = 0, full = false;
                for (const [k] of ripe) {
                    const [iq, ir] = k.split(',').map(Number);
                    const r = Crops.harvest(player, tile.q, tile.r, iq, ir, { yieldMult: 1 + _num(HandBuilding.guardBonus(world, tile.q, tile.r, iq, ir)), world });
                    if (!r.ok) { if (r.full) full = true; continue; }
                    got[r.good] = _num(got[r.good]) + r.qty;
                    const up = FoodSkills.farmWork(player, 'harvest', r.qty);
                    if (up && up.name) ups.push(up.name);
                }
                for (const [k] of dry) {
                    const [iq, ir] = k.split(',').map(Number);
                    if (!Crops.water(player, tile.q, tile.r, iq, ir).ok) continue;
                    watered++;
                    const up = FoodSkills.farmWork(player, 'water');
                    if (up && up.name) ups.push(up.name);
                }
                const beasts = herds ? Livestock.collectAt(world, player, tile.q, tile.r) : { taken: {}, full: false };
                if (beasts.full) full = true;
                const parts = [];
                const crop = Object.entries(got).map(([id, n]) => `${n} ${_goodName(id)}`).join(', ');
                if (crop) parts.push(`brought in ${crop}`);
                if (watered) parts.push(`watered ${watered} ${watered === 1 ? 'row' : 'rows'}`);
                const herd = Object.entries(beasts.taken || {}).map(([id, n]) => `${n} ${_goodName(id)}`).join(', ');
                if (herd) parts.push(`took ${herd} from your beasts`);
                if (!parts.length) return { icon: '🎒', text: full ? 'went to your fields, but your packs had no room' : 'went to your fields, and found nothing to do', fail: true };
                let text = parts.join('; ');
                if (full) text += ' (some is left: your packs are full)';
                if (ups.length) text += ` (${[...new Set(ups)].join(', ')})`;
                return { icon: '🌾', text };
            },
        };
    },

    // ── Traps and nets ─────────────────────────────

    _traps(player, world, tile, cfg) {
        const T = cfg.traps;
        if (!tile) return { why: 'You have no fish traps, nets or snares here.' };
        const traps = FishTraps.at(world, tile.q, tile.r);
        const nets = RiverNets.list(world).filter(n => n && n.q === tile.q && n.r === tile.r);
        const line = SeasonalWork.trapLineAt(player, tile.q, tile.r);
        if (!traps.length && !nets.length && !line) return { why: 'You have no fish traps, nets or snares here.' };
        const what = [traps.length ? `${traps.length} ${traps.length === 1 ? 'trap' : 'traps'}` : '', nets.length ? `${nets.length} ${nets.length === 1 ? 'net' : 'nets'}` : '', line ? 'the trap line' : ''].filter(Boolean).join(', ');
        return {
            ap: _num(T.ap, 2), label: `🕸️ Check ${what}`,
            run: () => {
                _labour(player, _num(T.energy, 4));
                _needs(player, T.needs);
                const now = _num(world && world.day) * 24 + _num(T.hour, 18);
                const got = {}, notes = [];
                let coins = 0;
                for (const trap of traps) {
                    const r = FishTraps.haul(world, player, trap.id, now);
                    if (!r.ok) { notes.push(r.reason); continue; }
                    for (const [id, n] of Object.entries(r.got || {})) got[id] = _num(got[id]) + n;
                    if (r.left) notes.push('a trap holds more than your packs take');
                    if (T.mend !== false && _num(trap.wear) >= 0.5 && FishTraps.mend(world, player, trap.id).ok) notes.push('mended a trap');
                    if (T.bait !== false && !FishTraps.baited(trap, now)) {
                        const b = FishTraps.baitsInPacks(player)[0];
                        if (b && FishTraps.bait(world, player, trap.id, b.id, now).ok) notes.push(`baited with ${_goodName(b.id)}`);
                    }
                }
                for (const net of nets) {
                    const r = RiverNets.haul(world, player, net.id);
                    if (!r.ok) { notes.push(r.reason); continue; }
                    for (const e of r.got || []) got[e.itemId] = _num(got[e.itemId]) + _num(e.qty, 1);
                    coins += _num(r.coins);
                    if (r.left) notes.push('a net holds more than your packs take');
                    if (T.mend !== false && net.torn && RiverNets.mend(world, player, net.id).ok) notes.push('mended a net');
                }
                if (line) {
                    // (mended and re-baited when wrecked or near lapsing: it runs on another while)
                    const reset = !!line.damaged || _num(line.expiresDay) - _num(world && world.day) <= 2;
                    const r = SeasonalWork.tendTrapLine(player, tile, world, reset ? 'reset' : 'collect');
                    if (r.success) {
                        for (const [id, n] of Object.entries(r.items || {})) got[id] = _num(got[id]) + _num(n);
                        if (reset) notes.push('reset the snares');
                    }
                }
                const caught = Object.entries(got).map(([id, n]) => `${n} ${_goodName(id)}`).join(', ');
                let text = caught ? `checked ${what} and took ${caught}` : `checked ${what}: nothing in them yet`;
                if (coins > 0) text += ` and ${Utils.formatGold(coins)} gold`;
                if (notes.length) text += ` (${[...new Set(notes.map(n => String(n).replace(/\.$/, '').toLowerCase()))].join('; ')})`;
                return { icon: '🕸️', text };
            },
        };
    },

    /**
     * What the order would do here now → { id, ok, ap, label, why, run? }.
     * `ap` is the points it takes; `ok` false with `why` when it can't run.
     */
    plan(player, world, opts = {}) {
        const cfg = opts.cfg || StandingOrders.config();
        const id = opts.id || StandingOrders.get(player);
        if (id === 'rest') return { id, ok: false, rest: true, why: null };
        const blocked = StandingOrders.blocked(player, world);
        if (blocked) return { id, ok: false, why: blocked };
        if (!RESTFUL.includes(id)) {
            const worn = StandingOrders._worn(player, cfg);
            if (worn) return { id, ok: false, why: worn };
        }
        const tile = _tileOf(player, world);
        const fn = BUILDERS[id];
        const r = fn ? StandingOrders[fn](player, world, tile, cfg) : { why: 'Unknown order.' };
        if (r.why) return { id, ok: false, why: r.why };
        const ap = Math.max(0, Math.floor(_num(opts.ap != null ? opts.ap : player.actionPoints)));
        if (r.ap > ap) return { id, ok: false, ap: r.ap, label: r.label, why: `It takes ${r.ap} AP and the day left you ${ap}.`, short: true };
        return { id, ok: true, ap: r.ap, label: r.label, run: r.run };
    },

    /**
     * Carry out the order with the day's spare points (after AutoUpkeep).
     * opts: { ap (default player.actionPoints) }.
     * → null for 'rest' (nothing to tell), else { id, ran, icon, text, why, ap, gold, title }
     * and the same is kept on player.standingOrder.last.
     */
    run(player, world, opts = {}) {
        const cfg = StandingOrders.config();
        if (!cfg.enabled || !player) return null;
        const id = StandingOrders.get(player);
        if (id === 'rest') return null;
        const day = _num(world && world.day);
        const def = StandingOrders.def(id);
        const plan = StandingOrders.plan(player, world, { cfg, id, ap: opts.ap });
        let out;
        if (!plan.ok) {
            out = { id, ran: false, icon: def.icon, text: `${def.name}: ${plan.why} You rested.`, why: plan.why, ap: 0, gold: 0 };
        } else {
            const goldBefore = _num(player.gold);
            const step = plan.run() || { icon: def.icon, text: 'did nothing of note' };
            const ran = !step.fail;
            if (ran) player.actionPoints = Math.max(0, _num(player.actionPoints) - plan.ap);
            const gold = Math.round(_num(player.gold) - goldBefore);
            const text = step.text.charAt(0).toUpperCase() + step.text.slice(1);
            out = { id, ran, icon: step.icon || def.icon, text: `With the spare hours you ${step.text}.`, line: text, why: null, ap: ran ? plan.ap : 0, gold };
        }
        out.day = day;
        out.title = `${def.icon} Standing Order`;
        player.standingOrder = { ..._obj(player.standingOrder), id, last: { day, id, ran: out.ran, icon: out.icon, text: out.text, why: out.why, ap: out.ap, gold: out.gold } };
        return out;
    },

    /**
     * The day's last hours in order: self-care (AutoUpkeep), then the standing
     * order with what is left. With an order set and leisure on ('full'), the
     * needs that matter come first (food, a wash, clean clothes, a bed: the
     * 'upkeep' pass), then the order, then leisure with any points still left.
     * opts: { upkeepMode, company (false: no evening company) }.
     * → { upkeep: AutoUpkeep result (steps merged) | null, order: run() | null, company: EveningCompany.run() | null }
     */
    endOfDay(player, world, opts = {}) {
        const mode = AutoUpkeep.mode(opts.upkeepMode);
        const id = StandingOrders.get(player);
        // (the evening's company — family, friends, court: player/eveningCompany.js —
        // comes after the work and before any idle leisure)
        const company = (p, w) => { if (opts.company === false) return null; try { return EveningCompany.run(p, w); } catch (e) { return null; } };
        if (id === 'rest' || mode !== 'full') {
            const upkeep = mode === 'off' ? null : AutoUpkeep.run(player, world, { mode: mode === 'full' ? 'upkeep' : mode });
            const order = StandingOrders.run(player, world);
            const evening = company(player, world);
            const after = mode === 'full' ? AutoUpkeep.run(player, world, { mode: 'full' }) : null;
            const steps = [...((upkeep && upkeep.steps) || []), ...((after && after.steps) || [])];
            const merged = steps.length ? {
                steps,
                apSpent: _num(upkeep && upkeep.apSpent) + _num(after && after.apSpent),
                coinSpent: _num(upkeep && upkeep.coinSpent) + _num(after && after.coinSpent),
                text: AutoUpkeep.describe(steps),
            } : null;
            return { upkeep: merged, order, company: evening };
        }
        const first = AutoUpkeep.run(player, world, { mode: 'upkeep' });
        const order = StandingOrders.run(player, world);
        const evening = company(player, world);
        const after = AutoUpkeep.run(player, world, { mode: 'full' });
        const steps = [...((first && first.steps) || []), ...((after && after.steps) || [])];
        const upkeep = steps.length ? {
            steps,
            apSpent: _num(first && first.apSpent) + _num(after && after.apSpent),
            coinSpent: _num(first && first.coinSpent) + _num(after && after.coinSpent),
            text: AutoUpkeep.describe(steps),
        } : null;
        return { upkeep, order, company: evening };
    },
};
