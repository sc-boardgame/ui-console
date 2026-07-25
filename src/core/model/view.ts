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
}

export interface MobilizeFrame {
  '@kind': 'MobilizeFrame'
  order: OrderId
  planet: PlanetId
}

export interface RegroupingFrame {
  '@kind': 'RegroupingFrame'
  step?: RegroupingStep
  [field: string]: unknown
}

export interface CardPlacement {
  standard: CardId | null
  reinforcement: CardId | null
  standardFromDeck: boolean
}

export interface Skirmish {
  attackerUnit: UnitId
  defenderUnit: UnitId
  supportingUnits: UnitId[]
  attackerCards: CardPlacement
  defenderCards: CardPlacement
}

export interface PendingSkirmishResolution {
  skirmishIndex: number
  awaitingChoice: BattleSide[]
}

export interface PendingRetreat {
  side: BattleSide
  requiredCount: number
}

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
  pendingResolution: PendingSkirmishResolution | null
  pendingRetreat: PendingRetreat | null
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
  controller: PlayerId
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

/** The frame currently being resolved (top of stack = last element? see note). */
export function topFrame(view: PlayerView): Frame | undefined {
  const stack = view.state.flow.stack
  return stack.length > 0 ? stack[stack.length - 1] : undefined
}

/** The bottom-most phase frame determines the phase; find a frame by kind, topmost first. */
export function findFrame<K extends Frame['@kind']>(
  view: PlayerView,
  kind: K,
): Extract<Frame, { '@kind': K }> | undefined {
  const stack = view.state.flow.stack
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i]!['@kind'] === kind) return stack[i] as Extract<Frame, { '@kind': K }>
  }
  return undefined
}
