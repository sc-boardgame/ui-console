// The rejection formatter — a bespoke one-sentence explanation per Rejection variant
// (rulesEngine/docs/api-reference.md §4). Never throws: unknown kinds/malformed fields
// degrade to a generic raw-field rendering instead of crashing the console.

import { REJECTION_KINDS } from '../model/rejections.js'
import type { Rejection } from '../model/rejections.js'
import type { FmtCtx } from './event.js'
import { labelBase, labelResourceCard, labelUnit } from './idLabels.js'
import type { BaseId, ResourceCardId, TransportId, UnitId } from '../model/ids.js'

export type { FmtCtx }

function get<T>(r: Rejection, key: string): T | undefined {
  return r[key] as T | undefined
}

function pname(ctx: FmtCtx, id: string): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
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
  OrderNotRevealable: () => `that order isn't the visible top-of-stack token, or isn't yours`,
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
  NoResearchInProgress: () => `no research order is open for that order`,
  WrongResearchStep: (r) => `that command belongs to a different research step (currently ${get<string>(r, 'actual') ?? '?'})`,
  TechnologyNotInDeck: (r) => `your technology deck holds no card named ${get<string>(r, 'techName') ?? '?'}`,
  NoFriendlyBase: (r, ctx) => `you have no friendly base on ${pname(ctx, get<string>(r, 'planet') ?? '?')}`,
  NoTechnologyPurchasedThisOrder: () => `no technology has been purchased yet this order`,
  NotASpecialOrder: () => `this command is only legal on a special order`,
  SpecialDiscountAlreadyUsed: () => `this order's special discount has already been claimed`,
  InsufficientResearchModules: (r) => `you don't own enough Research & Development modules (have ${get<number>(r, 'owned') ?? '?'})`,
  ModuleSpaceExhausted: (r) => `you're at your module-space limit (${get<number>(r, 'limit') ?? '?'})`,
  WrongRaceUpgrade: (r) => `${get<string>(r, 'attempted') ?? '?'} isn't a valid upgrade for your race (${get<string>(r, 'playerRace') ?? '?'})`,
  BlockedByLimitedOrbitalDefense: (r, ctx) =>
    `${pname(ctx, get<string>(r, 'planet') ?? '?')}/area ${get<number>(r, 'areaIndex') ?? '?'} is blocked by Limited Orbital Defense`,

  // Event-card effects (M11.1–M11.6)
  EventCardNotInPlayArea: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} isn't in your play area`
  },
  NotAStartOfBattleEventCardAbility: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} isn't a start-of-battle Event-card ability`
  },
  NoAdaptiveStrategyChoicePending: () => `no Adaptive Strategy choice is pending`,
  NoStrategyChoiceOwed: () => `you don't owe a strategy-card choice`,
  WrongStrategyChoiceCommand: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'} isn't resolved by this command`
  },
  IllegalCombatCardRecoverySelection: () => `that combat-card recovery selection isn't legal`,
  NoPlanningPhaseChoiceOwed: () => `you don't owe a planning-phase choice right now`,
  PreemptiveActionChoicePending: () => `a Preemptive Action choice is still pending`,
  WrongEventCardEffectCommand: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'}'s effect isn't resolved by this command`
  },
  IllegalEventCardSelection: () => `that event-card selection isn't legal`,
  IllegalEventCardResolution: (r, ctx) => {
    const card = get<number>(r, 'card')
    return `that resolution isn't legal for ${card != null ? (ctx.catalog?.eventCardName(card) ?? `event card #${card}`) : 'that card'}`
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
