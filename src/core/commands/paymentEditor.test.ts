import { describe, expect, it } from 'vitest'
import { sampleMidGameView } from '../format/fixtures.js'
import { idKey } from '../model/ids.js'
import type { CatalogIndex } from '../catalogIndex.js'
import {
  buildCostOf,
  buildPaymentOptions,
  clearAll,
  costHintLine,
  createPaymentState,
  dec,
  inc,
  optionLine,
  reset,
  tallyLine,
  toWire,
  workerAvailabilityLine,
} from './paymentEditor.js'

const areaCardId = { '@kind': 'AreaResourceCardId' as const, planet: 'char', areaIndex: 0 }
const areaCardKey = idKey(areaCardId)

// Minimal fake CatalogIndex: only the members buildPaymentOptions/labelResourceCard/tallyLine touch.
function fakeCatalog(): CatalogIndex {
  const resourceDefs = new Map([[areaCardKey, { type: 'MINERAL' as const, capacity: 3 }]])
  const permanentDefs = [{ type: 'GAS' as const, capacity: 2 }, { type: 'MINERAL' as const, capacity: 2 }]
  return {
    resourceDef: (planet: string, areaIndex: number) => resourceDefs.get(idKey({ '@kind': 'AreaResourceCardId', planet, areaIndex })),
    permanentResource: (index: number) => permanentDefs[index],
    planetName: (id: string) => id,
  } as unknown as CatalogIndex
}

// Fake CatalogIndex covering the cost-bearing lookups buildCostOf touches (unit/building/module/
// race defs) — raynor is TERRAN (FACTION_RACE) in sampleMidGameView.
function fakeCostCatalog(): CatalogIndex {
  const units = new Map([['terran_marine', { cost: { mineral: 2, gas: 0 } }]])
  const buildings = new Map([['terran_first', { cost: { mineral: 3, gas: 1 } }]])
  const modules = new Map([['TERRAN|SUPPLY', { cost: { mineral: 1, gas: 2 } }]])
  const baseDefs = new Map([['TERRAN', { cost: { mineral: 4, gas: 4 } }]])
  const transportDefs = new Map([['TERRAN', { cost: { mineral: 2, gas: 1 } }]])
  const workerDefs = new Map([['TERRAN', { cost: { mineral: 1, gas: 0 } }]])
  return {
    unit: (id: string) => units.get(id),
    building: (id: string) => buildings.get(id),
    module: (race: string, type: string) => modules.get(`${race}|${type}`),
    baseDef: (race: string) => baseDefs.get(race),
    transportDef: (race: string) => transportDefs.get(race),
    workerDef: (race: string) => workerDefs.get(race),
  } as unknown as CatalogIndex
}

describe('buildPaymentOptions', () => {
  it('includes the player\'s own area resource cards plus both permanent resources', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())

    // Fixture: raynor owns char/a0 only (char/a1 and tarsonis/a0 are owner: null).
    const areaOptions = options.filter((o) => o.id['@kind'] === 'AreaResourceCardId')
    expect(areaOptions).toHaveLength(1)
    expect(areaOptions[0]?.key).toBe(areaCardKey)
    expect(areaOptions[0]?.type).toBe('MINERAL')
    expect(areaOptions[0]?.capacity).toBe(3)
    // WorkerPool.working has 2 workers on char/a0 in the fixture.
    expect(areaOptions[0]?.workersAlreadyOn).toBe(2)
    expect(areaOptions[0]?.depleted).toBe(false)

    const permanentOptions = options.filter((o) => o.id['@kind'] === 'PermanentResourceId')
    expect(permanentOptions).toHaveLength(2)
    expect(permanentOptions.map((o) => o.type)).toEqual(['GAS', 'MINERAL'])
    expect(permanentOptions.every((o) => o.workersAlreadyOn === 0)).toBe(true)
  })

  it('excludes resource cards owned by other players or unowned', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'kerrigan', fakeCatalog())
    const areaOptions = options.filter((o) => o.id['@kind'] === 'AreaResourceCardId')
    expect(areaOptions).toHaveLength(0)
  })
})

describe('createPaymentState', () => {
  it('seeds amounts from the canonical suggestion, zero elsewhere', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const canonical = [{ key: areaCardId, value: 2 }]
    const state = createPaymentState(canonical, options)

    expect(state.amounts.get(areaCardKey)).toBe(2)
    expect(state.initial.get(areaCardKey)).toBe(2)
    for (const o of options) {
      if (o.key !== areaCardKey) expect(state.amounts.get(o.key)).toBe(0)
    }
  })
})

