// The drill-down menu tree (docs/agents/tasks/implementation.md §7.2), pure and lazy: group by
// `@type` first (skipped when there's only one type in the list), then refine along each type's
// `spec.groupBy` field order, skipping any level whose remaining candidates share one distinct
// value. Leaves appear once one command remains (or groupBy is exhausted). Group order follows
// insertion order of first occurrence in the input list.

import type { Command, CommandType, EventCardResolution, PlayEventCard } from '../model/commands.js'
import { idKey } from '../model/ids.js'
import type { EventCardId } from '../model/ids.js'
import { COMMAND_SPECS } from './catalogOfCommands.js'
import type { CommandSpec, FieldSpec } from './catalogOfCommands.js'
import { cardsGroupKey, executesAnotherCard, needsResolutionEditor, resolutionNoun, resolvedCardsOf } from './resolutionEditor.js'
import { labelCommand, labelFieldValue } from './labels.js'
import type { LabelCtx } from './labels.js'

export type MenuNode =
  | {
      kind: 'leaf'
      command: Command
      label: string
      /**
       * Set when this leaf stands in for N same-shaped variants that differ only in an
       * editor-covered aspect (unit-area assignments, card sets, retreat unit lists, Event-card
       * resolutions) — the engine enumerates the combinatorial space, the UI edits it instead of
       * listing it. The frontend should open the matching editor immediately on selection.
       */
      collapsedCount?: number
    }
  | { kind: 'group'; label: string; count: number; children: () => MenuNode[] }

/**
 * Editable aspects whose legal variants are combinatorial — collapsible into one representative
 * leaf. `eventCardResolution` (iteration 5 Stream 3, doc 03 §5.1) joins the three list aspects:
 * its collapse key is a nested sealed union rather than a list field, but the mechanics — one
 * leaf, `collapsedCount` set, the editor IS the selection step, backing out of the editor backs
 * out of the leaf — are identical.
 */
const COLLAPSIBLE_ASPECTS = new Set(['areaList', 'resourceCardSet', 'unitList', 'cardSet', 'eventCardResolution'])

/**
 * Whether the surviving commands really do need an editor, or are just several commands.
 *
 * `spec.editable` marks a whole command TYPE as collapsible, and until this check existed that
 * flag alone (plus `items.length > 1`) decided it. For the three list aspects that is right: every
 * `PlaceStartingForces` fills in the same `unitAreaIndexes` list, every `Retreat` the same unit
 * list, every `DiscardCombatCards` the same card set — one shape per type. `eventCardResolution`
 * is the odd one out: it is a **nested sealed union**, so the shape is chosen per CARD, not per
 * type, and thirteen very different shapes hide behind the one flag.
 *
 * The live defect: Refinery Bombardement (`DepleteAreas(maxAreas: 1, optional: false)`) put 8
 * commands in its `cards` bucket, so the type flag collapsed them into
 * `8 legal area choices (opens editor)` — an editor for a card whose resolution is a single area
 * and whose eight candidates are already eight complete, ready-to-submit answers. The count was
 * honest and the noun was right; the *editor* was the thing that had no reason to exist.
 * {@link needsResolutionEditor} asks the card's own catalog design instead — form or pick — and
 * only a form still collapses.
 *
 * A group naming **more than one card** always collapses regardless: two cards' resolutions are a
 * cross product by construction, and `runResolutionEditor` walking card by card is exactly the
 * right shape for it.
 *
 * Cost: one `eventCardDef` map lookup per card of ONE representative command, inside `children()`.
 * Doc 03 §7.2.1's laziness is untouched — no candidate's `resolutions` is read here, and nothing
 * beyond the representative is touched.
 */
