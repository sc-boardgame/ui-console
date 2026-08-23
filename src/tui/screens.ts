// Thin glue between the session and the core screen builders (plan §8): each function
// fetches the view/status/log it needs and prints the right core screen through the
// Printer, honouring a `--raw` JSON variant (FR-4.10).

import type { StreamState } from '../core/sse/stream.js'
import { formatStatusLine, subFrameLabel } from '../core/format/status.js'
import { buildBoard } from '../core/format/board.js'
import { buildPlanetDetail } from '../core/format/planet.js'
import { buildPlayer } from '../core/format/player.js'
import { buildHand } from '../core/format/hand.js'
import { buildBattle } from '../core/format/battle.js'
import { buildSetup } from '../core/format/setup.js'
import { buildResearch } from '../core/format/research.js'
import { buildEventCards } from '../core/format/eventcards.js'
import { buildLegalCommands } from '../core/format/legalcmd.js'
import { formatEvent } from '../core/format/event.js'
import { labelCommand } from '../core/commands/labels.js'
import { toWireJson } from '../core/commands/serialize.js'
import type { CatalogIndex } from '../core/catalogIndex.js'
import { dim } from './ansi.js'
import { fmtCtx, labelCtx } from './context.js'
import type { ReplContext } from './context.js'

/** Map the stream state to the status-line connection segment selector. */
export function connectionLabel(state: StreamState): string {
  switch (state) {
    case 'live':
      return 'live'
    case 'connecting':
    case 'reconnecting':
      return 'reconnecting'
    case 'bootstrapRequired':
      return 'resyncing'
    default:
      return 'offline'
  }
}

function raw(ctx: ReplContext, value: unknown): void {
  ctx.printer.println(JSON.stringify(value, null, 2))
}

export async function showStatus(ctx: ReplContext): Promise<void> {
  const status = await ctx.session.status()
  // The sub-frame suffix (`EXECUTION · research`) needs the full view, which only exists
  // once a seat is held — `status` itself must keep working seatless (it's `handleEmpty`'s
  // own fallback before any seat is added), so this is best-effort.
  let subFrame: string | undefined
  if (ctx.session.activeSeat) {
    try {
      const { view } = await ctx.session.view()
      subFrame = subFrameLabel(view)
    } catch {
      subFrame = undefined
    }
  }
  const line = formatStatusLine(status, {
    activeSeat: ctx.session.activeSeat,
    hotseat: ctx.session.hotseatEnabled,
    connection: ctx.session.activeSeat ? connectionLabel(ctx.session.connectionState) : undefined,
    lastSeq: ctx.session.lastSeq,
    subFrame,
  })
  ctx.printer.println(line)
}

export async function showBoard(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildBoard(view, ctx.session.catalog))
}

export async function showPlanet(ctx: ReplContext, planetId: string | undefined, isRaw: boolean): Promise<void> {
  if (!planetId) return ctx.printer.println('usage: planet <id>')
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildPlanetDetail(planetId, view, ctx.session.catalog))
}

export async function showPlayer(ctx: ReplContext, player: string | undefined, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  const target = player ?? ctx.session.activeSeat ?? view.player
  ctx.printer.printLines(buildPlayer(target, view, ctx.session.catalog))
}

export async function showHand(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildHand(view, ctx.session.catalog))
}

export async function showBattle(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildBattle(view, ctx.session.catalog))
}

export async function showSetup(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildSetup(view, ctx.session.catalog))
}

export async function showResearch(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildResearch(view, ctx.session.catalog))
}

export async function showEventCards(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const { view } = await ctx.session.view()
  if (isRaw) return raw(ctx, view)
  ctx.printer.printLines(buildEventCards(view, ctx.session.catalog))
}

export async function showView(ctx: ReplContext): Promise<void> {
  const { view } = await ctx.session.view()
  raw(ctx, view)
}

