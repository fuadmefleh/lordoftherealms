// ActionMenu — Lots & Town Houses: every building lot and house in town the
// player holds (systems/lots.js holdingsView): its town, its state (an empty
// lot, building, built; a house rented or owned), the tenant, the rent, the
// day it was last paid and any arrears — and what can be done with each:
// raise a house to let on an empty lot (or a tenement or row houses to let by
// the room, in a town: systems/lots.js buildTenementOnLot), or have it blessed as a burial
// ground: systems/graveyards.js), let a house / take it off the
// letting, put a tenant out, give up a rented house, sell a lot or a house.
// Opened from the world action menu in town ('town_lots') and from a lot or
// house of the player's on the town map (ui/innerMapLots.js). Buttons route
// through data-am-act → townLotsAct.
import { ActionMenu } from './_ref.js';
import { Lots } from '../../systems/lots.js';
import { LotBook } from '../../world/lotBook.js';
import { Graveyards } from '../../systems/graveyards.js';
import { esc, lede, chips, card, rowList, price } from './uiKit.js';
// (a hard landlord: the stocks, winter evictions, your cellars — ui/actionMenu/peopleCrimes.js)
import { landlordRows, evictNote, captivesHtml } from './peopleCrimes.js';
import { PeopleCrimes } from '../../systems/peopleCrimes.js';
import { Utils } from '../../core/utils.js';

const NOTE = 'font-size: 11px; color: var(--text-secondary);';
const STATE = {
    empty: ['📜', 'Empty lot', '#ccc'],
    building: ['🏗️', 'Building', '#f5c542'],
    built: ['🏠', 'Built', '#9fd89f'],
    rented: ['🔑', 'You rent it', '#8fc7ff'],
    owned: ['🏠', 'Yours outright', '#9fd89f'],
};

