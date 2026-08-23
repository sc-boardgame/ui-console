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
import type { Depletion, Race, ResourceType } from '../model/enums.js'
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
  /** Display of ALREADY-APPLIED server state (`true` iff `depletion` is not `'NONE'`) — not an
   *  authoring affordance. See {@link depletion} for the raw state {@link classifyPayment} needs
   *  to tell a partial deplete from a full one. `undefined` for a permanent resource (never
   *  depletes) or when the planet's depletion array can't be read. */
  depleted?: boolean
  /** The area card's raw depletion state (`RES-BG-070`…`100`, `CORE-BG-130`) — `undefined` for a
   *  permanent resource (see `option.id['@kind']`, which is the actual "can this be force mined
   *  at all" test, per `RES-BG-060`) or when the planet's depletion array can't be read, in which
   *  case {@link classifyPayment} assumes `'NONE'` rather than guessing worse. */
  depletion?: Depletion
}

export interface PaymentState {
  options: PaymentOption[]
  amounts: Map<string, number>
  initial: Map<string, number>
  /**
   * Brood War (`RES-BW-105`): how many mineral/gas resource tokens to discard alongside the worker
   * assignment, each shaving one resource of its type off the cost before the remainder is paid by
   * workers. Always present so the state shape is stable; always all-zero under the base ruleset,
   * where no mechanic ever grants a token. See {@link tokenBudget} for what the player actually
   * holds and {@link incToken}/{@link decToken} for editing.
   */
  tokens: Map<ResourceType, number>
  initialTokens: Map<ResourceType, number>
}

/** The resource-token types, in the order the editor lists them. */
export const RESOURCE_TOKEN_TYPES: readonly ResourceType[] = ['MINERAL', 'GAS']

/** What assigning `paying` additional workers to `option` — on top of however many are already
 *  working it — would actually DO to the card. Mirrors `engine.query.ResourcePaymentQuery
 *  .classify` (rulesEngine, READ-ONLY) exactly, so the console's authoring UI states the same
 *  consequence the server will enforce:
 *
 *  - `'NORMAL'` — within printed capacity, nothing special happens.
 *  - `'SINGLE_FORCE_MINE'` — one over capacity on an undepleted card (`RES-BG-070`/`080`): the
 *    card becomes `PARTIALLY_DEPLETED` but survives.
 *  - `'DOUBLE_FORCE_MINE_FULL_DEPLETE'` — two over capacity on an undepleted card, or one over on
 *    an already `PARTIALLY_DEPLETED` one (`RES-BG-090`/`100`): the card is FULLY depleted and
 *    removed from the game.
 *  - `'ILLEGAL'` — beyond either force-mine step, on a permanent resource over its capacity
 *    (`RES-BG-060`: permanent resources can never be force mined), or on a card already
 *    `FULLY_DEPLETED` (`CORE-BG-130`: an exhausted card can't be mined further). The server will
 *    reject it outright.
 *
 *  `undefined` when `capacity` is unknown (a catalog miss) — callers should omit the consequence
 *  rather than guess, the same "false fact reads as true" rule `buildCostOf` follows. */
export type PaymentOutcome = 'NORMAL' | 'SINGLE_FORCE_MINE' | 'DOUBLE_FORCE_MINE_FULL_DEPLETE' | 'ILLEGAL'

