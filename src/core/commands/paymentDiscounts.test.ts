// Regression suite for the live defect: **the suggested payment ignored an active discount.**
//
// Reported verbatim from real play:
//
//   > event cards: discounts: Example: Technological Advance: This technology card allows me to
//   > purchase a technology card with discount of one resource - the console does not reflect
//   > discounts like that - the suggested payment is always the full amount which the rulesEngine
//   > rejects. If I manually edit the payment amount to one less it works and the rulesEngine
//   > accepts it. But the console should reflect that
//
// The mechanism, measured against the engine at `bf6039b` and a LIVE server:
//
//   * `payment` is one of the documented carve-outs the console must compose itself — the engine
//     does not enumerate the payment space. For a card-funded purchase it does offer ONE canonical
//     payment per candidate, and the console relays it verbatim.
//   * That canonical payment is `LegalCommandGenerator.canonicalDiscountedPayment`, which is
//     deliberately FULL PRICE whenever the player can afford full price ("the discount is optional
//     — 'at a discount,' never a requirement to use it") and only falls back to the discounted
//     total when he can't.
//   * `BuildDecider.paysCost` accepts a payment that totals the printed cost EXACTLY, or — only
//     under a discount — exactly one mineral OR one gas less, never both, never two off one side.
//     So full price is *accepted*, not rejected: what the old console did was silently FORFEIT the
//     discount the card was played for. Live, on Technological Advance funding Siege Mode
//     (printed 1 mineral + 1 gas): the old suggestion was accepted and spent 2 workers; the new
//     one is accepted and spends 1. Paying two under is `IncorrectResourcePayment` (RES_BG_020) —
//     which is exactly why {@link discountPayment} must never subtract twice.
//
// Every catalog fixture below is REAL engine data, cross-checked against `catalog.golden.json` by
// the last describe block so the copy cannot drift silently.

import { NO_PAYMENT, workersOnly } from '../model/commands.js'
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Command, EventCardResolution, PaymentWire } from '../model/commands.js'
import type { CatalogJson, EventCardDefJson } from '../model/catalog.js'
import { CatalogIndex } from '../catalogIndex.js'
import {
  costHintLine,
  discountPayment,
  grantedPurchaseDiscount,
  paymentTotals,
  resourceTypeOf,
} from './paymentEditor.js'
import { candidateResolutionsFor, purchaseCostHint, resolutionModelsFor } from './resolutionEditor.js'

// ── real catalog rows ────────────────────────────────────────────────────────
// `rulesEngine/src/test/java/engine/catalog/catalog.golden.json`, verbatim.

const REAL_EVENT_CARDS: EventCardDefJson[] = [
  // The two one-resource discounts (`free: false`) …
  { id: 22, printedName: 'Technological Advance', effects: [{ kind: 'GrantsTechnology', free: false }] },
  { id: 5, printedName: 'Base Construction', effects: [{ kind: 'GrantsBuildingOrModule', free: false }] },
  // … and their `free: true` siblings, which are NOT discounts: cost zero, payment must be empty.
  { id: 65, printedName: 'Technological Breakthrough', effects: [{ kind: 'GrantsTechnology', free: true }] },
  { id: 29, printedName: 'Brilliant Engineering', effects: [{ kind: 'GrantsBuildingOrModule', free: true }] },
  // A control: a card that funds no purchase at all.
  { id: 16, printedName: 'Refinery Bombardement', effects: [{ kind: 'DepleteAreas', maxAreas: 1, optional: false }] },
] as unknown as EventCardDefJson[]

/** Terran technology designs, with the printed costs the engine ships. */
const REAL_TECH_CARDS = [
  { id: 112, kind: 'TechnologyCard', techName: 'Siege Mode', cost: { mineral: 1, gas: 1 } },
  { id: 109, kind: 'TechnologyCard', techName: 'Lockdown', cost: { mineral: 0, gas: 1 } },
  { id: 101, kind: 'TechnologyCard', techName: 'Bunker', cost: { mineral: 1, gas: 0 } },
  { id: 111, kind: 'TechnologyCard', techName: 'Nuke', cost: { mineral: 1, gas: 2 } },
]

