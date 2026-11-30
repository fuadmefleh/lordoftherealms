// ============================================
// NATURE LORE — the journal of what you have learned of the wild
// ============================================
// The player's side of the wilderness ecology (world/ecology.js; tuning in
// data/ecology.json). What you learn by doing — a plant picked, a track read,
// a fish landed, a beast brought down — goes into the nature journal
// (player.natureLore); the journal's size is the naturalist's rank, and the
// rank unlocks the finer reading of sign, the eye for plants, bait lore and
// the eye for a trophy.
//
//   plants   the Foraging level, the plants you know and the rank give the
//            "eye": the chance to tell the death cap from the field mushroom.
//            An unlearned forager can pick a look-alike — and learns by the
//            sickness (the journal then knows it, and the mistake comes half
//            as often).
//   forage   what is found follows the season (berries in summer and autumn,
//            mushrooms after the rains, honey in summer, eggs in spring, none
//            of it in winter) and the land's stock, which each find lowers.
//   hunting  a kill's meat and pelt follow the beast's age, whether it was
//            clean or wounded and run down, and the rut; a prime, clean kill
//            of a big beast is a trophy. Blood draws predators.
//   fishing  a catch follows the water (sea, river, lake), the season (the
//            salmon run), the hour, the bait, and the water's stock; a heavy
//            fish is a trophy.
//
// Domain rules: the player and world are parameters; randomness is Utils.

import { Utils } from '../core/utils.js';
import { Ecology } from '../world/ecology.js';
import { PracticeSkills } from '../systems/practiceSkills.js';
import { CraftDepth } from './craftDepth.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _fmt = (s, v = {}) => String(s == null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (v[k] === undefined || v[k] === null ? m : String(v[k])));

const MEAT_ITEMS = ['game_meat', 'meat', 'venison'];
const HIDE_ITEMS = ['pelts', 'hide', 'bear_pelt', 'sinew'];

