// ActionMenu — Building goods carted to a site (player/buildCarts.js; systems/buildStores.js).
//   showBuildCarts(game, dest?)   where to send (the hex you stand on, your store-rooms, build yards,
//                                 property sites), every store-room's goods with a Send 10 / Send all
//                                 at the carters' terms, the loads on the road, your build yards
//   buildCartsAct(game, op, ...)  every button's action
// In the action menu's voice (ui/actionMenu/uiKit.js).
import { ActionMenu } from './_ref.js';
import { BuildCarts } from '../../player/buildCarts.js';
import { BuildStores } from '../../systems/buildStores.js';
import { Distribution } from '../../player/distribution.js';
import { PlayerInventory } from '../../player/inventory.js';
import { esc, lede, chips, purse, rowList, BTN_PLAIN, BTN_GOLD, BTN_OFF } from './uiKit.js';
import { Utils } from '../../core/utils.js';

const SMALL = 'padding:2px 8px; margin:0 0 0 4px; font-size:11px;';
const _gn = (id) => esc(Distribution.goodName(id).toLowerCase());
/** The building goods first (what the builds draw on), then the rest. */
const BUILD_GOODS = ['planks', 'stone', 'wood', 'bricks', 'iron', 'tools', 'nails', 'lime'];

let _dest = null;

function _btn(label, args, on = true, style = BTN_PLAIN, title = '') {
    if (!on) return `<button type="button" disabled style="${BTN_OFF} ${SMALL}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
    return `<button type="button" data-am-act="buildCartsAct" data-am-args="${esc(JSON.stringify(args))}" style="${style} ${SMALL}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
}

const _key = (d) => (d ? (d.kind === 'warehouse' ? `w${d.id}` : `y${d.q},${d.r}`) : '');

