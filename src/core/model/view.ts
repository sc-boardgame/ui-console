// PlayerView + the embedded redacted GameState, typed to the depth the console renders
// (rulesEngine/docs/api-reference.md §7–8). Wire PMaps arrive as `{key, value}[]` arrays.

import type {
  AreaResourceCardId,
  BaseId,
  CardId,
  EventCardId,
  MapEntry,
  OrderId,
  PlanetId,
  PlayerId,
  ResourceCardId,
  RouteEndpoint,
  RouteId,
  TransportId,
  UnitId,
} from './ids.js'
import type {
  BattleSide,
  BattleStep,
  BuildStep,
  BuildingType,
  Depletion,
  Faction,
  ModuleType,
  Phase,
  RegroupingStep,
  ResearchStep,
  SetupStep,
} from './enums.js'

export interface Ruleset {
  broodWar: boolean
  variants: string[]
}

export interface GameStatus {
  round: number
  phase: Phase
  currentPlayer: PlayerId | null
}

export interface Meta {
  gameId: string
  players: PlayerId[]
  ruleset: Ruleset
}

// ── Flow & frames ────────────────────────────────────────────────────────────

export interface PendingBaseDecision {
  player: PlayerId
  planet: PlanetId
}

export interface SetupFrame {
  '@kind': 'SetupFrame'
  step: SetupStep
  pendingBaseDecision: PendingBaseDecision | null
  pendingZAxisRoutePlacement: PlayerId[]
}

export interface PlanningFrame {
  '@kind': 'PlanningFrame'
  pending: PlayerId[]
  /** M11.6: seating-order roster of players holding an active Preemptive Action card at
   *  Planning-Phase open. */
  pendingPreemptiveActionChoices: PlayerId[]
  /** M11.6: mirror-image roster, populated once `pending` empties (the round's last ordinary
   *  order placement) — players holding an active Unexpected Action card. */
  pendingUnexpectedActionChoices: PlayerId[]
}

export interface ExecutionFrame {
  '@kind': 'ExecutionFrame'
  current: PlayerId
  revealed: OrderId | null
}

export interface BuildFrame {
  '@kind': 'BuildFrame'
  step: BuildStep
  order: OrderId
  planet: PlanetId
  unitsBuilt: number
  baseBuilt: boolean
  buildingPurchased: boolean
  modulePurchased: boolean
  /** M10.4 (`SPO-BG-060`): whether this special order's one-resource discount was already
   *  claimed — always `false` for an ordinary (non-special) order. */
  specialDiscountUsed: boolean
}

/**
 * A Research order's own sub-frame (M10.2, opened by a Research `Order` the same way a `BuildFrame`
 * opens for a Build order) — `engine.state.Frame.ResearchFrame`. `step` starts at `COMBAT_CARDS`;
 * `purchasedCombatDeckCards` (only populated for a special order) is the `CardId`s a technology
 * purchase this order routed to the Combat deck, read by `ChooseSpecialResearchCapability`'s own
 * `TECH_CARD_TO_HAND` option.
 */
export interface ResearchFrame {
  '@kind': 'ResearchFrame'
  order: OrderId
  planet: PlanetId
  step: ResearchStep
  purchasedCombatDeckCards: CardId[]
}

/**
 * `recallUsed` (M9.5, `KEY-BG-130`): whether `Command.UseRecall` has already fired this
 * Mobilize order — Recall is usable at most once per order (`engine.state.Frame.MobilizeFrame`).
 */
export interface MobilizeFrame {
  '@kind': 'MobilizeFrame'
  order: OrderId
  planet: PlanetId
  recallUsed: boolean
}

/**
 * `engine.state.Frame.RegroupingFrame` — given a real shape in iteration 5 (was previously an
 * index-signature escape hatch, `{ step?: RegroupingStep; [field: string]: unknown }`, that hid
 * `owesDiscard`/`pendingStrategyChoices` behind `unknown` reads). `pendingStrategyChoices` (M11.2):
 * seating-order roster of players holding an Industrial/Progressive/Specialized Strategy card,
 * computed once at Regrouping-Phase-open.
 */
