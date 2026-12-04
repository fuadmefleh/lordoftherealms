// ============================================
// InnerMap — the road across an open hex, and the people on it
// ============================================
// An open hex the world's road runs through (tile.hasRoad) carries that road
// across its map (world/roadFolk.js plans it: gates on the edges, a hub near the
// middle, a wandering line between, widened by the road's tier) — laid on the
// bare map before the grass, the water and the scatter, so the grass edges meet
// it, a river is bridged (or forded) where it crosses and no tree grows in it.
//
// Wayfarers walk it, both ways: pedlars, pilgrims, farm hands, carters with a
// handcart or a horse cart, wagoners, drovers with their flock, couriers, the
// road wardens, a lord's party (data/roadFolk.json). Who is on it on a given
// day is a hash of the world seed, the hex and the day; how many by the road's
// tier, a town's nearness, the hour, the weather and the season. They come in
// by a gate far enough from the player not to pop into view, walk the road to
// another gate and are gone; those on it when the map is entered stand along
// it, none in sight. They are talkable travellers (their title and ends shown
// on the map and in the talk: systems/npcKnowledge.js roadGreeting reads
// npc._way). What they carry is flavour; nothing is paid from nowhere.
//
// The carts and a drover's flock are drawn and driven by the UI layer
// (ui/innerMapRoadFolk.js reads InnerMap._rfCartQueue); a town's gates see
// travellers come in off the road (the town's own travellers take them from
// there) and, now and then, a cart roll through.
//
// Draws only from hashes and Utils (never Math.random).

import { InnerMap } from './_ref.js';
import { Utils, Cultures, Characters } from './_imports.js';
import { RoadFolk, frac } from '../roadFolk.js';
import { NpcKnowledge } from '../../systems/npcKnowledge.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _cheb = (a, b) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r));
const FACE = { up: 0, left: 1, down: 2, right: 3 };

