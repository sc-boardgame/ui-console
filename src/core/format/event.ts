// The event formatter — one past-tense one-liner per RedactedEvent kind
// (rulesEngine/docs/api-reference.md §5/§6). Never throws: unknown kinds and missing/
// malformed fields degrade to raw fallbacks instead of crashing the console.

import { EVENT_KINDS } from '../model/events.js'
import type { RedactedEvent } from '../model/events.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelBase, labelCard, labelEndpoint, labelEventCard, labelResourceCard, labelUnit } from './idLabels.js'
import type { BaseId, OrderId, ResourceCardId, RouteEndpoint, TransportId, UnitId } from '../model/ids.js'

export interface FmtCtx {
  viewer: string | null
  catalog?: CatalogIndex
}

// ── small local helpers ──────────────────────────────────────────────────────

/** 'you' when the viewer is the named player, else the raw player id. */
function who(ctx: FmtCtx, player: string): string {
  return ctx.viewer !== null && ctx.viewer === player ? 'you' : player
}

/** 'your' / 'their' — gendered pronouns are deliberately never used. */
function poss(ctx: FmtCtx, player: string): string {
  return ctx.viewer !== null && ctx.viewer === player ? 'your' : 'their'
}

function pname(ctx: FmtCtx, id: string): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
}

/** Dynamic, defensive field read — RedactedEvent fields are `unknown` by design. */
function get<T>(ev: RedactedEvent, key: string): T | undefined {
  return ev[key] as T | undefined
}

function arr<T>(ev: RedactedEvent, key: string): T[] {
  const v = ev[key]
  return Array.isArray(v) ? (v as T[]) : []
}

function cardNames(ctx: FmtCtx, ids: number[]): string {
  return ids.map((id) => labelCard(id, ctx.catalog)).join(', ')
}

interface PaymentEntry {
  key: ResourceCardId
  value: unknown
}

function paymentSuffix(ctx: FmtCtx, ev: RedactedEvent, field = 'payments'): string {
  const entries = arr<PaymentEntry>(ev, field)
  if (entries.length === 0) return ''
  const parts = entries.map((e) => {
    const label = labelResourceCard(e.key, ctx.catalog)
    return typeof e.value === 'number' ? `${label} ×${e.value}` : label
  })
  return ` — paid: ${parts.join(', ')}`
}

interface SideResultLike {
  standard: number
  reinforcement: number | null
  reinforcementEligible: boolean
  majorUsed: boolean
  finalAttack: number
  finalHealth: number
}

function sideResultLine(ctx: FmtCtx, side: SideResultLike | undefined): string {
  if (!side) return 'unknown'
  const cards = [labelCard(side.standard, ctx.catalog)]
  if (side.reinforcement != null) cards.push(labelCard(side.reinforcement, ctx.catalog))
  const strength = side.majorUsed ? 'major' : 'minor'
  return `${side.finalAttack}/${side.finalHealth} (${cards.join(' + ')}, ${strength})`
}

// ── formatters ───────────────────────────────────────────────────────────────

