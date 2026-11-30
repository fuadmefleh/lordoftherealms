// ActionMenu — The Steward's Counsel: what deserves the player's attention
// right now (threats, opportunities, goals), read from every system by
// systems/counsel.js. Opened from the "Counsel" top tab (ui/ui/hud.js),
// which also carries the threat-count badge; the morning brief (the top
// three items as one notification on a new day) is shown by ui/game/endDay.js
// unless the "Steward's Morning Brief" setting is off.
// Each matter is one row (uiKit actRow) routed through data-am-act="counselGo"
// data-am-args='["itemId", "panel"|"map"]'.
import { ActionMenu } from './_ref.js';
import { Counsel } from '../../systems/counsel.js';
import { firstStepsResumeHtml } from '../firstStepsCard.js';
import { lede, chips, rowList, actRow, sectionHead, card } from './uiKit.js';
import { Scenarios } from '../../player/scenarios.js';
import { Parentage } from '../../player/parentage.js';
import { FirstSteps } from '../../systems/firstSteps.js';

const SEV_TONE = { critical: 'bad', warning: 'warn', notice: null, info: null };
const GROUPS = [
    { key: 'threats', title: 'Threats', icon: '⚠️', empty: 'Nothing threatens you today.' },
    { key: 'opportunities', title: 'Opportunities', icon: '✨', empty: 'No opportunity stands out.' },
    { key: 'goals', title: 'Goals', icon: '🎯', empty: 'No goal in reach.' },
];
const SHOWN_PER_GROUP = 8;

function _esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const _here = (game) => game.world.getTile(game.player.q, game.player.r);

/**
 * Action-hook panel ids (data/counsel.json rules → "panel") → how to open
 * them. `settlement: true` panels need the player standing in a settlement;
 * elsewhere the Steward points at the map instead.
 */
