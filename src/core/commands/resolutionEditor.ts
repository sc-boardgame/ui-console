// Pure editor model for `PlayEventCard.resolutions` — the 13 `EventCardResolution` wire variants
// M11.3–M11.6 introduced (docs/agents/tasks/iteration5/03-event-card-effects.md §6). Sibling of
// paymentEditor.ts / setEditors.ts: no prompting, no React, no I/O. The two frontends (TUI
// prompts, React components) drive it.
//
// Two inputs, exactly as doc 03 §6 specifies:
//   1. the catalog's typed effect (`EventCardDef.effects`) — WHICH editor shape the card needs and
//      its printed bounds (`maxAreas`, `maxUnits`, `transportRouteCount`, …);
//   2. the offered candidates — the `EventCardResolution`s the engine actually enumerated for this
//      card, which supply the legal option sets without any client-side rulebook.
//
// Three rules, non-negotiable:
//   * **No legality decisions.** This module PRESENTS what the candidates and the catalog say. It
//     never computes whether an area is friendly, whether a level may be skipped, or whether a
//     payment covers a cost. The server's `IllegalEventCardResolution` is the authority.
//   * **Candidate-seeded, deviation allowed** (doc 03 §7.1) — exactly `payment`'s contract.
//     `seedSelection` starts the user on an offered candidate; every option list also accepts a
//     value that was never offered, so a deliberately-illegal resolution can still be submitted
//     and its rejection rendered.
//   * **Never silently truncate** (doc 03 §7.2). `LegalCommandGenerator.relocateUnitsChoices`
//     alone enumerates every unit subset × every friendly-or-empty area in the galaxy — thousands
//     of candidates on a mid-game board. Long option lists are capped at {@link
//     RESOLUTION_LIST_CAP} and ALWAYS carry {@link capNoticeLine}'s "showing 200 of 3,412 offered
//     placements — any legal value may be entered directly". A truncated list that looks complete
//     is worse than a big list.

import type { EventCardResolution, LeadershipCardPlacement, PaymentWire, Upgrade } from '../model/commands.js'
import type {
  AreaResourceCardId,
  EventCardId,
  LeadershipCardId,
  PlanetId,
  PlayerId,
  RouteId,
  TransportId,
  UnitId,
} from '../model/ids.js'
import { idKey, mapGet } from '../model/ids.js'
import type { PlayerView } from '../model/view.js'
import { unitArea } from '../model/view.js'
import { FACTION_RACE } from '../model/enums.js'
import type { ResourceType } from '../model/enums.js'
import type { CatalogIndex } from '../catalogIndex.js'
import type { Cost, EventCardDefJson, EventCardEffectJson, EventCardEffectKind } from '../model/catalog.js'
import { labelCost, labelLeadershipCard, labelRoute, labelUnit } from '../format/idLabels.js'
import { groupThousands } from '../format/numbers.js'
import { destroyedLabel, labelEventCardForViewer } from './labels.js'
import {
  costHintLine,
  discountPayment,
  grantedPurchaseDiscount,
  playerTechnologyDeck,
  technologyCostFor,
} from './paymentEditor.js'
import type { GrantedDiscount } from './paymentEditor.js'

/** How many entries an editor lists before it starts saying "showing N of M" (doc 03 §7.2.2). */
export const RESOLUTION_LIST_CAP = 200

// ── option lists ─────────────────────────────────────────────────────────────

/**
 * A capped list of offered options. `items.length < total` means the tail was withheld for
 * readability, never because it was judged unreasonable — {@link capNoticeLine} says so out loud
 * and the frontend must keep free entry available.
 */
export interface OptionList<T> {
  items: T[]
  /** How many distinct options the candidates actually offered. */
  total: number
  /** Plural noun for the cap line — "placements", "areas", "routes", … */
  noun: string
}

function cappedList<T>(items: T[], noun: string): OptionList<T> {
  return { items: items.slice(0, RESOLUTION_LIST_CAP), total: items.length, noun }
}

/**
 * `showing 200 of 3,412 offered placements — any legal value may be entered directly`, or
 * `undefined` when nothing was withheld. The wording is deliberate: it states the withheld count
 * AND the escape hatch, so a capped list can never read as a complete one.
 */
export function capNoticeLine(list: OptionList<unknown>): string | undefined {
  if (list.items.length >= list.total) return undefined
  return `showing ${groupThousands(list.items.length)} of ${groupThousands(list.total)} offered ${list.noun} — any legal value may be entered directly`
}

// ── choice rows ──────────────────────────────────────────────────────────────

export interface AreaChoice {
  planet: PlanetId
  areaIndex: number
  /** Only for a unit gift: your own units it takes the place of there. */
  destroyed?: UnitId[]
  label: string
}

/** A depletable/undepletable resource area — carries the full `AreaResourceCardId` the wire wants. */
export interface ResourceAreaChoice {
  id: AreaResourceCardId
  label: string
}

export interface RouteChoice {
  id: RouteId
  label: string
}

export interface RouteEndChoice {
  route: RouteId
  majorEnd: boolean
  label: string
}

export interface TransportChoice {
  id: TransportId
  label: string
}

export interface UnitRowChoice {
  id: UnitId
  label: string
}

/** One printed OR-branch of a unit gift (`UnitGiftOption`), by its index in `effect.options`. */
export interface UnitGiftChoice {
  index: number
  label: string
}

export interface UpgradeChoice {
  upgrade: Upgrade
  /**
   * The payment editor's seed: the engine's own canonical payment for this upgrade, reduced by
   * one resource when the funding card grants a discount and that canonical payment was still at
   * full price — see {@link discountPayment}, which never over-subtracts.
   */
  payment: PaymentWire
  /** The upgrade's printed cost, for the "need N" hint — `undefined` on a catalog miss. */
  cost?: Cost
  label: string
}

export interface TechChoice {
  techName: string
  /** See {@link UpgradeChoice.payment} — the same discount-aware seed. */
  payment: PaymentWire
  /** The technology design's printed cost, for the "need N" hint — `undefined` on a catalog miss. */
  cost?: Cost
  label: string
}

/** An Event card named as a target/branch. Always labeled through {@link labelEventCardForViewer}. */
export interface EventCardChoice {
  id: EventCardId
  label: string
}

// ── the model ────────────────────────────────────────────────────────────────

/**
 * 15 model kinds for the 16 wire variants: `endDrawsNear` covers both `GainConquestPointChoice`
 * and `ExecuteAnotherEventCardChoice` — one card, two branches, one form.
 */
