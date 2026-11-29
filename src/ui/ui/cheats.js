// UI — cheats mode. A panel toggled with ` (backquote) or F9 during play.
// One-shot cheats act on the player directly; standing cheats (infinite
// movement, full vision, god mode) live on game._cheats and are re-applied
// by applyCheats() from the game loop.
import { UI } from './core.js';
import { Hex, House, PlayerMilitary } from './_imports.js';
import { Parentage } from '../../player/parentage.js';
import { Court } from '../../systems/court.js';
import { MoneySupply } from '../../world/moneySupply.js';
import { CoinCensus } from '../../systems/coinCensus.js';
import { GroundGoods } from '../../systems/groundGoods.js';
import { Barter } from '../../world/barter.js';
import { MetaLegacy } from '../../systems/metaLegacy.js';
import { Utils } from '../../core/utils.js';
import { PlayerWorks } from '../../player/playerWorks.js';
import { Infrastructure } from '../../systems/infrastructure.js';
import { PublicWorks } from '../../systems/publicWorks.js';
import { Holdings } from '../../systems/holdings.js';
import { Quests } from '../../systems/quests.js';
import { Transport } from '../../world/transport.js';

// Movement granted by "infinite movement" — enough to cross a region in a day
// without letting getReachableHexes flood the whole map
const CHEAT_MOVEMENT = 60;

const STANDING_CHEATS = [
    ['infiniteMovement', '🏃 Infinite movement', 'Movement and action points never run out'],
    ['fullVision', '👁️ Full vision', 'The whole map stays revealed'],
    ['godMode', '🛡️ God mode', 'Health and needs stay full'],
    ['instantBuild', '🏗️ Instant construction', 'Anything of yours that is building finishes at once: properties, roads and bridges, temples, holdings projects, public works, houses on your lots'],
];

