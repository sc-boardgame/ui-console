import { describe, expect, it } from 'vitest'
import { CatalogIndex } from '../catalogIndex.js'
import type { CatalogJson } from '../model/catalog.js'
import { buildBattle } from './battle.js'
import { buildBoard } from './board.js'
import { buildEventCards } from './eventcards.js'
import { sampleBattleView, sampleMidGameView, sampleRegroupingView, sampleResearchView } from './fixtures.js'
import { buildHand } from './hand.js'
import { buildPlanetDetail } from './planet.js'
import { buildPlayer } from './player.js'
import { buildResearch } from './research.js'
import { buildSetup } from './setup.js'
import { formatStatusLine, subFrameLabel } from './status.js'
import { indexView } from './viewIndex.js'
import type { Faction } from '../model/enums.js'
import { findFrame } from '../model/view.js'
import type { PendingBattleDecision, PendingSkirmishResolution, PlayerView } from '../model/view.js'

/** A small catalog covering exactly what this stream's new screen tests read: a tech-required
 *  unit unlock (hand.ts), a Strategy event card with a typed effect (eventcards.ts), a plain
 *  revealed card, and a two-name technology deck (research.ts, matching `sampleResearchView`'s
 *  raynor.technologyDeck = [101, 102, 110]). */
function minimalCatalog(overrides: Partial<CatalogJson> = {}): CatalogIndex {
  const base: CatalogJson = {
    schemaVersion: 31,
    cards: [],
    units: [],
    planets: [],
    buildings: [],
    workers: [],
    transports: [],
    bases: [],
    modules: [],
    resourceCards: [],
    permanentResources: [],
    eventCards: [],
    ordersPerRound: 3,
    factionCardPool: [],
    eventDeckRemovalCounts: [],
    specialVictoryObjectives: [],
    // Catalog schemaVersion 65 (Brood War): the seven per-faction scalars moved into
    // `factionSheets`; these four entries and the guard-token cap are new.
    factionSheets: [],
    broodWarFactionSheets: [],
    broodWarUnitOverlays: [],
    installations: [],
    leadershipCards: [],
    guardTokenComponentLimit: 12,
    ...overrides,
  }
  return new CatalogIndex(base)
}

const iteration5Catalog = minimalCatalog({
  units: [
    {
      id: 'protoss_high_templar',
      race: 'PROTOSS',
      printedName: 'High Templar',
      cost: { mineral: 2, gas: 2 },
      componentCount: 4,
      type: 'GROUND',
      canTargetGround: true,
      canTargetFlying: false,
      assist: true,
      supportValue: 0,
      abilities: [],
      availability: 'BOTH',
    },
    {
      id: 'protoss_archon',
      race: 'PROTOSS',
      printedName: 'Archon',
      cost: { mineral: 0, gas: 0 },
      componentCount: 2,
      type: 'GROUND',
      canTargetGround: true,
      canTargetFlying: false,
      assist: false,
      supportValue: 2,
      abilities: [],
      availability: 'BOTH',
    },
  ],
  cards: [
    {
      kind: 'TechnologyCard',
      id: 200,
      printedName: 'Summon Archon',
      techName: 'summon_archon',
      cost: { mineral: 1, gas: 1 },
      outcome: {
        kind: 'PermanentPlayAreaEffect',
        unlock: {
          unit: 'protoss_archon',
          cost: { mineral: 1, gas: 1 },
          destroys: 'protoss_high_templar',
          destroyCount: 2,
        },
      },
      cardText: '',
      availability: 'BOTH',
    },
    {
      kind: 'TechnologyCard',
      id: 101,
      printedName: 'Neural Parasite',
      techName: 'neural_parasite',
      cost: { mineral: 2, gas: 1 },
      outcome: { kind: 'PermanentPlayAreaEffect', unlock: null },
      cardText: '',
      availability: 'BOTH',
    },
    {
      kind: 'TechnologyCard',
      id: 102,
      printedName: 'Neural Parasite',
      techName: 'neural_parasite',
      cost: { mineral: 2, gas: 1 },
      outcome: { kind: 'PermanentPlayAreaEffect', unlock: null },
      cardText: '',
      availability: 'BOTH',
    },
    {
      kind: 'TechnologyCard',
      id: 110,
      printedName: 'Psionic Storm',
      techName: 'psionic_storm',
      cost: { mineral: 3, gas: 2 },
      outcome: { kind: 'JoinsCombatDeckAsStandard' },
      cardText: '',
      availability: 'BOTH',
    },
  ],
  eventCards: [
    { id: 30, printedName: 'Emergency Repairs', kind: 'NORMAL', stage: 'I', keepInPlayArea: false, cardText: 'Draw an event card.', abilities: [], strategy: false, effects: [] },
    {
      id: 40,
      printedName: 'Versatile Strategy',
      kind: 'NORMAL',
      stage: 'II',
      keepInPlayArea: true,
      cardText: 'Place in your play area: you may execute 2 event cards per Regrouping phase.',
      abilities: [],
      strategy: true,
      effects: [{ kind: 'IncreasesEventCardsExecutedPerRegroupingPhase', amount: 2 }],
    },
    { id: 41, printedName: 'Sabotage', kind: 'NORMAL', stage: 'I', keepInPlayArea: true, cardText: 'text', abilities: [], strategy: false, effects: [] },
  ],
  // schemaVersion 65: the module-space cap moved onto the (per-FACTION) Faction Sheet.
  factionSheets: [
    {
      id: 'RAYNOR',
      normalOrderTokenCounts: [],
      specialOrderTokenCounts: [],
      combatCardHandLimit: 6,
      startingUnits: [],
      startingWorkers: 0,
      startingTransports: 0,
      moduleSpaceLimit: 5,
      defendOrderTokenCount: 0,
    },
  ],
})

