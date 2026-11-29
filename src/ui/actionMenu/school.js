// ActionMenu — Schools & Letters: the town's letters (how many read and write,
// and how that has moved over the decades), its schools (the parish, the
// town school, the church's and the guild's money, the one you endowed), what
// its letters change (taxes, posters, rumour, trust, a new law), your own
// letters and lessons, your children's, and endowing a school here
// (systems/literacy.js, systems/townSchool.js). Opened from the town's action
// menu ('town_school') and the town info box. Buttons route through
// data-am-act → ActionMenu.schoolAct.
import { ActionMenu } from './_ref.js';
import { Literacy } from '../../systems/literacy.js';
import { TownSchool } from '../../systems/townSchool.js';
import { lede, chips, rowList, card, price, purse, more, esc } from './uiKit.js';
import { Utils } from '../../core/utils.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { InnerMap } from '../../world/innerMap.js';

const pct = r => (r == null ? '—' : `${Math.round(r * 100)}`);
const fx = (f, good = true) => {
    const d = Math.round((f - 1) * 100);
    if (!d) return 'as anywhere';
    return `<span style="color:${(d > 0) === good ? '#9fd89f' : '#e0a080'};">${d > 0 ? '+' : ''}${d}%</span>`;
};

function _here(game) {
    const t = game.world.getTile(game.player.q, game.player.r);
    return (t && t.settlement) || null;
}

function _lettersCard(v) {
    let body = `<div style="font-size:12px;"><b>${pct(v.rate)} in 100</b> of the grown folk of ${esc(v.name)} can read and write${v.src === 'folk' ? ` (of the ${v.known} you could count)` : ' (by report)'}.</div>`;
    if (v.ago.length) body += `<div style="font-size:11px; color:var(--text-secondary);">${v.ago.map(a => `${a.years} years ago: ${pct(a.rate)}`).join(' · ')}</div>`;
    const e = v.effects;
    const rows = [
        { icon: '💰', name: 'Taxes', desc: 'The tax rolls are read and paid as posted', side: fx(e.tax) },
        { icon: '📜', name: 'A new law', desc: 'A posted law understood: the realm grumbles less at a change', side: fx(1 / Math.max(0.01, e.law)) },
        { icon: '📜', name: 'The notice board', desc: 'The watch know a wanted face from the posters', side: fx(e.notices) },
        { icon: '🗣️', name: 'Word of mouth', desc: 'How much a tale changes in the telling', side: fx(e.oral, false) },
        { icon: '📰', name: 'Broadsheets', desc: 'How fast a written tale goes round', side: fx(e.written) },
        { icon: '🏦', name: 'Written receipts', desc: 'Trust in a bank\'s paper and a contract', side: e.trust ? `<span style="color:${e.trust > 0 ? '#9fd89f' : '#e0a080'};">${e.trust > 0 ? '+' : ''}${Math.round(e.trust * 100)}</span>` : 'as anywhere' },
    ];
    body += more('What its letters change here ▸', rowList(rows));
    return card(body, { icon: '📖', title: 'The town\'s letters', side: esc(v.type || '') });
}

