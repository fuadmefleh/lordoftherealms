// Espionage — spies members (split from the original monolith).
import { Espionage } from './_ref.js';
import { DataLoader, Utils, Technology, Hex, Tavern, Characters, Economy, MoneySupply } from './_imports.js';
import { Townsfolk } from '../townsfolk.js';
import { TownJobs } from '../townJobs.js';
import { FarHire } from '../farHire.js';

// Spies are townsfolk (systems/townsfolk.js): the people of the town the
// player stands in who would take the work this week (a hash of the town,
// the week and the person — no dice, so reopening the menu offers the same
// faces), their skills from their station, trade and temper
// (data/espionage.json folk). The recruit fee goes into their own purse. A
// town with no one willing: people of the nearest towns, recruited by letter
// at a dearer fee (a spy needn't travel: they work from where they live).
// spy.folkUid / spy.home tie the agent to their roster record; spies from
// before (no folkUid) work on as they were.

const SKILLS = ['infiltration', 'sabotage', 'gathering', 'combat'];
const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
function _seedOf(world) { return (world && world.generationParams && world.generationParams.seed) || 1; }
function _h(...parts) { return Utils.hashStr(parts.join('|')) >>> 0; }
/** A small stream from a key (a person's own: their skills don't change between menus). */
function _stream(key) {
    let s = (Utils.hashStr(String(key)) >>> 0) || 1;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const FOLK_DEFAULTS = {
    minAge: 18, maxAge: 62, weekDays: 7, candidates: [2, 4], letterFeeMult: 1.6, letterCandidates: 3,
    aptitudeScale: 8, roles: {}, jobs: {}, temper: {},
};

Object.assign(Espionage, {
    // ── Default config (overridden by data/espionage.json) ──
    CONFIG: {
        maxSpies: 8,
        baseRecruitCost: 300,
        baseUpkeep: 15,
        maxActiveMissions: 5,
        missionCheckInterval: 1,
        spyCaptureBaseChance: 0.08,
        loyaltyDecayPerDay: 0.1,
        loyaltyMinBeforeBetrayal: 20,
        experiencePerMission: 50,
        levelUpThreshold: 150,
        maxSpyLevel: 5,
        requiredTech: 'espionage',
        fogRevealRadius: 4,
        fogRevealDuration: 30,
    },

    SPY_NAMES: null,

    SPY_SKILLS: null,

    SPY_TRAITS: null,

    MISSIONS: null,

    MISSION_OUTCOMES: null,

    LEVEL_TITLES: null,

    REBELLION_EFFECTS: null,

    _nextSpyId: 1,

    // ═══════════════════════════════════════
    //  DATA ACCESS HELPERS
    // ═══════════════════════════════════════
    _getData() {
        if (typeof DataLoader !== 'undefined' && DataLoader.espionage) {
            return DataLoader.espionage;
        }
        return null;
    },

    _getConfig() {
        const data = this._getData();
        if (data && data.config) {
            return { ...this.CONFIG, ...data.config };
        }
        return this.CONFIG;
    },

    _getMissions() {
        if (this.MISSIONS) return this.MISSIONS;
        const data = this._getData();
        if (data && data.missions) return data.missions;
        return {};
    },

    _getMissionOutcomes() {
        if (this.MISSION_OUTCOMES) return this.MISSION_OUTCOMES;
        const data = this._getData();
        if (data && data.missionOutcomes) return data.missionOutcomes;
        return {};
    },

    _getSpyTraits() {
        if (this.SPY_TRAITS) return this.SPY_TRAITS;
        const data = this._getData();
        if (data && data.spyTraits) return data.spyTraits;
        return [];
    },

    _getSpyNames() {
        if (this.SPY_NAMES) return this.SPY_NAMES;
        const data = this._getData();
        if (data && data.spyNames) return data.spyNames;
        return { male: ['Shadow', 'Vex', 'Dagger'], female: ['Velvet', 'Mist', 'Ivy'], surnames: ['the Silent', 'the Quick'] };
    },

    _getLevelTitles() {
        if (this.LEVEL_TITLES) return this.LEVEL_TITLES;
        const data = this._getData();
        if (data && data.levelTitles) return data.levelTitles;
        return [
            { level: 1, title: 'Novice Agent', icon: '🔰' },
            { level: 2, title: 'Field Operative', icon: '🕵️' },
            { level: 3, title: 'Shadow Agent', icon: '🌑' },
            { level: 4, title: 'Master Spy', icon: '🎭' },
            { level: 5, title: 'Spymaster Elite', icon: '👁️' },
        ];
    },

    _getRebellionEffects() {
        if (this.REBELLION_EFFECTS) return this.REBELLION_EFFECTS;
        const data = this._getData();
        if (data && data.rebellionEffects) return data.rebellionEffects;
        return {};
    },

    // ═══════════════════════════════════════
    //  INITIALIZATION
    // ═══════════════════════════════════════
    /**
     * Ensure player.espionage state exists
     */
    initPlayer(player) {
        if (!player.espionage) {
            player.espionage = {
                spies: [],
                activeMissions: [],
                completedMissions: 0,
                totalSpiesRecruited: 0,
                revealedTiles: [], // { q, r, expiresDay }
                rebellions: [],    // { kingdomId, severity, startDay, duration }
            };
        }
        if (!player.espionage.revealedTiles) player.espionage.revealedTiles = [];
        if (!player.espionage.rebellions) player.espionage.rebellions = [];
        if (!player.espionage.activeMissions) player.espionage.activeMissions = [];
        if (!player.espionage.sabotaged) player.espionage.sabotaged = []; // { kingdomId, penalty, daysRemaining }
    },

    /**
     * Check if the player has the espionage tech researched
     */
    hasEspionageTech(player) {
        if (typeof Technology === 'undefined') return false;
        const status = Technology.getTechStatus(player, this._getConfig().requiredTech);
        return status === 'researched' || status === 'implemented';
    },

    // ═══════════════════════════════════════
    //  SPY GENERATION & RECRUITMENT
    // ═══════════════════════════════════════
    _folkConfig() {
        const d = this._getData();
        const f = _obj(d && d.folk) || {};
        return { ...FOLK_DEFAULTS, ...f };
    },

    /** Apply the picked spy traits' effects and work out upkeep, fee and loyalty. */
    _finishSpy(base, spyTraits, quality, loyalty) {
        const config = this._getConfig();
        const skills = base.skills;
        for (const trait of spyTraits) {
            if (!trait.effect) continue;
            for (const k of SKILLS) {
                if (trait.effect[k]) skills[k] = Math.min(10, skills[k] + trait.effect[k]);
            }
        }
        let upkeep = config.baseUpkeep + Math.floor(quality * 10);
        let recruitCost = config.baseRecruitCost + Math.floor(quality * 200);
        for (const trait of spyTraits) {
            const e = trait.effect || {};
            if (e.upkeepReduction) upkeep = Math.floor(upkeep * (1 - e.upkeepReduction));
            if (e.recruitCostReduction) recruitCost = Math.floor(recruitCost * (1 - e.recruitCostReduction));
            if (e.loyaltyBonus) loyalty = Math.min(100, loyalty + e.loyaltyBonus);
            if (e.loyaltyPenalty) loyalty = Math.max(10, loyalty + e.loyaltyPenalty);
        }
        return { ...base, skills, traits: spyTraits.map(t => t.id), loyalty, upkeep, recruitCost };
    },

    /**
     * An invented spy — only where no town roster can be drawn on (a world
     * without rosters, a test's mock). `rng` defaults to the shared seedable RNG.
     */
    _inventSpy(player, world, rng = null) {
        const R = rng || (() => Utils.random());
        const pick = arr => arr[Math.floor(R() * arr.length)];
        const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
        const names = this._getSpyNames();
        const traits = this._getSpyTraits();
        const gender = R() < 0.5 ? 'male' : 'female';
        const namePool = names[gender] || names.male;
        const name = `${pick(namePool)} ${pick(names.surnames)}`;
        const quality = R();
        const skillBase = Math.floor(quality * 3) + 2;
        const skills = {};
        for (const k of SKILLS) skills[k] = Math.min(10, skillBase + ri(0, 2));
        const numTraits = R() < 0.3 ? 2 : 1;
        const spyTraits = [];
        const avail = [...traits];
        for (let i = 0; i < numTraits && avail.length > 0; i++) spyTraits.push(avail.splice(ri(0, avail.length - 1), 1)[0]);
        const loyalty = 60 + ri(0, 30);
        return this._finishSpy({
            id: this._nextSpyId++, name, gender, skills, status: 'idle', currentMission: null,
            recruitDay: world ? world.day : 0,
            location: player ? { q: player.q, r: player.r } : { q: 0, r: 0 },
            missionsCompleted: 0, experience: 0, level: 1,
        }, spyTraits, quality, loyalty);
    },

    /** What a townsperson brings to the work: { intrigue, willing, loyalty, skills, traits } (data/espionage.json folk). */
    _folkAptitude(p) {
        const F = this._folkConfig();
        const out = { intrigue: 0, willing: 0, loyalty: 0, skills: { infiltration: 0, sabotage: 0, gathering: 0, combat: 0 }, traits: [] };
        const add = (m) => {
            if (!_obj(m)) return;
            out.intrigue += _num(m.intrigue);
            out.willing += _num(m.willing);
            out.loyalty += _num(m.loyalty);
            for (const k of SKILLS) out.skills[k] += _num(m[k]);
            for (const t of Array.isArray(m.traits) ? m.traits : []) if (!out.traits.includes(t)) out.traits.push(t);
        };
        const roles = _obj(F.roles) || {};
        add(roles[p.retired || p.role] || roles.villager);
        if (p.job && p.job.id) add((_obj(F.jobs) || {})[p.job.id]);
        for (const t of p.traits || []) add((_obj(F.temper) || {})[t]);
        return out;
    },

    /** Would this person take the work this week? (a hash of the person and the week, under their willingness) */
    _folkWilling(world, folk, p, week) {
        const u = (_h(_seedOf(world), 'spyWilling', folk.q, folk.r, p.id, week) % 10000) / 10000;
        return u < Math.max(0, this._folkAptitude(p).willing) ? u : null;
    },

    /** A spy record for a townsperson (stable: from their uid, not the shared RNG). */
    _spyFromFolk(player, world, folk, p, s, opts = {}) {
        const F = this._folkConfig();
        const uid = `${folk.q},${folk.r}#${p.id}`;
        const R = _stream(`${_seedOf(world)}|spy|${uid}`);
        const apt = this._folkAptitude(p);
        const quality = Math.max(0, Math.min(1, (apt.intrigue + R() * 3) / Math.max(1, _num(F.aptitudeScale, 8))));
        const skillBase = Math.floor(quality * 3) + 2;
        const skills = {};
        for (const k of SKILLS) skills[k] = Math.max(1, Math.min(10, skillBase + Math.floor(R() * 2) + apt.skills[k]));
        const all = this._getSpyTraits();
        // (one or two of the traits their life gives them, in an order of their own)
        const cand = apt.traits.map(id => all.find(t => t.id === id)).filter(Boolean);
        cand.sort((a, b) => _h(uid, a.id) - _h(uid, b.id));
        const picked = cand.slice(0, R() < 0.35 ? 2 : 1);
        const loyalty = Math.max(10, Math.min(100, 55 + Math.floor(R() * 30) + apt.loyalty));
        const spy = this._finishSpy({
            id: this._nextSpyId++, name: Townsfolk.name(p), gender: p.gender === 'female' ? 'female' : 'male',
            skills, status: 'idle', currentMission: null,
            recruitDay: world ? world.day : 0,
            location: { q: folk.q, r: folk.r },
            missionsCompleted: 0, experience: 0, level: 1,
            folkUid: uid, home: { q: folk.q, r: folk.r, pid: p.id, town: s ? s.name : '' },
            role: Townsfolk.roleTitle(p),
        }, picked, quality, loyalty);
        if (opts.byLetter) {
            spy.byLetter = true;
            spy.recruitCost = Math.round(spy.recruitCost * _num(F.letterFeeMult, 1.6));
            spy.dist = opts.dist;
        }
        return spy;
    },

    /** Uids of townsfolk already in the player's network (any status). */
    _spyUids(player) {
        const out = new Set();
        for (const sp of (player && player.espionage && player.espionage.spies) || []) if (sp.folkUid) out.add(sp.folkUid);
        return out;
    },

    /** Grown, at home, free, of an age, not already a spy of the player's. */
    _folkFree(p, day, F, taken, folk) {
        if (!p || !Townsfolk.isHere(p) || p.role === 'child' || p.farCall || p.templeCall || p.wedHouse) return false;
        const age = Townsfolk.age(p, day);
        if (age < _num(F.minAge, 18) || age > _num(F.maxAge, 62)) return false;
        return !taken.has(`${folk.q},${folk.r}#${p.id}`);
    },

    _week(world) {
        return Math.floor(_num(world && world.day) / Math.max(1, _num(this._folkConfig().weekDays, 7)));
    },

    /** Townsfolk of the town here willing this week, best first: [{ folk, p, s }]. */
    _localFolk(player, world) {
        const tile = world && typeof world.getTile === 'function' && player ? world.getTile(player.q, player.r) : null;
        const s = tile && tile.settlement;
        if (!s) return [];
        let folk = s.folk;
        if (!_obj(folk) || !Array.isArray(folk.people)) {
            try { folk = s.folk = Townsfolk.seed(s, world, { q: tile.q, r: tile.r }); } catch (e) { folk = null; }
        }
        if (!_obj(folk) || !Array.isArray(folk.people)) return [];
        if (!Number.isFinite(folk.q)) { folk.q = tile.q; folk.r = tile.r; }
        try { TownJobs.ensure(folk, s, world); } catch (e) { /* no trades yet */ }
        const F = this._folkConfig();
        const day = _num(world.day);
        const week = this._week(world);
        const taken = this._spyUids(player);
        const busy = FarHire.serving(world, player, 'spy');
        const out = [];
        for (const p of Townsfolk.residents(folk)) {
            if (!this._folkFree(p, day, F, taken, folk) || busy(p, folk)) continue;
            const u = this._folkWilling(world, folk, p, week);
            if (u == null) continue;
            out.push({ folk, p, s, score: this._folkAptitude(p).intrigue + u });
        }
        out.sort((a, b) => b.score - a.score || a.p.id - b.p.id);
        const [lo, hi] = Array.isArray(F.candidates) ? F.candidates : [2, 4];
        const n = lo + (_h(_seedOf(world), 'spyCount', tile.q, tile.r, week) % (Math.max(0, hi - lo) + 1));
        return out.slice(0, n);
    },

    /**
     * The people willing to spy for the player this week: townsfolk of the
     * town here; else, by letter, of the nearest towns (dearer — they work
     * from home). The same faces all week, less those already recruited. A
     * world without rosters offers invented ones, seeded by the place and the
     * week (no re-roll by reopening the menu).
     */
    getRecruitCandidates(player, world) {
        const local = this._localFolk(player, world);
        if (local.length) return local.map(c => this._spyFromFolk(player, world, c.folk, c.p, c.s));
        const F = this._folkConfig();
        const day = _num(world && world.day);
        const week = this._week(world);
        const taken = this._spyUids(player);
        let far = [];
        if (player && world && typeof world.getSettlementViews === 'function') {
            try {
                far = FarHire.find(world, player.q, player.r,
                    (p, at) => this._folkFree(p, day, F, taken, at.folk) && this._folkWilling(world, at.folk, p, week) != null,
                    {
                        candidates: _num(F.letterCandidates, 3), minAge: _num(F.minAge, 18), maxAge: _num(F.maxAge, 62), perTown: 1, player, role: 'spy',
                        sort: (a, b) => this._folkAptitude(b.p).intrigue - this._folkAptitude(a.p).intrigue || a.id - b.id,
                    });
            } catch (e) { far = []; }
        }
        if (far.length) return far.map(c => this._spyFromFolk(player, world, c.at.folk, c.p, c.at.s, { byLetter: true, dist: c.dist }));
        // No rosters anywhere: invented faces, the same all week
        const R = _stream(`${_seedOf(world)}|spyInvent|${player ? player.q : 0},${player ? player.r : 0}|${week}`);
        const n = 2 + Math.floor(R() * 3);
        const list = [];
        for (let i = 0; i < n; i++) list.push(this._inventSpy(player, world, R));
        return list;
    },

    /** One candidate (the best willing here, else by letter, else invented): for bots and old callers. */
    generateSpy(player, world) {
        return this.getRecruitCandidates(player, world)[0] || this._inventSpy(player, world);
    },

    /**
     * Recruit a specific spy. A townsperson's fee goes into their own purse;
     * an invented one's is spent in the nearest town.
     */
    recruitSpy(player, spy, world) {
        this.initPlayer(player);
        const config = this._getConfig();

        if (player.espionage.spies.length >= config.maxSpies) {
            return { success: false, reason: `Maximum spy capacity reached (${config.maxSpies})` };
        }

        if (player.gold < spy.recruitCost) {
            return { success: false, reason: `Not enough gold (need ${Utils.formatGold(spy.recruitCost)}g)` };
        }

        let person = null;
        if (spy.folkUid) {
            if (this._spyUids(player).has(spy.folkUid)) return { success: false, reason: `${spy.name} already works for you.` };
            person = spy.home ? FarHire.person(world, spy.home) : null;
            if (!person || !person.p || !Townsfolk.isHere(person.p)) return { success: false, reason: `${spy.name} is no longer to be found.` };
            const other = FarHire.serving(world, player, 'spy')(person.p, spy.home);
            if (other) return { success: false, reason: `${spy.name} is already in your service (${other}).` };
        }

        if (person) {
            FarHire.pay(player, person.at.folk, person.p, spy.recruitCost, world);
        } else {
            player.gold -= spy.recruitCost;
            if (world && !Economy.payNearest(world, player.q, player.r, spy.recruitCost)) MoneySupply.leak(world, -spy.recruitCost, 'spyRecruit');
        }
        spy.recruitDay = world.day;
        // (one recruited by letter works from where they live)
        spy.location = spy.byLetter && spy.home ? { q: spy.home.q, r: spy.home.r } : { q: player.q, r: player.r };
        player.espionage.spies.push(spy);
        player.espionage.totalSpiesRecruited++;

        return { success: true, spy, cost: spy.recruitCost, byLetter: !!spy.byLetter };
    },

    /**
     * Dismiss a spy
     */
    dismissSpy(player, spyId) {
        this.initPlayer(player);
        const idx = player.espionage.spies.findIndex(s => s.id === spyId);
        if (idx === -1) return { success: false, reason: 'Spy not found' };

        const spy = player.espionage.spies[idx];
        if (spy.status === 'on_mission') {
            return { success: false, reason: 'Cannot dismiss a spy on an active mission' };
        }

        player.espionage.spies.splice(idx, 1);
        return { success: true, spy };
    },

    // ═══════════════════════════════════════
    //  MISSIONS
    // ═══════════════════════════════════════
    /**
     * Get available missions for a spy, filtered by level
     */
    getAvailableMissions(spy) {
        const missions = this._getMissions();
        const available = [];

        for (const [id, mission] of Object.entries(missions)) {
            available.push({
                ...mission,
                unlocked: spy.level >= (mission.requiredLevel || 1),
                lockReason: spy.level < (mission.requiredLevel || 1)
                    ? `Requires level ${mission.requiredLevel} (spy is level ${spy.level})`
                    : null,
            });
        }

        return available;
    },

    /**
     * Get kingdoms that can be targeted for a mission
     */
    getTargetKingdoms(player, world, missionType) {
        if (!world || !world.kingdoms) return [];
        const targets = [];

        for (const kingdom of world.kingdoms) {
            if (!kingdom.isAlive) continue;
            // Can't target own kingdom (except counter_espionage)
            if (missionType !== 'counter_espionage' && kingdom.id === player.allegiance) continue;
            // Counter-espionage targets own kingdom
            if (missionType === 'counter_espionage' && kingdom.id !== player.allegiance) continue;

            targets.push({
                id: kingdom.id,
                name: kingdom.name,
                color: kingdom.color,
                military: kingdom.military,
                treasury: kingdom.treasury,
                territory: kingdom.territory ? kingdom.territory.length : 0,
            });
        }

        // For counter_espionage with no allegiance, allow defending current location
        if (missionType === 'counter_espionage' && targets.length === 0) {
            targets.push({ id: '_self', name: 'Your Domain', color: '#ffffff', military: 0, treasury: 0, territory: 0 });
        }

        return targets;
    },

    /**
     * Assign a spy to a mission
     */
    assignMission(player, spyId, missionType, targetKingdomId, world) {
        this.initPlayer(player);
        const config = this._getConfig();
        const missions = this._getMissions();
        const mission = missions[missionType];
        if (!mission) return { success: false, reason: 'Unknown mission type' };

        const spy = player.espionage.spies.find(s => s.id === spyId);
        if (!spy) return { success: false, reason: 'Spy not found' };
        if (spy.status !== 'idle') return { success: false, reason: 'Spy is not available' };
        if (spy.level < (mission.requiredLevel || 1)) {
            return { success: false, reason: `Spy must be level ${mission.requiredLevel} for this mission` };
        }

        const activeMissions = player.espionage.activeMissions.length;
        if (activeMissions >= config.maxActiveMissions) {
            return { success: false, reason: `Maximum active missions reached (${config.maxActiveMissions})` };
        }

        if (player.gold < (mission.goldCost || 0)) {
            return { success: false, reason: `Not enough gold (need ${Utils.formatGold(mission.goldCost)}g)` };
        }

        // The mission's cost (bribes, lodging, a horse) is spent where it runs: in the
        // target realm's towns, else the town nearest the spy. Nowhere that keeps coin to
        // spend it in, nothing is spent.
        const cost = this._spendMissionCost(world, spy, targetKingdomId, mission.goldCost || 0);
        player.gold = Utils.cents(player.gold - cost);

        // Calculate actual difficulty based on spy skills
        const primarySkill = spy.skills[mission.primarySkill] || 3;
        const skillModifier = (primarySkill - 5) * 0.05; // Each skill point ±5% difficulty
        const levelModifier = (spy.level - 1) * 0.05;
        const difficulty = Math.max(0.05, Math.min(0.95, mission.baseDifficulty - skillModifier - levelModifier));

        // Calculate duration reduction from skill
        const durationReduction = Math.floor(primarySkill * 0.3);
        const duration = Math.max(3, mission.baseDuration - durationReduction);

        const activeMission = {
            id: 1e6 + Utils.nextId() * 1000 + Math.floor(Utils.random() * 1000),
            spyId: spy.id,
            type: missionType,
            targetKingdom: targetKingdomId,
            startDay: world.day,
            duration,
            progress: 0,
            difficulty,
            captureChance: mission.captureChance || config.spyCaptureBaseChance,
        };
        // Counter-espionage guards the holdings within counterRadius of where the spy is posted
        if (missionType === 'counter_espionage') {
            activeMission.stationQ = player.q;
            activeMission.stationR = player.r;
        }

        spy.status = 'on_mission';
        spy.currentMission = activeMission.id;
        player.espionage.activeMissions.push(activeMission);

        return { success: true, mission: activeMission, spy, cost };
    },

    /** Spend a mission's cost into the towns where it runs. → what was spent (0: nowhere keeps coin). */
    _spendMissionCost(world, spy, targetKingdomId, amount) {
        const a = Utils.cents(Math.max(0, Number(amount) || 0));
        if (!(a > 0) || !world) return 0;
        const k = Array.isArray(world.kingdoms) ? world.kingdoms.find(x => x && x.id === targetKingdomId) : null;
        if (k && Economy.payRealm(k, world, a) > 0) return a;
        const at = spy.location || {};
        return Economy.payNearest(world, at.q, at.r, a) ? a : 0;
    },

    /**
     * Recall a spy from their current mission (with potential penalties)
     */
    recallSpy(player, spyId) {
        this.initPlayer(player);
        const spy = player.espionage.spies.find(s => s.id === spyId);
        if (!spy) return { success: false, reason: 'Spy not found' };
        if (spy.status !== 'on_mission') return { success: false, reason: 'Spy is not on a mission' };

        // Remove mission
        const mIdx = player.espionage.activeMissions.findIndex(m => m.spyId === spyId);
        if (mIdx !== -1) {
            player.espionage.activeMissions.splice(mIdx, 1);
        }

        spy.status = 'idle';
        spy.currentMission = null;

        // Loyalty penalty for recall
        spy.loyalty = Math.max(10, spy.loyalty - 5);

        return { success: true, spy };
    },
});
