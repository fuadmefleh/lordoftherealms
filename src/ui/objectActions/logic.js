// Object-action helper + modal functions (stateless; take game as a param).
import { InnerMap } from '../../world/innerMap.js';
import { PlayerCoin } from '../../player/playerCoin.js';
import { Hotbar } from '../hotbar.js';
import { PlayerInventory } from '../../player/inventory.js';
import { FOOD_ITEMS, HEAL_ITEMS, MODAL_STYLE, MODAL_HEADER_STYLE, MODAL_BODY_STYLE, MODAL_FOOTER_STYLE } from './data.js';
import { Crafting } from '../../player/crafting.js';
import { CraftWorks } from '../../player/craftWorks.js';
import { PracticeSkills } from '../../systems/practiceSkills.js';
import { Ailments } from '../../systems/ailments.js';
import { Endurance } from '../../player/endurance.js';
import { Grades } from '../../core/grades.js';
import { MinigameHost, startForge } from '../minigames/index.js';
import { OBJECT_ACTIONS } from './actions.js';
import { goodInfoIcon } from '../goodInfo.js';
import { FoodSkills } from '../../systems/foodSkills.js';
import { Household } from '../../player/household.js';
import { Utils } from '../../core/utils.js';

export function _getPlayerFoods(game) {
    const inv = game.player.inventory || {};
    const foods = [];
    for (const [id, def] of Object.entries(FOOD_ITEMS)) {
        const qty = inv[id] || 0;
        if (qty > 0) foods.push({ id, qty, ...def });
    }
    return foods;
}

export function _getCookableItems(game) {
    return Crafting.recipes('cook').filter(r => Crafting.canCraft(game.player, r));
}

/** Any recipe of this station the player has the materials for. */
export function _canWorkStation(game, station) {
    return Crafting.recipes(station).some(r => Crafting.canCraft(game.player, r));
}

export function _canCraftRecipe(game, recipe) {
    return Crafting.canCraft(game.player, recipe);
}

export function _consumeIngredients(game, ingredients) {
    if (!game.player.inventory) game.player.inventory = {};
    for (const [item, amt] of Object.entries(ingredients)) {
        game.player.inventory[item] = Math.max(0, (game.player.inventory[item] || 0) - amt);
        if (game.player.inventory[item] <= 0) delete game.player.inventory[item];
    }
}

/** Add results to the inventory; returns the PlayerInventory.addItems summary (dropped = didn't fit). */
export function _giveResults(game, results) {
    if (!game.player.inventory) game.player.inventory = {};
    return PlayerInventory.addItems(game.player, results);
}

/** The world tile of the settlement the player is visiting, or null. */
export function _settlementTile(game) {
    const tile = game.world && game.world.getTile ? game.world.getTile(game.player.q, game.player.r) : null;
    return tile && tile.settlement ? tile : null;
}

export function _advanceTime(hours) {
    // The clock keeps whole hours (timeOfDay) and the minutes of the hour on
    // _timeAccumulator (of TIME_SCALE): a part hour (a 42-minute piece at the
    // forge) goes on the minutes; whole hours start the next hour fresh
    const whole = Math.floor(hours + 1e-9);
    const frac = Math.max(0, hours - whole);
    InnerMap.timeOfDay += whole;
    if (frac > 1e-6) {
        const scale = InnerMap.TIME_SCALE || 60;
        let acc = (whole > 0 ? 0 : (InnerMap._timeAccumulator || 0)) + frac * scale;
        if (acc >= scale) { acc -= scale; InnerMap.timeOfDay += 1; }
        InnerMap._timeAccumulator = acc;
    } else {
        // Reset accumulator so the next partial hour starts fresh
        InnerMap._timeAccumulator = 0;
    }
    // Handle day rollover
    while (InnerMap.timeOfDay >= 24) {
        InnerMap.timeOfDay -= 24;
        if (typeof InnerMap.endDay === 'function') {
            InnerMap.endDay();
        }
    }
}

export function _applyEffects(game, effects) {
    if (!effects || !game.player.modifyNeed) return;
    for (const [need, amount] of Object.entries(effects)) {
        game.player.modifyNeed(need, amount);
    }
}

export function _btn(label, primary = false, onclick = '') {
    const bg = primary
        ? 'background:var(--gold, #f5c542);color:#1a1a2e;font-weight:700;'
        : 'background:rgba(255,255,255,0.08);color:#ccc;';
    return `<button onclick="${onclick}" style="${bg}border:none;border-radius:6px;padding:8px 18px;cursor:pointer;font-size:13px;font-family:inherit;transition:filter .15s" onmouseenter="this.style.filter='brightness(1.15)'" onmouseleave="this.style.filter=''">${label}</button>`;
}

export function _removeModal(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
}

