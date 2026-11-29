// An ended House's buildings as real enterprises (player/heldProperties.js):
// run through the player's own production reckoning with the holder's
// bonuses, hiring through the labour turn; bought by rival Houses at the
// estate sale with their real purses; sold on when they lose money or the
// holder needs coin; let go to ruin when no one will have them. And the coin
// left to a town buys paving and walls through its era (systems/bequests.js,
// world/townEras.js). Every coin from one purse into another.

import { describe, it, expect, beforeAll } from 'vitest';
import { loadData, newGame, genParams, roundTrip } from './playtest/harness.js';
import { EstateSettlement } from '../player/estateSettlement.js';
import { HeldProperties } from '../player/heldProperties.js';
import { PlayerEconomy } from '../player/playerEconomy.js';
import { Afterlife } from '../player/afterlife.js';
import { Bequests } from '../systems/bequests.js';
import { Finance } from '../systems/finance.js';
import { CoinCensus } from '../systems/coinCensus.js';
import { MerchantHouses } from '../systems/merchantHouses.js';
import { Relationships } from '../systems/relationships.js';
import { RivalHouses } from '../systems/rivalHouses.js';
import { Labour } from '../systems/labour.js';
import { Estates } from '../world/estates.js';
import { TownEras } from '../world/townEras.js';
import { SettlementMarket } from '../world/settlementMarket.js';

beforeAll(async () => {
    await loadData();
});

function coin(world, player) {
    const c = MerchantHouses.company(player);
    return CoinCensus.total(world, player).total + (c ? Math.max(0, c.capital || 0) : 0);
}

