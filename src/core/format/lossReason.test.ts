import { describe, expect, it } from 'vitest'
import type { CatalogIndex } from '../catalogIndex.js'
import type { RedactedEvent } from '../model/events.js'
import type { UnitLossCause } from '../model/view.js'
import { formatEvent } from './event.js'
import { lossReason } from './lossReason.js'

const unit = (owner: string, type: string) => ({ owner, type, index: 0 })
const vulture = unit('raynor', 'Vulture')
const zergling = unit('kerrigan', 'Zergling')
const catalog = {
  unitName: (id: string) => id,
  cardName: (id: number) => (id === 7 ? 'Spider Mines' : `card ${id}`),
} as unknown as CatalogIndex

const HIT: UnitLossCause = {
  '@kind': 'SkirmishHit',
  skirmishIndex: 0,
  by: vulture,
  attack: 10,
  health: 7,
  insteadOf: null,
}

describe('lossReason', () => {
  it.each<[UnitLossCause, string]>([
    [HIT, 'by Vulture (10 attack against 7 health)'],
    [
      { ...HIT, insteadOf: unit('kerrigan', 'Mutalisk') },
      "instead of Mutalisk, which Vulture can't hit (10 attack against 7 health)",
    ],
    [
      { '@kind': 'SplashDamage', by: 'raynor', card: 7 },
      'by splash damage from Spider Mines',
    ],
    [{ '@kind': 'SplashDamage', by: 'raynor', card: null }, 'by splash damage from Nuke'],
    [{ '@kind': 'CardEffect', by: 'raynor', card: 7, unit: null }, 'by Spider Mines'],
    [{ '@kind': 'CardEffect', by: 'raynor', card: null, unit: vulture }, "by Vulture's ability"],
    [{ '@kind': 'CardEffect', by: 'kerrigan', card: null, unit: zergling }, 'by its own ability'],
    [{ '@kind': 'CardEffect', by: 'raynor', card: null, unit: null }, "by raynor's card"],
    [{ '@kind': 'CouldNotLeave', obstacle: 'NO_AREA' }, 'with no area to go to'],
    [
      { '@kind': 'CouldNotLeave', obstacle: 'AREA_FULL' },
      'with no room in the area it had to go to',
    ],
    [
      { '@kind': 'CouldNotLeave', obstacle: 'AREA_RESTRICTED' },
      "because it can't enter the area it had to go to",
    ],
    [{ '@kind': 'OverUnitLimit' }, "because it was over the area's unit limit"],
    [{ '@kind': 'GivenUp', forNewUnits: false }, 'by its owner'],
    [{ '@kind': 'GivenUp', forNewUnits: true }, 'by its owner, for a new unit'],
  ])('puts %j into words', (cause, words) => {
    expect(lossReason(cause, { catalog, unit: zergling })).toBe(words)
  })

  it('leaves the numbers out where they are shown anyway', () => {
    expect(lossReason(HIT, { catalog, values: false })).toBe('by Vulture')
  })

  it('has nothing to say about a reason that is missing or unknown', () => {
    expect(lossReason(undefined)).toBeNull()
    expect(lossReason({ '@kind': 'Eaten' } as unknown as UnitLossCause)).toBeNull()
  })
})

describe('the log line of a destroyed unit', () => {
  const destroyed = (cause?: UnitLossCause) =>
    ({ '@kind': 'UnitDestroyed', player: 'kerrigan', unit: zergling, cause }) as RedactedEvent

  it('says why', () => {
    expect(formatEvent(destroyed(HIT), { viewer: 'kerrigan', catalog })).toBe(
      'Zergling #0 (you) was destroyed by Vulture (10 attack against 7 health)',
    )
  })

  it('stays as it was without a reason', () => {
    expect(formatEvent(destroyed(), { viewer: null, catalog })).toBe(
      'Zergling #0 (kerrigan) was destroyed',
    )
  })
})
