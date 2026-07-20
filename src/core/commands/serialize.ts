// Strict wire serializer: `toWireJson` emits exactly the keys the server's strict inbound
// decoder accepts (server/docs/api-reference.md §4) — `@type`, `player`, then `spec.fields` in
// declared order, nothing else, nothing missing. `commandFromWire` is the light-touch inverse
// used to accept legal-commands / raw-send entries without re-implementing the engine's codec.

import type { Command } from '../model/commands.js'
import { COMMAND_SPECS } from './catalogOfCommands.js'

/** Build the exact strict-mode wire object for a command: `['@type','player',...fields]`. */
export function toWireJson(cmd: Command): Record<string, unknown> {
  const type = cmd['@type']
  const spec = COMMAND_SPECS[type]
  if (!spec) throw new Error(`toWireJson: unknown command type '${String(type)}'`)

  const record = cmd as unknown as Record<string, unknown>
  const out: Record<string, unknown> = { '@type': type }

  if (!Object.prototype.hasOwnProperty.call(record, 'player') || record['player'] === undefined) {
    throw new Error(`toWireJson: missing required field 'player' for command '${type}'`)
  }
  out['player'] = record['player']

  for (const f of spec.fields) {
    const has = Object.prototype.hasOwnProperty.call(record, f.name)
    const value = has ? record[f.name] : undefined
    if (value === undefined) {
      if (f.optional) {
        out[f.name] = null
        continue
      }
      throw new Error(`toWireJson: missing required field '${f.name}' for command '${type}'`)
    }
    out[f.name] = value
  }

  return out
}

/**
 * The preview form of a wire object: masks values the viewer is not supposed to SEE even
 * though the wire must carry them. Today that is exactly one case: `RevealOrder`'s
 * `order` id bakes the face-down token's `type`/`special` into the composite OrderId
 * (engine identity design), but the order is still face-down when the command is being
 * confirmed (PLAN-BG-060 hides it even from its owner). The real wire is sent unmasked.
 */
export function wireForDisplay(wire: Record<string, unknown>): {
  display: Record<string, unknown>
  masked: boolean
} {
  if (wire['@type'] !== 'RevealOrder') return { display: wire, masked: false }
  const order = wire['order']
  if (typeof order !== 'object' || order === null) return { display: wire, masked: false }
  const displayOrder = { ...(order as Record<string, unknown>), type: '▮▮', special: '▮▮' }
  return { display: { ...wire, order: displayOrder }, masked: true }
}

/**
 * Light validation only: accepts anything with a known `@type` and a string `player`. Used to
 * accept legal-commands entries / raw `send` payloads without re-implementing the server's
 * strict codec (the server is the authority on well-formedness).
 */
export function commandFromWire(obj: unknown): Command | null {
  if (typeof obj !== 'object' || obj === null) return null
  const record = obj as Record<string, unknown>
  const type = record['@type']
  if (typeof type !== 'string' || !(type in COMMAND_SPECS)) return null
  if (typeof record['player'] !== 'string') return null
  return obj as Command
}
