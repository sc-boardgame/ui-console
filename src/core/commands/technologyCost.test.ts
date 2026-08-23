// Regression suite for the live defect: **the console quoted a price the engine does not charge,
// and paying it was rejected.**
//
// Reported verbatim from real play (the correction that reopened the discount investigation):
//
//   > 1 mineral + 1 gas was NOT accepted in my game. I'm pretty sure it rejects if you try to pay
//   > more than actually needed
//
// The user was right and the earlier "full price is always accepted" reading was wrong. The
// mechanism, measured against engine `bf6039b` on a LIVE server:
//
//   * `RES_BG_020` is an EQUALITY. `BuildDecider.paysCost` accepts the printed cost exactly, or
//     (under a discount) exactly one resource less. Paying MORE is `IncorrectResourcePayment`,
//     exactly like paying less. There is no "at least" anywhere in the payment rules.
//   * **A technology NAME does not determine a cost.** The shipped catalog carries SIX cards named
//     `Cloaking Field`: ids 103/104/142/143 at `0m 2g` (`JoinsCombatDeckAsReinforcement`) and
//     179/217 at `0m 1g` (`PermanentPlayAreaEffect`). Two distinct designs, one name.
//   * The engine prices a purchase from the lowest-`CardId` copy in THE PLAYER'S OWN
//     `technologyDeck` (`ResearchDecider.classifyTechnologyPurchase`, reused verbatim by
//     `EventCardDecider` for a card-funded purchase). `buildCostOf` priced it from the first row in
//     the WHOLE CATALOG with a matching name.
//   * So a player holding only the 1-gas design was told "need 0 mineral 2 gas". Paying that is
//     rejected; paying one less is accepted — the user's report, exactly, including the workaround.
//
// Live, engine `bf6039b`, four independent games (`/admin/bootstrap` seeds 1, 2, 4):
//
//     engine's offered payment : 1 gas
//     console's displayed cost : 0 mineral 2 gas
//     submit 2 gas  -> 422 IncorrectResourcePayment {cost: {mineral:0, gas:1}} / RES_BG_020
//     submit 1 gas  -> 200 accepted
//
// (Seeds 3 and 5 held the 2-gas design instead, and the wrong lookup happened to agree — which is
// why this reads as intermittent rather than always-broken.)
//
// Every catalog fixture below is REAL engine data, cross-checked against `catalog.golden.json` by
// the last describe block.

import { NO_PAYMENT, workersOnly } from '../model/commands.js'
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CatalogJson } from '../model/catalog.js'
import type { PlayerView } from '../model/view.js'
import type { PurchaseTechnology } from '../model/commands.js'
import { CatalogIndex } from '../catalogIndex.js'
import { buildCostOf, playerTechnologyDeck, technologyCostFor } from './paymentEditor.js'
import { labelCommand } from './labels.js'

// ── real catalog rows ────────────────────────────────────────────────────────
// `rulesEngine/src/test/java/engine/catalog/catalog.golden.json`, `cards[]`, verbatim.
//
// ORDER MATTERS IN THIS FIXTURE. The dear (2-gas) design is listed FIRST, exactly as the shipped
// catalog lists it — that is what made "first row wins" quote 2 gas to a player holding the cheap
// one. A fixture that listed them the other way round would pass even with the bug present.

