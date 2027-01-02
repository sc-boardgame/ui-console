// The full inbound Command union — all 117 variants, field-for-field from
// rulesEngine/docs/api-reference.md §3, in wire form (`@type` discriminator, `player` first,
// payment maps as `{key, value}[]`, Optionals as value-or-null).

import type {
  AreaResourceCardId,
  BaseId,
  CardId,
  EventCardId,
  GuardTokenId,
  InstallationId,
  LeadershipCardId,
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
  CombatCardSlot,
  Faction,
  ModuleType,
  ScenarioItem,
  OrderType,
  Race,
  ResourceType,
  Side,
  SpecialResearchCapability,
} from './enums.js'

/**
 * `engine.command.Payment` (engine `c4e7869`, BW2) — **breaking**, and the only breaking wire
 * change in the whole Brood War catch-up.
 *
 * Every purchase command used to carry the bare worker-to-Resource-card assignment as its
 * `payment` field: a `Map<ResourceCardId, Integer>`, i.e. a `MapEntry<ResourceCardId, number>[]`
 * on the wire. The engine wrapped that map in a record pairing it with a second one, `tokens`,
 * counting mineral/gas resource tokens to discard alongside the workers — each token shaving one
 * resource of its type off the cost before the remainder is paid by workers (`RES-BW-105`).
 *
 * `Payment` is a plain record, **not** a sealed variant, so it carries no `@kind`: it is an object
 * with exactly two keys, each an ordinary wire map. Under the base ruleset `tokens` is always
 * `[]` — but never omitted, per the codec's stable-shape convention.
 *
 * Migration note for readers of this type: `payment.workers` is the old `PaymentWire`. Everything
 * that used to build or read a bare array now goes through {@link workersOnly} / `.workers`, and
 * the compiler finds every one of those sites for you.
 */
export interface PaymentWire {
  workers: WorkerAssignmentsWire
  tokens: ResourceTokensWire
}

/** The worker half of a payment: how many workers to assign from each Resource card. This is
 *  exactly what the whole `payment` field used to be before BW2. */
export type WorkerAssignmentsWire = MapEntry<ResourceCardId, number>[]

/** The resource-token half (`RES-BW-105`, Brood War): how many mineral/gas tokens to discard
 *  alongside the workers, each shaving one resource of the matching type off the cost before the
 *  remainder is paid the ordinary way. Empty for every base-game payment — nothing in the base game
 *  ever grants a token. */
export type ResourceTokensWire = MapEntry<ResourceType, number>[]

/** The base-game payment shape: a worker assignment and no resource tokens. */
export function workersOnly(workers: MapEntry<ResourceCardId, number>[]): PaymentWire {
  return { workers, tokens: [] }
}

/** The empty payment — no workers, no tokens. */
export const NO_PAYMENT: PaymentWire = { workers: [], tokens: [] }

/**
 * `engine.state.LeadershipCardResolution` — the extra choice a Leadership card's effect needs,
 * carried by {@link ChooseLeadershipCard} and validated eagerly at commit time. A nested sealed
 * union like {@link Upgrade}, but the first one on the inbound surface that is itself optional.
 */
export type LeadershipCardResolution =
  | {
      '@kind': 'SelectsStartingPlanetsAndReassignsFirstPlayer'
      /** Emperor Arcturus I (F15): the planets this player picks instead of drawing them. */
      chosenPlanets: PlanetId[] | null
      newFirstPlayer: PlayerId | null
    }
  | { '@kind': 'GrantsResourceTokensChoice'; tokens: MapEntry<ResourceType, number>[] }
  /** The Swarm Flies (BW11): the enemy transports to destroy at reveal, at most one per route.
   *  The empty set is legal and destroys nothing. */
  | { '@kind': 'DestroysTransports'; transports: TransportId[] }
  /** Teeming Spawn / Subtle Influence (BW11): the planet the card's effect targets. */
  | { '@kind': 'ChoosesPlanet'; planet: PlanetId }

/**
 * `engine.state.HeroRetaliationTarget` (BW10.5, Gantrithor's on-destruction trigger) — what the
 * dying hero takes with it. Three branches over three different id kinds.
 */
export type HeroRetaliationTarget =
  | { '@kind': 'DestroyUnit'; unit: UnitId }
  | { '@kind': 'DestroyBase'; base: BaseId }
  | { '@kind': 'DestroyInstallation'; installation: InstallationId }

/**
 * `engine.command.CollateralDamageChoice` (BW8.3, `KEY-BW-240`). All three branches are
 * component-less, so each encodes as an object carrying nothing but its `@kind` — the same
 * degenerate case `EventCardResolution.GainConquestPointChoice` already established.
 */
export type CollateralDamageChoice =
  | { '@kind': 'DestroyBase' }
  | { '@kind': 'DestroyInstallation' }
  | { '@kind': 'DestroyAllWorkers' }

