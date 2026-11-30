// Inn guests (systems/innGuests.js): lodgers on a house's register with a room
// planned at booking, a chest of luggage stocked from the town's own market,
// asleep behind their door at night (knock, pick: they are heard of, not seen),
// who come back to the same room; a sleeper is no witness to a theft; a robbed
// guest raises the hue and cry and the keeper bars the thief. Run on a real
// generated world and a planned inn interior (as roomLocks.test.js).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { Utils } from '../core/utils.js';
import { DataLoader } from '../core/dataLoader.js';
import { Hospitality } from '../systems/hospitality.js';
import { RoomLocks } from '../systems/roomLocks.js';
import { InnGuests } from '../systems/innGuests.js';
import { Containers } from '../systems/containers.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { InnerMap } from '../world/innerMap.js';
import { containerContext, theftScene } from '../ui/objectActions/contents.js';
import { loadData, newGame } from './playtest/harness.js';

let game, town, house, baseCfg;
beforeAll(async () => {
    await loadData();
    game = newGame(4242);
    const { world } = game;
    town = world.getSettlementViews().find(s => Hospitality.townHouses(world, s.q, s.r).some(h => h.kind === 'inn'));
    house = Hospitality.townHouses(game.world, town.q, town.r).find(h => h.kind === 'inn');
    baseCfg = JSON.parse(JSON.stringify(DataLoader._gamedata.innGuests));
}, 60000);

beforeEach(() => {
    const { world, player } = game;
    DataLoader._gamedata.innGuests = JSON.parse(JSON.stringify(baseCfg));
    world.day = 40;
    world.innGuests = null;
    player.gold = 5000;
    player.lodging = null;
    player._restTypeOverride = null;
    player.pickedDoors = {};
    player.innBans = {};
    player.financeToday = { income: {}, expenses: {} };
    InnerMap.timeOfDay = 14;
});
afterEach(() => {
    vi.restoreAllMocks();
    if (InnerMap._insideBuilding) InnerMap.exitBuilding(game);
});

function enterInn() {
    InnerMap.active = true;
    InnerMap._insideBuilding = null;
    InnerMap.currentWorldTile = { q: town.q, r: town.r };
    InnerMap._currentWorldTileRef = game.world.getTile(town.q, town.r);
    InnerMap.tiles = [[{ q: 0, r: 0, subTerrain: { passable: true } }]];
    InnerMap.width = 1; InnerMap.height = 1;
    InnerMap.npcs = []; InnerMap.buildings = []; InnerMap.roads = [];
    InnerMap._interiorCache = {};
    const b = { type: 'inn', name: house.name, q: 21, r: 13, establishmentId: house.id, ownerName: house.keeper, ownerTitle: 'Innkeeper' };
    expect(InnerMap.enterBuilding(b, game)).toBe(true);
    return b;
}

const rooms = () => Hospitality.state(game.world).houses[house.id].rooms;
const guest = (n, name = `Guest ${n}`) => ({ key: `g${n}|${name}`, name });

