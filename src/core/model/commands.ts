// The full inbound Command union — all 48 variants, field-for-field from
// rulesEngine/docs/api-reference.md §3, in wire form (`@type` discriminator, `player` first,
// payment maps as `{key, value}[]`, Optionals as value-or-null).

import type {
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
import type { CombatCardSlot, Faction, ModuleType, OrderType, Race, Side } from './enums.js'

export type PaymentWire = MapEntry<ResourceCardId, number>[]

export interface Attachment {
  existingPlanet: PlanetId
  existingSide: Side
  newPlanetPrintedSide: Side
}

export type Upgrade =
  | { '@kind': 'Building'; id: string }
  | { '@kind': 'Module'; id: { race: Race; type: ModuleType } }

interface Base<T extends string> {
  '@type': T
  player: PlayerId
}

// ── Setup ────────────────────────────────────────────────────────────────────
export interface ChooseFaction extends Base<'ChooseFaction'> {
  faction: Faction
}
export interface PlacePlanet extends Base<'PlacePlanet'> {
  planet: PlanetId
  attachment: Attachment | null
}
export interface PlaceBase extends Base<'PlaceBase'> {
  planet: PlanetId
  areaIndex: number
}
export type DeclineBasePlacement = Base<'DeclineBasePlacement'>
export interface PlaceZAxisRoute extends Base<'PlaceZAxisRoute'> {
  majorEnd: RouteEndpoint
  minorEnd: RouteEndpoint
}
export interface PlaceStartingForces extends Base<'PlaceStartingForces'> {
  unitAreaIndexes: number[]
  transportRoute: RouteId
}

// ── Planning ─────────────────────────────────────────────────────────────────
export interface PlaceOrder extends Base<'PlaceOrder'> {
  type: OrderType
  planet: PlanetId
}

// ── Execution reveal/resolve ─────────────────────────────────────────────────
export interface RevealOrder extends Base<'RevealOrder'> {
  order: OrderId
}
export interface ExecuteOrder extends Base<'ExecuteOrder'> {
  order: OrderId
}
export interface TakeEventCardOption extends Base<'TakeEventCardOption'> {
  order: OrderId
}

// ── Build order sub-steps ────────────────────────────────────────────────────
export interface PassBuildStep extends Base<'PassBuildStep'> {
  order: OrderId
}
export interface BuildWorkers extends Base<'BuildWorkers'> {
  order: OrderId
  count: number
  payment: PaymentWire
}
export interface BuildTransport extends Base<'BuildTransport'> {
  order: OrderId
  route: RouteId
  payment: PaymentWire
}
export interface BuildUnit extends Base<'BuildUnit'> {
  order: OrderId
  unit: string
  areaIndex: number
  payment: PaymentWire
  destroys: UnitId[]
}
export interface BuildBase extends Base<'BuildBase'> {
  order: OrderId
  areaIndex: number
  payment: PaymentWire
}
export interface PurchaseBuildingOrModule extends Base<'PurchaseBuildingOrModule'> {
  order: OrderId
  upgrade: Upgrade
  payment: PaymentWire
}

// ── Mobilize ─────────────────────────────────────────────────────────────────
export interface MoveUnit extends Base<'MoveUnit'> {
  order: OrderId
  unit: UnitId
  destAreaIndex: number
}
export interface TransportUnit extends Base<'TransportUnit'> {
  order: OrderId
  unit: UnitId
  route: RouteId
  destAreaIndex: number
}
export interface LiftBase extends Base<'LiftBase'> {
  order: OrderId
  base: BaseId
  destAreaIndex: number
}
export interface PassMobilizeStep extends Base<'PassMobilizeStep'> {
  order: OrderId
}

// ── Voluntary destruction ────────────────────────────────────────────────────
export interface DestroyUnit extends Base<'DestroyUnit'> {
  unit: UnitId
}
export interface DestroyBase extends Base<'DestroyBase'> {
  base: BaseId
}
export interface DestroyTransport extends Base<'DestroyTransport'> {
  transport: TransportId
}

// ── Regrouping steps 8–9 ─────────────────────────────────────────────────────
export interface PlayEventCard extends Base<'PlayEventCard'> {
  card: EventCardId
}
export type DeclineEventCards = Base<'DeclineEventCards'>
export interface DiscardCombatCards extends Base<'DiscardCombatCards'> {
  cards: CardId[]
}

// ── Combat ───────────────────────────────────────────────────────────────────
export interface PairSkirmish extends Base<'PairSkirmish'> {
  order: OrderId
  attackerUnit: UnitId
  defenderUnit: UnitId
}
export interface UnpairSkirmish extends Base<'UnpairSkirmish'> {
  order: OrderId
  skirmishIndex: number
}
export interface ConfirmArrangement extends Base<'ConfirmArrangement'> {
  order: OrderId
}
export interface AssignSupport extends Base<'AssignSupport'> {
  order: OrderId
  supportingUnit: UnitId
  skirmishIndex: number
}
export interface UnassignSupport extends Base<'UnassignSupport'> {
  order: OrderId
  supportingUnit: UnitId
}
export interface ConfirmSupport extends Base<'ConfirmSupport'> {
  order: OrderId
}
export interface PlaceStandardCard extends Base<'PlaceStandardCard'> {
  order: OrderId
  skirmishIndex: number
  card: CardId
}
export interface PlaceReinforcementCard extends Base<'PlaceReinforcementCard'> {
  order: OrderId
  skirmishIndex: number
  card: CardId
}
export interface PlaceCombatCardFromDeck extends Base<'PlaceCombatCardFromDeck'> {
  order: OrderId
  skirmishIndex: number
}
export interface UnplaceCombatCard extends Base<'UnplaceCombatCard'> {
  order: OrderId
  skirmishIndex: number
  slot: CombatCardSlot
}
export interface ConfirmCardPlacement extends Base<'ConfirmCardPlacement'> {
  order: OrderId
}
export interface ResolveSkirmish extends Base<'ResolveSkirmish'> {
  order: OrderId
  skirmishIndex: number
}
export interface ChooseSkirmishTarget extends Base<'ChooseSkirmishTarget'> {
  order: OrderId
  skirmishIndex: number
  target: UnitId
}
export interface Retreat extends Base<'Retreat'> {
  order: OrderId
  units: UnitId[]
  route: RouteId | null
  destAreaIndex: number
}

// ── Combat — Step 2 start-of-battle abilities, Step 7 pending decisions, Step 8 splash (M9) ──
export interface PassStartOfBattleAbilities extends Base<'PassStartOfBattleAbilities'> {
  order: OrderId
}
export interface UseStartOfBattleAbility extends Base<'UseStartOfBattleAbility'> {
  order: OrderId
  ability: CardId
  payment: PaymentWire
}
export interface UseConsume extends Base<'UseConsume'> {
  order: OrderId
  ability: CardId
  unitToDestroy: UnitId | null
}
export interface WithdrawCloakedUnit extends Base<'WithdrawCloakedUnit'> {
  order: OrderId
  skirmishIndex: number
  destAreaIndex: number
}
export interface DeclineCloakWithdrawal extends Base<'DeclineCloakWithdrawal'> {
  order: OrderId
  skirmishIndex: number
}
export interface ChooseEndOfDestroyUnitsCasualty extends Base<'ChooseEndOfDestroyUnitsCasualty'> {
  order: OrderId
  skirmishIndex: number
  target: UnitId
}
export interface UseRecall extends Base<'UseRecall'> {
  order: OrderId
  unit: UnitId
  destAreaIndex: number
}
export interface ChooseSplashCasualty extends Base<'ChooseSplashCasualty'> {
  order: OrderId
  target: UnitId
}

export type Command =
  | ChooseFaction
  | PlacePlanet
  | PlaceBase
  | DeclineBasePlacement
  | PlaceZAxisRoute
  | PlaceStartingForces
  | PlaceOrder
  | RevealOrder
  | ExecuteOrder
  | TakeEventCardOption
  | PassBuildStep
  | BuildWorkers
  | BuildTransport
  | BuildUnit
  | BuildBase
  | PurchaseBuildingOrModule
  | MoveUnit
  | TransportUnit
  | LiftBase
  | PassMobilizeStep
  | DestroyUnit
  | DestroyBase
  | DestroyTransport
  | PlayEventCard
  | DeclineEventCards
  | DiscardCombatCards
  | PairSkirmish
  | UnpairSkirmish
  | ConfirmArrangement
  | AssignSupport
  | UnassignSupport
  | ConfirmSupport
  | PlaceStandardCard
  | PlaceReinforcementCard
  | PlaceCombatCardFromDeck
  | UnplaceCombatCard
  | ConfirmCardPlacement
  | ResolveSkirmish
  | ChooseSkirmishTarget
  | Retreat
  | PassStartOfBattleAbilities
  | UseStartOfBattleAbility
  | UseConsume
  | WithdrawCloakedUnit
  | DeclineCloakWithdrawal
  | ChooseEndOfDestroyUnitsCasualty
  | UseRecall
  | ChooseSplashCasualty

export type CommandType = Command['@type']