const REAL_PERMANENT_RESOURCES = [
  { type: 'MINERAL', capacity: 4 },
  { type: 'GAS', capacity: 2 },
]

// Verified against the engine's golden catalog by the suite at the bottom of this file. Two data
// changes came with the Brood War arc: `unlocksUnit` became the list `unlocksUnits` (a Brood War
// building can unlock more than one unit) and every def gained `availability`. The Barracks II cost
// also changed — engine `f023c00` fixed the printed base-game cost from 1 mineral 1 gas to 1
// mineral — which is a real rules correction, not a schema detail.
const REAL_BUILDINGS = [
  { id: 'terran_factory_1', race: 'TERRAN', printedName: 'Factory', level: 1, cost: { mineral: 2, gas: 0 }, unlocksUnits: ['terran_vulture'], track: 'SECOND', availability: 'BOTH' },
  { id: 'terran_barracks_2', race: 'TERRAN', printedName: 'Barracks', level: 2, cost: { mineral: 1, gas: 0 }, unlocksUnits: ['terran_firebat'], track: 'FIRST', availability: 'BASE_ONLY' },
]

const REAL_RESOURCE_CARDS = [
  { id: { kind: 'AreaResourceCardId', planet: 'abaddon', areaIndex: 0 }, type: 'MINERAL', capacity: 3 },
  { id: { kind: 'AreaResourceCardId', planet: 'antiga_prime', areaIndex: 0 }, type: 'GAS', capacity: 2 },
]

const catalog = new CatalogIndex({
  eventCards: REAL_EVENT_CARDS,
  cards: REAL_TECH_CARDS,
  permanentResources: REAL_PERMANENT_RESOURCES,
  buildings: REAL_BUILDINGS,
  resourceCards: REAL_RESOURCE_CARDS,
} as unknown as CatalogJson)

// ── payment fixtures ─────────────────────────────────────────────────────────

const MINERAL = { '@kind': 'PermanentResourceId', owner: 'p1', index: 0 } as const
const GAS = { '@kind': 'PermanentResourceId', owner: 'p1', index: 1 } as const
const AREA_MINERAL = { '@kind': 'AreaResourceCardId', planet: 'abaddon', areaIndex: 0 } as const
const AREA_GAS = { '@kind': 'AreaResourceCardId', planet: 'antiga_prime', areaIndex: 0 } as const

function pay(...entries: [typeof MINERAL | typeof GAS | typeof AREA_MINERAL | typeof AREA_GAS, number][]): PaymentWire {
  // The Brood War `Payment` shape: a worker assignment plus resource tokens. These fixtures are
  // all base-ruleset, so the token half is always empty; `payTokens` covers the other half.
  return workersOnly(entries.map(([key, value]) => ({ key, value })))
}

/**
 * A `PlayEventCard` candidate exactly as the engine enumerates it — captured verbatim from a live
 * `GET /api/legal-commands` on a server running engine `bf6039b`, seat `p1`, Regrouping Step 8
 * holding Technological Advance (#22). Note `payment` is the FULL printed price: this is the
 * payload the old console relayed unchanged.
 */
function techCandidate(card: number, techName: string, payment: PaymentWire, addOneToHand = false): Command {
  return {
    '@type': 'PlayEventCard',
    player: 'p1',
    cards: [card],
    resolutions: [{ key: card, value: { '@kind': 'PurchaseTechnologyChoice', techName, payment, addOneToHand } }],
  } as unknown as Command
}

function upgradeCandidate(card: number, buildingId: string, payment: PaymentWire): Command {
  return {
    '@type': 'PlayEventCard',
    player: 'p1',
    cards: [card],
    resolutions: [
      {
        key: card,
        value: {
          '@kind': 'PurchaseBuildingOrModuleChoice',
          upgrade: { '@kind': 'Building', id: buildingId },
          payment,
        },
      },
    ],
  } as unknown as Command
}

function techModel(card: number, candidates: Command[]) {
  const resolutions: EventCardResolution[] = candidateResolutionsFor(candidates, [card], card)
  const models = resolutionModelsFor(card, catalog.eventCardDef(card), resolutions, { catalog })
  const model = models[0]!
  if (model.kind !== 'purchaseTechnology') throw new Error(`expected purchaseTechnology, got ${model.kind}`)
  return model
}

