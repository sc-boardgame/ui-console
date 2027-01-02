// PlayerView + the embedded redacted GameState, typed to the depth the console renders
// (rulesEngine/docs/api-reference.md §7–8). Wire PMaps arrive as `{key, value}[]` arrays.

import type {
  AreaResourceCardId,
  BaseId,
  CardId,
  ConquestPointTokenId,
  EventCardId,
  GuardTokenId,
  InstallationDefId,
  InstallationId,
  LeadershipCardId,
  MapEntry,
  OrderId,
  PlanetId,
  PlayerId,
  ResourceCardId,
  RouteEndpoint,
  RouteId,
  TransportId,
  UnitId,
} from './ids.js'
import type { LeadershipCardResolution } from './commands.js'
import type {
  BattleSide,
  BattleStep,
  BuildStep,
  BuildingType,
  Depletion,
  Faction,
  ModuleType,
  OrderType,
  Phase,
  RegroupingStep,
  ResearchStep,
  ResourceType,
  ScenarioGoal,
  ScenarioItem,
  SetupStep,
  Stage,
  Tiebreaker,
  VictoryKind,
} from './enums.js'

export interface Ruleset {
  broodWar: boolean
  variants: string[]
}

export interface GameStatus {
  round: number
  phase: Phase
  currentPlayer: PlayerId | null
  /** The game's time limit ended it. */
  timeUp?: boolean
}

export interface Meta {
  gameId: string
  players: PlayerId[]
  ruleset: Ruleset
}

// ── Flow & frames ────────────────────────────────────────────────────────────

export interface PendingBaseDecision {
  player: PlayerId
  planet: PlanetId
}

/**
 * `engine.state.PendingLeadershipChoice` (BW3.3, `LEAD-BW-020`) — the open simultaneous secret
 * choice. **Redacted per viewer:** `committed` and `resolutions` carry ONLY your own entry until
 * the whole roster has committed, so a non-empty `awaiting` plus a one-entry `committed` does not
 * mean you are the only one who has chosen — it means you cannot see who else has. Read
 * `awaiting` for who is still owed, never `committed.length`.
 */
export interface PendingLeadershipChoice {
  stage: Stage
  committed: MapEntry<PlayerId, LeadershipCardId>[]
  awaiting: PlayerId[]
  /**
   * BW11 (Subtle Planning): players who used `UseSubtlePlanning` and choose in a second roster
   * once `awaiting` empties — a second `LeadershipChoiceOpened` re-opens it for them alone.
   */
  deferred: PlayerId[]
  resolutions: MapEntry<PlayerId, LeadershipCardResolution>[]
}

/** `engine.state.Frame.PendingInstallationDecision` (BW4.4) — a mandatory installation placement. */
export interface PendingInstallationDecision {
  player: PlayerId
  installation: InstallationDefId
}

/** Where a scenario item is (`engine.state.ScenarioItemPlace`): under a unit, or in an area. */
export type ScenarioItemPlace =
  | { '@kind': 'CarriedBy'; unit: UnitId }
  | { '@kind': 'InArea'; planet: PlanetId; areaIndex: number }

/** `engine.catalog.ScenarioForce`: what a scenario puts on one planet. `hero` is the last of `units`. */
export interface ScenarioForce {
  planet: PlanetId
  base: boolean
  units: string[]
  hero: LeadershipCardId | null
  transport: boolean
  installation: string | null
  item: ScenarioItem | null
}

export interface PendingStartingForce {
  player: PlayerId
  force: ScenarioForce
  workers: number
}

export interface SetupFrame {
  '@kind': 'SetupFrame'
  step: SetupStep
  pendingBaseDecision: PendingBaseDecision | null
  pendingZAxisRoutePlacement: PlayerId[]
  /** Brood War: the Stage I choice at `CHOOSE_STAGE_I_LEADERSHIP_CARDS`. */
  pendingLeadershipChoice: PendingLeadershipChoice | null
  /** Brood War: an installation a just-resolved Leadership card owes the board. */
  pendingInstallationDecision: PendingInstallationDecision | null
  /** Scenarios (BW14): the forces still to be placed, the first of them now. */
  pendingStartingForces?: PendingStartingForce[]
  /** Option `AI_FACTIONS_LAST`: who chooses a faction after everybody else. */
  choosingFactionLast?: PlayerId[]
}

