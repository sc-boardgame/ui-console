// The drill-down menu tree (docs/agents/tasks/implementation.md §7.2), pure and lazy: group by
// `@type` first (skipped when there's only one type in the list), then refine along each type's
// `spec.groupBy` field order, skipping any level whose remaining candidates share one distinct
// value. Leaves appear once one command remains (or groupBy is exhausted). Group order follows
// insertion order of first occurrence in the input list.

import type { Command, CommandType } from '../model/commands.js'
import { idKey } from '../model/ids.js'
import { COMMAND_SPECS } from './catalogOfCommands.js'
import { labelCommand, labelFieldValue } from './labels.js'
import type { LabelCtx } from './labels.js'

export type MenuNode =
  | { kind: 'leaf'; command: Command; label: string }
  | { kind: 'group'; label: string; count: number; children: () => MenuNode[] }

interface Bucket<T> {
  key: string
  value: unknown
  items: T[]
}

/** Distinct values of `keyFn`/`valueFn` over `items`, in first-occurrence order. */
function bucket<T>(items: T[], keyFn: (item: T) => string, valueFn: (item: T) => unknown): Bucket<T>[] {
  const order: string[] = []
  const byKey = new Map<string, Bucket<T>>()
  for (const item of items) {
    const k = keyFn(item)
    let b = byKey.get(k)
    if (!b) {
      b = { key: k, value: valueFn(item), items: [] }
      byKey.set(k, b)
      order.push(k)
    }
    b.items.push(item)
  }
  return order.map((k) => byKey.get(k)!)
}

function fieldOf(cmd: Command, name: string): unknown {
  return (cmd as unknown as Record<string, unknown>)[name]
}

function buildWithinType(items: Command[], type: CommandType, ctx: LabelCtx, level: number): MenuNode[] {
  const spec = COMMAND_SPECS[type]
  const groupBy = spec.groupBy

  if (items.length <= 1 || level >= groupBy.length) {
    return items.map((command) => ({ kind: 'leaf', command, label: labelCommand(command, ctx) }))
  }

  const fieldName = groupBy[level]!
  const fieldSpec = spec.fields.find((f) => f.name === fieldName)
  const buckets = bucket(
    items,
    (c) => idKey(fieldOf(c, fieldName)),
    (c) => fieldOf(c, fieldName),
  )

  if (buckets.length <= 1) {
    // Single distinct value at this level — skip it silently and recurse to the next.
    return buildWithinType(items, type, ctx, level + 1)
  }

  return buckets.map((b) => ({
    kind: 'group',
    label: labelFieldValue(fieldSpec?.kind ?? 'int', b.value, ctx),
    count: b.items.length,
    children: () => buildWithinType(b.items, type, ctx, level + 1),
  }))
}

/** Build the top-level drill-down menu for a raw `legal-commands` list. */
export function buildMenuTree(commands: Command[], ctx: LabelCtx): MenuNode[] {
  if (commands.length === 0) return []

  const byType = bucket(
    commands,
    (c) => c['@type'],
    (c) => c['@type'],
  )

  if (byType.length === 1) {
    const only = byType[0]!
    return buildWithinType(only.items, only.value as CommandType, ctx, 0)
  }

  return byType.map((b) => {
    const type = b.value as CommandType
    const spec = COMMAND_SPECS[type]
    return {
      kind: 'group',
      label: `${spec.summary} (${b.items.length})`,
      count: b.items.length,
      children: () => buildWithinType(b.items, type, ctx, 0),
    }
  })
}
