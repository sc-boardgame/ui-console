// Guided play mode (plan FR-5.7): wait for our turn (SSE-driven via ctx.signal), surface
// the do-menu automatically when it's our turn (or when the current player is null but
// legal commands exist — simultaneous setup steps), and repeat until GAME_OVER or the user
// backs out of the menu.

import { findFrame } from '../core/model/view.js'
import { formatEvent } from '../core/format/event.js'
import { ServerUnreachableError } from '../core/transport/errors.js'
import { bold, red } from './ansi.js'
import { fmtCtx } from './context.js'
import type { ReplContext } from './context.js'
import { openDoMenu } from './doMenu.js'

const POLL_MS = 15000

export async function runPlayLoop(ctx: ReplContext): Promise<void> {
  if (!ctx.session.activeSeat) {
    ctx.printer.println('no active seat — add a seat token first (seat add <token>)')
    return
  }
  ctx.printer.println(
    bold("▶ play mode — I'll surface your turn automatically. Cancel the menu or press Ctrl-C to leave."),
  )
  ctx.signal.consumeInterrupt() // clear any stale latch from a previous flow

  for (;;) {
    if (!ctx.running) return
    if (ctx.signal.consumeInterrupt()) {
      ctx.printer.println('◀ left play mode')
      return
    }
    let status
    try {
      status = await ctx.session.status()
    } catch (err) {
      if (err instanceof ServerUnreachableError) ctx.printer.println(red(`✗ ${err.message}`))
      else ctx.printer.println(red(`✗ ${(err as Error).message}`))
      return
    }

    if (status.phase === 'GAME_OVER') {
      await announceGameOver(ctx)
      return
    }

    const active = ctx.session.activeSeat
    const myTurn = active !== null && status.currentPlayer === active
    let legal = 0
    if (myTurn || status.currentPlayer === null) {
      legal = (await ctx.session.legalCommands().catch(() => [])).length
    }

    if (myTurn || (status.currentPlayer === null && legal > 0)) {
      const res = await openDoMenu(ctx)
      if (res === 'cancelled') {
        ctx.printer.println('◀ left play mode')
        return
      }
      if (res === 'empty') await ctx.signal.wait(POLL_MS)
      continue
    }

    // Not our turn (or nobody is named and we can't act). With hotseat on, probe the other
    // held seats — during Setup `currentPlayer` is often null while exactly one seat has
    // legal commands (e.g. the randomly-determined first faction chooser).
    if (ctx.session.hotseatEnabled) {
      const actor = await findActorAmongHeldSeats(ctx, status.currentPlayer)
      if (actor !== null) {
        ctx.printer.println(`⇄ hotseat: switching to ${actor} (they can act)`)
        await ctx.session.setActiveSeat(actor)
        continue
      }
    }

    ctx.printer.println(
      `… waiting for ${status.currentPlayer ?? 'the game'} (round ${status.round}, ${status.phase}) — Ctrl-C to leave play mode`,
    )
    await ctx.signal.wait(POLL_MS)
  }
}

/**
 * Which held, non-active seat can act right now? Prefers the named current player; with a
 * null current player it probes each held seat's own legal-commands (per-seat token).
 */
async function findActorAmongHeldSeats(
  ctx: ReplContext,
  currentPlayer: string | null,
): Promise<string | null> {
  const active = ctx.session.activeSeat
  for (const player of ctx.session.seatPlayers) {
    if (player === active) continue
    if (currentPlayer !== null && currentPlayer !== player) continue
    const n = (await ctx.session.legalCommandsFor(player).catch(() => [])).length
    if (n > 0) return player
  }
  return null
}

async function announceGameOver(ctx: ReplContext): Promise<void> {
  try {
    const { view } = await ctx.session.view({ fresh: true })
    const frame = findFrame(view, 'GameOverFrame')
    if (frame) {
      ctx.printer.println(bold(`🏁 GAME OVER — ${frame.kind} victory: ${frame.winners.join(', ')}`))
      return
    }
  } catch {
    // fall through to the event-log fallback
  }
  const ended = [...ctx.session.eventLog()].reverse().find((l) => l.event['@kind'] === 'GameEnded')
  if (ended) ctx.printer.println(bold(formatEvent(ended.event, fmtCtx(ctx))))
  else ctx.printer.println(bold('🏁 GAME OVER'))
}
