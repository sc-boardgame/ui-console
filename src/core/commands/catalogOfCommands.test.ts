import { describe, expect, it } from 'vitest'
import { ALL_COMMAND_TYPES, COMMAND_SPECS } from './catalogOfCommands.js'

// The 65-command roster (base-40 from docs/agents/tasks/implementation.md §7.1, plus M9's
// combat-abilities delta, plus iteration 5's M10.2–M10.5/M11.1–M11.6 catch-up) — mirrors
// rulesEngine/docs/data/wire-manifest.json's `commands`.
const EXPECTED_ROSTER = [
  'ChooseFaction',
  'PlacePlanet',
  'PlaceBase',
  'DeclineBasePlacement',
  'PlaceZAxisRoute',
  'PlaceStartingForces',
  'PlaceOrder',
  'RevealOrder',
  'ExecuteOrder',
  'TakeEventCardOption',
  'PassBuildStep',
  'BuildWorkers',
  'BuildTransport',
  'BuildUnit',
  'BuildBase',
  'PurchaseBuildingOrModule',
  'MoveUnit',
  'TransportUnit',
  'LiftBase',
  'PassMobilizeStep',
  'DestroyUnit',
  'DestroyBase',
  'DestroyTransport',
  'PlayEventCard',
  'DeclineEventCards',
  'DiscardCombatCards',
  'PairSkirmish',
  'UnpairSkirmish',
  'ConfirmArrangement',
  'AssignSupport',
  'UnassignSupport',
  'ConfirmSupport',
  'PlaceStandardCard',
  'PlaceReinforcementCard',
  'PlaceCombatCardFromDeck',
  'UnplaceCombatCard',
  'ConfirmCardPlacement',
  'ResolveSkirmish',
  'ChooseSkirmishTarget',
  'Retreat',
  'PassStartOfBattleAbilities',
  'UseStartOfBattleAbility',
  'UseConsume',
  'WithdrawCloakedUnit',
  'DeclineCloakWithdrawal',
  'ChooseEndOfDestroyUnitsCasualty',
  'UseRecall',
  'ChooseSplashCasualty',
  // M10.2/M10.4 — Research order sub-steps
  'DrawResearchCombatCards',
  'PassResearchStep',
  'PurchaseTechnology',
  'ChooseSpecialResearchCapability',
  // M11.1 — battle-modifier Event cards
  'UseEventCardStartOfBattleAbility',
  'UseRetreatEventCard',
  // M11.2 — Strategy family + Adaptive Strategy
  'UseAdaptiveStrategy',
  'ChooseAdaptiveStrategyCard',
  'UseIndustrialStrategy',
  'UseProgressiveStrategy',
  'UseSpecializedStrategy',
  'DeclineStrategyChoice',
  // M11.6 — Planning-phase & pre-execution Event cards
  'UsePreemptiveAction',
  'DeclinePreemptiveAction',
  'UseUnexpectedAction',
  'DeclineUnexpectedAction',
  'UseDoubleTime',
].sort()

