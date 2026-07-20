// Pure command-name resolution for the REPL dispatcher (plan §12): unambiguous-prefix
// matching plus a Levenshtein nearest-match suggestion for unknown commands. No IO —
// colocated unit test in match.test.ts.

export type CommandMatch =
  | { kind: 'exact'; name: string }
  | { kind: 'ambiguous'; matches: string[] }
  | { kind: 'none'; suggestion?: string }

/**
 * Resolve `input` against `names`: an exact hit wins outright; otherwise a unique
 * prefix resolves; several prefixes are ambiguous; no prefix falls back to a
 * nearest-match suggestion (when one is close enough).
 */
export function resolveCommand(input: string, names: readonly string[]): CommandMatch {
  if (names.includes(input)) return { kind: 'exact', name: input }

  const prefixed = names.filter((n) => n.startsWith(input))
  if (prefixed.length === 1) return { kind: 'exact', name: prefixed[0]! }
  if (prefixed.length > 1) return { kind: 'ambiguous', matches: prefixed }

  const suggestion = nearestMatch(input, names)
  return suggestion ? { kind: 'none', suggestion } : { kind: 'none' }
}

/** The closest name by edit distance, or undefined when nothing is reasonably close. */
export function nearestMatch(input: string, names: readonly string[]): string | undefined {
  let best: string | undefined
  let bestDist = Infinity
  for (const name of names) {
    const d = levenshtein(input, name)
    if (d < bestDist) {
      bestDist = d
      best = name
    }
  }
  // Only suggest when the distance is small relative to the input length.
  if (best !== undefined && bestDist <= Math.max(2, Math.ceil(input.length / 2))) return best
  return undefined
}

export function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  let curr = Array.from({ length: n + 1 }, () => 0)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]!
}
