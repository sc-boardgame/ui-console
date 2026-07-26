import { describe, expect, it } from 'vitest'
import { buildBattle } from './battle.js'
import { buildBoard } from './board.js'
import { sampleBattleView, sampleMidGameView } from './fixtures.js'
import { buildHand } from './hand.js'
import { buildPlanetDetail } from './planet.js'
import { buildPlayer } from './player.js'
import { buildSetup } from './setup.js'
import { formatStatusLine } from './status.js'
import { indexView } from './viewIndex.js'
import { findFrame } from '../model/view.js'
import type { PendingSkirmishResolution, PlayerView } from '../model/view.js'

describe('viewIndex', () => {
  it('derives the expected indexes from the mid-game fixture', () => {
    const index = indexView(sampleMidGameView())
    expect(index.players.size).toBe(2)
    expect(index.placedPlanets.map((p) => p.id).sort()).toEqual(['aiur', 'char', 'tarsonis'])
    expect(index.unitsByPlanetArea.get('char|1')).toHaveLength(3)
    expect(index.basesByPlanet.get('char')).toHaveLength(1)
    expect(index.transportsByRoute.get(4)).toHaveLength(1)
    expect(index.routes).toHaveLength(2)
    expect(index.routesByPlanet.get('char')).toHaveLength(2)
    expect(index.orderStacks.get('char')).toHaveLength(3)
  })
})

describe('formatStatusLine', () => {
  it('renders round/phase/turn plus seat and connection segments', () => {
    const line = formatStatusLine(
      { round: 2, phase: 'EXECUTION', currentPlayer: 'raynor' },
      { activeSeat: 'raynor', hotseat: true, connection: 'live', lastSeq: 214 },
    )
    expect(line).toBe('⏵ round 2 · EXECUTION · turn: raynor · seat: raynor (hotseat) · live@seq 214')
  })

  it('renders a seatless / offline status without throwing', () => {
    const line = formatStatusLine({ round: 1, phase: 'SETUP', currentPlayer: null }, { connection: 'offline' })
    expect(line).toContain('turn: —')
    expect(line).toContain('offline')
  })
})

describe('buildBoard (mid-game fixture)', () => {
  const lines = buildBoard(sampleMidGameView())
  const text = lines.join('\n')

  it('includes every placed planet, galaxy-ordered by id', () => {
    const aiurIndex = lines.findIndex((l) => l.startsWith('aiur'))
    const charIndex = lines.findIndex((l) => l.startsWith('char'))
    const tarsonisIndex = lines.findIndex((l) => l.startsWith('tarsonis'))
    expect(aiurIndex).toBeGreaterThanOrEqual(0)
    expect(charIndex).toBeGreaterThan(aiurIndex)
    expect(tarsonisIndex).toBeGreaterThan(charIndex)
  })

  it('shows the order stack bottom-to-top by owner', () => {
    expect(text).toContain('orders: [raynor][kerrigan][raynor]')
  })

  it('shows grouped unit counts per area', () => {
    expect(text).toContain('3×zerg_zergling(kerrigan)')
  })

  it('shows a BASE marker for the owning player', () => {
    expect(text).toContain('BASE(raynor)')
  })

  it('shows the normal route and the z-axis route', () => {
    expect(text).toContain('→ tarsonis (r4, transport:raynor)')
    expect(text).toContain('⇅ z-axis → aiur (r9)')
  })

  it('shows the trailer line with event deck size and conquest points', () => {
    expect(text).toContain('event deck: 47 · conquest: raynor 5 · kerrigan 3')
  })
})

describe('buildPlanetDetail (mid-game fixture)', () => {
  const lines = buildPlanetDetail('char', sampleMidGameView())
  const text = lines.join('\n')

  it('includes the board block for that planet', () => {
    expect(text).toContain('orders: [raynor][kerrigan][raynor]')
  })

  it('lists connector sides as occupied/free (degrades without a catalog)', () => {
    expect(text).toContain('connectors:')
    expect(text).toMatch(/EAST: occupied/)
    expect(text).toMatch(/NORTH: occupied/)
  })

  it('lists resource card details with owner', () => {
    expect(text).toContain('resource cards:')
    expect(text).toContain('a0:')
    expect(text).toContain('owner: raynor')
  })
})