Object.assign(UI.prototype, {
    _cheatState() {
        const game = this.game;
        if (!game._cheats) game._cheats = { infiniteMovement: false, fullVision: false, godMode: false };
        return game._cheats;
    },

    /** Open the cheats panel, or close it when it is already showing */
    toggleCheatsPanel() {
        const panel = document.getElementById('customPanel');
        if (panel && panel.querySelector('.cheats-panel')) {
            this.hideCustomPanel();
            return;
        }
        this.renderCheatsPanel();
    },

    renderCheatsPanel() {
        const { player } = this.game;
        if (!player) return;
        const state = this._cheatState();
        const btn = (act, label, args) =>
            `<button class="gs-btn cheat-btn" data-ui-act="${act}"${args ? ` data-ui-args='${JSON.stringify(args)}'` : ''}>${label}</button>`;

        const toggles = STANDING_CHEATS.map(([key, label, hint]) => `
            <label class="cheat-toggle" title="${hint}">
                <input type="checkbox" data-ui-act="cheatToggle" data-ui-args='["${key}"]' ${state[key] ? 'checked' : ''}>
                <span>${label}</span>
            </label>`).join('');

        const units = Object.values(PlayerMilitary.UNIT_TYPES || {})
            .filter(u => u && u.id)
            .map(u => btn('cheatAddUnits', `${u.icon || '⚔️'} ${u.name || u.id} ×5`, [u.id, 5]))
            .join('');

        // The family section's status line
        const pa = Parentage.state(player);
        const family = [
            pa && pa.active ? `Parents' trust ${Math.round(pa.trust)}${pa.grounded ? ' · grounded' : ''}` : (pa && pa.pending ? 'Not yet born' : 'No parents rule you'),
            player.house ? `Court ${Court.members(player).length}/${Court.capacity(player)}` : 'No House',
        ].join(' · ');
        const html = `
            <div class="cheats-panel">
                <p class="cheat-note">Toggle with <kbd>\`</kbd> or <kbd>F9</kbd>.</p>
                <h4>Standing cheats</h4>
                <div class="cheat-toggles">${toggles}</div>

                <h4>Resources</h4>
                <div class="cheat-row">
                    ${btn('cheatGold', Barter.inKind(player) ? '🎒 +1,000 worth of goods' : '💰 +1,000 gold', [1000])}
                    ${btn('cheatGold', Barter.inKind(player) ? '🎒 +100,000 worth of goods' : '💰 +100,000 gold', [100000])}
                    ${btn('cheatFood', '🍞 +50 bread', [50])}
                </div>

                <h4>Character</h4>
                <div class="cheat-row">
                    ${btn('cheatHeal', '❤️ Full heal & needs')}
                    ${btn('cheatRefill', '🔋 Refill movement & AP')}
                    ${btn('cheatRenown', '⭐ +100 renown', [100])}
                    ${btn('cheatKarma', '😇 +50 karma', [50])}
                    ${btn('cheatKarma', '😈 −50 karma', [-50])}
                    ${btn('cheatPrestige', '👑 +50 prestige', [50])}
                    ${btn('cheatAttributes', '💪 +1 all attributes', [1])}
                    ${btn('cheatSkills', '📚 +1 all skills', [1])}
                </div>

                <h4>World</h4>
                <div class="cheat-row">
                    ${btn('cheatRevealMap', '🗺️ Reveal map')}
                    ${btn('cheatArmTeleport', '✨ Teleport (click a hex)')}
                    ${btn('cheatSkipDays', '⏩ Skip 1 day', [1])}
                    ${btn('cheatSkipDays', '⏩ Skip 7 days', [7])}
                    ${btn('cheatSkipDays', '⏩ Skip 30 days', [30])}
                </div>
                <div class="cheat-row">
                    ${btn('cheatFinishBuilds', '🏗️ Finish all my construction')}
                </div>
                <p class="cheat-note">Order a road, bridge or building as usual, then finish it here — or turn on 🏗️ Instant construction above and everything you order is done at once.</p>
                ${this.game.world ? `<p class="cheat-note" title="The ground store's goods ledger (systems/groundGoods.js ledger)">🧺 Ground goods: ${GroundGoods.ledgerLine(this.game.world)}</p>` : ''}

                <h4>Family &amp; Court</h4>
                <div class="cheat-row">
                    ${btn('cheatParentTrust', "🤝 +25 parents' trust", [25])}
                    ${btn('cheatParentTrust', "🤝 Max parents' trust", [1000])}
                    ${btn('cheatParentPardon', '🕊️ Clear strikes & grounding')}
                    ${btn('cheatComeOfAge', '🎂 Come of age now')}
                </div>
                <div class="cheat-row">
                    ${btn('cheatCourtFill', '👥 Fill the court')}
                    ${btn('cheatCourtLoyal', '💛 Courtiers fully loyal')}
                </div>
                <p class="cheat-note">${family}</p>

                <h4>Army</h4>
                <div class="cheat-row">${units || '<em>No unit types loaded.</em>'}</div>
            </div>`;

        this.showCustomPanel('🧪 Cheats', html);
    },

    // ── Family & Court (player/parentage.js, systems/court.js) ──

    /** Raise the parents' trust (a big number = the most they can give). */
    cheatParentTrust(amount) {
        const pa = Parentage.state(this.game.player);
        if (!pa || !pa.active) { this._cheatDone('Parents', 'No parents rule you now.'); return; }
        const max = Number((Parentage.data().trust || {}).max) || 100;
        pa.trust = Math.min(max, (Number(pa.trust) || 0) + amount);
        this._cheatDone('Parents', `Their trust in you: ${Math.round(pa.trust)}`);
    },

    /** Wipe the strikes, the grounding and a stopped allowance. */
    cheatParentPardon() {
        const pa = Parentage.state(this.game.player);
        if (!pa || !pa.active) { this._cheatDone('Parents', 'No parents rule you now.'); return; }
        pa.strikes = [];
        pa.grounded = null;
        pa.cut = null;
        this._cheatDone('Parents', 'All forgiven: no strikes, no grounding, the allowance flows again.');
    },

    /** Their rule ends as if you had come of age today. */
    cheatComeOfAge() {
        const { player, world } = this.game;
        const pa = Parentage.state(player);
        if (!pa || !pa.active) { this._cheatDone('Parents', 'No parents rule you now.'); return; }
        const comeOfAge = Number(Parentage.data().comeOfAge) || 16;
        if ((Number(player.age) || 0) < comeOfAge) player.age = comeOfAge;
        const out = Parentage.end(player, world, 'age');
        for (const n of out.notices || []) this.showNotification(`${n.icon} ${n.title}`, n.text, n.type);
        this._cheatDone('Parents', `You are ${player.age}, and your own master.`);
    },

    /** Seat people you know at court, free, up to its capacity. */
    cheatCourtFill() {
        const { player, world } = this.game;
        if (!player.house) { this._cheatDone('Court', 'You have no House to keep a court.'); return; }
        let added = 0;
        for (const { npc } of Court.prospects(player, world)) {
            if (Court.members(player).length >= Court.capacity(player)) break;
            if (Court._barred(player, world, npc)) continue;
            const res = Court.join(player, world, npc.id, { free: true });
            if (res && res.success !== false) added++;
        }
        this._cheatDone('Court', added ? `${added} joined your court (${Court.members(player).length}/${Court.capacity(player)}).`
            : `Nobody more to seat: the court holds ${Court.members(player).length}/${Court.capacity(player)}, or you know no one who could come.`);
    },

    /** Every courtier as loyal as can be. */
    cheatCourtLoyal() {
        const court = Court.ensure(this.game.player);
        for (const e of court) e.loyalty = 100;
        this._cheatDone('Court', `${court.length} courtier${court.length === 1 ? '' : 's'} at full loyalty.`);
    },


    _cheatDone(title, message) {
        const { player, world } = this.game;
        player.usedCheats = true;
        this.updateStats(player, world);
        if (this.game.minimap) this.game.minimap.invalidate();
        this.showNotification(`🧪 ${title}`, message, 'success');
    },

    cheatToggle(key) {
        const state = this._cheatState();
        state[key] = !state[key];
        this.game.player.usedCheats = true;
        this.applyCheats(true);
        const def = STANDING_CHEATS.find(([k]) => k === key);
        this.showNotification(`🧪 ${def ? def[1] : key}`, state[key] ? 'Enabled' : 'Disabled', 'info');
        this.renderCheatsPanel();
    },

    /**
     * Re-apply the standing cheats. Called every frame on the world map;
     * `reveal` also re-lights the whole map (costlier, so only on moves/ticks).
     */
    applyCheats(reveal = false) {
        const state = this.game._cheats;
        if (!state) return;
        const { player, world } = this.game;
        if (!player || !world) return;

        if (state.infiniteMovement) {
            const before = player.movementRemaining;
            player.movementRemaining = Math.max(player.movementRemaining || 0, CHEAT_MOVEMENT);
            player.actionPoints = Math.max(player.actionPoints || 0, player.maxActionPoints || 10);
            // Stepping drops the remaining movement, so keep the reachable overlay current
            if (before !== player.movementRemaining && !player.isMoving && this.game.renderer) {
                this.game.renderer.reachableHexes = player.getReachableHexes(world);
            }
        }
        if (state.godMode) {
            player.health = player.maxHealth;
            player.starvationDays = 0;
            if (player.needs) for (const k of Object.keys(player.needs)) player.needs[k] = 100;
        }
        if (state.fullVision && reveal) this._revealAllTiles(world);
        // (a few times a second, not every frame: finishing walks the player's builds)
        if (state.instantBuild) {
            const now = Date.now();
            if (!this._instantBuildAt || now - this._instantBuildAt > 400) {
                this._instantBuildAt = now;
                const n = this._finishAllBuilds(true);
                if (n > 0) this.showNotification('🏗️ Instant construction', `${n} build${n === 1 ? '' : 's'} finished.`, 'success');
            }
        }
    },

    /** Finish everything of the player's under construction, through each system's own completion. → how many */
    _finishAllBuilds(quiet = false) {
        const { player, world } = this.game;
        if (!player || !world) return 0;
        const day = world.day || 0;
        let n = 0;
        // Properties, temples and shrines, cultural buildings, roads and bridges (player/playerWorks.js)
        for (const w of PlayerWorks.list(player, world)) {
            w.rec.crews = 0;
            if (w.kind === 'infrastructure') {
                Infrastructure.finishConstruction(world, w.tile);
            } else {
                w.rec.underConstruction = false;
                w.rec.constructionDaysLeft = 0;
                if (w.rec.progress != null && w.rec.days != null) w.rec.progress = w.rec.days;
                Quests.track(player, 'buildings_constructed');
            }
            n++;
        }
        if (Array.isArray(player.infrastructureUnderConstruction)) player.infrastructureUnderConstruction = [];
        // Public works you fund: roads, highways, bridges, canals, harbours (systems/publicWorks.js)
        const out = { notices: [] };
        for (const w of (Transport.state(world).works || [])) {
            if (!w || w.owner !== 'player' || (w.status !== 'building' && w.status !== 'stalled')) continue;
            w.daysDone = Math.max(Number(w.daysDone) || 0, Number(w.days) || 0);
            w.got = { ...(w.need || {}) };
            PublicWorks._complete(world, player, w, day, out);
            n++;
        }
        // Your holdings' projects (systems/holdings.js)
        const done = { completed: [], notices: [] };
        for (const ref of Holdings.list(player, world)) {
            const h = Holdings.ensure(ref.settlement);
            if (!h || !Array.isArray(h.queue) || !h.queue.length) continue;
            for (const p of h.queue) p.progress = Math.max(Number(p.progress) || 0, Number(p.days) || 0);
            const before = h.queue.length;
            Holdings._tickProjects(player, world, ref, h, done);
            n += before - h.queue.length;
        }
        // Houses and tenements going up on your lots (systems/lots.js: built.readyDay)
        for (const v of (world.getSettlementViews ? world.getSettlementViews() : [])) {
            const t = world.getTile(v.q, v.r);
            const lots = t && t.settlement && t.settlement.lotBook && t.settlement.lotBook.lots;
            if (!lots) continue;
            for (const rec of Object.values(lots)) {
                const b = rec && rec.built;
                if (b && (b.by === 'player' || rec.holder === 'player') && b.readyDay != null && b.readyDay > day) { b.readyDay = day; n++; }
            }
        }
        if (n > 0) {
            Transport.derive(world);
            if (this.game.renderer) { this.game.renderer.reachableHexes = player.getReachableHexes(world); if (this.game.renderer.invalidateTerrain) this.game.renderer.invalidateTerrain(); }
            if (this.game.minimap) this.game.minimap.invalidate();
            this.updateStats(player, world);
        }
        if (!quiet) for (const x of out.notices) this.showNotification(`${x.icon || '🏗️'} ${x.title}`, x.text, x.type || 'success');
        return n;
    },

    /** One-shot: finish every build of yours now. */
    cheatFinishBuilds() {
        const n = this._finishAllBuilds(false);
        this._cheatDone('Construction', n ? `${n} build${n === 1 ? '' : 's'} finished.` : 'Nothing of yours is building.');
    },

    _revealAllTiles(world) {
        for (let r = 0; r < world.height; r++) {
            const row = world.tiles[r];
            if (!row) continue;
            for (let q = 0; q < world.width; q++) {
                const tile = row[q];
                if (tile) {
                    tile.explored = true;
                    tile.visible = true;
                }
            }
        }
        if (this.game.minimap) this.game.minimap.invalidate();
    },

    cheatGold(amount) {
        const { player, world } = this.game;
        // In a barter place (world/barter.js) there is no coin to give: goods of that worth instead
        if (Barter.inKind(player)) {
            const kit = Barter.giveKit(player, amount);
            this._cheatDone('Goods', Object.entries(kit).map(([id, q]) => `+${q} ${id}`).join(', ') || 'nothing');
            return;
        }
        player.gold += amount;
        // Coin from nothing: booked as new coin in the realm the player stands in
        // (world/moneySupply.js). The player's purse is a hoard: it moves that
        // realm's prices once it is spent into circulation
        if (world) MoneySupply.registerNew(world, CoinCensus.realmAt(world, player.q, player.r), amount, 'cheat');
        this._cheatDone('Gold', `+${Utils.formatGold(amount)} gold`);
    },

    cheatFood(amount) {
        const inv = this.game.player.inventory;
        inv.bread = (inv.bread || 0) + amount;
        this._cheatDone('Food', `+${amount} bread`);
    },

    cheatHeal() {
        const p = this.game.player;
        p.health = p.maxHealth;
        p.starvationDays = 0;
        if (p.needs) for (const k of Object.keys(p.needs)) p.needs[k] = 100;
        this._cheatDone('Healed', 'Health and needs restored');
    },

    cheatRefill() {
        const { player, world, renderer } = this.game;
        player.movementRemaining = Math.max(player.movementRemaining || 0, player.stamina);
        player.actionPoints = player.maxActionPoints;
        if (renderer && !player.isMoving) renderer.reachableHexes = player.getReachableHexes(world);
        this._cheatDone('Refreshed', 'Movement and action points refilled');
    },

    cheatRenown(amount) {
        this.game.player.renown = (this.game.player.renown || 0) + amount;
        this._cheatDone('Renown', `+${amount} renown`);
    },

    cheatKarma(amount) {
        this.game.player.karma = (this.game.player.karma || 0) + amount;
        this._cheatDone('Karma', `${amount > 0 ? '+' : ''}${amount} karma`);
    },

    cheatPrestige(amount) {
        const { player, world } = this.game;
        if (!player.house) {
            this.showNotification('🧪 Prestige', 'You have no House yet.', 'error');
            return;
        }
        House.award(player.house, amount, 'Divine favour (cheat)', world.day);
        this._cheatDone('Prestige', `+${amount} prestige`);
    },

    cheatAttributes(amount) {
        const p = this.game.player;
        for (const k of ['strength', 'charisma', 'intelligence', 'faith', 'luck']) p[k] = (p[k] || 0) + amount;
        this._cheatDone('Attributes', `+${amount} to every attribute`);
    },

    cheatSkills(amount) {
        const skills = this.game.player.skills || {};
        for (const k of Object.keys(skills)) skills[k] = (skills[k] || 0) + amount;
        this._cheatDone('Skills', `+${amount} to every skill`);
    },

    cheatAddUnits(unitId, count) {
        const def = PlayerMilitary.getUnitDef(unitId);
        if (!def) {
            this.showNotification('🧪 Army', `Unknown unit type: ${unitId}`, 'error');
            return;
        }
        for (let i = 0; i < count; i++) this.game.player.army.push(PlayerMilitary.makeArmyUnit(def));
        this._cheatDone('Army', `+${count} ${def.name || unitId}`);
    },

    cheatRevealMap() {
        this._revealAllTiles(this.game.world);
        this._cheatDone('Map revealed', 'Every hex is now explored');
    },

    cheatArmTeleport() {
        this.game._cheatTeleportArmed = true;
        this.hideCustomPanel();
        this.showNotification('🧪 Teleport', 'Click any hex on the map to teleport there. Esc cancels.', 'info');
    },

    /** Move the player straight to (q, r). Returns true when it happened. */
    cheatTeleportTo(q, r) {
        const { player, world, renderer } = this.game;
        this.game._cheatTeleportArmed = false;
        const wq = Hex.wrapQ(q, world.width);
        if (r < 0 || r >= world.height || !player._canEnterHex(wq, r, world)) {
            this.showNotification('🧪 Teleport', 'You cannot stand there.', 'error');
            return false;
        }
        player.cancelTravel();
        player.prevQ = player.q;
        player.prevR = player.r;
        player.q = wq;
        player.r = r;
        player.revealArea(world, 4);
        player.updateVisibility(world);
        this.applyCheats(true);
        renderer.reachableHexes = player.getReachableHexes(world);
        this.game.recenterCamera();
        this._cheatDone('Teleported', `Arrived at (${wq}, ${r})`);
        return true;
    },

    /** End `days` days in a row, waiting out each day's processing */
    cheatSkipDays(days) {
        const game = this.game;
        if (game.isProcessingTurn) return;
        this.hideCustomPanel();
        game.player.usedCheats = true;
        let left = days;
        const next = () => {
            if (left <= 0 || !game.isRunning) {
                this.showNotification('🧪 Time skipped', `${days} day${days === 1 ? '' : 's'} passed`, 'success');
                return;
            }
            if (game.isProcessingTurn) {
                setTimeout(next, 50);
                return;
            }
            left--;
            game._endDayConfirmed = true;
            game.endDay();
            setTimeout(next, 50);
        };
        next();
    },
});

