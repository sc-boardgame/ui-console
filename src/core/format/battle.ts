// Battle screen (plan §8.7): step banner, skirmish table, pending-resolution/retreat footers.

import type { CatalogIndex } from '../catalogIndex.js'
import { mapGet } from '../model/ids.js'
import type { CardPlacement, PlayerView } from '../model/view.js'
import { findFrame } from '../model/view.js'
import { planetName } from './board.js'
import { labelCard, labelUnit } from './idLabels.js'
import { alignColumns } from './table.js'

function cardsCell(cards: CardPlacement, catalog?: CatalogIndex): string {
  const std = cards.standard != null ? labelCard(cards.standard, catalog) : '—'
  const stdSuffix = cards.standardFromDeck ? '(deck)' : ''
  const reinf = cards.reinforcement != null ? labelCard(cards.reinforcement, catalog) : '—'
  return `S:${std}${stdSuffix} R:${reinf}`
}

export function buildBattle(view: PlayerView, catalog?: CatalogIndex): string[] {
  const frame = findFrame(view, 'BattleFrame')
  if (!frame) return ['no battle open']

  const lines: string[] = []
  const awaiting = frame.awaiting ? ` · awaiting: ${frame.awaiting}` : ''
  lines.push(`battle on ${planetName(catalog, frame.planet)}/area ${frame.areaIndex} — step ${frame.step}${awaiting}`)
  lines.push(`attacker: ${frame.attacker} · defender: ${frame.defender}`)

  const rows: string[][] = [['#', 'attacker', 'defender', 'support', 'cards A', 'cards D']]
  frame.skirmishes.forEach((sk, i) => {
    const attackerUnit = mapGet(view.state.units, sk.attackerUnit)
    const defenderUnit = mapGet(view.state.units, sk.defenderUnit)
    const attackerLabel = `${labelUnit(sk.attackerUnit, catalog)}${attackerUnit ? ` (${attackerUnit.controller})` : ''}`
    const defenderLabel = `${labelUnit(sk.defenderUnit, catalog)}${defenderUnit ? ` (${defenderUnit.controller})` : ''}`
    const support =
      sk.supportingUnits.length > 0 ? sk.supportingUnits.map((u) => `+${labelUnit(u, catalog)}`).join(', ') : '—'
    rows.push([
      String(i),
      attackerLabel,
      defenderLabel,
      support,
      cardsCell(sk.attackerCards, catalog),
      cardsCell(sk.defenderCards, catalog),
    ])
  })
  lines.push(...alignColumns(rows))

  if (frame.step === 'PLACE_COMBAT_CARDS') {
    lines.push('(note: the opposing side\'s card placements are hidden — "—" may mean not-yet-placed or simply hidden)')
  }

  if (frame.pendingResolution) {
    const { skirmishIndex, awaitingChoice } = frame.pendingResolution
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a target choice from ${awaitingChoice.join(', ')}`)
  }
  if (frame.pendingRetreat) {
    lines.push(`pending retreat: ${frame.pendingRetreat.side} owes a retreat of ${frame.pendingRetreat.requiredCount} unit(s)`)
  }

  return lines
}
