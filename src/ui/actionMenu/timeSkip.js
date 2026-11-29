// ActionMenu — ⏳ Pass the Time: wait a day, three, a week, a fortnight, a
// month or until the season turns; the progress bar while the days pass (Stop
// / Escape); and the digest after ("While the days passed…"). The skip itself
// is ui/timeSkip.js — each day the real End Turn (ui/game/endDay.js).
//
// Openers: ActionMenu.showWaitMenu(game) — the top bar's ⏳ (#btnWait), the
// 'pass_time' action (Camp & Wilds / Hearth), Shift+Enter skips a week at
// once (ActionMenu.waitDays(game, 7)). `installTimeSkipControls(game)` wires
// the button and the keys (from ui/ui/hud.js).
import { ActionMenu } from './_ref.js';
import { TimeSkip, SKIP_CHOICES } from '../timeSkip.js';
import { Afterlife } from '../../player/afterlife.js';
import { Seasons } from '../../world/seasons.js';
import { StandingOrders } from '../../player/standingOrders.js';
import { Crafting } from '../../player/crafting.js';
import { EveningCompany } from '../../player/eveningCompany.js';
import { showMorningBrief } from './counsel.js';
import { esc, lede, chips, rowList, card, price, sectionHead, more, BTN_GOLD, BTN_PLAIN } from './uiKit.js';
import { Utils } from '../../core/utils.js';
import { InnerMap } from '../../world/innerMap.js';
import { DayClock } from '../game/dayClock.js';

/** "3:30 PM" for an hour of the day with its minutes. */
function _clock(h) {
    const hh = Math.floor(h) % 24, mm = Math.floor((h - Math.floor(h)) * 60);
    const ap = hh < 12 ? 'AM' : 'PM', h12 = hh % 12 === 0 ? 12 : hh % 12;
    return `${h12}:${mm < 10 ? '0' : ''}${mm} ${ap}`;
}

/** The hours you can wait today: a few, or until a time of day — never past midnight (the day ends by End Turn). */
function _hourChoices() {
    const now = DayClock.now();
    const left = DayClock.hoursLeft() - 1 / 60;
    const out = [];
    for (const h of [1, 2, 3, 4]) if (h <= left) out.push({ icon: '⏳', name: `Wait ${h === 1 ? 'an hour' : `${h} hours`}`, h, to: now + h });
    for (const [at, label, icon] of [[12, 'Until noon', '☀️'], [18, 'Until evening', '🌇'], [21, 'Until nightfall', '🌙']]) {
        if (at - now > 0.25 && at - now <= left && ![1, 2, 3, 4].some(h => Math.abs(now + h - at) < 0.05)) out.push({ icon, name: label, h: at - now, to: at });
    }
    return out.sort((a, b) => a.h - b.h);
}

const BAR_ID = 'timeSkipBar';

// The chronicler's paragraph over the digest (systems/llmProse.js, when it exists):
// import.meta.glob finds nothing — and so breaks nothing — while the module is absent
const _proseModules = import.meta.glob('../../systems/llmProse.js');
let _prose = null;
function _loadProse() {
    const load = Object.values(_proseModules)[0];
    if (!load || _prose) return Promise.resolve(_prose);
    return load().then(m => (_prose = m && m.LlmProse ? m.LlmProse : null)).catch(() => null);
}

/** Ask for the paragraph (never awaited by the skip) and fill #skipProse when it comes. */
function _proseFor(game, skip, d) {
    const key = `skip:${skip.startDay}-${skip.endDay}`;
    const facts = {
        days: skip.done, planned: skip.total, from: _dateOf(game.world, skip.startDay), to: _dateOf(game.world, skip.endDay),
        goldChange: Math.round(skip.goldChange || 0), healthChange: Math.round(skip.healthChange || 0),
        stoppedBy: d.stoppedBy ? d.stoppedBy.reason : null,
        events: d.important.slice(-12).map(n => String(n.title).replace(/<[^>]*>/g, '')),
    };
    _loadProse().then(P => {
        if (!P || typeof P.write !== 'function') return;
        const world = game.world;
        let text = '';
        try { text = P.write(world, { kind: 'skip_digest', key, facts, fallback: '' }) || ''; } catch (e) { return; }
        const put = (t) => {
            const el = typeof document !== 'undefined' && document.getElementById('skipProse');
            if (!el || el.dataset.key !== key) return false;
            if (t) { el.textContent = t; el.style.display = ''; }
            return true;
        };
        put(text);
        // The LLM fills the text in later: look again for a while, quietly
        let tries = 0;
        const poll = setInterval(() => {
            let t = '';
            try { t = typeof P.text === 'function' ? P.text(world, key, '') : ''; } catch (e) { t = ''; }
            if (!put(t) || t || ++tries > 60) clearInterval(poll);
        }, 1000);
    });
}
const SHOWN = 40;

