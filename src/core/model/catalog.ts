// The static rules catalog as served by GET /api/catalog — the engine's own
// CatalogExporter JSON (schemaVersion 79, up from 65 — see the §"schemaVersion 65 -> 75" and
// §"75 -> 79" notes at the bottom of this header; 36 -> 65 was the iteration 17 Brood War catch-up).
// Historical note (schemaVersion 36, up from 31 — iteration 6 catch-up). 32/33/34 each only
// added a new Ability/GainCondition sealed-subtype variant inside the already-loosely-typed
// `abilities`/`outcome` arrays (Parasite's faceUp clause, EMP Shockwave's Archon/Protoss
// conditional bonus, Terran Combat 17/18's worker-move clause) — no UnitDefJson/CardDefJson field
// changed shape for those three. 34 -> 35 (rulesEngine commit d857682, "Assist gap-fix step 1")
// DOES change a field's shape: `UnitDefJson.supportValue` is a real `number` now, never `null` —
// the engine's own `UnitDef.supportValue` collapsed from `Optional<Integer>` to a plain `int`,
// with a new sibling `assist: boolean` now the actual discriminator for the five units that
// cannot target ground or flying (Queen, Defiler, Science Vessel, High Templar, Arbiter — they
// print `supportValue: 0`, same as Scourge, so absence was never a real distinct state). NOTE:
// 35 -> 36 (rulesEngine commit 548e852, "Science Vessel's printed Detector trait") adds one field:
// `UnitDefJson.abilities`, the unit's OWN printed, unconditional traits, as opposed to the ones a
// card or module grants it conditionally. Present (as `[]`) on every unit; non-empty for exactly
// one in the base game — Terran's Science Vessel, `[{"kind": "GrantsDetector"}]`. The engine
// narrows what may sit here to a new `Ability.Innate` marker sub-interface, but the JSON is just
// the same loosely-typed `kind`-tagged ability object the card/module `abilities` arrays already
// carry, so it is modelled the same way here (`unknown[]`, see CardDefJson). NOTE:
// this exporter uses plain `"kind"` tags (not `@kind`) and merges map keys in
// as `"id"` (scalar values become `{id, value}`). See rulesEngine/docs/api-reference.md §9.4.
//
// ── schemaVersion 36 -> 65 (the Brood War arc, engine BW1-BW10) ──────────────────────────────
// The catalog record was RESHAPED, not merely extended, so several of these are breaking reads:
//
//   * Seven per-faction/per-race scalars left the top level for `factionSheets` (and its Brood War
//     twin `broodWarFactionSheets`): `normalOrderTokenCounts`, `specialOrderTokenCounts`,
//     `combatCardHandLimit`, `startingUnits`, `startingWorkers`, `startingTransports`,
//     `moduleSpaceLimit`. Note the re-keying that came with the move: the three that used to be
//     per-RACE (`combatCardHandLimit`, `moduleSpaceLimit`) are now per-FACTION, because a Brood War
//     Leadership card can change them for one faction of a race and not the other.
//   * `PlanetDefJson.areaCount`/`conquestPointValues`/`unitLimitPerArea` collapsed into one
//     `areas: AreaDefJson[]`, which also carries the new `restriction` and `strategic` flags.
//   * `BuildingDefJson.unlocksUnit` (one) became `unlocksUnits` (a list) — a Brood War building
//     can unlock more than one unit.
//   * Every def gained `availability` (`BASE_ONLY`/`BOTH`/`BROOD_WAR_ONLY`). A client that renders
//     the catalog for a base-ruleset game must filter on it, or it will offer Brood War components
//     the engine will refuse with `ComponentNotAvailableUnderRuleset`. Declared OPTIONAL here,
//     along with the five new top-level entries below, for the reason this module’s header already
//     states: a running server may serve stub or older catalog content, and every lookup here
//     degrades rather than throwing. `CatalogIndex.isAvailable(undefined)` answers `true`.
//   * New top-level entries: `installations`, `leadershipCards`, `broodWarUnitOverlays` (units
//     whose stats a Brood War game replaces) and `guardTokenComponentLimit`.
//
// ── schemaVersion 65 -> 75 (engine BW10.10-BW11) ─────────────────────────────────────────────
//   * 66-72: sixteen new `LeadershipCardEffect` kinds on the remaining Stage II and all twelve
//     Stage III Leadership cards' `effects` (see {@link LeadershipCardEffectKind}). No shape change.
//   * 73 (BW11 Event-card seam): `EventCardDefJson` gains a trailing `availability` (`BOTH` for the
//     70 base-game designs, `BROOD_WAR_ONLY` for the 7 Brood War designs, ids 71-77), and the
//     catalog a trailing `broodWarEventDeckRemovalCounts` (`SET-BW-065`), used instead of
//     `eventDeckRemovalCounts` under Brood War. Both optional here, like every BW addition.
//   * 74: a new `EventCardEffectKind`, `GrantsResourceTokensThenOffersFreeRaceTechnology`
//     (Encrypted Data Chip, Xel'Naga Artifact), resolved by the new
//     `EventCardResolution.ReceiveResourceTokensAndFreeTechnologyChoice`.
//   * 75: `EventCardEffectKind` `ExecutesRevealedSpecialOrderOutsidePool` (Desperate Measures,
//     played with `UseDesperateMeasures`).
//
// ── schemaVersion 75 -> 79 (engine BW11 Event cards, rulesEngine #39-#42) ─────────────────────
//   * 76: `DefersOwnLeadershipChoiceUntilOthersReveal` (Subtle Planning, played with
//     `UseSubtlePlanning`), a marker.
//   * 77: `GrantsBattleAbilities` (Heroic Strategy) carrying `abilities`, plus three new
//     `GainCondition` kinds inside them (`AnyOf`, `ExceedsOpposingHealthBy`, `OwnFrontLineIsAnyHero`).
//     Abilities stay loosely typed here (see `CardDefJson.abilities`), so only the effect kind is new.
//   * 78: `ExecutesDefendOrder` (Fortified Position), resolved by `EventCardResolution.DefendOrderChoice`.
//   * 79: `ExecutesUnusedStageIILeadershipCard` (Inspiring Leadership), resolved by
//     `EventCardResolution.ExecuteLeadershipCardChoice`.

