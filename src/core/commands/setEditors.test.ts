import { describe, expect, it } from 'vitest'
import { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson, FactionSheetDefJson } from '../model/catalog.js'
import type {
  PlaceStartingForces,
  PlayEventCard,
  UndepleteResourceCards,
  UseSpecializedStrategy,
  UseWarpGateRelocation,
} from '../model/commands.js'
import type { Faction } from '../model/enums.js'
import type { PlayerView } from '../model/view.js'
import {
  recoverableCardChoices,
  startingForcesRows,
  startingUnitRoster,
  undepleteCap,
  undepleteResourceCardChoices,
  unitListChoices,
  unitListVerb,
  withCards,
  withUnits,
  withResolution,
  withUndepleteCards,
} from './setEditors.js'

// Local fixtures: `src/core/format/fixtures.ts` belongs to another stream.
function viewWithPiles(piles: { hand?: number[]; discardPile?: number[]; combatCardDrawPile?: number[] }): PlayerView {
  return {
    player: 'player1',
    state: {
      players: [
        {
          key: 'player1',
          value: {
            hand: piles.hand ?? [],
            discardPile: piles.discardPile ?? [],
            combatCardDrawPile: piles.combatCardDrawPile ?? [],
          },
        },
      ],
    },
  } as unknown as PlayerView
}

// doc 03 §2.2: Specialized Strategy recovers from the DISCARD PILE or the DRAW PILE, never from
// hand — a sibling builder, not a parameter on `cardSetChoices`.
describe('recoverableCardChoices', () => {
  it('lists the discard pile then the draw pile, labeling each row with its source', () => {
    const choices = recoverableCardChoices(viewWithPiles({ hand: [99], discardPile: [1], combatCardDrawPile: [2] }), [])
    expect(choices.map((c) => c.value)).toEqual([1, 2])
    expect(choices[0]?.label).toContain('discard')
    expect(choices[1]?.label).toContain('draw pile')
    // Never the hand — that is `cardSetChoices`' source, and a different rule.
    expect(choices.map((c) => c.value)).not.toContain(99)
  })

  it('preselects the canonical recovery the engine offered', () => {
    const choices = recoverableCardChoices(viewWithPiles({ discardPile: [1, 5], combatCardDrawPile: [7] }), [5, 7])
    expect(choices.map((c) => c.checked)).toEqual([false, true, true])
  })

  // Redaction: `combatCardDrawPile` is owner-only. The wire ships it populated in your own view
  // and EMPTY in everyone else's — this branches on that emptiness, never on comparing the
  // viewer to the owner, so it cannot surface what the server withheld.
  it('an empty own-draw-pile (another seat\'s redacted view) simply yields no draw-pile rows', () => {
    const redacted = recoverableCardChoices(viewWithPiles({ discardPile: [1, 2], combatCardDrawPile: [] }), [])
    expect(redacted.map((c) => c.value)).toEqual([1, 2])
    expect(redacted.every((c) => c.label.includes('discard'))).toBe(true)
  })

  it('yields nothing at all when both piles are empty (or the seat is not in the view)', () => {
    expect(recoverableCardChoices(viewWithPiles({}), [])).toEqual([])
    expect(recoverableCardChoices({ player: 'ghost', state: { players: [] } } as unknown as PlayerView, [])).toEqual([])
  })
})

describe('withCards', () => {
  it('updates UseSpecializedStrategy.cards without touching the rest of the command', () => {
    const cmd: UseSpecializedStrategy = {
      '@type': 'UseSpecializedStrategy',
      player: 'player1',
      card: 47,
      cards: [1],
    }
    const next = withCards(cmd, [2, 3])
    expect(next).toEqual({ '@type': 'UseSpecializedStrategy', player: 'player1', card: 47, cards: [2, 3] })
    expect(cmd.cards).toEqual([1])
  })
})