// ── Ironman & the Hall of Houses (systems/metaLegacy.js) ──
// Any cheat taints the run: its Houses still go in the Hall of Houses, marked,
// but earn no legacy. An Ironman run keeps the panel shut until the player
// chooses, there, to taint the run.
{
    const renderPanel = UI.prototype.renderCheatsPanel;
    Object.assign(UI.prototype, {
        renderCheatsPanel() {
            const world = this.game && this.game.world;
            if (!this.game || !this.game.player) return;
            if (!MetaLegacy.isIronman(world) || MetaLegacy.isTainted(world)) {
                renderPanel.call(this);
                return;
            }
            const html = `
                <div class="cheats-panel">
                    <p class="cheat-note">⚒️ This is an <strong>Ironman</strong> run: no cheats.</p>
                    <p class="cheat-note">You may open them anyway. The run is then <strong>tainted</strong> for good:
                    it stays Ironman, but its Houses are marked in the Hall of Houses and earn no legacy for later games.</p>
                    <div class="cheat-row">
                        <button class="gs-btn cheat-btn" data-ui-act="cheatsTaintRun">🧪 Taint this run and open the cheats</button>
                    </div>
                </div>`;
            this.showCustomPanel('🧪 Cheats', html);
        },

        /** The player's choice: taint the Ironman run, then the real panel. */
        cheatsTaintRun() {
            const world = this.game && this.game.world;
            if (MetaLegacy.taint(world, 'cheats', world && world.day)) {
                this.showNotification('🧪 Run tainted', 'Cheats are open. This run earns no legacy in the Hall of Houses.', 'warning');
            }
            renderPanel.call(this);
        },
    });
    // Every cheat taints the run first; in an untainted Ironman run it does nothing but show the gate
    for (const key of Object.keys(UI.prototype).filter(k => /^cheat[A-Z]/.test(k))) {
        const fn = UI.prototype[key];
        if (typeof fn !== 'function') continue;
        UI.prototype[key] = function (...args) {
            const world = this.game && this.game.world;
            if (MetaLegacy.isIronman(world) && !MetaLegacy.isTainted(world)) {
                this.renderCheatsPanel();
                return undefined;
            }
            if (world) MetaLegacy.taint(world, 'cheats', world.day);
            return fn.apply(this, args);
        };
    }
}
