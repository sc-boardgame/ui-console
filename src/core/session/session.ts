// GameSession — the one stateful orchestrator the frontend talks to (plan §5).
// Owns the seat/token registry, one live event stream for the active seat, the view
// cache + staleness flag, per-seat event logs, and hotseat auto-switching. The server
// stays authoritative: screens render from a (re-fetched) PlayerView, never from
// client-side event folding (plan FR-3.3).

import { ServerClient } from '../transport/http.js'
import { RejectionError } from '../transport/errors.js'
import { EventStream, type StreamState } from '../sse/stream.js'
import { EventLog, type LoggedEvent } from './eventLog.js'
import { CatalogIndex } from '../catalogIndex.js'
import type { Command } from '../model/commands.js'
import type { RedactedEvent } from '../model/events.js'
import type { Rejection } from '../model/rejections.js'
import type { SeqEvent } from '../model/wire.js'
import type { CatalogJson } from '../model/catalog.js'
import type { GameStatus, Meta, PlayerView } from '../model/view.js'

export type SubmitResult =
  | { ok: true; events: SeqEvent[] }
  | { ok: false; rejection: Rejection }

/** Structural client interface (what the session actually uses) so tests can fake it. */
export interface ServerClientLike {
  getStatus(): Promise<GameStatus>
  getMeta(): Promise<Meta>
  getCatalog(): Promise<CatalogJson>
  getView(): Promise<{ seq: number; view: PlayerView }>
  getLegalCommands(): Promise<Command[]>
  postCommand(cmd: unknown): Promise<SeqEvent[]>
  withSeatToken(token: string): ServerClientLike
}

/** Structural stream interface so tests can inject a fake. */
export interface EventStreamLike {
  start(): void
  stop(): void
  readonly state: StreamState
  readonly lastSeq: number | undefined
}

export interface StreamFactoryOptions {
  fromSeq?: number
  onEvent: (seq: number, event: RedactedEvent) => void
  onBootstrapRequired?: (watermark: number) => void
  onStateChange?: (state: StreamState) => void
}

export interface GameSessionOptions {
  baseUrl: string
  adminToken?: string
  fetchImpl?: typeof fetch
  /** Injectable for tests; defaults to constructing a real ServerClient. */
  client?: ServerClientLike
  /** Injectable for tests; defaults to constructing a real EventStream. */
  streamFactory?: (client: ServerClientLike, opts: StreamFactoryOptions) => EventStreamLike
  logCapacity?: number
}

export interface SessionCallbacks {
  /** Fires once per newly-inserted event on the active seat's log. */
  onEvent?: (seq: number, event: RedactedEvent, seat: string) => void
  onConnectionState?: (state: StreamState) => void
  /** Fires when the server-side current player changes (after any hotseat switch). */
  onTurnChange?: (currentPlayer: string | null) => void
  /** Human-readable notices (resyncs, seat switches). */
  onNotice?: (line: string) => void
}

interface Seat {
  player: string
  token: string
  client: ServerClientLike
  log: EventLog
}

export class GameSession {
  readonly client: ServerClientLike
  catalog: CatalogIndex | undefined
  hotseatEnabled = false

  private readonly seats = new Map<string, Seat>()
  private activeSeatName: string | null = null
  private stream: EventStreamLike | undefined
  private readonly streamFactory: (
    client: ServerClientLike,
    opts: StreamFactoryOptions,
  ) => EventStreamLike
  private readonly logCapacity: number
  private viewCache: { seq: number; view: PlayerView } | undefined
  private viewStale = true
  private callbacks: SessionCallbacks = {}
  private lastKnownTurn: string | null | undefined
  private turnCheckQueued = false
  private closed = false

  constructor(opts: GameSessionOptions) {
    this.client =
      opts.client ??
      new ServerClient({
        baseUrl: opts.baseUrl,
        adminToken: opts.adminToken,
        fetchImpl: opts.fetchImpl,
      })
    this.streamFactory =
      opts.streamFactory ??
      // The default factory is only reached with a real ServerClient (the default client);
      // a fake ServerClientLike always comes paired with a fake streamFactory in tests.
      ((client, streamOpts) => new EventStream(client as ServerClient, streamOpts))
    this.logCapacity = opts.logCapacity ?? 1000
  }

