// The per-`@type` command metadata table — the single source the grouping, labels, composer,
// and serializer all read. One entry per the 48-command roster in
// docs/agents/tasks/implementation.md §7.1 (mirrors rulesEngine/docs/api-reference.md §3 /
// server/docs/api-reference.md §4's discriminator list). Fields are ordered EXACTLY as declared
// in src/core/model/commands.ts (omitting the leading `player`, always injected from the active
// seat) — serialize.ts relies on this order to build strict wire objects.

import type { CommandType } from '../model/commands.js'

export type EditableAspect = 'payment' | 'cardSet' | 'unitList' | 'areaList'

export interface FieldSpec {
  name: string
  kind:
    | 'playerId'
    | 'planetId'
    | 'unitId'
    | 'orderId'
    | 'baseId'
    | 'transportId'
    | 'routeId'
    | 'cardId'
    | 'eventCardId'
    | 'resourceCardId'
    | 'routeEndpoint'
    | 'attachment'
    | 'upgrade'
    | 'payment'
    | 'enum'
    | 'int'
    | 'intList'
    | 'unitIdList'
    | 'cardIdSet'
    | 'bool'
  enumValues?: string[]
  optional?: boolean
  prompt: string
  suggestFrom?: 'view' | 'catalog'
}

export interface CommandSpec {
  type: string
  phase: 'setup' | 'planning' | 'execution' | 'build' | 'mobilize' | 'combat' | 'regrouping' | 'destroy'
  summary: string
  fields: FieldSpec[]
  editable?: EditableAspect[]
  groupBy: string[]
}

const FACTIONS = ['OVERMIND', 'KERRIGAN', 'RAYNOR', 'MENGSK', 'TASSADAR', 'ALDARIS']
const ORDER_TYPES = ['BUILD', 'MOBILIZE', 'RESEARCH']
const COMBAT_CARD_SLOTS = ['STANDARD', 'REINFORCEMENT']

function field(f: FieldSpec): FieldSpec {
  return f
}

