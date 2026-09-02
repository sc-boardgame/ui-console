// The full inbound Command union — all 99 variants, field-for-field from
// rulesEngine/docs/api-reference.md §3, in wire form (`@type` discriminator, `player` first,
// maps as `{key, value}[]`, Optionals as value-or-null).

import type {
  AreaResourceCardId,
  BaseId,
  CardId,
  CollateralDamageChoice,
  EventCardId,
  GuardTokenId,
  HeroRetaliationTarget,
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
  OrderType,
  Race,
  ResourceType,
  Side,
  SpecialResearchCapability,
} from './enums.js'

/** The worker → Resource-card assignment half of a payment (`RES-BG-020`) — the whole of a payment
 *  before the engine's BW2 refactor, and still the only half either frontend composes. */
export type WorkerAssignmentsWire = MapEntry<ResourceCardId, number>[]

/** The resource-token half (`RES-BW-105`, Brood War): how many mineral/gas tokens to discard
 *  alongside the workers, each shaving one resource of the matching type off the cost before the
 *  remainder is paid the ordinary way. Empty for every base-game payment — nothing in the base game
 *  ever grants a token. */
export type ResourceTokensWire = MapEntry<ResourceType, number>[]

/**
 * A payment, as `engine.command.Payment` puts it on the wire.
 *
 * ## ⚠⚠ THIS WAS AN ARRAY, AND THE CHANGE IS A REAL WIRE BREAK — NOT A REFACTOR
 *
 * It used to be `MapEntry<ResourceCardId, number>[]`, i.e. exactly {@link WorkerAssignmentsWire}
 * inlined, because the engine's payment-carrying commands used to take a bare
 * `Map<ResourceCardId,Integer>`. The engine's **BW2** milestone ("Resource tokens & the payment
 * refactor") replaced that with an `engine.command.Payment(Map<ResourceCardId,Integer> workers,
 * Map<ResourceType,Integer> tokens)` record on every one of them — `BuildWorkers`, `BuildTransport`,
 * `BuildUnit`, `BuildBase`, `PurchaseBuildingOrModule`, `PurchaseTechnology`,
 * `UseIndustrialStrategy`, `UseStartOfBattleAbility`, plus the two nested
 * `EventCardResolution` choices. `rulesEngine/docs/api-reference.md`'s own status blockquote calls
 * it *"the expansion's one wire-contract break"*.
 *
 * The server needs no code for it and got none: its codec is a generic reflection pass over
 * `Class.getRecordComponents()`, so a two-component record encodes as an OBJECT
 * (`{"workers": [...], "tokens": [...]}`) and `IdCodec.decodeRecordObject` rejects any other shape
 * outright — a bare array now decodes to `DecodeError`, i.e. HTTP 400 on submit. **This type had
 * not been updated, so every payment this package read or composed was the wrong shape.**
 *
 * ⚠ The `server` repo has not absorbed BW2 either — its `CommandCodecRoundTripTest` still builds
 * commands from a bare `Map<ResourceCardId,Integer>` and therefore does not compile against the
 * current engine, which is exactly why no drift alarm fired for this. Its main sources never name
 * `Payment` (the codec is reflective), so they are unaffected; it is the tests that are stale. That
 * repo needs its own pass. See {@link workerAssignmentsOf} for the one transitional tolerance this
 * package keeps while that is outstanding.
 */
