// The Church beyond your own faith, as rows of the Church panel (ui/actionMenu/church.js):
// the hearing on the square and the verdicts a ruler may overrule, the houses of the
// holy orders (shelter, a copied book), the relics kept here and carried (venerate,
// buy, steal), the pilgrim routes, the saints' days, the doors shut to one under
// the ban. Logic: systems/churchDepth.js, systems/inquisition.js.
import { ChurchDepth } from '../systems/churchDepth.js';
import { Inquisition } from '../systems/inquisition.js';
import { ProfaneCrimes } from '../systems/profaneCrimes.js';
import { Religion } from '../systems/religion.js';
import { rowList, card, chips, esc, price } from './actionMenu/uiKit.js';
import { theftAftermath } from './objectActions/contents.js';

const VERDICT = { acquitted: 'acquitted', penance: 'a penance', seized: 'everything seized', burned: 'handed over to be burned', fined: 'a fine' };

/** The panel's extra sections for where the player stands. → html */
export function churchDepthHtml(game) {
    const player = game.player;
    const world = game.world;
    if (!player || !world) return '';
    const v = ChurchDepth.view(world, player);
    const day = Math.floor(world.day || 0);
    let html = '';

    // The doors shut to one under the ban
    if (v.shut.length) {
        const names = v.shut.map(id => (Religion.FAITHS[id] || {}).name || id).join(', ');
        html += card(`<div style="color:#cfc3a5;">You lie under the ban of ${esc(names)}. The temples' rites are shut to you (a prayer there brings nothing), no priest will bless a wedding in your House, the churchyard gate is barred to your dead, and the keepers of its shrines and houses will not open to you.</div>`, { icon: '🔔', title: 'The Church shuts its doors', tone: 'bad' });
    }

    // The hearing on the square: the accused, the verdict, and who may overrule it
    const inq = Inquisition.here(player, world);
    const docket = inq ? Inquisition.docket(world, inq) : null;
    if (inq && docket) {
        const choices = Inquisition.reviewChoices(player, world, inq);
        const body = chips([
            ['⚖️', 'Before the hearing', esc(docket.who)],
            ['📜', 'Charge', esc(docket.charge || 'heresy')],
            ['🔨', 'Verdict', esc(VERDICT[docket.verdict] || docket.verdict), docket.verdict === 'burned' ? 'bad' : docket.verdict === 'acquitted' ? 'good' : 'warn'],
            ...(docket.coin > 0 ? [['💰', 'Taken', price(docket.coin, true)]] : []),
        ]) + `<div style="color:#cfc3a5;">The accused stands before ${esc(inq.name)}, the clerks writing it down and the town crowded about the square.${docket.reviewed ? ' You have overruled the verdict.' : choices.length ? ' You may overrule the verdict: the ruler of the town, or the head of the faith, may.' : ''}</div>`;
        html += card(body + (choices.length ? rowList(choices.map(c => ({ icon: c.id === 'acquit' ? '🕊️' : c.id === 'fine' ? '⚖️' : '🙏', name: esc(c.label), desc: esc(c.desc), act: 'churchAct', args: ['cd_review', inq.id, c.id] }))) : ''), { icon: '⚖️', title: 'The hearing on the square', tone: 'warn' });
    }

    // A house of a holy order here
    const o = v.order;
    if (o) {
        const faith = (Religion.FAITHS[o.faithId] || {}).name || 'the faith';
        let body = chips([
            ['⛪', 'Faith', esc(faith)],
            ['🙏', 'Brothers', String(o.brothers)],
            ['🌾', 'Land', `${o.acres} acres`],
            ['📖', 'Copying', o.copying ? `${esc(String(o.copying.book || 'a book'))}, ${o.copying.weeks} weeks in` : 'idle'],
        ]) + '<div style="color:#cfc3a5;">The brothers farm their land, tithe the town, copy books in the scriptorium (the town\'s shelves are the richer for it), shelter travellers and pay the see.</div>';
        const rows = [{ icon: '🛏️', name: 'Ask shelter for the night', desc: 'A cell, bread and pottage for a coin in the alms box (three nights a month)', act: 'churchAct', args: ['cd_shelter', o.id] }];
        rows.push(o.lastCopy ? { icon: '📖', name: 'Buy the finished copy', desc: 'A book the scriptorium has just finished, to read where you will', act: 'churchAct', args: ['cd_copy', o.id] } : { icon: '📖', name: 'The scriptorium has no finished copy', off: true, why: 'Ask again when they have done.' });
        html += card(body + rowList(rows), { icon: '🕯️', title: esc(o.name), side: `since day ${o.founded}`, tone: 'gold' });
    }

    // The relics kept here
    if (v.relicsHere.length) {
        const rows = [];
        for (const r of v.relicsHere) {
            const where = r.holder.t === 'order' ? 'in the house\'s keeping' : 'in the shrine';
            const trail = r.provenance.slice(-2).map(p => esc(p.text)).join(' ');
            rows.push({ icon: '🦴', name: esc(_cap(r.name)), desc: `${where}. ${trail}`, side: `worth ${r.worth}` });
            if (r.exposed == null) rows.push({ icon: '🙏', name: `Kneel before ${esc(r.name)}`, desc: 'Standing with its faith, karma, a chance of a miracle of healing (once a month)', act: 'churchAct', args: ['cd_venerate', r.id] });
            if (r.forSale) rows.push({ icon: '💰', name: `Buy ${esc(r.name)}`, desc: 'The brothers part with it for the house\'s upkeep', side: price(ChurchDepth.price(r), (player.gold || 0) >= ChurchDepth.price(r)), act: 'churchAct', args: ['cd_buy', r.id] });
            rows.push({ icon: '🗝️', name: `Steal ${esc(r.name)}`, desc: 'The theft odds of the reliquary; the faithful will know it was taken, and the see\'s grievance rises', tone: 'bad', act: 'churchAct', args: ['cd_steal', r.id] });
        }
        html += rowList(rows, 'Relics kept here');
    }

    // The relics carried
    const carried = ProfaneCrimes.relics(player);
    if (carried.length) {
        html += rowList(carried.map(r => ({
            icon: r.fake ? '🪙' : '🦴', name: esc(_cap(r.name)),
            desc: esc((r.provenance && r.provenance.length ? r.provenance.slice(-2).map(p => p.text).join(' ') : r.from) || ''),
            side: r.fake ? 'a forgery' : r.hot ? 'hot' : '',
            act: 'churchAct', args: ['cd_carry', r.id],
        })), 'Relics you carry (click to kneel with one in a temple)');
    }

    // The roads and the days
    const lines = [];
    for (const r of v.routes) lines.push({ icon: '🥾', name: esc(r.name), desc: esc(r.stops.map(s => s.name).join(' → ')), side: r.done != null ? 'walked' : `${r.visited} / ${r.total}` });
    if (v.feast) lines.push({ icon: '🎺', name: `Today is ${esc(v.feast.name)}`, desc: v.feast.order ? `The procession leaves ${esc(v.feast.order)}` : 'The town keeps the saint\'s day', tone: 'gold' });
    else if (v.nextFeast) lines.push({ icon: '📅', name: `Next feast: ${esc(v.nextFeast.name)}`, desc: 'Its procession passes through the town', side: `in ${v.nextFeast.in} d` });
    if (v.antipopes.length) lines.push({ icon: '⛪', name: `${v.antipopes.length} antipope${v.antipopes.length === 1 ? '' : 's'} raised`, desc: 'Realms cast out, who raised a pontiff of their own', side: `day ${v.antipopes[v.antipopes.length - 1].day}` });
    if (lines.length) html += rowList(lines, 'Pilgrim roads and saints\' days');
    void day;
    return html;
}

function _cap(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** A row of the panel (data-am-act="churchAct" with a cd_ action). → { success, text, reason } */
export function churchDepthAct(game, action, a, b) {
    const player = game.player;
    const world = game.world;
    let r;
    if (action === 'cd_review') r = Inquisition.review(player, world, Number(a), b);
    else if (action === 'cd_shelter') r = ChurchDepth.shelter(player, world, Number(a));
    else if (action === 'cd_copy') r = ChurchDepth.buyCopy(player, world, Number(a));
    else if (action === 'cd_venerate') r = ChurchDepth.venerate(player, world, a);
    else if (action === 'cd_buy') r = ChurchDepth.buy(player, world, a);
    else if (action === 'cd_carry') r = ChurchDepth.venerateCarried(player, world, a);
    else if (action === 'cd_steal') {
        r = ChurchDepth.steal(player, world, a);
        if (r.caught) theftAftermath(game, { caught: true, jailDays: r.jailDays, text: r.text }, { near: [] });
    } else return null;
    return { success: !!r.ok, text: r.text, reason: r.text, caught: !!r.caught };
}
