// ActionMenu — the Armourer (systems/armourer.js, systems/armsFit.js, data/armourer.json): a
// town smith's work on what you wear and wield — cut to your measure, quilted, re-riveted, tempered,
// balanced, honed — your House's arms painted on shield and surcoat, pieces ordered to your measure
// with a day they are due, the arms-seller's block, and fitting your soldiers' kits.
//   showArmourer(game, msg?)   the panel, four tabs: Fit & repair, Heraldry, Orders, Retinue
//   armourerAct(game, op, ...) every button
// Opened from the town's 'armourer' action (the Fight & Army district); Arms & Armour's "hone" routes
// here too. In the action menu's voice (uiKit.js).
import { ActionMenu } from './_ref.js';
import { Arms } from '../../systems/arms.js';
import { Armourer } from '../../systems/armourer.js';
import { itemIcon } from '../icons.js';
import { esc, lede, chips, purse, rowList, card, panelTabs, price, more, BTN_PLAIN } from './uiKit.js';

const TABS = [['fit', '🔨 Fit & repair', 'Cut to your measure, line, re-rivet, temper, balance, hone'], ['heraldry', '🛡️ Heraldry', 'Your House\'s arms on shield and surcoat'], ['orders', '⚒️ Orders', 'Pieces made to your measure, and what the arms-seller has'], ['retinue', '⚔️ Retinue', 'Fit your soldiers\' kits']];
let _tab = 'fit';
let _draft = null;

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const pctW = (v) => `${Math.round(_num(v))}%`;

function _town(game) {
    const t = game.world.getTile(game.player.q, game.player.r);
    return t && t.settlement ? t.settlement : null;
}

function fitTab(game, s) {
    const { player, world } = game;
    const gold = _num(player.gold);
    const m = s ? Armourer.master(s, world) : null;
    let html = lede(m ? `${esc(m.name)} is the master smith here (skill ${m.level}). Work done by a smith is paid to the smith and the town; rivets and quilting you can do yourself from your packs.`
        : 'There is no smith in this place: only what you can do yourself from your packs.');
    let any = false;
    for (const slot of Arms.SLOTS) {
        const d = Armourer.describe(player, slot);
        if (!d) continue;
        any = true;
        const def = Arms.config().slots[slot] || { label: slot, icon: '⚔️' };
        const rows = [{
            icon: itemIcon(d.id, esc(Arms.iconOf(d.id)), 22), name: esc(Arms.nameOf(d.id)),
            desc: [`${esc(d.word)}`, `lining ${pctW(d.lining)}`, `rivets ${pctW(d.rivets)}`, d.temper != null ? `temper ${pctW(d.temper)}` : '', d.balance != null ? `balance ${pctW(d.balance)}` : '', d.device ? `painted: ${esc(d.device)}` : ''].filter(Boolean).join(' · '),
            side: `fit ${pctW(d.fit)}`, tone: d.rivets < 40 ? 'warn' : null,
        }];
        for (const sv of (s ? Armourer.services(player, world, s, slot) : [])) {
            const can = sv.ok && gold >= sv.total;
            rows.push({
                icon: { fit: '📏', lining: '🧵', rivets: '🔩', temper: '🔥', balance: '⚖️', device: '🎨' }[sv.kind] || '🔨',
                name: esc(sv.label), desc: esc(`${sv.hours} hour${sv.hours === 1 ? '' : 's'}${sv.master ? ` · ${sv.master}` : ''}`),
                side: price(sv.total, gold >= sv.total), off: !can, why: esc(sv.why || 'Your purse is short.'),
                act: 'armourerAct', args: ['service', slot, sv.kind],
            });
        }
        for (const kind of ['rivets', 'lining']) {
            if (!ARMOUR(slot) || (kind === 'rivets' && d.rivets >= 99.5) || (kind === 'lining' && d.lining >= 99.5)) continue;
            rows.push({
                icon: kind === 'rivets' ? '🔩' : '🧵', name: kind === 'rivets' ? 'Re-rivet it yourself' : 'Quilt it yourself', desc: 'From the nails, linen and wool in your packs; trains smithing',
                act: 'armourerAct', args: ['self', slot, kind],
            });
        }
        html += rowList(rows, `${def.icon} ${esc(def.label)}`);
    }
    if (!any) html += lede('You wear and carry no arms. Take them up in Arms &amp; Armour first.');
    const main = Arms.equipped(player, 'main');
    if (main && Arms.item(main.id).edge) {
        const st = Armourer.state(player);
        const stones = Math.floor(_num(player.inventory && player.inventory.whetstone));
        html += rowList([{
            icon: '⬛', name: 'Hone your blade on a whetstone', desc: `${Math.round(main.edge)}% edge · ${st.stone > 0 ? `${st.stone} honing${st.stone === 1 ? '' : 's'} left on this stone` : `${stones} whetstone${stones === 1 ? '' : 's'} in your packs`}; each stone is worn away in time`,
            off: main.edge >= 99.5 || (stones < 1 && st.stone <= 0), why: main.edge >= 99.5 ? 'The edge is already keen.' : 'You have no whetstone.',
            act: 'armourerAct', args: ['hone'],
        }], 'Whetstone');
    }
    return html;
}
function ARMOUR(slot) { return ['head', 'body', 'legs', 'feet', 'hands', 'off'].includes(slot); }

