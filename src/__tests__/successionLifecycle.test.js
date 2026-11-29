// The life cycle around a death and a succession: what is the late ruler's
// alone ends with them, and what the heir brings is their own.
//   • a spouse who falls at your side on the road widows you (free to wed again)
//   • the heir is not in the late ruler's cell nor chains; holds no commission,
//     contract or vow they never took; starts their own learning and record;
//     speaks their own tongues; is entered in the guilds as an apprentice; the
//     thieves' oath dies with the late ruler
//   • a betrothed heir's promise is kept (both of an age) or let go cleanly:
//     the ward sent home, the other side's marker cleared; markers left
//     hanging by any older path are swept
//   • matches are made with real people: a royal record, a noble of the town
//   • the Thieves' Guild can be left — at a price
import { describe, it, expect, beforeAll } from 'vitest';
import { Relationships } from '../systems/relationships.js';
import { Upbringing } from '../systems/upbringing.js';
import { HeirAgency } from '../systems/heirAgency.js';
import { Raising } from '../systems/raising.js';
import { Betrothals } from '../systems/betrothals.js';
import { Companions } from '../systems/companions.js';
import { Underworld } from '../systems/underworld.js';
import { Devotion } from '../systems/devotion.js';
import { loadData, newGame } from './playtest/harness.js';

beforeAll(async () => {
    await loadData();
});

let n = 0;
function kid(extra = {}) {
    const c = {
        id: `slc_${n++}`, firstName: 'Ada', dynasty: 'Harness', gender: 'female', age: 20, isAlive: true, traits: [],
        strength: 5, charisma: 5, intelligence: 5, faith: 5, luck: 5,
        skills: { commerce: 0, combat: 0, leadership: 0, diplomacy: 0, stealth: 0, cartography: 0 }, health: 100, maxHealth: 100, ...extra,
    };
    Upbringing.ensure(c);
    if (c.age >= 16) c.upbringing.comeOfAge = true;
    return c;
}

function town(world) {
    const v = world.getSettlementViews().find(x => x && Number.isFinite(x.q));
    return world.getTile(v.q, v.r);
}

function royalRealm(world) {
    return world.kingdoms.find(k => k && k.isAlive && k.characterData && Array.isArray(k.characterData.children) && k.characterData.children.some(c => c && c.isAlive !== false));
}

describe('a spouse fallen on the road', () => {
    it('widows the player, who may marry again', () => {
        const { player, world } = newGame(5101);
        const sp = Relationships.generateNPC({ name: 'Town', kingdom: null }, world);
        sp.gender = player.gender === 'male' ? 'female' : 'male';
        expect(Relationships.marry(player, sp.id, world).success).toBe(true);
        if (!Array.isArray(player.travelParty)) player.travelParty = [];
        player.travelParty.push(sp.id);
        Companions.fall(player, sp, world, 'Bandits');
        expect(sp.isAlive).toBe(false);
        expect(player.spouse).toBe(null);
        expect(player.marriageDay).toBe(null);
        expect((player.house.history || []).some(h => (h.tags || []).includes('widowed'))).toBe(true);
        const next = Relationships.generateNPC({ name: 'Town', kingdom: null }, world);
        next.gender = sp.gender;
        expect(Relationships.marry(player, next.id, world).success).toBe(true);
    }, 60000);
});

