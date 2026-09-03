// Indexed, lookup-friendly wrapper around the raw catalog JSON. Every lookup degrades
// gracefully (undefined / raw-id fallback) — never throw on a missing id: the running
// server may serve stub or partial catalog content.

import type {
  BuildingDefJson,
  CardDefJson,
  Cost,
  CatalogJson,
  EventCardDefJson,
  FactionSheetDefJson,
  InstallationDefJson,
  LeadershipCardDefJson,
  LeadershipCardIdJson,
  ModuleDefJson,
  PermanentResourceDefJson,
  PlanetDefJson,
  RaceDefJson,
  ResourceCardDefJson,
  TechnologyOutcomeJson,
  UnitDefJson,
} from './model/catalog.js'
import type { ComponentAvailability, Faction, ModuleType, OrderType, Race } from './model/enums.js'

/**
 * Which ruleset this index answers for. Everything the Brood War arc added is ruleset-dependent —
 * which Faction Sheet is printed, which units have replacement stats, which components exist at
 * all — so the index has to know, rather than every caller re-deriving it from the view.
 *
 * Defaults to the base game, which is what every pre-iteration-17 call site meant.
 */
export interface CatalogOptions {
  broodWar?: boolean
}

/** A Leadership card's stable index key — its three printed coordinates. */
function leadershipCardKey(id: LeadershipCardIdJson): string {
  return `${id.faction}|${id.stage}|${id.index}`
}

export interface SearchHit {
  kind: 'unit' | 'card' | 'planet' | 'building' | 'eventCard' | 'module'
  id: string
  name: string
}

export class CatalogIndex {
  readonly raw: CatalogJson
  private readonly unitsById = new Map<string, UnitDefJson>()
  private readonly cardsById = new Map<number, CardDefJson>()
  private readonly planetsById = new Map<string, PlanetDefJson>()
  private readonly buildingsById = new Map<string, BuildingDefJson>()
  private readonly eventCardsById = new Map<number, EventCardDefJson>()
  private readonly modulesByKey = new Map<string, ModuleDefJson>()
  private readonly resourceDefsByKey = new Map<string, ResourceCardDefJson>()
  private readonly scalarByFaction = new Map<string, Map<Faction, unknown>>()
  private readonly raceDefs = new Map<string, Map<Race, RaceDefJson>>()
  private readonly factionSheets = new Map<Faction, FactionSheetDefJson>()
  private readonly installationsById = new Map<string, InstallationDefJson>()
  private readonly leadershipCardsByKey = new Map<string, LeadershipCardDefJson>()
  /** Whether this index answers for a Brood War game — see {@link CatalogOptions}. */
  readonly broodWar: boolean

  constructor(raw: CatalogJson, options: CatalogOptions = {}) {
    this.raw = raw
    this.broodWar = options.broodWar ?? false
    for (const u of raw.units ?? []) this.unitsById.set(u.id, u)
    // Brood War replaces some units' printed stats outright rather than adding to them, so the
    // overlay is applied over the base entry by id — after it, so it wins — and only when this
    // index is answering for a Brood War game.
    if (this.broodWar) {
      for (const u of raw.broodWarUnitOverlays ?? []) this.unitsById.set(u.id, u)
    }
    for (const sheet of (this.broodWar ? raw.broodWarFactionSheets : raw.factionSheets) ?? []) {
      this.factionSheets.set(sheet.id, sheet)
    }
    for (const i of raw.installations ?? []) this.installationsById.set(i.id, i)
    for (const lc of raw.leadershipCards ?? []) {
      this.leadershipCardsByKey.set(leadershipCardKey(lc.id), lc)
    }
    for (const c of raw.cards ?? []) this.cardsById.set(c.id, c)
    for (const p of raw.planets ?? []) this.planetsById.set(p.id, p)
    for (const b of raw.buildings ?? []) this.buildingsById.set(b.id, b)
    for (const e of raw.eventCards ?? []) this.eventCardsById.set(e.id, e)
    for (const m of raw.modules ?? []) this.modulesByKey.set(`${m.id.race}|${m.id.type}`, m)
    for (const r of raw.resourceCards ?? [])
      this.resourceDefsByKey.set(`${r.id.planet}|${r.id.areaIndex}`, r)
    for (const table of ['factionCardPool'] as const) {
      const m = new Map<Faction, unknown>()
      for (const e of raw[table] ?? []) m.set(e.id, e.value)
      this.scalarByFaction.set(table, m)
    }
    for (const table of ['workers', 'transports', 'bases'] as const) {
      const m = new Map<Race, RaceDefJson>()
      for (const e of raw[table] ?? []) m.set(e.id, e)
      this.raceDefs.set(table, m)
    }
  }