export interface RegroupingFrame {
  '@kind': 'RegroupingFrame'
  step: RegroupingStep
  owesDiscard: PlayerId[]
  pendingStrategyChoices: PlayerId[]
}

/**
 * `engine.state.Skirmish.CardPlacement`. `faceUp`: whether *this side's own placement in this
 * skirmish* was forced face-up at placement time — Advanced Reconnaissance's whole-battle grant
 * or Parasite's own per-skirmish one. A persisted fact set the moment the placement event carries
 * it, not a derived "has this card since been revealed" flag: resolution reveals cards through a
 * different mechanism entirely and never sets this. (Compare `BattleFrame.mustPlayCardsFirstFaceUp`,
 * which names the *battle-wide* forced side rather than recording it per placement.)
 */
export interface CardPlacement {
  standard: CardId | null
  reinforcement: CardId | null
  standardFromDeck: boolean
  faceUp: boolean
}

/**
 * `splashTriggeredBy` (M9.7, `KEY-BG-150`/`KEY-BG-220`): which sides destroyed (or attempted,
 * via a declined/withdrawn Cloaking check) at least one opposing unit in this skirmish's own
 * Destroy Units step — `engine.state.Skirmish.splashTriggeredBy`.
 */
export interface Skirmish {
  attackerUnit: UnitId
  defenderUnit: UnitId
  supportingUnits: UnitId[]
  attackerCards: CardPlacement
  defenderCards: CardPlacement
  splashTriggeredBy: BattleSide[]
}

/**
 * `engine.state.PendingBattleDecision`'s two wire variants (`@kind`-tagged), consolidating what
 * M8.5 through M9.4 shipped as five separate `Frame.BattleFrame` fields into one
 * `Optional<PendingBattleDecision>` (see the engine's own M9 "Standalone fixes" for the
 * consolidation's history). Only one is ever open at a time.
 */
export interface PendingSkirmishResolution {
  '@kind': 'SkirmishResolution'
  skirmishIndex: number
  /** `KEY-BG-050` (M9.3): sides whose canceled standard card still needs a replacement. */
  awaitingCancelReplacement: BattleSide[]
  /** `GVF-BG-040` (M8.5): sides that still owe `Command.ChooseSkirmishTarget`. */
  awaitingTargetChoice: BattleSide[]
  /** `KEY-BG-020` (M9.4): per side, the cloaked-and-undetected unit up for withdrawal. */
  awaitingCloakWithdrawal: MapEntry<BattleSide, UnitId>[]
  /** `BTL-BG-210` (M9.3): the side whose Spawn-Broodling-style ability owes a forced casualty from the opponent. */
  awaitingEndOfDestroyChoice: BattleSide | null
}

export interface PendingRetreat {
  '@kind': 'Retreat'
  side: BattleSide
  requiredCount: number
}

export type PendingBattleDecision = PendingSkirmishResolution | PendingRetreat

/**
 * `engine.state.TriggeredSplash`'s two wire variants (`@kind`-tagged): a triggered `Ability.
 * Splash` card (`CardTriggered`, looked up by id at resolution time) or Nuke's own cardless
 * extra-casualty obligation (`ExtraCasualty`), M9.7's `KEY-BG-140`/`170`.
 */
export type TriggeredSplash =
  | { '@kind': 'CardTriggered'; side: BattleSide; card: CardId }
  | { '@kind': 'ExtraCasualty'; side: BattleSide }

/**
 * `engine.state.AdaptiveStrategyDraw` (M11.2): the two Combat-card candidates
 * `Command.UseAdaptiveStrategy` drew, awaiting `Command.ChooseAdaptiveStrategyCard` to name which
 * is actually played in the skirmish at `skirmishIndex`.
 */
export interface AdaptiveStrategyDraw {
  side: BattleSide
  skirmishIndex: number
  candidateA: CardId
  candidateB: CardId
}

