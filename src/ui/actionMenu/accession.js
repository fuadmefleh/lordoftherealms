// AccessionPanel — ask a village or town to join you, in peace. The odds and
// their reasons are shown before you commit; a welcome gift (real coin, to the
// town's purse) raises them. Logic: systems/accession.js.
import { ActionMenu } from './_ref.js';
import { Accession } from '../../systems/accession.js';
import { BTN_GOLD, BTN_PLAIN, esc, lede, chips, card } from './uiKit.js';

const NOTE = 'font-size: 11px; color: #9d937c; margin: 2px 0;';

function _pct(v) { return `${Math.round(v * 100)}%`; }

export const AccessionPanel = {
    show(game, tile, gift = 0) {
        const player = game.player;
        const world = game.world;
        const a = Accession.assess(player, world, tile, gift);
        const s = tile.settlement;
        let h = '<div>';
        if (!a.ok) {
            h += lede(`🤝 <b>${esc(s.name)}.</b> ${esc(a.reason)}`);
            game.ui.showCustomPanel('Invite to Join', h + '</div>');
            return;
        }
        const goal = a.ruled
            ? `join <b>${esc(a.ruled.name)}</b>`
            : 'come under your protection. Three such places let you proclaim a kingdom (Form Kingdom)';
        h += lede(`🤝 <b>Ask ${esc(s.name)} to join you.</b> You put it to the elders in the square: ${goal}. ${a.foreign ? `It is sworn to ${esc(a.owner.name)}, which will not forget it.` : 'No crown claims it.'}`);
        h += chips([
            { icon: '🎲', label: 'Their yes', value: _pct(a.chance), cls: 'gold' },
            { icon: '⚡', label: 'Costs', value: `${Accession.apCost()} AP` },
            { icon: '💰', label: 'Your purse', value: `${Math.floor(player.gold || 0)}g` },
        ]);
        const rows = a.parts.map(p => `<div style="display:flex;justify-content:space-between;${NOTE}"><span>${esc(p.label)}</span><span style="color:${p.value >= 0 ? '#7fd07f' : '#e07070'};">${p.value >= 0 ? '+' : ''}${Math.round(p.value * 100)}%</span></div>`).join('');
        h += card(rows || `<div style="${NOTE}">They have no reason to lean either way.</div>`, { title: 'What the elders weigh' });
        const gifts = a.gifts.map(g => {
            const can = (player.gold || 0) >= g;
            const lit = g === gift;
            return `<button ${can ? '' : 'disabled'} onclick="window._accession.gift(${g})" style="${lit ? BTN_GOLD : BTN_PLAIN}${can ? '' : 'opacity:.4;'}">${g ? `${g}g` : 'No gift'}</button>`;
        }).join(' ');
        h += card(`<div style="${NOTE}margin-bottom:8px;">A welcome gift goes into the town's own purse, and stays there whatever they answer.</div><div style="display:flex;gap:6px;flex-wrap:wrap;">${gifts}</div>`, { title: 'Welcome gift' });
        h += `<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;"><button data-am-act="closePanel" style="${BTN_PLAIN}">Cancel</button><button onclick="window._accession.ask()" style="${BTN_GOLD}">🤝 Put it to them</button></div>`;
        h += '</div>';
        game.ui.showCustomPanel('Invite to Join', h);
        window._accession = {
            gift: (g) => AccessionPanel.show(game, tile, g),
            ask: () => {
                if (player.q !== tile.q || player.r !== tile.r) { game.ui.showNotification('Cannot Ask', `You must stand in ${s.name} to put it to the elders.`, 'error'); return; }
                if (!ActionMenu.commitPendingAP(game)) return;
                const r = Accession.invite(player, world, tile, { gift });
                game.ui.hideCustomPanel();
                if (r.success) game.ui.showNotification('🤝 They Join You', r.text, 'success');
                else game.ui.showNotification(r.declined ? 'The Elders Decline' : 'Cannot Ask', r.reason, r.declined ? 'warning' : 'error');
                game.ui.updateStats(player, world);
            },
        };
    },
};