function heraldryTab(game, s) {
    const { player, world } = game;
    const st = Armourer.state(player);
    const D = Armourer.data().device;
    const cur = st.arms;
    let html = '';
    if (cur) {
        const where = Armourer.shown(player);
        html += card(`<div style="font-size:11px;color:var(--text-secondary);">Worn on: ${where ? esc(where) : 'nothing yet: paint it on a shield or a surcoat'} · talked of as ${esc(Armourer.stage(player))} (renown ${Math.round(Armourer.renown(player))}) · ${Math.round(Armourer.recogniseChance(player) * 100)}% of strangers know it.</div>`,
            { title: esc(cur.label), icon: '🛡️', side: st.surcoat ? 'surcoat painted' : '', tone: 'gold' });
    } else html += lede('Your House has no arms yet. Design them here (it costs nothing; painting does), then have them painted on your shield or a surcoat. A device fought under in duels grows known, and strangers will hail it.');
    const d = _draft || { field: cur ? cur.field : D.fields[0], ordinary: cur ? cur.ordinary : D.ordinaries[0], charge: cur ? cur.charge : D.charges[0] };
    const pick = (key, list, head) => rowList(list.map(v => ({
        icon: d[key] === v ? '✅' : '▫️', name: esc(v), tone: d[key] === v ? 'good' : '', act: 'armourerAct', args: ['draft', key, v],
    })), head);
    html += more(`🎨 Design: <b>${esc(d.ordinary === 'plain' ? 'a field' : d.ordinary)} ${esc(d.field)}, ${esc(d.charge)}</b>`,
        pick('field', D.fields, 'The field') + pick('ordinary', D.ordinaries, 'The ordinary') + pick('charge', D.charges, 'The charge'), !cur);
    html += rowList([{ icon: '✍️', name: cur ? 'Adopt this design as your arms' : 'Adopt these arms', desc: 'Free; pieces already painted keep the old device', act: 'armourerAct', args: ['design'] }]);
    if (cur) {
        const plan = s ? Armourer._goods(player, world, s, D.surcoatGoods) : null;
        const fee = plan ? Math.max(3, Math.round(plan.cost * 0.5)) : 0;
        const rows = [{
            icon: '👘', name: 'Paint a surcoat', desc: s ? `Linen and dyes (${esc(Object.entries(D.surcoatGoods).map(([g, n]) => `${n} ${g}`).join(', '))}) and a seamstress's fee` : 'Wants a town',
            side: plan ? price(fee + plan.cost, _num(player.gold) >= fee + plan.cost) : '', off: !s || (plan && plan.short.length > 0), why: s ? `No ${esc((plan.short || []).join(', '))} to be had.` : 'You are not in a town.',
            act: 'armourerAct', args: ['surcoat'],
        }];
        html += rowList(rows, 'Painting');
        html += lede('To paint the arms on your shield (or helm), use the smith\'s service "Paint your arms" on that piece under Fit & repair.');
    }
    return html;
}

