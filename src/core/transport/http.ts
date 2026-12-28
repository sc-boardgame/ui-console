// ServerClient — the sole HTTP entry point into the server, per server/docs/api-reference.md
// §2 (endpoints), §5 (auth). One method per endpoint; every method returns a parsed, typed
// body or throws a typed error from ./errors.js. Isomorphic: only WHATWG `fetch`,
// `Response`, `ReadableStream`, `AbortController` — no `node:*` imports.

import type { Command } from '../model/commands.js'
import type { CatalogJson } from '../model/catalog.js'
import type { Rejection } from '../model/rejections.js'
import type {
  BootstrapRequest,
  BootstrapResponse,
  ChatMessage,
  ChatMessageResponse,
  ChatResponse,
  Clocks,
  ClocksPayload,
  CommandOkResponse,
  LegalCommandsResponse,
  MetaResponse,
  SeatVote,
  SeqEvent,
  SnapshotResponse,
  StatusResponse,
  ViewResponse,
} from '../model/wire.js'
import { API_VERSION } from '../model/wire.js'
import type { GameStatus, Meta, PlayerView } from '../model/view.js'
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

export interface ServerClientOptions {
  baseUrl: string
  seatToken?: string
  adminToken?: string
  fetchImpl?: typeof fetch
}

export interface EventStreamHandle {
  status: number
  body: ReadableStream<Uint8Array> | null
  cancel: () => void
}

/** Envelope-shaped bodies from `apiVersion`-carrying JSON endpoints (all but `/api/catalog`). */
interface ApiVersioned {
  apiVersion: number
}

function withoutTrailingSlashes(url: string): string {
  let end = url.length
  while (url[end - 1] === '/') end--
  return url.slice(0, end)
}

export class ServerClient {
  readonly baseUrl: string
  private readonly seatToken: string | undefined
  private readonly adminToken: string | undefined
  private readonly fetchImpl: typeof fetch

