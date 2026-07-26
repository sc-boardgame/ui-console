// Research order screen (iteration 5 doc 04 §4.4, new `ScreenKey`/screen: `research`). The
// open `ResearchFrame`'s planet, its step cursor as a 3-step ladder (mirroring `setup.ts`'s
// ladder), whether the order is special, `purchasedCombatDeckCards` when non-empty, and the
// purchasable technologies grouped by `techName` with cost/copy-count/outcome.

import type { CatalogIndex } from '../catalogIndex.js'
import type { ResearchStep } from '../model/enums.js'
import { mapGet } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { findFrame } from '../model/view.js'
import { planetName } from './board.js'
import { labelCard, labelCost } from './idLabels.js'

/** All three `ResearchStep` values, in ladder order — `SPECIAL_CAPABILITY` only an actual
 *  special order ever reaches, but the ladder always shows all three (mirrors `setup.ts`). */
const RESEARCH_STEPS: ResearchStep[] = ['COMBAT_CARDS', 'TECHNOLOGY', 'SPECIAL_CAPABILITY']

export function buildResearch(view: PlayerView, catalog?: CatalogIndex): string[] {
  const frame = findFrame(view, 'ResearchFrame')
  if (!frame) return ['no research order is open']

  const lines: string[] = []
  const specialTag = frame.order.special ? ' (special)' : ''
  lines.push(`research on ${planetName(catalog, frame.planet)}${specialTag} — ${frame.order.owner}`)

  lines.push('step:')
  for (const step of RESEARCH_STEPS) {
    lines.push(`  ${step === frame.step ? '▸' : ' '} ${step}`)
  }

  // RCH-BG-060's "must be announced" makes a purchase's card identities public for every
  // viewer (the same treatment `TechnologyPurchased` gets) — not owner-gated.
  if (frame.purchasedCombatDeckCards.length > 0) {
    lines.push(
      `purchased this order → combat deck: ${frame.purchasedCombatDeckCards.map((c) => labelCard(c, catalog)).join(', ')}`,
    )
  }

  lines.push(...technologyDeckLines(view, frame.order.owner, catalog))

  return lines
}

function technologyDeckLines(view: PlayerView, owner: string, catalog?: CatalogIndex): string[] {
  const player = mapGet(view.state.players, owner)
  if (!player) return []

  // `Player.technologyDeck` is owner-only (redacted to empty for every other viewer, the
  // same treatment as `hand`/`combatCardDrawPile`) — branch on it being non-empty, not on
  // comparing `owner` to `view.player`; a genuinely-empty deck and a redacted one both read
  // as "nothing to list" here and fall back to the opaque `technologyDeckSizes` count.
  if (catalog && player.technologyDeck.length > 0) {
    const names = catalog.techNamesInDeck(player.technologyDeck)
    if (names.length > 0) {
      const lines = ['purchasable technologies:']
      for (const techName of names) {
        const ids = player.technologyDeck.filter((id) => {
          const d = catalog.card(id)
          return d?.kind === 'TechnologyCard' && d.techName === techName
        })
        const def = catalog.card(ids[0]!)
        if (!def || def.kind !== 'TechnologyCard') continue
        lines.push(`  ${techName} ×${ids.length} — cost ${labelCost(def.cost)} — outcome ${def.outcome.kind}`)
      }
      if (lines.length > 1) return lines
    }
  }

  const size = mapGet(view.technologyDeckSizes, owner)
  return [`technology deck: ${size !== undefined ? `${size} card(s)` : `${player.technologyDeck.length} card(s)`}`]
}