/**
 * The Wait panel's "Your spare hours" rows: each standing order, what it would
 * do here on a full day (or why it can't, and you'd rest), the one set ticked.
 */
function _ordersSection(game, lodgeCheapest = false) {
    const { world, player } = game;
    const current = StandingOrders.get(player);
    const fullDay = Math.max(Number(player.actionPoints) || 0, Number(player.maxActionPoints) || 10);
    const rows = StandingOrders.list().map(o => {
        const plan = StandingOrders.plan(player, world, { id: o.id, ap: fullDay });
        const here = o.id === 'rest' ? esc(o.desc)
            : plan.ok ? `Here: ${esc(plan.label)} · ${plan.ap} AP` : `<span style="color:#f0b35a;">Not here: ${esc(plan.why)}</span>`;
        const on = o.id === current;
        return {
            icon: o.icon, name: on ? `<b>${esc(o.name)}</b>` : esc(o.name), desc: here,
            side: on ? '<span style="color:#8fd18a;">✓ set</span>' : '<span style="font-size:10px;color:var(--text-secondary);">set</span>',
            act: on ? null : 'setStandingOrder', args: on ? null : [o.id, !!lodgeCheapest], tone: on ? 'good' : '',
            title: o.desc,
        };
    });
    return '<div id="standingOrderRows"></div>' + rowList(rows, 'Your spare hours (standing order)')
        + (current === 'craft' ? _recipeSection(game, lodgeCheapest) : '')
        + (current === 'court' ? _courtPolicySection(game, lodgeCheapest) : '')
        + '<div style="font-size:11px;color:var(--text-secondary);margin:4px 0 6px;">At each day’s end, after seeing to yourself, the points left go on this — the real work at its real cost. Where it can’t be done, you rest.</div>';
}

/** The craft order's "What to make" rows: whatever adds most, or a recipe the packs hold the makings of here. */
function _recipeSection(game, lodgeCheapest = false) {
    const { world, player } = game;
    const chosen = StandingOrders.recipe(player);
    let choices = [];
    try { choices = StandingOrders.craftChoices(player, world); } catch (e) { choices = []; }
    const tick = (on) => (on ? '<span style="color:#8fd18a;">✓ set</span>' : '<span style="font-size:10px;color:var(--text-secondary);">set</span>');
    const rows = [{
        icon: '✨', name: chosen ? 'Whatever adds most worth' : '<b>Whatever adds most worth</b>',
        desc: choices.length ? `Here: ${esc(choices[0].recipe.label)}` : 'Nothing in your packs makes anything here',
        side: tick(!chosen), act: chosen ? 'setStandingRecipe' : null, args: chosen ? [null, !!lodgeCheapest] : null, tone: chosen ? '' : 'good',
    }];
    const shown = choices.slice(0, 8).map(c => c.recipe);
    // (the recipe chosen stays in the list though the packs lack its makings today)
    if (chosen && !shown.some(r => r.id === chosen)) {
        const r = Crafting.recipe(chosen);
        if (r) shown.unshift(r);
    }
    for (const r of shown) {
        const on = r.id === chosen;
        const parts = Object.entries(r.ingredients || {}).map(([id, n]) => `${n} ${String(id).replace(/_/g, ' ')}`).join(', ');
        rows.push({
            icon: r.icon || '🔨', name: on ? `<b>${esc(r.label)}</b>` : esc(r.label), desc: esc(parts),
            side: tick(on), act: on ? null : 'setStandingRecipe', args: on ? null : [r.id, !!lodgeCheapest], tone: on ? 'good' : '',
        });
    }
    return rowList(rows, 'What to make');
}

