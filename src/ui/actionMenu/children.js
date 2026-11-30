// ActionMenu — Your Children (systems/childhood.js, data/childhood.json): each child of the House
// with their stage and aptitudes, the lesson they follow and who teaches it, an apprenticeship to a
// town's master, a pilgrimage, a mishap waiting on your answer, their bonds, and the coming-of-age
// ceremony at fifteen.
//   showChildren(game, msg?)        the panel
//   childAct(game, op, id, ...)     every button
// Opened from the 'your_children' action (Court → House & Rivals) and from Dynasty & Heirs.
import { ActionMenu } from './_ref.js';
import { Childhood } from '../../systems/childhood.js';
import { HeirPaths } from '../../systems/heirPaths.js';
import { Upbringing } from '../../systems/upbringing.js';
import { TownSchool } from '../../systems/townSchool.js';
import { esc, lede, chips, purse, rowList, card, more, price, BTN_PLAIN } from './uiKit.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function _town(game) {
    const t = game.world.getTile(game.player.q, game.player.r);
    return t && t.settlement ? t.settlement : null;
}

function _bondName(player, key) {
    if (key === 'master') return 'their master';
    if (key === 'tutor') return 'their tutor';
    if (key.startsWith('sibling:')) {
        const id = key.split(':')[1];
        const sib = (player.children || []).find(c => c && String(c.id) === id);
        return sib ? sib.firstName : 'a sibling';
    }
    return key;
}

