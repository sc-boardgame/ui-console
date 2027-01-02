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
  'TeamWouldHoldEveryArea',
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
  // Accelerated Progress's two-command split (rulesEngine cf028d6)
  'RecursiveEventCardResolutionMustBeResolvedFirst',
  'NoRecursiveEventCardResolutionPending',
  'EventDeckExhausted',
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
  'UnitAlreadyInArea',
  'NoFriendlyTransportOnRoute',
  'SecondEnemyAreaThisOrder',
  'UnitAlreadyMovedThisOrder',
  'RaceLacksAbility',
  'BaseNotOnActivePlanet',
  'NoUnitMovedYet',
  'AreaNotFriendly',
  'AreaHeldByTeammate',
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
  'MindControlledUnitUsesOwnersDeck',
  'SkirmishAlreadyHasReinforcementCard',
  'CombatCardSlotEmpty',
  // rulesEngine 22e273e (RCH_BG_080 gap-fix): PlaceCombatCardFromDeck/UseAdaptiveStrategy found no
  // standard Combat card anywhere in the acting player's draw pile or discard pile combined —
  // refused up front instead of reshuffling the same cards forever.
  'NoStandardCombatCardRemaining',
  'CannotUnplaceCardPlayedFromDeck',
  'CardPlacementIncomplete',
  'SkirmishResolutionPending',
  'SkirmishAlreadyResolved',
  'NoSkirmishTargetChoicePending',
  'NotAwaitingTargetChoice',
  'UnitNotAValidTarget',
  'NoRetreatPending',
  'NoExcessUnitLossPending',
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
  // rulesEngine 1b171ae (closes rulesEngine issue #16): Command.ChooseSpecialResearchCapability's
  // `card` doesn't fit its `choice` — TECH_CARD_TO_HAND named no card, or one not among this
  // order's own purchasedCombatDeckCards; or DRAW_EVENT_CARD named a card at all.
  'InvalidTechCardChoice',
  'NotASpecialOrder',
  'SpecialDiscountAlreadyUsed',
  'SpecialDiscountNotForWorkers',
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
  // ── Brood War (engine BW1-BW10) ────────────────────────────────────────────
  // Ruleset availability (BW1). The one rejection that is purely about which game you are in.
  'ComponentNotAvailableUnderRuleset',
  // Resource tokens & payment (BW2).
  'InsufficientResourceTokens',
  'InvalidResourceTokenChoice',
  'NoResourceTokenChoicePending',
  // Leadership cards (BW3).
  'NoLeadershipChoicePending',
  'NotAwaitingLeadershipChoice',
  'WrongLeadershipCardFactionOrStage',
  'IllegalLeadershipCardResolution',
  'LeadershipCardEffectNotYetAvailable',
  'IllegalLeadershipCardBuildDestination',
  'UnitHeldOnLeadershipCard',
  'UnitNotHeldOnLeadershipCard',
  'ForwardPlanningBaseIsMandatory',
  'NoUndepleteChoicePending',
  'IllegalUndepleteChoice',
  // Order-reveal reaction window (D12) & Maelstrom.
  'NoOrderRevealReactionPending',
  'OrderRevealReactionPending',
  'NotAMaelstromCard',
  'BlockedByMaelstrom',
  // Board installations (BW4).
  'NoInstallationDecisionPending',
  'InstallationComponentLimitExceeded',
  'AreaAlreadyHasBaseOrInstallation',
  'AreaRestrictsBaseOrInstallation',
  'AreaRestrictsUnitType',
  'AreaLacksBaseOrOvermindInstallation',
  'NoWarpGateRelocationChoicePending',
  'UnitsNotInWarpGateArea',
  // Special Order Pool & the Star order (BW5).
  'SpecialOrderPoolExhausted',
  'SpecialOrderTokenNotRemovable',
  'NoStarOrderTokenGranted',
  'StarOrderTypeChoiceRequired',
  // The Defend order & guard tokens (BW6).
  'NoDefendOrderTokenAvailable',
  'DefendOrderAlreadyUsedThisPhase',
  'NoDefendOrderInProgress',
  'GuardTokenComponentLimitExceeded',
  'GuardTokenNotInContestedArea',
  'HealthBonusAlreadyGranted',
  // The new modules (BW7).
  'ModuleNotOwned',
  'DefensiveModuleAlreadyUsed',
  'DefensiveModuleDefenderOnly',
  'DefensiveModuleTargetIneligible',
  'DefensiveModuleUnitsMustDifferSkirmishes',
  'UnitNotFrontLineOrSupport',
  // New combat keywords (BW8/BW9).
  'NoCollateralDamageChoicePending',
  'CollateralDamageChoiceNotEligible',
  'NoForcedDestroyChoicePending',
  'NoStartOfBattleForcedDestroyChoicePending',
  'StartOfBattleForcedDestroyChoicePending',
  'ForcedDestroyAbilityRequiredUnitAbsent',
  'ForcedDestroyAbilityWrongBattleSide',
  'NoRechargeChoicePending',
  'RestorationRequiresUnitPresent',
  'NoInstallationSwapOfferPending',
  'BaseNotAnEligibleInstallationSwapTarget',
  // Heroes & Stage II Leadership cards (BW10).
  'NoHeroPlacementPending',
  'NoHeroRespawnPending',
  'NoHeroRetaliationPending',
  'HeroRetaliationTargetNotEligible',
  'NoFreeHeroResearchPending',
  'NoCombatDeckSearchPending',
  'CardNotInCombatDeckDrawPile',
  'NotAHeroStartOfBattleAbility',
  // The remaining Stage II Leadership cards (BW10.11-BW10.13).
  'NoFreeBuildGranted',
  'FreeBuildAlreadyUsed',
  'NoConquestPointTokenPlacementPending',
  'IllegalConquestPointTokenArea',
  'NoOrderStackOnPlanet',
  // Stage III Leadership cards (BW11).
  'OpponentOrderCapReached',
  'OrderTypeOverrideNotGranted',
  'NoFreeUnitPlacementPending',
  'IllegalFreeUnitType',
  'NoPsiDisruptorDecisionPending',
  'NoFriendlyUnitOnPlanet',
  'PsiDisruptorRetreatUnitsMismatch',
  'NoLeadershipCardResolutionPending',
  'NoBonusOrderPlacementPending',
  'FactionNotInScenario',
  'StartingTransportMismatch',
  'ScenarioItemOutOfReach',
  'BridgeClosed',
  'BunkerNotRepairable',
  'ForbiddenInScenario',
  'NotInTheGame',
  'NothingToUndo',
  'FactionChoiceNotMovable',
] as const

export type RejectionKind = (typeof REJECTION_KINDS)[number]
