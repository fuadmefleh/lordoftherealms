// ActionMenu — Languages: the tongues you speak, the one spoken here, lessons,
// tutors and primers, an interpreter for hire, and the journal of what you can
// and cannot do in each kind of words (systems/languages.js,
// systems/languageDepth.js, world/cultures.js). Buttons route through
// data-am-act → ActionMenu.languagesAct.
import { ActionMenu } from './_ref.js';
import { Languages } from '../../systems/languages.js';
import { LanguageDepth } from '../../systems/languageDepth.js';
import { Cultures } from '../../world/cultures.js';
import { lede, chips, bullets, sectionHead, rowList, card, price, purse, esc, subTabsHtml } from './uiKit.js';
import { Utils } from '../../core/utils.js';
import { TownSchool } from '../../systems/townSchool.js';

const NOTE = 'font-size: 11px; color: var(--text-secondary);';

const LEVEL_COLOR = { none: '#e74c3c', broken: '#e8a040', conversational: '#9acd32', fluent: '#5fbf6a' };

// Which tab is open: 'learn' (lessons, tutors, primers, interpreters) | 'journal' (what you can and cannot do)
let _tab = 'learn';

function bar(v, levelId) {
    const w = Math.max(0, Math.min(100, Math.round(v)));
    return `<span style="display:inline-block; width:90px; height:7px; background:rgba(255,255,255,0.1); border-radius:3px; overflow:hidden; vertical-align:middle;"><span style="display:block; width:${w}%; height:100%; background:${LEVEL_COLOR[levelId] || '#888'};"></span></span>`;
}

const _tabAttrs = (k) => `data-am-act="languagesAct" data-am-args="${esc(JSON.stringify(['tab', k]))}"`;