/**
 * The sleep window. opts (ui/objectActions/furniture.js): mult — how well one
 * sleeps in this bed (a rented suite more, a stranger's less: player/furnitureActions.js
 * bedAccess); note — the header line; before(hours) — run as you lie down: false
 * stops the sleep (found in a stranger's bed), a string is added to the notice.
 */
export function _showSleepModal(game, objDef, cost = 0, opts = {}) {
    _removeModal('objActionModal');
    const id = 'objActionModal';
    const modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = MODAL_STYLE;

    const currentHour = Math.floor(InnerMap.timeOfDay || 8);
    const maxHours = Math.max(1, 24 - currentHour);
    // A good bed of your own: sleep restores more (data/furniture.json restBonus)
    // (and your own bedchamber, by its furniture and how clean the maids keep it: player/household.js)
    const own = InnerMap.isOwnHome && InnerMap.isOwnHome() ? Household.sleepBonus(game.player, InnerMap.furnishHomeKey()) : 0;
    const bed = (1 + Math.max(0, Number(objDef && objDef.restBonus) || 0) + own) * (Number.isFinite(opts.mult) && opts.mult > 0 ? opts.mult : 1);
    const energyFor = h => Math.round(_calcSleepEnergy(h) * bed * Endurance.recoveryMult(game.player)); // (more for the hardy: player/endurance.js)
    const healthFor = h => Math.round(_calcSleepHealth(h) * bed);
    const comfortFor = h => Math.round(_calcSleepComfort(h) * bed);
    const suggestedHours = Math.min(8, maxHours);

    modal.innerHTML = `
        <div style="${MODAL_HEADER_STYLE}">
            <span style="font-size:28px">🛏️</span>
            <div>
                <div style="font-family:var(--font-display,'Cinzel',serif);font-size:16px;color:var(--gold,#f5c542)">Sleep</div>
                <div style="font-size:11px;color:#999">${cost > 0 ? `A night's lodging costs ${Utils.formatGold(cost)} gold` : opts.note ? `${opts.note}${bed !== 1 ? `: sleep restores ${Math.round(Math.abs(bed - 1) * 100)}% ${bed > 1 ? 'more' : 'less'}` : ''}` : bed > 1 ? `A good bed: sleep restores ${Math.round((bed - 1) * 100)}% more` : 'Rest to recover energy and health'}</div>
            </div>
        </div>
        <div style="${MODAL_BODY_STYLE}">
            <div style="display:flex;align-items:center;gap:10px">
                <span style="font-size:13px;color:#aaa;white-space:nowrap">Hours:</span>
                <input type="range" id="sleepHoursRange" min="1" max="${maxHours}" value="${suggestedHours}" style="flex:1;accent-color:var(--gold,#f5c542)">
                <span id="sleepHoursLabel" style="font-size:18px;font-weight:700;color:var(--gold,#f5c542);min-width:32px;text-align:center">${suggestedHours}</span>
            </div>
            <div style="background:rgba(255,255,255,0.04);border-radius:6px;padding:10px 12px;font-size:12px;line-height:1.7">
                <div>⏰ Current time: <strong>${_formatHour(currentHour)}</strong></div>
                <div id="sleepWakeTime">🌅 Wake at: <strong>${_formatHour(currentHour + suggestedHours)}</strong></div>
                <div style="margin-top:6px;border-top:1px solid rgba(255,255,255,0.06);padding-top:6px">
                    <div>💤 Energy restored: <span style="color:#5ddb6a" id="sleepEnergyPreview">+${energyFor(suggestedHours)}</span></div>
                    <div>❤️ Health restored: <span style="color:#e86a6a" id="sleepHealthPreview">+${healthFor(suggestedHours)}</span></div>
                    <div>🛋️ Comfort: <span style="color:#6ab8db" id="sleepComfortPreview">+${comfortFor(suggestedHours)}</span></div>
                </div>
            </div>
        </div>
        <div style="${MODAL_FOOTER_STYLE}">
            ${_btn('Cancel', false, `document.getElementById('${id}').remove()`)}
            ${_btn(cost > 0 ? `💤 Sleep (${Utils.formatGold(cost)}g)` : '💤 Sleep', true, `window._execSleep()`)}
        </div>
    `;
    document.body.appendChild(modal);

    // Wire up slider
    const slider = document.getElementById('sleepHoursRange');
    slider.addEventListener('input', () => {
        const h = parseInt(slider.value);
        document.getElementById('sleepHoursLabel').textContent = h;
        document.getElementById('sleepWakeTime').innerHTML = `🌅 Wake at: <strong>${_formatHour(currentHour + h)}</strong>`;
        document.getElementById('sleepEnergyPreview').textContent = `+${energyFor(h)}`;
        document.getElementById('sleepHealthPreview').textContent = `+${healthFor(h)}`;
        document.getElementById('sleepComfortPreview').textContent = `+${comfortFor(h)}`;
    });

    window._execSleep = () => {
        const hours = parseInt(document.getElementById('sleepHoursRange').value);
        _removeModal(id);
        if (cost > 0) {
            if ((game.player.gold || 0) < cost) {
                game.ui.showNotification('🛏️ Lodging', `You can't afford a room (${Utils.formatGold(cost)} gold).`, 'error');
                delete window._execSleep;
                return;
            }
            // (the innkeeper is the town's: the room money into its purse)
            PlayerCoin.pay(game.world, game.player, cost, PlayerCoin.townHere(game.world, game.player), 'lodging');
        }
        const told = typeof opts.before === 'function' ? opts.before(hours) : null;
        if (told === false) { delete window._execSleep; return; }
        _advanceTime(hours);
        if (game.player.modifyNeed) {
            game.player.modifyNeed('energy', energyFor(hours));
            game.player.modifyNeed('comfort', comfortFor(hours));
        }
        const hpGain = healthFor(hours);
        if (hpGain > 0) {
            const hp = game.player.health != null ? game.player.health : 100;
            game.player.health = Math.min(game.player.maxHealth || 100, hp + hpGain);
        }
        game.ui.showNotification('💤 Slept', `You slept for ${hours} hours and feel refreshed.${typeof told === 'string' && told ? ` ${told}` : ''}`, 'success');
        game.ui.updateStats(game.player, game.world);
        Hotbar.refresh();
        delete window._execSleep;
    };
}

