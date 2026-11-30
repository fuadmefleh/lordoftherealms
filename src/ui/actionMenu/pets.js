// ActionMenu — Your Pets' lives (systems/petLife.js, data/petLife.json), over the animals panel
// (ui/animalsPanel.js): each dog, cat and hawk with its temperament, health and bond, what ails it
// and the way to tend it (your own tallow and herbs, or a healer in a town), litters waiting on a
// homing (keep, gift, sell), grief and burial, and the falconer's work: manning a hawk, its moult,
// a flight at wild quarry. Your hound hunts from the wilds' action list.
//   showPets(game, msg?)       the panel
//   petAct(game, op, id, arg)  every button
// Opened from the 'pet_life' action (a town or the wilds, when you keep a pet) and from Your Animals.
import { ActionMenu } from './_ref.js';
import { PetLife } from '../../systems/petLife.js';
import { AnimalCompanions } from '../../systems/animalCompanions.js';
import { AnimalsPanel } from '../animalsPanel.js';
import { Relationships } from '../../systems/relationships.js';
import { esc, lede, chips, purse, rowList, card, more, sectionHead, price, BTN_PLAIN } from './uiKit.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function _tile(game) { return game.world.getTile(game.player.q, game.player.r); }

function petCard(game, a, s) {
    const { player, world } = game;
    const P = PetLife.data();
    const td = (P.temperaments || {})[PetLife.temper(world, a)] || {};
    const gold = _num(player.gold);
    const rows = [];
    let html = `<div style="font-size:11px;color:var(--text-secondary);">${esc(AnimalCompanions.kindName(a))} · ${esc(AnimalCompanions.ageText(a, world))} · ${esc(td.name || 'even-tempered')} · bond ${Math.round(_num(a.bond))} · belly ${Math.round(_num(a.hunger))} · health ${Math.round(_num(a.health, 100))}%</div>`;
    if (a.species === 'dog') {
        const sk = PetLife.skill(a);
        html += chips([['👃', 'Nose', Math.round(sk.track)], ['🛡️', 'Guard', Math.round(sk.guard)], ['🐀', 'Ratting', Math.round(sk.rat)]]);
    }
    if (a.ail) {
        const def = (P.ailments || {})[a.ail.id] || {};
        const cure = def.cure || {};
        const have = Object.entries(cure).every(([g, n]) => _num(player.inventory && player.inventory[g]) >= n);
        const need = Object.entries(cure).map(([g, n]) => `${n} ${g}`).join(' and ');
        const fee = _num(P.vetFee, 6);
        rows.push({
            icon: '🩹', name: `Tend ${esc(def.name || 'its trouble')}`, desc: have ? `Dress it with ${esc(need)} from your packs` : (s ? 'A healer in the town will see to it' : `You need ${esc(need)}, or a healer in a town`),
            side: have ? '' : (s ? price(fee, gold >= fee) : ''), off: !have && (!s || gold < fee), why: s ? 'Your purse is short.' : `You need ${esc(need)}, or a healer in a town.`,
            act: 'petAct', args: ['tend', a.id], tone: 'warn',
        });
    }
    if (a.species === 'hawk') {
        const sg = PetLife.stage(a);
        const moult = PetLife.moulting(world, a);
        html += chips([['🪶', 'Training', esc(sg.name)], ['🧤', 'Manning', Math.round(PetLife.manning(a))], moult ? ['🍂', 'Moulting', `until day ${a.moult.until}`] : null]);
        rows.push({ icon: '🧤', name: 'Hand-feed it on the glove', desc: sg.manned ? 'It stands the glove; this keeps it keen' : 'A little each day and it comes to man', act: 'petAct', args: ['feedHawk', a.id], off: a.manned === _num(world.day), why: 'You have worked with it today.' });
    } else {
        const foods = AnimalCompanions.foodsFor(player, a);
        rows.push({ icon: '🍖', name: 'Feed it', desc: foods.length ? esc(foods[0].id.replace(/_/g, ' ')) : '', off: !foods.length, why: 'Nothing in your packs it eats.', act: 'petAct', args: ['feed', a.id] });
    }
    rows.push({ icon: '🤚', name: 'Pet it', act: 'petAct', args: ['pet', a.id] });
    if (a.pregnant) html += '<div style="font-size:11px;color:#e6c46a;">Heavy with young.</div>';
    html += rowList(rows);
    return card(html, { title: esc(a.name), icon: AnimalCompanions.icon(a), tone: a.ail ? 'warn' : '' });
}

