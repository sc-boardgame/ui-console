// Interactive editors for the degrees of freedom `legal-commands` deliberately leaves open
// (plan §7.4): payment maps, combat-card discard sets, retreat unit lists, and starting-
// forces area assignments. Each drives the pure core helpers and returns the updated
// command (or CANCEL). No rules are enforced here — the server's rejections are authority.

import type {
  Command,
  DiscardCombatCards,
  PlaceStartingForces,
  PlayEventCard,
  ResolveDrawnEventCard,
  UndepleteResourceCards,
  UseSpecializedStrategy,
} from '../core/model/commands.js'
import type { LeadershipCardPlacement, PaymentWire } from '../core/model/commands.js'
import type { AreaResourceCardId, CardId, EventCardId, PlanetId, RouteId, TransportId, UnitId } from '../core/model/ids.js'
import { idKey } from '../core/model/ids.js'
import type { PlayerView } from '../core/model/view.js'
import type { Cost } from '../core/model/catalog.js'
import {
  buildCostOf,
  buildPaymentOptions,
  clearAll,
  costHintLine,
  createPaymentState,
  dec,
  inc,
  optionLine,
  reset,
  tallyLine,
  toWire,
} from '../core/commands/paymentEditor.js'
import type { BuildCommand, PaymentState } from '../core/commands/paymentEditor.js'
import {
  capNoticeLine,
  freeNoticeLine,
  nextResolutionStep,
  pruneUnreachedResolutions,
  purchaseCostHint,
  seedSelection,
  toResolution,
} from '../core/commands/resolutionEditor.js'
import { labelEventCardForViewer } from '../core/commands/labels.js'
import type { OptionList, ResolutionModel, ResolutionSelection } from '../core/commands/resolutionEditor.js'
import {
  cardSetChoices,
  recoverableCardChoices,
  startingForcesRows,
  undepleteCap,
  undepleteResourceCardChoices,
  withAreaAssignment,
  withCards,
  withPayment,
  withResolution,
  unitListChoices,
  unitListVerb,
  withUndepleteCards,
  withUnits,
} from '../core/commands/setEditors.js'
import type { UnitListCommand } from '../core/commands/setEditors.js'
import { CANCEL, checkbox, input, select } from './prompts.js'
import type { Cancelable } from './prompts.js'
import type { ReplContext } from './context.js'

type Editable = Command & { payment: PaymentWire }

/** Payment editor (§7.4.1): +/- per card, reset/clear, live tally. */
export async function runPaymentEditor(ctx: ReplContext, cmd: Editable): Promise<Cancelable<Editable>> {
  const { view } = await ctx.session.view()
  let current = cmd
  let cost = costFor(ctx, current, view)

  for (;;) {
    // `SPO-BG-060`'s discount is claimed EXPLICITLY, by the command's own `useSpecialDiscount`
    // field — so the hint reads it off the command and nothing else. (Today `legal-commands`
    // hardcodes it `false` on all five construction commands, so the discounted wording never
    // shows; that is the engine's call to change, and this stays right either way.)
    const special = (current as { useSpecialDiscount?: boolean }).useSpecialDiscount === true
    // `BuildWorkers` is the one command whose cost scales with an editable non-payment field, so
    // its count edit re-enters the loop with a fresh cost hint.
    const edited = await editPaymentWire(ctx, current.player, current.payment, cost, {
      editCount: current['@type'] === 'BuildWorkers' ? ((current as { count?: number }).count ?? 0) : undefined,
      hint: cost && special ? costHintLine(cost, true) : undefined,
    })
    if (edited === CANCEL) return CANCEL
    if ('count' in edited) {
      current = { ...current, count: edited.count } as Editable
      cost = costFor(ctx, current, view)
      continue
    }
    return withPayment(current, edited.payment)
  }
}

/**
 * The payment editor's reusable core: edit a bare `PaymentWire` for one player. Split out of
 * {@link runPaymentEditor} so `PurchaseBuildingOrModuleChoice`/`PurchaseTechnologyChoice` —
 * whose payments are nested inside an `EventCardResolution`, not a command field — can hand
 * their map to the identical editor (doc 03 §6's "reuse the payment editor unchanged") without
 * fabricating a synthetic command around it.
 */
