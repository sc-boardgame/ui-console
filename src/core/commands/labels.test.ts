import { NO_PAYMENT } from '../model/commands.js'
import { describe, expect, it } from 'vitest'
import type {
  ChooseSpecialResearchCapability,
  DrawResearchCombatCards,
  PassResearchStep,
  PlaceOrder,
  PlayEventCard,
  ResolveDrawnEventCard,
  PurchaseTechnology,
  Retreat,
  RevealOrder,
} from '../model/commands.js'
import type { NavigationRoute, PlayerView } from '../model/view.js'
import type { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson } from '../model/catalog.js'
import { CatalogIndex as RealCatalogIndex } from '../catalogIndex.js'
import { COMMAND_SPECS } from './catalogOfCommands.js'
import type { FieldSpec } from './catalogOfCommands.js'
import { describeResolution, labelCommand, labelEventCardForViewer, labelFieldValue } from './labels.js'
import type { LabelCtx } from './labels.js'

// Minimal fake CatalogIndex: labelCommand's RevealOrder case reads planetName from it.
function fakeCatalog(): CatalogIndex {
  const names: Record<string, string> = { char: 'Char', tarsonis: 'Tarsonis', aiur: 'Aiur', vyctor: 'Vyctor V' }
  return {
    planetName: (id: string) => names[id] ?? id,
  } as unknown as CatalogIndex
}

function revealOrder(planet: RevealOrder['planet'], player = 'raynor'): RevealOrder {
  return { '@type': 'RevealOrder', player, planet }
}

