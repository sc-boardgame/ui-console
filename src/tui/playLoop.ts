// Guided play mode (plan FR-5.7). On a TTY this is a full-screen experience: we enter the
// terminal's alternate screen buffer (scrollback preserved underneath, like less/vim) and
// redraw one composed frame — status line, board (or the battle view when one is open),
// recent events — on every turn change or event burst, with the do-menu running beneath it.
// Piped/non-TTY runs keep the plain line-based behavior.
//
// Two subtleties (see docs/design/07-tui.md): during Setup `currentPlayer` is often null
// while exactly one seat has legal commands, so we probe the other held seats and
// hotseat-switch; and Ctrl-C latches ActivitySignal.interrupt() so every waiting state has
// an exit.

import { findFrame } from '../core/model/view.js'
import { formatEvent } from '../core/format/event.js'
import { formatStatusLine } from '../core/format/status.js'
import { buildBoard } from '../core/format/board.js'
import { buildBattle } from '../core/format/battle.js'
import { labelVictory } from '../core/format/victory.js'
import { buildHand } from '../core/format/hand.js'
import { ServerUnreachableError } from '../core/transport/errors.js'
import type { GameStatus } from '../core/model/view.js'
import { bold, dim, red } from './ansi.js'
import { catalog, fmtCtx } from './context.js'
import type { ReplContext } from './context.js'
import { connectionLabel } from './screens.js'
import { openDoMenu } from './doMenu.js'

const POLL_MS = 15000
const EVENT_TAIL = 6
const RULE = dim('─'.repeat(78))

export async function runPlayLoop(ctx: ReplContext): Promise<void> {
  if (!ctx.session.activeSeat) {
    ctx.printer.println('no active seat — add a seat token first (seat add <token>)')
    return
  }
  ctx.signal.consumeInterrupt() // clear any stale latch from a previous flow

  const fullScreen = ctx.printer.isTTY
  if (!fullScreen) {
    ctx.printer.println(
      bold("▶ play mode — I'll surface your turn automatically. Cancel the menu or press Ctrl-C to leave."),
    )
  }

  let exitMessage: string | null = null
  let gameOver = false
  let lastStatus: GameStatus | null = null
  if (fullScreen) {
    ctx.playScreenActive = true // live events feed the frame, not the scrollback
    // Interactive flows (menu levels, confirmation, editors) redraw the frame before each
    // prompt, so an interaction never stacks up and scrolls the header away.
    ctx.frameRedraw = async () => {
      if (lastStatus) await renderFrame(ctx, lastStatus, null)
    }
    ctx.printer.enterAltScreen()
  }
  try {
    for (;;) {
      if (!ctx.running) return
      if (ctx.signal.consumeInterrupt()) {
        exitMessage = '◀ left play mode'
        return
      }
      let status: GameStatus
      try {
        status = await ctx.session.status()
        lastStatus = status
      } catch (err) {
        if (err instanceof ServerUnreachableError) exitMessage = red(`✗ ${err.message}`)
        else exitMessage = red(`✗ ${(err as Error).message}`)
        return
      }

      if (status.phase === 'GAME_OVER') {
        gameOver = true
        return
      }

      const active = ctx.session.activeSeat
      const myTurn = active !== null && status.currentPlayer === active
      let legal = 0
      if (myTurn || status.currentPlayer === null) {
        legal = (await ctx.session.legalCommands().catch(() => [])).length
      }

      if (myTurn || (status.currentPlayer === null && legal > 0)) {
        if (fullScreen) await renderFrame(ctx, status, null)
        let res: Awaited<ReturnType<typeof openDoMenu>>
        try {
          res = await openDoMenu(ctx)
        } catch (err) {
          // A transport hiccup (e.g. a server 500) mid-menu must not crash play mode into
          // an un-reenterable state — report, breathe, re-poll.
          ctx.printer.println(red(`✗ ${(err as Error).message} — retrying shortly`))
          await ctx.signal.wait(5000)
          continue
        }
        if (res === 'cancelled') {
          exitMessage = '◀ left play mode'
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

      const waitingLine = `… waiting for ${status.currentPlayer ?? 'the game'} (round ${status.round}, ${status.phase}) — Ctrl-C to leave play mode`
      if (fullScreen) await renderFrame(ctx, status, waitingLine)
      else ctx.printer.println(waitingLine)
      await ctx.signal.wait(POLL_MS) // any event/turn change redraws immediately
    }
  } finally {
    if (fullScreen) {
      ctx.frameRedraw = null
      ctx.printer.leaveAltScreen()
      ctx.playScreenActive = false
    }
    if (exitMessage) ctx.printer.println(exitMessage)
    if (gameOver) await announceGameOver(ctx)
  }
}

/**
 * One full-screen frame: status header, board/battle, recent events, optional footer —
 * height-budgeted so the whole frame plus the menu below it fits the terminal (the events
 * pane shrinks first, then the board truncates with an honest note).
 */
async function renderFrame(ctx: ReplContext, status: GameStatus, footer: string | null): Promise<void> {
  const p = ctx.printer
  // Rows left for body content: everything minus header/rules/footer (~5) and the prompt
  // area an inquirer list needs below the frame (~12).
  const budget = Math.max(8, (p.rows ?? 40) - 17)

  let body: string[]
  try {
    const { view } = await ctx.session.view()
    const battle = findFrame(view, 'BattleFrame')
    // M10.2: a ResearchFrame has no useful board rendering — the hand screen is where the
    // technology cards you can buy actually live (doc 04 §3.2).
    const research = findFrame(view, 'ResearchFrame')
    body = battle ? buildBattle(view, catalog(ctx)) : research ? buildHand(view, catalog(ctx)) : buildBoard(view, catalog(ctx))
  } catch {
    body = [dim('(view unavailable)')]
  }
  let tail = ctx.session.eventLog().slice(-EVENT_TAIL)
  if (body.length + tail.length + 1 > budget) tail = tail.slice(-2)
  if (body.length + tail.length + 1 > budget) {
    const keep = Math.max(4, budget - tail.length - 2)
    const dropped = body.length - keep
    body = [...body.slice(0, keep), dim(`… (${dropped} more board lines — resize, or use 'board' outside play)`)]
  }

  p.clearScreen()
  p.println(
    bold(
      formatStatusLine(status, {
        activeSeat: ctx.session.activeSeat,
        hotseat: ctx.session.hotseatEnabled,
        connection: connectionLabel(ctx.session.connectionState),
        lastSeq: ctx.session.lastSeq,
      }),
    ),
  )
  p.println(RULE)
  p.printLines(body)
  if (tail.length > 0) {
    p.println(RULE)
    for (const logged of tail) {
      p.println(`  ${dim(String(logged.seq))}  ${formatEvent(logged.event, fmtCtx(ctx))}`)
    }
  }
  p.println(RULE)
  if (footer) p.println(footer)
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
      ctx.printer.println(bold(`🏁 GAME OVER — ${labelVictory(frame.resolution)}: ${frame.winners.join(', ')}`))
      return
    }
  } catch {
    // fall through to the event-log fallback
  }
  const ended = [...ctx.session.eventLog()].reverse().find((l) => l.event['@kind'] === 'GameEnded')
  if (ended) ctx.printer.println(bold(formatEvent(ended.event, fmtCtx(ctx))))
  else ctx.printer.println(bold('🏁 GAME OVER'))
}