/**
 * `pending` (M9, consolidated): the one player decision this battle is genuinely paused on, if
 * any — see {@link PendingBattleDecision}. `battleWideDetector` (M9.5, `BTL-BG-030`): sides that
 * have triggered a whole-battle Detector grant (Observers/Scanner Sweep), persisting across
 * skirmishes unlike a Combat card's own skirmish-scoped grant. `triggeredSplash` (M9.7): every
 * splash-damage casualty obligation accumulated so far this battle, from trigger (Steps 4-7)
 * until Step 8 resolves it. `battleWideBonus` (M11.1): per-side whole-battle bonuses granted by an
 * Event card (Advanced Reconnaissance et al.) — the value is `Ability.GrantsBattleWideBonus`,
 * catalog-internal and left `unknown` here (render defensively; no exported-JSON confirmation of a
 * narrower shape). `mustPlayCardsFirstFaceUp` (M11.1): the side an Event card has constrained to
 * reveal combat cards face-up first, if any. `pendingAdaptiveDraw` (M11.2): starts `null`; set only
 * once a player uses Adaptive Strategy during Step 6, awaiting `ChooseAdaptiveStrategyCard`.
 */
export interface BattleFrame {
  '@kind': 'BattleFrame'
  step: BattleStep
  awaiting: BattleSide | null
  order: OrderId
  planet: PlanetId
  areaIndex: number
  attacker: PlayerId
  defender: PlayerId
  skirmishes: Skirmish[]
  pending: PendingBattleDecision | null
  battleWideDetector: BattleSide[]
  triggeredSplash: TriggeredSplash[]
  battleWideBonus: MapEntry<BattleSide, unknown>[]
  mustPlayCardsFirstFaceUp: BattleSide | null
  pendingAdaptiveDraw: AdaptiveStrategyDraw | null
}

export interface GameOverFrame {
  '@kind': 'GameOverFrame'
  kind: string
  winners: PlayerId[]
}

export type Frame =
  | SetupFrame
  | PlanningFrame
  | ExecutionFrame
  | BuildFrame
  | ResearchFrame
  | MobilizeFrame
  | RegroupingFrame
  | BattleFrame
  | GameOverFrame

export interface Flow {
  round: number
  firstPlayer: PlayerId
  turnOrder: PlayerId[]
  stack: Frame[]
}

// ── Entities ─────────────────────────────────────────────────────────────────

export interface WorkerPool {
  available: number
  unavailable: number
  working: MapEntry<ResourceCardId, number>[]
}

export interface Player {
  id: PlayerId
  faction: Faction
  conquestPoints: number
  workerPool: WorkerPool
  buildingLevels: MapEntry<BuildingType, number>[]
  moduleCounts: MapEntry<ModuleType, number>[]
  combatCardDrawPile: CardId[]
  hand: CardId[]
  discardPile: CardId[]
  technologyDeck: CardId[]
  playAreaTechnologies: CardId[]
  eliminated: boolean
}

export interface Unit {
  id: UnitId
  planet: PlanetId
  areaIndex: number
}

export interface Planet {
  id: PlanetId
  inPlayerHand: PlayerId | null
  depletion: Depletion[]
}

export interface BaseEntity {
  id: BaseId
  planet: PlanetId
  areaIndex: number
}

export interface Transport {
  id: TransportId
  route: RouteId
}

export type NavigationRoute =
  | { '@kind': 'NormalRoute'; id: RouteId; a: RouteEndpoint; b: RouteEndpoint }
  | { '@kind': 'ZAxisRoute'; id: RouteId; majorEnd: RouteEndpoint; minorEnd: RouteEndpoint }

export interface ResourceCard {
  id: AreaResourceCardId
  owner: PlayerId | null
}

export type EventCardLocation =
  | { '@kind': 'DrawnUnread'; player: PlayerId }
  | { '@kind': 'Revealed'; player: PlayerId }
  // Accelerated Progress's parking spot (rulesEngine cf028d6): drawn mid-resolution, already known
  // to `player` but not yet executed. Visibility is exactly `Revealed`'s — the engine strips it
  // from every other viewer's `PlayerView` — but it is NOT an ordinary held card: it can never be
  // declined and never played via `PlayEventCard`; only `ResolveDrawnEventCard` finishes it.
  | { '@kind': 'DrawnForImmediateExecution'; player: PlayerId }
  | { '@kind': 'InPlayArea'; player: PlayerId }
  | { '@kind': 'InCommonPlayArea' }
  | { '@kind': 'Discarded' }

