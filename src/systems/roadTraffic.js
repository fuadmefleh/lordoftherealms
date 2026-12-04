// ============================================
// ROAD TRAFFIC — ordinary folk on the roads
// ============================================
// The big trade (systems/merchantCaravans.js), the post (courierRiders.js), the
// lords' processions and the realms' patrols are few, and a road with only
// those on it looks empty. This is the rest of the road: carters hauling a
// town's surplus to a town that lacks it, peddlers with a pack, drovers with
// horses and flocks, pilgrims bound for a shrine town, harvest hands going where
// work is, families moving house, gentry parties and messengers. They are small
// world units ('road_folk', saved with world.units) that walk the same routes
// the caravans use (MerchantCaravans.route: roads preferred) and are drawn on
// the map as small tokens.
//
//   Nothing from nowhere   Every traveller is drawn out of a real origin town:
//              its people (UnitCrews.draw: they go home when the party arrives,
//              or settle where they are going for a family moving; the dead
//              are counted fallen), its coin for the road (the purse comes out
//              of the town's purse and goes back into it), and — for a carter,
//              peddler or drover — its goods out of the market stalls (what the
//              origin has to spare and the destination lacks). The destination
//              pays the origin for the goods on arrival, out of its own purse
//              (as a caravan's cargo is paid for: merchantCaravans _settle), and
//              the goods land on its stalls. Pilgrims and gentry leave a share
//              of their purse in the destination (alms, lodging); hands taken on
//              there are paid a wage by it, and carry it home. A party lost on
//              the road leaves its coin to the nearest town (World.settleUnitCoin)
//              and its pack to the nearest market (UnitCrews.settle).
//   How much   More travellers set out along a road that is a road: a route's
//              share of road hexes and their quality (stone over dirt) scale the
//              odds, with a floor for those who walk anywhere (data `road`);
//              town size weights who sends and who receives; the seasons thin the
//              winter roads and fill them at harvest. At most `cap` on the map.
//   The road   A raider band or lair beast beside the road may fall on a party
//              (a patrol near it makes that rarer): its people are counted lost,
//              its coin and pack go to the nearest town. The player hails a party
//              within a hex (wildernessActions 'meet_roadfolk'): a word of news,
//              a peddler's or carter's goods bought from the pack, or robs it.
//
// The daily tick draws from its own Utils stream (seeded by the world seed and
// the day: Utils.withRng), so it never shifts any other system's dice. State on
// world.roadTraffic (systems/saveLoad.js); the travellers are world units.
// Content in data/roadTraffic.json.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { PlayerInventory } from '../core/inventory.js';
import { WorldUnit } from '../world/units.js';
import { MountainBarriers } from '../world/mountainBarriers.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { UnitCrews } from '../world/unitCrews.js';
import { Seasons } from '../world/seasons.js';
import { MerchantCaravans } from './merchantCaravans.js';
import { PriceKnowledge } from './priceKnowledge.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _round2 = (v) => Math.round(v * 100) / 100;
const _day = (world) => (world && Number.isFinite(world.day) ? world.day : 0);
const _range = (a, d) => (Array.isArray(a) && a.length >= 2 ? [_num(a[0], d[0]), _num(a[1], d[1])] : d);

function _hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function _seed(world) {
    const p = world && world.generationParams;
    return (p && p.seed) || 0;
}

function _dist(world, q1, r1, q2, r2) {
    return Hex.wrappingDistance(q1, r1, q2, r2, (world && world.width) || 0);
}

const _caches = new WeakMap();

function _goodDef(id) {
    const gd = DataLoader._gamedata;
    const G = gd && gd.playerEconomy && gd.playerEconomy.GOODS;
    const g = G && G[String(id).toUpperCase()];
    return g || { id, name: String(id).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), icon: '📦', basePrice: 10 };
}

/** A town fit to send or take travellers: a live settlement that keeps coin (a bartering dawn camp does not). */
function _usable(s) {
    return !!(s && s.economy && !s.inKind && Number.isFinite(s.economy.gold) && _num(s.population) > 0);
}

