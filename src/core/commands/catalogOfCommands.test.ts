import { describe, expect, it } from 'vitest'
import { ALL_COMMAND_TYPES, COMMAND_SPECS } from './catalogOfCommands.js'

// The 111-command roster (base-40 from docs/agents/tasks/implementation.md §7.1, plus M9's
// combat-abilities delta, plus iteration 5's M10.2–M10.5/M11.1–M11.6 catch-up, plus
// `ResolveDrawnEventCard` — rulesEngine cf028d6 split Accelerated Progress's draw from its
// resolution into two commands) — mirrors rulesEngine/docs/data/wire-manifest.json's `commands`.
const EXPECTED_ROSTER = [
  'ChooseFaction',
  'PlacePlanet',
  'PlaceBase',
  'DeclineBasePlacement',
  'PlaceZAxisRoute',
  'PlaceStartingForces',
  // BW14 — the scenarios
  'ChooseScenarioEventCards',
  'PickUpScenarioItem',
  'RepairBunker',
  'PlaceOrder',
  'RevealOrder',
  'ExecuteOrder',
  'ExecuteOrderRemovingToken',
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
  'ResolveDrawnEventCard',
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
  'DestroyExcessUnits',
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
  // ── Brood War (engine BW1-BW10) — 66 -> 99 ─────────────────────────────────
  // BW3 — Leadership cards
  'ChooseLeadershipCard',
  'BuildUnitOntoLeadershipCard',
  'MoveUnitsFromLeadershipCard',
  'UseConclaveFleetReaction',
  'DeclineOrderRevealReaction',
  'UseMaelstromReaction',
  'ChooseRegroupingResourceTokens',
  'TakeOwedResourceTokens',
  'Forfeit',
  'Undo',
  'MoveFactionChoice',
  'UndepleteResourceCards',
  // BW4 — board installations
  'PlaceInstallation',
  'UseWarpGateRelocation',
  'DeclineWarpGateRelocation',
  // BW6 — the Defend order & guard tokens
  'UseDefendOrder',
  'MoveUnitForDefend',
  'TransportUnitForDefend',
  'PassDefendMoveUnits',
  'UseGuardToken',
  // BW7 — the new modules (Assist/Offensive are flags on existing commands, not variants)
  'UseDefensiveModule',
  // BW8/BW9 — the new combat keywords
  'ChooseCollateralDamageTarget',
  'ChooseForcedDestroyTarget',
  'ChooseStartOfBattleForcedDestroyTarget',
  'UseRecharge',
  'DeclineRecharge',
  'UseInfestCommandCenterSwap',
  'DeclineInfestCommandCenterSwap',
  // BW10 — heroes & Stage II Leadership cards
  'PlaceHero',
  'RespawnHero',
  'DeclineHeroRespawn',
  'ChooseHeroRetaliationTarget',
  'DeclineHeroRetaliation',
  'ResearchFreeHeroTechnology',
  'DeclineFreeHeroTechnology',
  'SearchCombatDeck',
  'UseHeroStartOfBattleAbility',
  // ── Brood War (engine BW10.11-BW11) — 99 -> 110 ────────────────────────────
  'BuildFreeWorker',
  'BuildFreeTransport',
  'PlaceConquestPointToken',
  'RotateOrderStack',
  'DeclineOrderStackRotation',
  'PlaceFreeLeadershipUnit',
  'ChoosePsiDisruptorPlanet',
  'RetreatFromPsiDisruptor',
  'UseReturnToAiur',
  'UseUltimateSacrifice',
  'DeclineBonusOrderPlacement',
  // ── Brood War Event cards (engine BW11) — 110 -> 114 ────────────────────────
  'UseDesperateMeasures',
  'UseSubtlePlanning',
].sort()

