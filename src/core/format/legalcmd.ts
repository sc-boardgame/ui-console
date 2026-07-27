// Legal-commands overview screen (new `ScreenKey`/screen: `legalcmd`) — the currently legal
// commands for whatever situation the game is in. Unlike every other screen builder in this
// directory, `PlayerView` does not carry the legal set: it comes from a separate endpoint
// (`GET /legal-commands`, `CatalogIndex`'s sibling fetch in `session.ts`'s `legalCommands()`),
// so the caller threads it in as its own argument instead of reading it off `view`. `view` is
// still needed (and still optional-in-spirit, hence `| null` rather than a second overload) for
// `LabelCtx.view` — the one thing `labelCommand` needs it for is `describeResolution`'s
// `ChooseOpponentsEventCardChoice`/`ExecuteAnotherEventCardChoice`, which must not name a
// `DrawnUnread` card even when it appears as a resolution's target inside an otherwise-legal
// `PlayEventCard`.
//
// No client-side rulebook: this screen only DISPLAYS what the server offered. It never judges,
// filters, or re-derives legality — the array is rendered as given, grouped and (when large)
// capped for readability, nothing more.
//
// The size problem is real, not theoretical: `LegalCommandGenerator` can offer thousands of
// `PlayEventCard` entries alone (every held card × every candidate resolution × every legal
// 2-card pair) mid-game. Two standing rules apply: never dump every entry, and never silently
// truncate. This reuses resolutionEditor.ts's exact convention (`RESOLUTION_LIST_CAP`,
// `capNoticeLine`'s "showing 200 of 3,412 …" wording) rather than inventing a second one — the
// cap and notice line are per-`@type` group, so one enormous group can't crowd out the rest.

import type { CatalogIndex } from '../catalogIndex.js'
import { ALL_COMMAND_TYPES } from '../commands/catalogOfCommands.js'
import type { LabelCtx } from '../commands/labels.js'
import { labelCommand } from '../commands/labels.js'
import { RESOLUTION_LIST_CAP, capNoticeLine } from '../commands/resolutionEditor.js'
import type { Command, CommandType } from '../model/commands.js'
import { findFrame } from '../model/view.js'
import type { PlayerView } from '../model/view.js'

/** `3,412` — locale-independent thousands grouping (mirrors resolutionEditor.ts's `grouped`;
 *  a locale-aware `toLocaleString` drifts between hosts, which a test would catch flakily). */
function grouped(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Canonical game-flow order (setup → build → research → mobilize → battle → …), the same order
 *  `catalogOfCommands.ts`'s `COMMAND_SPECS` declares every `CommandType` in. A type that
 *  somehow isn't in that table (should never happen — `COMMAND_SPECS` is a `Record<CommandType,
 *  …>`, so it is exhaustive by construction) sorts after every known one instead of throwing. */
function groupOrder(type: CommandType): number {
  const i = ALL_COMMAND_TYPES.indexOf(type)
  return i === -1 ? ALL_COMMAND_TYPES.length : i
}

/** A `LabelCtx` for this screen, mirroring `tui/context.ts`'s `labelCtx` (this is core, not
 *  tui, so it cannot import that helper — the shape is small enough to duplicate here). */
function ctxFor(view: PlayerView | null, catalog: CatalogIndex): LabelCtx {
  return {
    catalog,
    routes: view?.state.routes.map((r) => r.value),
    battlePlanet: view ? findFrame(view, 'BattleFrame')?.planet : undefined,
    view: view ?? undefined,
  }
}

/**
 * `legal` — the raw `Command[]` from `GET /legal-commands`, not read off `view`. Grouped by
 * `@type` with a count per group (`PlaceOrder — 7`), groups ordered by game phase, individual
 * commands rendered through `labelCommand` up to `RESOLUTION_LIST_CAP` per group; a group over
 * the cap keeps its full count in the header and gets a `capNoticeLine` stating exactly how many
 * were omitted — never a silent truncation. Empty input renders one clear line, never a blank
 * screen.
 */
export function buildLegalCommands(legal: Command[], view: PlayerView | null, catalog: CatalogIndex): string[] {
  if (legal.length === 0) return ['no legal commands right now']

  const ctx = ctxFor(view, catalog)

  const byType = new Map<CommandType, Command[]>()
  for (const cmd of legal) {
    const list = byType.get(cmd['@type'])
    if (list) list.push(cmd)
    else byType.set(cmd['@type'], [cmd])
  }
  const types = [...byType.keys()].sort((a, b) => groupOrder(a) - groupOrder(b) || a.localeCompare(b))

  const lines: string[] = [`${grouped(legal.length)} legal command(s):`]
  for (const type of types) {
    const cmds = byType.get(type)!
    lines.push(`${type} — ${grouped(cmds.length)}`)
    const shown = cmds.slice(0, RESOLUTION_LIST_CAP)
    for (const cmd of shown) lines.push(`  · ${labelCommand(cmd, ctx)}`)
    const notice = capNoticeLine({ items: shown, total: cmds.length, noun: `${type} commands` })
    if (notice) lines.push(`  ${notice}`)
  }
  return lines
}