Object.assign(InnerMap, {
    // ──────────── LAYING THE ROAD ────────────

    /** Lay the world road across a freshly made open-hex map (generate() calls this before the grass). */
    _layWildRoad(tiles, worldTile, worldQ, worldR, world) {
        if (!world || !worldTile || worldTile.settlement || !worldTile.hasRoad || !RoadFolk.config().enabled) return;
        if (worldTile.terrain && worldTile.terrain.passable === false) return;
        const H = tiles.length, W = H ? tiles[0].length : 0;
        const plan = RoadFolk.plan(world, worldTile, W, H);
        if (!plan) return;
        const cover = RoadFolk.cover(plan.arms, plan.tier, W, H);
        for (const k of cover) {
            const q = k % W, r = (k - q) / W;
            const t = tiles[r] && tiles[r][q];
            if (!t || t.building || t.customBuilding) continue;
            t.isRoad = true;
            t._wildRoad = plan.tier;
            t.subTerrain = { ...t.subTerrain, id: 'dirt', name: 'Road', color: '#8b7355', passable: true };
            t.baseTerrain = 'dirt';
        }
        // (the line itself, for the walkers: the tiles array is dropped by a save, so it is worked out again on entry)
        tiles._wildRoad = { tier: plan.tier };
    },

    // ──────────── ON ENTERING A MAP ────────────

    /** The map just entered: the road folk's state (open hex: its road; a town: its gates). */
    _roadFolkEnter(game, worldTile, worldQ, worldR) {
        this._rf = null;
        const world = game && game.world;
        if (!world || !worldTile || !RoadFolk.config().enabled || (worldTile.terrain && worldTile.terrain.passable === false)) return;
        const W = this.width, H = this.height;
        const rf = { world, wq: worldQ, wr: worldR, tile: worldTile, day: Math.floor(_num(world.day, 0)), slot: 0, t: 3, tt: 0, nextId: 1000, herds: [], paths: {}, town: !!worldTile.settlement };
        if (worldTile.settlement) {
            // The town's gates: the road cells on the edge of its map
            rf.gates = this._rfTownGates();
            if (!rf.gates.length) return;
            rf.tier = 'road';
            rf.near = false;
            this._rf = rf;
            return;
        }
        if (!worldTile.hasRoad) return;
        const plan = RoadFolk.plan(world, worldTile, W, H);
        if (!plan || plan.arms.length < 2) return;
        // (a hex generated before the roads were laid, or one the road has left, carries none: no one walks the grass)
        let on = 0, all = 0;
        for (const arm of plan.arms) for (const c of arm.cells) { all++; const t = this.tiles[c.r] && this.tiles[c.r][c.q]; if (t && t.isRoad) on++; }
        if (!all || on / all < 0.6) return;
        rf.plan = plan;
        rf.tier = plan.tier;
        rf.ends = this._rfEnds(world, worldQ, worldR, plan);
        rf.near = plan.arms.some(a => a.gate.town) || this._rfTownNear(world, worldQ, worldR);
        this._rf = rf;
        // Those already on the road, none in sight
        const n = RoadFolk.wanted(this._rfTarget(), `${rf.day}|${worldQ},${worldR}|init`);
        for (let i = 0; i < n; i++) this._rfSpawn({ initial: true, i });
    },

    /** Is a town within two hexes? (the road near it is busier) */
    _rfTownNear(world, q, r) {
        for (const side of [0, 1, 2, 3, 4, 5]) {
            const n = RoadFolk.neighbour(world, q, r, side);
            const nt = n && world.getTile(n.q, n.r);
            if (nt && nt.settlement) return true;
        }
        return false;
    },

    /** The towns at the ends of each arm of the road: names (and their cultures), by the first hex each leads out by. */
    _rfEnds(world, wq, wr, plan) {
        let found = [];
        try { found = (NpcKnowledge.roadEnds(world, wq, wr).ends || []); } catch { found = []; }
        const byFirst = new Map(found.map(f => [f.first, f]));
        return plan.arms.map(a => {
            const key = `${a.gate.to.q},${a.gate.to.r}`;
            const f = byFirst.get(key) || (a.gate.town ? { name: a.gate.town.name } : null);
            const tn = a.gate.town || null;
            return { name: f ? f.name : null, culture: tn ? tn.culture : null };
        });
    },

    /** The hour's target for the road here (whole number with its chance of one more is RoadFolk.wanted's). */
    _rfTarget() {
        const rf = this._rf;
        if (!rf) return 0;
        const w = this.weather && this.weather.type;
        return RoadFolk.target({
            tier: rf.tier, nearTown: rf.near, townGate: rf.town, hour: _num(this.timeOfDay, 12) % 24,
            weather: w, season: String(this.season || (rf.world && rf.world.season) || '').toLowerCase(),
        });
    },

    // ──────────── THE WAY, AS WALKED ────────────

    /** Can a walker take (q, r)? */
    _rfOk(c) {
        const t = this.tiles[c.r] && this.tiles[c.r][c.q];
        return !!(t && t.subTerrain && t.subTerrain.passable && !t.building && !t.customBuilding && !t.customObject && !t.customObjectPart);
    },

    /** The path from arm i to arm j over the hub, with anything in the road gone round (cached). */
    _rfPath(i, j) {
        const rf = this._rf;
        const key = `${i}>${j}`;
        if (rf.paths[key] !== undefined) return rf.paths[key];
        let cells = RoadFolk.through(rf.plan.arms[i], rf.plan.arms[j]);
        // Bad stretches (a crag, a roadhouse, a fallen tree on the road) are gone round by the pathfinder
        const out = [];
        let k = 0;
        let ok = true;
        while (k < cells.length) {
            if (this._rfOk(cells[k])) { out.push(cells[k]); k++; continue; }
            const before = out[out.length - 1];
            let m = k;
            while (m < cells.length && !this._rfOk(cells[m])) m++;
            const after = cells[m];
            if (!before || !after) { ok = false; break; }
            const detour = this._findPath(before.q, before.r, after.q, after.r);
            if (!detour || detour.length < 2 || detour.length > 60) { ok = false; break; }
            for (const c of detour.slice(1, -1)) out.push({ q: c.q, r: c.r });
            k = m;
        }
        cells = ok ? RoadFolk._trimLoop(out) : null;
        rf.paths[key] = cells && cells.length > 8 ? cells : null;
        return rf.paths[key];
    },

    /** Two arms to walk between, by a hash. */
    _rfPair(key) {
        const n = this._rf.plan.arms.length;
        const i = Math.floor(frac(key, 'from') * n) % n;
        const j = (i + 1 + Math.floor(frac(key, 'to') * (n - 1))) % n;
        return [i, j];
    },

    // ──────────── SPAWNING ────────────

    /** Someone onto the road: at a gate (late arrival) or along it (`initial`, out of sight of the player). */
    _rfSpawn(o = {}) {
        const rf = this._rf;
        if (!rf) return false;
        if (rf.town) return this._rfTownSpawn(o);
        const world = rf.world;
        const slot = rf.slot++;
        const key0 = `${rf.day}|${rf.wq},${rf.wr}|${slot}`;
        const [i, j] = this._rfPair(key0);
        const path = this._rfPath(i, j);
        if (!path) return false;
        const C = RoadFolk.config();
        const from = rf.ends[i] || {}, to = rf.ends[j] || {};
        const spec = RoadFolk.wayfarer(world, rf.tile, rf.day, slot, { tier: rf.tier, nearTown: rf.near, hour: _num(this.timeOfDay, 12) % 24, from: from.name, to: to.name });
        if (!spec) return false;
        const me = { q: this.playerInnerQ, r: this.playerInnerR };
        // Where along the path
        let idx = 0;
        const lead = Math.max(3, spec.partySize ? 3 + spec.partySize * 2 : 3, spec.animalCount ? 3 + spec.animalCount : 0);
        if (o.initial) {
            const far = _num(C.spawn.initialFromPlayer, 18);
            idx = -1;
            for (let a = 0; a < 8 && idx < 0; a++) {
                const cand = lead + Math.floor(frac(key0, 'at', a) * Math.max(1, path.length - lead - 3));
                if (_cheb(path[cand], me) >= far) idx = cand;
            }
            if (idx < 0) return false;
        } else {
            idx = lead;
            if (_cheb(path[0], me) < _num(C.spawn.minFromPlayer, 24)) return false;
            // (a cart or flock needs the room on the map's edge to stand in)
        }
        // Nothing standing on the spot
        if (this.npcs.some(n => n._way && n.state !== 'gone' && n.q === path[idx].q && n.r === path[idx].r)) return false;
        const cartKind = spec.def.cart || null;
        if (cartKind && (this._rfCartCount() >= _num(C.spawn.maxCarts, 3))) return false;
        if (spec.animalCount && (this.animals || []).filter(a => a.roadHerd != null).length + spec.animalCount > _num(C.spawn.maxAnimals, 10)) return false;
        const lead1 = this._rfMakeWayfarer(spec, path, idx, { from, to, culture: from.culture || to.culture, key: key0 });
        if (!lead1) return false;
        // A party walks behind the one in front
        for (let m = 1; m <= spec.partySize; m++) {
            const mi = Math.max(0, idx - m * 2);
            const pspec = { ...spec, def: { ...spec.def, type: spec.def.party.type, cart: null, animals: null }, title: spec.def.party.type === 'guard' ? 'guard of the party' : spec.title, line: null, partySize: 0, animalCount: 0, animal: null, key: `${spec.key}|m${m}` };
            if (spec.kind === 'patrol') pspec.title = 'road warden';
            this._rfMakeWayfarer(pspec, path, mi, { from, to, culture: from.culture || to.culture, key: `${key0}|m${m}`, follower: true });
        }
        // A drover's flock behind him
        if (spec.animalCount) this._rfMakeHerd(lead1, spec, path, idx);
        return true;
    },

    _rfCartCount() {
        return this.npcs.filter(n => n._way && n._way.cart && n.state !== 'gone').length;
    },

    /** One wayfarer on the road at path index `idx` going along `path` to its end. */
    _rfMakeWayfarer(spec, path, idx, o) {
        const rf = this._rf;
        const type = spec.def.type || 'traveler';
        const id = rf.nextId++;
        let seed = (Utils.hashStr(`${o.key}|npc`) >>> 0) || 1;
        const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        const npc = this._makeNpc(type, id, rng);
        if (!npc) return null;
        npc.id = id;
        const names = this._rfNames(spec.gender, o.culture);
        const full = names ? names[Math.floor(frac(o.key, 'name') * names.length) % names.length] : this.NPC_FIRST_NAMES[Math.floor(frac(o.key, 'name') * this.NPC_FIRST_NAMES.length) % this.NPC_FIRST_NAMES.length];
        npc.name = String(full).split(' ')[0];
        npc.fullName = full;
        npc.gender = spec.gender;
        npc.preset = null;
        npc.roleTitle = spec.title;
        npc.speed = spec.speed;
        npc.age = 22 + Math.floor(frac(o.key, 'age') * 36);
        npc.visitsLeft = 99;
        npc.departing = true;
        npc.q = npc.prevQ = npc.targetQ = path[idx].q;
        npc.r = npc.prevR = npc.targetR = path[idx].r;
        npc.idleTimer = 0;
        npc.path = path.slice(idx + 1);
        npc.pathIndex = 0;
        npc.moveProgress = 0;
        npc.state = npc.path.length ? 'walking' : 'gone';
        const first = path[Math.min(path.length - 1, idx + 1)];
        npc.facing = RoadFolk_face(path[idx], first);
        npc._way = { kind: spec.kind, from: o.from && o.from.name, to: o.to && o.to.name, goods: spec.goods, line: spec.line, full: path, cart: spec.def.cart || null, follower: !!o.follower, said: false };
        // (no shop to sell from unless the type has one: nothing is handed over that is not theirs)
        this.npcs.push(npc);
        if (spec.def.cart) this._rfQueueCart(npc, spec.def.cart, path, idx);
        return npc;
    },

    /** A cart for the UI layer (ui/innerMapRoadFolk.js) to put on the road behind `npc`. */
    _rfQueueCart(npc, kind, path, idx) {
        const q = this._rfCartQueue || (this._rfCartQueue = []);
        q.push({ npc, kind, path, idx, tiles: this.tiles });
        // (walked by the cart's wheels, not by the walk)
        npc.path = null;
        npc.state = 'idle';
    },

    /** First names for the culture (both genders, `gender` first), or null. */
    _rfNames(gender, culture) {
        if (!culture || !Cultures || !Characters) return null;
        const pools = Characters.FIRST_NAMES;
        const list = Cultures.firstNames(culture, gender, pools) || [];
        return list.length ? list : null;
    },

    /** A flock of the drover's: livestock walking his trail. */
    _rfMakeHerd(npc, spec, path, idx) {
        const cfg = this.animalConfig();
        if (!this.animalSpecies(spec.animal, cfg)) return;
        const herd = { npc, trail: path.slice(Math.max(0, idx - 12), idx + 1).map(c => ({ q: c.q, r: c.r })), animals: [], done: false };
        for (let k = 0; k < spec.animalCount; k++) {
            const ti = herd.trail.length - 1 - (2 + k * 2);
            if (ti < 0) break;
            const c = herd.trail[ti];
            const a = this._makeAnimal({ id: `rf${npc.id}-${k}`, species: spec.animal, herd: `rf:${npc.id}`, q: c.q, r: c.r, livestock: true, owner: { name: npc.fullName || npc.name } }, cfg);
            a.roadHerd = npc.id;
            a._ti = ti;
            a.state = 'graze';
            (this.animals || (this.animals = [])).push(a);
            herd.animals.push(a);
        }
        this._rf.herds.push(herd);
    },

    // ──────────── EACH FRAME ────────────

    /** Called from updateNPCs: new arrivals by the hour's target, the flocks on their trails, a word in passing. */
    _rfUpdate(dt) {
        const rf = this._rf;
        if (!rf) return;
        if (rf.tiles && rf.tiles !== this.tiles) { this._rf = null; return; }
        rf.tiles = this.tiles;
        const C = RoadFolk.config();
        // The flocks
        if (rf.herds.length) this._rfHerds(dt);
        // Arrivals
        rf.t -= dt;
        if (rf.t <= 0) {
            const active = this.npcs.filter(n => n._way && !n._way.follower && n.state !== 'gone').length;
            const hourKey = `${rf.day}|${rf.wq},${rf.wr}|${Math.floor(_num(this.timeOfDay, 12))}|n`;
            const want = RoadFolk.wanted(this._rfTarget(), hourKey);
            let wait = 3;
            if (active < want) {
                const ok = this._rfSpawn({});
                const g = rf.town ? C.spawn.townEverySecs : C.spawn.everySecs;
                wait = ok ? _num(g[0], 4) + Utils.random() * (_num(g[1], 11) - _num(g[0], 4)) : 2.5;
            } else wait = 4;
            rf.t = wait;
        }
        // A word in passing
        rf.tt -= dt;
        if (rf.tt <= 0) {
            rf.tt = 0.8;
            if (this._sceneSay && C.passing.length) {
                for (const n of this.npcs) {
                    const w = n._way;
                    if (!w || w.said || n.state === 'gone' || n.state === 'dialog' || w.follower) continue;
                    if (_cheb(n, { q: this.playerInnerQ, r: this.playerInnerR }) > 4) continue;
                    w.said = true;
                    if (frac(n.uid || n.id, 'pass', rf.day) < 0.55) this._sceneSay(n, C.passing[Math.floor(frac(n.id, 'pl') * C.passing.length) % C.passing.length]);
                }
            }
        }
    },

    /** A wayfarer whose talk is over (or who was stopped) goes on along the road. @returns {boolean} resumed */
    _wayResume(npc) {
        const w = npc._way;
        if (!w || !w.full || npc._cartDriver) return false;
        let at = -1;
        for (let i = 0; i < w.full.length; i++) if (w.full[i].q === npc.q && w.full[i].r === npc.r) { at = i; break; }
        if (at < 0) {
            // (shoved off the line: back to the nearest cell)
            let best = Infinity;
            for (let i = 0; i < w.full.length; i++) { const d = Math.abs(w.full[i].q - npc.q) + Math.abs(w.full[i].r - npc.r); if (d < best) { best = d; at = i; } }
            if (at < 0 || best > 6) { npc.state = 'gone'; return true; }
            const back = this._findPath(npc.q, npc.r, w.full[at].q, w.full[at].r);
            if (!back || back.length < 2) { npc.state = 'gone'; return true; }
            npc.path = back.slice(1).concat(w.full.slice(at + 1));
        } else {
            npc.path = w.full.slice(at + 1);
        }
        if (!npc.path.length) { npc.state = 'gone'; return true; }
        npc.pathIndex = 0;
        npc.moveProgress = 0;
        npc.prevQ = npc.q;
        npc.prevR = npc.r;
        npc.state = 'walking';
        return true;
    },

    /** The drovers' flocks follow the drover's trail, a tile at a time. */
    _rfHerds(dt) {
        const rf = this._rf;
        for (let h = rf.herds.length - 1; h >= 0; h--) {
            const herd = rf.herds[h];
            const d = herd.npc;
            if (d.state === 'gone') herd.done = true;
            else {
                const last = herd.trail[herd.trail.length - 1];
                if (!last || last.q !== d.q || last.r !== d.r) herd.trail.push({ q: d.q, r: d.r });
            }
            for (let k = herd.animals.length - 1; k >= 0; k--) {
                const a = herd.animals[k];
                if (a.state === 'dead') { herd.animals.splice(k, 1); continue; }
                const goal = herd.done ? herd.trail.length - 1 : herd.trail.length - 1 - (2 + k * 2);
                if (a.next) {
                    a.animT += dt;
                    a.progress += dt * Math.max(0.9, _num(d.speed, 0.4) * 2.1);
                    if (a.progress >= 1) { a.q = a.next.q; a.r = a.next.r; a.next = null; a.progress = 0; }
                } else if (a._ti < goal) {
                    const nx = herd.trail[a._ti + 1];
                    a._ti++;
                    if (nx.q !== a.q || nx.r !== a.r) {
                        const dq = nx.q - a.q, dr = nx.r - a.r;
                        a.facing = Math.abs(dq) >= Math.abs(dr) ? (dq >= 0 ? 'right' : 'left') : (dr >= 0 ? 'down' : 'up');
                        a.next = { q: nx.q, r: nx.r };
                        a.progress = 0;
                    }
                } else if (herd.done && a._ti >= herd.trail.length - 1) {
                    // (at the gate: on down the road)
                    this.removeAnimal(a);
                    herd.animals.splice(k, 1);
                }
            }
            if (herd.done && !herd.animals.length) rf.herds.splice(h, 1);
        }
    },

    // ──────────── A TOWN'S GATES ────────────

    /** The road cells on the edge of a town's map: [{ q, r }]. */
    _rfTownGates() {
        const W = this.width, H = this.height, out = [];
        const ok = (q, r) => { const t = this.tiles[r] && this.tiles[r][q]; return !!(t && t.isRoad && t.subTerrain && t.subTerrain.passable && !t._wet); };
        for (let q = 0; q < W; q++) { if (ok(q, 0)) out.push({ q, r: 0 }); if (ok(q, H - 1)) out.push({ q, r: H - 1 }); }
        for (let r = 1; r < H - 1; r++) { if (ok(0, r)) out.push({ q: 0, r }); if (ok(W - 1, r)) out.push({ q: W - 1, r }); }
        return out;
    },

    /** A traveller in at a town's gate (the town's own travellers take them on from there), now and then a cart rolling through. */
    _rfTownSpawn() {
        const rf = this._rf;
        const C = RoadFolk.config();
        const slot = rf.slot++;
        const key0 = `${rf.day}|${rf.wq},${rf.wr}|${slot}`;
        const gate = rf.gates[Math.floor(frac(key0, 'gate') * rf.gates.length) % rf.gates.length];
        const me = { q: this.playerInnerQ, r: this.playerInnerR };
        if (_cheb(gate, me) < _num(C.spawn.minFromPlayer, 24)) return false;
        const active = this.npcs.filter(n => n._way && n.state !== 'gone').length;
        if (active >= _num(C.density.townCap, 4) + 2) return false;
        if (this.npcs.some(n => n.q === gate.q && n.r === gate.r && n.state !== 'gone')) return false;
        const settlement = rf.tile.settlement;
        const only = C.town.arrivalKinds;
        const spec = RoadFolk.wayfarer(rf.world, rf.tile, rf.day, slot, { tier: 'road', nearTown: true, hour: _num(this.timeOfDay, 12) % 24, from: 'the road', to: settlement.name, only });
        if (!spec) return false;
        // A cart through the town, gate to another gate (carts are the UI layer's)
        if (spec.def.cart) {
            if (this._rfCartCount() >= 1 || rf.gates.length < 2) return false;
            const far = rf.gates.filter(g => _cheb(g, gate) > 40);
            const dest = far[Math.floor(frac(key0, 'dest') * far.length) % far.length || 0];
            if (!dest) return false;
            const p = this._findPath(gate.q, gate.r, dest.q, dest.r);
            if (!p || p.length < 12) return false;
            const cells = p.map(c => ({ q: c.q, r: c.r }));
            return !!this._rfMakeWayfarer(spec, cells, 3, { from: { name: null }, to: { name: null }, culture: settlement.culture, key: key0 });
        }
        // A foot traveller: the town's own traveller from the gate on
        const [lo, hi] = C.town.visitsLeft;
        const npc = this._rfMakeWayfarer({ ...spec, def: { ...spec.def, type: 'traveler', animals: null, party: null }, partySize: 0, animalCount: 0 },
            [{ q: gate.q, r: gate.r }, { q: gate.q, r: gate.r }], 0, { from: { name: null }, to: { name: settlement.name }, culture: settlement.culture, key: key0 });
        if (!npc) return false;
        npc.departing = false;
        npc.path = null;
        npc.state = 'idle';
        npc.idleTimer = 0.2;
        npc.visitsLeft = Math.round(_num(lo, 1) + (_num(hi, 3) - _num(lo, 1)) * frac(key0, 'visits'));
        npc._way.full = null;
        npc._way.town = true;
        return true;
    },
});

/** The facing (0 up, 1 left, 2 down, 3 right) of a step from a to b. */
function RoadFolk_face(a, b) {
    if (!a || !b) return FACE.down;
    const dq = b.q - a.q, dr = b.r - a.r;
    if (Math.abs(dq) >= Math.abs(dr)) return dq >= 0 ? FACE.right : FACE.left;
    return dr >= 0 ? FACE.down : FACE.up;
}
