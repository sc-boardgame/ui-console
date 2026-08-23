// The rejection formatter — a bespoke one-sentence explanation per Rejection variant
// (rulesEngine/docs/api-reference.md §4). Never throws: unknown kinds/malformed fields
// degrade to a generic raw-field rendering instead of crashing the console.

import { REJECTION_KINDS } from '../model/rejections.js'
import type { Rejection } from '../model/rejections.js'
import type { FmtCtx } from './event.js'
import { labelBase, labelCard, labelOrder, labelResourceCard, labelUnit } from './idLabels.js'
import type { BaseId, OrderId, ResourceCardId, TransportId, UnitId } from '../model/ids.js'
import type { LeadershipCardIdJson } from '../model/catalog.js'

export type { FmtCtx }

function get<T>(r: Rejection, key: string): T | undefined {
  return r[key] as T | undefined
}

function pname(ctx: FmtCtx, id: string): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
}

/** A Leadership card by printed name where the catalog knows it, else its own coordinates. */
function lcard(ctx: FmtCtx, id: unknown): string {
  const c = id as LeadershipCardIdJson | undefined
  if (!c) return 'that Leadership card'
  return ctx.catalog?.leadershipCardName(c) ?? `${c.faction} stage ${c.stage} card ${c.index}`
}

// ── one bespoke explanation per REJECTION_KINDS entry ────────────────────────

