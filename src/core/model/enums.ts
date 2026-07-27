// Enum-shaped wire strings, per rulesEngine/docs/api-reference.md §8.5 / §9.3.
// Encoded on the wire as Java enum `name()` strings.

export type Phase = 'SETUP' | 'PLANNING' | 'EXECUTION' | 'REGROUPING' | 'GAME_OVER'

export type OrderType = 'BUILD' | 'MOBILIZE' | 'RESEARCH'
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
export type ModuleType = 'SUPPLY' | 'RESEARCH_AND_DEVELOPMENT' | 'AIR_SUPPORT'
// `SPECIAL` (Special-Victory gap-fix, M10.x) is a real `VictoryKind` engine-side (api-reference.md
// §8.5) even though it was missing here before iteration 5 — a `GameEnded(kind: 'SPECIAL')` would
// have type-errored or rendered wrong.
export type VictoryKind = 'NORMAL' | 'SPECIAL' | 'END_GAME' | 'ELIMINATION'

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
  | 'DRAW_PLANETS'
  | 'PLACE_PLANETS_ROUND_1'
  | 'PLACE_PLANETS_ROUND_2'
  | 'PLACE_Z_AXIS_ROUTES'
  | 'PLACE_STARTING_FORCES'
  | 'SPLIT_DECKS'
  | 'DRAW_STARTING_HANDS'

export type RegroupingStep =
  | 'DESTROY_BASES_AND_TRANSPORTS'
  | 'LOSE_RESOURCE_CARDS'
  | 'GAIN_RESOURCE_CARDS'
  | 'RETRIEVE_WORKERS'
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