/**
 * `Command.PlacePlanet.Attachment` — the one nested record on the inbound wire whose component
 * names have already drifted once.
 *
 * Engine commit `b7d2bc8` ("PlacePlanet.Attachment's existing-planet side now printed, not
 * compass") renamed the middle component **`existingSide` → `existingPlanetPrintedSide`**, so
 * that both sides of the join are named in their own tile's printed frame. Servers built from an
 * engine at or before `bf6039b` still send `existingSide`; servers at `b7d2bc8` or later send
 * `existingPlanetPrintedSide`. Both are therefore declared optional and **every reader must go
 * through `labels.ts`'s `attachmentPrintedSide`**, which prefers the current name, accepts the
 * legacy one, and returns `undefined` rather than letting either reach a template string.
 *
 * `wireManifest.test.ts` cannot catch this class on its own: the engine's manifest records only
 * each command's TOP-LEVEL component names (`['player', 'planet', 'attachment']`), so a rename
 * inside a nested record is invisible to the drift alarm. `labels.test.ts`'s "no user-visible
 * label ever contains `undefined`" sweep is the net that does catch it.
 */
export interface Attachment {
  existingPlanet: PlanetId
  /** Engine ≥ `b7d2bc8`. A printed connector side of the ALREADY-PLACED planet's own tile. */
  existingPlanetPrintedSide?: Side
  /** Engine ≤ `bf6039b` (pre-rename): the same component, in the compass frame. */
  existingSide?: Side
  newPlanetPrintedSide: Side
}

export type Upgrade =
  | { '@kind': 'Building'; id: string }
  | { '@kind': 'Module'; id: { race: Race; type: ModuleType } }

/**
 * `engine.command.EventCardResolution`'s 16 wire variants (`@kind`-tagged, inbound nested union —
 * carried inside `PlayEventCard.resolutions`). Verified against `engine/command/
 * EventCardResolution.java`: `GainConquestPointChoice` and `ExecuteAnotherEventCardChoice` are The
 * End Draws Near's two branches, two variants not one. `UndepleteAreaChoice.area` is an
 * `Optional<AreaResourceCardId>` → value-or-null on the wire (present-but-null, never omitted, the
 * codec's documented convention), never omitted when declined.
 * `PurchaseBuildingOrModuleChoice.upgrade` reuses the existing {@link Upgrade} union verbatim.
 */
export type EventCardResolution =
  | {
      '@kind': 'GainUnitsChoice'
      optionIndex: number
      planet: PlanetId
      areaIndex: number
      /** Your own units destroyed so that the gift fits. Servers from before the rule neither send nor take it. */
      destroyed?: UnitId[]
    }
  | { '@kind': 'GainTransportsChoice'; routes: RouteId[] }
  | { '@kind': 'DepleteAreasChoice'; areas: AreaResourceCardId[] }
  | { '@kind': 'UndepleteAreaChoice'; area: AreaResourceCardId | null }
  | { '@kind': 'RelocateTransportsChoice'; moves: MapEntry<TransportId, RouteId>[] }
  | { '@kind': 'ChooseRouteChoice'; route: RouteId }
  | {
      '@kind': 'SwapZAxisRouteEndpointsChoice'
      routeA: RouteId
      routeAMajorEnd: boolean
      routeB: RouteId
      routeBMajorEnd: boolean
    }
  | { '@kind': 'RelocateUnitsChoice'; units: UnitId[]; planet: PlanetId; areaIndex: number }
  | { '@kind': 'PurchaseBuildingOrModuleChoice'; upgrade: Upgrade; payment: PaymentWire }
  | {
      '@kind': 'PurchaseTechnologyChoice'
      techName: string
      payment: PaymentWire
      addOneToHand: boolean
    }
  | { '@kind': 'ChooseOpponentsEventCardChoice'; card: EventCardId }
  | { '@kind': 'GainConquestPointChoice' }
  | { '@kind': 'ExecuteAnotherEventCardChoice'; card: EventCardId }
  /**
   * BW11 (Encrypted Data Chip, Xel'Naga Artifact). `chosenTokenType` is present exactly when the
   * card grants a token of the player's choice (Encrypted Data Chip), else `null`; the tokens
   * always arrive. `takeTechnology` takes the printed free race technology, or declines it.
   */
  | {
      '@kind': 'ReceiveResourceTokensAndFreeTechnologyChoice'
      chosenTokenType: ResourceType | null
      takeTechnology: boolean
    }
  /**
   * BW11 (Fortified Position). The friendly area the Defend order goes in; opens a `DefendFrame`
   * above Regrouping Step 8, finished with `MoveUnitForDefend`/`TransportUnitForDefend`/
   * `PassDefendMoveUnits`. Omitted from `resolutions` only when no Defend order can be placed.
   */
  | { '@kind': 'DefendOrderChoice'; planet: PlanetId; areaIndex: number }
  /**
   * BW11 (Inspiring Leadership). Executes `card`, one of your own unused Stage II Leadership
   * cards, with the board placements its effect makes committed up front: one for a Hero-trait
   * card or Cerebrate Doggath, one per owed token for Tactical Mastery, none otherwise.
   */
  | { '@kind': 'ExecuteLeadershipCardChoice'; card: LeadershipCardId; placements: LeadershipCardPlacement[] }

