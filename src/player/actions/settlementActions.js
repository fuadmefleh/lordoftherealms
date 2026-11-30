// ============================================
// SETTLEMENT ACTIONS — Actions available inside settlements
// Called by PlayerActions.getAvailableActions in index.js.
// ctx = { isCity, isVillage, isEmptyColony, isPlayerSettlement, playerSettlementCount, playerKingdom, hasPlayerFoundedKingdom }
// ============================================

import { Hex } from '../../core/hex.js';
import { Arms } from '../../systems/arms.js';
import { Commissions } from '../../systems/commissions.js';
import { Colonization } from '../../world/colonization.js';
import { LegendaryArtifacts } from '../../systems/legendaryArtifacts.js';
import { Espionage } from '../../systems/espionage.js';
import { Ships } from '../../systems/ships.js';
import { Ports } from '../../systems/ports.js';
import { Housing } from '../../systems/housing.js';
import { Titles } from '../../systems/titles.js';
import { Festivals } from '../../systems/festivals.js';
import { RealmPolitics } from '../realmPolitics.js';
import { Generalship } from '../generalship.js';
import { RealmEscort } from '../realmEscort.js';
import { Throne } from '../../systems/throne.js';
import { Accession } from '../../systems/accession.js';
import { PlayerReligion } from '../playerReligion.js';
import { SeasonalWork } from '../seasonalWork.js';
import { Underworld } from '../../systems/underworld.js';
import { NpcTheft } from '../../systems/npcTheft.js';
import { Rivals } from '../../systems/rivals.js';
import { Hospitality } from '../../systems/hospitality.js';
import { MerchantHouses } from '../../systems/merchantHouses.js';
import { Ailments } from '../../systems/ailments.js';
import { Patronage } from '../../systems/patronage.js';
import { Finance } from '../../systems/finance.js';
import { Underwriting } from '../../systems/underwriting.js';
import { Bourse } from '../../systems/bourse.js';
import { Transport } from '../../world/transport.js';
import { GreatWorks } from '../../systems/greatWorks.js';
import { Mints } from '../../systems/mints.js';
import { Fiscal } from '../../systems/fiscal.js';
import { Estates } from '../../world/estates.js';
import { Lots } from '../../systems/lots.js';
import { HeldProperties } from '../heldProperties.js';
import { Bequests } from '../../systems/bequests.js';
import { Literacy } from '../../systems/literacy.js';
import { Graveyards } from '../../systems/graveyards.js';
import { TownCrimes } from '../../systems/townCrimes.js';
import { Illness } from '../../systems/illness.js';
import { Begging } from '../begging.js';
import { Livestock } from '../../systems/livestock.js';
import { Couriers } from '../../systems/couriers.js';
import { LandMarket } from '../../systems/landMarket.js';
import { PuttingOut } from '../../systems/puttingOut.js';
import { BackRooms } from '../../systems/backRooms.js';
import { PitFights } from '../../systems/pitFights.js';
import { PitRing } from '../../world/pitRing.js';
import { DataLoader } from '../../core/dataLoader.js';
import { Names } from '../../core/names.js';
import { Utils } from '../../core/utils.js';