function childCard(game, child, s) {
    const { player, world } = game;
    const D = Childhood.data();
    const gold = _num(player.gold);
    const g = Childhood.growth(child);
    const up = Upbringing.ensure(child);
    const st = Childhood.stageOf(child);
    const away = Upbringing.isAway(child);
    const grown = !!up.comeOfAge;
    let html = '';
    const status = [];
    if (g.pilgrimage) status.push(`on pilgrimage until day ${g.pilgrimage.until}`);
    else if (g.indenture) status.push(`bound to ${esc(g.indenture.master)}, ${esc(g.indenture.trade)} of ${esc(g.indenture.town)}, until day ${g.indenture.until}`);
    else if (away) status.push('away');
    if (g.nursing && st.id === 'infancy') status.push(g.nursing.how === 'wetnurse' ? `at the breast of ${esc(g.nursing.nurse || 'a wet-nurse')}` : 'at their mother\'s breast');
    const apts = Childhood.aptitudes(child);
    const bent = Childhood.bent(world, child);
    html += `<div style="font-size:11px;color:var(--text-secondary);">${esc(st.name)} · age ${_num(child.age)} · health ${Math.round(_num(child.health, 100))}%${status.length ? ' · ' + status.join(' · ') : ''}</div>`;
    html += chips(apts.slice(0, 6).map(a => [a.level === 'gift' ? '✨' : a.level === 'talent' ? '⭐' : '🌱', esc(a.name), a.level ? esc(a.level) : Math.round(a.score)]));
    if (bent && (D.aptitudes || {})[bent]) html += `<div style="font-size:11px;color:var(--text-secondary);">Takes to ${esc(D.aptitudes[bent].name.toLowerCase())} most readily.</div>`;
    const sug = Childhood.suggest(child);
    if (sug && !grown) html += `<div style="font-size:11px;color:#e6c46a;">A talent for ${esc((D.aptitudes[sug.aptitude] || {}).name || sug.aptitude)} suits a path of ${esc(String(sug.kind))}.</div>`;

    // A mishap awaiting an answer
    const pm = Childhood.pendingMishap(player, child);
    if (pm) {
        html += card(`<div style="font-size:11px;margin-bottom:4px;">${esc(pm.text)}</div>` + rowList(pm.choices.map(c => ({
            icon: '▸', name: esc(c.label), side: c.cost ? price(c.cost, c.affordable) : (c.isDefault ? 'if you do nothing' : ''), off: !c.affordable, why: 'You cannot afford that.',
            act: 'childAct', args: ['respond', child.id, c.id],
        })), ''), { title: esc(pm.title), icon: pm.icon, side: `decide by day ${pm.expires}`, tone: 'warn' });
    }

    // The coming-of-age ceremony
    if (st.id === 'coming' && !grown && !(g.ceremony && g.ceremony.done)) {
        html += rowList(Childhood.ceremonyOptions(player, child).map(c => ({
            icon: c.icon || '🎓', name: esc(c.label), desc: c.suited ? 'suits their talent' : '', side: c.cost ? price(c.cost, c.affordable) : 'free', off: !c.affordable, why: 'Your purse is short.',
            tone: c.suited ? 'good' : '', act: 'childAct', args: ['ceremony', child.id, c.id],
        })), `🎓 Coming of age${g.ceremony && g.ceremony.expires ? ` (a quiet supper if you wait past day ${g.ceremony.expires})` : ''}`);
    } else if (g.ceremony && g.ceremony.done) {
        html += `<div style="font-size:11px;color:var(--text-secondary);">Marked as grown on day ${g.ceremony.done}.</div>`;
    }

    if (!grown && !away) {
        // Lessons and teachers
        const L = D.lessons || {}, P = D.providers || {};
        const lessonRows = Object.entries(L).map(([id, l]) => ({
            icon: l.icon, name: esc(l.name), side: g.lesson === id ? '✓ following' : '', tone: g.lesson === id ? 'good' : '',
            act: g.lesson === id ? null : 'childAct', args: ['lesson', child.id, id], off: false,
        }));
        if (g.lesson) lessonRows.push({ icon: '🚫', name: 'No lessons', desc: 'Let them play', act: 'childAct', args: ['lesson', child.id, ''] });
        const teacherRows = Object.entries(P).map(([id, p]) => {
            let off = false, why = '';
            if (id === 'master' && !g.indenture) { off = true; why = 'They have no master.'; }
            if (id === 'tutor' && !up.tutor) { off = true; why = 'The House has no tutor for them.'; }
            if (id === 'school') {
                if (_num(child.age) < _num(p.minAge, 6)) { off = true; why = 'Too young for school.'; }
                else if (!s || !s.folk || !TownSchool.master(world, s.folk, _num(world.day))) { off = true; why = 'There is no schoolmaster here.'; }
            }
            return { icon: id === 'master' ? '🔨' : id === 'tutor' ? '🎓' : id === 'school' ? '🏫' : '🏠', name: esc(p.name), desc: id === 'school' ? `${price(_num(p.feeYear), true)} a year` : '', side: g.provider === id ? '✓ teaching' : '', tone: g.provider === id ? 'good' : '', off, why: esc(why), act: 'childAct', args: ['teacher', child.id, id] };
        });
        const cur = g.lesson ? `${esc((L[g.lesson] || {}).name || g.lesson)}, ${esc((P[g.provider] || {}).name || g.provider)}` : 'no lessons';
        html += more(`📚 Lesson: <b>${cur}</b>`, rowList(lessonRows, 'Choose the lesson') + rowList(teacherRows, 'Choose who teaches'));

        // Apprenticeship
        const A = D.apprenticeship || {};
        if (!g.indenture && !g.pilgrimage && _num(child.age) >= _num(A.minAge, 10)) {
            const offers = Object.keys(A.tradeNames || {}).map(skill => ({ skill, o: Childhood.masterOffer(player, world, s, skill) }));
            const rows = offers.map(({ skill, o }) => o.reason
                ? { icon: '🔨', name: esc((A.tradeNames || {})[skill] || skill), off: true, why: esc(o.reason) }
                : { icon: '🔨', name: `Bind to ${esc(o.name)}, ${esc(o.trade)}`, desc: `${o.years} years · master's skill ${o.level}`, side: price(o.fee, gold >= o.fee), off: gold < o.fee, why: 'Your purse is short.', act: 'childAct', args: ['apprentice', child.id, skill] });
            html += more('🔨 Apprenticeship', rowList(rows) || lede('No master of any trade lives here.'));
        }
        // Pilgrimage
        const Pg = D.pilgrimage || {};
        if (!g.pilgrimage && !g.indenture && _num(child.age) >= _num(Pg.minAge, 11)) {
            html += rowList([{ icon: '🕯️', name: 'Send on a pilgrimage', desc: `A month to a shrine; they come back with faith and the road's wisdom (the road may bite)`, side: price(_num(Pg.fee), gold >= _num(Pg.fee)), off: gold < _num(Pg.fee), why: 'Your purse is short.', act: 'childAct', args: ['pilgrimage', child.id] }]);
        }
        // Nursing
        if (st.id === 'infancy') {
            const N = D.nursing || {};
            html += rowList([
                { icon: '🤱', name: 'Their mother nurses them', side: !g.nursing || g.nursing.how === 'mother' ? '✓' : '', act: 'childAct', args: ['nurse', child.id, 'mother'] },
                { icon: '🍼', name: 'A wet-nurse of the town', desc: 'A yearly fee into her own purse', side: price(_num(N.wetnurseFeeYear, 8), gold >= _num(N.wetnurseFeeYear, 8)), off: !s, why: 'You are not in a town.', act: 'childAct', args: ['nurse', child.id, 'wetnurse'] },
            ], 'Nursing');
        }
        // Formative paths away
        const kinds = HeirPaths.kinds();
        if (!away && !HeirPaths.barred(player, world, child)) {
            const rows = Object.entries(kinds).map(([id, k]) => {
                const c = HeirPaths.cost(id, child, world);
                return { icon: k.icon || '🧭', name: esc(k.name || id), desc: esc(k.blurb || ''), side: c ? price(c.fee, gold >= c.fee) : '', act: 'childAct', args: ['sendAway', child.id, id] };
            });
            html += more('🧭 Send away to be formed', rowList(rows));
        }
    }

    // Bonds
    const bonds = Object.entries(g.bonds).filter(([, v]) => Number.isFinite(v));
    if (bonds.length) {
        const B = D.bonds || {};
        html += rowList(bonds.map(([k, v]) => ({ icon: v >= _num(B.closeAt, 60) ? '💞' : v <= _num(B.rivalAt, -30) ? '⚔️' : '🤝', name: esc(_bondName(player, k)), side: `${Math.round(v)}`, tone: v >= _num(B.closeAt, 60) ? 'good' : v <= _num(B.rivalAt, -30) ? 'bad' : '' })), 'Bonds');
    }
    if (g.log.length) html += more('📜 Lately', `<div style="font-size:11px;color:var(--text-secondary);">${g.log.slice(-5).reverse().map(l => `Day ${l.day}: ${esc(l.text)}`).join('<br>')}</div>`);
    return card(html, { title: `${esc(child.firstName)}${child.lastName ? ' ' + esc(child.lastName) : ''}${player.heir === child.id ? ' (heir)' : ''}`, icon: child.gender === 'female' ? '👧' : '👦', side: esc(st.name), tone: pm ? 'warn' : '' });
}

