// ActionMenu — your Stable (systems/stableTrade.js): a horse dealer's yard in a town.
//   showStable(game, q, r, msg?)   the horses on hand and what each is asked, the asking level
//                                  (cheap, fair, dear), the dealer's name and takings, and the way to
//                                  stock it (the livestock market, your herds)
//   stableAct(game, op, ...)       every button's action
// Opened from the property's panel (ui/actionMenu/trade.js). In the action menu's voice (uiKit.js).
import { ActionMenu } from './_ref.js';
import { StableTrade } from '../../systems/stableTrade.js';
import { Livestock } from '../../systems/livestock.js';
import { esc, lede, chips, purse, rowList, card, price, BTN_PLAIN } from './uiKit.js';
import { Utils } from '../../core/utils.js';

function _find(game, q, r) {
    const tile = game.world.getTile(q, r);
    const prop = tile && Array.isArray(tile.playerProperties) ? tile.playerProperties.find(p => p && p.type === 'stable') : (tile && tile.playerProperty && tile.playerProperty.type === 'stable' ? tile.playerProperty : null);
    return { tile, prop };
}

Object.assign(ActionMenu, {
    showStable(game, q, r, msg = null) {
        const { world, player } = game;
        const { tile, prop } = _find(game, q, r);
        if (!tile || !prop) { game.ui.showNotification('🐴 Stable', 'You have no stable there.', 'error'); return; }
        const st = StableTrade.state(prop);
        const sum = StableTrade.summary(world, player, tile, prop);
        const town = tile.settlement ? tile.settlement.name : 'the town';
        let html = '<div style="font-size:12px;">';
        if (msg) html += card(esc(msg.text), { tone: msg.ok ? 'good' : 'bad' });
        html += chips([
            purse(player.gold),
            ['🐴', 'Horses', `${sum.total} of 12`],
            ['🏷️', 'Sold', st.sold],
            ['⭐', 'Name', `${Math.round(st.rep)} / ${StableTrade.config().repMax || 20}`],
            st.takings ? ['💰', 'Takings', `${Utils.formatGold(st.takings)}g`, 'gold'] : null,
        ]);
        html += lede(`Your yard in ${esc(town)}. The people of the town who can afford a horse come by; each pays the asking price out of their own purse and takes the dearest horse they can pay for. About ${StableTrade.footfall(tile, prop, 1, player.skills && player.skills.commerce).toFixed(1)} callers a day at this price.`
            + (st.last ? ` Last sale: ${esc(st.last.what)} to ${esc(st.last.who)}, ${Utils.formatGold(st.last.price)}g.` : ''));
        if (prop.underConstruction) html += lede('The yard is still being built.');
        // The asking level
        const levels = StableTrade.levels();
        html += rowList(Object.entries(levels).map(([id, L]) => {
            const on = id === st.level;
            return {
                icon: id === 'low' ? '📉' : id === 'high' ? '📈' : '⚖️', name: on ? `<b>${esc(L.name)}</b>` : esc(L.name),
                desc: esc(L.desc || ''),
                side: on ? '<span style="color:#8fd18a;">✓ asking</span>' : '<span style="font-size:10px;color:var(--text-secondary);">set</span>',
                act: on ? null : 'stableAct', args: on ? null : ['level', q, r, id], tone: on ? 'good' : '',
            };
        }), 'Your asking price');
        // The horses on hand
        const stock = StableTrade.stock(world, player, tile, prop);
        const sp = Livestock.species('horse');
        html += rowList(stock.length ? stock.map(({ head, price: p }) => {
            const young = Livestock.isYoung(head, sp), old = Livestock.isOld(head, sp);
            const kind = head.sex === 'm' ? (young ? 'Colt' : 'Stallion') : (young ? 'Filly' : 'Mare');
            return {
                icon: '🐎', name: `${kind}${head.name ? ` "${esc(head.name)}"` : ''}`,
                desc: `${young ? 'a foal: asks less' : old ? 'old: asks less' : 'in her prime'}${head.sick ? ' · sick: asks far less' : ''}`.replace('her', head.sex === 'm' ? 'his' : 'her'),
                side: price(p, true),
            };
        }) : [{ icon: '🐴', name: 'The stalls are empty', desc: 'Buy horses at the livestock market, or breed your own on a horse ranch.' }], 'Horses on hand');
        // Stocking it
        html += rowList([
            { icon: '🐄', name: 'Livestock market', desc: 'Buy horses here for the stable (choose it as their place)', act: 'showLivestockMarket', args: [], side: '›' },
            { icon: '🐑', name: 'Your herds', desc: 'Move, feed and breed what you keep', act: 'showHerds', args: [], side: '›' },
            { icon: '🐎', name: 'Your horses', desc: 'Blood, schooling, hooves; the race meets', act: 'showHorses', args: [], side: '›' },
            { icon: '🌾', name: 'Husbandry', desc: 'Grass, young to come, herdsmen, the year\'s books', act: 'showHusbandry', args: [], side: '›' },
        ], 'Stock the yard');
        html += `<div style="margin-top:8px;"><button type="button" data-am-act="closePanel" style="${BTN_PLAIN}">Close</button></div></div>`;
        game.ui.showCustomPanel('🐴 Your Stable', html);
    },

    stableAct(game, op, q, r, arg) {
        const { prop } = _find(game, q, r);
        let res = { ok: false, text: 'No such stable.' };
        if (prop && op === 'level') {
            const ok = StableTrade.setLevel(prop, arg);
            res = { ok, text: ok ? `Your horses are now asked at the ${esc(String((StableTrade.levels()[arg] || {}).name || arg).toLowerCase())} price.` : 'No such price.' };
        }
        ActionMenu.showStable(game, q, r, res);
    },
});
