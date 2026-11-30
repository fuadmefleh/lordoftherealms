// ============================================
// CRAFT WORKS — the trade around the bench
// ============================================
// What the player does with a craft besides the bench itself
// (data/craftDepth.json; the rules under it: player/craftDepth.js):
//   - UNMAKING a worn or unwanted piece into parts (a share of the stuff of the
//     recipe that made it; the piece is gone).
//   - LEARNING recipes: from a master of the trade in a town (a fee paid into
//     their own purse), from a book, from lore found in ruins, from a guild's
//     secrets, or by trying ingredients together.
//   - HANDS: apprentices and journeymen, real townspeople taken on through
//     systems/townJobs.js (their wage is paid weekly from your purse into
//     theirs). Each works one batch a day of a recipe you set, from your
//     store-room in their town and in a workshop of yours there, and the
//     product goes back into the store-room. Their skill grows with the work.
//   - ORDERS: a good you can make, so many, at least a grade, by a day, from a
//     townsman or a lord's steward. Delivered, the town's purse pays the good's
//     worth here at that grade plus a premium; quality work spreads your name
//     and the trade's guild notices (systems/guilds.js).
// Real economy: every input leaves somewhere real (the pack, a store-room), every
// output is a real good, coin for orders is drawn from the town's purse and wages
// go to real people. Randomness: Utils (hands) and seeded hashes (the order board).

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Grades } from '../core/grades.js';
import { PlayerInventory } from './inventory.js';
import { Crafting } from './crafting.js';
import { CraftDepth } from './craftDepth.js';
import { BuildStores } from '../systems/buildStores.js';
import { TownJobs } from '../systems/townJobs.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Commissions } from '../systems/commissions.js';
import { Guilds } from '../systems/guilds.js';
import { Ledger } from '../systems/ledger.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _r2 = (v) => Math.round(v * 100) / 100;
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _name = (id) => String(id).replace(/_/g, ' ');