export async function editPaymentWire(
  ctx: ReplContext,
  player: string,
  payment: PaymentWire,
  cost?: Cost,
  opts?: { editCount?: number; freeNotice?: string; hint?: string },
): Promise<Cancelable<{ payment: PaymentWire } | { count: number }>> {
  const { view } = await ctx.session.view()
  const options = buildPaymentOptions(view, player, ctx.session.catalog)
  const state = createPaymentState(payment, options)

  type PayAction =
    | { kind: 'card'; key: string }
    | { kind: 'count' }
    | { kind: 'reset' }
    | { kind: 'clear' }
    | { kind: 'done' }
    | { kind: 'cancel' }

  for (;;) {
    if (ctx.frameRedraw) await ctx.frameRedraw()
    // A `free: true` grant must not render a zero-cost tally — that reads as "you may pay
    // nothing", not "you must pay nothing" (doc 03 §6).
    if (opts?.freeNotice) ctx.printer.println(opts.freeNotice)
    else {
      // The discount hint sits ABOVE the tally: `tallyLine`'s "(need N)" is the PRINTED cost, so
      // a discounted suggestion legitimately reads one under it. Saying so out loud is the whole
      // point — an unexplained mismatch is what made the old suggestion look wrong.
      if (opts?.hint) ctx.printer.println(opts.hint)
      ctx.printer.println(tallyLine(state, cost))
    }
    const choices: { name: string; value: PayAction }[] = [
      ...options.map((o) => ({
        name: optionLine(o, state.amounts.get(o.key) ?? 0),
        value: { kind: 'card', key: o.key } as PayAction,
      })),
      ...(opts?.editCount !== undefined
        ? [{ name: `[edit worker count = ${opts.editCount}]`, value: { kind: 'count' } as PayAction }]
        : []),
      { name: '[reset to suggested]', value: { kind: 'reset' } },
      { name: '[clear all]', value: { kind: 'clear' } },
      { name: '[done]', value: { kind: 'done' } },
      { name: '[cancel]', value: { kind: 'cancel' } },
    ]
    const sel = await select<PayAction>('payment', choices)
    if (sel === CANCEL || sel.kind === 'cancel') return CANCEL
    if (sel.kind === 'done') return { payment: toWire(state) }
    if (sel.kind === 'reset') {
      reset(state)
      continue
    }
    if (sel.kind === 'clear') {
      clearAll(state)
      continue
    }
    if (sel.kind === 'count') {
      const raw = await input('worker count', String(opts?.editCount ?? 0))
      if (raw !== CANCEL) {
        const n = Number(raw)
        if (!Number.isNaN(n)) return { count: n }
      }
      continue
    }
    await adjustCard(ctx, state, sel.key, options)
  }
}

async function adjustCard(
  ctx: ReplContext,
  state: PaymentState,
  key: string,
  options: ReturnType<typeof buildPaymentOptions>,
): Promise<void> {
  const label = options.find((o) => o.key === key)?.label ?? key
  const op = await select(`adjust ${label} (currently ${state.amounts.get(key) ?? 0})`, [
    { name: '+1', value: 'inc' },
    { name: '-1', value: 'dec' },
    { name: 'set exact…', value: 'set' },
    { name: 'back', value: 'back' },
  ])
  if (op === CANCEL || op === 'back') return
  if (op === 'inc') inc(state, key)
  else if (op === 'dec') dec(state, key)
  else {
    const raw = await input('amount', String(state.amounts.get(key) ?? 0))
    if (raw !== CANCEL) {
      const n = Number(raw)
      if (!Number.isNaN(n) && n >= 0) state.amounts.set(key, n)
    }
  }
  void ctx
}

/**
 * The printed cost behind the payment editor's "(need N)" hint.
 *
 * Delegates to `buildCostOf` rather than restating the catalog lookups: this used to be a second,
 * slightly different copy of them, and a cost the console computes twice is a cost the console can
 * disagree with itself about — which is exactly how it came to quote a price the engine refused.
 * One lookup, one answer. Types outside `BuildCommand` carry no printed cost and get no hint (a
 * false "need 0" reads as "this is free").
 */
const COSTED_COMMANDS: ReadonlySet<string> = new Set([
  'BuildUnit',
  'BuildBase',
  'BuildTransport',
  'BuildWorkers',
  'PurchaseBuildingOrModule',
  'PurchaseTechnology',
  'UseIndustrialStrategy',
])

