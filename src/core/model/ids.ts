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

/**
 * `engine.state.LeadershipCardId` (BW3.2). A Leadership card is identified by its own printed
 * coordinates — faction, stage, and index within that faction's stage — never by a global number,
 * because the physical cards are dealt per faction. Three components, so no scalar unwrap.
 */
export interface LeadershipCardId {
  faction: Faction
  stage: Stage
  index: number
}

/** `engine.state.GuardTokenId` (BW6) — one of the shared 12-token supply, owned once placed. */
export interface GuardTokenId {
  owner: PlayerId
  index: number
}

/**
 * `engine.state.InstallationId` (BW4). `type` is an `InstallationDefId`, itself a single-component
 * id record and therefore scalar-unwrapped to its bare `key` string by the server codec.
 */
export interface InstallationId {
  owner: PlayerId
  type: InstallationDefId
  index: number
}

/** `engine.catalog.InstallationDefId` — scalar-unwrapped (single `String` component). */
export type InstallationDefId = string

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
