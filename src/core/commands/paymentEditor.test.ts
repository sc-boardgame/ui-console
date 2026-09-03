import { NO_PAYMENT, workersOnly } from '../model/commands.js'
import { describe, expect, it } from 'vitest'
import { sampleMidGameView } from '../format/fixtures.js'
import { idKey } from '../model/ids.js'
import { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson } from '../model/catalog.js'
import {
  buildCostOf,
  buildPaymentOptions,
  classifyPayment,
  clearAll,
  costHintLine,
  createPaymentState,
  dec,
  decToken,
  inc,
  incToken,
  optionLine,
  paymentTotals,
  reset,
  tallyLine,
  toWire,
  tokenBudget,
  workerAvailabilityLine,
} from './paymentEditor.js'

/** A real composite `OrderId` — these fixtures carried a bare `1`, but an `OrderId` is
 *  `{owner, type, special, index}` on the wire: the bare number type-checked nowhere and would
 *  have serialized wrong. */
const BUILD_ORDER = { owner: 'raynor', type: 'BUILD', special: false, index: 1 } as const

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
    expect(areaOptions[0]?.depletion).toBe('NONE')

    const permanentOptions = options.filter((o) => o.id['@kind'] === 'PermanentResourceId')
    expect(permanentOptions).toHaveLength(2)
    expect(permanentOptions.map((o) => o.type)).toEqual(['GAS', 'MINERAL'])
    expect(permanentOptions.every((o) => o.workersAlreadyOn === 0)).toBe(true)
    // Permanent resources have no depletion state at all (RES-BG-060: never force minable).
    expect(permanentOptions.every((o) => o.depletion === undefined)).toBe(true)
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
    const canonical = workersOnly([{ key: areaCardId, value: 2 }])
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
    const state = createPaymentState(NO_PAYMENT, options)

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
    const state = createPaymentState(NO_PAYMENT, options)
    for (let i = 0; i < 50; i++) inc(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(50)
  })
})

describe('reset / clearAll', () => {
  it('reset reverts to the seeded canonical amounts', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(workersOnly([{ key: areaCardId, value: 1 }]), options)
    inc(state, areaCardKey)
    inc(state, areaCardKey)
    expect(state.amounts.get(areaCardKey)).toBe(3)
    reset(state)
    expect(state.amounts.get(areaCardKey)).toBe(1)
  })

  it('clearAll zeroes every option', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(workersOnly([{ key: areaCardId, value: 2 }]), options)
    clearAll(state)
    for (const o of options) expect(state.amounts.get(o.key)).toBe(0)
  })
})

