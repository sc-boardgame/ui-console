// Player summary screen (plan §8.5): faction/race, conquest points, worker pool, building
// levels, module counts, hand (own vs. size-only for others), discard pile, technologies,
// drawn-event-card count, ELIMINATED banner.

import type { CatalogIndex } from '../catalogIndex.js'
import { FACTION_RACE } from '../model/enums.js'
import { asMap, mapGet } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { labelCard, labelResourceCard } from './idLabels.js'

export function buildPlayer(playerId: string, view: PlayerView, catalog?: CatalogIndex): string[] {
  const player = asMap(view.state.players).get(playerId)
  if (!player) return [`no such player: ${playerId}`]

  const lines: string[] = []
  const race = FACTION_RACE[player.faction]
  lines.push(`${playerId} — ${player.faction} (${race})`)
  lines.push(`conquest points: ${player.conquestPoints}`)

  const working = player.workerPool.working.map((e) => `${e.value} on ${labelResourceCard(e.key, catalog)}`)
  lines.push(
    `workers: available ${player.workerPool.available} · unavailable ${player.workerPool.unavailable}` +
      (working.length > 0 ? ` · working: ${working.join(', ')}` : ''),
  )

  lines.push(
    player.buildingLevels.length > 0
      ? `buildings: ${player.buildingLevels.map((e) => `${e.key} L${e.value}`).join(', ')}`
      : 'buildings: (none)',
  )
  lines.push(
    player.moduleCounts.length > 0
      ? `modules: ${player.moduleCounts.map((e) => `${e.key} ×${e.value}`).join(', ')}`
      : 'modules: (none)',
  )

  if (view.player === playerId) {
    lines.push(
      player.hand.length > 0 ? `hand: ${player.hand.map((c) => labelCard(c, catalog)).join(', ')}` : 'hand: (empty)',
    )
  } else {
    const size = mapGet(view.handSizes, playerId) ?? player.hand.length
    lines.push(`hand: ${size} card(s)`)
  }

  lines.push(
    player.discardPile.length > 0
      ? `discard pile: ${player.discardPile.map((c) => labelCard(c, catalog)).join(', ')}`
      : 'discard pile: (empty)',
  )
  lines.push(
    player.playAreaTechnologies.length > 0
      ? `technologies: ${player.playAreaTechnologies.map((c) => labelCard(c, catalog)).join(', ')}`
      : 'technologies: (none)',
  )

  const drawnCount = mapGet(view.drawnEventCardCounts, playerId)
  if (drawnCount !== undefined) lines.push(`drawn event cards: ${drawnCount}`)

  if (player.eliminated) lines.push('ELIMINATED')

  return lines
}
