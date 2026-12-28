// Player summary screen (plan §8.5): faction/race, conquest points, worker pool, building
// levels, module counts, hand (own vs. size-only for others), discard pile, technologies,
// drawn-event-card count, ELIMINATED banner.

import type { CatalogIndex } from '../catalogIndex.js'
import { FACTION_RACE } from '../model/enums.js'
import type { BuildingType } from '../model/enums.js'
import { asMap, mapGet } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { scenarioOf, teammateOf } from '../model/scenarios.js'
import { labelCard, labelResourceCard } from './idLabels.js'

/** All three building tracks, always shown so "one level at a time" is visible even before
 *  `BuildingLevelSkipped` ever explains it — `Player.buildingLevels` is a sparse map (a
 *  track absent means level 0), so this defaults every track rather than only listing
 *  purchased ones. */
const BUILDING_TRACKS: BuildingType[] = ['FIRST', 'SECOND', 'THIRD']

export function buildPlayer(playerId: string, view: PlayerView, catalog?: CatalogIndex): string[] {
  const player = asMap(view.state.players).get(playerId)
  if (!player) return [`no such player: ${playerId}`]

  const lines: string[] = []
  const race = FACTION_RACE[player.faction]
  lines.push(`${playerId} — ${player.faction} (${race})`)
  lines.push(`conquest points: ${player.conquestPoints}`)
  const teammate = teammateOf(view, playerId)
  if (teammate) lines.push(`team: with ${teammate}${scenarioOf(view) ? '' : ', conquest points count together'}`)

  const working = player.workerPool.working.map((e) => `${e.value} on ${labelResourceCard(e.key, catalog)}`)
  lines.push(
    `workers: available ${player.workerPool.available} · unavailable ${player.workerPool.unavailable}` +
      (working.length > 0 ? ` · working: ${working.join(', ')}` : ''),
  )

  const levelOf = (track: BuildingType) => player.buildingLevels.find((e) => e.key === track)?.value ?? 0
  lines.push(`buildings: ${BUILDING_TRACKS.map((t) => `${t} ${levelOf(t)}`).join(' · ')}`)

  // `modules: 2/5` is a DISPLAY against the Faction Sheet's module-space cap, not a gate — the
  // server, not this line, decides whether a module purchase is still legal. The cap moved from
  // per-race to per-FACTION at catalog schemaVersion 65, because a Brood War Leadership card can
  // change it for one faction of a race and not the other.
  const moduleTotal = player.moduleCounts.reduce((sum, e) => sum + e.value, 0)
  const moduleLimit = catalog?.moduleSpaceLimit(player.faction)
  const moduleDetail =
    player.moduleCounts.length > 0 ? player.moduleCounts.map((e) => `${e.key} ×${e.value}`).join(', ') : '(none)'
  lines.push(`modules: ${moduleTotal}${moduleLimit !== undefined ? `/${moduleLimit}` : ''} — ${moduleDetail}`)

  // Special-order tokens placed this round would belong here too, but `RedactedOrder`
  // exposes only `owner` (never `special`/`type`) for any viewer, including the order's own
  // owner — it isn't cleanly derivable from `orderStacks`, so it's skipped rather than
  // client-side-tallied (doc 04 §4.1).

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

  // `Player.technologyDeck` is owner-only (redacted to empty for every other viewer, the
  // same treatment as `hand`/`combatCardDrawPile`) — the actual designs for yourself,
  // `technologyDeckSizes`' opaque count for anyone else.
  if (view.player === playerId) {
    lines.push(
      player.technologyDeck.length > 0
        ? `technology deck: ${player.technologyDeck.map((c) => labelCard(c, catalog)).join(', ')}`
        : 'technology deck: (empty)',
    )
  } else {
    const size = mapGet(view.technologyDeckSizes, playerId) ?? player.technologyDeck.length
    lines.push(`technology deck: ${size} card(s)`)
  }

  const drawnCount = mapGet(view.drawnEventCardCounts, playerId)
  if (drawnCount !== undefined) lines.push(`drawn event cards: ${drawnCount}`)

  if (view.state.forfeited?.includes(playerId)) lines.push('FORFEITED')
  else if (player.eliminated) lines.push('ELIMINATED')

  return lines
}