export function classifyPayment(option: PaymentOption, paying: number): PaymentOutcome | undefined {
  if (option.capacity === undefined) return undefined
  const total = option.workersAlreadyOn + paying

  if (option.id['@kind'] === 'PermanentResourceId') {
    // RES-BG-060: permanent resources can never be force mined — over capacity is just illegal.
    return total <= option.capacity ? 'NORMAL' : 'ILLEGAL'
  }

  const depletion = option.depletion ?? 'NONE'
  if (depletion === 'FULLY_DEPLETED') return 'ILLEGAL' // CORE-BG-130: exhausted, can't mine further
  if (depletion === 'PARTIALLY_DEPLETED') {
    if (total <= option.capacity) return 'NORMAL'
    // RES-BG-090/100: the second force mine, whichever command it lands in — straight to full.
    if (total === option.capacity + 1) return 'DOUBLE_FORCE_MINE_FULL_DEPLETE'
    return 'ILLEGAL'
  }
  // depletion === 'NONE'
  if (total <= option.capacity) return 'NORMAL'
  if (total === option.capacity + 1) return 'SINGLE_FORCE_MINE'
  if (total === option.capacity + 2) return 'DOUBLE_FORCE_MINE_FULL_DEPLETE'
  return 'ILLEGAL'
}

/** The terse, terminal-appropriate tail {@link optionLine} appends for a non-`'NORMAL'`
 *  {@link PaymentOutcome} — `undefined` for `'NORMAL'` (nothing special to say) exactly as for
 *  `undefined` (capacity unknown). */
function forceMineLabel(outcome: PaymentOutcome | undefined): string | undefined {
  switch (outcome) {
    case 'SINGLE_FORCE_MINE':
      return 'force mine (partial deplete)'
    case 'DOUBLE_FORCE_MINE_FULL_DEPLETE':
      return 'force mine (FULL DEPLETE — card destroyed)'
    case 'ILLEGAL':
      return 'ILLEGAL — will be rejected'
    default:
      return undefined
  }
}

/**
 * One selectable editor row: the card, how much it can still yield (capacity minus workers
 * already on it minus what this payment is assigning — NEGATIVE, not clamped, once this payment
 * overdraws it, so the overdraft itself is visible), the current assignment, and — new — what
 * this specific assignment will actually DO to the card, per {@link classifyPayment}: a plain
 * payment says nothing extra; a force mine, a full depletion, or an outright illegal assignment
 * all get an explicit tail.
 * e.g. `Halcyon/a2 (MINERAL) · 1/3 free · 1 already worked · paying 1`
 * e.g. `Halcyon/a2 (MINERAL) · -2/3 free · paying 5 · force mine (FULL DEPLETE — card destroyed)`
 */