export function _calcSleepEnergy(hours) { return Math.round(hours * 8 + 5); }

export function _calcSleepHealth(hours) { return Math.round(hours * 2); }

export function _calcSleepComfort(hours) { return Math.round(hours * 4 + 5); }

export function _formatHour(h) {
    h = ((h % 24) + 24) % 24;
    if (h === 0) return '12:00 AM';
    if (h < 12) return `${h}:00 AM`;
    if (h === 12) return '12:00 PM';
    return `${h - 12}:00 PM`;
}

export function _showEatModal(game, objDef) {
    _removeModal('objActionModal');
    const foods = _getPlayerFoods(game);
    if (!foods.length) { game.ui.showNotification('🍽️ No Food', 'You have nothing to eat.', 'error'); return; }

    const id = 'objActionModal';
    const modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = MODAL_STYLE;

    let foodListHtml = foods.map((f, i) => `
        <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:rgba(255,255,255,0.03);border-radius:6px;cursor:pointer;transition:background .15s"
             onmouseenter="this.style.background='rgba(245,197,66,0.1)'"
             onmouseleave="this.style.background='rgba(255,255,255,0.03)'"
             onclick="window._execEat('${f.id}')">
            <span style="font-size:22px">${f.icon}</span>
            <div style="flex:1">
                <div style="font-size:13px;font-weight:600">${f.label} <span style="color:#888;font-weight:400">×${f.qty}</span> ${Crafting.qualityHtml(game.player, f.id)}</div>
                <div style="font-size:11px;color:#888">${Grades.hasGraded(game.player, f.id) ? 'The best is eaten first · ' : ''}🍖 +${Math.round(f.hunger * FoodSkills.heartyMult(game.player, f.id))} hunger${f.energy ? ` · ⚡ +${f.energy} energy` : ''}${f.fun ? ` · 🎉 +${f.fun} fun` : ''}${FoodSkills.heartyMult(game.player, f.id) > 1 ? ' · 🍳 your cooking' : ''}</div>
            </div>
        </div>
    `).join('');

    modal.innerHTML = `
        <div style="${MODAL_HEADER_STYLE}">
            <span style="font-size:28px">🍽️</span>
            <div>
                <div style="font-family:var(--font-display,'Cinzel',serif);font-size:16px;color:var(--gold,#f5c542)">Eat</div>
                <div style="font-size:11px;color:#999">Choose something to eat</div>
            </div>
        </div>
        <div style="${MODAL_BODY_STYLE}">
            ${foodListHtml}
        </div>
        <div style="${MODAL_FOOTER_STYLE}">
            ${_btn('Cancel', false, `document.getElementById('${id}').remove()`)}
        </div>
    `;
    document.body.appendChild(modal);

    window._execEat = (foodId) => {
        const def = FOOD_ITEMS[foodId];
        if (!def) return;
        const inv = game.player.inventory || {};
        if ((inv[foodId] || 0) <= 0) return;
        // A fine meal nourishes more than a burnt one (player/crafting.js)
        const q = Crafting.consume(game.player, foodId, 1);
        // A practised cook's dish fills more (systems/foodSkills.js: cooking hearty)
        const hearty = FoodSkills.heartyMult(game.player, foodId);
        inv[foodId]--;
        if (inv[foodId] <= 0) delete inv[foodId];
        if (game.player.modifyNeed) {
            if (def.hunger) game.player.modifyNeed('hunger', Math.round(def.hunger * q * hearty));
            if (def.energy) game.player.modifyNeed('energy', def.energy > 0 ? Math.round(def.energy * q * hearty) : def.energy);
            if (def.fun) game.player.modifyNeed('fun', Math.round(def.fun * q));
            if (def.social) game.player.modifyNeed('social', def.social);
            if (def.comfort) game.player.modifyNeed('comfort', Math.round(def.comfort * q));
        }
        const fed = FoodSkills.afterEating(game.player, foodId);
        _removeModal(id);
        const extra = `${hearty > 1 ? ` Your cooking makes the most of it (+${Math.round((hearty - 1) * 100)}%).` : ''}${fed ? ` Well fed: hunger comes back ${Math.round(fed.slower * 100)}% slower for ${fed.hours} hours.` : ''}`;
        game.ui.showNotification(`${def.icon} Ate ${def.label}`, (q > 1.05 ? 'Excellent fare! Hunger restored, and then some.' : q < 0.95 ? 'Poor stuff, but it fills a hole.' : 'Mmm, delicious! Hunger restored.') + extra, 'success');
        game.ui.updateStats(game.player, game.world);
        Hotbar.refresh();
        delete window._execEat;
    };
}

