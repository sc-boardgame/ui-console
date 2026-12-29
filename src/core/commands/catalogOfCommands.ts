// The per-`@type` command metadata table — the single source the grouping, labels, composer,
// and serializer all read. One entry per command roster (mirrors
// rulesEngine/docs/api-reference.md §3 / server/docs/api-reference.md §4's discriminator list,
// pinned exactly by the cross-repo drift alarm, `model/wireManifest.test.ts`). Fields are
// ordered EXACTLY as declared in src/core/model/commands.ts (omitting the leading `player`,
// always injected from the active seat) — serialize.ts relies on this order to build strict
// wire objects.
//
// Iteration 5 Stream 1 (M10.2–M10.5/M11.1–M11.6) added the 17 new `@type`s below with placeholder
// specs — summary/groupBy only, deliberately no new `editable` aspect wiring — so the
// roster/field-list alarm and the chained exhaustiveness tests went green without widening that
// stream past "declare the shape". Stream 2 (docs/agents/tasks/iteration5/02-research-modules-
// buildings-special-orders.md) then turned the 4 Research-order placeholders and the `special`/
// `useSpecialDiscount` groupBy/editable wiring into real specs (see docs/design/05-command-layer.md
// for the summary). Stream 3 (…/03-event-card-effects.md) turned the 13 Event-card placeholders
// into real specs and reshaped `PlayEventCard` around the new `eventCardResolution` editable
// aspect + the list-valued `cards` group key (see grouping.ts and resolutionEditor.ts).

import type { CommandType } from '../model/commands.js'

/**
 * Which client-filled degrees of freedom a command has — the spaces `legal-commands`
 * deliberately does NOT enumerate exhaustively, so the console offers an editor instead of a
 * menu leaf per variant.
 *
 * `eventCardResolution` (iteration 5 Stream 3, doc 03 §5.1) is the odd one out: the engine DOES
 * enumerate it exhaustively — as a cross product of held cards × candidate resolutions — which is
 * precisely why it must collapse. Same collapse mechanics as the list aspects; see grouping.ts.
 *
 * `areaList` is `PlaceStartingForces`' per-unit area assignment and nothing else; a set of the
 * viewer's own area Resource cards (`UndepleteResourceCards.cards`) is `resourceCardSet`. Sharing
 * one aspect let the menu open the starting-forces editor on an un-deplete command, which read
 * the missing `unitAreaIndexes` and crashed (ui-browser #72).
 */
export type EditableAspect =
  | 'payment'
  | 'cardSet'
  | 'unitList'
  | 'areaList'
  | 'resourceCardSet'
  | 'eventCardResolution'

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
    | 'eventCardIdList'
    | 'eventCardResolutionMap'
    | 'resourceCardId'
    | 'routeEndpoint'
    | 'attachment'
    | 'upgrade'
    | 'payment'
    | 'enum'
    | 'string'
    | 'int'
    | 'intList'
    | 'unitIdList'
    | 'cardIdSet'
    | 'bool'
    // ── Brood War (engine BW1-BW10) ────────────────────────────────────────
    /** A `LeadershipCardId` — the composite `{faction, stage, index}`. */
    | 'leadershipCardId'
    /** A `GuardTokenId` — the composite `{owner, index}`. */
    | 'guardTokenId'
    /** An `AreaResourceCardId[]` (`UndepleteResourceCards.cards`); the empty set is the decline. */
    | 'areaResourceCardIdSet'
    /** A `MapEntry<ResourceType, number>[]` (`ChooseRegroupingResourceTokens.tokens`). */
    | 'resourceTokenMap'
    /** The optional nested sealed `LeadershipCardResolution`. */
    | 'leadershipCardResolution'
    /** The nested sealed `HeroRetaliationTarget` (three id kinds). */
    | 'heroRetaliationTarget'
    /** The nested sealed `CollateralDamageChoice` (three component-less branches). */
    | 'collateralDamageChoice'
    // ── Brood War (engine BW11) ────────────────────────────────────────────
    /** A `TransportId[]` that is a SET on the wire (`UseReturnToAiur.destroyedFirst`). */
    | 'transportIdSet'
    /** A `RouteId[]` that is a SET on the wire (`UseReturnToAiur.routes`). */
    | 'routeIdSet'
  enumValues?: string[]
  optional?: boolean
  prompt: string
  suggestFrom?: 'view' | 'catalog'
}

export interface CommandSpec {
  type: string
  phase:
    | 'setup'
    | 'planning'
    | 'execution'
    | 'build'
    | 'research'
    | 'mobilize'
    | 'combat'
    | 'regrouping'
    | 'destroy'
  summary: string
  fields: FieldSpec[]
  editable?: EditableAspect[]
  groupBy: string[]
}

