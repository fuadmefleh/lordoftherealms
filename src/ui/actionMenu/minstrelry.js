// ActionMenu — Music, song and the stage (systems/minstrelry.js) and the
// town's contests (systems/contests.js). Opened from the 'minstrel' and
// 'contests' actions in a town; buttons route through data-am-act →
// minstrelryAct / contestAct.
import { ActionMenu } from './_ref.js';
import { Minstrelry } from '../../systems/minstrelry.js';
import { Contests } from '../../systems/contests.js';
import { esc, lede, chips, card, rowList, price, purse } from './uiKit.js';
import { Utils } from '../../core/utils.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _town = (game) => {
    const t = game.world.getTile(game.player.q, game.player.r);
    return (t && t.settlement) || null;
};
const _stars = (n) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 4 - n));
const TABS = [['play', '🎵 Play'], ['learn', '📖 Learn'], ['songs', '🎶 Ballads'], ['stage', '🎭 Troupe & Stage'], ['standing', '🏅 Standing']];

function _tabs(tab) {
    return `<div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:6px;">${TABS.map(([id, label]) =>
        `<button type="button" data-am-act="minstrelryAct" data-am-args='${esc(JSON.stringify(['tab', id]))}' style="padding:4px 10px; border-radius:6px; border:1px solid ${id === tab ? 'rgba(245,197,66,0.7)' : 'rgba(255,255,255,0.12)'}; background:${id === tab ? 'rgba(245,197,66,0.16)' : 'rgba(255,255,255,0.04)'}; color:#ece2c8; cursor:pointer; font-size:12px;">${label}</button>`).join('')}</div>`;
}

function _setHtml(game, s, set) {
    const { player } = game;
    const V = Minstrelry.venues()[set.venue];
    const st = Minstrelry.state(player);
    let html = lede(`${V.icon} ${esc(V.name)} at ${esc(s.name)}: round ${set.round + 1} of ${set.rounds}. ${set.listeners} are listening; the room is ${set.warmth > 0.7 ? 'warm' : set.warmth < 0.4 ? 'cool' : 'attentive'}.`);
    if (set.lines.length) html += card(set.lines.map(l => `<div>${esc(l)}</div>`).join(''), { tone: '' });
    const manner = st.manner === 'bold' ? 'bold' : 'safe';
    html += rowList([
        { icon: '🤝', name: 'Steady', desc: 'Play it as it is written: little risk.', side: manner === 'safe' ? 'chosen' : '', act: 'minstrelryAct', args: ['manner', 'safe'] },
        { icon: '🔥', name: 'Bold', desc: 'Embellish, push the tempo: a bigger swing either way.', side: manner === 'bold' ? 'chosen' : '', act: 'minstrelryAct', args: ['manner', 'bold'] },
    ], 'Your manner');
    set.offerIds = set.offerIds && set.offerRound === set.round ? set.offerIds : Minstrelry.offer(player, set).map(x => x.id);
    set.offerRound = set.round;
    html += rowList(set.offerIds.map(id => {
        const song = Minstrelry.song(id);
        const used = set.used.includes(id);
        return {
            icon: '🎼', name: esc(song.title), desc: `${esc(song.culture)} · ${esc(song.mood)}${used ? ' · sung already tonight' : ''}`,
            side: `${V.mood[song.mood] >= 1.1 ? 'fits the house' : V.mood[song.mood] < 0.8 ? 'poor fit' : ''}`, act: 'minstrelryAct', args: ['song', id],
        };
    }), 'Choose a song');
    html += rowList([{ icon: '🚪', name: 'Stop playing', desc: 'Pack up without finishing.', act: 'minstrelryAct', args: ['abandon'] }]);
    return html;
}