function collapseIsAnEditor(items: readonly Command[], spec: CommandSpec, ctx: LabelCtx): boolean {
  const representative = items[0]!
  if (!(spec.editable ?? []).some((a) => COLLAPSIBLE_ASPECTS.has(a))) return false
  // `ResolveDrawnEventCard` (rulesEngine cf028d6) must be asked the same question as
  // `PlayEventCard`: its one drawn card may or may not need a real editor, and collapsing a flat
  // list of complete alternatives into an editor is exactly the live defect this guard exists to
  // prevent (see the doc comment above).
  if (representative['@type'] !== 'PlayEventCard' && representative['@type'] !== 'ResolveDrawnEventCard') return true
  const cards = resolvedCardsOf(representative)
  if (cards.length !== 1) return true
  const def = ctx.catalog?.eventCardDef(cards[0]!)
  if (needsResolutionEditor(def)) return true
  // The End Draws Near and Informant are picks — until the card they execute needs a resolution
  // of its own. The engine then crosses every such pick with every resolution of the executed card
  // (Surprise Assault's unit subsets × destinations), which is a form again: hundreds of leaves
  // that differ only in an inner choice. Only for these two designs, and only in the one bucket the
  // user opened, does this look into `resolutions`.
  return executesAnotherCard(def) && items.some((c) => ((c as PlayEventCard).resolutions?.length ?? 0) > 1)
}

/**
 * The group key for one field value.
 *
 * Every kind but one is a scalar or an id object, keyed by `idKey`. `eventCardIdList` is doc 03
 * §5.2's **list-valued group key**: `PlayEventCard.cards` is a set on the wire, so `[37, 12]` and
 * `[12, 37]` are the same drill choice and must land in the same bucket. `idKey` would key an
 * array positionally (`0=37|1=12`) and split them.
 */
function groupKeyOf(kind: FieldSpec['kind'] | undefined, value: unknown): string {
  if (kind === 'eventCardIdList') return cardsGroupKey((value as EventCardId[]) ?? [])
  return idKey(value)
}

/**
 * One distinct value of a drill level. `items()` is a THUNK, not a materialised array — see
 * {@link bucket}.
 */
interface Bucket<T> {
  key: string
  value: unknown
  count: number
  items: () => T[]
}

/**
 * Distinct values of `fieldFn` over `items`, in first-occurrence order — **counting only**.
 *
 * Doc 03 §7.2.1: a mid-game `legal-commands` response plausibly carries thousands of
 * `PlayEventCard` entries (`relocateUnitsChoices` alone enumerates every unit subset of a source
 * area × every friendly-or-empty area in the galaxy). The grouping pass therefore extracts the
 * distinct keys, their counts, and one representative value per key, and **never builds the
 * per-bucket candidate array** — that happens inside `items()`, once, only for the branch the
 * user actually opens, and is memoised. Each command's group field is read exactly once per pass.
 * Nothing here ever touches the nested `resolutions` union.
 */
function bucket<T>(items: readonly T[], fieldFn: (item: T) => unknown, keyFn: (value: unknown) => string): Bucket<T>[] {
  const order: string[] = []
  const counts = new Map<string, number>()
  const values = new Map<string, unknown>()
  for (const item of items) {
    const value = fieldFn(item)
    const k = keyFn(value)
    const seen = counts.get(k)
    if (seen === undefined) {
      counts.set(k, 1)
      values.set(k, value)
      order.push(k)
    } else {
      counts.set(k, seen + 1)
    }
  }
  return order.map((k) => {
    let materialised: T[] | undefined
    return {
      key: k,
      value: values.get(k),
      count: counts.get(k)!,
      items: () => (materialised ??= items.filter((i) => keyFn(fieldFn(i)) === k)),
    }
  })
}

function fieldOf(cmd: Command, name: string): unknown {
  return (cmd as unknown as Record<string, unknown>)[name]
}

/**
 * The label of a collapsed leaf. Doc 03 §5.2's "keep the leaf label honest": say which card(s)
 * are being executed, how many variants this one leaf stands for, and that picking it opens an
 * editor rather than submitting anything.
 */
function collapsedLabel(representative: Command, count: number, spec: CommandSpec, ctx: LabelCtx): string {
  const type = representative['@type']
  if (type !== 'PlayEventCard' && type !== 'ResolveDrawnEventCard') {
    return `${spec.summary} — ${count} legal arrangements (opens editor)`
  }
  const cards = labelFieldValue('eventCardIdList', resolvedCardsOf(representative), ctx)
  // ONE read of the representative's resolutions, purely to name the space ("84 legal
  // placements" reads; "84 legal resolutions" is vaguer). No other command is inspected.
  const first: EventCardResolution | undefined = (representative as PlayEventCard).resolutions?.[0]?.value
  // The verb differs: an ordinary card is "executed" from hand, whereas an Accelerated Progress
  // draw is already half-executed and this only finishes it (rulesEngine cf028d6).
  const verb = type === 'ResolveDrawnEventCard' ? 'finish executing' : 'execute'
  return `${verb} ${cards} — ${count} legal ${resolutionNoun(first?.['@kind'])} (opens editor)`
}

