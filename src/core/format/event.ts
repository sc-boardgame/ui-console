// The event formatter — one past-tense one-liner per RedactedEvent kind
// (rulesEngine/docs/api-reference.md §5/§6). Never throws: unknown kinds and missing/
// malformed fields degrade to raw fallbacks instead of crashing the console.

import { EVENT_KINDS } from '../model/events.js'
import type { RedactedEvent } from '../model/events.js'
import type { CatalogIndex } from '../catalogIndex.js'
import {
  describeBattleWideBonus,
  labelBase,
  labelCard,
  labelEndpoint,
  labelEventCard,
  labelGuardToken,
  labelInstallation,
  labelLeadershipCard,
  labelOrder,
  labelResourceCard,
  labelUnit,
} from './idLabels.js'
import type {
  BaseId,
  GuardTokenId,
  InstallationId,
  LeadershipCardId,
  OrderId,
  ResourceCardId,
  RouteEndpoint,
  TransportId,
  UnitId,
} from '../model/ids.js'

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

/** 'your' / "player2's" — like {@link poss}, but names the other player instead of 'their'
 *  when a formatter needs to distinguish *which* other player's thing it is (Saboteur has
 *  three distinct players in play: actor, target owner, viewer). */
function possName(ctx: FmtCtx, player: string): string {
  return ctx.viewer !== null && ctx.viewer === player ? 'your' : `${player}'s`
}

function pname(ctx: FmtCtx, id: string): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
}

/** Dynamic, defensive field read — RedactedEvent fields are `unknown` by design. */
function get<T>(ev: RedactedEvent, key: string): T | undefined {
  return ev[key] as T | undefined
}

/**
 * The player who acted, from EITHER event shape [sc-boardgame/ui-browser#22].
 *
 * The live feed carries `RedactedEvent`s, and every order-driven one of them flattens its acting
 * player onto a top-level `owner` field — `RedactedEvent.UnitBuilt(owner, …)`,
 * `BaseBuilt(owner, …)`, `BuildingPurchased(owner, …)`, and so on (rulesEngine
 * `view/RedactedEvent.java`). The engine's INTERNAL `Event`s instead carry the whole `OrderId` under
 * `order`, and that is the shape a raw journal (e.g. a bug report's own event log) shows.
 *
 * These formatters only ever read `order?.owner`, so against the real wire they always fell through
 * to `'?'` — the reported *"? built base #1 of player2"* / *"? purchased Spawning Pool"* lines. The
 * colocated tests did not catch it because they were themselves written against the internal
 * `Event` shape, not the redacted one the console is actually fed.
 *
 * Reads the flat field FIRST (the live wire) and falls back to the nested one (a raw journal), so
 * both shapes format correctly and neither is privileged by accident.
 */
