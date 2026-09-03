// The static rules catalog as served by GET /api/catalog — the engine's own
// CatalogExporter JSON (schemaVersion 65, up from 36 — the Brood War catch-up).
//
// ## 36 -> 65 is the expansion's catalog, and it RESHAPES sections rather than only adding them
//
// The engine's BW1 milestone ("Component data & catalog schema") is where most of the jump comes
// from, and three of its changes are breaking, not additive. They were silently wrong here for as
// long as this file said 36 — a consumer reading a renamed field gets `undefined`, which is the
// same class of defect as the payment-shape break `model/commands.ts` documents:
//
//  - **`PlanetDefJson`'s three parallel index-aligned lists collapsed into one.** `areaCount`,
//    `conquestPointValues` and `unitLimitPerArea` are gone; `areas` is a list of {@link AreaDefJson},
//    one per area, carrying the same two numbers plus Brood War's own two printed facts
//    (`restriction`, `strategic`). See `engine.catalog.AreaDef` (Decision D9).
//  - **`BuildingDefJson.unlocksUnit` became `unlocksUnits`, a LIST** (`BLG-BW-095`, Finding F3): a
//    Brood War building level can print more than one unit image (Terran Barracks III shows
//    Marine/Firebat/Medic/Ghost), so every base-game entry became a one-element list.
//  - **The seven per-faction/per-race top-level tables became one `factionSheets` table.**
//    `normalOrderTokenCounts`, `specialOrderTokenCounts`, `combatCardHandLimit`, `startingUnits`,
//    `startingWorkers`, `startingTransports` and `moduleSpaceLimit` are no longer top-level keys;
//    each is a field of a {@link FactionSheetJson} row, keyed by FACTION. `moduleSpaceLimit` in
//    particular changed its key: it was per-RACE and is now per-faction, because Brood War gives
//    the two factions of a race different sheets (`broodWarFactionSheets`).
//
// The additive half: every ruleset-varying section now carries a `ComponentAvailability`
// (`SET-BW-007`), and there are four new sections — `broodWarFactionSheets`,
// `broodWarUnitOverlays`, `installations`, `leadershipCards` — plus the scalar
// `guardTokenComponentLimit`.
//
// Earlier notes, kept because they still explain fields below. 32/33/34 each only added a new
// Ability/GainCondition sealed-subtype variant inside the already-loosely-typed
// `abilities`/`outcome` arrays (Parasite's faceUp clause, EMP Shockwave's Archon/Protoss
// conditional bonus, Terran Combat 17/18's worker-move clause) — no UnitDefJson/CardDefJson field
// changed shape for those three. 34 -> 35 (rulesEngine commit d857682, "Assist gap-fix step 1")
// DOES change a field's shape: `UnitDefJson.supportValue` is a real `number` now, never `null` —
// the engine's own `UnitDef.supportValue` collapsed from `Optional<Integer>` to a plain `int`,
// with a new sibling `assist: boolean` now the actual discriminator for the five units that
// cannot target ground or flying (Queen, Defiler, Science Vessel, High Templar, Arbiter — they
// print `supportValue: 0`, same as Scourge, so absence was never a real distinct state). 35 -> 36
// (rulesEngine commit 548e852, "Science Vessel's printed Detector trait") adds one field:
// `UnitDefJson.abilities`, the unit's OWN printed, unconditional traits, as opposed to the ones a
// card or module grants it conditionally. Present (as `[]`) on every unit; non-empty for exactly
// one in the base game — Terran's Science Vessel, `[{"kind": "GrantsDetector"}]`. The engine
// narrows what may sit here to a new `Ability.Innate` marker sub-interface, but the JSON is just
// the same loosely-typed `kind`-tagged ability object the card/module `abilities` arrays already
// carry, so it is modelled the same way here (`unknown[]`, see CardDefJson). NOTE:
// this exporter uses plain `"kind"` tags (not `@kind`) and merges map keys in
// as `"id"` (scalar values become `{id, value}`). See rulesEngine/docs/api-reference.md §9.4.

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

export type UnitIconSetJson = { kind: 'Specific'; units: string[] } | { kind: 'Any' }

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
  availability: ComponentAvailability
}