/**
 * The crafting modal for one station (cook, craft, smelt, brew, tan). The
 * rules — odds, failure, quality, rank — are player/crafting.js; smithing
 * recipes are worked at the Forge minigame, whose score feeds the quality.
 */
export function _showRecipeModal(game, objDef, title, icon, station) {
    _removeModal('objActionModal');
    const id = 'objActionModal';
    const modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = MODAL_STYLE;
    // (recipes still to be learned stay out of sight: player/craftDepth.js)
    const recipes = (Array.isArray(station) ? station : Crafting.recipes(station)).filter(r => Crafting.knows(game.player, r));
    const building = InnerMap._insideBuilding || null;
    const hereTile = game.world && game.world.getTile ? game.world.getTile(game.player.q, game.player.r) : null;
    const hereTown = (hereTile && hereTile.settlement) || null;
    const rank = Crafting.rank(game.player);

    const recipeHtml = recipes.map((r, i) => {
        const lockWhy = Crafting.blocked(game.player, r, { building });
        const canMake = Crafting.canCraft(game.player, r) && !lockWhy;
        const opacity = canMake ? '1' : '0.4';
        const cursor = canMake ? 'cursor:pointer;' : 'cursor:not-allowed;';
        const ingredientStr = Object.entries(r.ingredients).map(([k, v]) => {
            const has = (game.player.inventory || {})[k] || 0;
            const color = has >= v ? '#5ddb6a' : '#e86a6a';
            return `<span style="color:${color}">${k.replace(/_/g, ' ')}${goodInfoIcon(k)} ${has}/${v}</span>`;
        }).join(' · ');
        const resultStr = Object.entries(r.result).map(([k, v]) => `${v}× ${k.replace(/_/g, ' ')}${goodInfoIcon(k)}`).join(', ');
        const odds = Crafting.odds(game.player, r, { building });
        const sk = Crafting.skillDef(odds.skill);
        // The odds of each grade (core/grades.js): the likely ones, coloured
        const gradeOdds = r.quality === false ? '' : Grades.list()
            .map((g, gi) => ({ g, p: odds.dist[gi] }))
            .filter(x => x.p >= 0.03)
            .map(x => `<span style="color:${x.g.color}">${x.g.name} ${Math.round(x.p * 100)}%</span>`).join(' ');
        const lvStr = sk.practice ? `Lv ${PracticeSkills.level(game.player, sk.practice)}` : odds.level.toFixed(1);
        const mins = Math.round(Crafting.hoursFor(game.player, r, odds.speed) * 60);
        const fuelP = odds.depth ? odds.depth.parts.fuel : null;
        const depthStr = [
            fuelP && fuelP.need > 0 ? (fuelP.cold ? `<span style="color:#e8a06a">🥶 no fuel: works cold</span>` : `🔥 ${fuelP.need} ${fuelP.item.replace(/_/g, ' ')}`) : '',
            odds.parts.tool ? `${odds.parts.tool.condition < 25 ? '⚠️ ' : ''}tool ${Math.round(odds.parts.tool.condition)}%` : '',
            odds.depth && odds.depth.parts.upgrades.ids.length ? `🏗️ ${odds.depth.parts.upgrades.ids.map(x => x.replace(/_/g, ' ')).join(', ')}` : '',
            odds.depth && odds.depth.parts.familiarity > 0 ? `✋ practised +${odds.depth.parts.familiarity}` : '',
            lockWhy ? `<span style="color:#e86a6a">🔒 ${lockWhy}</span>` : '',
        ].filter(Boolean).join(' · ');
        const oddsStr = `${sk.icon} ${sk.name} ${lvStr} · Fail ${Math.round(odds.fail * 100)}%${sk.practice ? ` · ⏱️ ${mins} min` : ''}${r.smith ? ' · ⚒️ forge work' : ''}${odds.parts.tool ? ` · 🔧 ${odds.parts.tool.item.replace(/_/g, ' ')}` : ''}`;
        return `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:rgba(255,255,255,0.03);border-radius:6px;opacity:${opacity};${cursor}transition:background .15s"
                 ${canMake ? `onmouseenter="this.style.background='rgba(245,197,66,0.1)'" onmouseleave="this.style.background='rgba(255,255,255,0.03)'" onclick="window._execRecipe(${i})"` : ''}>
                <span style="font-size:22px">${r.icon}</span>
                <div style="flex:1">
                    <div style="font-size:13px;font-weight:600">${r.label}</div>
                    <div style="font-size:11px;color:#888">${r.desc}</div>
                    <div style="font-size:10px;margin-top:2px">Needs: ${ingredientStr}</div>
                    <div style="font-size:10px;color:#6ab8db">Yields: ${resultStr}</div>
                    <div style="font-size:10px;color:#b9a77a">${oddsStr}</div>
                    ${gradeOdds ? `<div style="font-size:10px">${gradeOdds}</div>` : ''}
                    ${depthStr ? `<div style="font-size:10px;color:#9d937c">${depthStr}</div>` : ''}
                </div>
            </div>
        `;
    }).join('');

    const shop = recipes.length ? Crafting.workshopBonus(recipes[0], building) : 0;
    // The skills these recipes use (data/craftGrades.json), and the overall rank
    const skillIds = [...new Set(recipes.map(r => Crafting.skillOf(r)))];
    const skillStr = [...new Map(skillIds.map(sid => { const si = Crafting.skillInfo(game.player, sid); return [si.id, si]; })).values()]
        .map(si => (si.practice ? `${si.icon} ${si.name} Lv ${si.practiceLevel} (${si.title}${si.need ? ` · ${Math.floor(si.xp)}/${si.need} xp` : ''})` : `${si.icon} ${si.name} ${si.level.toFixed(1)} (${si.title})`)).join(' · ');
    const rankLine = `${skillStr}<br>${rank.icon} ${rank.name} crafter (${Math.floor(rank.xp)} xp${rank.next ? ` · ${rank.next.name} at ${rank.next.at}` : ''})${shop ? ' · 🏛️ proper workshop' : ''}`;
    modal.innerHTML = `
        <div style="${MODAL_HEADER_STYLE}">
            <span style="font-size:28px">${icon}</span>
            <div>
                <div style="font-family:var(--font-display,'Cinzel',serif);font-size:16px;color:var(--gold,#f5c542)">${title}</div>
                <div style="font-size:11px;color:#999">${rankLine}</div>
            </div>
        </div>
        <div style="${MODAL_BODY_STYLE}">
            ${recipeHtml || '<div style="color:#888;font-size:13px;text-align:center;padding:20px">No recipes available with your current materials.</div>'}
        </div>
        <div style="${MODAL_FOOTER_STYLE}">
            ${_btn('Cancel', false, `document.getElementById('${id}').remove()`)}
        </div>
    `;
    document.body.appendChild(modal);

    const finish = (recipe, res) => {
        if (res.full) {
            game.ui.showNotification('🎒 Inventory Full', res.reason || PlayerInventory.fullMessage(game.player), 'warning');
            return;
        }
        if (!res.success && !res.failed) {
            game.ui.showNotification(`${recipe.icon} ${recipe.label}`, res.reason || 'You cannot make that.', 'error');
            return;
        }
        _advanceTime(res.hours > 0 ? res.hours : 1);
        if (res.failed) {
            const scrapStr = res.salvaged && Object.keys(res.salvaged).length ? ` You save ${PlayerInventory.describe(res.salvaged)} of scrap.` : '';
            game.ui.showNotification(`${recipe.icon} Spoiled`, `The work went wrong — you lost ${PlayerInventory.describe(res.lost) || 'nothing'}.${scrapStr} (+${Crafting.practiceXp(res.skill, res.xp)} ${Crafting.skillDef(res.skill).name.toLowerCase()} xp)`, 'warning');
        } else {
            const resultStr = Object.entries(res.results).map(([k, v]) => `${v}× ${k.replace(/_/g, ' ')}`).join(', ');
            const q = res.quality ? ` ${res.tierIcon} ${res.tierName}` : '';
            game.ui.showNotification(`${recipe.icon} ${recipe.label}`, `Produced${q} ${resultStr}!${res.spare ? ' (a spare piece from the same stuff)' : ''} (+${Crafting.practiceXp(res.skill, res.xp)} ${Crafting.skillDef(res.skill).name.toLowerCase()} xp)`, res.tier >= 2 ? 'success' : res.tier < 1 ? 'warning' : 'info');
        }
        if (res.levelUp) game.ui.showNotification(`${res.levelUp.icon} ${res.levelUp.name} Improved`, res.levelUp.text, 'success');
        if (res.skillUp) game.ui.showNotification(`${res.skillUp.icon} ${res.skillUp.name}`, `Your ${res.skillUp.name.toLowerCase()} improves to ${res.skillUp.level.toFixed(1)} (${res.skillUp.title}).`, 'success');
        if (res.toolWorn) game.ui.showNotification('🔧 Tool Worn Out', 'A tool wore out at the work: mend them before they go (Craft & Trade).', 'info');
        else if (res.toolCondition != null && res.toolCondition > 0 && res.toolCondition <= 25) game.ui.showNotification('🔧 Tool Worn', `Your tool is badly worn (${Math.round(res.toolCondition)}%): mend it soon.`, 'info');
        if (res.mark) game.ui.showNotification('✒️ Your Mark', `${res.mark.entry.name} carries your name: it will fetch more, and your renown grows (+${res.mark.renown}).`, 'success');
        if (res.success && hereTown) for (const n of CraftWorks.afterCraft(game.player, hereTown, res)) game.ui.showNotification('🏛️ The Guild', n, 'info');
        if (res.rankUp) game.ui.showNotification(`${res.rankUp.icon} ${res.rankUp.name}`, `Your craft improves: you are now a ${res.rankUp.name}.`, 'success');
        game.ui.updateStats(game.player, game.world);
        Hotbar.refresh();
    };

    window._execRecipe = (idx) => {
        const recipe = recipes[idx];
        if (!recipe || !Crafting.canCraft(game.player, recipe) || Crafting.blocked(game.player, recipe, { building })) return;
        _removeModal(id);
        delete window._execRecipe;
        if (recipe.smith) {
            // Smithing is worked at the forge: the minigame's score sets the quality
            const host = new MinigameHost(game, { title: `🔥 ${recipe.label}`, height: 380 });
            startForge(host, {
                strength: (game.player.strength || 5) + Crafting.forgeBonus(game.player, recipe),
                onComplete: (scorePercent) => {
                    host.close();
                    // The forge's own window goes too (a day's labour replaces it with its
                    // pay panel; here nothing else would, and it stayed up, dead)
                    if (game.ui && typeof game.ui.hideCustomPanel === 'function') game.ui.hideCustomPanel();
                    finish(recipe, Crafting.craft(game.player, recipe, { building, forgeScore: scorePercent, world: game.world, settlement: hereTown }));
                },
            });
            return;
        }
        finish(recipe, Crafting.craft(game.player, recipe, { building, world: game.world, settlement: hereTown }));
    };
}