/**
 * `EventCardResolution.ExecuteLeadershipCardChoice.Placement`: `areaIndex` of `planet`, plus a
 * hero's `HERO-BW-050` fallback — `destroyedForFigure` names one of your own figures of that type
 * to destroy when none is left unbuilt (value-or-null, always present).
 */
export interface LeadershipCardPlacement {
  planet: PlanetId
  areaIndex: number
  destroyedForFigure: UnitId | null
}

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
  /** `null` where a scenario gives no transport. */
  transportRoute: RouteId | null
}
/** Desperate Alliance (`SCEN-BW-410`): the four Event cards you take of your six. */
export interface ChooseScenarioEventCards extends Base<'ChooseScenarioEventCards'> {
  cards: EventCardId[]
}
/** Scenarios (`SCEN-BW-080`): a unit takes the item lying in its area, during your Mobilize order. */
export interface PickUpScenarioItem extends Base<'PickUpScenarioItem'> {
  order: OrderId
  item: ScenarioItem
  unit: UnitId
}
/** Desperate Alliance (`SCEN-BW-440`): 1 gas during a special Research order for a Bunker. */
export interface RepairBunker extends Base<'RepairBunker'> {
  order: OrderId
  card: CardId
  payment: PaymentWire
}

// ── Planning ─────────────────────────────────────────────────────────────────
export interface PlaceOrder extends Base<'PlaceOrder'> {
  type: OrderType
  planet: PlanetId
  // M10.4 (`SPO-BG-*`): whether this is a special order. Not optional on the wire — the codec
  // rejects a missing field; default `false` when the console composes its own command, carry the
  // offered value verbatim when relaying a `legal-commands` candidate.
  special: boolean
}

// ── Execution reveal/resolve ─────────────────────────────────────────────────
// Engine commit bf6039b: `RevealOrder` used to name the order by `OrderId`, which bakes in the
// order's type/special — a face-down order's type is hidden from every viewer, including its own
// owner (`PLAN-BG-060`), so no client could ever construct a legal `OrderId` for one of its own
// unrevealed orders without guessing. It now names only the (public) `planet`; the engine
// resolves the top-of-stack order itself (`EXEC-BG-020` — always unambiguous).
export interface RevealOrder extends Base<'RevealOrder'> {
  planet: PlanetId
}
export interface ExecuteOrder extends Base<'ExecuteOrder'> {
  order: OrderId
  /**
   * Brood War, Mengsk's Star order only (engine BW5.3, Decision D13). The ordinary type this Star
   * order resolves as — `BUILD`/`MOBILIZE`/`RESEARCH`, never `STAR` itself. Mandatory when
   * `order.type === 'STAR'` (else `StarOrderTypeChoiceRequired`), refused as unexpected on every
   * other order type. `null` for every ordinary order, which is almost all of them.
   */
  starEffectiveType: OrderType | null
  /**
   * Whether the Star order additionally resolves as a special order. Orthogonal to
   * `order.special`, which is always `false` for a Star order (no gold Star token exists), and it
   * never touches the Special Order Pool. `false` for every ordinary order.
   */
  starTreatAsSpecial: boolean
}
/** Disposable Special Orders (`VAR-BW-170`): execute it and lose its token for good, pool room or not. */
export interface ExecuteOrderRemovingToken extends Base<'ExecuteOrderRemovingToken'> {
  order: OrderId
}
export interface TakeEventCardOption extends Base<'TakeEventCardOption'> {
  order: OrderId
}

// ── Build order sub-steps ────────────────────────────────────────────────────
export interface PassBuildStep extends Base<'PassBuildStep'> {
  order: OrderId
}
// `useSpecialDiscount` (M10.4, `SPO-BG-060`): not optional on the wire — default `false` when the
// console composes its own command, carry the offered value verbatim from `legal-commands`.
export interface BuildWorkers extends Base<'BuildWorkers'> {
  order: OrderId
  count: number
  payment: PaymentWire
  useSpecialDiscount: boolean
}
export interface BuildTransport extends Base<'BuildTransport'> {
  order: OrderId
  route: RouteId
  payment: PaymentWire
  useSpecialDiscount: boolean
}
export interface BuildUnit extends Base<'BuildUnit'> {
  order: OrderId
  unit: string
  areaIndex: number
  payment: PaymentWire
  destroys: UnitId[]
  useSpecialDiscount: boolean
}
export interface BuildBase extends Base<'BuildBase'> {
  order: OrderId
  areaIndex: number
  payment: PaymentWire
  useSpecialDiscount: boolean
}
export interface PurchaseBuildingOrModule extends Base<'PurchaseBuildingOrModule'> {
  order: OrderId
  upgrade: Upgrade
  payment: PaymentWire
  useSpecialDiscount: boolean
}