function costFor(ctx: ReplContext, cmd: Editable, view: PlayerView): Cost | undefined {
  const cat = ctx.session.catalog
  if (!cat || !COSTED_COMMANDS.has(cmd['@type'])) return undefined
  return buildCostOf(cmd as BuildCommand, cat, view)
}

type CardSetCommand = DiscardCombatCards | UseSpecializedStrategy

/**
 * Combat-card set editor (§7.4.2). Two commands share the `cardSet` aspect but NOT the source of
 * the cards, so the builder is picked by `@type` here rather than by parameterising one builder
 * into ambiguity (doc 03 §2.2): `DiscardCombatCards` discards from hand, `UseSpecializedStrategy`
 * recovers from the player's own discard pile + combat-card draw pile.
 */
export async function runCardSetEditor(ctx: ReplContext, cmd: CardSetCommand): Promise<Cancelable<CardSetCommand>> {
  const { view } = await ctx.session.view()
  const recovering = cmd['@type'] === 'UseSpecializedStrategy'
  const choices = recovering
    ? recoverableCardChoices(view, cmd.cards, ctx.session.catalog)
    : cardSetChoices(view, cmd.cards, ctx.session.catalog)
  if (choices.length === 0) {
    ctx.printer.println(recovering ? '(no cards in your discard or draw pile to recover)' : '(no cards in hand to discard)')
    return cmd
  }
  const picked = await checkbox<number>(
    recovering ? 'select cards to recover' : 'select cards to discard',
    choices.map((c) => ({ name: c.label, value: c.value, checked: c.checked })),
  )
  if (picked === CANCEL) return CANCEL
  return withCards(cmd, picked as CardId[])
}

/** Riches Of Aiur un-deplete editor: tick partially depleted area cards; none ticked declines. */
export async function runResourceCardSetEditor(
  ctx: ReplContext,
  cmd: UndepleteResourceCards,
): Promise<Cancelable<UndepleteResourceCards>> {
  const { view } = await ctx.session.view()
  const choices = undepleteResourceCardChoices(view, cmd.cards, ctx.session.catalog)
  if (choices.length === 0) {
    ctx.printer.println('(no partially depleted resource cards to un-deplete)')
    return cmd
  }
  const cap = undepleteCap(view, ctx.session.catalog)
  const picked = await checkbox<AreaResourceCardId>(
    `select resource cards to un-deplete${cap === undefined ? '' : ` (up to ${cap})`} — none declines`,
    choices.map((c) => ({ name: c.label, value: c.value, checked: c.checked })),
  )
  if (picked === CANCEL) return CANCEL
  return withUndepleteCards(cmd, picked)
}

/** Unit-list editor (§7.4.3): Retreat's units plus destination, or the unit set of a Warp Gate /
 *  Covert Operations / Conclave Fleet move. Only Retreat has a `destAreaIndex` to ask for. */
export async function runUnitListEditor(ctx: ReplContext, cmd: UnitListCommand): Promise<Cancelable<UnitListCommand>> {
  const { view } = await ctx.session.view()
  const verb = unitListVerb(cmd)
  const choices = unitListChoices(view, cmd, ctx.session.catalog)
  if (choices.length === 0) {
    ctx.printer.println(`(no eligible units to ${verb})`)
    return cmd
  }
  const picked = await checkbox<UnitId>(
    `select units to ${verb}`,
    choices.map((c) => ({ name: c.label, value: c.value, checked: c.checked })),
  )
  if (picked === CANCEL) return CANCEL
  const next = withUnits(cmd, picked as UnitId[])
  if (next['@type'] !== 'Retreat') return next

  const destRaw = await input('destination area index', String(next.destAreaIndex))
  if (destRaw === CANCEL) return CANCEL
  const dest = Number(destRaw)
  return Number.isNaN(dest) ? next : { ...next, destAreaIndex: dest }
}