import type {
  AreaRestriction,
  ComponentAvailability,
  EventCardKind,
  Faction,
  ModuleType,
  OrderType,
  Race,
  ResourceType,
  Side,
  Stage,
  UnitType,
  BuildingType,
} from './enums.js'

export interface Cost {
  mineral: number
  gas: number
}

export interface IdValue<K, V> {
  id: K
  value: V
}

export type UnitIconSetJson =
  | { kind: 'Specific'; units: string[] }
  | { kind: 'Any' }
  // schemaVersion 65: two new ways a Combat card can name what it matches.
  /** Every unit of one type — Brood War's "any ground unit" / "any flying unit" icons. */
  | { kind: 'OfType'; type: UnitType }
  /** The hero figure a specific Stage II Leadership card grants (BW10.3). */
  | { kind: 'Hero'; card: LeadershipCardIdJson }

/** `engine.state.LeadershipCardId` as the catalog exporter writes it (a composite map key). */
export interface LeadershipCardIdJson {
  faction: Faction
  stage: Stage
  index: number
}

/** schemaVersion 65: one planet area (`engine.catalog.AreaDef`). */
export interface AreaDefJson {
  unitLimit: number
  /** Which unit types may stand here (`UNIT-BW-015`). `ANY` for every base-game area. */
  restriction: AreaRestriction
  /** Brood War (`SPO-BW-037`): an ordinary order placed here executes as a special order. */
  strategic: boolean
  conquestPoints: number
}

/** schemaVersion 65: a per-faction Faction Sheet (`engine.catalog.FactionSheetDef`). */
export interface FactionSheetDefJson {
  id: Faction
  normalOrderTokenCounts: IdValue<OrderType, number>[]
  specialOrderTokenCounts: IdValue<OrderType, number>[]
  combatCardHandLimit: number
  startingUnits: string[]
  startingWorkers: number
  startingTransports: number
  moduleSpaceLimit: number
  /** Brood War (`DEF-BW-050`): how many Defend order tokens this faction has. `0` under the base sheet. */
  defendOrderTokenCount: number
}

/** schemaVersion 65: a board installation (`engine.catalog.InstallationDef`, BW4). */
export interface InstallationDefJson {
  id: string
  race: Race
  printedName: string
  componentCount: number
  unlocksUnits: string[]
}

/**
 * A `LeadershipCardDefJson.effects` entry — the machine-readable half of `cardText`. Named, but
 * otherwise loosely typed for the same reason as {@link EventCardEffectJson}: the console
 * DESCRIBES an effect (it prints `cardText`), it never evaluates one, and the engine keeps adding
 * sealed subtypes. Naming the kinds still lets a switch narrow on the tag. The 29 names mirror
 * `engine.catalog.LeadershipCardEffect`'s permitted records exactly (catalogIndex.test.ts checks
 * the golden catalog's kinds against this list).
 */