describe('the late ruler\'s own affairs at a succession', () => {
    it('end with them: the cell, the commission, the contract, vows, learning, the record, the thieves\' oath', () => {
        const { player, world } = newGame(5102);
        const t = town(world);
        const heir = kid({ age: 24, firstName: 'Bryn', culture: player.culture });
        player.children = [heir];
        player.jailState = { settlement: t.settlement.name, daysRemaining: 30, totalDays: 30 };
        const k = world.kingdoms.find(x => x && x.isAlive);
        k.fieldCommand = { holder: 'x' };
        player.commission = { kingdomId: k.id, kingdomName: k.name, rank: 1, since: 3, record: { battlesWon: 2, townsTaken: 0 } };
        player.activeContract = { name: 'Clear the pass', daysRemaining: 9 };
        player.mercRep = { [k.id]: 40 };
        Devotion.state(player).vows.push({ id: 'peace', until: (world.day || 0) + 99 });
        player.practiceSkills = { swimming: 400 };
        player.attrXp = { strength: 9 };
        player.skillXp = { commerce: 9 };
        player.crafting = { xp: 900, made: 40, failed: 3, masterworks: 2 };
        player.criminalRecord = { pickpocket: 4, smuggling: 2, theft: 3 };
        player.streetCrime = { incidents: [{ id: 1 }], nextId: 2 };
        player.nativeLanguage = player.nativeLanguage || 'imperial_tongue';
        player.languages = { [player.nativeLanguage]: 100, far_tongue: 80 };
        heir.languages = { abroad_tongue: 40 };
        const uw = Underworld.ensure(player);
        uw.guild.member = true;
        uw.guild.contactMet = true;
        uw.guild.rank = 3;
        uw.guild.exposed = true;
        uw.rackets.push({ key: '1,1', name: 'X', weekly: 10 });
        // A craft guild the late ruler mastered
        const s = t.settlement;
        s.guilds = { weavers: { id: 'weavers', name: 'Weavers', master: { name: player.name, player: true, chest: 0 }, treasury: 0, prosperity: 1 } };
        player.guilds = { memberships: { [`${t.q},${t.r}:weavers`]: { key: `${t.q},${t.r}:weavers`, q: t.q, r: t.r, town: s.name, guild: 'weavers', rank: 4, standing: 300, since: 1, rankSince: 1, unpaid: 0, contracts: 0, traded: 0, candidate: true, vote: null } } };

        const res = Relationships.succeedAsHeir(player, heir.id, world, {});
        expect(res.success).toBe(true);
        expect(player.jailState).toBe(null);
        expect(player.indenturedServitude).toBe(null);
        expect(player.lastJailRelease.how).toBe('succession');
        expect(player.commission).toBe(null);
        expect(k.fieldCommand).toBeUndefined();
        expect(player.commissionPast[0]).toMatchObject({ kingdomId: k.id, how: 'succession' });
        expect(player.activeContract).toBe(null);
        expect(player.mercRep[k.id]).toBeLessThan(40);
        expect(Devotion.state(player).vows).toEqual([]);
        expect(player.practiceSkills).toEqual({});
        expect(player.attrXp).toEqual({});
        expect(player.skillXp).toEqual({});
        expect(player.crafting.xp).toBe(0);
        expect(player.criminalRecord.theft || 0).toBe(0);
        expect(player.streetCrime.incidents).toEqual([]);
        expect(player.streetCrime.nextId).toBe(2);
        // Their own tongues: the House's, and those learned abroad — not the late ruler's
        expect(player.languages[player.nativeLanguage]).toBe(100);
        expect(player.languages.far_tongue).toBeUndefined();
        expect(player.languages.abroad_tongue).toBe(40);
        // The thieves' oath was the late ruler's
        expect(player.underworld.guild.member).toBe(false);
        expect(player.underworld.rackets).toEqual([]);
        expect(Underworld.isKnownMember(player)).toBe(false);
        // The craft guild: entered as an apprentice; the guildmaster's chair goes to a master of the town
        const m = player.guilds.memberships[`${t.q},${t.r}:weavers`];
        expect(m.rank).toBe(0);
        expect(m.candidate).toBe(false);
        expect(s.guilds.weavers.master.player).toBeFalsy();
    }, 60000);
});

