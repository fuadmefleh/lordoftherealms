// ============================================
// LORD VOICE — what a ruler says in a royal audience
// ============================================
// The words of the Royal Audience (ui/actionMenu/lordAudience.js), out of
// data/lordVoice.json as voice nodes (core/voiceLines.js). Each line is chosen
// for the ruler's situation:
//   - their stance toward you (opinion + your reputation in the realm) and
//     their traits (ambitious, cautious, greedy, honorable, cruel, pious,
//     cunning, brave);
//   - war or peace: your side at war with theirs (CourtLetters.atWar), their
//     own wars (kingdom.wars), you as their sworn vassal;
//   - your fame in the realm (systems/fame.js stage) and your title (an office
//     of Titles, sworn to them or to another crown, a crown of your own);
//   - what they remember of you (world/npcLords.js memoryOf, lordMemory.json
//     deeds): the weightiest memory, a recent deed;
//   - the realm's troubles: famine (world event or the age's famine), plague
//     in one of its towns (systems/plague.js), a commons' rising
//     (systems/peasantRevolts.js), the age's crisis (systems/crises.js).
// Also the two follow-ups the talk can lead to, both real:
//   - serve: a vassal whose liege is at war swears, in person, to ride
//     against that enemy (CourtLetters.swearToRide: the same promise a call to
//     arms makes, kept by a campaign win within the term, broken if not);
//   - amends: the ruler names a price in gold for the worst grievance they
//     hold; the audience pays it into the crown's chests and the ruler
//     remembers 'amends_made'.
// Lines are picked by hash of the ruler, the day and the purpose; no RNG.
// World / player / kingdom / lord are passed in.

import { DataLoader } from '../core/dataLoader.js';
import { VoiceLines } from '../core/voiceLines.js';
import { Names } from '../core/names.js';
import { NPCLords } from '../world/npcLords.js';
import { Crises } from './crises.js';
import { PeasantRevolts } from './peasantRevolts.js';
import { Plague } from './plague.js';
import { CourtLetters } from './courtLetters.js';
import { Titles } from './titles.js';
import { Throne } from './throne.js';
import { Fame } from './fame.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _day = world => _num(world && world.day);

/** The amends' price and pace (data/lordVoice.json amendsCost, else these). */
const AMENDS = { base: 100, perWeight: 25, max: 2500, minGrudge: 6, everyDays: 365 };

