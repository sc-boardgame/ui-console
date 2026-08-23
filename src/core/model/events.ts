// Redacted events arrive as `{"@kind": "<Variant>", ...fields}` with hidden fields
// blanked/emptied per viewer (rulesEngine/docs/api-reference.md §5–6). Formatters read
// fields dynamically and must branch on field *presence*, never assume visibility.

export interface RedactedEvent {
  '@kind': string
  [field: string]: unknown
}

/**
 * Every RedactedEvent kind the engine emits — the formatter must cover each. Not "the base game":
 * since engine BW1-BW10 the list includes 56 Brood War kinds a base-ruleset game never produces.
 * They are all listed anyway, because the roster's job is to match the engine's sealed hierarchy
 * exactly (`model/wireManifest.test.ts` diffs it against the engine's own generated manifest), not
 * to predict which ones a given game will use.
 */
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
  // ── Brood War (engine BW1-BW10) ────────────────────────────────────────────
  // Leadership cards (BW3). `LeadershipCardCommitted` is per-viewer redacted: `card`/`resolution`
  // are blanked for everyone but the committer until `LeadershipCardsRevealed` fires.
  'LeadershipChoiceOpened',
  'LeadershipCardCommitted',
  'LeadershipCardsRevealed',
  'FirstPlayerReassigned',
  'ResourceTokensGranted',
  'UndepleteChoiceOpened',
  'ResourceCardsUndepletedByLeadershipCard',
  'UnitBuiltOntoLeadershipCard',
  'UnitsMintedOnLeadershipCard',
  'UnitsMovedFromLeadershipCard',
  // Order-reveal reaction window (D12) & Maelstrom.
  'OrderRevealReactionsOpened',
  'OrderRevealReactionDeclined',
  'MaelstromUsed',
  // Board installations (BW4).
  'InstallationDecisionPending',
  'InstallationPlaced',
  'InstallationDestroyed',
  'WarpGateRelocationChoiceOpened',
  'UnitsRelocatedByWarpGate',
  'WarpGateRelocationDeclined',
  // Special Order Pool & the Star order (BW5).
  'SpecialOrdersRetrievedFromPool',
  'StarOrderTreatedAsSpecial',
  // The Defend order & guard tokens (BW6).
  'DefendOrderBegan',
  'GuardTokenPlaced',
  'GuardTokenDiscarded',
  'GuardTokenDiscardedForHealthBonus',
  // The new modules (BW7).
  'DefensiveModuleUnitsSwapped',
  // New combat keywords (BW8/BW9).
  'CombatCardsFlipped',
  'CollateralDamageChoiceAwaited',
  'ForcedDestroyChoiceAwaited',
  'PreValueForcedDestroyChoiceAwaited',
  'StartOfBattleForcedDestroyChoiceAwaited',
  'StartOfBattleForcedDestroyResolved',
  'RechargeChoiceAwaited',
  'RechargeChoiceResolved',
  'CardRecharged',
  'UnitMindControlled',
  'WorkersDestroyedOnResourceCard',
  'InstallationSwapOfferAwaited',
  'InstallationSwapOfferResolved',
  'InstallationSwapUsed',
  // Heroes & Stage II Leadership cards (BW10).
  'HeroPlacementPending',
  'HeroPlaced',
  'HeroPlacementImpossible',
  'HeroRespawnChoiceOpened',
  'HeroRespawned',
  'HeroRespawnDeclined',
  'HeroRetaliationPending',
  'HeroRetaliationTargetDestroyed',
  'HeroRetaliationDeclined',
  'HeroRetaliationImpossible',
  'HeroBattleWideBonusGranted',
  'FreeHeroResearchPending',
  'FreeHeroResearchDeclined',
  'TechnologyGrantedByHeroGain',
  'CombatDeckSearchPending',
  'CombatCardSearchedByHero',
] as const

export type EventKind = (typeof EVENT_KINDS)[number]
