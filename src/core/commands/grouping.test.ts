import { describe, expect, it } from 'vitest'
import type { Command, EventCardResolution, PlaceOrder } from '../model/commands.js'
import { buildMenuTree } from './grouping.js'
import { COMMAND_SPECS } from './catalogOfCommands.js'
import type { LabelCtx } from './labels.js'

function order(type: 'BUILD' | 'MOBILIZE', planet: string): PlaceOrder {
  return { '@type': 'PlaceOrder', player: 'player1', type, planet, special: false }
}

const ctx: LabelCtx = {}

describe('buildMenuTree', () => {
  it('returns [] for an empty command list', () => {
    expect(buildMenuTree([], ctx)).toEqual([])
  })

  it('skips the type level when every command shares one @type, then drills by groupBy', () => {
    // 8 PlaceOrder commands: 2 order types x 3 planets (uneven counts to check tallies).
    const commands = [
      order('BUILD', 'char'),
      order('BUILD', 'char'),
      order('BUILD', 'char'),
      order('BUILD', 'tarsonis'),
      order('BUILD', 'tarsonis'),
      order('MOBILIZE', 'char'),
      order('MOBILIZE', 'char'),
      order('MOBILIZE', 'aiur'),
    ]

    const tree = buildMenuTree(commands, ctx)

    // Single @type ('PlaceOrder') → that level is skipped; first level is `type` (groupBy[0]).
    expect(tree).toHaveLength(2)
    expect(tree.every((n) => n.kind === 'group')).toBe(true)

    const buildGroup = tree.find((n) => n.kind === 'group' && n.label === 'BUILD')
    const mobilizeGroup = tree.find((n) => n.kind === 'group' && n.label === 'MOBILIZE')
    expect(buildGroup).toBeDefined()
    expect(mobilizeGroup).toBeDefined()
    if (buildGroup?.kind !== 'group' || mobilizeGroup?.kind !== 'group') throw new Error('expected groups')

    expect(buildGroup.count).toBe(5)
    expect(mobilizeGroup.count).toBe(3)

    // Second level: by planet.
    const buildChildren = buildGroup.children()
    expect(buildChildren).toHaveLength(2)
    const charUnderBuild = buildChildren.find((n) => n.kind === 'group' && n.label === 'char')
    const tarsonisUnderBuild = buildChildren.find((n) => n.kind === 'group' && n.label === 'tarsonis')
    expect(charUnderBuild?.kind === 'group' && charUnderBuild.count).toBe(3)
    expect(tarsonisUnderBuild?.kind === 'group' && tarsonisUnderBuild.count).toBe(2)

    // groupBy exhausted (['type','planet']) → leaves directly under the planet group.
    if (charUnderBuild?.kind !== 'group') throw new Error('expected group')
    const charLeaves = charUnderBuild.children()
    expect(charLeaves).toHaveLength(3)
    expect(charLeaves.every((n) => n.kind === 'leaf')).toBe(true)
    for (const leaf of charLeaves) {
      if (leaf.kind === 'leaf') expect(leaf.label.length).toBeGreaterThan(0)
    }

    const mobilizeChildren = mobilizeGroup.children()
    expect(mobilizeChildren).toHaveLength(2)
    const aiurUnderMobilize = mobilizeChildren.find((n) => n.kind === 'group' && n.label === 'aiur')
    expect(aiurUnderMobilize?.kind === 'group' && aiurUnderMobilize.count).toBe(1)
    if (aiurUnderMobilize?.kind !== 'group') throw new Error('expected group')
    expect(aiurUnderMobilize.children()).toHaveLength(1)
  })

  it('skips every level with a single distinct value, producing leaves directly', () => {
    // Same @type, same `type`, same `planet` → both groupBy levels collapse.
    const commands = [order('BUILD', 'char'), order('BUILD', 'char'), order('BUILD', 'char')]
    const tree = buildMenuTree(commands, ctx)
    expect(tree).toHaveLength(3)
    expect(tree.every((n) => n.kind === 'leaf')).toBe(true)
  })

  it('a single command collapses straight to one leaf', () => {
    const tree = buildMenuTree([order('BUILD', 'char')], ctx)
    expect(tree).toHaveLength(1)
    expect(tree[0]?.kind).toBe('leaf')
  })

  it('mixed @types produce a top-level group per type, labeled with the spec summary', () => {
    const mixed: Command[] = [
      order('BUILD', 'char'),
      order('BUILD', 'tarsonis'),
      { '@type': 'DeclineEventCards', player: 'player1' },
    ]
    const tree = buildMenuTree(mixed, ctx)
    expect(tree).toHaveLength(2)
    const group = tree.find((n) => n.kind === 'group')
    if (group?.kind !== 'group') throw new Error('expected a PlaceOrder group')
    expect(group.label).toBe('place an order (2)')
    expect(group.count).toBe(2)
  })

  it('a type with exactly one candidate is hoisted to a top-level leaf, not a one-child group', () => {
    // Two keystrokes for no information otherwise ("decline event cards (1)" → "decline event
    // cards"). Doc 03 §5.3 wants DeclineEventCards visible beside the PlayEventCard leaves.
    const mixed: Command[] = [
      order('BUILD', 'char'),
      order('BUILD', 'tarsonis'),
      { '@type': 'DeclineEventCards', player: 'player1' },
    ]
    const tree = buildMenuTree(mixed, ctx)
    const leaf = tree.find((n) => n.kind === 'leaf')
    if (leaf?.kind !== 'leaf') throw new Error('expected a hoisted leaf')
    expect(leaf.label).toBe('decline event cards')
    expect(leaf.collapsedCount).toBeUndefined()
  })

  it('collapses combinatorial list-field variants into one editor-backed leaf', () => {
    // The engine enumerates every legal starting-forces area assignment — hundreds of
    // commands identical except for unitAreaIndexes. Per transport route: ONE leaf.
    const forces = (route: number, areas: number[]): Command => ({
      '@type': 'PlaceStartingForces',
      player: 'player1',
      unitAreaIndexes: areas,
      transportRoute: route,
    })
    const variants: Command[] = []
    for (const a of [0, 1, 2]) for (const b of [0, 1, 2]) variants.push(forces(0, [a, b]))
    variants.push(forces(1, [0, 0]), forces(1, [0, 1]))

    const tree = buildMenuTree(variants, ctx)
    // Single @type → type level skipped; groupBy ['transportRoute'] → two route groups.
    expect(tree).toHaveLength(2)
    const [r0, r1] = tree
    if (r0?.kind !== 'group' || r1?.kind !== 'group') throw new Error('expected route groups')
    const leaf0 = r0.children()
    expect(leaf0).toHaveLength(1)
    expect(leaf0[0]?.kind).toBe('leaf')
    if (leaf0[0]?.kind !== 'leaf') throw new Error('expected leaf')
    expect(leaf0[0].collapsedCount).toBe(9)
    expect(leaf0[0].label).toContain('9 legal arrangements')
    const leaf1 = r1.children()
    expect(leaf1).toHaveLength(1)
    if (leaf1[0]?.kind !== 'leaf') throw new Error('expected leaf')
    expect(leaf1[0].collapsedCount).toBe(2)
  })

  it('does not collapse when variants differ only in non-list fields', () => {
    const commands = [order('BUILD', 'char'), order('BUILD', 'char')]
    const tree = buildMenuTree(commands, ctx)
    expect(tree.filter((n) => n.kind === 'leaf')).toHaveLength(2)
  })

  // Engine commit bf6039b (07-live-defects.md §B2) — the whole point of the change: `RevealOrder`
  // now names the (public) planet, so `groupBy: ['planet']` is a real drill level and clicking one
  // planet's order stack can finally submit a `RevealOrder` for exactly that planet, instead of
  // every revealable order across the galaxy.
  describe('RevealOrder groups by planet (bf6039b)', () => {
    const reveal = (planet: string): Command => ({ '@type': 'RevealOrder', player: 'player1', planet })

    it('multiple revealable planets produce one group per planet, each collapsing to that planet\'s leaf', () => {
      const labelCtx: LabelCtx = { catalog: { planetName: (id: string) => ({ char: 'Char', vyctor: 'Vyctor V' }[id] ?? id) } as never }
      const tree = buildMenuTree([reveal('char'), reveal('vyctor')], labelCtx)
      // Single @type ('RevealOrder') → skipped; groupBy ['planet'] has 2 distinct values → one
      // group node per planet (each naming that planet), each with exactly one leaf child.
      expect(tree).toHaveLength(2)
      expect(tree.every((n) => n.kind === 'group')).toBe(true)
      const labels = tree.map((n) => (n.kind === 'group' ? n.label : '')).sort()
      expect(labels).toEqual(['Char', 'Vyctor V'])
      for (const g of tree) {
        if (g.kind !== 'group') continue
        expect(g.count).toBe(1)
        const children = g.children()
        expect(children).toHaveLength(1)
        expect(children[0]?.kind).toBe('leaf')
        if (children[0]?.kind === 'leaf') {
          expect(children[0].label).toBe(`reveal your face-down order on ${g.label}`)
        }
      }
    })

    it('exactly one revealable planet collapses straight to a single leaf (direct-submit case)', () => {
      const tree = buildMenuTree([reveal('char')], ctx)
      expect(tree).toHaveLength(1)
      expect(tree[0]?.kind).toBe('leaf')
    })
  })

  // B3 (07-live-defects.md §B3): Retreat.groupBy is now ['route', 'destAreaIndex'] — a retreat
  // with a cross-route option must show a planet-named first level (route), with the unit-subset
  // combinatorics still collapsing into one editor leaf per route/area combination, exactly the
  // `PlaceStartingForces.groupBy: ['transportRoute']` precedent above.
  it('B3: two route options on a Retreat produce two groups, each ending in one collapsed leaf', () => {
    const retreat = (route: number | null, destAreaIndex: number, unitIndex: number): Command => ({
      '@type': 'Retreat',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      units: [{ owner: 'player1', type: 'terran_marine', index: unitIndex }],
      route,
      destAreaIndex,
    })

    // Same planet (route null): two different retreating-unit subsets, same destination area.
    const stayVariants: Command[] = [retreat(null, 0, 0), retreat(null, 0, 1)]
    // Across route 4 to another planet: three different retreating-unit subsets, same area.
    const crossVariants: Command[] = [retreat(4, 1, 0), retreat(4, 1, 1), retreat(4, 1, 2)]

    const tree = buildMenuTree([...stayVariants, ...crossVariants], ctx)

    // Single @type ('Retreat') → skipped; first level is `route` → two distinct values (null, 4).
    expect(tree).toHaveLength(2)
    expect(tree.every((n) => n.kind === 'group')).toBe(true)

    const [stayGroup, crossGroup] = tree
    if (stayGroup?.kind !== 'group' || crossGroup?.kind !== 'group') throw new Error('expected groups')
    expect(stayGroup.count).toBe(2)
    expect(crossGroup.count).toBe(3)

    // `destAreaIndex` is a single distinct value within each route group → skipped silently →
    // straight to the unitList collapse (editable: ['unitList']).
    const stayLeaves = stayGroup.children()
    expect(stayLeaves).toHaveLength(1)
    expect(stayLeaves[0]?.kind).toBe('leaf')
    if (stayLeaves[0]?.kind !== 'leaf') throw new Error('expected leaf')
    expect(stayLeaves[0].collapsedCount).toBe(2)

    const crossLeaves = crossGroup.children()
    expect(crossLeaves).toHaveLength(1)
    expect(crossLeaves[0]?.kind).toBe('leaf')
    if (crossLeaves[0]?.kind !== 'leaf') throw new Error('expected leaf')
    expect(crossLeaves[0].collapsedCount).toBe(3)
  })

  it('B3: with no cross-route option, the route level is skipped (no regression for the common case)', () => {
    // Every candidate stays on the same planet (route: null) — the doc's explicit "no
    // regression" requirement: grouping must not surface a spurious single-value route level.
    const retreat = (unitIndex: number): Command => ({
      '@type': 'Retreat',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      units: [{ owner: 'player1', type: 'terran_marine', index: unitIndex }],
      route: null,
      destAreaIndex: 0,
    })
    const tree = buildMenuTree([retreat(0), retreat(1)], ctx)
    // route (single value) skipped, destAreaIndex (single value) skipped → straight to the leaf.
    expect(tree).toHaveLength(1)
    expect(tree[0]?.kind).toBe('leaf')
    if (tree[0]?.kind !== 'leaf') throw new Error('expected leaf')
    expect(tree[0].collapsedCount).toBe(2)
  })

  // ── Iteration 5 Stream 3 (doc 03 §5): PlayEventCard's cross product ─────────
  // `legalPlayEventCards` offers every held revealed card × every candidate resolution for it
  // (× every legal 2-card pair). These tests pin the two extensions that make that usable: a
  // LIST-valued group key on `cards`, and the collapse onto the `eventCardResolution` aspect.
  describe('PlayEventCard — the list-valued cards key and the resolution collapse', () => {
    const play = (cards: number[], resolutions: { key: number; value: EventCardResolution }[] = []): Command => ({
      '@type': 'PlayEventCard',
      player: 'player1',
      cards,
      resolutions,
    })
    const gift = (planet: string, areaIndex: number, optionIndex = 0): EventCardResolution => ({
      '@kind': 'GainUnitsChoice',
      optionIndex,
      planet,
      areaIndex,
    })
    const relocate = (index: number, areaIndex: number): EventCardResolution => ({
      '@kind': 'RelocateUnitsChoice',
      units: [{ owner: 'player1', type: 'terran_marine', index }],
      planet: 'char',
      areaIndex,
    })

    it('groups by `cards` order-insensitively — [37,12] and [12,37] are ONE drill choice (§5.2)', () => {
      const commands = [
        play([12], [{ key: 12, value: gift('char', 0) }]),
        play([12], [{ key: 12, value: gift('char', 1) }]),
        play([12, 37], [{ key: 12, value: gift('char', 0) }]),
        // Same pair, opposite wire order: `idKey` would key this positionally and split it out.
        play([37, 12], [{ key: 12, value: gift('char', 1) }]),
      ]
      const tree = buildMenuTree(commands, ctx)
      expect(tree).toHaveLength(2)
      const [single, pair] = tree
      if (single?.kind !== 'group' || pair?.kind !== 'group') throw new Error('expected two cards groups')
      expect(single.count).toBe(2)
      expect(pair.count).toBe(2)
      // The label reads as the cards themselves, sorted — the decision the user thinks in.
      expect(single.label).toBe('event card #12')
      expect(pair.label).toBe('event card #12 + event card #37')
    })

    it('a card needing no resolution stays a PLAIN leaf with no editor (the common case)', () => {
      const tree = buildMenuTree([play([12]), play([37])], ctx)
      expect(tree).toHaveLength(2)
      for (const node of tree) {
        // groupBy ['cards'] splits them, then one command survives each → plain leaf.
        if (node.kind !== 'group') throw new Error('expected cards groups')
        const leaves = node.children()
        expect(leaves).toHaveLength(1)
        if (leaves[0]?.kind !== 'leaf') throw new Error('expected a leaf')
        expect(leaves[0].collapsedCount).toBeUndefined()
        expect(leaves[0].label).toBe('execute event card #' + (node.label.match(/\d+/)?.[0] ?? ''))
      }
    })

    it('a unit-gift card collapses its whole placement cross product into ONE leaf (§5.1)', () => {
      // 3 printed OR-branches x 28 friendly-or-empty areas = 84, exactly doc 03 §5.2's example.
      const commands: Command[] = []
      for (let option = 0; option < 3; option++) {
        for (let area = 0; area < 28; area++) {
          commands.push(play([21], [{ key: 21, value: gift('char', area, option) }]))
        }
      }
      const tree = buildMenuTree(commands, ctx)
      // Single @type, single distinct `cards` value → both levels elide, straight to the collapse.
      expect(tree).toHaveLength(1)
      if (tree[0]?.kind !== 'leaf') throw new Error('expected one collapsed leaf')
      expect(tree[0].collapsedCount).toBe(84)
      expect(tree[0].label).toBe('execute event card #21 — 84 legal placements (opens editor)')
      // The leaf carries a real representative command the editor can seed from.
      expect(tree[0].command['@type']).toBe('PlayEventCard')
    })

    it('Surprise Assault collapses per cards-group, naming its own space', () => {
      const commands: Command[] = []
      for (let unit = 0; unit < 5; unit++) {
        for (let area = 0; area < 4; area++) {
          commands.push(play([63], [{ key: 63, value: relocate(unit, area) }]))
        }
      }
      commands.push(play([12]))
      const tree = buildMenuTree(commands, ctx)
      expect(tree).toHaveLength(2)
      const assault = tree.find((n) => n.kind === 'group' && n.label === 'event card #63')
      if (assault?.kind !== 'group') throw new Error('expected the Surprise Assault group')
      const leaves = assault.children()
      expect(leaves).toHaveLength(1)
      if (leaves[0]?.kind !== 'leaf') throw new Error('expected a collapsed leaf')
      expect(leaves[0].collapsedCount).toBe(20)
      expect(leaves[0].label).toBe('execute event card #63 — 20 legal unit relocations (opens editor)')
    })

    it('§5.3: DeclineEventCards stays a visible sibling of the collapsed PlayEventCard leaves', () => {
      const commands: Command[] = [
        play([21], [{ key: 21, value: gift('char', 0) }]),
        play([21], [{ key: 21, value: gift('char', 1) }]),
        { '@type': 'DeclineEventCards', player: 'player1' },
      ]
      const tree = buildMenuTree(commands, ctx)
      expect(tree).toHaveLength(2)
      const decline = tree.find((n) => n.kind === 'leaf' && n.label === 'decline event cards')
      expect(decline).toBeDefined()
      const plays = tree.find((n) => n.kind === 'group')
      if (plays?.kind !== 'group') throw new Error('expected the PlayEventCard group')
      expect(plays.count).toBe(2)
    })

    // ── §7.2.1: laziness is the mitigation that keeps a thousands-entry payload usable ──
    // The measurement came back LARGE: a mid-game board plausibly yields thousands of
    // PlayEventCard entries in one legal-commands response. These tests pin the algorithm's
    // shape, not just its output.
    describe('laziness', () => {
      /** A PlayEventCard whose `cards`/`resolutions` reads are counted. */
      function instrumented(cards: number[], resolution: EventCardResolution) {
        const counts = { cards: 0, resolutions: 0 }
        const command = {
          '@type': 'PlayEventCard',
          player: 'player1',
          get cards() {
            counts.cards++
            return cards
          },
          get resolutions() {
            counts.resolutions++
            return [{ key: cards[0]!, value: resolution }]
          },
        } as unknown as Command
        return { command, counts }
      }

      function corpus(size: number, cardsOf: (i: number) => number[]) {
        const rows = Array.from({ length: size }, (_, i) =>
          instrumented(cardsOf(i), gift('char', i % 30, i % 3)),
        )
        return {
          commands: rows.map((r) => r.command),
          cardReads: () => rows.reduce((n, r) => n + r.counts.cards, 0),
          resolutionReads: () => rows.reduce((n, r) => n + r.counts.resolutions, 0),
        }
      }

      it('the cards-level pass never materialises the per-card candidate lists', () => {
        // 3000 entries across two cards-groups — the shape a real mid-game response has.
        const { commands, cardReads, resolutionReads } = corpus(3000, (i) => (i % 2 === 0 ? [21] : [21, 24]))
        const tree = buildMenuTree(commands, ctx)

        // Two groups, and NOT one node per command.
        expect(tree).toHaveLength(2)
        // Exactly one read of `cards` per command: a single counting pass, no eager per-bucket
        // copies, no second scan to build them.
        expect(cardReads()).toBe(3000)
        // And the nested sealed union — the expensive part, and the whole reason the engine's
        // enumeration explodes — is never inspected at all.
        expect(resolutionReads()).toBe(0)
      })

      it('opening one group materialises only that group, and inspects exactly one resolution', () => {
        const { commands, resolutionReads } = corpus(3000, (i) => (i % 2 === 0 ? [21] : [21, 24]))
        const tree = buildMenuTree(commands, ctx)
        const first = tree[0]
        if (first?.kind !== 'group') throw new Error('expected a group')

        const leaves = first.children()
        expect(leaves).toHaveLength(1)
        if (leaves[0]?.kind !== 'leaf') throw new Error('expected a collapsed leaf')
        expect(leaves[0].collapsedCount).toBe(1500)
        // Only the ONE representative's resolution is read — to name the space in the label.
        // Not 1500, and nothing at all from the group the user did not open.
        expect(resolutionReads()).toBe(1)
      })

      it('children() is a thunk: no branch is walked until it is opened', () => {
        let walked = 0
        const commands = Array.from({ length: 200 }, (_, i) => {
          walked += 0
          return {
            '@type': 'PlayEventCard',
            player: 'player1',
            cards: [i % 4],
            get resolutions() {
              walked++
              return []
            },
          } as unknown as Command
        })
        buildMenuTree(commands, ctx)
        expect(walked).toBe(0)
      })
    })
  })

  // ui-browser #72: the engine offers Riches Of Aiur's choice as two canonical sets (decline,
  // and every eligible card up to the cap). They collapse into one leaf whose editor is the
  // resource-card one — never `areaList`, which is PlaceStartingForces' and crashed on this shape.
  it('collapses UndepleteResourceCards candidates into one resourceCardSet leaf', () => {
    const area = { '@kind': 'AreaResourceCardId' as const, planet: 'halcyon', areaIndex: 2 }
    const tree = buildMenuTree(
      [
        { '@type': 'UndepleteResourceCards', player: 'player1', cards: [] },
        { '@type': 'UndepleteResourceCards', player: 'player1', cards: [area] },
      ],
      ctx,
    )
    expect(tree).toHaveLength(1)
    if (tree[0]?.kind !== 'leaf') throw new Error('expected leaf')
    expect(tree[0].collapsedCount).toBe(2)
    expect(COMMAND_SPECS.UndepleteResourceCards.editable).toEqual(['resourceCardSet'])
  })
})
