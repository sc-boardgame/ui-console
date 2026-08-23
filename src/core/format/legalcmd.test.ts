import { describe, expect, it } from 'vitest'
import { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson } from '../model/catalog.js'
import type { Command, DestroyUnit, MoveUnit, PlaceOrder, PlayEventCard } from '../model/commands.js'
import type { EventCardState, PlayerView } from '../model/view.js'
import { sampleMidGameView } from './fixtures.js'
import { buildLegalCommands } from './legalcmd.js'
import { RESOLUTION_LIST_CAP } from '../commands/resolutionEditor.js'

/** A minimal, self-contained catalog (mirrors screens.test.ts's `minimalCatalog`, kept local
 *  here rather than shared so this file has no cross-dependency on another stream's fixtures).
 *  Carries one event card ('Emergency Repairs', #30) — the redaction test's stand-in for a
 *  card that must never be named once it is `DrawnUnread`. */
function minimalCatalog(overrides: Partial<CatalogJson> = {}): CatalogIndex {
  const base: CatalogJson = {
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
    eventCards: [
      { id: 30, printedName: 'Emergency Repairs', kind: 'NORMAL', stage: 'I', keepInPlayArea: false, cardText: 'Draw an event card.', abilities: [], strategy: false, effects: [] },
    ],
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
  return new CatalogIndex(base)
}

const catalog = minimalCatalog()

function placeOrder(planet: string, type: PlaceOrder['type'] = 'BUILD', special = false): PlaceOrder {
  return { '@type': 'PlaceOrder', player: 'raynor', type, planet, special }
}

function moveUnit(index: number, destAreaIndex: number): MoveUnit {
  return {
    '@type': 'MoveUnit',
    player: 'raynor',
    order: { owner: 'raynor', type: 'MOBILIZE', special: false, index: 0 },
    unit: { owner: 'raynor', type: 'terran_marine', index },
    destAreaIndex,
  }
}

function destroyUnit(index: number): DestroyUnit {
  return { '@type': 'DestroyUnit', player: 'raynor', unit: { owner: 'raynor', type: 'terran_marine', index } }
}

function playEventCard(cards: number[]): PlayEventCard {
  return { '@type': 'PlayEventCard', player: 'raynor', cards, resolutions: [] }
}

describe('buildLegalCommands — empty state', () => {
  it('renders one clear line, never a blank screen', () => {
    expect(buildLegalCommands([], null, catalog)).toEqual(['no legal commands right now'])
  })
})

describe('buildLegalCommands — grouping and counts', () => {
  const legal: Command[] = [
    placeOrder('char'),
    placeOrder('tarsonis', 'RESEARCH', true),
    moveUnit(1, 2),
    destroyUnit(3),
    destroyUnit(4),
    destroyUnit(5),
  ]
  const text = buildLegalCommands(legal, sampleMidGameView(), catalog).join('\n')

  it('states the overall total', () => {
    expect(text).toContain('6 legal command(s):')
  })

  it('groups by @type with a count per group', () => {
    expect(text).toContain('PlaceOrder — 2')
    expect(text).toContain('MoveUnit — 1')
    expect(text).toContain('DestroyUnit — 3')
  })

  it('orders groups by game phase (Planning before Mobilize before voluntary destruction)', () => {
    const placeIdx = text.indexOf('PlaceOrder — 2')
    const moveIdx = text.indexOf('MoveUnit — 1')
    const destroyIdx = text.indexOf('DestroyUnit — 3')
    expect(placeIdx).toBeGreaterThanOrEqual(0)
    expect(moveIdx).toBeGreaterThan(placeIdx)
    expect(destroyIdx).toBeGreaterThan(moveIdx)
  })

  it('renders each individual command through labelCommand', () => {
    expect(text).toContain('place a special RESEARCH order on tarsonis')
    expect(text).toContain('place a BUILD order on char')
    expect(text).toContain('move terran_marine #1 to area 2')
  })
})

describe('buildLegalCommands — over-cap path', () => {
  const total = RESOLUTION_LIST_CAP + 50
  const legal: Command[] = Array.from({ length: total }, (_, i) => destroyUnit(i))
  const lines = buildLegalCommands(legal, null, catalog)
  const text = lines.join('\n')

  it('states the true total in the group header, not the capped count', () => {
    expect(text).toContain(`DestroyUnit — ${total.toLocaleString('en-US')}`)
  })

  it('lists exactly RESOLUTION_LIST_CAP individual command lines, never more', () => {
    const commandLines = lines.filter((l) => l.trim().startsWith('· '))
    expect(commandLines).toHaveLength(RESOLUTION_LIST_CAP)
  })

  it('carries a notice stating exactly how many were omitted — nothing dropped silently', () => {
    expect(text).toContain(`showing ${RESOLUTION_LIST_CAP} of ${total.toLocaleString('en-US')}`)
    expect(text).toContain('any legal value may be entered directly')
  })
})

describe('buildLegalCommands — REDACTION', () => {
  it('a DrawnUnread event card is never named, even as a PlayEventCard resolution target', () => {
    const base = sampleMidGameView()
    const eventCards: EventCardState[] = [
      ...base.state.eventCards.map((e) => e.value),
      { id: 30, location: { '@kind': 'DrawnUnread', player: 'raynor' } },
    ]
    const view: PlayerView = {
      ...base,
      state: {
        ...base.state,
        eventCards: eventCards.map((v) => ({ key: v.id, value: v })),
      },
    }
    // A legal PlayEventCard whose resolution targets the hidden card #30 — defensively
    // constructed (the real server would never offer this), mirroring eventcards.test.ts's
    // REDACTION tests: proving the render path can't leak the name even if it showed up.
    const legal: Command[] = [
      {
        '@type': 'PlayEventCard',
        player: 'raynor',
        cards: [40],
        resolutions: [{ key: 40, value: { '@kind': 'ExecuteAnotherEventCardChoice', card: 30 } }],
      },
    ]
    const text = buildLegalCommands(legal, view, catalog).join('\n')
    expect(text).not.toContain('Emergency Repairs')
    expect(text).toContain('an unread event card (#30)')
  })
})

describe('buildLegalCommands — degrades without a view', () => {
  it('still renders (LabelCtx.view absent) for command types that need no view context', () => {
    const legal: Command[] = [playEventCard([40])]
    const text = buildLegalCommands(legal, null, catalog).join('\n')
    expect(text).toContain('PlayEventCard — 1')
    expect(text).toContain('execute event card #40')
  })
})
