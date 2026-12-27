// What a client has to know of the printed scenarios (engine `ScenarioDef`, not in the catalog
// export): names, seats, sides and what each side is after. Setup itself comes over the wire.

import type { Faction } from './enums.js'
import type { PlayerId } from './ids.js'
import type { PlayerView } from './view.js'

export interface ScenarioSide {
  factions: Faction[]
  /** How this side wins, as an instruction to its players. */
  goal: string
  /** Conquest points that win for this side; the other sides gain none. */
  conquestPoints?: number
}

export interface Scenario {
  /** The engine's `Variant`. */
  variant: string
  name: string
  minPlayers: number
  maxPlayers: number
  sides: ScenarioSide[]
  /** The factions a game with fewer players goes without, in that order. */
  leftOutFirst?: Faction[]
  /** The game ends after this many rounds. */
  rounds?: number
}

const REACH_OVERMIND = 'Have a unit in the area of the Overmind on Avernus Station when a Regrouping Phase starts.'

export const SCENARIOS: Scenario[] = [
  {
    variant: 'QUEST_FOR_URAJ_AND_KHALIS',
    name: 'The Quest for Uraj & Khalis',
    minPlayers: 4,
    maxPlayers: 4,
    sides: [
      {
        factions: ['KERRIGAN', 'TASSADAR'],
        goal: 'Bring both crystals to areas with a base of your team on Antiga Prime or Tarsonis.',
      },
      {
        factions: ['OVERMIND', 'MENGSK'],
        goal: 'Destroy both Kerrigan and Zeratul, or reach 20 conquest points together.',
        conquestPoints: 20,
      },
    ],
  },
  {
    variant: 'EYE_OF_THE_STORM',
    name: 'Eye of the Storm',
    minPlayers: 3,
    maxPlayers: 6,
    sides: [
      { factions: ['KERRIGAN', 'OVERMIND'], goal: 'Keep everybody away from the Overmind for seven rounds.' },
      { factions: ['RAYNOR', 'MENGSK'], goal: REACH_OVERMIND },
      { factions: ['TASSADAR', 'ALDARIS'], goal: REACH_OVERMIND },
    ],
    leftOutFirst: ['MENGSK', 'TASSADAR', 'KERRIGAN'],
    rounds: 7,
  },
  {
    variant: 'DESPERATE_ALLIANCE',
    name: 'Desperate Alliance',
    minPlayers: 2,
    maxPlayers: 2,
    sides: [
      { factions: ['RAYNOR'], goal: 'Keep your base on Dylar IV and Jim Raynor alive for five rounds.' },
      { factions: ['OVERMIND'], goal: 'Destroy the Terran base on Dylar IV or Jim Raynor.' },
    ],
    rounds: 5,
  },
  {
    variant: 'TRUMP_CARD',
    name: 'Trump Card',
    minPlayers: 3,
    maxPlayers: 3,
    sides: [
      {
        factions: ['MENGSK'],
        goal: 'Reach 12 conquest points, or have two "The End Draws Near" played. Keep your base on Dylar IV, and the Zerg away from it.',
        conquestPoints: 12,
      },
      {
        factions: ['RAYNOR'],
        goal: 'Destroy the Terran base on Dylar IV, or bring Jim Raynor there: his Psi Emitter calls the Zerg, and you win when one arrives.',
      },
      { factions: ['ALDARIS'], goal: 'Destroy every base of the Overmind.' },
    ],
  },
]

/** The Zerg of Trump Card: a player without a seat, whom Jim Raynor's player decides for (`SCEN-BW-550`). */
export const UNPLAYED_OVERMIND: PlayerId = 'unplayed_overmind'

/** Whether the server asks this seat for the Overmind's decisions: `view.player` is his while it does. */
export function actsForOvermind(view: PlayerView): boolean {
  return view.player === UNPLAYED_OVERMIND
}

export function scenarioOf(view: PlayerView): Scenario | undefined {
  return SCENARIOS.find((s) => view.state.ruleset.variants.includes(s.variant))
}

/** The factions this game is played with, side by side. */
export function scenarioFactions(view: PlayerView): Faction[] {
  const scenario = scenarioOf(view)
  if (!scenario) return []
  const leftOut = scenario.leftOutFirst?.slice(0, scenario.maxPlayers - view.state.flow.turnOrder.length) ?? []
  return scenario.sides.flatMap((side) => side.factions).filter((f) => !leftOut.includes(f))
}

/**
 * How many times the printed number of figures, and of workers and transports, `player` has.
 * Alone on his side of Eye of the Storm he has everything of both factions (`SCEN-BW-340`); in
 * Desperate Alliance the figures of both factions of his race (`SCEN-BW-430`).
 */
export function pieceSets(view: PlayerView, player: PlayerId): { figures: number; others: number } {
  const side = scenarioSideOf(view, player)
  const alone = side?.factions.length === 2 && teammateOf(view, player) === undefined
  const sets = alone ? 2 : 1
  return { figures: scenarioOf(view)?.variant === 'DESPERATE_ALLIANCE' ? 2 : sets, others: sets }
}

function factionOf(view: PlayerView, player: PlayerId): Faction | undefined {
  return view.state.players.find((p) => p.key === player)?.value.faction
}

/** What `player` has to do to win the scenario; `undefined` before he has a faction. */
export function scenarioSideOf(view: PlayerView, player: PlayerId): ScenarioSide | undefined {
  const faction = factionOf(view, player)
  return scenarioOf(view)?.sides.find((side) => side.factions.some((f) => f === faction))
}

/**
 * The player who wins with `player`. Team Play (`VAR-BG-050`): seat `i` of `n` is in team
 * `i % (n / 2)`. A scenario (`SCEN-BW-060`): the other faction of his side, if it is in the game.
 */
export function teammateOf(view: PlayerView, player: PlayerId): PlayerId | undefined {
  const seats = view.state.flow.turnOrder
  const side = scenarioSideOf(view, player)
  if (side) {
    return seats.find((other) => other !== player && side.factions.some((f) => f === factionOf(view, other)))
  }
  const seat = seats.indexOf(player)
  if (seat < 0 || !view.state.ruleset.variants.includes('TEAM_PLAY')) return undefined
  return seats[(seat + seats.length / 2) % seats.length]
}
