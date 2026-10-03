// Regression suite for the live defect: **a card that needs no resolution EDITOR opened one.**
//
// Reported verbatim from real play:
//
//   > Event card refinery bombardement — `8 legal area choices (opens editor)`
//   > this leaf opened a resolution editor, but no card here needs one — that's a grouping bug,
//   > not something to silently paper over.
//
// The mechanism, measured against the engine's own catalog and a captured `legal-commands`
// payload: `PlayEventCard`'s collapse was gated on `items.length > 1` plus `spec.editable`, a flag
// carried by the whole command TYPE. `EventCardResolution` is a nested sealed union, so the
// resolution's SHAPE is a property of the CARD, not of the type — and Refinery Bombardement's
// shape (`DepleteAreas(maxAreas: 1, optional: false)`) is a single area, one component, no form to
// fill in. The engine enumerated its 8 complete answers, the type flag hid all 8 behind one editor
// leaf, and the editor then re-derived the same 8 areas. See `needsResolutionEditor`.
//
// Every fixture below is REAL catalog data — copied verbatim from the engine's committed
// `catalog.golden.json`, and cross-checked against that file by the last describe block so the
// copy cannot drift silently.

import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Command, EventCardResolution } from '../model/commands.js'
import type { AreaResourceCardId } from '../model/ids.js'
import type { CatalogJson, EventCardDefJson } from '../model/catalog.js'
import { CatalogIndex } from '../catalogIndex.js'
import { buildMenuTree } from './grouping.js'
import type { MenuNode } from './grouping.js'
import { needsResolution, needsResolutionEditor } from './resolutionEditor.js'
import type { LabelCtx } from './labels.js'

// ── real catalog rows ────────────────────────────────────────────────────────
// `rulesEngine/src/test/java/engine/catalog/catalog.golden.json`, `eventCards[]`, verbatim.

const REAL_EVENT_CARDS: EventCardDefJson[] = [
  { id: 3, printedName: 'Aggressive Strategy', effects: [{ kind: 'IncreasesCombatCardHandLimit', amount: 1 }, { kind: 'GrantsBonusCombatCardDrawWhenStartingBattle', amount: 1 }] },
  { id: 16, printedName: 'Refinery Bombardement', effects: [{ kind: 'DepleteAreas', maxAreas: 1, optional: false }] },
  { id: 21, printedName: 'Scouting Party', effects: [{ kind: 'GainUnits', options: [{ units: [{ unit: 'terran_marine', count: 2 }] }, { units: [{ unit: 'zerg_zergling', count: 2 }] }, { units: [{ unit: 'protoss_zealot', count: 1 }] }] }] },
  { id: 37, printedName: 'Refinery Sabotage', effects: [{ kind: 'DepleteAreas', maxAreas: 2, optional: true }] },
  { id: 43, printedName: 'Rich Vein', effects: [{ kind: 'GrantsWorkersAndOptionallyUndepletesArea', workers: 2 }] },
  { id: 46, printedName: 'Saboteur', effects: [{ kind: 'DiscardsOpponentsEventCard' }] },
  { id: 49, printedName: 'Stellar Maelstrom', effects: [{ kind: 'DestroysTransportsOnChosenRoute' }] },
  { id: 59, printedName: 'Materials Shortage', effects: [{ kind: 'DepleteAreas', maxAreas: 3, optional: true }] },
  { id: 63, printedName: 'Surprise Assault', effects: [{ kind: 'RelocatesUpToNUnitsToAnyPlanet', maxUnits: 2 }] },
  { id: 68, printedName: 'The End Draws Near', effects: [{ kind: 'OffersConquestPointOrExecutesAnotherEventCard', conquestPoints: 1 }] },
] as unknown as EventCardDefJson[]

const catalog = new CatalogIndex({ eventCards: REAL_EVENT_CARDS } as unknown as CatalogJson)
const ctx: LabelCtx = { catalog }

// ── the offending payload, as the engine actually enumerates it ──────────────

function area(planet: string, areaIndex: number): AreaResourceCardId {
  return { '@kind': 'AreaResourceCardId', planet, areaIndex }
}

function play(cards: number[], resolution?: EventCardResolution): Command {
  return {
    '@type': 'PlayEventCard',
    player: 'player1',
    cards,
    resolutions: resolution === undefined ? [] : [{ key: cards[0]!, value: resolution }],
  } as unknown as Command
}