export const LEADERSHIP_CARD_EFFECT_KINDS = [
  'ControlsZAxisRoutePlacementForAllPlayersAndGrantsTransportPerRoute',
  'GrantsHero',
  'GrantsPermanentResources',
  'GrantsResourceTokensAtGameStartAndEachRegroupingPhase',
  'GrantsSecondStartingBaseOnePerPlanet',
  'GrantsStarOrderToken',
  'HoldsAnyBuiltUnitOffBoardMovableOnAnyMobilizeReveal',
  'HoldsUnitsOffBoardMovableDuringMobilizeAndBuildableToCard',
  'PlacesInstallationAfterStartingUnitsAndGrantsConquestPointWhileInPlay',
  'PlacesInstallationAfterStartingUnitsAndMayRelocateUnitsAtRegroupingEnd',
  'PlacesInstallationAtResolutionAndGrantsFreeOrderWhileInPlay',
  'SelectsOwnStartingPlanetsAndMayReassignFirstPlayer',
  'UndepletesResourceCardsAtRegroupingEndAndImmuneToOpponentsDepletion',
  // ── Remaining Stage II cards (BW10.10-BW10.13) ──
  'DrawsEventCards',
  'GrantsFreeWorkerOrTransportPerBuildAndDoublesResearchAndSupplyModules',
  'PlacesConquestPointTokensAtResolution',
  'MayRotateOrderStackAtPlanningPhaseEnd',
  // ── Stage III cards (BW11) ──
  'DestroysUpToOneEnemyTransportPerRoute',
  'ExecutesBuildOrderOnAnyPlanetThenRetrievesWorkers',
  'CapsOpponentOrdersOnChosenPlanetNextPlanningPhase',
  'MayExecuteRevealedOrdersAsSpecialNextActionPhase',
  'GrantsTopLevelBuildings',
  'OpponentsLoseConquestPoints',
  'PlacesFreeUnitsAndGrantsPlayAreaAbilities',
  'ForcesOpponentsToRetreatFromChosenPlanet',
  'DoublesOrderPlacementNextPlanningPhase',
  'SkipsThisRegroupingPhaseVictoryChecks',
  'PlacesTransportsAndGrantsTransportImmunityNextRound',
  'SacrificesUnitToDestroyAllUnitsInAreaOnSamePlanet',
] as const

export type LeadershipCardEffectKind = (typeof LEADERSHIP_CARD_EFFECT_KINDS)[number]

export interface LeadershipCardEffectJson {
  kind: LeadershipCardEffectKind
  [field: string]: unknown
}

/**
 * schemaVersion 65: a Leadership card (`engine.catalog.LeadershipCardDef`, BW3.2). The two fields
 * worth reading structurally — is this a hero card, does it stay in the play area — are hoisted to
 * real booleans by the engine itself. `startingUnits`/`startingWorkers`/`startingTransports` are
 * the Stage I cards' own starting forces, which SUPERSEDE the Faction Sheet's (`SET-BW-*`); they
 * are empty/zero on Stage II and III.
 */
export interface LeadershipCardDefJson {
  id: LeadershipCardIdJson
  faction: Faction
  stage: Stage
  printedName: string
  startingUnits: string[]
  startingWorkers: number
  startingTransports: number
  cardText: string
  specialVictoryTrait: boolean
  heroTrait: boolean
  keepInPlayArea: boolean
  effects: LeadershipCardEffectJson[]
}

/**
 * `engine.catalog.TechRequiredUnitUnlock` (M10.1) — a `TechnologyOutcome.PermanentPlayAreaEffect`
 * whose technology unlocks a unit that itself costs destroying friendly units as part of its
 * build cost (`BLG-BG-090`). Field order per the Java record: `unit`, `cost`, `destroys`,
 * `destroyCount`.
 */
export interface TechRequiredUnitUnlock {
  unit: string
  cost: Cost
  destroys: string
  destroyCount: number
}

/**
 * A `TechnologyCard`'s `outcome` — the engine's sealed `TechnologyOutcome` has three kinds
 * (`JoinsCombatDeckAsStandard`/`AsReinforcement`/`PermanentPlayAreaEffect`); kept loose (a `kind`
 * tag plus an index signature) rather than a fully-typed union, per this catalog module's own
 * tolerant-typing convention (a running server may serve a partial/stub catalog). `unlock`
 * (M10.1) is `PermanentPlayAreaEffect`-only — present (a {@link TechRequiredUnitUnlock}) when the
 * unlocked unit has a tech-required destroy cost, `null` otherwise, absent for the other two kinds.
 */
