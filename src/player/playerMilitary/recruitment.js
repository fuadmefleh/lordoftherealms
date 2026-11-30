// PlayerMilitary — recruitment members (split from the original monolith).
import { PlayerMilitary } from './_ref.js';
import { PlayerCoin } from '../playerCoin.js';
import { PenalLabour } from '../../systems/penalLabour.js';
import { Horses } from '../../systems/horses.js';
import { Utils, Technology, House, SettlementServices, PlayerEffects, Peoples, Ships, Economy, SettlementSize, Arms } from './_imports.js';

Object.assign(PlayerMilitary, {
    /**
     * Unit types the player can recruit
     */
    UNIT_TYPES: {
        MILITIA: {
            id: 'militia',
            name: 'Militia',
            icon: '🗡️',
            cost: 50,
            upkeep: 2,
            strength: 5,
            description: 'Basic fighters, cheap but weak',
            minSettlement: 'village',  // available everywhere
            minPopulation: 0,
        },
        SOLDIER: {
            id: 'soldier',
            name: 'Soldier',
            icon: '⚔️',
            cost: 100,
            upkeep: 5,
            strength: 10,
            description: 'Trained warriors, reliable in battle',
            minSettlement: 'town',
            minPopulation: 0,
        },
        KNIGHT: {
            id: 'knight',
            name: 'Knight',
            icon: '🛡️',
            cost: 300,
            upkeep: 15,
            strength: 30,
            description: 'Elite cavalry, devastating in combat',
            minSettlement: 'capital',
            minPopulation: 3000,
        },
        ARCHER: {
            id: 'archer',
            name: 'Archer',
            icon: '🏹',
            cost: 80,
            upkeep: 4,
            strength: 8,
            description: 'Ranged attackers, good for defense',
            minSettlement: 'town',
            minPopulation: 0,
        },
        PIKEMAN: {
            id: 'pikeman',
            name: 'Pikeman',
            icon: '🗡️',
            cost: 110,
            upkeep: 5,
            strength: 12,
            description: 'Anti-cavalry infantry formation specialist',
            minSettlement: 'town',
            minPopulation: 1000,
        },
    },

    FORMATION_ROLES: {
        cavalry: ['knight', 'cavalry', 'heavy_cavalry', 'war_elephant'],
        archer: ['archer', 'longbowman', 'crossbowman'],
        pikeman: ['pikeman', 'soldier', 'militia'],
    },

    // ──────────── UNIT SPECIAL STATS ────────────

    /** Per-type stats beyond strength/upkeep that a recruited unit carries. */
    UNIT_TRAIT_KEYS: ['domain', 'siegeBonus', 'defenseBonus', 'rangeBonus', 'speed', 'sightRange',
        'specialAbility', 'commanderKillChance', 'spellPower'],

    /** Base sight radius and march speed a Scout's sightRange/speed improve on. */
    BASE_SIGHT_RANGE: 3,
    BASE_UNIT_SPEED: 4,

    /** Days a soldier saved by Surgery fights at half strength. */
    WOUNDED_DAYS: 5,

    /** Look up a unit type definition by id (recruitable or tech-unlocked). */
    getUnitDef(unitType) {
        if (!unitType) return null;
        const id = String(unitType).toLowerCase();
        for (const pool of [PlayerMilitary.UNIT_TYPES, Technology.TECH_UNITS]) {
            for (const def of Object.values(pool || {})) {
                if (def && def.id === id) return def;
            }
        }
        return null;
    },

    /** Build the army entry for a freshly recruited unit of type `def`. */
    makeArmyUnit(def) {
        const unit = {
            type: def.id,
            name: def.name,
            icon: def.icon,
            strength: def.strength,
            upkeep: def.upkeep,
            experience: 0,
            level: 1,
        };
        for (const key of PlayerMilitary.UNIT_TRAIT_KEYS) {
            if (def[key] !== undefined) unit[key] = def[key];
        }
        return unit;
    },

    /**
     * A unit's special stat. Units from older saves lack the copied fields,
     * so fall back to their type definition.
     */
    unitTrait(unit, key) {
        if (!unit) return undefined;
        if (unit[key] !== undefined) return unit[key];
        const def = PlayerMilitary.getUnitDef(unit.type);
        return def ? def[key] : undefined;
    },

    /** Summed special stats of the player's army (sight/speed: best unit). */
    getArmySpecials(player) {
        const out = { siegeBonus: 0, defenseBonus: 0, rangeBonus: 0, commanderKillChance: 0,
            spellPower: 0, sightRange: 0, speed: 0 };
        for (const unit of player.army || []) {
            for (const key of ['siegeBonus', 'defenseBonus', 'rangeBonus', 'commanderKillChance', 'spellPower']) {
                const v = PlayerMilitary.unitTrait(unit, key);
                if (typeof v === 'number') out[key] += v;
            }
            const sight = PlayerMilitary.unitTrait(unit, 'sightRange');
            if (typeof sight === 'number') out.sightRange = Math.max(out.sightRange, sight);
            const speed = PlayerMilitary.unitTrait(unit, 'speed');
            if (typeof speed === 'number') out.speed = Math.max(out.speed, speed);
        }
        return out;
    },

    /** Extra fog-of-war radius from Scouts riding with the army. */
    getScoutVisionBonus(player) {
        const sight = PlayerMilitary.getArmySpecials(player).sightRange;
        return Math.max(0, sight - PlayerMilitary.BASE_SIGHT_RANGE);
    },

    /** Extra daily movement from Scouts finding quick paths (+1 per 4 speed above base, max 2). */
    getScoutMovementBonus(player) {
        const speed = PlayerMilitary.getArmySpecials(player).speed;
        return Math.min(2, Math.max(0, Math.floor((speed - PlayerMilitary.BASE_UNIT_SPEED) / 4)));
    },

    // ──────────── NAVAL UNITS & BATTLE THEATRES ────────────
    // Units with domain "sea" (War Galleys) never fight inland. How much of
    // each domain fights depends on the theatre (data/military.json →
    // navalRules.theatreWeights):
    //   land    — inland battles: soldiers only
    //   coastal — raids and sieges on a port settlement: galleys blockade
    //   sea     — fights on the water: galleys at full strength, soldiers
    //             fight from the decks, and the ship you're aboard joins in
    // Galleys also escort the player's own ships (Ships.getEscortStrength).

    /** Is this army unit a warship? */
    isNavalUnit(unit) {
        return Ships.isNavalUnit(unit);
    },

    /** Fighting strength of the army's war galleys. */
    getNavalStrength(player) {
        return Ships.getSquadronStrength(player);
    },

    /** The battle theatre for fighting at a settlement: coastal if it's a port. */
    settlementTheatre(world, tile) {
        if (!world || typeof world.getTile !== 'function' || !tile || typeof tile.q !== 'number') return 'land';
        return Ships.isPortTile(world, tile.q, tile.r) ? 'coastal' : 'land';
    },

    /** The battle theatre for a fight on this tile: sea on water or aboard ship, else land. */
    tileTheatre(tile, player = null) {
        if (player && player.boardedShip) return 'sea';
        return Ships.isWaterTile(tile) ? 'sea' : 'land';
    },

    /** { land, sea } weights for a theatre. */
    theatreWeights(theatre = 'land') {
        const weights = Ships.getNavalRules().theatreWeights;
        return weights[theatre] || weights.land;
    },

    /**
     * Strength the player brings to a battle in `theatre`, split by source.
     * `ship` is the boarded ship's own fighting strength (sea only).
     */
    getTheatreStrengthBreakdown(player, theatre = 'land') {
        const w = PlayerMilitary.theatreWeights(theatre);
        const land = Math.floor(PlayerMilitary.getArmyStrength(player) * (w.land || 0));
        const naval = Math.floor(PlayerMilitary.getNavalStrength(player) * (w.sea || 0));
        let ship = 0;
        if (theatre === 'sea' && player.boardedShip) {
            const boarded = Ships.getShipById(player, player.boardedShip);
            if (boarded) ship = Ships._getShipCombatStrength(boarded, null);
        }
        return { land, naval, ship, total: land + naval + ship };
    },

    getTheatreStrength(player, theatre = 'land') {
        return PlayerMilitary.getTheatreStrengthBreakdown(player, theatre).total;
    },

    /** Army units that take part (and can fall) in a battle in `theatre`. */
    _theatreParticipant(unit, theatre = 'land') {
        const w = PlayerMilitary.theatreWeights(theatre);
        return PlayerMilitary.isNavalUnit(unit) ? (w.sea || 0) > 0 : (w.land || 0) > 0;
    },

    /** Short summary of a unit type's specials, for recruit screens. */
    describeUnitTraits(def) {
        if (!def) return '';
        const parts = [];
        if (def.domain === 'sea') {
            const rules = Ships.getNavalRules();
            parts.push('Sea unit: never fights on land');
            parts.push(`escorts your ships (+${Math.round(rules.escortShare * 100)}% of its strength in sea fights)`);
            parts.push(`blockades ports you raid or besiege (+${Math.round((rules.theatreWeights.coastal.sea || 0) * 100)}%)`);
        }
        if (def.requiresPort) parts.push('Recruited only at ports');
        if (def.siegeBonus) parts.push(`Siege: +${def.siegeBonus}% army power vs settlements`);
        if (def.defenseBonus) parts.push(`Defending: +${def.defenseBonus / 2.5}% army power`);
        if (def.rangeBonus) parts.push(`Volleys: up to +${def.rangeBonus * 3}% vs melee`);
        if (def.sightRange) parts.push(`Vision +${Math.max(0, def.sightRange - PlayerMilitary.BASE_SIGHT_RANGE)}`);
        if (def.speed && def.speed > PlayerMilitary.BASE_UNIT_SPEED) {
            parts.push(`+${Math.min(2, Math.floor((def.speed - PlayerMilitary.BASE_UNIT_SPEED) / 4))} movement/day`);
        }
        if (def.commanderKillChance) parts.push(`${Math.round(def.commanderKillChance * 100)}% chance to slay the enemy commander`);
        if (def.spellPower) parts.push(`Spells: −${Math.round(def.spellPower * 100)}% enemy power`);
        return parts.join(' · ');
    },

    /**
     * Battle multipliers from unit specials and military techs:
     * siege engines (attacking settlements), shield walls (defending),
     * longbow volleys (vs melee), crossbow piercing (ranged share),
     * plate armour (enemy power and casualties), battle mages (area spells)
     * and assassins (chance to slay the enemy commander, breaking their morale).
     * Draws randomness only when the army has assassins.
     */
    getBattleSpecials(player, context, playerComp, enemyComp) {
        const sp = PlayerMilitary.getArmySpecials(player);
        let playerMult = 1;
        let enemyMult = 1;
        let casualtyMult = 1;
        if (context.siege && sp.siegeBonus > 0) playerMult *= 1 + Math.min(1, sp.siegeBonus / 100);
        if (context.defending && sp.defenseBonus > 0) playerMult *= 1 + Math.min(0.5, sp.defenseBonus / 250);
        if (sp.rangeBonus > 0) {
            const melee = (enemyComp.cavalry || 0) + (enemyComp.pikeman || 0);
            playerMult *= 1 + Math.min(0.3, sp.rangeBonus * 0.03) * melee;
        }
        const piercing = Technology.getEffectTotal(player, 'rangedPiercing');
        if (piercing > 0) playerMult *= 1 + piercing * (playerComp.archer || 0);
        const armour = Technology.getEffectTotal(player, 'unitDefenseBonus');
        if (armour > 0) {
            enemyMult *= Math.max(0.5, 1 - armour / 2);
            casualtyMult *= Math.max(0.5, 1 - armour / 2);
        }
        if (sp.spellPower > 0) enemyMult *= 1 - Math.min(0.3, sp.spellPower);
        let commanderSlain = false;
        if (sp.commanderKillChance > 0) {
            commanderSlain = Utils.random() < Math.min(0.6, sp.commanderKillChance);
        }
        return { playerMult, enemyMult, casualtyMult, commanderSlain };
    },

    /** Wounded soldiers heal a day at a time; returns how many recovered today. */
    tickWounded(player) {
        let healed = 0;
        for (const unit of player.army || []) {
            if (unit.woundedDays > 0) {
                unit.woundedDays--;
                if (unit.woundedDays === 0) { delete unit.woundedDays; healed++; }
            }
        }
        return healed;
    },

    _normalizeComposition(comp) {
        const c = {
            cavalry: Math.max(0, comp.cavalry || 0),
            archer: Math.max(0, comp.archer || 0),
            pikeman: Math.max(0, comp.pikeman || 0),
        };
        const total = c.cavalry + c.archer + c.pikeman;
        if (total <= 0) return { cavalry: 0.34, archer: 0.33, pikeman: 0.33 };
        c.cavalry /= total;
        c.archer /= total;
        c.pikeman /= total;
        return c;
    },

    _roleForUnitType(unitType) {
        for (const [role, types] of Object.entries(PlayerMilitary.FORMATION_ROLES)) {
            if (types.includes(unitType)) return role;
        }
        return 'pikeman';
    },

    getArmyComposition(player) {
        if (!player.army || player.army.length === 0) {
            return PlayerMilitary._normalizeComposition({});
        }

        const comp = { cavalry: 0, archer: 0, pikeman: 0 };
        for (const unit of player.army) {
            // Warships have no place in a land formation
            if (PlayerMilitary.isNavalUnit(unit)) continue;
            const role = PlayerMilitary._roleForUnitType(unit.type);
            const levelBonus = 1 + ((unit.level || 1) - 1) * 0.1;
            comp[role] += (unit.strength || 1) * levelBonus;
        }

        return PlayerMilitary._normalizeComposition(comp);
    },

    inferEnemyComposition(enemyStrength, enemyName = '', context = {}) {
        if (context.enemyComposition) {
            return PlayerMilitary._normalizeComposition(context.enemyComposition);
        }

        const name = (enemyName || '').toLowerCase();
        if (name.includes('raider') || name.includes('cavalry') || name.includes('knight')) {
            return PlayerMilitary._normalizeComposition({ cavalry: 0.55, archer: 0.15, pikeman: 0.30 });
        }
        if (name.includes('patrol')) {
            return PlayerMilitary._normalizeComposition({ cavalry: 0.35, archer: 0.30, pikeman: 0.35 });
        }
        if (name.includes('city') || name.includes('capital') || name.includes('garrison')) {
            return PlayerMilitary._normalizeComposition({ cavalry: 0.20, archer: 0.35, pikeman: 0.45 });
        }
        if (name.includes('bandit') || name.includes('pirate')) {
            return PlayerMilitary._normalizeComposition({ cavalry: 0.35, archer: 0.20, pikeman: 0.45 });
        }
        if (enemyStrength < 35) {
            return PlayerMilitary._normalizeComposition({ cavalry: 0.20, archer: 0.20, pikeman: 0.60 });
        }
        return PlayerMilitary._normalizeComposition({ cavalry: 0.30, archer: 0.30, pikeman: 0.40 });
    },

    _counterScore(attackerComp, defenderComp) {
        const advantage =
            attackerComp.cavalry * defenderComp.archer +
            attackerComp.archer * defenderComp.pikeman +
            attackerComp.pikeman * defenderComp.cavalry;

        const disadvantage =
            defenderComp.cavalry * attackerComp.archer +
            defenderComp.archer * attackerComp.pikeman +
            defenderComp.pikeman * attackerComp.cavalry;

        return advantage - disadvantage;
    },

    _counterMultiplier(attackerComp, defenderComp) {
        const score = PlayerMilitary._counterScore(attackerComp, defenderComp);
        return Math.max(0.8, Math.min(1.25, 1 + score * 0.75));
    },

    _terrainIsHills(terrainId = '') {
        return ['hills', 'highlands', 'foothills'].includes(terrainId);
    },

    _terrainIsPlains(terrainId = '') {
        return ['plains', 'grassland', 'steppe', 'savanna'].includes(terrainId);
    },

    _terrainMultiplier(terrainId, composition) {
        if (PlayerMilitary._terrainIsHills(terrainId)) {
            return 1 + composition.archer * 0.18;
        }
        if (PlayerMilitary._terrainIsPlains(terrainId)) {
            return 1 + composition.cavalry * 0.18;
        }
        return 1;
    },

    _moraleValue(ownStrength, enemyStrength, leadershipBonus = 0) {
        const ratio = enemyStrength / Math.max(1, ownStrength);
        const pressurePenalty = Math.max(0, ratio - 1) * 0.34;
        const morale = 1 - pressurePenalty + leadershipBonus;
        return Math.max(0.45, Math.min(1.2, morale));
    },

    /** Does a side break? mult scales the chance (a decimated army's steel: player/decimation.js breakMult). */
    _checkMoraleBreak(ownStrength, enemyStrength, moraleValue, mult = 1) {
        const outnumberedRatio = enemyStrength / Math.max(1, ownStrength);
        if (outnumberedRatio < 1.8) return false;
        const chance = Math.max(0.05, Math.min(0.75, (outnumberedRatio - 1.6) * 0.45 + (1 - moraleValue) * 0.6));
        return Utils.random() < chance * (Number.isFinite(mult) ? mult : 1);
    },

    _getSettlementComposition(settlement, tile) {
        const composition = { cavalry: 0.18, archer: 0.32, pikeman: 0.50 };
        if (settlement.type === 'capital') {
            composition.archer += 0.08;
            composition.pikeman += 0.04;
        } else if (settlement.type === 'city') {
            composition.archer += 0.05;
        } else if (settlement.type === 'village') {
            composition.pikeman += 0.08;
        }

        const terrainId = tile?.terrain?.id;
        if (PlayerMilitary._terrainIsPlains(terrainId)) {
            composition.cavalry += 0.08;
        } else if (PlayerMilitary._terrainIsHills(terrainId)) {
            composition.archer += 0.08;
        }

        return PlayerMilitary._normalizeComposition(composition);
    },

    _getWorldUnitComposition(worldUnit) {
        switch (worldUnit.type) {
            case 'raider':
                return { cavalry: 0.65, archer: 0.10, pikeman: 0.25 };
            case 'patrol':
                return { cavalry: 0.35, archer: 0.35, pikeman: 0.30 };
            case 'settler':
            case 'caravan':
            case 'ship':
            case 'fishing_boat':
                return { cavalry: 0.10, archer: 0.10, pikeman: 0.80 };
            case 'pirate':
                return { cavalry: 0.20, archer: 0.45, pikeman: 0.35 };
            default:
                return { cavalry: 0.30, archer: 0.25, pikeman: 0.45 };
        }
    },

    /**
     * Settlement tier hierarchy for recruitment checks
     */
    SETTLEMENT_TIER: SettlementSize.TIER,

    /**
     * Companies this settlement can still give: roughly one per 50 people
     * (martial peoples and a Barracks give more), per town per period
     * (data/military.json → levies.periodDays; the count rides on
     * settlement.levy — player/playerMilitary/levies.js). The men are the
     * town's own: recruiting takes them out of its head count and roster.
     */
    getRecruitmentCapacity(settlement, day = null) {
        return PlayerMilitary.levyLeft(settlement, day);
    },

    /**
     * Check if a unit type is available at a given settlement
     */
    isUnitAvailable(unit, settlement, context = {}) {
        const size = SettlementSize.meets({ minSettlement: 'village', ...unit }, settlement);
        if (!size.ok) return { available: false, reason: size.reason };
        // Warships are built and manned at ports (context.isPort, from the caller's world)
        if (unit.requiresPort && !context.isPort) return { available: false, reason: 'Requires a port (a settlement on the water)' };
        return { available: true };
    },

    /**
     * Check if a tech unit type is available at a given settlement
     */
    isTechUnitAvailable(unit, settlement, context = {}) {
        // Data-driven units (data/technology.json → minSettlement) use the common check
        if (unit.minSettlement) return PlayerMilitary.isUnitAvailable(unit, settlement, context);
        const tierMap = PlayerMilitary.SETTLEMENT_TIER;
        const settTier = tierMap[settlement.type] || 0;
        // Longbowman: town+  |  Cavalry: city+  |  Siege Engine: capital only
        if (unit.id === 'longbowman' && settTier < 2) return { available: false, reason: 'Requires town or larger' };
        if (unit.id === 'cavalry' && settTier < 3) return { available: false, reason: 'Requires city or capital' };
        if (unit.id === 'siege_engine' && settTier < 4) return { available: false, reason: 'Requires a capital' };
        return { available: true };
    },

    /**
     * Recruit a unit at a settlement
     */
    /**
     * Gold to recruit `unit`, after the Marshal's military discount and —
     * when recruiting at `settlement` — its martial peoples' discount.
     */
    getRecruitCost(player, unit, settlement = null, world = null) {
        const peoples = settlement ? Peoples.recruitModifiers(settlement).costMult : 1;
        // Iron, horses and coal near the settlement arm recruits cheaply
        // (resourceBonuses.military; read from the daily cache without a world)
        const resources = Economy.recruitCostMultiplier(world, settlement);
        // A horse of yours schooled for war mounts the cavalryman: he costs less (systems/horses.js)
        const remount = unit.id === 'cavalry' || unit.id === 'knight' ? Horses.remountMult(player) : 1;
        return Math.round(unit.cost * PlayerEffects.recruitCostMultiplier(player) * peoples * resources * remount);
    },

    recruitUnit(player, unitType, settlement, context = {}) {
        const world = context.world || null;
        const unit = PlayerMilitary.UNIT_TYPES[unitType.toUpperCase()];
        if (!unit) return { success: false, reason: 'Invalid unit type' };
        const cost = PlayerMilitary.getRecruitCost(player, unit, settlement, world);

        // Check gold
        if (player.gold < cost) {
            return { success: false, reason: `Need ${Utils.formatGold(cost)} gold (have ${Math.floor(player.gold)})` };
        }

        // Check settlement requirements (context.isPort for warships)
        const avail = PlayerMilitary.isUnitAvailable(unit, settlement, context);
        if (!avail.available) {
            return { success: false, reason: avail.reason };
        }

        // Check recruitment capacity (per town, per period: player/playerMilitary/levies.js)
        const day = world ? Math.floor(world.day || 1) : null;
        if (day != null) PlayerMilitary._levyToday = day;
        const capacity = PlayerMilitary.getRecruitmentCapacity(settlement, day);
        if (capacity <= 0) {
            return { success: false, reason: `${settlement.name || 'This settlement'} has given all the recruits it can for now (pop: ${settlement.population})` };
        }
        const men = PlayerMilitary.levyMen(unit);
        if (!PlayerMilitary.levyCanSpare(settlement, men)) {
            return { success: false, reason: `${settlement.name || 'This settlement'} has too few people left to spare ${men} men` };
        }

        player.gold -= cost;
        // (the war horse of yours goes with him)
        if ((unit.id === 'cavalry' || unit.id === 'knight') && Horses.remountMult(player) < 1) Horses.takeWarHorse(player);
        // The bounty goes to the recruits, who spend it in town
        Economy.payTown(settlement, cost);

        // Add to player's army (special stats travel with the unit)
        if (!player.army) player.army = [];
        const made = PlayerMilitary.makeArmyUnit(unit);
        player.army.push(made);
        // Its men are the town's own: out of its head count, its young men off its roster
        const levy = PlayerMilitary.raiseLevy(player, made, settlement, world);

        // Arm him (systems/arms.js): from your own stores first, then the town's
        // armourers' stock at its price (context.buyArms === false: he comes with
        // what he owns). A town with no market keeps the old abstraction (no kit).
        const arms = PlayerMilitary.armRecruit(player, made, settlement, { world, buy: context.buyArms !== false });

        // Increase combat skill
        player.skills.combat = Math.min(10, player.skills.combat + 0.3);

        return { success: true, unit, arms, armed: arms ? Arms.unitFactor(made) : 1, men: levy.men, folk: levy.folk };
    },

    /**
     * Issue a fresh recruit his kit (systems/arms.js): the packs first, then
     * (opts.buy) the town's market. Where the town keeps no market and the
     * packs hold nothing for him, he keeps the old abstraction (no kit
     * record: he fights as recruits always did). → the issue result or null.
     */
    armRecruit(player, unit, settlement, opts = {}) {
        if (!unit || !Arms.kitSpec(unit.type)) return null;
        const hasMarket = !!(settlement && settlement.market);
        const q = Arms.kitQuote(player, unit.type, null, null, { buy: false });
        const packHas = !!q && Object.values(q.slots).some(x => x.from === 'pack');
        if (!hasMarket && !packHas) return null;
        return Arms.issueKit(player, unit, { settlement, world: opts.world || null, buy: opts.buy !== false, recruit: true });
    },

    /** What arming a recruit of `unitType` here would take (systems/arms.js kitQuote), or null. */
    recruitKitQuote(player, unitType, settlement, world = null) {
        const def = PlayerMilitary.getUnitDef(unitType);
        return def ? Arms.kitQuote(player, def.id, settlement, world) : null;
    },

    /**
     * Calculate total land army strength. War galleys (domain "sea") are
     * left out — see getNavalStrength / getTheatreStrength.
     */
    getArmyStrength(player) {
        if (!player.army || player.army.length === 0) return 0;

        let total = 0;
        for (const unit of player.army) {
            if (PlayerMilitary.isNavalUnit(unit)) continue;
            let strength = unit.strength;
            // Level bonus
            strength *= (1 + (unit.level - 1) * 0.2);
            // Wounded soldiers (saved by Surgery) fight at half strength
            if (unit.woundedDays > 0) strength *= 0.5;
            // The arms he was issued: a bare man less, Fine steel more (systems/arms.js; 1 without a kit record)
            strength *= Arms.unitFactor(unit);
            // ...and a bowman's quiver: short of a battle's arrows or bolts he is worth much less
            strength *= Arms.ammoFactor(unit);
            // Combat skill bonus
            strength *= (1 + player.skills.combat * 0.1);
            // Technology strength bonus
            if (typeof Technology !== 'undefined') {
                const techBonus = Technology.getUnitStrengthBonus(player, unit.type);
                if (techBonus > 0) strength *= (1 + techBonus);
            }
            total += strength;
        }
        // Arms honed by a blacksmith
        total *= SettlementServices.armyStrengthMultiplier(player);

        return Math.floor(total);
    },

    /**
     * Calculate daily upkeep cost
     */
    getUpkeepCost(player) {
        if (!player.army || player.army.length === 0) return 0;

        let total = 0;
        for (const unit of player.army) {
            total += unit.upkeep;
            // (a war galley's convict bench rows without wages: systems/penalLabour.js)
            if (unit.convictOars) total -= Math.round(PenalLabour.galleyUpkeepSaving(unit));
        }
        // A House Marshal lowers upkeep (multiplier is 1 when no Marshal serves).
        if (typeof House !== 'undefined' && player.house) {
            const mult = House.getRoleBonuses(player).armyUpkeepMult;
            if (mult != null) total = Math.round(total * mult);
        }
        // The Humility tenet: soldiers of a humble faith ask for little
        const faithMult = PlayerEffects.faithUpkeepMultiplier(player);
        if (faithMult !== 1) total = Math.round(total * faithMult);
        return total;
    },

    /**
     * Pay army upkeep
     */
    payUpkeep(player, world = null) {
        PlayerMilitary._ensureMercenaryState(player);
        if (world) PlayerMilitary._levyToday = Math.floor(world.day || 1);
        const woundedHealed = PlayerMilitary.tickWounded(player);
        const cost = PlayerMilitary.getUpkeepCost(player);
        const result = {
            woundedHealed,
            paid: true,
            cost: 0,
            unitsLost: 0,
            mercenaryWages: 0,
            mercenaryEvents: [],
        };

        if (player.gold < cost) {
            // Can't pay - lose some units
            // (the realm's household guard is the crown's to pay, not yours: player/realmEscort.js)
            const nonMercCount = (player.army || []).filter(unit => !unit.mercenary && unit.realmGuard == null).length;
            const unitsLost = Math.max(1, Math.ceil(nonMercCount * 0.1));
            for (let i = 0; i < unitsLost; i++) {
                let removed = false;
                for (let index = player.army.length - 1; index >= 0; index--) {
                    if (!player.army[index].mercenary && player.army[index].realmGuard == null) {
                        // (unpaid, they desert — and walk home to their town)
                        PlayerMilitary.releaseLevy(player, world, player.army[index], 'home');
                        player.army.splice(index, 1);
                        removed = true;
                        break;
                    }
                }
                if (!removed) {
                    const own = player.army.map(u => u.realmGuard == null).lastIndexOf(true);
                    if (own >= 0) { PlayerMilitary.releaseLevy(player, world, player.army[own], 'home'); player.army.splice(own, 1); }
                }
            }
            result.paid = false;
            result.unitsLost = unitsLost;
        } else {
            // (the men's pay is spent in the town nearest the camp; booked by the day's results)
            PlayerCoin.pay(world, player, cost, null);
            result.cost = cost;
        }

        // Companies lost by any other road: their men are among the dead (weekly)
        result.leviesLost = PlayerMilitary.sweepLevies(player, world);

        const mercenaryUpdate = PlayerMilitary._processMercenaryCompanies(player, world);
        result.mercenaryWages = mercenaryUpdate.wagesPaid;
        // The baggage hands out arrows and bolts from the packs to the shooters short of them (systems/arms.js)
        result.quivers = Arms.supplyQuivers(player);
        result.mercenaryEvents = mercenaryUpdate.events;

        return result;
    },
});
