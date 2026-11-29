// ActionMenu — Book Passage: a seat on a barge to another river town, a berth
// on a merchant ship to another port (systems/passage.js). Offered from the
// River & Water panel (river) and the Harbour panel (sea).
//   showPassage(game, kind)                 the departures from here
//   showPassageBook(game, id)               one departure: deck or cabin, food, the fare
//   passageAct(game, op, ...)               every button's action
//   onPassageDay(game, day)                 endDay's report while aboard (imported by ui/game/endDay.js)
// Aboard, a day passes by itself after a quiet day (as ui/actionMenu/voyage.js
// sails on): the panel shows the boat's way, the log and the days to go; a
// notable day (a storm, the ice, outlaws or rovers) waits for "Travel on".
import { ActionMenu } from './_ref.js';
import { Passage } from '../../systems/passage.js';
import { esc, lede, chips, purse, rowList, price, card } from './uiKit.js';

const AUTO_MS = 900;
const _pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const _hh = (h) => `${String(Math.floor(h)).padStart(2, '0')}:00`;

function _when(world, d) {
    const n = d - (world.day || 0);
    if (n <= 0) return 'today';
    if (n === 1) return 'tomorrow';
    return `in ${n} days`;
}

function _clearTimer(game) {
    if (game._passageTimer) {
        clearTimeout(game._passageTimer);
        game._passageTimer = null;
    }
}

/** End the day aboard (the passage goes on in the daily tick: systems/passage.js processDay). */
function _travelOn(game) {
    _clearTimer(game);
    if (!Passage.current(game.player)) { game.ui.hideCustomPanel(); return; }
    if (game.isProcessingTurn || game._timeSkip) return;
    game._endDayConfirmed = true;
    game.endDay();
}

function _logLines(entries) {
    if (!entries || !entries.length) return '';
    return entries.map(e => `<div style="font-size:11px;padding:2px 0;">${e.icon || '•'} ${esc(e.text)}</div>`).join('');
}

function _landed(game) {
    const { player, world } = game;
    if (typeof player.revealArea === 'function') player.revealArea(world, 4);
    if (typeof player.updateVisibility === 'function') player.updateVisibility(world, 4);
    if (typeof game.recenterCamera === 'function') game.recenterCamera();
    else if (ActionMenu._centerCameraOnPlayer) ActionMenu._centerCameraOnPlayer(game);
    if (game.renderer && typeof player.getReachableHexes === 'function') game.renderer.reachableHexes = player.getReachableHexes(world);
    if (typeof game.onPlayerArrived === 'function') game.onPlayerArrived();
    if (game.ui.updateStats) game.ui.updateStats(player, world);
}

/** The passage panel aboard: the way made, the log, travel on. */
function showAboard(game, day = null) {
    const v = Passage.view(game.world, game.player);
    if (!v) return;
    const P = v.P;
    const sea = P.kind === 'sea';
    let html = '<div style="font-size:12px;">';
    html += lede(`Aboard <b>${esc(P.vessel)}</b> (${esc(P.master.name)}, master) from <b>${esc(P.from.name)}</b> to <b>${esc(P.to.name)}</b>: day ${P.day} ${sea ? 'at sea' : 'on the river'}, about ${_pl(v.daysLeft, 'day')} to go.`);
    html += chips([
        ['📅', 'Day', `${P.day}`],
        ['🧭', 'Way made', `${Math.round(v.progress * 100)}%`],
        ['⏳', 'To go', _pl(v.daysLeft, 'day')],
        sea ? ['🛏️', 'Berth', P.cls === 'cabin' ? 'cabin' : 'deck'] : null,
        P.board ? ['🍞', 'Rations', `${Object.values(P.stores || {}).reduce((s, n) => s + n, 0)} left`] : ['🍞', 'Food', 'your own'],
    ]);
    const bar = `<div style="height:6px;border-radius:3px;background:rgba(255,255,255,0.08);overflow:hidden;margin:4px 0 8px;"><div style="height:100%;width:${Math.round(v.progress * 100)}%;background:#c9a85a;"></div></div>`;
    html += bar;
    const today = day && day.log && day.log.length ? day.log : v.log.slice(-3);
    html += card(_logLines(today) || `<div style="font-size:11px;">${sea ? 'Fair winds.' : 'Slow water.'}</div>`, { icon: '📜', title: 'Today' });
    const auto = day && !day.notable && !game._timeSkip;
    html += rowList([
        { icon: sea ? '⛵' : '🛶', name: auto ? 'Travelling on…' : 'Travel on', desc: sea ? 'Another day at sea' : 'Another day on the river', tone: 'gold', attrs: 'onclick="window._passageOn()"' },
        { icon: '↩️', name: 'Close', desc: 'The boat goes on with you aboard: end the day to travel on', attrs: 'onclick="window._passageClose()"' },
    ]);
    html += '</div>';
    game.ui.showCustomPanel(sea ? '⛵ Passage by Sea' : '🛶 Passage by River', html);
    window._passageOn = () => _travelOn(game);
    window._passageClose = () => { _clearTimer(game); game.ui.hideCustomPanel(); };
    if (auto) game._passageTimer = setTimeout(() => _travelOn(game), AUTO_MS);
}