function _schoolsCard(v) {
    const rows = [];
    const s = v.school;
    if (s) {
        const pupils = Object.entries(s.pupils || {}).map(([k, n]) => `${n} ${k === 'parish' ? 'at the parish school' : k === 'grammar' ? 'at the town school' : k === 'tutor' ? 'with tutors' : k === 'yours' ? 'at your class' : k === 'adult' ? 'grown folk at the evening class' : 'in the church\'s learning'}`).join(', ');
        rows.push({ icon: '⛪', name: 'The parish school', desc: s.priest ? `${esc(s.priest)} teaches letters and scripture` : 'No priest here: no parish school', side: s.priest ? 'open' : '—', tone: s.priest ? 'good' : '' });
        // (towns, cities and capitals keep a town school of their own: data/townSchool.json kinds.grammar.towns)
        const grammarTown = (TownSchool.config().kinds.grammar.towns || []).includes(v.type);
        if (v.founded || v.endowed || grammarTown) rows.push({ icon: '🏫', name: 'The town school', desc: `${s.master ? `${esc(s.master)} is its master` : 'No master'}${v.endowed ? ' · endowed by you' : v.founded ? ` · founded by ${esc(v.founded.by)}` : ' · kept by the parents\' fees'}`, side: s.master ? `fund ${Utils.formatGold(v.fund)}g` : '—', tone: s.master ? 'good' : '' });
        if (v.church) rows.push({ icon: '✝️', name: 'The church\'s school', desc: `The church tithes for its pupils${v.church.given ? ` (${Utils.formatGold(v.church.given)}g so far)` : ''}`, side: 'yearly' });
        if (v.guild) rows.push({ icon: '⚒️', name: `${esc(v.guild.name)}'s money`, desc: `Keeps its apprentices at their letters${v.guild.given ? ` (${Utils.formatGold(v.guild.given)}g so far)` : ''}`, side: 'yearly' });
        if (pupils) rows.push({ icon: '🎒', name: 'Pupils this year', desc: pupils, side: '' });
    }
    return rowList(rows, '🏫 Schools');
}

/**
 * Send for a schoolmaster from another town (systems/townSchool.js farCandidates):
 * where the town keeps a town school (or has no teacher at all) but no lettered
 * townsperson of its own to keep it. The one on the way, with Call it off.
 */
function _farMasterSection(game, s, v) {
    const { player, world } = game;
    const folk = s.folk;
    if (!folk) return '';
    const day = world.day;
    if (TownSchool.ownMaster(world, folk, day)) return '';
    const grammarTown = (TownSchool.config().kinds.grammar.towns || []).includes(s.type);
    const noTeacher = !TownSchool.priest(folk);
    if (!(grammarTown || v.founded || v.endowed || noTeacher)) return '';
    const coming = TownSchool.farComing(player, s);
    if (coming) {
        const left = Math.max(0, (coming.arrives || 0) - (day || 0));
        return rowList([
            { icon: '🧳', name: `${esc(coming.name)} is on the way`, desc: `From ${esc(coming.from.town || 'afar')} · arrives ${left ? `in ${left} day${left === 1 ? '' : 's'}` : 'today'} · to keep the school`, side: 'coming', tone: 'good' },
            { icon: '✋', name: 'Call it off', desc: 'They stay at home (what you paid them is theirs)', side: '', tone: 'bad', act: 'schoolAct', args: ['calloffMaster'] },
        ], '🏫 Schoolmaster sent for');
    }
    const far = TownSchool.farCandidates(player, world, s);
    const gold = player.gold || 0;
    const rows = far.map(c => ({
        icon: '🧳',
        name: `Send for ${esc(c.name)}`,
        desc: `${c.isMaster ? `Schoolmaster of ${esc(c.town)}` : `${esc(c.role || 'townsperson')} of ${esc(c.town)}`}, ${c.age}, letters ${c.lit} · ${c.dist} hexes away, ${c.days} day${c.days === 1 ? '' : 's'} on the road · comes to live here with their family${c.onlyMaster ? ` · <span style="color:#f0b35a;">${esc(c.town)}'s only schoolmaster</span>` : ''}`,
        side: price(c.total, gold >= c.total),
        title: `The journey ${Utils.formatGold(c.travel)}g and a settling purse ${Utils.formatGold(c.settle)}g, paid now into their purse`,
        off: gold < c.total, why: `Their journey and settling purse come to ${Utils.formatGold(c.total)}g.`,
        act: 'schoolAct', args: ['sendMaster', [c.q, c.r, c.id]],
    }));
    if (!rows.length) rows.push({ icon: '🧳', name: 'No schoolmaster elsewhere will come', desc: 'No town near enough has a lettered hand to spare', off: true, side: '' });
    return rowList(rows, `🧳 Send for a schoolmaster from afar${noTeacher ? ' — no one here can teach' : ''}`);
}

