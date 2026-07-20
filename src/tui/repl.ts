// The interactive REPL: a node:readline prompt driving a line-based dispatch table (plan
// §12), with unambiguous-prefix matching, per-command help, live SSE narration wired
// through the Printer, and typed-error handling per §14. Menus/editors run through the
// @inquirer wrappers in prompts.ts (readline paused so they don't fight over stdin).

import * as readline from 'node:readline'
import { ServerClient } from '../core/transport/http.js'
import { GameSession } from '../core/session/session.js'
import {
  ApiVersionError,
  AuthError,
  BadRequestError,
  ForbiddenError,
  ServerUnreachableError,
  TransportError,
} from '../core/transport/errors.js'
import type { StreamState } from '../core/sse/stream.js'
import { formatEvent } from '../core/format/event.js'
import { colorPlayer, dim, green, red } from './ansi.js'
import type { ReplContext } from './context.js'
import { resolveCommand } from './match.js'
import { openDoMenu } from './doMenu.js'
import { runPlayLoop } from './playLoop.js'
import { runManualCompose, runSend } from './composeFlow.js'
import { runAdmin } from './adminCli.js'
import { logEvent, startLog, stopLog } from './logger.js'
import { saveConfig } from './config.js'
import { printCommandHelp, printGlobalHelp } from './help.js'
import {
  showBattle,
  showBoard,
  showCat,
  showEvents,
  showHand,
  showLegal,
  showPlanet,
  showPlayer,
  showSetup,
  showStatus,
  showView,
} from './screens.js'

const COMMAND_NAMES = [
  'do', 'play', 'status', 'board', 'planet', 'player', 'hand', 'battle', 'setup', 'cat',
  'events', 'legal', 'compose', 'send', 'seat', 'hotseat', 'sync', 'view', 'admin',
  'connect', 'log', 'help', 'quit',
] as const

const ALIASES: Record<string, string> = { act: 'do', exit: 'quit' }
const MATCH_NAMES = [...COMMAND_NAMES, 'act', 'exit']

function promptText(ctx: ReplContext): string {
  const seat = ctx.session.activeSeat
  return seat ? `sc ${colorPlayer(seat)} ▸ ` : 'sc ▸ '
}

/** Wire the session's callbacks to the printer/log/signal. Call once per (re)built session. */
export function wireSession(ctx: ReplContext): void {
  let lastConn: StreamState = 'idle'
  ctx.session.on({
    onEvent: (seq, event, seat) => {
      // While play mode owns the alternate screen, events surface via its frame's
      // recent-events pane (redrawn on wake) instead of scrolling narration lines.
      if (!ctx.playScreenActive) {
        ctx.printer.println(`  ${dim(String(seq))}  ${formatEvent(event, { viewer: seat, catalog: ctx.session.catalog })}`)
      }
      logEvent(ctx, seq, event)
      ctx.signal.wake()
    },
    onNotice: (line) => ctx.printer.println(dim(line)),
    onTurnChange: () => ctx.signal.wake(),
    onConnectionState: (state) => {
      const wasDropped = lastConn === 'reconnecting' || lastConn === 'bootstrapRequired'
      if (state === 'reconnecting') ctx.printer.println(dim('… connection lost — reconnecting'))
      else if (state === 'bootstrapRequired') ctx.printer.println(dim('… fell behind — resyncing from a snapshot'))
      else if (state === 'live' && wasDropped) ctx.printer.println(dim('… reconnected'))
      lastConn = state
      ctx.signal.wake()
    },
  })
}

export async function runRepl(ctx: ReplContext): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  let flowActive = false
  let sigintAt = 0

  const doQuit = () => {
    ctx.running = false
    ctx.printer.setPromptRedraw(null)
    stopLog(ctx)
    ctx.session.close()
    process.off('SIGINT', handleSigint)
    rl.close()
  }

  const redraw = () => {
    if (!flowActive) rl.prompt(true)
  }

  const handleSigint = () => {
    if (flowActive) {
      // A flow (e.g. play mode's wait) is running: latch an interrupt so it can bail out.
      // Prompts inside flows handle their own Ctrl-C via the CANCEL sentinel.
      ctx.signal.interrupt()
      return
    }
    const now = Date.now()
    if (now - sigintAt < 2000) {
      ctx.printer.println('')
      doQuit()
      return
    }
    sigintAt = now
    ctx.printer.println('(press Ctrl-C again within 2s, or type quit, to exit)')
    rl.prompt(true)
  }

  // Ctrl-C reaches us two different ways: as a readline keypress while the prompt is
  // reading (terminal/raw mode), and as a real process SIGINT while readline is paused
  // during a flow (cooked mode). Route both through the same handler.
  rl.on('SIGINT', handleSigint)
  process.on('SIGINT', handleSigint)

  ctx.printer.setPromptRedraw(redraw)
  rl.setPrompt(promptText(ctx))
  rl.prompt()

  await new Promise<void>((resolve) => {
    rl.on('line', async (line) => {
      rl.pause()
      flowActive = true
      ctx.printer.setPromptRedraw(null)
      try {
        await dispatch(ctx, line, () => readMultiline(ctx))
      } catch (err) {
        printDispatchError(ctx, err)
      }
      flowActive = false
      if (!ctx.running) {
        doQuit()
        return
      }
      ctx.printer.setPromptRedraw(redraw)
      rl.setPrompt(promptText(ctx))
      rl.resume()
      rl.prompt()
    })
    rl.on('close', () => resolve())
  })
}

