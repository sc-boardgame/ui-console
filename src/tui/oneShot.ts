// Non-interactive subcommands (plan §13) for scripting/CI/agents. Builds a bare
// ServerClient (no session/SSE except `events --follow`). --json emits machine JSON to
// stdout only; human mode pretty-prints via the core formatters.
// Exit codes: 0 ok · 1 transport/HTTP error · 2 rejection (422) · 3 usage error.

import { ServerClient } from '../core/transport/http.js'
import {
  ApiVersionError,
  RejectionError,
  ServerUnreachableError,
  TransportError,
} from '../core/transport/errors.js'
import { EventStream } from '../core/sse/stream.js'
import { CatalogIndex } from '../core/catalogIndex.js'
import { formatStatusLine } from '../core/format/status.js'
import { buildBoard } from '../core/format/board.js'
import { formatEvent } from '../core/format/event.js'
import { formatRejection } from '../core/format/rejection.js'
import { labelCommand } from '../core/commands/labels.js'
import { toWireJson } from '../core/commands/serialize.js'
import type { BootstrapRequest } from '../core/model/wire.js'
import type { ParsedArgs } from './args.js'
import type { ConsoleConfig } from './config.js'

export interface OneShotEnv {
  baseUrl: string
  tokens: string[]
  adminToken?: string
  config: ConsoleConfig
}

function out(line: string): void {
  process.stdout.write(`${line}\n`)
}
function err(line: string): void {
  process.stderr.write(`${line}\n`)
}

/** Runs one subcommand and resolves to the process exit code. */
export async function runOneShot(args: ParsedArgs, env: OneShotEnv): Promise<number> {
  const client = new ServerClient({ baseUrl: env.baseUrl, adminToken: env.adminToken })
  const raw = args.flags['raw'] === true
  try {
    switch (args.subcommand) {
      case 'health':
        await client.getHealth()
        if (args.json) out(JSON.stringify({ status: 'ok' }))
        else out('ok — server reachable')
        return 0
      case 'status': {
        const status = await client.getStatus()
        if (args.json) out(JSON.stringify(status))
        else out(formatStatusLine(status, {}))
        return 0
      }
      case 'meta': {
        const meta = await client.getMeta()
        if (args.json) out(JSON.stringify(meta))
        else out(`game ${meta.gameId} · players: ${meta.players.join(', ')} · broodWar=${meta.ruleset.broodWar}`)
        return 0
      }
      case 'catalog': {
        const catalog = await client.getCatalog()
        out(JSON.stringify(catalog, null, args.json ? 0 : 2))
        return 0
      }
      case 'view':
        return await oneShotView(args, env, client, raw)
      case 'legal':
        return await oneShotLegal(args, env, client, raw)
      case 'send':
        return await oneShotSend(args, env, client)
      case 'events':
        return await oneShotEvents(args, env, client)
      case 'bootstrap':
        return await oneShotBootstrap(args, client)
      case 'snapshot':
        return await oneShotSnapshot(args, client)
      default:
        err(`unknown subcommand: ${args.subcommand}`)
        return 3
    }
  } catch (e) {
    return handleError(e, args.json)
  }
}

function handleError(e: unknown, json: boolean): number {
  if (e instanceof RejectionError) {
    if (json) out(JSON.stringify(e.rejection))
    else out(formatRejection(e.rejection, { viewer: null }).join('\n'))
    return 2
  }
  if (e instanceof ApiVersionError) {
    err(`✗ ${e.message}`)
    return 1
  }
  if (e instanceof ServerUnreachableError) {
    err(`✗ cannot reach ${e.baseUrl} — is the server running? (./gradlew run in server/)`)
    return 1
  }
  if (e instanceof TransportError) {
    err(`✗ ${e.message}`)
    return 1
  }
  err(`✗ ${(e as Error).message}`)
  return 1
}

/** Resolve which seat token to use: --token wins, then --seat (config or by querying), then sole token. */
async function resolveToken(args: ParsedArgs, env: OneShotEnv, client: ServerClient): Promise<string | undefined> {
  if (args.tokens.length > 0) return args.tokens[0]
  if (args.seat) {
    const fromConfig = env.config.seats?.find((s) => s.player === args.seat)
    if (fromConfig) return fromConfig.token
    for (const token of env.tokens) {
      try {
        const { view } = await client.withSeatToken(token).getView()
        if (view.player === args.seat) return token
      } catch {
        // ignore and try the next token
      }
    }
    return undefined
  }
  return env.tokens[0]
}

/** The catalog index for this server's game, built for its own ruleset (`/api/meta` — see
 *  `GameSession.loadCatalog`'s own note on why the flag is not an internal detail). `undefined` on
 *  any failure, this helper's pre-existing contract: both requests go to the same server, so meta
 *  failing means the catalog was almost certainly unreachable too. */
async function loadCatalog(client: ServerClient): Promise<CatalogIndex | undefined> {
  try {
    const [raw, meta] = await Promise.all([client.getCatalog(), client.getMeta()])
    return new CatalogIndex(raw, { broodWar: meta.ruleset.broodWar })
  } catch {
    return undefined
  }
}