  unit(id: string): UnitDefJson | undefined {
    return this.unitsById.get(id)
  }
  card(id: number): CardDefJson | undefined {
    return this.cardsById.get(id)
  }
  planet(id: string): PlanetDefJson | undefined {
    return this.planetsById.get(id)
  }
  building(id: string): BuildingDefJson | undefined {
    return this.buildingsById.get(id)
  }
  eventCard(id: number): EventCardDefJson | undefined {
    return this.eventCardsById.get(id)
  }
  /** Alias for {@link eventCard} — printed name, `cardText`, `strategy`, and `effects` (iteration 5
   *  consumers read it under this name). */
  eventCardDef(id: number): EventCardDefJson | undefined {
    return this.eventCardsById.get(id)
  }
  module(race: Race, type: ModuleType): ModuleDefJson | undefined {
    return this.modulesByKey.get(`${race}|${type}`)
  }
  /** Alias for {@link building} (iteration 5 consumers read it under this name). */
  buildingDef(id: string): BuildingDefJson | undefined {
    return this.buildingsById.get(id)
  }
  /**
   * This game's Faction Sheet for `faction` — base or Brood War per {@link broodWar}. The single
   * source for the seven scalars that used to sit at the catalog's top level (schemaVersion 65).
   */
  factionSheet(faction: Faction): FactionSheetDefJson | undefined {
    return this.factionSheets.get(faction)
  }
  /** A board installation's definition (Brood War). */
  installation(id: string): InstallationDefJson | undefined {
    return this.installationsById.get(id)
  }
  /** A Leadership card's definition (Brood War). */
  leadershipCard(id: LeadershipCardIdJson): LeadershipCardDefJson | undefined {
    return this.leadershipCardsByKey.get(leadershipCardKey(id))
  }
  /** A Leadership card's printed name, or `undefined` when the catalog doesn't know it. */
  leadershipCardName(id: LeadershipCardIdJson): string | undefined {
    return this.leadershipCard(id)?.printedName
  }
  /** Every Leadership card a faction has at one stage, in catalog order (the deal order). */
  leadershipCardsFor(faction: Faction, stage: LeadershipCardIdJson['stage']): LeadershipCardDefJson[] {
    return (this.raw.leadershipCards ?? []).filter((c) => c.faction === faction && c.stage === stage)
  }
  /** The shared guard-token supply (`DEF-BW-030`); `undefined` on a catalog that predates it. */
  guardTokenComponentLimit(): number | undefined {
    return this.raw.guardTokenComponentLimit
  }
  /**
   * Whether a component with this `availability` exists in the game this index answers for. Use
   * it to filter anything the console offers from the catalog rather than from `legal-commands` —
   * offering a Brood War component in a base game earns a `ComponentNotAvailableUnderRuleset`.
   */
  isAvailable(availability: ComponentAvailability | undefined): boolean {
    if (availability === undefined) return true
    return availability === 'BOTH' || (this.broodWar ? availability === 'BROOD_WAR_ONLY' : availability === 'BASE_ONLY')
  }
  /** How many normal order tokens of `type` `faction` has printed. */
  normalOrderTokenCount(faction: Faction, type: OrderType): number | undefined {
    return this.factionSheet(faction)?.normalOrderTokenCounts.find((e) => e.id === type)?.value
  }
  /** How many special (gold) order tokens of `type` `faction` has printed. */
  specialOrderTokenCount(faction: Faction, type: OrderType): number | undefined {
    return this.factionSheet(faction)?.specialOrderTokenCounts.find((e) => e.id === type)?.value
  }
  /** M10.3: the combined module-space cap, now per FACTION rather than per race (schemaVersion 65). */
  moduleSpaceLimit(faction: Faction): number | undefined {
    return this.factionSheet(faction)?.moduleSpaceLimit
  }
  /** A `TechnologyCard`'s `outcome`, or `undefined` when `cardId` isn't a technology card. */
  technologyOutcome(cardId: number): TechnologyOutcomeJson | undefined {
    const def = this.cardsById.get(cardId)
    return def && def.kind === 'TechnologyCard' ? def.outcome : undefined
  }
  /**
   * Distinct technology names represented in `deck` (a player's `Player.technologyDeck`, a list
   * of `CardId`s), in first-seen order — the console's "which named technology can I purchase"
   * enumeration (`PurchaseTechnology.techName` buys every copy of one name at once, per
   * `RCH-BG-050`). Non-technology or unknown ids are silently skipped rather than thrown on.
   */
  techNamesInDeck(deck: readonly number[]): string[] {
    const seen = new Set<string>()
    const names: string[] = []
    for (const id of deck) {
      const def = this.cardsById.get(id)
      if (def?.kind === 'TechnologyCard' && !seen.has(def.techName)) {
        seen.add(def.techName)
        names.push(def.techName)
      }
    }
    return names
  }

  /**
   * What `techName` costs THIS player, resolved exactly the way the engine resolves it.
   *
   * **A technology name is not a unique key for a cost.** The shipped catalog contains two
   * `Cloaking Field` designs at different prices (`0m 1g` and `0m 2g`), so "the first catalog row
   * with that name" is a coin flip. `ResearchDecider.classifyTechnologyPurchase` — reused verbatim
   * by `EventCardDecider` for a card-funded purchase — takes the copies in the player's OWN
   * `technologyDeck`, sorts them by `CardId::index`, and charges `matching.get(0).cost()`. `CardId`
   * is a bare int on the wire, so numeric order over `deck` is that same order.
   *
   * `undefined` when the deck holds no copy of `techName` (nothing to price) — callers must then
   * fall back to {@link technologyCostIfUnambiguous}, never to a first-row guess.
   */
  technologyCostInDeck(techName: string, deck: readonly number[]): Cost | undefined {
    let bestId: number | undefined
    let bestCost: Cost | undefined
    for (const id of deck) {
      const def = this.cardsById.get(id)
      if (def?.kind !== 'TechnologyCard' || def.techName !== techName) continue
      if (bestId === undefined || id < bestId) {
        bestId = id
        bestCost = def.cost
      }
    }
    return bestCost
  }

