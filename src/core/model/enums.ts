// Enum-shaped wire strings, per rulesEngine/docs/api-reference.md §8.5 / §9.3.
// Encoded on the wire as Java enum `name()` strings.

export type Phase = 'SETUP' | 'PLANNING' | 'EXECUTION' | 'REGROUPING' | 'GAME_OVER'

// `STAR` (engine BW5.3, Decision D13) is Mengsk's own order type, granted solely by the Stage I
// Leadership card *The Sons Of Korhal*. It never appears under the base ruleset, and it is the one
// order type whose `ExecuteOrder` needs the extra `starEffectiveType`/`starTreatAsSpecial` fields.
export type OrderType = 'BUILD' | 'MOBILIZE' | 'RESEARCH' | 'STAR'
export type BuildStep = 'UNITS' | 'UPGRADES' | 'BASE'
export type BattleSide = 'ATTACKER' | 'DEFENDER'
export type CombatCardSlot = 'STANDARD' | 'REINFORCEMENT'
export type Depletion = 'NONE' | 'PARTIALLY_DEPLETED' | 'FULLY_DEPLETED'
export type UnitType = 'GROUND' | 'FLYING'
export type EventCardKind = 'NORMAL' | 'END_DRAWS_NEAR'
export type Stage = 'I' | 'II' | 'III'
export type ResourceType = 'MINERAL' | 'GAS'
export type Side = 'NORTH' | 'EAST' | 'SOUTH' | 'WEST'
export type Race = 'ZERG' | 'TERRAN' | 'PROTOSS'
export type BuildingType = 'FIRST' | 'SECOND' | 'THIRD'
// `DEFENSIVE`/`ASSIST`/`OFFENSIVE` are engine BW7's three new modules. They share the same
// Faction-Sheet module-space budget as the base three (`FactionSheetDef.moduleSpaceLimit`).
export type ModuleType =
  | 'SUPPLY'
  | 'RESEARCH_AND_DEVELOPMENT'
  | 'AIR_SUPPORT'
  | 'DEFENSIVE'
  | 'ASSIST'
  | 'OFFENSIVE'

/**
 * Which ruleset a catalog component is reachable under (engine `ComponentAvailability`, BW1).
 * Every `*Def` in the catalog now carries one. `BOTH` is the base-game default; a `BASE_ONLY`
 * component is *replaced* under Brood War (see `Catalog.broodWarUnitOverlays`) and a
 * `BROOD_WAR_ONLY` one does not exist at all in a base-ruleset game.
 */
export type ComponentAvailability = 'BASE_ONLY' | 'BOTH' | 'BROOD_WAR_ONLY'

/** Which unit types a planet area admits (engine `AreaRestriction`, BW1 — `UNIT-BW-015`). */
export type AreaRestriction = 'ANY' | 'GROUND_ONLY' | 'FLYING_ONLY'

/** How a `VictoryResolution` tie was broken (engine `Tiebreaker`, the victory-explanation change). */
export type Tiebreaker =
  | 'CONQUEST_POINTS'
  | 'TOTAL_RESOURCES'
  | 'AREAS_CONTROLLED'
  | 'BASES_IN_PLAY'
  | 'WORKERS'

/** When a catalog `Ability` fires (engine `AbilityTiming`, BW8). */
export type AbilityTiming = 'START_OF_BATTLE' | 'ON_CARDS_REVEALED' | 'END_OF_DESTROY_UNITS'

/** How wide an ability's candidate pool is (engine `CandidateScope`, BW8). */
export type CandidateScope = 'BATTLE' | 'SKIRMISH'
// `SPECIAL` (Special-Victory gap-fix, M10.x) is a real `VictoryKind` engine-side (api-reference.md
// §8.5) even though it was missing here before iteration 5 — a `GameEnded(kind: 'SPECIAL')` would
// have type-errored or rendered wrong.
export type VictoryKind = 'NORMAL' | 'SPECIAL' | 'END_GAME' | 'ELIMINATION' | 'SCENARIO'

/** `engine.state.ScenarioGoal`: what the winners of a scenario did. */
export type ScenarioGoal =
  | 'BOTH_CRYSTALS_HOME'
  | 'BOTH_HEROES_DESTROYED'
  | 'CONQUEST_POINTS'
  | 'OVERMIND_REACHED'
  | 'RAYNOR_DEFEATED'
  | 'ROUNDS_SURVIVED'
  | 'DYLAR_IV_FALLEN'
  | 'ZERG_BASES_DESTROYED'
  | 'END_DRAWS_NEAR'

