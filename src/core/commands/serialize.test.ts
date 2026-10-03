import { describe, expect, it } from 'vitest'
import type { Command } from '../model/commands.js'
import { COMMAND_SPECS } from './catalogOfCommands.js'
import type { FieldSpec } from './catalogOfCommands.js'
import { commandFromWire, toWireJson, wireForDisplay } from './serialize.js'
import { EMPTY_PAYMENT, paymentOf } from './payment.js'

// Server-provided golden examples, server/docs/api-reference.md §4 "Examples".

describe('toWireJson — golden examples from server/docs/api-reference.md §4', () => {
  it('PlaceOrder', () => {
    // M10.4: `special` is a new, non-optional trailing field.
    const cmd: Command = { '@type': 'PlaceOrder', player: 'player1', type: 'BUILD', planet: 'char', special: false }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'PlaceOrder',
      player: 'player1',
      type: 'BUILD',
      planet: 'char',
      special: false,
    })
  })

  it('DeclineEventCards (single-field)', () => {
    const cmd: Command = { '@type': 'DeclineEventCards', player: 'player1' }
    expect(toWireJson(cmd)).toEqual({ '@type': 'DeclineEventCards', player: 'player1' })
  })

  it('UseStartOfBattleAbility with a bare cardId ability + payment entries', () => {
    const cmd: Command = {
      '@type': 'UseStartOfBattleAbility',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      ability: 12,
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }]),
    }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'UseStartOfBattleAbility',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      ability: 12,
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }]),
    })
  })

  it('UseConsume emits null for an absent unitToDestroy (destroy a worker instead)', () => {
    const cmd = {
      '@type': 'UseConsume',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      ability: 30,
    } as unknown as Command
    const wire = toWireJson(cmd)
    expect(wire['unitToDestroy']).toBeNull()
  })

  // rulesEngine 1b171ae (closes rulesEngine issue #16): `card` is required for TECH_CARD_TO_HAND,
  // absent (null on the wire) for DRAW_EVENT_CARD. Exercise both, in the wire-manifest's own field
  // order (player, order, choice, card).
  it('ChooseSpecialResearchCapability emits null for DRAW_EVENT_CARD (no card)', () => {
    const cmd: Command = {
      '@type': 'ChooseSpecialResearchCapability',
      player: 'player1',
      order: { owner: 'player1', type: 'RESEARCH', special: true, index: 0 },
      choice: 'DRAW_EVENT_CARD',
      card: null,
    }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'ChooseSpecialResearchCapability',
      player: 'player1',
      order: { owner: 'player1', type: 'RESEARCH', special: true, index: 0 },
      choice: 'DRAW_EVENT_CARD',
      card: null,
    })
  })

  it('ChooseSpecialResearchCapability round-trips a present card for TECH_CARD_TO_HAND', () => {
    const cmd: Command = {
      '@type': 'ChooseSpecialResearchCapability',
      player: 'player1',
      order: { owner: 'player1', type: 'RESEARCH', special: true, index: 0 },
      choice: 'TECH_CARD_TO_HAND',
      card: 42,
    }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'ChooseSpecialResearchCapability',
      player: 'player1',
      order: { owner: 'player1', type: 'RESEARCH', special: true, index: 0 },
      choice: 'TECH_CARD_TO_HAND',
      card: 42,
    })
  })

  // M10.1 delta: BuildUnit's trailing `destroys` field (BLG-BG-090's tech-required-unit destroy
  // cost). Carried verbatim from the engine's legalCommands offer — empty for an ordinary unit,
  // a canonical destroy-set for a tech-required one (Archon/Guardian).
  it('BuildUnit with empty destroys (ordinary unit) emits []', () => {
    // M10.4: `useSpecialDiscount` is a new, non-optional trailing field.
    const cmd: Command = {
      '@type': 'BuildUnit',
      player: 'player1',
      order: { owner: 'player1', type: 'BUILD', special: false, index: 0 },
      unit: 'terran_marine',
      areaIndex: 0,
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }]),
      destroys: [],
      useSpecialDiscount: false,
    }
    const wire = toWireJson(cmd)
    expect(wire['destroys']).toEqual([])
  })

  it('BuildUnit with a non-empty destroys (tech-required unit) round-trips the unit ids', () => {
    const cmd: Command = {
      '@type': 'BuildUnit',
      player: 'player1',
      order: { owner: 'player1', type: 'BUILD', special: false, index: 0 },
      unit: 'protoss_archon',
      areaIndex: 0,
      payment: EMPTY_PAYMENT,
      destroys: [
        { owner: 'player1', type: 'protoss_high_templar', index: 0 },
        { owner: 'player1', type: 'protoss_high_templar', index: 1 },
      ],
      useSpecialDiscount: false,
    }
    const wire = toWireJson(cmd)
    expect(wire['destroys']).toEqual([
      { owner: 'player1', type: 'protoss_high_templar', index: 0 },
      { owner: 'player1', type: 'protoss_high_templar', index: 1 },
    ])
    expect(Object.keys(wire)).toEqual([
      '@type',
      'player',
      'order',
      'unit',
      'areaIndex',
      'payment',
      'destroys',
      'useSpecialDiscount',
    ])
    // round-trip through commandFromWire (light-touch accept path for offered commands)
    expect(commandFromWire(wire)).toEqual(wire)
  })

  // doc 02 §1/§7 — PurchaseTechnology: a payment map alongside a bare `techName` string field.
  it('PurchaseTechnology with a techName string + payment entries', () => {
    const cmd: Command = {
      '@type': 'PurchaseTechnology',
      player: 'player1',
      order: { owner: 'player1', type: 'RESEARCH', special: false, index: 0 },
      techName: 'Siege Tech',
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 2 }]),
    }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'PurchaseTechnology',
      player: 'player1',
      order: { owner: 'player1', type: 'RESEARCH', special: false, index: 0 },
      techName: 'Siege Tech',
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 2 }]),
    })
  })

  it('PurchaseBuildingOrModule with @kind upgrade + payment entries', () => {
    const cmd: Command = {
      '@type': 'PurchaseBuildingOrModule',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      upgrade: { '@kind': 'Building', id: 'terran_barracks' },
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }]),
      useSpecialDiscount: false,
    }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'PurchaseBuildingOrModule',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      upgrade: { '@kind': 'Building', id: 'terran_barracks' },
      payment: paymentOf([{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }]),
      useSpecialDiscount: false,
    })
  })
})

