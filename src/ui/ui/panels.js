// UI — panels methods.
import { UI } from './core.js';
import { applyUiScale } from '../uiScale.js';
import { icon, titleCrest, glyphLabel } from '../icons.js';
import { PanelRefresh } from '../panelRefresh.js';
import { voice, inKind, money } from '../barterVoice.js';
import { RealmIntel } from '../../systems/realmIntel.js';
import { Traits } from '../../systems/traits.js';
import { Ailments } from '../../systems/ailments.js';
import { Ledger } from '../../systems/ledger.js';
import { Fame } from '../../systems/fame.js';
import { PracticeSkills } from '../../systems/practiceSkills.js';
import { SocialSkills } from '../../systems/socialSkills.js';
import { TradeSkills } from '../../systems/tradeSkills.js';
import { Arms } from '../../systems/arms.js';
import { Hotbar } from '../hotbar.js';
import { Causes } from '../../player/causes.js';
import { whyIcon, stabilityWhy } from '../whyPopover.js';
import { HouseQuests } from '../../systems/houseQuests.js';
import { PenalLabour } from '../../systems/penalLabour.js';
import { HolyWars } from '../../systems/holyWars.js';
import { houseQuestsHtml } from '../houseQuestsPanel.js';
import { PlayerInventory, Utils, ActionMenu, Religion, Economy, PlayerReligion, Infrastructure, Peoples, CustomObjects, Characters, Culture, Quests, Technology, Banking, MarketDynamics, Taxation, Hex, SaveLoad, audioManager, NpcFamily, Relationships, Housing, Titles, KingdomBonuses, KingdomStability, Treasures, KingdomAI, KingdomNavy, PlayerEconomy } from './_imports.js';

