// ActionMenu — the rival Houses' heads (systems/rivalHouses.js): meeting one
// on the road or in town (a staged conversation: ui/actionMenu/rivalAudience.js;
// the meeting's AP is paid on its first real act) and the
// Rival Houses overview (Dynasty → House → Rival Houses): each head, their
// family, purse, temper, what they are about and where, and their latest doings.
// ActionMenu.rivalHouseAct is the old button route, kept for data-am-act callers.
import { ActionMenu } from './_ref.js';
import { Names } from '../../core/names.js';
import { RivalHouses } from '../../systems/rivalHouses.js';
import { openRivalAudience } from './rivalAudience.js';
import { esc, lede, bullets, chips, card, more, rowList, price } from './uiKit.js';
import { Utils } from '../../core/utils.js';
import { MaimMarks } from '../../systems/maimMarks.js';
import { PlayerSchemes } from '../../systems/playerSchemes.js';

const NOTE = 'font-size: 11px; color: #9d937c;';

function feudLabel(f) {
    return f >= 60 ? 'Hostile' : f >= 30 ? 'Wary' : 'Cool';
}

function ordinal(n) {
    return n === 2 ? 'second' : n === 3 ? 'third' : `${n}th`;
}

/** The head's card: who they are, where they are and what they are about, then the rest folded away. */
function headCard(v, rival = null) {
    const where = !v.where ? ' · nowhere to be found'
        : v.where.atTown ? (v.doing.includes(v.where.near) ? '' : ` · in ${esc(v.where.near)}`)
            : v.where.near ? ` · on the road near ${esc(v.where.near)}` : ` · at (${v.where.q}, ${v.where.r})`;
    let body = `<div style="${NOTE}">Head of ${esc(v.house)}${v.role ? `, <i>${esc(v.role)}</i>` : ''}${v.heads > 1 ? ` (the ${ordinal(v.heads)} in your time)` : ''}${v.seat ? ` · seat at ${esc(v.seat)}` : ''}${v.traits.length ? ` · ${v.traits.map(t => `${t.icon} ${esc(t.name)}`).join(', ')}` : ''}</div>`;
    body += `<div style="margin:4px 0; color:${v.hunting ? '#ff8080' : '#ddd'};">${v.hunting ? '⚔️' : '🧭'} ${esc(v.doing)}${where}</div>`;
    const armed = v.armed != null && v.armed < 0.95 ? ', ill-armed' : v.armed > 1.02 ? ', well armed' : '';
    body += chips([
        ['💰', 'Purse', esc(v.wealth)],
        ['⚔️', 'Retinue', `${v.strength}${armed}`],
        v.guards ? ['🛡️', 'Guards', v.guards] : null,
        v.estates.length ? ['🌾', 'Estates', `${v.estates.length} (~${Utils.formatGold(v.landValue)}g)`] : null,
        v.renown ? ['⭐', 'Renown', v.renown] : null,
    ]);
    const facts = [];
    if (v.ambition) {
        const am = v.ambition;
        const prog = am.id === 'wealth' ? `${am.have.toLocaleString()} / ${Utils.formatGold(am.target)}g` : `${am.have} / ${am.target}`;
        facts.push(`${am.icon} Ambition: <b>${esc(am.name)}</b> (${prog})`);
    }
    // (the heir, one you hold captive, one maimed: systems/rivalCaptives.js)
    const kids = v.children.map(c => `${esc(c.name)} (${c.age}${c.wed ? `, wed${c.wed !== 'another House' ? ` to your ${esc(c.wed)}` : ''}` : ''}${c.heir ? ', the heir' : ''}${c.held ? ', your captive' : ''}${c.maimed ? `, ${esc(c.maimed)}` : ''})`);
    facts.push(`💍 ${v.spouse ? `Married to ${esc(v.spouse)}` : 'Unmarried'}${kids.length ? ` · children: ${kids.join(', ')}` : ' · no children'}`);
    if (v.knight) facts.push(`✝️ ${esc(v.knight)}`);
    if (v.cross) facts.push(`✝️ Under the cross against ${esc(Names.realm(v.cross))}`);
    if (v.allies.length) facts.push(`🤝 Stands allied with ${v.allies.map(esc).join(', ')}`);
    if (v.enemies.length) facts.push(`💢 At odds with ${v.enemies.map(esc).join(', ')}`);
    if (v.favourite.length) facts.push(`👑 Favourite at the court of ${v.favourite.map(esc).join(', ')}`);
    if (v.arms) facts.push(`🛡️ ${esc(v.arms)}`);
    facts.push(`<span style="${NOTE}">Diplomacy ${v.skills.diplomacy} · stewardship ${v.skills.stewardship} · intrigue ${v.skills.intrigue}</span>`);
    body += bullets(facts);
    if (v.log.length) body += more(`Latest doings (${v.log.length})`, `<div style="${NOTE}">${v.log.map(e => `Day ${e.day}: ${esc(e.text)}`).join('<br>')}</div>`);
    const tone = v.feud >= 60 ? 'bad' : v.feud >= 30 ? 'warn' : '';
    // (the head maimed — blinded, a hand gone — carries it on the card)
    const marks = rival && rival.head ? MaimMarks.tag(rival.head) : '';
    return card(body, { icon: '🏰', title: `${esc(v.name)}, ${v.age}${marks ? ` · <span style="color:#e0846a;">${esc(marks)}</span>` : ''}`, side: `<span title="Their feud with your House, 0–100">${feudLabel(v.feud)} · feud ${v.feud}</span>`, tone });
}

