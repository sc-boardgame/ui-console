// Help texts (plan §12): the global command table and per-command detail.

import { bold, dim } from './ansi.js'
import type { Printer } from './printer.js'

interface HelpEntry {
  usage: string
  summary: string
  detail?: string[]
}

export const HELP: Record<string, HelpEntry> = {
  do: { usage: 'do', summary: 'open the legal-commands drill-down menu for your turn', detail: ['Aliases: act. Also the default action of pressing Enter on your turn.'] },
  play: { usage: 'play', summary: 'guided mode: wait for your turn, then surface the menu automatically', detail: ['Cancel the menu (Esc/[cancel]) to leave play mode. With hotseat on this drives a whole game.'] },
  status: { usage: 'status', summary: 'round / phase / current player / seat / connection' },
  board: { usage: 'board [--raw]', summary: 'board overview: every placed planet, units, orders, routes' },
  planet: { usage: 'planet <id> [--raw]', summary: 'planet detail: areas, resources, connectors, routes' },
  player: { usage: 'player [leader] [--raw]', summary: 'player summary (defaults to the active seat)' },
  hand: { usage: 'hand [--raw]', summary: 'your combat + technology cards' },
  battle: { usage: 'battle [--raw]', summary: 'the open battle (skirmishes, support, cards)' },
  setup: { usage: 'setup [--raw]', summary: 'setup progress ladder + pending decisions' },
  research: { usage: 'research [--raw]', summary: 'the open research order: step ladder, purchasable technologies' },
  eventcards: { usage: 'eventcards [--raw]', summary: 'your revealed cards, every play-area card, unread counts, event deck size' },
  cat: { usage: 'cat <unit|card|planet|building|module|faction|search> [query]', summary: 'browse the rules catalog' },
  events: { usage: 'events [n] [--follow] [--raw]', summary: 'last n formatted events (default 20)' },
  legal: { usage: 'legal [--raw]', summary: 'flat listing of legal commands without entering the menu' },
  legalcmd: { usage: 'legalcmd [--raw]', summary: 'legal commands grouped by type with counts (never dumps or truncates silently)' },
  compose: { usage: 'compose <CommandType>', summary: 'manually build any command field-by-field (for testing rejections)' },
  send: { usage: 'send <json> | send -', summary: 'post raw JSON verbatim (send - reads lines until a lone .)' },
  seat: { usage: 'seat [player] | seat add <token>', summary: 'list/switch held seats, or add + resolve a token' },
  hotseat: { usage: 'hotseat on|off', summary: 'toggle auto-switching to whichever held seat is up' },
  sync: { usage: 'sync', summary: 'force a full re-bootstrap (view + event stream)' },
  view: { usage: 'view [--raw]', summary: 'dump the current PlayerView JSON' },
  admin: { usage: 'admin bootstrap | admin snapshot <file>', summary: 'provision a game / trigger a durable snapshot' },
  connect: { usage: 'connect [url] | connect save', summary: 'show/change the base URL, or persist the current config' },
  log: { usage: 'log file <path> | log off', summary: 'append every event + sent command as JSON lines' },
  help: { usage: 'help [cmd]', summary: 'this help, or detail for one command' },
  quit: { usage: 'quit', summary: 'clean shutdown (aliases: exit)' },
}

export function printGlobalHelp(printer: Printer): void {
  printer.println(bold('sc-console — commands'))
  const width = Math.max(...Object.values(HELP).map((h) => h.usage.length))
  for (const entry of Object.values(HELP)) {
    printer.println(`  ${entry.usage.padEnd(width)}  ${dim(entry.summary)}`)
  }
  printer.println(dim('Unambiguous prefixes work (st → status). --raw dumps JSON on any view command.'))
}

export function printCommandHelp(printer: Printer, name: string): void {
  const entry = HELP[name]
  if (!entry) {
    printer.println(`no help for '${name}'`)
    return
  }
  printer.println(bold(entry.usage))
  printer.println(`  ${entry.summary}`)
  for (const line of entry.detail ?? []) printer.println(dim(`  ${line}`))
}
