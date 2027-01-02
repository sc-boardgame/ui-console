import { NO_PAYMENT } from '../model/commands.js'
import { describe, expect, it } from 'vitest'
import type { EventCardResolution } from '../model/commands.js'
import type { PlayerView } from '../model/view.js'
import type { CatalogJson, EventCardDefJson, EventCardEffectJson } from '../model/catalog.js'
import { CatalogIndex } from '../catalogIndex.js'
import {
  RESOLUTION_LIST_CAP,
  candidateResolutionsFor,
  capNoticeLine,
  cardsGroupKey,
  freeNoticeLine,
  needsResolution,
  needsResolutionEditor,
  resolutionModelsFor,
  resolutionNoun,
  resolvedCardsOf,
  seedSelection,
  selectionFrom,
  toResolution,
} from './resolutionEditor.js'
import type { ResolutionModel } from './resolutionEditor.js'

// Local fixtures on purpose: `src/core/format/fixtures.ts` belongs to another stream and its
// shapes are not this module's contract.

function def(effects: EventCardEffectJson[], id = 20, printedName = 'Scouting Party'): EventCardDefJson {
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

function catalogOf(eventCards: EventCardDefJson[], extra: Partial<CatalogJson> = {}): CatalogIndex {
  return new CatalogIndex({
    schemaVersion: 31,
    cards: [],
    units: [{ id: 'terran_marine', printedName: 'Marine' }],
    planets: [{ id: 'char', printedName: 'Char' }],
    buildings: [],
    modules: [],
    resourceCards: [],
    permanentResources: [],
    eventCards,
    ...extra,
  } as unknown as CatalogJson)
}

function viewWith(eventCards: { id: number; location: PlayerView['state']['eventCards'][number]['value']['location'] }[]): PlayerView {
  return {
    player: 'player1',
    state: {
      flow: { round: 1, firstPlayer: 'player1', turnOrder: ['player1'], stack: [] },
      players: [],
      planets: [],
      routes: [],
      units: [],
      transports: [],
      resourceCards: [],
      eventCards: eventCards.map((e) => ({ key: e.id, value: { id: e.id, location: e.location } })),
    },
  } as unknown as PlayerView
}

// ── the 13 wire variants round-trip ──────────────────────────────────────────

describe('toResolution / selectionFrom', () => {
  const area = { '@kind': 'AreaResourceCardId' as const, planet: 'char', areaIndex: 1 }
  const transport = { owner: 'player1', index: 0 }
  const unit = { owner: 'player1', type: 'terran_marine', index: 3 }

  const cases: { name: string; model: ResolutionModel['kind']; wire: EventCardResolution }[] = [
    {
      name: 'GainUnitsChoice',
      model: 'gainUnits',
      wire: { '@kind': 'GainUnitsChoice', optionIndex: 1, planet: 'char', areaIndex: 2 },
    },
    {
      name: 'GainUnitsChoice (in the place of a unit)',
      model: 'gainUnits',
      wire: { '@kind': 'GainUnitsChoice', optionIndex: 1, planet: 'char', areaIndex: 2, destroyed: [unit] },
    },
    { name: 'GainTransportsChoice', model: 'gainTransports', wire: { '@kind': 'GainTransportsChoice', routes: [1, 4] } },
    { name: 'DepleteAreasChoice', model: 'depleteAreas', wire: { '@kind': 'DepleteAreasChoice', areas: [area] } },
    { name: 'UndepleteAreaChoice (chosen)', model: 'undepleteArea', wire: { '@kind': 'UndepleteAreaChoice', area } },
    {
      name: 'RelocateTransportsChoice',
      model: 'relocateTransports',
      wire: { '@kind': 'RelocateTransportsChoice', moves: [{ key: transport, value: 7 }] },
    },
    { name: 'ChooseRouteChoice', model: 'chooseRoute', wire: { '@kind': 'ChooseRouteChoice', route: 3 } },
    {
      name: 'SwapZAxisRouteEndpointsChoice',
      model: 'swapZAxis',
      wire: {
        '@kind': 'SwapZAxisRouteEndpointsChoice',
        routeA: 1,
        routeAMajorEnd: true,
        routeB: 2,
        routeBMajorEnd: false,
      },
    },
    {
      name: 'RelocateUnitsChoice',
      model: 'relocateUnits',
      wire: { '@kind': 'RelocateUnitsChoice', units: [unit], planet: 'char', areaIndex: 0 },
    },
    {
      name: 'PurchaseBuildingOrModuleChoice',
      model: 'purchaseBuildingOrModule',
      wire: {
        '@kind': 'PurchaseBuildingOrModuleChoice',
        upgrade: { '@kind': 'Building', id: 'shipyard' },
        payment: NO_PAYMENT,
      },
    },
    {
      name: 'PurchaseTechnologyChoice',
      model: 'purchaseTechnology',
      wire: { '@kind': 'PurchaseTechnologyChoice', techName: 'Siege Tech', payment: NO_PAYMENT, addOneToHand: true },
    },
    {
      name: 'ChooseOpponentsEventCardChoice',
      model: 'chooseOpponentsEventCard',
      wire: { '@kind': 'ChooseOpponentsEventCardChoice', card: 45 },
    },
    { name: 'GainConquestPointChoice', model: 'endDrawsNear', wire: { '@kind': 'GainConquestPointChoice' } },
    {
      name: 'ExecuteAnotherEventCardChoice',
      model: 'endDrawsNear',
      wire: { '@kind': 'ExecuteAnotherEventCardChoice', card: 12 },
    },
    {
      name: 'ReceiveResourceTokensAndFreeTechnologyChoice (chosen token)',
      model: 'tokensAndTechnology',
      wire: { '@kind': 'ReceiveResourceTokensAndFreeTechnologyChoice', chosenTokenType: 'GAS', takeTechnology: true },
    },
    {
      name: 'ReceiveResourceTokensAndFreeTechnologyChoice (fixed tokens, keeps chosenTokenType present-but-null)',
      model: 'tokensAndTechnology',
      wire: { '@kind': 'ReceiveResourceTokensAndFreeTechnologyChoice', chosenTokenType: null, takeTechnology: false },
    },
    {
      name: 'DefendOrderChoice',
      model: 'defendOrder',
      wire: { '@kind': 'DefendOrderChoice', planet: 'char', areaIndex: 2 },
    },
    {
      name: 'ExecuteLeadershipCardChoice (no placements)',
      model: 'executeLeadershipCard',
      wire: { '@kind': 'ExecuteLeadershipCardChoice', card: { faction: 'RAYNOR', stage: 'II', index: 0 }, placements: [] },
    },
    {
      name: 'ExecuteLeadershipCardChoice (hero placement, keeps destroyedForFigure present-but-null)',
      model: 'executeLeadershipCard',
      wire: {
        '@kind': 'ExecuteLeadershipCardChoice',
        card: { faction: 'RAYNOR', stage: 'II', index: 1 },
        placements: [{ planet: 'char', areaIndex: 0, destroyedForFigure: null }],
      },
    },
    {
      name: 'ExecuteLeadershipCardChoice (hero placement destroying a figure)',
      model: 'executeLeadershipCard',
      wire: {
        '@kind': 'ExecuteLeadershipCardChoice',
        card: { faction: 'RAYNOR', stage: 'II', index: 1 },
        placements: [{ planet: 'char', areaIndex: 0, destroyedForFigure: { owner: 'player1', type: 'terran_hero', index: 0 } }],
      },
    },
  ]

  for (const c of cases) {
    it(`${c.name} round-trips through selectionFrom → toResolution`, () => {
      const selection = selectionFrom(c.wire)
      expect(selection.kind).toBe(c.model)
      expect(toResolution({ kind: c.model } as ResolutionModel, selection)).toEqual(c.wire)
    })
  }

  it("UndepleteAreaChoice's declined form keeps `area` present-but-null, never omitted", () => {
    const wire = toResolution({ kind: 'undepleteArea' } as ResolutionModel, { kind: 'undepleteArea', area: null })
    expect(wire).toEqual({ '@kind': 'UndepleteAreaChoice', area: null })
    expect(Object.prototype.hasOwnProperty.call(wire, 'area')).toBe(true)
  })

  it('GainConquestPointChoice is a no-fields object', () => {
    const wire = toResolution({ kind: 'endDrawsNear' } as ResolutionModel, { kind: 'endDrawsNear', executeCard: null })
    expect(Object.keys(wire)).toEqual(['@kind'])
  })

  it('refuses a selection whose kind does not match the model', () => {
    expect(() =>
      toResolution({ kind: 'chooseRoute' } as ResolutionModel, { kind: 'endDrawsNear', executeCard: null }),
    ).toThrow(/does not match/)
  })

  it('seedSelection picks the first candidate matching the model kind (§7.1)', () => {
    const candidates: EventCardResolution[] = [
      { '@kind': 'GainTransportsChoice', routes: [1] },
      { '@kind': 'GainUnitsChoice', optionIndex: 2, planet: 'char', areaIndex: 1 },
    ]
    const seed = seedSelection({ kind: 'gainUnits' } as ResolutionModel, candidates)
    expect(seed).toEqual({ kind: 'gainUnits', optionIndex: 2, planet: 'char', areaIndex: 1 })
    expect(seedSelection({ kind: 'chooseRoute' } as ResolutionModel, candidates)).toBeUndefined()
  })
})

// ── one model per kind, built from candidates + catalog ──────────────────────

describe('resolutionModelsFor', () => {
  it('a design with no resolution-bearing effect yields exactly [{kind: "none"}]', () => {
    const d = def([{ kind: 'IncreasesCombatCardHandLimit', amount: 1 }], 3, 'Aggressive Strategy')
    expect(resolutionModelsFor(3, d, [], {})).toEqual([{ kind: 'none' }])
    expect(needsResolution(d)).toBe(false)
    expect(resolutionModelsFor(99, undefined, [], {})).toEqual([{ kind: 'none' }])
  })

  it('GainUnits: printed OR-branches from the catalog, destinations from the candidates', () => {
    const d = def([
      {
        kind: 'GainUnits',
        options: [{ units: [{ unit: 'terran_marine', count: 2 }] }, { units: [{ unit: 'terran_marine', count: 1 }] }],
      },
    ])
    const candidates: EventCardResolution[] = [
      { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: 0 },
      { '@kind': 'GainUnitsChoice', optionIndex: 1, planet: 'char', areaIndex: 0 },
      { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: 1 },
    ]
    const [model] = resolutionModelsFor(20, d, candidates, { catalog: catalogOf([d]) })
    if (model?.kind !== 'gainUnits') throw new Error('expected gainUnits')
    expect(model.options.items.map((o) => o.label)).toEqual(['2× Marine', '1× Marine'])
    // Duplicate (planet, area) pairs collapse — the cross product's optionIndex axis is separate.
    expect(model.destinations.total).toBe(2)
    expect(model.destinations.items.map((d2) => d2.label)).toEqual(['Char area 0', 'Char area 1'])
  })

  it('GainUnits: an area is offered once for each unit the gift can take the place of', () => {
    const d = def([{ kind: 'GainUnits', options: [{ units: [{ unit: 'terran_marine', count: 2 }] }] }])
    const marine = (index: number) => ({ owner: 'player1', type: 'terran_marine', index })
    const gift = { '@kind': 'GainUnitsChoice' as const, optionIndex: 0, planet: 'char', areaIndex: 0 }
    const candidates: EventCardResolution[] = [
      { ...gift, destroyed: [marine(3)] },
      { ...gift, destroyed: [marine(7)] },
      { ...gift, areaIndex: 1, destroyed: [] },
    ]
    const [model] = resolutionModelsFor(20, d, candidates, { catalog: catalogOf([d]) })
    if (model?.kind !== 'gainUnits') throw new Error('expected gainUnits')
    expect(model.destinations.items.map((d2) => d2.label)).toEqual([
      'Char area 0, destroying Marine #3',
      'Char area 0, destroying Marine #7',
      'Char area 1',
    ])
    expect(model.destinations.items.map((d2) => d2.destroyed)).toEqual([[marine(3)], [marine(7)], undefined])
  })

  it('leaves `destroyed` out where nothing is destroyed: an older server refuses the field', () => {
    const offered: EventCardResolution = { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: 1, destroyed: [] }
    expect(toResolution({ kind: 'gainUnits' } as ResolutionModel, selectionFrom(offered))).not.toHaveProperty('destroyed')
  })

  it('GainUnitsOrTransports yields TWO branch models — one per printed OR-branch', () => {
    const d = def([
      { kind: 'GainUnitsOrTransports', unitOptions: [{ units: [{ unit: 'terran_marine', count: 1 }] }], transportRouteCount: 2 },
    ], 33, 'Invasion Preparation')
    const models = resolutionModelsFor(33, d, [{ '@kind': 'GainTransportsChoice', routes: [1, 2] }], {})
    expect(models.map((m) => m.kind)).toEqual(['gainUnits', 'gainTransports'])
    const transports = models[1]!
    if (transports.kind !== 'gainTransports') throw new Error('expected gainTransports')
    expect(transports.count).toBe(2)
    expect(transports.routes.items.map((r) => r.id)).toEqual([1, 2])
  })

  it('RelocatesOrGrantsTransports yields the relocate branch and the gain branch, with their own bounds', () => {
    const d = def([{ kind: 'RelocatesOrGrantsTransports', maxTransportsToRelocate: 2, grantedTransportCount: 1 }], 10, 'Emergency Rerouting')
    const models = resolutionModelsFor(10, d, [
      { '@kind': 'RelocateTransportsChoice', moves: [{ key: { owner: 'player1', index: 0 }, value: 4 }] },
      { '@kind': 'GainTransportsChoice', routes: [7] },
    ], {})
    expect(models.map((m) => m.kind)).toEqual(['relocateTransports', 'gainTransports'])
    const relocate = models[0]!
    if (relocate.kind !== 'relocateTransports') throw new Error('expected relocateTransports')
    expect(relocate.max).toBe(2)
    expect(relocate.transports.items).toHaveLength(1)
    const gain = models[1]!
    if (gain.kind !== 'gainTransports') throw new Error('expected gainTransports')
    expect(gain.count).toBe(1)
  })

  it('DepleteAreas carries maxAreas + optional straight from the printed effect', () => {
    const d = def([{ kind: 'DepleteAreas', maxAreas: 3, optional: true }], 44, 'Materials Shortage')
    const area = (i: number) => ({ '@kind': 'AreaResourceCardId' as const, planet: 'char', areaIndex: i })
    const [model] = resolutionModelsFor(44, d, [
      { '@kind': 'DepleteAreasChoice', areas: [] },
      { '@kind': 'DepleteAreasChoice', areas: [area(0)] },
      { '@kind': 'DepleteAreasChoice', areas: [area(0), area(1)] },
    ], {})
    if (model?.kind !== 'depleteAreas') throw new Error('expected depleteAreas')
    expect(model.max).toBe(3)
    expect(model.optional).toBe(true)
    expect(model.areas.total).toBe(2)
  })

  it('GrantsWorkersAndOptionallyUndepletesArea drops the declined (null) candidate from the area list', () => {
    const d = def([{ kind: 'GrantsWorkersAndOptionallyUndepletesArea', workers: 2 }], 43, 'Rich Vein')
    const [model] = resolutionModelsFor(43, d, [
      { '@kind': 'UndepleteAreaChoice', area: null },
      { '@kind': 'UndepleteAreaChoice', area: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 2 } },
    ], {})
    if (model?.kind !== 'undepleteArea') throw new Error('expected undepleteArea')
    expect(model.areas.items).toHaveLength(1)
  })

  it('DestroysTransportsOnChosenRoute lists the offered routes', () => {
    const d = def([{ kind: 'DestroysTransportsOnChosenRoute' }], 48, 'Stellar Maelstrom')
    const [model] = resolutionModelsFor(48, d, [
      { '@kind': 'ChooseRouteChoice', route: 1 },
      { '@kind': 'ChooseRouteChoice', route: 2 },
    ], {})
    if (model?.kind !== 'chooseRoute') throw new Error('expected chooseRoute')
    expect(model.routes.items.map((r) => r.id)).toEqual([1, 2])
  })

  it('SwapsZAxisRouteEndpoints flattens both ends of every candidate into distinct endpoints', () => {
    const d = def([{ kind: 'SwapsZAxisRouteEndpoints' }], 13, 'Navigation Error')
    const [model] = resolutionModelsFor(13, d, [
      { '@kind': 'SwapZAxisRouteEndpointsChoice', routeA: 1, routeAMajorEnd: true, routeB: 2, routeBMajorEnd: false },
      { '@kind': 'SwapZAxisRouteEndpointsChoice', routeA: 1, routeAMajorEnd: false, routeB: 2, routeBMajorEnd: false },
    ], {})
    if (model?.kind !== 'swapZAxis') throw new Error('expected swapZAxis')
    expect(model.ends.items.map((e) => `${e.route}${e.majorEnd ? 'M' : 'm'}`)).toEqual(['1M', '2m', '1m'])
  })

  it('RelocatesUpToNUnitsToAnyPlanet carries maxUnits and de-duplicates units/destinations', () => {
    const d = def([{ kind: 'RelocatesUpToNUnitsToAnyPlanet', maxUnits: 2 }], 63, 'Surprise Assault')
    const u = (i: number) => ({ owner: 'player1', type: 'terran_marine', index: i })
    const [model] = resolutionModelsFor(63, d, [
      { '@kind': 'RelocateUnitsChoice', units: [u(0)], planet: 'char', areaIndex: 0 },
      { '@kind': 'RelocateUnitsChoice', units: [u(0), u(1)], planet: 'char', areaIndex: 0 },
      { '@kind': 'RelocateUnitsChoice', units: [u(1)], planet: 'char', areaIndex: 3 },
    ], {})
    if (model?.kind !== 'relocateUnits') throw new Error('expected relocateUnits')
    expect(model.max).toBe(2)
    expect(model.units.total).toBe(2)
    expect(model.destinations.total).toBe(2)
  })

  it('GrantsBuildingOrModule carries each candidate\'s canonical payment and the free flag', () => {
    const d = def([{ kind: 'GrantsBuildingOrModule', free: true }], 29, 'Brilliant Engineering')
    const [model] = resolutionModelsFor(29, d, [
      { '@kind': 'PurchaseBuildingOrModuleChoice', upgrade: { '@kind': 'Building', id: 'shipyard' }, payment: NO_PAYMENT },
    ], {})
    if (model?.kind !== 'purchaseBuildingOrModule') throw new Error('expected purchaseBuildingOrModule')
    expect(model.free).toBe(true)
    expect(model.upgrades.items[0]?.payment).toEqual(NO_PAYMENT)
    expect(freeNoticeLine(model)).toBe('free — payment must be empty')
  })

  it('GrantsTechnology reports addOneToHandAllowed only when a candidate actually offered it', () => {
    const d = def([{ kind: 'GrantsTechnology', free: false }], 22, 'Technological Advance')
    const withBranch = resolutionModelsFor(22, d, [
      { '@kind': 'PurchaseTechnologyChoice', techName: 'Siege Tech', payment: NO_PAYMENT, addOneToHand: false },
      { '@kind': 'PurchaseTechnologyChoice', techName: 'Siege Tech', payment: NO_PAYMENT, addOneToHand: true },
    ], {})[0]!
    if (withBranch.kind !== 'purchaseTechnology') throw new Error('expected purchaseTechnology')
    expect(withBranch.addOneToHandAllowed).toBe(true)
    expect(withBranch.techs.total).toBe(1)
    expect(freeNoticeLine(withBranch)).toBeUndefined()

    const withoutBranch = resolutionModelsFor(22, d, [
      { '@kind': 'PurchaseTechnologyChoice', techName: 'Siege Tech', payment: NO_PAYMENT, addOneToHand: false },
    ], {})[0]!
    if (withoutBranch.kind !== 'purchaseTechnology') throw new Error('expected purchaseTechnology')
    expect(withoutBranch.addOneToHandAllowed).toBe(false)
  })

  // Redaction: `InPlayArea` cards are PUBLIC — naming another player's is correct and intended.
  it('ChooseOpponentsEventCard names other players\' in-play-area cards (public, by design)', () => {
    const saboteur = def([{ kind: 'DiscardsOpponentsEventCard' }], 45, 'Saboteur')
    const target = def([], 60, 'Stalling Tactic')
    const view = viewWith([
      { id: 60, location: { '@kind': 'InPlayArea', player: 'player2' } },
      { id: 45, location: { '@kind': 'Revealed', player: 'player1' } },
    ])
    const [model] = resolutionModelsFor(45, saboteur, [{ '@kind': 'ChooseOpponentsEventCardChoice', card: 60 }], {
      view,
      catalog: catalogOf([saboteur, target]),
    })
    if (model?.kind !== 'chooseOpponentsEventCard') throw new Error('expected chooseOpponentsEventCard')
    expect(model.cards.items).toHaveLength(1)
    expect(model.cards.items[0]?.label).toBe("#60 Stalling Tactic (in player2's play area)")
  })

  // Redaction, the load-bearing one: a DrawnUnread card is hidden from EVERYONE, its owner
  // included. It must never be rendered by name anywhere in this module.
  it('never renders a DrawnUnread card by name, not even the viewer\'s own', () => {
    const endDrawsNear = def([{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }], 67, 'The End Draws Near')
    const secret = def([], 60, 'Stalling Tactic')
    const view = viewWith([
      { id: 67, location: { '@kind': 'Revealed', player: 'player1' } },
      // The viewer's OWN unread card — still hidden from him until Step 8.
      { id: 60, location: { '@kind': 'DrawnUnread', player: 'player1' } },
    ])
    const [model] = resolutionModelsFor(67, endDrawsNear, [{ '@kind': 'ExecuteAnotherEventCardChoice', card: 60 }], {
      view,
      catalog: catalogOf([endDrawsNear, secret]),
    })
    if (model?.kind !== 'endDrawsNear') throw new Error('expected endDrawsNear')
    const rendered = JSON.stringify(model)
    expect(rendered).not.toContain('Stalling Tactic')
    expect(rendered).toContain('an unread event card (#60)')
  })

  // §7.4: no recursion this iteration.
  it('The End Draws Near splits executable cards from ones needing their own resolution (§7.4)', () => {
    const endDrawsNear = def([{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }], 67, 'The End Draws Near')
    const simple = def([{ kind: 'GrantsConquestPointAndReshufflesIntoDeck', conquestPoints: 1 }], 60, 'Stalling Tactic')
    const nested = def([{ kind: 'RelocatesUpToNUnitsToAnyPlanet', maxUnits: 2 }], 63, 'Surprise Assault')
    const view = viewWith([
      { id: 67, location: { '@kind': 'Revealed', player: 'player1' } },
      { id: 60, location: { '@kind': 'Revealed', player: 'player1' } },
      { id: 63, location: { '@kind': 'Revealed', player: 'player1' } },
    ])
    const [model] = resolutionModelsFor(67, endDrawsNear, [], {
      view,
      catalog: catalogOf([endDrawsNear, simple, nested]),
    })
    if (model?.kind !== 'endDrawsNear') throw new Error('expected endDrawsNear')
    expect(model.conquestPoints).toBe(1)
    expect(model.executable.items.map((c) => c.id)).toEqual([60])
    expect(model.needingResolution.map((c) => c.id)).toEqual([63])
    // The card itself is never offered as its own target.
    expect([...model.executable.items, ...model.needingResolution].map((c) => c.id)).not.toContain(67)
  })

  it('two revealed The-End-Draws-Near cards do not recurse into each other', () => {
    const a = def([{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }], 67, 'The End Draws Near')
    const b = def([{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }], 68, 'The End Draws Near')
    const view = viewWith([
      { id: 67, location: { '@kind': 'Revealed', player: 'player1' } },
      { id: 68, location: { '@kind': 'Revealed', player: 'player1' } },
    ])
    const [model] = resolutionModelsFor(67, a, [], { view, catalog: catalogOf([a, b]) })
    if (model?.kind !== 'endDrawsNear') throw new Error('expected endDrawsNear')
    expect(model.needingResolution.map((c) => c.id)).toEqual([68])
  })

  it('Fortified Position (ExecutesDefendOrder) is a pick over the offered friendly areas', () => {
    const d = def([{ kind: 'ExecutesDefendOrder' }], 74, 'Fortified Position')
    const candidates: EventCardResolution[] = [
      { '@kind': 'DefendOrderChoice', planet: 'char', areaIndex: 0 },
      { '@kind': 'DefendOrderChoice', planet: 'char', areaIndex: 2 },
      { '@kind': 'DefendOrderChoice', planet: 'char', areaIndex: 0 },
    ]
    const [model] = resolutionModelsFor(74, d, candidates, { catalog: catalogOf([d]) })
    if (model?.kind !== 'defendOrder') throw new Error(`expected defendOrder, got ${model?.kind}`)
    expect(model.areas.items).toEqual([
      { planet: 'char', areaIndex: 0, label: 'Char area 0' },
      { planet: 'char', areaIndex: 2, label: 'Char area 2' },
    ])
    expect(needsResolutionEditor(d)).toBe(false)
    expect(seedSelection(model, candidates)).toEqual({ kind: 'defendOrder', planet: 'char', areaIndex: 0 })
  })

  it('Inspiring Leadership groups the offered executions by card, with each card\'s placement slots', () => {
    const d = def([{ kind: 'ExecutesUnusedStageIILeadershipCard' }], 77, 'Inspiring Leadership')
    const PLAIN = { faction: 'RAYNOR', stage: 'II', index: 0 } as const
    const HERO = { faction: 'RAYNOR', stage: 'II', index: 1 } as const
    const figure = { owner: 'player1', type: 'terran_marine', index: 4 }
    const candidates: EventCardResolution[] = [
      { '@kind': 'ExecuteLeadershipCardChoice', card: PLAIN, placements: [] },
      { '@kind': 'ExecuteLeadershipCardChoice', card: HERO, placements: [{ planet: 'char', areaIndex: 0, destroyedForFigure: figure }] },
      { '@kind': 'ExecuteLeadershipCardChoice', card: HERO, placements: [{ planet: 'char', areaIndex: 1, destroyedForFigure: figure }] },
    ]
    const catalog = catalogOf([d], {
      leadershipCards: [
        { id: PLAIN, printedName: 'Plain Card', effects: [{ kind: 'DrawsEventCards' }] },
        { id: HERO, printedName: 'Hero Card', effects: [{ kind: 'GrantsHero' }] },
      ],
    } as unknown as Partial<CatalogJson>)
    const [model] = resolutionModelsFor(77, d, candidates, { catalog })
    if (model?.kind !== 'executeLeadershipCard') throw new Error(`expected executeLeadershipCard, got ${model?.kind}`)
    expect(model.cards.items.map((c) => [c.label, c.placementCount, c.placementNoun])).toEqual([
      ['Plain Card (RAYNOR II/0)', 0, undefined],
      ['Hero Card (RAYNOR II/1)', 1, 'hero'],
    ])
    const hero = model.cards.items[1]!
    expect(hero.areas.items.map((a) => a.areaIndex)).toEqual([0, 1])
    expect(hero.figures.items.map((f) => f.id)).toEqual([figure])
    expect(needsResolutionEditor(d)).toBe(true)
    // The selection the TUI builds from those rows is exactly the wire the engine offered.
    expect(
      toResolution(model, {
        kind: 'executeLeadershipCard',
        card: HERO,
        placements: [{ planet: 'char', areaIndex: 1, destroyedForFigure: figure }],
      }),
    ).toEqual(candidates[2])
  })

  it('needsResolution agrees with resolutionModelsFor on every resolution-bearing effect kind', () => {
    const kinds: EventCardEffectJson['kind'][] = [
      'GainUnits',
      'GainUnitsOrTransports',
      'DepleteAreas',
      'GrantsWorkersAndOptionallyUndepletesArea',
      'RelocatesOrGrantsTransports',
      'DestroysTransportsOnChosenRoute',
      'SwapsZAxisRouteEndpoints',
      'RelocatesUpToNUnitsToAnyPlanet',
      'GrantsBuildingOrModule',
      'GrantsTechnology',
      'DiscardsOpponentsEventCard',
      'StealsAndExecutesOpponentsEventCard',
      'OffersConquestPointOrExecutesAnotherEventCard',
      'GrantsResourceTokensThenOffersFreeRaceTechnology',
      'ExecutesDefendOrder',
      'ExecutesUnusedStageIILeadershipCard',
    ]
    for (const kind of kinds) {
      const d = def([{ kind }])
      expect(needsResolution(d), kind).toBe(true)
      expect(resolutionModelsFor(1, d, [], {})[0]!.kind, kind).not.toBe('none')
    }
  })
})