/** A small seeded stream from a string (the order board; no global RNG consumed). */
function _stream(key) {
    let a = (Utils.hashStr(key) >>> 0) || 1;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function _seedOf(world) {
    return (world && world.generationParams && world.generationParams.seed) || 1;
}

function _allRecipes() {
    const d = DataLoader._gamedata && DataLoader._gamedata.crafting;
    return (d && d.recipes) || [];
}

function _basePrice(goodId) {
    const G = DataLoader._gamedata && DataLoader._gamedata.playerEconomy && DataLoader._gamedata.playerEconomy.GOODS;
    const g = G && G[String(goodId).toUpperCase()];
    return g && g.basePrice > 0 ? g.basePrice : 5;
}

export const CraftWorks = {
    config() {
        const d = DataLoader._gamedata && DataLoader._gamedata.craftDepth;
        return d || {};
    },

    /** Does the player own a workshop at this town that suits the station? */
    ownsWorkshop(player, station, q, r) {
        const list = Crafting.config().workshops[station] || [];
        return (Array.isArray(player && player.properties) ? player.properties : []).some(p => p && p.q === q && p.r === r
            && list.includes(String(p.type || '').replace(/^player_/, '')));
    },

    /** Does the player own a workshop of this station anywhere? (to fit it out) */
    ownsAnyWorkshop(player, station) {
        const list = Crafting.config().workshops[station] || [];
        return (Array.isArray(player && player.properties) ? player.properties : []).some(p => p && list.includes(String(p.type || '').replace(/^player_/, '')));
    },

    // ── Unmaking ──────────────────────────────────────────

    /** The recipe that made a good (its first recipe at an unmakeable station), or null. */
    recipeOfGood(item) {
        const R = CraftWorks.config().recycle || {};
        const stations = R.stations || [];
        return _allRecipes().find(r => stations.includes(r.station) && Object.keys(r.result || {}).length === 1 && r.result[item] > 0
            && r.skill !== 'cooking' && Object.keys(r.ingredients || {}).length > 0) || null;
    },

    /** What unmaking one piece would give: { ok, recipe, parts, share, hours, why? } */
    recycleQuote(player, item) {
        const R = CraftWorks.config().recycle || {};
        if (!(_num(player && player.inventory && player.inventory[item]) >= 1)) return { ok: false, why: 'You have none.' };
        const recipe = CraftWorks.recipeOfGood(item);
        if (!recipe) return { ok: false, why: 'It cannot be unmade.' };
        const level = Crafting.skillLevel(player, Crafting.skillOf(recipe));
        const share = _clamp(_num(R.share, 0.45) + level * _num(R.perLevel, 0.03), 0, _num(R.max, 0.7));
        const per = _num(recipe.result[item], 1);
        const parts = {};
        for (const [g, n] of Object.entries(recipe.ingredients)) {
            const k = Math.floor(n * share / per + 1e-9);
            if (k > 0) parts[g] = k;
        }
        if (!Object.keys(parts).length) return { ok: false, recipe, share, why: 'Too little would be left of it.' };
        return { ok: true, recipe, parts, share: _r2(share), hours: _num(R.hours, 0.5) };
    },

    /** Break a piece down into parts. → { ok, text, parts, hours } */
    recycle(player, item) {
        const q = CraftWorks.recycleQuote(player, item);
        if (!q.ok) return { ok: false, text: q.why };
        const loadBefore = PlayerInventory.getLoad(player);
        Grades.remove(player, item, 1, { order: 'worst' });
        CraftDepth.trimMarks(player, item, 0);
        const given = PlayerInventory.addItems(player, q.parts, { ceiling: loadBefore });
        if (given.full) {
            // (nothing is lost: the piece comes back)
            PlayerInventory.addItems(player, { [item]: 1 });
            return { ok: false, text: PlayerInventory.fullMessage(player) };
        }
        const skill = Crafting.skillOf(q.recipe);
        Crafting.trainSkill(player, skill, 0.5);
        return { ok: true, text: `You unmake a ${_name(item)} into ${Object.entries(q.parts).map(([g, n]) => `${n} ${_name(g)}`).join(', ')}.`, parts: q.parts, hours: q.hours };
    },

    // ── Learning ──────────────────────────────────────────

    /** The skill a townsperson's trade teaches, or null. */
    skillOfPerson(p) {
        const occ = CraftWorks.config().learning && CraftWorks.config().learning.occSkills;
        const id = (p && p.job && (p.job.employer === 'player' ? p.job.prev : p.job.id)) || null;
        return (occ && id && occ[id]) || null;
    },

    /** The masters of a town's trades who would teach: [{ person, folk, key, name, skill, teaches: [{ recipe, fee, ok, why }] }] */
    teachers(player, world, settlement) {
        const folk = settlement && settlement.folk;
        if (!folk || !Array.isArray(folk.people)) return [];
        const L = CraftWorks.config().learning || {};
        const out = [];
        for (const p of folk.people) {
            if (!Townsfolk.isHere(p) || !p.job || p.job.rank !== 'master' || p.job.employer === 'player') continue;
            const skill = CraftWorks.skillOfPerson(p);
            if (!skill) continue;
            const teaches = CraftDepth.unknown(player, 'master').filter(r => (r.learn.skill || Crafting.skillOf(r)) === skill).map(r => {
                const fee = _num(r.learn.fee, _num(L.teachFeePerDifficulty, 30) * Math.max(1, _num(r.difficulty, 1)));
                const lvl = Crafting.skillLevel(player, skill);
                let why = null;
                if (lvl < _num(r.learn.level)) why = `Wants skill ${r.learn.level} in ${skill}.`;
                else if (_num(player.gold) < fee) why = `${fee} gold.`;
                return { recipe: r, fee, ok: !why, why };
            });
            if (teaches.length) out.push({ person: p, folk, key: `${folk.q},${folk.r}:${p.id}`, name: Townsfolk.name(p), skill, teaches });
        }
        return out;
    },

    /** Pay a master (into their own purse) to teach a recipe. → { ok, text } */
    learnFromMaster(player, world, settlement, key, recipeId) {
        const t = CraftWorks.teachers(player, world, settlement).find(x => x.key === key);
        const e = t && t.teaches.find(x => x.recipe.id === recipeId);
        if (!e) return { ok: false, text: 'They have nothing to teach you of that.' };
        if (!e.ok) return { ok: false, text: e.why };
        player.gold = _r2(_num(player.gold) - e.fee);
        Ledger.record(player, 'training', -e.fee);
        Townsfolk.purse(t.folk, t.person, world);
        t.person.purse = _r2(_num(t.person.purse) + e.fee);
        const r = CraftDepth.learn(player, recipeId, 'master');
        return { ok: r.ok, text: r.ok ? `${t.name} shows you ${e.recipe.label} for ${e.fee} gold.` : r.text, hours: 3 };
    },

    /** Study a book you hold (it is kept): maybe a method of some craft is in it. → { ok, text, hours } */
    study(player) {
        const L = CraftWorks.config().learning || {};
        const st = CraftDepth.state(player);
        const books = Math.floor(_num(player.inventory && player.inventory.book));
        if (books < 1) return { ok: false, text: 'You have no book to read.' };
        if (st.booksRead >= books) return { ok: false, text: 'You have read all you hold, to the last page.' };
        const pool = CraftDepth.unknown(player, 'book');
        st.booksRead += 1;
        const hours = _num(L.studyHours, 3);
        if (!pool.length) return { ok: true, text: 'The book teaches you nothing new of the crafts.', hours };
        if (Utils.random() >= _num(L.studyChance, 0.6)) return { ok: true, text: 'You read for hours, and find nothing you can use.', hours };
        pool.sort((a, b) => _num(a.difficulty) - _num(b.difficulty) || (a.id < b.id ? -1 : 1));
        const r = CraftDepth.learn(player, pool[0].id, 'book');
        return { ok: r.ok, text: r.ok ? `A passage on ${pool[0].label} makes it plain: ${r.text}` : r.text, hours, recipe: pool[0] };
    },

    /** Lore found in a ruin (a delve's find): one recipe of the ruin route, the easiest first. → { ok, recipe, text } or { ok: false } */
    loreFromRuin(player, pick = null) {
        const pool = CraftDepth.unknown(player, 'ruin').sort((a, b) => _num(a.difficulty) - _num(b.difficulty) || (a.id < b.id ? -1 : 1));
        if (!pool.length) return { ok: false, text: 'Nothing here you do not already know.' };
        const r = pick ? pool.find(x => x.id === pick) || pool[0] : pool[0];
        const got = CraftDepth.learn(player, r.id, 'ruin');
        return { ok: got.ok, recipe: r, text: got.ok ? `Scratched into the stones, a method: ${r.label}.` : got.text };
    },

    /** A guild's secrets the player may be given here: [{ recipe, guild, ok, why }] */
    guildSecrets(player, settlement) {
        const L = CraftWorks.config().learning || {};
        const guilds = Guilds.townGuilds(settlement) || {};
        const out = [];
        for (const r of CraftDepth.unknown(player, 'guild')) {
            const gid = r.learn.guild;
            if (!gid || !guilds[gid]) continue;
            const rank = Guilds.rankOf(player, settlement, gid);
            const need = _num(r.learn.rank, _num(L.guildRank, 1));
            const why = rank < 0 ? 'Not of the guild.' : rank < need ? `Needs rank ${need} in the guild.` : null;
            out.push({ recipe: r, guild: gid, guildName: Guilds.def(gid) ? Guilds.def(gid).name : gid, ok: !why, why });
        }
        return out;
    },

    learnFromGuild(player, settlement, recipeId) {
        const e = CraftWorks.guildSecrets(player, settlement).find(x => x.recipe.id === recipeId);
        if (!e) return { ok: false, text: 'No guild here keeps that secret.' };
        if (!e.ok) return { ok: false, text: e.why };
        const r = CraftDepth.learn(player, recipeId, 'guild');
        return { ok: r.ok, text: r.ok ? `The ${e.guildName} entrusts you with ${e.recipe.label}.` : r.text, hours: 2 };
    },

    /**
     * Try goods together (they are used up, a failed try wasted): if they are
     * the stuff of a recipe still to be learned by experiment, you may hit on
     * it. items = [goodId…] (each a unit, from the pack). → { ok, text, found? }
     */
    experiment(player, items) {
        const L = (CraftWorks.config().learning || {}).experiment || {};
        const set = [...new Set((items || []).filter(Boolean))].slice(0, _num(L.maxIngredients, 4));
        if (!set.length) return { ok: false, text: 'Choose something to try.' };
        for (const g of set) if (!(_num(player.inventory && player.inventory[g]) >= 1)) return { ok: false, text: `You have no ${_name(g)}.` };
        const hours = _num(L.hours, 2);
        const match = CraftDepth.unknown(player, 'experiment').find(r => {
            const keys = Object.keys(r.ingredients || {});
            return keys.length === set.length && keys.every(k => set.includes(k));
        });
        for (const g of set) Grades.remove(player, g, 1, { order: 'worst' });
        if (!match) return { ok: true, text: `You try ${set.map(_name).join(', ')} together. Nothing comes of it.`, hours };
        const skill = match.learn.skill || Crafting.skillOf(match);
        const chance = _clamp(_num(L.base, 0.25) + Crafting.skillLevel(player, skill) * _num(L.perLevel, 0.05) + (_num(player.intelligence, 5) - 5) * _num(L.perInt, 0.02), 0.05, 0.9);
        if (Utils.random() >= chance) return { ok: true, text: `You try ${set.map(_name).join(', ')} together: close, but it spoils.`, hours, close: true };
        const r = CraftDepth.learn(player, match.id, 'experiment');
        return { ok: r.ok, found: match, text: `It works. You have found out ${match.label}.`, hours };
    },

    // ── Guild notice ──────────────────────────────────────

    /**
     * Goods of a guild's trade made or sold in its town: a member's standing
     * grows; an outsider is noticed (and counted among the outsiders there).
     * → notices ['…']
     */
    guildNotice(player, settlement, item, qty, value) {
        const guilds = Guilds.townGuilds(settlement);
        if (!guilds || !(qty > 0)) return [];
        const out = [];
        for (const gid of Object.keys(guilds)) {
            const d = Guilds.def(gid);
            if (!d || !(d.goods || []).includes(item)) continue;
            if (Guilds.rankOf(player, settlement, gid) >= 0) {
                if (value > 0) Guilds.onBuy(player, settlement, item, qty, value);
            } else {
                Guilds.onSale(player, settlement, item, qty, 0, { standing: false });
                out.push(`The ${d.name} in ${settlement.name || 'town'} has taken note of an outsider working their trade.`);
            }
        }
        return out;
    },

    /** After a successful bench job in a town: the guild notices what you made. → notices */
    afterCraft(player, settlement, res) {
        if (!res || !res.success || !settlement) return [];
        const out = [];
        for (const [item, n] of Object.entries(res.results || {})) {
            out.push(...CraftWorks.guildNotice(player, settlement, item, n, n * _basePrice(item) * 0.5));
        }
        return out;
    },

    // ── Hands ─────────────────────────────────────────────

    /** The player's hands in every town: [{ key, person, folk, settlement, town, kind, craft }] */
    hands(world, player) {
        const H = CraftWorks.config().hands || {};
        const kinds = H.kinds || ['apprentice', 'journeyman'];
        const out = [];
        for (const s of TownJobs.playerStaff(world)) {
            const p = s.person;
            if (!p.job || !kinds.includes(p.job.pk)) continue;
            CraftWorks._ensureHand(player, p);
            out.push({ key: `${s.folk.q},${s.folk.r}:${p.id}`, person: p, folk: s.folk, settlement: s.settlement, town: s.town, kind: p.job.pk, craft: p.craft, name: Townsfolk.name(p) });
        }
        return out;
    },

    /** A hand's craft record, created on first sight: skills from their trade at the start of the kind. */
    _ensureHand(player, p) {
        if (_obj(p.craft)) return p.craft;
        const H = CraftWorks.config().hands || {};
        const kind = p.job && p.job.pk;
        const c = p.craft = { skills: {}, recipe: null, made: 0, spoiled: 0, idle: null };
        const skill = CraftWorks.skillOfPerson(p);
        if (skill) c.skills[skill] = _num(H.start && H.start[kind], 1);
        return c;
    },

    handLevel(hand, skill) {
        const v = hand.craft && hand.craft.skills ? hand.craft.skills[skill] : null;
        return v == null ? 0.3 : _num(v);
    },

    /** The recipes this hand could be set to: known, a workshop of yours here, not beyond their reach. */
    handRecipes(player, hand) {
        const s = hand.settlement;
        const out = [];
        for (const r of _allRecipes()) {
            if (!CraftDepth.knows(player, r)) continue;
            if (!CraftWorks.ownsWorkshop(player, r.station, s.q, s.r)) continue;
            if (r.needs && !CraftDepth.hasUpgrade(player, r.station, r.needs)) continue;
            out.push(r);
        }
        return out;
    },

    setWork(player, world, key, recipeId) {
        const hand = CraftWorks.hands(world, player).find(h => h.key === key);
        if (!hand) return { ok: false, text: 'They are not in your service here.' };
        if (recipeId == null) {
            hand.craft.recipe = null;
            return { ok: true, text: `${hand.name} is stood down from the bench.` };
        }
        const r = CraftWorks.handRecipes(player, hand).find(x => x.id === recipeId);
        if (!r) return { ok: false, text: 'That cannot be worked here: you need a fitted workshop of yours in this town.' };
        hand.craft.recipe = recipeId;
        return { ok: true, text: `${hand.name} is set to ${r.label}. The goods come from your store-room in ${hand.town}.` };
    },

    /** Cap on a hand's skill: their kind's, and not far past your own. */
    handCap(player, hand, skill) {
        const H = CraftWorks.config().hands || {};
        const base = _num(H.cap && H.cap[hand.kind], 5);
        return Math.min(base, Math.max(_num(H.start && H.start[hand.kind], 1), Crafting.skillLevel(player, skill) + _num(H.capPlayerPlus, 1.5)));
    },

    /** You teach a hand at the bench (your hours). → { ok, text, hours } */
    teachHand(player, world, key) {
        const H = CraftWorks.config().hands || {};
        const hand = CraftWorks.hands(world, player).find(h => h.key === key);
        if (!hand) return { ok: false, text: 'They are not in your service here.' };
        const r = hand.craft.recipe ? Crafting.recipe(hand.craft.recipe) : null;
        const skill = r ? Crafting.skillOf(r) : CraftWorks.skillOfPerson(hand.person);
        if (!skill) return { ok: false, text: 'Set them to some work first: you teach by the work.' };
        const mine = Crafting.skillLevel(player, skill);
        const theirs = CraftWorks.handLevel(hand, skill);
        if (mine <= theirs + 0.5) return { ok: false, text: 'You have nothing more to show them.' };
        const cap = CraftWorks.handCap(player, hand, skill);
        if (theirs >= cap) return { ok: false, text: 'They are as good as they can be made, for now.' };
        hand.craft.skills[skill] = _r2(Math.min(cap, theirs + _num(H.teach && H.teach.gain, 0.2)));
        return { ok: true, text: `You show ${hand.name} the finer points of ${Crafting.skillDef(skill).name.toLowerCase()} (${hand.craft.skills[skill].toFixed(1)}).`, hours: _num(H.teach && H.teach.hours, 2) };
    },

    /** The daily hook: each hand with work set does a batch from the town's store-room. → { notices: [{ icon, title, text, type }] } */
    processDay(player, world) {
        const notices = [];
        if (!player || !world) return { notices };
        const H = CraftWorks.config().hands || {};
        for (const hand of CraftWorks.hands(world, player)) {
            const c = hand.craft;
            if (!c.recipe) continue;
            const r = Crafting.recipe(c.recipe);
            const s = hand.settlement;
            const idle = (why) => {
                if (c.idle !== why) notices.push({ icon: '⏸️', title: 'Hand Idle', text: `${hand.name} in ${hand.town} cannot work: ${why}`, type: 'info' });
                c.idle = why;
            };
            if (!r || !CraftDepth.knows(player, r)) { idle('the work is no longer yours to set.'); continue; }
            if (!CraftWorks.ownsWorkshop(player, r.station, s.q, s.r)) { idle('you have no suitable workshop there.'); continue; }
            if (r.needs && !CraftDepth.hasUpgrade(player, r.station, r.needs)) { idle(`the workshop lacks its ${_name(r.needs)}.`); continue; }
            const store = BuildStores.storeAt(player, s);
            if (!store) { idle('you keep no store-room there.'); continue; }
            if (!store.goods || typeof store.goods !== 'object') store.goods = {};
            const lack = Object.entries(r.ingredients).find(([g, n]) => BuildStores._whole(store, g) < n);
            if (lack) { idle(`the store-room is short of ${_name(lack[0])}.`); continue; }
            c.idle = null;
            const skill = Crafting.skillOf(r);
            const level = CraftWorks.handLevel(hand, skill);
            const F = H.fail || {};
            const fail = _clamp(_num(F.base, 0.12) - level * _num(F.perLevel, 0.04) + Math.max(1, _num(r.difficulty, 1)) * _num(F.perDifficulty, 0.05), _num(F.min, 0.04), _num(F.max, 0.7));
            const take = (g, n) => {
                const k = BuildStores.take(player, s, g, n);
                return k;
            };
            if (Utils.random() < fail) {
                const lost = {};
                for (const [g, n] of Object.entries(r.ingredients)) {
                    const k = take(g, Math.max(1, Math.ceil(n * 0.5 - 1e-9)));
                    if (k > 0) lost[g] = k;
                }
                const scrap = CraftDepth.salvage(skill, lost);
                for (const [g, n] of Object.entries(scrap)) store.goods[g] = _r2(_num(store.goods[g]) + n);
                c.spoiled = _num(c.spoiled) + 1;
                CraftWorks._grow(player, hand, skill, 0.5);
                notices.push({ icon: '💔', title: 'Spoiled Work', text: `${hand.name} spoiled a batch of ${r.label.toLowerCase()} in ${hand.town}.${Object.keys(scrap).length ? ' The scrap is kept.' : ''}`, type: 'warning' });
                continue;
            }
            for (const [g, n] of Object.entries(r.ingredients)) take(g, n);
            const spare = Utils.random() < level * _num(H.spare, 0.02);
            for (const [g, n] of Object.entries(r.result)) store.goods[g] = _r2(_num(store.goods[g]) + n + (spare ? 1 : 0));
            c.made = _num(c.made) + 1;
            const up = CraftWorks._grow(player, hand, skill, 1);
            if (up) notices.push({ icon: '📈', title: 'A Hand Improves', text: `${hand.name} in ${hand.town} grows in ${Crafting.skillDef(skill).name.toLowerCase()}: ${up.toFixed(1)}.`, type: 'success' });
            if (c.made % 10 === 0) notices.push({ icon: '🔨', title: 'Work Done', text: `${hand.name} has made ${c.made} pieces for you in ${hand.town}; the latest ${r.label.toLowerCase()} is in your store-room.`, type: 'info' });
        }
        // The order boards expire with their days
        const st = CraftDepth.state(player);
        const day = _num(world.day, 1);
        const R = CraftWorks.config().orders || {};
        for (const k of Object.keys(st.orders || {})) {
            if (day - _num(st.orders[k].day) > _num(R.refreshDays, 7) * 4) delete st.orders[k];
        }
        return { notices };
    },

    /** A hand's skill grows with a piece of work (toward their cap). → the new level when it passed a whole level, else 0 */
    _grow(player, hand, skill, weight) {
        const H = CraftWorks.config().hands || {};
        const cur = CraftWorks.handLevel(hand, skill);
        const cap = CraftWorks.handCap(player, hand, skill);
        if (cur >= cap) return 0;
        const next = Math.min(cap, cur + _num(H.growth, 0.12) * weight / (1 + cur));
        hand.craft.skills[skill] = _r2(next);
        return Math.floor(next) > Math.floor(cur) ? next : 0;
    },

    // ── Orders ────────────────────────────────────────────

    /** The order board of a town (made fresh each week): [{ id, who, kind, item, qty, minGrade, deadline, unit, premium }] */
    orders(player, world, settlement) {
        const R = CraftWorks.config().orders || {};
        const st = CraftDepth.state(player);
        if (!_obj(st.orders)) st.orders = {};
        const key = `${settlement.q},${settlement.r}`;
        const day = _num(world && world.day, 1);
        const week = Math.floor(day / Math.max(1, _num(R.refreshDays, 7)));
        let board = st.orders[key];
        if (!board || board.week !== week) {
            // (what is kept from the last board: orders already begun are not thrown away until their day passes)
            const keep = (board && Array.isArray(board.list) ? board.list : []).filter(o => o.delivered > 0 && o.deadline >= day);
            board = st.orders[key] = { week, day, list: keep };
            CraftWorks._fill(player, world, settlement, board, week);
        }
        board.list = board.list.filter(o => o.deadline >= day || o.delivered > 0);
        return board.list;
    },

    _fill(player, world, settlement, board, week) {
        const R = CraftWorks.config().orders || {};
        const rnd = _stream(`${_seedOf(world)}|${settlement.q},${settlement.r}|orders|${week}`);
        const max = _num((R.max || {})[settlement.type], 3);
        const pool = _allRecipes().filter(r => (R.stations || []).includes(r.station) && CraftDepth.knows(player, r)
            && !(R.skipResults || []).includes(Object.keys(r.result || {})[0]) && Object.keys(r.result || {}).length === 1)
            .sort((a, b) => (a.id < b.id ? -1 : 1));
        if (!pool.length) return;
        const day = _num(world && world.day, 1);
        const wanted = Math.min(max, 1 + Math.floor(rnd() * max));
        const used = new Set(board.list.map(o => o.item));
        for (let i = 0; i < wanted; i++) {
            const r = pool[Math.floor(rnd() * pool.length)];
            const item = Object.keys(r.result)[0];
            if (used.has(item)) continue;
            used.add(item);
            const rich = rnd() < _num(R.wealthy && R.wealthy.chance, 0.3);
            const T = rich ? R.wealthy : R.plain;
            const minGrade = Grades.gradeable(item) ? (T.minGrade || 'common') : 'common';
            const qty = Math.max(1, Math.round(_num(R.qty && R.qty[0], 1) + rnd() * (_num(R.qty && R.qty[1], 4) - _num(R.qty && R.qty[0], 1))));
            const span = _num(R.deadline && R.deadline[1], 20) - _num(R.deadline && R.deadline[0], 6);
            const deadline = day + Math.round(_num(R.deadline && R.deadline[0], 6) + rnd() * span);
            const gi = Grades.index(minGrade);
            const worth = Commissions._worth(world, settlement, item);
            const unit = Math.max(1, Math.round(worth * Grades.priceMult(gi) * (1 + _num(T.premium, 0.15)) * 100) / 100);
            board.list.push({ id: `o${week}_${board.list.length}_${item}`, who: T.label || 'a townsman', rich, item, qty, minGrade, deadline, unit, delivered: 0, recipe: r.id });
        }
    },

    /** How many units in the pack meet an order's grade. */
    deliverable(player, order) {
        const counts = Grades.counts(player, order.item);
        const list = Grades.list();
        const min = Grades.index(order.minGrade);
        let n = 0;
        for (let i = min; i < list.length; i++) n += _num(counts[list[i].id]);
        return Math.floor(n);
    },

    /** Hand over what you can of an order. → { ok, text, paid, qty } */
    deliver(player, world, settlement, orderId) {
        const board = CraftDepth.state(player).orders && CraftDepth.state(player).orders[`${settlement.q},${settlement.r}`];
        const o = board && board.list.find(x => x.id === orderId);
        if (!o) return { ok: false, text: 'That order is gone.' };
        const day = _num(world && world.day, 1);
        if (o.deadline < day) return { ok: false, text: 'Too late: they have bought elsewhere.' };
        const left = o.qty - o.delivered;
        const have = CraftWorks.deliverable(player, o);
        const qty = Math.min(left, have);
        if (qty < 1) return { ok: false, text: `You have nothing of ${_name(o.item)} at ${o.minGrade} or better.` };
        const R = CraftWorks.config().orders || {};
        const total = _r2(qty * o.unit);
        const paid = Economy.drawTown(settlement, total);
        // The pieces go: lowest grade that meets the order first
        Crafting.onSold(player, o.item, qty);
        const list = Grades.list();
        let need = qty;
        for (let i = Grades.index(o.minGrade); i < list.length && need > 0; i++) {
            const k = Math.min(need, _num(Grades.counts(player, o.item)[list[i].id]));
            if (k > 0) { Grades.remove(player, o.item, k, { grade: list[i].id }); need -= k; }
        }
        player.gold = _r2(_num(player.gold) + paid);
        Ledger.record(player, 'jobs', paid);
        if (SettlementMarket.tracks(o.item)) SettlementMarket.add(settlement, o.item, qty);
        o.delivered += qty;
        const st = CraftDepth.state(player);
        const gain = _r2(_num(R.renownPerOrder, 0.5) * (o.rich ? 2 : 1) * Math.max(1, Grades.index(o.minGrade)));
        st.renown = _r2(st.renown + gain);
        player.renown = _r2(_num(player.renown) + gain);
        const notes = CraftWorks.guildNotice(player, settlement, o.item, qty, paid);
        if (o.delivered >= o.qty) board.list = board.list.filter(x => x.id !== o.id);
        const short = paid < total - 0.005;
        return {
            ok: true, qty, paid, total, renown: gain, notes,
            text: `You deliver ${qty} ${_name(o.item)} to ${o.who}${short ? ` and are paid ${paid} of ${total} gold (the town's purse is short)` : `: ${paid} gold`}.`,
        };
    },
};