export const NatureLore = {
    cfg() { return Ecology.cfg(); },

    // ── The journal ──────────────────────────────

    lore(player, make = true) {
        if (!player) return null;
        if (!player.natureLore || typeof player.natureLore !== 'object') {
            if (!make) return null;
            player.natureLore = { plants: {}, lookalikes: {}, animals: {}, fish: {}, trophies: [], signs: 0 };
        }
        const L = player.natureLore;
        for (const k of ['plants', 'lookalikes', 'animals', 'fish']) if (!L[k] || typeof L[k] !== 'object') L[k] = {};
        if (!Array.isArray(L.trophies)) L.trophies = [];
        return L;
    },

    /** Entries in the journal: plants, look-alikes, beasts, fish known, and the trophies. */
    entries(player) {
        const L = this.lore(player, false);
        if (!L) return 0;
        return Object.keys(L.plants).length + Object.keys(L.lookalikes).length + Object.keys(L.animals).length
            + Object.keys(L.fish).length + Math.min(6, L.trophies.length);
    },

    /** The naturalist's rank: { index, name, icon, signs, eye, bait, trophy, entries, next } */
    rank(player) {
        const ranks = this.cfg().journalRanks || [{ min: 0, name: 'Greenhorn', icon: '🌱', signs: 0, eye: 0, bait: 0, trophy: 0 }];
        const n = this.entries(player);
        let idx = 0;
        ranks.forEach((r, i) => { if (n >= _num(r.min)) idx = i; });
        const next = ranks[idx + 1] || null;
        return { ...ranks[idx], index: idx, entries: n, next: next ? { name: next.name, min: next.min, left: Math.max(0, next.min - n) } : null };
    },

    /**
     * Note a thing learned. kind: 'plants' | 'lookalikes' | 'animals' | 'fish'. `extra` merged in.
     * → { isNew, count, text } (text only when new, and a rank-up said when it comes).
     */
    learn(player, kind, id, extra = {}, day = 0) {
        const L = this.lore(player);
        if (!L || !id || !L[kind]) return { isNew: false, count: 0, text: null };
        const before = this.rank(player);
        const cur = L[kind][id];
        const isNew = !cur;
        const rec = cur || (L[kind][id] = { n: 0, d: day });
        rec.n = _num(rec.n) + 1;
        Object.assign(rec, extra);
        let text = null;
        const taught = kind === 'plants' ? this._herbRecipes(player, id, rec.n) : [];
        if (isNew) {
            const names = this._name(kind, id);
            text = _fmt((this.cfg().words || {}).newEntry, { name: names });
            const after = this.rank(player);
            if (after.index > before.index) text += ` ${_fmt((this.cfg().words || {}).rankUp, { icon: after.icon, rank: after.name })}`;
        }
        if (taught.length) text = `${text ? `${text} ` : ''}Your herb lore teaches you: ${taught.join(', ')}.`;
        return { isNew, count: rec.n, text };
    },

    /** Recipes the journal teaches once a plant has been found often enough (data herbLore.unlocks) → their names. */
    _herbRecipes(player, plant, n) {
        const out = [];
        for (const u of (this.cfg().herbLore || {}).unlocks || []) {
            if (u.plant !== plant || n < _num(u.n, 1)) continue;
            const r = CraftDepth.learn(player, u.recipe, 'lore');
            if (r && r.ok && r.recipe) out.push(r.recipe.label || u.recipe);
        }
        return out;
    },

    /**
     * What herb lore adds to a healing recipe: { score (the grade roll), fail (less spoilage) }, both 0 for other
     * recipes. Each medicinal plant the journal knows, one found often, and each naturalist rank count.
     */
    herbCraft(player, recipe) {
        const H = this.cfg().herbLore;
        if (!H || !recipe || !(H.recipes || []).includes(recipe.id)) return { score: 0, fail: 0 };
        const L = this.lore(player, false);
        if (!L) return { score: 0, fail: 0 };
        const K = this.cfg().lore || {};
        let score = 0, fail = 0;
        for (const [id, def] of Object.entries(this.cfg().plants || {})) {
            if (!def.medicinal) continue;
            const n = _num(L.plants[id] && L.plants[id].n);
            if (n < _num(K.plantKnownAt, 2)) continue;
            score += _num((H.perKnown || {}).score); fail += _num((H.perKnown || {}).fail);
            if (n >= _num(H.masteredAt, 8)) { score += _num((H.mastered || {}).score); fail += _num((H.mastered || {}).fail); }
        }
        const ri = this.rank(player).index;
        score += ri * _num((H.perRank || {}).score); fail += ri * _num((H.perRank || {}).fail);
        return { score: Math.min(score, _num((H.cap || {}).score, 1)), fail: Math.min(fail, _num((H.cap || {}).fail, 0.1)) };
    },

    _name(kind, id) {
        const C = this.cfg();
        if (kind === 'plants') return ((C.plants || {})[id] || {}).name || id;
        if (kind === 'lookalikes') {
            for (const p of Object.values(C.plants || {})) if (p.lookalike && p.lookalike.id === id) return p.lookalike.name;
            return id;
        }
        if (kind === 'animals') return ((C.species || {})[id] || {}).name || id;
        return String(id).replace(/_/g, ' ');
    },

    // ── Plants ───────────────────────────────────

    /** The forager's eye 0..0.95: the Foraging level, the plants known, the journal's rank. */
    eye(player) {
        const K = this.cfg().lore || {};
        const L = this.lore(player, false);
        const known = L ? Object.values(L.plants).filter(p => _num(p.n) >= _num(K.plantKnownAt, 2)).length : 0;
        const lvl = _num(PracticeSkills.level(player, 'foraging'), 1);
        return _clamp((lvl - 1) * _num(K.perSkillLevel, 0.06) + known * _num(K.perKnownPlant, 0.05) + _num(this.rank(player).eye), 0, 0.95);
    },

    /** The loot table for what grows here today: the season and the land's stock scale each find; winter takes most. */
    forageTable(world, tile, table, player, day = null) {
        if (!Ecology.enabled() || !world || !tile || !Array.isArray(table)) return table;
        day = Number.isFinite(day) ? day : _num(world.day);
        const season = Ecology.seasonOf(day);
        const C = this.cfg();
        const fill = Ecology.fill(world, tile, 'forage', day);
        const stock = 0.12 + 0.88 * fill;
        const general = Ecology.seasonMult('forage', season);
        const eye = this.eye(player);
        const out = [];
        const scale = (e, key) => {
            const def = (C.plants || {})[key];
            const sm = def && def.seasons && def.seasons[season] != null ? _num(def.seasons[season]) : general;
            return { ...e, chance: _num(e.chance) * sm * stock * Math.min(1.2, 0.5 + 0.5 * Ecology.richness(tile, 'forage')), plantKey: key };
        };
        for (const e of table) out.push(scale(e, e.plant || e.item));
        for (const x of (C.extraForage || {})[Ecology.category(tile)] || []) {
            if (_num(x.needsEye) > eye) continue;
            out.push(scale(x, x.plant || x.item));
        }
        return out;
    },

    /**
     * What a foraging trip's finds come to once the ground and the forager's
     * eye have had their say. Takes the stock; a look-alike picked for the
     * real thing makes the forager ill (and teaches them); new plants go in the
     * journal. → { found (kept), notes: [string], hurt, learned: [string] }
     */
    forageOutcome(world, tile, player, found, day = null) {
        const notes = [];
        const learned = [];
        if (!Ecology.enabled() || !world || !tile || !Array.isArray(found)) return { found: found || [], notes, hurt: 0, learned };
        day = Number.isFinite(day) ? day : _num(world.day);
        const season = Ecology.seasonOf(day);
        const C = this.cfg();
        const L = this.lore(player);
        const eye = this.eye(player);
        const keep = [];
        let hurt = 0;
        for (const f of found) {
            if (!f || !f.entry || !(f.qty > 0)) { keep.push(f); continue; }
            const key = f.entry.plantKey || f.entry.plant || f.entry.item;
            const def = (C.plants || {})[key];
            if (def) Ecology.take(world, tile, 'forage', 1, { day });
            const look = def && def.lookalike;
            if (look && (look.months || []).includes(season)) {
                let p = _num(look.chance) * (1 - eye);
                if (L.lookalikes[look.id] && (C.mistake || {}).learnedHalves) p *= 0.5;
                if (Utils.random() < p) {
                    const noticed = Utils.random() < _num((C.mistake || {}).noticeBase, 0.15) + eye * 0.6;
                    const harm = noticed ? 'harmless' : (look.harm || 'sick');
                    const M = (C.mistake || {})[harm] || {};
                    const [lo, hi] = M.hp || [0, 0];
                    const dmg = hi > 0 ? Utils.randInt(lo, hi) : 0;
                    if (dmg > 0) {
                        player.health = Math.max(1, _num(player.health, 1) - dmg);
                        hurt += dmg;
                    }
                    if (_num(M.energy) > 0 && player && typeof player.modifyNeed === 'function') player.modifyNeed('energy', -_num(M.energy));
                    notes.push(_fmt(M.text, { name: look.name }) + (noticed ? '' : ` ${look.hint || ''}`.trimEnd()) + (dmg ? ` -${dmg} HP` : ''));
                    const r = this.learn(player, 'lookalikes', look.id, { harm: look.harm }, day);
                    if (r.text) learned.push(r.text);
                    continue; // the bundle is thrown away
                }
            }
            const r = this.learn(player, 'plants', key, {}, day);
            if (r.text) learned.push(r.text);
            keep.push(f);
        }
        return { found: keep, notes, hurt, learned };
    },

    // ── Hunting ──────────────────────────────────

    /** Read the ground for the hunt (Ecology.readSigns at the journal's level), and learn the beasts it shows. */
    readSigns(world, tile, player, day = null, animals = null) {
        const rk = this.rank(player);
        const res = Ecology.readSigns(world, tile, rk.signs, day, animals);
        const L = this.lore(player);
        const learned = [];
        if (rk.signs >= 1) {
            const ids = res.real ? res.species : Ecology.present(world, tile, day).slice(0, Math.round(res.abundance * 3.2)).map(p => p.id);
            for (const id of ids) {
                const r = this.learn(player, 'animals', id, {}, _num(world && world.day));
                if (r.text) learned.push(r.text);
            }
        }
        L.signs = _num(L.signs) + 1;
        return { ...res, learned };
    },

    /** The stalk's stealth: the wind in your favour or against it (added to the perk). */
    stealthBonus(world, tile, day = null, heading = null) {
        if (!Ecology.enabled() || !world || !tile) return 0;
        return Ecology.windStealth(tile.q, tile.r, Number.isFinite(day) ? day : _num(world.day), heading);
    },

    /** A quick hunt in hunted-out ground may find no quarry at all. → true when there is nothing */
    huntFindsNothing(world, tile, day = null) {
        if (!Ecology.enabled() || !world || !tile) return false;
        const H = this.cfg().huntNothing || {};
        const a = Ecology.abundance(world, tile, 'game', day);
        const below = _num(H.below, 0.3);
        if (a >= below) return false;
        return Utils.random() < _num(H.chance, 0.7) * (1 - a / below);
    },

    /** A quarry's loot table thinned by the ground: beasts the land has none of are not there. */
    huntTable(world, tile, table, day = null) {
        if (!Ecology.enabled() || !world || !tile || !Array.isArray(table)) return table;
        const a = Ecology.abundance(world, tile, 'game', day);
        const m = _clamp(0.25 + 0.75 * Math.min(1.2, a), 0.1, 1.2);
        return table.map(e => ({ ...e, chance: _num(e.chance) * m }));
    },

    /** A kill taken from the land's stock (the quick hunt, or any kill on the map). */
    killTaken(world, tile, player, animal = null, day = null) {
        if (!Ecology.enabled() || !world || !tile) return null;
        const res = Ecology.take(world, tile, 'game', 1, { day });
        const kind = Ecology.kindOf(animal);
        if (player && kind) this.learn(player, 'animals', kind, {}, _num(world.day));
        return res;
    },

    /**
     * A carcass's yield by the beast's age, how clean the kill was, the rut and
     * the butcher's skill. Meat and pelts scale; a trophy (a prime beast, a
     * clean kill) earns the finest of its antler, tusk or pelt and a line in
     * the journal. → { found, quality, notes }
     */
    carcassYield(player, animal, found, season = null) {
        const C = this.cfg().carcass || {};
        const q = Ecology.carcassQuality(animal, season);
        const lvl = _num(PracticeSkills.level(player, 'hunting'), 1);
        const skill = 1 + (lvl - 1) * _num(C.butcherSkill, 0.012) * 3;
        const notes = [];
        const scale = (n, m) => Math.floor(n * m + Utils.random());
        const trophyItems = C.trophyItems || [];
        const out = [];
        for (const f of found || []) {
            if (!f || !f.entry) continue;
            const id = f.entry.item;
            let qty = f.qty;
            if (MEAT_ITEMS.includes(id)) qty = scale(qty, q.meat * skill);
            else if (HIDE_ITEMS.includes(id)) qty = scale(qty, q.pelt * skill);
            if (qty > 0) out.push({ ...f, qty });
        }
        const rk = this.rank(player);
        const bar = _num(C.trophyAt, 1.15) - rk.trophy;
        if (q.clean && q.trophy >= bar) {
            const tr = out.find(f => trophyItems.includes(f.entry.item));
            if (tr) {
                tr.qty += 1;
                const name = ((this.cfg().species || {})[q.kind] || {}).name || (animal && animal.species) || 'beast';
                const L = this.lore(player);
                L.trophies.push({ kind: q.kind, score: q.trophy, d: 0 });
                if (L.trophies.length > 12) L.trophies.shift();
                player.renown = _num(player.renown) + 1;
                notes.push(`A fine ${q.age} ${String(name).toLowerCase()}${q.rut ? ' in the rut' : ''}, killed clean: a trophy.`);
            }
        } else if (!q.clean) {
            notes.push('The hide is torn and the meat bloodshot from the wounding.');
        } else if (q.age === 'old') notes.push('An old beast: the meat is tough.');
        else if (q.age === 'young') notes.push('A young one: little on it.');
        return { found: out, quality: q, notes };
    },

    // ── Fishing ──────────────────────────────────

    /** The best bait in the pack for a fish habit table (or null): by the multipliers in data/ecology.json. */
    chooseBait(player) {
        const inv = (player && player.inventory) || {};
        const items = ['small_fish', 'meat', 'bread', 'grain'];
        const have = items.filter(i => _num(inv[i]) >= 1);
        return have.length ? have[0] : null;
    },

    /** Use one bait from the pack. */
    useBait(player, item) {
        if (!item || !player || !player.inventory || !(_num(player.inventory[item]) >= 1)) return false;
        player.inventory[item] -= 1;
        if (player.inventory[item] <= 0) delete player.inventory[item];
        return true;
    },

    hourBand(hour) {
        if (!Number.isFinite(hour)) return null;
        for (const [band, [a, b]] of Object.entries(this.cfg().hours || {})) {
            if (a <= b ? hour >= a && hour < b : hour >= a || hour < b) return band;
        }
        return 'day';
    },

    /**
     * A cast's catch by the water. `roll()` draws a fish the angler's skill allows
     * (FoodSkills.rollFish); the ground then judges it: the right water, the right
     * season (a spawning run), the hour and the bait for that fish, else it is
     * thrown back and the line tried again (three draws a cast, then nothing bites); bare water gives
     * nothing at all. A kept fish is weighed (a heavy one is a trophy), takes from
     * the stock and goes into the journal. → the fish ({ ..., label, weightLb, trophy? }) or null.
     * ctx: { hour, bait, gear ('rod'|'net'|'spear'), day, take (default true) }
     */
    fishCast(world, tile, player, roll, ctx = {}) {
        if (!Ecology.enabled() || !world || !tile) return roll();
        const C = this.cfg();
        const day = Number.isFinite(ctx.day) ? ctx.day : _num(world.day);
        const season = Ecology.seasonOf(day);
        const water = Ecology.waterType(world, tile);
        const a = Ecology.abundance(world, tile, 'fish', day, water);
        const J = C.junkWhenBare || {};
        const below = _num(J.below, 0.3);
        if (a < below && Utils.random() < _num(J.chance, 0.65) * (1 - a / below)) return null;
        const band = this.hourBand(ctx.hour);
        const rk = this.rank(player);
        let fish = null;
        for (let i = 0; i < 3; i++) {
            fish = roll();
            if (!fish) break;
            const h = (C.fish || {})[fish.name];
            if (!h || fish.rarity === 'junk') break;
            let w = 1;
            if (Array.isArray(h.water) && !h.water.includes(water)) w *= _num(C.wrongWater, 0.15);
            w *= _num((h.seasons || {})[season], 1);
            const run = this._alias(h, water, season);
            if (run && run.run) w *= run.run;
            if (band && Array.isArray(h.hours) && h.hours.length) w *= h.hours.includes(band) ? _num(C.hourBonus, 1.35) : _num(C.hourPenalty, 0.8);
            if (ctx.bait && h.baits && h.baits[ctx.bait]) w *= h.baits[ctx.bait] * (1 + rk.bait);
            if (Utils.random() < Math.min(1, w)) break;
            fish = null; // not this fish, not in this water or hour: the line is tried again; three tries and nothing bites
        }
        if (!fish) return null;
        const out = { ...fish };
        const h = (C.fish || {})[fish.name];
        if (h && fish.rarity !== 'junk') {
            const alias = this._alias(h, water, season);
            if (alias && alias.name) out.label = alias.name;
            const range = (C.fishWeights || {})[fish.name];
            if (range) {
                const u = Math.pow(Utils.random(), 1.6) * (1 + (fish.bigger ? 0.25 : 0)) + _num(player && player.luck, 5) * 0.004;
                out.weightLb = Math.round((range[0] + (range[1] - range[0]) * Math.min(1, u)) * 10) / 10;
                const T = C.trophyFish || {};
                if (u >= _num(T.share, 0.82) - rk.trophy) {
                    out.trophy = true;
                    out.value = Math.round(_num(out.value, 1) * _num(T.valueMult, 1.8));
                    out.label = `Trophy ${out.label || fish.label || fish.name}`;
                }
            }
            if (ctx.take !== false) {
                Ecology.take(world, tile, 'fish', 1, { day, gear: ctx.gear || 'rod' });
                const r = this.learn(player, 'fish', fish.name, {}, day);
                const L = this.lore(player);
                const rec = L.fish[fish.name];
                if (out.weightLb && out.weightLb > _num(rec.best)) rec.best = out.weightLb;
                if (r.text) out.learned = r.text;
            }
        }
        return out;
    },

    /** A fish speared under the water: taken from the stock (a spear costs a fish as a rod does) and put in the journal. → { learned: string|null } */
    spearTaken(world, tile, player, item, day = null) {
        if (!Ecology.enabled() || !world || !tile) return null;
        day = Number.isFinite(day) ? day : _num(world.day);
        Ecology.take(world, tile, 'fish', 1, { day, gear: 'spear' });
        const r = this.learn(player, 'fish', item, {}, day);
        return { learned: r.text || null };
    },

    /** The share of the usual fish a water shows a diver (0..1.15): bare water shows none, winter fewer, a run more. 1 when ecology is off. */
    fishDensity(world, tile, day = null) {
        if (!Ecology.enabled() || !world || !tile) return 1;
        const a = Ecology.abundance(world, tile, 'fish', day);
        return _clamp(a / _num(this.cfg().diveDensityAt, 0.7), 0, 1.15);
    },

    _alias(h, water, season) {
        const list = h && h.alias && h.alias[water];
        if (!Array.isArray(list)) return null;
        return list.find(x => (x.months || []).includes(season)) || null;
    },

    // ── The journal, for show ────────────────────

    /** The journal as pages: { rank, sections: [{ title, rows: [{ icon, name, text }] }], lands: [string], news: [string] } */
    journal(world, player, day = null) {
        const C = this.cfg();
        const L = this.lore(player);
        const rk = this.rank(player);
        const sections = [];
        const plantRows = [];
        for (const [id, rec] of Object.entries(L.plants)) {
            const def = (C.plants || {})[id] || {};
            const lines = def.lore || [];
            const known = Math.min(lines.length, 1 + Math.floor(_num(rec.n) / 3));
            plantRows.push({ icon: def.icon || '🌿', name: def.name || id, text: `${lines.slice(0, known).join(' ')} (found ${rec.n}x)`.trim() });
        }
        for (const [id, rec] of Object.entries(L.lookalikes)) {
            const look = this._lookalike(id);
            plantRows.push({ icon: '☠️', name: (look && look.name) || id, text: `${look ? look.hint : ''} (${rec.harm || 'harmful'}; you will not be fooled so easily)`.trim() });
        }
        sections.push({ title: 'Plants', rows: plantRows });
        const animalRows = Object.entries(L.animals).map(([id, rec]) => {
            const def = (C.species || {})[id] || {};
            const lines = def.journal || [];
            const known = Math.min(lines.length, 1 + Math.floor(_num(rec.n) / 3));
            return { icon: def.icon || '🐾', name: def.name || id, text: `${lines.slice(0, known).join(' ')} (seen ${rec.n}x)` };
        });
        sections.push({ title: 'Beasts', rows: animalRows });
        const fishRows = Object.entries(L.fish).map(([id, rec]) => ({ icon: '🐟', name: String(id).replace(/_/g, ' '), text: `caught ${rec.n}x${rec.best ? `, best ${rec.best} lb` : ''}` }));
        sections.push({ title: 'Fish', rows: fishRows });
        sections.push({ title: 'Trophies', rows: L.trophies.slice(-6).map(t => ({ icon: '🏆', name: ((C.species || {})[t.kind] || {}).name || t.kind, text: `score ${t.score}` })) });
        const st = Ecology.state(world, false);
        const lands = [];
        if (st && world) {
            const d = Number.isFinite(day) ? day : _num(world.day);
            for (const key of Object.keys(st.tiles).slice(0, 200)) {
                const [q, r] = key.split(',').map(Number);
                const tile = { q, r };
                for (const kind of Ecology.KINDS) {
                    if (!st.tiles[key][kind]) continue;
                    const f = Ecology.fill(world, tile, kind, d);
                    if (f < 0.6) {
                        const town = Ecology.nearTown(world, q, r, 5, d);
                        const lab = Ecology.label(f);
                        lands.push(`${town && town.name ? `About ${town.name}` : `At (${q}, ${r})`}: ${kind} ${lab.text}`);
                    }
                }
            }
        }
        return { rank: rk, sections, lands: lands.slice(0, 8), news: ((st && st.news) || []).slice(-5).map(n => n.text) };
    },

    _lookalike(id) {
        for (const p of Object.values(this.cfg().plants || {})) if (p.lookalike && p.lookalike.id === id) return p.lookalike;
        return null;
    },
};
