// Admin provisioning flows (plan FR-6, §11.3): interactive bootstrap (fresh / fresh+durable
// / resume) and snapshot. Auto-adds the returned seat tokens, offers to persist config, and
// ALWAYS prints the hot-replace observe warning verbatim. Refuses gracefully with no token.

import type { BootstrapRequest } from '../core/model/wire.js'
import { TransportError } from '../core/transport/errors.js'
import { bold, green, red, yellow } from './ansi.js'
import { saveConfig } from './config.js'
import { CANCEL, confirm, input, select } from './prompts.js'
import type { ReplContext } from './context.js'

// Verbatim from plan §11.3 — do not reword.
const HOT_REPLACE_WARNING =
  'note: this server keeps /api/view and /api/events on the old game until the process restarts — restart the server, then run `sync`'

export async function runAdmin(ctx: ReplContext, sub: string | undefined, arg: string | undefined): Promise<void> {
  if (!ctx.adminToken) {
    ctx.printer.println(
      'admin commands need an admin token — pass --admin-token, set SC_ADMIN_TOKEN, or add it to the config file',
    )
    return
  }
  if (sub === 'bootstrap') return runAdminBootstrap(ctx)
  if (sub === 'snapshot') return runAdminSnapshot(ctx, arg)
  ctx.printer.println('usage: admin bootstrap | admin snapshot <file>')
}

async function runAdminBootstrap(ctx: ReplContext): Promise<void> {
  const mode = await select('bootstrap mode', [
    { name: 'fresh game', value: 'fresh' },
    { name: 'fresh game + durable journal', value: 'durable' },
    { name: 'resume from journal', value: 'resume' },
  ])
  if (mode === CANCEL) return

  const body: BootstrapRequest = {}
  if (mode === 'resume') {
    const journal = await input('journal file to resume from')
    if (journal === CANCEL || !journal.trim()) return
    body.resumeJournalFile = journal.trim()
    const snapshot = await input('snapshot file (optional, blank to skip)', '')
    if (snapshot === CANCEL) return
    if (snapshot.trim()) body.resumeSnapshotFile = snapshot.trim()
  } else {
    const playersRaw = await input('players (comma-separated leader names)', 'player1,player2')
    if (playersRaw === CANCEL) return
    body.players = playersRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    const broodWar = await confirm('Brood War ruleset?', false)
    if (broodWar === CANCEL) return
    const variantsRaw = await input('variants (comma-separated, blank for none)', '')
    if (variantsRaw === CANCEL) return
    body.ruleset = {
      broodWar,
      variants: variantsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    }

    const seedRaw = await input('seed (blank for random)', '')
    if (seedRaw === CANCEL) return
    if (seedRaw.trim() && !Number.isNaN(Number(seedRaw))) body.seed = Number(seedRaw)

    if (mode === 'durable') {
      const journal = await input('journal file path')
      if (journal === CANCEL || !journal.trim()) return
      body.journalFile = journal.trim()
    }
  }

  let res
  try {
    res = await ctx.client.adminBootstrap(body)
  } catch (err) {
    ctx.printer.println(red(`✗ bootstrap failed: ${err instanceof TransportError ? err.message : String(err)}`))
    return
  }

  ctx.printer.println(green(`✓ bootstrapped game ${res.gameId} — players: ${res.players.join(', ')}`))
  for (const seat of res.seats) {
    try {
      const player = await ctx.session.addSeat(seat.token)
      ctx.printer.println(`seat resolved: ${player}`)
    } catch (err) {
      ctx.printer.println(red(`  could not add seat token: ${(err as Error).message}`))
    }
  }

  const save = await confirm('save these seats + connection to the config file?', false)
  if (save === true) {
    const path = saveConfig(
      { baseUrl: ctx.baseUrl, seats: res.seats, adminToken: ctx.adminToken },
      ctx.configPath,
    )
    ctx.config = { baseUrl: ctx.baseUrl, seats: res.seats, adminToken: ctx.adminToken }
    ctx.configPath = path
    ctx.printer.println(green(`✓ saved config to ${path}`))
  }

  ctx.printer.println(bold(yellow(HOT_REPLACE_WARNING)))
}

async function runAdminSnapshot(ctx: ReplContext, arg: string | undefined): Promise<void> {
  let file = arg
  if (!file) {
    const raw = await input('snapshot file path')
    if (raw === CANCEL || !raw.trim()) return
    file = raw.trim()
  }
  try {
    const res = await ctx.client.adminSnapshot(file)
    ctx.printer.println(green(`✓ snapshot written to ${res.file} (watermark ${res.watermark})`))
  } catch (err) {
    ctx.printer.println(red(`✗ snapshot failed: ${err instanceof TransportError ? err.message : String(err)}`))
  }
}
