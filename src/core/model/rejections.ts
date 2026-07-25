// Rejections arrive as `{"@kind": "<Variant>", ...fields, "rule": "<RuleId>"}`.
// The formatter (format/rejection.ts) writes a bespoke message per kind; this module
// carries the loose wire type plus the authoritative kind roster the exhaustiveness
// test checks against (rulesEngine/docs/api-reference.md §4).

export interface Rejection {
  '@kind': string
  rule: string
  [field: string]: unknown
}

export const REJECTION_KINDS = [
  // Turn / phase structure
  'NotYourTurn',
  'WrongPhase',
  'GameOver',
  // Planning
  'NoFriendlyPresence',
  'OrderTypeExhausted',
  // Execution reveal/resolve
  'OrderNotRevealable',
  'OrderNotRevealed',
  'OrderAlreadyRevealed',
  // Build / construction
  'NoBuildInProgress',
  'WrongBuildStep',
  'IllegalResourcePayment',
  'InsufficientWorkers',
  'IncorrectResourcePayment',
  'UnitBuildLimitExceeded',
  'UnitTypeNotUnlocked',
  'AreaOccupiedByEnemy',
  'NoFriendlyUnitInArea',
  'BaseAlreadyOnPlanet',
  'BaseAlreadyBuiltThisOrder',
  'RouteNotConnected',
  'TransportAlreadyOnRoute',
  'BuildingAlreadyPurchasedThisOrder',
  'ModuleAlreadyPurchasedThisOrder',
  'BuildingLevelSkipped',
  'InvalidTechRequiredUnitDestroyCost',
  // Voluntary destruction
  'UnitNotOwnedByPlayer',
  'BaseNotOwnedByPlayer',
  'TransportNotOwnedByPlayer',
  'CannotDestroyDuringBattle',
  // Regrouping steps 8–9
  'NoEventCardTurnPending',
  'EventCardNotHeld',
  'EndDrawsNearCardMustBePlayedFirst',
  'NoDiscardOwed',
  'CardNotInHand',
  // Setup / galaxy
  'WrongSetupStep',
  'FactionAlreadyClaimed',
  'PlanetNotInHand',
  'AttachmentRequired',
  'PlanetNotYetPlaced',
  'ConnectorSideOccupied',
  'TargetPositionOccupied',
  'ConnectorSideNotPrinted',
  'NoBaseDecisionPending',
  'AreaIndexOutOfRange',
  'ZAxisEndpointsShareSamePlanet',
  'StartingUnitCountMismatch',
  'AreaUnitLimitExceeded',
  // Mobilize
  'NoMobilizeInProgress',
  'UnitNotOnActivePlanet',
  'UnitAlreadyOnActivePlanet',
  'NoFriendlyTransportOnRoute',
  'SecondEnemyAreaThisOrder',
  'RaceLacksAbility',
  'BaseNotOnActivePlanet',
  'AreaNotFriendly',
  // Combat
  'NoBattleInProgress',
  'WrongBattleStep',
  'UnitNotInContestedArea',
  'UnitAlreadyFrontLine',
  'SkirmishIndexOutOfRange',
  'ArrangementIncomplete',
  'NotABattleParticipant',
  'UnitAlreadyAssignedAsSupport',
  'SupportNotAssigned',
  'SupportAssignmentIncomplete',
  'CardNotStandardCard',
  'CardNotReinforcementCard',
  'SkirmishAlreadyHasStandardCard',
  'SkirmishStandardCardMissing',
  'SkirmishStandardCardFromDeck',
  'SkirmishAlreadyHasReinforcementCard',
  'CombatCardSlotEmpty',
  'CannotUnplaceCardPlayedFromDeck',
  'CardPlacementIncomplete',
  'SkirmishResolutionPending',
  'SkirmishAlreadyResolved',
  'NoSkirmishTargetChoicePending',
  'NotAwaitingTargetChoice',
  'UnitNotAValidTarget',
  'NoRetreatPending',
  'RetreatUnitCountMismatch',
  'RetreatDestinationSameArea',
  // Combat abilities & keywords (M9)
  'UnitHasAssist',
  'NoCancelReplacementPending',
  'NotAwaitingCancelReplacement',
  'NoEndOfDestroyUnitsChoicePending',
  'UnitNotAnEligibleCasualty',
  'NoCloakWithdrawalPending',
  'PlayAreaTechnologyNotOwned',
  'NotAStartOfBattleAbility',
  'ConsumeRequiresUnitPresent',
  'NoWorkersAvailable',
  'RecallAlreadyUsed',
  'RecallNotOwned',
  'NoFriendlyArbiterInArea',
  'NoSplashCasualtyPending',
] as const

export type RejectionKind = (typeof REJECTION_KINDS)[number]
