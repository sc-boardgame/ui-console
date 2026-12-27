import { describe, expect, it } from 'vitest'
import { sampleMidGameView } from '../format/fixtures.js'
import type { Faction } from './enums.js'
import type { PlayerView } from './view.js'
import { actsForOvermind, pieceSets, scenarioFactions, scenarioSideOf, teammateOf, UNPLAYED_OVERMIND } from './scenarios.js'

function view(variant: string, factions: Faction[]): PlayerView {
  const wire = sampleMidGameView()
  const player = wire.state.players[0]!.value
  wire.state.ruleset = { broodWar: true, variants: [variant] }
  wire.state.flow.turnOrder = factions.map((f) => f.toLowerCase())
  wire.state.players = factions.map((faction) => ({
    key: faction.toLowerCase(),
    value: { ...player, id: faction.toLowerCase(), faction },
  }))
  return wire
}

describe('scenarios', () => {
  it('Eye of the Storm with three players: everybody is alone with the pieces of two factions', () => {
    const wire = view('EYE_OF_THE_STORM', ['RAYNOR', 'OVERMIND', 'ALDARIS'])
    expect(scenarioFactions(wire).sort()).toEqual(['ALDARIS', 'OVERMIND', 'RAYNOR'])
    expect(teammateOf(wire, 'raynor')).toBeUndefined()
    expect(pieceSets(wire, 'overmind')).toEqual({ figures: 2, others: 2 })
  })

  it('Eye of the Storm with five players: only Raynor is alone', () => {
    const wire = view('EYE_OF_THE_STORM', ['RAYNOR', 'KERRIGAN', 'OVERMIND', 'ALDARIS', 'TASSADAR'])
    expect(teammateOf(wire, 'kerrigan')).toBe('overmind')
    expect(pieceSets(wire, 'kerrigan')).toEqual({ figures: 1, others: 1 })
    expect(pieceSets(wire, 'raynor')).toEqual({ figures: 2, others: 2 })
  })

  it('Desperate Alliance doubles the figures only', () => {
    const wire = view('DESPERATE_ALLIANCE', ['RAYNOR', 'OVERMIND'])
    expect(pieceSets(wire, 'raynor')).toEqual({ figures: 2, others: 1 })
    expect(scenarioSideOf(wire, 'overmind')?.goal).toContain('Dylar IV')
  })

  it('Trump Card: three sides, and the Overmind belongs to none of them', () => {
    const wire = view('TRUMP_CARD', ['MENGSK', 'RAYNOR', 'ALDARIS'])
    wire.state.players.push({ key: UNPLAYED_OVERMIND, value: { ...wire.state.players[0]!.value, id: UNPLAYED_OVERMIND, faction: 'OVERMIND' } })
    expect(scenarioFactions(wire)).toEqual(['MENGSK', 'RAYNOR', 'ALDARIS'])
    expect(scenarioSideOf(wire, 'mengsk')?.conquestPoints).toBe(12)
    expect(scenarioSideOf(wire, UNPLAYED_OVERMIND)).toBeUndefined()
    expect(teammateOf(wire, 'raynor')).toBeUndefined()
    expect(pieceSets(wire, UNPLAYED_OVERMIND)).toEqual({ figures: 1, others: 1 })
    expect(actsForOvermind(wire)).toBe(false)
    expect(actsForOvermind({ ...wire, player: UNPLAYED_OVERMIND })).toBe(true)
  })

  it('an ordinary game has no scenario', () => {
    const wire = view('LARGER_GALAXY', ['RAYNOR', 'OVERMIND'])
    expect(scenarioFactions(wire)).toEqual([])
    expect(pieceSets(wire, 'raynor')).toEqual({ figures: 1, others: 1 })
  })
})