/** Read lines from stdin until a lone `.` (used by `send -`). Main readline is paused. */
async function readMultiline(ctx: ReplContext): Promise<string> {
  ctx.printer.println('(paste JSON; finish with a lone "." on its own line)')
  const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout })
  const lines: string[] = []
  try {
    for await (const line of rl2) {
      if (line.trim() === '.') break
      lines.push(line)
    }
  } finally {
    rl2.close()
  }
  return lines.join('\n')
}

async function dispatch(ctx: ReplContext, rawLine: string, readMulti: () => Promise<string>): Promise<void> {
  const line = rawLine.trim()
  if (line === '') return handleEmpty(ctx)

  const parts = line.split(/\s+/)
  const first = parts[0]!
  const rest = parts.slice(1)
  const isRaw = rest.includes('--raw')
  const positionals = rest.filter((r) => !r.startsWith('--'))

  const match = resolveCommand(first, MATCH_NAMES)
  if (match.kind === 'ambiguous') {
    ctx.printer.println(`ambiguous: ${match.matches.join(', ')}`)
    return
  }
  if (match.kind === 'none') {
    ctx.printer.println(match.suggestion ? `unknown command '${first}' — did you mean '${match.suggestion}'?` : `unknown command '${first}' (try help)`)
    return
  }
  const name = ALIASES[match.name] ?? match.name

  switch (name) {
    case 'do':
      await openDoMenu(ctx)
      return
    case 'play':
      await runPlayLoop(ctx)
      return
    case 'status':
      return showStatus(ctx)
    case 'board':
      return showBoard(ctx, isRaw)
    case 'planet':
      return showPlanet(ctx, positionals[0], isRaw)
    case 'player':
      return showPlayer(ctx, positionals[0], isRaw)
    case 'hand':
      return showHand(ctx, isRaw)
    case 'battle':
      return showBattle(ctx, isRaw)
    case 'setup':
      return showSetup(ctx, isRaw)
    case 'cat':
      showCat(ctx, positionals[0], positionals[1])
      return
    case 'events':
      return handleEvents(ctx, positionals, rest, isRaw)
    case 'legal':
      return showLegal(ctx, isRaw)
    case 'view':
      return showView(ctx)
    case 'compose':
      await runManualCompose(ctx, positionals[0])
      return
    case 'send': {
      const arg = line.slice(first.length).trim()
      const jsonText = arg === '-' ? await readMulti() : arg
      await runSend(ctx, jsonText)
      return
    }
    case 'seat':
      return handleSeat(ctx, rest)
    case 'hotseat':
      return handleHotseat(ctx, positionals[0])
    case 'sync':
      return handleSync(ctx)
    case 'admin':
      await runAdmin(ctx, positionals[0], positionals[1])
      return
    case 'connect':
      return handleConnect(ctx, positionals)
    case 'log':
      return handleLog(ctx, positionals)
    case 'help':
      if (positionals[0]) printCommandHelp(ctx.printer, ALIASES[positionals[0]] ?? positionals[0])
      else printGlobalHelp(ctx.printer)
      return
    case 'quit':
      ctx.running = false
      return
  }
}

async function handleEmpty(ctx: ReplContext): Promise<void> {
  if (!ctx.session.activeSeat) return showStatus(ctx)
  const status = await ctx.session.status()
  if (status.currentPlayer === ctx.session.activeSeat) {
    await openDoMenu(ctx)
  } else {
    await showStatus(ctx)
  }
}

function handleEvents(ctx: ReplContext, positionals: string[], rest: string[], isRaw: boolean): void {
  const n = positionals.length > 0 && !Number.isNaN(Number(positionals[0])) ? Number(positionals[0]) : 20
  if (rest.includes('--follow')) {
    ctx.printer.println(dim('(live events already stream above; showing the recent tail)'))
  }
  showEvents(ctx, n, isRaw)
}

