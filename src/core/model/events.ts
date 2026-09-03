// Redacted events arrive as `{"@kind": "<Variant>", ...fields}` with hidden fields
// blanked/emptied per viewer (rulesEngine/docs/api-reference.md §5–6). Formatters read
// fields dynamically and must branch on field *presence*, never assume visibility.

export interface RedactedEvent {
  '@kind': string
  [field: string]: unknown
}

/** Every RedactedEvent kind the base game emits — the formatter must cover each. */
export const EVENT_KINDS = [
  // Planning & round flow
  'OrderPlaced',
  'ExecutionPhaseBegan',
  'PlanningPhaseBegan',
  'RegroupingPhaseBegan',
  // Execution — reveal / resolve / turn
  'OrderRevealed',
  'OrderReturned',
  'ExecutionTurnAdvanced',
  'EventCardDrawn',
  // Build construction
  'BuildingStarted',
  'BuildStepAdvanced',
  'WorkersBuilt',
  'TransportBuilt',
  'UnitBuilt',
  'BaseBuilt',
  'BuildingPurchased',
  'ModulePurchased',
  // Mobilize & voluntary destruction
  'MobilizationStarted',
  'UnitMoved',
  'BaseMoved',
  'UnitDestroyed',
  'BaseDestroyed',
  'TransportDestroyed',
  // Regrouping steps
  'RegroupingStepAdvanced',
  'ResourceCardLost',
  'ResourceCardGained',
  'WorkersRetrieved',
  'ConquestPointsGained',
  'EventCardsRevealedToOwner',
  'EventCardDrawnForImmediateExecution',
  'EventCardExecuted',
  'EventCardsDiscardedUnexecuted',
  'HandLimitExceeded',
  'CombatCardsDiscarded',
  'HandLimitSatisfied',
  'FirstPlayerPassed',
  // Win conditions & elimination
  'GameEnded',
  'PlayerEliminated',
  // Setup & galaxy
  'SetupStepAdvanced',
  'FirstPlayerDetermined',
  'FactionChosen',
  'EventDeckAssembled',
  'PlanetsDrawn',
  'PlanetPlaced',
  'NavigationRouteCreated',
  'BaseDecisionPending',
  'BasePlaced',
  'BasePlacementDeclined',
  'ZAxisRoutePlacementBegan',
  'ZAxisRouteCreated',
  'ZAxisRouteUnplaceable',
  'StartingForcesPlaced',
  'FactionDecksSplit',
  'StartingHandDrawn',
  // Combat
  'OrderTokenPlacedInBattle',
  'BattleStepAdvanced',
  'CombatCardsDrawn',
  'SkirmishPaired',
  'SkirmishUnpaired',
  'BattleSideAwaited',
  'SupportAssigned',
  'SupportUnassigned',
  'StandardCardPlaced',
  'ReinforcementCardPlaced',
  'CombatCardUnplaced',
  'CombatCardPlacedFromDeck',
  'SkirmishCardsRevealed',
  'SkirmishTargetChoiceAwaited',
  'SkirmishResolved',
  'BattleOutcomeDetermined',
  'RetreatPending',
  'BattleConcluded',
  // Combat abilities & keywords (M9)
  'BattleWideDetectorGranted',
  'PlayAreaTechnologyReturnedToDeck',
  'WorkerDestroyed',
  'WorkerMovedToUnavailablePool',
  'RecallUsed',
  'CombatCardCanceled',
  'CancelReplacementAwaited',
  'CancelReplacementFulfilled',
  'EndOfDestroyUnitsCasualtyAwaited',
  'CloakWithdrawalAwaited',
  'CloakWithdrawalResolved',
  'SplashTriggerCredited',
  'ExtraCasualtiesScheduled',
  'SplashCasualtyResolved',
  // Research & technology (M10.2/M10.4)
  'ResearchStarted',
  'ResearchStepAdvanced',
  'TechnologyPurchased',
  'TechnologyCardMovedToHand',
  // Battle-modifier Event cards (M11.1)
  'BattleWideBonusGranted',
  'CardPlayConstraintImposed',
  // Strategy family + Adaptive Strategy (M11.2)
  'AdaptiveStrategyCardsDrawn',
  'AdaptiveStrategyCardChosen',
  'IndustrialStrategyUsed',
  'CombatCardsRecoveredByStrategy',
  'StrategyChoiceResolved',
  'StrategyCardSuperseded',
  // Event-card effects (M11.3–M11.5): units/transports/areas/workers/routes/buildings/modules/tech
  'EventCardDiscardedFromPlayArea',
  'UnitsGrantedByEventCard',
  'TransportsGrantedByEventCard',
  'AreasDepletedByEventCard',
  'WorkersGrantedByEventCard',
  'AreaUndepletedByEventCard',
  'TransportsRelocatedByEventCard',
  'NavigationRouteEndpointsSwapped',
  'BuildingGrantedByEventCard',
  'ModuleGrantedByEventCard',
  'TechnologyGrantedByEventCard',
  'TechnologyCardMovedToHandByEventCard',
  'EventCardDiscardedBySaboteur',
  'EventCardShuffledBackIntoDeck',
  // Planning-phase & pre-execution Event cards (M11.6)
  'PreemptiveActionUsed',
  'PreemptiveActionDeclined',
  'UnexpectedActionUsed',
  'UnexpectedActionDeclined',
  'PlanningPhaseCloseChoicesOpened',
  'DoubleTimeUsed',

  // ── Brood War (BW2–BW11) ───────────────────────────────────────────────────
  // Grouped by mechanic, the same way the base-game sections above are, and in the same order as
  // `model/rejections.ts`'s own Brood War block.

  // Resource tokens (`RES-BW-105`)
  'ResourceTokensGranted',

  // Leadership cards (`LEAD-BW-*`) and the units a Stage I card holds off-board
  'LeadershipChoiceOpened',
  'LeadershipCardCommitted',
  'LeadershipCardsRevealed',
  'FirstPlayerReassigned',
  'UnitsMintedOnLeadershipCard',
  'UnitBuiltOntoLeadershipCard',
  'UnitsMovedFromLeadershipCard',

  // Installations (`INST-BW-*`)
  'InstallationDecisionPending',
  'InstallationPlaced',
  'InstallationDestroyed',
  'InstallationSwapOfferAwaited',
  'InstallationSwapOfferResolved',
  'InstallationSwapUsed',

  // The Special Order Pool and the Star order (`SPO-BW-035`/`037`, `REGR-BW-105`)
  'SpecialOrdersRetrievedFromPool',
  'StarOrderTreatedAsSpecial',

  // The Defend order and guard tokens (`DEF-BW-*`)
  'DefendOrderBegan',
  'GuardTokenPlaced',
  'GuardTokenDiscarded',
  'GuardTokenDiscardedForHealthBonus',

  // The new modules (`MOD-BW-120`)
  'DefensiveModuleUnitsSwapped',

  // The new combat keywords (`KEY-BW-240`/`260`/`270`) and the forced-destroy pauses
  'CollateralDamageChoiceAwaited',
  'WorkersDestroyedOnResourceCard',
  'UnitMindControlled',
  'RechargeChoiceAwaited',
  'RechargeChoiceResolved',
  'CardRecharged',
  'CombatCardsFlipped',
  'ForcedDestroyChoiceAwaited',
  'PreValueForcedDestroyChoiceAwaited',
  'StartOfBattleForcedDestroyChoiceAwaited',
  'StartOfBattleForcedDestroyResolved',

  // The order-reveal reaction window (Decision D12)
  'OrderRevealReactionsOpened',
  'OrderRevealReactionDeclined',
  'MaelstromUsed',

  // Heroes (`HERO-BW-*`)
  'HeroPlacementPending',
  'HeroPlacementImpossible',
  'HeroPlaced',
  'HeroRespawnChoiceOpened',
  'HeroRespawned',
  'HeroRespawnDeclined',
  'HeroRetaliationPending',
  'HeroRetaliationImpossible',
  'HeroRetaliationTargetDestroyed',
  'HeroRetaliationDeclined',
  'HeroBattleWideBonusGranted',
  'FreeHeroResearchPending',
  'FreeHeroResearchDeclined',
  'TechnologyGrantedByHeroGain',
  'CombatDeckSearchPending',
  'CombatCardSearchedByHero',

  // Regrouping-phase Leadership-card windows: Riches Of Aiur and the Warp Gate
  'UndepleteChoiceOpened',
  'ResourceCardsUndepletedByLeadershipCard',
  'WarpGateRelocationChoiceOpened',
  'UnitsRelocatedByWarpGate',
  'WarpGateRelocationDeclined',
] as const

export type EventKind = (typeof EVENT_KINDS)[number]