export interface TechnologyOutcomeJson {
  kind: string
  unlock?: TechRequiredUnitUnlock | null
  [field: string]: unknown
}

export type CardDefJson =
  | {
      kind: 'Standard'
      id: number
      printedName: string
      majorAttack: number
      majorHealth: number
      minorAttack: number
      minorHealth: number
      matchingUnits: UnitIconSetJson
      cardText: string
      /** M9 — already on the wire and already missing here; the M9 catch-up mirrored
       *  commands/events/rejections but not the catalog. Battle-modifier/keyword ability data;
       *  catalog-internal, no console feature reads it — kept as `unknown[]`. */
      abilities: unknown[]
      availability: ComponentAvailability
    }
  | {
      kind: 'Reinforcement'
      id: number
      printedName: string
      matchingUnits: UnitIconSetJson
      matchesSupportUnits: boolean
      cardText: string
      abilities: unknown[]
      availability: ComponentAvailability
    }
  | {
      kind: 'TechnologyCard'
      id: number
      printedName: string
      techName: string
      cost: Cost
      outcome: TechnologyOutcomeJson
      cardText: string
      availability: ComponentAvailability
    }

export interface UnitDefJson {
  id: string
  race: Race
  printedName: string
  cost: Cost
  componentCount: number
  type: UnitType
  canTargetGround: boolean
  canTargetFlying: boolean
  /** schemaVersion 35: whether this unit can never be a front-line unit and is instead placed as
   *  a skirmish support (Queen, Defiler, Science Vessel, High Templar, Arbiter) — the real
   *  discriminator now; `supportValue: 0` no longer implies it (Scourge also prints 0). */
  assist: boolean
  /** schemaVersion 35: a plain printed number, never `null` — the engine's own field collapsed
   *  from `Optional<Integer>` to `int` (assist units print `0`, same as Scourge). */
  supportValue: number
  /** schemaVersion 36: this unit's OWN printed, unconditional abilities (`Ability.Innate`), as
   *  opposed to the ones a Combat card or module grants it for one skirmish. Always present,
   *  `[]` for every base-game unit but Terran's Science Vessel, whose `KEY-BG-040` Detector is
   *  printed on the Faction Sheet: `[{"kind": "GrantsDetector"}]`. Loosely typed for the same
   *  reason `CardDefJson.abilities` is — the console never evaluates an ability, it only ever
   *  describes one, and the engine keeps adding sealed subtypes. */
  abilities: unknown[]
  /** schemaVersion 65 — see the header note. */
  availability: ComponentAvailability
}

export interface PlanetDefJson {
  id: string
  printedName: string
  /** schemaVersion 65: **replaces** `areaCount` + `conquestPointValues` + `unitLimitPerArea`. */
  areas: AreaDefJson[]
  connectorSides: Side[]
  availability: ComponentAvailability
}

export interface BuildingDefJson {
  id: string
  race: Race
  printedName: string
  level: number
  cost: Cost
  /** schemaVersion 65: **replaces** the single `unlocksUnit`. */
  unlocksUnits: string[]
  track: BuildingType
  availability: ComponentAvailability
}

export interface ModuleDefJson {
  id: { race: Race; type: ModuleType }
  cost: Cost
  componentCount: number
  /** M10.3 — module-granted abilities; catalog-internal, kept as `unknown[]` (see CardDefJson's
   *  note). */
  abilities: unknown[]
  availability: ComponentAvailability
}

export interface RaceDefJson {
  id: Race
  race: Race
  cost: Cost
  componentCount: number
}

export interface ResourceCardDefJson {
  id: { kind: 'AreaResourceCardId'; planet: string; areaIndex: number }
  type: ResourceType
  capacity: number
}

export interface PermanentResourceDefJson {
  type: ResourceType
  capacity: number
}

/**
 * `engine.catalog.EventCardEffect`'s `kind` tags (33 variants) — the M11.2–M11.6 one-shot
 * command-shaped effect data an `EventCardDefJson.effects` entry carries (empty for the 4 M11.1
 * battle-modifier designs, which use `abilities` instead). Named so a switch over `.kind` can at
 * least narrow the *name*, even though the body below is intentionally permissive (a single
 * shape with every field this console actually reads, plus an index signature) rather than a
 * fully-typed per-variant union — deciding how to display each beautifully is doc 04's rendering
 * nicety, not this stream's job (see `08-drift-alarm.md`'s closing note on this run).
 */
