import { describe, expect, it } from 'vitest'
import { EVENT_KINDS } from '../model/events.js'
import type { RedactedEvent } from '../model/events.js'
import { EVENT_FORMATTERS, formatEvent, missingEventFormatters } from './event.js'
import type { FmtCtx } from './event.js'

const ctx = (viewer: string | null): FmtCtx => ({ viewer })

describe('EVENT_FORMATTERS exhaustiveness', () => {
  it('has a formatter for every EVENT_KINDS entry', () => {
    expect(missingEventFormatters()).toEqual([])
  })

  it('every declared key is a real EVENT_KINDS entry (no stale/typo keys)', () => {
    const known = new Set<string>(EVENT_KINDS)
    const extra = Object.keys(EVENT_FORMATTERS).filter((k) => !known.has(k))
    expect(extra).toEqual([])
  })
})

describe('formatEvent — unknown kind fallback', () => {
  it('degrades to «Kind» + compact json, never throws', () => {
    const ev: RedactedEvent = { '@kind': 'SomeFutureEvent', foo: 1, bar: 'baz' }
    const line = formatEvent(ev, ctx(null))
    expect(line).toContain('«SomeFutureEvent»')
    expect(line).toContain('"foo":1')
  })

  it('never throws even when a known formatter gets malformed fields', () => {
    const ev: RedactedEvent = { '@kind': 'UnitBuilt' }
    expect(() => formatEvent(ev, ctx(null))).not.toThrow()
  })
})

describe('formatEvent — exact strings', () => {
  it('OrderPlaced', () => {
    const ev: RedactedEvent = { '@kind': 'OrderPlaced', owner: 'raynor', planet: 'char' }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor placed a face-down order on char')
  })

  it('OrderRevealed', () => {
    const ev: RedactedEvent = {
      '@kind': 'OrderRevealed',
      order: { owner: 'raynor', type: 'BUILD', special: false, index: 0 },
      planet: 'char',
    }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor revealed a BUILD order on char')
  })

  it('EventCardDrawn — identity always hidden, own viewer', () => {
    const ev: RedactedEvent = { '@kind': 'EventCardDrawn', player: 'kerrigan' }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('you drew an event card')
    expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan drew an event card')
  })

  // The engine's victory-explanation change (rulesEngine `0e05081`) replaced the bare
  // `kind: VictoryKind` with a `resolution: VictoryResolution` carrying the numbers behind the
  // outcome. A single uncontested crosser has nothing to explain, so the line reads as before.
  it('GameEnded — a single crosser, no tie to break', () => {
    const ev: RedactedEvent = {
      '@kind': 'GameEnded',
      resolution: {
        '@kind': 'Normal',
        thresholds: [{ key: 'raynor', value: 15 }],
        crossers: ['raynor'],
        tiebreak: { decidedBy: null, standings: [] },
      },
      winners: ['raynor'],
    }
    expect(formatEvent(ev, ctx('raynor'))).toBe('GAME OVER — NORMAL victory: raynor')
  })

  it('GameEnded — states WHY when a tiebreaker decided it', () => {
    const ev: RedactedEvent = {
      '@kind': 'GameEnded',
      resolution: {
        '@kind': 'Normal',
        thresholds: [
          { key: 'raynor', value: 15 },
          { key: 'kerrigan', value: 15 },
        ],
        crossers: ['raynor', 'kerrigan'],
        tiebreak: { decidedBy: 'TOTAL_RESOURCES', standings: [] },
      },
      winners: ['raynor'],
    }
    expect(formatEvent(ev, ctx('raynor'))).toBe(
      'GAME OVER — NORMAL victory (2 players crossed their threshold; decided by TOTAL_RESOURCES): raynor',
    )
  })

  it('GameEnded — an end-game finish names the End Draws Near count', () => {
    const ev: RedactedEvent = {
      '@kind': 'GameEnded',
      resolution: {
        '@kind': 'EndGame',
        endDrawsNearCards: 2,
        aldarisOverride: false,
        tiebreak: null,
      },
      winners: ['kerrigan'],
    }
    expect(formatEvent(ev, ctx('raynor'))).toBe(
      'GAME OVER — END_GAME victory (the end of the game was reached (2 "The End Draws Near" cards)): kerrigan',
    )
  })
})

