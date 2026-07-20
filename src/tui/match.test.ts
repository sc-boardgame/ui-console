import { describe, expect, it } from 'vitest'
import { levenshtein, nearestMatch, resolveCommand } from './match.js'

const NAMES = ['status', 'setup', 'send', 'seat', 'board', 'battle', 'help', 'quit']

describe('resolveCommand', () => {
  it('resolves an exact name even when it is a prefix of another', () => {
    expect(resolveCommand('seat', NAMES)).toEqual({ kind: 'exact', name: 'seat' })
  })

  it('resolves an unambiguous prefix', () => {
    expect(resolveCommand('bo', NAMES)).toEqual({ kind: 'exact', name: 'board' })
  })

  it('reports ambiguity for a shared prefix', () => {
    const r = resolveCommand('se', NAMES)
    expect(r.kind).toBe('ambiguous')
    if (r.kind === 'ambiguous') expect(r.matches.sort()).toEqual(['seat', 'send', 'setup'])
  })

  it('reports ambiguity for another shared prefix', () => {
    const r = resolveCommand('b', NAMES)
    expect(r.kind).toBe('ambiguous')
    if (r.kind === 'ambiguous') expect(r.matches.sort()).toEqual(['battle', 'board'])
  })

  it('suggests a nearest match for a typo', () => {
    expect(resolveCommand('stauts', NAMES)).toEqual({ kind: 'none', suggestion: 'status' })
  })

  it('returns none with no suggestion for gibberish', () => {
    expect(resolveCommand('zzzzzzzzzz', NAMES)).toEqual({ kind: 'none' })
  })
})

describe('nearestMatch', () => {
  it('finds the closest name within threshold', () => {
    expect(nearestMatch('helo', NAMES)).toBe('help')
  })
  it('rejects far matches', () => {
    expect(nearestMatch('xyzzy', NAMES)).toBeUndefined()
  })
})

describe('levenshtein', () => {
  it('computes basic distances', () => {
    expect(levenshtein('', 'abc')).toBe(3)
    expect(levenshtein('abc', 'abc')).toBe(0)
    expect(levenshtein('kitten', 'sitting')).toBe(3)
  })
})