export type ResolutionModel =
  | { kind: 'gainUnits'; options: OptionList<UnitGiftChoice>; destinations: OptionList<AreaChoice> }
  | { kind: 'gainTransports'; count: number; routes: OptionList<RouteChoice> }
  | { kind: 'depleteAreas'; max: number; optional: boolean; areas: OptionList<ResourceAreaChoice> }
  | { kind: 'undepleteArea'; areas: OptionList<ResourceAreaChoice> }
  | {
      kind: 'relocateTransports'
      max: number
      transports: OptionList<TransportChoice>
      routes: OptionList<RouteChoice>
    }
  | { kind: 'chooseRoute'; routes: OptionList<RouteChoice> }
  | { kind: 'swapZAxis'; ends: OptionList<RouteEndChoice> }
  | { kind: 'relocateUnits'; max: number; units: OptionList<UnitRowChoice>; destinations: OptionList<AreaChoice> }
  | {
      kind: 'purchaseBuildingOrModule'
      free: boolean
      /** The discount the funding card's own typed effect grants this purchase (M11.5). */
      discount: GrantedDiscount
      upgrades: OptionList<UpgradeChoice>
    }
  | {
      kind: 'purchaseTechnology'
      free: boolean
      /** The discount the funding card's own typed effect grants this purchase (M11.5). */
      discount: GrantedDiscount
      addOneToHandAllowed: boolean
      techs: OptionList<TechChoice>
    }
  | { kind: 'chooseOpponentsEventCard'; cards: OptionList<EventCardChoice> }
  | {
      kind: 'endDrawsNear'
      conquestPoints: number
      /**
       * Other revealed cards this card may execute that need NO resolution of their own — the
       * only ones the console can compose end to end this iteration (doc 03 §7.4, recorded as a
       * known limitation in docs/design/05-command-layer.md).
       */
      executable: OptionList<EventCardChoice>
      /**
       * The rest: cards that would need a nested resolution editor. Listed by name so the user
       * knows they exist, but the console cannot build their inner resolution — it points at the
       * prepared candidates the engine already enumerated instead.
       */
      needingResolution: EventCardChoice[]
    }
  | {
      /** BW11 Encrypted Data Chip / Xel'Naga Artifact: at most four complete answers (token type ×
       *  take-or-decline the technology), so it is a pick, offered as the engine enumerated it. */
      kind: 'tokensAndTechnology'
      /** The printed free technology for the viewer's race, when the catalog can say. */
      technology: string | undefined
      options: OptionList<TokensAndTechnologyChoice>
    }
  /** BW11 Fortified Position: one friendly area for the Defend order — a pick. */
  | { kind: 'defendOrder'; areas: OptionList<AreaChoice> }
  /**
   * BW11 Inspiring Leadership: which unused Stage II card to execute, then the board placements its
   * effect makes. A form, not a pick: the engine crosses each card with every placement set (every
   * area × destroy target for a hero, every k-subset of eligible areas for Tactical Mastery's
   * tokens), so the flat candidate list is a cross product.
   */
  | { kind: 'executeLeadershipCard'; cards: OptionList<UnusedLeadershipCardChoice> }
  | { kind: 'none' }

/**
 * One unused Stage II card Inspiring Leadership may execute, with what its placements draw from —
 * all read off the engine's own candidates for that card.
 */
export interface UnusedLeadershipCardChoice {
  card: LeadershipCardId
  label: string
  /**
   * How many placements the card's effect takes: 1 for a hero or Cerebrate Doggath, the owed token
   * count for Tactical Mastery, 0 otherwise — or when there is nowhere legal to put it.
   */
  placementCount: number
  /** What the placements are for, from the catalog's effect kind — `undefined` when unknown. */
  placementNoun: string | undefined
  /** Every area any offered placement names. */
  areas: OptionList<AreaChoice>
  /**
   * The own figures a hero placement may destroy (`HERO-BW-050`) — non-empty only when no unbuilt
   * figure is left, which is exactly when every offered placement names one.
   */
  figures: OptionList<UnitRowChoice>
}

/** One complete `ReceiveResourceTokensAndFreeTechnologyChoice` answer. */
export interface TokensAndTechnologyChoice {
  chosenTokenType: ResourceType | null
  takeTechnology: boolean
  label: string
}

// ── selections (what the frontend collects) ──────────────────────────────────

export type ResolutionSelection =
  | { kind: 'gainUnits'; optionIndex: number; planet: PlanetId; areaIndex: number; destroyed?: UnitId[] }
  | { kind: 'gainTransports'; routes: RouteId[] }
  | { kind: 'depleteAreas'; areas: AreaResourceCardId[] }
  | { kind: 'undepleteArea'; area: AreaResourceCardId | null }
  | { kind: 'relocateTransports'; moves: { transport: TransportId; route: RouteId }[] }
  | { kind: 'chooseRoute'; route: RouteId }
  | {
      kind: 'swapZAxis'
      routeA: RouteId
      routeAMajorEnd: boolean
      routeB: RouteId
      routeBMajorEnd: boolean
    }
  | { kind: 'relocateUnits'; units: UnitId[]; planet: PlanetId; areaIndex: number }
  | { kind: 'purchaseBuildingOrModule'; upgrade: Upgrade; payment: PaymentWire }
  | { kind: 'purchaseTechnology'; techName: string; payment: PaymentWire; addOneToHand: boolean }
  | { kind: 'chooseOpponentsEventCard'; card: EventCardId }
  | { kind: 'endDrawsNear'; executeCard: EventCardId | null }
  | { kind: 'tokensAndTechnology'; chosenTokenType: ResourceType | null; takeTechnology: boolean }
  | { kind: 'defendOrder'; planet: PlanetId; areaIndex: number }
  | { kind: 'executeLeadershipCard'; card: LeadershipCardId; placements: LeadershipCardPlacement[] }

/**
 * A selection → its exact wire `EventCardResolution`. Deliberately total and mechanical: the
 * two shapes easiest to get subtly wrong are pinned by tests — `UndepleteAreaChoice.area` is
 * present-but-`null` when declined (never omitted, the codec's Optional convention) and
 * `GainConquestPointChoice` is a no-fields object.
 */
export function toResolution(model: ResolutionModel, selection: ResolutionSelection): EventCardResolution {
  if (model.kind !== selection.kind) {
    throw new Error(`toResolution: selection '${selection.kind}' does not match model '${model.kind}'`)
  }
  switch (selection.kind) {
    case 'gainUnits':
      return {
        '@kind': 'GainUnitsChoice',
        optionIndex: selection.optionIndex,
        planet: selection.planet,
        areaIndex: selection.areaIndex,
        ...(selection.destroyed?.length ? { destroyed: selection.destroyed } : {}),
      }
    case 'gainTransports':
      return { '@kind': 'GainTransportsChoice', routes: selection.routes }
    case 'depleteAreas':
      return { '@kind': 'DepleteAreasChoice', areas: selection.areas }
    case 'undepleteArea':
      // `Optional<AreaResourceCardId>` → value-or-null, ALWAYS present.
      return { '@kind': 'UndepleteAreaChoice', area: selection.area }
    case 'relocateTransports':
      return {
        '@kind': 'RelocateTransportsChoice',
        moves: selection.moves.map((m) => ({ key: m.transport, value: m.route })),
      }
    case 'chooseRoute':
      return { '@kind': 'ChooseRouteChoice', route: selection.route }
    case 'swapZAxis':
      return {
        '@kind': 'SwapZAxisRouteEndpointsChoice',
        routeA: selection.routeA,
        routeAMajorEnd: selection.routeAMajorEnd,
        routeB: selection.routeB,
        routeBMajorEnd: selection.routeBMajorEnd,
      }
    case 'relocateUnits':
      return {
        '@kind': 'RelocateUnitsChoice',
        units: selection.units,
        planet: selection.planet,
        areaIndex: selection.areaIndex,
      }
    case 'purchaseBuildingOrModule':
      return {
        '@kind': 'PurchaseBuildingOrModuleChoice',
        upgrade: selection.upgrade,
        payment: selection.payment,
      }
    case 'purchaseTechnology':
      return {
        '@kind': 'PurchaseTechnologyChoice',
        techName: selection.techName,
        payment: selection.payment,
        addOneToHand: selection.addOneToHand,
      }
    case 'chooseOpponentsEventCard':
      return { '@kind': 'ChooseOpponentsEventCardChoice', card: selection.card }
    case 'endDrawsNear':
      // The conquest-point branch is a no-fields object — not `{card: null}`.
      return selection.executeCard === null
        ? { '@kind': 'GainConquestPointChoice' }
        : { '@kind': 'ExecuteAnotherEventCardChoice', card: selection.executeCard }
    case 'tokensAndTechnology':
      return {
        '@kind': 'ReceiveResourceTokensAndFreeTechnologyChoice',
        chosenTokenType: selection.chosenTokenType,
        takeTechnology: selection.takeTechnology,
      }
    case 'defendOrder':
      return { '@kind': 'DefendOrderChoice', planet: selection.planet, areaIndex: selection.areaIndex }
    case 'executeLeadershipCard':
      // `destroyedForFigure` is value-or-null, ALWAYS present — the codec's Optional convention.
      return {
        '@kind': 'ExecuteLeadershipCardChoice',
        card: selection.card,
        placements: selection.placements.map((p) => ({
          planet: p.planet,
          areaIndex: p.areaIndex,
          destroyedForFigure: p.destroyedForFigure ?? null,
        })),
      }
  }
}