export const EVENT_FORMATTERS: Record<string, (ev: RedactedEvent, ctx: FmtCtx) => string> = {
  // Planning & round flow
  OrderPlaced: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, owner)} placed a face-down order on ${pname(ctx, planet)}`
  },
  ExecutionPhaseBegan: (ev) => `Execution phase began — first to act: ${get<string>(ev, 'firstPlayer') ?? '?'}`,
  PlanningPhaseBegan: (ev) => {
    const first = get<string>(ev, 'firstPlayer') ?? '?'
    const pending = arr<string>(ev, 'pending')
    return `Planning phase began — ${first} goes first (${pending.length} order placement(s) scheduled)`
  },
  RegroupingPhaseBegan: () => `Regrouping phase began`,

  // Execution — reveal / resolve / turn
  OrderRevealed: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const planet = get<string>(ev, 'planet') ?? '?'
    if (!order) return `an order was revealed on ${pname(ctx, planet)}`
    const special = order.special ? ' (special)' : ''
    return `${who(ctx, order.owner)} revealed ${order.type}${special} on ${pname(ctx, planet)}`
  },
  OrderReturned: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const planet = get<string>(ev, 'planet') ?? '?'
    if (!order) return `an order returned on ${pname(ctx, planet)}`
    return `${who(ctx, order.owner)}'s ${order.type} order returned on ${pname(ctx, planet)}`
  },
  ExecutionTurnAdvanced: (ev) => `execution turn advances to ${get<string>(ev, 'next') ?? '?'}`,
  EventCardDrawn: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} drew an event card`,

  // Build construction
  BuildingStarted: (ev, ctx) => {
    const planet = get<string>(ev, 'planet') ?? '?'
    const step = get<string>(ev, 'step') ?? '?'
    return `a build order began on ${pname(ctx, planet)} (step ${step})`
  },
  BuildStepAdvanced: (ev) => `build step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  WorkersBuilt: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const count = get<number>(ev, 'count') ?? 0
    const owner = order?.owner ?? '?'
    return `${who(ctx, owner)} built ${count} worker(s)${paymentSuffix(ctx, ev)}`
  },
  TransportBuilt: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const route = get<number>(ev, 'route')
    return `${who(ctx, order?.owner ?? '?')} built a transport on route r${route ?? '?'}${paymentSuffix(ctx, ev)}`
  },
  UnitBuilt: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const unit = get<UnitId>(ev, 'unit')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const tally = get<number>(ev, 'unitsBuiltThisOrder') ?? 1
    const unitLabel = unit ? labelUnit(unit, ctx.catalog) : 'a unit'
    return (
      `${who(ctx, order?.owner ?? '?')} built ${unitLabel} on ${pname(ctx, planet)}/area ${areaIndex} ` +
      `(${tally} this order)${paymentSuffix(ctx, ev)}`
    )
  },
  BaseBuilt: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const base = get<BaseId>(ev, 'base')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const baseLabel = base ? labelBase(base) : 'a base'
    return `${who(ctx, order?.owner ?? '?')} built ${baseLabel} on ${pname(ctx, planet)}/area ${areaIndex}${paymentSuffix(ctx, ev)}`
  },
  BuildingPurchased: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const building = get<string>(ev, 'building')
    const track = get<string>(ev, 'track') ?? '?'
    const level = get<number>(ev, 'level') ?? '?'
    const name = building ? (ctx.catalog?.building(building)?.printedName ?? building) : 'a building'
    return `${who(ctx, order?.owner ?? '?')} purchased ${name} (level ${level}, ${track} track)${paymentSuffix(ctx, ev)}`
  },
  ModulePurchased: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const module = get<{ race: string; type: string }>(ev, 'module')
    const label = module ? `${module.type} module` : 'a module'
    return `${who(ctx, order?.owner ?? '?')} purchased ${label}${paymentSuffix(ctx, ev)}`
  },

  // Mobilize & voluntary destruction
  MobilizationStarted: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, order?.owner ?? '?')}'s mobilize order on ${pname(ctx, planet)} began`
  },
  UnitMoved: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} moved to ${pname(ctx, planet)}/area ${areaIndex}`
  },
  BaseMoved: (ev, ctx) => {
    const base = get<BaseId>(ev, 'base')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    if (!base) return `a base moved to ${pname(ctx, planet)}/area ${areaIndex}`
    return `${who(ctx, base.owner)}'s base moved to ${pname(ctx, planet)}/area ${areaIndex}`
  },
  UnitDestroyed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const unit = get<UnitId>(ev, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} (${who(ctx, player)}) was destroyed`
  },
  BaseDestroyed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const base = get<BaseId>(ev, 'base')
    return `${base ? labelBase(base) : 'a base'} (${who(ctx, player)}) was destroyed`
  },
  TransportDestroyed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const transport = get<TransportId>(ev, 'transport')
    return `${transport ? `transport #${transport.index}` : 'a transport'} (${who(ctx, player)}) was destroyed`
  },

  // Regrouping steps
  RegroupingStepAdvanced: (ev) => `regrouping step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  ResourceCardLost: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<{ planet: string; areaIndex: number }>(ev, 'card')
    return `${who(ctx, player)} lost ${card ? `${pname(ctx, card.planet)}/a${card.areaIndex}` : 'a resource card'}`
  },
  ResourceCardGained: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<{ planet: string; areaIndex: number }>(ev, 'card')
    return `${who(ctx, player)} gained ${card ? `${pname(ctx, card.planet)}/a${card.areaIndex}` : 'a resource card'}`
  },
  WorkersRetrieved: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} retrieved workers`,
  ConquestPointsGained: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const amount = get<number>(ev, 'amount') ?? 0
    return `${who(ctx, player)} gained ${amount} conquest point(s)`
  },
  EventCardsRevealedToOwner: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const cards = arr<number>(ev, 'cards')
    if (cards.length > 0) return `you privately read your drawn event card(s): ${cards.map((c) => labelEventCard(c, ctx.catalog)).join(', ')}`
    return `${player} read their drawn event cards`
  },
  EventCardExecuted: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const location = get<{ '@kind': string }>(ev, 'resultLocation')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an event card'
    return `${who(ctx, player)} executed ${cardLabel}${location ? ` → ${location['@kind']}` : ''}`
  },
  EventCardsDiscardedUnexecuted: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const cards = arr<number>(ev, 'cards')
    const list = cards.length > 0 ? `: ${cards.map((c) => labelEventCard(c, ctx.catalog)).join(', ')}` : ''
    return `${who(ctx, player)} discarded ${cards.length} unexecuted event card(s)${list}`
  },
  HandLimitExceeded: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} is over the combat-card hand limit`,
  CombatCardsDiscarded: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const cards = arr<number>(ev, 'cards')
    const list = cards.length > 0 ? `: ${cardNames(ctx, cards)}` : ''
    return `${who(ctx, player)} discarded ${cards.length} combat card(s)${list}`
  },
  HandLimitSatisfied: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} is now within the hand limit`,
  FirstPlayerPassed: (ev) => `first player token passes to ${get<string>(ev, 'next') ?? '?'}`,

  // Win conditions & elimination
  GameEnded: (ev) => {
    const kind = get<string>(ev, 'kind') ?? '?'
    const winners = arr<string>(ev, 'winners')
    return `GAME OVER — ${kind} victory: ${winners.join(', ')}`
  },
  PlayerEliminated: (ev) => `${get<string>(ev, 'player') ?? '?'} has been eliminated`,

  // Setup & galaxy
  SetupStepAdvanced: (ev) => `setup step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  FirstPlayerDetermined: (ev) => `${get<string>(ev, 'player') ?? '?'} was randomly determined to go first`,
  FactionChosen: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} chose faction ${get<string>(ev, 'faction') ?? '?'}`,
  EventDeckAssembled: (ev) => `event deck assembled (${get<number>(ev, 'deckSize') ?? '?'} cards)`,
  PlanetsDrawn: (ev, ctx) => {
    const hands = arr<{ key: string; value: string[] }>(ev, 'hands')
    if (hands.length === 0) return 'planets drawn'
    const parts = hands.map((h) => `${h.key}: ${h.value.map((p) => pname(ctx, p)).join(', ')}`)
    return `planets drawn — ${parts.join('; ')}`
  },
  PlanetPlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, player)} placed ${pname(ctx, planet)}`
  },
  NavigationRouteCreated: (ev, ctx) => {
    const route = get<number>(ev, 'route')
    const a = get<RouteEndpoint>(ev, 'a')
    const b = get<RouteEndpoint>(ev, 'b')
    if (!a || !b) return `a navigation route (r${route ?? '?'}) appeared`
    return `a navigation route (r${route ?? '?'}) appeared: ${labelEndpoint(a, ctx.catalog)} ↔ ${labelEndpoint(b, ctx.catalog)}`
  },
  BaseDecisionPending: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, player)} owe${ctx.viewer === player ? '' : 's'} a base decision on ${pname(ctx, planet)}`
  },
  BasePlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const claimed = arr<unknown>(ev, 'claimedResourceCards')
    return `${who(ctx, player)} founded a base on ${pname(ctx, planet)}/area ${areaIndex}, claiming ${claimed.length} resource card(s)`
  },
  BasePlacementDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, player)} declined a base on ${pname(ctx, planet)}`
  },
  ZAxisRoutePlacementBegan: (ev) => {
    const pending = arr<string>(ev, 'pending')
    return `z-axis route placement begins (${pending.length} player(s) to place)`
  },
  ZAxisRouteCreated: (ev, ctx) => {
    const route = get<number>(ev, 'route')
    const player = get<string>(ev, 'player') ?? '?'
    const majorEnd = get<RouteEndpoint>(ev, 'majorEnd')
    const minorEnd = get<RouteEndpoint>(ev, 'minorEnd')
    const ends = majorEnd && minorEnd ? `: ${labelEndpoint(majorEnd, ctx.catalog)} ↔ ${labelEndpoint(minorEnd, ctx.catalog)}` : ''
    return `${who(ctx, player)} created z-axis route r${route ?? '?'}${ends}`
  },
  ZAxisRouteUnplaceable: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} had no legal z-axis slot (forced bounce)`,
  StartingForcesPlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    const workersGranted = get<number>(ev, 'workersGranted') ?? 0
    return `${who(ctx, player)} placed starting forces on ${pname(ctx, planet)} (+${workersGranted} worker(s))`
  },
  FactionDecksSplit: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const technologyDeck = arr<number>(ev, 'technologyDeck')
    const combatCardDrawPile = arr<number>(ev, 'combatCardDrawPile')
    if (technologyDeck.length > 0 || combatCardDrawPile.length > 0) {
      return `${who(ctx, player)} split ${poss(ctx, player)} faction decks: ${technologyDeck.length} technology, ${combatCardDrawPile.length} combat`
    }
    return `${player} split their faction decks`
  },
  StartingHandDrawn: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const hand = arr<number>(ev, 'hand')
    if (hand.length > 0) return `you drew your starting hand: ${cardNames(ctx, hand)}`
    return `${player} drew their starting hand`
  },

  // Combat
  OrderTokenPlacedInBattle: (ev, ctx) => {
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const attacker = get<string>(ev, 'attacker') ?? '?'
    const defender = get<string>(ev, 'defender') ?? '?'
    return `battle begins on ${pname(ctx, planet)}/area ${areaIndex}: ${attacker} (attacker) vs ${defender} (defender)`
  },
  BattleStepAdvanced: (ev) => `battle step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  CombatCardsDrawn: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const hand = arr<number>(ev, 'hand')
    if (hand.length > 0) return `${who(ctx, player)} drew combat cards (hand now ${hand.length})`
    return `${player} drew combat cards`
  },
  SkirmishPaired: (ev, ctx) => {
    const attackerUnit = get<UnitId>(ev, 'attackerUnit')
    const defenderUnit = get<UnitId>(ev, 'defenderUnit')
    return `skirmish paired: ${attackerUnit ? labelUnit(attackerUnit, ctx.catalog) : '?'} vs ${defenderUnit ? labelUnit(defenderUnit, ctx.catalog) : '?'}`
  },
  SkirmishUnpaired: (ev) => `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} unpaired`,
  BattleSideAwaited: (ev) => `battle awaits ${get<string>(ev, 'side') ?? '?'}`,
  SupportAssigned: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'supportingUnit')
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} assigned as support to skirmish ${skirmishIndex}`
  },
  SupportUnassigned: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'supportingUnit')
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} unassigned from support (skirmish ${skirmishIndex})`
  },
  StandardCardPlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const card = get<number>(ev, 'card')
    if (card != null) return `${who(ctx, player)} placed ${labelCard(card, ctx.catalog)} on skirmish ${skirmishIndex}`
    return `${player} placed a face-down standard card on skirmish ${skirmishIndex}`
  },
  ReinforcementCardPlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const card = get<number>(ev, 'card')
    if (card != null) return `${who(ctx, player)} placed ${labelCard(card, ctx.catalog)} (reinforcement) on skirmish ${skirmishIndex}`
    return `${player} placed a face-down reinforcement card on skirmish ${skirmishIndex}`
  },
  CombatCardUnplaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const slot = get<string>(ev, 'slot') ?? '?'
    const card = get<number>(ev, 'card')
    if (card != null) return `${who(ctx, player)} pulled back ${labelCard(card, ctx.catalog)} (${slot}) from skirmish ${skirmishIndex}`
    return `${player} pulled back a face-down ${slot} card from skirmish ${skirmishIndex}`
  },
  CombatCardPlacedFromDeck: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const standardCard = get<number>(ev, 'standardCard')
    if (standardCard != null)
      return `${who(ctx, player)} played ${labelCard(standardCard, ctx.catalog)} from ${poss(ctx, player)} deck onto skirmish ${skirmishIndex}`
    return `${player} played a card from their deck onto skirmish ${skirmishIndex}`
  },
  SkirmishCardsRevealed: (ev, ctx) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const attacker = get<SideResultLike>(ev, 'attacker')
    const defender = get<SideResultLike>(ev, 'defender')
    return `skirmish ${skirmishIndex} revealed — attacker ${sideResultLine(ctx, attacker)} vs defender ${sideResultLine(ctx, defender)}`
  },
  SkirmishTargetChoiceAwaited: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const awaiting = arr<string>(ev, 'awaiting')
    return `skirmish ${skirmishIndex} awaits a target choice from ${awaiting.join(', ') || '?'}`
  },
  SkirmishResolved: (ev) => `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} resolved`,
  BattleOutcomeDetermined: (ev) => `battle outcome: ${get<string>(ev, 'outcome') ?? '?'}`,
  RetreatPending: (ev) => {
    const side = get<string>(ev, 'side') ?? '?'
    const requiredCount = get<number>(ev, 'requiredCount') ?? '?'
    return `${side} owes a retreat of ${requiredCount} unit(s)`
  },
  BattleConcluded: (ev, ctx) => {
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const attacker = get<string>(ev, 'attacker') ?? '?'
    const defender = get<string>(ev, 'defender') ?? '?'
    return `battle on ${pname(ctx, planet)}/area ${areaIndex} concluded (${attacker} vs ${defender})`
  },

  // Combat abilities & keywords (M9)
  BattleWideDetectorGranted: (ev, ctx) => {
    const side = get<string>(ev, 'side') ?? '?'
    return `battle-wide Detector granted to ${side}${paymentSuffix(ctx, ev, 'payment')}`
  },
  PlayAreaTechnologyReturnedToDeck: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const label = card != null ? labelCard(card, ctx.catalog) : 'a play-area technology'
    return `${who(ctx, player)} returned ${label} to ${poss(ctx, player)} technology deck`
  },
  WorkerDestroyed: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} lost a worker`,
  RecallUsed: () => `Recall was used`,
  CombatCardCanceled: (ev, ctx) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    const slot = get<string>(ev, 'slot') ?? '?'
    const card = get<number>(ev, 'card')
    const cardPart = card != null ? ` (${labelCard(card, ctx.catalog)})` : ''
    return `${side}'s ${slot} card on skirmish ${skirmishIndex} was canceled${cardPart}`
  },
  CancelReplacementAwaited: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const awaiting = arr<string>(ev, 'awaiting')
    return `skirmish ${skirmishIndex} awaits a Cancel replacement from ${awaiting.join(', ') || '?'}`
  },
  CancelReplacementFulfilled: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    return `${side} fulfilled the skirmish ${skirmishIndex} Cancel replacement`
  },
  EndOfDestroyUnitsCasualtyAwaited: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const abilityOwner = get<string>(ev, 'abilityOwner') ?? '?'
    return `skirmish ${skirmishIndex}: the side opposing ${abilityOwner} owes a forced casualty`
  },
  CloakWithdrawalAwaited: (ev, ctx) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    const unit = get<UnitId>(ev, 'unit')
    const unitLabel = unit ? labelUnit(unit, ctx.catalog) : 'a cloaked unit'
    return `skirmish ${skirmishIndex}: ${side} must decide whether to withdraw ${unitLabel}`
  },
  CloakWithdrawalResolved: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    return `skirmish ${skirmishIndex}'s cloak withdrawal decision resolved (${side})`
  },
  SplashTriggerCredited: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    return `skirmish ${skirmishIndex} credited a splash trigger (${side})`
  },
  ExtraCasualtiesScheduled: (ev) => {
    const side = get<string>(ev, 'side') ?? '?'
    const count = get<number>(ev, 'count') ?? '?'
    return `${side} scheduled ${count} extra casualty/casualties (Nuke)`
  },
  SplashCasualtyResolved: (ev, ctx) => {
    const resolved = get<{ '@kind': string; side?: string; card?: number }>(ev, 'resolved')
    const returned = get<boolean>(ev, 'returnedToTechnologyDeck') ?? false
    if (!resolved) return 'a splash casualty resolved'
    const side = resolved.side ?? '?'
    const detail = resolved['@kind'] === 'CardTriggered' && resolved.card != null ? ` (${labelCard(resolved.card, ctx.catalog)})` : ''
    const deckNote = returned ? ' — returned to technology deck' : ''
    return `a splash casualty triggered by ${side}${detail} resolved${deckNote}`
  },

  // Research & technology (M10.2/M10.4)
  ResearchStarted: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, owner)} started a research order on ${pname(ctx, planet)}`
  },
  ResearchStepAdvanced: (ev, ctx) => `${who(ctx, get<string>(ev, 'owner') ?? '?')}'s research advanced to ${get<string>(ev, 'step') ?? '?'}`,
  TechnologyPurchased: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const techName = get<string>(ev, 'techName') ?? '?'
    const cardsGained = arr<number>(ev, 'cardsGained')
    const destination = get<string>(ev, 'destination') ?? '?'
    return `${who(ctx, owner)} purchased ${cardsGained.length} ${techName} card(s) → ${destination}${paymentSuffix(ctx, ev, 'payments')}`
  },
  TechnologyCardMovedToHand: (ev, ctx) => `${who(ctx, get<string>(ev, 'owner') ?? '?')} moved a technology card to hand`,

  // Battle-modifier Event cards (M11.1)
  BattleWideBonusGranted: (ev, ctx) => `${get<string>(ev, 'side') ?? '?'} was granted a battle-wide bonus by ${labelEventCard(get<number>(ev, 'card') ?? -1, ctx.catalog)}`,
  CardPlayConstraintImposed: (ev, ctx) => `${get<string>(ev, 'constrainedSide') ?? '?'} is constrained in card play by ${labelEventCard(get<number>(ev, 'card') ?? -1, ctx.catalog)}`,

  // Strategy family + Adaptive Strategy (M11.2)
  AdaptiveStrategyCardsDrawn: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    return `${who(ctx, player)} drew Adaptive Strategy candidates for skirmish ${skirmishIndex}`
  },
  AdaptiveStrategyCardChosen: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    return `${who(ctx, player)} chose the Adaptive Strategy card for skirmish ${skirmishIndex}`
  },
  IndustrialStrategyUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    return `${who(ctx, player)} used Industrial Strategy${card != null ? ` (${labelEventCard(card, ctx.catalog)})` : ''}${paymentSuffix(ctx, ev, 'payment')}`
  },
  CombatCardsRecoveredByStrategy: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const cards = arr<number>(ev, 'cards')
    return `${who(ctx, player)} recovered ${cards.length} combat card(s) via a strategy card`
  },
  StrategyChoiceResolved: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')}'s strategy-card choice resolved`,
  StrategyCardSuperseded: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const superseded = get<number>(ev, 'superseded')
    return `${who(ctx, player)}'s ${superseded != null ? labelEventCard(superseded, ctx.catalog) : 'strategy card'} was superseded`
  },

  // Event-card effects (M11.3–M11.5)
  EventCardDiscardedFromPlayArea: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    return `${who(ctx, player)} discarded ${card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'} from their play area`
  },
  UnitsGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const units = arr<unknown>(ev, 'units')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    return `${who(ctx, player)} was granted ${units.length} unit(s) on ${pname(ctx, planet)}/area ${areaIndex} by an Event card`
  },
  TransportsGrantedByEventCard: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} was granted transports by an Event card`,
  AreasDepletedByEventCard: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} depleted area(s) via an Event card`,
  WorkersGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const workers = get<number>(ev, 'workers') ?? 0
    return `${who(ctx, player)} was granted ${workers} worker(s) by an Event card`
  },
  AreaUndepletedByEventCard: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} undepleted an area via an Event card`,
  TransportsRelocatedByEventCard: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} relocated transports via an Event card`,
  NavigationRouteEndpointsSwapped: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} swapped a z-axis route's endpoints via an Event card`,
  BuildingGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const track = get<string>(ev, 'track') ?? '?'
    const level = get<number>(ev, 'level') ?? '?'
    return `${who(ctx, player)} was granted a building (level ${level}, ${track} track) by an Event card${paymentSuffix(ctx, ev, 'payments')}`
  },
  ModuleGrantedByEventCard: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} was granted a module by an Event card${paymentSuffix(ctx, ev, 'payments')}`,
  TechnologyGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const techName = get<string>(ev, 'techName') ?? '?'
    return `${who(ctx, player)} was granted technology ${techName} by an Event card${paymentSuffix(ctx, ev, 'payments')}`
  },
  TechnologyCardMovedToHandByEventCard: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} moved a technology card to hand via an Event card`,
  EventCardDiscardedBySaboteur: (ev, ctx) => {
    const actor = get<string>(ev, 'actor') ?? '?'
    const targetOwner = get<string>(ev, 'targetOwner') ?? '?'
    const target = get<number>(ev, 'target')
    return `${who(ctx, actor)} discarded ${who(ctx, targetOwner)}'s ${target != null ? labelEventCard(target, ctx.catalog) : 'Event card'} (Saboteur)`
  },
  EventCardShuffledBackIntoDeck: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    return `${who(ctx, player)}'s ${card != null ? labelEventCard(card, ctx.catalog) : 'Event card'} was shuffled back into the event deck`
  },

  // Planning-phase & pre-execution Event cards (M11.6)
  PreemptiveActionUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, player)} used ${card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'} as a Preemptive Action on ${pname(ctx, planet)}`
  },
  PreemptiveActionDeclined: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} declined a Preemptive Action`,
  UnexpectedActionUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, player)} used ${card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'} as an Unexpected Action on ${pname(ctx, planet)}`
  },
  UnexpectedActionDeclined: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} declined an Unexpected Action`,
  PlanningPhaseCloseChoicesOpened: (ev) => {
    const pending = arr<string>(ev, 'pendingUnexpectedActionChoices')
    return `Planning phase close — ${pending.length} player(s) owe an Unexpected Action choice`
  },
  DoubleTimeUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    return `${who(ctx, player)} used Double Time${card != null ? ` (${labelEventCard(card, ctx.catalog)})` : ''}`
  },
}

/** Confirms every kind in `EVENT_KINDS` has a formatter — used by the exhaustiveness test. */
export function missingEventFormatters(): string[] {
  return EVENT_KINDS.filter((k) => !(k in EVENT_FORMATTERS))
}

export function formatEvent(ev: RedactedEvent, ctx: FmtCtx): string {
  const formatter = EVENT_FORMATTERS[ev['@kind']]
  if (!formatter) return `«${ev['@kind']}» ${JSON.stringify(ev)}`
  try {
    return formatter(ev, ctx)
  } catch {
    return `«${ev['@kind']}» ${JSON.stringify(ev)}`
  }
}