function littersHtml(game, s) {
    const { player, world } = game;
    const litters = PetLife.litters(player);
    if (!litters.length) return '';
    const tile = _tile(game);
    let known = [];
    try {
        known = (tile && Relationships.getNPCsAtSettlement ? Relationships.getNPCsAtSettlement(tile, world, player) : []).filter(n => n && n.id != null && Relationships.getRelationship(player, n.id)).slice(0, 3);
    } catch { known = []; }
    return litters.map(l => {
        const rows = [];
        if (l.weaned && l.n > 0) {
            rows.push({ icon: '🐾', name: 'Keep one', desc: 'Raised as your own, with a bond from the start', act: 'petAct', args: ['keep', l.id] });
            rows.push({ icon: '💰', name: 'Sell one', desc: 'The town buys it, as its purse allows', act: 'petAct', args: ['sell', l.id], off: !s, why: 'Wants a town.' });
            for (const n of known) rows.push({ icon: '🎁', name: `Give one to ${esc(n.firstName || n.name || 'a friend')}`, desc: 'Their regard for you grows', act: 'petAct', args: ['gift', l.id, n.id] });
        }
        const status = l.weaned ? `${l.n} weaned` : `${l.n} not yet weaned (day ${l.weanDay})`;
        return card(rowList(rows) || '<div style="font-size:11px;color:var(--text-secondary);">Too young to leave their dam.</div>', { title: `${esc(l.dam)}'s young`, icon: '🐕', side: esc(status) });
    }).join('');
}

Object.assign(ActionMenu, {
    showPets(game, msg = null) {
        const { player, world } = game;
        const s = (_tile(game) || {}).settlement || null;
        const pets = AnimalCompanions.list(player, world).filter(a => a && a.id !== 'mount' && ['dog', 'cat', 'hawk'].includes(a.species));
        let html = '<div style="font-size:12px;">';
        if (msg) html += card(esc(msg.text), { tone: msg.ok ? 'good' : 'bad' });
        html += chips([purse(player.gold), ['🐾', 'Pets', pets.length]]);
        const grief = PetLife.grieving(player, world);
        if (grief) {
            html += card(`<div style="font-size:11px;">${esc(grief.name)} is mourned until day ${grief.until}.</div>` + (grief.buried ? '' : rowList([{ icon: '⚰️', name: `Lay ${esc(grief.name)} to rest`, desc: 'A burial eases the grief', act: 'petAct', args: ['bury'] }])), { title: 'Grief', icon: '🕯️', tone: 'warn' });
        }
        html += lede('Each animal has its own temper. They sicken now and then: tend them with tallow or herbs from your packs, or pay a healer in a town. Hounds hunt with you in the wilds; hawks must be manned before they will fly. Open Your Animals to rename, keep at a house or let one go.');
        html += pets.length ? pets.map(a => petCard(game, a, s)).join('') : lede('You keep no dog, cat or hawk. A town\'s Livestock Market sells them.');
        const lit = littersHtml(game, s);
        if (lit) html += sectionHead('Litters') + lit;
        const t = _tile(game);
        const hounds = PetLife._hounds(player);
        const hawk = AnimalCompanions._with(player).find(a => a.species === 'hawk');
        const hunt = [];
        if (t && !t.settlement && hounds.length) hunt.push({ icon: '🐕', name: `Run ${esc(hounds[0].name)} on game`, desc: 'Its nose finds what the land holds; a find is meat and a hide', act: 'petAct', args: ['hunt'] });
        if (t && !t.settlement && hawk) hunt.push({ icon: '🦅', name: `Fly ${esc(hawk.name)} at quarry`, desc: 'Small game, if it is manned and out of moult', act: 'petAct', args: ['fly'] });
        if (hunt.length) html += rowList(hunt, 'In the wilds');
        html += more('Your Animals', rowList([{ icon: '🐾', name: 'Rename, keep at a house, take along, let go', act: 'petAct', args: ['animals'], side: '›' }]));
        html += `<div style="margin-top:8px;"><button type="button" data-am-act="closePanel" style="${BTN_PLAIN}">Close</button></div></div>`;
        game.ui.showCustomPanel('🐕 Your Pets', html);
    },

    petAct(game, op, id = null, arg = null) {
        const { player, world } = game;
        const t = _tile(game);
        const s = t && t.settlement ? t.settlement : null;
        let res = null;
        if (op === 'tend') res = PetLife.tend(player, world, id, s);
        else if (op === 'feed') res = AnimalCompanions.feed(player, id, null, world);
        else if (op === 'pet') res = AnimalCompanions.pet(player, id, world);
        else if (op === 'feedHawk') res = PetLife.handFeed(player, world, id);
        else if (op === 'keep') res = PetLife.keepPup(player, world, id);
        else if (op === 'sell') res = s ? PetLife.sellPup(player, world, s, id) : { success: false, reason: 'Wants a town.' };
        else if (op === 'gift') res = PetLife.giftPup(player, world, arg, id);
        else if (op === 'bury') res = PetLife.bury(player, world);
        else if (op === 'hunt') res = PetLife.houndHunt(world, player, t);
        else if (op === 'animals') { AnimalsPanel.show(game); return; }
        else if (op === 'fly') res = PetLife.wildFlight(world, player, t);
        if (game.ui.updateStats) game.ui.updateStats(player, world);
        ActionMenu.showPets(game, res ? { ok: res.success !== false, text: res.success === false ? (res.reason || 'Not possible.') : (res.text || 'Done.') } : null);
    },

});