function buildWithinType(items: readonly Command[], type: CommandType, ctx: LabelCtx, level: number): MenuNode[] {
  const spec = COMMAND_SPECS[type]
  const groupBy = spec.groupBy

  if (items.length <= 1 || level >= groupBy.length) {
    // Past the drill-down, many commands can remain that differ only in an aspect the editors own
    // (every legal starting-forces area assignment; every candidate Event-card resolution).
    // Listing them would flood the menu — collapse to one representative leaf that opens the
    // editor. A single surviving command is always a PLAIN leaf with no editor, which is the
    // common Event-card case: a card whose effect needs no resolution contributes exactly one
    // `PlayEventCard` command (doc 03 §5.2).
    //
    // "Many commands remain" is necessary but NOT sufficient — see `collapseIsAnEditor`. Several
    // Event-card designs enumerate a flat list of complete, mutually-exclusive resolutions rather
    // than a cross product, and for those every command is its own honest leaf (`execute #16
    // Refinery Bombardement — deplete Torus/a1`). Collapsing them was the live "opened a
    // resolution editor for a card that needs none" defect.
    if (items.length > 1 && collapseIsAnEditor(items, spec, ctx)) {
      const representative = items[0]!
      return [
        {
          kind: 'leaf',
          command: representative,
          label: collapsedLabel(representative, items.length, spec, ctx),
          collapsedCount: items.length,
        },
      ]
    }
    return items.map((command) => ({ kind: 'leaf', command, label: labelCommand(command, ctx) }))
  }

  const fieldName = groupBy[level]!
  const fieldSpec = spec.fields.find((f) => f.name === fieldName)
  const buckets = bucket(
    items,
    (c) => fieldOf(c, fieldName),
    (v) => groupKeyOf(fieldSpec?.kind, v),
  )

  if (buckets.length <= 1) {
    // Single distinct value at this level — skip it silently and recurse to the next. Note we
    // recurse with the ORIGINAL list, not the bucket's, so nothing is materialised here either.
    return buildWithinType(items, type, ctx, level + 1)
  }

  return buckets.map((b) => ({
    kind: 'group',
    label: labelFieldValue(fieldSpec?.kind ?? 'int', b.value, ctx, { type, fieldName }),
    count: b.count,
    children: () => buildWithinType(b.items(), type, ctx, level + 1),
  }))
}

/** Build the top-level drill-down menu for a raw `legal-commands` list. */
export function buildMenuTree(commands: readonly Command[], ctx: LabelCtx): MenuNode[] {
  if (commands.length === 0) return []

  const byType = bucket(
    commands,
    (c) => c['@type'],
    (v) => String(v),
  )

  if (byType.length === 1) {
    const only = byType[0]!
    return buildWithinType(only.items(), only.value as CommandType, ctx, 0)
  }

  return byType.flatMap((b) => {
    const type = b.value as CommandType
    const spec = COMMAND_SPECS[type]
    // A type with exactly one candidate is hoisted to a top-level LEAF rather than wrapped in a
    // one-child group: `decline event cards (1)` → enter → `decline event cards` was two
    // keystrokes for no information. Doc 03 §5.3 asks specifically that `DeclineEventCards` stay
    // *visible* beside the collapsed `PlayEventCard` leaves — it is refused (with
    // `EndDrawsNearCardMustBePlayedFirst`) exactly when a user needs to see why it is missing —
    // and a leaf is the most visible form of that. Cheap: a single-item list is materialised and
    // walked, never a large one.
    if (b.count === 1) return buildWithinType(b.items(), type, ctx, 0)
    return [
      {
        kind: 'group' as const,
        label: `${spec.summary} (${b.count})`,
        count: b.count,
        children: () => buildWithinType(b.items(), type, ctx, 0),
      },
    ]
  })
}