export const EVENT_CARD_EFFECT_KINDS = [
  'IncreasesCombatCardHandLimit',
  'GrantsBonusCombatCardDrawWhenStartingBattle',
  'GrantsBonusCombatCardDrawWhenBattledAgainst',
  'IncreasesEventCardsExecutedPerRegroupingPhase',
  'OffersDrawTwoChooseOneFromDeck',
  'OffersConquestPointForResourceCostAtRegroupingOpen',
  'OffersEventCardDrawAtRegroupingOpen',
  'OffersCombatCardRecoveryAtRegroupingOpen',
  'IgnoresResearchModuleCapForSpecialOrders',
  'GainUnits',
  'GainUnitsOrTransports',
  'DepleteAreas',
  'GrantsWorkersAndOptionallyUndepletesArea',
  'RelocatesOrGrantsTransports',
  'DestroysTransportsOnChosenRoute',
  'SwapsZAxisRouteEndpoints',
  'RelocatesUpToNUnitsToAnyPlanet',
  'GrantsBuildingOrModule',
  'GrantsTechnology',
  'GrantsBonusOrderAtPlanningPhaseOpen',
  'GrantsBonusOrderAtPlanningPhaseClose',
  'AllowsWorkersRecalledBeforeOrderExecution',
  'DiscardsOpponentsEventCard',
  'StealsAndExecutesOpponentsEventCard',
  'DrawsAndExecutesTopEventCard',
  'GrantsConquestPointAndReshufflesIntoDeck',
  'OffersConquestPointOrExecutesAnotherEventCard',
  // BW11 (Encrypted Data Chip, Xel'Naga Artifact): `tokens`, `tokensOfChosenType`,
  // `technologyByRace` (an `IdValue<Race, string>[]`).
  'GrantsResourceTokensThenOffersFreeRaceTechnology',
  // BW11 (Desperate Measures, `UseDesperateMeasures`): a marker, no fields.
  'ExecutesRevealedSpecialOrderOutsidePool',
  // BW11 (Subtle Planning, `UseSubtlePlanning`): a marker, no fields.
  'DefersOwnLeadershipChoiceUntilOthersReveal',
  // BW11 (Heroic Strategy): `abilities`, a standing battle grant while it is the active Strategy card.
  'GrantsBattleAbilities',
  // BW11 (Fortified Position): a marker; resolved by `DefendOrderChoice`.
  'ExecutesDefendOrder',
  // BW11 (Inspiring Leadership): a marker; resolved by `ExecuteLeadershipCardChoice`.
  'ExecutesUnusedStageIILeadershipCard',
] as const

export type EventCardEffectKind = (typeof EVENT_CARD_EFFECT_KINDS)[number]

/** `EventCardEffect.GainUnits.options` / `GainUnitsOrTransports.unitOptions` element — shape not
 *  confirmed against exported JSON yet, kept fully permissive. */
export interface UnitGiftOptionJson {
  [field: string]: unknown
}

export interface EventCardEffectJson {
  kind: EventCardEffectKind
  /** `IncreasesCombatCardHandLimit.amount` / `IncreasesEventCardsExecutedPerRegroupingPhase.amount` */
  amount?: number
  /** `OffersConquestPointForResourceCostAtRegroupingOpen.cost` */
  cost?: Cost
  /** `OffersConquestPointForResourceCostAtRegroupingOpen.conquestPoints` */
  conquestPoints?: number
  /** `OffersCombatCardRecoveryAtRegroupingOpen.maxCards` */
  maxCards?: number
  /** `GainUnits.options` */
  options?: UnitGiftOptionJson[]
  /** `GainUnitsOrTransports.unitOptions` */
  unitOptions?: UnitGiftOptionJson[]
  /** `GainUnitsOrTransports.transportRouteCount` */
  transportRouteCount?: number
  /** `DepleteAreas.maxAreas` */
  maxAreas?: number
  /** `RelocatesUpToNUnitsToAnyPlanet.maxUnits` */
  maxUnits?: number
  /** `RelocatesOrGrantsTransports.maxTransportsToRelocate` */
  maxTransportsToRelocate?: number
  [field: string]: unknown
}

