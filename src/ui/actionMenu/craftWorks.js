// ActionMenu — Craft & Trade: your tools and workshop fittings, the recipes you
// have learned and may learn, your hands at the bench, the town's orders, and
// unmaking worn goods (player/craftDepth.js, player/craftWorks.js; rules in
// data/craftDepth.json). Buttons route through data-am-act →
// ActionMenu.craftWorksAct.
import { ActionMenu } from './_ref.js';
import { Crafting } from '../../player/crafting.js';
import { CraftDepth } from '../../player/craftDepth.js';
import { CraftWorks } from '../../player/craftWorks.js';
import { Grades } from '../../core/grades.js';
import { InnerMap } from '../../world/innerMap.js';
import { lede, chips, rowList, purse, esc, subTabsHtml } from './uiKit.js';

const NOTE = 'font-size: 11px; color: #9d937c;';
const TABS = [['bench', '🔧 Bench'], ['learn', '📖 Learn'], ['hands', '🧑‍🏭 Hands'], ['orders', '📜 Orders'], ['unmake', '♻️ Unmake']];
const nm = (id) => esc(String(id).replace(/_/g, ' '));
const goods = (o) => Object.entries(o || {}).map(([g, n]) => `${n} ${nm(g)}`).join(', ');

function _town(game) {
    const t = game.world.getTile(game.player.q, game.player.r);
    return (t && t.settlement) || null;
}

const STATION_NAMES = { smelt: 'Furnace & forge', arms: 'Armoury & anvil', craft: 'Bench', tan: 'Tannery & loom', brew: 'Brewhouse & still', cook: 'Kitchen & oven' };

function benchTab(game) {
    const { player } = game;
    let html = '';
    const fame = CraftDepth.fame(player);
    const st = CraftDepth.state(player);
    html += chips([purse(player.gold || 0), { icon: '✒️', label: 'Maker', value: `${esc(fame.name)}${fame.next ? ` (${esc(fame.next.name)} at ${fame.next.at})` : ''}` }, { icon: '🔨', label: 'Pieces made', value: String(st.made) }]);
    html += lede('Tools wear with use and help less as they do: mend them with iron or steel. Fittings help only in a workshop you own. Work that is Excellent or better carries your mark: it fetches more and spreads your name.');

    const tools = CraftDepth.toolList(player);
    const trows = tools.map(t => {
        const q = CraftDepth.repairQuote(player, t.item);
        return {
            icon: t.low ? '⚠️' : '🔧', name: `${nm(t.item)} × ${t.held}`,
            desc: `${Math.round(t.condition)}% condition${t.specialist ? ` · ${esc((t.skills || []).join(', '))}` : ''}`,
            act: 'craftWorksAct', args: ['repair', t.item], off: !q.ok, why: esc(q.why || ''), side: q.ok ? `mend (${goods(q.cost)})` : '', tone: t.low ? 'warn' : '',
        };
    });
    html += rowList(trows.length ? trows : [{ icon: '🔧', name: 'No tools in your pack', desc: 'Forge tools, a smith\'s hammer, a tanner\'s knife, a shuttle or a paddle: each helps its craft.' }], 'Your tools');

    for (const station of Object.keys(STATION_NAMES)) {
        const ups = CraftDepth.upgradesFor(station);
        if (!ups.length) continue;
        const owns = CraftWorks.ownsAnyWorkshop(player, station);
        const rows = ups.map(u => {
            const have = CraftDepth.hasUpgrade(player, station, u.id);
            const q = CraftDepth.upgradeQuote(player, station, u.id);
            const fx = `${u.quality ? `+${u.quality} quality ` : ''}${u.fail ? `${u.fail} spoilage ` : ''}${u.speed && u.speed < 1 ? `${Math.round((1 - u.speed) * 100)}% quicker` : ''}`;
            return {
                icon: u.icon, name: esc(u.name), desc: `${esc(u.desc)} ${fx ? `<span style="${NOTE}">(${fx.trim()})</span>` : ''}`,
                act: have ? null : 'craftWorksAct', args: ['upgrade', station, u.id], off: !have && (!q.ok || !owns),
                why: esc(!owns ? 'You own no such workshop.' : (q.why || '')), side: have ? '✓ fitted' : goods(u.cost), tone: have ? 'good' : '',
            };
        });
        html += rowList(rows, `${STATION_NAMES[station]}${owns ? '' : ' (no workshop of yours)'}`);
    }

    const works = st.works.slice(-8).reverse();
    if (works.length) {
        html += rowList(works.map(w => ({ icon: '✒️', name: esc(w.name), desc: `${esc(Grades.get(w.grade).name)} · day ${w.day}` })), 'Your named works');
    }
    return html;
}

