import { describe, expect, it } from 'vitest'
import type { PlayEventCard, UseSpecializedStrategy } from '../model/commands.js'
import type { PlayerView } from '../model/view.js'
import { recoverableCardChoices, withCards, withResolution } from './setEditors.js'

// Local fixtures: `src/core/format/fixtures.ts` belongs to another stream.
function viewWithPiles(piles: { hand?: number[]; discardPile?: number[]; combatCardDrawPile?: number[] }): PlayerView {
  return {
    player: 'player1',
    state: {
      players: [
        {
          key: 'player1',
          value: {
            hand: piles.hand ?? [],
            discardPile: piles.discardPile ?? [],
            combatCardDrawPile: piles.combatCardDrawPile ?? [],
          },
        },
      ],
    },
  } as unknown as PlayerView
}

// doc 03 §2.2: Specialized Strategy recovers from the DISCARD PILE or the DRAW PILE, never from
// hand — a sibling builder, not a parameter on `cardSetChoices`.
describe('recoverableCardChoices', () => {
  it('lists the discard pile then the draw pile, labeling each row with its source', () => {
    const choices = recoverableCardChoices(viewWithPiles({ hand: [99], discardPile: [1], combatCardDrawPile: [2] }), [])
    expect(choices.map((c) => c.value)).toEqual([1, 2])
    expect(choices[0]?.label).toContain('discard')
    expect(choices[1]?.label).toContain('draw pile')
    // Never the hand — that is `cardSetChoices`' source, and a different rule.
    expect(choices.map((c) => c.value)).not.toContain(99)
  })

  it('preselects the canonical recovery the engine offered', () => {
    const choices = recoverableCardChoices(viewWithPiles({ discardPile: [1, 5], combatCardDrawPile: [7] }), [5, 7])
    expect(choices.map((c) => c.checked)).toEqual([false, true, true])
  })

  // Redaction: `combatCardDrawPile` is owner-only. The wire ships it populated in your own view
  // and EMPTY in everyone else's — this branches on that emptiness, never on comparing the
  // viewer to the owner, so it cannot surface what the server withheld.
  it('an empty own-draw-pile (another seat\'s redacted view) simply yields no draw-pile rows', () => {
    const redacted = recoverableCardChoices(viewWithPiles({ discardPile: [1, 2], combatCardDrawPile: [] }), [])
    expect(redacted.map((c) => c.value)).toEqual([1, 2])
    expect(redacted.every((c) => c.label.includes('discard'))).toBe(true)
  })

  it('yields nothing at all when both piles are empty (or the seat is not in the view)', () => {
    expect(recoverableCardChoices(viewWithPiles({}), [])).toEqual([])
    expect(recoverableCardChoices({ player: 'ghost', state: { players: [] } } as unknown as PlayerView, [])).toEqual([])
  })
})

describe('withCards', () => {
  it('updates UseSpecializedStrategy.cards without touching the rest of the command', () => {
    const cmd: UseSpecializedStrategy = {
      '@type': 'UseSpecializedStrategy',
      player: 'player1',
      card: 47,
      cards: [1],
    }
    const next = withCards(cmd, [2, 3])
    expect(next).toEqual({ '@type': 'UseSpecializedStrategy', player: 'player1', card: 47, cards: [2, 3] })
    expect(cmd.cards).toEqual([1])
  })
})

describe('withResolution', () => {
  const base: PlayEventCard = { '@type': 'PlayEventCard', player: 'player1', cards: [21, 43], resolutions: [] }

  it('adds a resolution keyed by card, keeping `cards` order', () => {
    const withSecond = withResolution(base, 43, { '@kind': 'UndepleteAreaChoice', area: null })
    const both = withResolution(withSecond, 21, {
      '@kind': 'GainUnitsChoice',
      optionIndex: 0,
      planet: 'char',
      areaIndex: 1,
    })
    expect(both.resolutions.map((e) => e.key)).toEqual([21, 43])
  })

  it('replaces an existing entry rather than duplicating the key', () => {
    const once = withResolution(base, 21, { '@kind': 'ChooseRouteChoice', route: 1 })
    const twice = withResolution(once, 21, { '@kind': 'ChooseRouteChoice', route: 2 })
    expect(twice.resolutions).toHaveLength(1)
    expect(twice.resolutions[0]?.value).toEqual({ '@kind': 'ChooseRouteChoice', route: 2 })
  })

  it('removes an entry when the resolution is undefined, leaving [] not a missing field', () => {
    const once = withResolution(base, 21, { '@kind': 'ChooseRouteChoice', route: 1 })
    const cleared = withResolution(once, 21, undefined)
    expect(cleared.resolutions).toEqual([])
    expect(Object.prototype.hasOwnProperty.call(cleared, 'resolutions')).toBe(true)
  })

  it('does not mutate the input command', () => {
    withResolution(base, 21, { '@kind': 'ChooseRouteChoice', route: 1 })
    expect(base.resolutions).toEqual([])
  })
})
