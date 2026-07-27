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
import type { Cost, EventCardDefJson } from '../model/catalog.js'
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

// ── discounts (M10.4 SPO-BG-060, M11.5 card-funded purchases) ────────────────
//
// The engine has exactly TWO discount shapes, both validated by the same arithmetic
// (`BuildDecider.paysCost`): a payment is accepted when it totals the printed cost EXACTLY, or —
// only when a discount is in force — exactly one mineral OR one gas less, never both, never two
// off one side. So a discount is never a *requirement*: full price stays legal, which is why the
// engine's own canonical suggestion (`LegalCommandGenerator.canonicalDiscountedPayment`) offers
// full price whenever the player can afford it and only falls back to the discounted total when
// he can't. That is correct-but-wasteful for a card whose whole printed purpose is the discount,
// and it is what the console used to relay verbatim.
//
// The two shapes, and where each is in force:
//
//   1. `SPO-BG-060` — the special Build order's one-resource discount, carried EXPLICITLY on the
//      five construction commands as `useSpecialDiscount`. In force only when that field is
//      `true`; the engine rejects the claim outright on a non-special order
//      (`Rejection.SpecialDiscountNotAvailable`) or a second time in one order
//      (`Rejection.SpecialDiscountAlreadyUsed`). Reading the flag off the command is the whole
//      condition — never infer it from the order.
//   2. The card-funded purchase — `EventCardEffect.GrantsTechnology`/`GrantsBuildingOrModule`
//      with `free: false` (Technological Advance, Base Construction). In force IMPLICITLY: the
//      resolution carries no flag at all, and `EventCardDecider` passes `!effect.free()` straight
//      into `classifyPayment`. `free: true` (Technological Breakthrough, Brilliant Engineering)
//      is NOT a discount — it forces the cost to zero and the payment must be empty.
//
// They never stack. They are not even reachable together: a card-funded purchase is an
// `EventCardResolution`, not one of the five construction commands, so it has no
// `useSpecialDiscount` field to set. One resource off is the most any purchase ever gets.
//
// Every one of these facts is read from typed, published data — the command's own field or the
// catalog's own `EventCardDef.effects` — never from a card's printed name.

/**
 * Which discount an Event card's typed effect grants a purchase it funds.
 *
 * - `none` — no discount in force; the payment must total the printed cost exactly.
 * - `oneResource` — one mineral OR one gas off, the payer's implicit choice.
 * - `free` — not a discount: the cost is zero and the payment must be empty.
 */
export type GrantedDiscount = 'none' | 'oneResource' | 'free'

/** Which of the two card-funded purchase effects a resolution is being composed for. */
export type PurchaseTarget = 'technology' | 'buildingOrModule'

/**
 * The discount {@link EventCardDefJson}'s own effects grant a `target` purchase — the M11.5
 * precedent `buildCostOf`'s `UseIndustrialStrategy` branch already set: read the catalog's typed
 * effect data, never switch on `printedName`. The effect kinds are target-specific on purpose:
 * `GrantsTechnology` discounts a technology and nothing else, `GrantsBuildingOrModule` a building
 * or module and nothing else — a card in hand that funds one never cheapens the other.
 */
export function grantedPurchaseDiscount(
  def: EventCardDefJson | undefined,
  target: PurchaseTarget,
): GrantedDiscount {
  const wanted = target === 'technology' ? 'GrantsTechnology' : 'GrantsBuildingOrModule'
  for (const effect of def?.effects ?? []) {
    if (effect.kind !== wanted) continue
    return effect.free === true ? 'free' : 'oneResource'
  }
  return 'none'
}

/** The `ResourceType` a payment entry pays in, from the catalog — `undefined` on a catalog miss. */
export function resourceTypeOf(id: ResourceCardId, catalog?: CatalogIndex): ResourceType | undefined {
  if (id['@kind'] === 'PermanentResourceId') return catalog?.permanentResource(id.index)?.type
  return catalog?.resourceDef(id.planet, id.areaIndex)?.type
}

/** What a `PaymentWire` actually pays, split by resource type. Entries the catalog can't type are skipped. */
export function paymentTotals(payment: PaymentWire, catalog?: CatalogIndex): Cost {
  let mineral = 0
  let gas = 0
  for (const entry of payment) {
    const type = resourceTypeOf(entry.key, catalog)
    if (type === 'MINERAL') mineral += entry.value
    else if (type === 'GAS') gas += entry.value
  }
  return { mineral, gas }
}

/**
 * A suggested payment reduced by exactly one resource, when a discount is in force and the
 * payment is not already claiming it.
 *
 * **Never over-subtracts.** The engine's canonical suggestion is full price only when the player
 * can afford full price; when he can't it is ALREADY one short. Taking another resource off that
 * would be `IncorrectResourcePayment`, so this returns the payment untouched unless its totals
 * match `cost` exactly. Same for `none`/`free`, for a zero printed cost (nothing to discount —
 * `paysCost`'s "already zero" branch is not satisfiable by any real payment), and for a payment
 * the catalog can't split by type.
 *
 * Which side comes off mirrors the engine's own `canonicalDiscountedPayment`: mineral first, then
 * gas. Both are legal and the player can still edit — this only has to be a good default.
 */
export function discountPayment(
  payment: PaymentWire,
  cost: Cost | undefined,
  discount: GrantedDiscount,
  catalog?: CatalogIndex,
): PaymentWire {
  if (discount !== 'oneResource' || !cost) return payment
  if (cost.mineral + cost.gas <= 0) return payment
  const paid = paymentTotals(payment, catalog)
  if (paid.mineral !== cost.mineral || paid.gas !== cost.gas) return payment
  const drop: ResourceType = cost.mineral > 0 ? 'MINERAL' : 'GAS'

  const out: PaymentWire = []
  let dropped = false
  for (const entry of payment) {
    if (!dropped && entry.value > 0 && resourceTypeOf(entry.key, catalog) === drop) {
      dropped = true
      if (entry.value > 1) out.push({ key: entry.key, value: entry.value - 1 })
      continue
    }
    out.push(entry)
  }
  return dropped ? out : payment
}

/**
 * The printed-cost "need" hint for a build/purchase, accounting for whichever discount is in
 * force: the engine accepts a payment totalling exactly one mineral OR one gas less than printed
 * (the payer's implicit choice) — there is no single correct discounted number, so the hint reads
 * as an either-or rather than silently subtracting from one side. `useSpecialDiscount` is
 * `SPO-BG-060`'s explicit claim; `granted` is a card-funded purchase's implicit one. They cannot
 * both be in force (see this section's header) and, if a caller passes both anyway, the hint
 * still says "1 of either less" — because that is all the engine ever allows.
 *
 * The hint is a hint; `IncorrectResourcePayment` remains the authority.
 */
export function costHintLine(
  cost: Cost,
  useSpecialDiscount: boolean,
  granted: GrantedDiscount = 'none',
): string {
  const base = `need ${cost.mineral} mineral ${cost.gas} gas`
  if (granted === 'free') return 'free — payment must be empty'
  if (granted === 'oneResource') return `${base}, or 1 of either less (event card discount)`
  return useSpecialDiscount ? `${base}, or 1 of either less (special discount)` : base
}

/** A one-line worker-availability hint, e.g. `workers: 3 available · 2 unavailable`. */
export function workerAvailabilityLine(view: PlayerView, player: PlayerId): string | undefined {
  const pool = view.state.players.find((p) => p.key === player)?.value.workerPool
  if (!pool) return undefined
  return `workers: ${pool.available} available · ${pool.unavailable} unavailable`
}