/** The inverse of {@link toResolution} for one offered candidate — the editor's seed (§7.1). */
export function selectionFrom(candidate: EventCardResolution): ResolutionSelection {
  switch (candidate['@kind']) {
    case 'GainUnitsChoice':
      return {
        kind: 'gainUnits',
        optionIndex: candidate.optionIndex,
        planet: candidate.planet,
        areaIndex: candidate.areaIndex,
        ...(candidate.destroyed?.length ? { destroyed: candidate.destroyed } : {}),
      }
    case 'GainTransportsChoice':
      return { kind: 'gainTransports', routes: [...candidate.routes] }
    case 'DepleteAreasChoice':
      return { kind: 'depleteAreas', areas: [...candidate.areas] }
    case 'UndepleteAreaChoice':
      return { kind: 'undepleteArea', area: candidate.area }
    case 'RelocateTransportsChoice':
      return {
        kind: 'relocateTransports',
        moves: candidate.moves.map((m) => ({ transport: m.key, route: m.value })),
      }
    case 'ChooseRouteChoice':
      return { kind: 'chooseRoute', route: candidate.route }
    case 'SwapZAxisRouteEndpointsChoice':
      return {
        kind: 'swapZAxis',
        routeA: candidate.routeA,
        routeAMajorEnd: candidate.routeAMajorEnd,
        routeB: candidate.routeB,
        routeBMajorEnd: candidate.routeBMajorEnd,
      }
    case 'RelocateUnitsChoice':
      return {
        kind: 'relocateUnits',
        units: [...candidate.units],
        planet: candidate.planet,
        areaIndex: candidate.areaIndex,
      }
    case 'PurchaseBuildingOrModuleChoice':
      return { kind: 'purchaseBuildingOrModule', upgrade: candidate.upgrade, payment: candidate.payment }
    case 'PurchaseTechnologyChoice':
      return {
        kind: 'purchaseTechnology',
        techName: candidate.techName,
        payment: candidate.payment,
        addOneToHand: candidate.addOneToHand,
      }
    case 'ChooseOpponentsEventCardChoice':
      return { kind: 'chooseOpponentsEventCard', card: candidate.card }
    case 'GainConquestPointChoice':
      return { kind: 'endDrawsNear', executeCard: null }
    case 'ExecuteAnotherEventCardChoice':
      return { kind: 'endDrawsNear', executeCard: candidate.card }
    case 'ReceiveResourceTokensAndFreeTechnologyChoice':
      return {
        kind: 'tokensAndTechnology',
        // `?? null`: the codec's Optional convention is present-but-null, but tolerate absence.
        chosenTokenType: candidate.chosenTokenType ?? null,
        takeTechnology: candidate.takeTechnology,
      }
    case 'DefendOrderChoice':
      return { kind: 'defendOrder', planet: candidate.planet, areaIndex: candidate.areaIndex }
    case 'ExecuteLeadershipCardChoice':
      return {
        kind: 'executeLeadershipCard',
        card: candidate.card,
        placements: candidate.placements.map((p) => ({
          planet: p.planet,
          areaIndex: p.areaIndex,
          destroyedForFigure: p.destroyedForFigure ?? null,
        })),
      }
  }
}

/** The first candidate matching `model`'s kind, as a seed selection — `undefined` if none fits. */
export function seedSelection(
  model: ResolutionModel,
  candidates: readonly EventCardResolution[],
): ResolutionSelection | undefined {
  for (const c of candidates) {
    const selection = selectionFrom(c)
    if (selection.kind === model.kind) return selection
  }
  return undefined
}

// ── candidate plumbing ───────────────────────────────────────────────────────

/** Stable, order-insensitive key for a `PlayEventCard.cards` list — `"12"`, `"12+37"` (doc 03 §5.2). */
export function cardsGroupKey(cards: readonly EventCardId[]): string {
  return [...cards].sort((a, b) => a - b).join('+')
}

/** The loose shape both resolution-bearing commands share on the wire. */
export interface ResolutionBearingCommand {
  '@type': string
  cards?: readonly EventCardId[]
  card?: EventCardId
  resolutions?: readonly { key: EventCardId; value: EventCardResolution }[]
}

/**
 * The Event cards a resolution-bearing command addresses, as a list, whichever of the two shapes
 * it is: `PlayEventCard.cards` (a batch — Versatile Strategy can raise the per-turn execution
 * limit above one) or `ResolveDrawnEventCard.card` (always exactly one, rulesEngine cf028d6).
 * Every place that used to read `.cards` directly goes through this, so the second shape can
 * never be handled in three places and missed in a fourth.
 */
/**
 * The area index a unit currently stands in, from the view — `undefined` when the view is absent
 * or (Brood War) the unit is held off-board on a Leadership card, in which case no area suffix is
 * the honest label.
 */
function viewUnitAreaIndex(id: UnitId, view: PlayerView | undefined): number | undefined {
  const unit = mapGet(view?.state.units, id)
  return unit ? unitArea(unit)?.areaIndex : undefined
}

export function resolvedCardsOf(command: ResolutionBearingCommand): readonly EventCardId[] {
  if (command['@type'] === 'PlayEventCard') return command.cards ?? []
  if (command['@type'] === 'ResolveDrawnEventCard') return command.card != null ? [command.card] : []
  return []
}

/**
 * Every distinct `EventCardResolution` the offered `PlayEventCard`/`ResolveDrawnEventCard`
 * commands carry for `card`, among the candidates of the same `@type` whose own card list
 * matches `cards`. This is doc 03 §7.2.1's "fetch candidates only when the leaf is opened":
 * grouping.ts never calls it, the editor does, once.
 *
 * `type` is matched too, not just the card list: after rulesEngine cf028d6 the same Event card
 * can legitimately appear under BOTH `@type`s (played from hand, or finishing an Accelerated
 * Progress draw), and their candidate resolutions are different offers that must not merge.
 */
export function candidateResolutionsFor(
  // Deliberately only `'@type'` here, so a whole `Command[]` (the legal-command list, as the
  // editor has it) is assignable. Narrowing to `ResolutionBearingCommand` would collide with
  // sibling variants that print an unrelated `card` — `PlaceStandardCard.card` is a `CardId`,
  // not an `EventCardId` — so the cast happens after the `@type` check, not before it.
  commands: readonly { '@type': string }[],
  cards: readonly EventCardId[],
  card: EventCardId,
  type: string = 'PlayEventCard',
): EventCardResolution[] {
  const wanted = cardsGroupKey(cards)
  const seen = new Set<string>()
  const out: EventCardResolution[] = []
  for (const candidate of commands) {
    if (candidate['@type'] !== type) continue
    const command = candidate as ResolutionBearingCommand
    const own = resolvedCardsOf(command)
    if (own.length === 0) continue
    if (cardsGroupKey(own) !== wanted) continue
    for (const entry of command.resolutions ?? []) {
      if (entry.key !== card) continue
      const key = idKey(entry.value)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(entry.value)
    }
  }
  return out
}

/**
 * The Event card a resolution makes its own card execute in turn, if any — The End Draws Near's
 * `ExecuteAnotherEventCardChoice`, or Informant's `ChooseOpponentsEventCardChoice` (Saboteur shares
 * that resolution kind but only discards, so the owning card's design decides). The engine
 * enumerates the executed card's own resolution into the same `resolutions` map
 * (`LegalCommandGenerator.recursiveEventCardResolutions`), so the editor has to resolve it too.
 */
