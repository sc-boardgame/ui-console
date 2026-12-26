import { describe, expect, it } from 'vitest'
import { groupThousands } from './numbers.js'

describe('groupThousands', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1000, '1,000'],
    [3412, '3,412'],
    [1234567, '1,234,567'],
  ])('%i → %s', (n, expected) => {
    expect(groupThousands(n)).toBe(expected)
  })
})
