// Hand-written test fixture PlayerViews. These double as living documentation of the
// PlayerView/GameState shape (rulesEngine/docs/api-reference.md §7-8) — kept type-correct
// against src/core/model/view.ts so a shape change here breaks loudly.

import type { MapEntry } from '../model/ids.js'
import type {
  BaseEntity,
  BattleFrame,
  ExecutionFrame,
  GameState,
  NavigationRoute,
  Planet,
  Player,
  PlayerView,
  RedactedOrder,
  ResourceCard,
  Skirmish,
  Transport,
  Unit,
} from '../model/view.js'

function entry<K, V>(key: K, value: V): MapEntry<K, V> {
  return { key, value }
}

/**
 * A small 2-player (raynor/kerrigan) mid-game state: 3 placed planets (`char`, `tarsonis`,
 * `aiur`), a normal route and a z-axis route, units/bases/orders/resource cards on `char`,
 * a small viewer (raynor) hand. Phase is EXECUTION (raynor's turn, nothing revealed yet).
 */
export function sampleMidGameView(): PlayerView {
  const raynor: Player = {
    id: 'raynor',
    faction: 'RAYNOR',
    conquestPoints: 5,
    workerPool: {
      available: 3,
      unavailable: 2,
      working: [entry({ '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, 2)],
    },
    buildingLevels: [entry('FIRST', 1)],
    moduleCounts: [entry('SUPPLY', 1)],
    combatCardDrawPile: [10, 11],
    hand: [8, 15],
    discardPile: [5],
    technologyDeck: [],
    playAreaTechnologies: [],
    eliminated: false,
  }

  const kerrigan: Player = {
    id: 'kerrigan',
    faction: 'KERRIGAN',
    conquestPoints: 3,
    workerPool: { available: 5, unavailable: 0, working: [] },
    buildingLevels: [entry('FIRST', 1)],
    moduleCounts: [],
    // Redacted: another viewer's hidden hand/deck arrive emptied (sizes live on handSizes/
    // drawnEventCardCounts instead) — never populate these for a non-owner in a fixture.
    combatCardDrawPile: [],
    hand: [],
    discardPile: [3],
    technologyDeck: [],
    playAreaTechnologies: [],
    eliminated: false,
  }

  const planets: Planet[] = [
    { id: 'char', inPlayerHand: null, depletion: ['NONE', 'PARTIALLY_DEPLETED', 'NONE'] },
    { id: 'tarsonis', inPlayerHand: null, depletion: ['NONE', 'FULLY_DEPLETED'] },
    { id: 'aiur', inPlayerHand: null, depletion: ['NONE', 'NONE'] },
  ]

  const routes: NavigationRoute[] = [
    { '@kind': 'NormalRoute', id: 4, a: { planet: 'char', side: 'EAST' }, b: { planet: 'tarsonis', side: 'WEST' } },
    {
      '@kind': 'ZAxisRoute',
      id: 9,
      majorEnd: { planet: 'char', side: 'NORTH' },
      minorEnd: { planet: 'aiur', side: 'SOUTH' },
    },
  ]

  const units: Unit[] = [
    { id: { type: 'terran_marine', index: 2 }, controller: 'raynor', planet: 'char', areaIndex: 0 },
    { id: { type: 'zerg_zergling', index: 1 }, controller: 'kerrigan', planet: 'char', areaIndex: 1 },
    { id: { type: 'zerg_zergling', index: 2 }, controller: 'kerrigan', planet: 'char', areaIndex: 1 },
    { id: { type: 'zerg_zergling', index: 3 }, controller: 'kerrigan', planet: 'char', areaIndex: 1 },
  ]

  const bases: BaseEntity[] = [{ id: { owner: 'raynor', index: 0 }, planet: 'char', areaIndex: 0 }]

  const transports: Transport[] = [{ id: { owner: 'raynor', index: 0 }, route: 4 }]

  const resourceCards: ResourceCard[] = [
    { id: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, owner: 'raynor' },
    { id: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 1 }, owner: null },
    { id: { '@kind': 'AreaResourceCardId', planet: 'tarsonis', areaIndex: 0 }, owner: null },
  ]

  const executionFrame: ExecutionFrame = { '@kind': 'ExecutionFrame', current: 'raynor', revealed: null }

  const state: GameState = {
    flow: { round: 2, firstPlayer: 'raynor', turnOrder: ['raynor', 'kerrigan'], stack: [executionFrame] },
    rng: null,
    ruleset: { broodWar: false, variants: [] },
    players: [entry<string, Player>('raynor', raynor), entry<string, Player>('kerrigan', kerrigan)],
    planets: planets.map((p) => entry(p.id, p)),
    routes: routes.map((r) => entry(r.id, r)),
    units: units.map((u) => entry(u.id, u)),
    orders: [],
    orderStacks: [],
    bases: bases.map((b) => entry(b.id, b)),
    transports: transports.map((t) => entry(t.id, t)),
    resourceCards: resourceCards.map((c) => entry(c.id, c)),
    eventCards: [
      { key: 5, value: { id: 5, location: { '@kind': 'InPlayArea', player: 'raynor' } } },
      { key: 12, value: { id: 12, location: { '@kind': 'Discarded' } } },
      { key: 20, value: { id: 20, location: { '@kind': 'InCommonPlayArea' } } },
    ],
    eventDeck: [],
  }

  const charOrders: RedactedOrder[] = [{ owner: 'raynor' }, { owner: 'kerrigan' }, { owner: 'raynor' }]

  return {
    player: 'raynor',
    state,
    orderStacks: [entry('char', charOrders)],
    drawnEventCardCounts: [entry('kerrigan', 2)],
    handSizes: [entry('kerrigan', 3)],
    combatCardDrawPileSizes: [entry('raynor', 5), entry('kerrigan', 4)],
    technologyDeckSizes: [entry('raynor', 0), entry('kerrigan', 0)],
    eventDeckSize: 47,
  }
}

/**
 * `sampleMidGameView` with a `BattleFrame` opened on `char`/area 1: raynor (attacker) vs
 * kerrigan (defender), two skirmishes, one support unit, and a mix of card placements —
 * raynor's own placed card, raynor's own from-deck placement, and kerrigan's (hidden)
 * placements — to exercise the redaction rendering rules. Viewer is the attacker (raynor).
 */
export function sampleBattleView(): PlayerView {
  const base = sampleMidGameView()

  const unitEntries = base.state.units.map((e) =>
    e.key.type === 'terran_marine' && e.key.index === 2 ? entry(e.key, { ...e.value, areaIndex: 1 }) : e,
  )
  unitEntries.push(
    entry(
      { type: 'terran_firebat', index: 1 },
      { id: { type: 'terran_firebat', index: 1 }, controller: 'raynor', planet: 'char', areaIndex: 1 },
    ),
    entry(
      { type: 'terran_ghost', index: 1 },
      { id: { type: 'terran_ghost', index: 1 }, controller: 'raynor', planet: 'char', areaIndex: 1 },
    ),
    entry(
      { type: 'zerg_hydralisk', index: 2 },
      { id: { type: 'zerg_hydralisk', index: 2 }, controller: 'kerrigan', planet: 'char', areaIndex: 1 },
    ),
  )

  const skirmishes: Skirmish[] = [
    {
      attackerUnit: { type: 'terran_marine', index: 2 },
      defenderUnit: { type: 'zerg_zergling', index: 1 },
      supportingUnits: [{ type: 'terran_ghost', index: 1 }],
      attackerCards: { standard: 47, reinforcement: null, standardFromDeck: false },
      defenderCards: { standard: null, reinforcement: null, standardFromDeck: false },
      splashTriggeredBy: [],
    },
    {
      attackerUnit: { type: 'terran_firebat', index: 1 },
      defenderUnit: { type: 'zerg_hydralisk', index: 2 },
      supportingUnits: [],
      attackerCards: { standard: 12, reinforcement: null, standardFromDeck: true },
      defenderCards: { standard: null, reinforcement: null, standardFromDeck: false },
      splashTriggeredBy: ['ATTACKER'],
    },
  ]

  const battleFrame: BattleFrame = {
    '@kind': 'BattleFrame',
    step: 'PLACE_COMBAT_CARDS',
    awaiting: 'DEFENDER',
    order: { owner: 'raynor', type: 'MOBILIZE', special: false, index: 0 },
    planet: 'char',
    areaIndex: 1,
    attacker: 'raynor',
    defender: 'kerrigan',
    skirmishes,
    pending: null,
    battleWideDetector: [],
    triggeredSplash: [{ '@kind': 'CardTriggered', side: 'ATTACKER', card: 12 }],
    battleWideBonus: [],
    mustPlayCardsFirstFaceUp: null,
    pendingAdaptiveDraw: null,
  }

  return {
    ...base,
    state: {
      ...base.state,
      units: unitEntries,
      // `flow.stack`'s head is the frame currently being resolved (rulesEngine/docs/
      // api-reference.md §8.2) — the nested BattleFrame goes at the FRONT, ahead of the
      // ExecutionFrame it's opened inside of, not appended after it.
      flow: { ...base.state.flow, stack: [battleFrame, ...base.state.flow.stack] },
    },
  }
}
