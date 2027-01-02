// Human labels for commands and for menu drill-down levels. One readable line per command
// type (labelCommand) and one label per distinct grouped field value (labelFieldValue),
// reusing format/idLabels.ts wherever an id is involved. No ANSI, no Node.

import type {
  Attachment,
  CollateralDamageChoice,
  Command,
  CommandType,
  EventCardResolution,
  HeroRetaliationTarget,
  LeadershipCardResolution,
  PaymentWire,
} from '../model/commands.js'
import type { ResourceType, Side } from '../model/enums.js'
import type { NavigationRoute, PlayerView } from '../model/view.js'
import { unitArea } from '../model/view.js'
import type {
  AreaResourceCardId,
  EventCardId,
  GuardTokenId,
  LeadershipCardId,
  MapEntry,
  PlanetId,
  RouteId,
  TransportId,
  UnitId,
} from '../model/ids.js'
import { idKey, mapGet } from '../model/ids.js'
import type { CatalogIndex } from '../catalogIndex.js'
import type { FieldSpec } from './catalogOfCommands.js'
import { resourceTokensOf } from './payment.js'
import { buildCostOf } from './paymentEditor.js'
import {
  labelBase,
  labelCard,
  labelEndpoint,
  labelEventCard,
  labelOrder,
  labelResourceCard,
  labelRoute,
  labelTransport,
  labelScenarioItem,
  labelUnit,
} from '../format/idLabels.js'

export interface LabelCtx {
  catalog?: CatalogIndex
  routes?: NavigationRoute[]
  /**
   * The planet a currently-open `BattleFrame` is on (07-live-defects.md §B3) — the reference
   * point `Retreat.route` is read against: absent `route` means "stay here", a present one means
   * "cross to the OTHER end of that route". Undefined outside a battle (Retreat is never legal
   * there anyway) or when the caller hasn't threaded it through yet.
   */
  battlePlanet?: PlanetId
  /**
   * The current redacted view, when the caller has one (iteration 5 Stream 3). Needed by exactly
   * one thing: {@link labelEventCardForViewer}, which classifies an `EventCardId` by its wire
   * location so a `DrawnUnread` card is never rendered by name. Without it, event-card ids in
   * resolutions render as bare `event card #N` — the safe direction, never the leaky one.
   */
  view?: PlayerView
}

function planetName(id: string, ctx: LabelCtx): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
}

/**
 * `undefined` reaching a user-visible label is a CLASS of bug, not a one-off: every
 * `${maybeAbsent}` in a template string renders the literal text `undefined` (or `null`), and the
 * result looks like data rather than like a gap. These two helpers are the only sanctioned way to
 * interpolate a value this module is not certain the wire carries.
 *
 * `optionalText` returns the value's text or `undefined`; `suffix` wraps it with a separator so
 * the whole component disappears cleanly when the value is absent — `Vyctor V/NORTH` when the
 * side is on the wire, plain `Vyctor V` when it is not. Never `Vyctor V/undefined`.
 */
function optionalText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  const text = String(value)
  return text.length > 0 ? text : undefined
}

function suffix(separator: string, value: unknown, trailer = ''): string {
  const text = optionalText(value)
  return text === undefined ? '' : `${separator}${text}${trailer}`
}

/**
 * The `Attachment` component naming the ALREADY-PLACED planet's connector side, under whichever
 * name the server that sent it uses — `existingPlanetPrintedSide` (engine ≥ `b7d2bc8`) or the
 * pre-rename `existingSide` (engine ≤ `bf6039b`). See the doc comment on `Attachment` in
 * `model/commands.ts`: the rename is invisible to the wire-manifest drift alarm, which pins only
 * top-level command components, and reading the stale name is what produced the live
 * `attached to Vyctor V/undefined` label.
 *
 * `undefined` (never the string `"undefined"`) when neither name is present, so the caller can
 * omit the component instead of printing a hole.
 */
export function attachmentPrintedSide(attachment: Attachment): Side | undefined {
  return attachment.existingPlanetPrintedSide ?? attachment.existingSide
}

function unitName(id: string, ctx: LabelCtx): string {
  return ctx.catalog ? ctx.catalog.unitName(id) : id
}

function routeLabel(id: number, ctx: LabelCtx): string {
  return labelRoute(id, ctx.routes, ctx.catalog)
}

/** ` (−1 resource, special order discount)` when a build/purchase command used its M10.4
 *  special-order discount — the only thing that distinguishes two otherwise-identical sibling
 *  menu leaves offered for the same build (one with the discount applied, one without). */
function discountSuffix(useSpecialDiscount: boolean): string {
  return useSpecialDiscount ? ' (−1 resource, special order discount)' : ''
}

/**
 * ` (paying with 1 mineral token)` when the offered payment spends Brood War resource tokens. The
 * engine offers a build twice when a token can stand in for a worker — once paid by workers, once
 * by tokens — and without this the two leaves read identically (`build Marine in area 0` ×2).
 */
function tokenPaymentSuffix(payment: PaymentWire | undefined): string {
  const tokens = resourceTokensOf(payment).filter((t) => t.value > 0)
  if (tokens.length === 0) return ''
  return ` (paying with ${tokens.map((t) => `${t.value} ${t.key.toLowerCase()} token${t.value === 1 ? '' : 's'}`).join(', ')})`
}

/**
 * B3 (07-live-defects.md §B3): the planet a Retreat's `route` actually lands on — `null`/absent
 * means "same planet" (the open battle's own planet), a present `RouteId` means "across that
 * route", and the destination is whichever endpoint ISN'T the battle planet. Returns `undefined`
 * when it can't be resolved (no battle planet in context, or the route id isn't among `ctx.routes`)
 * so callers can fall back to `labelRoute`.
 */
