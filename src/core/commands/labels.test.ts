import { describe, expect, it } from 'vitest'
import type {
  ChooseSpecialResearchCapability,
  DrawResearchCombatCards,
  PassResearchStep,
  PlaceOrder,
  PurchaseTechnology,
  RevealOrder,
} from '../model/commands.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelCommand } from './labels.js'
import type { LabelCtx } from './labels.js'

// Minimal fake CatalogIndex: nothing on it is touched by labelCommand's RevealOrder case anymore
// (the label no longer names a planet — see below), but a realistic ctx still carries one.
function fakeCatalog(): CatalogIndex {
  return {
    planetName: (id: string) => (id === 'char' ? 'Char' : id === 'tarsonis' ? 'Tarsonis' : id),
  } as unknown as CatalogIndex
}

function revealOrder(order: RevealOrder['order']): RevealOrder {
  return { '@type': 'RevealOrder', player: order.owner, order }
}

describe('labelCommand RevealOrder', () => {
  // A face-down order's type↔planet binding is the memory element the engine withholds from every
  // viewer, including the order's own owner (PLAN-BG-060, docs/architecture.md §6). The redacted
  // view exposes only owner + stack position, never which OrderId sits where — so the label CANNOT
  // (and must not) name the planet. The bare index is the only non-leaking part it can show.
  it('shows only the bare (#N) form — never the planet, type, or special flag', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog() }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: false, index: 0 })
    expect(labelCommand(cmd, ctx)).toBe('reveal your face-down order (#0)')

    const cmd2 = revealOrder({ owner: 'raynor', type: 'MOBILIZE', special: false, index: 1 })
    expect(labelCommand(cmd2, ctx)).toBe('reveal your face-down order (#1)')
  })

  it('never leaks the face-down type/special, even though the wire OrderId carries them', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog() }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: true, index: 0 })
    const label = labelCommand(cmd, ctx)
    expect(label).toBe('reveal your face-down order (#0)')
    expect(label).not.toContain('BUILD')
    expect(label).not.toContain('special')
  })

  it('is identical with no catalog present (planet name is never consulted)', () => {
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: false, index: 0 })
    expect(labelCommand(cmd, {})).toBe('reveal your face-down order (#0)')
  })
})

// M10 Research order sub-steps + M10.4 special-order labels (doc 02 §2).
describe('labelCommand — Research order sub-steps and special orders', () => {
  it('PlaceOrder names the special flag when true, leaves it silent when false', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog() }
    const special: PlaceOrder = { '@type': 'PlaceOrder', player: 'raynor', type: 'RESEARCH', planet: 'char', special: true }
    expect(labelCommand(special, ctx)).toBe('place a special RESEARCH order on Char')
    const ordinary: PlaceOrder = { ...special, special: false }
    expect(labelCommand(ordinary, ctx)).toBe('place a RESEARCH order on Char')
  })

  it('DrawResearchCombatCards / PassResearchStep are fixed short phrases', () => {
    const ctx: LabelCtx = {}
    const order = { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 } as const
    const draw: DrawResearchCombatCards = { '@type': 'DrawResearchCombatCards', player: 'raynor', order }
    const pass: PassResearchStep = { '@type': 'PassResearchStep', player: 'raynor', order }
    expect(labelCommand(draw, ctx)).toBe('draw 3 combat cards')
    expect(labelCommand(pass, ctx)).toBe('pass (research step)')
  })

  it('ChooseSpecialResearchCapability spells both enum values out as phrases', () => {
    const ctx: LabelCtx = {}
    const order = { owner: 'raynor', type: 'RESEARCH', special: true, index: 0 } as const
    const drawCard: ChooseSpecialResearchCapability = {
      '@type': 'ChooseSpecialResearchCapability',
      player: 'raynor',
      order,
      choice: 'DRAW_EVENT_CARD',
    }
    const techToHand: ChooseSpecialResearchCapability = { ...drawCard, choice: 'TECH_CARD_TO_HAND' }
    expect(labelCommand(drawCard, ctx)).toBe('draw an event card')
    expect(labelCommand(techToHand, ctx)).toBe('take a purchased tech card to hand')
  })

  function techCatalog(): CatalogIndex {
    return {
      raw: {
        cards: [{ kind: 'TechnologyCard', id: 1, printedName: 'Siege Tech', techName: 'Siege Tech', cost: { mineral: 2, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' }],
      },
    } as unknown as CatalogIndex
  }

  it('PurchaseTechnology resolves cost from the catalog by tech name', () => {
    const order = { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 } as const
    const cmd: PurchaseTechnology = { '@type': 'PurchaseTechnology', player: 'raynor', order, techName: 'Siege Tech', payment: [] }
    expect(labelCommand(cmd, { catalog: techCatalog() })).toBe('purchase technology "Siege Tech" (paying 2 mineral 1 gas)')
  })

  it('PurchaseTechnology falls back to the bare name on a catalog miss', () => {
    const order = { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 } as const
    const cmd: PurchaseTechnology = { '@type': 'PurchaseTechnology', player: 'raynor', order, techName: 'Unknown Tech', payment: [] }
    expect(labelCommand(cmd, { catalog: techCatalog() })).toBe('purchase technology "Unknown Tech"')
    expect(labelCommand(cmd, {})).toBe('purchase technology "Unknown Tech"')
  })

  it('useSpecialDiscount appends the discount note to a build label', () => {
    const ctx: LabelCtx = {}
    const order = { owner: 'raynor', type: 'BUILD', special: true, index: 0 } as const
    const cmd = { '@type': 'BuildBase' as const, player: 'raynor', order, areaIndex: 1, payment: [], useSpecialDiscount: true }
    expect(labelCommand(cmd, ctx)).toBe('build a base in area 1 (−1 resource, special order discount)')
    const noDiscount = { ...cmd, useSpecialDiscount: false }
    expect(labelCommand(noDiscount, ctx)).toBe('build a base in area 1')
  })
})