/** A move against a House, as a row routed through rivalSchemesAct (greyed with the reason when it cannot be done). */
function schemeRow(icon, name, desc, op, args, why = null, side = '', tone = '') {
    return { icon, name, desc, side, tone, off: !!why, why: why ? esc(why) : desc, act: 'rivalSchemesAct', args: [op, ...args] };
}

/** "Schemes & agents" against one House (systems/playerSchemes.js): plots in hand, people planted, what they tell you, what can be set going. */
function schemesHtml(player, world, rival) {
    const v = PlayerSchemes.view(player, world, rival);
    if (!v) return '';
    const gold = player.gold || 0;
    const key = v.key;
    let body = '';
    // (this House struck at you lately: the answer in kind first, then the rest, the panel open)
    const hit = PlayerSchemes.struck(player, world);
    const struck = hit && String(hit.key) === String(key) ? hit : null;
    if (struck) {
        body += card(`<div>${esc(struck.text || 'They struck at you.')}</div><div style="${NOTE} margin-top:4px;">Day ${struck.day}. You can answer them below: a plot set going works through a hired townsperson of theirs, and may be found out.</div>`, { icon: '🗡️', title: `${esc(rival.name)} struck at you`, tone: 'warn' });
        const o = struck.answer ? v.options.find(x => x.type === struck.answer) : null;
        if (o) {
            const odds = `${o.chance}% for a middling hand.`;
            const side = price(o.cost, gold >= o.cost);
            body += rowList([o.why ? schemeRow(o.icon, `Answer in kind: ${esc(o.name)}`, odds, 'hatch', [key, o.type, ''], o.why, side, 'bad')
                : schemeRow(o.icon, `Answer in kind: ${esc(o.name)}`, `${esc(o.desc)} ${odds}`, 'hatch', [key, o.type, ''], null, side, 'bad')], '⚔️ Revenge');
        }
    }
    if (v.intel) {
        const i = v.intel;
        const facts = [`💰 Their purse: ${Utils.formatGold(i.gold)}g${i.guards ? ` · ${i.guards} guards` : ''}`, `🧭 ${esc(i.doing)}${i.intent ? ` — ${esc(i.intent)}` : ''}`];
        if (i.ambition) facts.push(`${i.ambition.icon || ''} Set on: ${esc(i.ambition.name)}`);
        facts.push(i.plots.length ? `🗡️ Plotting against you: ${i.plots.map(p => `${esc(String(p.type).replace(/_/g, ' '))}${p.target ? ` (${esc(p.target)})` : ''}, day ${p.dueDay}`).join('; ')}` : '🗡️ No plot against you in hand.');
        if (i.agents) facts.push(`🕵️ They keep ${i.agents} ${i.agents === 1 ? 'person' : 'people'} in your towns.`);
        body += `<div style="${NOTE}">Word from your informant, day ${i.day}:</div>` + bullets(facts);
    }
    const rows = [];
    for (const p of v.plots) {
        rows.push({ icon: p.icon, name: `${esc(p.name)}${p.target ? ` (${esc(p.target.who === 'head' ? 'the head' : p.target.name)})` : ''} · ${esc(p.where)}`, desc: `Through ${esc(p.agent.name)}, ${esc(p.agent.role)} of ${esc(p.agent.town)} · ${p.days} day${p.days === 1 ? '' : 's'} to go · ${p.chance}% by your reckoning`, side: 'in hand' });
        rows.push(schemeRow('✋', 'Call it off', 'What was paid is gone.', 'abandon', [key, p.id]));
    }
    for (const a of v.agents) {
        rows.push({ icon: a.icon, name: `${esc(a.name)}, ${esc(a.role)} of ${esc(a.town)}`, desc: `Your ${esc(String(a.label).toLowerCase())} in their household since day ${a.day} · ${Utils.formatGold(a.weekly)}g a week`, side: 'yours', tone: 'good' });
        rows.push(schemeRow('🚪', `Let ${esc(a.name)} go`, 'Stop paying them.', 'dismiss', [key, a.id]));
    }
    if (rows.length) body += rowList(rows);
    const plots = [];
    for (const o of v.options) {
        const side = price(o.cost, gold >= o.cost);
        const odds = `${esc(o.desc)} (~${o.chance}%)`;
        if (o.estates && o.estates.length && !o.why) for (const e of o.estates) plots.push(schemeRow(o.icon, `${esc(o.name)}: ${esc(e.name)}`, `${odds} Near ${esc(e.town)}.`, 'hatch', [key, o.type, String(e.id)], null, side, 'bad'));
        else if (o.targets && o.targets.length && !o.why) for (const t of o.targets) plots.push(schemeRow(o.icon, `${esc(o.name)}: ${esc(t.name)}`, odds, 'hatch', [key, o.type, t.who], null, side, 'bad'));
        else plots.push(schemeRow(o.icon, esc(o.name), odds, 'hatch', [key, o.type, ''], o.why, side, 'bad'));
    }
    body += rowList(plots, 'Set a plot going');
    body += rowList(v.plant.map(p => schemeRow(p.icon, `Plant a ${esc(p.label.toLowerCase())}`, `${esc(p.desc)} ${Utils.formatGold(p.weekly)}g a week after.`, 'plant', [key, p.kind], p.why, price(p.cost, gold >= p.cost))), 'Plant someone in their household');
    return more(`🕵️ Schemes & agents against ${esc(rival.name)}${v.plots.length || v.agents.length ? ` (${v.plots.length} plot${v.plots.length === 1 ? '' : 's'}, ${v.agents.length} agent${v.agents.length === 1 ? '' : 's'})` : ''}`, body, !!struck || v.plots.length > 0);
}