describe('redaction-aware branches', () => {
  describe('StartingHandDrawn', () => {
    it('own viewer (non-empty hand) reads the card names', () => {
      const ev: RedactedEvent = { '@kind': 'StartingHandDrawn', player: 'raynor', hand: [47, 47] }
      expect(formatEvent(ev, ctx('raynor'))).toBe('you drew your starting hand: #47, #47')
    })

    it('other viewer (empty/absent hand) degrades to the generic sentence', () => {
      const ev: RedactedEvent = { '@kind': 'StartingHandDrawn', player: 'kerrigan', hand: [] }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan drew their starting hand')
    })
  })

  describe('StandardCardPlaced', () => {
    it('own viewer (card present) names the card', () => {
      const ev: RedactedEvent = {
        '@kind': 'StandardCardPlaced',
        order: { owner: 'raynor', type: 'MOBILIZE', special: false, index: 0 },
        player: 'raynor',
        side: 'ATTACKER',
        skirmishIndex: 0,
        card: 47,
      }
      expect(formatEvent(ev, ctx('raynor'))).toBe('you placed #47 on skirmish 0')
    })

    it('other viewer (card null) degrades to a face-down mention', () => {
      const ev: RedactedEvent = {
        '@kind': 'StandardCardPlaced',
        order: { owner: 'kerrigan', type: 'MOBILIZE', special: false, index: 0 },
        player: 'kerrigan',
        side: 'DEFENDER',
        skirmishIndex: 0,
        card: null,
      }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan placed a face-down standard card on skirmish 0')
    })
  })

  describe('EventCardsRevealedToOwner', () => {
    it('own viewer (non-empty cards) lists them', () => {
      const ev: RedactedEvent = { '@kind': 'EventCardsRevealedToOwner', player: 'raynor', cards: [5] }
      expect(formatEvent(ev, ctx('raynor'))).toContain('you privately read your drawn event card(s)')
    })

    it('other viewer (empty cards) degrades to the generic sentence', () => {
      const ev: RedactedEvent = { '@kind': 'EventCardsRevealedToOwner', player: 'kerrigan', cards: [] }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan read their drawn event cards')
    })
  })

  // rulesEngine cf028d6: `card` is an Optional on the wire — present only for the drawer, empty
  // for everyone else — the same asymmetric redaction `EventCardsRevealedToOwner` above uses.
  describe('EventCardDrawnForImmediateExecution', () => {
    it('names the card for the drawer himself and says it blocks everything else', () => {
      const ev: RedactedEvent = { '@kind': 'EventCardDrawnForImmediateExecution', player: 'raynor', card: 5 }
      const out = formatEvent(ev, ctx('raynor'))
      expect(out).toContain('you drew')
      expect(out).toContain('resolved before anything else')
    })

    it('degrades to the generic sentence for every other viewer (card absent)', () => {
      const ev: RedactedEvent = { '@kind': 'EventCardDrawnForImmediateExecution', player: 'kerrigan', card: null }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan drew an event card for immediate execution')
    })

    it('never leaks an identity when the field is simply missing', () => {
      const ev: RedactedEvent = { '@kind': 'EventCardDrawnForImmediateExecution', player: 'kerrigan' }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan drew an event card for immediate execution')
    })
  })

  describe('FactionDecksSplit', () => {
    it('own viewer sees deck sizes', () => {
      const ev: RedactedEvent = {
        '@kind': 'FactionDecksSplit',
        player: 'raynor',
        technologyDeck: [1, 2],
        combatCardDrawPile: [3, 4, 5],
      }
      expect(formatEvent(ev, ctx('raynor'))).toBe('you split your faction decks: 2 technology, 3 combat')
    })

    it('other viewer gets the generic sentence', () => {
      const ev: RedactedEvent = {
        '@kind': 'FactionDecksSplit',
        player: 'kerrigan',
        technologyDeck: [],
        combatCardDrawPile: [],
      }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan split their faction decks')
    })
  })

  it('CombatCardReturnedToDeck', () => {
    const ev: RedactedEvent = {
      '@kind': 'CombatCardReturnedToDeck',
      player: 'raynor',
      side: 'ATTACKER',
      skirmishIndex: 1,
    }
    expect(formatEvent(ev, ctx('raynor'))).toBe('the unseen card on skirmish 1 went back on top of your deck')
    expect(formatEvent(ev, ctx('kerrigan'))).toBe("the unseen card on skirmish 1 went back on top of raynor's deck")
  })

  describe('CombatCardPlacedFromDeck', () => {
    it('own viewer sees the card', () => {
      const ev: RedactedEvent = {
        '@kind': 'CombatCardPlacedFromDeck',
        player: 'raynor',
        side: 'ATTACKER',
        skirmishIndex: 1,
        standardCard: 12,
        discardPile: [],
      }
      expect(formatEvent(ev, ctx('raynor'))).toBe('you played #12 from your deck onto skirmish 1')
    })

    it('other viewer sees nothing but the fact it happened', () => {
      const ev: RedactedEvent = {
        '@kind': 'CombatCardPlacedFromDeck',
        player: 'kerrigan',
        side: 'DEFENDER',
        skirmishIndex: 1,
        standardCard: null,
        discardPile: [],
      }
      expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan played a card from their deck onto skirmish 1')
    })
  })
})

describe('M9 combat-abilities event formatters — spot checks', () => {
  it('WorkerDestroyed', () => {
    const ev: RedactedEvent = { '@kind': 'WorkerDestroyed', player: 'raynor' }
    expect(formatEvent(ev, ctx('raynor'))).toBe('you lost a worker')
  })

  // KEY-BG-290 (Terran Combat 17/18, engine e16f7ae's wire-manifest catch-up): a trailing,
  // always-public, once-per-skirmish move — same shape spot-checked for both the owning viewer
  // (who() -> 'you') and a bystander (who() -> the raw player id).
  it('WorkerMovedToUnavailablePool — own viewer', () => {
    const ev: RedactedEvent = { '@kind': 'WorkerMovedToUnavailablePool', player: 'raynor', skirmishIndex: 0 }
    expect(formatEvent(ev, ctx('raynor'))).toBe('you moved a worker to your Unavailable Pool (skirmish 0)')
  })

  it('WorkerMovedToUnavailablePool — other viewer', () => {
    const ev: RedactedEvent = { '@kind': 'WorkerMovedToUnavailablePool', player: 'kerrigan', skirmishIndex: 3 }
    expect(formatEvent(ev, ctx('raynor'))).toBe("kerrigan moved a worker to their Unavailable Pool (skirmish 3)")
  })

  it('RecallUsed carries no fields', () => {
    const ev: RedactedEvent = { '@kind': 'RecallUsed' }
    expect(formatEvent(ev, ctx('raynor'))).toBe('Recall was used')
  })

  // [sc-boardgame/ui-browser#138] The engine emits this on every destruction, splash card or not.
  // The old "credited a splash trigger" line made a player expect splash damage that the rules
  // never owed them (their Irradiate sat in a different skirmish, where nothing died).
  it('SplashTriggerCredited — reports the destruction, never promises splash damage', () => {
    const ev: RedactedEvent = { '@kind': 'SplashTriggerCredited', skirmishIndex: 2, side: 'ATTACKER' }
    const line = formatEvent(ev, ctx(null))
    expect(line).toBe('skirmish 2: ATTACKER destroyed an opposing unit')
    expect(line).not.toMatch(/splash/i)
  })

  it('SkirmishResolved — no splash triggered', () => {
    const ev: RedactedEvent = {
      '@kind': 'SkirmishResolved',
      skirmishIndex: 1,
      returnedToTechnologyDeck: [],
      triggeredSplash: [],
    }
    expect(formatEvent(ev, ctx(null))).toBe('skirmish 1 resolved')
  })

  it('SkirmishResolved — names each splash card that triggered in this skirmish', () => {
    const ev: RedactedEvent = {
      '@kind': 'SkirmishResolved',
      skirmishIndex: 0,
      returnedToTechnologyDeck: [],
      triggeredSplash: [
        { '@kind': 'CardTriggered', side: 'ATTACKER', card: 108 },
        { '@kind': 'CardTriggered', side: 'ATTACKER', card: 7 },
      ],
    }
    expect(formatEvent(ev, ctx(null))).toBe('skirmish 0 resolved — splash damage triggered: #108 (ATTACKER), #7 (ATTACKER)')
  })

  it('SkirmishResolved — tolerates a missing triggeredSplash field', () => {
    const ev: RedactedEvent = { '@kind': 'SkirmishResolved', skirmishIndex: 3 }
    expect(formatEvent(ev, ctx(null))).toBe('skirmish 3 resolved')
  })

  it('ExtraCasualtiesScheduled', () => {
    const ev: RedactedEvent = { '@kind': 'ExtraCasualtiesScheduled', side: 'DEFENDER', count: 2 }
    expect(formatEvent(ev, ctx(null))).toBe('DEFENDER scheduled 2 extra casualty/casualties (Nuke)')
  })

  it('CloakWithdrawalAwaited', () => {
    const ev: RedactedEvent = {
      '@kind': 'CloakWithdrawalAwaited',
      skirmishIndex: 0,
      side: 'ATTACKER',
      unit: { type: 'terran_ghost', index: 1 },
    }
    expect(formatEvent(ev, ctx(null))).toBe('skirmish 0: ATTACKER must decide whether to withdraw terran_ghost #1')
  })

  it('ExcessUnitLossPending', () => {
    const ev: RedactedEvent = { '@kind': 'ExcessUnitLossPending', side: 'ATTACKER', requiredCount: 1 }
    expect(formatEvent(ev, ctx(null))).toBe("ATTACKER must choose 1 unit(s) to lose — over the area's limit")
  })

  it('CloakWithdrawalImpossible', () => {
    const ev: RedactedEvent = {
      '@kind': 'CloakWithdrawalImpossible',
      skirmishIndex: 1,
      side: 'DEFENDER',
      unit: { type: 'terran_wraith', index: 2 },
    }
    expect(formatEvent(ev, ctx(null))).toBe(
      'skirmish 1: terran_wraith #2 could not withdraw, no area has room for it',
    )
  })

  it('SplashCasualtyResolved (CardTriggered, returned to technology deck)', () => {
    const ev: RedactedEvent = {
      '@kind': 'SplashCasualtyResolved',
      resolved: { '@kind': 'CardTriggered', side: 'ATTACKER', card: 9 },
      returnedToTechnologyDeck: true,
    }
    expect(formatEvent(ev, ctx(null))).toBe('the splash damage from #9 (ATTACKER) is settled — returned to technology deck')
  })

  it('PlayAreaTechnologyReturnedToDeck — own viewer', () => {
    const ev: RedactedEvent = { '@kind': 'PlayAreaTechnologyReturnedToDeck', player: 'raynor', card: 30 }
    expect(formatEvent(ev, ctx('raynor'))).toBe('you returned #30 to your technology deck')
  })
})

