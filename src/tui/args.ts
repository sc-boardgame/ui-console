// argv parsing for both modes (plan §13): any subcommand present ⇒ one-shot mode,
// otherwise the interactive REPL starts.

export interface ParsedArgs {
  base?: string
  tokens: string[]
  seat?: string
  adminToken?: string
  configPath?: string
  json: boolean
  noColor: boolean
  yes: boolean
  help: boolean
  subcommand?: string
  positional: string[]
  flags: Record<string, string | boolean>
}

export const ONE_SHOT_SUBCOMMANDS = [
  'status',
  'meta',
  'health',
  'catalog',
  'view',
  'legal',
  'send',
  'events',
  'bootstrap',
  'snapshot',
] as const

const VALUE_FLAGS = new Set([
  'base',
  'token',
  'seat',
  'admin-token',
  'config',
  'from',
  'players',
  'seed',
  'journal',
  'resume-journal',
  'resume-snapshot',
  'file',
])

export function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {
    tokens: [],
    json: false,
    noColor: false,
    yes: false,
    help: false,
    positional: [],
    flags: {},
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (!arg.startsWith('--')) {
      if (!out.subcommand && (ONE_SHOT_SUBCOMMANDS as readonly string[]).includes(arg)) {
        out.subcommand = arg
      } else {
        out.positional.push(arg)
      }
      continue
    }
    const eq = arg.indexOf('=')
    const name = eq >= 0 ? arg.slice(2, eq) : arg.slice(2)
    let value: string | undefined = eq >= 0 ? arg.slice(eq + 1) : undefined
    if (value === undefined && VALUE_FLAGS.has(name) && i + 1 < argv.length) {
      value = argv[++i]!
    }
    switch (name) {
      case 'base':
        out.base = value
        break
      case 'token':
        if (value) out.tokens.push(value)
        break
      case 'seat':
        out.seat = value
        break
      case 'admin-token':
        out.adminToken = value
        break
      case 'config':
        out.configPath = value
        break
      case 'json':
        out.json = true
        break
      case 'no-color':
        out.noColor = true
        break
      case 'yes':
        out.yes = true
        break
      case 'help':
        out.help = true
        break
      default:
        out.flags[name] = value ?? true
    }
  }
  return out
}
