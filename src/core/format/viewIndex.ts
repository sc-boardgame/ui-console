// Derived indexes over a PlayerView — screens read these instead of re-scanning the raw
// state's `{key,value}[]` wire maps themselves. Pure, no catalog lookups (that's idLabels/
// catalogIndex's job); this module only regroups what's already on the view.

import { asMap, entryPairs } from '../model/ids.js'
import type { PlanetId, PlayerId, RouteId } from '../model/ids.js'
import type {
  BaseEntity,
  EventCardState,
  NavigationRoute,
  Planet,
  Player,
  PlayerView,
  RedactedOrder,
  ResourceCard,
  Transport,
  Unit,
} from '../model/view.js'
import { unitArea } from '../model/view.js'

export interface ViewIndex {
  players: Map<string, Player>
  /** Planets that have been placed on the galaxy (`inPlayerHand == null`). */
  placedPlanets: Planet[]
  /** Drawn-but-unplaced planets, grouped by whose hand they're in. */
  planetsInHand: Map<PlayerId, PlanetId[]>
  /** Units grouped by `${planet}|${areaIndex}`. */
  unitsByPlanetArea: Map<string, Unit[]>
  basesByPlanet: Map<PlanetId, BaseEntity[]>
  transportsByRoute: Map<RouteId, Transport[]>
  routes: NavigationRoute[]
  /** Every route touching a planet at either endpoint. */
  routesByPlanet: Map<PlanetId, NavigationRoute[]>
  resourceCardsByPlanet: Map<PlanetId, ResourceCard[]>
  orderStacks: Map<PlanetId, RedactedOrder[]>
  /** Event cards grouped by `EventCardLocation['@kind']`. */
  eventCardsByLocationKind: Map<string, EventCardState[]>
}

function pushInto<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

export function indexView(view: PlayerView): ViewIndex {
  const state = view.state

  const players = asMap(state.players)

  const planets = entryPairs(state.planets).map(([, planet]) => planet)
  const placedPlanets = planets.filter((p) => p.inPlayerHand == null)

  const planetsInHand = new Map<PlayerId, PlanetId[]>()
  for (const planet of planets) {
    if (planet.inPlayerHand != null) pushInto(planetsInHand, planet.inPlayerHand, planet.id)
  }

  const unitsByPlanetArea = new Map<string, Unit[]>()
  for (const [, unit] of entryPairs(state.units)) {
    // Brood War: a unit held off-board on a Leadership card has no planet/area at all, so it is
    // simply absent from this index rather than filed under a made-up key. Callers that need to
    // show card-held units read `Player.leadershipCardsInPlayArea` and the units' own locations.
    const area = unitArea(unit)
    if (!area) continue
    pushInto(unitsByPlanetArea, `${area.planet}|${area.areaIndex}`, unit)
  }

  const basesByPlanet = new Map<PlanetId, BaseEntity[]>()
  for (const [, base] of entryPairs(state.bases)) {
    pushInto(basesByPlanet, base.planet, base)
  }

  const routes = entryPairs(state.routes).map(([, route]) => route)

  const transportsByRoute = new Map<RouteId, Transport[]>()
  for (const [, transport] of entryPairs(state.transports)) {
    pushInto(transportsByRoute, transport.route, transport)
  }

  const routesByPlanet = new Map<PlanetId, NavigationRoute[]>()
  for (const route of routes) {
    const [a, b] = route['@kind'] === 'NormalRoute' ? [route.a, route.b] : [route.majorEnd, route.minorEnd]
    pushInto(routesByPlanet, a.planet, route)
    pushInto(routesByPlanet, b.planet, route)
  }

  const resourceCardsByPlanet = new Map<PlanetId, ResourceCard[]>()
  for (const [, card] of entryPairs(state.resourceCards)) {
    pushInto(resourceCardsByPlanet, card.id.planet, card)
  }

  const orderStacks = asMap(view.orderStacks)

  const eventCardsByLocationKind = new Map<string, EventCardState[]>()
  for (const [, card] of entryPairs(state.eventCards)) {
    pushInto(eventCardsByLocationKind, card.location['@kind'], card)
  }

  return {
    players,
    placedPlanets,
    planetsInHand,
    unitsByPlanetArea,
    basesByPlanet,
    transportsByRoute,
    routes,
    routesByPlanet,
    resourceCardsByPlanet,
    orderStacks,
    eventCardsByLocationKind,
  }
}
