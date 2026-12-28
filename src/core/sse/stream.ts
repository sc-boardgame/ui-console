// EventStream — connect/reconnect/backoff/resume orchestration over `ServerClient.openEventStream`
// and `SseParser`, per docs/agents/tasks/implementation.md §10 (SSE, reconnect & state-sync spec).
// No EventSource (it can't set the `Last-Event-ID` request header) — we drive the raw
// `ReadableStream<Uint8Array>` body ourselves.
//
// ── Liveness: a silent socket is presumed dead ────────────────────────────────────────────────
//
// Every state transition in the reconnect loop below is driven by the body stream ENDING or
// ERRORING. That covers every way a connection can close politely and none of the ways it can
// die quietly, and the quiet ones are the normal case on a phone: a backgrounded tab whose
// sockets the OS has torn down, a carrier NAT or proxy reaping a connection that has carried no
// bytes for a minute, a Wi-Fi → cellular handover. In all three, `reader.read()` simply never
// settles again — no `done`, no error. The loop stays parked inside `pump()`, `state` stays
// `'live'`, and the client is frozen while reporting itself healthy: no events, no view refresh,
// no legal-command refresh, until the page is reloaded by hand.
//
// So each read is raced against {@link EventStreamOptions.idleTimeoutMs}. Silence longer than
// that is treated as death: the connection is aborted and the ordinary reconnect path runs,
// resuming from `Last-Event-ID` so the server backfills whatever was missed. Nothing is lost —
// a reconnect that turns out to have been unnecessary costs one request and backfills nothing.
//
// ⚠ **The timeout measures BYTES, not events.** That distinction is what makes it a liveness
// signal rather than an activity one: the server writes a keepalive comment every 15s an idle
// connection has nothing to send (`SseChannel.DEFAULT_KEEPALIVE_MILLIS`), and a comment resets
// this timer without producing an event. So a quiet game is not mistaken for a dead one, and the
// window can be sized against "several keepalives missed" rather than against how long a player
// might think.
//
// Against a server old enough not to send them, the timer sees only real deliveries, so a quiet
// game reconnects about once per window. That is the graceful degradation and not a second mode
// to reason about: the reconnect resumes from `Last-Event-ID`, backfills nothing and loses
// nothing.

import type { ServerClient } from '../transport/http.js'
import { AuthError, ForbiddenError } from '../transport/errors.js'
import { SseParser } from './parser.js'
import type { RedactedEvent } from '../model/events.js'
import type {
  BootstrapRequiredPayload,
  ChatMessage,
  ChatMessageResponse,
  Clocks,
  ClocksPayload,
  SseEnvelope,
} from '../model/wire.js'

export type StreamState =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'bootstrapRequired'
  | 'stopped'

export interface EventStreamOptions {
  fromSeq?: number
  onEvent: (seq: number, event: RedactedEvent) => void
  /** A chat message. It has no `seq` and is not replayed after a reconnect: read `/api/chat`. */
  onChat?: (message: ChatMessage) => void
  /** The game's clocks, on connecting and after every change. Only in a game with time limits. */
  onClocks?: (clocks: Clocks) => void
  onBootstrapRequired?: (watermark: number) => void
  onStateChange?: (state: StreamState) => void
  /** Reconnect delays in ms, index capped at the last entry. Default: 0.5s..15s. */
  backoffMs?: number[]
  /** Injectable delay, so tests don't wait on real timers. Default: setTimeout-based. */
  sleep?: (ms: number) => Promise<void>
  /**
   * How long the open connection may deliver NO BYTES AT ALL before it is presumed dead, aborted
   * and reconnected (see this file's header for why a silent socket cannot be told from a healthy
   * idle one). Counts any traffic, comments included — not just events.
   *
   * Default {@link DEFAULT_IDLE_TIMEOUT_MS}. Pass `0` (or a non-finite value) to disable the
   * watchdog entirely and keep the pre-watchdog behaviour of waiting forever.
   */
  idleTimeoutMs?: number
}

const DEFAULT_BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15000]

/**
 * The default idle watchdog window — 60s.
 *
 * Four times the server's 15s keepalive period, so three consecutive keepalives have to go missing
 * before a connection is judged dead — comfortably clear of a stalled frame or a slow hop, and
 * still short enough that a player who backgrounded the tab mid-turn is live again well inside the
 * time it takes them to read the board. The cost of it being too short is one redundant request
 * per window; the cost of it being too long is exactly the defect it exists for, so the balance is
 * deliberately struck on the cheap side.
 */
export const DEFAULT_IDLE_TIMEOUT_MS = 60_000

/** What {@link EventStream.readOrIdle} returns when the watchdog fires instead of the read. */
const IDLE = Symbol('idle')

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function safeParseJson<T>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T
  } catch {
    return undefined
  }
}

export class EventStream {
  private readonly client: ServerClient
  private readonly opts: EventStreamOptions
  private readonly backoff: number[]
  private readonly sleep: (ms: number) => Promise<void>
  /** `undefined` ⇒ the watchdog is off; see {@link EventStreamOptions.idleTimeoutMs}. */
  private readonly idleTimeoutMs: number | undefined

  private _state: StreamState = 'idle'
  private _lastSeq: number | undefined
  private started = false
  private stopRequested = false
  private backoffIndex = 0
  private currentCancel: (() => void) | undefined

  constructor(client: ServerClient, opts: EventStreamOptions) {
    this.client = client
    this.opts = opts
    this.backoff = opts.backoffMs ?? DEFAULT_BACKOFF_MS
    this.sleep = opts.sleep ?? defaultSleep
    const idle = opts.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
    this.idleTimeoutMs = Number.isFinite(idle) && idle > 0 ? idle : undefined
    this._lastSeq = opts.fromSeq
  }