describe('iteration 5 — three changed formatters', () => {
  it('OrderRevealed — special order gets the "a special" article', () => {
    const ev: RedactedEvent = {
      '@kind': 'OrderRevealed',
      order: { owner: 'raynor', type: 'RESEARCH', special: true, index: 0 },
      planet: 'char',
    }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor revealed a special RESEARCH order on char')
  })

  it('PlanningPhaseBegan — appends the Preemptive Action tail only when non-empty', () => {
    const withPreemptive: RedactedEvent = {
      '@kind': 'PlanningPhaseBegan',
      firstPlayer: 'raynor',
      pending: ['raynor', 'kerrigan'],
      pendingPreemptiveActionChoices: ['kerrigan'],
    }
    expect(formatEvent(withPreemptive, ctx(null))).toContain('1 player(s) may play a Preemptive Action first')

    const withoutPreemptive: RedactedEvent = {
      '@kind': 'PlanningPhaseBegan',
      firstPlayer: 'raynor',
      pending: ['raynor'],
      pendingPreemptiveActionChoices: [],
    }
    expect(formatEvent(withoutPreemptive, ctx(null))).not.toContain('Preemptive Action')
  })

  it('RegroupingPhaseBegan — appends the waiting-on-strategy-choice tail only when non-empty', () => {
    const waiting: RedactedEvent = {
      '@kind': 'RegroupingPhaseBegan',
      pendingStrategyChoices: ['kerrigan'],
    }
    expect(formatEvent(waiting, ctx(null))).toBe('Regrouping phase began — waiting on 1 strategy choice(s)')

    const clear: RedactedEvent = { '@kind': 'RegroupingPhaseBegan', pendingStrategyChoices: [] }
    expect(formatEvent(clear, ctx(null))).toBe('Regrouping phase began')
  })
})

