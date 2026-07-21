import { describe, expect, it } from 'vitest'
import type { RevealOrder } from '../model/commands.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelCommand } from './labels.js'
import type { LabelCtx } from './labels.js'

// Minimal fake CatalogIndex: only planetName is touched by labelCommand's RevealOrder case
// (same "cast the members you need" style as paymentEditor.test.ts's fakeCatalog).
function fakeCatalog(): CatalogIndex {
  return {
    planetName: (id: string) => (id === 'char' ? 'Char' : id === 'tarsonis' ? 'Tarsonis' : id),
  } as unknown as CatalogIndex
}

function revealOrder(order: RevealOrder['order']): RevealOrder {
  return { '@type': 'RevealOrder', player: order.owner, order }
}

describe('labelCommand RevealOrder', () => {
  it('names the resolved planet alongside the index, using CatalogIndex.planetName', () => {
    const ctx: LabelCtx = {
      catalog: fakeCatalog(),
      // raynor has two face-down orders: one on tarsonis (index 0), one on char (index 1).
      orderStacks: [
        { key: 'tarsonis', value: [{ owner: 'raynor' }] },
        { key: 'char', value: [{ owner: 'kerrigan' }, { owner: 'raynor' }] },
      ],
    }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: false, index: 0 })
    expect(labelCommand(cmd, ctx)).toBe('reveal your face-down order (#0) on Tarsonis')

    const cmd2 = revealOrder({ owner: 'raynor', type: 'MOBILIZE', special: false, index: 1 })
    expect(labelCommand(cmd2, ctx)).toBe('reveal your face-down order (#1) on Char')
  })

  it('never leaks the face-down type/special, even though the wire OrderId carries them', () => {
    const ctx: LabelCtx = {
      catalog: fakeCatalog(),
      orderStacks: [{ key: 'char', value: [{ owner: 'raynor' }] }],
    }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: true, index: 0 })
    const label = labelCommand(cmd, ctx)
    expect(label).toBe('reveal your face-down order (#0) on Char')
    expect(label).not.toContain('BUILD')
    expect(label).not.toContain('special')
  })

  it('falls back to the bare (#N) form when there is no catalog to resolve a name', () => {
    const ctx: LabelCtx = {
      orderStacks: [{ key: 'char', value: [{ owner: 'raynor' }] }],
    }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: false, index: 0 })
    expect(labelCommand(cmd, ctx)).toBe('reveal your face-down order (#0)')
  })

  it('falls back to the bare (#N) form when orderStacks is missing entirely', () => {
    const ctx: LabelCtx = { catalog: fakeCatalog() }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: false, index: 0 })
    expect(labelCommand(cmd, ctx)).toBe('reveal your face-down order (#0)')
  })

  it('falls back to the bare (#N) form when the index has no match in the flattened, owner-filtered list', () => {
    const ctx: LabelCtx = {
      catalog: fakeCatalog(),
      // Only kerrigan has any orders here — raynor's index 0 can't be resolved.
      orderStacks: [{ key: 'char', value: [{ owner: 'kerrigan' }] }],
    }
    const cmd = revealOrder({ owner: 'raynor', type: 'BUILD', special: false, index: 0 })
    expect(labelCommand(cmd, ctx)).toBe('reveal your face-down order (#0)')
  })
})
