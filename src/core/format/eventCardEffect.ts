// One human sentence per `EventCardEffectJson` variant (iteration 5 doc 04 §5) — the
// *mechanical* gloss underneath `EventCardDef.cardText`, which carries the real printed
// wording and should always lead. Written once and shared by the `eventcards` screen
// (`format/eventcards.ts`) and doc 03's resolution editor, per doc 04 §5's "write it once"
// instruction — do not fork a second copy of this switch.
//
// Degrades like every other formatter in this module: an unrecognized `kind` (a future
// catalog addition this console hasn't been taught yet) falls back to the kind name plus
// whatever of its known numeric fields are actually present, rather than throwing or
// printing nothing.

import type { EventCardEffectJson } from '../model/catalog.js'
import { labelCost } from './idLabels.js'

const KNOWN_NUMERIC_FIELDS = [
  'amount',
  'conquestPoints',
  'maxCards',
  'transportRouteCount',
  'maxAreas',
  'maxUnits',
  'maxTransportsToRelocate',
] as const

export function describeEffect(effect: EventCardEffectJson): string {
  switch (effect.kind) {
    case 'IncreasesCombatCardHandLimit':
      return `hand limit +${effect.amount ?? '?'}`
    case 'GrantsBonusCombatCardDrawWhenStartingBattle':
      return 'draws one extra combat card when starting a battle'
    case 'GrantsBonusCombatCardDrawWhenBattledAgainst':
      return 'draws one extra combat card when battled against'
    case 'IncreasesEventCardsExecutedPerRegroupingPhase':
      return `may execute ${effect.amount ?? '?'} event card(s) per Regrouping phase`
    case 'OffersDrawTwoChooseOneFromDeck':
      return 'may draw two cards from the deck and keep one'
    case 'OffersConquestPointForResourceCostAtRegroupingOpen':
      return `may pay ${effect.cost ? labelCost(effect.cost) : '?'} for ${effect.conquestPoints ?? '?'} conquest point(s) at Regrouping-phase open`
    case 'OffersEventCardDrawAtRegroupingOpen':
      return 'may draw an event card at Regrouping-phase open'
    case 'OffersCombatCardRecoveryAtRegroupingOpen':
      return `may recover up to ${effect.maxCards ?? '?'} combat card(s) at Regrouping-phase open`
    case 'IgnoresResearchModuleCapForSpecialOrders':
      return 'special orders ignore the R&D-module cap'
    case 'GainUnits':
      return `grants a choice of units (${effect.options?.length ?? '?'} option(s))`
    case 'GainUnitsOrTransports':
      return `grants a choice of units or up to ${effect.transportRouteCount ?? '?'} transport(s)`
    case 'DepleteAreas':
      return `may deplete up to ${effect.maxAreas ?? '?'} area(s)`
    case 'GrantsWorkersAndOptionallyUndepletesArea':
      return 'grants workers, optionally undepleting an area'
    case 'RelocatesOrGrantsTransports':
      return `may relocate or grant up to ${effect.maxTransportsToRelocate ?? '?'} transport(s)`
    case 'DestroysTransportsOnChosenRoute':
      return 'destroys every transport on a chosen route'
    case 'SwapsZAxisRouteEndpoints':
      return 'swaps the endpoints of two z-axis routes'
    case 'RelocatesUpToNUnitsToAnyPlanet':
      return `may relocate up to ${effect.maxUnits ?? '?'} unit(s) to any planet`
    case 'GrantsBuildingOrModule':
      return 'grants a building or module'
    case 'GrantsTechnology':
      return 'grants a technology'
    case 'GrantsBonusOrderAtPlanningPhaseOpen':
      return 'grants a bonus order at Planning-phase open'
    case 'GrantsBonusOrderAtPlanningPhaseClose':
      return 'grants a bonus order at Planning-phase close'
    case 'AllowsWorkersRecalledBeforeOrderExecution':
      return 'lets workers be recalled before order execution'
    case 'DiscardsOpponentsEventCard':
      return "discards an opponent's play-area event card"
    case 'StealsAndExecutesOpponentsEventCard':
      return "steals and executes an opponent's play-area event card"
    case 'DrawsAndExecutesTopEventCard':
      return 'draws and executes the top event card'
    case 'GrantsConquestPointAndReshufflesIntoDeck':
      return 'grants a conquest point and reshuffles this card back into the event deck'
    case 'OffersConquestPointOrExecutesAnotherEventCard':
      return 'may take a conquest point, or execute another event card instead'
    default:
      return describeUnknownEffect(effect)
  }
}

function describeUnknownEffect(effect: EventCardEffectJson): string {
  const fields = KNOWN_NUMERIC_FIELDS.filter((f) => typeof effect[f] === 'number').map((f) => `${f}=${effect[f]}`)
  return fields.length > 0 ? `${effect.kind} (${fields.join(', ')})` : String(effect.kind)
}