/** The same payload shape for `ResolveDrawnEventCard` (rulesEngine cf028d6) — one `card`, not a
 *  `cards` batch. The collapse guard must read this shape too, or Accelerated Progress reopens
 *  the very defect this file exists for, one command type over. */
function resolveDrawn(card: number, resolution?: EventCardResolution): Command {
  return {
    '@type': 'ResolveDrawnEventCard',
    player: 'player1',
    card,
    resolutions: resolution === undefined ? [] : [{ key: card, value: resolution }],
  } as unknown as Command
}

/**
 * `LegalCommandGenerator.depleteAreasChoices` for `DepleteAreas(1, false)`: every
 * resource-providing, not-yet-FULLY_DEPLETED area, alone, and nothing else — no empty choice
 * (the effect is not `optional`) and no multi-area combination (`maxAreas` is 1). Exactly eight
 * of them on the board the defect was reported from.
 */
const REFINERY_BOMBARDEMENT_PAYLOAD: Command[] = (
  [
    ['braken', 1],
    ['braken', 2],
    ['chau_sara', 1],
    ['chau_sara', 2],
    ['pridewater', 0],
    ['pridewater', 1],
    ['torus', 0],
    ['torus', 2],
  ] as const
).map(([planet, index]) => play([16], { '@kind': 'DepleteAreasChoice', areas: [area(planet, index)] }))

function leavesOf(nodes: MenuNode[]): Extract<MenuNode, { kind: 'leaf' }>[] {
  return nodes.flatMap((n) => (n.kind === 'group' ? leavesOf(n.children()) : [n]))
}

describe('the reported defect: Refinery Bombardement must NOT open a resolution editor', () => {
  it('produces eight PLAIN leaves, not one `8 legal area choices (opens editor)` leaf', () => {
    const tree = buildMenuTree(REFINERY_BOMBARDEMENT_PAYLOAD, ctx)
    const leaves = leavesOf(tree)

    // The exact string the user reported, gone.
    for (const leaf of leaves) {
      expect(leaf.label).not.toContain('opens editor')
      expect(leaf.label).not.toContain('legal area choices')
      expect(leaf.collapsedCount).toBeUndefined()
    }
    // One leaf per command the engine offered — each a complete, ready-to-submit answer whose
    // label states the whole decision, so the menu IS this card's editor.
    expect(leaves).toHaveLength(8)
    expect(leaves[0]!.label).toBe('execute #16 Refinery Bombardement — deplete braken area 1')
    expect(new Set(leaves.map((l) => l.label)).size).toBe(8)
  })

  it('still offers exactly what legal-commands offered — no command invented, none dropped', () => {
    // The standing rule: the console never decides legality. Splitting the collapse into leaves
    // must be a pure re-presentation of the payload.
    const leaves = leavesOf(buildMenuTree(REFINERY_BOMBARDEMENT_PAYLOAD, ctx))
    expect(leaves.map((l) => l.command)).toEqual(REFINERY_BOMBARDEMENT_PAYLOAD)
  })
})

describe('needsResolutionEditor — form vs pick, over the real designs', () => {
  const def = (id: number) => catalog.eventCardDef(id)

  it('a card with no user choice at all never wants an editor', () => {
    // Aggressive Strategy's two effects are passive modifiers: it contributes exactly one
    // `PlayEventCard` command and there is nothing whatsoever to resolve.
    expect(needsResolution(def(3))).toBe(false)
    expect(needsResolutionEditor(def(3))).toBe(false)
  })

  it('the single-component designs are picks, not forms', () => {
    for (const id of [16 /* Refinery Bombardement */, 43 /* Rich Vein */, 46 /* Saboteur */, 49 /* Stellar Maelstrom */, 68 /* The End Draws Near */]) {
      expect(needsResolution(def(id)), `#${id} still needs a resolution`).toBe(true)
      expect(needsResolutionEditor(def(id)), `#${id} must not open an editor`).toBe(false)
    }
  })

  it('the multi-component designs keep their editor — that is what the collapse is FOR', () => {
    for (const id of [21 /* Scouting Party: option x planet x area */, 37 /* Refinery Sabotage: a SET, "up to 2" */, 59 /* Materials Shortage: a SET, "up to 3" */, 63 /* Surprise Assault: unit subset x destination */]) {
      expect(needsResolutionEditor(def(id)), `#${id} must keep its editor`).toBe(true)
    }
  })

  it('is strictly narrower than needsResolution — an editor implies a resolution, never the reverse', () => {
    for (const card of REAL_EVENT_CARDS) {
      if (needsResolutionEditor(card)) expect(needsResolution(card), `#${card.id}`).toBe(true)
    }
  })

  it('answers `true` for an unknown card — flooding the menu is the worse failure', () => {
    // Same safe-direction rule the redaction labels use: without the design we cannot tell a
    // 4-entry pick from a 3,000-entry cross product.
    expect(needsResolutionEditor(undefined)).toBe(true)
  })
})

