// Hand-written test fixture PlayerViews. These double as living documentation of the
// PlayerView/GameState shape (rulesEngine/docs/api-reference.md §7-8) — kept type-correct
// against src/core/model/view.ts so a shape change here breaks loudly.

import type { MapEntry } from '../model/ids.js'
import type {
  BaseEntity,
  BattleFrame,
  EventCardState,
  ExecutionFrame,
  GameState,
  NavigationRoute,
  Planet,
  Player,
  PlayerView,
  RedactedOrder,
  RegroupingFrame,
  ResearchFrame,
  ResourceCard,
  Skirmish,
  Transport,
  Unit,
} from '../model/view.js'

function entry<K, V>(key: K, value: V): MapEntry<K, V> {
  return { key, value }
}

/**
 * The Brood War fields a base-ruleset `Player` carries as empties. Spread into every fixture
 * player rather than repeated: these exist on the wire under both rulesets (the codec never omits
 * a field), but nothing in a base game ever populates them, so spelling them out per fixture would
 * be four lines of noise saying "still base game".
 */
const BASE_RULESET_PLAYER = {
  resourceTokens: [],
  chosenLeadershipCards: [],
  leadershipCardsInPlayArea: [],
  specialOrderPool: [],
  armedLeadershipCards: [],
} satisfies Pick<
  Player,
  | 'resourceTokens'
  | 'chosenLeadershipCards'
  | 'leadershipCardsInPlayArea'
  | 'specialOrderPool'
  | 'armedLeadershipCards'
>

/** The same, for `GameState`. */
const BASE_RULESET_STATE = {
  installations: [],
  guardTokens: [],
  conquestPointTokens: [],
  transportImmunity: [],
} satisfies Pick<GameState, 'installations' | 'guardTokens' | 'conquestPointTokens' | 'transportImmunity'>

/** The same, for `ExecutionFrame`. */
const BASE_RULESET_BATTLE = {
  guardTokenHealthBonus: [],
  heroBattleWideBonus: [],
  defensiveModuleUsed: false,
  triggeredCollateralDamage: [],
} satisfies Pick<
  BattleFrame,
  'guardTokenHealthBonus' | 'heroBattleWideBonus' | 'defensiveModuleUsed' | 'triggeredCollateralDamage'
>

/** The same, for `RegroupingFrame` — thirteen rosters/fields, every one of them a Brood War pause point. */
const BASE_RULESET_REGROUPING = {
  pendingLeadershipChoice: null,
  pendingResourceTokenChoices: [],
  pendingUndepleteChoices: [],
  pendingWarpGateRelocationChoices: [],
  pendingHeroPlacements: [],
  pendingFreeHeroResearch: [],
  pendingHeroRespawn: [],
  pendingCombatDeckSearch: [],
  pendingInstallationDecision: null,
  pendingFreeUnitPlacement: null,
  pendingPsiDisruptor: null,
  leadershipCardsRevealedThisPhase: [],
  pendingLeadershipCardResolutions: [],
} satisfies Omit<RegroupingFrame, '@kind' | 'step' | 'owesDiscard' | 'pendingStrategyChoices'>

/** The same, for `ExecutionFrame`. */
const BASE_RULESET_EXECUTION = {
  pendingOrderRevealReactions: [],
  starTreatedAsSpecial: false,
  rechargeDepletedThisPhase: [],
  maelstromBlockers: [],
} satisfies Omit<ExecutionFrame, '@kind' | 'current' | 'revealed'>