export interface EventCardState {
  id: EventCardId
  location: EventCardLocation
}

export interface GameState {
  flow: Flow
  rng: unknown
  ruleset: Ruleset
  players: MapEntry<PlayerId, Player>[]
  planets: MapEntry<PlanetId, Planet>[]
  routes: MapEntry<RouteId, NavigationRoute>[]
  units: MapEntry<UnitId, Unit>[]
  orders: MapEntry<unknown, unknown>[]
  orderStacks: MapEntry<PlanetId, unknown[]>[]
  bases: MapEntry<BaseId, BaseEntity>[]
  transports: MapEntry<TransportId, Transport>[]
  resourceCards: MapEntry<AreaResourceCardId, ResourceCard>[]
  eventCards: MapEntry<EventCardId, EventCardState>[]
  eventDeck: EventCardId[]
}

export interface RedactedOrder {
  owner: PlayerId
}

export interface PlayerView {
  player: PlayerId
  state: GameState
  orderStacks: MapEntry<PlanetId, RedactedOrder[]>[]
  drawnEventCardCounts: MapEntry<PlayerId, number>[]
  handSizes: MapEntry<PlayerId, number>[]
  /** Opaque per-player combat-deck draw-pile sizes — the "count, not identity" replacement for
   *  the redacted `Player.combatCardDrawPile` (mirrors engine `PlayerView.combatCardDrawPileSizes`). */
  combatCardDrawPileSizes: MapEntry<PlayerId, number>[]
  /** Opaque per-player technology-deck sizes (mirrors engine `PlayerView.technologyDeckSizes`). */
  technologyDeckSizes: MapEntry<PlayerId, number>[]
  eventDeckSize: number
}

// `Flow.stack`'s ordering convention (rulesEngine/docs/api-reference.md §8.2, the `Flow` record):
// "`stack`'s head is the frame currently being resolved" — i.e. element 0 is the innermost,
// currently-active frame, and later elements are the frames it's nested inside (outermost last).
// This is the OPPOSITE convention from `GameState.orderStacks` (§8.1): there, list order IS
// physical stack order, bottom→top, so the LAST element is the top/current one. Two stacks in
// the same doc, two different conventions — do not let one anchor your intuition for the other.
//
// A single-frame `flow.stack` (head === tail) hides this distinction completely, which is exactly
// how a head/tail mix-up here previously went unnoticed until a nested frame (e.g. a `BuildFrame`
// opened inside an `ExecutionFrame`) was on the wire.

/**
 * The frame currently being resolved — the HEAD of `flow.stack`, not the last element (see the
 * ordering note above `topFrame`/`findFrame`). For a nested stack like `[BuildFrame,
 * ExecutionFrame]`, this returns the `BuildFrame`: it's the innermost frame actually awaiting a
 * command, even though the `ExecutionFrame` beneath it also remains open.
 */
export function topFrame(view: PlayerView): Frame | undefined {
  const stack = view.state.flow.stack
  return stack.length > 0 ? stack[0] : undefined
}

/**
 * Find a frame by kind, topmost (innermost / currently-resolving) first — i.e. scanning from
 * `stack[0]` onward, per the head-is-current ordering documented above `topFrame`. Only matters
 * when a kind could appear more than once in the stack; for the common case of a frame kind that
 * is unique at any one time (e.g. `BattleFrame`, `SetupFrame`), scan direction doesn't change the
 * result — but get it right anyway, since "topmost first" is the documented contract.
 */
export function findFrame<K extends Frame['@kind']>(
  view: PlayerView,
  kind: K,
): Extract<Frame, { '@kind': K }> | undefined {
  const stack = view.state.flow.stack
  for (let i = 0; i < stack.length; i++) {
    if (stack[i]!['@kind'] === kind) return stack[i] as Extract<Frame, { '@kind': K }>
  }
  return undefined
}