describe('toWire', () => {
  it('drops zero-amount entries and encodes the rest as {key,value}', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(workersOnly([{ key: areaCardId, value: 2 }]), options)
    const wire = toWire(state)
    expect(wire).toEqual({ workers: [{ key: areaCardId, value: 2 }], tokens: [] })
  })

  it('is empty when everything is cleared', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(workersOnly([{ key: areaCardId, value: 2 }]), options)
    clearAll(state)
    // The empty payment still carries BOTH keys — the codec's stable-shape convention means an
    // omitted `workers`/`tokens` is a 400, not an implicit empty.
    expect(toWire(state)).toEqual(NO_PAYMENT)
  })

  // ── Brood War: the resource-token half of `Payment` (`RES-BW-105`) ──────────

  it('seeds the token counts from the offer and emits only the positive ones', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(
      { workers: [{ key: areaCardId, value: 1 }], tokens: [{ key: 'MINERAL', value: 2 }] },
      options,
    )
    expect(state.tokens.get('MINERAL')).toBe(2)
    expect(state.tokens.get('GAS')).toBe(0)
    expect(toWire(state)).toEqual({
      workers: [{ key: areaCardId, value: 1 }],
      tokens: [{ key: 'MINERAL', value: 2 }],
    })
  })

  it('incToken/decToken edit freely, clamping only at zero — the server validates the ceiling', () => {
    const options = buildPaymentOptions(sampleMidGameView(), 'raynor', fakeCatalog())
    const state = createPaymentState(NO_PAYMENT, options)
    incToken(state, 'GAS')
    incToken(state, 'GAS')
    incToken(state, 'GAS')
    expect(state.tokens.get('GAS')).toBe(3)
    decToken(state, 'GAS')
    expect(state.tokens.get('GAS')).toBe(2)
    decToken(state, 'MINERAL')
    expect(state.tokens.get('MINERAL')).toBe(0)
  })

  it('reset restores BOTH halves of the seeded offer', () => {
    const options = buildPaymentOptions(sampleMidGameView(), 'raynor', fakeCatalog())
    const state = createPaymentState(
      { workers: [{ key: areaCardId, value: 1 }], tokens: [{ key: 'GAS', value: 1 }] },
      options,
    )
    incToken(state, 'GAS')
    inc(state, areaCardKey)
    reset(state)
    expect(state.tokens.get('GAS')).toBe(1)
    expect(state.amounts.get(areaCardKey)).toBe(1)
  })

  it('a resource token counts as one resource of its own type in the totals', () => {
    // The engine scores tokens exactly like this (`ResourcePaymentQuery`): each shaves one
    // resource of the matching type off the cost before workers pay the remainder. A client that
    // ignored them would tell the player they are short when they are not.
    expect(
      paymentTotals({ workers: [], tokens: [{ key: 'MINERAL', value: 2 }] }, fakeCatalog()),
    ).toEqual({ mineral: 2, gas: 0 })
    expect(
      paymentTotals(
        { workers: [{ key: areaCardId, value: 1 }], tokens: [{ key: 'GAS', value: 1 }] },
        fakeCatalog(),
      ),
    ).toEqual({ mineral: 1, gas: 1 })
  })

  it('tokenBudget reads the holder\'s own tokens — empty under the base ruleset', () => {
    expect(tokenBudget(sampleMidGameView(), 'raynor').size).toBe(0)
  })
})