function showLanded(game, day) {
    const last = game.player.passageLast;
    let html = '<div style="font-size:12px;">';
    html += lede(esc(day.text || (last ? `You come ashore at ${last.to}.` : 'You come ashore.')));
    if (last) html += chips([['📅', 'Days', `${last.days}`], ['💰', 'Paid', `${last.paid}g`]]);
    html += card(_logLines(last ? last.log : day.log), { icon: '📜', title: 'The passage' });
    html += rowList([{ icon: '⚓', name: 'Go ashore', tone: 'gold', attrs: 'onclick="window._passageClose()"' }]);
    html += '</div>';
    game.ui.showCustomPanel(day.ashore ? '🏞️ Set Ashore' : '⚓ Landed', html);
    window._passageClose = () => game.ui.hideCustomPanel();
}

/** endDay's report for a passenger (ui/game/endDay.js). */
export function onPassageDay(game, day) {
    if (!day) return;
    _clearTimer(game);
    if (day.arrived) {
        _landed(game);
        showLanded(game, day);
        return;
    }
    showAboard(game, day);
}

Object.assign(ActionMenu, {
    /** The departures from here: kind 'river' (boats to river towns) or 'sea' (ships to ports). */
    showPassage(game, kind = 'river') {
        const { player, world } = game;
        const P = Passage.current(player);
        if (P && P.status === 'aboard') { showAboard(game); return; }
        const sea = kind === 'sea';
        const dep = Passage.departures(world, player)[sea ? 'sea' : 'river'];
        let html = '<div>';
        html += lede(sea
            ? 'The merchantmen in the harbour take passengers: a berth on deck or a cabin aft, your packs carried up to a weight, food aboard or your own. The fare goes to the shipmaster\'s town.'
            : 'The barges and market boats going up and down the river take passengers: quick going down with the current, slow hauling up against it. The fare goes to the boatman\'s town.');
        html += chips([purse(player.gold)]);
        if (P) {
            html += card(`<div style="font-size:12px;">${esc(P.vessel)} (${esc(P.master.name)}, master) to <b>${esc(P.to.name)}</b> — leaves ${_when(world, P.departDay)}, about ${_pl(P.estDays, 'day')}. Be on the quay at ${esc(P.from.name)} when the day ends.</div>`, { icon: '🎫', title: 'Your passage', tone: 'gold' });
            const rows = [];
            if (P.departDay <= (world.day || 0)) rows.push({ icon: sea ? '⛵' : '🛶', name: 'Go aboard', desc: 'Sleep aboard tonight: she leaves at first light (ends the day)', act: 'passageAct', args: ['board'], side: '›' });
            rows.push({ icon: '✖️', name: 'Give up the passage', desc: 'The boatman keeps the fare', act: 'passageAct', args: ['cancel'], side: '' });
            html += rowList(rows);
        } else if (!dep.list.length) {
            html += card(`<div style="font-size:12px;">${esc(dep.reason || 'Nothing leaves from here.')}</div>`, { icon: sea ? '⚓' : '🛶', title: 'No departures' });
        } else {
            html += rowList(dep.list.map(d => ({
                icon: d.source === 'trader' ? '🚢' : d.source === 'barge' ? '⛴️' : sea ? '⛵' : '🛶',
                name: `To ${esc(d.to.name)} · ${_pl(d.days, 'day')}${sea ? '' : d.way === 'down' ? ' downstream' : ' upstream'}`,
                desc: `${esc(d.vessel)}, ${esc(d.master.name)} master${d.good ? ` · carrying ${esc(String(d.good).replace(/_/g, ' '))}` : ''} · leaves ${_when(world, d.departDay)} at ${_hh(d.hour)}`,
                act: 'showPassageBook', args: [d.id],
                side: price(d.fare.deck, player.gold >= d.fare.deck),
            })), sea ? 'Ships sailing' : 'Boats leaving');
        }
        html += '</div>';
        game.ui.showCustomPanel(sea ? '⛵ Book Passage by Sea' : '🛶 Book Passage by River', html);
    },

    /** One departure: the class, the food, what it all costs, and Book. */
    showPassageBook(game, id, cls = 'deck', board = false) {
        const { player, world } = game;
        const d = Passage.find(world, player, id);
        if (!d) {
            game.ui.showNotification('⛵ Passage', 'That boat is not leaving from here now.', 'error');
            return ActionMenu.showPassage(game, String(id).startsWith('sea') ? 'sea' : 'river');
        }
        const sea = d.kind === 'sea';
        const q = Passage.quote(world, player, d, { cls, board: !!board });
        let html = '<div>';
        html += lede(`<b>${esc(d.vessel)}</b>, ${esc(d.master.name)} master${d.hands.length ? ` (${esc(d.hands.join(', '))} crewing)` : ''}: ${esc(d.from.name)} to <b>${esc(d.to.name)}</b>, ${d.hexes} ${sea ? 'leagues of sea' : 'hexes of river'}, about ${_pl(d.days, 'day')}. Leaves ${_when(world, d.departDay)} at ${_hh(d.hour)}.`);
        html += chips([purse(player.gold), ['🎒', 'Your load', `${q.load} lb`], ['⚖️', 'Carried free', `${q.allowance} lb`]]);
        if (sea) {
            html += rowList(['deck', 'cabin'].map(c => ({
                icon: c === 'cabin' ? '🛏️' : '⛵', name: c === 'cabin' ? 'A cabin aft' : 'A berth on deck',
                desc: c === 'cabin' ? `a bunk out of the weather, ${Passage.config().sea.allowance.cabin} lb carried free` : `a blanket under the boat on the deck, ${Passage.config().sea.allowance.deck} lb carried free`,
                act: c === q.cls ? null : 'showPassageBook', args: [id, c, !!board],
                side: `${c === q.cls ? '✓ ' : ''}${price(d.fare[c], player.gold >= d.fare[c])}`, tone: c === q.cls ? 'gold' : '',
            })), 'Berth');
            html += rowList([
                { icon: '🍞', name: 'Food aboard in the fare', desc: 'a ration a day from the ship\'s stores, bought in this port\'s market', act: board ? null : 'showPassageBook', args: [id, q.cls, true], side: board ? '✓' : '', tone: board ? 'gold' : '' },
                { icon: '🎒', name: 'Bring your own', desc: 'eat from your packs', act: board ? 'showPassageBook' : null, args: [id, q.cls, false], side: board ? '' : '✓', tone: board ? '' : 'gold' },
            ], 'Food');
        }
        const lines = [
            { icon: '🎫', name: sea ? (q.cls === 'cabin' ? 'Cabin' : 'Deck berth') : 'Your seat', side: price(q.fare) },
            q.men ? { icon: '👥', name: `Your company (${q.passengers - 1})`, side: price(q.men) } : null,
            q.horse ? { icon: '🐴', name: 'Your horse\'s stall', side: price(q.horse) } : null,
            q.freight ? { icon: '📦', name: `Freight: ${q.excess} lb over the allowance`, side: price(q.freight) } : null,
            q.board ? { icon: '🍞', name: `Food aboard (${d.days} rations of ${esc(q.food.good)})`, side: price(q.board) } : null,
        ];
        html += rowList(lines, 'The fare');
        html += rowList([{
            icon: '✅', name: `Book it — ${q.total}g`, desc: `to ${esc(d.from.name)}'s purse; you sail when the day of departure ends`,
            act: q.ok ? 'passageAct' : null, args: ['book', id, q.cls, !!q.board], side: price(q.total, q.ok), off: !q.ok, why: q.reason ? esc(q.reason) : '', tone: 'gold',
        }, { icon: '↩️', name: 'Back to the departures', act: 'showPassage', args: [d.kind], side: '' }]);
        html += '</div>';
        game.ui.showCustomPanel(`🎫 Passage to ${esc(d.to.name)}`, html);
        return null;
    },

    passageAct(game, op, a = null, b = null, c = null) {
        const { player, world } = game;
        const P = Passage.current(player);
        const kind = (P && P.kind) || (String(a || '').startsWith('sea') ? 'sea' : 'river');
        switch (op) {
            case 'book': {
                const res = Passage.book(world, player, a, { cls: b || 'deck', board: !!c });
                if (!res.ok) {
                    game.ui.showNotification('🎫 Passage', esc(res.reason || 'Not possible.'), 'error');
                    return ActionMenu.showPassageBook(game, a, b || 'deck', !!c);
                }
                const p = res.passage;
                game.ui.showNotification('🎫 Passage Booked', esc(`${p.master.name} takes your ${res.quote.total}g: ${p.vessel} for ${p.to.name} leaves ${_when(world, p.departDay)}. Be on the quay when the day ends.`), 'success');
                if (game.ui.updateStats) game.ui.updateStats(player, world);
                break;
            }
            case 'cancel': {
                const res = Passage.cancel(world, player);
                game.ui.showNotification('🎫 Passage', esc(res.ok ? 'You give up your place. The boatman keeps the fare.' : res.reason), res.ok ? 'info' : 'error');
                break;
            }
            case 'board': {
                game.ui.hideCustomPanel();
                _travelOn(game);
                return null;
            }
            default: break;
        }
        return ActionMenu.showPassage(game, kind);
    },
});