/** Starting-forces per-roster-unit area assignment editor (§7.4.4). */
export async function runAreaListEditor(
  ctx: ReplContext,
  cmd: PlaceStartingForces,
): Promise<Cancelable<PlaceStartingForces>> {
  const { view } = await ctx.session.view()
  let current = cmd
  for (;;) {
    const rows = startingForcesRows(current, view, ctx.session.catalog)
    if (rows.length === 0) {
      ctx.printer.println('(no starting roster in catalog — leaving assignment as-is)')
      return current
    }
    const choices = [
      ...rows.map((row, i) => ({ name: `#${i} ${row.label} → area ${row.areaIndex}`, value: i })),
      { name: '[done]', value: -1 },
      { name: '[cancel]', value: -2 },
    ]
    const sel = await select('assign starting forces to areas', choices)
    if (sel === CANCEL || sel === -2) return CANCEL
    if (sel === -1) return current
    const areaRaw = await input(`area for ${rows[sel]!.label}`, String(rows[sel]!.areaIndex))
    if (areaRaw === CANCEL) continue
    const area = Number(areaRaw)
    if (!Number.isNaN(area)) current = withAreaAssignment(current, sel, area)
  }
}

// ── Event-card resolution editor (doc 03 §6–§7) ──────────────────────────────
// No new prompt primitive (doc 03 §7.3): `relocateTransports` (a transport → route map) and
// `swapZAxis` (two ordered endpoint picks) are composed from repeated `select`s here, the same
// way `startingForcesRows` drives a per-row `select`. `prompts.ts` is unchanged.

/** A pick from a capped option list, always with an `[enter manually…]` escape hatch. */
type Pick<V> = { pick: V } | { manual: true }

/**
 * `select` over one {@link OptionList}, preceded by its cap notice when the list was capped.
 * The manual entry is not a fallback for an empty list — it is how doc 03 §7.1's "deviation
 * allowed" is reachable at every step, including when the engine offered nothing at all.
 */
async function pickFrom<V>(
  ctx: ReplContext,
  message: string,
  list: OptionList<unknown>,
  rows: { name: string; value: V }[],
): Promise<Cancelable<Pick<V>>> {
  const notice = capNoticeLine(list)
  if (notice) ctx.printer.println(notice)
  return select<Pick<V>>(message, [
    ...rows.map((r) => ({ name: r.name, value: { pick: r.value } as Pick<V> })),
    { name: '[enter manually…]', value: { manual: true } as Pick<V> },
  ])
}

async function askInt(message: string, fallback: number): Promise<Cancelable<number>> {
  const raw = await input(message, String(fallback))
  if (raw === CANCEL) return CANCEL
  const n = Number(raw)
  return Number.isNaN(n) ? fallback : n
}

async function askArea(
  ctx: ReplContext,
  message: string,
  list: OptionList<{ planet: PlanetId; areaIndex: number; label: string }>,
  seed: { planet: PlanetId; areaIndex: number } | undefined,
): Promise<Cancelable<{ planet: PlanetId; areaIndex: number }>> {
  const sel = await pickFrom(
    ctx,
    message,
    list,
    list.items.map((d) => ({ name: d.label, value: { planet: d.planet, areaIndex: d.areaIndex } })),
  )
  if (sel === CANCEL) return CANCEL
  if ('pick' in sel) return sel.pick
  const planet = await input('planet id', seed?.planet ?? '')
  if (planet === CANCEL) return CANCEL
  const areaIndex = await askInt('area index', seed?.areaIndex ?? 0)
  if (areaIndex === CANCEL) return CANCEL
  return { planet, areaIndex }
}

async function askRoute(
  ctx: ReplContext,
  message: string,
  list: OptionList<{ id: RouteId; label: string }>,
  seed: RouteId | undefined,
): Promise<Cancelable<RouteId>> {
  const sel = await pickFrom(ctx, message, list, list.items.map((r) => ({ name: r.label, value: r.id })))
  if (sel === CANCEL) return CANCEL
  if ('pick' in sel) return sel.pick
  return askInt('route id', seed ?? 0)
}

/**
 * Collect one {@link ResolutionSelection} for `model`, seeded from an offered candidate.
 * Returns CANCEL if the user backs out at any step — the caller then backs out of the whole leaf.
 */