describe('tallyLine', () => {
  it('sums mineral/gas by option type and totals assigned workers, flagging the force mine the fixture already contains', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(NO_PAYMENT, options)
    inc(state, areaCardKey) // MINERAL, capacity 3, 2 already worked (fixture) → 2 + 2 = capacity + 1
    inc(state, areaCardKey)
    const permanentGasKey = options.find((o) => o.type === 'GAS')!.key
    inc(state, permanentGasKey)

    const line = tallyLine(state, { mineral: 2, gas: 1 })
    // Issue sc-boardgame/ui-browser#9: this exact assignment used to render with NO warning at
    // all — 2 already-worked + 2 more on a capacity-3 card is a single force mine.
    expect(line).toBe('paying 2 mineral (need 2) · 1 gas (need 1) · workers assigned 3 · 1 force mine')
  })

  it('omits the need hints entirely without a cost — never a false "need 0"', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(NO_PAYMENT, options)
    expect(tallyLine(state)).toBe('paying 0 mineral · 0 gas · workers assigned 0')
  })

  it('reports a full-deplete count distinctly from a single force mine', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(NO_PAYMENT, options)
    for (let i = 0; i < 3; i++) inc(state, areaCardKey) // 2 already worked + 3 = capacity + 2 → full deplete
    expect(tallyLine(state)).toBe('paying 3 mineral · 0 gas · workers assigned 3 · 1 full deplete')
  })

  it('reports an illegal count when an assignment is beyond any force mine', () => {
    const view = sampleMidGameView()
    const options = buildPaymentOptions(view, 'raynor', fakeCatalog())
    const state = createPaymentState(NO_PAYMENT, options)
    for (let i = 0; i < 10; i++) inc(state, areaCardKey) // 2 already worked + 10, way past capacity + 2
    expect(tallyLine(state)).toBe('paying 10 mineral · 0 gas · workers assigned 10 · 1 illegal')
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

  const permanentBase = {
    id: { '@kind': 'PermanentResourceId', owner: 'raynor', index: 0 } as const,
    key: 'p',
    label: 'Raynor permanent 0 (GAS)',
    type: 'GAS' as const,
    workersAlreadyOn: 0,
  }

  it('shows remaining capacity accounting for workers already on the card and this payment', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 1 }, 1)
    expect(line).toBe('Char/a0 (MINERAL) · 1/3 free · 1 already worked · paying 1')
  })

  it('exactly-at-capacity payment: NORMAL, no consequence label', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 1 }, 2)
    expect(line).toBe('Char/a0 (MINERAL) · 0/3 free · 1 already worked · paying 2')
    expect(line).not.toContain('force mine')
    expect(line).not.toContain('ILLEGAL')
  })

  it('one over capacity: SINGLE_FORCE_MINE — the overdraft is shown, not clamped away, and labeled', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 0, depletion: 'NONE' }, 4)
    expect(line).toBe('Char/a0 (MINERAL) · -1/3 free · paying 4 · force mine (partial deplete)')
  })

  it('two over capacity on an undepleted card: DOUBLE_FORCE_MINE_FULL_DEPLETE — the card leaves the game', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 0, depletion: 'NONE' }, 5)
    expect(line).toBe('Char/a0 (MINERAL) · -2/3 free · paying 5 · force mine (FULL DEPLETE — card destroyed)')
  })

  it('one over capacity on an already PARTIALLY_DEPLETED card also lands on full deplete — no second single step', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 0, depletion: 'PARTIALLY_DEPLETED' }, 4)
    expect(line).toBe('Char/a0 (MINERAL) · -1/3 free · paying 4 · force mine (FULL DEPLETE — card destroyed)')
  })

  it('beyond either force-mine step: ILLEGAL, will be rejected', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 0, depletion: 'NONE' }, 6)
    expect(line).toBe('Char/a0 (MINERAL) · -3/3 free · paying 6 · ILLEGAL — will be rejected')
  })

  it('a permanent resource can never be force mined — over capacity is ILLEGAL outright, never a force mine', () => {
    const line = optionLine({ ...permanentBase, capacity: 2 }, 3)
    expect(line).toBe('Raynor permanent 0 (GAS) · -1/2 free · paying 3 · ILLEGAL — will be rejected')
  })

  it('a permanent resource within capacity is just NORMAL', () => {
    const line = optionLine({ ...permanentBase, capacity: 2 }, 2)
    expect(line).toBe('Raynor permanent 0 (GAS) · 0/2 free · paying 2')
  })

  it('an already FULLY_DEPLETED card can never be mined further — always ILLEGAL, even for a small payment', () => {
    const line = optionLine({ ...base, capacity: 3, workersAlreadyOn: 0, depletion: 'FULLY_DEPLETED' }, 1)
    expect(line).toBe('Char/a0 (MINERAL) · 2/3 free · paying 1 · ILLEGAL — will be rejected')
  })

  it('the DEPLETED label (already-applied server state) and the force-mine consequence label coexist without conflating', () => {
    const line = optionLine({ ...base, capacity: 2, workersAlreadyOn: 2, depleted: true, depletion: 'PARTIALLY_DEPLETED' }, 1)
    expect(line).toContain('-1/2 free')
    expect(line).toContain('DEPLETED')
    expect(line).toContain('force mine (FULL DEPLETE — card destroyed)')
  })

  it('omits capacity and any consequence when the catalog does not know the card', () => {
    const line = optionLine({ ...base, capacity: undefined }, 0)
    expect(line).toBe('Char/a0 (MINERAL) · paying 0')
  })
})