export interface EventCardDefJson {
  id: number
  printedName: string
  kind: EventCardKind
  stage: Stage
  keepInPlayArea: boolean
  cardText: string
  /** M11.1 — battle-modifier designs only (Advanced Reconnaissance, Flawless Defense/Attack Plan,
   *  Retreat); empty otherwise. Catalog-internal, kept as `unknown[]`. */
  abilities: unknown[]
  /** M11.2 — true for exactly the 8 Strategy designs. */
  strategy: boolean
  /** M11.2–M11.6 — the one-shot command-shaped effect data; empty for the 4 M11.1
   *  battle-modifier designs (which carry `abilities` instead). */
  effects: EventCardEffectJson[]
  /** schemaVersion 73: `BOTH` for the 70 base-game designs, `BROOD_WAR_ONLY` for the 7 Brood War
   *  designs (ids 71-77). Optional for an older server; filter with `CatalogIndex.isAvailable`. */
  availability?: ComponentAvailability
}

/**
 * `engine.catalog.SpecialVictoryObjective` (gap-fix) — 4 sealed variants, plain `"kind"` tag per
 * this exporter's convention. `AreasControlledAtLeast(count, areaKind)` — Raynor's normal-victory
 * gap-fill. The two single-`int`-field variants (`BasesOnDistinctPlanetsAtLeast`,
 * `FullyControlsDistinctPlanetsAtLeast`) do NOT unwrap to a bare scalar despite being 1-component
 * records — the exporter's `sealedKindOf` check runs before its id-unwrap rule, so every sealed
 * variant keeps its `{kind, ...}` object shape. Aldaris has no entry in `specialVictoryObjectives`
 * at all (by design — no faction-specific special objective).
 */
export type SpecialVictoryObjectiveJson =
  | { kind: 'AreasControlledAtLeast'; count: number; areaKind: 'RESOURCE' | 'CONQUEST_POINT' }
  | { kind: 'BasesOnDistinctPlanetsAtLeast'; count: number }
  | { kind: 'FullyControlsDistinctPlanetsAtLeast'; count: number }
  | { kind: 'ControlsMoreAreasThanEveryOpponent' }

/**
 * A `specialVictoryObjectives` row. ⚠ NOT an {@link IdValue}: `CatalogExporter.mergeIdEntry` folds
 * the map key in as a sibling `id` field whenever the value serializes to an object, and a sealed
 * variant always does (the `kind`-tagging pass runs before the id-unwrap rule). Aldaris has no row
 * at all, by design.
 */
export type SpecialVictoryObjectiveRowJson = SpecialVictoryObjectiveJson & { id: Faction }

export interface CatalogJson {
  schemaVersion: number
  cards: CardDefJson[]
  units: UnitDefJson[]
  planets: PlanetDefJson[]
  buildings: BuildingDefJson[]
  workers: RaceDefJson[]
  transports: RaceDefJson[]
  bases: RaceDefJson[]
  modules: ModuleDefJson[]
  resourceCards: ResourceCardDefJson[]
  permanentResources: PermanentResourceDefJson[]
  eventCards: EventCardDefJson[]
  ordersPerRound: number
  factionCardPool: IdValue<Faction, number[]>[]
  eventDeckRemovalCounts: IdValue<number, number>[]
  /** Gap-fix — per-faction Special Victory objective; Aldaris deliberately has no entry. */
  specialVictoryObjectives: SpecialVictoryObjectiveRowJson[]
  // ── schemaVersion 65 (the Brood War arc) ───────────────────────────────────
  /**
   * The base-ruleset Faction Sheets. **Replaces** the seven top-level per-faction/per-race
   * scalars listed in this file's header — read `factionSheets` for all of them now.
   */
  factionSheets: FactionSheetDefJson[]
  /** The Brood War Faction Sheets. Same shape, different printed numbers; use these iff the
   *  game's `ruleset.broodWar` is set. */
  broodWarFactionSheets: FactionSheetDefJson[]
  /** Units whose stats a Brood War game REPLACES. Overlay these onto `units` by `id` when
   *  `ruleset.broodWar` is set; leave `units` alone otherwise. */
  broodWarUnitOverlays: UnitDefJson[]
  installations: InstallationDefJson[]
  leadershipCards: LeadershipCardDefJson[]
  /** The shared guard-token supply (`DEF-BW-030`) — 12 across all players, not per player. */
  guardTokenComponentLimit: number
  /** schemaVersion 73 (`SET-BW-065`): player count -> cards removed from each of Stage I/II, used
   *  instead of `eventDeckRemovalCounts` under Brood War. Optional for an older server. */
  broodWarEventDeckRemovalCounts?: IdValue<number, number>[]
}
