// Human labels for wire ids — the one place an id becomes prose. All functions accept
// an optional CatalogIndex and degrade to raw ids without it (or on a catalog miss).

import type {
  BaseId,
  GuardTokenId,
  InstallationId,
  LeadershipCardId,
  OrderId,
  ResourceCardId,
  RouteEndpoint,
  RouteId,
  TransportId,
  UnitId,
} from '../model/ids.js'
import type { ScenarioItem } from '../model/enums.js'
import type { NavigationRoute } from '../model/view.js'
import type { Cost } from '../model/catalog.js'
import type { CatalogIndex } from '../catalogIndex.js'

/**
 * `Marine #3`, or `Marine #3 a2` when the caller can say which area the unit is standing in.
 *
 * The area suffix follows the board's own house style for an area — `a0`/`a1`/… , the same form
 * `buildPlanetBlock` prints per area line and `labelResourceCard` uses (`Char/a1 (MINERAL)`) — so
 * a unit named in a menu and the same unit read off the board screen agree on sight.
 *
 * `areaIndex` is the unit's CURRENT area, resolved from the unit's own state in the view
 * (`labels.ts`'s `unitAreaIndex`), never from the command being labelled: `MoveUnit.destAreaIndex`
 * is where it is going, and printing that as if it were where it is would be worse than printing
 * nothing. Absent when the view has no entry for the unit — the suffix then disappears cleanly
 * rather than printing a hole.
 */
export function labelUnit(id: UnitId, catalog?: CatalogIndex, areaIndex?: number): string {
  const name = catalog ? catalog.unitName(id.type) : id.type
  const where = areaIndex === undefined || areaIndex === null ? '' : ` a${areaIndex}`
  return `${name} #${id.index}${where}`
}

export function labelOrder(id: OrderId): string {
  const special = id.special ? 'special ' : ''
  return `${special}${id.type} order[${id.index}] of ${id.owner}`
}

export function labelBase(id: BaseId): string {
  return `base #${id.index} of ${id.owner}`
}

export function labelTransport(id: TransportId): string {
  return `transport #${id.index} of ${id.owner}`
}

// ── Brood War ids ────────────────────────────────────────────────────────────

/** `Cerebrate #0 of overmind` — catalog-resolved printed name, raw type key on a miss, the same
 *  degrade rule {@link labelUnit} follows. */
export function labelInstallation(id: InstallationId, catalog?: CatalogIndex): string {
  const name = catalog?.installation(id.type)?.printedName ?? id.type
  return `${name} #${id.index} of ${id.owner}`
}

export function labelGuardToken(id: GuardTokenId): string {
  return `guard token #${id.index} of ${id.owner}`
}

/**
 * `Leadership card ALDARIS I/1`, or the printed name when a catalog is at hand.
 *
 * The id IS the printed position (`LEAD-BW-010`: Leadership cards are per-faction and never
 * shuffled), so unlike a `CardId` it stays meaningful with no catalog — which matters, because a
 * rejection can reach a formatter with none attached.
 */
export function labelLeadershipCard(id: LeadershipCardId | undefined, catalog?: CatalogIndex): string {
  if (!id) return 'that Leadership card'
  const position = `${id.faction} ${id.stage}/${id.index}`
  const name = catalog?.leadershipCardName(id)
  return name ? `${name} (${position})` : `Leadership card ${position}`
}

export function labelEndpoint(e: RouteEndpoint, catalog?: CatalogIndex): string {
  const planet = catalog ? catalog.planetName(e.planet) : e.planet
  return `${planet}/${e.side}`
}

/** `r4 (char ↔ tarsonis)` when the route is found among `routes`, else `r4`. A z-axis route names
 *  which planet holds which end: `z-axis r9 (major char ↔ minor aiur)`. */
export function labelRoute(
  id: RouteId,
  routes?: readonly NavigationRoute[],
  catalog?: CatalogIndex,
): string {
  const route = routes?.find((r) => r.id === id)
  if (!route) return `r${id}`
  const pn = (p: string) => (catalog ? catalog.planetName(p) : p)
  if (route['@kind'] === 'ZAxisRoute') {
    return `z-axis r${id} (major ${pn(route.majorEnd.planet)} ↔ minor ${pn(route.minorEnd.planet)})`
  }
  return `r${id} (${pn(route.a.planet)} ↔ ${pn(route.b.planet)})`
}

export function labelResourceCard(id: ResourceCardId, catalog?: CatalogIndex): string {
  if (id['@kind'] === 'PermanentResourceId') {
    const type = catalog?.permanentResource(id.index)?.type
    return `permanent #${id.index} of ${id.owner}${type ? ` (${type})` : ''}`
  }
  const def = catalog?.resourceDef(id.planet, id.areaIndex)
  const planet = catalog ? catalog.planetName(id.planet) : id.planet
  return `${planet}/a${id.areaIndex}${def ? ` (${def.type})` : ''}`
}

export function labelCard(id: number, catalog?: CatalogIndex): string {
  return catalog ? catalog.cardName(id) : `#${id}`
}

export function labelEventCard(id: number, catalog?: CatalogIndex): string {
  return catalog ? catalog.eventCardName(id) : `event card #${id}`
}

export function labelCost(cost: Cost): string {
  const parts: string[] = []
  if (cost.mineral) parts.push(`${cost.mineral} mineral`)
  if (cost.gas) parts.push(`${cost.gas} gas`)
  return parts.length ? parts.join(' + ') : 'free'
}

/**
 * `Ability.GrantsBattleWideBonus` (M11.1, Flawless Defense/Attack Plan), read defensively.
 * `Frame.BattleFrame.battleWideBonus`'s value type is `unknown` on the wire — the ability is
 * catalog-internal and the exported JSON shape isn't independently pinned by the wire
 * manifest — but the engine source (`engine.catalog.Ability.GrantsBattleWideBonus(int
 * attackBonus, int healthBonus)`) confirms the field names, and the server's outbound codec
 * tags every embedded sealed value with `@kind` (see rulesEngine api-reference.md §9.4's
 * server-vs-standalone-exporter note). Falls back to raw JSON on an unrecognized shape
 * rather than guessing — shared by `format/event.ts` (`BattleWideBonusGranted`) and
 * `format/battle.ts` (the persistent `BattleFrame.battleWideBonus` map) so the two never
 * drift apart on wording.
 */
export function describeBattleWideBonus(bonus: unknown): string {
  if (bonus && typeof bonus === 'object') {
    const b = bonus as { attackBonus?: number; healthBonus?: number }
    const parts: string[] = []
    if (b.attackBonus) parts.push(`+${b.attackBonus} attack`)
    if (b.healthBonus) parts.push(`+${b.healthBonus} health`)
    if (parts.length > 0) return parts.join(', ')
  }
  // ⚠ Not `JSON.stringify` alone: it returns the VALUE `undefined` for a missing bonus, which
  // interpolates into a line reading "gains undefined". A bonus of 0/0 is also a real (if inert)
  // shape the engine can send. Say "no bonus" for both rather than printing a hole.
  return bonus === undefined || bonus === null ? 'no bonus' : (JSON.stringify(bonus) ?? 'no bonus')
}

const SCENARIO_ITEM: Record<ScenarioItem, string> = {
  URAJ_CRYSTAL: 'Uraj crystal',
  KHALIS_CRYSTAL: 'Khalis crystal',
  PSI_EMITTER: 'Psi Emitter',
}

export function labelScenarioItem(item: string | undefined): string {
  return SCENARIO_ITEM[item as ScenarioItem] ?? item ?? '?'
}
