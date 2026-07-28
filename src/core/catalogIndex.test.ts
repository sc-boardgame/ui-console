// Coverage for the iteration-5 CatalogIndex accessors (moduleSpaceLimit, technologyOutcome,
// techNamesInDeck, and the eventCardDef/buildingDef aliases) — the one non-trivial parsing
// helper this stream added (techNamesInDeck dedupes by technology name, first-seen order,
// skipping non-technology/unknown ids rather than throwing).

import { describe, expect, it } from 'vitest'
import { CatalogIndex } from './catalogIndex.js'
import type { CatalogJson } from './model/catalog.js'

function minimalCatalog(overrides: Partial<CatalogJson> = {}): CatalogJson {
  return {
    schemaVersion: 31,
    cards: [],
    units: [],
    planets: [],
    normalOrderTokenCounts: [],
    specialOrderTokenCounts: [],
    buildings: [],
    workers: [],
    transports: [],
    bases: [],
    modules: [],
    resourceCards: [],
    permanentResources: [],
    eventCards: [],
    combatCardHandLimit: [],
    ordersPerRound: 3,
    factionCardPool: [],
    startingUnits: [],
    startingWorkers: [],
    startingTransports: [],
    eventDeckRemovalCounts: [],
    moduleSpaceLimit: [],
    specialVictoryObjectives: [],
    ...overrides,
  }
}

describe('CatalogIndex.moduleSpaceLimit', () => {
  it('looks up a race, undefined when absent', () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        moduleSpaceLimit: [
          { id: 'TERRAN', value: 5 },
          { id: 'ZERG', value: 3 },
        ],
      }),
    )
    expect(idx.moduleSpaceLimit('TERRAN')).toBe(5)
    expect(idx.moduleSpaceLimit('ZERG')).toBe(3)
    expect(idx.moduleSpaceLimit('PROTOSS')).toBeUndefined()
  })
})

describe('CatalogIndex.technologyOutcome', () => {
  it('returns the outcome for a technology card, undefined for a non-technology card or unknown id', () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        cards: [
          {
            kind: 'TechnologyCard',
            id: 101,
            printedName: 'Neural Parasite',
            techName: 'neural_parasite',
            cost: { mineral: 2, gas: 1 },
            outcome: { kind: 'PermanentPlayAreaEffect', unlock: null },
            cardText: '',
          },
          {
            kind: 'Standard',
            id: 1,
            printedName: 'Assault',
            majorAttack: 3,
            majorHealth: 3,
            minorAttack: 1,
            minorHealth: 1,
            matchingUnits: { kind: 'Any' },
            cardText: '',
            abilities: [],
          },
        ],
      }),
    )
    expect(idx.technologyOutcome(101)).toEqual({ kind: 'PermanentPlayAreaEffect', unlock: null })
    expect(idx.technologyOutcome(1)).toBeUndefined()
    expect(idx.technologyOutcome(999)).toBeUndefined()
  })
})

describe('CatalogIndex.techNamesInDeck', () => {
  const idx = new CatalogIndex(
    minimalCatalog({
      cards: [
        {
          kind: 'TechnologyCard',
          id: 101,
          printedName: 'Neural Parasite',
          techName: 'neural_parasite',
          cost: { mineral: 2, gas: 1 },
          outcome: { kind: 'PermanentPlayAreaEffect', unlock: null },
          cardText: '',
        },
        {
          kind: 'TechnologyCard',
          id: 102,
          printedName: 'Neural Parasite',
          techName: 'neural_parasite',
          cost: { mineral: 2, gas: 1 },
          outcome: { kind: 'PermanentPlayAreaEffect', unlock: null },
          cardText: '',
        },
        {
          kind: 'TechnologyCard',
          id: 110,
          printedName: 'Psionic Storm',
          techName: 'psionic_storm',
          cost: { mineral: 3, gas: 2 },
          outcome: { kind: 'JoinsCombatDeckAsStandard' },
          cardText: '',
        },
        {
          kind: 'Standard',
          id: 1,
          printedName: 'Assault',
          majorAttack: 3,
          majorHealth: 3,
          minorAttack: 1,
          minorHealth: 1,
          matchingUnits: { kind: 'Any' },
          cardText: '',
          abilities: [],
        },
      ],
    }),
  )

  it('dedupes multiple copies of the same named technology, preserving first-seen order', () => {
    expect(idx.techNamesInDeck([101, 102, 110])).toEqual(['neural_parasite', 'psionic_storm'])
  })

  it('skips non-technology and unknown ids rather than throwing', () => {
    expect(idx.techNamesInDeck([1, 999, 110])).toEqual(['psionic_storm'])
  })

  it('empty deck yields empty result', () => {
    expect(idx.techNamesInDeck([])).toEqual([])
  })
})

describe('CatalogIndex.startingTransports', () => {
  it('looks up a faction, undefined when absent', () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        startingTransports: [
          { id: 'MENGSK', value: 1 },
          { id: 'OVERMIND', value: 1 },
        ],
      }),
    )
    expect(idx.startingTransports('MENGSK')).toBe(1)
    expect(idx.startingTransports('ALDARIS')).toBeUndefined()
  })
})

describe('CatalogIndex.factionCardPool', () => {
  it("returns a faction's full Combat+Technology CardId roster", () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        factionCardPool: [
          { id: 'MENGSK', value: [1, 2, 3, 101] },
          { id: 'OVERMIND', value: [201, 202] },
        ],
      }),
    )
    expect(idx.factionCardPool('MENGSK')).toEqual([1, 2, 3, 101])
    expect(idx.factionCardPool('OVERMIND')).toEqual([201, 202])
  })

  it('an absent faction (or an absent table entirely) yields [], not a throw', () => {
    const idx = new CatalogIndex(minimalCatalog({ factionCardPool: [{ id: 'OVERMIND', value: [201] }] }))
    expect(idx.factionCardPool('MENGSK')).toEqual([])
    const empty = new CatalogIndex(minimalCatalog())
    expect(empty.factionCardPool('MENGSK')).toEqual([])
  })
})

describe('eventCardDef / buildingDef aliases', () => {
  it('eventCardDef mirrors eventCard', () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        eventCards: [
          {
            id: 5,
            printedName: 'Double Time',
            kind: 'NORMAL',
            stage: 'I',
            keepInPlayArea: false,
            cardText: 'text',
            abilities: [],
            strategy: false,
            effects: [],
          },
        ],
      }),
    )
    expect(idx.eventCardDef(5)).toEqual(idx.eventCard(5))
    expect(idx.eventCardDef(5)?.strategy).toBe(false)
  })

  it('buildingDef mirrors building', () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        buildings: [
          {
            id: 'terran_barracks',
            race: 'TERRAN',
            printedName: 'Barracks',
            level: 1,
            cost: { mineral: 2, gas: 0 },
            unlocksUnit: 'terran_marine',
            track: 'FIRST',
          },
        ],
      }),
    )
    expect(idx.buildingDef('terran_barracks')).toEqual(idx.building('terran_barracks'))
  })
})
