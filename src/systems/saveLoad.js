// ============================================
// SAVE/LOAD — Game state persistence
// ============================================

import { SaveCodec } from '../core/saveCodec.js';
import { SaveStore } from '../core/saveStore.js';
import { Characters } from '../world/characters.js';
import { Dawn } from '../world/dawn.js';
import { Barter } from '../world/barter.js';
import { House } from './house.js';
import { CadetBranches } from './cadetBranches.js';
import { Titles } from './titles.js';
import { Espionage } from './espionage.js';
import { Festivals } from './festivals.js';
import { Councils } from './councils.js';
import { BountyHunting } from './bountyHunting.js';
import { Gossip } from './gossip.js';
import { Ships } from './ships.js';
import { Traits } from './traits.js';
import { Upbringing } from './upbringing.js';
import { Legacy } from './legacy.js';
import { Petitions } from './petitions.js';
import { Companions } from './companions.js';
import { Delves } from './delves.js';
import { Ailments } from './ailments.js';
import { Underworld } from './underworld.js';
import { Throne } from './throne.js';
import { Difficulty } from '../core/difficulty.js';
import { PlayerInventory } from '../core/inventory.js';
import { Kingship } from './kingship.js';
import { Holdings } from './holdings.js';
import { Rivals } from './rivals.js';
import { Whispers } from './whispers.js';
import { Devotion } from './devotion.js';
import { SoulPact } from './soulPact.js';
import { Books } from './books.js';
import { Literacy } from './literacy.js';
import { Feasts } from './feasts.js';
import { Fame } from './fame.js';
import { CourtLetters } from './courtLetters.js';
import { Regency } from './regency.js';
import { Abdication } from './abdication.js';
import { Coalitions } from './coalitions.js';
import { RivalAgents } from './rivalAgents.js';
import { Nemesis } from './nemesis.js';
import { Bonds } from './bonds.js';
import { Wanted } from './wanted.js';
import { HouseQuests } from './houseQuests.js';
import { Mail } from './mail.js';
import { Couriers } from './couriers.js';
import { Hospitality } from './hospitality.js';
import { InnGuests } from './innGuests.js';
import { ChurchDepth } from './churchDepth.js';
import { RiverDrift } from './riverDrift.js';
import { GroundGoods } from './groundGoods.js';
import { FishTraps } from './fishTraps.js';
import { Ecology } from '../world/ecology.js';
import { HandBuilding } from '../world/handBuilding.js';
import { RiverLife } from './riverLife.js';
import { LlmProse } from './llmProse.js';
import { Crises } from './crises.js';
import { RealmUnions } from './realmUnions.js';
import { BloodFeuds } from './bloodFeuds.js';
// The law of fratricide, the Cadaver Synod's tombs, Houses wiped from the world (systems/fratricide.js, cadaverSynod.js, damnatio.js)
import { Fratricide } from './fratricide.js';
import { CadaverSynod } from './cadaverSynod.js';
import { Damnatio } from './damnatio.js';
import { HolyWars } from './holyWars.js';
import { Inquisition } from './inquisition.js';
import { LastCrisis } from './lastCrisis.js';
import { Executions } from './executions.js';
import { Gibbets } from './gibbets.js';
import { PenalLabour } from './penalLabour.js';
import { SeaWrecks } from './seaWrecks.js';
import { LostHoards } from '../world/lostHoards.js';
import { NavyHands } from './navyHands.js';
import { TownPoor } from './townPoor.js';
import { Flaying } from './flaying.js';
import { Immurement } from './immurement.js';
import { PeasantRevolts } from './peasantRevolts.js';
import { GreatWorks } from './greatWorks.js';
import { NamedLegacy } from './namedLegacy.js';
import { GeoNames } from '../world/geoNames.js';
import { Climate } from '../world/climate.js';
import { Calamities } from '../world/calamities.js';
import { PriceAnchors } from '../world/priceAnchors.js';
import { RealmTimeline } from './realmTimeline.js';
import { Sagas } from './sagas.js';
import { Sieges } from './sieges.js';
import { Atrocities } from './atrocities.js';
import { WarStakes } from '../world/warStakes.js';
import { HoldingSieges } from './holdingSieges.js';
import { Discovery } from './discovery.js';
import { Heralds } from './heralds.js';
import { OutlawLairs } from './outlawLairs.js';
import { Finance } from './finance.js';
import { Fiscal } from './fiscal.js';
import { MerchantHouses } from './merchantHouses.js';
import { MerchantPrince } from './merchantPrince.js';
import { Guilds } from './guilds.js';
import { PriceKnowledge } from './priceKnowledge.js';
import { PriceNews } from './priceNews.js';
import { EconomyChronicle } from './economyChronicle.js';
import { EconomyIndex } from '../world/economyIndex.js';
import { Fashions } from '../world/fashions.js';
import { Patronage } from './patronage.js';
import { MerchantCaravans } from './merchantCaravans.js';
import { RoadTraffic } from './roadTraffic.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { WorldUnit } from '../world/units.js';
import { Terrain } from '../world/terrain.js';
import { MarketDynamics } from './marketDynamics.js';
import { TradePolicy } from './tradePolicy.js';
import { Mints } from './mints.js';
import { LandMarket } from './landMarket.js';
import { FirstSteps } from './firstSteps.js';
import { Reckoning } from './reckoning.js';
import { Estates } from '../world/estates.js';
import { Engrossing } from './engrossing.js';
import { MoneySupply } from '../world/moneySupply.js';
import { Underwriting } from './underwriting.js';
import { Bills } from './bills.js';
import { Bourse } from './bourse.js';
import { LossBook } from './lossBook.js';
import { Labour } from './labour.js';
import { Migration } from './migration.js';
import { Hinterland } from '../world/hinterland.js';
import { Mineworks } from './mineworks.js';
import { Harvests } from '../world/harvests.js';
import { Harrying } from './harrying.js';
import { Transport } from '../world/transport.js';
import { Infrastructure } from './infrastructure.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Utils } from '../core/utils.js';
import { InteriorRecords } from '../world/interiorRecords.js';

/** Rows of map tiles serialized, or written out as JSON, per step of saveGameSteps. */
const TILE_ROWS_PER_STEP = 12;