async function editResolution(
  ctx: ReplContext,
  player: string,
  model: ResolutionModel,
  seed: ResolutionSelection | undefined,
): Promise<Cancelable<ResolutionSelection>> {
  const free = freeNoticeLine(model)
  if (free) ctx.printer.println(free)

  switch (model.kind) {
    case 'none':
      return CANCEL

    case 'gainUnits': {
      const seeded = seed?.kind === 'gainUnits' ? seed : undefined
      const opt = await pickFrom(
        ctx,
        'which printed option?',
        model.options,
        model.options.items.map((o) => ({ name: o.label, value: o.index })),
      )
      if (opt === CANCEL) return CANCEL
      const optionIndex = 'pick' in opt ? opt.pick : await askInt('option index', seeded?.optionIndex ?? 0)
      if (optionIndex === CANCEL) return CANCEL
      const area = await askArea(ctx, 'gain the units where?', model.destinations, seeded)
      if (area === CANCEL) return CANCEL
      return { kind: 'gainUnits', optionIndex, ...area }
    }

    case 'gainTransports': {
      const seeded = seed?.kind === 'gainTransports' ? new Set(seed.routes) : new Set<RouteId>()
      ctx.printer.println(`choose ${model.count} different route(s)`)
      const notice = capNoticeLine(model.routes)
      if (notice) ctx.printer.println(notice)
      const picked = await checkbox<RouteId>(
        'gain a transport on which route(s)?',
        model.routes.items.map((r) => ({ name: r.label, value: r.id, checked: seeded.has(r.id) })),
      )
      if (picked === CANCEL) return CANCEL
      return { kind: 'gainTransports', routes: picked }
    }

    case 'depleteAreas': {
      const seeded = new Set((seed?.kind === 'depleteAreas' ? seed.areas : []).map((a) => `${a.planet}|${a.areaIndex}`))
      ctx.printer.println(
        `choose ${model.optional ? `up to ${model.max}` : `exactly ${model.max}`} resource area(s)`,
      )
      const notice = capNoticeLine(model.areas)
      if (notice) ctx.printer.println(notice)
      const picked = await checkbox<number>(
        'deplete which area(s)?',
        model.areas.items.map((a, i) => ({
          name: a.label,
          value: i,
          checked: seeded.has(`${a.id.planet}|${a.id.areaIndex}`),
        })),
      )
      if (picked === CANCEL) return CANCEL
      return { kind: 'depleteAreas', areas: picked.map((i) => model.areas.items[i]!.id) }
    }

    case 'undepleteArea': {
      const notice = capNoticeLine(model.areas)
      if (notice) ctx.printer.println(notice)
      const sel = await select<number>('remove a partial depletion from which area?', [
        { name: '[none — decline the undeplete]', value: -1 },
        ...model.areas.items.map((a, i) => ({ name: a.label, value: i })),
      ])
      if (sel === CANCEL) return CANCEL
      return { kind: 'undepleteArea', area: sel < 0 ? null : model.areas.items[sel]!.id }
    }

    case 'relocateTransports': {
      // Repeated `select`s, one per transport — the map prompt doc 03 §7.3 explicitly declines
      // to add to `prompts.ts`.
      const seeded = new Map(
        (seed?.kind === 'relocateTransports' ? seed.moves : []).map(
          (m) => [`${m.transport.owner}#${m.transport.index}`, m.route] as const,
        ),
      )
      ctx.printer.println(`move up to ${model.max} of your transports`)
      const notice = capNoticeLine(model.transports)
      if (notice) ctx.printer.println(notice)
      const moves: { transport: TransportId; route: RouteId }[] = []
      for (const t of model.transports.items) {
        const suggested = seeded.get(`${t.id.owner}#${t.id.index}`)
        const sel = await select<RouteId | -1>(`${t.label} → which route?`, [
          { name: '[leave in place]', value: -1 },
          ...model.routes.items.map((r) => ({
            name: r.id === suggested ? `${r.label} (offered)` : r.label,
            value: r.id,
          })),
        ])
        if (sel === CANCEL) return CANCEL
        if (sel !== -1) moves.push({ transport: t.id, route: sel })
      }
      return { kind: 'relocateTransports', moves }
    }

    case 'chooseRoute': {
      const route = await askRoute(ctx, 'destroy transports on which route?', model.routes, seed?.kind === 'chooseRoute' ? seed.route : undefined)
      if (route === CANCEL) return CANCEL
      return { kind: 'chooseRoute', route }
    }

    case 'swapZAxis': {
      // Two ordered endpoint picks, again two plain `select`s rather than a new primitive.
      const rows = model.ends.items.map((e, i) => ({ name: e.label, value: i }))
      const notice = capNoticeLine(model.ends)
      if (notice) ctx.printer.println(notice)
      const a = await select<number>('swap which endpoint…', rows)
      if (a === CANCEL) return CANCEL
      const b = await select<number>('…with which other endpoint?', rows)
      if (b === CANCEL) return CANCEL
      const endA = model.ends.items[a]!
      const endB = model.ends.items[b]!
      return {
        kind: 'swapZAxis',
        routeA: endA.route,
        routeAMajorEnd: endA.majorEnd,
        routeB: endB.route,
        routeBMajorEnd: endB.majorEnd,
      }
    }

    case 'relocateUnits': {
      const seeded = new Set((seed?.kind === 'relocateUnits' ? seed.units : []).map((u) => `${u.type}#${u.index}`))
      ctx.printer.println(`move up to ${model.max} unit(s) from one area`)
      const notice = capNoticeLine(model.units)
      if (notice) ctx.printer.println(notice)
      const picked = await checkbox<number>(
        'move which unit(s)?',
        model.units.items.map((u, i) => ({
          name: u.label,
          value: i,
          checked: seeded.has(`${u.id.type}#${u.id.index}`),
        })),
      )
      if (picked === CANCEL) return CANCEL
      const units: UnitId[] = picked.map((i) => model.units.items[i]!.id)
      const area = await askArea(ctx, 'move them where?', model.destinations, seed?.kind === 'relocateUnits' ? seed : undefined)
      if (area === CANCEL) return CANCEL
      return { kind: 'relocateUnits', units, ...area }
    }

    case 'purchaseBuildingOrModule': {
      const sel = await pickFrom(
        ctx,
        'purchase which building or module?',
        model.upgrades,
        model.upgrades.items.map((u, i) => ({ name: u.label, value: i })),
      )
      if (sel === CANCEL) return CANCEL
      if (!('pick' in sel)) {
        ctx.printer.println('(no manual upgrade entry — use `compose PlayEventCard` for a hand-built resolution)')
        return CANCEL
      }
      const chosen = model.upgrades.items[sel.pick]!
      const payment = await maybeEditPayment(ctx, player, chosen.payment, model.free, {
        cost: chosen.cost,
        hint: purchaseCostHint(model, chosen),
        discounted: model.discount === 'oneResource',
      })
      if (payment === CANCEL) return CANCEL
      return { kind: 'purchaseBuildingOrModule', upgrade: chosen.upgrade, payment }
    }

    case 'purchaseTechnology': {
      const sel = await pickFrom(
        ctx,
        'take which technology?',
        model.techs,
        model.techs.items.map((t, i) => ({ name: t.label, value: i })),
      )
      if (sel === CANCEL) return CANCEL
      if (!('pick' in sel)) {
        ctx.printer.println('(no manual technology entry — use `compose PlayEventCard` for a hand-built resolution)')
        return CANCEL
      }
      const chosen = model.techs.items[sel.pick]!
      let addOneToHand = false
      if (model.addOneToHandAllowed) {
        const answer = await select<boolean>('add one of the gained cards directly to hand?', [
          { name: 'no', value: false },
          { name: 'yes', value: true },
        ])
        if (answer === CANCEL) return CANCEL
        addOneToHand = answer
      }
      const payment = await maybeEditPayment(ctx, player, chosen.payment, model.free, {
        cost: chosen.cost,
        hint: purchaseCostHint(model, chosen),
        discounted: model.discount === 'oneResource',
      })
      if (payment === CANCEL) return CANCEL
      return { kind: 'purchaseTechnology', techName: chosen.techName, payment, addOneToHand }
    }

    case 'chooseOpponentsEventCard': {
      const notice = capNoticeLine(model.cards)
      if (notice) ctx.printer.println(notice)
      const sel = await select<EventCardId>(
        'target which event card?',
        model.cards.items.map((c) => ({ name: c.label, value: c.id })),
      )
      if (sel === CANCEL) return CANCEL
      return { kind: 'chooseOpponentsEventCard', card: sel }
    }

    case 'endDrawsNear': {
      // §7.4: no recursion this iteration. Cards that would need a resolution of their own are
      // named but not offered — the engine already enumerated prepared candidates for them, and
      // those are reachable from the collapsed leaf's own candidate list.
      if (model.needingResolution.length > 0) {
        ctx.printer.println(
          `(not offered here — ${model.needingResolution
            .map((c) => c.label)
            .join(', ')} would each need a resolution of their own; pick a prepared candidate from the menu instead)`,
        )
      }
      const notice = capNoticeLine(model.executable)
      if (notice) ctx.printer.println(notice)
      const sel = await select<EventCardId | -1>('The End Draws Near — which branch?', [
        { name: `take ${model.conquestPoints} conquest point(s)`, value: -1 },
        ...model.executable.items.map((c) => ({ name: `execute ${c.label} instead`, value: c.id })),
      ])
      if (sel === CANCEL) return CANCEL
      return { kind: 'endDrawsNear', executeCard: sel === -1 ? null : sel }
    }

    case 'tokensAndTechnology': {
      // BW11 Encrypted Data Chip / Xel'Naga Artifact: a pick among the engine's own candidates.
      const notice = capNoticeLine(model.options)
      if (notice) ctx.printer.println(notice)
      const sel = await select<number>(
        model.technology ? `tokens, then the free technology "${model.technology}"?` : 'tokens, then the free technology?',
        model.options.items.map((o, i) => ({ name: o.label, value: i })),
      )
      if (sel === CANCEL) return CANCEL
      const chosen = model.options.items[sel]!
      return { kind: 'tokensAndTechnology', chosenTokenType: chosen.chosenTokenType, takeTechnology: chosen.takeTechnology }
    }

    case 'defendOrder': {
      // BW11 Fortified Position: the Defend order's area. Units move in afterwards, through the
      // ordinary Defend-order commands the menu then offers.
      const area = await askArea(
        ctx,
        'place the Defend order in which friendly area?',
        model.areas,
        seed?.kind === 'defendOrder' ? seed : undefined,
      )
      if (area === CANCEL) return CANCEL
      return { kind: 'defendOrder', ...area }
    }

    case 'executeLeadershipCard': {
      // BW11 Inspiring Leadership: the card first, then one area per placement its effect makes.
      const notice = capNoticeLine(model.cards)
      if (notice) ctx.printer.println(notice)
      if (model.cards.items.length === 0) {
        ctx.printer.println('(no unused Stage II Leadership card was offered — use `compose PlayEventCard` for a hand-built resolution)')
        return CANCEL
      }
      const seeded = seed?.kind === 'executeLeadershipCard' ? seed : undefined
      const rows = model.cards.items.map((c, i) => ({ name: c.label, value: i }))
      const seededIndex = seeded ? model.cards.items.findIndex((c) => idKey(c.card) === idKey(seeded.card)) : -1
      if (seededIndex > 0) rows.unshift(rows.splice(seededIndex, 1)[0]!)
      const sel = await select<number>('execute which of your unused Stage II Leadership cards?', rows)
      if (sel === CANCEL) return CANCEL
      const chosen = model.cards.items[sel]!
      const seededPlacements = seeded && idKey(seeded.card) === idKey(chosen.card) ? seeded.placements : []
      const noun = chosen.placementNoun ?? 'placement'
      const placements: LeadershipCardPlacement[] = []
      for (let i = 0; i < chosen.placementCount; i++) {
        const message =
          chosen.placementCount > 1
            ? `${noun} ${i + 1} of ${chosen.placementCount} — which area?`
            : `place the ${noun} in which area?`
        const area = await askArea(ctx, message, chosen.areas, seededPlacements[i])
        if (area === CANCEL) return CANCEL
        let destroyedForFigure: UnitId | null = null
        if (chosen.figures.items.length > 0) {
          // `HERO-BW-050`: no unbuilt figure is left, so one of your own on the board makes way.
          const figureNotice = capNoticeLine(chosen.figures)
          if (figureNotice) ctx.printer.println(figureNotice)
          const fig = await select<number>(
            'no unbuilt figure left — destroy which of yours for it?',
            chosen.figures.items.map((f, j) => ({ name: f.label, value: j })),
          )
          if (fig === CANCEL) return CANCEL
          destroyedForFigure = chosen.figures.items[fig]!.id
        }
        placements.push({ planet: area.planet, areaIndex: area.areaIndex, destroyedForFigure })
      }
      return { kind: 'executeLeadershipCard', card: chosen.card, placements }
    }
  }
}

