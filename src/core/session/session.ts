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
import type { ChatMessage, Clocks, SeatVote, SeqEvent } from '../model/wire.js'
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
  getChat(after?: number): Promise<ChatMessage[]>
  postChat(text: string): Promise<ChatMessage>
  getClocks?(): Promise<Clocks | null>
  voteOnSeat(choice: SeatVote, provider?: string | null): Promise<void>
  answerForfeit(player: string, accept: boolean): Promise<void>
  imBack(): Promise<void>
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
  onChat?: (message: ChatMessage) => void
  onClocks?: (clocks: Clocks) => void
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
  /** The whole chat, oldest first, each time it grows and once when it is first read. */
  onChat?: (messages: readonly ChatMessage[]) => void
  /** The game's time limits, after every change. Never in a game without them. */
  onClocks?: (clocks: Clocks) => void
  onConnectionState?: (state: StreamState) => void
  /** Fires when the server-side current player changes (after any hotseat switch). */
  onTurnChange?: (currentPlayer: string | null) => void
  /** Human-readable notices (resyncs, seat switches). */
  onNotice?: (line: string) => void
}

/** The server sends the clocks within a fraction of a second of a turn change. */
const CLOCKS_OVERDUE_MS = 1000

const HOTSEAT_RETRY_MS = 2000

/** Destroying one's own pieces is offered at almost any time, so it is no sign of a turn. */
const ALWAYS_LEGAL: ReadonlySet<string> = new Set(['DestroyUnit', 'DestroyBase', 'DestroyTransport'])

interface Seat {
  player: string
  token: string
  client: ServerClientLike
  log: EventLog
  /**
   * Set only once this seat has been told its history is unreplayable (`GameSession
   * .handleBootstrapRequired`) — the seq it must resume from instead of its own `log.lastSeq`.
   * `undefined` for every seat in an ordinary session, which is the case worth optimising for: it
   * means "still willing to backfill my whole log". See {@link GameSession.bootstrap}.
   */
  retainedFromSeq?: number
}

export class GameSession {
  readonly client: ServerClientLike
  catalog: CatalogIndex | undefined

  private hotseat = false
  /** Something happened since hotseat last looked for the seat that has to move. */
  private hotseatDue = false
  /** Number of the newest search for that seat; an older one's answer no longer counts. */
  private hotseatSearch = 0
  /** The newest event known on any seat. A seat's history, replayed when it is opened, is no news. */
  private newestSeq = 0
  /** The active seat was chosen by hand and is not shown yet. */
  private seatPicked = false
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
  /** Bumped by every new event, so a view fetched before one cannot mark the cache fresh. */
  private eventEpoch = 0
  private viewsRequested = 0
  /** Number of the newest view request whose response is cached. */
  private viewApplied = 0
  private bootstrapsStarted = 0
  /** Number of the newest bootstrap that has put its stream up. */
  private bootstrapApplied = 0
  private callbacks: SessionCallbacks = {}
  /** One chat for all held seats. `undefined` until the server has shown that it has a chat. */
  private chatLog: readonly ChatMessage[] | undefined
  /** Everything up to this id is in `chatLog`; the next reconnect asks for what came after. */
  private chatReadTo = 0
  /** False from a (re)connect until the messages missed before it have been read. */
  private chatComplete = false
  private latestClocks: Clocks | undefined
  private clocksHeard = 0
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

  /** Whether the active seat follows the turn among the held seats. */
  get hotseatEnabled(): boolean {
    return this.hotseat
  }