function daysAgo(world, d) {
    if (d == null) return 'not yet';
    const n = Math.max(0, Math.round(Number(world && world.day) - d));
    return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

function row(game, v) {
    const { world, player } = game;
    const [icon, label, color] = STATE[v.state] || STATE.empty;
    const here = player.q === v.q && player.r === v.r;
    const act = (op) => ({ act: 'townLotsAct', args: [op, v.q, v.r, v.ref] });

    const facts = [];
    if (v.what) facts.push(`On it: ${esc(v.what)}`);
    if (v.rooms) {
        facts.push(`<b>${v.lodgers || 0}</b> of ${v.rooms} ${v.unit === 'bed' ? 'beds taken' : 'rooms let'}, asking up to ${Utils.formatGold(v.roomRent)}g a day each`);
    } else if (v.flats) {
        facts.push(`<b>${v.flatsLet || 0}</b> of ${v.flats} flats let, asking up to ${Utils.formatGold(v.flatRent)}g a day each`);
    } else if (v.state === 'rented') {
        facts.push(`Rent ${Utils.formatGold(v.rent)}g a day, paid by you`);
        facts.push(`Last paid ${daysAgo(world, v.paidDay)}`);
    } else if (v.tenant) {
        facts.push(`Tenant: <b>${esc(v.tenant)}</b>`);
        facts.push(`Rent ${Utils.formatGold(v.rent)}g a day`);
        facts.push(`Last paid ${daysAgo(world, v.paidDay)}`);
        if (v.owed > 0) facts.push(`<span style="color:#e08080;">Owes ${Utils.formatGold(v.owed)}g (${v.missed} day${v.missed === 1 ? '' : 's'} behind)</span>`);
    } else if (v.rent != null) {
        facts.push(v.letting ? (v.ready ? `To let at ${Utils.formatGold(v.rent)}g a day — no tenant yet` : `To let at ${Utils.formatGold(v.rent)}g a day once it stands`) : `Not let (${Utils.formatGold(v.rent)}g a day if it were)`);
    }
    // (a building to let of the kinds: its rent level and repair — systems/lots.js)
    if (v.letKind) {
        const lv = Lots.rentLevels()[v.rentLevel] || {};
        facts.push(`Rents: <b>${esc(lv.name || 'Fair')}</b>`);
        const cc = v.cond >= 75 ? '#9fd89f' : v.cond >= 50 ? '#e8c060' : '#e08080';
        facts.push(`<span style="color:${cc};">Repair ${v.cond}%</span>${v.upkeep ? ` (kept up, ${Utils.formatGold(v.upkeepCost)}g a month)` : ' (not kept up)'}`);
        if (v.occupantRent) facts.push(`Rents in ${Utils.formatGold(v.occupantRent)}g a day`);
        if (v.occupantOwed > 0) facts.push(`<span style="color:#e08080;">Arrears ${Utils.formatGold(v.occupantOwed)}g</span>`);
        if (v.state === 'building' && v.builders && v.builders.length) facts.push(`Building: ${esc(v.builders.join(', '))}`);
    }
    const gold = player.gold || 0;
    const rows = [];
    if (v.canBuildHouse) {
        rows.push({ icon: '🏗️', name: 'Build a House to Let', desc: `Stands in ${LotBook.houseDays(worldTypeOf(world, v) || 'village')} days, then let for a daily rent. Shops and workshops are built on the town map.`, side: price(v.houseCost, gold >= v.houseCost), ...act('build') });
        // (row houses, a tenement, a lodging house, an apartment block, a townhouse: built of the market's
        // timber and stone by the town's builders, let to its people — systems/lots.js, world/townHousing.js)
        for (const t of v.tenements || []) {
            const by = t.letBy === 'flat' ? 'by the Flat' : t.letBy === 'bed' ? 'by the Bed' : t.letBy === 'house' ? '' : 'by the Room';
            rows.push({ icon: t.icon || '🏘️', name: `Build ${t.name}${/to let/i.test(t.name) ? '' : ' to Let'}${by ? ` ${by}` : ''}`, desc: esc(t.desc || ''), side: price(t.cost, gold >= t.cost), ...act(`tenement:${t.id}`) });
        }
        const fee = Graveyards.consecrateFee(world.getTile(v.q, v.r) && world.getTile(v.q, v.r).settlement);
        rows.push({ icon: '⛪', name: 'Make it a Burial Ground', desc: 'The priest blesses it; the townsfolk lease its plots from you', side: price(fee, gold >= fee), ...act('consecrate') });
    }
    if (v.rooms && v.lodgers) rows.push({ icon: '🚪', name: 'Put the Lodgers Out', desc: 'Every room empty again (and to let, if you let it)', tone: 'bad', ...act('lodgersOut') });
    if (v.flats && v.flatsLet) rows.push({ icon: '🚪', name: 'Put Every Household Out', desc: 'Every flat empty again; their arrears are lost', tone: 'bad', ...act('lodgersOut') });
    if (v.letKind) {
        // (the asking ceiling: a household's rent is set on its means, never above it)
        for (const [id, lv] of Object.entries(Lots.rentLevels())) {
            if (id === v.rentLevel) continue;
            rows.push({ icon: id === 'high' ? '📈' : id === 'low' ? '📉' : '⚖️', name: `${lv.name} Rents`, desc: id === 'high' ? 'Ask more: fewer take it, more leave' : id === 'low' ? 'Ask less: it fills faster and they stay' : 'The going rent of the town', ...act(`level:${id}`) });
        }
        rows.push(v.upkeep
            ? { icon: '🔧', name: 'Stop the Upkeep', desc: 'No more paying the town’s craftsmen: it falls into disrepair', tone: 'bad', ...act('upkeep:off') }
            : { icon: '🔧', name: 'Keep it Up', desc: `The town's carpenters and masons keep it in repair, about ${Utils.formatGold(v.upkeepCost)}g a month`, ...act('upkeep:on') });
        if (v.repairCost > 0 && v.cond < 95) rows.push({ icon: '🧱', name: 'Repair it Now', desc: 'The town’s craftsmen make good its disrepair', side: price(v.repairCost, gold >= v.repairCost), ...act('repair') });
    }
    // (each lodger or household: their rent, what they owe; put out one alone)
    for (const o of (v.occupants || []).slice(0, 24)) {
        const owes = o.owed > 0 ? ` · <span style="color:#e08080;">owes ${Utils.formatGold(o.owed)}g${o.missed ? ` (${o.missed} day${o.missed === 1 ? '' : 's'} behind)` : ''}</span>` : '';
        rows.push({ icon: o.size > 1 ? '👪' : '🧍', name: esc(o.name), desc: `${Utils.formatGold(o.rent)}g a day${o.size > 1 ? ` · ${o.size} in the household` : ''}${owes}`, side: 'Put out', tone: 'bad', ...act(`putout:${o.who}`) });
    }
    if (v.canLet) rows.push({ icon: '🔑', name: 'Let it', desc: 'Offer it to the townsfolk: a tenant pays you rent each day', ...act('let') });
    if (v.canStopLetting) rows.push({ icon: '🔒', name: 'Stop letting', desc: 'Take it off the letting', ...act('unlet') });
    if (v.canEvict) rows.push({ icon: '🚪', name: 'Put the Tenant Out', desc: (v.owed > 0 ? `Their ${Utils.formatGold(v.owed)}g of arrears is lost` : 'The house goes back to let') + evictNote(game), tone: 'bad', ...act('evict') });
    for (const r of landlordRows(game, v)) rows.push(r);
    if (v.canLeave) rows.push({ icon: '🚪', name: 'Give up the House', desc: 'Hand back the key: no more rent', tone: 'bad', ...act('leave') });
    if (v.canSell) {
        // (a real buyer out of their own purse: systems/lots.js saleQuote — the price falls when no one can pay it all)
        const desc = v.saleOk === false ? esc(v.saleNote || 'No one can pay for it now.')
            : v.saleNote ? esc(v.saleNote) : v.buyer ? `${esc(v.buyer.charAt(0).toUpperCase() + v.buyer.slice(1))} will buy it` : 'A townsperson buys it';
        rows.push({ icon: '💰', name: 'Sell', desc, side: v.saleOk === false ? '' : price(v.value), tone: 'good', off: v.saleOk === false, why: v.saleOk === false ? esc(v.saleNote || '') : '', ...act('sell') });
    }

    const state = `<span style="color:${color};">${label}${v.state === 'building' && v.daysLeft ? ` — ${v.daysLeft} day${v.daysLeft === 1 ? '' : 's'} left` : ''}</span>`;
    const body = `<div style="${NOTE}">${esc(v.town)}${here ? ' (here)' : ''}${facts.length ? ` · ${facts.join(' · ')}` : ''}</div>${rowList(rows)}`;
    return card(body, { icon, title: esc(v.name || 'House'), side: state });
}

function worldTypeOf(world, v) {
    const t = world && typeof world.getTile === 'function' ? world.getTile(v.q, v.r) : null;
    return t && t.settlement ? t.settlement.type : null;
}

/**
 * Standing in a town: every kind of building to let (a cottage, row houses, a tenement, a
 * lodging house, apartments, a townhouse), on a bare lot of yours or a free lot bought with it
 * (systems/lots.js buildToLet); the kinds the town's size or age bars greyed with why.
 */
function buildHereHtml(game) {
    const { world, player } = game;
    const t = world && typeof world.getTile === 'function' ? world.getTile(player.q, player.r) : null;
    const s = t && t.settlement;
    if (!s) return '';
    const lot = Lots.lotForProperty(player, s);
    const lotPrice = lot.ok && !LotBook.lot(s, lot.lotId) ? (lot.price || 0) : 0;
    const rows = Lots.tenementKinds(s, player, { all: true }).sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0)).map(k => {
        const total = k.cost + lotPrice;
        const why = k.blocked || (!lot.ok ? lot.reason : player.gold < total ? `You need ${Utils.formatGold(total)}g` : '');
        return {
            icon: k.icon, name: esc(k.name),
            desc: `${esc(k.desc)}${lotPrice && !k.blocked ? ` · with a lot bought for it (${Utils.formatGold(lotPrice)}g)` : ''}`,
            ...(why ? { off: true, why: esc(why) } : { act: 'townLotsAct', args: [`letbuild:${k.id}`, t.q, t.r, lot.lotId] }),
            side: price(total, player.gold >= total),
        };
    });
    if (!rows.length) return '';
    const where = lot.ok ? (lotPrice ? `the cheapest free lot (${lot.w}×${lot.h}) is bought for it` : 'it goes up on a bare lot of yours') : esc(lot.reason);
    return `${lede(`Build in ${esc(s.name)} to let: ${where}. The town's own builders raise it with materials off its market (your store-room's here first), and the tenants pay rent from their own purses.`)}${rowList(rows, `🏗️ Build to let in ${esc(s.name)}`)}`;
}