function _playTab(game, s) {
    const { player, world } = game;
    const st = Minstrelry.state(player);
    const play = Minstrelry.playable(player);
    if (!st.pickInst || !play.includes(st.pickInst)) st.pickInst = play.includes('voice') ? (play.slice().sort((a, b) => Minstrelry.level(player, b) - Minstrelry.level(player, a))[0]) : play[0];
    const I = Minstrelry.instruments();
    let html = rowList(play.map(id => ({
        icon: I[id].icon, name: esc(I[id].name), desc: `level ${Minstrelry.level(player, id)}`, side: st.pickInst === id ? 'in hand' : '', act: 'minstrelryAct', args: ['inst', id],
    })), 'Play on');
    const venues = Minstrelry.venuesHere(player, world, s);
    html += rowList(venues.map(v => ({
        icon: v.def.icon, name: esc(v.def.name), desc: esc(v.def.payer === 'lord' ? 'Paid by the lord\'s treasury.' : v.def.payer === 'family' ? 'Paid by the family.' : 'Tips from the crowd, out of the town\'s purse.'),
        off: !!v.why, why: esc(v.why || ''), act: 'minstrelryAct', args: ['begin', v.id],
        side: v.def.fee ? `fee ${v.def.fee}g+` : '',
    })), `Where you can play in ${esc(s.name)}`);
    const rep = Minstrelry.repertoire(player);
    html += card(rep.length ? rep.map(r => `${esc(r.title)} <span style="color:#8f8a7e;">(${esc(r.culture)}, ${esc(r.mood)}${r.mastery >= 1 ? `, mastery ${Math.floor(r.mastery)}` : ''})</span>`).join('<br>') : 'You know no songs yet: see the Learn tab.', { title: `Your repertoire (${rep.length})`, icon: '📜' });
    const stv = Minstrelry.state(player);
    if (stv.patron) html += card(`In the household of ${esc(stv.patron.name)}: a retainer's wage so long as you play his hall now and then.`, { title: 'Patronage', icon: '👑' });
    return html;
}

function _learnTab(game, s) {
    const { player, world } = game;
    const I = Minstrelry.instruments();
    let html = rowList(Object.entries(I).map(([id, d]) => {
        const owns = Minstrelry.owns(player, id);
        const lvl = Minstrelry.level(player, id);
        const fee = Minstrelry.lessonFee(player, id);
        const rows = [{
            icon: d.icon, name: `${esc(d.name)} · level ${lvl}`, desc: owns ? `A lesson from a player here (up to level ${Minstrelry.teachCap(s)}).` : `You have no ${d.name.toLowerCase()}. A carpenter can make one (the craft bench).`,
            side: price(fee, player.gold >= fee), off: !owns, why: `Needs a ${esc(d.name.toLowerCase())} in your pack.`, act: 'minstrelryAct', args: ['lesson', id],
        }];
        if (owns && id !== 'voice' && lvl < 4) rows.push({ icon: '🤲', name: `Practise the ${esc(d.name.toLowerCase())}`, desc: 'Alone, for the hour. Free; it takes you to level 4.', act: 'minstrelryAct', args: ['practice', id] });
        if (id === 'voice' && lvl < 4) rows.push({ icon: '🤲', name: 'Practise your voice', desc: 'Free; it takes you to level 4.', act: 'minstrelryAct', args: ['practice', id] });
        return rows;
    }).flat(), 'Instruments');
    const here = Minstrelry.songsHere(player, world, s);
    html += rowList(here.map(x => {
        const fee = Minstrelry.songFee(x);
        return { icon: '🎼', name: esc(x.title), desc: `${esc(x.culture)} · ${esc(x.mood)} · difficulty ${x.difficulty}`, side: price(fee, player.gold >= fee), act: 'minstrelryAct', args: ['learnSong', x.id, 'local'] };
    }), `Songs the locals of ${esc(s.name)} will teach (${esc(Minstrelry.cultureOf(world, s) || '')})`);
    const inv = player.inventory || {};
    if (_num(inv.book) > 0 || _num(inv.rare_book) > 0) {
        const others = Minstrelry.songs().filter(x => !Minstrelry.state(player).songs[x.id]);
        html += rowList(others.map(x => ({ icon: '📖', name: esc(x.title), desc: `${esc(x.culture)} · ${esc(x.mood)} · from your book (an intelligence test)`, act: 'minstrelryAct', args: ['learnSong', x.id, 'book'] })), 'Songs from a book in your pack');
    } else html += lede('A book of songs in your pack would let you learn the songs of other peoples.');
    return html;
}