export function showEvents(ctx: ReplContext, n: number, isRaw: boolean): void {
  const all = ctx.session.eventLog()
  const slice = all.slice(Math.max(0, all.length - n))
  if (slice.length === 0) {
    ctx.printer.println('(no events yet)')
    return
  }
  if (isRaw) return raw(ctx, slice)
  const fc = fmtCtx(ctx)
  for (const { seq, event } of slice) {
    ctx.printer.println(`${dim(String(seq).padStart(5))}  ${formatEvent(event, fc)}`)
  }
}

export async function showLegal(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const commands = await ctx.session.legalCommands()
  if (isRaw) return raw(ctx, commands.map((c) => toWireJson(c)))
  if (commands.length === 0) {
    ctx.printer.println('(no legal commands — not your turn, or nothing to do)')
    return
  }
  const { view } = await ctx.session.view().catch(() => ({ view: undefined }))
  const lc = labelCtx(ctx, view?.state.routes.map((r) => r.value), view)
  for (const cmd of commands) ctx.printer.println(`· ${labelCommand(cmd, lc)}`)
}

/**
 * The `legalcmd` Overview screen: legal commands grouped by `@type` with counts, capped per
 * group (never silently truncated). `buildLegalCommands` needs a `CatalogIndex` unconditionally
 * (unlike the other screen builders, which take it as optional) — `loadCatalog()` guarantees one
 * rather than falling back to a degraded no-catalog render, since a legal-commands listing
 * without id→name resolution would be far less useful than the other screens' raw-id fallback.
 */
export async function showLegalCmd(ctx: ReplContext, isRaw: boolean): Promise<void> {
  const commands = await ctx.session.legalCommands()
  if (isRaw) return raw(ctx, commands.map((c) => toWireJson(c)))
  const { view } = await ctx.session.view().catch(() => ({ view: undefined }))
  const catalog = await ctx.session.loadCatalog()
  ctx.printer.printLines(buildLegalCommands(commands, view ?? null, catalog))
}

// ── catalog browser (§8.9) ─────────────────────────────────────────────────────

export function showCat(ctx: ReplContext, what: string | undefined, query: string | undefined): void {
  const cat = ctx.session.catalog
  if (!cat) return ctx.printer.println('catalog not loaded')
  if (!what) return ctx.printer.println('usage: cat <unit|card|planet|building|module|faction|search> [query]')

  switch (what) {
    case 'unit':
      return catUnit(ctx, cat, query)
    case 'card':
      return catCard(ctx, cat, query)
    case 'planet':
      return catPlanet(ctx, cat, query)
    case 'building':
      return catBuilding(ctx, cat, query)
    case 'module':
      return catModule(ctx, cat)
    case 'faction':
      return catFaction(ctx, cat, query)
    case 'search':
      return catSearch(ctx, cat, query)
    default:
      ctx.printer.println(`unknown catalog category '${what}' (unit|card|planet|building|module|faction|search)`)
  }
}

function costText(c: { mineral: number; gas: number }): string {
  return `${c.mineral}m/${c.gas}g`
}

function catUnit(ctx: ReplContext, cat: CatalogIndex, query: string | undefined): void {
  if (!query) return ctx.printer.println('usage: cat unit <id|name>')
  const def = cat.unit(query) ?? cat.raw.units.find((u) => u.printedName.toLowerCase() === query.toLowerCase())
  if (!def) return catSearch(ctx, cat, query)
  ctx.printer.printLines([
    `${def.printedName} (${def.id}) — ${def.race} ${def.type}`,
    `cost: ${costText(def.cost)} · components: ${def.componentCount}`,
    `targets: ground=${def.canTargetGround} flying=${def.canTargetFlying} · support: ${def.supportValue ?? '—'}`,
  ])
}