describe('COMMAND_SPECS', () => {
  it('covers exactly the 65-command roster', () => {
    expect(Object.keys(COMMAND_SPECS).sort()).toEqual(EXPECTED_ROSTER)
    expect(EXPECTED_ROSTER).toHaveLength(65)
  })

  it('ALL_COMMAND_TYPES matches the same roster', () => {
    expect(ALL_COMMAND_TYPES.slice().sort()).toEqual(EXPECTED_ROSTER)
  })

  it('every spec.type matches its own record key', () => {
    for (const [key, spec] of Object.entries(COMMAND_SPECS)) {
      expect(spec.type).toBe(key)
    }
  })

  it('every groupBy field name exists in that spec\'s fields', () => {
    for (const [type, spec] of Object.entries(COMMAND_SPECS)) {
      const fieldNames = new Set(spec.fields.map((f) => f.name))
      for (const g of spec.groupBy) {
        expect(fieldNames.has(g), `${type}.groupBy names unknown field '${g}'`).toBe(true)
      }
    }
  })

  it('every field has a non-empty prompt', () => {
    for (const spec of Object.values(COMMAND_SPECS)) {
      for (const f of spec.fields) {
        expect(f.prompt.length).toBeGreaterThan(0)
      }
    }
  })

  it('enum fields declare enumValues', () => {
    for (const spec of Object.values(COMMAND_SPECS)) {
      for (const f of spec.fields) {
        if (f.kind === 'enum' && f.name !== 'unit') {
          expect(f.enumValues, `${spec.type}.${f.name}`).toBeDefined()
        }
      }
    }
  })

  // Spot-checks that field lists match src/core/model/commands.ts field-for-field (excl. `player`).
  // M10.4 (`SPO-BG-*`): PlaceOrder gained a trailing `special` field (breaking).
  it('PlaceOrder fields match the model (type, planet, special)', () => {
    expect(COMMAND_SPECS.PlaceOrder.fields.map((f) => f.name)).toEqual(['type', 'planet', 'special'])
  })

  // M10.4: PurchaseBuildingOrModule gained a trailing `useSpecialDiscount` field (breaking).
  it('PurchaseBuildingOrModule fields match the model (order, upgrade, payment, useSpecialDiscount)', () => {
    expect(COMMAND_SPECS.PurchaseBuildingOrModule.fields.map((f) => f.name)).toEqual([
      'order',
      'upgrade',
      'payment',
      'useSpecialDiscount',
    ])
  })

  it('Retreat fields match the model (order, units, route, destAreaIndex)', () => {
    expect(COMMAND_SPECS.Retreat.fields.map((f) => f.name)).toEqual(['order', 'units', 'route', 'destAreaIndex'])
    expect(COMMAND_SPECS.Retreat.fields.find((f) => f.name === 'route')?.optional).toBe(true)
  })

  // M10.1 delta: BuildUnit's `destroys` field (BLG-BG-090's tech-required-unit destroy cost) is
  // carried verbatim from the engine's legalCommands offer, not user-editable; M10.4 then added a
  // further trailing `useSpecialDiscount`.
  it('BuildUnit fields match the model (order, unit, areaIndex, payment, destroys, useSpecialDiscount), destroys not editable/groupBy', () => {
    expect(COMMAND_SPECS.BuildUnit.fields.map((f) => f.name)).toEqual([
      'order',
      'unit',
      'areaIndex',
      'payment',
      'destroys',
      'useSpecialDiscount',
    ])
    expect(COMMAND_SPECS.BuildUnit.editable).toEqual(['payment'])
    expect(COMMAND_SPECS.BuildUnit.groupBy).not.toContain('destroys')
  })

  it('DeclineBasePlacement / DeclineEventCards have no fields', () => {
    expect(COMMAND_SPECS.DeclineBasePlacement.fields).toEqual([])
    expect(COMMAND_SPECS.DeclineEventCards.fields).toEqual([])
  })

  it('construction commands are marked payment-editable', () => {
    for (const type of ['BuildWorkers', 'BuildTransport', 'BuildUnit', 'BuildBase', 'PurchaseBuildingOrModule'] as const) {
      expect(COMMAND_SPECS[type].editable).toContain('payment')
    }
  })

  // M9 combat-abilities delta spot-checks.
  it('UseStartOfBattleAbility fields match the model (order, ability, payment) and is payment-editable', () => {
    expect(COMMAND_SPECS.UseStartOfBattleAbility.fields.map((f) => f.name)).toEqual(['order', 'ability', 'payment'])
    expect(COMMAND_SPECS.UseStartOfBattleAbility.editable).toContain('payment')
  })

  it('UseConsume fields match the model (order, ability, unitToDestroy) with unitToDestroy optional', () => {
    expect(COMMAND_SPECS.UseConsume.fields.map((f) => f.name)).toEqual(['order', 'ability', 'unitToDestroy'])
    expect(COMMAND_SPECS.UseConsume.fields.find((f) => f.name === 'unitToDestroy')?.optional).toBe(true)
  })

  it('PassStartOfBattleAbilities has just an order field', () => {
    expect(COMMAND_SPECS.PassStartOfBattleAbilities.fields.map((f) => f.name)).toEqual(['order'])
  })

  it('UseRecall fields match the model (order, unit, destAreaIndex)', () => {
    expect(COMMAND_SPECS.UseRecall.fields.map((f) => f.name)).toEqual(['order', 'unit', 'destAreaIndex'])
  })

  it('ChooseSplashCasualty fields match the model (order, target)', () => {
    expect(COMMAND_SPECS.ChooseSplashCasualty.fields.map((f) => f.name)).toEqual(['order', 'target'])
  })
})
