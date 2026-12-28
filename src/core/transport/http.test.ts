import { describe, expect, it } from 'vitest'
import { ServerClient } from './http.js'
import {
  ApiVersionError,
  AuthError,
  BadRequestError,
  ForbiddenError,
  HttpStatusError,
  RejectionError,
  ServerUnreachableError,
  TransportError,
} from './errors.js'

const BASE = 'http://localhost:7070'

interface RecordedCall {
  url: string
  method: string
  headers: Record<string, string>
  body: string | undefined
}

/** A fake `fetch` that records every call and answers from a simple url->Response table,
 * or from a custom handler when one is supplied. Never touches the network. */
function makeFetch(
  handler: (call: RecordedCall) => Response,
): { fetchImpl: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const headers: Record<string, string> = {}
    const h = init?.headers
    if (h) {
      if (h instanceof Headers) {
        h.forEach((v, k) => {
          headers[k] = v
        })
      } else if (Array.isArray(h)) {
        for (const [k, v] of h) headers[k] = v
      } else {
        Object.assign(headers, h as Record<string, string>)
      }
    }
    const call: RecordedCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { fetchImpl, calls }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('ServerClient — headers per endpoint', () => {
  it('getHealth hits /api/health with no auth header and checks apiVersion', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, { apiVersion: 1, status: 'ok' }))
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    await client.getHealth()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(`${BASE}/api/health`)
    expect(calls[0]!.headers.Authorization).toBeUndefined()
  })

  it('drops trailing slashes from baseUrl', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, { apiVersion: 1, status: 'ok' }))
    await new ServerClient({ baseUrl: `${BASE}//`, fetchImpl }).getHealth()
    expect(calls[0]!.url).toBe(`${BASE}/api/health`)
  })

  it('getMeta strips apiVersion from the returned Meta', async () => {
    const { fetchImpl } = makeFetch(() =>
      jsonResponse(200, {
        apiVersion: 1,
        gameId: 'g1',
        players: ['raynor', 'kerrigan'],
        ruleset: { broodWar: false, variants: [] },
      }),
    )
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    const meta = await client.getMeta()
    expect(meta).toEqual({
      gameId: 'g1',
      players: ['raynor', 'kerrigan'],
      ruleset: { broodWar: false, variants: [] },
    })
    expect((meta as unknown as { apiVersion?: number }).apiVersion).toBeUndefined()
  })

  it('getStatus strips apiVersion from the returned GameStatus', async () => {
    const { fetchImpl } = makeFetch(() =>
      jsonResponse(200, { apiVersion: 1, round: 2, phase: 'EXECUTION', currentPlayer: 'raynor' }),
    )
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    const status = await client.getStatus()
    expect(status).toEqual({ round: 2, phase: 'EXECUTION', currentPlayer: 'raynor' })
  })

  it('getCatalog does not require/check apiVersion (schemaVersion instead)', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse(200, { schemaVersion: 16, cards: [], units: [] }),
    )
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    const catalog = await client.getCatalog()
    expect(catalog.schemaVersion).toBe(16)
    expect(calls[0]!.url).toBe(`${BASE}/api/catalog`)
  })

  it('getView sends Authorization: Bearer <seatToken>', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse(200, { apiVersion: 1, seq: 5, view: { player: 'raynor' } }),
    )
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok-123', fetchImpl })
    const { seq, view } = await client.getView()
    expect(seq).toBe(5)
    expect(view).toEqual({ player: 'raynor' })
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok-123')
  })

  it('getView without a configured seat token throws a clear TransportError, without fetching', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, {}))
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    await expect(client.getView()).rejects.toBeInstanceOf(TransportError)
    expect(calls).toHaveLength(0)
  })

  it('getLegalCommands sends the bearer token and returns the raw command array', async () => {
    const cmds = [{ '@type': 'DeclineEventCards', player: 'raynor' }]
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse(200, { apiVersion: 1, commands: cmds }),
    )
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const result = await client.getLegalCommands()
    expect(result).toEqual(cmds)
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok')
  })

  it('postCommand sends Content-Type, Authorization and the JSON body, returns events', async () => {
    const cmd = { '@type': 'DeclineEventCards', player: 'raynor' }
    const events = [{ seq: 8, event: { '@kind': 'EventCardsDiscardedUnexecuted' } }]
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, { apiVersion: 1, events }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const result = await client.postCommand(cmd)
    expect(result).toEqual(events)
    expect(calls[0]!.method).toBe('POST')
    expect(calls[0]!.headers['Content-Type']).toBe('application/json')
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok')
    expect(JSON.parse(calls[0]!.body ?? '')).toEqual(cmd)
  })

  it('getChat asks for the messages after an id, postChat sends one', async () => {
    const message = { id: 7, from: 'raynor', ai: false, at: '2026-12-27T20:00:00Z', text: 'hi' }
    const { fetchImpl, calls } = makeFetch((call) =>
      jsonResponse(200, call.method === 'POST' ? { apiVersion: 1, message } : { apiVersion: 1, messages: [message] }),
    )
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    expect(await client.getChat(6)).toEqual([message])
    expect(calls[0]!.url).toBe(`${BASE}/api/chat?after=6`)
    expect(await client.postChat('hi')).toEqual(message)
    expect(JSON.parse(calls[1]!.body ?? '')).toEqual({ text: 'hi' })
    expect(calls[1]!.headers.Authorization).toBe('Bearer tok')
  })

  it('voteOnSeat and imBack speak for the seat', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, { apiVersion: 1, clocks: {} }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    await client.voteOnSeat('AI', 'openai')
    await client.voteOnSeat('REMOVE')
    await client.imBack()
    expect(calls.map((c) => c.url)).toEqual([`${BASE}/api/clocks/vote`, `${BASE}/api/clocks/vote`, `${BASE}/api/clocks/back`])
    expect(calls.map((c) => JSON.parse(c.body ?? ''))).toEqual([{ choice: 'AI', key: 'openai' }, { choice: 'REMOVE', key: null }, {}])
    expect(calls.every((c) => c.headers.Authorization === 'Bearer tok')).toBe(true)
  })

  it('answerForfeit names the AI', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, { apiVersion: 1, clocks: {} }))
    await new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl }).answerForfeit('player2', true)
    expect(calls[0]!.url).toBe(`${BASE}/api/clocks/forfeit/vote`)
    expect(JSON.parse(calls[0]!.body ?? '')).toEqual({ player: 'player2', accept: true })
  })

  it('getClocks reads the clocks, and none from a server without them', async () => {
    const clocks = { gameLeftMs: 5, timeUp: false, turn: null, seats: [], vote: null }
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, { apiVersion: 1, clocks }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    expect(await client.getClocks()).toEqual(clocks)
    expect(calls[0]!.url).toBe(`${BASE}/api/clocks`)
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok')
    const older = makeFetch(() => jsonResponse(404, {}))
    expect(await new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl: older.fetchImpl }).getClocks()).toBeNull()
  })

  it('adminBootstrap sends X-Admin-Token and returns the parsed response', async () => {
    const resp = {
      apiVersion: 1,
      gameId: 'g1',
      players: ['raynor'],
      seats: [{ player: 'raynor', token: 'tok-abc' }],
    }
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, resp))
    const client = new ServerClient({ baseUrl: BASE, adminToken: 'admin-1', fetchImpl })
    const result = await client.adminBootstrap({ players: ['raynor'] })
    expect(result).toEqual(resp)
    expect(calls[0]!.headers['X-Admin-Token']).toBe('admin-1')
    expect(calls[0]!.headers.Authorization).toBeUndefined()
  })

  it('adminSnapshot sends X-Admin-Token and the file body', async () => {
    const resp = { apiVersion: 1, watermark: 42, file: 'snap.json' }
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, resp))
    const client = new ServerClient({ baseUrl: BASE, adminToken: 'admin-1', fetchImpl })
    const result = await client.adminSnapshot('snap.json')
    expect(result).toEqual(resp)
    expect(calls[0]!.headers['X-Admin-Token']).toBe('admin-1')
    expect(JSON.parse(calls[0]!.body ?? '')).toEqual({ file: 'snap.json' })
  })

  it('admin calls without a configured admin token throw a clear TransportError', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(200, {}))
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    await expect(client.adminSnapshot('f')).rejects.toBeInstanceOf(TransportError)
    expect(calls).toHaveLength(0)
  })

  it('withSeatToken derives a client sharing baseUrl/adminToken/fetchImpl with a new seat token', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse(200, { apiVersion: 1, seq: 1, view: {} }),
    )
    const base = new ServerClient({ baseUrl: BASE, seatToken: 'old', adminToken: 'admin', fetchImpl })
    const derived = base.withSeatToken('new-token')
    expect(derived.baseUrl).toBe(BASE)
    await derived.getView()
    expect(calls[0]!.headers.Authorization).toBe('Bearer new-token')
  })
})