export const COMMAND_SPECS: Record<CommandType, CommandSpec> = {
  // ── Setup ──────────────────────────────────────────────────────────────────
  ChooseFaction: {
    type: 'ChooseFaction',
    phase: 'setup',
    summary: 'choose a faction',
    fields: [
      field({ name: 'faction', kind: 'enum', enumValues: FACTIONS, prompt: 'Which faction?', suggestFrom: 'catalog' }),
    ],
    groupBy: ['faction'],
  },
  PlacePlanet: {
    type: 'PlacePlanet',
    phase: 'setup',
    summary: 'place a planet',
    fields: [
      field({ name: 'planet', kind: 'planetId', prompt: 'Which planet (from your hand)?', suggestFrom: 'view' }),
      field({
        name: 'attachment',
        kind: 'attachment',
        optional: true,
        prompt: 'Attach to an existing planet (empty only for the first/center planet)?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['planet'],
  },
  PlaceBase: {
    type: 'PlaceBase',
    phase: 'setup',
    summary: 'place a base',
    fields: [
      field({ name: 'planet', kind: 'planetId', prompt: 'On which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Which area index?' }),
    ],
    groupBy: ['planet'],
  },
  DeclineBasePlacement: {
    type: 'DeclineBasePlacement',
    phase: 'setup',
    summary: 'decline the base decision',
    fields: [],
    groupBy: [],
  },
  PlaceZAxisRoute: {
    type: 'PlaceZAxisRoute',
    phase: 'setup',
    summary: 'place a z-axis route',
    fields: [
      field({ name: 'majorEnd', kind: 'routeEndpoint', prompt: 'Major end (planet + side)?', suggestFrom: 'view' }),
      field({ name: 'minorEnd', kind: 'routeEndpoint', prompt: 'Minor end (planet + side)?', suggestFrom: 'view' }),
    ],
    groupBy: [],
  },
  PlaceStartingForces: {
    type: 'PlaceStartingForces',
    phase: 'setup',
    summary: 'place starting forces',
    fields: [
      field({
        name: 'unitAreaIndexes',
        kind: 'intList',
        prompt: 'Area index for each starting-roster unit (index-aligned)?',
      }),
      field({ name: 'transportRoute', kind: 'routeId', prompt: 'Which route for the starting transport?', suggestFrom: 'view' }),
    ],
    editable: ['areaList'],
    groupBy: ['transportRoute'],
  },

  // ── Planning ───────────────────────────────────────────────────────────────
  PlaceOrder: {
    type: 'PlaceOrder',
    phase: 'planning',
    summary: 'place an order',
    fields: [
      field({ name: 'type', kind: 'enum', enumValues: ORDER_TYPES, prompt: 'Which order type?' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'On which planet?', suggestFrom: 'view' }),
    ],
    groupBy: ['type', 'planet'],
  },

  // ── Execution reveal/resolve ─────────────────────────────────────────────────
  RevealOrder: {
    type: 'RevealOrder',
    phase: 'execution',
    summary: 'reveal an order',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    // NOT ['order']: a drill level would label candidates via labelOrder, exposing the
    // face-down type/special the wire OrderId carries (see labels.ts RevealOrder note).
    groupBy: [],
  },
  ExecuteOrder: {
    type: 'ExecuteOrder',
    phase: 'execution',
    summary: 'execute the revealed order',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },
  TakeEventCardOption: {
    type: 'TakeEventCardOption',
    phase: 'execution',
    summary: 'take an event card instead of executing',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },

  // ── Build order sub-steps ────────────────────────────────────────────────────
  PassBuildStep: {
    type: 'PassBuildStep',
    phase: 'build',
    summary: 'pass the current build step',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },
  BuildWorkers: {
    type: 'BuildWorkers',
    phase: 'build',
    summary: 'build workers',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'count', kind: 'int', prompt: 'How many workers?' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['order'],
  },
  BuildTransport: {
    type: 'BuildTransport',
    phase: 'build',
    summary: 'build a transport',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'route', kind: 'routeId', prompt: 'Which route?', suggestFrom: 'view' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['order', 'route'],
  },
  BuildUnit: {
    type: 'BuildUnit',
    phase: 'build',
    summary: 'build a unit',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'unit', kind: 'enum', prompt: 'Which unit (catalog id)?', suggestFrom: 'catalog' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Which area index?' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
      // Carried, server-canonical (BLG-BG-090's tech-required-unit destroy cost): the engine's
      // legalCommands pre-fills this (empty for an ordinary unit; a canonical destroy-set for a
      // tech-required one), so the console submits it verbatim — not user-editable, not a groupBy key.
      field({ name: 'destroys', kind: 'unitIdList', prompt: 'Units destroyed as the tech-required build cost?', suggestFrom: 'view' }),
    ],
    editable: ['payment'],
    groupBy: ['unit', 'areaIndex'],
  },
  BuildBase: {
    type: 'BuildBase',
    phase: 'build',
    summary: 'build a base',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Which area index?' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['areaIndex'],
  },
  PurchaseBuildingOrModule: {
    type: 'PurchaseBuildingOrModule',
    phase: 'build',
    summary: 'purchase a building level or module',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'upgrade', kind: 'upgrade', prompt: 'Which building or module?', suggestFrom: 'catalog' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['upgrade'],
  },

  // ── Mobilize ─────────────────────────────────────────────────────────────────
  MoveUnit: {
    type: 'MoveUnit',
    phase: 'mobilize',
    summary: 'move a unit',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'unit', kind: 'unitId', prompt: 'Which unit?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index?' }),
    ],
    groupBy: ['unit', 'destAreaIndex'],
  },
  TransportUnit: {
    type: 'TransportUnit',
    phase: 'mobilize',
    summary: 'transport a unit in',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'unit', kind: 'unitId', prompt: 'Which unit?', suggestFrom: 'view' }),
      field({ name: 'route', kind: 'routeId', prompt: 'Across which route?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index?' }),
    ],
    groupBy: ['unit', 'route', 'destAreaIndex'],
  },
  LiftBase: {
    type: 'LiftBase',
    phase: 'mobilize',
    summary: 'lift a base (Terran)',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'base', kind: 'baseId', prompt: 'Which base?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index?' }),
    ],
    groupBy: ['base', 'destAreaIndex'],
  },
  PassMobilizeStep: {
    type: 'PassMobilizeStep',
    phase: 'mobilize',
    summary: 'pass the mobilize step',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },

  // ── Voluntary destruction ────────────────────────────────────────────────────
  DestroyUnit: {
    type: 'DestroyUnit',
    phase: 'destroy',
    summary: 'destroy a unit',
    fields: [field({ name: 'unit', kind: 'unitId', prompt: 'Which unit?', suggestFrom: 'view' })],
    groupBy: ['unit'],
  },
  DestroyBase: {
    type: 'DestroyBase',
    phase: 'destroy',
    summary: 'destroy a base',
    fields: [field({ name: 'base', kind: 'baseId', prompt: 'Which base?', suggestFrom: 'view' })],
    groupBy: ['base'],
  },
  DestroyTransport: {
    type: 'DestroyTransport',
    phase: 'destroy',
    summary: 'destroy a transport',
    fields: [field({ name: 'transport', kind: 'transportId', prompt: 'Which transport?', suggestFrom: 'view' })],
    groupBy: ['transport'],
  },

  // ── Regrouping steps 8-9 ─────────────────────────────────────────────────────
  PlayEventCard: {
    type: 'PlayEventCard',
    phase: 'regrouping',
    summary: 'play an event card',
    fields: [field({ name: 'card', kind: 'eventCardId', prompt: 'Which event card?', suggestFrom: 'view' })],
    groupBy: ['card'],
  },
  DeclineEventCards: {
    type: 'DeclineEventCards',
    phase: 'regrouping',
    summary: 'decline event cards',
    fields: [],
    groupBy: [],
  },
  DiscardCombatCards: {
    type: 'DiscardCombatCards',
    phase: 'regrouping',
    summary: 'discard combat cards to hand limit',
    fields: [field({ name: 'cards', kind: 'cardIdSet', prompt: 'Which cards to discard?', suggestFrom: 'view' })],
    editable: ['cardSet'],
    groupBy: [],
  },

  // ── Combat ───────────────────────────────────────────────────────────────────
  PairSkirmish: {
    type: 'PairSkirmish',
    phase: 'combat',
    summary: 'pair a skirmish',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'attackerUnit', kind: 'unitId', prompt: 'Attacking unit?', suggestFrom: 'view' }),
      field({ name: 'defenderUnit', kind: 'unitId', prompt: 'Defending unit?', suggestFrom: 'view' }),
    ],
    groupBy: ['attackerUnit', 'defenderUnit'],
  },
  UnpairSkirmish: {
    type: 'UnpairSkirmish',
    phase: 'combat',
    summary: 'unpair a skirmish',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
    ],
    groupBy: ['skirmishIndex'],
  },
  ConfirmArrangement: {
    type: 'ConfirmArrangement',
    phase: 'combat',
    summary: 'confirm skirmish arrangement',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },
  AssignSupport: {
    type: 'AssignSupport',
    phase: 'combat',
    summary: 'assign support',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'supportingUnit', kind: 'unitId', prompt: 'Which supporting unit?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'To which skirmish index?' }),
    ],
    groupBy: ['supportingUnit', 'skirmishIndex'],
  },
  UnassignSupport: {
    type: 'UnassignSupport',
    phase: 'combat',
    summary: 'unassign support',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'supportingUnit', kind: 'unitId', prompt: 'Which supporting unit?', suggestFrom: 'view' }),
    ],
    groupBy: ['supportingUnit'],
  },
  ConfirmSupport: {
    type: 'ConfirmSupport',
    phase: 'combat',
    summary: 'confirm support assignments',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },
  PlaceStandardCard: {
    type: 'PlaceStandardCard',
    phase: 'combat',
    summary: 'place a standard combat card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'card', kind: 'cardId', prompt: 'Which card (from hand)?', suggestFrom: 'view' }),
    ],
    groupBy: ['skirmishIndex', 'card'],
  },
  PlaceReinforcementCard: {
    type: 'PlaceReinforcementCard',
    phase: 'combat',
    summary: 'place a reinforcement combat card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'card', kind: 'cardId', prompt: 'Which card (from hand)?', suggestFrom: 'view' }),
    ],
    groupBy: ['skirmishIndex', 'card'],
  },
  PlaceCombatCardFromDeck: {
    type: 'PlaceCombatCardFromDeck',
    phase: 'combat',
    summary: 'play a card from the combat deck',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
    ],
    groupBy: ['skirmishIndex'],
  },
  UnplaceCombatCard: {
    type: 'UnplaceCombatCard',
    phase: 'combat',
    summary: 'unplace a combat card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'slot', kind: 'enum', enumValues: COMBAT_CARD_SLOTS, prompt: 'Which slot?' }),
    ],
    groupBy: ['skirmishIndex', 'slot'],
  },
  ConfirmCardPlacement: {
    type: 'ConfirmCardPlacement',
    phase: 'combat',
    summary: 'confirm card placement',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },
  ResolveSkirmish: {
    type: 'ResolveSkirmish',
    phase: 'combat',
    summary: 'resolve a skirmish',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
    ],
    groupBy: ['skirmishIndex'],
  },
  ChooseSkirmishTarget: {
    type: 'ChooseSkirmishTarget',
    phase: 'combat',
    summary: 'choose a skirmish target',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'target', kind: 'unitId', prompt: 'Which unit is destroyed instead?', suggestFrom: 'view' }),
    ],
    groupBy: ['skirmishIndex', 'target'],
  },
  Retreat: {
    type: 'Retreat',
    phase: 'combat',
    summary: 'retreat units',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'units', kind: 'unitIdList', prompt: 'Which units retreat?', suggestFrom: 'view' }),
      field({ name: 'route', kind: 'routeId', optional: true, prompt: 'Across which route (if any)?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index?' }),
    ],
    editable: ['unitList'],
    groupBy: ['destAreaIndex'],
  },

  // ── Combat — Step 2 start-of-battle abilities, Step 7 pending decisions, Step 8 splash (M9) ──
  PassStartOfBattleAbilities: {
    type: 'PassStartOfBattleAbilities',
    phase: 'combat',
    summary: 'pass on start-of-battle abilities',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: ['order'],
  },
  UseStartOfBattleAbility: {
    type: 'UseStartOfBattleAbility',
    phase: 'combat',
    summary: 'use a start-of-battle ability',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'ability', kind: 'cardId', prompt: 'Which play-area technology?', suggestFrom: 'view' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['ability'],
  },
  UseConsume: {
    type: 'UseConsume',
    phase: 'combat',
    summary: 'use Consume',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'ability', kind: 'cardId', prompt: 'Which play-area technology?', suggestFrom: 'view' }),
      field({
        name: 'unitToDestroy',
        kind: 'unitId',
        optional: true,
        prompt: 'Destroy which unit (empty destroys a worker instead)?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['ability'],
  },
  WithdrawCloakedUnit: {
    type: 'WithdrawCloakedUnit',
    phase: 'combat',
    summary: 'withdraw a cloaked unit',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index?' }),
    ],
    groupBy: ['skirmishIndex', 'destAreaIndex'],
  },
  DeclineCloakWithdrawal: {
    type: 'DeclineCloakWithdrawal',
    phase: 'combat',
    summary: 'decline a cloaked withdrawal',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
    ],
    groupBy: ['skirmishIndex'],
  },
  ChooseEndOfDestroyUnitsCasualty: {
    type: 'ChooseEndOfDestroyUnitsCasualty',
    phase: 'combat',
    summary: 'choose an end-of-Destroy-Units casualty',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'target', kind: 'unitId', prompt: 'Which unit is destroyed?', suggestFrom: 'view' }),
    ],
    groupBy: ['skirmishIndex', 'target'],
  },
  UseRecall: {
    type: 'UseRecall',
    phase: 'combat',
    summary: 'use Recall',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'unit', kind: 'unitId', prompt: 'Which unit (anywhere) to recall?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index (needs your own Arbiter)?' }),
    ],
    groupBy: ['unit', 'destAreaIndex'],
  },
  ChooseSplashCasualty: {
    type: 'ChooseSplashCasualty',
    phase: 'combat',
    summary: 'choose a splash-damage casualty',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'target', kind: 'unitId', prompt: 'Which unit is destroyed?', suggestFrom: 'view' }),
    ],
    groupBy: ['target'],
  },
}

export const ALL_COMMAND_TYPES: CommandType[] = Object.keys(COMMAND_SPECS) as CommandType[]
