// The client half of the cross-repo wire-contract drift alarm. The engine repo commits a
// reflection-generated manifest of every sealed Command / RedactedEvent / Rejection variant
// (rulesEngine/docs/data/wire-manifest.json, guarded there by engine.WireManifestTest);
// this suite diffs our hand-written rosters/specs against it, so an engine milestone that
// adds, removes, or renames a variant or field fails THIS build with an exact diff instead
// of silently drifting. Skips (with a warning) when the sibling repo isn't checked out.

import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ALL_COMMAND_TYPES, COMMAND_SPECS } from '../commands/catalogOfCommands.js'
import { EVENT_KINDS } from './events.js'
import { REJECTION_KINDS } from './rejections.js'

interface ManifestVariant {
  name: string
  fields: string[]
}

interface Manifest {
  manifestVersion: number
  commands: ManifestVariant[]
  redactedEvents: ManifestVariant[]
  rejections: ManifestVariant[]
}

const MANIFEST_PATH = join(
  import.meta.dirname,
  '../../../..',
  'rulesEngine/docs/data/wire-manifest.json',
)

const available = existsSync(MANIFEST_PATH)
if (!available) {
  // eslint-disable-next-line no-console
  console.warn(
    `wire-manifest drift alarm SKIPPED — sibling repo manifest not found at ${MANIFEST_PATH}`,
  )
}

function sortedDiff(ours: readonly string[], theirs: readonly string[]) {
  const ourSet = new Set(ours)
  const theirSet = new Set(theirs)
  return {
    missingHere: theirs.filter((t) => !ourSet.has(t)).sort(),
    staleHere: ours.filter((o) => !theirSet.has(o)).sort(),
  }
}

describe.skipIf(!available)('wire-contract drift alarm (vs rulesEngine manifest)', () => {
  const manifest = available
    ? (JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest)
    : ({ manifestVersion: 0, commands: [], redactedEvents: [], rejections: [] } satisfies Manifest)

  it('speaks the same manifest version', () => {
    expect(manifest.manifestVersion).toBe(1)
  })

  it('COMMAND_SPECS covers exactly the engine command variants', () => {
    const diff = sortedDiff(ALL_COMMAND_TYPES, manifest.commands.map((c) => c.name))
    expect(diff, 'command roster drift (missingHere = engine has it, we do not)').toEqual({
      missingHere: [],
      staleHere: [],
    })
  })

  it('every command spec declares exactly the engine fields, in order', () => {
    for (const variant of manifest.commands) {
      const spec = COMMAND_SPECS[variant.name as keyof typeof COMMAND_SPECS]
      if (!spec) continue // roster test above reports it
      const ours = ['player', ...spec.fields.map((f) => f.name)]
      expect(ours, `field drift on command ${variant.name}`).toEqual(variant.fields)
    }
  })

  it('EVENT_KINDS covers exactly the engine RedactedEvent variants', () => {
    const diff = sortedDiff(EVENT_KINDS, manifest.redactedEvents.map((e) => e.name))
    expect(diff, 'event roster drift (missingHere = engine emits it, we do not format it)').toEqual(
      { missingHere: [], staleHere: [] },
    )
  })

  it('REJECTION_KINDS covers exactly the engine Rejection variants', () => {
    const diff = sortedDiff(REJECTION_KINDS, manifest.rejections.map((r) => r.name))
    expect(diff, 'rejection roster drift').toEqual({ missingHere: [], staleHere: [] })
  })

  it('every engine rejection carries its governing rule (our formatter relies on it)', () => {
    for (const variant of manifest.rejections) {
      expect(variant.fields.at(-1), `${variant.name} last field`).toBe('rule')
    }
  })
})
