// ActionMenu — the Harvest panel: the coming harvest where the player stands
// and what the crop reports say of the other regions, the town's fields (crop
// mix and soil), the harvests reckoned, and the player's farms with their
// rotation. Opened from the trade window and the Counsel. Logic lives in
// world/harvests.js; this presents it. Buttons route through data-am-act →
// ActionMenu.harvestAct.
import { ActionMenu } from './_ref.js';
import { Harvests } from '../../world/harvests.js';
import { Seasons } from '../../world/seasons.js';
import { Engrossing } from '../../systems/engrossing.js';
import { Crops } from '../../systems/crops.js';
import { Farming } from '../../systems/farming.js';
import { Trading } from '../../player/playerEconomy.js';
import { BTN_GOLD, BTN_DIM, CARD, chips, lede, sectionHead } from './uiKit.js';

const NOTE = 'font-size: 11px; color: var(--text-secondary);';
const CROP_LABEL = { grain: '🌾 Grain', veg: '🥕 Vegetables & legumes', fibre: '🌿 Flax', vine: '🍇 Vines & orchards', fallow: '🐑 Fallow & hay' };

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const pct = (v) => `${Math.round(v * 100)}%`;
const tone = (v) => (v < 0.85 ? '#e74c3c' : v > 1.1 ? '#5fbf6a' : 'var(--text-primary)');

function act(label, args, enabled = true, title = '') {
    if (!enabled) return `<button disabled style="${BTN_DIM}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
    return `<button data-am-act="harvestAct" data-am-args='${esc(JSON.stringify(args))}' style="${BTN_GOLD}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
}

function hereHtml(game, tile) {
    const { world, player } = game;
    const id = Harvests.regionOf(world, tile ? tile.q : player.q, tile ? tile.r : player.r);
    const f = Harvests.forecast(world, id);
    const rawName = String(Harvests.regionName(world, id) || '');
    const name = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    if (!f) return `<div style="${CARD}"><b>${esc(name)}</b><div style="${NOTE}">No harvest is reckoned here yet: the fields are sown at the turn of the year.</div></div>`;
    const doy = Seasons.dayOfYear(world.day);
    let html = `<div style="${CARD}"><div><b>${esc(name)}</b> · ${f.settled ? `the harvest of year ${f.year + 1} is in` : `the crop of year ${f.year + 1} in the fields (day ${doy} of the year)`}: <b style="color:${tone(f.est)};">${pct(f.est)}</b> of a normal year${f.settled ? '' : ` · ${pct(f.conf)} of the season seen`}</div>`;
    const parts = [`weather ${pct(f.weather)}`];
    if (f.war > 0.005) parts.push(`war −${pct(f.war)}`);
    for (const b of f.blights || []) parts.push(`<span style="color:#e74c3c;">${esc(Harvests.blightName(b))}</span>`);
    html += `<div style="${NOTE} margin:4px 0;">${parts.join(' · ')}</div>`;
    if (f.yields) html += chips([['🌾', 'Grain', pct(f.yields.grain)], ['🥕', 'Vegetables', pct(f.yields.veg)], ['🧶', 'Flax', pct(f.yields.fibre)], ['🍇', 'Vines', pct(f.yields.vine)], ['🐑', 'Herds', pct(f.yields.stock)]]);
    return html + '</div>';
}