  /** Turning it on goes to the seat that has to move right away. */
  set hotseatEnabled(on: boolean) {
    this.hotseat = on
    if (on && this.activeSeatName !== null) this.lookForMover()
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

  /**
   * The game's `CatalogIndex`, built once and cached on the session.
   *
   * **Built for the game's own ruleset**, via {@link broodWarRuleset} — `/api/catalog` carries the
   * base game's and Brood War's component data side by side (`factionSheets` vs
   * `broodWarFactionSheets`, `units` vs `broodWarUnitOverlays`), and `CatalogIndex` picks between
   * them from this flag. It defaulted to the base game, so every Brood War game answered from the
   * wrong Faction Sheet: `SET-BW-008` raises the module-space cap for all three races (Zerg 3→5,
   * Terran 5→6, Protoss 5→6) and gives Mengsk a Star order token and every faction a Defend order
   * token, none of which a base sheet has. Those are printed capacities the UI shows the player
   * (`ui-browser`'s player card renders `modules <in play>/<limit>`), so the flag is not an
   * internal detail.
   *
   * One index per session, so this is resolved once: a game's ruleset is fixed at creation, and a
   * `connect()` constructs a new `GameSession` (and therefore a new index) anyway.
   */
  async loadCatalog(): Promise<CatalogIndex> {
    if (!this.catalog) {
      const [raw, broodWar] = await Promise.all([this.client.getCatalog(), this.broodWarRuleset()])
      this.catalog = new CatalogIndex(raw, { broodWar })
    }
    return this.catalog
  }

  /**
   * Whether this game is Brood War, for {@link loadCatalog}'s index.
   *
   * Prefers the bootstrapped seat's own view — free, and guaranteed to agree with the very view
   * every reader is about to interpret through the index. Falls back to `/api/meta`, which carries
   * the same `ruleset` and needs no seat, because `loadCatalog` is legitimately called before any
   * seat exists (`ui-browser`'s console panel loads it on mount). Never guessed: a failure here
   * rejects rather than quietly defaulting to the base game, which is the bug this method exists to
   * end. `/api/meta` failing means the API version handshake failed, i.e. every seated call is
   * failing too — a session in that state has nothing to render a catalog for.
   */
  private async broodWarRuleset(): Promise<boolean> {
    const seated = this.viewCache?.view.state.ruleset?.broodWar
    if (seated !== undefined) return seated
    return (await this.client.getMeta()).ruleset.broodWar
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
      try {
        await this.bootstrap()
      } catch (err) {
        // Leave no half-added seat behind, so adding it again starts over with a stream.
        if (this.activeSeatName === player && !this.stream) {
          this.activeSeatName = null
          this.seats.delete(player)
        }
        throw err
      }
    }
    if (this.hotseat) this.lookForMover()
    return player
  }

  /**
   * Switch the active seat: full re-bootstrap under the new token (per-seat redaction). Hotseat
   * leaves the chosen seat alone until something happens in the game.
   */
  async setActiveSeat(player: string): Promise<void> {
    if (!this.seats.has(player)) throw new Error(`no seat token registered for "${player}"`)
    this.hotseatDue = false
    this.hotseatSearch++
    this.seatPicked = this.activeSeatName !== player
    await this.activate(player)
  }

  private async activate(player: string): Promise<void> {
    if (this.activeSeatName === player) return
    this.activeSeatName = player
    this.viewCache = undefined
    this.viewStale = true
    await this.bootstrap()
  }

