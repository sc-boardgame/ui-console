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
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('raynor revealed BUILD on char')
  })

  it('EventCardDrawn — identity always hidden, own viewer', () => {
    const ev: RedactedEvent = { '@kind': 'EventCardDrawn', player: 'kerrigan' }
    expect(formatEvent(ev, ctx('kerrigan'))).toBe('you drew an event card')
    expect(formatEvent(ev, ctx('raynor'))).toBe('kerrigan drew an event card')
  })

  it('GameEnded', () => {
    const ev: RedactedEvent = { '@kind': 'GameEnded', kind: 'NORMAL', winners: ['raynor'] }
    expect(formatEvent(ev, ctx('raynor'))).toBe('GAME OVER — NORMAL victory: raynor')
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

  it('RecallUsed carries no fields', () => {
    const ev: RedactedEvent = { '@kind': 'RecallUsed' }
    expect(formatEvent(ev, ctx('raynor'))).toBe('Recall was used')
  })

  it('SplashTriggerCredited', () => {
    const ev: RedactedEvent = { '@kind': 'SplashTriggerCredited', skirmishIndex: 2, side: 'ATTACKER' }
    expect(formatEvent(ev, ctx(null))).toBe('skirmish 2 credited a splash trigger (ATTACKER)')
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

  it('SplashCasualtyResolved (CardTriggered, returned to technology deck)', () => {
    const ev: RedactedEvent = {
      '@kind': 'SplashCasualtyResolved',
      resolved: { '@kind': 'CardTriggered', side: 'ATTACKER', card: 9 },
      returnedToTechnologyDeck: true,
    }
    expect(formatEvent(ev, ctx(null))).toBe('a splash casualty triggered by ATTACKER (#9) resolved — returned to technology deck')
  })

  it('PlayAreaTechnologyReturnedToDeck — own viewer', () => {
    const ev: RedactedEvent = { '@kind': 'PlayAreaTechnologyReturnedToDeck', player: 'raynor', card: 30 }
    expect(formatEvent(ev, ctx('raynor'))).toBe('you returned #30 to your technology deck')
  })
})
