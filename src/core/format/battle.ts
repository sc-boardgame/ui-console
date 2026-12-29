// Battle screen (plan §8.7): step banner, skirmish table, pending-decision/splash footers.

import type { CatalogIndex } from '../catalogIndex.js'
import type { BattleSide } from '../model/enums.js'
import { mapGet } from '../model/ids.js'
import type { CardPlacement, PendingBattleDecision, PlayerView, TriggeredCollateralDamage } from '../model/view.js'
import { findFrame } from '../model/view.js'
import { planetName } from './board.js'
import { describeBattleWideBonus, labelCard, labelUnit } from './idLabels.js'
import { alignColumns } from './table.js'

function cardsCell(cards: CardPlacement, catalog?: CatalogIndex): string {
  const std = cards.standard != null ? labelCard(cards.standard, catalog) : '—'
  const stdSuffix = cards.standardFromDeck ? '(deck)' : ''
  const reinf = cards.reinforcement != null ? labelCard(cards.reinforcement, catalog) : '—'
  return `S:${std}${stdSuffix} R:${reinf}`
}

/**
 * Whether at least one side's card placements are still genuinely hidden from `viewer` —
 * i.e. a side `viewer` doesn't control, AND that isn't the side an Event card has forced
 * face-up (`mustPlayCardsFirstFaceUp`, M11.1 Advanced Reconnaissance). The generic
 * "opposing side is hidden" note is only accurate while such a side remains; once Advanced
 * Reconnaissance forces the opposing side face-up, printing both would contradict each other.
 */
function stillHasAHiddenSide(
  viewer: string,
  attacker: string,
  defender: string,
  faceUpSide: BattleSide | null,
): boolean {
  const viewerSide: BattleSide | null = viewer === attacker ? 'ATTACKER' : viewer === defender ? 'DEFENDER' : null
  const sides: BattleSide[] = ['ATTACKER', 'DEFENDER']
  return sides.some((side) => side !== viewerSide && side !== faceUpSide)
}

/**
 * A readable name for the Step 7 keyword that parked a skirmish
 * (`engine.state.PendingBattleDecision.AbilityPause.Kind`). Falls back to the raw tag so an engine
 * that adds a fifth keyword degrades to something legible rather than to `undefined`.
 */
export function labelAbilityPause(kind: string): string {
  switch (kind) {
    case 'PRE_VALUE_FORCED_DESTROY':
      return 'pre-value forced destroy'
    case 'SPAWN_BROODLING':
      return 'Spawn Broodling casualty'
    case 'FORCED_DESTROY':
      return 'forced casualty'
    default:
      return kind
  }
}

/**
 * `BattleQuery.nextCollateralDamageEntry`'s order: the attacker's entries before the defender's
 * (`BTL-BG-220`), each side's in the order its skirmishes resolved.
 */
