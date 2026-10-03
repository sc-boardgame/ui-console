// Pins the hand-written catalog types against the engine's own golden catalog
// (rulesEngine/src/test/java/engine/catalog/catalog.golden.json, read from the sibling checkout CI
// places beside this repo at `.engine-ref`). The wire-manifest drift alarm covers commands, events
// and rejections only; this covers the catalog shapes this client names explicitly. Skips (like
// every golden-reading suite here) when the sibling is absent.

import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EVENT_CARD_EFFECT_KINDS, LEADERSHIP_CARD_EFFECT_KINDS } from './catalog.js'
import type { CatalogJson } from './catalog.js'

const GOLDEN_PATH = join(
  import.meta.dirname,
  '../../../..',
  'rulesEngine/src/test/java/engine/catalog/catalog.golden.json',
)
const available = existsSync(GOLDEN_PATH)

describe.skipIf(!available)('catalog types vs the engine golden catalog', () => {
  const golden = available ? (JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as CatalogJson) : undefined

  it('is at least the schemaVersion this client was written against (79)', () => {
    expect(golden!.schemaVersion).toBeGreaterThanOrEqual(79)
  })

  it('every Leadership card effect kind is one LeadershipCardEffectKind names', () => {
    const known = new Set<string>(LEADERSHIP_CARD_EFFECT_KINDS)
    const kinds = new Set(golden!.leadershipCards.flatMap((c) => c.effects.map((e) => e.kind as string)))
    expect([...kinds].filter((k) => !known.has(k)).sort()).toEqual([])
  })

  it('every Event card effect kind is one EventCardEffectKind names', () => {
    const known = new Set<string>(EVENT_CARD_EFFECT_KINDS)
    const kinds = new Set(golden!.eventCards.flatMap((c) => (c.effects ?? []).map((e) => e.kind as string)))
    expect([...kinds].filter((k) => !known.has(k)).sort()).toEqual([])
  })

  it('every Event card says which ruleset it belongs to, and Brood War brings 7 of its own', () => {
    const availability = golden!.eventCards.map((c) => c.availability)
    expect(availability.every((a) => a === 'BOTH' || a === 'BROOD_WAR_ONLY')).toBe(true)
    expect(availability.filter((a) => a === 'BROOD_WAR_ONLY')).toHaveLength(7)
  })

  it('carries the Brood War Event-deck removal counts beside the base-game ones', () => {
    expect(golden!.broodWarEventDeckRemovalCounts?.length).toBe(golden!.eventDeckRemovalCounts.length)
  })
})
