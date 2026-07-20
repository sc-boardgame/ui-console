// Guard: src/core must stay isomorphic (browser + Node) so Phase 2 of the hookup plan
// can reuse it inside ui-browser wholesale. No node:* imports, no bare node builtins,
// no `process` usage anywhere under src/core (test files excepted — they run in Node).

import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const CORE_ROOT = join(import.meta.dirname, '.')

const NODE_BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'crypto', 'dgram', 'dns', 'events',
  'fs', 'http', 'http2', 'https', 'net', 'os', 'path', 'process', 'readline', 'repl',
  'stream', 'string_decoder', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm',
  'worker_threads', 'zlib',
])

function collectSources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) collectSources(full, out)
    else if (full.endsWith('.ts') && !full.endsWith('.test.ts')) out.push(full)
  }
  return out
}

describe('core isomorphism', () => {
  const sources = collectSources(CORE_ROOT)

  it('finds core sources', () => {
    expect(sources.length).toBeGreaterThan(10)
  })

  it.each(sources.map((s) => [s.slice(CORE_ROOT.length + 1)] as const))(
    '%s imports no Node-only modules',
    (rel) => {
      const text = readFileSync(join(CORE_ROOT, rel), 'utf8')
      const imports = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!)
      for (const spec of imports) {
        expect(spec.startsWith('node:'), `${rel} imports ${spec}`).toBe(false)
        expect(NODE_BUILTINS.has(spec), `${rel} imports node builtin ${spec}`).toBe(false)
      }
      expect(/\bprocess\.(env|argv|stdout|stderr|exit)/.test(text), `${rel} touches process`).toBe(
        false,
      )
    },
  )
})