describe('classifyPayment', () => {
  const areaId = { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 } as const
  const permanentId = { '@kind': 'PermanentResourceId', owner: 'raynor', index: 0 } as const
  const base = { id: areaId, key: 'k', label: 'Char/a0', type: 'MINERAL' as const, workersAlreadyOn: 0 }

  it('returns undefined when capacity is unknown — never guesses a consequence', () => {
    expect(classifyPayment({ ...base, capacity: undefined }, 5)).toBeUndefined()
  })

  it('NORMAL up to and including printed capacity', () => {
    expect(classifyPayment({ ...base, capacity: 3 }, 3)).toBe('NORMAL')
  })

  it('SINGLE_FORCE_MINE exactly one over capacity on an undepleted card', () => {
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'NONE' }, 4)).toBe('SINGLE_FORCE_MINE')
  })

  it('DOUBLE_FORCE_MINE_FULL_DEPLETE exactly two over capacity on an undepleted card', () => {
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'NONE' }, 5)).toBe('DOUBLE_FORCE_MINE_FULL_DEPLETE')
  })

  it('DOUBLE_FORCE_MINE_FULL_DEPLETE exactly one over capacity on a PARTIALLY_DEPLETED card', () => {
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'PARTIALLY_DEPLETED' }, 4)).toBe(
      'DOUBLE_FORCE_MINE_FULL_DEPLETE',
    )
  })

  it('ILLEGAL beyond either force-mine step', () => {
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'NONE' }, 6)).toBe('ILLEGAL')
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'PARTIALLY_DEPLETED' }, 5)).toBe('ILLEGAL')
  })

  it('ILLEGAL on a FULLY_DEPLETED card regardless of amount (CORE-BG-130)', () => {
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'FULLY_DEPLETED' }, 0)).toBe('ILLEGAL')
    expect(classifyPayment({ ...base, capacity: 3, depletion: 'FULLY_DEPLETED' }, 1)).toBe('ILLEGAL')
  })

  it('a permanent resource is NORMAL within capacity and ILLEGAL beyond it — never force mined (RES-BG-060)', () => {
    expect(classifyPayment({ ...base, id: permanentId, capacity: 2 }, 2)).toBe('NORMAL')
    expect(classifyPayment({ ...base, id: permanentId, capacity: 2 }, 3)).toBe('ILLEGAL')
  })
})