describe('withResolution', () => {
  const base: PlayEventCard = { '@type': 'PlayEventCard', player: 'player1', cards: [21, 43], resolutions: [] }

  it('adds a resolution keyed by card, keeping `cards` order', () => {
    const withSecond = withResolution(base, 43, { '@kind': 'UndepleteAreaChoice', area: null })
    const both = withResolution(withSecond, 21, {
      '@kind': 'GainUnitsChoice',
      optionIndex: 0,
      planet: 'char',
      areaIndex: 1,
    })
    expect(both.resolutions.map((e) => e.key)).toEqual([21, 43])
  })

  it('replaces an existing entry rather than duplicating the key', () => {
    const once = withResolution(base, 21, { '@kind': 'ChooseRouteChoice', route: 1 })
    const twice = withResolution(once, 21, { '@kind': 'ChooseRouteChoice', route: 2 })
    expect(twice.resolutions).toHaveLength(1)
    expect(twice.resolutions[0]?.value).toEqual({ '@kind': 'ChooseRouteChoice', route: 2 })
  })

  it('removes an entry when the resolution is undefined, leaving [] not a missing field', () => {
    const once = withResolution(base, 21, { '@kind': 'ChooseRouteChoice', route: 1 })
    const cleared = withResolution(once, 21, undefined)
    expect(cleared.resolutions).toEqual([])
    expect(Object.prototype.hasOwnProperty.call(cleared, 'resolutions')).toBe(true)
  })

  it('does not mutate the input command', () => {
    withResolution(base, 21, { '@kind': 'ChooseRouteChoice', route: 1 })
    expect(base.resolutions).toEqual([])
  })
})

// ── GAL-BW-145 — where the starting roster comes from ─────────────────────────────────────────
//
// Reported live: an Overmind player holding *Endless Hunger* (1 Zergling + 2 Hydralisk) was shown
// the base Faction Sheet's five units and could place only three. `startingForcesRows` read the
// sheet unconditionally; under Brood War the roster lives on the chosen Stage I Leadership card
// (LEAD-BW-060) and a Brood War sheet's `startingUnits` is structurally empty. Because
// `PlaceStartingForces.unitAreaIndexes` is index-aligned to the roster and sized by it, a listing
// that is LONGER than the real roster is not cosmetic: its extra rows match no legal candidate and
// can never be placed. These four cases are that rule, from both sides of the ruleset.

function rosterCatalog(): CatalogIndex {
  const emptySheet = (id: Faction): FactionSheetDefJson => ({
    id,
    normalOrderTokenCounts: [],
    specialOrderTokenCounts: [],
    combatCardHandLimit: 0,
    startingUnits: [],
    startingWorkers: 0,
    startingTransports: 0,
    moduleSpaceLimit: 0,
    defendOrderTokenCount: 0,
  })
  const unit = (id: string, printedName: string) =>
    ({ id, printedName, availability: 'BOTH' }) as unknown as CatalogJson['units'][number]
  const card = (index: number, printedName: string, startingUnits: string[]) =>
    ({
      id: { faction: 'OVERMIND', stage: 'I', index },
      faction: 'OVERMIND',
      stage: 'I',
      printedName,
      startingUnits,
      startingWorkers: 0,
      startingTransports: 1,
      cardText: '',
      specialVictoryTrait: false,
      heroTrait: false,
      keepInPlayArea: false,
      effects: [],
    }) as unknown as CatalogJson['leadershipCards'][number]

  return new CatalogIndex({
    schemaVersion: 65,
    cards: [],
    units: [unit('zerg_zergling', 'Zergling'), unit('zerg_hydralisk', 'Hydralisk')],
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
    // The real printed data: the base sheet's five, and Brood War's structurally empty one.
    factionSheets: [
      {
        ...emptySheet('OVERMIND'),
        startingUnits: [
          'zerg_zergling',
          'zerg_zergling',
          'zerg_zergling',
          'zerg_zergling',
          'zerg_hydralisk',
        ],
      },
    ],
    broodWarFactionSheets: [emptySheet('OVERMIND')],
    broodWarUnitOverlays: [],
    installations: [],
    leadershipCards: [
      card(0, 'The Overmind', ['zerg_zergling', 'zerg_zergling', 'zerg_zergling', 'zerg_hydralisk', 'zerg_hydralisk']),
      card(1, 'Endless Hunger', ['zerg_zergling', 'zerg_hydralisk', 'zerg_hydralisk']),
    ],
    guardTokenComponentLimit: 12,
  })
}

function rosterView(broodWar: boolean, chosenLeadershipCards: unknown[] = []): PlayerView {
  return {
    player: 'p1',
    state: {
      ruleset: { broodWar, variants: [] },
      players: [{ key: 'p1', value: { id: 'p1', faction: 'OVERMIND', chosenLeadershipCards } }],
    },
  } as unknown as PlayerView
}

const NO_ASSIGNMENT = {
  '@type': 'PlaceStartingForces',
  player: 'p1',
  unitAreaIndexes: [],
  transportRoute: 0,
} as unknown as PlaceStartingForces