Object.assign(ActionMenu, {
    /** The Languages panel */
    showLanguages(game) {
        const { player, world } = game;
        Languages.ensure(player, world);
        const tabs = subTabsHtml([['learn', '📖 Learn'], ['journal', '📓 Journal']], _tab, _tabAttrs);
        if (_tab === 'journal') { ActionMenu._languageJournal(game, tabs); return; }
        const tile = world.getTile(player.q, player.r);
        const s = tile && tile.settlement;
        const here = Languages.here(player, world);
        const J = LanguageDepth.journal(player, world);
        let html = `<div style="font-size:12px; max-height:620px; overflow-y:auto;">${tabs}`;
        const known = Languages.known(player);
        html += chips([purse(player.gold), ['🗣️', 'Tongues', known.length], player.translator ? ['🤝', 'Interpreter', esc(player.translator.name)] : null, J.tutor ? ['🎓', 'Tutor', esc(J.tutor.name)] : null]);

        // Where you stand
        if (here.lang) {
            const name = Cultures.languageName(here.lang);
            const fam = Cultures.data().families && Cultures.data().families[Cultures.family(here.lang)];
            let here2 = `You: ${bar(here.value, here.level.id)} <b>${esc(here.level.name)}</b>${here.via === 'translator' ? ' — through your interpreter' : here.via === 'kin' ? ' — through a kindred tongue' : ''}`;
            const fx = (Cultures.data().effects || {}).trade || {};
            const t = fx[here.level.id];
            const notes = [];
            if (t) notes.push(t < 0 ? `Haggling in a tongue you lack: prices ${Math.round(-t * 100)}% against you.` : `Speaking it well: a fair deal (+${Math.round(t * 100)}%).`);
            if (here.level.id === 'none' || here.level.id === 'broken') notes.push(`Talk is ${here.level.id === 'none' ? 'by gesture only' : 'simple questions only'}, and a lord's court will not hear you without ${Cultures.level((Cultures.data().effects || {}).audience || 50).name.toLowerCase()} speech or an interpreter.`);
            if (J.here && J.here.hub) notes.push(`A port or great market: the traders also speak ${esc(Cultures.languageName(J.here.hub))}, a pidgin anyone picks up quickly.`);
            if (J.here && J.here.dialect && J.here.dialect.penalty > 0) notes.push(`The speech of ${esc(J.here.dialect.realm || 'this country')} is strange to you (-${J.here.dialect.penalty} fluency; ${J.here.dialect.familiar}% accustomed).`);
            if (J.here && J.here.speech.mix.length) notes.push(`Its people are drifting towards ${J.here.speech.mix.map(m => `${esc(m.name)} ${m.pct}%`).join(', ')}${J.here.speech.speaks ? ` — they speak ${esc(Cultures.languageName(J.here.speech.speaks))} now` : ''}.`);
            here2 += bullets(notes);
            html += card(here2, { icon: '📍', title: `Spoken here: ${esc(name)}`, side: fam ? `<span style="${NOTE}">${esc(fam.name)} tongues</span>` : '' });
        } else {
            html += lede('No one lives here to speak to.');
        }

        // Your tongues
        html += rowList(known.map(k => ({
            icon: k.native ? '🏠' : '🗣️', name: esc(k.name),
            desc: `${esc(k.level.name)}${k.native ? ' · mother tongue' : ''}`,
            side: `${bar(k.fluency, k.level.id)} ${k.fluency}`,
        })), 'Your tongues') || (sectionHead('Your tongues') + lede('None yet.'));
        html += `<div style="${NOTE} margin:2px 0 6px;">You learn a tongue by living among its speakers and talking with them; a tutor's lessons go faster, and kindred tongues give a head start. The Journal shows what you can do in each kind of words.</div>`;

        // What lessons, your tutor and primers work on
        const cats = LanguageDepth.categories();
        html += rowList([{ icon: '🎯', name: 'General', desc: 'Lessons and your tutor raise the tongue as a whole', side: J.focus ? '' : '✔', act: 'languagesAct', args: ['focus', ''] }]
            .concat(cats.map(c => ({ icon: c.icon, name: `${esc(c.name)} words`, desc: esc(c.setting), side: J.focus === c.id ? '✔' : '', act: 'languagesAct', args: ['focus', c.id] }))), 'Focus of your study');

        // Lessons
        if (s) {
            const T = (Cultures.data().learning || {}).tutor || {};
            const cost = T.cost || 18;
            const can = (player.gold || 0) >= cost;
            html += rowList(Languages.teachable(world, s).map(l => {
                const f = Math.round(Languages.fluency(player, l));
                return {
                    icon: '📖', name: `${esc(Cultures.languageName(l))} lesson`, desc: `You: ${f}/100 · one lesson a day`,
                    side: price(cost, can), off: f >= 100 || !can, why: f >= 100 ? 'You speak it like a native.' : `Needs ${Utils.formatGold(cost)}g.`,
                    act: 'languagesAct', args: ['lesson', l],
                };
            }), `Tutors in ${esc(s.name)}`);
        }

        // The school's benches in the spoken tongue: cheap and slow, only so far as a school goes
        if (s) {
            const sl = TownSchool.tongueLessons(player, world, s);
            if (sl.length) {
                html += rowList(sl.map(l => ({
                    icon: '🏫', name: `${esc(l.name)} at the school`, desc: `${esc(l.teacher)} (${esc(l.role)}) · you: ${l.fluency}/100 · slow, up to ${l.cap} · once a school day`,
                    side: price(l.fee, l.can), off: !l.can, why: l.reason, act: 'languagesAct', args: ['schoolLesson', l.lang],
                })), `The school of ${esc(s.name)}`);
            }
        }

        // A tutor of your own, who goes where you go
        const lt = J.tutor;
        if (lt) {
            html += rowList([{
                icon: '🎓', name: `Dismiss ${esc(lt.name)}`, desc: `Teaching you ${esc(Cultures.languageName(lt.lang))}${lt.role ? ` · ${esc(lt.role)} of ${esc(lt.town)}` : ''} · day ${lt.days}`,
                side: `${Utils.formatGold(lt.wage)}g/day`, act: 'languagesAct', args: ['dismissTutor'],
            }], 'Your tutor');
        } else if (s) {
            const rows = Languages.teachable(world, s).filter(l => l !== player.nativeLanguage && Languages.fluency(player, l) < 100).slice(0, 6).map(l => {
                const o = LanguageDepth.tutorOffer(player, world, l);
                if (!o) return null;
                const ok = (player.gold || 0) >= o.hire;
                return { icon: '🎓', name: `${esc(o.name)} — ${esc(Cultures.languageName(l))}`, desc: `${esc(o.role)} of ${esc(o.town)} · skill ${Math.round(o.skill * 100)}% · ${Utils.formatGold(o.wage)}g a day, goes where you go`, side: price(o.hire, ok), off: !ok, why: `Needs ${Utils.formatGold(o.hire)}g.`, act: 'languagesAct', args: ['tutor', l] };
            });
            html += rowList(rows, `Hire a tutor in ${esc(s.name)}`);
        }

        // Primers: books bought of the scribe (or copied out, if you can write)
        const defs = LanguageDepth.cfg().primers || [];
        if (s) {
            const teach = Languages.teachable(world, s);
            const pick = teach.includes(J.pick) ? J.pick : (teach.find(l => l !== player.nativeLanguage) || teach[0]);
            if (pick) {
                html += rowList(teach.filter(l => l !== player.nativeLanguage).slice(0, 8).map(l => ({ icon: '📚', name: esc(Cultures.languageName(l)), desc: 'Primers in this tongue', side: l === pick ? '✔' : '', act: 'languagesAct', args: ['pick', l] })), 'Primers of the scribes: which tongue');
                html += rowList(LanguageDepth.primerOffers(player, world, pick).filter(p => !p.owned).map(p => {
                    const ok = (player.gold || 0) >= p.price;
                    return { icon: '📕', name: esc(p.title), desc: `${esc(p.blurb)} (${esc(Cultures.languageName(pick))})${p.copying ? ' · you copy it out yourself' : ''}`, side: price(p.price, ok), off: !ok, why: `Needs ${Utils.formatGold(p.price)}g.`, act: 'languagesAct', args: ['buy', p.id, pick] };
                }), `Primers for sale in ${esc(s.name)}`);
            }
        }
        const wear = (LanguageDepth.cfg().primerStudy || {}).wear || 20;
        html += rowList(J.books.filter(b => defs.some(p => p.id === b.id)).map(b => {
            const d = defs.find(p => p.id === b.id);
            const worn = b.readings >= wear;
            return { icon: '📖', name: `Study ${esc(d.title)}`, desc: `${esc(Cultures.languageName(b.lang))} · read ${b.readings} time(s) · an hour a day`, side: worn ? 'worn' : '', off: worn, why: 'Worn to rags: you know it by heart.', act: 'languagesAct', args: ['study', b.key] };
        }), 'Your primers');

        // Interpreter
        const t = player.translator;
        if (t) {
            html += rowList([{
                icon: '🤝', name: `Dismiss ${esc(t.name)}`, desc: `${t.arrives != null ? `On the road from ${esc(t.town || 'afar')}, due day ${t.arrives}` : `In your service since day ${t.since}`}: ${t.tongues.map(x => esc(Cultures.languageName(x))).join(', ')}${t.fluency ? ` · skill ${t.fluency}` : ''}${t.caught ? ' · caught shading the prices' : ''}`,
                side: `${Utils.formatGold(t.wage)}g/day`, act: 'languagesAct', args: ['dismiss'],
            }], 'Interpreter');
        } else if (s) {
            const offer = Languages.translatorOffer(player, world);
            if (offer) {
                const ok = (player.gold || 0) >= offer.hire;
                html += rowList([{
                    icon: '🤝', name: `Hire ${esc(offer.name)}`, desc: `${offer.role ? `${esc(offer.role)} of ${esc(offer.town)}${offer.far ? ` — none here speaks your tongue; sent for, ${offer.days} day(s) on the road (the journey in the fee)` : ''} · ` : ''}Speaks ${offer.tongues.map(x => esc(Cultures.languageName(x))).join(', ')} (skill ${offer.fluency}); then ${Utils.formatGold(offer.wage)}g a day`,
                    side: price(offer.hire, ok), off: !ok, why: `Needs ${Utils.formatGold(offer.hire)}g.`, act: 'languagesAct', args: ['hire'],
                }], 'Interpreter');
            }
        } else {
            html += sectionHead('Interpreter') + `<div style="${NOTE}">Interpreters are hired in towns and villages.</div>`;
        }
        html += '</div>';
        game.ui.showCustomPanel('🗣️ Languages', html);
    },

    /** The journal: per tongue, how well you speak each kind of words and what that lets you do */
    _languageJournal(game, tabs) {
        const { player, world } = game;
        const J = LanguageDepth.journal(player, world);
        let html = `<div style="font-size:12px; max-height:620px; overflow-y:auto;">${tabs}`;
        html += chips([purse(player.gold), ['🗣️', 'Tongues', J.tongues.length], J.partnerDays ? ['💞', 'Days taught by one close to you', J.partnerDays] : null]);
        html += `<div style="${NOTE} margin:2px 0 6px;">Each tongue is spoken in five kinds of words: you can haggle fluently and still be lost at court. Words are practised by speaking in their setting; lessons, a tutor and primers can focus on one.</div>`;
        for (const k of J.tongues) {
            let body = `<div>${bar(k.fluency, k.level.id)} <b>${esc(k.level.name)}</b> · ${k.fluency}/100${k.native ? ' · mother tongue' : ''}${k.isCant ? ' · a pidgin, good for bargaining only' : ''}</div>`;
            if (!k.native && !k.isCant) body += `<div style="${NOTE}">Reading it: ${k.script}/100${k.script < 40 ? ' (too little for a book or scripture)' : ''}</div>`;
            if (k.kin.length) body += `<div style="${NOTE}">Kindred tongues you know: ${k.kin.map(x => `${esc(x.name)} ${x.fluency}`).join(', ')} (a head start).</div>`;
            for (const c of k.cats) {
                if (k.isCant && c.value <= 0) continue;
                body += `<div style="margin-top:4px;">${c.icon} <b>${esc(c.name)}</b> ${bar(c.value, c.level.id)} ${c.value}${c.bonus ? ` <span style="${NOTE}">(+${c.bonus} practised)</span>` : ''}`
                    + `<div style="${NOTE}">${c.can.length ? `Can: ${esc(c.can.join('; '))}.` : 'Cannot yet do much here.'}${c.next ? ` Next at ${c.next.at}: ${esc(c.next.text)}.` : ''}</div></div>`;
            }
            html += card(body, { icon: k.native ? '🏠' : '🗣️', title: esc(k.name), side: k.family ? `<span style="${NOTE}">${esc(k.family)} tongues</span>` : '' });
        }
        if (J.here && J.here.dialect) html += `<div style="${NOTE}">In ${esc(J.here.name)}: the dialect of ${esc(J.here.dialect.realm || 'the country')} is ${J.here.dialect.familiar}% familiar to you.</div>`;
        html += rowList(J.journal.map(j => ({ icon: '📝', name: esc(j.text), desc: `Day ${j.day}` })), 'From your journal');
        html += '</div>';
        game.ui.showCustomPanel('📓 Language Journal', html);
    },

    /** Every button on the panel */
    languagesAct(game, op, arg = null, arg2 = null) {
        const { player, world } = game;
        let res = null;
        if (op === 'tab') { _tab = arg === 'journal' ? 'journal' : 'learn'; ActionMenu.showLanguages(game); return; }
        if (op === 'focus') { LanguageDepth.setFocus(player, arg || null); ActionMenu.showLanguages(game); return; }
        if (op === 'pick') { LanguageDepth.state(player).pick = arg; ActionMenu.showLanguages(game); return; }
        if (op === 'tutor') res = LanguageDepth.hireTutor(player, world, arg);
        else if (op === 'dismissTutor') res = LanguageDepth.dismissTutor(player);
        else if (op === 'buy') res = LanguageDepth.buyPrimer(player, world, arg, arg2);
        else if (op === 'study') res = LanguageDepth.study(player, world, arg);
        else if (op === 'lesson') res = Languages.lesson(player, world, arg);
        else if (op === 'schoolLesson') {
            const tile = world.getTile(player.q, player.r);
            res = tile && tile.settlement ? TownSchool.takeTongueLesson(player, world, tile.settlement, arg) : { success: false, reason: 'There is no school here.' };
        }
        else if (op === 'hire') res = Languages.hireTranslator(player, world);
        else if (op === 'dismiss') res = Languages.dismissTranslator(player);
        if (res) {
            game.ui.showNotification('🗣️ Languages', res.success ? res.text : (res.reason || 'Not possible.'), res.success ? 'success' : 'error');
            game.ui.updateStats(player, world);
        }
        ActionMenu.showLanguages(game);
    },
});
