// Round-trip (serialize -> deserialize -> equals) coverage for the M9 battle-frame reshape:
// `Frame.BattleFrame.pending` (consolidated from five separate Optional fields into one
// `@kind`-tagged union), `Skirmish.splashTriggeredBy`, `BattleFrame.triggeredSplash`, and
// `MobilizeFrame.recallUsed`. These are plain JSON-shaped values carried verbatim over the
// wire — the round-trip proves the shape holds nothing but JSON-safe values (no `undefined`,
// no class instances) the way every other new state shape in this codebase is proven.

import { describe, expect, it } from 'vitest'
import type {
  BattleFrame,
  BuildFrame,
  ExecutionFrame,
  DefendFrame,
  MobilizeFrame,
  PendingBattleDecision,
  PendingRetreat,
  PendingSkirmishResolution,
  Skirmish,
  TriggeredSplash,
} from './view.js'
import { findFrame, topFrame } from './view.js'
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
      awaitingCloakWithdrawal: [{ key: 'ATTACKER', value: { owner: 'raynor', type: 'terran_ghost', index: 1 } }],
      awaitingAbilityChoice: { kind: 'EndOfDestroyUnits', side: 'DEFENDER', abilityIndex: 0 },
      awaitingRechargeChoice: null,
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
      awaitingAbilityChoice: null,
      awaitingRechargeChoice: null,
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
      attackerUnit: { owner: 'raynor', type: 'terran_marine', index: 0 },
      defenderUnit: { owner: 'kerrigan', type: 'zerg_zergling', index: 0 },
      supportingUnits: [],
      attackerCards: { standard: null, reinforcement: null, standardFromDeck: false, faceUp: false },
      defenderCards: { standard: null, reinforcement: null, standardFromDeck: false, faceUp: false },
      splashTriggeredBy: [],
      // Brood War (`KEY-BW-*`): Step 5 now says out loud whether the cards are face-up yet,
      // because Cloaking can hold a skirmish open past the flip.
      cardsRevealed: false,
      // BW11 (Heroic Strategy): empty until `SkirmishCardsRevealed` folds the two final healths.
      revealedFinalHealth: [],
    }
    expect(roundTrip(empty)).toEqual(empty)

    const populated: Skirmish = { ...empty, splashTriggeredBy: ['ATTACKER', 'DEFENDER'] }
    expect(roundTrip(populated)).toEqual(populated)

    const revealed: Skirmish = {
      ...empty,
      cardsRevealed: true,
      revealedFinalHealth: [
        { key: 'ATTACKER', value: 4 },
        { key: 'DEFENDER', value: 1 },
      ],
    }
    expect(roundTrip(revealed)).toEqual(revealed)
  })
})

describe('DefendFrame.player round-trip (BW11)', () => {
  it('names whose Defend order it is', () => {
    const frame: DefendFrame = {
      '@kind': 'DefendFrame',
      player: 'p1',
      planet: 'char',
      areaIndex: 1,
      movedThisOrder: [{ owner: 'p1', type: 'terran_marine', index: 0 }],
    }
    expect(roundTrip(frame)).toEqual(frame)
  })
})

describe('MobilizeFrame.recallUsed round-trip', () => {
  it('false and true', () => {
    const fresh: MobilizeFrame = {
      '@kind': 'MobilizeFrame',
      order: { owner: 'p1', type: 'MOBILIZE', special: false, index: 0 },
      planet: 'char',
      recallUsed: false,
      assistModuleUsedThisOrder: false,
      offensiveModuleTransportsUsedThisOrder: [],
    }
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
        awaitingAbilityChoice: null,
        awaitingRechargeChoice: null,
      },
      battleWideDetector: ['DEFENDER'],
      triggeredSplash: [{ '@kind': 'CardTriggered', side: 'ATTACKER', card: 9 }],
      battleWideBonus: [{ key: 'ATTACKER', value: { attack: 1, health: 0 } }],
      guardTokenHealthBonus: [],
      heroBattleWideBonus: [],
      defensiveModuleUsed: false,
      triggeredCollateralDamage: [{ skirmishIndex: 1, side: 'DEFENDER' }],
      mustPlayCardsFirstFaceUp: 'DEFENDER',
      pendingAdaptiveDraw: { side: 'ATTACKER', skirmishIndex: 0, candidateA: 5, candidateB: 6 },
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

// `flow.stack`'s ordering contract (rulesEngine/docs/api-reference.md §8.2, the `Flow` record):
// "stack's head is the frame currently being resolved". A single-frame stack can't distinguish
// head-first from tail-first reads — these pin the behavior with genuinely nested stacks, the
// case that silently broke a live gesture (a `BuildFrame` opened inside an `ExecutionFrame`)
// before this file's accessors were fixed to read the head instead of the last element.
describe('topFrame / findFrame — head-is-current ordering', () => {
  const executionFrame: ExecutionFrame = {
    '@kind': 'ExecutionFrame',
    current: 'raynor',
    revealed: null,
    pendingOrderRevealReactions: [],
    starTreatedAsSpecial: false,
    rechargeDepletedThisPhase: [],
    maelstromBlockers: [],
  }
  const buildFrame: BuildFrame = {
    '@kind': 'BuildFrame',
    step: 'UNITS',
    order: { owner: 'raynor', type: 'BUILD', special: false, index: 0 },
    planet: 'char',
    unitsBuilt: 2,
    baseBuilt: false,
    buildingPurchased: false,
    modulePurchased: false,
    specialDiscountUsed: false,
    builtThisOrder: [],
    freeBuildUsed: false,
  }

  function viewWithStack(stack: (BuildFrame | ExecutionFrame)[]) {
    const base = sampleBattleView()
    return { ...base, state: { ...base.state, flow: { ...base.state.flow, stack } } }
  }

  it('topFrame returns the BuildFrame (head), not the ExecutionFrame it is nested inside (tail)', () => {
    const view = viewWithStack([buildFrame, executionFrame])
    expect(topFrame(view)?.['@kind']).toBe('BuildFrame')
  })

  it('the real fixture (BattleFrame nested inside an ExecutionFrame) surfaces the BattleFrame as top', () => {
    // sampleBattleView's stack is [battleFrame, executionFrame] — the BattleFrame is the head.
    const view = sampleBattleView()
    expect(topFrame(view)?.['@kind']).toBe('BattleFrame')
  })

  it('findFrame returns the topmost (innermost) match when a kind appears more than once', () => {
    const inner: BuildFrame = { ...buildFrame, planet: 'char', unitsBuilt: 2 }
    const outer: BuildFrame = { ...buildFrame, planet: 'tarsonis', unitsBuilt: 0 }
    const view = viewWithStack([inner, outer])
    expect(findFrame(view, 'BuildFrame')).toEqual(inner)
  })
})