// ── the cap (§7.2.2): never silently truncate ────────────────────────────────

describe('the option cap', () => {
  it('caps a huge candidate set and says exactly how much it withheld', () => {
    const d = def([{ kind: 'RelocatesUpToNUnitsToAnyPlanet', maxUnits: 2 }], 63, 'Surprise Assault')
    const candidates: EventCardResolution[] = []
    for (let i = 0; i < 3412; i++) {
      candidates.push({
        '@kind': 'RelocateUnitsChoice',
        units: [{ owner: 'player1', type: 'terran_marine', index: 0 }],
        planet: `planet${i}`,
        areaIndex: 0,
      })
    }
    const [model] = resolutionModelsFor(63, d, candidates, {})
    if (model?.kind !== 'relocateUnits') throw new Error('expected relocateUnits')
    expect(model.destinations.items).toHaveLength(RESOLUTION_LIST_CAP)
    expect(model.destinations.total).toBe(3412)
    expect(capNoticeLine(model.destinations)).toBe(
      'showing 200 of 3,412 offered destinations — any legal value may be entered directly',
    )
  })

  it('the cap line uses the space\'s own noun and thousands separators', () => {
    expect(capNoticeLine({ items: Array.from({ length: 200 }), total: 3412, noun: 'placements' })).toBe(
      'showing 200 of 3,412 offered placements — any legal value may be entered directly',
    )
    expect(capNoticeLine({ items: Array.from({ length: 200 }), total: 1000000, noun: 'placements' })).toContain('of 1,000,000')
  })

  it('says nothing at all when the list is complete — a short list must not look truncated', () => {
    expect(capNoticeLine({ items: [1, 2], total: 2, noun: 'routes' })).toBeUndefined()
  })

  it('never drops an option silently: total always reports the full offered count', () => {
    const d = def([{ kind: 'DestroysTransportsOnChosenRoute' }], 48, 'Stellar Maelstrom')
    const candidates: EventCardResolution[] = Array.from({ length: 250 }, (_, i) => ({
      '@kind': 'ChooseRouteChoice' as const,
      route: i,
    }))
    const [model] = resolutionModelsFor(48, d, candidates, {})
    if (model?.kind !== 'chooseRoute') throw new Error('expected chooseRoute')
    expect(model.routes.items.length + (model.routes.total - model.routes.items.length)).toBe(250)
    expect(capNoticeLine(model.routes)).toContain('showing 200 of 250')
  })
})