describe('startingUnitRoster (GAL-BW-145)', () => {
  it('base game: the Faction Sheet, in printed order', () => {
    expect(startingUnitRoster(rosterView(false), rosterCatalog())).toEqual([
      'zerg_zergling',
      'zerg_zergling',
      'zerg_zergling',
      'zerg_zergling',
      'zerg_hydralisk',
    ])
  })

  it('Brood War: the chosen Stage I Leadership card, NOT the sheet — the reported defect', () => {
    const view = rosterView(true, [{ faction: 'OVERMIND', stage: 'I', index: 1 }])
    // Endless Hunger's three, not the base sheet's five: the two extra rows had no legal candidate
    // to match and were unplaceable.
    expect(startingUnitRoster(view, rosterCatalog())).toEqual([
      'zerg_zergling',
      'zerg_hydralisk',
      'zerg_hydralisk',
    ])
  })

  it('Brood War: a different Stage I card is a different roster — the card is really consulted', () => {
    const view = rosterView(true, [{ faction: 'OVERMIND', stage: 'I', index: 0 }])
    expect(startingUnitRoster(view, rosterCatalog())).toHaveLength(5)
    expect(startingUnitRoster(view, rosterCatalog())[3]).toBe('zerg_hydralisk')
  })

  it('a scenario: the printed force to place now, and nothing while another player places his', () => {
    const view = rosterView(true)
    view.state.ruleset.variants = ['EYE_OF_THE_STORM']
    const force = { planet: 'torus', units: ['zerg_hydralisk'] }
    const placing = (player: string) => {
      view.state.flow = { stack: [{ '@kind': 'SetupFrame', pendingStartingForces: [{ player, force, workers: 0 }] }] } as unknown as PlayerView['state']['flow']
      return startingUnitRoster(view, rosterCatalog())
    }
    expect(placing('p1')).toEqual(['zerg_hydralisk'])
    expect(placing('p2')).toEqual([])
  })

  it('Brood War: a later-stage card is not a Stage I roster, and no card at all yields nothing', () => {
    const stageII = rosterView(true, [{ faction: 'OVERMIND', stage: 'II', index: 0 }])
    expect(startingUnitRoster(stageII, rosterCatalog())).toEqual([])
    expect(startingUnitRoster(rosterView(true), rosterCatalog())).toEqual([])
    // Never a guess: no catalog, or a seat missing from the view, is an empty listing.
    expect(startingUnitRoster(rosterView(false), undefined)).toEqual([])
    expect(
      startingUnitRoster({ player: 'ghost', state: { ruleset: { broodWar: false, variants: [] }, players: [] } } as unknown as PlayerView, rosterCatalog()),
    ).toEqual([])
  })
})

describe('startingForcesRows', () => {
  it('is index-aligned to the roster it resolved, and labels each row from the catalog', () => {
    const view = rosterView(true, [{ faction: 'OVERMIND', stage: 'I', index: 1 }])
    const rows = startingForcesRows(
      { ...NO_ASSIGNMENT, unitAreaIndexes: [2, 0, 1] } as PlaceStartingForces,
      view,
      rosterCatalog(),
    )
    expect(rows.map((r) => r.label)).toEqual(['Zergling', 'Hydralisk', 'Hydralisk'])
    expect(rows.map((r) => r.areaIndex)).toEqual([2, 0, 1])
  })

  it('an assignment shorter than the roster reads area 0, never a dropped row', () => {
    const rows = startingForcesRows(NO_ASSIGNMENT, rosterView(false), rosterCatalog())
    expect(rows).toHaveLength(5)
    expect(rows.every((r) => r.areaIndex === 0)).toBe(true)
  })
})

// ui-browser #72: the board state the report was filed from — player1 holds Riches Of Aiur and
// owns three area cards, one of them (Halcyon area 2) partially depleted.
function undepleteView(): PlayerView {
  const area = (planet: string, areaIndex: number) => ({ '@kind': 'AreaResourceCardId' as const, planet, areaIndex })
  const card = (planet: string, areaIndex: number, owner: string) => ({
    key: area(planet, areaIndex),
    value: { id: area(planet, areaIndex), owner },
  })
  return {
    player: 'player1',
    state: {
      players: [
        { key: 'player1', value: { chosenLeadershipCards: [{ faction: 'ALDARIS', stage: 'I', index: 2 }] } },
        { key: 'player2', value: { chosenLeadershipCards: [{ faction: 'KERRIGAN', stage: 'I', index: 0 }] } },
      ],
      planets: [
        { key: 'halcyon', value: { id: 'halcyon', depletion: ['NONE', 'NONE', 'PARTIALLY_DEPLETED'] } },
        { key: 'gehenna_station', value: { id: 'gehenna_station', depletion: ['NONE', 'PARTIALLY_DEPLETED', 'NONE'] } },
        { key: 'paladino_belt', value: { id: 'paladino_belt', depletion: ['NONE', 'NONE', 'NONE', 'NONE'] } },
      ],
      resourceCards: [
        card('halcyon', 1, 'player1'),
        card('halcyon', 2, 'player1'),
        card('gehenna_station', 1, 'player2'),
        card('paladino_belt', 0, 'player1'),
      ],
    },
  } as unknown as PlayerView
}