describe('viewIndex', () => {
  it('derives the expected indexes from the mid-game fixture', () => {
    const index = indexView(sampleMidGameView())
    expect(index.players.size).toBe(2)
    expect(index.placedPlanets.map((p) => p.id).sort()).toEqual(['aiur', 'char', 'tarsonis'])
    expect(index.unitsByPlanetArea.get('char|1')).toHaveLength(3)
    expect(index.basesByPlanet.get('char')).toHaveLength(1)
    expect(index.transportsByRoute.get(4)).toHaveLength(1)
    expect(index.routes).toHaveLength(2)
    expect(index.routesByPlanet.get('char')).toHaveLength(2)
    expect(index.orderStacks.get('char')).toHaveLength(3)
  })
})

describe('formatStatusLine', () => {
  it('renders round/phase/turn plus seat and connection segments', () => {
    const line = formatStatusLine(
      { round: 2, phase: 'EXECUTION', currentPlayer: 'raynor' },
      { activeSeat: 'raynor', hotseat: true, connection: 'live', lastSeq: 214 },
    )
    expect(line).toBe('⏵ round 2 · EXECUTION · turn: raynor · seat: raynor (hotseat) · live@seq 214')
  })

  it('renders a seatless / offline status without throwing', () => {
    const line = formatStatusLine({ round: 1, phase: 'SETUP', currentPlayer: null }, { connection: 'offline' })
    expect(line).toContain('turn: —')
    expect(line).toContain('offline')
  })
})

describe('buildBoard (mid-game fixture)', () => {
  const lines = buildBoard(sampleMidGameView())
  const text = lines.join('\n')

  it('includes every placed planet, galaxy-ordered by id', () => {
    const aiurIndex = lines.findIndex((l) => l.startsWith('aiur'))
    const charIndex = lines.findIndex((l) => l.startsWith('char'))
    const tarsonisIndex = lines.findIndex((l) => l.startsWith('tarsonis'))
    expect(aiurIndex).toBeGreaterThanOrEqual(0)
    expect(charIndex).toBeGreaterThan(aiurIndex)
    expect(tarsonisIndex).toBeGreaterThan(charIndex)
  })

  it('shows the order stack bottom-to-top by owner', () => {
    expect(text).toContain('orders: [raynor][kerrigan][raynor]')
  })

  it('shows grouped unit counts per area', () => {
    expect(text).toContain('3×zerg_zergling(kerrigan)')
  })

  it('shows a BASE marker for the owning player', () => {
    expect(text).toContain('BASE(raynor)')
  })

  it('shows the normal route and the z-axis route', () => {
    expect(text).toContain('→ tarsonis (r4, transport:raynor)')
    expect(text).toContain('⇅ z-axis → aiur (r9, major end here)')
  })

  it('shows the trailer line with event deck size and conquest points', () => {
    expect(text).toContain('event deck: 47 · conquest: raynor 5 · kerrigan 3')
  })
})