export function executedCardOf(
  def: EventCardDefJson | undefined,
  resolution: EventCardResolution | undefined,
): EventCardId | undefined {
  if (!resolution) return undefined
  if (resolution['@kind'] === 'ExecuteAnotherEventCardChoice') return resolution.card
  if (
    resolution['@kind'] === 'ChooseOpponentsEventCardChoice' &&
    (def?.effects ?? []).some((e) => e.kind === 'StealsAndExecutesOpponentsEventCard')
  ) {
    return resolution.card
  }
  return undefined
}

/** Whether this design can execute another Event card whose own resolution then rides along. */
export function executesAnotherCard(def: EventCardDefJson | undefined): boolean {
  return (def?.effects ?? []).some(
    (e) => e.kind === 'OffersConquestPointOrExecutesAnotherEventCard' || e.kind === 'StealsAndExecutesOpponentsEventCard',
  )
}

/** One card the resolution editor must still answer, with what the engine offered for it. */
export interface ResolutionStepInfo {
  card: EventCardId
  /** The card that executes this one, when it is not one of the command's own cards. */
  executedBy?: EventCardId
  candidates: EventCardResolution[]
  models: ResolutionModel[]
}

/**
 * The cards the editor walks for `cmd`, in order: the command's own cards, then every card one of
 * the answers in `done` executes in turn (The End Draws Near, Informant). Only `done` cards'
 * current resolutions are followed — an untouched representative resolution never pulls a card in.
 */
function resolutionQueue(
  cmd: ResolutionBearingCommand,
  done: readonly EventCardId[],
  catalog: CatalogIndex | undefined,
): { card: EventCardId; executedBy?: EventCardId }[] {
  const queue: { card: EventCardId; executedBy?: EventCardId }[] = resolvedCardsOf(cmd).map((card) => ({ card }))
  for (let i = 0; i < queue.length; i++) {
    const { card } = queue[i]!
    if (!done.includes(card)) continue
    const resolution = cmd.resolutions?.find((e) => e.key === card)?.value
    const executed = executedCardOf(catalog?.eventCardDef(card), resolution)
    if (executed !== undefined && !queue.some((q) => q.card === executed)) queue.push({ card: executed, executedBy: card })
  }
  return queue
}

/**
 * The candidates for a card another card executes: only those offered together with the answer
 * already given for the executing card, so Surprise Assault's units are the ones offered when The
 * End Draws Near executes Surprise Assault. Falls back to every offer for that card when the
 * executing card's answer deviated from what the engine enumerated.
 */
function nestedCandidates(
  commands: readonly { '@type': string }[],
  cmd: ResolutionBearingCommand,
  parent: EventCardId,
  card: EventCardId,
): EventCardResolution[] {
  const wanted = cardsGroupKey(resolvedCardsOf(cmd))
  const parentAnswer = cmd.resolutions?.find((e) => e.key === parent)?.value
  const parentKey = parentAnswer === undefined ? undefined : idKey(parentAnswer)
  const matching: EventCardResolution[] = []
  const all: EventCardResolution[] = []
  const seenMatching = new Set<string>()
  const seenAll = new Set<string>()
  for (const candidate of commands) {
    if (candidate['@type'] !== cmd['@type']) continue
    const command = candidate as ResolutionBearingCommand
    if (cardsGroupKey(resolvedCardsOf(command)) !== wanted) continue
    const entry = command.resolutions?.find((e) => e.key === card)
    if (!entry) continue
    const key = idKey(entry.value)
    if (!seenAll.has(key)) {
      seenAll.add(key)
      all.push(entry.value)
    }
    const parentEntry = command.resolutions?.find((e) => e.key === parent)
    if (parentKey !== undefined && parentEntry && idKey(parentEntry.value) === parentKey && !seenMatching.has(key)) {
      seenMatching.add(key)
      matching.push(entry.value)
    }
  }
  return matching.length > 0 ? matching : all
}

/** Several "The End Draws Near" played together give one benefit, so only one of them is resolved. */
function anotherGivesTheBenefit(
  commands: readonly { '@type': string }[],
  cards: readonly EventCardId[],
  card: EventCardId,
  type: string,
  ctx: ResolutionCtx,
): boolean {
  const endDrawsNear = (id: EventCardId) =>
    (ctx.catalog?.eventCardDef(id)?.effects ?? []).some((e) => e.kind === 'OffersConquestPointOrExecutesAnotherEventCard')
  return (
    endDrawsNear(card) &&
    cards.some((other) => other !== card && endDrawsNear(other) && candidateResolutionsFor(commands, cards, other, type).length > 0)
  )
}

/**
 * The next card the resolution editor must ask about, or `undefined` once every card is answered.
 * `done` lists the cards already answered (in order); `cmd` carries their answers. Cards whose
 * design needs no resolution are skipped. Both frontends (the TUI's `runResolutionEditor`,
 * ui-browser's `ResolutionEditor`) walk this one function, so a card that executes another one
 * (The End Draws Near → Surprise Assault, Informant → a stolen card) gets a step for the executed
 * card too, seeded from the offers that go with the answer just given.
 */
export function nextResolutionStep(
  cmd: ResolutionBearingCommand,
  done: readonly EventCardId[],
  commands: readonly { '@type': string }[],
  ctx: ResolutionCtx,
): ResolutionStepInfo | undefined {
  const cards = resolvedCardsOf(cmd)
  for (const { card, executedBy } of resolutionQueue(cmd, done, ctx.catalog)) {
    if (done.includes(card)) continue
    const candidates =
      executedBy === undefined
        ? candidateResolutionsFor(commands, cards, card, cmd['@type'])
        : nestedCandidates(commands, cmd, executedBy, card)
    if (executedBy === undefined && candidates.length === 0 && anotherGivesTheBenefit(commands, cards, card, cmd['@type'], ctx)) continue
    const models = resolutionModelsFor(card, ctx.catalog?.eventCardDef(card), candidates, ctx)
    if (models.length === 1 && models[0]!.kind === 'none') continue
    return executedBy === undefined ? { card, candidates, models } : { card, executedBy, candidates, models }
  }
  return undefined
}

/**
 * Drop the resolutions of cards the finished walk never reached — a representative's nested answer
 * for a card the user chose not to execute after all (taking The End Draws Near's conquest point
 * instead) would otherwise ride along and be refused.
 */
export function pruneUnreachedResolutions<T extends ResolutionBearingCommand>(
  cmd: T,
  done: readonly EventCardId[],
  catalog: CatalogIndex | undefined,
): T {
  const reached = new Set(resolutionQueue(cmd, done, catalog).map((q) => q.card))
  return { ...cmd, resolutions: (cmd.resolutions ?? []).filter((e) => reached.has(e.key)) }
}

/** The menu noun for a collapsed `PlayEventCard` leaf — "84 legal **placements**" (doc 03 §5.2). */
export function resolutionNoun(kind: EventCardResolution['@kind'] | undefined): string {
  switch (kind) {
    case 'GainUnitsChoice':
      return 'placements'
    case 'GainTransportsChoice':
      return 'transport placements'
    case 'DepleteAreasChoice':
    case 'UndepleteAreaChoice':
      return 'area choices'
    case 'RelocateTransportsChoice':
      return 'transport moves'
    case 'ChooseRouteChoice':
      return 'routes'
    case 'SwapZAxisRouteEndpointsChoice':
      return 'endpoint swaps'
    case 'RelocateUnitsChoice':
      return 'unit relocations'
    case 'PurchaseBuildingOrModuleChoice':
    case 'PurchaseTechnologyChoice':
      return 'purchases'
    case 'ChooseOpponentsEventCardChoice':
      return 'target cards'
    case 'GainConquestPointChoice':
    case 'ExecuteAnotherEventCardChoice':
      return 'branches'
    case 'ReceiveResourceTokensAndFreeTechnologyChoice':
      return 'choices'
    case 'DefendOrderChoice':
      return 'areas'
    case 'ExecuteLeadershipCardChoice':
      return 'Leadership card executions'
    default:
      return 'resolutions'
  }
}

