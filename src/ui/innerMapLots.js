// ============================================
// INNER MAP LOTS — the menu for building lots and houses to let
// ============================================
// The UI half of world/innerMap/lots.js and systems/lots.js. On a town map:
//
//   - a lot for sale: its size and price, and Buy;
//   - the player's own lot: the build menu, its property placed within it;
//   - someone else's lot: whose it is (and what they're raising);
//   - anywhere else in town: no building — land in town goes by the lot;
//   - a vacant house: rent by the day or buy; a rented one: give it up, or buy.

import { InnerMap } from '../world/innerMap.js';
import { LotBook } from '../world/lotBook.js';
import { Lots } from '../systems/lots.js';
import { ActionMenu } from './actionMenu.js';
import { Utils } from '../core/utils.js';

function _settlement(game) {
    const wt = game && game.world && game.player ? game.world.getTile(game.player.q, game.player.r) : null;
    return { wt, s: (wt && wt.settlement) || null };
}

/** The panel of every lot and house the player holds (ui/actionMenu/townLots.js). */
const PANEL_ITEM = { type: 'action', action: 'lot_panel', label: 'Your Lots & Town Houses', icon: '🏘️', desc: 'Tenants, rents, letting and selling' };

export const InnerMapLots = {
    /** Build-menu items for a tile on a town map, or null when the tile isn't in town (the usual build menu then). */
    tileItems(game, tile, q, r) {
        const { wt, s } = _settlement(game);
        if (!s || InnerMap._insideBuilding) return null;
        const at = InnerMap.lotAt(q, r);
        const items = [{ type: 'separator' }];
        // A temple or shrine for the town (one to a town: player/playerReligion.js buildReligiousBuilding)
        const temple = wt && !wt.religiousBuilding
            ? { type: 'action', action: 'town_temple', label: 'Raise a Temple or Shrine', icon: '⛩️', desc: 'A house of your faith for the town: it wins followers in the land around it' }
            : null;
        if (!at) {
            items.push({ type: 'header', label: '🏗️ Build' });
            items.push({ type: 'disabled', label: '📜 Not for building', desc: 'Land in town goes by the lot. Look for the staked-out lots along the streets.' });
            items.push({ type: 'action', action: 'lot_panel', label: 'Build Housing to Let', icon: '🏘️', desc: 'A cottage, row houses, a tenement, apartments: a free lot bought for it' });
            if (temple) items.push(temple);
            return items;
        }
        const { lot, rec, price, mine } = at;
        if (!rec) {
            items.push({ type: 'header', label: `📜 Building Lot — ${lot.w}×${lot.h}` });
            items.push({ type: 'action', action: 'lot_buy', label: `Buy this Lot (${Utils.formatGold(price)}g)`, icon: '💰', desc: 'Yours to build on, within its stakes', lot });
            return items;
        }
        if (mine) {
            items.push({ type: 'header', label: `📜 Your Lot — ${lot.w}×${lot.h}` });
            if (rec.built) {
                const b = rec.built;
                // (a property of yours on it goes up at the builders' pace: systems/construction.js)
                const prop = (wt && wt.playerProperties || []).find(p => p && p.lotId === lot.id);
                const going = (b.readyDay != null && Number(game.world.day) < b.readyDay) || !!(prop && prop.underConstruction);
                const tenant = b.rooms ? ` — ${(b.lodgers || []).length} of ${b.rooms} ${b.letBy === 'bed' ? 'beds' : 'rooms'} let` : b.flats ? ` — ${(b.flatTenants || []).length} of ${b.flats} flats let` : b.tenant ? ` — let to ${b.tenant.name}` : '';
                items.push({ type: 'disabled', label: `🏠 ${b.rooms || b.flats || b.letKind ? `Your ${String(b.name || 'tenement').toLowerCase()}` : b.kind === 'house' ? 'Your house to let' : (b.name || 'Your building')} ${going ? 'is going up' : 'stands here'}${tenant}` });
            } else {
                items.push({ type: 'action', action: 'lot_build', label: 'Build on this Lot', icon: '🏗️', desc: 'A farm, workshop, shop, tavern... within the lot', lot });
                if (temple) items.push(temple);
                items.push({ type: 'action', action: 'lot_house', label: `Build a House to Let (${Utils.formatGold(LotBook.houseCost(s.type))}g)`, icon: '🏠', desc: `Stands in ${LotBook.houseDays(s.type)} days; a tenant pays you rent each day`, lot });
                // (a tenement or row houses, let by the room: systems/lots.js, world/townHousing.js)
                for (const t of Lots.tenementKinds(s, game && game.player)) {
                    items.push({ type: 'action', action: 'lot_tenement', kind: t.id, label: `Build ${t.name}${/to let/i.test(t.name) ? '' : ' to Let'} (${Utils.formatGold(t.cost)}g)`, icon: t.icon || '🏘️', desc: t.desc, lot });
                }
            }
            items.push(PANEL_ITEM);
            return items;
        }
        items.push({ type: 'header', label: '📜 A Sold Lot' });
        const what = rec.built && rec.built.type ? ` — a ${String(rec.built.type).replace(/_/g, ' ')} going up` : '';
        items.push({ type: 'disabled', label: `👤 ${rec.holderName}${what}` });
        return items;
    },

    /** Items for a vacant (or the player's rented/bought) house. */
    buildingItems(game, building) {
        if (!building || !building._vacancy) return [];
        const { s } = _settlement(game);
        if (!s) return [];
        const v = LotBook.vacancy(s, building._vacancy);
        const items = [];
        if (!v) {
            items.push({ type: 'disabled', label: '🔑 Standing empty — to let or for sale' });
            items.push({ type: 'action', action: 'vacancy_rent', label: `Rent it (${Utils.formatGold(Lots.houseRent(s))}g a day)`, icon: '🔑', desc: 'Paid at each day\'s end. Miss it and you\'re out.', building });
            items.push({ type: 'action', action: 'vacancy_buy', label: `Buy it (${Utils.formatGold(LotBook.salePrice(s.type))}g)`, icon: '💰', desc: 'Yours outright', building });
        } else if (v.holder === 'player' && v.status === 'rented') {
            items.push({ type: 'disabled', label: `🔑 You rent it at ${Utils.formatGold(v.rent)}g a day` });
            items.push({ type: 'action', action: 'vacancy_buy', label: `Buy it outright (${Utils.formatGold(LotBook.salePrice(s.type))}g)`, icon: '💰', desc: 'No more rent', building });
            items.push({ type: 'action', action: 'vacancy_leave', label: 'Give up the House', icon: '🚪', desc: 'Hand back the key', building });
            items.push(PANEL_ITEM);
        } else if (v.holder === 'player') {
            items.push({ type: 'disabled', label: v.tenant ? `🔑 Let to ${v.tenant.name} at ${Utils.formatGold(v.tenant.rent)}g a day` : v.let ? '🔑 Yours — to let, no tenant yet' : '🏠 Yours outright' });
            items.push(PANEL_ITEM);
        }
        return items;
    },

    /** Run a lot action. Returns true when it was one of ours. */
    handle(game, item) {
        const { wt, s } = _settlement(game);
        const note = (res, title) => {
            if (res.success) game.ui.showNotification(title, res.text, 'success');
            else game.ui.showNotification('Cannot', res.reason, 'error');
            if (res.success && game.ui.updateStats) game.ui.updateStats(game.player, game.world);
        };
        switch (item.action) {
            case 'lot_buy':
                note(Lots.buyLot(game.player, game.world, s, item.lot), '📜 Lot Bought');
                return true;
            case 'lot_house':
                note(Lots.buildHouseOnLot(game.player, game.world, s, item.lot.id), '🏗️ A House Going Up');
                return true;
            case 'lot_tenement':
                note(Lots.buildTenementOnLot(game.player, game.world, s, item.lot.id, item.kind), '🏗️ Going Up');
                return true;
            case 'town_temple':
                if (wt) ActionMenu.handleAction(game, wt, 'build_temple');
                return true;
            case 'lot_panel':
                if (typeof ActionMenu.showTownLots === 'function') ActionMenu.showTownLots(game);
                return true;
            case 'lot_build': {
                const ok = Lots.canBuildOnLot(s, item.lot.id);
                if (!ok.ok) { game.ui.showNotification('Cannot Build', ok.reason, 'error'); return true; }
                InnerMap._pendingLot = item.lot.id;
                if (wt) ActionMenu.handleAction(game, wt, 'build_property');
                return true;
            }
            case 'vacancy_rent':
            case 'vacancy_buy':
            case 'vacancy_leave': {
                const b = item.building;
                const base = String(b.name || 'the house').replace(/ \((To Let|Rented|Yours)\)$/, '');
                const fn = item.action === 'vacancy_rent' ? 'rentHouse' : item.action === 'vacancy_buy' ? 'buyHouse' : 'leaveHouse';
                const res = Lots[fn](game.player, game.world, s, b._vacancy, base);
                note(res, item.action === 'vacancy_leave' ? '🚪 Moved Out' : '🔑 A House in Town');
                if (res.success) {
                    if (item.action === 'vacancy_leave') { b.isPlayerOwned = false; }
                    InnerMap._applyLotHolders(s);
                }
                return true;
            }
        }
        return false;
    },

    /**
     * After a property is built in town (ui/actionMenu/build.js; PlayerEconomy.buildProperty has
     * bound it to its lot): it stands on that lot, a building of its kind (world/innerMap/lots.js).
     */
    afterBuild(game, worldTile, property) {
        const lotId = (property && property.lotId) || InnerMap._pendingLot;
        InnerMap._pendingLot = null;
        InnerMap._pendingPropertyPosition = null;
        if (!lotId || !property) return;
        const s = worldTile && worldTile.settlement;
        if (property.lotId !== lotId) Lots.buildOnLot(game.player, game.world, s, lotId, property);
        if (typeof InnerMap.placePropertyOnInnerMap === 'function') InnerMap.placePropertyOnInnerMap(worldTile, property, worldTile.q, worldTile.r);
    },
};