Object.assign(ActionMenu, {
    /** Every lot and town house of the player's, with what can be done with each. */
    showTownLots(game, message = null) {
        const { world, player } = game;
        const list = Lots.holdingsView(world, player);
        let html = '<div style="font-size:12px;">';
        if (message) html += card(esc(message.text), { tone: message.ok ? 'good' : 'bad' });
        if (!list.length) {
            html += lede('You hold no building lots or houses in town yet. Build one to let below, or walk a town’s streets: the staked-out lots are for sale, and a house or two stands empty to rent or buy.');
        } else {
            const income = list.filter(v => v.tenant).reduce((a, v) => a + (v.rent || 0), 0) + list.reduce((a, v) => a + (v.occupantRent || 0), 0);
            const outgo = list.filter(v => v.state === 'rented').reduce((a, v) => a + (v.rent || 0), 0);
            const owed = list.reduce((a, v) => a + (v.owed || 0) + (v.occupantOwed || 0), 0);
            const b = player.lotRentBook;
            html += chips([
                ['🏘️', 'Holdings', list.length],
                income ? ['🔑', 'Rents in', `+${Utils.formatGold(income)}g/day`, 'gold'] : null,
                outgo ? ['🏠', 'Rent you pay', `−${Utils.formatGold(outgo)}g/day`] : null,
                owed ? ['⚠️', 'Arrears', `${Utils.formatGold(owed)}g`] : null,
                b && (b.collected || b.paid) ? ['📅', 'This month', `${Utils.formatGold(b.collected || 0)}g in, ${Utils.formatGold(b.paid || 0)}g out`] : null,
            ]);
            const here = list.filter(v => v.q === player.q && v.r === player.r);
            const away = list.filter(v => !(v.q === player.q && v.r === player.r));
            for (const v of here.concat(away)) html += row(game, v);
        }
        html += buildHereHtml(game);
        html += captivesHtml(game);
        html += '</div>';
        game.ui.showCustomPanel('🏘️ Lots & Town Houses', html);
    },

    /** Every button on the panel: op, then the holding's town (q, r) and its lot id / house key. */
    townLotsAct(game, op, q, r, ref) {
        const { world, player } = game;
        const s = world.getTile(q, r) && world.getTile(q, r).settlement;
        let res;
        switch (op) {
            case 'build': res = Lots.buildHouseOnLot(player, world, s, ref); break;
            case 'repair': res = Lots.repairLet(player, world, q, r, ref); break;
            case 'lodgersOut': res = Lots.clearLodgers(player, world, q, r, ref); break;
            case 'consecrate': res = Graveyards.consecrate(player, world, s, ref); break;
            case 'let': res = Lots.letHouse(player, world, q, r, ref); break;
            case 'unlet': res = Lots.stopLetting(player, world, q, r, ref); break;
            case 'evict': {
                // (in winter the household goes into the snow: systems/peopleCrimes.js)
                const e = PeopleCrimes.evictInWinter(player, world, q, r, ref);
                res = { success: e.ok, text: e.text, reason: e.text };
                break;
            }
            case 'leave': res = Lots.leaveHouse(player, world, s, ref); break;
            case 'sell': {
                const h = (player.lotHoldings || []).find(x => x.q === q && x.r === r && (x.kind === 'lot' ? x.id : x.key) === ref);
                res = h && h.kind === 'lot' ? Lots.sellLot(player, world, q, r, ref) : Lots.sellHouse(player, world, q, r, ref);
                break;
            }
            default: {
                // (tenement:<kind> build to let, level:<low|fair|high>, upkeep:<on|off>, putout:<who>)
                const [k, arg] = String(op).split(':');
                if (k === 'tenement') res = Lots.buildTenementOnLot(player, world, s, ref, arg);
                else if (k === 'letbuild') res = Lots.buildToLet(player, world, s, arg, { lotId: ref || undefined });
                else if (k === 'level') res = Lots.setRentLevel(player, world, q, r, ref, arg);
                else if (k === 'upkeep') res = Lots.setUpkeep(player, world, q, r, ref, arg === 'on');
                else if (k === 'putout') res = Lots.putOutOne(player, world, q, r, ref, arg);
                else return;
            }
        }
        if (res.success && game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showTownLots(game, { ok: !!res.success, text: res.success ? res.text : res.reason });
    },
});
