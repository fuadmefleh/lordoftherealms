// An ended House's buildings are not pulled down (player/heldProperties.js):
// they pass to a real new holder and keep working for it; the coin of the
// estate goes as the will says, and what a town is left it spends on itself
// over the months (systems/bequests.js). Not one coin is made or lost.

import { describe, it, expect, beforeAll } from 'vitest';
import { loadData, newGame, roundTrip } from './playtest/harness.js';
import { EstateSettlement } from '../player/estateSettlement.js';
import { HeldProperties } from '../player/heldProperties.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { Afterlife } from '../player/afterlife.js';
import { Bequests } from '../systems/bequests.js';
import { Finance } from '../systems/finance.js';
import { Relationships } from '../systems/relationships.js';
import { CoinCensus } from '../systems/coinCensus.js';
import { MerchantHouses } from '../systems/merchantHouses.js';
import { TownMarks } from '../world/townMarks.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    await loadData();
});

function coin(world, player) {
    const c = MerchantHouses.company(player);
    return CoinCensus.total(world, player).total + (c ? Math.max(0, c.capital || 0) : 0);
}

function setup(seed) {
    const game = newGame(seed);
    const { world, player } = game;
    const v = world.getSettlementViews().find(x => {
        const s = world.getTile(x.q, x.r).settlement;
        return s && s.kingdom != null && world.getKingdom(s.kingdom) && ['town', 'city', 'capital'].includes(s.type);
    }) || world.getSettlementViews().find(x => {
        const s = world.getTile(x.q, x.r).settlement;
        return s && s.kingdom != null && world.getKingdom(s.kingdom);
    });
    const tile = world.getTile(v.q, v.r);
    const town = tile.settlement;
    if (!town.economy) town.economy = {};
    town.economy.gold = Math.max(Number(town.economy.gold) || 0, 8000);
    town.q = v.q; town.r = v.r;
    player.q = v.q; player.r = v.r;
    const crown = world.getKingdom(town.kingdom);
    crown.treasury = Math.max(Number(crown.treasury) || 0, 5000);
    Finance.loadState(player, world);
    player.children = [];
    player.inventory = {};
    player.properties = [];
    player.lotHoldings = [];
    return { game, world, player, tile, town, crown };
}

function addProp(player, tile, type, extra = {}) {
    const def = PlayerEconomy.getPropertyDef(type);
    const p = {
        type: def.id, name: def.name, icon: def.icon, produces: def.produces, productionRate: def.productionRate, upkeep: def.upkeep || 0,
        cost: def.cost, level: 1, daysOwned: 0, storage: 0, inputStorage: 0, activeRecipe: null, autoSell: false, underConstruction: false, constructionDaysLeft: 0, ...extra,
    };
    tile.playerProperties = [...(tile.playerProperties || []), p];
    tile.playerProperty = tile.playerProperties[0];
    player.properties.push({ q: tile.q, r: tile.r, type: p.type, name: p.name, produces: p.produces });
    return p;
}