function upgradeModel(card: number, candidates: Command[]) {
  const resolutions: EventCardResolution[] = candidateResolutionsFor(candidates, [card], card)
  const models = resolutionModelsFor(card, catalog.eventCardDef(card), resolutions, { catalog })
  const model = models[0]!
  if (model.kind !== 'purchaseBuildingOrModule') throw new Error(`expected purchaseBuildingOrModule, got ${model.kind}`)
  return model
}

// ── the defect, end to end ───────────────────────────────────────────────────

describe('a discount-granting card discounts the suggested payment', () => {
  // THE reported case. FAILS before the fix: the suggestion was `1 mineral + 1 gas`.
  it('Technological Advance suggests the DISCOUNTED amount for a technology purchase', () => {
    const model = techModel(22, [techCandidate(22, 'Siege Mode', pay([MINERAL, 1], [GAS, 1]))])
    const row = model.techs.items.find((t) => t.techName === 'Siege Mode')!

    expect(model.discount).toBe('oneResource')
    // Printed 1 mineral + 1 gas; one mineral comes off (the engine's own mineral-first order).
    expect(paymentTotals(row.payment, catalog)).toEqual({ mineral: 0, gas: 1 })
    expect(row.payment).toEqual(pay([GAS, 1]))
  })

  it('a technology whose printed cost is one resource discounts to an empty payment', () => {
    // Verified live: `payments: []` was accepted for Lockdown (printed 1 gas).
    const model = techModel(22, [techCandidate(22, 'Lockdown', pay([GAS, 1]))])
    expect(model.techs.items[0]!.payment).toEqual(NO_PAYMENT)
  })

  it('Base Construction discounts a building purchase the same way', () => {
    // Barracks II prints 1 mineral (engine `f023c00` corrected this from 1 mineral 1 gas), so the
    // full-price offer is a single mineral worker and the discount takes it off entirely.
    const model = upgradeModel(5, [upgradeCandidate(5, 'terran_barracks_2', pay([MINERAL, 1]))])
    expect(model.discount).toBe('oneResource')
    expect(model.upgrades.items[0]!.payment).toEqual(NO_PAYMENT)
  })

  it('discounts an area-resource-card payment, not just the permanent resources', () => {
    const model = techModel(22, [techCandidate(22, 'Nuke', pay([AREA_MINERAL, 1], [AREA_GAS, 2]))])
    expect(model.techs.items[0]!.payment).toEqual(pay([AREA_GAS, 2]))
  })

  it('a multi-worker entry loses ONE worker, not the whole entry', () => {
    // Nuke prints 1 mineral + 2 gas; the mineral side is what comes off, leaving both gas workers.
    const model = techModel(22, [techCandidate(22, 'Nuke', pay([MINERAL, 1], [GAS, 2]))])
    expect(paymentTotals(model.techs.items[0]!.payment, catalog)).toEqual({ mineral: 0, gas: 2 })
  })

  it('takes the discount off GAS when the printed cost has no mineral side', () => {
    const model = techModel(22, [techCandidate(22, 'Lockdown', pay([AREA_GAS, 1]))])
    expect(paymentTotals(model.techs.items[0]!.payment, catalog)).toEqual({ mineral: 0, gas: 0 })
  })

  it('carries the printed cost on the row so the hint can state it', () => {
    const model = techModel(22, [techCandidate(22, 'Siege Mode', pay([MINERAL, 1], [GAS, 1]))])
    expect(model.techs.items[0]!.cost).toEqual({ mineral: 1, gas: 1 })
  })
})

// ── the control: no discount means no subtraction ────────────────────────────