describe('undepleteResourceCardChoices', () => {
  it("lists only the viewer's own partially depleted area cards", () => {
    const choices = undepleteResourceCardChoices(undepleteView(), [])
    expect(choices.map((c) => c.value)).toEqual([{ '@kind': 'AreaResourceCardId', planet: 'halcyon', areaIndex: 2 }])
    expect(choices[0]?.label).toBe('halcyon area 2')
    expect(choices[0]?.checked).toBe(false)
  })

  it('preselects the canonical set the engine offered', () => {
    const choices = undepleteResourceCardChoices(undepleteView(), [
      { '@kind': 'AreaResourceCardId', planet: 'halcyon', areaIndex: 2 },
    ])
    expect(choices.map((c) => c.checked)).toEqual([true])
  })

  it('names planets through the catalog when one is given', () => {
    const catalog = { planetName: (id: string) => (id === 'halcyon' ? 'Halcyon' : id) } as unknown as CatalogIndex
    expect(undepleteResourceCardChoices(undepleteView(), [], catalog)[0]?.label).toBe('Halcyon area 2')
  })
})

describe('undepleteCap', () => {
  const catalog = {
    leadershipCard: (id: { faction: string }) =>
      id.faction === 'ALDARIS'
        ? { effects: [{ kind: 'UndepletesResourceCardsAtRegroupingEndAndImmuneToOpponentsDepletion', maxCardsPerRegroupingPhase: 2 }] }
        : { effects: [] },
  } as unknown as CatalogIndex

  it("reads the cap off the viewer's own chosen Leadership card", () => {
    expect(undepleteCap(undepleteView(), catalog)).toBe(2)
  })

  it('is undefined without a catalog', () => {
    expect(undepleteCap(undepleteView())).toBeUndefined()
  })
})

describe('withUndepleteCards', () => {
  it('replaces the set without touching the rest of the command', () => {
    const cmd: UndepleteResourceCards = { '@type': 'UndepleteResourceCards', player: 'player1', cards: [] }
    const area = { '@kind': 'AreaResourceCardId' as const, planet: 'halcyon', areaIndex: 2 }
    expect(withUndepleteCards(cmd, [area])).toEqual({ ...cmd, cards: [area] })
    expect(cmd.cards).toEqual([])
  })
})

// The Warp Gate / Covert Operations / Conclave Fleet moves share Retreat's `unitList` editor, which
// used to list only units in an open battle's area — so outside a battle it offered nothing.
describe('unitListChoices', () => {
  const zealot = (index: number) => ({ owner: 'player1', type: 'zealot', index })
  const warp: UseWarpGateRelocation = {
    '@type': 'UseWarpGateRelocation',
    player: 'player1',
    units: [zealot(1), zealot(2)],
    planet: 'halcyon',
    areaIndex: 0,
  }
  const noBattle = { player: 'player1', state: { flow: { stack: [] }, units: [] } } as unknown as PlayerView

  it("offers a non-Retreat command's own canonical units, all ticked, with no battle open", () => {
    const choices = unitListChoices(noBattle, warp)
    expect(choices.map((c) => c.value)).toEqual([zealot(1), zealot(2)])
    expect(choices.every((c) => c.checked)).toBe(true)
    expect(choices[0]?.label).toBe('zealot #1')
  })

  it('still reads the battle area for Retreat', () => {
    const retreat = { '@type': 'Retreat', player: 'player1', units: [zealot(1)], destAreaIndex: 0 } as never
    expect(unitListChoices(noBattle, retreat)).toEqual([])
  })

  it('names the action per command and narrows the set without touching the destination', () => {
    expect(unitListVerb(warp)).toBe('warp')
    expect(withUnits(warp, [zealot(2)])).toEqual({ ...warp, units: [zealot(2)] })
  })
})