// ── model construction ───────────────────────────────────────────────────────

export interface ResolutionCtx {
  view?: PlayerView
  catalog?: CatalogIndex
  /**
   * The seat this resolution is being composed for. Needed by exactly one thing: pricing a
   * card-funded technology purchase against that player's OWN technology deck, the way the engine
   * prices it (see {@link technologyCostFor}). Absent → the catalog answers, and only when it can
   * do so unambiguously.
   */
  player?: PlayerId
}

/**
 * The `EventCardEffect` kinds that carry an `EventCardResolution` — i.e. exactly the cases
 * {@link resolutionModelsFor}'s switch handles. Kept as its own roster (a test pins the two
 * together) so {@link needsResolution} can answer without recursing into a model build.
 */
const RESOLUTION_BEARING_EFFECTS: ReadonlySet<EventCardEffectKind> = new Set([
  'GainUnits',
  'GainUnitsOrTransports',
  'DepleteAreas',
  'GrantsWorkersAndOptionallyUndepletesArea',
  'RelocatesOrGrantsTransports',
  'DestroysTransportsOnChosenRoute',
  'SwapsZAxisRouteEndpoints',
  'RelocatesUpToNUnitsToAnyPlanet',
  'GrantsBuildingOrModule',
  'GrantsTechnology',
  'DiscardsOpponentsEventCard',
  'StealsAndExecutesOpponentsEventCard',
  'OffersConquestPointOrExecutesAnotherEventCard',
  'GrantsResourceTokensThenOffersFreeRaceTechnology',
  'ExecutesDefendOrder',
  'ExecutesUnusedStageIILeadershipCard',
])

/** Whether this design's effect needs an `EventCardResolution` at all (most do not). */
export function needsResolution(def: EventCardDefJson | undefined): boolean {
  return (def?.effects ?? []).some((e) => RESOLUTION_BEARING_EFFECTS.has(e.kind))
}

/**
 * Whether this design's resolution is a **form** — something the user fills in — as opposed to a
 * **pick** from a flat list of complete, mutually-exclusive resolutions.
 *
 * This is the question `grouping.ts` must ask before collapsing a `PlayEventCard` bucket into an
 * `(opens editor)` leaf, and it is strictly narrower than {@link needsResolution}. Getting the two
 * confused is what produced the live defect: **Refinery Bombardement** (`DepleteAreas(maxAreas: 1,
 * optional: false)`) needs a resolution, so the bucket held 8 commands, so the collapse fired and
 * offered an editor — but its resolution has exactly ONE component to choose, and the eight
 * commands the engine already enumerated *are* the eight answers. The drill-down menu is that
 * card's editor; opening a second one to re-derive the same eight areas is the "resolution editor
 * for a card that needs no editor" the user reported.
 *
 * The line is the resolution's own shape, not its size:
 *
 * * **form** — two or more independently chosen components, so the enumerated candidates are a
 *   cross product and listing them floods the menu: `GainUnitsChoice` (printed option × planet ×
 *   area), `RelocateUnitsChoice` (unit subset × planet × area), the two purchase variants (upgrade
 *   /tech × payment), `SwapZAxisRouteEndpointsChoice` (two ordered route/end pairs), and every
 *   set-or-map-valued one (`GainTransportsChoice`'s route set, `RelocateTransportsChoice`'s
 *   transport→route map, a multi-area `DepleteAreasChoice`). These keep the collapse.
 * * **pick** — one component, so each candidate is already a complete answer with a perfectly
 *   good `describeResolution` label (`deplete Torus/a1`, `choose r4 (Char ↔ Torus)`, `take the
 *   conquest point`): a single-area `DepleteAreasChoice`, `UndepleteAreaChoice`,
 *   `ChooseRouteChoice`, `ChooseOpponentsEventCardChoice`, and The End Draws Near's two branches.
 *   These become ordinary leaves — one per command the engine offered, submitted verbatim.
 *
 * `undefined` (no catalog, or a card the catalog does not know) answers **true**: without the
 * design we cannot tell a 4-entry pick from a 3,000-entry cross product, and flooding the menu is
 * the worse failure. Same safe-direction rule the redaction labels use.
 */
export function needsResolutionEditor(def: EventCardDefJson | undefined): boolean {
  if (!def) return true
  for (const effect of def.effects ?? []) {
    switch (effect.kind) {
      case 'GainUnits':
      case 'GainUnitsOrTransports':
      case 'RelocatesOrGrantsTransports':
      case 'SwapsZAxisRouteEndpoints':
      case 'RelocatesUpToNUnitsToAnyPlanet':
      case 'GrantsBuildingOrModule':
      case 'GrantsTechnology':
      // BW11 Inspiring Leadership: Stage II card × its placement set (area × destroy target, or a
      // k-subset of areas for Tactical Mastery) — a cross product.
      case 'ExecutesUnusedStageIILeadershipCard':
        return true
      case 'DepleteAreas':
        // `Refinery Bombardement (1, false)` names exactly one area — a pick. `Refinery Sabotage
        // (2, true)` / `Materials Shortage (3, true)` name a SET, and "up to N" makes the empty
        // set a legal answer too: a form, and the engine's own candidate list is deliberately a
        // non-exhaustive sample of that set's space (see `LegalCommandGenerator
        // .depleteAreasChoices`), so the editor is the only way to reach the rest.
        return num(effect, 'maxAreas', 1) > 1 || bool(effect, 'optional')
      case 'GrantsWorkersAndOptionallyUndepletesArea':
      case 'DestroysTransportsOnChosenRoute':
      case 'DiscardsOpponentsEventCard':
      case 'StealsAndExecutesOpponentsEventCard':
      case 'OffersConquestPointOrExecutesAnotherEventCard':
      // BW11: token type (at most two) × take-or-decline — every candidate is a complete answer.
      case 'GrantsResourceTokensThenOffersFreeRaceTechnology':
      // BW11 Fortified Position: one friendly area — each candidate is a complete answer.
      case 'ExecutesDefendOrder':
        return false
      default:
        continue
    }
  }
  // No resolution-bearing effect at all: nothing to edit, and `needsResolution` is false too.
  return false
}

/** `EventCardEffectJson` keeps an index signature for the fields no console reads; narrow safely. */
function num(effect: EventCardEffectJson, field: string, fallback: number): number {
  const v = effect[field]
  return typeof v === 'number' ? v : fallback
}
function bool(effect: EventCardEffectJson, field: string): boolean {
  return effect[field] === true
}

function planetName(id: PlanetId, ctx: ResolutionCtx): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
}

function routeLabel(id: RouteId, ctx: ResolutionCtx): string {
  return labelRoute(id, ctx.view?.state.routes.map((r) => r.value), ctx.catalog)
}

function areaLabel(planet: PlanetId, areaIndex: number, ctx: ResolutionCtx): string {
  return `${planetName(planet, ctx)} area ${areaIndex}`
}

function resourceAreaLabel(id: AreaResourceCardId, ctx: ResolutionCtx): string {
  const def = ctx.catalog?.resourceDef(id.planet, id.areaIndex)
  const type = def ? ` (${def.type})` : ''
  const depletion = ctx.view?.state.planets.find((p) => p.key === id.planet)?.value.depletion[id.areaIndex]
  const state = depletion && depletion !== 'NONE' ? ` · ${depletion}` : ''
  return `${areaLabel(id.planet, id.areaIndex, ctx)}${type}${state}`
}