describe('no discount in force means the suggestion is untouched', () => {
  // The other half of the reported defect: a fix that always subtracts is just as wrong.
  it('Technological BREAKTHROUGH (free) leaves the empty payment empty', () => {
    const model = techModel(65, [techCandidate(65, 'Siege Mode', NO_PAYMENT)])
    expect(model.discount).toBe('free')
    expect(model.free).toBe(true)
    expect(model.techs.items[0]!.payment).toEqual(NO_PAYMENT)
  })

  it('a `free` grant never subtracts from a payment that somehow arrives non-empty', () => {
    // `free: true` forces the cost to zero and `classifyPayment` runs with NO discount, so the
    // payment must be exactly empty. Subtracting one from a wrong payment would not rescue it.
    const model = techModel(65, [techCandidate(65, 'Siege Mode', pay([MINERAL, 1], [GAS, 1]))])
    expect(model.techs.items[0]!.payment).toEqual(pay([MINERAL, 1], [GAS, 1]))
  })

  it('Brilliant Engineering (free) leaves a building purchase at zero', () => {
    const model = upgradeModel(29, [upgradeCandidate(29, 'terran_barracks_2', NO_PAYMENT)])
    expect(model.discount).toBe('free')
    expect(model.upgrades.items[0]!.payment).toEqual(NO_PAYMENT)
  })

  it('an ALREADY-discounted suggestion is not discounted twice', () => {
    // When the player can't afford full price the engine's canonical payment is already one
    // short. Live proof that a second subtraction is fatal: paying nothing for Siege Mode
    // (printed 1 mineral + 1 gas) was rejected `IncorrectResourcePayment` / RES_BG_020.
    const model = techModel(22, [techCandidate(22, 'Siege Mode', pay([GAS, 1]))])
    expect(model.techs.items[0]!.payment).toEqual(pay([GAS, 1]))
  })

  it('a payment the catalog cannot type is left exactly as offered', () => {
    const unknownCard = { '@kind': 'AreaResourceCardId', planet: 'Nowhere', areaIndex: 9 } as const
    const offered = { workers: [{ key: unknownCard, value: 2 }], tokens: [] } as unknown as PaymentWire
    const model = techModel(22, [techCandidate(22, 'Siege Mode', offered)])
    expect(model.techs.items[0]!.payment).toEqual(offered)
  })
})

// ── the conditions each discount carries ─────────────────────────────────────

describe('each discount applies only where its condition holds', () => {
  it('GrantsTechnology discounts a technology and nothing else', () => {
    expect(grantedPurchaseDiscount(catalog.eventCardDef(22), 'technology')).toBe('oneResource')
    expect(grantedPurchaseDiscount(catalog.eventCardDef(22), 'buildingOrModule')).toBe('none')
  })

  it('GrantsBuildingOrModule discounts a building/module and nothing else', () => {
    expect(grantedPurchaseDiscount(catalog.eventCardDef(5), 'buildingOrModule')).toBe('oneResource')
    expect(grantedPurchaseDiscount(catalog.eventCardDef(5), 'technology')).toBe('none')
  })

  it('a card that funds no purchase grants no discount to either', () => {
    expect(grantedPurchaseDiscount(catalog.eventCardDef(16), 'technology')).toBe('none')
    expect(grantedPurchaseDiscount(catalog.eventCardDef(16), 'buildingOrModule')).toBe('none')
  })

  it('an unknown card (catalog miss) grants no discount — never a guessed one', () => {
    expect(grantedPurchaseDiscount(undefined, 'technology')).toBe('none')
    expect(grantedPurchaseDiscount(catalog.eventCardDef(9999), 'technology')).toBe('none')
  })

  it('the discount is read from typed effect data, never from the printed name', () => {
    // Same printed name, effects stripped → no discount. A name-switching fix would still say
    // "oneResource" here, which is exactly the class of fix the user rejected.
    const nameOnly = new CatalogIndex({
      eventCards: [{ id: 22, printedName: 'Technological Advance', effects: [] }],
    } as unknown as CatalogJson)
    expect(grantedPurchaseDiscount(nameOnly.eventCardDef(22), 'technology')).toBe('none')
  })

  it('a zero printed cost has nothing to discount', () => {
    // `paysCost`'s own note: a resource already at zero makes the discounted branch unsatisfiable
    // by any real payment, so there is never a negative total to suggest.
    expect(discountPayment(NO_PAYMENT, { mineral: 0, gas: 0 }, 'oneResource', catalog)).toEqual(NO_PAYMENT)
  })
})

