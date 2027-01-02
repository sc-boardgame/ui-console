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
  labelScenarioItem,
  labelUnit,
} from './idLabels.js'
import type {
  BaseId,
  GuardTokenId,
  InstallationId,
  OrderId,
  ResourceCardId,
  RouteEndpoint,
  TransportId,
  UnitId,
} from '../model/ids.js'
import type { AreaResourceCardId, EventCardId } from '../model/ids.js'
import type { LeadershipCardIdJson } from '../model/catalog.js'
import { UNPLAYED_OVERMIND } from '../model/scenarios.js'
import type { ScenarioItemPlace, UnitLossCause } from '../model/view.js'
import { lossReason } from './lossReason.js'
import { labelVictory } from './victory.js'

export interface FmtCtx {
  viewer: string | null
  catalog?: CatalogIndex
}

// ── small local helpers ──────────────────────────────────────────────────────

/** 'you' when the viewer is the named player, else the raw player id. */
function who(ctx: FmtCtx, player: string): string {
  if (player === UNPLAYED_OVERMIND) return 'the Overmind'
  return ctx.viewer !== null && ctx.viewer === player ? 'you' : player
}

/** 'you are' / 'player2 is'. */
function whoIs(ctx: FmtCtx, player: string): string {
  return ctx.viewer !== null && ctx.viewer === player ? 'you are' : `${player} is`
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

function sideResultLine(ctx: FmtCtx, side: SideResultLike | undefined): string {
  if (!side) return 'unknown'
  const cards = [labelCard(side.standard, ctx.catalog)]
  if (side.reinforcement != null) cards.push(labelCard(side.reinforcement, ctx.catalog))
  const strength = side.majorUsed ? 'major' : 'minor'
  return `${side.finalAttack}/${side.finalHealth} (${cards.join(' + ')}, ${strength})`
}

// ── formatters ───────────────────────────────────────────────────────────────


// ── Brood War helpers ────────────────────────────────────────────────────────

/**
 * An installation TYPE by printed name — the only id rendering `idLabels` cannot do, because
 * `InstallationDecisionPending` names a bare `InstallationDefId` (no owner, no index yet). Every
 * event that carries a whole {@link InstallationId} goes through `labelInstallation` instead.
 */
function installationTypeName(ctx: FmtCtx, defId: string | undefined): string {
  if (!defId) return 'an installation'
  return ctx.catalog?.installation(defId)?.printedName ?? defId
}

/** `"2 mineral, 1 gas"` from a `MapEntry<ResourceType, number>[]`; `"nothing"` when empty. */
function tokensText(entries: { key?: string; value?: number }[]): string {
  const parts = entries
    .filter((e) => (e.value ?? 0) > 0)
    .map((e) => `${e.value} ${e.key === 'MINERAL' ? 'mineral' : 'gas'}`)
  return parts.length > 0 ? parts.join(', ') : 'nothing'
}

/** What a dying hero's retaliation destroyed — the wire's `HeroRetaliationTarget` sealed union. */
function describeHeroRetaliationTarget(ctx: FmtCtx, target: unknown): string {
  const t = target as { '@kind'?: string; unit?: UnitId; base?: BaseId; installation?: InstallationId }
  switch (t?.['@kind']) {
    case 'DestroyUnit':
      return t.unit ? labelUnit(t.unit, ctx.catalog) : 'a unit'
    case 'DestroyBase':
      return t.base ? labelBase(t.base) : 'a base'
    case 'DestroyInstallation':
      return t.installation ? labelInstallation(t.installation, ctx.catalog) : 'an installation'
    default:
      return 'something'
  }
}

/** The `installation` field of an event that carries a whole {@link InstallationId}. */
function installationLabel(ctx: FmtCtx, ev: RedactedEvent): string {
  const id = get<InstallationId>(ev, 'installation')
  return id ? labelInstallation(id, ctx.catalog) : 'an installation'
}

/** A list of unit ids as labels, or `"no units"`. */
function unitsText(ctx: FmtCtx, ids: UnitId[]): string {
  return ids.length > 0 ? ids.map((u) => labelUnit(u, ctx.catalog)).join(', ') : 'no units'
}

/** `"Chau Sara area 2"`. */
function areaText(ctx: FmtCtx, planet: string | undefined, areaIndex: number | undefined): string {
  return `${pname(ctx, planet ?? '?')} area ${areaIndex ?? '?'}`
}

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
    const round = get<number>(ev, 'round')
    return `Planning phase${round === undefined ? '' : ` of round ${round}`} began — ${first} goes first (${pending.length} order placement(s) scheduled)${preemptiveTail}`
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
  SpecialOrderTokenRemoved: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    return `${possName(ctx, order?.owner ?? '?')} special ${order?.type ?? '?'} token leaves the game for good`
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
    return `${possName(ctx, owner)} ${type ? `${type} order` : 'order'} returned on ${pname(ctx, planet)}`
  },
  ExecutionTurnAdvanced: (ev) => `execution turn advances to ${get<string>(ev, 'next') ?? '?'}`,
  EventCardDrawn: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} drew an event card`,

  // Build construction
  // [#22] Names its owner too — `RedactedEvent.BuildingStarted(owner, planet, step)` has always
  // carried one; the line just never read it. `actorOf` degrades to '?' only if neither shape does.
  BuildingStarted: (ev, ctx) => {
    const planet = get<string>(ev, 'planet') ?? '?'
    const step = get<string>(ev, 'step') ?? '?'
    return `${possName(ctx, actorOf(ev))} build order began on ${pname(ctx, planet)} (step ${step})`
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
    return `${possName(ctx, actorOf(ev))} mobilize order on ${pname(ctx, planet)} began`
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
    return `${possName(ctx, base.owner)} base moved to ${pname(ctx, planet)}/area ${areaIndex}`
  },
  UnitDestroyed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const unit = get<UnitId>(ev, 'unit')
    const reason = lossReason(get<UnitLossCause>(ev, 'cause'), {
      catalog: ctx.catalog,
      unit,
      whose: (id) => possName(ctx, id),
    })
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} (${who(ctx, player)}) was destroyed${reason ? ` ${reason}` : ''}`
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
  ExtraEventCardExecutionChanged: (ev, ctx) => {
    const player = who(ctx, get<string>(ev, 'player') ?? '?')
    return get<boolean>(ev, 'available')
      ? `${player} may execute one more event card (Versatile Strategy)`
      : `${player} had the last chance to execute an event card this round`
  },
  HandLimitExceeded: (ev, ctx) => `${whoIs(ctx, get<string>(ev, 'player') ?? '?')} over the combat-card hand limit`,
  CombatCardsDiscarded: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const cards = arr<number>(ev, 'cards')
    const list = cards.length > 0 ? `: ${cardNames(ctx, cards)}` : ''
    return `${who(ctx, player)} discarded ${cards.length} combat card(s)${list}`
  },
  HandLimitSatisfied: (ev, ctx) => `${whoIs(ctx, get<string>(ev, 'player') ?? '?')} now within the hand limit`,
  FirstPlayerPassed: (ev) => `first player token passes to ${get<string>(ev, 'next') ?? '?'}`,

  // Win conditions & elimination
  // The engine's victory-explanation change replaced `kind` (a bare `VictoryKind`) with
  // `resolution`, which carries WHY as well as what. `labelVictory` renders both.
  GameEnded: (ev) => {
    const resolution = get<Parameters<typeof labelVictory>[0]>(ev, 'resolution')
    const winners = arr<string>(ev, 'winners')
    return `GAME OVER — ${labelVictory(resolution)}: ${winners.join(', ')}`
  },
  PlayerEliminated: (ev) => `${get<string>(ev, 'player') ?? '?'} has been eliminated`,
  EliminatedPlayerPiecesRemoved: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} lost every piece left on the board`,
  PlayerForfeited: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} forfeited the game`,
  PlanningTurnsDropped: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} will place no more orders`,
  RegroupingDecisionsDropped: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} will decide nothing more in this Regrouping Phase`,

  // The option UNDO
  UndoPointSet: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} can undo this move`,
  UndoPointsCleared: () => 'the moves so far can no longer be undone',
  MoveUndone: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} undid the last move`,

  // The option AI_FACTIONS_LAST
  FactionChoiceMoved: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} ${get<boolean>(ev, 'last') ? 'will choose a faction after the others' : 'will choose a faction in the normal turn'}`,

  // Setup & galaxy
  SetupStepAdvanced: (ev) => `setup step advanced to ${get<string>(ev, 'step') ?? '?'}`,
  FirstPlayerDetermined: (ev) => `${get<string>(ev, 'player') ?? '?'} was randomly determined to go first`,
  FactionChosen: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} chose faction ${get<string>(ev, 'faction') ?? '?'}`,
  FactionDealt: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} ${get<string>(ev, 'player') === ctx.viewer ? 'were' : 'was'} dealt faction ${get<string>(ev, 'faction') ?? '?'}`,
  UnplacedPlanetsReturned: (ev, ctx) =>
    `unplaced planets left the game: ${arr<string>(ev, 'planets').map((p) => pname(ctx, p)).join(', ') || 'none'}`,
  EventDeckRebuilt: (ev) => `the event deck ran out; its Stage III cards were reshuffled (${get<number>(ev, 'eventDeckSize') ?? '?'} cards)`,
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
    const ends =
      majorEnd && minorEnd
        ? `: major ${labelEndpoint(majorEnd, ctx.catalog)} ↔ minor ${labelEndpoint(minorEnd, ctx.catalog)}`
        : ''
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
  CombatCardReturnedToDeck: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    return `the unseen card on skirmish ${skirmishIndex} went back on top of ${possName(ctx, player)} deck`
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
  // [sc-boardgame/ui-browser#138] Name the splash cards that actually triggered here (KEY-BG-160:
  // only a card in the skirmish where its side destroyed a unit triggers), so the log says which
  // splash damage is coming at Step 8 instead of leaving players to guess from
  // `SplashTriggerCredited`, which fires on every destruction, splash card or not.
  SkirmishResolved: (ev, ctx) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const triggered = arr<{ '@kind'?: string; side?: string; card?: number }>(ev, 'triggeredSplash')
    const labels = triggered.map((entry) => {
      const card = entry.card != null ? labelCard(entry.card, ctx.catalog) : 'a splash effect'
      return `${card} (${entry.side ?? '?'})`
    })
    const splash = labels.length > 0 ? ` — splash damage triggered: ${labels.join(', ')}` : ''
    return `skirmish ${skirmishIndex} resolved${splash}`
  },
  BattleOutcomeDetermined: (ev) => `battle outcome: ${get<string>(ev, 'outcome') ?? '?'}`,
  RetreatPending: (ev) => {
    const side = get<string>(ev, 'side') ?? '?'
    const requiredCount = get<number>(ev, 'requiredCount') ?? '?'
    return `${side} owes a retreat of ${requiredCount} unit(s)`
  },
  ExcessUnitLossPending: (ev) =>
    `${get<string>(ev, 'side') ?? '?'} must choose ${get<number>(ev, 'requiredCount') ?? '?'} unit(s) to lose — over the area's limit`,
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
  CloakWithdrawalImpossible: (ev, ctx) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const unit = get<UnitId>(ev, 'unit')
    const unitLabel = unit ? labelUnit(unit, ctx.catalog) : 'the cloaked unit'
    return `skirmish ${skirmishIndex}: ${unitLabel} could not withdraw, no area has room for it`
  },
  SplashTriggerCredited: (ev) => {
    const skirmishIndex = get<number>(ev, 'skirmishIndex') ?? '?'
    const side = get<string>(ev, 'side') ?? '?'
    // [sc-boardgame/ui-browser#138] This fires on EVERY destruction in a skirmish (KEY-BG-150's
    // "destroyed at least one opposing unit"), whether or not a splash card was played there. The
    // old "credited a splash trigger" wording read as "splash damage is coming", so a player whose
    // splash card sat in a different skirmish believed the engine skipped it. Say what happened.
    return `skirmish ${skirmishIndex}: ${side} destroyed an opposing unit`
  },
  ExtraCasualtiesScheduled: (ev) => {
    const side = get<string>(ev, 'side') ?? '?'
    const count = get<number>(ev, 'count') ?? '?'
    return `${side} scheduled ${count} extra casualty/casualties (Nuke)`
  },
  SplashCasualtyResolved: (ev, ctx) => {
    const resolved = get<{ '@kind': string; side?: string; card?: number }>(ev, 'resolved')
    const returned = get<boolean>(ev, 'returnedToTechnologyDeck') ?? false
    if (!resolved) return 'splash damage is settled'
    const side = resolved.side ?? '?'
    const source = resolved['@kind'] === 'CardTriggered' && resolved.card != null ? labelCard(resolved.card, ctx.catalog) : 'Nuke'
    const deckNote = returned ? ' — returned to technology deck' : ''
    return `the splash damage from ${source} (${side}) is settled${deckNote}`
  },

  // Research & technology (M10.2/M10.4)
  ResearchStarted: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const planet = get<string>(ev, 'planet') ?? '?'
    return `${who(ctx, owner)} began a research order on ${pname(ctx, planet)}`
  },
  ResearchStepAdvanced: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'owner') ?? '?')} research step advanced to ${get<string>(ev, 'step') ?? '?'}`,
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
    const newA = get<RouteEndpoint>(ev, 'newRouteAEndpoint')
    const newB = get<RouteEndpoint>(ev, 'newRouteBEndpoint')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    // Each end names the planet it now connects to, so the log says where the route goes (#29).
    const now = (e: RouteEndpoint | undefined) => (e ? ` (now ${labelEndpoint(e, ctx.catalog)})` : '')
    const endA = `r${routeA ?? '?'} ${aMajor ? 'major' : 'minor'}${now(newA)}`
    const endB = `r${routeB ?? '?'} ${bMajor ? 'major' : 'minor'}${now(newB)}`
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

  // ── Brood War: Leadership cards (engine BW3) ────────────────────────────────
  LeadershipChoiceOpened: (ev) =>
    `Stage ${get<string>(ev, 'stage') ?? '?'} Leadership choice opened — waiting on ${arr<string>(ev, 'awaiting').join(', ') || 'nobody'}`,
  // Per-viewer redacted: `card` is present only in the committer's own feed. Everyone else sees
  // that a commit happened without learning what it was, which is the whole point of the step —
  // so the formatter must branch on PRESENCE, never print `undefined`.
  LeadershipCardCommitted: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<LeadershipCardIdJson>(ev, 'card')
    return card
      ? `${who(ctx, player)} committed ${labelLeadershipCard(card, ctx.catalog)}`
      : `${who(ctx, player)} committed a Leadership card (face-down)`
  },
  LeadershipCardsRevealed: (ev, ctx) => {
    const chosen = arr<{ key?: string; value?: LeadershipCardIdJson }>(ev, 'chosen')
    // `keptInPlayArea` is the reason the reveal matters beyond the names: those cards stay on the
    // table and keep granting their effect, so the line has to say which ones did.
    const kept = new Set(arr<string>(ev, 'keptInPlayArea'))
    const parts = chosen.map(
      (e) =>
        `${e.key ?? '?'}: ${labelLeadershipCard(e.value, ctx.catalog)}${e.key !== undefined && kept.has(e.key) ? ' (stays in play)' : ''}`,
    )
    return `Stage ${get<string>(ev, 'stage') ?? '?'} Leadership cards revealed — ${parts.join('; ') || '(none)'}`
  },
  FirstPlayerReassigned: (ev, ctx) =>
    `${whoIs(ctx, get<string>(ev, 'player') ?? '?')} now the first player`,
  ResourceTokensGranted: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} gained ${tokensText(arr(ev, 'tokens'))} in resource tokens`,
  ResourceTokensOwed: (ev, ctx) =>
    `areas pay ${who(ctx, get<string>(ev, 'player') ?? '?')} ${get<number>(ev, 'amount') ?? '?'} resource token(s)`,
  OwedResourceTokensTaken: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} took ${tokensText(arr(ev, 'tokens'))} in resource tokens`,
  PlayersSeated: (ev) => `play order: ${arr<string>(ev, 'turnOrder').join(', ')}`,
  StartingForcesListed: () => 'the scenario\'s starting forces are laid out',
  StartingUpgradesGranted: (ev, ctx) => {
    const buildings = arr<{ key: string; value: number }>(ev, 'buildingLevels').map((e) => `${e.key} building at level ${e.value}`)
    const modules = arr<{ key: string; value: number }>(ev, 'moduleCounts').map((e) => `${e.value} × ${e.key} module`)
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} start${get<string>(ev, 'player') === ctx.viewer ? '' : 's'} with ${[...buildings, ...modules].join(', ')}`
  },
  ScenarioItemPlaced: (ev, ctx) => {
    const item = labelScenarioItem(get<string>(ev, 'item'))
    const place = get<ScenarioItemPlace>(ev, 'place')
    return place?.['@kind'] === 'CarriedBy'
      ? `${labelUnit(place.unit, ctx.catalog)} (${place.unit.owner}) carries the ${item}`
      : `the ${item} lies on ${areaText(ctx, place?.planet, place?.areaIndex)}`
  },
  EventCardsSetAside: (ev, ctx) => {
    const cards = arr<EventCardId>(ev, 'cards')
    const names = cards.length > 0 ? `: ${cards.map((c) => labelEventCard(c, ctx.catalog)).join(', ')}` : ''
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} put Event cards aside for later rounds${names}`
  },
  BunkerRepaired: (ev, ctx) => `${who(ctx, get<string>(ev, 'player') ?? '?')} repaired a Bunker${paymentSuffix(ctx, ev)}`,
  OvermindOrdersPlaced: () => `the Overmind's orders for the round are placed`,
  OvermindTurnEnded: () => `the Overmind's turn is over`,
  UndepleteChoiceOpened: (ev) =>
    `un-deplete choice opened for ${arr<string>(ev, 'pending').join(', ') || 'nobody'}`,
  ResourceCardsUndepletedByLeadershipCard: (ev, ctx) => {
    const areas = arr<AreaResourceCardId>(ev, 'areas')
    const names = areas.map((a) => labelResourceCard(a, ctx.catalog)).join(', ')
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} un-depleted ${names || 'nothing'}`
  },
  UnitBuiltOntoLeadershipCard: (ev, ctx) => {
    const owner = get<string>(ev, 'owner') ?? '?'
    const unit = get<UnitId>(ev, 'unit')
    return `${who(ctx, owner)} built ${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} onto ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)}${paymentSuffix(ctx, ev)}`
  },
  UnitsMintedOnLeadershipCard: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} received ${unitsText(ctx, arr<UnitId>(ev, 'units'))} on ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)}`,
  UnitsMovedFromLeadershipCard: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} moved ${unitsText(ctx, arr<UnitId>(ev, 'units'))} from ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} to ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`,

  // ── Brood War: the order-reveal reaction window (D12) ───────────────────────
  OrderRevealReactionsOpened: (ev) => {
    const pending = arr<string>(ev, 'pending')
    // The phase is genuinely paused on this roster, so a silent formatter would make the game
    // look hung — the same reasoning `RegroupingPhaseBegan` gives for its strategy roster.
    return `reaction window opened on the revealed order — waiting on ${pending.join(', ') || 'nobody'}`
  },
  OrderRevealReactionDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} declined a reaction to the revealed order`,
  MaelstromUsed: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} used Maelstrom to block the revealed Mobilize order`,

  // ── Brood War: board installations (engine BW4) ─────────────────────────────
  InstallationDecisionPending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} must place ${installationTypeName(ctx, get<string>(ev, 'installation'))}`,
  InstallationPlaced: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} placed ${installationLabel(ctx, ev)} in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`,
  InstallationDestroyed: (ev, ctx) =>
    `${installationLabel(ctx, ev)} was destroyed`,
  WarpGateRelocationChoiceOpened: (ev) =>
    `Warp Gate relocation offered to ${arr<string>(ev, 'pending').join(', ') || 'nobody'}`,
  UnitsRelocatedByWarpGate: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} warped ${unitsText(ctx, arr<UnitId>(ev, 'units'))} to ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`,
  WarpGateRelocationDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} declined the Warp Gate relocation`,

  // ── Brood War: the Special Order Pool & the Star order (engine BW5) ─────────
  SpecialOrdersRetrievedFromPool: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} retrieved ${poss(ctx, get<string>(ev, 'player') ?? '?')} special orders from the pool`,
  StarOrderTreatedAsSpecial: (ev) => {
    const order = get<OrderId>(ev, 'order')
    return `${order ? labelOrder(order) : 'a Star order'} is being treated as a special order`
  },

  // ── Brood War: the Defend order & guard tokens (engine BW6) ─────────────────
  DefendOrderBegan: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} used a Defend order on ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`,
  GuardTokenPlaced: (ev, ctx) => {
    const token = get<GuardTokenId>(ev, 'token')
    const what = token ? labelGuardToken(token) : 'a guard token'
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} placed ${what} in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`
  },
  GuardTokenDiscarded: (ev, ctx) => {
    const token = get<GuardTokenId>(ev, 'token')
    const what = token ? labelGuardToken(token) : `${possName(ctx, get<string>(ev, 'owner') ?? '?')} guard token`
    return `${what} was discarded`
  },
  GuardTokenDiscardedForHealthBonus: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} spent a guard token for +${get<number>(ev, 'bonus') ?? '?'} health (${get<string>(ev, 'side') ?? '?'})`,

  // ── Brood War: the new modules (engine BW7) ─────────────────────────────────
  DefensiveModuleUnitsSwapped: (ev, ctx) => {
    const a = get<UnitId>(ev, 'unitA')
    const b = get<UnitId>(ev, 'unitB')
    const names = `${a ? labelUnit(a, ctx.catalog) : '?'} ↔ ${b ? labelUnit(b, ctx.catalog) : '?'}`
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} used the Defensive module: ${names} (skirmishes ${get<number>(ev, 'skirmishIndexA') ?? '?'}/${get<number>(ev, 'skirmishIndexB') ?? '?'})`
  },

  // ── Brood War: the new combat keywords (engine BW8/BW9) ─────────────────────
  CombatCardsFlipped: (ev, ctx) => {
    const cards = [
      get<number>(ev, 'attackerStandard'),
      get<number>(ev, 'attackerReinforcement'),
      get<number>(ev, 'defenderStandard'),
      get<number>(ev, 'defenderReinforcement'),
    ].filter((c): c is number => c != null)
    return `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} cards flipped face-up${cards.length > 0 ? `: ${cardNames(ctx, cards)}` : ''}`
  },
  // Engine 42a5e5d (`KEY-BW-240` timing gap-fix): a skirmish only records the trigger; the owner
  // chooses once every skirmish has resolved, and `CollateralDamageResolved` removes the entry
  // (after the destruction event when a target was chosen, or bare when the trigger fizzled).
  CollateralDamageTriggered: (ev) =>
    `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'}: ${get<string>(ev, 'side') ?? '?'} triggered Collateral Damage (chosen after all skirmishes resolve)`,
  CollateralDamageResolved: (ev) =>
    `${get<string>(ev, 'side') ?? '?'}'s Collateral Damage from skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} was settled`,
  ForcedDestroyChoiceAwaited: (ev) =>
    `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} awaits a forced-destroy choice (ability owner: ${get<string>(ev, 'abilityOwner') ?? '?'})`,
  PreValueForcedDestroyChoiceAwaited: (ev) =>
    `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} awaits a pre-value forced-destroy choice (ability owner: ${get<string>(ev, 'abilityOwner') ?? '?'})`,
  StartOfBattleForcedDestroyChoiceAwaited: (ev) =>
    `start-of-battle forced destroy awaited (ability owner: ${get<string>(ev, 'abilityOwner') ?? '?'})`,
  StartOfBattleForcedDestroyResolved: () => 'the start-of-battle forced destroy was resolved',
  RechargeChoiceAwaited: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    return `skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'} offers ${get<string>(ev, 'side') ?? '?'} a Recharge${card != null ? ` of ${labelCard(card, ctx.catalog)}` : ''}`
  },
  RechargeChoiceResolved: (ev) =>
    `${get<string>(ev, 'side') ?? '?'} resolved the Recharge offer in skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'}`,
  CardRecharged: (ev, ctx) => {
    const card = get<number>(ev, 'card')
    return `${get<string>(ev, 'side') ?? '?'} recharged ${card != null ? labelCard(card, ctx.catalog) : 'a card'} in skirmish ${get<number>(ev, 'skirmishIndex') ?? '?'}`
  },
  UnitMindControlled: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    return `${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} is now controlled by ${who(ctx, get<string>(ev, 'newController') ?? '?')}`
  },
  WorkersDestroyedOnResourceCard: (ev, ctx) => {
    const card = get<ResourceCardId>(ev, 'card')
    return `${possName(ctx, get<string>(ev, 'player') ?? '?')} workers on ${card ? labelResourceCard(card, ctx.catalog) : 'a resource card'} were destroyed`
  },
  InstallationSwapOfferAwaited: (ev) =>
    `Infest Command Center offered to ${get<string>(ev, 'holder') ?? '?'}`,
  InstallationSwapOfferResolved: (ev) =>
    `${get<string>(ev, 'holder') ?? '?'} resolved the Infest Command Center offer`,
  InstallationSwapUsed: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} used Infest Command Center in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`,

  // ── Brood War: heroes & Stage II Leadership cards (engine BW10) ─────────────
  HeroPlacementPending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} must place the hero from ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)}`,
  HeroPlaced: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    const destroyed = get<UnitId>(ev, 'destroyedForFigure')
    const tail = destroyed ? `, destroying ${labelUnit(destroyed, ctx.catalog)} to free the figure` : ''
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} placed ${unit ? labelUnit(unit, ctx.catalog) : 'a hero'} in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}${tail}`
  },
  // A "may" that turned out to be impossible — the engine says so explicitly rather than silently
  // skipping, because a player owed a placement that never happened would otherwise look like a bug.
  HeroPlacementImpossible: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'player') ?? '?')} hero from ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} could not be placed`,
  HeroRespawnChoiceOpened: (ev) =>
    `hero respawn offered to ${arr<string>(ev, 'pending').join(', ') || 'nobody'}`,
  // `destroyedForFigure` is reported for the same reason `HeroPlaced` reports it: `HERO-BW-050`'s
  // fallback costs a unit off the board, and a line that hid it would describe a free respawn.
  HeroRespawned: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    const destroyed = get<UnitId>(ev, 'destroyedForFigure')
    const tail = destroyed ? `, destroying ${labelUnit(destroyed, ctx.catalog)} to free the figure` : ''
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} respawned ${unit ? labelUnit(unit, ctx.catalog) : `${poss(ctx, get<string>(ev, 'player') ?? '?')} hero`} in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}${tail}`
  },
  HeroRespawnDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} declined the hero respawn`,
  HeroRetaliationPending: (ev, ctx) => {
    const hero = get<UnitId>(ev, 'hero')
    return `${possName(ctx, get<string>(ev, 'player') ?? '?')} ${hero ? labelUnit(hero, ctx.catalog) : 'hero'} may retaliate on ${pname(ctx, get<string>(ev, 'planet') ?? '?')}`
  },
  HeroRetaliationTargetDestroyed: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'player') ?? '?')} hero retaliation destroyed ${describeHeroRetaliationTarget(ctx, get(ev, 'target'))}`,
  HeroRetaliationDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} declined the hero retaliation`,
  HeroRetaliationImpossible: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'player') ?? '?')} hero had nothing to retaliate against on ${pname(ctx, get<string>(ev, 'planet') ?? '?')}`,
  HeroBattleWideBonusGranted: (ev, ctx) => {
    const hero = get<UnitId>(ev, 'hero')
    return `${hero ? labelUnit(hero, ctx.catalog) : 'a hero'} granted ${get<string>(ev, 'side') ?? '?'} ${describeBattleWideBonus(get(ev, 'bonus'))}`
  },
  FreeHeroResearchPending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} may research a Technology for free (hero)`,
  FreeHeroResearchDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} declined the free hero research`,
  TechnologyGrantedByHeroGain: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} gained ${get<string>(ev, 'techName') ?? 'a technology'} for free (hero) → ${get<string>(ev, 'destination') ?? '?'}`,
  CombatDeckSearchPending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} must search ${poss(ctx, get<string>(ev, 'player') ?? '?')} Combat deck`,
  // `card` is present only in the searcher's own feed (the draw pile is otherwise hidden even
  // from its owner); `found` says whether the search succeeded for everyone else.
  // ⚠ The card taken is `found`, NOT `card` — `card` is the Leadership card that granted the
  // search (`engine.event.Event.CombatCardSearchedByHero`). `found` is blanked for every viewer
  // but the searcher, an ordinary hidden-hand fact, so branch on its PRESENCE.
  CombatCardSearchedByHero: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const found = get<number>(ev, 'found')
    const drawPile = get<number>(ev, 'combatCardDrawPileSize')
    const tail = ` (draw pile: ${drawPile ?? '?'}, reshuffled)`
    if (found == null) return `${who(ctx, player)} searched ${poss(ctx, player)} Combat deck${tail}`
    return `${who(ctx, player)} searched out ${labelCard(found, ctx.catalog)}${tail}`
  },

  // ── Brood War: the remaining Stage II Leadership cards (engine BW10.11-BW10.13) ──
  // Redacted to `(owner)`: the engine flattens the `OrderId` away. The unpaid `WorkersBuilt` /
  // `TransportBuilt` that always follows names what was built.
  FreeBuildClaimed: (ev, ctx) =>
    `${who(ctx, actorOf(ev))} claimed the free worker or transport (Make Do With Little)`,
  // Informational: the debt is derived live, and the Regrouping cascade holds at Step 5 until paid.
  ConquestPointTokenPlacementPending: (ev, ctx) => {
    const tokens = get<number>(ev, 'tokens') ?? '?'
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} must place ${tokens} special conquest-point token(s) (${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)})`
  },
  ConquestPointTokenPlaced: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} placed a special conquest-point token in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))} — it now provides 1 extra conquest point`,
  // The phase is paused on this roster (`ExecutionPhaseBegan` waits), so say who it waits on.
  OrderStackRotationChoicesOpened: (ev) =>
    `planning is closing — ${arr<string>(ev, 'pendingOrderStackRotationChoices').join(', ') || 'nobody'} may rotate an order stack (Khala Devotee)`,
  OrderStackRotated: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} moved the bottom order token on ${pname(ctx, get<string>(ev, 'planet') ?? '?')} to the top of its stack`,
  OrderStackRotationDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} declined the order-stack rotation`,

  // ── Brood War: Stage III Leadership cards (engine BW11) ─────────────────────
  // `effect` is `ArmedLeadershipEffect(window, planets)`; both are public.
  LeadershipCardArmed: (ev, ctx) => {
    const effect = get<{ window?: string; planets?: string[] }>(ev, 'effect')
    const window =
      effect?.window === 'NEXT_PLANNING_PHASE'
        ? 'the next Planning phase'
        : effect?.window === 'NEXT_ACTION_PHASE'
          ? 'the next Action phase'
          : 'a later phase'
    const planets = (effect?.planets ?? []).map((p) => pname(ctx, p))
    const where = planets.length > 0 ? ` on ${planets.join(', ')}` : ''
    return `${possName(ctx, get<string>(ev, 'player') ?? '?')} ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} is armed for ${window}${where}`
  },
  // `expired` is a `Map<PlayerId, Set<LeadershipCardId>>` → `[{key, value: [...]}]` on the wire.
  ArmedLeadershipCardsExpired: (ev, ctx) => {
    const expired = arr<{ key?: string; value?: LeadershipCardIdJson[] }>(ev, 'expired')
    const parts = expired.map(
      (e) => `${possName(ctx, e.key ?? '?')} ${(e.value ?? []).map((c) => labelLeadershipCard(c, ctx.catalog)).join(', ') || 'cards'}`,
    )
    return `armed Leadership effects expired: ${parts.join('; ') || 'none'}`
  },
  OrderExecutedAsSpecialByLeadershipCard: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    const asType = get<string>(ev, 'asType') ?? '?'
    return `${order ? labelOrder(order) : 'an order'} executes as a special ${asType} order (${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)})`
  },
  // Teeming Spawn's Build order has no token — its synthetic `OrderId` carries index -1, so name
  // the owner rather than print a nonsense order index.
  LeadershipBuildOrderFinished: (ev, ctx) => {
    const order = get<OrderId>(ev, 'order')
    return `${possName(ctx, order?.owner ?? '?')} Leadership-card Build order finished`
  },
  ConquestPointsLost: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} lost ${get<number>(ev, 'amount') ?? 0} conquest point(s)`,
  // `buildingLevels` is a `Map<BuildingType, Integer>` → `[{key, value}]`.
  BuildingsGrantedByLeadershipCard: (ev, ctx) => {
    const levels = arr<{ key?: string; value?: number }>(ev, 'buildingLevels')
    const list = levels.map((e) => `${e.key ?? '?'} ${e.value ?? '?'}`).join(', ')
    return `${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} raised ${possName(ctx, get<string>(ev, 'player') ?? '?')} buildings${list ? ` to ${list}` : ''}`
  },
  FreeUnitPlacementPending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} may place ${get<number>(ev, 'remaining') ?? '?'} free unit(s) (${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)})`,
  FreeLeadershipUnitPlaced: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'unit')
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} placed a free ${unit ? labelUnit(unit, ctx.catalog) : 'unit'} in ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`
  },
  FreeUnitPlacementEnded: (ev, ctx) => {
    const unplaced = get<number>(ev, 'unplaced') ?? 0
    const tail = unplaced > 0 ? ` — ${unplaced} forfeited (no legal area left)` : ''
    return `${possName(ctx, get<string>(ev, 'player') ?? '?')} free unit placement ended${tail}`
  },
  PsiDisruptorPlanetChoicePending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} must choose a planet for the Psi-Disruptor`,
  PsiDisruptorImpossible: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'player') ?? '?')} Psi-Disruptor had no planet to target (no unit on the board)`,
  PsiDisruptorPlanetChosen: (ev, ctx) => {
    const queue = arr<string>(ev, 'retreatQueue')
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} aimed the Psi-Disruptor at ${pname(ctx, get<string>(ev, 'planet') ?? '?')} — ${queue.length > 0 ? `${queue.join(', ')} must retreat` : 'no opponent is there'}`
  },
  PsiDisruptorRetreatResolved: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'player') ?? '?')} Psi-Disruptor retreat is done`,
  PsiDisruptorResolved: () => 'the Psi-Disruptor is fully resolved',
  LeadershipCardResolutionPending: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} must resolve ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)}`,
  LeadershipCardDecisionLapsed: (ev, ctx) =>
    `${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} has no effect: ${who(ctx, get<string>(ev, 'player') ?? '?')} had no legal choice left`,
  TransportImmunityGranted: (ev, ctx) =>
    `${possName(ctx, get<string>(ev, 'player') ?? '?')} transports can't be destroyed for ${get<number>(ev, 'regroupingPhasesLeft') ?? '?'} Regrouping phase(s) (${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)})`,
  TransportImmunityCountedDown: (ev, ctx) => {
    const left = get<number>(ev, 'regroupingPhasesLeft') ?? 0
    const owner = possName(ctx, get<string>(ev, 'player') ?? '?')
    return left > 0
      ? `${owner} transport immunity: ${left} Regrouping phase(s) left`
      : `${owner} transport immunity has ended`
  },
  // `transportRoutes` is a `Map<TransportId, RouteId>` → `[{key, value}]`.
  TransportsPlacedByLeadershipCard: (ev, ctx) => {
    const routes = arr<{ value: number }>(ev, 'transportRoutes')
    const routeList = routes.map((e) => `r${e.value}`).join(', ')
    return `${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} placed ${routes.length} transport(s) for ${who(ctx, get<string>(ev, 'player') ?? '?')}${routeList ? ` (${routeList})` : ''}`
  },
  // The destruction itself is the `UnitDestroyed` events around this one.
  UltimateSacrificeResolved: (ev, ctx) => {
    const unit = get<UnitId>(ev, 'sacrificed')
    return `${who(ctx, get<string>(ev, 'player') ?? '?')} sacrificed ${unit ? labelUnit(unit, ctx.catalog) : 'a unit'} to wipe ${areaText(ctx, get(ev, 'planet'), get(ev, 'areaIndex'))}`
  },
  VictoryChecksSkippedByLeadershipCard: (ev, ctx) =>
    `${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)} skips this Regrouping phase's victory checks`,
  DoubleOrderPlacementGranted: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} may place two orders per turn this Planning phase (${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)})`,
  BonusOrderPlacementDeclined: (ev, ctx) =>
    `${who(ctx, get<string>(ev, 'player') ?? '?')} skipped a bonus order placement`,

  // ── Brood War Event cards (engine BW11) ─────────────────────────────────────
  DesperateMeasuresUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const order = get<OrderId>(ev, 'order')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${who(ctx, player)} used ${cardLabel} to execute ${order ? labelOrder(order) : 'a gold order'} outside ${poss(ctx, player)} Special Order Pool`
  },
  // Subtle Planning: the holder steps out of the open Leadership roster and chooses after the
  // others reveal — a second `LeadershipChoiceOpened` re-opens it for him alone.
  SubtlePlanningUsed: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const card = get<number>(ev, 'card')
    const cardLabel = card != null ? labelEventCard(card, ctx.catalog) : 'an Event card'
    return `${who(ctx, player)} discarded ${cardLabel} — ${poss(ctx, player)} Leadership choice waits until everyone else has revealed`
  },
  // Inspiring Leadership: the executed card's own resolution events (hero/installation/token
  // placement, …) follow this one, so the line only names the card and whether it stays in play.
  UnusedLeadershipCardExecuted: (ev, ctx) => {
    const player = get<string>(ev, 'player') ?? '?'
    const eventCard = get<number>(ev, 'eventCard')
    const eventLabel = eventCard != null ? labelEventCard(eventCard, ctx.catalog) : 'an Event card'
    const kept = get<boolean>(ev, 'keptInPlayArea') === true ? ' (stays in play)' : ''
    return `${who(ctx, player)} used ${eventLabel} to execute ${labelLeadershipCard(get<LeadershipCardIdJson>(ev, 'card'), ctx.catalog)}${kept}`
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
