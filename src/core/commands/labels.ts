// Human labels for commands and for menu drill-down levels. One readable line per command
// type (labelCommand) and one label per distinct grouped field value (labelFieldValue),
// reusing format/idLabels.ts wherever an id is involved. No ANSI, no Node.

import type { Command, CommandType } from '../model/commands.js'
import type { NavigationRoute } from '../model/view.js'
import type { PlanetId, RouteId } from '../model/ids.js'
import type { CatalogIndex } from '../catalogIndex.js'
import type { FieldSpec } from './catalogOfCommands.js'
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

/** ` (−1 resource, special order discount)` when a build/purchase command used its M10.4
 *  special-order discount — the only thing that distinguishes two otherwise-identical sibling
 *  menu leaves offered for the same build (one with the discount applied, one without). */
function discountSuffix(useSpecialDiscount: boolean): string {
  return useSpecialDiscount ? ' (−1 resource, special order discount)' : ''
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

/** Just the destination's printed name (or the `labelRoute` fallback) — no "stay on" wrapping;
 *  used by `labelCommand`'s Retreat case, which already reads "retreat N unit(s) to <this> area M". */
function retreatDestinationName(route: RouteId | null, ctx: LabelCtx): string {
  const planetId = retreatDestinationPlanetId(route, ctx)
  if (planetId !== undefined) return planetName(planetId, ctx)
  if (route === null) return 'the battle planet'
  return routeLabel(route, ctx)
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
    case 'PlaceOrder': {
      // M10.4 (`SPO-BG-*`): the label must now show `special` — placing your OWN order is not a
      // reveal, so unlike `labelOrder`'s face-down redaction rule, showing it here leaks nothing.
      const kind = cmd.special ? 'special ' : ''
      return `place a ${kind}${cmd.type} order on ${planetName(cmd.planet, ctx)}`
    }
    case 'RevealOrder':
      // The wire OrderId unavoidably carries type/special (identity, per the engine contract) —
      // but the order is still FACE-DOWN here (PLAN-BG-060: hidden even from its owner), so the
      // label must not echo them. It also must NOT name the planet: a face-down order's
      // type↔planet binding is exactly the memory element the engine withholds from every viewer
      // (docs/architecture.md §6), and `orderStacks` (owner + stack position only) cannot recover
      // which specific OrderId sits where. Earlier code guessed by treating `OrderId.index` as a
      // global per-owner counter, but it is minted per (owner, type, special) — so two orders of
      // different types both read `#0` and mapped to the wrong planet. The bare index remains as a
      // weak, non-leaking disambiguator between the viewer's own reveal choices.
      return `reveal your face-down order (#${cmd.order.index})`
    case 'ExecuteOrder':
      return `execute ${labelOrder(cmd.order)}`
    case 'TakeEventCardOption':
      return `take an event card instead of executing ${labelOrder(cmd.order)}`
    case 'PassBuildStep':
      return `pass the current build step (${labelOrder(cmd.order)})`
    case 'BuildWorkers':
      return `build ${cmd.count} worker(s) (${labelOrder(cmd.order)})${discountSuffix(cmd.useSpecialDiscount)}`
    case 'BuildTransport':
      return `build a transport on ${routeLabel(cmd.route, ctx)} (${labelOrder(cmd.order)})${discountSuffix(cmd.useSpecialDiscount)}`
    case 'BuildUnit':
      return `build ${unitName(cmd.unit, ctx)} in area ${cmd.areaIndex}${discountSuffix(cmd.useSpecialDiscount)}`
    case 'BuildBase':
      return `build a base in area ${cmd.areaIndex}${discountSuffix(cmd.useSpecialDiscount)}`
    case 'PurchaseBuildingOrModule': {
      const u = cmd.upgrade
      const what =
        u['@kind'] === 'Building'
          ? ctx.catalog?.building(u.id)?.printedName ?? u.id
          : `${u.id.race} ${u.id.type} module`
      return `purchase ${what}${discountSuffix(cmd.useSpecialDiscount)}`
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
    case 'PlayEventCard': {
      // M11.2–M11.6 reshape: `cards`/`resolutions` replace the old single `card` field — see
      // docs/design/05-command-layer.md and doc 03 for the real combinatorial-collapse editor;
      // this is a placeholder label naming the cards only.
      const names = cmd.cards.map((c) => labelEventCard(c, ctx.catalog)).join(', ')
      return cmd.cards.length > 0 ? `play ${names}` : 'play event card(s)'
    }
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
      // B3 (07-live-defects.md §B3): name the destination PLANET, not just the bare area index —
      // two different planets' "area 1" are otherwise indistinguishable and the choice is
      // irreversible once submitted.
      const dest = retreatDestinationName(cmd.route, ctx)
      return `retreat ${cmd.units.length} unit(s) to ${dest} area ${cmd.destAreaIndex}`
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

    // ── Research order sub-steps (M10.2/M10.4, doc 02 §2) ─────────────────────────
    case 'DrawResearchCombatCards':
      return 'draw 3 combat cards'
    case 'PassResearchStep':
      return 'pass (research step)'
    case 'PurchaseTechnology': {
      // Cost resolved from the catalog by tech name (every copy of a design shares one printed
      // cost, paid once) — falls back to the bare name on a catalog miss rather than a false cost.
      const cost = ctx.catalog ? buildCostOf(cmd, ctx.catalog) : undefined
      return cost
        ? `purchase technology "${cmd.techName}" (paying ${cost.mineral} mineral ${cost.gas} gas)`
        : `purchase technology "${cmd.techName}"`
    }
    case 'ChooseSpecialResearchCapability':
      // `TECH_CARD_TO_HAND` is not a phrase — spell both enum values out.
      return cmd.choice === 'DRAW_EVENT_CARD' ? 'draw an event card' : 'take a purchased tech card to hand'

    // ── Battle-modifier Event cards (M11.1) — placeholder labels; doc 03's job to polish ──
    case 'UseEventCardStartOfBattleAbility':
      return `use start-of-battle Event card ${labelEventCard(cmd.card, ctx.catalog)}`
    case 'UseRetreatEventCard':
      return `use retreat Event card ${labelEventCard(cmd.card, ctx.catalog)} to area ${cmd.destAreaIndex}`

    // ── Strategy family + Adaptive Strategy (M11.2) — placeholder labels ──
    case 'UseAdaptiveStrategy':
      return `use Adaptive Strategy on skirmish ${cmd.skirmishIndex}`
    case 'ChooseAdaptiveStrategyCard':
      return `choose the Adaptive Strategy card for skirmish ${cmd.skirmishIndex}`
    case 'UseIndustrialStrategy':
      return `use Industrial Strategy (${labelEventCard(cmd.card, ctx.catalog)})`
    case 'UseProgressiveStrategy':
      return `use Progressive Strategy (${labelEventCard(cmd.card, ctx.catalog)})`
    case 'UseSpecializedStrategy':
      return `use Specialized Strategy (${labelEventCard(cmd.card, ctx.catalog)}), recovering ${cmd.cards.length} card(s)`
    case 'DeclineStrategyChoice':
      return `decline the strategy-card choice (${labelEventCard(cmd.card, ctx.catalog)})`

    // ── Planning-phase & pre-execution Event cards (M11.6) — placeholder labels ──
    case 'UsePreemptiveAction':
      return `use Preemptive Action ${labelEventCard(cmd.card, ctx.catalog)} on ${planetName(cmd.planet, ctx)}`
    case 'DeclinePreemptiveAction':
      return 'decline a Preemptive Action'
    case 'UseUnexpectedAction':
      return `use Unexpected Action ${labelEventCard(cmd.card, ctx.catalog)} on ${planetName(cmd.planet, ctx)}`
    case 'DeclineUnexpectedAction':
      return 'decline an Unexpected Action'
    case 'UseDoubleTime':
      return `use Double Time (${labelEventCard(cmd.card, ctx.catalog)})`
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
    const route = value as RouteId | null
    return route === null ? `stay on ${retreatDestinationName(null, ctx)}` : retreatDestinationName(route, ctx)
  }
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