// Engine commit bf6039b (07-live-defects.md §B2): `RevealOrder` now names the (public) planet
// directly, restoring the affordance the old `OrderId`-based shape made impossible — the console
// can finally say WHICH planet's order is being revealed. This replaces the old vague
// `reveal your face-down order (#N)` phrasing walked back in commit b623d11; the coverage that
// phrasing pinned is kept here, updated to the new intent, not deleted.
describe('labelCommand RevealOrder', () => {
  it('names the planet', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog() }
    expect(labelCommand(revealOrder('vyctor'), ctx)).toBe('reveal your face-down order on Vyctor V')
    expect(labelCommand(revealOrder('char'), ctx)).toBe('reveal your face-down order on Char')
  })

  it('falls back to the bare planet id with no catalog present', () => {
    expect(labelCommand(revealOrder('vyctor'), {})).toBe('reveal your face-down order on vyctor')
  })

  // The order's TYPE/special stays hidden until it flips (PLAN-BG-060, untouched by this change)
  // — naming the planet is public information (OrderPlaced already announces it), but the label
  // must never claim or guess at what kind of order is about to be revealed.
  it('never names a type or special flag — the command carries none, and the label invents none', () => {
    const label = labelCommand(revealOrder('char'), { catalog: fakeCatalog() })
    expect(label).not.toContain('BUILD')
    expect(label).not.toContain('MOBILIZE')
    expect(label).not.toContain('RESEARCH')
    expect(label).not.toContain('special')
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
      card: null,
    }
    const techToHand: ChooseSpecialResearchCapability = { ...drawCard, choice: 'TECH_CARD_TO_HAND', card: 7 }
    expect(labelCommand(drawCard, ctx)).toBe('draw an event card')
    expect(labelCommand(techToHand, ctx)).toBe('take #7 to hand')
  })

  // rulesEngine 1b171ae (closes rulesEngine issue #16): a purchased design's physical copies
  // aren't fungible (Yamato Gun's two copies carry different attack values), so TECH_CARD_TO_HAND
  // candidates for two different copies must render as two DIFFERENT menu leaves — not identical
  // "take a purchased tech card to hand" text a player can't tell apart.
  it('ChooseSpecialResearchCapability TECH_CARD_TO_HAND names the specific card, distinguishing copies', () => {
    const catalog = new RealCatalogIndex({
      cards: [
        { kind: 'TechnologyCard', id: 10, printedName: 'Yamato Gun', techName: 'Yamato Gun', cost: { mineral: 3, gas: 2 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' },
        { kind: 'TechnologyCard', id: 11, printedName: 'Yamato Gun', techName: 'Yamato Gun', cost: { mineral: 3, gas: 2 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' },
      ],
    } as unknown as CatalogJson)
    const order = { owner: 'raynor', type: 'RESEARCH', special: true, index: 0 } as const
    const copyA: ChooseSpecialResearchCapability = {
      '@type': 'ChooseSpecialResearchCapability',
      player: 'raynor',
      order,
      choice: 'TECH_CARD_TO_HAND',
      card: 10,
    }
    const copyB: ChooseSpecialResearchCapability = { ...copyA, card: 11 }
    const labelA = labelCommand(copyA, { catalog })
    const labelB = labelCommand(copyB, { catalog })
    expect(labelA).not.toBe(labelB)
    expect(labelA).toBe('take #10 Yamato Gun to hand')
    expect(labelB).toBe('take #11 Yamato Gun to hand')
  })

  // A real `CatalogIndex`, not a duck-typed stub: pricing a technology is a real lookup now
  // (`technologyCostFor`), because a tech NAME does not determine a cost — see paymentEditor.ts.
  function techCatalog(): CatalogIndex {
    return new RealCatalogIndex({
      cards: [{ kind: 'TechnologyCard', id: 1, printedName: 'Siege Tech', techName: 'Siege Tech', cost: { mineral: 2, gas: 1 }, outcome: { kind: 'PermanentPlayAreaEffect' }, cardText: '' }],
    } as unknown as CatalogJson)
  }

  it('PurchaseTechnology resolves cost from the catalog by tech name', () => {
    const order = { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 } as const
    const cmd: PurchaseTechnology = { '@type': 'PurchaseTechnology', player: 'raynor', order, techName: 'Siege Tech', payment: NO_PAYMENT }
    expect(labelCommand(cmd, { catalog: techCatalog() })).toBe('purchase technology "Siege Tech" (paying 2 mineral 1 gas)')
  })

  it('PurchaseTechnology falls back to the bare name on a catalog miss', () => {
    const order = { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 } as const
    const cmd: PurchaseTechnology = { '@type': 'PurchaseTechnology', player: 'raynor', order, techName: 'Unknown Tech', payment: NO_PAYMENT }
    expect(labelCommand(cmd, { catalog: techCatalog() })).toBe('purchase technology "Unknown Tech"')
    expect(labelCommand(cmd, {})).toBe('purchase technology "Unknown Tech"')
  })

  it('useSpecialDiscount appends the discount note to a build label', () => {
    const ctx: LabelCtx = {}
    const order = { owner: 'raynor', type: 'BUILD', special: true, index: 0 } as const
    const cmd = { '@type': 'BuildBase' as const, player: 'raynor', order, areaIndex: 1, payment: NO_PAYMENT, useSpecialDiscount: true }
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
      units: [
        { owner: 'raynor', type: 'terran_marine', index: 0 },
        { owner: 'raynor', type: 'terran_marine', index: 1 },
        { owner: 'raynor', type: 'terran_marine', index: 2 },
      ],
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

// ── Iteration 5 Stream 3 (doc 03 §2.3, §8) — Event-card labels and redaction ──

function eventCatalog(): CatalogIndex {
  const names: Record<number, string> = { 12: 'Stalling Tactic', 15: 'Preemptive Action', 21: 'Reinforcements', 37: 'Rich Vein' }
  const planets: Record<string, string> = { char: 'Char' }
  return {
    planetName: (id: string) => planets[id] ?? id,
    eventCardName: (id: number) => (names[id] ? `#${id} ${names[id]}` : `event card #${id}`),
    unitName: (id: string) => id,
  } as unknown as CatalogIndex
}

function viewWithCards(cards: { id: number; kind: 'DrawnUnread' | 'Revealed' | 'InPlayArea'; player: string }[]): PlayerView {
  return {
    player: 'player1',
    state: { eventCards: cards.map((c) => ({ key: c.id, value: { id: c.id, location: { '@kind': c.kind, player: c.player } } })) },
  } as unknown as PlayerView
}

describe('labelEventCardForViewer — redaction (doc 03 §8)', () => {
  const catalog = eventCatalog()

  // The load-bearing one: a DrawnUnread card is hidden from EVERYONE, including its owner,
  // until Regrouping Step 8. Never named.
  it("never names a DrawnUnread card, not even the viewer's own", () => {
    const view = viewWithCards([{ id: 12, kind: 'DrawnUnread', player: 'player1' }])
    const label = labelEventCardForViewer(12, view, catalog)
    expect(label).toBe('an unread event card (#12)')
    expect(label).not.toContain('Stalling Tactic')
  })

  it('names a card the viewer holds Revealed', () => {
    const view = viewWithCards([{ id: 12, kind: 'Revealed', player: 'player1' }])
    expect(labelEventCardForViewer(12, view, catalog)).toBe('#12 Stalling Tactic')
  })

  // InPlayArea is PUBLIC across players — that is exactly what lets Saboteur/Informant name an
  // opponent's card. Correct and intended; do not "fix" it.
  it("names another player's InPlayArea card — public by design", () => {
    const view = viewWithCards([{ id: 12, kind: 'InPlayArea', player: 'player2' }])
    expect(labelEventCardForViewer(12, view, catalog)).toBe('#12 Stalling Tactic')
  })

  // Another player's Revealed cards are stripped from the view entirely (only
  // drawnEventCardCounts survives) — an id we cannot find is an id we must not name. Branching
  // on presence of the wire field, never on comparing viewer to owner.
  it('does not name an id the view does not carry at all', () => {
    const view = viewWithCards([])
    expect(labelEventCardForViewer(12, view, catalog)).toBe('event card #12')
  })

  it('does not name anything without a view to classify against', () => {
    expect(labelEventCardForViewer(12, undefined, catalog)).toBe('event card #12')
  })
})

describe('describeResolution', () => {
  const ctx: LabelCtx = { catalog: eventCatalog() }

  it('names the where/which/how-many half of each resolution', () => {
    expect(describeResolution({ '@kind': 'GainUnitsChoice', optionIndex: 1, planet: 'char', areaIndex: 2 }, ctx)).toBe(
      'gain option 2 in Char area 2',
    )
    expect(
      describeResolution(
        {
          '@kind': 'GainUnitsChoice',
          optionIndex: 1,
          planet: 'char',
          areaIndex: 2,
          destroyed: [{ owner: 'player1', type: 'terran_marine', index: 3 }],
        },
        ctx,
      ),
    ).toMatch(/^gain option 2 in Char area 2, destroying .*#3$/)
    expect(describeResolution({ '@kind': 'UndepleteAreaChoice', area: null }, ctx)).toBe('undeplete nothing')
    expect(
      describeResolution(
        { '@kind': 'UndepleteAreaChoice', area: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 1 } },
        ctx,
      ),
    ).toBe('undeplete Char area 1')
    expect(describeResolution({ '@kind': 'GainConquestPointChoice' }, ctx)).toBe('take the conquest point')
    expect(describeResolution({ '@kind': 'DepleteAreasChoice', areas: [] }, ctx)).toBe('deplete nothing')
    expect(describeResolution({ '@kind': 'RelocateTransportsChoice', moves: [] }, ctx)).toBe('move no transports')
  })

  it('routes an event-card id in a resolution through the redaction-safe labeler', () => {
    const view = viewWithCards([{ id: 12, kind: 'DrawnUnread', player: 'player1' }])
    const label = describeResolution({ '@kind': 'ExecuteAnotherEventCardChoice', card: 12 }, { catalog: eventCatalog(), view })
    expect(label).not.toContain('Stalling Tactic')
    expect(label).toBe('execute an unread event card (#12) instead')
  })
})

describe('labelCommand — PlayEventCard and the 13 Event-card commands (doc 03 §2.3)', () => {
  const ctx: LabelCtx = { catalog: eventCatalog() }

  it('leads with the printed card name(s) and appends the resolution', () => {
    const cmd: PlayEventCard = {
      '@type': 'PlayEventCard',
      player: 'player1',
      cards: [21],
      resolutions: [{ key: 21, value: { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: 3 } }],
    }
    expect(labelCommand(cmd, ctx)).toBe('execute #21 Reinforcements — gain option 1 in Char area 3')
  })

  it('joins a two-card Versatile Strategy play with " + "', () => {
    const cmd: PlayEventCard = { '@type': 'PlayEventCard', player: 'player1', cards: [12, 37], resolutions: [] }
    expect(labelCommand(cmd, ctx)).toBe('execute #12 Stalling Tactic + #37 Rich Vein')
  })

  // rulesEngine cf028d6 split Accelerated Progress into draw-then-resolve. The verb differs from
  // `PlayEventCard`'s: the card is already half-executed, this only finishes it.
  it('ResolveDrawnEventCard names the drawn card and says it is finishing, not starting', () => {
    const cmd: ResolveDrawnEventCard = { '@type': 'ResolveDrawnEventCard', player: 'player1', card: 21, resolutions: [] }
    expect(labelCommand(cmd, ctx)).toBe('finish executing #21 Reinforcements (drawn)')
  })

  it('ResolveDrawnEventCard appends its resolution the same way PlayEventCard does', () => {
    const cmd: ResolveDrawnEventCard = {
      '@type': 'ResolveDrawnEventCard',
      player: 'player1',
      card: 21,
      resolutions: [{ key: 21, value: { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: 3 } }],
    }
    expect(labelCommand(cmd, ctx)).toBe('finish executing #21 Reinforcements (drawn) — gain option 1 in Char area 3')
  })

  it('the printed name leads every one of the 13 Event-card commands', () => {
    const commands = [
      { '@type': 'UsePreemptiveAction', player: 'p', card: 15, type: 'BUILD', special: false, planet: 'char' },
      { '@type': 'UseUnexpectedAction', player: 'p', card: 15, type: 'BUILD', special: true, planet: 'char' },
      { '@type': 'UseProgressiveStrategy', player: 'p', card: 12 },
      { '@type': 'DeclineStrategyChoice', player: 'p', card: 12 },
      { '@type': 'UseSpecializedStrategy', player: 'p', card: 12, cards: [1, 2] },
      { '@type': 'UseEventCardStartOfBattleAbility', player: 'p', order: { owner: 'p', type: 'MOBILIZE', special: false, index: 0 }, card: 12 },
    ] as const
    for (const cmd of commands) {
      const label = labelCommand(cmd as never, ctx)
      expect(label, cmd['@type']).toMatch(/#\d+ [A-Z]/)
    }
    expect(
      labelCommand(
        { '@type': 'UsePreemptiveAction', player: 'p', card: 15, type: 'BUILD', special: false, planet: 'char' } as never,
        ctx,
      ),
    ).toBe('use #15 Preemptive Action: place a BUILD order on Char')
  })
})

describe('labelFieldValue — the list-valued cards key (doc 03 §5.2)', () => {
  const ctx: LabelCtx = { catalog: eventCatalog() }

  it('renders a cards list as sorted, " + "-joined printed names', () => {
    expect(labelFieldValue('eventCardIdList', [37, 12], ctx)).toBe('#12 Stalling Tactic + #37 Rich Vein')
    expect(labelFieldValue('eventCardIdList', [12], ctx)).toBe('#12 Stalling Tactic')
  })

  it('is order-insensitive, matching grouping.ts\'s own key', () => {
    expect(labelFieldValue('eventCardIdList', [12, 37], ctx)).toBe(labelFieldValue('eventCardIdList', [37, 12], ctx))
  })

  it('degrades to a phrase rather than "undefined" for an empty list', () => {
    expect(labelFieldValue('eventCardIdList', [], ctx)).toBe('no event card')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Live defect 1a — `place planet Abaddon, attached to Vyctor V/undefined (via its EAST side)`
//
// Root cause: engine commit `b7d2bc8` renamed the nested `Command.PlacePlanet.Attachment`
// component `existingSide` → `existingPlanetPrintedSide`, and this module kept reading the old
// name. The wire-manifest drift alarm could not see it — the engine's manifest records only each
// command's TOP-LEVEL component names, so nested-record renames pass through it silently.
//
// The specific fix is one label. The test that would have CAUGHT it — and that catches the next
// one — is the sweep below: no user-visible label may ever contain the text `undefined`, driven
// over a synthetic-but-realistic instance of every command spec.
// ─────────────────────────────────────────────────────────────────────────────

describe('PlacePlanet — the attachment side, under either engine spelling', () => {
  const ctx: LabelCtx = { catalog: fakeCatalog() }
  const place = (attachment: unknown) =>
    labelCommand({ '@type': 'PlacePlanet', player: 'raynor', planet: 'char', attachment } as never, ctx)

  it("reads the engine's current component name (`existingPlanetPrintedSide`)", () => {
    expect(place({ existingPlanet: 'vyctor', existingPlanetPrintedSide: 'NORTH', newPlanetPrintedSide: 'EAST' })).toBe(
      'place planet Char, attached to Vyctor V/NORTH (via its EAST side)',
    )
  })

  it('still reads the pre-rename `existingSide` — servers pinned to an older engine send it', () => {
    expect(place({ existingPlanet: 'vyctor', existingSide: 'NORTH', newPlanetPrintedSide: 'EAST' })).toBe(
      'place planet Char, attached to Vyctor V/NORTH (via its EAST side)',
    )
  })

  it('omits the component cleanly when the wire carries NEITHER name — never `Vyctor V/undefined`', () => {
    const label = place({ existingPlanet: 'vyctor', newPlanetPrintedSide: 'EAST' })
    expect(label).not.toContain('undefined')
    expect(label).toBe('place planet Char, attached to Vyctor V (via its EAST side)')
  })

  it('the center placement is unaffected', () => {
    expect(place(null)).toBe('place planet Char (center)')
  })
})

describe('no user-visible label ever contains the text `undefined`', () => {
  /** A REAL `CatalogIndex` (not a stub) so every catalog-backed branch of the labels runs. */
  function sweepCatalog(): CatalogIndex {
    return new RealCatalogIndex({
      units: [{ id: 'terran_marine', printedName: 'Marine' }],
      cards: [{ id: 47, printedName: 'Assault' }, { kind: 'TechnologyCard', id: 90, printedName: 'Tech', techName: 'some_tech', cost: { mineral: 1, gas: 0 } }],
      planets: [{ id: 'char', printedName: 'Char' }, { id: 'tarsonis', printedName: 'Tarsonis' }, { id: 'vyctor', printedName: 'Vyctor V' }],
      buildings: [{ id: 'terran_barracks', printedName: 'Barracks', cost: { mineral: 1, gas: 0 } }],
      eventCards: [{ id: 5, printedName: 'Preemptive Action', effects: [] }],
      modules: [{ id: { race: 'TERRAN', type: 'SUPPLY' }, cost: { mineral: 1, gas: 0 } }],
      resourceCards: [{ id: { planet: 'char', areaIndex: 0 }, type: 'MINERAL' }],
    } as never)
  }

  const ctx: LabelCtx = {
    catalog: sweepCatalog(),
    routes: [{ '@kind': 'NormalRoute', id: 4, a: { planet: 'char', side: 'EAST' }, b: { planet: 'tarsonis', side: 'WEST' } } as never],
    battlePlanet: 'char',
  }

  /**
   * One realistic value per field kind — the same driver `serialize.test.ts` uses for its exact-
   * key-set property, so the two stay in step. `attachment` is deliberately produced in BOTH wire
   * spellings, because that difference is exactly what the live defect was.
   */
  function syntheticValue(kind: FieldSpec['kind'], attachmentSpelling: 'new' | 'legacy'): unknown {
    switch (kind) {
      case 'playerId':
        return 'kerrigan'
      case 'planetId':
        return 'char'
      case 'unitId':
        return { type: 'terran_marine', index: 3 }
      case 'orderId':
        return { owner: 'raynor', type: 'BUILD', special: false, index: 0 }
      case 'baseId':
        return { owner: 'raynor', index: 0 }
      case 'transportId':
        return { owner: 'raynor', index: 0 }
      case 'routeId':
        return 4
      case 'cardId':
        return 47
      case 'eventCardId':
        return 5
      case 'eventCardIdList':
        return [5]
      case 'eventCardResolutionMap':
        return [{ key: 5, value: { '@kind': 'GainConquestPointChoice' } }]
      case 'resourceCardId':
        return { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }
      case 'routeEndpoint':
        return { planet: 'char', side: 'EAST' }
      case 'attachment':
        return attachmentSpelling === 'new'
          ? { existingPlanet: 'vyctor', existingPlanetPrintedSide: 'NORTH', newPlanetPrintedSide: 'WEST' }
          : { existingPlanet: 'vyctor', existingSide: 'NORTH', newPlanetPrintedSide: 'WEST' }
      case 'upgrade':
        return { '@kind': 'Building', id: 'terran_barracks' }
      case 'payment':
        return {
          workers: [{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }],
          tokens: [],
        }
      case 'enum':
        return 'BUILD'
      case 'string':
        return 'some_tech'
      case 'int':
        return 1
      case 'intList':
        return [0, 1, 2]
      case 'unitIdList':
        return [{ type: 'terran_marine', index: 3 }]
      case 'cardIdSet':
        return [47]
      case 'bool':
        return true
      // ── Brood War field kinds ──────────────────────────────────────────────
      case 'leadershipCardId':
        return { faction: 'MENGSK', stage: 'I', index: 0 }
      case 'guardTokenId':
        return { owner: 'raynor', index: 0 }
      case 'areaResourceCardIdSet':
        return [{ '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }]
      case 'resourceTokenMap':
        return [{ key: 'MINERAL', value: 2 }]
      case 'leadershipCardResolution':
        return { '@kind': 'GrantsResourceTokensChoice', tokens: [{ key: 'GAS', value: 1 }] }
      case 'heroRetaliationTarget':
        return { '@kind': 'DestroyUnit', unit: { type: 'terran_marine', index: 3 } }
      case 'collateralDamageChoice':
        return { '@kind': 'DestroyBase' }
      case 'transportIdSet':
        return [{ owner: 'raynor', index: 0 }]
      case 'routeIdSet':
        return [4, 5]
    }
  }

  for (const spelling of ['new', 'legacy'] as const) {
    for (const [type, spec] of Object.entries(COMMAND_SPECS)) {
      it(`${type} (${spelling} attachment spelling) labels cleanly`, () => {
        const record: Record<string, unknown> = { '@type': type, player: 'raynor' }
        for (const f of spec.fields) record[f.name] = syntheticValue(f.kind, spelling)
        const label = labelCommand(record as never, ctx)
        expect(label, `${type} label: ${label}`).not.toContain('undefined')
        expect(label, `${type} label: ${label}`).not.toContain('NaN')
        // `[object Object]` is what a MISSING case in a `switch (kind)` produces for a composite
        // id or a nested union — the default arm's `String(value)`. It is not `undefined`, so the
        // two assertions above sailed past it, and five Brood War menus shipped reading
        // `[object Object]` at every level. Assert it by name.
        expect(label, `${type} label: ${label}`).not.toContain('[object Object]')
        expect(label.length).toBeGreaterThan(0)
      })
    }
  }

  it('every optional field, absent, still labels cleanly', () => {
    // The shape the defect actually had: the field the label wanted simply was not on the wire.
    for (const [type, spec] of Object.entries(COMMAND_SPECS)) {
      const record: Record<string, unknown> = { '@type': type, player: 'raynor' }
      for (const f of spec.fields) {
        if (f.optional) continue
        record[f.name] = syntheticValue(f.kind, 'new')
      }
      for (const f of spec.fields) if (f.optional) record[f.name] = null
      const label = labelCommand(record as never, ctx)
      expect(label, `${type} label: ${label}`).not.toContain('undefined')
    }
  })

  it('every groupBy drill level labels cleanly, present or absent', () => {
    for (const [type, spec] of Object.entries(COMMAND_SPECS)) {
      for (const fieldName of spec.groupBy) {
        const field = spec.fields.find((f) => f.name === fieldName)
        if (!field) continue
        const present = labelFieldValue(field.kind, syntheticValue(field.kind, 'new'), ctx, { type: type as never, fieldName })
        expect(present, `${type}.${fieldName}`).not.toContain('undefined')
        // See the sweep above: a `kind` with no case in `labelFieldValue`'s switch renders every
        // drill level of that menu as `[object Object]`, and the `undefined` check does not see it.
        expect(present, `${type}.${fieldName}`).not.toContain('[object Object]')
        // A drill level whose field the wire did not carry must name the gap, not render it.
        const absent = labelFieldValue(field.kind, undefined, ctx, { type: type as never, fieldName })
        expect(absent, `${type}.${fieldName} (absent)`).not.toContain('undefined')
        expect(absent, `${type}.${fieldName} (absent)`).not.toContain('[object Object]')
      }
    }
  })

  it('every EventCardResolution variant describes cleanly', () => {
    const resolutions = [
      { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: 1 },
      { '@kind': 'GainTransportsChoice', routes: [4] },
      { '@kind': 'DepleteAreasChoice', areas: [] },
      { '@kind': 'DepleteAreasChoice', areas: [{ '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }] },
      { '@kind': 'UndepleteAreaChoice', area: null },
      { '@kind': 'UndepleteAreaChoice', area: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 } },
      { '@kind': 'RelocateTransportsChoice', moves: [] },
      { '@kind': 'RelocateTransportsChoice', moves: [{ key: { owner: 'raynor', index: 0 }, value: 4 }] },
      { '@kind': 'ChooseRouteChoice', route: 4 },
      { '@kind': 'SwapZAxisRouteEndpointsChoice', routeA: 4, routeAMajorEnd: true, routeB: 5, routeBMajorEnd: false },
      { '@kind': 'RelocateUnitsChoice', units: [], planet: 'char', areaIndex: 0 },
      { '@kind': 'RelocateUnitsChoice', units: [{ type: 'terran_marine', index: 3 }], planet: 'char', areaIndex: 0 },
      { '@kind': 'PurchaseBuildingOrModuleChoice', upgrade: { '@kind': 'Building', id: 'terran_barracks' }, payment: NO_PAYMENT },
      { '@kind': 'PurchaseBuildingOrModuleChoice', upgrade: { '@kind': 'Module', id: { race: 'TERRAN', type: 'SUPPLY' } }, payment: NO_PAYMENT },
      { '@kind': 'PurchaseTechnologyChoice', techName: 'some_tech', payment: NO_PAYMENT, addOneToHand: false },
      { '@kind': 'ChooseOpponentsEventCardChoice', card: 5 },
      { '@kind': 'GainConquestPointChoice' },
      { '@kind': 'ExecuteAnotherEventCardChoice', card: 5 },
      { '@kind': 'ReceiveResourceTokensAndFreeTechnologyChoice', chosenTokenType: 'MINERAL', takeTechnology: true },
      { '@kind': 'ReceiveResourceTokensAndFreeTechnologyChoice', chosenTokenType: null, takeTechnology: false },
      { '@kind': 'DefendOrderChoice', planet: 'char', areaIndex: 1 },
      { '@kind': 'ExecuteLeadershipCardChoice', card: { faction: 'RAYNOR', stage: 'II', index: 0 }, placements: [] },
      {
        '@kind': 'ExecuteLeadershipCardChoice',
        card: { faction: 'RAYNOR', stage: 'II', index: 1 },
        placements: [{ planet: 'char', areaIndex: 0, destroyedForFigure: { owner: 'p1', type: 'terran_marine', index: 2 } }],
      },
    ] as const
    for (const res of resolutions) {
      const text = describeResolution(res as never, ctx)
      expect(text, res['@kind']).not.toContain('undefined')
      expect(text, res['@kind']).not.toContain('NaN')
    }
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Live defect 8 — "Mobilize order: transport or move unit only shows `<unitname>
// #<unitnumber>` - please also show `a<areanumber>`."
//
// The area comes from the UNIT's own state in the view, never from the command: a MoveUnit
// carries `destAreaIndex` (where it is going), and labelling the unit with that would be worse
// than saying nothing. `a<N>` is the board's own house style (`buildPlanetBlock`'s per-area lines,
// `labelResourceCard`'s `Char/a1`), so a unit named in a menu and read off the board agree.
// ─────────────────────────────────────────────────────────────────────────────

describe('unit labels name the area the unit stands in', () => {
  function viewWithUnits(): PlayerView {
    return {
      player: 'raynor',
      state: {
        units: [
          // engine BW3.1 (Decision D11): a unit's position is the sealed `UnitLocation`, because
          // Covert Operations / Conclave Fleet hold built units off-board on the card itself.
          { key: { type: 'terran_marine', index: 3 }, value: { id: { type: 'terran_marine', index: 3 }, controller: 'raynor', location: { '@kind': 'InArea', planet: 'char', areaIndex: 2 } } },
          { key: { type: 'terran_marine', index: 4 }, value: { id: { type: 'terran_marine', index: 4 }, controller: 'raynor', location: { '@kind': 'InArea', planet: 'char', areaIndex: 0 } } },
        ],
        routes: [],
        eventCards: [],
      },
    } as unknown as PlayerView
  }

  const unitCatalog = new RealCatalogIndex({ units: [{ id: 'terran_marine', printedName: 'Marine' }] } as never)
  const withView: LabelCtx = { catalog: unitCatalog, view: viewWithUnits() }
  const withoutView: LabelCtx = { catalog: unitCatalog }
  const marine = (index: number) => ({ type: 'terran_marine', index })

  it('MoveUnit — the Mobilize label the defect was reported against', () => {
    const cmd = { '@type': 'MoveUnit', player: 'raynor', order: {}, unit: marine(3), destAreaIndex: 1 }
    expect(labelCommand(cmd as never, withView)).toBe('move Marine #3 a2 to area 1')
  })

  it('TransportUnit — the other half of the same menu', () => {
    const cmd = { '@type': 'TransportUnit', player: 'raynor', order: {}, unit: marine(3), route: 4, destAreaIndex: 1 }
    expect(labelCommand(cmd as never, withView)).toContain('Marine #3 a2')
  })

  it('disambiguates two same-named units standing in different areas', () => {
    const move = (index: number) =>
      labelCommand({ '@type': 'MoveUnit', player: 'raynor', order: {}, unit: marine(index), destAreaIndex: 1 } as never, withView)
    expect(move(3)).toContain('#3 a2')
    expect(move(4)).toContain('#4 a0')
    expect(move(3)).not.toBe(move(4))
  })

  it('applies to every command that names a unit, not just Mobilize', () => {
    const cases = [
      { '@type': 'DestroyUnit', player: 'raynor', unit: marine(3) },
      { '@type': 'PairSkirmish', player: 'raynor', order: {}, attackerUnit: marine(3), defenderUnit: marine(4), skirmishIndex: 0 },
      { '@type': 'AssignSupport', player: 'raynor', order: {}, supportingUnit: marine(3), skirmishIndex: 0 },
      { '@type': 'ChooseSkirmishTarget', player: 'raynor', order: {}, target: marine(3), skirmishIndex: 0 },
      { '@type': 'UseRecall', player: 'raynor', order: {}, ability: 1, unit: marine(3), destAreaIndex: 0 },
      { '@type': 'ChooseSplashCasualty', player: 'raynor', order: {}, target: marine(3) },
    ] as const
    for (const cmd of cases) {
      expect(labelCommand(cmd as never, withView), cmd['@type']).toContain('#3 a2')
    }
  })

  it('the `unitId` drill level carries the area too — that is where the menu splits', () => {
    expect(labelFieldValue('unitId', marine(3), withView)).toBe('Marine #3 a2')
  })

  it('omits the suffix cleanly when the view has no entry for the unit — never `a undefined`', () => {
    const cmd = { '@type': 'DestroyUnit', player: 'raynor', unit: marine(99) }
    expect(labelCommand(cmd as never, withView)).toBe('destroy Marine #99')
    expect(labelCommand(cmd as never, withoutView)).toBe('destroy Marine #99')
  })
})

describe('labelCommand — Stage II/III Leadership-card commands (rulesEngine BW10.11-BW11)', () => {
  const ctx: LabelCtx = {}
  const MENGSK_III = { faction: 'KERRIGAN', stage: 'III', index: 0 } as const

  it("UseReturnToAiur's canonical candidates read differently", () => {
    const none = labelCommand({ '@type': 'UseReturnToAiur', player: 'p1', destroyedFirst: [], routes: [] }, ctx)
    const greedy = labelCommand({ '@type': 'UseReturnToAiur', player: 'p1', destroyedFirst: [], routes: [1, 2] }, ctx)
    const recycled = labelCommand(
      { '@type': 'UseReturnToAiur', player: 'p1', destroyedFirst: [{ owner: 'p1', index: 0 }], routes: [1, 2] },
      ctx,
    )
    expect(new Set([none, greedy, recycled]).size).toBe(3)
    expect(none).toBe('Return To Aiur: place no transports')
    expect(recycled).toContain('destroy transport #0 of p1 first')
  })

  it('ChooseLeadershipCard renders the two BW11 resolutions', () => {
    expect(
      labelCommand(
        { '@type': 'ChooseLeadershipCard', player: 'p1', card: MENGSK_III, resolution: { '@kind': 'ChoosesPlanet', planet: 'char' } },
        ctx,
      ),
    ).toContain('(targeting char)')
    expect(
      labelCommand(
        { '@type': 'ChooseLeadershipCard', player: 'p1', card: MENGSK_III, resolution: { '@kind': 'DestroysTransports', transports: [] } },
        ctx,
      ),
    ).toContain('(destroying no transports)')
  })

  it('RotateOrderStack and the free build name what they act on', () => {
    expect(labelCommand({ '@type': 'RotateOrderStack', player: 'p1', planet: 'char' }, ctx)).toBe(
      'move the bottom order token on char to the top of its stack',
    )
    expect(
      labelCommand(
        { '@type': 'BuildFreeWorker', player: 'p1', order: { owner: 'p1', type: 'BUILD', special: false, index: 0 } },
        ctx,
      ),
    ).toBe('build a free worker (Make Do With Little, BUILD order[0] of p1)')
  })
})

describe('Brood War Event cards (rulesEngine BW11: Subtle Planning, Fortified Position, Inspiring Leadership)', () => {
  const ctx: LabelCtx = {}

  it('UseSubtlePlanning names the card and what it does', () => {
    expect(labelCommand({ '@type': 'UseSubtlePlanning', player: 'p1', card: 73 }, ctx)).toBe(
      'use event card #73: choose your Leadership card after everyone else reveals',
    )
  })

  it('describeResolution states the Defend area and the executed card with its placements', () => {
    expect(describeResolution({ '@kind': 'DefendOrderChoice', planet: 'char', areaIndex: 1 }, ctx)).toBe(
      'place a Defend order in char area 1',
    )
    expect(
      describeResolution(
        { '@kind': 'ExecuteLeadershipCardChoice', card: { faction: 'RAYNOR', stage: 'II', index: 0 }, placements: [] },
        ctx,
      ),
    ).toBe('execute RAYNOR stage II card 0')
    expect(
      describeResolution(
        {
          '@kind': 'ExecuteLeadershipCardChoice',
          card: { faction: 'RAYNOR', stage: 'II', index: 1 },
          placements: [
            { planet: 'char', areaIndex: 0, destroyedForFigure: null },
            { planet: 'char', areaIndex: 2, destroyedForFigure: null },
          ],
        },
        ctx,
      ),
    ).toBe('execute RAYNOR stage II card 1, placing in char area 0, char area 2')
  })
})

describe('build labels name a token payment', () => {
  it('a token-paid build reads differently from the worker-paid one', () => {
    const order = { owner: 'player1', type: 'BUILD', special: false, index: 0 } as const
    const base = { '@type': 'BuildUnit', player: 'player1', order, unit: 'terran_marine', areaIndex: 0, destroys: [], useSpecialDiscount: false } as const
    const byWorker = labelCommand({ ...base, payment: { workers: [{ key: { '@kind': 'PermanentResourceId', owner: 'player1', index: 0 }, value: 1 }], tokens: [] } } as never, {})
    const byToken = labelCommand({ ...base, payment: { workers: [], tokens: [{ key: 'MINERAL', value: 1 }] } } as never, {})
    expect(byWorker).toBe('build terran_marine in area 0')
    expect(byToken).toBe('build terran_marine in area 0 (paying with 1 mineral token)')
  })
})

describe('labelCommand DestroyExcessUnits', () => {
  it('names the unit and tells a hero apart from the others of its type', () => {
    const id = (index: number) => ({ owner: 'mengsk', type: 'terran_battlecruiser', index })
    const units = [0, 1].map((index) => ({
      key: id(index),
      value: { id: id(index), heroFrom: index === 0 ? { faction: 'MENGSK', stage: 'II', index: 0 } : null },
    }))
    const ctx: LabelCtx = { view: { state: { units } } as unknown as PlayerView }
    const lose = (index: number) =>
      labelCommand(
        {
          '@type': 'DestroyExcessUnits',
          player: 'mengsk',
          order: { owner: 'mengsk', type: 'MOBILIZE', special: false, index: 0 },
          units: [id(index)],
        },
        ctx,
      )
    expect(lose(0)).toBe('lose terran_battlecruiser #0 (hero)')
    expect(lose(1)).toBe('lose terran_battlecruiser #1')
  })
})