/** The court order's "How your court rules" rows: each policy the order may keep, the one chosen ticked. */
function _courtPolicySection(game, lodgeCheapest = false) {
    const { player } = game;
    const chosen = StandingOrders.courtPolicy(player);
    const tick = (on) => (on ? '<span style="color:#8fd18a;">✓ set</span>' : '<span style="font-size:10px;color:var(--text-secondary);">set</span>');
    const rows = StandingOrders.courtPolicies().map(p => {
        const on = p.id === chosen;
        return {
            icon: p.icon || '⚖️', name: on ? `<b>${esc(p.name)}</b>` : esc(p.name), desc: esc(p.desc || ''),
            side: tick(on), act: on ? null : 'setStandingCourtPolicy', args: on ? null : [p.id, !!lodgeCheapest], tone: on ? 'good' : '',
        };
    });
    return rowList(rows, 'How your court rules');
}

/**
 * The Wait panel's "Your evenings" rows: who the day's last hour or two go on
 * (player/eveningCompany.js), and who would share this evening here.
 */
function _companySection(game, lodgeCheapest = false) {
    const { world, player } = game;
    const current = EveningCompany.mode(player);
    let here = [];
    try { here = EveningCompany.candidates(player, world, { noMeet: true }); } catch (e) { here = []; }
    const names = here.map(c => (c.npc && c.npc.firstName) || (c.child && c.child.firstName)).filter(Boolean);
    const herePart = names.length
        ? `Here: ${esc(names.slice(0, 5).join(', '))}${names.length > 5 ? ` and ${names.length - 5} more` : ''}`
        : 'No one you know is here';
    const rows = EveningCompany.list().map(m => {
        const on = m.id === current;
        return {
            icon: m.icon, name: on ? `<b>${esc(m.name)}</b>` : esc(m.name),
            desc: m.id === 'off' ? esc(m.desc) : `${esc(m.desc)}${on ? ` <span style="color:var(--text-secondary);">· ${herePart}</span>` : ''}`,
            side: on ? '<span style="color:#8fd18a;">✓ set</span>' : '<span style="font-size:10px;color:var(--text-secondary);">set</span>',
            act: on ? null : 'setEveningCompany', args: on ? null : [m.id, !!lodgeCheapest], tone: on ? 'good' : '',
            title: m.desc,
        };
    });
    return rowList(rows, 'Your evenings')
        + '<div style="font-size:11px;color:var(--text-secondary);margin:4px 0 6px;">After the work, an hour or two of what is left goes on your people: your spouse, your children at home, kin and friends who live where you are, your court. Ties kept up don’t cool, and slowly grow — though the deepest bonds and any proposal are yours to make.</div>';
}

/** The Wait panel's "Stop the wait for" rows: letters and court business (off unless turned on: ui/timeSkip.js stopsFor). */
function _stopsSection(game, lodgeCheapest = false) {
    const stops = TimeSkip.stopsFor(game.player);
    const row = (kind, icon, name, desc) => ({
        icon, name: esc(name), desc: esc(desc),
        side: stops[kind] ? '<span style="color:#8fd18a;">✓ stops</span>' : '<span style="font-size:10px;color:var(--text-secondary);">keeps going</span>',
        act: 'setSkipStop', args: [kind, !stops[kind], !!lodgeCheapest], tone: stops[kind] ? 'good' : '',
    });
    return rowList([
        row('letters', '✉️', 'Letters wanting an answer', stops.letters ? 'The wait stops when one comes, and again near its deadline' : 'They wait in your inbox; the wait goes on'),
        row('court', '⚖️', 'Court business', stops.court ? 'Petitioners, cases for your court, lawsuits: the wait stops for each' : 'Petitioners and cases wait at court (they may leave unheard); the wait goes on'),
    ], 'Stop the wait for (click to change)')
        + '<div style="font-size:11px;color:var(--text-secondary);margin:4px 0 6px;">The wait always stops for danger, wounds, deaths in the House, hunger, and your own trial. What waited is listed at the end.</div>';
}