export function _showFishModal(game, objDef) {
    _removeModal('objActionModal');
    const id = 'objActionModal';
    const modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = MODAL_STYLE;

    modal.innerHTML = `
        <div style="${MODAL_HEADER_STYLE}">
            <span style="font-size:28px">🎣</span>
            <div>
                <div style="font-family:var(--font-display,'Cinzel',serif);font-size:16px;color:var(--gold,#f5c542)">Fishing</div>
                <div style="font-size:11px;color:#999">Cast your line and wait for a bite</div>
            </div>
        </div>
        <div style="${MODAL_BODY_STYLE}">
            <div style="text-align:center;padding:10px">
                <div id="fishStatus" style="font-size:15px;margin-bottom:12px">🌊 Casting your line...</div>
                <div style="width:100%;height:8px;background:rgba(255,255,255,0.1);border-radius:4px;overflow:hidden">
                    <div id="fishBar" style="height:100%;width:0%;background:var(--gold,#f5c542);border-radius:4px;transition:width 0.3s"></div>
                </div>
                <div id="fishTimer" style="font-size:11px;color:#888;margin-top:6px">Waiting...</div>
            </div>
        </div>
        <div style="${MODAL_FOOTER_STYLE}">
            ${_btn('Cancel', false, `window._cancelFishing()`)}
        </div>
    `;
    document.body.appendChild(modal);

    const totalTime = 3000 + Math.random() * 4000; // 3-7 seconds
    const luck = (game.player.luck || 5) / 10;
    const startTime = Date.now();
    let cancelled = false;

    const fishStatuses = [
        '🌊 Casting your line...',
        '🎣 Waiting patiently...',
        '🐟 Something nibbles...',
        '🎯 A tug on the line!',
    ];

    const timer = setInterval(() => {
        // Another object action replaces #objActionModal: that abandons the
        // cast (without this the timer ran on, granted a catch and removed
        // the new modal by id)
        if (cancelled || !modal.isConnected) {
            clearInterval(timer);
            if (window._cancelFishing === cancelFishing) delete window._cancelFishing;
            return;
        }
        const elapsed = Date.now() - startTime;
        const progress = Math.min(100, (elapsed / totalTime) * 100);
        const bar = document.getElementById('fishBar');
        const status = document.getElementById('fishStatus');
        const timerEl = document.getElementById('fishTimer');
        if (bar) bar.style.width = progress + '%';
        if (status) {
            const idx = Math.min(fishStatuses.length - 1, Math.floor(progress / 25));
            status.textContent = fishStatuses[idx];
        }
        if (timerEl) timerEl.textContent = `${Math.ceil((totalTime - elapsed) / 1000)}s remaining...`;

        if (elapsed >= totalTime) {
            clearInterval(timer);
            modal.remove();
            if (window._cancelFishing === cancelFishing) delete window._cancelFishing;
            _advanceTime(1);

            // Determine catch
            const angler = FoodSkills.fishing(game.player);
            const catchRoll = Math.random() + luck * 0.3 + angler.bites;
            if (catchRoll > 0.35) {
                const catchAmount = 1 + Math.floor(Math.random() * 3) + (Math.random() < angler.bigger ? 1 : 0);
                const up = FoodSkills.fishXp(game.player, { casts: 1, catches: Array.from({ length: catchAmount }, () => ({ rarity: 'common' })) });
                if (up) game.ui.showNotification(`${up.icon} ${up.name} Improved`, up.text, 'success');
                if (!PlayerInventory.addItem(game.player, 'fish', catchAmount).success) {
                    game.ui.showNotification('🐟 Released', `You caught ${catchAmount} fish but had no room to keep them. ${PlayerInventory.fullMessage(game.player)}`, 'warning');
                } else {
                    game.ui.showNotification('🐟 Caught!', `You caught ${catchAmount} fish!`, 'success');
                }
                if (game.player.modifyNeed) {
                    game.player.modifyNeed('fun', 12);
                    game.player.modifyNeed('comfort', -3);
                }
            } else {
                FoodSkills.fishXp(game.player, { casts: 1 });
                game.ui.showNotification('🎣 Nothing', 'The fish got away this time.', 'info');
                if (game.player.modifyNeed) {
                    game.player.modifyNeed('fun', -5);
                }
            }
            game.ui.updateStats(game.player, game.world);
            Hotbar.refresh();
        }
    }, 100);

    const cancelFishing = () => {
        cancelled = true;
        clearInterval(timer);
        modal.remove();
        delete window._cancelFishing;
    };
    window._cancelFishing = cancelFishing;
}

