// One townsperson, one post in the player's service: a spy is not also
// offered as a factor, the interpreter or a servant (FarHire.serving, read by
// every picker that draws on settlement.folk).
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Espionage } from '../systems/espionage.js';
import { MerchantHouses } from '../systems/merchantHouses.js';
import { Languages } from '../systems/languages.js';
import { Townsfolk } from '../systems/townsfolk.js';
import { Relationships } from '../systems/relationships.js';
import { FarHire } from '../systems/farHire.js';
import { Household } from '../player/household.js';
import { loadData, newGame } from './playtest/harness.js';

let G = null;

beforeAll(async () => {
    await loadData();
    G = newGame(11, { terrainGen: 3 });
}, 120000);
beforeEach(() => {
    Relationships._npcs = [];
});

function townOf(world) {
    const views = world.getSettlementViews().filter(v => v && ['capital', 'city', 'town'].includes(v.type));
    views.sort((a, b) => (b.population || 0) - (a.population || 0));
    const v = views[0] || world.getSettlementViews()[0];
    const tile = world.getTile(v.q, v.r);
    if (!tile.settlement.folk) tile.settlement.folk = Townsfolk.seed(tile.settlement, world, { q: v.q, r: v.r });
    if (!Number.isFinite(tile.settlement.folk.q)) { tile.settlement.folk.q = tile.q; tile.settlement.folk.r = tile.r; }
    return tile;
}

/** Recruit the townsperson `uid` of this town as the player's spy. */
function makeSpy(player, world, tile, uid) {
    const folk = tile.settlement.folk;
    if (!Number.isFinite(folk.q)) { folk.q = tile.q; folk.r = tile.r; }
    const p = Townsfolk.get(folk, Number(String(uid).split('#')[1]));
    expect(p).toBeTruthy();
    const spy = Espionage._spyFromFolk(player, world, folk, p, tile.settlement);
    spy.recruitCost = 0;
    const res = Espionage.recruitSpy(player, spy, world);
    expect(res.success).toBe(true);
    expect(FarHire.role(player, p, tile)).toBe('spy');
    return p;
}