export interface PlanningFrame {
  '@kind': 'PlanningFrame'
  pending: PlayerId[]
  /** M11.6: seating-order roster of players holding an active Preemptive Action card at
   *  Planning-Phase open. */
  pendingPreemptiveActionChoices: PlayerId[]
  /** M11.6: mirror-image roster, populated once `pending` empties (the round's last ordinary
   *  order placement) — players holding an active Unexpected Action card. */
  pendingUnexpectedActionChoices: PlayerId[]
  /** Brood War (`DEF-BW-050`): who has already spent their one Defend order this Planning Phase. */
  usedDefendOrderThisPhase: PlayerId[]
  /** Brood War (BW10.13, Khala Devotee): populated once `pendingUnexpectedActionChoices` drains —
   *  players still owing the optional end-of-Planning order-stack rotation. `ExecutionPhaseBegan`
   *  waits until it is empty. */
  pendingOrderStackRotationChoices: PlayerId[]
  /** Brood War (BW11, The Will Of The Conclave): players whose `pending` entries were doubled into
   *  adjacent pairs; the second of each pair may be skipped with `DeclineBonusOrderPlacement`. */
  doubleOrderPlacers: PlayerId[]
}

export interface ExecutionFrame {
  '@kind': 'ExecutionFrame'
  current: PlayerId
  revealed: OrderId | null
  /**
   * Brood War (Decision D12): players still owed a reaction to the order just revealed. While this
   * is non-empty every other command is refused with `OrderRevealReactionPending`, so a client
   * that ignores it will look stuck — check it before offering anything else.
   */
  pendingOrderRevealReactions: PlayerId[]
  /** Brood War (D13): the executing Star order chose to resolve as special. */
  starTreatedAsSpecial: boolean
  /** Brood War (`KEY-BW-270`): cards already spent this Execution Phase, for Recharge's benefit. */
  rechargeDepletedThisPhase: CardId[]
  /** Brood War (BW9.14, Decision D8): who blocked this Mobilize order with Maelstrom. */
  maelstromBlockers: PlayerId[]
}

export interface BuildFrame {
  '@kind': 'BuildFrame'
  step: BuildStep
  order: OrderId
  planet: PlanetId
  unitsBuilt: number
  baseBuilt: boolean
  buildingPurchased: boolean
  modulePurchased: boolean
  /** M10.4 (`SPO-BG-060`): whether this special order's one-resource discount was already
   *  claimed — always `false` for an ordinary (non-special) order. */
  specialDiscountUsed: boolean
  /** Brood War: units built this order, for the per-order limits the new cards impose. */
  builtThisOrder: UnitId[]
  /** Brood War (BW10.11, Make Do With Little): this order's one free worker/transport is spent. */
  freeBuildUsed: boolean
  /** Workers and transports built this order. Absent from an engine older than `EXEC-BG-055`. */
  workersAndTransportsBuilt?: number
}

/**
 * A Research order's own sub-frame (M10.2, opened by a Research `Order` the same way a `BuildFrame`
 * opens for a Build order) — `engine.state.Frame.ResearchFrame`. `step` starts at `COMBAT_CARDS`;
 * `purchasedCombatDeckCards` (only populated for a special order) is the `CardId`s a technology
 * purchase this order routed to the Combat deck, read by `ChooseSpecialResearchCapability`'s own
 * `TECH_CARD_TO_HAND` option.
 */
export interface ResearchFrame {
  '@kind': 'ResearchFrame'
  order: OrderId
  planet: PlanetId
  step: ResearchStep
  purchasedCombatDeckCards: CardId[]
  /** Desperate Alliance: whether this order has brought back a Bunker already. */
  bunkerRepaired?: boolean
}

/**
 * `recallUsed` (M9.5, `KEY-BG-130`): whether `Command.UseRecall` has already fired this
 * Mobilize order — Recall is usable at most once per order (`engine.state.Frame.MobilizeFrame`).
 */
export interface MobilizeFrame {
  '@kind': 'MobilizeFrame'
  order: OrderId
  planet: PlanetId
  recallUsed: boolean
  /** Brood War (BW7.2): the Assist module's once-per-order use. */
  assistModuleUsedThisOrder: boolean
  /** Brood War (BW7.3): transports already committed to the Offensive module's override. */
  offensiveModuleTransportsUsedThisOrder: TransportId[]
}

/**
 * `engine.state.Frame.RegroupingFrame` — given a real shape in iteration 5 (was previously an
 * index-signature escape hatch, `{ step?: RegroupingStep; [field: string]: unknown }`, that hid
 * `owesDiscard`/`pendingStrategyChoices` behind `unknown` reads). `pendingStrategyChoices` (M11.2):
 * seating-order roster of players holding an Industrial/Progressive/Specialized Strategy card,
 * computed once at Regrouping-Phase-open.
 */
