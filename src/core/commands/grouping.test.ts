import { describe, expect, it } from 'vitest'
import type { Command, PlaceOrder } from '../model/commands.js'
import { buildMenuTree } from './grouping.js'
import type { LabelCtx } from './labels.js'

function order(type: 'BUILD' | 'MOBILIZE', planet: string): PlaceOrder {
  return { '@type': 'PlaceOrder', player: 'player1', type, planet }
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
    const mixed: Command[] = [order('BUILD', 'char'), { '@type': 'DeclineEventCards', player: 'player1' }]
    const tree = buildMenuTree(mixed, ctx)
    expect(tree).toHaveLength(2)
    expect(tree.every((n) => n.kind === 'group')).toBe(true)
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
})