const FACTIONS = ['OVERMIND', 'KERRIGAN', 'RAYNOR', 'MENGSK', 'TASSADAR', 'ALDARIS']
const ORDER_TYPES = ['BUILD', 'MOBILIZE', 'RESEARCH']
// `ExecuteOrder.starEffectiveType` (Brood War, D13): which ordinary type a Star order resolves as.
// `STAR` itself is deliberately absent — a Star order can never resolve as another Star order.
const STAR_EFFECTIVE_TYPES = ['BUILD', 'MOBILIZE', 'RESEARCH']
const RESOURCE_TYPES = ['MINERAL', 'GAS']
const COLLATERAL_DAMAGE_CHOICES = ['DestroyBase', 'DestroyInstallation', 'DestroyAllWorkers']
const SCENARIO_ITEMS = ['URAJ_CRYSTAL', 'KHALIS_CRYSTAL', 'PSI_EMITTER']
const COMBAT_CARD_SLOTS = ['STANDARD', 'REINFORCEMENT']
const SPECIAL_RESEARCH_CAPABILITIES = ['DRAW_EVENT_CARD', 'TECH_CARD_TO_HAND']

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
  ChooseScenarioEventCards: {
    type: 'ChooseScenarioEventCards',
    phase: 'setup',
    summary: 'choose your four Event cards',
    fields: [field({ name: 'cards', kind: 'eventCardIdList', prompt: 'Which four Event cards?', suggestFrom: 'view' })],
    groupBy: ['cards'],
  },

  // ── Planning ───────────────────────────────────────────────────────────────
  PlaceOrder: {
    type: 'PlaceOrder',
    phase: 'planning',
    summary: 'place an order',
    fields: [
      field({ name: 'type', kind: 'enum', enumValues: ORDER_TYPES, prompt: 'Which order type?' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'On which planet?', suggestFrom: 'view' }),
      // M10.4 (`SPO-BG-*`): a real drill choice, not carried verbatim — the player picks between
      // whichever ordinary/special candidates `legal-commands` offers for this type+planet, so it
      // belongs in groupBy (below), unlike the five build commands' trailing `useSpecialDiscount`.
      field({ name: 'special', kind: 'bool', prompt: 'Is this a special order?' }),
    ],
    // 'special' sits between 'type' and 'planet': normal/special is a drill level of its own
    // ("normal or special RESEARCH order?"), skipped silently by grouping.ts when only one is on
    // offer — same "elide the single-value level" rule as everywhere else.
    groupBy: ['type', 'special', 'planet'],
  },

  // ── Execution reveal/resolve ─────────────────────────────────────────────────
  // Engine commit bf6039b (07-live-defects.md §B2): `RevealOrder` used to name the order by
  // `OrderId`, which bakes in the face-down order's type — a value hidden from every viewer,
  // including its own owner (`PLAN-BG-060`). No client could construct that id without guessing,
  // so a drill level was impossible and the console could only offer "reveal ANY of your face-down
  // orders". The command now names only the (public) `planet`, so `legalCommands` offers one
  // `RevealOrder` per revealable planet and `groupBy: ['planet']` is a real, meaningful drill
  // level — exactly what a click on a specific planet's order stack needs. This still leaks
  // nothing: the planet a face-down order sits on is already public (`OrderPlaced` names it); only
  // the order's *type* stays hidden until it flips, and this field never carries that.
  RevealOrder: {
    type: 'RevealOrder',
    phase: 'execution',
    summary: 'reveal an order',
    fields: [field({ name: 'planet', kind: 'planetId', prompt: 'Reveal the order on which planet?', suggestFrom: 'view' })],
    groupBy: ['planet'],
  },
  ExecuteOrder: {
    type: 'ExecuteOrder',
    phase: 'execution',
    summary: 'execute the revealed order',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      // Brood War, Star orders only (D13). Optional-on-the-wire — `null` for every ordinary order,
      // which is why the two fields do not appear in `groupBy`: for a Star order `legal-commands`
      // enumerates the cross product itself, and grouping on `order` alone keeps the ordinary
      // single-candidate case a one-keystroke menu leaf exactly as it was.
      field({
        name: 'starEffectiveType',
        kind: 'enum',
        enumValues: STAR_EFFECTIVE_TYPES,
        optional: true,
        // Also Deathblow / Terran Civilization (BW11): an ordinary revealed order executed as a
        // special order of the armed card's type.
        prompt: 'Resolve the order as which type (Star order, or an armed Leadership grant)?',
        suggestFrom: 'view',
      }),
      field({
        name: 'starTreatAsSpecial',
        kind: 'bool',
        prompt: 'Also treat the Star order as special?',
      }),
    ],
    groupBy: ['order'],
  },
  ExecuteOrderRemovingToken: {
    type: 'ExecuteOrderRemovingToken',
    phase: 'execution',
    summary: 'execute a special order and lose its token for good',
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
      // M10.4: carried verbatim from the legal-commands candidate, not editable/groupBy.
      field({ name: 'useSpecialDiscount', kind: 'bool', prompt: 'Use the special order discount?' }),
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
      field({ name: 'useSpecialDiscount', kind: 'bool', prompt: 'Use the special order discount?' }),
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
      field({ name: 'useSpecialDiscount', kind: 'bool', prompt: 'Use the special order discount?' }),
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
      field({ name: 'useSpecialDiscount', kind: 'bool', prompt: 'Use the special order discount?' }),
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
      field({ name: 'useSpecialDiscount', kind: 'bool', prompt: 'Use the special order discount?' }),
    ],
    editable: ['payment'],
    groupBy: ['upgrade'],
  },

  // ── Research order sub-steps (M10.2 / special-order M10.4) — doc 02 §1.2 ─────
  // A single Research order is open at a time (its own `ResearchFrame`, one per player), so
  // unlike the per-order build/mobilize sub-steps there is never more than one candidate to
  // drill through here — `groupBy: []` (grouping.ts's own "single distinct value" elision would
  // produce the same menu either way, but doc 02's table says so explicitly).
  DrawResearchCombatCards: {
    type: 'DrawResearchCombatCards',
    phase: 'research',
    summary: 'draw 3 combat cards',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: [],
  },
  PassResearchStep: {
    type: 'PassResearchStep',
    phase: 'research',
    summary: 'pass this research step',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: [],
  },
  RepairBunker: {
    type: 'RepairBunker',
    phase: 'research',
    summary: 'pay 1 gas for a Bunker',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'card', kind: 'cardId', prompt: 'Which Bunker?', suggestFrom: 'view' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['card'],
  },
  PurchaseTechnology: {
    type: 'PurchaseTechnology',
    phase: 'research',
    summary: 'purchase a technology',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      // `techName` names a *design*, not an id — buying it buys every copy in the player's
      // technology deck (RCH-BG-050). No `FieldSpec.kind` fits exactly; per doc 02 §1.2 this is
      // 'enum' with `suggestFrom: 'catalog'` and no closed `enumValues` (composer.ts's
      // `suggestionsFor` supplies the real candidates from the viewer's own `technologyDeck`) —
      // same catalog-driven-enum-without-values convention as `BuildUnit.unit`
      // (05-command-layer.md's "Deviations from the plan"). Do NOT invent a `techNameId` kind.
      field({ name: 'techName', kind: 'enum', prompt: 'Which technology (by name)?', suggestFrom: 'catalog' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    editable: ['payment'],
    groupBy: ['techName'],
  },
  ChooseSpecialResearchCapability: {
    type: 'ChooseSpecialResearchCapability',
    phase: 'research',
    summary: 'special order: choose a capability',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'choice', kind: 'enum', enumValues: SPECIAL_RESEARCH_CAPABILITIES, prompt: 'Which capability?' }),
      // rulesEngine 1b171ae: required for TECH_CARD_TO_HAND (one of Frame.ResearchFrame
      // .purchasedCombatDeckCards), must be absent for DRAW_EVENT_CARD. `optional` is this
      // catalog's only per-field applicability knob — there's no per-choice conditional-field
      // mechanism here, so the choice-specific requirement is enforced by the engine
      // (Rejection.InvalidTechCardChoice), not expressed structurally in this spec.
      field({
        name: 'card',
        kind: 'cardId',
        optional: true,
        prompt: 'Which purchased tech card copy (empty for DRAW_EVENT_CARD)?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['choice'],
  },

  // ── Mobilize ─────────────────────────────────────────────────────────────────
  PickUpScenarioItem: {
    type: 'PickUpScenarioItem',
    phase: 'mobilize',
    summary: 'pick up a scenario item',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'item', kind: 'enum', enumValues: SCENARIO_ITEMS, prompt: 'Which item?' }),
      field({ name: 'unit', kind: 'unitId', prompt: 'Which unit takes it?', suggestFrom: 'view' }),
    ],
    groupBy: ['item', 'unit'],
  },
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
      // Brood War (`MOD-BW-140`): ignore Limited Orbital Defense at the cost of the transport.
      field({
        name: 'useOffensiveModule',
        kind: 'bool',
        prompt: "Use the Offensive module's override (destroys the transport)?",
      }),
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
  // M11.2–M11.6 (breaking reshape): was a single `card`. `legalPlayEventCards` offers the full
  // cross product of held revealed cards × every candidate `EventCardResolution` for each (× every
  // legal 2-card pair once Versatile Strategy raises `eventCardExecutionLimit`) — hundreds to
  // thousands of entries sharing one `@type`. Doc 03 §5's answer, in two halves:
  //   * `groupBy: ['cards']` — a LIST-valued drill level (grouping.ts keys it order-insensitively,
  //     `"12"` / `"12+37"`), so the user first picks WHICH card(s) to execute, the decision they
  //     actually think in;
  //   * `editable: ['eventCardResolution']` — everything below that level collapses into ONE
  //     representative leaf that opens resolutionEditor.ts. A card whose effect needs no
  //     resolution contributes exactly one command, so it stays a plain leaf with no editor.
  PlayEventCard: {
    type: 'PlayEventCard',
    phase: 'regrouping',
    summary: 'play event card(s)',
    fields: [
      field({ name: 'cards', kind: 'eventCardIdList', prompt: 'Which event card(s)?', suggestFrom: 'view' }),
      field({ name: 'resolutions', kind: 'eventCardResolutionMap', prompt: 'Resolution for each card?' }),
    ],
    editable: ['eventCardResolution'],
    groupBy: ['cards'],
  },
  DeclineEventCards: {
    type: 'DeclineEventCards',
    phase: 'regrouping',
    summary: 'decline event cards',
    fields: [],
    groupBy: [],
  },
  // Accelerated Progress's second half (rulesEngine cf028d6). Offered only once the engine has
  // ALREADY drawn the card and told this viewer which it is, so `card` is a one-entry choice in
  // practice — but it is still a real wire field, so it gets a real `eventCardId` field rather
  // than being folded away. `resolutions` mirrors `PlayEventCard`'s: the drawn card may itself
  // need a resolution (or recurse into another card that does), and the engine enumerates the
  // same cross product, so the same `eventCardResolution` editor collapse applies. `groupBy:
  // ['card']` keeps the drill-down shape identical to `PlayEventCard`'s `groupBy: ['cards']`.
  ResolveDrawnEventCard: {
    type: 'ResolveDrawnEventCard',
    phase: 'regrouping',
    summary: 'resolve the drawn event card',
    fields: [
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which drawn event card?', suggestFrom: 'view' }),
      field({ name: 'resolutions', kind: 'eventCardResolutionMap', prompt: 'Resolution for each card?' }),
    ],
    editable: ['eventCardResolution'],
    groupBy: ['card'],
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
  // B3 (07-live-defects.md §B3): `route` is a real drill choice, not a display nicety — an
  // absent `route` means "same planet", a present one means "across that route" to a genuinely
  // different planet, and two different planets' "area 1" look identical without it. `route`
  // goes FIRST in groupBy (the user thinks "which planet, then where on it"); grouping.ts's
  // usual single-value elision means a retreat with no cross-route option still shows only
  // areas, exactly as before. Same precedent as `PlaceStartingForces.groupBy: ['transportRoute']`
  // keeping the route a drill level ahead of the `editable: ['unitList']` collapse.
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
    groupBy: ['route', 'destAreaIndex'],
  },
  DestroyExcessUnits: {
    type: 'DestroyExcessUnits',
    phase: 'combat',
    summary: 'choose which excess units are lost',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'units', kind: 'unitIdList', prompt: 'Which units are lost?', suggestFrom: 'view' }),
    ],
    groupBy: [],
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

  // ── Battle-modifier Event cards (M11.1) ───────────────────────────────────────
  UseEventCardStartOfBattleAbility: {
    type: 'UseEventCardStartOfBattleAbility',
    phase: 'combat',
    summary: 'use an Event card start-of-battle ability',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
    ],
    groupBy: ['card'],
  },
  UseRetreatEventCard: {
    type: 'UseRetreatEventCard',
    phase: 'combat',
    summary: 'use a retreat Event card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Destination area index?' }),
      field({ name: 'units', kind: 'unitIdList', prompt: 'Units, in the order they should survive?', suggestFrom: 'view' }),
    ],
    groupBy: ['card', 'destAreaIndex'],
  },

  // ── Strategy family + Adaptive Strategy (M11.2) ───────────────────────────────
  // PHASE CORRECTION (doc 03 §2.1 vs. Stream 1's placeholders): the four Strategy-choice commands
  // below are NOT combat commands. `LegalCommandGenerator.legalUse{Industrial,Progressive,
  // Specialized}Strategy`/`legalDeclineStrategyChoice` all gate on
  // `Frame.RegroupingFrame.pendingStrategyChoices` — the Regrouping-phase-open cascade — so their
  // phase is `regrouping`. Adaptive Strategy's two commands really are combat (they gate on a
  // `Frame.BattleFrame`). The engine code is the authority here, and it agrees with doc 03's table.
  UseAdaptiveStrategy: {
    type: 'UseAdaptiveStrategy',
    phase: 'combat',
    summary: 'use Adaptive Strategy',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
    ],
    groupBy: ['skirmishIndex'],
  },
  ChooseAdaptiveStrategyCard: {
    type: 'ChooseAdaptiveStrategyCard',
    phase: 'combat',
    summary: 'choose the Adaptive Strategy card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish index?' }),
      field({ name: 'chosen', kind: 'cardId', prompt: 'Which candidate is played?', suggestFrom: 'view' }),
    ],
    // Only `chosen`: the two candidates always come from ONE `pendingAdaptiveDraw`, so
    // `skirmishIndex` can never have two distinct values here (doc 03 §2.1).
    groupBy: ['chosen'],
  },
  UseIndustrialStrategy: {
    type: 'UseIndustrialStrategy',
    phase: 'regrouping',
    summary: 'use Industrial Strategy',
    fields: [
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
    ],
    // `EventCardTurnQuery.activeStrategyCard` yields at most ONE card, so `card` is never a real
    // drill level — the whole choice is "pay the printed cost or not", plus the payment editor.
    editable: ['payment'],
    groupBy: [],
  },
  UseProgressiveStrategy: {
    type: 'UseProgressiveStrategy',
    phase: 'regrouping',
    summary: 'use Progressive Strategy',
    fields: [field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' })],
    groupBy: [],
  },
  UseSpecializedStrategy: {
    type: 'UseSpecializedStrategy',
    phase: 'regrouping',
    summary: 'use Specialized Strategy',
    fields: [
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
      field({ name: 'cards', kind: 'cardIdSet', prompt: 'Which combat card(s) to recover?', suggestFrom: 'view' }),
    ],
    // Reuses the `cardSet` aspect but NOT `setEditors.cardSetChoices` — recovery draws from the
    // player's own discard pile + combat-card draw pile, not his hand (doc 03 §2.2,
    // `recoverableCardChoices`). The editor picks the builder by command `@type`.
    editable: ['cardSet'],
    groupBy: [],
  },
  DeclineStrategyChoice: {
    type: 'DeclineStrategyChoice',
    phase: 'regrouping',
    summary: 'decline a strategy-card choice',
    fields: [field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' })],
    groupBy: [],
  },

  // ── Planning-phase & pre-execution Event cards (M11.6) ───────────────────────
  // Both bonus-order grants enumerate the identical `(OrderType, special, PlanetId)` space
  // `PlaceOrder` does (`LegalCommandGenerator.orderPlacementCandidates`), so they drill the same
  // way — `card` is never a drill level, since `heldInPlayAreaCardWithEffect` yields at most one.
  UsePreemptiveAction: {
    type: 'UsePreemptiveAction',
    phase: 'planning',
    summary: 'use a Preemptive Action Event card',
    fields: [
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
      field({ name: 'type', kind: 'enum', enumValues: ORDER_TYPES, prompt: 'Which order type?' }),
      field({ name: 'special', kind: 'bool', prompt: 'Is it a special order?' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'On which planet?', suggestFrom: 'view' }),
    ],
    groupBy: ['type', 'special', 'planet'],
  },
  DeclinePreemptiveAction: {
    type: 'DeclinePreemptiveAction',
    phase: 'planning',
    summary: 'decline a Preemptive Action',
    fields: [],
    groupBy: [],
  },
  UseUnexpectedAction: {
    type: 'UseUnexpectedAction',
    phase: 'planning',
    summary: 'use an Unexpected Action Event card',
    fields: [
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
      field({ name: 'type', kind: 'enum', enumValues: ORDER_TYPES, prompt: 'Which order type?' }),
      field({ name: 'special', kind: 'bool', prompt: 'Is it a special order?' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'On which planet?', suggestFrom: 'view' }),
    ],
    groupBy: ['type', 'special', 'planet'],
  },
  DeclineUnexpectedAction: {
    type: 'DeclineUnexpectedAction',
    phase: 'planning',
    summary: 'decline an Unexpected Action',
    fields: [],
    groupBy: [],
  },
  UseDoubleTime: {
    type: 'UseDoubleTime',
    phase: 'execution',
    summary: 'use Double Time',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
    ],
    // One revealed order, one granting card — nothing to drill through.
    groupBy: [],
  },

  // ── Brood War: Leadership cards (engine BW3) ────────────────────────────────
  ChooseLeadershipCard: {
    type: 'ChooseLeadershipCard',
    // Setup for Stage I (`SET-BW-075`), Regrouping for every later stage (`REGR-BW-107`). Filed
    // under `setup` because that is where a player first meets it; the menu is driven by
    // `legal-commands`, which only ever offers it at the step that is actually open.
    phase: 'setup',
    summary: 'commit a Leadership card (secret until everyone has)',
    fields: [
      field({
        name: 'card',
        kind: 'leadershipCardId',
        prompt: 'Which Leadership card?',
        suggestFrom: 'catalog',
      }),
      field({
        name: 'resolution',
        kind: 'leadershipCardResolution',
        optional: true,
        // Emperor Arcturus I, Storage Facilities, and (BW11) The Swarm Flies' transports /
        // Teeming Spawn's and Subtle Influence's planet — chosen at commit time.
        prompt: "The card's own extra choice (only some cards need one)?",
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['card'],
  },
  BuildUnitOntoLeadershipCard: {
    type: 'BuildUnitOntoLeadershipCard',
    phase: 'build',
    summary: 'build a unit onto a Leadership card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'unit', kind: 'string', prompt: 'Which unit type?', suggestFrom: 'catalog' }),
      field({ name: 'card', kind: 'leadershipCardId', prompt: 'Onto which card?', suggestFrom: 'view' }),
      field({ name: 'payment', kind: 'payment', prompt: 'Payment (edit or accept suggested)?' }),
      field({ name: 'useSpecialDiscount', kind: 'bool', prompt: "Claim the special order's discount?" }),
    ],
    editable: ['payment'],
    groupBy: ['unit', 'card'],
  },
  MoveUnitsFromLeadershipCard: {
    type: 'MoveUnitsFromLeadershipCard',
    phase: 'mobilize',
    summary: 'bring units in from a Leadership card',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'units', kind: 'unitIdList', prompt: 'Which units?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    editable: ['unitList'],
    groupBy: ['areaIndex'],
  },
  UseConclaveFleetReaction: {
    type: 'UseConclaveFleetReaction',
    phase: 'execution',
    summary: 'use Conclave Fleet',
    fields: [
      field({ name: 'units', kind: 'unitIdList', prompt: 'Which units?', suggestFrom: 'view' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'Onto which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    editable: ['unitList'],
    groupBy: ['planet', 'areaIndex'],
  },
  DeclineOrderRevealReaction: {
    type: 'DeclineOrderRevealReaction',
    phase: 'execution',
    summary: 'decline your reaction to the revealed order',
    fields: [],
    groupBy: [],
  },
  UseMaelstromReaction: {
    type: 'UseMaelstromReaction',
    phase: 'execution',
    summary: 'use Maelstrom',
    fields: [field({ name: 'card', kind: 'cardId', prompt: 'Which Maelstrom card?', suggestFrom: 'view' })],
    groupBy: ['card'],
  },
  ChooseRegroupingResourceTokens: {
    type: 'ChooseRegroupingResourceTokens',
    phase: 'regrouping',
    summary: 'take resource tokens',
    fields: [
      field({
        name: 'tokens',
        kind: 'resourceTokenMap',
        enumValues: RESOURCE_TYPES,
        prompt: 'How many mineral / gas tokens?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: [],
  },
  TakeOwedResourceTokens: {
    type: 'TakeOwedResourceTokens',
    phase: 'regrouping',
    summary: 'take the resource tokens your areas pay',
    fields: [
      field({
        name: 'tokens',
        kind: 'resourceTokenMap',
        enumValues: RESOURCE_TYPES,
        prompt: 'How many mineral / gas tokens?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: [],
  },
  Forfeit: {
    type: 'Forfeit',
    phase: 'destroy',
    summary: 'forfeit the game',
    fields: [],
    groupBy: [],
  },
  Undo: {
    type: 'Undo',
    phase: 'destroy',
    summary: 'take back your last move',
    fields: [],
    groupBy: [],
  },
  MoveFactionChoice: {
    type: 'MoveFactionChoice',
    phase: 'setup',
    summary: 'choose your faction after the others, or in your normal turn',
    fields: [field({ name: 'last', kind: 'bool', prompt: 'Choose after the others?' })],
    groupBy: [],
  },
  UndepleteResourceCards: {
    type: 'UndepleteResourceCards',
    phase: 'regrouping',
    summary: 'un-deplete resource cards',
    fields: [
      field({
        name: 'cards',
        kind: 'areaResourceCardIdSet',
        // The engine's own decline convention for this command: an empty set, not a sibling
        // `Decline…` command. Say so in the prompt, since every other list field here means
        // "pick at least one".
        prompt: 'Which area cards (none = decline)?',
        suggestFrom: 'view',
      }),
    ],
    editable: ['resourceCardSet'],
    groupBy: [],
  },

  // ── Brood War: board installations (engine BW4) ──────────────────────────────
  PlaceInstallation: {
    type: 'PlaceInstallation',
    phase: 'setup',
    summary: 'place an installation',
    fields: [
      field({ name: 'planet', kind: 'planetId', prompt: 'Onto which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    groupBy: ['planet', 'areaIndex'],
  },
  UseWarpGateRelocation: {
    type: 'UseWarpGateRelocation',
    phase: 'regrouping',
    summary: 'relocate units through the Warp Gate',
    fields: [
      field({ name: 'units', kind: 'unitIdList', prompt: 'Which units?', suggestFrom: 'view' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'Onto which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    editable: ['unitList'],
    groupBy: ['planet', 'areaIndex'],
  },
  DeclineWarpGateRelocation: {
    type: 'DeclineWarpGateRelocation',
    phase: 'regrouping',
    summary: 'decline the Warp Gate relocation',
    fields: [],
    groupBy: [],
  },

  // ── Brood War: the Defend order & guard tokens (engine BW6) ──────────────────
  UseDefendOrder: {
    type: 'UseDefendOrder',
    phase: 'planning',
    summary: 'use your Defend order',
    fields: [
      field({ name: 'planet', kind: 'planetId', prompt: 'Defend which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Which friendly area?', suggestFrom: 'view' }),
    ],
    groupBy: ['planet', 'areaIndex'],
  },
  MoveUnitForDefend: {
    type: 'MoveUnitForDefend',
    phase: 'planning',
    summary: 'move a unit into the defended area',
    // No destination field: `DEF-BW-030` restricts every move to the area the Defend order chose.
    fields: [field({ name: 'unit', kind: 'unitId', prompt: 'Which unit?', suggestFrom: 'view' })],
    groupBy: ['unit'],
  },
  TransportUnitForDefend: {
    type: 'TransportUnitForDefend',
    phase: 'planning',
    summary: 'transport a unit into the defended area',
    fields: [
      field({ name: 'unit', kind: 'unitId', prompt: 'Which unit?', suggestFrom: 'view' }),
      field({ name: 'route', kind: 'routeId', prompt: 'Along which route?', suggestFrom: 'view' }),
    ],
    groupBy: ['unit'],
  },
  PassDefendMoveUnits: {
    type: 'PassDefendMoveUnits',
    phase: 'planning',
    summary: 'finish the Defend order (place the guard token)',
    fields: [],
    groupBy: [],
  },
  UseGuardToken: {
    type: 'UseGuardToken',
    phase: 'combat',
    summary: 'spend a guard token for the health bonus',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'token', kind: 'guardTokenId', prompt: 'Which guard token?', suggestFrom: 'view' }),
    ],
    groupBy: ['token'],
  },

  // ── Brood War: the new modules (engine BW7) ──────────────────────────────────
  UseDefensiveModule: {
    type: 'UseDefensiveModule',
    phase: 'combat',
    summary: 'use the Defensive module (swap two of your units)',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'unitA', kind: 'unitId', prompt: 'Swap which unit?', suggestFrom: 'view' }),
      field({ name: 'unitB', kind: 'unitId', prompt: 'With which unit?', suggestFrom: 'view' }),
    ],
    groupBy: ['unitA', 'unitB'],
  },

  // ── Brood War: the new combat keywords (engine BW8/BW9) ──────────────────────
  ChooseCollateralDamageTarget: {
    type: 'ChooseCollateralDamageTarget',
    phase: 'combat',
    summary: 'choose the Collateral Damage target',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish?', suggestFrom: 'view' }),
      field({
        name: 'choice',
        kind: 'collateralDamageChoice',
        enumValues: COLLATERAL_DAMAGE_CHOICES,
        prompt: 'Destroy what?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['choice'],
  },
  ChooseForcedDestroyTarget: {
    type: 'ChooseForcedDestroyTarget',
    phase: 'combat',
    summary: 'choose the forced-destroy target',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish?', suggestFrom: 'view' }),
      field({ name: 'target', kind: 'unitId', prompt: 'Destroy which unit?', suggestFrom: 'view' }),
    ],
    groupBy: ['target'],
  },
  ChooseStartOfBattleForcedDestroyTarget: {
    type: 'ChooseStartOfBattleForcedDestroyTarget',
    phase: 'combat',
    summary: 'choose the start-of-battle forced-destroy target',
    // No `skirmishIndex`: at Step 2 no skirmish exists yet.
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'target', kind: 'unitId', prompt: 'Destroy which unit?', suggestFrom: 'view' }),
    ],
    groupBy: ['target'],
  },
  UseRecharge: {
    type: 'UseRecharge',
    phase: 'combat',
    summary: 'use Recharge',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish?', suggestFrom: 'view' }),
    ],
    groupBy: [],
  },
  DeclineRecharge: {
    type: 'DeclineRecharge',
    phase: 'combat',
    summary: 'decline Recharge',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'skirmishIndex', kind: 'int', prompt: 'Which skirmish?', suggestFrom: 'view' }),
    ],
    groupBy: [],
  },
  UseInfestCommandCenterSwap: {
    type: 'UseInfestCommandCenterSwap',
    phase: 'combat',
    summary: 'use Infest Command Center',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'target', kind: 'baseId', prompt: 'Take which base?', suggestFrom: 'view' }),
    ],
    groupBy: ['target'],
  },
  DeclineInfestCommandCenterSwap: {
    type: 'DeclineInfestCommandCenterSwap',
    phase: 'combat',
    summary: 'decline Infest Command Center',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: [],
  },

  // ── Brood War: heroes & Stage II Leadership cards (engine BW10) ──────────────
  PlaceHero: {
    type: 'PlaceHero',
    phase: 'regrouping',
    summary: 'place your hero',
    fields: [
      field({ name: 'card', kind: 'leadershipCardId', prompt: 'From which card?', suggestFrom: 'view' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'Onto which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
      field({
        name: 'destroyedForFigure',
        kind: 'unitId',
        optional: true,
        prompt: 'Destroy which of your units to free the figure?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['planet', 'areaIndex'],
  },
  RespawnHero: {
    type: 'RespawnHero',
    phase: 'regrouping',
    summary: 'respawn your hero',
    fields: [
      field({ name: 'planet', kind: 'planetId', prompt: 'Onto which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
      field({
        name: 'destroyedForFigure',
        kind: 'unitId',
        optional: true,
        prompt: 'Destroy which of your units to free the figure?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['planet', 'areaIndex'],
  },
  DeclineHeroRespawn: {
    type: 'DeclineHeroRespawn',
    phase: 'regrouping',
    summary: 'decline the hero respawn',
    fields: [],
    groupBy: [],
  },
  ChooseHeroRetaliationTarget: {
    type: 'ChooseHeroRetaliationTarget',
    phase: 'combat',
    summary: "choose the dying hero's retaliation target",
    fields: [
      field({
        name: 'target',
        kind: 'heroRetaliationTarget',
        prompt: 'Destroy what?',
        suggestFrom: 'view',
      }),
    ],
    groupBy: ['target'],
  },
  DeclineHeroRetaliation: {
    type: 'DeclineHeroRetaliation',
    phase: 'combat',
    summary: 'decline the hero retaliation',
    fields: [],
    groupBy: [],
  },
  ResearchFreeHeroTechnology: {
    type: 'ResearchFreeHeroTechnology',
    phase: 'regrouping',
    summary: "research your hero's free Technology",
    fields: [],
    groupBy: [],
  },
  DeclineFreeHeroTechnology: {
    type: 'DeclineFreeHeroTechnology',
    phase: 'regrouping',
    summary: 'decline the free Technology',
    fields: [],
    groupBy: [],
  },
  SearchCombatDeck: {
    type: 'SearchCombatDeck',
    phase: 'regrouping',
    summary: 'search your Combat deck',
    fields: [field({ name: 'card', kind: 'cardId', prompt: 'Take which card?', suggestFrom: 'view' })],
    groupBy: ['card'],
  },
  UseHeroStartOfBattleAbility: {
    type: 'UseHeroStartOfBattleAbility',
    phase: 'combat',
    summary: "use a hero's start-of-battle ability",
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'hero', kind: 'unitId', prompt: 'Which hero?', suggestFrom: 'view' }),
    ],
    groupBy: ['hero'],
  },

  // ── Brood War: Stage II Leadership cards, continued (engine BW10.11-BW10.13) ──
  BuildFreeWorker: {
    type: 'BuildFreeWorker',
    phase: 'build',
    summary: 'build a free worker (Make Do With Little)',
    fields: [field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' })],
    groupBy: [],
  },
  BuildFreeTransport: {
    type: 'BuildFreeTransport',
    phase: 'build',
    summary: 'build a free transport (Make Do With Little)',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'route', kind: 'routeId', prompt: 'Which route?', suggestFrom: 'view' }),
    ],
    groupBy: ['route'],
  },
  PlaceConquestPointToken: {
    type: 'PlaceConquestPointToken',
    phase: 'regrouping',
    summary: 'place a special conquest-point token (Tactical Mastery)',
    fields: [
      field({ name: 'planet', kind: 'planetId', prompt: 'On which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    groupBy: ['planet', 'areaIndex'],
  },
  RotateOrderStack: {
    type: 'RotateOrderStack',
    phase: 'planning',
    summary: "move an order stack's bottom token to the top (Khala Devotee)",
    fields: [field({ name: 'planet', kind: 'planetId', prompt: 'Which planet\'s stack?', suggestFrom: 'view' })],
    groupBy: ['planet'],
  },
  DeclineOrderStackRotation: {
    type: 'DeclineOrderStackRotation',
    phase: 'planning',
    summary: 'decline the order-stack rotation',
    fields: [],
    groupBy: [],
  },

  // ── Brood War: Stage III Leadership cards (engine BW11) ──────────────────────
  PlaceFreeLeadershipUnit: {
    type: 'PlaceFreeLeadershipUnit',
    phase: 'regrouping',
    summary: 'place a free unit (Scorched Earth Policy)',
    fields: [
      field({ name: 'unit', kind: 'string', prompt: 'Which unit type?', suggestFrom: 'catalog' }),
      field({ name: 'planet', kind: 'planetId', prompt: 'Onto which planet?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    groupBy: ['unit', 'planet', 'areaIndex'],
  },
  ChoosePsiDisruptorPlanet: {
    type: 'ChoosePsiDisruptorPlanet',
    phase: 'regrouping',
    summary: 'choose the Psi-Disruptor planet',
    fields: [field({ name: 'planet', kind: 'planetId', prompt: 'Which planet?', suggestFrom: 'view' })],
    groupBy: ['planet'],
  },
  RetreatFromPsiDisruptor: {
    type: 'RetreatFromPsiDisruptor',
    phase: 'regrouping',
    summary: 'retreat from the Psi-Disruptor planet',
    fields: [
      // Carried, server-canonical: the engine requires EXACTLY the units you control on the chosen
      // planet (`PsiDisruptorRetreatUnitsMismatch` otherwise), and `legal-commands` pre-fills that
      // set — so it is submitted verbatim, never edited or drilled through.
      field({ name: 'units', kind: 'unitIdList', prompt: 'Which units (all of yours there)?', suggestFrom: 'view' }),
      field({ name: 'route', kind: 'routeId', prompt: 'Across which route?', suggestFrom: 'view' }),
      field({ name: 'destAreaIndex', kind: 'int', prompt: 'Into which area?', suggestFrom: 'view' }),
    ],
    groupBy: ['route', 'destAreaIndex'],
  },
  UseReturnToAiur: {
    type: 'UseReturnToAiur',
    phase: 'regrouping',
    summary: 'place free transports (Return To Aiur)',
    // Both sets are carried verbatim from `legal-commands`, which offers a handful of canonical
    // candidates (none / every free route / recycle your own first); their labels tell them apart.
    fields: [
      field({ name: 'destroyedFirst', kind: 'transportIdSet', prompt: 'Destroy which of your transports first?', suggestFrom: 'view' }),
      field({ name: 'routes', kind: 'routeIdSet', prompt: 'Place transports on which routes?', suggestFrom: 'view' }),
    ],
    groupBy: [],
  },
  UseUltimateSacrifice: {
    type: 'UseUltimateSacrifice',
    phase: 'regrouping',
    summary: 'use Ultimate Sacrifice',
    fields: [
      field({ name: 'sacrificed', kind: 'unitId', prompt: 'Sacrifice which unit?', suggestFrom: 'view' }),
      field({ name: 'areaIndex', kind: 'int', prompt: "Wipe which area of that unit's planet?", suggestFrom: 'view' }),
    ],
    groupBy: ['sacrificed', 'areaIndex'],
  },
  DeclineBonusOrderPlacement: {
    type: 'DeclineBonusOrderPlacement',
    phase: 'planning',
    summary: 'skip the bonus order placement (The Will Of The Conclave)',
    fields: [],
    groupBy: [],
  },

  // ── Brood War Event cards (engine BW11) ──────────────────────────────────────
  UseDesperateMeasures: {
    type: 'UseDesperateMeasures',
    phase: 'execution',
    summary: 'use Desperate Measures (execute a gold order outside the pool)',
    fields: [
      field({ name: 'order', kind: 'orderId', prompt: 'Which order?', suggestFrom: 'view' }),
      field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' }),
    ],
    // One revealed order, one granting card — nothing to drill through (like UseDoubleTime).
    groupBy: [],
  },
  UseSubtlePlanning: {
    type: 'UseSubtlePlanning',
    // Only ever legal at a Regrouping Phase's "Choose Leadership Cards" roster (`REGR-BW-107`).
    phase: 'regrouping',
    summary: 'use Subtle Planning (choose your Leadership card after the others reveal)',
    fields: [field({ name: 'card', kind: 'eventCardId', prompt: 'Which Event card?', suggestFrom: 'view' })],
    // One granting card — nothing to drill through.
    groupBy: [],
  },
}

export const ALL_COMMAND_TYPES: CommandType[] = Object.keys(COMMAND_SPECS) as CommandType[]