// Iteration 5 Stream 3 (doc 03 §3/§9): `PlayEventCard`'s M11.2–M11.6 shape. Both `cards` and
// `resolutions` are always emitted; `resolutions` is `[]` (never omitted) when empty.
describe('toWireJson — PlayEventCard (M11.2–M11.6)', () => {
  it('a two-card Versatile Strategy play with two resolutions', () => {
    const cmd: Command = {
      '@type': 'PlayEventCard',
      player: 'player1',
      cards: [21, 43],
      resolutions: [
        { key: 21, value: { '@kind': 'GainUnitsChoice', optionIndex: 1, planet: 'char', areaIndex: 2 } },
        {
          key: 43,
          value: {
            '@kind': 'UndepleteAreaChoice',
            area: { '@kind': 'AreaResourceCardId', planet: 'tarsonis', areaIndex: 0 },
          },
        },
      ],
    }
    expect(toWireJson(cmd)).toEqual({
      '@type': 'PlayEventCard',
      player: 'player1',
      cards: [21, 43],
      resolutions: [
        { key: 21, value: { '@kind': 'GainUnitsChoice', optionIndex: 1, planet: 'char', areaIndex: 2 } },
        {
          key: 43,
          value: {
            '@kind': 'UndepleteAreaChoice',
            area: { '@kind': 'AreaResourceCardId', planet: 'tarsonis', areaIndex: 0 },
          },
        },
      ],
    })
  })

  it('a one-card play whose design needs no resolution still emits resolutions: []', () => {
    const cmd: Command = { '@type': 'PlayEventCard', player: 'player1', cards: [60], resolutions: [] }
    const wire = toWireJson(cmd)
    expect(wire).toEqual({ '@type': 'PlayEventCard', player: 'player1', cards: [60], resolutions: [] })
    expect(Object.prototype.hasOwnProperty.call(wire, 'resolutions')).toBe(true)
  })

  it('a declined UndepleteAreaChoice keeps `area: null` through serialization', () => {
    const cmd: Command = {
      '@type': 'PlayEventCard',
      player: 'player1',
      cards: [43],
      resolutions: [{ key: 43, value: { '@kind': 'UndepleteAreaChoice', area: null } }],
    }
    const resolutions = toWireJson(cmd)['resolutions'] as { key: number; value: Record<string, unknown> }[]
    expect(resolutions[0]?.value).toEqual({ '@kind': 'UndepleteAreaChoice', area: null })
  })
})

