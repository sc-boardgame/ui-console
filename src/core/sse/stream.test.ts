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
})
