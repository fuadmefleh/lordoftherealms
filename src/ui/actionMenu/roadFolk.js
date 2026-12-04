// ActionMenu — ordinary folk met on the road (systems/roadTraffic.js): a carter,
// peddler, drover, pilgrims, harvest hands, a family on the move, a gentry party
// or a messenger. Pass the time of day (where they are from and bound), buy from
// a pack, or rob them (the fight goes through the shared attack panel,
// ActionMenu.performAttack). Buttons route through data-am-act → ActionMenu.roadFolkAct.
import { ActionMenu } from './_ref.js';
import { RoadTraffic } from '../../systems/roadTraffic.js';
import { card, chips, rowList, esc } from './uiKit.js';
import { Utils } from '../../core/utils.js';

const MUTED = 'font-size:11px; color:#a99a78;';

Object.assign(ActionMenu, {
    /** Hail a party within a hex. */
    showRoadFolk(game, unitId, message = null) {
        const { player, world } = game;
        const u = RoadTraffic.find(world, unitId);
        if (!u || !RoadTraffic.meetable(player, world, 99).includes(u)) {
            game.ui.showNotification('On the Road', 'They have gone on.', 'info');
            return;
        }
        const people = Math.max(1, Math.floor(u.population || 1));
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'good' : 'bad' });
        let body = `<div style="${MUTED}">${esc(u.fromName)} → ${esc(u.toName)} · ${Math.round(RoadTraffic.progress(u) * 100)}% of the way</div>`;
        body += chips([['👥', 'Party', people], u.purse > 0 ? ['💰', 'Purse', `~${Utils.formatGold(Math.floor(u.purse))}g`] : null]);
        body += `<div style="${MUTED} font-style:italic; margin-top:4px;">“${esc(RoadTraffic.talk(u))}”</div>`;
        html += card(body, { icon: u.icon, title: esc(u.name), side: '' });
        const rows = [];
        for (const o of RoadTraffic.offers(u)) {
            rows.push({ icon: o.icon || '📦', name: `Buy ${esc(o.name)}`, desc: `${o.qty} in the pack · ${o.buy} gold each`, act: 'roadFolkAct', args: ['buy', u.id, o.id, 1] });
        }
        rows.push({ icon: '👋', name: 'Let them walk on', act: 'roadFolkAct', args: ['close', u.id] });
        rows.push({ icon: '🗡️', name: 'Rob them', desc: 'Preying on travellers is dishonourable, and their realm will hear of it', act: 'roadFolkAct', args: ['rob', u.id], tone: 'bad' });
        html += rowList(rows);
        html += '</div>';
        game.ui.showCustomPanel(`${u.icon || '🚶'} On the Road`, html);
    },

    roadFolkAct(game, op, unitId, goodId = null, qty = 1) {
        if (op === 'rob') {
            ActionMenu._pendingAP = ActionMenu.getAPCost('attack_unit');
            ActionMenu.performAttack(game, unitId);
            return;
        }
        if (op === 'buy') {
            const r = RoadTraffic.buy(game.player, game.world, unitId, goodId, Number(qty) || 1);
            ActionMenu.showRoadFolk(game, unitId, { ok: r.success, text: r.success ? `Bought for ${Utils.formatGold(r.cost)} gold.` : r.reason });
            return;
        }
        if (game.ui.hideCustomPanel) game.ui.hideCustomPanel();
    },
});