/**
 * Offer the suggested payment as-is, or open the shared payment editor on it.
 *
 * `hint` states the printed cost AND the discount in force, so a suggestion that deliberately
 * comes in one resource under the printed price doesn't read as a bug. Editing stays completely
 * unguarded: the engine's `IncorrectResourcePayment` is still the only authority, and deviating
 * into one is a supported thing to do here.
 */
async function maybeEditPayment(
  ctx: ReplContext,
  player: string,
  canonical: PaymentWire,
  free: boolean,
  opts?: { cost?: Cost; hint?: string; discounted?: boolean },
): Promise<Cancelable<PaymentWire>> {
  if (opts?.hint) ctx.printer.println(opts.hint)
  const accept = free
    ? 'accept (free — the offered payment is empty)'
    : opts?.discounted
      ? 'accept the offered payment (discounted by 1 resource)'
      : 'accept the offered payment'
  const sel = await select<'keep' | 'edit'>('payment for this purchase', [
    { name: accept, value: 'keep' },
    { name: '[edit payment]', value: 'edit' },
  ])
  if (sel === CANCEL) return CANCEL
  if (sel === 'keep') return canonical
  const edited = await editPaymentWire(ctx, player, canonical, free ? undefined : opts?.cost, {
    freeNotice: free ? 'free — payment must be empty' : undefined,
    hint: opts?.hint,
  })
  if (edited === CANCEL) return CANCEL
  return 'payment' in edited ? edited.payment : canonical
}