function learnTab(game) {
    const { player, world } = game;
    const s = _town(game);
    let html = lede('Some methods are not common knowledge: a master of the trade will teach them for a fee, a book may hold them, a guild keeps its secrets for its own, and the curious find them by trying things together.');
    const known = Object.keys(CraftDepth.state(player).known);
    if (known.length) html += `<div style="${NOTE} margin:4px 0 8px;">Learned: ${known.map(id => { const r = Crafting.recipe(id); return esc(r ? r.label : id); }).join(', ')}</div>`;

    if (s) {
        const masters = CraftWorks.teachers(player, world, s);
        const rows = [];
        for (const t of masters) for (const e of t.teaches) {
            rows.push({ icon: '🎓', name: `${esc(e.recipe.label)}`, desc: `Taught by ${esc(t.name)} (${esc(t.skill)})`, act: 'craftWorksAct', args: ['master', t.key, e.recipe.id], off: !e.ok, why: esc(e.why || ''), side: `${e.fee}g` });
        }
        html += rowList(rows.length ? rows : [{ icon: '🎓', name: `No master in ${esc(s.name)} has anything to teach you`, desc: 'Masters of a trade live in the larger towns.' }], 'Masters here');
        const secrets = CraftWorks.guildSecrets(player, s);
        if (secrets.length) html += rowList(secrets.map(e => ({ icon: '🔏', name: esc(e.recipe.label), desc: `${esc(e.guildName)}'s secret`, act: 'craftWorksAct', args: ['guild', e.recipe.id], off: !e.ok, why: esc(e.why || ''), side: e.ok ? 'ask' : '' })), 'Guild secrets');
    }
    const books = Math.floor((player.inventory && player.inventory.book) || 0);
    html += rowList([{ icon: '📖', name: 'Study a book', desc: `${books} held, ${CraftDepth.state(player).booksRead} read`, act: 'craftWorksAct', args: ['study'], off: books < 1, why: 'You hold no book.', side: '3 hours' }], 'Books');

    // Experiment: pick a few goods, try them together
    const pick = ActionMenu._cwPick || [];
    const pack = Object.entries(player.inventory || {}).filter(([, n]) => n >= 1).map(([g]) => g).sort();
    const prow = pack.slice(0, 60).map(g => ({ icon: pick.includes(g) ? '☑️' : '⬜', name: nm(g), desc: `${Math.floor(player.inventory[g])} held`, act: 'craftWorksAct', args: ['pick', g] }));
    html += rowList([{ icon: '🧪', name: `Try ${pick.length ? pick.map(nm).join(', ') : 'the chosen goods'} together`, desc: 'One of each is used up. Nothing is promised.', act: 'craftWorksAct', args: ['experiment'], off: !pick.length, why: 'Choose goods below.', side: '2 hours', tone: 'gold' }], 'Experiment');
    html += rowList(prow, 'Your goods');
    return html;
}

