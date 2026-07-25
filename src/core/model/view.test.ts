// Round-trip (serialize -> deserialize -> equals) coverage for the M9 battle-frame reshape:
// `Frame.BattleFrame.pending` (consolidated from five separate Optional fields into one
// `@kind`-tagged union), `Skirmish.splashTriggeredBy`, `BattleFrame.triggeredSplash`, and
// `MobilizeFrame.recallUsed`. These are plain JSON-shaped values carried verbatim over the
// wire — the round-trip proves the shape holds nothing but JSON-safe values (no `undefined`,
// no class instances) the way every other new state shape in this codebase is proven.

import { describe, expect, it } from 'vitest'
import type {
  BattleFrame,
  MobilizeFrame,
  PendingBattleDecision,
  PendingRetreat,
  PendingSkirmishResolution,
  Skirmish,
  TriggeredSplash,
} from './view.js'
import { findFrame } from './view.js'
import { sampleBattleView } from '../format/fixtures.js'

function roundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

describe('PendingBattleDecision round-trip', () => {
  it('SkirmishResolution with every facet populated', () => {
    const pending: PendingSkirmishResolution = {
      '@kind': 'SkirmishResolution',
      skirmishIndex: 1,
      awaitingCancelReplacement: ['ATTACKER'],
      awaitingTargetChoice: ['DEFENDER'],
      awaitingCloakWithdrawal: [{ key: 'ATTACKER', value: { type: 'terran_ghost', index: 1 } }],
      awaitingEndOfDestroyChoice: 'DEFENDER',
    }
    expect(roundTrip(pending)).toEqual(pending)
  })

  it('SkirmishResolution with every facet empty (the shape a fresh resolution opens with)', () => {
    const pending: PendingSkirmishResolution = {
      '@kind': 'SkirmishResolution',
      skirmishIndex: 0,
      awaitingCancelReplacement: [],
      awaitingTargetChoice: [],
      awaitingCloakWithdrawal: [],
      awaitingEndOfDestroyChoice: null,
    }
    expect(roundTrip(pending)).toEqual(pending)
  })

  it('Retreat', () => {
    const pending: PendingRetreat = { '@kind': 'Retreat', side: 'ATTACKER', requiredCount: 2 }
    expect(roundTrip(pending)).toEqual(pending)
  })

  it('a bare PendingBattleDecision reference narrows correctly after round-trip', () => {
    const pending: PendingBattleDecision = { '@kind': 'Retreat', side: 'DEFENDER', requiredCount: 1 }
    const back = roundTrip(pending)
    expect(back['@kind']).toBe('Retreat')
  })
})

describe('TriggeredSplash round-trip', () => {
  it('CardTriggered', () => {
    const t: TriggeredSplash = { '@kind': 'CardTriggered', side: 'ATTACKER', card: 12 }
    expect(roundTrip(t)).toEqual(t)
  })

  it('ExtraCasualty (Nuke, cardless)', () => {
    const t: TriggeredSplash = { '@kind': 'ExtraCasualty', side: 'DEFENDER' }
    expect(roundTrip(t)).toEqual(t)
  })
})

describe('Skirmish.splashTriggeredBy round-trip', () => {
  it('empty and populated', () => {
    const empty: Skirmish = {
      attackerUnit: { type: 'terran_marine', index: 0 },
      defenderUnit: { type: 'zerg_zergling', index: 0 },
      supportingUnits: [],
      attackerCards: { standard: null, reinforcement: null, standardFromDeck: false },
      defenderCards: { standard: null, reinforcement: null, standardFromDeck: false },
      splashTriggeredBy: [],
    }
    expect(roundTrip(empty)).toEqual(empty)

    const populated: Skirmish = { ...empty, splashTriggeredBy: ['ATTACKER', 'DEFENDER'] }
    expect(roundTrip(populated)).toEqual(populated)
  })
})

describe('MobilizeFrame.recallUsed round-trip', () => {
  it('false and true', () => {
    const fresh: MobilizeFrame = { '@kind': 'MobilizeFrame', order: { owner: 'p1', type: 'MOBILIZE', special: false, index: 0 }, planet: 'char', recallUsed: false }
    expect(roundTrip(fresh)).toEqual(fresh)

    const used: MobilizeFrame = { ...fresh, recallUsed: true }
    expect(roundTrip(used)).toEqual(used)
  })
})

describe('BattleFrame with the consolidated pending/triggeredSplash fields', () => {
  it('round-trips a frame carrying battleWideDetector + triggeredSplash + a SkirmishResolution pending', () => {
    const frame: BattleFrame = {
      '@kind': 'BattleFrame',
      step: 'RESOLVE_SKIRMISHES',
      awaiting: null,
      order: { owner: 'p1', type: 'MOBILIZE', special: false, index: 0 },
      planet: 'char',
      areaIndex: 0,
      attacker: 'p1',
      defender: 'p2',
      skirmishes: [],
      pending: {
        '@kind': 'SkirmishResolution',
        skirmishIndex: 0,
        awaitingCancelReplacement: [],
        awaitingTargetChoice: ['ATTACKER'],
        awaitingCloakWithdrawal: [],
        awaitingEndOfDestroyChoice: null,
      },
      battleWideDetector: ['DEFENDER'],
      triggeredSplash: [{ '@kind': 'CardTriggered', side: 'ATTACKER', card: 9 }],
    }
    expect(roundTrip(frame)).toEqual(frame)
  })

  it('the fixture battle view carries the new fields and findFrame still resolves it', () => {
    const view = sampleBattleView()
    const frame = findFrame(view, 'BattleFrame')
    expect(frame).toBeDefined()
    expect(frame?.pending).toBeNull()
    expect(frame?.triggeredSplash.length).toBeGreaterThan(0)
    expect(roundTrip(frame)).toEqual(frame)
  })
})
