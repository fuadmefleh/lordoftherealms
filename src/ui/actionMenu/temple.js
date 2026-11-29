// ============================================
// ACTION MENU — Your Temple: its keeper, its coffer (player/templeKeeping.js)
// ============================================
// The house of worship the player stands at: who keeps it (hire a priest or a
// lettered townsperson from the town; a hermit in the wild), the wage, the
// faithful's offerings in the coffer (take them, or give them to the poor).

import { ActionMenu } from './_ref.js';
import { TempleKeeping } from '../../player/templeKeeping.js';
import { Devotion } from '../../systems/devotion.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { lede, chips, rowList, card, price, purse, esc } from './uiKit.js';
import { Utils } from '../../core/utils.js';
// (the clergy of your own faith: its panel, reached from here)
import './faithClergy.js';

function _tile(game) {
    return game.world.getTile(game.player.q, game.player.r);
}

const KIND = { priest: 'a priest', lay: 'takes orders (a lay keeper)', hermit: 'a hermit' };

Object.assign(ActionMenu, {
    /** Your temple where you stand. */
    showTemple(game, message = null) {
        const { player, world } = game;
        const tile = _tile(game);
        const rb = tile && tile.religiousBuilding;
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'gold' : 'bad' });
        if (!rb || !TempleKeeping.isMine(player, tile)) {
            html += lede('There is no temple of yours here.');
            game.ui.showCustomPanel('⛪ Your Temple', html + '</div>');
            return;
        }
        // (a town not yet walked through has its people reckoned now, to hire from)
        if (tile.settlement && !tile.settlement.folk) { try { Townsfolk.seed(tile.settlement, world, { q: tile.q, r: tile.r }); } catch (e) { /* none to hire */ } }
        const s = tile.settlement;
        html += lede(`${esc(rb.icon || '⛪')} <b>${esc(rb.name)}</b> of ${esc(rb.religion || 'your faith')}${s ? ` in ${esc(s.name)}` : ''}. ${rb.underConstruction ? `Still going up: ${rb.constructionDaysLeft || '?'} days of work left.` : rb.faithId && rb.dedicated != null ? 'Consecrated.' : ''}`);
        const due = TempleKeeping.offeringsDue(player, world, tile);
        html += chips([purse(player.gold), ['💰', 'Coffer', `${Utils.formatGold(rb.coffer || 0)}g`], ['🙏', 'Offerings', `~${Utils.formatGold(due)}g/day`]]);

        // The keeper
        const k = rb.keeper;
        if (k) {
            const rows = [{ icon: '🧑‍⚖️', name: esc(k.name), desc: `${KIND[k.kind] || ''} · ${Utils.formatGold(k.wage)}g a month, paid to day ${k.paidTo}${k.missed ? ` · ${k.missed} month${k.missed === 1 ? '' : 's'} unpaid` : ''}`, side: 'keeps it', tone: k.missed ? 'warn' : 'good' }];
            rows.push({ icon: '🚪', name: 'Let them go', desc: 'The temple goes untended: the faithful give little to an offering box', side: '', tone: 'bad', act: 'templeAct', args: ['dismiss'] });
            html += rowList(rows, '⛪ The keeper');
        } else {
            const cands = TempleKeeping.candidates(player, world, tile);
            const rows = cands.map(c => ({
                icon: c.kind === 'priest' ? '✝️' : c.kind === 'hermit' ? '🧙' : '📜',
                name: `Hire ${esc(c.name)}`,
                desc: `${c.clergy ? 'A priest of your own faith (half wage: already on its stipend)' : c.kind === 'priest' ? 'A priest' : c.kind === 'hermit' ? 'Keeps a hermit\'s watch over it' : `${esc(c.role || 'townsperson')}, ${c.age}, letters ${c.lit}: would take orders`} · ${Math.round(c.quality * 100)}% as good as a trained priest`,
                side: `${price(c.wage, (player.gold || 0) >= c.wage)}/mo`,
                off: (player.gold || 0) < c.wage, why: `The first month's wage is ${Utils.formatGold(c.wage)}g.`,
                act: 'templeAct', args: ['hire', c.id],
            }));
            if (rb.keeperComing) {
                const c = rb.keeperComing;
                const left = Math.max(0, (c.arrives || 0) - (world.day || 0));
                html += rowList([
                    { icon: '🧳', name: `${esc(c.name)} is on the way`, desc: `From ${esc(c.from.town || 'afar')} · arrives ${left ? `in ${left} day${left === 1 ? '' : 's'}` : 'today'} · ${Utils.formatGold(c.wage)}g a month`, side: 'coming', tone: 'good' },
                    { icon: '✋', name: 'Call it off', desc: 'They stay at home (what you paid them is theirs)', side: '', tone: 'bad', act: 'templeAct', args: ['calloff'] },
                ], '⛪ Sent for');
            } else {
                if (!rows.length) rows.push({ icon: '⛪', name: 'No one here will keep it', desc: s ? 'No priest, and no one lettered enough to take orders' : '', off: true, side: '' });
                html += rowList(rows, '⛪ Hire a keeper');
                // A priest from another town, anywhere: they come with their household
                const far = TempleKeeping.farCandidates(player, world, tile);
                const frows = far.map(c => ({
                    icon: '🧳',
                    name: `Send for ${esc(c.name)}`,
                    desc: `Priest of ${esc(c.town)}, ${c.age} · ${c.dist} hexes away, ${c.days} day${c.days === 1 ? '' : 's'} on the road · ${Utils.formatGold(c.wage)}g a month${s ? ' · comes to live here with their family' : ' · leaves home to live at the temple'}${c.onlyPriest ? ` · <span style="color:#f0b35a;">${esc(c.town)}'s only priest</span>` : ''}`,
                    side: `${price(c.total, (player.gold || 0) >= c.total)}`,
                    title: `The journey ${Utils.formatGold(c.travel)}g and the first month ${Utils.formatGold(c.wage)}g, paid now`,
                    off: (player.gold || 0) < c.total, why: `Their journey and first month come to ${Utils.formatGold(c.total)}g.`,
                    act: 'templeAct', args: ['send', [c.q, c.r, c.id]],
                }));
                if (!frows.length) frows.push({ icon: '🧳', name: 'No priest elsewhere will come', desc: 'No town near enough has a priest to spare', off: true, side: '' });
                html += rowList(frows, '🧳 Send for a priest from afar');
            }
        }

        // Your own religion's clergy (player/faithClergy.js)
        if (!rb.faithId && player.religion && rb.religion === player.religion.name) {
            html += rowList([{ icon: '📿', name: 'Clergy of your faith', desc: 'Your priests, their stipends and missions; ordain converts of this town', side: '', act: 'showFaithClergy' }], '📿 Clergy');
        }

        // What a keeper does
        const what = [
            { icon: '🙏', name: 'Offerings', desc: 'The faithful of the town give each day, out of its purse, into the coffer (an untended box takes a fifth as much)', side: '' },
        ];
        if (!rb.faithId) what.push({ icon: '📈', name: 'Conversion', desc: `Spreads your faith ×${TempleKeeping.conversionMult(rb).toFixed(2)} around the temple (×${(1 + TempleKeeping.config().conversionBonus).toFixed(2)} with a priest)`, side: '' });
        else what.push({ icon: '⭐', name: 'Standing', desc: `Your standing with ${esc(rb.religion)}: ${Math.round(Devotion.standing(player, rb.faithId))}${rb.realmTemple != null ? ' · keeps the realm\'s piety' : ''}`, side: '' });
        if (s) what.push({ icon: '📖', name: 'The parish school', desc: 'A priest keeping it teaches the town\'s children where it has no priest of its own', side: '' });
        html += rowList(what, 'What a keeper does');

        // The coffer
        if ((rb.coffer || 0) > 0) {
            html += rowList([
                { icon: '💰', name: 'Take the offerings', desc: 'Into your purse', side: `${Utils.formatGold(rb.coffer)}g`, act: 'templeAct', args: ['take'] },
                ...(s ? [{ icon: '🤲', name: 'Give them to the poor', desc: `Back into ${esc(s.name)}'s purse; karma for it`, side: `${Utils.formatGold(rb.coffer)}g`, act: 'templeAct', args: ['give'] }] : []),
            ], '💰 The coffer');
        }
        html += '</div>';
        game.ui.showCustomPanel('⛪ Your Temple', html);
    },

    /** Every button on the panel. */
    templeAct(game, op, a = null) {
        const { player, world } = game;
        const tile = _tile(game);
        let res = { success: false, reason: 'There is no temple here.' };
        let text = '';
        if (op === 'hire') {
            res = TempleKeeping.hire(player, world, tile, a);
            if (res.success) text = `${res.keeper.name} takes the keys of the temple. The first month's ${Utils.formatGold(res.keeper.wage)}g is paid.`;
        } else if (op === 'send') {
            const [q, r, pid] = Array.isArray(a) ? a : [];
            res = TempleKeeping.sendFor(player, world, tile, q, r, pid);
            if (res.success) text = `You send to ${res.candidate.town} for ${res.coming.name}, with ${Utils.formatGold(res.candidate.total)}g for the road and the first month. They should arrive in ${res.candidate.days} day${res.candidate.days === 1 ? '' : 's'}.`;
        } else if (op === 'calloff') {
            res = TempleKeeping.callOff(player, world, tile);
            if (res.success) text = `You send word to ${res.name} not to come.`;
        } else if (op === 'dismiss') {
            res = TempleKeeping.dismiss(player, world, tile);
            if (res.success) text = `${res.name} hands back the keys.`;
        } else if (op === 'take') {
            res = TempleKeeping.takeCoffer(player, tile);
            if (res.success) text = `You take ${Utils.formatGold(res.amount)}g of offerings.`;
        } else if (op === 'give') {
            res = TempleKeeping.giveCoffer(player, tile);
            if (res.success) text = `You give ${Utils.formatGold(res.amount)}g to the poor of the town.${res.karma ? ` Karma +${res.karma}.` : ''}`;
        }
        if (res.success) game.ui.updateStats(player, world);
        ActionMenu.showTemple(game, { ok: !!res.success, text: res.success ? text : res.reason });
    },
});