export const COUNSEL_PANELS = {
    holdingSieges: { label: 'Sieges', open: (g) => ActionMenu.showHoldingSiegesPanel(g) },
    royalCourt: { label: 'Court', open: (g) => ActionMenu.showRoyalCourt(g, _here(g), 'council') },
    royalFactions: { label: 'Factions', open: (g) => ActionMenu.showRoyalCourt(g, _here(g), 'vassals') },
    royalEdicts: { label: 'Edicts', open: (g) => ActionMenu.showRoyalCourt(g, _here(g), 'edicts') },
    royalVassals: { label: 'Vassals', open: (g) => ActionMenu.showRoyalCourt(g, _here(g), 'vassals') },
    realmWars: { label: 'Wars', open: (g) => ActionMenu.showRealmWarsMenu(g, _here(g)) },
    physician: { label: 'Physician', settlement: true, open: (g) => ActionMenu.showPhysicianMenu(g, _here(g)) },
    petitions: { label: 'Petitions', open: (g) => ActionMenu.showCourtPanel(g, _here(g)) },
    underworld: { label: 'Underworld', settlement: true, open: (g) => ActionMenu.showUnderworldPanel(g, _here(g)) },
    travelParty: { label: 'Party', open: (g) => ActionMenu.showTravelPartyMenu(g, _here(g)) },
    mercenaries: { label: 'Contracts', settlement: true, open: (g) => ActionMenu.showContractMenu(g, _here(g)) },
    fleet: { label: 'Fleet', open: (g) => ActionMenu.showFleetMenu(g, _here(g)) },
    rivals: { label: 'Rivals', open: (g) => ActionMenu.showRivalsPanel(g, _here(g)) },
    sagas: { label: 'Sagas', open: (g) => ActionMenu.showSagasJournal(g) },
    discoveries: { label: 'Discoveries', open: (g) => ActionMenu.showDiscoveries(g) },
    outlawLairs: { label: 'Outlaws', open: (g) => ActionMenu.showOutlawLairs(g) },
    claims: { label: 'Claims', open: (g) => ActionMenu.showClaimsPanel(g, _here(g)) },
    company: { label: 'Company', open: (g) => ActionMenu.showTradingCompany(g, _here(g)) },
    bounties: { label: 'Bounties', settlement: true, open: (g) => ActionMenu.showBountyBoardMenu(g, _here(g)) },
    house: { label: 'House', open: (g) => ActionMenu.showHousePanel(g, _here(g)) },
    patronage: { label: 'Patronage', open: (g) => ActionMenu.showPatronage(g, _here(g)) },
    bank: { label: 'Bank', open: (g) => ActionMenu.showBank(g, _here(g)) },
    underwriter: { label: 'Underwriters', open: (g) => ActionMenu.showUnderwriter(g, _here(g)) },
    bourse: { label: 'Bourse', open: (g) => ActionMenu.showBourse(g) },
    mint: { label: 'The Mint', open: (g) => ActionMenu.showMint(g) },
    crownTreasury: { label: 'Crown Treasury', open: (g) => ActionMenu.showTreasury(g) },
    estates: { label: 'Estates', open: (g, item) => ActionMenu.showEstates(g, item && item.action.q !== null ? g.world.getTile(item.action.q, item.action.r) : _here(g)) },
    puttingOut: { label: 'Putting-out', open: (g, item) => ActionMenu.showPuttingOut(g, item && item.action.q !== null ? g.world.getTile(item.action.q, item.action.r) : _here(g)) },
    merchantPrince: { label: 'Your works', open: (g) => ActionMenu.showMerchantPrince(g, _here(g), 'ledger') },
    mpWarehouse: { label: 'Store-room', open: (g) => ActionMenu.showMerchantPrince(g, _here(g), 'warehouse') },
    mpContracts: { label: 'Contracts', open: (g) => ActionMenu.showMerchantPrince(g, _here(g), 'contracts') },
    guilds: { label: 'Guildhall', open: (g) => ActionMenu.showGuildhall(g, _here(g)) },
    tradePolicy: { label: 'Trade Policy', open: (g) => ActionMenu.showTradePolicy(g) },
    laws: { label: 'Laws', open: (g) => ActionMenu.showLaws(g) },
    economy: { label: 'Economy', open: (g) => ActionMenu.showEconomy(g) },
    child: { label: 'Heir', open: (g, item) => ActionMenu.showChildPanel(g, item.action.arg) },
    abdication: { label: 'Succession', open: (g) => ActionMenu.showAbdication(g) },
    tournament: { label: 'Tournament', settlement: true, open: (g) => ActionMenu.showTournamentMenu(g, _here(g)) },
    hinterland: { label: 'Hinterland', open: (g, item) => ActionMenu.showHinterland(g, item && item.action.q !== null ? g.world.getTile(item.action.q, item.action.r) : _here(g)) },
    harvests: { label: 'Harvests', open: (g) => ActionMenu.showHarvests(g, _here(g)) },
    crises: { label: 'The Age', open: (g) => ActionMenu.showCrisesPanel(g) },
    publicWorks: { label: 'Public Works', open: (g, item) => ActionMenu.showPublicWorks(g, item && item.action.q !== null ? g.world.getTile(item.action.q, item.action.r) : _here(g)) },
    townPeople: { label: 'People', open: (g, item) => ActionMenu.showTownPeople(g, item && item.action.q !== null ? g.world.getTile(item.action.q, item.action.r) : _here(g)) },
    holding: { label: 'Holding', open: (g, item) => ActionMenu.showHoldingPanel(g, item && item.action.q !== null ? g.world.getTile(item.action.q, item.action.r) : _here(g)) },
    deeds: { label: 'Records', open: (g) => ActionMenu.showDeeds(g) },
    quests: { label: 'Quests', open: (g) => g.ui.showQuestsPanel() },
    character: { label: 'Character', open: (g) => g.ui.showCharacterPanel() },
    inventory: { label: 'Inventory', open: (g) => g.ui.showInventoryPanel() },
    treasury: { label: 'Treasury', open: (g) => g.ui.showTreasuryPanel(g.player, g.world) },
    parents: { label: 'Parents', open: (g) => ActionMenu.showParents(g) },
    counsel: { label: 'Counsel', open: (g) => ActionMenu.showCounsel(g) },
};

/**
 * The panels an origin's First Steps ask to see (systems/firstSteps.js `seen`):
 * the ActionMenu method that draws each → its COUNSEL_PANELS key. Wrapped once
 * (ui/actionMenu/index.js, after every module has added its methods), so the
 * step ticks by whichever door the player opens it.
 */