describe('buildPlayer (mid-game fixture)', () => {
  it("shows the viewer's own hand as actual card labels", () => {
    const lines = buildPlayer('raynor', sampleMidGameView())
    expect(lines.join('\n')).toContain('hand: #8, #15')
  })

  it("shows another player's hand as a size only", () => {
    const lines = buildPlayer('kerrigan', sampleMidGameView())
    expect(lines.join('\n')).toContain('hand: 3 card(s)')
  })

  it('shows conquest points, workers, and faction/race', () => {
    const lines = buildPlayer('raynor', sampleMidGameView()).join('\n')
    expect(lines).toContain('raynor — RAYNOR (TERRAN)')
    expect(lines).toContain('conquest points: 5')
    expect(lines).toContain('available 3 · unavailable 2')
  })

  it('shows an ELIMINATED banner when set', () => {
    const view = sampleMidGameView()
    const player = view.state.players.find((e) => e.key === 'kerrigan')!
    player.value = { ...player.value, eliminated: true }
    const lines = buildPlayer('kerrigan', view)
    expect(lines).toContain('ELIMINATED')
  })
})

describe('buildHand (mid-game fixture)', () => {
  it('shows a graceful fallback without a catalog (unknown card ids)', () => {
    const lines = buildHand(sampleMidGameView())
    const text = lines.join('\n')
    expect(text).toContain('Other:')
    expect(text).toContain('#8')
    expect(text).toContain('#15')
  })
})

describe('buildSetup', () => {
  it('reports "no SetupFrame" for a non-setup view', () => {
    const lines = buildSetup(sampleMidGameView())
    expect(lines[0]).toContain('setup is complete')
  })
})

describe('buildBattle', () => {
  it('reports "no battle open" for the mid-game fixture', () => {
    expect(buildBattle(sampleMidGameView())).toEqual(['no battle open'])
  })

  it('renders the skirmish table for the battle fixture, hiding opposing placements', () => {
    const lines = buildBattle(sampleBattleView())
    const text = lines.join('\n')
    expect(text).toContain('battle on char/area 1')
    expect(text).toContain('attacker: raynor · defender: kerrigan')
    // Attacker's own placed card is visible…
    expect(text).toContain('#47')
    // …the defender's hidden card renders as '—', and the from-deck placement is annotated.
    expect(text).toContain('(deck)')
    expect(text).toContain('note: the opposing side')
  })

  it('shows support units prefixed with +', () => {
    const text = buildBattle(sampleBattleView()).join('\n')
    expect(text).toContain('+terran_ghost #1')
  })

  it('shows the triggered-splash accumulator from the fixture', () => {
    const text = buildBattle(sampleBattleView()).join('\n')
    expect(text).toContain('splash-damage casualties owed')
    expect(text).toContain('ATTACKER/#12')
  })

  it('renders a SkirmishResolution pending decision (target choice + cloak withdrawal facets)', () => {
    const base = sampleBattleView()
    const frame = findFrame(base, 'BattleFrame')
    if (!frame) throw new Error('fixture has no BattleFrame')
    const pending: PendingSkirmishResolution = {
      '@kind': 'SkirmishResolution',
      skirmishIndex: 0,
      awaitingCancelReplacement: [],
      awaitingTargetChoice: ['ATTACKER'],
      awaitingCloakWithdrawal: [{ key: 'DEFENDER', value: { type: 'zerg_zergling', index: 1 } }],
      awaitingEndOfDestroyChoice: null,
    }
    // The BattleFrame is the fixture's HEAD (it's nested inside the ExecutionFrame beneath it —
    // `flow.stack`'s head is the frame currently being resolved), so replace element 0, not the last.
    const rest = base.state.flow.stack.slice(1)
    const withPending: PlayerView = {
      ...base,
      state: { ...base.state, flow: { ...base.state.flow, stack: [{ ...frame, pending }, ...rest] } },
    }
    const text = buildBattle(withPending).join('\n')
    expect(text).toContain('skirmish 0 awaits a target choice from ATTACKER')
    expect(text).toContain('skirmish 0 awaits a cloak withdrawal decision from DEFENDER')
  })
})