function _balladsTab(game, s) {
    const { player, world } = game;
    const st = Minstrelry.state(player);
    const subj = Minstrelry.subjects(player, 5);
    const fee = Minstrelry.balladFee(player);
    let html = lede('A ballad about a real deed of yours, or a rival\'s disgrace, spreads from town to town over the days. A song in your praise raises your name; a cruel one lowers it. A rival may pay for one against you.');
    const rows = [];
    for (const sj of subj) {
        const label = esc(sj.text.length > 60 ? sj.text.slice(0, 57) + '…' : sj.text);
        rows.push({ icon: '🌟', name: `Praise: ${label}`, desc: 'Have the town\'s bard make a song of it.', side: price(fee, player.gold >= fee), act: 'minstrelryAct', args: ['ballad', 'praise', sj.day, sj.text] });
    }
    if (!subj.length) rows.push({ icon: '🌟', name: 'A song of the road', desc: 'You have no chronicled deeds yet; the bard will make something up.', side: price(fee, player.gold >= fee), act: 'minstrelryAct', args: ['ballad', 'praise', 0, 'a deed of the road'] });
    html += rowList(rows, `Commission a ballad at ${esc(s.name)}`);
    const rivals = Minstrelry.rivalNames(player);
    if (rivals.length) {
        html += rowList(rivals.map(r => ({ icon: '🗡️', name: `Shame ${esc(r.name)}`, desc: 'A song of a rival House\'s disgrace.', side: price(fee, player.gold >= fee), act: 'minstrelryAct', args: ['ballad', 'rival', 0, 'the shame of their House', r.name] })), 'Against a rival');
    }
    if (Minstrelry.bestLevel(player) >= 3) html += rowList([{ icon: '✍️', name: 'Compose one yourself', desc: 'Free, at the cost of an hour: the verse is as good as your craft.', act: 'minstrelryAct', args: ['ballad', 'praise', 0, (subj[0] && subj[0].text) || 'a deed of the road', null, 1] }]);
    html += card(st.ballads.length ? st.ballads.slice(-6).reverse().map(b => `${b.kind === 'mock' ? '😈' : b.kind === 'rival' ? '🗡️' : '🌟'} ${esc(String(b.subject).slice(0, 60))} — sung in ${b.towns.length} ${b.towns.length === 1 ? 'town' : 'towns'}${b.done ? ' (it has run its course)' : ''}${b.by === 'rival' ? ' (a rival\'s)' : ''}`).join('<br>') : 'No songs about you yet.', { title: 'Songs abroad', icon: '🎶' });
    return html;
}

function _stageTab(game, s) {
    const { player, world } = game;
    const st = Minstrelry.state(player);
    const members = st.troupe.members;
    let html = lede(`Your players: ${members.length ? members.map(m => esc(m.name)).join(', ') : 'none yet'}. Plays pay best on a fair or feast day (${Minstrelry.isFestival(world, s) ? 'today is one' : 'today is not'}).`);
    html += rowList(members.map((m, i) => ({ icon: '🎭', name: esc(m.name), desc: `${esc(m.role)}, skill ${Math.round(m.skill * 100)}`, side: 'dismiss', act: 'minstrelryAct', args: ['dismiss', i] })), 'Your troupe');
    const T = Minstrelry.data().troupe || {};
    if (members.length < _num(T.maxSize, 5)) {
        html += rowList(Minstrelry.troupeCandidates(player, world, s).slice(0, 6).map(p => ({
            icon: '➕', name: esc(`${p.first} ${p.last}`), desc: 'A townsperson with a taste for the boards.', side: price(_num(T.hireFee, 12), player.gold >= _num(T.hireFee, 12)), act: 'minstrelryAct', args: ['hire', p.id],
        })), `Hire from ${esc(s.name)} (${_num(T.wagePerDay, 0.5)}g a day each)`);
    }
    html += rowList(Minstrelry.playsAvailable(player).map(p => ({
        icon: p.def.icon, name: esc(p.def.name), desc: esc(p.def.desc), off: !p.ok, why: `Needs a cast of ${p.need} (you and ${p.need - 1} more).`, side: p.def.target ? '⚠️ risky' : '', act: 'minstrelryAct', args: ['stagePanel', p.id],
    })), 'Stage a play');
    return html;
}

