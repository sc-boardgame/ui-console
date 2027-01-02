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

  // Engine commit bf6039b (07-live-defects.md §B2): `OrderNotRevealable` is now keyed by `planet`,
  // not `order` — `RevealOrder` itself no longer names an `OrderId`, so a rejection can no longer
  // point at a buried order the client couldn't have named in the first place.
  it('OrderNotRevealable reads off planet, not order', () => {
    const r: Rejection = { '@kind': 'OrderNotRevealable', planet: 'char', rule: 'EXEC_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe("char has no revealable order for you (empty stack, or its top token isn't yours)")
  })

  it('IncorrectResourcePayment', () => {
    const r: Rejection = { '@kind': 'IncorrectResourcePayment', cost: { mineral: 2, gas: 1 }, rule: 'RES_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe("payment doesn't match the printed cost (2 mineral + 1 gas)")
  })
})

// Engine e16f7ae's wire-manifest catch-up (gap-fix: Mobilize movement can no longer bypass
// Limited Orbital Defense) — MoveUnit/TransportUnit/UseRecall all share this once-per-order check.
describe('Mobilize rejection messages — UnitAlreadyMovedThisOrder', () => {
  it('names the unit and reads lowercase, no trailing period', () => {
    const r: Rejection = {
      '@kind': 'UnitAlreadyMovedThisOrder',
      unit: { type: 'terran_marine', index: 3 },
      rule: 'MOB_BG_030',
    }
    const message = formatRejection(r, ctx)[1]
    expect(message).toBe('terran_marine #3 has already moved once this mobilize order (move, transport, and Recall all count)')
    expect(message[0]).toBe(message[0]?.toLowerCase())
    expect(message.endsWith('.')).toBe(false)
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

describe('iteration 5 — Research rejection messages (M10.2/M10.4)', () => {
  it('NoResearchInProgress names the order', () => {
    const r: Rejection = {
      '@kind': 'NoResearchInProgress',
      order: { owner: 'raynor', type: 'RESEARCH', special: false, index: 0 },
      rule: 'RCH_BG_010',
    }
    expect(formatRejection(r, ctx)[1]).toContain('RESEARCH order[0] of raynor')
  })

  it('WrongResearchStep — ordinary step carries no extra note', () => {
    const r: Rejection = { '@kind': 'WrongResearchStep', actual: 'TECHNOLOGY', rule: 'RCH_BG_020' }
    expect(formatRejection(r, ctx)[1]).toBe("that command doesn't belong to the current research step (currently TECHNOLOGY)")
  })

  it('WrongResearchStep — COMBAT_CARDS says the cards must be drawn', () => {
    const r: Rejection = { '@kind': 'WrongResearchStep', actual: 'COMBAT_CARDS', rule: 'RCH_BG_040' }
    expect(formatRejection(r, ctx)[1]).toContain('the combat cards must be drawn')
  })

  it('WrongResearchStep — SPECIAL_CAPABILITY adds the mandatory/not-declinable note', () => {
    const r: Rejection = { '@kind': 'WrongResearchStep', actual: 'SPECIAL_CAPABILITY', rule: 'RCH_BG_020' }
    expect(formatRejection(r, ctx)[1]).toContain('mandatory, not declinable')
  })

  it('TechnologyNotInDeck', () => {
    const r: Rejection = { '@kind': 'TechnologyNotInDeck', techName: 'neural_parasite', rule: 'RCH_BG_050' }
    expect(formatRejection(r, ctx)[1]).toBe("neural_parasite isn't in your technology deck")
  })

  it('NoFriendlyBase', () => {
    const r: Rejection = { '@kind': 'NoFriendlyBase', planet: 'char', rule: 'RCH_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe(
      "a research order needs one of your bases on char — presence alone isn't enough",
    )
  })

  it('NoTechnologyPurchasedThisOrder', () => {
    const r: Rejection = { '@kind': 'NoTechnologyPurchasedThisOrder', rule: 'SPO_BG_110' }
    expect(formatRejection(r, ctx)[1]).toContain('combat-deck technology purchased on this order')
  })

  it('NotASpecialOrder', () => {
    const r: Rejection = { '@kind': 'NotASpecialOrder', rule: 'SPO_BG_060' }
    expect(formatRejection(r, ctx)[1]).toBe('the one-resource discount is only available on a special (gold) order')
  })

  it('SpecialDiscountAlreadyUsed', () => {
    const r: Rejection = { '@kind': 'SpecialDiscountAlreadyUsed', rule: 'SPO_BG_060' }
    expect(formatRejection(r, ctx)[1]).toBe('this special order has already claimed its one-resource discount')
  })

  it('InsufficientResearchModules', () => {
    const r: Rejection = { '@kind': 'InsufficientResearchModules', owned: 2, rule: 'SPO_BG_020' }
    expect(formatRejection(r, ctx)[1]).toContain('you have 2 R&D module(s)')
  })

  it('ModuleSpaceExhausted', () => {
    const r: Rejection = { '@kind': 'ModuleSpaceExhausted', limit: 5, rule: 'MOD_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe("your faction sheet has 5 module spaces and they're all full")
  })

  it('ModuleComponentLimitExceeded', () => {
    const r: Rejection = {
      '@kind': 'ModuleComponentLimitExceeded',
      module: { race: 'TERRAN', type: 'RESEARCH' },
      limit: 2,
      rule: 'UNIT_BG_050',
    }
    expect(formatRejection(r, ctx)[1]).toBe('you already have all 2 of your printed TERRAN RESEARCH module components built')
  })

  it('UnitComponentLimitExceeded', () => {
    const r: Rejection = { '@kind': 'UnitComponentLimitExceeded', unit: 'terran_marine', limit: 15, rule: 'UNIT_BG_050' }
    expect(formatRejection(r, ctx)[1]).toContain('you already have all 15 of your printed')
  })

  it('WorkerComponentLimitExceeded', () => {
    const r: Rejection = { '@kind': 'WorkerComponentLimitExceeded', limit: 15, rule: 'UNIT_BG_050' }
    expect(formatRejection(r, ctx)[1]).toBe(
      "you already have all 15 of your race's printed worker components in play (available + unavailable + working)",
    )
  })

  it('BaseComponentLimitExceeded', () => {
    const r: Rejection = { '@kind': 'BaseComponentLimitExceeded', limit: 6, rule: 'UNIT_BG_050' }
    expect(formatRejection(r, ctx)[1]).toBe("you already have all 6 of your race's printed base components in play")
  })

  it('TransportComponentLimitExceeded', () => {
    const r: Rejection = { '@kind': 'TransportComponentLimitExceeded', limit: 7, rule: 'UNIT_BG_050' }
    expect(formatRejection(r, ctx)[1]).toBe("you already have all 7 of your race's printed transport components in play")
  })

  it('WrongRaceUpgrade', () => {
    const r: Rejection = { '@kind': 'WrongRaceUpgrade', attempted: 'ZERG', playerRace: 'TERRAN', rule: 'BLG_BG_010' }
    expect(formatRejection(r, ctx)[1]).toBe('ZERG belongs to another race; you play TERRAN')
  })

  it('BlockedByLimitedOrbitalDefense', () => {
    const r: Rejection = { '@kind': 'BlockedByLimitedOrbitalDefense', planet: 'char', areaIndex: 1, rule: 'MOD_BG_060' }
    expect(formatRejection(r, ctx)[1]).toBe(
      'a Limited Orbital Defense module blocks transporting into char area 1',
    )
  })
})

describe('iteration 5 — Event-card rejection messages (M11.1–M11.6)', () => {
  it('EventCardNotInPlayArea', () => {
    const r: Rejection = { '@kind': 'EventCardNotInPlayArea', card: 12, rule: 'BTL_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toContain("isn't in your play area")
  })

  it('NotAStartOfBattleEventCardAbility', () => {
    const r: Rejection = { '@kind': 'NotAStartOfBattleEventCardAbility', card: 12, rule: 'BTL_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toContain('has no start-of-battle ability')
  })

  it('NoAdaptiveStrategyChoicePending', () => {
    const r: Rejection = { '@kind': 'NoAdaptiveStrategyChoicePending', rule: 'KEY_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toBe('no adaptive-strategy draw is waiting on a choice')
  })

  it('NoStrategyChoiceOwed', () => {
    const r: Rejection = { '@kind': 'NoStrategyChoiceOwed', rule: 'REGR_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toBe("you don't owe a strategy choice right now")
  })

  it('WrongStrategyChoiceCommand', () => {
    const r: Rejection = { '@kind': 'WrongStrategyChoiceCommand', card: 41, rule: 'REGR_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toContain("isn't the strategy card that command resolves")
  })

  it('IllegalCombatCardRecoverySelection', () => {
    const r: Rejection = { '@kind': 'IllegalCombatCardRecoverySelection', rule: 'REGR_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toContain("can't be recovered")
  })

  it('NoPlanningPhaseChoiceOwed', () => {
    const r: Rejection = { '@kind': 'NoPlanningPhaseChoiceOwed', rule: 'PLAN_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toBe("you don't owe a Preemptive/Unexpected Action or order-stack rotation choice")
  })

  it('PreemptiveActionChoicePending', () => {
    const r: Rejection = { '@kind': 'PreemptiveActionChoicePending', rule: 'PLAN_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toBe('order placement is paused until every Preemptive Action choice is made')
  })

  it('WrongEventCardEffectCommand', () => {
    const r: Rejection = { '@kind': 'WrongEventCardEffectCommand', card: 55, rule: 'PLAN_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toContain("effect isn't resolved by that command")
  })

  it('IllegalEventCardSelection', () => {
    const r: Rejection = { '@kind': 'IllegalEventCardSelection', rule: 'REGR_BG_XXX' }
    expect(formatRejection(r, ctx)[1]).toBe("that set of event cards can't be executed together")
  })

  it('IllegalEventCardResolution', () => {
    const r: Rejection = { '@kind': 'IllegalEventCardResolution', card: 62, rule: 'REGR_BG_140' }
    expect(formatRejection(r, ctx)[1]).toContain("isn't legal")
  })
})

// rulesEngine main @ 7794f23 — two independent gap-fixes, each adding one Rejection variant
// (rulesEngine's Rejection surface moved 125 -> 127; see model/rejections.ts).
describe('wire-mirror catch-up — 7794f23 (two independent gap-fixes)', () => {
  it('InvalidTechCardChoice (1b171ae, closes rulesEngine issue #16)', () => {
    const r: Rejection = { '@kind': 'InvalidTechCardChoice', rule: 'SPO_BG_110' }
    expect(formatRejection(r, ctx)[1]).toBe(
      `that card choice doesn't fit: name one of this order's purchased tech cards for "take to hand", or none at all for "draw an event card"`,
    )
  })

  it('NoStandardCombatCardRemaining (22e273e, RCH_BG_080 gap-fix)', () => {
    const r: Rejection = { '@kind': 'NoStandardCombatCardRemaining', rule: 'RCH_BG_080' }
    expect(formatRejection(r, ctx)[1]).toBe(
      `there's no standard combat card left anywhere in your draw pile or discard pile`,
    )
  })
})

// The Brood War catch-up (BW2–BW11) — 61 new variants. The exhaustiveness block above already
// proves each has a message; these pin the ones whose message READS FIELDS, because that is where
// a wrong field name degrades silently to a plausible-looking sentence with a `?` in it rather
// than throwing. One per distinct field shape, not one per kind.
describe('Brood War rejections — the field-reading messages', () => {
  it('InsufficientResourceTokens names the resource type in lower case', () => {
    const r: Rejection = { '@kind': 'InsufficientResourceTokens', type: 'GAS', rule: 'RES_BW_105' }
    expect(formatRejection(r, ctx)[1]).toBe(`you don't hold that many gas tokens`)
  })

  it('AreaAlreadyHasBaseOrInstallation names planet and area, and says the limit is per-area', () => {
    const r: Rejection = { '@kind': 'AreaAlreadyHasBaseOrInstallation', planet: 'abaddon', areaIndex: 2, rule: 'INST_BW_010' }
    expect(formatRejection(r, ctx)[1]).toBe(
      'abaddon/area 2 already holds a base or an installation — one per area, whoever owns it',
    )
  })

  it('BlockedByMaelstrom uses the same planet/area rendering', () => {
    const r: Rejection = { '@kind': 'BlockedByMaelstrom', planet: 'antiga_prime', areaIndex: 0, rule: 'MOB_BG_030' }
    expect(formatRejection(r, ctx)[1]).toBe(
      'antiga_prime/area 0 is blocked by Maelstrom — an opposing Dark Archon is there',
    )
  })

  it('WrongLeadershipCardFactionOrStage renders the printed position, not a catalog name', () => {
    const r: Rejection = {
      '@kind': 'WrongLeadershipCardFactionOrStage',
      player: 'raynor',
      card: { faction: 'ALDARIS', stage: 'I', index: 1 },
      rule: 'LEAD_BW_020',
    }
    expect(formatRejection(r, ctx)[1]).toBe(
      `Leadership card ALDARIS I/1 isn't one of your faction's cards for the stage being resolved`,
    )
  })

  it('SpecialOrderPoolExhausted quotes the pool as size/capacity', () => {
    const r: Rejection = { '@kind': 'SpecialOrderPoolExhausted', poolSize: 3, poolCapacity: 3, rule: 'SPO_BW_035' }
    expect(formatRejection(r, ctx)[1]).toBe(
      'your Special Order Pool is full (3/3) — take the event-card option instead',
    )
  })

  it('GuardTokenComponentLimitExceeded says the supply is shared, not per-player', () => {
    const r: Rejection = { '@kind': 'GuardTokenComponentLimitExceeded', limit: 12, rule: 'DEF_BW_040' }
    expect(formatRejection(r, ctx)[1]).toContain('all 12 guard tokens')
    expect(formatRejection(r, ctx)[1]).toContain('shared across every player')
  })

  it('InstallationComponentLimitExceeded names the installation type and its printed count', () => {
    const r: Rejection = {
      '@kind': 'InstallationComponentLimitExceeded',
      installation: 'infested_command_center',
      limit: 2,
      rule: 'UNIT_BG_050',
    }
    expect(formatRejection(r, ctx)[1]).toBe(
      'you already have all 2 of your printed infested_command_center components in play',
    )
  })

  it('BaseNotAnEligibleInstallationSwapTarget reads `target`, the field the engine actually sends', () => {
    const r: Rejection = {
      '@kind': 'BaseNotAnEligibleInstallationSwapTarget',
      target: { owner: 'kerrigan', index: 0 },
      rule: 'INST_BW_050',
    }
    expect(formatRejection(r, ctx)[1]).toBe(
      `base #0 of kerrigan isn't the opposing base this swap can take`,
    )
  })

  it('UnitHeldOnLeadershipCard and NotAHeroStartOfBattleAbility each label their own unit field', () => {
    const held: Rejection = {
      '@kind': 'UnitHeldOnLeadershipCard',
      unit: { owner: 'mengsk', type: 'terran_ghost', index: 0 },
      rule: 'MOB_BG_070',
    }
    expect(formatRejection(held, ctx)[1]).toContain('terran_ghost')
    const hero: Rejection = {
      '@kind': 'NotAHeroStartOfBattleAbility',
      // ⚠ `hero`, not `unit` — the one variant in this family that names its field differently.
      hero: { owner: 'mengsk', type: 'terran_hero_edmund_duke', index: 0 },
      rule: 'HERO_BW_030',
    }
    expect(formatRejection(hero, ctx)[1]).toContain('terran_hero_edmund_duke')
  })

  it('ModuleNotOwned names the module type verbatim', () => {
    const r: Rejection = { '@kind': 'ModuleNotOwned', type: 'DEFENSIVE', rule: 'MOD_BW_120' }
    expect(formatRejection(r, ctx)[1]).toBe(`you haven't built a DEFENSIVE module`)
  })

  it('a missing field degrades to a stand-in rather than printing `undefined`', () => {
    const r: Rejection = { '@kind': 'DefensiveModuleTargetIneligible', rule: 'BTL_BW_065' }
    const line = formatRejection(r, ctx)[1]
    expect(line).toContain('that unit')
    expect(line).not.toContain('undefined')
  })
})

describe('Brood War Stage II/III Leadership-card rejections (rulesEngine BW10.11-BW11)', () => {
  it('NoOrderStackOnPlanet names the planet', () => {
    const r: Rejection = { '@kind': 'NoOrderStackOnPlanet', planet: 'char', rule: 'LEAD_BW_050' }
    expect(formatRejection(r, ctx)[1]).toBe('char has no order stack to rotate')
  })

  it('OpponentOrderCapReached quotes the cap and the planet', () => {
    const r: Rejection = { '@kind': 'OpponentOrderCapReached', planet: 'char', cap: 1, rule: 'LEAD_BW_050' }
    expect(formatRejection(r, ctx)[1]).toBe(
      "Subtle Influence caps you at 1 order(s) on char this Planning phase, and you've reached it",
    )
  })

  it('IllegalConquestPointTokenArea uses the shared planet/area rendering', () => {
    const r: Rejection = { '@kind': 'IllegalConquestPointTokenArea', planet: 'char', areaIndex: 2, rule: 'REGR_BG_110' }
    expect(formatRejection(r, ctx)[1]).toContain('char/area 2')
  })

  it('OrderTypeOverrideNotGranted labels the order', () => {
    const r: Rejection = {
      '@kind': 'OrderTypeOverrideNotGranted',
      order: { owner: 'raynor', type: 'BUILD', special: false, index: 0 },
      rule: 'LEAD_BW_050',
    }
    expect(formatRejection(r, ctx)[1]).toContain('BUILD order[0] of raynor')
  })
})