export function _showStoreModal(game, objDef, anchorQ, anchorR) {
    _removeModal('objActionModal');
    const id = 'objActionModal';
    const modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = MODAL_STYLE + 'min-width:420px;max-width:520px;';

    // Get or create storage for this object
    const tile = InnerMap.getTile(anchorQ, anchorR);
    // Editor objects keep storage on customObject; procedural furniture on _furniture.
    const holder = tile && (tile.customObject || tile._furniture);
    if (!holder) { game.ui.showNotification('📦 Error', 'Cannot access storage.', 'error'); return; }
    if (!holder._storage) holder._storage = {};
    const storage = holder._storage;
    const inv = game.player.inventory || {};

    function renderContent() {
        const playerItems = Object.entries(inv).filter(([, v]) => v > 0);
        const storedItems = Object.entries(storage).filter(([, v]) => v > 0);

        let html = `
            <div style="${MODAL_HEADER_STYLE}">
                <span style="font-size:28px">📦</span>
                <div>
                    <div style="font-family:var(--font-display,'Cinzel',serif);font-size:16px;color:var(--gold,#f5c542)">Storage</div>
                    <div style="font-size:11px;color:#999">${objDef ? objDef.name : 'Container'}</div>
                </div>
            </div>
            <div style="${MODAL_BODY_STYLE}">
                <div style="display:flex;gap:12px;flex-wrap:wrap">
                    <div style="flex:1;min-width:180px">
                        <div style="font-size:12px;font-weight:600;color:var(--gold,#f5c542);margin-bottom:6px">📦 Stored Items</div>
                        ${storedItems.length ? storedItems.map(([k, v]) => `
                            <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;background:rgba(255,255,255,0.03);border-radius:4px;margin-bottom:3px;font-size:12px">
                                <span>${k.replace(/_/g, ' ')} ×${v}</span>
                                <button onclick="window._storageAction('take','${k}')" style="background:rgba(93,219,106,0.2);color:#5ddb6a;border:none;border-radius:3px;padding:2px 8px;cursor:pointer;font-size:11px">Take</button>
                            </div>
                        `).join('') : '<div style="font-size:11px;color:#666;padding:8px">Empty</div>'}
                    </div>
                    <div style="flex:1;min-width:180px">
                        <div style="font-size:12px;font-weight:600;color:#6ab8db;margin-bottom:6px">🎒 Your Items</div>
                        ${playerItems.length ? playerItems.map(([k, v]) => `
                            <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;background:rgba(255,255,255,0.03);border-radius:4px;margin-bottom:3px;font-size:12px">
                                <span>${k.replace(/_/g, ' ')} ×${v}</span>
                                <button onclick="window._storageAction('store','${k}')" style="background:rgba(106,184,219,0.2);color:#6ab8db;border:none;border-radius:3px;padding:2px 8px;cursor:pointer;font-size:11px">Store</button>
                            </div>
                        `).join('') : '<div style="font-size:11px;color:#666;padding:8px">No items</div>'}
                    </div>
                </div>
            </div>
            <div style="${MODAL_FOOTER_STYLE}">
                ${_btn('Close', false, `document.getElementById('${id}').remove()`)}
            </div>
        `;
        modal.innerHTML = html;
    }

    renderContent();
    document.body.appendChild(modal);

    window._storageAction = (action, itemId) => {
        if (action === 'store') {
            if ((inv[itemId] || 0) <= 0) return;
            inv[itemId]--;
            if (inv[itemId] <= 0) delete inv[itemId];
            storage[itemId] = (storage[itemId] || 0) + 1;
        } else if (action === 'take') {
            if ((storage[itemId] || 0) <= 0) return;
            storage[itemId]--;
            if (storage[itemId] <= 0) delete storage[itemId];
            if (!PlayerInventory.addItem(game.player, itemId, 1).success) {
                storage[itemId] = (storage[itemId] || 0) + 1;
                game.ui.showNotification('🎒 Inventory Full', PlayerInventory.fullMessage(game.player), 'warning');
                return;
            }
        }
        renderContent();
        game.ui.updateStats(game.player, game.world);
        Hotbar.refresh();
    };
}