describe('buildPlanetDetail (mid-game fixture)', () => {
  const lines = buildPlanetDetail('char', sampleMidGameView())
  const text = lines.join('\n')

  it('includes the board block for that planet', () => {
    expect(text).toContain('orders: [raynor][kerrigan][raynor]')
  })

  it('lists connector sides as occupied/free (degrades without a catalog)', () => {
    expect(text).toContain('connectors:')
    expect(text).toMatch(/EAST: occupied/)
    expect(text).toMatch(/NORTH: occupied/)
  })

  it('lists resource card details with owner', () => {
    expect(text).toContain('resource cards:')
    expect(text).toContain('a0:')
    expect(text).toContain('owner: raynor')
  })
})

describe('buildPlayer (mid-game fixture)', () => {
  it("shows the viewer's own hand as actual card labels", () => {
    const lines = buildPlayer('raynor', sampleMidGameView())
    expect(lines.join('\n')).toContain('hand: #8, #15')
  })

  it("shows another player's hand as a size only", () => {
    const lines = buildPlayer('kerrigan', sampleMidGameView())
    expect(lines.join('\n')).toContain('hand: 3 card(s)')
  })

  it('shows conquest points, workers, and faction/race', () => {
    const lines = buildPlayer('raynor', sampleMidGameView()).join('\n')
    expect(lines).toContain('raynor — RAYNOR (TERRAN)')
    expect(lines).toContain('conquest points: 5')
    expect(lines).toContain('available 3 · unavailable 2')
  })

  it('names the teammate only in Team Play', () => {
    const view = sampleMidGameView()
    expect(buildPlayer('raynor', view).join('\n')).not.toContain('team:')
    view.state.ruleset = { broodWar: true, variants: ['TEAM_PLAY'] }
    view.state.flow.turnOrder = ['raynor', 'kerrigan', 'mengsk', 'tassadar']
    expect(buildPlayer('raynor', view).join('\n')).toContain('team: with mengsk')
  })

  it("names the teammate on the same side of a scenario, whatever the seats", () => {
    const view = sampleMidGameView()
    view.state.ruleset = { broodWar: true, variants: ['EYE_OF_THE_STORM'] }
    const faction = (player: string, f: Faction) => {
      const entry = view.state.players.find((e) => e.key === player)!
      entry.value = { ...entry.value, faction: f }
    }
    faction('raynor', 'OVERMIND')
    faction('kerrigan', 'KERRIGAN')
    expect(buildPlayer('raynor', view)).toContain('team: with kerrigan')
    faction('kerrigan', 'MENGSK')
    expect(buildPlayer('raynor', view).join('\n')).not.toContain('team:')
  })

  it('shows an ELIMINATED banner when set', () => {
    const view = sampleMidGameView()
    const player = view.state.players.find((e) => e.key === 'kerrigan')!
    player.value = { ...player.value, eliminated: true }
    const lines = buildPlayer('kerrigan', view)
    expect(lines).toContain('ELIMINATED')
    view.state.forfeited = ['kerrigan']
    expect(buildPlayer('kerrigan', view)).toContain('FORFEITED')
  })
})

describe('buildHand (mid-game fixture)', () => {
  it('shows a graceful fallback without a catalog (unknown card ids)', () => {
    const lines = buildHand(sampleMidGameView())
    const text = lines.join('\n')
    expect(text).toContain('Other:')
    expect(text).toContain('#8')
    expect(text).toContain('#15')
  })
})

