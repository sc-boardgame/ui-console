import { describe, expect, it } from 'vitest'
import type { RevealOrder } from '../model/commands.js'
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
