// Planet detail screen (plan §8.4): the board block for one planet, plus connector sides,
// per-area conquest values + unit limits, and full resource-card details.

import type { CatalogIndex } from '../catalogIndex.js'
import type { Side } from '../model/enums.js'
import type { PlayerView } from '../model/view.js'
import { buildPlanetBlock } from './board.js'
import { indexView } from './viewIndex.js'

const ALL_SIDES: Side[] = ['NORTH', 'EAST', 'SOUTH', 'WEST']

export function buildPlanetDetail(planetId: string, view: PlayerView, catalog?: CatalogIndex): string[] {
  const index = indexView(view)
  const lines = buildPlanetBlock(planetId, index, catalog)

  const def = catalog?.planet(planetId)
  // Degrade gracefully without a catalog entry: assume every side could carry a connector.
  const printedSides = def?.connectorSides ?? ALL_SIDES
  const routes = index.routesByPlanet.get(planetId) ?? []
  const occupiedSides = new Set<Side>()
  for (const route of routes) {
    const endpoints = route['@kind'] === 'NormalRoute' ? [route.a, route.b] : [route.majorEnd, route.minorEnd]
    for (const e of endpoints) if (e.planet === planetId) occupiedSides.add(e.side)
  }

  lines.push('', 'connectors:')
  for (const side of printedSides) {
    lines.push(`  ${side}: ${occupiedSides.has(side) ? 'occupied' : 'free'}`)
  }

  if (def) {
    lines.push('', 'areas:')
    // One `AreaDefJson` per area since the Brood War catch-up — what used to be three parallel
    // index-aligned lists (`model/catalog.ts`'s header). `restriction`/`strategic` print only when
    // they say something: every base-game area is `ANY`/non-strategic, so an unconditional column
    // would be noise on the ruleset most games are played under.
    for (const [i, area] of def.areas.entries()) {
      const notes = [
        area.restriction !== 'ANY' ? area.restriction.toLowerCase().replace('_', ' ') : undefined,
        area.strategic ? 'strategic' : undefined,
      ].filter((n): n is string => n !== undefined)
      lines.push(
        `  a${i}  conquest ${area.conquestPoints} · unit limit ${area.unitLimit}` +
          (notes.length > 0 ? ` · ${notes.join(' · ')}` : ''),
      )
    }
  }

  const cards = [...(index.resourceCardsByPlanet.get(planetId) ?? [])].sort((a, b) => a.id.areaIndex - b.id.areaIndex)
  if (cards.length > 0) {
    lines.push('', 'resource cards:')
    for (const card of cards) {
      const cardDef = catalog?.resourceDef(planetId, card.id.areaIndex)
      const typeLabel = cardDef ? `${cardDef.type} (capacity ${cardDef.capacity})` : 'unknown type'
      lines.push(`  a${card.id.areaIndex}: ${typeLabel} — owner: ${card.owner ?? '—'}`)
    }
  }

  return lines
}
