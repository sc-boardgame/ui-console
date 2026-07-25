import { describe, expect, it } from 'vitest'
import { GameSession, type ServerClientLike, type StreamFactoryOptions } from './session.js'
import { RejectionError } from '../transport/errors.js'
import type { PlayerView } from '../model/view.js'
import type { RedactedEvent } from '../model/events.js'
import type { SeqEvent } from '../model/wire.js'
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
    },
    orderStacks: [],
    drawnEventCardCounts: [],
    handSizes: [],
    combatCardDrawPileSizes: [],
    technologyDeckSizes: [],
    eventDeckSize: 0,
  }
}

interface FakeSetup {
  session: GameSession
  streams: { opts: StreamFactoryOptions; stopped: boolean }[]
  viewFetches: string[]
  status: GameStatus
  postResult: () => Promise<SeqEvent[]>
  emit: (seq: number, event: RedactedEvent) => void
  /** Per-player legal-commands override; absent players default to []. */
  legalCommandsByPlayer: Record<string, () => Promise<unknown[]>>
}

function makeFakes(tokenToPlayer: Record<string, string>): FakeSetup {
  const state: FakeSetup = {
    session: undefined as unknown as GameSession,
    streams: [],
    viewFetches: [],
    status: { round: 1, phase: 'SETUP', currentPlayer: null },
    postResult: () => Promise.resolve([]),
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
      return Promise.resolve({ seq: ++seq, view: makeView(player) })
    },
    getLegalCommands: () =>
      player && state.legalCommandsByPlayer[player]
        ? (state.legalCommandsByPlayer[player]() as Promise<Command[]>)
        : Promise.resolve([]),
    postCommand: () => state.postResult(),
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
    f.status = { round: 2, phase: 'PLAY', currentPlayer: 'player2' }
    f.emit(6, { '@kind': 'OrderPlaced' })
    await sleep(80)
    expect(f.session.activeSeat).toBe('player2')
  })

  it('regression: does not switch to a named currentPlayer we do not hold a seat for', async () => {
    const f = makeFakes({ t1: 'player1' })
    await f.session.addSeat('t1')
    f.session.hotseatEnabled = true
    f.status = { round: 2, phase: 'PLAY', currentPlayer: 'someoneElse' }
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