export function _showHealModal(game, objDef) {
    _removeModal('objActionModal');
    const id = 'objActionModal';
    const modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = MODAL_STYLE;

    const inv = game.player.inventory || {};
    const healItems = Object.entries(HEAL_ITEMS)
        .filter(([itemId]) => (inv[itemId] || 0) > 0)
        .map(([itemId, def]) => ({ itemId, qty: inv[itemId], ...def }));

    const currentHp = game.player.health != null ? game.player.health : 100;
    const maxHp = game.player.maxHealth || 100;
    // Medicine (systems/tradeSkills.js): a practised hand gets more out of the same potion
    const med = Ailments.medicineMult(game.player);
    const medLv = PracticeSkills.level(game.player, 'medicine');

    let listHtml = healItems.map(h => `
        <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:rgba(255,255,255,0.03);border-radius:6px;cursor:pointer;transition:background .15s"
             onmouseenter="this.style.background='rgba(232,106,106,0.1)'"
             onmouseleave="this.style.background='rgba(255,255,255,0.03)'"
             onclick="window._execHeal('${h.itemId}')">
            <span style="font-size:22px">${h.icon}</span>
            <div style="flex:1">
                <div style="font-size:13px;font-weight:600">${h.label} <span style="color:#888;font-weight:400">×${h.qty}</span> ${Crafting.qualityHtml(game.player, h.itemId)}</div>
                <div style="font-size:11px;color:#888">❤️ +${Math.round(h.heal * med)} HP${h.energy ? ` · ⚡ +${h.energy} energy` : ''}</div>
            </div>
        </div>
    `).join('');

    modal.innerHTML = `
        <div style="${MODAL_HEADER_STYLE}">
            <span style="font-size:28px">💊</span>
            <div>
                <div style="font-family:var(--font-display,'Cinzel',serif);font-size:16px;color:var(--gold,#f5c542)">Heal</div>
                <div style="font-size:11px;color:#999">HP: ${currentHp}/${maxHp} · ⚕️ Medicine Lv ${medLv}${med > 1 ? ` (+${Math.round((med - 1) * 100)}% from remedies)` : ''}</div>
            </div>
        </div>
        <div style="${MODAL_BODY_STYLE}">
            ${listHtml || '<div style="color:#888;font-size:13px;text-align:center;padding:20px">No healing items available.</div>'}
        </div>
        <div style="${MODAL_FOOTER_STYLE}">
            ${_btn('Cancel', false, `document.getElementById('${id}').remove()`)}
        </div>
    `;
    document.body.appendChild(modal);

    window._execHeal = (itemId) => {
        const def = HEAL_ITEMS[itemId];
        if (!def || (inv[itemId] || 0) <= 0) return;
        // A masterwork potion heals more than a crude one (player/crafting.js)
        const heal = Math.round(def.heal * Crafting.consume(game.player, itemId, 1) * Ailments.medicineMult(game.player));
        inv[itemId]--;
        if (inv[itemId] <= 0) delete inv[itemId];
        // Read health now: it may have changed while the modal was open
        const hp = game.player.health != null ? game.player.health : 100;
        game.player.health = Math.min(maxHp, hp + heal);
        if (def.energy && game.player.modifyNeed) game.player.modifyNeed('energy', def.energy);
        _removeModal(id);
        game.ui.showNotification(`${def.icon} Healed`, `Restored ${heal} HP!`, 'success');
        const up = Ailments.learnMedicine(game.player, 'heal');
        if (up) game.ui.showNotification(`${up.icon} ${up.name} Improved`, up.text, 'success');
        game.ui.updateStats(game.player, game.world);
        Hotbar.refresh();
        delete window._execHeal;
    };
}
