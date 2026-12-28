import { describe, expect, it, vi } from 'vitest'
import { EventStream } from './stream.js'
import type { StreamState } from './stream.js'
import { AuthError } from '../transport/errors.js'
import type { ServerClient } from '../transport/http.js'
import type { RedactedEvent } from '../model/events.js'

const enc = new TextEncoder()

function textStream(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode(text))
      controller.close()
    },
  })
}

/** A body that never closes/errors on its own — used to park the reconnect loop on a
 * pending `read()` so a test can assert in-between states without a runaway retry loop. */
function neverEndingStream(): {
  stream: ReadableStream<Uint8Array>
  close: () => void
} {
  let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      ctrl = controller
    },
  })
  return { stream, close: () => ctrl?.close() }
}

function eventFrame(seq: number, kind = 'Foo'): string {
  return `id: ${seq}\ndata: {"apiVersion":1,"seq":${seq},"event":{"@kind":"${kind}"}}\n\n`
}

function bootstrapRequiredFrame(watermark: number): string {
  return `event: bootstrap-required\ndata: {"apiVersion":1,"watermark":${watermark}}\n\n`
}

type OpenResult = { status: number; body: ReadableStream<Uint8Array> | null; cancel: () => void }

/** A fake `ServerClient` exposing just `openEventStream`, per the (fake client) test rows
 * in docs/agents/tasks/implementation.md §16. */
function makeFakeClient(respond: (lastEventId: number | undefined, callIndex: number) => Promise<OpenResult>): {
  client: ServerClient
  calls: (number | undefined)[]
} {
  const calls: (number | undefined)[] = []
  const client = {
    openEventStream: async (lastEventId?: number) => {
      const callIndex = calls.length
      calls.push(lastEventId)
      return respond(lastEventId, callIndex)
    },
  }
  return { client: client as unknown as ServerClient, calls }
}

const immediateSleep = async (): Promise<void> => {}