export const REJECTION_MESSAGES: Record<string, (r: Rejection, ctx: FmtCtx) => string> = {
  // Turn / phase structure
  NotYourTurn: (r) => `it's ${get<string>(r, 'expected') ?? '?'}'s turn (you acted as ${get<string>(r, 'actual') ?? '?'})`,
  WrongPhase: () => `that command doesn't belong to the active phase`,
  GameOver: () => `the game is already over`,

  // Planning
  NoFriendlyPresence: (r, ctx) => `no friendly presence on or adjacent to ${pname(ctx, get<string>(r, 'planet') ?? '?')}`,
  OrderTypeExhausted: (r) => `no unused ${get<string>(r, 'type') ?? '?'} order tokens left this round`,

  // Execution reveal/resolve
  // Engine commit bf6039b: keyed by `planet`, not `order` — `RevealOrder` itself no longer names
  // an `OrderId` (see catalogOfCommands.ts's RevealOrder note), so the rejection follows suit:
  // either that planet's stack is empty, or its top-of-stack token belongs to someone else.
  OrderNotRevealable: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')} has no revealable order for you (empty stack, or its top token isn't yours)`,
  OrderNotRevealed: () => `that order isn't the one currently revealed for you`,
  OrderAlreadyRevealed: (r) => {
    const revealed = get<{ type: string }>(r, 'revealed')
    return `you already have ${revealed ? `a ${revealed.type}` : 'an'} order revealed and pending`
  },

  // Build / construction
  NoBuildInProgress: () => `no build order is open for that order`,
  WrongBuildStep: (r) => `that command belongs to a different build sub-step (currently ${get<string>(r, 'actual') ?? '?'})`,
  IllegalResourcePayment: (r, ctx) => {
    const card = get<ResourceCardId>(r, 'card')
    return `${card ? labelResourceCard(card, ctx.catalog) : 'that resource card'} is not a legal payment card here`
  },
  InsufficientWorkers: () => `that payment would spend more workers than you have available`,
  IncorrectResourcePayment: (r) => {
    const cost = get<{ mineral: number; gas: number }>(r, 'cost')
    return `payment doesn't match the printed cost${cost ? ` (${cost.mineral} mineral + ${cost.gas} gas)` : ''}`
  },
  UnitBuildLimitExceeded: (r) => `this build order is past its unit build limit (${get<number>(r, 'limit') ?? '?'})`,
  WorkerComponentLimitExceeded: (r) =>
    `you already have all ${get<number>(r, 'limit') ?? '?'} of your race's printed worker components in play (available + unavailable + working)`,
  BaseComponentLimitExceeded: (r) =>
    `you already have all ${get<number>(r, 'limit') ?? '?'} of your race's printed base components in play`,
  TransportComponentLimitExceeded: (r) =>
    `you already have all ${get<number>(r, 'limit') ?? '?'} of your race's printed transport components in play`,
  UnitTypeNotUnlocked: (r, ctx) => {
    const unit = get<string>(r, 'unit')
    return `no building you've constructed unlocks ${unit ? (ctx.catalog?.unitName(unit) ?? unit) : 'that unit'}`
  },
  AreaOccupiedByEnemy: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} holds an enemy`,
  NoFriendlyUnitInArea: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} needs a friendly unit present`,
  BaseAlreadyOnPlanet: (r, ctx) => `you already have a base on ${pname(ctx, get<string>(r, 'planet') ?? '?')}`,
  BaseAlreadyBuiltThisOrder: () => `you may build at most one base per order`,
  RouteNotConnected: (r) => `route r${get<number>(r, 'route') ?? '?'} doesn't connect to the active planet`,
  TransportAlreadyOnRoute: (r) => `you already have a transport on route r${get<number>(r, 'route') ?? '?'}`,
  BuildingAlreadyPurchasedThisOrder: () => `you may purchase at most one building per order`,
  ModuleAlreadyPurchasedThisOrder: () => `you may purchase at most one module per order`,
  BuildingLevelSkipped: (r) =>
    `${get<string>(r, 'track') ?? 'that'} building must be purchased one level at a time (currently level ${get<number>(r, 'currentLevel') ?? '?'}, tried level ${get<number>(r, 'attemptedLevel') ?? '?'})`,
  InvalidTechRequiredUnitDestroyCost: (r, ctx) => {
    const requiredType = get<string>(r, 'requiredType')
    return `this tech-required unit needs exactly ${get<number>(r, 'requiredCount') ?? '?'} of your own ${requiredType ? (ctx.catalog?.unitName(requiredType) ?? requiredType) : 'matching'} unit(s) destroyed as its cost`
  },

  // Voluntary destruction
  UnitNotOwnedByPlayer: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} isn't yours (or doesn't exist)`
  },
  BaseNotOwnedByPlayer: (r) => {
    const base = get<BaseId>(r, 'base')
    return `${base ? labelBase(base) : 'that base'} isn't yours (or doesn't exist)`
  },
  TransportNotOwnedByPlayer: (r) => {
    const transport = get<TransportId>(r, 'transport')
    return `${transport ? `transport #${transport.index}` : 'that transport'} isn't yours (or doesn't exist)`
  },
  CannotDestroyDuringBattle: () => `a battle is currently open on that planet — voluntary destruction is refused mid-battle`,

  // Regrouping Steps 8-9
  NoEventCardTurnPending: () => `nobody owes an event-card turn right now`,
  EventCardNotHeld: (r, ctx) => `${get<number>(r, 'card') != null ? ctx.catalog?.eventCardName(get<number>(r, 'card')!) ?? `#${get<number>(r, 'card')}` : 'that card'} isn't currently revealed for you`,
  EndDrawsNearCardMustBePlayedFirst: () => `a mandatory "The End Draws Near" card must be played, not skipped/declined`,
  // Accelerated Progress's two-command split (rulesEngine cf028d6). The first is the precedence
  // rule — same shape as `EndDrawsNearCardMustBePlayedFirst` above; the second names the card you
  // actually owe, so the message can say which; the third is defensive on the engine's side (no
  // base-game mechanic reshuffles the Event deck) and should never be seen in practice.
  RecursiveEventCardResolutionMustBeResolvedFirst: () => `you already drew an event card for immediate execution — resolve that one first`,
  NoRecursiveEventCardResolutionPending: (r, ctx) => `${get<number>(r, 'card') != null ? ctx.catalog?.eventCardName(get<number>(r, 'card')!) ?? `#${get<number>(r, 'card')}` : 'that card'} isn't an event card you owe an immediate resolution for`,
  EventDeckExhausted: () => `the event deck is empty — there was no card left to draw`,
  NoDiscardOwed: () => `you aren't on the discard roster`,
  CardNotInHand: (r, ctx) => `${ctx.catalog?.cardName(get<number>(r, 'card') ?? -1) ?? `#${get<number>(r, 'card') ?? '?'}`} is not in your hand`,

  // Setup / galaxy
  WrongSetupStep: (r) => `wrong setup step (currently ${get<string>(r, 'actual') ?? '?'})`,
  FactionAlreadyClaimed: (r) => `${get<string>(r, 'faction') ?? '?'} has already been claimed`,
  PlanetNotInHand: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')} isn't one of your in-hand planets`,
  AttachmentRequired: () => `an attachment is required (or forbidden) for this placement, and wasn't provided correctly`,
  PlanetNotYetPlaced: (r, ctx) => `the attachment names ${pname(ctx, get<string>(r, 'planet') ?? '?')}, which isn't placed yet`,
  ConnectorSideOccupied: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')}'s ${get<string>(r, 'side') ?? '?'} side already carries a route`,
  TargetPositionOccupied: () => `that grid position is already occupied by another planet`,
  ConnectorSideNotPrinted: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')} has no printed connector on its ${get<string>(r, 'side') ?? '?'} side`,
  NoBaseDecisionPending: () => `you have no pending base decision`,
  AreaIndexOutOfRange: (r, ctx) => `area ${get<number>(r, 'areaIndex') ?? '?'} is outside ${pname(ctx, get<string>(r, 'planet') ?? '?')}'s area count`,
  ZAxisEndpointsShareSamePlanet: (r, ctx) => `both z-axis endpoints are on ${pname(ctx, get<string>(r, 'planet') ?? '?')}`,
  StartingUnitCountMismatch: (r) => `expected ${get<number>(r, 'expected') ?? '?'} starting-unit area indexes, got ${get<number>(r, 'actual') ?? '?'}`,
  AreaUnitLimitExceeded: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} would exceed its unit limit (${get<number>(r, 'limit') ?? '?'})`,

  // Mobilize
  NoMobilizeInProgress: () => `no mobilize order is open for that order`,
  UnitNotOnActivePlanet: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} isn't on the active planet (${pname(ctx, get<string>(r, 'activePlanet') ?? '?')})`
  },
  UnitAlreadyOnActivePlanet: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} is already on the active planet (${pname(ctx, get<string>(r, 'activePlanet') ?? '?')})`
  },
  NoFriendlyTransportOnRoute: (r) => `no friendly transport on route r${get<number>(r, 'route') ?? '?'}`,
  SecondEnemyAreaThisOrder: (r, ctx) =>
    `a mobilize order may start at most one battle — ${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} would be a second`,
  UnitAlreadyMovedThisOrder: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} has already moved once this mobilize order (move, transport, and Recall all count)`
  },
  RaceLacksAbility: (r) => `${get<string>(r, 'race') ?? 'that race'} doesn't have this ability (Liftoff is Terran-only)`,
  BaseNotOnActivePlanet: (r, ctx) => {
    const base = get<BaseId>(r, 'base')
    return `${base ? labelBase(base) : 'that base'} isn't on the active planet (${pname(ctx, get<string>(r, 'activePlanet') ?? '?')})`
  },
  AreaNotFriendly: (r, ctx) => `${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} isn't genuinely friendly (Liftoff destination)`,

  // Combat
  NoBattleInProgress: () => `no battle is open for that order`,
  WrongBattleStep: (r) => `that command is only legal during a different battle step (currently ${get<string>(r, 'actual') ?? '?'})`,
  UnitNotInContestedArea: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} isn't yours or isn't in the contested area (${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'})`
  },
  UnitAlreadyFrontLine: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} is already a front-line unit`
  },
  SkirmishIndexOutOfRange: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'} is outside the skirmish list`,
  ArrangementIncomplete: () => `the attacker's pairing isn't yet maximal`,
  NotABattleParticipant: (r) => `${get<string>(r, 'player') ?? '?'} is neither the attacker nor the defender`,
  UnitAlreadyAssignedAsSupport: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} is already supporting a skirmish`
  },
  SupportNotAssigned: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} isn't assigned as support`
  },
  SupportAssignmentIncomplete: () => `some unit is still unassigned`,
  CardNotStandardCard: (r, ctx) => `${ctx.catalog?.cardName(get<number>(r, 'card') ?? -1) ?? `#${get<number>(r, 'card') ?? '?'}`} is not a Standard combat card`,
  CardNotReinforcementCard: (r, ctx) => `${ctx.catalog?.cardName(get<number>(r, 'card') ?? -1) ?? `#${get<number>(r, 'card') ?? '?'}`} is not a Reinforcement card`,
  SkirmishAlreadyHasStandardCard: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'} already has a standard card on your side`,
  SkirmishStandardCardMissing: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'} needs a standard card before a reinforcement`,
  SkirmishStandardCardFromDeck: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'}'s standard card was played from the deck — can't add a hand reinforcement`,
  SkirmishAlreadyHasReinforcementCard: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'} already has a reinforcement card`,
  CombatCardSlotEmpty: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'}'s ${get<string>(r, 'slot') ?? '?'} slot is empty`,
  // rulesEngine 22e273e (RCH_BG_080 gap-fix)
  NoStandardCombatCardRemaining: () => `there's no standard combat card left anywhere in your draw pile or discard pile`,
  CannotUnplaceCardPlayedFromDeck: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'}'s deck-played standard is committed and can't be pulled back`,
  CardPlacementIncomplete: () => `not every one of your skirmishes has a standard card yet`,
  SkirmishResolutionPending: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'} is still mid-resolution`,
  SkirmishAlreadyResolved: (r) => `skirmish ${get<number>(r, 'skirmishIndex') ?? '?'} is already resolved`,
  NoSkirmishTargetChoicePending: () => `no target choice is pending (or it's for a different skirmish)`,
  NotAwaitingTargetChoice: (r) => `${get<string>(r, 'player') ?? '?'}'s side isn't owed a target choice`,
  UnitNotAValidTarget: (r, ctx) => {
    const target = get<UnitId>(r, 'target')
    return `${target ? labelUnit(target, ctx.catalog) : 'that unit'} is outside the valid target set`
  },
  NoRetreatPending: () => `nobody owes a retreat`,
  RetreatUnitCountMismatch: (r) => `expected ${get<number>(r, 'expected') ?? '?'} retreating units, got ${get<number>(r, 'actual') ?? '?'}`,
  RetreatDestinationSameArea: () => `the retreat destination is the units' current area`,

  // Combat abilities & keywords (M9)
  UnitHasAssist: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} has Assist and isn't eligible as a front-line unit yet`
  },
  NoCancelReplacementPending: () => `no Cancel replacement is pending (or it's for a different skirmish)`,
  NotAwaitingCancelReplacement: (r) => `${get<string>(r, 'player') ?? '?'}'s side doesn't owe a Cancel replacement`,
  NoEndOfDestroyUnitsChoicePending: () => `no end-of-Destroy-Units casualty choice is pending (or it's for a different skirmish)`,
  UnitNotAnEligibleCasualty: (r, ctx) => {
    const target = get<UnitId>(r, 'target')
    return `${target ? labelUnit(target, ctx.catalog) : 'that unit'} is outside the eligible casualty set`
  },
  NoCloakWithdrawalPending: () => `no cloak withdrawal decision is pending for you (or a different skirmish)`,
  PlayAreaTechnologyNotOwned: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.cardName(card) ?? `#${card}`) : 'that card'} isn't one of your play-area technologies`
  },
  NotAStartOfBattleAbility: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.cardName(card) ?? `#${card}`) : 'that card'} isn't a start-of-battle ability (or not this command's variant)`
  },
  ConsumeRequiresUnitPresent: () => `Consume needs a Defiler present in the contested area`,
  NoWorkersAvailable: () => `you have no available worker to destroy`,
  RecallAlreadyUsed: () => `Recall has already been used this mobilize order`,
  RecallNotOwned: () => `you don't own Recall as a play-area technology`,
  NoFriendlyArbiterInArea: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} has none of your own Arbiters`,
  NoSplashCasualtyPending: () => `no splash-damage casualty is currently pending`,

  // Research (M10.2/M10.4)
  NoResearchInProgress: (r) => {
    const order = get<OrderId>(r, 'order')
    return `no research order is open for ${order ? labelOrder(order) : 'that order'}`
  },
  WrongResearchStep: (r) => {
    const actual = get<string>(r, 'actual') ?? '?'
    // PassResearchStep is refused at SPECIAL_CAPABILITY — it's that order's own mandatory
    // either/or choice (SPO-BG-090), not declinable, unlike COMBAT_CARDS/TECHNOLOGY.
    const mandatoryNote = actual === 'SPECIAL_CAPABILITY' ? ' — that choice is mandatory, not declinable' : ''
    return `that command doesn't belong to the current research step (currently ${actual})${mandatoryNote}`
  },
  TechnologyNotInDeck: (r) => `${get<string>(r, 'techName') ?? 'that technology'} isn't in your technology deck`,
  NoFriendlyBase: (r, ctx) =>
    `a research order needs one of your bases on ${pname(ctx, get<string>(r, 'planet') ?? '?')} — presence alone isn't enough`,
  NoTechnologyPurchasedThisOrder: () =>
    `taking a technology card to hand needs a combat-deck technology purchased on this order`,
  // rulesEngine 1b171ae (closes rulesEngine issue #16)
  InvalidTechCardChoice: () =>
    `that card choice doesn't fit: name one of this order's purchased tech cards for "take to hand", or none at all for "draw an event card"`,
  NotASpecialOrder: () => `the one-resource discount is only available on a special (gold) order`,
  SpecialDiscountAlreadyUsed: () => `this special order has already claimed its one-resource discount`,
  InsufficientResearchModules: (r) =>
    `you have ${get<number>(r, 'owned') ?? '?'} R&D module(s) — you may have at most that many special orders placed this round`,
  ModuleSpaceExhausted: (r) => `your faction sheet has ${get<number>(r, 'limit') ?? '?'} module spaces and they're all full`,
  ModuleComponentLimitExceeded: (r) => {
    const module = get<{ race: string; type: string }>(r, 'module')
    return `you already have all ${get<number>(r, 'limit') ?? '?'} of your printed ${module ? `${module.race} ${module.type}` : 'that'} module components built`
  },
  UnitComponentLimitExceeded: (r, ctx) => {
    const unit = get<string>(r, 'unit')
    return `you already have all ${get<number>(r, 'limit') ?? '?'} of your printed ${unit ? (ctx.catalog?.unitName(unit) ?? unit) : 'that unit'} components in play`
  },
  WrongRaceUpgrade: (r) =>
    `${get<string>(r, 'attempted') ?? 'that'} belongs to another race; you play ${get<string>(r, 'playerRace') ?? '?'}`,
  BlockedByLimitedOrbitalDefense: (r, ctx) =>
    `a Limited Orbital Defense module blocks transporting into ${pname(ctx, get<string>(r, 'planet') ?? '?')} area ${get<number>(r, 'areaIndex') ?? '?'}`,

  // Event-card effects (M11.1–M11.6)
  EventCardNotInPlayArea: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} isn't in your play area`
  },
  NotAStartOfBattleEventCardAbility: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} has no start-of-battle ability`
  },
  NoAdaptiveStrategyChoicePending: () => `no adaptive-strategy draw is waiting on a choice`,
  NoStrategyChoiceOwed: () => `you don't owe a strategy choice right now`,
  WrongStrategyChoiceCommand: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} isn't the strategy card that command resolves`
  },
  IllegalCombatCardRecoverySelection: () =>
    `those cards can't be recovered — check the count and that each is in your discard or draw pile`,
  NoPlanningPhaseChoiceOwed: () => `you don't owe a Preemptive/Unexpected Action choice`,
  PreemptiveActionChoicePending: () => `order placement is paused until every Preemptive Action choice is made`,
  PlanningScheduleExhausted: () => `you have placed every order this phase — only an Unexpected Action can add one`,
  WrongEventCardEffectCommand: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'}'s effect isn't resolved by that command`
  },
  IllegalEventCardSelection: () => `that set of event cards can't be executed together`,
  IllegalEventCardResolution: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `the extra choice supplied for ${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} isn't legal`
  },

  // ── Brood War (engine BW1-BW10) ─────────────────────────────────────────────
  // BW1: ruleset availability. The one rejection that is purely about which game you are in — it
  // means the component exists in the catalog but not in THIS game, so re-reading the catalog
  // without filtering on `availability` will keep producing it.
  ComponentNotAvailableUnderRuleset: () =>
    `that component doesn't exist under this game's ruleset (base vs Brood War)`,

  // BW2: resource tokens
  InsufficientResourceTokens: (r) =>
    `you don't hold that many ${(get<string>(r, 'type') ?? 'resource').toLowerCase()} tokens`,
  InvalidResourceTokenChoice: () => `that resource-token choice isn't one the card offers`,
  NoResourceTokenChoicePending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no resource-token choice right now`,

  // BW3: Leadership cards
  NoLeadershipChoicePending: () => `no Leadership-card choice is open`,
  NotAwaitingLeadershipChoice: (r) => `${get<string>(r, 'player') ?? 'you'} have already committed a Leadership card`,
  WrongLeadershipCardFactionOrStage: (r, ctx) =>
    `${lcard(ctx, get(r, 'card'))} isn't one of your faction's cards for the stage being chosen`,
  IllegalLeadershipCardResolution: (r, ctx) => `the extra choice supplied for ${lcard(ctx, get(r, 'card'))} isn't legal`,
  LeadershipCardEffectNotYetAvailable: (r, ctx) => `${lcard(ctx, get(r, 'card'))} isn't in play yet`,
  IllegalLeadershipCardBuildDestination: (r, ctx) => `${lcard(ctx, get(r, 'card'))} can't hold that unit`,
  UnitHeldOnLeadershipCard: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} is held off-board on a Leadership card — it isn't on the board to act`
  },
  UnitNotHeldOnLeadershipCard: () => `those units aren't held on that Leadership card`,
  ForwardPlanningBaseIsMandatory: () => `Forward Planning's extra base placement isn't optional`,
  NoUndepleteChoicePending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no un-deplete choice right now`,
  // The decline is the EMPTY set, not a sibling command — so this fires on a non-empty but
  // illegal selection, never on "I don't want to".
  IllegalUndepleteChoice: () => `that set of resource cards can't be un-depleted (wrong cards, or too many)`,

  // D12: the order-reveal reaction window
  NoOrderRevealReactionPending: (r) => `${get<string>(r, 'player') ?? 'you'} have no reaction pending on the revealed order`,
  OrderRevealReactionPending: () =>
    `a reaction to the revealed order is still owed — that must be resolved before anything else`,
  NotAMaelstromCard: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? labelCard(card, ctx.catalog) : 'that card'} isn't a Maelstrom card`
  },
  BlockedByMaelstrom: (r, ctx) =>
    `Maelstrom blocks moving into ${pname(ctx, get<string>(r, 'planet') ?? '?')} area ${get<number>(r, 'areaIndex') ?? '?'}`,

  // BW4: board installations
  NoInstallationDecisionPending: () => `no installation placement is owed`,
  InstallationComponentLimitExceeded: (r) =>
    `no installation components left (limit ${get<number>(r, 'limit') ?? '?'})`,
  AreaAlreadyHasBaseOrInstallation: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')} area ${get<number>(r, 'areaIndex') ?? '?'} already holds a base or installation`,
  AreaRestrictsBaseOrInstallation: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')} area ${get<number>(r, 'areaIndex') ?? '?'} doesn't admit a base or installation`,
  AreaRestrictsUnitType: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')} area ${get<number>(r, 'areaIndex') ?? '?'} doesn't admit that unit type (ground/flying restricted)`,
  AreaLacksBaseOrOvermindInstallation: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')} area ${get<number>(r, 'areaIndex') ?? '?'} has neither one of your bases nor an Overmind installation`,
  NoWarpGateRelocationChoicePending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no Warp Gate relocation`,
  UnitsNotInWarpGateArea: () => `those units aren't all in the Warp Gate's own area`,

  // BW5: the Special Order Pool & the Star order
  SpecialOrderPoolExhausted: (r) =>
    `your Special Order Pool is full (${get<number>(r, 'poolSize') ?? '?'}/${get<number>(r, 'poolCapacity') ?? '?'}) — no special order can execute`,
  NoStarOrderTokenGranted: () => `you have no Star order token (it comes from a Leadership card)`,
  StarOrderTypeChoiceRequired: () => `a Star order must name which ordinary type it resolves as`,

  // BW6: the Defend order & guard tokens
  NoDefendOrderTokenAvailable: () => `your Faction Sheet has no Defend order token`,
  DefendOrderAlreadyUsedThisPhase: () => `you have already used your Defend order this Planning phase`,
  NoDefendOrderInProgress: () => `no Defend order is currently being resolved`,
  GuardTokenComponentLimitExceeded: (r) =>
    `the shared guard-token supply is exhausted (limit ${get<number>(r, 'limit') ?? '?'})`,
  GuardTokenNotInContestedArea: () => `that guard token isn't in the area of this battle`,
  HealthBonusAlreadyGranted: () => `that side has already spent a guard token for the health bonus`,

  // BW7: the new modules
  ModuleNotOwned: (r) => `you don't own a ${get<string>(r, 'type') ?? '?'} module`,
  DefensiveModuleAlreadyUsed: () => `the Defensive module has already been used this battle`,
  DefensiveModuleDefenderOnly: () => `the Defensive module can only be used by the defender`,
  DefensiveModuleTargetIneligible: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} can't be swapped by the Defensive module`
  },
  DefensiveModuleUnitsMustDifferSkirmishes: () =>
    `the Defensive module swaps units between DIFFERENT skirmishes`,
  UnitNotFrontLineOrSupport: (r, ctx) => {
    const unit = get<UnitId>(r, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'that unit'} is neither a front-line nor a supporting unit here`
  },

  // BW8/BW9: the new combat keywords
  NoCollateralDamageChoicePending: () => `no Collateral Damage choice is open`,
  CollateralDamageChoiceNotEligible: (r) =>
    `there is nothing of that kind to destroy (${(get<{ '@kind'?: string }>(r, 'choice')?.['@kind']) ?? '?'})`,
  NoForcedDestroyChoicePending: () => `no forced-destroy choice is open`,
  NoStartOfBattleForcedDestroyChoicePending: () => `no start-of-battle forced-destroy choice is open`,
  StartOfBattleForcedDestroyChoicePending: () =>
    `a start-of-battle forced destroy is still owed — that must be resolved first`,
  ForcedDestroyAbilityRequiredUnitAbsent: () => `the unit that ability needs isn't present`,
  ForcedDestroyAbilityWrongBattleSide: () => `that forced-destroy ability belongs to the other side`,
  NoRechargeChoicePending: () => `no Recharge offer is open`,
  RestorationRequiresUnitPresent: () => `Restoration needs a matching unit present`,
  NoInstallationSwapOfferPending: () => `no Infest Command Center offer is open`,
  BaseNotAnEligibleInstallationSwapTarget: (r) => {
    const target = get<BaseId>(r, 'target')
    return `${target ? labelBase(target) : 'that base'} can't be taken by Infest Command Center`
  },

  // BW10: heroes & Stage II Leadership cards
  NoHeroPlacementPending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no hero placement`,
  NoHeroRespawnPending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no hero respawn`,
  NoHeroRetaliationPending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no hero retaliation`,
  HeroRetaliationTargetNotEligible: () => `that isn't a legal hero-retaliation target`,
  NoFreeHeroResearchPending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no free hero research`,
  NoCombatDeckSearchPending: (r) => `${get<string>(r, 'player') ?? 'you'} owe no Combat-deck search`,
  CardNotInCombatDeckDrawPile: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? labelCard(card, ctx.catalog) : 'that card'} isn't in your Combat-deck draw pile`
  },
  NotAHeroStartOfBattleAbility: (r, ctx) => {
    const hero = get<UnitId>(r, 'hero')
    return `${hero ? labelUnit(hero, ctx.catalog) : 'that unit'} has no start-of-battle ability`
  },
}


/** Confirms `REJECTION_MESSAGES`'s keys exactly match `REJECTION_KINDS` — exhaustiveness test. */
export function rejectionMessageKeyDiff(): { missing: string[]; extra: string[] } {
  const known = new Set<string>(REJECTION_KINDS)
  const declared = new Set(Object.keys(REJECTION_MESSAGES))
  return {
    missing: REJECTION_KINDS.filter((k) => !declared.has(k)),
    extra: [...declared].filter((k) => !known.has(k)),
  }
}

export function formatRejection(r: Rejection, ctx: FmtCtx): string[] {
  const headline = `✗ Rejected: ${r['@kind']}`
  const messageFn = REJECTION_MESSAGES[r['@kind']]
  let explanation: string
  if (messageFn) {
    try {
      explanation = messageFn(r, ctx)
    } catch {
      explanation = genericExplanation(r)
    }
  } else {
    explanation = genericExplanation(r)
  }
  return [headline, explanation, `rule: ${r.rule ?? '?'}`]
}

function genericExplanation(r: Rejection): string {
  const { '@kind': _kind, rule: _rule, ...fields } = r
  return Object.keys(fields).length > 0 ? JSON.stringify(fields) : '(no further detail)'
}