export interface RegroupingFrame {
  '@kind': 'RegroupingFrame'
  step: RegroupingStep
  owesDiscard: PlayerId[]
  pendingStrategyChoices: PlayerId[]
  // ── Brood War rosters. Each is a set of players still owed a specific choice; the engine will
  // not advance the step until every one of them is drained, so a client that renders none of
  // these cannot explain why Regrouping has stopped.
  /** The Stage II/III choice at `CHOOSE_LEADERSHIP_CARDS`. */
  pendingLeadershipChoice: PendingLeadershipChoice | null
  /** Endless Hunger / Orbital Platform: how many resource tokens to take (`RES-BW-105`). */
  pendingResourceTokenChoices: PlayerId[]
  /** Riches Of Aiur: which area cards to un-deplete. */
  pendingUndepleteChoices: PlayerId[]
  /** Warp Gate: the end-of-phase relocation. */
  pendingWarpGateRelocationChoices: PlayerId[]
  /** A revealed Stage II hero card owes a figure on the board (`HERO-BW-020`). */
  pendingHeroPlacements: PlayerId[]
  /** Sarah Kerrigan: the free research offer. */
  pendingFreeHeroResearch: PlayerId[]
  /** Torrasque: the end-of-phase respawn offer (`HERO-BW-030`). */
  pendingHeroRespawn: PlayerId[]
  /** The Norad II: the mandatory Combat-deck search. While you are on this roster your OWN
   *  `combatCardDrawPile` is un-redacted in your view — the one time it is readable. */
  pendingCombatDeckSearch: PlayerId[]
  /** An installation a just-resolved Leadership card owes the board. */
  pendingInstallationDecision: PendingInstallationDecision | null
  // ── Stage III Leadership cards (BW11). All four gate Step 5 -> Step 6. ──
  /** Scorched Earth Policy: free units still to place (`PlaceFreeLeadershipUnit`). */
  pendingFreeUnitPlacement: PendingFreeUnitPlacement | null
  /** Psi-Disruptor: the planet choice, then the opponents' retreat queue. */
  pendingPsiDisruptor: PendingPsiDisruptor | null
  /** Who may execute one more Event card, after taking Versatile Strategy with Informant. Absent from a server on an older engine. */
  extraEventCardExecution?: PlayerId | null
  /** Every Leadership card revealed at this Regrouping phase's Step 5. */
  leadershipCardsRevealedThisPhase: LeadershipCardId[]
  /** Players owing a post-reveal Stage III choice (`UseReturnToAiur` / `UseUltimateSacrifice`). */
  pendingLeadershipCardResolutions: PlayerId[]
}

/** `engine.state.Frame.PendingFreeUnitPlacement` (BW11, Scorched Earth Policy). */
export interface PendingFreeUnitPlacement {
  player: PlayerId
  card: LeadershipCardId
  remaining: number
}

/** `engine.state.Frame.PendingPsiDisruptor` (BW11) — a sealed pair, `@kind`-tagged on the wire. */
export type PendingPsiDisruptor =
  | { '@kind': 'ChoosingPlanet'; player: PlayerId; card: LeadershipCardId }
  | {
      '@kind': 'Retreating'
      player: PlayerId
      card: LeadershipCardId
      planet: PlanetId
      /** Opponents still to retreat, head first, in seating order from the first player. */
      retreatQueue: PlayerId[]
    }

/**
 * `engine.state.Skirmish.CardPlacement`. `faceUp`: whether *this side's own placement in this
 * skirmish* was forced face-up at placement time — Advanced Reconnaissance's whole-battle grant
 * or Parasite's own per-skirmish one. A persisted fact set the moment the placement event carries
 * it, not a derived "has this card since been revealed" flag: resolution reveals cards through a
 * different mechanism entirely and never sets this. (Compare `BattleFrame.mustPlayCardsFirstFaceUp`,
 * which names the *battle-wide* forced side rather than recording it per placement.)
 */
export interface CardPlacement {
  standard: CardId | null
  reinforcement: CardId | null
  standardFromDeck: boolean
  faceUp: boolean
}

/**
 * `splashTriggeredBy` (M9.7, `KEY-BG-150`/`KEY-BG-220`): which sides destroyed (or attempted,
 * via a declined/withdrawn Cloaking check) at least one opposing unit in this skirmish's own
 * Destroy Units step — `engine.state.Skirmish.splashTriggeredBy`.
 */
export interface Skirmish {
  attackerUnit: UnitId
  defenderUnit: UnitId
  supportingUnits: UnitId[]
  attackerCards: CardPlacement
  defenderCards: CardPlacement
  splashTriggeredBy: BattleSide[]
  /**
   * Brood War / Step 7 pipeline refactor: whether this skirmish's cards are face-up. Replaces the
   * client-side inference "the pending `SkirmishResolution` names this index and is awaiting a
   * target choice", which was only ever a proxy and went wrong the moment a revealed skirmish
   * parked on a non-target-choice barrier (engine `a3ffeea`). Read this flag, never re-derive it.
   */
  cardsRevealed: boolean
  /**
   * BW11 (Heroic Strategy, `BTL-BG-180`): each side's front-line final health as revealed, folded
   * from `SkirmishCardsRevealed`; empty before the reveal. Public once cards are revealed.
   */
  revealedFinalHealth: MapEntry<BattleSide, number>[]
  /** Its counterpart, each side's final attack. Absent from a server on an older engine. */
  revealedFinalAttack?: MapEntry<BattleSide, number>[]
  /** The sides whose reinforcement card stays in effect. Absent from a server on an older engine. */
  eligibleReinforcements?: BattleSide[]
}

