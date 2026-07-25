// Battle screen (plan §8.7): step banner, skirmish table, pending-decision/splash footers.

import type { CatalogIndex } from '../catalogIndex.js'
import { mapGet } from '../model/ids.js'
import type { CardPlacement, PendingBattleDecision, PlayerView } from '../model/view.js'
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
  if (frame.battleWideDetector.length > 0) {
    lines.push(`battle-wide Detector granted to: ${frame.battleWideDetector.join(', ')}`)
  }

  const rows: string[][] = [['#', 'attacker', 'defender', 'support', 'cards A', 'cards D', 'splash']]
  frame.skirmishes.forEach((sk, i) => {
    const attackerUnit = mapGet(view.state.units, sk.attackerUnit)
    const defenderUnit = mapGet(view.state.units, sk.defenderUnit)
    const attackerLabel = `${labelUnit(sk.attackerUnit, catalog)}${attackerUnit ? ` (${attackerUnit.controller})` : ''}`
    const defenderLabel = `${labelUnit(sk.defenderUnit, catalog)}${defenderUnit ? ` (${defenderUnit.controller})` : ''}`
    const support =
      sk.supportingUnits.length > 0 ? sk.supportingUnits.map((u) => `+${labelUnit(u, catalog)}`).join(', ') : '—'
    const splash = sk.splashTriggeredBy.length > 0 ? sk.splashTriggeredBy.join(', ') : '—'
    rows.push([
      String(i),
      attackerLabel,
      defenderLabel,
      support,
      cardsCell(sk.attackerCards, catalog),
      cardsCell(sk.defenderCards, catalog),
      splash,
    ])
  })
  lines.push(...alignColumns(rows))

  if (frame.step === 'PLACE_COMBAT_CARDS') {
    lines.push('(note: the opposing side\'s card placements are hidden — "—" may mean not-yet-placed or simply hidden)')
  }

  if (frame.pending) lines.push(...pendingLines(frame.pending, catalog))

  if (frame.triggeredSplash.length > 0) {
    const entries = frame.triggeredSplash.map((t) =>
      t['@kind'] === 'CardTriggered' ? `${t.side}/${labelCard(t.card, catalog)}` : `${t.side}/Nuke`,
    )
    lines.push(`splash-damage casualties owed (in order): ${entries.join(', ')}`)
  }

  return lines
}

function pendingLines(pending: PendingBattleDecision, catalog?: CatalogIndex): string[] {
  if (pending['@kind'] === 'Retreat') {
    return [`pending retreat: ${pending.side} owes a retreat of ${pending.requiredCount} unit(s)`]
  }
  const lines: string[] = []
  const { skirmishIndex } = pending
  if (pending.awaitingTargetChoice.length > 0) {
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a target choice from ${pending.awaitingTargetChoice.join(', ')}`)
  }
  if (pending.awaitingCancelReplacement.length > 0) {
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a Cancel replacement from ${pending.awaitingCancelReplacement.join(', ')}`)
  }
  if (pending.awaitingCloakWithdrawal.length > 0) {
    const parts = pending.awaitingCloakWithdrawal.map((e) => `${e.key} (${labelUnit(e.value, catalog)})`)
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a cloak withdrawal decision from ${parts.join(', ')}`)
  }
  if (pending.awaitingEndOfDestroyChoice != null) {
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a forced casualty from ${pending.awaitingEndOfDestroyChoice}`)
  }
  return lines
}