Object.assign(ActionMenu, {
    showChildren(game, msg = null) {
        const { player } = game;
        const s = _town(game);
        const kids = Childhood._kids(player);
        let html = '<div style="font-size:12px;">';
        if (msg) html += card(esc(msg.text), { tone: msg.ok ? 'good' : 'bad' });
        html += chips([purse(player.gold), ['👶', 'Children', kids.length], s ? ['🏘️', esc(s.name)] : null]);
        html += lede('The House\'s children: what each takes to, what they are taught and by whom, and the choices that shape them. One lesson at a time; a master teaches best. At fifteen the House marks the coming of age.');
        html += kids.length ? kids.map(c => childCard(game, c, s)).join('') : lede('You have no living children.');
        html += `<div style="margin-top:8px;"><button type="button" data-am-act="showDynastyMenu" data-am-args="[null]" style="${BTN_PLAIN}">Dynasty &amp; Heirs</button> <button type="button" data-am-act="closePanel" style="${BTN_PLAIN}">Close</button></div></div>`;
        game.ui.showCustomPanel('👶 Your Children', html);
    },

    childAct(game, op, id, a = null) {
        const { player, world } = game;
        const s = _town(game);
        let res = null;
        if (op === 'lesson') res = Childhood.setLesson(player, world, id, a || null, null, s);
        else if (op === 'teacher') {
            const child = Childhood._child(player, id);
            res = Childhood.setLesson(player, world, id, child ? Childhood.growth(child).lesson : null, a, s);
        } else if (op === 'apprentice') res = Childhood.apprentice(player, world, id, s, a);
        else if (op === 'pilgrimage') res = Childhood.pilgrimage(player, world, id, s);
        else if (op === 'respond') res = Childhood.respond(player, world, id, a, s);
        else if (op === 'ceremony') res = Childhood.holdCeremony(player, world, id, a, s);
        else if (op === 'nurse') res = Childhood.setNursing(player, world, id, a, s);
        else if (op === 'sendAway') res = Childhood.sendAway(player, world, id, a);
        if (res && res.success && !res.text) {
            const child = Childhood._child(player, id);
            res = { ...res, text: op === 'lesson' || op === 'teacher' ? `${child ? child.firstName : 'They'} will follow that.` : 'Done.' };
        }
        if (game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showChildren(game, res ? { ok: !!res.success, text: res.success ? res.text : (res.reason || 'Not possible.') } : null);
    },
});