const SEEN_BY_METHOD = {
    showGuildhall: 'guilds', showEstates: 'estates', showClaimsPanel: 'claims', showRoyalCourt: 'royalCourt',
    showTreasury: 'crownTreasury', showFleetMenu: 'fleet', showUnderworldPanel: 'underworld',
    showRealmWarsMenu: 'realmWars', showPatronage: 'patronage', showContractMenu: 'mercenaries',
    showTravelPartyMenu: 'travelParty', showParents: 'parents', showHousePanel: 'house',
};

/** The action types that open those panels (the origin's first moves, pre-pinned to Best here). */
export const ACTION_OF_PANEL = {
    guilds: 'guildhall', estates: 'estates', claims: 'claims_crowns', royalCourt: 'royal_court',
    crownTreasury: 'treasury', fleet: 'manage_fleet', underworld: 'underworld', realmWars: 'realm_wars',
    patronage: 'patronage', mercenaries: 'contract', parents: 'your_parents', house: 'manage_dynasty',
    royalEdicts: 'royal_court',
};

export function trackFirstStepsPanels(target) {
    if (!target || target.__fsSeenTracked) return target;
    for (const [name, key] of Object.entries(SEEN_BY_METHOD)) {
        const fn = target[name];
        if (typeof fn !== 'function') continue;
        const wrapped = function (game, ...rest) {
            try {
                if (game && game.player) FirstSteps.markSeen(game.player, key, game.world);
            } catch (e) {
                /* the guide never stops a panel opening */
            }
            return fn.call(this, game, ...rest);
        };
        // (keep what panelRefresh's wrapper marked)
        if (fn.__tracked) wrapped.__tracked = fn.__tracked;
        target[name] = wrapped;
    }
    Object.defineProperty(target, '__fsSeenTracked', { value: true });
    return target;
}

/**
 * A child under its parents' roof (player/parentage.js): their duties are the
 * day's real agenda, so the Counsel names the next one (UI-side: systems may
 * not read the player layer). Returns an actRow or null.
 */
function _parentsRow(game) {
    const pa = game.player && game.player.parentage;
    if (!pa || !pa.active || pa.pending) return null;
    let due = [];
    try {
        due = Parentage.dutiesDue(game.player, game.world).filter(d => d.active).sort((a, b) => a.dueIn - b.dueIn);
    } catch (e) {
        due = [];
    }
    const d = due[0];
    const when = !d ? '' : d.overdue ? 'overdue: they will notice tonight' : d.dueIn <= 0 ? 'due today' : `due in ${d.dueIn} day${d.dueIn === 1 ? '' : 's'}`;
    return actRow({
        icon: '🏡',
        name: d ? _esc(`Your parents expect: ${d.label} (${when})`) : 'Your parents: their rules and your duties',
        desc: _esc(`Trust ${Math.round(pa.trust || 0)}: earn it and they loosen their rules · done at home`),
        side: 'Parents ›',
        tone: d && (d.overdue || d.dueIn <= 0) ? 'warn' : null,
        act: 'counselOpen',
        args: ['parents'],
    });
}

function _focus(game, q, r) {
    if (!game.renderer || !game.camera || typeof game.renderer.getHexPixelPos !== 'function') return;
    const pos = game.renderer.getHexPixelPos(q, r);
    if (!pos || !game.camera.centerOn) return;
    game.camera.following = false; // look there, not back at the player
    game.camera.centerOn(pos.x, pos.y);
}

/**
 * One matter as a row in the panels' voice: clicking it opens the panel that
 * deals with it (or, with no panel, shows its place on the map); the side
 * says where it leads. Severity tints the side column.
 */
function _itemRow(item) {
    const panel = item.action.panel && COUNSEL_PANELS[item.action.panel];
    const hasHex = item.action.q !== null && item.action.r !== null;
    const mode = panel ? 'panel' : hasHex ? 'map' : null;
    const side = panel ? `${_esc(panel.label)} ›` : hasHex ? '📍 Map' : '';
    return actRow({
        icon: _esc(item.icon),
        name: _esc(item.text),
        side,
        tone: SEV_TONE[item.severity],
        act: mode ? 'counselGo' : null,
        args: mode ? [item.id, mode] : null,
        title: panel && hasHex ? 'Opens its panel (the place is marked on your map when it needs a visit)' : '',
    });
}