  /**
   * Fetch a fresh view for the active seat and (re)subscribe its event stream.
   *
   * ## The stream resumes from THIS SEAT'S OWN log, not from the view's seq (hotseat bug)
   *
   * Every seat has its own {@link EventLog}, but only ONE stream exists at a time — the active
   * seat's. So a seat that became active mid-game used to start streaming from the view's seq, i.e.
   * from *now*, and never learned anything that happened before its first activation. Its log
   * covered only the stretches during which it happened to be the active seat.
   *
   * That is invisible in a single-seat client and wrong in every hotseat one. The maintainer's
   * report: *"the event log is partly redacted, only showing events that belong to the currently
   * selected player."* Downstream, `ui-browser`'s console keeps one tail across all seats, tags each
   * entry with the seat that received it, dedups PER SEAT, and filters the feed to the active seat —
   * all correct, and all resting on the assumption written into its own `appendEvent` comment:
   * *"Every seat streams the same events, each redacted for its own viewer."* This line is what
   * makes that true. Without it each event exists exactly once, filed under whoever was active, and
   * the filter shows each player a log full of holes decided by who was on turn.
   *
   * `seat.log.lastSeq` is the right resume point and it is per seat by construction: the server
   * replays `(lastSeen, watermark]` **re-redacted for the requesting seat** (`SseChannel.backfill`),
   * so activating a seat backfills exactly what that seat missed, phrased for that seat.
   * `undefined` — a seat that has never received anything — resumes from `0`, i.e. the whole game
   * so far, which is also what a client joining a game in progress should see.
   *
   * Replayed events are not appended blindly: {@link insertEvent} drops anything `seat.log` already
   * holds, so switching back and forth costs a replay the log then discards, and `onEvent` fires
   * only for events genuinely new to that seat.
   *
   * `retainedFromSeq` is the fallback for the one case a full backfill cannot serve — see
   * {@link handleBootstrapRequired}.
   *
   * Calls may overlap (a wake-up resync during a seat switch): a response that arrives after a newer
   * call's, after a seat change or after {@link close} is dropped, so only one stream ever runs.
   */
  async bootstrap(): Promise<void> {
    const seat = this.requireActiveSeat()
    this.stream?.stop()
    const attempt = ++this.bootstrapsStarted
    const { seq } = await this.fetchView(seat)
    if (this.closed || seat.player !== this.activeSeatName || attempt < this.bootstrapApplied) return
    this.bootstrapApplied = attempt
    if (this.seatPicked) {
      this.seatPicked = false
      this.newestSeq = Math.max(this.newestSeq, seq)
    }
    this.stream?.stop()
    // `?? 0`, never `?? seq`: a seat with no log of its own wants the history, not "from now".
    const resumeFrom = seat.retainedFromSeq ?? seat.log.lastSeq ?? 0
    const stream = this.streamFactory(seat.client, {
      fromSeq: resumeFrom,
      onEvent: (s, ev) => {
        if (this.stream === stream) this.handleIncomingEvent(seat, s, ev)
      },
      onBootstrapRequired: () => {
        if (this.stream === stream) this.handleBootstrapRequired(seat, seq)
      },
      onChat: (message) => {
        if (this.stream !== stream) return
        this.addChat([message])
        if (this.chatComplete) this.chatReadTo = message.id
      },
      onClocks: (clocks) => {
        if (this.stream === stream) this.hearClocks(clocks)
      },
      onStateChange: (state) => {
        if (this.stream !== stream) return
        this.chatComplete = false
        if (state === 'live') void this.catchUpOnChat(seat, stream)
        this.callbacks.onConnectionState?.(state)
      },
    })
    this.stream = stream
    stream.start()
  }

  /**
   * The server refused to replay from our resume point — the gap is wider than its retention window
   * (`SseChannel.DEFAULT_RETENTION_WINDOW`, 10_000 events).
   *
   * Re-bootstrapping unchanged would ask from the same too-old seq and be refused again, forever.
   * That loop is newly reachable *because* of the per-seat resume above: before it, `fromSeq` was
   * always the view's own (current) seq, so the gap was ~0 and this branch was effectively dead.
   *
   * So the seat gives up backfilling and pins itself to the snapshot seq it just fetched, accepting
   * a permanent hole in its own log rather than an unusable session. `retainedFromSeq` is sticky and
   * scoped to THAT seat — every other seat still attempts its own full backfill — and it only ever
   * moves forward, so a later switch cannot walk it back into the same refusal.
   *
   * The first notice is deliberately more explicit than the old shared one, because under the new
   * resume rule this means "some of this seat's history is gone for good", not merely "we
   * re-snapshotted".
   */
  private handleBootstrapRequired(seat: Seat, snapshotSeq: number): void {
    const first = seat.retainedFromSeq === undefined
    if (first || snapshotSeq > seat.retainedFromSeq!) seat.retainedFromSeq = snapshotSeq
    this.callbacks.onNotice?.(
      first
        ? `⟳ ${seat.player}: too far behind to replay this seat's full log — resuming from a fresh `
          + 'snapshot (earlier entries for this seat are unavailable)'
        : '⟳ fell behind the event stream — resyncing from a fresh snapshot',
    )
    void this.bootstrap().catch(() => {})
  }

  /** Force a full re-bootstrap (FR-3.5). */
  resync(): Promise<void> {
    return this.bootstrap()
  }

  /** The active seat's view — cached until an event arrives, unless `fresh` is set. */
  async view(opts?: { fresh?: boolean }): Promise<{ seq: number; view: PlayerView }> {
    const seat = this.requireActiveSeat()
    if (!this.viewCache || this.viewStale || opts?.fresh) {
      const fetched = await this.fetchView(seat)
      // The seat changed while this was in flight: answer for the seat that is active now.
      if (seat.player !== this.activeSeatName) return this.view()
      return this.viewCache ?? fetched
    }
    return this.viewCache
  }