describe('buildSetup', () => {
  it('reports "no SetupFrame" for a non-setup view', () => {
    const lines = buildSetup(sampleMidGameView())
    expect(lines[0]).toContain('setup is complete')
  })
})

describe('buildBattle', () => {
  it('reports "no battle open" for the mid-game fixture', () => {
    expect(buildBattle(sampleMidGameView())).toEqual(['no battle open'])
  })

  it('renders the skirmish table for the battle fixture, hiding opposing placements', () => {
    const lines = buildBattle(sampleBattleView())
    const text = lines.join('\n')
    expect(text).toContain('battle on char/area 1')
    expect(text).toContain('attacker: raynor · defender: kerrigan')
    // Attacker's own placed card is visible…
    expect(text).toContain('#47')
    // …the defender's hidden card renders as '—', and the from-deck placement is annotated.
    expect(text).toContain('(deck)')
    expect(text).toContain('note: the opposing side')
  })

  it('shows support units prefixed with +', () => {
    const text = buildBattle(sampleBattleView()).join('\n')
    expect(text).toContain('+terran_ghost #1')
  })

  it('shows the triggered-splash accumulator from the fixture', () => {
    const text = buildBattle(sampleBattleView()).join('\n')
    expect(text).toContain('splash-damage casualties owed')
    expect(text).toContain('ATTACKER/#12')
  })

  it('renders a SkirmishResolution pending decision (target choice + cloak withdrawal facets)', () => {
    const base = sampleBattleView()
    const frame = findFrame(base, 'BattleFrame')
    if (!frame) throw new Error('fixture has no BattleFrame')
    const pending: PendingSkirmishResolution = {
      '@kind': 'SkirmishResolution',
      skirmishIndex: 0,
      awaitingCancelReplacement: [],
      awaitingTargetChoice: ['ATTACKER'],
      awaitingCloakWithdrawal: [{ key: 'DEFENDER', value: { owner: 'kerrigan', type: 'zerg_zergling', index: 1 } }],
      awaitingAbilityChoice: null,
      awaitingRechargeChoice: null,
    }
    // The BattleFrame is the fixture's HEAD (it's nested inside the ExecutionFrame beneath it —
    // `flow.stack`'s head is the frame currently being resolved), so replace element 0, not the last.
    const rest = base.state.flow.stack.slice(1)
    const withPending: PlayerView = {
      ...base,
      state: { ...base.state, flow: { ...base.state.flow, stack: [{ ...frame, pending }, ...rest] } },
    }
    const text = buildBattle(withPending).join('\n')
    expect(text).toContain('skirmish 0 awaits a target choice from ATTACKER')
    expect(text).toContain('skirmish 0 awaits a cloak withdrawal decision from DEFENDER')
  })

  it.each<[PendingBattleDecision, string]>([
    [
      { '@kind': 'StartOfBattleForcedDestroy', abilityOwner: 'ATTACKER', heroSource: null },
      "pending forced destroy: ATTACKER's opponent chooses which of their units is destroyed",
    ],
    [
      { '@kind': 'ExcessUnitLoss', side: 'ATTACKER', requiredCount: 1 },
      'pending excess units: ATTACKER chooses 1 of their unit(s) to lose',
    ],
    [{ '@kind': 'InstallationSwapOffer', holder: 'DEFENDER' }, 'pending Infest Command Center decision from DEFENDER'],
  ])('renders the decisions that belong to no skirmish: %o', (pending, line) => {
    const base = sampleBattleView()
    const [frame, ...rest] = base.state.flow.stack
    const stack = [{ ...frame, pending } as typeof frame, ...rest]
    const view: PlayerView = { ...base, state: { ...base.state, flow: { ...base.state.flow, stack } } }
    expect(buildBattle(view)).toContain(line)
  })

  it('renders a whole-battle bonus (M11.1, Flawless Defense/Attack Plan)', () => {
    const base = sampleBattleView()
    const frame = findFrame(base, 'BattleFrame')
    if (!frame) throw new Error('fixture has no BattleFrame')
    const withBonus: PlayerView = {
      ...base,
      state: {
        ...base.state,
        flow: {
          ...base.state.flow,
          stack: [
            { ...frame, battleWideBonus: [{ key: 'ATTACKER', value: { '@kind': 'GrantsBattleWideBonus', attackBonus: 0, healthBonus: 2 } }] },
            ...base.state.flow.stack.slice(1),
          ],
        },
      },
    }
    expect(buildBattle(withBonus).join('\n')).toContain('whole-battle bonus: ATTACKER +2 health')
  })

  it('renders the triggered Collateral Damage queue attacker-first (engine 42a5e5d)', () => {
    const base = sampleBattleView()
    const frame = findFrame(base, 'BattleFrame')
    if (!frame) throw new Error('fixture has no BattleFrame')
    const withQueue: PlayerView = {
      ...base,
      state: {
        ...base.state,
        flow: {
          ...base.state.flow,
          stack: [
            {
              ...frame,
              triggeredCollateralDamage: [
                { skirmishIndex: 0, side: 'DEFENDER' },
                { skirmishIndex: 2, side: 'ATTACKER' },
              ],
            },
            ...base.state.flow.stack.slice(1),
          ],
        },
      },
    }
    expect(buildBattle(withQueue).join('\n')).toContain(
      'Collateral Damage triggered, chosen after all skirmishes (in order): ATTACKER/skirmish 2, DEFENDER/skirmish 0',
    )
    expect(buildBattle(base).join('\n')).not.toContain('Collateral Damage')
  })

  it('mustPlayCardsFirstFaceUp suppresses the hidden-placements note for the forced side, but not the other', () => {
    const base = sampleBattleView() // viewer (raynor) is the ATTACKER
    const frame = findFrame(base, 'BattleFrame')
    if (!frame) throw new Error('fixture has no BattleFrame')

    const forcedOpposing: PlayerView = {
      ...base,
      state: {
        ...base.state,
        flow: {
          ...base.state.flow,
          stack: [{ ...frame, mustPlayCardsFirstFaceUp: 'DEFENDER' }, ...base.state.flow.stack.slice(1)],
        },
      },
    }
    const forcedText = buildBattle(forcedOpposing).join('\n')
    expect(forcedText).toContain('DEFENDER must place combat cards first, face-up')
    // The DEFENDER (the only side raynor doesn't control) is now forced face-up — the
    // generic "opposing side is hidden" note would contradict that, so it's suppressed.
    expect(forcedText).not.toContain('opposing side')

    const forcedOwn: PlayerView = {
      ...base,
      state: {
        ...base.state,
        flow: {
          ...base.state.flow,
          stack: [{ ...frame, mustPlayCardsFirstFaceUp: 'ATTACKER' }, ...base.state.flow.stack.slice(1)],
        },
      },
    }
    const ownText = buildBattle(forcedOwn).join('\n')
    // Forcing raynor's OWN side face-up doesn't change the DEFENDER's hidden status.
    expect(ownText).toContain('opposing side')
  })

  it('renders a pending Adaptive Strategy draw with both candidate identities', () => {
    const base = sampleBattleView()
    const frame = findFrame(base, 'BattleFrame')
    if (!frame) throw new Error('fixture has no BattleFrame')
    const withDraw: PlayerView = {
      ...base,
      state: {
        ...base.state,
        flow: {
          ...base.state.flow,
          stack: [
            { ...frame, pendingAdaptiveDraw: { side: 'ATTACKER', skirmishIndex: 1, candidateA: 47, candidateB: 52 } },
            ...base.state.flow.stack.slice(1),
          ],
        },
      },
    }
    const text = buildBattle(withDraw).join('\n')
    expect(text).toContain('adaptive strategy: skirmish 1 (ATTACKER) awaiting a choice between #47 and #52')
  })
})

