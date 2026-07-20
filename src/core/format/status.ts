// The status line — round/phase/turn/seat/connection, one line, used standalone (`status`)
// and as the header of most other screens (plan §8.2).

import type { GameStatus } from '../model/view.js'

export interface StatusExtra {
  activeSeat?: string | null
  hotseat?: boolean
  connection?: string
  lastSeq?: number
}

/**
 * `⏵ round 2 · EXECUTION · turn: raynor · seat: raynor (hotseat) · live@seq 214`
 *
 * `extra.connection` selects the trailing connection segment: `'live'` (default when a
 * `lastSeq` is given) → `live@seq N`; `'reconnecting'` → `reconnecting…`; `'resyncing'` →
 * `resyncing…`; `'offline'` → `offline`; anything else is shown verbatim.
 */
export function formatStatusLine(status: GameStatus, extra: StatusExtra): string {
  const parts: string[] = [`round ${status.round}`, status.phase, `turn: ${status.currentPlayer ?? '—'}`]

  if (extra.activeSeat !== undefined) {
    const hotseatSuffix = extra.hotseat ? ' (hotseat)' : ''
    parts.push(`seat: ${extra.activeSeat ?? '—'}${hotseatSuffix}`)
  }

  const connection = connectionSegment(extra)
  if (connection) parts.push(connection)

  return `⏵ ${parts.join(' · ')}`
}

function connectionSegment(extra: StatusExtra): string | null {
  if (extra.connection === undefined && extra.lastSeq === undefined) return null
  switch (extra.connection ?? 'live') {
    case 'live':
      return `live@seq ${extra.lastSeq ?? '?'}`
    case 'reconnecting':
      return 'reconnecting…'
    case 'resyncing':
      return 'resyncing…'
    case 'offline':
      return 'offline'
    default:
      return extra.connection ?? null
  }
}
