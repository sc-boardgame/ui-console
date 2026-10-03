// The submit path shared by the do-menu and the manual composer (plan §7.5–7.6):
// `confirmAndSend` shows the exact wire JSON, optionally runs an editor, then POSTs and
// renders the result. `runManualCompose` walks a command's fields field-by-field.
// `runSend` posts arbitrary JSON verbatim.

import type { Command } from '../core/model/commands.js'
import type { CommandType } from '../core/model/commands.js'
import type { NavigationRoute, PlayerView } from '../core/model/view.js'
import { COMMAND_SPECS } from '../core/commands/catalogOfCommands.js'
import type { FieldSpec } from '../core/commands/catalogOfCommands.js'
import { labelCommand } from '../core/commands/labels.js'
import { toWireJson, wireForDisplay } from '../core/commands/serialize.js'
import { parseScalar, subFieldsOf, suggestionsFor } from '../core/commands/composer.js'
import type { ComposerCtx, SubField } from '../core/commands/composer.js'
import { formatRejection } from '../core/format/rejection.js'
import { CANCEL, confirm, input, select } from './prompts.js'
import type { Cancelable } from './prompts.js'
import { green, red } from './ansi.js'
import { fmtCtx, labelCtx } from './context.js'
import type { ReplContext } from './context.js'
import {
  runAreaListEditor,
  runResourceCardSetEditor,
  runCardSetEditor,
  runPaymentEditor,
  runResolutionEditor,
  runUnitListEditor,
} from './editors.js'
import { logSent } from './logger.js'

type SendOutcome = 'sent' | 'back'

/** Confirmation screen + submit + result rendering (FR-5.5/5.6). Returns whether it sent. */
export async function confirmAndSend(
  ctx: ReplContext,
  command: Command,
  opts?: { autoEdit?: boolean },
): Promise<SendOutcome> {
  let current = command
  const spec = COMMAND_SPECS[current['@type']]
  const editable = spec?.editable ?? []

  // A collapsed menu leaf stands in for many list-field variants — the editor IS the
  // selection step, so open it before showing any confirmation (backing out backs out).
  if (opts?.autoEdit && editable.length > 0) {
    const edited = await runEditor(ctx, current, editable)
    if (edited === CANCEL) return 'back'
    current = edited
  }

  let stickyLines: string[] = [] // e.g. a rejection — must survive the play-frame redraw
  for (;;) {
    if (ctx.frameRedraw) await ctx.frameRedraw()
    ctx.printer.printLines(stickyLines)
    const { routes, view } = await currentLabelInputs(ctx)
    ctx.printer.println(labelCommand(current, labelCtx(ctx, routes, view)))
    let wire: Record<string, unknown>
    try {
      wire = toWireJson(current)
    } catch (err) {
      ctx.printer.println(red(`✗ cannot serialize command: ${(err as Error).message}`))
      return 'back'
    }
    // No current command carries a secret value on its wire (RevealOrder's `order` id — the last
    // such case — was replaced by a plain public `planet` in engine commit bf6039b), so
    // `wireForDisplay` never masks today; the call stays as the one seam a future secret-bearing
    // field would need.
    const { display } = wireForDisplay(wire)
    ctx.printer.println(JSON.stringify(display, null, 2))

    let send = ctx.yes
    if (!ctx.yes) {
      const choices = [
        { name: 'Send', value: 'send' as const },
        ...(editable.length > 0 ? [{ name: 'Edit', value: 'edit' as const }] : []),
        { name: 'Back', value: 'back' as const },
      ]
      const sel = await select('confirm command', choices)
      if (sel === CANCEL || sel === 'back') return 'back'
      if (sel === 'edit') {
        const edited = await runEditor(ctx, current, editable)
        if (edited !== CANCEL) current = edited
        continue
      }
      send = true
    }

    if (send) {
      logSent(ctx, wire)
      const result = await ctx.session.submit(current)
      if (result.ok) {
        ctx.printer.println(green('✓ command accepted'))
        return 'sent'
      }
      const rejection = formatRejection(result.rejection, fmtCtx(ctx))
      if (ctx.yes) {
        ctx.printer.printLines(rejection)
        return 'back'
      }
      if (editable.length === 0) {
        // Nothing on this command the user could fix here — bail back to the menu (which
        // auto-refreshes its legal list), surfacing the rejection above its next render.
        // Re-confirming a dead command would only loop rejections (the stale-menu trap).
        ctx.stickyNotice = rejection
        return 'back'
      }
      // Editable (e.g. payment): loop back to the confirmation so the user can edit; the
      // rejection is re-printed at the top of the next round, surviving any frame redraw.
      stickyLines = rejection
    }
  }
}

