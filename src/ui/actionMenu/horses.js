// ActionMenu — your horses and your husbandry (systems/horses.js, husbandry.js, horseRaces.js).
//   showHorses(game, herdKey?, horseId?, msg?)   every horse of yours as itself: blood, schooling, body,
//                                                 its pedigree; train, shoe, treat, saddle, geld, name a sire,
//                                                 stock the oats; the race meets near you (enter, stake)
//   horseAct(game, op, ...args)                  every button of it
//   showHusbandry(game, msg?)                    the herds' grass, young to come, sickness, herdsmen, the road
//                                                 to market, the dairy, and the year's ledger
//   husbandryAct(game, op, ...args)              every button of it
// Opened from your herds' panel and your stable's. In the action menu's voice (uiKit.js).
import { ActionMenu } from './_ref.js';
import { Livestock } from '../../systems/livestock.js';
import { Horses } from '../../systems/horses.js';
import { Husbandry } from '../../systems/husbandry.js';
import { HorseRaces } from '../../systems/horseRaces.js';
import { Hex } from '../../core/hex.js';
import { Utils } from '../../core/utils.js';
import { esc, lede, chips, purse, rowList, card, price, sectionHead, BTN_PLAIN, BTN_GOLD, kv } from './uiKit.js';

const NOTE = 'font-size: 11px; color: var(--text-secondary);';
const _n = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function btn(method, label, args, style = BTN_PLAIN, title = '') {
    return `<button data-am-act="${method}" data-am-args='${esc(JSON.stringify(args))}' style="${style}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
}

function message(m) {
    return m ? card(esc(m.text), { tone: m.ok ? 'good' : 'bad' }) : '';
}

function here(game, herd) {
    const p = herd.place || {};
    return Hex.distance(game.player.q, game.player.r, p.q, p.r) <= 1;
}

function findHorse(player, id) {
    for (const herd of Livestock.state(player).herds) {
        const a = herd.animals.find(x => x.id === id && x.sp === 'horse');
        if (a) return { herd, a };
    }
    return null;
}

function traitLine(a) {
    const t = a.tr || {};
    const f = (v) => (_n(v, 1)).toFixed(2);
    return `Speed ${f(t.speed)} · Stamina ${f(t.stamina)} · Carries ${f(t.carry)} · Size ${f(t.size)} · Temper ${Math.round(_n(t.temper, 0.6) * 100)}%`;
}

function ageText(a) {
    const y = Math.floor(_n(a.age) / 120);
    return y < 1 ? `${Math.max(0, Math.floor(_n(a.age) / 30))} months` : `${y} year${y === 1 ? '' : 's'}`;
}

function kind(a) {
    const young = Livestock.isYoung(a);
    return a.sex === 'm' ? (young ? 'colt' : a.gelded ? 'gelding' : 'stallion') : (young ? 'filly' : 'mare');
}

function states(a, day) {
    const out = [];
    if (a.inFoal) out.push(`in foal (due in ${Math.max(0, Math.round(_n(a.inFoal.due) - day))} days)`);
    if (_n(a.lame) > 0) out.push(`lame ${a.lame}d`);
    if (a.ill) out.push('colic');
    if (a.sick) out.push('sick');
    if (_n(a.fat) > 40) out.push('tired');
    if (_n(a.hoof) > 60) out.push('hooves worn');
    return out;
}

Object.assign(ActionMenu, {
    showHorses(game, herdKey = null, horseId = null, msg = null) {
        const { world, player } = game;
        const day = _n(world.day);
        if (player.mount && player.mount.horse) Horses.syncMount(player);
        let html = '<div style="font-size:12px;">' + message(msg);
        // ── one horse ──
        const got = horseId ? findHorse(player, horseId) : null;
        const mountOnly = horseId === 'mount' && player.mount && player.mount.horse;
        if (got || mountOnly) {
            const a = Horses.ensure(got ? got.a : player.mount.horse);
            const herd = got ? got.herd : null;
            const near = herd ? here(game, herd) : true;
            html += chips([purse(player.gold), { icon: '🐎', label: a.name, value: Horses.grade(a) }, { icon: '✨', label: 'Worth', value: `×${_n(a.worth, 1).toFixed(2)}` }]);
            html += lede(`${esc(a.name)}, a ${esc(a.coat || '')} ${kind(a)} of ${ageText(a)}. ${esc(traitLine(a))}. `
                + (a.sireName || a.damName ? `By ${esc(a.sireName || 'unknown')} out of ${esc(a.damName || 'unknown')}${a.line ? `, the ${esc(a.line)} line, generation ${_n(a.gen)}` : ''}. ` : 'Of unknown stock. ')
                + (_n(a.runs) ? `${a.wins || 0} wins in ${a.runs} races. ` : '') + (states(a, day).length ? `Now: ${esc(states(a, day).join(', '))}.` : 'Sound.'));
            const sk = a.skill || {};
            html += rowList(Object.entries(Horses.config().disciplines || {}).map(([id, D]) => {
                const cur = Math.round(_n(sk[id]));
                const why = herd ? (near ? Horses.unfit(a, day) : 'Go to where it is kept.') : 'Stable it first.';
                return {
                    icon: D.icon, name: `${esc(D.name)} <small>${cur}/100</small>`, desc: esc(D.desc),
                    side: why ? '' : '<span style="font-size:10px;">school</span>', act: why ? null : 'horseAct', args: why ? null : ['train', herd.key, a.id, id], off: !!why, why: esc(why),
                };
            }), 'Schooling (an oats ration and a tired horse a lesson)');
            const care = [];
            if (herd) {
                care.push({ icon: '🔨', name: 'Have it shod', desc: `Hoof wear ${Math.round(_n(a.hoof))}/100: the town's farrier, paid into his purse`, side: price(_n((Horses.config().care || {}).shoeFee, 1.2), true), act: near ? 'horseAct' : null, args: ['shoe', herd.key, a.id], off: !near, why: 'Go there.' });
                if (a.ill || _n(a.lame) > 0) care.push({ icon: '🩹', name: 'Treat it', desc: a.ill ? 'Colic: walk it out, dose it' : 'A poultice for the hoof', side: price(_n((Horses.config().care || {}).treatFee, 3), true), act: near ? 'horseAct' : null, args: ['treat', herd.key, a.id], off: !near, why: 'Go there.' });
                if (!Livestock.isYoung(a) && !a.sick && !a.ill && !a.inFoal && !(_n(a.lame) > 0) && !player.mount) care.push({ icon: '🏇', name: 'Saddle it', desc: 'Ride it as your mount', act: near ? 'horseAct' : null, args: ['ride', herd.key, a.id], off: !near, why: 'Go there.' });
                if (a.sex === 'm' && !a.gelded && !Livestock.isYoung(a)) {
                    care.push({ icon: herd.sire === a.id ? '⭐' : '🧬', name: herd.sire === a.id ? 'Your chosen sire' : 'Name as sire', desc: 'The stallion put to the mares of this herd (else the best one)', act: 'horseAct', args: ['sire', herd.key, herd.sire === a.id ? '' : a.id] });
                    care.push({ icon: '✂️', name: 'Geld', desc: 'Calmer, and never a sire', act: near ? 'horseAct' : null, args: ['geld', herd.key, a.id], off: !near, why: 'Go there.' });
                }
            } else if (player.mount) {
                care.push({ icon: '🐴', name: 'Turn it out', desc: 'Stable it at a place of yours here (Your Herds)', act: 'showHerds', args: [] });
            }
            html += rowList(care, 'Care');
            // the race meets
            const meets = HorseRaces.near(world, player, null, 3).filter(m => m.open && m.dist <= 1);
            const runnable = !Horses.unfit(a, day);
            html += rowList(meets.map(m => ({
                icon: '🏁', name: `${esc(m.s.name)}: a meet in ${m.inDays} day${m.inDays === 1 ? '' : 's'}`,
                desc: `${esc((HorseRaces.config().kinds[m.md.kind] || {}).name || 'a course')}; entry ${Utils.formatGold(m.fee)}g into the pot`,
                side: m.mine.length ? '<span style="color:#8fd18a;">entered</span>' : price(m.fee, player.gold >= m.fee),
                act: !m.mine.length && runnable ? 'horseAct' : null, args: [herd ? 'enter' : 'enterMount', `${m.s.q},${m.s.r}`, a.id], off: !!m.mine.length || !runnable,
                why: m.mine.length ? 'You have a horse entered.' : esc(Horses.unfit(a, day)),
            })), meets.length ? 'Race meets' : '');
            html += `<div style="margin-top:8px;">${btn('showHorses', '‹ Your horses', [])}</div></div>`;
            game.ui.showCustomPanel(`🐎 ${esc(a.name)}`, html);
            return;
        }
        // ── the list ──
        const herds = Livestock.state(player).herds.filter(h => h.animals.some(a => a.sp === 'horse'));
        const total = herds.reduce((n, h) => n + h.animals.filter(a => a.sp === 'horse').length, 0) + (player.mount ? 1 : 0);
        html += chips([purse(player.gold), { icon: '🐎', label: 'Horses', value: total }, player.mount ? { icon: '🏇', label: 'Riding', value: esc(player.mount.name) } : null]);
        html += lede('Each horse is itself: its blood (a foal takes after its sire and dam, with now and then a change of its own), its schooling, its hooves and its health. Breed the best to the best; school them; shoe them; run them at the meets. Oats for a working horse come from the herd\'s bin (grain from your packs) or the town\'s store.');
        if (player.mount && player.mount.horse) {
            const a = Horses.ensure(player.mount.horse);
            html += rowList([{ icon: '🏇', name: `${esc(a.name)} <small>(your mount)</small>`, desc: esc(traitLine(a)), side: `pace ×${_n(player.mount.pace, 1).toFixed(2)}`, act: 'showHorses', args: [null, 'mount'] }], 'Under you');
        }
        if (!herds.length && !player.mount) html += lede('You keep no horses. Buy them at a livestock market, or build a Stable or a Horse Ranch.');
        for (const herd of herds) {
            const pl = Livestock.placeOf(world, player, herd.key);
            const horses = herd.animals.filter(a => a.sp === 'horse').map(Horses.ensure).sort((x, y) => _n(y.worth, 1) - _n(x.worth, 1));
            html += rowList(horses.map(a => ({
                icon: a.sex === 'm' ? '🐎' : '🐴', name: `${esc(a.name)} <small>${esc(kind(a))}, ${esc(a.coat || '')}, ${esc(ageText(a))}</small>`,
                desc: esc(states(a, day).join(' · ') || traitLine(a)),
                side: `×${_n(a.worth, 1).toFixed(2)}`, act: 'showHorses', args: [herd.key, a.id], tone: a.ill || _n(a.lame) > 0 ? 'bad' : '',
            })), `${esc(pl ? pl.name : 'Kept')} ${herd.sire ? `<small>(sire: ${esc((herd.animals.find(x => x.id === herd.sire) || {}).name || '—')})</small>` : ''}`);
            const bin = _n(herd.bin && herd.bin.oats);
            html += `<div style="${NOTE} margin:2px 0 6px;">Oats in the bin: ${Math.floor(bin)}. ${here(game, herd) ? btn('horseAct', 'Pour in grain from your packs', ['oats', herd.key], BTN_PLAIN, 'Up to the bin\'s limit') : 'Go there to stock it.'}</div>`;
        }
        // the meets
        const meets = HorseRaces.near(world, player, null, 6);
        if (meets.length) {
            html += sectionHead('Race meets nearby');
            for (const m of meets.slice(0, 4)) {
                html += card(`<div style="${NOTE}">${m.inDays === 0 ? 'Today' : `In ${m.inDays} days`} · ${esc((HorseRaces.config().kinds[m.md.kind] || {}).name || 'a course')} · entry ${Utils.formatGold(m.fee)}g · ${m.dist <= 1 ? 'you are here' : `${m.dist} hexes off`}</div>`
                    + (m.mine.length ? `<div>Entered: ${m.mine.map(e => esc(e.name)).join(', ')}</div>` : '')
                    + (m.open && m.dist <= 1 ? runnersHtml(game, m) : (m.open ? '' : `<div style="${NOTE}">Entries open ${HorseRaces.config().noticeDays || 4} days before.</div>`)),
                { title: esc(m.s.name), icon: '🏁' });
            }
        }
        html += `<div style="margin-top:8px;">${btn('showHusbandry', 'Husbandry ›', [], BTN_GOLD)} ${btn('showHerds', 'Your herds', [])} ${btn('closePanel', 'Close', [])}</div></div>`;
        game.ui.showCustomPanel('🐎 Your Horses', html);
    },

    horseAct(game, op, a1, a2, a3) {
        const { world, player } = game;
        const found = a2 ? findHorse(player, a2) : null;
        const herd = found ? found.herd : (a1 ? Livestock.herd(player, a1) : null);
        const a = found ? found.a : null;
        const pl = herd ? Livestock.placeOf(world, player, herd.key) : null;
        let res = { success: false, reason: 'It is not there.' };
        const day = _n(world.day);
        const needHere = () => (herd && !here(game, herd) ? { success: false, reason: 'Go to where it is kept.' } : null);
        switch (op) {
            case 'train': {
                res = needHere() || (a && pl ? Horses.train(world, player, herd, pl, a, a3, 1 + _n(player.skills && player.skills.leadership) * 0.3) : res);
                break;
            }
            case 'shoe': res = needHere() || (a && pl ? Horses.shoe(world, player, herd, pl, a) : res); break;
            case 'treat': res = needHere() || (a && pl ? Horses.treat(world, player, herd, pl, a) : res); break;
            case 'geld': res = needHere() || (a ? Horses.geld(a) : res); break;
            case 'sire': res = Husbandry.setSire(player, a1, a2 || null); break;
            case 'oats': res = needHere() || Horses.stockOats(player, herd, 20); break;
            case 'ride': {
                res = needHere() || Livestock.ride(world, player, a1, a2);
                if (res.success) { Horses.syncMount(player); if (game.ui.updateStats) game.ui.updateStats(player, world); }
                ActionMenu.showHorses(game, null, null, { ok: !!res.success, text: res.success ? res.text : res.reason });
                return;
            }
            case 'enter': case 'enterMount': {
                const [q, r] = String(a1).split(',').map(Number);
                const t = world.getTile(q, r);
                const ref = op === 'enterMount' ? { mount: true } : { horseId: a2 };
                res = t && t.settlement ? HorseRaces.enter(world, player, t.settlement, ref) : res;
                if (res.success && game.ui.updateStats) game.ui.updateStats(player, world);
                ActionMenu.showHorses(game, op === 'enter' ? (found && found.herd.key) : null, op === 'enter' ? a2 : 'mount', { ok: !!res.success, text: res.success ? res.text : res.reason });
                return;
            }
            case 'bet': {
                const [q, r] = String(a1).split(',').map(Number);
                const t = world.getTile(q, r);
                res = t && t.settlement ? HorseRaces.bet(world, player, t.settlement, a2, Number(a3) || 5) : res;
                if (res.success && game.ui.updateStats) game.ui.updateStats(player, world);
                ActionMenu.showHorses(game, null, null, { ok: !!res.success, text: res.success ? res.text : res.reason });
                return;
            }
            default: return;
        }
        if (res.success) Horses.refresh(a || {});
        if (res.success && game.ui.updateStats) game.ui.updateStats(player, world);
        const open = op === 'oats' || op === 'sire' ? null : a2;
        ActionMenu.showHorses(game, open ? (herd && herd.key) : null, open || null, { ok: !!res.success, text: res.success ? res.text : res.reason });
        void day;
    },

    showHusbandry(game, msg = null) {
        const { world, player } = game;
        const day = _n(world.day);
        const view = Husbandry.herdView(world, player);
        const L = Husbandry.ledger(player);
        let html = '<div style="font-size:12px;">' + message(msg);
        html += chips([purse(player.gold), { icon: '🐾', label: 'Herds', value: view.length }, { icon: '🧑‍🌾', label: 'Herdsmen', value: view.filter(v => v.herdsman).length }]);
        // ── the ledger ──
        const names = { sales: 'Sales at market', purchases: 'Beasts bought', fodder: 'Fodder', oats: 'Oats', wages: 'Herdsmen\'s wages', farrier: 'Farrier', treatment: 'Healer', droving: 'Drovers', prizes: 'Prizes', entries: 'Entry fees', winnings: 'Winning stakes', stakes: 'Stakes' };
        const money = (f) => Object.entries(f).filter(([k]) => !k.startsWith('#')).sort((x, y) => y[1] - x[1]);
        const rows = money(L.flow).map(([k, v]) => ({ icon: v >= 0 ? '📈' : '📉', name: esc(names[k] || k), side: `<span style="color:${v >= 0 ? '#8fd18a' : '#e0a090'};">${v >= 0 ? '+' : ''}${Utils.formatGold(v)}g</span>` }));
        const counts = Object.entries(L.flow).filter(([k]) => k.startsWith('#')).map(([k, v]) => `${esc(k.slice(1))} ${v}`).join(' · ');
        html += rowList(rows, `The year's books: ${L.net >= 0 ? '+' : ''}${Utils.formatGold(L.net)}g <small>(last year ${L.prevNet >= 0 ? '+' : ''}${Utils.formatGold(L.prevNet)}g)</small>`);
        if (counts) html += `<div style="${NOTE}">${counts}</div>`;
        // ── each herd ──
        for (const v of view) {
            const herd = v.herd;
            const near = Hex.distance(player.q, player.r, v.pl.q, v.pl.r) <= 1;
            let body = '';
            if (v.pasture) {
                const g = v.pasture;
                body += kv('Grass', `${g.used} room kept on ${g.cap} of pasture (${g.terrain}) · range ${Math.round(_n(herd.range, 1) * 100)}%${g.load > 1 ? ' <b style="color:#e0a090;">overgrazed</b>' : ''}`);
            }
            if (v.expecting.length) body += kv('Young to come', v.expecting.slice(0, 4).map(e => `${esc(e.a.name || Livestock.headName(e.a))} (${Math.max(0, Math.round(e.due - day))}d)`).join(', ') + (v.expecting.length > 4 ? ` +${v.expecting.length - 4}` : ''));
            for (const [id, o] of Object.entries(v.ailing)) {
                body += `<div style="margin:3px 0;">🤒 ${esc(o.name)}: ${o.n} sick ${btn('husbandryAct', `Treat (${Utils.formatGold(_n(((Husbandry.config().diseases || {})[id] || {}).cure, 0.5) * o.n)}g)`, ['treat', v.key, id], BTN_PLAIN, 'The town\'s healer, paid into his purse')}</div>`;
            }
            // the herdsman
            if (herd.herdsman) {
                const hm = herd.herdsman;
                body += `<div style="margin:3px 0;">🧑‍🌾 ${esc(hm.name)} tends them (${Utils.formatGold(hm.wage)}g a day). ${btn('husbandryAct', 'Dismiss', ['dismiss', v.key])}`
                    + (herd.animals.some(a => a.sp === 'horse') ? ` School a horse a day in: ${['', ...Object.keys(Horses.config().disciplines || {})].map(d => btn('husbandryAct', d ? esc(Horses.config().disciplines[d].name) : 'none', ['drill', v.key, d], hm.drill === d || (!hm.drill && !d) ? BTN_GOLD : BTN_PLAIN)).join('')}` : '') + '</div>';
            } else {
                const c = Husbandry.candidates(world, player, v.key).slice(0, 3);
                if (c.length) body += rowList(c.map(x => ({ icon: '🧑‍🌾', name: esc(x.name), desc: `${esc(x.job)} · skill ${x.skill.toFixed(2)}: guards the herd, eases sickness and birth${herd.animals.some(a => a.sp === 'horse') ? ', schools horses' : ''}`, side: `${Utils.formatGold(x.wage)}g/day`, act: 'husbandryAct', args: ['hire', v.key, x.p.id] })), 'Hire a herdsman');
            }
            const milk = Math.floor(_n(herd.store && herd.store.milk));
            if (milk >= 3) body += `<div style="margin:3px 0;">🥛 ${milk} milk in the store: ${near ? Object.entries(Husbandry.config().dairy || {}).map(([k, R]) => btn('husbandryAct', `Make ${esc(R.name)} (${R.milk} milk)`, ['dairy', v.key, k])).join('') : '<span style="' + NOTE + '">go there to work the dairy</span>'}</div>`;
            // the road to market
            const markets = marketsFor(game, v);
            if (markets.length) {
                const sp = {};
                for (const a of herd.animals) { if (!Livestock.isYoung(a) && !a.inFoal) sp[a.sp] = (sp[a.sp] || 0) + 1; }
                const rows2 = [];
                for (const m of markets) for (const [id, n] of Object.entries(sp)) {
                    if (n < 2 || id === 'horse') continue;
                    const s = Livestock.species(id);
                    const p = Livestock.unitSellPrice(world, m.s, id, 3, 4, null, m.tile);
                    rows2.push({ icon: s.icon || '🐾', name: `Drive ${esc(String(s.plural || s.name).toLowerCase())} to ${esc(m.s.name)}`, desc: `${m.d} hexes: ~${Utils.formatGold(Math.round(p * (1 - Math.min(0.15, 0.012 * m.d))))}g a head, less the drovers' fee`, side: '1 head ›', act: 'husbandryAct', args: ['drove', v.key, `${m.s.q},${m.s.r}`, id] });
                }
                if (rows2.length) body += rowList(rows2.slice(0, 6), 'To market');
            }
            html += card(body || `<div style="${NOTE}">Nothing to tend.</div>`, { title: `${esc(v.name)} <small>${v.herd.animals.length} head</small>`, icon: '🌾' });
        }
        if (!view.length) html += lede('You keep no herds yet. Buy beasts at a livestock market.');
        html += `<div style="margin-top:8px;">${btn('showHorses', '‹ Your horses', [])} ${btn('showHerds', 'Your herds', [])} ${btn('closePanel', 'Close', [])}</div></div>`;
        game.ui.showCustomPanel('🌾 Husbandry', html);
    },

    husbandryAct(game, op, a1, a2, a3) {
        const { world, player } = game;
        let res = { success: false, reason: 'Nothing to do.' };
        switch (op) {
            case 'hire': res = Husbandry.hire(world, player, a1, a2); break;
            case 'dismiss': res = Husbandry.dismiss(world, player, a1); break;
            case 'drill': res = Husbandry.setDrill(player, a1, a2); break;
            case 'treat': res = Husbandry.treatHerd(world, player, a1, a2); break;
            case 'dairy': res = Husbandry.dairy(world, player, a1, a2); break;
            case 'drove': {
                const [q, r] = String(a2).split(',').map(Number);
                const t = world.getTile(q, r);
                res = t && t.settlement ? Husbandry.drove(world, player, a1, t.settlement, a3, 1) : res;
                break;
            }
            default: return;
        }
        if (res.success && game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showHusbandry(game, { ok: !!res.success, text: res.success ? res.text : res.reason });
    },
});