export function optionLine(option: PaymentOption, paying: number): string {
  const parts = [option.label]
  if (option.capacity !== undefined) {
    const free = option.capacity - option.workersAlreadyOn - paying
    parts.push(`${free}/${option.capacity} free`)
  }
  if (option.workersAlreadyOn > 0) parts.push(`${option.workersAlreadyOn} already worked`)
  if (option.depleted) parts.push('DEPLETED')
  parts.push(`paying ${paying}`)
  const label = forceMineLabel(classifyPayment(option, paying))
  if (label) parts.push(label)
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
      depletion,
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

/**
 * Seed editor state from the server's canonical suggested payment. Both halves of the offer are
 * carried: `canonical.workers` seeds the per-card amounts, `canonical.tokens` the resource-token
 * counts. A base-ruleset offer has an empty `tokens`, which seeds every type to zero — the same
 * state the editor would have if the player simply never touched the token rows.
 */
export function createPaymentState(canonical: PaymentWire, options: PaymentOption[]): PaymentState {
  const amounts = new Map<string, number>()
  for (const o of options) amounts.set(o.key, 0)
  for (const e of canonical.workers) {
    const key = idKey(e.key)
    amounts.set(key, (amounts.get(key) ?? 0) + e.value)
  }
  const tokens = new Map<ResourceType, number>()
  for (const t of RESOURCE_TOKEN_TYPES) tokens.set(t, 0)
  for (const e of canonical.tokens) {
    tokens.set(e.key, (tokens.get(e.key) ?? 0) + e.value)
  }
  return { options, amounts, initial: new Map(amounts), tokens, initialTokens: new Map(tokens) }
}

/**
 * How many resource tokens of each type `player` actually holds (`Player.resourceTokens`, engine
 * BW2). Empty under the base ruleset. The editor uses this to decide whether to show the token
 * rows at all — a player with no tokens should not see an affordance he can never use — and the
 * server, not this module, is the authority on whether a given count is legal.
 */
export function tokenBudget(view: PlayerView, player: PlayerId): Map<ResourceType, number> {
  const held = new Map<ResourceType, number>()
  const entry = view.state.players.find((e) => e.key === player)
  for (const t of entry?.value.resourceTokens ?? []) held.set(t.key, t.value)
  return held
}

/** Increment a resource-token count. No upper clamp — the server validates (`InsufficientResourceTokens`). */
export function incToken(state: PaymentState, type: ResourceType): void {
  state.tokens.set(type, (state.tokens.get(type) ?? 0) + 1)
}

/** Decrement a resource-token count, clamped at 0. */
export function decToken(state: PaymentState, type: ResourceType): void {
  state.tokens.set(type, Math.max(0, (state.tokens.get(type) ?? 0) - 1))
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

/** Revert to the canonical suggestion this editor was seeded with — both halves. */
export function reset(state: PaymentState): void {
  state.amounts.clear()
  for (const [k, v] of state.initial) state.amounts.set(k, v)
  state.tokens.clear()
  for (const [k, v] of state.initialTokens) state.tokens.set(k, v)
}

/** Zero every card's assigned amount and every resource-token count. */
export function clearAll(state: PaymentState): void {
  for (const k of state.amounts.keys()) state.amounts.set(k, 0)
  for (const k of state.tokens.keys()) state.tokens.set(k, 0)
}

/** Only entries with a positive amount, in `PaymentWire` shape (both halves). */
export function toWire(state: PaymentState): PaymentWire {
  const idByKey = new Map(state.options.map((o) => [o.key, o.id] as const))
  const workers: PaymentWire['workers'] = []
  for (const [key, amount] of state.amounts) {
    if (amount <= 0) continue
    const id = idByKey.get(key)
    if (id) workers.push({ key: id, value: amount })
  }
  const tokens: PaymentWire['tokens'] = []
  for (const type of RESOURCE_TOKEN_TYPES) {
    const amount = state.tokens.get(type) ?? 0
    if (amount > 0) tokens.push({ key: type, value: amount })
  }
  return { workers, tokens }
}

/** Across every option with a positive assignment in `state`, how many trigger each non-`'NORMAL'`
 *  {@link classifyPayment} outcome — the same blind spot `optionLine` used to have, rolled up so
 *  {@link tallyLine} can flag a hidden force mine or illegal assignment without the caller having
 *  to scan every row itself. Zero-amount options are skipped: an option merely present in the
 *  editor, unassigned, does nothing. */
function paymentConsequenceCounts(state: PaymentState): { single: number; double: number; illegal: number } {
  let single = 0
  let double = 0
  let illegal = 0
  for (const o of state.options) {
    const paying = state.amounts.get(o.key) ?? 0
    if (paying <= 0) continue
    switch (classifyPayment(o, paying)) {
      case 'SINGLE_FORCE_MINE':
        single++
        break
      case 'DOUBLE_FORCE_MINE_FULL_DEPLETE':
        double++
        break
      case 'ILLEGAL':
        illegal++
        break
      default:
        break
    }
  }
  return { single, double, illegal }
}

/** The terse tail {@link tallyLine} appends when `counts` has anything to report — `undefined`
 *  when every assigned option classifies `'NORMAL'` (or capacity-unknown). */
function consequenceSuffix(counts: { single: number; double: number; illegal: number }): string | undefined {
  const parts: string[] = []
  if (counts.illegal > 0) parts.push(`${counts.illegal} illegal`)
  if (counts.double > 0) parts.push(`${counts.double} full deplete`)
  if (counts.single > 0) parts.push(`${counts.single} force mine`)
  return parts.length > 0 ? parts.join(', ') : undefined
}

/** A one-line hint, e.g. `paying 2 mineral (need 2) · 0 gas (need 1) · workers assigned 2`, with a
 *  trailing `· N force mine`/`N full deplete`/`N illegal` whenever the current assignment would
 *  force mine, fully deplete, or outright reject a card — see {@link classifyPayment}. */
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
  const base = !cost
    ? `paying ${mineral} mineral · ${gas} gas · workers assigned ${workers}`
    : [
        `paying ${mineral} mineral (need ${cost.mineral})`,
        `${gas} gas (need ${cost.gas})`,
        `workers assigned ${workers}`,
      ].join(' · ')
  const suffix = consequenceSuffix(paymentConsequenceCounts(state))
  return suffix ? `${base} · ${suffix}` : base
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
 * `player`'s own technology deck off the view, or `undefined` when the wire field carries nothing.
 *
 * **Expect `undefined` against a real server.** `engine.view.PlayerView.withoutHiddenCards` zeroes
 * `technologyDeck` "for *every* player including {@code viewer} himself — both are face-down piles
 * whose identity is never exposed to anyone"; only the opaque `technologyDeckSizes` survives. This
 * exists because the deck is the engine's OWN pricing key, so it is the right thing to ask when it
 * can be asked (fixtures, and any future view that publishes it) — but production must not depend
 * on it. Branches on the wire field's content, never on comparing the viewer to the owner.
 */
export function playerTechnologyDeck(view: PlayerView | undefined, player: PlayerId): number[] | undefined {
  const deck = view?.state.players.find((p) => p.key === player)?.value.technologyDeck
  return Array.isArray(deck) && deck.length > 0 ? deck : undefined
}

/** Where {@link technologyCostFor} may look, in order of authority. */
export interface TechnologyCostSources {
  /**
   * The payment the engine itself offered for THIS purchase. Only pass it for a command whose
   * payment is necessarily the exact printed cost — i.e. the ordinary `PurchaseTechnology`, which
   * carries no discount of any kind (`ResearchDecider` calls `classifyPayment` with no discount
   * flag, and `LegalCommandGenerator.legalPurchaseTechnology` builds it from `canonicalPayment`,
   * the exact-cost assignment). Never pass a card-funded purchase's payment: that one may already
   * be one resource short, and reading a cost off it would understate the price.
   */
  offeredPayment?: PaymentWire
  /** The player's own technology deck, if the view ever publishes it. See {@link playerTechnologyDeck}. */
  deck?: readonly number[]
}

/**
 * What `techName` costs this player — the console's single answer to a question it used to get
 * wrong, and the fix for a reported rejection.
 *
 * **A technology NAME does not determine a cost.** The shipped catalog carries six cards named
 * `Cloaking Field`: four at `0m 2g` and two at `0m 1g` — two distinct designs, one name. The
 * engine prices a purchase from the lowest-`CardId` copy in the player's own `technologyDeck`
 * (`ResearchDecider.classifyTechnologyPurchase`, reused verbatim by `EventCardDecider`). This
 * function used to take the first catalog row with a matching name. For a player holding the cheap
 * design the console therefore announced `0 mineral 2 gas` for a 1-gas technology — and paying
 * that is `IncorrectResourcePayment`/`RES_BG_020`, because `paysCost` is an EQUALITY: overpaying
 * is refused exactly as underpaying is.
 *
 * Three sources, most authoritative first:
 *
 *   1. **The offered payment.** For an ordinary `PurchaseTechnology` the engine has already done
 *      the lookup and published the answer as the candidate's own payment. Using it needs no
 *      catalog reasoning at all, and it is right for every design including the ambiguous one.
 *   2. **The player's deck**, applying the engine's rule directly — dead in production (the view
 *      redacts it from everyone), kept because it is the real rule and it is what fixtures use.
 *   3. **The catalog**, and only when every copy of the name agrees on a price. A name the catalog
 *      prices two ways yields `undefined` — callers then show NO cost rather than a wrong one,
 *      which is `buildCostOf`'s standing rule: a false cost reads as fact.
 */
export function technologyCostFor(
  techName: string,
  catalog: CatalogIndex,
  sources: TechnologyCostSources = {},
): Cost | undefined {
  const offered = sources.offeredPayment
  // Only trust the offer when the catalog can type every WORKER entry — a partial split would
  // understate the cost. Resource tokens need no lookup (their key is the type), so they neither
  // help nor hinder this test; an offer that is nothing but tokens is still fully typed. An empty
  // payment carries no information (it is equally "free" and "not filled in yet"), so it falls
  // through to the deck/catalog lookup below — which is what `hasSomething` guards.
  const offeredWorkers = offered?.workers ?? []
  const offeredTokens = offered?.tokens ?? []
  const hasSomething = offeredWorkers.length > 0 || offeredTokens.length > 0
  if (
    offered &&
    hasSomething &&
    offeredWorkers.every((e) => resourceTypeOf(e.key, catalog) !== undefined)
  ) {
    return paymentTotals(offered, catalog)
  }
  const fromDeck = sources.deck ? catalog.technologyCostInDeck(techName, sources.deck) : undefined
  return fromDeck ?? catalog.technologyCostIfUnambiguous(techName)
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
    case 'PurchaseTechnology':
      // NOT "the first catalog row with this name" — see `technologyCostFor`. The engine's own
      // offered payment IS the cost for this command (it never carries a discount), so the label
      // it feeds — `purchase technology "X" (paying N mineral M gas)` — now states what will
      // actually be paid instead of a name-guessed price the engine would refuse.
      return technologyCostFor(command.techName, catalog, {
        offeredPayment: command.payment,
        deck: playerTechnologyDeck(view, command.player),
      })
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

/**
 * What a `PaymentWire` actually pays, split by resource type. Worker entries the catalog can't
 * type are skipped; resource tokens (`RES-BW-105`) need no catalog lookup — their map key IS the
 * type — and count one resource each, exactly as the engine's `ResourcePaymentQuery` scores them.
 */
export function paymentTotals(payment: PaymentWire, catalog?: CatalogIndex): Cost {
  let mineral = 0
  let gas = 0
  for (const entry of payment.workers) {
    const type = resourceTypeOf(entry.key, catalog)
    if (type === 'MINERAL') mineral += entry.value
    else if (type === 'GAS') gas += entry.value
  }
  for (const entry of payment.tokens) {
    if (entry.key === 'MINERAL') mineral += entry.value
    else if (entry.key === 'GAS') gas += entry.value
  }
  return { mineral, gas }
}

/**
 * A suggested payment reduced by exactly one resource, when a discount is in force and the
 * payment is not already claiming it.
 *
 * **Never over-subtracts.** Since engine `16ac4ae` the canonical suggestion for a card-funded
 * grant is ALREADY the discounted price, and on an older server it is full price only when the
 * player can afford full price — when he can't it is already one short. Taking another resource off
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

  // Take the discount off a resource TOKEN first when one of the right type is offered: a token is
  // an indivisible one-resource payment, so dropping it lands the total exactly one short with no
  // risk of a partial worker row, and it is the cheaper thing for the player to keep in hand.
  const tokenIndex = payment.tokens.findIndex((e) => e.key === drop && e.value > 0)
  if (tokenIndex >= 0) {
    const tokens = payment.tokens.flatMap((e, i) =>
      i === tokenIndex ? (e.value > 1 ? [{ key: e.key, value: e.value - 1 }] : []) : [e],
    )
    return { workers: payment.workers, tokens }
  }

  const out: PaymentWire['workers'] = []
  let dropped = false
  for (const entry of payment.workers) {
    if (!dropped && entry.value > 0 && resourceTypeOf(entry.key, catalog) === drop) {
      dropped = true
      if (entry.value > 1) out.push({ key: entry.key, value: entry.value - 1 })
      continue
    }
    out.push(entry)
  }
  return dropped ? { workers: out, tokens: payment.tokens } : payment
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