function actorOf(ev: RedactedEvent): string {
  return get<string>(ev, 'owner') ?? get<OrderId>(ev, 'order')?.owner ?? '?'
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

/** `Abaddon/a2` — the `planet` + `areaIndex` pair most Brood War placement events carry. Uses the
 *  board's own `a<n>` area form, the same one `labelUnit`/`labelResourceCard` print. */
function areaOf(ev: RedactedEvent, ctx: FmtCtx): string {
  return `${pname(ctx, get<string>(ev, 'planet') ?? '?')}/a${get<number>(ev, 'areaIndex') ?? '?'}`
}

function unitList(ctx: FmtCtx, units: readonly UnitId[]): string {
  return units.length > 0 ? units.map((u) => labelUnit(u, ctx.catalog)).join(', ') : 'no units'
}

/** `MINERAL ×2, GAS ×1` — a wire-encoded `Map<ResourceType, Integer>`. */
function tokenList(ev: RedactedEvent, key: string): string {
  const entries = arr<{ key: string; value: number }>(ev, key)
  return entries.length > 0 ? entries.map((e) => `${e.key} ×${e.value}`).join(', ') : 'none'
}

function installationOf(ev: RedactedEvent, ctx: FmtCtx): string {
  const id = get<InstallationId>(ev, 'installation')
  return id ? labelInstallation(id, ctx.catalog) : 'an installation'
}

/** One side's flipped cards for `CombatCardsFlipped` — the reinforcement half is genuinely
 *  optional (`BTL-BG-070` mandates a standard card by Step 7, nothing mandates the other). */
function flippedSide(ctx: FmtCtx, ev: RedactedEvent, standardKey: string, reinforcementKey: string): string {
  const standard = get<number>(ev, standardKey)
  const reinforcement = get<number>(ev, reinforcementKey)
  const cards = [standard != null ? labelCard(standard, ctx.catalog) : '?']
  if (reinforcement != null) cards.push(labelCard(reinforcement, ctx.catalog))
  return cards.join(' + ')
}

/** `HeroPlaced`/`HeroRespawned` differ only in the verb and the roster they drain, so they share
 *  one line — including the `HERO-BW-050` fallback clause, which is what makes the sentence honest
 *  about a figure having been freed by destroying a unit already on the board. */
function heroArrival(ev: RedactedEvent, ctx: FmtCtx, verb: string): string {
  const player = get<string>(ev, 'player') ?? '?'
  const unit = get<UnitId>(ev, 'unit')
  const destroyed = get<UnitId>(ev, 'destroyedForFigure')
  const freed = destroyed ? ` (destroying ${labelUnit(destroyed, ctx.catalog)} to free the figure)` : ''
  return `${who(ctx, player)} ${verb} ${unit ? labelUnit(unit, ctx.catalog) : 'a hero'} on ${areaOf(ev, ctx)}${freed}`
}

/** `HeroRetaliationTarget` is a sealed three-way union — the variant names what was destroyed. */
function retaliationTarget(ev: RedactedEvent, ctx: FmtCtx): string {
  const target = get<Record<string, unknown>>(ev, 'target')
  if (!target) return 'a target'
  switch (target['@kind']) {
    case 'DestroyUnit':
      return labelUnit(target.unit as UnitId, ctx.catalog)
    case 'DestroyBase':
      return labelBase(target.base as BaseId)
    case 'DestroyInstallation':
      return labelInstallation(target.installation as InstallationId, ctx.catalog)
    default:
      return 'a target'
  }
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
    // M11.6: `pendingPreemptiveActionChoices` is public (same treatment as `pending` itself) —
    // named seating-order roster of players who owe a start-of-phase Preemptive Action choice.
    const preemptive = arr<string>(ev, 'pendingPreemptiveActionChoices')
    const preemptiveTail =
      preemptive.length > 0 ? ` — ${preemptive.length} player(s) may play a Preemptive Action first` : ''
    return `Planning phase began — ${first} goes first (${pending.length} order placement(s) scheduled)${preemptiveTail}`
  },
  RegroupingPhaseBegan: (ev) => {
    // M11.2: `pendingStrategyChoices` — players who owe a pre-Step-1 Industrial/Progressive/
    // Specialized Strategy choice; Steps 1–7 are genuinely paused on this, so a silent
    // formatter here would make the game look hung.
    const pending = arr<string>(ev, 'pendingStrategyChoices')
    return `Regrouping phase began${pending.length > 0 ? ` — waiting on ${pending.length} strategy choice(s)` : ''}`
  },

  // Execution — reveal / resolve / turn
  // [sc-boardgame/ui-browser#22] "when a command is revealed, it just says 'a' command was
  // revealed — it should say which command. Also: when a special command is executed it does not
  // say 'special'." Both halves were the same defect, and neither needed new wire data: the
  // redacted event has carried `owner`/`type`/`special` FLAT all along
  // (`RedactedEvent.OrderRevealed(owner, type, planet, special)`), while this formatter only read a
  // nested `order` that the live wire never sends — so the anonymous `if (!order)` fallback was the
  // only branch a real game ever reached. See `actorOf` above.
  OrderRevealed: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const planet = get<string>(ev, 'planet') ?? '?'
    const owner = get<string>(ev, 'owner') ?? order?.owner
    const type = get<string>(ev, 'type') ?? order?.type
    const special = get<boolean>(ev, 'special') ?? order?.special ?? false
    if (!owner || !type) return `an order was revealed on ${pname(ctx, planet)}`
    return `${who(ctx, owner)} revealed ${special ? 'a special' : 'a'} ${type} order on ${pname(ctx, planet)}`
  },
  // `RedactedEvent.OrderReturned` is deliberately `(owner, planet)` — the engine's own comment says
  // the type "was already made public by the preceding `OrderRevealed`, so this doesn't restate
  // it". So name the owner (now possible) and omit the type when the wire genuinely doesn't carry
  // one, rather than falling back to a fully anonymous line.
  OrderReturned: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const planet = get<string>(ev, 'planet') ?? '?'
    const owner = get<string>(ev, 'owner') ?? order?.owner
    const type = get<string>(ev, 'type') ?? order?.type
    if (!owner) return `an order returned on ${pname(ctx, planet)}`
    return `${who(ctx, owner)}'s ${type ? `${type} order` : 'order'} returned on ${pname(ctx, planet)}`
  },
  ExecutionTurnAdvanced: (ev) => `execution turn advances to ${get<string>(ev, 'next') ?? '?'}`,
  EventCardDrawn: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} drew an event card`,

  // Build construction
  // [#22] Names its owner too — `RedactedEvent.BuildingStarted(owner, planet, step)` has always
  // carried one; the line just never read it. `actorOf` degrades to '?' only if neither shape does.
  BuildingStarted: (ev, ctx) => {
    const planet = get<string>(ev, 'planet') ?? '?'
    const step = get<string>(ev, 'step') ?? '?'
    return `${who(ctx, actorOf(ev))}'s build order began on ${pname(ctx, planet)} (step ${step})`
  },
  BuildStepAdvanced: (ev) => `build step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  WorkersBuilt: (ev, ctx) => {
    const count = get<number>(ev, 'count') ?? 0
    return `${who(ctx, actorOf(ev))} built ${count} worker(s)${paymentSuffix(ctx, ev)}`
  },
  TransportBuilt: (ev, ctx) => {
    const route = get<number>(ev, 'route')
    return `${who(ctx, actorOf(ev))} built a transport on route r${route ?? '?'}${paymentSuffix(ctx, ev)}`
  },
  UnitBuilt: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const tally = get<number>(ev, 'unitsBuiltThisOrder') ?? 1
    const unitLabel = unit ? labelUnit(unit, ctx.catalog) : 'a unit'
    return (
      `${who(ctx, actorOf(ev))} built ${unitLabel} on ${pname(ctx, planet)}/area ${areaIndex} ` +
      `(${tally} this order)${paymentSuffix(ctx, ev)}`
    )
  },
  BaseBuilt: (ev, ctx) => {
    const base = get<BaseId>(ev, 'base')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const baseLabel = base ? labelBase(base) : 'a base'
    return `${who(ctx, actorOf(ev))} built ${baseLabel} on ${pname(ctx, planet)}/area ${areaIndex}${paymentSuffix(ctx, ev)}`
  },
  BuildingPurchased: (ev, ctx) => {
    const building = get<string>(ev, 'building')
    const track = get<string>(ev, 'track') ?? '?'
    const level = get<number>(ev, 'level') ?? '?'
    const name = building ? (ctx.catalog?.building(building)?.printedName ?? building) : 'a building'
    return `${who(ctx, actorOf(ev))} purchased ${name} (level ${level}, ${track} track)${paymentSuffix(ctx, ev)}`
  },
  ModulePurchased: (ev, ctx) => {
    const module = get<{ race: string; type: string }>(ev, 'module')
    const label = module ? `${module.type} module` : 'a module'
    return `${who(ctx, actorOf(ev))} purchased ${label}${paymentSuffix(ctx, ev)}`
  },

  // Mobilize & voluntary destruction
  MobilizationStarted: (ev, ctx) => {
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, actorOf(ev))}'s mobilize order on ${pname(ctx, planet)} began`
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
  // Accelerated Progress's draw (rulesEngine cf028d6). `card` is redacted to an `Optional` on the
  // wire — present only for the drawer himself, absent for every other viewer — the same
  // asymmetric shape `EventCardsRevealedToOwner` above already has, so this branches on field
  // PRESENCE rather than on who the viewer is.
  EventCardDrawnForImmediateExecution: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    if (card != null) {
      return `you drew ${labelEventCard(card, ctx.catalog)} for immediate execution — it must be resolved before anything else`
    }
    return `${who(ctx, player)} drew an event card for immediate execution`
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
  // KEY-BG-290 (Terran Combat 17/18): a trailing, once-per-skirmish, always-public move —
  // same treatment as `WorkerDestroyed` above, just naming which skirmish triggered it.
  WorkerMovedToUnavailablePool: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    return `${who(ctx, player)} moved a worker to ${poss(ctx, player)} Unavailable Pool (skirmish ${skirmishIndex})`
  },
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
    return `${who(ctx, owner)} began a research order on ${pname(ctx, planet)}`
  },
  ResearchStepAdvanced: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'owner') ?? '?')}'s research step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  // RCH-BG-060's "must be announced" makes every field here public for every viewer, unlike
  // an ordinary hand draw (`techName`/`cardsGained`/`destination`/`payments` all included) —
  // the one purchase whose card identities are never hidden even from opponents.
  TechnologyPurchased: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const techName = get<string>(ev, 'techName') ?? '?'
    const cardsGained = arr<number>(ev, 'cardsGained')
    const destination = get<string>(ev, 'destination') ?? '?'
    const tail = destination === 'COMBAT_DECK' ? '→ combat deck, deck reshuffled' : '→ play area'
    return `${who(ctx, owner)} purchased ${techName} (${cardsGained.length} card(s) ${tail})${paymentSuffix(ctx, ev, 'payments')}`
  },
  // `hand` is owner-only (empty for every other viewer) — branch on its emptiness for the
  // non-owner form, same as every other private-hand event.
  TechnologyCardMovedToHand: (ev) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const hand = arr<number>(ev, 'hand')
    const drawPileSize = get<number>(ev, 'combatCardDrawPileSize')
    const subject = hand.length > 0 ? 'you' : owner
    return `${subject} took a purchased technology card into hand (draw pile: ${drawPileSize ?? '?'})`
  },

  // Battle-modifier Event cards (M11.1)
  BattleWideBonusGranted: (ev, ctx) => {
    const side = get<string>(ev, 'side') ?? '?'
    const card = get<number>(ev, 'card')
    const bonus = get<unknown>(ev, 'bonus')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${side} gained a whole-battle bonus (${describeBattleWideBonus(bonus)}) from ${cardLabel}`
  },
  CardPlayConstraintImposed: (ev, ctx) => {
    const side = get<string>(ev, 'constrainedSide') ?? '?'
    const card = get<number>(ev, 'card')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${side} must place combat cards first and face-up for the rest of the battle (${cardLabel})`
  },

  // Strategy family + Adaptive Strategy (M11.2)
  // `candidateA`/`candidateB` are Optional<CardId>, owner-only until BTL-BG-150's reveal —
  // branch on presence, not on comparing viewer to owner.
  AdaptiveStrategyCardsDrawn: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const a = get<number>(ev, 'candidateA')
    const b = get<number>(ev, 'candidateB')
    if (a != null && b != null) {
      return `${who(ctx, player)} drew two candidates for skirmish ${skirmishIndex}: ${labelCard(a, ctx.catalog)}, ${labelCard(b, ctx.catalog)}`
    }
    return `${player} drew two adaptive-strategy candidates for skirmish ${skirmishIndex}`
  },
  // `chosen` gets the same owner-only treatment as `candidateA`/`candidateB` above;
  // `discarded` is always public (a discarded card sits face-up).
  AdaptiveStrategyCardChosen: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const chosen = get<number>(ev, 'chosen')
    const discarded = get<number>(ev, 'discarded')
    const discardedLabel = discarded != null ? labelCard(discarded, ctx.catalog) : 'the other candidate'
    if (chosen != null) {
      return `${who(ctx, player)} kept ${labelCard(chosen, ctx.catalog)} and discarded ${discardedLabel} on skirmish ${skirmishIndex}`
    }
    return `${player} chose an Adaptive Strategy card for skirmish ${skirmishIndex} (discarded ${discardedLabel})`
  },
  IndustrialStrategyUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${who(ctx, player)} used ${cardLabel} for a conquest point${paymentSuffix(ctx, ev, 'payment')}`
  },
  CombatCardsRecoveredByStrategy: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const cards = arr<number>(ev, 'cards')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'a strategy card'
    return `${who(ctx, player)} recovered ${cards.length} combat card(s) into hand via ${cardLabel}`
  },
  StrategyChoiceResolved: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} resolved ${poss(ctx, player)} strategy choice`
  },
  StrategyCardSuperseded: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const superseded = get<number>(ev, 'superseded')
    const supersededLabel = superseded != null ? labelEventCard(superseded, ctx.catalog) : 'a strategy card'
    return `${supersededLabel} was discarded — superseded by ${possName(ctx, player)} new strategy card`
  },

  // Event-card effects (M11.3–M11.6) — every field on these is fully public (a kept card
  // sits face-up in a play area, so what it does is never hidden either); see the engine's
  // own `RedactedEvent.java` Javadoc on each variant.
  EventCardDiscardedFromPlayArea: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${cardLabel} left ${poss(ctx, player)} play area`
  },
  UnitsGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const units = arr<{ type: string }>(ev, 'units')
    const planet = get<string>(ev, 'planet') ?? '?'
    const areaIndex = get<number>(ev, 'areaIndex') ?? '?'
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const counts = new Map<string, number>()
    for (const u of units) {
      const name = ctx.catalog ? ctx.catalog.unitName(u.type) : u.type
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    const unitsDesc = [...counts.entries()].map(([name, count]) => `${count} ${name}`).join(', ') || 'unit(s)'
    return `${cardLabel} granted ${who(ctx, player)} ${unitsDesc} in ${pname(ctx, planet)}/area ${areaIndex}`
  },
  TransportsGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const routes = arr<{ value: number }>(ev, 'transportRoutes')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const routeList = routes.map((e) => `r${e.value}`).join(', ')
    return `${cardLabel} granted ${who(ctx, player)} ${routes.length} transport(s)${routeList ? ` (${routeList})` : ''}`
  },
  AreasDepletedByEventCard: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    const depletions = arr<{ key: { planet: string; areaIndex: number }; value: string }>(ev, 'depletions')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const parts = depletions.map((d) => `${pname(ctx, d.key.planet)}/a${d.key.areaIndex} (→ ${d.value})`)
    return `${cardLabel} depleted ${parts.join(', ') || 'no areas'}`
  },
  // `workers` land straight in `WorkerPool.available` (unlike an ordinary Build order's
  // `unavailable` destination) — say so, it's the whole point of the card.
  WorkersGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const workers = get<number>(ev, 'workers') ?? 0
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${cardLabel} granted ${who(ctx, player)} ${workers} worker(s) (available)`
  },
  AreaUndepletedByEventCard: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    const area = get<{ planet: string; areaIndex: number }>(ev, 'area')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${cardLabel} restored ${area ? `${pname(ctx, area.planet)}/a${area.areaIndex}` : 'an area'} to full`
  },
  TransportsRelocatedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const moves = arr<{ key: { index: number }; value: number }>(ev, 'newRoutes')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const list = moves.map((e) => `t${e.key.index} → r${e.value}`).join(', ')
    return `${cardLabel} moved ${moves.length} of ${poss(ctx, player)} transports${list ? ` (${list})` : ''}`
  },
  // `eventDeckSize` isn't on the wire, but no player-facing narration needs the deck order —
  // never imply a position, only the swapped end labels.
  NavigationRouteEndpointsSwapped: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    const routeA = get<number>(ev, 'routeA')
    const aMajor = get<boolean>(ev, 'routeAMajorEnd')
    const routeB = get<number>(ev, 'routeB')
    const bMajor = get<boolean>(ev, 'routeBMajorEnd')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const endA = `r${routeA ?? '?'} ${aMajor ? 'major' : 'minor'}`
    const endB = `r${routeB ?? '?'} ${bMajor ? 'major' : 'minor'}`
    return `${cardLabel} swapped the ends of two z-axis routes: ${endA} ↔ ${endB}`
  },
  BuildingGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const building = get<string>(ev, 'building')
    const track = get<string>(ev, 'track') ?? '?'
    const level = get<number>(ev, 'level') ?? '?'
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const name = building ? (ctx.catalog?.building(building)?.printedName ?? building) : 'a building'
    return `${cardLabel} granted ${who(ctx, player)} ${name} (${track}, level ${level})${paymentSuffix(ctx, ev, 'payments')}`
  },
  ModuleGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const module = get<{ type: string }>(ev, 'module')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const label = module ? `${module.type} module` : 'a module'
    return `${cardLabel} granted ${who(ctx, player)} ${label}${paymentSuffix(ctx, ev, 'payments')}`
  },
  // Mirrors `TechnologyPurchased` exactly, prefixed by the card that granted it.
  TechnologyGrantedByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const techName = get<string>(ev, 'techName') ?? '?'
    const cardsGained = arr<number>(ev, 'cardsGained')
    const destination = get<string>(ev, 'destination') ?? '?'
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const tail = destination === 'COMBAT_DECK' ? '→ combat deck, deck reshuffled' : '→ play area'
    return `${cardLabel} granted ${who(ctx, player)} ${techName} (${cardsGained.length} card(s) ${tail})${paymentSuffix(ctx, ev, 'payments')}`
  },
  // Mirrors `TechnologyCardMovedToHand` exactly, prefixed by the card; `hand` is owner-only.
  TechnologyCardMovedToHandByEventCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const hand = arr<number>(ev, 'hand')
    const drawPileSize = get<number>(ev, 'combatCardDrawPileSize')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    const subject = hand.length > 0 ? 'your' : `${player}'s`
    return `${cardLabel} moved a technology card into ${subject} hand (draw pile: ${drawPileSize ?? '?'})`
  },
  // Three distinct players can be involved (actor, targetOwner, viewer) — `who()`/`possName()`
  // both, since the viewer could be any of the three.
  EventCardDiscardedBySaboteur: (ev, ctx) => {
    const actor = get<string>(ev, 'actor') ?? '?'
    const targetOwner = get<string>(ev, 'targetOwner') ?? '?'
    const target = get<number>(ev, 'target')
    const targetLabel = target != null ? labelEventCard(target, ctx.catalog) : 'an Event card'
    return `${who(ctx, actor)} used a Saboteur to discard ${targetLabel} from ${possName(ctx, targetOwner)} play area`
  },
  // Only `eventDeckSize` is on the wire, never the post-shuffle order — never imply position.
  EventCardShuffledBackIntoDeck: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    const eventDeckSize = get<number>(ev, 'eventDeckSize')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${cardLabel} was shuffled back into the event deck (${eventDeckSize ?? '?'} cards)`
  },

  // Planning-phase & pre-execution Event cards (M11.6)
  PreemptiveActionUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const planet = get<string>(ev, 'planet') ?? '?'
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${who(ctx, player)} used ${cardLabel} to place a bonus order on ${pname(ctx, planet)}`
  },
  PreemptiveActionDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined ${poss(ctx, player)} Preemptive Action`
  },
  UnexpectedActionUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const planet = get<string>(ev, 'planet') ?? '?'
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${who(ctx, player)} used ${cardLabel} to place a bonus order on ${pname(ctx, planet)}`
  },
  UnexpectedActionDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined ${poss(ctx, player)} Unexpected Action`
  },
  PlanningPhaseCloseChoicesOpened: (ev) => {
    const pending = arr<string>(ev, 'pendingUnexpectedActionChoices')
    return `planning is closing — ${pending.length} player(s) may still play an Unexpected Action`
  },
  DoubleTimeUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${who(ctx, player)} used ${cardLabel} — all workers returned to ${poss(ctx, player)} pool`
  },

  // ── Brood War (BW2–BW11) ───────────────────────────────────────────────────
  // Same grouping and order as `model/events.ts`'s own Brood War block. Two conventions from the
  // base-game formatters above carry through unchanged and matter more here than anywhere else:
  //   - a REDACTED field is branched on by PRESENCE, never assumed (`LeadershipCardCommitted.card`
  //     and `CombatCardSearchedByHero.found` are both blanked for a non-owner viewer, so each has
  //     an explicit "someone committed/found something" branch);
  //   - a `*Pending`/`*Opened` event names WHO is being waited on, because several of these gate a
  //     whole step and a silent line would make the game look hung.

  // Resource tokens
  ResourceTokensGranted: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} gained resource tokens: ${tokenList(ev, 'tokens')}`
  },

  // Leadership cards
  LeadershipChoiceOpened: (ev) => {
    const awaiting = arr<string>(ev, 'awaiting')
    return `Stage ${get<string>(ev, 'stage') ?? '?'} Leadership-card choice opened — waiting on ${awaiting.length} player(s)`
  },
  LeadershipCardCommitted: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<LeadershipCardId>(ev, 'card')
    // Hidden from every other viewer until the whole roster reveals — say that a commitment
    // happened rather than inventing a card.
    if (!card) return `${who(ctx, player)} committed a Leadership card face-down`
    return `${who(ctx, player)} committed ${labelLeadershipCard(card, ctx.catalog)}`
  },
  LeadershipCardsRevealed: (ev, ctx) => {
    const chosen = arr<{ key: string; value: LeadershipCardId }>(ev, 'chosen')
    const kept = new Set(arr<string>(ev, 'keptInPlayArea'))
    const parts = chosen.map(
      (e) => `${e.key}: ${labelLeadershipCard(e.value, ctx.catalog)}${kept.has(e.key) ? ' (stays in play)' : ''}`,
    )
    return `Stage ${get<string>(ev, 'stage') ?? '?'} Leadership cards revealed — ${parts.join('; ') || '(none)'}`
  },
  FirstPlayerReassigned: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `the first player token was reassigned to ${who(ctx, player)}`
  },
  UnitsMintedOnLeadershipCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const units = arr<UnitId>(ev, 'units')
    return `${who(ctx, player)} placed ${unitList(ctx, units)} on ${labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)}`
  },
  UnitBuiltOntoLeadershipCard: (ev, ctx) => {
    const owner = actorOf(ev)
    const unit = get<UnitId>(ev, 'unit')
    const card = labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)
    return `${who(ctx, owner)} built ${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} onto ${card}${paymentSuffix(ctx, ev)}`
  },
  UnitsMovedFromLeadershipCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const units = arr<UnitId>(ev, 'units')
    const card = labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)
    return `${who(ctx, player)} moved ${unitList(ctx, units)} from ${card} to ${areaOf(ev, ctx)}`
  },

  // Installations
  InstallationDecisionPending: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const type = get<string>(ev, 'installation')
    const name = (type && ctx.catalog?.installation(type)?.printedName) ?? type ?? 'an installation'
    return `${who(ctx, player)} must place ${poss(ctx, player)} ${name}`
  },
  InstallationPlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} placed ${installationOf(ev, ctx)} on ${areaOf(ev, ctx)}`
  },
  InstallationDestroyed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${possName(ctx, player)} ${installationOf(ev, ctx)} was destroyed`
  },
  InstallationSwapOfferAwaited: (ev) =>
    `the battle awaits the ${get<string>(ev, 'holder') ?? '?'}'s Infest Command Center decision`,
  InstallationSwapOfferResolved: (ev) =>
    `the ${get<string>(ev, 'holder') ?? '?'}'s Infest Command Center decision is settled`,
  InstallationSwapUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} infested the enemy base on ${areaOf(ev, ctx)} — ${installationOf(ev, ctx)} placed`
  },

  // The Special Order Pool and the Star order
  SpecialOrdersRetrievedFromPool: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${possName(ctx, player)} Special Order Pool tokens returned to ${poss(ctx, player)} supply`
  },
  StarOrderTreatedAsSpecial: (ev) => {
    const order = get<OrderId>(ev, 'order')
    return `${order ? labelOrder(order) : 'a Star order'} is being executed as a special order`
  },

  // The Defend order and guard tokens
  DefendOrderBegan: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} began a Defend order on ${areaOf(ev, ctx)}`
  },
  GuardTokenPlaced: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const token = get<GuardTokenId>(ev, 'token')
    return `${who(ctx, player)} placed ${token ? labelGuardToken(token) : 'a guard token'} on ${areaOf(ev, ctx)}`
  },
  GuardTokenDiscarded: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const token = get<GuardTokenId>(ev, 'token')
    return `${possName(ctx, owner)} ${token ? labelGuardToken(token) : 'guard token'} was discarded — ${owner === ctx.viewer ? 'you' : 'they'} no longer control its area`
  },
  GuardTokenDiscardedForHealthBonus: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    return `${who(ctx, player)} discarded a guard token — ${side} gains ${describeBattleWideBonus(get(ev, 'bonus'))} for the battle`
  },

  // The new modules
  DefensiveModuleUnitsSwapped: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const a = get<UnitId>(ev, 'unitA')
    const b = get<UnitId>(ev, 'unitB')
    const ai = get<number>(ev, 'skirmishIndexA') ?? '?'
    const bi = get<number>(ev, 'skirmishIndexB') ?? '?'
    return `${who(ctx, player)} used the Defensive module to swap ${a ? labelUnit(a, ctx.catalog) : 'a unit'} (skirmish ${ai}) with ${b ? labelUnit(b, ctx.catalog) : 'a unit'} (skirmish ${bi})`
  },

  // The new combat keywords and the forced-destroy pauses
  CollateralDamageChoiceAwaited: (ev) =>
    `${get<string>(ev, 'side') ?? '?'} must choose a Collateral Damage target (skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'})`,
  WorkersDestroyedOnResourceCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<ResourceCardId>(ev, 'card')
    return `every one of ${possName(ctx, player)} workers on ${card ? labelResourceCard(card, ctx.catalog) : 'a resource card'} was destroyed`
  },
  UnitMindControlled: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    const controller = get<string>(ev, 'newController') ?? '?'
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} is now controlled by ${who(ctx, controller)}`
  },
  RechargeChoiceAwaited: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    const side = get<string>(ev, 'side') ?? '?'
    const granting = get<number>(ev, 'grantingTechnology')
    const by = granting != null ? ` (via ${labelCard(granting, ctx.catalog)})` : ''
    return `${side} may recharge ${card != null ? labelCard(card, ctx.catalog) : 'a card'}${by} instead of discarding it`
  },
  RechargeChoiceResolved: (ev) => `${get<string>(ev, 'side') ?? '?'}'s Recharge choice is settled`,
  CardRecharged: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    const side = get<string>(ev, 'side') ?? '?'
    return `${card != null ? labelCard(card, ctx.catalog) : 'a card'} returned to the ${side}'s hand instead of the discard pile`
  },
  // Sub-step (a) alone — the cards are face-up but their final values are NOT computed yet, so
  // this must not read like `SkirmishCardsRevealed`, which is (a)+(b) together.
  CombatCardsFlipped: (ev, ctx) => {
    const i = get<number>(ev, 'skirmishIndex') ?? '?'
    const att = flippedSide(ctx, ev, 'attackerStandard', 'attackerReinforcement')
    const def = flippedSide(ctx, ev, 'defenderStandard', 'defenderReinforcement')
    return `skirmish ${i} cards flipped face-up — attacker: ${att}, defender: ${def}`
  },
  ForcedDestroyChoiceAwaited: (ev) =>
    `the ${get<string>(ev, 'abilityOwner') ?? '?'}'s ability forces the other side to destroy a unit (skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'})`,
  PreValueForcedDestroyChoiceAwaited: (ev) =>
    `the ${get<string>(ev, 'abilityOwner') ?? '?'}'s ability forces the other side to destroy a unit before values are computed (skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'})`,
  StartOfBattleForcedDestroyChoiceAwaited: (ev, ctx) => {
    const owner = get<string>(ev, 'abilityOwner') ?? '?'
    const hero = get<UnitId>(ev, 'heroSource')
    const via = hero ? ` (via ${labelUnit(hero, ctx.catalog)})` : ''
    return `the ${owner}'s start-of-battle ability${via} forces the other side to destroy a unit`
  },
  StartOfBattleForcedDestroyResolved: () => `the start-of-battle forced destroy is resolved`,

  // The order-reveal reaction window
  OrderRevealReactionsOpened: (ev) => {
    const pending = arr<string>(ev, 'pending')
    return `the revealed order is paused — ${pending.length} player(s) may react to it first`
  },
  OrderRevealReactionDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined ${poss(ctx, player)} reaction to the revealed order`
  },
  MaelstromUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} used Maelstrom — the revealed order may not move into ${poss(ctx, player)} Dark Archon's areas`
  },

  // Heroes
  HeroPlacementPending: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} must place ${poss(ctx, player)} hero (${labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)})`
  },
  HeroPlacementImpossible: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} gains no hero — ${labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)} found no legal area`
  },
  HeroPlaced: (ev, ctx) => heroArrival(ev, ctx, 'placed'),
  HeroRespawnChoiceOpened: (ev) => {
    const pending = arr<string>(ev, 'pending')
    return `${pending.length} player(s) may respawn a hero before the round closes`
  },
  HeroRespawned: (ev, ctx) => heroArrival(ev, ctx, 'respawned'),
  HeroRespawnDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined ${poss(ctx, player)} hero respawn`
  },
  HeroRetaliationPending: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const hero = get<UnitId>(ev, 'hero')
    return `${possName(ctx, player)} ${hero ? labelUnit(hero, ctx.catalog) : 'hero'} was destroyed on ${pname(ctx, get<string>(ev, 'planet') ?? '?')} — ${who(ctx, player)} may retaliate`
  },
  HeroRetaliationImpossible: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const hero = get<UnitId>(ev, 'hero')
    return `${possName(ctx, player)} ${hero ? labelUnit(hero, ctx.catalog) : 'hero'} was destroyed on ${pname(ctx, get<string>(ev, 'planet') ?? '?')} — no legal retaliation target there`
  },
  HeroRetaliationTargetDestroyed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} retaliated — ${retaliationTarget(ev, ctx)} destroyed`
  },
  HeroRetaliationDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined ${poss(ctx, player)} hero's retaliation`
  },
  HeroBattleWideBonusGranted: (ev, ctx) => {
    const hero = get<UnitId>(ev, 'hero')
    const side = get<string>(ev, 'side') ?? '?'
    return `${hero ? labelUnit(hero, ctx.catalog) : 'a hero'} grants the ${side} ${describeBattleWideBonus(get(ev, 'bonus'))} for the whole battle`
  },
  FreeHeroResearchPending: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} may research a technology for free (${labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)})`
  },
  FreeHeroResearchDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined the free hero technology`
  },
  TechnologyGrantedByHeroGain: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const techName = get<string>(ev, 'techName') ?? 'a technology'
    const gained = arr<number>(ev, 'cardsGained')
    const destination = get<string>(ev, 'destination') === 'PLAY_AREA' ? 'play area' : 'combat deck'
    return `${who(ctx, player)} gained ${techName} for free — ${gained.length} card(s) to ${poss(ctx, player)} ${destination}`
  },
  CombatDeckSearchPending: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} may search ${poss(ctx, player)} combat deck (${labelLeadershipCard(get<LeadershipCardId>(ev, 'card'), ctx.catalog)})`
  },
  CombatCardSearchedByHero: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const found = get<number>(ev, 'found')
    const drawPileSize = get<number>(ev, 'combatCardDrawPileSize')
    const tail = ` (draw pile: ${drawPileSize ?? '?'}, reshuffled)`
    // `found` is blanked for every other viewer — an ordinary hidden-hand fact.
    if (found == null) return `${who(ctx, player)} searched ${poss(ctx, player)} combat deck${tail}`
    return `${who(ctx, player)} searched out ${labelCard(found, ctx.catalog)}${tail}`
  },

  // Regrouping-phase Leadership-card windows
  UndepleteChoiceOpened: (ev) => {
    const pending = arr<string>(ev, 'pending')
    return `${pending.length} player(s) may undeplete resource cards before the round closes`
  },
  ResourceCardsUndepletedByLeadershipCard: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const areas = arr<ResourceCardId>(ev, 'areas')
    // The engine folds the roster drain even when the printed "may" was declined, so an empty
    // list is a real outcome to report, not a missing field.
    if (areas.length === 0) return `${who(ctx, player)} undepleted no resource cards`
    return `${who(ctx, player)} undepleted ${areas.map((a) => labelResourceCard(a, ctx.catalog)).join(', ')}`
  },
  WarpGateRelocationChoiceOpened: (ev) => {
    const pending = arr<string>(ev, 'pending')
    return `${pending.length} player(s) may relocate units through a Warp Gate before the round closes`
  },
  UnitsRelocatedByWarpGate: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const units = arr<UnitId>(ev, 'units')
    return `${who(ctx, player)} relocated ${unitList(ctx, units)} through the Warp Gate to ${areaOf(ev, ctx)}`
  },
  WarpGateRelocationDeclined: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    return `${who(ctx, player)} declined the Warp Gate relocation`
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