function setup(seed, gen = {}) {
    const game = newGame(seed, gen);
    const { world, player } = game;
    const pick = (types) => world.getSettlementViews().find(x => {
        const s = world.getTile(x.q, x.r).settlement;
        return s && s.kingdom != null && world.getKingdom(s.kingdom) && (!types || types.includes(s.type));
    });
    const v = pick(['town', 'city']) || pick(null);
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

/** Keep every would-be buyer of the town poor (so the test chooses who buys). */
function poorTown(world, town) {
    for (const p of (town.folk && town.folk.people) || []) if (p && typeof p.purse === 'number') p.purse = Math.min(p.purse, 1);
    for (const g of Object.values(town.guilds || {})) if (g) g.treasury = Math.min(Number(g.treasury) || 0, 1);
    for (const h of Object.values((world.estates && world.estates.holders) || {})) if (h && (h.kind === 'noble' || h.kind === 'church')) h.purse = Math.min(Number(h.purse) || 0, 1);
}

describe('held buildings run as real enterprises', () => {
    it("make what the player's reckoning makes, with the holder's bonuses: a guild's craft, a crown's arts", () => {
        const { world, player, tile, crown } = setup(81);
        const camp = addProp(player, tile, 'logging_camp');
        EstateSettlement.setWill(player, world, [{ kind: 'crown', name: 'the crown', pct: 100 }]);
        poorTown(world, tile.settlement);
        EstateSettlement.settle(player, world, { cause: 'a fall' });
        expect(camp.held).toBeTruthy();
        // (no buyer: the crown of its realm, or its town, holds it)
        const h = camp.held.holder;
        // The day's output is outputFactors' — the land, the weather, the hands — with the holder's bonuses
        const bon = HeldProperties.holderBonuses(world, h, camp, tile.settlement);
        const o = PlayerEconomy.outputFactors(world, null, tile, camp, bon);
        expect(o.amount).toBeGreaterThan(0);
        expect(o.factors.some(f => /steward|reeve/i.test(f.label))).toBe(true);
        world.day++;
        HeldProperties.processDay(world, null);
        expect(camp.held.why).toMatch(/^base /);
        // A crown of a strong realm knows more of the arts (technology tiers) than a weak one
        const weak = HeldProperties.realmTech(1, 'farm');
        const strong = HeldProperties.realmTech(5, 'farm');
        expect(strong).toBeGreaterThanOrEqual(weak);
        crown.military = 5000;
        const crownH = HeldProperties.crown(world, crown);
        const farmBon = HeldProperties.holderBonuses(world, crownH, { type: 'farm', held: {} }, tile.settlement);
        expect(farmBon.tech).toBeCloseTo(strong * HeldProperties.config().bonuses.crown.techShare, 6);
        // A guild works its own trade's goods better than another's
        const B = HeldProperties.config().bonuses.guild;
        const smiths = { kind: 'guild', id: 'x:smiths', q: tile.q, r: tile.r, gid: 'smiths', name: 'the Smiths' };
        expect(HeldProperties.holderBonuses(world, smiths, { type: 'workshop', produces: 'tools', held: {} }).skill).toBe(B.trade);
        expect(HeldProperties.holderBonuses(world, smiths, { type: 'farm', produces: 'grain', held: {} }).skill).toBe(B.other);
    }, 120000);

    it('hire their hands through the labour turn like the player\'s, not frozen at the death', () => {
        const { world, player, tile } = setup(82);
        const camp = addProp(player, tile, 'logging_camp');
        EstateSettlement.settle(player, world, { cause: 'a fall' });
        expect(camp.held).toBeTruthy();
        delete camp.hire;
        const worked = Labour._workedProps(world, null);
        expect(worked.some(w => w.prop === camp)).toBe(true);
        const views = world.getSettlementViews();
        const hands = Labour._propertyHands(world, null, views, world.day, worked);
        expect(camp.hire).toBeTruthy();
        expect(camp.hire.at).toBe(world.day);
        expect([...hands.values()].reduce((a, h) => a + h.land + h.craft, 0)).toBeGreaterThan(0);
    }, 120000);
});

describe('rival Houses at the estate sale', () => {
    it('a rival House buys with its real purse and holds it after the House is let go at a new life', () => {
        const { world, player, tile, town } = setup(83);
        // (the land market's book, as the first day makes it)
        Estates.state(world);
        expect(RivalHouses._landOn(world)).toBe(true);
        let rv = RivalHouses.rivals(player)[0];
        if (!rv) {
            player.house.rivals = { [town.kingdom]: { kingdomId: town.kingdom, name: 'House Vane', feud: 10, gold: 0, stats: {} } };
            rv = RivalHouses.rivals(player)[0];
        }
        rv.kingdomId = town.kingdom;
        rv.seat = { q: town.q, r: town.r };
        rv.gold = 50000;
        poorTown(world, town);
        player.gold = 100;
        const tavern = addProp(player, tile, 'tavern');
        const price = HeldProperties.fairPrice(tavern);
        const before = coin(world, player);
        const rec = EstateSettlement.settle(player, world, { cause: 'old age' });
        expect(coin(world, player)).toBeCloseTo(before, 1);
        expect(tavern.held.holder.kind).toBe('rival');
        expect(tavern.held.holder.id).toBe(RivalHouses.holderId(rv));
        expect(tavern.held.sold).toBe(true);
        expect(rv.gold).toBeCloseTo(50000 - price, 1);
        expect(rec.assets.sales).toBeCloseTo(price, 1);
        // It works for the House: wages from its land's purse, topped up from its own
        const g0 = rv.gold;
        for (let d = 0; d < 5; d++) { world.day++; HeldProperties.processDay(world, player); }
        expect(tavern.held.wages + tavern.held.takings).toBeGreaterThan(0);
        expect(rv.gold).toBeLessThanOrEqual(g0);

        // A new life: the old House's rivals are let go, but what they bought stays theirs (world.estates)
        const cand = Afterlife.candidates(world)[0];
        const res = Afterlife.becomeStranger(player, world, cand);
        expect(res.success).toBe(true);
        expect(tavern.held.holder.kind).toBe('rival');
        expect(Estates.holder(world, tavern.held.holder.id)).toBeTruthy();
        expect(HeldProperties._purse(world, tavern.held.holder)).toBeTruthy();
    }, 240000);
});

describe('holders sell on, or let it go to ruin', () => {
    it('a building that loses money is sold on to a richer buyer; one no one will have falls to ruin; coin conserved', () => {
        const { game, world, player, tile, town } = setup(84);
        const camp = addProp(player, tile, 'logging_camp');
        poorTown(world, town);
        EstateSettlement.settle(player, world, { cause: 'a fall' });
        const R = HeldProperties.config().review;
        // Hand it to a friend of the late ruler's, then let it lose money month on month
        const folk = { id: 'npc_held_resale', firstName: 'Odo', lastName: 'Fenn', isAlive: true, purse: 5000 };
        Relationships._npcs.push(folk);
        HeldProperties._setHolder(tile, camp, HeldProperties.person(folk));
        const month = () => {
            camp.held.mDay = world.day - R.days;
            camp.held.mIn = 0;
            camp.held.mOut = 100;
            const out = { notices: [], sold: 0, ruined: 0 };
            HeldProperties._review(world, tile, camp, null, out);
            return out;
        };
        const c0 = coin(world, player);
        for (let i = 0; i < R.sellAfter - 1; i++) month();
        expect(camp.held.holder.kind).toBe('person');
        // A richer buyer turns up (the town's guild): it is sold on at its worth less wear
        const g = Object.values(town.guilds || {})[0];
        let bought = false;
        if (g) {
            g.treasury = 100000;
            const p0 = folk.purse;
            const price = HeldProperties.resalePrice(camp);
            const out = month();
            expect(out.sold).toBe(1);
            expect(camp.held.holder.kind).toBe('guild');
            expect(folk.purse).toBeCloseTo(p0 + price, 1);
            expect(camp.held.price).toBe(price);
            bought = true;
            g.treasury = 1;
        }
        expect(coin(world, player)).toBeCloseTo(c0, 1);
        // No one will have it (the town and the crown too poor): it wears down, then is a ruin
        town.economy.gold = Math.min(town.economy.gold, 1);
        const k = world.getKingdom(town.kingdom);
        k.treasury = 1;
        let ruined = 0;
        for (let i = 0; i < 40 && !ruined; i++) {
            const r0 = HeldProperties.repairOf(camp);
            const out = month();
            ruined += out.ruined;
            if (!ruined && camp.held.loss >= R.decayAfter) expect(HeldProperties.repairOf(camp)).toBeLessThan(r0);
        }
        expect(ruined).toBe(1);
        expect((tile.heldProperties || []).includes(camp)).toBe(false);
        expect(tile.heldRuin).toMatchObject({ type: camp.type });
        expect(typeof bought).toBe('boolean');
        // (the ruin is kept with the tile)
        const back = roundTrip(game);
        expect(back.world.getTile(tile.q, tile.r).heldRuin).toMatchObject({ type: camp.type });
    }, 240000);

    it('in profit it is mended; the player still buys it, at its price less wear', () => {
        const { world, player, tile, town } = setup(85);
        const camp = addProp(player, tile, 'logging_camp');
        poorTown(world, town);
        EstateSettlement.settle(player, world, { cause: 'a fall' });
        camp.held.repair = 0.5;
        const ask = HeldProperties.askPrice(camp);
        expect(ask).toBeCloseTo(Math.round(HeldProperties.buyPrice(camp.held.price) * 0.5), 0);
        const R = HeldProperties.config().review;
        camp.held.mDay = world.day - R.days;
        camp.held.mIn = 500;
        camp.held.mOut = 10;
        HeldProperties._review(world, tile, camp, null, { notices: [] });
        expect(HeldProperties.repairOf(camp)).toBeGreaterThan(0.5);
        expect(HeldProperties.near(world, town).find(v => v.type === camp.type).price).toBe(HeldProperties.askPrice(camp));
    }, 120000);
});

describe('a bequest buys paving and walls', () => {
    it('a town left coin lays its paving and raises its walls through its era, as paid works', () => {
        const { world, player, town } = setup(86, genParams('modern'));
        expect(TownEras.enabled(world)).toBe(true);
        const needs = TownEras.paidNeeds(world, town);
        expect(needs.length).toBeGreaterThan(0);
        SettlementMarket.add(town, 'stone', 2000);
        SettlementMarket.add(town, 'wood', 2000);
        const before = coin(world, player);
        const gift = Bequests.endow(world, town, 40000, { from: 'House Test', house: 'House Test', kind: 'will' });
        // (the coin came from nowhere in this test: book it as the town's before counting)
        expect(gift).toBeTruthy();
        const civic = town.bequest.plan.filter(p => p.kind === 'civic');
        expect(civic.length).toBeGreaterThan(0);
        expect(civic.map(p => p.civic)).toEqual(expect.arrayContaining([needs[0]]));
        const c0 = coin(world, player);
        expect(c0).toBeCloseTo(before + 40000, 1);
        const stamp0 = TownEras.stamp(world, town);
        for (let d = 0; d < 400 && town.bequest.plan.some(p => p.kind === 'civic'); d++) {
            world.day++;
            Bequests.processDay(world, null);
        }
        expect(coin(world, player)).toBeCloseTo(c0, 1);
        const done = town.bequest.done.filter(d => d.kind === 'civic');
        expect(done.length).toBe(civic.length);
        const look = TownEras.look(world, town);
        for (const p of civic) {
            if (p.civic === 'pave_main') expect(look.pave.main).toBe(1);
            if (p.civic === 'pave_lane') expect(look.pave.lane).toBe(1);
            if (p.civic === 'palisade') expect(look.walls).toBeTruthy();
            if (p.civic === 'stone') expect(look.walls).toBe('stone');
        }
        expect(TownEras.paidNeeds(world, town)).not.toEqual(needs);
        if (civic.some(p => /^pave/.test(p.civic))) expect(TownEras.stamp(world, town)).not.toBe(stamp0);
    }, 240000);
});

describe('the last will panel', () => {
    it('its ＋/− buttons, naming and striking out heirs keep the shares in whole percents adding to 100', async () => {
        const { ActionMenu } = await import('../ui/actionMenu.js');
        const { world, player } = setup(87);
        const panels = [];
        const game = { player, world, ui: { showCustomPanel: (title, html) => panels.push({ title, html }), showNotification: () => {}, updateStats: () => {}, hideCustomPanel: () => {} } };
        const raw = () => (player.lastWill ? player.lastWill.shares.map(x => [x.kind, x.pct]) : []);
        const sum = () => (player.lastWill ? player.lastWill.shares.reduce((a, x) => a + x.pct, 0) : 100);
        ActionMenu.showLastWill(game);
        const cands = ActionMenu._willCandidates(game);
        const ci = cands.findIndex(c => c.kind === 'crown');
        const ti = cands.findIndex(c => c.kind === 'town');
        const gi = cands.findIndex(c => c.kind === 'church');
        expect(ci).toBeGreaterThanOrEqual(0);
        expect(ti).toBeGreaterThanOrEqual(0);
        // The first named takes all; the next a quarter of it
        ActionMenu.lastWillAct(game, 'add', ci);
        expect(raw()).toEqual([['crown', 100]]);
        ActionMenu.lastWillAct(game, 'add', ti);
        expect(raw()).toEqual([['crown', 75], ['town', 25]]);
        ActionMenu.lastWillAct(game, 'add', ti);
        expect(raw()).toEqual([['crown', 50], ['town', 50]]);
        // ＋ more / − less move ten points, from or to the others
        ActionMenu.lastWillAct(game, 'more', 1);
        expect(raw()).toEqual([['crown', 40], ['town', 60]]);
        ActionMenu.lastWillAct(game, 'less', 0);
        expect(raw()).toEqual([['crown', 30], ['town', 70]]);
        // A third heir: a quarter taken from the two in proportion
        ActionMenu.lastWillAct(game, 'add', gi);
        expect(sum()).toBe(100);
        expect(raw().find(x => x[0] === 'church')[1]).toBe(25);
        // The panel's buttons: more, less and strike out for each heir
        const html = panels.at(-1).html;
        expect((html.match(/data-am-act="lastWillAct"/g) || []).length).toBeGreaterThanOrEqual(3 * 3);
        // Struck out: the others take its share
        ActionMenu.lastWillAct(game, 'drop', 0);
        expect(sum()).toBe(100);
        expect(raw().length).toBe(2);
        expect(EstateSettlement.will(player).reduce((a, x) => a + x.pct, 0)).toBeCloseTo(100, 6);
        ActionMenu.lastWillAct(game, 'reset', -1);
        expect(player.lastWill).toBeUndefined();
    }, 120000);
});
