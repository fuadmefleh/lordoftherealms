// The mine works panel: the player's mines and quarries as places — levels and
// seams, crew and morale, supplies, water and air, the works to build — and the
// geology of the hinterland (reading the ground, assays, opening a works).
// Not an ActionMenu member: the Hinterland panel (hinterland.js) embeds
// `mineworksHtml` and routes its `mw:` buttons to `mineAct`. Logic lives in
// systems/mineworks.js; this presents it.
import { Hinterland } from '../../world/hinterland.js';
import { Concessions } from '../../systems/concessions.js';
import { Mineworks } from '../../systems/mineworks.js';
import { BTN_GOLD, BTN_PLAIN, BTN_DIM, BTN_RED, CARD, sectionHead } from './uiKit.js';
import { Utils } from '../../core/utils.js';

const NOTE = 'font-size: 11px; color: var(--text-secondary);';

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const pct = (v) => `${Math.round(v * 100)}%`;
const gname = (id) => esc(Concessions.goodName(id));
const g = (n) => Utils.formatGold(n);

/** A button routed to hinterlandAct with an `mw:` op. */
function act(label, args, style = BTN_PLAIN, enabled = true, title = '') {
    if (!enabled) return `<button disabled style="${BTN_DIM}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
    return `<button data-am-act="hinterlandAct" data-am-args='${esc(JSON.stringify(args))}' style="${style}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
}

function bar(frac, good = true) {
    const w = Math.max(0, Math.min(100, Math.round(frac * 100)));
    const color = good ? (frac > 0.5 ? '#5fbf6a' : frac > 0.2 ? '#e8a040' : '#e74c3c') : (frac < 0.4 ? '#5fbf6a' : frac < 0.7 ? '#e8a040' : '#e74c3c');
    return `<span style="display:inline-block; width:54px; height:6px; background:rgba(255,255,255,0.1); border-radius:3px; overflow:hidden; vertical-align:middle;"><span style="display:block; width:${w}%; height:100%; background:${color};"></span></span>`;
}

function projectButton(game, mine, what, label) {
    const q = Mineworks.quote(game.world, game.player, mine, what);
    const goods = Object.entries(q.goods || {}).map(([id, n]) => `${Math.round(n)} ${Concessions.goodName(id).toLowerCase()}`).join(', ');
    const tip = q.gold != null ? `${g(q.gold)}g${goods ? ` and ${goods}` : ''}, ${q.days} days${q.ok ? '' : ` — ${q.reason}`}` : q.reason;
    return act(`${label} (${q.gold != null ? `${g(q.gold)}g` : '—'})`, ['mw:build', mine.id, what], BTN_PLAIN, q.ok, tip);
}