function catCard(ctx: ReplContext, cat: CatalogIndex, query: string | undefined): void {
  if (!query) return ctx.printer.println('usage: cat card <id|name>')
  const id = Number(query)
  const def = !Number.isNaN(id)
    ? cat.card(id)
    : cat.raw.cards.find((c) => c.printedName.toLowerCase() === query.toLowerCase())
  if (!def) return catSearch(ctx, cat, query)
  const lines = [`#${def.id} ${def.printedName} [${def.kind}]`]
  if (def.kind === 'Standard') {
    lines.push(`major ${def.majorAttack}/${def.majorHealth} · minor ${def.minorAttack}/${def.minorHealth}`)
  } else if (def.kind === 'TechnologyCard') {
    lines.push(`tech: ${def.techName} · cost ${costText(def.cost)} · outcome ${def.outcome.kind}`)
  }
  if (def.cardText) lines.push(`"${def.cardText}"`)
  ctx.printer.printLines(lines)
}

function catPlanet(ctx: ReplContext, cat: CatalogIndex, query: string | undefined): void {
  if (!query) return ctx.printer.println('usage: cat planet <id|name>')
  const def = cat.planet(query) ?? cat.raw.planets.find((p) => p.printedName.toLowerCase() === query.toLowerCase())
  if (!def) return catSearch(ctx, cat, query)
  ctx.printer.printLines([
    `${def.printedName} (${def.id}) — ${def.areas.length} areas`,
    `conquest values: ${def.areas.map((a) => a.conquestPoints).join(', ')}`,
    `unit limits: ${def.areas.map((a) => a.unitLimit).join(', ')}`,
    `area restrictions: ${def.areas.map((a) => a.restriction).join(', ')}`,
    `strategic areas: ${def.areas.map((a, i) => (a.strategic ? `a${i}` : undefined)).filter(Boolean).join(', ') || '(none)'}`,
    `connector sides: ${def.connectorSides.join(', ')}`,
  ])
}

function catBuilding(ctx: ReplContext, cat: CatalogIndex, query: string | undefined): void {
  if (!query) return ctx.printer.println('usage: cat building <id|name>')
  const def = cat.building(query) ?? cat.raw.buildings.find((b) => b.printedName.toLowerCase() === query.toLowerCase())
  if (!def) return catSearch(ctx, cat, query)
  ctx.printer.printLines([
    `${def.printedName} (${def.id}) — ${def.race} track ${def.track} level ${def.level}`,
    `cost: ${costText(def.cost)} · unlocks: ${def.unlocksUnits.join(', ') || '(nothing)'}`,
  ])
}

function catModule(ctx: ReplContext, cat: CatalogIndex): void {
  const mods = cat.raw.modules
  if (mods.length === 0) return ctx.printer.println('(no modules in catalog)')
  for (const m of mods) {
    ctx.printer.println(`${m.id.race} ${m.id.type} — cost ${costText(m.cost)} · components ${m.componentCount}`)
  }
}

function catFaction(ctx: ReplContext, cat: CatalogIndex, query: string | undefined): void {
  if (!query) return ctx.printer.println('usage: cat faction <FACTION>')
  const faction = query.toUpperCase() as Parameters<CatalogIndex['startingUnits']>[0]
  const units = cat.startingUnits(faction)
  const workers = cat.startingWorkers(faction)
  if (units.length === 0 && workers === undefined) return ctx.printer.println(`no catalog data for faction '${query}'`)
  ctx.printer.printLines([
    `${faction}`,
    `starting workers: ${workers ?? '—'}`,
    `starting roster: ${units.map((u) => cat.unitName(u)).join(', ') || '—'}`,
  ])
}

function catSearch(ctx: ReplContext, cat: CatalogIndex, query: string | undefined): void {
  if (!query) return ctx.printer.println('usage: cat search <text>')
  const hits = cat.search(query)
  if (hits.length === 0) return ctx.printer.println(`no catalog matches for '${query}'`)
  for (const h of hits) ctx.printer.println(`${h.kind.padEnd(9)} ${h.id.padEnd(20)} ${h.name}`)
}