function townHtml(game, tile) {
    const s = tile && tile.settlement;
    const farm = s && s.farm;
    if (!farm || !farm.mix) return '';
    const y = Harvests.townYield(s);
    const reaped = Harvests.townHarvestYear(s);
    const f = Harvests.forecast(game.world, Harvests.regionOfTown(game.world, s));
    let html = `<div style="${CARD}"><div><b>The fields of ${esc(s.name)}</b> · soil ${pct(farm.soil || 1)}</div>`;
    html += `<div style="${NOTE} margin-top:4px;">Sown this year</div>` + chips(Harvests.CROPS.map(c => ['', CROP_LABEL[c], pct(farm.mix[c] || 0), farm.mix[c] ? '' : 'dim']));
    // The yields are the town's last reckoned harvest — the grain now in its
    // markets — not the crop in the fields; say which year each figure is.
    if (reaped == null) {
        html += `<div style="${NOTE}">No harvest reaped here yet: the markets sell at a normal year's grain.</div>`;
    } else {
        html += `<div style="${NOTE}"><b>Last harvest (year ${reaped + 1}), now in the markets</b></div>`
            + chips([...Harvests.CROPS.filter(c => c !== 'fallow').map(c => ['', CROP_LABEL[c], pct(y[c])]), ['🌾', 'Grain to market', `×${Harvests.grainFactor(s).toFixed(2)}`, 'gold']]);
    }
    if (f && !f.settled) {
        html += `<div style="${NOTE}"><b>This year's crop (year ${f.year + 1}), still in the fields:</b> the region's forecast <b style="color:${tone(f.est)};">${pct(f.est)}</b>${f.yields ? ` · grain ${pct(f.yields.grain)}` : ''} · it reaches the markets at the reckoning.</div>`;
    }
    const loft = Engrossing.held(s);
    if (loft >= 1) html += `<div style="${NOTE}">🏚️ The grain dealers hold ${Math.round(loft)} grain in their lofts, bought against a poor harvest, to sell when bread is dearest.</div>`;
    else if (s.kingdom != null && Engrossing.banned(game.world, s.kingdom)) html += `<div style="${NOTE}">📜 An edict of the crown forbids engrossing grain here.</div>`;
    html += '<div style="' + NOTE + '">The farmers sow more of what sells dear here and what the climate favours; over-cropping thins the soil, fallow and legumes restore it.</div></div>';
    return html;
}

function reportsHtml(game) {
    const known = Harvests.known(game.player, game.world);
    if (!known.length) return lede('No crop reports yet. Market towns post them weekly from late spring; you see your own region’s fields wherever you stand.');
    let html = `<div style="${CARD}"><div><b>📜 Crop reports</b></div>`;
    for (const k of known.slice(0, 14)) {
        const age = game.world.day - (k.day || 0);
        html += `<div style="${NOTE}"><b style="color:${tone(k.est)};">${pct(k.est)}</b> ${esc(k.name)}${k.settled ? ' (in)' : ''}${(k.blights || []).length ? ` · ${k.blights.map(b => esc(Harvests.blightName(b))).join(', ')}` : ''} · ${k.src === 'local' ? 'seen' : 'reported'} ${age <= 0 ? 'today' : `${age} day(s) ago`}</div>`;
    }
    return html + `<div style="${NOTE}">A failing harvest means dear bread there by spring: grain bought cheap now and carried in sells well. A bumper one gluts its markets.</div></div>`;
}

function farmsHtml(game) {
    const { player, world } = game;
    const C = Harvests.config();
    const rows = [];
    for (const ref of player.properties || []) {
        if (!ref || !C.propertyCrops[ref.type]) continue;
        const tile = world.getTile(ref.q, ref.r);
        const prop = tile && Array.isArray(tile.playerProperties) ? tile.playerProperties.find(p => p && p.type === ref.type) : null;
        if (!prop) continue;
        const herd = C.propertyCrops[ref.type] === 'stock';
        const rot = Harvests.rotation(prop);
        let row = `<div style="${CARD}"><div><b>${esc(prop.name || ref.type)}</b> at (${ref.q}, ${ref.r}) · this year's harvest ×${Harvests.propertyFactor(world, tile, prop).toFixed(2)}${herd ? '' : ` · soil ${pct(prop.soil || 1)} · ${esc(rot.label)}`}</div>`;
        if (!herd) {
            row += `<div style="${NOTE}">${esc(rot.note || '')}</div><div>`;
            for (const [id, r] of Object.entries(C.rotations)) {
                row += act(`${esc(r.label)} (×${r.yield}, soil → ${pct(r.soil)})`, ['rotation', ref.q, ref.r, ref.type, id], id !== rot.id, id === rot.id ? 'The rotation it follows' : '');
            }
            row += '</div>';
        }
        rows.push(row + '</div>');
    }
    if (!rows.length) return '';
    return `${sectionHead('Your farms')}${rows.join('')}`;
}