describe('buildPlayer — iteration 5 extensions', () => {
  it('shows all three building tracks as a ladder, defaulting an absent track to 0', () => {
    const lines = buildPlayer('raynor', sampleMidGameView()).join('\n')
    // The fixture only gives raynor a FIRST-track entry — SECOND/THIRD must still show, at 0.
    expect(lines).toContain('buildings: FIRST 1 · SECOND 0 · THIRD 0')
  })

  it('shows modules as a total/limit ratio against the Faction Sheet module-space cap', () => {
    const lines = buildPlayer('raynor', sampleMidGameView(), iteration5Catalog).join('\n')
    expect(lines).toContain('modules: 1/5 — SUPPLY ×1')
  })

  it('modules ratio degrades gracefully without a catalog (no limit to display)', () => {
    const lines = buildPlayer('raynor', sampleMidGameView()).join('\n')
    expect(lines).toContain('modules: 1 — SUPPLY ×1')
  })

  it("shows the viewer's own technology deck by identity, others by opaque count", () => {
    const view = sampleResearchView()
    const ownLines = buildPlayer('raynor', view, iteration5Catalog).join('\n')
    expect(ownLines).toContain('technology deck: #101 Neural Parasite, #102 Neural Parasite, #110 Psionic Storm')

    const otherLines = buildPlayer('kerrigan', view, iteration5Catalog).join('\n')
    expect(otherLines).toContain('technology deck: 0 card(s)')
  })
})

