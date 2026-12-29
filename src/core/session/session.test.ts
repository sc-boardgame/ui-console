import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameSession, type ServerClientLike, type StreamFactoryOptions } from './session.js'
import { RejectionError } from '../transport/errors.js'
import type { PlayerView } from '../model/view.js'
import type { RedactedEvent } from '../model/events.js'
import type { ChatMessage, Clocks, SeqEvent } from '../model/wire.js'
import type { GameStatus } from '../model/view.js'
import type { Command } from '../model/commands.js'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function makeView(player: string): PlayerView {
  return {
    player,
    state: {
      flow: { round: 1, firstPlayer: player, turnOrder: [player], stack: [] },
      rng: {},
      ruleset: { broodWar: false, variants: [] },
      players: [],
      planets: [],
      routes: [],
      units: [],
      orders: [],
      orderStacks: [],
      bases: [],
      transports: [],
      resourceCards: [],
      eventCards: [],
      eventDeck: [],
      installations: [],
      guardTokens: [],
      conquestPointTokens: [],
      transportImmunity: [],
    },
    orderStacks: [],
    drawnEventCardCounts: [],
    handSizes: [],
    combatCardDrawPileSizes: [],
    technologyDeckSizes: [],
    eventDeckSize: 0,
  }
}

function chatMessage(id: number, text = `message ${id}`): ChatMessage {
  return { id, from: 'player2', ai: false, at: '2026-12-27T20:00:00Z', text }
}

interface FakeSetup {
  session: GameSession
  streams: { opts: StreamFactoryOptions; stopped: boolean }[]
  viewFetches: string[]
  /** How many of the next view requests fail. */
  failViews: number
  status: GameStatus
  postResult: () => Promise<SeqEvent[]>
  readChat: (after: number) => Promise<ChatMessage[]>
  /** What the seats told the server about the clocks. */
  told: string[]
  readClocks: () => Promise<Clocks | null>
  emit: (seq: number, event: RedactedEvent) => void
  /** Per-player legal-commands override; absent players default to []. */
  legalCommandsByPlayer: Record<string, () => Promise<unknown[]>>
}

function makeFakes(tokenToPlayer: Record<string, string>): FakeSetup {
  const state: FakeSetup = {
    session: undefined as unknown as GameSession,
    streams: [],
    viewFetches: [],
    failViews: 0,
    status: { round: 1, phase: 'SETUP', currentPlayer: null },
    postResult: () => Promise.resolve([]),
    readChat: () => Promise.reject(new Error('no chat here')),
    told: [],
    readClocks: () => Promise.reject(new Error('no clocks here')),
    emit: () => {},
    legalCommandsByPlayer: {},
  }
  let seq = 0
  const makeClient = (player: string | null): ServerClientLike => ({
    getStatus: () => Promise.resolve(state.status),
    getMeta: () =>
      Promise.resolve({
        gameId: 'g',
        players: Object.values(tokenToPlayer),
        ruleset: { broodWar: false, variants: [] },
      }),
    getCatalog: () => Promise.reject(new Error('not needed')),
    getView: () => {
      if (!player) return Promise.reject(new Error('no seat'))
      state.viewFetches.push(player)
      if (state.failViews > 0) {
        state.failViews--
        return Promise.reject(new Error('gone'))
      }
      return Promise.resolve({ seq: ++seq, view: makeView(player) })
    },
    getLegalCommands: () =>
      player && state.legalCommandsByPlayer[player]
        ? (state.legalCommandsByPlayer[player]() as Promise<Command[]>)
        : Promise.resolve([]),
    postCommand: () => state.postResult(),
    getChat: (after = 0) => state.readChat(after),
    postChat: (text) => Promise.resolve(chatMessage(900, text)),
    getClocks: () => state.readClocks(),
    voteOnSeat: (choice, provider) => {
      state.told.push(`${player} votes ${choice} ${provider}`)
      return Promise.resolve()
    },
    answerForfeit: (ai, accept) => {
      state.told.push(`${player} lets ${ai} go: ${accept}`)
      return Promise.resolve()
    },
    imBack: () => {
      state.told.push(`${player} is back`)
      return Promise.resolve()
    },
    withSeatToken: (token: string) => makeClient(tokenToPlayer[token] ?? null),
  })
  state.session = new GameSession({
    baseUrl: 'http://fake',
    client: makeClient(null),
    streamFactory: (_client, opts) => {
      const rec = { opts, stopped: false }
      state.streams.push(rec)
      state.emit = (s, ev) => opts.onEvent(s, ev)
      return {
        start: () => {},
        stop: () => {
          rec.stopped = true
        },
        state: 'live' as const,
        lastSeq: undefined,
      }
    },
  })
  return state
}