export const RoadTraffic = {

    // ──────────── DATA ────────────

    config() {
        const gd = DataLoader._gamedata;
        const d = (gd && gd.roadTraffic) || {};
        const sec = (k, def) => ({ ...def, ...(d[k] && typeof d[k] === 'object' ? d[k] : {}) });
        return {
            cap: sec('cap', { perSettlement: 1.3, min: 10, max: 110 }),
            spawn: sec('spawn', { attempts: 5, perDay: 3, minDist: 3, maxDist: 26, perOrigin: 3, maxDays: 90, minSurplus: 2 }),
            road: sec('road', { quality: { dirt_road: 1, stone_road: 1.7, bridge: 1.2 }, bare: 0.12, qualityCap: 1.8 }),
            season: sec('season', { Spring: 1, Summer: 1.2, Autumn: 1.2, Winter: 0.4 }),
            townWeight: sec('townWeight', { village: 0.5, town: 1, city: 1.8, capital: 2.4 }),
            danger: sec('danger', { range: 1, chance: 0.3, patrolRange: 2, patrolCut: 0.3 }),
            warmFraction: _num(d.warmFraction, 0.6),
            kinds: d.kinds && typeof d.kinds === 'object' ? d.kinds : {},
        };
    },

    // ──────────── STATE ────────────

    _blank() {
        return { seq: 0, lastDay: null, warmed: false, stats: { spawned: 0, arrived: 0, lost: 0, sold: 0, soldValue: 0, kinds: {} } };
    },

    state(world) {
        if (!world) return RoadTraffic._blank();
        let st = world.roadTraffic;
        if (!st || typeof st !== 'object' || Array.isArray(st)) {
            world.roadTraffic = RoadTraffic._blank();
            return world.roadTraffic;
        }
        const blank = RoadTraffic._blank();
        if (!(st.seq >= 0)) st.seq = 0;
        if (st.lastDay === undefined) st.lastDay = null;
        st.stats = { ...blank.stats, ...(st.stats && typeof st.stats === 'object' ? st.stats : {}) };
        if (!st.stats.kinds || typeof st.stats.kinds !== 'object') st.stats.kinds = {};
        return st;
    },

    serialize(world) {
        return world && world.roadTraffic ? JSON.parse(JSON.stringify(world.roadTraffic)) : null;
    },

    /** Put the record back after a load (older saves: a blank one, warmed on the next day so the roads are not bare). */
    restore(saved, world) {
        if (!world) return;
        world.roadTraffic = saved && typeof saved === 'object' ? JSON.parse(JSON.stringify(saved)) : null;
        RoadTraffic.state(world);
    },

    isFolk(u) {
        return !!(u && u.type === 'road_folk');
    },

    folk(world) {
        return ((world && world.units) || []).filter(u => u && !u.destroyed && u.type === 'road_folk');
    },

    /** How many travellers the roads carry at most (scales with the towns). */
    cap(world, towns = null) {
        const C = RoadTraffic.config().cap;
        const n = towns != null ? towns : (world && typeof world.getSettlementViews === 'function' ? world.getSettlementViews().length : 0);
        return Math.max(0, Math.min(_num(C.max, 110), Math.max(_num(C.min, 10), Math.round(n * _num(C.perSettlement, 1.3)))));
    },

    /** The season's odds on a kind's setting out (the kind's own table, else the general one). */
    seasonMult(kind, day) {
        const C = RoadTraffic.config();
        const s = Seasons.seasonOf(day);
        const own = kind && kind.season && kind.season[s];
        return _num(own, _num(C.season[s], 1));
    },

    // ──────────── THE DAY ────────────

    _dayRng(world) {
        return Utils.seededRandom((_hash(`${_seed(world)}:roadfolk:${_day(world)}`) % 233279) + 1);
    },

    /** One day on the roads: the travellers walk (and may be waylaid or arrive), then new ones set out. → { notices: [] } */
    processDay(world, player = null) {
        const out = { notices: [] };
        if (!world || typeof world.getTile !== 'function' || typeof world.getSettlementViews !== 'function') return out;
        if (!Array.isArray(world.units)) world.units = [];
        const st = RoadTraffic.state(world);
        const day = _day(world);
        if (st.lastDay === day) return out;
        st.lastDay = day;
        Utils.withRng(RoadTraffic._dayRng(world), () => RoadTraffic._tick(world, st, day));
        return out;
    },

    _tick(world, st, day) {
        const hostiles = [];
        const patrols = [];
        const folk = [];
        for (const u of world.units) {
            if (!u || u.destroyed) continue;
            if (u.type === 'road_folk') folk.push(u);
            else if (u.type === 'raider' || (u.lairId != null && u.type === 'beast')) hostiles.push(u);
            else if (u.type === 'road_patrol' || u.type === 'patrol') patrols.push(u);
        }
        for (const u of folk) RoadTraffic._walk(world, st, u, hostiles, patrols, day);
        RoadTraffic._spawnDay(world, st, day);
    },

    // ──────────── WALKING ────────────

    _walk(world, st, u, hostiles, patrols, day) {
        const route = Array.isArray(u.route) ? u.route : [];
        const last = route.length / 2 - 1;
        if (last < 1) { RoadTraffic._lose(world, st, u, false); return; }
        if (day - _num(u.departed) > _num(RoadTraffic.config().spawn.maxDays, 90)) { RoadTraffic._lose(world, st, u, false); return; }
        const D = RoadTraffic.config().danger;
        // A day's way: a hex a step (a road quicker, a climb dearer: world/mountainBarriers.js); the rest of a
        // day short of a climb is carried into the next
        let budget = _num(u.speed, 2) + _num(u.marchCarry);
        u.marchCarry = 0;
        while (_num(u.step) < last) {
            const nq = route[(_num(u.step) + 1) * 2], nr = route[(_num(u.step) + 1) * 2 + 1];
            const m = MountainBarriers.roadMarchCost(world.getTile(nq, nr), day);
            const cost = Number.isFinite(m) && m > 0 ? m : 1;
            if (cost > budget + 1e-9) { u.marchCarry = budget; break; }
            budget -= cost;
            u.step = _num(u.step) + 1;
            u.q = nq;
            u.r = nr;
            if (u.step >= last) break;
            // Robbers beside the road
            for (const h of hostiles) {
                if (h.destroyed || Math.abs(h.r - u.r) > _num(D.range, 1)) continue;
                if (_dist(world, h.q, h.r, u.q, u.r) > _num(D.range, 1)) continue;
                let chance = _num(D.chance, 0.3);
                for (const p of patrols) {
                    if (!p.destroyed && Math.abs(p.r - u.r) <= _num(D.patrolRange, 2) && _dist(world, p.q, p.r, u.q, u.r) <= _num(D.patrolRange, 2)) { chance *= _num(D.patrolCut, 0.3); break; }
                }
                if (Utils.random() < chance) { RoadTraffic._lose(world, st, u, true); return; }
                break;
            }
        }
        if (_num(u.step) >= last) RoadTraffic._arrive(world, st, u);
    },

    /** A party that does not arrive (waylaid or given up): its people, pack and coin go where they really go (UnitCrews.settle, World.settleUnitCoin). */
    _lose(world, st, u, slain) {
        if (u.destroyed) return;
        if (slain) u._slain = true;
        u.destroyed = true;
        st.stats.lost++;
    },

    _home(world, u) {
        const t = u.sourceQ != null ? world.getTile(u.sourceQ, u.sourceR) : null;
        return t && t.settlement ? t.settlement : null;
    },

    /** Coin back into a town's purse, or the nearest that keeps one (a bartering home takes none). */
    _payHome(world, u, town, coin) {
        const c = Utils.cents(coin);
        if (!(c > 0)) return 0;
        if (town && Economy.payTown(town, c) > 0) return c;
        if (!Economy.payNearest(world, u.q, u.r, c)) MoneySupply.leak(world, -c, 'unitsLost');
        return c;
    },

    _arrive(world, st, u) {
        const K = RoadTraffic.config().kinds[u.kind] || {};
        const dt = world.getTile(u.targetQ, u.targetR);
        const dest = dt && dt.settlement;
        const home = RoadTraffic._home(world, u);
        let purse = Math.max(0, _num(u.purse));
        // Goods: the destination's stalls take them and pay the origin for them out of its own purse
        const inv = u.inventory || {};
        for (const [id, q] of Object.entries(inv)) {
            const n = Math.max(0, Math.floor(_num(q)));
            if (!(n > 0) || !SettlementMarket.tracks(id)) { delete inv[id]; continue; }
            if (dest) {
                const p = u.prices && Array.isArray(u.prices[id]) ? u.prices[id] : null;
                const unit = p ? (p[0] + p[1]) / 2 : _num(_goodDef(id).basePrice, 10);
                const due = Math.max(0, Math.floor(unit * n));
                SettlementMarket.add(dest, id, n);
                const paid = Economy.drawTown(dest, Math.min(due, Math.floor(Math.max(0, _num(Economy.townPurse(dest), due)) * 0.8)));
                if (paid > 0) RoadTraffic._payHome(world, u, home, paid);
                st.stats.sold += n;
                st.stats.soldValue = _round2(st.stats.soldValue + paid);
                delete inv[id];
            }
            // (no town at the road's end: the pack stays in inventory and UnitCrews.settle puts it on the nearest stalls)
        }
        // Pilgrims and gentry leave alms and lodging money in the town they came to
        if (dest && _num(K.spend) > 0 && purse > 0) {
            const spend = Utils.cents(purse * Math.min(1, _num(K.spend)));
            if (spend > 0) { purse = Utils.cents(purse - spend); Economy.payTown(dest, spend); }
        }
        // Hands taken on are paid by the town, and carry the pay home
        if (dest && _num(K.wage) > 0) {
            const owed = Math.max(0, Math.floor(_num(u.population)) * _num(K.wage));
            purse = Utils.cents(purse + Economy.drawTown(dest, Math.min(owed, Math.floor(Math.max(0, _num(Economy.townPurse(dest), owed)) * 0.25))));
        }
        // A family moving house puts what they have into the town they settle in, and is its people now
        if (K.settle && dest) {
            u.crewFrom = { q: dest.q, r: dest.r };
            Economy.payTown(dest, purse);
        } else if (purse > 0) {
            RoadTraffic._payHome(world, u, home || dest, purse);
        }
        u.purse = 0;
        u.arrived = true;
        u.destroyed = true;
        st.stats.arrived++;
    },

    // ──────────── SETTING OUT ────────────

    _roadId(t) {
        if (!t) return null;
        if (t.infrastructure && t.infrastructure.id && !t.infrastructure.underConstruction) {
            const q = RoadTraffic.config().road.quality;
            if (q && q[t.infrastructure.id] != null) return t.infrastructure.id;
        }
        return t.hasRoad ? 'dirt_road' : null;
    },

    /** A route's road share (0..1 of its hexes) and mean road quality (dirt 1, stone more). */
    roadStats(world, route) {
        const Q = RoadTraffic.config().road.quality;
        let roads = 0, qual = 0;
        const n = route.length / 2;
        for (let i = 0; i < route.length; i += 2) {
            const id = RoadTraffic._roadId(world.getTile(route[i], route[i + 1]));
            if (id) { roads++; qual += _num(Q[id], 1); }
        }
        return { share: n > 0 ? roads / n : 0, quality: roads > 0 ? qual / roads : 0 };
    },

    /** The odds a route draws a traveller of this kind: its road share x quality, with the kind's floor on a roadless way. */
    roadFactor(kind, stats) {
        const R = RoadTraffic.config().road;
        const q = Math.min(_num(R.qualityCap, 1.8), Math.max(1, stats.quality || 1));
        return Math.max(_num(kind && kind.bare, _num(R.bare, 0.12)), Math.min(1.8, stats.share * q));
    },

    _pickWeighted(items, weightOf) {
        let total = 0;
        const w = items.map(it => { const x = Math.max(0, weightOf(it)); total += x; return x; });
        if (!(total > 0)) return null;
        let roll = Utils.random() * total;
        for (let i = 0; i < items.length; i++) { roll -= w[i]; if (roll < 0) return items[i]; }
        return items[items.length - 1];
    },

    _spawnDay(world, st, day) {
        const C = RoadTraffic.config();
        const towns = world.getSettlementViews().filter(_usable);
        if (towns.length < 2) return;
        const cap = RoadTraffic.cap(world, towns.length);
        const out = new Map();
        let active = 0;
        for (const u of world.units) {
            if (!u || u.destroyed || u.type !== 'road_folk') continue;
            active++;
            const k = `${u.sourceQ},${u.sourceR}`;
            out.set(k, (out.get(k) || 0) + 1);
        }
        let spawned = 0;
        let warm = 0;
        // The first day (a new world, an old save): a share of the cap is already on its way
        if (!st.warmed) {
            st.warmed = true;
            warm = Math.floor(cap * _num(C.warmFraction, 0.6));
        }
        const attempts = warm > 0 ? warm * 3 : Math.max(0, Math.floor(_num(C.spawn.attempts, 5)));
        const maxNew = warm > 0 ? warm : Math.max(0, Math.floor(_num(C.spawn.perDay, 3)));
        for (let i = 0; i < attempts && spawned < maxNew && active < cap; i++) {
            if (RoadTraffic._spawnOne(world, st, towns, out, day, warm > 0)) { spawned++; active++; }
        }
    },

    _kindList() {
        const kinds = RoadTraffic.config().kinds;
        return Object.keys(kinds).sort().map(id => ({ id, k: kinds[id] }));
    },

    /** Try to put one traveller on the road. → true when one set out. */
    _spawnOne(world, st, towns, outCount, day, warm = false) {
        const C = RoadTraffic.config();
        const kind = RoadTraffic._pickWeighted(RoadTraffic._kindList(), e => _num(e.k.weight, 1) * RoadTraffic.seasonMult(e.k, day));
        if (!kind) return false;
        const K = kind.k;
        const origin = RoadTraffic._pickWeighted(towns, s => {
            if (UnitCrews.spare(s) < 1) return 0;
            if ((outCount.get(`${s.q},${s.r}`) || 0) >= _num(C.spawn.perOrigin, 3)) return 0;
            return Math.sqrt(Math.max(1, _num(s.population))) * _num(C.townWeight[s.type], 1);
        });
        if (!origin) return false;
        const lo = _num(C.spawn.minDist, 3), hi = _num(C.spawn.maxDist, 26);
        const cands = [];
        for (const s of towns) {
            if (s === origin) continue;
            const d = _dist(world, origin.q, origin.r, s.q, s.r);
            if (d < lo || d > hi) continue;
            const holy = K.holyBonus && world.getTile(s.q, s.r) && world.getTile(s.q, s.r).holySite ? _num(K.holyBonus, 1) : 1;
            cands.push({ s, d, w: _num((K.toWeight || C.townWeight)[s.type], 1) * holy / Math.sqrt(d) });
        }
        const dest = RoadTraffic._pickWeighted(cands, c => c.w);
        if (!dest) return false;
        const to = dest.s;
        const route = MerchantCaravans.route(world, origin, to, false);
        if (!route || route.length < 6) return false;
        const rs = RoadTraffic.roadStats(world, route);
        if (Utils.random() >= RoadTraffic.roadFactor(K, rs)) return false;
        // A trade kind loads what the origin can spare and the destination lacks; nothing worth carrying, no trip
        let load = null;
        if (Array.isArray(K.goods) && K.goods.length) {
            load = RoadTraffic._chooseLoad(world, K, origin, to);
            if (!load) return false;
        }
        const people = Utils.randInt(...(_range(K.people, [1, 1])));
        const unit = RoadTraffic._make(world, st, kind.id, K, origin, to, route, rs, people, load, day);
        if (!unit) return false;
        if (warm) {
            // Already part of the way: a share of the route behind it
            const last = route.length / 2 - 1;
            const at = Math.min(last - 1, Math.max(0, Math.floor(Utils.random() * last)));
            unit.step = at;
            unit.q = route[at * 2];
            unit.r = route[at * 2 + 1];
            unit.departed = day - Math.round(at / Math.max(1, unit.speed));
        }
        outCount.set(`${origin.q},${origin.r}`, (outCount.get(`${origin.q},${origin.r}`) || 0) + 1);
        return true;
    },

    /** What a carter, peddler or drover takes: the good with the widest gap between the two markets, as much as the origin has to spare. */
    _chooseLoad(world, K, from, to) {
        const L = K.load || {};
        const tf = world.getTile(from.q, from.r), tt = world.getTile(to.q, to.r);
        const minSurplus = _num(RoadTraffic.config().spawn.minSurplus, 2);
        let best = null;
        for (const id of K.goods) {
            if (!SettlementMarket.tracks(id)) continue;
            const spare = SettlementMarket.available(from, id) - SettlementMarket.target(from, id) * 0.75;
            if (spare < minSurplus) continue;
            // (the destination must lack it: stocked under its target)
            const want = SettlementMarket.target(to, id) * 1.0 - SettlementMarket.stock(to, id);
            if (want < minSurplus) continue;
            const base = _num(_goodDef(id).basePrice, 10);
            const vf = SettlementMarket.value(world, from, tf, id, base) || base;
            const vt = SettlementMarket.value(world, to, tt, id, base) || base;
            if (!(vt > vf * 1.05)) continue;
            const maxByValue = Math.floor(_num(L.maxValue, 200) / Math.max(1, vf));
            const qty = Math.floor(Math.min(spare, want, _num(L.maxQty, 10), maxByValue));
            if (qty < 1) continue;
            const score = (vt - vf) * qty;
            if (!best || score > best.score || (score === best.score && id < best.id)) best = { id, qty, vf, vt, score };
        }
        return best;
    },

    _make(world, st, kindId, K, from, to, route, rs, people, load, day) {
        // The party: drawn out of the origin (it sends what it can spare)
        const proto = Object.assign(Object.create(WorldUnit.prototype), { population: people, strength: 0, inventory: {}, q: from.q, r: from.r });
        if (UnitCrews.draw(world, proto, from, { goods: false }) < 1) return null;
        const n = proto.population;
        // The road money: out of the origin's purse (it goes back there)
        const perHead = _range(K.purse, [0, 0]);
        let purse = 0;
        const want = Math.round(n * (perHead[0] + Utils.random() * (perHead[1] - perHead[0])));
        if (want > 0) purse = Economy.drawTown(from, want);
        // The pack: out of the origin's stalls
        const inv = {};
        const prices = {};
        let value = 0;
        let main = null;
        if (load) {
            const got = Math.floor(SettlementMarket.take(from, load.id, load.qty));
            if (got < 1) {
                // (nothing to carry after all: the people go home, the purse is paid back)
                from.population = _num(from.population) + n;
                Economy.payTown(from, purse);
                return null;
            }
            inv[load.id] = got;
            prices[load.id] = [_round2(load.vf), _round2(load.vt)];
            value = Math.round(got * load.vf);
            main = load.id;
        }
        st.seq++;
        const g = main ? _goodDef(main) : null;
        const sea = false;
        const unit = Object.assign(Object.create(WorldUnit.prototype), {
            type: 'road_folk',
            kind: kindId,
            id: `road_${st.seq}`,
            name: String(K.name || 'Travellers').replace('{good}', g ? g.name : 'Goods'),
            icon: K.icon || '🚶',
            glyph: K.glyph || 'person',
            metal: K.metal || 'common',
            ambient: true,
            q: from.q, r: from.r, sourceQ: from.q, sourceR: from.r, targetQ: to.q, targetR: to.r,
            path: [], route: sea ? [] : route, step: 0,
            speed: Math.max(1, Math.round(_num(K.speed, 2))),
            destroyed: false, age: 0, maxAge: 1e9,
            population: n,
            strength: Math.max(1, Math.round(n * (K.glyph === 'banner' ? 2 : 1))),
            inventory: inv, mainGood: main, prices, value,
            purse: Utils.cents(purse),
            fromName: from.name || 'a town', toName: to.name || 'a town',
            kingdomId: from.kingdom != null ? from.kingdom : null,
            departed: day,
            roadShare: Math.round(rs.share * 100) / 100,
        });
        unit.crew = n;
        unit.crewFrom = { q: from.q, r: from.r };
        // (the pack is the stalls': what is not sold goes back to a market, UnitCrews.settle)
        unit.packFrom = true;
        world.units.push(unit);
        st.stats.spawned++;
        st.stats.kinds[kindId] = _num(st.stats.kinds[kindId]) + 1;
        return unit;
    },

    // ──────────── THE PLAYER ────────────

    find(world, unitId) {
        return ((world && world.units) || []).find(u => u && u.id === unitId && !u.destroyed && u.type === 'road_folk') || null;
    },

    /** Travellers the player can meet (within a hex), nearest first, at most `limit`. */
    meetable(player, world, limit = 2) {
        if (!player || !Number.isFinite(player.q) || !world) return [];
        const near = [];
        for (const u of world.units || []) {
            if (!u || u.destroyed || u.type !== 'road_folk') continue;
            const d = _dist(world, player.q, player.r, u.q, u.r);
            if (d <= 1) near.push({ u, d });
        }
        near.sort((a, b) => a.d - b.d || (a.u.id < b.u.id ? -1 : 1));
        return near.slice(0, limit).map(e => e.u);
    },

    _within(player, world, u) {
        return !!(player && u && Number.isFinite(player.q) && _dist(world, player.q, player.r, u.q, u.r) <= 1);
    },

    progress(u) {
        const last = Array.isArray(u && u.route) ? u.route.length / 2 - 1 : 0;
        return last > 0 ? Math.max(0, Math.min(1, _num(u.step) / last)) : 0;
    },

    /** One line about the party: who, from where to where, carrying what. */
    describe(u) {
        if (!u) return '';
        const goods = Object.entries(u.inventory || {}).map(([id, q]) => `${Math.floor(q)} ${_goodDef(id).name.toLowerCase()}`).join(', ');
        const people = Math.max(1, Math.floor(_num(u.population)));
        return `${u.fromName} → ${u.toName} · ${people} ${people === 1 ? 'traveller' : 'travellers'}${goods ? ` · ${goods}` : ''}`;
    },

    /** What a party says when hailed (a line of news, kept by the party's id so it does not change on a second hail). */
    talk(u) {
        const K = RoadTraffic.config().kinds[u && u.kind] || {};
        const good = u && u.mainGood ? _goodDef(u.mainGood).name.toLowerCase() : 'goods';
        const road = ['sound enough', 'muddy in places', 'quiet', 'busier than it was', 'rutted, but passable'][_hash(`${u && u.id}:road`) % 5];
        return String(K.talk || 'Good day, traveller.').replace('{good}', good).replace('{from}', (u && u.fromName) || 'home').replace('{to}', (u && u.toName) || 'town').replace('{road}', road);
    },

    /** The pack's offer: [{ id, name, icon, qty, buy }] (a peddler's or carter's goods at a price between the two markets, a little over). */
    offers(u) {
        const out = [];
        for (const [id, q] of Object.entries((u && u.inventory) || {})) {
            const n = Math.floor(_num(q));
            if (!(n > 0)) continue;
            const p = u.prices && u.prices[id];
            const price = Array.isArray(p) ? p[0] + (p[1] - p[0]) * RoadTraffic.progress(u) : _num(_goodDef(id).basePrice, 10);
            const g = _goodDef(id);
            out.push({ id, name: g.name, icon: g.icon, qty: n, buy: Math.max(1, Math.ceil(price * 1.1)) });
        }
        return out.sort((a, b) => (a.id < b.id ? -1 : 1));
    },

    /** Buy from a party's pack (what is bought never reaches the destination's stalls; the coin joins their purse). */
    buy(player, world, unitId, goodId, qty = 1) {
        const u = RoadTraffic.find(world, unitId);
        if (!u || !RoadTraffic._within(player, world, u)) return { success: false, reason: 'They have gone on.' };
        const n = Math.floor(_num(qty));
        const offer = RoadTraffic.offers(u).find(o => o.id === goodId);
        if (!offer || !(n > 0) || offer.qty < n) return { success: false, reason: 'They do not carry that many.' };
        const cost = offer.buy * n;
        if (_num(player.gold) < cost) return { success: false, reason: `You need ${Utils.formatGold(cost)} gold.` };
        const add = PlayerInventory.addItem(player, goodId, n);
        if (!add || !add.success) return { success: false, reason: PlayerInventory.fullMessage(player) };
        player.gold = _num(player.gold) - cost;
        u.inventory[goodId] = _num(u.inventory[goodId]) - n;
        if (!(u.inventory[goodId] > 0)) delete u.inventory[goodId];
        u.purse = Utils.cents(_num(u.purse) + cost);
        PriceKnowledge.recordBuy(player, { name: u.name || 'a traveller' }, goodId, n, cost, 'caravanTrade');
        return { success: true, cost, qty: n };
    },
};
