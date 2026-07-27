// The shared mutable state every REPL flow reads: the live session, the admin-capable
// base client, the printer, resolved connection config, and a lightweight activity signal
// the play loop waits on (fed by the session's onEvent/onTurnChange wiring).

import type { WriteStream } from 'node:fs'
import type { GameSession } from '../core/session/session.js'
import type { ServerClient } from '../core/transport/http.js'
import type { CatalogIndex } from '../core/catalogIndex.js'
import type { NavigationRoute, PlayerView } from '../core/model/view.js'
import { findFrame } from '../core/model/view.js'
import type { LabelCtx } from '../core/commands/labels.js'
import type { FmtCtx } from '../core/format/event.js'
import type { Printer } from './printer.js'
import type { ConsoleConfig } from './config.js'

/** A one-shot wakeable used by the play loop to sleep until the next event/turn change. */
export class ActivitySignal {
  private waiters: (() => void)[] = []
  private interrupted = false

  wake(): void {
    const pending = this.waiters
    this.waiters = []
    for (const resolve of pending) resolve()
  }

  /** User-requested abort (Ctrl-C during a wait): wakes waiters and latches a flag. */
  interrupt(): void {
    this.interrupted = true
    this.wake()
  }

  /** Read-and-clear the interrupt latch; the consumer decides to bail out. */
  consumeInterrupt(): boolean {
    const was = this.interrupted
    this.interrupted = false
    return was
  }

  /** Resolve on the next `wake()` or after `ms`, whichever comes first. */
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== onWake)
        resolve()
      }, ms)
      const onWake = () => {
        clearTimeout(timer)
        resolve()
      }
      this.waiters.push(onWake)
    })
  }
}

export interface LogState {
  path?: string
  stream?: WriteStream
}

export interface ReplContext {
  session: GameSession
  /** Admin-capable base client (no seat token); rebuilt by `connect`. */
  client: ServerClient
  printer: Printer
  config: ConsoleConfig
  configPath: string | undefined
  baseUrl: string
  adminToken: string | undefined
  /** Skip the pre-submit confirmation prompt (FR-5.6). */
  yes: boolean
  signal: ActivitySignal
  log: LogState
  running: boolean
  /** True while play mode owns the alternate screen: live events feed the frame, not the scrollback. */
  playScreenActive: boolean
  /**
   * Set by play mode while its full-screen frame is up: interactive flows call this before
   * each prompt/screen so every step starts from a freshly drawn frame instead of appending
   * below the previous one (which would scroll the header away). Null outside play mode.
   */
  frameRedraw: (() => Promise<void>) | null
  /**
   * One-shot notice lines (e.g. a rejection) surfaced above the next menu render — set by a
   * flow that bails back to the menu, printed and cleared by the menu's next iteration.
   */
  stickyNotice: string[]
}

export function catalog(ctx: ReplContext): CatalogIndex | undefined {
  return ctx.session.catalog
}

/**
 * A LabelCtx for command labels/menus, carrying the current view's routes when supplied, plus
 * (B3, 07-live-defects.md §B3) the open `BattleFrame`'s planet — the reference point a Retreat's
 * `route` field is read against ("stay here" vs. "cross to the OTHER end of that route"). Pass
 * `view` (not just `routes`) whenever it's on hand so the Retreat destination-planet label can
 * resolve; the bare-`routes` overload still works for callers with no `view` in scope.
 */
export function labelCtx(ctx: ReplContext, routes?: NavigationRoute[], view?: PlayerView): LabelCtx {
  return {
    catalog: ctx.session.catalog,
    routes,
    battlePlanet: view ? findFrame(view, 'BattleFrame')?.planet : undefined,
    // The view itself, not just what we derive from it. `LabelCtx.view` had been declared and
    // documented since iteration 5 Stream 3 but never populated here, so every menu label that
    // needs the view silently took its no-view branch: unit labels could not name the area the
    // unit stands in, and `labelEventCardForViewer` fell back to the bare `event card #N` for
    // every id. Threading it through changes nothing about redaction — that function still
    // branches purely on the wire location's `@kind` (a `DrawnUnread` card stays unnamed for
    // everyone, an id missing from the view stays unnamed) — it only lets it reach the branches
    // it was written for.
    view,
  }
}

/** A formatter context (viewer = active seat) for events/rejections. */
export function fmtCtx(ctx: ReplContext): FmtCtx {
  return { viewer: ctx.session.activeSeat, catalog: ctx.session.catalog }
}
