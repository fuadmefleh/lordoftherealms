// ActionMenu — a town's Trades & Workers (systems/townJobs.js): each trade,
// the named hands at it (rank, years, hurt, hungry, at your order) and how
// its output stands against a full complement. Shown in the People panel
// (actionMenu/labour.js). Pure string builder.
import { TownJobs } from '../../systems/townJobs.js';
import { rowList, sectionHead, more, price, esc } from './uiKit.js';
import { Utils } from '../../core/utils.js';

const RANK = { apprentice: 'apprentice', journeyman: 'journeyman', master: '' };

/** The Trades & Workers section for a settlement ('' for a town nobody has walked through yet). */
export function tradesHtml(game, settlement) {
    const world = game && game.world;
    const rows = TownJobs.trades(settlement, world);
    if (!rows || !rows.length) return '';
    const out = [];
    for (const r of rows) {
        if (!r.workers.length && !r.planned) continue;
        const who = r.workers.map(w => {
            const bits = [RANK[w.rank] || '', w.years >= 1 && w.rank === 'master' ? `${w.years}y` : '', w.state || ''].filter(Boolean).join(', ');
            return `${esc(w.name)}${bits ? ` <small style="color:#9a927f;">(${esc(bits)})</small>` : ''}`;
        }).join(' · ');
        const f = r.factor;
        const tone = f == null ? '' : f < 0.6 ? 'bad' : f < 0.9 ? 'warn' : 'good';
        const side = f == null ? `${r.workers.length}` : `<span style="color:${f < 0.6 ? '#e07a5f' : f < 0.9 ? '#e8b04a' : '#9fd59f'};">${Math.round(f * 100)}%</span>`;
        out.push({
            icon: r.icon || '•',
            name: `${esc(r.name.charAt(0).toUpperCase() + r.name.slice(1))}${r.planned ? ` <small style="color:#9a927f;">${r.workers.length}/${r.planned}</small>` : ''}`,
            desc: who || '<i>No one — the trade stands empty.</i>',
            side, tone,
            title: f == null ? '' : `Output of ${r.goods.slice(0, 6).join(', ')}${r.goods.length > 6 ? '…' : ''} at ${Math.round(f * 100)}% of a full complement`,
        });
    }
    if (!out.length) return '';
    const far = _farHtml(game, settlement, rows);
    return `${sectionHead('🔨 Trades &amp; Workers')}<div style="font-size:11px; color:var(--text-secondary); margin:2px 0 4px;">The town's named masters, journeymen and apprentices. Each trade's goods come to market as its hands allow: lose the smith and the iron goods dwindle till another takes up the forge.</div>${rowList(out)}${far}`;
}

/**
 * Send for a master of an empty or short-handed trade from another town
 * (systems/townJobs.js farCandidates): under each such trade, the nearest
 * hands who would come; those on the way with Call it off. Buttons route
 * through ActionMenu.tradesAct (actionMenu/labour.js).
 */
function _farHtml(game, settlement, rows) {
    const { player, world } = game;
    const q = Number.isFinite(settlement.q) ? settlement.q : settlement.folk && settlement.folk.q;
    const r = Number.isFinite(settlement.r) ? settlement.r : settlement.folk && settlement.folk.r;
    if (!player || !Number.isFinite(q) || !Number.isFinite(r)) return '';
    const gold = player.gold || 0;
    let html = '';
    // (the hands on the way here)
    const coming = TownJobs.farComing(player, settlement);
    if (coming.length) {
        const list = [];
        for (const c of coming) {
            const o = TownJobs.occ(c.job);
            const left = Math.max(0, (c.arrives || 0) - (world.day || 0));
            list.push({ icon: '🧳', name: `${esc(c.name)} is on the way`, desc: `${c.rank === 'master' ? 'A master' : 'A journeyman'} ${esc(o ? o.name : c.job)} from ${esc(c.from.town || 'afar')} · arrives ${left ? `in ${left} day${left === 1 ? '' : 's'}` : 'today'}`, side: 'coming', tone: 'good' });
            list.push({ icon: '✋', name: `Call off ${esc(c.name)}`, desc: 'They stay at home (what you paid them is theirs)', side: '', tone: 'bad', act: 'tradesAct', args: ['calloff', [q, r, c.key]] });
        }
        html += rowList(list, '🧳 Sent for');
    }
    // (the empty and short-handed crafts: those whose goods the town now goes without)
    for (const t of rows) {
        if (t.id === '_player') continue;
        const o = TownJobs.occ(t.id);
        if (!o || !((o.goods || []).length || (o.recipes || []).length)) continue;
        if (TownJobs.farGap(player, world, settlement, t.id) <= 0) continue;
        const cands = TownJobs.farCandidates(player, world, settlement, t.id);
        const name = t.name || t.id;
        const list = cands.map(c => ({
            icon: '🧳',
            name: `Send for a ${c.rank === 'master' ? 'master' : 'journeyman'} ${esc(name)} from ${esc(c.town)}`,
            desc: `${esc(c.name)}, ${c.age}${c.years ? `, ${c.years} yrs at it` : ''} · ${c.dist} hexes away, ${c.days} day${c.days === 1 ? '' : 's'} on the road · comes to live here with their family${c.onlyHand ? ` · <span style="color:#f0b35a;">${esc(c.town)}'s only ${esc(name)}</span>` : ''}`,
            side: price(c.total, gold >= c.total),
            title: `The journey ${Utils.formatGold(c.travel)}g and ${Utils.formatGold(c.settle)}g to leave their shop, paid now into their purse`,
            off: gold < c.total, why: `Their journey and inducement come to ${Utils.formatGold(c.total)}g.`,
            act: 'tradesAct', args: ['send', [q, r, t.id, c.q, c.r, c.id]],
        }));
        if (!list.length) list.push({ icon: '🧳', name: `No ${esc(name)} elsewhere will come`, desc: 'No town near enough has a hand of the trade to spare', off: true, side: '' });
        const head = `${t.icon || '🔨'} ${esc(name.charAt(0).toUpperCase() + name.slice(1))}: ${t.workers.length ? 'short of hands' : 'the trade stands empty'}`;
        html += rowList(list.slice(0, 2), head);
        if (list.length > 2) html += more(`${list.length - 2} more who would come ▸`, rowList(list.slice(2)));
    }
    return html;
}
