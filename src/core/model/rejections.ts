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

  // ── Brood War (BW2–BW11) ───────────────────────────────────────────────────
  // Grouped by the mechanic that produces them, mirroring `Rejection.java`'s own ordering
  // intent rather than one flat alphabetical run — the same shape the base-game sections above
  // use. Nothing here is reachable under the base ruleset.

  // Resource tokens (`RES-BW-105`, BW2) — the other half of the payment refactor
  // `model/commands.ts` documents.
  'InsufficientResourceTokens',
  'InvalidResourceTokenChoice',
  'NoResourceTokenChoicePending',

  // Leadership cards (`LEAD-BW-*`, BW3) and the units a Stage I card holds off-board (Decision D11)
  'NoLeadershipChoicePending',
  'NotAwaitingLeadershipChoice',
  'WrongLeadershipCardFactionOrStage',
  'LeadershipCardEffectNotYetAvailable',
  'IllegalLeadershipCardResolution',
  'IllegalLeadershipCardBuildDestination',
  'UnitNotHeldOnLeadershipCard',
  'UnitHeldOnLeadershipCard',

  // The Brood War board: unit-limit areas and installations (`UNIT-BW-015`/`017`, `INST-BW-*`, BW4)
  'AreaRestrictsUnitType',
  'AreaRestrictsBaseOrInstallation',
  'AreaAlreadyHasBaseOrInstallation',
  'NoInstallationDecisionPending',
  'InstallationComponentLimitExceeded',
  'NoInstallationSwapOfferPending',
  'BaseNotAnEligibleInstallationSwapTarget',
  'ComponentNotAvailableUnderRuleset',

  // The Special Order Pool, strategic areas and the Star order (`SPO-BW-035`/`037`, BW5)
  'SpecialOrderPoolExhausted',
  'NoStarOrderTokenGranted',
  'StarOrderTypeChoiceRequired',

  // The Defend order and guard tokens (`DEF-BW-*`, BW6)
  'NoDefendOrderInProgress',
  'NoDefendOrderTokenAvailable',
  'DefendOrderAlreadyUsedThisPhase',
  'GuardTokenComponentLimitExceeded',
  'GuardTokenNotInContestedArea',
  'HealthBonusAlreadyGranted',

  // The new modules (`MOD-BW-120`, `BTL-BW-065`, BW7)
  'ModuleNotOwned',
  'DefensiveModuleDefenderOnly',
  'DefensiveModuleAlreadyUsed',
  'DefensiveModuleUnitsMustDifferSkirmishes',
  'DefensiveModuleTargetIneligible',
  'UnitNotFrontLineOrSupport',

  // The new combat keywords (`KEY-BW-240`/`270`, BW8) and the Step-2 forced destroy (BW9)
  'NoCollateralDamageChoicePending',
  'CollateralDamageChoiceNotEligible',
  'NoRechargeChoicePending',
  'NoForcedDestroyChoicePending',
  'NoStartOfBattleForcedDestroyChoicePending',
  'StartOfBattleForcedDestroyChoicePending',
  'ForcedDestroyAbilityRequiredUnitAbsent',
  'ForcedDestroyAbilityWrongBattleSide',
  'RestorationRequiresUnitPresent',

  // The order-reveal reaction window (Decision D12) — Maelstrom and Conclave Fleet
  'OrderRevealReactionPending',
  'NoOrderRevealReactionPending',
  'NotAMaelstromCard',
  'BlockedByMaelstrom',

  // Heroes (`HERO-BW-*`, BW10)
  'NoHeroPlacementPending',
  'NoHeroRespawnPending',
  'AreaLacksBaseOrOvermindInstallation',
  'NoHeroRetaliationPending',
  'HeroRetaliationTargetNotEligible',
  'NoFreeHeroResearchPending',
  'NoCombatDeckSearchPending',
  'CardNotInCombatDeckDrawPile',
  'NotAHeroStartOfBattleAbility',

  // Regrouping-phase Leadership-card windows: Riches Of Aiur and the Warp Gate
  'NoUndepleteChoicePending',
  'IllegalUndepleteChoice',
  'NoWarpGateRelocationChoicePending',
  'UnitsNotInWarpGateArea',

  // Forward Planning's mandatory base decision
  'ForwardPlanningBaseIsMandatory',
] as const

export type RejectionKind = (typeof REJECTION_KINDS)[number]