function _standingTab(game, s) {
    const { player, world } = game;
    const st = Minstrelry.state(player);
    const P = Minstrelry.data().patronage || {};
    const G = Minstrelry.data().guild || {};
    const rows = [];
    const seek = Minstrelry.canSeekPatron(player, world, s);
    rows.push({ icon: '👑', name: 'Ask the lord for his household', desc: `A retainer's wage (about ${Utils.formatGold(_num(P.wagePerDay, 0.6) * 7 * (1 + Minstrelry.bestLevel(player) * 0.4))}g a week), out of his treasury.`, off: !seek.ok, why: esc(seek.why || ''), act: 'minstrelryAct', args: ['patron'] });
    rows.push({ icon: '🏛️', name: st.guild ? `The Minstrels' Gild (${esc(Minstrelry.guildTitle(player) || 'member')})` : 'Join the Minstrels\' Gild', desc: st.guild ? 'You may enter the bards\' contests.' : 'Dues paid into the town; the gild\'s contests open to you.', side: st.guild ? 'member' : price(_num(G.dues, 20), player.gold >= _num(G.dues, 20)), off: !!st.guild, why: 'Already a member.', act: 'minstrelryAct', args: ['guild'] });
    let html = rowList(rows, 'Patronage and the gild');
    html += chips([['🎵', 'Sets', st.stats.sets], ['🎭', 'Plays', st.stats.plays], ['💰', 'Earned', `${Utils.formatGold(st.stats.earned)}g`], purse(player.gold)]);
    if (st.log.length) html += card(st.log.slice(0, 8).map(l => esc(l.text)).join('<br>'), { title: 'Recent', icon: '📜' });
    return html;
}

function _stagePick(game, s, playId) {
    const play = Minstrelry.plays()[playId];
    let html = lede(`${play.icon} ${esc(play.name)}: ${esc(play.desc)}`);
    const rows = [
        { icon: '🙏', name: 'Earnest', desc: 'Play it straight. Lowest risk of giving offence.', act: 'minstrelryAct', args: ['stage', playId, 'earnest'] },
        { icon: '😄', name: 'Ribald', desc: 'Fatten the jokes. The crowd likes it.', act: 'minstrelryAct', args: ['stage', playId, 'ribald'] },
    ];
    if (play.target) rows.push({ icon: '🎯', name: 'Pointed', desc: 'Name the targets with their own coats and faces. The crowd roars; the offence is likelier.', side: '⚠️', tone: 'warn', act: 'minstrelryAct', args: ['stage', playId, 'pointed'] });
    html += rowList(rows, 'How do you stage it?');
    html += rowList([{ icon: '⬅️', name: 'Back', act: 'minstrelryAct', args: ['tab', 'stage'] }]);
    return html;
}

