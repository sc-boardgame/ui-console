// Setup progress screen (plan §8.8): the SetupStep ladder with a marker on the current
// step, pending base decision / z-axis queue, claimed factions, planets still in hand.

import type { CatalogIndex } from '../catalogIndex.js'
import type { SetupStep } from '../model/enums.js'
import type { PlayerView } from '../model/view.js'
import { findFrame } from '../model/view.js'
import { planetName } from './board.js'
import { indexView } from './viewIndex.js'

/** The SetupStep values, in ladder order (enums.ts). */
const SETUP_STEPS: SetupStep[] = [
  'DETERMINE_FIRST_PLAYER',
  'CHOOSE_FACTIONS',
  'ASSEMBLE_EVENT_DECK',
  'DRAW_PLANETS',
  'PLACE_PLANETS_ROUND_1',
  'PLACE_PLANETS_ROUND_2',
  'PLACE_PLANETS_ROUND_3',
  'PLACE_Z_AXIS_ROUTES',
  'PLACE_STARTING_FORCES',
  'SPLIT_DECKS',
  'DRAW_STARTING_HANDS',
  'CHOOSE_SCENARIO_EVENT_CARDS',
]

export function buildSetup(view: PlayerView, catalog?: CatalogIndex): string[] {
  const frame = findFrame(view, 'SetupFrame')
  if (!frame) return ['setup is complete (no SetupFrame open)']

  const lines: string[] = ['setup progress:']
  for (const step of SETUP_STEPS) {
    if (step === 'CHOOSE_SCENARIO_EVENT_CARDS' && !view.state.ruleset.variants.includes('DESPERATE_ALLIANCE')) continue
    if (step === 'PLACE_PLANETS_ROUND_3' && !view.state.ruleset.variants.includes('LARGER_GALAXY')) continue
    lines.push(`  ${step === frame.step ? '▸' : ' '} ${step}`)
  }

  if (frame.pendingBaseDecision) {
    const { player, planet } = frame.pendingBaseDecision
    lines.push(`pending base decision: ${player} owes a decision on ${planetName(catalog, planet)}`)
  }
  if (frame.pendingZAxisRoutePlacement.length > 0) {
    lines.push(`z-axis queue: ${frame.pendingZAxisRoutePlacement.join(', ')}`)
  }

  const index = indexView(view)
  const factions = [...index.players.values()].map((p) => `${p.id}: ${p.faction}`)
  lines.push(factions.length > 0 ? `claimed factions: ${factions.join(', ')}` : 'claimed factions: (none yet)')

  for (const [player, planets] of index.planetsInHand) {
    lines.push(`in hand: ${player}: ${planets.map((p) => planetName(catalog, p)).join(', ')}`)
  }

  return lines
}