async function runEditor(ctx: ReplContext, cmd: Command, editable: readonly string[]): Promise<Cancelable<Command>> {
  let aspect = editable[0]!
  if (editable.length > 1) {
    const sel = await select(
      'which aspect to edit',
      editable.map((a) => ({ name: a, value: a })),
    )
    if (sel === CANCEL) return CANCEL
    aspect = sel
  }
  switch (aspect) {
    case 'payment':
      return runPaymentEditor(ctx, cmd as Parameters<typeof runPaymentEditor>[1])
    case 'cardSet':
      return runCardSetEditor(ctx, cmd as Parameters<typeof runCardSetEditor>[1])
    case 'unitList':
      return runUnitListEditor(ctx, cmd as Parameters<typeof runUnitListEditor>[1])
    case 'areaList':
      return runAreaListEditor(ctx, cmd as Parameters<typeof runAreaListEditor>[1])
    case 'resourceCardSet':
      return runResourceCardSetEditor(ctx, cmd as Parameters<typeof runResourceCardSetEditor>[1])
    case 'eventCardResolution':
      return runResolutionEditor(ctx, cmd as Parameters<typeof runResolutionEditor>[1])
    default:
      return CANCEL
  }
}

// ── manual composer (§7.5) ───────────────────────────────────────────────────

/** Resolve a (possibly abbreviated) command type name against the roster. */
export function resolveCommandType(name: string): CommandType | undefined {
  const keys = Object.keys(COMMAND_SPECS) as CommandType[]
  const exact = keys.find((k) => k.toLowerCase() === name.toLowerCase())
  if (exact) return exact
  const prefix = keys.filter((k) => k.toLowerCase().startsWith(name.toLowerCase()))
  return prefix.length === 1 ? prefix[0] : undefined
}

export async function runManualCompose(ctx: ReplContext, typeName: string | undefined): Promise<SendOutcome> {
  if (!typeName) {
    ctx.printer.println('usage: compose <CommandType>')
    return 'back'
  }
  const type = resolveCommandType(typeName)
  if (!type) {
    ctx.printer.println(`unknown command type '${typeName}'`)
    return 'back'
  }
  const spec = COMMAND_SPECS[type]

  const seat = ctx.session.activeSeat
  const playerRaw = await input('player (the seat this acts as)', seat ?? '')
  if (playerRaw === CANCEL) return 'back'

  const composerCtx: ComposerCtx = {
    view: (await ctx.session.view().catch(() => undefined))?.view,
    catalog: ctx.session.catalog,
    seat: seat ?? undefined,
  }

  const cmd: Record<string, unknown> = { '@type': type, player: playerRaw }
  for (const field of spec.fields) {
    const value = await promptFieldValue(ctx, field, composerCtx)
    if (value === CANCEL) return 'back'
    cmd[field.name] = value
  }
  return confirmAndSend(ctx, cmd as unknown as Command)
}