describe('ServerClient — openEventStream', () => {
  it('sends Accept: text/event-stream, bearer auth, and Last-Event-ID when given', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close()
      },
    })
    const { fetchImpl, calls } = makeFetch(() => new Response(body, { status: 200 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const handle = await client.openEventStream(41)
    expect(handle.status).toBe(200)
    expect(calls[0]!.url).toBe(`${BASE}/api/events`)
    expect(calls[0]!.headers.Accept).toBe('text/event-stream')
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok')
    expect(calls[0]!.headers['Last-Event-ID']).toBe('41')
  })

  it('omits Last-Event-ID when no lastEventId is given', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close()
      },
    })
    const { fetchImpl, calls } = makeFetch(() => new Response(body, { status: 200 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    await client.openEventStream()
    expect(calls[0]!.headers['Last-Event-ID']).toBeUndefined()
  })

  it('cancel() aborts the underlying request', async () => {
    let sawAbort = false
    const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const signal = init?.signal
      signal?.addEventListener('abort', () => {
        sawAbort = true
      })
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.close()
        },
      })
      return new Response(body, { status: 200 })
    }) as typeof fetch
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const handle = await client.openEventStream()
    handle.cancel()
    expect(sawAbort).toBe(true)
  })

  it('maps a non-200 status to the same typed errors as other endpoints', async () => {
    const { fetchImpl } = makeFetch(() => new Response('nope', { status: 401 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    await expect(client.openEventStream()).rejects.toBeInstanceOf(AuthError)
  })
})

describe('ServerClient — apiVersion check', () => {
  it('throws ApiVersionError when apiVersion does not match', async () => {
    const { fetchImpl } = makeFetch(() => jsonResponse(200, { apiVersion: 2, status: 'ok' }))
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    const err = await client.getHealth().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiVersionError)
    expect((err as ApiVersionError).expected).toBe(1)
    expect((err as ApiVersionError).actual).toBe(2)
  })
})

