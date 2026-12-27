// Event-card overview screen (iteration 5 doc 04 §4.5, new `ScreenKey`/screen: `eventcards`):
// your revealed cards (Step 8's decision set), every player's public play-area cards (where
// a Strategy card in force and Saboteur/Informant targets live), drawn-but-unread counts
// (never identities), the event-deck size, and the active Strategy effects in force for the
// viewer — read off `EventCardDef.effects` via `describeEffect`, never hard-coded per card.

import type { CatalogIndex } from '../catalogIndex.js'
import type { EventCardState, PlayerView } from '../model/view.js'
import { eventDeckLabel } from './board.js'
import { describeEffect } from './eventCardEffect.js'
import { labelEventCard } from './idLabels.js'
import { indexView } from './viewIndex.js'

function cardLine(card: EventCardState, catalog?: CatalogIndex): string {
  const def = catalog?.eventCardDef(card.id)
  const name = labelEventCard(card.id, catalog)
  return def?.cardText ? `${name} — ${def.cardText}` : name
}

export function buildEventCards(view: PlayerView, catalog?: CatalogIndex): string[] {
  const index = indexView(view)
  const lines: string[] = []

  // `DrawnForImmediateExecution` (rulesEngine cf028d6) leads, because while one of these exists
  // it is the ONLY thing the player may act on — an ordinary `PlayEventCard`/`DeclineEventCards`
  // is refused with `RecursiveEventCardResolutionMustBeResolvedFirst` until it resolves. Its
  // visibility is `Revealed`'s (owner-only, the engine strips it from every other viewer), so the
  // same defense-in-depth owner filter applies.
  const pending = (index.eventCardsByLocationKind.get('DrawnForImmediateExecution') ?? []).filter(
    (c) => c.location['@kind'] === 'DrawnForImmediateExecution' && c.location.player === view.player,
  )
  if (pending.length > 0) {
    lines.push('drawn for IMMEDIATE execution — resolve before anything else:')
    for (const card of pending) lines.push(`  ${cardLine(card, catalog)}`)
  }

  // `Revealed` is the one asymmetric `EventCardLocation`: the engine already strips another
  // player's `Revealed` cards out of `state.eventCards` entirely (only `drawnEventCardCounts`
  // remains for them) — the `.player === view.player` filter below is defense-in-depth, not
  // the actual redaction boundary. Branch on the wire field's presence, as everywhere else.
  const revealed = (index.eventCardsByLocationKind.get('Revealed') ?? []).filter(
    (c) => c.location['@kind'] === 'Revealed' && c.location.player === view.player,
  )
  if (revealed.length > 0) {
    lines.push('your revealed cards:')
    for (const card of revealed) lines.push(`  ${cardLine(card, catalog)}`)
  }

  const aside = (index.eventCardsByLocationKind.get('SetAside') ?? []).filter(
    (c) => c.location['@kind'] === 'SetAside' && c.location.player === view.player,
  )
  if (aside.length > 0) {
    lines.push('your cards for later rounds:')
    for (const card of aside) lines.push(`  ${cardLine(card, catalog)}`)
  }

  // `InPlayArea` is genuinely PUBLIC for every viewer (REGR-BG-150: a kept card sits face-up
  // on the table) — this is where a Strategy card in force, or a Saboteur/Informant target,
  // is meant to be visible to every opponent. Do not "fix" this into an owner-only render.
  const inPlayArea = index.eventCardsByLocationKind.get('InPlayArea') ?? []
  if (inPlayArea.length > 0) {
    lines.push('play-area cards (public):')
    const byOwner = new Map<string, EventCardState[]>()
    for (const card of inPlayArea) {
      if (card.location['@kind'] !== 'InPlayArea') continue
      const owner = card.location.player
      const list = byOwner.get(owner)
      if (list) list.push(card)
      else byOwner.set(owner, [card])
    }
    for (const [owner, cards] of byOwner) {
      lines.push(`  ${owner}:`)
      for (const card of cards) lines.push(`    ${cardLine(card, catalog)}`)
    }
  }

  const common = index.eventCardsByLocationKind.get('InCommonPlayArea') ?? []
  if (common.length > 0) {
    lines.push('common play area (public, ownerless):')
    for (const card of common) lines.push(`  ${cardLine(card, catalog)}`)
  }

  // Counts only, never identity. `drawnEventCardCounts` includes the viewer's own entry too
  // (`engine.view.PlayerView`'s own doc: populated "uniformly for every viewer including the
  // holder himself") — unlike `handSizes`, which omits the viewer. A `DrawnUnread` card is
  // hidden from EVERYONE, including its own owner, until Step 8 reveals it; this line is the
  // only place it appears at all, and only as a number.
  const counts = view.drawnEventCardCounts.map((e) => `${e.key === view.player ? 'you' : e.key}: ${e.value}`)
  lines.push(`drawn (unread): ${counts.length > 0 ? counts.join(', ') : '(none)'}`)

  lines.push(`event deck: ${eventDeckLabel(view)}`)

  const strategyLines = activeStrategyEffectLines(view, catalog)
  if (strategyLines.length > 0) lines.push('active strategy effects:', ...strategyLines.map((s) => `  ${s}`))

  return lines
}

/** Plain-word Strategy effects currently in force for the viewer — every `strategy: true`
 *  card in the viewer's own `InPlayArea`, described via `describeEffect(EventCardDef.effects)`
 *  rather than any per-card-name special case. */
function activeStrategyEffectLines(view: PlayerView, catalog?: CatalogIndex): string[] {
  if (!catalog) return []
  const index = indexView(view)
  const own = (index.eventCardsByLocationKind.get('InPlayArea') ?? []).filter(
    (c) => c.location['@kind'] === 'InPlayArea' && c.location.player === view.player,
  )
  const lines: string[] = []
  for (const card of own) {
    const def = catalog.eventCardDef(card.id)
    if (!def?.strategy) continue
    for (const effect of def.effects) lines.push(`${labelEventCard(card.id, catalog)}: ${describeEffect(effect)}`)
  }
  return lines
}