/**
 * `engine.state.PendingBattleDecision`'s four wire variants (`@kind`-tagged), consolidating what
 * M8.5 through M9.4 shipped as five separate `Frame.BattleFrame` fields into one
 * `Optional<PendingBattleDecision>` (see the engine's own M9 "Standalone fixes" for the
 * consolidation's history). Only one is ever open at a time.
 */
export interface PendingSkirmishResolution {
  '@kind': 'SkirmishResolution'
  skirmishIndex: number
  /** `KEY-BG-050` (M9.3): sides whose canceled standard card still needs a replacement. */
  awaitingCancelReplacement: BattleSide[]
  /** `GVF-BG-040` (M8.5): sides that still owe `Command.ChooseSkirmishTarget`. */
  awaitingTargetChoice: BattleSide[]
  /** `KEY-BG-020` (M9.4): per side, the cloaked-and-undetected unit up for withdrawal. */
  awaitingCloakWithdrawal: MapEntry<BattleSide, UnitId>[]
  /** `BTL-BG-210` (M9.3): the side whose Spawn-Broodling-style ability owes a forced casualty from the opponent. */
  /**
   * Brood War / Step 7 pipeline refactor (engine `315ff9c`): **replaces**
   * `awaitingEndOfDestroyChoice`. All of Step 7's ability pauses now park in one slot rather than
   * one boolean-ish field per keyword, so a client reads `kind` to know which choice is owed.
   * `abilityIndex` disambiguates when the same side has more than one instance of the keyword.
   */
  awaitingAbilityChoice: AbilityPause | null
  /** Brood War (`KEY-BW-270`): which side is being offered a Recharge. Its own slot, because a
   *  Recharge offer clears any ability pause rather than nesting inside one. */
  awaitingRechargeChoice: BattleSide | null
  /** The card ability a pending withdrawal interrupts. Absent from a server on an older engine. */
  withdrawalAbility?: AbilityPause | null
}

/** Which Step 7 keyword parked the skirmish (`engine.state.PendingBattleDecision.AbilityPause`). */
export interface AbilityPause {
  kind: string
  side: BattleSide
  abilityIndex: number
}

export interface PendingRetreat {
  '@kind': 'Retreat'
  side: BattleSide
  requiredCount: number
}

/** Step 9 (`BTL-BG-260`): `side` picks which of their units over the area's limit are destroyed. */
export interface PendingExcessUnitLoss {
  '@kind': 'ExcessUnitLoss'
  side: BattleSide
  requiredCount: number
}

/** Step 2 (`BTL-BG-030`, Leg Enhancements and others): the opponent of `abilityOwner` still has to
 *  pick which of their units is destroyed. `heroSource` is set when a hero's ability asks for it. */
export interface PendingStartOfBattleForcedDestroy {
  '@kind': 'StartOfBattleForcedDestroy'
  abilityOwner: BattleSide
  heroSource: UnitId | null
}

/** Step 9 (`INST-BW-050`, Infest Command Center): `holder` may still swap in their installation. */
export interface PendingInstallationSwapOffer {
  '@kind': 'InstallationSwapOffer'
  holder: BattleSide
}

export type PendingBattleDecision =
  | PendingSkirmishResolution
  | PendingRetreat
  | PendingExcessUnitLoss
  | PendingStartOfBattleForcedDestroy
  | PendingInstallationSwapOffer

/**
 * `engine.state.TriggeredSplash`'s two wire variants (`@kind`-tagged): a triggered `Ability.
 * Splash` card (`CardTriggered`, looked up by id at resolution time) or Nuke's own cardless
 * extra-casualty obligation (`ExtraCasualty`), M9.7's `KEY-BG-140`/`170`.
 */
export type TriggeredSplash =
  | { '@kind': 'CardTriggered'; side: BattleSide; card: CardId; owner?: PlayerId }
  | { '@kind': 'ExtraCasualty'; side: BattleSide }

/**
 * `engine.state.AdaptiveStrategyDraw` (M11.2): the two Combat-card candidates
 * `Command.UseAdaptiveStrategy` drew, awaiting `Command.ChooseAdaptiveStrategyCard` to name which
 * is actually played in the skirmish at `skirmishIndex`.
 */
export interface AdaptiveStrategyDraw {
  side: BattleSide
  skirmishIndex: number
  candidateA: CardId
  candidateB: CardId
}