describe('buildCostOf', () => {
  it('BuildUnit: resolves the unit def cost directly from the catalog, no view needed', () => {
    const cost = buildCostOf(
      { '@type': 'BuildUnit', player: 'raynor', order: BUILD_ORDER, unit: 'terran_marine', areaIndex: 0, payment: NO_PAYMENT, destroys: [], useSpecialDiscount: false },
      fakeCostCatalog(),
    )
    expect(cost).toEqual({ mineral: 2, gas: 0 })
  })

  it('PurchaseBuildingOrModule (Building): resolves the building def cost, no view needed', () => {
    const cost = buildCostOf(
      {
        '@type': 'PurchaseBuildingOrModule',
        player: 'raynor',
        order: BUILD_ORDER,
        upgrade: { '@kind': 'Building', id: 'terran_first' },
        payment: NO_PAYMENT,
        useSpecialDiscount: false,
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
        order: BUILD_ORDER,
        upgrade: { '@kind': 'Module', id: { race: 'TERRAN', type: 'SUPPLY' } },
        payment: NO_PAYMENT,
        useSpecialDiscount: false,
      },
      fakeCostCatalog(),
    )
    expect(cost).toEqual({ mineral: 1, gas: 2 })
  })

  it('BuildBase: resolves the player race (via view faction) then the base def cost', () => {
    const cost = buildCostOf(
      { '@type': 'BuildBase', player: 'raynor', order: BUILD_ORDER, areaIndex: 0, payment: NO_PAYMENT, useSpecialDiscount: false },
      fakeCostCatalog(),
      sampleMidGameView(),
    )
    expect(cost).toEqual({ mineral: 4, gas: 4 })
  })

  it('BuildTransport: resolves the player race then the transport def cost', () => {
    const cost = buildCostOf(
      { '@type': 'BuildTransport', player: 'raynor', order: BUILD_ORDER, route: 4, payment: NO_PAYMENT, useSpecialDiscount: false },
      fakeCostCatalog(),
      sampleMidGameView(),
    )
    expect(cost).toEqual({ mineral: 2, gas: 1 })
  })

  it('BuildWorkers: multiplies the per-worker cost by count', () => {
    const cost = buildCostOf(
      { '@type': 'BuildWorkers', player: 'raynor', order: BUILD_ORDER, count: 3, payment: NO_PAYMENT, useSpecialDiscount: false },
      fakeCostCatalog(),
      sampleMidGameView(),
    )
    expect(cost).toEqual({ mineral: 3, gas: 0 })
  })

  it('BuildBase without a view cannot resolve the player race — returns undefined, not a false cost', () => {
    const cost = buildCostOf(
      { '@type': 'BuildBase', player: 'raynor', order: BUILD_ORDER, areaIndex: 0, payment: NO_PAYMENT, useSpecialDiscount: false },
      fakeCostCatalog(),
    )
    expect(cost).toBeUndefined()
  })

  it('returns undefined when the catalog does not know the referenced def', () => {
    const cost = buildCostOf(
      { '@type': 'BuildUnit', player: 'raynor', order: BUILD_ORDER, unit: 'unknown_unit', areaIndex: 0, payment: NO_PAYMENT, destroys: [], useSpecialDiscount: false },
      fakeCostCatalog(),
    )
    expect(cost).toBeUndefined()
  })

  // doc 02 §3 — `PurchaseTechnology` (every copy of a named design shares one printed cost, paid
  // once) and `UseIndustrialStrategy` (Stream 3's command; its cost lives on the card's own
  // `EventCardEffect` data, not a hard-coded literal — see catalogIndex's `eventCardDef`).
  function fakeTechAndEventCatalog(): CatalogIndex {
    return new CatalogIndex({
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
      eventCards: [
        {
          id: 30,
          printedName: 'Industrial Strategy',
          kind: 'STRATEGY',
          stage: 'REGROUPING',
          keepInPlayArea: false,
          cardText: '',
          abilities: [],
          strategy: true,
          effects: [{ kind: 'OffersConquestPointForResourceCostAtRegroupingOpen', cost: { mineral: 1, gas: 1 }, conquestPoints: 1 }],
        },
      ],
    } as unknown as CatalogJson)
  }

  it('PurchaseTechnology: resolves the printed cost of the named technology (paid once, not per copy)', () => {
    const cost = buildCostOf(
      { '@type': 'PurchaseTechnology', player: 'raynor', order: BUILD_ORDER, techName: 'Siege Tech', payment: NO_PAYMENT },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toEqual({ mineral: 2, gas: 1 })
  })

  it('PurchaseTechnology: returns undefined (not a false cost) when the tech name misses the catalog', () => {
    const cost = buildCostOf(
      { '@type': 'PurchaseTechnology', player: 'raynor', order: BUILD_ORDER, techName: 'Nonexistent', payment: NO_PAYMENT },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toBeUndefined()
  })

  it('UseIndustrialStrategy: reads the cost from the card\'s own effect data, not a hard-coded literal', () => {
    const cost = buildCostOf(
      { '@type': 'UseIndustrialStrategy', player: 'raynor', card: 30, payment: NO_PAYMENT },
      fakeTechAndEventCatalog(),
    )
    expect(cost).toEqual({ mineral: 1, gas: 1 })
  })

  it('UseIndustrialStrategy: returns undefined when the event card is unknown to the catalog', () => {
    const cost = buildCostOf(
      { '@type': 'UseIndustrialStrategy', player: 'raynor', card: 999, payment: NO_PAYMENT },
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