function _contestPanel(game, s, msg) {
    const { player, world } = game;
    const st = Contests.state(player);
    let html = '<div style="font-size:12px; max-height:580px; overflow-y:auto;">';
    if (msg) html += card(esc(msg.text), { tone: msg.ok ? 'good' : 'bad' });
    const sess = st.active;
    if (sess) {
        const def = Contests.def(sess.id);
        const cur = Contests.current(player);
        html += lede(`${def.icon} ${esc(def.name)} at ${esc(sess.townName)}: ${esc(def.intro)}`);
        if (sess.pool > 0) html += chips([['🏆', 'Pool', `${Utils.formatGold(sess.pool)}g`], ['👥', 'Field', sess.entrants.length + 1]]);
        if (sess.lines.length) html += card(sess.lines.map(l => `<div>${esc(l)}</div>`).join(''));
        html += lede(`<b>${esc(cur.title)}.</b> ${esc(cur.text)}`);
        html += rowList(cur.choices.map(c => ({ icon: '➡️', name: esc(c.label), side: c.risk >= 0.12 ? 'risky' : c.risk <= 0.05 ? 'safe' : '', act: 'contestAct', args: ['choose', c.id] })), 'Your tactic');
        html += rowList([{ icon: '🚪', name: 'Withdraw', desc: 'You forfeit your fee.', act: 'contestAct', args: ['abandon'] }]);
        return html + '</div>';
    }
    const prog = Contests.programme(world, s);
    html += lede(prog.length ? `${esc(s.name)} holds its games today. Prizes are the entry fees and the town's own purse.` : `No games today at ${esc(s.name)}; they come with a fair or the first day of a season. A board is always to be had in the tavern.`);
    const row = (id) => {
        const def = Contests.def(id);
        const chk = Contests.canEnter(player, world, s, id);
        const rv = !def.board ? Contests.rival(player, world, id, false) : null;
        const champ = s.contests && s.contests[id];
        const bits = [esc(def.intro)];
        if (champ && champ.name) bits.push(`Reigning here: ${esc(champ.name)}.`);
        if (rv) bits.push(`Rival champion: ${esc(rv.name)} (${rv.beaten} beaten, ${rv.wins} wins).`);
        return { icon: def.icon, name: esc(def.name), desc: bits.join(' '), side: def.board ? '' : price(chk.fee != null ? chk.fee : Contests.fee(world, s, def), chk.ok), off: !chk.ok, why: esc(chk.why || ''), act: 'contestAct', args: ['begin', id] };
    };
    html += rowList(prog.map(row), 'Today\'s contests');
    html += rowList(Contests.boardGames().map(id => {
        const def = Contests.def(id);
        const r = Contests.rung(player, def.ladderKey);
        const base = row(id);
        base.desc = `${esc(def.intro)} Your opponent: ${esc(r.opp.name)} (rung ${r.rec.rung + 1} of ${r.rungs}); stake ${r.opp.stake}g a side.`;
        return base;
    }), 'At the tavern board');
    const titles = Contests.titles(player);
    if (titles.length) html += card(titles.map(esc).join('<br>'), { title: 'Your titles', icon: '🏆' });
    if (st.ribbons.length) html += card(st.ribbons.slice(0, 8).map(r => `${r.icon} ${esc(r.name)}, ${esc(r.town)}: ${r.place}${['st', 'nd', 'rd'][r.place - 1] || 'th'} of ${r.of}${r.prize > 0 ? `, ${Utils.formatGold(r.prize)}g` : ''}`).join('<br>'), { title: 'Your ribbons', icon: '🎗️' });
    return html + '</div>';
}

