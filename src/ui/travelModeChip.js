// ============================================
// TRAVEL MODE CHIP — on foot, riding, by cart, on the top bar
// ============================================
// A small button hung on the action points plaque under the clock
// (components/TopBar.jsx #tbTravel): the way you travel overland now
// ("🐎 Riding", "🚶 On foot", "🐴 By cart"), with the horse's state when it
// is tired or lame and a warning when the way can't carry what you hold.
// Click it (or press V on the world map) for the next way you can go
// (core/travelModes.js nextMode / setMode). The game loop calls
// updateTravelChip every frame; it touches the DOM only when what it shows
// changes. Plain DOM, no React re-render; inherits the HUD's --ui-zoom.

import { TravelModes } from '../core/travelModes.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/**
 * What the chip shows, as plain data (no DOM):
 * { visible, key, text, title, warn, next }.
 */
export function travelChipView(player) {
    if (!player || player.interregnum || player.boardedShip || (player.riverBoat && player.riverBoat.aboard) || (player.passage && player.passage.status === 'aboard')) {
        return { visible: false, key: '', text: '', title: '', warn: false, next: null };
    }
    const eff = TravelModes.effective(player);
    const cfg = eff.cfg || {};
    const fits = TravelModes.loadFits(player);
    const next = TravelModes.nextMode(player);
    const horse = player.mount ? TravelModes.horseState(player) : '';
    const name = player.mount && player.mount.name ? player.mount.name : 'your horse';
    let text = `${cfg.icon || '🚶'} ${eff.auto ? (eff.key === 'walk' ? 'On foot' : cfg.name) : cfg.name || 'On foot'}`;
    if (eff.cfg && eff.cfg.horse && (horse === 'tired' || horse === 'spent')) text += ` · ${horse}`;
    if (horse === 'lame') text += ' · lame';
    const lines = [];
    lines.push(eff.auto
        ? `You go ${eff.key === 'walk' ? 'on foot' : (cfg.short || cfg.name)} (no way chosen: on foot, the cart when the load needs it).`
        : `You go ${cfg.short || cfg.name}.`);
    if (eff.fellBack && eff.why) lines.push(`${eff.why} You walk.`);
    if (eff.key === 'ride') lines.push('Much quicker on open land and roads, a little in forest and hills; none in mountains or marsh, where you lead the horse. Rides hard tire the horse.');
    if (eff.key === 'cart') lines.push('Carries the big load. A little quicker than a laden walker on a road, slow off it; no way through mountains or marsh off the road, and fords take longer.');
    if (eff.key === 'handcart') lines.push('Pushed on foot: carries more, but slow off the road and no way through mountains.');
    if (player.mount) {
        const f = Math.round(_num(player.mount.fatigue));
        lines.push(horse === 'lame'
            ? `${name} is lame for some ${Math.round(_num(player.mount.lame))} more days: it must be led.`
            : `${name}: ${horse}${f > 0 ? ` (fatigue ${f}/100)` : ''}. Rest and feed it to restore it.`);
    }
    if (!fits.ok) lines.push(`⚠ This way carries ${Math.round(fits.max)} lb at full pace and you hold ${Math.round(fits.load)}: you are overburdened.`);
    lines.push(next ? `Click (or press V) to go ${(TravelModes.modeConfig(TravelModes.can(player, next).key) || {}).short || next}.` : 'No other way to go: a horse at a stable, a handcart or a horse cart at the market.');
    return { visible: true, key: eff.key, text, title: lines.join('\n'), warn: !fits.ok || eff.fellBack || horse === 'lame', next };
}

/** Switch to the next way the player can go. → setMode's result, or null when there is none. */
export function cycleTravelMode(game) {
    const p = game && game.player;
    if (!p) return null;
    const next = TravelModes.nextMode(p);
    if (!next) {
        if (game.ui) game.ui.showNotification('🚶 On Foot', 'You have no other way to go: buy a horse at a stable, or a handcart or horse cart at the market.', 'info');
        return null;
    }
    const r = TravelModes.setMode(p, next);
    if (game.ui) {
        if (r.success) {
            const fits = TravelModes.loadFits(p);
            game.ui.showNotification(r.text, fits.ok ? 'You travel this way now.' : `You travel this way now, overburdened: it carries ${Math.round(fits.max)} lb and you hold ${Math.round(fits.load)}.`, fits.ok ? 'info' : 'warning');
        } else game.ui.showNotification('Cannot', r.reason, 'error');
    }
    // (the reach and the hover route are worked out again)
    if (game.renderer) game.renderer.reachableHexes = null;
    game._hoverRouteKey = null;
    return r;
}

/** Refresh the chip (cheap: touches the DOM only on change). */
export function updateTravelChip(game) {
    if (typeof document === 'undefined') return;
    const chip = document.getElementById('tbTravel');
    if (!chip) return;
    if (!chip._travelBound) {
        chip._travelBound = true;
        chip.addEventListener('click', (e) => {
            e.stopPropagation();
            cycleTravelMode(chip._game);
        });
    }
    chip._game = game;
    const p = game && game.player;
    const m = p && p.mount;
    const inv = p && p.inventory;
    // (a cheap key first: the view is worked out only when something it reads has changed)
    // (load changes are caught by the once-a-second refresh)
    const pre = p ? `${p.travelMode || ''}|${m ? `${Math.round(_num(m.fatigue) / 5)}|${_num(m.lame)}|${m.name}` : '-'}|${inv ? `${_num(inv.handcart)}${_num(inv.horse_cart)}` : ''}|${p.boardedShip || ''}|${!!(p.riverBoat && p.riverBoat.aboard)}|${p.interregnum ? 1 : 0}` : 'none';
    const now = Date.now();
    if (chip._preKey === pre && now - (chip._at || 0) < 1000) return;
    chip._preKey = pre;
    chip._at = now;
    const v = travelChipView(p);
    const key = v.visible ? `${v.text}|${v.title}|${v.warn}` : 'hidden';
    if (chip._travelKey === key) return;
    chip._travelKey = key;
    const display = v.visible ? '' : 'none';
    if (chip.style.display !== display) chip.style.display = display;
    if (!v.visible) return;
    chip.title = v.title;
    if (chip.setAttribute) chip.setAttribute('aria-label', v.title.split('\n')[0]);
    chip.textContent = v.text;
    if (chip.classList) chip.classList.toggle('tb-travel--warn', v.warn);
}
