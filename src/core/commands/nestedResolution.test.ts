// The End Draws Near / Informant executing a card that needs a resolution of its own: the engine
// enumerates the executed card's resolution into the same map (LegalCommandGenerator
// .recursiveEventCardResolutions), so the menu must collapse such a bucket into the editor and the
// editor must walk the executed card as a further step.
import { describe, expect, it } from 'vitest'
import type { EventCardResolution, PlayEventCard } from '../model/commands.js'
import type { PlayerView } from '../model/view.js'
import type { CatalogJson, EventCardDefJson, EventCardEffectJson } from '../model/catalog.js'
import { CatalogIndex } from '../catalogIndex.js'
import { buildMenuTree } from './grouping.js'
import { labelCommand } from './labels.js'
import {
  executedCardOf,
  nextResolutionStep,
  pruneUnreachedResolutions,
  resolutionModelsFor,
  selectionFrom,
  toResolution,
} from './resolutionEditor.js'
import { withResolution } from './setEditors.js'

function def(effects: EventCardEffectJson[], id: number, printedName: string): EventCardDefJson {
  return {
    id,
    printedName,
    kind: 'NORMAL' as EventCardDefJson['kind'],
    stage: 'ONE' as EventCardDefJson['stage'],
    keepInPlayArea: false,
    cardText: '',
    abilities: [],
    strategy: false,
    effects,
  }
}

const END = def([{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }], 68, 'The End Draws Near')
const END_TOO = def([{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }], 69, 'The End Draws Near')
const STALL = def([{ kind: 'GrantsConquestPointAndReshufflesIntoDeck', conquestPoints: 1 }], 60, 'Stalling Tactic')
const ASSAULT = def([{ kind: 'RelocatesUpToNUnitsToAnyPlanet', maxUnits: 2 }], 63, 'Surprise Assault')
const MAELSTROM = def([{ kind: 'DestroysTransportsOnChosenRoute' }], 49, 'Stellar Maelstrom')
const INFORMANT = def([{ kind: 'StealsAndExecutesOpponentsEventCard' }], 45, 'Informant')
const SABOTEUR = def([{ kind: 'DiscardsOpponentsEventCard' }], 44, 'Saboteur')

const catalog = new CatalogIndex({
  schemaVersion: 79,
  cards: [],
  units: [{ id: 'zerg_scourge', printedName: 'Scourge' }],
  planets: [{ id: 'char', printedName: 'Char' }],
  buildings: [],
  modules: [],
  resourceCards: [],
  permanentResources: [],
  eventCards: [END, END_TOO, STALL, ASSAULT, MAELSTROM, INFORMANT, SABOTEUR],
} as unknown as CatalogJson)

const view = {
  player: 'player1',
  state: {
    flow: { round: 1, firstPlayer: 'player1', turnOrder: ['player1'], stack: [] },
    routes: [],
    units: [],
    eventCards: [68, 60, 63].map((id) => ({ key: id, value: { id, location: { '@kind': 'Revealed', player: 'player1' } } })),
  },
} as unknown as PlayerView

const scourge = (index: number) => ({ owner: 'player1', type: 'zerg_scourge', index })

function play(resolutions: [number, EventCardResolution][]): PlayEventCard {
  return {
    '@type': 'PlayEventCard',
    player: 'player1',
    cards: [68],
    resolutions: resolutions.map(([key, value]) => ({ key, value })),
  }
}

// What the engine offers for one revealed The End Draws Near beside Stalling Tactic and Surprise
// Assault: the conquest point, Stalling Tactic (no resolution), and Surprise Assault crossed with
// every unit × destination.
const legal: PlayEventCard[] = [
  play([[68, { '@kind': 'GainConquestPointChoice' }]]),
  play([[68, { '@kind': 'ExecuteAnotherEventCardChoice', card: 60 }]]),
  ...[0, 1].flatMap((i) =>
    [0, 1].map((area) =>
      play([
        [63, { '@kind': 'RelocateUnitsChoice', units: [scourge(i)], planet: 'char', areaIndex: area }],
        [68, { '@kind': 'ExecuteAnotherEventCardChoice', card: 63 }],
      ]),
    ),
  ),
]

const ctx = { catalog, view, player: 'player1' }