function retreatDestinationPlanetId(route: RouteId | null, ctx: LabelCtx): PlanetId | undefined {
  if (route === null) return ctx.battlePlanet
  if (ctx.battlePlanet == null) return undefined
  const nav = ctx.routes?.find((r) => r.id === route)
  if (!nav) return undefined
  const [a, b] = nav['@kind'] === 'NormalRoute' ? [nav.a, nav.b] : [nav.majorEnd, nav.minorEnd]
  if (a.planet === ctx.battlePlanet) return b.planet
  if (b.planet === ctx.battlePlanet) return a.planet
  return undefined
}

/**
 * Redaction-safe Event-card label (doc 03 §8 — the highest-risk area of iteration 5).
 *
 * Three wire facts, three behaviours, all decided from the **presence and shape of the wire
 * field**, never from comparing the viewer to the owner:
 *
 *  * `DrawnUnread` — hidden from EVERYONE, its own owner included, until Regrouping Step 8.
 *    Never named. Returns `an unread event card (#N)`: the id is on the wire and is not the
 *    secret; the printed name is.
 *  * absent from `view.state.eventCards` entirely — another player's `Revealed` cards are
 *    stripped from your view (only `drawnEventCardCounts` survives), so an id we cannot find is
 *    an id we must not name.
 *  * `Revealed` (yours), `DrawnForImmediateExecution` (yours), `InPlayArea` (public to everyone),
 *    `InCommonPlayArea`, `Discarded` — name it. `InPlayArea` in particular is deliberately public
 *    across players: that is what lets Saboteur/Informant's `ChooseOpponentsEventCardChoice` list
 *    opponents' cards by name. `DrawnForImmediateExecution` (rulesEngine cf028d6) is named for the
 *    same reason `Revealed` is — its owner DREW it and already knows it, and the engine strips it
 *    from every other viewer's `PlayerView` outright, so an id we can still see here is one we may
 *    name. Hiding it would leave the resolution editor unable to say what it is resolving.
 *
 * Without a `view` we cannot classify the id, so we do not name it — the safe direction.
 */
export function labelEventCardForViewer(
  id: EventCardId,
  view: PlayerView | undefined,
  catalog?: CatalogIndex,
): string {
  if (!view) return `event card #${id}`
  const entry = view.state.eventCards.find((e) => e.key === id)
  if (!entry) return `event card #${id}`
  if (entry.value.location['@kind'] === 'DrawnUnread') return `an unread event card (#${id})`
  return labelEventCard(id, catalog)
}

/** Just the destination's printed name (or the `labelRoute` fallback) — no "stay on" wrapping;
 *  used by `labelCommand`'s Retreat case, which already reads "retreat N unit(s) to <this> area M". */
function retreatDestinationName(route: RouteId | null | undefined, ctx: LabelCtx): string {
  const planetId = retreatDestinationPlanetId(route ?? null, ctx)
  if (planetId !== undefined) return planetName(planetId, ctx)
  // Absent and `null` mean the same thing (see `labelFieldValue`'s Retreat branch) — and a route
  // id we cannot render must not become `r${undefined}`.
  if (route == null) return 'the battle planet'
  return routeLabel(route, ctx)
}


/**
 * The area a unit is CURRENTLY standing in, from the unit's own entry in the view — `undefined`
 * when the caller had no view to give us, or when the view carries no entry for that unit.
 *
 * Read from the view, deliberately, not from the command: `MoveUnit`/`TransportUnit` carry
 * `destAreaIndex` (where the unit is *going*), and a menu that labelled the unit with its
 * destination would read `Marine #3 a2 → area 2` and be actively misleading. `Retreat`/`UseRecall`
 * have the same shape. The view is also the only source that is right for the commands that carry
 * no area at all (`DestroyUnit`, the whole skirmish family).
 */
function unitAreaIndex(id: UnitId, ctx: LabelCtx): number | undefined {
  const unit = mapGet(ctx.view?.state.units, id)
  return unit ? unitArea(unit)?.areaIndex : undefined
}

/** `labelUnit` with the view's area suffix applied — the one way this module names a unit. */
function unitLabel(id: UnitId, ctx: LabelCtx): string {
  return labelUnit(id, ctx.catalog, unitAreaIndex(id, ctx))
}

function areaName(planet: PlanetId, areaIndex: number, ctx: LabelCtx): string {
  return `${planetName(planet, ctx)} area ${areaIndex}`
}

function resourceAreaName(id: AreaResourceCardId, ctx: LabelCtx): string {
  return areaName(id.planet, id.areaIndex, ctx)
}

/** A Leadership card by its printed name where the catalog knows it, else its own coordinates. */
function leadershipCardName(id: LeadershipCardId, ctx: LabelCtx): string {
  return ctx.catalog?.leadershipCardName(id) ?? `${id.faction} stage ${id.stage} card ${id.index}`
}

/** A comma-joined list of unit labels — the shape every Brood War unit-set command needs. */
function unitListLabel(units: readonly UnitId[], ctx: LabelCtx): string {
  return units.length === 0 ? 'no units' : units.map((u) => unitLabel(u, ctx)).join(', ')
}

/** Units destroyed for others of their type: where each stands is what tells them apart. */
export function destroyedLabel(units: readonly UnitId[], ctx: LabelCtx): string {
  return units
    .map((id) => {
      const unit = mapGet(ctx.view?.state.units, id)
      const at = unit ? unitArea(unit) : undefined
      return at ? `${labelUnit(id, ctx.catalog)} on ${areaName(at.planet, at.areaIndex, ctx)}` : labelUnit(id, ctx.catalog)
    })
    .join(', ')
}

/** A unit up for `DestroyExcessUnits`. They all stand in one area, but a hero must be recognisable. */
function excessUnitLabel(id: UnitId, ctx: LabelCtx): string {
  const hero = ctx.view?.state.units.some((e) => idKey(e.key) === idKey(id) && e.value.heroFrom != null)
  return `${labelUnit(id, ctx.catalog)}${hero ? ' (hero)' : ''}`
}