/**
 * `pending` (M9, consolidated): the one player decision this battle is genuinely paused on, if
 * any — see {@link PendingBattleDecision}. `battleWideDetector` (M9.5, `BTL-BG-030`): sides that
 * have triggered a whole-battle Detector grant (Observers/Scanner Sweep), persisting across
 * skirmishes unlike a Combat card's own skirmish-scoped grant. `triggeredSplash` (M9.7): every
 * splash-damage casualty obligation accumulated so far this battle, from trigger (Steps 4-7)
 * until Step 8 resolves it. `battleWideBonus` (M11.1): per-side whole-battle bonuses granted by an
 * Event card (Advanced Reconnaissance et al.) — the value is `Ability.GrantsBattleWideBonus`,
 * catalog-internal and left `unknown` here (render defensively; no exported-JSON confirmation of a
 * narrower shape). `mustPlayCardsFirstFaceUp` (M11.1): the side an Event card has constrained to
 * reveal combat cards face-up first, if any. `pendingAdaptiveDraw` (M11.2): starts `null`; set only
 * once a player uses Adaptive Strategy during Step 6, awaiting `ChooseAdaptiveStrategyCard`.
 */
export interface BattleFrame {
  '@kind': 'BattleFrame'
  step: BattleStep
  awaiting: BattleSide | null
  order: OrderId
  planet: PlanetId
  areaIndex: number
  attacker: PlayerId
  defender: PlayerId
  skirmishes: Skirmish[]
  pending: PendingBattleDecision | null
  battleWideDetector: BattleSide[]
  triggeredSplash: TriggeredSplash[]
  battleWideBonus: MapEntry<BattleSide, unknown>[]
  /** Brood War (BW6): sides that have already spent a guard token for the health bonus. */
  guardTokenHealthBonus: BattleSide[]
  /** Brood War (BW10.4): a hero's own battle-wide bonus, tracked apart from the card-granted one. */
  heroBattleWideBonus: MapEntry<BattleSide, unknown>[]
  mustPlayCardsFirstFaceUp: BattleSide | null
  pendingAdaptiveDraw: AdaptiveStrategyDraw | null
  /** Brood War (BW7.1): the Defensive module's once-per-battle swap has been used. */
  defensiveModuleUsed: boolean
  /**
   * Brood War (`KEY-BW-240`, engine 42a5e5d): Collateral Damage triggers recorded as skirmishes
   * resolve; settled (attacker's first) once every skirmish has resolved, before Step 8 opens.
   */
  triggeredCollateralDamage: TriggeredCollateralDamage[]
  /** Every unit destroyed so far this battle, and why. Absent from a server on an older engine. */
  losses?: MapEntry<UnitId, UnitLossCause>[]
}

/** `engine.state.UnitLossCause`: why a unit was destroyed. {@link lossReason} puts it into words. */
export type UnitLossCause =
  | {
      '@kind': 'SkirmishHit'
      skirmishIndex: number
      by: UnitId
      attack: number
      health: number
      /** The front-line unit `by` couldn't attack, when a supporting unit died in its place. */
      insteadOf: UnitId | null
    }
  | { '@kind': 'SplashDamage'; by: PlayerId; card: CardId | null }
  | { '@kind': 'CardEffect'; by: PlayerId; card: CardId | null; unit: UnitId | null }
  | { '@kind': 'CouldNotLeave'; obstacle: 'NO_AREA' | 'AREA_FULL' | 'AREA_RESTRICTED' }
  | { '@kind': 'OverUnitLimit' }
  | { '@kind': 'GivenUp'; forNewUnits: boolean }

/** `engine.state.TriggeredCollateralDamage`: one triggered grant; `side`'s controller chooses. */
export interface TriggeredCollateralDamage {
  skirmishIndex: number
  side: BattleSide
}

/**
 * `engine.state.Frame.DefendFrame` (BW6) — the Defend order's own Move Units sub-step, pushed by
 * `UseDefendOrder` during the PLANNING phase, or (BW11, Fortified Position) by `PlayEventCard`
 * above the `RegroupingFrame` at Step 8. Note the phases: this is the only sub-frame that opens
 * outside Execution, and a client that assumes "a sub-frame means we're executing an order" will
 * mislabel it.
 */
export interface DefendFrame {
  '@kind': 'DefendFrame'
  /**
   * Whose Defend order it is (BW11). On the Planning path it always equals the enclosing
   * `PlanningFrame.pending[0]`; under Regrouping nothing else on the stack names him.
   */
  player: PlayerId
  planet: PlanetId
  areaIndex: number
  movedThisOrder: UnitId[]
}

/** `engine.state.Frame.HeroRetaliationFrame` (BW10.5, Gantrithor) — the dying hero's parting shot. */
export interface HeroRetaliationFrame {
  '@kind': 'HeroRetaliationFrame'
  player: PlayerId
  hero: UnitId
  planet: PlanetId
}

/**
 * `engine.state.VictoryStandings` — one player's numbers on every tiebreaker, so a client can
 * SHOW why the game ended the way it did rather than just who won.
 */