/** The digest's card: what is waiting for you — letters, petitioners, cases. */
function _waitingDigest(game) {
    const w = TimeSkip.waiting(game);
    const lines = [];
    if (w.letters) lines.push(`✉️ ${_plural(w.letters, 'letter')} in your inbox${w.pressing ? `, ${w.pressing} wanting an answer${w.soonest != null ? ` (the first ${w.soonest <= 0 ? 'today' : `within ${_plural(w.soonest, 'day')}`})` : ''}` : ''}`);
    if (w.petitions) lines.push(`⚖️ ${_plural(w.petitions, 'petition')} at your court`);
    if (w.cases) lines.push(`⚖️ ${_plural(w.cases, 'case')} awaiting your judgement`);
    if (!lines.length) return '';
    return card(lines.map(l => `<div>${esc(l)}</div>`).join(''), { title: 'Waiting for you', icon: '📬' });
}

/** The digest's card: the evenings over the skip, and who they went on. */
function _companyDigest(skip) {
    const t = skip && skip.company;
    if (!t || !t.evenings) return '';
    const people = Object.values(t.people).sort((a, b) => b.count - a.count);
    const rows = people.filter(p => p.kind !== 'meet').slice(0, 10).map(p => ({
        icon: esc(p.icon || ''), name: `${esc(p.who)} <span style="color:var(--text-secondary);">×${p.count}</span>`,
        desc: { spouse: 'your spouse', child: 'your child', court: 'of your court', courtship: 'courting', friend: 'kin or friend' }[p.kind] || '',
    }));
    if (t.met.length) rows.push({ icon: '🤝', name: `New faces: ${esc(t.met.slice(0, 6).join(', '))}${t.met.length > 6 ? '…' : ''}`, tone: 'good' });
    for (const m of t.milestones.slice(0, 8)) rows.push({ icon: '⭐', name: esc(m), tone: 'good' });
    if (t.soured) rows.push({ icon: '😠', name: `${_plural(t.soured, 'evening')} went sour`, tone: 'warn' });
    return card(rowList(rows), { title: 'Your evenings', icon: '🕯️', side: esc(_plural(t.evenings, 'evening') + ' in company') });
}

/** The digest's card: what the standing order did over the skip. */
function _ordersDigest(skip) {
    const o = skip && skip.orders;
    if (!o || !(o.ran + o.rested)) return '';
    const gold = Math.round(o.gold || 0);
    const head = `${_plural(o.ran, 'day')} carried out${o.rested ? `, ${_plural(o.rested, 'day')} rested` : ''}${gold ? ` · ${gold > 0 ? '+' : ''}${Utils.formatGold(gold)}g` : ''}`;
    const rows = o.lines.slice(0, 12).map(l => ({
        icon: esc(l.icon || ''), name: esc(l.text) + (l.count > 1 ? ` <span style="color:var(--text-secondary);">×${l.count}</span>` : ''),
        tone: l.ran ? '' : 'warn',
    }));
    return card(rowList(rows), { title: 'Your standing order', icon: '📋', side: esc(head) });
}

function _plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
}

/** "Day 12 of Summer, Year 3" for a world day. */
function _dateOf(world, day) {
    return `Day ${Seasons.dayInSeason(day)} of ${Seasons.seasonOf(day) || world.season}`;
}

/** The progress strip at the top of the map while the days pass. */
function _renderBar(game, skip) {
    if (typeof document === 'undefined') return;
    let el = document.getElementById(BAR_ID);
    if (!skip) { if (el) el.remove(); return; }
    if (!el) {
        el = document.createElement('div');
        el.id = BAR_ID;
        el.setAttribute('role', 'status');
        el.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:9000;'
            + 'background:linear-gradient(180deg,rgba(28,22,14,0.96),rgba(18,14,9,0.96));border:1px solid rgba(245,197,66,0.45);'
            + 'border-radius:10px;padding:8px 14px;min-width:280px;box-shadow:0 6px 24px rgba(0,0,0,0.5);'
            + 'font-family:var(--font-body);color:#ece2c8;font-size:12px;display:flex;align-items:center;gap:10px;';
        el.innerHTML = '<span style="font-size:16px;">⏳</span>'
            + '<div style="flex:1;"><div id="timeSkipLabel" style="margin-bottom:4px;"></div>'
            + '<div style="height:5px;background:rgba(255,255,255,0.08);border-radius:3px;overflow:hidden;">'
            + '<div id="timeSkipFill" style="height:100%;width:0;background:linear-gradient(90deg,#b8862b,#f5c542);transition:width .15s;"></div></div></div>'
            + `<button type="button" id="timeSkipStop" style="${BTN_PLAIN}margin:0;" title="Stop after this day (Escape)">Stop</button>`;
        document.body.appendChild(el);
        el.querySelector('#timeSkipStop').addEventListener('click', () => TimeSkip.cancel(game));
    }
    const label = el.querySelector('#timeSkipLabel');
    const fill = el.querySelector('#timeSkipFill');
    if (label) label.textContent = `The days pass… ${skip.done} of ${_plural(skip.total, 'day')} · ${_dateOf(game.world, game.world.day)}${skip.stop ? ' · stopping' : ''}`;
    if (fill) fill.style.width = `${Math.round((skip.done / Math.max(1, skip.total)) * 100)}%`;
}