Object.assign(ActionMenu, {
    /** Meet a rival House's head and retinue within a hex: a conversation (ui/actionMenu/rivalAudience.js). */
    showRivalHead(game, unitId) {
        return openRivalAudience(game, unitId);
    },

    /** Every rival House's head: the overview. */
    showRivalHouses(game, message = null) {
        const { player, world } = game;
        const rivals = RivalHouses.rivals(player).filter(r => r.head);
        let html = '<div style="font-size:12px; max-height:var(--panel-max-h, 560px); overflow-y:auto; min-width:440px;">';
        html += lede(rivals.length
            ? 'The Houses that resent yours. Their lords ride the map (🏰) with their retinues: come within a hex of one to talk. They remember what you do to them, trade in your markets and pay for their plots from their own purses.'
            : 'No rival House has shown its face yet.');
        if (message) html += card(esc(message.text), { tone: message.ok ? 'good' : 'warn' });
        for (const r of rivals) {
            html += headCard(RivalHouses.view(player, world, r), r);
            // (their pacts with other Houses: systems/rivalHouses.js _houseLawMonth)
            const pacts = Object.keys(r.pacts || {}).map(k => { const o = RivalHouses.rival(player, k); return o ? o.name : null; }).filter(Boolean);
            if (pacts.length) html += `<div style="${NOTE} margin:-4px 0 4px 8px;">📜 Sworn in a pact with ${pacts.map(esc).join(', ')}</div>`;
            html += schemesHtml(player, world, r);
        }
        html += '</div>';
        game.ui.showCustomPanel('🏰 Rival Houses', html);
    },

    /** The "Schemes & agents" buttons (data-am-act="rivalSchemesAct"): plots and planted agents against a rival House. */
    rivalSchemesAct(game, op, key, ...args) {
        const { player, world } = game;
        let res;
        if (op === 'hatch') {
            const type = args[0];
            const arg = args[1] || '';
            res = PlayerSchemes.hatch(player, world, key, type, type === 'assassin' ? { target: arg || null } : { estate: arg || null });
        } else if (op === 'abandon') res = PlayerSchemes.abandon(player, world, Number(args[0]));
        else if (op === 'plant') res = PlayerSchemes.plant(player, world, key, args[0]);
        else if (op === 'dismiss') res = PlayerSchemes.dismiss(player, world, Number(args[0]));
        else return;
        if (game.updateUI) game.updateUI();
        else if (game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showRivalHouses(game, { text: res.success ? res.text : res.reason, ok: !!res.success });
    },

    /** The old button route (parley, gift, insult, match): acts through RivalHouses, then the meeting reopens. */
    rivalHouseAct(game, op, kingdomId, unitId, ...rest) {
        if (op === 'close') {
            if (game.ui.hideCustomPanel) game.ui.hideCustomPanel();
            return;
        }
        const { player, world } = game;
        if (!ActionMenu.commitPendingAP(game)) return;
        let res;
        if (op === 'parley') res = RivalHouses.parley(player, world, kingdomId);
        else if (op === 'gift') res = RivalHouses.gift(player, world, kingdomId);
        else if (op === 'insult') res = RivalHouses.insult(player, world, kingdomId);
        else if (op === 'match') res = RivalHouses.proposeMatch(player, world, kingdomId, rest[0], rest[1]);
        else return;
        if (game.updateUI) game.updateUI();
        game.ui.showNotification('🏰 Rival House', res.success ? res.text : res.reason, res.success && res.ok !== false ? 'success' : 'warning');
        if (unitId) openRivalAudience(game, unitId);
    },
});