/**
 * `engine.catalog.AreaDef` — one printed area of a planet. This record is what replaced
 * `PlanetDefJson`'s three parallel, index-aligned lists (see this module's header): `unitLimit` is
 * the old `unitLimitPerArea[i]` (`UNIT-BG-010`/`020`) and `conquestPoints` the old
 * `conquestPointValues[i]` (`0` where an area prints no conquest-point icon at all), while
 * `restriction` (`UNIT-BW-015`) and `strategic` (`SPO-BW-037`) are the two genuinely new Brood War
 * facts. Every base-game area is `ANY`/non-strategic.
 */
export interface AreaDefJson {
  unitLimit: number
  restriction: AreaRestriction
  strategic: boolean
  conquestPoints: number
}

export interface PlanetDefJson {
  id: string
  printedName: string
  /** One entry per area, in printed area-index order — `areas.length` is the old `areaCount`. */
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
  /** `BLG-BW-095` — a LIST since the Brood War catch-up, because a Brood War building level can
   *  print several unit images (Terran Barracks III: Marine/Firebat/Medic/Ghost). Every base-game
   *  level is a one-element list; it is never empty for a building. */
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
 * `engine.catalog.EventCardEffect`'s `kind` tags (27 variants) — the M11.2–M11.6 one-shot
 * command-shaped effect data an `EventCardDefJson.effects` entry carries (empty for the 4 M11.1
 * battle-modifier designs, which use `abilities` instead). Named so a switch over `.kind` can at
 * least narrow the *name*, even though the body below is intentionally permissive (a single
 * shape with every field this console actually reads, plus an index signature) rather than a
 * fully-typed per-variant union — deciding how to display each beautifully is doc 04's rendering
 * nicety, not this stream's job (see `08-drift-alarm.md`'s closing note on this run).
 */