/** A bar of letters out of 100, the line where one writes marked. */
function _letters(lit) {
    const w = Math.max(0, Math.min(100, lit));
    const at = TownSchool.config().writeAt;
    return `<span style="display:inline-block;width:60px;height:6px;border-radius:3px;background:rgba(255,255,255,0.1);position:relative;vertical-align:middle;margin-right:6px;">`
        + `<span style="position:absolute;left:0;top:0;bottom:0;width:${w}%;border-radius:3px;background:${lit >= at ? '#9fd89f' : '#f5c542'};"></span>`
        + `<span style="position:absolute;left:${at}%;top:-2px;bottom:-2px;width:1px;background:rgba(255,255,255,0.5);"></span></span>${Math.round(lit * 10) % 10 ? (Math.round(lit * 10) / 10).toFixed(1) : Math.round(lit)}/100`;
}

const _KIND_AT = { parish: 'the parish school', grammar: 'the town school', yours: 'your class' };

/** The town's pupils and how far each has got (systems/literacy.js pupils). */
function _pupilsSection(game, s) {
    const P = Literacy.pupils(game.world, s);
    if (!P.children.length && !P.adults.length && !P.lettered.length) return '';
    const yrs = y => (y >= 1 ? `${Math.floor(y)} yr${Math.floor(y) === 1 ? '' : 's'}` : 'this year');
    const row = (r, adult) => ({
        icon: r.yours ? '🧑‍🏫' : adult ? '🕯️' : '🎒',
        name: `${esc(r.name)}${r.yours ? ' <span style="color:#ffcf6a;font-size:11px;">your pupil</span>' : ''}`,
        desc: `${adult ? 'Grown' : 'Child'}, ${r.age} · at ${_KIND_AT[r.kind] || 'school'} · ${yrs(r.yrs)}${r.writes ? ' · <span style="color:#9fd89f;">can write</span>' : ''}`,
        side: _letters(r.lit),
    });
    const cap = 12;
    let h = '';
    const kids = P.children.map(r => row(r, false));
    if (kids.length) h += rowList(kids.slice(0, cap), `🎒 The children at school (${kids.length})`) + (kids.length > cap ? `<div style="font-size:11px;color:var(--text-secondary);">…and ${kids.length - cap} more</div>` : '');
    const grown = P.adults.map(r => row(r, true));
    if (grown.length) h += rowList(grown.slice(0, cap), `🕯️ Grown folk at their letters (${grown.length})`) + (grown.length > cap ? `<div style="font-size:11px;color:var(--text-secondary);">…and ${grown.length - cap} more</div>` : '');
    if (P.lettered.length) {
        const mine = P.lettered.filter(r => r.yours).length;
        h += rowList([{ icon: '✍️', name: `${P.lettered.length} grown folk here learned to write at the evening class`, desc: `${mine ? `${mine} of them at your night school · ` : ''}${P.lettered.slice(0, 6).map(r => esc(r.name)).join(', ')}${P.lettered.length > 6 ? '…' : ''}`, side: '' }]);
    }
    return h;
}

