// Pure editor helpers for the non-enumerated degrees of freedom the TUI drives directly:
// combat-card discard sets, retreat unit lists, and starting-forces area assignment
// (docs/agents/tasks/implementation.md §7.4.2-4). No prompting/IO here — just the data shaping.

import type {
  Command,
  DiscardCombatCards,
  EventCardResolution,
  MoveUnitsFromLeadershipCard,
  PaymentWire,
  PlaceStartingForces,
  PlayEventCard,
  ResolveDrawnEventCard,
  Retreat,
  UndepleteResourceCards,
  UseConclaveFleetReaction,
  UseSpecializedStrategy,
  UseWarpGateRelocation,
} from '../model/commands.js'
import type { AreaResourceCardId, CardId, EventCardId, MapEntry, UnitId } from '../model/ids.js'
import { idKey } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { scenarioOf } from '../model/scenarios.js'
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

/** Every command carrying the `unitList` editable aspect. */
export type UnitListCommand = Retreat | MoveUnitsFromLeadershipCard | UseConclaveFleetReaction | UseWarpGateRelocation

/**
 * Checkbox list for any `unitList` command. Retreat draws from the open battle's area
 * ({@link retreatUnitChoices}). The other three move a set the engine already offers whole — its
 * canonical candidate is "every eligible unit together" (units held on a Covert Operations /
 * Conclave Fleet card, or sharing the Warp Gate's area) — so their choices are exactly the
 * command's own units, all ticked, and the editor only narrows that set. Reading the battle area
 * for them listed nothing outside a battle.
 */
export function unitListChoices(view: PlayerView, cmd: UnitListCommand, catalog?: CatalogIndex): UnitChoice[] {
  if (cmd['@type'] === 'Retreat') return retreatUnitChoices(view, cmd.units, catalog)
  return cmd.units.map((u) => ({
    value: u,
    label: catalog ? `${catalog.unitName(u.type)} #${u.index}` : `${u.type} #${u.index}`,
    checked: true,
  }))
}

/** What the `unitList` editor's prompt and tally call the action, per command. */
export function unitListVerb(cmd: UnitListCommand): string {
  switch (cmd['@type']) {
    case 'Retreat':
      return 'retreat'
    case 'UseWarpGateRelocation':
      return 'warp'
    case 'MoveUnitsFromLeadershipCard':
    case 'UseConclaveFleetReaction':
      return 'move'
  }
}

/** Return a copy of any `unitList` command with its unit set replaced. */
export function withUnits<T extends UnitListCommand>(cmd: T, units: UnitId[]): T {
  return { ...cmd, units }
}

export interface ResourceCardChoice {
  value: AreaResourceCardId
  label: string
  checked: boolean
}

/**
 * `UndepleteResourceCards.cards` (Riches Of Aiur) — checkbox list of the viewer's own area
 * Resource cards that are currently partially depleted, the only ones the engine will un-deplete.
 * Preselected from `preselected` (the collapsed leaf's canonical set) by planet + area.
 */
export function undepleteResourceCardChoices(
  view: PlayerView,
  preselected: readonly AreaResourceCardId[],
  catalog?: CatalogIndex,
): ResourceCardChoice[] {
  const key = (a: { planet: string; areaIndex: number }) => `${a.planet}/${a.areaIndex}`
  const chosen = new Set(preselected.map(key))
  const depletion = new Map(view.state.planets.map((e) => [e.key, e.value.depletion]))
  return view.state.resourceCards
    .filter((e) => e.value.owner === view.player)
    .map((e) => e.key)
    .filter((a) => depletion.get(a.planet)?.[a.areaIndex] === 'PARTIALLY_DEPLETED')
    .map((a) => ({
      value: a,
      label: `${catalog ? catalog.planetName(a.planet) : a.planet} area ${a.areaIndex}`,
      checked: chosen.has(key(a)),
    }))
}

/**
 * The viewer's per-Regrouping un-deplete cap, read off the catalog effect of whichever of his
 * chosen Leadership cards grants it (the engine's own lookup); `undefined` without a catalog or
 * such a card. Display only — the server's `IllegalUndepleteChoice` stays the authority.
 */
export function undepleteCap(view: PlayerView, catalog?: CatalogIndex): number | undefined {
  const own = view.state.players.find((p) => p.key === view.player)?.value
  for (const id of own?.chosenLeadershipCards ?? []) {
    const effect = catalog
      ?.leadershipCard(id)
      ?.effects.find((e) => e.kind === 'UndepletesResourceCardsAtRegroupingEndAndImmuneToOpponentsDepletion')
    if (typeof effect?.maxCardsPerRegroupingPhase === 'number') return effect.maxCardsPerRegroupingPhase
  }
  return undefined
}

/** Return a copy of `cmd` with its un-deplete set replaced; the empty set is the decline. */
export function withUndepleteCards(cmd: UndepleteResourceCards, cards: AreaResourceCardId[]): UndepleteResourceCards {
  return { ...cmd, cards }
}

export interface StartingForcesRow {
  unitDef: string
  label: string
  areaIndex: number
  /** A scenario's hero, standing on his token. */
  hero?: boolean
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
  // A scenario prints its forces and has no Leadership cards; they come one planet at a time.
  const listed = scenarioOf(view) && findFrame(view, 'SetupFrame')?.pendingStartingForces?.[0]
  if (listed) return listed.player === view.player ? listed.force.units : []
  const player = view.state.players.find((p) => p.key === view.player)?.value
  if (!player || !catalog) return []
  if (!view.state.ruleset.broodWar) return catalog.startingUnits(player.faction)
  const stageI = player.chosenLeadershipCards.find((id) => id.stage === 'I')
  return stageI ? (catalog.leadershipCard(stageI)?.startingUnits ?? []) : []
}

/** One row per the viewer's starting roster ({@link startingUnitRoster} — the Faction Sheet's, or
 *  under Brood War his chosen Stage I Leadership card's), index-aligned to `cmd.unitAreaIndexes`. */
export function startingForcesRows(cmd: PlaceStartingForces, view: PlayerView, catalog?: CatalogIndex): StartingForcesRow[] {
  const force = scenarioOf(view) && findFrame(view, 'SetupFrame')?.pendingStartingForces?.[0]?.force
  const roster = startingUnitRoster(view, catalog)
  return roster.map((unitDef, index) => {
    const hero = force?.hero && index === roster.length - 1 ? force.hero : undefined
    const unit = catalog ? catalog.unitName(unitDef) : unitDef
    return {
      unitDef,
      label: hero ? (catalog?.leadershipCard(hero)?.printedName ?? unit) : unit,
      areaIndex: cmd.unitAreaIndexes[index] ?? 0,
      ...(hero ? { hero: true } : {}),
    }
  })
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
  // A card another card executes (The End Draws Near, Informant) is not in that list: after them.
  const rank = (card: EventCardId) => (order.includes(card) ? order.indexOf(card) : order.length)
  next.sort((a, b) => rank(a.key) - rank(b.key))
  return { ...cmd, resolutions: next }
}

export function withRetreatUnits(cmd: Retreat, units: UnitId[]): Retreat {
  return { ...cmd, units }
}
