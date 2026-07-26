// doc 02 §4 — the two composer additions needed to `compose PurchaseTechnology` /
// `compose ChooseSpecialResearchCapability` usefully: `techName` suggestions sourced from the
// viewer's OWN `technologyDeck` (never another seat's — no redaction leak), and `choice`
// suggestions annotating `TECH_CARD_TO_HAND`'s precondition.

import { describe, expect, it } from 'vitest'
import { sampleMidGameView } from '../format/fixtures.js'
import { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson } from '../model/catalog.js'
import type { FieldSpec } from './catalogOfCommands.js'
import { suggestionsFor } from './composer.js'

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

const techNameField: FieldSpec = { name: 'techName', kind: 'enum', prompt: 'Which technology?', suggestFrom: 'catalog' }
const choiceField: FieldSpec = {
  name: 'choice',
  kind: 'enum',
  enumValues: ['DRAW_EVENT_CARD', 'TECH_CARD_TO_HAND'],
  prompt: 'Which capability?',
}

describe('suggestionsFor — techName', () => {
  it('suggests the distinct technology names in the viewer\'s OWN technologyDeck', () => {
    const view = sampleMidGameView()
    // raynor (the viewer) owns two copies of one design plus one of another.
    view.state.players = view.state.players.map((p) =>
      p.key === 'raynor' ? { ...p, value: { ...p.value, technologyDeck: [101, 102, 201] } } : p,
    )
    const catalog = new CatalogIndex(
      minimalCatalog({
        cards: [
          { kind: 'TechnologyCard', id: 101, printedName: 'Siege Tech', techName: 'Siege Tech', cost: { mineral: 2, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' },
          { kind: 'TechnologyCard', id: 102, printedName: 'Siege Tech', techName: 'Siege Tech', cost: { mineral: 2, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' },
          { kind: 'TechnologyCard', id: 201, printedName: 'Cloaking Field', techName: 'Cloaking Field', cost: { mineral: 1, gas: 3 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' },
        ],
      }),
    )
    const suggestions = suggestionsFor(techNameField, { view, catalog, seat: 'raynor' })
    expect(suggestions.map((s) => s.value)).toEqual(['Siege Tech', 'Cloaking Field'])
    expect(suggestions.map((s) => s.label)).toEqual(['Siege Tech', 'Cloaking Field'])
  })

  it('yields nothing for another seat (owner-only in the view — no redaction leak)', () => {
    const view = sampleMidGameView()
    const catalog = new CatalogIndex(minimalCatalog())
    // kerrigan's technologyDeck arrives empty in a redacted view regardless of what she holds.
    const suggestions = suggestionsFor(techNameField, { view, catalog, seat: 'kerrigan' })
    expect(suggestions).toEqual([])
  })

  it('returns [] without a view/catalog/seat rather than throwing', () => {
    expect(suggestionsFor(techNameField, {})).toEqual([])
    expect(suggestionsFor(techNameField, { seat: 'raynor' })).toEqual([])
  })
})

describe('suggestionsFor — choice (ChooseSpecialResearchCapability)', () => {
  it('offers both SpecialResearchCapability values, annotating TECH_CARD_TO_HAND\'s precondition', () => {
    const suggestions = suggestionsFor(choiceField, {})
    expect(suggestions.map((s) => s.value)).toEqual(['DRAW_EVENT_CARD', 'TECH_CARD_TO_HAND'])
    expect(suggestions[0]?.label).toBe('DRAW_EVENT_CARD')
    expect(suggestions[1]?.label).toBe('TECH_CARD_TO_HAND (only after a combat-deck technology purchase this order)')
  })
})

describe('suggestionsFor — unaffected enum fields still use the plain enumValues path', () => {
  it('an ordinary enum field (e.g. faction-shaped) maps enumValues to bare {value,label}', () => {
    const field: FieldSpec = { name: 'faction', kind: 'enum', enumValues: ['RAYNOR', 'MENGSK'], prompt: 'Which faction?' }
    expect(suggestionsFor(field, {})).toEqual([
      { value: 'RAYNOR', label: 'RAYNOR' },
      { value: 'MENGSK', label: 'MENGSK' },
    ])
  })
})