function _youCard(game, v, s) {
    const { player, world } = game;
    const rows = [];
    const lv = v.you.lv;
    rows.push({ icon: '✍️', name: 'Your letters', desc: lv == null ? 'Not yet reckoned' : v.you.canWrite ? 'You read and write your own letters' : v.you.canRead ? 'You read, haltingly; a scribe writes your letters (a fee each)' : 'You cannot read: books are closed to you, and letters are read to you', side: lv == null ? '' : `${Math.floor(lv)}/100` });
    if (s && s.folk) {
        const t = Literacy.lessonTerms(player, world, s);
        rows.push({ icon: '📚', name: 'Take a lesson', desc: t.teacher ? `${esc(t.teacher)} teaches grown pupils too` : '', side: price(t.fee, t.ok), off: !t.ok, why: esc(t.reason || ''), act: 'schoolAct', args: ['lesson'] });
        // Teach the town's children yourself (systems/literacy.js teach)
        const tt = Literacy.teachTerms(player, world, s);
        const P = TownSchool.config().player;
        const tdesc = tt.kind === 'yours'
            ? `${esc(s.name)} has no priest and no school: keep a class and its children learn their letters from you`
            : `Help keep the school: more of the town's children are sent to it`;
        rows.push({ icon: '🧑‍🏫', name: 'Teach the children', desc: `${tdesc} · a morning (${tt.hours} h), paid a little a pupil${tt.days ? ` · ${tt.days} of ${P.fullDays} classes this year` : ''}`, side: tt.ok ? `${tt.hours} h` : '', off: !tt.ok, why: esc(tt.reason || ''), act: 'schoolAct', args: ['teach'] });
        // The night school: the grown folk who cannot write, after their day's work
        const nt = Literacy.teachTerms(player, world, s, 'night');
        const ndesc = nt.kind === 'yours'
            ? `Grown folk of ${esc(s.name)} who cannot write learn their letters from you by candlelight`
            : 'Help keep the evening class: more of the town\'s grown folk come to learn to read and write';
        rows.push({ icon: '🕯️', name: 'Hold a night school', desc: `${ndesc} · an evening (${nt.hours} h), paid a little a pupil${nt.days ? ` · ${nt.days} of ${P.fullDays} nights this year` : ''}`, side: nt.ok ? `${nt.hours} h` : '', off: !nt.ok, why: esc(nt.reason || ''), act: 'schoolAct', args: ['teach', 'night'] });
    }
    for (const c of v.children) {
        rows.push({ icon: '🧒', name: esc(c.name), desc: `Age ${c.age}${c.tutor ? ' · tutored' : ''}${c.lit == null ? ' · not yet at letters' : ''}`, side: c.lit == null ? '' : `${c.lit}/100`, note: c.lit != null && c.lit < 50 && c.age >= 10 ? 'A tutor (Raising) or a learning focus would help' : '' });
    }
    return rowList(rows, '✍️ You and yours');
}

function _endowSection(game, s) {
    const { player, world } = game;
    const v = s.folk && s.folk.school;
    if (v && v.endowed && !v.endowed.closed) {
        const en = v.endowed;
        return rowList([
            { icon: '🏫', name: 'Your school', desc: `${Utils.formatGold(en.wage)}g wage and ${Utils.formatGold(en.fund)}g to the fund each month${en.missed ? ` · ${en.missed} month${en.missed === 1 ? '' : 's'} unpaid` : ''}${en.spent ? ` · ${Utils.formatGold(en.spent)}g so far` : ''}`, side: 'endowed', tone: en.missed ? 'warn' : 'good' },
            { icon: '🚪', name: 'Stop paying for it', desc: 'The school closes; its children go back to work', act: 'schoolAct', args: ['close'], tone: 'bad', side: '' },
        ], '🏛️ Your endowment');
    }
    const t = Literacy.endowTerms(player, world, s);
    if (v && v.founded && !t.ok) return '';
    const mats = t.materials ? Object.entries(t.materials.fromStore || {}).map(([id, n]) => `${n} ${id} from your store-room`).concat(Object.entries(t.materials.fromPacks).map(([id, n]) => `${n} ${id} from your packs`)).concat(Object.entries(t.materials.toBuy).map(([id, n]) => `${n} ${id} bought here`)).join(', ') : '';
    const rows = [];
    const cands = (t.candidates || []).slice(0, 5);
    if (!cands.length) {
        rows.push({ icon: '🏫', name: `Endow a school in ${esc(s.name)}`, off: true, why: esc(t.reason || ''), side: price(t.total, false) });
    } else {
        for (const c of cands) {
            rows.push({
                icon: '🏫', name: `Endow a school with ${esc(c.name)} as master`,
                desc: `${esc(c.role)}, ${c.age}, letters ${c.lit} · ${mats || 'its planks and stone'} · then ${Utils.formatGold(t.wage)}g + ${Utils.formatGold(t.fund)}g a month`,
                title: 'More of the town sends its children to learn their letters, and more each year it stands.',
                side: price(t.total, t.ok), off: !t.ok, why: esc(t.reason || ''), act: 'schoolAct', args: ['endow', c.id],
            });
        }
    }
    return rowList(rows, '🏛️ Endow a school');
}