  get state(): StreamState {
    return this._state
  }

  get lastSeq(): number | undefined {
    return this._lastSeq
  }

  /** Idempotent: runs the reconnect loop in the background until `stop()` or a terminal state. */
  start(): void {
    if (this.started) return
    this.started = true
    this.stopRequested = false
    void this.runLoop()
  }

  /** Aborts the current connection (if any). No further callbacks fire after this. */
  stop(): void {
    this.stopRequested = true
    this.currentCancel?.()
    this.setState('stopped')
  }

  private setState(state: StreamState): void {
    if (this._state === state) return
    this._state = state
    this.opts.onStateChange?.(state)
  }

  private async runLoop(): Promise<void> {
    let firstAttempt = true
    while (!this.stopRequested) {
      this.setState(firstAttempt ? 'connecting' : 'reconnecting')

      let handle: Awaited<ReturnType<ServerClient['openEventStream']>>
      try {
        handle = await this.client.openEventStream(this._lastSeq)
      } catch (err) {
        if (this.stopRequested) return
        if (err instanceof AuthError || err instanceof ForbiddenError) {
          this.setState('stopped')
          return
        }
        firstAttempt = false
        await this.backoffWait()
        continue
      }

      if (this.stopRequested) {
        handle.cancel()
        return
      }

      this.currentCancel = handle.cancel
      this.setState('live')
      firstAttempt = false

      const bootstrapRequired = await this.pump(handle.body)
      this.currentCancel = undefined

      if (bootstrapRequired) return // session must re-bootstrap from /api/view; no auto-reconnect
      if (this.stopRequested) return

      await this.backoffWait()
    }
  }

  /** Reads frames until the body closes/errors, the idle watchdog fires, or a
   * `bootstrap-required` control frame arrives (in which case this returns `true` and the caller
   * must not reconnect). */
  private async pump(body: ReadableStream<Uint8Array> | null): Promise<boolean> {
    if (!body) return false
    const parser = new SseParser()
    const reader = body.getReader()
    try {
      for (;;) {
        const next = await this.readOrIdle(reader)
        if (next === IDLE) {
          // Presumed dead (see this file's header). Abort so the still-pending `read()` settles
          // and the socket is released, then fall back into the reconnect loop, which resumes from
          // `Last-Event-ID` — so a connection that was merely quiet loses nothing by being cycled.
          this.currentCancel?.()
          return false
        }
        const { done, value } = next
        if (done) return false
        if (this.stopRequested) return false

        const frames = value ? parser.feed(value) : []
        for (const frame of frames) {
          if (frame.event === 'bootstrap-required') {
            const payload = safeParseJson<BootstrapRequiredPayload>(frame.data)
            this.setState('bootstrapRequired')
            if (payload) this.opts.onBootstrapRequired?.(payload.watermark)
            return true
          }

          if (frame.event === 'chat') {
            const chat = safeParseJson<ChatMessageResponse>(frame.data)
            if (chat?.message) this.opts.onChat?.(chat.message)
            continue
          }

          if (frame.event === 'clocks') {
            const payload = safeParseJson<ClocksPayload>(frame.data)
            if (payload?.clocks) this.opts.onClocks?.(payload.clocks)
            continue
          }

          const envelope = safeParseJson<SseEnvelope>(frame.data)
          if (!envelope) continue
          const seq = typeof envelope.seq === 'number' ? envelope.seq : Number(frame.id)
          if (Number.isNaN(seq)) continue
          if (this._lastSeq !== undefined && seq <= this._lastSeq) continue

          this._lastSeq = seq
          this.backoffIndex = 0
          this.opts.onEvent(seq, envelope.event)
        }
      }
    } catch {
      return false // network error mid-stream — the caller backs off and reconnects
    } finally {
      try {
        reader.releaseLock()
      } catch {
        // already released/closed — nothing to do
      }
    }
  }

  /**
   * One `reader.read()`, raced against the idle watchdog. Resolves to the read result, or to
   * {@link IDLE} when `idleTimeoutMs` elapses first; a read that REJECTS still rejects through
   * here, so `pump`'s existing catch keeps handling a genuine mid-stream error exactly as before.
   *
   * The losing read is left pending on purpose — there is nothing useful to do with a chunk that
   * arrives after the connection has been judged dead, and the reconnect backfills from
   * `Last-Event-ID` regardless. Its rejection (the abort in `pump` above causes one) is still
   * routed into the settled promise's `reject`, which is a no-op — that is what keeps it from
   * surfacing as an unhandled rejection.
   */
  private readOrIdle(
    reader: ReadableStreamDefaultReader<Uint8Array>,
  ): Promise<Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>['read']>> | typeof IDLE> {
    const ms = this.idleTimeoutMs
    if (ms === undefined) return reader.read()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(IDLE), ms)
      reader.read().then(
        (result) => {
          clearTimeout(timer)
          resolve(result)
        },
        (err: unknown) => {
          clearTimeout(timer)
          reject(err instanceof Error ? err : new Error(String(err)))
        },
      )
    })
  }

  private async backoffWait(): Promise<void> {
    const idx = Math.min(this.backoffIndex, this.backoff.length - 1)
    const delay = this.backoff[idx] ?? 0
    this.backoffIndex = Math.min(this.backoffIndex + 1, this.backoff.length - 1)
    await this.sleep(delay)
  }
}