// rulesEngine cf028d6: Accelerated Progress's drawn card is finished by `ResolveDrawnEventCard`,
// a second command carrying the same nested `EventCardResolution`. It gets the same
// `editable: ['eventCardResolution']` flag as `PlayEventCard` — so it needs the same per-CARD
// guard, or the defect this file documents comes straight back on the new command.
describe('ResolveDrawnEventCard is held to the same per-card collapse rule', () => {
  it('a flat list of complete alternatives stays one honest leaf each — no editor', () => {
    const commands = [
      resolveDrawn(16, { '@kind': 'DepleteAreasChoice', areas: [area('braken', 1)] }),
      resolveDrawn(16, { '@kind': 'DepleteAreasChoice', areas: [area('braken', 2)] }),
      resolveDrawn(16, { '@kind': 'DepleteAreasChoice', areas: [area('char', 0)] }),
    ]
    const tree = buildMenuTree(commands, ctx)
    expect(tree).toHaveLength(3)
    for (const node of tree) {
      expect(node.kind).toBe('leaf')
      if (node.kind !== 'leaf') continue
      expect(node.collapsedCount).toBeUndefined()
      expect(node.label).not.toContain('opens editor')
    }
  })

  it("a real cross product still collapses, and says it is FINISHING the drawn card", () => {
    const commands: Command[] = []
    for (let option = 0; option < 3; option++) {
      for (let areaIndex = 0; areaIndex < 28; areaIndex++) {
        commands.push(resolveDrawn(21, { '@kind': 'GainUnitsChoice', optionIndex: option, planet: 'char', areaIndex }))
      }
    }
    const tree = buildMenuTree(commands, ctx)
    expect(tree).toHaveLength(1)
    if (tree[0]?.kind !== 'leaf') throw new Error('expected one collapsed leaf')
    expect(tree[0].collapsedCount).toBe(84)
    expect(tree[0].label).toBe('finish executing #21 Scouting Party — 84 legal placements (opens editor)')
  })
})