Object.assign(ActionMenu, {
    /** Schools & Letters for the town you stand in. */
    showSchool(game, message = null) {
        const { player, world } = game;
        const s = _here(game);
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'gold' : 'bad' });
        if (!s) {
            html += lede('There is no town here to keep a school.');
            html += _youCard(game, Literacy.view(player, world, null), null);
            game.ui.showCustomPanel('📖 Schools & Letters', html + '</div>');
            return;
        }
        // (a town not yet walked through has its people reckoned now: systems/townsfolk.js seed)
        if (!s.folk) { try { Townsfolk.seed(s, world, { q: player.q, r: player.r }); } catch (e) { /* no roster: the panel reads by report */ } }
        const v = Literacy.view(player, world, s);
        html += lede(`Who can read in ${esc(s.name)}, who teaches them, and what it changes. Children taught at school grow into lettered folk; the rate moves with the decades.`);
        html += chips([purse(player.gold), ['📖', 'Letters', `${pct(v.rate)}/100`], ['🏫', 'Fund', `${Utils.formatGold(v.fund)}g`]]);
        html += _lettersCard(v);
        html += _schoolsCard(v);
        html += _farMasterSection(game, s, v);
        if (s.folk && v.school) {
            html += rowList([{ icon: '💰', name: 'Give 20g to the school fund', desc: 'More children sent, the poor\'s fees paid; the teacher and the parents think the better of you', side: price(20, (player.gold || 0) >= 20), off: (player.gold || 0) < 20, why: 'You haven\'t 20g.', act: 'schoolAct', args: ['donate', 20] }]);
            html += _endowSection(game, s);
        }
        html += _youCard(game, v, s);
        if (s.folk) html += _pupilsSection(game, s);
        html += '</div>';
        game.ui.showCustomPanel('📖 Schools & Letters', html);
    },

    /** Every button on the panel. */
    schoolAct(game, op, a = null) {
        const { player, world } = game;
        const s = _here(game);
        let res = { success: false, reason: 'There is no town here.' };
        if (s && op === 'lesson') res = Literacy.takeLesson(player, world, s);
        else if (s && op === 'teach') {
            res = Literacy.teach(player, world, s, a === 'night' ? 'night' : 'day');
            // (a morning at the slates: the clock moves on)
            if (res.success && res.hours && typeof InnerMap.passHours === 'function') InnerMap.passHours(res.hours);
        }
        else if (s && op === 'endow') res = Literacy.endow(player, world, s, a);
        else if (s && op === 'close') res = Literacy.closeEndowment(player, world, s);
        else if (s && op === 'sendMaster') {
            const [q, r, pid] = Array.isArray(a) ? a : [];
            res = TownSchool.sendForMaster(player, world, s, q, r, pid);
            if (res.success) res.text = `You send to ${res.candidate.town} for ${res.coming.name}, with ${Utils.formatGold(res.candidate.total)}g for the road and to settle. They should arrive in ${res.candidate.days} day${res.candidate.days === 1 ? '' : 's'}.`;
        } else if (s && op === 'calloffMaster') {
            res = TownSchool.callOffMaster(player, world, s);
            if (res.success) res.text = `You send word to ${res.name} not to come.`;
        }
        else if (s && op === 'donate') {
            const r = TownSchool.donate(player, world, s, Number(a) || 0);
            res = r.success ? { success: true, text: `You give ${Utils.formatGold(a)}g to the school of ${s.name}. ${r.touched ? `${r.touched} of the town think the better of you.` : ''}` } : r;
        }
        if (res.success) game.ui.updateStats(player, world);
        ActionMenu.showSchool(game, { ok: !!res.success, text: res.success ? res.text : res.reason });
    },
});