function syntheticValue(kind: FieldSpec['kind']): unknown {
  switch (kind) {
    case 'playerId':
      return 'player2'
    case 'planetId':
      return 'char'
    case 'unitId':
      return { type: 'terran_marine', index: 0 }
    case 'orderId':
      return { owner: 'player1', type: 'BUILD', special: false, index: 0 }
    case 'baseId':
      return { owner: 'player1', index: 0 }
    case 'transportId':
      return { owner: 'player1', index: 0 }
    case 'routeId':
      return 4
    case 'cardId':
      return 47
    case 'eventCardId':
      return 5
    case 'eventCardIdList':
      return [5]
    case 'eventCardResolutionMap':
      return [{ key: 5, value: { '@kind': 'GainConquestPointChoice' } }]
    case 'resourceCardId':
      return { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }
    case 'routeEndpoint':
      return { planet: 'char', side: 'EAST' }
    case 'attachment':
      return { existingPlanet: 'char', existingSide: 'EAST', newPlanetPrintedSide: 'WEST' }
    case 'upgrade':
      return { '@kind': 'Building', id: 'terran_barracks' }
    case 'payment':
      // Brood War (engine BW2): `Payment` is an OBJECT with two wire maps, not the bare worker
      // array it used to be. A client still sending the array gets a 400.
      return {
        workers: [{ key: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, value: 1 }],
        tokens: [],
      }
    case 'enum':
      return 'BUILD'
    case 'string':
      return 'some_tech'
    case 'int':
      return 1
    case 'intList':
      return [0, 1, 2]
    case 'unitIdList':
      return [{ type: 'terran_marine', index: 0 }]
    case 'cardIdSet':
      return [47]
    case 'bool':
      return true
    // ── Brood War field kinds ────────────────────────────────────────────────
    case 'leadershipCardId':
      return { faction: 'MENGSK', stage: 'I', index: 0 }
    case 'guardTokenId':
      return { owner: 'raynor', index: 0 }
    case 'areaResourceCardIdSet':
      return [{ '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }]
    case 'resourceTokenMap':
      return [{ key: 'MINERAL', value: 1 }]
    case 'leadershipCardResolution':
      return { '@kind': 'GrantsResourceTokensChoice', tokens: [{ key: 'GAS', value: 1 }] }
    case 'heroRetaliationTarget':
      return { '@kind': 'DestroyUnit', unit: { owner: 'raynor', type: 'terran_marine', index: 0 } }
    case 'collateralDamageChoice':
      return { '@kind': 'DestroyBase' }
    case 'transportIdSet':
      return [{ owner: 'raynor', index: 0 }]
    case 'routeIdSet':
      return [4, 5]
  }
}

describe('toWireJson — property: exact key set for every command spec', () => {
  for (const [type, spec] of Object.entries(COMMAND_SPECS)) {
    it(`${type} serializes to exactly ['@type','player',...fields]`, () => {
      const record: Record<string, unknown> = { '@type': type, player: 'player1' }
      for (const f of spec.fields) record[f.name] = syntheticValue(f.kind)
      const wire = toWireJson(record as unknown as Command)
      expect(Object.keys(wire)).toEqual(['@type', 'player', ...spec.fields.map((f) => f.name)])
    })
  }
})

describe('toWireJson — missing fields', () => {
  it('throws naming the command type and field when a required field is missing', () => {
    const cmd = { '@type': 'PlaceOrder', player: 'player1', type: 'BUILD' } as unknown as Command
    expect(() => toWireJson(cmd)).toThrow(/PlaceOrder/)
    expect(() => toWireJson(cmd)).toThrow(/planet/)
  })

  it('throws when player is missing', () => {
    const cmd = { '@type': 'DeclineEventCards' } as unknown as Command
    expect(() => toWireJson(cmd)).toThrow(/player/)
  })

  it('emits null for a missing optional field (Retreat.route)', () => {
    const cmd = {
      '@type': 'Retreat',
      player: 'player1',
      order: { owner: 'player1', type: 'MOBILIZE', special: false, index: 0 },
      units: [{ type: 'terran_marine', index: 0 }],
      destAreaIndex: 1,
    } as unknown as Command
    const wire = toWireJson(cmd)
    expect(wire['route']).toBeNull()
  })
})

describe('commandFromWire', () => {
  it('accepts a well-formed command object', () => {
    const obj = { '@type': 'PlaceOrder', player: 'player1', type: 'BUILD', planet: 'char' }
    expect(commandFromWire(obj)).toEqual(obj)
  })

  it('rejects unknown @type', () => {
    expect(commandFromWire({ '@type': 'NoSuchCommand', player: 'player1' })).toBeNull()
  })

  it('rejects a non-string player', () => {
    expect(commandFromWire({ '@type': 'PlaceOrder', player: 42 })).toBeNull()
  })

  it('rejects non-objects', () => {
    expect(commandFromWire(null)).toBeNull()
    expect(commandFromWire('nope')).toBeNull()
    expect(commandFromWire(42)).toBeNull()
  })
})

describe('wireForDisplay', () => {
  // Engine commit bf6039b removed the one case this ever masked: `RevealOrder` no longer carries
  // an `OrderId` (it names only the public `planet`), so there is nothing left to hide from the
  // command's own confirmation preview.
  it('no longer masks RevealOrder — it carries only the public planet, nothing secret', () => {
    const wire = { '@type': 'RevealOrder', player: 'player1', planet: 'char' }
    const { display, masked } = wireForDisplay(wire)
    expect(masked).toBe(false)
    expect(display).toBe(wire)
  })

  it('passes every other command through unmasked', () => {
    const wire = { '@type': 'ExecuteOrder', player: 'p', order: { owner: 'p', type: 'BUILD', special: false, index: 0 } }
    const { display, masked } = wireForDisplay(wire)
    expect(masked).toBe(false)
    expect(display).toBe(wire)
  })
})
