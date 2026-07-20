import { describe, expect, it } from 'vitest'
import { ALL_COMMAND_TYPES, COMMAND_SPECS } from './catalogOfCommands.js'

// The 40-command roster from docs/agents/tasks/implementation.md §7.1 (mirrors
// rulesEngine/docs/api-reference.md §3 / server/docs/api-reference.md §4's discriminator list).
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
].sort()

describe('COMMAND_SPECS', () => {
  it('covers exactly the 40-command roster', () => {
    expect(Object.keys(COMMAND_SPECS).sort()).toEqual(EXPECTED_ROSTER)
    expect(EXPECTED_ROSTER).toHaveLength(40)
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
  it('PlaceOrder fields match the model (type, planet)', () => {
    expect(COMMAND_SPECS.PlaceOrder.fields.map((f) => f.name)).toEqual(['type', 'planet'])
  })

  it('PurchaseBuildingOrModule fields match the model (order, upgrade, payment)', () => {
    expect(COMMAND_SPECS.PurchaseBuildingOrModule.fields.map((f) => f.name)).toEqual(['order', 'upgrade', 'payment'])
  })

  it('Retreat fields match the model (order, units, route, destAreaIndex)', () => {
    expect(COMMAND_SPECS.Retreat.fields.map((f) => f.name)).toEqual(['order', 'units', 'route', 'destAreaIndex'])
    expect(COMMAND_SPECS.Retreat.fields.find((f) => f.name === 'route')?.optional).toBe(true)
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
})