function handsTab(game) {
    const { player, world } = game;
    const hands = CraftWorks.hands(world, player);
    let html = lede('Take on an apprentice or a journeyman in any town (ask them in conversation: "I could use an apprentice"). Each works one batch a day of the recipe you set, from your store-room there and in a workshop of yours, and the piece goes back into the store-room. Their wage is paid weekly from your purse.');
    if (!hands.length) return html + rowList([{ icon: '🧑‍🏭', name: 'You have no hands at the bench yet', desc: 'Speak to the townsfolk: those out of work will take a place.' }], 'Your hands');
    const picked = ActionMenu._cwHand;
    for (const h of hands) {
        const r = h.craft.recipe ? Crafting.recipe(h.craft.recipe) : null;
        const sk = r ? Crafting.skillOf(r) : CraftWorks.skillOfPerson(h.person);
        const lv = sk ? CraftWorks.handLevel(h, sk) : 0;
        const rows = [{
            icon: h.kind === 'journeyman' ? '⚒️' : '🔨', name: `${esc(h.name)} · ${esc(h.kind)} in ${esc(h.town)}`,
            desc: `${r ? `Working: ${esc(r.label)}` : 'No work set'}${sk ? ` · ${esc(sk)} ${lv.toFixed(1)}` : ''} · ${h.craft.made || 0} made, ${h.craft.spoiled || 0} spoiled${h.craft.idle ? ` · <span style="color:#e8a06a">idle: ${esc(h.craft.idle)}</span>` : ''}`,
            act: 'craftWorksAct', args: ['handPick', h.key], side: picked === h.key ? '▾' : 'set work',
        }];
        if (h.craft.recipe) {
            rows.push({ icon: '🎓', name: 'Teach them at the bench', desc: 'Two hours of your time', act: 'craftWorksAct', args: ['teachHand', h.key], side: '2 hours' });
            rows.push({ icon: '⏹️', name: 'Stand them down', act: 'craftWorksAct', args: ['setWork', h.key, null], side: '' });
        }
        if (picked === h.key) {
            for (const rc of CraftWorks.handRecipes(player, h).slice(0, 40)) {
                rows.push({ icon: rc.icon || '🔨', name: esc(rc.label), desc: `${goods(rc.ingredients)} → ${goods(rc.result)}`, act: 'craftWorksAct', args: ['setWork', h.key, rc.id], side: h.craft.recipe === rc.id ? '✓' : '' });
            }
        }
        html += rowList(rows, '');
    }
    return html;
}

function ordersTab(game) {
    const { player, world } = game;
    const s = _town(game);
    if (!s) return lede('Orders are taken in a town.');
    const day = world.day || 1;
    const list = CraftWorks.orders(player, world, s);
    let html = lede(`What ${esc(s.name)}'s people and its lords want made: a good you know, so many, at a grade, by a day. The town's purse pays on delivery; fine work spreads your name and the guild takes note.`);
    const rows = list.map(o => {
        const have = CraftWorks.deliverable(player, o);
        const left = o.qty - o.delivered;
        const g = Grades.get(Grades.index(o.minGrade));
        return {
            icon: o.rich ? '👑' : '🧑', name: `${left} × ${nm(o.item)} <span style="color:${g.color}">${esc(g.name)}+</span>`,
            desc: `${esc(o.who)} · by day ${o.deadline} (${Math.max(0, o.deadline - day)} left) · ${o.unit}g each · you have ${have}`,
            act: 'craftWorksAct', args: ['deliver', o.id], off: have < 1, why: `You hold none at ${esc(g.name)} or better.`, side: have >= 1 ? `deliver ${Math.min(have, left)}` : '', tone: have >= 1 ? 'gold' : '',
        };
    });
    html += rowList(rows.length ? rows : [{ icon: '📜', name: 'No orders this week', desc: 'Learn more recipes and the board will fill.' }], `Orders in ${esc(s.name)}`);
    return html;
}

