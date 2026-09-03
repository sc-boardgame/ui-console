// Coverage for the iteration-5 CatalogIndex accessors (moduleSpaceLimit, technologyOutcome,
// techNamesInDeck, and the eventCardDef/buildingDef aliases) — the one non-trivial parsing
// helper this stream added (techNamesInDeck dedupes by technology name, first-seen order,
// skipping non-technology/unknown ids rather than throwing).

import { describe, expect, it } from 'vitest'
import { CatalogIndex } from './catalogIndex.js'
import type { CatalogJson, FactionSheetDefJson } from './model/catalog.js'
import type { Faction } from './model/enums.js'

function minimalCatalog(overrides: Partial<CatalogJson> = {}): CatalogJson {
  return {
    schemaVersion: 31,
    cards: [],
    units: [],
    planets: [],
    buildings: [],
    workers: [],
    transports: [],
    bases: [],
    modules: [],
    resourceCards: [],
    permanentResources: [],
    eventCards: [],
    ordersPerRound: 3,
    factionCardPool: [],
    eventDeckRemovalCounts: [],
    specialVictoryObjectives: [],
    // Catalog schemaVersion 65: the seven per-faction scalars moved into these sheets, and four
    // more top-level entries appeared. See src/core/model/catalog.ts's header.
    factionSheets: [],
    broodWarFactionSheets: [],
    broodWarUnitOverlays: [],
    installations: [],
    leadershipCards: [],
    guardTokenComponentLimit: 12,
    ...overrides,
  }
}

/** A Faction Sheet with everything at zero but the one field a test cares about. */
function sheet(id: Faction, overrides: Partial<FactionSheetDefJson> = {}): FactionSheetDefJson {
  return {
    id,
    normalOrderTokenCounts: [],
    specialOrderTokenCounts: [],
    combatCardHandLimit: 0,
    startingUnits: [],
    startingWorkers: 0,
    startingTransports: 0,
    moduleSpaceLimit: 0,
    defendOrderTokenCount: 0,
    ...overrides,
  }
}

// schemaVersion 65 moved this cap from per-RACE to per-FACTION, because a Brood War Leadership
// card can change it for one faction of a race and not the other.
describe('CatalogIndex.moduleSpaceLimit', () => {
  it('looks up a faction, undefined when absent', () => {
    const idx = new CatalogIndex(
      minimalCatalog({
        factionSheets: [
          sheet('RAYNOR', { moduleSpaceLimit: 5 }),
          sheet('OVERMIND', { moduleSpaceLimit: 3 }),
        ],
      }),
    )
    expect(idx.moduleSpaceLimit('RAYNOR')).toBe(5)
    expect(idx.moduleSpaceLimit('OVERMIND')).toBe(3)
    expect(idx.moduleSpaceLimit('TASSADAR')).toBeUndefined()
  })
})

describe('CatalogIndex ruleset awareness', () => {
  const raw = minimalCatalog({
    units: [
      {
        id: 'protoss_archon',
        race: 'PROTOSS',
        printedName: 'Archon',
        cost: { mineral: 0, gas: 2 },
        componentCount: 3,
        type: 'GROUND',
        canTargetGround: true,
        canTargetFlying: false,
        assist: false,
        supportValue: 1,
        abilities: [],
        availability: 'BOTH',
      },
    ],
    broodWarUnitOverlays: [
      {
        id: 'protoss_archon',
        race: 'PROTOSS',
        printedName: 'Archon',
        cost: { mineral: 0, gas: 2 },
        componentCount: 3,
        type: 'GROUND',
        canTargetGround: true,
        // The overlay's whole point: Brood War reprints this unit with different stats.
        canTargetFlying: true,
        assist: false,
        supportValue: 1,
        abilities: [],
        availability: 'BOTH',
      },
    ],
    factionSheets: [sheet('TASSADAR', { combatCardHandLimit: 6 })],
    broodWarFactionSheets: [sheet('TASSADAR', { combatCardHandLimit: 7, defendOrderTokenCount: 1 })],
  })

  it('serves base stats and the base Faction Sheet by default', () => {
    const idx = new CatalogIndex(raw)
    expect(idx.broodWar).toBe(false)
    expect(idx.unit('protoss_archon')?.canTargetFlying).toBe(false)
    expect(idx.handLimit('TASSADAR')).toBe(6)
    expect(idx.factionSheet('TASSADAR')?.defendOrderTokenCount).toBe(0)
  })

  it('applies the Brood War unit overlay and sheet when told the game is Brood War', () => {
    const idx = new CatalogIndex(raw, { broodWar: true })
    expect(idx.unit('protoss_archon')?.canTargetFlying).toBe(true)
    expect(idx.handLimit('TASSADAR')).toBe(7)
    expect(idx.factionSheet('TASSADAR')?.defendOrderTokenCount).toBe(1)
  })

  it('isAvailable answers for the ruleset it was built for', () => {
    const base = new CatalogIndex(raw)
    const bw = new CatalogIndex(raw, { broodWar: true })
    expect(base.isAvailable('BASE_ONLY')).toBe(true)
    expect(base.isAvailable('BROOD_WAR_ONLY')).toBe(false)
    expect(bw.isAvailable('BASE_ONLY')).toBe(false)
    expect(bw.isAvailable('BROOD_WAR_ONLY')).toBe(true)
    expect(base.isAvailable('BOTH')).toBe(true)
    expect(bw.isAvailable('BOTH')).toBe(true)
    // A catalog old enough to omit the field is not a reason to hide the component.
    expect(base.isAvailable(undefined)).toBe(true)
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
            availability: 'BOTH',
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
            availability: 'BOTH',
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
          availability: 'BOTH',
        },
        {
          kind: 'TechnologyCard',
          id: 102,
          printedName: 'Neural Parasite',
          techName: 'neural_parasite',
          cost: { mineral: 2, gas: 1 },
          outcome: { kind: 'PermanentPlayAreaEffect', unlock: null },
          cardText: '',
          availability: 'BOTH',
        },
        {
          kind: 'TechnologyCard',
          id: 110,
          printedName: 'Psionic Storm',
          techName: 'psionic_storm',
          cost: { mineral: 3, gas: 2 },
          outcome: { kind: 'JoinsCombatDeckAsStandard' },
          cardText: '',
          availability: 'BOTH',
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
          availability: 'BOTH',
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
        factionSheets: [sheet('MENGSK', { startingTransports: 1 }), sheet('OVERMIND', { startingTransports: 1 })],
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
            unlocksUnits: ['terran_marine'],
            track: 'FIRST',
            availability: 'BOTH',
          },
        ],
      }),
    )
    expect(idx.buildingDef('terran_barracks')).toEqual(idx.building('terran_barracks'))
  })
})