/** One works as a card. */
export function mineCard(game, mine) {
    const { world } = game;
    const d = Mineworks.describe(world, mine);
    if (!d.site) return '';
    const C = Mineworks.config();
    const home = d.home;
    const dead = mine.st === 'closed' || mine.st === 'lost';
    let html = `<div style="${CARD} border-color: rgba(245,197,66,0.4);"><div><b>${esc(d.icon)} ${esc(d.name)}${d.stone ? ` (${esc(d.stone)})` : ''}</b> near ${esc(home ? home.name : '?')} · ${mine.tenure === 'lease' ? 'leased' : 'your claim'} · ${esc(dead ? mine.st : mine.st === 'striking' ? 'on strike' : mine.st === 'flooded' ? 'flooded out' : mine.st === 'deeper' ? 'seams above worked out: sink a level' : mine.trapped ? 'rescue under way' : mine.dark ? 'dark: no lamp oil' : 'working')}</div>`;
    if (dead) return `${html}<div style="${NOTE}">The works is shut. Dug ${Math.round(mine.ledger.dug)} in all, ${mine.ledger.deaths} lives lost.</div></div>`;
    html += `<div style="${NOTE}">Ore left ${bar(d.frac)} ${d.rem} of ${d.rem0} · ${mine.levels.filter(l => l.driven).length} of ${mine.levels.length} levels sunk · foul air ${bar(d.air, false)} ${pct(d.air)}</div>`;
    for (const L of mine.levels) {
        const rem = L.seams.reduce((a, s) => a + s.rem, 0);
        html += `<div style="${NOTE}">${L.driven ? '▮' : '▯'} Level ${L.n} (${L.depth} fathoms): ${L.driven ? `water ${bar(L.water, false)}${L.flooded ? ' <span style="color:#e74c3c;">flooded</span>' : ''} · ` : 'not yet sunk · '}${Math.round(rem)} left in ${L.seams.length} seam${L.seams.length === 1 ? '' : 's'} (grade ${L.seams.map(s => s.grade.toFixed(2)).join(', ')})</div>`;
    }
    const { list } = Mineworks.crew(world, mine);
    const avg = list.length ? list.reduce((a, p) => a + Mineworks.skillOf(p), 0) / list.length : 0;
    html += `<div style="margin-top:4px;">👷 <b>${d.hands}/${d.max}</b> hands (skill ${pct(avg)}) · wage <b>${mine.wage.toFixed(2)}g</b> a day (fair ${d.fair.toFixed(2)}g) · morale ${bar(mine.morale)} ${pct(mine.morale)}${mine.lateDays > 0 ? ` · <span style="color:#e74c3c;">wages ${g(mine.owedWages)}g late</span>` : ''}</div>`;
    if (mine.strike) html += `<div style="color:#e74c3c; ${NOTE}">✊ The hands have walked out and ask ${g(mine.strike.demand)}g a day and their arrears.</div>${act(`Settle (${g(mine.owedWages)}g arrears)`, ['mw:settle', mine.id], BTN_GOLD)}`;
    if (mine.trapped) html += `<div style="color:#e74c3c; ${NOTE}">⛑️ ${mine.trapped.ids.length} trapped behind a fall (since day ${mine.trapped.since}); dug out ${Math.round(mine.trapped.progress)} of ${Math.round(C.rescue.base + C.rescue.perLevel * mine.trapped.level)}.</div>${act(`Call 8 volunteers (${g(8 * mine.wage * C.rescue.volunteerPay)}g)`, ['mw:rescue', mine.id, 8], BTN_RED)}`;
    html += `<div style="${NOTE}">Manager: ${mine.manager ? `<b>${esc(mine.manager.name)}</b>` : 'none (you watch the pit yourself: within ' + C.watchRange + ' hexes)'} · pace ${esc(d.pace)}</div>`;
    const need = d.needs;
    const bins = Object.entries(mine.bins).filter(([, n]) => n > 0.01).map(([id, n]) => `${n.toFixed(1)} ${gname(id)}`).join(', ');
    html += `<div style="${NOTE}">Stores: ${bins || 'none'} · a day takes ${Object.entries(need).filter(([, n]) => n > 0.001).map(([id, n]) => `${n.toFixed(2)} ${gname(id)}`).join(', ')} · picks ${pct(Math.min(1, mine.wear))} worn</div>`;
    const stock = Object.entries(mine.stock).filter(([, n]) => n > 0.05).map(([id, n]) => `${n.toFixed(1)} ${gname(id)}`).join(', ');
    html += `<div style="${NOTE}">At the pithead: ${stock || 'nothing'}${mine.smelter ? ' · bloomery stands' : ''} · sells ${mine.sell === 'hold' ? '<b>nothing</b> (held)' : 'weekly at market'}</div>`;
    const L = mine.ledger;
    html += `<div style="${NOTE}">Dug ${Math.round(L.dug)} · sold ${g(L.revenue)}g · wages ${g(L.wages)}g · supplies ${g(L.supplies)}g · crown ${g(L.royalty)}g · works ${g(L.works)}g · <b style="color:${L.net >= 0 ? '#9fd59f' : '#e74c3c'};">net ${L.net >= 0 ? '+' : ''}${g(L.net)}g</b> · ${L.deaths} lost${L.smelted ? ` · ${Math.round(L.smelted)} iron smelted` : ''}</div>`;
    if (mine.deaths.length) html += `<div style="${NOTE}">Last lost: ${esc(mine.deaths.slice(-3).map(x => `${x.name} (day ${x.day}, ${x.why})`).join('; '))}</div>`;
    html += '<div style="margin-top:4px;">';
    html += act('Hire 3', ['mw:hire', mine.id, 3], BTN_GOLD, d.hands < d.max, 'Take three townsfolk on at the wage');
    html += act('Let 3 go', ['mw:release', mine.id, 3], BTN_PLAIN, d.hands > 0);
    html += act('Wage +10%', ['mw:wage', mine.id, 1]) + act('Wage -10%', ['mw:wage', mine.id, -1]);
    html += '</div><div>Pace: ';
    for (const [id, r] of Object.entries(C.hazard.pace)) html += act(esc(Concessions.rate(id).label || id), ['mw:pace', mine.id, id], mine.pace === id ? BTN_GOLD : BTN_PLAIN, true, `Accidents ×${r}`);
    html += '</div><div>';
    html += mine.manager ? act('Dismiss manager', ['mw:dismissManager', mine.id]) : act('Hire a manager', ['mw:hireManager', mine.id], BTN_PLAIN, true, 'The most practised hand of the town: restocks, steadies the men, cuts accidents');
    html += act(mine.sell === 'hold' ? 'Sell weekly' : 'Hold the stock', ['mw:sell', mine.id, mine.sell === 'hold' ? 'market' : 'hold']);
    html += act('Stow your goods in the stores', ['mw:stow', mine.id], BTN_PLAIN, true, 'Props, oil, picks and coal from your pack; you must be at the works');
    html += act('Load stock into your pack', ['mw:collect', mine.id], BTN_PLAIN, true, 'You must be at the works');
    html += '</div><div>';
    for (const [what, label] of [['sink', 'Sink a level'], ['pump', 'Pump'], ['adit', 'Drainage adit'], ['vent', 'Vent shaft'], ['safety', 'Safety lamps'], ['smelter', 'Smelter']]) {
        if (what === 'smelter' && !(C.kinds[mine.kind] || {}).smelts) continue;
        if (what === 'safety' && !(C.kinds[mine.kind] || {}).gas) continue;
        html += projectButton(game, mine, what, label);
    }
    if (mine.projects.length) html += `<div style="${NOTE}">Building: ${mine.projects.map(p => `${esc((C.projects[p.what] || {}).label || p.what)} (day ${p.due})`).join(', ')}</div>`;
    if ((C.kinds[mine.kind] || {}).smelts) html += act('Buy coal for the smelter', ['mw:fuel', mine.id]);
    html += act('Shut the works', ['mw:close', mine.id], BTN_RED);
    return `${html}</div></div>`;
}

