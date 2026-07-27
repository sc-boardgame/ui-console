// The status line — round/phase/turn/seat/connection, one line, used standalone (`status`)
// and as the header of most other screens (plan §8.2).

import type { Frame, GameStatus, PlayerView } from '../model/view.js'
import { topFrame } from '../model/view.js'

export interface StatusExtra {
  activeSeat?: string | null
  hotseat?: boolean
  connection?: string
  lastSeq?: number
  /** The open sub-frame's short label (`'build'`, `'research'`, …), if any — see
   *  {@link subFrameLabel}. Appended right after `status.phase`, since a `ResearchFrame`
   *  (say) sits *inside* an `ExecutionFrame`, so `phase` staying `EXECUTION` is correct; this
   *  is the missing "which sub-order" fact. */
  subFrame?: string
}

/** The frame kinds that nest *inside* a phase-level frame during Execution — a fixed short
 *  word each, for the status line's `EXECUTION · research` suffix. Every other frame kind
 *  (`ExecutionFrame`/`PlanningFrame`/`SetupFrame`/`RegroupingFrame`/`GameOverFrame`) already
 *  corresponds 1:1 to `GameStatus.phase`, so it gets no suffix. */
const SUB_FRAME_LABELS: Partial<Record<Frame['@kind'], string>> = {
  BuildFrame: 'build',
  ResearchFrame: 'research',
  MobilizeFrame: 'mobilize',
  BattleFrame: 'battle',
}

/**
 * The open sub-frame's short label, if the view's topmost frame is one of the four that nest
 * inside a phase-level frame during Execution (`BuildFrame`/`ResearchFrame`/`MobilizeFrame`/
 * `BattleFrame`) — `undefined` otherwise (including for a bare `ExecutionFrame`, where no
 * order is open yet). Verified against `view.ts`'s own frame stack — there was previously NO
 * mechanism anywhere in this module for a sub-frame suffix (a `BuildFrame` did not "already
 * read" this way; `GameStatus` alone never carried enough to compute it).
 */
export function subFrameLabel(view: PlayerView): string | undefined {
  const frame = topFrame(view)
  return frame ? SUB_FRAME_LABELS[frame['@kind']] : undefined
}

/**
 * `⏵ round 2 · EXECUTION · turn: raynor · seat: raynor (hotseat) · live@seq 214`
 * `⏵ round 2 · EXECUTION · research · turn: raynor · seat: raynor · live@seq 214`
 *
 * `extra.connection` selects the trailing connection segment: `'live'` (default when a
 * `lastSeq` is given) → `live@seq N`; `'reconnecting'` → `reconnecting…`; `'resyncing'` →
 * `resyncing…`; `'offline'` → `offline`; anything else is shown verbatim.
 */
export function formatStatusLine(status: GameStatus, extra: StatusExtra): string {
  const parts: string[] = [`round ${status.round}`, status.phase]
  if (extra.subFrame) parts.push(extra.subFrame)
  parts.push(`turn: ${status.currentPlayer ?? '—'}`)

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