function fieldsHtml(game, tile) {
    const { player, world } = game;
    const sums = Crops.fieldSummary(world, player);
    const here = tile && tile.settlement ? tile : null;
    let html = '';
    if (sums.length) {
        html += sectionHead('Your fields');
        for (const s of sums) {
            const near = here && Math.max(Math.abs(s.wq - here.q), Math.abs(s.wr - here.r)) <= 1;
            let row = `<div style="${CARD}"><div><b>${esc(s.name)}</b> · ${s.cells} patch${s.cells === 1 ? '' : 'es'} · ${s.sown} growing, ${s.ripe} ripe${s.dead ? `, ${s.dead} dead` : ''} · soil <b style="color:${tone(s.fertility)};">${pct(s.fertility)}</b>${s.dmg > 0.02 ? ` · crop damaged ${pct(s.dmg)}` : ''}</div>`;
            row += `<div style="${NOTE}">Hands: ${s.hands} hired of ${s.need} the harvest wants${s.terms ? ` · owed on this land: ${s.terms === 'rent' ? 'rent in kind' : 'the church tithe'}` : ''}.</div>`;
            row += '<div>';
            for (const h of Farming.hands(player, s.hex)) row += act(`Dismiss ${esc(h.name)} (${h.wage}g/day)`, ['dismiss', h.pid]);
            row += near ? act('Hire a hand', ['hire', s.hex], true, `A townsman for ${Farming.config().labour.wage}g a day, paid into his own purse`) : act('Hire a hand', ['hire', s.hex], false, 'Hire in a town beside the fields');
            row += '</div>';
            if (s.barn) {
                row += `<div style="${NOTE} margin-top:6px;"><b>Barn</b> ${s.barn.used}/${s.barn.cap}: ${Object.entries(s.barn.goods).map(([g, n]) => `${n} ${esc(g.replace(/_/g, ' '))}`).join(', ') || 'empty'}</div><div>`;
                for (const g of Object.keys(s.barn.goods)) {
                    row += act(`Take ${esc(g.replace(/_/g, ' '))}`, ['barnTake', s.hex, g]);
                    if (here && here.settlement.market) row += act(`Sell ${esc(g.replace(/_/g, ' '))} here`, ['barnSell', s.hex, g], true, 'At this market\'s price: the town\'s own stocks and purse');
                    if (g === 'grain' && here && here.settlement.market) row += act('Grind at the mill', ['mill', s.hex], true, 'The miller keeps a tenth in toll');
                }
                row += '</div>';
            }
            html += row + '</div>';
        }
        const led = Farming.ledger(player);
        if (led.length) {
            let l = `<div style="${CARD}"><div><b>📒 Farm ledger</b></div>`;
            for (const y of led.slice(0, 4)) {
                const lines = [];
                for (const f of y.fields) for (const c of f.crops) {
                    const def = Crops.crop(c.id);
                    lines.push(`${def ? esc(def.name) : esc(c.id)} ${c.qty} brought in (${c.n} harvest${c.n === 1 ? '' : 's'})${c.saved ? `, ${c.saved} seed saved` : ''}${c.tithe ? `, ${c.tithe} owed` : ''}`);
                }
                const dead = Object.entries(y.dead).map(([k, n]) => `${n} lost to ${k}`).join(', ');
                l += `<div style="${NOTE}"><b>Year ${y.year + 1}</b>: ${lines.join(' · ') || 'nothing harvested'}${dead ? ` · ${dead}` : ''}${y.wages ? ` · ${Math.round(y.wages)}g in wages` : ''}</div>`;
            }
            html += l + '</div>';
        }
    }
    // The almanac for the hex underfoot
    const alm = Crops.almanac(world, player, player.q, player.r);
    const rows = alm.rows.filter(r => r.sowNow && r.fit > 0.3).slice(0, 8);
    html += sectionHead(`Almanac — ${esc(alm.season)} here`);
    html += `<div style="${CARD}"><div style="${NOTE}">Ground fertility ${pct(alm.fertility)}. Sown now, best first (a patch's likely gold at the going base price; rotation and soil change it):</div>`;
    html += rows.length ? rows.map(r => `<div style="${NOTE}">${r.crop.icon} <b>${esc(r.crop.name)}</b> · fit ${pct(r.fit)}${r.why ? ` (${esc(r.why)})` : ''} · ~${r.expect} ${esc(r.crop.product.replace(/_/g, ' '))} · ~${r.value}g in ${r.days} days${r.crop.perennial ? ' (years to bear)' : ''}${r.have ? ` · you hold ${r.have} seed` : ''}</div>`).join('') : `<div style="${NOTE}">Nothing to sow in this season here.</div>`;
    return html + '</div>';
}