export interface PaymentWire {
  workers: WorkerAssignmentsWire
  tokens: ResourceTokensWire
}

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
 * `engine.command.EventCardResolution`'s 13 wire variants (`@kind`-tagged, inbound nested union —
 * carried inside `PlayEventCard.resolutions`). Verified against `engine/command/
 * EventCardResolution.java`: `GainConquestPointChoice` and `ExecuteAnotherEventCardChoice` are The
 * End Draws Near's two branches, two variants not one. `UndepleteAreaChoice.area` is an
 * `Optional<AreaResourceCardId>` → value-or-null on the wire (present-but-null, never omitted, the
 * codec's documented convention), never omitted when declined.
 * `PurchaseBuildingOrModuleChoice.upgrade` reuses the existing {@link Upgrade} union verbatim.
 */
export type EventCardResolution =
  | { '@kind': 'GainUnitsChoice'; optionIndex: number; planet: PlanetId; areaIndex: number }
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
   * Brood War, Decision D13: which ordinary type a Mengsk STAR order resolves as — a Star token's
   * effect is never fixed by the token, it is chosen HERE, at execution. `null` for every other
   * order type (and refused as unexpected if set on one); mandatory for a STAR order, and never
   * `'STAR'` itself.
   */
  starEffectiveType: OrderType | null
  /**
   * Brood War, Decision D13: the independent execution-time choice to additionally treat a STAR
   * order as special. Orthogonal to `OrderId.special`, which is always `false` for a Star order —
   * no physical gold Star token exists — and this never touches the Special Order Pool.
   */
  starTreatAsSpecial: boolean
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
   * `MOD-BW-140`/`MOB-BW-135` — claim the Offensive module's override: when the destination holds
   * an enemy base, this transport ignores an opponent's Limited Orbital Defense for this move, at
   * the mandatory cost of destroying the transport used. A destination with no enemy base never
   * engages the flag at all, so there is no "used but nothing was blocked" rejection.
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

// ── Brood War (BW2–BW11) — §3.7 onward ──────────────────────────────────────

/**
 * `engine.state.LeadershipCardResolution` — the extra choice `ChooseLeadershipCard` carries for a
 * card whose effect needs more than "which card". Mirrors {@link EventCardResolution}'s role for
 * `PlayEventCard`, but unlike one of those it is PERSISTED from the moment its owner commits until
 * the whole roster reveals, because the command that resolves it may belong to a different player.
 */
export type LeadershipCardResolution =
  | {
      '@kind': 'SelectsStartingPlanetsAndReassignsFirstPlayer'
      /** Exactly two distinct planets from the still-undrawn pool, or `null` to draw at random. */
      chosenPlanets: PlanetId[] | null
      /** Any seated player (the chooser included, a legal no-op), or `null` to leave it alone. */
      newFirstPlayer: PlayerId | null
    }
  | { '@kind': 'GrantsResourceTokensChoice'; tokens: MapEntry<ResourceType, number>[] }

// Resource tokens (`RES-BW-105`)
export interface ChooseRegroupingResourceTokens extends Base<'ChooseRegroupingResourceTokens'> {
  tokens: MapEntry<ResourceType, number>[]
}

// Leadership cards (`LEAD-BW-*`) and the units a Stage I card holds off-board (Decision D11)
export interface ChooseLeadershipCard extends Base<'ChooseLeadershipCard'> {
  card: LeadershipCardId
  resolution: LeadershipCardResolution | null
}
export interface BuildUnitOntoLeadershipCard extends Base<'BuildUnitOntoLeadershipCard'> {
  order: OrderId
  /** A catalog `UnitDefId` (a bare string), exactly like `BuildUnit.unit` — not a `UnitId`. */
  unit: string
  card: LeadershipCardId
  payment: PaymentWire
  useSpecialDiscount: boolean
}
export interface MoveUnitsFromLeadershipCard extends Base<'MoveUnitsFromLeadershipCard'> {
  order: OrderId
  units: UnitId[]
  areaIndex: number
}

// Installations (`INST-BW-*`)
export interface PlaceInstallation extends Base<'PlaceInstallation'> {
  planet: PlanetId
  areaIndex: number
}
export interface UseInfestCommandCenterSwap extends Base<'UseInfestCommandCenterSwap'> {
  order: OrderId
  target: BaseId
}
export interface DeclineInfestCommandCenterSwap extends Base<'DeclineInfestCommandCenterSwap'> {
  order: OrderId
}

// The Defend order and guard tokens (`DEF-BW-*`)
export interface UseDefendOrder extends Base<'UseDefendOrder'> {
  planet: PlanetId
  areaIndex: number
}
/** ⚠ No destination field, deliberately: `DEF-BW-030` restricts every Defend move to landing in
 *  the area the Defend order was placed in, which the open frame already names. */
export interface MoveUnitForDefend extends Base<'MoveUnitForDefend'> {
  unit: UnitId
}
export interface TransportUnitForDefend extends Base<'TransportUnitForDefend'> {
  unit: UnitId
  route: RouteId
}
export type PassDefendMoveUnits = Base<'PassDefendMoveUnits'>
export interface UseGuardToken extends Base<'UseGuardToken'> {
  order: OrderId
  token: GuardTokenId
}

// The new modules (`MOD-BW-120`)
export interface UseDefensiveModule extends Base<'UseDefensiveModule'> {
  order: OrderId
  unitA: UnitId
  unitB: UnitId
}

// The new combat keywords (`KEY-BW-240`/`270`) and the forced-destroy pauses
export interface ChooseCollateralDamageTarget extends Base<'ChooseCollateralDamageTarget'> {
  order: OrderId
  skirmishIndex: number
  choice: CollateralDamageChoice
}
export interface UseRecharge extends Base<'UseRecharge'> {
  order: OrderId
  skirmishIndex: number
}
export interface DeclineRecharge extends Base<'DeclineRecharge'> {
  order: OrderId
  skirmishIndex: number
}
export interface ChooseForcedDestroyTarget extends Base<'ChooseForcedDestroyTarget'> {
  order: OrderId
  skirmishIndex: number
  target: UnitId
}
/** Step 2 precedes any skirmish, so unlike {@link ChooseForcedDestroyTarget} this carries no
 *  `skirmishIndex` — the pause is battle-scoped by construction. */
export interface ChooseStartOfBattleForcedDestroyTarget
  extends Base<'ChooseStartOfBattleForcedDestroyTarget'> {
  order: OrderId
  target: UnitId
}
export interface UseHeroStartOfBattleAbility extends Base<'UseHeroStartOfBattleAbility'> {
  order: OrderId
  /** The hero UNIT, not a card — the same way `UseGuardToken` names a `GuardTokenId`. */
  hero: UnitId
}

// The order-reveal reaction window (Decision D12)
export type DeclineOrderRevealReaction = Base<'DeclineOrderRevealReaction'>
export interface UseMaelstromReaction extends Base<'UseMaelstromReaction'> {
  card: CardId
}
export interface UseConclaveFleetReaction extends Base<'UseConclaveFleetReaction'> {
  units: UnitId[]
  planet: PlanetId
  areaIndex: number
}

// Heroes (`HERO-BW-*`)
export interface PlaceHero extends Base<'PlaceHero'> {
  card: LeadershipCardId
  planet: PlanetId
  areaIndex: number
  /** `HERO-BW-050`'s fallback: an already-in-play unit of the figure's type to destroy, when no
   *  unbuilt figure remains. `null` in the ordinary case. */
  destroyedForFigure: UnitId | null
}
/** ⚠ Carries no `card`, unlike {@link PlaceHero}: a player is dealt exactly one Stage II card, so
 *  the engine derives it from `Player.chosenLeadershipCards`. */
export interface RespawnHero extends Base<'RespawnHero'> {
  planet: PlanetId
  areaIndex: number
  destroyedForFigure: UnitId | null
}
export type DeclineHeroRespawn = Base<'DeclineHeroRespawn'>
export interface ChooseHeroRetaliationTarget extends Base<'ChooseHeroRetaliationTarget'> {
  target: HeroRetaliationTarget
}
export type DeclineHeroRetaliation = Base<'DeclineHeroRetaliation'>
export type ResearchFreeHeroTechnology = Base<'ResearchFreeHeroTechnology'>
export type DeclineFreeHeroTechnology = Base<'DeclineFreeHeroTechnology'>
/** Mandatory — the printed text carries no "may", so there is no decline counterpart. */
export interface SearchCombatDeck extends Base<'SearchCombatDeck'> {
  card: CardId
}

// Regrouping-phase Leadership-card windows: Riches Of Aiur and the Warp Gate
/** An EMPTY `cards` is the legal decline here (the printed text is "you may") — unlike the Warp
 *  Gate below, which needs its own decline command because a relocation always needs a
 *  destination. */
export interface UndepleteResourceCards extends Base<'UndepleteResourceCards'> {
  cards: AreaResourceCardId[]
}
export interface UseWarpGateRelocation extends Base<'UseWarpGateRelocation'> {
  units: UnitId[]
  planet: PlanetId
  areaIndex: number
}
export type DeclineWarpGateRelocation = Base<'DeclineWarpGateRelocation'>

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
  // ── Brood War (BW2–BW11) ───────────────────────────────────────────────────
  | ChooseRegroupingResourceTokens
  | ChooseLeadershipCard
  | BuildUnitOntoLeadershipCard
  | MoveUnitsFromLeadershipCard
  | PlaceInstallation
  | UseInfestCommandCenterSwap
  | DeclineInfestCommandCenterSwap
  | UseDefendOrder
  | MoveUnitForDefend
  | TransportUnitForDefend
  | PassDefendMoveUnits
  | UseGuardToken
  | UseDefensiveModule
  | ChooseCollateralDamageTarget
  | UseRecharge
  | DeclineRecharge
  | ChooseForcedDestroyTarget
  | ChooseStartOfBattleForcedDestroyTarget
  | UseHeroStartOfBattleAbility
  | DeclineOrderRevealReaction
  | UseMaelstromReaction
  | UseConclaveFleetReaction
  | PlaceHero
  | RespawnHero
  | DeclineHeroRespawn
  | ChooseHeroRetaliationTarget
  | DeclineHeroRetaliation
  | ResearchFreeHeroTechnology
  | DeclineFreeHeroTechnology
  | SearchCombatDeck
  | UndepleteResourceCards
  | UseWarpGateRelocation
  | DeclineWarpGateRelocation

export type CommandType = Command['@type']