describe('EventStream', () => {
  it('delivers events in order and dedups seq <= lastSeq', async () => {
    const frames =
      eventFrame(5) + eventFrame(5) /* duplicate, must be skipped */ + eventFrame(6) + eventFrame(4) /* stale */
    const { client } = makeFakeClient(async (_lastEventId, callIndex) => {
      if (callIndex === 0) return { status: 200, body: textStream(frames), cancel: () => {} }
      return { status: 200, body: neverEndingStream().stream, cancel: () => {} }
    })

    const received: { seq: number; event: RedactedEvent }[] = []
    const stream = new EventStream(client, {
      onEvent: (seq, event) => received.push({ seq, event }),
      sleep: immediateSleep,
    })
    stream.start()

    await vi.waitFor(() => expect(received).toHaveLength(2))
    expect(received.map((r) => r.seq)).toEqual([5, 6])
    expect(stream.lastSeq).toBe(6)

    stream.stop()
  })

  it('settles on live and does NOT loop while an idle body stays open (no reconnect churn)', async () => {
    // Guards the layer that Bug 1 was NOT in: an open-but-silent SSE body (e.g. a fresh game with no
    // events) must leave the stream parked on `live`, opening the connection exactly once. The
    // browser-only "stuck on reconnecting" symptom came from the Vite dev proxy withholding the
    // response headers on an idle stream (so `fetch()` never resolved), not from this state machine.
    const body = neverEndingStream()
    const { client, calls } = makeFakeClient(async () => ({
      status: 200,
      body: body.stream,
      cancel: () => {},
    }))
    const states: StreamState[] = []
    const stream = new EventStream(client, {
      onEvent: () => {},
      onStateChange: (s) => states.push(s),
      sleep: immediateSleep,
    })
    stream.start()

    await vi.waitFor(() => expect(stream.state).toBe('live'))
    // Give any (erroneous) reconnect churn a chance to happen.
    await new Promise((r) => setTimeout(r, 20))
    expect(stream.state).toBe('live')
    expect(calls).toHaveLength(1) // opened once; never reconnected
    expect(states).toEqual(['connecting', 'live']) // never fell back to 'reconnecting'

    body.close()
    stream.stop()
  })

  it('reconnects with Last-Event-ID set to the last seen seq after the stream ends', async () => {
    const { client, calls } = makeFakeClient(async (_lastEventId, callIndex) => {
      if (callIndex === 0) return { status: 200, body: textStream(eventFrame(10)), cancel: () => {} }
      return { status: 200, body: neverEndingStream().stream, cancel: () => {} }
    })

    const stream = new EventStream(client, {
      onEvent: () => {},
      sleep: immediateSleep,
    })
    stream.start()

    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2))
    expect(calls[0]).toBeUndefined()
    expect(calls[1]).toBe(10)

    stream.stop()
  })

  it('uses the injected sleep for an exponential backoff sequence, capped at the last entry', async () => {
    const delays: number[] = []
    const sleep = async (ms: number): Promise<void> => {
      delays.push(ms)
    }
    const { client, calls } = makeFakeClient(async (_lastEventId, callIndex) => {
      if (callIndex < 3) throw new Error('connection refused')
      return { status: 200, body: neverEndingStream().stream, cancel: () => {} }
    })

    const stream = new EventStream(client, {
      onEvent: () => {},
      backoffMs: [10, 20, 30],
      sleep,
    })
    stream.start()

    await vi.waitFor(() => expect(calls.length).toBe(4))
    expect(delays).toEqual([10, 20, 30])

    stream.stop()
  })

  it('bootstrap-required stops the loop entirely (no auto-reconnect) and calls onBootstrapRequired', async () => {
    const { client, calls } = makeFakeClient(async () => ({
      status: 200,
      body: textStream(bootstrapRequiredFrame(4021)),
      cancel: () => {},
    }))

    const onBootstrapRequired = vi.fn()
    const stream = new EventStream(client, {
      onEvent: () => {},
      onBootstrapRequired,
      sleep: immediateSleep,
    })
    stream.start()

    await vi.waitFor(() => expect(onBootstrapRequired).toHaveBeenCalledWith(4021))
    expect(stream.state).toBe('bootstrapRequired')

    // Give any (incorrect) reconnect attempt a chance to happen, then confirm it didn't.
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(calls).toHaveLength(1)
  })

  it('stop() aborts the current connection and no further callbacks fire', async () => {
    let cancelled = false
    const { client, calls } = makeFakeClient(async () => {
      const pending = neverEndingStream()
      return {
        status: 200,
        body: pending.stream,
        cancel: () => {
          cancelled = true
          pending.close()
        },
      }
    })

    const onEvent = vi.fn()
    const stream = new EventStream(client, { onEvent, sleep: immediateSleep })
    stream.start()

    // Wait for the connection to be fully live (and `currentCancel` wired up), not just for
    // the call to have been made — `openEventStream` resolving is itself async.
    await vi.waitFor(() => expect(stream.state).toBe('live'))
    stream.stop()

    expect(stream.state).toBe('stopped')
    expect(cancelled).toBe(true)

    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(calls).toHaveLength(1)
    expect(onEvent).not.toHaveBeenCalled()
  })

  // ── the idle watchdog ──────────────────────────────────────────────────────────────────────
  //
  // A connection that dies quietly — a backgrounded phone, a carrier proxy reaping an idle socket,
  // a Wi-Fi → cellular handover — never ends the body and never errors it: `read()` simply stops
  // settling. Before the watchdog the loop parked there forever with `state === 'live'`, so the
  // client was frozen while reporting itself healthy, and only a page reload fixed it. These rows
  // are that behaviour, driven with a deliberately tiny `idleTimeoutMs` and real timers.

  it('a silent connection is aborted and reconnected once idleTimeoutMs elapses', async () => {
    const cancels: number[] = []
    const { client, calls } = makeFakeClient(async (_lastEventId, callIndex) => {
      if (callIndex === 0) {
        const first = neverEndingStream()
        return { status: 200, body: first.stream, cancel: () => cancels.push(0) }
      }
      return { status: 200, body: neverEndingStream().stream, cancel: () => {} }
    })

    const stream = new EventStream(client, {
      onEvent: () => {},
      sleep: immediateSleep,
      idleTimeoutMs: 20,
    })
    stream.start()

    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2))
    expect(cancels, 'the dead connection was left open').toEqual([0])
  })

  it('the reconnect it triggers resumes from Last-Event-ID, so nothing seen is re-delivered', async () => {
    // The whole point of cycling a merely-quiet connection: the resume header makes it free.
    const { client, calls } = makeFakeClient(async (_lastEventId, callIndex) => {
      if (callIndex === 0) {
        // One real event, then silence — the shape of a turn that arrives and is then waited on.
        let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            ctrl = controller
            controller.enqueue(enc.encode(eventFrame(9)))
          },
        })
        void ctrl
        return { status: 200, body: stream, cancel: () => {} }
      }
      return { status: 200, body: neverEndingStream().stream, cancel: () => {} }
    })

    const received: number[] = []
    const stream = new EventStream(client, {
      onEvent: (seq) => received.push(seq),
      sleep: immediateSleep,
      idleTimeoutMs: 20,
    })
    stream.start()

    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2))
    expect(received).toEqual([9])
    expect(calls[1], 'reconnected from scratch — the server would replay everything').toBe(9)
  })

  it('traffic resets the window — a stream delivering events is never cycled under it', async () => {
    // Bytes, not events, are what the watchdog measures; this asserts the live case anyway, since
    // that is the one a too-eager watchdog would break.
    let push: ((text: string) => void) | undefined
    const { client, calls } = makeFakeClient(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          push = (text: string) => controller.enqueue(enc.encode(text))
        },
      })
      return { status: 200, body: stream, cancel: () => {} }
    })

    const received: number[] = []
    const stream = new EventStream(client, {
      onEvent: (seq) => received.push(seq),
      sleep: immediateSleep,
      idleTimeoutMs: 60,
    })
    stream.start()

    await vi.waitFor(() => expect(push).toBeDefined())
    for (let i = 1; i <= 6; i++) {
      await new Promise((r) => setTimeout(r, 20))
      push!(eventFrame(i))
    }
    await vi.waitFor(() => expect(received).toHaveLength(6))
    expect(calls, 'a busy stream was cycled by the watchdog').toHaveLength(1)
    stream.stop()
  })

  it('idleTimeoutMs: 0 disables the watchdog — the pre-watchdog "wait forever" behaviour', async () => {
    const { client, calls } = makeFakeClient(async () => ({
      status: 200,
      body: neverEndingStream().stream,
      cancel: () => {},
    }))

    const stream = new EventStream(client, {
      onEvent: () => {},
      sleep: immediateSleep,
      idleTimeoutMs: 0,
    })
    stream.start()

    await vi.waitFor(() => expect(stream.state).toBe('live'))
    await new Promise((r) => setTimeout(r, 60))
    expect(calls).toHaveLength(1)
    stream.stop()
  })

  it('stop() during a silent connection does not leave the watchdog reconnecting behind it', async () => {
    const { client, calls } = makeFakeClient(async () => ({
      status: 200,
      body: neverEndingStream().stream,
      cancel: () => {},
    }))

    const stream = new EventStream(client, { onEvent: () => {}, sleep: immediateSleep, idleTimeoutMs: 20 })
    stream.start()
    await vi.waitFor(() => expect(stream.state).toBe('live'))
    stream.stop()

    const seen = calls.length
    await new Promise((r) => setTimeout(r, 80))
    expect(calls.length, 'the loop kept reconnecting after stop()').toBe(seen)
    expect(stream.state).toBe('stopped')
  })

  it('AuthError from openEventStream stops the stream without retrying', async () => {
    const { client, calls } = makeFakeClient(async () => {
      throw new AuthError()
    })

    const states: StreamState[] = []
    const stream = new EventStream(client, {
      onEvent: () => {},
      onStateChange: (s) => states.push(s),
      sleep: immediateSleep,
    })
    stream.start()

    await vi.waitFor(() => expect(stream.state).toBe('stopped'))
    expect(calls).toHaveLength(1)
    expect(states).toContain('stopped')

    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(calls).toHaveLength(1)
  })

  it('hands the clocks over, and skips a broken frame', async () => {
    const clocks = { gameLeftMs: 5, timeUp: false, turn: null, seats: [], vote: null }
    const frame = `event: clocks\ndata: ${JSON.stringify({ apiVersion: 1, clocks })}\n\n`
    const { client } = makeFakeClient(async () => ({
      status: 200,
      body: textStream(frame + 'event: clocks\ndata: {\n\n' + eventFrame(6)),
      cancel: () => {},
    }))
    const seqs: number[] = []
    const heard: unknown[] = []
    const stream = new EventStream(client, {
      onEvent: (seq) => seqs.push(seq),
      onClocks: (c) => heard.push(c),
      sleep: () => new Promise(() => {}),
    })
    stream.start()
    await vi.waitFor(() => expect(seqs).toEqual([6]))
    expect(heard).toEqual([clocks])
    stream.stop()
  })

  it('hands chat messages over without moving the resume point', async () => {
    const message = { id: 1766866000000, from: 'player2', ai: true, at: '2026-12-27T20:00:00Z', text: 'gg' }
    const chat = `event: chat\ndata: ${JSON.stringify({ apiVersion: 1, message })}\n\n`
    const { client } = makeFakeClient(async (_lastEventId, callIndex) =>
      callIndex === 0
        ? { status: 200, body: textStream(eventFrame(5) + chat + 'event: chat\ndata: {\n\n' + eventFrame(6)), cancel: () => {} }
        : { status: 200, body: neverEndingStream().stream, cancel: () => {} },
    )
    const seqs: number[] = []
    const heard: unknown[] = []
    const stream = new EventStream(client, {
      onEvent: (seq) => seqs.push(seq),
      onChat: (m) => heard.push(m),
      sleep: immediateSleep,
    })
    stream.start()
    await vi.waitFor(() => expect(seqs).toEqual([5, 6]))
    expect(heard).toEqual([message])
    expect(stream.lastSeq).toBe(6)
    stream.stop()
  })
})
