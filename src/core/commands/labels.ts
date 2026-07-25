// Human labels for commands and for menu drill-down levels. One readable line per command
// type (labelCommand) and one label per distinct grouped field value (labelFieldValue),
// reusing format/idLabels.ts wherever an id is involved. No ANSI, no Node.

import type { Command } from '../model/commands.js'
import type { NavigationRoute, RedactedOrder } from '../model/view.js'
import type { MapEntry, OrderId, PlanetId } from '../model/ids.js'
import type { CatalogIndex } from '../catalogIndex.js'
import type { FieldSpec } from './catalogOfCommands.js'
import {
  labelBase,
  labelCard,
  labelEndpoint,
  labelEventCard,
  labelOrder,
  labelResourceCard,
  labelRoute,
  labelTransport,
  labelUnit,
} from '../format/idLabels.js'

export interface LabelCtx {
  catalog?: CatalogIndex
  routes?: NavigationRoute[]
  /** The viewer's `PlayerView.orderStacks` — lets `RevealOrder` name the order's planet. */
  orderStacks?: MapEntry<PlanetId, RedactedOrder[]>[]
}

function planetName(id: string, ctx: LabelCtx): string {
  return ctx.catalog ? ctx.catalog.planetName(id) : id
}

function unitName(id: string, ctx: LabelCtx): string {
  return ctx.catalog ? ctx.catalog.unitName(id) : id
}

function routeLabel(id: number, ctx: LabelCtx): string {
  return labelRoute(id, ctx.routes, ctx.catalog)
}

/**
 * The planet a face-down order sits on is public (everyone can see WHERE a token is, just
 * not what it is, PLAN-BG-060) — but `PlayerView.orderStacks` only exposes it structurally,
 * as `{planet -> RedactedOrder[]}` with each `RedactedOrder` carrying just `owner` (never the
 * disambiguating `type`/`special`/`index` that make up its `OrderId`). Recover it by counting:
 * flatten `ctx.orderStacks` in order, keep only entries owned by `order.owner`, and take the
 * one at `order.index` — the same relative ordering `LegalCommandGenerator` builds candidate
 * `RevealOrder`s in. Returns `undefined` (never a raw id) whenever it can't be resolved —
 * missing catalog/context, or an index outside the flattened, owner-filtered list.
 */
function orderPlanetName(order: OrderId, ctx: LabelCtx): string | undefined {
  if (!ctx.catalog || !ctx.orderStacks) return undefined
  const catalog = ctx.catalog
  let i = 0
  for (const stack of ctx.orderStacks) {
    for (const redacted of stack.value) {
      if (redacted.owner !== order.owner) continue
      if (i === order.index) return catalog.planetName(stack.key)
      i++
    }
  }
  return undefined
}

