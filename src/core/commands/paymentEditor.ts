// Pure state machine for editing a construction payment (docs/agents/tasks/implementation.md
// §7.4.1). `legal-commands` only ever offers one canonical payment per candidate; this lets the
// TUI present the player's full resource-card + permanent-resource inventory and let them
// deviate. No legality is enforced here — the server's rejections are the authority.

import type {
  BuildBase,
  BuildTransport,
  BuildUnit,
  BuildWorkers,
  PaymentWire,
  PurchaseBuildingOrModule,
  PurchaseTechnology,
  UseIndustrialStrategy,
} from '../model/commands.js'
import { idKey } from '../model/ids.js'
import type { PermanentResourceId, PlayerId, ResourceCardId } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import type { Cost } from '../model/catalog.js'
import type { Race, ResourceType } from '../model/enums.js'
import { FACTION_RACE } from '../model/enums.js'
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

/** The build/purchase/research command kinds that carry a `payment` — the ones {@link buildCostOf}
 *  handles. `PurchaseTechnology`/`UseIndustrialStrategy` (doc 02 §3) join the five construction
 *  commands here; `UseIndustrialStrategy` is Stream 3's command, but its cost hint is this
 *  module's job since it's the same "printed Cost, one lookup" shape as everything else here. */
export type BuildCommand =
  | BuildUnit
  | BuildBase
  | BuildTransport
  | BuildWorkers
  | PurchaseBuildingOrModule
  | PurchaseTechnology
  | UseIndustrialStrategy

/** The command's player's race, via their faction on `view` — undefined if either is missing. */
function raceOf(player: PlayerId, view?: PlayerView): Race | undefined {
  const faction = view?.state.players.find((p) => p.key === player)?.value.faction
  return faction ? FACTION_RACE[faction] : undefined
}

/**
 * Derive the `Cost` of a build/purchase command from the catalog (and, for base/transport/worker
 * builds, the player's race via `view`). Returns `undefined` when the cost can't be resolved
 * cleanly — callers should omit "(need N)" hints rather than show a false (e.g. zero) cost, which
 * reads as "this is free".
 */
export function buildCostOf(command: BuildCommand, catalog: CatalogIndex, view?: PlayerView): Cost | undefined {
  switch (command['@type']) {
    case 'BuildUnit':
      return catalog.unit(command.unit)?.cost
    case 'PurchaseBuildingOrModule': {
      const upgrade = command.upgrade
      return upgrade['@kind'] === 'Building'
        ? catalog.building(upgrade.id)?.cost
        : catalog.module(upgrade.id.race, upgrade.id.type)?.cost
    }
    case 'BuildBase': {
      const race = raceOf(command.player, view)
      return race ? catalog.baseDef(race)?.cost : undefined
    }
    case 'BuildTransport': {
      const race = raceOf(command.player, view)
      return race ? catalog.transportDef(race)?.cost : undefined
    }
    case 'BuildWorkers': {
      const race = raceOf(command.player, view)
      const perWorker = race ? catalog.workerDef(race)?.cost : undefined
      if (!perWorker) return undefined
      return { mineral: perWorker.mineral * command.count, gas: perWorker.gas * command.count }
    }
    case 'PurchaseTechnology': {
      // Every copy of a named design shares one printed cost, and the purchase pays it once
      // (RCH-BG-050) — a single catalog lookup, not a sum over copies.
      for (const c of catalog.raw.cards) {
        if (c.kind === 'TechnologyCard' && c.techName === command.techName) return c.cost
      }
      return undefined
    }
    case 'UseIndustrialStrategy': {
      // Cost lives on the card's own effect data, not a hard-coded literal — Industrial Strategy
      // prints `Cost(1, 1)`, but that's the catalog's fact to state, not this module's.
      const effect = catalog
        .eventCardDef(command.card)
        ?.effects.find((e) => e.kind === 'OffersConquestPointForResourceCostAtRegroupingOpen')
      return effect?.cost
    }
  }
}

/**
 * The printed-cost "need" hint for a build/purchase command, accounting for the M10.4
 * special-order discount: the engine accepts a payment totalling exactly one mineral OR one gas
 * less than printed (the player's implicit choice) — there is no single correct discounted
 * number, so the hint reads as a range/either-or rather than silently subtracting from one side.
 * The hint is a hint; `IncorrectResourcePayment` remains the authority.
 */
export function costHintLine(cost: Cost, useSpecialDiscount: boolean): string {
  const base = `need ${cost.mineral} mineral ${cost.gas} gas`
  return useSpecialDiscount ? `${base}, or 1 of either less (special discount)` : base
}

/** A one-line worker-availability hint, e.g. `workers: 3 available · 2 unavailable`. */
export function workerAvailabilityLine(view: PlayerView, player: PlayerId): string | undefined {
  const pool = view.state.players.find((p) => p.key === player)?.value.workerPool
  if (!pool) return undefined
  return `workers: ${pool.available} available · ${pool.unavailable} unavailable`
}