Object.assign(ActionMenu, {
    /** The carting panel. `dest` (optional): { kind, id?, q, r } to send to. */
    showBuildCarts(game, dest = null) {
        const { player, world } = game;
        const dests = BuildCarts.destinations(player, world);
        if (dest) _dest = dest;
        // (a hex picked elsewhere — the build menu's site — is offered too)
        if (_dest && Number.isFinite(_dest.q) && !dests.some(x => _key(x) === _key(_dest))) {
            const name = _dest.kind === 'warehouse' ? 'that store-room' : `a build yard at ${BuildCarts.placeName(world, player, _dest.q, _dest.r)}`;
            dests.unshift({ ..._dest, name });
        }
        let d = _dest && dests.find(x => _key(x) === _key(_dest));
        if (!d) d = dests[0] || null;
        _dest = d;
        let html = '<div style="font-size:12px;">';
        html += chips([purse(player.gold), ['🚚', 'On the road', BuildCarts.inTransit(player).length]]);
        html += lede('Have carters take building goods from a store-room to where you build: a site in the country, a town where you rent none, another store-room. Whatever you build on that hex (a property, a road, a building to let, repairs) takes them first, at no coin. Carriage is paid by weight and distance; tolls and robbers on the road as for any consignment.');
        if (!d) return game.ui.showCustomPanel('🚚 Cart Building Goods', `${html}<p class="pk-lede">You have nowhere to send to.</p></div>`);
        // Where to
        html += rowList(dests.map(x => ({
            icon: x.kind === 'warehouse' ? '📦' : '🧱', name: esc(x.name),
            desc: _key(x) === _key(d) ? '<b>sending here</b>' : 'send here', act: _key(x) === _key(d) ? null : 'buildCartsAct', args: ['dest', x], side: _key(x) === _key(d) ? '✔' : '›',
        })), 'Send to');
        // From every store-room
        const ws = (player.merchantPrince && player.merchantPrince.warehouses) || [];
        for (const w of ws) {
            if (d.kind === 'warehouse' && d.id === w.id) continue;
            const goods = Object.entries(w.goods || {}).map(([id, n]) => [id, Math.floor(n + 1e-9)]).filter(([, n]) => n >= 1)
                .sort((a, b) => ((BUILD_GOODS.indexOf(a[0]) + 1 || 99) - (BUILD_GOODS.indexOf(b[0]) + 1 || 99)) || a[0].localeCompare(b[0]));
            const rows = goods.map(([id, n]) => {
                const ten = Math.min(10, n);
                const q1 = BuildCarts.quote(player, world, w.id, d, id, ten);
                const qa = BuildCarts.quote(player, world, w.id, d, id, n);
                const lb = Math.round(PlayerInventory.itemWeight(id) * n);
                const desc = qa.ok ? `${qa.days > 0 ? `${qa.days} day${qa.days === 1 ? '' : 's'} by cart` : 'on the same hex'} · all ${n} (${lb} lb) ${Utils.formatGold(qa.fee)}g${qa.rob > 0.005 ? ` · ${Math.round(qa.rob * 100)}% robbery risk` : ''}` : esc(qa.why || '');
                return {
                    icon: BUILD_GOODS.includes(id) ? '🧱' : '📦', name: `${_gn(id)} × ${n}`, desc,
                    side: _btn(`Send ${ten}`, ['send', w.id, id, ten], q1.ok && player.gold >= q1.fee, BTN_PLAIN, q1.ok ? `${Utils.formatGold(q1.fee)}g carriage` : (q1.why || ''))
                        + _btn('Send all', ['send', w.id, id, n], qa.ok && player.gold >= qa.fee, BTN_GOLD, qa.ok ? `${Utils.formatGold(qa.fee)}g carriage` : (qa.why || '')),
                };
            });
            html += rowList(rows.length ? rows : [{ icon: '📦', name: 'Empty', desc: 'Nothing in store to send' }], `From your store-room in ${esc(w.town)}`);
        }
        if (!ws.length) html += lede('You rent no store-room: rent one in a town (the market\'s 🏭 Merchant Prince ▸ Warehouse) and stock it to cart goods from.');
        // On the road
        const road = BuildCarts.inTransit(player).map(c => ({
            icon: '🚚', name: `${c.qty} ${_gn(c.good)}`, desc: `${esc(c.from.name)} → ${esc(c.to.name)} · arrives day ${c.arriveDay}`,
        }));
        html += rowList(road, 'On the road');
        // The yards
        const here = (y) => y.q === player.q && y.r === player.r;
        html += rowList(BuildStores.yards(player).map(y => ({
            icon: '🧱', name: `Build yard at ${esc(BuildCarts.placeName(world, player, y.q, y.r))}`,
            desc: Object.entries(y.goods).filter(([, n]) => n >= 1).map(([id, n]) => `${Math.floor(n)} ${_gn(id)}`).join(', ') || 'empty',
            side: here(y) ? _btn('To packs', ['packs', y.q, y.r], true, BTN_PLAIN, 'Load the yard into your packs') : '',
        })), 'Your build yards');
        html += '</div>';
        game.ui.showCustomPanel('🚚 Cart Building Goods', html);
    },

    buildCartsAct(game, op, a = null, b = null, c = null) {
        const { player, world } = game;
        let res = null;
        if (op === 'dest') _dest = a;
        else if (op === 'send') res = BuildCarts.send(player, world, a, _dest, b, c);
        else if (op === 'packs') {
            const y = BuildStores.yardAt(player, { q: a, r: b });
            let moved = 0;
            for (const [id, n0] of Object.entries((y && y.goods) || {})) {
                const n = Math.floor(n0 + 1e-9);
                if (!(n > 0)) continue;
                let k = n;
                while (k > 0 && !PlayerInventory.addItem(player, id, k).success) k = Math.floor(k / 2);
                if (k > 0) { BuildStores.take(player, { q: a, r: b }, id, k); moved += k; }
            }
            res = moved > 0 ? { success: true, text: `You load ${moved} from the yard into your packs.` } : { success: false, reason: 'Your packs can take none of it.' };
        }
        if (res) {
            game.ui.showNotification('🚚 Building Goods', res.success ? res.text : (res.reason || 'Not possible.'), res.success ? 'success' : 'error');
            game.ui.updateStats(player, world);
        }
        ActionMenu.showBuildCarts(game);
    },
});