describe('one person, one post', () => {
    it('reads the posts off the player\'s books and the person\'s own marks', () => {
        const player = {
            espionage: { spies: [{ folkUid: '1,2#3' }] },
            merchant: { company: { posts: [{ factor: { folkUid: '1,2#4' } }] } },
            translator: { folkUid: '1,2#5' },
            household: { homes: { a: { q: 1, r: 2, servants: [{ folkId: 6 }] } } },
            patronage: { clients: [{ folkUid: '1,2#7' }] },
            intel: { informants: [{ folk: { q: 1, r: 2, id: 8 } }] },
        };
        const at = { q: 1, r: 2 };
        const ask = FarHire.serving({ day: 10 }, player);
        expect(ask({ id: 3 }, at)).toBe('spy');
        expect(ask({ id: 4 }, at)).toBe('factor');
        expect(ask({ id: 5 }, at)).toBe('interpreter');
        expect(ask({ id: 6 }, at)).toBe('servant');
        expect(ask({ id: 7 }, at)).toBe('client');
        expect(ask({ id: 8 }, at)).toBe('informant');
        expect(ask({ id: 9 }, at)).toBe(null);
        expect(ask({ id: 9, clergy: { faith: 'x' } }, at)).toBe('clergy');
        expect(ask({ id: 9, job: { id: 'servant', employer: 'player', pk: 'inn' } }, at)).toBe('staff');
        expect(ask({ id: 9, job: { id: 'smith', hired: { until: 12 } } }, at)).toBe('hired');
        // (a tradesman's order done, they are free again)
        expect(ask({ id: 9, job: { id: 'smith', hired: { until: 8 } } }, at)).toBe(null);
        // the asker's own post is its own book's business
        expect(FarHire.serving({ day: 10 }, player, 'spy')({ id: 3 }, at)).toBe(null);
        expect(FarHire.serving({ day: 10 }, player, 'spy')({ id: 4 }, at)).toBe('factor');
    });

    it('a spy is not offered as the interpreter', () => {
        const { world, player } = G;
        const tile = townOf(world);
        player.q = tile.q; player.r = tile.r;
        player.gold = 50000;
        player.espionage = null;
        player.translator = null;
        Espionage.initPlayer(player);
        Languages.ensure(player, world);
        const offer = Languages.translatorOffer(player, world);
        expect(offer && offer.folkUid).toBeTruthy();
        if (offer.far) return; // (no one of this town has the tongues: nothing local to take)
        makeSpy(player, world, tile, offer.folkUid);
        const again = Languages.translatorOffer(player, world);
        expect(!again || again.folkUid !== offer.folkUid).toBe(true);
    });

    it('a spy is not offered as a factor, even from a list drawn before', () => {
        const { world, player } = G;
        const tile = townOf(world);
        player.q = tile.q; player.r = tile.r;
        player.gold = 50000;
        player.espionage = null;
        player.merchant = null;
        Espionage.initPlayer(player);
        MerchantHouses.state(player).charters.push({ kingdomId: tile.settlement.kingdom || 'k', source: 'test', day: world.day });
        expect(MerchantHouses.found(player, world, { name: 'Test Company', capital: 3000 }).success).toBe(true);
        const list = MerchantHouses.candidates(player, world, tile);
        const first = list.find(f => f.folkUid);
        expect(first).toBeTruthy();
        makeSpy(player, world, tile, first.folkUid);
        // the fortnight's list kept, less the spy
        expect(MerchantHouses.candidates(player, world, tile).some(f => f.folkUid === first.folkUid)).toBe(false);
        // and drawn afresh, not among them either
        const c = MerchantHouses.company(player);
        expect(MerchantHouses._folkCandidates(player, world, tile, c).some(f => f.folkUid === first.folkUid)).toBe(false);
    });

    it('a spy is not offered as a servant', () => {
        const { world, player } = G;
        const tile = townOf(world);
        player.q = tile.q; player.r = tile.r;
        player.gold = 50000;
        player.espionage = null;
        player.household = null;
        Espionage.initPlayer(player);
        const key = `house:${tile.q},${tile.r}`;
        Household.home(player, key, true, { name: 'Test House', town: tile.settlement.name, q: tile.q, r: tile.r });
        // (of this town if any here are free of a trade, else of the nearest towns)
        const uidOf = c => (c.far ? `${c.q},${c.r}#${c.pid}` : `${tile.q},${tile.r}#${c.folkId}`);
        const cands = Household.candidates(player, world, key, 'maid').filter(c => c.folkId != null || c.far);
        expect(cands.length).toBeGreaterThan(0);
        const uid = uidOf(cands[0]);
        const at = cands[0].far ? world.getTile(cands[0].q, cands[0].r) : tile;
        makeSpy(player, world, at, uid);
        for (let i = 0; i < 4; i++) {
            const again = Household.candidates(player, world, key, 'maid');
            expect(again.some(c => uidOf(c) === uid)).toBe(false);
        }
    });

    it('a servant is not recruited as a spy', () => {
        const { world, player } = G;
        const tile = townOf(world);
        player.q = tile.q; player.r = tile.r;
        player.espionage = null;
        player.household = null;
        Espionage.initPlayer(player);
        const spies = Espionage.getRecruitCandidates(player, world).filter(s => s.folkUid);
        expect(spies.length).toBeGreaterThan(0);
        const pid = Number(spies[0].folkUid.split('#')[1]);
        const key = `house:${tile.q},${tile.r}`;
        const home = Household.home(player, key, true, { name: 'Test House', town: tile.settlement.name, q: tile.q, r: tile.r });
        home.servants.push({ id: 's1', role: 'maid', name: spies[0].name, folkId: pid, skill: 3, wage: 2, mood: 60 });
        expect(Espionage.getRecruitCandidates(player, world).some(s => s.folkUid === spies[0].folkUid)).toBe(false);
        const res = Espionage.recruitSpy(player, spies[0], world);
        expect(res.success).toBe(false);
    });
});