  /**
   * `techName`'s cost from the catalog alone — but ONLY when every copy in the catalog agrees on
   * it. For the 35 designs that ship at one price this is exactly as good as asking the deck; for
   * `Cloaking Field` it returns `undefined` rather than guessing, so the caller shows no cost at
   * all instead of a wrong one (`buildCostOf`'s standing rule: a false cost reads as fact).
   */
  technologyCostIfUnambiguous(techName: string): Cost | undefined {
    let found: Cost | undefined
    for (const def of this.cardsById.values()) {
      if (def.kind !== 'TechnologyCard' || def.techName !== techName) continue
      if (found && (found.mineral !== def.cost.mineral || found.gas !== def.cost.gas)) return undefined
      found = def.cost
    }
    return found
  }
  resourceDef(planet: string, areaIndex: number): ResourceCardDefJson | undefined {
    return this.resourceDefsByKey.get(`${planet}|${areaIndex}`)
  }
  permanentResource(index: number): PermanentResourceDefJson | undefined {
    return (this.raw.permanentResources ?? [])[index]
  }
  /** The Combat-card hand limit, now per FACTION rather than per race (schemaVersion 65). */
  handLimit(faction: Faction): number | undefined {
    return this.factionSheet(faction)?.combatCardHandLimit
  }
  startingUnits(faction: Faction): string[] {
    return this.factionSheet(faction)?.startingUnits ?? []
  }
  startingWorkers(faction: Faction): number | undefined {
    return this.factionSheet(faction)?.startingWorkers
  }
  /** `GAL-BG-140`/`GAL-BW-145`'s printed "single starting transport" count for `faction`. */
  startingTransports(faction: Faction): number | undefined {
    return this.factionSheet(faction)?.startingTransports
  }
  /** `DEF-BW-*`'s printed Defend-order token count — `0` on every base-game sheet. */
  defendOrderTokenCount(faction: Faction): number | undefined {
    return this.factionSheet(faction)?.defendOrderTokenCount
  }
  /** `faction`'s full Combat+Technology deck — every `CardId` it can ever hold — as printed
   *  `CardId`s (M6.1). `[]`, not thrown, when the table or the faction's own entry is missing (a
   *  running server serving a partial/stub catalog) — mirrors {@link startingUnits}'s convention. */
  factionCardPool(faction: Faction): number[] {
    return (this.scalarByFaction.get('factionCardPool')?.get(faction) as number[] | undefined) ?? []
  }
  workerDef(race: Race): RaceDefJson | undefined {
    return this.raceDefs.get('workers')?.get(race)
  }
  transportDef(race: Race): RaceDefJson | undefined {
    return this.raceDefs.get('transports')?.get(race)
  }
  baseDef(race: Race): RaceDefJson | undefined {
    return this.raceDefs.get('bases')?.get(race)
  }

  /** Printed name, falling back to the raw id when the catalog misses it. */
  unitName(id: string): string {
    return this.unitsById.get(id)?.printedName ?? id
  }
  planetName(id: string): string {
    return this.planetsById.get(id)?.printedName ?? id
  }
  /** `#47 Assault` — or bare `#47` when unknown. */
  cardName(id: number): string {
    const def = this.cardsById.get(id)
    return def ? `#${id} ${def.printedName}` : `#${id}`
  }
  eventCardName(id: number): string {
    const def = this.eventCardsById.get(id)
    return def ? `#${id} ${def.printedName}` : `event card #${id}`
  }

  /** Case-insensitive substring search over printed names and ids. */
  search(text: string): SearchHit[] {
    const q = text.toLowerCase()
    const hits: SearchHit[] = []
    const match = (id: string, name: string) =>
      id.toLowerCase().includes(q) || name.toLowerCase().includes(q)
    for (const u of this.unitsById.values())
      if (match(u.id, u.printedName)) hits.push({ kind: 'unit', id: u.id, name: u.printedName })
    for (const p of this.planetsById.values())
      if (match(p.id, p.printedName)) hits.push({ kind: 'planet', id: p.id, name: p.printedName })
    for (const b of this.buildingsById.values())
      if (match(b.id, b.printedName))
        hits.push({ kind: 'building', id: b.id, name: b.printedName })
    for (const c of this.cardsById.values())
      if (match(String(c.id), c.printedName))
        hits.push({ kind: 'card', id: String(c.id), name: c.printedName })
    for (const e of this.eventCardsById.values())
      if (match(String(e.id), e.printedName))
        hits.push({ kind: 'eventCard', id: String(e.id), name: e.printedName })
    return hits
  }
}