Object.assign(UI.prototype, {
    /**
     * Toggle the character sheet (it opens in the shared custom panel)
     */
    toggleCharacterPanel() {
        const open = document.getElementById('customPanel');
        const title = open && open.querySelector('.custom-panel-title');
        if (title && title.textContent.trim() === 'Character Sheet') this.hideCustomPanel();
        else this.showCharacterPanel();
    },

    /**
     * The character sheet: who you are, your vitals and attributes as tiles,
     * then condition, traits, the old skills and the practised skills by kind.
     * Painted in the shared custom panel (the same frame, header and kit as
     * every other window); the legacy #characterPanel modal is only closed.
     */
    showCharacterPanel() {
        const player = this.game.player;
        const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        const legacy = document.getElementById('characterPanel');
        if (legacy && !legacy.classList.contains('hidden')) this.hidePanel('characterPanel');

        const tile = (ic, label, value, opts = {}) => `<div class="cs-tile${opts.cls ? ' ' + opts.cls : ''}"${opts.title ? ` title="${esc(opts.title)}"` : ''}>
                <div class="cs-tile-label">${ic} ${label}</div>
                <div class="cs-tile-value"${opts.color ? ` style="color:${opts.color};"` : ''}>${value}</div>
            </div>`;
        const fame = Fame.here(player, this.game && this.game.world);
        const ap = player.actionPoints != null ? player.actionPoints : 10;

        let html = `<div class="cs-hero">
                <div class="cs-avatar">👤</div>
                <div class="cs-who">
                    <div class="cs-name">${esc(player.name)}</div>
                    <div class="cs-title">${esc([player.title, HolyWars.styleOf(player)].filter(Boolean).join(' · '))}</div>
                </div>
                <button class="cs-deeds" data-ui-act="_openDeeds" data-ui-args='[]'>🏅 Deeds &amp; Records</button>
            </div>`;

        html += '<div class="pk-head">Vitals</div><div class="cs-tiles">';
        html += tile('❤️', 'Health', `${player.health} / ${player.maxHealth}`, { color: player.health < player.maxHealth * 0.35 ? '#e57373' : '' });
        html += tile('⚡', 'Stamina', `${Math.floor(player.movementRemaining || 0)} / ${player.maxStamina}`);
        html += tile('🎯', 'Action Points', `${ap} / ${player.maxActionPoints || 10}`);
        html += inKind(this.game)
            ? tile('🎒', 'Goods', money(this.game, player.gold), { color: 'var(--gold)', title: 'There is no coin here: the worth of the goods you carry, which you pay and are paid in' })
            : tile('💰', 'Gold', Utils.formatNumber(player.gold), { color: 'var(--gold)' });
        html += tile('☯', 'Karma', player.karma, { color: player.karma > 0 ? '#9fd6a8' : player.karma < 0 ? '#e57373' : '' });
        html += tile('⭐', 'Renown', player.renown);
        html += tile(fame.icon || '🗣️', 'Repute Here', esc(fame.label), { color: fame.color || '', title: `${fame.blurb || ''} (good ${fame.good} · ill ${fame.ill})` });
        html += '</div>';

        html += '<div class="pk-head">Attributes</div><div class="cs-tiles cs-tiles--five">';
        html += tile('💪', 'Strength', player.strength);
        html += tile('💬', 'Charisma', player.charisma);
        html += tile('🧠', 'Intelligence', player.intelligence);
        html += tile('🙏', 'Faith', player.faith);
        html += tile('🍀', 'Luck', player.luck);
        html += '</div>';

        // Marks against you: a sold soul, servitude, jail, a record
        const marks = [];
        if (player.soulSoldCount) marks.push(['🔥', 'Soul', `Sold ×${player.soulSoldCount}`, '#e74c3c']);
        if (player.indenturedServitude) marks.push(['⛓️', 'Servitude', `${player.indenturedServitude.daysRemaining} days under ${esc(player.indenturedServitude.captor)}`, '#e67e22']);
        if (player.jailState) marks.push(['🔒', 'Jail', `${player.jailState.daysRemaining} days (${esc(player.jailState.offense)} #${player.jailState.offenseNumber})`, '#e74c3c']);
        // The courts' marks on your body and your years: the brand's letter, the lash's stripes, hard labour (systems/penalLabour.js)
        for (const m of PenalLabour.playerMarks(player)) marks.push([m.icon, m.label, esc(m.value), '#e0846a']);
        const rec = player.criminalRecord;
        if (rec && (rec.pickpocket > 0 || rec.smuggling > 0)) {
            marks.push(['📋', 'Record', [rec.pickpocket > 0 ? `Pickpocket ×${rec.pickpocket}` : '', rec.smuggling > 0 ? `Smuggling ×${rec.smuggling}` : ''].filter(Boolean).join(', '), '#e67e22']);
        }
        if (marks.length) {
            html += '<div class="cs-marks">' + marks.map(([ic, label, value, color]) => `<div class="info-row" style="color:${color};"><span class="info-label">${ic} ${label}</span><span class="info-value">${value}</span></div>`).join('') + '</div>';
        }

        // A crusader's honour (systems/holyWars.js: a vow fulfilled in a holy war won)
        const cross = HolyWars.knightOf(player);
        if (cross) {
            html += '<div class="info-section-title">Honours</div>';
            html += `<div class="info-row"><span class="info-label">✝️ Title</span><span class="info-value" style="color:#ffd700;">${esc(HolyWars.styleOf(player))}</span></div>`;
            html += `<div class="info-row"><span class="info-label">⚔️ Won in</span><span class="info-value">${esc(cross.last || cross.war || 'a holy war')}</span></div>`;
        }

        if (player.currentTitle && typeof Titles !== 'undefined') {
            const titleDef = Titles.getActiveTitle(player);
            const dutyInfo = Titles.getDutyProgress(player);
            if (titleDef) {
                html += '<div class="info-section-title">Royal Office</div>';
                html += `<div class="info-row"><span class="info-label">${titleDef.icon || '🏅'} Title</span><span class="info-value" style="color:#ffd700;">${titleDef.name}</span></div>`;
                if (dutyInfo) {
                    html += `<div class="info-row"><span class="info-label">📋 Duties</span><span class="info-value">${dutyInfo.progress}</span></div>`;
                    html += `<div class="info-row"><span class="info-label">⏰ Deadline</span><span class="info-value" style="color:${dutyInfo.daysLeft <= 5 ? '#f44336' : '#aaa'};">${dutyInfo.daysLeft} days</span></div>`;
                }
                html += `<div class="info-row"><span class="info-label">💰 Salary</span><span class="info-value">${Utils.formatGold(titleDef.salary)} gold/day</span></div>`;
            }
        }

        html += this._ailmentsSectionHtml(player);
        html += this._traitsSectionHtml(player);

        // Other knowledge: the old flat skills (0-10) that no practised skill
        // has taken over (Commerce, Cartography, ...). Combat, Stealth,
        // Diplomacy and Leadership, and the old craft numbers, are mirrors of
        // practised skills (systems/combatSkills.js, socialSkills.js,
        // tradeSkills.js) and show there; player.skills itself is untouched.
        const flat = Object.entries(player.skills || {}).filter(([k]) => !this._mirroredFlatSkill(k));
        if (flat.length) {
            html += '<div class="info-section-title">Other Knowledge</div><div class="cs-flat">';
            for (const [skill, level] of flat) {
                const pct = Math.max(0, Math.min(100, (Number(level) || 0) * 10));
                html += `<div class="cs-flat-row"><span class="cs-flat-name">${esc(skill.charAt(0).toUpperCase() + skill.slice(1))}</span><span class="cs-bar cs-bar--gold"><i style="width:${pct}%"></i></span><span class="cs-flat-val">${Math.round((Number(level) || 0) * 10) / 10}</span></div>`;
            }
            html += '</div>';
        }

        html += this._practiceSkillsHtml(player);

        this.showCustomPanel('👤 Character Sheet', `<div class="cs-sheet">${html}</div>`);
        this._watchSheetFolds();
    },

    /** Is an old flat skill (player.skills key) now a mirror of a practised skill? */
    _mirroredFlatSkill(key) {
        if (key === 'combat') return true;   // blades / brawling / archery (systems/combatSkills.js)
        try {
            if (SocialSkills.config().legacy[key]) return true;   // stealth, diplomacy, leadership
        } catch (e) { /* no social pack */ }
        if (TradeSkills.forCraft(key)) return true;   // smithing, leatherwork, brewing, cooking ...
        return !!PracticeSkills.def(key);   // the same name as a practised skill (farming ...)
    },

    /**
     * The character sheet's folds (open skill rows, closed groups) live on the
     * UI object, so a refresh after the day (or a remedy used) repaints them as
     * the player left them.
     */
    _sheetFolds() {
        if (!this._csFolds) this._csFolds = { open: new Set(), closed: new Set() };
        return this._csFolds;
    },

    _watchSheetFolds() {
        if (typeof document === 'undefined') return;
        const body = document.querySelector('#customPanel .cs-sheet');
        if (!body) return;
        const folds = this._sheetFolds();
        body.querySelectorAll('details[data-cs-fold]').forEach(d => {
            d.addEventListener('toggle', () => {
                const [kind, id] = String(d.dataset.csFold).split(':');
                if (kind === 'skill') { if (d.open) folds.open.add(id); else folds.open.delete(id); }
                else if (kind === 'group') { if (d.open) folds.closed.delete(id); else folds.closed.add(id); }
            });
        });
    },

    /**
     * Character-sheet section: the skills learned by doing (systems/practiceSkills.js),
     * grouped by kind. Each is one scannable row — level and its name, a bar to
     * the next level, the next perk — that opens to what each level gives now
     * and the whole of what the next adds. Groups fold away.
     */
    _practiceSkillsHtml(player) {
        const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        const list = PracticeSkills.list(player);
        if (!list.length) return '';
        const GROUPS = [
            ['body', '🏃 Body', ['diving', 'swimming', 'climbing', 'endurance']],
            ['arms', '⚔️ Arms & the Sea', ['blades', 'brawling', 'archery', 'sailing']],
            ['crafts', '⚒️ Crafts', ['smithing', 'tanning', 'brewing', 'medicine', 'cooking']],
            ['land', '🌾 Field, Forest & Water', ['farming', 'fishing', 'woodcutting', 'mining', 'foraging', 'hunting']],
            ['social', '🗣️ Dealings & Shadows', ['haggling', 'persuasion', 'leadership', 'stealth', 'lockpicking']],
        ];
        const groupOf = {};
        for (const [key, , ids] of GROUPS) for (const id of ids) groupOf[id] = key;
        const buckets = new Map(GROUPS.map(([key, label]) => [key, { label, rows: [] }]));
        buckets.set('other', { label: '✨ Other', rows: [] });
        for (const sk of list) buckets.get(groupOf[sk.id] || 'other').rows.push(sk);

        const folds = this._sheetFolds();
        const row = (sk) => {
            const pct = Math.round(sk.share * 100);
            const nextText = sk.max ? 'The top of the craft.' : `Next: ${sk.next.join(', ') || 'a little more ease'}`;
            const age = sk.ageShift ? ` <span class="cs-age" style="color:${sk.ageShift < 0 ? '#e0a070' : '#9fd6a8'};" title="Your years: the perks are at level ${sk.effective}">(${sk.effective} with age)</span>` : '';
            return `<details class="cs-skill" data-cs-fold="skill:${esc(sk.id)}"${folds.open.has(sk.id) ? ' open' : ''} title="${esc(sk.desc || '')}">
                <summary>
                    <span class="cs-skill-name">${sk.icon} ${esc(sk.name)}</span>
                    <span class="cs-skill-lv"><b>${sk.level}</b> ${esc(sk.levelName)}${age}</span>
                    <span class="cs-bar"><i style="width:${sk.max ? 100 : pct}%"></i></span>
                    <span class="cs-skill-xp">${sk.max ? 'max' : `${Math.floor(sk.into)}/${sk.need}`}</span>
                    <span class="cs-skill-next">${esc(nextText)}</span>
                </summary>
                <div class="cs-skill-body">
                    ${sk.desc ? `<div class="cs-skill-desc">${esc(sk.desc)}</div>` : ''}
                    ${sk.perks.length ? `<div class="cs-skill-now"><b>Now:</b> ${esc(sk.perks.join(' · '))}</div>` : ''}
                    <div class="cs-skill-more">${esc(nextText)}</div>
                </div>
            </details>`;
        };

        let html = '<div class="info-section-title">Practised Skills</div>';
        // Summaries count the effective level (trained, shifted by age): what the perks read
        const eff = (sk) => (typeof sk.effective === 'number' ? sk.effective : sk.level);
        const total = list.reduce((a, sk) => a + eff(sk), 0);
        const top = list.reduce((a, sk) => (eff(sk) > (a ? eff(a) : 0) ? sk : a), null);
        html += `<div class="pk-chips"><span class="pk-chip">Skills <b>${list.length}</b></span><span class="pk-chip">Levels in all <b>${total}</b></span>${top ? `<span class="pk-chip gold">Best ${top.icon} <b>${esc(top.name)} ${eff(top)}</b></span>` : ''}</div>`;
        // Age shapes the skills (systems/practiceSkills.js ageSummary): one line
        const yrs = typeof PracticeSkills.ageSummary === 'function' ? PracticeSkills.ageSummary(player) : null;
        if (yrs) html += `<div class="cs-ageline">⏳ Your years (${yrs.age}): ${esc(yrs.lines.join(' · '))}</div>`;
        html += '<div class="cs-hint">Click a skill for what it gives now and next.</div>';
        for (const [key, { label, rows }] of buckets) {
            if (!rows.length) continue;
            const best = Math.max(...rows.map(eff));
            html += `<details class="cs-group" data-cs-fold="group:${key}"${folds.closed.has(key) ? '' : ' open'}><summary>${label} <span class="cs-group-meta">${rows.length} · best ${best}</span></summary>${rows.map(row).join('')}</details>`;
        }
        return html;
    },

    /**
     * Character-panel section: wounds and sickness (systems/ailments.js) —
     * effects, time left, and remedies from the pack.
     */
    _ailmentsSectionHtml(player) {
        const world = this.game && this.game.world;
        const info = Ailments.describe(player, world);
        const sickParty = Ailments.sickCompanions(player);
        let html = '<div class="info-section-title">Condition</div>';
        if (!info.length) {
            html += '<div style="font-size:11px; color:var(--text-secondary); padding:2px 0 6px;">Hale and whole. No wounds or sickness.</div>';
        }
        const remedies = Ailments.remediesHeld(player);
        for (const a of info) {
            const rec = Ailments.list(player).find(r => r.key === a.key);
            const usable = remedies.filter(r => Ailments.remedyFits(r.def, rec));
            const esc = (s) => String(s).replace(/"/g, '&quot;');
            html += `
                <div class="info-row" title="${esc(Ailments.tooltip(a))}" style="flex-wrap:wrap;">
                    <span class="info-label">${a.icon} ${a.name}${a.contagious ? ' <span style="color:#e67e22; font-size:10px;">contagious</span>' : ''}</span>
                    <span class="info-value" style="font-size:11px; color:#e57373;">${a.effects || ''}</span>
                    <div style="width:100%; font-size:10px; color:var(--text-secondary);">${a.timeText}${a.note ? ` — ${a.note}` : ''}</div>
                    ${usable.length ? `<div style="width:100%; display:flex; gap:4px; flex-wrap:wrap; margin:2px 0 4px;">${usable.map(r =>
                        `<button data-ui-act="_useRemedy" data-ui-args='${JSON.stringify([r.item, a.key])}' style="font-size:10px; padding:2px 6px; border-radius:3px; border:1px solid rgba(245,197,66,0.4); background:rgba(245,197,66,0.08); color:var(--gold); cursor:pointer;">Use ${r.name} (${r.qty})</button>`).join('')}</div>` : ''}
                </div>`;
        }
        if (sickParty.length) {
            for (const s of sickParty) {
                let name = 'A companion';
                try { const npc = Relationships.getNPC(s.npcId); if (npc) name = npc.firstName; } catch (e) { /* unknown */ }
                // Nurse them yourself (Medicine, systems/ailments.js tendCompanion)
                const t = Ailments.tendOption(player, world, s.npcId);
                const tend = t.can
                    ? `<button data-ui-act="_tendCompanion" data-ui-args='${JSON.stringify([s.npcId])}' style="font-size:10px; padding:2px 6px; border-radius:3px; border:1px solid rgba(245,197,66,0.4); background:rgba(245,197,66,0.08); color:var(--gold); cursor:pointer;">⚕️ Tend ${name} (${Math.round(t.chance * 100)}%)</button>`
                    : `<span style="font-size:10px; color:var(--text-secondary);">${t.reason || ''}</span>`;
                html += `<div class="info-row" style="flex-wrap:wrap;"><span class="info-label">🤒 ${name}</span><span class="info-value" style="font-size:11px;">${s.disease}</span><div style="width:100%; margin:2px 0 4px;">${tend}</div></div>`;
            }
        }
        return html;
    },

    /** Character panel → Deeds & Records (ui/actionMenu/deeds.js). */
    _openDeeds() {
        if (this.game) ActionMenu.showDeeds(this.game);
    },

    /** Use a remedy from the pack on a condition (Character panel buttons). */
    _useRemedy(item, key) {
        const game = this.game;
        if (!game || !game.player) return;
        const r = Ailments.useRemedy(game.player, game.world, item, key);
        this.showNotification(r.success ? '🌿 Remedy' : '🌿 No Use', r.success ? r.message : r.reason, r.success ? 'success' : 'error');
        this.updateStats(game.player, game.world);
        this.showCharacterPanel();
    },

    /** Nurse a sick companion yourself (Character panel button). */
    _tendCompanion(npcId) {
        const game = this.game;
        if (!game || !game.player) return;
        const r = Ailments.tendCompanion(game.player, game.world, npcId);
        this.showNotification(r.success ? '⚕️ Tending' : '⚕️ Not Now', r.success ? r.message : r.reason, r.success ? (r.cured ? 'success' : 'info') : 'error');
        this.updateStats(game.player, game.world);
        this.showCharacterPanel();
    },

    /** Character-panel section: earned traits, progress toward the next, dynasty echo. */
    _traitsSectionHtml(player) {
        const info = Traits.describe(player);
        let html = '<div class="info-section-title">Traits</div>';
        if (!info.earned.length) {
            html += '<div style="font-size:11px; color:var(--text-secondary); padding:2px 0 6px;">You have not yet made a name for yourself. Your deeds will.</div>';
        }
        for (const t of info.earned) {
            const fx = Traits.effectText(t.effects);
            html += `
                <div class="info-row" title="${t.description}">
                    <span class="info-label">${t.icon} ${t.name}</span>
                    <span class="info-value" style="font-size:11px; color:var(--text-secondary);">${fx}</span>
                </div>`;
        }
        if (info.progress.length) {
            html += '<div style="font-size:11px; color:var(--text-secondary); margin-top:6px;">Becoming…</div>';
            for (const p of info.progress) {
                html += `
                <div class="info-row">
                    <span class="info-label">${p.icon} ${p.name}</span>
                    <span class="info-value">
                        <div style="display:flex; align-items:center; gap:6px;" title="${p.displaces ? `Earning it will cost you ${p.displaces}` : ''}">
                            <div style="width:60px; height:6px; background:rgba(255,255,255,0.1); border-radius:3px; overflow:hidden;">
                                <div style="width:${p.pct}%; height:100%; background:#9b7fd0; border-radius:3px;"></div>
                            </div>
                            <span>${p.pct}%</span>
                        </div>
                    </span>
                </div>`;
            }
        }
        if (info.echo.length) {
            html += '<div style="font-size:11px; color:var(--text-secondary); margin-top:6px;">Reputation of the dynasty</div>';
            for (const e of info.echo) {
                html += `
                <div class="info-row" title="Remembered from ${e.from || 'a past ruler'} — fades with time">
                    <span class="info-label">${e.icon} ${e.name}</span>
                    <span class="info-value" style="font-size:11px;">${Math.round(e.strength * 100)}% remembered</span>
                </div>`;
            }
        }
        return html;
    },

    /**
     * Show the Dynasties & Characters overview panel
     */
    showDynastiesPanel() {
        if (!this.game.world || typeof Characters === 'undefined') return;

        const player = this.game.player;
        let html = '';

        for (const kingdom of this.game.world.kingdoms) {
            if (!kingdom.isAlive) continue;
            const cd = kingdom.characterData;
            if (!cd) continue;

            const ruler = cd.ruler;
            if (!ruler || !ruler.isAlive) continue;

            // Gate behind ruler knowledge
            if (!player.knowsAbout(kingdom.id, 'ruler')) {
                html += `
                    <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-left:3px solid ${kingdom.color};border-radius:6px;padding:12px;margin-bottom:10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                            <span style="font-family:var(--font-display);color:var(--gold);font-size:14px;">
                                ${kingdom.name}
                            </span>
                        </div>
                        <div style="color: #95a5a6; font-style: italic; font-size: 12px;">You know nothing of this kingdom's ruling dynasty. Visit their settlements, speak with locals, or meet their lord to learn more.</div>
                    </div>
                `;
                continue;
            }

            // Trait badges
            const traitBadges = (ruler.traits || []).map(t => {
                const colorMap = { positive: '#27ae60', negative: '#c0392b', neutral: '#f1c40f' };
                const col = colorMap[t.category] || '#9a8e7e';
                return `<span style="background:${col}22;color:${col};padding:1px 5px;border-radius:3px;font-size:10px;" title="${t.description}">${t.icon||''} ${t.name}</span>`;
            }).join(' ');

            // Heirs count
            const livingHeirs = cd.children ? cd.children.filter(c => c.isAlive && c.age >= 16).length : 0;
            const totalChildren = cd.children ? cd.children.filter(c => c.isAlive).length : 0;

            // Advisor summary
            let advisorSummary = '';
            if (cd.advisors) {
                const advisorLines = Object.entries(cd.advisors).map(([roleId, adv]) => {
                    if (!adv) return '';
                    const role = Characters.ADVISOR_ROLES[roleId] || { icon: '👤', name: roleId };
                    const loyColor = adv.loyalty > 60 ? '#27ae60' : adv.loyalty > 30 ? '#f39c12' : '#c0392b';
                    // A councillor's loyalty is known inside the court (systems/realmIntel.js)
                    const inCourt = RealmIntel.can(this.game.player, this.game.world, kingdom, 'court');
                    return `<div style="display:flex;justify-content:space-between;font-size:11px;padding:2px 0;">
                        <span>${role.icon} ${role.name}: ${Characters.getFullName(adv)}</span>
                        ${inCourt ? `<span style="color:${loyColor}">${adv.loyalty}%</span>` : ''}
                    </div>`;
                }).join('');
                advisorSummary = advisorLines;
            }

            // Kingdom bonuses from characters
            // Combined bonuses (ruler, advisors, NPC lord, culture tradition)
            // and the realm's stability — all of these feed the kingdom AI
            let bonusHtml = '';
            // The realm's own traits and the temperament they give its AI
            const traits = KingdomBonuses.describeTraits(kingdom);
            if (traits.length > 0) {
                const pid = KingdomAI.personalityId(kingdom);
                const pers = KingdomAI.PERSONALITIES[pid] || {};
                const traitBadges = traits.map(t => `<span style="background:rgba(255,255,255,0.06);padding:1px 5px;border-radius:3px;" title="${t.summary}">${t.label}</span>`).join(' ');
                bonusHtml += `<div style="font-size:10px;color:var(--text-secondary);margin-top:4px;">🏰 Realm: ${traitBadges}
                    · <span title="${pers.summary || ''}">temperament: ${pers.label || pid}</span></div>`;
                bonusHtml += `<div style="font-size:10px;color:var(--text-muted);margin-top:2px;">${traits.filter(t => t.summary).map(t => `${t.label}: ${t.summary}`).join(' · ')}</div>`;
            }
            const bonusList = KingdomBonuses.summary(kingdom)
                .map(b => `${b.label} ${b.value > 0 ? '+' : ''}${(b.value * 100).toFixed(0)}%`);
            if (bonusList.length > 0) {
                // Append: the realm-traits line above must survive
                bonusHtml += `<div style="font-size:10px;color:var(--text-secondary);margin-top:4px;">${bonusList.join(' · ')}</div>`;
            }
            // The share of those bonuses that comes from the realm's peoples
            if (kingdom.peoples && kingdom.peoples.bonuses) {
                const fromPeoples = Object.entries(kingdom.peoples.bonuses)
                    .filter(([, v]) => Math.abs(v) >= 0.005)
                    .map(([k, v]) => `${KingdomBonuses.LABELS[k] || k} ${v > 0 ? '+' : ''}${(v * 100).toFixed(0)}%`);
                if (fromPeoples.length > 0) {
                    bonusHtml += `<div style="font-size:10px;color:var(--text-secondary);margin-top:2px;" title="Population-weighted values and traits of the peoples in this realm's settlements (included above)">🏘️ From its peoples: ${fromPeoples.join(' · ')} · harmony ${kingdom.peoples.harmony}</div>`;
                }
            }
            if (typeof kingdom.stability === 'number') {
                const st = kingdom.stability;
                const target = KingdomStability.target(kingdom, this.game.world);
                const why = target.parts.map(p => `${p.label} ${p.value > 0 ? '+' : ''}${p.value}`).join(', ');
                bonusHtml += `<div style="font-size:11px;margin-top:4px;" title="Heading toward ${Math.round(target.value)}: ${why}">🏛️ Stability: <span style="color:${KingdomStability.color(st)}">${Math.round(st)}/100 (${KingdomStability.label(st)})</span> · income ×${KingdomStability.incomeMultiplier(kingdom).toFixed(2)}${whyIcon(stabilityWhy(Causes.stability(kingdom, this.game.world)), 'Why?')}</div>`;
            }
            // The royal fleet and any blockade of its ports
            if (kingdom.navy && (kingdom.navy.ports || kingdom.navy.strength)) {
                const n = kingdom.navy;
                const by = KingdomNavy.blockaders(kingdom).map(id => (this.game.world.getKingdom(id) || {}).name || id);
                const fleet = RealmIntel.can(this.game.player, this.game.world, kingdom, 'military') ? `${n.strength}/${n.cap}` : this.game.player.knowsAbout(kingdom.id, 'military') ? `${RealmIntel.band('fleet', n.strength)} (rumour)` : 'unknown';
                bonusHtml += `<div style="font-size:11px;margin-top:2px;" title="Fleet strength / what its ports and treasury keep afloat">⚓ Fleet: ${fleet} · ${n.ports} port${n.ports === 1 ? '' : 's'}${by.length ? ` · <span style="color:#e67e22;">blockaded by ${by.join(', ')} (income ×${KingdomNavy.incomeFactor(kingdom).toFixed(2)})</span>` : ''}</div>`;
            }

            html += `
                <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-left:3px solid ${kingdom.color};border-radius:6px;padding:12px;margin-bottom:10px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                        <span style="font-family:var(--font-display);color:var(--gold);font-size:14px;">
                            ${kingdom.name}
                        </span>
                        <span style="font-size:11px;color:var(--text-secondary);">
                            Dynasty: ${cd.dynasty.name} (⭐${cd.dynasty.prestige})
                        </span>
                    </div>
                    <div style="font-size:12px;margin-bottom:4px;">
                        👑 <strong>${Characters.getDisplayName(ruler, kingdom)}</strong>, Age ${ruler.age} ${ruler.isIll ? '🤒' : ''}
                    </div>
                    <div style="margin-bottom:4px;">${traitBadges}</div>
                    ${cd.spouse && cd.spouse.isAlive ? `<div style="font-size:11px;color:var(--text-secondary);">💒 Consort: ${Characters.getFullName(cd.spouse)} (${cd.spouse.culture}${cd.spouse.culture !== kingdom.culture ? ' — Foreign' : ''})</div>` : ''}
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:2px;">
                        👨‍👧‍👦 Children: ${totalChildren} (${livingHeirs} eligible heirs)
                    </div>
                    ${bonusHtml}
                    <div style="margin-top:6px;border-top:1px solid rgba(255,255,255,0.05);padding-top:6px;">
                        ${advisorSummary}
                    </div>
                </div>
            `;
        }

        if (!html) {
            html = '<p style="color:var(--text-secondary);">No kingdoms with dynasty data available.</p>';
        }

        this.showCustomPanel('👑 Dynasties & Characters', html);
    },

    /**
     * Show a panel by ID
     */
    showPanel(panelId) {
        document.getElementById(panelId).classList.remove('hidden');
        PanelRefresh.note(this, panelId);
    },

    /**
     * Hide a panel by ID
     */
    hidePanel(panelId) {
        document.getElementById(panelId).classList.add('hidden');
        PanelRefresh.clear(this, panelId);
    },

    /**
     * Show a custom panel with dynamic content. opts.locked drops the close
     * button and Escape: the panel only goes when one of its own buttons acts
     * (the death screen, where closing would leave the player dead)
     */
    showCustomPanel(title, htmlContent, opts = {}) {
        const locked = !!opts.locked;
        // Where the player deals in kind there is no gold to speak of (ui/barterVoice.js)
        title = voice(this.game, title);
        const rawTitle = title;
        htmlContent = voice(this.game, htmlContent);
        // Remember which view painted the panel, to redraw it after the day (ui/panelRefresh.js)
        PanelRefresh.note(this);
        // A tab bar (setPanelNav) holds while the player moves between its views:
        // it survives re-renders made from inside the panel (or its dialogs), and
        // drops when a panel is opened from elsewhere (the map, the action menu, the HUD)
        // A button inside a tabbed view that opens some other panel (a different
        // title, no setPanelNav of its own) also leaves the bar behind
        const nav = this._panelNav;
        if (nav && !this._panelNavFresh && (this._clickInPanel === false || (nav._viewTitle != null && nav._viewTitle !== title))) this._panelNav = null;
        this._panelNavFresh = false;
        if (this._panelNav) this._panelNav._viewTitle = title;
        const navHtml = this._panelNavHtml();
        // A tabbed window keeps one title (the market of a town) whichever tab shows
        if (this._panelNav && this._panelNav.title) title = this._panelNav.title;

        // The title's leading emoji becomes the crest beside it (ui/icons.js titleCrest)
        const crest = titleCrest(title);
        const crestHtml = crest.glyph ? icon(crest.glyph) : `<span class="cp-crest-emoji">${crest.emoji}</span>`;

        const existing = document.getElementById('customPanel');
        if (existing) {
            // If panel exists, just update the content body to prevent "blips"
            const titleEl = existing.querySelector('.custom-panel-title');
            const changed = titleEl && titleEl.textContent !== crest.text;
            // A different window (not a tab of the same hub) leaves the one before on the Back trail
            const bodyEl = existing.querySelector('.custom-panel-body');
            if (changed && !opts.noTrail && !locked && bodyEl && !(this._panelNav && existing._nav === this._panelNav)) {
                this._panelTrail = this._panelTrail || [];
                this._panelTrail.push({ title: existing._rawTitle, html: bodyEl.innerHTML, nav: existing._nav || null });
                if (this._panelTrail.length > 8) this._panelTrail.shift();
            }
            existing._rawTitle = rawTitle;
            existing._nav = this._panelNav;
            if (titleEl) titleEl.textContent = crest.text;
            const crestEl = existing.querySelector('.cp-crest');
            if (crestEl && crestEl.dataset.crest !== (crest.glyph || crest.emoji)) {
                crestEl.innerHTML = crestHtml;
                crestEl.dataset.crest = crest.glyph || crest.emoji;
            }
            const navEl = existing.querySelector('.custom-panel-nav');
            if (navEl) {
                navEl.innerHTML = navHtml;
                navEl.style.display = navHtml ? '' : 'none';
            }
            existing.classList.toggle('custom-panel--hub', !!navHtml);
            existing._locked = locked;
            const closeEl = existing.querySelector('#closeCustomPanel');
            if (closeEl) closeEl.style.display = locked ? 'none' : '';
            this._syncPanelBack(existing, locked);
            const contentBody = existing.querySelector('.custom-panel-body');
            if (contentBody) {
                contentBody.innerHTML = htmlContent;
                // A new view starts at its top; a refresh of the same view keeps its place
                if (changed || this._panelNavSwitched) contentBody.scrollTop = 0;
            }
            this._panelNavSwitched = false;
            return; // Done update
        }

        const panel = document.createElement('div');
        panel.id = 'customPanel';
        panel.className = 'modal-panel' + (navHtml ? ' custom-panel--hub' : '');
        panel._locked = locked;
        // The frame's look (the action menu's: styles.css "PANEL REVAMP") is the
        // stylesheet's; only the placement is set here
        panel.style.cssText = `
            position: fixed;
            top: calc(7.5vh / var(--ui-zoom));
            left: 50%;
            transform: translateX(-50%);
            padding: 0;
            width: min(720px, calc(94vw / var(--ui-zoom)));
            max-height: var(--panel-max-h);
            z-index: 1000;
            overflow: hidden;
            display: flex;
            flex-direction: column;
        `;

        panel.innerHTML = `
            <div class="cp-head">
                <button id="cpBack" class="cp-back" title="Back (Backspace)" style="display:none;">← Back</button>
                <span class="cp-crest" data-crest="${crest.glyph || crest.emoji}">${crestHtml}</span>
                <h3 class="custom-panel-title">${crest.text}</h3>
                <button id="closeCustomPanel" class="cp-close" title="Close (Esc)"${locked ? ' style="display:none;"' : ''}>${icon('close')}</button>
            </div>
            <div class="custom-panel-nav" style="${navHtml ? '' : 'display:none;'}">${navHtml}</div>
            <div class="custom-panel-body" style="overflow-y: auto; flex: 1 1 auto; min-height: 0;">
                ${htmlContent}
            </div>
        `;

        panel._rawTitle = rawTitle;
        panel._nav = this._panelNav;
        document.body.appendChild(panel);
        this._panelTrail = [];
        this._syncPanelBack(panel, locked);

        document.getElementById('closeCustomPanel').addEventListener('click', () => {
            this.hideCustomPanel();
        });
        document.getElementById('cpBack').addEventListener('click', () => this.customPanelBack());
    },

    /** Show the header's Back button when there is a window to go back to (the one before, or the tile's menu). */
    _syncPanelBack(panel, locked) {
        const b = panel && panel.querySelector('#cpBack');
        if (!b) return;
        const n = this._panelTrail ? this._panelTrail.length : 0;
        b.style.display = !locked && (n || this._panelOrigin) ? '' : 'none';
        b.title = n ? 'Back to the window before (Backspace)' : 'Back to the actions menu (Backspace)';
    },

    /** Back: the window before this one, else the tile's actions menu. */
    customPanelBack() {
        const panel = typeof document !== 'undefined' && document.getElementById('customPanel');
        if (!panel || panel._locked) return false;
        const trail = this._panelTrail || [];
        if (trail.length) {
            const snap = trail.pop();
            this._panelNav = snap.nav || null;
            this._panelNavFresh = true;
            this.showCustomPanel(snap.title, snap.html, { noTrail: true });
            return true;
        }
        const origin = this._panelOrigin;
        this.hideCustomPanel();
        if (typeof origin === 'function') origin();
        return !!origin;
    },

    /**
     * Give the custom panel a tab bar that stays put while the player moves
     * between related views (the market's Buy, Sell, Invest, Ledger, ...).
     * nav = { id, title?, active, items: [{ key, label, title?, run(), inPlace? }], hosts? };
     * call it just before the showCustomPanel that renders the active view. An
     * inPlace item's run() only toggles content already in the panel. hosts maps
     * another panel's id to the tabs of this bar it shows under (ui/actionMenu/uiKit.js).
     */
    setPanelNav(nav) {
        this._panelNav = nav && Array.isArray(nav.items) && nav.items.length ? nav : null;
        this._panelNavFresh = true;
    },

    /** A tab of the panel's tab bar was clicked (data-ui-act="panelNavGo"). */
    panelNavGo(key) {
        const nav = this._panelNav;
        if (nav && key === '__more') {
            // The "More" tab opens a second row with the less-used views
            nav._moreOpen = !nav._moreOpen;
            const navEl = typeof document !== 'undefined' && document.getElementById('customPanel');
            const el = navEl && navEl.querySelector('.custom-panel-nav');
            if (el) el.innerHTML = this._panelNavHtml();
            return;
        }
        const item = nav && nav.items.find(i => i.key === key);
        if (!item) return;
        nav.active = key;
        nav._moreOpen = false;
        this._panelNavSwitched = true;
        // The view's own render keeps the bar (setPanelNav may replace it)
        this._panelNavFresh = true;
        item.run();
        // A tab that only toggles content already on the page ({ inPlace: true },
        // no showCustomPanel): light the tab and start the view at its top
        if (item.inPlace && this._panelNav === nav && typeof document !== 'undefined') {
            this._panelNavSwitched = false;
            this._panelNavFresh = false;
            const panel = document.getElementById('customPanel');
            const navEl = panel && panel.querySelector('.custom-panel-nav');
            if (navEl) navEl.innerHTML = this._panelNavHtml();
            const body = panel && panel.querySelector('.custom-panel-body');
            if (body) body.scrollTop = 0;
        }
    },

    _panelNavHtml() {
        const nav = this._panelNav;
        if (!nav) return '';
        const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const tab = (i, label = i.label, active = i.key === nav.active) => `<button class="panel-nav-tab${active ? ' active' : ''}" data-ui-act="panelNavGo" data-ui-args='${esc(JSON.stringify([i.key]))}'${i.title ? ` title="${esc(i.title)}"` : ''}>${glyphLabel(label)}</button>`;
        // Items marked { more: true } sit behind a "More" tab, so a window with
        // many views shows only its main few (the market: Buy, Sell, Ledger)
        const main = nav.items.filter(i => !i.more);
        const extra = nav.items.filter(i => i.more);
        let html = main.map(i => tab(i)).join('');
        if (extra.length) {
            const lit = extra.find(i => i.key === nav.active);
            html += tab({ key: '__more', title: 'More views' }, `${lit ? lit.label : (nav.moreLabel || 'More')} ${nav._moreOpen ? '▴' : '▾'}`, !!lit);
            if (nav._moreOpen) {
                // Grouped under plain headings, so a long list reads at a glance
                const groups = [];
                for (const i of extra) {
                    const g = i.group || '';
                    let b = groups.find(x => x.g === g);
                    if (!b) groups.push(b = { g, items: [] });
                    b.items.push(i);
                }
                html += `<div class="panel-nav-more">${groups.map(b => `<div class="panel-nav-group">${b.g ? `<span class="panel-nav-grouphead">${esc(b.g)}</span>` : ''}${b.items.map(i => tab(i)).join('')}</div>`).join('')}</div>`;
            }
        }
        return html;
    },

    /**
     * Hide the custom panel
     */
    hideCustomPanel() {
        const panel = document.getElementById('customPanel');
        // Settings previews Interface Size live: closing it falls back to the saved size
        if (panel && panel.querySelector('#gsUiScale')) applyUiScale(UI.loadSettings().uiScale);
        if (panel) panel.remove();
        this._panelNav = null;
        this._panelTrail = [];
        this._panelOrigin = null;
        PanelRefresh.clear(this);
    },

    /**
     * Show a confirmation modal for returning to the main menu
     */
    _showMainMenuConfirm() {
        const existing = document.getElementById('mainMenuConfirmOverlay');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'mainMenuConfirmOverlay';
        overlay.style.cssText = `
            position: fixed; inset: 0;
            background: rgba(0,0,0,0.75);
            backdrop-filter: blur(4px);
            z-index: 2000;
            display: flex; align-items: center; justify-content: center;
        `;

        overlay.innerHTML = `
            <div style="
                background: rgba(14,18,26,0.98);
                border: 2px solid var(--gold);
                border-radius: 10px;
                padding: 32px 28px 24px;
                min-width: 340px;
                max-width: 420px;
                box-shadow: 0 12px 48px rgba(0,0,0,0.9);
                text-align: center;
                font-family: var(--font-ui, sans-serif);
            ">
                <div style="font-size: 40px; margin-bottom: 12px;">🏠</div>
                <h2 style="margin: 0 0 10px; color: var(--gold); font-family: var(--font-display);">Return to Main Menu?</h2>
                <p style="margin: 0 0 24px; color: #aaa; font-size: 14px; line-height: 1.5;">
                    Any unsaved progress will be lost.<br>Consider saving before you leave.
                </p>
                <div style="display: flex; gap: 12px; justify-content: center;">
                    <button id="mainMenuConfirmCancel" style="
                        flex: 1; padding: 11px 0;
                        background: rgba(255,255,255,0.07);
                        border: 1px solid rgba(255,255,255,0.15);
                        border-radius: 6px;
                        color: #ccc; font-size: 14px; font-weight: 600;
                        cursor: pointer;
                        transition: background 0.15s;
                    ">Cancel</button>
                    <button id="mainMenuConfirmOk" style="
                        flex: 1; padding: 11px 0;
                        background: #7a2020;
                        border: 1px solid #a33;
                        border-radius: 6px;
                        color: #fff; font-size: 14px; font-weight: 700;
                        cursor: pointer;
                        transition: background 0.15s;
                    ">Leave Game</button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        // Every way out drops the Escape listener — left behind, it reopened
        // Settings on each later Escape press
        const onKey = (e) => {
            if (e.key === 'Escape') {
                close();
                this.showSettingsPanel();
            }
        };
        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };

        document.getElementById('mainMenuConfirmCancel').addEventListener('click', () => {
            close();
            this.showSettingsPanel();
        });

        document.getElementById('mainMenuConfirmOk').addEventListener('click', () => {
            close();
            // An Ironman run saves on the way out: wait for the write (core/saveStore.js is
            // asynchronous) rather than lean on 'beforeunload' (ui/game/ironman.js)
            if (this.game && SaveLoad.isIronman(this.game)) {
                const game = this.game;
                SaveLoad.saveGame(game).finally(() => { game._ironmanSavedForExit = true; location.reload(); });
                return;
            }
            location.reload();
        });

        // Close on backdrop click
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                close();
                this.showSettingsPanel();
            }
        });

        // Close on Escape
        document.addEventListener('keydown', onKey);
    },

    /**
     * Show the finances tracking modal
     */
    showFinancesPanel(player, world) {
        if (!player) return;

        const history = player.financeHistory || [];
        const recent = history.slice(-30); // Last 30 days

        // ── Summary stats ──
        let totalIncome = 0, totalExpenses = 0;
        const incomeByType = {};
        const expenseByType = {};
        for (const entry of recent) {
            totalIncome += entry.totalIncome || 0;
            totalExpenses += entry.totalExpenses || 0;
            // (operating flows only: stock, works and loan principal are capital — systems/ledger.js;
            // a trading line that lost money is an expense)
            for (const [k, v] of Object.entries(entry.income || {})) {
                if (Ledger.category(k).kind !== 'op') continue;
                if (v >= 0) incomeByType[k] = (incomeByType[k] || 0) + v;
                else expenseByType[k] = (expenseByType[k] || 0) - v;
            }
            for (const [k, v] of Object.entries(entry.expenses || {})) {
                if (Ledger.category(k).kind !== 'op') continue;
                expenseByType[k] = (expenseByType[k] || 0) + v;
            }
        }
        const netChange = totalIncome - totalExpenses;
        const avgDaily = recent.length > 0 ? Math.round(netChange / recent.length) : 0;

        // Label mapping for nice display
        const labels = {
            faith: '🙏 Faith Income',
            culture: '📚 Cultural Income',
            caravans: '🚚 Caravan Profits',
            contracts: '📜 Contract Pay',
            taxes: '🏛️ Tax Collection',
            armyUpkeep: '⚔️ Army Upkeep',
            loanPayments: '🏦 Loan Payments',
            informants: '🕵️ Informant Upkeep',
            propertyUpkeep: '🏗️ Property Upkeep',
        };
        // Hover: what the line is (data/chronicle.json ledger.categories desc)
        const tip = (k) => {
            const d = Ledger.category(k).desc;
            return d ? ` title="${String(d).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"` : '';
        };

        let html = '<div style="max-height: 500px; overflow-y: auto;">';

        // ── Current Balance ──
        html += `
            <div style="text-align: center; margin-bottom: 16px; padding: 16px; background: rgba(255,255,255,0.04); border-radius: 8px;">
                <div style="font-size: 12px; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 1px;">Current Balance</div>
                <div style="font-size: 32px; font-weight: bold; color: var(--gold); font-family: var(--font-display);">💰 ${Utils.formatNumber(player.gold)}</div>
                <div style="font-size: 13px; color: ${avgDaily >= 0 ? '#27ae60' : '#e74c3c'}; margin-top: 4px;">
                    ${avgDaily >= 0 ? '▲' : '▼'} ${avgDaily >= 0 ? '+' : ''}${Utils.formatGold(avgDaily)} gold/day avg (last ${recent.length} days)
                </div>
            </div>
        `;

        // ── Summary cards row ──
        html += `
            <div style="display: flex; gap: 8px; margin-bottom: 16px;">
                <div style="flex: 1; padding: 12px; background: rgba(39,174,96,0.1); border: 1px solid rgba(39,174,96,0.3); border-radius: 6px; text-align: center;">
                    <div style="font-size: 11px; color: #27ae60; text-transform: uppercase;">Income (${recent.length}d)</div>
                    <div style="font-size: 20px; font-weight: bold; color: #27ae60;">${totalIncome > 0 ? '+' : ''}${Utils.formatGold(totalIncome)}</div>
                </div>
                <div style="flex: 1; padding: 12px; background: rgba(231,76,60,0.1); border: 1px solid rgba(231,76,60,0.3); border-radius: 6px; text-align: center;">
                    <div style="font-size: 11px; color: #e74c3c; text-transform: uppercase;">Expenses (${recent.length}d)</div>
                    <div style="font-size: 20px; font-weight: bold; color: #e74c3c;">${totalExpenses > 0 ? '-' : ''}${Utils.formatGold(totalExpenses)}</div>
                </div>
                <div style="flex: 1; padding: 12px; background: rgba(${netChange >= 0 ? '39,174,96' : '231,76,60'},0.1); border: 1px solid rgba(${netChange >= 0 ? '39,174,96' : '231,76,60'},0.3); border-radius: 6px; text-align: center;">
                    <div style="font-size: 11px; color: ${netChange >= 0 ? '#27ae60' : '#e74c3c'}; text-transform: uppercase;">Net (${recent.length}d)</div>
                    <div style="font-size: 20px; font-weight: bold; color: ${netChange >= 0 ? '#27ae60' : '#e74c3c'};">${netChange > 0 ? '+' : ''}${Utils.formatGold(netChange)}</div>
                </div>
            </div>
        `;

        // ── Income breakdown ──
        const incomeKeys = Object.keys(incomeByType).sort((a, b) => incomeByType[b] - incomeByType[a]);
        if (incomeKeys.length > 0) {
            html += `<div style="margin-bottom: 16px;">`;
            html += `<div style="font-weight: bold; color: #27ae60; font-size: 13px; margin-bottom: 8px; border-bottom: 1px solid rgba(39,174,96,0.3); padding-bottom: 4px;">Income Sources</div>`;
            for (const k of incomeKeys) {
                const pct = totalIncome > 0 ? Math.round(incomeByType[k] / totalIncome * 100) : 0;
                html += `
                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 0; font-size: 12px;">
                        <span style="color: var(--text-secondary);"${tip(k)}>${labels[k] || Ledger.category(k).name}</span>
                        <span style="display: flex; align-items: center; gap: 8px;">
                            <span style="width: 60px; height: 6px; background: rgba(255,255,255,0.1); border-radius: 3px; display: inline-block; overflow: hidden;">
                                <span style="display: block; width: ${pct}%; height: 100%; background: #27ae60; border-radius: 3px;"></span>
                            </span>
                            <span style="color: #27ae60; font-weight: bold; min-width: 60px; text-align: right;">+${Utils.formatNumber(incomeByType[k])}</span>
                        </span>
                    </div>
                `;
            }
            html += `</div>`;
        }

        // ── Expense breakdown ──
        const expenseKeys = Object.keys(expenseByType).sort((a, b) => expenseByType[b] - expenseByType[a]);
        if (expenseKeys.length > 0) {
            html += `<div style="margin-bottom: 16px;">`;
            html += `<div style="font-weight: bold; color: #e74c3c; font-size: 13px; margin-bottom: 8px; border-bottom: 1px solid rgba(231,76,60,0.3); padding-bottom: 4px;">Expense Sources</div>`;
            for (const k of expenseKeys) {
                const pct = totalExpenses > 0 ? Math.round(expenseByType[k] / totalExpenses * 100) : 0;
                html += `
                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 0; font-size: 12px;">
                        <span style="color: var(--text-secondary);"${tip(k)}>${labels[k] || Ledger.category(k).name}</span>
                        <span style="display: flex; align-items: center; gap: 8px;">
                            <span style="width: 60px; height: 6px; background: rgba(255,255,255,0.1); border-radius: 3px; display: inline-block; overflow: hidden;">
                                <span style="display: block; width: ${pct}%; height: 100%; background: #e74c3c; border-radius: 3px;"></span>
                            </span>
                            <span style="color: #e74c3c; font-weight: bold; min-width: 60px; text-align: right;">-${Utils.formatNumber(expenseByType[k])}</span>
                        </span>
                    </div>
                `;
            }
            html += `</div>`;
        }

        // ── Gold history chart (ASCII-style bar chart) ──
        if (recent.length > 1) {
            html += `<div style="margin-bottom: 8px;">`;
            html += `<div style="font-weight: bold; color: var(--gold); font-size: 13px; margin-bottom: 8px; border-bottom: 1px solid rgba(245,197,66,0.3); padding-bottom: 4px;">Gold Over Time (last ${recent.length} days)</div>`;

            const goldValues = recent.map(e => e.goldEnd);
            const maxGold = Math.max(...goldValues, 1);
            const minGold = Math.min(...goldValues, 0);
            const range = maxGold - minGold || 1;

            html += `<div style="display: flex; align-items: flex-end; gap: 1px; height: 80px; padding: 4px 0;">`;
            for (let i = 0; i < recent.length; i++) {
                const entry = recent[i];
                const heightPct = Math.max(2, ((entry.goldEnd - minGold) / range) * 100);
                const color = entry.netChange >= 0 ? '#27ae60' : '#e74c3c';
                const barWidth = Math.max(3, Math.floor(360 / recent.length) - 1);
                html += `<div title="Day ${entry.day}: ${Utils.formatNumber(entry.goldEnd)}g (${entry.netChange >= 0 ? '+' : ''}${entry.netChange})" 
                    style="width: ${barWidth}px; height: ${heightPct}%; background: ${color}; border-radius: 2px 2px 0 0; min-height: 2px; cursor: help; opacity: 0.8;"></div>`;
            }
            html += `</div>`;
            html += `<div style="display: flex; justify-content: space-between; font-size: 10px; color: var(--text-secondary); margin-top: 2px;">
                <span>${Utils.formatNumber(minGold)}g</span>
                <span>${Utils.formatNumber(maxGold)}g</span>
            </div>`;
            html += `</div>`;
        }

        // ── Recent daily log ──
        if (recent.length > 0) {
            html += `<div>`;
            html += `<div style="font-weight: bold; color: white; font-size: 13px; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.15); padding-bottom: 4px;">Daily Log</div>`;
            const lastDays = recent.slice(-10).reverse(); // Show last 10 entries, newest first
            for (const entry of lastDays) {
                const dayInSeason = ((entry.day - 1) % 30) + 1;
                const incomeStr = entry.totalIncome > 0 ? `<span style="color: #27ae60;">+${entry.totalIncome}</span>` : '';
                const expenseStr = entry.totalExpenses > 0 ? `<span style="color: #e74c3c;">-${entry.totalExpenses}</span>` : '';
                const netColor = entry.netChange >= 0 ? '#27ae60' : '#e74c3c';
                html += `
                    <div style="display: flex; justify-content: space-between; padding: 3px 0; font-size: 11px; border-bottom: 1px solid rgba(255,255,255,0.04);">
                        <span style="color: var(--text-secondary); min-width: 110px;">Day ${dayInSeason}, ${entry.season} Y${entry.year}</span>
                        <span style="display: flex; gap: 12px;">
                            ${incomeStr}
                            ${expenseStr}
                            <span style="color: ${netColor}; font-weight: bold; min-width: 50px; text-align: right;">= ${entry.netChange >= 0 ? '+' : ''}${entry.netChange}</span>
                            <span style="color: var(--gold); min-width: 65px; text-align: right;">${Utils.formatNumber(entry.goldEnd)}g</span>
                        </span>
                    </div>
                `;
            }
            html += `</div>`;
        }

        if (recent.length === 0) {
            html += `<p style="color: var(--text-secondary); text-align: center; padding: 20px;">No financial data yet. End a day to start tracking.</p>`;
        }

        html += '</div>';

        this.showCustomPanel('💰 Finances', html);
    },

    // The Inventory window: ui/ui/inventoryPanel.js (showInventoryPanel, toggleInventoryPanel)

    /** Take up a weapon, shield or armour from the packs in its slot, or put it away (systems/arms.js). */
    equipArms(itemId) {
        const r = Arms.toggleEquip(this.game.player, itemId);
        const slotIcon = (Arms.config().slots[r.slot] || {}).icon || '⚔️';
        this.showNotification(r.success ? `${slotIcon} ${r.label}` : '⚔️ Arms & Armour', r.success ? r.text : (r.reason || 'Not possible.'), r.success ? 'success' : 'error');
        this.updateStats(this.game.player, this.game.world);
        Hotbar.refresh();
        this.showInventoryPanel();
    },

    /** Enshrine a treasure in the House hall for Prestige. */
    dedicateTreasure(itemId) {
        const r = Treasures.dedicate(this.game.player, itemId, this.game.world ? this.game.world.day : 0);
        if (r.success) this.showNotification('🏛️ Enshrined', `${Treasures.name(itemId)} now hangs in your hall. +${r.prestige} Prestige.`, 'success');
        else this.showNotification('Cannot Enshrine', r.reason, 'error');
        this.updateStats(this.game.player, this.game.world);
        this.showInventoryPanel();
    },

    /** Use a consumable treasure (holy water, rum). */
    useTreasure(itemId) {
        const r = Treasures.use(this.game.player, itemId);
        if (r.success) {
            const parts = [];
            if (r.health) parts.push(`+${r.health} health`);
            if (r.movement) parts.push(`+${r.movement} movement`);
            this.showNotification(`${(Treasures.def(itemId) || {}).icon || '✋'} ${Treasures.name(itemId)}`, parts.join(', ') || 'Used.', 'success');
        } else {
            this.showNotification('Cannot Use', r.reason, 'error');
        }
        this.updateStats(this.game.player, this.game.world);
        this.showInventoryPanel();
    },

    /**
     * Show quests panel
     */
    /** Accept an offered quest from the journal (max 5 active). */
    acceptQuest(questId) {
        const result = Quests.acceptQuest(this.game.player, questId, this.game.world);
        if (result.success) {
            this.showNotification('📜 Quest Accepted', result.quest.title, 'success');
        } else {
            this.showNotification('Cannot Accept', result.reason, 'error');
        }
        this.showQuestsPanel();
    },

    /** Take a task's other way out from the journal (sell the locket, let the son go). */
    /** Settle a matter of the House's own history from the journal (systems/houseQuests.js). */
    houseQuestAct(id, choice) {
        const r = HouseQuests.act(this.game.world, this.game.player, id, choice);
        if (r.success) this.showNotification('📜 The Matter Settled', r.text || 'It is done.', 'success');
        else this.showNotification('📜 Not Settled', r.reason || 'Nothing came of it.', r.failed ? 'warning' : 'info');
        if (this.updateStats) this.updateStats(this.game.player, this.game.world);
        this.showQuestsPanel();
    },

    /** Let a matter of the House's history lie (it ends as if left too long). */
    houseQuestDismiss(id) {
        const r = HouseQuests.dismiss(this.game.world, this.game.player, id);
        if (r.success) this.showNotification('📜 Left to Lie', r.text || 'You let it be.', 'info');
        this.showQuestsPanel();
    },

    resolveTaskAlt(questId) {
        const result = Quests.resolveTaskAlt(this.game.player, this.game.world, questId);
        if (result.success) {
            const got = result.got || {};
            const items = got.items || {};
            const kept = items.added && Object.keys(items.added).length ? PlayerInventory.describe(items.added) : '';
            const sold = items.sold && Object.keys(items.sold).length ? `${PlayerInventory.describe(items.sold)} sold for ${Utils.formatGold(items.gold)} gold (no room)` : '';
            const bits = [got.gold ? `+${Utils.formatGold(got.gold)} gold` : '', kept ? `+${kept}` : '', sold, got.renown ? `+${got.renown} renown` : '',
                got.karma ? `karma ${got.karma > 0 ? '+' : ''}${got.karma}` : '', got.holder ? `${got.holder} is in your debt${got.reputation ? ` (+${got.reputation} reputation)` : ''}` : ''].filter(Boolean).join(', ');
            this.showNotification('📜 Your Choice', `${result.text}${bits ? ` (${bits})` : ''} Word will get back to ${result.quest.giver ? result.quest.giver.name : 'them'}.`, 'warning');
            this.updateStats(this.game.player, this.game.world);
        } else {
            this.showNotification('Cannot', result.reason, 'error');
        }
        this.showQuestsPanel();
    },

    /** Turn down a plea the player's fame brought them (Quests.declinePlea). */
    declinePlea(questId) {
        const result = Quests.declinePlea(this.game.player, this.game.world, questId);
        if (result.success) this.showNotification('🙅 Plea Declined', result.message, 'info');
        else this.showNotification('Cannot', result.reason, 'error');
        this.showQuestsPanel();
    },

    showQuestsPanel() {
        const player = this.game.player;
        const world = this.game.world;

        let html = '';

        // ── ACTIVE JOBS SECTION ──
        const jobs = [];

        // Jail
        if (player.jailState) {
            const j = player.jailState;
            jobs.push({
                icon: '🔒',
                name: `Serving Jail Time`,
                detail: `Sentenced for ${j.offense} (offense #${j.offenseNumber})`,
                status: `${j.daysRemaining} day(s) remaining`,
                statusColor: '#e74c3c',
                location: j.settlement,
            });
        }

        // Indentured servitude
        if (player.indenturedServitude) {
            const s = player.indenturedServitude;
            jobs.push({
                icon: '⛓️',
                name: `Indentured Servitude`,
                detail: `Bound to ${s.captor}`,
                status: `${s.daysRemaining} day(s) remaining`,
                statusColor: '#e67e22',
                location: null,
            });
        }

        // Mercenary contract
        if (player.activeContract) {
            const c = player.activeContract;
            jobs.push({
                icon: '⚔️',
                name: c.name,
                // ...and what has happened on the march so far (the contract's log)
                detail: `Payment: ${Utils.formatGold(c.payment)}g${Number.isFinite(c.opposition) ? ` · foe ≈${c.opposition}` : ''}${c.losses ? ` · ${c.losses} lost` : ''}${c.loot ? ` · ${Utils.formatGold(c.loot)}g plunder` : ''}${c.items && Object.keys(c.items).length ? ` · spoils: ${PlayerInventory.describe(c.items)}` : ''}`
                    + ((c.log || []).length ? `<div style="margin-top: 4px; font-size: 11px; color: #aab;">${c.log.slice(-4).map(e => `· ${e.day != null ? `Day ${e.day}: ` : ''}${String(e.text || '').replace(/</g, '&lt;')}`).join('<br>')}</div>` : ''),
                status: `${c.daysRemaining} day(s) remaining`,
                statusColor: '#3498db',
                location: c.settlement,
            });
        }

        // Active bounties
        if (player.activeBounties && player.activeBounties.length > 0) {
            for (const b of player.activeBounties) {
                const daysLeft = b.daysLimit - (b.daysElapsed || 0);
                const isCriminal = b.type === 'criminal_hunt';
                const detail = isCriminal
                    ? `Reward: ${Utils.formatGold(b.actualPay)}g — ${b.targetName}, wanted for ${b.crime}.`
                    : `Reward: ${Utils.formatGold(b.actualPay)}g — ${b.description || ''}`;
                const status = isCriminal
                    ? (b.status === 'captured_pending_decision'
                        ? 'Captured — awaiting judgment'
                        : `${daysLeft} day(s) left · Last seen (${b.targetQ}, ${b.targetR})`)
                    : `${daysLeft} day(s) left`;
                jobs.push({
                    icon: b.icon || '📜',
                    name: b.name,
                    detail,
                    status,
                    statusColor: daysLeft <= 2 ? '#e74c3c' : '#2ecc71',
                    location: b.fromSettlement || null,
                });
            }
        }

        if (player.festivals && player.festivals.moraleBoostDays > 0) {
            jobs.push({
                icon: '🎉',
                name: 'Festival Spirit',
                detail: `Army morale bonus active (+${Math.round((player.festivals.moraleBoostValue || 0) * 100)}%)`,
                status: `${player.festivals.moraleBoostDays} day(s) remaining`,
                statusColor: '#f39c12',
                location: null,
            });
        }

        // Caravans in transit
        if (player.caravans && player.caravans.length > 0) {
            for (const c of player.caravans) {
                // Caravans carry { to, goods: { id: qty }, daysRemaining } (player/playerEconomy)
                const daysLeft = Math.max(0, Math.round(c.daysRemaining || 0));
                const cargo = c.goods && typeof c.goods === 'object'
                    ? Object.entries(c.goods).filter(([, n]) => n > 0)
                        .map(([g, n]) => `${n} ${g.replace(/_/g, ' ')}`).join(', ')
                    : c.goods;
                const selling = c.status === 'selling';
                const home = c.status === 'returning';
                jobs.push({
                    icon: '🐫',
                    name: home ? `Caravan home to ${c.to || c.from}` : selling ? `Caravan at ${c.to}` : `Caravan to ${c.to || c.destination || 'unknown'}`,
                    detail: c.goods && typeof c.goods === 'object'
                        ? PlayerEconomy.caravanStatusText(c)
                        : `Carrying ${cargo || 'goods'} — Expected profit: ${c.expectedProfit != null ? Utils.formatGold(c.expectedProfit) : '?'}g`,
                    status: selling ? `waiting for coin, ${c.waitLeft || 0} day(s) left` : `${daysLeft} day(s) ${home ? 'from home' : 'in transit'}`,
                    statusColor: selling || home ? '#e0a060' : '#f39c12',
                    location: null,
                });
            }
        }

        // Ships being built or moving
        if (player.ships && player.ships.length > 0) {
            for (const s of player.ships) {
                if (s.status === 'building') {
                    jobs.push({
                        icon: '🔨',
                        name: `Building ${s.name}`,
                        detail: `Ship under construction`,
                        status: `${s.buildDaysLeft} day(s) left`,
                        statusColor: '#f39c12',
                        location: s.dockedAt || null,
                    });
                } else if (s.status === 'moving') {
                    jobs.push({
                        icon: '⛵',
                        name: `${s.name} en route`,
                        detail: `Sailing to ${s.destinationName || 'destination'}`,
                        status: `${s.travelDaysLeft} day(s) remaining`,
                        statusColor: '#3498db',
                        location: null,
                    });
                }
            }
        }

        // Render active jobs
        html += '<h4 style="margin-top: 0; color:var(--text-primary); border-bottom: 2px solid #3498db; padding-bottom: 8px;">📋 Active Jobs & Commitments</h4>';
        if (jobs.length > 0) {
            for (const job of jobs) {
                html += `
                    <div style="margin-bottom: 8px; padding: 10px 12px; background: rgba(20, 20, 30, 0.5); border-left: 3px solid ${job.statusColor}; border-radius: 4px;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div>
                                <span style="font-size: 15px;">${job.icon}</span>
                                <strong style="color: var(--text-primary); margin-left: 4px;">${job.name}</strong>
                                ${job.location ? `<span style="font-size: 11px; color: var(--text-secondary); margin-left: 6px;">@ ${job.location}</span>` : ''}
                            </div>
                            <span style="font-size: 12px; color: ${job.statusColor}; font-weight: 600;">${job.status}</span>
                        </div>
                        <div style="font-size: 12px; color: var(--text-secondary); margin-top: 3px;">${job.detail}</div>
                    </div>
                `;
            }
        } else {
            html += '<p style="color: var(--text-secondary); font-style: italic;">No active jobs or commitments.</p>';
        }

        // ── THE HOUSE'S UNFINISHED BUSINESS (systems/houseQuests.js) ──
        html += houseQuestsHtml(world, player);

        // ── ACTIVE QUESTS ──
        html += '<h4 style="margin-top: 24px; color:var(--text-primary); border-bottom: 2px solid var(--gold); padding-bottom: 8px;">Active Quests</h4>';
        if (player.quests && player.quests.active && player.quests.active.length > 0) {
            for (const quest of player.quests.active) {
                const progress = Quests.getProgressSummary(quest);
                html += `
                    <div style="margin-bottom: 16px; padding: 16px; background: rgba(20, 20, 30, 0.6); border: 1px solid rgba(255, 215, 0, 0.3); border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.2);">
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
                            <div style="font-family: var(--font-display); font-size: 18px; color: var(--gold);">${quest.title}</div>
                            <div style="font-size: 12px; background: rgba(255,215,0,0.1); padding: 4px 8px; border-radius: 12px; color: var(--gold);">Active</div>
                        </div>
                        <div style="font-size: 14px; color: var(--text-secondary); margin-bottom: 12px; font-style: italic;">${quest.description}</div>
                        
                        <div style="background: rgba(0,0,0,0.2); padding: 8px; border-radius: 4px;">
                            <div style="font-size: 12px; font-weight: 600; margin-bottom: 4px; color: var(--text-primary);">Objectives:</div>
                            ${(quest.objectives || []).map(obj => {
                                const where = !obj.completed ? Quests.whereLine(obj, player, world) : '';
                                return `
                                <div style="display: flex; align-items: center; gap: 8px; font-size: 13px; margin-top: 4px; color: ${obj.completed ? '#2ecc71' : 'var(--text-secondary)'};">
                                    <span style="font-size: 16px;">${obj.completed ? '✅' : '⭕'}</span>
                                    <span>${obj.text} (${obj.current}/${obj.target})${where ? `<br><span style="font-size: 11px; color: var(--gold);">📍 ${where}</span>` : ''}</span>
                                </div>
                            `; }).join('')}
                            ${quest.carrying ? `<div style="font-size: 12px; margin-top: 6px; color: var(--text-primary);">🎒 Carrying: ${quest.carrying}</div>` : ''}
                            ${typeof quest.deadlineDay === 'number' && world ? `<div style="font-size: 11px; margin-top: 4px; color: var(--text-muted);">⏳ ${Math.max(0, quest.deadlineDay - (world.day || 0))} days left before ${quest.giver ? quest.giver.name : 'they'} give${quest.giver ? 's' : ''} up on you</div>` : ''}
                            ${quest.fameRequest ? `<button data-ui-act="declinePlea" data-ui-args='["${quest.id}"]' title="${quest.giver ? quest.giver.name : 'They'} will be a little disappointed" style="margin-top: 8px; margin-right: 6px; padding: 4px 10px; border: 1px solid rgba(160,160,180,0.5); border-radius: 4px; background: rgba(160,160,180,0.1); color: #ccd; cursor: pointer; font-size: 12px;">🙅 Turn the plea down</button>` : ''}
                            ${quest.alt && Quests.taskReady(quest) ? `<button data-ui-act="resolveTaskAlt" data-ui-args='["${quest.id}"]' title="${quest.giver ? quest.giver.name : 'They'} will hear of it" style="margin-top: 8px; padding: 4px 10px; border: 1px solid rgba(231,76,60,0.6); border-radius: 4px; background: rgba(231,76,60,0.12); color: #f5b7b1; cursor: pointer; font-size: 12px;">${quest.alt.label}</button>` : ''}
                        </div>
                    </div>
                `;
            }
        } else {
            html += '<p style="color: var(--text-secondary); font-style: italic;">No active quests at the moment.</p>';
        }

        // Available quests
        html += '<h4 style="margin-top: 24px; color:var(--text-primary); border-bottom: 2px solid var(--text-secondary); padding-bottom: 8px;">Available Quests</h4>';
        if (player.quests && player.quests.available && player.quests.available.length > 0) {
            for (const quest of player.quests.available) {
                const rewards = JSON.stringify(quest.rewards).replace(/{|}|"/g, '').replace(/,/g, ', ');
                html += `
                    <div style="margin-bottom: 12px; padding: 12px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px;">
                        <div style="font-weight: 600; margin-bottom: 4px; color: var(--text-primary);">${quest.title}</div>
                        <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 8px;">${quest.description}</div>
                        <div style="display: flex; gap: 8px; align-items: center; font-size: 11px;">
                            <span style="background: rgba(255,215,0,0.1); padding: 2px 6px; border-radius: 4px; color: var(--gold);">Rewards: ${rewards}</span>
                            ${quest.difficulty ? `<span style="color: var(--text-muted); text-transform: capitalize;">${quest.difficulty}</span>` : ''}
                            ${typeof quest.expiresDay === 'number' ? `<span style="color: var(--text-muted);" title="Stale postings come down; the board is refreshed weekly">Posted until day ${quest.expiresDay}</span>` : ''}
                            <button data-ui-act="acceptQuest" data-ui-args='["${quest.id}"]' style="margin-left: auto; padding: 4px 12px; border: none; border-radius: 4px; background: linear-gradient(135deg, var(--gold-dark), var(--gold)); color: #1a1207; font-weight: 700; cursor: pointer;">Accept</button>
                        </div>
                    </div>
                `;
            }
        } else {
            html += '<p style="color: var(--text-secondary); font-style: italic;">No new quests available.</p>';
        }

        // Tasks that came to nothing
        const failed = (player.quests && player.quests.failed) || [];
        if (failed.length) {
            html += `<h4 style="margin-top: 24px; color:var(--text-primary); border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px;">Failed (${failed.length})</h4>`;
            for (const q of failed.slice(-5).reverse()) {
                html += `<div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 4px;">✖ ${q.title} — ${q.failReason || 'abandoned'}</div>`;
            }
        }

        // Completed quests
        if (player.quests && player.quests.completed && player.quests.completed.length > 0) {
            html += `<h4 style="margin-top: 24px; color:var(--text-primary); border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px;">Completed (${player.quests.completed.length})</h4>`;
            html += '<div style="font-size: 13px; color: var(--text-secondary);">Journal → Deeds &amp; Records lists every quest completed and your achievements.</div>';
        }

        this.showCustomPanel('Quest Journal', html);
    },

    /**
     * Show a notification toast (Sims-style card)
     */
    showNotification(title, message, type = 'default') {
        // (sums told as goods' worth where the player deals in kind: ui/barterVoice.js)
        // (a held notice's card, releaseNotifications: voiced and logged when it came)
        const replay = !!this._notifReplay;
        if (!replay) {
            title = voice(this.game, title);
            message = voice(this.game, message);
        }
        // A day turning across frames (ui/game/dayTurn.js): logged now, its card held until the day is done
        if (this._heldNotifs && !replay) {
            this._logNotification(title, message, type);
            this._heldNotifs.push([title, message, type]);
            return;
        }
        const area = document.getElementById('notificationArea');
        if (!area) {
            // No HUD mounted (title screen, tests): still keep the log
            this._logNotification(title, message, type);
            return;
        }
        const notif = document.createElement('div');
        notif.className = `notification ${type}`;

        // Icon per type
        const typeIcons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️', default: '📌' };
        const icon = typeIcons[type] || typeIcons.default;

        notif.innerHTML = `
            <div class="notif-accent"></div>
            <div class="notif-icon">${icon}</div>
            <div class="notif-body">
                <div class="notif-title">${title}</div>
                <div class="notif-msg">${message}</div>
            </div>
            <button class="notif-dismiss" title="Dismiss">✕</button>
        `;
        // Newest on top; the overflow chip (if any) stays at the foot of the stack
        area.insertBefore(notif, area.firstChild);

        const dismiss = () => {
            if (notif._gone) return;
            notif._gone = true;
            notif.style.animation = 'notifOut 0.3s ease forwards';
            setTimeout(() => notif.remove(), 300);
        };

        // Dismiss button
        const dismissBtn = notif.querySelector('.notif-dismiss');
        if (dismissBtn) dismissBtn.addEventListener('click', dismiss);

        // A busy day must not bury the screen: keep the newest few cards and fold
        // the rest into a "+N more" chip that opens the event log.
        const MAX_CARDS = 3;
        // Errors and warnings (starving, a fleet in trouble) outlast routine news:
        // the cards folded first are the oldest of the least urgent.
        notif._rank = type === 'error' ? 3 : type === 'warning' ? 2 : 1;
        const live = [...area.querySelectorAll('.notification')].filter(n => !n._gone);
        if (live.length > MAX_CARDS) {
            const keep = new Set(live.map((n, i) => ({ n, i, r: n._rank || 1 }))
                .sort((a, b) => b.r - a.r || a.i - b.i).slice(0, MAX_CARDS).map(x => x.n));
            for (const old of live.filter(n => !keep.has(n))) {
                old._gone = true;
                old.remove();
                this._notifFolded = (this._notifFolded || 0) + 1;
            }
        }
        if (this._notifFolded > 0 && (live.length > MAX_CARDS || this._notifChipDue)) this._notifChip(area);

        // Play notification SFX based on type (a day's notices told together: one chime)
        if (typeof audioManager !== 'undefined' && !this._notifQuiet) {
            if (type === 'success') audioManager.playSFX('success');
            else if (type === 'error') audioManager.playSFX('error');
            else audioManager.playSFX('notify');
        }

        if (!replay) this._logNotification(title, message, type);

        // Auto-remove based on settings duration
        const duration = this._notifDuration || 4000;
        setTimeout(dismiss, duration);
    },

    /**
     * Hold the notices (a day's end run across frames, ui/game/dayTurn.js) until
     * releaseNotifications: then the few that would stay on screen are shown as cards
     * (the urgent first, then the newest), the rest go to the log and the "+N more" chip at
     * once, as a busy day's cards are folded, without building cards only to fold them.
     */
    holdNotifications() {
        if (!this._heldNotifs) this._heldNotifs = [];
    },

    releaseNotifications() {
        const held = this._heldNotifs;
        this._heldNotifs = null;
        if (!held || !held.length) return;
        // (the Activity Log once, for the whole day's notices)
        this._queueEventsRefresh();
        const MAX_CARDS = 3;
        const rank = (type) => (type === 'error' ? 3 : type === 'warning' ? 2 : 1);
        const shown = new Set(held.map((n, i) => ({ i, r: rank(n[2]) }))
            .sort((a, b) => b.r - a.r || b.i - a.i).slice(0, MAX_CARDS).map(x => x.i));
        const hasArea = typeof document !== 'undefined' && !!document.getElementById('notificationArea');
        let chimed = false;
        if (!hasArea) return;
        held.forEach(([title, message, type], i) => {
            if (shown.has(i)) {
                // (already voiced and logged: the card only)
                this._notifQuiet = chimed;
                this._notifReplay = true;
                try { this.showNotification(title, message, type); } finally { this._notifQuiet = false; this._notifReplay = false; }
                chimed = true;
            } else {
                this._notifFolded = (this._notifFolded || 0) + 1;
                this._notifChipDue = true;
            }
        });
        if (this._notifChipDue && hasArea) this._notifChip(document.getElementById('notificationArea'));
    },

    /** The "+N more" chip at the foot of the cards: the notices folded away, opening the log. */
    _notifChip(area) {
        this._notifChipDue = false;
        let chip = document.getElementById('notifOverflow');
        if (!chip) {
            chip = document.createElement('button');
            chip.id = 'notifOverflow';
            chip.type = 'button';
            chip.addEventListener('click', () => {
                this._notifFolded = 0;
                chip.remove();
                this.showEventLogPanel();
            });
        }
        chip.textContent = `+${this._notifFolded} more · open the log`;
        area.appendChild(chip);
        clearTimeout(this._notifChipTimer);
        this._notifChipTimer = setTimeout(() => {
            this._notifFolded = 0;
            chip.remove();
        }, (this._notifDuration || 4000) + 3000);
    },

    /** Record a notification in the event log (capped at 200 entries). */
    _logNotification(title, message, type) {
        const world = this.game && this.game.world;
        const dayInSeason = world ? ((world.day - 1) % 30) + 1 : 1;
        const season = world ? world.season : 'Spring';
        const year = world ? world.year : 1;
        this.notificationLog.push({
            title, message, type,
            day: dayInSeason, season, year,
            timestamp: Date.now()
        });
        if (this.notificationLog.length > 200) {
            this.notificationLog = this.notificationLog.slice(-200);
        }
        // Every entry reaches the Activity Log, not only those followed by an
        // updateStats (a level-up told from the game loop, a second in the
        // same frame): one refresh per frame, however many were logged
        this._notifSeq = (this._notifSeq || 0) + 1;
        // (notices held through a day's turn refresh it once, when it is done: releaseNotifications)
        if (!this._heldNotifs) this._queueEventsRefresh();
    },

    _queueEventsRefresh() {
        if (!this._eventsRefreshQueued && typeof this.updateEventsPanel === 'function' && typeof requestAnimationFrame === 'function') {
            this._eventsRefreshQueued = true;
            requestAnimationFrame(() => {
                this._eventsRefreshQueued = false;
                try { this.updateEventsPanel(); } catch (e) { /* HUD not mounted */ }
            });
        }
    },

    /**
     * Show the event log panel with all past notifications
     */
    showEventLogPanel() {
        const log = this.notificationLog;
        let html = '<div style="max-width: 650px;">';

        if (log.length === 0) {
            html += '<p style="color: var(--text-secondary); text-align: center; padding: 24px;">No events recorded yet.</p>';
        } else {
            // Show newest first
            const typeIcons = {
                success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️', default: '📌'
            };
            const typeBorders = {
                success: 'var(--accent-green)', error: 'var(--accent-red)',
                info: 'var(--accent-blue)', default: 'var(--gold)'
            };
            for (let i = log.length - 1; i >= 0; i--) {
                const entry = log[i];
                const icon = typeIcons[entry.type] || typeIcons.default;
                const borderColor = typeBorders[entry.type] || typeBorders.default;
                html += `
                    <div style="padding: 8px 12px; margin-bottom: 6px; background: rgba(255,255,255,0.03); border-left: 3px solid ${borderColor}; border-radius: 4px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px;">
                            <span style="font-family: var(--font-display); font-size: 12px; font-weight: 600; color: var(--gold); text-transform: uppercase; letter-spacing: 0.5px;">${icon} ${entry.title}</span>
                            <span style="font-size: 11px; color: var(--text-muted);">Day ${entry.day}, ${entry.season}, Year ${entry.year}</span>
                        </div>
                        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.4;">${entry.message}</div>
                    </div>`;
            }
        }

        html += '</div>';
        this.showCustomPanel('📋 Event Log', html);
    },
});
