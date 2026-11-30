// Relationships — family members (split from the original monolith).
import { Relationships } from './_ref.js';
import { DataLoader, Utils, Characters, House, Traits, Upbringing, Legacy, Townsfolk } from './_imports.js';
import { NPCLords } from '../../world/npcLords.js';
import { HeirAgency } from '../heirAgency.js';
import { Betrothals } from '../betrothals.js';
import { Raising } from '../raising.js';
import { HeirPaths } from '../heirPaths.js';
import { Childhood } from '../childhood.js';
import { KinCrimes } from '../kinCrimes.js';
import { Regency } from '../regency.js';
import { PracticeSkills } from '../practiceSkills.js';
import { DynastyTree } from '../dynastyTree.js';
import { Heirlooms } from '../heirlooms.js';
import { Names } from '../../core/names.js';
import { Inheritance } from '../inheritance.js';
import { Vanishings } from '../vanishings.js';
import { Literacy } from '../literacy.js';
// (the old ruler's last chapter: the heir raised to what they wished to be remembered for — systems/namedLegacy.js)
import { NamedLegacy } from '../namedLegacy.js';
// (what folk said of the late ruler stays theirs: systems/hearsay.js; run time only)
import { Hearsay } from '../hearsay.js';
import { HighCrowns } from '../highCrowns.js';
// (the war for the crown at the seat's passing: systems/crownSuccession.js; run time only)
import { CrownSuccession } from '../crownSuccession.js';
import { MaimMarks } from '../maimMarks.js';
// (the law of fratricide: the new ruler's brothers condemned or caged at the succession, systems/fratricide.js; run time only)
import { Fratricide } from '../fratricide.js';
// (the late ruler's own affairs end with them: their vows, guild seats, the thieves' oath, their offices' tallies)
import { Devotion } from '../devotion.js';
import { Guilds } from '../guilds.js';
import { Underworld } from '../underworld.js';
import { Titles } from '../titles.js';
import { FarHire } from '../farHire.js';
import { RivalHouses } from '../rivalHouses.js';