/** Distinct-by-`idKey`, first-occurrence order. */
function distinctBy<T>(items: Iterable<T>, keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    const k = keyOf(item)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(item)
  }
  return out
}

function unitGiftLabel(option: unknown, ctx: ResolutionCtx): string {
  const units = (option as { units?: { unit?: string; count?: number }[] } | undefined)?.units
  if (!Array.isArray(units) || units.length === 0) return 'a unit gift'
  return units
    .map((u) => {
      const name = u.unit ? (ctx.catalog ? ctx.catalog.unitName(u.unit) : u.unit) : 'unit'
      return `${u.count ?? 1}× ${name}`
    })
    .join(' + ')
}

function giftDestinations(candidates: readonly EventCardResolution[], ctx: ResolutionCtx): OptionList<AreaChoice> {
  const rows: AreaChoice[] = []
  for (const c of candidates) {
    if (c['@kind'] !== 'GainUnitsChoice') continue
    const area = { planet: c.planet, areaIndex: c.areaIndex, label: areaLabel(c.planet, c.areaIndex, ctx) }
    const destroyed = c.destroyed ?? []
    rows.push(
      destroyed.length === 0
        ? area
        : { ...area, destroyed, label: `${area.label}, destroying ${destroyedLabel(destroyed, ctx)}` },
    )
  }
  return cappedList(
    distinctBy(rows, (r) => [r.planet, r.areaIndex, ...(r.destroyed ?? []).map(idKey)].join('|')),
    'placements',
  )
}

function transportRoutes(candidates: readonly EventCardResolution[], ctx: ResolutionCtx): OptionList<RouteChoice> {
  const rows: RouteChoice[] = []
  for (const c of candidates) {
    if (c['@kind'] !== 'GainTransportsChoice') continue
    for (const id of c.routes) rows.push({ id, label: routeLabel(id, ctx) })
  }
  return cappedList(distinctBy(rows, (r) => String(r.id)), 'routes')
}

/**
 * The editor shape(s) `card` needs.
 *
 * Deviation from doc 03 §6's `resolutionModelFor(...): ResolutionModel` signature (recorded in
 * docs/design/05-command-layer.md): two designs print an OR between two *differently-shaped*
 * branches — Invasion Preparation (`GainUnitsOrTransports`) and Emergency Rerouting
 * (`RelocatesOrGrantsTransports`). One model per branch keeps every model mapping to exactly one
 * wire variant (as doc 03's own 12-kinds-for-13-variants table intends) instead of growing two
 * models a second, optional shape; the frontend picks the branch first. Every other card returns
 * a single-element list, and a card needing no resolution returns `[{kind: 'none'}]`.
 */
export function resolutionModelsFor(
  card: EventCardId,
  def: EventCardDefJson | undefined,
  candidates: readonly EventCardResolution[],
  ctx: ResolutionCtx,
): ResolutionModel[] {
  for (const effect of def?.effects ?? []) {
    switch (effect.kind) {
      case 'GainUnits':
        return [
          {
            kind: 'gainUnits',
            options: cappedList(
              (effect.options ?? []).map((o, index) => ({ index, label: unitGiftLabel(o, ctx) })),
              'unit options',
            ),
            destinations: giftDestinations(candidates, ctx),
          },
        ]
      case 'GainUnitsOrTransports':
        return [
          {
            kind: 'gainUnits',
            options: cappedList(
              (effect.unitOptions ?? []).map((o, index) => ({ index, label: unitGiftLabel(o, ctx) })),
              'unit options',
            ),
            destinations: giftDestinations(candidates, ctx),
          },
          {
            kind: 'gainTransports',
            count: num(effect, 'transportRouteCount', 1),
            routes: transportRoutes(candidates, ctx),
          },
        ]
      case 'DepleteAreas': {
        const rows: ResourceAreaChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'DepleteAreasChoice') continue
          for (const id of c.areas) rows.push({ id, label: resourceAreaLabel(id, ctx) })
        }
        return [
          {
            kind: 'depleteAreas',
            max: num(effect, 'maxAreas', 1),
            optional: bool(effect, 'optional'),
            areas: cappedList(distinctBy(rows, (r) => idKey(r.id)), 'areas'),
          },
        ]
      }
      case 'GrantsWorkersAndOptionallyUndepletesArea': {
        const rows: ResourceAreaChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'UndepleteAreaChoice' || c.area === null) continue
          rows.push({ id: c.area, label: resourceAreaLabel(c.area, ctx) })
        }
        return [{ kind: 'undepleteArea', areas: cappedList(distinctBy(rows, (r) => idKey(r.id)), 'areas') }]
      }
      case 'RelocatesOrGrantsTransports': {
        const transports: TransportChoice[] = []
        const routes: RouteChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'RelocateTransportsChoice') continue
          for (const m of c.moves) {
            transports.push({ id: m.key, label: `transport #${m.key.index} of ${m.key.owner}` })
            routes.push({ id: m.value, label: routeLabel(m.value, ctx) })
          }
        }
        return [
          {
            kind: 'relocateTransports',
            max: num(effect, 'maxTransportsToRelocate', 1),
            transports: cappedList(distinctBy(transports, (t) => idKey(t.id)), 'transports'),
            routes: cappedList(distinctBy(routes, (r) => String(r.id)), 'routes'),
          },
          {
            kind: 'gainTransports',
            count: num(effect, 'grantedTransportCount', 1),
            routes: transportRoutes(candidates, ctx),
          },
        ]
      }
      case 'DestroysTransportsOnChosenRoute': {
        const rows: RouteChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'ChooseRouteChoice') continue
          rows.push({ id: c.route, label: routeLabel(c.route, ctx) })
        }
        return [{ kind: 'chooseRoute', routes: cappedList(distinctBy(rows, (r) => String(r.id)), 'routes') }]
      }
      case 'SwapsZAxisRouteEndpoints': {
        const rows: RouteEndChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'SwapZAxisRouteEndpointsChoice') continue
          for (const [route, majorEnd] of [
            [c.routeA, c.routeAMajorEnd],
            [c.routeB, c.routeBMajorEnd],
          ] as const) {
            rows.push({
              route,
              majorEnd,
              label: `${routeLabel(route, ctx)} — ${majorEnd ? 'major' : 'minor'} end`,
            })
          }
        }
        return [{ kind: 'swapZAxis', ends: cappedList(distinctBy(rows, (r) => `${r.route}|${r.majorEnd}`), 'endpoints') }]
      }
      case 'RelocatesUpToNUnitsToAnyPlanet': {
        const units: UnitRowChoice[] = []
        const destinations: AreaChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'RelocateUnitsChoice') continue
          // Same area suffix the menu's own unit labels carry (`Marine #3 a2`) — Surprise Assault
          // offers units from every area at once, so "which Marine #3" is exactly the question the
          // suffix answers. Resolved from the unit's own state in the view, never from the
          // candidate's destination.
          for (const id of c.units)
            units.push({ id, label: labelUnit(id, ctx.catalog, viewUnitAreaIndex(id, ctx.view)) })
          destinations.push({
            planet: c.planet,
            areaIndex: c.areaIndex,
            label: areaLabel(c.planet, c.areaIndex, ctx),
          })
        }
        return [
          {
            kind: 'relocateUnits',
            max: num(effect, 'maxUnits', 1),
            units: cappedList(distinctBy(units, (u) => idKey(u.id)), 'units'),
            destinations: cappedList(
              distinctBy(destinations, (d) => `${d.planet}|${d.areaIndex}`),
              'destinations',
            ),
          },
        ]
      }
      // The two card-funded purchases are where the console MUST know the true, discounted cost:
      // `payment` is one of the documented carve-outs the engine does not leave the client to
      // guess. Engine `16ac4ae` made `LegalCommandGenerator.canonicalDiscountedPayment` try the
      // DISCOUNTED price first for the three card-funded grants, so a current server already
      // suggests the discount and `discountPayment` no-ops (its totals no longer match the
      // printed cost). It stays because a server pinned to an older engine still suggests full
      // price, which silently forfeits the discount the card was played FOR; `discountPayment`
      // claims it — off the catalog's own typed effect, never a printed name, and never twice
      // (see its "never over-subtracts" contract).
      case 'GrantsBuildingOrModule': {
        const discount = grantedPurchaseDiscount(def, 'buildingOrModule')
        const rows: UpgradeChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'PurchaseBuildingOrModuleChoice') continue
          const cost = upgradeCost(c.upgrade, ctx)
          rows.push({
            upgrade: c.upgrade,
            payment: discountPayment(c.payment, cost, discount, ctx.catalog),
            cost,
            label: upgradeLabel(c.upgrade, ctx),
          })
        }
        return [
          {
            kind: 'purchaseBuildingOrModule',
            free: bool(effect, 'free'),
            discount,
            upgrades: cappedList(distinctBy(rows, (r) => idKey(r.upgrade)), 'purchases'),
          },
        ]
      }
      case 'GrantsTechnology': {
        const discount = grantedPurchaseDiscount(def, 'technology')
        const rows: TechChoice[] = []
        let addOneToHandAllowed = false
        for (const c of candidates) {
          if (c['@kind'] !== 'PurchaseTechnologyChoice') continue
          if (c.addOneToHand) addOneToHandAllowed = true
          const cost = techCost(c.techName, ctx)
          rows.push({
            techName: c.techName,
            payment: discountPayment(c.payment, cost, discount, ctx.catalog),
            cost,
            label: techLabel(c.techName, ctx),
          })
        }
        return [
          {
            kind: 'purchaseTechnology',
            free: bool(effect, 'free'),
            discount,
            addOneToHandAllowed,
            techs: cappedList(distinctBy(rows, (r) => r.techName), 'technologies'),
          },
        ]
      }
      case 'DiscardsOpponentsEventCard':
      case 'StealsAndExecutesOpponentsEventCard':
        return [{ kind: 'chooseOpponentsEventCard', cards: opponentsCards(candidates, ctx) }]
      case 'OffersConquestPointOrExecutesAnotherEventCard':
        return [endDrawsNearModel(card, candidates, num(effect, 'conquestPoints', 1), ctx)]
      case 'GrantsResourceTokensThenOffersFreeRaceTechnology':
        return [tokensAndTechnologyModel(effect, candidates, ctx)]
      case 'ExecutesDefendOrder': {
        const rows: AreaChoice[] = []
        for (const c of candidates) {
          if (c['@kind'] !== 'DefendOrderChoice') continue
          rows.push({ planet: c.planet, areaIndex: c.areaIndex, label: areaLabel(c.planet, c.areaIndex, ctx) })
        }
        return [{ kind: 'defendOrder', areas: cappedList(distinctBy(rows, (r) => `${r.planet}|${r.areaIndex}`), 'areas') }]
      }
      case 'ExecutesUnusedStageIILeadershipCard':
        return [executeLeadershipCardModel(candidates, ctx)]
      default:
        continue
    }
  }
  return [{ kind: 'none' }]
}