describe('buildHand — iteration 5 TechnologyOutcome.unlock', () => {
  it('shows the unlocked unit + destroy cost for a PermanentPlayAreaEffect.unlock design', () => {
    const view: PlayerView = {
      ...sampleMidGameView(),
      state: {
        ...sampleMidGameView().state,
        players: sampleMidGameView().state.players.map((e) =>
          e.key === 'raynor' ? { ...e, value: { ...e.value, hand: [200] } } : e,
        ),
      },
    }
    const lines = buildHand(view, iteration5Catalog).join('\n')
    expect(lines).toContain('unlocks Archon (destroys 2× High Templar)')
  })
})

describe('formatStatusLine / subFrameLabel — iteration 5 sub-frame suffix', () => {
  it('subFrameLabel is undefined for a bare ExecutionFrame (no sub-order open)', () => {
    expect(subFrameLabel(sampleMidGameView())).toBeUndefined()
  })

  it('subFrameLabel reads "research" for an open ResearchFrame, "battle" for an open BattleFrame', () => {
    expect(subFrameLabel(sampleResearchView())).toBe('research')
    expect(subFrameLabel(sampleBattleView())).toBe('battle')
  })

  it('formatStatusLine appends the sub-frame suffix right after phase when given', () => {
    const line = formatStatusLine(
      { round: 2, phase: 'EXECUTION', currentPlayer: 'raynor' },
      { subFrame: 'research' },
    )
    expect(line).toBe('⏵ round 2 · EXECUTION · research · turn: raynor')
  })

  it('formatStatusLine is unchanged when no sub-frame is given (no regression)', () => {
    const line = formatStatusLine({ round: 2, phase: 'EXECUTION', currentPlayer: 'raynor' }, {})
    expect(line).toBe('⏵ round 2 · EXECUTION · turn: raynor')
  })
})

describe('buildBoard — a FULLY_DEPLETED area whose resourceCards entry was dropped', () => {
  it('tarsonis/area 1 (FULLY_DEPLETED, no resourceCards entry in the fixture) still renders sensibly', () => {
    // The fixture's tarsonis has depletion ['NONE', 'FULLY_DEPLETED'] but only ONE
    // resourceCards entry (area 0) — area 1's entry is exactly the "dropped on
    // FULLY_DEPLETED" shape M11.4's AreasDepletedByEventCard produces (CORE-BG-130).
    const lines = buildBoard(sampleMidGameView())
    const tarsonisIndex = lines.findIndex((l) => l.startsWith('tarsonis'))
    expect(tarsonisIndex).toBeGreaterThanOrEqual(0)
    const areaLine = lines.slice(tarsonisIndex).find((l) => l.trim().startsWith('a1'))
    expect(areaLine).toBeDefined()
    expect(areaLine).toContain('DEPLETED')
    expect(areaLine).toContain('—') // resource column falls back to '—': no resourceCards entry
  })
})

