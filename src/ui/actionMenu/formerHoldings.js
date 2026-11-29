// ActionMenu — what an ended House left in a town, and the House's last will.
//
//   showFormerHoldings  "Once your House's": the buildings, lots and houses about
//                       this town that passed from an ended House to new holders
//                       (player/heldProperties.js), standing and working for them —
//                       who holds each, what it takes, and buying it back at its
//                       price; and the town's bequests (systems/bequests.js): the
//                       coin left to it, what it is building, what it has built
//   showLastWill        where an heirless estate goes (player/estateSettlement.js
//                       will/setWill): the crown by default, or shares by percent
//                       to the crown of the realm here, this town, the church of the
//                       realm, a guild of the town, a companion or courtier
//
// Opened from the world action menu in town ('former_holdings') and from the
// House panel (the will). Buttons route through data-am-act.
import { ActionMenu } from './_ref.js';
import { HeldProperties } from '../../player/heldProperties.js';
import { EstateSettlement } from '../../player/estateSettlement.js';
import { Bequests } from '../../systems/bequests.js';
import { Relationships } from '../../systems/relationships.js';
import { Court } from '../../systems/court.js';
import { Names } from '../../core/names.js';
import { Utils } from '../../core/utils.js';
import { esc, lede, card, rowList, price, sectionHead, chips } from './uiKit.js';

const NOTE = 'font-size: 11px; color: var(--text-secondary);';

function _town(game) {
    const t = game.world.getTile(game.player.q, game.player.r);
    return (t && t.settlement) || null;
}

