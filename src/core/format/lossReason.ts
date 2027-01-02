// Why a unit was destroyed (the engine's `UnitLossCause`), as the words that follow "destroyed".

import type { CatalogIndex } from '../catalogIndex.js'
import type { PlayerId, UnitId } from '../model/ids.js'
import type { UnitLossCause } from '../model/view.js'
import { labelCard } from './idLabels.js'

const OBSTACLE: Record<string, string> = {
  NO_AREA: 'with no area to go to',
  AREA_FULL: 'with no room in the area it had to go to',
  AREA_RESTRICTED: "because it can't enter the area it had to go to",
}

const sameUnit = (a: UnitId, b: UnitId | undefined): boolean =>
  b !== undefined && a.owner === b.owner && a.type === b.type && a.index === b.index

/**
 * Null when there is nothing to say: a server from before the engine gave reasons sends none, and a
 * newer one may send a kind this client doesn't know.
 */
export function lossReason(
  cause: UnitLossCause | null | undefined,
  {
    catalog,
    unit,
    values = true,
    whose = (id) => `${id}'s`,
  }: {
    catalog?: CatalogIndex
    /** The unit that was lost, so that its own ability isn't named like another's. */
    unit?: UnitId
    /** Whether to spell out attack and health; off where they stand beside it anyway. */
    values?: boolean
    /** 'your' or "player2's". */
    whose?: (id: PlayerId) => string
  } = {},
): string | null {
  const name = (id: UnitId) => catalog?.unitName(id.type) ?? id.type
  switch (cause?.['@kind']) {
    case 'SkirmishHit': {
      const numbers = `${cause.attack} attack against ${cause.health} health`
      return cause.insteadOf
        ? `instead of ${name(cause.insteadOf)}, which ${name(cause.by)} can't hit${values ? ` (${numbers})` : ''}`
        : `by ${name(cause.by)}${values ? ` (${numbers})` : ''}`
    }
    case 'SplashDamage':
      // Only Nuke's extra casualties come without a card.
      return `by splash damage from ${cause.card === null ? 'Nuke' : labelCard(cause.card, catalog)}`
    case 'CardEffect':
      if (cause.card !== null) return `by ${labelCard(cause.card, catalog)}`
      if (cause.unit === null) return `by ${whose(cause.by)} card`
      return sameUnit(cause.unit, unit) ? 'by its own ability' : `by ${name(cause.unit)}'s ability`
    case 'CouldNotLeave':
      return OBSTACLE[cause.obstacle] ?? null
    case 'OverUnitLimit':
      return "because it was over the area's unit limit"
    case 'GivenUp':
      return cause.forNewUnits ? 'by its owner, for a new unit' : 'by its owner'
    default:
      return null
  }
}