export function collateralDamageInSettlementOrder(
  entries: readonly TriggeredCollateralDamage[],
): TriggeredCollateralDamage[] {
  return [
    ...entries.filter((e) => e.side === 'ATTACKER'),
    ...entries.filter((e) => e.side === 'DEFENDER'),
  ]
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
  // (M11.1, Flawless Defense/Attack Plan) Per-side whole-battle attack/health grants — the
  // frame doesn't retain which card granted it (only the ability data), unlike the
  // `BattleWideBonusGranted` event that trailed it; render what's actually here.
  for (const e of frame.battleWideBonus) {
    lines.push(`whole-battle bonus: ${e.key} ${describeBattleWideBonus(e.value)}`)
  }
  // (M11.1, Advanced Reconnaissance) Persists for the rest of the battle, independent of step.
  if (frame.mustPlayCardsFirstFaceUp) {
    lines.push(`${frame.mustPlayCardsFirstFaceUp} must place combat cards first, face-up, for the rest of this battle`)
  }
  // (M11.2, Adaptive Strategy) NOTE: unlike `AdaptiveStrategyCardsDrawn`'s own event (Optional
  // candidates, owner-only until reveal), `Frame.BattleFrame.pendingAdaptiveDraw`'s two
  // candidate ids are NOT owner-redacted at the bootstrap-view level today — verified against
  // `engine.view.PlayerView.of`'s `withoutHiddenBattleCards`, which only touches `skirmishes`,
  // not this field. Render what the wire actually sends rather than adding a viewer-vs-owner
  // gate the server itself doesn't apply.
  if (frame.pendingAdaptiveDraw) {
    const d = frame.pendingAdaptiveDraw
    lines.push(
      `adaptive strategy: skirmish ${d.skirmishIndex} (${d.side}) awaiting a choice between ` +
        `${labelCard(d.candidateA, catalog)} and ${labelCard(d.candidateB, catalog)}`,
    )
  }

  const rows: string[][] = [['#', 'attacker', 'defender', 'support', 'cards A', 'cards D', 'splash']]
  frame.skirmishes.forEach((sk, i) => {
    const attackerUnit = mapGet(view.state.units, sk.attackerUnit)
    const defenderUnit = mapGet(view.state.units, sk.defenderUnit)
    const attackerLabel = `${labelUnit(sk.attackerUnit, catalog)}${attackerUnit ? ` (${attackerUnit.id.owner})` : ''}`
    const defenderLabel = `${labelUnit(sk.defenderUnit, catalog)}${defenderUnit ? ` (${defenderUnit.id.owner})` : ''}`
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

  if (frame.step === 'PLACE_COMBAT_CARDS' && stillHasAHiddenSide(view.player, frame.attacker, frame.defender, frame.mustPlayCardsFirstFaceUp)) {
    lines.push('(note: the opposing side\'s card placements are hidden — "—" may mean not-yet-placed or simply hidden)')
  }

  if (frame.pending) lines.push(...pendingLines(frame.pending, catalog))

  if (frame.triggeredSplash.length > 0) {
    const entries = frame.triggeredSplash.map((t) =>
      t['@kind'] === 'CardTriggered' ? `${t.side}/${labelCard(t.card, catalog)}` : `${t.side}/Nuke`,
    )
    lines.push(`splash-damage casualties owed (in order): ${entries.join(', ')}`)
  }

  // Engine 42a5e5d (`KEY-BW-240` timing gap-fix): Collateral Damage triggers queue up as skirmishes
  // resolve and are chosen once every skirmish has resolved — the attacker's before the defender's.
  if (frame.triggeredCollateralDamage.length > 0) {
    const entries = collateralDamageInSettlementOrder(frame.triggeredCollateralDamage).map(
      (t) => `${t.side}/skirmish ${t.skirmishIndex}`,
    )
    lines.push(`Collateral Damage triggered, chosen after all skirmishes (in order): ${entries.join(', ')}`)
  }

  return lines
}

function pendingLines(pending: PendingBattleDecision, catalog?: CatalogIndex): string[] {
  if (pending['@kind'] === 'Retreat') {
    return [`pending retreat: ${pending.side} owes a retreat of ${pending.requiredCount} unit(s)`]
  }
  if (pending['@kind'] === 'ExcessUnitLoss') {
    return [`pending excess units: ${pending.side} chooses ${pending.requiredCount} of their unit(s) to lose`]
  }
  if (pending['@kind'] === 'StartOfBattleForcedDestroy') {
    return [`pending forced destroy: ${pending.abilityOwner}'s opponent chooses which of their units is destroyed`]
  }
  if (pending['@kind'] === 'InstallationSwapOffer') {
    return [`pending Infest Command Center decision from ${pending.holder}`]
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
  // Brood War / Step 7 pipeline refactor: `awaitingEndOfDestroyChoice` (one field, one keyword)
  // became `awaitingAbilityChoice` (one slot, `kind` naming which keyword parked the skirmish).
  // The old field's only value is now `kind: 'END_OF_DESTROY_UNITS'` — printed by the same line.
  if (pending.awaitingAbilityChoice != null) {
    const pause = pending.awaitingAbilityChoice
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a ${labelAbilityPause(pause.kind)} from ${pause.side}`)
  }
  if (pending.awaitingRechargeChoice != null) {
    lines.push(`pending resolution: skirmish ${skirmishIndex} awaits a Recharge decision from ${pending.awaitingRechargeChoice}`)
  }
  return lines
}
