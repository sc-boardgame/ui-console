// Own hand screen (plan §8.6): combat cards grouped Standard/Reinforcement with values +
// matching units, plus technology cards with cost/outcome.

import type { CatalogIndex } from '../catalogIndex.js'
import type { UnitIconSetJson } from '../model/catalog.js'
import { mapGet } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { labelCard, labelCost } from './idLabels.js'

function matchesText(set: UnitIconSetJson, catalog?: CatalogIndex): string {
  switch (set.kind) {
    case 'Any':
      return 'Any'
    // Brood War (schemaVersion 65): two more ways a card names what it matches.
    case 'OfType':
      return `Any ${set.type === 'GROUND' ? 'ground' : 'flying'} unit`
    case 'Hero':
      return catalog?.leadershipCardName(set.card) ?? `${set.card.faction} hero`
    case 'Specific':
      return set.units.map((u) => (catalog ? catalog.unitName(u) : u)).join(', ')
  }
}

export function buildHand(view: PlayerView, catalog?: CatalogIndex): string[] {
  const player = mapGet(view.state.players, view.player)
  const hand = player?.hand ?? []

  const standard: string[] = []
  const reinforcement: string[] = []
  const technology: string[] = []
  const unknown: string[] = []

  for (const id of hand) {
    const def = catalog?.card(id)
    if (!def) {
      unknown.push(labelCard(id, catalog))
      continue
    }
    if (def.kind === 'Standard') {
      standard.push(
        `${labelCard(id, catalog)}  [maj ${def.majorAttack}/${def.majorHealth} · min ${def.minorAttack}/${def.minorHealth}]` +
          `  matches: ${matchesText(def.matchingUnits, catalog)}`,
      )
    } else if (def.kind === 'Reinforcement') {
      const support = def.matchesSupportUnits ? ' (+support)' : ''
      reinforcement.push(
        `${labelCard(id, catalog)}  [reinforcement]  matches: ${matchesText(def.matchingUnits, catalog)}${support}`,
      )
    } else {
      // `TechnologyOutcome.PermanentPlayAreaEffect.unlock` (M10.1) is the only place a player
      // can see why a tech-required unit is buildable at all — surface it when present.
      const unlock = def.outcome.unlock
      const unlockSuffix = unlock
        ? `  — unlocks ${catalog?.unitName(unlock.unit) ?? unlock.unit} (destroys ${unlock.destroyCount}× ${catalog?.unitName(unlock.destroys) ?? unlock.destroys})`
        : ''
      technology.push(`${labelCard(id, catalog)}  cost: ${labelCost(def.cost)}  outcome: ${def.outcome.kind}${unlockSuffix}`)
    }
  }

  const lines: string[] = []
  if (standard.length > 0) lines.push('Standard:', ...standard.map((s) => `  ${s}`))
  if (reinforcement.length > 0) lines.push('Reinforcement:', ...reinforcement.map((s) => `  ${s}`))
  if (technology.length > 0) lines.push('Technology:', ...technology.map((s) => `  ${s}`))
  if (unknown.length > 0) lines.push('Other:', ...unknown.map((s) => `  ${s}`))
  if (lines.length === 0) lines.push('hand: (empty)')

  return lines
}
