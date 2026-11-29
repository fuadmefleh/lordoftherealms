// Tavern — actions members (split from the original monolith).
import { Tavern } from './_ref.js';
import { Traits } from '../../systems/traits.js';
import { Bonds } from '../../systems/bonds.js';
import { Underworld } from '../../systems/underworld.js';
import { Discovery } from '../../systems/discovery.js';
import { Chatter } from '../../systems/chatter.js';
import { Heralds } from '../../systems/heralds.js';
import { OutlawLairs } from '../../systems/outlawLairs.js';
import { Whispers } from '../../systems/whispers.js';
import { SoulPact } from '../../systems/soulPact.js';
import { Fame } from '../../systems/fame.js';
import { BackRooms } from '../../systems/backRooms.js';
import { Utils, Hex, PlayerEconomy, MarketDynamics, Characters, Cartography, Religion, Gossip, Quests, Peoples, Sagas } from './_imports.js';
import { Names } from '../../core/names.js';
import { PlayerCoin } from '../playerCoin.js';
import { Townsfolk } from '../../systems/townsfolk.js';
import { Thirst } from '../thirst.js';

Object.assign(Tavern, {
    // ── Cost & Configuration ───────────────────────────────────────────
    DRINK_COST: 5,

    // Cost of a drink to loosen tongues
    BRIBE_COST: 50,

    // Cost to bribe for specific intel
    HIRE_INFORMANT_COST: 200,

    // Cost to hire a standing informant in a city
    INTEL_DECAY_DAYS: 30,

    // How many days before intel becomes stale
    MAX_RUMORS: 40,

    // Max stored rumors before oldest drop off
    // Reliability tiers (how accurate the info is)
    RELIABILITY: {
        TAVERN_GOSSIP: { accuracy: 0.55, label: 'Tavern Gossip', color: '#9a8e7e' },
        LOCAL_TALK:    { accuracy: 0.70, label: 'Local Talk', color: '#f1c40f' },
        MERCHANT_INFO: { accuracy: 0.85, label: 'Merchant Report', color: '#27ae60' },
        INFORMANT:     { accuracy: 0.95, label: 'Informant', color: '#3498db' },
    },

    // ── Rumor Categories ───────────────────────────────────────────────
    CATEGORIES: {
        MARKET_PRICES: 'market_prices',
        CHARACTER_LOCATION: 'character_location',
        KINGDOM_AFFAIRS: 'kingdom_affairs',
        MILITARY: 'military',
        RUMORS_GOSSIP: 'rumors_gossip',
        TRADE_OPPORTUNITIES: 'trade_opportunities',
    },

    // ────────────────────────────────────────────────────────────────────
    //  Tavern Interaction
    // ────────────────────────────────────────────────────────────────────
    /**
     * Get the menu options available at a tavern
     */
    getTavernOptions(player, tile, world) {
        const options = [];
        const settlement = tile.settlement;
        if (!settlement) return options;

        const isCity = ['town', 'city', 'capital'].includes(settlement.type);

        // 1. Buy a round of drinks for local gossip
        options.push({
            id: 'buy_drinks',
            label: `Buy a round of drinks`,
            icon: '🍺',
            cost: Tavern.DRINK_COST,
            description: `Spend ${Tavern.DRINK_COST} gold to hear what locals are talking about`,
            available: player.gold >= Tavern.DRINK_COST,
        });

        // 2. Talk to travelers about nearby market prices
        options.push({
            id: 'ask_merchants',
            label: 'Talk to traveling merchants',
            icon: '🧳',
            cost: Tavern.DRINK_COST * 2,
            description: `Learn about prices in nearby settlements (${Utils.formatGold(Tavern.DRINK_COST * 2)}g)`,
            available: player.gold >= Tavern.DRINK_COST * 2,
        });

        // 3. Ask about important characters
        options.push({
            id: 'ask_characters',
            label: 'Ask about notable figures',
            icon: '👑',
            cost: Tavern.BRIBE_COST,
            description: `Bribe someone for info about rulers and advisors (${Utils.formatGold(Tavern.BRIBE_COST)}g)`,
            available: player.gold >= Tavern.BRIBE_COST,
        });

        // 4. Ask about military movements
        if (isCity) {
            options.push({
                id: 'ask_military',
                label: 'Ask about troop movements',
                icon: '⚔️',
                cost: Tavern.BRIBE_COST,
                description: `Learn about wars and military strength (${Utils.formatGold(Tavern.BRIBE_COST)}g)`,
                available: player.gold >= Tavern.BRIBE_COST,
            });
        }

        // 5. Hire an informant (cities only, expensive)
        if (isCity) {
            const alreadyHasInformant = player.intel && player.intel.informants &&
                player.intel.informants.some(i => i.q === tile.q && i.r === tile.r);
            if (!alreadyHasInformant) {
                options.push({
                    id: 'hire_informant',
                    label: 'Hire a local informant',
                    icon: '🕵️',
                    cost: Tavern.HIRE_INFORMANT_COST,
                    description: `Place a permanent informant here. Costs ${Utils.formatGold(Tavern.HIRE_INFORMANT_COST)}g + 10g/day upkeep.`,
                    available: player.gold >= Tavern.HIRE_INFORMANT_COST,
                });
            }
        }

        // ── Needs-satisfying actions ──────────────────────────

        // Buy a hot meal (hunger) — the local peoples' signature dish comforts more
        // The celebrated eat on the house (systems/fame.js), once a week a town
        const freeMeal = Fame.innFree(player, world, tile, 'meal');
        const mealCost = freeMeal ? 0 : 8;
        const localMeal = Peoples.mealBonus(tile.settlement);
        options.push({
            id: 'buy_meal',
            label: freeMeal ? 'Dine on the house — your name is good here' : localMeal.dish ? `Buy a hot meal (${localMeal.dish})` : 'Buy a hot meal',
            icon: '🍖',
            cost: mealCost,
            description: freeMeal ? 'The innkeeper will not hear of payment from one so celebrated. Satisfies hunger and comfort.' : localMeal.comfort > 0
                ? `The house serves the local ${localMeal.dish || localMeal.hybridDish} (${Utils.formatGold(mealCost)}g). Satisfies hunger; +${localMeal.comfort} extra comfort.`
                : `A hearty stew and fresh bread (${Utils.formatGold(mealCost)}g). Satisfies hunger and comfort.`,
            available: player.gold >= mealCost,
        });

        // Take a bath / wash up (hygiene)
        const bathCost = 6;
        options.push({
            id: 'take_bath',
            label: 'Wash up at the basin',
            icon: '🧼',
            cost: bathCost,
            description: `Use the tavern's wash basin (${Utils.formatGold(bathCost)}g). Restores hygiene.`,
            available: player.gold >= bathCost,
        });

        // Rest at the inn (energy)
        const freeRoom = Fame.innFree(player, world, tile, 'room');
        const innCost = freeRoom ? 0 : 15;
        options.push({
            id: 'rest_at_inn',
            label: freeRoom ? 'Take the best room, on the house' : 'Rent a room to rest',
            icon: '🛏️',
            cost: innCost,
            description: freeRoom ? 'The innkeeper insists: the best room, free, for a guest of your fame. Restores energy and comfort.' : `Rest in a private room (${Utils.formatGold(innCost)}g). Restores energy and comfort.`,
            available: player.gold >= innCost,
        });

        // Dice and cards with the locals: the gambling den's tables (ui/actionMenu/gambling.js).
        // Where the law forbids gaming the taproom has none: the barkeep may
        // point you to a back room behind some other front (systems/backRooms.js)
        const gaming = BackRooms.status(world, tile.settlement);
        if (gaming.legal) {
            options.push({
                id: 'play_dice',
                label: 'Join the dice and card tables',
                icon: '🎲',
                cost: 0,
                description: 'Crown & Anchor, Dragon’s Flip, High-Low and poker with the locals. Stakes are yours to set.',
                available: (player.gold || 0) >= 1,
            });
        } else {
            const hidden = BackRooms.games(world, tile);
            options.push({
                id: 'play_dice',
                label: hidden.length ? 'Ask the barkeep about a back-room game' : 'Ask after a game of dice',
                icon: '🎲',
                cost: 0,
                description: hidden.length
                    ? `${gaming.why} No dice in the taproom, but the barkeep knows a game behind ${hidden[0].front}.`
                    : `${gaming.why} No dice in the taproom, and nobody here will own to a game.`,
                available: hidden.length > 0 && (player.gold || 0) >= 1,
            });
        }

        // 6. Check rumor board (free)
        options.push({
            id: 'rumor_board',
            label: 'Check the notice board',
            icon: '📋',
            cost: 0,
            description: 'See posted notices and job listings (free)',
            available: true,
        });

        // 7. The stranger in the corner: a soul pact with a debt that comes due (systems/soulPact.js)
        {
            const pact = SoulPact.state(player);
            const o = SoulPact.offer(player, world, tile);
            const desc = {
                none: `${o.name} watches you from the corner. They would pay ${o.price} gold for your soul — and come back for more.`,
                redeemed: `${o.name} is back in the corner, smiling as if nothing happened.`,
                sold: `${pact.buyer} raises a cup to you. Your soul is theirs.`,
                due: `${pact.buyer} is waiting. The debt is due — answer them.`,
                cursed: `${pact.buyer} is gone. The curse is not.`,
            }[pact.state] || '';
            options.push({
                id: 'sell_soul',
                label: pact.state === 'due' ? 'Answer the stranger' : (pact.state === 'none' || pact.state === 'redeemed') ? 'Sell Your Soul' : 'The stranger in the corner',
                icon: '🔥',
                cost: 0,
                description: desc,
                available: true,
            });
        }

        // 8. Buy maps from a shady cartographer (if Cartography is loaded)
        if (typeof Cartography !== 'undefined') {
            options.push({
                id: 'buy_tavern_map',
                label: 'Browse maps from a traveler',
                icon: '🗺️',
                cost: 0,
                description: 'A wandering cartographer has maps for sale — regional charts, treasure maps, and ancient fragments',
                available: true,
            });
        }

        // 9. Ask about religious lore (holy sites & extinct faiths)
        if (typeof Religion !== 'undefined') {
            options.push({
                id: 'ask_religious_lore',
                label: 'Ask about sacred places',
                icon: '⛲',
                cost: Tavern.BRIBE_COST,
                description: `Seek knowledge of holy sites and ancient faiths (${Utils.formatGold(Tavern.BRIBE_COST)}g)`,
                available: player.gold >= Tavern.BRIBE_COST,
            });
        }

        // 10. Listen for gossip about your crimes
        const gossipItems = Gossip.getTavernGossip(player, tile.q, tile.r, world);
        if (gossipItems.length > 0) {
            options.push({
                id: 'listen_gossip',
                label: 'Listen for gossip about you',
                icon: '👂',
                cost: 0,
                description: `People are whispering... ${gossipItems.length} rumor${gossipItems.length > 1 ? 's' : ''} circulating here.`,
                available: true,
            });
        }

        // 10b. The whispering corner: court scandals told here, talk of you, a tale of your own (systems/whispers.js)
        {
            const tales = Whispers.talkAt(player, tile.q, tile.r).length;
            options.push({
                id: 'court_whispers',
                label: 'The whispering corner',
                icon: '🕯️',
                cost: 0,
                description: tales > 0
                    ? `${tales} tale${tales > 1 ? 's' : ''} about the great going round. Fan them, quash them, dig for the truth, or start your own.`
                    : 'Nothing juicy about the great just now. You could start something.',
                available: true,
            });
        }

        // 11. A quiet word with the barkeep: the thieves' guild contact
        if (Underworld.hasGuildPresence(settlement)) {
            const uw = Underworld.ensure(player);
            const known = uw.guild.contactMet || uw.guild.member;
            const cost = known ? 0 : Underworld.cfg('guild').contactCost;
            options.push({
                id: 'underworld_contact',
                label: known ? 'Slip into the back room' : 'Ask the barkeep about "special work"',
                icon: '🗝️',
                cost,
                description: known
                    ? 'Your guild contact waits: jobs, the fence and the black market'
                    : `Find a contact of the thieves' guild (${Utils.formatGold(cost)}g)`,
                available: known || (player.gold || 0) >= cost,
            });
        }

        return options;
    },

    /**
     * Handle a tavern action choice
     */
    handleAction(actionId, player, tile, world) {
        const settlement = tile.settlement;
        if (!settlement) return [];

        switch (actionId) {
            case 'buy_drinks':
                // A drink slakes the thirst too (player/thirst.js)
                Thirst.slake(player, 40);
                // Drinking satisfies social and fun
                if (player.modifyNeed) {
                    player.modifyNeed('social', 15);
                    player.modifyNeed('fun', 10);
                    player.modifyNeed('comfort', 5);
                }
                return Tavern._buyDrinks(player, tile, world);
            case 'buy_meal':
                return Tavern._buyMeal(player, tile, world);
            case 'take_bath':
                return Tavern._takeBath(player, tile, world);
            case 'rest_at_inn':
                return Tavern._restAtInn(player, tile, world);
            case 'play_dice':
                // The tavern's dice are the gambling den's tables
                return [{ category: Tavern.CATEGORIES.RUMORS_GOSSIP, icon: '🎲', title: 'The Gaming Tables', text: '', openGambling: true }];
            case 'ask_merchants':
                if (player.modifyNeed) player.modifyNeed('social', 8);
                return Tavern._askMerchants(player, tile, world);
            case 'ask_characters':
                if (player.modifyNeed) player.modifyNeed('social', 8);
                return Tavern._askCharacters(player, tile, world);
            case 'ask_military':
                if (player.modifyNeed) player.modifyNeed('social', 5);
                return Tavern._askMilitary(player, tile, world);
            case 'hire_informant':
                if (player.modifyNeed) player.modifyNeed('social', 5);
                return Tavern._hireInformant(player, tile, world);
            case 'rumor_board':
                if (player.modifyNeed) player.modifyNeed('fun', 5);
                return Tavern._checkRumorBoard(player, tile, world);
            case 'sell_soul':
                // A storyline, not a coin slot: the pact panel (ui/actionMenu/devotion.js)
                return [{ category: Tavern.CATEGORIES.RUMORS_GOSSIP, icon: '🔥', title: 'The Stranger', text: '', openSoulPact: true }];
            case 'buy_tavern_map':
                return Tavern._buyTavernMap(player, tile, world);
            case 'ask_religious_lore':
                if (player.modifyNeed) player.modifyNeed('social', 5);
                return Tavern._askReligiousLore(player, tile, world);
            case 'listen_gossip':
                return Tavern._listenForGossip(player, tile, world);
            case 'court_whispers':
                if (player.modifyNeed) player.modifyNeed('social', 5);
                return [{ category: Tavern.CATEGORIES.RUMORS_GOSSIP, icon: '🕯️', title: 'The Whispering Corner', text: '', openWhispers: true }];
            case 'underworld_contact': {
                const res = Underworld.meetContact(player, world, tile);
                return [{
                    category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                    icon: '🗝️',
                    title: 'The Back Room',
                    text: res.success ? res.text : res.reason,
                    reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
                    openUnderworld: !!res.success,
                }];
            }
            default:
                return [];
        }
    },

    // ────────────────────────────────────────────────────────────────────
    //  Needs-Satisfying Actions
    // ────────────────────────────────────────────────────────────────────
    /**
     * Buy a hot meal — restores hunger and provides comfort
     */
    _buyMeal(player, tile, world) {
        const free = Fame.innFree(player, world, tile, 'meal');
        const cost = free ? 0 : 8;
        PlayerCoin.pay(world, player, cost, tile.settlement, 'larder');
        if (free) Fame.claimInn(player, world, tile, 'meal');
        const meal = Peoples.mealBonus(tile.settlement);
        if (player.modifyNeed) {
            player.modifyNeed('hunger', 35);
            // (a mug with the meal: player/thirst.js)
            Thirst.slake(player, 35);
            player.modifyNeed('comfort', 10 + meal.comfort);
            player.modifyNeed('energy', 5);
        }
        const dish = meal.dish || meal.hybridDish;
        return [{
            category: Tavern.CATEGORIES.RUMORS_GOSSIP,
            icon: '🍖',
            title: free ? 'A Meal on the House' : 'Hot Meal',
            text: (free ? 'The innkeeper waves away your coin: "Not from you." ' : '') + (dish
                ? `You dine on ${dish}, the local favourite at ${tile.settlement.name}${meal.hybridDish && meal.dish ? `, with a side of ${meal.hybridDish}` : ''}. A taste of home for the folk here — and a comfort to you (+${meal.comfort}).`
                : `You enjoy a hearty stew with bread and ale at ${tile.settlement.name}. Your belly is full and your spirits lifted.`),
            reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
            accurate: true,
            day: world.day,
            source: tile.settlement.name,
        }];
    },

    /**
     * Wash up at the basin — restores hygiene
     */
    _takeBath(player, tile, world) {
        const cost = 6;
        PlayerCoin.pay(world, player, cost, tile.settlement, 'lodging');
        if (player.modifyNeed) {
            player.modifyNeed('hygiene', 40);
            player.modifyNeed('comfort', 8);
        }
        return [{
            category: Tavern.CATEGORIES.RUMORS_GOSSIP,
            icon: '🧼',
            title: 'Washed Up',
            text: `You scrub the road dust off at the wash basin. You feel clean and refreshed.`,
            reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
            accurate: true,
            day: world.day,
            source: tile.settlement.name,
        }];
    },

    /**
     * Rest at the inn — restores energy and comfort, sets rest type override
     */
    _restAtInn(player, tile, world) {
        const free = Fame.innFree(player, world, tile, 'room');
        const cost = free ? 0 : 15;
        PlayerCoin.pay(world, player, cost, tile.settlement, 'lodging');
        if (free) Fame.claimInn(player, world, tile, 'room');
        if (player.modifyNeed) {
            player.modifyNeed('energy', 50);
            player.modifyNeed('comfort', 30);
            player.modifyNeed('hunger', -10); // sleeping makes you hungry
        }
        // Mark for overnight rest quality
        player._restTypeOverride = 'inn';
        return [{
            category: Tavern.CATEGORIES.RUMORS_GOSSIP,
            icon: '🛏️',
            title: 'Well Rested',
            text: free ? `The innkeeper of ${tile.settlement.name} gives you the best room and will not take a coin. Fame has its comforts.` : `You rent a private room at the inn in ${tile.settlement.name}. A real bed makes all the difference.`,
            reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
            accurate: true,
            day: world.day,
            source: tile.settlement.name,
        }];
    },

    // ────────────────────────────────────────────────────────────────────
    //  Intel Gathering Actions
    // ────────────────────────────────────────────────────────────────────
    /**
     * Buy a round of drinks — hear random gossip
     */
    _buyDrinks(player, tile, world) {
        PlayerCoin.pay(world, player, Tavern.DRINK_COST, tile.settlement, 'informants');
        Traits.recordDeeds(player, { drinking: 1.5, generosity: 0.5 }); // a round for the house
        Bonds.onTavernRound(player, world); // friends in town drink it with you (systems/bonds.js)
        const rumors = [];
        const numRumors = Utils.randInt(1, 3);
        // When something is happening in the region, the drinkers talk of it most
        const types = ['kingdom_gossip', 'character_gossip', 'price_hint', 'trade_tip', 'local_rumor', 'war_rumor'];
        if (Chatter.regionalFacts(world, player, tile).length) types.push('regional_news', 'regional_news', 'regional_news');

        for (let i = 0; i < numRumors; i++) {
            const rumorType = Utils.randPick(types);
            const rumor = Tavern._generateRumor(rumorType, tile, world, Tavern.RELIABILITY.TAVERN_GOSSIP, player);
            if (rumor) rumors.push(rumor);
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Talk to traveling merchants — get price intel for nearby cities
     */
    _askMerchants(player, tile, world) {
        PlayerCoin.pay(world, player, Tavern.DRINK_COST * 2, tile.settlement, 'informants');
        const rumors = [];

        // Find nearby settlements (within 20 hex distance)
        const settlements = world.getAllSettlements();
        const nearby = settlements.filter(s => {
            if (s.q === tile.q && s.r === tile.r) return false;
            return Hex.wrappingDistance(tile.q, tile.r, s.q, s.r, world.width) <= 20;
        });

        // Pick 2-4 settlements to report on
        const reportCount = Math.min(nearby.length, Utils.randInt(2, 4));
        const chosen = Utils.shuffle([...nearby]).slice(0, reportCount);

        for (const dest of chosen) {
            const rumor = Tavern._generatePriceIntel(dest, tile, world, Tavern.RELIABILITY.MERCHANT_INFO);
            if (rumor) rumors.push(rumor);
        }

        // Maybe also a trade opportunity tip
        if (Utils.random() < 0.5 && chosen.length > 0) {
            const tip = Tavern._generateTradeOpportunity(tile, chosen, world);
            if (tip) rumors.push(tip);
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Ask about notable characters — where are rulers, what are they doing
     */
    _askCharacters(player, tile, world) {
        PlayerCoin.pay(world, player, Tavern.BRIBE_COST, tile.settlement, 'informants');
        const rumors = [];

        // Get kingdoms sorted by proximity
        const kingdoms = world.kingdoms.filter(k => k.isAlive);
        const withDist = kingdoms.map(k => ({
            kingdom: k,
            dist: k.capital ? Hex.wrappingDistance(tile.q, tile.r, k.capital.q, k.capital.r, world.width) : 999
        })).sort((a, b) => a.dist - b.dist);

        // Report on 2-3 closest kingdoms' rulers
        const reportCount = Math.min(withDist.length, Utils.randInt(2, 3));
        for (let i = 0; i < reportCount; i++) {
            const k = withDist[i].kingdom;
            const rumor = Tavern._generateCharacterIntel(k, tile, world, Tavern.RELIABILITY.LOCAL_TALK);
            if (rumor) rumors.push(rumor);
        }

        // Maybe an advisor rumor
        if (Utils.random() < 0.4 && withDist.length > 0) {
            const k = withDist[0].kingdom;
            const advisorRumor = Tavern._generateAdvisorIntel(k, world, Tavern.RELIABILITY.LOCAL_TALK);
            if (advisorRumor) rumors.push(advisorRumor);
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Ask about military movements
     */
    _askMilitary(player, tile, world) {
        PlayerCoin.pay(world, player, Tavern.BRIBE_COST, tile.settlement, 'informants');
        const rumors = [];

        const kingdoms = world.kingdoms.filter(k => k.isAlive);

        // Report active wars
        const atWar = kingdoms.filter(k => k.wars && k.wars.length > 0);
        for (const k of atWar.slice(0, 3)) {
            for (const enemyId of k.wars.slice(0, 1)) {
                const enemy = world.getKingdom(enemyId);
                if (!enemy) continue;

                const reliability = Tavern.RELIABILITY.LOCAL_TALK;
                const accurate = Utils.random() < reliability.accuracy;

                // Real or distorted military strength
                const kStr = accurate ? k.military : Math.floor(k.military * Utils.randFloat(0.5, 1.8));
                const eStr = accurate ? enemy.military : Math.floor(enemy.military * Utils.randFloat(0.5, 1.8));

                const winning = kStr > eStr ? k.name : enemy.name;

                rumors.push({
                    category: Tavern.CATEGORIES.MILITARY,
                    icon: '⚔️',
                    title: `War: ${k.name} vs ${enemy.name}`,
                    text: `${k.name} is at war with ${enemy.name}. ${winning} appears to have the upper hand with roughly ${Utils.formatNumber(kStr > eStr ? kStr : eStr)} troops.`,
                    reliability: reliability,
                    accurate,
                    day: world.day,
                    source: tile.settlement.name,
                });
            }
        }

        // Report kingdom military strengths (approximate)
        const nearby = kingdoms.sort((a, b) => {
            const da = a.capital ? Hex.wrappingDistance(tile.q, tile.r, a.capital.q, a.capital.r, world.width) : 999;
            const db = b.capital ? Hex.wrappingDistance(tile.q, tile.r, b.capital.q, b.capital.r, world.width) : 999;
            return da - db;
        }).slice(0, 3);

        for (const k of nearby) {
            const reliability = Tavern.RELIABILITY.TAVERN_GOSSIP;
            const accurate = Utils.random() < reliability.accuracy;
            const reported = accurate ? k.military : Math.floor(k.military * Utils.randFloat(0.4, 2.0));

            const statusWords = reported > 500 ? 'strong' : reported > 200 ? 'moderate' : 'weak';

            rumors.push({
                category: Tavern.CATEGORIES.MILITARY,
                icon: '🛡️',
                title: `${k.name} — Military`,
                text: `${k.name} is said to have a ${statusWords} military force of around ${Utils.formatNumber(reported)} troops.`,
                reliability: reliability,
                accurate,
                day: world.day,
                source: tile.settlement.name,
            });
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Hire an informant — places a permanent spy in this city
     */
    _hireInformant(player, tile, world) {
        if (!player.intel) player.intel = { rumors: [], informants: [] };
        if (!player.intel.informants) player.intel.informants = [];

        // A real townsperson takes the coin (systems/townsfolk.js): the fee and the
        // daily pay go into their own purse (Tavern._payInformant)
        const who = Tavern._findInformant(world, tile, player);
        const informant = {
            q: tile.q,
            r: tile.r,
            settlementName: tile.settlement.name,
            kingdom: tile.kingdom || null,
            hiredDay: world.day,
            upkeep: 10, // gold per day
        };
        if (who) {
            informant.folk = { q: who.folk.q, r: who.folk.r, id: who.p.id };
            informant.name = Townsfolk.name(who.p);
            informant.role = Townsfolk.roleTitle(who.p);
            who.p.informant = { d: world.day };
            Townsfolk.note(who.p, world.day, 'informant', null, null);
        }
        Tavern._payInformant(world, player, informant, Tavern.HIRE_INFORMANT_COST, 'informants');
        player.intel.informants.push(informant);
        Quests.track(player, 'informants_hired');

        return [{
            category: Tavern.CATEGORIES.RUMORS_GOSSIP,
            icon: '🕵️',
            title: 'Informant Hired',
            text: `You've placed an informant in ${tile.settlement.name}${informant.name ? ` (${informant.name}, ${informant.role})` : ''}. They will feed you intelligence daily for 10 gold/day.`,
            reliability: Tavern.RELIABILITY.INFORMANT,
            accurate: true,
            day: world.day,
            source: tile.settlement.name,
        }];
    },

    /**
     * Check the notice board — free, gives quest-like info
     */
    _checkRumorBoard(player, tile, world) {
        const rumors = [];

        // Notices about local kingdom decrees
        if (tile.kingdom) {
            const kingdom = world.getKingdom(tile.kingdom);
            if (kingdom) {
                const cd = kingdom.characterData;
                if (cd && cd.ruler) {
                    rumors.push({
                        category: Tavern.CATEGORIES.KINGDOM_AFFAIRS,
                        icon: '📜',
                        title: `Royal Decree — ${kingdom.name}`,
                        text: `By order of ${Characters.getDisplayName(cd.ruler, kingdom)}: The kingdom seeks loyal subjects. Current tax policy and military readiness are priorities.`,
                        reliability: Tavern.RELIABILITY.INFORMANT,
                        accurate: true,
                        day: world.day,
                        source: tile.settlement.name,
                    });
                }

                // Report relations summary
                const friendlyKingdoms = world.kingdoms.filter(k =>
                    k.isAlive && k.id !== kingdom.id && (kingdom.relations[k.id] || 0) > 30
                );
                const hostileKingdoms = world.kingdoms.filter(k =>
                    k.isAlive && k.id !== kingdom.id && (kingdom.relations[k.id] || 0) < -30
                );

                if (friendlyKingdoms.length > 0) {
                    rumors.push({
                        category: Tavern.CATEGORIES.KINGDOM_AFFAIRS,
                        icon: '🤝',
                        title: `Friends of ${Names.realm(kingdom.name)}`,
                        text: `${kingdom.name} maintains good relations with ${friendlyKingdoms.map(k => k.name).join(', ')}.`,
                        reliability: Tavern.RELIABILITY.INFORMANT,
                        accurate: true,
                        day: world.day,
                        source: tile.settlement.name,
                    });
                }

                if (hostileKingdoms.length > 0) {
                    rumors.push({
                        category: Tavern.CATEGORIES.KINGDOM_AFFAIRS,
                        icon: '😤',
                        title: `Tensions`,
                        text: `Locals speak nervously about poor relations with ${hostileKingdoms.map(k => k.name).join(', ')}.`,
                        reliability: Tavern.RELIABILITY.LOCAL_TALK,
                        accurate: true,
                        day: world.day,
                        source: tile.settlement.name,
                    });
                }
            }
        }

        // Settlement-specific info
        rumors.push({
            category: Tavern.CATEGORIES.RUMORS_GOSSIP,
            icon: '🏘️',
            title: `About ${tile.settlement.name}`,
            text: `${tile.settlement.name} is a ${tile.settlement.type} with a population of ${Utils.formatNumber(tile.settlement.population)}.${tile.kingdom ? ` Part of ${world.getKingdom(tile.kingdom)?.name || 'an unknown kingdom'}.` : ' An independent settlement.'}`,
            reliability: Tavern.RELIABILITY.INFORMANT,
            accurate: true,
            day: world.day,
            source: tile.settlement.name,
        });

        // Talk of the sagas unfolding within earshot (systems/sagas.js)
        for (const s of Sagas.tavernRumors(player, world, tile)) {
            rumors.push({
                category: Tavern.CATEGORIES.KINGDOM_AFFAIRS,
                icon: s.icon,
                title: s.title,
                text: `${s.text} (Journal → Sagas)`,
                reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
                accurate: true,
                day: world.day,
                source: tile.settlement.name,
            });
        }

        // Outlaws preying on the country around (systems/outlawLairs.js)
        for (const o of OutlawLairs.tavernRumors(player, world, tile)) {
            rumors.push({
                category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                icon: o.icon,
                title: o.title,
                text: o.text,
                reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
                accurate: true,
                day: world.day,
                source: tile.settlement.name,
            });
        }

        // The heralds' proclamations, nailed to the board (systems/heralds.js)
        for (const p of Heralds.heardAt(player, world, tile.q, tile.r).slice(0, 3)) {
            rumors.push({
                category: Tavern.CATEGORIES.KINGDOM_AFFAIRS,
                icon: '📯',
                title: 'Proclamation',
                text: p.text,
                reliability: Tavern.RELIABILITY.INFORMANT,
                accurate: true,
                day: p.day,
                source: tile.settlement.name,
            });
        }

        // Talk of lands on no map (systems/discovery.js)
        for (const d of Discovery.tavernRumors(player, world, tile)) {
            rumors.push({
                category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                icon: d.icon,
                title: d.title,
                text: d.text,
                reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
                accurate: true,
                day: world.day,
                source: tile.settlement.name,
            });
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Ask about religious lore — discover holy sites and extinct faiths
     */
    _askReligiousLore(player, tile, world) {
        PlayerCoin.pay(world, player, Tavern.BRIBE_COST, tile.settlement, 'informants');
        Traits.recordDeed(player, 'learning');
        const rumors = [];

        if (!player.discoveredHolySites) player.discoveredHolySites = new Set();
        if (!player.discoveredExtinctFaiths) player.discoveredExtinctFaiths = new Set();

        // Find undiscovered holy sites
        const undiscoveredSites = [];
        for (let r = 0; r < world.height; r++) {
            for (let q = 0; q < world.width; q++) {
                const t = world.getTile(q, r);
                if (t && t.holySite && !player.discoveredHolySites.has(`${q},${r}`)) {
                    undiscoveredSites.push({ q, r, site: t.holySite });
                }
            }
        }

        // Reveal 1-3 holy sites, biased toward closer ones
        const revealCount = Math.min(undiscoveredSites.length, Utils.randInt(1, 3));
        const sorted = undiscoveredSites.sort((a, b) => {
            const dA = Hex.wrappingDistance(tile.q, tile.r, a.q, a.r, world.width);
            const dB = Hex.wrappingDistance(tile.q, tile.r, b.q, b.r, world.width);
            return dA - dB;
        });
        // Weight towards closer sites but allow distant ones
        const candidates = sorted.slice(0, Math.max(revealCount * 2, sorted.length));
        const revealed = Utils.shuffle(candidates).slice(0, revealCount);

        for (const hs of revealed) {
            player.discoveredHolySites.add(`${hs.q},${hs.r}`);
            rumors.push({
                category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                icon: hs.site.icon,
                title: `Holy Site Discovered: ${hs.site.name}`,
                text: `"There is a sacred place called ${hs.site.name} at (${hs.q}, ${hs.r}). ${hs.site.description}."`,
                reliability: Tavern.RELIABILITY.LOCAL_TALK,
                day: world.day,
            });

            // If associated with an extinct faith, discover that too
            if (hs.site.faithId && Religion.FAITHS[hs.site.faithId]?.extinct) {
                const faith = Religion.FAITHS[hs.site.faithId];
                if (player.discoverExtinctFaith(faith.id)) {
                    rumors.push({
                        category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                        icon: faith.icon,
                        title: `Ancient Faith Uncovered: ${faith.name}`,
                        text: `"The site was sacred to the followers of ${faith.name}, a faith that vanished around year ${faith.extinctYear}. ${faith.description}."`,
                        reliability: Tavern.RELIABILITY.LOCAL_TALK,
                        day: world.day,
                    });
                }
            }
        }

        // Also chance to discover extinct faiths not tied to known holy sites
        const undiscoveredFaiths = Object.values(Religion.FAITHS).filter(f => f.extinct && !player.discoveredExtinctFaiths.has(f.id));
        if (undiscoveredFaiths.length > 0 && Utils.random() < 0.5) {
            const faith = Utils.randPick(undiscoveredFaiths);
            if (player.discoverExtinctFaith(faith.id)) {
                rumors.push({
                    category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                    icon: faith.icon,
                    title: `Ancient Faith Uncovered: ${faith.name}`,
                    text: `An elderly scholar whispers: "Long ago, the ${faith.name} held sway. Founded in year ${faith.founded}, it perished by ${faith.extinctYear}. ${faith.description}."`,
                    reliability: Tavern.RELIABILITY.LOCAL_TALK,
                    day: world.day,
                });
            }
        }

        if (rumors.length === 0) {
            rumors.push({
                category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                icon: '⛲',
                title: 'Nothing New',
                text: '"I\'ve told you everything I know about the sacred places of this land. Perhaps try exploring further afield."',
                reliability: 1.0,
                day: world.day,
            });
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Listen for gossip about your crimes — shows what people are saying about you
     */
    _listenForGossip(player, tile, world) {
        const gossipItems = Gossip.getTavernGossip(player, tile.q, tile.r, world);
        const rumors = [];

        if (gossipItems.length === 0) {
            rumors.push({
                category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                icon: '👂',
                title: 'No Gossip',
                text: '"Nobody seems to be talking about you here."',
                reliability: 1.0,
                day: world.day,
            });
        } else {
            for (const item of gossipItems) {
                let text = `"${item.text}"`;
                if (item.hasBounty) {
                    text += ` (Bounty: ${Utils.formatGold(item.bountyGold)}g)`;
                }
                if (item.telling) text += ` (as it's told here: ${item.telling.label.toLowerCase()})`;
                rumors.push({
                    category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                    icon: item.icon || '🗣️',
                    title: item.deed ? `${item.freshness}: Talk of Your Deeds` : item.talk ? `${item.freshness}: Talk of Your Love Life` : `${item.freshness}: ${item.hasBounty ? '⚠️ ' : ''}Crime Rumor`,
                    text,
                    reliability: Tavern.RELIABILITY.TAVERN_GOSSIP,
                    day: world.day,
                });
            }

            // Show notoriety summary
            const notoriety = Gossip.getPlayerNotoriety(player);
            if (notoriety.totalBounty > 0) {
                rumors.push({
                    category: Tavern.CATEGORIES.RUMORS_GOSSIP,
                    icon: '💰',
                    title: `Your Notoriety: ${notoriety.notoriety}`,
                    text: `Total bounty on your head: ${Utils.formatGold(notoriety.totalBounty)}g across ${notoriety.activeBounties} jurisdiction${notoriety.activeBounties !== 1 ? 's' : ''}.`,
                    reliability: 1.0,
                    day: world.day,
                });
            }
        }

        Tavern._storeRumors(player, rumors);
        return rumors;
    },

    /**
     * Sell Your Soul — the pact (systems/soulPact.js): a named stranger buys
     * it once for a real sum; the debt comes due later. Returns a rumour-style
     * entry for callers of the old API.
     */
    _sellSoul(player, tile, world) {
        const r = SoulPact.sell(player, world, tile);
        return [{
            category: Tavern.CATEGORIES.RUMORS_GOSSIP,
            icon: '🔥',
            title: r.success ? 'Soul Sold' : 'The Stranger',
            text: r.success ? `${r.text} +${Utils.formatGold(r.gold)} gold.` : r.reason,
            reliability: Tavern.RELIABILITY.INFORMANT,
            accurate: true,
            day: world.day,
            source: tile.settlement.name,
        }];
    },
});
