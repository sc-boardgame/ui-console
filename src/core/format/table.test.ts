import { describe, expect, it } from 'vitest'
import { alignColumns } from './table.js'

describe('alignColumns', () => {
  it('returns an empty array for no rows', () => {
    expect(alignColumns([])).toEqual([])
  })

  it('pads every column to its widest cell', () => {
    const rows = [
      ['a', 'bb', 'ccc'],
      ['aaaa', 'b', 'c'],
    ]
    const out = alignColumns(rows, 1)
    expect(out).toEqual(['a    bb ccc', 'aaaa b  c'])
  })

  it('does not pad the last column (no trailing spaces)', () => {
    const out = alignColumns([['x', 'yyyyy']], 2)
    expect(out[0]).toBe('x  yyyyy')
    expect(out[0]?.endsWith(' ')).toBe(false)
  })

  it('treats ragged rows as having empty missing cells', () => {
    const rows = [
      ['a', 'b', 'c'],
      ['x'],
    ]
    const out = alignColumns(rows, 1)
    expect(out).toHaveLength(2)
    expect(out[0]).toBe('a b c')
    // 'x' padded to width of column 0 ('a'/'x' both width 1), then an empty (padded) column
    // 1 and an unpadded empty column 2 — 'x' + gap + ' ' + gap + ''.
    expect(out[1]).toBe('x   ')
  })

  it('defaults to a 2-space gap', () => {
    const out = alignColumns([
      ['a', 'b'],
      ['c', 'd'],
    ])
    expect(out[0]).toBe('a  b')
  })
})