describe('inc/dec', () => {
  it('increments freely and clamps decrements at 0', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([], options)

    inc(state, areaCardKey)
    inc(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(2)

    dec(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(1)
    dec(state, areaCardKey)
    dec(state, areaCardKey)
    dec(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(0)
  })

  it('inc has no upper clamp', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([], options)
    for (let i = 0; i < 50; i++) inc(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(50)
  })
})

describe('reset / clearAll', () => {
  it('reset reverts to the seeded canonical amounts', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([{ key: areaCardId, value: 1 }], options)
    inc(state, areaCardKey)
    inc(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(3)
    reset(state)
    expect(state.amounts.get(areaCardKey)).toBe(1)
  })

  it('clearAll zeroes every option', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([{ key: areaCardId, value: 2 }], options)
    clearAll(state)
    for (const o of options) expect(state.amounts.get(o.key)).toBe(0)
  })
})

describe('toWire', () => {
  it('drops zero-amount entries and encodes the rest as {key,value}', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([{ key: areaCardId, value: 2 }], options)
    const wire = toWire(state)
    expect(wire).toEqual([{ key: areaCardId, value: 2 }])
  })

  it('is empty when everything is cleared', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([{ key: areaCardId, value: 2 }], options)
    clearAll(state)
    expect(toWire(state)).toEqual([])
  })
})

describe('tallyLine', () => {
  it('sums mineral/gas by option type and totals assigned workers', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([], options)
    inc(state, areaCardKey) // MINERAL, capacity 3
    inc(state, areaCardKey)
    const permanentGasKey = options.find((o) => o.type === 'GAS')!.key
    inc(state, permanentGasKey)

    const line = tallyLine(state, { mineral: 2, gas: 1 })
    expect(line).toBe('paying 2 mineral (need 2) · 1 gas (need 1) · workers assigned 3')
  })

  it('omits the need hints entirely without a cost — never a false "need 0"', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState([], options)
    expect(tallyLine(state)).toBe('paying 0 mineral · 0 gas · workers assigned 0')
  })
})

describe('optionLine', () => {
  const base = {
    id: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 } as const,
    key: 'k',
    label: 'Char/a0 (MINERAL)',
    type: 'MINERAL' as const,
    workersAlreadyOn: 0,
  }

  it('shows remaining capacity accounting for workers already on the card and this payment', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 1 }, 1)
    expect(line).toBe('Char/a0 (MINERAL) · 1/3 free · 1 already worked · paying 1')
  })

  it('clamps free at zero and flags depletion', () => {
    const line = optionLine({ ...base, capacity: 2, workersAlreadyOn: 2, depleted: true }, 1)
    expect(line).toContain('0/2 free')
    expect(line).toContain('DEPLETED')
  })

  it('omits capacity when the catalog does not know the card', () => {
    const line = optionLine({ ...base, capacity: undefined }, 0)
    expect(line).toBe('Char/a0 (MINERAL) · paying 0')
  })
})

