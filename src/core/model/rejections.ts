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
  // Printed physical-component caps (RuleId.UNIT_BG_050) — distinct from UnitBuildLimitExceeded's
  // per-build-order tally (UNIT_BG_030) and ModuleSpaceExhausted's combined Faction-Sheet cap
  // (MOD_BG_010) below. Java source order (Rejection.java) mirrored here.
  'WorkerComponentLimitExceeded',
  'BaseComponentLimitExceeded',
  'TransportComponentLimitExceeded',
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
  'UnitAlreadyMovedThisOrder',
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
  // Research (M10.2/M10.4)
  'NoResearchInProgress',
  'WrongResearchStep',
  'TechnologyNotInDeck',
  'NoFriendlyBase',
  'NoTechnologyPurchasedThisOrder',
  'NotASpecialOrder',
  'SpecialDiscountAlreadyUsed',
  'InsufficientResearchModules',
  'ModuleSpaceExhausted',
  // Printed physical-component caps (RuleId.UNIT_BG_050), distinct from ModuleSpaceExhausted's
  // combined Faction-Sheet cap just above — same family as the Worker/Base/Transport component
  // limits in the Build/construction section, Java source order mirrored here.
  'ModuleComponentLimitExceeded',
  'UnitComponentLimitExceeded',
  'WrongRaceUpgrade',
  'BlockedByLimitedOrbitalDefense',
  // Event-card effects (M11.1–M11.6)
  'EventCardNotInPlayArea',
  'NotAStartOfBattleEventCardAbility',
  'NoAdaptiveStrategyChoicePending',
  'NoStrategyChoiceOwed',
  'WrongStrategyChoiceCommand',
  'IllegalCombatCardRecoverySelection',
  'NoPlanningPhaseChoiceOwed',
  'PreemptiveActionChoicePending',
  // rulesEngine PR #19 (sc-boardgame/rulesEngine#20): PlaceOrder with the Planning schedule already
  // spent — the phase-close window an Unexpected Action holder keeps open. Refusing there is what
  // replaced an unguarded `pending().get(0)` that threw and 500'd every seat's view refresh.
  'PlanningScheduleExhausted',
  'WrongEventCardEffectCommand',
  'IllegalEventCardSelection',
  'IllegalEventCardResolution',
] as const

export type RejectionKind = (typeof REJECTION_KINDS)[number]
