// Manual field-by-field builder support (docs/agents/tasks/implementation.md §7.5). Best-effort
// suggestions per FieldSpec.kind, sourced from the current view/catalog — free entry is always
// allowed on top, since the composer's whole point includes crafting deliberately-illegal
// commands to see rejections. Object-shaped kinds are walked sub-field-wise by the TUI via
// `subFieldsOf` rather than offered a flat value list here.

import type { PlayerView } from '../model/view.js'
import type { CatalogIndex } from '../catalogIndex.js'
import type { FieldSpec } from './catalogOfCommands.js'
import { labelBase, labelCard, labelEventCard, labelResourceCard, labelRoute, labelTransport, labelUnit } from '../format/idLabels.js'

export interface Suggestion {
  value: unknown
  label: string
}

export interface ComposerCtx {
  view?: PlayerView
  catalog?: CatalogIndex
  seat?: string
}

const SIDES = ['NORTH', 'EAST', 'SOUTH', 'WEST']

/** Best-effort candidate values for a field, given whatever context is available. */
export function suggestionsFor(field: FieldSpec, ctx: ComposerCtx): Suggestion[] {
  const { view, catalog, seat } = ctx

  // `PurchaseTechnology.techName` (doc 02 §4): a catalog-driven open 'enum' (no `enumValues`,
  // see catalogOfCommands.ts) — the real candidates are the distinct technology names in the
  // viewer's OWN `technologyDeck` (owner-only in the view, so this yields nothing for other
  // seats — correct, no redaction leak; buying a name buys every copy, RCH-BG-050).
  if (field.kind === 'enum' && field.name === 'techName') {
    if (!view || !seat || !catalog) return []
    const deck = view.state.players.find((p) => p.key === seat)?.value.technologyDeck ?? []
    return catalog.techNamesInDeck(deck).map((name) => ({ value: name, label: name }))
  }

  // `ChooseSpecialResearchCapability.choice` (doc 02 §4): the two `SpecialResearchCapability`
  // values, with `TECH_CARD_TO_HAND` annotated — it's only a legal choice after a combat-deck
  // technology purchase this Research order (the engine, not the console, gates that; this is
  // just an explanatory label on the composer's suggestion).
  if (field.kind === 'enum' && field.name === 'choice') {
    return (field.enumValues ?? []).map((v) => ({
      value: v,
      label: v === 'TECH_CARD_TO_HAND' ? `${v} (only after a combat-deck technology purchase this order)` : v,
    }))
  }

  switch (field.kind) {
    case 'planetId': {
      if (!view) return []
      const out: Suggestion[] = []
      for (const p of view.state.planets) {
        if (p.value.inPlayerHand === null) {
          out.push({ value: p.key, label: catalog ? catalog.planetName(p.key) : p.key })
        }
      }
      if (seat) {
        for (const p of view.state.planets) {
          if (p.value.inPlayerHand === seat) {
            out.push({ value: p.key, label: `${catalog ? catalog.planetName(p.key) : p.key} (in hand)` })
          }
        }
      }
      return out
    }

    case 'unitId': {
      if (!view || !seat) return []
      return view.state.units
        .filter((u) => u.value.controller === seat)
        .map((u) => ({ value: u.key, label: labelUnit(u.key, catalog) }))
    }

    case 'baseId': {
      if (!view || !seat) return []
      return view.state.bases
        .filter((b) => b.key.owner === seat)
        .map((b) => ({ value: b.key, label: labelBase(b.key) }))
    }

    case 'transportId': {
      if (!view || !seat) return []
      return view.state.transports
        .filter((t) => t.key.owner === seat)
        .map((t) => ({ value: t.key, label: labelTransport(t.key) }))
    }

    case 'routeId': {
      if (!view) return []
      const routes = view.state.routes.map((r) => r.value)
      return routes.map((r) => ({ value: r.id, label: labelRoute(r.id, routes, catalog) }))
    }

    case 'cardId': {
      if (!view || !seat) return []
      const hand = view.state.players.find((p) => p.key === seat)?.value.hand ?? []
      return hand.map((id) => ({ value: id, label: labelCard(id, catalog) }))
    }

    // Only the seat's own `Revealed` cards. A `DrawnUnread` card is hidden from everyone
    // including its owner and must never be named; another player's `Revealed` cards are not in
    // this view at all. Both facts come from the wire's own `location` tag, never from comparing
    // the viewer to the owner.
    case 'eventCardId': {
      if (!view || !seat) return []
      return view.state.eventCards
        .filter((e) => e.value.location['@kind'] === 'Revealed' && e.value.location.player === seat)
        .map((e) => ({ value: e.key, label: labelEventCard(e.key, catalog) }))
    }

    // `PlayEventCard.cards`: the same own-Revealed set, offered as one-card lists (the common
    // case). A two-card Versatile Strategy play is typed in by hand — `parseScalar` takes
    // `12, 37`.
    case 'eventCardIdList': {
      if (!view || !seat) return []
      return view.state.eventCards
        .filter((e) => e.value.location['@kind'] === 'Revealed' && e.value.location.player === seat)
        .map((e) => ({ value: [e.key], label: labelEventCard(e.key, catalog) }))
    }

    case 'resourceCardId': {
      if (!view || !seat) return []
      const out: Suggestion[] = []
      for (const entry of view.state.resourceCards) {
        if (entry.value.owner !== seat) continue
        out.push({ value: entry.key, label: labelResourceCard(entry.key, catalog) })
      }
      for (const index of [0, 1] as const) {
        const id = { '@kind': 'PermanentResourceId' as const, owner: seat, index }
        out.push({ value: id, label: labelResourceCard(id, catalog) })
      }
      return out
    }

    case 'enum':
      return (field.enumValues ?? []).map((v) => ({ value: v, label: v }))

    default:
      return []
  }
}