function _entryRow(n) {
    const many = n.count > 1 ? ` <span style="color:var(--text-secondary);">×${n.count}</span>` : '';
    const tone = n.type === 'error' ? 'bad' : n.type === 'warning' ? 'warn' : n.type === 'success' ? 'good' : '';
    // (notification titles and messages are the game's own HTML, as the toasts render them)
    return { icon: '', name: `${n.title}${many}`, desc: n.message, side: `<span style="font-size:10px;color:var(--text-secondary);">day ${n.day}</span>`, tone };
}

Object.assign(ActionMenu, {
    /** ⏳ Pass the Time: how long, and how the nights are spent. */
    showWaitMenu(game, lodgeCheapest = false) {
        const { world, player } = game;
        if (!world || !player) return;
        const can = TimeSkip.canSkip(game);
        let html = lede('Let the days go by. Each passes as an ordinary day would — the realms move, your holdings run, the bills come due — and the wait stops at once on anything that needs you.');
        if (can.interregnum) {
            html += lede('You are gone from the world; it turns on without you.');
        }
        const plan = can.interregnum ? null : TimeSkip.lodgingPlan(game);
        let nightly = 0;
        let lodge = null;
        if (plan) {
            const rows = [];
            if (plan.kind === 'inn') { nightly = plan.price || 0; }
            if (plan.kind === 'town' && plan.cheapest) {
                rows.push({ icon: '🛏️', name: lodgeCheapest ? `A room at ${esc(plan.cheapest.name)} each night` : 'A bench in a common room',
                    desc: lodgeCheapest ? `${esc(plan.cheapest.tierName)}, paid each night` : `Or take ${esc(String(plan.cheapest.tierName).toLowerCase())} at ${esc(plan.cheapest.name)}`,
                    side: lodgeCheapest ? 'switch back' : price(plan.cheapest.price, player.gold >= plan.cheapest.price),
                    act: 'showWaitMenu', args: [!lodgeCheapest] });
                if (lodgeCheapest) { nightly = plan.cheapest.price; lodge = { id: plan.cheapest.id, tier: plan.cheapest.tier, name: plan.cheapest.name }; }
            } else {
                rows.push({ icon: plan.kind === 'house' ? '🏠' : plan.kind === 'inn' ? '🛏️' : '⛺', name: 'The nights', desc: esc(plan.text) });
            }
            html += rowList(rows, 'Where you sleep');
        }
        if (!can.interregnum) html += _ordersSection(game, lodgeCheapest);
        if (!can.interregnum) html += _companySection(game, lodgeCheapest);
        if (!can.interregnum) html += _stopsSection(game, lodgeCheapest);
        // (when the season turns on the same day as a fixed choice — a month from its first day —
        // the one row says so, not two rows ending the same day)
        const toSeason = TimeSkip.daysFor(world, 'season');
        const sameAsSeason = SKIP_CHOICES.find(c => c.id !== 'season' && TimeSkip.daysFor(world, c) === toSeason);
        const choices = SKIP_CHOICES.filter(c => !(c.id === 'season' && sameAsSeason)).map(c => {
            const days = TimeSkip.daysFor(world, c);
            const until = _dateOf(world, world.day + days);
            const cost = nightly * days;
            return {
                icon: c.icon,
                name: c.id === 'season' ? `${c.label} (${_plural(days, 'day')})` : c === sameAsSeason ? `${c.label}, to the season's turn` : c.label,
                desc: `Until ${until}${cost ? ` · about ${cost} gold for the beds` : ''}`,
                side: c.id === 7 ? '<span style="font-size:10px;color:var(--text-secondary);">Shift+Enter</span>' : '',
                act: 'waitDays', args: lodge ? [c.id, lodge] : [c.id],
                off: !can.ok, why: can.reason ? esc(can.reason) : '',
            };
        });
        // A few hours: the clock moves on (and with it the day's action points: ui/game/dayClock.js)
        const hours = _hourChoices().map(c => ({
            icon: c.icon, name: c.name, desc: `Until ${_clock(c.to)}`,
            act: 'waitHours', args: [Math.round(c.h * 100) / 100],
        }));
        if (hours.length) html += rowList(hours, `A few hours · it is ${_clock(DayClock.now())}`);
        html += rowList(choices, 'How long');
        html += `<div style="font-size:11px;color:var(--text-secondary);margin-top:8px;">The wait stops early for a band on the road, a fight, a letter, an illness, a death in your House, hunger or exhaustion, a crisis — or press Stop / Escape.</div>`;
        game.ui.showCustomPanel('⏳ Pass the Time', html);
    },

    /** Let `hours` pass today (never past midnight): the clock on, and the points the hours took. */
    waitHours(game, hours) {
        const h = Math.min(Number(hours) || 0, DayClock.hoursLeft() - 1 / 60);
        if (!(h > 0) || typeof InnerMap.passHours !== 'function') return;
        InnerMap.passHours(h);
        DayClock.sync(game);
        game.ui.hideCustomPanel();
        if (game.ui.updateStats) game.ui.updateStats(game.player, game.world);
        game.ui.showNotification('⏳ Time passes', `You let ${h >= 0.99 && h < 1.01 ? 'an hour' : `${Math.round(h * 10) / 10} hours`} go by. It is ${_clock(DayClock.now())}.`, 'info');
    },

    /** The Wait panel, scrolled to the standing-order selector (the HUD chip #simsOrder). */
    showStandingOrders(game) {
        ActionMenu.showWaitMenu(game);
        const at = typeof document !== 'undefined' && document.getElementById('standingOrderRows');
        if (at && typeof at.scrollIntoView === 'function') at.scrollIntoView({ block: 'start' });
    },

    /** Set the standing order (player/standingOrders.js) and show the Wait panel again. */
    setStandingOrder(game, id, lodgeCheapest = false) {
        const res = StandingOrders.set(game.player, id);
        if (!res.ok) return;
        refreshOrderChip(game);
        ActionMenu.showWaitMenu(game, lodgeCheapest);
    },

    /** Set what the craft order makes (a recipe id, or null: whatever adds most worth) and show the Wait panel again. */
    setStandingRecipe(game, recipeId = null, lodgeCheapest = false) {
        const res = StandingOrders.setRecipe(game.player, recipeId || null);
        if (!res.ok) return;
        ActionMenu.showWaitMenu(game, lodgeCheapest);
    },

    /** Set the court order's policy (player/standingOrders.js setCourtPolicy) and show the Wait panel again. */
    setStandingCourtPolicy(game, policy = null, lodgeCheapest = false) {
        const res = StandingOrders.setCourtPolicy(game.player, policy || null);
        if (!res.ok) return;
        ActionMenu.showWaitMenu(game, lodgeCheapest);
    },

    /** Turn a time skip's stop for letters or court business on or off, and show the Wait panel again. */
    setSkipStop(game, kind, on, lodgeCheapest = false) {
        if (!TimeSkip.setStop(game.player, kind, on)) return;
        ActionMenu.showWaitMenu(game, lodgeCheapest);
    },

    /** Set who the evenings go on (player/eveningCompany.js) and show the Wait panel again. */
    setEveningCompany(game, mode, lodgeCheapest = false) {
        const res = EveningCompany.set(game.player, mode);
        if (!res.ok) return;
        ActionMenu.showWaitMenu(game, lodgeCheapest);
    },

    /** Let `choice` days pass (a number, or 'season'); `lodge` = a room to take each night. */
    async waitDays(game, choice = 7, lodge = null) {
        const { world, player } = game;
        if (!world || !player) return null;
        const days = TimeSkip.daysFor(world, choice);
        if (Afterlife.active(player)) {
            game.ui.hideCustomPanel();
            ActionMenu.passInterregnumDays(game, days);
            return null;
        }
        const can = TimeSkip.canSkip(game);
        if (!can.ok) {
            game.ui.showNotification('⏳ Not Now', esc(can.reason), 'warning');
            return null;
        }
        if (document.getElementById('customPanel')) game.ui.hideCustomPanel();
        if (document.getElementById('actionMenu') && ActionMenu.close) ActionMenu.close();
        // (a long wait is a long wait: no "confirm End Day" per day — ui/timeSkip.js sets the flag)
        const skip = TimeSkip.run(game, days, {
            lodge,
            onProgress: s => _renderBar(game, s),
        });
        // The bar from the first day on
        setTimeout(() => { if (game._timeSkip) _renderBar(game, game._timeSkip); }, 0);
        const done = await skip;
        _renderBar(game, null);
        if (done.refused) {
            game.ui.showNotification('⏳ Not Now', esc(done.refused), 'warning');
            return done;
        }
        game._lastTimeSkip = done;
        if (game.ui && game.player) game.ui.updateStats(game.player, game.world);
        if (done.reason && done.reason.quiet) return done; // the death screen takes over
        // A panel that opened by itself (a season's reckoning, a scene) stays up; the digest waits behind a toast
        if (document.getElementById('customPanel') || document.getElementById('actionMenu')) {
            game.ui.showNotification(`⏳ ${_plural(done.done, 'day')} passed`,
                `${done.reason ? `${esc(done.reason.icon || '')} ${esc(done.reason.reason)} ` : ''}<button type="button" data-am-act="showSkipDigest" style="${BTN_GOLD}">What happened</button>`, 'info');
        } else {
            ActionMenu.showSkipDigest(game);
        }
        showMorningBrief(game);
        return done;
    },

    /** "While the days passed…": one digest of the skip just run (game._lastTimeSkip). */
    showSkipDigest(game) {
        const skip = game._lastTimeSkip;
        if (!skip) { game.ui.showNotification('⏳ Pass the Time', 'No days have been let pass yet.', 'info'); return; }
        const d = TimeSkip.digestOf(skip);
        const gold = Math.round(skip.goldChange || 0);
        const hp = Math.round(skip.healthChange || 0);
        const proseKey = `skip:${skip.startDay}-${skip.endDay}`;
        let html = `<div id="skipProse" data-key="${esc(proseKey)}" style="display:none;font-style:italic;font-size:12px;line-height:1.5;color:#e6d9b8;margin-bottom:8px;"></div>`;
        html += lede(`${_plural(skip.done, 'day')} went by — ${_dateOf(game.world, skip.startDay)} to ${_dateOf(game.world, skip.endDay)}.`);
        html += chips([
            ['📅', 'Days', `${skip.done} / ${skip.total}`],
            ['💰', 'Purse', `${gold >= 0 ? '+' : ''}${Utils.formatGold(gold)}g`, gold < 0 ? 'bad' : 'good'],
            ['❤️', 'Health', `${hp >= 0 ? '+' : ''}${hp}`, hp < 0 ? 'bad' : ''],
            ...(skip.nights ? [['🛏️', 'Beds', `${skip.nights} nights · ${Utils.formatGold(skip.lodgingPaid)}g`]] : []),
        ]);
        if (d.stoppedBy) {
            html += card(`<div>${esc(d.stoppedBy.reason)}</div>`, { title: 'The wait was cut short', icon: esc(d.stoppedBy.icon || '⚠️'), tone: 'warn' });
        } else if (skip.cancelled) {
            html += card('<div>You stopped the wait.</div>', { title: 'Stopped', icon: '✋' });
        }
        html += _waitingDigest(game);
        html += _ordersDigest(skip);
        html += _companyDigest(skip);
        if (d.important.length) {
            html += rowList(d.important.slice(-SHOWN).reverse().map(_entryRow), 'While the days passed…');
            if (d.important.length > SHOWN) html += `<div style="font-size:11px;color:var(--text-secondary);">…and ${d.important.length - SHOWN} earlier — all of it in the Event Log.</div>`;
        } else {
            html += sectionHead('While the days passed…') + '<div style="font-size:12px;color:var(--text-secondary);">Nothing of note. The days were quiet.</div>';
        }
        if (d.routine.length) {
            html += more(`The daily round (${d.routine.length})`, rowList(d.routine.slice(-SHOWN).reverse().map(_entryRow)));
        }
        html += `<div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;">`
            + `<button type="button" data-am-act="showWaitMenu" style="${BTN_GOLD}">⏳ Wait longer</button>`
            + `<button type="button" data-am-act="closePanel" style="${BTN_PLAIN}">Carry on</button></div>`;
        game.ui.showCustomPanel('⏳ While the Days Passed', html);
        _proseFor(game, skip, d);
    },
});

