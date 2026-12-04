/**
 * Structural regression guard for the ActionMenu monolith split.
 *
 * actionMenu.js was split from one 17k-line object literal into
 * src/ui/actionMenu/*.js group modules reassembled via Object.assign onto a
 * shared object. This test locks the invariant that matters: the assembled
 * ActionMenu exposes exactly the same set of members as before the split (and
 * the window global is still wired for the remaining inline handlers).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';

// The original 196 single-file ActionMenu members, plus showHousePanel
// (added by the House dynasty-spine feature) = 197, plus the four
// row-ashore members (showRowAshoreMenu, rowToShip, _landingCargoText,
// _centerCameraOnPlayer) = 201, plus showShipHoldMenu = 202, plus
// showPropertyPicker = 203, plus doSeaActivity and showPortMarketMenu = 205, plus the five
// delegated-click helpers (closePanel*, openTileMenu, postSignboardAndManageColony) = 210, plus
// the build-menu helpers (BUILD_CATEGORIES, _buildOutputText, _canBuildTechBuilding) = 213, plus performRaid = 214, plus the building-service panels
// (_serviceResult, showBlacksmithMenu, showBlessingMenu, showStableMenu, showGuardMenu,
// showTributeMenu, showAudienceMenu) = 221, plus the outlaw gate (OUTLAW_REFUSED_ACTIONS,
// refuseIfOutlawed) = 223, plus the realm-politics panels (REALM_POLITICS_AP,
// showRealmWarsMenu, showRestorationMenu, _realmResult) = 227, plus showUpgradeCulturalMenu = 228,
// plus sellMapToArchive (royal archives buy your maps) = 229, plus the data-driven gambling
// config (DEFAULT_GAMBLING, _getGamblingSettings, _getGamblingGame) = 232, plus denounceHeresy = 233,
// plus the resource-bonus build hints (_resourceSourceNames, _constructionHint) and
// meetingPresentTreasure = 236, plus showCourtPanel (petitions & court) = 237, plus the
// seasonal work handlers (doTrapFurs, doIceFish, doPlantingContract) = 240, plus
// showDelvePanel (delves into ruins and caves) = 241, plus showUnderworldPanel (heat,
// thieves' guild, fence, black market) = 242, plus showClaimsPanel (Claims & Crowns) = 243,
// plus showHoldingPanel (holdings development) = 244, plus showRivalsPanel and
// showHallOfHeroes (rival adventurers) = 246, plus showPhysicianMenu (wounds, sickness
// and medicine) = 247, plus the heirs panels (showChildPanel, showHouseChronicle,
// showEpitaph, _heirProfileHtml, _reignsHtml) = 252, plus showSagasJournal (world storylines) = 253, plus showDiscoveries (uncharted lands) = 254, plus showTradingCompany (merchant houses) = 255, plus showHoldingSiegesPanel and holdingSiegeAct (holdings under siege) = 259, plus showDeeds (Deeds & Records) = 260, plus showRoyalCourt (kingship) = 261, plus showCounsel and counselGo (the Steward's Counsel) = 263, plus showPatronage and patronageAct (patronage & great works) = 265, plus showOutlawLairs (outlaw lairs) = 266, plus showBank and bankAct (banks, credit & coin) = 268, plus showTrader, traderBuy, traderSell, traderEscort, traderQuitEscort and traderRob (merchant caravans on the road) = 274, plus showMerchantPrince and merchantPrinceAct (invest, warehouse, contracts) = 276, plus showGuildhall and guildAct (town guilds) = 278.
// showEpitaph, _heirProfileHtml, _reignsHtml) = 252, plus showSagasJournal (world storylines) = 253, plus showDiscoveries (uncharted lands) = 254, plus showTradingCompany (merchant houses) = 255, plus showHoldingSiegesPanel and holdingSiegeAct (holdings under siege) = 259, plus showDeeds (Deeds & Records) = 260, plus showRoyalCourt (kingship) = 261, plus showCounsel and counselGo (the Steward's Counsel) = 263, plus showPatronage and patronageAct (patronage & great works) = 265, plus showOutlawLairs (outlaw lairs) = 266, plus showBank and bankAct (banks, credit & coin) = 268, plus showTrader, traderBuy, traderSell, traderEscort, traderQuitEscort and traderRob (merchant caravans on the road) = 274, plus showMerchantPrince and merchantPrinceAct (invest, warehouse, contracts) = 276, plus showMerchantLedger and merchantLedgerAct (the Merchant's Ledger) = 278, plus showTownPeople (labour, classes & migration) = 281, plus showEconomy and economyAct (the Economic Chronicle) = 283, plus showTradePolicy and tradePolicyAct (kingdom trade policy) = 285, plus showHinterland and hinterlandAct (mines, leases and prospecting) = 287, plus showHarvests and harvestAct (harvests & the agricultural year) = 289, plus showUnderwriter, underwriterAct, showBourse and bourseAct (underwriters & the Bourse) = 293, plus showPublicWorks and publicWorksAct (roads, canals & public works) = 295, plus showMint and mintAct (specie, mints & the price level) = 297, plus showTreasury and treasuryAct (the Crown's Purse) = 299, plus showEstates, estateAct, showPuttingOut and puttingOutAct (estates & the putting-out system) = 303, plus showTownsfolkJournal (People You've Known) = 304, minus _meetingOptionButton (the Royal Audience is now a conversation scene) = 303, plus showWhispersPanel (the whispering corner: court scandals) = 304, plus showEncounter, encounterAct, showFieldBattle, battleAct and _settleFieldBattle (road encounters & phased battles) = 309, plus showScene and sceneAct (choice scenes: sea, stone & shackles) = 311, plus showLetters, lettersAct and updateLettersBadge (court letters & mail) = 314, plus showRider and riderAct (post riders on the road) = 316, plus showLodgings, _lodgingStayHtml, _lodgingRunHtml and lodgingAct (guest houses, inns, hotels & roadhouses) = 320. plus showHireSailorsMenu (the docks' hiring hall) = 321, plus the afterlife's 8 (a new life, the interregnum bar and jumping back in) = 329, plus showAmbitionPanel, setVictoryGoal and showVictoryScene (origins, difficulty & victory) = 332.
const EXPECTED_KEYS = [
    // distribution plans (ui/actionMenu/distribution.js)
    'showDistribution', 'showDistributionPicker', 'distributionAct',
    'showBuildCarts', 'buildCartsAct',
    'apHours', 'counselOpen', 'showOriginStart', // (2026-11-17: AP hours on rows, counsel opener, Your Start panel)
    // Haggling face to face at a market stall (ui/actionMenu/haggle.js, 2026-11-20): +6
    'showHaggle', 'haggleAct', 'haggleRefusal', '_hagglePicker', '_haggleSession', '_haggleBegin',
    // Your Household: rooms, servants, larder, hall & guests (ui/actionMenu/household.js): +7
    'showHousehold', 'householdAct', '_hhRooms', '_hhRoomEffect', '_hhServants', '_hhLarder', '_hhHall',
    // Profane crimes: a rival House's crypt, the relic trade (ui/actionMenu/profane.js): +3
    '_profaneCryptHtml', '_relicTradeHtml', 'profaneAct',
    // Raising heirs, house wards, the Almanac (2026-11-12): +10
    '_raisingHtml', '_raisingTutorRows', 'showHouseWards', 'showAlmanac', 'almanacOpen', 'almanacTab', 'almanacBack', 'almanacMore', 'almanacMap', 'almanacTimeline',
    // Lay a line of works at once (ui/actionMenu/roadPlan.js, 2026-11-12): +4
    'showRoutePlanner', 'routePickOnMap', 'routeTo', 'commissionRoute',
    // Trade Lines: standing caravan and ship loops (ui/actionMenu/tradeLines.js, 2026-11-12): +2
    'showTradeLines', 'tradeLinesAct',
    // River & Water: river boats, fishing rights, salting, floods (ui/actionMenu/riverLife.js, 2026-11-13): +2
    'showRiverLife', 'riverLifeAct',
    // the Harbour (ui/actionMenu/harbour.js)
    'showHarbour', 'harbourAct',
    // Book passage on a barge or a merchant ship (ui/actionMenu/passage.js, 2026-11-28): +3
    'showPassage', 'showPassageBook', 'passageAct',
    'showHearsay',
    // Schools & Letters: a town's literacy and schools, lessons, endowing a school (ui/actionMenu/school.js, 2026-11-14): +2
    'showSchool', 'schoolAct',
    // Your Crimes & Enemies: charge sheets, bounty hunters, blood debts (ui/actionMenu/wanted.js, 2026-11-13): +2
    'showWantedPanel', 'wantedAct',
    // Courts & Lawsuits: your trial, your own court, lawsuits between Houses (ui/actionMenu/trials.js): +2
    'showTrialsPanel', 'trialsAct',
    // The Timeline of the Realm (ui/actionMenu/timeline.js) and the Annals' jump to it: +2
    'showTimeline', 'annalsTimelineDay',
    // Found a Village with real settlers (ui/actionMenu/founding.js, 2026-11-12): +8
    'showFoundVillage', '_foundVillagePlanHtml', 'foundVillageSource', 'foundVillageSettlers', 'foundVillageSite', 'foundVillagePick', 'foundVillageGo', 'foundVillageBudToggle',
    // Crises, nemesis, estate card, Annals scribe cache (2026-11-12): +7
    // Friends & Bonds (ui/actionMenu/bonds.js, 2026-11-13): +2
    'showBondsPanel', 'bondsAct',
    // High Crowns: crowns in personal union, the Empire (ui/actionMenu/highCrowns.js): +2
    'showHighCrowns', 'showHighCrown',
    // The last crisis of the age (ui/actionMenu/lastCrisis.js): +1
    'lastCrisisAct',
    // 🔥 Risings: the commons risen against you (ui/actionMenu/peasantRevolts.js)
    'showRisingsPanel', 'risingAct',
    // The knife: maiming, and aids for your own losses (ui/actionMenu/maiming.js): +6
    'showMaiming', 'showMaimTarget', 'maimingAct', 'showMaimAids', 'maimAidAct', 'streetMaimAct', 'rivalCaptiveAct', 'rivalSeizeAct',
    // The dungeon: prisoners put to the question (ui/actionMenu/interrogation.js): +3
    'showDungeon', 'showDungeonPrisoner', 'dungeonAct',
    // The fate of prisoners: the captives scene, ransoms, oaths, stakes (ui/actionMenu/prisonerFates.js): +3
    'showCaptivesScene', 'showCaptives', 'captivesAct', 'captivesRowHtml',
    // The scaffold: public executions (ui/actionMenu/executions.js): +5
    'showExecutions', 'showCondemned', 'executionsAct', 'showScaffoldCrowd', 'scaffoldCrowdAct', 'showScaffoldHere',
    // The dead on show and war trophies (ui/actionMenu/gibbets.js): +2
    'showGibbets', 'gibbetsAct',
    // Behind the castle walls: decimation, walling up, the flayed (ui/actionMenu/grimDeeds.js): +2
    'showGrimDeeds', 'grimDeedsAct',
    'showCrisesPanel', 'crisisAct', 'showNemesisPanel', 'nemesisAct', 'showBloodFeuds', 'bloodFeudAct', 'showChurch', 'churchAct', 'showAbdication', 'abdicationAct', 'showNamedLegacy', 'namedLegacyAct', '_estateHtml', 'annalsScribeFor', 'clearAnnalsScribe',
    'showSickness', 'sicknessAct',
    // Water: thirst, the skins, the town's wells (ui/actionMenu/water.js)
    'showWater', 'waterAct',
    // Your horses and husbandry (ui/actionMenu/horses.js): +4
    'showHorses', 'horseAct', 'showHusbandry', 'husbandryAct',
    // The Fighting Pit (ui/actionMenu/pitFights.js)
    'showPit', 'showPitBet', 'showPitFighter', 'pitAct',
    // Music & the stage, the town's contests (ui/actionMenu/minstrelry.js): +4
    'showMinstrelry', 'minstrelryAct', 'showContests', 'contestAct',
    // The Armourer, Your Children, Your Pets (ui/actionMenu/armourer.js, children.js, pets.js): +6
    'showArmourer', 'armourerAct', 'showChildren', 'childAct', 'showPets', 'petAct',
    // Stewards & governors (ui/actionMenu/stewards.js): +2
    'showStewards', 'stewardsAct',
    // Migration: where the people go, settlers & borders (ui/actionMenu/migration.js, 2026-11-14): +2
    'showMigration', 'migrationAct',
    // The newcomers' camp: its houses, its weight on the town, the player's help (ui/actionMenu/arrivalCamp.js, 2026-11-26): +2
    'showArrivalCamp', 'arrivalCampAct',
    'showCourtPanel', 'showDelvePanel', 'showClaimsPanel', 'showHoldingPanel',
    'showRivalsPanel', 'showHallOfHeroes', 'showPhysicianMenu',
    'showChildPanel', 'showHouseChronicle', 'showEpitaph', '_heirProfileHtml', '_reignsHtml',
    'showSagasJournal',
    // The family tree and the heirlooms (ui/actionMenu/dynastyTree.js): +10
    'showDynastyTree', 'dynastyTreeSelect', '_drawDynastyTree', '_centerOn', '_bindDynastyTree',
    '_heirloomRow', 'showHeirlooms', 'showHeirloom', 'heirloomForge', 'heirloomAct',
    // Playing the heir before they inherit, and a child's reign (ui/actionMenu/heirAgency.js): +3
    '_familyAgencyHtml', '_regencyChoiceHtml', 'showRegencyPanel',
    'showWhispersPanel',
    'showEncounter', 'encounterAct', 'showFieldBattle', 'battleAct', '_settleFieldBattle',
    'showScene', 'sceneAct',
    'showLetters', 'lettersAct', 'updateLettersBadge',
    // Works of the Ages: great works over generations (ui/actionMenu/greatWorks.js): +2
    'showGreatWorks', 'greatWorksAct',
    // Directed opposition (ui/actionMenu/threats.js): +2
    'showThreatsPanel', 'threatsAct',
    'showRider', 'riderAct', 'showRivalHead', 'showRivalHouses', 'rivalHouseAct',
    // ui/actionMenu/cadetBranches.js
    'showCadetBranches', 'showCadetFound', 'cadetFound', 'cadetAct',
    // ui/actionMenu/kinCrimes.js
    'showKinCrimes', 'showKinMatch', 'kinCrimeAct',
    // Landing parties (ui/actionMenu/landings.js): +1
    'showLandingParty',
    'showLodgings', '_lodgingStayHtml', '_lodgingRunHtml', 'lodgingAct',
    // Lots & town houses (ui/actionMenu/townLots.js), hunting a deer on the town map: +3
    'showTownLots', 'townLotsAct', 'huntAnimal',
    // The stocks, winter evictions and your cellars on the Lots panel (ui/actionMenu/peopleCrimes.js): +1
    'peopleCrimeAct',
    // Graveyards & the dead (ui/actionMenu/graveyards.js): +2
    'showGraveyards', 'gravesAct',
    // The dark deeds of war (ui/actionMenu/atrocities.js): +2
    'showAtrocities', 'atrocityAct',
    // Harrying the countryside in war (ui/actionMenu/harrying.js): +2
    'showHarrying', 'harryAct',
    // Foul Deeds against a town: its well, its granary, a plague lie, hoarded grain (ui/actionMenu/townCrimes.js): +2
    'showTownCrimes', 'townCrimesAct',
    // The livestock market and your herds (ui/actionMenu/livestock.js): +4
    'showLivestockMarket', 'livestockAct', 'showHerds', 'herdAct',
    // The furniture maker (ui/actionMenu/furnishing.js): +2
    'showFurnitureShop', 'furnitureAct',
    'showTownsfolkJournal',
    'showDiscoveries',
    'showOutlawLairs',
    'showBank', 'bankAct',
    'showTrader', 'traderBuy', 'traderSell', 'traderEscort', 'traderQuitEscort', 'traderRob',
    'showMerchantPrince', 'merchantPrinceAct',
    'showGuildhall', 'guildAct',
    'showMerchantLedger', 'merchantLedgerAct',
    'showEconomy', 'economyAct',
    'showTownPeople',
    'showHinterland', 'hinterlandAct',
    'showLanguages', 'languagesAct', 'doBathe', 'showCommissions', 'commissionAct',
    // Arms & Armour (systems/arms.js): equipment, wear, mending, soldiers' kits; the recruit menu's arms line
    'showArms', 'armsAct', 'recruitArmsNote',
    'showHarvests', 'harvestAct',
    'showPublicWorks', 'publicWorksAct',
    'showTradePolicy', 'tradePolicyAct',
    'showLaws', 'lawsAct',
    'showUnderwriter', 'underwriterAct', 'showBourse', 'bourseAct',
    'showMint', 'mintAct',
    'showTreasury', 'treasuryAct',
    'showEstates', 'estateAct', 'showPuttingOut', 'puttingOutAct',
    'showTradingCompany',
    'showHoldingSiegesPanel', 'holdingSiegeAct',
    'showDeeds',
    // The Annals (ui/actionMenu/annals.js): +2
    'showAnnals', 'annalsAct',
    'showNatureJournal',
    // The Season's Reckoning (ui/actionMenu/reckoning.js): +1
    'showReckoning',
    // The Calendar (ui/actionMenu/calendar.js): +1
    'showCalendar', 'showWaitMenu', 'waitDays', 'waitHours', 'showTemple', 'templeAct', '_showTempleFaithChoice', 'showSkipDigest', 'showStandingOrders', 'setStandingOrder', 'setEveningCompany', 'setSkipStop', 'showStable', 'stableAct', 'showCraftWorks', 'craftWorksAct', '_languageJournal', '_chartingSection', 'doChartTile', 'discardChartDraft', 'doWashClothes', 'autoChartArea', 'stopAutoChartArea',
    // the poor, former holdings, the last will (ui/actionMenu/townPoor.js, formerHoldings.js, afterlife.js); your clergy (faithClergy.js); plots against rival Houses (rivalHouses UI); the craft standing order (timeSkip.js); sending for a tradesman (labour.js)
    'townPoorAct', 'showFormerHoldings', 'formerHoldingsAct', '_willCandidates', 'showLastWill', '_rebalanceWill', 'lastWillAct', 'showFaithClergy', 'faithClergyAct', 'rivalSchemesAct', 'setStandingRecipe', 'setStandingCourtPolicy', 'tradesAct',
    'showAmbitionPanel', 'setVictoryGoal', 'showVictoryScene',
    'showCounsel', 'counselGo',
    'showPatronage', 'patronageAct',
    'showUnderworldPanel',
    '_resourceSourceNames', '_constructionHint', 'meetingPresentTreasure',
    'doTrapFurs', 'doIceFish', 'doPlantingContract',
    '_serviceResult', 'showBlacksmithMenu', 'showBlessingMenu', 'showStableMenu', 'showGuardMenu',
    'showTributeMenu', 'showAudienceMenu', 'OUTLAW_REFUSED_ACTIONS', 'refuseIfOutlawed',
    'REALM_POLITICS_AP', 'showRealmWarsMenu', 'showRestorationMenu', '_realmResult',
    // A commission in a realm's army (ui/actionMenu/generalship.js): +2
    'showArmyCommand', 'armyAct',
    // The household guard a realm keeps for you (ui/actionMenu/realmEscort.js): +2
    'showHouseholdGuard', 'guardAct',
    // The House's court: courtiers, offices for them, the regent-designate (ui/actionMenu/social.js): +1
    'showHouseCourt',
    // Back rooms where gaming is forbidden: the door and the way in (ui/actionMenu/gambling.js): +2
    'showBackRoomDoor', 'backRoomEnter',
    // Born to a family: your parents' rules and the parents picker (ui/actionMenu/parents.js): +3
    'showParents', 'showParentPicker', 'parentsAct',
    // The barter table, a market before coin (ui/actionMenu/barterTable.js): +6
    'showBarterTable', 'barterAsk', 'barterOffer', 'barterDrop', 'barterClear', 'barterStrike',
    'AP_COSTS', 'roadFolkAct', 'showRoadFolk', 'DEFERRED_AP_ACTIONS', '_appointTitle', '_buskFortuneTelling', '_buskJuggling',
    '_buskPreaching', '_buskSinging', '_buskStorytelling', '_buskingReward', '_categorizeActions',
    '_doForageMinigame', '_doHuntMinigame', '_doMeditateMinigame', '_doProspectMinigame',
    '_doSmuggleMinigame', '_doTameHorseMinigame', '_doTrainCombatMinigame', '_gamblingCheckAP',
    '_gamblingFinance', '_generatePOIRewards', '_getBountyData', '_getBuskingData', '_getForageData',
    '_getGamblingData', 'DEFAULT_GAMBLING', '_getGamblingSettings', '_getGamblingGame', '_getHuntData', '_getJobData', '_getPlayerSettlementTiles', '_getPlayerStat',
    '_getRelationshipProgress', '_getTavernLuckBonus', '_handleTellStories', '_laborCharisma',
    '_laborCombat', '_laborIntelligence', '_laborReward', '_laborStamina', '_laborStealth', '_startLaborTask',
    '_laborStrength', '_minigameCrownAnchor', '_minigameDragonsFlip',
    'BUILD_CATEGORIES', '_buildOutputText', '_canBuildTechBuilding', '_centerCameraOnPlayer', 'closePanel', 'closePanelAndEndDay', 'closePanelAndRefresh', '_landingCargoText', '_minigameHighLow', '_minigamePoker', '_pendingAP', '_ppDoCaught', '_renderActionButton',
    '_renderActionTile', '_renderAffectionBar', '_renderFishingResults', '_renderRelationshipXPBar',
    '_resignTitle', '_runArcheryFestivalMinigame', '_runJoustingFestivalMinigame',
    '_setIncentiveFromManage', '_showActiveMissionsMenu', '_showAssignMissionForSpy',
    '_showAssignMissionMenu', '_showCapturedBountyDecision', '_showFoundReligionModal',
    '_showMarriageCelebration', '_showMinigamePrompt', '_showMissionTargetSelect', '_showMoveShipMenu',
    '_showRumorResults', '_showSailToMenu', '_showShipBuildConfig', '_showShipManagePanel',
    '_showShipUpgradePanel', '_showSpyRecruitMenu', 'attemptJailbreak', 'enterJailMap', 'beginMarch', 'showMarch', 'attemptServitudeEscape',
    'attemptStealMap', 'buyFreedom', 'buyMapFromTrade', 'changeColonyPolicy', 'clearTrees', 'close',
    'collectGoods', 'commitPendingAP', 'councilConvene', 'councilDeclareWar', 'councilManageFaction',
    'councilVoteTax', 'councilVoteWar', 'countFishingBoats', 'createMap', 'createMenu',
    'demolishInfrastructure', 'digTreasure', 'disembarkShip', 'doBlessSettlement', 'doCaptureCriminal',
    'doCaptureFugitive', 'doCollectTax', 'doCraftCampfire', 'doSeaActivity', 'doFish', 'doForage', 'doFormKingdom',
    'denounceHeresy', 'doHoldCouncil', 'doHunt', 'doMeditate', 'doPickpocket', 'doPledgeAllegiance', 'doPostSignboard',
    'doProspect', 'doRenounceAllegiance', 'doRequestBounty', 'doTameHorse', 'doTrainCombat',
    'executeAddErrors', 'executeChangePolicy', 'executeFoundColony',
    'explorePOI', 'getAPCost', 'getLogisticsDestinationsHtml', 'getVariablesFishingGrounds',
    'giftToIndigenous', 'handleAction', 'learnFromIndigenous', 'meetingAskAboutRealm',
    'meetingDemandTribute', 'meetingImproveRelations', 'meetingPledgeAllegiance',
    'meetingRenounceAllegiance', 'meetingRequestAid', 'meetingRequestTitle', 'meetingRequestTrade',
    'performAttack', 'performRaid', 'performSiege', 'postBail', 'preach', 'readMap', 'reinforceColony',
    'sellMapFromTrade', 'sellMapToArchive', 'sellPlayerMap', 'sendGoldToColony', 'show', 'showAddErrorsMenu',
    'rowToShip', 'showAttackConfirm', 'showBoardShipMenu', 'showHireSailorsMenu', 'showNewLife', 'showNewLifeTowns', 'showNewLifeAt', '_showNewLifeWelcome', '_afterlifeTakeOver', 'beginInterregnum', 'renderInterregnumBar', 'stopInterregnum', 'passInterregnumDays', 'showJumpIn', 'openTileMenu', 'postSignboardAndManageColony', 'showPortMarketMenu', 'showPropertyPicker', 'showRowAshoreMenu', 'showShipHoldMenu', 'showBountyBoardMenu', 'showBuildCulturalMenu', 'showUpgradeCulturalMenu',
    'showBuildInfrastructureMenu', 'showBuildPropertyMenu', 'showBuildTempleMenu', 'showBuskingMenu',
    'showBuyHouseMenu', 'showCartographyMenu', 'showCharacterDataModal', 'showContractMenu',
    'showCouncilMenu', 'showDeathScreen', 'showDonateMenu', 'showDynastyMenu', 'showEspionageMenu',
    'showFestivalMenu', 'showFleetMenu', 'showRoyalCourt', 'showFormKingdomMenu', 'showFoundColonyMenu',
    'showGamblingMenu', 'showHostFeastMenu', 'showHousePanel', 'showIntelJournal', 'showLordMeetingMenu',
    'showManageColonyMenu', 'showManageHouseMenu', 'showManagePropertyMenu', 'showManageSpiesMenu',
    'showMapCollection', 'showMapTradeMenu', 'showMeetPeopleMenu', 'showMiracleMenu',
    'showNegotiateIndigenousMenu', 'showNpcTradeMenu', 'showOddJobsMenu', 'showQuantityInput',
    'showRecruitMenu', 'showRecruitSettlersMenu', 'showReforgeArtifactMenu', 'showRelationshipsMenu',
    'showSeekTitleMenu', 'showShipPassageMenu', 'showShipyardMenu',
    'showSiegeConfirm', 'showSiegePanel', 'siegeAct', 'showSmuggleMenu', 'showTalkLocalsMenu', 'showTavernMenu', 'showTerraformMenu',
    'showTitleStatusPanel', 'showTournamentMenu', 'showTradeMenu', 'showTravelPartyMenu', 'spendAP',
    'tradeWithIndigenous', 'visitHolySite',
    // Matches & Betrothals (ui/actionMenu/matches.js)
    'showMatchesPanel', 'showMatchSeek', 'showMatchTerms', 'matchesDo',
    // The Bowstring, the Synod of the Dead, Wipe Their Name (ui/actionMenu/fratricide.js, cadaverSynod.js, damnatio.js): +6
    'showFratricide', 'fratricideAct', 'showCadaverSynod', 'cadaverSynodAct', 'showDamnatio', 'damnatioAct',
];

let ActionMenu;

beforeAll(async () => {
    if (!DataLoader._gamedata) {
        DataLoader.clearCache();
        await DataLoader.initializeAll();
    }
    ({ ActionMenu } = await import('../ui/actionMenu.js'));
}, 120000); // ~760 modules: ~10 s with vitest's fs module cache warm, a minute cold on a busy CPU

describe('ActionMenu split — structural equivalence', () => {
    it('exposes exactly the original set of members', () => {
        const actual = Object.keys(ActionMenu).sort();
        expect(actual).toEqual([...EXPECTED_KEYS].sort());
    });

    it('has 461 members', () => {
        expect(Object.keys(ActionMenu)).toHaveLength(599); // (+2 hailing road folk, ui/actionMenu/roadFolk.js) (+6 the armourer, your children, your pets) // (+4 your horses and husbandry, ui/actionMenu/horses.js) (+4 music & the stage, contests: ui/actionMenu/minstrelry.js) (+3 the craft bench and the language journal, ui/actionMenu/craftWorks.js, languages.js) (+1 showNatureJournal, ui/actionMenu/natureJournal.js) (+2 your stable, ui/actionMenu/stable.js) (+1 setSkipStop, ui/actionMenu/timeSkip.js) (+3 book passage, ui/actionMenu/passage.js) (+2 building goods carted, ui/actionMenu/buildCarts.js) (+1 setStandingCourtPolicy, ui/actionMenu/timeSkip.js) (+12 the poor, former holdings, the last will, your clergy, plots against rival Houses, the craft order, sending for a tradesman) (+1 setEveningCompany, ui/actionMenu/timeSkip.js; +2 your temple, ui/actionMenu/temple.js; +1 the temple's faith, ui/actionMenu/build.js; +1 waitHours, ui/actionMenu/timeSkip.js; +2 the newcomers' camp, ui/actionMenu/arrivalCamp.js;+3 distribution plans, ui/actionMenu/distribution.js; +2 the Church, ui/actionMenu/church.js; +2 behind the castle walls, ui/actionMenu/grimDeeds.js; +6 the bowstring, the synod of the dead, wipe their name; +1 captivesRowHtml, ui/actionMenu/prisonerFates.js; +2 harrying, ui/actionMenu/harrying.js; +3 prisoners of war, ui/actionMenu/prisonerFates.js; +4 the pit, ui/actionMenu/pitFights.js; +2 blood feuds, ui/actionMenu/bloodFeuds.js; +2 the dead & trophies, ui/actionMenu/gibbets.js; +1 showScaffoldHere; +2 the harbour, ui/actionMenu/harbour.js; +1 rivalSeizeAct; +2 water, ui/actionMenu/water.js; +3 the dungeon, ui/actionMenu/interrogation.js; +5 the scaffold, ui/actionMenu/executions.js; +2 risings, ui/actionMenu/peasantRevolts.js; +4 matches & betrothals, ui/actionMenu/matches.js; +1 rivalCaptiveAct; +6 maiming, ui/actionMenu/maiming.js; +6 haggling, ui/actionMenu/haggle.js; +1 lastCrisisAct; +2 namedLegacy; +2 highCrowns)
    });

    it('every member except the known data props is a function', () => {
        const dataProps = new Set(['AP_COSTS', 'BUILD_CATEGORIES', 'DEFAULT_GAMBLING', 'DEFERRED_AP_ACTIONS', 'OUTLAW_REFUSED_ACTIONS', 'REALM_POLITICS_AP', '_pendingAP']);
        for (const key of Object.keys(ActionMenu)) {
            if (dataProps.has(key)) continue;
            expect(typeof ActionMenu[key], `${key} should be a function`).toBe('function');
        }
    });

    it('is still exposed on the window global for inline handlers', () => {
        expect(window.ActionMenu).toBe(ActionMenu);
    });
});