const _badgeScanAt = new WeakMap();
// How often the badge re-reads the matters afresh (ms), and the re-read waiting for an idle moment
const BADGE_FRESH_MS = 2500;
let _badgeIdle = null;

const _idle = (fn) => {
    if (typeof requestIdleCallback === 'function') return requestIdleCallback(fn, { timeout: 1500 });
    return setTimeout(fn, 0);
};

/** Put the count on the badge (only what changed: a write restyles the top bar). */
function _paintBadge(el, s) {
    const n = s ? s.threats.length : 0;
    const worst = n ? s.threats[0].severity : 'info';
    const text = n > 9 ? '9+' : String(n);
    const display = n > 0 ? 'inline-block' : 'none';
    const bg = worst === 'critical' ? '#c0392b' : '#b7791f';
    if (el.textContent !== text) el.textContent = text;
    if (el._shown !== display) { el._shown = display; el.style.display = display; }
    if (el._bg !== bg) { el._bg = bg; el.style.background = bg; }
}

/** Refresh the threat-count badge on the Counsel top tab (called from updateStats). */
export function updateCounselBadge(game) {
    if (typeof document === 'undefined' || !game || !game.player) return;
    const el = document.getElementById('counselBadge');
    if (!el) return;
    let s = null;
    try {
        // The day memo goes stale as soon as the player acts; re-read (light rules
        // only) every couple of seconds so the badge follows what just happened —
        // when the page is next idle, not in the frame being drawn (a fresh read is
        // milliseconds, and the HUD refreshing twice a second hitched the map)
        const player = game.player;
        const now = Date.now();
        if (!(now - (_badgeScanAt.get(player) || 0) < BADGE_FRESH_MS) && !_badgeIdle) {
            _badgeScanAt.set(player, now);
            _badgeIdle = _idle(() => {
                _badgeIdle = null;
                try {
                    if (game.player !== player) return;
                    const fresh = Counsel.scan(player, game.world, { fresh: true });
                    const b = document.getElementById('counselBadge');
                    if (b) _paintBadge(b, fresh);
                } catch { /* the badge keeps its count */ }
            });
        }
        s = Counsel.scan(player, game.world, { fresh: false });
    } catch (e) {
        s = null;
    }
    _paintBadge(el, s);
}

/** The morning brief: one notification with the top three items (new days only). */
export function showMorningBrief(game) {
    if (!game || !game.ui || game.ui._morningBrief === false) return;
    let top = [];
    try {
        top = Counsel.brief(game.player, game.world);
    } catch (e) {
        top = [];
    }
    if (!top.length) return;
    // showNotification renders HTML: escape each line, one per row
    const text = top.map(i => `${_esc(i.icon)} ${_esc(i.text)}`).join('<br>');
    const worst = top.some(i => i.severity === 'critical') ? 'warning' : 'info';
    game.ui.showNotification('🗝️ The Steward\'s Brief', text, worst);
}