describe("an ended House's buildings", () => {
    it('survive an heirless death, pass to a real holder and keep working for it; coin conserved', () => {
        const { world, player, tile } = setup(71);
        player.gold = 2000;
        const tavern = addProp(player, tile, 'tavern');
        const camp = addProp(player, tile, 'logging_camp');
        const before = coin(world, player);

        const rec = EstateSettlement.settle(player, world, { cause: 'a fall' });

        expect(coin(world, player)).toBeCloseTo(before, 1);
        // Nothing pulled down: off the player's lists, standing on the tile for their holder
        expect(tile.playerProperties || []).toEqual([]);
        expect(player.properties).toEqual([]);
        expect(tile.heldProperties).toEqual(expect.arrayContaining([tavern, camp]));
        for (const p of [tavern, camp]) {
            expect(p.held.holder && p.held.holder.name).toBeTruthy();
            expect(HeldProperties._purse(world, p.held.holder)).toBeTruthy();
            expect(p.held.price).toBeGreaterThan(0);
        }
        expect(rec.properties.length).toBe(2);
        // (sold to a local buyer, the price is in the estate: what passed on is the whole of it)
        const sold = rec.properties.filter(p => p.sold).reduce((a, p) => a + p.price, 0);
        expect(rec.assets.sales).toBeCloseTo(sold, 1);

        // They work on: a season of days, every coin from one purse to another
        let takings = 0, made = 0;
        for (let d = 0; d < 40; d++) {
            world.day++;
            const c0 = coin(world, player);
            takings += HeldProperties.processDay(world, null).takings;
            made += camp.lastOutput || 0;
            expect(coin(world, player)).toBeCloseTo(c0, 1);
        }
        expect(made + (camp.storage || 0)).toBeGreaterThan(0);
        // (a holder that is the town itself takes no coin from itself)
        if (tavern.held.holder.kind !== 'town') expect(takings).toBeGreaterThan(0);
        expect(tavern.held.takings + camp.held.takings).toBeCloseTo(takings, 1);
    }, 120000);

    it('the heirless estate goes as the will says: a town, the church and a friend, by percent', () => {
        const { world, player, town } = setup(72);
        player.gold = 20000;
        let npc = Relationships._npcs.find(n => n && n.isAlive !== false);
        if (!npc) { npc = { id: 'npc_will_test', firstName: 'Ada', lastName: 'Reeve', isAlive: true }; Relationships._npcs.push(npc); }
        const purse0 = npc.purse || 0;
        EstateSettlement.setWill(player, world, [
            { kind: 'town', q: town.q, r: town.r, name: `the town of ${town.name}`, pct: 50 },
            { kind: 'church', kid: town.kingdom, name: 'the Church', pct: 25 },
            { kind: 'person', npcId: npc.id, name: npc.firstName, pct: 25 },
        ]);
        expect(EstateSettlement.will(player).map(x => Math.round(x.pct))).toEqual([50, 25, 25]);
        const before = coin(world, player);

        const rec = EstateSettlement.settle(player, world, { cause: 'old age' });

        expect(coin(world, player)).toBeCloseTo(before, 1);
        const by = (k) => rec.shares.filter(x => x.kind === k).reduce((a, x) => a + x.amount, 0);
        expect(by('town')).toBeCloseTo(10000, 1);
        expect(by('church')).toBeCloseTo(5000, 1);
        expect(by('person')).toBeCloseTo(5000, 1);
        expect(rec.toCrown).toBe(0);
        expect(npc.purse).toBeCloseTo(purse0 + 5000, 1);
        expect(town.bequest.fund).toBeCloseTo(10000, 1);
        expect(rec.bequests[0].plan).toBeTruthy();
        expect(rec.line).toMatch(/passed to the town of/);
    }, 120000);

    it('a town windfall is spent on the town over the months: alms, its works, its hall; the town remembers', () => {
        const { world, player, town } = setup(73);
        player.gold = 30000;
        EstateSettlement.setWill(player, world, [{ kind: 'town', q: town.q, r: town.r, name: town.name, pct: 100 }]);
        EstateSettlement.settle(player, world, { cause: 'old age' });
        const b = town.bequest;
        expect(b.fund).toBeCloseTo(30000, 1);
        expect(b.plan.some(p => p.kind === 'relief')).toBe(true);
        expect(TownMarks.marks(town, 'bequest').length).toBe(1);
        const works0 = Object.values((town.market && town.market.works) || {}).filter(w => w.owner === 'town').reduce((a, w) => a + w.lvl, 0);
        const box0 = (town.poor && town.poor.box) || 0;
        const happy0 = typeof town.happiness === 'number' ? town.happiness : 50;
        const purse0 = town.economy.gold;
        for (let d = 0; d < 260; d++) {
            world.day++;
            const c0 = coin(world, player);
            Bequests.processDay(world, null);
            expect(coin(world, player)).toBeCloseTo(c0, 1);
        }
        expect(b.fund).toBeLessThan(30000 * 0.8);
        expect(town.poor.box).toBeGreaterThan(box0);
        expect(town.economy.gold).toBeGreaterThan(purse0);
        expect(b.done.length).toBeGreaterThan(1);
        expect(town.happiness).toBeGreaterThan(happy0);
        const plannedWorks = b.done.filter(d => d.kind === 'works').length;
        const works1 = Object.values((town.market && town.market.works) || {}).filter(w => w.owner === 'town').reduce((a, w) => a + w.lvl, 0);
        expect(works1 - works0).toBe(plannedWorks);
        if (plannedWorks) expect(Object.keys(town.market.works).some(id => SettlementMarket.works(town, id).owner === 'town')).toBe(true);
        const m = TownMarks.marks(town, 'bequest')[0];
        expect(m.works.length).toBe(b.done.length);
    }, 120000);

    it('no will: the crown takes it, and spends a share of it in the town as a royal grant', () => {
        const { world, player, town, crown } = setup(74);
        player.gold = 10000;
        const t0 = crown.treasury;
        const before = coin(world, player);
        const rec = EstateSettlement.settle(player, world, { cause: 'old age' });
        expect(coin(world, player)).toBeCloseTo(before, 1);
        expect(rec.toCrown).toBeCloseTo(10000, 1);
        const share = EstateSettlement.config().grant.share;
        expect(rec.grant.amount).toBeCloseTo(10000 * share, 1);
        expect(crown.treasury).toBeCloseTo(t0 + 10000 - rec.grant.amount, 1);
        expect(town.bequest.fund).toBeCloseTo(rec.grant.amount, 1);
    }, 120000);

    it('a new life buys one back from its holder at its price, and it survives a save', () => {
        const { game, world, player, tile } = setup(75);
        player.gold = 500;
        const tavern = addProp(player, tile, 'tavern');
        EstateSettlement.setWill(player, world, [{ kind: 'crown', name: 'the crown', pct: 100 }]);
        Afterlife.begin(player, world, 'a fever');
        expect(tavern.held).toBeTruthy();

        // Saved and loaded: the building, its holder and the town's trust come back
        const back = roundTrip(game);
        const t2 = back.world.getTile(tile.q, tile.r);
        expect(t2.heldProperties.length).toBe(1);
        expect(t2.heldProperties[0].held.holder).toEqual(tavern.held.holder);
        if (tile.settlement.bequest) expect(t2.settlement.bequest.fund).toBeCloseTo(tile.settlement.bequest.fund, 1);

        const cand = Afterlife.candidates(world)[0];
        const res = Afterlife.becomeStranger(player, world, cand);
        expect(res.success).toBe(true);
        expect(res.player.origin.estate.properties.length).toBe(1);
        const np = res.player;
        np.gold = 5000;
        // (a realm that lets only its subjects hold land: sworn to it)
        np.allegiance = tile.settlement.kingdom;
        const price = HeldProperties.near(world, tile.settlement).find(v => v.type === 'tavern').price;
        const holder = tavern.held.holder;
        const hp0 = HeldProperties.purseOf(world, holder);
        const before = coin(world, np);
        const out = HeldProperties.buyBack(world, np, tile.q, tile.r, 'tavern');
        expect(out.reason || 'bought').toBe('bought');
        expect(coin(world, np)).toBeCloseTo(before, 1);
        expect(np.gold).toBeCloseTo(5000 - price, 1);
        expect(HeldProperties.purseOf(world, holder)).toBeCloseTo(hp0 + price, 1);
        expect(tile.playerProperties).toContain(tavern);
        expect(np.properties.some(p => p.type === 'tavern')).toBe(true);
        expect(tavern.held).toBeUndefined();
        expect(tile.heldProperties).toBeUndefined();
    }, 240000);

    it('a will survives a save', () => {
        const { game, world, player, town } = setup(76);
        EstateSettlement.setWill(player, world, [{ kind: 'town', q: town.q, r: town.r, name: town.name, pct: 60 }, { kind: 'crown', name: 'the crown', pct: 40 }]);
        const back = roundTrip(game);
        expect(EstateSettlement.will(back.player).map(x => x.kind)).toEqual(['town', 'crown']);
    }, 120000);
});