Object.assign(Relationships, {
    // ────────────────────────────────────────────────────────────────────
    //  Marriage effects & gifts (data/relationships.json)
    // ────────────────────────────────────────────────────────────────────
    /** marriageEffects with defaults for any missing field. */
    getMarriageEffects() {
        const data = Relationships._getData();
        return {
            staminaBonus: 1, happinessBonus: 10, reputationBonus: 5, renownGain: 3, allianceWithSpouseKingdom: true,
            ...((data && data.marriageEffects) || {}),
        };
    },

    /** The giftItems list (fallback: a single generic gift). */
    getGiftItems() {
        const data = Relationships._getData();
        if (data && Array.isArray(data.giftItems) && data.giftItems.length > 0) return data.giftItems;
        return [{ id: 'gift', name: 'Thoughtful Gift', icon: '🎁', cost: 25, affection: 8 }];
    },

    /** Personalities that especially prize a gift (×1.5 affection). */
    GIFT_TASTES: {
        sword: ['bold', 'stoic', 'ambitious'],
        poem: ['passionate', 'witty', 'shy'],
        book: ['witty', 'stoic', 'shy'],
        flowers: ['gentle', 'kind', 'shy'],
        jewelry: ['ambitious', 'passionate'],
        ring: ['passionate', 'ambitious', 'kind'],
    },

    /** Affection a gift is worth to this NPC. */
    giftValue(gift, npc) {
        const likes = Relationships.GIFT_TASTES[gift.id] || [];
        return (gift.affection || 0) * (npc && likes.includes(npc.personality) ? 1.5 : 1);
    },

    /**
     * The best gift the player can afford for this NPC: most affection,
     * cheaper on ties. Null when nothing is affordable.
     */
    chooseGift(player, npc) {
        let best = null;
        for (const gift of Relationships.getGiftItems()) {
            if ((gift.cost || 0) > (player.gold || 0)) continue;
            const v = Relationships.giftValue(gift, npc);
            if (!best || v > best.v || (v === best.v && (gift.cost || 0) < (best.gift.cost || 0))) best = { gift, v };
        }
        return best ? best.gift : null;
    },

    // ────────────────────────────────────────────────────────────────────
    //  Marriage
    // ────────────────────────────────────────────────────────────────────
    /**
     * Spend House Prestige to arrange a prestigious match: a real noble —
     * an unwed townsperson of noble birth in this town or the nearest towns
     * (settlement.folk, FarHire.towns), else a grown, unpromised child of a
     * rival House — already well-disposed toward you, joins the people you
     * can court. Marrying them later brings extra renown and standing.
     * Nobody is made up: with no one free, nothing is paid.
     */
    arrangeNobleMatch(player, tile, world) {
        if (player.spouse) return { success: false, reason: 'You are already married.' };
        if (!tile || !tile.settlement) return { success: false, reason: 'Matches are arranged in a settlement.' };
        const cand = Relationships.nobleMatchCandidate(player, tile, world);
        if (!cand) return { success: false, reason: 'No noble of marriageable age is free to wed, here or in the towns nearby.' };
        const paid = House.arrangePrestigiousMarriage(player, world, {
            chronicle: `${player.house ? player.house.name : 'The House'} arranges a noble match in ${tile.settlement.name}.`,
            tags: ['marriage'],
        });
        if (!paid.success) {
            return { success: false, reason: paid.reason === 'Not enough Prestige' ? `Need ${paid.cost} Prestige (have ${paid.have}).` : paid.reason };
        }
        let npc = null;
        if (cand.kind === 'folk') {
            const res = Relationships.fromTownsperson(player, world, cand.folk, cand.p, cand.settlement);
            if (!res || !res.success) return { success: false, reason: (res && res.reason) || 'The match came to nothing.' };
            npc = res.npc;
        } else {
            npc = Relationships.fromRivalChild(world, cand.rival, cand.child, tile.settlement);
        }
        npc.occupation = 'noble';
        npc.noble = true;
        npc.metDay = world ? world.day : 0;
        const rel = Relationships.getRelationship(player, npc.id);
        rel.affection = Math.max(rel.affection || 0, 60);
        rel.score = Math.max(rel.score || 0, 40);
        return { success: true, npc, from: cand.town || null };
    },

    /**
     * The best real noble for the player to be matched with: the nearest
     * unwed townsperson of noble birth of the other sex and of an age
     * (closest in years), else a rival House's grown unpromised child.
     * → { kind: 'folk', folk, p, settlement, town } | { kind: 'rival', rival, child, town } | null.
     */
    nobleMatchCandidate(player, tile, world) {
        if (!player || !tile || !tile.settlement || !world) return null;
        const want = player.gender === 'female' ? 'male' : 'female';
        const myAge = Number.isFinite(player.age) ? player.age : 25;
        const day = (world && world.day) || 0;
        const hs = Relationships._getHeirSettings();
        const minAge = Math.max(16, Number(hs.minAgeToPlay) || 16);
        const maxAge = Math.max(minAge + 10, myAge + 15);
        const fit = (folk, p) => {
            if (!p || p.role !== 'noble' || p.gender !== want || !Townsfolk.isHere(p) || p.farCall || p.wedHouse) return false;
            if (Relationships._folkSpouse(folk, p) || !Relationships.canKnow(folk, p, world).ok) return false;
            const age = Townsfolk.age(p, day);
            if (age < minAge || age > maxAge) return false;
            const known = Relationships.npcForPerson(folk, p);
            return !(known && (known.isMarried || known.isAlive === false));
        };
        const s = tile.settlement;
        if (!s.folk && typeof Townsfolk.seed === 'function') {
            try { Townsfolk.seed(s, world, { q: tile.q, r: tile.r }); } catch (e) { /* no roster to ask */ }
        }
        const towns = [];
        if (s.folk && Array.isArray(s.folk.people)) towns.push({ folk: s.folk, s });
        for (const t of FarHire.towns(world, tile.q, tile.r)) towns.push({ folk: t.at.folk, s: t.at.s });
        for (const t of towns) {
            const pool = t.folk.people.filter(p => fit(t.folk, p))
                .sort((a, b) => Math.abs(Townsfolk.age(a, day) - myAge) - Math.abs(Townsfolk.age(b, day) - myAge) || (a.id > b.id ? 1 : -1));
            if (pool.length) return { kind: 'folk', folk: t.folk, p: pool[0], settlement: t.s, town: t.s.name };
        }
        // A rival House's son or daughter, grown and promised to no one
        const rivals = (player.house && player.house.rivals) || {};
        const kids = [];
        for (const kid of Object.keys(rivals).sort()) {
            const rv = rivals[kid];
            if (!rv || !rv.head || rv.cadet) continue;
            for (const c of rv.head.children || []) {
                if (!c || c.isAlive === false || c.wed || c.betrothed || c.captiveOf || c.gender !== want) continue;
                if (!(Number(c.age) >= minAge && Number(c.age) <= maxAge)) continue;
                kids.push({ rv, c, kid });
            }
        }
        kids.sort((a, b) => Math.abs(a.c.age - myAge) - Math.abs(b.c.age - myAge) || String(a.c.firstName).localeCompare(String(b.c.firstName)));
        if (kids.length) return { kind: 'rival', rival: kids[0].rv, child: kids[0].c, town: kids[0].rv.name || null };
        return null;
    },

    /**
     * The relationship NPC for a rival House's child (made once, found again
     * after): their own name, age and sex; npc.rivalHouse links back to the
     * record (wed → the rival's child is marked wed to you, Relationships.marry).
     */
    fromRivalChild(world, rival, child, settlement = null) {
        const kid = rival.kingdomId != null ? rival.kingdomId : null;
        const found = Relationships._npcs.find(n => n && n.rivalHouse && String(n.rivalHouse.kingdomId) === String(kid) && n.rivalHouse.first === child.firstName && n.isAlive !== false);
        if (found) { found.age = Number(child.age) || found.age; return found; }
        const npc = Relationships.generateNPC(settlement || { name: rival.name || 'abroad', kingdom: kid }, world);
        npc.firstName = child.firstName;
        npc.dynasty = RivalHouses.surname(rival);
        npc.gender = child.gender;
        npc.age = Number(child.age) || npc.age;
        npc.noble = true;
        npc.occupation = 'noble';
        npc.rivalHouse = { kingdomId: kid, first: child.firstName, house: rival.name || null };
        return npc;
    },

    /**
     * The relationship NPC for a royal of a realm's blood (k.characterData's
     * ruler or children): found again if the player already knows them, else
     * made from the record itself — their name, dynasty, sex, age, culture —
     * with npc.royal { kingdomId, charId, dynasty } linking back to it.
     */
    fromRoyal(world, kingdom, royal, settlement = null) {
        if (!royal) return null;
        const kid = kingdom ? kingdom.id : null;
        const found = Relationships._npcs.find(n => n && n.royal && n.royal.charId != null && n.royal.charId === royal.id && String(n.royal.kingdomId) === String(kid));
        const npc = found || Relationships.generateNPC(settlement || { name: (kingdom && kingdom.name) || 'abroad', kingdom: kid }, world);
        npc.firstName = royal.firstName || npc.firstName;
        npc.dynasty = royal.dynasty || npc.dynasty;
        npc.gender = royal.gender === 'male' || royal.gender === 'female' ? royal.gender : npc.gender;
        if (Number.isFinite(royal.age)) npc.age = royal.age;
        npc.culture = royal.culture || (kingdom && kingdom.culture) || npc.culture;
        npc.occupation = 'noble';
        npc.noble = true;
        npc.royal = { kingdomId: kid, charId: royal.id != null ? royal.id : null, dynasty: royal.dynasty || null };
        if (royal.isAlive === false) npc.isAlive = false;
        return npc;
    },

    marry(player, npcId, world) {
        const npc = Relationships.getNPC(npcId);
        if (!npc) return { success: false, reason: 'NPC not found' };
        if (player.spouse) return { success: false, reason: 'Already married!' };

        const rel = Relationships.getRelationship(player, npcId);

        player.spouse = npcId;
        player.marriageDay = world ? world.day : 0;
        npc.isMarried = true;
        npc.isRomantic = true;
        // A rival House's child weds out of their House (no longer a match for anyone else: systems/betrothals.js)
        if (npc.rivalHouse && player.house && player.house.rivals) {
            const rv = player.house.rivals[npc.rivalHouse.kingdomId];
            const rc = rv && rv.head && (rv.head.children || []).find(c => c && c.firstName === npc.rivalHouse.first && c.isAlive !== false);
            if (rc) { rc.wed = player.firstName || player.name || 'you'; rc.wedPlayer = true; delete rc.betrothed; }
        }
        // A royal weds out of their court: the crown counts them married (Throne.royalMatchCandidates, CrownMatches)
        if (npc.royal && npc.royal.charId != null && world && typeof world.getKingdom === 'function') {
            const k = world.getKingdom(npc.royal.kingdomId);
            const d = k && k.characterData;
            const rc = d && ((d.children || []).find(c => c && c.id === npc.royal.charId) || (d.ruler && d.ruler.id === npc.royal.charId ? d.ruler : null));
            if (rc) { rc.spouseId = 'player'; delete rc.betrothedTo; }
        }
        // A townsperson leaves home to wed (./folk.js)
        if (npc.folkUid && world) Relationships._syncOne(player, world, npc);
        rel.affection = Math.max(rel.affection, 80);
        rel.romantic = true;

        // Marriage bonuses (data/relationships.json marriageEffects)
        const fx = Relationships.getMarriageEffects();
        player.maxStamina = (player.maxStamina || 10) + fx.staminaBonus;
        player.renown = (player.renown || 0) + fx.renownGain;
        // A newlywed's spirits lift
        if (fx.happinessBonus && typeof player.modifyNeed === 'function') {
            player.modifyNeed('social', fx.happinessBonus);
        }

        // Reputation with spouse's kingdom
        if (npc.kingdomId && player.reputation) {
            player.reputation[npc.kingdomId] = (player.reputation[npc.kingdomId] || 0) + fx.reputationBonus;
        }
        // The spouse's realm now counts you as kin: its lord's opinion of you
        // rises while the marriage lasts (NPCLords.getLordOpinion)
        player.marriageAllianceKingdom = fx.allianceWithSpouseKingdom && npc.kingdomId ? npc.kingdomId : null;

        // A noble match (arranged with Prestige) raises the House's standing
        if (npc.noble) {
            player.renown = (player.renown || 0) + 10;
            if (npc.kingdomId && player.reputation) {
                player.reputation[npc.kingdomId] = (player.reputation[npc.kingdomId] || 0) + 15;
            }
            if (npc.kingdomId && world) NPCLords.rememberRealm(world, npc.kingdomId, 'marriage_kin', { note: `${npc.firstName} ${npc.dynasty || ''}`.trim() });
            House.recordPlayerDeed(player, world, 'nobleMarriage', {
                reason: `married ${npc.firstName} ${npc.dynasty}`,
                chronicle: `${npc.firstName} of House ${npc.dynasty} marries into the family.`,
                tags: ['marriage'],
            });
        } else if (player.house) {
            // A love match: no Prestige, but the Annals (systems/annals.js) tell it
            House._chronicle(player.house, world, `${player.name} weds ${`${npc.firstName} ${npc.dynasty || ''}`.trim()}.`, ['marriage', 'love']);
        }

        return { success: true, npc, spouse: npc };
    },

    divorce(player, world) {
        if (!player.spouse) return { success: false, reason: 'Not married' };

        const npc = Relationships.getNPC(player.spouse);
        const rel = player.relationships[player.spouse];

        if (npc) {
            npc.isMarried = false;
            npc.isRomantic = false;
        }
        if (rel) {
            rel.affection = Math.max(0, rel.affection - 40);
            rel.score = Math.max(-100, rel.score - 30);
            rel.romantic = false;
        }

        player.spouse = null;
        player.marriageDay = null;
        player.karma = (player.karma || 0) - 5;
        player.renown = Math.max(0, (player.renown || 0) - 2);
        if (player.house && npc) House._chronicle(player.house, world, `${player.name} and ${npc.firstName} part; the marriage is ended.`, ['divorce']);

        return { success: true, exSpouse: npc };
    },

    /**
     * The player's spouse is dead (of age, in town, on the road at their
     * side): the marriage ends, the player is free to wed again, and the
     * Annals tell it (tag 'widowed': systems/annals.js, mail). Idempotent —
     * a second caller for the same death finds the player already widowed.
     * → a notice ({ icon, title, text, type }) for the caller to show, or null.
     */
    widow(player, world, npc, cause = null) {
        if (!player || !npc || player.spouse !== npc.id) return null;
        player.spouse = null;
        player.marriageDay = null;
        // (the spouse's realm no longer counts you as kin: NPCLords.getLordOpinion)
        player.marriageAllianceKingdom = null;
        npc.isMarried = false;
        const word = npc.gender === 'male' ? 'husband' : 'wife';
        if (player.house) House._chronicle(player.house, world, `${npc.firstName}, ${word} of ${player.name}, dies${cause ? ` ${/^(in|on|at|of|fighting|against)/.test(cause) ? cause : `of ${cause}`}` : ''}.`, ['widowed']);
        return { icon: '🕯️', title: `Widowed`, text: `${npc.firstName}, your ${word}, is dead. You are free to marry again, in time.`, type: 'error' };
    },

    // ────────────────────────────────────────────────────────────────────
    //  Children & Dynasty
    // ────────────────────────────────────────────────────────────────────
    /**
     * Check if a child could be born this year (called from endDay processing)
     */
    checkChildbirth(player, world) {
        if (!player.spouse) return null;
        const settings = Relationships._getHeirSettings();

        if ((player.children || []).filter(c => !c.isSibling).length >= settings.maxChildren) return null;

        const spouse = Relationships.getNPC(player.spouse);
        if (!spouse) return null;

        // Age checks
        const motherAge = player.gender === 'female' ? player.age : spouse.age;
        const fatherAge = player.gender === 'male' ? player.age : spouse.age;

        if (motherAge < settings.motherMinAge || motherAge > settings.motherMaxAge) return null;
        if (fatherAge < settings.fatherMinAge || fatherAge > (settings.fatherMaxAge ?? Infinity)) return null;
        // (a gelded ruler fathers no children; nor does a gelded husband — systems/maimMarks.js)
        if (MaimMarks.gelded(player) || MaimMarks.gelded(spouse)) return null;

        // Only check once per year (roughly every daysPerYear days)
        if (world.day % settings.daysPerYear !== 0) return null;

        // Chance of child
        const rel = Relationships.getRelationship(player, player.spouse);
        const affectionBonus = (rel.affection || 50) / 200; // 0 to 0.5
        const chance = settings.childbirthChancePerYear + affectionBonus;

        if (Utils.random() > chance) return null;

        // Generate child!
        return Relationships.generateChild(player, spouse, world);
    },

    /**
     * A new child's first name: never a living brother's or sister's, nor a
     * parent's, nor that of anyone of the House's blood still living; now and
     * then (heirSettings.namesakeChance) the name of a forebear of the blood
     * who has died — the old name back in the House. ONE draw on the shared
     * RNG, as a plain pick always cost. Returns { firstName, namedFor:
     * { id, name }|null }.
     */
    _childName(player, spouse, pool, gender) {
        const first = n => String(n || '').split(' ')[0];
        const living = new Set();
        living.add(player.firstName || first(player.name));
        if (spouse) living.add(spouse.firstName || first(spouse.name));
        for (const c of player.children || []) if (c && c.isAlive !== false && c.firstName) living.add(c.firstName);
        const L = player.house && player.house.lineage;
        const forebears = [];
        for (const p of Object.values((L && L.people) || {})) {
            if (!p || !p.first) continue;
            if (p.alive !== false && p.died == null) { if (p.kind !== 'spouse') living.add(p.first); continue; }
            if (p.kind !== 'spouse' && (!p.gender || p.gender === gender)) forebears.push(p);
        }
        const r = Utils.random();
        const free = forebears.filter((p, i, a) => !living.has(p.first) && a.findIndex(o => o.first === p.first) === i);
        const hs = (DataLoader.relationships && DataLoader.relationships.heirSettings) || {};
        const chance = Number.isFinite(hs.namesakeChance) ? hs.namesakeChance : 0.25;
        if (free.length && r < chance) {
            const p = free[Math.min(free.length - 1, Math.floor((r / chance) * free.length))];
            return { firstName: p.first, namedFor: { id: p.id, name: p.name || p.first } };
        }
        const rest = free.length ? (r - chance) / (1 - chance) : r;
        const name = Names.pickFree(pool, rest, n => living.has(n)) || (gender === 'female' ? 'Helena' : 'Edmund');
        return { firstName: name, namedFor: null };
    },

    /** opts.quiet: no "is born" line in the House Chronicle (children counted in after the fact). */
    generateChild(player, spouse, world, opts = {}) {
        const culture = spouse.culture || 'Imperial';
        const gender = Utils.random() < 0.5 ? 'male' : 'female';

        const namePool = (typeof Characters !== 'undefined' && Characters.FIRST_NAMES[culture])
            ? Characters.FIRST_NAMES[culture]
            : { male: ['Edmund'], female: ['Helena'] };

        const { firstName, namedFor } = Relationships._childName(player, spouse, namePool[gender] || [], gender);

        // Roll traits for child
        const childTraits = Relationships._getChildTraits();
        const traits = [];
        for (const [id, trait] of Object.entries(childTraits)) {
            if (Utils.random() < trait.chance) {
                traits.push({ ...trait });
            }
        }

        const child = {
            id: `child_${Relationships._nextId++}`,
            firstName,
            dynasty: player.dynasty?.name || player.name,
            gender,
            age: 0,
            culture,
            birthDay: world ? world.day : 0,
            isAlive: true,
            traits,
            // (the other parent: whose son he is, when mothers scheme under the law of fratricide — systems/fratricide.js)
            otherParentId: spouse && spouse.id != null ? spouse.id : null,

            // Inherited base stats (blend of parents + random)
            strength: Math.floor(((player.strength || 5) + Utils.randInt(3, 7)) / 2),
            charisma: Math.floor(((player.charisma || 5) + Utils.randInt(3, 7)) / 2),
            intelligence: Math.floor(((player.intelligence || 5) + Utils.randInt(3, 7)) / 2),
            faith: Math.floor(((player.faith || 5) + Utils.randInt(3, 7)) / 2),
            luck: Math.floor(((player.luck || 5) + Utils.randInt(3, 7)) / 2),

            // Skills start at 0, grow as they age
            skills: {
                commerce: 0, combat: 0, leadership: 0,
                diplomacy: 0, stealth: 0, cartography: 0,
            },

            // Will be set when taking over as heir
            health: 100,
            maxHealth: 100,
        };

        // Apply trait effects
        for (const trait of traits) {
            if (trait.effects) {
                if (trait.effects.allStats) {
                    child.strength += trait.effects.allStats;
                    child.charisma += trait.effects.allStats;
                    child.intelligence += trait.effects.allStats;
                    child.faith += trait.effects.allStats;
                    child.luck += trait.effects.allStats;
                }
                if (trait.effects.strength) child.strength += trait.effects.strength;
                if (trait.effects.intelligence) child.intelligence += trait.effects.intelligence;
                if (trait.effects.charisma) child.charisma += trait.effects.charisma;
                if (trait.effects.luck) child.luck += trait.effects.luck;
                if (trait.effects.faith) child.faith += trait.effects.faith;
                if (trait.effects.maxHealth) child.maxHealth += trait.effects.maxHealth;
                if (trait.effects.combat) child.skills.combat += trait.effects.combat;
                if (trait.effects.stealth) child.skills.stealth += trait.effects.stealth;
                if (trait.effects.diplomacy) child.skills.diplomacy += trait.effects.diplomacy;
            }
        }

        if (namedFor) child.namedFor = namedFor;

        // Upbringing record (systems/upbringing.js) — focus, tutor, seeds of character
        Upbringing.ensure(child);

        if (!player.children) player.children = [];
        player.children.push(child);
        if (player.house && !opts.quiet) {
            const after = namedFor ? ` — named for ${namedFor.name}, of the House's blood` : '';
            House._chronicle(player.house, world, `${child.firstName} is born to ${player.name}${after}.`, ['heirs', 'birth']);
        }

        // Auto-designate first child as heir if no heir set
        if (!player.heir) {
            player.heir = child.id;
        }

        return child;
    },

    /**
     * Age children (called yearly)
     */
    ageChildren(player, world) {
        if (!player.children) return;
        // Growth in skills and stats comes from the child's upbringing
        // (systems/upbringing.js: focus, tutor and childhood events).
        for (const child of player.children) {
            if (!child.isAlive) continue;
            child.age++;
        }
    },

    // ────────────────────────────────────────────────────────────────────
    //  Player Aging & Death
    // ────────────────────────────────────────────────────────────────────
    /**
     * Process player aging (called every daysPerYear days)
     * Returns { aged, died, deathEvent } or null
     */
    processAging(player, world) {
        const settings = Relationships._getHeirSettings();
        if (world.day % settings.daysPerYear !== 0) return null;

        player.age++;
        // Age shapes practised skills: a milestone year is told (systems/practiceSkills.js)
        PracticeSkills.birthday(player);

        // Age all known NPCs (the spouse among them — once, not twice)
        const deaths = [];
        for (const npc of Relationships._npcs) {
            if (!npc.isAlive) continue;
            // An abdicated ruler of this House ages and dies by their own lifespan
            // (systems/abdication.js); one left behind by a new life ages as anyone
            if (npc.elder && player.abdication && Array.isArray(player.abdication.elders)
                && player.abdication.elders.some(e => e && e.alive && e.npcId === npc.id)) continue;
            if (npc.folkUid) {
                // A townsperson (./folk.js): their town's seasons age them and,
                // while they are at home, decide their death
                const f = Relationships.folkPerson(world, npc.folkUid);
                if (f) npc.age = Townsfolk.age(f.p, world.day);
                if (!(f && f.p.away && f.p.away.withPlayer)) continue;
            } else {
                npc.age++;
            }
            // NPC death (old age)
            if (npc.age > Utils.randInt(55, 85) && Utils.random() < 0.15) {
                npc.isAlive = false;
                npc.deathDay = world.day;
                npc.deathCause = 'old age';
                // Died on the road with the player: their family waits for word (systems/vanishings.js)
                if (Array.isArray(player.travelParty) && player.travelParty.includes(npc.id)) {
                    Vanishings.onPartyLoss(world, player, npc, { how: 'old_age', witnesses: Relationships.getTravelPartyMembers(player).filter(o => o.id !== npc.id) });
                }
                const rel = player.relationships && player.relationships[npc.id];
                if (player.spouse === npc.id || (rel && rel.score >= 20)) deaths.push(npc);
                if (player.spouse === npc.id) Relationships.widow(player, world, npc, 'old age');
            }
        }

        // The long dead and the long unseen, with no tie to the player, let go (./npcs.js)
        Relationships.pruneKnown(player, world);

        // Age children
        Relationships.ageChildren(player, world);

        // Player death check
        if (player.age > player.maxLifespan) {
            const yearsOver = player.age - player.maxLifespan;
            const deathChance = yearsOver * settings.deathChancePerYearOverMax;
            if (Utils.random() < deathChance) {
                return { aged: true, died: true, age: player.age, deaths };
            }
        }

        // Health deterioration in old age
        if (player.age > 50) {
            const healthLoss = Math.floor((player.age - 50) * 0.5);
            player.maxHealth = Math.max(50, 100 - healthLoss);
            if (player.health > player.maxHealth) {
                player.health = player.maxHealth;
            }
        }

        return { aged: true, died: false, age: player.age, deaths };
    },

    // ────────────────────────────────────────────────────────────────────
    //  Heir System
    // ────────────────────────────────────────────────────────────────────
    /**
     * Get eligible heirs from children
     */
    getEligibleHeirs(player) {
        if (!player.children) return [];
        const settings = Relationships._getHeirSettings();
        // The ruler's own children first (eldest first), then siblings kept from the last succession
        // (a child declared unfit to rule — systems/kinCrimes.js — is never offered the seat)
        return player.children.filter(c => c.isAlive && c.age >= settings.minAgeToPlay && !(c.kin && c.kin.unfit) && !MaimMarks.barsRule(c))
            .sort((a, b) => (a.isSibling ? 1 : 0) - (b.isSibling ? 1 : 0) || (b.age || 0) - (a.age || 0));
    },

    /**
     * Set the designated heir
     */
    designateHeir(player, childId) {
        const child = (player.children || []).find(c => c.id === childId);
        if (!child) return { success: false, reason: 'Child not found' };
        if (!child.isAlive) return { success: false, reason: 'That child has passed away' };
        if (child.kin && child.kin.unfit) return { success: false, reason: `${child.firstName} has been declared unfit to rule` };
        if (MaimMarks.barsRule(child)) return { success: false, reason: `${child.firstName} is ${MaimMarks.barsRule(child)}: no one so marked may hold the seat` };

        player.heir = childId;
        return { success: true, heir: child };
    },

    /**
     * Take over as an heir — creates a new player from the child's stats
     * Returns the transformed player data
     */
    /**
     * A real townsperson to be the spouse of a match the world kept no record
     * of: one of rank of the match's realm (a noble first), unwed, of the other
     * sex, nearest the child's age. → { folk, p, settlement } or null
     */
    _matchFolk(world, k, child) {
        if (!k || !child) return null;
        const gender = child.gender === 'female' ? 'male' : 'female';
        const cand = Characters.gentryCandidates(world, k, {
            purpose: 'match', gender, unwed: true, minAge: 16, maxAge: 80, near: Number(child.age) || 20, sources: ['folk'],
        }).find(c => !c.p.wedHouse && !c.p.promised);
        return cand ? { folk: cand.folk, p: cand.p, settlement: cand.s } : null;
    },

    /**
     * The heir's match (alliance or royal, made while they were a child of the
     * House) becomes the new ruler's spouse: a real NPC, with the spouse's
     * realm counting the House as kin, as a marriage made in person does.
     */
    _seatHeirSpouse(player, child, world) {
        const sp = child && child.upbringing && child.upbringing.spouse;
        if (!sp || !world) return null;
        const settings = Relationships._getHeirSettings();
        // A match made in town (Heirs.marryTownsperson): the townsperson themself
        if (sp.kind === 'local' && sp.folkUid) {
            const f = Relationships.folkPerson(world, sp.folkUid);
            const res = f ? Relationships.fromTownsperson(null, world, f.folk, f.p, f.settlement) : null;
            if (!res || !res.success) return null;
            const npc = res.npc;
            npc.isMarried = true;
            npc.marriedTo = null;
            player.spouse = npc.id;
            player.marriageDay = sp.day != null ? sp.day : ((world && world.day) || 0);
            player.marriageAllianceKingdom = null;
            const rel = Relationships.getRelationship(player, npc.id);
            rel.affection = Math.max(rel.affection || 0, 70);
            rel.score = Math.max(rel.score || 0, 40);
            rel.romantic = true;
            return npc;
        }
        // A friend of the heir's youth (systems/heirPaths.js wedContact): the very person
        if (sp.kind === 'contact' && sp.npcId) {
            const npc = Relationships.getNPC(sp.npcId);
            if (!npc || npc.isAlive === false) return null;
            npc.isMarried = true;
            npc.marriedTo = null;
            player.spouse = npc.id;
            player.marriageDay = sp.day != null ? sp.day : ((world && world.day) || 0);
            player.marriageAllianceKingdom = null;
            const rel = Relationships.getRelationship(player, npc.id);
            rel.affection = Math.max(rel.affection || 0, 70);
            rel.score = Math.max(rel.score || 0, 45);
            rel.romantic = true;
            return npc;
        }
        const k = sp.kingdomId && typeof world.getKingdom === 'function' ? world.getKingdom(sp.kingdomId) : null;
        const home = k && k.capital ? world.getTile(k.capital.q, k.capital.r) : null;
        const settlement = (home && home.settlement) || { name: sp.kingdomName || 'abroad', kingdom: sp.kingdomId || null };
        // A promised townsperson (systems/betrothals.js: a lord's child, a noble of a
        // realm) — else, for a match the world keeps no record of (an older save's
        // "nobility"), a real noble of that realm's towns: the very person is the spouse
        if (sp.kind !== 'royal' && !sp.rivalChild) {
            const f = sp.folkUid ? Relationships.folkPerson(world, sp.folkUid) : Relationships._matchFolk(world, k, child);
            if (f && f.p.died == null) {
                const houseName = (player.house && player.house.name) || 'the House';
                // (an away one's purse is in no count — systems/coinCensus.js: their heir's or their town's now)
                if (!f.p.away) Townsfolk.leavePurse(f.folk, f.p, world, world.day || 1);
                if (!f.p.away) f.p.away = { d: (world.day || 1), to: `wed into ${houseName}`, withPlayer: 'house' };
                f.p.wedHouse = true;
                delete f.p.promised;
                sp.folkUid = `${f.folk.q},${f.folk.r}#${f.p.id}`;
                const res = Relationships.fromTownsperson(null, world, f.folk, f.p, f.settlement);
                if (res && res.success) {
                    const npc = res.npc;
                    npc.isMarried = true;
                    npc.marriedTo = null;
                    npc.noble = true;
                    npc.royal = false;
                    player.spouse = npc.id;
                    player.marriageDay = sp.day != null ? sp.day : ((world && world.day) || 0);
                    const fx = Relationships.getMarriageEffects();
                    player.marriageAllianceKingdom = fx.allianceWithSpouseKingdom && sp.kingdomId ? sp.kingdomId : null;
                    const rel = Relationships.getRelationship(player, npc.id);
                    rel.affection = Math.max(rel.affection || 0, 60);
                    rel.romantic = true;
                    return npc;
                }
            }
        }
        // The very person of the match where the world keeps them: a royal of that
        // crown's blood (k.characterData), a rival House's child; else (a realm's
        // nobility, no one's record) one made to the match's own particulars
        const d = k && k.characterData;
        const royalRec = sp.kind === 'royal' && d && sp.royalId != null
            ? ((d.children || []).find(c => c && c.id === sp.royalId) || (d.ruler && d.ruler.id === sp.royalId ? d.ruler : null)) : null;
        const rv = sp.rivalChild && player.house && player.house.rivals ? player.house.rivals[sp.kingdomId] : null;
        const rivalRec = rv && rv.head ? (rv.head.children || []).find(c => c && c.firstName === sp.rivalChild && c.isAlive !== false) : null;
        const real = royalRec ? Relationships.fromRoyal(world, k, royalRec, settlement)
            : rivalRec ? Relationships.fromRivalChild(world, rv, rivalRec, settlement) : null;
        if (real && real.isAlive === false) return null;
        if (royalRec) royalRec.spouseId = 'player';
        if (rivalRec) { rivalRec.wed = child.firstName; rivalRec.wedPlayer = true; }
        const npc = real || Relationships.generateNPC(settlement, world);
        if (!real) {
            // (the rare match whose person the world no longer keeps anywhere: logged)
            Characters.invented.push({ day: (world && world.day) || 0, kingdomId: sp.kingdomId || null, why: `heir's spouse (${sp.kind || 'match'})` });
            const [first, ...rest] = String(sp.name || npc.firstName).split(' ');
            npc.firstName = (sp.their && sp.their.first) || first;
            if (rest.length && sp.kind === 'royal') npc.dynasty = rest.join(' ');
            npc.gender = child.gender === 'female' ? 'male' : 'female';
            npc.age = sp.their && Number.isFinite(sp.their.age)
                ? Math.max(16, sp.their.age + Math.floor(Math.max(0, ((world && world.day) || 0) - (sp.day || 0)) / (settings.daysPerYear || 120)))
                : Math.max(16, (child.age || 18) + Utils.randInt(-3, 3));
        }
        npc.isMarried = true;
        npc.noble = true;
        // A royal spouse keeps the link every reader expects (Throne claims by marriage,
        // RealmIntel kin at court): { kingdomId, charId, dynasty }, as Throne's own royal match makes
        npc.royal = sp.kind === 'royal' ? { kingdomId: sp.kingdomId || null, charId: sp.royalId != null ? sp.royalId : null, dynasty: npc.dynasty || null } : false;
        if (sp.royalId) npc.royalId = sp.royalId;
        player.spouse = npc.id;
        player.marriageDay = sp.day != null ? sp.day : ((world && world.day) || 0);
        const fx = Relationships.getMarriageEffects();
        player.marriageAllianceKingdom = fx.allianceWithSpouseKingdom && sp.kingdomId ? sp.kingdomId : null;
        const rel = Relationships.getRelationship(player, npc.id);
        rel.affection = Math.max(rel.affection || 0, 60);
        rel.romantic = true;
        return npc;
    },

    /**
     * The children a married heir already has when they take up the mantle:
     * one chance a year (heirSettings.heirOwnChildChance) for each year of
     * the marriage in which both were of an age to have them, up to
     * maxChildren. They join as the new ruler's own children, of the age
     * they would be now. Without them a line could only go on through the
     * ruler's late children, and an heir who inherits at fifty has none.
     */
    _heirsOwnChildren(player, child, spouse, world) {
        const sp = child && child.upbringing && child.upbringing.spouse;
        if (!sp || !world) return [];
        // A spouse since dead or gone (a townsperson who died before the heir
        // inherited) still had the children: born of the marriage, not of today
        const parent = spouse || { culture: player.culture || child.culture, age: player.age };
        // A match the House promised keeps its own children: of your House or of theirs (systems/betrothals.js)
        if (Array.isArray(sp.issue)) return Betrothals.heirIssue(player, child, sp, world, () => Relationships.generateChild(player, parent, world, { quiet: true }));
        const settings = Relationships._getHeirSettings();
        const Y = settings.daysPerYear || 120;
        const chance = typeof settings.heirOwnChildChance === 'number' ? settings.heirOwnChildChance : 0.35;
        const yearsWed = Math.floor(Math.max(0, (world.day || 0) - (sp.day || 0)) / Y);
        const born = [];
        for (let ago = yearsWed; ago >= 1; ago--) {
            if ((player.children || []).filter(c => !c.isSibling).length >= settings.maxChildren) break;
            const heirAge = player.age - ago;
            const spouseAge = (parent.age || player.age) - ago;
            const mother = player.gender === 'female' ? heirAge : spouseAge;
            const father = player.gender === 'male' ? heirAge : spouseAge;
            if (mother < settings.motherMinAge || mother > settings.motherMaxAge) continue;
            if (father < settings.fatherMinAge || father > (settings.fatherMaxAge ?? Infinity)) continue;
            if (Utils.random() > chance) continue;
            const kid = Relationships.generateChild(player, parent, world, { quiet: true });
            kid.age = ago;
            kid.birthDay = (world.day || 0) - ago * Y;
            if (kid.age >= settings.minAgeToPlay && kid.upbringing) kid.upbringing.comeOfAge = true;
            born.push(kid);
        }
        if (born.length && player.house) {
            House._chronicle(player.house, world, `${player.firstName} comes to the seat with ${born.length === 1 ? 'a child' : `${born.length} children`} of their own: ${born.map(k => k.firstName).join(', ')}.`, ['heirs', 'birth']);
        }
        return born;
    },

    succeedAsHeir(player, childId, world, opts = {}) {
        const settings = Relationships._getHeirSettings();
        const child = (player.children || []).find(c => c.id === childId);

        if (!child || !child.isAlive) {
            return { success: false, reason: 'Invalid heir' };
        }
        // An under-age heir reigns under a regent (systems/regency.js) — the
        // player plays the child's court until majority; the House pays the
        // regency's stiff cost in House.processSuccession below. The regent is
        // chosen from the late ruler's household before it is cleared.
        const minorReign = !!opts.regency && child.age < settings.minAgeToPlay;
        const regent = minorReign ? Regency.pick(player, world, childId, opts.regent || null) : null;
        if (!minorReign && child.age < settings.minAgeToPlay) {
            return { success: false, reason: `Heir must be at least ${settings.minAgeToPlay} years old` };
        }

        // Where the heir is: away on their years abroad (systems/heirPaths.js), read
        // before the path is closed below — they take up the mantle there
        const path = child.upbringing && child.upbringing.path;
        const away = path && path.active && Number.isFinite(path.q) && Number.isFinite(path.r) ? { q: path.q, r: path.r, name: path.where || path.name || null } : null;
        // A ruler's crown: who might contest it, read before the household changes hands (systems/crownSuccession.js)
        const crownCtx = CrownSuccession.capture(player, world, child, { ...opts, regency: minorReign });

        // Store old player info for history
        const oldName = player.name;
        const oldAge = player.age;
        const oldGender = player.gender;
        // The family tree takes its last look at the late ruler's household (systems/dynastyTree.js)
        const npcLookup = id => Relationships.getNPC(id);
        if (player.house) DynastyTree.sync(player, world, { npc: npcLookup });
        // File the late ruler's reign in the House Chronicle (systems/legacy.js)
        const reign = player.house ? Legacy.closeReign(player, world, { cause: opts.cause || null }) : null;

        // Transfer heir stats to player
        player.firstName = child.firstName;
        player.lastName = child.dynasty || '';
        player.name = `${child.firstName} ${child.dynasty}`;
        player.gender = child.gender;
        player.age = child.age;
        player.title = `Heir of ${oldName}`;

        // Stats — child's developed stats
        player.strength = child.strength || 5;
        player.charisma = child.charisma || 5;
        player.intelligence = child.intelligence || 5;
        player.faith = child.faith || 5;
        player.luck = child.luck || 5;

        // Skills — child learned some, plus base
        player.skills = {
            commerce: Math.max(1, child.skills?.commerce || 0),
            combat: Math.max(1, child.skills?.combat || 0),
            leadership: Math.max(1, child.skills?.leadership || 0),
            diplomacy: Math.max(1, child.skills?.diplomacy || 0),
            stealth: Math.max(1, child.skills?.stealth || 0),
            cartography: child.skills?.cartography || 0,
        };
        // Their letters, learned at home and from their tutors (systems/literacy.js)
        Literacy.takeHeir(player, child);
        // The late ruler's wounds and sickness die with them (stats above are
        // the heir's own, so nothing is given back) — systems/ailments.js
        if (player.ailments && Array.isArray(player.ailments.list)) {
            player.ailments.list = [];
            player.ailments.party = {};
            player.ailments.deathCause = null;
        }
        if (player.delves && Array.isArray(player.delves.injuries)) player.delves.injuries = [];
        // The body the heir brings to the seat: their own losses, if any (the late ruler's die with them) — systems/maimMarks.js
        player.maimed = child.maimed ? JSON.parse(JSON.stringify(child.maimed)) : null;

        // Health — full for young heir
        player.health = child.maxHealth || 100;
        player.maxHealth = child.maxHealth || 100;
        player.stamina = 10;
        player.maxStamina = 10;
        // (the heir was fed: the late ruler's hunger and its count of starving days die with them)
        player.starvationDays = 0;
        if (player.needs && typeof player.needs === 'object') player.needs.hunger = Math.max(Number(player.needs.hunger) || 0, 80);

        // Inheritance — partial gold, renown, reputation. What the heir does
        // not keep of the coin pays the late ruler's debts, the other
        // children's portions and the heriot to the liege crown (systems/inheritance.js):
        // every coin goes into a real purse. Dead children's portions come home first.
        Inheritance.reclaimPortions(player);
        const inheritance = Inheritance.settle(player, world, {
            // (an abdication passes the purse whole: opts.keepShare 1 — systems/abdication.js)
            keepShare: opts.keepShare != null ? opts.keepShare : settings.inheritanceGoldPercent, heirId: childId, npc: id => Relationships.getNPC(id),
        });
        // ...and the heir's own portion, if one was set aside for them, joins the purse
        if (child.purse > 0) {
            Inheritance.setCoin(player, Inheritance.coin(player) + child.purse);
            child.purse = 0;
        }
        if (player.house && inheritance.line) House._chronicle(player.house, world, inheritance.line, ['heirs', 'inheritance']);
        player.renown = Math.floor((player.renown || 0) * (opts.renownShare != null ? opts.renownShare : settings.inheritanceRenownPercent));

        // Reputation partially inherited
        for (const kId of Object.keys(player.reputation || {})) {
            player.reputation[kId] = Math.floor(player.reputation[kId] * (opts.reputationShare != null ? opts.reputationShare : settings.inheritanceReputationPercent));
        }

        // Reset karma
        player.karma = 0;

        // New lifespan
        player.maxLifespan = Utils.randInt(settings.playerMaxLifespan.min, settings.playerMaxLifespan.max);

        // (the late ruler's widow: the mother of the brothers the law of fratricide condemns, systems/fratricide.js)
        const widowId = player.spouse || null;
        // Keep dynasty, clear personal relationships
        player.spouse = null;
        player.marriageDay = null;
        player.marriageAllianceKingdom = null;
        player.heir = null;
        // The late ruler's errands end with them (a survey in hand, cartography/charting.js)
        player.autoChart = null;
        // ...and the rest of what was theirs alone: the cell, the oath to an army, a sellsword's
        // contract, vows, the trades' and the thieves' ranks, the tallies of their own learning
        const lateAffairs = Relationships._endLateRulersAffairs(player, world, child, { oldName, reputationShare: opts.reputationShare != null ? opts.reputationShare : settings.inheritanceReputationPercent });
        // The heir's own promise: wed now if both are of an age, else broken off cleanly (systems/betrothals.js)
        const betrothal = Betrothals.onHeirSeated(player, world, child, { regency: minorReign });

        // Remove this child from children, keep others as siblings (marked: they
        // are not the new ruler's own children, and don't count against having them)
        player.children = player.children.filter(c => c.id !== childId);
        for (const c of player.children) c.isSibling = true;

        // Keep properties, army, religion — and the packs: the late ruler's
        // goods pass to the heir (nothing is made or lost; at the dawn they
        // are the purse in kind, world/barter.js)
        if (!player.inventory || typeof player.inventory !== 'object') player.inventory = {};
        player.allegiance = null;
        player.kingdomTitle = null;

        // An heir taking up the mantle is a notable deed for the House
        // (House prestige superseded the legacy player.dynasty.prestige counter)
        if (typeof House !== 'undefined' && player.house) {
            House.award(player.house, 5, 'an heir takes up the mantle', world ? world.day : 0);
        }

        // Clear old relationships (new character doesn't know the same people personally)
        player.relationships = {};

        // An heir already wed (systems/heirs.js matches) brings their spouse to the throne
        const heirSpouse = Relationships._seatHeirSpouse(player, child, world);
        // ...and the children born to them in the years they were wed
        const ownChildren = Relationships._heirsOwnChildren(player, child, heirSpouse, world);

        // House-level succession stakes: advance the generation, possibly a
        // disputed succession (securable with Prestige, else holdings fragment).
        let houseResult = null;
        if (typeof House !== 'undefined' && player.house) {
            houseResult = House.processSuccession(player, world, {
                headId: player.id,
                secure: !!opts.secure,
                regency: !!opts.regency,
                // (an abdication with the old ruler's blessing is seldom disputed)
                disputeChance: opts.disputeChance,
            });
        }

        // Traits are not inherited; the House remembers the strongest two
        const traitEcho = Traits.onSuccession(player, world, oldName);
        // ...but the heir brings the character their upbringing gave them
        const heirTraits = Upbringing.applyHeirTraits(player, child, world);
        // ...and the life they lived before the throne: fosterings, commands,
        // embassies, a marriage — lords' memories, standing, Prestige (systems/heirAgency.js)
        const heirRecord = HeirAgency.onSuccession(player, world, child);
        // ...and the account of their childhood: the ruler's education (systems/raising.js)
        const heirEducation = Raising.onSuccession(player, world, child);
        // ...and the friends and tongues of their years away (systems/heirPaths.js)
        HeirPaths.onSuccession(player, world, child);
        // ...and the trade they learned and the siblings they grew close to (systems/childhood.js)
        Childhood.onSuccession(player, world, child);
        // ...and the trait of the late ruler's last chapter, if their reign earned it (systems/namedLegacy.js)
        NamedLegacy.onSuccession(player, world, { oldName });
        // ...and what they remember of the late ruler's crimes against the blood (systems/kinCrimes.js)
        KinCrimes.onSuccession(player, world, child);
        // ...and what folk said of the late ruler: told of them by name, a faded share of it of the heir (systems/hearsay.js)
        Hearsay.onSuccession(player, world, { oldName, oldGender, heirGender: child.gender });
        // ...and the far crowns: kept whole for the heir, or parted among the younger children (systems/highCrowns.js)
        const highCrowns = HighCrowns.onSuccession(player, world, child, { regency: minorReign });
        // A child on the throne reigns under a regent (systems/regency.js)
        player.regency = null;
        const regency = minorReign ? Regency.begin(player, world, regent) : null;
        // ...and the brothers: the law of fratricide condemns them, the cage shuts them up — no claim rises from them (systems/fratricide.js)
        const fratricide = Fratricide.onSuccession(player, world, crownCtx, { widowId });
        // ...and the crown: the claimants weigh the heir's standing, and one may rise (systems/crownSuccession.js)
        const crown = crownCtx ? CrownSuccession.onSuccession(player, world, crownCtx, { house: houseResult }) : null;
        if (player.house) {
            for (const r of House.ROLE_IDS) {
                if (player.house.roles && player.house.roles[r] === childId) player.house.roles[r] = null;
            }
            Legacy.openReign(player, world);
            // The tree closes the late ruler; the heirlooms pass to the heir
            // (systems/dynastyTree.js, systems/heirlooms.js)
            DynastyTree.onSuccession(player, world, { heirId: childId, reign, cause: opts.cause || null, npc: npcLookup });
            Heirlooms.onSuccession(player, world, {
                oldName, heirId: childId, heirName: player.name, cause: opts.cause || (reign && reign.cause) || null,
                disputed: !!(houseResult && houseResult.disputed), secured: !!(houseResult && houseResult.secured),
                regent: regency && regency.regent ? regency.regent.name : null,
            });
        }

        // The heir takes up the mantle where they were — the House's home, their
        // branch's seat, their years abroad, else the nearest friendly town — not
        // where the late ruler fell, with food of their own bought or from the
        // larder (player/heirArrival.js; an abdication hands over in place: opts.arrive false)
        const arrival = opts.arrive !== false && typeof player.takeUpTheMantle === 'function'
            ? player.takeUpTheMantle(world, { child, away }) : null;

        return {
            success: true,
            arrival,
            oldName,
            oldAge,
            newName: player.name,
            heir: child,
            house: houseResult,
            traitEcho,
            heirTraits,
            heirRecord,
            heirEducation,
            regency,
            reign,
            ownChildren,
            inheritance,
            highCrowns,
            crown,
            fratricide,
            lateAffairs,
            betrothal,
        };
    },

    /**
     * The late ruler's own affairs end with them (succeedAsHeir; also an
     * abdication's or a cadet's handover): nothing here is the House's. The
     * heir is not in the late ruler's cell nor chains, holds no commission
     * nor sellsword's contract they never signed, is bound by no vow they
     * never swore, and starts their own learning (practised skills, the
     * trainings' XP, the crafting rank), record (crimes, the street's
     * incidents, office tallies) and standing as a sellsword (a share of it,
     * as reputation). Guild seats are not inherited: the heir is entered as
     * an apprentice where the late ruler was a member, and a guildmaster's
     * chair goes to a master of the town. The thieves' oath was theirs
     * alone (Underworld.onSuccession). → { lines: [] } what was let go.
     */
    _endLateRulersAffairs(player, world, child, ctx = {}) {
        const day = (world && world.day) || 0;
        const oldName = ctx.oldName || 'the late ruler';
        const lines = [];
        // The cell and the chains (the charges lapse: systems/wanted.js _watchSuccession)
        if (player.jailState || player.indenturedServitude) {
            const where = (player.jailState && player.jailState.settlement) || (player.indenturedServitude && player.indenturedServitude.captor) || null;
            player.jailState = null;
            player.indenturedServitude = null;
            player.lastJailRelease = { how: 'succession', day, settlement: typeof where === 'string' ? where : null };
            lines.push(`${oldName}'s captivity ends with them`);
        }
        // An army's commission (as player/generalship.js _end writes it: the past record, the field command freed)
        const c = player.commission && typeof player.commission === 'object' ? player.commission : null;
        if (c) {
            const k = world && typeof world.getKingdom === 'function' ? world.getKingdom(c.kingdomId) : null;
            const ranks = (DataLoader._gamedata && DataLoader._gamedata.generalship && DataLoader._gamedata.generalship.ranks) || [];
            const rd = ranks[Math.max(0, Math.min(ranks.length - 1, Math.floor(Number(c.rank) || 0)))] || null;
            if (k) delete k.fieldCommand;
            if (!Array.isArray(player.commissionPast)) player.commissionPast = [];
            player.commissionPast.unshift({
                kingdomId: c.kingdomId, kingdomName: c.kingdomName, rank: rd ? rd.name : null,
                since: c.since, ended: day, how: 'succession', record: { ...(c.record || {}) },
            });
            if (player.commissionPast.length > 10) player.commissionPast.length = 10;
            if (player.house) House._chronicle(player.house, world, `${oldName}'s commission in the army of ${c.kingdomName} ends with them; the men go back to the realm's host.`, ['war']);
            lines.push(`the commission in the army of ${c.kingdomName}`);
        }
        player.commission = null;
        // A sellsword's contract: the company's articles were signed by the late captain
        if (player.activeContract) {
            const ac = player.activeContract;
            if (player.house) House._chronicle(player.house, world, `${oldName}'s contract${ac.name ? `, ${ac.name},` : ''} dies with them; the company comes home unpaid.`, ['war']);
            lines.push(`the contract${ac.name ? ` (${ac.name})` : ''}`);
        }
        player.activeContract = null;
        const share = Number.isFinite(ctx.reputationShare) ? ctx.reputationShare : 0.5;
        if (player.mercRep && typeof player.mercRep === 'object') {
            for (const kid of Object.keys(player.mercRep)) player.mercRep[kid] = Math.round((Number(player.mercRep[kid]) || 0) * share);
        }
        // Vows sworn (systems/devotion.js): the heir's faith stands, the oaths do not
        if (player.devotion) Devotion.onSuccession(player, world, { oldName });
        // The heir's own learning: practised skills they brought, else none; the trainings' XP and the bench's rank begin again
        player.practiceSkills = child && child.practiceSkills && typeof child.practiceSkills === 'object' ? JSON.parse(JSON.stringify(child.practiceSkills)) : {};
        delete player.swimPractice;
        player.attrXp = {};
        player.skillXp = {};
        if (player.crafting && typeof player.crafting === 'object') player.crafting = { xp: 0, made: 0, failed: 0, masterworks: 0 };
        // The record of crimes is the late ruler's (the crowns' charges lapse with them too)
        player.criminalRecord = { pickpocket: 0, smuggling: 0 };
        if (player.streetCrime && typeof player.streetCrime === 'object') player.streetCrime = { incidents: [], nextId: Number(player.streetCrime.nextId) || 1 };
        // An office's duties are counted afresh for its new holder (systems/titles.js)
        player.titleProgress = player.currentTitle ? Titles._resetProgress(player.currentTitle) : {};
        // The craft guilds (systems/guilds.js): entered as an apprentice; a guildmaster's chair passes to a master of the town
        const gst = player.guilds && typeof player.guilds === 'object' ? Guilds.state(player) : null;
        if (gst) {
            let seats = 0;
            for (const m of Object.values(gst.memberships)) {
                const t = world && typeof world.getTile === 'function' ? world.getTile(m.q, m.r) : null;
                const s = t && t.settlement;
                const g = s ? Guilds.guild(s, m.guild) : null;
                if (g && g.master && g.master.player) {
                    g.master = Guilds._newMaster(s, Guilds.def(m.guild), `${m.key}:m${day}`, day);
                    seats++;
                }
                m.rank = 0;
                m.standing = 0;
                m.rankSince = day;
                m.since = day;
                m.candidate = false;
                m.vote = null;
            }
            if (seats) lines.push(`${seats === 1 ? 'a guildmaster\'s chair' : `${seats} guildmasters' chairs`}`);
            if (Object.keys(gst.memberships).length) Guilds._log(gst, world, `${oldName} is dead: ${player.firstName || 'the heir'} is entered on the guild rolls as an apprentice.`);
        }
        // The thieves' guild and the street crews (systems/underworld.js)
        if (player.underworld) {
            const uw = Underworld.onSuccession(player, world, { oldName });
            if (uw && uw.line) lines.push(uw.line);
        }
        return { lines };
    },

    // ────────────────────────────────────────────────────────────────────
    //  NPC-Initiated Events (called in endDay)
    // ────────────────────────────────────────────────────────────────────
    /**
     * Process daily relationship events
     * Returns array of event notifications
     */
    processDailyEvents(player, world) {
        const events = [];

        Relationships.cleanupTravelParty(player);
        // A child who died leaves their portion to the House purse (systems/inheritance.js)
        Inheritance.reclaimPortions(player);

        // Marriage events
        if (player.spouse) {
            const data = Relationships._getData();
            const marriageEvents = data?.marriageEvents || [];
            for (const evt of marriageEvents) {
                if (evt.requiresChildren && (!player.children || player.children.length === 0)) continue;
                if (Utils.random() < (evt.chance || 0)) {
                    const spouse = Relationships.getNPC(player.spouse);
                    if (!spouse) continue;

                    const rel = Relationships.getRelationship(player, player.spouse);
                    rel.affection = Math.max(0, Math.min(100, rel.affection + (evt.value || 0)));

                    let text = evt.text
                        .replace('{spouse}', spouse.firstName)
                        .replace('{child}', player.children?.length > 0 ? player.children[player.children.length - 1].firstName : 'your child');

                    events.push({ type: 'marriage', text, impact: evt.value > 0 ? 'positive' : 'negative' });
                }
            }
        }

        // NPC-initiated courting events for NPCs the player knows
        const data = Relationships._getData();
        const courtEvents = data?.npcCourtEvents || [];
        for (const [npcId, rel] of Object.entries(player.relationships || {})) {
            if (!rel.romantic) continue;
            const npc = Relationships.getNPC(npcId);
            if (!npc || !npc.isAlive) continue;

            for (const evt of courtEvents) {
                if (Utils.random() < (evt.chance || 0)) {
                    let text = evt.text
                        .replace('{npc}', npc.firstName)
                        .replace('{item}', Utils.randPick(['pressed flower', 'carved charm', 'ribbon', 'sweet cake']));

                    if (evt.affectionGain) {
                        rel.affection = Math.max(0, Math.min(100, (rel.affection || 0) + evt.affectionGain));
                    }
                    if (evt.relationGain) {
                        rel.score = Math.max(-100, Math.min(100, (rel.score || 0) + evt.relationGain));
                    }

                    events.push({ type: 'court', text, npc: npc.firstName });
                    break; // One event per NPC per day
                }
            }
        }

        // Childbirth check
        const newChild = Relationships.checkChildbirth(player, world);
        if (newChild) {
            const traitStr = newChild.traits.length > 0
                ? ` Traits: ${newChild.traits.map(t => `${t.icon} ${t.name}`).join(', ')}`
                : '';
            events.push({
                type: 'childbirth',
                text: `🎉 A ${newChild.gender === 'male' ? 'son' : 'daughter'} has been born! Welcome ${newChild.firstName} ${newChild.dynasty}!${traitStr}`,
                child: newChild,
            });
        }

        // Relationship decay for NPCs not interacted with recently
        for (const [npcId, rel] of Object.entries(player.relationships || {})) {
            const npc = Relationships.getNPC(npcId);
            if (!npc || !npc.isAlive) continue;

            // Slow decay if not interacted in a while
            const daysSinceInteraction = (world?.day || 0) - (npc.lastInteraction || 0);
            if (daysSinceInteraction > 30 && Utils.random() < 0.05) {
                if (rel.score > 0) rel.score = Math.max(0, rel.score - 1);
                if (rel.affection > 0 && !npc.isMarried) rel.affection = Math.max(0, rel.affection - 1);
            }
        }

        // Loans, confidences, pleas, rival suitors, rumours, jealousy, grudges (./matters.js)
        events.push(...Relationships.processMatters(player, world));

        return events;
    },

    // ────────────────────────────────────────────────────────────────────
    //  Save / Load Support
    // ────────────────────────────────────────────────────────────────────
    /**
     * Get serializable state for saving
     */
    getState() {
        return {
            npcs: Relationships._npcs,
            nextId: Relationships._nextId,
        };
    },

    /**
     * Restore state from save data
     */
    loadState(state, player) {
        if (state) {
            Relationships._npcs = state.npcs || [];
            Relationships._nextId = state.nextId || 1;
        }
        // Also restore from player for backward compat
        if (player._relationshipNpcs) {
            Relationships._npcs = player._relationshipNpcs;
        }
        if (player._relationshipNextId) {
            Relationships._nextId = player._relationshipNextId;
        }
    },

    /**
     * Store state on player before saving
     */
    prepareForSave(player) {
        player._relationshipNpcs = Relationships._npcs;
        player._relationshipNextId = Relationships._nextId;
    },
});