describe('buildResearch (research.ts, new screen)', () => {
  it('reports the empty state when no ResearchFrame is open', () => {
    expect(buildResearch(sampleMidGameView())).toEqual(['no research order is open'])
  })

  it('renders the planet, special tag, step ladder (current step marked), and purchasedCombatDeckCards', () => {
    const text = buildResearch(sampleResearchView()).join('\n')
    expect(text).toContain('research on char (special) — raynor')
    expect(text).toContain('▸ TECHNOLOGY')
    expect(text).toContain('  COMBAT_CARDS') // unmarked rungs still show
    expect(text).toContain('  SPECIAL_CAPABILITY')
    expect(text).toContain('purchased this order → combat deck: #8')
  })

  it("groups the owner's own purchasable technologies by techName with cost/copy-count/outcome", () => {
    const text = buildResearch(sampleResearchView(), iteration5Catalog).join('\n')
    expect(text).toContain('neural_parasite ×2 — cost 2 mineral + 1 gas — outcome PermanentPlayAreaEffect')
    expect(text).toContain('psionic_storm ×1 — cost 3 mineral + 2 gas — outcome JoinsCombatDeckAsStandard')
  })

  it("falls back to an opaque technologyDeckSizes count for a non-owner viewer's research order", () => {
    // Re-home the same ResearchFrame onto kerrigan's order; raynor (the viewer) can no longer
    // see kerrigan's technologyDeck by identity — the redacted wire form is an empty array.
    const base = sampleResearchView()
    const frame = findFrame(base, 'ResearchFrame')
    if (!frame) throw new Error('fixture has no ResearchFrame')
    const view: PlayerView = {
      ...base,
      state: {
        ...base.state,
        flow: { ...base.state.flow, stack: [{ ...frame, order: { ...frame.order, owner: 'kerrigan' } }, ...base.state.flow.stack.slice(1)] },
      },
    }
    const text = buildResearch(view, iteration5Catalog).join('\n')
    expect(text).toContain('technology deck: 0 card(s)')
    expect(text).not.toContain('purchasable technologies')
  })
})