Object.assign(ActionMenu, {
    /** The Counsel panel: the top items per group, each a row that acts. */
    showCounsel(game) {
        const s = Counsel.scan(game.player, game.world, { fresh: true });
        let html = lede('Your steward weighs every matter of the realm and household, and sets the most pressing before you. Click a matter to deal with it.');
        html += chips(GROUPS.map(g => { const n = (s[g.key] || []).length; return [g.icon, g.title, n, !n ? 'dim' : g.key === 'threats' ? 'gold' : '']; }));
        // Born to a Family: what the parents expect comes first
        const kid = _parentsRow(game);
        if (kid) html += rowList([kid], '🏡 At Home');
        for (const g of GROUPS) {
            const list = s[g.key] || [];
            if (!list.length) {
                html += sectionHead(`${g.icon} ${g.title}`) + `<div class="pk-row-desc" style="padding:2px 4px 6px;">${g.empty}</div>`;
                continue;
            }
            const rows = list.slice(0, SHOWN_PER_GROUP).map(_itemRow);
            if (list.length > SHOWN_PER_GROUP) rows.push(actRow({ icon: '…', name: `${list.length - SHOWN_PER_GROUP} lesser matters`, desc: 'Deal with the pressing ones first' }));
            html += rowList(rows, `${g.icon} ${g.title}`);
        }
        // A skipped (or switched-off) First Steps guidance is taken up again here (ui/firstStepsCard.js)
        html += firstStepsResumeHtml(game.player);
        game.ui.showCustomPanel('🗝️ The Steward\'s Counsel', html);
    },

    /** Open one of COUNSEL_PANELS by its key (the origin's first moves, the parents' row). */
    counselOpen(game, key) {
        const panel = COUNSEL_PANELS[key];
        if (!panel) return;
        const here = _here(game);
        if (panel.settlement && !(here && here.settlement)) {
            game.ui.showNotification('🗝️ Counsel', 'That is done in a town: walk into one first.', 'info');
            return;
        }
        FirstSteps.markSeen(game.player, key, game.world);
        try {
            panel.open(game, null);
        } catch (e) {
            console.warn('[Counsel] panel failed', key, e);
        }
    },

    /**
     * The origin's start (player/scenarios.js): its welcome in full, kept on screen
     * (a toast showed two lines and went), and its first moves as rows that open the
     * panel each names (data/scenarios.json origins[id].firstMoves → COUNSEL_PANELS).
     */
    showOriginStart(game, welcome = null) {
        const sc = game.player && game.player.scenario;
        const o = sc ? Scenarios.origin(sc.id) : null;
        if (!o) return false;
        const text = welcome || o.welcome || '';
        let html = text ? card(`<div style="font-size:12.5px; line-height:1.5;">${text}</div>`, { icon: o.icon || '📜', title: _esc(o.name || 'Your start') }) : '';
        const moves = (Array.isArray(o.firstMoves) ? o.firstMoves : []).filter(m => m && COUNSEL_PANELS[m.open]);
        const rows = moves.map(m => actRow({
            icon: _esc(m.icon || '➡️'), name: _esc(m.name), desc: _esc(m.desc || ''),
            side: `${_esc(COUNSEL_PANELS[m.open].label)} ›`, act: 'counselOpen', args: [m.open],
        }));
        // The origin's own short guide (systems/firstSteps.js originSteps), when it is not on yet
        if (FirstSteps.canResume(game.player) && FirstSteps.originSteps(sc.id).length) {
            const n = FirstSteps.originSteps(sc.id).length;
            rows.push(actRow({ icon: '📜', name: 'Guide me: First Steps', desc: `${n} short steps for your start, on the right of the screen`, side: 'Guide ›', attrs: 'data-fs-act="resume"' }));
        }
        rows.push(actRow({ icon: '🗝️', name: 'Ask the Steward', desc: 'The Counsel tab on the top bar names what needs you each day', side: 'Counsel ›', act: 'counselOpen', args: ['counsel'] }));
        rows.push(actRow({ icon: '🧭', name: 'Look around first', desc: 'Close this; click your own hex for everything you can do here', side: '', act: 'closePanelAndRefresh' }));
        html += rowList(rows, 'Where to begin');
        game.ui.showCustomPanel(`${o.icon || ''} Your Start`.trim(), html);
        return true;
    },

    /** A Counsel row: open the item's panel, or focus its hex on the map. */
    counselGo(game, itemId, mode = 'panel') {
        const s = Counsel.scan(game.player, game.world);
        const item = s.items.find(i => i.id === itemId);
        if (!item) {
            game.ui.showNotification('🗝️ Counsel', 'That matter has passed.', 'info');
            ActionMenu.showCounsel(game);
            return;
        }
        const { q, r } = item.action;
        const hasHex = q !== null && r !== null;
        const panel = item.action.panel && COUNSEL_PANELS[item.action.panel];
        if (mode === 'map' || !panel) {
            if (hasHex) {
                if (typeof ActionMenu.closePanel === 'function') ActionMenu.closePanel(game);
                _focus(game, q, r);
            }
            return;
        }
        const here = _here(game);
        if (panel.settlement && !(here && here.settlement)) {
            game.ui.showNotification('🗝️ Counsel', hasHex ? 'That is dealt with in a town. The Steward marks the place on your map.' : 'That is dealt with in a town.', 'info');
            if (hasHex) _focus(game, q, r);
            return;
        }
        try {
            panel.open(game, item);
        } catch (e) {
            console.warn('[Counsel] panel failed', item.action.panel, e);
            if (hasHex) _focus(game, q, r);
        }
    },
});
