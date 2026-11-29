// ============================================
// ACTION MENU — Clergy of your faith (player/faithClergy.js)
// ============================================
// The priests of the religion the player founded: where each preaches, their
// stipend and any months unpaid; converts of the town where the player stands
// who would take orders; sending a priest as a missionary to another town
// (those without the faith first); letting one go.

import { ActionMenu } from './_ref.js';
import { FaithClergy } from '../../player/faithClergy.js';
import { Religion } from '../../systems/religion.js';
import { FaithFollowers } from '../../systems/faithFollowers.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { lede, chips, rowList, card, price, purse, esc } from './uiKit.js';
import { Utils } from '../../core/utils.js';

function _tile(game) {
    return game.world.getTile(game.player.q, game.player.r);
}

const _pct = v => `${Math.round((v || 0) * 100)}%`;

Object.assign(ActionMenu, {
    /** The clergy of your own faith. */
    showFaithClergy(game, message = null) {
        const { player, world } = game;
        const religion = player.religion;
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'gold' : 'bad' });
        if (!religion) {
            html += lede('You have founded no faith of your own: there is no one to ordain into it.');
            game.ui.showCustomPanel('⛪ Clergy', html + '</div>');
            return;
        }
        const C = FaithClergy.config();
        const tile = _tile(game);
        const s = tile && tile.settlement;
        if (s && !s.folk) { try { Townsfolk.seed(s, world, { q: tile.q, r: tile.r }); } catch (e) { /* none to ordain */ } }
        const list = FaithClergy.summary(player, world);
        const max = FaithClergy.maxPriests(player);
        html += lede(`The priests of <b>${esc(religion.name)}</b>, drawn from its own converts. Each preaches in their town every day, paid ${Utils.formatGold(C.stipend)}g a month from your purse.`);
        html += chips([purse(player.gold), ['⛪', 'Clergy', `${list.length}/${max}`], ['👥', 'Followers', Utils.formatNumber(religion.followers || 0)]]);

        // Your priests
        const rows = [];
        for (const { entry: e, presence, servesTemple } of list) {
            const m = e.mission;
            const left = m ? Math.max(0, (m.arrives || 0) - (world.day || 0)) : 0;
            rows.push({
                icon: m ? '🧳' : '🙏', name: esc(e.name),
                desc: m
                    ? `On the road from ${esc(e.town)} to ${esc(m.to.name)} · arrives ${left ? `in ${left} day${left === 1 ? '' : 's'}` : 'today'}`
                    : `Preaches in ${esc(e.town)} (${_pct(presence)} of the faith)${servesTemple ? ' · keeps your temple' : ''} · ${Utils.formatGold(e.stipend)}g a month, paid to day ${e.paidTo}${e.missed ? ` · <span style="color:#f0b35a;">${e.missed} month${e.missed === 1 ? '' : 's'} unpaid</span>` : ''}`,
                side: m ? 'mission' : 'priest', tone: e.missed ? 'warn' : 'good',
            });
            if (m) rows.push({ icon: '✋', name: `Call ${esc(e.name)} back`, desc: 'They stay where they are (the road money is theirs)', side: '', tone: 'bad', act: 'faithClergyAct', args: ['calloff', e.key] });
            else {
                for (const t of FaithClergy.missionTargets(player, world, e.key).slice(0, 3)) {
                    const can = (player.gold || 0) >= t.travel;
                    rows.push({
                        icon: '🧭', name: `Send ${esc(e.name)} as a missionary to ${esc(t.name)}`,
                        desc: `${t.dist} hexes, ${t.days} day${t.days === 1 ? '' : 's'} on the road · ${t.presence > 0 ? `${_pct(t.presence)} of the faith there` : 'the faith has no hold there yet'}${servesTemple ? ' · let them go from your temple first' : ''}`,
                        side: price(t.travel, can), off: !can || servesTemple,
                        why: servesTemple ? 'They keep one of your temples.' : `The road costs ${Utils.formatGold(t.travel)}g.`,
                        act: 'faithClergyAct', args: ['send', [e.key, t.q, t.r]],
                    });
                }
            }
            rows.push({ icon: '🚪', name: `Let ${esc(e.name)} go`, desc: 'They keep the faith, but no longer preach it or take its stipend', side: '', tone: 'bad', act: 'faithClergyAct', args: ['dismiss', e.key] });
        }
        if (!list.length) rows.push({ icon: '⛪', name: 'No clergy yet', desc: 'Ordain a devout, lettered convert where the faith has a hold', off: true, side: '' });
        html += rowList(rows, '⛪ Your clergy');

        // Your flock: real people, town by town (systems/faithFollowers.js)
        {
            const flock = FaithFollowers.towns(world, religion).sort((a, b) => b.heads - a.heads).slice(0, 8);
            const frows = flock.map(({ s: town, share, heads }) => {
                const named = Townsfolk.residents(town.folk || { people: [] }).filter(p => p.follows === true && Townsfolk.age(p, world.day || 0) >= 16);
                const names = named.slice(0, 3).map(p => `${p.first} ${p.last}`);
                const more = Math.max(0, named.length - names.length);
                return {
                    icon: '👥', name: esc(town.name),
                    desc: `${_pct(share)} of the town, about ${Utils.formatNumber(heads)} people${names.length ? ` · among them ${esc(names.join(', '))}${more ? ` and ${more} more named` : ''}` : ' · no one yet named (its people are named as you pass)'}`,
                    side: Utils.formatNumber(heads),
                };
            });
            if (frows.length) html += rowList(frows, '👥 Your flock');
        }

        // Ordain here
        if (s && s.folk) {
            const presence = Religion.getPresence(religion, tile.q, tile.r);
            const cands = FaithClergy.candidates(player, world, tile);
            const full = list.length >= max;
            const crows = cands.map(c => ({
                icon: '📿', name: `Ordain ${esc(c.name)}`,
                desc: `${esc(Townsfolk.title(c.role, null))}, ${c.age} · devotion ${_pct(c.devotion)} · letters ${c.lit}`,
                side: `${price(C.stipend, (player.gold || 0) >= C.stipend)}/mo`,
                off: full || (player.gold || 0) < C.stipend,
                why: full ? `Your faith can keep ${max} priest${max === 1 ? '' : 's'} for now.` : `The first month's stipend is ${Utils.formatGold(C.stipend)}g.`,
                act: 'faithClergyAct', args: ['ordain', c.id],
            }));
            if (!crows.length) {
                crows.push({
                    icon: '📿', name: 'No one here would take orders', off: true, side: '',
                    desc: presence < C.minPresence
                        ? `The faith has too little hold in ${esc(s.name)} (${_pct(presence)}; needs ${_pct(C.minPresence)})`
                        : `None of ${esc(s.name)}'s converts is devout and lettered enough`,
                });
            }
            html += rowList(crows, `📿 Ordain in ${esc(s.name)}`);
        }
        html += '</div>';
        game.ui.showCustomPanel('⛪ Clergy', html);
    },

    /** Every button on the clergy panel. */
    faithClergyAct(game, op, a = null) {
        const { player, world } = game;
        let res = { success: false, reason: 'Nothing to do.' };
        let text = '';
        if (op === 'ordain') {
            res = FaithClergy.ordain(player, world, _tile(game), a);
            if (res.success) text = `${res.priest.name} takes the orders of ${player.religion.name}. The first month's ${Utils.formatGold(res.priest.stipend)}g is paid.`;
        } else if (op === 'send') {
            const [key, q, r] = Array.isArray(a) ? a : [];
            res = FaithClergy.sendMission(player, world, key, q, r);
            if (res.success) text = `${res.priest.name} sets out for ${res.target.name} with ${Utils.formatGold(res.target.travel)}g for the road. They should arrive in ${res.target.days} day${res.target.days === 1 ? '' : 's'}.`;
        } else if (op === 'calloff') {
            res = FaithClergy.callOffMission(player, world, a);
            if (res.success) text = `You send word to ${res.name} to stay.`;
        } else if (op === 'dismiss') {
            res = FaithClergy.dismiss(player, world, a);
            if (res.success) text = `${res.name} sets down the orders.`;
        }
        if (res.success) game.ui.updateStats(player, world);
        ActionMenu.showFaithClergy(game, { ok: !!res.success, text: res.success ? text : res.reason });
    },
});
