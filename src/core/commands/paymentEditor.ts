// Pure state machine for editing a construction payment (docs/agents/tasks/implementation.md
// §7.4.1). `legal-commands` only ever offers one canonical payment per candidate; this lets the
// TUI present the player's full resource-card + permanent-resource inventory and let them
// deviate. No legality is enforced here — the server's rejections are the authority.

import type { PaymentWire } from '../model/commands.js'
import { idKey } from '../model/ids.js'
import type { PermanentResourceId, ResourceCardId } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import type { Cost } from '../model/catalog.js'
import type { ResourceType } from '../model/enums.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelResourceCard } from '../format/idLabels.js'

export interface PaymentOption {
  id: ResourceCardId
  key: string
  label: string
  type?: ResourceType
  capacity?: number
  workersAlreadyOn: number
  depleted?: boolean
}

export interface PaymentState {
  options: PaymentOption[]
  amounts: Map<string, number>
  initial: Map<string, number>
}

/**
 * One selectable editor row: the card, how much it can still yield (capacity minus workers
 * already on it minus what this payment is assigning), and the current assignment.
 * e.g. `Halcyon/a2 (MINERAL) · 1/3 free · 1 already worked · paying 1`
 */
export function optionLine(option: PaymentOption, paying: number): string {
  const parts = [option.label]
  if (option.capacity !== undefined) {
    const free = Math.max(0, option.capacity - option.workersAlreadyOn - paying)
    parts.push(`${free}/${option.capacity} free`)
  }
  if (option.workersAlreadyOn > 0) parts.push(`${option.workersAlreadyOn} already worked`)
  if (option.depleted) parts.push('DEPLETED')
  parts.push(`paying ${paying}`)
  return parts.join(' · ')
}

/** The player's own area resource cards plus their two permanent resources, as spendable options. */
export function buildPaymentOptions(view: PlayerView, player: string, catalog?: CatalogIndex): PaymentOption[] {
  const options: PaymentOption[] = []

  const playerEntry = view.state.players.find((p) => p.key === player)
  const workingEntries = playerEntry?.value.workerPool.working ?? []
  const workingByKey = new Map<string, number>()
  for (const e of workingEntries) workingByKey.set(idKey(e.key), (workingByKey.get(idKey(e.key)) ?? 0) + e.value)

  for (const entry of view.state.resourceCards) {
    if (entry.value.owner !== player) continue
    const id = entry.key
    const key = idKey(id)
    const def = catalog?.resourceDef(id.planet, id.areaIndex)
    const planetEntry = view.state.planets.find((p) => p.key === id.planet)
    const depletion = planetEntry?.value.depletion[id.areaIndex]
    options.push({
      id,
      key,
      label: labelResourceCard(id, catalog),
      type: def?.type,
      capacity: def?.capacity,
      workersAlreadyOn: workingByKey.get(key) ?? 0,
      depleted: depletion === undefined ? undefined : depletion !== 'NONE',
    })
  }

  for (const index of [0, 1] as const) {
    const id: PermanentResourceId = { '@kind': 'PermanentResourceId', owner: player, index }
    const key = idKey(id)
    const def = catalog?.permanentResource(index)
    options.push({
      id,
      key,
      label: labelResourceCard(id, catalog),
      type: def?.type,
      capacity: def?.capacity,
      workersAlreadyOn: workingByKey.get(key) ?? 0,
    })
  }

  return options
}

/** Seed editor state from the server's canonical suggested payment. */
export function createPaymentState(canonical: PaymentWire, options: PaymentOption[]): PaymentState {
  const amounts = new Map<string, number>()
  for (const o of options) amounts.set(o.key, 0)
  for (const e of canonical) {
    const key = idKey(e.key)
    amounts.set(key, (amounts.get(key) ?? 0) + e.value)
  }
  return { options, amounts, initial: new Map(amounts) }
}

/** Increment a card's assigned amount. No upper clamp — the server validates. */
export function inc(state: PaymentState, key: string): void {
  state.amounts.set(key, (state.amounts.get(key) ?? 0) + 1)
}

/** Decrement a card's assigned amount, clamped at 0. */
export function dec(state: PaymentState, key: string): void {
  const next = (state.amounts.get(key) ?? 0) - 1
  state.amounts.set(key, Math.max(0, next))
}

/** Revert to the canonical suggestion this editor was seeded with. */
export function reset(state: PaymentState): void {
  state.amounts.clear()
  for (const [k, v] of state.initial) state.amounts.set(k, v)
}

/** Zero every card's assigned amount. */
export function clearAll(state: PaymentState): void {
  for (const k of state.amounts.keys()) state.amounts.set(k, 0)
}

/** Only entries with a positive amount, in `PaymentWire` shape. */
export function toWire(state: PaymentState): PaymentWire {
  const idByKey = new Map(state.options.map((o) => [o.key, o.id] as const))
  const out: PaymentWire = []
  for (const [key, amount] of state.amounts) {
    if (amount <= 0) continue
    const id = idByKey.get(key)
    if (id) out.push({ key: id, value: amount })
  }
  return out
}

/** A one-line hint, e.g. `paying 2 mineral (need 2) · 0 gas (need 1) · workers assigned 2`. */
export function tallyLine(state: PaymentState, cost?: Cost): string {
  let mineral = 0
  let gas = 0
  let workers = 0
  for (const o of state.options) {
    const amount = state.amounts.get(o.key) ?? 0
    workers += amount
    if (o.type === 'MINERAL') mineral += amount
    else if (o.type === 'GAS') gas += amount
  }
  // No cost context → no "(need N)" hints: a false "need 0" reads as "this is free".
  if (!cost) return `paying ${mineral} mineral · ${gas} gas · workers assigned ${workers}`
  return [
    `paying ${mineral} mineral (need ${cost.mineral})`,
    `${gas} gas (need ${cost.gas})`,
    `workers assigned ${workers}`,
  ].join(' · ')
}