export interface VictoryStandings {
  conquestPoints: number
  totalResources: number
  areasControlled: number
  basesInPlay: number
  workers: number
}

/** `engine.state.Tiebreak` — which tiebreaker decided it (`null` = no tie to break) and the numbers. */
export interface Tiebreak {
  decidedBy: Tiebreaker | null
  standings: MapEntry<PlayerId, VictoryStandings>[]
}

/**
 * `engine.state.VictoryResolution` (engine `0e05081`) — **replaces** `GameOverFrame.kind`, which
 * was a bare `VictoryKind` string. The explanation now travels with the outcome: who crossed which
 * threshold, who qualified, and how any tie was resolved.
 */
export type VictoryResolution =
  | {
      '@kind': 'Normal'
      thresholds: MapEntry<PlayerId, number>[]
      crossers: PlayerId[]
      tiebreak: Tiebreak
    }
  | { '@kind': 'Special'; qualifiers: PlayerId[]; tiebreak: Tiebreak }
  | {
      '@kind': 'EndGame'
      endDrawsNearCards: number
      aldarisOverride: boolean
      tiebreak: Tiebreak | null
    }
  | { '@kind': 'Elimination'; survivor: PlayerId }
  | { '@kind': 'Scenario'; goal: ScenarioGoal }

/** The `VictoryKind` a `VictoryResolution` corresponds to — the field `GameOverFrame.kind` used to carry. */
export const VICTORY_RESOLUTION_KIND: Record<VictoryResolution['@kind'], VictoryKind> = {
  Normal: 'NORMAL',
  Special: 'SPECIAL',
  EndGame: 'END_GAME',
  Elimination: 'ELIMINATION',
  Scenario: 'SCENARIO',
}

export interface GameOverFrame {
  '@kind': 'GameOverFrame'
  /** **Breaking:** was `kind: string` (a bare `VictoryKind`). See {@link VictoryResolution}. */
  resolution: VictoryResolution
  winners: PlayerId[]
}

export type Frame =
  | SetupFrame
  | PlanningFrame
  | ExecutionFrame
  | BuildFrame
  | ResearchFrame
  | MobilizeFrame
  | RegroupingFrame
  | BattleFrame
  | GameOverFrame
  // ── Brood War ──────────────────────────────────────────────────────────────
  | DefendFrame
  | HeroRetaliationFrame

export interface Flow {
  round: number
  firstPlayer: PlayerId
  turnOrder: PlayerId[]
  stack: Frame[]
}

// ── Entities ─────────────────────────────────────────────────────────────────

export interface WorkerPool {
  available: number
  unavailable: number
  working: MapEntry<ResourceCardId, number>[]
}

export interface Player {
  id: PlayerId
  faction: Faction
  conquestPoints: number
  workerPool: WorkerPool
  buildingLevels: MapEntry<BuildingType, number>[]
  moduleCounts: MapEntry<ModuleType, number>[]
  combatCardDrawPile: CardId[]
  hand: CardId[]
  discardPile: CardId[]
  technologyDeck: CardId[]
  playAreaTechnologies: CardId[]
  eliminated: boolean
  // ── Brood War (all four are empty / all-zero under the base ruleset) ────────
  /** Mineral/gas resource tokens held (`RES-BW-105`), spendable as part of any `Payment`. */
  resourceTokens: MapEntry<ResourceType, number>[]
  /** Leadership cards committed and revealed so far, across every stage. */
  chosenLeadershipCards: LeadershipCardId[]
  /** The subset of {@link chosenLeadershipCards} that stays face-up in the play area
   *  (`LeadershipCardDef.keepInPlayArea`) — the ones whose effects are still live. */
  leadershipCardsInPlayArea: LeadershipCardId[]
  /** The Special Order Pool (`SPO-BW-025`/`EXEC-BW-055`): gold order tokens still available. */
  specialOrderPool: MapEntry<OrderType, number>[]
  /** BW11 (`LEAD-BW-050`): revealed cards whose effect applies in a later phase (Subtle
   *  Influence, Deathblow, Terran Civilization), until the engine expires them. Public. */
  armedLeadershipCards: MapEntry<LeadershipCardId, ArmedLeadershipEffect>[]
  /** What left the game for good: gold order tokens (`VAR-BW-170`) and destroyed bases. The bases
   *  are counted in every game, but only Survival (`VAR-BW-200`) lowers the base limit by them. */
  lostComponents?: { specialOrders: MapEntry<OrderType, number>[]; bases: number }
}

/** `engine.state.ArmedLeadershipEffect` (BW11). */
export interface ArmedLeadershipEffect {
  window: 'NEXT_PLANNING_PHASE' | 'NEXT_ACTION_PHASE'
  planets: PlanetId[]
}