describe('buildCostOf', () => {
  it('BuildUnit: resolves the unit def cost directly from the catalog, no view needed', () => {
    const cost = buildCostOf(
      { '@type': 'BuildUnit', player: 'raynor', order: 1, unit: 'terran_marine', areaIndex: 0, payment: [] },
      fakeCostCatalog(),
    )
    expect(cost).toEqual({ mineral: 2, gas: 0 })
  })

  it('PurchaseBuildingOrModule (Building): resolves the building def cost, no view needed', () => {
    const cost = buildCostOf(
      {
        '@type': 'PurchaseBuildingOrModule',
        player: 'raynor',
        order: 1,
        upgrade: { '@kind': 'Building', id: 'terran_first' },
        payment: [],
      },
      fakeCostCatalog(),
    )
    expect(cost).toEqual({ mineral: 3, gas: 1 })
  })

  it('PurchaseBuildingOrModule (Module): resolves the module def cost by race+type, no view needed', () => {
    const cost = buildCostOf(
      {
        '@type': 'PurchaseBuildingOrModule',
        player: 'raynor',
        order: 1,
        upgrade: { '@kind': 'Module', id: { race: 'TERRAN', type: 'SUPPLY' } },
        payment: [],
      },
      fakeCostCatalog(),
    )
    expect(cost).toEqual({ mineral: 1, gas: 2 })
  })

  it('BuildBase: resolves the player race (via view faction) then the base def cost', () => {
    const cost = buildCostOf(
      { '@type': 'BuildBase', player: 'raynor', order: 1, areaIndex: 0, payment: [] },
      fakeCostCatalog(),
      sampleMidGameView(),
    )
    expect(cost).toEqual({ mineral: 4, gas: 4 })
  })

  it('BuildTransport: resolves the player race then the transport def cost', () => {
    const cost = buildCostOf(
      { '@type': 'BuildTransport', player: 'raynor', order: 1, route: 4, payment: [] },
      fakeCostCatalog(),
      sampleMidGameView(),
    )
    expect(cost).toEqual({ mineral: 2, gas: 1 })
  })

  it('BuildWorkers: multiplies the per-worker cost by count', () => {
    const cost = buildCostOf(
      { '@type': 'BuildWorkers', player: 'raynor', order: 1, count: 3, payment: [] },
      fakeCostCatalog(),
      sampleMidGameView(),
    )
    expect(cost).toEqual({ mineral: 3, gas: 0 })
  })

  it('BuildBase without a view cannot resolve the player race — returns undefined, not a false cost', () => {
    const cost = buildCostOf(
      { '@type': 'BuildBase', player: 'raynor', order: 1, areaIndex: 0, payment: [] },
      fakeCostCatalog(),
    )
    expect(cost).toBeUndefined()
  })

  it('returns undefined when the catalog does not know the referenced def', () => {
    const cost = buildCostOf(
      { '@type': 'BuildUnit', player: 'raynor', order: 1, unit: 'unknown_unit', areaIndex: 0, payment: [] },
      fakeCostCatalog(),
    )
    expect(cost).toBeUndefined()
  })

  // doc 02 §3 — `PurchaseTechnology` (every copy of a named design shares one printed cost, paid
  // once) and `UseIndustrialStrategy` (Stream 3's command; its cost lives on the card's own
  // `EventCardEffect` data, not a hard-coded literal — see catalogIndex's `eventCardDef`).
  function fakeTechAndEventCatalog(): CatalogIndex {
    return {
      raw: {
        cards: [
          {
            kind: 'TechnologyCard',
            id: 1,
            printedName: 'Siege Tech',
            techName: 'Siege Tech',
            cost: { mineral: 2, gas: 1 },
            outcome: { kind: 'PermanentPlayAreaEffect' },
            cardText: '',
          },
        ],
      },
      eventCardDef: (id: number) =>
        id === 30
          ? {
              id: 30,
              printedName: 'Industrial Strategy',
              kind: 'STRATEGY',
              stage: 'REGROUPING',
              keepInPlayArea: false,
              cardText: '',
              abilities: [],
              strategy: true,
              effects: [{ kind: 'OffersConquestPointForResourceCostAtRegroupingOpen', cost: { mineral: 1, gas: 1 }, conquestPoints: 1 }],
            }
          : undefined,
    } as unknown as CatalogIndex
  }

  it('PurchaseTechnology: resolves the printed cost of the named technology (paid once, not per copy)', () => {
    const cost = buildCostOf(
      { '@type': 'PurchaseTechnology', player: 'raynor', order: 1, techName: 'Siege Tech', payment: [] },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toEqual({ mineral: 2, gas: 1 })
  })

  it('PurchaseTechnology: returns undefined (not a false cost) when the tech name misses the catalog', () => {
    const cost = buildCostOf(
      { '@type': 'PurchaseTechnology', player: 'raynor', order: 1, techName: 'Nonexistent', payment: [] },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toBeUndefined()
  })

  it('UseIndustrialStrategy: reads the cost from the card\'s own effect data, not a hard-coded literal', () => {
    const cost = buildCostOf(
      { '@type': 'UseIndustrialStrategy', player: 'raynor', card: 30, payment: [] },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toEqual({ mineral: 1, gas: 1 })
  })

  it('UseIndustrialStrategy: returns undefined when the event card is unknown to the catalog', () => {
    const cost = buildCostOf(
      { '@type': 'UseIndustrialStrategy', player: 'raynor', card: 999, payment: [] },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toBeUndefined()
  })
})

describe('costHintLine', () => {
  it('renders a plain "need" hint without a special discount', () => {
    expect(costHintLine({ mineral: 2, gas: 1 }, false)).toBe('need 2 mineral 1 gas')
  })

  it('renders the either-or discount hint rather than silently subtracting from one side', () => {
    expect(costHintLine({ mineral: 2, gas: 1 }, true)).toBe(
      'need 2 mineral 1 gas, or 1 of either less (special discount)',
    )
  })
})

describe('workerAvailabilityLine', () => {
  it('renders available/unavailable counts from the player\'s WorkerPool', () => {
    const line = workerAvailabilityLine(sampleMidGameView(), 'raynor')
    expect(line).toBe('workers: 3 available · 2 unavailable')
  })

  it('returns undefined for an unknown player', () => {
    const line = workerAvailabilityLine(sampleMidGameView(), 'nobody')
    expect(line).toBeUndefined()
  })
})