function ordersTab(game, s) {
    const { player, world } = game;
    const st = Armourer.state(player);
    const gold = _num(player.gold);
    const day = _num(world.day);
    let html = '';
    const mine = st.orders.filter(o => !o.delivered);
    const here = s ? mine.filter(o => o.q === s.q && o.r === s.r && day >= o.readyDay) : [];
    const rows = mine.map(o => {
        const ready = day >= o.readyDay;
        return {
            icon: ready ? '✅' : '⏳', name: esc(Arms.nameOf(o.item)), desc: `${esc(o.master)} in ${esc(o.town)} · promised by day ${o.due}${o.readyDay > o.due && !ready ? ' (running late)' : ''}`,
            side: ready ? 'ready' : `${Math.max(0, o.readyDay - day)} days`, tone: ready ? 'good' : '',
        };
    });
    if (rows.length) html += rowList(rows, 'Your orders');
    if (here.length) html += rowList([{ icon: '📦', name: `Collect ${here.length} finished piece${here.length === 1 ? '' : 's'}`, desc: 'A late one is rebated out of the master\'s purse', act: 'armourerAct', args: ['collect'], tone: 'gold' }]);
    if (!s || !Armourer.master(s, world)) return html + lede('There is no smith here to order from or buy from.');
    const stock = Armourer.stock(player, world, s);
    html += rowList(stock.length ? stock.map(l => ({
        icon: itemIcon(l.id, esc(Arms.iconOf(l.id)), 20), name: esc(l.name), desc: `on the block · ${l.qty} to be had${l.iron ? ` · uses ${l.iron} of the town's iron` : ''}`,
        side: price(l.price, gold >= l.price), off: gold < l.price, why: 'Your purse is short.', act: 'armourerAct', args: ['buy', l.id],
    })) : [{ icon: '⚒️', name: 'Nothing on the block', desc: 'The smiths have no iron to spare this month.' }], 'The arms-seller\'s block');
    const ids = Object.keys(Arms.items()).filter(id => Arms.basePrice(id) > 0);
    const bySlot = {};
    for (const id of ids) (bySlot[Arms.item(id).slot] = bySlot[Arms.item(id).slot] || []).push(id);
    let body = '';
    for (const slot of Arms.SLOTS) {
        const list = (bySlot[slot] || []).sort((a, b) => Arms.basePrice(a) - Arms.basePrice(b));
        if (!list.length) continue;
        const def = Arms.config().slots[slot] || { label: slot, icon: '⚔️' };
        body += rowList(list.map(id => {
            const q = Armourer.quote(player, world, s, id);
            return q.reason ? { icon: itemIcon(id, esc(Arms.iconOf(id)), 18), name: esc(Arms.nameOf(id)), off: true, why: esc(q.reason) }
                : { icon: itemIcon(id, esc(Arms.iconOf(id)), 18), name: esc(Arms.nameOf(id)), desc: `${q.days} days, cut to your measure`, side: price(q.total, gold >= q.total), off: gold < q.total, why: 'Your purse is short.', act: 'armourerAct', args: ['order', id] };
        }), `${def.icon} ${esc(def.label)}`);
    }
    html += more('⚒️ Order a piece to your measure (arrives fitted)', body);
    return html;
}

function retinueTab(game, s) {
    const { player, world } = game;
    const units = (player.army || []).filter(u => u && u.kit && typeof u.kit === 'object' && !u.mercenary);
    const unfitted = units.filter(u => !u.kit.fitted);
    const R = Armourer.data().retinue || {};
    const fee = Math.round(unfitted.length * _num(R.fitFee));
    let html = lede(`${units.length} of your soldiers carry kits; ${units.length - unfitted.length} are fitted. A soldier in a kit cut to his build fights better (the fee goes to the smith).`);
    html += rowList([{
        icon: '📏', name: `Fit ${unfitted.length} kit${unfitted.length === 1 ? '' : 's'}`, desc: s && Armourer.master(s, world) ? 'The master smith measures each man' : 'Wants a town smith',
        side: unfitted.length ? price(fee, _num(player.gold) >= fee) : '', off: !unfitted.length || !s || !Armourer.master(s, world), why: unfitted.length ? 'There is no smith here.' : 'No soldier has a kit wanting a fitting.',
        act: 'armourerAct', args: ['retinue'],
    }]);
    return html;
}