// ── stacking, pinned against the engine ──────────────────────────────────────

describe('the discounts never stack — one resource off is the maximum', () => {
  // `BuildDecider.paysCost` (engine bf6039b) is the whole rule:
  //     mineralsPaid == cost.mineral     && gasPaid == cost.gas          -> ok (full price)
  //     mineralsPaid == cost.mineral - 1 && gasPaid == cost.gas          -> ok (discount)
  //     gasPaid      == cost.gas - 1     && mineralsPaid == cost.mineral -> ok (discount)
  // There is no branch taking one off BOTH sides, and no branch taking two off one side. It is
  // also structurally unreachable: `SPO-BG-060`'s discount is the `useSpecialDiscount` field on
  // the five CONSTRUCTION commands, while a card-funded purchase is an `EventCardResolution` with
  // no such field — `EventCardDecider` passes `!effect.free()` in on its own.
  it('SPO-BG-060 and the card discount cannot both be claimed on one payment', () => {
    // Nothing in the resolution model even carries `useSpecialDiscount` — assert the wire shape
    // stays that way, so a future field addition trips this test rather than shipping a stack.
    const model = techModel(22, [techCandidate(22, 'Siege Mode', pay([MINERAL, 1], [GAS, 1]))])
    expect(model.techs.items[0]).not.toHaveProperty('useSpecialDiscount')
    expect(paymentTotals(model.techs.items[0]!.payment, catalog)).toEqual({ mineral: 0, gas: 1 })
  })

  it('the hint says "1 of either less" even if both flags are somehow passed', () => {
    expect(costHintLine({ mineral: 1, gas: 1 }, true, 'oneResource')).toBe(
      'need 1 mineral 1 gas, or 1 of either less (event card discount)',
    )
  })

  it('discountPayment applied twice takes only the first resource off', () => {
    const cost = { mineral: 1, gas: 1 }
    const once = discountPayment(pay([MINERAL, 1], [GAS, 1]), cost, 'oneResource', catalog)
    const twice = discountPayment(once, cost, 'oneResource', catalog)
    expect(twice).toEqual(once)
    expect(paymentTotals(twice, catalog)).toEqual({ mineral: 0, gas: 1 })
  })
})

// ── the discount is visible ──────────────────────────────────────────────────

describe('the cost hint says a discount was applied', () => {
  it('states the printed cost AND the discount, in the special-order either-or style', () => {
    const model = techModel(22, [techCandidate(22, 'Siege Mode', pay([MINERAL, 1], [GAS, 1]))])
    expect(purchaseCostHint(model, model.techs.items[0])).toBe(
      'need 1 mineral 1 gas, or 1 of either less (event card discount)',
    )
  })

  it('a free grant says so instead of quoting a cost', () => {
    const model = techModel(65, [techCandidate(65, 'Siege Mode', NO_PAYMENT)])
    expect(purchaseCostHint(model, model.techs.items[0])).toBe('free — payment must be empty')
  })

  it('the M10.4 special-order wording is unchanged', () => {
    expect(costHintLine({ mineral: 2, gas: 1 }, true)).toBe('need 2 mineral 1 gas, or 1 of either less (special discount)')
    expect(costHintLine({ mineral: 2, gas: 1 }, false)).toBe('need 2 mineral 1 gas')
  })

  it('omits the hint rather than printing a false "need 0" on a catalog miss', () => {
    const model = techModel(22, [techCandidate(22, 'Unknown Design', pay([MINERAL, 1]))])
    expect(model.techs.items[0]!.cost).toBeUndefined()
    expect(purchaseCostHint(model, model.techs.items[0])).toBeUndefined()
  })

  it('is undefined for a model that is not a purchase at all', () => {
    expect(purchaseCostHint({ kind: 'none' }, undefined)).toBeUndefined()
  })
})

// ── the pure helpers ─────────────────────────────────────────────────────────