/** The markets a herd could be driven to: the two nearest towns that keep a livestock market, 2+ hexes off. */
function marketsFor(game, v) {
    const { world } = game;
    const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
    const max = _n((Livestock.config().market || {}).droveMax, 12);
    const out = [];
    for (const s of views) {
        const d = Hex.distance(v.pl.q, v.pl.r, s.q, s.r);
        if (d < 2 || d > max) continue;
        const tile = world.getTile(s.q, s.r);
        if (!tile || !tile.settlement || !Livestock.market(world, tile.settlement, tile).length) continue;
        out.push({ s: tile.settlement, tile, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, 2);
}

/** The runners and, where gaming is lawful, the stakes. */
function runnersHtml(game, m) {
    const { world, player } = game;
    const runners = HorseRaces.runners(world, player, m.s, m.md);
    const ok = HorseRaces.bettingOk(world, m.s);
    let html = `<div style="${NOTE} margin-top:4px;">${esc(ok.legal ? 'The book is open: a win stake, paid out of the town\'s purse.' : ok.why)}</div>`;
    html += rowList(runners.slice(0, 9).map(r => ({
        icon: r.mine ? '⭐' : '🏇', name: `${esc(r.name)} <small>${r.mine ? '(yours)' : esc(r.owner)}</small>`, desc: `strength ${r.strength.toFixed(2)} · ${Math.round(r.chance * 100)}% to win`,
        side: ok.legal ? `${r.odds.toFixed(1)}–1` : '',
    })));
    if (ok.legal) {
        for (const r of runners.slice(0, 3)) html += btn('horseAct', `5g on ${esc(r.name)}`, ['bet', `${m.s.q},${m.s.r}`, r.id, 5]);
    }
    return html;
}