// ── candidate plumbing ───────────────────────────────────────────────────────

describe('cardsGroupKey / candidateResolutionsFor', () => {
  it('cardsGroupKey is order-insensitive', () => {
    expect(cardsGroupKey([12])).toBe('12')
    expect(cardsGroupKey([37, 12])).toBe('12+37')
    expect(cardsGroupKey([12, 37])).toBe(cardsGroupKey([37, 12]))
    expect(cardsGroupKey([])).toBe('')
  })

  it('collects the distinct resolutions offered for one card of one cards-group', () => {
    const play = (cards: number[], resolutions: { key: number; value: EventCardResolution }[]) => ({
      '@type': 'PlayEventCard',
      player: 'player1',
      cards,
      resolutions,
    })
    const r = (route: number): EventCardResolution => ({ '@kind': 'ChooseRouteChoice', route })
    const commands = [
      play([12], [{ key: 12, value: r(1) }]),
      play([12], [{ key: 12, value: r(2) }]),
      play([12], [{ key: 12, value: r(1) }]), // duplicate — collapsed
      play([12, 37], [{ key: 12, value: r(9) }]), // a different cards-group — excluded
      { '@type': 'DeclineEventCards', player: 'player1' },
    ]
    expect(candidateResolutionsFor(commands, [12], 12)).toEqual([r(1), r(2)])
    expect(candidateResolutionsFor(commands, [37, 12], 12)).toEqual([r(9)])
    expect(candidateResolutionsFor(commands, [12], 37)).toEqual([])
  })

  // rulesEngine cf028d6 added a SECOND resolution-bearing command shape.
  it('resolvedCardsOf reads both shapes and ignores every other command', () => {
    expect(resolvedCardsOf({ '@type': 'PlayEventCard', cards: [12, 37] })).toEqual([12, 37])
    expect(resolvedCardsOf({ '@type': 'ResolveDrawnEventCard', card: 21 })).toEqual([21])
    expect(resolvedCardsOf({ '@type': 'PlayEventCard' })).toEqual([])
    expect(resolvedCardsOf({ '@type': 'ResolveDrawnEventCard' })).toEqual([])
    expect(resolvedCardsOf({ '@type': 'PlaceStandardCard' })).toEqual([])
  })

  it('candidateResolutionsFor reads a ResolveDrawnEventCard candidate via its single `card`', () => {
    const r = (route: number): EventCardResolution => ({ '@kind': 'ChooseRouteChoice', route })
    const commands = [
      { '@type': 'ResolveDrawnEventCard', player: 'player1', card: 21, resolutions: [{ key: 21, value: r(1) }] },
      { '@type': 'ResolveDrawnEventCard', player: 'player1', card: 21, resolutions: [{ key: 21, value: r(2) }] },
    ]
    expect(candidateResolutionsFor(commands, [21], 21, 'ResolveDrawnEventCard')).toEqual([r(1), r(2)])
  })

  // The same Event card can legitimately be offered under BOTH @types at once — played from hand,
  // or finishing an Accelerated Progress draw. Those are different offers and must not merge.
  it('never merges candidates across the two @types for the same card', () => {
    const r = (route: number): EventCardResolution => ({ '@kind': 'ChooseRouteChoice', route })
    const commands = [
      { '@type': 'PlayEventCard', player: 'player1', cards: [21], resolutions: [{ key: 21, value: r(1) }] },
      { '@type': 'ResolveDrawnEventCard', player: 'player1', card: 21, resolutions: [{ key: 21, value: r(2) }] },
    ]
    expect(candidateResolutionsFor(commands, [21], 21)).toEqual([r(1)])
    expect(candidateResolutionsFor(commands, [21], 21, 'ResolveDrawnEventCard')).toEqual([r(2)])
  })
})

describe('resolutionNoun', () => {
  it('names the space a collapsed leaf stands for', () => {
    expect(resolutionNoun('GainUnitsChoice')).toBe('placements')
    expect(resolutionNoun('RelocateUnitsChoice')).toBe('unit relocations')
    expect(resolutionNoun('DefendOrderChoice')).toBe('areas')
    expect(resolutionNoun('ExecuteLeadershipCardChoice')).toBe('Leadership card executions')
    expect(resolutionNoun(undefined)).toBe('resolutions')
  })
})