  /** Fetch `seat`'s view, caching it unless the seat has changed or a newer request already answered. */
  private async fetchView(seat: Seat): Promise<{ seq: number; view: PlayerView }> {
    const epoch = this.eventEpoch
    const request = ++this.viewsRequested
    const fetched = await seat.client.getView()
    if (seat.player === this.activeSeatName && request > this.viewApplied) {
      this.viewApplied = request
      this.viewCache = fetched
      this.viewStale = epoch !== this.eventEpoch
    }
    return fetched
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
      this.lookForMover()
      return { ok: true, events }
    } catch (err) {
      if (err instanceof RejectionError) return { ok: false, rejection: err.rejection }
      throw err
    }
  }

  /** The chat so far, oldest first; `undefined` while no chat is known to exist on this server. */
  get chat(): readonly ChatMessage[] | undefined {
    return this.chatLog
  }

  /** Write to the chat as the active seat. */
  async say(text: string): Promise<ChatMessage> {
    const message = await this.requireActiveSeat().client.postChat(text)
    this.addChat([message])
    return message
  }

  /** The time limits as last heard; `undefined` in a game without them. */
  get clocks(): Clocks | undefined {
    return this.latestClocks
  }

  /** Vote on a seat whose player is gone, for every held seat that has a vote. */
  async voteOnSeat(choice: SeatVote, provider: string | null = null): Promise<void> {
    const voters = this.latestClocks?.vote?.voters ?? []
    const held = [...this.seats.values()].filter((seat) => voters.includes(seat.player))
    await Promise.all(held.map((seat) => seat.client.voteOnSeat(choice, provider)))
  }

  /** Say whether the AI `player` may give up, for every held seat it asks. */
  async answerForfeit(player: string, accept: boolean): Promise<void> {
    const voters = this.latestClocks?.forfeitOffers?.find((offer) => offer.player === player)?.voters ?? []
    const held = [...this.seats.values()].filter((seat) => voters.includes(seat.player))
    await Promise.all(held.map((seat) => seat.client.answerForfeit(player, accept)))
  }

  /** Tell the server that the players of all held seats are there. */
  async imBack(): Promise<void> {
    await Promise.all([...this.seats.values()].map((seat) => seat.client.imBack()))
  }

  eventLog(player?: string): readonly LoggedEvent[] {
    const name = player ?? this.activeSeatName
    if (!name) return []
    return this.seats.get(name)?.log.list() ?? []
  }

  close(): void {
    this.closed = true
    this.stream?.stop()
    this.callbacks = {}
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private requireActiveSeat(): Seat {
    if (!this.activeSeatName) throw new Error('no active seat — add a seat token first')
    const seat = this.seats.get(this.activeSeatName)
    if (!seat) throw new Error(`no seat token registered for "${this.activeSeatName}"`)
    return seat
  }

  private handleIncomingEvent(seat: Seat, seq: number, event: RedactedEvent): void {
    this.insertEvent(seat, seq, event)
    this.scheduleTurnCheck()
  }

  /** The stream carries new messages only, so what was said before it opened is read here. */
  private async catchUpOnChat(seat: Seat, stream: EventStreamLike): Promise<void> {
    try {
      const missed = await seat.client.getChat(this.chatReadTo)
      if (this.closed) return
      this.addChat(missed)
      if (this.stream !== stream || stream.state !== 'live') return
      this.chatComplete = true
      this.chatReadTo = this.chatLog?.at(-1)?.id ?? 0
    } catch {
      // An older server has no chat, and a lost connection is tried again when it is back.
    }
  }

  private addChat(messages: readonly ChatMessage[]): void {
    const known = new Set(this.chatLog?.map((m) => m.id))
    const added = messages.filter((m) => !known.has(m.id))
    if (this.chatLog && added.length === 0) return
    this.chatLog = [...(this.chatLog ?? []), ...added].sort((a, b) => a.id - b.id)
    this.callbacks.onChat?.(this.chatLog)
  }

  private hearClocks(clocks: Clocks): void {
    this.latestClocks = clocks
    this.clocksHeard++
    this.callbacks.onClocks?.(clocks)
  }

  /**
   * The clocks follow a turn change as a message of their own, the last one until somebody moves.
   * Safari on iPhones can hold the last message of a stream back until more data comes, and the old
   * player's clock would go on running. So they are asked for if none came since the change.
   */
  private async catchUpOnClocks(heardBefore: number): Promise<void> {
    if (!this.latestClocks?.turn) return
    await new Promise((r) => setTimeout(r, CLOCKS_OVERDUE_MS))
    if (this.closed || this.clocksHeard !== heardBefore) return
    try {
      const clocks = await this.requireActiveSeat().client.getClocks?.()
      if (clocks && !this.closed && this.clocksHeard === heardBefore) this.hearClocks(clocks)
    } catch {
      // The stream still brings them.
    }
  }

  private insertEvent(seat: Seat, seq: number, event: RedactedEvent): void {
    if (seq > this.newestSeq) {
      this.newestSeq = seq
      this.hotseatDue = true
    }
    if (!seat.log.add(seq, event)) return
    this.viewStale = true
    this.eventEpoch++
    this.callbacks.onEvent?.(seq, event, seat.player)
  }

  /**
   * The held seat that has to move; if none has, the named player's if it is held, or null. Asks
   * the seats' legal commands, because the server's `currentPlayer` names nobody in simultaneous
   * steps and the wrong player while somebody reacts to that player's move. Of several, the named
   * player comes first, then the active seat, so that nobody is taken away from their own decision.
   */
  private async resolveHotseatTarget(current: string | null): Promise<string | null> {
    const candidates = new Set([current, this.activeSeatName, ...this.seats.keys()])
    for (const player of candidates) {
      if (player === null || !this.seats.has(player)) continue
      if ((await this.legalCommandsFor(player)).some((cmd) => !ALWAYS_LEGAL.has(cmd['@type']))) return player
    }
    return current !== null && this.seats.has(current) ? current : null
  }

  /** Switches to the seat that has to move. Says whether that was another one. */
  private async goToMover(current: string | null): Promise<boolean> {
    const search = ++this.hotseatSearch
    const before = this.activeSeatName
    let target: string | null = null
    this.hotseatDue = false
    try {
      target = await this.resolveHotseatTarget(current)
      if (target === null || target === this.activeSeatName) return false
      if (search !== this.hotseatSearch || !this.hotseat || this.closed) return false
      this.callbacks.onNotice?.(
        `⇄ hotseat: switching to ${target} (${target === current ? 'their turn' : 'they can act'})`,
      )
      await this.activate(target)
      return true
    } catch (err) {
      // Unless something newer is under way, back to where it started, to try the same again.
      if (search === this.hotseatSearch) {
        this.hotseatDue = true
        this.activeSeatName = before
      }
      throw err
    }
  }

  private lookForMover(): void {
    this.hotseatDue = true
    this.scheduleTurnCheck()
  }

  /**
   * Debounced: after a burst of events, check whose turn it is; hotseat-switch to whoever
   * (among held seats) has to move; emit onTurnChange when the current player changed OR a hotseat
   * switch happened
   * (a setup switch leaves `current` at null, but the browser still needs to know the active
   * seat moved so it can reset/repopulate its view).
   */
  private scheduleTurnCheck(): void {
    if (this.turnCheckQueued || this.closed) return
    this.turnCheckQueued = true
    const clocksHeard = this.clocksHeard
    void Promise.resolve().then(async () => {
      await new Promise((r) => setTimeout(r, 25))
      this.turnCheckQueued = false
      if (this.closed) return
      try {
        const status = await this.client.getStatus()
        const current = status.currentPlayer
        const changed = current !== this.lastKnownTurn
        this.lastKnownTurn = current
        if (changed) void this.catchUpOnClocks(clocksHeard)
        let switched = false
        try {
          if (this.hotseat && this.hotseatDue) switched = await this.goToMover(current)
        } finally {
          if (changed || switched) this.callbacks.onTurnChange?.(current)
        }
      } catch {
        // status polling is best-effort; connection issues surface via the stream state. But the
        // game may wait for a held seat now, and then nothing happens until hotseat finds it.
        if (this.hotseat && this.hotseatDue && !this.closed) {
          setTimeout(() => this.scheduleTurnCheck(), HOTSEAT_RETRY_MS)
        }
      }
    })
  }
}