describe('a betrothed heir comes to the seat', () => {
    it('too young for the wedding: the promise is let go, the ward sent home, the royal free again', () => {
        const { player, world } = newGame(5103);
        const k = royalRealm(world);
        expect(k).toBeTruthy();
        const royal = k.characterData.children.find(c => c && c.isAlive !== false);
        const heir = kid({ age: 17, firstName: 'Cass' });
        player.children = [heir];
        royal.betrothedTo = { house: player.house.name, childId: heir.id, name: heir.firstName, day: 1 };
        const ward = { id: 'ward_betrothed_test', firstName: royal.firstName, dynasty: royal.dynasty || '', gender: royal.gender, age: 6, royalId: royal.id, kingdomId: k.id, kingdomName: k.name, lordName: k.name, since: 1, until: 9999, held: false, repGiven: 0, feesPaid: 0, fateRolls: 0 };
        Raising.wards(player).push(ward);
        royal.wardAt = player.house.name;
        const savedAge = royal.age;
        royal.age = 6;
        HeirAgency.ensure(heir).betrothal = {
            kind: 'royal', kingdomId: k.id, kingdomName: k.name, houseName: k.name, name: royal.firstName, royalId: royal.id,
            day: 1, dowry: 0, due: 0, received: 0, owed: 0, terms: { line: 'theirs', ward: 'theirsHere', land: null }, their: { first: royal.firstName, gender: royal.gender, age: 6, day: 1 }, wardId: ward.id,
        };
        const res = Relationships.succeedAsHeir(player, heir.id, world, {});
        royal.age = savedAge;
        expect(res.success).toBe(true);
        expect(res.betrothal.kind).toBe('released');
        expect(royal.betrothedTo).toBeUndefined();
        expect(royal.wardAt).toBeUndefined();
        expect(Raising.wards(player).some(w => w.id === ward.id)).toBe(false);
        expect(player.spouse).toBe(null);
    }, 60000);

    it('both of an age: the wedding is kept and the royal themself comes to the seat as spouse', () => {
        const { player, world } = newGame(5104);
        const k = royalRealm(world);
        const royal = k.characterData.children.find(c => c && c.isAlive !== false);
        const savedAge = royal.age;
        royal.age = 20;
        const heir = kid({ age: 21, firstName: 'Dara', gender: royal.gender === 'male' ? 'female' : 'male' });
        player.children = [heir];
        royal.betrothedTo = { house: player.house.name, childId: heir.id, name: heir.firstName, day: 1 };
        HeirAgency.ensure(heir).betrothal = {
            kind: 'royal', kingdomId: k.id, kingdomName: k.name, houseName: k.name, name: royal.firstName, royalId: royal.id,
            day: 1, dowry: 0, due: 0, received: 0, owed: 0, terms: { line: 'theirs', ward: 'none', land: null }, their: { first: royal.firstName, gender: royal.gender, age: 20, day: 1 },
        };
        const res = Relationships.succeedAsHeir(player, heir.id, world, {});
        royal.age = savedAge;
        expect(res.success).toBe(true);
        expect(res.betrothal.kind).toBe('wed');
        const sp = Relationships.getNPC(player.spouse);
        expect(sp).toBeTruthy();
        expect(sp.royal.charId).toBe(royal.id);
        expect(sp.firstName).toBe(royal.firstName);
        expect(royal.spouseId).toBe('player');
        expect(royal.betrothedTo).toBeUndefined();
    }, 60000);

    it('markers left hanging by a child no longer on the rolls are swept', () => {
        const { player, world } = newGame(5105);
        const k = royalRealm(world);
        const royal = k.characterData.children.find(c => c && c.isAlive !== false);
        royal.betrothedTo = { house: player.house.name, childId: 'gone_child', name: 'Ghost', day: 1 };
        player.children = [];
        expect(Betrothals._sweepOrphans(player, world)).toBeGreaterThanOrEqual(1);
        expect(royal.betrothedTo).toBeUndefined();
    }, 60000);
});

describe('leaving the Thieves\' Guild', () => {
    it('costs the buy-out (or heat), closes the fence, is remembered a while, and bars the oath for a time', () => {
        const { player, world } = newGame(5106);
        const t = town(world);
        const st = Underworld.ensure(player);
        st.guild.member = true;
        st.guild.contactMet = true;
        st.guild.rank = 2;
        st.guild.standing = 60;
        st.rackets.push({ key: '1,1', name: 'X', weekly: 10 });
        player.gold = 1000;
        const q = Underworld.leaveQuote(player);
        expect(q.fee).toBeGreaterThan(0);
        const heatBefore = Underworld.getHeat(player, t.settlement.kingdom);
        const res = Underworld.leaveGuild(player, world, t);
        expect(res.success).toBe(true);
        expect(player.gold).toBeCloseTo(1000 - q.fee, 2);
        expect(st.guild.member).toBe(false);
        expect(st.rackets).toEqual([]);
        expect(Underworld.canUseFence(player, t.settlement)).toBe(false);
        if (t.settlement.kingdom != null) expect(Underworld.getHeat(player, t.settlement.kingdom)).toBeGreaterThan(heatBefore);
        // Rank 2 was known: the talk lingers, then fades
        expect(Underworld.isKnownMember(player)).toBe(true);
        world.day = st.guild.knownUntil;
        Underworld.processDay(player, world);
        expect(Underworld.isKnownMember(player)).toBe(false);
        // No oath again for a while
        st.guild.contactMet = true;
        player.gold = 1000;
        world.day = st.guild.leftDay + 1;
        expect(Underworld.joinGuild(player, world, t).success).toBe(false);
        world.day = st.guild.rejoinDay;
        expect(Underworld.joinGuild(player, world, t).success).toBe(true);
    }, 60000);

    it('with an empty purse the guild takes it in heat instead', () => {
        const { player, world } = newGame(5107);
        const t = town(world);
        const st = Underworld.ensure(player);
        st.guild.member = true;
        st.guild.rank = 1;
        player.gold = 0;
        const res = Underworld.leaveGuild(player, world, t);
        expect(res.success).toBe(true);
        expect(res.paid).toBe(0);
        expect(res.unpaid).toBeGreaterThan(0);
        expect(res.heat).toBeGreaterThan(Underworld.leaveQuote(player).heat - 1);
    }, 60000);
});