/** `"2 mineral, 1 gas"` from a resource-token map; `"no tokens"` when it is empty or all zero. */
function resourceTokensLabel(tokens: readonly MapEntry<ResourceType, number>[]): string {
  const parts = tokens
    .filter((e) => e.value > 0)
    .map((e) => `${e.value} ${e.key === 'MINERAL' ? 'mineral' : 'gas'}`)
  return parts.length > 0 ? parts.join(', ') : 'no tokens'
}

/** What a `CollateralDamageChoice` wrecks. */
function collateralDamageLabel(choice: CollateralDamageChoice): string {
  switch (choice['@kind']) {
    case 'DestroyBase':
      return 'the base'
    case 'DestroyInstallation':
      return 'the installation'
    case 'DestroyAllWorkers':
      return 'all workers'
  }
}

/** What a dying hero takes with it. */
function heroRetaliationLabel(target: HeroRetaliationTarget, ctx: LabelCtx): string {
  switch (target['@kind']) {
    case 'DestroyUnit':
      return unitLabel(target.unit, ctx)
    case 'DestroyBase':
      return labelBase(target.base)
    case 'DestroyInstallation':
      return `${target.installation.type} #${target.installation.index}`
  }
}

/** The extra choice a Leadership card's effect carries, when it has one. */
function leadershipResolutionSuffix(
  resolution: LeadershipCardResolution | null,
  ctx: LabelCtx,
): string {
  if (!resolution) return ''
  switch (resolution['@kind']) {
    case 'SelectsStartingPlanetsAndReassignsFirstPlayer': {
      const planets = resolution.chosenPlanets?.map((p) => planetName(p, ctx)).join(', ')
      const parts = [
        planets ? `choosing ${planets}` : undefined,
        resolution.newFirstPlayer ? `first player ${resolution.newFirstPlayer}` : undefined,
      ].filter((x): x is string => x !== undefined)
      return parts.length > 0 ? ` (${parts.join('; ')})` : ''
    }
    case 'GrantsResourceTokensChoice':
      return ` (taking ${resourceTokensLabel(resolution.tokens)})`
    case 'DestroysTransports': {
      const transports = resolution.transports ?? []
      return transports.length === 0
        ? ' (destroying no transports)'
        : ` (destroying ${transports.map((t) => labelTransport(t)).join(', ')})`
    }
    case 'ChoosesPlanet':
      return resolution.planet ? ` (targeting ${planetName(resolution.planet, ctx)})` : ''
  }
}

/** A comma-joined list of route labels, or `none`. */
function routeListLabel(routes: readonly RouteId[], ctx: LabelCtx): string {
  return routes.length === 0 ? 'none' : routes.map((r) => routeLabel(r, ctx)).join(', ')
}

/**
 * A short phrase for one `EventCardResolution` — the "and where / which / how many" half of a
 * `PlayEventCard` label, so the confirmation screen states the whole decision rather than just
 * the card's name. One case per wire variant; no legality claims, only description.
 */
export function describeResolution(res: EventCardResolution, ctx: LabelCtx): string {
  switch (res['@kind']) {
    case 'GainUnitsChoice':
      return (
        `gain option ${res.optionIndex + 1} in ${areaName(res.planet, res.areaIndex, ctx)}` +
        (res.destroyed?.length ? `, destroying ${destroyedLabel(res.destroyed, ctx)}` : '')
      )
    case 'GainTransportsChoice':
      return `gain transports on ${res.routes.map((r) => routeLabel(r, ctx)).join(', ') || 'no route'}`
    case 'DepleteAreasChoice':
      return res.areas.length === 0
        ? 'deplete nothing'
        : `deplete ${res.areas.map((a) => resourceAreaName(a, ctx)).join(', ')}`
    case 'UndepleteAreaChoice':
      return res.area === null ? 'undeplete nothing' : `undeplete ${resourceAreaName(res.area, ctx)}`
    case 'RelocateTransportsChoice':
      return res.moves.length === 0
        ? 'move no transports'
        : `move ${res.moves.map((m) => `${labelTransport(m.key)} → ${routeLabel(m.value, ctx)}`).join(', ')}`
    case 'ChooseRouteChoice':
      return `choose ${routeLabel(res.route, ctx)}`
    case 'SwapZAxisRouteEndpointsChoice':
      return `swap ${routeLabel(res.routeA, ctx)}'s ${res.routeAMajorEnd ? 'major' : 'minor'} end with ${routeLabel(res.routeB, ctx)}'s ${res.routeBMajorEnd ? 'major' : 'minor'} end`
    case 'RelocateUnitsChoice':
      return res.units.length === 0
        ? 'move no units'
        : `move ${res.units.length} unit(s) to ${areaName(res.planet, res.areaIndex, ctx)}`
    case 'PurchaseBuildingOrModuleChoice': {
      const u = res.upgrade
      const what =
        u['@kind'] === 'Building'
          ? ctx.catalog?.buildingDef(u.id)?.printedName ?? u.id
          : `${u.id.race} ${u.id.type} module`
      return `take ${what}`
    }
    case 'PurchaseTechnologyChoice':
      return `take technology "${res.techName}"${res.addOneToHand ? ' (one copy to hand)' : ''}`
    case 'ChooseOpponentsEventCardChoice':
      // An `InPlayArea` card is public — naming it here is correct, not a leak (see
      // resolutionEditor.ts's `opponentsCards` comment). `labelEventCardForViewer` still gates
      // the DrawnUnread case when a view is on hand.
      return `target ${labelEventCardForViewer(res.card, ctx.view, ctx.catalog)}`
    case 'GainConquestPointChoice':
      return 'take the conquest point'
    case 'ExecuteAnotherEventCardChoice':
      return `execute ${labelEventCardForViewer(res.card, ctx.view, ctx.catalog)} instead`
    case 'ReceiveResourceTokensAndFreeTechnologyChoice': {
      const token = res.chosenTokenType ? `take 1 ${res.chosenTokenType === 'MINERAL' ? 'mineral' : 'gas'} token, ` : ''
      return `${token}${res.takeTechnology ? 'take the free technology' : 'decline the free technology'}`
    }
    case 'DefendOrderChoice':
      return `place a Defend order in ${areaName(res.planet, res.areaIndex, ctx)}`
    case 'ExecuteLeadershipCardChoice': {
      const placements = res.placements ?? []
      const where = placements.length === 0
        ? ''
        : `, placing in ${placements
            .map((p) => `${areaName(p.planet, p.areaIndex, ctx)}${p.destroyedForFigure ? ` (destroying ${unitLabel(p.destroyedForFigure, ctx)})` : ''}`)
            .join(', ')}`
      return `execute ${leadershipCardName(res.card, ctx)}${where}`
    }
  }
}