Object.assign(ActionMenu, {
    /** The Harvest panel for the region of `tile` (the player's own tile by default). */
    showHarvests(game, tile = null) {
        const world = game.world;
        const t = tile && typeof tile === 'object' ? tile : world.getTile(game.player.q, game.player.r);
        const html = `<div style="font-size:12px; max-height:620px; overflow-y:auto;">${hereHtml(game, t)}${townHtml(game, t)}${reportsHtml(game)}${farmsHtml(game)}${fieldsHtml(game, t)}</div>`;
        game.ui.showCustomPanel('🌾 The Harvest', html);
    },

    /** The panel's buttons: op + its arguments. */
    harvestAct(game, op, a = null, b = null, c = null, d = null) {
        const { player, world } = game;
        let res = null;
        if (op === 'rotation') res = Harvests.setRotation(player, world, a, b, c, d);
        const here = world.getTile(player.q, player.r);
        if (op === 'hire') {
            const r = here && here.settlement ? Farming.hire(world, player, here, a, world.day) : { ok: false, reason: 'Hire in a town.' };
            res = { success: r.ok, message: r.ok ? `${r.hand.name} will work your fields for ${r.hand.wage}g a day, from your purse into his own.` : r.reason };
        }
        if (op === 'dismiss') res = { success: Farming.dismiss(world, player, a), message: 'You let him go.' };
        if (op === 'barnTake') {
            const s = Farming.store(player, ...String(a).split(',').map(Number));
            const n = Farming.withdraw(player, ...String(a).split(',').map(Number), b, s ? s.goods[b] || 0 : 0);
            res = { success: n > 0, message: n > 0 ? `You take ${n} ${String(b).replace(/_/g, ' ')} from the barn.` : 'Your packs are full.' };
        }
        if (op === 'barnSell' && here && here.settlement) {
            const [hq, hr] = String(a).split(',').map(Number);
            const s = Farming.store(player, hq, hr);
            const n = Farming.withdraw(player, hq, hr, b, s ? s.goods[b] || 0 : 0);
            const sold = n > 0 ? Trading.sellGoods(player, b, n, here.settlement, world) : { success: false, reason: 'Your packs are full.' };
            // (what the market would not take goes back in the barn)
            if (n > 0 && !sold.success) { player.inventory[b] -= n; if (player.inventory[b] <= 0) delete player.inventory[b]; Farming.deposit(player, hq, hr, b, n); }
            res = { success: !!sold.success, message: sold.success ? `Sold ${n} ${String(b).replace(/_/g, ' ')} at this market.` : (sold.reason || 'The market will not take it.') };
        }
        if (op === 'mill' && here && here.settlement) {
            const [hq, hr] = String(a).split(',').map(Number);
            const m = Farming.mill(world, player, here.settlement, hq, hr);
            res = { success: m.ok, message: m.ok ? `The miller grinds ${m.grain} grain into ${m.flour} flour and keeps ${m.toll} as his toll.` : m.reason };
        }
        if (res) game.ui.showNotification('🌾 Harvest', res.message, res.success ? 'success' : 'error');
        ActionMenu.showHarvests(game, world.getTile(player.q, player.r));
    },
});
