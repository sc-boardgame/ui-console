// `describeEffect` is the one place a typed `EventCardEffect` becomes a sentence (iteration 5
// doc 04 §5) — shared by `eventcards.ts` and doc 03's resolution editor. Covered per variant,
// plus the raw-fallback case for a `kind` this console hasn't been taught yet.

import { describe, expect, it } from 'vitest'
import { describeEffect } from './eventCardEffect.js'
import type { EventCardEffectJson } from '../model/catalog.js'

describe('describeEffect', () => {
  it('IncreasesCombatCardHandLimit', () => {
    expect(describeEffect({ kind: 'IncreasesCombatCardHandLimit', amount: 1 })).toBe('hand limit +1')
  })

  it('GrantsBonusCombatCardDrawWhenStartingBattle', () => {
    expect(describeEffect({ kind: 'GrantsBonusCombatCardDrawWhenStartingBattle' })).toContain('extra combat card')
  })

  it('GrantsBonusCombatCardDrawWhenBattledAgainst', () => {
    expect(describeEffect({ kind: 'GrantsBonusCombatCardDrawWhenBattledAgainst' })).toContain('battled against')
  })

  it('IncreasesEventCardsExecutedPerRegroupingPhase', () => {
    expect(describeEffect({ kind: 'IncreasesEventCardsExecutedPerRegroupingPhase', amount: 2 })).toBe(
      'may execute 2 event card(s) per Regrouping phase',
    )
  })

  it('OffersDrawTwoChooseOneFromDeck', () => {
    expect(describeEffect({ kind: 'OffersDrawTwoChooseOneFromDeck' })).toContain('draw two cards')
  })

  it('OffersConquestPointForResourceCostAtRegroupingOpen', () => {
    const text = describeEffect({
      kind: 'OffersConquestPointForResourceCostAtRegroupingOpen',
      cost: { mineral: 1, gas: 0 },
      conquestPoints: 1,
    })
    expect(text).toContain('1 mineral')
    expect(text).toContain('1 conquest point(s)')
  })

  it('OffersEventCardDrawAtRegroupingOpen', () => {
    expect(describeEffect({ kind: 'OffersEventCardDrawAtRegroupingOpen' })).toContain('Regrouping-phase open')
  })

  it('OffersCombatCardRecoveryAtRegroupingOpen', () => {
    expect(describeEffect({ kind: 'OffersCombatCardRecoveryAtRegroupingOpen', maxCards: 3 })).toBe(
      'may recover up to 3 combat card(s) at Regrouping-phase open',
    )
  })

  it('IgnoresResearchModuleCapForSpecialOrders', () => {
    expect(describeEffect({ kind: 'IgnoresResearchModuleCapForSpecialOrders' })).toContain('module cap')
  })

  it('GainUnits', () => {
    expect(describeEffect({ kind: 'GainUnits', options: [{}, {}] })).toContain('2 option(s)')
  })

  it('GainUnitsOrTransports', () => {
    expect(describeEffect({ kind: 'GainUnitsOrTransports', transportRouteCount: 2 })).toContain('2 transport(s)')
  })

  it('DepleteAreas', () => {
    expect(describeEffect({ kind: 'DepleteAreas', maxAreas: 2 })).toBe('may deplete up to 2 area(s)')
  })

  it('GrantsWorkersAndOptionallyUndepletesArea', () => {
    expect(describeEffect({ kind: 'GrantsWorkersAndOptionallyUndepletesArea' })).toContain('workers')
  })

  it('RelocatesOrGrantsTransports', () => {
    expect(describeEffect({ kind: 'RelocatesOrGrantsTransports', maxTransportsToRelocate: 3 })).toContain(
      '3 transport(s)',
    )
  })

  it('DestroysTransportsOnChosenRoute', () => {
    expect(describeEffect({ kind: 'DestroysTransportsOnChosenRoute' })).toContain('destroys')
  })

  it('SwapsZAxisRouteEndpoints', () => {
    expect(describeEffect({ kind: 'SwapsZAxisRouteEndpoints' })).toContain('z-axis')
  })

  it('RelocatesUpToNUnitsToAnyPlanet', () => {
    expect(describeEffect({ kind: 'RelocatesUpToNUnitsToAnyPlanet', maxUnits: 4 })).toBe(
      'may relocate up to 4 unit(s) to any planet',
    )
  })

  it('GrantsBuildingOrModule', () => {
    expect(describeEffect({ kind: 'GrantsBuildingOrModule' })).toContain('building or module')
  })

  it('GrantsTechnology', () => {
    expect(describeEffect({ kind: 'GrantsTechnology' })).toContain('technology')
  })

  it('GrantsBonusOrderAtPlanningPhaseOpen', () => {
    expect(describeEffect({ kind: 'GrantsBonusOrderAtPlanningPhaseOpen' })).toContain('Planning-phase open')
  })

  it('GrantsBonusOrderAtPlanningPhaseClose', () => {
    expect(describeEffect({ kind: 'GrantsBonusOrderAtPlanningPhaseClose' })).toContain('Planning-phase close')
  })

  it('AllowsWorkersRecalledBeforeOrderExecution', () => {
    expect(describeEffect({ kind: 'AllowsWorkersRecalledBeforeOrderExecution' })).toContain('recalled')
  })

  it('DiscardsOpponentsEventCard', () => {
    expect(describeEffect({ kind: 'DiscardsOpponentsEventCard' })).toContain('discards')
  })

  it('StealsAndExecutesOpponentsEventCard', () => {
    expect(describeEffect({ kind: 'StealsAndExecutesOpponentsEventCard' })).toContain('steals')
  })

  it('DrawsAndExecutesTopEventCard', () => {
    expect(describeEffect({ kind: 'DrawsAndExecutesTopEventCard' })).toContain('top event card')
  })

  it('GrantsConquestPointAndReshufflesIntoDeck', () => {
    expect(describeEffect({ kind: 'GrantsConquestPointAndReshufflesIntoDeck' })).toContain('conquest point')
  })

  it('OffersConquestPointOrExecutesAnotherEventCard', () => {
    expect(describeEffect({ kind: 'OffersConquestPointOrExecutesAnotherEventCard' })).toContain('conquest point')
  })

  it('falls back to the kind plus known numeric fields for an unrecognized kind', () => {
    const futureEffect = { kind: 'SomeFutureEffect', amount: 3, unrelatedField: 'x' } as unknown as EventCardEffectJson
    const text = describeEffect(futureEffect)
    expect(text).toContain('SomeFutureEffect')
    expect(text).toContain('amount=3')
    expect(text).not.toContain('unrelatedField')
  })

  it('falls back to the bare kind when no known numeric field is present', () => {
    const futureEffect = { kind: 'AnotherFutureEffect' } as unknown as EventCardEffectJson
    expect(describeEffect(futureEffect)).toBe('AnotherFutureEffect')
  })
})
