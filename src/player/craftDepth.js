// ============================================
// CRAFT DEPTH — what lies under the bench
// ============================================
// The state and the small rules behind player/crafting.js (data/craftDepth.json):
//   - TOOLS that wear: a tool in use has a condition (0-100) that each piece of
//     work lowers (a better grade wears slower) and that scales its help; at 0
//     the unit breaks. Repair costs goods and an hour. A specialist tool (a
//     smith's hammer, a tanner's knife…) helps only its own craft, and more.
//   - WORKSHOP UPGRADES: bellows, a better anvil, drying racks, a still, a
//     cellar… built from goods, kept per station, helping in a workshop you
//     own: quality, spoilage and speed. Some recipes need one.
//   - FUEL: a hot recipe burns charcoal, coal, firewood or wood; without any
//     the work goes cold.
//   - PRACTICE at a recipe, and the SEASON of the stuff.
//   - LEARNED recipes (`learn` in data/crafting.json): hidden until a master,
//     a book, a ruin, a guild or an experiment gives them.
//   - The MAKER'S MARK: excellent and masterwork pieces carry your name and
//     sell for more; they add renown (player.renown) and are kept in `works`.
//   - SALVAGE of a spoiled batch: scrap, a real good.
// All state is player.craftState (saved). Randomness only through Utils; the
// player is a parameter; nothing from nowhere.

import { DataLoader } from '../core/dataLoader.js';
import { Grades } from '../core/grades.js';
import { Utils } from '../core/utils.js';
import { Seasons } from '../world/seasons.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

function _cfg() {
    const gd = DataLoader._gamedata;
    return (gd && gd.craftDepth) || {};
}

