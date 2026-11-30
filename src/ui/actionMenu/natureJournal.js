// ActionMenu — 📖 the Nature Journal: what the player has learned of the
// wild (plants and their look-alikes, beasts, fish, trophies), their rank as a
// naturalist and what it unlocks, how the ground hereabouts stands (game, fish
// and forage by the season and what has been taken) and the lean-land news.
// Logic: player/natureLore.js and world/ecology.js; this panel presents it.
import { ActionMenu } from './_ref.js';
import { NatureLore } from '../../player/natureLore.js';
import { Ecology } from '../../world/ecology.js';
import { lede, rowList, sectionHead, BTN_PLAIN, esc } from './uiKit.js';

Object.assign(ActionMenu, {
    /** Open the journal at the player's tile (or the one handed in). */
    showNatureJournal(game, tile = null) {
        const player = game.player;
        const here = tile || game.world.getTile(player.q, player.r);
        const j = NatureLore.journal(game.world, player);
        const rk = j.rank;
        let html = '<div style="max-width: 560px;">';
        html += lede(`${rk.icon} <b>${esc(rk.name)}</b> — ${rk.entries} entr${rk.entries === 1 ? 'y' : 'ies'} in your journal`
            + (rk.next ? `; ${rk.next.left} more to become a ${esc(rk.next.name)}` : ''));
        if (here && here.terrain) {
            const season = Ecology.seasonOf(game.world.day || 0);
            const rows = Ecology.KINDS.map(kind => {
                const a = Ecology.abundance(game.world, here, kind);
                const lab = Ecology.label(a);
                const water = kind === 'fish' ? ` (${Ecology.waterType(game.world, here)} water)` : '';
                return { icon: lab.icon, name: `${kind === 'game' ? 'Game' : kind === 'fish' ? 'Fish' : 'Forage'}: ${lab.text}${water}`, desc: `It is ${season.toLowerCase()}; ${a < 0.45 ? 'let it recover before you take more' : 'there is plenty to take'}.` };
            });
            html += rowList(rows, `This ground (${here.q}, ${here.r})`);
        }
        for (const s of j.sections) {
            if (!s.rows.length) continue;
            html += rowList(s.rows.map(r => ({ icon: r.icon, name: esc(r.name), desc: esc(r.text) })), s.title);
        }
        if (j.lands.length) html += rowList(j.lands.map(t => ({ icon: '🥀', name: esc(t) })), 'Lands running thin');
        if (j.news.length) html += rowList(j.news.map(t => ({ icon: '🗣️', name: esc(t) })), 'What the hunters say');
        if (!j.sections.some(s => s.rows.length)) html += lede('Your journal is empty. Learn the land by living on it: forage, hunt, fish, read the sign.');
        html += sectionHead('What it unlocks');
        html += lede('Observer: the kind of beast from its tracks. Woodsman: how old the sign is and which beasts are about. Naturalist: the danger and the rut. Master: the wind and its meaning. Each rank sharpens your eye for plants, your bait and your eye for a trophy.');
        html += `<button data-am-act="closePanel" style="${BTN_PLAIN}">Close</button></div>`;
        game.ui.showCustomPanel('📖 Nature Journal', html);
    },
});