export const LordVoice = {
    data() {
        const g = DataLoader._gamedata;
        return (g && g.lordVoice) || {};
    },

    amendsConfig() {
        return { ...AMENDS, ...(this.data().amendsCost || {}) };
    },

    /** warm / fav / neutral / cool / hostile, from opinion + reputation. */
    stance(total) {
        return total >= 50 ? 'warm' : total >= 20 ? 'fav' : total >= -10 ? 'neutral' : total >= -40 ? 'cool' : 'hostile';
    },

    /** "He"/"She", "His"/"Her", "father"/"mother" for the ruler (characterData knows; lords default to He). */
    pron(kingdom) {
        const r = kingdom && kingdom.characterData && kingdom.characterData.ruler;
        return r && r.gender === 'female' ? { he: 'She', his: 'Her', parent: 'mother' } : { he: 'He', his: 'His', parent: 'father' };
    },

    // ──────────── THE REALM'S STATE ────────────

    /** The realm's troubles now: { wars: [{id, name}], famine, plague: town|null, rebellion: {leader, town}|null, crisis: {kind, name}|null }. */
    troubles(world, kingdom) {
        const out = { wars: [], famine: false, plague: null, rebellion: null, crisis: null };
        if (!world || !kingdom) return out;
        for (const id of kingdom.wars || []) {
            const e = typeof world.getKingdom === 'function' ? world.getKingdom(id) : null;
            if (e && e.isAlive !== false) out.wars.push({ id: e.id, name: e.name });
        }
        for (const ev of (world.activeEvents || [])) {
            if (ev && ev.id === 'famine' && (ev.kingdomId == null || String(ev.kingdomId) === String(kingdom.id))) out.famine = true;
        }
        const rv = (PeasantRevolts.active(world) || []).find(x => x && String(x.kingdomId) === String(kingdom.id));
        if (rv) out.rebellion = { leader: (rv.leader && rv.leader.name) || 'a hedge-captain', town: (rv.townNames && rv.townNames[0]) || 'a market town' };
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : (typeof world.getAllSettlements === 'function' ? world.getAllSettlements() : []);
        for (const s of views || []) {
            if (!s || String(s.kingdom) !== String(kingdom.id)) continue;
            const live = (typeof world.getTile === 'function' && (world.getTile(s.q, s.r) || {}).settlement) || s;
            let sick = false;
            try { sick = Plague.isPlague(world, live); } catch (e) { sick = false; }
            if (sick) { out.plague = live.name || s.name; break; }
        }
        let c = null;
        try { c = Crises.active(world); } catch (e) { c = null; }
        if (c && c.kind) out.crisis = { kind: c.kind, name: c.name || c.kind };
        return out;
    },

    // ──────────── THE CONTEXT OF A LINE ────────────

    /**
     * Everything a line is chosen by: { player, world, kingdom, lord, total,
     * stance, liege, atWar, trouble, fame, keys, vars }. `total` is the
     * ruler's opinion + your reputation (the audience's ring).
     */
    context(player, world, kingdom, lord, total) {
        const stance = this.stance(_num(total));
        const liege = !!(player && player.allegiance === kingdom.id);
        const atWar = !!(player && world && CourtLetters.atWar(player, world, kingdom.id));
        const trouble = this.troubles(world, kingdom);
        let fame = null;
        try { fame = Fame.stageIn(player, kingdom.id); } catch (e) { fame = null; }
        const mem = NPCLords.memoryOf(lord, _day(world));
        const top = mem[0];
        const bad = mem.filter(m => m.weight < 0).sort((a, b) => a.weight - b.weight)[0];
        const good = mem.filter(m => m.weight > 0).sort((a, b) => b.weight - a.weight)[0];
        const keys = [stance, ...(lord.traits || []).map(t => (t && t.id) || t)];
        if (liege) keys.push('liege');
        if (atWar) keys.push('atWar');
        if (fame && fame.id) keys.push(fame.id);
        if (trouble.wars.length) keys.push('war');
        if (trouble.famine) keys.push('famine');
        if (trouble.plague) keys.push('plague');
        if (trouble.rebellion) keys.push('rebellion');
        if (trouble.crisis) keys.push(`crisis_${trouble.crisis.kind}`);
        if (top && Math.abs(top.weight) >= 4) keys.push(top.weight > 0 ? 'remembersGood' : 'remembersBad', `deed_${top.key}`);
        const label = m => `${m.label}${m.note ? ` (${m.note})` : ''}`;
        const vars = {
            you: (player && (player.firstName || player.name)) || 'stranger',
            realm: Names.realm(kingdom.name),
            ruler: lord.name,
            enemy: trouble.wars[0] ? Names.realm(trouble.wars[0].name) : 'our enemies',
            enemies: trouble.wars.slice(1).map(w => Names.realm(w.name)).join(', ') || 'others',
            title: this.titleWord(player, world, kingdom),
            fame: fame ? String(fame.label || fame.id).toLowerCase() : 'unknown',
            town: trouble.plague || 'a town of ours',
            rebel: trouble.rebellion ? trouble.rebellion.leader : 'a rebel',
            rebelTown: trouble.rebellion ? trouble.rebellion.town : 'a town of ours',
            crisis: trouble.crisis ? trouble.crisis.name : 'these times',
            memory: top ? label(top) : 'our last meeting',
            grudge: bad ? label(bad) : 'old quarrels',
            kindness: good ? label(good) : 'old courtesies',
        };
        return { player, world, kingdom, lord, total: _num(total), stance, liege, atWar, trouble, fame, mem, keys, vars };
    },

    /** Your title in the ruler's eyes: an office, a vassal of theirs, a crown, another's vassal, or ''. */
    titleKind(player, world, kingdom) {
        if (!player) return '';
        if (Throne.ruledKingdom(player, world)) return 'ruler';
        if (player.allegiance === kingdom.id) return Titles.getActiveTitle(player) ? 'office' : 'vassal';
        if (player.allegiance) return 'foreign';
        return '';
    },

    titleWord(player, world, kingdom) {
        const t = player && Titles.getActiveTitle(player);
        if (t && player.allegiance === kingdom.id) return t.name;
        const r = player && Throne.ruledKingdom(player, world);
        if (r) return `ruler of ${Names.realm(r.name)}`;
        return player && player.title ? player.title : 'a wanderer';
    },

    /** A line of a node at `path` (e.g. 'replies.gift') for this context. */
    say(ctx, nodeOrPath, key, extra = {}) {
        const node = typeof nodeOrPath === 'string' ? nodeOrPath.split('.').reduce((n, k) => (n ? n[k] : null), this.data()) : nodeOrPath;
        const seed = `lord:${ctx.kingdom.id}:${ctx.lord.name}:${_day(ctx.world)}:${key}`;
        return VoiceLines.say(node, ctx.keys, seed, { ...ctx.vars, ...extra });
    },

    // ──────────── THE OPENING AND THE PARTING ────────────

    /** A line the lord opens with when a memory weighs on them, or '' (the deed's own recall; an heir speaks of a parent). */
    recall(kingdom, lord, day) {
        const m = NPCLords.memoryOf(lord, day)[0];
        if (!m || Math.abs(m.weight) < 4) return '';
        if (m.inherited) {
            return `My ${this.pron(kingdom).parent}${m.from ? `, ${m.from},` : ''} spoke of you — of ${m.label}. ${m.weight >= 0 ? 'Kindly.' : 'Not kindly.'} `;
        }
        return m.recall ? `${m.recall} ` : '';
    },

    /** The ruler's first words: a memory of you, the greeting of their stance, then (unless they are hostile) the trouble on them. */
    greeting(ctx) {
        const parts = [this.recall(ctx.kingdom, ctx.lord, _day(ctx.world)).trim(), this.say(ctx, 'greeting', 'greet')];
        const t = ctx.trouble;
        const which = ctx.atWar || ctx.stance === 'hostile' ? null
            : t.wars.length ? 'war' : t.rebellion ? 'rebellion' : t.plague ? 'plague' : t.famine ? 'famine' : t.crisis ? `crisis_${t.crisis.kind}` : null;
        if (which) parts.push(this.say(ctx, (this.data().opener || {})[which], `opener:${which}`));
        return parts.filter(Boolean).join(' ');
    },

    farewell(ctx) {
        return this.say(ctx, 'farewell', 'bye');
    },

    /** An answer to an act ('gift', 'tradeOk', 'pledge', …: data replies). */
    reply(ctx, act, extra = {}) {
        return this.say(ctx, `replies.${act}`, `reply:${act}`, extra);
    },

    // ──────────── TALK ────────────

    /**
     * "How fare your lands?" → { lines, follow }: their wars (or yours with
     * them), famine, plague, a rising, the age's crisis, else peace. A vassal
     * whose liege is at war may ask how to serve (follow 'serve').
     */
    affairs(ctx) {
        const A = this.data().affairs || {};
        const t = ctx.trouble;
        const lines = [];
        const follow = [];
        if (ctx.atWar) lines.push(this.say(ctx, A.warYou, 'affairs:warYou'));
        else if (t.wars.length) {
            lines.push(this.say(ctx, A.war, 'affairs:war'));
            if (t.wars.length > 1) lines.push(this.say(ctx, A.warMany, 'affairs:warMany'));
        }
        if (t.rebellion) lines.push(this.say(ctx, A.rebellion, 'affairs:rebellion'));
        if (t.plague) lines.push(this.say(ctx, A.plague, 'affairs:plague'));
        if (t.famine) lines.push(this.say(ctx, A.famine, 'affairs:famine'));
        if (t.crisis) lines.push(this.say(ctx, (A.crisis || {})[`crisis_${t.crisis.kind}`], 'affairs:crisis'));
        if (!lines.length) lines.push(this.say(ctx, A.peace, 'affairs:peace'));
        if (!ctx.atWar && t.wars.length) {
            if (this.serveOffer(ctx)) follow.push(this.follow('serve'));
            else if (!ctx.liege && !ctx.player.allegiance && ctx.stance !== 'hostile' && ctx.stance !== 'cool') lines.push(this.say(ctx, A.askOath, 'affairs:askOath'));
        }
        return { lines: lines.filter(Boolean), follow };
    },

    /**
     * "What do you make of me?" → { lines, follow }: their stance, your title
     * and fame, a recent deed, the worst grudge (or best kindness). If a
     * grudge weighs on them and they would take amends, follow 'amends'.
     */
    regard(ctx) {
        const D = this.data();
        const lines = [this.say(ctx, (D.you || {})[ctx.stance], 'you:stance')];
        const tk = this.titleKind(ctx.player, ctx.world, ctx.kingdom);
        if (tk) lines.push(this.say(ctx, (D.title || {})[tk], 'you:title'));
        if (ctx.fame && ctx.fame.id) lines.push(this.say(ctx, (D.fame || {})[ctx.fame.id], 'you:fame'));
        // A deed of the last season, in their own words (else the deed's recall)
        const day = _day(ctx.world);
        const recent = ctx.mem.filter(m => !m.inherited && day - _num(m.day) <= 90).sort((a, b) => b.day - a.day)[0];
        if (recent) {
            const node = (D.deeds || {})[recent.key] || recent.recall;
            if (node) lines.push(this.say(ctx, node, `you:deed:${recent.key}`));
        }
        const bad = ctx.mem.filter(m => m.weight < 0);
        const good = ctx.mem.filter(m => m.weight > 0);
        if (bad.length && (!recent || recent.key !== bad.sort((a, b) => a.weight - b.weight)[0].key)) lines.push(this.say(ctx, D.grudge, 'you:grudge'));
        else if (good.length && ctx.stance !== 'hostile' && (!recent || recent.weight < 0)) lines.push(this.say(ctx, D.kindness, 'you:kindness'));
        const follow = this.amendsOffer(ctx) ? [this.follow('amends')] : [];
        return { lines: lines.filter(Boolean), follow };
    },

    /** A follow-up question, labelled from the data: { id, icon, label }. */
    follow(id) {
        const f = (this.data().followUps || {})[id] || {};
        return { id, icon: f.icon || '↪️', label: f.label || 'Go on.' };
    },

    // ──────────── HOW CAN I SERVE ────────────

    /** The war a sworn vassal could swear to ride in: { enemyId, enemyName, days } or null (or { already } if sworn against all). */
    serveOffer(ctx) {
        if (!ctx.liege || ctx.atWar) return null;
        const promises = CourtLetters.state(ctx.player).promises || [];
        const free = ctx.trouble.wars.find(w => !promises.some(p => p.liegeId === ctx.kingdom.id && p.enemyId === w.id));
        if (!free) return null;
        return { enemyId: free.id, enemyName: free.name, days: CourtLetters.ridePromiseDays() };
    },

    /** Their answer to "How can I serve?" → { line, offer } (offer: the ride, or null with why). */
    serve(ctx) {
        const S = this.data().serve || {};
        const o = this.serveOffer(ctx);
        if (o) return { line: this.say(ctx, S.ride, 'serve:ride', { enemy: Names.realm(o.enemyName), days: o.days }), offer: o };
        const sworn = (CourtLetters.state(ctx.player).promises || []).find(p => p.liegeId === ctx.kingdom.id);
        return { line: sworn ? this.say(ctx, S.already, 'serve:already', { enemy: Names.realm(sworn.enemyName) }) : this.say(ctx, (this.data().affairs || {}).askOath, 'serve:oath'), offer: null };
    },

    /** Swear it: the promise is real (CourtLetters), kept or broken by the campaign. → { success, line, text } */
    swear(ctx, offer) {
        const res = CourtLetters.swearToRide(ctx.player, ctx.world, ctx.kingdom, offer.enemyId);
        if (!res.success) return res;
        const enemy = Names.realm(res.enemyName);
        return {
            ...res,
            line: this.say(ctx, (this.data().serve || {}).sworn, 'serve:sworn', { enemy, days: res.days }),
            text: `🤝 Sworn: win a campaign battle against ${enemy} for ${Names.realm(ctx.kingdom.name)} within ${res.days} days (Realm Politics → Campaign), or break your word (−10 reputation; they remember it).`,
        };
    },

    // ──────────── AMENDS ────────────

    /** The grudge they would take gold for: { price, grudge } or null (with ctx.amendsWhy: 'atWar' | 'none' | 'recent'). */
    amendsOffer(ctx) {
        const C = this.amendsConfig();
        const bad = ctx.mem.filter(m => m.weight < 0).sort((a, b) => a.weight - b.weight)[0];
        if (ctx.atWar) return null;
        if (!bad || -bad.weight < C.minGrudge) return null;
        if (ctx.mem.some(m => m.key === 'amends_made' && !m.inherited && _day(ctx.world) - _num(m.day) < C.everyDays)) return null;
        const price = Math.min(C.max, Math.round((C.base + C.perWeight * -bad.weight) / 10) * 10);
        return { price, grudge: `${bad.label}${bad.note ? ` (${bad.note})` : ''}`, key: bad.key };
    },

    /** Their answer to "How might I make amends?" → { line, offer }. */
    amends(ctx) {
        const M = this.data().amends || {};
        const o = this.amendsOffer(ctx);
        if (o) return { line: this.say(ctx, M.pitch, 'amends:pitch', { price: o.price, grudge: o.grudge }), offer: o };
        const recent = ctx.mem.some(m => m.key === 'amends_made' && !m.inherited && _day(ctx.world) - _num(m.day) < this.amendsConfig().everyDays);
        return { line: this.say(ctx, ctx.atWar ? M.atWar : recent ? M.recent : M.none, 'amends:no'), offer: null };
    },
};