/**
 * Wire the controls once per game: the top bar's ⏳ button (#btnWait),
 * Shift+Enter (a week at once) and Escape (stop a skip under way).
 */
export function installTimeSkipControls(game) {
    if (typeof document === 'undefined' || !game) return;
    _game = game;
    const btn = document.getElementById('btnWait');
    if (btn && !btn._timeSkipWired) {
        btn._timeSkipWired = true;
        btn.addEventListener('click', () => {
            if (!_game) return;
            if (_game._timeSkip) TimeSkip.cancel(_game);
            else ActionMenu.showWaitMenu(_game);
        });
    }
    // The bottom bar's Wait… and ⏩ Week, beside End Turn (components/GameView.jsx)
    const wait = document.getElementById('simsWait');
    if (wait && !wait._timeSkipWired) {
        wait._timeSkipWired = true;
        wait.addEventListener('click', () => {
            if (!_game) return;
            if (_game._timeSkip) TimeSkip.cancel(_game);
            else ActionMenu.showWaitMenu(_game);
        });
    }
    // The standing order's chip beside them: its icon; a click opens the selector
    const order = document.getElementById('simsOrder');
    if (order && !order._timeSkipWired) {
        order._timeSkipWired = true;
        order.addEventListener('click', () => {
            if (!_game || _game._timeSkip) return;
            ActionMenu.showStandingOrders(_game);
        });
    }
    refreshOrderChip(game);
    // (a loaded game, an heir, an order set from elsewhere: the chip follows the player)
    if (!_orderTimer && typeof setInterval === 'function') _orderTimer = setInterval(() => refreshOrderChip(_game), 1500);
    const week = document.getElementById('simsSkipWeek');
    if (week && !week._timeSkipWired) {
        week._timeSkipWired = true;
        week.addEventListener('click', () => {
            if (!_game) return;
            if (_game._timeSkip) TimeSkip.cancel(_game);
            else ActionMenu.waitDays(_game, 7);
        });
    }
    if (_keysInstalled) return;
    _keysInstalled = true;
    // (capture: Escape stops the wait before it closes panels or cancels travel)
    window.addEventListener('keydown', _onKey, true);
}

let _game = null;
let _keysInstalled = false;
let _orderTimer = null;

/** The HUD chip (#simsOrder) shows the current standing order's icon and name. */
export function refreshOrderChip(game) {
    if (typeof document === 'undefined' || !game || !game.player) return;
    const el = document.getElementById('simsOrder');
    if (!el) return;
    const o = StandingOrders.def(StandingOrders.get(game.player));
    const last = game.player.standingOrder && game.player.standingOrder.last;
    const key = `${o.id}|${last ? last.day : ''}`;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    const span = el.querySelector('span') || el;
    span.textContent = o.icon;
    const why = last && !last.ran && last.id === o.id && last.why ? ` — last day: ${last.why}` : '';
    el.title = `Standing order: ${o.name}${why}. Click to change.`;
}

function _onKey(e) {
    const game = _game;
    const t = e.target;
    const tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (!game || !game.world || !game.player) return;
    if (e.key === 'Escape' && game._timeSkip) {
        TimeSkip.cancel(game);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.repeat && !game._timeSkip) {
        if (document.getElementById('customPanel') || document.getElementById('actionMenu')) return;
        e.preventDefault();
        ActionMenu.waitDays(game, 7);
    }
}