/** Parse free-text entry for scalar kinds (int/bool; everything else passes through as-is). */
export function parseScalar(kind: FieldSpec['kind'], raw: string): unknown {
  switch (kind) {
    case 'int':
    case 'routeId':
    case 'cardId':
    case 'eventCardId':
      return Number(raw)
    case 'bool':
      return raw === 'true' || raw === '1' || raw === 'yes'
    case 'intList':
    case 'eventCardIdList':
      // `PlayEventCard.cards` is a set of ints on the wire — `12, 37` composes a Versatile
      // Strategy two-card play by hand.
      return raw
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n))
    default:
      return raw
  }
}

export interface SubField {
  name: string
  kind: string
  enumValues?: string[]
  /** Overrides `name` as the text shown to the composer's user, for a field whose bare wire
   *  name doesn't say enough on its own (see `existingPlanetPrintedSide` below). */
  prompt?: string
}

/** Sub-field description for object-shaped kinds the TUI must prompt field-by-field. */
export function subFieldsOf(kind: FieldSpec['kind']): SubField[] | null {
  switch (kind) {
    // Engine commit `b7d2bc8` ("PlacePlanet.Attachment's existing-planet side now printed, not
    // compass") renamed this component `existingSide` → `existingPlanetPrintedSide` AND changed
    // what value it asks for: pre-rename, the caller supplied an already-rotated COMPASS
    // direction on the existing planet (derived from that planet's own placement); post-rename,
    // the caller supplies one of the existing planet's own PRINTED connectors, pre-rotation —
    // exactly the same kind of value `newPlanetPrintedSide` already asked for — and the decider
    // does the local-to-compass rotation itself, from that planet's own already-established
    // orientation. Composing `existingSide` against an engine at or after `b7d2bc8` is refused by
    // the strict codec (unknown/missing field), so both the wire field name and the prompt text
    // must describe the printed-side meaning, not the old compass one.
    case 'attachment':
      return [
        { name: 'existingPlanet', kind: 'planetId' },
        {
          name: 'existingPlanetPrintedSide',
          kind: 'enum',
          enumValues: SIDES,
          prompt:
            "existingPlanetPrintedSide — a printed connector side on the EXISTING planet's own tile, " +
            "in that tile's own printed reference frame (pre-rotation; NOT a compass direction — the " +
            "engine derives the compass side itself from the existing planet's own established orientation)",
        },
        {
          name: 'newPlanetPrintedSide',
          kind: 'enum',
          enumValues: SIDES,
          prompt:
            "newPlanetPrintedSide — a printed connector side on the NEW planet's own tile, in that " +
            "tile's own printed reference frame (pre-rotation)",
        },
      ]
    case 'routeEndpoint':
      return [
        { name: 'planet', kind: 'planetId' },
        { name: 'side', kind: 'enum', enumValues: SIDES },
      ]
    case 'orderId':
      return [
        { name: 'owner', kind: 'playerId' },
        { name: 'type', kind: 'enum', enumValues: ['BUILD', 'MOBILIZE', 'RESEARCH'] },
        { name: 'special', kind: 'bool' },
        { name: 'index', kind: 'int' },
      ]
    case 'unitId':
      return [
        { name: 'type', kind: 'string' },
        { name: 'index', kind: 'int' },
      ]
    case 'upgrade':
      return [
        { name: '@kind', kind: 'enum', enumValues: ['Building', 'Module'] },
        { name: 'id', kind: 'string' },
      ]
    case 'resourceCardId':
      return [
        { name: '@kind', kind: 'enum', enumValues: ['AreaResourceCardId', 'PermanentResourceId'] },
        { name: 'planet', kind: 'planetId' },
        { name: 'areaIndex', kind: 'int' },
        { name: 'owner', kind: 'playerId' },
        { name: 'index', kind: 'int' },
      ]
    default:
      return null
  }
}
