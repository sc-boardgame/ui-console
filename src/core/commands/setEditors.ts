// Pure editor helpers for the non-enumerated degrees of freedom the TUI drives directly:
// combat-card discard sets, retreat unit lists, and starting-forces area assignment
// (docs/agents/tasks/implementation.md §7.4.2-4). No prompting/IO here — just the data shaping.

import type {
  Command,
  DiscardCombatCards,
  EventCardResolution,
  PaymentWire,
  PlaceStartingForces,
  PlayEventCard,
  ResolveDrawnEventCard,
  Retreat,
  UseSpecializedStrategy,
} from '../model/commands.js'
import type { CardId, EventCardId, MapEntry, UnitId } from '../model/ids.js'
import { idKey } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { findFrame, unitArea } from '../model/view.js'
import type { CatalogIndex } from '../catalogIndex.js'
import { labelCard } from '../format/idLabels.js'
import { resolvedCardsOf } from './resolutionEditor.js'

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

/**
 * `UseSpecializedStrategy.cards` (doc 03 §2.2) — the same `cardSet` editable aspect as
 * `DiscardCombatCards`, but a different source: Specialized Strategy recovers up to `maxCards`
 * combat cards from the player's own **discard pile or combat-card draw pile**, never from his
 * hand. A sibling builder rather than a parameter on {@link cardSetChoices}, so neither can drift
 * into meaning "some set of cards, from somewhere".
 *
 * Redaction: `discardPile` is public (face-up), `combatCardDrawPile` is owner-only — the wire
 * already encodes that by shipping it populated in your own view and **empty** in everyone
 * else's. This branches on that emptiness and never compares the viewer to the owner, so it
 * cannot leak whatever the server chose to withhold. Each row is labeled with its source, so a
 * player recovering from the draw pile can see he is looking at his own hidden information.
 */
export function recoverableCardChoices(
  view: PlayerView,
  preselected: readonly CardId[],
  catalog?: CatalogIndex,
): CardChoice[] {
  const own = view.state.players.find((p) => p.key === view.player)?.value
  const chosen = new Set(preselected)
  const rows: CardChoice[] = []
  for (const id of own?.discardPile ?? []) {
    rows.push({ value: id, label: `${labelCard(id, catalog)} · discard`, checked: chosen.has(id) })
  }
  for (const id of own?.combatCardDrawPile ?? []) {
    rows.push({ value: id, label: `${labelCard(id, catalog)} · draw pile`, checked: chosen.has(id) })
  }
  return rows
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
    .filter((u) => {
      if (u.id.owner !== view.player) return false
      const area = unitArea(u)
      return area?.planet === battle.planet && area.areaIndex === battle.areaIndex
    })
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

/**
 * `GAL-BW-145`: where the viewer's starting-unit roster actually comes from.
 *
 * Base game — his Faction Sheet (`GAL-BG-140`). **Brood War — his own chosen Stage I Leadership
 * card** (`LEAD-BW-060`): a Brood War Faction Sheet carries a structurally EMPTY `startingUnits`,
 * because the roster moved onto the card. This mirrors the engine's own single resolver,
 * `SetupQuery.startingRosterFor`, which both `SetupDecider` and `LegalCommandGenerator` read — the
 * offering and the ruling agree there, and this is the client's copy of the same rule.
 *
 * Reading the sheet unconditionally, as this used to, is not a harmless approximation under Brood
 * War: it is a DIFFERENT ROSTER, of a different length. Reported live — an Overmind player holding
 * *Endless Hunger* (1 Zergling + 2 Hydralisk) was shown the base sheet's five units (4 Zergling +
 * 1 Hydralisk) and could place only three of them. `PlaceStartingForces.unitAreaIndexes` is
 * index-aligned to the roster and sized by it, so every legal candidate had three entries: roster
 * rows 3 and 4 matched no candidate, never highlighted an area, and could not be placed at all.
 *
 * Returns `[]` — never a guess — when there is no catalog, no player entry, or Brood War is on with
 * no Stage I card on record. The last is unreachable in a real game (`SET-BW-075` commits every
 * seat's choice before `PLACE_STARTING_FORCES` can open, and the cards are revealed by then, so a
 * player's own `chosenLeadershipCards` carries it), but a listing must not invent a roster for a
 * view it cannot read.
 */
export function startingUnitRoster(view: PlayerView, catalog?: CatalogIndex): string[] {
  const player = view.state.players.find((p) => p.key === view.player)?.value
  if (!player || !catalog) return []
  if (!view.state.ruleset.broodWar) return catalog.startingUnits(player.faction)
  const stageI = player.chosenLeadershipCards.find((id) => id.stage === 'I')
  return stageI ? (catalog.leadershipCard(stageI)?.startingUnits ?? []) : []
}

/** One row per the viewer's starting roster ({@link startingUnitRoster} — the Faction Sheet's, or
 *  under Brood War his chosen Stage I Leadership card's), index-aligned to `cmd.unitAreaIndexes`. */
export function startingForcesRows(cmd: PlaceStartingForces, view: PlayerView, catalog?: CatalogIndex): StartingForcesRow[] {
  return startingUnitRoster(view, catalog).map((unitDef, index) => ({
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

export function withCards<T extends DiscardCombatCards | UseSpecializedStrategy>(cmd: T, cards: CardId[]): T {
  return { ...cmd, cards }
}

/**
 * Return a copy of `cmd` with `card`'s resolution set (or removed, when `resolution` is
 * `undefined`). `resolutions` is a wire map — `MapEntry[]` — and must always be present, `[]`
 * when empty; the server's strict decoder rejects a missing field.
 *
 * Generic over both resolution-bearing commands (rulesEngine cf028d6 added the second):
 * `PlayEventCard`, whose `cards` is a batch, and `ResolveDrawnEventCard`, whose `card` is the one
 * Accelerated Progress drew. The sort key comes from {@link resolvedCardsOf} so neither shape is
 * special-cased here; for the single-card shape the sort is a no-op.
 */
export function withResolution<T extends PlayEventCard | ResolveDrawnEventCard>(
  cmd: T,
  card: EventCardId,
  resolution: EventCardResolution | undefined,
): T {
  const rest: MapEntry<EventCardId, EventCardResolution>[] = (cmd.resolutions ?? []).filter((e) => e.key !== card)
  if (resolution === undefined) return { ...cmd, resolutions: rest }
  // Keep the command's own card order so a two-card command's map reads the way its menu label does.
  const order = resolvedCardsOf(cmd)
  const next = [...rest, { key: card, value: resolution }]
  next.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  return { ...cmd, resolutions: next }
}

export function withRetreatUnits(cmd: Retreat, units: UnitId[]): Retreat {
  return { ...cmd, units }
}