/** One readable, past-imperative line describing what submitting `cmd` would do. */
export function labelCommand(cmd: Command, ctx: LabelCtx): string {
  switch (cmd['@type']) {
    case 'ChooseFaction':
      return `choose faction ${cmd.faction}`
    case 'PlacePlanet': {
      if (!cmd.attachment) return `place planet ${planetName(cmd.planet, ctx)} (center)`
      const a = cmd.attachment
      return `place planet ${planetName(cmd.planet, ctx)}, attached to ${planetName(a.existingPlanet, ctx)}/${a.existingSide} (via its ${a.newPlanetPrintedSide} side)`
    }
    case 'PlaceBase':
      return `place a base on ${planetName(cmd.planet, ctx)} area ${cmd.areaIndex}`
    case 'DeclineBasePlacement':
      return 'decline the base decision'
    case 'PlaceZAxisRoute':
      return `place a z-axis route ${labelEndpoint(cmd.majorEnd, ctx.catalog)} ↔ ${labelEndpoint(cmd.minorEnd, ctx.catalog)}`
    case 'PlaceStartingForces':
      return `place starting forces (transport via ${routeLabel(cmd.transportRoute, ctx)})`
    case 'PlaceOrder':
      return `place a ${cmd.type} order on ${planetName(cmd.planet, ctx)}`
    case 'RevealOrder': {
      // The wire OrderId unavoidably carries type/special (identity, per the engine
      // contract) — but the order is still FACE-DOWN at this point (PLAN-BG-060: hidden
      // even from its owner), so the label must not echo them. Index, plus the planet it
      // sits on (public knowledge) when ctx.orderStacks/catalog let us resolve it.
      const planet = orderPlanetName(cmd.order, ctx)
      return `reveal your face-down order (#${cmd.order.index})${planet ? ` on ${planet}` : ''}`
    }
    case 'ExecuteOrder':
      return `execute ${labelOrder(cmd.order)}`
    case 'TakeEventCardOption':
      return `take an event card instead of executing ${labelOrder(cmd.order)}`
    case 'PassBuildStep':
      return `pass the current build step (${labelOrder(cmd.order)})`
    case 'BuildWorkers':
      return `build ${cmd.count} worker(s) (${labelOrder(cmd.order)})`
    case 'BuildTransport':
      return `build a transport on ${routeLabel(cmd.route, ctx)} (${labelOrder(cmd.order)})`
    case 'BuildUnit':
      return `build ${unitName(cmd.unit, ctx)} in area ${cmd.areaIndex}`
    case 'BuildBase':
      return `build a base in area ${cmd.areaIndex}`
    case 'PurchaseBuildingOrModule': {
      const u = cmd.upgrade
      const what =
        u['@kind'] === 'Building'
          ? ctx.catalog?.building(u.id)?.printedName ?? u.id
          : `${u.id.race} ${u.id.type} module`
      return `purchase ${what}`
    }
    case 'MoveUnit':
      return `move ${labelUnit(cmd.unit, ctx.catalog)} to area ${cmd.destAreaIndex}`
    case 'TransportUnit':
      return `transport ${labelUnit(cmd.unit, ctx.catalog)} via ${routeLabel(cmd.route, ctx)} to area ${cmd.destAreaIndex}`
    case 'LiftBase':
      return `lift ${labelBase(cmd.base)} to area ${cmd.destAreaIndex}`
    case 'PassMobilizeStep':
      return `pass the mobilize step (${labelOrder(cmd.order)})`
    case 'DestroyUnit':
      return `destroy ${labelUnit(cmd.unit, ctx.catalog)}`
    case 'DestroyBase':
      return `destroy ${labelBase(cmd.base)}`
    case 'DestroyTransport':
      return `destroy ${labelTransport(cmd.transport)}`
    case 'PlayEventCard':
      return `play ${labelEventCard(cmd.card, ctx.catalog)}`
    case 'DeclineEventCards':
      return 'decline event cards'
    case 'DiscardCombatCards':
      return `discard ${cmd.cards.length} card(s)`
    case 'PairSkirmish':
      return `pair ${labelUnit(cmd.attackerUnit, ctx.catalog)} vs ${labelUnit(cmd.defenderUnit, ctx.catalog)}`
    case 'UnpairSkirmish':
      return `unpair skirmish ${cmd.skirmishIndex}`
    case 'ConfirmArrangement':
      return 'confirm skirmish arrangement'
    case 'AssignSupport':
      return `assign ${labelUnit(cmd.supportingUnit, ctx.catalog)} to support skirmish ${cmd.skirmishIndex}`
    case 'UnassignSupport':
      return `unassign ${labelUnit(cmd.supportingUnit, ctx.catalog)} from support`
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
      return `choose ${labelUnit(cmd.target, ctx.catalog)} as the skirmish ${cmd.skirmishIndex} target`
    case 'Retreat': {
      const via = cmd.route != null ? ` (via ${routeLabel(cmd.route, ctx)})` : ''
      return `retreat ${cmd.units.length} unit(s) to area ${cmd.destAreaIndex}${via}`
    }
    case 'PassStartOfBattleAbilities':
      return 'pass on start-of-battle abilities'
    case 'UseStartOfBattleAbility':
      return `use start-of-battle ability ${labelCard(cmd.ability, ctx.catalog)}`
    case 'UseConsume':
      return cmd.unitToDestroy != null
        ? `use Consume, destroying ${labelUnit(cmd.unitToDestroy, ctx.catalog)}`
        : 'use Consume, destroying a worker'
    case 'WithdrawCloakedUnit':
      return `withdraw the cloaked unit from skirmish ${cmd.skirmishIndex} to area ${cmd.destAreaIndex}`
    case 'DeclineCloakWithdrawal':
      return `decline the cloaked withdrawal on skirmish ${cmd.skirmishIndex}`
    case 'ChooseEndOfDestroyUnitsCasualty':
      return `choose ${labelUnit(cmd.target, ctx.catalog)} as the skirmish ${cmd.skirmishIndex} casualty`
    case 'UseRecall':
      return `recall ${labelUnit(cmd.unit, ctx.catalog)} to area ${cmd.destAreaIndex}`
    case 'ChooseSplashCasualty':
      return `choose ${labelUnit(cmd.target, ctx.catalog)} as the splash casualty`
  }
}

/** Label for one distinct field value at a menu drill-down level (grouping.ts). */
export function labelFieldValue(kind: FieldSpec['kind'], value: unknown, ctx: LabelCtx): string {
  switch (kind) {
    case 'planetId':
      return planetName(value as string, ctx)
    case 'unitId':
      return labelUnit(value as Parameters<typeof labelUnit>[0], ctx.catalog)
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
    case 'resourceCardId':
      return labelResourceCard(value as Parameters<typeof labelResourceCard>[0], ctx.catalog)
    case 'attachment':
    case 'upgrade':
    case 'payment':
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