describe('the collapse still fires where it was designed to', () => {
  it("Scouting Party's option x area cross product is still ONE editor leaf", () => {
    const commands: Command[] = []
    for (let option = 0; option < 3; option++) {
      for (let areaIndex = 0; areaIndex < 28; areaIndex++) {
        commands.push(play([21], { '@kind': 'GainUnitsChoice', optionIndex: option, planet: 'char', areaIndex }))
      }
    }
    const tree = buildMenuTree(commands, ctx)
    expect(tree).toHaveLength(1)
    if (tree[0]?.kind !== 'leaf') throw new Error('expected one collapsed leaf')
    expect(tree[0].collapsedCount).toBe(84)
    expect(tree[0].label).toBe('execute #21 Scouting Party — 84 legal placements (opens editor)')
  })

  it("Refinery Sabotage's `up to two` set IS a form, and keeps its editor", () => {
    // Same effect KIND as Refinery Bombardement — the difference is `maxAreas`/`optional`, i.e.
    // the resolution's shape, which is exactly what the fix reads.
    const commands = [
      play([37], { '@kind': 'DepleteAreasChoice', areas: [] }),
      play([37], { '@kind': 'DepleteAreasChoice', areas: [area('char', 0)] }),
      play([37], { '@kind': 'DepleteAreasChoice', areas: [area('char', 1)] }),
      play([37], { '@kind': 'DepleteAreasChoice', areas: [area('char', 0), area('char', 1)] }),
    ]
    const tree = buildMenuTree(commands, ctx)
    expect(tree).toHaveLength(1)
    if (tree[0]?.kind !== 'leaf') throw new Error('expected one collapsed leaf')
    expect(tree[0].collapsedCount).toBe(4)
    expect(tree[0].label).toContain('opens editor')
  })

  it('a group naming TWO cards is a cross product by construction and always collapses', () => {
    // Two single-pick cards still multiply: `runResolutionEditor` walking card by card is the
    // right shape, even though neither card alone would want an editor.
    const both = (a: EventCardResolution, b: EventCardResolution): Command =>
      ({
        '@type': 'PlayEventCard',
        player: 'player1',
        cards: [16, 49],
        resolutions: [
          { key: 16, value: a },
          { key: 49, value: b },
        ],
      }) as unknown as Command
    const deplete = (i: number): EventCardResolution => ({ '@kind': 'DepleteAreasChoice', areas: [area('char', i)] })
    const route = (id: number): EventCardResolution => ({ '@kind': 'ChooseRouteChoice', route: id })
    const tree = buildMenuTree([both(deplete(0), route(1)), both(deplete(1), route(1)), both(deplete(0), route(2))], ctx)
    expect(tree).toHaveLength(1)
    if (tree[0]?.kind !== 'leaf') throw new Error('expected one collapsed leaf')
    expect(tree[0].collapsedCount).toBe(3)
  })

  it('the laziness contract survives: the collapse decision reads no candidate resolution', () => {
    // Doc 03 §7.2.1. `needsResolutionEditor` is a catalog lookup on ONE representative's `cards`;
    // `resolutions` is still touched exactly once, and only to name the space in the label.
    let resolutionReads = 0
    // Two `cards` groups, so the drill level survives and `children()` stays a thunk (a single
    // group elides the level and resolves eagerly — the pre-existing suite makes the same choice).
    const commands = Array.from({ length: 500 }, (_, i) => ({
      '@type': 'PlayEventCard',
      player: 'player1',
      cards: i % 2 === 0 ? [21] : [63],
      get resolutions() {
        resolutionReads++
        return [{ key: 21, value: { '@kind': 'GainUnitsChoice', optionIndex: 0, planet: 'char', areaIndex: i % 9 } }]
      },
    })) as unknown as Command[]

    const tree = buildMenuTree(commands, ctx)
    // Grouping alone inspects no candidate at all — not even to decide whether to collapse.
    expect(resolutionReads).toBe(0)
    const first = tree[0]
    if (first?.kind !== 'group') throw new Error('expected a cards group')
    const leaves = first.children()
    expect(leaves).toHaveLength(1)
    // Opening ONE branch reads exactly ONE representative's resolution, to name the space.
    expect(resolutionReads).toBe(1)
  })
})

// ── the fixture cannot drift away from the engine ────────────────────────────

const GOLDEN_PATH = join(import.meta.dirname, '../../../..', 'rulesEngine/src/test/java/engine/catalog/catalog.golden.json')
const goldenAvailable = existsSync(GOLDEN_PATH)

describe.skipIf(!goldenAvailable)("the fixture above is the engine's own catalog data", () => {
  it('every inlined design matches `catalog.golden.json` exactly', () => {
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

  it('every resolution-bearing effect kind the engine ships is classified as form or pick', () => {
    // If a milestone adds a fourteenth resolution-bearing design, `needsResolutionEditor`'s switch
    // must gain a case for it rather than silently falling through to "pick".
    const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as { eventCards: EventCardDefJson[] }
    const unclassified = new Set<string>()
    for (const card of golden.eventCards) {
      if (!needsResolution(card)) continue
      if (!needsResolutionEditor(card) && !PICK_KINDS.has(resolutionEffectKindOf(card))) {
        unclassified.add(resolutionEffectKindOf(card))
      }
    }
    expect([...unclassified]).toEqual([])
  })
})

/** The pick side of `needsResolutionEditor`'s switch, restated so the drift test can check it. */
const PICK_KINDS = new Set([
  'DepleteAreas', // only in its `maxAreas: 1, optional: false` shape — the switch decides
  'GrantsWorkersAndOptionallyUndepletesArea',
  'DestroysTransportsOnChosenRoute',
  'DiscardsOpponentsEventCard',
  'StealsAndExecutesOpponentsEventCard',
  'OffersConquestPointOrExecutesAnotherEventCard',
  'GrantsResourceTokensThenOffersFreeRaceTechnology',
  'ExecutesDefendOrder',
])

function resolutionEffectKindOf(card: EventCardDefJson): string {
  return (card.effects ?? []).find((e) => needsResolution({ ...card, effects: [e] }))?.kind ?? ''
}