describe('resourceTypeOf / paymentTotals', () => {
  it('types both permanent resources and area cards from the catalog', () => {
    expect(resourceTypeOf(MINERAL, catalog)).toBe('MINERAL')
    expect(resourceTypeOf(GAS, catalog)).toBe('GAS')
    expect(resourceTypeOf(AREA_MINERAL, catalog)).toBe('MINERAL')
    expect(resourceTypeOf(AREA_GAS, catalog)).toBe('GAS')
  })

  it('is undefined without a catalog rather than guessing', () => {
    expect(resourceTypeOf(MINERAL, undefined)).toBeUndefined()
  })

  it('splits a mixed payment by type', () => {
    expect(paymentTotals(pay([MINERAL, 2], [AREA_MINERAL, 1], [GAS, 1]), catalog)).toEqual({ mineral: 3, gas: 1 })
  })
})

// ── drift alarm ──────────────────────────────────────────────────────────────

const GOLDEN_PATH = join(import.meta.dirname, '../../../..', 'rulesEngine/src/test/java/engine/catalog/catalog.golden.json')
const goldenAvailable = existsSync(GOLDEN_PATH)

describe.skipIf(!goldenAvailable)("the fixtures above are the engine's own catalog data", () => {
  it('every inlined event card matches `catalog.golden.json` exactly', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { eventCards: EventCardDefJson[] }
    for (const ours of REAL_EVENT_CARDS) {
      const theirs = golden.eventCards.find((c) => c.id === ours.id)
      expect(theirs, `event card #${ours.id} is gone from the engine catalog`).toBeDefined()
      expect({ id: theirs!.id, printedName: theirs!.printedName, effects: theirs!.effects }).toEqual({
        id: ours.id,
        printedName: ours.printedName,
        effects: ours.effects,
      })
    }
  })

  it('every inlined building matches the engine catalog', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { buildings: { id: string }[] }
    for (const ours of REAL_BUILDINGS) {
      expect(golden.buildings.find((b) => b.id === ours.id)).toEqual(ours)
    }
  })

  it('every inlined resource card matches the engine catalog', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { resourceCards: { id: { planet: string; areaIndex: number } }[] }
    for (const ours of REAL_RESOURCE_CARDS) {
      const theirs = golden.resourceCards.find(
        (r) => r.id.planet === ours.id.planet && r.id.areaIndex === ours.id.areaIndex,
      )
      expect(theirs).toEqual(ours)
    }
  })

  it('every inlined technology cost matches the engine catalog', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as {
      cards: { id: number; kind: string; techName?: string; cost?: unknown }[]
    }
    for (const ours of REAL_TECH_CARDS) {
      const theirs = golden.cards.find((c) => c.id === ours.id)
      expect(theirs, `card #${ours.id} is gone from the engine catalog`).toBeDefined()
      expect({ kind: theirs!.kind, techName: theirs!.techName, cost: theirs!.cost }).toEqual({
        kind: ours.kind,
        techName: ours.techName,
        cost: ours.cost,
      })
    }
  })

  it('the permanent resources are still one MINERAL and one GAS card, in that order', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { permanentResources: unknown[] }
    expect(golden.permanentResources).toEqual(REAL_PERMANENT_RESOURCES)
  })

  it('EVERY discount-bearing effect the engine ships is one this module handles', () => {
    // The whole discount surface, enumerated from the engine rather than from memory: if a
    // milestone adds a third `free`-flagged purchase effect (or renames one), this trips instead
    // of the console silently going back to suggesting full price.
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { eventCards: EventCardDefJson[] }
    const withFreeFlag = new Set<string>()
    for (const card of golden.eventCards) {
      for (const effect of card.effects ?? []) {
        if ('free' in effect) withFreeFlag.add(effect.kind)
      }
    }
    expect([...withFreeFlag].sort()).toEqual(['GrantsBuildingOrModule', 'GrantsTechnology'])
  })

  it('every card carrying one of those effects resolves to a discount this module names', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { eventCards: EventCardDefJson[] }
    const index = new CatalogIndex({ eventCards: golden.eventCards } as unknown as CatalogJson)
    const seen = new Set<string>()
    for (const card of golden.eventCards) {
      for (const target of ['technology', 'buildingOrModule'] as const) {
        seen.add(grantedPurchaseDiscount(index.eventCardDef(card.id), target))
      }
    }
    expect([...seen].sort()).toEqual(['free', 'none', 'oneResource'])
  })
})