/**
 * `engine.state.UnitLocation` (BW3.1, Decision D11) — **breaking**. A unit is no longer always on
 * a planet: Covert Operations and Conclave Fleet hold built units off-board on the card itself, so
 * the location became a sealed union. Every reader that used to touch `unit.planet` /
 * `unit.areaIndex` must now narrow on `@kind` first; {@link unitArea} is the shorthand.
 */
export type UnitLocation =
  | { '@kind': 'InArea'; planet: PlanetId; areaIndex: number }
  | { '@kind': 'HeldOnLeadershipCard'; card: LeadershipCardId }

export interface Unit {
  id: UnitId
  /** **Breaking:** was the two flat fields `planet` + `areaIndex`. See {@link UnitLocation}. */
  location: UnitLocation
  /** Brood War (`KEY-BW-260` Mind Control): who currently controls this unit, if not its owner. */
  mindControlledBy: PlayerId | null
  /** Brood War (BW10.1): the Stage II Leadership card this figure is the hero of, if it is one. */
  heroFrom: LeadershipCardId | null
}

/**
 * A unit's planet + area, or `undefined` when it is held off-board on a Leadership card. Also
 * `undefined` for a malformed/absent `location`, per this layer's never-throw rule: a formatter
 * that crashes on an unexpected wire shape takes the whole screen with it, and a missing area
 * suffix is the honest degradation.
 */
export function unitArea(unit: Unit): { planet: PlanetId; areaIndex: number } | undefined {
  return unit.location?.['@kind'] === 'InArea'
    ? { planet: unit.location.planet, areaIndex: unit.location.areaIndex }
    : undefined
}

/** `engine.state.Installation` (BW4) — a board installation's placed position. */
export interface Installation {
  id: InstallationId
  planet: PlanetId
  areaIndex: number
}

/** `engine.state.ConquestPointToken` (BW10.12, Tactical Mastery) — permanent once placed; its
 *  area provides 1 extra conquest point to whoever controls it. */
export interface ConquestPointToken {
  id: ConquestPointTokenId
  planet: PlanetId
  areaIndex: number
}

/** `engine.state.GuardToken` (BW6) — a placed guard token's position. */
export interface GuardToken {
  id: GuardTokenId
  planet: PlanetId
  areaIndex: number
}

export interface Planet {
  id: PlanetId
  inPlayerHand: PlayerId | null
  depletion: Depletion[]
}

export interface BaseEntity {
  id: BaseId
  planet: PlanetId
  areaIndex: number
}

export interface Transport {
  id: TransportId
  route: RouteId
}

export type NavigationRoute =
  | { '@kind': 'NormalRoute'; id: RouteId; a: RouteEndpoint; b: RouteEndpoint }
  | { '@kind': 'ZAxisRoute'; id: RouteId; majorEnd: RouteEndpoint; minorEnd: RouteEndpoint }

export interface ResourceCard {
  id: AreaResourceCardId
  owner: PlayerId | null
}

export type EventCardLocation =
  | { '@kind': 'DrawnUnread'; player: PlayerId }
  | { '@kind': 'Revealed'; player: PlayerId }
  // Accelerated Progress's parking spot (rulesEngine cf028d6): drawn mid-resolution, already known
  // to `player` but not yet executed. Visibility is exactly `Revealed`'s — the engine strips it
  // from every other viewer's `PlayerView` — but it is NOT an ordinary held card: it can never be
  // declined and never played via `PlayEventCard`; only `ResolveDrawnEventCard` finishes it.
  | { '@kind': 'DrawnForImmediateExecution'; player: PlayerId }
  | { '@kind': 'InPlayArea'; player: PlayerId }
  | { '@kind': 'InCommonPlayArea' }
  | { '@kind': 'Discarded' }
  /** Desperate Alliance: chosen at setup and not played yet. Only its player sees which. */
  | { '@kind': 'SetAside'; player: PlayerId }

export interface EventCardState {
  id: EventCardId
  location: EventCardLocation
}

export interface GameState {
  flow: Flow
  rng: unknown
  ruleset: Ruleset
  players: MapEntry<PlayerId, Player>[]
  planets: MapEntry<PlanetId, Planet>[]
  routes: MapEntry<RouteId, NavigationRoute>[]
  units: MapEntry<UnitId, Unit>[]
  orders: MapEntry<unknown, unknown>[]
  orderStacks: MapEntry<PlanetId, unknown[]>[]
  bases: MapEntry<BaseId, BaseEntity>[]
  /** Brood War (BW4): placed board installations. Empty under the base ruleset. */
  installations: MapEntry<InstallationId, Installation>[]
  transports: MapEntry<TransportId, Transport>[]
  resourceCards: MapEntry<AreaResourceCardId, ResourceCard>[]
  eventCards: MapEntry<EventCardId, EventCardState>[]
  eventDeck: EventCardId[]
  /** Brood War (BW6): placed guard tokens. Empty under the base ruleset. */
  guardTokens: MapEntry<GuardTokenId, GuardToken>[]
  /** Brood War (BW10.12): Tactical Mastery's special conquest-point tokens. */
  conquestPointTokens: MapEntry<ConquestPointTokenId, ConquestPointToken>[]
  /** Brood War (BW11, Return To Aiur): players whose transports can't be destroyed except
   *  voluntarily, with the Regrouping phases the protection still lasts. */
  transportImmunity: MapEntry<PlayerId, number>[]
  /** Scenarios (BW14): where each item token is. Absent before the engine had them. */
  scenarioItems?: MapEntry<ScenarioItem, ScenarioItemPlace>[]
  /** Who gave up. Their pieces may stay on the board until the current turn is over. */
  forfeited?: PlayerId[]
}