/** A building's or module's printed cost — `undefined` on a catalog miss (never a false zero). */
function upgradeCost(upgrade: Upgrade, ctx: ResolutionCtx): Cost | undefined {
  return upgrade['@kind'] === 'Building'
    ? ctx.catalog?.buildingDef(upgrade.id)?.cost
    : ctx.catalog?.module(upgrade.id.race, upgrade.id.type)?.cost
}

/**
 * What this technology costs the acting player. NOT "the first catalog row with that name" — the
 * catalog prices `Cloaking Field` two different ways, so the name alone cannot answer. See
 * {@link technologyCostFor}.
 */
function techCost(techName: string, ctx: ResolutionCtx): Cost | undefined {
  if (!ctx.catalog) return undefined
  // Deliberately NOT seeded from the offered payment the way `buildCostOf` is: a card-funded
  // purchase's offer may ALREADY be one resource short (`canonicalDiscountedPayment`), so reading
  // a printed cost off it would understate the price and make `discountPayment` subtract from an
  // amount that was never the full price. Deck, else an unambiguous catalog answer, else nothing.
  const deck = ctx.player === undefined ? undefined : playerTechnologyDeck(ctx.view, ctx.player)
  return technologyCostFor(techName, ctx.catalog, { deck })
}

function upgradeLabel(upgrade: Upgrade, ctx: ResolutionCtx): string {
  const cost = upgradeCost(upgrade, ctx)
  if (upgrade['@kind'] === 'Building') {
    const def = ctx.catalog?.buildingDef(upgrade.id)
    return def ? `${def.printedName} (${labelCost(def.cost)})` : upgrade.id
  }
  return `${upgrade.id.race} ${upgrade.id.type} module${cost ? ` (${labelCost(cost)})` : ''}`
}


function techLabel(techName: string, ctx: ResolutionCtx): string {
  const cost = techCost(techName, ctx)
  return cost ? `${techName} (${labelCost(cost)})` : techName
}

/**
 * Saboteur/Informant's target list. **This names other players' Event cards on purpose.**
 * `LegalCommandGenerator.opponentsEventCardChoices` enumerates only cards in some other player's
 * `InPlayArea`, and an `InPlayArea` card is PUBLIC — every viewer sees its id and location in the
 * redacted view, so the printed name is not a leak. Do not "fix" this into an id-only label.
 *
 * The redaction that DOES apply is handled by `labelEventCardForViewer`: a `DrawnUnread` card is
 * hidden from everyone including its owner and is never named, and another player's `Revealed`
 * cards are absent from the view entirely (only `drawnEventCardCounts` survives). Both branch on
 * the presence/shape of the wire field, never on comparing the viewer to the owner.
 */
function opponentsCards(candidates: readonly EventCardResolution[], ctx: ResolutionCtx): OptionList<EventCardChoice> {
  const rows: EventCardChoice[] = []
  for (const c of candidates) {
    if (c['@kind'] !== 'ChooseOpponentsEventCardChoice') continue
    rows.push({ id: c.card, label: ownedCardLabel(c.card, ctx) })
  }
  // Deviation is allowed, so also offer every other in-play-area card the view shows — the same
  // public set the engine enumerated from, minus whatever `decide` happened to reject.
  for (const entry of ctx.view?.state.eventCards ?? []) {
    const location = entry.value.location
    if (location['@kind'] !== 'InPlayArea') continue
    if (ctx.view && location.player === ctx.view.player) continue
    rows.push({ id: entry.key, label: ownedCardLabel(entry.key, ctx) })
  }
  return cappedList(distinctBy(rows, (r) => String(r.id)), 'target cards')
}

/** `#45 Saboteur (in player2's play area)` — owner suffix only when the view actually carries it. */
function ownedCardLabel(id: EventCardId, ctx: ResolutionCtx): string {
  const label = labelEventCardForViewer(id, ctx.view, ctx.catalog)
  const location = ctx.view?.state.eventCards.find((e) => e.key === id)?.value.location
  if (location && location['@kind'] === 'InPlayArea') return `${label} (in ${location.player}'s play area)`
  return label
}

/**
 * The End Draws Near (doc 03 §7.4). The `GainConquestPointChoice` branch is always offered; the
 * `ExecuteAnotherEventCardChoice` branch is split in two, because the named card may itself need
 * a resolution and the console does NOT recurse this iteration:
 *   * `executable` — cards whose own effect needs no resolution (the 8 Strategy designs, the 4
 *     battle-modifier designs, the marker designs). Fully composable here.
 *   * `needingResolution` — the rest. Named so the user knows they are legal, but the console
 *     cannot build their inner resolution; the offered candidate list the engine enumerated is
 *     the way to play one. Recorded as a known limitation in docs/design/05-command-layer.md.
 */
