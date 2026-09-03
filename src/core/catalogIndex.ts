// Indexed, lookup-friendly wrapper around the raw catalog JSON. Every lookup degrades
// gracefully (undefined / raw-id fallback) — never throw on a missing id: the running
// server may serve stub or partial catalog content.

import type {
  BuildingDefJson,
  CardDefJson,
  Cost,
  CatalogJson,
  EventCardDefJson,
  FactionSheetJson,
  InstallationDefJson,
  LeadershipCardDefJson,
  ModuleDefJson,
  PermanentResourceDefJson,
  PlanetDefJson,
  RaceDefJson,
  ResourceCardDefJson,
  TechnologyOutcomeJson,
  UnitDefJson,
} from './model/catalog.js'
import type { Faction, ModuleType, Race, Stage } from './model/enums.js'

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
  private readonly sheetsByFaction = new Map<Faction, FactionSheetJson>()
  private readonly bwSheetsByFaction = new Map<Faction, FactionSheetJson>()
  private readonly installationsById = new Map<string, InstallationDefJson>()
  private readonly bwUnitOverlaysById = new Map<string, UnitDefJson>()
  private readonly leadershipCardsByKey = new Map<string, LeadershipCardDefJson>()

  constructor(raw: CatalogJson) {
    this.raw = raw
    for (const u of raw.units ?? []) this.unitsById.set(u.id, u)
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
    for (const sheet of raw.factionSheets ?? []) this.sheetsByFaction.set(sheet.id, sheet)
    for (const sheet of raw.broodWarFactionSheets ?? []) this.bwSheetsByFaction.set(sheet.id, sheet)
    for (const i of raw.installations ?? []) this.installationsById.set(i.id, i)
    for (const u of raw.broodWarUnitOverlays ?? []) this.bwUnitOverlaysById.set(u.id, u)
    for (const c of raw.leadershipCards ?? [])
      this.leadershipCardsByKey.set(`${c.id.faction}|${c.id.stage}|${c.id.index}`, c)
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
   * `MOD-BG-010`: this faction's combined module-space cap, or `undefined` if the catalog omits it.
   *
   * ⚠ Keyed by FACTION, not race — it used to be a per-race top-level table and moved onto the
   * Faction Sheet in the Brood War catch-up (see `model/catalog.ts`'s header). The two factions of
   * one race can print different caps under `broodWar`, so a race key could not answer this.
   */
  moduleSpaceLimit(faction: Faction, broodWar = false): number | undefined {
    return this.factionSheet(faction, broodWar)?.moduleSpaceLimit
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
  /**
   * The printed Faction Sheet for `faction` — the row that now carries the order-token counts, the
   * hand limit, the starting forces and the module-space cap (see `model/catalog.ts`'s header).
   * Pass `broodWar` to read `broodWarFactionSheets` instead, falling back to the base-game sheet
   * when the catalog ships no expansion row (a partial/stub catalog) rather than returning nothing.
   */
  factionSheet(faction: Faction, broodWar = false): FactionSheetJson | undefined {
    if (broodWar) return this.bwSheetsByFaction.get(faction) ?? this.sheetsByFaction.get(faction)
    return this.sheetsByFaction.get(faction)
  }
  /** `CARD-BG-*`'s printed Combat-card hand limit. ⚠ Keyed by FACTION now, not race — see
   *  {@link moduleSpaceLimit} for why the whole family moved. */
  handLimit(faction: Faction, broodWar = false): number | undefined {
    return this.factionSheet(faction, broodWar)?.combatCardHandLimit
  }
  startingUnits(faction: Faction, broodWar = false): string[] {
    return this.factionSheet(faction, broodWar)?.startingUnits ?? []
  }
  startingWorkers(faction: Faction, broodWar = false): number | undefined {
    return this.factionSheet(faction, broodWar)?.startingWorkers
  }
  /** `GAL-BG-140`/`GAL-BW-145`'s printed "single starting transport" count for `faction`. */
  startingTransports(faction: Faction, broodWar = false): number | undefined {
    return this.factionSheet(faction, broodWar)?.startingTransports
  }
  /** `DEF-BW-*`'s printed Defend-order token count — `0` on every base-game sheet. */
  defendOrderTokenCount(faction: Faction, broodWar = false): number | undefined {
    return this.factionSheet(faction, broodWar)?.defendOrderTokenCount
  }
  /** `INST-BW-010`…`050` — one installation type's printed facts. */
  installation(id: string): InstallationDefJson | undefined {
    return this.installationsById.get(id)
  }
  /** `LEAD-BW-*` — one Leadership card, by its composite `{faction, stage, index}` id. */
  leadershipCard(faction: Faction, stage: Stage, index: number): LeadershipCardDefJson | undefined {
    return this.leadershipCardsByKey.get(`${faction}|${stage}|${index}`)
  }
  /** Every Leadership card printed for `faction` at `stage`, in catalog order. */
  leadershipCards(faction: Faction, stage?: Stage): LeadershipCardDefJson[] {
    return (this.raw.leadershipCards ?? []).filter(
      (c) => c.faction === faction && (stage === undefined || c.stage === stage),
    )
  }
  /**
   * `unitId`'s printed profile, taking the Brood War overlay when one exists and `broodWar` is set.
   * An overlay REPLACES the base-game row wholesale (it is a full `UnitDefJson`), so this is a
   * lookup order, not a merge.
   */
  unitUnder(unitId: string, broodWar: boolean): UnitDefJson | undefined {
    if (broodWar) return this.bwUnitOverlaysById.get(unitId) ?? this.unitsById.get(unitId)
    return this.unitsById.get(unitId)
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