/** A unit standing in an area — the only location a base-ruleset unit can have. */
function unitAt(id: Unit['id'], planet: string, areaIndex: number): Unit {
  return {
    id,
    location: { '@kind': 'InArea', planet, areaIndex },
    mindControlledBy: null,
    heroFrom: null,
  }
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
    ...BASE_RULESET_PLAYER,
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
    ...BASE_RULESET_PLAYER,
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
    unitAt({ owner: 'raynor', type: 'terran_marine', index: 2 }, 'char', 0),
    unitAt({ owner: 'kerrigan', type: 'zerg_zergling', index: 1 }, 'char', 1),
    unitAt({ owner: 'kerrigan', type: 'zerg_zergling', index: 2 }, 'char', 1),
    unitAt({ owner: 'kerrigan', type: 'zerg_zergling', index: 3 }, 'char', 1),
  ]

  const bases: BaseEntity[] = [{ id: { owner: 'raynor', index: 0 }, planet: 'char', areaIndex: 0 }]

  const transports: Transport[] = [{ id: { owner: 'raynor', index: 0 }, route: 4 }]

  const resourceCards: ResourceCard[] = [
    { id: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }, owner: 'raynor' },
    { id: { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 1 }, owner: null },
    { id: { '@kind': 'AreaResourceCardId', planet: 'tarsonis', areaIndex: 0 }, owner: null },
  ]

  const executionFrame: ExecutionFrame = {
    '@kind': 'ExecutionFrame',
    current: 'raynor',
    revealed: null,
    ...BASE_RULESET_EXECUTION,
  }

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
    ...BASE_RULESET_STATE,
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
    // `drawnEventCardCounts` is populated "uniformly for every viewer including the holder
    // himself" (engine.view.PlayerView's own doc) — unlike `handSizes`, which omits the
    // viewer — so the viewer's own entry (raynor here) belongs in this fixture too.
    drawnEventCardCounts: [entry('raynor', 1), entry('kerrigan', 2)],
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
    e.key.type === 'terran_marine' && e.key.index === 2
      ? entry(e.key, unitAt(e.key, 'char', 1))
      : e,
  )
  unitEntries.push(
    entry(
      { owner: 'raynor', type: 'terran_firebat', index: 1 },
      unitAt({ owner: 'raynor', type: 'terran_firebat', index: 1 }, 'char', 1),
    ),
    entry(
      { owner: 'raynor', type: 'terran_ghost', index: 1 },
      unitAt({ owner: 'raynor', type: 'terran_ghost', index: 1 }, 'char', 1),
    ),
    entry(
      { owner: 'kerrigan', type: 'zerg_hydralisk', index: 2 },
      unitAt({ owner: 'kerrigan', type: 'zerg_hydralisk', index: 2 }, 'char', 1),
    ),
  )

  const skirmishes: Skirmish[] = [
    {
      attackerUnit: { owner: 'raynor', type: 'terran_marine', index: 2 },
      defenderUnit: { owner: 'kerrigan', type: 'zerg_zergling', index: 1 },
      supportingUnits: [{ owner: 'raynor', type: 'terran_ghost', index: 1 }],
      attackerCards: { standard: 47, reinforcement: null, standardFromDeck: false, faceUp: false },
      defenderCards: { standard: null, reinforcement: null, standardFromDeck: false, faceUp: false },
      splashTriggeredBy: [],
      cardsRevealed: false,
      revealedFinalHealth: [],
    },
    {
      attackerUnit: { owner: 'raynor', type: 'terran_firebat', index: 1 },
      defenderUnit: { owner: 'kerrigan', type: 'zerg_hydralisk', index: 2 },
      supportingUnits: [],
      attackerCards: { standard: 12, reinforcement: null, standardFromDeck: true, faceUp: false },
      defenderCards: { standard: null, reinforcement: null, standardFromDeck: false, faceUp: false },
      splashTriggeredBy: ['ATTACKER'],
      cardsRevealed: false,
      revealedFinalHealth: [],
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
    ...BASE_RULESET_BATTLE,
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

/**
 * `sampleMidGameView` with a Regrouping Step 8 (`PLAY_EVENT_CARDS`) view: raynor (the
 * viewer) has one revealed event card (#30, this Step 8's decision set) and a play-area
 * Strategy card (#40); kerrigan has an unrelated play-area card (#41); kerrigan owes a
 * pre-Step-1 strategy choice (`pendingStrategyChoices`). Exercises `eventcards.ts`'s
 * public/private split and the `RegroupingPhaseBegan`-adjacent screen text.
 */
export function sampleRegroupingView(): PlayerView {
  const base = sampleMidGameView()

  const regroupingFrame: RegroupingFrame = {
    '@kind': 'RegroupingFrame',
    step: 'PLAY_EVENT_CARDS',
    owesDiscard: [],
    pendingStrategyChoices: ['kerrigan'],
    ...BASE_RULESET_REGROUPING,
  }

  const eventCards: MapEntry<number, EventCardState>[] = [
    ...base.state.eventCards,
    { key: 30, value: { id: 30, location: { '@kind': 'Revealed', player: 'raynor' } } },
    { key: 40, value: { id: 40, location: { '@kind': 'InPlayArea', player: 'raynor' } } },
    { key: 41, value: { id: 41, location: { '@kind': 'InPlayArea', player: 'kerrigan' } } },
  ]

  return {
    ...base,
    state: {
      ...base.state,
      eventCards,
      flow: { ...base.state.flow, stack: [regroupingFrame] },
    },
  }
}

/**
 * `sampleMidGameView` with a `ResearchFrame` opened for raynor (the viewer) on `char`, a
 * special order at the `TECHNOLOGY` step, one technology already purchased into the combat
 * deck this order (`purchasedCombatDeckCards`), and a two-name technology deck to exercise
 * `research.ts`'s grouped purchasable-technologies listing.
 */
export function sampleResearchView(): PlayerView {
  const base = sampleMidGameView()

  const researchFrame: ResearchFrame = {
    '@kind': 'ResearchFrame',
    order: { owner: 'raynor', type: 'RESEARCH', special: true, index: 0 },
    planet: 'char',
    step: 'TECHNOLOGY',
    purchasedCombatDeckCards: [8],
  }

  const raynorEntry = base.state.players.find((e) => e.key === 'raynor')!
  const raynor: Player = { ...raynorEntry.value, technologyDeck: [101, 102, 110] }
  const players = base.state.players.map((e) => (e.key === 'raynor' ? { ...e, value: raynor } : e))

  return {
    ...base,
    state: {
      ...base.state,
      players,
      // The ResearchFrame nests inside the ExecutionFrame the same way a BuildFrame would.
      flow: { ...base.state.flow, stack: [researchFrame, ...base.state.flow.stack] },
    },
    technologyDeckSizes: [entry('raynor', 3), entry('kerrigan', 0)],
  }
}
