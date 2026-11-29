// ActionMenu — the "under construction" card shared by the build panels:
// a progress bar, work-days left, an ETA at the pace of the seasons, today's
// pace (season, weather, crews) and buttons to hire or let go crews of hands
// (systems/construction.js).
import { Construction } from '../../systems/construction.js';
import { BTN_GOLD, BTN_PLAIN, BTN_OFF, card } from './uiKit.js';
import { Utils } from '../../core/utils.js';

const _bar = (pct, fill, h = 8) => `<div style="background:rgba(0,0,0,0.35); border-radius:4px; height:${h}px; overflow:hidden; margin:6px 0 3px;"><div style="width:${pct}%; height:100%; background:${fill}; transition:width 0.3s;"></div></div>`;

/**
 * HTML for a build under way at (q, r). `reopen` redraws the panel after
 * hiring or dismissing a crew. Installs window._worksHire / window._worksDismiss.
 */
export function worksCard(game, rec, q, r, reopen, opts = {}) {
    if (!rec || !rec.underConstruction) return '';
    const world = game.world;
    const C = Construction.config();
    const pct = Math.round(Construction.progress(rec) * 100);
    const left = Math.max(0, Math.ceil(Construction.total(rec) - Construction.done(rec)));
    const eta = Construction.eta(rec, world, q, r);
    const p = Construction.pace(world, q, r, rec);
    const crews = Math.max(0, Math.floor(rec.crews || 0));
    const max = Math.max(0, Math.floor(C.crews.max || 0));
    const wage = Construction.crewWage(world, q, r);
    const color = pct > 66 ? '#8fd18a' : pct > 33 ? '#f0b35a' : '#e0846a';
    const paceTxt = `today's pace ×${p.pace.toFixed(2)}${p.notes.length ? ` (${p.notes.join(', ')})` : ''}`;
    const canHire = crews < max && (game.player.gold || 0) >= wage;
    // (the town's idle hands: none to spare, the nearest town that has them is named)
    const town = Construction.nearestTown(world, q, r);
    const spare = town ? Construction.spareHands(world, town) : null;
    const short = spare != null && spare < (C.crews.hands || 6);
    const alt = short && crews < max ? Construction.townsWithHands(world, q, r, C.crews.hands, { exclude: town, max: 1 })[0] : null;
    const altWage = alt ? Construction.crewWage(world, alt.s.q, alt.s.r) : 0;
    const btns = [
        `<button style="${canHire ? BTN_GOLD : BTN_OFF}" ${canHire ? 'onclick="window._worksHire()"' : 'disabled'} title="${C.crews.hands} more labourers from the nearest town, paid daily: +${Math.round(C.crews.speedPerCrew * 100)}% pace">Hire a crew (${Utils.formatGold(wage)}g/day)</button>`,
        alt ? `<button style="${(game.player.gold || 0) >= altWage ? BTN_GOLD : BTN_OFF}" onclick="window._worksHire(${alt.s.q}, ${alt.s.r})" title="${town.name} has no labourers to spare; ${alt.s.name} is ${alt.d} hexes off">Crew from ${alt.s.name} (${Utils.formatGold(altWage)}g/day)</button>` : '',
        crews > 0 ? `<button style="${BTN_PLAIN}" onclick="window._worksDismiss()">Let a crew go</button>` : '',
    ].join('');
    const body = _bar(pct, color)
        + `<div style="font-size:11px; color:#9d937c;">${pct}% done · ${left} work-day${left !== 1 ? 's' : ''} left · ${paceTxt}</div>`
        + `<div style="font-size:11px; color:#9d937c; margin-top:2px;">Crews hired: ${crews}/${max}${crews ? ` · ${Utils.formatGold(Math.round(crews * wage * 10) / 10)}g a day` : ''}${short ? ` · ${town.name} has no hands to spare${alt ? '' : ' (nor any town near)'}` : ''}${opts.note ? ` · ${opts.note}` : ''}</div>`
        + `<div style="margin-top:4px;">${btns}</div>`;
    // (the nearest town with no hands to spare: a crew from the nearest that has — systems/construction.js)
    window._worksHire = (fq = null, fr = null) => {
        const from = Number.isFinite(fq) && Number.isFinite(fr) ? { q: fq, r: fr } : null;
        const res = Construction.hireCrew(game.player, rec, world, q, r, from ? { from } : {});
        if (!res.success) game.ui.showNotification('Cannot Hire', res.reason, 'error');
        else game.ui.showNotification('🏗️ Crew Hired', `${res.crews} crew${res.crews > 1 ? 's' : ''} now at work (${Utils.formatGold(res.wage)}g a day each)${res.town ? `: labourers of ${res.town}` : ''}.`, 'info');
        game.ui.updateStats(game.player, world);
        if (typeof reopen === 'function') reopen();
    };
    window._worksDismiss = () => {
        Construction.dismissCrew(rec, world, q, r);
        if (typeof reopen === 'function') reopen();
    };
    return card(body, { icon: '🏗️', title: opts.title || 'Under Construction', side: `done in ~${eta} day${eta !== 1 ? 's' : ''}`, tone: 'gold' });
}