describe('GameSession', () => {
  it('addSeat resolves the player from the view and auto-bootstraps the first seat', async () => {
    const f = makeFakes({ t1: 'player1' })
    const player = await f.session.addSeat('t1')
    expect(player).toBe('player1')
    expect(f.session.activeSeat).toBe('player1')
    expect(f.streams).toHaveLength(1)
    expect(f.streams[0]!.opts.fromSeq).toBeDefined()
  })

  it('rejects an unknown token', async () => {
    const f = makeFakes({})
    await expect(f.session.addSeat('bad')).rejects.toThrow()
  })

  it('caches the view until an event arrives, then re-fetches', async () => {
    const f = makeFakes({ t1: 'player1' })
    await f.session.addSeat('t1')
    const before = f.viewFetches.length
    await f.session.view()
    await f.session.view()
    expect(f.viewFetches.length).toBe(before) // served from cache
    f.emit(100, { '@kind': 'OrderPlaced' })
    await f.session.view()
    expect(f.viewFetches.length).toBe(before + 1) // stale → re-fetched
  })

  it('dedups POST-returned events against their SSE copies by seq', async () => {
    const f = makeFakes({ t1: 'player1' })
    await f.session.addSeat('t1')
    const seen: number[] = []
    f.session.on({ onEvent: (seq) => seen.push(seq) })
    f.postResult = () =>
      Promise.resolve([
        { seq: 50, event: { '@kind': 'FactionChosen' } },
        { seq: 51, event: { '@kind': 'SetupStepAdvanced' } },
      ])
    const result = await f.session.submit({ '@type': 'ChooseFaction' })
    expect(result.ok).toBe(true)
    // SSE now delivers the same two seqs again
    f.emit(50, { '@kind': 'FactionChosen' })
    f.emit(51, { '@kind': 'SetupStepAdvanced' })
    expect(seen).toEqual([50, 51])
    expect(f.session.eventLog()).toHaveLength(2)
  })

  it('returns a rejection as a value, not a throw', async () => {
    const f = makeFakes({ t1: 'player1' })
    await f.session.addSeat('t1')
    f.postResult = () =>
      Promise.reject(new RejectionError({ '@kind': 'NotYourTurn', rule: 'PLAN_BG_020' }))
    const result = await f.session.submit({ '@type': 'PlaceOrder' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejection['@kind']).toBe('NotYourTurn')
  })

  it('seat switch stops the old stream, re-bootstraps, and keeps per-seat logs apart', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2') // player1 stays active
    expect(f.session.activeSeat).toBe('player1')
    f.emit(10, { '@kind': 'OrderPlaced' })
    expect(f.session.eventLog('player1')).toHaveLength(1)
    expect(f.session.eventLog('player2')).toHaveLength(0)

    await f.session.setActiveSeat('player2')
    expect(f.streams[0]!.stopped).toBe(true)
    expect(f.streams.length).toBeGreaterThan(1)
    expect(f.session.activeSeat).toBe('player2')
    // player1's log survived the switch
    expect(f.session.eventLog('player1')).toHaveLength(1)
  })

  it('hotseat auto-switches to the current player after events settle', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.session.hotseatEnabled = true
    const turns: (string | null)[] = []
    f.session.on({ onTurnChange: (p) => turns.push(p) })
    f.status = { round: 1, phase: 'SETUP', currentPlayer: 'player2' }
    f.emit(5, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
    expect(turns).toContain('player2')
  })

  it('hotseat auto-switches during SETUP (currentPlayer null) to whichever held seat can act', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2') // player1 stays active
    f.session.hotseatEnabled = true
    f.legalCommandsByPlayer.player1 = () => Promise.resolve([]) // active seat can't act
    f.legalCommandsByPlayer.player2 = () => Promise.resolve([{}]) // held seat can act
    const turns: (string | null)[] = []
    f.session.on({ onTurnChange: (p) => turns.push(p) })
    f.status = { round: 1, phase: 'SETUP', currentPlayer: null }
    f.emit(5, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
    expect(turns).toContain(null) // onTurnChange still fires so the panel resets/repopulates
  })

  it('does not switch during SETUP if the active seat can still act', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.session.hotseatEnabled = true
    f.legalCommandsByPlayer.player1 = () => Promise.resolve([{}]) // active seat can act
    f.legalCommandsByPlayer.player2 = () => Promise.resolve([{}]) // held seat could act too
    const turns: (string | null)[] = []
    f.session.on({ onTurnChange: (p) => turns.push(p) })
    f.status = { round: 1, phase: 'SETUP', currentPlayer: null }
    f.emit(5, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player1') // stays — never switch away from a seat that can act

    // Settle again with nothing changed: no further onTurnChange (current stays null, no switch).
    turns.length = 0
    f.emit(6, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player1')
    expect(turns).toEqual([])
  })

  it('never switches during SETUP when hotseat is off, even if only another seat can act', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.session.hotseatEnabled = false
    f.legalCommandsByPlayer.player1 = () => Promise.resolve([])
    f.legalCommandsByPlayer.player2 = () => Promise.resolve([{}])
    f.status = { round: 1, phase: 'SETUP', currentPlayer: null }
    f.emit(5, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player1')
  })

  it('regression: still switches to a named, held currentPlayer outside SETUP', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.session.hotseatEnabled = true
    f.status = { round: 2, phase: 'EXECUTION', currentPlayer: 'player2' }
    f.emit(6, { '@kind': 'OrderPlaced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('regression: does not switch to a named currentPlayer we do not hold a seat for', async () => {
    const f = makeFakes({ t1: 'player1' })
    await f.session.addSeat('t1')
    f.session.hotseatEnabled = true
    f.status = { round: 2, phase: 'EXECUTION', currentPlayer: 'someoneElse' }
    f.emit(6, { '@kind': 'OrderPlaced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player1')
  })

  it('no ping-pong: after switching to the actor, a subsequent check (they can still act) does not switch again', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.session.hotseatEnabled = true
    f.legalCommandsByPlayer.player1 = () => Promise.resolve([])
    f.legalCommandsByPlayer.player2 = () => Promise.resolve([{}])
    f.status = { round: 1, phase: 'SETUP', currentPlayer: null }
    f.emit(5, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')

    // Another turn-check settles; player2 (now active) can still act, so it must stay put
    // rather than bouncing back to (or past) player1.
    f.emit(6, { '@kind': 'SetupStepAdvanced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })
})

describe('GameSession — whom hotseat goes to', () => {
  const MOVE = () => Promise.resolve([{ '@type': 'PlaceOrder' }])
  const NOTHING = () => Promise.resolve([])
  const ev: RedactedEvent = { '@kind': 'OrderPlaced' } as RedactedEvent

  async function twoSeats(currentPlayer: string | null): Promise<FakeSetup> {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.status = { round: 2, phase: 'EXECUTION', currentPlayer }
    return f
  }

  it('goes to the mover as soon as it is turned on, without waiting for an event', async () => {
    const f = await twoSeats('player2')
    f.legalCommandsByPlayer.player2 = MOVE
    f.session.hotseatEnabled = true
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('goes to a seat added later if that one has to move', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    f.legalCommandsByPlayer.player2 = MOVE
    f.session.hotseatEnabled = true
    await f.session.addSeat('t1')
    await sleep(80)
    await f.session.addSeat('t2')
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('goes to a held seat that reacts while the server names the other one', async () => {
    const f = await twoSeats('player1')
    f.legalCommandsByPlayer.player2 = MOVE
    f.session.hotseatEnabled = true
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('goes to a held seat that answers a player who sits elsewhere', async () => {
    const f = await twoSeats('someoneElse')
    f.legalCommandsByPlayer.player2 = MOVE
    f.session.hotseatEnabled = true
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('does not take a seat for the mover because it could destroy its own pieces', async () => {
    const f = await twoSeats(null)
    f.legalCommandsByPlayer.player1 = () => Promise.resolve([{ '@type': 'DestroyUnit' }])
    f.legalCommandsByPlayer.player2 = MOVE
    f.session.hotseatEnabled = true
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('leaves a seat picked by hand alone until something happens', async () => {
    const f = await twoSeats('player1')
    f.legalCommandsByPlayer.player1 = MOVE
    f.session.hotseatEnabled = true
    f.emit(10, ev)
    await sleep(80)

    await f.session.setActiveSeat('player2')
    f.emit(1, ev) // the history of player2, replayed
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')

    f.emit(11, ev)
    await sleep(80)
    expect(f.session.activeSeat).toBe('player1')
  })

  it('catches up with what happened while the connection was gone', async () => {
    const f = await twoSeats('player1')
    f.legalCommandsByPlayer.player1 = MOVE
    f.session.hotseatEnabled = true
    await sleep(80)
    f.legalCommandsByPlayer.player1 = NOTHING
    f.legalCommandsByPlayer.player2 = MOVE
    f.status = { round: 2, phase: 'EXECUTION', currentPlayer: 'player2' }
    await f.session.resync()
    f.emit(20, ev)
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('looks again when something happens while it is still looking', async () => {
    const f = await twoSeats('player1')
    let answer: (commands: unknown[]) => void = () => {}
    f.legalCommandsByPlayer.player1 = () => new Promise((resolve) => (answer = resolve))
    f.session.hotseatEnabled = true
    await sleep(60) // player1 is asked, and moves before the answer is there
    const late = answer
    f.legalCommandsByPlayer.player1 = NOTHING
    f.legalCommandsByPlayer.player2 = MOVE
    f.status = { round: 2, phase: 'EXECUTION', currentPlayer: 'player2' }
    f.emit(10, ev)
    late([{ '@type': 'PlaceOrder' }])
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('tries the switch again when the new seat cannot be shown', async () => {
    const f = await twoSeats('player2')
    f.legalCommandsByPlayer.player2 = MOVE
    const turns: string[] = []
    f.session.on({ onTurnChange: () => turns.push(f.session.activeSeat!) })
    f.failViews = 1
    f.session.hotseatEnabled = true
    await sleep(80)
    expect(turns).toEqual(['player1'])
    await sleep(2100)
    expect(turns).toEqual(['player1', 'player2'])
    expect(f.streams.at(-1)!.stopped).toBe(false)
  })

  it('tries again when the server does not answer', async () => {
    const f = await twoSeats(null)
    let asked = 0
    f.legalCommandsByPlayer.player2 = () => (asked++ === 0 ? Promise.reject(new Error('gone')) : MOVE())
    f.session.hotseatEnabled = true
    await sleep(80)
    expect(f.session.activeSeat).toBe('player1')
    await sleep(2100)
    expect(f.session.activeSeat).toBe('player2')
  })
})

/**
 * The hotseat event-log bug: *"the event log is partly redacted, only showing events that belong to
 * the currently selected player."*
 *
 * Only one stream exists at a time (the active seat's), and `handleIncomingEvent` files whatever it
 * delivers under whichever seat is active. The stream used to resume from the VIEW's seq — "from
 * now" — so a seat activated mid-game never learned anything older than its first activation, and
 * its log covered only the stretches during which it was the active seat. A consumer that filters
 * one shared tail down to the active seat (which `ui-browser`'s `EventFeed` does) then shows each
 * player a log full of holes, decided by who happened to be on turn.
 *
 * The fix resumes from THAT SEAT'S OWN `log.lastSeq`, which the server answers by replaying
 * `(lastSeen, watermark]` re-redacted for the requesting seat. These tests pin the resume ARITHMETIC
 * — the half that lives in this repo — not the server's redaction.
 */
describe('GameSession — per-seat event backfill (hotseat)', () => {
  const ev = (kind: string): RedactedEvent => ({ '@kind': kind }) as RedactedEvent

  it('resumes a never-streamed seat from 0, not from the current view seq', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.emit(1, ev('OrderPlaced'))
    f.emit(2, ev('OrderPlaced'))

    await f.session.setActiveSeat('player2')

    // THE REGRESSION. This used to be the view's seq (≈ "now"), so player2 silently skipped every
    // event above and its log began empty — the holes the maintainer saw.
    expect(f.streams.at(-1)!.opts.fromSeq).toBe(0)
  })

  it("resumes each seat from ITS OWN high-water mark, never the other seat's", async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    for (let s = 1; s <= 10; s++) f.emit(s, ev('OrderPlaced'))

    await f.session.setActiveSeat('player2')
    expect(f.streams.at(-1)!.opts.fromSeq).toBe(0) // player2 has nothing yet
    // The server's backfill for player2, re-redacted for player2, plus two newer events.
    for (let s = 1; s <= 12; s++) f.emit(s, ev('OrderPlaced'))

    await f.session.setActiveSeat('player1')
    // 10, not 12: player1 asks for what PLAYER1 is missing. Reading the other seat's cursor here
    // would silently skip 11-12 for player1 forever.
    expect(f.streams.at(-1)!.opts.fromSeq).toBe(10)
  })

  it('gives every seat its own copy of the same seq — what a per-seat consumer dedups on', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    const seen: { seq: number; seat: string }[] = []
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.session.on({ onEvent: (seq, _e, seat) => seen.push({ seq, seat }) })

    f.emit(1, ev('OrderPlaced'))
    await f.session.setActiveSeat('player2')
    f.emit(1, ev('OrderPlaced')) // the same event, replayed and re-redacted for player2

    // Both seats report seq 1. `ui-browser`'s `appendEvent` dedups PER SEAT precisely so both
    // survive; a tail-wide seq guard would drop the second and reintroduce the holes.
    expect(seen).toEqual([
      { seq: 1, seat: 'player1' },
      { seq: 1, seat: 'player2' },
    ])
  })

  it("keeps each seat's own log complete and independently addressable", async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.emit(1, ev('OrderPlaced'))
    f.emit(2, ev('OrderPlaced'))

    await f.session.setActiveSeat('player2')
    for (let s = 1; s <= 3; s++) f.emit(s, ev('OrderPlaced')) // backfill + one new

    expect(f.session.eventLog('player1').map((e) => e.seq)).toEqual([1, 2])
    expect(f.session.eventLog('player2').map((e) => e.seq)).toEqual([1, 2, 3])
  })

  /**
   * The loop this fix newly makes reachable: asking from a seq older than the server's retention
   * window is refused, and a naive re-bootstrap would ask from the same seq again, forever. The seat
   * pins itself to the snapshot seq instead and accepts a permanent hole in its own log.
   */
  describe("bootstrap-required (gap wider than the server's retention window)", () => {
    it('does not re-ask from the refused seq, and does not loop', async () => {
      const f = makeFakes({ t1: 'player1' })
      await f.session.addSeat('t1')
      expect(f.streams).toHaveLength(1)
      expect(f.streams[0]!.opts.fromSeq).toBe(0) // the ask that gets refused

      f.streams[0]!.opts.onBootstrapRequired?.(0)
      await sleep(10)

      expect(f.streams).toHaveLength(2) // exactly one retry, not a storm
      expect(f.streams.at(-1)!.opts.fromSeq).toBeGreaterThan(0)
    })

    it("says plainly that this seat's earlier history is gone, not just 'resyncing'", async () => {
      const f = makeFakes({ t1: 'player1' })
      const notices: string[] = []
      await f.session.addSeat('t1')
      f.session.on({ onNotice: (line) => notices.push(line) })

      f.streams[0]!.opts.onBootstrapRequired?.(0)
      await sleep(10)

      expect(notices).toHaveLength(1)
      expect(notices[0]).toContain('player1')
      expect(notices[0]).toContain('unavailable')
    })

    it('is sticky per seat — a later switch cannot walk it back into the same refusal', async () => {
      const f = makeFakes({ t1: 'player1', t2: 'player2' })
      await f.session.addSeat('t1')
      await f.session.addSeat('t2')

      f.streams[0]!.opts.onBootstrapRequired?.(0)
      await sleep(10)
      const pinned = f.streams.at(-1)!.opts.fromSeq

      // player2 is unaffected: it still attempts its own full backfill.
      await f.session.setActiveSeat('player2')
      expect(f.streams.at(-1)!.opts.fromSeq).toBe(0)

      // …and player1 comes back to its pin, never to the refused 0.
      await f.session.setActiveSeat('player1')
      expect(f.streams.at(-1)!.opts.fromSeq).toBe(pinned)
    })
  })
})

// ── loadCatalog builds the index for the game's OWN ruleset ───────────────────────────────────
//
// `/api/catalog` carries both rulesets' component data side by side and `CatalogIndex` picks
// between them from a flag this method used to never pass, so every Brood War game answered from
// the base-game Faction Sheet. `SET-BW-008`'s sheets are not a refinement of the base ones — they
// raise the module-space cap for all three races and add order tokens — and those are printed
// capacities the UI puts in front of the player. These four cases pin where the flag comes from,
// including that it is never guessed.

/** A client that serves one catalog carrying both rulesets' Faction Sheets, and a `ruleset` on
 *  `/api/meta`. `viewRuleset` is what a seated bootstrap would report, so the two sources can be
 *  made to DISAGREE — which is the only way to prove which one is actually read. */
function catalogClient(opts: {
  metaBroodWar: boolean
  viewBroodWar?: boolean
  onMeta?: () => void
  metaFails?: boolean
}): { client: ServerClientLike; catalogFetches: number } {
  const rec = { catalogFetches: 0 }
  const sheet = (moduleSpaceLimit: number) => ({
    id: 'RAYNOR',
    normalOrderTokenCounts: [],
    specialOrderTokenCounts: [],
    combatCardHandLimit: 0,
    startingUnits: [],
    startingWorkers: 0,
    startingTransports: 0,
    moduleSpaceLimit,
    defendOrderTokenCount: 0,
  })
  const client: ServerClientLike = {
    getStatus: () => Promise.resolve({ round: 1, phase: 'SETUP' as const, currentPlayer: null }),
    getMeta: () => {
      opts.onMeta?.()
      if (opts.metaFails) return Promise.reject(new Error('api version mismatch'))
      return Promise.resolve({
        gameId: 'g',
        players: ['player1'],
        ruleset: { broodWar: opts.metaBroodWar, variants: [] },
      })
    },
    getCatalog: () => {
      rec.catalogFetches += 1
      return Promise.resolve({
        schemaVersion: 65,
        // Base game caps Raynor's race at 5 module spaces; Brood War at 6 (`SET-BW-008`).
        factionSheets: [sheet(5)],
        broodWarFactionSheets: [sheet(6)],
      } as never)
    },
    getView: () => {
      const view = makeView('player1')
      if (opts.viewBroodWar !== undefined) {
        ;(view.state as { ruleset: { broodWar: boolean; variants: string[] } }).ruleset = {
          broodWar: opts.viewBroodWar,
          variants: [],
        }
      }
      return Promise.resolve({ seq: 1, view })
    },
    getLegalCommands: () => Promise.resolve([]),
    postCommand: () => Promise.resolve([]),
    getChat: () => Promise.resolve([]),
    postChat: () => Promise.reject(new Error('not needed')),
    voteOnSeat: () => Promise.resolve(),
    answerForfeit: () => Promise.resolve(),
    imBack: () => Promise.resolve(),
    withSeatToken: () => client,
  }
  return { client, catalogFetches: rec.catalogFetches }
}

function sessionOver(client: ServerClientLike): GameSession {
  return new GameSession({
    baseUrl: 'http://fake',
    client,
    streamFactory: () => ({ start: () => {}, stop: () => {}, state: 'live' as const, lastSeq: undefined }),
  })
}

describe('GameSession.loadCatalog — the ruleset the index answers for', () => {
  it('with no seat yet, reads the ruleset off /api/meta — a Brood War game gets the Brood War sheet', async () => {
    const { client } = catalogClient({ metaBroodWar: true })
    const catalog = await sessionOver(client).loadCatalog()
    expect(catalog.broodWar).toBe(true)
    expect(catalog.moduleSpaceLimit('RAYNOR')).toBe(6)
  })

  it('a base game still gets the base sheet — the flag is read, not merely defaulted the other way', async () => {
    const { client } = catalogClient({ metaBroodWar: false })
    const catalog = await sessionOver(client).loadCatalog()
    expect(catalog.broodWar).toBe(false)
    expect(catalog.moduleSpaceLimit('RAYNOR')).toBe(5)
  })

  it('once a seat has bootstrapped, the ruleset comes from ITS view and /api/meta is not fetched', async () => {
    let metaCalls = 0
    // The two sources deliberately disagree: only the view's answer can produce `true` here.
    const { client } = catalogClient({
      metaBroodWar: false,
      viewBroodWar: true,
      onMeta: () => {
        metaCalls += 1
      },
    })
    const session = sessionOver(client)
    await session.addSeat('t1')
    const before = metaCalls
    const catalog = await session.loadCatalog()
    expect(catalog.broodWar).toBe(true)
    expect(metaCalls).toBe(before)
  })

  it('rejects rather than quietly building a base-game index when the ruleset cannot be read', async () => {
    const { client } = catalogClient({ metaBroodWar: true, metaFails: true })
    const session = sessionOver(client)
    await expect(session.loadCatalog()).rejects.toThrow()
    // And nothing wrong was cached: a later successful load still gets to decide.
    expect(session.catalog).toBeUndefined()
  })
})

describe('GameSession — overlapping requests', () => {
  /** Two seats whose `getView` calls resolve only when the test says so. */
  function makeDeferred() {
    const views: { player: string; resolve: (seq: number) => void; reject: () => void }[] = []
    const streams: { opts: StreamFactoryOptions; running: boolean }[] = []
    const client = (player: string): ServerClientLike => ({
      getStatus: () => Promise.resolve({ round: 1, phase: 'EXECUTION', currentPlayer: null }),
      getMeta: () => Promise.reject(new Error('not needed')),
      getCatalog: () => Promise.reject(new Error('not needed')),
      getView: () =>
        new Promise((resolve, reject) => {
          views.push({
            player,
            resolve: (seq) => resolve({ seq, view: makeView(player) }),
            reject: () => reject(new Error('unreachable')),
          })
        }),
      getLegalCommands: () => Promise.resolve([]),
      postCommand: () => Promise.resolve([]),
      getChat: () => Promise.resolve([]),
      postChat: () => Promise.reject(new Error('not needed')),
      voteOnSeat: () => Promise.resolve(),
      answerForfeit: () => Promise.resolve(),
      imBack: () => Promise.resolve(),
      withSeatToken: (token) => client(token),
    })
    const session = new GameSession({
      baseUrl: 'http://fake',
      client: client('a'),
      streamFactory: (_c, opts) => {
        const rec = { opts, running: false }
        streams.push(rec)
        return {
          start: () => {
            rec.running = true
          },
          stop: () => {
            rec.running = false
          },
          state: 'live' as const,
          lastSeq: undefined,
        }
      },
    })
    const settle = async (index: number, seq: number) => {
      views[index]!.resolve(seq)
      await sleep(0)
    }
    /** Seats `a` (active, streaming) and `b`; clears the recorded fetches. */
    const seatBoth = async () => {
      const a = session.addSeat('a')
      await settle(0, 1)
      await settle(1, 1)
      await a
      const b = session.addSeat('b')
      await settle(2, 1)
      await b
      views.length = 0
    }
    return { session, views, streams, settle, seatBoth, running: () => streams.filter((s) => s.running) }
  }

  it("never returns or caches the previous seat's view after a switch", async () => {
    const f = makeDeferred()
    await f.seatBoth()
    const late = f.session.view({ fresh: true })
    const switched = f.session.setActiveSeat('b')
    await f.settle(1, 2)
    await switched
    await f.settle(0, 2)
    expect((await late).view.player).toBe('b')
    expect((await f.session.view()).view.player).toBe('b')
  })

  it("does not serve the previous seat's cached view while a switch is still loading", async () => {
    const f = makeDeferred()
    await f.seatBoth()
    const switched = f.session.setActiveSeat('b')
    const during = f.session.view()
    await f.settle(0, 2)
    await f.settle(1, 2)
    await switched
    expect((await during).view.player).toBe('b')
  })

  it('stays stale when an event arrives while the view is being fetched', async () => {
    const f = makeDeferred()
    await f.seatBoth()
    const first = f.session.view({ fresh: true })
    f.streams.at(-1)!.opts.onEvent(2, { '@kind': 'OrderPlaced' })
    await f.settle(0, 1)
    await first
    const second = f.session.view()
    expect(f.views).toHaveLength(2)
    await f.settle(1, 2)
    expect((await second).seq).toBe(2)
  })

  it('an older view response never replaces a newer one', async () => {
    const f = makeDeferred()
    await f.seatBoth()
    const older = f.session.view({ fresh: true })
    const newer = f.session.view({ fresh: true })
    await f.settle(1, 5)
    await f.settle(0, 4)
    expect((await newer).seq).toBe(5)
    expect((await older).seq).toBe(5)
  })

  it.each([
    ['in order', [0, 1]],
    ['out of order', [1, 0]],
  ])('two overlapping resyncs answered %s leave one stream', async (_name, order) => {
    const f = makeDeferred()
    await f.seatBoth()
    const both = Promise.all([f.session.resync(), f.session.resync()])
    for (const i of order) await f.settle(i, 2)
    await both
    expect(f.running()).toHaveLength(1)
    f.session.close()
    expect(f.running()).toHaveLength(0)
  })

  it('keeps a stream when only the newer of two resyncs fails', async () => {
    const f = makeDeferred()
    await f.seatBoth()
    const older = f.session.resync()
    const newer = f.session.resync()
    f.views[1]!.reject()
    await expect(newer).rejects.toThrow()
    await f.settle(0, 2)
    await older
    expect(f.running()).toHaveLength(1)
  })

  it('a first seat whose bootstrap fails can be added again', async () => {
    const f = makeDeferred()
    const failing = f.session.addSeat('a')
    await f.settle(0, 1)
    f.views[1]!.reject()
    await expect(failing).rejects.toThrow()
    expect(f.session.activeSeat).toBeNull()

    const again = f.session.addSeat('a')
    await f.settle(2, 1)
    await f.settle(3, 1)
    await again
    expect(f.session.activeSeat).toBe('a')
    expect(f.running()).toHaveLength(1)
  })

  it('a session closed during a resync opens no stream and reports nothing more', async () => {
    const f = makeDeferred()
    await f.seatBoth()
    const events: number[] = []
    f.session.on({ onEvent: (seq) => events.push(seq) })
    const pending = f.session.resync()
    f.session.close()
    await f.settle(0, 2)
    await pending
    expect(f.running()).toHaveLength(0)
    f.streams.at(-1)!.opts.onEvent(9, { '@kind': 'OrderPlaced' })
    expect(events).toEqual([])
  })
})

describe('GameSession: the chat', () => {
  const live = async (f: FakeSetup) => {
    f.streams.at(-1)!.opts.onStateChange!('live')
    await sleep(0)
  }
  const ids = (f: FakeSetup) => f.session.chat?.map((m) => m.id)

  it('reads what was said before, then follows the stream and hears nothing twice', async () => {
    const f = makeFakes({ t1: 'player1' })
    const heard: number[] = []
    f.session.on({ onChat: (messages) => heard.push(messages.length) })
    f.readChat = () => Promise.resolve([chatMessage(1), chatMessage(2)])
    await f.session.addSeat('t1')
    expect(f.session.chat).toBeUndefined()
    await live(f)
    f.streams[0]!.opts.onChat!(chatMessage(2))
    f.streams[0]!.opts.onChat!(chatMessage(3))
    expect(ids(f)).toEqual([1, 2, 3])
    expect(heard).toEqual([2, 3])
  })

  it('an empty chat is known to exist, a server without one is not', async () => {
    const f = makeFakes({ t1: 'player1' })
    await f.session.addSeat('t1')
    await live(f)
    expect(f.session.chat).toBeUndefined()
    f.readChat = () => Promise.resolve([])
    await live(f)
    expect(f.session.chat).toEqual([])
  })

  it('asks after a reconnect for everything since the last message it can be sure of', async () => {
    const f = makeFakes({ t1: 'player1' })
    const asked: number[] = []
    let answer: ChatMessage[] = [chatMessage(1)]
    f.readChat = (after) => {
      asked.push(after)
      return Promise.resolve(answer)
    }
    await f.session.addSeat('t1')
    await live(f)
    f.streams[0]!.opts.onStateChange!('reconnecting')
    await f.session.say('is anyone there?')
    answer = [chatMessage(2), chatMessage(900)]
    await live(f)
    expect(asked).toEqual([0, 1])
    expect(ids(f)).toEqual([1, 2, 900])
  })
})

describe('GameSession: the clocks', () => {
  const clocks = (voters: string[]): Clocks => ({
    gameLeftMs: null,
    timeUp: false,
    turn: { seconds: 60, maxExtensions: 5, everyTurns: 3, started: true },
    seats: [],
    vote: { player: 'player3', leftMs: 1000, voters, voted: [] },
  })

  it('hands them on and votes for every held seat that may', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    const heard: Clocks[] = []
    f.session.on({ onClocks: (c) => heard.push(c) })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    expect(f.session.clocks).toBeUndefined()
    await f.session.voteOnSeat('REMOVE')
    expect(f.told).toEqual([])

    f.streams.at(-1)!.opts.onClocks!(clocks(['player2']))
    expect(heard).toEqual([f.session.clocks])
    await f.session.voteOnSeat('AI', 'anthropic')
    await f.session.imBack()
    expect(f.told).toEqual(['player2 votes AI anthropic', 'player1 is back', 'player2 is back'])
  })

  it('answers an AI that wants to give up for every held seat it asks', async () => {
    const f = makeFakes({ t1: 'player1', t2: 'player2' })
    await f.session.addSeat('t1')
    await f.session.addSeat('t2')
    f.streams.at(-1)!.opts.onClocks!({
      ...clocks([]),
      forfeitOffers: [{ player: 'player3', voters: ['player2'], voted: [] }],
    })
    await f.session.answerForfeit('player3', false)
    await f.session.answerForfeit('player4', true)
    expect(f.told).toEqual(['player2 lets player3 go: false'])
  })

  describe('after a turn change', () => {
    const running = (player: string): Clocks => ({
      ...clocks([]),
      vote: null,
      seats: ['player1', 'player2'].map((p) => ({
        player: p,
        by: 'HUMAN',
        leftMs: p === player ? 60_000 : null,
        limitMs: 60_000,
        extensions: 0,
        random: false,
        strikes: 0,
      })),
    })

    /** player1 watches player2's clock run, then the turn comes to player1. */
    async function turnComes(first: Clocks = running('player2')) {
      const f = makeFakes({ t1: 'player1' })
      const heard: Clocks[] = []
      const read = vi.fn(() => Promise.resolve<Clocks | null>(running('player1')))
      f.readClocks = read
      f.session.on({ onClocks: (c) => heard.push(c) })
      await f.session.addSeat('t1')
      f.streams.at(-1)!.opts.onClocks!(first)
      f.status = { round: 1, phase: 'EXECUTION', currentPlayer: 'player1' }
      f.emit(100, { '@kind': 'ExecutionTurnAdvanced' })
      return { f, heard, read }
    }

    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('asks for the clocks when none came (bug-reports#2)', async () => {
      const { heard } = await turnComes()
      await vi.advanceTimersByTimeAsync(2000)
      expect(heard).toEqual([running('player2'), running('player1')])
    })

    it('does not ask when they came', async () => {
      const { f, heard, read } = await turnComes()
      await vi.advanceTimersByTimeAsync(200)
      f.streams.at(-1)!.opts.onClocks!(running('player1'))
      await vi.advanceTimersByTimeAsync(5000)
      expect(read).not.toHaveBeenCalled()
      expect(heard).toHaveLength(2)
    })

    it('drops an answer that newer clocks overtook', async () => {
      const { f, heard, read } = await turnComes()
      let answer: (c: Clocks | null) => void = () => {}
      read.mockReturnValue(new Promise((resolve) => (answer = resolve)))
      await vi.advanceTimersByTimeAsync(2000)
      expect(read).toHaveBeenCalledOnce()
      f.streams.at(-1)!.opts.onClocks!(running('player1'))
      answer(running('player2'))
      await vi.advanceTimersByTimeAsync(0)
      expect(heard.at(-1)).toEqual(running('player1'))
    })

    it('does not ask in a game without a turn timer', async () => {
      const { read } = await turnComes({ ...running('player2'), turn: null })
      await vi.advanceTimersByTimeAsync(5000)
      expect(read).not.toHaveBeenCalled()
    })
  })
})