export type ScenarioItem = 'URAJ_CRYSTAL' | 'KHALIS_CRYSTAL' | 'PSI_EMITTER'

// `ResearchStep` (M10.2) / `SpecialResearchCapability` (M10.4) — `Command.PurchaseTechnology` §3.6.
// The engine's own api-reference §8.5 lists only COMBAT_CARDS/TECHNOLOGY; the actual
// `engine/state/ResearchStep.java` (and §3.6 of the same doc) has a third value,
// SPECIAL_CAPABILITY, reached only by a special (`SPO-BG-*`) Research order. The code wins.
export type ResearchStep = 'COMBAT_CARDS' | 'TECHNOLOGY' | 'SPECIAL_CAPABILITY'
export type SpecialResearchCapability = 'DRAW_EVENT_CARD' | 'TECH_CARD_TO_HAND'
export type TechnologyDestination = 'COMBAT_DECK' | 'PLAY_AREA'

export type Faction =
  | 'OVERMIND'
  | 'KERRIGAN'
  | 'RAYNOR'
  | 'MENGSK'
  | 'TASSADAR'
  | 'ALDARIS'

export const FACTION_RACE: Record<Faction, Race> = {
  OVERMIND: 'ZERG',
  KERRIGAN: 'ZERG',
  RAYNOR: 'TERRAN',
  MENGSK: 'TERRAN',
  TASSADAR: 'PROTOSS',
  ALDARIS: 'PROTOSS',
}

export type BattleStep =
  | 'PLACE_ORDER_TOKEN'
  | 'START_OF_BATTLE_ABILITIES'
  | 'DRAW_COMBAT_CARDS'
  | 'ESTABLISH_SKIRMISHES'
  | 'ASSIGN_SUPPORT'
  | 'PLACE_COMBAT_CARDS'
  | 'RESOLVE_SKIRMISHES'
  | 'RESOLVE_SPLASH_DAMAGE'
  | 'RESOLVE_RETREATS'

export type SetupStep =
  | 'DETERMINE_FIRST_PLAYER'
  | 'CHOOSE_FACTIONS'
  | 'ASSEMBLE_EVENT_DECK'
  // Brood War only (engine BW3.4, `SET-BW-075`): the simultaneous secret Stage I choice, between
  // assembling the Event deck and drawing planets — because two Stage I cards (Emperor Arcturus I,
  // Forward Planning) change how planets are drawn/placed.
  | 'CHOOSE_STAGE_I_LEADERSHIP_CARDS'
  | 'DRAW_PLANETS'
  | 'PLACE_PLANETS_ROUND_1'
  | 'PLACE_PLANETS_ROUND_2'
  | 'PLACE_PLANETS_ROUND_3' // only in a Larger Galaxy
  | 'PLACE_Z_AXIS_ROUTES'
  | 'PLACE_STARTING_FORCES'
  | 'SPLIT_DECKS'
  | 'DRAW_STARTING_HANDS'
  | 'CHOOSE_SCENARIO_EVENT_CARDS' // only in Desperate Alliance

export type RegroupingStep =
  | 'DESTROY_BASES_AND_TRANSPORTS'
  | 'LOSE_RESOURCE_CARDS'
  | 'GAIN_RESOURCE_CARDS'
  | 'RETRIEVE_WORKERS'
  // Brood War only (engine BW3.5, `REGR-BW-107`): the Stage II/III Leadership choice, resolved
  // between retrieving workers and gaining conquest points.
  | 'CHOOSE_LEADERSHIP_CARDS'
  | 'GAIN_CONQUEST_POINTS'
  | 'CHECK_NORMAL_VICTORY'
  | 'CHECK_SPECIAL_VICTORY'
  | 'PLAY_EVENT_CARDS'
  | 'DISCARD_COMBAT_CARDS'
  | 'PASS_FIRST_PLAYER_TOKEN'

export type BattleOutcome =
  | 'ATTACKER_WINS'
  | 'DEFENDER_WINS_BY_SURVIVAL'
  | 'MUTUAL_DESTRUCTION'
  | 'BOTH_SURVIVE'
  | 'ATTACKER_WINS_BY_DEFENDER_ASSIST'