describe('booking: a room planned for each guest', () => {
    it('every lodger takes a slot no other holds that night; the player\'s booking is planned the same way', () => {
        const { world, player } = game;
        const slots = [];
        for (let n = 1; n <= 3; n++) slots.push(InnGuests.book(world, house.id, guest(n), 40, rooms(), { q: town.q, r: town.r, name: house.name }).slot);
        const res = Hospitality.book(world, player, house.id, 'private');
        expect(res.ok).toBe(true);
        expect(res.text).toMatch(/Your room is No\. \d+/);
        slots.push(player.lodging.slot);
        expect(new Set(slots).size).toBe(4);
        expect(player.lodging.plan).toBe(player.lodging.slot + 1);
        expect(InnGuests.tonight(world, house.id, 40).length).toBe(4);
    });

    it('a guest comes back the next night to the same room and chest while it is free', () => {
        const { world } = game;
        const a = InnGuests.book(world, house.id, guest(1), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        const slot = a.slot;
        const b = InnGuests.book(world, house.id, guest(1), 41, rooms());
        expect(b).toBe(a);
        expect(b.slot).toBe(slot);
        expect(b.nights).toBe(2);
        expect(InnGuests.here(world, house.id, a.key, 41)).toBe(true);
        expect(InnGuests.here(world, house.id, a.key, 40)).toBe(false);
    });

    it('a full house puts the next guest in a bunk (no room), never over another\'s room', () => {
        const { world } = game;
        const n = rooms();
        const got = [];
        for (let i = 0; i < n + 2; i++) got.push(InnGuests.book(world, house.id, guest(i), 40, n).slot);
        expect(got.filter(s => s == null).length).toBe(2);
        expect(new Set(got.filter(s => s != null)).size).toBe(n);
    });

    it('the pilgrims thicken near a holy site', () => {
        const { world } = game;
        let plain = 0, holy = 0;
        for (let i = 0; i < 300; i++) {
            if (InnGuests.kindOf(world, `k${i}`, false) === 'pilgrim') plain++;
            if (InnGuests.kindOf(world, `k${i}`, true) === 'pilgrim') holy++;
        }
        expect(holy).toBeGreaterThan(plain * 2);
    });
});

describe('behind the door', () => {
    it('a lodger of the register is behind their numbered door, asleep at night and up by day; your own room is not theirs', () => {
        const { world, player } = game;
        InnGuests.book(world, house.id, guest(1, 'Odo the Mercer'), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        Hospitality.book(world, player, house.id, 'private');
        enterInn();
        const lay = InnerMap.guestLayout();
        const door = lay.get('g1|Odo the Mercer');
        const mine = InnerMap.yourGuestRoom();
        expect(door).toBeTruthy();
        expect(door.key).not.toBe(mine.key);
        expect(lay.get('player').key).toBe(mine.key);
        InnerMap.timeOfDay = 23;
        expect(InnerMap.guestRoomLodgers(door)).toEqual([expect.objectContaining({ name: 'Odo the Mercer', asleep: true })]);
        InnerMap.timeOfDay = 15;
        expect(InnerMap.guestRoomLodgers(door)[0].asleep).toBe(false);
        // (nothing behind your own door but you)
        expect(InnerMap.guestRoomLodgers(lay.get('player'))).toEqual([]);
    });

    it('knocking at a sleeper\'s door wakes no one; a guest up answers', () => {
        const { world } = game;
        InnGuests.book(world, house.id, guest(1, 'Odo the Mercer'), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        enterInn();
        const door = InnerMap.guestLayout().get('g1|Odo the Mercer');
        InnerMap.timeOfDay = 23;
        const asleep = RoomLocks.knock(game.player, world, door, InnerMap.guestRoomLodgers(door));
        expect(asleep.answered).toBe(false);
        expect(asleep.text).toMatch(/sleeps on/);
        InnerMap.timeOfDay = 15;
        const up = RoomLocks.knock(game.player, world, door, InnerMap.guestRoomLodgers(door));
        expect(up.answered).toBe(true);
    });

    it('the planned room is the one the key opens (a clash of the doors probes on, never doubles up)', () => {
        const { world, player } = game;
        for (let n = 1; n <= 3; n++) InnGuests.book(world, house.id, guest(n), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        Hospitality.book(world, player, house.id, 'private');
        enterInn();
        const lay = InnerMap.guestLayout();
        const keys = [...lay.values()].map(d => d.key);
        expect(new Set(keys).size).toBe(keys.length);
        expect(player.lodging.room.key).toBe(lay.get('player').key);
    });
});

describe('luggage, theft and the hue and cry', () => {
    function stockTraveller() {
        DataLoader._gamedata.innGuests.chests.traveler = [['bread', 1, 3, 3]];
        const { world } = game;
        const e = InnGuests.book(world, house.id, guest(1, 'Odo the Mercer'), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        e.kind = 'traveler';
        enterInn();
        const door = InnerMap.guestLayout().get(e.key);
        if (door.floor > 0) { InnerMap._floor = door.floor; InnerMap.tiles = InnerMap._floorInterior(door.floor).tiles; }
        const tile = InnerMap.tiles.flat().find(t => t && t._roomId === door.roomId && t._furniture && t._furniture.type === 'chest');
        return { e, door, tile };
    }

    it('a guest\'s chest is theirs alone: keyed by the guest, stocked from the town\'s own market', () => {
        const { world, player } = game;
        const { e, tile } = stockTraveller();
        expect(tile).toBeTruthy();
        InnerMap.timeOfDay = 23;
        const ctx = containerContext(game, 'chest', tile.q, tile.r);
        expect(ctx.guest).toEqual(expect.objectContaining({ key: e.key, kind: 'traveler', houseId: house.id }));
        expect(Containers.key(ctx)).toContain(`|g:${e.key}`);
        const s = world.getTile(town.q, town.r).settlement;
        SettlementMarket.ensure(s);
        const before = SettlementMarket.available(s, 'bread');
        const stock = Containers.contents(player, world, ctx);
        const have = stock.bread || 0;
        expect(have).toBeGreaterThanOrEqual(0);
        expect(SettlementMarket.available(s, 'bread')).toBeLessThanOrEqual(before);
        expect(have).toBeLessThanOrEqual(3);
    });

    it('a sleeper is no witness to a theft; a guest awake in the room is', () => {
        const { tile } = stockTraveller();
        const pq = InnerMap.playerInnerQ, pr = InnerMap.playerInnerR;
        InnerMap.npcs = [
            { q: pq + 1, r: pr, state: 'idle', type: 'traveler', name: 'Sleeper', _asleep: { q: pq + 1, r: pr } },
            { q: pq, r: pr + 1, state: 'idle', type: 'villager', name: 'Awake' },
        ];
        const scene = theftScene(game, { building: { type: 'inn' }, floor: 0 });
        expect(scene.sleepers).toBe(1);
        expect(scene.near.map(n => n.name)).toEqual(['Awake']);
        void tile;
    });

    it('robbing a guest\'s chest raises the cry at dawn: the keeper bars you; the register keeps the name', () => {
        const { world, player } = game;
        const { e } = stockTraveller();
        Hospitality.book(world, player, house.id, 'private');
        expect(InnGuests.noteRobbed(world, house.id, e.key, 40, 'player')).toBe(true);
        // (nothing before the dawn)
        expect(InnGuests.processDay(world, player).notices).toEqual([]);
        world.day = 41;
        const out = InnGuests.processDay(world, player);
        expect(out.notices.some(n => n.title === 'Hue and Cry')).toBe(true);
        expect(RoomLocks.bannedUntil(player, world, house.id)).toBeGreaterThan(41);
        expect(InnGuests.isBarred(world, house.id, 'player', 42)).toBeTruthy();
        expect(e.cried).toBe(true);
        // not twice
        world.day = 42;
        expect(InnGuests.processDay(world, player).notices).toEqual([]);
    });

    it('a theft of a stranger far away is cried at no one in particular', () => {
        const { world, player } = game;
        const { e } = stockTraveller();
        player.lodging = null;
        player.q = town.q + 20; player.r = town.r + 20;
        InnGuests.noteRobbed(world, house.id, e.key, 40, 'player');
        world.day = 41;
        InnGuests.processDay(world, player);
        expect(player.innBans[house.id]).toBeUndefined();
    });

    it('being heard at a room\'s door is written in the keeper\'s register of troublemakers', () => {
        const { world, player } = game;
        InnGuests.book(world, house.id, guest(1), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        enterInn();
        const door = InnerMap._guestDoors.find(d => d.kind === 'guest');
        vi.spyOn(Utils, 'random').mockReturnValue(0);
        const ctx = { ...InnerMap.guestDoorCtx(door), kingdom: null, worldQ: town.q, worldR: town.r, keeper: house.keeper, occupants: [] };
        RoomLocks._caught(player, world, ctx, { name: 'Sturdy' }, 'at the door');
        const v = InnGuests.view(world, house.id, 40);
        expect(v.trouble.length).toBe(1);
        expect(v.trouble[0].name).toBe('player');
        expect(InnGuests.isBarred(world, house.id, 'player')).toBeGreaterThan(40);
    });
});

describe('the day, and the register in a save', () => {
    it('old guests are dropped from the register and their chests with them', () => {
        const { world } = game;
        const e = InnGuests.book(world, house.id, guest(1), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        const s = world.getTile(town.q, town.r).settlement;
        s.larders = { chestkey: { stock: { bread: 2 } } };
        InnGuests.rememberChest(world, house.id, e.key, 'chestkey');
        world.day = 40 + 30;
        InnGuests.processDay(world, null);
        // (a weekly sweep: world.day 70 is 7 x 10)
        expect(InnGuests.entry(world, house.id, e.key)).toBe(null);
        expect(s.larders.chestkey).toBeUndefined();
    });

    it('the register round-trips through a save', () => {
        const { world } = game;
        const e = InnGuests.book(world, house.id, guest(1, 'Odo'), 40, rooms(), { q: town.q, r: town.r, name: house.name });
        InnGuests.troublemaker(world, house.id, 'player', 'a door', 10);
        const saved = JSON.parse(JSON.stringify(InnGuests.serialize(world)));
        world.innGuests = null;
        InnGuests.restore(saved, world);
        expect(InnGuests.entry(world, house.id, e.key).name).toBe('Odo');
        expect(InnGuests.entry(world, house.id, e.key).slot).toBe(e.slot);
        expect(InnGuests.view(world, house.id, 40).trouble.length).toBe(1);
    });

    it('a traveller who pays for a bed goes on the register; the coin goes from the town to the keeper', () => {
        const { world } = game;
        const s = world.getTile(town.q, town.r).settlement;
        const bldg = { type: 'inn', name: house.name, q: 21, r: 13, establishmentId: house.id, ownerName: house.keeper };
        const npc = { type: 'traveler', id: 777, uid: 777, name: 'Wat', fullName: 'Wat Fenner', _home: bldg, _purse: 40 };
        InnerMap._townWorkCtx = { world };
        InnerMap.worldDay = 40;
        InnerMap.timeOfDay = 20;
        InnerMap.currentWorldTile = { q: town.q, r: town.r };
        const house0 = Hospitality.state(world).houses[house.id];
        const cash0 = house0.cash;
        const purse0 = Economy.townPurse(s);
        InnerMap._townEntered(npc, bldg);
        const e = InnGuests.entry(world, house.id, InnerMap.lodgerKey(npc));
        expect(e).toBeTruthy();
        expect(e.last).toBe(40);
        expect(e.slot).not.toBe(null);
        const paid = (Hospitality.state(world).houses[house.id].cash - cash0);
        // what the house took is what left the traveller's purse (and the town's, since a traveller carries no purse the world does not keep)
        expect(paid).toBeGreaterThanOrEqual(0);
        expect(npc._purse).toBeCloseTo(40 - paid, 5);
        expect(Economy.townPurse(s)).toBeCloseTo(purse0 - paid, 5);
        InnerMap._townWorkCtx = null;
    });
});
