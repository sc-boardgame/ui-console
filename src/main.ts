#!/usr/bin/env node
// Entry point (plan FR-1): parse argv → resolve connection config (flags > env > file) →
// one-shot subcommand (§13) or the interactive REPL. Startup does health → meta → status →
// catalog, prints a banner, resolves each configured seat token, and defaults hotseat on.

import { parseArgs } from './tui/args.js'
import { loadConfig } from './tui/config.js'
import { setColorEnabled, bold, dim, green } from './tui/ansi.js'
import { Printer } from './tui/printer.js'
import { setPromptPrinter } from './tui/prompts.js'
import { ServerClient } from './core/transport/http.js'
import { GameSession } from './core/session/session.js'
import { ServerUnreachableError } from './core/transport/errors.js'
import { ActivitySignal } from './tui/context.js'
import type { ReplContext } from './tui/context.js'
import type { ConsoleConfig } from './tui/config.js'
import { runOneShot } from './tui/oneShot.js'
import { printDispatchError, runRepl, wireSession } from './tui/repl.js'

interface StartOptions {
  baseUrl: string
  tokens: string[]
  adminToken?: string
  config: ConsoleConfig
  configPath?: string
  yes: boolean
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))

  const noColor = args.noColor || process.env['NO_COLOR'] !== undefined || !process.stdout.isTTY
  setColorEnabled(!noColor)

  const { config, path } = loadConfig(args.configPath)
  const baseUrl = args.base ?? process.env['SC_BASE'] ?? config.baseUrl ?? 'http://localhost:7070'
  const envTokens = (process.env['SC_SEAT_TOKENS'] ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  const configTokens = config.seats?.map((s) => s.token) ?? []
  const tokens = args.tokens.length > 0 ? args.tokens : envTokens.length > 0 ? envTokens : configTokens
  const adminToken = args.adminToken ?? process.env['SC_ADMIN_TOKEN'] ?? config.adminToken

  if (args.subcommand) {
    const code = await runOneShot(args, { baseUrl, tokens, adminToken, config })
    process.exit(code)
  }

  await startRepl({ baseUrl, tokens, adminToken, config, configPath: path, yes: args.yes })
}

async function startRepl(opts: StartOptions): Promise<void> {
  const printer = new Printer()
  setPromptPrinter(printer)

  const client = new ServerClient({ baseUrl: opts.baseUrl, adminToken: opts.adminToken })
  const session = new GameSession({ baseUrl: opts.baseUrl, adminToken: opts.adminToken, client })
  const ctx: ReplContext = {
    session,
    client,
    printer,
    config: opts.config,
    configPath: opts.configPath,
    baseUrl: opts.baseUrl,
    adminToken: opts.adminToken,
    yes: opts.yes,
    signal: new ActivitySignal(),
    log: {},
    running: true,
    playScreenActive: false,
    frameRedraw: null,
    stickyNotice: [],
  }
  wireSession(ctx)

  let degraded = false
  try {
    await client.getHealth()
  } catch (err) {
    if (err instanceof ServerUnreachableError) {
      printer.println(`✗ cannot reach ${opts.baseUrl} — is the server running? (./gradlew run in server/)`)
      printer.println('  starting a degraded REPL — reconnect with: connect <url>')
      degraded = true
    } else {
      printDispatchError(ctx, err)
    }
  }

  if (!degraded) {
    try {
      const meta = await session.meta()
      const status = await session.status()
      await session.loadCatalog()
      printer.println(bold(`sc-console — game ${meta.gameId}`))
      printer.println(
        `players: ${meta.players.join(', ')} · round ${status.round} · ${status.phase}` +
          (status.currentPlayer ? ` · turn: ${status.currentPlayer}` : ''),
      )
      for (const token of opts.tokens) {
        try {
          const player = await session.addSeat(token)
          printer.println(green(`seat resolved: ${player}`))
        } catch (err) {
          printDispatchError(ctx, err)
        }
      }
      if (session.seatPlayers.length >= 2 && process.stdout.isTTY) {
        session.hotseatEnabled = true
        printer.println(dim('hotseat mode ON (auto-switch to whichever held seat is up) — hotseat off to disable'))
      }
    } catch (err) {
      printDispatchError(ctx, err)
    }
  }

  printer.println(dim("type 'help' for commands, 'play' for guided mode, 'quit' to exit"))
  await runRepl(ctx)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