async function handleSeat(ctx: ReplContext, rest: string[]): Promise<void> {
  if (rest.length === 0) {
    const players = ctx.session.seatPlayers
    if (players.length === 0) {
      ctx.printer.println('no seats held — add one with: seat add <token>')
      return
    }
    for (const p of players) {
      const marker = p === ctx.session.activeSeat ? '▸' : ' '
      ctx.printer.println(`${marker} ${colorPlayer(p)}`)
    }
    return
  }
  if (rest[0] === 'add') {
    const token = rest[1]
    if (!token) {
      ctx.printer.println('usage: seat add <token>')
      return
    }
    const player = await ctx.session.addSeat(token)
    ctx.printer.println(green(`seat resolved: ${player}`))
    maybeDefaultHotseat(ctx)
    return
  }
  // switch
  const query = rest[0]!
  const match = ctx.session.seatPlayers.filter((p) => p.startsWith(query))
  const target = ctx.session.seatPlayers.includes(query) ? query : match.length === 1 ? match[0]! : undefined
  if (!target) {
    ctx.printer.println(match.length > 1 ? `ambiguous seat: ${match.join(', ')}` : `no such held seat: ${query}`)
    return
  }
  await ctx.session.setActiveSeat(target)
  ctx.printer.println(`▸ active seat: ${colorPlayer(target)}`)
}

function maybeDefaultHotseat(ctx: ReplContext): void {
  if (ctx.session.seatPlayers.length >= 2 && process.stdout.isTTY && !ctx.session.hotseatEnabled) {
    ctx.session.hotseatEnabled = true
    ctx.printer.println(dim('hotseat mode ON (auto-switch to whichever held seat is up) — hotseat off to disable'))
  }
}

function handleHotseat(ctx: ReplContext, arg: string | undefined): void {
  if (arg === 'on') ctx.session.hotseatEnabled = true
  else if (arg === 'off') ctx.session.hotseatEnabled = false
  else if (arg !== undefined) {
    ctx.printer.println('usage: hotseat on|off')
    return
  }
  ctx.printer.println(`hotseat is ${ctx.session.hotseatEnabled ? 'ON' : 'OFF'}`)
}

async function handleSync(ctx: ReplContext): Promise<void> {
  await ctx.session.resync()
  ctx.printer.println(dim(`⟳ resynced (seq ${ctx.session.lastSeq ?? '?'})`))
}

async function handleConnect(ctx: ReplContext, positionals: string[]): Promise<void> {
  if (positionals.length === 0) {
    ctx.printer.println(`base URL: ${ctx.baseUrl}`)
    return
  }
  if (positionals[0] === 'save') {
    const seats = ctx.session.seatPlayers.map((p) => ({ player: p, token: ctx.session.seatToken(p)! }))
    const path = saveConfig({ baseUrl: ctx.baseUrl, seats, adminToken: ctx.adminToken }, ctx.configPath)
    ctx.configPath = path
    ctx.printer.println(green(`✓ saved config to ${path}`))
    return
  }

  // change base URL: rebuild the session, re-adding the seats we hold.
  const newBase = positionals[0]!
  const tokens = ctx.session.seatPlayers.map((p) => ctx.session.seatToken(p)!).filter(Boolean)
  ctx.session.close()
  ctx.baseUrl = newBase
  ctx.client = new ServerClient({ baseUrl: newBase, adminToken: ctx.adminToken })
  ctx.session = new GameSession({ baseUrl: newBase, adminToken: ctx.adminToken, client: ctx.client })
  wireSession(ctx)
  try {
    await ctx.session.loadCatalog()
    for (const token of tokens) {
      const player = await ctx.session.addSeat(token)
      ctx.printer.println(`seat resolved: ${player}`)
    }
    ctx.printer.println(green(`✓ connected to ${newBase}`))
  } catch (err) {
    printDispatchError(ctx, err)
  }
}

function handleLog(ctx: ReplContext, positionals: string[]): void {
  if (positionals[0] === 'off') {
    stopLog(ctx)
    ctx.printer.println('audit log off')
    return
  }
  if (positionals[0] === 'file' && positionals[1]) {
    startLog(ctx, positionals[1])
    ctx.printer.println(green(`✓ logging events + commands to ${positionals[1]}`))
    return
  }
  ctx.printer.println('usage: log file <path> | log off')
}

export function printDispatchError(ctx: ReplContext, err: unknown): void {
  if (err instanceof ApiVersionError) {
    ctx.printer.println(red(`✗ ${err.message} — cannot continue`))
    ctx.session.close()
    process.exit(1)
  }
  if (err instanceof ServerUnreachableError) {
    ctx.printer.println(red(`✗ cannot reach ${err.baseUrl} — is the server running? (./gradlew run in server/)`))
  } else if (err instanceof AuthError) {
    ctx.printer.println(red('✗ token rejected for this call — check/refresh seat token (server prints them at startup)'))
  } else if (err instanceof ForbiddenError) {
    ctx.printer.println(red(`✗ forbidden: command.player ≠ your seat (you are ${ctx.session.activeSeat ?? '—'})`))
  } else if (err instanceof BadRequestError) {
    ctx.printer.println(red('✗ server could not decode the command (strict mode: exact fields, no extras)'))
    if (err.body) ctx.printer.println(dim(err.body))
  } else if (err instanceof TransportError) {
    ctx.printer.println(red(`✗ ${err.message}`))
  } else {
    ctx.printer.println(red(`✗ ${(err as Error).message}`))
  }
}