describe('buildEventCards (eventcards.ts, new screen)', () => {
  it("lists the viewer's own revealed card by name and text", () => {
    const text = buildEventCards(sampleRegroupingView(), iteration5Catalog).join('\n')
    expect(text).toContain('your revealed cards:')
    expect(text).toContain('#30 Emergency Repairs')
    expect(text).toContain('Draw an event card.')
  })

  it("lists every player's InPlayArea cards, grouped by owner — public across players", () => {
    const text = buildEventCards(sampleRegroupingView(), iteration5Catalog).join('\n')
    expect(text).toContain('play-area cards (public):')
    expect(text).toContain('raynor:')
    expect(text).toContain('kerrigan:')
    expect(text).toContain('#40 Versatile Strategy')
    expect(text).toContain('#41 Sabotage')
  })

  it('drawn (unread) counts include the viewer\'s own entry as "you", never a card name', () => {
    const text = buildEventCards(sampleRegroupingView(), iteration5Catalog).join('\n')
    expect(text).toContain('drawn (unread):')
    expect(text).toContain('you: 1')
    expect(text).toContain('kerrigan: 2')
  })

  it('renders the event deck size', () => {
    const text = buildEventCards(sampleRegroupingView(), iteration5Catalog).join('\n')
    expect(text).toContain('event deck: 47')
  })

  // ui-browser#139: the top card's stage is public and tells the player a new stage was reached.
  it("renders the event deck's top stage when the view carries one", () => {
    const view = { ...sampleRegroupingView(), eventDeckTopStage: 'III' as const }
    expect(buildEventCards(view, iteration5Catalog).join('\n')).toContain('event deck: 47 (Stage III)')
    expect(buildBoard(view).join('\n')).toContain('event deck: 47 (Stage III) · conquest:')
  })

  // rulesEngine cf028d6 (Accelerated Progress split into a two-command reveal-then-resolve flow).
  // `DrawnForImmediateExecution` is a card the viewer has ALREADY drawn and must finish executing
  // before he may play or decline anything else, so it leads the screen.
  it('leads with a DrawnForImmediateExecution card, above the ordinary revealed ones', () => {
    const base = sampleRegroupingView()
    const view: PlayerView = {
      ...base,
      state: {
        ...base.state,
        eventCards: [
          ...base.state.eventCards,
          { key: 21, value: { id: 21, location: { '@kind': 'DrawnForImmediateExecution', player: 'raynor' } } },
        ],
      },
    }
    const lines = buildEventCards(view, iteration5Catalog)
    const text = lines.join('\n')
    expect(text).toContain('drawn for IMMEDIATE execution — resolve before anything else:')
    // `iteration5Catalog` has no def for 21, so this is the id-only fallback — the point of the
    // assertion is that the card renders in the new section at all.
    expect(text).toContain('event card #21')
    expect(lines.indexOf('drawn for IMMEDIATE execution — resolve before anything else:')).toBeLessThan(
      lines.indexOf('your revealed cards:'),
    )
  })

  // Defense-in-depth: the engine already strips another player's DrawnForImmediateExecution card
  // out of this viewer's `state.eventCards` (PlayerView.withoutHiddenEventCards), exactly as it
  // does for `Revealed`. If one ever leaks through, we must still not print its identity.
  it("never renders another player's DrawnForImmediateExecution card", () => {
    const base = sampleRegroupingView()
    const view: PlayerView = {
      ...base,
      state: {
        ...base.state,
        eventCards: [
          ...base.state.eventCards,
          { key: 21, value: { id: 21, location: { '@kind': 'DrawnForImmediateExecution', player: 'kerrigan' } } },
        ],
      },
    }
    const text = buildEventCards(view, iteration5Catalog).join('\n')
    expect(text).not.toContain('drawn for IMMEDIATE execution')
    expect(text).not.toContain('event card #21')
  })

  it("describes the viewer's active Strategy effect via EventCardDef.effects, not a hard-coded name", () => {
    const text = buildEventCards(sampleRegroupingView(), iteration5Catalog).join('\n')
    expect(text).toContain('active strategy effects:')
    expect(text).toContain('#40 Versatile Strategy: may execute 2 event card(s) per Regrouping phase')
  })

  it('REDACTION: a DrawnUnread card never renders by name, even if it stray-appears in state.eventCards', () => {
    // The real server drops every DrawnUnread entry from state.eventCards entirely (hidden
    // from everyone, including its own owner) — this defensively proves the screen can't leak
    // one by name even if it somehow showed up, since DrawnUnread isn't one of the location
    // kinds this screen ever reads from `eventCardsByLocationKind`.
    const base = sampleRegroupingView()
    const view: PlayerView = {
      ...base,
      state: {
        ...base.state,
        eventCards: [
          ...base.state.eventCards,
          { key: 99, value: { id: 99, location: { '@kind': 'DrawnUnread', player: 'raynor' } } },
        ],
      },
    }
    const text = buildEventCards(view, iteration5Catalog).join('\n')
    expect(text).not.toContain('#99')
    expect(text).not.toContain('event card #99')
  })

  it("REDACTION: another player's Revealed card is never named, even if it defensively appears in state.eventCards", () => {
    // The real server strips a non-owner's Revealed cards from state.eventCards entirely —
    // this proves the `.player === view.player` filter actually holds even if one leaked in.
    const base = sampleRegroupingView()
    const view: PlayerView = {
      ...base,
      state: {
        ...base.state,
        eventCards: [
          ...base.state.eventCards,
          { key: 98, value: { id: 98, location: { '@kind': 'Revealed', player: 'kerrigan' } } },
        ],
      },
    }
    const text = buildEventCards(view, iteration5Catalog).join('\n')
    expect(text).not.toContain('#98')
  })
})
