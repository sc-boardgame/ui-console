import { describe, expect, it } from 'vitest'
import type { NavigationRoute } from '../model/view.js'
import { labelRoute } from './idLabels.js'

describe('labelRoute', () => {
  const routes: NavigationRoute[] = [
    { '@kind': 'NormalRoute', id: 4, a: { planet: 'char', side: 'EAST' }, b: { planet: 'tarsonis', side: 'WEST' } },
    { '@kind': 'ZAxisRoute', id: 9, majorEnd: { planet: 'char', side: 'NORTH' }, minorEnd: { planet: 'aiur', side: 'SOUTH' } },
  ]

  it('names both planets of a normal route', () => {
    expect(labelRoute(4, routes)).toBe('r4 (char ↔ tarsonis)')
  })

  // sc-boardgame/ui-browser#29: which planet holds the major end and which the minor one.
  it('says which planet holds which end of a z-axis route', () => {
    expect(labelRoute(9, routes)).toBe('z-axis r9 (major char ↔ minor aiur)')
  })

  it('falls back to the bare id for an unknown route', () => {
    expect(labelRoute(1, routes)).toBe('r1')
  })
})