function _ago(world, d) {
    if (d == null) return '';
    const n = Math.max(0, Math.round(Number(world.day) - d));
    return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

Object.assign(ActionMenu, {
    /** The buildings an ended House left about this town, and the town's bequests. */
    showFormerHoldings(game, message = null) {
        const { world, player } = game;
        const s = _town(game);
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'good' : 'bad' });
        if (!s) {
            html += lede('There is no town here.');
            html += '</div>';
            game.ui.showCustomPanel('🏚️ Once Your House\'s', html);
            return;
        }
        const list = HeldProperties.near(world, s);
        if (list.length) {
            html += lede(`What an ended House left about ${esc(s.name)} still stands, worked by its new holders. A holder who loses money on one sells it on, or lets it go to ruin. Any of it may be bought back from its holder at the price it last changed hands at, less its wear.`);
            const gold = player.gold || 0;
            for (const v of list) {
                const facts = [];
                facts.push(`Held by <b>${esc(v.holder)}</b>`);
                if (v.from) facts.push(`once ${esc(v.from)}'s`);
                if (v.since != null) facts.push(`since ${_ago(world, v.since)}`);
                if (v.kind === 'property') {
                    if (v.lastOutput > 0 && v.lastGood) facts.push(`made ${v.lastOutput} ${esc(String(v.lastGood).replace(/_/g, ' '))} yesterday`);
                    if (v.takings > 0) facts.push(`${Utils.formatGold(v.takings)}g taken for its holder`);
                    if (Number.isFinite(v.lastNet)) facts.push(v.lastNet >= 0 ? `cleared ${Utils.formatGold(Math.round(v.lastNet))}g last month` : `lost ${Utils.formatGold(Math.round(-v.lastNet))}g last month`);
                    if (v.repair < 0.995) facts.push(`<span style="color:#e0a86a;">${v.repair < 0.5 ? 'falling to ruin' : 'in disrepair'} (${Math.round(v.repair * 100)}% kept)</span>`);
                } else if (v.tenant) facts.push(`tenant: ${esc(v.tenant)}`);
                const where = v.town && !(v.q === s.q && v.r === s.r) ? ` · near ${esc(v.town)}` : v.town ? ` · ${esc(v.town)}` : '';
                const why = v.why ? `<div style="${NOTE} opacity:0.8;">Output: ${esc(v.why)}</div>` : '';
                const body = `<div style="${NOTE}">${facts.join(' · ')}${where}</div>${why}` + rowList([{
                    icon: '💰', name: 'Buy it back', desc: `${esc(v.holder)} sells it at its price${v.repair != null && v.repair < 0.995 ? ', less its wear' : ''}`,
                    side: price(v.price, gold >= v.price), tone: 'gold',
                    act: 'formerHoldingsAct', args: ['buy', v.kind, v.q, v.r, v.ref],
                }]);
                html += card(body, { icon: v.icon || (v.kind === 'property' ? '🏠' : '🏘️'), title: esc(v.name) });
            }
        } else {
            html += lede(`No building of an ended House stands about ${esc(s.name)}.`);
        }
        // The town's bequests: the coin left to it, and what it builds with it
        const b = Bequests.view(s);
        if (b && (b.gifts.length || b.done.length)) {
            html += sectionHead(`🏛️ The Bequests of ${esc(s.name)}`);
            html += chips([
                ['💰', 'Held in trust', `${Utils.formatGold(b.fund)}g`, 'gold'],
                b.endow ? ['📜', 'Endowment', `${Utils.formatGold(b.endow)}g`] : null,
                b.book.relief ? ['🥣', 'To the poor', `${Utils.formatGold(Math.round(b.book.relief))}g`] : null,
                b.book.wages ? ['🔨', 'Wages paid', `${Utils.formatGold(Math.round(b.book.wages))}g`] : null,
            ]);
            for (const g of b.gifts.slice().reverse()) {
                html += `<div style="${NOTE} margin:2px 0;">${esc(g.house ? `The bequest of ${g.house}` : 'A bequest')}${g.from && g.from !== g.house ? ` (${esc(g.from)})` : ''}: ${Utils.formatGold(g.amount)}g, ${_ago(world, g.day)}.</div>`;
            }
            html += rowList(b.building.map(p => ({ icon: p.icon || '🏗️', name: esc(String(p.label).replace(/^./, c => c.toUpperCase())), desc: p.status === 'waiting' ? 'to come' : `${p.pct}% done`, side: `${Utils.formatGold(p.spent)} / ${Utils.formatGold(p.budget)}g` })), 'Under way');
            html += rowList(b.done.slice().reverse().map(d => ({ icon: d.icon || '✔️', name: esc(String(d.label).replace(/^./, c => c.toUpperCase())), desc: `${esc(d.by)}, ${_ago(world, d.day)}` })), 'Done');
        }
        html += rowList([{ icon: '📜', name: 'Your Last Will', desc: `Where your estate goes if your line ends: ${esc(EstateSettlement.willLine(player))}`, act: 'showLastWill', side: 'Open ›' }]);
        html += '</div>';
        game.ui.showCustomPanel('🏚️ Once Your House\'s', html);
    },

    formerHoldingsAct(game, op, kind, q, r, ref) {
        const { world, player } = game;
        if (op !== 'buy') return;
        const res = kind === 'property' ? HeldProperties.buyBack(world, player, q, r, ref) : HeldProperties.buyBackLot(world, player, q, r, kind, ref);
        if (res.success && game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showFormerHoldings(game, { ok: !!res.success, text: res.success ? res.text : res.reason });
    },

    /** The heirs your will may name from here, as share records. */
    _willCandidates(game) {
        const { world, player } = game;
        const s = _town(game);
        const out = [];
        const k = s && s.kingdom != null ? world.getKingdom(s.kingdom) : null;
        if (k && k.isAlive !== false) out.push({ kind: 'crown', kid: k.id, name: `the crown of ${Names.realm(k.name)}`, icon: '👑' });
        if (s) out.push({ kind: 'town', q: s.q, r: s.r, name: `the town of ${s.name}`, icon: '🏛️' });
        if (k) out.push({ kind: 'church', kid: k.id, name: `the Church in ${Names.realm(k.name)}`, icon: '⛪' });
        for (const g of Object.values((s && s.guilds) || {})) if (g) out.push({ kind: 'guild', q: s.q, r: s.r, gid: g.id, name: g.name || 'the guild', icon: '⚒️' });
        const ids = new Set([...(Array.isArray(player.travelParty) ? player.travelParty : []), ...((Court.members(player) || []).map(n => n && n.id))]);
        for (const id of ids) {
            const n = Relationships.getNPC(id);
            if (!n || n.isAlive === false) continue;
            out.push({ kind: 'person', npcId: n.id, name: `${n.firstName || n.name || 'a friend'}${n.lastName ? ` ${n.lastName}` : ''}`, icon: '🧑' });
        }
        return out;
    },

    /** Where an heirless estate goes: the shares of the will, and the heirs it may name from here. */
    showLastWill(game, message = null) {
        const { player } = game;
        const raw = player.lastWill && Array.isArray(player.lastWill.shares) ? player.lastWill.shares : [];
        const will = EstateSettlement.will(player);
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'good' : 'bad' });
        html += lede('If your line ends with no heir of the blood, the banks and your creditors are paid first; what is left goes as your will says. With no will, it all goes to the crown. Coin left to a town is held in trust and spent on its poor, its works and its hall; your buildings go to the first heir named (or the crown, if the estate cannot pay its debts).');
        if (raw.length) {
            html += rowList(will.map((x) => {
                const i = raw.findIndex(r => r.kind === x.kind && r.name === x.name);
                return {
                    icon: { crown: '👑', town: '🏛️', church: '⛪', guild: '⚒️', person: '🧑' }[x.kind] || '📜',
                    name: esc(x.name || x.kind), side: `${Math.round(x.pct)}%`, tone: 'gold',
                    note: `<button type="button" data-am-act="lastWillAct" data-am-args='${esc(JSON.stringify(['more', i]))}' style="cursor:pointer;color:#ffcf6a;background:none;border:none;padding:0 2px;font:inherit;">＋ more</button> · <button type="button" data-am-act="lastWillAct" data-am-args='${esc(JSON.stringify(['less', i]))}' style="cursor:pointer;color:#cbbf9f;background:none;border:none;padding:0 2px;font:inherit;">− less</button> · <button type="button" data-am-act="lastWillAct" data-am-args='${esc(JSON.stringify(['drop', i]))}' style="cursor:pointer;color:#e0846a;background:none;border:none;padding:0 2px;font:inherit;">✕ strike out</button>`,
                };
            }), '📜 Your Will');
            html += rowList([{ icon: '↺', name: 'Tear it up', desc: 'All to the crown again', act: 'lastWillAct', args: ['reset', -1], tone: 'bad' }]);
        } else {
            html += card('<div>No will made: all of it goes to the crown of your realm (a share spent in your town as a royal grant).</div>', { icon: '📜', title: 'Your Will' });
        }
        const cands = ActionMenu._willCandidates(game);
        html += rowList(cands.map((c, i) => ({ icon: c.icon, name: `Name ${esc(c.name)}`, desc: raw.length ? 'A quarter of the estate, from the others in proportion (a quarter more if named)' : 'Your sole heir (name others after to share it)', act: 'lastWillAct', args: ['add', i], side: '＋' })), 'Heirs you may name from here');
        html += '</div>';
        game.ui.showCustomPanel('📜 The Last Will', html);
    },

    /**
     * The will's shares kept in whole percents adding to 100: share `i` moved by
     * `delta` (to 0..100), the others giving or taking the difference in
     * proportion to what they hold (largest remainders first). → the shares
     */
    _rebalanceWill(shares, i, delta) {
        const list = shares.map(x => ({ ...x, pct: Math.max(0, Math.round(Number(x.pct) || 0)) }));
        if (!list[i]) return list;
        // (first, the shares as they read now: in whole percents to 100)
        const sum0 = list.reduce((a, x) => a + x.pct, 0);
        if (sum0 > 0 && sum0 !== 100) {
            const raw = list.map(x => x.pct * 100 / sum0);
            list.forEach((x, j) => { x.pct = Math.floor(raw[j]); });
            let left = 100 - list.reduce((a, x) => a + x.pct, 0);
            raw.map((v, j) => [v - Math.floor(v), j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, j]) => { if (left > 0) { list[j].pct++; left--; } });
        } else if (sum0 === 0) list[i].pct = 100 - delta;
        const others = list.map((x, j) => j).filter(j => j !== i);
        if (!others.length) { list[i].pct = 100; return list; }
        const target = Math.max(0, Math.min(100, list[i].pct + delta));
        let give = target - list[i].pct; // (taken from the others when > 0, given to them when < 0)
        list[i].pct = target;
        const pool = others.reduce((a, j) => a + list[j].pct, 0);
        const want = others.map(j => (give > 0 ? (pool > 0 ? list[j].pct / pool : 1 / others.length) : 1 / others.length) * give);
        others.forEach((j, n) => { list[j].pct -= Math.trunc(want[n]); });
        let rest = 100 - list.reduce((a, x) => a + x.pct, 0);
        // (the last coins of the percent to whoever holds most, or from them)
        const order = others.slice().sort((a, b) => list[b].pct - list[a].pct || a - b);
        for (let guard = 0; rest !== 0 && guard < 400; guard++) {
            const j = order[guard % order.length];
            if (rest > 0) { list[j].pct++; rest--; } else if (list[j].pct > 0) { list[j].pct--; rest++; }
        }
        return list;
    },

    lastWillAct(game, op, i) {
        const { world, player } = game;
        let shares = player.lastWill && Array.isArray(player.lastWill.shares) ? player.lastWill.shares.map(x => ({ ...x })) : [];
        let text = '';
        if (op === 'reset') { EstateSettlement.setWill(player, world, []); text = 'Your will is torn up: all goes to the crown.'; }
        else if (op === 'add') {
            const c = ActionMenu._willCandidates(game)[i];
            if (!c) return;
            const { icon, ...rec } = c;
            let at = shares.findIndex(x => x.kind === rec.kind && x.name === rec.name);
            // (the first heir named takes it all; each named after takes a quarter from the rest)
            if (at < 0) { shares.push({ ...rec, pct: 0 }); at = shares.length - 1; }
            shares = shares.length === 1 ? [{ ...shares[0], pct: 100 }] : ActionMenu._rebalanceWill(shares, at, 25);
            EstateSettlement.setWill(player, world, shares.filter(x => x.pct > 0));
            text = `${c.name.replace(/^./, ch => ch.toUpperCase())} is named in your will.`;
        } else if (shares[i]) {
            if (op === 'more') shares = ActionMenu._rebalanceWill(shares, i, 10);
            if (op === 'less') shares = ActionMenu._rebalanceWill(shares, i, -10);
            if (op === 'drop') shares = ActionMenu._rebalanceWill(shares, i, -100);
            // (a share brought to nothing is struck out; the rest still add to 100)
            EstateSettlement.setWill(player, world, shares.filter(x => x.pct > 0));
            text = 'Your will is changed.';
        }
        ActionMenu.showLastWill(game, { ok: true, text: `${text} It reads: ${EstateSettlement.willLine(player)}.` });
    },
});