function unmakeTab(game) {
    const { player } = game;
    let html = lede('Break a worn or unwanted piece down into parts: a share of what went into it comes back, more with skill. The piece is gone.');
    const rows = [];
    for (const [item, n] of Object.entries(player.inventory || {})) {
        if (!(n >= 1)) continue;
        const q = CraftWorks.recycleQuote(player, item);
        if (!q.ok) continue;
        rows.push({ icon: '♻️', name: `${nm(item)} × ${Math.floor(n)}`, desc: `→ ${goods(q.parts)}`, act: 'craftWorksAct', args: ['unmake', item], side: `${Math.round(q.share * 100)}%` });
    }
    html += rowList(rows.length ? rows : [{ icon: '♻️', name: 'Nothing in your pack can be unmade', desc: 'Weapons, armour, tools and leather goods can.' }], 'In your pack');
    return html;
}

Object.assign(ActionMenu, {
    showCraftWorks(game, tab = null) {
        if (tab) ActionMenu._cwTab = tab;
        const cur = ActionMenu._cwTab || 'bench';
        const attrsFor = (k) => `data-am-act="craftWorksAct" data-am-args='${esc(JSON.stringify(['tab', k]))}'`;
        let html = '<div style="font-size:12px;">';
        html += subTabsHtml(TABS, cur, attrsFor);
        if (cur === 'learn') html += learnTab(game);
        else if (cur === 'hands') html += handsTab(game);
        else if (cur === 'orders') html += ordersTab(game);
        else if (cur === 'unmake') html += unmakeTab(game);
        else html += benchTab(game);
        html += '</div>';
        game.ui.showCustomPanel('⚒️ Craft & Trade', html);
    },

    craftWorksAct(game, op, a = null, b = null) {
        const { player, world } = game;
        const s = _town(game);
        let res = null;
        const hours = (h) => { if (h > 0 && typeof InnerMap.passHours === 'function') InnerMap.passHours(h); };
        if (op === 'tab') { ActionMenu.showCraftWorks(game, a); return; }
        if (op === 'repair') res = CraftDepth.repairTool(player, a);
        else if (op === 'upgrade') res = CraftWorks.ownsAnyWorkshop(player, a) ? CraftDepth.buildUpgrade(player, a, b) : { ok: false, text: 'You own no workshop of that kind.' };
        else if (op === 'master' && s) res = CraftWorks.learnFromMaster(player, world, s, a, b);
        else if (op === 'guild' && s) res = CraftWorks.learnFromGuild(player, s, a);
        else if (op === 'study') res = CraftWorks.study(player);
        else if (op === 'pick') {
            const p = ActionMenu._cwPick || (ActionMenu._cwPick = []);
            const i = p.indexOf(a);
            if (i >= 0) p.splice(i, 1);
            else if (p.length < 4) p.push(a);
            ActionMenu.showCraftWorks(game);
            return;
        } else if (op === 'experiment') { res = CraftWorks.experiment(player, ActionMenu._cwPick || []); ActionMenu._cwPick = []; }
        else if (op === 'handPick') { ActionMenu._cwHand = ActionMenu._cwHand === a ? null : a; ActionMenu.showCraftWorks(game); return; }
        else if (op === 'setWork') { res = CraftWorks.setWork(player, world, a, b); ActionMenu._cwHand = null; }
        else if (op === 'teachHand') res = CraftWorks.teachHand(player, world, a);
        else if (op === 'unmake') res = CraftWorks.recycle(player, a);
        else if (op === 'deliver' && s) {
            res = CraftWorks.deliver(player, world, s, a);
            if (res.ok) for (const n of res.notes || []) game.ui.showNotification('🏛️ The Guild', n, 'info');
        }
        if (res) {
            if (res.ok) hours(res.hours || 0);
            game.ui.showNotification('⚒️ Craft & Trade', res.text || '', res.ok ? 'success' : 'error');
            game.ui.updateStats(player, world);
        }
        ActionMenu.showCraftWorks(game);
    },
});