describe('Event cards that execute another card', () => {
  it('executedCardOf follows The End Draws Near and Informant, not Saboteur', () => {
    expect(executedCardOf(END, { '@kind': 'ExecuteAnotherEventCardChoice', card: 63 })).toBe(63)
    expect(executedCardOf(END, { '@kind': 'GainConquestPointChoice' })).toBeUndefined()
    expect(executedCardOf(INFORMANT, { '@kind': 'ChooseOpponentsEventCardChoice', card: 49 })).toBe(49)
    expect(executedCardOf(SABOTEUR, { '@kind': 'ChooseOpponentsEventCardChoice', card: 49 })).toBeUndefined()
  })

  it('the menu collapses the bucket into the editor instead of listing look-alike leaves', () => {
    const tree = buildMenuTree(legal, { catalog, view })
    expect(tree).toHaveLength(1)
    const leaf = tree[0]!
    expect(leaf.kind).toBe('leaf')
    expect(leaf.kind === 'leaf' && leaf.collapsedCount).toBe(6)
  })

  it('a plain pick (nothing executed needs a resolution) stays one leaf per offer', () => {
    const tree = buildMenuTree(legal.slice(0, 2), { catalog, view })
    expect(tree.map((n) => n.kind)).toEqual(['leaf', 'leaf'])
    expect(tree.every((n) => n.kind === 'leaf' && n.collapsedCount === undefined)).toBe(true)
  })

  it('an offered card that needs its own resolution is executable in the model', () => {
    const [model] = resolutionModelsFor(
      68,
      END,
      [
        { '@kind': 'ExecuteAnotherEventCardChoice', card: 60 },
        { '@kind': 'ExecuteAnotherEventCardChoice', card: 63 },
      ],
      ctx,
    )
    if (model?.kind !== 'endDrawsNear') throw new Error('expected endDrawsNear')
    expect(model.executable.items.map((c) => c.id)).toEqual([60, 63])
    expect(model.needingResolution).toEqual([])
  })

  it('two of them played together are resolved once, whichever comes first', () => {
    const together = legal.slice(0, 2).map((c) => ({ ...c, cards: [68, 69] }))
    const swapped = together.map((c) => ({ ...c, cards: [69, 68] }))
    for (const offers of [together, swapped]) {
      expect(nextResolutionStep(offers[0]!, [], offers, ctx)?.card).toBe(68)
      expect(nextResolutionStep(offers[0]!, [68], offers, ctx)).toBeUndefined()
    }
  })

  it('the walk resolves the executed card next, from the offers that go with that choice', () => {
    let cmd: PlayEventCard = legal[0]!
    const done: number[] = []
    const first = nextResolutionStep(cmd, done, legal, ctx)
    expect(first?.card).toBe(68)
    expect(first?.executedBy).toBeUndefined()
    cmd = withResolution(cmd, 68, { '@kind': 'ExecuteAnotherEventCardChoice', card: 63 })
    done.push(68)

    const second = nextResolutionStep(cmd, done, legal, ctx)
    expect(second?.card).toBe(63)
    expect(second?.executedBy).toBe(68)
    expect(second?.candidates).toHaveLength(4)
    const model = second!.models[0]!
    if (model.kind !== 'relocateUnits') throw new Error('expected relocateUnits')
    expect(model.units.items.map((u) => u.id.index)).toEqual([0, 1])

    const chosen = second!.candidates[3]!
    cmd = withResolution(cmd, 63, toResolution(model, selectionFrom(chosen)))
    done.push(63)
    expect(nextResolutionStep(cmd, done, legal, ctx)).toBeUndefined()
    // Map entries are unordered on the wire; the executed card's answer sorts after its executor.
    const byKey = (c: PlayEventCard) => [...c.resolutions].sort((a, b) => a.key - b.key)
    expect(byKey(pruneUnreachedResolutions(cmd, done, catalog))).toEqual(byKey(legal[5]!))
    expect(labelCommand(cmd, { catalog, view })).toContain('Surprise Assault')
  })

  it('switching to the conquest point drops the representative’s nested answer', () => {
    // The collapsed leaf's representative may carry Surprise Assault's resolution already.
    let cmd: PlayEventCard = legal[2]!
    cmd = withResolution(cmd, 68, { '@kind': 'GainConquestPointChoice' })
    const done = [68]
    expect(nextResolutionStep(cmd, done, legal, ctx)).toBeUndefined()
    expect(pruneUnreachedResolutions(cmd, done, catalog)).toEqual(legal[0])
  })

  it('Informant walks into the stolen card', () => {
    const steal = (route: number): PlayEventCard => ({
      '@type': 'PlayEventCard',
      player: 'player1',
      cards: [45],
      resolutions: [
        { key: 45, value: { '@kind': 'ChooseOpponentsEventCardChoice', card: 49 } },
        { key: 49, value: { '@kind': 'ChooseRouteChoice', route } },
      ],
    })
    const offers = [steal(0), steal(1)]
    let cmd = offers[0]!
    const first = nextResolutionStep(cmd, [], offers, ctx)
    expect(first?.card).toBe(45)
    cmd = withResolution(cmd, 45, { '@kind': 'ChooseOpponentsEventCardChoice', card: 49 })
    const second = nextResolutionStep(cmd, [45], offers, ctx)
    expect(second?.card).toBe(49)
    expect(second?.candidates).toEqual([
      { '@kind': 'ChooseRouteChoice', route: 0 },
      { '@kind': 'ChooseRouteChoice', route: 1 },
    ])
  })
})