Object.assign(ActionMenu, {
    showArmourer(game, msg = null) {
        const { player } = game;
        const s = _town(game);
        let html = '<div style="font-size:12px;">';
        if (msg) html += card(esc(msg.text), { tone: msg.ok ? 'good' : 'bad' });
        html += chips([purse(player.gold), s ? ['🏘️', esc(s.name)] : null]);
        html += panelTabs(game, {
            id: 'armourer', title: '🛡️ The Armourer', tabs: TABS, active: _tab,
            go: (k) => { _tab = k; ActionMenu.showArmourer(game); },
            attrsFor: (k) => `data-am-act="armourerAct" data-am-args='${esc(JSON.stringify(['tab', k]))}'`,
        });
        html += _tab === 'heraldry' ? heraldryTab(game, s) : _tab === 'orders' ? ordersTab(game, s) : _tab === 'retinue' ? retinueTab(game, s) : fitTab(game, s);
        html += `<div style="margin-top:8px;"><button type="button" data-am-act="closePanel" style="${BTN_PLAIN}">Close</button></div></div>`;
        game.ui.showCustomPanel('🛡️ The Armourer', html);
    },

    armourerAct(game, op, a = null, b = null) {
        const { player, world } = game;
        const s = _town(game);
        let res = null;
        if (op === 'tab') { _tab = TABS.some(t => t[0] === a) ? a : 'fit'; ActionMenu.showArmourer(game); return; }
        if (op === 'draft') {
            const st = Armourer.state(player);
            const D = Armourer.data().device;
            _draft = _draft || { field: st.arms ? st.arms.field : D.fields[0], ordinary: st.arms ? st.arms.ordinary : D.ordinaries[0], charge: st.arms ? st.arms.charge : D.charges[0] };
            _draft[a] = b;
            ActionMenu.showArmourer(game);
            return;
        }
        if (op === 'design') {
            const st = Armourer.state(player);
            const D = Armourer.data().device;
            const d = Armourer.design(player, _draft || { field: st.arms ? st.arms.field : D.fields[0], ordinary: st.arms ? st.arms.ordinary : D.ordinaries[0], charge: st.arms ? st.arms.charge : D.charges[0] });
            _draft = null;
            res = { success: true, text: `Your arms are ${d.label}.` };
        } else if (op === 'service') res = s ? Armourer.service(player, world, s, a, b) : { success: false, reason: 'You are not in a town.' };
        else if (op === 'self') res = Armourer.service(player, world, s, a, b, { self: true });
        else if (op === 'hone') res = Armourer.hone(player);
        else if (op === 'surcoat') res = s ? Armourer.paintSurcoat(player, world, s) : { success: false, reason: 'You are not in a town.' };
        else if (op === 'buy') res = s ? Armourer.buyStock(player, world, s, a) : { success: false, reason: 'You are not in a town.' };
        else if (op === 'order') res = s ? Armourer.order(player, world, s, a) : { success: false, reason: 'You are not in a town.' };
        else if (op === 'retinue') res = s ? Armourer.fitRetinue(player, world, s) : { success: false, reason: 'You are not in a town.' };
        else if (op === 'collect') {
            const got = s ? Armourer.collect(player, world, s) : [];
            res = got.length ? { success: true, text: `You collect ${got.map(g => Arms.nameOf(g.order.item)).join(', ')}.${got.some(g => g.rebate) ? ' A late one is rebated.' : ''}` } : { success: false, reason: 'Nothing is ready here.' };
        }
        if (game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showArmourer(game, res ? { ok: !!res.success, text: res.success ? (res.text || 'Done.') : (res.reason || 'Not possible.') } : null);
    },
});