/** The mine-works part of the Hinterland panel: the player's works, then what can be opened and read near `tile`. */
export function mineworksHtml(game, tile) {
    const { world, player } = game;
    let html = sectionHead('⛏️ Your mine works');
    const mines = Mineworks.mine(world, true);
    if (!mines.length) html += `<div style="${NOTE}">You work no mine or quarry yourself. Lease or find a vein, then open a works on it.</div>`;
    for (const m of mines) html += mineCard(game, m);
    const lore = Mineworks.lore(world);
    html += `<div style="${CARD}"><b>🧭 Reading the ground</b> <span style="${NOTE}">(your lore ${pct(lore)})</span>`;
    const s = tile && tile.settlement;
    if (s) {
        const sites = Hinterland.sitesOf(world, tile.q, tile.r).filter(x => Mineworks.config().kinds[x.kind] && x.res0 > 0);
        for (const site of sites) {
            const k = Hinterland.kind(site.kind);
            const q = Mineworks.canOpen(player, world, site.id);
            html += `<div style="margin-top:4px;">${esc(k.icon)} <b>${esc(k.name)}</b> ${esc(site.id)} <span style="${NOTE}">${site.st}</span> `;
            if (site.st === 'open') {
                html += act(`Assay (${Mineworks.config().lore.assayFee}g)`, ['mw:assay', site.id]);
                if (q.ok) html += act(q.tenure === 'claim' ? `Stake a claim and open (${g(q.fee)}g)` : 'Open a works', ['mw:open', site.id], BTN_GOLD);
                else if (!Mineworks.onSite(world, site)) html += `<span style="${NOTE}">${esc(q.reason)}</span>`;
            }
            const last = world.mineworks && world.mineworks._lastAssay && world.mineworks._lastAssay[site.id];
            if (last) html += `<div style="${NOTE}">Assay: about ${last.reserve} (±${last.margin}%), ${last.levels} levels likely, ${esc(last.water)} workings, ${esc(last.air)} air${last.stone ? `, ${esc(last.stone)}` : ''}.</div>`;
            html += '</div>';
        }
        if (!sites.length) html += `<div style="${NOTE}">No deposits worked near ${esc(s.name)} to assay.</div>`;
    }
    html += `<div style="margin-top:4px;">${act('Read the ground where you stand', ['mw:read'])}</div>`;
    const read = world.mineworks && world.mineworks._lastRead;
    if (read) html += `<div style="${NOTE}">${esc(read.signs.join('; '))}.${read.guess ? ` You think: ${esc(Hinterland.kind(read.guess).name.toLowerCase())}${read.firm ? '' : ' (but you are no great judge)'}.` : ''}</div>`;
    html += '</div>';
    const log = Mineworks.state(world).log.slice(-5).reverse();
    for (const l of log) html += `<div style="${NOTE}">Day ${l.day}: ${esc(l.text)}</div>`;
    return html;
}

/** A button of the mine works → { success, reason, spent } (hinterlandAct shows it). */
export function mineAct(game, op, a = null, b = null) {
    const { player, world } = game;
    switch (op) {
        case 'open': return Mineworks.open(player, world, a);
        case 'hire': return Mineworks.hire(player, world, a, b || 1);
        case 'release': return Mineworks.release(player, world, a, b || 1);
        case 'wage': return Mineworks.setWage(player, world, a, b);
        case 'pace': return Mineworks.setPace(player, world, a, b);
        case 'sell': return Mineworks.setSell(player, world, a, b);
        case 'hireManager': return Mineworks.hireManager(player, world, a);
        case 'dismissManager': return Mineworks.dismissManager(player, world, a);
        case 'build': return Mineworks.build(player, world, a, b);
        case 'rescue': return Mineworks.rescue(player, world, a, b || 8);
        case 'settle': return Mineworks.settle(player, world, a);
        case 'stow': return Mineworks.stow(player, world, a);
        case 'collect': return Mineworks.collect(player, world, a);
        case 'close': return Mineworks.close(player, world, a);
        case 'fuel': return Mineworks.stockFuel(player, world, a);
        case 'assay': {
            const res = Mineworks.assay(player, world, a);
            if (res.ok) { const st = Mineworks.state(world); st._lastAssay = { ...(st._lastAssay || {}), [a]: res.report }; return { success: true, spent: res.fee }; }
            return { success: false, reason: res.reason };
        }
        case 'read': {
            const t = world.getTile(player.q, player.r);
            const res = Mineworks.readGround(world, t);
            Mineworks.state(world)._lastRead = res;
            return { success: true };
        }
        default: return null;
    }
}