/** The viewer's race's printed free technology, from the effect's `technologyByRace` rows. */
function freeRaceTechnology(effect: EventCardEffectJson, ctx: ResolutionCtx): string | undefined {
  const rows = effect['technologyByRace']
  if (!Array.isArray(rows) || !ctx.player || !ctx.view) return undefined
  const faction = mapGet(ctx.view.state.players, ctx.player)?.faction
  const race = faction ? FACTION_RACE[faction] : undefined
  const row = (rows as { id?: string; value?: string }[]).find((r) => r.id === race)
  return typeof row?.value === 'string' ? row.value : undefined
}

function tokensAndTechnologyModel(
  effect: EventCardEffectJson,
  candidates: readonly EventCardResolution[],
  ctx: ResolutionCtx,
): ResolutionModel {
  const technology = freeRaceTechnology(effect, ctx)
  const rows: TokensAndTechnologyChoice[] = []
  for (const c of candidates) {
    if (c['@kind'] !== 'ReceiveResourceTokensAndFreeTechnologyChoice') continue
    const chosenTokenType = c.chosenTokenType ?? null
    const token = chosenTokenType ? `1 ${chosenTokenType === 'MINERAL' ? 'mineral' : 'gas'} token, ` : ''
    const tech = c.takeTechnology ? `take ${technology ? `"${technology}"` : 'the free technology'}` : 'decline the technology'
    rows.push({ chosenTokenType, takeTechnology: c.takeTechnology, label: `${token}${tech}` })
  }
  return {
    kind: 'tokensAndTechnology',
    technology,
    options: cappedList(
      distinctBy(rows, (r) => `${r.chosenTokenType}|${r.takeTechnology}`),
      'choices',
    ),
  }
}

/** What an executed Stage II card's placements put on the board, by its catalog effect kind. */
function placementNounFor(card: LeadershipCardId, ctx: ResolutionCtx): string | undefined {
  const kinds = (ctx.catalog?.leadershipCard(card)?.effects ?? []).map((e) => e.kind as string)
  if (kinds.includes('GrantsHero')) return 'hero'
  if (kinds.includes('PlacesInstallationAtResolutionAndGrantsFreeOrderWhileInPlay')) return 'installation'
  if (kinds.includes('PlacesConquestPointTokensAtResolution')) return 'conquest point token'
  return undefined
}

/**
 * Inspiring Leadership, grouped by card. Each card's placement slots are filled independently from
 * the areas (and destroy targets) its own candidates name, rather than listing the engine's
 * candidates verbatim: Tactical Mastery's are every k-subset of eligible areas, which no menu can
 * hold. Deviation stays possible — any area may be entered by hand, and `decide` is the judge.
 */
function executeLeadershipCardModel(candidates: readonly EventCardResolution[], ctx: ResolutionCtx): ResolutionModel {
  const byCard = new Map<
    string,
    { card: LeadershipCardId; placementCount: number; areas: AreaChoice[]; figures: UnitRowChoice[] }
  >()
  for (const c of candidates) {
    if (c['@kind'] !== 'ExecuteLeadershipCardChoice') continue
    const key = idKey(c.card)
    let row = byCard.get(key)
    if (!row) {
      row = { card: c.card, placementCount: 0, areas: [], figures: [] }
      byCard.set(key, row)
    }
    row.placementCount = Math.max(row.placementCount, c.placements.length)
    for (const p of c.placements) {
      row.areas.push({ planet: p.planet, areaIndex: p.areaIndex, label: areaLabel(p.planet, p.areaIndex, ctx) })
      if (p.destroyedForFigure)
        row.figures.push({
          id: p.destroyedForFigure,
          label: labelUnit(p.destroyedForFigure, ctx.catalog, viewUnitAreaIndex(p.destroyedForFigure, ctx.view)),
        })
    }
  }
  const cards: UnusedLeadershipCardChoice[] = [...byCard.values()].map((row) => ({
    card: row.card,
    label: labelLeadershipCard(row.card, ctx.catalog),
    placementCount: row.placementCount,
    placementNoun: placementNounFor(row.card, ctx),
    areas: cappedList(distinctBy(row.areas, (a) => `${a.planet}|${a.areaIndex}`), 'areas'),
    figures: cappedList(distinctBy(row.figures, (f) => idKey(f.id)), 'figures'),
  }))
  return { kind: 'executeLeadershipCard', cards: cappedList(cards, 'Leadership cards') }
}

function endDrawsNearModel(
  self: EventCardId,
  candidates: readonly EventCardResolution[],
  conquestPoints: number,
  ctx: ResolutionCtx,
): ResolutionModel {
  const offered: EventCardId[] = []
  for (const c of candidates) {
    if (c['@kind'] === 'ExecuteAnotherEventCardChoice') offered.push(c.card)
  }
  // Deviation is allowed: the viewer's own Revealed cards are visible to him by definition, so
  // offering them all (minus this card) costs nothing and lets him provoke a rejection.
  for (const entry of ctx.view?.state.eventCards ?? []) {
    const location = entry.value.location
    if (location['@kind'] !== 'Revealed') continue
    if (ctx.view && location.player !== ctx.view.player) continue
    offered.push(entry.key)
  }

  const engineOffered = new Set(
    candidates.flatMap((c) => (c['@kind'] === 'ExecuteAnotherEventCardChoice' ? [c.card] : [])),
  )
  const executable: EventCardChoice[] = []
  const needingResolution: EventCardChoice[] = []
  for (const id of distinctBy(offered, (i) => String(i))) {
    if (id === self) continue
    const row = { id, label: labelEventCardForViewer(id, ctx.view, ctx.catalog) }
    // "Needs a resolution of its own" is read off the catalog, not guessed. Deliberately NOT
    // `resolutionModelsFor` recursing: two revealed The-End-Draws-Near cards would each ask about
    // the other forever, and §7.4 rules the recursive editor out of this iteration anyway.
    // A card the engine offered is executable even when it needs a resolution of its own: the
    // engine enumerated that nested resolution too, and the editor walks it as the next step
    // (`nextResolutionStep`). Only a view-only extra that needs one stays out of reach.
    if (needsResolution(ctx.catalog?.eventCardDef(id)) && !engineOffered.has(id)) needingResolution.push(row)
    else executable.push(row)
  }
  return {
    kind: 'endDrawsNear',
    conquestPoints,
    executable: cappedList(executable, 'cards'),
    needingResolution,
  }
}

/** `free — payment must be empty` for the two purchase variants' free designs (doc 03 §6). */
export function freeNoticeLine(model: ResolutionModel): string | undefined {
  if (model.kind === 'purchaseBuildingOrModule' || model.kind === 'purchaseTechnology') {
    return model.free ? 'free — payment must be empty' : undefined
  }
  return undefined
}

/**
 * The cost hint for one offered purchase row, spelling the discount out so the suggested number
 * isn't mysterious — `need 1 mineral 1 gas, or 1 of either less (event card discount)`. Returns
 * `undefined` when the row's printed cost couldn't be resolved from the catalog: a false "need 0"
 * reads as "this is free" (`buildCostOf`'s own rule).
 */
export function purchaseCostHint(
  model: ResolutionModel,
  row: { cost?: Cost } | undefined,
): string | undefined {
  if (model.kind !== 'purchaseBuildingOrModule' && model.kind !== 'purchaseTechnology') return undefined
  if (model.discount === 'free') return freeNoticeLine(model)
  return row?.cost ? costHintLine(row.cost, false, model.discount) : undefined
}
