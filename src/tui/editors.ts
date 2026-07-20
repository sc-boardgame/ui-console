// Interactive editors for the degrees of freedom `legal-commands` deliberately leaves open
// (plan §7.4): payment maps, combat-card discard sets, retreat unit lists, and starting-
// forces area assignments. Each drives the pure core helpers and returns the updated
// command (or CANCEL). No rules are enforced here — the server's rejections are authority.

import type { Command, DiscardCombatCards, PlaceStartingForces, Retreat } from '../core/model/commands.js'
import type { PaymentWire } from '../core/model/commands.js'
import type { CardId, UnitId } from '../core/model/ids.js'
import type { PlayerView } from '../core/model/view.js'
import { FACTION_RACE } from '../core/model/enums.js'
import type { ModuleType, Race } from '../core/model/enums.js'
import {
  buildPaymentOptions,
  clearAll,
  createPaymentState,
  dec,
  inc,
  optionLine,
  reset,
  tallyLine,
  toWire,
} from '../core/commands/paymentEditor.js'
import type { PaymentState } from '../core/commands/paymentEditor.js'
import {
  cardSetChoices,
  retreatUnitChoices,
  startingForcesRows,
  withAreaAssignment,
  withCards,
  withPayment,
  withRetreatUnits,
} from '../core/commands/setEditors.js'
import { CANCEL, checkbox, input, select } from './prompts.js'
import type { Cancelable } from './prompts.js'
import type { ReplContext } from './context.js'

type Editable = Command & { payment: PaymentWire }

/** Payment editor (§7.4.1): +/- per card, reset/clear, live tally. */
export async function runPaymentEditor(ctx: ReplContext, cmd: Editable): Promise<Cancelable<Editable>> {
  const { view } = await ctx.session.view()
  const player = cmd.player
  const options = buildPaymentOptions(view, player, ctx.session.catalog)
  const state = createPaymentState(cmd.payment, options)

  // Optional cost context from the catalog (best-effort — used only for the tally hint).
  // Recomputed inside the loop: BuildWorkers' cost scales with its editable count.
  let cost = costFor(ctx, cmd, view)

  type PayAction =
    | { kind: 'card'; key: string }
    | { kind: 'count' }
    | { kind: 'reset' }
    | { kind: 'clear' }
    | { kind: 'done' }
    | { kind: 'cancel' }

  for (;;) {
    if (ctx.frameRedraw) await ctx.frameRedraw()
    ctx.printer.println(tallyLine(state, cost))
    const choices: { name: string; value: PayAction }[] = [
      ...options.map((o) => ({
        name: optionLine(o, state.amounts.get(o.key) ?? 0),
        value: { kind: 'card', key: o.key } as PayAction,
      })),
      ...(cmd['@type'] === 'BuildWorkers'
        ? [{ name: `[edit worker count = ${(cmd as { count?: number }).count ?? 0}]`, value: { kind: 'count' } as PayAction }]
        : []),
      { name: '[reset to suggested]', value: { kind: 'reset' } },
      { name: '[clear all]', value: { kind: 'clear' } },
      { name: '[done]', value: { kind: 'done' } },
      { name: '[cancel]', value: { kind: 'cancel' } },
    ]
    const sel = await select<PayAction>('payment', choices)
    if (sel === CANCEL || sel.kind === 'cancel') return CANCEL
    if (sel.kind === 'done') return withPayment(cmd, toWire(state))
    if (sel.kind === 'reset') {
      reset(state)
      continue
    }
    if (sel.kind === 'clear') {
      clearAll(state)
      continue
    }
    if (sel.kind === 'count') {
      const raw = await input('worker count', String((cmd as { count?: number }).count ?? 0))
      if (raw !== CANCEL) {
        const n = Number(raw)
        if (!Number.isNaN(n)) {
          cmd = { ...cmd, count: n } as Editable
          cost = costFor(ctx, cmd, view)
        }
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

function costFor(
  ctx: ReplContext,
  cmd: Editable,
  view: PlayerView,
): { mineral: number; gas: number } | undefined {
  const cat = ctx.session.catalog
  if (!cat) return undefined
  const race = (() => {
    const faction = view.state.players.find((p) => p.key === cmd.player)?.value.faction
    return faction ? FACTION_RACE[faction] : undefined
  })()
  switch (cmd['@type']) {
    case 'PurchaseBuildingOrModule': {
      const u = (cmd as { upgrade?: { '@kind': string; id: unknown } }).upgrade
      if (u?.['@kind'] === 'Building' && typeof u.id === 'string') return cat.building(u.id)?.cost
      if (u?.['@kind'] === 'Module' && u.id && typeof u.id === 'object') {
        const id = u.id as { race: Race; type: ModuleType }
        return cat.module(id.race, id.type)?.cost
      }
      return undefined
    }
    case 'BuildUnit': {
      const unit = (cmd as { unit?: string }).unit
      return unit ? cat.unit(unit)?.cost : undefined
    }
    case 'BuildWorkers': {
      if (!race) return undefined
      const per = cat.workerDef(race)?.cost
      const count = (cmd as { count?: number }).count ?? 1
      return per ? { mineral: per.mineral * count, gas: per.gas * count } : undefined
    }
    case 'BuildTransport':
      return race ? cat.transportDef(race)?.cost : undefined
    case 'BuildBase':
      return race ? cat.baseDef(race)?.cost : undefined
    default:
      return undefined
  }
}

/** Combat-card discard set editor (§7.4.2). */
export async function runCardSetEditor(ctx: ReplContext, cmd: DiscardCombatCards): Promise<Cancelable<DiscardCombatCards>> {
  const { view } = await ctx.session.view()
  const choices = cardSetChoices(view, cmd.cards, ctx.session.catalog)
  if (choices.length === 0) {
    ctx.printer.println('(no cards in hand to discard)')
    return cmd
  }
  const picked = await checkbox<number>(
    'select cards to discard',
    choices.map((c) => ({ name: c.label, value: c.value, checked: c.checked })),
  )
  if (picked === CANCEL) return CANCEL
  return withCards(cmd, picked as CardId[])
}

/** Retreat unit-list editor (§7.4.3), plus optional route/dest edits. */
export async function runUnitListEditor(ctx: ReplContext, cmd: Retreat): Promise<Cancelable<Retreat>> {
  const { view } = await ctx.session.view()
  const choices = retreatUnitChoices(view, cmd.units, ctx.session.catalog)
  if (choices.length === 0) {
    ctx.printer.println('(no eligible units to retreat)')
    return cmd
  }
  const picked = await checkbox<UnitId>(
    'select units to retreat',
    choices.map((c) => ({ name: c.label, value: c.value, checked: c.checked })),
  )
  if (picked === CANCEL) return CANCEL
  let next = withRetreatUnits(cmd, picked as UnitId[])

  const destRaw = await input('destination area index', String(cmd.destAreaIndex))
  if (destRaw === CANCEL) return CANCEL
  const dest = Number(destRaw)
  if (!Number.isNaN(dest)) next = { ...next, destAreaIndex: dest }
  return next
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