  on(callbacks: SessionCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks }
  }

  get activeSeat(): string | null {
    return this.activeSeatName
  }

  get seatPlayers(): string[] {
    return [...this.seats.keys()]
  }

  seatToken(player: string): string | undefined {
    return this.seats.get(player)?.token
  }

  get connectionState(): StreamState {
    return this.stream?.state ?? 'idle'
  }

  get lastSeq(): number | undefined {
    return this.stream?.lastSeq ?? this.viewCache?.seq
  }

  async loadCatalog(): Promise<CatalogIndex> {
    if (!this.catalog) this.catalog = new CatalogIndex(await this.client.getCatalog())
    return this.catalog
  }

  status(): Promise<GameStatus> {
    return this.client.getStatus()
  }

  meta(): Promise<Meta> {
    return this.client.getMeta()
  }

  /**
   * Register a seat token: resolves which player it belongs to via GET /api/view.
   * Returns the player name. Re-adding a player's token replaces the old one.
   */
  async addSeat(token: string): Promise<string> {
    const client = this.client.withSeatToken(token)
    const { view } = await client.getView()
    const player = view.player
    const existing = this.seats.get(player)
    this.seats.set(player, {
      player,
      token,
      client,
      log: existing?.log ?? new EventLog(this.logCapacity),
    })
    if (this.activeSeatName === null) {
      this.activeSeatName = player
      await this.bootstrap()
    }
    return player
  }

  /** Switch the active seat: full re-bootstrap under the new token (per-seat redaction). */
  async setActiveSeat(player: string): Promise<void> {
    if (!this.seats.has(player)) throw new Error(`no seat token registered for "${player}"`)
    if (this.activeSeatName === player) return
    this.activeSeatName = player
    await this.bootstrap()
  }

  /** Fetch a fresh view for the active seat and (re)subscribe the event stream from its seq. */
  async bootstrap(): Promise<void> {
    const seat = this.requireActiveSeat()
    this.stream?.stop()
    const { seq, view } = await seat.client.getView()
    this.viewCache = { seq, view }
    this.viewStale = false
    this.stream = this.streamFactory(seat.client, {
      fromSeq: seq,
      onEvent: (s, ev) => this.handleIncomingEvent(s, ev),
      onBootstrapRequired: () => {
        this.callbacks.onNotice?.('⟳ fell behind the event stream — resyncing from a fresh snapshot')
        void this.bootstrap().catch(() => {})
      },
      onStateChange: (state) => this.callbacks.onConnectionState?.(state),
    })
    this.stream.start()
  }

  /** Force a full re-bootstrap (FR-3.5). */
  resync(): Promise<void> {
    return this.bootstrap()
  }

  /** The active seat's view — cached until an event arrives, unless `fresh` is set. */
  async view(opts?: { fresh?: boolean }): Promise<{ seq: number; view: PlayerView }> {
    const seat = this.requireActiveSeat()
    if (!this.viewCache || this.viewStale || opts?.fresh) {
      const { seq, view } = await seat.client.getView()
      this.viewCache = { seq, view }
      this.viewStale = false
    }
    return this.viewCache
  }

  legalCommands(): Promise<Command[]> {
    return this.requireActiveSeat().client.getLegalCommands()
  }

  /** Legal commands for any held seat (used to find who can act when `currentPlayer` is null). */
  legalCommandsFor(player: string): Promise<Command[]> {
    const seat = this.seats.get(player)
    if (!seat) throw new Error(`no seat token registered for "${player}"`)
    return seat.client.getLegalCommands()
  }

  /**
   * Submit one command as the active seat. Accepted → events render immediately via the
   * log (SSE copies dedup by seq); rejected (422) → returned as a value, other transport
   * errors keep throwing.
   */
  async submit(cmd: Command | Record<string, unknown>): Promise<SubmitResult> {
    const seat = this.requireActiveSeat()
    try {
      const events = await seat.client.postCommand(cmd)
      for (const { seq, event } of events) this.insertEvent(seat, seq, event)
      this.scheduleTurnCheck()
      return { ok: true, events }
    } catch (err) {
      if (err instanceof RejectionError) return { ok: false, rejection: err.rejection }
      throw err
    }
  }

  eventLog(player?: string): readonly LoggedEvent[] {
    const name = player ?? this.activeSeatName
    if (!name) return []
    return this.seats.get(name)?.log.list() ?? []
  }

  close(): void {
    this.closed = true
    this.stream?.stop()
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private requireActiveSeat(): Seat {
    if (!this.activeSeatName) throw new Error('no active seat — add a seat token first')
    const seat = this.seats.get(this.activeSeatName)
    if (!seat) throw new Error(`no seat token registered for "${this.activeSeatName}"`)
    return seat
  }

  private handleIncomingEvent(seq: number, event: RedactedEvent): void {
    const seat = this.activeSeatName ? this.seats.get(this.activeSeatName) : undefined
    if (!seat) return
    this.insertEvent(seat, seq, event)
    this.scheduleTurnCheck()
  }

  private insertEvent(seat: Seat, seq: number, event: RedactedEvent): void {
    if (!seat.log.add(seq, event)) return
    this.viewStale = true
    this.callbacks.onEvent?.(seq, event, seat.player)
  }

  /**
   * Debounced: after a burst of events, check whose turn it is; hotseat-switch if we
   * hold that seat; emit onTurnChange when the current player changed.
   */
  private scheduleTurnCheck(): void {
    if (this.turnCheckQueued || this.closed) return
    this.turnCheckQueued = true
    void Promise.resolve().then(async () => {
      await new Promise((r) => setTimeout(r, 25))
      this.turnCheckQueued = false
      if (this.closed) return
      try {
        const status = await this.client.getStatus()
        const current = status.currentPlayer
        const changed = current !== this.lastKnownTurn
        this.lastKnownTurn = current
        if (
          this.hotseatEnabled &&
          current !== null &&
          current !== this.activeSeatName &&
          this.seats.has(current)
        ) {
          this.callbacks.onNotice?.(`⇄ hotseat: switching to ${current} (their turn)`)
          await this.setActiveSeat(current)
        }
        if (changed) this.callbacks.onTurnChange?.(current)
      } catch {
        // status polling is best-effort; connection issues surface via the stream state
      }
    })
  }
}