  constructor(opts: ServerClientOptions) {
    this.baseUrl = withoutTrailingSlashes(opts.baseUrl)
    this.seatToken = opts.seatToken
    this.adminToken = opts.adminToken
    // Wrap the global `fetch` in an arrow so it is never invoked as a method of this
    // ServerClient. In a real browser, calling the global `fetch` with a non-`Window`
    // `this` throws "Illegal invocation" synchronously; the arrow ignores the call-site
    // `this` and the inner bare `fetch(...)` stays Window-bound. An injected fetchImpl
    // (tests) is passed through untouched.
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init))
  }

  /** A cheap derived client for a different seat, sharing fetchImpl/adminToken. */
  withSeatToken(token: string): ServerClient {
    return new ServerClient({
      baseUrl: this.baseUrl,
      seatToken: token,
      adminToken: this.adminToken,
      fetchImpl: this.fetchImpl,
    })
  }

  private seatHeaders(): Record<string, string> {
    if (!this.seatToken) {
      throw new TransportError('no seat token configured — add one before calling seat endpoints')
    }
    return { Authorization: `Bearer ${this.seatToken}` }
  }

  private adminHeaders(): Record<string, string> {
    if (!this.adminToken) {
      throw new TransportError('no admin token configured — add one before calling admin endpoints')
    }
    return { 'X-Admin-Token': this.adminToken }
  }

  private async doFetch(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, init)
    } catch (cause) {
      throw new ServerUnreachableError(this.baseUrl, cause)
    }
  }

  /** Status-code → typed-error mapping shared by every endpoint (§14 error matrix). */
  private async throwForStatus(res: Response): Promise<never> {
    const bodyText = await res.text().catch(() => '')
    switch (res.status) {
      case 401:
        throw new AuthError()
      case 403:
        throw new ForbiddenError()
      case 400:
        throw new BadRequestError(bodyText)
      case 422: {
        throw new RejectionError(parseRejectionBody(bodyText))
      }
      default:
        throw new HttpStatusError(res.status, bodyText)
    }
  }

  private checkApiVersion(body: ApiVersioned): void {
    if (body.apiVersion !== API_VERSION) {
      throw new ApiVersionError(API_VERSION, body.apiVersion)
    }
  }

  /** GET a JSON envelope, mapping non-200 to a typed error and checking `apiVersion`. */
  private async getJson<T extends ApiVersioned>(
    path: string,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const res = await this.doFetch(path, { headers })
    if (res.status !== 200) await this.throwForStatus(res)
    const body = (await res.json()) as T
    this.checkApiVersion(body)
    return body
  }

  async getHealth(): Promise<void> {
    await this.getJson<ApiVersioned & { status: string }>('/api/health')
  }

  async getMeta(): Promise<Meta> {
    const body = await this.getJson<MetaResponse>('/api/meta')
    return { gameId: body.gameId, players: body.players, ruleset: body.ruleset }
  }

  async getStatus(): Promise<GameStatus> {
    const body = await this.getJson<StatusResponse>('/api/status')
    return { round: body.round, phase: body.phase, currentPlayer: body.currentPlayer }
  }

  /** `/api/catalog` carries `schemaVersion`, not `apiVersion` — no version check here. */
  async getCatalog(): Promise<CatalogJson> {
    const res = await this.doFetch('/api/catalog', {})
    if (res.status !== 200) await this.throwForStatus(res)
    return (await res.json()) as CatalogJson
  }

  async getView(): Promise<{ seq: number; view: PlayerView }> {
    const body = await this.getJson<ViewResponse>('/api/view', this.seatHeaders())
    return { seq: body.seq, view: body.view }
  }

  async getLegalCommands(): Promise<Command[]> {
    const body = await this.getJson<LegalCommandsResponse>('/api/legal-commands', this.seatHeaders())
    return body.commands as Command[]
  }

  /** `200` → the events also delivered on the SSE feed; `422` → throws `RejectionError`. */
  async postCommand(cmd: unknown): Promise<SeqEvent[]> {
    const res = await this.doFetch('/api/commands', {
      method: 'POST',
      headers: { ...this.seatHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    })
    if (res.status !== 200) await this.throwForStatus(res)
    const body = (await res.json()) as CommandOkResponse
    this.checkApiVersion(body)
    return body.events
  }

  /** The chat messages newer than `after`, oldest first. A server without a chat answers `404`. */
  async getChat(after = 0): Promise<ChatMessage[]> {
    const body = await this.getJson<ChatResponse>(`/api/chat?after=${after}`, this.seatHeaders())
    return body.messages
  }

  /** `400` → the text is empty or too long; `429` → this seat is writing too fast. */
  async postChat(text: string): Promise<ChatMessage> {
    const res = await this.doFetch('/api/chat', {
      method: 'POST',
      headers: { ...this.seatHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (res.status !== 200) await this.throwForStatus(res)
    const body = (await res.json()) as ChatMessageResponse
    this.checkApiVersion(body)
    return body.message
  }

  /** Vote on a seat whose player is gone. `provider` offers this player's saved API key for the AI. */
  async voteOnSeat(choice: SeatVote, provider: string | null = null): Promise<void> {
    await this.postClocks('/vote', { choice, key: provider })
  }

  /** Say whether the AI `player`, which asks for it, may give up. */
  async answerForfeit(player: string, accept: boolean): Promise<void> {
    await this.postClocks('/forfeit/vote', { player, accept })
  }

  /** Tell the server that this seat's player is there. */
  async imBack(): Promise<void> {
    await this.postClocks('/back', {})
  }

  /** `null` from a server that knows no clocks. */
  async getClocks(): Promise<Clocks | null> {
    const res = await this.doFetch('/api/clocks', { headers: this.seatHeaders() })
    if (res.status === 404) return null
    if (res.status !== 200) await this.throwForStatus(res)
    const body = (await res.json()) as ClocksPayload
    this.checkApiVersion(body)
    return body.clocks
  }

  private async postClocks(path: string, body: unknown): Promise<void> {
    const res = await this.doFetch(`/api/clocks${path}`, {
      method: 'POST',
      headers: { ...this.seatHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.status !== 200) await this.throwForStatus(res)
  }

  async adminBootstrap(body: BootstrapRequest): Promise<BootstrapResponse> {
    const res = await this.doFetch('/admin/bootstrap', {
      method: 'POST',
      headers: { ...this.adminHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.status !== 200) await this.throwForStatus(res)
    const parsed = (await res.json()) as BootstrapResponse
    this.checkApiVersion(parsed)
    return parsed
  }

  async adminSnapshot(file: string): Promise<SnapshotResponse> {
    const res = await this.doFetch('/admin/snapshot', {
      method: 'POST',
      headers: { ...this.adminHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ file }),
    })
    if (res.status !== 200) await this.throwForStatus(res)
    const parsed = (await res.json()) as SnapshotResponse
    this.checkApiVersion(parsed)
    return parsed
  }

  /**
   * Opens the raw SSE response for `GET /api/events`. Callers feed `body` through
   * `sse/parser.ts` themselves (no EventSource — we must set `Last-Event-ID` as a request
   * header, which EventSource cannot do).
   */
  async openEventStream(lastEventId?: number): Promise<EventStreamHandle> {
    const controller = new AbortController()
    const headers: Record<string, string> = {
      ...this.seatHeaders(),
      Accept: 'text/event-stream',
    }
    if (typeof lastEventId === 'number') headers['Last-Event-ID'] = String(lastEventId)

    let res: Response
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/events`, {
        headers,
        signal: controller.signal,
      })
    } catch (cause) {
      throw new ServerUnreachableError(this.baseUrl, cause)
    }

    if (res.status !== 200) {
      await this.throwForStatus(res)
    }

    return { status: res.status, body: res.body, cancel: () => controller.abort() }
  }
}

function parseRejectionBody(bodyText: string): Rejection {
  try {
    const parsed = JSON.parse(bodyText) as { rejection?: Rejection }
    if (parsed.rejection) return parsed.rejection
  } catch {
    // fall through to the synthetic fallback below — never throw a parse error out of
    // status mapping, the caller wants a RejectionError either way.
  }
  return { '@kind': 'Unknown', rule: 'UNKNOWN', raw: bodyText }
}