async function oneShotView(args: ParsedArgs, env: OneShotEnv, client: ServerClient, raw: boolean): Promise<number> {
  const token = await resolveToken(args, env, client)
  if (!token) {
    err('✗ no seat token — pass --token <t> or --seat <player> (with configured seats)')
    return 3
  }
  const { seq, view } = await client.withSeatToken(token).getView()
  if (raw || args.json) {
    out(JSON.stringify(args.json ? view : { seq, view }, null, args.json ? 0 : 2))
    return 0
  }
  const catalog = await loadCatalog(client)
  const status = await client.getStatus()
  out(formatStatusLine(status, { activeSeat: view.player, lastSeq: seq }))
  for (const line of buildBoard(view, catalog)) out(line)
  return 0
}

async function oneShotLegal(args: ParsedArgs, env: OneShotEnv, client: ServerClient, raw: boolean): Promise<number> {
  const token = await resolveToken(args, env, client)
  if (!token) {
    err('✗ no seat token — pass --token <t> or --seat <player> (with configured seats)')
    return 3
  }
  const seatClient = client.withSeatToken(token)
  const commands = await seatClient.getLegalCommands()
  if (args.json || raw) {
    out(JSON.stringify(commands.map((c) => toWireJson(c)), null, args.json ? 0 : 2))
    return 0
  }
  const catalog = await loadCatalog(client)
  const view = (await seatClient.getView().catch(() => undefined))?.view
  const routes = view?.state.routes.map((r) => r.value)
  if (commands.length === 0) out('(no legal commands)')
  for (const cmd of commands) out(`· ${labelCommand(cmd, { catalog, routes })}`)
  return 0
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function oneShotSend(args: ParsedArgs, env: OneShotEnv, client: ServerClient): Promise<number> {
  const token = await resolveToken(args, env, client)
  if (!token) {
    err('✗ no seat token — pass --token <t> or --seat <player>')
    return 3
  }
  const source = args.positional[0]
  const jsonText = source === '-' || source === undefined ? await readStdin() : source
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText.trim())
  } catch (e) {
    err(`✗ not valid JSON: ${(e as Error).message}`)
    return 3
  }
  const events = await client.withSeatToken(token).postCommand(parsed) // throws RejectionError → exit 2
  if (args.json) {
    out(JSON.stringify(events))
  } else {
    const catalog = await loadCatalog(client)
    for (const { seq, event } of events) out(`${String(seq).padStart(5)}  ${formatEvent(event, { viewer: null, catalog })}`)
  }
  return 0
}

async function oneShotEvents(args: ParsedArgs, env: OneShotEnv, client: ServerClient): Promise<number> {
  if (args.flags['follow'] !== true) {
    err('✗ one-shot events requires --follow (use the REPL `events` for the log)')
    return 3
  }
  const token = await resolveToken(args, env, client)
  if (!token) {
    err('✗ no seat token — pass --token <t> or --seat <player>')
    return 3
  }
  const seatClient = client.withSeatToken(token)
  const fromFlag = args.flags['from']
  const fromSeq = typeof fromFlag === 'string' ? Number(fromFlag) : (await seatClient.getView()).seq
  const catalog = await loadCatalog(client)

  return await new Promise<number>((resolve) => {
    const stream = new EventStream(seatClient, {
      fromSeq,
      onEvent: (seq, event) => {
        if (args.json) out(JSON.stringify({ seq, event }))
        else out(`${String(seq).padStart(5)}  ${formatEvent(event, { viewer: null, catalog })}`)
      },
      onBootstrapRequired: () => err('… fell behind — restart follow to resync'),
    })
    const stop = () => {
      stream.stop()
      resolve(0)
    }
    process.on('SIGINT', stop)
    stream.start()
  })
}

async function oneShotBootstrap(args: ParsedArgs, client: ServerClient): Promise<number> {
  const playersRaw = args.flags['players']
  const body: BootstrapRequest = {}
  const resumeJournal = args.flags['resume-journal']
  if (typeof resumeJournal === 'string') {
    body.resumeJournalFile = resumeJournal
    const resumeSnapshot = args.flags['resume-snapshot']
    if (typeof resumeSnapshot === 'string') body.resumeSnapshotFile = resumeSnapshot
  } else {
    if (typeof playersRaw !== 'string') {
      err('✗ bootstrap needs --players a,b (or --resume-journal <file>)')
      return 3
    }
    body.players = playersRaw.split(',').map((s) => s.trim()).filter(Boolean)
    const variants = args.flags['variants']
    body.ruleset = {
      broodWar: args.flags['brood-war'] === true,
      variants: typeof variants === 'string' ? variants.split(',').map((s) => s.trim()).filter(Boolean) : [],
    }
    const seed = args.flags['seed']
    if (typeof seed === 'string' && !Number.isNaN(Number(seed))) body.seed = Number(seed)
    const journal = args.flags['journal']
    if (typeof journal === 'string') body.journalFile = journal
  }
  const res = await client.adminBootstrap(body)
  if (args.json) out(JSON.stringify(res))
  else {
    out(`bootstrapped game ${res.gameId} — players: ${res.players.join(', ')}`)
    for (const seat of res.seats) out(`  ${seat.player}: ${seat.token}`)
  }
  return 0
}

async function oneShotSnapshot(args: ParsedArgs, client: ServerClient): Promise<number> {
  const file = args.positional[0] ?? (typeof args.flags['file'] === 'string' ? args.flags['file'] : undefined)
  if (!file) {
    err('✗ snapshot needs a file path: sc-console snapshot <file>')
    return 3
  }
  const res = await client.adminSnapshot(file)
  if (args.json) out(JSON.stringify(res))
  else out(`snapshot written to ${res.file} (watermark ${res.watermark})`)
  return 0
}
