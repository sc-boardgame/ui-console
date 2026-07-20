// Pure editor helpers for the non-enumerated degrees of freedom the TUI drives directly:
// combat-card discard sets, retreat unit lists, and starting-forces area assignment
// (docs/agents/tasks/implementation.md §7.4.2-4). No prompting/IO here — just the data shaping.

import type { Command, DiscardCombatCards, PaymentWire, PlaceStartingForces, Retreat } from '../model/commands.js'
import type { CardId, UnitId } from '../model/ids.js'
import { idKey } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { findFrame } from '../model/view.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelCard } from '../format/idLabels.js'

export interface CardChoice {
  value: number
  label: string
  checked: boolean
}

/** Checkbox list of the viewer's own hand, preselected from `preselected` (e.g. the canonical set). */
export function cardSetChoices(view: PlayerView, preselected: CardId[], catalog?: CatalogIndex): CardChoice[] {
  const own = view.state.players.find((p) => p.key === view.player)?.value.hand ?? []
  const chosen = new Set(preselected)
  return own.map((id) => ({ value: id, label: labelCard(id, catalog), checked: chosen.has(id) }))
}

export interface UnitChoice {
  value: UnitId
  label: string
  checked: boolean
}

/** Checkbox list of the viewer's own units in the currently-open battle's area. */
export function retreatUnitChoices(view: PlayerView, preselected: UnitId[], catalog?: CatalogIndex): UnitChoice[] {
  const battle = findFrame(view, 'BattleFrame')
  if (!battle) return []
  const chosen = new Set(preselected.map((u) => idKey(u)))
  const owned = view.state.units
    .map((e) => e.value)
    .filter((u) => u.controller === view.player && u.planet === battle.planet && u.areaIndex === battle.areaIndex)
  return owned.map((u) => ({
    value: u.id,
    label: catalog ? `${catalog.unitName(u.id.type)} #${u.id.index}` : `${u.id.type} #${u.id.index}`,
    checked: chosen.has(idKey(u.id)),
  }))
}

export interface StartingForcesRow {
  unitDef: string
  label: string
  areaIndex: number
}

/** One row per the faction's fixed starting roster, index-aligned to `cmd.unitAreaIndexes`. */
export function startingForcesRows(cmd: PlaceStartingForces, view: PlayerView, catalog?: CatalogIndex): StartingForcesRow[] {
  const faction = view.state.players.find((p) => p.key === view.player)?.value.faction
  const roster = faction && catalog ? catalog.startingUnits(faction) : []
  return roster.map((unitDef, index) => ({
    unitDef,
    label: catalog ? catalog.unitName(unitDef) : unitDef,
    areaIndex: cmd.unitAreaIndexes[index] ?? 0,
  }))
}

/** Return a copy of `cmd` with `rowIndex`'s area reassigned. */
export function withAreaAssignment(cmd: PlaceStartingForces, rowIndex: number, areaIndex: number): PlaceStartingForces {
  const unitAreaIndexes = cmd.unitAreaIndexes.slice()
  unitAreaIndexes[rowIndex] = areaIndex
  return { ...cmd, unitAreaIndexes }
}

/** Return a copy of `cmd` with its `payment` field replaced. */
export function withPayment<T extends Command & { payment: PaymentWire }>(cmd: T, payment: PaymentWire): T {
  return { ...cmd, payment }
}

export function withCards(cmd: DiscardCombatCards, cards: number[]): DiscardCombatCards {
  return { ...cmd, cards }
}

export function withRetreatUnits(cmd: Retreat, units: UnitId[]): Retreat {
  return { ...cmd, units }
}