Object.assign(ActionMenu, {
    /** Music, song and the stage. */
    showMinstrelry(game, message = null, tab = null) {
        const { player, world } = game;
        const s = _town(game);
        const st = Minstrelry.state(player);
        if (!s) { game.ui.showCustomPanel('🎵 Music', lede('There is no one to play to out here.')); return; }
        if (!Object.keys(st.songs).length && !st.inst.voice) Minstrelry.seedRepertoire(player, Minstrelry.cultureOf(world, s));
        if (tab) st.tab = tab;
        const cur = st.tab || 'play';
        let html = '<div style="font-size:12px; max-height:580px; overflow-y:auto;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'good' : 'bad' });
        if (st.active && st.active.type === 'set') html += _setHtml(game, s, st.active);
        else if (st.stagePick) html += _stagePick(game, s, st.stagePick);
        else {
            html += _tabs(cur);
            html += cur === 'learn' ? _learnTab(game, s) : cur === 'songs' ? _balladsTab(game, s) : cur === 'stage' ? _stageTab(game, s) : cur === 'standing' ? _standingTab(game, s) : _playTab(game, s);
        }
        html += '</div>';
        game.ui.showCustomPanel('🎵 Music & the Stage', html);
    },

    minstrelryAct(game, op, a, b, c, d, e) {
        const { world, player } = game;
        const s = _town(game);
        if (!s) return;
        const st = Minstrelry.state(player);
        let res = null;
        switch (op) {
            case 'tab': st.stagePick = null; ActionMenu.showMinstrelry(game, null, a); return;
            case 'inst': st.pickInst = a; ActionMenu.showMinstrelry(game); return;
            case 'manner': st.manner = a; ActionMenu.showMinstrelry(game); return;
            case 'abandon': Minstrelry.abandon(player); ActionMenu.showMinstrelry(game); return;
            case 'stagePanel': st.stagePick = a; ActionMenu.showMinstrelry(game); return;
            case 'begin': res = Minstrelry.begin(player, world, s, a, st.pickInst || 'voice'); if (res.success) { ActionMenu.showMinstrelry(game); return; } break;
            case 'song': {
                const r = Minstrelry.playRound(player, world, s, a, st.manner === 'bold' ? 'bold' : 'safe');
                if (r.success && r.done) { res = r; res.text = r.text; } else { ActionMenu.showMinstrelry(game, r.success ? null : { ok: false, text: r.reason }); return; }
                break;
            }
            case 'lesson': res = Minstrelry.lesson(player, world, s, a); break;
            case 'practice': res = Minstrelry.practice(player, world, a); break;
            case 'learnSong': res = Minstrelry.learnSong(player, world, s, a, b); break;
            case 'ballad': res = Minstrelry.commissionBallad(player, world, s, { kind: a, subject: { day: b, text: c }, rivalName: d, self: !!e }); break;
            case 'hire': res = Minstrelry.hire(player, world, s, a); break;
            case 'dismiss': res = Minstrelry.dismiss(player, a); res.success = true; break;
            case 'stage': st.stagePick = null; res = Minstrelry.stagePlay(player, world, s, a, b); break;
            case 'patron': res = Minstrelry.seekPatron(player, world, s); break;
            case 'guild': res = Minstrelry.joinGuild(player, world, s); break;
            default: return;
        }
        if (game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showMinstrelry(game, { ok: !!(res && res.success), text: res && (res.text || res.reason) ? (res.success ? res.text : res.reason) : 'That cannot be done.' });
    },

    /** The town's contests. */
    showContests(game, message = null) {
        const s = _town(game);
        if (!s) { game.ui.showCustomPanel('🏆 Contests', lede('There are no games out here.')); return; }
        game.ui.showCustomPanel('🏆 Contests & Games', _contestPanel(game, s, message));
    },

    contestAct(game, op, a) {
        const { world, player } = game;
        const s = _town(game);
        if (!s) return;
        let res = null;
        switch (op) {
            case 'begin': res = Contests.begin(player, world, s, a); if (res.success) { ActionMenu.showContests(game); if (game.ui.updateStats) game.ui.updateStats(player, world); return; } break;
            case 'choose': res = Contests.choose(player, world, s, a); if (res.success && !res.done) { ActionMenu.showContests(game); return; } break;
            case 'abandon': Contests.abandon(player); ActionMenu.showContests(game); return;
            default: return;
        }
        if (game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showContests(game, { ok: !!(res && res.success && (res.done ? res.won || res.place <= 3 : true)), text: res && res.success ? res.text : (res && res.reason) || 'That cannot be done.' });
    },
});