export interface RedactedOrder {
  owner: PlayerId
}

export interface PlayerView {
  player: PlayerId
  state: GameState
  orderStacks: MapEntry<PlanetId, RedactedOrder[]>[]
  drawnEventCardCounts: MapEntry<PlayerId, number>[]
  handSizes: MapEntry<PlayerId, number>[]
  /** Opaque per-player combat-deck draw-pile sizes — the "count, not identity" replacement for
   *  the redacted `Player.combatCardDrawPile` (mirrors engine `PlayerView.combatCardDrawPileSizes`). */
  combatCardDrawPileSizes: MapEntry<PlayerId, number>[]
  /** Opaque per-player technology-deck sizes (mirrors engine `PlayerView.technologyDeckSizes`). */
  technologyDeckSizes: MapEntry<PlayerId, number>[]
  eventDeckSize: number
  /** The printed stage of the Event deck's top card (public: it is on the card's back), `null` for
   *  an empty deck (mirrors engine `PlayerView.eventDeckTopStage`). Optional only so a view from an
   *  engine older than that field still parses; ui-browser#139. */
  eventDeckTopStage?: Stage | null
  /** The viewer's own unused order tokens per type, `0` for a used-up type (mirrors engine
   *  `PlayerView.unusedOrders`). Absent from an engine older than the field. */
  unusedOrders?: MapEntry<OrderType, number>[]
  /** The same for the viewer's own special (gold) tokens. */
  unusedSpecialOrders?: MapEntry<OrderType, number>[]
  /** How many of their last moves the viewer may take back. Absent from an engine older than `Undo`. */
  undoableMoves?: number
  /** The viewer's open Build or Mobilize order has done nothing yet, so ending it draws an Event card
   *  (`EXEC-BG-055`). Absent from an engine older than the rule. */
  endingOrderDrawsEventCard?: boolean
}

// `Flow.stack`'s ordering convention (rulesEngine/docs/api-reference.md §8.2, the `Flow` record):
// "`stack`'s head is the frame currently being resolved" — i.e. element 0 is the innermost,
// currently-active frame, and later elements are the frames it's nested inside (outermost last).
// This is the OPPOSITE convention from `GameState.orderStacks` (§8.1): there, list order IS
// physical stack order, bottom→top, so the LAST element is the top/current one. Two stacks in
// the same doc, two different conventions — do not let one anchor your intuition for the other.
//
// A single-frame `flow.stack` (head === tail) hides this distinction completely, which is exactly
// how a head/tail mix-up here previously went unnoticed until a nested frame (e.g. a `BuildFrame`
// opened inside an `ExecutionFrame`) was on the wire.

/**
 * The frame currently being resolved — the HEAD of `flow.stack`, not the last element (see the
 * ordering note above `topFrame`/`findFrame`). For a nested stack like `[BuildFrame,
 * ExecutionFrame]`, this returns the `BuildFrame`: it's the innermost frame actually awaiting a
 * command, even though the `ExecutionFrame` beneath it also remains open.
 */
export function topFrame(view: PlayerView): Frame | undefined {
  const stack = view.state.flow.stack
  return stack.length > 0 ? stack[0] : undefined
}

/**
 * Find a frame by kind, topmost (innermost / currently-resolving) first — i.e. scanning from
 * `stack[0]` onward, per the head-is-current ordering documented above `topFrame`. Only matters
 * when a kind could appear more than once in the stack; for the common case of a frame kind that
 * is unique at any one time (e.g. `BattleFrame`, `SetupFrame`), scan direction doesn't change the
 * result — but get it right anyway, since "topmost first" is the documented contract.
 */
export function findFrame<K extends Frame['@kind']>(
  view: PlayerView,
  kind: K,
): Extract<Frame, { '@kind': K }> | undefined {
  const stack = view.state.flow.stack
  for (let i = 0; i < stack.length; i++) {
    if (stack[i]!['@kind'] === kind) return stack[i] as Extract<Frame, { '@kind': K }>
  }
  return undefined
}