describe('iteration 5 — new event formatters (M10.2–M11.6) spot checks', () => {
  it('ResearchStarted / ResearchStepAdvanced', () => {
    expect(
      formatEvent({ '@kind': 'ResearchStarted', owner: 'raynor', planet: 'char' }, ctx('raynor')),
    ).toBe('you began a research order on char')
    expect(
      formatEvent({ '@kind': 'ResearchStepAdvanced', owner: 'raynor', step: 'TECHNOLOGY' }, ctx('raynor')),
    ).toContain('research step advanced to TECHNOLOGY')
  })

  it('TechnologyPurchased — destination decides the tail, card identities are always public', () => {
    const toCombatDeck: RedactedEvent = {
      '@kind': 'TechnologyPurchased',
      owner: 'kerrigan',
      techName: 'neural_parasite',
      cardsGained: [101, 102],
      destination: 'COMBAT_DECK',
      technologyDeckSize: 3,
      combatCardDrawPileSize: 10,
      discardPile: [],
      playAreaTechnologies: [],
      payments: [],
    }
    // Public even though `viewer` isn't `owner` — RCH-BG-060's "must be announced".
    expect(formatEvent(toCombatDeck, ctx('raynor'))).toBe(
      'kerrigan purchased neural_parasite (2 card(s) → combat deck, deck reshuffled)',
    )

    const toPlayArea: RedactedEvent = { ...toCombatDeck, destination: 'PLAY_AREA' }
    expect(formatEvent(toPlayArea, ctx('raynor'))).toContain('→ play area')
  })

  it('TechnologyCardMovedToHand — hand is owner-only, branch on emptiness', () => {
    const own: RedactedEvent = {
      '@kind': 'TechnologyCardMovedToHand',
      owner: 'raynor',
      hand: [101],
      combatCardDrawPileSize: 14,
    }
    expect(formatEvent(own, ctx('raynor'))).toBe('you took a purchased technology card into hand (draw pile: 14)')

    const other: RedactedEvent = { ...own, owner: 'kerrigan', hand: [] }
    expect(formatEvent(other, ctx('raynor'))).toBe('kerrigan took a purchased technology card into hand (draw pile: 14)')
  })

  it('BattleWideBonusGranted / CardPlayConstraintImposed', () => {
    const ev: RedactedEvent = {
      '@kind': 'BattleWideBonusGranted',
      side: 'ATTACKER',
      card: 11,
      bonus: { '@kind': 'GrantsBattleWideBonus', attackBonus: 0, healthBonus: 2 },
    }
    expect(formatEvent(ev, ctx(null))).toBe('ATTACKER gained a whole-battle bonus (+2 health) from event card #11')

    const constraint: RedactedEvent = { '@kind': 'CardPlayConstraintImposed', constrainedSide: 'DEFENDER', card: 12 }
    expect(formatEvent(constraint, ctx(null))).toContain('DEFENDER must place combat cards first and face-up')
  })

  it('AdaptiveStrategyCardsDrawn / AdaptiveStrategyCardChosen — candidates are owner-only, branch on presence', () => {
    const ownDrawn: RedactedEvent = {
      '@kind': 'AdaptiveStrategyCardsDrawn',
      player: 'raynor',
      side: 'ATTACKER',
      skirmishIndex: 1,
      card: 40,
      candidateA: 47,
      candidateB: 52,
      combatCardDrawPileSize: 5,
      discardPile: [],
    }
    expect(formatEvent(ownDrawn, ctx('raynor'))).toBe('you drew two candidates for skirmish 1: #47, #52')

    const otherDrawn: RedactedEvent = { ...ownDrawn, player: 'kerrigan', candidateA: null, candidateB: null }
    expect(formatEvent(otherDrawn, ctx('raynor'))).toBe('kerrigan drew two adaptive-strategy candidates for skirmish 1')

    const ownChosen: RedactedEvent = {
      '@kind': 'AdaptiveStrategyCardChosen',
      player: 'raynor',
      side: 'ATTACKER',
      skirmishIndex: 1,
      chosen: 47,
      discarded: 52,
    }
    expect(formatEvent(ownChosen, ctx('raynor'))).toBe('you kept #47 and discarded #52 on skirmish 1')

    const otherChosen: RedactedEvent = { ...ownChosen, player: 'kerrigan', chosen: null }
    expect(formatEvent(otherChosen, ctx('raynor'))).toContain('discarded #52')
    expect(formatEvent(otherChosen, ctx('raynor'))).not.toContain('kept')
  })

  it('Strategy family: IndustrialStrategyUsed / CombatCardsRecoveredByStrategy / StrategyChoiceResolved / StrategyCardSuperseded', () => {
    expect(
      formatEvent(
        { '@kind': 'IndustrialStrategyUsed', player: 'raynor', card: 41, payment: [] },
        ctx('raynor'),
      ),
    ).toContain('used event card #41 for a conquest point')
    expect(
      formatEvent(
        { '@kind': 'CombatCardsRecoveredByStrategy', player: 'raynor', card: 42, cards: [1, 2] },
        ctx('raynor'),
      ),
    ).toBe('you recovered 2 combat card(s) into hand via event card #42')
    expect(formatEvent({ '@kind': 'StrategyChoiceResolved', player: 'raynor' }, ctx('raynor'))).toBe(
      'you resolved your strategy choice',
    )
    expect(
      formatEvent({ '@kind': 'StrategyCardSuperseded', player: 'kerrigan', superseded: 43 }, ctx('raynor')),
    ).toBe("event card #43 was discarded — superseded by kerrigan's new strategy card")
  })

  it('event-card effect formatters (M11.3–M11.6) spot checks', () => {
    expect(
      formatEvent({ '@kind': 'EventCardDiscardedFromPlayArea', player: 'raynor', card: 44 }, ctx('raynor')),
    ).toBe('event card #44 left your play area')

    expect(
      formatEvent(
        {
          '@kind': 'UnitsGrantedByEventCard',
          player: 'raynor',
          card: 45,
          units: [{ type: 'terran_marine', index: 0 }, { type: 'terran_marine', index: 1 }],
          planet: 'char',
          areaIndex: 1,
        },
        ctx('raynor'),
      ),
    ).toContain('2 terran_marine in char/area 1')

    expect(
      formatEvent(
        {
          '@kind': 'TransportsGrantedByEventCard',
          player: 'raynor',
          card: 46,
          transportRoutes: [{ key: { owner: 'raynor', index: 0 }, value: 3 }],
        },
        ctx('raynor'),
      ),
    ).toContain('(r3)')

    expect(
      formatEvent(
        {
          '@kind': 'AreasDepletedByEventCard',
          player: 'raynor',
          card: 47,
          depletions: [
            { key: { planet: 'char', areaIndex: 1 }, value: 'PARTIALLY_DEPLETED' },
            { key: { planet: 'tarsonis', areaIndex: 0 }, value: 'FULLY_DEPLETED' },
          ],
        },
        ctx(null),
      ),
    ).toBe('event card #47 depleted char/a1 (→ PARTIALLY_DEPLETED), tarsonis/a0 (→ FULLY_DEPLETED)')

    expect(
      formatEvent({ '@kind': 'WorkersGrantedByEventCard', player: 'raynor', card: 48, workers: 2 }, ctx('raynor')),
    ).toBe('event card #48 granted you 2 worker(s) (available)')

    expect(
      formatEvent(
        { '@kind': 'AreaUndepletedByEventCard', player: 'raynor', card: 49, area: { planet: 'char', areaIndex: 1 } },
        ctx(null),
      ),
    ).toBe('event card #49 restored char/a1 to full')

    expect(
      formatEvent(
        {
          '@kind': 'TransportsRelocatedByEventCard',
          player: 'raynor',
          card: 50,
          newRoutes: [{ key: { owner: 'raynor', index: 0 }, value: 4 }, { key: { owner: 'raynor', index: 1 }, value: 9 }],
        },
        ctx('raynor'),
      ),
    ).toBe('event card #50 moved 2 of your transports (t0 → r4, t1 → r9)')

    expect(
      formatEvent(
        {
          '@kind': 'NavigationRouteEndpointsSwapped',
          player: 'raynor',
          card: 51,
          routeA: 11,
          routeAMajorEnd: true,
          newRouteAEndpoint: { planet: 'char', side: 'NORTH' },
          routeB: 14,
          routeBMajorEnd: false,
          newRouteBEndpoint: { planet: 'aiur', side: 'SOUTH' },
        },
        ctx(null),
      ),
    ).toBe(
      'event card #51 swapped the ends of two z-axis routes: r11 major (now char/NORTH) ↔ r14 minor (now aiur/SOUTH)',
    )

    expect(
      formatEvent(
        { '@kind': 'BuildingGrantedByEventCard', player: 'raynor', card: 52, building: 'terran_barracks', track: 'FIRST', level: 2, payments: [] },
        ctx('raynor'),
      ),
    ).toContain('(FIRST, level 2)')

    expect(
      formatEvent(
        { '@kind': 'ModuleGrantedByEventCard', player: 'raynor', card: 53, module: { race: 'TERRAN', type: 'RESEARCH_AND_DEVELOPMENT' }, payments: [] },
        ctx('raynor'),
      ),
    ).toContain('RESEARCH_AND_DEVELOPMENT module')

    expect(
      formatEvent(
        {
          '@kind': 'TechnologyGrantedByEventCard',
          player: 'raynor',
          card: 54,
          techName: 'neural_parasite',
          cardsGained: [101],
          destination: 'PLAY_AREA',
          technologyDeckSize: 2,
          combatCardDrawPileSize: 10,
          discardPile: [],
          playAreaTechnologies: [],
          payments: [],
        },
        ctx('raynor'),
      ),
    ).toContain('→ play area')

    expect(
      formatEvent(
        { '@kind': 'TechnologyCardMovedToHandByEventCard', player: 'raynor', card: 55, hand: [101], combatCardDrawPileSize: 9 },
        ctx('raynor'),
      ),
    ).toContain('your hand')

    expect(
      formatEvent(
        { '@kind': 'EventCardDiscardedBySaboteur', actor: 'raynor', targetOwner: 'kerrigan', target: 56 },
        ctx('raynor'),
      ),
    ).toBe("you used a Saboteur to discard event card #56 from kerrigan's play area")

    expect(
      formatEvent({ '@kind': 'EventCardShuffledBackIntoDeck', player: 'raynor', card: 57, eventDeckSize: 32 }, ctx(null)),
    ).toBe('event card #57 was shuffled back into the event deck (32 cards)')
  })

  it('Planning-phase & pre-execution Event cards (M11.6)', () => {
    expect(
      formatEvent({ '@kind': 'PreemptiveActionUsed', player: 'raynor', card: 58, planet: 'char' }, ctx('raynor')),
    ).toBe('you used event card #58 to place a bonus order on char')
    expect(formatEvent({ '@kind': 'PreemptiveActionDeclined', player: 'raynor' }, ctx('raynor'))).toBe(
      'you declined your Preemptive Action',
    )
    expect(
      formatEvent({ '@kind': 'UnexpectedActionUsed', player: 'raynor', card: 59, planet: 'char' }, ctx('raynor')),
    ).toContain('to place a bonus order on char')
    expect(formatEvent({ '@kind': 'UnexpectedActionDeclined', player: 'raynor' }, ctx('raynor'))).toBe(
      'you declined your Unexpected Action',
    )
    expect(
      formatEvent({ '@kind': 'PlanningPhaseCloseChoicesOpened', pendingUnexpectedActionChoices: ['raynor', 'kerrigan'] }, ctx(null)),
    ).toBe('planning is closing — 2 player(s) may still play an Unexpected Action')
    expect(formatEvent({ '@kind': 'DoubleTimeUsed', player: 'raynor', card: 60, order: { owner: 'raynor', type: 'BUILD', special: false, index: 0 } }, ctx('raynor'))).toBe(
      'you used event card #60 — all workers returned to your pool',
    )
  })
})

