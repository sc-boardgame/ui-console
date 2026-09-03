// doc 02 §4 — the two composer additions needed to `compose PurchaseTechnology` /
// `compose ChooseSpecialResearchCapability` usefully: `techName` suggestions sourced from the
// viewer's OWN `technologyDeck` (never another seat's — no redaction leak), and `choice`
// suggestions annotating `TECH_CARD_TO_HAND`'s precondition.

import { describe, expect, it } from 'vitest'
import { sampleMidGameView } from '../format/fixtures.js'
import { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson } from '../model/catalog.js'
import type { FieldSpec } from './catalogOfCommands.js'
import { subFieldsOf, suggestionsFor } from './composer.js'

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
    // Catalog schemaVersion 65 (Brood War): the seven per-faction scalars moved into
    // `factionSheets`; these four entries and the guard-token cap are new.
    factionSheets: [],
    broodWarFactionSheets: [],
    broodWarUnitOverlays: [],
    installations: [],
    leadershipCards: [],
    guardTokenComponentLimit: 12,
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
          { kind: 'TechnologyCard', id: 101, printedName: 'Siege Tech', techName: 'Siege Tech', cost: { mineral: 2, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '', availability: 'BOTH' },
          { kind: 'TechnologyCard', id: 102, printedName: 'Siege Tech', techName: 'Siege Tech', cost: { mineral: 2, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '', availability: 'BOTH' },
          { kind: 'TechnologyCard', id: 201, printedName: 'Cloaking Field', techName: 'Cloaking Field', cost: { mineral: 1, gas: 3 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '', availability: 'BOTH' },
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

// Engine commit `b7d2bc8` renamed `PlacePlanet.Attachment`'s middle component
// `existingSide` → `existingPlanetPrintedSide` AND changed its meaning (compass direction ->
// printed connector side, pre-rotation). The manual composer builds this sub-field's wire key
// straight from `subFieldsOf('attachment')[1].name` (see `tui/composeFlow.ts`'s
// `buildFromSubFields`), so composing an attachment against an engine at or after `b7d2bc8` sends
// a 400 the instant this drifts back to the pre-rename name. Pinned here so the next rename is
// caught the moment it happens, not the next time someone runs `compose PlacePlanet` by hand.
describe('subFieldsOf — attachment (PlacePlanet.Attachment, engine b7d2bc8 catch-up)', () => {
  it('builds the wire key as existingPlanetPrintedSide, never the pre-rename existingSide', () => {
    const subs = subFieldsOf('attachment')
    expect(subs).not.toBeNull()
    const names = subs!.map((s) => s.name)
    expect(names).toEqual(['existingPlanet', 'existingPlanetPrintedSide', 'newPlanetPrintedSide'])
    expect(names).not.toContain('existingSide')
  })

  it("existingPlanetPrintedSide's prompt describes a printed side, not a compass direction", () => {
    const subs = subFieldsOf('attachment')!
    const existingSide = subs.find((s) => s.name === 'existingPlanetPrintedSide')
    expect(existingSide?.prompt).toBeDefined()
    expect(existingSide!.prompt!).toContain('printed connector side')
    expect(existingSide!.prompt!).toContain('NOT a compass direction')
  })
})
