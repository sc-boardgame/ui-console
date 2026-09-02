// Identifier wire shapes, per rulesEngine/docs/api-reference.md §8.6 and the server codec
// (server/docs/api-reference.md §4): single-scalar ids are bare scalars, composite ids are
// objects, the sealed ResourceCardId carries an `@kind` tag.

import type { Faction, OrderType, Side, Stage } from './enums.js'

export type PlayerId = string
export type PlanetId = string
export type RouteId = number
export type CardId = number
export type EventCardId = number

export interface UnitId {
  owner: PlayerId
  type: string
  index: number
}

export interface OrderId {
  owner: PlayerId
  type: OrderType
  special: boolean
  index: number
}

export interface BaseId {
  owner: PlayerId
  index: number
}

export interface TransportId {
  owner: PlayerId
  index: number
}

export interface RouteEndpoint {
  planet: PlanetId
  side: Side
}

export interface AreaResourceCardId {
  '@kind': 'AreaResourceCardId'
  planet: PlanetId
  areaIndex: number
}

export interface PermanentResourceId {
  '@kind': 'PermanentResourceId'
  owner: PlayerId
  index: number
}

export type ResourceCardId = AreaResourceCardId | PermanentResourceId

// ── Brood War ids ────────────────────────────────────────────────────────────

/** `engine.state.GuardTokenId` (`DEF-BW-040`) — one physical guard token. Same shape as
 *  {@link BaseId}: there is only one kind of guard token. */
export interface GuardTokenId {
  owner: PlayerId
  index: number
}

/** `engine.catalog.InstallationDefId` (`INST-BW-040`) — the catalog key for one installation TYPE
 *  (`infested_command_center`, `cerebrate_token`, `overmind_token`, `warp_gate_token`). A
 *  single-component record, so the codec unwraps it to a bare string, like `UnitDefId`. */
export type InstallationDefId = string

/** `engine.state.InstallationId` — one physical installation token on the board. Shaped like
 *  {@link UnitId}, not {@link BaseId}: `INST-BW-040` names four distinct types and one player can
 *  hold more than one at a time, so the type must be carried per token. */
export interface InstallationId {
  owner: PlayerId
  type: InstallationDefId
  index: number
}

/** `engine.catalog.LeadershipCardId` (`LEAD-BW-010`) — the PRINTED position, not an index into a
 *  shuffled pool: Leadership cards are per-faction and never randomized, so unlike {@link CardId}
 *  the id is `{faction, stage, index}` itself. */
export interface LeadershipCardId {
  faction: Faction
  stage: Stage
  index: number
}

/** `engine.command.CollateralDamageChoice` (`KEY-BW-240`) — a three-way choice with NO fields on
 *  any variant: an area holds at most one enemy base and one enemy installation and names exactly
 *  one Resource card, so the variant alone determines the target. */
export type CollateralDamageChoice =
  | { '@kind': 'DestroyBase' }
  | { '@kind': 'DestroyInstallation' }
  | { '@kind': 'DestroyAllWorkers' }

/** `engine.state.HeroRetaliationTarget` (`HERO-BW-030`, Gantrithor) — unlike
 *  {@link CollateralDamageChoice}, a planet can hold many enemy entities at once, so each variant
 *  names the concrete id it destroys. */
export type HeroRetaliationTarget =
  | { '@kind': 'DestroyUnit'; unit: UnitId }
  | { '@kind': 'DestroyBase'; base: BaseId }
  | { '@kind': 'DestroyInstallation'; installation: InstallationId }

/**
 * Stable string key for any wire id (scalar or composite object) — used to key Maps,
 * deduplicate menu levels, and compare ids structurally. Object keys are sorted so two
 * structurally equal ids always produce the same key.
 */
export function idKey(id: unknown): string {
  if (id === null || id === undefined) return String(id)
  if (typeof id !== 'object') return String(id)
  const obj = id as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return keys.map((k) => `${k}=${idKey(obj[k])}`).join('|')
}

/** One entry of a wire-encoded Map (server codec: `Map` → array of `{key, value}`). */
export interface MapEntry<K, V> {
  key: K
  value: V
}

/** Index wire map entries by `idKey(entry.key)`. */
export function asMap<K, V>(entries: readonly MapEntry<K, V>[] | undefined): Map<string, V> {
  const m = new Map<string, V>()
  for (const e of entries ?? []) m.set(idKey(e.key), e.value)
  return m
}

/** Wire map entries as `[key, value]` pairs (order preserved). */
export function entryPairs<K, V>(entries: readonly MapEntry<K, V>[] | undefined): [K, V][] {
  return (entries ?? []).map((e) => [e.key, e.value])
}

/** Look one key up in a wire-encoded map. */
export function mapGet<K, V>(
  entries: readonly MapEntry<K, V>[] | undefined,
  key: K,
): V | undefined {
  const wanted = idKey(key)
  for (const e of entries ?? []) if (idKey(e.key) === wanted) return e.value
  return undefined
}
