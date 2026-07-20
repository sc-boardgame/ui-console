// EventStream — connect/reconnect/backoff/resume orchestration over `ServerClient.openEventStream`
// and `SseParser`, per docs/agents/tasks/implementation.md §10 (SSE, reconnect & state-sync spec).
// No EventSource (it can't set the `Last-Event-ID` request header) — we drive the raw
// `ReadableStream<Uint8Array>` body ourselves.

import type { ServerClient } from '../transport/http.js'
import { AuthError, ForbiddenError } from '../transport/errors.js'
import { SseParser } from './parser.js'
import type { RedactedEvent } from '../model/events.js'
import type { BootstrapRequiredPayload, SseEnvelope } from '../model/wire.js'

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
  onBootstrapRequired?: (watermark: number) => void
  onStateChange?: (state: StreamState) => void
  /** Reconnect delays in ms, index capped at the last entry. Default: 0.5s..15s. */
  backoffMs?: number[]
  /** Injectable delay, so tests don't wait on real timers. Default: setTimeout-based. */
  sleep?: (ms: number) => Promise<void>
}

const DEFAULT_BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15000]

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

  /** Reads frames until the body closes/errors, or a `bootstrap-required` control frame arrives
   * (in which case this returns `true` and the caller must not reconnect). */
  private async pump(body: ReadableStream<Uint8Array> | null): Promise<boolean> {
    if (!body) return false
    const parser = new SseParser()
    const reader = body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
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

  private async backoffWait(): Promise<void> {
    const idx = Math.min(this.backoffIndex, this.backoff.length - 1)
    const delay = this.backoff[idx] ?? 0
    this.backoffIndex = Math.min(this.backoffIndex + 1, this.backoff.length - 1)
    await this.sleep(delay)
  }
}
