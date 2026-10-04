// Board overview screen (plan §8.3): one block per placed planet, galaxy-ordered by id.

import type { CatalogIndex } from '../catalogIndex.js'
import type { NavigationRoute, PlayerView, Unit } from '../model/view.js'
import { indexView } from './viewIndex.js'
import type { ViewIndex } from './viewIndex.js'

export function planetName(catalog: CatalogIndex | undefined, id: string): string {
  return catalog ? catalog.planetName(id) : id
}

function headerLine(name: string, areaCount: number): string {
  const label = `${name} (${areaCount} area${areaCount === 1 ? '' : 's'}) `
  const dashes = '─'.repeat(Math.max(3, 78 - label.length))
  return label + dashes
}

function depletionSuffix(d: string | undefined): string {
  if (!d || d === 'NONE') return ''
  return d === 'FULLY_DEPLETED' ? '  DEPLETED' : '  PARTIALLY DEPLETED'
}

function unitsDesc(units: Unit[] | undefined, catalog: CatalogIndex | undefined): string {
  if (!units || units.length === 0) return '—'
  const counts = new Map<string, number>()
  for (const u of units) {
    const name = catalog ? catalog.unitName(u.id.type) : u.id.type
    const key = `${name}(${u.id.owner})`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()].map(([key, count]) => `${count}×${key}`).join(', ')
}

function routeLine(route: NavigationRoute, fromPlanet: string, index: ViewIndex, catalog: CatalogIndex | undefined): string {
  const isZAxis = route['@kind'] === 'ZAxisRoute'
  const [a, b] = isZAxis ? [route.majorEnd, route.minorEnd] : [route.a, route.b]
  const other = a.planet === fromPlanet ? b : a
  const transports = index.transportsByRoute.get(route.id) ?? []
  const transportSuffix =
    transports.length > 0 ? `, transport:${[...new Set(transports.map((t) => t.id.owner))].join(',')}` : ''
  const arrow = isZAxis ? '⇅ z-axis →' : '→'
  // A z-axis route says which end sits on which planet (#29): the major end carries the transport.
  const ends = isZAxis ? `, ${a.planet === fromPlanet ? 'major end here' : 'minor end here'}` : ''
  return `${arrow} ${planetName(catalog, other.planet)} (r${route.id}${ends}${transportSuffix})`
}

/** The per-planet board block (header, orders, per-area line, routes) — reused by `planet.ts`. */
export function buildPlanetBlock(planetId: string, index: ViewIndex, catalog?: CatalogIndex): string[] {
  const planet = index.placedPlanets.find((p) => p.id === planetId)
  const def = catalog?.planet(planetId)
  const areaCount = def?.areas.length ?? planet?.depletion.length ?? 0
  const lines: string[] = [headerLine(planetName(catalog, planetId), areaCount)]

  const orders = index.orderStacks.get(planetId) ?? []
  lines.push(`  orders: ${orders.length > 0 ? orders.map((o) => `[${o.owner}]`).join('') : '(none)'}`)

  for (let areaIndex = 0; areaIndex < areaCount; areaIndex++) {
    const area = def?.areas[areaIndex]
    const limit = area?.unitLimit ?? '?'
    const resourceDef = catalog?.resourceDef(planetId, areaIndex)
    const cards = index.resourceCardsByPlanet.get(planetId) ?? []
    const card = cards.find((c) => c.id.areaIndex === areaIndex)
    const resourceDesc = card
      ? `${resourceDef ? resourceDef.type.toLowerCase() : 'resource'}${resourceDef ? `(${resourceDef.capacity})` : ''} owner:${card.owner ?? '—'}`
      : '—'
    const depl = depletionSuffix(planet?.depletion[areaIndex])
    const areaUnits = index.unitsByPlanetArea.get(`${planetId}|${areaIndex}`)
    const bases = (index.basesByPlanet.get(planetId) ?? []).filter((b) => b.areaIndex === areaIndex)
    const baseMarker = bases.length > 0 ? `  BASE(${bases.map((b) => b.id.owner).join(',')})` : ''
    lines.push(
      `  a${areaIndex}  limit ${limit} · ${resourceDesc}${depl}` +
        `       units: ${unitsDesc(areaUnits, catalog)}${baseMarker}`,
    )
  }

  const routes = index.routesByPlanet.get(planetId) ?? []
  lines.push(
    `  routes: ${routes.length > 0 ? routes.map((r) => routeLine(r, planetId, index, catalog)).join(' · ') : '(none)'}`,
  )

  return lines
}

export function buildBoard(view: PlayerView, catalog?: CatalogIndex): string[] {
  const index = indexView(view)
  const lines: string[] = []

  const planetIds = index.placedPlanets.map((p) => p.id).sort((a, b) => a.localeCompare(b))
  for (const planetId of planetIds) {
    lines.push(...buildPlanetBlock(planetId, index, catalog))
    lines.push('')
  }

  if (index.planetsInHand.size > 0) {
    for (const [player, planets] of index.planetsInHand) {
      lines.push(`in hand: ${player}: ${planets.map((p) => planetName(catalog, p)).join(', ')}`)
    }
    lines.push('')
  }

  const conquest = [...index.players.values()]
    .map((p) => `${p.id} ${p.conquestPoints}`)
    .join(' · ')
  lines.push(`event deck: ${eventDeckLabel(view)} · conquest: ${conquest}`)

  return lines
}

/** The Event deck's size, plus its top card's printed stage when the engine reports one
 *  (`REGR-BW-107`: a new stage on top is what makes the next Regrouping's Leadership choice due). */
export function eventDeckLabel(view: PlayerView): string {
  const stage = view.eventDeckTopStage
  return stage ? `${view.eventDeckSize} (Stage ${stage})` : `${view.eventDeckSize}`
}