// ── Research order sub-steps (M10.2 / special-order M10.4) — §3.6 ────────────
export interface DrawResearchCombatCards extends Base<'DrawResearchCombatCards'> {
  order: OrderId
}
export interface PassResearchStep extends Base<'PassResearchStep'> {
  order: OrderId
}
export interface PurchaseTechnology extends Base<'PurchaseTechnology'> {
  order: OrderId
  techName: string
  payment: PaymentWire
}
export interface ChooseSpecialResearchCapability extends Base<'ChooseSpecialResearchCapability'> {
  order: OrderId
  choice: SpecialResearchCapability
  // rulesEngine 1b171ae (closes rulesEngine issue #16): a purchased design's physical copies
  // aren't fungible (e.g. Yamato Gun's two copies carry different attack values), so which one
  // moves to hand for TECH_CARD_TO_HAND is a genuine player choice, not one the engine can make.
  // Required for TECH_CARD_TO_HAND; must be null for DRAW_EVENT_CARD, else Rejection.InvalidTechCardChoice.
  card: CardId | null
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
  /**
   * Brood War (engine BW7.3, `MOD-BW-140`): claim the Offensive module's override, which ignores
   * an opponent's Limited Orbital Defense for this move at the cost of destroying the transport
   * used. Legal only if the player owns an Offensive module (`ModuleNotOwned`). `false` otherwise.
   */
  useOffensiveModule: boolean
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
// `PlayEventCard` (M11.2–M11.6 reshape, breaking): was a single `card: EventCardId`; is now a
// batch of `cards` (Versatile Strategy can raise the per-turn execution limit above one) paired
// with a `resolutions` map from each card to its {@link EventCardResolution} — a wire map, so it
// follows the established `MapEntry<K, V>[]` convention, same as `payment`. Every existing
// `cmd.card` reference breaks at compile time; that's deliberate.
export interface PlayEventCard extends Base<'PlayEventCard'> {
  cards: EventCardId[]
  resolutions: MapEntry<EventCardId, EventCardResolution>[]
}
export type DeclineEventCards = Base<'DeclineEventCards'>
// `ResolveDrawnEventCard` (rulesEngine cf028d6, gap-fix for engine issue #23): Accelerated
// Progress ("draw the top card of the Event deck and immediately execute it") no longer resolves
// atomically inside the `PlayEventCard` that triggers it. The draw stops at
// `Event.EventCardDrawnForImmediateExecution`, parking the card at the new
// `EventCardLocation.DrawnForImmediateExecution`; THIS command finishes executing it. The split
// exists because the drawn card's identity is genuinely unknowable before the draw happens —
// unlike Informant's target (an opponent's public `InPlayArea` card) or The End Draws Near's (one
// of the player's own held cards) — so bundling it would force `legalCommands` to leak the Event
// deck's hidden order. `resolutions` is the same `MapEntry<EventCardId, EventCardResolution>[]`
// shape `PlayEventCard` uses, keyed by `card` itself or by whatever further card its own
// recursion reaches into. While one of these is pending, an ordinary `PlayEventCard`/
// `DeclineEventCards` is refused with `RecursiveEventCardResolutionMustBeResolvedFirst`.
export interface ResolveDrawnEventCard extends Base<'ResolveDrawnEventCard'> {
  card: EventCardId
  resolutions: MapEntry<EventCardId, EventCardResolution>[]
}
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
/** Step 9: which of your units over the area's limit are lost, when they cannot retreat. */
export interface DestroyExcessUnits extends Base<'DestroyExcessUnits'> {
  order: OrderId
  units: UnitId[]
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

// ── Battle-modifier Event cards (M11.1) — §3.7 ────────────────────────────────
export interface UseEventCardStartOfBattleAbility
  extends Base<'UseEventCardStartOfBattleAbility'> {
  order: OrderId
  card: EventCardId
}
export interface UseRetreatEventCard extends Base<'UseRetreatEventCard'> {
  order: OrderId
  card: EventCardId
  destAreaIndex: number
  /** Survivor priority order (ui-browser#97): every own unit in the contested area exactly once,
   *  in the order they should be kept when the destination cannot take them all. The engine
   *  offers each destination with its default order spelled out; any reordering is legal. */
  units: UnitId[]
}

// ── Strategy family + Adaptive Strategy (M11.2) — §3.7/§3.8 ─────────────────
export interface UseAdaptiveStrategy extends Base<'UseAdaptiveStrategy'> {
  order: OrderId
  skirmishIndex: number
  card: EventCardId
}
export interface ChooseAdaptiveStrategyCard extends Base<'ChooseAdaptiveStrategyCard'> {
  order: OrderId
  skirmishIndex: number
  chosen: CardId
}
export interface UseIndustrialStrategy extends Base<'UseIndustrialStrategy'> {
  card: EventCardId
  payment: PaymentWire
}
export interface UseProgressiveStrategy extends Base<'UseProgressiveStrategy'> {
  card: EventCardId
}
export interface UseSpecializedStrategy extends Base<'UseSpecializedStrategy'> {
  card: EventCardId
  cards: CardId[]
}
export interface DeclineStrategyChoice extends Base<'DeclineStrategyChoice'> {
  card: EventCardId
}

// ── Planning-phase & pre-execution Event cards (M11.6) — §3.2/§3.3 ──────────
export interface UsePreemptiveAction extends Base<'UsePreemptiveAction'> {
  card: EventCardId
  type: OrderType
  special: boolean
  planet: PlanetId
}
export type DeclinePreemptiveAction = Base<'DeclinePreemptiveAction'>
export interface UseUnexpectedAction extends Base<'UseUnexpectedAction'> {
  card: EventCardId
  type: OrderType
  special: boolean
  planet: PlanetId
}
export type DeclineUnexpectedAction = Base<'DeclineUnexpectedAction'>
export interface UseDoubleTime extends Base<'UseDoubleTime'> {
  order: OrderId
  card: EventCardId
}

// ── Brood War: Leadership cards (engine BW3) ─────────────────────────────────
/**
 * `LEAD-BW-020`, Decision D3. The simultaneous secret commit: hidden from every other player
 * (`PlayerView` blanks other seats' entries in `PendingLeadershipChoice.committed`) until the
 * whole roster has committed, then revealed and resolved clockwise from the first player.
 * `resolution` is non-null only for a card whose effect needs an extra choice — currently only
 * Emperor Arcturus I — and is validated eagerly at commit time.
 */
export interface ChooseLeadershipCard extends Base<'ChooseLeadershipCard'> {
  card: LeadershipCardId
  resolution: LeadershipCardResolution | null
}
/** Covert Operations (D11): build a unit onto the card's own off-board holding area, not an area. */
export interface BuildUnitOntoLeadershipCard extends Base<'BuildUnitOntoLeadershipCard'> {
  order: OrderId
  unit: string
  card: LeadershipCardId
  payment: PaymentWire
  useSpecialDiscount: boolean
}
/** Covert Operations (D11): bring card-held units onto the open Mobilize order's active planet. */
export interface MoveUnitsFromLeadershipCard extends Base<'MoveUnitsFromLeadershipCard'> {
  order: OrderId
  units: UnitId[]
  areaIndex: number
}
/** Conclave Fleet (D12): a reaction to an opponent's Mobilize reveal, into one of your own bases. */
export interface UseConclaveFleetReaction extends Base<'UseConclaveFleetReaction'> {
  units: UnitId[]
  planet: PlanetId
  areaIndex: number
}
/**
 * Decision D12's generic half: decline your own live reaction to the order just revealed. The
 * roster lives on `ExecutionFrame.pendingOrderRevealReactions`; while it is non-empty every other
 * command is refused with `OrderRevealReactionPending`.
 */
export type DeclineOrderRevealReaction = Base<'DeclineOrderRevealReaction'>
/** Maelstrom (BW9.14): the card returns to your Technology deck and blocks the revealed Mobilize. */
export interface UseMaelstromReaction extends Base<'UseMaelstromReaction'> {
  card: CardId
}
/** Endless Hunger / Orbital Platform (BW3.8): how many mineral/gas tokens to take this Regrouping. */
export interface ChooseRegroupingResourceTokens extends Base<'ChooseRegroupingResourceTokens'> {
  tokens: MapEntry<ResourceType, number>[]
}
/** Giving up for good, at any time. Never among `legal-commands`. */
export type Forfeit = Base<'Forfeit'>
/** Takes back the player's last move, in a game with the `UNDO` option. Never among `legal-commands`;
 *  `PlayerView.undoableMoves` says whether there is one. */
export type Undo = Base<'Undo'>
/** Puts a seat at the end of the faction choice, or back, in a game with the `AI_FACTIONS_LAST` option.
 *  The server sends it for AI seats. Never among `legal-commands`. */
export interface MoveFactionChoice extends Base<'MoveFactionChoice'> {
  last: boolean
}
/** Survival (`VAR-BW-200`): split the tokens your areas pay instead of conquest points. */
export interface TakeOwedResourceTokens extends Base<'TakeOwedResourceTokens'> {
  tokens: MapEntry<ResourceType, number>[]
}
/**
 * Riches Of Aiur (BW3.10): un-deplete up to the card's per-phase limit at the end of Regrouping.
 * Declining is the **empty set**, not a sibling command — the one place the Brood War arc kept the
 * empty-collection convention rather than minting a `Decline…` variant, because un-depleting
 * nothing needs no destination.
 */
export interface UndepleteResourceCards extends Base<'UndepleteResourceCards'> {
  cards: AreaResourceCardId[]
}

// ── Brood War: board installations (engine BW4) ──────────────────────────────
/** `INST-BW-010`…`050`: place The Overmind / Warp Gate / Storage Facilities. Mandatory. */
export interface PlaceInstallation extends Base<'PlaceInstallation'> {
  planet: PlanetId
  areaIndex: number
}
/** Warp Gate: relocate units out of the installation's area at the end of Regrouping. */
export interface UseWarpGateRelocation extends Base<'UseWarpGateRelocation'> {
  units: UnitId[]
  planet: PlanetId
  areaIndex: number
}
export type DeclineWarpGateRelocation = Base<'DeclineWarpGateRelocation'>

// ── Brood War: the Defend order & guard tokens (engine BW6) ──────────────────
/**
 * `DEF-BW-010`/`020`, Decision D7. Resolved inline during your Planning-phase turn rather than
 * placed face-down: it names its area immediately and opens a `DefendFrame` for a Move Units
 * sub-step. One per player per Planning Phase (`DefendOrderAlreadyUsedThisPhase`), and gated on
 * the shared 12-token guard supply up front (`GuardTokenComponentLimitExceeded`).
 */
export interface UseDefendOrder extends Base<'UseDefendOrder'> {
  planet: PlanetId
  areaIndex: number
}
/** `DEF-BW-030`: the Defend order's narrower `MoveUnit` — no destination, it is the chosen area. */
export interface MoveUnitForDefend extends Base<'MoveUnitForDefend'> {
  unit: UnitId
}
/** `DEF-BW-030`: the Defend order's narrower `TransportUnit` — likewise no destination. */
export interface TransportUnitForDefend extends Base<'TransportUnitForDefend'> {
  unit: UnitId
  route: RouteId
}
/** `DEF-BW-040`: close the Defend order out, placing the guard token. */
export type PassDefendMoveUnits = Base<'PassDefendMoveUnits'>
/** Spend a placed guard token during a battle in its area for the printed health bonus. */
export interface UseGuardToken extends Base<'UseGuardToken'> {
  order: OrderId
  token: GuardTokenId
}

// ── Brood War: the new modules (engine BW7) ──────────────────────────────────
/**
 * The Defensive module (BW7.1): as defender, swap two of your own units between skirmishes.
 * Once per battle. The Assist and Offensive modules are **flags on existing commands**
 * (`TransportUnit.useOffensiveModule`) rather than commands of their own.
 */
export interface UseDefensiveModule extends Base<'UseDefensiveModule'> {
  order: OrderId
  unitA: UnitId
  unitB: UnitId
}

// ── Brood War: the new combat keywords (engine BW8/BW9) ──────────────────────
/** Collateral Damage (`KEY-BW-240`): which of the area's fixtures the grant's owner wrecks — sent once every skirmish has resolved, for the next due `BattleFrame.triggeredCollateralDamage` entry. */
export interface ChooseCollateralDamageTarget extends Base<'ChooseCollateralDamageTarget'> {
  order: OrderId
  skirmishIndex: number
  choice: CollateralDamageChoice
}
/** Feedback and friends (BW9.9): the forced-destroy target, chosen after the cards are revealed. */
export interface ChooseForcedDestroyTarget extends Base<'ChooseForcedDestroyTarget'> {
  order: OrderId
  skirmishIndex: number
  target: UnitId
}
/** The same choice raised at Step 2 instead, before any skirmish exists (hence no index). */
export interface ChooseStartOfBattleForcedDestroyTarget
  extends Base<'ChooseStartOfBattleForcedDestroyTarget'> {
  order: OrderId
  target: UnitId
}
/** Recharge (`KEY-BW-270`): re-use a depleted card this phase. */
export interface UseRecharge extends Base<'UseRecharge'> {
  order: OrderId
  skirmishIndex: number
}
export interface DeclineRecharge extends Base<'DeclineRecharge'> {
  order: OrderId
  skirmishIndex: number
}
/** Infest Command Center (BW9.15): take an opponent's base at the end of a battle you won. */
export interface UseInfestCommandCenterSwap extends Base<'UseInfestCommandCenterSwap'> {
  order: OrderId
  target: BaseId
}
export interface DeclineInfestCommandCenterSwap extends Base<'DeclineInfestCommandCenterSwap'> {
  order: OrderId
}

// ── Brood War: heroes & Stage II Leadership cards (engine BW10) ──────────────
/**
 * `HERO-BW-020`/`040`/`050`, Decision D1: place the hero figure the revealed Stage II card grants.
 * `destroyedForFigure` is present only when you have no unbuilt figure of that type left, naming
 * one of your own in-play units to destroy to free the physical piece.
 */
export interface PlaceHero extends Base<'PlaceHero'> {
  card: LeadershipCardId
  planet: PlanetId
  areaIndex: number
  destroyedForFigure: UnitId | null
}
/**
 * `HERO-BW-030` (Torrasque, BW10.7): the end-of-Regrouping respawn. Unlike {@link PlaceHero} the
 * area must contain one of your own bases or Overmind installations, and there is no `card` field
 * — a player is dealt exactly one Stage II card, so the engine derives it.
 */
export interface RespawnHero extends Base<'RespawnHero'> {
  planet: PlanetId
  areaIndex: number
  destroyedForFigure: UnitId | null
}
export type DeclineHeroRespawn = Base<'DeclineHeroRespawn'>
/** `HERO-BW-030` (Gantrithor, BW10.5): what the dying hero destroys on its way out. */
export interface ChooseHeroRetaliationTarget extends Base<'ChooseHeroRetaliationTarget'> {
  target: HeroRetaliationTarget
}
export type DeclineHeroRetaliation = Base<'DeclineHeroRetaliation'>
/** `HERO-BW-030` (Sarah Kerrigan, BW10.6): research the card's named design for free. */
export type ResearchFreeHeroTechnology = Base<'ResearchFreeHeroTechnology'>
export type DeclineFreeHeroTechnology = Base<'DeclineFreeHeroTechnology'>
/**
 * `HERO-BW-030` (The Norad II, BW10.8): search your own Combat-card draw pile for one card. The
 * pile is normally hidden even from its owner; the engine un-redacts it in your own `PlayerView`
 * for exactly as long as this search is pending, which is the one time a client may read it.
 * Mandatory — the printed text carries no "may", so there is no decline counterpart.
 */
export interface SearchCombatDeck extends Base<'SearchCombatDeck'> {
  card: CardId
}
/** A hero's own Step 2 ability, named by the hero figure rather than by a card. */
export interface UseHeroStartOfBattleAbility extends Base<'UseHeroStartOfBattleAbility'> {
  order: OrderId
  hero: UnitId
}

// ── Brood War: Stage II Leadership cards, continued (engine BW10.11-BW10.13) ──
/**
 * Make Do With Little (BW10.11): the one free worker of a Build order — `BuildWorkers`' own
 * `UNITS`-step checks with `count = 1` and no payment. Shares its once-per-order allowance with
 * {@link BuildFreeTransport} (`BuildFrame.freeBuildUsed`).
 */
export interface BuildFreeWorker extends Base<'BuildFreeWorker'> {
  order: OrderId
}
/** Make Do With Little (BW10.11): the free-transport half of the same once-per-order grant. */
export interface BuildFreeTransport extends Base<'BuildFreeTransport'> {
  order: OrderId
  route: RouteId
}
/** Tactical Mastery (BW10.12): place one owed special conquest-point token. Mandatory. */
export interface PlaceConquestPointToken extends Base<'PlaceConquestPointToken'> {
  planet: PlanetId
  areaIndex: number
}
/**
 * Khala Devotee (BW10.13, `PLAN-BG-080`): at the end of Planning, move `planet`'s bottom order
 * token to the top of its stack. Any stack qualifies, whoever's tokens it holds.
 */
export interface RotateOrderStack extends Base<'RotateOrderStack'> {
  planet: PlanetId
}
export type DeclineOrderStackRotation = Base<'DeclineOrderStackRotation'>

// ── Brood War: Stage III Leadership cards (engine BW11) ──────────────────────
/** Scorched Earth Policy: place one free Battlecruiser or Siege Tank in a friendly area. */
export interface PlaceFreeLeadershipUnit extends Base<'PlaceFreeLeadershipUnit'> {
  unit: string
  planet: PlanetId
  areaIndex: number
}
/** Psi-Disruptor: the planet (holding one of your units) every opponent must retreat from. */
export interface ChoosePsiDisruptorPlanet extends Base<'ChoosePsiDisruptorPlanet'> {
  planet: PlanetId
}
/**
 * Psi-Disruptor: the head of the retreat queue moves EVERY unit he controls on the chosen planet
 * (`units` must be exactly those) across `route` into `destAreaIndex` of the far planet.
 */
export interface RetreatFromPsiDisruptor extends Base<'RetreatFromPsiDisruptor'> {
  units: UnitId[]
  route: RouteId
  destAreaIndex: number
}
/**
 * Return To Aiur: optionally destroy some of your own transports first (only when you could not
 * otherwise place all 8), then place one free transport on each of `routes`. Both are SETs on the
 * wire; `legal-commands` offers a few canonical candidates, which the console submits verbatim.
 */
export interface UseReturnToAiur extends Base<'UseReturnToAiur'> {
  destroyedFirst: TransportId[]
  routes: RouteId[]
}
/** Ultimate Sacrifice: destroy `sacrificed`, then every non-hero unit in `areaIndex` of its planet. */
export interface UseUltimateSacrifice extends Base<'UseUltimateSacrifice'> {
  sacrificed: UnitId
  areaIndex: number
}
/** The Will Of The Conclave: skip the optional second placement of one of your doubled turns. */
export type DeclineBonusOrderPlacement = Base<'DeclineBonusOrderPlacement'>

// ── Brood War Event cards (engine BW11) ──────────────────────────────────────
/**
 * Desperate Measures: with one of your gold `order`s revealed, discard your play-area `card` to
 * execute it exactly as `ExecuteOrder` would, skipping the Special Order Pool gate (`SPO-BW-035`);
 * the token returns to your unused orders.
 */
export interface UseDesperateMeasures extends Base<'UseDesperateMeasures'> {
  order: OrderId
  card: EventCardId
}
/**
 * Subtle Planning: while still awaiting a Regrouping "Choose Leadership Cards" roster
 * (`REGR-BW-107`, never Setup's), discard your play-area `card` to choose only after everyone else
 * has revealed. Moves you to `PendingLeadershipChoice.deferred`; a second `LeadershipChoiceOpened`
 * later re-opens the roster for you, answered with an ordinary `ChooseLeadershipCard`.
 */
export interface UseSubtlePlanning extends Base<'UseSubtlePlanning'> {
  card: EventCardId
}

export type Command =
  | ChooseFaction
  | PlacePlanet
  | PlaceBase
  | DeclineBasePlacement
  | PlaceZAxisRoute
  | PlaceStartingForces
  | ChooseScenarioEventCards
  | PickUpScenarioItem
  | RepairBunker
  | PlaceOrder
  | RevealOrder
  | ExecuteOrder
  | ExecuteOrderRemovingToken
  | TakeEventCardOption
  | PassBuildStep
  | BuildWorkers
  | BuildTransport
  | BuildUnit
  | BuildBase
  | PurchaseBuildingOrModule
  | DrawResearchCombatCards
  | PassResearchStep
  | PurchaseTechnology
  | ChooseSpecialResearchCapability
  | MoveUnit
  | TransportUnit
  | LiftBase
  | PassMobilizeStep
  | DestroyUnit
  | DestroyBase
  | DestroyTransport
  | PlayEventCard
  | DeclineEventCards
  | ResolveDrawnEventCard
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
  | DestroyExcessUnits
  | PassStartOfBattleAbilities
  | UseStartOfBattleAbility
  | UseConsume
  | WithdrawCloakedUnit
  | DeclineCloakWithdrawal
  | ChooseEndOfDestroyUnitsCasualty
  | UseRecall
  | ChooseSplashCasualty
  | UseEventCardStartOfBattleAbility
  | UseRetreatEventCard
  | UseAdaptiveStrategy
  | ChooseAdaptiveStrategyCard
  | UseIndustrialStrategy
  | UseProgressiveStrategy
  | UseSpecializedStrategy
  | DeclineStrategyChoice
  | UsePreemptiveAction
  | DeclinePreemptiveAction
  | UseUnexpectedAction
  | DeclineUnexpectedAction
  | UseDoubleTime
  // ── Brood War (engine BW1-BW10) ───────────────────────────────────────────
  | ChooseLeadershipCard
  | BuildUnitOntoLeadershipCard
  | MoveUnitsFromLeadershipCard
  | UseConclaveFleetReaction
  | DeclineOrderRevealReaction
  | UseMaelstromReaction
  | ChooseRegroupingResourceTokens
  | TakeOwedResourceTokens
  | Forfeit
  | Undo
  | MoveFactionChoice
  | UndepleteResourceCards
  | PlaceInstallation
  | UseWarpGateRelocation
  | DeclineWarpGateRelocation
  | UseDefendOrder
  | MoveUnitForDefend
  | TransportUnitForDefend
  | PassDefendMoveUnits
  | UseGuardToken
  | UseDefensiveModule
  | ChooseCollateralDamageTarget
  | ChooseForcedDestroyTarget
  | ChooseStartOfBattleForcedDestroyTarget
  | UseRecharge
  | DeclineRecharge
  | UseInfestCommandCenterSwap
  | DeclineInfestCommandCenterSwap
  | PlaceHero
  | RespawnHero
  | DeclineHeroRespawn
  | ChooseHeroRetaliationTarget
  | DeclineHeroRetaliation
  | ResearchFreeHeroTechnology
  | DeclineFreeHeroTechnology
  | SearchCombatDeck
  | UseHeroStartOfBattleAbility
  // ── Brood War (engine BW10.11-BW11) ──────────────────────────────────────
  | BuildFreeWorker
  | BuildFreeTransport
  | PlaceConquestPointToken
  | RotateOrderStack
  | DeclineOrderStackRotation
  | PlaceFreeLeadershipUnit
  | ChoosePsiDisruptorPlanet
  | RetreatFromPsiDisruptor
  | UseReturnToAiur
  | UseUltimateSacrifice
  | DeclineBonusOrderPlacement
  | UseDesperateMeasures
  | UseSubtlePlanning

export type CommandType = Command['@type']