export type EventCardEffectKind =
  | 'IncreasesCombatCardHandLimit'
  | 'GrantsBonusCombatCardDrawWhenStartingBattle'
  | 'GrantsBonusCombatCardDrawWhenBattledAgainst'
  | 'IncreasesEventCardsExecutedPerRegroupingPhase'
  | 'OffersDrawTwoChooseOneFromDeck'
  | 'OffersConquestPointForResourceCostAtRegroupingOpen'
  | 'OffersEventCardDrawAtRegroupingOpen'
  | 'OffersCombatCardRecoveryAtRegroupingOpen'
  | 'IgnoresResearchModuleCapForSpecialOrders'
  | 'GainUnits'
  | 'GainUnitsOrTransports'
  | 'DepleteAreas'
  | 'GrantsWorkersAndOptionallyUndepletesArea'
  | 'RelocatesOrGrantsTransports'
  | 'DestroysTransportsOnChosenRoute'
  | 'SwapsZAxisRouteEndpoints'
  | 'RelocatesUpToNUnitsToAnyPlanet'
  | 'GrantsBuildingOrModule'
  | 'GrantsTechnology'
  | 'GrantsBonusOrderAtPlanningPhaseOpen'
  | 'GrantsBonusOrderAtPlanningPhaseClose'
  | 'AllowsWorkersRecalledBeforeOrderExecution'
  | 'DiscardsOpponentsEventCard'
  | 'StealsAndExecutesOpponentsEventCard'
  | 'DrawsAndExecutesTopEventCard'
  | 'GrantsConquestPointAndReshufflesIntoDeck'
  | 'OffersConquestPointOrExecutesAnotherEventCard'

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
 * `engine.catalog.FactionSheetDef` — one faction's printed Faction Sheet, and the row that
 * replaced seven separate top-level per-faction/per-race tables (see this module's header).
 *
 * `moduleSpaceLimit` (`MOD-BG-010`) is the one field whose KEY changed rather than only its home:
 * it used to be per-RACE, and is per-faction now, because `broodWarFactionSheets` gives the two
 * factions of a race different sheets — Aldaris prints 5 in the base game and 6 in Brood War.
 * `defendOrderTokenCount` (`DEF-BW-*`) is `0` on every base-game sheet.
 */
export interface FactionSheetJson {
  id: Faction
  normalOrderTokenCounts: IdValue<OrderType, number>[]
  specialOrderTokenCounts: IdValue<OrderType, number>[]
  combatCardHandLimit: number
  startingUnits: string[]
  startingWorkers: number
  startingTransports: number
  moduleSpaceLimit: number
  defendOrderTokenCount: number
}

/**
 * `engine.catalog.InstallationDef` (`INST-BW-010`…`050`) — a base-like token that controls an area
 * but yields no resources. `unlocksUnits` mirrors {@link BuildingDefJson}'s field exactly: the unit
 * types this installation unlocks wherever it stands (`INST-BW-050`), non-empty only for the
 * Infested Command Center. Brood War only — the base-game catalog ships this section empty.
 */
export interface InstallationDefJson {
  id: string
  race: Race
  printedName: string
  componentCount: number
  unlocksUnits: string[]
}

/**
 * A `LeadershipCardDefJson.effects` entry — the same loosely-typed, `kind`-tagged shape as
 * {@link EventCardEffectJson}, and for the same reason: the console describes an effect (it prints
 * `cardText`), it never evaluates one, and the engine keeps adding sealed subtypes. The kinds are
 * named so a switch can at least narrow the name.
 */
export type LeadershipCardEffectKind =
  | 'ControlsZAxisRoutePlacementForAllPlayersAndGrantsTransportPerRoute'
  | 'GrantsHero'
  | 'GrantsPermanentResources'
  | 'GrantsResourceTokensAtGameStartAndEachRegroupingPhase'
  | 'GrantsSecondStartingBaseOnePerPlanet'
  | 'GrantsStarOrderToken'
  | 'HoldsAnyBuiltUnitOffBoardMovableOnAnyMobilizeReveal'
  | 'HoldsUnitsOffBoardMovableDuringMobilizeAndBuildableToCard'
  | 'PlacesInstallationAfterStartingUnitsAndGrantsConquestPointWhileInPlay'
  | 'PlacesInstallationAfterStartingUnitsAndMayRelocateUnitsAtRegroupingEnd'
  | 'PlacesInstallationAtResolutionAndGrantsFreeOrderWhileInPlay'
  | 'SelectsOwnStartingPlanetsAndMayReassignFirstPlayer'
  | 'UndepletesResourceCardsAtRegroupingEndAndImmuneToOpponentsDepletion'

export interface LeadershipCardEffectJson {
  kind: LeadershipCardEffectKind
  [field: string]: unknown
}

/**
 * `engine.catalog.LeadershipCardDef` (`LEAD-BW-*`) — one Brood War Leadership card. Its `id` is the
 * only composite id in the catalog that is not a bare string or int: `{faction, stage, index}`.
 * `startingUnits`/`startingWorkers`/`startingTransports` are the Stage I cards' own starting
 * forces, which SUPERSEDE the Faction Sheet's (`SET-BW-*`); they are empty/zero on Stage II and III.
 */
export interface LeadershipCardDefJson {
  id: { faction: Faction; stage: Stage; index: number }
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
 * A `specialVictoryObjectives` row. ⚠ NOT an {@link IdValue}: the exporter merges the map key in as
 * a sibling `id` field rather than nesting the value under `value`, because the value is a sealed
 * variant and the `kind`-tagging pass runs first. Aldaris has no row at all, by design.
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
  specialVictoryObjectives: SpecialVictoryObjectiveRowJson[]
  /** The base-game Faction Sheets — see {@link FactionSheetJson} for the seven top-level tables
   *  this one row type replaced. */
  factionSheets: FactionSheetJson[]
  /** The Brood War Faction Sheets, same shape, consulted instead of `factionSheets` under the
   *  Brood War ruleset (`SET-BW-*`). Their `startingUnits`/`startingWorkers` are empty/zero
   *  because a Brood War game's starting forces are printed on the Stage I Leadership card
   *  instead (see {@link LeadershipCardDefJson}). */
  broodWarFactionSheets: FactionSheetJson[]
  /** Per-unit Brood War overlays — a full {@link UnitDefJson} that REPLACES the base-game row of
   *  the same id under the Brood War ruleset (e.g. the Archon's revised profile). */
  broodWarUnitOverlays: UnitDefJson[]
  installations: InstallationDefJson[]
  leadershipCards: LeadershipCardDefJson[]
  /** `GUARD-BW-*` — the printed number of guard tokens in the box, shared across all players. */
  guardTokenComponentLimit: number
}