export const CraftDepth = {
    config() {
        return _cfg();
    },

    /** player.craftState, normalised (created on first touch). */
    state(player) {
        if (!player) return { tools: {}, upgrades: {}, practice: {}, known: {}, marks: {}, works: [], renown: 0, booksRead: 0, made: 0 };
        let st = player.craftState;
        if (!_obj(st)) st = player.craftState = {};
        if (!_obj(st.tools)) st.tools = {};
        if (!_obj(st.upgrades)) st.upgrades = {};
        if (!_obj(st.practice)) st.practice = {};
        if (!_obj(st.known)) st.known = {};
        if (!_obj(st.marks)) st.marks = {};
        if (!Array.isArray(st.works)) st.works = [];
        st.renown = _num(st.renown);
        st.booksRead = _num(st.booksRead);
        st.made = _num(st.made);
        return st;
    },

    // ── Tools ─────────────────────────────────────────────

    kit(item) {
        const k = _obj(_cfg().tools && _cfg().tools.kit);
        return (k && k[item]) || null;
    },

    /** Does this tool help this recipe's craft skill? (generic tools help any) */
    toolFits(item, skill) {
        const k = CraftDepth.kit(item);
        if (!k || !Array.isArray(k.skills)) return true;
        return k.skills.includes(skill);
    },

    isSpecialist(item) {
        const k = CraftDepth.kit(item);
        return !!(k && Array.isArray(k.skills));
    },

    /** Condition 0-100 of the unit of a tool in use. */
    condition(player, item) {
        const st = CraftDepth.state(player);
        return _clamp(st.tools[item] == null ? 100 : _num(st.tools[item], 100), 0, 100);
    },

    /** How much of its help the tool gives at its condition (floor..1). */
    toolFactor(player, item) {
        const W = (_cfg().tools && _cfg().tools.wear) || {};
        const floor = _clamp(_num(W.floor, 0.5), 0, 1);
        return _r2(floor + (1 - floor) * CraftDepth.condition(player, item) / 100);
    },

    /**
     * A piece of work wears the tool in use. → { broke, condition }. At 0 the
     * unit is gone (the best of the grades goes first) and the next is new.
     */
    wearTool(player, tool, recipe) {
        if (!tool || !tool.item) return { broke: false, condition: 100 };
        const W = (_cfg().tools && _cfg().tools.wear) || {};
        const st = CraftDepth.state(player);
        const diff = Math.max(1, _num(recipe && recipe.difficulty, 1));
        const loss = (_num(W.perUse, 1.6) + diff * _num(W.perDifficulty, 0.8)) / Math.max(0.5, _num(tool.effect, 1));
        const now = CraftDepth.condition(player, tool.item) - loss;
        if (now <= 0) {
            Grades.remove(player, tool.item, 1, { order: 'best' });
            delete st.tools[tool.item];
            return { broke: true, condition: 100 };
        }
        st.tools[tool.item] = _r2(now);
        return { broke: false, condition: _r2(now) };
    },

    /** Every tool the player holds with its condition: [{ item, held, condition, low, repair }] */
    toolList(player) {
        const W = (_cfg().tools && _cfg().tools.wear) || {};
        const kit = (_cfg().tools && _cfg().tools.kit) || {};
        const out = [];
        for (const item of Object.keys(kit)) {
            const held = Math.floor(_num(player && player.inventory && player.inventory[item]));
            if (held < 1) continue;
            const condition = CraftDepth.condition(player, item);
            out.push({ item, held, condition, low: condition <= _num(W.lowAt, 25), repair: { ...(kit[item].repair || {}) }, specialist: CraftDepth.isSpecialist(item), skills: kit[item].skills });
        }
        return out;
    },

    /** What mending a tool takes: { ok, cost, gain, hours, why? } */
    repairQuote(player, item) {
        const k = CraftDepth.kit(item);
        const T = _cfg().tools || {};
        if (!k) return { ok: false, why: 'Not a tool you can mend.' };
        if (!(_num(player && player.inventory && player.inventory[item]) >= 1)) return { ok: false, why: 'You do not have it.' };
        const cur = CraftDepth.condition(player, item);
        if (cur >= 95) return { ok: false, why: 'It is in good order.' };
        const cost = { ...(k.repair || {}) };
        for (const [g, n] of Object.entries(cost)) {
            if (_num(player.inventory[g]) < n) return { ok: false, cost, why: `You need ${n} ${g.replace(/_/g, ' ')}.` };
        }
        return { ok: true, cost, gain: _num(T.repairGain, 55), hours: _num(T.repairHours, 1), condition: cur };
    },

    /** Mend a tool: the goods are used, the condition restored. → { ok, text } */
    repairTool(player, item) {
        const q = CraftDepth.repairQuote(player, item);
        if (!q.ok) return { ok: false, text: q.why };
        for (const [g, n] of Object.entries(q.cost)) Grades.remove(player, g, n, { order: 'worst' });
        const st = CraftDepth.state(player);
        st.tools[item] = _clamp(q.condition + q.gain, 0, 100);
        return { ok: true, text: `You mend your ${item.replace(/_/g, ' ')} (${Math.round(st.tools[item])}%).`, hours: q.hours, condition: st.tools[item] };
    },

    // ── Workshop upgrades ─────────────────────────────────

    upgradesFor(station) {
        const u = _cfg().upgrades;
        return (u && Array.isArray(u[station])) ? u[station] : [];
    },

    hasUpgrade(player, station, id) {
        const st = CraftDepth.state(player);
        return !!(st.upgrades[station] && st.upgrades[station][id]);
    },

    /** What an upgrade asks: { ok, cost, why? } */
    upgradeQuote(player, station, id) {
        const def = CraftDepth.upgradesFor(station).find(u => u.id === id);
        if (!def) return { ok: false, why: 'No such fitting.' };
        if (CraftDepth.hasUpgrade(player, station, id)) return { ok: false, def, why: 'Already fitted.' };
        if (def.requires && !CraftDepth.hasUpgrade(player, station, def.requires)) return { ok: false, def, why: `First fit the ${def.requires.replace(/_/g, ' ')}.` };
        for (const [g, n] of Object.entries(def.cost || {})) {
            if (_num(player && player.inventory && player.inventory[g]) < n) return { ok: false, def, cost: def.cost, why: `Needs ${n} ${g.replace(/_/g, ' ')}.` };
        }
        return { ok: true, def, cost: { ...(def.cost || {}) } };
    },

    /** Build a fitting from goods in the pack. */
    buildUpgrade(player, station, id) {
        const q = CraftDepth.upgradeQuote(player, station, id);
        if (!q.ok) return { ok: false, text: q.why };
        for (const [g, n] of Object.entries(q.cost)) Grades.remove(player, g, n, { order: 'worst' });
        const st = CraftDepth.state(player);
        if (!_obj(st.upgrades[station])) st.upgrades[station] = {};
        st.upgrades[station][id] = true;
        return { ok: true, text: `You fit the ${q.def.name.toLowerCase()}.`, def: q.def };
    },

    /** The sum of a station's fittings in a workshop of yours: { quality, fail, speed, ids } */
    upgradeBonus(player, station, owned) {
        const out = { quality: 0, fail: 0, speed: 1, ids: [] };
        if (!owned) return out;
        const st = CraftDepth.state(player);
        const have = st.upgrades[station] || {};
        for (const u of CraftDepth.upgradesFor(station)) {
            if (!have[u.id]) continue;
            out.quality += _num(u.quality);
            out.fail += _num(u.fail);
            out.speed *= _num(u.speed, 1) || 1;
            out.ids.push(u.id);
        }
        out.quality = _r2(out.quality);
        out.fail = _r2(out.fail);
        out.speed = _r2(out.speed);
        return out;
    },

    // ── Fuel ──────────────────────────────────────────────

    /** The fuel a recipe burns: its own `fuel`, else its station's default; 0 when its ingredients already burn. */
    fuelNeed(recipe) {
        if (!recipe) return 0;
        const F = _cfg().fuel || {};
        const items = Object.keys(F.items || {});
        if (Object.keys(recipe.ingredients || {}).some(k => items.includes(k))) return 0;
        if (recipe.fuel != null) return Math.max(0, _num(recipe.fuel));
        return _num(F.stationDefault && F.stationDefault[recipe.station]);
    },

    /** The best fuel in the pack for a recipe: { need, item, have, quality, cold } */
    fuelFor(player, recipe) {
        const F = _cfg().fuel || {};
        const need = CraftDepth.fuelNeed(recipe);
        if (!(need > 0)) return { need: 0, item: null, have: 0, quality: 0, cold: false };
        let best = null;
        for (const [item, q] of Object.entries(F.items || {})) {
            const have = Math.floor(_num(player && player.inventory && player.inventory[item]));
            if (have < need) continue;
            if (!best || q > best.quality) best = { item, have, quality: _num(q) };
        }
        if (!best) return { need, item: null, have: 0, quality: 0, cold: true };
        return { need, item: best.item, have: best.have, quality: best.quality, cold: false };
    },

    /** Burn the fuel a piece of work took (once it was made, or spoiled). → { item, n } or null */
    burnFuel(player, fuel) {
        if (!fuel || !fuel.item || !(fuel.need > 0)) return null;
        Grades.remove(player, fuel.item, fuel.need, { order: 'worst' });
        return { item: fuel.item, n: fuel.need };
    },

    // ── Practice and season ───────────────────────────────

    practice(player, recipeId) {
        return _num(CraftDepth.state(player).practice[recipeId]);
    },

    familiarity(player, recipeId) {
        const C = _cfg().familiarity || {};
        return _r2(Math.min(_num(C.max, 0.4), CraftDepth.practice(player, recipeId) * _num(C.perMake, 0.015)));
    },

    seasonBonus(recipe, day) {
        if (!recipe || !_obj(recipe.season) || day == null) return 0;
        const s = String(Seasons.seasonOf(day) || '').toLowerCase();
        return _num(recipe.season[s]);
    },

    /**
     * Everything that shifts a recipe's odds beyond the basics, for the
     * quality score, the chance of spoiling and the hours: { score, fail,
     * speed, parts }. ctx: { owned, day }.
     */
    modifiers(player, recipe, ctx = {}) {
        const F = _cfg().fuel || {};
        const up = CraftDepth.upgradeBonus(player, recipe.station, !!ctx.owned);
        const fuel = CraftDepth.fuelFor(player, recipe);
        const fam = CraftDepth.familiarity(player, recipe.id);
        const season = CraftDepth.seasonBonus(recipe, ctx.day);
        let score = up.quality + fam + season;
        let fail = up.fail;
        let speed = up.speed;
        if (fuel.need > 0) {
            if (fuel.cold) {
                const c = F.cold || {};
                score += _num(c.score, -0.45);
                fail += _num(c.fail, 0.1);
                speed *= _num(c.hours, 1.5);
            } else {
                score += fuel.quality;
            }
        }
        return { score: _r2(score), fail: _r2(fail), speed: _r2(speed), parts: { upgrades: up, fuel, familiarity: fam, season } };
    },

    /** Why a recipe can't be worked here, or null: not known, or it needs a fitting. */
    blocked(player, recipe, ctx = {}) {
        if (!recipe) return 'No such recipe.';
        if (!CraftDepth.knows(player, recipe)) return 'You have not learned this.';
        if (recipe.needs) {
            const def = CraftDepth.upgradesFor(recipe.station).find(u => u.id === recipe.needs);
            const name = def ? def.name.toLowerCase() : String(recipe.needs).replace(/_/g, ' ');
            if (!ctx.owned) return `Needs a workshop of yours fitted with a ${name}.`;
            if (!CraftDepth.hasUpgrade(player, recipe.station, recipe.needs)) return `Needs a ${name} fitted in your workshop.`;
        }
        return null;
    },

    // ── Handing down ──────────────────────────────────────

    /**
     * An heir takes up the mantle: part of the craft passes (see "inheritance" in data/craftDepth.json).
     * Draws no dice: the same heir keeps the same recipes. → { kept, lost, fittingsLost, tools } or null.
     * `recipes` are the recipe defs (the crafting data), `owns(station)` whether the heir holds a workshop.
     */
    inherit(player, recipes, child, owns) {
        if (!player || !_obj(player.craftState)) return null;
        const C = _obj(_cfg().inheritance);
        if (!C) return null;
        const st = CraftDepth.state(player);
        const out = { kept: 0, lost: 0, fittingsLost: 0, tools: 0 };
        const byId = {};
        for (const r of Array.isArray(recipes) ? recipes : []) if (r && r.id) byId[r.id] = r;
        const written = Array.isArray(C.writtenHow) ? C.writtenHow : [];
        const share = _clamp(_num(C.keepShare, 0.5), 0, 1);
        const seed = String(child && (child.id != null ? child.id : child.firstName) || 'heir');
        for (const id of Object.keys(st.known)) {
            const r = byId[id];
            const secret = !!(r && r.learn && _num(r.learn.fee) >= _num(C.secretFee, 150));
            if (written.includes(st.known[id]) || secret) { out.kept++; continue; }
            const h = Math.abs(Utils.hashStr(`${seed}|${id}`)) % 1000 / 1000;
            if (h < share) out.kept++;
            else { delete st.known[id]; out.lost++; }
        }
        for (const station of Object.keys(st.upgrades)) {
            if (typeof owns === 'function' && owns(station)) continue;
            out.fittingsLost += Object.keys(st.upgrades[station] || {}).length;
            delete st.upgrades[station];
        }
        const rust = _num(C.toolRust, 12), floor = _num(C.rustFloor, 30);
        for (const item of Object.keys(st.tools)) {
            const now = _clamp(_num(st.tools[item], 100), 0, 100);
            st.tools[item] = _r2(Math.min(now, Math.max(floor, now - rust)));
            out.tools++;
        }
        return out;
    },

    // ── Recipes learned ───────────────────────────────────

    /** Is the recipe one the player may work? (no `learn` = known to all) */
    knows(player, recipe) {
        if (!recipe) return false;
        if (!_obj(recipe.learn)) return true;
        return !!CraftDepth.state(player).known[recipe.id];
    },

    /** Every recipe with `learn`, from data. */
    learnable() {
        const d = DataLoader._gamedata && DataLoader._gamedata.crafting;
        return ((d && d.recipes) || []).filter(r => _obj(r.learn));
    },

    /** The recipes still to be learned by a route: ('master' | 'book' | 'ruin' | 'guild' | 'experiment'). */
    unknown(player, how = null) {
        return CraftDepth.learnable().filter(r => !CraftDepth.knows(player, r) && (!how || (Array.isArray(r.learn.how) && r.learn.how.includes(how))));
    },

    /** Learn a recipe (by whatever route). → { ok, recipe, text } */
    learn(player, recipeId, how = 'master') {
        const d = DataLoader._gamedata && DataLoader._gamedata.crafting;
        const recipe = ((d && d.recipes) || []).find(r => r.id === recipeId);
        if (!recipe) return { ok: false, text: 'No such recipe.' };
        if (CraftDepth.knows(player, recipe)) return { ok: false, recipe, text: 'You already know it.' };
        CraftDepth.state(player).known[recipe.id] = how;
        return { ok: true, recipe, how, text: `You have learned ${recipe.label}.` };
    },

    // ── The maker's mark ──────────────────────────────────

    /** Held units of a good that carry your mark (never more than held). */
    marked(player, item) {
        const st = CraftDepth.state(player);
        const held = Math.floor(_num(player && player.inventory && player.inventory[item]));
        return Math.max(0, Math.min(Math.floor(_num(st.marks[item])), held));
    },

    /** The renown tier of the maker: { name, renown, next } */
    fame(player) {
        const M = _cfg().marks || {};
        const r = CraftDepth.state(player).renown;
        const tiers = Array.isArray(M.fame) ? M.fame : [{ min: 0, name: 'Unknown' }];
        let cur = tiers[0];
        for (const t of tiers) if (r >= _num(t.min)) cur = t;
        const next = tiers.find(t => _num(t.min) > r) || null;
        return { name: cur.name, renown: _r2(r), next: next ? { name: next.name, at: next.min } : null };
    },

    /** The price multiplier a mark gives (1 + bonus, grown by renown). */
    markBonus(player) {
        const M = _cfg().marks || {};
        const b = _num(M.bonus, 0.2) + CraftDepth.state(player).renown * _num(M.bonusPerRenown, 0.0025);
        return _r2(Math.min(_num(M.bonusCap, 0.9), b));
    },

    /** The average price multiplier selling `qty` of `item` has from marks. */
    markMult(player, item, qty = 1) {
        const n = CraftDepth.marked(player, item);
        if (!(n > 0) || !(qty > 0)) return 1;
        return 1 + CraftDepth.markBonus(player) * Math.min(qty, n) / qty;
    },

    /** Units are leaving: marks cannot outnumber what stays. */
    trimMarks(player, item, leaving) {
        const st = CraftDepth.state(player);
        if (!(st.marks[item] > 0)) return;
        const left = Math.max(0, Math.floor(_num(player.inventory && player.inventory[item])) - Math.max(0, _num(leaving)));
        st.marks[item] = Math.min(st.marks[item], left);
        if (!(st.marks[item] > 0)) delete st.marks[item];
    },

    /**
     * A recipe was made at grade `tierIdx`: practice counts, and a piece at the
     * marking grade (or a master's Fine) carries the name. → { marked, qty,
     * renown, entry }
     */
    recordMade(player, recipe, tierIdx, opts = {}) {
        const st = CraftDepth.state(player);
        st.practice[recipe.id] = _num(st.practice[recipe.id]) + 1;
        st.made += 1;
        const none = { marked: false, qty: 0, renown: 0, entry: null };
        if (recipe.quality === false) return none;
        const M = _cfg().marks || {};
        const from = Grades.index(M.from || 'excellent');
        const master = _num(opts.level) >= _num(M.masterLevel, 8);
        const fine = Grades.index('fine');
        if (!(tierIdx >= from || (master && tierIdx >= fine))) return none;
        const qty = Object.values(recipe.result || {}).reduce((a, b) => a + _num(b), 0) || 1;
        const item = Object.keys(recipe.result || {})[0];
        if (!item) return none;
        st.marks[item] = _num(st.marks[item]) + qty;
        const g = Grades.get(tierIdx);
        const table = M.renown || {};
        const gain = _r2(_num(table[g.id]) * Math.max(1, _num(recipe.difficulty, 1)) / 3);
        st.renown = _r2(st.renown + gain);
        player.renown = _r2(_num(player.renown) + gain);
        const who = String(player.name || 'the maker').split(' ')[0];
        const entry = { item, label: recipe.label, grade: g.id, day: _num(opts.day, 0), name: `${who}'s ${recipe.label}`, qty };
        st.works.push(entry);
        const keep = Math.max(1, _num(M.keep, 60));
        if (st.works.length > keep) st.works.splice(0, st.works.length - keep);
        return { marked: true, qty, renown: gain, entry };
    },

    // ── Salvage ───────────────────────────────────────────

    /** The scrap a spoiled batch leaves: { scrapGood: n } from what it lost ({ good: n }). */
    salvage(skill, lost) {
        const S = _cfg().salvage || {};
        const good = S.bySkill && S.bySkill[skill];
        if (!good) return {};
        const total = Object.entries(lost || {}).filter(([g]) => g !== good).reduce((a, [, n]) => a + _num(n), 0);
        const n = Math.floor(total * _num(S.share, 0.5) + 1e-9);
        return n > 0 ? { [good]: n } : {};
    },
};
