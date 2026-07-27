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
 * though the wire must carry them.
 *
 * Historically this masked `RevealOrder`'s `order` id, which baked the face-down token's
 * `type`/`special` into the composite `OrderId` even though the order was still face-down when
 * the command was being confirmed (`PLAN-BG-060` hides it even from its own owner). Engine commit
 * bf6039b removed that field — `RevealOrder` now names only the (public) `planet` — so there is
 * no longer a secret-bearing value on this command's wire, and no other command carries one
 * either. No wire shape currently needs masking; the hook stays (returning identity) so a future
 * one can reuse it without re-deriving the display/masked contract.
 */
export function wireForDisplay(wire: Record<string, unknown>): {
  display: Record<string, unknown>
  masked: boolean
} {
  return { display: wire, masked: false }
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
