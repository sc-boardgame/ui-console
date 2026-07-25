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
] as const

export type EventKind = (typeof EVENT_KINDS)[number]