export const SaveLoad = {
    SAVE_KEY: 'lord_of_realms_save',
    // Ironman runs keep their one save apart (world.run.ironman, systems/metaLegacy.js):
    // written at each day's end and on quit, never loaded by hand, gone when the run is over
    IRONMAN_KEY: 'lord_of_realms_ironman',
    AUTO_SAVE_INTERVAL: 5, // Auto-save every 5 days

    /** Is this game an Ironman run? */
    isIronman(game) {
        return !!(game && game.world && game.world.run && game.world.run.ironman);
    },

    /** The slot this game saves to. */
    slotKey(game) {
        return SaveLoad.isIronman(game) ? SaveLoad.IRONMAN_KEY : SaveLoad.SAVE_KEY;
    },

    /** Should today's end save the game? Ironman: every day; else every AUTO_SAVE_INTERVAL days. */
    shouldAutoSave(game) {
        if (!game || !game.world) return false;
        if (SaveLoad.isIronman(game)) return !game.world.run.final;
        return SaveLoad.AUTO_SAVE_INTERVAL > 0 && game.world.day % SaveLoad.AUTO_SAVE_INTERVAL === 0;
    },

    /**
     * Save the game to its slot (SaveLoad.slotKey) in the save store (core/saveStore.js:
     * IndexedDB, gzipped). The state is read and serialized at once; the write itself
     * is asynchronous. Resolves { success, timestamp, bytes, rawBytes } or
     * { success: false, error, quota } — it never rejects. opts.now: start the write
     * before returning, uncompressed (leaving the page: ui/game/ironman.js).
     */
    saveGame(game, opts = {}) {
        const steps = SaveLoad.saveGameSteps(game, opts);
        let r = steps.next();
        while (!r.done) r = steps.next();
        return r.value;
    },

    /**
     * saveGame as a generator of steps: the tiles serialized and the JSON written a few
     * rows at a time, a `yield` between (the browser's day turn runs a day's autosave so
     * across frames: ui/game/dayTurn.js). Returns saveGame's promise; the same bytes as
     * saveGame — which drives it to the end at once.
     */
    *saveGameSteps(game, opts = {}) {
        let key, json, info, timestamp;
        try {
            const run = game.world && game.world.run;
            // An Ironman run that is over saves no more (its slot is gone)
            if (run && run.ironman && run.final) return Promise.resolve({ success: false, error: 'This Ironman run is over' });
            const house = game.player && game.player.house;
            // (what changed inside the buildings visited written to the world first: world/innerMap/persistInteriors.js)
            if (typeof game.flushInteriors === 'function') {
                try { game.flushInteriors(); } catch (e) { console.warn('Interiors not flushed before save:', e); }
            }
            const now = Date.now();
            yield;
            const world = yield* SaveLoad.serializeWorldSteps(game.world);
            yield;
            const saveData = {
                version: '1.0',
                timestamp: now,
                // What the save list shows without reading the whole world
                meta: {
                    ironman: !!(run && run.ironman),
                    tainted: !!(run && run.tainted),
                    runId: run ? run.id : null,
                    playerName: game.player ? game.player.name : '',
                    houseName: house ? house.name : '',
                },
                world,
                player: SaveLoad.serializePlayer(game.player),
                notificationLog: game.ui ? game.ui.notificationLog.slice(-200) : [],
            };
            yield;
            json = yield* SaveLoad._jsonSteps(saveData);
            key = SaveLoad.slotKey(game);
            info = SaveLoad._infoOf(saveData, key);
            timestamp = saveData.timestamp;
        } catch (error) {
            console.error('Failed to save game:', error);
            return Promise.resolve({ success: false, error: error.message });
        }
        const write = opts.now
            ? SaveStore.writeNow(key, json, info)
            : SaveStore.write(key, json, info, SaveLoad._ready());
        return write.then(
            (r) => (r && r.success
                ? { success: true, timestamp, bytes: r.bytes, rawBytes: r.rawBytes, encoding: r.encoding }
                : { success: false, error: 'A newer save took its place', superseded: true }),
            (error) => {
                console.error('Failed to save game:', error);
                const quota = SaveStore.isQuotaError(error);
                return { success: false, quota, error: quota ? SaveStore.QUOTA_MESSAGE : (error && error.message) || String(error) };
            },
        );
    },

    /**
     * Load a save (resolves { success, data, timestamp } or { success: false, error }).
     */
    async loadGame(key = SaveLoad.SAVE_KEY) {
        try {
            await SaveLoad._ready();
            let json = await SaveStore.read(key);
            // (an old localStorage save that could not be moved yet)
            if (!json) json = SaveLoad._legacyJson(key);
            if (!json) {
                return { success: false, error: 'No save data found' };
            }

            const saveData = JSON.parse(json);

            return {
                success: true,
                data: saveData,
                timestamp: saveData.timestamp,
            };
        } catch (error) {
            console.error('Failed to load game:', error);
            return { success: false, error: error.message };
        }
    },

    /**
     * Is there a save (in slot `key`, or in either slot)?
     */
    async hasSave(key = null) {
        try {
            const list = await SaveLoad.listSaves();
            if (key) return list.some(s => s.key === key);
            return list.length > 0;
        } catch (err) {
            return false;
        }
    },

    /**
     * Delete a save (resolves once it is gone; a write under way lands first, then goes).
     */
    async deleteSave(key = SaveLoad.SAVE_KEY) {
        try { localStorage.removeItem(key); } catch (err) { /* no old copy */ }
        try { await SaveStore.remove(key); } catch (err) { console.error('Failed to delete save:', err); }
    },

    // ── The save store (core/saveStore.js) and the old localStorage saves ──

    /** The slots saves were kept in under localStorage, before the save store. */
    _legacyKeys() {
        return [SaveLoad.SAVE_KEY, SaveLoad.IRONMAN_KEY];
    },

    _legacyJson(key) {
        try { return (typeof localStorage !== 'undefined' && localStorage) ? localStorage.getItem(key) : null; } catch (err) { return null; }
    },

    /** The save list's entry for a save (parsed save data). */
    _infoOf(saveData, key) {
        const meta = saveData.meta || {};
        const world = saveData.world || {};
        const run = world.run || {};
        const player = saveData.player || {};
        return {
            key,
            ironman: !!(meta.ironman || run.ironman),
            tainted: !!(meta.tainted || run.tainted),
            playerName: meta.playerName || player.name || '',
            houseName: meta.houseName || '',
            timestamp: saveData.timestamp,
            day: world.day,
            season: world.season,
            year: world.year,
            playerGold: player.gold,
            playerRenown: player.renown,
        };
    },

    /** The save store, with any old localStorage saves moved into it first (once per store). */
    _ready() {
        const b = SaveStore.backend();
        if (SaveLoad._readyFor !== b) {
            SaveLoad._readyFor = b;
            SaveLoad._readyPromise = SaveLoad.migrateLegacySaves().catch((err) => {
                console.error('[SaveLoad] moving old saves failed', err);
                return [];
            });
        }
        return SaveLoad._readyPromise;
    },

    /**
     * Move the localStorage saves into the save store: each is written, read back and
     * compared, and only then removed from localStorage. A slot the store already holds
     * a newer save in just drops the old copy. One that cannot be moved (no room, bad
     * JSON) stays where it is and still loads (loadGame, listSaves). Resolves the keys moved.
     */
    async migrateLegacySaves() {
        if (SaveStore.backend().name === 'localStorage') return [];
        let ls = null;
        try { ls = (typeof localStorage !== 'undefined' && localStorage) ? localStorage : null; } catch (err) { ls = null; }
        if (!ls) return [];
        const moved = [];
        for (const key of SaveLoad._legacyKeys()) {
            let json = null;
            try { json = ls.getItem(key); } catch (err) { json = null; }
            if (!json) continue;
            let info;
            try { info = SaveLoad._infoOf(JSON.parse(json), key); } catch (err) { continue; }
            try {
                const kept = (await SaveStore.list()).find(m => m.key === key);
                if (kept && (kept.timestamp || 0) >= (info.timestamp || 0)) {
                    ls.removeItem(key);
                    continue;
                }
                // (straight to the store: queued saves wait for this move, SaveStore.write's gate)
                await SaveStore.putDirect(key, json, info);
                const back = await SaveStore.peek(key);
                if (back === json) {
                    ls.removeItem(key);
                    moved.push(key);
                }
            } catch (err) {
                console.error(`[SaveLoad] could not move the old save '${key}' out of localStorage`, err);
            }
        }
        return moved;
    },

    /**
     * Serialize world state
     */
    serializeWorld(world) {
        return SaveLoad._serializeWorldWith(world, SaveLoad.serializeTiles(world.tiles));
    },

    /** serializeWorld in steps: the tiles a few rows a step (saveGameSteps). */
    *serializeWorldSteps(world) {
        const tiles = [];
        const rows = world.tiles || [];
        for (let r = 0; r < rows.length; r += TILE_ROWS_PER_STEP) {
            for (const row of SaveLoad.serializeTiles(rows.slice(r, r + TILE_ROWS_PER_STEP))) tiles.push(row);
            yield;
        }
        return SaveLoad._serializeWorldWith(world, tiles);
    },

    /**
     * JSON.stringify(saveData) in steps, the same text: the world's entries one by one
     * and its tiles a few rows at a time.
     */
    *_jsonSteps(saveData) {
        const parts = [];
        for (const k of Object.keys(saveData)) {
            const v = saveData[k];
            if (k === 'world' && v && typeof v === 'object' && !Array.isArray(v) && typeof v.toJSON !== 'function') {
                const w = [];
                for (const wk of Object.keys(v)) {
                    const wv = v[wk];
                    if (wk === 'tiles' && Array.isArray(wv)) {
                        const rows = [];
                        for (let r = 0; r < wv.length; r++) {
                            const t = JSON.stringify(wv[r]);
                            rows.push(t === undefined ? 'null' : t);
                            if (r % TILE_ROWS_PER_STEP === TILE_ROWS_PER_STEP - 1) yield;
                        }
                        w.push(`${JSON.stringify(wk)}:[${rows.join(',')}]`);
                        continue;
                    }
                    const t = JSON.stringify(wv);
                    if (t !== undefined) w.push(`${JSON.stringify(wk)}:${t}`);
                }
                parts.push(`${JSON.stringify(k)}:{${w.join(',')}}`);
                yield;
                continue;
            }
            const t = JSON.stringify(v);
            if (t !== undefined) parts.push(`${JSON.stringify(k)}:${t}`);
        }
        return `{${parts.join(',')}}`;
    },

    _serializeWorldWith(world, tiles) {
        return {
            width: world.width,
            height: world.height,
            day: world.day,
            season: world.season,
            year: world.year,
            tiles,
            kingdoms: SaveLoad.serializeKingdoms(world.kingdoms),
            events: world.events,
            activeEvents: world.activeEvents || [],
            warHistory: world.warHistory || [],
            warHistorySeq: world.warHistorySeq || 0,
            weather: world.weather && world.weather.serialize ? world.weather.serialize() : null,
            // Terrain is regenerated on load, not saved: the seed and settings
            // reproduce it (see World.generate)
            generationParams: world.generationParams || null,
            // Raiders, caravans (the player's among them), lord processions,
            // pirates, delve guardians, war hosts, settlers, fishing boats...
            // as they stand — older saves regenerate them
            units: SaveLoad.serializeUnits(world.units),
            // The roads' trade: caravan counters, shunned roads, losses for the
            // heralds (systems/merchantCaravans.js; the traders and road
            // wardens themselves are world units above)
            merchantTrade: MerchantCaravans.serialize(world),
            // Ordinary road folk's counters (systems/roadTraffic.js; the travellers are world units above)
            roadTraffic: RoadTraffic.serialize(world),
            // The markets' news abroad, true and planted (systems/priceNews.js)
            priceNews: PriceNews.serialize(world),
            // The courier houses (the player's among them), their stations, riders,
            // takings, the Royal Post charters and the post's news (systems/couriers.js)
            post: Couriers.serialize(world),
            // The guest houses, inns, hotels and roadhouses of the towns and roads, their
            // keepers, stars, prices and guests (systems/hospitality.js; the player's own
            // houses travel with their properties: property.hosp)
            hospitality: Hospitality.serialize(world),
            // (the inns' registers of lodgers; the holy orders, relics and feasts: systems/innGuests.js, systems/churchDepth.js)
            innGuests: InnGuests.serialize(world),
            churchDepth: ChurchDepth.serialize(world),
            // A world begun at the Dawn of Man: its progress and the paths its
            // villages have trodden since (world/dawn.js; null for other worlds)
            dawn: Dawn.serialize(world),
            // A world begun before coin: how far coin has come (world/barter.js; null
            // for worlds begun with coin). Each town's own coinSince travels with it
            barter: world.barter ? JSON.parse(JSON.stringify(world.barter)) : null,
            // The map units' crews' books: the fallen, the returned, the settled (world/unitCrews.js)
            unitCrews: world.unitCrews && typeof world.unitCrews === 'object' ? { ...world.unitCrews } : null,
            // Settlement markets travel with their tiles (settlement.market);
            // the old regional table is kept empty for older readers
            markets: {},
            // Refugees, strikes and booms on record for the heralds (systems/labour.js;
            // each town's classes, wages and welfare travel with it: settlement.labour)
            labour: Labour.serialize(world),
            // The player's settlers & borders policy and the great flows of people (systems/migration.js;
            // each town's trend travels with it: settlement.migr; the columns are world units above)
            migration: Migration.serialize(world),
            // The year's books of the towns' poor: alms, hunger, deaths (systems/townPoor.js)
            townPoor: TownPoor.serialize(world),
            // The rural sites around the towns (deposits, reserves), mining leases,
            // auctions and prospectors (world/hinterland.js, systems/concessions.js)
            hinterland: Hinterland.serialize(world),
            // The player's mine works: levels, seams, crews, supplies (systems/mineworks.js)
            mineworks: Mineworks.serialize(world),
            // Trade-policy news for the heralds; each realm's policy travels with it (kingdom.tradePolicy, systems/tradePolicy.js)
            tradePolicy: TradePolicy.serialize(world),
            // The growing season, the harvests reckoned and their news (world/harvests.js;
            // each town's fields travel with it: settlement.farm)
            harvests: Harvests.serialize(world),
            // The countryside harried in war: scarred towns, pursuit hosts, the realms' grudges (systems/harrying.js;
            // each town's scar travels with it: settlement.harried)
            harrying: Harrying.serialize(world),
            // The grain dealers' bans and news (systems/engrossing.js; each town's loft travels with it: settlement.engross)
            engrossing: Engrossing.serialize(world),
            // The roads' state (tier, repair, crossings, closures), public works, canals,
            // harbours and tolls (world/transport.js, systems/publicWorks.js; the segments
            // themselves are derived from the regenerated roads)
            transport: Transport.serialize(world),
            // Great Works raised and rising, the wonders claimed (systems/patronage.js)
            greatWorks: Patronage.serializeWorld(world),
            // Works of the Ages: cathedrals, universities, bridges, canals, walls over decades, their funders (systems/greatWorks.js)
            ageWorks: GreatWorks.serialize(world),
            // The realms' weekly economic indices and the heralds' price news; the
            // fashions at court (world/economyIndex.js, world/fashions.js — each town's
            // fashion factors travel with its labour record)
            economy: EconomyIndex.serialize(world),
            fashions: Fashions.serialize(world),
            // Each realm's coin, its flows, price level and mint (world/moneySupply.js)
            money: MoneySupply.serialize(world),
            // Tax farms and their auctions, tax revolts and the books' news (systems/fiscal.js)
            fiscal: Fiscal.serialize(world),
            // The estates about the towns, their holders, the land market and the cottagers' work (world/estates.js)
            estates: Estates.serialize(world),
            // Deer killed per hex, until their herds grow back (world/innerMap/animals.js)
            wildlife: world.wildlife ? JSON.parse(JSON.stringify(world.wildlife)) : null,
            // The gates the player left open on the towns' maps (world/innerMap/gates.js)
            gates: world.gates ? JSON.parse(JSON.stringify(world.gates)) : null,
            // The trees felled on the maps, their stumps and what grows back (world/innerMap/felling.js)
            felled: world.felled ? JSON.parse(JSON.stringify(world.felled)) : null,
            // Holes broken through the winter ice, till they freeze over (world/innerMap/ice.js)
            iceHoles: world.iceHoles ? JSON.parse(JSON.stringify(world.iceHoles)) : null,
            // The caves entered, the drifts and shafts dug, every cell cut, hauled and timbered (world/innerMap/mines.js)
            mines: world.mines ? JSON.parse(JSON.stringify(world.mines)) : null,
            // The insides of the buildings visited, every floor and cellar, as last seen (world/interiorRecords.js)
            interiors: InteriorRecords.serialize(world),
            // The player's own dead buried on the maps, and the markers raised over them (world/burials.js)
            burials: world.burials ? JSON.parse(JSON.stringify(world.burials)) : null,
            // Things the player buried in the ground with no one: caches (world/burials.js)
            caches: world.caches ? JSON.parse(JSON.stringify(world.caches)) : null,
            // The world's ledger of buried and lost goods, the old world's seeding, its relics found (world/lostHoards.js)
            lostHoards: LostHoards.serialize(world),
            // The battles remembered on the open field: their cairns and mounds (world/townMarks.js;
            // a town's own history travels with it: settlement.memory)
            fieldMarks: world.fieldMarks ? JSON.parse(JSON.stringify(world.fieldMarks)) : null,
            // Things adrift on the rivers, caught on weirs, lying in lakes (systems/riverDrift.js)
            riverDrift: RiverDrift.serialize(world),
            // Goods left on the ground, hex by hex, and the books of what was taken, rotted or thrown away (systems/groundGoods.js)
            groundGoods: GroundGoods.serialize(world),
            // The player's fish traps set in the edge water, and what is in them (systems/fishTraps.js)
            fishTraps: FishTraps.serialize(world),
            // The game, fish and forage stocks taken from, tile by tile, and the lean-land news (world/ecology.js)
            ecology: Ecology.serialize(world),
            // What the player built by hand on the street maps: sites, fences, sheds, wells, their stores, camps staked (world/handBuilding.js)
            handBuilt: HandBuilding.serialize(world),
            // Fishing rights leased, spring floods up and coming down the rivers (systems/riverLife.js)
            riverLife: RiverLife.serialize(world),
            // The age-defining crises: the one running and those on record (systems/crises.js)
            crises: Crises.serialize(world),
            // Personal unions between the AI realms on record, the marriages a law refused (systems/realmUnions.js)
            realmUnions: RealmUnions.serialize(world),
            // Blood feuds between families, Houses, the crowns and yours (systems/bloodFeuds.js)
            bloodFeuds: BloodFeuds.serialize(world),
            // The AI realms' bowstrings and harems seen (systems/fratricide.js)
            fratricide: Fratricide.serializeWorld(world),
            // The tombs of dead kings and House heads, and the synods held over them (systems/cadaverSynod.js)
            cadaverSynod: CadaverSynod.serialize(world),
            // Houses wiped from the world, and those who remember them (systems/damnatio.js)
            damnatio: Damnatio.serialize(world),
            // The sees of the faiths, their holy wars and bans (systems/holyWars.js); the inquisitors on their rounds
            // (systems/inquisition.js; each town's fear travels with it: settlement.inquisition)
            holyWars: HolyWars.serialize(world),
            // Leagues sworn against an overmighty AI realm (systems/coalitions.js; the player's own ride on the player)
            realmLeagues: Coalitions.serializeRealms(world),
            inquisition: Inquisition.serialize(world),
            // Regions and seas named after Houses (systems/namedLegacy.js; codes ride on kingdom.laws, renamed towns on their tiles)
            namedLegacy: NamedLegacy.serialize(world),
            // The names of the ranges, rivers, seas... as first given, so a town founded later renames none (world/geoNames.js)
            geography: GeoNames.serialize(world),
            // The last crisis of the age: the reckoning, its trial, the Golden or Dark Age (systems/lastCrisis.js)
            lastCrisis: LastCrisis.serialize(world),
            // Martyrs' shrines and the realms' scaffolds (systems/executions.js)
            executions: Executions.serializeWorld(world),
            // The towns with the dead on show, the desecrations on record (systems/gibbets.js; the displays travel with their towns)
            gibbets: Gibbets.serializeWorld(world),
            // Captives impaled along the roads, blinded columns walking home (world/warStakes.js, player/prisonerFates.js)
            prisonerFates: world.prisonerFates ? JSON.parse(JSON.stringify(world.prisonerFates)) : null,
            // The crown's convict gangs at its mines and oars, and the courts' tally (systems/penalLabour.js)
            penal: PenalLabour.serialize(world),
            // What lies in the sea, and the men adrift; the realms' sea prisoners (systems/seaWrecks.js, navyHands.js)
            seaWrecks: SeaWrecks.serialize(world),
            seaPrisoners: NavyHands.serialize(world),
            // The realms' flayings (systems/flaying.js; the skins travel with their towns)
            flaying: Flaying.serialize(world),
            // The haunted towns, the realms' walled-up dead (systems/immurement.js; the ghosts travel with their towns)
            immurement: Immurement.serialize(world),
            // The commons' grievances town by town, the risings afoot, burned fields growing back (systems/peasantRevolts.js)
            peasantRevolts: PeasantRevolts.serialize(world),
            // The climate's eras begun and their chronicle (world/climate.js)
            climate: Climate.serialize(world),
            // The calamities in force and warned of: floods, droughts, fires (world/calamities.js)
            calamities: Calamities.serialize(world),
            // Each good's price anchor, learnt from the markets (world/priceAnchors.js)
            priceAnchors: PriceAnchors.serialize(world),
            // The Timeline of the Realm: borders by season as deltas, wars, crises, reigns, deeds with places (systems/realmTimeline.js)
            timeline: RealmTimeline.serialize(world),
            // Ids for characters, maps, spies, ... keep counting from here
            idCounter: Utils.getIdCounter(),
            // The run: Ironman, tainted by cheats, the Hall of Houses' gifts (systems/metaLegacy.js)
            run: world.run ? JSON.parse(JSON.stringify(world.run)) : null,
            // The chronicler's prose: Annals, reign summaries, epitaphs kept forever; flavour bounded (systems/llmProse.js)
            prose: LlmProse.serialize(world),
        };
    },

    /** World units as plain data (each WorldUnit's own fields). */
    serializeUnits(units) {
        if (!Array.isArray(units)) return [];
        return units.filter(u => u && typeof u === 'object').map(u => ({ ...u }));
    },

    /** WorldUnits back from saved data — no constructor, so no RNG draws. */
    restoreUnits(saved) {
        return saved.filter(u => u && typeof u === 'object' && u.type)
            .map(u => Object.assign(Object.create(WorldUnit.prototype), u));
    },

    /**
     * Serialize tiles (only save explored tiles and settlements)
     */
    serializeTiles(tiles) {
        const serialized = [];

        for (let r = 0; r < tiles.length; r++) {
            const row = [];
            for (let q = 0; q < tiles[r].length; q++) {
                const tile = tiles[r][q];
                // (a key left out is null — or unexplored — on restoreWorld: most of the map is empty
                // wild; the shared first property is re-linked, not written twice; the settlement's
                // arrays of like records are written as tables, core/saveCodec.js)
                const props = tile.playerProperties || null;
                row.push({
                    ...(tile.explored ? { explored: tile.explored } : {}),
                    ...(tile.kingdom != null ? { kingdom: tile.kingdom } : {}),
                    ...(tile.settlement != null ? { settlement: SaveCodec.pack(tile.settlement) } : {}),
                    ...(tile.improvement != null ? { improvement: tile.improvement } : {}),
                    ...(tile.infrastructure ? { infrastructure: tile.infrastructure } : {}),
                    ...(props ? { playerProperties: props } : {}),
                    ...(tile.playerProperty && tile.playerProperty !== (props && props[0]) ? { playerProperty: tile.playerProperty } : {}),
                    // An ended House's buildings, standing and working for their new holders (player/heldProperties.js)
                    ...(Array.isArray(tile.heldProperties) && tile.heldProperties.length ? { heldProperties: tile.heldProperties } : {}),
                    ...(tile.heldRuin ? { heldRuin: tile.heldRuin } : {}),
                    // A treasure map's cache, dug or not (systems/treasureDigs.js: the world's hoards are finite)
                    ...(tile.buried ? { buried: tile.buried } : {}),
                    ...(tile.indigenous ? { indigenous: tile.indigenous } : {}),
                    // Who holds a holy site, its pilgrims and level change in play
                    ...(tile.holySite ? { holySite: tile.holySite } : {}),
                    // The player's temples, shrines and cultural buildings
                    ...(tile.religiousBuilding ? { religiousBuilding: tile.religiousBuilding } : {}),
                    ...(tile.culturalBuilding ? { culturalBuilding: tile.culturalBuilding } : {}),
                    // Land the player cleared or levelled (regeneration would undo it)
                    ...(tile.terraformed ? {
                        terraformed: { terrain: tile.terrain && tile.terrain.id, resource: tile.resource || null, elevation: tile.elevation },
                    } : {}),
                    // Terrain is regenerated, not saved
                });
            }
            serialized.push(row);
        }

        return serialized;
    },

    /**
     * Serialize kingdoms
     */
    serializeKingdoms(kingdoms) {
        return kingdoms.map(k => ({
            id: k.id,
            name: k.name,
            ruler: k.ruler,
            culture: k.culture,
            color: k.color,
            description: k.description,
            isAlive: k.isAlive,
            capital: k.capital,
            settlements: k.settlements,
            territory: k.territory,
            population: k.population,
            military: k.military,
            treasury: k.treasury,
            // (the royal bank's vault is counted coin: not saved, a reload gave every realm the
            // vault it was generated with — a fallen realm's, emptied at its fall, came back
            // full and rose with it, 6.5–10k from nothing each time on seed 202)
            ...(k.royalBank ? { royalBank: JSON.parse(JSON.stringify(k.royalBank)) } : {}),
            treasuryIncomeBase: k.treasuryIncomeBase,
            stability: k.stability,
            relations: k.relations,
            wars: k.wars,
            allies: k.allies,
            // War lifecycle (goals, truces) and persistent armies
            warState: k.warState || {},
            truces: k.truces || {},
            // war weariness and the last war declared on it (KingdomAI.mayOpenWar)
            restUntil: k.restUntil || 0,
            declaredOnDay: k.declaredOnDay != null ? k.declaredOnDay : null,
            militaryCap: k.militaryCap,
            _militaryInit: !!k._militaryInit,
            conqueredBy: k.conqueredBy || null,
            conqueredDay: k.conqueredDay != null ? k.conqueredDay : null,
            lord: k.lord,
            temples: k.temples || [], // funded by pious lords (KingdomAI.fundTemple)
            characterData: typeof Characters !== 'undefined' ? Characters.serialize(k) : (k.characterData || null),
            colonization: k.colonization || null,
            laws: k.laws || null, // the realm's laws as its ruler set them (systems/laws.js)
            cartography: k.cartography || null,
            navy: k.navy || null, // royal fleet and blockades (KingdomNavy)
            // Claims & Crowns (systems/throne.js): the crown's policies and the
            // last succession; a player-founded realm keeps its identity
            crown: k.crown || null,
            lastSuccession: k.lastSuccession || null,
            createdByPlayer: !!k.createdByPlayer,
            traits: k.traits || [],
            // State that evolves in play (piety, heresies, cultural influence,
            // peoples, stores) — regeneration would reset it to day one
            ...SaveLoad._pickDefined(k, ['religion', 'cultureData', 'peoples', 'food', 'goods',
                // Recomputed during the day, but read before that on the first day after a load
                'characterBonuses', 'lordModifiers', 'playerFaith',
                // Wonders the realm has raised (systems/patronage.js; read by its stability)
                'greatWorks',
                // The crown's debts, coin purity, levy and defaults (systems/finance.js, world/coinage.js)
                'finance',
                // Tariffs, bans, embargoes, treaties, trade wars, the granary (systems/tradePolicy.js)
                'tradePolicy',
                // The crown's books: tax levels, budget lines, arrears, corruption, demesne (world/crownBooks.js)
                'fisc',
                // Its arsenals: the army's arms and arrows (world/realmArms.js)
                'armoury',
                // What its shipwrights know (world/shipcraft.js: absent = the whole craft) and
                // the tongues its court has learned (world/cultures.js)
                'shipcraft', 'tongues',
                // How far a great old realm has sagged under its own weight (systems/realmDecline.js)
                'decline',
                // A blinded army come home, men sworn to the player, the stakes it dreads (world/warStakes.js)
                'captivity',
                // Its broken companies decimated: steel and hatred in the ranks (player/decimation.js)
                'decimation',
                // The Church's regard: a ruler cast out, a holy war answered or refused (systems/holyWars.js)
                'church',
                // Two crowns on one head: its personal union with another AI realm (systems/realmUnions.js)
                'personalUnion',
                // The towns it took lately (KingdomAI.noteConquest: the leagues against an overmighty realm)
                'conquests',
                // The towns it lost, and to whom: its claims to win them back (world/revanche.js)
                'lostTowns']),
            // A realm born after world generation (founded by the player, or risen at the
            // Dawn of Man) isn't regenerated from the seed: keep what made it
            ...(k.createdByPlayer || k.dawnBorn ? {
                dawnBorn: !!k.dawnBorn,
                foundedDay: k.foundedDay,
                colorLight: k.colorLight,
                preferredTerrain: k.preferredTerrain,
                religion: k.religion || null,
            } : {}),
        }));
    },

    /**
     * Player fields the game reads back that the explicit list below used to
     * drop — trained attributes reset to 5, debts vanished, mercenary
     * contracts, map deceptions, the marriage alliance and tax policy were
     * forgotten on load. Saved only when present, so old saves load as before.
     */
    EXTRA_PLAYER_FIELDS: [
        'charisma', 'intelligence', 'faith', 'maxInventory',
        // How the player travels overland: 'walk' | 'ride' | 'cart' (core/travelModes.js; unset: on foot, the cart when the load needs it)
        'travelMode',
        // The week's Banking Systems interest, for its weekly line (systems/technology/queries.js)
        'bankInterest',
        // Office pay news not yet told: short pay, arrears paid (systems/titles.js takePayNotices)
        'titlePayNews',
        // What the player did in the age's crises (systems/crises.js)
        'crises',
        // Match offers, the record of promises made, kept and broken (systems/betrothals.js)
        'betrothals',
        // The weight of greatness on the realm the player rules: strains, skimmers, march commands (systems/realmDecline.js)
        'realmDecline',
        // Rebel leaders in your prison, a crushed rising awaiting your judgement (systems/peasantRevolts.js)
        'peasantRevolts',
        // Far crowns in personal union, their viceroys and lords' temper, the high crown, the succession plan (systems/highCrowns.js)
        'highCrowns',
        // The war for the crown at the seat's passing: preparation per crown, contests on record, breakaway realms (systems/crownSuccession.js)
        'crownSuccession',
        // The law of fratricide: brothers awaiting the bowstring, the spared, the mothers' schemes (systems/fratricide.js)
        'fratricide',
        // The body's losses (a hand, an eye…) and the aids worn; the maimings done and their record (systems/maimMarks.js, maiming.js)
        'maimed', 'maiming',
        // The condemned awaiting your word, and the scaffold's record (systems/executions.js)
        'executions',
        // The bodies in your hands and what became of the dead you showed (systems/gibbets.js)
        'gibbets',
        // Convicts at your mines, ships and galleys; your own stripes and terms served (systems/penalLabour.js)
        'penal',
        // The flayed and the skins you hung; the dread they keep (systems/flaying.js)
        'flaying',
        // Those you walled up and the servants' talk not yet out (systems/immurement.js)
        'immurement',
        // Companies that broke awaiting your word, the steel and the hatred in the ranks (player/decimation.js)
        'decimation',
        // The dungeon: prisoners' sessions, the names they gave, what they told of the Houses (systems/interrogation.js)
        'interrogation',
        // The fate of prisoners: a column awaiting your word, oaths, your men held, no quarter, the record (player/prisonerFates.js)
        'prisonerFates',
        // The cross taken, vows kept and broken, crusades served (systems/holyWars.js); the inquisition's summons,
        // its favour and the hearings stood (systems/inquisition.js)
        'holyWars', 'inquisition', 'churchDepth',
        // Where the player has begged lately, and what it brought (player/begging.js)
        'begging',
        // The household guard's standing order: defend against anyone, the watch too (ui/innerMapEscort.js)
        'escortStance',
        // Your horse in your horse cart's shafts on the street map, and whether you sit up driving it (ui/innerMapHitch.js)
        'streetHitch',
        // How wet you are from the rain, 0 dry .. 100 soaked (player/wetness.js)
        'wetness',
        // Thirst and the water in your skins (player/thirst.js; each town's wells travel with it: settlement.water)
        'water',
        'loans', 'taxRate', 'activeContract',
        'mapDeceptions', 'marriageAllianceKingdom', 'cultureIncomeCarry',
        'foragingTrips', 'huntingTrips', 'jobsCompleted', 'performancesGiven',
        // The nature journal: plants, look-alikes, beasts, fish, trophies (player/natureLore.js)
        'natureLore',
        'plantingContracts', 'voyageStats', 'lastTournamentDay',
        // Theatres, academies, … the player built (systems/culture.js): their
        // daily income, construction and the Patron of the Arts achievement
        'culturalBuildings',
        // "Pretender to X", "Exile", an office's title — a fresh Player says "Nobody"
        'title',
        // Crafting rank and the grades of made goods held (player/crafting.js, core/grades.js;
        // craftQuality is an old save's averaged record, converted on first touch),
        // trained stats' progress (player/oddJobs.js), sellsword standing (player/mercContracts.js)
        // (and the tools' condition, fittings, recipes learned, marks and works: player/craftDepth.js)
        'craftState', 'crafting', 'craftGrades', 'craftQuality', 'attrXp', 'skillXp', 'mercRep',
        // How worn each bow carried is (player/huntingBow.js)
        'bowWear',
        // The arms and armour worn, their condition and edge (systems/arms.js)
        'equipment',
        // Winter trap lines left set in the snow (player/seasonalWork.js)
        'trapLines',
        // Pirate captains, their havens, what they remember of you, your infamy at sea (systems/pirates.js)
        'seaRoving',
        // A blockade run into a shut harbour: trade there a while (systems/blockadeRunning.js)
        'blockadeRun',
        // Beach runs, coast alarms after raids from the sea, landfall colonies, reaver landings (systems/landings.js; ensure() backfills)
        'landings',
        // Map owners you robbed, and whether they found out (systems/mapTheft.js)
        'mapGrudges',
        // What each town's watch has made of the player's answers (systems/watchQuestioning.js)
        'watchQuestioning',
        // Law courts: the trial awaited, cases before your court, verdicts that may surface, lawsuits between Houses (player/trials.js)
        'trials',
        // Trial by combat and ordeal: a kinsman accused, champions wanted, perjury that may come out (player/ordeals.js)
        'ordeals',
        // Tournaments on the town's lists today: the one you hold, your place in the bracket (ui/innerMapTournament.js)
        'lists',
        // The night's business: the lantern shuttered, curfew stops, landings, the gangs' grudges (systems/nightStreets.js)
        'nightStreets',
        // Dead and waiting out the years; or a new life begun in the world (player/afterlife.js)
        'interregnum', 'origin',
        // An heirless House's money settled once: creditors paid, the rest to the crown (player/estateSettlement.js)
        'estateSettled',
        // Where an heirless estate is to go: shares to the crown, a town, the church, a guild, a friend (player/estateSettlement.js)
        'lastWill',
        // The book of the line that ended for this new life (systems/annals.js archive)
        'annalsPast',
        // Origin, difficulty and victory goal (player/scenarios.js, core/difficulty.js)
        'scenario',
        // Born to a family: the parents' rules, trust, duties, allowance, grounding, leave;
        // and the first people every origin begins among (player/parentage.js)
        'parentage', 'ties',
        // A seat's own library and the books written for it (systems/library.js; player/startKnowledge.js)
        'library',
        // Villages founded by the player's settlers, and whether theirs may bud (world/villageFounding.js)
        'founding',
        // A commission in a realm's army, and the ones laid down (player/generalship.js)
        'commission', 'commissionPast',
        // The household guard a realm keeps for its lords and its crown (player/realmEscort.js; its companies ride in player.army)
        'realmEscort',
        // Lots, rented and bought houses in town (systems/lots.js: rent day reads it)
        'lotHoldings',
        // Relics carried and sold (fakes awaiting exposure), witches cried (systems/profaneCrimes.js)
        'profane',
        // The month's rents taken and paid, for the rent-day summary (systems/lots.js)
        'lotRentBook',
        // Burial grounds, bone mills, ossuaries, your dead awaiting burial and the trade's book (systems/graveyards.js)
        'graves',
        // Grain lofts in hungry towns and the deeds done to towns (systems/townCrimes.js; each town's own record travels with it: settlement.townCrimes)
        'townCrimes',
        // Skills learned by doing — diving, swimming — as XP (systems/practiceSkills.js);
        // swimPractice is an old save's swimming practice, turned into XP on first touch
        'practiceSkills', 'swimPractice',
        // Winded after a deep dive: the seconds left getting your breath back (player/diving.js)
        'breathRecovery',
        // The wear on the fishing spear in hand, fish speared, spears broken, the hint told (player/spearFishing.js)
        'spearWear', 'fishSpeared', 'spearsBroken', 'spearHinted',
        // How you last left the cells (ui/innerMapJail.js)
        'lastJailRelease',
        // The furniture of the homes you own, and the pieces in store (systems/furnishing.js)
        'homeFurnishings', 'furnitureStore', 'furnitureSeq',
        // The household of each home: rooms, servants, guests, larder, displays (player/household.js)
        'household',
        // What thieves took from you: the watch's and the fence's part in it, the clues (systems/npcTheft.js)
        'theftBook',
        // Your bets, fighters, birds and record at the town pits (systems/pitFights.js; each pit travels with its town: settlement.pit)
        'pitFights',
        // Your instruments, songs, ballads and troupe; your ribbons, titles and ladders (systems/minstrelry.js, systems/contests.js)
        'minstrelry', 'contests',
        // Tilled ground and crops on the hexes' inner maps (systems/crops.js; re-laid by world/innerMap/farmPlots.js)
        'farmPlots',
        // The soil of each patch, tools' wear, hired hands, barns, seed lots, tithe owed and the ledger (systems/farming.js)
        'farmSoil', 'farmTools', 'farmHands', 'farmStores', 'seedLots', 'farmLedger', 'farmTithe',
        // Your beasts, head by head, at the places you keep them (systems/livestock.js;
        // each town's livestock market travels with it: settlement.livestockMarket)
        'livestock',
        // Tonight's booked room and its services; the rest type the night will be
        // (inn, camp) and the last one slept (systems/hospitality.js, player/core/lifecycle.js;
        // _lastRestType is read by ailments.js, worldEvents.js and firstSteps.js)
        'lodging', '_restTypeOverride', '_lastRestType',
        // How well you read the signs of the weather (world/calamities.js: forecast accuracy)
        'weatherLore',
        // Let room doors picked today, and the houses that have thrown you out until a day (systems/roomLocks.js)
        'pickedDoors', 'innBans',
        // The houses that have asked you in (keys read by ui/objectActions/furniture.js) and how long each welcome holds (player/guests.js)
        'guestAt', 'guestStays',
        // What the day's spare hours go on, and what they went on last (player/standingOrders.js)
        'standingOrder',
        // Who the evenings go on, and who they went on last (player/eveningCompany.js)
        'eveningCompany',
        // What a time skip stops for besides danger (ui/timeSkip.js stopsFor: letters, court business)
        'skipStops',
        'farCalls',
        'faithClergy',
        // Your plots against rival Houses and the agents planted in their households (systems/playerSchemes.js)
        'playerSchemes',
        // Small state that reset on load: the lit torch or lantern, the rod's wear, ledger marks,
        // the week's mercenary market and back room (re-rolled by reloading), worship, the last ferry,
        // lifetime climbs/dives/strokes, what was taken while knocked out
        'carriedLight', 'rodWear', 'ledgerMarks', '_mercenaryMarkets', '_mercHomebound', '_backRoom', 'worship', 'lastFerry',
        'climbs', 'dives', 'diveTreasures', 'swimStrokes', 'lootedWhileOut',
        // The street map's hotbar: which goods sit in which slot, and whether the player laid it out (player/hotbarLayout.js)
        'hotbar',
        // Your river boat (its hold, where it lies) and the days your raw fish were caught (systems/riverBoats.js, systems/riverLife.js)
        'riverBoat', 'fishLots',
        // A passage booked or under way on someone else's barge or ship, and the last one made (systems/passage.js)
        'passage', 'passageLast',
        // Your rowboats on the street maps' water, where each is tied up (player/rowboats.js)
        'rowboats', 'rowboatSeq',
        // Your dogs, cats and hawks (the horse rides on player.mount), and who walks the streets with you
        // (systems/animalCompanions.js, systems/streetFollowers.js; both backfilled when missing)
        'animalCompanions', 'walkWith',
        // The armourer's book (arms, orders, whetstone) and the pets' book (litters, grief) — systems/armourer.js, systems/petLife.js
        'armourer', 'petLife',
    ],

    _pickDefined(obj, keys) {
        const out = {};
        for (const k of keys) {
            if (obj[k] !== undefined) out[k] = obj[k];
        }
        return out;
    },

    /**
     * Serialize player state
     */
    serializePlayer(player) {
        return {
            ...SaveLoad._pickDefined(player, SaveLoad.EXTRA_PLAYER_FIELDS),
            q: player.q,
            r: player.r,
            // (the real coin: in a barter place `player.gold` reads the goods carried — world/barter.js)
            gold: Barter.coinOf(player),
            karma: player.karma,
            renown: player.renown,
            health: player.health,
            maxHealth: player.maxHealth,
            stamina: player.stamina,
            maxStamina: player.maxStamina,
            actionPoints: player.actionPoints != null ? player.actionPoints : 10,
            maxActionPoints: player.maxActionPoints || 10,
            movementRemaining: player.movementRemaining,
            attributes: player.attributes,
            skills: player.skills,
            reputation: player.reputation,
            properties: player.properties,
            infrastructureUnderConstruction: player.infrastructureUnderConstruction || [],
            caravans: player.caravans,
            tradeRoutes: player.tradeRoutes || [],
            smugglingRoutes: player.smugglingRoutes || [],
            auctions: player.auctions || { active: [], won: [], nextRefreshDay: 1, nextId: 1, lastProcessedDay: 0 },
            army: player.army,
            mercenaryCompanies: player.mercenaryCompanies || [],
            contract: player.contract,
            religion: player.religion,
            blessings: player.blessings,
            technology: player.technology || null,
            quests: SaveLoad.serializeQuests(player.quests),
            achievements: player.achievements,
            miraclesPerformed: player.miraclesPerformed,
            visitedTaverns: player.visitedTaverns || [],
            kingdomsVisited: player.kingdomsVisited || [],
            intel: player.intel || null,
            soulSoldCount: player.soulSoldCount || 0,
            lastSoulSoldDay: player.lastSoulSoldDay || 0,
            indenturedServitude: player.indenturedServitude || null,
            jailState: player.jailState || null,
            criminalRecord: player.criminalRecord || { pickpocket: 0, smuggling: 0 },
            containerLoot: player.containerLoot || {},
            // The Dawn of Man: the clan you were born to, your kin, your home village (player/dawnBirth.js)
            dawnClan: player.dawnClan || null,
            dawnKin: player.dawnKin || null,
            dawnInStep: !!player.dawnInStep,
            dawnHome: player.dawnHome || null,
            dawnCampVisited: !!player.dawnCampVisited,
            kinOwed: player.kinOwed || 0, // meals from the kin's pot not yet paid back
            kinWorkSeen: typeof player.kinWorkSeen === 'number' ? player.kinWorkSeen : null,
            // The tongues you speak, your interpreter (systems/languages.js)
            languages: player.languages || null,
            nativeLanguage: player.nativeLanguage || null,
            translator: player.translator || null,
            langTalk: player.langTalk || null,
            langDepth: player.langDepth || null, // kinds of words, scripts, tutor, primers (systems/languageDepth.js)
            // Work left with a town's tradesmen (systems/commissions.js)
            commissions: player.commissions || [],
            commissionRefundsOwed: player.commissionRefundsOwed || null, // refunds a short town still owes
            titlePayOwed: player.titlePayOwed || null, // office pay a crown still owes (systems/titles.js)
            sanctuary: player.sanctuary || null,
            fallenUnits: player.fallenUnits || [],
            mount: player.mount || null,
            tradeAgreements: player.tradeAgreements || {},
            inventory: player.inventory || {},
            landTaxBonus: player.landTaxBonus || 0,
            starvationDays: player.starvationDays || 0,
            allegiance: player.allegiance || null,
            kingdomTitle: player.kingdomTitle || null,
            rulerTitle: player.rulerTitle || null,
            currentTitle: player.currentTitle || null,
            titleProgress: (typeof Titles !== 'undefined') ? Titles.serializeProgress(player.titleProgress) : (player.titleProgress || {}),
            titleHistory: player.titleHistory || [],
            activeFugitive: player.activeFugitive || null,
            activeBounties: player.activeBounties || [],
            bountiesCompleted: player.bountiesCompleted || 0,
            bountyHunter: player.bountyHunter || {
                rank: 1,
                capturesTurnedIn: 0,
                capturesRecruited: 0,
                failedCaptures: 0,
                nextTargetId: 1,
                boardRefreshDay: 0,
                boardSettlementKey: '',
                boardOffers: [],
            },
            titleDutyDeadline: player.titleDutyDeadline || 0,
            titleAppointedDay: player.titleAppointedDay || 0,
            _dutyFailures: player._dutyFailures || 0,
            luck: player.luck,
            strength: player.strength,
            financeHistory: player.financeHistory || [],
            financeToday: player.financeToday || null,
            colonies: player.colonies || [],
            maps: player.maps || [],
            autoChart: player.autoChart || null, // a standing order to chart an area (cartography/charting.js)
            chartDraft: player.chartDraft || null, // tiles charted toward the next map (cartography/charting.js)
            artifacts: player.artifacts || { fragments: {}, forged: [], discovered: [] },
            discoveredLore: Array.from(player.discoveredLore || []),
            peoplesHeritage: player.peoplesHeritage || {},
            discoveredHolySites: Array.from(player.discoveredHolySites || []),
            discoveredExtinctFaiths: Array.from(player.discoveredExtinctFaiths || []),
            kingdomKnowledge: player.kingdomKnowledge || {},
            queuedPath: player.queuedPath || null,
            queuedPathIndex: player.queuedPathIndex || 0,
            travelDestination: player.travelDestination || null,
            // A crossing under way (days per hex, player/core/movement.js) and the day's pace
            crossing: player.crossing ? { ...player.crossing } : null,
            _dayPace: player._dayPace || 0,
            _travelSpeed: player._travelSpeed || 1,
            _dayMovement: player._dayMovement || 0,

            // Dynasty & Relationships
            dynasty: player.dynasty || null,
            spouse: player.spouse || null,
            children: player.children || [],
            // The ruler's own childhood, carried over when they inherited (systems/raising.js)
            upbringingRecord: player.upbringingRecord || null,
            relationships: player.relationships || {},
            travelParty: player.travelParty || [],
            heir: player.heir || null,
            house: (typeof House !== 'undefined') ? House.serialize(player.house) : (player.house || null),
            realmWars: player.realmWars ? JSON.parse(JSON.stringify(player.realmWars)) : null,
            politics: player.politics ? JSON.parse(JSON.stringify(player.politics)) : null,
            maxLifespan: player.maxLifespan || 70,
            birthDay: player.birthDay || 0,
            marriageDay: player.marriageDay || null,
            age: player.age || 20,
            gender: player.gender || 'male',
            appearance: player.appearance || null,
            name: player.name || 'Wanderer',
            firstName: player.firstName || 'Wanderer',
            lastName: player.lastName || '',
            _relationshipNpcs: player._relationshipNpcs || [],

            _relationshipNextId: player._relationshipNextId || 1,

            // Housing & Ships
            houses: player.houses || [],
            ships: player.ships || [],
            boardedShip: player.boardedShip || null,

            // Needs (Sims-style)
            clothesFreshness: typeof player.clothesFreshness === 'number' ? player.clothesFreshness : 100,
            needs: player.needs || { hunger: 100, energy: 100, social: 100, fun: 100, hygiene: 100, comfort: 100 },
            _lastNeedDecayHour: player._lastNeedDecayHour || 8,
            _needHoursToday: player._needHoursToday || 0,
            needsEnabled: player.needsEnabled !== false,

            // Espionage
            espionage: player.espionage || null,

            // Festivals
            festivals: player.festivals || null,

            // Councils & parliament
            council: player.council || null,

            // Gossip / Rumors
            gossip: player.gossip || null,

            // Earned character traits
            traits: Traits.serialize(player),
            // The underworld: heat per realm, guild rank, hot goods, rackets, heist plans
            underworld: Underworld.serialize(player),
            // Court petitions (pending, follow-ups, rulings history, court reputation)
            petitions: player.petitions ? JSON.parse(JSON.stringify(player.petitions)) : null,
            // Travelling companions: deed snapshot, bonds, mourning, notices (per-companion
            // personality/approval lives on the NPC in _relationshipNpcs)
            companions: Companions.serialize(player),
            // Delves (an in-progress delve, delved sites, injuries, awakened guardians)
            delves: Delves.serialize(player),
            // Wilderness encounters dealt with, per hex, and their journal (player/wilds.js)
            wilds: player.wilds ? JSON.parse(JSON.stringify(player.wilds)) : null,
            // Violence on the street map the watch still remembers (systems/streetCrime.js)
            streetCrime: player.streetCrime ? JSON.parse(JSON.stringify(player.streetCrime)) : null,
            // Wounds and sickness, sick companions and crews (systems/ailments.js)
            ailments: Ailments.serialize(player),
            // Claims, crises, a civil war, a crown (systems/throne.js)
            throne: Throne.serialize(player),
            // Holdings ledger (per-settlement development is saved with the tiles)
            holdings: Holdings.serialize(player),
            // Stewards, bailiffs and governors over the seats that are not holdings; proposals, dispatches (systems/stewards.js)
            stewards: player.stewards ? JSON.parse(JSON.stringify(player.stewards)) : null,
            // Standing trade and supply lines: stops, rules, cargo, ledgers (player/tradeLines.js;
            // a caravan's wagons on the road are a world unit, a ship line's hold is the ship's)
            tradeLines: player.tradeLines ? JSON.parse(JSON.stringify(player.tradeLines)) : null,
            // Distribution plans per property, goods on the road with the carters (player/distribution.js)
            distribution: player.distribution ? JSON.parse(JSON.stringify(player.distribution)) : null,
            // Build yards (systems/buildStores.js) and building goods on the road to them (player/buildCarts.js)
            buildYards: player.buildYards ? JSON.parse(JSON.stringify(player.buildYards)) : null,
            buildCarts: player.buildCarts ? JSON.parse(JSON.stringify(player.buildCarts)) : null,
            // Rival adventurers: the cast, their attitude/memory, news, partner, race (systems/rivals.js)
            rivals: Rivals.serialize(player),
            // Court scandals and whisper campaigns: live tales, what the player knows of them, the record (systems/whispers.js)
            whispers: Whispers.serialize(player),
            // Promises made to townsfolk in free talk, kept, broken or still open (systems/npcChatImpact.js)
            npcChat: player.npcChat ? JSON.parse(JSON.stringify(player.npcChat)) : null,
            // What townsfolk remember of your talks, your claims, and the hearsay spreading about you (systems/hearsay.js)
            hearsay: player.hearsay ? JSON.parse(JSON.stringify(player.hearsay)) : null,
            // Companions lost on the road and never brought home: suspicion, word brought or not (systems/vanishings.js)
            vanishings: player.vanishings ? JSON.parse(JSON.stringify(player.vanishings)) : null,
            // Crimes against people: frames awaiting trial or exposure, captives, the sold, the stocks (systems/peopleCrimes.js)
            peopleCrimes: player.peopleCrimes ? JSON.parse(JSON.stringify(player.peopleCrimes)) : null,
            // Devotion: creed, vows, omens, alms by town, pilgrimages, clergy standing (systems/devotion.js);
            // the soul pact (systems/soulPact.js); books read and in hand (systems/books.js); feasts held (systems/feasts.js)
            devotion: Devotion.serialize(player),
            soulPact: SoulPact.serialize(player),
            reading: Books.serialize(player),
            // The player's own letters, lessons and the schools they endowed (systems/literacy.js)
            literacy: Literacy.serialize(player),
            feasts: Feasts.serialize(player),
            // Local fame: free meals and rooms taken, crowds met, town by town (systems/fame.js)
            fame: Fame.serialize(player),
            // Court letters: the inbox, answered letters, loans to lords, promises to ride, a child at risk (systems/courtLetters.js)
            letters: CourtLetters.serialize(player),
            // A child's reign under a regent: the regent's loyalty, skimming, plots, the choice at majority (systems/regency.js)
            regency: Regency.serialize(player),
            // Abdications: the old rulers living on (pension, respect, plots), the court's pressure to step down (systems/abdication.js)
            abdication: Abdication.serialize(player),
            // Directed opposition: the realms' regard, a league against the player, past leagues (systems/coalitions.js);
            // the rival Houses' bought townsfolk (systems/rivalAgents.js)
            coalitions: Coalitions.serialize(player),
            rivalAgents: RivalAgents.serialize(player),
            // Nemeses: named enemies, their hatred, what they learnt of your habits, past feuds (systems/nemesis.js)
            nemesis: Nemesis.serialize(player),
            // Friends & Bonds: friendships, sworn kin, mentors, protégés, past friends (systems/bonds.js)
            bonds: Bonds.serialize(player),
            // Wanted: each realm's charge sheet, the hunt on your trail, the blood debts owed to orphans (systems/wanted.js)
            wanted: Wanted.serialize(player),
            // The House's unfinished business: quests from its own history, open and settled (systems/houseQuests.js)
            houseQuests: HouseQuests.serialize(player),
            // Letters the player sent: on the road, replies awaited, the record (systems/mail.js)
            mail: Mail.serialize(player),
            // Sagas: running and concluded storylines, what the player heard (systems/sagas.js)
            sagas: Sagas.serialize(player),
            // A siege in progress, tribute owed, past sieges (systems/sieges.js)
            sieges: Sieges.serialize(player),
            // Atrocities: hostages held, towns lately taken, the name for cruelty and broken faith (systems/atrocities.js)
            atrocities: Atrocities.serialize(player),
            // Uncharted lands: the hidden places, who found them, claims (systems/discovery.js)
            discovery: Discovery.serialize(player),
            // The trading company, charters, rival merchant houses, contracts, ventures (systems/merchantHouses.js)
            merchant: MerchantHouses.serialize(player),
            // The heralds: recent proclamations and what they last saw (systems/heralds.js)
            heralds: Heralds.serialize(player),
            // Patronage: clients, commissions, the gallery, Great Works under way (systems/patronage.js)
            patronage: Patronage.serialize(player),
            // Outlaw lairs: strongholds, their leaders, parties, hoards, bargains; realm expeditions (systems/outlawLairs.js)
            outlawLairs: OutlawLairs.serialize(player),
            // Banks, Credit & Coin: the banking houses, deposits, loans, royal bonds, credit history (systems/finance.js)
            finance: Finance.serialize(player),
            // Merchant Prince: works funded in towns, store-rooms and their goods, forward contracts, market news (systems/merchantPrince.js)
            merchantPrince: MerchantPrince.serialize(player),
            // Town guilds: memberships and ranks, guild contracts and loans, guild news (systems/guilds.js);
            // the guilds themselves travel with their settlements (settlement.guilds)
            guilds: Guilds.serialize(player),
            // The price book: known prices by town and their age, price history, trading P&L (systems/priceKnowledge.js)
            priceBook: PriceKnowledge.serialize(player),
            // Price letters on the road, correspondents, talk heard and planted (systems/priceNews.js)
            priceLetters: PriceNews.serializePlayer(player),
            // Trade policy as a merchant: goods booked by the realm they were bought in, crown licences (systems/tradePolicy.js)
            tradePolicy: TradePolicy.serializePlayer(player),
            // The gazettes read, the fashions heard of, net worth week by week (systems/economyChronicle.js)
            econ: EconomyChronicle.serialize(player),
            // What the player has heard of each region's harvest (world/harvests.js)
            harvests: Harvests.serializePlayer(player),
            // Underwriters, bills & the Bourse: covers, claims, the guilds' books; bills held; listings,
            // holdings and manias; losses not yet claimed (systems/underwriting.js, bills.js, bourse.js, lossBook.js)
            underwriting: Underwriting.serialize(player),
            bills: Bills.serialize(player),
            bourse: Bourse.serialize(player),
            lossBook: LossBook.serialize(player),
            // Specie & mints: a mint lease, the realm whose coin the purse is in, false coin passed (systems/mints.js)
            mints: Mints.serialize(player),
            // Land & putting-out: the cloth put out to the cottagers, the land log (systems/landMarket.js)
            land: LandMarket.serializePlayer(player),
            // The guided first month: steps done, skipped or not (systems/firstSteps.js)
            firstSteps: FirstSteps.serialize(player),
            // The Season's Reckoning: the season's start, its tally, the last reports (systems/reckoning.js)
            reckoning: Reckoning.serialize(player),
        };
    },

    /**
     * Serialize quests (convert Set to Array)
     */
    serializeQuests(quests) {
        if (!quests) return null;

        return {
            // Every other field (the board's refresh day and its cooldowns) as is
            ...quests,
            active: quests.active,
            completed: quests.completed,
            available: quests.available,
            caravansCompleted: quests.caravansCompleted,
            contractsCompleted: quests.contractsCompleted,
            templesBuilt: quests.templesBuilt,
            settlementsVisited: Array.from(quests.settlementsVisited || []),
            stats: quests.stats || {},
        };
    },

    /**
     * Restore world from save data
     */
    restoreWorld(saveData, world) {
        world.day = saveData.day;
        world.season = saveData.season;
        world.year = saveData.year;
        world.events = saveData.events || [];
        world.activeEvents = saveData.activeEvents || [];
        world.warHistory = saveData.warHistory || [];
        world.warHistorySeq = saveData.warHistorySeq || 0;
        // The run (systems/metaLegacy.js); older saves have none (MetaLegacy.ensureRun makes one)
        world.run = saveData.run || null;
        if (saveData.weather && world.weather && world.weather.deserialize) world.weather.deserialize(saveData.weather);

        // Restore tile data
        for (let r = 0; r < world.tiles.length; r++) {
            for (let q = 0; q < world.tiles[r].length; q++) {
                const savedTile = saveData.tiles[r][q];
                const tile = world.tiles[r][q];

                // (left out of the save: null, unexplored — serializeTiles)
                tile.explored = savedTile.explored !== undefined ? savedTile.explored : false;
                tile.kingdom = savedTile.kingdom !== undefined ? savedTile.kingdom : null;
                tile.settlement = savedTile.settlement != null ? SaveCodec.unpack(savedTile.settlement) : null;
                tile.improvement = savedTile.improvement !== undefined ? savedTile.improvement : null;
                tile.infrastructure = savedTile.infrastructure || null;
                tile.playerProperties = savedTile.playerProperties || null;
                // JSON turns the shared reference into a separate copy — re-link it
                tile.playerProperty = (tile.playerProperties && tile.playerProperties[0])
                    || savedTile.playerProperty || null;
                tile.indigenous = savedTile.indigenous || null;
                if (Array.isArray(savedTile.heldProperties) && savedTile.heldProperties.length) tile.heldProperties = savedTile.heldProperties;
                else delete tile.heldProperties;
                if (savedTile.heldRuin) tile.heldRuin = savedTile.heldRuin; else delete tile.heldRuin;
                if (savedTile.buried) tile.buried = savedTile.buried; else delete tile.buried;
                if (savedTile.holySite) tile.holySite = savedTile.holySite;
                if (savedTile.religiousBuilding) tile.religiousBuilding = savedTile.religiousBuilding;
                if (savedTile.culturalBuilding) tile.culturalBuilding = savedTile.culturalBuilding;
                if (savedTile.terraformed) SaveLoad._restoreTerraform(tile, savedTile.terraformed);
            }
        }

        // Restore kingdoms
        for (let i = 0; i < world.kingdoms.length; i++) {
            const savedKingdom = saveData.kingdoms[i];
            const kingdom = world.kingdoms[i];

            Object.assign(kingdom, savedKingdom);
            // (a union the save does not hold is not kept from the world loaded over: systems/realmUnions.js)
            if (savedKingdom && !savedKingdom.personalUnion) delete kingdom.personalUnion;
            if (savedKingdom && !savedKingdom.lostTowns) delete kingdom.lostTowns;
            // Saves from before royal fleets: counted afresh (half the cap) on the next day
            KingdomNavy.ensure(kingdom);

            // Restore character data
            if (typeof Characters !== 'undefined' && savedKingdom.characterData) {
                Characters.deserialize(kingdom, savedKingdom.characterData);
            }
        }

        // Kingdoms born after world generation (a realm the player founded)
        // aren't regenerated — rebuild them from the save
        for (let i = world.kingdoms.length; i < (saveData.kingdoms || []).length; i++) {
            const saved = saveData.kingdoms[i];
            if (!saved || !saved.id) continue;
            const kingdom = {
                territory: [], cities: [], wars: [], allies: [], relations: {}, truces: {}, warState: {},
                royalBank: { treasury: 5000, interestRates: { small: 0.10, medium: 0.15, large: 0.20 } },
                ...saved,
            };
            if (!kingdom.characterData) delete kingdom.characterData;
            KingdomNavy.ensure(kingdom);
            world.kingdoms.push(kingdom);
        }

        // Great Works (older saves: none raised, none rising)
        Patronage.restoreWorld(saveData.greatWorks, world);
        // Works of the Ages (older saves: none yet)
        GreatWorks.restore(saveData.ageWorks, world);

        // World units (older saves keep the ones the regenerated world spawned)
        if (Array.isArray(saveData.units)) world.units = SaveLoad.restoreUnits(saveData.units);
        // The roads' trade record (older saves: a blank one; no traders on the road yet)
        MerchantCaravans.restore(saveData.merchantTrade, world);
        RoadTraffic.restore(saveData.roadTraffic, world);
        // The markets' news abroad (older saves: none — the first is found on the next weekly look)
        PriceNews.restore(saveData.priceNews, world);
        // The courier houses (older saves: none — the first are founded on the next days)
        Couriers.restore(saveData.post, world);
        Hospitality.restore(saveData.hospitality, world);
        InnGuests.restore(saveData.innGuests, world);
        ChurchDepth.restore(saveData.churchDepth, world);
        Dawn.restore(saveData.dawn, world);
        world.barter = saveData.barter && typeof saveData.barter === 'object' ? saveData.barter : null;
        // The map units' crews' books (older saves: none — counted afresh from here)
        world.unitCrews = saveData.unitCrews && typeof saveData.unitCrews === 'object' ? { fallen: 0, returned: 0, settled: 0, ...saveData.unitCrews } : undefined;
        // An older save of a world begun at the dawn: barter brought in, once (world/barter.js)
        if (!world.barter) Barter.migrate(world, saveData.generationParams || world.generationParams);
        // The labour news (older saves: none)
        Labour.restore(saveData.labour, world);
        // The settlers & borders policy and the great flows (older saves: open gates, no grants)
        Migration.restore(saveData.migration, world);
        TownPoor.restore(saveData.townPoor, world);
        // The hinterland (older saves: none — the sites are derived from the terrain on the next day)
        Hinterland.restore(saveData.hinterland, world);
        Mineworks.restore(saveData.mineworks, world);
        // Trade policy news (older saves: none; realms set their policy on their next turn)
        TradePolicy.restore(saveData.tradePolicy, world);
        // The harvests (older saves: none — the next day sows and the towns derive their fields)
        Harvests.restore(saveData.harvests, world);
        // The harried countryside (older saves: none)
        Harrying.restore(saveData.harrying, world);
        // The grain dealers (older saves: none)
        Engrossing.restore(saveData.engrossing, world);
        // The roads the player built: real road hexes again in the regenerated world
        Infrastructure.restoreRoads(world);
        // The roads (older saves: none — their state is derived from the roads on first use)
        Transport.restore(saveData.transport, world);
        // The economic indices and the fashions (older saves: none yet — measured on the next week)
        EconomyIndex.restore(saveData.economy, world);
        Fashions.restore(saveData.fashions, world);
        // The realms' coin (older saves: none — each realm is seeded afresh at the world's norm on the next week)
        MoneySupply.restore(saveData.money, world);
        // The crowns' tax farms and news (older saves: none — every realm opens its books on the next day)
        Fiscal.restore(saveData.fiscal, world);
        // The estates (older saves: none — every town's estates are derived on the next day)
        Estates.restore(saveData.estates, world);
        // The deer killed (older saves: none — every herd whole)
        world.wildlife = saveData.wildlife && typeof saveData.wildlife === 'object' ? saveData.wildlife : {};
        // The gates left open (older saves: none — every gate stands shut)
        world.gates = saveData.gates && typeof saveData.gates === 'object' ? saveData.gates : {};
        // The trees felled (older saves: none — the woods stand whole)
        world.felled = saveData.felled && typeof saveData.felled === 'object' ? saveData.felled : {};
        // The holes in the ice (older saves: none)
        world.iceHoles = saveData.iceHoles && typeof saveData.iceHoles === 'object' ? saveData.iceHoles : {};
        // The mines (older saves: none — the rock stands whole)
        world.mines = saveData.mines && typeof saveData.mines === 'object' ? saveData.mines : {};
        // The insides of buildings visited (older saves, or another version: none — each planned afresh and kept from the next visit)
        InteriorRecords.restore(saveData.interiors, world);
        // The player's burials (older saves: none)
        world.burials = saveData.burials && typeof saveData.burials === 'object' ? saveData.burials : {};
        // The player's caches (older saves: none)
        world.caches = saveData.caches && typeof saveData.caches === 'object' ? saveData.caches : {};
        // The lost goods' ledger (older saves: none — the old world's seeding is counted afresh on first use)
        LostHoards.restore(saveData.lostHoards, world);
        // The open field's cairns (older saves: none)
        world.fieldMarks = saveData.fieldMarks && typeof saveData.fieldMarks === 'object' ? saveData.fieldMarks : {};
        // Things adrift on the rivers (older saves: none)
        RiverDrift.restore(saveData.riverDrift, world);
        // Goods left on the ground (older saves: none)
        GroundGoods.restore(saveData.groundGoods, world);
        // The fish traps (older saves: none)
        FishTraps.restore(saveData.fishTraps, world);
        // The wilderness stocks (older saves: none — every tile full)
        Ecology.restore(saveData.ecology, world);
        // What was built by hand (older saves: nothing)
        HandBuilding.restore(saveData.handBuilt, world);
        RiverLife.restore(saveData.riverLife, world);
        // The chronicler's prose (older saves: none — the Annals' scribe writes again)
        LlmProse.restore(saveData.prose, world);
        // The crises (older saves: none yet; the first is scheduled on the next day)
        Crises.restore(saveData.crises, world);
        // The unions on record (older saves: none; the realms' own records ride on the kingdoms)
        RealmUnions.restore(saveData.realmUnions, world);
        // The blood feuds (older saves: none sworn yet)
        BloodFeuds.restore(saveData.bloodFeuds, world);
        // The bowstrings, the tombs and the struck names (older saves: none)
        Fratricide.restoreWorld(saveData.fratricide, world);
        CadaverSynod.restore(saveData.cadaverSynod, world);
        Damnatio.restoreState(saveData.damnatio, world);
        // The sees and their holy wars, the inquisitors (older saves: none — the sees are raised on the next week)
        HolyWars.restore(saveData.holyWars, world);
        // The leagues against AI realms (older saves: none sworn yet)
        Coalitions.restoreRealms(saveData.realmLeagues, world);
        Inquisition.restore(saveData.inquisition, world);
        // The named regions and seas (older saves: none)
        NamedLegacy.restore(saveData.namedLegacy, world);
        GeoNames.restore(saveData.geography, world);
        // The last crisis (older saves: none, the reckoning starts from nothing)
        LastCrisis.restore(saveData.lastCrisis, world);
        // Martyrs' shrines and the realms' scaffolds (older saves: none)
        Executions.restoreWorld(saveData.executions, world);
        // The dead on show (older saves: none)
        Gibbets.restoreWorld(saveData.gibbets, world);
        // The stakes and the blinded columns (older saves: none); the realms' battles feed the captives' inbox again
        world.prisonerFates = saveData.prisonerFates ? JSON.parse(JSON.stringify(saveData.prisonerFates)) : undefined;
        if (world.prisonerFates) WarStakes.state(world);
        world.captivesFeed = [];
        // The realms' broken lines feed the decimation inbox again (player/decimation.js)
        world.routFeed = [];
        // The realms' flayings, the haunted towns (older saves: none)
        Flaying.restore(saveData.flaying, world);
        Immurement.restore(saveData.immurement, world);
        // The crown's convict gangs (older saves: none)
        PenalLabour.restore(saveData.penal, world);
        SeaWrecks.restore(saveData.seaWrecks, world);
        NavyHands.restore(saveData.seaPrisoners, world);
        // The commons' grievances and risings (older saves: none — grievance gathers from the next week)
        PeasantRevolts.restore(saveData.peasantRevolts, world);
        // The climate's eras (older saves: none recorded — the curve is the seed's, so it runs on the same)
        Climate.restore(saveData.climate, world);
        // The calamities (older saves: none — the first begin from the next week)
        Calamities.restore(saveData.calamities, world);
        // The price anchors (older saves: none - they start again from the data prices), the markets bound to them
        PriceAnchors.restore(saveData.priceAnchors, world);
        // The timeline (older saves: none — recording begins on the next day)
        RealmTimeline.restore(saveData.timeline, world);
        // Never hand out an id the save already used
        if (typeof saveData.idCounter === 'number') {
            Utils.setIdCounter(Math.max(Utils.getIdCounter(), saveData.idCounter));
        }
        // The settlement scan changed under any cache
        if (typeof world.invalidateSettlements === 'function') world.invalidateSettlements();
    },

    /**
     * Markets after a load. Each settlement's goods market (stock, trend,
     * shortages, trade links — world/settlementMarket.js) travels with its
     * tile; settlements from older saves get one at its equilibrium here,
     * their old bought-counters (marketStock) and unread stockpiles dropped.
     * The old regional supply/demand table (saveData.markets) is retired:
     * prices now come from the settlements' own stock. Call after
     * MarketDynamics.initialize().
     */
    restoreMarkets(saveData, world = null) {
        MarketDynamics.regionalMarkets = {};
        if (!world || typeof world.getSettlementViews !== 'function') return;
        for (const s of world.getSettlementViews()) SettlementMarket.ensure(s);
        // Each town's classes, wages and welfare travel with it (settlement.labour);
        // towns from older saves derive theirs from their people on the next
        // labour day (Labour.processDay → TownLabour.ensure)
    },

    /** Put back terrain the player cleared or levelled. */
    _restoreTerraform(tile, saved) {
        const type = saved.terrain && Object.values(Terrain.TYPES).find(t => t && t.id === saved.terrain);
        if (type) tile.terrain = type;
        tile.resource = saved.resource || null;
        if (typeof saved.elevation === 'number') tile.elevation = saved.elevation;
        tile.terraformed = true;
    },

    /**
     * Restore player from save data
     */
    restorePlayer(saveData, player, world = null) {
        // (the purse in kind off first, so the saved coin isn't paid out as goods — world/barter.js)
        Barter.uninstall(player);
        Object.assign(player, saveData);
        // Today's tally is always open (older saves kept null: writes before the first close were lost)
        if (!player.financeToday || typeof player.financeToday !== 'object') player.financeToday = {};
        for (const side of ['income', 'expenses']) if (!player.financeToday[side] || typeof player.financeToday[side] !== 'object') player.financeToday[side] = {};

        // Backfill firstName/lastName from name for older saves
        if (!player.firstName && player.name) {
            const parts = player.name.split(' ');
            player.firstName = parts[0] || 'Wanderer';
            player.lastName = parts.slice(1).join(' ') || '';
        }

        // The hunt's old 'hides' / 'feathers' / 'antlers' are the market's hide, feather and antler now
        PlayerInventory.renameLegacy(player);

        // How wet you were (player/wetness.js): 0..100, dry when missing or bad; soaked through,
        // the soaked notice already given (so it tells you once you have dried)
        {
            const w = Number(saveData && saveData.wetness);
            player.wetness = Number.isFinite(w) ? Math.max(0, Math.min(100, Math.round(w * 100) / 100)) : 0;
            player._wetTold = player.wetness >= 75;
        }

        // Ship crews and naval units (backfills crews for saves from before them)
        Ships.restoreFromSave(player);

        // Restore the House (backfills a blank for legacy saves without one)
        if (typeof House !== 'undefined') {
            House.deserialize(player, null, saveData.house);
        }
        // The House's cadet branches ride with it (house.cadets; their retinues in world.units)
        CadetBranches.loadState(player);

        // Restore title progress (convert Arrays back to Sets)
        if (typeof Titles !== 'undefined' && player.titleProgress) {
            player.titleProgress = Titles.deserializeProgress(player.titleProgress);
        }

        // Initialize title fields if missing
        if (typeof Titles !== 'undefined') {
            Titles.initialize(player);
        }

        // Restore quests (convert Array back to Set)
        if (player.quests && player.quests.settlementsVisited) {
            player.quests.settlementsVisited = new Set(player.quests.settlementsVisited);
        }

        // Restore discoveredLore (convert Array back to Set)
        if (player.discoveredLore && Array.isArray(player.discoveredLore)) {
            player.discoveredLore = new Set(player.discoveredLore);
        } else {
            player.discoveredLore = new Set();
        }

        // Restore discoveredHolySites (convert Array back to Set)
        if (player.discoveredHolySites && Array.isArray(player.discoveredHolySites)) {
            player.discoveredHolySites = new Set(player.discoveredHolySites);
        } else {
            player.discoveredHolySites = new Set();
        }

        // Restore discoveredExtinctFaiths (convert Array back to Set)
        if (player.discoveredExtinctFaiths && Array.isArray(player.discoveredExtinctFaiths)) {
            player.discoveredExtinctFaiths = new Set(player.discoveredExtinctFaiths);
        } else {
            player.discoveredExtinctFaiths = new Set();
        }

        // Restore espionage system state
        if (typeof Espionage !== 'undefined') {
            Espionage.loadState(player);
        }

        // Restore festivals state
        if (typeof Festivals !== 'undefined') {
            Festivals.loadState(player);
        } else if (!player.festivals || typeof player.festivals !== 'object') {
            player.festivals = {
                hosted: 0,
                successfulContests: 0,
                diplomacyEvents: 0,
                sabotageEvents: 0,
                moraleBoostDays: 0,
                moraleBoostValue: 0,
                lastHostedDay: -999,
                history: [],
            };
        }

        // Restore councils/parliament system state
        if (typeof Councils !== 'undefined') {
            Councils.loadState(player);
        }

        // Restore gossip system state
        Gossip.loadState(player);

        // Earned traits (backfills a blank record for saves from before them)
        Traits.loadState(player);
        // The underworld (backfills a blank record for saves from before it)
        Underworld.loadState(player);
        // Court petitions — older saves have none (backfilled lazily once there is state)
        if (player.petitions) Petitions.loadState(player);
        else player.petitions = null;
        // Delves — older saves have none (backfills a blank record)
        Delves.loadState(player);
        // Ailments — older saves have none; legacy delve injuries are folded in
        Ailments.loadState(player, world);
        // Claims & Crowns — older saves get a blank record (and a crown if they
        // had founded a kingdom with the old Form Kingdom action)
        Throne.load(player, world);
        // Origin, difficulty, victory goal: older saves are the Wanderer on Normal with no goal
        Difficulty.state(player);
        Kingship.load(player, world); // the royal court rides inside player.throne
        // Holdings — older saves have none; owned settlements get a blank record and fresh effects
        Holdings.loadState(player, world);
        // Rival adventurers — older saves get a blank record (the cast arrives next day)
        Rivals.loadState(player);
        Whispers.loadState(player);
        // Devotion, the soul pact, books, feasts — older saves have none (each backfills lazily)
        Devotion.loadState(player);
        SoulPact.loadState(player);
        Books.loadState(player);
        Feasts.loadState(player);
        // Local fame — older saves start with no inn favours taken
        Fame.restore(player, player.fame);
        // Court letters — older saves get a blank inbox (the first letter comes on schedule)
        CourtLetters.loadState(player);
        // The regency — older saves have none (null); a child's fosterings, commissions and record
        // ride inside player.children (child.upbringing.agency, backfilled by HeirAgency.ensure)
        Regency.loadState(player);
        // Abdications — older saves have none (null)
        Abdication.loadState(player);
        // Leagues and rival agents — older saves get blank records (the realms take their measure next week)
        Coalitions.loadState(player);
        RivalAgents.loadState(player);
        // Nemeses — older saves get a blank record
        Nemesis.loadState(player);
        // Friends & Bonds — older saves have none (formed from the relationships next day)
        Bonds.loadState(player);
        // The crowns' long charge sheets and the blood debts — older saves get a blank record
        Wanted.loadState(player);
        // The House's unfinished business — older saves get a blank record
        HouseQuests.loadState(player);
        // Mail sent — older saves get a blank record
        Mail.loadState(player);
        // Sagas — older saves get a blank record (the first saga starts on schedule)
        Sagas.loadState(player);
        // Sieges — older saves get a blank record
        Sieges.loadState(player);
        // Atrocities — older saves get a blank record
        Atrocities.loadState(player);
        // Sieges of your holdings — the ledger on player.realmWars, backfilled for older saves
        HoldingSieges.loadState(player);
        // Uncharted lands — older saves get a blank record (the places are chosen next day)
        Discovery.loadState(player);
        // Merchant houses — older saves have none (stays null until a charter or company)
        MerchantHouses.loadState(player);
        // Heralds — older saves get a blank record (the first tick only takes a snapshot)
        Heralds.loadState(player);
        // Patronage — older saves get a blank record (no clients, no works)
        Patronage.loadState(player);
        // Outlaw lairs — older saves get a blank record (lairs take root on the next tick)
        OutlawLairs.loadState(player);
        // Banks, Credit & Coin — older saves get a blank record and their banking
        // houses; loans from the old royal banks (player.loans) are folded in
        Finance.loadState(player, world);
        // Merchant Prince — older saves have none (stays null until the first works, lease or contract)
        MerchantPrince.loadState(player);
        // Town guilds — older saves have none (stays null until the player joins one; towns form theirs on their next turn)
        Guilds.loadState(player);
        // The price book — older saves start a blank one (filled on the next visit)
        PriceKnowledge.loadState(player);
        // Price letters and correspondents — older saves have none
        PriceNews.loadPlayer(player);
        // Trade policy — older saves have no ledger (goods already carried count as home-bought)
        TradePolicy.loadPlayer(player);
        // The Economic Chronicle — older saves start a blank record (the gazette is read on the next market visit)
        EconomyChronicle.loadState(player);
        // Underwriters, bills & the Bourse — older saves have none (set up on the next daily tick)
        Underwriting.loadState(player, world);
        Bills.loadState(player);
        Bourse.loadState(player);
        LossBook.loadState(player);
        // Specie & mints — older saves have none (set up on the first dealing)
        Mints.loadState(player);
        // Land & putting-out — older saves have none (a blank record)
        LandMarket.loadState(player);
        // First Steps — older saves get the guidance switched off for good (no tutorial mid-game)
        FirstSteps.loadState(player);
        // The Season's Reckoning — older saves start their record on load
        Reckoning.loadState(player, world);

        // Travel party fallback for older saves
        if (!Array.isArray(player.travelParty)) {
            player.travelParty = [];
        }
        // Companions: backfill bookkeeping, and a deterministic personality (hash of
        // the id) for companions recruited before personalities existed
        Companions.loadState(player);
        // Heirs: every child gets an upbringing record (grown ones count as of
        // age); the House gets its reign records (systems/legacy.js)
        Upbringing.loadState(player);
        Legacy.ensure(player, world);

        if (player.landTaxBonus == null) player.landTaxBonus = 0;
        if (player.mount === undefined) player.mount = null;

        // Economy 2.0 fallbacks for older saves
        if (!Array.isArray(player.tradeRoutes)) player.tradeRoutes = [];
        if (!Array.isArray(player.smugglingRoutes)) player.smugglingRoutes = [];
        if (!player.auctions) {
            player.auctions = { active: [], won: [], nextRefreshDay: 1, nextId: 1, lastProcessedDay: 0 };
        } else {
            if (!Array.isArray(player.auctions.active)) player.auctions.active = [];
            if (!Array.isArray(player.auctions.won)) player.auctions.won = [];
            player.auctions.nextRefreshDay = player.auctions.nextRefreshDay || 1;
            player.auctions.nextId = player.auctions.nextId || 1;
            player.auctions.lastProcessedDay = player.auctions.lastProcessedDay || 0;
        }

        // Mercenary companies fallback
        if (!Array.isArray(player.mercenaryCompanies)) player.mercenaryCompanies = [];

        // Bounty hunter fallback
        if (!Array.isArray(player.activeBounties)) player.activeBounties = [];
        if (typeof player.bountiesCompleted !== 'number') player.bountiesCompleted = 0;
        if (typeof BountyHunting !== 'undefined') {
            BountyHunting.initialize(player);
        } else if (!player.bountyHunter || typeof player.bountyHunter !== 'object') {
            player.bountyHunter = {
                rank: 1,
                capturesTurnedIn: 0,
                capturesRecruited: 0,
                failedCaptures: 0,
                nextTargetId: 1,
                boardRefreshDay: 0,
                boardSettlementKey: '',
                boardOffers: [],
            };
        }

        // Needs system fallback for older saves
        if (!player.needs || typeof player.needs !== 'object') {
            player.needs = { hunger: 100, energy: 100, social: 100, fun: 100, hygiene: 100, comfort: 100 };
        }
        if (player._lastNeedDecayHour == null) player._lastNeedDecayHour = 8;
        if (typeof player._needHoursToday !== 'number') player._needHoursToday = 0;
        // Saves from before the needs system was switched on never carried the
        // flag — they get the default (on). An explicit opt-out is respected.
        if (typeof player.needsEnabled !== 'boolean') player.needsEnabled = true;
        for (const need of ['hunger', 'energy', 'social', 'fun', 'hygiene', 'comfort']) {
            if (!Number.isFinite(player.needs[need])) player.needs[need] = 100;
        }
        if (!player._needWarnings) player._needWarnings = {};

        // Legendary artifacts fallback
        if (!player.artifacts || typeof player.artifacts !== 'object') {
            player.artifacts = { fragments: {}, forged: [], discovered: [] };
        }
        if (!player.artifacts.fragments || typeof player.artifacts.fragments !== 'object') {
            player.artifacts.fragments = {};
        }
        if (!Array.isArray(player.artifacts.forged)) {
            player.artifacts.forged = [];
        }
        if (!Array.isArray(player.artifacts.discovered)) {
            player.artifacts.discovered = [];
        }

        // A world still bartering: the purse in kind back on, the saved coin kept aside (world/barter.js);
        // an older dawn save brought into barter turns the player's coin into goods, once
        if (world && world.barter && world.barter.migratePlayer) {
            delete world.barter.migratePlayer;
            Barter.beginPlayer(player, world);
        }
        if (world) Barter.syncPlayer(world, player);
    },

    /**
     * Export the ordinary save to a file (plain JSON, as before). Resolves true when one was written.
     */
    async exportSave() {
        const res = await SaveLoad.loadGame(SaveLoad.SAVE_KEY);
        if (!res.success) return false;
        const json = JSON.stringify(res.data);

        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `lord_of_realms_save_${Date.now()}.json`;
        a.click();

        setTimeout(() => URL.revokeObjectURL(url), 0);

        return true;
    },

    /**
     * Import a save file (plain JSON, or gzipped) into the ordinary slot.
     * Resolves (and calls back with) { success, data } or { success: false, error, quota }.
     */
    async importSave(file, callback = null) {
        const done = (r) => { if (typeof callback === 'function') callback(r); return r; };
        try {
            if (!file) return done({ success: false, error: 'No file chosen' });
            const buf = typeof file.arrayBuffer === 'function'
                ? await file.arrayBuffer()
                : await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = (e) => resolve(e.target.result);
                    reader.onerror = () => reject(new Error('Failed to read file'));
                    reader.readAsArrayBuffer(file);
                });
            const json = SaveStore.isGzip(buf) ? await SaveStore.gunzip(buf) : new TextDecoder().decode(buf);
            const saveData = JSON.parse(json);

            // Validate save data
            if (!saveData.version || !saveData.world || !saveData.player) {
                return done({ success: false, error: 'Invalid save file' });
            }
            // (an Ironman run's save is never loaded by hand)
            if ((saveData.meta && saveData.meta.ironman) || (saveData.world.run && saveData.world.run.ironman)) {
                return done({ success: false, error: 'An Ironman run cannot be imported' });
            }

            await SaveLoad._ready();
            await SaveStore.write(SaveLoad.SAVE_KEY, json, SaveLoad._infoOf(saveData, SaveLoad.SAVE_KEY));

            return done({ success: true, data: saveData });
        } catch (error) {
            const quota = SaveStore.isQuotaError(error);
            return done({ success: false, quota, error: quota ? SaveStore.QUOTA_MESSAGE : error.message });
        }
    },

    /**
     * Get save info without loading (from the save store's index). Resolves the entry or null.
     */
    async getSaveInfo(key = SaveLoad.SAVE_KEY) {
        const list = await SaveLoad.listSaves();
        return list.find(s => s.key === key) || null;
    },

    /** Every save on this machine for the save list: the ordinary slot and the Ironman one. */
    async listSaves() {
        let kept = [];
        try {
            await SaveLoad._ready();
            kept = await SaveStore.list();
        } catch (err) {
            console.error('[SaveLoad] could not list the saves', err);
        }
        const byKey = new Map();
        for (const m of kept) if (m && m.key) byKey.set(m.key, m);
        // (old localStorage saves not moved yet)
        for (const key of SaveLoad._legacyKeys()) {
            if (byKey.has(key)) continue;
            const json = SaveLoad._legacyJson(key);
            if (!json) continue;
            try { byKey.set(key, { ...SaveLoad._infoOf(JSON.parse(json), key), bytes: json.length, rawBytes: json.length, encoding: 'json', legacy: true }); } catch (err) { /* unreadable */ }
        }
        return [...byKey.values()]
            .filter(s => s.key === SaveLoad.SAVE_KEY || s.key === SaveLoad.IRONMAN_KEY)
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    },
};