/**
 * The resolution editor for both resolution-bearing commands — the selection step behind a
 * collapsed menu leaf. `PlayEventCard` carries a batch of `cards`; `ResolveDrawnEventCard`
 * (rulesEngine cf028d6) carries the single `card` Accelerated Progress drew. Both are driven
 * through {@link resolvedCardsOf} rather than reading either field directly.
 *
 * This is where doc 03 §7.2.1's laziness pays off: grouping produced ONE leaf per card choice
 * without ever inspecting a candidate's nested resolution, and the candidate list is fetched
 * here, once, only for the branch the user actually opened.
 */
export async function runResolutionEditor<T extends PlayEventCard | ResolveDrawnEventCard>(
  ctx: ReplContext,
  cmd: T,
): Promise<Cancelable<T>> {
  const { view } = await ctx.session.view()
  const catalog = ctx.session.catalog
  const legal: Command[] = await ctx.session.legalCommands().catch(() => [])
  let current = cmd
  const done: EventCardId[] = []
  const rctx = { view, catalog, player: cmd.player }

  // `nextResolutionStep` walks the command's own cards and then any card one of them executes
  // (The End Draws Near / Informant → the executed card's own resolution).
  for (let step = nextResolutionStep(current, done, legal, rctx); step; step = nextResolutionStep(current, done, legal, rctx)) {
    const { card, candidates, models } = step
    if (step.executedBy !== undefined) {
      ctx.printer.println(
        `${labelEventCardForViewer(step.executedBy, view, catalog)} executes ${labelEventCardForViewer(card, view, catalog)} — resolve it too`,
      )
    }

    let model = models[0]!
    if (models.length > 1) {
      // The two printed-OR designs (Invasion Preparation, Emergency Rerouting): pick the branch
      // before the shape it needs.
      const branch = await select<number>(
        'which printed branch?',
        models.map((m, i) => ({ name: branchLabel(m), value: i })),
      )
      if (branch === CANCEL) return CANCEL
      model = models[branch]!
    }

    const selection = await editResolution(ctx, cmd.player, model, seedSelection(model, candidates))
    if (selection === CANCEL) return CANCEL
    current = withResolution(current, card, toResolution(model, selection))
    done.push(card)
  }
  return pruneUnreachedResolutions(current, done, catalog)
}

function branchLabel(model: ResolutionModel): string {
  switch (model.kind) {
    case 'gainUnits':
      return 'gain units'
    case 'gainTransports':
      return `gain ${model.count} transport(s)`
    case 'relocateTransports':
      return `move up to ${model.max} of your transports`
    default:
      return model.kind
  }
}
