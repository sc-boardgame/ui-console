import { describe, expect, it } from 'vitest'
import { REJECTION_KINDS } from '../model/rejections.js'
import type { Rejection } from '../model/rejections.js'
import { REJECTION_MESSAGES, formatRejection, rejectionMessageKeyDiff } from './rejection.js'
import type { FmtCtx } from './event.js'

const ctx: FmtCtx = { viewer: 'raynor' }

describe('REJECTION_MESSAGES exhaustiveness', () => {
  it('covers exactly REJECTION_KINDS — no missing, no extra keys', () => {
    const { missing, extra } = rejectionMessageKeyDiff()
    expect(missing).toEqual([])
    expect(extra).toEqual([])
  })

  it('every REJECTION_KINDS entry is a key of REJECTION_MESSAGES (⊆)', () => {
    for (const kind of REJECTION_KINDS) expect(REJECTION_MESSAGES).toHaveProperty(kind)
  })

  it('every REJECTION_MESSAGES key is a real REJECTION_KINDS entry (⊇)', () => {
    const known = new Set<string>(REJECTION_KINDS)
    for (const key of Object.keys(REJECTION_MESSAGES)) expect(known.has(key)).toBe(true)
  })
})

describe('formatRejection — shape', () => {
  it('always returns exactly 3 lines: headline, explanation, rule', () => {
    const r: Rejection = { '@kind': 'NotYourTurn', expected: 'kerrigan', actual: 'raynor', rule: 'PLAN_BG_020' }
    const lines = formatRejection(r, ctx)
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe('✗ Rejected: NotYourTurn')
    expect(lines[2]).toBe('rule: PLAN_BG_020')
  })

  it('unknown @kind falls back to a generic rendering without throwing', () => {
    const r: Rejection = { '@kind': 'SomeFutureRejection', foo: 1, rule: 'X_001' }
    const lines = formatRejection(r, ctx)
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe('✗ Rejected: SomeFutureRejection')
    expect(lines[2]).toBe('rule: X_001')
  })

  it('never throws even with missing fields on a known kind', () => {
    const r: Rejection = { '@kind': 'IncorrectResourcePayment', rule: 'X' }
    expect(() => formatRejection(r, ctx)).not.toThrow()
  })
})

describe('formatRejection — spot-check exact texts', () => {
  it('NotYourTurn', () => {
    const r: Rejection = { '@kind': 'NotYourTurn', expected: 'kerrigan', actual: 'raynor', rule: 'PLAN_BG_020' }
    expect(formatRejection(r, ctx)[1]).toBe("it's kerrigan's turn (you acted as raynor)")
  })

  it('WrongBuildStep', () => {
    const r: Rejection = { '@kind': 'WrongBuildStep', actual: 'BASE', rule: 'BLD_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe("that command belongs to a different build sub-step (currently BASE)")
  })

  it('IncorrectResourcePayment', () => {
    const r: Rejection = { '@kind': 'IncorrectResourcePayment', cost: { mineral: 2, gas: 1 }, rule: 'RES_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe("payment doesn't match the printed cost (2 mineral + 1 gas)")
  })
})

describe('M9 combat-abilities rejection messages — spot checks', () => {
  it('NoFriendlyArbiterInArea', () => {
    const r: Rejection = { '@kind': 'NoFriendlyArbiterInArea', planet: 'char', areaIndex: 1, rule: 'KEY_BG_130' }
    expect(formatRejection(r, ctx)[1]).toBe('char/area 1 has none of your own Arbiters')
  })

  it('RecallAlreadyUsed', () => {
    const r: Rejection = { '@kind': 'RecallAlreadyUsed', rule: 'KEY_BG_130' }
    expect(formatRejection(r, ctx)[1]).toBe('Recall has already been used this mobilize order')
  })

  it('UnitHasAssist', () => {
    const r: Rejection = { '@kind': 'UnitHasAssist', unit: { type: 'zerg_zergling', index: 0 }, rule: 'KEY_BG_080' }
    expect(formatRejection(r, ctx)[1]).toBe("zerg_zergling #0 has Assist and isn't eligible as a front-line unit yet")
  })

  it('ConsumeRequiresUnitPresent', () => {
    const r: Rejection = { '@kind': 'ConsumeRequiresUnitPresent', rule: 'BTL_BG_030' }
    expect(formatRejection(r, ctx)[1]).toBe('Consume needs a Defiler present in the contested area')
  })
})

describe('M10.1 building/tech-required-unit rejection messages — spot checks', () => {
  it('BuildingLevelSkipped', () => {
    const r: Rejection = {
      '@kind': 'BuildingLevelSkipped',
      track: 'terran_barracks',
      currentLevel: 1,
      attemptedLevel: 3,
      rule: 'BLG_BG_030',
    }
    expect(formatRejection(r, ctx)[1]).toBe(
      'terran_barracks building must be purchased one level at a time (currently level 1, tried level 3)',
    )
  })

  it('InvalidTechRequiredUnitDestroyCost', () => {
    const r: Rejection = {
      '@kind': 'InvalidTechRequiredUnitDestroyCost',
      requiredType: 'protoss_high_templar',
      requiredCount: 2,
      rule: 'BLG_BG_090',
    }
    expect(formatRejection(r, ctx)[1]).toBe(
      "this tech-required unit needs exactly 2 of your own protoss_high_templar unit(s) destroyed as its cost",
    )
  })
})