describe('ServerClient — status → typed error mapping', () => {
  it('401 -> AuthError', async () => {
    const { fetchImpl } = makeFetch(() => new Response('bad token', { status: 401 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    await expect(client.getView()).rejects.toBeInstanceOf(AuthError)
  })

  it('403 -> ForbiddenError', async () => {
    const { fetchImpl } = makeFetch(() => new Response('forbidden', { status: 403 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    await expect(client.getView()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('400 -> BadRequestError carrying the response body text', async () => {
    const { fetchImpl } = makeFetch(() => new Response('strict decode failed', { status: 400 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const err = await client.getView().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(BadRequestError)
    expect((err as BadRequestError).body).toBe('strict decode failed')
  })

  it('422 -> RejectionError carrying the parsed rejection', async () => {
    const rejection = { '@kind': 'NotYourTurn', expected: 'kerrigan', actual: 'raynor', rule: 'PLAN_BG_020' }
    const { fetchImpl } = makeFetch(() => jsonResponse(422, { apiVersion: 1, rejection }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const err = await client
      .postCommand({ '@type': 'DeclineEventCards', player: 'raynor' })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(RejectionError)
    expect((err as RejectionError).rejection).toEqual(rejection)
  })

  it('other non-2xx -> HttpStatusError carrying status and body', async () => {
    const { fetchImpl } = makeFetch(() => new Response('boom', { status: 500 }))
    const client = new ServerClient({ baseUrl: BASE, seatToken: 'tok', fetchImpl })
    const err = await client.getView().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HttpStatusError)
    expect((err as HttpStatusError).status).toBe(500)
    expect((err as HttpStatusError).body).toBe('boom')
  })
})

describe('ServerClient — network failure', () => {
  it('a throwing fetch (e.g. connection refused) becomes ServerUnreachableError naming the baseUrl', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    const client = new ServerClient({ baseUrl: BASE, fetchImpl })
    const err = await client.getHealth().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ServerUnreachableError)
    expect((err as ServerUnreachableError).message).toContain(BASE)
  })
})

describe('ServerClient — default fetchImpl binding (browser Illegal-invocation regression)', () => {
  // In a real browser, calling the global `fetch` with a non-`Window` `this` throws
  // "Illegal invocation" synchronously. Node's fetch does not enforce that binding, so we
  // cannot reproduce the throw here; instead we assert the *mechanism*: the default
  // fetchImpl must NOT invoke the global `fetch` with the ServerClient as its `this`.
  it('does not call the global fetch with the ServerClient as its `this`', async () => {
    const originalFetch = globalThis.fetch
    let capturedThis: unknown = Symbol('unset')
    let wasCalled = false
    try {
      // Non-arrow function so it observes the call-site `this`.
      globalThis.fetch = function (this: unknown, _input: unknown, _init?: unknown): Promise<Response> {
        capturedThis = this
        wasCalled = true
        return Promise.resolve(new Response(JSON.stringify({ apiVersion: 1, status: 'ok' }), { status: 200 }))
      } as typeof fetch

      // No fetchImpl -> exercises the default.
      const client = new ServerClient({ baseUrl: '' })
      await client.getHealth()

      expect(wasCalled).toBe(true)
      // On the OLD `?? fetch` code, `this` would be the ServerClient -> this fails.
      expect(capturedThis).not.toBe(client)
      // On the arrow-wrapper fix, the inner bare call is Window/global-bound (or undefined
      // under strict module scope in Node).
      expect(capturedThis === globalThis || capturedThis === undefined).toBe(true)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
