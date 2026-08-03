// The static rules catalog as served by GET /api/catalog — the engine's own
// CatalogExporter JSON (schemaVersion 36, up from 31 — iteration 6 catch-up). 32/33/34 each only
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

import type {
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
    }
  | {
      kind: 'Reinforcement'
      id: number
      printedName: string
      matchingUnits: UnitIconSetJson
      matchesSupportUnits: boolean
      cardText: string
      abilities: unknown[]
    }
  | {
      kind: 'TechnologyCard'
      id: number
      printedName: string
      techName: string
      cost: Cost
      outcome: TechnologyOutcomeJson
      cardText: string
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
}

export interface PlanetDefJson {
  id: string
  printedName: string
  areaCount: number
  conquestPointValues: number[]
  connectorSides: Side[]
  unitLimitPerArea: number[]
}

export interface BuildingDefJson {
  id: string
  race: Race
  printedName: string
  level: number
  cost: Cost
  unlocksUnit: string
  track: BuildingType
}

export interface ModuleDefJson {
  id: { race: Race; type: ModuleType }
  cost: Cost
  componentCount: number
  /** M10.3 — module-granted abilities; catalog-internal, kept as `unknown[]` (see CardDefJson's
   *  note). */
  abilities: unknown[]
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

export interface CatalogJson {
  schemaVersion: number
  cards: CardDefJson[]
  units: UnitDefJson[]
  planets: PlanetDefJson[]
  normalOrderTokenCounts: IdValue<OrderType, number>[]
  specialOrderTokenCounts: IdValue<OrderType, number>[]
  buildings: BuildingDefJson[]
  workers: RaceDefJson[]
  transports: RaceDefJson[]
  bases: RaceDefJson[]
  modules: ModuleDefJson[]
  resourceCards: ResourceCardDefJson[]
  permanentResources: PermanentResourceDefJson[]
  eventCards: EventCardDefJson[]
  combatCardHandLimit: IdValue<Race, number>[]
  ordersPerRound: number
  factionCardPool: IdValue<Faction, number[]>[]
  startingUnits: IdValue<Faction, string[]>[]
  startingWorkers: IdValue<Faction, number>[]
  startingTransports: IdValue<Faction, number>[]
  eventDeckRemovalCounts: IdValue<number, number>[]
  /** M10.3 — each race's own combined Faction-Sheet module-space cap (Protoss 5, Terran 5, Zerg
   *  3), checked against the sum of a `Player.moduleCounts` player's module counts. */
  moduleSpaceLimit: IdValue<Race, number>[]
  /** Gap-fix — per-faction Special Victory objective; Aldaris deliberately has no entry. */
  specialVictoryObjectives: IdValue<Faction, SpecialVictoryObjectiveJson>[]
}
