import { describe, expect, it } from 'vitest'
import type {
  ChooseSpecialResearchCapability,
  DrawResearchCombatCards,
  PassResearchStep,
  PlaceOrder,
  PurchaseTechnology,
  Retreat,
  RevealOrder,
} from '../model/commands.js'
import type { NavigationRoute } from '../model/view.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelCommand, labelFieldValue } from './labels.js'
import type { LabelCtx } from './labels.js'

// Minimal fake CatalogIndex: nothing on it is touched by labelCommand's RevealOrder case anymore
// (the label no longer names a planet — see below), but a realistic ctx still carries one.
function fakeCatalog(): CatalogIndex {
  const names: Record<string, string> = { char: 'Char', tarsonis: 'Tarsonis', aiur: 'Aiur' }
  return {
    planetName: (id: string) => names[id] ?? id,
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

// B3 (07-live-defects.md §B3) — Retreat must name the destination PLANET, not a bare area index.
describe('labelCommand / labelFieldValue — Retreat destination planet (B3)', () => {
  const routes: NavigationRoute[] = [
    { '@kind': 'NormalRoute', id: 4, a: { planet: 'char', side: 'EAST' }, b: { planet: 'tarsonis', side: 'WEST' } },
    { '@kind': 'ZAxisRoute', id: 9, majorEnd: { planet: 'char', side: 'NORTH' }, minorEnd: { planet: 'aiur', side: 'SOUTH' } },
  ]

  function retreatCmd(route: number | null, destAreaIndex: number): Retreat {
    return {
      '@type': 'Retreat',
      player: 'raynor',
      order: { owner: 'raynor', type: 'MOBILIZE', special: false, index: 0 },
      units: [{ type: 'terran_marine', index: 0 }, { type: 'terran_marine', index: 1 }, { type: 'terran_marine', index: 2 }],
      route,
      destAreaIndex,
    }
  }

  it('labelCommand names the destination planet for a same-planet retreat (route null)', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes, battlePlanet: 'char' }
    expect(labelCommand(retreatCmd(null, 1), ctx)).toBe('retreat 3 unit(s) to Char area 1')
  })

  it('labelCommand names the destination planet for a cross-route retreat', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes, battlePlanet: 'char' }
    expect(labelCommand(retreatCmd(4, 0), ctx)).toBe('retreat 3 unit(s) to Tarsonis area 0')
  })

  it('labelCommand falls back to labelRoute when the battle planet is unavailable', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes }
    // No battlePlanet in ctx → destination can't be resolved from the route endpoints.
    expect(labelCommand(retreatCmd(4, 0), ctx)).toBe('retreat 3 unit(s) to r4 (Char ↔ Tarsonis) area 0')
  })

  it('labelFieldValue: route null renders "stay on <battle planet>"', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes, battlePlanet: 'char' }
    expect(labelFieldValue('routeId', null, ctx, { type: 'Retreat', fieldName: 'route' })).toBe('stay on Char')
  })

  it('labelFieldValue: a present route renders the DESTINATION planet, not the route id', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes, battlePlanet: 'char' }
    expect(labelFieldValue('routeId', 4, ctx, { type: 'Retreat', fieldName: 'route' })).toBe('Tarsonis')
    expect(labelFieldValue('routeId', 9, ctx, { type: 'Retreat', fieldName: 'route' })).toBe('Aiur')
  })

  it('labelFieldValue falls back to labelRoute when the route id is unknown', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes, battlePlanet: 'char' }
    expect(labelFieldValue('routeId', 99, ctx, { type: 'Retreat', fieldName: 'route' })).toBe('r99')
  })

  it('a non-Retreat routeId field is unaffected by the meta parameter', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog(), routes, battlePlanet: 'char' }
    // BuildTransport.route is an ordinary routeId groupBy level — plain labelRoute, no B3 logic.
    expect(labelFieldValue('routeId', 4, ctx, { type: 'BuildTransport', fieldName: 'route' })).toBe(
      'r4 (Char ↔ Tarsonis)',
    )
  })
})