async function promptFieldValue(
  ctx: ReplContext,
  field: FieldSpec,
  composerCtx: ComposerCtx,
): Promise<Cancelable<unknown>> {
  // Editor-driven / collection kinds get a sensible default here; the confirmation screen
  // exposes the matching editor for the ones that have one.
  switch (field.kind) {
    case 'payment':
      return []
    case 'cardIdSet':
    case 'unitIdList':
    // Return To Aiur's two sets: carried verbatim from `legal-commands`; start empty here.
    case 'transportIdSet':
    case 'routeIdSet':
      return []
    // `PlayEventCard.resolutions`: a map of `@kind`-tagged 13-variant unions. Prompting it
    // sub-field-wise would be a strictly worse experience than the editor the confirmation
    // screen already offers for the `eventCardResolution` aspect — so it starts empty
    // (`[]`, never a missing field: the strict decoder rejects that) and the editor fills it.
    case 'eventCardResolutionMap':
      return []
    case 'intList': {
      const raw = await input(field.prompt, '')
      return raw === CANCEL ? CANCEL : parseScalar('intList', raw)
    }
    case 'eventCardIdList': {
      const suggestions = suggestionsFor(field, composerCtx)
      if (suggestions.length > 0) {
        type CardsPick = { pick: unknown } | { manual: true }
        const sel = await select<CardsPick>(field.prompt, [
          ...suggestions.map((s) => ({ name: s.label, value: { pick: s.value } as CardsPick })),
          { name: '[enter manually — comma-separated ids]', value: { manual: true } as CardsPick },
        ])
        if (sel === CANCEL) return CANCEL
        if ('pick' in sel) return sel.pick
      }
      const raw = await input(`${field.prompt} (comma-separated ids)`, '')
      return raw === CANCEL ? CANCEL : parseScalar('eventCardIdList', raw)
    }
    default:
      break
  }

  if (field.optional) {
    const setIt = await confirm(`set optional field '${field.name}'?`, false)
    if (setIt === CANCEL) return CANCEL
    if (!setIt) return null
  }

  const suggestions = suggestionsFor(field, composerCtx)
  if (suggestions.length > 0) {
    type Pick = { pick: unknown } | { manual: true }
    const sel = await select<Pick>(field.prompt, [
      ...suggestions.map((s) => ({ name: s.label, value: { pick: s.value } as Pick })),
      { name: '[enter manually]', value: { manual: true } as Pick },
    ])
    if (sel === CANCEL) return CANCEL
    if ('pick' in sel) return sel.pick
  }

  const subs = subFieldsOf(field.kind)
  if (subs) {
    return buildFromSubFields(ctx, subs)
  }

  const raw = await input(field.prompt, '')
  if (raw === CANCEL) return CANCEL
  return parseScalar(field.kind, raw)
}

async function buildFromSubFields(ctx: ReplContext, subs: SubField[]): Promise<Cancelable<Record<string, unknown>>> {
  const out: Record<string, unknown> = {}
  for (const sub of subs) {
    if (sub.enumValues) {
      const sel = await select(sub.prompt ?? sub.name, sub.enumValues.map((v) => ({ name: v, value: v })))
      if (sel === CANCEL) return CANCEL
      out[sub.name] = sel
      continue
    }
    const raw = await input(sub.prompt ?? sub.name, '')
    if (raw === CANCEL) return CANCEL
    out[sub.name] = sub.kind === 'int' ? Number(raw) : sub.kind === 'bool' ? raw === 'true' : raw
  }
  void ctx
  return out
}

// ── raw sender (§7.6) ─────────────────────────────────────────────────────────

/** Post arbitrary JSON verbatim through the active seat (FR-5.4). `jsonText` already collected. */
export async function runSend(ctx: ReplContext, jsonText: string): Promise<void> {
  const trimmed = jsonText.trim()
  if (!trimmed) {
    ctx.printer.println('usage: send <json>  |  send -')
    return
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch (err) {
    ctx.printer.println(red(`✗ not valid JSON: ${(err as Error).message}`))
    return
  }
  logSent(ctx, parsed)
  const result = await ctx.session.submit(parsed as Command)
  if (result.ok) {
    ctx.printer.println(green('✓ command accepted'))
  } else {
    ctx.printer.printLines(formatRejection(result.rejection, fmtCtx(ctx)))
  }
}

/** Routes + the view itself, for `labelCtx` (the view resolves B3's battle-planet reference
 *  point) — both `undefined` if the view is unreachable. */
async function currentLabelInputs(ctx: ReplContext): Promise<{ routes?: NavigationRoute[]; view?: PlayerView }> {
  try {
    const { view } = await ctx.session.view()
    return { routes: view.state.routes.map((r) => r.value), view }
  } catch {
    return {}
  }
}