describe('redaction rule — DrawnUnread never renders by name (event side)', () => {
  it('EventCardDrawn never carries or leaks a card identity, for the owner or anyone else', () => {
    const ev: RedactedEvent = { '@kind': 'EventCardDrawn', player: 'raynor' }
    const ownLine = formatEvent(ev, ctx('raynor'))
    const otherLine = formatEvent(ev, ctx('kerrigan'))
    expect(ownLine).toBe('you drew an event card')
    expect(otherLine).toBe('raynor drew an event card')
    // Neither rendering can possibly name a card — the event itself carries no card field.
    expect(ownLine).not.toMatch(/#\d/)
    expect(otherLine).not.toMatch(/#\d/)
  })
})

/**
 * [sc-boardgame/ui-browser#22] *"when a command is revealed, it just says 'a' command was revealed
 * in the event log — it should say which command. Also: when a special command is executed it does
 * not say 'special'."*
 *
 * Root cause: these formatters read a NESTED `order: OrderId`, which only the engine's internal
 * `Event` carries. The live feed sends `RedactedEvent`s, which flatten the same facts onto
 * top-level `owner`/`type`/`special` fields — so every real game hit the anonymous fallback, and
 * every `order?.owner` read produced `'?'`.
 *
 * Every case below uses the REAL redacted shape, taken from rulesEngine's
 * `view/RedactedEvent.java`. The pre-existing cases above deliberately keep using the nested shape:
 * a raw journal (a bug report's own event log) really does send it, and both must keep working.
 */
describe('#22 — the REDACTED wire shape, which is what a live game actually sends', () => {
  it('OrderRevealed names the owner and the order type', () => {
    const ev: RedactedEvent = { '@kind': 'OrderRevealed', owner: 'raynor', type: 'BUILD', planet: 'char', special: false }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor revealed a BUILD order on char')
  })

  it('OrderRevealed says "special" for a special order', () => {
    const ev: RedactedEvent = { '@kind': 'OrderRevealed', owner: 'raynor', type: 'MOBILIZE', planet: 'char', special: true }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor revealed a special MOBILIZE order on char')
  })

  it('OrderRevealed still falls back to anonymous copy when the wire carries neither shape', () => {
    expect(formatEvent({ '@kind': 'OrderRevealed', planet: 'char' }, ctx('kerrigan'))).toBe(
      'an order was revealed on char',
    )
  })

  it('OrderReturned names its owner, and omits the type the redacted event does not carry', () => {
    // `RedactedEvent.OrderReturned` is `(owner, planet)` by design — the engine's own comment says
    // the type was already made public by the preceding OrderRevealed.
    const ev: RedactedEvent = { '@kind': 'OrderReturned', owner: 'raynor', planet: 'char' }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe("raynor's order returned on char")
  })

  it('the build family names the acting player instead of "?"', () => {
    const cases: [RedactedEvent, string][] = [
      [{ '@kind': 'WorkersBuilt', owner: 'raynor', count: 2 }, 'raynor built 2 worker(s)'],
      [{ '@kind': 'TransportBuilt', owner: 'raynor', route: 3 }, 'raynor built a transport on route r3'],
      [
        { '@kind': 'BaseBuilt', owner: 'raynor', base: { owner: 'raynor', index: 1 }, planet: 'char', areaIndex: 2 },
        'raynor built base #1 of raynor on char/area 2',
      ],
      [{ '@kind': 'ModulePurchased', owner: 'raynor', module: { race: 'TERRAN', type: 'SUPPLY' } }, 'raynor purchased SUPPLY module'],
      [{ '@kind': 'MobilizationStarted', owner: 'raynor', planet: 'char' }, "raynor's mobilize order on char began"],
      [{ '@kind': 'BuildingStarted', owner: 'raynor', planet: 'char', step: 'UNITS' }, "raynor's build order began on char (step UNITS)"],
    ]
    for (const [ev, expected] of cases) {
      expect(formatEvent(ev, ctx('kerrigan')), ev['@kind'] as string).toBe(expected)
    }
  })

  it('degrades to "?" only when NEITHER shape carries an owner', () => {
    expect(formatEvent({ '@kind': 'WorkersBuilt', count: 1 }, ctx('kerrigan'))).toBe('? built 1 worker(s)')
  })

  it('still reads the nested `order` shape a raw journal sends', () => {
    const ev: RedactedEvent = { '@kind': 'WorkersBuilt', order: { owner: 'raynor', type: 'BUILD', special: false, index: 0 }, count: 2 }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor built 2 worker(s)')
  })

  it('says "you" for the viewer, through the flat field too', () => {
    const ev: RedactedEvent = { '@kind': 'OrderRevealed', owner: 'kerrigan', type: 'RESEARCH', planet: 'char', special: true }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('you revealed a special RESEARCH order on char')
  })

  it.each([
    [{ '@kind': 'OrderReturned', owner: 'kerrigan', planet: 'char' }, 'your order returned on char'],
    [{ '@kind': 'HandLimitExceeded', player: 'kerrigan' }, 'you are over the combat-card hand limit'],
  ] as [RedactedEvent, string][])('addresses the viewer in correct English: %o', (ev, expected) => {
    expect(formatEvent(ev, ctx('kerrigan'))).toBe(expected)
  })

  it.each(EVENT_KINDS)('%s never says "you\'s", "you is" or "you … their"', (kind) => {
    const me = 'kerrigan'
    const id = { owner: me, type: 'x', index: 0 }
    const ev: RedactedEvent = { '@kind': kind, player: me, owner: me, planet: 'char', base: id }
    expect(formatEvent(ev, ctx(me))).not.toMatch(/\byou('s| is\b|\b.*\btheir\b)/)
  })
})

// The Brood War catch-up (BW2–BW11) — 56 new kinds. The exhaustiveness block at the top already
// proves each has a formatter; these pin the ones with real branching, because that is where a
// wrong field name degrades into a plausible sentence with a `?` in it rather than throwing.
describe('Brood War events', () => {
  const k = ctx('kerrigan')
  const UNIT = { owner: 'raynor', type: 'terran_marine', index: 3 }
  const CARD = { faction: 'RAYNOR', stage: 'I', index: 0 }

  it('Collateral Damage is triggered per skirmish and resolved after all of them (engine 42a5e5d)', () => {
    expect(formatEvent({ '@kind': 'CollateralDamageTriggered', skirmishIndex: 1, side: 'ATTACKER' }, k)).toBe(
      'skirmish 1: ATTACKER triggered Collateral Damage (chosen after all skirmishes resolve)',
    )
    expect(formatEvent({ '@kind': 'CollateralDamageResolved', skirmishIndex: 1, side: 'ATTACKER' }, k)).toBe(
      "ATTACKER's Collateral Damage from skirmish 1 was settled",
    )
  })

  it('a redacted Leadership commitment says a card was committed, never invents one', () => {
    expect(formatEvent({ '@kind': 'LeadershipCardCommitted', player: 'raynor' }, k)).toBe(
      'raynor committed a Leadership card (face-down)',
    )
    expect(formatEvent({ '@kind': 'LeadershipCardCommitted', player: 'raynor', card: CARD }, k)).toBe(
      'raynor committed Leadership card RAYNOR I/0',
    )
  })

  it('a redacted hero deck search says a search happened, never invents the card', () => {
    const hidden: RedactedEvent = { '@kind': 'CombatCardSearchedByHero', player: 'raynor', combatCardDrawPileSize: 11 }
    expect(formatEvent(hidden, k)).toBe('raynor searched their Combat deck (draw pile: 11, reshuffled)')
    const own: RedactedEvent = { '@kind': 'CombatCardSearchedByHero', player: 'kerrigan', found: 47, combatCardDrawPileSize: 11 }
    expect(formatEvent(own, k)).toBe('you searched out #47 (draw pile: 11, reshuffled)')
  })

  it('LeadershipCardsRevealed marks which cards stay in play', () => {
    const ev: RedactedEvent = {
      '@kind': 'LeadershipCardsRevealed',
      stage: 'I',
      chosen: [{ key: 'raynor', value: CARD }],
      keptInPlayArea: ['raynor'],
    }
    expect(formatEvent(ev, k)).toBe(
      'Stage I Leadership cards revealed — raynor: Leadership card RAYNOR I/0 (stays in play)',
    )
  })

  it('a hero arrival names the figure freed by a destruction when HERO-BW-050 applied', () => {
    const plain: RedactedEvent = { '@kind': 'HeroPlaced', player: 'raynor', unit: UNIT, card: CARD, planet: 'char', areaIndex: 2 }
    expect(formatEvent(plain, k)).toBe('raynor placed terran_marine #3 in char area 2')
    const freed: RedactedEvent = {
      ...plain,
      '@kind': 'HeroRespawned',
      destroyedForFigure: { owner: 'raynor', type: 'terran_marine', index: 1 },
    }
    expect(formatEvent(freed, k)).toBe(
      'raynor respawned terran_marine #3 in char area 2, destroying terran_marine #1 to free the figure',
    )
  })

  it('a hero retaliation names whichever of the three target variants was destroyed', () => {
    const unit: RedactedEvent = {
      '@kind': 'HeroRetaliationTargetDestroyed',
      player: 'kerrigan',
      target: { '@kind': 'DestroyUnit', unit: UNIT },
    }
    expect(formatEvent(unit, k)).toBe('your hero retaliation destroyed terran_marine #3')
    const base: RedactedEvent = {
      '@kind': 'HeroRetaliationTargetDestroyed',
      player: 'kerrigan',
      target: { '@kind': 'DestroyBase', base: { owner: 'raynor', index: 1 } },
    }
    expect(formatEvent(base, k)).toBe('your hero retaliation destroyed base #1 of raynor')
    const inst: RedactedEvent = {
      '@kind': 'HeroRetaliationTargetDestroyed',
      player: 'kerrigan',
      target: { '@kind': 'DestroyInstallation', installation: { owner: 'raynor', type: 'warp_gate_token', index: 0 } },
    }
    expect(formatEvent(inst, k)).toBe('your hero retaliation destroyed warp_gate_token #0 of raynor')
  })

  it('an unknown retaliation variant degrades rather than throwing', () => {
    const ev: RedactedEvent = {
      '@kind': 'HeroRetaliationTargetDestroyed',
      player: 'kerrigan',
      target: { '@kind': 'DestroySomethingFuture' },
    }
    expect(formatEvent(ev, k)).toBe('your hero retaliation destroyed something')
  })

  it('CombatCardsFlipped reads as sub-step (a) only, with the reinforcement half optional', () => {
    const ev: RedactedEvent = {
      '@kind': 'CombatCardsFlipped',
      skirmishIndex: 1,
      attackerStandard: 12,
      attackerReinforcement: 30,
      defenderStandard: 44,
    }
    expect(formatEvent(ev, k)).toBe('skirmish 1 cards flipped face-up: #12, #30, #44')
  })

  it('ResourceTokensGranted renders the wire-encoded token map', () => {
    const ev: RedactedEvent = {
      '@kind': 'ResourceTokensGranted',
      player: 'kerrigan',
      tokens: [{ key: 'MINERAL', value: 2 }, { key: 'GAS', value: 1 }],
    }
    expect(formatEvent(ev, k)).toBe('you gained 2 mineral, 1 gas in resource tokens')
  })

  it('the optional rules say what they did', () => {
    const say = (ev: RedactedEvent) => formatEvent(ev, k)
    expect(say({ '@kind': 'FactionDealt', player: 'kerrigan', faction: 'RAYNOR' })).toBe('you were dealt faction RAYNOR')
    const place = { '@kind': 'CarriedBy', unit: { owner: 'raynor', type: 'terran_marine', index: 1 } }
    expect(say({ '@kind': 'ScenarioItemPlaced', item: 'URAJ_CRYSTAL', place })).toContain('carries the Uraj crystal')
    expect(
      say({ '@kind': 'ScenarioItemPlaced', item: 'KHALIS_CRYSTAL', place: { '@kind': 'InArea', planet: 'torus', areaIndex: 1 } }),
    ).toBe('the Khalis crystal lies on torus area 1')
    expect(say({ '@kind': 'OvermindTurnEnded', overmind: 'unplayed_overmind' })).toBe("the Overmind's turn is over")
    expect(say({ '@kind': 'GameEnded', winners: ['kerrigan'], resolution: { '@kind': 'Elimination', survivor: 'kerrigan' } })).toBe(
      'GAME OVER — ELIMINATION victory: kerrigan',
    )
    expect(say({ '@kind': 'PlayerForfeited', player: 'raynor' })).toBe('raynor forfeited the game')
    expect(say({ '@kind': 'PlayerForfeited', player: 'kerrigan' })).toBe('you forfeited the game')
    expect(say({ '@kind': 'MoveUndone', player: 'raynor' })).toBe('raynor undid the last move')
    expect(say({ '@kind': 'UndoPointSet', player: 'kerrigan' })).toBe('you can undo this move')
    expect(say({ '@kind': 'UndoPointsCleared' })).toBe('the moves so far can no longer be undone')
    expect(say({ '@kind': 'FactionChoiceMoved', player: 'raynor', last: true })).toBe('raynor will choose a faction after the others')
    expect(say({ '@kind': 'ExtraEventCardExecutionChanged', player: 'raynor', available: true })).toBe('raynor may execute one more event card (Versatile Strategy)')
    expect(say({ '@kind': 'ExtraEventCardExecutionChanged', player: 'kerrigan', available: false })).toBe(
      'you had the last chance to execute an event card this round',
    )
    expect(say({ '@kind': 'RegroupingDecisionsDropped', player: 'raynor' })).toBe(
      'raynor will decide nothing more in this Regrouping Phase',
    )
    expect(say({ '@kind': 'LeadershipCardDecisionLapsed', player: 'raynor', card: { faction: 'TASSADAR', stage: 'III', index: 0 } })).toContain(
      'has no effect: raynor had no legal choice left',
    )
    expect(say({ '@kind': 'EventCardsSetAside', player: 'raynor', cards: [] })).toBe('raynor put Event cards aside for later rounds')
    expect(say({ '@kind': 'ResourceTokensOwed', player: 'kerrigan', amount: 2 })).toBe('areas pay you 2 resource token(s)')
    expect(say({ '@kind': 'OwedResourceTokensTaken', player: 'raynor', tokens: [{ key: 'GAS', value: 2 }] })).toBe(
      'raynor took 2 gas in resource tokens',
    )
    expect(
      say({ '@kind': 'SpecialOrderTokenRemoved', order: { owner: 'raynor', type: 'BUILD', special: true, index: 0 } }),
    ).toBe("raynor's special BUILD token leaves the game for good")
  })

  it('an empty undeplete list is a real outcome — the "may" declined — not a missing field', () => {
    const ev: RedactedEvent = { '@kind': 'ResourceCardsUndepletedByLeadershipCard', player: 'kerrigan', areas: [] }
    expect(formatEvent(ev, k)).toBe('you un-depleted nothing')
  })

  it('every roster-opening event names who is being waited on', () => {
    // Each of these genuinely pauses a step on its roster, so a line that named nobody would make
    // the game look hung — and an empty roster has to read as an empty roster, not as a hole.
    const cases: [RedactedEvent, string][] = [
      [{ '@kind': 'LeadershipChoiceOpened', stage: 'I', awaiting: ['raynor', 'kerrigan'] },
       'Stage I Leadership choice opened — waiting on raynor, kerrigan'],
      [{ '@kind': 'OrderRevealReactionsOpened', pending: ['raynor'] },
       'reaction window opened on the revealed order — waiting on raynor'],
      [{ '@kind': 'UndepleteChoiceOpened', pending: ['raynor'] },
       'un-deplete choice opened for raynor'],
      [{ '@kind': 'WarpGateRelocationChoiceOpened', pending: [] },
       'Warp Gate relocation offered to nobody'],
      [{ '@kind': 'HeroRespawnChoiceOpened', pending: ['raynor'] },
       'hero respawn offered to raynor'],
    ]
    for (const [ev, expected] of cases) expect(formatEvent(ev, k), ev['@kind'] as string).toBe(expected)
  })

  it('installation events resolve the printed name through the catalog, and the raw key without one', () => {
    const ev: RedactedEvent = {
      '@kind': 'InstallationPlaced',
      player: 'kerrigan',
      installation: { owner: 'kerrigan', type: 'overmind_token', index: 0 },
      planet: 'char',
      areaIndex: 0,
    }
    expect(formatEvent(ev, k)).toBe('you placed overmind_token #0 of kerrigan in char area 0')
  })

  it('every formatter survives an event carrying none of its fields', () => {
    // The engine never sends these, but a formatter that throws takes the whole feed down — the
    // module header's standing "never throws" promise. Checked over the WHOLE roster rather than a
    // `slice()` from the first Brood War kind: `EVENT_KINDS` is a set, its order is not a contract,
    // and the two branches this file was merged from ordered the Brood War block differently.
    expect(EVENT_KINDS.length).toBe(232)
    for (const kind of EVENT_KINDS) {
      const line = formatEvent({ '@kind': kind }, k)
      expect(line, kind).toBeTypeOf('string')
      expect(line, kind).not.toContain('undefined')
    }
  })
})

// sc-boardgame/ui-browser#29: "the console should always give the info what planet the major or
// minor end of a z-axis route is connected to."
describe('z-axis routes name which planet holds which end', () => {
  it('ZAxisRouteCreated labels the major and the minor end', () => {
    expect(
      formatEvent(
        {
          '@kind': 'ZAxisRouteCreated',
          route: 3,
          player: 'p2',
          majorEnd: { planet: 'antiga_prime', side: 'NORTH' },
          minorEnd: { planet: 'helios', side: 'EAST' },
        } as unknown as RedactedEvent,
        ctx('p2'),
      ),
    ).toBe('you created z-axis route r3: major antiga_prime/NORTH ↔ minor helios/EAST')
  })
})

// rulesEngine BW10.11-BW11 (the remaining Stage II and all Stage III Leadership cards): 28 new
// kinds. Shapes taken from rulesEngine `view/RedactedEvent.java` at the pinned `.engine-ref`; these
// pin the ones that read nested values (maps, sealed records, the flattened `owner`).
describe('Brood War Stage II/III Leadership-card events', () => {
  const k = ctx('kerrigan')
  const CARD = { faction: 'TASSADAR', stage: 'III', index: 2 }

  it('FreeBuildClaimed reads the flattened `owner` the redacted event carries', () => {
    expect(formatEvent({ '@kind': 'FreeBuildClaimed', owner: 'raynor' }, k)).toBe(
      'raynor claimed the free worker or transport (Make Do With Little)',
    )
  })

  it('order-stack rotation: the roster, the rotation, the decline', () => {
    expect(
      formatEvent({ '@kind': 'OrderStackRotationChoicesOpened', pendingOrderStackRotationChoices: ['raynor'] }, k),
    ).toBe('planning is closing — raynor may rotate an order stack (Khala Devotee)')
    expect(formatEvent({ '@kind': 'OrderStackRotated', player: 'kerrigan', planet: 'char' }, k)).toBe(
      'you moved the bottom order token on char to the top of its stack',
    )
    expect(formatEvent({ '@kind': 'OrderStackRotationDeclined', player: 'raynor' }, k)).toBe(
      'raynor declined the order-stack rotation',
    )
  })

  it('ConquestPointTokenPlaced names the area', () => {
    expect(
      formatEvent(
        { '@kind': 'ConquestPointTokenPlaced', player: 'raynor', token: { owner: 'raynor', index: 0 }, planet: 'char', areaIndex: 1 },
        k,
      ),
    ).toBe('raynor placed a special conquest-point token in char area 1 — it now provides 1 extra conquest point')
  })

  it('LeadershipCardArmed reads the ArmedLeadershipEffect window and planets', () => {
    expect(
      formatEvent(
        { '@kind': 'LeadershipCardArmed', player: 'raynor', card: CARD, effect: { window: 'NEXT_PLANNING_PHASE', planets: ['char'] } },
        k,
      ),
    ).toBe("raynor's Leadership card TASSADAR III/2 is armed for the next Planning phase on char")
  })

  it('ArmedLeadershipCardsExpired reads the Map<PlayerId, Set<LeadershipCardId>> wire form', () => {
    expect(formatEvent({ '@kind': 'ArmedLeadershipCardsExpired', expired: [{ key: 'kerrigan', value: [CARD] }] }, k)).toBe(
      'armed Leadership effects expired: your Leadership card TASSADAR III/2',
    )
  })

  it("LeadershipBuildOrderFinished never prints the synthetic order's -1 index", () => {
    const line = formatEvent(
      { '@kind': 'LeadershipBuildOrderFinished', order: { owner: 'raynor', type: 'BUILD', special: false, index: -1 } },
      k,
    )
    expect(line).toBe("raynor's Leadership-card Build order finished")
  })

  it('BuildingsGrantedByLeadershipCard / TransportsPlacedByLeadershipCard read their wire maps', () => {
    expect(
      formatEvent(
        { '@kind': 'BuildingsGrantedByLeadershipCard', player: 'raynor', card: CARD, buildingLevels: [{ key: 'FIRST', value: 3 }] },
        k,
      ),
    ).toBe("Leadership card TASSADAR III/2 raised raynor's buildings to FIRST 3")
    expect(
      formatEvent(
        {
          '@kind': 'TransportsPlacedByLeadershipCard',
          player: 'kerrigan',
          card: CARD,
          transportRoutes: [{ key: { owner: 'kerrigan', index: 3 }, value: 4 }],
        },
        k,
      ),
    ).toBe('Leadership card TASSADAR III/2 placed 1 transport(s) for you (r4)')
  })

  it('Psi-Disruptor: the chosen planet names the retreat queue', () => {
    expect(
      formatEvent({ '@kind': 'PsiDisruptorPlanetChosen', player: 'raynor', planet: 'char', retreatQueue: ['kerrigan'] }, k),
    ).toBe('raynor aimed the Psi-Disruptor at char — kerrigan must retreat')
  })

  it('FreeUnitPlacementEnded says how many placements were forfeited', () => {
    expect(formatEvent({ '@kind': 'FreeUnitPlacementEnded', player: 'raynor', card: CARD, unplaced: 1 }, k)).toBe(
      "raynor's free unit placement ended — 1 forfeited (no legal area left)",
    )
    expect(formatEvent({ '@kind': 'FreeUnitPlacementEnded', player: 'raynor', card: CARD, unplaced: 0 }, k)).toBe(
      "raynor's free unit placement ended",
    )
  })

  it('DesperateMeasuresUsed names the card and the order', () => {
    expect(
      formatEvent(
        { '@kind': 'DesperateMeasuresUsed', player: 'raynor', card: 72, order: { owner: 'raynor', type: 'BUILD', special: true, index: 0 } },
        k,
      ),
    ).toBe('raynor used event card #72 to execute special BUILD order[0] of raynor outside their Special Order Pool')
  })

  it('SubtlePlanningUsed says the holder chooses after the others reveal', () => {
    expect(formatEvent({ '@kind': 'SubtlePlanningUsed', player: 'raynor', card: 73 }, k)).toBe(
      'raynor discarded event card #73 — their Leadership choice waits until everyone else has revealed',
    )
  })

  it('UnusedLeadershipCardExecuted names the executed card and whether it stays in play', () => {
    const stageII = { faction: 'RAYNOR', stage: 'II', index: 1 }
    expect(
      formatEvent({ '@kind': 'UnusedLeadershipCardExecuted', player: 'kerrigan', eventCard: 77, card: stageII, keptInPlayArea: true }, k),
    ).toBe('you used event card #77 to execute Leadership card RAYNOR II/1 (stays in play)')
    expect(
      formatEvent({ '@kind': 'UnusedLeadershipCardExecuted', player: 'raynor', eventCard: 77, card: stageII, keptInPlayArea: false }, k),
    ).toBe('raynor used event card #77 to execute Leadership card RAYNOR II/1')
  })

  it('TransportImmunityCountedDown says when the immunity ends', () => {
    expect(formatEvent({ '@kind': 'TransportImmunityCountedDown', player: 'raynor', regroupingPhasesLeft: 0 }, k)).toBe(
      "raynor's transport immunity has ended",
    )
  })
})