describe('COMMAND_SPECS', () => {
  it('covers exactly the 121-command roster', () => {
    expect(Object.keys(COMMAND_SPECS).sort()).toEqual(EXPECTED_ROSTER)
    expect(EXPECTED_ROSTER).toHaveLength(121)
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

  it('enum fields declare enumValues, except the catalog-driven open ones (BuildUnit.unit, PurchaseTechnology.techName)', () => {
    const CATALOG_DRIVEN_OPEN_ENUMS = new Set(['unit', 'techName'])
    for (const spec of Object.values(COMMAND_SPECS)) {
      for (const f of spec.fields) {
        if (f.kind === 'enum' && !CATALOG_DRIVEN_OPEN_ENUMS.has(f.name)) {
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

  // Engine commit bf6039b (07-live-defects.md §B2): `RevealOrder` now names the (public) planet
  // instead of an unconstructible `OrderId`, which restores a real drill level — one entry per
  // revealable planet, exactly what `legalCommands` offers.
  it('RevealOrder fields match the model (planet only), groups by planet', () => {
    expect(COMMAND_SPECS.RevealOrder.fields.map((f) => f.name)).toEqual(['planet'])
    expect(COMMAND_SPECS.RevealOrder.fields[0]?.kind).toBe('planetId')
    expect(COMMAND_SPECS.RevealOrder.groupBy).toEqual(['planet'])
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

  // Iteration 5 Stream 2 (doc 02 §1) — Research order sub-steps + M10.4's `special`/
  // `useSpecialDiscount` drill-down wiring.
  describe('M10 — Research order sub-steps and special orders (doc 02)', () => {
    it('PlaceOrder adds `special` as a real drill level, between type and planet', () => {
      expect(COMMAND_SPECS.PlaceOrder.groupBy).toEqual(['type', 'special', 'planet'])
    })

    it('DrawResearchCombatCards / PassResearchStep have just an order field and no groupBy', () => {
      expect(COMMAND_SPECS.DrawResearchCombatCards.fields.map((f) => f.name)).toEqual(['order'])
      expect(COMMAND_SPECS.DrawResearchCombatCards.groupBy).toEqual([])
      expect(COMMAND_SPECS.PassResearchStep.fields.map((f) => f.name)).toEqual(['order'])
      expect(COMMAND_SPECS.PassResearchStep.groupBy).toEqual([])
    })

    it('PurchaseTechnology fields match the model (order, techName, payment), is payment-editable, groups by techName', () => {
      expect(COMMAND_SPECS.PurchaseTechnology.fields.map((f) => f.name)).toEqual(['order', 'techName', 'payment'])
      expect(COMMAND_SPECS.PurchaseTechnology.editable).toEqual(['payment'])
      expect(COMMAND_SPECS.PurchaseTechnology.groupBy).toEqual(['techName'])
      const techName = COMMAND_SPECS.PurchaseTechnology.fields.find((f) => f.name === 'techName')
      expect(techName?.kind).toBe('enum')
      expect(techName?.enumValues).toBeUndefined()
      expect(techName?.suggestFrom).toBe('catalog')
    })

    it('ChooseSpecialResearchCapability fields match the model (order, choice, card) with the two capability values', () => {
      expect(COMMAND_SPECS.ChooseSpecialResearchCapability.fields.map((f) => f.name)).toEqual(['order', 'choice', 'card'])
      expect(COMMAND_SPECS.ChooseSpecialResearchCapability.fields.find((f) => f.name === 'choice')?.enumValues).toEqual([
        'DRAW_EVENT_CARD',
        'TECH_CARD_TO_HAND',
      ])
      expect(COMMAND_SPECS.ChooseSpecialResearchCapability.groupBy).toEqual(['choice'])
    })

    // rulesEngine 1b171ae (closes rulesEngine issue #16): `card` names which purchased physical
    // copy moves to hand — required for TECH_CARD_TO_HAND, absent for DRAW_EVENT_CARD. This
    // catalog has no per-choice conditional-field mechanism, so it's plain `optional`, same as
    // UseConsume's `unitToDestroy`.
    it('ChooseSpecialResearchCapability.card is optional (| null, not forced for DRAW_EVENT_CARD)', () => {
      expect(COMMAND_SPECS.ChooseSpecialResearchCapability.fields.find((f) => f.name === 'card')?.optional).toBe(true)
      expect(COMMAND_SPECS.ChooseSpecialResearchCapability.fields.find((f) => f.name === 'card')?.kind).toBe('cardId')
    })

    it('all four Research commands use the research phase', () => {
      for (const type of [
        'DrawResearchCombatCards',
        'PassResearchStep',
        'PurchaseTechnology',
        'ChooseSpecialResearchCapability',
      ] as const) {
        expect(COMMAND_SPECS[type].phase).toBe('research')
      }
    })

    it('useSpecialDiscount on the five build/purchase commands is carried verbatim: not editable, not groupBy', () => {
      for (const type of ['BuildWorkers', 'BuildTransport', 'BuildUnit', 'BuildBase', 'PurchaseBuildingOrModule'] as const) {
        expect(COMMAND_SPECS[type].fields.map((f) => f.name)).toContain('useSpecialDiscount')
        expect(COMMAND_SPECS[type].groupBy).not.toContain('useSpecialDiscount')
      }
    })
  })

  // B3 (07-live-defects.md) — Retreat's `route` must be a real drill level ahead of the area,
  // not silently dropped, so two different planets' "area 1" can never look identical.
  describe('B3 — Retreat groups by route before destAreaIndex', () => {
    it('Retreat.groupBy is [route, destAreaIndex] (route first)', () => {
      expect(COMMAND_SPECS.Retreat.groupBy).toEqual(['route', 'destAreaIndex'])
    })
  })

  // Iteration 5 Stream 3 (doc 03 §2/§3) — the 13 Event-card commands + PlayEventCard's reshape.
  describe('M11 — Event-card commands (doc 03)', () => {
    it('the 13 straightforward specs match doc 03 §2.1 field-for-field', () => {
      const expected: Record<string, { phase: string; fields: string[]; groupBy: string[] }> = {
        UseEventCardStartOfBattleAbility: { phase: 'combat', fields: ['order', 'card'], groupBy: ['card'] },
        UseRetreatEventCard: {
          phase: 'combat',
          fields: ['order', 'card', 'destAreaIndex', 'units'],
          groupBy: ['card', 'destAreaIndex'],
        },
        UseAdaptiveStrategy: {
          phase: 'combat',
          fields: ['order', 'skirmishIndex', 'card'],
          groupBy: ['skirmishIndex'],
        },
        ChooseAdaptiveStrategyCard: {
          phase: 'combat',
          fields: ['order', 'skirmishIndex', 'chosen'],
          groupBy: ['chosen'],
        },
        UseIndustrialStrategy: { phase: 'regrouping', fields: ['card', 'payment'], groupBy: [] },
        UseProgressiveStrategy: { phase: 'regrouping', fields: ['card'], groupBy: [] },
        UseSpecializedStrategy: { phase: 'regrouping', fields: ['card', 'cards'], groupBy: [] },
        DeclineStrategyChoice: { phase: 'regrouping', fields: ['card'], groupBy: [] },
        UsePreemptiveAction: {
          phase: 'planning',
          fields: ['card', 'type', 'special', 'planet'],
          groupBy: ['type', 'special', 'planet'],
        },
        DeclinePreemptiveAction: { phase: 'planning', fields: [], groupBy: [] },
        UseUnexpectedAction: {
          phase: 'planning',
          fields: ['card', 'type', 'special', 'planet'],
          groupBy: ['type', 'special', 'planet'],
        },
        DeclineUnexpectedAction: { phase: 'planning', fields: [], groupBy: [] },
        UseDoubleTime: { phase: 'execution', fields: ['order', 'card'], groupBy: [] },
      }
      expect(Object.keys(expected)).toHaveLength(13)
      for (const [type, want] of Object.entries(expected)) {
        const spec = COMMAND_SPECS[type as keyof typeof COMMAND_SPECS]
        expect(spec.phase, type).toBe(want.phase)
        expect(
          spec.fields.map((f) => f.name),
          type,
        ).toEqual(want.fields)
        expect(spec.groupBy, type).toEqual(want.groupBy)
      }
    })

    // The engine's `legalUse{Industrial,Progressive,Specialized}Strategy`/
    // `legalDeclineStrategyChoice` all gate on `Frame.RegroupingFrame.pendingStrategyChoices` —
    // Stream 1's placeholder said `combat`, and the code wins.
    it('the four Strategy-choice commands sit in the regrouping phase, not combat', () => {
      for (const type of [
        'UseIndustrialStrategy',
        'UseProgressiveStrategy',
        'UseSpecializedStrategy',
        'DeclineStrategyChoice',
      ] as const) {
        expect(COMMAND_SPECS[type].phase, type).toBe('regrouping')
      }
    })

    it('UseIndustrialStrategy is payment-editable; UseSpecializedStrategy reuses the cardSet aspect', () => {
      expect(COMMAND_SPECS.UseIndustrialStrategy.editable).toEqual(['payment'])
      expect(COMMAND_SPECS.UseSpecializedStrategy.editable).toEqual(['cardSet'])
    })

    it('PlayEventCard carries cards + resolutions, collapses on eventCardResolution, groups by cards', () => {
      const spec = COMMAND_SPECS.PlayEventCard
      expect(spec.fields.map((f) => f.name)).toEqual(['cards', 'resolutions'])
      expect(spec.fields[0]?.kind).toBe('eventCardIdList')
      expect(spec.fields[1]?.kind).toBe('eventCardResolutionMap')
      expect(spec.editable).toEqual(['eventCardResolution'])
      expect(spec.groupBy).toEqual(['cards'])
    })

    it('DeclineEventCards is unchanged — no fields, no groupBy (§5.3)', () => {
      expect(COMMAND_SPECS.DeclineEventCards.fields).toEqual([])
      expect(COMMAND_SPECS.DeclineEventCards.groupBy).toEqual([])
      expect(COMMAND_SPECS.DeclineEventCards.editable).toBeUndefined()
    })
  })
})