/** One readable, past-imperative line describing what submitting `cmd` would do. */
export function labelCommand(cmd: Command, ctx: LabelCtx): string {
  switch (cmd['@type']) {
    case 'ChooseFaction':
      return `choose faction ${cmd.faction}`
    case 'PlacePlanet': {
      if (!cmd.attachment) return `place planet ${planetName(cmd.planet, ctx)} (center)`
      const a = cmd.attachment
      // Both sides are optional-on-the-wire as far as THIS module is concerned (see
      // `attachmentPrintedSide`), so both go through `suffix` — an absent component drops out of
      // the sentence entirely rather than printing `undefined`.
      const anchor = `${planetName(a.existingPlanet, ctx)}${suffix('/', attachmentPrintedSide(a))}`
      return `place planet ${planetName(cmd.planet, ctx)}, attached to ${anchor}${suffix(' (via its ', a.newPlanetPrintedSide, ' side)')}`
    }
    case 'PlaceBase':
      return `place a base on ${planetName(cmd.planet, ctx)} area ${cmd.areaIndex}`
    case 'DeclineBasePlacement':
      return 'decline the base decision'
    case 'PlaceZAxisRoute':
      return `place a z-axis route: major ${labelEndpoint(cmd.majorEnd, ctx.catalog)} ↔ minor ${labelEndpoint(cmd.minorEnd, ctx.catalog)}`
    case 'PlaceStartingForces':
      return cmd.transportRoute === null
        ? 'place starting forces'
        : `place starting forces (transport via ${routeLabel(cmd.transportRoute, ctx)})`
    case 'ChooseScenarioEventCards':
      return `take ${cmd.cards.map((c) => labelEventCard(c, ctx.catalog)).join(', ')}`
    case 'PickUpScenarioItem':
      return `pick up the ${labelScenarioItem(cmd.item)} with ${unitLabel(cmd.unit, ctx)}`
    case 'RepairBunker':
      return `pay 1 gas for ${labelCard(cmd.card, ctx.catalog)}`
    case 'PlaceOrder': {
      // M10.4 (`SPO-BG-*`): the label must now show `special` — placing your OWN order is not a
      // reveal, so unlike `labelOrder`'s face-down redaction rule, showing it here leaks nothing.
      const kind = cmd.special ? 'special ' : ''
      return `place a ${kind}${cmd.type} order on ${planetName(cmd.planet, ctx)}`
    }
    case 'RevealOrder':
      // Engine commit bf6039b (07-live-defects.md §B2): the command now names the (public) planet
      // directly, restoring the affordance the old `OrderId`-based shape made impossible — see the
      // long comment on this command's spec in catalogOfCommands.ts. Naming the planet leaks
      // nothing new: `OrderPlaced` already tells every viewer which planet holds a face-down
      // order (just not its type), so this is public information restated, not a secret. What
      // stays hidden is the order's TYPE/special — `PLAN-BG-060` (hidden even from its own owner)
      // is untouched by this change, and this label must never guess at or echo them.
      return `reveal your face-down order on ${planetName(cmd.planet, ctx)}`
    case 'ExecuteOrder': {
      // Brood War: a Star order chooses its effective type at execution time, so the label has to
      // say WHICH order it is about to become — "execute Star order" alone tells the player
      // nothing about what he just committed to.
      if (!cmd.starEffectiveType && !cmd.starTreatAsSpecial) return `execute ${labelOrder(cmd.order)}`
      const asType = cmd.starEffectiveType ? ` as a ${cmd.starTreatAsSpecial ? 'special ' : ''}${cmd.starEffectiveType} order` : ' as a special order'
      return `execute ${labelOrder(cmd.order)}${asType}`
    }
    case 'ExecuteOrderRemovingToken':
      return `execute ${labelOrder(cmd.order)} and lose its token for good`
    case 'TakeEventCardOption':
      return `take an event card instead of executing ${labelOrder(cmd.order)}`
    case 'PassBuildStep':
      return `pass the current build step (${labelOrder(cmd.order)})`
    case 'BuildWorkers':
      return `build ${cmd.count} worker(s) (${labelOrder(cmd.order)})${discountSuffix(cmd.useSpecialDiscount)}${tokenPaymentSuffix(cmd.payment)}`
    case 'BuildTransport':
      return `build a transport on ${routeLabel(cmd.route, ctx)} (${labelOrder(cmd.order)})${discountSuffix(cmd.useSpecialDiscount)}${tokenPaymentSuffix(cmd.payment)}`
    case 'BuildUnit':
      return `build ${unitName(cmd.unit, ctx)} in area ${cmd.areaIndex}${discountSuffix(cmd.useSpecialDiscount)}${tokenPaymentSuffix(cmd.payment)}`
    case 'BuildBase':
      return `build a base in area ${cmd.areaIndex}${discountSuffix(cmd.useSpecialDiscount)}${tokenPaymentSuffix(cmd.payment)}`
    case 'PurchaseBuildingOrModule': {
      const u = cmd.upgrade
      const what =
        u['@kind'] === 'Building'
          ? ctx.catalog?.building(u.id)?.printedName ?? u.id
          : `${u.id.race} ${u.id.type} module`
      return `purchase ${what}${discountSuffix(cmd.useSpecialDiscount)}${tokenPaymentSuffix(cmd.payment)}`
    }
    case 'MoveUnit':
      return `move ${unitLabel(cmd.unit, ctx)} to area ${cmd.destAreaIndex}`
    case 'TransportUnit':
      return `transport ${unitLabel(cmd.unit, ctx)} via ${routeLabel(cmd.route, ctx)} to area ${cmd.destAreaIndex}${
        // The Offensive module's cost is the transport itself, which is exactly the kind of thing
        // a player should not discover only after confirming.
        cmd.useOffensiveModule ? ' (Offensive module — destroys the transport)' : ''
      }`
    case 'LiftBase':
      return `lift ${labelBase(cmd.base)} to area ${cmd.destAreaIndex}`
    case 'PassMobilizeStep':
      return `pass the mobilize step (${labelOrder(cmd.order)})`
    case 'DestroyUnit':
      return `destroy ${unitLabel(cmd.unit, ctx)}`
    case 'DestroyBase':
      return `destroy ${labelBase(cmd.base)}`
    case 'DestroyTransport':
      return `destroy ${labelTransport(cmd.transport)}`
    case 'PlayEventCard': {
      // M11.2–M11.6 reshape: `cards`/`resolutions` replace the old single `card` field. The label
      // leads with the printed card name(s) — the decision the user actually makes — and appends
      // the resolution(s) so the confirmation screen states the whole thing. Every card here is
      // one of the viewer's OWN currently-Revealed cards (`EventCardTurnQuery.heldRevealedCards`),
      // which his own view shows by name; nothing redacted passes through this branch.
      const names = cmd.cards.map((c) => labelEventCard(c, ctx.catalog)).join(' + ')
      const head = cmd.cards.length > 0 ? `execute ${names}` : 'execute event card(s)'
      const how = (cmd.resolutions ?? []).map((e) => describeResolution(e.value, ctx))
      return how.length > 0 ? `${head} — ${how.join('; ')}` : head
    }
    case 'DeclineEventCards':
      return 'decline event cards'
    case 'ResolveDrawnEventCard': {
      // Accelerated Progress's second half. `card` is the one the engine already drew and revealed
      // to THIS viewer (`Event.EventCardDrawnForImmediateExecution` carries it for him alone), so
      // naming it here leaks nothing he cannot already see — the same argument `PlayEventCard`'s
      // branch above makes for its own `cards`.
      const how = (cmd.resolutions ?? []).map((e) => describeResolution(e.value, ctx))
      const head = `finish executing ${labelEventCard(cmd.card, ctx.catalog)} (drawn)`
      return how.length > 0 ? `${head} — ${how.join('; ')}` : head
    }
    case 'DiscardCombatCards':
      return `discard ${cmd.cards.length} card(s)`
    case 'PairSkirmish':
      return `pair ${unitLabel(cmd.attackerUnit, ctx)} vs ${unitLabel(cmd.defenderUnit, ctx)}`
    case 'UnpairSkirmish':
      return `unpair skirmish ${cmd.skirmishIndex}`
    case 'ConfirmArrangement':
      return 'confirm skirmish arrangement'
    case 'AssignSupport':
      return `assign ${unitLabel(cmd.supportingUnit, ctx)} to support skirmish ${cmd.skirmishIndex}`
    case 'UnassignSupport':
      return `unassign ${unitLabel(cmd.supportingUnit, ctx)} from support`
    case 'ConfirmSupport':
      return 'confirm support assignments'
    case 'PlaceStandardCard':
      return `place ${labelCard(cmd.card, ctx.catalog)} as the standard card on skirmish ${cmd.skirmishIndex}`
    case 'PlaceReinforcementCard':
      return `place ${labelCard(cmd.card, ctx.catalog)} as a reinforcement on skirmish ${cmd.skirmishIndex}`
    case 'PlaceCombatCardFromDeck':
      return `play a card from the deck on skirmish ${cmd.skirmishIndex}`
    case 'UnplaceCombatCard':
      return `unplace the ${cmd.slot} card on skirmish ${cmd.skirmishIndex}`
    case 'ConfirmCardPlacement':
      return 'confirm card placement'
    case 'ResolveSkirmish':
      return `resolve skirmish ${cmd.skirmishIndex}`
    case 'ChooseSkirmishTarget':
      return `choose ${unitLabel(cmd.target, ctx)} as the skirmish ${cmd.skirmishIndex} target`
    case 'Retreat': {
      // B3 (07-live-defects.md §B3): name the destination PLANET, not just the bare area index —
      // two different planets' "area 1" are otherwise indistinguishable and the choice is
      // irreversible once submitted.
      const dest = retreatDestinationName(cmd.route, ctx)
      return `retreat ${cmd.units.length} unit(s) to ${dest} area ${cmd.destAreaIndex}`
    }
    case 'DestroyExcessUnits':
      return `lose ${cmd.units.map((u) => excessUnitLabel(u, ctx)).join(', ')}`
    case 'PassStartOfBattleAbilities':
      return 'pass on start-of-battle abilities'
    case 'UseStartOfBattleAbility':
      return `use start-of-battle ability ${labelCard(cmd.ability, ctx.catalog)}`
    case 'UseConsume':
      return cmd.unitToDestroy != null
        ? `use Consume, destroying ${unitLabel(cmd.unitToDestroy, ctx)}`
        : 'use Consume, destroying a worker'
    case 'WithdrawCloakedUnit':
      return `withdraw the cloaked unit from skirmish ${cmd.skirmishIndex} to area ${cmd.destAreaIndex}`
    case 'DeclineCloakWithdrawal':
      return `decline the cloaked withdrawal on skirmish ${cmd.skirmishIndex}`
    case 'ChooseEndOfDestroyUnitsCasualty':
      return `choose ${unitLabel(cmd.target, ctx)} as the skirmish ${cmd.skirmishIndex} casualty`
    case 'UseRecall':
      return `recall ${unitLabel(cmd.unit, ctx)} to area ${cmd.destAreaIndex}`
    case 'ChooseSplashCasualty':
      return `choose ${unitLabel(cmd.target, ctx)} as the splash casualty`

    // ── Research order sub-steps (M10.2/M10.4, doc 02 §2) ─────────────────────────
    case 'DrawResearchCombatCards':
      return 'draw 3 combat cards'
    case 'PassResearchStep':
      return 'pass (research step)'
    case 'PurchaseTechnology': {
      // Cost resolved from the catalog by tech name (every copy of a design shares one printed
      // cost, paid once) — falls back to the bare name on a catalog miss rather than a false cost.
      const cost = ctx.catalog ? buildCostOf(cmd, ctx.catalog, ctx.view) : undefined
      return cost
        ? `purchase technology "${cmd.techName}" (paying ${cost.mineral} mineral ${cost.gas} gas)`
        : `purchase technology "${cmd.techName}"`
    }
    case 'ChooseSpecialResearchCapability':
      // `TECH_CARD_TO_HAND` is not a phrase — spell both enum values out. rulesEngine 1b171ae:
      // a design's purchased copies aren't fungible, so TECH_CARD_TO_HAND's `card` must be named
      // in the label — otherwise two candidates for two different physical copies render as
      // identical, indistinguishable menu leaves.
      return cmd.choice === 'DRAW_EVENT_CARD'
        ? 'draw an event card'
        : `take ${cmd.card != null ? labelCard(cmd.card, ctx.catalog) : 'a purchased tech card'} to hand`

    // ── Event-card commands (M11.1–M11.6, doc 03 §2.3) ────────────────────────────
    // Every one of these names an `EventCardId`; the card's PRINTED NAME leads and the effect
    // follows, so the menu reads `use #15 Preemptive Action: place a BUILD order on Char` rather
    // than `use event card #15`. All of them refer to a card the acting player holds Revealed or
    // in his own (public) play area, so naming it leaks nothing.
    case 'UseEventCardStartOfBattleAbility':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: its start-of-battle ability`
    case 'UseRetreatEventCard':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: cancel the battle, retreating to area ${cmd.destAreaIndex}`
    case 'UseAdaptiveStrategy':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: draw two, choose one on skirmish ${cmd.skirmishIndex}`
    case 'ChooseAdaptiveStrategyCard':
      return `play ${labelCard(cmd.chosen, ctx.catalog)} of the two drawn (skirmish ${cmd.skirmishIndex})`
    case 'UseIndustrialStrategy': {
      // Cost comes from the card's own effect data via `buildCostOf` — never a hard-coded literal.
      const cost = ctx.catalog ? buildCostOf(cmd, ctx.catalog) : undefined
      const price = cost ? ` (paying ${cost.mineral} mineral ${cost.gas} gas)` : ''
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: buy a conquest point${price}`
    }
    case 'UseProgressiveStrategy':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: draw the top event card`
    case 'UseSpecializedStrategy':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: recover ${cmd.cards.length} combat card(s)`
    case 'DeclineStrategyChoice':
      return `decline ${labelEventCard(cmd.card, ctx.catalog)}'s offer this Regrouping phase`
    case 'UsePreemptiveAction':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: place a ${cmd.special ? 'special ' : ''}${cmd.type} order on ${planetName(cmd.planet, ctx)}`
    case 'DeclinePreemptiveAction':
      return 'decline the Preemptive Action bonus order'
    case 'UseUnexpectedAction':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: place a ${cmd.special ? 'special ' : ''}${cmd.type} order on ${planetName(cmd.planet, ctx)}`
    case 'DeclineUnexpectedAction':
      return 'decline the Unexpected Action bonus order'
    case 'UseDoubleTime':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: recall workers before executing ${labelOrder(cmd.order)}`

    // ── Brood War (engine BW1-BW10) ──────────────────────────────────────────
    case 'ChooseLeadershipCard':
      return `commit ${leadershipCardName(cmd.card, ctx)}${leadershipResolutionSuffix(cmd.resolution, ctx)}`
    case 'BuildUnitOntoLeadershipCard':
      return `build ${unitName(cmd.unit, ctx)} onto ${leadershipCardName(cmd.card, ctx)}${discountSuffix(cmd.useSpecialDiscount)}${tokenPaymentSuffix(cmd.payment)}`
    case 'MoveUnitsFromLeadershipCard':
      return `bring ${unitListLabel(cmd.units, ctx)} in from a Leadership card to area ${cmd.areaIndex}`
    case 'UseConclaveFleetReaction':
      return `use Conclave Fleet: move ${unitListLabel(cmd.units, ctx)} to ${areaName(cmd.planet, cmd.areaIndex, ctx)}`
    case 'DeclineOrderRevealReaction':
      return 'decline your reaction to the revealed order'
    case 'UseMaelstromReaction':
      return `use Maelstrom (${labelCard(cmd.card, ctx.catalog)}) to block the revealed Mobilize order`
    case 'Forfeit':
      return 'forfeit the game'
    case 'Undo':
      return 'take back your last move'
    case 'MoveFactionChoice':
      return cmd.last ? 'choose your faction after the others' : 'choose your faction in your normal turn'
    case 'ChooseRegroupingResourceTokens':
    case 'TakeOwedResourceTokens':
      return `take ${resourceTokensLabel(cmd.tokens)}`
    case 'UndepleteResourceCards':
      return cmd.cards.length === 0
        ? 'decline to un-deplete any resource cards'
        : `un-deplete ${cmd.cards.map((c) => resourceAreaName(c, ctx)).join(', ')}`
    case 'PlaceInstallation':
      return `place your installation in ${areaName(cmd.planet, cmd.areaIndex, ctx)}`
    case 'UseWarpGateRelocation':
      return `warp ${unitListLabel(cmd.units, ctx)} to ${areaName(cmd.planet, cmd.areaIndex, ctx)}`
    case 'DeclineWarpGateRelocation':
      return 'decline the Warp Gate relocation'
    case 'UseDefendOrder':
      return `use your Defend order on ${areaName(cmd.planet, cmd.areaIndex, ctx)}`
    case 'MoveUnitForDefend':
      return `move ${unitLabel(cmd.unit, ctx)} into the defended area`
    case 'TransportUnitForDefend':
      return `transport ${unitLabel(cmd.unit, ctx)} via ${routeLabel(cmd.route, ctx)} into the defended area`
    case 'PassDefendMoveUnits':
      return 'finish the Defend order and place the guard token'
    case 'UseGuardToken':
      return `spend guard token #${cmd.token.index} for the health bonus`
    case 'UseDefensiveModule':
      return `use the Defensive module: swap ${unitLabel(cmd.unitA, ctx)} with ${unitLabel(cmd.unitB, ctx)}`
    case 'ChooseCollateralDamageTarget':
      return `Collateral Damage in skirmish ${cmd.skirmishIndex}: destroy ${collateralDamageLabel(cmd.choice)}`
    case 'ChooseForcedDestroyTarget':
      return `destroy ${unitLabel(cmd.target, ctx)} (forced, skirmish ${cmd.skirmishIndex})`
    case 'ChooseStartOfBattleForcedDestroyTarget':
      return `destroy ${unitLabel(cmd.target, ctx)} (forced, start of battle)`
    case 'UseRecharge':
      return `use Recharge in skirmish ${cmd.skirmishIndex}`
    case 'DeclineRecharge':
      return `decline Recharge in skirmish ${cmd.skirmishIndex}`
    case 'UseInfestCommandCenterSwap':
      return `use Infest Command Center: take ${labelBase(cmd.target)}`
    case 'DeclineInfestCommandCenterSwap':
      return 'decline Infest Command Center'
    case 'PlaceHero':
      return `place your hero from ${leadershipCardName(cmd.card, ctx)} in ${areaName(cmd.planet, cmd.areaIndex, ctx)}${
        cmd.destroyedForFigure ? `, destroying ${unitLabel(cmd.destroyedForFigure, ctx)} to free the figure` : ''
      }`
    case 'RespawnHero':
      return `respawn your hero in ${areaName(cmd.planet, cmd.areaIndex, ctx)}${
        cmd.destroyedForFigure ? `, destroying ${unitLabel(cmd.destroyedForFigure, ctx)} to free the figure` : ''
      }`
    case 'DeclineHeroRespawn':
      return 'decline the hero respawn'
    case 'ChooseHeroRetaliationTarget':
      return `hero retaliation: destroy ${heroRetaliationLabel(cmd.target, ctx)}`
    case 'DeclineHeroRetaliation':
      return 'decline the hero retaliation'
    case 'ResearchFreeHeroTechnology':
      return "research your hero's free Technology"
    case 'DeclineFreeHeroTechnology':
      return 'decline the free Technology'
    case 'SearchCombatDeck':
      return `search your Combat deck and take ${labelCard(cmd.card, ctx.catalog)}`
    case 'UseHeroStartOfBattleAbility':
      return `use ${unitLabel(cmd.hero, ctx)}'s start-of-battle ability`

    // ── Brood War: Stage II/III Leadership cards (engine BW10.11-BW11) ────────
    case 'BuildFreeWorker':
      return `build a free worker (Make Do With Little, ${labelOrder(cmd.order)})`
    case 'BuildFreeTransport':
      return `build a free transport on ${routeLabel(cmd.route, ctx)} (Make Do With Little, ${labelOrder(cmd.order)})`
    case 'PlaceConquestPointToken':
      return `place a special conquest-point token in ${areaName(cmd.planet, cmd.areaIndex, ctx)}`
    case 'RotateOrderStack':
      return `move the bottom order token on ${planetName(cmd.planet, ctx)} to the top of its stack`
    case 'DeclineOrderStackRotation':
      return 'decline the order-stack rotation'
    case 'PlaceFreeLeadershipUnit':
      return `place a free ${unitName(cmd.unit, ctx)} in ${areaName(cmd.planet, cmd.areaIndex, ctx)}`
    case 'ChoosePsiDisruptorPlanet':
      return `Psi-Disruptor: force every opponent off ${planetName(cmd.planet, ctx)}`
    case 'RetreatFromPsiDisruptor':
      return `retreat ${unitListLabel(cmd.units ?? [], ctx)} via ${routeLabel(cmd.route, ctx)} to area ${cmd.destAreaIndex}`
    case 'UseReturnToAiur': {
      const destroyed = cmd.destroyedFirst ?? []
      const first = destroyed.length > 0
        ? `destroy ${destroyed.map((t) => labelTransport(t)).join(', ')} first, then `
        : ''
      const routes = cmd.routes ?? []
      return routes.length === 0
        ? `Return To Aiur: ${first}place no transports`
        : `Return To Aiur: ${first}place ${routes.length} transport(s) on ${routeListLabel(routes, ctx)}`
    }
    case 'UseUltimateSacrifice':
      return `Ultimate Sacrifice: sacrifice ${unitLabel(cmd.sacrificed, ctx)} and wipe area ${cmd.areaIndex} of its planet`
    case 'DeclineBonusOrderPlacement':
      return 'skip your bonus order placement'
    case 'UseDesperateMeasures':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: execute ${labelOrder(cmd.order)} outside your Special Order Pool`
    case 'UseSubtlePlanning':
      return `use ${labelEventCard(cmd.card, ctx.catalog)}: choose your Leadership card after everyone else reveals`
  }
}

/**
 * Label for one distinct field value at a menu drill-down level (grouping.ts). `meta` names the
 * command type + field the value came from — needed for exactly one case so far: B3's
 * `Retreat.route` level, whose `routeId` kind means something different from every OTHER
 * `routeId` groupBy field (`BuildTransport`/`TransportUnit`'s "which route to use", a plain
 * `labelRoute`) — here a present route means "which planet do I end up on", so the label must
 * name the destination planet instead. Every other field kind ignores `meta`.
 */
export function labelFieldValue(
  kind: FieldSpec['kind'],
  value: unknown,
  ctx: LabelCtx,
  meta?: { type?: CommandType; fieldName?: string },
): string {
  if (meta?.type === 'Retreat' && meta.fieldName === 'route') {
    // `== null` on purpose: the codec's Optional convention is value-or-`null`, but a command
    // rebuilt by the composer (or an older/newer server) can leave the key off entirely, and
    // "absent" means exactly what `null` means here. Reading only `=== null` sent `undefined`
    // down the present-route path and produced the drill level `rundefined`.
    const route = value as RouteId | null | undefined
    return route == null ? `stay on ${retreatDestinationName(null, ctx)}` : retreatDestinationName(route, ctx)
  }
  // Same class of bug as `PlacePlanet`'s attachment side: a groupBy field the wire does not carry
  // (an optional the engine sent as null, or one whose component the engine renamed under us)
  // would otherwise fall through to `String(value)` — a menu level literally labelled `undefined`
  // — or to `JSON.stringify(undefined)`, which returns the VALUE `undefined` typed as `string`
  // and prints the same way one interpolation later. Name the gap instead of rendering it.
  if (value === undefined || value === null) return '(none)'
  switch (kind) {
    case 'planetId':
      return planetName(value as string, ctx)
    case 'unitId':
      return unitLabel(value as Parameters<typeof labelUnit>[0], ctx)
    case 'orderId':
      return labelOrder(value as Parameters<typeof labelOrder>[0])
    case 'baseId':
      return labelBase(value as Parameters<typeof labelBase>[0])
    case 'transportId':
      return labelTransport(value as Parameters<typeof labelTransport>[0])
    case 'routeId':
      return routeLabel(value as number, ctx)
    case 'routeEndpoint':
      return labelEndpoint(value as Parameters<typeof labelEndpoint>[0], ctx.catalog)
    case 'cardId':
      return labelCard(value as number, ctx.catalog)
    case 'eventCardId':
      return labelEventCard(value as number, ctx.catalog)
    case 'eventCardIdList':
      // The list-valued group key of doc 03 §5.2: `PlayEventCard.cards` is a SET on the wire, so
      // the drill level reads as the cards themselves — `#12 Stalling Tactic + #37 Rich Vein`.
      // Sorted, so the label matches grouping.ts's order-insensitive key.
      return (
        [...((value as EventCardId[]) ?? [])]
          .sort((a, b) => a - b)
          .map((c) => labelEventCard(c, ctx.catalog))
          .join(' + ') || 'no event card'
      )
    case 'resourceCardId':
      return labelResourceCard(value as Parameters<typeof labelResourceCard>[0], ctx.catalog)
    // ── Brood War (engine BW1-BW10) ────────────────────────────────────────
    // Every one of these is a groupBy field on at least one command, so a missing case here is
    // not cosmetic: it is a menu whose levels all read `[object Object]`, which is exactly what
    // shipped in the first Brood War catch-up. `ChooseLeadershipCard`, `UseGuardToken`,
    // `ChooseCollateralDamageTarget`, `ChooseHeroRetaliationTarget` and
    // `BuildUnitOntoLeadershipCard` are the five affected.
    case 'leadershipCardId':
      return leadershipCardName(value as LeadershipCardId, ctx)
    case 'guardTokenId':
      return `guard token #${(value as GuardTokenId).index}`
    case 'collateralDamageChoice':
      return collateralDamageLabel(value as CollateralDamageChoice)
    case 'heroRetaliationTarget':
      return heroRetaliationLabel(value as HeroRetaliationTarget, ctx)
    case 'leadershipCardResolution':
      // The suffix form reads "(taking 2 mineral)" — as a drill LEVEL it wants the bare phrase,
      // so the parenthetical wrapper is stripped rather than a second formatter written.
      return leadershipResolutionSuffix(value as LeadershipCardResolution, ctx).trim().replace(/^\(|\)$/g, '')
        || '(no extra choice)'
    case 'areaResourceCardIdSet': {
      const areas = (value as AreaResourceCardId[]) ?? []
      // The engine's decline convention for `UndepleteResourceCards` is the EMPTY set, so an
      // empty level is a real, selectable choice and must say what it means.
      return areas.length === 0
        ? 'none (decline)'
        : areas.map((a) => resourceAreaName(a, ctx)).join(', ')
    }
    case 'resourceTokenMap':
      return resourceTokensLabel((value as MapEntry<ResourceType, number>[]) ?? [])
    case 'transportIdSet': {
      const transports = (value as TransportId[]) ?? []
      return transports.length === 0 ? 'none' : transports.map((t) => labelTransport(t)).join(', ')
    }
    case 'routeIdSet':
      return routeListLabel((value as RouteId[]) ?? [], ctx)
    case 'attachment':
    case 'upgrade':
    case 'payment':
      return JSON.stringify(value)
    case 'eventCardResolutionMap':
      return JSON.stringify(value)
    case 'enum':
    case 'int':
    case 'intList':
    case 'unitIdList':
    case 'cardIdSet':
    case 'bool':
    case 'playerId':
    default:
      return String(value)
  }
}