const CLOAKING_FIELD_2G = {
  kind: 'TechnologyCard', id: 103, printedName: 'Cloaking Field', techName: 'Cloaking Field',
  cost: { mineral: 0, gas: 2 }, outcome: { kind: 'JoinsCombatDeckAsReinforcement' }, cardText: '',
}
const CLOAKING_FIELD_1G = {
  kind: 'TechnologyCard', id: 179, printedName: 'Cloaking Field', techName: 'Cloaking Field',
  cost: { mineral: 0, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '',
}
/** A design the catalog prices exactly one way — the 35 names that were never ambiguous. */
const SIEGE_MODE = {
  kind: 'TechnologyCard', id: 112, printedName: 'Siege Mode', techName: 'Siege Mode',
  cost: { mineral: 1, gas: 1 }, outcome: { kind: 'JoinsCombatDeckAsStandard' }, cardText: '',
}

const catalog = new CatalogIndex({
  cards: [CLOAKING_FIELD_2G, CLOAKING_FIELD_1G, SIEGE_MODE],
} as unknown as CatalogJson)

/** A view whose seat `raynor` holds exactly `deck`. `technologyDeck` is owner-only on the wire. */
function viewWithDeck(deck: number[]): PlayerView {
  return {
    state: { players: [{ key: 'raynor', value: { faction: 'TERRAN', technologyDeck: deck } }] },
  } as unknown as PlayerView
}

/** A view where the seat's `technologyDeck` field is absent — i.e. redacted, as for another seat. */
function viewWithoutDeck(): PlayerView {
  return { state: { players: [{ key: 'raynor', value: { faction: 'TERRAN' } }] } } as unknown as PlayerView
}

function purchase(techName: string): PurchaseTechnology {
  const order = { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 } as const
  return { '@type': 'PurchaseTechnology', player: 'raynor', order, techName, payment: NO_PAYMENT } as PurchaseTechnology
}

// ── the defect ───────────────────────────────────────────────────────────────

describe('a technology is priced from the player’s own deck, as the engine prices it', () => {
  // THE reported case. FAILS before the fix: `buildCostOf` returned the catalog's first row, 2 gas.
  it('quotes 1 gas to a player who holds the 1-gas design, not the catalog’s first row', () => {
    expect(buildCostOf(purchase('Cloaking Field'), catalog, viewWithDeck([CLOAKING_FIELD_1G.id]))).toEqual({
      mineral: 0,
      gas: 1,
    })
  })

  it('quotes 2 gas to a player who holds the 2-gas design', () => {
    expect(buildCostOf(purchase('Cloaking Field'), catalog, viewWithDeck([CLOAKING_FIELD_2G.id]))).toEqual({
      mineral: 0,
      gas: 2,
    })
  })

  it('holding both copies, the LOWEST CardId wins — the engine’s own tie-break', () => {
    // `classifyTechnologyPurchase`: matching.sorted(comparingInt(CardId::index)).get(0).cost()
    const both = viewWithDeck([CLOAKING_FIELD_1G.id, CLOAKING_FIELD_2G.id])
    expect(buildCostOf(purchase('Cloaking Field'), catalog, both)).toEqual({ mineral: 0, gas: 2 })
    // …and deck ORDER must not change the answer; only the id does.
    const reversed = viewWithDeck([CLOAKING_FIELD_2G.id, CLOAKING_FIELD_1G.id])
    expect(buildCostOf(purchase('Cloaking Field'), catalog, reversed)).toEqual({ mineral: 0, gas: 2 })
  })

  it('the menu label quotes the same price the engine will charge', () => {
    expect(labelCommand(purchase('Cloaking Field'), { catalog, view: viewWithDeck([CLOAKING_FIELD_1G.id]) })).toBe(
      'purchase technology "Cloaking Field" (paying 0 mineral 1 gas)',
    )
  })

  it('an unambiguous design is unaffected — the deck and the catalog agree', () => {
    expect(buildCostOf(purchase('Siege Mode'), catalog, viewWithDeck([SIEGE_MODE.id]))).toEqual({ mineral: 1, gas: 1 })
    expect(buildCostOf(purchase('Siege Mode'), catalog, undefined)).toEqual({ mineral: 1, gas: 1 })
  })
})

// ── the source that actually carries production ──────────────────────────────

describe('the engine’s own offered payment is the first source of truth', () => {
  // This is the path that matters live. `PlayerView.withoutHiddenCards` zeroes `technologyDeck`
  // "for every player including viewer himself", so the deck can NEVER answer against a real
  // server — but `legal-commands` already published the answer as the candidate's own payment.
  const gas = { '@kind': 'PermanentResourceId', owner: 'raynor', index: 1 } as const
  const mineral = { '@kind': 'PermanentResourceId', owner: 'raynor', index: 0 } as const
  const priced = new CatalogIndex({
    cards: [CLOAKING_FIELD_2G, CLOAKING_FIELD_1G, SIEGE_MODE],
    permanentResources: [{ type: 'MINERAL', capacity: 4 }, { type: 'GAS', capacity: 2 }],
  } as unknown as CatalogJson)

  /** `payment` is given as the bare worker list; the Brood War `Payment` wrapper is added here. */
  function purchaseWithPayment(techName: string, workers: unknown): PurchaseTechnology {
    return { ...purchase(techName), payment: { workers, tokens: [] } } as unknown as PurchaseTechnology
  }

  /** The same, with resource tokens (`RES-BW-105`) as part of the offer. */
  function purchaseWithTokens(
    techName: string,
    workers: unknown,
    tokens: unknown,
  ): PurchaseTechnology {
    return { ...purchase(techName), payment: { workers, tokens } } as unknown as PurchaseTechnology
  }

  it('prices the ambiguous design correctly with NO deck at all, from the offer', () => {
    // The exact live shape: engine offers 1 gas, catalog's first row says 2 gas, no deck in view.
    const cmd = purchaseWithPayment('Cloaking Field', [{ key: gas, value: 1 }])
    expect(buildCostOf(cmd, priced, viewWithoutDeck())).toEqual({ mineral: 0, gas: 1 })
  })

  it('and the label therefore states the price the engine will actually charge', () => {
    const cmd = purchaseWithPayment('Cloaking Field', [{ key: gas, value: 1 }])
    expect(labelCommand(cmd, { catalog: priced, view: viewWithoutDeck() })).toBe(
      'purchase technology "Cloaking Field" (paying 0 mineral 1 gas)',
    )
  })

  it('the offer outranks the deck and the catalog when all three could answer', () => {
    const cmd = purchaseWithPayment('Cloaking Field', [{ key: gas, value: 2 }])
    expect(buildCostOf(cmd, priced, viewWithDeck([CLOAKING_FIELD_1G.id]))).toEqual({ mineral: 0, gas: 2 })
  })

  it('reads a resource-token offer as the resources it actually pays', () => {
    // Brood War (`RES-BW-105`): a token pays one resource of its own type, with no worker and no
    // catalog lookup involved. Scoring only the worker half would understate the price — exactly
    // the failure mode this whole describe block exists to prevent.
    const cmd = purchaseWithTokens('Cloaking Field', [], [{ key: 'GAS', value: 1 }])
    expect(buildCostOf(cmd, priced, viewWithoutDeck())).toEqual({ mineral: 0, gas: 1 })
  })

  it('splits a mixed offer by resource type, not by worker count', () => {
    // The coordinator's split hypothesis, pinned: 2 workers is not "2 mineral" — RES_BG_020 checks
    // the mineral and gas totals separately, so the cost must be read the same way.
    const cmd = purchaseWithPayment('Siege Mode', [{ key: mineral, value: 1 }, { key: gas, value: 1 }])
    expect(buildCostOf(cmd, priced, undefined)).toEqual({ mineral: 1, gas: 1 })
  })

  it('ignores an offer the catalog cannot fully type rather than undercounting it', () => {
    const unknown = { '@kind': 'AreaResourceCardId', planet: 'nowhere', areaIndex: 9 } as const
    const cmd = purchaseWithPayment('Siege Mode', [{ key: unknown, value: 2 }])
    expect(buildCostOf(cmd, priced, undefined)).toEqual({ mineral: 1, gas: 1 }) // catalog fallback
    const ambiguous = purchaseWithPayment('Cloaking Field', [{ key: unknown, value: 2 }])
    expect(buildCostOf(ambiguous, priced, undefined)).toBeUndefined()
  })

  it('an empty offer carries no information and falls through', () => {
    // `[]` is equally "free" and "not filled in yet" (the manual composer starts every payment
    // empty), so it must never be read as a zero cost.
    expect(buildCostOf(purchaseWithPayment('Siege Mode', []), priced, undefined)).toEqual({ mineral: 1, gas: 1 })
    expect(buildCostOf(purchaseWithPayment('Cloaking Field', []), priced, undefined)).toBeUndefined()
  })

  it('a card-funded purchase does NOT read its cost off the offer', async () => {
    // `resolutionModelsFor`'s `techCost` deliberately omits `offeredPayment`: a card-funded offer
    // may already be one resource short, so reading a printed cost off it would understate the
    // price and make `discountPayment` subtract from something that was never full price.
    const { resolutionModelsFor, candidateResolutionsFor } = await import('./resolutionEditor.js')
    const withCard = new CatalogIndex({
      cards: [CLOAKING_FIELD_2G, CLOAKING_FIELD_1G, SIEGE_MODE],
      permanentResources: [{ type: 'MINERAL', capacity: 4 }, { type: 'GAS', capacity: 2 }],
      eventCards: [{ id: 22, printedName: 'Technological Advance', effects: [{ kind: 'GrantsTechnology', free: false }] }],
    } as unknown as CatalogJson)
    const candidate = {
      '@type': 'PlayEventCard', player: 'raynor', cards: [22],
      resolutions: [{ key: 22, value: { '@kind': 'PurchaseTechnologyChoice', techName: 'Cloaking Field', payment: workersOnly([{ key: gas, value: 1 }]), addOneToHand: false } }],
    }
    const cands = candidateResolutionsFor([candidate] as never, [22], 22)
    const model = resolutionModelsFor(22, withCard.eventCardDef(22), cands, { catalog: withCard, player: 'raynor' })[0]!
    if (model.kind !== 'purchaseTechnology') throw new Error('expected purchaseTechnology')
    const row = model.techs.items[0]!
    expect(row.cost).toBeUndefined()               // ambiguous name, no deck → no price claimed
    expect(row.payment).toEqual(workersOnly([{ key: gas, value: 1 }])) // …offer left exactly as given
  })
})

// ── refusing to guess ────────────────────────────────────────────────────────

describe('without a deck to ask, the console declines to invent a price', () => {
  it('an ambiguous name with no view yields NO cost rather than a wrong one', () => {
    // A false cost reads as fact and is what got the payment rejected. `tallyLine`/`costHintLine`
    // both omit the "(need N)" hint when the cost is undefined — that is the intended degradation.
    expect(buildCostOf(purchase('Cloaking Field'), catalog, undefined)).toBeUndefined()
  })

  it('an ambiguous name whose deck field is redacted away yields no cost either', () => {
    // Branches on the WIRE FIELD'S PRESENCE, never on viewer-vs-owner.
    expect(buildCostOf(purchase('Cloaking Field'), catalog, viewWithoutDeck())).toBeUndefined()
  })

  it('a deck that holds no copy of the name falls back to the catalog, and still refuses if ambiguous', () => {
    expect(buildCostOf(purchase('Cloaking Field'), catalog, viewWithDeck([SIEGE_MODE.id]))).toBeUndefined()
    expect(buildCostOf(purchase('Siege Mode'), catalog, viewWithDeck([CLOAKING_FIELD_1G.id]))).toEqual({
      mineral: 1,
      gas: 1,
    })
  })

  it('an unknown name is undefined, not a zero cost', () => {
    expect(buildCostOf(purchase('Nonexistent'), catalog, viewWithDeck([SIEGE_MODE.id]))).toBeUndefined()
  })
})

describe('the two lookups the resolver is built from', () => {
  it('technologyCostInDeck answers only from the deck', () => {
    expect(catalog.technologyCostInDeck('Cloaking Field', [CLOAKING_FIELD_1G.id])).toEqual({ mineral: 0, gas: 1 })
    expect(catalog.technologyCostInDeck('Cloaking Field', [])).toBeUndefined()
    expect(catalog.technologyCostInDeck('Cloaking Field', [SIEGE_MODE.id])).toBeUndefined()
  })

  it('technologyCostIfUnambiguous answers only when every copy agrees', () => {
    expect(catalog.technologyCostIfUnambiguous('Siege Mode')).toEqual({ mineral: 1, gas: 1 })
    expect(catalog.technologyCostIfUnambiguous('Cloaking Field')).toBeUndefined()
    expect(catalog.technologyCostIfUnambiguous('Nonexistent')).toBeUndefined()
  })

  it('technologyCostFor prefers the deck and falls back only when it cannot answer', () => {
    expect(technologyCostFor('Cloaking Field', catalog, { deck: [CLOAKING_FIELD_1G.id] })).toEqual({ mineral: 0, gas: 1 })
    expect(technologyCostFor('Cloaking Field', catalog, {})).toBeUndefined()
    expect(technologyCostFor('Siege Mode', catalog, {})).toEqual({ mineral: 1, gas: 1 })
  })

  it('playerTechnologyDeck reads the owner-only field, or undefined when absent', () => {
    expect(playerTechnologyDeck(viewWithDeck([1, 2]), 'raynor')).toEqual([1, 2])
    expect(playerTechnologyDeck(viewWithoutDeck(), 'raynor')).toBeUndefined()
    expect(playerTechnologyDeck(viewWithDeck([1]), 'someone-else')).toBeUndefined()
    expect(playerTechnologyDeck(undefined, 'raynor')).toBeUndefined()
  })
})

// ── the hazard this created for the discount fix ─────────────────────────────

describe('a wrong cost would have made the discount over-subtract', () => {
  it('the discount is computed against the deck price, not the catalog’s first row', async () => {
    const { discountPayment, paymentTotals } = await import('./paymentEditor.js')
    const gas = { '@kind': 'PermanentResourceId', owner: 'raynor', index: 1 } as const
    const perm = new CatalogIndex({
      cards: [CLOAKING_FIELD_2G, CLOAKING_FIELD_1G],
      permanentResources: [{ type: 'MINERAL', capacity: 4 }, { type: 'GAS', capacity: 2 }],
    } as unknown as CatalogJson)

    // The engine offers 1 gas because the player's own copy costs 1 gas (full price). Priced from
    // the deck, the discount takes that last gas off: 0 — accepted (`gasPaid == cost.gas - 1`).
    const deckPrice = technologyCostFor('Cloaking Field', perm, { deck: [CLOAKING_FIELD_1G.id] })
    const offered = workersOnly([{ key: gas, value: 1 }])
    expect(discountPayment(offered, deckPrice, 'oneResource', perm)).toEqual(NO_PAYMENT)

    // Had the console kept its first-row price of 2 gas, the SAME offer would look already-
    // discounted and be left alone — the discount silently lost. Pin both readings so the
    // difference stays visible.
    const firstRowPrice = { mineral: 0, gas: 2 }
    expect(discountPayment(offered, firstRowPrice, 'oneResource', perm)).toEqual(offered)
    expect(paymentTotals(offered, perm)).toEqual({ mineral: 0, gas: 1 })
  })
})

// ── drift alarm ──────────────────────────────────────────────────────────────

const GOLDEN_PATH = join(import.meta.dirname, '../../../..', 'rulesEngine/src/test/java/engine/catalog/catalog.golden.json')
const goldenAvailable = existsSync(GOLDEN_PATH)

type GoldenCard = { id: number; kind: string; techName?: string; cost?: { mineral: number; gas: number } }

describe.skipIf(!goldenAvailable)('the ambiguity this suite is about is real engine data', () => {
  it('the inlined Cloaking Field / Siege Mode rows match `catalog.golden.json` exactly', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { cards: GoldenCard[] }
    for (const ours of [CLOAKING_FIELD_2G, CLOAKING_FIELD_1G, SIEGE_MODE]) {
      const theirs = golden.cards.find((c) => c.id === ours.id)
      expect(theirs, `card #${ours.id} is gone from the engine catalog`).toBeDefined()
      expect({ techName: theirs!.techName, cost: theirs!.cost }).toEqual({ techName: ours.techName, cost: ours.cost })
    }
  })

  it('`Cloaking Field` really does ship at two different prices', () => {
    // If the engine ever de-duplicates this, THIS test fails rather than the suite quietly
    // becoming vacuous — the fixture would then be testing a situation that no longer exists.
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { cards: GoldenCard[] }
    const prices = new Set(
      golden.cards.filter((c) => c.techName === 'Cloaking Field').map((c) => JSON.stringify(c.cost)),
    )
    expect([...prices].sort()).toEqual(['{"mineral":0,"gas":1}', '{"mineral":0,"gas":2}'].map((s) => JSON.stringify(JSON.parse(s))).sort())
  })

  it('EVERY technology name the engine ships is priced correctly from a deck holding any one copy', () => {
    // The real assertion: for every (name, copy) pair in the shipped catalog, asking the resolver
    // with a deck holding exactly that copy must return that copy's own printed cost. This is the
    // engine's rule restated over the whole catalog, so a new ambiguous name cannot slip in.
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { cards: GoldenCard[] }
    const index = new CatalogIndex({ cards: golden.cards } as unknown as CatalogJson)
    const mismatches: string[] = []
    for (const c of golden.cards) {
      if (c.kind !== 'TechnologyCard' || !c.techName) continue
      const got = technologyCostFor(c.techName, index, { deck: [c.id] })
      if (got?.mineral !== c.cost!.mineral || got?.gas !== c.cost!.gas) {
        mismatches.push(`#${c.id} ${c.techName}: got ${JSON.stringify(got)}, printed ${JSON.stringify(c.cost)}`)
      }
    }
    expect(mismatches).toEqual([])
  })

  it('names the engine prices two ways are exactly the ones the catalog fallback refuses', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { cards: GoldenCard[] }
    const index = new CatalogIndex({ cards: golden.cards } as unknown as CatalogJson)
    const byName = new Map<string, Set<string>>()
    for (const c of golden.cards) {
      if (c.kind !== 'TechnologyCard' || !c.techName) continue
      const set = byName.get(c.techName) ?? new Set<string>()
      set.add(JSON.stringify(c.cost))
      byName.set(c.techName, set)
    }
    const ambiguous = [...byName].filter(([, s]) => s.size > 1).map(([n]) => n).sort()
    const refused = [...byName.keys()].filter((n) => index.technologyCostIfUnambiguous(n) === undefined).sort()
    expect(refused).toEqual(ambiguous)
    expect(ambiguous).toEqual(['Cloaking Field'])
  })
})
