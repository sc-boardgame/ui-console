// The static rules catalog as served by GET /api/catalog — the engine's own
// CatalogExporter JSON (schemaVersion 16). NOTE: this exporter uses plain `"kind"` tags
// (not `@kind`) and merges map keys in as `"id"` (scalar values become `{id, value}`).
// See rulesEngine/docs/api-reference.md §9.4.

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
    }
  | {
      kind: 'Reinforcement'
      id: number
      printedName: string
      matchingUnits: UnitIconSetJson
      matchesSupportUnits: boolean
      cardText: string
    }
  | {
      kind: 'TechnologyCard'
      id: number
      printedName: string
      techName: string
      cost: Cost
      outcome: { kind: string; [field: string]: unknown }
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
  supportValue: number | null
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

export interface EventCardDefJson {
  id: number
  printedName: string
  kind: EventCardKind
  stage: Stage
  keepInPlayArea: boolean
  cardText: string
}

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
}