export function addSettlementActions(actions, player, tile, world, ctx) {
    const { isCity, isVillage, isPlayerSettlement, playerSettlementCount, playerKingdom, hasPlayerFoundedKingdom } = ctx;
    // Note: empty colony case is handled in index.js before this function is called.

    // ── Recruit for your colony (at OTHER settlements) ──
    if (typeof Colonization !== 'undefined' && player.colonies && player.colonies.length > 0) {
        const hasEmptyColony = player.colonies.some(c => {
            const ct = world.getTile(c.q, c.r);
            return ct && ct.settlement && ct.settlement.colony && ct.settlement.population < 50;
        });
        // Only show if not standing in own colony
        const isOwnColony = tile.settlement.colony && tile.settlement.colony.isPlayerColony;
        if (hasEmptyColony && !isOwnColony) {
            actions.push({
                type: 'recruit_settlers',
                label: 'Recruit Settlers',
                icon: '📢',
                description: 'Spread word of your settlement and convince people to move there'
            });
        }
    }

    // Trade
    actions.push({
        type: 'trade',
        label: 'Trade Goods',
        icon: '⚖️',
        description: 'Buy and sell resources'
    });

    // The livestock market: beasts by the head, kept at a place of yours (systems/livestock.js)
    if (tile.settlement) {
        const pens = Livestock.market(world, tile.settlement, tile);
        if (pens.length) {
            actions.push({
                type: 'livestock_market',
                label: 'Livestock Market',
                icon: '🐄',
                description: `${pens.map(m => m.icon).join('')} ${pens.length} kind${pens.length === 1 ? '' : 's'} of beast for sale: buy and sell by the head`,
            });
        }
    }
    {
        const herds = Livestock.state(player).herds.filter(h => h.animals.length);
        if (herds.length) {
            const heads = herds.reduce((n, h) => n + h.animals.length, 0);
            actions.push({
                type: 'my_herds',
                label: 'Your Herds',
                icon: '🐑',
                description: `${heads} head at ${herds.length} place${herds.length === 1 ? '' : 's'}: fodder, births, eggs, milk and wool`,
            });
        }
    }

    // Recruit
    if (isCity || isVillage) {
        actions.push({
            type: 'recruit',
            label: 'Recruit Units',
            icon: '⚔️',
            description: isVillage ? 'Recruit local militia' : 'Hire soldiers for your army'
        });
    }

    // Contracts (Mercenaries)
    if (isCity || (isVillage && tile.settlement.population > 200)) {
        actions.push({
            type: 'contract',
            label: 'Mercenary Contracts',
            icon: '📜',
            description: 'Take on military work'
        });

        if (typeof LegendaryArtifacts !== 'undefined' && LegendaryArtifacts.hasForgeableArtifacts(player)) {
            actions.push({
                type: 'reforge_artifact',
                label: 'Reforge Artifacts',
                icon: '🛠️',
                description: 'Reforge legendary relics from recovered fragments'
            });
        }
    }

    // Preach
    actions.push({
        type: 'preach',
        label: 'Preach',
        icon: '🙏',
        description: 'Spread your faith and gain followers'
    });

    // The clergy of your own faith: ordain converts, pay them, send missionaries (player/faithClergy.js)
    if (player.religion) {
        actions.push({ type: 'faith_clergy', label: 'Your Clergy', icon: '🕯️', description: 'Ordain devout converts as priests of your faith; send them out as missionaries' });
    }

    // Denounce heresy — preach against the heretics troubling this realm
    const heresyHere = PlayerReligion.heresyAt(tile.settlement, world);
    if (heresyHere) {
        actions.push({
            type: 'denounce_heresy',
            label: 'Denounce Heresy',
            icon: '🔥',
            description: `Preach against the ${heresyHere.heresy.name} spreading through ${heresyHere.kingdom.name}`,
        });
    }

    // Physician / herbalist — when you or a companion need treatment (systems/ailments.js)
    if (Ailments.list(player).length > 0 || Ailments.sickCompanions(player).length > 0) {
        actions.push({
            type: 'seek_physician',
            label: isVillage ? 'See the Herbalist' : 'See a Physician',
            icon: '⚕️',
            description: 'Have your wounds and sickness treated (better in cities, and with medicine techs)'
        });
    }

    // Hire the town's tradesmen to work your goods: the mill, the baker, the smithy… (systems/commissions.js)
    {
        const waiting = Commissions.pending(player).filter(j => j.q === tile.q && j.r === tile.r);
        const ready = waiting.filter(j => Commissions.isReady(j, world)).length;
        actions.push({
            type: 'commissions',
            label: ready ? `Hire the Tradesmen (${ready} ready)` : 'Hire the Tradesmen',
            icon: '🏭',
            description: 'The mill grinds your grain, the baker bakes your bread, the smithy forges your iron… for gold, or a share of what they make',
        });
    }

    // The trade around the bench: tools and fittings, recipes to learn, hands, orders (player/craftWorks.js)
    actions.push({
        type: 'craft_works',
        label: 'Craft & Trade',
        icon: '⚒️',
        description: 'Mend your tools, fit out your workshop, learn new methods, set your hands to work and fill the orders of the town',
    });

    // Guest houses, inns and grand hotels (systems/hospitality.js): a room, a meal, a bath
    const lodgings = Hospitality.listAt(world, player, tile.q, tile.r);
    if (lodgings.length) {
        const own = lodgings.filter(v => v.owner === 'player');
        actions.push({
            type: 'lodging',
            label: lodgings.length === 1 ? `Lodge at ${lodgings[0].name}` : 'Find Lodgings',
            icon: '🛏️',
            description: `${lodgings.map(v => `${v.name} (${v.kindName})`).join(', ')}: a bed for the night, meals, baths and more`,
        });
        for (const v of own) {
            actions.push({
                type: 'manage_lodging',
                unitId: v.id,
                label: `Run ${v.name}`,
                icon: '📒',
                description: 'Your house: prices, staff, cleanliness, guests and takings',
            });
        }
    }

    // Building lots and houses in town (systems/lots.js): the ones you hold, everywhere — their state, tenants and rents
    {
        const held = Lots.holdingsView(world, player);
        // (captives in your cellars are kept on the same panel: systems/peopleCrimes.js)
        const cellars = player.peopleCrimes && Array.isArray(player.peopleCrimes.captives) ? player.peopleCrimes.captives.length : 0;
        if (tile.settlement && !held.length && !cellars) {
            // (none held yet: the way in — build housing to let, its lot bought with it)
            actions.push({
                type: 'town_lots',
                label: 'Build Housing to Let',
                icon: '🏘️',
                description: `Cottages, row houses, tenements, lodging houses, apartments in ${tile.settlement.name}: a lot bought for it, the rent from tenants' purses`,
            });
        } else if (held.length || cellars) {
            const here = held.filter(v => v.q === tile.q && v.r === tile.r).length;
            const tenants = held.filter(v => v.tenant).length;
            const owed = held.reduce((a, v) => a + (v.owed || 0) + (v.occupantOwed || 0), 0);
            actions.push({
                type: 'town_lots',
                label: 'Your Lots & Town Houses',
                icon: '🏘️',
                description: `${held.length} held${here ? `, ${here} here` : ''}${tenants ? `, ${tenants} let` : ''}${owed ? `, ${Utils.formatGold(owed)}g in arrears` : ''}${cellars ? `, ${cellars} in your cellars` : ''}: build housing to let, let, put out, sell`,
                notice: owed ? `${Utils.formatGold(owed)}g of rent in arrears` : null,
            });
        }
    }

    // Once your House's: an ended House's buildings standing for their new holders, and the
    // town's bequests at work (player/heldProperties.js, systems/bequests.js)
    if (tile.settlement) {
        const held = HeldProperties.near(world, tile.settlement);
        const bq = Bequests.view(tile.settlement);
        if (held.length || (bq && (bq.gifts.length || bq.building.length))) {
            const building = bq ? bq.building.filter(p => p.kind !== 'relief').length : 0;
            actions.push({
                type: 'former_holdings',
                label: held.length ? "Once Your House's" : "The Town's Bequests",
                icon: '🏚️',
                description: `${held.length ? `${held.length} building${held.length === 1 ? '' : 's'} of an ended House, held by others: buy back` : ''}${held.length && bq ? '; ' : ''}${bq ? `bequests: ${Utils.formatGold(bq.fund)}g in trust${building ? `, ${building} work${building === 1 ? '' : 's'} under way` : ''}` : ''}`,
            });
        }
    }

    // The town's sick: who is down with what, its healer, paying for physic and alms (systems/illness.js)
    if (tile.settlement && tile.settlement.folk && Illness.on()) {
        const v = Illness.view(world, tile.settlement);
        if (v.sick.length || v.out.length) {
            const worst = v.out[0];
            actions.push({
                type: 'town_sickness',
                label: 'The Sick of the Town',
                icon: worst ? worst.icon : '🤒',
                description: `${v.sick.length} sick${v.abed ? `, ${v.abed} abed` : ''}${worst ? ` — ${worst.name} is going round` : ''}: the healer's rounds, physic, alms`,
                notice: worst ? `${worst.name.charAt(0).toUpperCase() + worst.name.slice(1)} in town` : null,
            });
        }
    }

    // The churchyard, the bone trade, your burial grounds and your own dead (systems/graveyards.js)
    if (tile.settlement) {
        const kin = Graveyards.kinWaiting(player).length;
        const sites = Graveyards.sitesView(world, player).length;
        const work = Graveyards.digWork(world, tile.settlement);
        actions.push({
            type: 'graveyards',
            label: 'Graveyards & the Dead',
            icon: '⚰️',
            description: `The churchyard and the charnel house${work ? `, ${work} grave${work === 1 ? '' : 's'} to dig` : ''}${sites ? `, ${sites} work${sites === 1 ? '' : 's'} of yours` : ''}${kin ? `, ${kin} of yours awaiting burial` : ''}: plots, bones, burial grounds`,
            notice: kin ? `${kin} of your own awaiting burial` : work ? `${work} grave${work === 1 ? '' : 's'} to dig` : null,
        });
    }

    // Schools & Letters: who reads here, its schools, lessons, endowing a school (systems/literacy.js)
    // (offered in every town, walked through or not: the panel reckons its people when opened)
    if (tile.settlement && Literacy.config().enabled) {
        const line = Literacy.infoLine(world, tile.settlement);
        const sc = tile.settlement.folk && tile.settlement.folk.school;
        const mine = !!(sc && sc.endowed && !sc.endowed.closed);
        actions.push({
            type: 'town_school',
            label: 'Schools & Letters',
            icon: '📖',
            description: `${line ? `${line}: ` : ''}its schools, lessons for you, teach its children, ${mine ? 'the school you endowed' : 'endow a school'}`,
            notice: mine && sc.endowed.missed ? 'Your schoolmaster is unpaid' : null,
        });
    }

    // Tavern / Talk to Locals. A clan's camp at the dawn, or a world before the tavern's
    // age (data/dawn.json eraBuildings), has no tavern: its people talk round the fire
    const stl = tile.settlement;
    const tavernYear = (() => { const d = DataLoader._gamedata && DataLoader._gamedata.dawn; const y = d && d.eraBuildings && d.eraBuildings.since && d.eraBuildings.since.tavern; return Number.isFinite(y) ? y : 0; })();
    const noTavern = !!(stl && stl.dawnBorn && stl.campEra === true) || (Number.isFinite(world.year) && world.year < tavernYear);
    if (isCity && !noTavern) {
        actions.push({
            type: 'tavern',
            label: 'Visit the Tavern',
            icon: '🍺',
            description: 'Buy drinks and gather rumors and intelligence'
        });
    } else {
        actions.push({
            type: 'talk_locals',
            label: 'Talk to Locals',
            icon: '🗣️',
            description: 'Chat with villagers to learn news'
        });
    }

    // Espionage — requires espionage tech, available at cities
    if (isCity && typeof Espionage !== 'undefined' && Espionage.hasEspionageTech(player)) {
        actions.push({
            type: 'espionage_menu',
            label: 'Espionage Network',
            icon: '🕵️',
            description: 'Recruit spies, assign missions, and manage your shadow network'
        });
    }

    // Manage Spies — available anywhere if player has spies
    if (typeof Espionage !== 'undefined' && Espionage.hasEspionageTech(player)) {
        Espionage.initPlayer(player);
        if (player.espionage.spies.length > 0 || player.espionage.activeMissions.length > 0) {
            actions.push({
                type: 'manage_spies',
                label: 'Manage Spies',
                icon: '👁️',
                description: `View spy roster and active missions (${player.espionage.spies.length} spies)`
            });
        }
    }

    // Ship Passage (Coastal Settlements)
    const isCoastal = Hex.neighbors(tile.q, tile.r).some(n => {
        const nt = world.getTile(n.q, n.r);
        return nt && ['ocean', 'deep_ocean', 'coast', 'lake', 'sea'].includes(nt.terrain.id);
    });

    if (isCoastal) {
        actions.push({
            type: 'ship_passage',
            label: 'Pay for Passage',
            icon: '⛴️',
            description: 'Hire a ship to travel to another coastal settlement'
        });

        // The harbour as a place: harbourmaster, berths and dues, the slip, careening, the boats, the ferries (systems/ports.js)
        {
            const master = Ports.portAt(world, tile.q, tile.r) ? Ports.master(world, tile.settlement) : null;
            if (master) {
                const straits = Ports.straitOffers(world, player).length;
                const owed = Math.round((tile.settlement.harbourBook && tile.settlement.harbourBook.owed) || 0);
                actions.push({
                    type: 'harbour',
                    label: 'The Harbour',
                    icon: '⚓',
                    description: `${master.name}, the harbourmaster: berths, dues, the slip and the careening beach, the fishing boats${straits ? ', the ferry across the strait' : ''}`,
                    notice: owed > 0 ? `${owed}g owed` : null,
                });
            }
        }

        // Shipyard actions at coastal settlements
        if (typeof Ships !== 'undefined') {
            actions.push({
                type: 'visit_shipyard',
                label: 'Visit Shipyard',
                icon: '⚓',
                description: 'Buy, build, or manage ships at the docks'
            });
        }

        // Board own ship if docked here
        const dockedShips = typeof Ships !== 'undefined' ? Ships.getShipsAt(player, tile.q, tile.r) : [];
        if (dockedShips.length > 0) {
            actions.push({
                type: 'board_ship',
                label: 'Board Ship',
                icon: '🚢',
                description: 'Board one of your ships docked here'
            });
        }

        // Sailors sign on at the port where your short-handed ships lie
        const shortHanded = typeof Ships !== 'undefined' ? Ships.shortHandedAt(player, world, tile.q, tile.r) : [];
        if (shortHanded.length > 0) {
            const open = shortHanded.reduce((n, row) => n + row.open, 0);
            actions.push({
                type: 'hire_sailors',
                label: 'Hire Sailors',
                icon: '👥',
                description: `${open} berth${open === 1 ? '' : 's'} empty aboard ${shortHanded.map(row => row.ship.name).join(', ')}: sign on a crew at the docks`
            });
        }
    }

    // Housing actions at settlements
    if (typeof Housing !== 'undefined') {
        const ownedHere = Housing.getHouseAt(player, tile.q, tile.r);
        if (!ownedHere) {
            const available = Housing.getAvailableHouses(tile.settlement.type);
            if (available.length > 0) {
                actions.push({
                    type: 'buy_house',
                    label: 'Buy a House',
                    icon: '🏠',
                    description: 'Purchase a home in this settlement'
                });
            }
        } else {
            actions.push({
                type: 'manage_house',
                label: 'Manage House',
                icon: '🏠',
                description: 'Upgrade, repair, or sell your property'
            });
        }
    }

    // Your household: rooms, servants, guests and the larder of a home you own (player/household.js)
    if ((player.houses || []).some(h => h.q === tile.q && h.r === tile.r) || Object.values((player.household && player.household.homes) || {}).some(h => h.q === tile.q && h.r === tile.r)) {
        actions.push({
            type: 'my_household',
            label: 'Your Household',
            icon: '🏡',
            description: 'Lay out your rooms, keep servants and a larder, receive guests, show off heirlooms',
        });
    }

    // A joiner in every settlement: furniture for the homes you own (systems/furnishing.js)
    actions.push({
        type: 'furniture_maker',
        label: 'Furniture Maker',
        icon: '💺',
        description: 'Buy beds, chests, tables and hearths for your homes; sell pieces back',
    });

    // --- Early-Game Income: Settlement-based ---

    // Odd Jobs (always available in settlements)
    actions.push({
        type: 'odd_jobs',
        label: 'Look for Work',
        icon: '🔨',
        description: 'Take on a day job for modest pay'
    });

    // Spring: sow a village's fields for a share of the harvest
    if (SeasonalWork.canSignPlantingContract(player, tile.settlement, world).ok) {
        actions.push({
            type: 'planting_contract',
            label: 'Planting Contract',
            icon: '🌱',
            description: 'Help sow the fields: a small advance now, a share of the harvest in autumn'
        });
    }

    // Bounty Board (settlements post small tasks)
    actions.push({
        type: 'bounty_board',
        label: 'Notice Board',
        icon: '📋',
        description: 'Check the notice board for paid tasks and bounties'
    });

    // Begging for alms (player/begging.js): coppers and bread from the passers-by, at a cost to the name
    if (Begging.canBeg(player, world, tile.settlement).ok) {
        const spot = Begging.bestSpot(tile.settlement);
        actions.push({
            type: 'beg',
            label: 'Beg for Alms',
            icon: '🥣',
            description: `Half a day with a bowl at ${spot.label}: a few coppers or a loaf from the passers-by${Begging.isNoble(player, world) ? ' — and a scandal for one of your blood' : ', at a little cost to your name'}`
        });
    }

    // Busking / Street Performance
    actions.push({
        type: 'busking',
        label: 'Street Performance',
        icon: '🎭',
        description: 'Perform in the streets for tips and coin'
    });

    // Gambling (taverns in cities, informal in villages), where the law allows
    // it: where the realm or the town forbids gaming no gaming house opens, and
    // only a back room behind a legitimate front is left (systems/backRooms.js)
    const gaming = (isCity || isVillage) ? BackRooms.status(world, tile.settlement) : null;
    if (gaming && !gaming.legal) {
        const hidden = BackRooms.games(world, tile);
        if (hidden.length) {
            actions.push({
                type: 'gambling',
                label: 'Back-Room Game',
                icon: '🎲',
                description: `${gaming.why} A game runs behind ${hidden[0].front}, if you can get in.`
            });
        }
    } else if (isCity) {
        actions.push({
            type: 'gambling',
            label: 'Gambling Den',
            icon: '🎲',
            description: 'Try your luck at games of chance'
        });
    } else if (isVillage) {
        actions.push({
            type: 'gambling',
            label: 'Dice Game',
            icon: '🎲',
            description: 'Join the locals for a friendly wager'
        });
    }

    // The town's armourer: fitting, lining, rivets, arms painted, orders (systems/armourer.js)
    if (Arms.hasSmith(tile.settlement)) {
        actions.push({ type: 'armourer', label: 'The Armourer', icon: '🛡️', description: 'Have your arms cut to your measure, lined, re-riveted and tempered; paint your House\'s arms; order a piece; fit your soldiers\' kits' });
    }

    // Music and the stage, and the town's contests (systems/minstrelry.js, systems/contests.js)
    if (tile.settlement && tile.settlement.folk) {
        actions.push({ type: 'minstrel', label: 'Music & the Stage', icon: '🎵', description: 'Learn an instrument and songs, play the taverns and courts, have ballads made, lead a troupe of players' });
        actions.push({ type: 'contests', label: 'Contests & Games', icon: '🏆', description: 'Wrestling, archery, races, the cooks and brewers tables on festival days; tafl and merels at the tavern board' });
    }

    // The town's fighting pit: tonight's card, the book, the fighters, the bear and the birds (systems/pitFights.js);
    // where the law bans it, a cellar behind some honest front
    if (tile.settlement && tile.settlement.folk && (tile.settlement.pit || PitFights.keepsPit(tile.settlement))) {
        const pit = PitFights.ensure(world, tile.settlement);
        if (pit) {
            const night = PitRing.nightOf(tile.settlement, world.day || 0);
            actions.push({
                type: 'fight_pit',
                label: pit.underground ? 'The Cellar Pit' : 'The Fighting Pit',
                icon: '🥊',
                description: `${pit.underground ? `Behind ${pit.front}, since the law forbids it: ` : ''}${night.fight ? 'bouts tonight — bet, watch, or fight' : 'men, the bear and the birds on fight nights'}`,
            });
        }
    }

    // --- Social / Political ---

    // Donate / Charity (at settlements)
    if (player.gold >= 10) {
        actions.push({
            type: 'donate',
            label: 'Donate to the Poor',
            icon: '💝',
            description: 'Give gold to the less fortunate for karma and reputation'
        });
    }

    // Pledge Allegiance (at capitals, if unaligned)
    if (tile.settlement.kingdom && !player.allegiance) {
        actions.push({
            type: 'pledge_allegiance',
            label: 'Pledge Allegiance',
            icon: '🏛️',
            description: `Swear fealty to the kingdom of ${tile.settlement.name}`
        });
    }

    // Army Command — a commission in a realm's army (player/generalship.js):
    // sought at a capital, commanded from anywhere the host is
    {
        const held = Generalship.state(player);
        const seekHere = !held && Generalship.enabled() && tile.settlement.kingdom != null
            && (() => { const k = world.getKingdom(tile.settlement.kingdom); return !!(k && k.capital && k.capital.q === tile.q && k.capital.r === tile.r); })();
        if (held || seekHere) {
            actions.push({
                type: 'army_command',
                label: held ? 'Army Command' : 'Seek a Commission',
                icon: '🎖️',
                description: held ? `Command your host in the army of ${held.kingdomName}` : 'Serve in the realm\'s army: command its soldiers and rise through its ranks',
            });
        }
    }

    // The household guard a realm keeps for its lords and its crown (player/realmEscort.js)
    if (RealmEscort.guard(player) || RealmEscort.standing(player, world)) {
        const hg = RealmEscort.guard(player);
        actions.push({
            type: 'household_guard',
            label: 'Household Guard',
            icon: '🛡️',
            description: hg ? RealmEscort.hudLine(player) : 'The realm keeps a guard for one of your rank: ask for it',
        });
    }

    // Wars of the realms — follow the wars, broker peace, campaign for your liege
    const allianceHere = tile.settlement.kingdom ? RealmPolitics.allianceCandidates(world, tile.settlement.kingdom).length > 0 : false;
    if (RealmPolitics.activeWars(world).length > 0 || RealmPolitics.truces(world).length > 0 || allianceHere) {
        const campaign = RealmPolitics.campaignOptions(player, world);
        actions.push({
            type: 'realm_wars',
            label: 'Wars of the Realm',
            icon: '⚔️',
            description: campaign
                ? `${campaign.liege.name} is at war — join the campaign, or broker peace between crowns`
                : allianceHere
                    ? 'Follow the wars between kingdoms, broker peace, or forge alliances'
                    : 'See the wars between kingdoms and try to broker peace',
        });
    }

    // A fallen kingdom's old town — fund the rising
    if (RealmPolitics.restorationTarget(player, world, tile)) {
        const t = RealmPolitics.restorationTarget(player, world, tile);
        actions.push({
            type: 'fund_restoration',
            label: `Restore ${t.fallen.name}`,
            icon: '🔥',
            description: `This town once belonged to the fallen ${t.fallen.name}. Fund a rising against ${t.occupier.name}.`,
        });
    }

    // Rival adventurers resting in town, and the Hall of Heroes (systems/rivals.js)
    const rivalsHere = Rivals.rivalsAt(player, world, tile.q, tile.r);
    if (rivalsHere.length) {
        actions.push({
            type: 'rivals_here',
            label: `Adventurers Here (${rivalsHere.length})`,
            icon: '🗡️',
            description: `${rivalsHere.map(r => r.name).join(', ')}: talk, duel, team up, hire, race or sabotage`,
        });
    }
    if (Rivals.state(player).initialized) {
        actions.push({
            type: 'hall_of_heroes',
            label: 'Hall of Heroes',
            icon: '🏆',
            description: 'Your renown ranked against the rival adventurers of the realm, and their latest deeds',
        });
    }

    // The trading company (systems/merchantHouses.js) — once there's one, a
    // charter or an office, or the purse to think about it
    const company = MerchantHouses.company(player);
    if (company || MerchantHouses.hasCharter(player) || MerchantHouses.officeCharter(player) || (player.gold || 0) >= 1500) {
        const post = company && MerchantHouses.postAt(player, tile.q, tile.r);
        actions.push({
            type: 'trading_company',
            label: company ? 'Trading Company' : 'Found a Trading Company',
            icon: '⚖️',
            description: company
                ? `${company.name}: ${company.posts.length} post(s), ${Utils.formatGold(company.capital)}g capital${post ? ' — your factor here' : ''}. Orders, ledger, contracts, rivals, investments`
                : 'Charter a merchant house: factors in towns, supply contracts, rival houses and royal ventures',
        });
    }

    // Patronage & Great Works (systems/patronage.js) — a town's salon, your
    // clients and Great Works, once there is a salon here or business to see to
    const pat = player.patronage;
    const patBusy = !!(pat && ((pat.clients || []).length || (pat.projects || []).length || (pat.gallery || []).some(g => !g.donatedTo)));
    if (patBusy || Patronage.hasSalon(tile) || Patronage.siteAt(player, world, tile.q, tile.r)) {
        const n = pat && pat.clients ? pat.clients.length : 0;
        actions.push({
            type: 'patronage',
            label: 'Patronage & Great Works',
            icon: '🎨',
            description: n
                ? `${n} client(s) in your service: commissions, Great Works, the gallery, the wonders of the world`
                : 'Take artists, scholars, architects, physicians and chroniclers into your service, and raise Great Works',
        });
    }

    // Banks, Credit & Coin (systems/finance.js) — a banking house's seat or one
    // of its branches in its realm's cities, or debts to see to anywhere
    const banksHere = Finance.banksAt(player, world, tile);
    const fin = player.finance;
    const owes = !!(fin && Array.isArray(fin.loans) && fin.loans.some(l => l && l.overdue > 0));
    if (banksHere.length || owes) {
        // (named for the house seated here, else the realm's own, before the foreign agents)
        const b = banksHere.find(x => x.q === tile.q && x.r === tile.r)
            || banksHere.find(x => tile.settlement.kingdom != null && x.kingdomId === tile.settlement.kingdom)
            || banksHere[0];
        actions.push({
            type: 'bank',
            label: b ? b.name : 'Your Debts',
            icon: '🏦',
            description: b
                ? `Deposits, loans, royal bonds and your credit report${banksHere.length > 1 ? ` (${banksHere.length} houses here)` : ''}`
                : 'You are behind on a loan: pay before the bailiffs come',
        });
    }

    // Charter a banking house of your own (Finance.foundBank) — in a city or
    // capital with no house seated, once you have the purse to think about it
    const ownBank = Finance.ownBank(player);
    const seatTypes = Finance.cfg('playerBank').seatTypes || ['capital', 'city'];
    if (!ownBank && seatTypes.includes(tile.settlement.type) && (player.gold || 0) >= Finance.cfg('playerBank').minCapital
        && !banksHere.some(b => b.q === tile.q && b.r === tile.r)) {
        actions.push({
            type: 'found_bank',
            label: 'Charter a Bank',
            icon: '🏛️',
            description: 'Found your own banking house: take the town’s deposits, lend to merchants and crowns, and keep the profit (and the risk)',
        });
    }

    // Underwriters (systems/underwriting.js) — a banking house's desk or an
    // underwriters' guild at a great port; the Bourse (systems/bourse.js) in the greatest capitals
    const uwHere = Underwriting.underwritersAt(player, world, tile);
    if (uwHere.length) {
        const covers = Underwriting.summary(player, world).covers;
        actions.push({
            type: 'underwriter',
            label: 'Underwriters',
            icon: '🛡️',
            description: covers ? `${covers} cover(s) held: quotes, claims and the offices` : `Insure ships, caravans, stock, works and crops with ${uwHere[0].name}`,
        });
    }
    // Roads & Public Works (world/transport.js, systems/publicWorks.js): the roads out of
    // town, repairs, highways, bridges, canals and harbour works, the player's toll works
    if (world && tile.settlement) {
        const roads = Transport.segmentsOf(world, tile.settlement.q != null ? tile.settlement.q : tile.q, tile.settlement.r != null ? tile.settlement.r : tile.r);
        const bad = roads.filter(sg => Transport.band(Transport.segState(world, sg)) !== 'good').length;
        actions.push({
            type: 'public_works',
            label: 'Roads & Public Works',
            icon: '🛣️',
            description: roads.length
                ? `${roads.length} road(s) out of town${bad ? `, ${bad} in poor repair or closed` : ''}: fund repairs, highways, bridges, canals; collect tolls`
                : 'No made road here: fund a canal or harbour works, see the roads of the realm',
        });
    }
    // Works of the Ages: great works rising over generations near here, your House's pledges (systems/greatWorks.js)
    if (world && tile.settlement && GreatWorks.enabled()) {
        const near = GreatWorks.nearby(world, player);
        const rising = near.filter(d => d.status === 'building' || d.status === 'stalled');
        const mine = near.filter(d => d.mine);
        actions.push({
            type: 'great_works',
            label: 'Works of the Ages',
            icon: '🏛️',
            description: rising.length
                ? `${rising.length} great work(s) rising near here${mine.length ? `, ${mine.length} with your House's pledge` : ''}: pledge, see the funders, found one`
                : 'Found a cathedral, university, bridge, canal, walls or harbour that will take a generation',
            notice: mine.some(d => d.mine.missed) ? 'A pledge of your House is falling short' : null,
        });
    }
    const exchange = Bourse.exchangeAt(player, world);
    if (exchange) {
        actions.push({
            type: 'bourse',
            label: `The Bourse of ${exchange.name}`,
            icon: '📈',
            description: 'Shares in the merchant houses, the banks and the chartered companies; float your own company',
        });
    }
    // The realm's mint at its capital (systems/mints.js): sell bullion, lease it, the coin of every realm
    const mintHere = Mints.enabled() ? Mints.mintAt(world, tile) : null;
    if (mintHere) {
        const pur = mintHere.kingdom.finance && mintHere.kingdom.finance.purity != null ? mintHere.kingdom.finance.purity : 1;
        actions.push({
            type: 'mint',
            label: `The Mint of ${Names.realm(mintHere.kingdom.name)}`,
            icon: '💰',
            description: `Coin of ${Math.round(pur * 100)}% silver: sell gold and silver to the mint, lease it, and see every realm's coin and prices`,
        });
    }

    // The crown's treasury (systems/fiscal.js): at a capital, where its taxes are at auction,
    // where you farm them, or in the realm you rule
    if (world && Fiscal.enabled() && tile.settlement && tile.settlement.kingdom != null) {
        const kid = tile.settlement.kingdom;
        const lots = Fiscal.lots(world, kid);
        const farms = Fiscal.playerFarms(world).filter(f => f.kid === kid);
        const realm = world.getKingdom ? world.getKingdom(kid) : null;
        const capital = realm && realm.capital && realm.capital.q === tile.q && realm.capital.r === tile.r;
        if (capital || lots.length || farms.length || Fiscal.ruledKingdom(player, world) === realm) {
            actions.push({
                type: 'treasury',
                label: `The Treasury of ${realm ? realm.name : 'the realm'}`,
                icon: '🧾',
                description: lots.length ? `${lots.length} town's taxes at auction: bid to farm them; the crown's budget line by line`
                    : farms.length ? `Your tax farm(s) here: how hard your collectors press; the crown's budget` : 'The crown’s taxes, wages and debts line by line; every realm’s purse',
            });
        }
    }

    // Estates & land (world/estates.js, systems/landMarket.js): the estates about the town, the
    // land market; the putting-out system (systems/puttingOut.js): the cottagers' spinning and weaving
    if (Estates.enabled() && tile.settlement) {
        const ests = Estates.estatesOf(world, tile.settlement.q != null ? tile.settlement.q : tile.q, tile.settlement.r != null ? tile.settlement.r : tile.r);
        const forSale = ests.filter(e => LandMarket.listing(world, e.id)).length;
        const mine = ests.filter(e => e.holder === 'player').length;
        actions.push({
            type: 'estates',
            label: 'Estates & Land',
            icon: '🌾',
            description: ests.length
                ? `${ests.length} estate(s) about the town${mine ? `, ${mine} yours` : ''}${forSale ? `, ${forSale} for sale` : ''}: tenants, rents, land values; buy, improve, enclose`
                : 'The farmland about the town and who holds it',
        });
        const ready = PuttingOut.batches(player, tile.settlement.q, tile.settlement.r).filter(b => b.done).length;
        actions.push({
            type: 'putting_out',
            label: 'Put Out Work',
            icon: '🧶',
            description: ready ? `Cloth ready to collect (${ready} batch(es))` : `Put out wool and flax to ${PuttingOut.households(tile.settlement)} cottage households to spin and weave for a piece rate`,
        });
    }

    // Claims & Crowns — once there is a claim, a crisis, a war for a throne or a crown
    if (Throne.hasBusiness(player, world)) {
        const ruled = Throne.ruledKingdom(player, world);
        actions.push({
            type: 'claims_crowns',
            label: 'Claims & Crowns',
            icon: '👑',
            description: ruled ? `Rule ${ruled.name}: policies, levy and diplomacy` : 'Your claims on thrones, succession crises and the war for a crown',
        });
        if (ruled) {
            actions.push({
                type: 'royal_court',
                label: 'Royal Court',
                icon: '🏛️',
                description: `${ruled.name}'s council, edicts, vassals and factions`,
            });
        }
    }

    // Renounce Allegiance (at any settlement, if aligned)
    if (player.allegiance) {
        actions.push({
            type: 'renounce_allegiance',
            label: 'Renounce Allegiance',
            icon: '🚩',
            description: 'Break your oath and become a free agent'
        });
    }

    // Invite to Join — ask this place, in peace, to come under your crown (systems/accession.js)
    if (!isPlayerSettlement && Accession.assess(player, world, tile, 0).ok) {
        const inv = Accession.assess(player, world, tile, 0);
        actions.push({
            type: 'invite_to_realm',
            label: 'Invite to Join',
            icon: '🤝',
            description: Throne.ruledKingdom(player, world)
                ? `Ask ${tile.settlement.name}'s elders to join ${Throne.ruledKingdom(player, world).name} (about ${Math.round(inv.chance * 100)}% without a gift)`
                : `Ask ${tile.settlement.name}'s elders to come under your protection, a step to founding a kingdom (about ${Math.round(inv.chance * 100)}% without a gift)`,
        });
    }

    if (isPlayerSettlement && playerSettlementCount >= 3 && !hasPlayerFoundedKingdom && !Throne.ruledKingdom(player, world)) {
        const isSecession = !!(player.allegiance && (!playerKingdom || !playerKingdom.createdByPlayer));
        actions.push({
            type: 'form_kingdom',
            label: 'Form Kingdom',
            icon: '👑',
            description: isSecession
                ? `Proclaim independence with your ${playerSettlementCount} settlements and found your own realm`
                : `Unite your ${playerSettlementCount} settlements into a sovereign kingdom`
        });
    }

    // ── Title Duty Actions ──
    if (typeof Titles !== 'undefined' && player.currentTitle) {
        const titleDef = Titles.getActiveTitle(player);
        if (titleDef) {
            // Tax Collector — collect taxes at kingdom settlements
            if (player.currentTitle === 'tax_collector' && tile.settlement.kingdom === player.allegiance) {
                const sKey = `${tile.q},${tile.r}`;
                const alreadyCollected = player.titleProgress?.settlementsVisited?.includes(sKey);
                actions.push({
                    type: 'collect_tax',
                    label: '💰 Collect Taxes',
                    icon: '📜',
                    description: alreadyCollected ? 'Already collected here this month' : `Collect taxes for ${world.getKingdom(player.allegiance)?.name || 'the realm'}`,
                    disabled: alreadyCollected,
                });
            }

            // Jailer — hunt/capture fugitives
            if (player.currentTitle === 'jailer') {
                if (!player.activeFugitive) {
                    if (tile.settlement.kingdom === player.allegiance) {
                        actions.push({
                            type: 'request_bounty',
                            label: '🔍 Request Bounty',
                            icon: '📋',
                            description: 'Get assigned a fugitive to hunt down',
                        });
                    }
                } else {
                    const fug = player.activeFugitive;
                    const isOnFugitive = (player.q === fug.q && player.r === fug.r);
                    actions.push({
                        type: 'capture_fugitive',
                        label: isOnFugitive ? '⚔️ Capture Fugitive' : '🔍 Track Fugitive',
                        icon: '🔒',
                        description: isOnFugitive
                            ? `Attempt to capture ${fug.name} (difficulty ${fug.difficulty})`
                            : `${fug.name} was last seen near (${fug.q}, ${fug.r}). ${fug.daysRemaining} days left.`,
                        disabled: !isOnFugitive,
                    });
                }
            }

            // Court Chaplain — bless settlements
            if (player.currentTitle === 'court_chaplain' && tile.settlement.kingdom === player.allegiance) {
                const sKey = `${tile.q},${tile.r}`;
                const alreadyBlessed = player.titleProgress?.settlementsBlesssed?.includes(sKey);
                actions.push({
                    type: 'bless_settlement',
                    label: '🙏 Bless Settlement',
                    icon: '✨',
                    description: alreadyBlessed ? 'Already blessed this month' : `Give a blessing to ${tile.settlement.name}`,
                    disabled: alreadyBlessed,
                });
            }

            // Chancellor — hold council at capital
            if (player.currentTitle === 'chancellor' && tile.settlement.type === 'capital' && tile.settlement.kingdom === player.allegiance) {
                actions.push({
                    type: 'hold_council',
                    label: '👑 Hold Council',
                    icon: '🏛️',
                    description: player.titleProgress?.councilHeld ? 'Already held council this month' : 'Convene the royal council',
                    disabled: player.titleProgress?.councilHeld,
                });
            }

            // View Title Status (always available when holding a title)
            actions.push({
                type: 'view_title_status',
                label: `📋 ${titleDef.name} Duties`,
                icon: titleDef.icon || '🏅',
                description: 'View your title duties and progress',
            });
        }
    }

    // Seek Title (at own-kingdom settlements, if allegiance exists)
    if (typeof Titles !== 'undefined' && player.allegiance &&
        tile.settlement.kingdom === player.allegiance && !player.currentTitle) {
        actions.push({
            type: 'seek_title',
            label: 'Seek Royal Office',
            icon: '🏅',
            description: 'Request appointment to a political office'
        });
    }

    // Host Feast (at cities/towns, costs gold)
    if (isCity && player.gold >= 200) {
        actions.push({
            type: 'host_feast',
            label: 'Host a Feast',
            icon: '🍖',
            description: 'Throw a grand feast to boost renown and reputation (200+ gold)'
        });
    }

    // Hold Tournament (at cities, costs gold, need army or combat skill)
    if (isCity && player.gold >= 300 && (player.skills?.combat >= 2 || (player.army && player.army.length > 0))) {
        actions.push({
            type: 'hold_tournament',
            label: 'Hold Tournament',
            icon: '🏟️',
            description: 'Organize a grand tournament for renown, gold prizes, and combat experience'
        });
    }

    if (isCity && player.gold >= 260) {
        let festivalDesc = 'Host a seasonal celebration with contests, diplomacy, and morale boosts';
        if (typeof Festivals !== 'undefined') {
            Festivals.initialize(player);
            const gate = Festivals.canHostFestival(player, world, tile);
            if (!gate.ok) {
                festivalDesc = gate.reason;
            }
        }

        actions.push({
            type: 'host_festival',
            label: 'Host Festival',
            icon: '🎉',
            description: festivalDesc,
            disabled: typeof Festivals !== 'undefined' ? !Festivals.canHostFestival(player, world, tile).ok : false,
        });
    }

    // What thieves took from you here: the clues, the watch, the thief (systems/npcTheft.js)
    const stolen = NpcTheft.openCases(player, tile.q, tile.r);
    if (stolen.length) {
        actions.push({
            type: 'stolen_goods',
            label: 'Stolen Goods',
            icon: '🔎',
            description: `${stolen.length === 1 ? 'Something of yours was' : `${stolen.length} things of yours were`} stolen here: the clues, the watch, the thief`,
        });
    }

    // Pickpocket (stealth action at settlements)
    if (player.skills?.stealth >= 1) {
        actions.push({
            type: 'pickpocket',
            label: 'Pickpocket',
            icon: '👛',
            description: 'Attempt to lift a purse from the crowd (risky)'
        });
    }

    // Smuggle Goods (at settlements with a kingdom border)
    if (tile.settlement.kingdom && player.skills?.stealth >= 2 && player.inventory) {
        const hasGoods = Object.keys(player.inventory).length > 0;
        if (hasGoods) {
            actions.push({
                type: 'smuggle',
                label: 'Smuggle Goods',
                icon: '🕵️',
                description: 'Sell goods on the black market for higher prices (risky)'
            });
        }
    }

    // The Underworld — guild jobs, the fence, the black market, cooling off
    {
        const uw = player.underworld;
        const inGuildTown = Underworld.hasGuildPresence(tile.settlement) && uw && (uw.guild.member || uw.guild.contactMet);
        const heat = Underworld.getHeat(player, tile.settlement.kingdom);
        if (inGuildTown || heat > 0) {
            actions.push({
                type: 'underworld',
                label: heat > 0 ? `Underworld (heat ${Math.round(heat)})` : 'Underworld',
                icon: '🗝️',
                description: inGuildTown
                    ? 'The town\'s gangs and its watch, guild jobs, the fence and the black market, laundering — and your heat in every realm'
                    : 'Your notoriety here: bribe the watch or lie low'
            });
        }
    }

    // Foul deeds against the town itself: its well, its granary, a plague lie, grain hoarded in hunger (systems/townCrimes.js)
    if (tile.settlement && !(tile.settlement.dawnBorn && tile.settlement.campEra === true)) {
        const hungry = TownCrimes.hungry(world, tile.settlement);
        const loft = TownCrimes.hoardAt(player, tile.settlement);
        actions.push({
            type: 'town_crimes',
            label: 'Foul Deeds',
            icon: '🐀',
            description: `The town's well, its granary, a plague lie told for profit${hungry ? ` — and grain to hoard in ${hungry}` : ''}${loft ? ` (${Math.floor(loft.grain)} measures in your loft)` : ''}`,
            notice: loft && hungry ? 'Your loft of grain, in a hungry town' : null,
        });
    }

    // The guildhall — the town's craft and merchant guilds (systems/guilds.js)
    if (tile.settlement.guilds && Object.keys(tile.settlement.guilds).length) {
        const n = Object.keys(tile.settlement.guilds).length;
        actions.push({
            type: 'guildhall',
            label: 'Guildhall',
            icon: '⚒️',
            description: `The town's ${n} guild${n === 1 ? '' : 's'}: join, rise to master, contracts, loans and elections`
        });
    }

    // The post house — courier houses with a station here; send a letter, found your own (systems/couriers.js)
    const posts = world && world.post ? Couriers.servingAt(world, `${tile.q},${tile.r}`, tile.settlement.kingdom) : [];
    if (world && (tile.settlement.type !== 'village' || posts.length)) {
        actions.push({
            type: 'post_house',
            label: 'Post House',
            icon: '📮',
            description: posts.length
                ? `${posts.map(c => c.name).join(', ')}: send a letter from here, or found a courier house of your own`
                : 'No courier keeps a station here yet: send by your own rider, or found a courier house'
        });
    }

    // Train / Spar (at settlements with military)
    if (isCity) {
        actions.push({
            type: 'train_combat',
            label: 'Train at Barracks',
            icon: '⚔️',
            description: 'Spar with soldiers to improve combat skill'
        });
    }

    // --- Relationships ---

    // Meet People / Socialize (at any settlement)
    actions.push({
        type: 'meet_people',
        label: 'Meet People',
        icon: '👥',
        // (free to look about; each talk or deed with someone costs its own AP, and the hours with it)
        description: 'Get to know the locals — make friends, rivals, or romantic interests. Free to look; each talk costs AP and time'
    });

    // View Relationships (if player knows anyone)
    if (player.relationships && Object.keys(player.relationships).length > 0) {
        actions.push({
            type: 'view_relationships',
            label: 'Relationships',
            icon: '💕',
            description: 'View your friends, rivals, loved ones, and family'
        });
    }

    // Manage Family / Heirs (if player has children)
    if (player.children && player.children.some(c => c && c.isAlive !== false)) {
        actions.push({ type: 'your_children', label: 'Your Children', icon: '👶', description: 'Their lessons and teachers, apprenticeships, pilgrimages, mishaps, and the coming of age' });
    }
    if (player.children && player.children.length > 0) {
        actions.push({
            type: 'manage_dynasty',
            label: 'Dynasty & Heirs',
            icon: '👑',
            description: 'View your family tree and designate an heir'
        });
    }

    // The rival Houses: their lords and purses, and your plots against them — revenge, a saboteur in
    // their household, an assassin (systems/playerSchemes.js)
    {
        const rivals = player.house && player.house.rivals ? Object.values(player.house.rivals).filter(r => r && r.head) : [];
        if (rivals.length) {
            const struck = player.playerSchemes && player.playerSchemes.lastStruck;
            actions.push({
                type: 'rival_houses',
                label: 'Rival Houses: Revenge & Plots',
                icon: '🗡️',
                description: struck && (world.day - struck.day) <= 90
                    ? `${struck.text || 'A House struck at you'} — answer them: sabotage, raids, slander, theft, a saboteur in their household`
                    : 'Their lords and purses; set a plot going, plant a saboteur or an informant in their household',
                notice: struck && (world.day - struck.day) <= 30 ? 'A rival House struck at you: answer them' : null,
            });
        }
    }

    // Fleet overview (if player owns ships)
    if (typeof Ships !== 'undefined' && player.ships && player.ships.length > 0) {
        actions.push({
            type: 'manage_fleet',
            label: 'Fleet Overview',
            icon: '⚓',
            description: 'View the status of all your ships'
        });
    }

    // Standing trade and supply lines: a caravan or a ship going round its stops (player/tradeLines.js)
    actions.push({
        type: 'trade_lines',
        label: 'Trade Lines',
        icon: '🔁',
        description: 'Standing caravan and ship routes: stops, buy and sell rules, a ledger for each line'
    });
}
